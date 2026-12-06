const { Router } = require('../lib/router');
const {
  Contract, ContractPeriod, ContractEvent, Unit, UnitSize, Zone, Tenant, Waitlist, AccessLog, Shift, Payment, Incident, Expense, SalesTarget,
  DepositEntry, Export,
} = require('../models');
const config = require('../config');
const { crud } = require('../lib/crud');
const { parse, z, dateStr } = require('../lib/validate');
const { notFound } = require('../lib/errors');
const { addDays, addMonths, daysBetween } = require('../lib/dates');
const { toLocal } = require('../lib/time');
const { siteToday, siteTimezone } = require('../lib/shared');
const { buildPdf, toCsv } = require('../lib/pdf');
const { need, byId } = require('../lib/data');
const { uuid } = require('../lib/util');
const { computeAlerts } = require('./alerts');
const { shiftTotals } = require('./billing');
const S = require('../services/stats');

const { PERIODS, OCC, NONRENT, bounds, rangeOf, revenueByDay, total, autoGran, buildSeries, deltaPct, mixOf, unitStats, liabilities } = S;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const dashCache = new Map();

async function dashboard(qs, accountKey) {
  const tz = await siteTimezone();
  const today = await siteToday();
  const range = await rangeOf(today, tz, qs);
  const monthStart = `${today.slice(0, 8)}01`;
  const [byDay, prevByDay, monthByDay] = await Promise.all([
    revenueByDay(tz, range.from, range.to),
    range.prevFrom ? revenueByDay(tz, range.prevFrom, range.prevTo) : Promise.resolve(null),
    revenueByDay(tz, monthStart, today),
  ]);
  const revTotal = total(byDay);
  const prevTotal = prevByDay ? total(prevByDay) : null;

  const us = await unitStats();
  const sum = (f, k) => us.filter(f).reduce((s, r) => s + Number(r[k]), 0);
  const rentable = sum((r) => !NONRENT.includes(r.status), 'n');
  const occupied = sum((r) => OCC.includes(r.status), 'n');
  const rentableArea = sum((r) => !NONRENT.includes(r.status), 'area');
  const rentedArea = sum((r) => OCC.includes(r.status), 'area');
  const statusCounts = Object.fromEntries(['VACANT', 'RENTED', 'HELD', 'GRACE', 'LOCKED_HOLD', 'MAINTENANCE', 'RETIRED'].map((s) => [s, sum((r) => r.status === s, 'n')]));

  const [zones, sizes, liveRaw, allContracts] = await Promise.all([
    Zone.find({}).sort({ sort: 1, code: 1 }).lean(), UnitSize.find({}).lean(), Contract.find({ status: { $in: ['ACTIVE', 'GRACE'] } }).lean(), Contract.find({}, { status: 1, tenantId: 1, activatedAt: 1, code: 1 }).lean(),
  ]);
  sizes.sort((a, b) => a.lengthCm * a.widthCm - b.lengthCm * b.widthCm);
  const units = await byId(Unit, liveRaw.map((c) => c.unitId));
  const sizeById = new Map(sizes.map((s) => [s._id, s]));
  const tenants = await byId(Tenant, liveRaw.map((c) => c.tenantId));
  const live = liveRaw.map((c) => {
    const u = units.get(c.unitId);
    const s = sizeById.get(u?.sizeId);
    return { ...c, unitCode: u?.code, mergedCount: u?.mergedCount || 1, tenantName: tenants.get(c.tenantId)?.name, listPriceMonth: s?.listPriceMonth ?? 0, area: (s ? s.lengthCm * s.widthCm : 0) * (u?.mergedCount || 1) };
  });
  const active = live.filter((c) => c.status === 'ACTIVE');
  const left = (c) => daysBetween(c.endDate, today);
  const monthly = (c) => c.pricePerCycle * (c.cycle === 'MONTH' ? 1 : c.cycle === 'QUARTER' ? 1 / 3 : 52 / 12);
  const liveArea = live.reduce((s, c) => s + Number(c.area), 0) / 10000;
  const actualM2 = liveArea ? Math.round(live.reduce((s, c) => s + monthly(c), 0) / liveArea) : 0;
  const listM2 = liveArea ? Math.round(live.reduce((s, c) => s + c.listPriceMonth * c.mergedCount, 0) / liveArea) : 0;
  const nextRenew = [...active.filter((c) => left(c) <= 30), ...live.filter((c) => c.status === 'GRACE')];

  const cnt = (s) => allContracts.filter((c) => c.status === s).length;
  const per = await ContractPeriod.aggregate([{ $group: { _id: '$contractId', from: { $min: '$fromDate' }, to: { $max: '$toDate' }, paid: { $sum: '$amount' } } }]);
  const avgMonths = per.length ? per.reduce((s, p) => s + (daysBetween(p.to, p.from) + 1) / 30.4375, 0) / per.length : 0;
  const avgPaid = per.length ? per.reduce((s, p) => s + p.paid, 0) / per.length : 0;

  const inRange = (d) => d && toLocal(d, tz).date >= range.from && toLocal(d, tz).date <= range.to;
  const newTenants = (await Tenant.find({}, { createdAt: 1 }).lean()).filter((t) => inRange(t.createdAt)).length;
  const returned = new Set(allContracts.filter((c) => inRange(c.activatedAt) && allContracts.some((o) => o.tenantId === c.tenantId && o.status === 'ENDED' && o.code !== c.code)).map((c) => c.tenantId)).size;
  const waiting = await Waitlist.countDocuments({ status: 'WAITING' });
  const liab = await liabilities(today);

  const [acc, evs, shift] = await Promise.all([
    AccessLog.find({}).sort({ inAt: -1 }).limit(10).lean(), ContractEvent.find({}).sort({ at: -1 }).limit(10).lean(), Shift.findOne({ open: true }).lean(),
  ]);
  const au = await byId(Unit, acc.map((a) => a.unitId));
  const acts = [
    ...acc.map((a) => ({ kind: 'ACCESS_IN', at: a.inAt, unitCode: au.get(a.unitId)?.code, who: a.personName })),
    ...evs.map((e) => ({ kind: 'CONTRACT_EVENT', at: e.at, contractId: e.contractId, text: e.text })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 10);
  const sh = shift ? await shiftTotals(shift) : null;
  const alerts = await computeAlerts();

  return {
    serverTime: new Date().toISOString(),
    today: { revenue: byDay.get(today) ?? (await revenueByDay(tz, today, today)).get(today) ?? 0 },
    quickStats: {
      occupancyPct: pct(occupied, rentable), occupiedUnits: occupied, rentableUnits: rentable, revenueThisMonth: total(monthByDay),
      vacantUnits: statusCounts.VACANT, expiringIn14Days: active.filter((c) => left(c) >= 0 && left(c) <= 14).length, graceContracts: live.length - active.length, depositHeld: liab.depositHeld,
    },
    revenue: { total: revTotal, previousTotal: prevTotal, deltaPct: deltaPct(revTotal, prevTotal), series: buildSeries(byDay, range.from, range.to, autoGran(range.days)) },
    yard: { byUnitPct: pct(occupied, rentable), byAreaPct: pct(rentedArea, rentableArea), rentedM2: Math.round(rentedArea / 1000) / 10, totalM2: Math.round(rentableArea / 1000) / 10, statusCounts },
    occupancyByZone: zones.map((z0) => ({
      zone: z0.code, name: z0.name,
      occupied: us.filter((r) => r.zoneId === z0._id && OCC.includes(r.status)).reduce((s, r) => s + r.n, 0),
      rentable: us.filter((r) => r.zoneId === z0._id && !NONRENT.includes(r.status)).reduce((s, r) => s + r.n, 0),
    })),
    vacancyBySize: sizes.map((s) => {
      const v = us.filter((r) => r.sizeId === s._id && r.status === 'VACANT');
      const vn = v.reduce((a, r) => a + r.n, 0);
      return { sizeId: s._id, name: s.name, areaCm2: s.lengthCm * s.widthCm, vacant: vn, total: us.filter((r) => r.sizeId === s._id && r.status !== 'RETIRED').reduce((a, r) => a + r.n, 0), avgVacantDays: vn ? Math.round(v.reduce((a, r) => a + r.vacantSum, 0) / vn) : 0 };
    }),
    contractsByStatus: { ACTIVE: cnt('ACTIVE'), GRACE: cnt('GRACE'), DRAFT: cnt('DRAFT'), ENDED: cnt('ENDED') },
    contractStats: { avgLeaseMonths: Math.round(avgMonths * 10) / 10, avgPricePerContract: Math.round(avgPaid) },
    expiring: {
      in7Days: active.filter((c) => left(c) >= 0 && left(c) <= 7).length, in30Days: active.filter((c) => left(c) >= 0 && left(c) <= 30).length, grace: live.length - active.length,
      nextPeriodRevenueIfAllRenew: nextRenew.reduce((s, c) => s + c.pricePerCycle, 0),
      next: [...live].sort((a, b) => left(a) - left(b)).slice(0, 5).map((c) => ({ contractId: c.code, unitCode: c.unitCode, tenantName: c.tenantName, daysLeft: left(c) })),
    },
    valuePerM2: {
      actualPerM2Month: actualM2, listPerM2Month: listM2, perUnitMonth: live.length ? Math.round(live.reduce((s, c) => s + monthly(c), 0) / live.length) : 0,
      diffPct: listM2 ? Math.round(((actualM2 - listM2) / listM2) * 1000) / 10 : 0,
    },
    tenants: { new: newTenants, returned, waiting },
    liabilities: liab,
    recentActivity: acts,
    openShift: shift ? { id: shift._id, openedAt: shift.openedAt, openedBy: shift.openedBy, openCash: shift.openCash, cashCollected: sh.cashCollected, expectedInDrawer: sh.expectedInDrawer } : null,
    unseenAlerts: alerts.unseen,
    _key: accountKey,
  };
}

// ===================== Tabular reports (json / csv / pdf) =====================
const col = (key, label) => ({ key, label });
const iso10 = (d) => new Date(d).toISOString().slice(0, 10);

const REPORTS = {
  occupancy: async () => {
    const us = await unitStats();
    const zones = await Zone.find({}).sort({ sort: 1, code: 1 }).lean();
    const sizes = (await UnitSize.find({}).lean()).sort((a, b) => a.listPriceMonth - b.listPriceMonth);
    const row = (type, name, f) => {
      const occ = us.filter((r) => f(r) && OCC.includes(r.status)).reduce((s, r) => s + r.n, 0);
      const rent = us.filter((r) => f(r) && !NONRENT.includes(r.status)).reduce((s, r) => s + r.n, 0);
      return { type, name, occupied: occ, rentable: rent, pct: rent ? Math.round((occ / rent) * 100) : 0 };
    };
    return {
      title: 'Bao cao lap day', columns: [col('type', 'Nhóm'), col('name', 'Tên'), col('occupied', 'Đã thuê'), col('rentable', 'Cho thuê được'), col('pct', 'Tỷ lệ %')],
      rows: [...zones.map((z0) => row('Khu', `${z0.code} · ${z0.name}`, (r) => r.zoneId === z0._id)), ...sizes.map((s) => row('Cỡ', s.name, (r) => r.sizeId === s._id))],
    };
  },
  churn: async ({ tz, range }) => {
    const b = bounds(range.from, range.to, tz);
    const [ended, renewed, started] = await Promise.all([
      Contract.countDocuments({ status: 'ENDED', endedAt: b }), ContractEvent.countDocuments({ kind: 'RENEWED', at: b }), Contract.countDocuments({ activatedAt: b }),
    ]);
    const rate = renewed + ended ? Math.round((renewed / (renewed + ended)) * 100) : 0;
    return {
      title: 'Bao cao giu chan va gia han', columns: [col('metric', 'Chỉ số'), col('value', 'Giá trị')],
      rows: [{ metric: 'Hợp đồng mới', value: started }, { metric: 'Lượt gia hạn', value: renewed }, { metric: 'Hợp đồng đã kết thúc', value: ended }, { metric: 'Tỷ lệ gia hạn %', value: rate }],
    };
  },
  pricing: async () => {
    const sizes = (await UnitSize.find({}).lean()).sort((a, b) => a.listPriceMonth - b.listPriceMonth);
    const units = await Unit.find({}).lean();
    const live = await Contract.find({ live: true }).lean();
    const rows = sizes.map((s) => {
      const vals = live.map((c) => ({ c, u: units.find((x) => x._id === c.unitId) })).filter((x) => x.u?.sizeId === s._id)
        .map(({ c, u }) => (c.pricePerCycle * (c.cycle === 'MONTH' ? 1 : c.cycle === 'QUARTER' ? 1 / 3 : 52 / 12)) / (u.mergedCount || 1));
      const actual = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      return { size: s.name, list: s.listPriceMonth, actual: actual == null ? null : Math.round(actual), diffPct: actual == null ? null : Math.round(((actual - s.listPriceMonth) / s.listPriceMonth) * 1000) / 10 };
    });
    return { title: 'Bao cao gia', columns: [col('size', 'Cỡ'), col('list', 'Giá niêm yết/tháng'), col('actual', 'Giá TB thực tế/tháng'), col('diffPct', 'Chênh %')], rows };
  },
  expiry: async ({ today }) => {
    const cs = await Contract.find({ $or: [{ status: 'GRACE' }, { status: 'ACTIVE', endDate: { $lte: addDays(today, 30) } }] }).sort({ endDate: 1 }).lean();
    const u = await byId(Unit, cs.map((c) => c.unitId));
    const t = await byId(Tenant, cs.map((c) => c.tenantId));
    return {
      title: 'Bao cao het ky va an han', columns: [col('contract', 'Hợp đồng'), col('unit', 'Ngăn'), col('tenant', 'Người thuê'), col('status', 'Trạng thái'), col('endDate', 'Hết hạn'), col('daysLeft', 'Ngày còn lại')],
      rows: cs.map((c) => ({ contract: c.code, unit: u.get(c.unitId)?.code, tenant: t.get(c.tenantId)?.name, status: c.status, endDate: c.endDate, daysLeft: daysBetween(c.endDate, today) })),
    };
  },
  deposits: async () => {
    const agg = await DepositEntry.aggregate([{ $group: { _id: '$contractId', held: { $sum: { $cond: [{ $eq: ['$kind', 'IN'] }, '$amount', { $multiply: ['$amount', -1] }] } } } }]);
    const held = new Map(agg.filter((a) => a.held !== 0).map((a) => [a._id, a.held]));
    const cs = (await Contract.find({ code: { $in: [...held.keys()] } }).lean()).sort((a, b) => a.seq - b.seq);
    const u = await byId(Unit, cs.map((c) => c.unitId));
    return { title: 'Bao cao tien coc', columns: [col('contract', 'Hợp đồng'), col('unit', 'Ngăn'), col('status', 'Trạng thái'), col('held', 'Cọc đang giữ')], rows: cs.map((c) => ({ contract: c.code, unit: u.get(c.unitId)?.code, status: c.status, held: held.get(c.code) })) };
  },
  prepaid: async ({ today }) => {
    const { prepaidRemaining } = require('../services/contracts');
    const cs = (await Contract.find({ status: { $in: ['ACTIVE', 'GRACE'] } }).lean()).sort((a, b) => a.seq - b.seq);
    const ps = await ContractPeriod.find({ contractId: { $in: cs.map((c) => c.code) } }).lean();
    const u = await byId(Unit, cs.map((c) => c.unitId));
    const rows = cs.map((c) => ({ contract: c.code, unit: u.get(c.unitId)?.code, prepaid: prepaidRemaining(ps.filter((p) => p.contractId === c.code), today) })).filter((x) => x.prepaid > 0);
    return { title: 'Bao cao tien thue tra truoc', columns: [col('contract', 'Hợp đồng'), col('unit', 'Ngăn'), col('prepaid', 'Trả trước chưa dùng')], rows };
  },
  incidents: async ({ tz, range }) => {
    const rows = await Incident.find({ createdAt: bounds(range.from, range.to, tz) }).sort({ createdAt: -1, _id: -1 }).lean();
    const u = await byId(Unit, rows.map((r) => r.unitId));
    return {
      title: 'Bao cao su co', columns: [col('at', 'Ngày'), col('kind', 'Loại'), col('unit', 'Ngăn'), col('status', 'Trạng thái'), col('description', 'Mô tả')],
      rows: rows.map((r) => ({ at: iso10(r.createdAt), kind: r.kind, unit: u.get(r.unitId)?.code, status: r.status, description: r.description })),
    };
  },
  recon: async ({ tz, range }) => {
    const rows = await Shift.find({ openedAt: bounds(range.from, range.to, tz) }).sort({ openedAt: 1, _id: 1 }).lean();
    return {
      title: 'Doi soat ca', columns: [col('date', 'Ngày'), col('openedBy', 'Người mở'), col('openCash', 'Đầu ca'), col('expected', 'Kỳ vọng'), col('counted', 'Đếm được'), col('difference', 'Chênh'), col('result', 'Kết quả')],
      rows: rows.map((r) => ({ date: iso10(r.openedAt), openedBy: r.openedBy, openCash: r.openCash, expected: r.expectedCash ?? null, counted: r.countedCash ?? null, difference: r.difference ?? null, result: r.result ?? 'OPEN' })),
    };
  },
  contracts: async () => {
    const cs = (await Contract.find({}).lean()).sort((a, b) => a.seq - b.seq);
    const u = await byId(Unit, cs.map((c) => c.unitId));
    const t = await byId(Tenant, cs.map((c) => c.tenantId));
    return {
      title: 'Danh sach hop dong', columns: [col('id', 'Mã'), col('status', 'Trạng thái'), col('unit', 'Ngăn'), col('tenant', 'Người thuê'), col('cycle', 'Kỳ'), col('price', 'Giá kỳ'), col('deposit', 'Cọc'), col('start', 'Bắt đầu'), col('end', 'Hết hạn')],
      rows: cs.map((c) => ({ id: c.code, status: c.status, unit: u.get(c.unitId)?.code, tenant: t.get(c.tenantId)?.name, cycle: c.cycle, price: c.pricePerCycle, deposit: c.deposit, start: c.startDate, end: c.endDate })),
    };
  },
  payments: async ({ tz, range }) => {
    const rows = await Payment.find({ at: bounds(range.from, range.to, tz) }).sort({ at: 1, _id: 1 }).lean();
    return {
      title: 'Danh sach thanh toan', columns: [col('date', 'Ngày'), col('contract', 'Hợp đồng'), col('category', 'Loại'), col('method', 'Hình thức'), col('amount', 'Số tiền'), col('deposit', 'Trong đó cọc')],
      rows: rows.map((r) => ({ date: toLocal(r.at, tz).date, contract: r.contractId, category: r.category, method: r.method, amount: r.amount, deposit: r.depositPart })),
    };
  },
  revenue: async ({ tz, range }) => {
    const byDay = await revenueByDay(tz, range.from, range.to);
    return {
      title: `Bao cao doanh thu ${range.from} - ${range.to}`, columns: [col('date', 'Ngày'), col('value', 'Doanh thu')],
      rows: [...buildSeries(byDay, range.from, range.to, 'day').map((s) => ({ date: s.date, value: s.value })), { date: 'TỔNG', value: total(byDay) }],
    };
  },
};

function renderReport(res, rep, format, filename) {
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);
    return res.send(toCsv(rep.columns, rep.rows));
  }
  if (format === 'pdf') {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
    return res.send(buildPdf(rep.title, rep.columns.map((c) => c.label), rep.rows.map((r) => rep.columns.map((c) => r[c.key]))));
  }
  return res.json(rep);
}
const formatOf = (req) => z.enum(['json', 'csv', 'pdf']).default('json').parse(req.query.format);

