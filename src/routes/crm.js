const crypto = require('node:crypto');
const { Router } = require('../lib/router');
const { TenantGroup, EmergencyContact, AuthorizedPerson, Lead, Hold, Tour, Waitlist, Promotion, Voucher, Tenant, Unit, UnitSize, Bill, Staff } = require('../models');
const { crud, clean } = require('../lib/crud');
const { parse, z, dateStr, cycleEnum, money, ts } = require('../lib/validate');
const { conflict, notFound, unprocessable } = require('../lib/errors');
const { logUnitStatus, siteToday } = require('../lib/shared');
const { uuid, sid, noAccent } = require('../lib/util');
const { loadPromo, promoDiscount, PROMO_KINDS } = require('../lib/promo');
const { withTx, lock } = require('../lib/tx');
const { loadRules } = require('../lib/rules');
const { listPage, present, need } = require('../lib/data');
const { createDraft } = require('../services/contracts');

const vnd = (n) => `${n.toLocaleString('vi-VN')}đ`;
const r = Router();

// ----- Business groups, emergency contacts, authorized persons -----
crud(r, TenantGroup, '/tenant-groups', { search: ['name'], shape: { name: z.string().trim().min(1).max(120), note: z.string().max(300).default('') } });

function nested(path, Model, shape) {
  const schema = z.object(shape);
  const base = `/tenants/:tenantId/${path}`;
  const owns = async (tenantId) => { if (!(await Tenant.exists({ _id: tenantId }))) throw notFound('Người thuê không tồn tại.'); };
  const rowOf = async (req) => {
    const row = await need(Model, req.params.id);
    if (row.tenantId !== req.params.tenantId) throw notFound();
    return row;
  };
  r.get(base, async (req, res) => {
    await owns(req.params.tenantId);
    res.json(await listPage(Model, { tenantId: req.params.tenantId }, { sort: { createdAt: 1, _id: 1 }, limit: 500 }));
  });
  r.post(base, async (req, res) => {
    await owns(req.params.tenantId);
    const [d] = await Model.create([{ _id: sid(), ...parse(schema, req.body), tenantId: req.params.tenantId }]);
    res.status(201).json(present(d.toObject()));
  });
  r.get(`${base}/:id`, async (req, res) => res.json(present(await rowOf(req))));
  r.patch(`${base}/:id`, async (req, res) => {
    const row = await rowOf(req);
    res.json(present(await Model.findOneAndUpdate({ _id: row._id }, { $set: clean(parse(schema.partial(), req.body)) }, { new: true }).lean()));
  });
  r.delete(`${base}/:id`, async (req, res) => {
    const row = await rowOf(req);
    await Model.deleteOne({ _id: row._id });
    res.status(204).end();
  });
}
nested('emergency-contacts', EmergencyContact, { name: z.string().trim().min(1).max(100), phone: z.string().max(30).default(''), relation: z.string().max(60).default('') });
nested('authorized-persons', AuthorizedPerson, { name: z.string().trim().min(1).max(100), phone: z.string().max(30).default(''), note: z.string().max(300).default('') });

// ----- Leads -----
crud(r, Lead, '/leads', {
  filters: ['status', 'source'], search: ['name', 'phone'], dates: ['callbackAt'], defaults: { status: 'NEW', tenantId: null },
  shape: { name: z.string().trim().min(1).max(120), phone: z.string().max(30).default(''), need: z.string().max(500).default(''), source: z.enum(['SOCIAL', 'REFERRAL', 'SIGNAGE', 'OTHER']).default('OTHER'), callbackAt: ts.nullish() },
});
r.post('/leads/:id/convert', async (req, res) => {
  const out = await withTx(async () => {
    const l = await lock(Lead, { _id: req.params.id });
    if (!l) throw notFound();
    if (l.tenantId) throw conflict('ALREADY_PROCESSED', 'Khách đã được chuyển thành người thuê.', { tenantId: l.tenantId });
    const [t] = await Tenant.create([{ _id: uuid(), name: l.name, phone: l.phone, email: '', address: '', kind: 'INDIVIDUAL', goodsDeclaration: '', anonymizedAt: null, search: `${noAccent(l.name)} ${String(l.phone).replace(/\D/g, '')}` }]);
    await Lead.updateOne({ _id: l._id }, { $set: { status: 'CONVERTED', tenantId: t._id } });
    return { tenantId: t._id };
  });
  res.status(201).json(out);
});

