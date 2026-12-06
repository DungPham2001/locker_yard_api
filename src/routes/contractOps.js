const { Router } = require('../lib/router');
const { Contract, ContractPeriod, ContractMove, DepositEntry, Unit, UnitSize, Bill, Payment, Refund, Shift, GraceStep, ContactLog, Inventory, Site, Tenant } = require('../models');
const { parse, z, money, payMethod } = require('../lib/validate');
const { idempotent } = require('../lib/idempotency');
const { conflict, notFound, unprocessable } = require('../lib/errors');
const { contractEvent, logUnitStatus, siteToday, siteTimezone } = require('../lib/shared');
const { addDays, daysBetween, periodEnd } = require('../lib/dates');
const { localToUtc } = require('../lib/time');
const { uuid } = require('../lib/util');
const { addPayment, addRefund, checkAmount, newBill } = require('../lib/ledger');
const { bestPrepayPromo, lateFeeFor } = require('../lib/promo');
const { crud } = require('../lib/crud');
const { withTx, lock } = require('../lib/tx');
const { takeSnapshots } = require('../lib/snapshots');
const { loadRules } = require('../lib/rules');
const { listPage, present, need } = require('../lib/data');
const { clawbackCommission } = require('../services/commission');
const { views, getContract } = require('../services/contracts');

const requireLive = (c, code = 'CONTRACT_NOT_ACTIVE') => {
  if (c.status !== 'ACTIVE' && c.status !== 'GRACE') throw conflict(code, 'Hợp đồng không ở trạng thái hiệu lực hoặc ân hạn.');
};
const unitStatusFor = (contractStatus) => (contractStatus === 'GRACE' ? 'GRACE' : 'RENTED');

async function depositHeld(code) {
  const rows = await DepositEntry.find({ contractId: code }).lean();
  return rows.reduce((s, e) => s + (e.kind === 'IN' ? e.amount : -e.amount), 0);
}

/** Renewal quote for `periods` periods. The late fee is computed AT COLLECTION from days late and the rule at that time. */
async function renewQuote(c, periods, today) {
  const periodsPrice = c.pricePerCycle * periods;
  const { promo, discount } = await bestPrepayPromo(periods, c.pricePerCycle, today);
  const daysLate = Math.max(0, daysBetween(today, c.endDate));
  const lateFee = daysLate > 0 ? lateFeeFor((await loadRules()).lateFeeRule, daysLate) : 0;
  return { periodsPrice, discount, lateFee, total: periodsPrice - discount + lateFee, daysLate, promotionCode: promo?.code ?? null };
}

async function moveQuote(c, toUnitId, today) {
  const to = await Unit.findById(toUnitId).lean();
  if (!to) throw notFound('Ngăn đích không tồn tại.');
  const size = await UnitSize.findById(to.sizeId).lean();
  const last = await ContractPeriod.findOne({ contractId: c.code }).sort({ toDate: -1 }).lean();
  const cycleDays = daysBetween(last.toDate, last.fromDate) + 1;
  const remainingDays = Math.min(cycleDays, Math.max(0, daysBetween(last.toDate, today)));
  const factor = c.cycle === 'MONTH' ? 1 : c.cycle === 'QUARTER' ? 3 : 12 / 52;
  const newPrice = Math.round(size.listPriceMonth * (to.mergedCount || 1) * factor);
  // (new unit price - old unit price) x days left / days of the current period
  const signed = Math.round(((newPrice - c.pricePerCycle) * remainingDays) / cycleDays);
  return { to, newPrice, remainingDays, signed, adjustAmount: Math.abs(signed), direction: signed > 0 ? 'COLLECT' : signed < 0 ? 'REFUND' : 'NONE' };
}

const r = Router();

