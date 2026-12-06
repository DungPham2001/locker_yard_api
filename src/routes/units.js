const { Router } = require('../lib/router');
const { Zone, UnitSize, Unit, UnitStatusLog, Contract, Tenant } = require('../models');
const { parse, z } = require('../lib/validate');
const { audit, logUnitStatus, siteToday, nextSeq } = require('../lib/shared');
const { conflict, notFound, unprocessable } = require('../lib/errors');
const { withTx, lock } = require('../lib/tx');
const { uuid, noAccent } = require('../lib/util');
const { daysBetween, pad } = require('../lib/dates');
const { crud } = require('../lib/crud');
const { byId, escapeRe, enc, dec, need } = require('../lib/data');

const unitView = (u, size) => ({
  id: u._id, code: u.code, zoneId: u.zoneId, sizeId: u.sizeId, sizeName: size?.name, position: u.position, span: u.span,
  status: u.status, hasPower: !!u.hasPower, mergedCount: u.mergedCount || 1, mergedFrom: u.mergedFrom ?? null, note: u.note || '',
  areaCm2: size ? size.lengthCm * size.widthCm * (u.mergedCount || 1) : null,
  volumeCm3: size ? size.lengthCm * size.widthCm * size.heightCm * (u.mergedCount || 1) : null,
  listPriceMonth: size ? size.listPriceMonth * (u.mergedCount || 1) : null, statusSince: u.statusSince,
});

/** Units (by id) with their size, in position order. `lockRows`: write-touch each one so concurrent transactions conflict. */
async function loadUnits(ids, lockRows = false) {
  let us = await Unit.find({ _id: { $in: ids } }).sort({ position: 1 }).lean();
  if (lockRows) {
    for (const u of us) await lock(Unit, { _id: u._id });
    us = await Unit.find({ _id: { $in: ids } }).sort({ position: 1 }).lean();
  }
  const sizes = await byId(UnitSize, us.map((u) => u.sizeId));
  return us.map((u) => ({ ...u, size: sizes.get(u.sizeId) }));
}
const viewOf = (u) => unitView(u, u.size);

async function positionAfter(zoneId) {
  const [m] = await Unit.aggregate([{ $match: { zoneId } }, { $group: { _id: null, next: { $max: { $add: ['$position', '$span'] } } } }]);
  return m?.next ?? 0;
}

const r = Router();

// ----- Zones / rows -----
const zoneBody = {
  code: z.string().trim().regex(/^[A-Za-z0-9]{1,6}$/, 'Mã khu 1–6 ký tự chữ/số').transform((s) => s.toUpperCase()),
  name: z.string().trim().min(1).max(100), level: z.enum(['AREA', 'BUILDING', 'FLOOR', 'AISLE']).default('AISLE'), sort: z.number().int().default(0),
};
crud(r, Zone, '/zones', {
  shape: zoneBody, order: { sort: 1, code: 1 },
  beforeDelete: async (row) => { if (await Unit.exists({ zoneId: row._id })) throw conflict('HAS_REFERENCES', 'Khu còn ngăn, không thể xóa.'); },
});

// ----- Unit sizes -----
const dim = z.number().int().positive().max(100000);
const sizeShape = { name: z.string().trim().min(1).max(60), lengthCm: dim, widthCm: dim, heightCm: dim, listPriceMonth: z.number().int().positive() };
crud(r, UnitSize, '/unit-sizes', {
  shape: sizeShape, order: { listPriceMonth: 1, createdAt: 1 },
  beforeUpdate: async (patch, id) => {
    if (patch.listPriceMonth !== undefined) {
      const old = await need(UnitSize, id);
      await audit('UPDATE_PRICE', 'unit_size', id, { listPriceMonth: old.listPriceMonth }, { listPriceMonth: patch.listPriceMonth });
    }
  },
  beforeDelete: async (row) => { if (await Unit.exists({ sizeId: row._id })) throw conflict('HAS_REFERENCES', 'Cỡ ngăn còn được dùng, không thể xóa.'); },
});

// ----- Units -----
const unitBody = z.object({
  code: z.string().trim().min(1).max(20), zoneId: z.string().min(1), sizeId: z.string().min(1),
  position: z.number().int().min(0).optional(), span: z.number().int().min(1).max(20).default(1),
  hasPower: z.boolean().default(false), note: z.string().max(500).default(''),
});
const codeTaken = (e) => { if (e.code === 11000) throw conflict('UNIT_CODE_EXISTS', 'Mã ngăn đã tồn tại.'); throw e; };

