const { Contract, ContractPeriod, Unit, Tenant, Staff, Bill, Hold } = require('../models');
const { z, dateStr, cycleEnum, money } = require('../lib/validate');
const { conflict, notFound } = require('../lib/errors');
const { contractEvent, nextSeq, siteToday } = require('../lib/shared');
const { periodEnd, daysBetween } = require('../lib/dates');
const { uuid } = require('../lib/util');
const { takeSnapshots } = require('../lib/snapshots');
const { loadPromo, promoDiscount } = require('../lib/promo');
const { byId } = require('../lib/data');
const { lock } = require('../lib/tx');

/** Prepaid rent not used yet: periods that have not started + the rest of the current period. */
function prepaidRemaining(periods, today) {
  let sum = 0;
  for (const p of periods) {
    if (p.fromDate > today) sum += p.amount;
    else if (p.toDate > today) {
      const len = daysBetween(p.toDate, p.fromDate) + 1;
      sum += Math.round((p.amount * daysBetween(p.toDate, today)) / len);
    }
  }
  return sum;
}

/** Contracts → list shape (unit, tenant, days left, prepaid). Public id of a contract is its code (HD1001). */
async function views(rows, today) {
  const codes = rows.map((r) => r.code);
  const periods = codes.length ? await ContractPeriod.find({ contractId: { $in: codes } }).lean() : [];
  const units = await byId(Unit, rows.map((r) => r.unitId));
  const tenants = await byId(Tenant, rows.map((r) => r.tenantId));
  return rows.map((c) => {
    const u = units.get(c.unitId);
    const t = tenants.get(c.tenantId);
    const liveish = ['ACTIVE', 'GRACE'].includes(c.status);
    return {
      id: c.code, status: c.status,
      unit: { id: c.unitId, code: u?.code, status: u?.status },
      tenant: { id: c.tenantId, name: t?.name, kind: t?.kind, phone: t?.phone },
      cycle: c.cycle, pricePerCycle: c.pricePerCycle, deposit: c.deposit, startDate: c.startDate, endDate: c.endDate,
      daysLeft: liveish ? daysBetween(c.endDate, today) : null,
      prepaidRemaining: liveish ? prepaidRemaining(periods.filter((p) => p.contractId === c.code), today) : 0,
    };
  });
}

const createBody = z.object({
  tenantId: z.string().min(1), unitId: z.string().min(1), cycle: cycleEnum, startDate: dateStr,
  pricePerCycle: z.number().int().positive(), deposit: money,
  promotionCode: z.string().nullish(), staffId: z.string().nullish(),
  goodsDeclaration: z.object({ text: z.string().max(1000).default(''), agreedProhibited: z.literal(true, { errorMap: () => ({ message: 'Cần đồng ý danh mục hàng cấm' }) }) }),
  termsAccepted: z.literal(true, { errorMap: () => ({ message: 'Cần chấp nhận điều khoản' }) }),
});

/** Contract by public id (code), 404 when it is not this account's. `forUpdate` write-touches it (replaces SELECT FOR UPDATE). */
async function getContract(code, forUpdate = false) {
  const c = forUpdate ? await lock(Contract, { code }) : await Contract.findOne({ code }).lean();
  if (!c) throw notFound();
  return c;
}

/**
 * Draft contract + first-period bill. Shared by POST /contracts and hold → contract.
 * `heldBy`: id of the hold on the unit (a HELD unit may only be used by that hold).
 */
async function createDraft(b, heldBy) {
  const today = await siteToday();
  const tenant = await Tenant.findById(b.tenantId).lean();
  if (!tenant) throw notFound('Người thuê không tồn tại.');
  if (tenant.anonymizedAt) throw conflict('TENANT_ANONYMIZED', 'Người thuê đã được ẩn danh.');
  const unit = await Unit.findById(b.unitId).lean();
  if (!unit) throw notFound('Ngăn không tồn tại.');
  if (!(unit.status === 'VACANT' || (heldBy && unit.status === 'HELD'))) throw conflict('UNIT_NOT_VACANT', 'Ngăn không còn trống.', { unitId: unit._id });
  if (b.staffId && !(await Staff.exists({ _id: b.staffId }))) throw notFound('Nhân viên không tồn tại.');
  let discount = 0;
  const promo = b.promotionCode ? await loadPromo(b.promotionCode, today) : null;
  if (promo) discount = promoDiscount(promo, 1, b.pricePerCycle);

  const snaps = await takeSnapshots();
  const seq = await nextSeq('contract', 1001);
  const code = `HD${seq}`;
  const endDate = periodEnd(b.startDate, b.cycle, 1);
  await Contract.create([{
    _id: uuid(), code, seq, tenantId: b.tenantId, unitId: b.unitId, status: 'DRAFT', live: false, cycle: b.cycle, pricePerCycle: b.pricePerCycle,
    deposit: b.deposit, startDate: b.startDate, endDate, goodsDeclaration: b.goodsDeclaration, termsAccepted: true,
    policySnapshot: snaps.policies, bankSnapshot: snaps.bank, promotionCode: promo?.code ?? null, staffId: b.staffId ?? null,
    freeReason: null, activatedAt: null, endedAt: null, lockHold: false,
  }]);
  const total = b.pricePerCycle - discount + b.deposit;
  const billId = uuid();
  await Bill.create([{
    _id: billId, contractId: code, kind: 'FIRST_PAYMENT', status: 'OPEN', subtotal: b.pricePerCycle, discount, lateFee: 0, total,
    depositPart: b.deposit, note: `Kỳ đầu + cọc ${code}`, policySnapshot: snaps.policies, bankSnapshot: snaps.bank,
  }]);
  await contractEvent(code, 'CREATED', 'Tạo hợp đồng nháp');
  return { id: code, status: 'DRAFT', firstPaymentDue: total, discount, bill: { id: billId, total } };
}

module.exports = { prepaidRemaining, views, createBody, getContract, createDraft };