// ----- Overdue -----
r.get('/contracts/overdue', async (req, res) => {
  const days = Math.max(1, Number(req.query.days) || 1);
  const today = await siteToday();
  const rows = await Contract.find({ status: { $in: ['ACTIVE', 'GRACE'] }, endDate: { $lte: addDays(today, -days) } }).sort({ endDate: 1, seq: 1 }).lean();
  const items = await views(rows, today);
  res.json({ items: items.map((v) => ({ ...v, daysOverdue: -(v.daysLeft ?? 0) })), nextCursor: null });
});

// ----- Renew -----
const renewBody = z.object({ periods: z.number().int().min(1).max(24), method: payMethod, amount: money, freeReason: z.string().trim().min(1).max(300).nullish() });

r.post('/contracts/:id/renew/preview', async (req, res) => {
  const { periods } = parse(z.object({ periods: z.number().int().min(1).max(24) }), req.body);
  const c = await getContract(req.params.id);
  requireLive(c, 'CONTRACT_NOT_RENEWABLE');
  const { periodsPrice, discount, lateFee, total } = await renewQuote(c, periods, await siteToday());
  res.json({ periodsPrice, discount, lateFee, total });
});

r.post('/contracts/:id/renew', idempotent((req) => withTx(async () => {
  const b = parse(renewBody, req.body);
  const c = await getContract(req.params.id, true);
  requireLive(c, 'CONTRACT_NOT_RENEWABLE');
  const today = await siteToday();
  const quote = await renewQuote(c, b.periods, today);
  checkAmount(b.method, b.amount, quote.total, b.freeReason);

  const n = await ContractPeriod.countDocuments({ contractId: c.code });
  const snaps = await takeSnapshots();
  const bill = await newBill({ contractId: c.code, kind: 'RENEW', subtotal: quote.periodsPrice, discount: quote.discount, lateFee: quote.lateFee, note: `Gia hạn ${b.periods} kỳ ${c.code}`, policies: snaps.policies, bank: snaps.bank });
  const pay = await addPayment({ billId: bill.id, contractId: c.code, method: b.method, amount: bill.total, latePart: quote.lateFee, category: 'RENT', freeReason: b.freeReason });

  // A new period starts the day after the previous one ends; counted from the contract start so months do not drift.
  const rentNet = quote.periodsPrice - quote.discount;
  let allocated = 0;
  const rows = [];
  for (let k = 1; k <= b.periods; k += 1) {
    const idx = n + k;
    const from = idx === 1 ? c.startDate : addDays(periodEnd(c.startDate, c.cycle, idx - 1), 1);
    const amt = k === b.periods ? rentNet - allocated : Math.round(rentNet / b.periods);
    allocated += amt;
    rows.push({ _id: uuid(), contractId: c.code, fromDate: from, toDate: periodEnd(c.startDate, c.cycle, idx), amount: amt, paymentId: pay._id });
  }
  await ContractPeriod.create(rows, { ordered: true });
  const newEnd = periodEnd(c.startDate, c.cycle, n + b.periods);
  await Contract.updateOne({ _id: c._id }, { $set: { endDate: newEnd, status: 'ACTIVE', live: true, lockHold: false } });
  if (c.status === 'GRACE') {
    const u = await lock(Unit, { _id: c.unitId });
    await logUnitStatus(c.unitId, u.status, 'RENTED', 'RENEWED', c.code);
  }
  await contractEvent(c.code, 'RENEWED', `${today.split('-').reverse().join('/')} · Gia hạn ${b.periods} kỳ`);
  return { body: { newEndDate: newEnd, totalPaid: pay.amount, lateFee: quote.lateFee, discount: quote.discount } };
})));

// ----- Move -----
const moveBody = z.object({ toUnitId: z.string().min(1), method: z.enum(['CASH', 'TRANSFER']).optional(), reason: z.string().max(300).default(''), amount: money.optional() });

r.post('/contracts/:id/move/preview', async (req, res) => {
  const { toUnitId } = parse(z.object({ toUnitId: z.string().min(1) }), req.body);
  const c = await getContract(req.params.id);
  requireLive(c);
  const m = await moveQuote(c, toUnitId, await siteToday());
  res.json({ adjustAmount: m.adjustAmount, direction: m.direction, remainingDays: m.remainingDays, newPricePerCycle: m.newPrice });
});

