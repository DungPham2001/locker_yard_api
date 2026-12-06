import { Router } from 'express';
import type { Db, Queryable } from '../db/driver';
import { Table } from '../lib/table';
import { parse, z, money, payMethod } from '../lib/validate';
import { idempotent } from '../lib/idempotency';
import { conflict, notFound, unprocessable } from '../lib/errors';
import { audit, contractEvent } from '../lib/shared';
import { newId } from '../lib/util';
import { openShift } from './contracts';
import { takeSnapshots } from '../lib/snapshots';

const bills = new Table('bills', ['contractId', 'kind', 'status', 'subtotal', 'discount', 'total', 'note', 'paidAt', 'policySnapshot', 'bankSnapshot'], { paginated: true, json: ['policySnapshot', 'bankSnapshot'] });
const cashEntries = new Table('cash_entries', ['shiftId', 'kind', 'amount', 'note'], { paginated: true });

// ---------- VietQR (EMVCo, NAPAS 247) ----------
const tlv = (tag: string, v: string) => tag + String(v.length).padStart(2, '0') + v;
function crc16(s: string) {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
export function vietQrPayload(bin: string, accountNo: string, amount: number, content: string) {
  const merchant = tlv('00', 'A000000727') + tlv('01', tlv('00', bin) + tlv('01', accountNo)) + tlv('02', 'QRIBFTTA');
  const body = tlv('00', '01') + tlv('01', '12') + tlv('38', merchant) + tlv('53', '704') + tlv('54', String(amount)) +
    tlv('58', 'VN') + tlv('62', tlv('08', content)) + '6304';
  return body + crc16(body);
}

/** Tiền mặt kỳ vọng trong két = đầu ca + tiền mặt thu + thu khác − chi tiền mặt. */
export async function shiftTotals(q: Queryable, acct: string, shift: any) {
  const [p] = await q.query<{ s: number }>(`SELECT COALESCE(sum(amount),0) AS s FROM payments WHERE account_id=$1 AND shift_id=$2 AND method='CASH'`, [acct, shift.id]);
  const [e] = await q.query<{ i: number; o: number }>(
    `SELECT COALESCE(sum(amount) FILTER (WHERE kind='IN'),0) AS i, COALESCE(sum(amount) FILTER (WHERE kind='OUT'),0) AS o FROM cash_entries WHERE account_id=$1 AND shift_id=$2`,
    [acct, shift.id]);
  const [rf] = await q.query<{ s: number }>(`SELECT COALESCE(sum(amount),0) AS s FROM refunds WHERE account_id=$1 AND shift_id=$2 AND method='CASH'`, [acct, shift.id]);
  const cashCollected = p.s + e.i;
  const cashOut = e.o + rf.s; // chi tiền mặt + hoàn tiền mặt
  return { cashCollected, cashOut, expectedInDrawer: shift.openCash + cashCollected - cashOut };
}

export function billingRouter(db: Db) {
  const r = Router();

  // ===== Phiếu thu =====
  r.get('/bills', async (req, res) => {
    const qs = req.query as Record<string, string | undefined>;
    const where: string[] = []; const params: unknown[] = [];
    if (qs.status) { where.push('status = ?'); params.push(qs.status); }
    if (qs.contractId) { where.push('contract_id = ?'); params.push(qs.contractId); }
    res.json(await bills.list(db, req.auth!.accountId, { where: where.join(' AND ') || undefined, params, limit: Number(qs.limit) || 50, cursor: qs.cursor }));
  });

  const billBody = z.object({ contractId: z.string().nullish(), subtotal: z.number().int().positive(), note: z.string().max(300).default('') });
  r.post('/bills', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(billBody, req.body);
    const out = await db.tx(async (q) => {
      if (b.contractId) await q.query('SELECT 1 FROM contracts WHERE account_id=$1 AND id=$2', [acct, b.contractId]).then((x) => { if (!x.length) throw notFound('Hợp đồng không tồn tại.'); });
      const snaps = await takeSnapshots(q, acct);
      return bills.insert(q, acct, { contractId: b.contractId ?? null, kind: 'OTHER', status: 'OPEN', subtotal: b.subtotal, total: b.subtotal, note: b.note,
        policySnapshot: snaps.policies, bankSnapshot: snaps.bank });
    });
    res.status(201).json(out);
  });

  r.get('/bills/:id', async (req, res) => res.json(await bills.need(db, req.auth!.accountId, req.params.id)));

  const mustBeOpen = (b: any) => { if (b.status !== 'OPEN') throw conflict('ALREADY_PROCESSED', 'Phiếu không còn ở trạng thái mở.'); };
  const protectFirst = (b: any) => { if (b.kind === 'FIRST_PAYMENT') throw conflict('BILL_REQUIRES_ACTIVATION', 'Phiếu kỳ đầu của hợp đồng chỉ xử lý qua hợp đồng.'); };

  r.patch('/bills/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(z.object({ note: z.string().max(300).optional(), subtotal: z.number().int().positive().optional(), status: z.literal('CANCELLED').optional() }), req.body);
    const out = await db.tx(async (q) => {
      const cur: any = await bills.need(q, acct, req.params.id, true);
      mustBeOpen(cur); protectFirst(cur);
      const patch: Record<string, unknown> = { note: b.note, status: b.status };
      if (b.subtotal !== undefined) { patch.subtotal = b.subtotal; patch.total = b.subtotal - cur.discount; }
      return bills.update(q, acct, cur.id, patch);
    });
    res.json(out);
  });

  r.delete('/bills/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    await db.tx(async (q) => {
      const cur: any = await bills.need(q, acct, req.params.id, true);
      mustBeOpen(cur); protectFirst(cur);
      await bills.remove(q, acct, cur.id);
    });
    res.status(204).end();
  });

  r.post('/bills/:id/discounts', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(z.object({ amount: z.number().int().positive(), reason: z.string().trim().min(1).max(200) }), req.body);
    const out = await db.tx(async (q) => {
      const cur: any = await bills.need(q, acct, req.params.id, true);
      mustBeOpen(cur); protectFirst(cur);
      const discount = cur.discount + b.amount;
      if (discount > cur.subtotal) throw unprocessable('DISCOUNT_TOO_LARGE', 'Giảm giá vượt quá giá trị phiếu.');
      await audit(q, acct, 'DISCOUNT', 'bill', cur.id, { discount: cur.discount }, { discount, reason: b.reason });
      return bills.update(q, acct, cur.id, { discount, total: cur.subtotal - discount });
    });
    res.json(out);
  });

  r.post('/bills/:id/reopen', async (req, res) => {
    const acct = req.auth!.accountId;
    const out = await db.tx(async (q) => {
      const cur: any = await bills.need(q, acct, req.params.id, true);
      if (cur.status !== 'CANCELLED') throw conflict('ALREADY_PROCESSED', 'Chỉ mở lại được phiếu đã hủy.');
      return bills.update(q, acct, cur.id, { status: 'OPEN' });
    });
    res.json(out);
  });

  r.get('/bills/:id/payment-qr', async (req, res) => {
    const acct = req.auth!.accountId;
    const bill: any = await bills.need(db, acct, req.params.id);
    // Dùng bản chụp ngân hàng lúc tạo phiếu; phiếu cũ chưa có thì lấy thông tin hiện hành.
    const bank = bill.bankSnapshot ?? (await takeSnapshots(db, acct)).bank;
    if (!bank) throw conflict('BANK_INFO_MISSING', 'Chưa cài thông tin ngân hàng nhận chuyển khoản.');
    const word = bill.kind === 'RENEW' ? 'GIAHAN' : bill.kind === 'FIRST_PAYMENT' ? 'THUE' : 'PHIEU';
    const transferContent = `${word} ${bill.contractId ?? bill.id.slice(0, 8)}`.slice(0, 25);
    res.json({
      amount: bill.total, transferContent,
      bankSnapshot: { bankCode: bank.bankCode, bankName: bank.bankName, accountNo: bank.accountNo, holderName: bank.holderName },
      qrPayload: vietQrPayload(bank.bin, bank.accountNo, bill.total, transferContent),
    });
  });

  // ===== Thanh toán (chỉ ghi thêm) =====
  r.get('/payments', async (req, res) => {
    const acct = req.auth!.accountId;
    const qs = req.query as Record<string, string | undefined>;
    const params: unknown[] = [acct]; const where = ['account_id = $1'];
    for (const [k, col] of [['billId', 'bill_id'], ['contractId', 'contract_id'], ['shiftId', 'shift_id']] as const) {
      if (qs[k]) { params.push(qs[k]); where.push(`${col} = $${params.length}`); }
    }
    if (qs.from) { params.push(qs.from); where.push(`at >= $${params.length}::date`); }
    if (qs.to) { params.push(qs.to); where.push(`at < ($${params.length}::date + 1)`); }
    if (qs.cursor) { params.push(Number(Buffer.from(qs.cursor, 'base64url').toString())); where.push(`seq < $${params.length}`); }
    const limit = Math.min(Number(qs.limit) || 50, 200);
    params.push(limit + 1);
    const rows = await db.query<any>(`SELECT * FROM payments WHERE ${where.join(' AND ')} ORDER BY seq DESC LIMIT $${params.length}`, params);
    const more = rows.length > limit;
    const items = more ? rows.slice(0, limit) : rows;
    res.json({ items, nextCursor: more ? Buffer.from(String(items[items.length - 1].seq)).toString('base64url') : null });
  });

  /**
   * Ghi nhận thu tiền cho một phiếu. Máy chủ không biết khách đã chuyển khoản thật chưa:
   * nhân viên tự đối chiếu rồi mới gọi endpoint này.
   */
  r.post('/payments', idempotent(db, async ({ q, acct, req }) => {
    const b = parse(z.object({ billId: z.string().min(1), method: payMethod, amount: money, freeReason: z.string().trim().min(1).max(300).nullish() }), req.body);
    const bill: any = await bills.need(q, acct, b.billId, true);
    mustBeOpen(bill); protectFirst(bill);
    const free = b.method === 'FREE';
    if (free && !b.freeReason) throw unprocessable('FREE_REASON_REQUIRED', 'Miễn thu cần ghi lý do.');
    if (!free && b.amount < bill.total) throw conflict('PAYMENT_INCOMPLETE', 'Chưa thu đủ.', { due: bill.total, paid: b.amount });
    if (!free && b.amount > bill.total) throw unprocessable('OVERPAYMENT', 'Số tiền thu vượt quá số cần thu.', { due: bill.total });
    let shiftId: string | null = null;
    if (b.method === 'CASH') {
      const s = await openShift(q, acct);
      if (!s) throw conflict('SHIFT_NOT_OPEN', 'Cần mở ca trước khi thu tiền mặt.');
      shiftId = s.id;
    }
    const id = newId();
    const amount = free ? 0 : bill.total;
    const [p] = await q.query<any>(
      `INSERT INTO payments (account_id, id, bill_id, contract_id, method, amount, shift_id, free_reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [acct, id, bill.id, bill.contractId, b.method, amount, shiftId, free ? b.freeReason : null]);
    await q.query(`UPDATE bills SET status=$3, paid_at=now() WHERE account_id=$1 AND id=$2`, [acct, bill.id, free ? 'FREE' : 'PAID']);
    if (bill.contractId) await contractEvent(q, acct, bill.contractId, 'PAYMENT', `Thu ${amount.toLocaleString('vi-VN')}đ (${b.method})`);
    return { status: 201, body: p };
  }));

  // ===== Sổ cọc =====
  r.get('/deposit-entries', async (req, res) => {
    const acct = req.auth!.accountId;
    const contractId = typeof req.query.contractId === 'string' ? req.query.contractId : null;
    const rows = await db.query<any>(
      `SELECT * FROM deposit_entries WHERE account_id=$1 ${contractId ? 'AND contract_id=$2' : ''} ORDER BY seq`, contractId ? [acct, contractId] : [acct]);
    const held = rows.reduce((s, e) => s + (e.kind === 'IN' ? e.amount : -e.amount), 0);
    res.json({ items: rows, held });
  });

  r.post('/deposit-entries', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(z.object({ contractId: z.string().min(1), kind: z.enum(['IN', 'OUT', 'DEDUCT']), amount: z.number().int().positive(), note: z.string().max(300).default('') }), req.body);
    const out = await db.tx(async (q) => {
      const [c] = await q.query('SELECT id FROM contracts WHERE account_id=$1 AND id=$2 FOR UPDATE', [acct, b.contractId]);
      if (!c) throw notFound('Hợp đồng không tồn tại.');
      if (b.kind !== 'IN') {
        const [h] = await q.query<{ held: number }>(
          `SELECT COALESCE(sum(CASE WHEN kind='IN' THEN amount ELSE -amount END),0) AS held FROM deposit_entries WHERE account_id=$1 AND contract_id=$2`, [acct, b.contractId]);
        if (b.amount > h.held) throw unprocessable('DEPOSIT_INSUFFICIENT', 'Vượt quá tiền cọc đang giữ.', { held: h.held });
      }
      return (await q.query<any>(
        `INSERT INTO deposit_entries (account_id, id, contract_id, kind, amount, note) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [acct, newId(), b.contractId, b.kind, b.amount, b.note]))[0];
    });
    res.status(201).json(out);
  });

  // ===== Ca làm việc =====
  const shiftView = async (q: Queryable, acct: string, s: any) => {
    const base = { id: s.id, openedAt: s.openedAt, openedBy: s.openedBy, openCash: s.openCash, closedAt: s.closedAt };
    if (!s.closedAt) return { ...base, ...(await shiftTotals(q, acct, s)), status: 'OPEN' };
    return { ...base, expected: s.expectedCash, counted: s.countedCash, difference: s.difference, status: s.result };
  };

  r.post('/shifts/open', idempotent(db, async ({ q, acct, req }) => {
    const { openCash } = parse(z.object({ openCash: money }), req.body);
    if (await openShift(q, acct)) throw conflict('SHIFT_ALREADY_OPEN', 'Đang có ca mở.');
    const [a] = await q.query<any>('SELECT display_name FROM accounts WHERE id=$1', [acct]);
    const [s] = await q.query<any>(`INSERT INTO shifts (account_id, id, opened_by, open_cash) VALUES ($1,$2,$3,$4) RETURNING *`, [acct, newId(), a.displayName, openCash]);
    return { status: 201, body: await shiftView(q, acct, s) };
  }));

  r.post('/shifts/:id/close', idempotent(db, async ({ q, acct, req }) => {
    const { countedCash } = parse(z.object({ countedCash: money }), req.body);
    const [s] = await q.query<any>('SELECT * FROM shifts WHERE account_id=$1 AND id=$2 FOR UPDATE', [acct, req.params.id]);
    if (!s) throw notFound();
    if (s.closedAt) throw conflict('ALREADY_PROCESSED', 'Ca đã đóng.');
    const { expectedInDrawer } = await shiftTotals(q, acct, s);
    const difference = countedCash - expectedInDrawer;
    const result = difference === 0 ? 'MATCH' : difference > 0 ? 'OVER' : 'SHORT';
    // Chênh lệch chỉ được ghi lại, không tự điều chỉnh sổ.
    await q.query(`UPDATE shifts SET closed_at=now(), expected_cash=$3, counted_cash=$4, difference=$5, result=$6 WHERE account_id=$1 AND id=$2`,
      [acct, s.id, expectedInDrawer, countedCash, difference, result]);
    return { body: { expected: expectedInDrawer, counted: countedCash, difference, status: result } };
  }));

  r.get('/shifts', async (req, res) => {
    const acct = req.auth!.accountId;
    const page = await new Table('shifts', [], { paginated: true }).list(db, acct, { limit: Number(req.query.limit) || 30, cursor: req.query.cursor as string | undefined });
    res.json({ items: await Promise.all(page.items.map((s) => shiftView(db, acct, s))), nextCursor: page.nextCursor });
  });
  r.get('/shifts/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    const [s] = await db.query<any>('SELECT * FROM shifts WHERE account_id=$1 AND id=$2', [acct, req.params.id]);
    if (!s) throw notFound();
    res.json(await shiftView(db, acct, s));
  });

  // ===== Thu/chi tiền mặt trong ca (chỉ khi ca đang mở) =====
  const cashBody = z.object({ kind: z.enum(['IN', 'OUT']), amount: z.number().int().positive(), note: z.string().max(300).default('') });
  const ensureOpenShiftOf = async (q: Queryable, acct: string, shiftId: string) => {
    const [s] = await q.query<any>('SELECT closed_at FROM shifts WHERE account_id=$1 AND id=$2 FOR UPDATE', [acct, shiftId]);
    if (!s || s.closedAt) throw conflict('SHIFT_NOT_OPEN', 'Ca đã đóng, không sửa được.');
  };
  r.get('/cash-entries', async (req, res) => {
    const shiftId = typeof req.query.shiftId === 'string' ? req.query.shiftId : null;
    res.json(await cashEntries.list(db, req.auth!.accountId, { where: shiftId ? 'shift_id = ?' : undefined, params: shiftId ? [shiftId] : [], cursor: req.query.cursor as string | undefined }));
  });
  r.post('/cash-entries', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(cashBody, req.body);
    const out = await db.tx(async (q) => {
      const s = await openShift(q, acct);
      if (!s) throw conflict('SHIFT_NOT_OPEN', 'Cần mở ca trước.');
      return cashEntries.insert(q, acct, { ...b, shiftId: s.id });
    });
    res.status(201).json(out);
  });
  r.patch('/cash-entries/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(cashBody.partial(), req.body);
    const out = await db.tx(async (q) => {
      const cur: any = await cashEntries.need(q, acct, req.params.id);
      await ensureOpenShiftOf(q, acct, cur.shiftId);
      return cashEntries.update(q, acct, cur.id, b);
    });
    res.json(out);
  });
  r.delete('/cash-entries/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    await db.tx(async (q) => {
      const cur: any = await cashEntries.need(q, acct, req.params.id);
      await ensureOpenShiftOf(q, acct, cur.shiftId);
      await cashEntries.remove(q, acct, cur.id);
    });
    res.status(204).end();
  });

  return r;
}
