import type { Queryable } from '../db/driver';
import { conflict, unprocessable } from './errors';
import { newId } from './util';

export async function openShiftOf(q: Queryable, acct: string) {
  const [s] = await q.query<any>('SELECT * FROM shifts WHERE account_id=$1 AND closed_at IS NULL', [acct]);
  return s ?? null;
}

/** Tiền mặt phải gắn vào ca đang mở (để đối soát két). Không phải tiền mặt thì trả null. */
export async function shiftFor(q: Queryable, acct: string, method: string): Promise<string | null> {
  if (method !== 'CASH') return null;
  const s = await openShiftOf(q, acct);
  if (!s) throw conflict('SHIFT_NOT_OPEN', 'Cần mở ca trước khi thu/chi tiền mặt.');
  return s.id;
}

export interface PaymentIn {
  billId: string; contractId?: string | null; method: 'CASH' | 'TRANSFER' | 'FREE'; amount: number;
  depositPart?: number; latePart?: number; category?: 'RENT' | 'SERVICE' | 'RETAIL' | 'LATE_FEE'; freeReason?: string | null;
}

/** Kiểm tra số tiền khách đưa so với số cần thu (thu đủ, không thu thiếu/thừa, không ghi nợ). */
export function checkAmount(method: string, given: number, due: number, freeReason?: string | null) {
  if (method === 'FREE') {
    if (!freeReason) throw unprocessable('FREE_REASON_REQUIRED', 'Miễn thu cần ghi lý do.');
    return;
  }
  if (given < due) throw conflict('PAYMENT_INCOMPLETE', 'Chưa thu đủ.', { due, paid: given });
  if (given > due) throw unprocessable('OVERPAYMENT', 'Số tiền thu vượt quá số cần thu.', { due });
}

export async function addPayment(q: Queryable, acct: string, p: PaymentIn) {
  const shiftId = await shiftFor(q, acct, p.method);
  const free = p.method === 'FREE';
  const id = newId();
  const [row] = await q.query<any>(
    `INSERT INTO payments (account_id,id,bill_id,contract_id,method,amount,deposit_part,late_fee_part,category,shift_id,free_reason)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [acct, id, p.billId, p.contractId ?? null, p.method, free ? 0 : p.amount, free ? 0 : p.depositPart ?? 0, free ? 0 : p.latePart ?? 0,
     p.category ?? 'RENT', shiftId, free ? p.freeReason ?? null : null],
  );
  await q.query(`UPDATE bills SET status=$3, paid_at=now() WHERE account_id=$1 AND id=$2`, [acct, p.billId, free ? 'FREE' : 'PAID']);
  return row;
}

export async function addRefund(
  q: Queryable, acct: string,
  r: { contractId?: string | null; billId?: string | null; method: 'CASH' | 'TRANSFER'; amount: number; depositPart?: number; reason?: string },
) {
  const shiftId = await shiftFor(q, acct, r.method);
  const [row] = await q.query<any>(
    `INSERT INTO refunds (account_id,id,contract_id,bill_id,method,amount,deposit_part,shift_id,reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [acct, newId(), r.contractId ?? null, r.billId ?? null, r.method, r.amount, r.depositPart ?? 0, shiftId, r.reason ?? ''],
  );
  return row;
}

export async function newBill(
  q: Queryable, acct: string,
  b: { contractId?: string | null; kind: string; subtotal: number; discount?: number; lateFee?: number; depositPart?: number; note?: string; items?: unknown; policies?: unknown; bank?: unknown },
) {
  const discount = b.discount ?? 0; const lateFee = b.lateFee ?? 0;
  const total = b.subtotal - discount + lateFee + (b.depositPart ?? 0);
  const id = newId();
  await q.query(
    `INSERT INTO bills (account_id,id,contract_id,kind,status,subtotal,discount,late_fee,total,deposit_part,note,items,policy_snapshot,bank_snapshot)
     VALUES ($1,$2,$3,$4,'OPEN',$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::jsonb)`,
    [acct, id, b.contractId ?? null, b.kind, b.subtotal, discount, lateFee, total, b.depositPart ?? 0, b.note ?? '',
     b.items ? JSON.stringify(b.items) : null, JSON.stringify(b.policies ?? []), b.bank ? JSON.stringify(b.bank) : null],
  );
  return { id, total };
}
