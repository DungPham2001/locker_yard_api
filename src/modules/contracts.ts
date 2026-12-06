import { Router } from 'express';
import type { Db, Queryable } from '../db/driver';
import { parse, z, dateStr, cycleEnum, payMethod, money } from '../lib/validate';
import { idempotent } from '../lib/idempotency';
import { conflict, notFound, unprocessable } from '../lib/errors';
import { contractEvent, logUnitStatus, nextSeq, siteToday } from '../lib/shared';
import { diffDays, newId, periodEnd, unaccent, type Cycle } from '../lib/util';
import { takeSnapshots } from '../lib/snapshots';
import { RULE_DEFAULTS } from './site';
import { loadPromo, promoDiscount } from '../lib/promo';
import { openShiftOf } from '../lib/ledger';
import { earnCommission } from './staff';

const PAGE_FILTERS = ['active', 'soon', 'grace', 'ended', 'draft'] as const;

export async function openShift(q: Queryable, acct: string) {
  const [s] = await q.query<any>('SELECT * FROM shifts WHERE account_id=$1 AND closed_at IS NULL', [acct]);
  return s ?? null;
}

/** Tiền thuê trả trước nhưng chưa dùng: các kỳ chưa bắt đầu + phần còn lại của kỳ hiện tại. */
function prepaidRemaining(periods: any[], today: string) {
  let sum = 0;
  for (const p of periods) {
    if (p.fromDate > today) sum += p.amount;
    else if (p.toDate > today) {
      const len = diffDays(p.toDate, p.fromDate) + 1;
      sum += Math.round((p.amount * diffDays(p.toDate, today)) / len);
    }
  }
  return sum;
}

export const SELECT_VIEW = `SELECT c.*, u.code AS unit_code, u.status AS unit_status, t.name AS tenant_name, t.kind AS tenant_kind, t.phone AS tenant_phone
  FROM contracts c
  JOIN units u ON u.account_id = c.account_id AND u.id = c.unit_id
  JOIN tenants t ON t.account_id = c.account_id AND t.id = c.tenant_id`;

export async function views(q: Queryable, acct: string, rows: any[], today: string) {
  const ids = rows.map((r) => r.id);
  const periods = ids.length
    ? await q.query<any>('SELECT contract_id, from_date, to_date, amount FROM contract_periods WHERE account_id=$1 AND contract_id = ANY($2::text[])', [acct, ids])
    : [];
  return rows.map((c) => ({
    id: c.id, status: c.status,
    unit: { id: c.unitId, code: c.unitCode, status: c.unitStatus },
    tenant: { id: c.tenantId, name: c.tenantName, kind: c.tenantKind, phone: c.tenantPhone },
    cycle: c.cycle, pricePerCycle: c.pricePerCycle, deposit: c.deposit, startDate: c.startDate, endDate: c.endDate,
    daysLeft: ['ACTIVE', 'GRACE'].includes(c.status) ? diffDays(c.endDate, today) : null,
    prepaidRemaining: c.status === 'ACTIVE' || c.status === 'GRACE' ? prepaidRemaining(periods.filter((p) => p.contractId === c.id), today) : 0,
  }));
}

export const createBody = z.object({
  tenantId: z.string().min(1), unitId: z.string().min(1), cycle: cycleEnum, startDate: dateStr,
  pricePerCycle: z.number().int().positive(), deposit: money,
  promotionCode: z.string().nullish(), staffId: z.string().nullish(),
  goodsDeclaration: z.object({ text: z.string().max(1000).default(''), agreedProhibited: z.literal(true, 'Cần đồng ý danh mục hàng cấm') }),
  termsAccepted: z.literal(true, 'Cần chấp nhận điều khoản'),
});


export type CreateBody = z.infer<typeof createBody>;

/**
 * Tạo hợp đồng nháp + phiếu thu kỳ đầu. Dùng chung cho POST /contracts và chuyển giữ chỗ → hợp đồng.
 * `heldBy`: id giữ chỗ đang trỏ vào ngăn (ngăn HELD chỉ được dùng cho đúng giữ chỗ đó).
 */
