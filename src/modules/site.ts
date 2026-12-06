import { Router } from 'express';
import type { Db } from '../db/driver';
import { Table } from '../lib/table';
import { parse, z, dateStr, money } from '../lib/validate';
import { audit } from '../lib/shared';
import { badRequest, notFound } from '../lib/errors';

const policies = new Table('policies', ['kind', 'title', 'body', 'updatedAt'], { paginated: true });
const closedDates = new Table('closed_dates', ['date', 'note'], { paginated: true });

export const RULE_DEFAULTS = {
  graceDays: 7, holdMaxDays: 7, lateFeeRule: { type: 'NONE', amount: 0 },
  expiryNoticeDays: 7, longVacantDays: 30, noAccessDays: 90,
} as const;
const ruleSchemas: Record<string, z.ZodType> = {
  graceDays: z.number().int().min(0).max(90),
  holdMaxDays: z.number().int().min(1).max(60),
  lateFeeRule: z.object({ type: z.enum(['NONE', 'PER_DAY', 'FLAT']), amount: money }),
  expiryNoticeDays: z.number().int().min(1).max(60),
  longVacantDays: z.number().int().min(1).max(365),
  noAccessDays: z.number().int().min(1).max(730),
};
const STEPS = ['site', 'bank', 'sizes', 'units', 'policies', 'rules'];
const POLICY_KINDS = ['EARLY_RETURN', 'DEPOSIT_REFUND', 'EXPIRY_GRACE', 'PROHIBITED_GOODS', 'LIABILITY'] as const;

const isTz = (tz: string) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Giờ dạng HH:MM');

