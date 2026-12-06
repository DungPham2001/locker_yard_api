const { Router } = require('../lib/router');
const { Tenant, Contract, Payment, Unit } = require('../models');
const { parse, z } = require('../lib/validate');
const { audit } = require('../lib/shared');
const { conflict } = require('../lib/errors');
const { withTx, lock } = require('../lib/tx');
const { noAccent, uuid } = require('../lib/util');
const { listPage, present, need, byId, escapeRe } = require('../lib/data');
const { clean } = require('../lib/crud');

const body = z.object({
  name: z.string().trim().min(1).max(120), phone: z.string().trim().max(30).default(''), email: z.string().trim().max(254).default(''),
  address: z.string().max(300).default(''), kind: z.enum(['INDIVIDUAL', 'BUSINESS']).default('INDIVIDUAL'),
  goodsDeclaration: z.string().max(1000).default(''),
});
const searchOf = (name, phone) => `${noAccent(name)} ${String(phone).replace(/\D/g, '')}`;

const r = Router();

r.get('/', async (req, res) => {
  const qs = req.query;
  const f = {};
  if (qs.q) f.search = new RegExp(escapeRe(noAccent(String(qs.q))));
  if (qs.kind) f.kind = String(qs.kind);
  const page = await listPage(Tenant, f, { limit: qs.limit, cursor: qs.cursor });
  const ids = page.items.map((t) => t.id);
  const cs = ids.length ? await Contract.find({ tenantId: { $in: ids }, status: { $ne: 'DRAFT' } }).lean() : [];
  const units = await byId(Unit, cs.map((c) => c.unitId));
  const codes = cs.map((c) => c.code);
  const pays = codes.length ? await Payment.aggregate([{ $match: { contractId: { $in: codes } } }, { $group: { _id: '$contractId', total: { $sum: '$amount' } } }]) : [];
  const paid = new Map(pays.map((p) => [p._id, p.total]));
  const stat = new Map();
  for (const c of cs) {
    const s = stat.get(c.tenantId) || { contractCount: 0, activeUnitCodes: [], totalCollected: 0 };
    s.contractCount += 1;
    if (['ACTIVE', 'GRACE'].includes(c.status)) s.activeUnitCodes.push(units.get(c.unitId)?.code);
    s.totalCollected += paid.get(c.code) || 0;
    stat.set(c.tenantId, s);
  }
  res.json({
    items: page.items.map((t) => ({ ...t, ...(stat.get(t.id) || { contractCount: 0, activeUnitCodes: [], totalCollected: 0 }) })),
    nextCursor: page.nextCursor,
  });
});

r.post('/', async (req, res) => {
  const b = parse(body, req.body);
  const [t] = await Tenant.create([{ _id: uuid(), ...b, search: searchOf(b.name, b.phone), anonymizedAt: null }]);
  res.status(201).json(present(t.toObject()));
});

r.get('/:id', async (req, res) => res.json(present(await need(Tenant, req.params.id))));

r.patch('/:id', async (req, res) => {
  const b = clean(parse(body.partial(), req.body));
  const cur = await need(Tenant, req.params.id);
  if (cur.anonymizedAt) throw conflict('TENANT_ANONYMIZED', 'Người thuê đã được ẩn danh.');
  const patch = { ...b };
  if (b.name !== undefined || b.phone !== undefined) patch.search = searchOf(b.name ?? cur.name, b.phone ?? cur.phone);
  res.json(present(await Tenant.findOneAndUpdate({ _id: cur._id }, { $set: patch }, { new: true }).lean()));
});

/** A tenant with contracts cannot be deleted (409 HAS_REFERENCES). */
r.delete('/:id', async (req, res) => {
  const cur = await need(Tenant, req.params.id);
  if (await Contract.exists({ tenantId: cur._id })) throw conflict('HAS_REFERENCES', 'Người thuê đã có hợp đồng, không thể xóa.');
  await Tenant.deleteOne({ _id: cur._id });
  res.status(204).end();
});

/** Anonymize: only after every unit is returned. Removes personal data, keeps the totals. */
r.post('/:id/anonymize', async (req, res) => {
  const out = await withTx(async () => {
    const cur = await lock(Tenant, { _id: req.params.id });
    if (!cur) await need(Tenant, req.params.id);
    if (await Contract.exists({ tenantId: cur._id, status: { $in: ['ACTIVE', 'GRACE', 'DRAFT'] } })) throw conflict('TENANT_HAS_ACTIVE_CONTRACT', 'Người thuê còn hợp đồng chưa kết thúc.');
    await audit('ANONYMIZE', 'tenant', cur._id, { kind: cur.kind }, null); // no personal data in the audit log
    return Tenant.findOneAndUpdate({ _id: cur._id }, { $set: { name: 'Người thuê đã ẩn danh', search: '', phone: '', email: '', address: '', goodsDeclaration: '', anonymizedAt: new Date() } }, { new: true }).lean();
  });
  res.json(present(out));
});

module.exports = r;