r.get('/units', async (req, res) => {
  const qs = req.query;
  const f = {};
  if (qs.zoneId) f.zoneId = String(qs.zoneId);
  if (qs.sizeId) f.sizeId = String(qs.sizeId);
  if (qs.status) f.status = String(qs.status);
  if (qs.q) f.code = new RegExp(escapeRe(noAccent(String(qs.q))), 'i');
  if (qs.cursor) f.seq = { $gt: Number(dec(String(qs.cursor))) };
  const limit = Math.min(Number(qs.limit) || 100, 500);
  const rows = await Unit.find(f).sort({ seq: 1 }).limit(limit + 1).lean();
  const more = rows.length > limit;
  const page = more ? rows.slice(0, limit) : rows;
  const sizes = await byId(UnitSize, page.map((u) => u.sizeId));
  res.json({ items: page.map((u) => unitView(u, sizes.get(u.sizeId))), nextCursor: more ? enc(String(page[page.length - 1].seq)) : null });
});

r.post('/units', async (req, res) => {
  const b = parse(unitBody, req.body);
  const u = await withTx(async () => {
    await need(Zone, b.zoneId, 'Khu không tồn tại.');
    await need(UnitSize, b.sizeId, 'Cỡ ngăn không tồn tại.');
    const _id = uuid();
    const position = b.position ?? (await positionAfter(b.zoneId));
    await Unit.create([{ _id, code: b.code, zoneId: b.zoneId, sizeId: b.sizeId, position, span: b.span, hasPower: b.hasPower, note: b.note, mergedCount: 1, mergedFrom: null, hadContract: false, status: 'VACANT', statusSince: new Date(), seq: await nextSeq('unit') }]);
    await logUnitStatus(_id, null, 'VACANT', 'CREATED');
    return (await loadUnits([_id]))[0];
  }).catch(codeTaken);
  res.status(201).json(viewOf(u));
});

r.get('/units/map', async (req, res) => {
  const today = await siteToday();
  const zoneId = typeof req.query.zoneId === 'string' ? req.query.zoneId : null;
  const zs = await Zone.find(zoneId ? { _id: zoneId } : {}).sort({ sort: 1, code: 1 }).lean();
  const us = await Unit.find({ status: { $ne: 'RETIRED' }, ...(zoneId ? { zoneId } : {}) }).sort({ position: 1 }).lean();
  const sizes = await byId(UnitSize, us.map((u) => u.sizeId));
  const cs = await Contract.find({ live: true }).lean();
  const byUnit = new Map(cs.map((c) => [c.unitId, c]));
  const tenants = await byId(Tenant, cs.map((c) => c.tenantId));
  const now = Date.now();
  res.json({
    zones: zs.map((z0) => ({
      id: z0._id, code: z0.code, name: z0.name,
      units: us.filter((u) => u.zoneId === z0._id).map((u) => {
        const v = unitView(u, sizes.get(u.sizeId));
        const c = byUnit.get(u._id);
        const name = c ? tenants.get(c.tenantId)?.name : null;
        return {
          id: u._id, code: u.code, status: u.status, span: u.span, sizeId: u.sizeId, areaCm2: v.areaCm2, volumeCm3: v.volumeCm3,
          contractId: c?.code ?? null,
          tenantShortName: name ? String(name).trim().split(/\s+/).pop() : null,
          daysLeft: c?.endDate ? daysBetween(c.endDate, today) : null,
          vacantSinceDays: u.status === 'VACANT' ? Math.floor((now - new Date(u.statusSince).getTime()) / 86400000) : null,
        };
      }),
    })),
  });
});

r.get('/units/suggest', async (req, res) => {
  const b = parse(z.object({
    cartons: z.coerce.number().int().min(0).max(5000).default(0), bulky: z.coerce.number().int().min(0).max(500).default(0),
    power: z.enum(['true', 'false']).default('false'),
  }), req.query);
  // Estimate: carton 60x40x40 cm, bulky item 0.5 m3, a unit packs to 70% of its volume.
  const needed = Math.ceil((b.cartons * 96000 + b.bulky * 500000) / 0.7);
  const sz = (await UnitSize.find({}).lean()).sort((a, c) => a.lengthCm * a.widthCm * a.heightCm - c.lengthCm * c.widthCm * c.heightCm);
  const rec = sz.find((s) => s.lengthCm * s.widthCm * s.heightCm >= needed) ?? sz[sz.length - 1] ?? null;
  const rows = rec ? await Unit.find({ status: 'VACANT', sizeId: rec._id, ...(b.power === 'true' ? { hasPower: true } : {}) }).sort({ position: 1 }).limit(20).lean() : [];
  res.json({ recommendedSizeId: rec?._id ?? null, neededVolumeCm3: needed, matches: rows.map((u) => unitView(u, rec)) });
});

