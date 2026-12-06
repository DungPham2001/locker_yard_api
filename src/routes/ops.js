const { Router } = require('../lib/router');
const {
  AccessLog, Unit, UnitSize, Zone, UnitStatusLog, Contract, Tenant, Site, ClosedDate, Incident, Complaint, Inspection, ChecklistRun, Vendor,
  Facility, FacilityLog, UtilityReading, SecurityDevice, SecurityCheck, Note, Todo, StockItem,
} = require('../models');
const { crud, clean, toDates } = require('../lib/crud');
const { parse, z, dateStr, ts } = require('../lib/validate');
const { audit, siteToday, getSite, nextSeq } = require('../lib/shared');
const { conflict, notFound } = require('../lib/errors');
const { addDays } = require('../lib/dates');
const { uuid, sid, noAccent } = require('../lib/util');
const { withTx, lock } = require('../lib/tx');
const { listPage, present, need, byId, escapeRe } = require('../lib/data');
const { localToUtc } = require('../lib/time');

const REPEAT = ['DAILY', 'WEEKLY', 'MONTHLY'];

function nextDue(due, rule) {
  const d = new Date(due);
  if (rule === 'DAILY') d.setUTCDate(d.getUTCDate() + 1);
  else if (rule === 'WEEKLY') d.setUTCDate(d.getUTCDate() + 7);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d;
}

const r = Router();

// ===== Access log (typed in at the desk) =====
r.get('/access-logs', async (req, res) => {
  const qs = req.query;
  const f = {};
  if (qs.inside === 'true') f.outAt = null;
  if (qs.unitId) f.unitId = String(qs.unitId);
  if (qs.from || qs.to) {
    const site = await getSite();
    f.inAt = {};
    if (qs.from) f.inAt.$gte = localToUtc(String(qs.from), '00:00', site.timezone);
    if (qs.to) f.inAt.$lt = localToUtc(addDays(String(qs.to), 1), '00:00', site.timezone);
  }
  res.json(await listPage(AccessLog, f, { limit: qs.limit, cursor: qs.cursor }));
});
r.post('/access-logs', async (req, res) => {
  const b = parse(z.object({ unitId: z.string().min(1), personName: z.string().trim().min(1).max(120), authorizedId: z.string().nullish() }), req.body);
  if (!(await Unit.exists({ _id: b.unitId }))) throw notFound('Ngăn không tồn tại.');
  // afterHours is set by the server from the site opening hours and closed dates
  const site = await getSite();
  const hhmm = new Intl.DateTimeFormat('en-GB', { timeZone: site.timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  const closed = await ClosedDate.exists({ date: await siteToday() });
  const afterHours = hhmm < site.openFrom || hhmm >= site.openTo || !!closed;
  const [d] = await AccessLog.create([{ _id: uuid(), ...b, authorizedId: b.authorizedId ?? null, afterHours, inAt: new Date(), outAt: null }]);
  res.status(201).json(present(d.toObject()));
});
r.get('/access-logs/:id', async (req, res) => res.json(present(await need(AccessLog, req.params.id))));
r.patch('/access-logs/:id', async (req, res) => {
  const b = parse(z.object({ outAt: ts.optional(), personName: z.string().trim().min(1).max(120).optional() }), req.body);
  res.json(present(await withTx(async () => {
    const cur = await lock(AccessLog, { _id: req.params.id });
    if (!cur) throw notFound();
    if (b.outAt === undefined && b.personName === undefined && !cur.outAt) b.outAt = new Date().toISOString();
    if (b.outAt && new Date(b.outAt) < new Date(cur.inAt)) throw conflict('INVALID_TIME', 'Giờ ra phải sau giờ vào.');
    return AccessLog.findOneAndUpdate({ _id: cur._id }, { $set: toDates(clean(b), ['outAt']) }, { new: true }).lean();
  })));
});
r.delete('/access-logs/:id', async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().min(1).max(300) }), { ...(req.body ?? {}), ...(typeof req.query.reason === 'string' ? { reason: req.query.reason } : {}) });
  await withTx(async () => {
    const cur = await lock(AccessLog, { _id: req.params.id });
    if (!cur) throw notFound();
    await audit('DELETE', 'access_log', cur._id, cur, { reason });
    await AccessLog.deleteOne({ _id: cur._id });
  });
  res.status(204).end();
});