r.post('/contracts/:id/move', idempotent((req) => withTx(async () => {
  const b = parse(moveBody, req.body);
  const c = await getContract(req.params.id, true);
  requireLive(c);
  if (b.toUnitId === c.unitId) throw unprocessable('MOVE_SAME_UNIT', 'Ngăn đích trùng ngăn hiện tại.');
  const today = await siteToday();
  // lock both units in id order so two crossing moves do not deadlock
  const ids = [c.unitId, b.toUnitId].sort();
  const locked = [];
  for (const id of ids) { const u = await lock(Unit, { _id: id }); if (u) locked.push(u); }
  const from = locked.find((u) => u._id === c.unitId);
  const to = locked.find((u) => u._id === b.toUnitId);
  if (!to) throw notFound('Ngăn đích không tồn tại.');
  if (to.status !== 'VACANT') throw conflict('UNIT_NOT_VACANT', 'Ngăn đích không còn trống.', { unitId: to._id });
  const m = await moveQuote(c, b.toUnitId, today);
  if (m.direction !== 'NONE') {
    if (!b.method) throw unprocessable('METHOD_REQUIRED', 'Cần chọn hình thức thu/hoàn.');
    if (b.amount !== undefined && b.amount !== m.adjustAmount) throw conflict('PAYMENT_INCOMPLETE', 'Số tiền không khớp phần chênh.', { due: m.adjustAmount });
    if (m.direction === 'COLLECT') {
      const bill = await newBill({ contractId: c.code, kind: 'MOVE', subtotal: m.adjustAmount, note: `Chênh lệch chuyển ngăn ${c.code}` });
      await addPayment({ billId: bill.id, contractId: c.code, method: b.method, amount: m.adjustAmount, category: 'RENT' });
    } else {
      await addRefund({ contractId: c.code, method: b.method, amount: m.adjustAmount, reason: 'Hoàn chênh lệch chuyển ngăn' });
    }
  }
  // `live` unique index is per unit: the move updates unitId on the live contract itself
  await Contract.updateOne({ _id: c._id }, { $set: { unitId: b.toUnitId, pricePerCycle: m.newPrice } });
  await Unit.updateOne({ _id: to._id }, { $set: { hadContract: true } });
  await logUnitStatus(to._id, 'VACANT', unitStatusFor(c.status), 'CONTRACT_MOVED_IN', c.code);
  await logUnitStatus(from._id, from.status, 'MAINTENANCE', 'CLEANUP', c.code); // waiting for cleaning
  await ContractMove.create({ _id: uuid(), contractId: c.code, fromUnitId: from._id, toUnitId: to._id, adjustAmount: m.adjustAmount, direction: m.direction, reason: b.reason });
  await contractEvent(c.code, 'MOVED', `Chuyển từ ${from.code} sang ${to.code}`);
  return { body: { adjustAmount: m.adjustAmount, direction: m.direction, remainingDays: m.remainingDays } };
})));

