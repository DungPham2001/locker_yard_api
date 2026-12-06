import { Router } from 'express';
import type { Db } from '../db/driver';
import { crud, ts } from '../lib/crud';
import { Table } from '../lib/table';
import { parse, z, dateStr } from '../lib/validate';
import { audit, siteToday, siteTimezone } from '../lib/shared';
import { conflict, notFound } from '../lib/errors';
import { addDays, unaccent } from '../lib/util';

const REPEAT = ['DAILY', 'WEEKLY', 'MONTHLY'] as const;

function nextDue(due: Date, rule: string): Date {
  const d = new Date(due);
  if (rule === 'DAILY') d.setUTCDate(d.getUTCDate() + 1);
  else if (rule === 'WEEKLY') d.setUTCDate(d.getUTCDate() + 7);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d;
}

export function opsRouter(db: Db) {
  const r = Router();

  // ===== Nhật ký ra vào (nhập tay tại quầy) =====
  const access = new Table('access_logs', ['unitId', 'personName', 'authorizedId', 'inAt', 'outAt', 'afterHours'], { paginated: true });
  r.get('/access-logs', async (req, res) => {
    const qs = req.query as Record<string, string | undefined>;
    const where: string[] = []; const params: unknown[] = [];
    if (qs.inside === 'true') where.push('out_at IS NULL');
    if (qs.unitId) { where.push('unit_id = ?'); params.push(qs.unitId); }
    if (qs.from) { where.push('in_at >= ?::date'); params.push(qs.from); }
    if (qs.to) { where.push('in_at < (?::date + 1)'); params.push(qs.to); }
    res.json(await access.list(db, req.auth!.accountId, { where: where.join(' AND ') || undefined, params, limit: Number(qs.limit) || 50, cursor: qs.cursor }));
  });
  r.post('/access-logs', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(z.object({ unitId: z.string().min(1), personName: z.string().trim().min(1).max(120), authorizedId: z.string().nullish() }), req.body);
    const out = await db.tx(async (q) => {
      const [u] = await q.query('SELECT id FROM units WHERE account_id=$1 AND id=$2', [acct, b.unitId]);
      if (!u) throw notFound('Ngăn không tồn tại.');
      // afterHours do máy chủ tự gắn theo giờ mở cửa và ngày nghỉ của cơ sở
      const [site] = await q.query<any>('SELECT open_from, open_to, timezone FROM sites WHERE account_id=$1', [acct]);
      const hhmm = new Intl.DateTimeFormat('en-GB', { timeZone: site.timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
      const [closed] = await q.query('SELECT id FROM closed_dates WHERE account_id=$1 AND date=$2', [acct, await siteToday(q, acct)]);
      const afterHours = hhmm < site.openFrom || hhmm >= site.openTo || !!closed;
      return access.insert(q, acct, { ...b, afterHours });
    });
    res.status(201).json(out);
  });
  r.get('/access-logs/:id', async (req, res) => res.json(await access.need(db, req.auth!.accountId, req.params.id)));
  r.patch('/access-logs/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(z.object({ outAt: ts.optional(), personName: z.string().trim().min(1).max(120).optional() }), req.body);
    res.json(await db.tx(async (q) => {
      const cur: any = await access.need(q, acct, req.params.id, true);
      if (b.outAt === undefined && b.personName === undefined && !cur.outAt) b.outAt = new Date().toISOString();
      if (b.outAt && new Date(b.outAt) < new Date(cur.inAt)) throw conflict('INVALID_TIME', 'Giờ ra phải sau giờ vào.');
      return access.update(q, acct, cur.id, b);
    }));
  });
  r.delete('/access-logs/:id', async (req, res) => {
    const acct = req.auth!.accountId;
    const { reason } = parse(z.object({ reason: z.string().trim().min(1).max(300) }), { ...(req.body ?? {}), ...(typeof req.query.reason === 'string' ? { reason: req.query.reason } : {}) });
    await db.tx(async (q) => {
      const cur: any = await access.need(q, acct, req.params.id, true);
      await audit(q, acct, 'DELETE', 'access_log', cur.id, cur, { reason });
      await access.remove(q, acct, cur.id);
    });
    res.status(204).end();
  });
  r.get('/units/no-access', async (req, res) => {
    const acct = req.auth!.accountId;
    const days = Math.max(1, Number(req.query.days) || 90);
    const rows = await db.query<any>(
      `SELECT u.id AS unit_id, u.code AS unit_code, c.id AS contract_id, t.name AS tenant_name,
              (SELECT max(a.in_at) FROM access_logs a WHERE a.account_id=u.account_id AND a.unit_id=u.id) AS last_access_at
       FROM units u JOIN contracts c ON c.account_id=u.account_id AND c.unit_id=u.id AND c.status IN ('ACTIVE','GRACE')
       JOIN tenants t ON t.account_id=c.account_id AND t.id=c.tenant_id
       WHERE u.account_id=$1 AND COALESCE(c.activated_at, c.created_at) < now() - ($2 || ' days')::interval
         AND NOT EXISTS (SELECT 1 FROM access_logs a WHERE a.account_id=u.account_id AND a.unit_id=u.id AND a.in_at >= now() - ($2 || ' days')::interval)
       ORDER BY u.code`, [acct, String(days)]);
    res.json({ items: rows, nextCursor: null });
  });

  // ===== Sự cố, khiếu nại =====
  const resolveable = (path: string, table: string, shape: z.ZodRawShape, filters: string[]) => {
    const t = crud(r, db, path, { table, filters, search: Object.keys(shape).filter((k) => k === 'description' || k === 'subject'), serverCols: ['status', 'resolution', 'resolvedAt'], shape });
    r.post(`${path}/:id/resolve`, async (req, res) => {
      const acct = req.auth!.accountId;
      const { resolution } = parse(z.object({ resolution: z.string().trim().min(1).max(1000) }), req.body);
      res.json(await db.tx(async (q) => {
        const cur: any = await t.need(q, acct, req.params.id, true);
        if (cur.status === 'RESOLVED') throw conflict('ALREADY_PROCESSED', 'Đã xử lý xong.');
        return t.update(q, acct, cur.id, { status: 'RESOLVED', resolution, resolvedAt: new Date() });
      }));
    });
  };
  resolveable('/incidents', 'incidents', {
    unitId: z.string().nullish(), kind: z.enum(['LEAK', 'PEST', 'SMELL', 'POWER', 'DOOR_STUCK', 'TRESPASS', 'OTHER']), description: z.string().max(2000).default(''),
  }, ['status', 'kind', 'unitId']);
  resolveable('/complaints', 'complaints', {
    tenantId: z.string().nullish(), subject: z.string().trim().min(1).max(200), description: z.string().max(2000).default(''),
  }, ['status', 'tenantId']);

  // ===== Kiểm tra định kỳ, checklist =====
  crud(r, db, '/inspections', { table: 'inspections', filters: ['unitId'], dateCol: 'dueDate', serverCols: ['doneAt'], shape: {
    unitId: z.string().nullish(), title: z.string().trim().min(1).max(200), dueDate: dateStr, note: z.string().max(1000).default('') } });
  r.post('/inspections/:id/done', async (req, res) => {
    const acct = req.auth!.accountId;
    const t = new Table('inspections', ['doneAt', 'note'], { paginated: true });
    res.json(await db.tx(async (q) => {
      const cur: any = await t.need(q, acct, req.params.id, true);
      if (cur.doneAt) throw conflict('ALREADY_PROCESSED', 'Đã hoàn thành.');
      return t.update(q, acct, cur.id, { doneAt: new Date() });
    }));
  });

  const runs = new Table('checklist_runs', ['kind', 'items', 'note'], { paginated: true, json: ['items'] });
  r.get('/checklist-runs', async (req, res) => {
    const kind = typeof req.query.kind === 'string' ? req.query.kind : null;
    res.json(await runs.list(db, req.auth!.accountId, { where: kind ? 'kind = ?' : undefined, params: kind ? [kind] : [], limit: Number(req.query.limit) || 30, cursor: req.query.cursor as string | undefined }));
  });
  r.post('/checklist-runs', async (req, res) => {
    const b = parse(z.object({ kind: z.enum(['OPEN', 'CLOSE']), items: z.array(z.object({ label: z.string().max(200), done: z.boolean() })).max(100), note: z.string().max(500).default('') }), req.body);
    res.status(201).json(await runs.insert(db, req.auth!.accountId, b));
  });
  r.get('/checklist-runs/:id', async (req, res) => res.json(await runs.need(db, req.auth!.accountId, req.params.id)));

  // ===== Cơ sở vật chất =====
  crud(r, db, '/vendors', { table: 'vendors', search: ['name', 'phone'], shape: { name: z.string().trim().min(1).max(120), phone: z.string().max(30).default(''), note: z.string().max(500).default('') } });
  r.get('/facilities/due', async (req, res) => {
    const acct = req.auth!.accountId;
    const days = Math.max(0, Number(req.query.days) || 7);
    const limit = addDays(await siteToday(db, acct), days);
    res.json({ items: await db.query('SELECT * FROM facilities WHERE account_id=$1 AND next_due_date IS NOT NULL AND next_due_date <= $2::date ORDER BY next_due_date', [acct, limit]), nextCursor: null });
  });
  crud(r, db, '/facilities', { table: 'facilities', filters: ['category', 'vendorId'], search: ['name'], shape: {
    name: z.string().trim().min(1).max(120), category: z.string().max(60).default(''), nextDueDate: dateStr.nullish(), intervalDays: z.number().int().positive().nullish(),
    vendorId: z.string().nullish(), note: z.string().max(500).default('') } });
  r.post('/facilities/:id/serviced', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(z.object({ text: z.string().max(500).default('Bảo trì định kỳ'), cost: z.number().int().nonnegative().default(0) }), req.body);
    res.json(await db.tx(async (q) => {
      const [f] = await q.query<any>('SELECT * FROM facilities WHERE account_id=$1 AND id=$2 FOR UPDATE', [acct, req.params.id]);
      if (!f) throw notFound();
      await new Table('facility_logs', ['facilityId', 'text', 'cost'], { paginated: true }).insert(q, acct, { facilityId: f.id, ...b });
      const next = f.intervalDays ? addDays(await siteToday(q, acct), f.intervalDays) : null;
      const [u] = await q.query('UPDATE facilities SET next_due_date=$3 WHERE account_id=$1 AND id=$2 RETURNING *', [acct, f.id, next]);
      return u;
    }));
  });
  crud(r, db, '/facility-logs', { table: 'facility_logs', filters: ['facilityId'], dateCol: 'at', shape: { facilityId: z.string().min(1), text: z.string().trim().min(1).max(500), cost: z.number().int().nonnegative().default(0) } });
  crud(r, db, '/utility-readings', { table: 'utility_readings', filters: ['kind'], dateCol: 'at', order: 'at DESC, seq DESC', shape: {
    kind: z.enum(['ELECTRIC', 'WATER']), reading: z.number().nonnegative(), at: dateStr, note: z.string().max(300).default('') } });

  // ===== Thiết bị an ninh (chỉ ghi chữ, không camera) =====
  crud(r, db, '/security-devices', { table: 'security_devices', search: ['name', 'location'], shape: {
    name: z.string().trim().min(1).max(120), kind: z.string().max(60).default(''), location: z.string().max(120).default(''), note: z.string().max(500).default('') } });
  crud(r, db, '/security-checks', { table: 'security_checks', filters: ['deviceId', 'result'], dateCol: 'at', shape: {
    deviceId: z.string().min(1), checkedBy: z.string().max(100).default(''), result: z.enum(['OK', 'ISSUE']).default('OK'), note: z.string().max(500).default('') } });

  // ===== Việc cần làm, ghi chú =====
  crud(r, db, '/notes', { table: 'notes', search: ['text'], shape: { text: z.string().trim().min(1).max(5000) } });
  const todos = crud(r, db, '/todos', { table: 'todos', search: ['title'], serverCols: ['doneAt'], shape: {
    title: z.string().trim().min(1).max(300), dueAt: ts.nullish(), repeatRule: z.enum(REPEAT).nullish() } });
  r.post('/todos/:id/done', async (req, res) => {
    const acct = req.auth!.accountId;
    res.json(await db.tx(async (q) => {
      const cur: any = await todos.need(q, acct, req.params.id, true);
      if (cur.doneAt) throw conflict('ALREADY_PROCESSED', 'Việc đã xong.');
      // việc lặp: xong lần này thì dời hạn sang lần sau, không đóng
      if (cur.repeatRule && cur.dueAt) return todos.update(q, acct, cur.id, { dueAt: nextDue(cur.dueAt, cur.repeatRule) });
      return todos.update(q, acct, cur.id, { doneAt: new Date() });
    }));
  });

  // ===== Tìm kiếm chung (không dấu; khớp đúng mã ngăn và SĐT trước) =====
  r.get('/search', async (req, res) => {
    const acct = req.auth!.accountId;
    const raw = String(req.query.q ?? '').trim();
    if (!raw) return void res.json({ units: [], tenants: [], contracts: [], products: [] });
    const q = unaccent(raw).replace(/[%_]/g, '');
    const digits = raw.replace(/\D/g, '');
    const [units, tenants, contracts, products] = await Promise.all([
      db.query(`SELECT u.id, u.code, u.status FROM units u WHERE u.account_id=$1 AND u.status<>'RETIRED' AND lower(u.code) LIKE $2
                ORDER BY (lower(u.code)=$3) DESC, u.code LIMIT 10`, [acct, `%${q}%`, q]),
      db.query(`SELECT id, name, phone FROM tenants WHERE account_id=$1 AND anonymized_at IS NULL AND search LIKE $2
                ORDER BY (regexp_replace(phone,'\\D','','g') = $3) DESC, name LIMIT 10`, [acct, `%${q}%`, digits || '-']),
      db.query(`SELECT c.id, c.status, u.code AS unit_code, t.name AS tenant_name FROM contracts c
                JOIN units u ON u.account_id=c.account_id AND u.id=c.unit_id JOIN tenants t ON t.account_id=c.account_id AND t.id=c.tenant_id
                WHERE c.account_id=$1 AND (lower(c.id) LIKE $2 OR t.search LIKE $2) ORDER BY (lower(c.id)=$3) DESC, c.seq DESC LIMIT 10`, [acct, `%${q}%`, q]),
      db.query(`SELECT id, name, price FROM stock_items WHERE account_id=$1 AND search LIKE $2 ORDER BY name LIMIT 10`, [acct, `%${q}%`]),
    ]);
    res.json({ units, tenants, contracts, products });
  });

  // ===== Nhập dữ liệu hàng loạt (dryRun) =====
  r.post('/import/units', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(z.object({ dryRun: z.boolean().default(false), rows: z.array(z.object({
      code: z.string().trim().min(1).max(20), zoneCode: z.string().min(1), sizeId: z.string().min(1), hasPower: z.boolean().default(false) })).min(1).max(1000) }), req.body);
    const out = await db.tx(async (q) => {
      const zs = new Map((await q.query<any>('SELECT id, code FROM zones WHERE account_id=$1', [acct])).map((z) => [z.code, z.id]));
      const ss = new Set((await q.query<any>('SELECT id FROM unit_sizes WHERE account_id=$1', [acct])).map((s) => s.id));
      const existing = new Set((await q.query<any>('SELECT code FROM units WHERE account_id=$1', [acct])).map((u) => u.code));
      const seen = new Set<string>(); const errors: { index: number; code: string; message: string }[] = [];
      b.rows.forEach((row, index) => {
        const problems = [!zs.has(row.zoneCode.toUpperCase()) && 'Khu không tồn tại', !ss.has(row.sizeId) && 'Cỡ ngăn không tồn tại',
          (existing.has(row.code) || seen.has(row.code)) && 'Mã ngăn bị trùng'].filter(Boolean) as string[];
        seen.add(row.code);
        if (problems.length) errors.push({ index, code: row.code, message: problems.join('; ') });
      });
      if (errors.length) return { ok: false as const, errors };
      if (b.dryRun) return { ok: true as const, dryRun: true, valid: b.rows.length };
      const unitsT = new Table('units', ['code', 'zoneId', 'sizeId', 'position', 'hasPower'], { paginated: true });
      const pos = new Map<string, number>();
      for (const row of b.rows) {
        const zid = zs.get(row.zoneCode.toUpperCase())!;
        if (!pos.has(zid)) pos.set(zid, (await q.query<any>('SELECT COALESCE(MAX(position+span),0) AS n FROM units WHERE account_id=$1 AND zone_id=$2', [acct, zid]))[0].n);
        const u: any = await unitsT.insert(q, acct, { code: row.code, zoneId: zid, sizeId: row.sizeId, position: pos.get(zid), hasPower: row.hasPower });
        pos.set(zid, pos.get(zid)! + 1);
        await q.query(`INSERT INTO unit_status_log (account_id, unit_id, from_status, to_status, reason) VALUES ($1,$2,NULL,'VACANT','IMPORTED')`, [acct, u.id]);
      }
      return { ok: true as const, dryRun: false, created: b.rows.length };
    });
    if (!out.ok) return void res.status(422).json({ code: 'IMPORT_INVALID', message: 'Dữ liệu nhập có dòng lỗi.', details: { errors: out.errors } });
    res.status(out.dryRun ? 200 : 201).json(out);
  });

  r.post('/import/price-list', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(z.object({ dryRun: z.boolean().default(false), rows: z.array(z.object({ sizeId: z.string().min(1), listPriceMonth: z.number().int().positive() })).min(1).max(200) }), req.body);
    const out = await db.tx(async (q) => {
      const ss = new Map((await q.query<any>('SELECT id, list_price_month FROM unit_sizes WHERE account_id=$1', [acct])).map((s) => [s.id, s.listPriceMonth]));
      const errors = b.rows.map((row, index) => (ss.has(row.sizeId) ? null : { index, code: row.sizeId, message: 'Cỡ ngăn không tồn tại' })).filter(Boolean);
      if (errors.length) return { ok: false as const, errors };
      if (!b.dryRun) {
        for (const row of b.rows) {
          await q.query('UPDATE unit_sizes SET list_price_month=$3 WHERE account_id=$1 AND id=$2', [acct, row.sizeId, row.listPriceMonth]);
          await audit(q, acct, 'UPDATE_PRICE', 'unit_size', row.sizeId, { listPriceMonth: ss.get(row.sizeId) }, { listPriceMonth: row.listPriceMonth });
        }
      }
      return { ok: true as const, dryRun: b.dryRun, updated: b.dryRun ? 0 : b.rows.length, valid: b.rows.length };
    });
    if (!out.ok) return void res.status(422).json({ code: 'IMPORT_INVALID', message: 'Dữ liệu nhập có dòng lỗi.', details: { errors: out.errors } });
    res.json(out);
  });

  void siteTimezone;
  return r;
}