r.get('/units/:id', async (req, res) => {
  const [u] = await loadUnits([req.params.id]);
  if (!u) throw notFound();
  res.json(viewOf(u));
});

r.patch('/units/:id', async (req, res) => {
  const b = parse(unitBody.partial().omit({ zoneId: true }), req.body);
  const u = await withTx(async () => {
    const [cur] = await loadUnits([req.params.id], true);
    if (!cur) throw notFound();
    if (b.sizeId && b.sizeId !== cur.sizeId) {
      if (cur.status !== 'VACANT') throw conflict('UNIT_NOT_VACANT', 'Chỉ đổi cỡ khi ngăn đang trống.');
      await need(UnitSize, b.sizeId, 'Cỡ ngăn không tồn tại.');
    }
    const set = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined));
    if (Object.keys(set).length) await Unit.updateOne({ _id: cur._id }, { $set: set });
    return (await loadUnits([cur._id]))[0];
  }).catch(codeTaken);
  res.json(viewOf(u));
});

/** Only units that never had a contract can be deleted. */
r.delete('/units/:id', async (req, res) => {
  await withTx(async () => {
    const cur = await lock(Unit, { _id: req.params.id });
    if (!cur) throw notFound();
    if (cur.hadContract) throw conflict('HAS_REFERENCES', 'Ngăn đã từng có hợp đồng, không thể xóa.');
    await UnitStatusLog.deleteMany({ unitId: cur._id });
    await Unit.deleteOne({ _id: cur._id });
    await audit('DELETE', 'unit', cur._id, cur, null);
  });
  res.status(204).end();
});

r.get('/units/:id/status-log', async (req, res) => {
  await need(Unit, req.params.id);
  const rows = await UnitStatusLog.find({ unitId: req.params.id }).sort({ _id: 1 }).lean();
  res.json(rows.map((l) => ({ fromStatus: l.fromStatus, toStatus: l.toStatus, reason: l.reason, ref: l.ref, at: l.at })));
});

// ----- Bulk create -----
r.post('/units/bulk-create', async (req, res) => {
  const b = parse(z.object({
    zoneCode: z.string().min(1), count: z.number().int().min(1).max(200), sizeId: z.string().min(1),
    startNo: z.number().int().min(1).default(1), dryRun: z.boolean().default(false),
  }), req.body);
  const out = await withTx(async () => {
    const zone = await Zone.findOne({ code: b.zoneCode.toUpperCase() }).lean();
    if (!zone) throw notFound('Khu không tồn tại.');
    await need(UnitSize, b.sizeId, 'Cỡ ngăn không tồn tại.');
    const codes = Array.from({ length: b.count }, (_, i) => `${zone.code}${pad(b.startNo + i)}`);
    const taken = await Unit.find({ code: { $in: codes } }, { code: 1 }).lean();
    if (taken.length) throw conflict('UNIT_CODE_EXISTS', 'Có mã ngăn đã tồn tại.', { codes: taken.map((t) => t.code) });
    if (b.dryRun) return { dryRun: true, codes };
    let pos = await positionAfter(zone._id);
    let seq = await nextSeq('unit', 1, codes.length);
    const now = new Date();
    const ids = codes.map(() => uuid());
    await Unit.create(codes.map((code, i) => ({ _id: ids[i], code, zoneId: zone._id, sizeId: b.sizeId, position: pos + i, span: 1, hasPower: false, note: '', mergedCount: 1, mergedFrom: null, hadContract: false, status: 'VACANT', statusSince: now, seq: seq + i })), { ordered: true });
    pos += codes.length; seq += codes.length;
    for (const id of ids) await logUnitStatus(id, null, 'VACANT', 'CREATED');
    return { dryRun: false, codes, created: codes.length };
  });
  res.status(out.dryRun ? 200 : 201).json(out);
});

