const { Router } = require('../lib/router');
const { Service, Tenant, StockItem, StockMovement, Supplier, Loan, UnitSize, Unit } = require('../models');
const { crud, clean } = require('../lib/crud');
const { parse, z, money } = require('../lib/validate');
const { idempotent } = require('../lib/idempotency');
const { conflict, notFound } = require('../lib/errors');
const { addPayment, newBill } = require('../lib/ledger');
const { uuid, sid, noAccent } = require('../lib/util');
const { withTx, lock } = require('../lib/tx');
const { loadRules } = require('../lib/rules');
const { present, need, escapeRe, listPage } = require('../lib/data');

const itemBody = z.object({ name: z.string().trim().min(1).max(120), price: z.number().int().nonnegative(), minQty: z.number().int().nonnegative().default(0), unitLabel: z.string().max(20).default('cái') });

/** Stock = sum of the stock ledger; there is no editable stock column. */
async function stockOf(itemId) {
  const [s] = await StockMovement.aggregate([{ $match: { itemId } }, { $group: { _id: null, s: { $sum: '$qty' } } }]);
  return s?.s ?? 0;
}
async function addMovement(m) {
  const [d] = await StockMovement.create([{ _id: sid(), unitCost: null, supplierId: null, ref: null, note: '', ...m }]);
  return present(d.toObject());
}
async function lockItem(id) {
  const it = await lock(StockItem, { _id: id });
  if (!it) throw notFound('Mặt hàng không tồn tại.');
  return it;
}

const r = Router();

// ===== Extra services =====
crud(r, Service, '/services', {
  filters: ['active'], search: ['name'],
  shape: { name: z.string().trim().min(1).max(120), price: z.number().int().nonnegative(), unitLabel: z.string().max(20).default('lần'), active: z.boolean().default(true) },
});
r.post('/services/:id/charge', idempotent((req) => withTx(async () => {
  const b = parse(z.object({ tenantId: z.string().nullish(), qty: z.number().int().positive().max(1000), method: z.enum(['CASH', 'TRANSFER']) }), req.body);
  const s = await need(Service, req.params.id);
  if (!s.active) throw conflict('SERVICE_INACTIVE', 'Dịch vụ đang ngừng cung cấp.');
  if (b.tenantId && !(await Tenant.exists({ _id: b.tenantId }))) throw notFound('Người thuê không tồn tại.');
  const total = s.price * b.qty;
  const bill = await newBill({ kind: 'SERVICE', subtotal: total, note: `${s.name} × ${b.qty}`, items: [{ serviceId: s._id, name: s.name, qty: b.qty, price: s.price, tenantId: b.tenantId ?? null }] });
  const payment = await addPayment({ billId: bill.id, method: b.method, amount: total, category: 'SERVICE' });
  return { status: 201, body: { billId: bill.id, total, payment: present(payment) } };
})));

// ===== Items and the stock ledger =====
const withStock = async (it) => ({ ...present(it), stock: await stockOf(it._id) });

r.get('/stock-items', async (req, res) => {
  const f = req.query.q ? { search: new RegExp(escapeRe(noAccent(String(req.query.q)))) } : {};
  const rows = await StockItem.find(f).sort({ name: 1 }).lean();
  const sums = await StockMovement.aggregate([{ $match: { itemId: { $in: rows.map((i) => i._id) } } }, { $group: { _id: '$itemId', s: { $sum: '$qty' } } }]);
  const by = new Map(sums.map((x) => [x._id, x.s]));
  const out = rows.map((i) => { const stock = by.get(i._id) ?? 0; return { ...present(i), stock, belowMin: stock < i.minQty }; });
  res.json({ items: req.query.belowMin === 'true' ? out.filter((i) => i.belowMin) : out, nextCursor: null });
});
r.post('/stock-items', async (req, res) => {
  const b = parse(itemBody, req.body);
  const [d] = await StockItem.create([{ _id: uuid(), ...b, search: noAccent(b.name) }]);
  res.status(201).json({ ...present(d.toObject()), stock: 0 });
});
r.get('/stock-items/:id', async (req, res) => res.json(await withStock(await need(StockItem, req.params.id))));
r.patch('/stock-items/:id', async (req, res) => {
  const b = clean(parse(itemBody.partial(), req.body));
  const it = await StockItem.findOneAndUpdate({ _id: req.params.id }, { $set: { ...b, ...(b.name ? { search: noAccent(b.name) } : {}) } }, { new: true }).lean();
  if (!it) throw notFound();
  res.json(await withStock(it));
});
r.delete('/stock-items/:id', async (req, res) => {
  const it = await need(StockItem, req.params.id);
  if (await StockMovement.exists({ itemId: it._id })) throw conflict('HAS_REFERENCES', 'Mặt hàng đã có sổ kho, không thể xóa.');
  await StockItem.deleteOne({ _id: it._id });
  res.status(204).end();
});

