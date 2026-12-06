import type { Queryable } from '../db/driver';
import { todayIn } from './util';
import { config } from '../config';

export async function audit(
  q: Queryable, acct: string, action: string, entity: string, entityId: string | null,
  oldValue: unknown, newValue: unknown,
) {
  await q.query(
    `INSERT INTO admin_actions (account_id, action, entity, entity_id, old_value, new_value) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb)`,
    [acct, action, entity, entityId, oldValue == null ? null : JSON.stringify(oldValue), newValue == null ? null : JSON.stringify(newValue)],
  );
}

/** Số thứ tự tăng dần theo từng tài khoản (mã hợp đồng HD1001, ...). Gọi trong giao dịch. */
export async function nextSeq(q: Queryable, acct: string, name: string, start = 1): Promise<number> {
  const r = await q.query<{ value: number }>(
    `INSERT INTO counters (account_id, name, value) VALUES ($1,$2,$3)
     ON CONFLICT (account_id, name) DO UPDATE SET value = counters.value + 1 RETURNING value`,
    [acct, name, start],
  );
  return r[0].value;
}

export async function siteTimezone(q: Queryable, acct: string): Promise<string> {
  const r = await q.query<{ timezone: string }>('SELECT timezone FROM sites WHERE account_id = $1', [acct]);
  return r[0]?.timezone ?? config.defaultTimezone;
}
export const siteToday = async (q: Queryable, acct: string) => todayIn(await siteTimezone(q, acct));

export async function logUnitStatus(
  q: Queryable, acct: string, unitId: string, from: string | null, to: string, reason = '', ref: string | null = null,
) {
  await q.query(
    `INSERT INTO unit_status_log (account_id, unit_id, from_status, to_status, reason, ref) VALUES ($1,$2,$3,$4,$5,$6)`,
    [acct, unitId, from, to, reason, ref],
  );
  await q.query(`UPDATE units SET status = $3, status_since = now() WHERE account_id = $1 AND id = $2`, [acct, unitId, to]);
}

export async function contractEvent(q: Queryable, acct: string, contractId: string, kind: string, text: string) {
  await q.query(`INSERT INTO contract_events (account_id, contract_id, kind, text) VALUES ($1,$2,$3,$4)`, [acct, contractId, kind, text]);
}

export const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : (d as string | null));