// ----- Holds -----
const holdBody = z.object({ unitId: z.string().min(1), leadName: z.string().trim().min(1).max(120), fee: money.default(0), days: z.number().int().min(1).max(60) });
const holdMax = async () => Number((await loadRules()).holdMaxDays);

r.get('/holds', async (req, res) => {
  const f = {};
  if (req.query.status) f.status = String(req.query.status);
  if (req.query.unitId) f.unitId = String(req.query.unitId);
  res.json(await listPage(Hold, f, { limit: req.query.limit, cursor: req.query.cursor }));
});
r.post('/holds', async (req, res) => {
  const b = parse(holdBody, req.body);
  const out = await withTx(async () => {
    const u = await lock(Unit, { _id: b.unitId });
    if (!u) throw notFound('Ngăn không tồn tại.');
    if (await Hold.exists({ unitId: b.unitId, status: 'ACTIVE' })) throw conflict('HOLD_EXISTS', 'Ngăn đã có giữ chỗ còn hiệu lực.');
    if (u.status !== 'VACANT') throw conflict('UNIT_NOT_VACANT', 'Ngăn không còn trống.');
    const max = await holdMax();
    if (b.days > max) throw unprocessable('HOLD_TOO_LONG', `Giữ chỗ tối đa ${max} ngày.`, { max });
    const _id = uuid();
    const [row] = await Hold.create([{ _id, ...b, status: 'ACTIVE', active: true, contractId: null, expiresAt: new Date(Date.now() + b.days * 86400000) }]);
    await logUnitStatus(b.unitId, 'VACANT', 'HELD', 'HOLD', _id);
    return row.toObject();
  });
  res.status(201).json(present(out));
});
r.get('/holds/:id', async (req, res) => res.json(present(await need(Hold, req.params.id))));
r.patch('/holds/:id', async (req, res) => {
  const b = clean(parse(z.object({ leadName: holdBody.shape.leadName, fee: holdBody.shape.fee, days: holdBody.shape.days }).partial(), req.body));
  res.json(present(await withTx(async () => {
    const cur = await lock(Hold, { _id: req.params.id });
    if (!cur) throw notFound();
    if (cur.status !== 'ACTIVE') throw conflict('ALREADY_PROCESSED', 'Giữ chỗ không còn hiệu lực.');
    const patch = { ...b };
    if (b.days !== undefined) {
      const max = await holdMax();
      if (b.days > max) throw unprocessable('HOLD_TOO_LONG', `Giữ chỗ tối đa ${max} ngày.`, { max });
      patch.expiresAt = new Date(new Date(cur.createdAt).getTime() + b.days * 86400000);
    }
    return Hold.findOneAndUpdate({ _id: cur._id }, { $set: patch }, { new: true }).lean();
  })));
});
r.post('/holds/:id/cancel', async (req, res) => {
  res.json(present(await withTx(async () => {
    const cur = await lock(Hold, { _id: req.params.id });
    if (!cur) throw notFound();
    if (cur.status !== 'ACTIVE') throw conflict('ALREADY_PROCESSED', 'Giữ chỗ không còn hiệu lực.');
    await lock(Unit, { _id: cur.unitId });
    await logUnitStatus(cur.unitId, 'HELD', 'VACANT', 'HOLD_CANCELLED', cur._id);
    return Hold.findOneAndUpdate({ _id: cur._id }, { $set: { status: 'CANCELLED', active: false } }, { new: true }).lean();
  })));
});
r.delete('/holds/:id', async (req, res) => {
  await withTx(async () => {
    const cur = await lock(Hold, { _id: req.params.id });
    if (!cur) throw notFound();
    if (cur.status === 'ACTIVE' || cur.status === 'CONVERTED') throw conflict('HOLD_ACTIVE', 'Hãy nhả giữ chỗ trước khi xóa.');
    await Hold.deleteOne({ _id: cur._id });
  });
  res.status(204).end();
});
r.post('/holds/:id/convert', async (req, res) => {
  const b = parse(z.object({
    tenantId: z.string().min(1), cycle: cycleEnum.default('MONTH'), startDate: dateStr, pricePerCycle: z.number().int().positive().optional(),
    deposit: money.optional(), promotionCode: z.string().nullish(), staffId: z.string().nullish(),
    goodsDeclaration: z.object({ text: z.string().max(1000).default(''), agreedProhibited: z.literal(true) }), termsAccepted: z.literal(true),
  }), req.body);
  const out = await withTx(async () => {
    const h = await lock(Hold, { _id: req.params.id });
    if (!h) throw notFound();
    if (h.status !== 'ACTIVE') throw conflict('ALREADY_PROCESSED', 'Giữ chỗ không còn hiệu lực.');
    const u = await lock(Unit, { _id: h.unitId });
    const size = await UnitSize.findById(u.sizeId).lean();
    const factor = b.cycle === 'MONTH' ? 1 : b.cycle === 'QUARTER' ? 3 : 12 / 52;
    const price = b.pricePerCycle ?? Math.round(size.listPriceMonth * (u.mergedCount || 1) * factor);
    const draft = await createDraft({ ...b, unitId: h.unitId, pricePerCycle: price, deposit: b.deposit ?? price }, h._id);
    await Hold.updateOne({ _id: h._id }, { $set: { status: 'CONVERTED', active: false, contractId: draft.id } });
    return draft;
  });
  res.status(201).json(out);
});