// ----- End (return the unit) -----
const endBody = z.object({
  cleared: z.boolean(), damaged: z.boolean().default(false), damageDeduction: money.default(0),
  note: z.string().max(500).default(''), refundMethod: z.enum(['CASH', 'TRANSFER']).default('CASH'),
});
r.post('/contracts/:id/end', idempotent((req) => withTx(async () => {
  const b = parse(endBody, req.body);
  const c = await getContract(req.params.id, true);
  requireLive(c);
  if (!b.cleared) throw unprocessable('UNIT_NOT_CLEARED', 'Cần dọn sạch ngăn trước khi trả.');
  if (!b.damaged && b.damageDeduction > 0) throw unprocessable('DEDUCTION_WITHOUT_DAMAGE', 'Chỉ trừ cọc khi có hư hại.');
  const held = await depositHeld(c.code);
  if (b.damageDeduction > held) throw unprocessable('DEDUCTION_TOO_LARGE', 'Khoản trừ vượt quá tiền cọc đang giữ.', { held });
  const refund = held - b.damageDeduction;
  const today = await siteToday();
  const u = await lock(Unit, { _id: c.unitId });

  if (refund > 0) await addRefund({ contractId: c.code, method: b.refundMethod, amount: refund, depositPart: refund, reason: 'Hoàn cọc khi trả ngăn' });
  if (b.damageDeduction > 0) await DepositEntry.create({ _id: uuid(), contractId: c.code, kind: 'DEDUCT', amount: b.damageDeduction, note: b.note || 'Trừ hư hại', at: new Date() });
  if (refund > 0) await DepositEntry.create({ _id: uuid(), contractId: c.code, kind: 'OUT', amount: refund, note: 'Hoàn cọc', at: new Date() });
  const earlyReturn = c.endDate > today;
  // Early return follows the policy snapshotted at contract creation (it may be non-refundable), not today's policy.
  const policy = (c.policySnapshot || []).find((p) => p.kind === 'EARLY_RETURN') ?? null;
  await Contract.updateOne({ _id: c._id }, { $set: { status: 'ENDED', live: false, endedAt: new Date(), lockHold: false } });
  await logUnitStatus(c.unitId, u.status, 'VACANT', 'CONTRACT_ENDED', c.code);
  await clawbackCommission(c.code, c.activatedAt);
  await contractEvent(c.code, 'ENDED', `Trả ngăn, hoàn cọc ${refund.toLocaleString('vi-VN')}đ${b.damageDeduction ? `, trừ ${b.damageDeduction.toLocaleString('vi-VN')}đ` : ''}`);
  return { body: { depositRefund: refund, depositDeducted: b.damageDeduction, unitStatus: 'VACANT', earlyReturn, earlyReturnPolicy: earlyReturn ? policy : null } };
})));

// ----- Grace workflow -----
r.get('/grace-steps', async (req, res) => {
  const f = typeof req.query.contractId === 'string' ? { contractId: req.query.contractId } : {};
  res.json(await listPage(GraceStep, f, { limit: req.query.limit, cursor: req.query.cursor }));
});
r.post('/grace-steps', async (req, res) => {
  const b = parse(z.object({ contractId: z.string().min(1), step: z.enum(['CONTACT_1', 'CONTACT_2', 'INVENTORY', 'FINAL_DECISION']), note: z.string().max(500).default('') }), req.body);
  const out = await withTx(async () => {
    const c = await getContract(b.contractId);
    requireLive(c);
    await contractEvent(c.code, 'GRACE_STEP', `Bước ân hạn: ${b.step}`);
    const [d] = await GraceStep.create([{ _id: uuid(), ...b }]);
    return d.toObject();
  });
  res.status(201).json(present(out));
});

crud(r, ContactLog, '/contact-logs', {
  filters: ['contractId', 'channel'],
  shape: { contractId: z.string().min(1), channel: z.enum(['CALL', 'ZALO', 'VISIT']), result: z.string().max(300).default(''), note: z.string().max(500).default('') },
  refs: { contractId: async (code) => !!(await Contract.exists({ code })) },
});