async function ctxOf(qs) {
  const tz = await siteTimezone();
  const today = await siteToday();
  return { tz, today, range: await rangeOf(today, tz, qs) };
}

const r = Router();
const acctKey = (req) => req.auth.accountId;

r.get('/dashboard', async (req, res) => {
  const ttl = config.dashboardCacheSec * 1000; // short cache per account and range
  const key = `${acctKey(req)}:${JSON.stringify(req.query)}`;
  const hit = dashCache.get(key);
  if (ttl > 0 && hit && Date.now() - hit.at < ttl) return res.json(hit.body);
  const { _key, ...body } = await dashboard(req.query, key);
  if (ttl > 0) { if (dashCache.size > 500) dashCache.clear(); dashCache.set(key, { at: Date.now(), body }); }
  return res.json(body);
});
r.get('/dashboard/revenue-series', async (req, res) => {
  const c = await ctxOf(req.query);
  const gran = z.enum(['day', 'week', 'month']).default(autoGran(c.range.days)).parse(req.query.granularity);
  res.json(buildSeries(await revenueByDay(c.tz, c.range.from, c.range.to), c.range.from, c.range.to, gran));
});
r.get('/dashboard/occupancy', async (req, res) => { const { quickStats, yard, occupancyByZone } = await dashboard(req.query); res.json({ quickStats, yard, occupancyByZone }); });
r.get('/dashboard/vacancy-by-size', async (req, res) => res.json((await dashboard(req.query)).vacancyBySize));

