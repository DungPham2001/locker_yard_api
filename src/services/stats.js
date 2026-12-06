/** Numbers shared by the dashboard and the reports: revenue by day, unit counts, liabilities. */
const { Payment, Refund, Unit, UnitSize, ContractPeriod, Contract, DepositEntry } = require('../models');
const { z, dateStr } = require('../lib/validate');
const { unprocessable } = require('../lib/errors');
const { addDays, addMonths, daysBetween } = require('../lib/dates');
const { localToUtc, toLocal } = require('../lib/time');
const { prepaidRemaining } = require('./contracts');

const PERIODS = ['today', '7d', '14d', '1m', '3m', '6m', '1y', 'all', 'custom'];
const OCC = ['RENTED', 'GRACE', 'LOCKED_HOLD'];
const NONRENT = ['MAINTENANCE', 'RETIRED'];

/** Local-day range [from, to] as a UTC interval, for `at` fields. */
const bounds = (from, to, tz) => ({ $gte: localToUtc(from, '00:00', tz), $lt: localToUtc(addDays(to, 1), '00:00', tz) });
const dayKey = (tz) => ({ $dateToString: { format: '%Y-%m-%d', date: '$at', timezone: tz } });

async function rangeOf(today, tz, qs) {
  const period = z.enum(PERIODS).default('1m').parse(qs.range ?? qs.period ?? '1m');
  let from = today;
  let to = today;
  switch (period) {
    case 'today': break;
    case '7d': from = addDays(today, -6); break;
    case '14d': from = addDays(today, -13); break;
    case '1m': from = addDays(addMonths(today, -1), 1); break;
    case '3m': from = addDays(addMonths(today, -3), 1); break;
    case '6m': from = addDays(addMonths(today, -6), 1); break;
    case '1y': from = addDays(addMonths(today, -12), 1); break;
    case 'all': {
      const [m] = await Payment.aggregate([{ $group: { _id: null, at: { $min: '$at' } } }]);
      from = m?.at ? toLocal(m.at, tz).date : today;
      break;
    }
    case 'custom': {
      const f = dateStr.safeParse(qs.from);
      const t = dateStr.safeParse(qs.to);
      if (!f.success || !t.success) throw unprocessable('VALIDATION_FAILED', 'range=custom cần from và to dạng YYYY-MM-DD.');
      from = f.data; to = t.data;
      if (to < from) throw unprocessable('VALIDATION_FAILED', 'to phải sau from.');
      if (daysBetween(to, from) > 366 * 5) throw unprocessable('VALIDATION_FAILED', 'Khoảng tối đa 5 năm.');
      break;
    }
    default: break;
  }
  const days = daysBetween(to, from) + 1;
  return period === 'all' ? { from, to, prevFrom: null, prevTo: null, days } : { from, to, prevFrom: addDays(from, -days), prevTo: addDays(from, -1), days };
}

/** Revenue = money really collected (payments minus refunds) by collection day, deposits excluded. */
async function revenueByDay(tz, from, to) {
  const match = { $match: { at: bounds(from, to, tz) } };
  const [pays, refs] = await Promise.all([
    Payment.aggregate([match, { $group: { _id: dayKey(tz), v: { $sum: { $subtract: ['$amount', '$depositPart'] } } } }]),
    Refund.aggregate([match, { $group: { _id: dayKey(tz), v: { $sum: { $subtract: ['$amount', '$depositPart'] } } } }]),
  ]);
  const m = new Map();
  for (const p of pays) m.set(p._id, (m.get(p._id) ?? 0) + p.v);
  for (const p of refs) m.set(p._id, (m.get(p._id) ?? 0) - p.v);
  return m;
}
const total = (m) => [...m.values()].reduce((s, v) => s + v, 0);