// ----- Tours, waitlist -----
crud(r, Tour, '/tours', {
  filters: ['status', 'leadId', 'unitId', 'staffId'], dateCol: 'startAt', ts: true, dates: ['startAt'], refs: { leadId: Lead, unitId: Unit, staffId: Staff },
  shape: { leadId: z.string().nullish(), unitId: z.string().nullish(), staffId: z.string().nullish(), startAt: ts, status: z.enum(['PLANNED', 'DONE', 'CANCELLED']).default('PLANNED'), note: z.string().max(500).default('') },
});
/** Only suggests the head of the list, never assigns a unit. */
r.get('/waitlist/match', async (req, res) => {
  const unitId = z.string().min(1).parse(req.query.unitId);
  const u = await need(Unit, unitId);
  const m = await Waitlist.findOne({ sizeId: u.sizeId, status: 'WAITING' }).sort({ _id: 1 }).lean();
  if (!m) return res.json({ entry: null });
  const lead = await Lead.findById(m.leadId).lean();
  return res.json({ entry: { id: m._id, sizeId: m.sizeId, leadId: m.leadId, leadName: lead?.name, leadPhone: lead?.phone, createdAt: m.createdAt } });
});
crud(r, Waitlist, '/waitlist', {
  filters: ['sizeId', 'status', 'leadId'], sid: true,
  shape: { sizeId: z.string().min(1), leadId: z.string().min(1), status: z.enum(['WAITING', 'FULFILLED', 'CANCELLED']).default('WAITING') },
  refs: { sizeId: UnitSize, leadId: Lead },
});

