const { Router } = require('../lib/router');
const { Contract, ContractPeriod, ContractEvent, Unit, Tenant, Hold, Bill, Payment, DepositEntry, Promotion } = require('../models');
const { parse, z, money, payMethod } = require('../lib/validate');
const { idempotent } = require('../lib/idempotency');
const { conflict, notFound, unprocessable } = require('../lib/errors');
const { contractEvent, logUnitStatus, siteToday } = require('../lib/shared');
const { addDays } = require('../lib/dates');
const { uuid, noAccent } = require('../lib/util');
const { withTx, lock } = require('../lib/tx');
const { openShiftOf } = require('../lib/ledger');
const { loadRules } = require('../lib/rules');
const { escapeRe, enc, dec } = require('../lib/data');
const { earnCommission } = require('../services/commission');
const { views, createBody, getContract, createDraft } = require('../services/contracts');

const PAGE_FILTERS = ['active', 'soon', 'grace', 'ended', 'draft'];
const r = Router();

async function loadView(code) {
  const row = await getContract(code);
  return { row, view: (await views([row], await siteToday()))[0] };
}

r.get('/', async (req, res) => {
  const qs = req.query;
  if (qs.filter && !PAGE_FILTERS.includes(qs.filter)) throw unprocessable('INVALID_FILTER', 'filter không hợp lệ.');
  const today = await siteToday();
  const noticeDays = Number((await loadRules()).expiryNoticeDays);
  const f = {};
  switch (qs.filter) {
    case 'active': f.status = 'ACTIVE'; break;
    case 'soon': f.status = 'ACTIVE'; f.endDate = { $lte: addDays(today, noticeDays) }; break;
    case 'grace': f.status = 'GRACE'; break;
    case 'ended': f.status = { $in: ['ENDED', 'TRANSFERRED'] }; break;
    case 'draft': f.status = 'DRAFT'; break;
    default: break;
  }
  const and = [];
  if (qs.q) {
    const key = noAccent(String(qs.q));
    const re = new RegExp(escapeRe(key), 'i');
    const tenantIds = (await Tenant.find({ search: re }, { _id: 1 }).lean()).map((t) => t._id);
    const unitIds = (await Unit.find({ code: re }, { _id: 1 }).lean()).map((u) => u._id);
    and.push({ $or: [{ tenantId: { $in: tenantIds } }, { unitId: { $in: unitIds } }, { code: re }] });
  }
  if (qs.cursor) {
    const [d, s] = dec(String(qs.cursor)).split('|');
    and.push({ $or: [{ endDate: { $gt: d } }, { endDate: d, seq: { $gt: Number(s) } }] });
  }
  if (and.length) f.$and = and;
  const limit = Math.min(Number(qs.limit) || 100, 200);
  const rows = await Contract.find(f).sort({ endDate: 1, seq: 1 }).limit(limit + 1).lean();
  const more = rows.length > limit;
  const page = more ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];
  res.json({ items: await views(page, today), nextCursor: more ? enc(`${last.endDate}|${last.seq}`) : null });
});

r.get('/:id', async (req, res) => {
  const { row, view } = await loadView(req.params.id);
  res.json({
    ...view, goodsDeclaration: row.goodsDeclaration, termsAccepted: row.termsAccepted,
    policySnapshot: row.policySnapshot, bankSnapshot: row.bankSnapshot, activatedAt: row.activatedAt, endedAt: row.endedAt,
  });
});

r.get('/:id/periods', async (req, res) => {
  await getContract(req.params.id);
  const rows = await ContractPeriod.find({ contractId: req.params.id }).sort({ fromDate: 1 }).lean();
  res.json(rows.map((p) => ({ id: p._id, fromDate: p.fromDate, toDate: p.toDate, amount: p.amount, paymentId: p.paymentId })));
});

r.get('/:id/timeline', async (req, res) => {
  await getContract(req.params.id);
  const rows = await ContractEvent.find({ contractId: req.params.id }).sort({ _id: 1 }).lean();
  res.json(rows.map((e) => ({ kind: e.kind, text: e.text, at: e.at })));
});

r.post('/', idempotent((req) => withTx(async () => ({ status: 201, body: await createDraft(parse(createBody, req.body)) }))));

r.delete('/:id', async (req, res) => {
  await withTx(async () => {
    const c = await getContract(req.params.id, true);
    if (c.status !== 'DRAFT') throw conflict('CONTRACT_NOT_DRAFT', 'Chỉ xóa được hợp đồng nháp.');
    const h = await Hold.findOne({ contractId: c.code, status: 'CONVERTED' }).lean();
    if (h) {
      await Hold.updateOne({ _id: h._id }, { $set: { status: 'CANCELLED', contractId: null, active: false } });
      await logUnitStatus(h.unitId, 'HELD', 'VACANT', 'HOLD_RELEASED', h._id);
    }
    await Bill.deleteMany({ contractId: c.code });
    await ContractEvent.deleteMany({ contractId: c.code });
    await Contract.deleteOne({ _id: c._id });
  });
  res.status(204).end();
});