r.get('/stock-movements', async (req, res) => {
  const f = typeof req.query.itemId === 'string' ? { itemId: req.query.itemId } : {};
  res.json(await listPage(StockMovement, f, { limit: req.query.limit, cursor: req.query.cursor }));
});

const receiveB = z.object({ itemId: z.string().min(1), qty: z.number().int().positive(), unitCost: money.nullish(), supplierId: z.string().nullish(), note: z.string().max(300).default('') });
const wasteB = z.object({ itemId: z.string().min(1), qty: z.number().int().positive(), reason: z.string().trim().min(1).max(300) });
const takeB = z.object({ itemId: z.string().min(1), counted: z.number().int().nonnegative(), note: z.string().max(300).default('') });

const receive = async (b) => { await lockItem(b.itemId); return addMovement({ kind: 'RECEIVE', ...b }); };
const waste = async (b) => {
  await lockItem(b.itemId);
  const have = await stockOf(b.itemId);
  if (b.qty > have) throw conflict('OUT_OF_STOCK', 'Hao hụt vượt quá tồn kho.', { stock: have });
  return addMovement({ itemId: b.itemId, kind: 'WASTE', qty: -b.qty, note: b.reason });
};
r.post('/stock/receive', idempotent((req) => withTx(async () => ({ status: 201, body: await receive(parse(receiveB, req.body)) }))));
r.post('/stock/waste', idempotent((req) => withTx(async () => ({ status: 201, body: await waste(parse(wasteB, req.body)) }))));
/** Stocktake: writes an ADJUST row with the difference between the count and the book stock. */
r.post('/stock/stocktake', idempotent((req) => withTx(async () => {
  const b = parse(takeB, req.body);
  await lockItem(b.itemId);
  const have = await stockOf(b.itemId);
  const mv = await addMovement({ itemId: b.itemId, kind: 'ADJUST', qty: b.counted - have, note: b.note || 'Kiểm kho' });
  return { status: 201, body: { movement: mv, bookStock: have, counted: b.counted, difference: b.counted - have } };
})));
/** Direct ledger posting: receive / waste / adjust only; sales go through /sales. */
r.post('/stock-movements', idempotent((req) => withTx(async () => {
  const b = parse(z.discriminatedUnion('kind', [
    receiveB.extend({ kind: z.literal('RECEIVE') }), wasteB.extend({ kind: z.literal('WASTE') }), takeB.extend({ kind: z.literal('ADJUST') }),
  ]), req.body);
  if (b.kind === 'RECEIVE') return { status: 201, body: await receive(b) };
  if (b.kind === 'WASTE') return { status: 201, body: await waste(b) };
  await lockItem(b.itemId);
  return { status: 201, body: await addMovement({ itemId: b.itemId, kind: 'ADJUST', qty: b.counted - (await stockOf(b.itemId)), note: b.note }) };
})));

