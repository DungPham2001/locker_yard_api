import type { Db } from './db/driver';
import { contractEvent, logUnitStatus } from './lib/shared';

/**
 * Tác vụ định kỳ ở máy chủ (app không có tác vụ nền, không dùng push):
 *  1. nhả giữ chỗ hết hạn về VACANT; 2. hợp đồng ACTIVE hết kỳ → GRACE (theo múi giờ từng cơ sở).
 * Khóa advisory để nhiều bản máy chủ chạy cùng lúc thì chỉ một bản làm việc.
 */
export async function runJobs(db: Db) {
  return db.tx(async (q) => {
    const [lock] = await q.query<{ ok: boolean }>('SELECT pg_try_advisory_xact_lock(727001) AS ok');
    if (!lock.ok) return { skipped: true, expiredHolds: 0, toGrace: 0 };

    const holds = await q.query<any>(`UPDATE holds SET status='EXPIRED' WHERE status='ACTIVE' AND expires_at < now() RETURNING account_id, id, unit_id`);
    for (const h of holds) {
      const [u] = await q.query<any>('SELECT status FROM units WHERE account_id=$1 AND id=$2 FOR UPDATE', [h.accountId, h.unitId]);
      if (u?.status === 'HELD') await logUnitStatus(q, h.accountId, h.unitId, 'HELD', 'VACANT', 'HOLD_EXPIRED', h.id);
    }

    const cs = await q.query<any>(
      `UPDATE contracts c SET status='GRACE' FROM sites s
       WHERE s.account_id = c.account_id AND c.status = 'ACTIVE' AND c.end_date < (now() AT TIME ZONE s.timezone)::date
       RETURNING c.account_id, c.id, c.unit_id`);
    for (const c of cs) {
      const [u] = await q.query<any>('SELECT status FROM units WHERE account_id=$1 AND id=$2 FOR UPDATE', [c.accountId, c.unitId]);
      if (u?.status === 'RENTED') await logUnitStatus(q, c.accountId, c.unitId, 'RENTED', 'GRACE', 'PERIOD_ENDED', c.id);
      await contractEvent(q, c.accountId, c.id, 'GRACE', 'Hết kỳ, chuyển sang ân hạn');
    }
    // Khóa chống lặp giữ 48 giờ (tài liệu yêu cầu ít nhất 24 giờ).
    await q.query(`DELETE FROM idempotency_keys WHERE created_at < now() - interval '48 hours'`);
    return { skipped: false, expiredHolds: holds.length, toGrace: cs.length };
  });
}

export function startJobs(db: Db, everyMs = 60_000) {
  const tick = () => runJobs(db).catch((e) => console.error('[jobs]', e));
  tick();
  const t = setInterval(tick, everyMs);
  t.unref();
  return () => clearInterval(t);
}