/** Rented units nobody entered for `days` days. */
r.get('/units/no-access', async (req, res) => {
  const days = Math.max(1, Number(req.query.days) || 90);
  const cutoff = new Date(Date.now() - days * 86400000);
  const cs = await Contract.find({ live: true }).lean();
  const olds = cs.filter((c) => new Date(c.activatedAt || c.createdAt) < cutoff);
  const unitIds = olds.map((c) => c.unitId);
  const last = unitIds.length ? await AccessLog.aggregate([{ $match: { unitId: { $in: unitIds } } }, { $group: { _id: '$unitId', at: { $max: '$inAt' } } }]) : [];
  const lastBy = new Map(last.map((x) => [x._id, x.at]));
  const units = await byId(Unit, unitIds);
  const tenants = await byId(Tenant, olds.map((c) => c.tenantId));
  const items = olds
    .filter((c) => !(lastBy.get(c.unitId) >= cutoff))
    .map((c) => ({ unitId: c.unitId, unitCode: units.get(c.unitId)?.code, contractId: c.code, tenantName: tenants.get(c.tenantId)?.name, lastAccessAt: lastBy.get(c.unitId) ?? null }))
    .sort((a, b) => String(a.unitCode).localeCompare(String(b.unitCode)));
  res.json({ items, nextCursor: null });
});

// ===== Incidents, complaints =====
function resolveable(path, Model, shape, filters, refs) {
  crud(r, Model, path, { refs, filters, search: Object.keys(shape).filter((k) => k === 'description' || k === 'subject'), shape, defaults: { status: 'OPEN', resolution: null, resolvedAt: null } });
  r.post(`${path}/:id/resolve`, async (req, res) => {
    const { resolution } = parse(z.object({ resolution: z.string().trim().min(1).max(1000) }), req.body);
    res.json(present(await withTx(async () => {
      const cur = await lock(Model, { _id: req.params.id });
      if (!cur) throw notFound();
      if (cur.status === 'RESOLVED') throw conflict('ALREADY_PROCESSED', 'Đã xử lý xong.');
      return Model.findOneAndUpdate({ _id: cur._id }, { $set: { status: 'RESOLVED', resolution, resolvedAt: new Date() } }, { new: true }).lean();
    })));
  });
}
resolveable('/incidents', Incident, {
  unitId: z.string().nullish(), kind: z.enum(['LEAK', 'PEST', 'SMELL', 'POWER', 'DOOR_STUCK', 'TRESPASS', 'OTHER']), description: z.string().max(2000).default(''),
}, ['status', 'kind', 'unitId'], { unitId: Unit });
resolveable('/complaints', Complaint, {
  tenantId: z.string().nullish(), subject: z.string().trim().min(1).max(200), description: z.string().max(2000).default(''),
}, ['status', 'tenantId'], { tenantId: Tenant });

// ===== Inspections, checklists =====
crud(r, Inspection, '/inspections', {
  filters: ['unitId'], dateCol: 'dueDate', defaults: { doneAt: null }, refs: { unitId: Unit },
  shape: { unitId: z.string().nullish(), title: z.string().trim().min(1).max(200), dueDate: dateStr, note: z.string().max(1000).default('') },
});
r.post('/inspections/:id/done', async (req, res) => {
  res.json(present(await withTx(async () => {
    const cur = await lock(Inspection, { _id: req.params.id });
    if (!cur) throw notFound();
    if (cur.doneAt) throw conflict('ALREADY_PROCESSED', 'Đã hoàn thành.');
    return Inspection.findOneAndUpdate({ _id: cur._id }, { $set: { doneAt: new Date() } }, { new: true }).lean();
  })));
});