const autoGran = (days) => (days <= 31 ? 'day' : days <= 183 ? 'week' : 'month');
function buildSeries(byDay, from, to, gran) {
  const buckets = new Map();
  for (let d = from; d <= to; d = addDays(d, 1)) {
    let key = d;
    if (gran === 'week') { const dow = new Date(`${d}T00:00:00Z`).getUTCDay(); key = addDays(d, -((dow + 6) % 7)); }
    if (gran === 'month') key = `${d.slice(0, 8)}01`;
    if (key < from) key = from;
    buckets.set(key, (buckets.get(key) ?? 0) + (byDay.get(d) ?? 0));
  }
  return [...buckets].map(([date, value]) => ({ label: gran === 'month' ? `${date.slice(5, 7)}/${date.slice(0, 4)}` : `${date.slice(8, 10)}/${date.slice(5, 7)}`, date, value }));
}
const deltaPct = (cur, prev) => (prev ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);

async function mixOf(tz, from, to) {
  const range = { at: bounds(from, to, tz) };
  const rows = await Payment.aggregate([{ $match: range }, { $group: { _id: { category: '$category', method: '$method' }, net: { $sum: { $subtract: ['$amount', '$depositPart'] } }, late: { $sum: '$lateFeePart' } } }]);
  const [rf] = await Refund.aggregate([{ $match: range }, { $group: { _id: null, s: { $sum: { $subtract: ['$amount', '$depositPart'] } } } }]);
  const sumBy = (f, k = 'net') => rows.filter(f).reduce((s, x) => s + x[k], 0);
  const gross = sumBy(() => true);
  const rent = sumBy((x) => x._id.category === 'RENT') - sumBy((x) => x._id.category === 'RENT', 'late');
  const share = (v) => (gross ? Math.round((v / gross) * 100) / 100 : 0);
  return {
    RENT: rent - (rf?.s ?? 0), SERVICE: sumBy((x) => x._id.category === 'SERVICE'), RETAIL: sumBy((x) => x._id.category === 'RETAIL'), LATE_FEE: sumBy(() => true, 'late'), // rent refunds reduce rent
    byMethod: { TRANSFER: share(sumBy((x) => x._id.method === 'TRANSFER')), CASH: share(sumBy((x) => x._id.method === 'CASH')), FREE: 0 },
  };
}

/** Per (status, zone, size): count, area, average vacant days. */
async function unitStats() {
  const [us, sizes] = await Promise.all([Unit.find({}).lean(), UnitSize.find({}).lean()]);
  const sz = new Map(sizes.map((s) => [s._id, s]));
  const groups = new Map();
  const now = Date.now();
  for (const u of us) {
    const k = `${u.status}|${u.zoneId}|${u.sizeId}`;
    const g = groups.get(k) || { status: u.status, zoneId: u.zoneId, sizeId: u.sizeId, n: 0, area: 0, vacantSum: 0 };
    const s = sz.get(u.sizeId);
    g.n += 1;
    g.area += (s ? s.lengthCm * s.widthCm : 0) * (u.mergedCount || 1);
    if (u.status === 'VACANT') g.vacantSum += Math.floor((now - new Date(u.statusSince).getTime()) / 86400000);
    groups.set(k, g);
  }
  return [...groups.values()].map((g) => ({ ...g, vacantDays: g.status === 'VACANT' && g.n ? g.vacantSum / g.n : null }));
}

async function liabilities(today) {
  const dep = await DepositEntry.find({}).lean();
  const depositHeld = dep.reduce((s, e) => s + (e.kind === 'IN' ? e.amount : -e.amount), 0);
  const live = await Contract.find({ status: { $in: ['ACTIVE', 'GRACE'] } }, { code: 1 }).lean();
  const periods = live.length ? await ContractPeriod.find({ contractId: { $in: live.map((c) => c.code) } }).lean() : [];
  return { depositHeld, prepaidUnused: prepaidRemaining(periods, today) };
}

module.exports = { PERIODS, OCC, NONRENT, bounds, rangeOf, revenueByDay, total, autoGran, buildSeries, deltaPct, mixOf, unitStats, liabilities };