// ----- Promotions -----
crud(r, Promotion, '/promotions', {
  filters: ['kind'], search: ['code', 'name'], defaults: { usedCount: 0 },
  shape: {
    code: z.string().trim().min(2).max(30).transform((s) => s.toUpperCase()), name: z.string().max(120).default(''), kind: z.enum(PROMO_KINDS),
    value: z.number().nonnegative(), minPeriods: z.number().int().min(1).default(1),
    validFrom: dateStr.nullish(), validTo: dateStr.nullish(), maxUses: z.number().int().positive().nullish(),
  },
});

// ----- Quick quote (not saved) -----
r.post('/quotes', async (req, res) => {
  const b = parse(z.object({ unitId: z.string().min(1), months: z.number().int().min(1).max(60), promotionCode: z.string().nullish() }), req.body);
  const u = await need(Unit, b.unitId, 'Ngăn không tồn tại.');
  const size = await UnitSize.findById(u.sizeId).lean();
  const price = size.listPriceMonth * (u.mergedCount || 1);
  const rent = price * b.months;
  const promo = b.promotionCode ? await loadPromo(b.promotionCode, await siteToday()) : null;
  const discount = promo ? promoDiscount(promo, b.months, price) : 0;
  const deposit = price;
  const firstPaymentTotal = rent - discount + deposit;
  const text = [`Báo giá ngăn ${u.code}`, `Giá: ${vnd(price)}/tháng × ${b.months} tháng = ${vnd(rent)}`, discount ? `Ưu đãi (${promo.code}): -${vnd(discount)}` : null,
    `Tiền cọc: ${vnd(deposit)}`, `Thu lần đầu: ${vnd(firstPaymentTotal)}`].filter(Boolean).join('\n');
  res.json({ rent, discount, deposit, firstPaymentTotal, text });
});

// ----- Vouchers -----
r.get('/vouchers', async (req, res) => res.json(await listPage(Voucher, {}, { limit: req.query.limit, cursor: req.query.cursor })));
r.post('/vouchers', async (req, res) => {
  const b = parse(z.object({ value: z.number().int().positive(), oneTime: z.boolean().default(true) }), req.body);
  const [d] = await Voucher.create([{ _id: uuid(), ...b, code: `VC-${crypto.randomBytes(5).toString('hex').toUpperCase()}`, usedAt: null, usedBillId: null }]);
  res.status(201).json(present(d.toObject()));
});
r.get('/vouchers/:id', async (req, res) => res.json(present(await need(Voucher, req.params.id))));
r.delete('/vouchers/:id', async (req, res) => {
  await withTx(async () => {
    const v = await lock(Voucher, { _id: req.params.id });
    if (!v) throw notFound();
    if (v.usedAt) throw conflict('VOUCHER_USED', 'Voucher đã dùng, không xóa được.');
    await Voucher.deleteOne({ _id: v._id });
  });
  res.status(204).end();
});
r.post('/vouchers/:code/redeem', async (req, res) => {
  const { billId } = parse(z.object({ billId: z.string().nullish() }), req.body);
  const out = await withTx(async () => {
    const v = await lock(Voucher, { code: req.params.code.toUpperCase() });
    if (!v) throw notFound('Voucher không tồn tại.');
    if (v.oneTime && v.usedAt) throw conflict('VOUCHER_USED', 'Voucher đã được sử dụng.');
    let applied = v.value;
    if (billId) {
      const bill = await lock(Bill, { _id: billId });
      if (!bill) throw notFound('Phiếu không tồn tại.');
      if (bill.status !== 'OPEN' || bill.kind === 'FIRST_PAYMENT') throw conflict('ALREADY_PROCESSED', 'Không áp voucher được cho phiếu này.');
      applied = Math.min(v.value, bill.subtotal - bill.discount);
      await Bill.updateOne({ _id: billId }, { $inc: { discount: applied, total: -applied } });
    }
    await Voucher.updateOne({ _id: v._id }, { $set: { usedAt: new Date(), usedBillId: billId ?? null } });
    return { code: v.code, value: v.value, applied, billId: billId ?? null };
  });
  res.json(out);
});

module.exports = r;