// ===== Counter sales: stock and payment in one transaction =====
r.post('/sales', idempotent((req) => withTx(async () => {
  const b = parse(z.object({ items: z.array(z.object({ itemId: z.string().min(1), qty: z.number().int().positive().max(1000) })).min(1).max(50), method: z.enum(['CASH', 'TRANSFER']) }), req.body);
  const merged = new Map();
  for (const i of b.items) merged.set(i.itemId, (merged.get(i.itemId) ?? 0) + i.qty);
  const ids = [...merged.keys()].sort(); // fixed lock order: no deadlock between two orders
  const lines = [];
  for (const id of ids) {
    const it = await lockItem(id);
    const qty = merged.get(id);
    const have = await stockOf(id);
    if (qty > have) throw conflict('OUT_OF_STOCK', `Không đủ hàng: ${it.name}.`, { itemId: id, stock: have, requested: qty });
    lines.push({ itemId: id, name: it.name, qty, price: it.price });
  }
  const total = lines.reduce((s, l) => s + l.qty * l.price, 0);
  const bill = await newBill({ kind: 'SALE', subtotal: total, note: 'Bán tại quầy', items: lines });
  const payment = await addPayment({ billId: bill.id, method: b.method, amount: total, category: 'RETAIL' });
  for (const l of lines) await addMovement({ itemId: l.itemId, kind: 'SALE', qty: -l.qty, ref: bill.id });
  return { status: 201, body: { billId: bill.id, total, items: lines, payment: present(payment) } };
})));

crud(r, Supplier, '/suppliers', { search: ['name', 'phone'], shape: { name: z.string().trim().min(1).max(120), phone: z.string().max(30).default(''), note: z.string().max(500).default('') } });
crud(r, Loan, '/loans', {
  filters: ['tenantId'], search: ['itemName'], dates: ['returnedAt'], refs: { tenantId: Tenant }, defaults: { returnedAt: null },
  shape: { itemName: z.string().trim().min(1).max(120), tenantId: z.string().nullish(), returnedAt: z.string().datetime({ offset: true }).nullish(), note: z.string().max(300).default('') },
});

// ===== Price suggestions (suggest only, never changes a price) =====
r.get('/pricing/suggestions', async (_req, res) => {
  const longVacant = Number((await loadRules()).longVacantDays);
  const cutoff = new Date(Date.now() - longVacant * 86400000);
  const sizesRaw = await UnitSize.find({}).lean();
  const units = await Unit.find({}).lean();
  const sizes = sizesRaw.map((s) => {
    const us = units.filter((u) => u.sizeId === s._id);
    return {
      id: s._id, name: s.name, area: s.lengthCm * s.widthCm,
      rentable: us.filter((u) => !['RETIRED', 'MAINTENANCE'].includes(u.status)).length,
      occupied: us.filter((u) => ['RENTED', 'GRACE', 'LOCKED_HOLD'].includes(u.status)).length,
      longVacant: us.filter((u) => u.status === 'VACANT' && new Date(u.statusSince) < cutoff).length,
    };
  }).sort((a, b) => a.area - b.area);
  const out = [];
  if (sizes.length) {
    const large = sizes[sizes.length - 1];
    if (large.longVacant > 0) out.push({ kind: 'LARGE_LONG_VACANT', sizeId: large.id, suggestedChangePct: -10, text: `Cỡ ${large.name} có ${large.longVacant} ngăn trống trên ${longVacant} ngày. Cân nhắc giảm giá khoảng 10% hoặc làm ưu đãi.` });
  }
  if (sizes.length >= 3) {
    const mid = sizes[Math.floor(sizes.length / 2)];
    if (mid.rentable > 0 && mid.occupied / mid.rentable >= 0.9) out.push({ kind: 'MEDIUM_NEARLY_FULL', sizeId: mid.id, suggestedChangePct: 5, text: `Cỡ ${mid.name} đã lấp đầy ${Math.round((mid.occupied / mid.rentable) * 100)}%. Có thể tăng giá khoảng 5%.` });
  }
  res.json(out);
});

module.exports = r;