// ----- Merge / split -----
r.post('/units/merge', async (req, res) => {
  const { unitIds } = parse(z.object({ unitIds: z.array(z.string()).min(2).max(10) }), req.body);
  const out = await withTx(async () => {
    const ids = [...new Set(unitIds)];
    const us = await loadUnits(ids, true);
    if (us.length !== ids.length) throw notFound('Có ngăn không tồn tại.');
    if (new Set(us.map((u) => u.zoneId)).size > 1) throw unprocessable('MERGE_NOT_SAME_ROW', 'Các ngăn phải cùng dãy.');
    for (let i = 1; i < us.length; i += 1) {
      if (us[i].position !== us[i - 1].position + us[i - 1].span) throw unprocessable('MERGE_NOT_ADJACENT', 'Các ngăn phải liền kề nhau.');
    }
    if (new Set(us.map((u) => u.sizeId)).size > 1 || us.some((u) => (u.mergedCount || 1) !== 1)) throw unprocessable('MERGE_SIZE_MISMATCH', 'Chỉ ghép các ngăn cùng cỡ.');
    const busy = us.filter((u) => u.status !== 'VACANT');
    if (busy.length) throw conflict('UNIT_NOT_VACANT', 'Ngăn không còn trống.', { unitIds: busy.map((u) => u._id) });

    const _id = uuid();
    const code = us.map((u) => u.code).join('+');
    await Unit.create([{
      _id, code, zoneId: us[0].zoneId, sizeId: us[0].sizeId, position: us[0].position, span: us.reduce((s, u) => s + u.span, 0),
      hasPower: us.every((u) => u.hasPower), note: '', mergedCount: us.length, hadContract: false, status: 'VACANT', statusSince: new Date(), seq: await nextSeq('unit'),
      mergedFrom: us.map((u) => ({ id: u._id, code: u.code, position: u.position, span: u.span, hasPower: !!u.hasPower })),
    }]);
    await logUnitStatus(_id, null, 'VACANT', 'MERGED', us.map((u) => u._id).join(','));
    for (const u of us) await logUnitStatus(u._id, 'VACANT', 'RETIRED', 'MERGED', _id);
    await audit('MERGE', 'unit', _id, { unitIds: ids }, { id: _id, code });
    return (await loadUnits([_id]))[0];
  }).catch(codeTaken);
  res.status(201).json(viewOf(out));
});

r.post('/units/:id/split', async (req, res) => {
  const { parts } = parse(z.object({ parts: z.number().int().min(2) }), req.body);
  const restored = await withTx(async () => {
    const [u] = await loadUnits([req.params.id], true);
    if (!u) throw notFound();
    if ((u.mergedCount || 1) < 2 || !u.mergedFrom) throw unprocessable('SPLIT_NOT_MERGED', 'Chỉ tách được ngăn đã gộp.');
    if (u.status !== 'VACANT') throw conflict('UNIT_NOT_VACANT', 'Ngăn không còn trống.');
    const comps = u.mergedFrom;
    if (parts !== comps.length) throw unprocessable('SPLIT_PARTS_MISMATCH', `Ngăn này gộp từ ${comps.length} ngăn.`);
    const olds = await loadUnits(comps.map((c) => c.id), true);
    for (const o of olds) await logUnitStatus(o._id, o.status, 'VACANT', 'SPLIT', u._id);
    await logUnitStatus(u._id, 'VACANT', 'RETIRED', 'SPLIT');
    await audit('SPLIT', 'unit', u._id, { code: u.code }, { restored: comps.map((c) => c.code) });
    return loadUnits(comps.map((c) => c.id));
  });
  res.json({ restored: restored.map(viewOf) });
});

// ----- Bulk lock / unlock -----
r.post('/units/bulk-status', async (req, res) => {
  const b = parse(z.object({ unitIds: z.array(z.string()).min(1).max(200), status: z.enum(['MAINTENANCE', 'VACANT']), reason: z.string().max(200).default('') }), req.body);
  const out = await withTx(async () => {
    const ids = [...new Set(b.unitIds)];
    const us = await loadUnits(ids, true);
    if (us.length !== ids.length) throw notFound('Có ngăn không tồn tại.');
    const from = b.status === 'MAINTENANCE' ? 'VACANT' : 'MAINTENANCE'; // only vacant units can be locked; only locked units can be unlocked
    const bad = us.filter((u) => u.status !== from);
    if (bad.length) throw conflict(from === 'VACANT' ? 'UNIT_NOT_VACANT' : 'UNIT_NOT_LOCKED', 'Có ngăn không ở trạng thái phù hợp.', { unitIds: bad.map((u) => u._id) });
    for (const u of us) await logUnitStatus(u._id, u.status, b.status, b.reason || 'BULK');
    return { updated: us.length };
  });
  res.json(out);
});

module.exports = r;
module.exports.unitView = unitView;
module.exports.loadUnits = loadUnits;
