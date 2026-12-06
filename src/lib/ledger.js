const { Shift, Payment, Refund, Bill } = require('../models');
const { conflict, unprocessable } = require('./errors');
const { uuid } = require('./util');

const openShiftOf = () => Shift.findOne({ open: true }).lean();

/** Cash must belong to the open shift (cash drawer reconciliation). Not cash: null. */
async function shiftFor(method) {
  if (method !== 'CASH') return null;
  const s = await openShiftOf();
  if (!s) throw conflict('SHIFT_NOT_OPEN', 'Cần mở ca trước khi thu/chi tiền mặt.');
  return s._id;
}

/** Amount handed over vs due: collect in full, no under/over payment, no debt. */
function checkAmount(method, given, due, freeReason) {
  if (method === 'FREE') {
    if (!freeReason) throw unprocessable('FREE_REASON_REQUIRED', 'Miễn thu cần ghi lý do.');
    return;
  }
  if (given < due) throw conflict('PAYMENT_INCOMPLETE', 'Chưa thu đủ.', { due, paid: given });
  if (given > due) throw unprocessable('OVERPAYMENT', 'Số tiền thu vượt quá số cần thu.', { due });
}

async function addPayment(p) {
  const shiftId = await shiftFor(p.method);
  const free = p.method === 'FREE';
  const [row] = await Payment.create([{
    _id: uuid(), billId: p.billId, contractId: p.contractId ?? null, method: p.method, amount: free ? 0 : p.amount,
    depositPart: free ? 0 : p.depositPart ?? 0, lateFeePart: free ? 0 : p.latePart ?? 0, category: p.category ?? 'RENT',
    shiftId, freeReason: free ? p.freeReason ?? null : null, at: new Date(),
  }]);
  await Bill.updateOne({ _id: p.billId }, { $set: { status: free ? 'FREE' : 'PAID', paidAt: new Date() } });
  return row.toObject();
}

async function addRefund(r) {
  const shiftId = await shiftFor(r.method);
  const [row] = await Refund.create([{
    _id: uuid(), contractId: r.contractId ?? null, billId: r.billId ?? null, method: r.method, amount: r.amount,
    depositPart: r.depositPart ?? 0, shiftId, reason: r.reason ?? '', at: new Date(),
  }]);
  return row.toObject();
}

async function newBill(b) {
  const discount = b.discount ?? 0;
  const lateFee = b.lateFee ?? 0;
  const total = b.subtotal - discount + lateFee + (b.depositPart ?? 0);
  const _id = uuid();
  await Bill.create([{
    _id, contractId: b.contractId ?? null, kind: b.kind, status: 'OPEN', subtotal: b.subtotal, discount, lateFee, total,
    depositPart: b.depositPart ?? 0, note: b.note ?? '', items: b.items ?? null, policySnapshot: b.policies ?? [], bankSnapshot: b.bank ?? null,
  }]);
  return { id: _id, total };
}

module.exports = { openShiftOf, shiftFor, checkAmount, addPayment, addRefund, newBill };