r.get('/checklist-runs', async (req, res) => {
  const f = typeof req.query.kind === 'string' ? { kind: req.query.kind } : {};
  res.json(await listPage(ChecklistRun, f, { limit: req.query.limit || 30, cursor: req.query.cursor }));
});
r.post('/checklist-runs', async (req, res) => {
  const b = parse(z.object({ kind: z.enum(['OPEN', 'CLOSE']), items: z.array(z.object({ label: z.string().max(200), done: z.boolean() })).max(100), note: z.string().max(500).default('') }), req.body);
  const [d] = await ChecklistRun.create([{ _id: uuid(), ...b }]);
  res.status(201).json(present(d.toObject()));
});
r.get('/checklist-runs/:id', async (req, res) => res.json(present(await need(ChecklistRun, req.params.id))));

// ===== Facilities =====
crud(r, Vendor, '/vendors', { search: ['name', 'phone'], shape: { name: z.string().trim().min(1).max(120), phone: z.string().max(30).default(''), note: z.string().max(500).default('') } });
r.get('/facilities/due', async (req, res) => {
  const days = Math.max(0, Number(req.query.days) || 7);
  const limit = addDays(await siteToday(), days);
  const rows = await Facility.find({ nextDueDate: { $ne: null, $lte: limit } }).sort({ nextDueDate: 1 }).lean();
  res.json({ items: rows.map((x) => present(x)), nextCursor: null });
});
crud(r, Facility, '/facilities', {
  filters: ['category', 'vendorId'], search: ['name'], refs: { vendorId: Vendor },
  shape: { name: z.string().trim().min(1).max(120), category: z.string().max(60).default(''), nextDueDate: dateStr.nullish(), intervalDays: z.number().int().positive().nullish(), vendorId: z.string().nullish(), note: z.string().max(500).default('') },
});
r.post('/facilities/:id/serviced', async (req, res) => {
  const b = parse(z.object({ text: z.string().max(500).default('Bảo trì định kỳ'), cost: z.number().int().nonnegative().default(0) }), req.body);
  res.json(present(await withTx(async () => {
    const f = await lock(Facility, { _id: req.params.id });
    if (!f) throw notFound();
    await FacilityLog.create([{ _id: sid(), facilityId: f._id, ...b, at: new Date() }]);
    const next = f.intervalDays ? addDays(await siteToday(), f.intervalDays) : null;
    return Facility.findOneAndUpdate({ _id: f._id }, { $set: { nextDueDate: next } }, { new: true }).lean();
  })));
});
const stampAt = (b) => ({ ...b, at: new Date() });
crud(r, FacilityLog, '/facility-logs', {
  filters: ['facilityId'], dateCol: 'at', ts: true, sid: true, beforeCreate: stampAt, refs: { facilityId: Facility },
  shape: { facilityId: z.string().min(1), text: z.string().trim().min(1).max(500), cost: z.number().int().nonnegative().default(0) },
});
crud(r, UtilityReading, '/utility-readings', {
  filters: ['kind'], dateCol: 'at', order: { at: -1, _id: -1 }, sid: true,
  shape: { kind: z.enum(['ELECTRIC', 'WATER']), reading: z.number().nonnegative(), at: dateStr, note: z.string().max(300).default('') },
});

// ===== Security devices (text only, no cameras) =====
crud(r, SecurityDevice, '/security-devices', {
  search: ['name', 'location'],
  shape: { name: z.string().trim().min(1).max(120), kind: z.string().max(60).default(''), location: z.string().max(120).default(''), note: z.string().max(500).default('') },
});
crud(r, SecurityCheck, '/security-checks', {
  filters: ['deviceId', 'result'], dateCol: 'at', ts: true, sid: true, beforeCreate: stampAt, refs: { deviceId: SecurityDevice },
  shape: { deviceId: z.string().min(1), checkedBy: z.string().max(100).default(''), result: z.enum(['OK', 'ISSUE']).default('OK'), note: z.string().max(500).default('') },
});