export async function createDraft(q: Queryable, acct: string, b: CreateBody, heldBy?: string) {
  const today = await siteToday(q, acct);
  const [tenant] = await q.query<any>('SELECT id, anonymized_at FROM tenants WHERE account_id=$1 AND id=$2', [acct, b.tenantId]);
  if (!tenant) throw notFound('Người thuê không tồn tại.');
  if (tenant.anonymizedAt) throw conflict('TENANT_ANONYMIZED', 'Người thuê đã được ẩn danh.');
  const [unit] = await q.query<any>('SELECT id, status FROM units WHERE account_id=$1 AND id=$2', [acct, b.unitId]);
  if (!unit) throw notFound('Ngăn không tồn tại.');
  if (!(unit.status === 'VACANT' || (heldBy && unit.status === 'HELD'))) throw conflict('UNIT_NOT_VACANT', 'Ngăn không còn trống.', { unitId: unit.id });
  if (b.staffId) {
    const [st] = await q.query('SELECT id FROM staff WHERE account_id=$1 AND id=$2', [acct, b.staffId]);
    if (!st) throw notFound('Nhân viên không tồn tại.');
  }
  let discount = 0;
  const promo = b.promotionCode ? await loadPromo(q, acct, b.promotionCode, today) : null;
  if (promo) discount = promoDiscount(promo, 1, b.pricePerCycle);

  const snaps = await takeSnapshots(q, acct);
  const id = `HD${await nextSeq(q, acct, 'contract', 1001)}`;
  const endDate = periodEnd(b.startDate, b.cycle as Cycle, 1);
  await q.query(
    `INSERT INTO contracts (account_id, id, tenant_id, unit_id, status, cycle, price_per_cycle, deposit, start_date, end_date,
       goods_declaration, terms_accepted, policy_snapshot, bank_snapshot, promotion_code, staff_id)
     VALUES ($1,$2,$3,$4,'DRAFT',$5,$6,$7,$8,$9,$10::jsonb,true,$11::jsonb,$12::jsonb,$13,$14)`,
    [acct, id, b.tenantId, b.unitId, b.cycle, b.pricePerCycle, b.deposit, b.startDate, endDate,
     JSON.stringify(b.goodsDeclaration), JSON.stringify(snaps.policies), snaps.bank ? JSON.stringify(snaps.bank) : null,
     promo?.code ?? null, b.staffId ?? null],
  );
  const total = b.pricePerCycle - discount + b.deposit;
  const billId = newId();
  await q.query(
    `INSERT INTO bills (account_id, id, contract_id, kind, status, subtotal, discount, total, deposit_part, note, policy_snapshot, bank_snapshot)
     VALUES ($1,$2,$3,'FIRST_PAYMENT','OPEN',$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb)`,
    [acct, billId, id, b.pricePerCycle, discount, total, b.deposit, `Kỳ đầu + cọc ${id}`, JSON.stringify(snaps.policies), snaps.bank ? JSON.stringify(snaps.bank) : null],
  );
  await contractEvent(q, acct, id, 'CREATED', 'Tạo hợp đồng nháp');
  return { id, status: 'DRAFT', firstPaymentDue: total, discount, bill: { id: billId, total } };
}