// ----- Revenue -----
r.get('/revenue/summary', async (req, res) => {
  const c = await ctxOf(req.query);
  const byDay = await revenueByDay(c.tz, c.range.from, c.range.to);
  const prev = c.range.prevFrom ? total(await revenueByDay(c.tz, c.range.prevFrom, c.range.prevTo)) : null;
  const t = total(byDay);
  const best = [...byDay].sort((a, b) => b[1] - a[1])[0];
  res.json({ total: t, previousTotal: prev, deltaPct: deltaPct(t, prev), dailyAverage: Math.round(t / c.range.days), bestDay: best ? { date: best[0], value: best[1] } : null });
});
r.get('/revenue/series', async (req, res) => {
  const c = await ctxOf(req.query);
  const gran = z.enum(['day', 'week', 'month']).default(autoGran(c.range.days)).parse(req.query.granularity);
  res.json(buildSeries(await revenueByDay(c.tz, c.range.from, c.range.to), c.range.from, c.range.to, gran));
});
r.get('/revenue/mix', async (req, res) => { const c = await ctxOf(req.query); res.json(await mixOf(c.tz, c.range.from, c.range.to)); });
r.get('/revenue/daily', async (req, res) => {
  const c = await ctxOf(req.query);
  const limit = Math.min(Math.max(Number(req.query.limit) || 8, 1), 366);
  const byDay = await revenueByDay(c.tz, c.range.from, c.range.to);
  res.json(buildSeries(byDay, c.range.from, c.range.to, 'day').reverse().slice(0, limit).map((s) => ({ date: s.date, value: s.value })));
});
r.get('/revenue/top-units', async (req, res) => {
  const c = await ctxOf(req.query);
  const limit = Math.min(Math.max(Number(req.query.limit) || 5, 1), 50);
  const agg = await Payment.aggregate([
    { $match: { at: bounds(c.range.from, c.range.to, c.tz), contractId: { $ne: null } } },
    { $group: { _id: '$contractId', revenue: { $sum: { $subtract: ['$amount', '$depositPart'] } } } },
    { $match: { revenue: { $gt: 0 } } }, { $sort: { revenue: -1 } }, { $limit: limit },
  ]);
  const cs = await Contract.find({ code: { $in: agg.map((a) => a._id) } }).lean();
  const byCode = new Map(cs.map((x) => [x.code, x]));
  const u = await byId(Unit, cs.map((x) => x.unitId));
  const t = await byId(Tenant, cs.map((x) => x.tenantId));
  res.json(agg.map((a) => {
    const ct = byCode.get(a._id);
    return { unitId: ct?.unitId, unitCode: u.get(ct?.unitId)?.code, tenantName: t.get(ct?.tenantId)?.name, revenue: a.revenue, pricePerCycle: ct?.pricePerCycle };
  }));
});