// ----- Inventories -----
const invBody = z.object({ contractId: z.string().min(1), witnessAStaffId: z.string().nullish(), witnessBStaffId: z.string().nullish(), itemsText: z.string().max(5000).default(''), final: z.boolean().default(false) });
const checkFinal = (row) => {
  if (row.final && (!row.witnessAStaffId || !row.witnessBStaffId || row.witnessAStaffId === row.witnessBStaffId)) {
    throw unprocessable('WITNESSES_REQUIRED', 'Chốt kiểm kê cần đủ 2 nhân viên chứng kiến khác nhau.');
  }
};
r.get('/inventories', async (req, res) => {
  const f = typeof req.query.contractId === 'string' ? { contractId: req.query.contractId } : {};
  res.json(await listPage(Inventory, f, { limit: req.query.limit, cursor: req.query.cursor }));
});
r.post('/inventories', async (req, res) => {
  const b = parse(invBody, req.body);
  checkFinal(b);
  await getContract(b.contractId);
  const [d] = await Inventory.create([{ _id: uuid(), ...b }]);
  res.status(201).json(present(d.toObject()));
});
r.get('/inventories/:id', async (req, res) => res.json(present(await need(Inventory, req.params.id))));
r.patch('/inventories/:id', async (req, res) => {
  const b = parse(invBody.partial().omit({ contractId: true }), req.body);
  res.json(present(await withTx(async () => {
    const cur = await lock(Inventory, { _id: req.params.id });
    if (!cur) throw notFound();
    if (cur.final) throw conflict('INVENTORY_FINAL', 'Biên bản kiểm kê đã chốt, không sửa được.');
    checkFinal({ ...cur, ...b });
    const set = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined));
    return Inventory.findOneAndUpdate({ _id: cur._id }, { $set: set }, { new: true }).lean();
  })));
});
r.delete('/inventories/:id', async (req, res) => {
  await withTx(async () => {
    const cur = await lock(Inventory, { _id: req.params.id });
    if (!cur) throw notFound();
    if (cur.final) throw conflict('INVENTORY_FINAL', 'Biên bản kiểm kê đã chốt, không xóa được.');
    await Inventory.deleteOne({ _id: cur._id });
  });
  res.status(204).end();
});

/** Lock-hold only records the state; the server never locks the unit, takes goods or liquidates. */
r.post('/contracts/:id/lock-hold', async (req, res) => {
  await withTx(async () => {
    const c = await getContract(req.params.id, true);
    requireLive(c);
    if (c.status !== 'GRACE') throw conflict('CONTRACT_NOT_GRACE', 'Chỉ khóa giữ hợp đồng đang ân hạn.');
    if (c.lockHold) throw conflict('ALREADY_PROCESSED', 'Đã ở trạng thái khóa giữ.');
    await Contract.updateOne({ _id: c._id }, { $set: { lockHold: true } });
    await logUnitStatus(c.unitId, 'GRACE', 'LOCKED_HOLD', 'LOCK_HOLD', c.code);
    await contractEvent(c.code, 'LOCK_HOLD', 'Ghi nhận khóa giữ');
  });
  res.json({ status: 'LOCKED_HOLD' });
});
r.post('/contracts/:id/unlock-hold', async (req, res) => {
  await withTx(async () => {
    const c = await getContract(req.params.id, true);
    requireLive(c);
    if (!c.lockHold) throw conflict('ALREADY_PROCESSED', 'Hợp đồng không ở trạng thái khóa giữ.');
    await Contract.updateOne({ _id: c._id }, { $set: { lockHold: false } });
    await logUnitStatus(c.unitId, 'LOCKED_HOLD', 'GRACE', 'UNLOCK_HOLD', c.code);
    await contractEvent(c.code, 'UNLOCK_HOLD', 'Gỡ khóa giữ');
  });
  res.json({ status: 'GRACE' });
});

// ----- Refunds (append only) -----
r.get('/refunds', async (req, res) => {
  const f = typeof req.query.contractId === 'string' ? { contractId: req.query.contractId } : {};
  res.json(await listPage(Refund, f, { limit: req.query.limit, cursor: req.query.cursor }));
});
r.post('/refunds', idempotent((req) => withTx(async () => {
  const b = parse(z.object({ contractId: z.string().nullish(), billId: z.string().nullish(), method: z.enum(['CASH', 'TRANSFER']), amount: z.number().int().positive(), depositPart: money.default(0), reason: z.string().trim().min(1).max(300) }), req.body);
  if (b.depositPart > b.amount) throw unprocessable('VALIDATION_FAILED', 'depositPart không được vượt amount.');
  if (!b.contractId && !b.billId) throw unprocessable('VALIDATION_FAILED', 'Cần contractId hoặc billId.');
  if (b.contractId) await getContract(b.contractId);
  if (b.billId && !(await Bill.exists({ _id: b.billId }))) throw notFound('Phiếu không tồn tại.');
  return { status: 201, body: present(await addRefund(b)) };
})));

