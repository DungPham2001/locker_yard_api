import { Router } from 'express';
import type { Db, Queryable } from '../db/driver';
import { parse, z, money, payMethod } from '../lib/validate';
import { idempotent } from '../lib/idempotency';
import { conflict, notFound, unprocessable } from '../lib/errors';
import { contractEvent, logUnitStatus, siteToday, siteTimezone } from '../lib/shared';
import { addDays, diffDays, newId, periodEnd, type Cycle } from '../lib/util';
import { addPayment, addRefund, checkAmount, newBill } from '../lib/ledger';
import { bestPrepayPromo, lateFeeFor } from '../lib/promo';
import { crud } from '../lib/crud';
import { Table } from '../lib/table';
import { takeSnapshots } from '../lib/snapshots';
import { RULE_DEFAULTS } from './site';
import { SELECT_VIEW, views } from './contracts';
import { clawbackCommission } from './staff';

async function liveContract(q: Queryable, acct: string, id: string, lock = true) {
  const [c] = await q.query<any>(`SELECT * FROM contracts WHERE account_id=$1 AND id=$2 ${lock ? 'FOR UPDATE' : ''}`, [acct, id]);
  if (!c) throw notFound();
  return c;
}
const requireLive = (c: any, code = 'CONTRACT_NOT_ACTIVE') => {
  if (c.status !== 'ACTIVE' && c.status !== 'GRACE') throw conflict(code, 'Hợp đồng không ở trạng thái hiệu lực hoặc ân hạn.');
};
const unitStatusFor = (contractStatus: string) => (contractStatus === 'GRACE' ? 'GRACE' : 'RENTED');

async function lateFeeRule(q: Queryable, acct: string) {
  const [r] = await q.query<any>(`SELECT value FROM site_rules WHERE account_id=$1 AND key='lateFeeRule'`, [acct]);
  return r?.value ?? RULE_DEFAULTS.lateFeeRule;
}
export async function depositHeld(q: Queryable, acct: string, contractId: string) {
  const [h] = await q.query<{ held: number }>(
    `SELECT COALESCE(sum(CASE WHEN kind='IN' THEN amount ELSE -amount END),0) AS held FROM deposit_entries WHERE account_id=$1 AND contract_id=$2`, [acct, contractId]);
  return h.held;
}

/** Tính gia hạn `periods` kỳ. Phí muộn tính TẠI THỜI ĐIỂM THU theo số ngày trễ và quy tắc lúc đó. */
async function renewQuote(q: Queryable, acct: string, c: any, periods: number, today: string) {
  const periodsPrice = c.pricePerCycle * periods;
  const { promo, discount } = await bestPrepayPromo(q, acct, periods, c.pricePerCycle, today);
  const daysLate = Math.max(0, diffDays(today, c.endDate));
  const lateFee = daysLate > 0 ? lateFeeFor(await lateFeeRule(q, acct), daysLate) : 0;
  return { periodsPrice, discount, lateFee, total: periodsPrice - discount + lateFee, daysLate, promotionCode: promo?.code ?? null };
}

async function moveQuote(q: Queryable, acct: string, c: any, toUnitId: string, today: string) {
  const [to] = await q.query<any>(
    `SELECT u.*, s.list_price_month FROM units u JOIN unit_sizes s ON s.account_id=u.account_id AND s.id=u.size_id WHERE u.account_id=$1 AND u.id=$2`, [acct, toUnitId]);
  if (!to) throw notFound('Ngăn đích không tồn tại.');
  const [last] = await q.query<any>('SELECT from_date, to_date FROM contract_periods WHERE account_id=$1 AND contract_id=$2 ORDER BY to_date DESC LIMIT 1', [acct, c.id]);
  const cycleDays = diffDays(last.toDate, last.fromDate) + 1;
  const remainingDays = Math.min(cycleDays, Math.max(0, diffDays(last.toDate, today)));
  const factor = c.cycle === 'MONTH' ? 1 : c.cycle === 'QUARTER' ? 3 : 12 / 52;
  const newPrice = Math.round(to.listPriceMonth * to.mergedCount * factor);
  // (giá kỳ ngăn mới − giá kỳ ngăn cũ) × số ngày còn lại / số ngày của kỳ hiện tại
  const signed = Math.round(((newPrice - c.pricePerCycle) * remainingDays) / cycleDays);
  return { to, newPrice, remainingDays, signed, adjustAmount: Math.abs(signed), direction: signed > 0 ? 'COLLECT' : signed < 0 ? 'REFUND' : 'NONE' };
}