export function contractsRouter(db: Db) {
  const r = Router();

  async function loadView(q: Queryable, acct: string, id: string) {
    const [row] = await q.query<any>(`${SELECT_VIEW} WHERE c.account_id = $1 AND c.id = $2`, [acct, id]);
    if (!row) throw notFound();
    const today = await siteToday(q, acct);
    return { row, view: (await views(q, acct, [row], today))[0] };
  }

  r.get('/', async (req, res) => {
    const acct = req.auth!.accountId;
    const qs = req.query as Record<string, string | undefined>;
    if (qs.filter && !PAGE_FILTERS.includes(qs.filter as any)) throw unprocessable('INVALID_FILTER', 'filter không hợp lệ.');
    const today = await siteToday(db, acct);
    const [notice] = await db.query<any>(`SELECT value FROM site_rules WHERE account_id=$1 AND key='expiryNoticeDays'`, [acct]);
    const noticeDays = Number(notice?.value ?? RULE_DEFAULTS.expiryNoticeDays);
    const params: unknown[] = [acct]; const where = ['c.account_id = $1'];
    const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
    switch (qs.filter) {
      case 'active': where.push(`c.status = 'ACTIVE'`); break;
      case 'soon': where.push(`c.status = 'ACTIVE'`); add(`c.end_date <= ?::date + ${noticeDays}`, today); break;
      case 'grace': where.push(`c.status = 'GRACE'`); break;
      case 'ended': where.push(`c.status IN ('ENDED','TRANSFERRED')`); break;
      case 'draft': where.push(`c.status = 'DRAFT'`); break;
    }
    if (qs.q) {
      params.push(`%${unaccent(qs.q)}%`);
      where.push(`(t.search LIKE $${params.length} OR lower(u.code) LIKE $${params.length} OR lower(c.id) LIKE $${params.length})`);
    }
    if (qs.cursor) {
      const [d, s] = Buffer.from(qs.cursor, 'base64url').toString().split('|');
      params.push(d, Number(s));
      where.push(`(c.end_date, c.seq) > ($${params.length - 1}::date, $${params.length})`);
    }
    const limit = Math.min(Number(qs.limit) || 100, 200);
    params.push(limit + 1);
    const rows = await db.query<any>(`${SELECT_VIEW} WHERE ${where.join(' AND ')} ORDER BY c.end_date, c.seq LIMIT $${params.length}`, params);
    const more = rows.length > limit;
    const page = more ? rows.slice(0, limit) : rows;
    res.json({
      items: await views(db, acct, page, today),
      nextCursor: more ? Buffer.from(`${page[page.length - 1].endDate}|${page[page.length - 1].seq}`).toString('base64url') : null,
    });
  });

  r.get('/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    const { row, view } = await loadView(db, acct, req.params.id);
    res.json({
      ...view, goodsDeclaration: row.goodsDeclaration, termsAccepted: row.termsAccepted,
      policySnapshot: row.policySnapshot, bankSnapshot: row.bankSnapshot, activatedAt: row.activatedAt, endedAt: row.endedAt,
    });
  });

  r.get('/:id/periods', async (req, res) => {
    const acct = req.auth!.accountId;
    await loadView(db, acct, req.params.id);
    res.json(await db.query('SELECT id, from_date, to_date, amount, payment_id FROM contract_periods WHERE account_id=$1 AND contract_id=$2 ORDER BY from_date', [acct, req.params.id]));
  });

  r.get('/:id/timeline', async (req, res) => {
    const acct = req.auth!.accountId;
    await loadView(db, acct, req.params.id);
    res.json(await db.query('SELECT kind, text, at FROM contract_events WHERE account_id=$1 AND contract_id=$2 ORDER BY seq', [acct, req.params.id]));
  });

  r.post('/', idempotent(db, async ({ q, acct, req }) => ({ status: 201, body: await createDraft(q, acct, parse(createBody, req.body)) })));

  r.delete('/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    await db.tx(async (q) => {
      const [c] = await q.query<any>('SELECT status FROM contracts WHERE account_id=$1 AND id=$2 FOR UPDATE', [acct, req.params.id]);
      if (!c) throw notFound();
      if (c.status !== 'DRAFT') throw conflict('CONTRACT_NOT_DRAFT', 'Chỉ xóa được hợp đồng nháp.');
      const [h] = await q.query<any>(`SELECT id, unit_id FROM holds WHERE account_id=$1 AND contract_id=$2 AND status='CONVERTED'`, [acct, req.params.id]);
      if (h) {
        await q.query(`UPDATE holds SET status='CANCELLED', contract_id=NULL WHERE account_id=$1 AND id=$2`, [acct, h.id]);
        await logUnitStatus(q, acct, h.unitId, 'HELD', 'VACANT', 'HOLD_RELEASED', h.id);
      }
      await q.query('DELETE FROM bills WHERE account_id=$1 AND contract_id=$2', [acct, req.params.id]);
      await q.query('DELETE FROM contract_events WHERE account_id=$1 AND contract_id=$2', [acct, req.params.id]);
      await q.query('DELETE FROM contracts WHERE account_id=$1 AND id=$2', [acct, req.params.id]);
    });
    res.status(204).end();
  });

  // ----- Kích hoạt: một giao dịch, có khóa -----
  const activateBody = z.object({ method: payMethod, amount: money, freeReason: z.string().trim().min(1).max(300).nullish() });

  r.post('/:id/activate', idempotent(db, async ({ q, acct, req }) => {
    const b = parse(activateBody, req.body);
    const [c] = await q.query<any>('SELECT * FROM contracts WHERE account_id=$1 AND id=$2 FOR UPDATE', [acct, req.params.id]);
    if (!c) throw notFound();
    if (c.status !== 'DRAFT') throw conflict('ALREADY_PROCESSED', 'Hợp đồng đã được kích hoạt hoặc đã đóng.');
    // Khóa dòng ngăn: hai request cùng thuê một ngăn sẽ nối đuôi nhau, request sau thấy ngăn đã RENTED.
    const [unit] = await q.query<any>('SELECT * FROM units WHERE account_id=$1 AND id=$2 FOR UPDATE', [acct, c.unitId]);
    const [hold] = await q.query<any>(`SELECT id FROM holds WHERE account_id=$1 AND unit_id=$2 AND contract_id=$3 AND status='CONVERTED' FOR UPDATE`, [acct, unit.id, c.id]);
    if (!(unit.status === 'VACANT' || (unit.status === 'HELD' && hold))) throw conflict('UNIT_NOT_VACANT', 'Ngăn không còn trống.', { unitId: unit.id });
    const [bill] = await q.query<any>(
      `SELECT * FROM bills WHERE account_id=$1 AND contract_id=$2 AND kind='FIRST_PAYMENT' AND status='OPEN' FOR UPDATE`, [acct, c.id]);
    if (!bill) throw conflict('ALREADY_PROCESSED', 'Phiếu thu kỳ đầu đã được xử lý.');

    const free = b.method === 'FREE';
    if (free) {
      if (!b.freeReason) throw unprocessable('FREE_REASON_REQUIRED', 'Miễn thu cần ghi lý do.');
    } else if (b.amount < bill.total) {
      throw conflict('PAYMENT_INCOMPLETE', 'Chưa thu đủ kỳ đầu và tiền cọc.', { due: bill.total, paid: b.amount });
    } else if (b.amount > bill.total) {
      throw unprocessable('OVERPAYMENT', 'Số tiền thu vượt quá số cần thu.', { due: bill.total });
    }
    let shiftId: string | null = null;
    if (b.method === 'CASH') {
      const s = await openShiftOf(q, acct);
      if (!s) throw conflict('SHIFT_NOT_OPEN', 'Cần mở ca trước khi thu tiền mặt.');
      shiftId = s.id;
    }
    if (c.promotionCode) {
      // tăng lượt dùng nguyên tử; hết lượt giữa chừng thì từ chối
      const up = await q.query(`UPDATE promotions SET used_count = used_count + 1 WHERE account_id=$1 AND code=$2 AND (max_uses IS NULL OR used_count < max_uses) RETURNING id`, [acct, c.promotionCode]);
      if (!up.length) throw unprocessable('PROMOTION_INVALID', 'Mã ưu đãi đã hết lượt.');
    }

    const paymentId = newId();
    const amount = free ? 0 : bill.total;
    const depositPart = free ? 0 : c.deposit;
    await q.query(
      `INSERT INTO payments (account_id, id, bill_id, contract_id, method, amount, deposit_part, shift_id, free_reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [acct, paymentId, bill.id, c.id, b.method, amount, depositPart, shiftId, free ? b.freeReason : null],
    );
    await q.query(`UPDATE bills SET status=$3, paid_at=now() WHERE account_id=$1 AND id=$2`, [acct, bill.id, free ? 'FREE' : 'PAID']);
    await q.query(
      `INSERT INTO contract_periods (account_id, id, contract_id, from_date, to_date, amount, payment_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [acct, newId(), c.id, c.startDate, c.endDate, bill.subtotal - bill.discount, paymentId],
    );
    if (depositPart > 0) {
      await q.query(`INSERT INTO deposit_entries (account_id, id, contract_id, kind, amount, note) VALUES ($1,$2,$3,'IN',$4,'Cọc khi kích hoạt')`,
        [acct, newId(), c.id, depositPart]);
    }
    await q.query(`UPDATE contracts SET status='ACTIVE', activated_at=now(), free_reason=$3 WHERE account_id=$1 AND id=$2`, [acct, c.id, free ? b.freeReason : null]);
    await q.query(`UPDATE units SET had_contract = true WHERE account_id=$1 AND id=$2`, [acct, unit.id]);
    await logUnitStatus(q, acct, unit.id, unit.status, 'RENTED', 'CONTRACT_ACTIVATED', c.id);
    if (hold) await q.query(`UPDATE holds SET status='CONVERTED' WHERE account_id=$1 AND id=$2`, [acct, hold.id]);
    if (c.staffId && !free) await earnCommission(q, acct, c, bill.subtotal - bill.discount);
    await contractEvent(q, acct, c.id, 'ACTIVATED', free ? `Kích hoạt (miễn thu: ${b.freeReason})` : `Kích hoạt, thu ${amount.toLocaleString('vi-VN')}đ`);
    return {
      body: { status: 'ACTIVE', unit: { id: unit.id, status: 'RENTED' },
              payment: { id: paymentId, method: b.method, amount, depositPart, billId: bill.id } },
    };
  }));

  return r;
}