// ----- Expenses, targets, P&L -----
crud(r, Expense, '/expenses', {
  filters: ['category'], dateCol: 'at', search: ['title'], order: { at: -1, _id: -1 }, sid: true,
  shape: {
    title: z.string().trim().min(1).max(200), category: z.enum(['UTILITIES', 'SALARY', 'REPAIR', 'ADS', 'RENT', 'OTHER']).default('OTHER'),
    amount: z.number().int().positive(), at: dateStr, recurringRule: z.object({ every: z.literal('MONTH') }).nullish(),
  },
});
crud(r, SalesTarget, '/sales-targets', { order: { month: -1 }, shape: { month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), amount: z.number().int().positive() } });

r.get('/reports/pnl', async (req, res) => {
  const tz = await siteTimezone();
  const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).default((await siteToday()).slice(0, 7)).parse(req.query.month);
  const first = `${month}-01`;
  const last = addDays(addMonths(first, 1), -1);
  const revenue = total(await revenueByDay(tz, first, last));
  const ex = await Expense.find({ $or: [{ at: { $gte: first, $lte: last } }, { 'recurringRule.every': 'MONTH', at: { $lt: first } }] }).lean();
  const expenses = ex.reduce((s, e) => s + e.amount, 0);
  const t = await SalesTarget.findOne({ month }).lean();
  res.json({
    month, revenue, expenses, profit: revenue - expenses, target: t?.amount ?? null, targetPct: t ? Math.round((revenue / t.amount) * 100) : null,
    breakEven: expenses, breakEvenPoint: expenses, breakEvenReached: revenue >= expenses, breakEvenRemaining: Math.max(0, expenses - revenue),
  });
});