// ----- Activate: one transaction, with locks -----
const activateBody = z.object({ method: payMethod, amount: money, freeReason: z.string().trim().min(1).max(300).nullish() });

r.post('/:id/activate', idempotent((req) => withTx(async () => {
  const b = parse(activateBody, req.body);
  const c = await getContract(req.params.id, true);
  if (c.status !== 'DRAFT') throw conflict('ALREADY_PROCESSED', 'Hợp đồng đã được kích hoạt hoặc đã đóng.');
  // Locking the unit makes two requests renting the same unit queue up: the second sees RENTED.
  const unit = await lock(Unit, { _id: c.unitId });
  const hold = await Hold.findOne({ unitId: unit._id, contractId: c.code, status: 'CONVERTED' }).lean();
  if (!(unit.status === 'VACANT' || (unit.status === 'HELD' && hold))) throw conflict('UNIT_NOT_VACANT', 'Ngăn không còn trống.', { unitId: unit._id });
  const bill = await Bill.findOne({ contractId: c.code, kind: 'FIRST_PAYMENT', status: 'OPEN' }).lean();
  if (!bill) throw conflict('ALREADY_PROCESSED', 'Phiếu thu kỳ đầu đã được xử lý.');

  const free = b.method === 'FREE';
  if (free) {
    if (!b.freeReason) throw unprocessable('FREE_REASON_REQUIRED', 'Miễn thu cần ghi lý do.');
  } else if (b.amount < bill.total) {
    throw conflict('PAYMENT_INCOMPLETE', 'Chưa thu đủ kỳ đầu và tiền cọc.', { due: bill.total, paid: b.amount });
  } else if (b.amount > bill.total) {
    throw unprocessable('OVERPAYMENT', 'Số tiền thu vượt quá số cần thu.', { due: bill.total });
  }
  let shiftId = null;
  if (b.method === 'CASH') {
    const s = await openShiftOf();
    if (!s) throw conflict('SHIFT_NOT_OPEN', 'Cần mở ca trước khi thu tiền mặt.');
    shiftId = s._id;
  }
  if (c.promotionCode) {
    // atomic use counter; used up in the meantime -> reject
    const up = await Promotion.findOneAndUpdate({ code: c.promotionCode, $or: [{ maxUses: null }, { $expr: { $lt: ['$usedCount', '$maxUses'] } }] }, { $inc: { usedCount: 1 } });
    if (!up) throw unprocessable('PROMOTION_INVALID', 'Mã ưu đãi đã hết lượt.');
  }

  const paymentId = uuid();
  const amount = free ? 0 : bill.total;
  const depositPart = free ? 0 : c.deposit;
  await Payment.create([{ _id: paymentId, billId: bill._id, contractId: c.code, method: b.method, amount, depositPart, lateFeePart: 0, category: 'RENT', shiftId, freeReason: free ? b.freeReason : null, at: new Date() }]);
  await Bill.updateOne({ _id: bill._id }, { $set: { status: free ? 'FREE' : 'PAID', paidAt: new Date() } });
  await ContractPeriod.create([{ _id: uuid(), contractId: c.code, fromDate: c.startDate, toDate: c.endDate, amount: bill.subtotal - bill.discount, paymentId }]);
  if (depositPart > 0) await DepositEntry.create([{ _id: uuid(), contractId: c.code, kind: 'IN', amount: depositPart, note: 'Cọc khi kích hoạt', at: new Date() }]);
  await Contract.updateOne({ _id: c._id }, { $set: { status: 'ACTIVE', live: true, activatedAt: new Date(), freeReason: free ? b.freeReason : null } });
  await Unit.updateOne({ _id: unit._id }, { $set: { hadContract: true } });
  await logUnitStatus(unit._id, unit.status, 'RENTED', 'CONTRACT_ACTIVATED', c.code);
  if (hold) await Hold.updateOne({ _id: hold._id }, { $set: { status: 'CONVERTED' } });
  if (c.staffId && !free) await earnCommission(c, bill.subtotal - bill.discount);
  await contractEvent(c.code, 'ACTIVATED', free ? `Kích hoạt (miễn thu: ${b.freeReason})` : `Kích hoạt, thu ${amount.toLocaleString('vi-VN')}đ`);
  return { body: { status: 'ACTIVE', unit: { id: unit._id, status: 'RENTED' }, payment: { id: paymentId, method: b.method, amount, depositPart, billId: bill._id } } };
})));

module.exports = r;