// ----- Shareable receipt & day close -----
r.get('/contracts/:id/receipt', async (req, res) => {
  const c = await getContract(req.params.id);
  const site = await Site.findOne({}).lean();
  const tenant = await Tenant.findById(c.tenantId).lean();
  const unit = await Unit.findById(c.unitId).lean();
  const pays = await Payment.find({ contractId: c.code }).sort({ at: 1, _id: 1 }).lean();
  const vnd = (n) => `${n.toLocaleString('vi-VN')}đ`;
  const lines = [
    'PHIẾU THU TẠM TÍNH', '(Tài liệu nội bộ, không phải hóa đơn)', `${site?.name || 'LockerYard'}`, '',
    `Hợp đồng: ${c.code} · Ngăn ${unit?.code}`, `Người thuê: ${tenant?.name}`, `Hiệu lực: ${c.startDate} → ${c.endDate}`, `Giá kỳ: ${vnd(c.pricePerCycle)} · Cọc: ${vnd(c.deposit)}`, '',
    ...pays.map((p, i) => `${i + 1}. ${new Date(p.at).toISOString().slice(0, 10)} · ${p.method} · ${vnd(p.amount)}${p.depositPart ? ` (gồm cọc ${vnd(p.depositPart)})` : ''}`),
    '', `Tổng đã thu: ${vnd(pays.reduce((s, p) => s + p.amount, 0))}`,
  ];
  res.json({ text: lines.join('\n') });
});

r.get('/day-close', async (req, res) => {
  const tz = await siteTimezone();
  const date = typeof req.query.date === 'string' ? req.query.date : await siteToday();
  const range = { $gte: localToUtc(date, '00:00', tz), $lt: localToUtc(addDays(date, 1), '00:00', tz) };
  const pays = await Payment.aggregate([{ $match: { at: range } }, { $group: { _id: { method: '$method', category: '$category' }, n: { $sum: 1 }, gross: { $sum: '$amount' }, deposit: { $sum: '$depositPart' }, late: { $sum: '$lateFeePart' } } }])
    .then((rows) => rows.map((x) => ({ method: x._id.method, category: x._id.category, n: x.n, gross: x.gross, deposit: x.deposit, late: x.late })));
  const [rf] = await Refund.aggregate([{ $match: { at: range } }, { $group: { _id: null, amount: { $sum: '$amount' }, deposit: { $sum: '$depositPart' } } }]);
  const refunded = rf?.amount ?? 0;
  const depositRefunded = rf?.deposit ?? 0;
  const shifts = await Shift.find({ openedAt: range }).sort({ openedAt: 1, _id: 1 }).lean();
  const sum = (f) => pays.reduce((s, p) => s + f(p), 0);
  res.json({
    date, revenue: sum((p) => p.gross - p.deposit) - (refunded - depositRefunded), collectedTotal: sum((p) => p.gross), depositCollected: sum((p) => p.deposit),
    refunded, depositRefunded,
    byMethod: Object.fromEntries(['CASH', 'TRANSFER', 'FREE'].map((m) => [m, pays.filter((p) => p.method === m).reduce((s, p) => s + p.gross, 0)])),
    byCategory: {
      RENT: pays.filter((p) => p.category === 'RENT').reduce((s, p) => s + p.gross - p.deposit - p.late, 0),
      SERVICE: pays.filter((p) => p.category === 'SERVICE').reduce((s, p) => s + p.gross, 0),
      RETAIL: pays.filter((p) => p.category === 'RETAIL').reduce((s, p) => s + p.gross, 0),
      LATE_FEE: sum((p) => p.late),
    },
    shifts: shifts.map((s) => ({ id: s._id, openedBy: s.openedBy, openCash: s.openCash, expectedCash: s.expectedCash, countedCash: s.countedCash, difference: s.difference, result: s.result })),
  });
});

module.exports = r;
