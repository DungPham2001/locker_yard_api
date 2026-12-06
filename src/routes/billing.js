const { Router } = require('../lib/router');
const { Bill, Payment, DepositEntry, Shift, CashEntry, Account, Refund, Contract } = require('../models');
const { parse, z, money, payMethod } = require('../lib/validate');
const { idempotent } = require('../lib/idempotency');
const { conflict, notFound, unprocessable } = require('../lib/errors');
const { audit, contractEvent, siteTimezone } = require('../lib/shared');
const { addDays } = require('../lib/dates');
const { localToUtc } = require('../lib/time');
const { uuid } = require('../lib/util');
const { withTx, lock } = require('../lib/tx');
const { takeSnapshots } = require('../lib/snapshots');
const { openShiftOf } = require('../lib/ledger');
const { listPage, present, need } = require('../lib/data');
const { clean } = require('../lib/crud');
const { getContract } = require('../services/contracts');
const tenant = require('../lib/tenant');

// ---------- VietQR (EMVCo, NAPAS 247) ----------
const tlv = (tag, v) => tag + String(v.length).padStart(2, '0') + v;
function crc16(s) {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i += 1) {
    crc ^= s.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
function vietQrPayload(bin, accountNo, amount, content) {
  const merchant = tlv('00', 'A000000727') + tlv('01', tlv('00', bin) + tlv('01', accountNo)) + tlv('02', 'QRIBFTTA');
  const body = `${tlv('00', '01') + tlv('01', '12') + tlv('38', merchant) + tlv('53', '704') + tlv('54', String(amount)) + tlv('58', 'VN') + tlv('62', tlv('08', content))}6304`;
  return body + crc16(body);
}

/** Expected cash in the drawer = opening cash + cash collected + other cash in - cash out. */
async function shiftTotals(shift) {
  const [p] = await Payment.aggregate([{ $match: { shiftId: shift._id, method: 'CASH' } }, { $group: { _id: null, s: { $sum: '$amount' } } }]);
  const es = await CashEntry.find({ shiftId: shift._id }).lean();
  const [rf] = await Refund.aggregate([{ $match: { shiftId: shift._id, method: 'CASH' } }, { $group: { _id: null, s: { $sum: '$amount' } } }]);
  const cashIn = es.filter((e) => e.kind === 'IN').reduce((s, e) => s + e.amount, 0);
  const cashOutEntries = es.filter((e) => e.kind === 'OUT').reduce((s, e) => s + e.amount, 0);
  const cashCollected = (p?.s ?? 0) + cashIn;
  const cashOut = cashOutEntries + (rf?.s ?? 0); // cash expenses + cash refunds
  return { cashCollected, cashOut, expectedInDrawer: shift.openCash + cashCollected - cashOut };
}

const r = Router();

// ===== Bills =====
r.get('/bills', async (req, res) => {
  const f = {};
  if (req.query.status) f.status = String(req.query.status);
  if (req.query.contractId) f.contractId = String(req.query.contractId);
  res.json(await listPage(Bill, f, { limit: req.query.limit, cursor: req.query.cursor }));
});

const billBody = z.object({ contractId: z.string().nullish(), subtotal: z.number().int().positive(), note: z.string().max(300).default('') });
r.post('/bills', async (req, res) => {
  const b = parse(billBody, req.body);
  const out = await withTx(async () => {
    if (b.contractId) await getContract(b.contractId).catch(() => { throw notFound('Hợp đồng không tồn tại.'); });
    const snaps = await takeSnapshots();
    const [d] = await Bill.create([{ _id: uuid(), contractId: b.contractId ?? null, kind: 'OTHER', status: 'OPEN', subtotal: b.subtotal, discount: 0, lateFee: 0, total: b.subtotal, depositPart: 0, note: b.note, policySnapshot: snaps.policies, bankSnapshot: snaps.bank }]);
    return d.toObject();
  });
  res.status(201).json(present(out));
});

r.get('/bills/:id', async (req, res) => res.json(present(await need(Bill, req.params.id))));

const mustBeOpen = (b) => { if (b.status !== 'OPEN') throw conflict('ALREADY_PROCESSED', 'Phiếu không còn ở trạng thái mở.'); };
const protectFirst = (b) => { if (b.kind === 'FIRST_PAYMENT') throw conflict('BILL_REQUIRES_ACTIVATION', 'Phiếu kỳ đầu của hợp đồng chỉ xử lý qua hợp đồng.'); };

r.patch('/bills/:id', async (req, res) => {
  const b = parse(z.object({ note: z.string().max(300).optional(), subtotal: z.number().int().positive().optional(), status: z.literal('CANCELLED').optional() }), req.body);
  const out = await withTx(async () => {
    const cur = await lock(Bill, { _id: req.params.id });
    if (!cur) throw notFound();
    mustBeOpen(cur); protectFirst(cur);
    const patch = clean({ note: b.note, status: b.status });
    if (b.subtotal !== undefined) { patch.subtotal = b.subtotal; patch.total = b.subtotal - cur.discount; }
    return Bill.findOneAndUpdate({ _id: cur._id }, { $set: patch }, { new: true }).lean();
  });
  res.json(present(out));
});

r.delete('/bills/:id', async (req, res) => {
  await withTx(async () => {
    const cur = await lock(Bill, { _id: req.params.id });
    if (!cur) throw notFound();
    mustBeOpen(cur); protectFirst(cur);
    await Bill.deleteOne({ _id: cur._id });
  });
  res.status(204).end();
});

r.post('/bills/:id/discounts', async (req, res) => {
  const b = parse(z.object({ amount: z.number().int().positive(), reason: z.string().trim().min(1).max(200) }), req.body);
  const out = await withTx(async () => {
    const cur = await lock(Bill, { _id: req.params.id });
    if (!cur) throw notFound();
    mustBeOpen(cur); protectFirst(cur);
    const discount = cur.discount + b.amount;
    if (discount > cur.subtotal) throw unprocessable('DISCOUNT_TOO_LARGE', 'Giảm giá vượt quá giá trị phiếu.');
    await audit('DISCOUNT', 'bill', cur._id, { discount: cur.discount }, { discount, reason: b.reason });
    return Bill.findOneAndUpdate({ _id: cur._id }, { $set: { discount, total: cur.subtotal - discount } }, { new: true }).lean();
  });
  res.json(present(out));
});

r.post('/bills/:id/reopen', async (req, res) => {
  const out = await withTx(async () => {
    const cur = await lock(Bill, { _id: req.params.id });
    if (!cur) throw notFound();
    if (cur.status !== 'CANCELLED') throw conflict('ALREADY_PROCESSED', 'Chỉ mở lại được phiếu đã hủy.');
    return Bill.findOneAndUpdate({ _id: cur._id }, { $set: { status: 'OPEN' } }, { new: true }).lean();
  });
  res.json(present(out));
});

r.get('/bills/:id/payment-qr', async (req, res) => {
  const bill = await need(Bill, req.params.id);
  // The bank info snapshotted when the bill was created; older bills without one use the current info.
  const bank = bill.bankSnapshot ?? (await takeSnapshots()).bank;
  if (!bank) throw conflict('BANK_INFO_MISSING', 'Chưa cài thông tin ngân hàng nhận chuyển khoản.');
  const word = bill.kind === 'RENEW' ? 'GIAHAN' : bill.kind === 'FIRST_PAYMENT' ? 'THUE' : 'PHIEU';
  const transferContent = `${word} ${bill.contractId ?? bill._id.slice(0, 8)}`.slice(0, 25);
  res.json({
    amount: bill.total, transferContent,
    bankSnapshot: { bankCode: bank.bankCode, bankName: bank.bankName, accountNo: bank.accountNo, holderName: bank.holderName },
    qrPayload: vietQrPayload(bank.bin, bank.accountNo, bill.total, transferContent),
  });
});

// ===== Payments (append only) =====
r.get('/payments', async (req, res) => {
  const qs = req.query;
  const f = {};
  for (const k of ['billId', 'contractId', 'shiftId']) if (qs[k]) f[k] = String(qs[k]);
  if (qs.from || qs.to) {
    const tz = await siteTimezone();
    f.at = {};
    if (qs.from) f.at.$gte = localToUtc(String(qs.from), '00:00', tz);
    if (qs.to) f.at.$lt = localToUtc(addDays(String(qs.to), 1), '00:00', tz);
  }
  res.json(await listPage(Payment, f, { limit: qs.limit, cursor: qs.cursor }));
});

/**
 * Record a collection against a bill. The server cannot know whether the customer really transferred:
 * staff reconcile first, then call this endpoint.
 */
r.post('/payments', idempotent((req) => withTx(async () => {
  const b = parse(z.object({ billId: z.string().min(1), method: payMethod, amount: money, freeReason: z.string().trim().min(1).max(300).nullish() }), req.body);
  const bill = await lock(Bill, { _id: b.billId });
  if (!bill) throw notFound();
  mustBeOpen(bill); protectFirst(bill);
  const free = b.method === 'FREE';
  if (free && !b.freeReason) throw unprocessable('FREE_REASON_REQUIRED', 'Miễn thu cần ghi lý do.');
  if (!free && b.amount < bill.total) throw conflict('PAYMENT_INCOMPLETE', 'Chưa thu đủ.', { due: bill.total, paid: b.amount });
  if (!free && b.amount > bill.total) throw unprocessable('OVERPAYMENT', 'Số tiền thu vượt quá số cần thu.', { due: bill.total });
  let shiftId = null;
  if (b.method === 'CASH') {
    const s = await openShiftOf();
    if (!s) throw conflict('SHIFT_NOT_OPEN', 'Cần mở ca trước khi thu tiền mặt.');
    shiftId = s._id;
  }
  const amount = free ? 0 : bill.total;
  const [p] = await Payment.create([{ _id: uuid(), billId: bill._id, contractId: bill.contractId ?? null, method: b.method, amount, depositPart: 0, lateFeePart: 0, category: 'RENT', shiftId, freeReason: free ? b.freeReason : null, at: new Date() }]);
  await Bill.updateOne({ _id: bill._id }, { $set: { status: free ? 'FREE' : 'PAID', paidAt: new Date() } });
  if (bill.contractId) await contractEvent(bill.contractId, 'PAYMENT', `Thu ${amount.toLocaleString('vi-VN')}đ (${b.method})`);
  return { status: 201, body: present(p.toObject()) };
})));

// ===== Deposit ledger =====
r.get('/deposit-entries', async (req, res) => {
  const f = typeof req.query.contractId === 'string' ? { contractId: req.query.contractId } : {};
  const rows = await DepositEntry.find(f).sort({ at: 1, _id: 1 }).lean();
  res.json({ items: rows.map((e) => present(e)), held: rows.reduce((s, e) => s + (e.kind === 'IN' ? e.amount : -e.amount), 0) });
});

r.post('/deposit-entries', async (req, res) => {
  const b = parse(z.object({ contractId: z.string().min(1), kind: z.enum(['IN', 'OUT', 'DEDUCT']), amount: z.number().int().positive(), note: z.string().max(300).default('') }), req.body);
  const out = await withTx(async () => {
    const c = await lock(Contract, { code: b.contractId });
    if (!c) throw notFound('Hợp đồng không tồn tại.');
    if (b.kind !== 'IN') {
      const rows = await DepositEntry.find({ contractId: b.contractId }).lean();
      const held = rows.reduce((s, e) => s + (e.kind === 'IN' ? e.amount : -e.amount), 0);
      if (b.amount > held) throw unprocessable('DEPOSIT_INSUFFICIENT', 'Vượt quá tiền cọc đang giữ.', { held });
    }
    const [d] = await DepositEntry.create([{ _id: uuid(), ...b, at: new Date() }]);
    return d.toObject();
  });
  res.status(201).json(present(out));
});

// ===== Shifts =====
const shiftView = async (s) => {
  const base = { id: s._id, openedAt: s.openedAt, openedBy: s.openedBy, openCash: s.openCash, closedAt: s.closedAt ?? null };
  if (!s.closedAt) return { ...base, ...(await shiftTotals(s)), status: 'OPEN' };
  return { ...base, expected: s.expectedCash, counted: s.countedCash, difference: s.difference, status: s.result };
};

r.post('/shifts/open', idempotent((req) => withTx(async () => {
  const { openCash } = parse(z.object({ openCash: money }), req.body);
  if (await openShiftOf()) throw conflict('SHIFT_ALREADY_OPEN', 'Đang có ca mở.');
  const a = await Account.findById(tenant.current()).lean();
  const [s] = await Shift.create([{ _id: uuid(), open: true, openedAt: new Date(), openedBy: a?.displayName || '', openCash, closedAt: null }]);
  return { status: 201, body: await shiftView(s.toObject()) };
})));

r.post('/shifts/:id/close', idempotent((req) => withTx(async () => {
  const { countedCash } = parse(z.object({ countedCash: money }), req.body);
  const s = await lock(Shift, { _id: req.params.id });
  if (!s) throw notFound();
  if (s.closedAt) throw conflict('ALREADY_PROCESSED', 'Ca đã đóng.');
  const { expectedInDrawer } = await shiftTotals(s);
  const difference = countedCash - expectedInDrawer;
  const result = difference === 0 ? 'MATCH' : difference > 0 ? 'OVER' : 'SHORT';
  // The difference is only recorded, the ledger is never adjusted.
  await Shift.updateOne({ _id: s._id }, { $set: { open: false, closedAt: new Date(), expectedCash: expectedInDrawer, countedCash, difference, result } });
  return { body: { expected: expectedInDrawer, counted: countedCash, difference, status: result } };
})));

r.get('/shifts', async (req, res) => {
  const page = await listPage(Shift, {}, { limit: req.query.limit || 30, cursor: req.query.cursor });
  const raw = await Shift.find({ _id: { $in: page.items.map((s) => s.id) } }).lean();
  const byId = new Map(raw.map((s) => [s._id, s]));
  res.json({ items: await Promise.all(page.items.map((s) => shiftView(byId.get(s.id)))), nextCursor: page.nextCursor });
});
r.get('/shifts/:id', async (req, res) => res.json(await shiftView(await need(Shift, req.params.id))));

// ===== Cash in/out inside a shift (only while the shift is open) =====
const cashBody = z.object({ kind: z.enum(['IN', 'OUT']), amount: z.number().int().positive(), note: z.string().max(300).default('') });
const ensureOpenShiftOf = async (shiftId) => {
  const s = await lock(Shift, { _id: shiftId });
  if (!s || s.closedAt) throw conflict('SHIFT_NOT_OPEN', 'Ca đã đóng, không sửa được.');
};
r.get('/cash-entries', async (req, res) => {
  const f = typeof req.query.shiftId === 'string' ? { shiftId: req.query.shiftId } : {};
  res.json(await listPage(CashEntry, f, { limit: req.query.limit, cursor: req.query.cursor }));
});
r.post('/cash-entries', async (req, res) => {
  const b = parse(cashBody, req.body);
  const out = await withTx(async () => {
    const s = await openShiftOf();
    if (!s) throw conflict('SHIFT_NOT_OPEN', 'Cần mở ca trước.');
    const [d] = await CashEntry.create([{ _id: uuid(), ...b, shiftId: s._id }]);
    return d.toObject();
  });
  res.status(201).json(present(out));
});
r.patch('/cash-entries/:id', async (req, res) => {
  const b = clean(parse(cashBody.partial(), req.body));
  const out = await withTx(async () => {
    const cur = await need(CashEntry, req.params.id);
    await ensureOpenShiftOf(cur.shiftId);
    return CashEntry.findOneAndUpdate({ _id: cur._id }, { $set: b }, { new: true }).lean();
  });
  res.json(present(out));
});
r.delete('/cash-entries/:id', async (req, res) => {
  await withTx(async () => {
    const cur = await need(CashEntry, req.params.id);
    await ensureOpenShiftOf(cur.shiftId);
    await CashEntry.deleteOne({ _id: cur._id });
  });
  res.status(204).end();
});

module.exports = r;
module.exports.vietQrPayload = vietQrPayload;
module.exports.shiftTotals = shiftTotals;