r.get('/reports/liabilities', async (_req, res) => res.json(await liabilities(await siteToday())));

/** The forecast is only an estimate from expiring contracts, past renewal rate and the waitlist. */
r.get('/reports/forecast', async (req, res) => {
  const today = await siteToday();
  const [renewed, ended] = await Promise.all([ContractEvent.countDocuments({ kind: 'RENEWED' }), Contract.countDocuments({ status: 'ENDED' })]);
  const rate = renewed + ended >= 3 ? renewed / (renewed + ended) : 0.7; // not enough history: assume 70%
  const us = await unitStats();
  const rentable = us.filter((x) => !NONRENT.includes(x.status)).reduce((s, x) => s + x.n, 0);
  const occupied = us.filter((x) => OCC.includes(x.status)).reduce((s, x) => s + x.n, 0);
  const waiting = await Waitlist.countDocuments({ status: 'WAITING' });
  const horizon = z.coerce.number().int().min(7).max(90).default(30).parse(req.query.days);
  const n = await Contract.countDocuments({ status: 'ACTIVE', endDate: { $gte: today, $lte: addDays(today, horizon) } });
  const stay = Math.round(n * rate);
  const leave = n - stay;
  const filled = Math.min(waiting, leave + us.filter((x) => x.status === 'VACANT').reduce((s, x) => s + x.n, 0));
  const projected = occupied - leave + filled;
  res.json({
    horizonDays: horizon, renewalRate: Math.round(rate * 100) / 100, expiring: n, expectedRenewals: stay, expectedLeaving: leave, waiting,
    currentOccupancyPct: pct(occupied, rentable), projectedOccupancyPct: pct(projected, rentable), note: 'Chỉ là ước tính.',
  });
});

