import { Router } from 'express';
import type { Db, Queryable } from '../db/driver';
import { crud, ts } from '../lib/crud';
import { dateStr, z } from '../lib/validate';
import { newId } from '../lib/util';
import { Table } from '../lib/table';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** Hoa hồng: sinh một lần khi hợp đồng có hiệu lực và kỳ đầu đã thu đủ. */
export async function earnCommission(q: Queryable, acct: string, c: any, rentAmount: number) {
  if (!c.staffId || rentAmount <= 0) return;
  const [rule] = await q.query<any>('SELECT * FROM commission_rules WHERE account_id=$1 AND active ORDER BY seq DESC LIMIT 1', [acct]);
  if (!rule) return;
  await q.query(
    `INSERT INTO commission_entries (account_id,id,contract_id,staff_id,rule_id,amount,kind) VALUES ($1,$2,$3,$4,$5,$6,'EARN')`,
    [acct, newId(), c.id, c.staffId, rule.id, Math.round((rentAmount * Number(rule.ratePct)) / 100)],
  );
}

/** Trả ngăn trong `clawbackDays` kể từ lúc kích hoạt → ghi dòng âm đảo hoa hồng (sổ chỉ ghi thêm). */
export async function clawbackCommission(q: Queryable, acct: string, contractId: string, activatedAt: Date | null) {
  if (!activatedAt) return;
  const earns = await q.query<any>(
    `SELECT e.*, r.clawback_days FROM commission_entries e LEFT JOIN commission_rules r ON r.account_id=e.account_id AND r.id=e.rule_id
     WHERE e.account_id=$1 AND e.contract_id=$2 AND e.kind='EARN'
       AND NOT EXISTS (SELECT 1 FROM commission_entries x WHERE x.account_id=e.account_id AND x.contract_id=e.contract_id AND x.kind='CLAWBACK' AND x.rule_id IS NOT DISTINCT FROM e.rule_id AND x.staff_id=e.staff_id)`,
    [acct, contractId]);
  const days = (Date.now() - new Date(activatedAt).getTime()) / 86_400_000;
  for (const e of earns) {
    if (days <= (e.clawbackDays ?? 0)) {
      await q.query(`INSERT INTO commission_entries (account_id,id,contract_id,staff_id,rule_id,amount,kind) VALUES ($1,$2,$3,$4,$5,$6,'CLAWBACK')`,
        [acct, newId(), contractId, e.staffId, e.ruleId, -e.amount]);
    }
  }
}

export function staffRouter(db: Db) {
  const r = Router();
  crud(r, db, '/staff', { table: 'staff', filters: ['position'], search: ['name', 'phone'], shape: {
    name: z.string().trim().min(1).max(100), phone: z.string().max(30).default(''),
    position: z.enum(['MANAGER', 'RECEPTION', 'SECURITY', 'CLEANER', 'PORTER']) } });
  crud(r, db, '/staff-schedules', { table: 'staff_schedules', filters: ['staffId', 'date'], dateCol: 'date', shape: {
    staffId: z.string().min(1), date: dateStr, fromTime: time, toTime: time, zoneId: z.string().nullish() } });
  crud(r, db, '/commission-rules', { table: 'commission_rules', shape: {
    name: z.string().trim().min(1).max(100), ratePct: z.number().min(0).max(100), clawbackDays: z.number().int().min(0).max(365).default(30), active: z.boolean().default(true) } });

  const entries = new Table('commission_entries', [], { paginated: true });
  r.get('/commission-entries', async (req, res) => {
    const qs = req.query as Record<string, string | undefined>;
    const where: string[] = []; const params: unknown[] = [];
    if (qs.staffId) { where.push('staff_id = ?'); params.push(qs.staffId); }
    if (qs.contractId) { where.push('contract_id = ?'); params.push(qs.contractId); }
    res.json(await entries.list(db, req.auth!.accountId, { where: where.join(' AND ') || undefined, params, limit: Number(qs.limit) || 50, cursor: qs.cursor }));
  });
  return r;
}
void ts;