export function contractOpsRouter(db: Db) {
  const r = Router();

  // ----- Quá hạn -----
  r.get('/contracts/overdue', async (req, res) => {
    const acct = req.auth!.accountId;
    const days = Math.max(1, Number(req.query.days) || 1);
    const today = await siteToday(db, acct);
    const rows = await db.query<any>(
      `${SELECT_VIEW} WHERE c.account_id=$1 AND c.status IN ('ACTIVE','GRACE') AND c.end_date <= ($2::date - $3::int) ORDER BY c.end_date, c.seq`, [acct, today, days]);
    const items = await views(db, acct, rows, today);
    res.json({ items: items.map((v) => ({ ...v, daysOverdue: -(v.daysLeft ?? 0) })), nextCursor: null });
  });

  // ----- Gia hạn -----
  const renewBody = z.object({ periods: z.number().int().min(1).max(24), method: payMethod, amount: money, freeReason: z.string().trim().min(1).max(300).nullish() });

  r.post('/contracts/:id/renew/preview', async (req, res) => {
    const acct = req.auth!.accountId;
    const { periods } = parse(z.object({ periods: z.number().int().min(1).max(24) }), req.body);
    const c = await liveContract(db, acct, req.params.id, false);
    requireLive(c, 'CONTRACT_NOT_RENEWABLE');
    const { periodsPrice, discount, lateFee, total } = await renewQuote(db, acct, c, periods, await siteToday(db, acct));
    res.json({ periodsPrice, discount, lateFee, total });
  });

  r.post('/contracts/:id/renew', idempotent(db, async ({ q, acct, req }) => {
    const b = parse(renewBody, req.body);
    const c = await liveContract(q, acct, req.params.id);
    requireLive(c, 'CONTRACT_NOT_RENEWABLE');
    const today = await siteToday(q, acct);
    const quote = await renewQuote(q, acct, c, b.periods, today);
    checkAmount(b.method, b.amount, quote.total, b.freeReason);

    const [{ n }] = await q.query<{ n: number }>('SELECT count(*)::int AS n FROM contract_periods WHERE account_id=$1 AND contract_id=$2', [acct, c.id]);
    const snaps = await takeSnapshots(q, acct);
    const bill = await newBill(q, acct, { contractId: c.id, kind: 'RENEW', subtotal: quote.periodsPrice, discount: quote.discount, lateFee: quote.lateFee,
      note: `Gia hạn ${b.periods} kỳ ${c.id}`, policies: snaps.policies, bank: snaps.bank });
    const pay = await addPayment(q, acct, { billId: bill.id, contractId: c.id, method: b.method, amount: bill.total, latePart: quote.lateFee, category: 'RENT', freeReason: b.freeReason });

    // Kỳ mới bắt đầu ngày sau `toDate` kỳ trước; tính từ ngày bắt đầu hợp đồng để không trôi ngày theo tháng.
    const rentNet = quote.periodsPrice - quote.discount;
    let allocated = 0;
    for (let k = 1; k <= b.periods; k++) {
      const idx = n + k;
      const from = idx === 1 ? c.startDate : addDays(periodEnd(c.startDate, c.cycle as Cycle, idx - 1), 1);
      const amt = k === b.periods ? rentNet - allocated : Math.round(rentNet / b.periods);
      allocated += amt;
      await q.query(`INSERT INTO contract_periods (account_id,id,contract_id,from_date,to_date,amount,payment_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [acct, newId(), c.id, from, periodEnd(c.startDate, c.cycle as Cycle, idx), amt, pay.id]);
    }
    const newEnd = periodEnd(c.startDate, c.cycle as Cycle, n + b.periods);
    await q.query(`UPDATE contracts SET end_date=$3, status='ACTIVE', lock_hold=false WHERE account_id=$1 AND id=$2`, [acct, c.id, newEnd]);
    if (c.status === 'GRACE') {
      const [u] = await q.query<any>('SELECT status FROM units WHERE account_id=$1 AND id=$2 FOR UPDATE', [acct, c.unitId]);
      await logUnitStatus(q, acct, c.unitId, u.status, 'RENTED', 'RENEWED', c.id);
    }
    await contractEvent(q, acct, c.id, 'RENEWED', `${today.split('-').reverse().join('/')} · Gia hạn ${b.periods} kỳ`);
    return { body: { newEndDate: newEnd, totalPaid: pay.amount, lateFee: quote.lateFee, discount: quote.discount } };
  }));

  // ----- Chuyển ngăn -----
  const moveBody = z.object({ toUnitId: z.string().min(1), method: z.enum(['CASH', 'TRANSFER']).optional(), reason: z.string().max(300).default(''), amount: money.optional() });

  r.post('/contracts/:id/move/preview', async (req, res) => {
    const acct = req.auth!.accountId;
    const { toUnitId } = parse(z.object({ toUnitId: z.string().min(1) }), req.body);
    const c = await liveContract(db, acct, req.params.id, false);
    requireLive(c);
    const m = await moveQuote(db, acct, c, toUnitId, await siteToday(db, acct));
    res.json({ adjustAmount: m.adjustAmount, direction: m.direction, remainingDays: m.remainingDays, newPricePerCycle: m.newPrice });
  });

  r.post('/contracts/:id/move', idempotent(db, async ({ q, acct, req }) => {
    const b = parse(moveBody, req.body);
    const c = await liveContract(q, acct, req.params.id);
    requireLive(c);
    if (b.toUnitId === c.unitId) throw unprocessable('MOVE_SAME_UNIT', 'Ngăn đích trùng ngăn hiện tại.');
    const today = await siteToday(q, acct);
    // khóa hai ngăn theo thứ tự id để hai lần chuyển chéo nhau không deadlock
    const locked = await q.query<any>('SELECT * FROM units WHERE account_id=$1 AND id = ANY($2::text[]) ORDER BY id FOR UPDATE', [acct, [c.unitId, b.toUnitId]]);
    const from = locked.find((u) => u.id === c.unitId); const to = locked.find((u) => u.id === b.toUnitId);
    if (!to) throw notFound('Ngăn đích không tồn tại.');
    if (to.status !== 'VACANT') throw conflict('UNIT_NOT_VACANT', 'Ngăn đích không còn trống.', { unitId: to.id });
    const m = await moveQuote(q, acct, c, b.toUnitId, today);
    if (m.direction !== 'NONE') {
      if (!b.method) throw unprocessable('METHOD_REQUIRED', 'Cần chọn hình thức thu/hoàn.');
      if (b.amount !== undefined && b.amount !== m.adjustAmount) throw conflict('PAYMENT_INCOMPLETE', 'Số tiền không khớp phần chênh.', { due: m.adjustAmount });
      if (m.direction === 'COLLECT') {
        const bill = await newBill(q, acct, { contractId: c.id, kind: 'MOVE', subtotal: m.adjustAmount, note: `Chênh lệch chuyển ngăn ${c.id}` });
        await addPayment(q, acct, { billId: bill.id, contractId: c.id, method: b.method, amount: m.adjustAmount, category: 'RENT' });
      } else {
        await addRefund(q, acct, { contractId: c.id, method: b.method, amount: m.adjustAmount, reason: 'Hoàn chênh lệch chuyển ngăn' });
      }
    }
    await q.query(`UPDATE contracts SET unit_id=$3, price_per_cycle=$4 WHERE account_id=$1 AND id=$2`, [acct, c.id, b.toUnitId, m.newPrice]);
    await q.query(`UPDATE units SET had_contract=true WHERE account_id=$1 AND id=$2`, [acct, b.toUnitId]);
    await logUnitStatus(q, acct, to.id, 'VACANT', unitStatusFor(c.status), 'CONTRACT_MOVED_IN', c.id);
    await logUnitStatus(q, acct, from.id, from.status, 'MAINTENANCE', 'CLEANUP', c.id); // chờ dọn
    await q.query(`INSERT INTO contract_moves (account_id,id,contract_id,from_unit_id,to_unit_id,adjust_amount,direction,reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [acct, newId(), c.id, from.id, to.id, m.adjustAmount, m.direction, b.reason]);
    await contractEvent(q, acct, c.id, 'MOVED', `Chuyển từ ${from.code} sang ${to.code}`);
    return { body: { adjustAmount: m.adjustAmount, direction: m.direction, remainingDays: m.remainingDays } };
  }));

  // ----- Trả ngăn -----
  const endBody = z.object({
    cleared: z.boolean(), damaged: z.boolean().default(false), damageDeduction: money.default(0),
    note: z.string().max(500).default(''), refundMethod: z.enum(['CASH', 'TRANSFER']).default('CASH'),
  });
  r.post('/contracts/:id/end', idempotent(db, async ({ q, acct, req }) => {
    const b = parse(endBody, req.body);
    const c = await liveContract(q, acct, req.params.id);
    requireLive(c);
    if (!b.cleared) throw unprocessable('UNIT_NOT_CLEARED', 'Cần dọn sạch ngăn trước khi trả.');
    if (!b.damaged && b.damageDeduction > 0) throw unprocessable('DEDUCTION_WITHOUT_DAMAGE', 'Chỉ trừ cọc khi có hư hại.');
    const held = await depositHeld(q, acct, c.id);
    if (b.damageDeduction > held) throw unprocessable('DEDUCTION_TOO_LARGE', 'Khoản trừ vượt quá tiền cọc đang giữ.', { held });
    const refund = held - b.damageDeduction;
    const today = await siteToday(q, acct);
    const [u] = await q.query<any>('SELECT status FROM units WHERE account_id=$1 AND id=$2 FOR UPDATE', [acct, c.unitId]);

    if (refund > 0) await addRefund(q, acct, { contractId: c.id, method: b.refundMethod, amount: refund, depositPart: refund, reason: 'Hoàn cọc khi trả ngăn' });
    if (b.damageDeduction > 0) {
      await q.query(`INSERT INTO deposit_entries (account_id,id,contract_id,kind,amount,note) VALUES ($1,$2,$3,'DEDUCT',$4,$5)`, [acct, newId(), c.id, b.damageDeduction, b.note || 'Trừ hư hại']);
    }
    if (refund > 0) {
      await q.query(`INSERT INTO deposit_entries (account_id,id,contract_id,kind,amount,note) VALUES ($1,$2,$3,'OUT',$4,'Hoàn cọc')`, [acct, newId(), c.id, refund]);
    }
    const earlyReturn = c.endDate > today;
    // Trả sớm: xử lý theo chính sách đã chụp lúc tạo hợp đồng (có thể không hoàn), không dùng chính sách hiện hành.
    const policy = (c.policySnapshot as any[]).find((p) => p.kind === 'EARLY_RETURN') ?? null;
    await q.query(`UPDATE contracts SET status='ENDED', ended_at=now(), lock_hold=false WHERE account_id=$1 AND id=$2`, [acct, c.id]);
    await logUnitStatus(q, acct, c.unitId, u.status, 'VACANT', 'CONTRACT_ENDED', c.id);
    await clawbackCommission(q, acct, c.id, c.activatedAt);
    await contractEvent(q, acct, c.id, 'ENDED', `Trả ngăn, hoàn cọc ${refund.toLocaleString('vi-VN')}đ${b.damageDeduction ? `, trừ ${b.damageDeduction.toLocaleString('vi-VN')}đ` : ''}`);
    return { body: { depositRefund: refund, depositDeducted: b.damageDeduction, unitStatus: 'VACANT', earlyReturn, earlyReturnPolicy: earlyReturn ? policy : null } };
  }));

  // ----- Quy trình ân hạn -----
  const steps = new Table('grace_steps', ['contractId', 'step', 'note'], { paginated: true });
  r.get('/grace-steps', async (req, res) => {
    const cid = typeof req.query.contractId === 'string' ? req.query.contractId : null;
    res.json(await steps.list(db, req.auth!.accountId, { where: cid ? 'contract_id = ?' : undefined, params: cid ? [cid] : [], cursor: req.query.cursor as string | undefined }));
  });
  r.post('/grace-steps', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(z.object({ contractId: z.string().min(1), step: z.enum(['CONTACT_1', 'CONTACT_2', 'INVENTORY', 'FINAL_DECISION']), note: z.string().max(500).default('') }), req.body);
    const out = await db.tx(async (q) => {
      const c = await liveContract(q, acct, b.contractId, false);
      requireLive(c);
      await contractEvent(q, acct, c.id, 'GRACE_STEP', `Bước ân hạn: ${b.step}`);
      return steps.insert(q, acct, b);
    });
    res.status(201).json(out);
  });

  crud(r, db, '/contact-logs', { table: 'contact_logs', filters: ['contractId', 'channel'], shape: {
    contractId: z.string().min(1), channel: z.enum(['CALL', 'ZALO', 'VISIT']), result: z.string().max(300).default(''), note: z.string().max(500).default('') } });

  const inv = new Table('inventories', ['contractId', 'witnessAStaffId', 'witnessBStaffId', 'itemsText', 'final'], { paginated: true });
  const invBody = z.object({ contractId: z.string().min(1), witnessAStaffId: z.string().nullish(), witnessBStaffId: z.string().nullish(), itemsText: z.string().max(5000).default(''), final: z.boolean().default(false) });
  const checkFinal = (row: any) => {
    if (row.final && (!row.witnessAStaffId || !row.witnessBStaffId || row.witnessAStaffId === row.witnessBStaffId)) {
      throw unprocessable('WITNESSES_REQUIRED', 'Chốt kiểm kê cần đủ 2 nhân viên chứng kiến khác nhau.');
    }
  };
  r.get('/inventories', async (req, res) => {
    const cid = typeof req.query.contractId === 'string' ? req.query.contractId : null;
    res.json(await inv.list(db, req.auth!.accountId, { where: cid ? 'contract_id = ?' : undefined, params: cid ? [cid] : [], cursor: req.query.cursor as string | undefined }));
  });
  r.post('/inventories', async (req, res) => { const b = parse(invBody, req.body); checkFinal(b); res.status(201).json(await inv.insert(db, req.auth!.accountId, b)); });
  r.get('/inventories/:id', async (req, res) => res.json(await inv.need(db, req.auth!.accountId, req.params.id)));
  r.patch('/inventories/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(invBody.partial().omit({ contractId: true }), req.body);
    res.json(await db.tx(async (q) => {
      const cur: any = await inv.need(q, acct, req.params.id, true);
      if (cur.final) throw conflict('INVENTORY_FINAL', 'Biên bản kiểm kê đã chốt, không sửa được.');
      checkFinal({ ...cur, ...b });
      return inv.update(q, acct, cur.id, b);
    }));
  });
  r.delete('/inventories/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    await db.tx(async (q) => {
      const cur: any = await inv.need(q, acct, req.params.id, true);
      if (cur.final) throw conflict('INVENTORY_FINAL', 'Biên bản kiểm kê đã chốt, không xóa được.');
      await inv.remove(q, acct, cur.id);
    });
    res.status(204).end();
  });

  /** Khóa giữ chỉ ghi nhận trạng thái; máy chủ không tự khóa ngăn, lấy đồ hay thanh lý. */
  r.post('/contracts/:id/lock-hold', async (req, res) => {
    const acct = req.auth!.accountId;
    await db.tx(async (q) => {
      const c = await liveContract(q, acct, req.params.id);
      if (c.status !== 'GRACE') throw conflict('CONTRACT_NOT_GRACE', 'Chỉ khóa giữ hợp đồng đang ân hạn.');
      if (c.lockHold) throw conflict('ALREADY_PROCESSED', 'Đã ở trạng thái khóa giữ.');
      await q.query('UPDATE contracts SET lock_hold=true WHERE account_id=$1 AND id=$2', [acct, c.id]);
      await logUnitStatus(q, acct, c.unitId, 'GRACE', 'LOCKED_HOLD', 'LOCK_HOLD', c.id);
      await contractEvent(q, acct, c.id, 'LOCK_HOLD', 'Ghi nhận khóa giữ');
    });
    res.json({ status: 'LOCKED_HOLD' });
  });
  r.post('/contracts/:id/unlock-hold', async (req, res) => {
    const acct = req.auth!.accountId;
    await db.tx(async (q) => {
      const c = await liveContract(q, acct, req.params.id);
      if (!c.lockHold) throw conflict('ALREADY_PROCESSED', 'Hợp đồng không ở trạng thái khóa giữ.');
      await q.query('UPDATE contracts SET lock_hold=false WHERE account_id=$1 AND id=$2', [acct, c.id]);
      await logUnitStatus(q, acct, c.unitId, 'LOCKED_HOLD', 'GRACE', 'UNLOCK_HOLD', c.id);
      await contractEvent(q, acct, c.id, 'UNLOCK_HOLD', 'Gỡ khóa giữ');
    });
    res.json({ status: 'GRACE' });
  });

  // ----- Hoàn tiền (chỉ ghi thêm) -----
  const refunds = new Table('refunds', [], { paginated: true });
  r.get('/refunds', async (req, res) => {
    const cid = typeof req.query.contractId === 'string' ? req.query.contractId : null;
    res.json(await refunds.list(db, req.auth!.accountId, { where: cid ? 'contract_id = ?' : undefined, params: cid ? [cid] : [], cursor: req.query.cursor as string | undefined }));
  });
  r.post('/refunds', idempotent(db, async ({ q, acct, req }) => {
    const b = parse(z.object({ contractId: z.string().nullish(), billId: z.string().nullish(), method: z.enum(['CASH', 'TRANSFER']), amount: z.number().int().positive(), depositPart: money.default(0), reason: z.string().trim().min(1).max(300) }), req.body);
    if (b.depositPart > b.amount) throw unprocessable('VALIDATION_FAILED', 'depositPart không được vượt amount.');
    if (!b.contractId && !b.billId) throw unprocessable('VALIDATION_FAILED', 'Cần contractId hoặc billId.');
    if (b.contractId) await liveContract(q, acct, b.contractId, false);
    if (b.billId) { const [bl] = await q.query('SELECT id FROM bills WHERE account_id=$1 AND id=$2', [acct, b.billId]); if (!bl) throw notFound('Phiếu không tồn tại.'); }
    return { status: 201, body: await addRefund(q, acct, b) };
  }));

  // ----- Phiếu thu chia sẻ & chốt ngày -----
  r.get('/contracts/:id/receipt', async (req, res) => {
    const acct = req.auth!.accountId;
    const c = await liveContract(db, acct, req.params.id, false);
    const [{ site, tenant, unit }] = await db.query<any>(
      `SELECT (SELECT name FROM sites WHERE account_id=$1) AS site, (SELECT name FROM tenants WHERE account_id=$1 AND id=$2) AS tenant, (SELECT code FROM units WHERE account_id=$1 AND id=$3) AS unit`,
      [acct, c.tenantId, c.unitId]);
    const pays = await db.query<any>('SELECT amount, method, at, deposit_part FROM payments WHERE account_id=$1 AND contract_id=$2 ORDER BY seq', [acct, c.id]);
    const vnd = (n: number) => n.toLocaleString('vi-VN') + 'đ';
    const lines = [
      'PHIẾU THU TẠM TÍNH', '(Tài liệu nội bộ, không phải hóa đơn)', `${site || 'LockerYard'}`, '',
      `Hợp đồng: ${c.id} · Ngăn ${unit}`, `Người thuê: ${tenant}`, `Hiệu lực: ${c.startDate} → ${c.endDate}`, `Giá kỳ: ${vnd(c.pricePerCycle)} · Cọc: ${vnd(c.deposit)}`, '',
      ...pays.map((p, i) => `${i + 1}. ${new Date(p.at).toISOString().slice(0, 10)} · ${p.method} · ${vnd(p.amount)}${p.depositPart ? ` (gồm cọc ${vnd(p.depositPart)})` : ''}`),
      '', `Tổng đã thu: ${vnd(pays.reduce((s, p) => s + p.amount, 0))}`,
    ];
    res.json({ text: lines.join('\n') });
  });

  r.get('/day-close', async (req, res) => {
    const acct = req.auth!.accountId;
    const tz = await siteTimezone(db, acct);
    const date = typeof req.query.date === 'string' ? req.query.date : await siteToday(db, acct);
    const pays = await db.query<any>(
      `SELECT method, category, count(*)::int AS n, sum(amount) AS gross, sum(deposit_part) AS deposit, sum(late_fee_part) AS late FROM payments
       WHERE account_id=$1 AND (at AT TIME ZONE $2)::date = $3::date GROUP BY method, category`, [acct, tz, date]);
    const [rf] = await db.query<any>(
      `SELECT COALESCE(sum(amount),0) AS amount, COALESCE(sum(deposit_part),0) AS deposit FROM refunds WHERE account_id=$1 AND (at AT TIME ZONE $2)::date = $3::date`, [acct, tz, date]);
    const shifts = await db.query<any>(
      `SELECT id, opened_by, open_cash, expected_cash, counted_cash, difference, result FROM shifts WHERE account_id=$1 AND (opened_at AT TIME ZONE $2)::date = $3::date ORDER BY seq`, [acct, tz, date]);
    const sum = (f: (p: any) => number) => pays.reduce((s, p) => s + f(p), 0);
    res.json({
      date, revenue: sum((p) => p.gross - p.deposit) - (rf.amount - rf.deposit), collectedTotal: sum((p) => p.gross), depositCollected: sum((p) => p.deposit),
      refunded: rf.amount, depositRefunded: rf.deposit,
      byMethod: Object.fromEntries(['CASH', 'TRANSFER', 'FREE'].map((m) => [m, pays.filter((p) => p.method === m).reduce((s, p) => s + p.gross, 0)])),
      byCategory: {
        RENT: pays.filter((p) => p.category === 'RENT').reduce((s, p) => s + p.gross - p.deposit - p.late, 0),
        SERVICE: pays.filter((p) => p.category === 'SERVICE').reduce((s, p) => s + p.gross, 0),
        RETAIL: pays.filter((p) => p.category === 'RETAIL').reduce((s, p) => s + p.gross, 0),
        LATE_FEE: sum((p) => p.late),
      },
      shifts,
    });
  });

  return r;
}