r.get('/reports/:kind', async (req, res) => {
  const kind = String(req.params.kind);
  const fn = REPORTS[kind];
  if (!fn || ['contracts', 'payments'].includes(kind)) throw notFound('Báo cáo không tồn tại.');
  const c = await ctxOf(req.query);
  renderReport(res, await fn(c), formatOf(req), `${kind}-${c.today}`);
});

// ----- Data export -----
const EXPORT_KINDS = { contracts: 'contracts', payments: 'payments', occupancy: 'occupancy', 'shift-recon': 'recon' };
r.post('/exports', async (req, res) => {
  const b = parse(z.object({ kind: z.enum(['contracts', 'payments', 'occupancy', 'shift-recon']), format: z.enum(['csv', 'pdf']).default('csv'), range: z.enum(PERIODS).optional(), from: dateStr.optional(), to: dateStr.optional() }), req.body);
  const c = await ctxOf({ range: b.range ?? 'all', from: b.from, to: b.to });
  const rep = await REPORTS[EXPORT_KINDS[b.kind]](c);
  const content = b.format === 'csv' ? toCsv(rep.columns, rep.rows) : buildPdf(rep.title, rep.columns.map((x) => x.label), rep.rows.map((row) => rep.columns.map((x) => row[x.key]))).toString('base64');
  const [row] = await Export.create([{ _id: uuid(), kind: b.kind, format: b.format, status: 'DONE', content }]);
  res.status(202).json({ id: row._id });
});
r.get('/exports/:id', async (req, res) => {
  const x = await need(Export, req.params.id);
  res.json({ id: x._id, kind: x.kind, format: x.format, status: x.status, downloadUrl: x.status === 'DONE' ? `/v1/exports/${x._id}/download` : null });
});
r.get('/exports/:id/download', async (req, res) => {
  const x = await need(Export, req.params.id);
  res.setHeader('Content-Disposition', `attachment; filename="${x.kind}.${x.format}"`);
  if (x.format === 'csv') res.type('text/csv; charset=utf-8').send(x.content);
  else res.type('application/pdf').send(Buffer.from(x.content, 'base64'));
});

module.exports = r;