// ===== Todos, notes =====
crud(r, Note, '/notes', { search: ['text'], shape: { text: z.string().trim().min(1).max(5000) } });
crud(r, Todo, '/todos', {
  search: ['title'], dates: ['dueAt'], defaults: { doneAt: null }, filters: [],
  shape: { title: z.string().trim().min(1).max(300), dueAt: ts.nullish(), repeatRule: z.enum(REPEAT).nullish() },
});
r.post('/todos/:id/done', async (req, res) => {
  res.json(present(await withTx(async () => {
    const cur = await lock(Todo, { _id: req.params.id });
    if (!cur) throw notFound();
    if (cur.doneAt) throw conflict('ALREADY_PROCESSED', 'Việc đã xong.');
    // repeating task: finishing this time moves the due date to the next one, it is not closed
    if (cur.repeatRule && cur.dueAt) return Todo.findOneAndUpdate({ _id: cur._id }, { $set: { dueAt: nextDue(cur.dueAt, cur.repeatRule) } }, { new: true }).lean();
    return Todo.findOneAndUpdate({ _id: cur._id }, { $set: { doneAt: new Date() } }, { new: true }).lean();
  })));
});

// ===== Global search (accent-insensitive; exact unit code / phone first) =====
r.get('/search', async (req, res) => {
  const raw = String(req.query.q ?? '').trim();
  if (!raw) return res.json({ units: [], tenants: [], contracts: [], products: [] });
  const q = noAccent(raw);
  const re = new RegExp(escapeRe(q), 'i');
  const digits = raw.replace(/\D/g, '');
  const first = (arr, pred) => [...arr].sort((a, b) => Number(pred(b)) - Number(pred(a)));

  const units = first(await Unit.find({ status: { $ne: 'RETIRED' }, code: re }).sort({ code: 1 }).limit(50).lean(), (u) => u.code.toLowerCase() === q).slice(0, 10)
    .map((u) => ({ id: u._id, code: u.code, status: u.status }));
  const tenants = first(await Tenant.find({ anonymizedAt: null, search: new RegExp(escapeRe(q)) }).sort({ name: 1 }).limit(50).lean(), (t) => digits && String(t.phone).replace(/\D/g, '') === digits).slice(0, 10)
    .map((t) => ({ id: t._id, name: t.name, phone: t.phone }));
  const matchedTenantIds = (await Tenant.find({ search: new RegExp(escapeRe(q)) }, { _id: 1 }).lean()).map((t) => t._id);
  const cs = first(await Contract.find({ $or: [{ code: re }, { tenantId: { $in: matchedTenantIds } }] }).sort({ seq: -1 }).limit(50).lean(), (c) => c.code.toLowerCase() === q).slice(0, 10);
  const cu = await byId(Unit, cs.map((c) => c.unitId));
  const ct = await byId(Tenant, cs.map((c) => c.tenantId));
  const contracts = cs.map((c) => ({ id: c.code, status: c.status, unitCode: cu.get(c.unitId)?.code, tenantName: ct.get(c.tenantId)?.name }));
  const products = (await StockItem.find({ search: new RegExp(escapeRe(q)) }).sort({ name: 1 }).limit(10).lean()).map((p) => ({ id: p._id, name: p.name, price: p.price }));
  return res.json({ units, tenants, contracts, products });
});

