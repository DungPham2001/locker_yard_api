import type { Queryable } from '../db/driver';

/** Chụp bản sao chính sách và thông tin ngân hàng tại thời điểm tạo hợp đồng/phiếu. */
export async function takeSnapshots(q: Queryable, acct: string) {
  const pol = await q.query<any>('SELECT kind, title, body FROM policies WHERE account_id=$1 ORDER BY seq', [acct]);
  const [bank] = await q.query<any>(
    `SELECT b.code AS bank_code, b.name AS bank_name, b.bin, i.account_no, i.holder_name
     FROM bank_info i JOIN banks b ON b.code = i.bank_code WHERE i.account_id=$1`, [acct]);
  return { policies: pol, bank: bank ?? null };
}