export function siteRouter(db: Db) {
  const r = Router();

  // ----- Cơ sở -----
  r.get('/site', async (req, res) => {
    const [s] = await db.query('SELECT * FROM sites WHERE account_id = $1', [req.auth!.accountId]);
    const { accountId, ...rest } = s;
    res.json(rest);
  });

  r.put('/site', async (req, res) => {
    const b = parse(
      z.object({
        name: z.string().trim().min(1).max(120), address: z.string().max(300).default(''), phone: z.string().max(30).default(''),
        openFrom: timeStr, openTo: timeStr, timezone: z.string().refine(isTz, 'Múi giờ không hợp lệ'),
        totalAreaCm2: z.number().int().nonnegative(),
      }),
      req.body,
    );
    const acct = req.auth!.accountId;
    const out = await db.tx(async (q) => {
      const [old] = await q.query('SELECT * FROM sites WHERE account_id = $1 FOR UPDATE', [acct]);
      const [n] = await q.query(
        `UPDATE sites SET name=$2, address=$3, phone=$4, open_from=$5, open_to=$6, timezone=$7, total_area_cm2=$8, updated_at=now()
         WHERE account_id=$1 RETURNING *`,
        [acct, b.name, b.address, b.phone, b.openFrom, b.openTo, b.timezone, b.totalAreaCm2],
      );
      await audit(q, acct, 'UPDATE', 'site', acct, old, n);
      return n;
    });
    const { accountId, ...rest } = out;
    res.json(rest);
  });

  // ----- Quy tắc vận hành -----
  const loadRules = async (acct: string) => {
    const rows = await db.query<{ key: string; value: unknown }>('SELECT key, value FROM site_rules WHERE account_id = $1', [acct]);
    const out: Record<string, unknown> = { ...RULE_DEFAULTS };
    for (const r of rows) out[r.key] = r.value;
    return out;
  };
  r.get('/site/rules', async (req, res) => res.json(await loadRules(req.auth!.accountId)));

  r.put('/site/rules/:key', async (req, res) => {
    const schema = ruleSchemas[req.params.key];
    if (!schema) throw notFound('Quy tắc không tồn tại.');
    const { value } = parse(z.object({ value: schema }), req.body);
    const acct = req.auth!.accountId;
    await db.tx(async (q) => {
      const [old] = await q.query<any>('SELECT value FROM site_rules WHERE account_id=$1 AND key=$2', [acct, req.params.key]);
      await q.query(
        `INSERT INTO site_rules (account_id, key, value) VALUES ($1,$2,$3::jsonb)
         ON CONFLICT (account_id, key) DO UPDATE SET value = EXCLUDED.value`,
        [acct, req.params.key, JSON.stringify(value)],
      );
      await audit(q, acct, 'UPDATE', 'site_rule', req.params.key, old?.value ?? (RULE_DEFAULTS as any)[req.params.key], value);
    });
    res.json({ key: req.params.key, value });
  });

  // ----- Ngân hàng -----
  r.get('/banks', async (_req, res) => res.json(await db.query('SELECT code, name, bin FROM banks ORDER BY name')));

  r.get('/bank-info', async (req, res) => {
    const [b] = await db.query('SELECT bank_code, account_no, holder_name FROM bank_info WHERE account_id = $1', [req.auth!.accountId]);
    res.json(b ?? null);
  });
  r.put('/bank-info', async (req, res) => {
    const b = parse(
      z.object({
        bankCode: z.string().min(1), accountNo: z.string().regex(/^\d{4,20}$/, 'Số tài khoản 4–20 chữ số'),
        holderName: z.string().trim().min(1).max(100),
      }),
      req.body,
    );
    const acct = req.auth!.accountId;
    const [bank] = await db.query('SELECT code FROM banks WHERE code = $1', [b.bankCode]);
    if (!bank) throw badRequest('Ngân hàng không có trong danh mục.', [{ field: 'bankCode', message: 'không hợp lệ' }]);
    const out = await db.tx(async (q) => {
      const [old] = await q.query('SELECT * FROM bank_info WHERE account_id=$1', [acct]);
      const [n] = await q.query(
        `INSERT INTO bank_info (account_id, bank_code, account_no, holder_name) VALUES ($1,$2,$3,$4)
         ON CONFLICT (account_id) DO UPDATE SET bank_code=EXCLUDED.bank_code, account_no=EXCLUDED.account_no, holder_name=EXCLUDED.holder_name
         RETURNING bank_code, account_no, holder_name`,
        [acct, b.bankCode, b.accountNo, b.holderName],
      );
      await audit(q, acct, 'UPDATE', 'bank_info', acct, old, n);
      return n;
    });
    res.json(out);
  });

  // ----- Chính sách -----
  const policyBody = z.object({ kind: z.enum(POLICY_KINDS), title: z.string().max(200).default(''), body: z.string().min(1).max(10_000) });
  r.get('/policies', async (req, res) => {
    const kind = typeof req.query.kind === 'string' ? req.query.kind : null;
    res.json(await policies.list(db, req.auth!.accountId, {
      where: kind ? 'kind = ?' : undefined, params: kind ? [kind] : [],
      limit: Number(req.query.limit) || 50, cursor: req.query.cursor as string | undefined,
    }));
  });
  r.post('/policies', async (req, res) => res.status(201).json(await policies.insert(db, req.auth!.accountId, parse(policyBody, req.body))));
  r.get('/policies/:id', async (req, res) => res.json(await policies.need(db, req.auth!.accountId, req.params.id)));
  r.patch('/policies/:id', async (req, res) => {
    const patch = parse(policyBody.partial(), req.body);
    res.json(await policies.update(db, req.auth!.accountId, req.params.id, { ...patch, updatedAt: new Date() }));
  });
  r.delete('/policies/:id', async (req, res) => {
    await policies.remove(db, req.auth!.accountId, req.params.id); // hợp đồng giữ bản chụp riêng nên xóa được
    res.status(204).end();
  });

  // ----- Ngày nghỉ -----
  const closedBody = z.object({ date: dateStr, note: z.string().max(200).default('') });
  r.get('/closed-dates', async (req, res) => {
    const { from, to } = req.query as Record<string, string | undefined>;
    const where: string[] = []; const params: unknown[] = [];
    if (from) { where.push('date >= ?'); params.push(from); }
    if (to) { where.push('date <= ?'); params.push(to); }
    res.json(await closedDates.list(db, req.auth!.accountId, {
      where: where.join(' AND ') || undefined, params, limit: Number(req.query.limit) || 100, cursor: req.query.cursor as string | undefined,
    }));
  });
  r.post('/closed-dates', async (req, res) => res.status(201).json(await closedDates.insert(db, req.auth!.accountId, parse(closedBody, req.body))));
  r.patch('/closed-dates/:id', async (req, res) => res.json(await closedDates.update(db, req.auth!.accountId, req.params.id, parse(closedBody.partial(), req.body))));
  r.delete('/closed-dates/:id', async (req, res) => { await closedDates.remove(db, req.auth!.accountId, req.params.id); res.status(204).end(); });

  // ----- Danh mục khởi động -----
  r.get('/setup-checklist', async (req, res) => {
    const rows = await db.query<{ step: string; done: boolean }>('SELECT step, done FROM setup_checklist WHERE account_id = $1', [req.auth!.accountId]);
    const m = new Map(rows.map((x) => [x.step, x.done]));
    res.json(STEPS.map((step) => ({ step, done: m.get(step) ?? false })));
  });
  r.patch('/setup-checklist/:step', async (req, res) => {
    if (!STEPS.includes(req.params.step)) throw notFound();
    const { done } = parse(z.object({ done: z.boolean() }), req.body);
    await db.query(
      `INSERT INTO setup_checklist (account_id, step, done) VALUES ($1,$2,$3)
       ON CONFLICT (account_id, step) DO UPDATE SET done = EXCLUDED.done`,
      [req.auth!.accountId, req.params.step, done],
    );
    res.json({ step: req.params.step, done });
  });

  return r;
}