// ===== Bulk import (dryRun) =====
r.post('/import/units', async (req, res) => {
  const b = parse(z.object({
    dryRun: z.boolean().default(false),
    rows: z.array(z.object({ code: z.string().trim().min(1).max(20), zoneCode: z.string().min(1), sizeId: z.string().min(1), hasPower: z.boolean().default(false) })).min(1).max(1000),
  }), req.body);
  const out = await withTx(async () => {
    const zs = new Map((await Zone.find({}).lean()).map((z0) => [z0.code, z0._id]));
    const ss = new Set((await UnitSize.find({}, { _id: 1 }).lean()).map((s) => s._id));
    const existing = new Set((await Unit.find({}, { code: 1 }).lean()).map((u) => u.code));
    const seen = new Set();
    const errors = [];
    b.rows.forEach((row, index) => {
      const problems = [!zs.has(row.zoneCode.toUpperCase()) && 'Khu không tồn tại', !ss.has(row.sizeId) && 'Cỡ ngăn không tồn tại', (existing.has(row.code) || seen.has(row.code)) && 'Mã ngăn bị trùng'].filter(Boolean);
      seen.add(row.code);
      if (problems.length) errors.push({ index, code: row.code, message: problems.join('; ') });
    });
    if (errors.length) return { ok: false, errors };
    if (b.dryRun) return { ok: true, dryRun: true, valid: b.rows.length };
    const pos = new Map();
    let seq = await nextSeq('unit', 1, b.rows.length);
    for (const row of b.rows) {
      const zid = zs.get(row.zoneCode.toUpperCase());
      if (!pos.has(zid)) {
        const [m] = await Unit.aggregate([{ $match: { zoneId: zid } }, { $group: { _id: null, n: { $max: { $add: ['$position', '$span'] } } } }]);
        pos.set(zid, m?.n ?? 0);
      }
      const _id = uuid();
      await Unit.create([{ _id, code: row.code, zoneId: zid, sizeId: row.sizeId, position: pos.get(zid), span: 1, hasPower: row.hasPower, note: '', mergedCount: 1, mergedFrom: null, hadContract: false, status: 'VACANT', statusSince: new Date(), seq }]);
      seq += 1;
      pos.set(zid, pos.get(zid) + 1);
      await UnitStatusLog.create([{ _id: sid(), unitId: _id, fromStatus: null, toStatus: 'VACANT', reason: 'IMPORTED', ref: null, at: new Date() }]);
    }
    return { ok: true, dryRun: false, created: b.rows.length };
  });
  if (!out.ok) return res.status(422).json({ code: 'IMPORT_INVALID', message: 'Dữ liệu nhập có dòng lỗi.', details: { errors: out.errors } });
  return res.status(out.dryRun ? 200 : 201).json(out);
});

r.post('/import/price-list', async (req, res) => {
  const b = parse(z.object({ dryRun: z.boolean().default(false), rows: z.array(z.object({ sizeId: z.string().min(1), listPriceMonth: z.number().int().positive() })).min(1).max(200) }), req.body);
  const out = await withTx(async () => {
    const ss = new Map((await UnitSize.find({}).lean()).map((s) => [s._id, s.listPriceMonth]));
    const errors = b.rows.map((row, index) => (ss.has(row.sizeId) ? null : { index, code: row.sizeId, message: 'Cỡ ngăn không tồn tại' })).filter(Boolean);
    if (errors.length) return { ok: false, errors };
    if (!b.dryRun) {
      for (const row of b.rows) {
        await UnitSize.updateOne({ _id: row.sizeId }, { $set: { listPriceMonth: row.listPriceMonth } });
        await audit('UPDATE_PRICE', 'unit_size', row.sizeId, { listPriceMonth: ss.get(row.sizeId) }, { listPriceMonth: row.listPriceMonth });
      }
    }
    return { ok: true, dryRun: b.dryRun, updated: b.dryRun ? 0 : b.rows.length, valid: b.rows.length };
  });
  if (!out.ok) return res.status(422).json({ code: 'IMPORT_INVALID', message: 'Dữ liệu nhập có dòng lỗi.', details: { errors: out.errors } });
  return res.json(out);
});

module.exports = r;
