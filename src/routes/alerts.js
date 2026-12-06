const { Router } = require('../lib/router');
const { Contract, Unit, Tenant, Tour, Lead, Hold, Inspection, DepositEntry, Waitlist, Shift, AccessLog, StockItem, StockMovement, AlertState, AlertPrefs } = require('../models');
const { parse, z } = require('../lib/validate');
const { conflict } = require('../lib/errors');
const { addDays, daysBetween } = require('../lib/dates');
const { localToUtc, toLocal } = require('../lib/time');
const { siteToday, siteTimezone } = require('../lib/shared');
const { loadRules } = require('../lib/rules');
const { withTx, lock } = require('../lib/tx');
const { byId } = require('../lib/data');

const PREF_DEFAULTS = { expiry: { enabled: true, leadDays: 7 }, hold: { enabled: true }, inspection: { enabled: true }, hideTenantName: false };
const GROUP_ORDER = { DUE_NOW: 0, TODAY: 1, UPCOMING: 2, DONE: 3 };

async function loadPrefs() {
  const p = await AlertPrefs.findOne({}).lean();
  const s = p?.prefs ?? {};
  return {
    expiry: { ...PREF_DEFAULTS.expiry, ...s.expiry }, hold: { ...PREF_DEFAULTS.hold, ...s.hold },
    inspection: { ...PREF_DEFAULTS.inspection, ...s.inspection }, hideTenantName: s.hideTenantName ?? false,
  };
}

/** The alert list is computed from current data on every call; there is no alert table to create or delete. */
async function computeAlerts() {
  const tz = await siteTimezone();
  const today = await siteToday();
  const rules = await loadRules();
  const prefs = await loadPrefs();
  const who = (name) => (prefs.hideTenantName ? '' : ` · ${name}`);
  const items = [];

  const live = await Contract.find({ status: { $in: ['ACTIVE', 'GRACE'] } }).lean();
  const units = await byId(Unit, live.map((c) => c.unitId));
  const tenants = await byId(Tenant, live.map((c) => c.tenantId));
  for (const c of live) {
    const unitCode = units.get(c.unitId)?.code;
    const tenantName = tenants.get(c.tenantId)?.name;
    if (c.status === 'GRACE') {
      const graceEnd = addDays(c.endDate, Number(rules.graceDays));
      const left = daysBetween(graceEnd, today);
      if (left <= 2) {
        items.push({
          key: `grace-end:${c.code}:${graceEnd}`, kind: 'GRACE_END', group: left <= 0 ? 'DUE_NOW' : 'UPCOMING', unitId: c.unitId, contractId: c.code, dueDate: graceEnd,
          title: left === 0 ? `${unitCode} · hết ân hạn hôm nay` : left < 0 ? `${unitCode} · quá hạn ân hạn ${-left} ngày` : `${unitCode} · hết ân hạn sau ${left} ngày`,
          sub: `Hợp đồng ${c.code}${who(tenantName)} · cần quyết định xử lý`,
        });
      }
    } else if (prefs.expiry.enabled) {
      const left = daysBetween(c.endDate, today);
      if (left >= 0 && left <= prefs.expiry.leadDays) {
        items.push({
          key: `expiring:${c.code}:${c.endDate}`, kind: 'EXPIRING', group: left === 0 ? 'TODAY' : 'UPCOMING', unitId: c.unitId, contractId: c.code, dueDate: c.endDate,
          title: left === 0 ? `${unitCode} · hết hạn hôm nay` : `${unitCode} · còn ${left} ngày hết hạn`, sub: `Hợp đồng ${c.code}${who(tenantName)}`,
        });
      }
    }
  }

  const tours = await Tour.find({ status: 'PLANNED', startAt: { $gte: localToUtc(today, '00:00', tz), $lt: localToUtc(addDays(today, 2), '00:00', tz) } }).lean();
  const tUnits = await byId(Unit, tours.map((t) => t.unitId));
  const tLeads = await byId(Lead, tours.map((t) => t.leadId));
  for (const t of tours) {
    const d = toLocal(t.startAt, tz).date;
    const code = tUnits.get(t.unitId)?.code;
    items.push({
      key: `tour:${t._id}`, kind: 'TOUR', group: d === today ? 'TODAY' : 'UPCOMING', dueDate: d, unitId: null,
      title: `Lịch xem kho${code ? ` · ${code}` : ''}`, sub: prefs.hideTenantName ? 'Có khách hẹn xem kho' : `${tLeads.get(t.leadId)?.name ?? 'Khách'} hẹn xem kho`,
    });
  }

  if (prefs.hold.enabled) {
    const hs = await Hold.find({ status: 'ACTIVE', expiresAt: { $lt: new Date(Date.now() + 24 * 3600000) } }).lean();
    const hu = await byId(Unit, hs.map((h) => h.unitId));
    for (const h of hs) items.push({ key: `hold:${h._id}`, kind: 'HOLD_EXPIRING', group: 'TODAY', unitId: h.unitId, dueDate: today, title: `${hu.get(h.unitId)?.code} · giữ chỗ sắp hết hạn`, sub: 'Liên hệ khách hoặc nhả ngăn' });
  }
  if (prefs.inspection.enabled) {
    for (const i of await Inspection.find({ doneAt: null, dueDate: { $lte: addDays(today, 3) } }).lean()) {
      const left = daysBetween(i.dueDate, today);
      items.push({ key: `inspection:${i._id}`, kind: 'INSPECTION_DUE', group: left < 0 ? 'DUE_NOW' : left === 0 ? 'TODAY' : 'UPCOMING', unitId: i.unitId ?? null, dueDate: i.dueDate, title: i.title, sub: left < 0 ? `Trễ ${-left} ngày` : 'Kiểm tra định kỳ' });
    }
  }

  const ended = await Contract.find({ status: 'ENDED' }).lean();
  if (ended.length) {
    const dep = await DepositEntry.aggregate([
      { $match: { contractId: { $in: ended.map((c) => c.code) } } },
      { $group: { _id: '$contractId', held: { $sum: { $cond: [{ $eq: ['$kind', 'IN'] }, '$amount', { $multiply: ['$amount', -1] }] } } } },
    ]);
    const held = new Map(dep.map((d) => [d._id, d.held]));
    const eu = await byId(Unit, ended.map((c) => c.unitId));
    for (const c of ended) {
      if ((held.get(c.code) ?? 0) > 0) items.push({ key: `deposit:${c.code}`, kind: 'DEPOSIT_TO_REFUND', group: 'DUE_NOW', unitId: c.unitId, contractId: c.code, dueDate: today, title: `${eu.get(c.unitId)?.code} · còn cọc cần hoàn`, sub: `Hợp đồng ${c.code} · ${Number(held.get(c.code)).toLocaleString('vi-VN')}đ` });
    }
  }

  const waiting = await Waitlist.find({ status: 'WAITING' }).sort({ _id: 1 }).lean();
  if (waiting.length) {
    const head = new Map();
    for (const w of waiting) if (!head.has(w.sizeId)) head.set(w.sizeId, w);
    const vac = await Unit.find({ status: 'VACANT', sizeId: { $in: [...head.keys()] } }).lean();
    for (const u of vac) items.push({ key: `waitlist:${u._id}:${head.get(u.sizeId).leadId}`, kind: 'WAITLIST_MATCH', group: 'TODAY', unitId: u._id, dueDate: today, title: `${u.code} · có khách đang chờ cỡ này`, sub: 'Liên hệ người đầu danh sách chờ' });
  }

  const sh = await Shift.findOne({ open: true }).lean();
  if (sh && toLocal(sh.openedAt, tz).date < today) items.push({ key: `shift:${sh._id}`, kind: 'SHIFT', group: 'DUE_NOW', dueDate: today, title: 'Ca làm việc chưa đóng từ hôm trước', sub: 'Đếm tiền và đóng ca' });

  const vacantCut = new Date(Date.now() - Number(rules.longVacantDays) * 86400000);
  for (const u of await Unit.find({ status: 'VACANT', statusSince: { $lt: vacantCut } }).lean()) {
    items.push({ key: `long-vacant:${u._id}`, kind: 'LONG_VACANT', group: 'UPCOMING', unitId: u._id, dueDate: today, title: `${u.code} · trống lâu`, sub: `Trống quá ${rules.longVacantDays} ngày, cân nhắc ưu đãi` });
  }

  const accessCut = new Date(Date.now() - Number(rules.noAccessDays) * 86400000);
  const olds = live.filter((c) => new Date(c.activatedAt || c.createdAt) < accessCut);
  if (olds.length) {
    const recent = new Set((await AccessLog.find({ unitId: { $in: olds.map((c) => c.unitId) }, inAt: { $gte: accessCut } }, { unitId: 1 }).lean()).map((a) => a.unitId));
    for (const c of olds) {
      if (!recent.has(c.unitId)) items.push({ key: `no-access:${c.unitId}`, kind: 'NO_ACCESS', group: 'UPCOMING', unitId: c.unitId, dueDate: today, title: `${units.get(c.unitId)?.code} · lâu không ra vào`, sub: `Không có lượt ra vào ${rules.noAccessDays} ngày` });
    }
  }

  const stocks = await StockItem.find({}).lean();
  if (stocks.length) {
    const sums = await StockMovement.aggregate([{ $group: { _id: '$itemId', s: { $sum: '$qty' } } }]);
    const by = new Map(sums.map((x) => [x._id, x.s]));
    for (const s of stocks) {
      const have = by.get(s._id) ?? 0;
      if (have < s.minQty) items.push({ key: `low-stock:${s._id}`, kind: 'LOW_STOCK', group: 'TODAY', dueDate: today, title: `${s.name} · sắp hết hàng`, sub: `Còn ${have}, tối thiểu ${s.minQty}` });
    }
  }

  // Seen / snoozed / done state lives on the server so it is shared between devices.
  const st = new Map((await AlertState.find({}).lean()).map((s) => [s.key, s]));
  const now = Date.now();
  const out = items.flatMap((i) => {
    const s = st.get(i.key);
    if (s?.snoozedUntil && new Date(s.snoozedUntil).getTime() > now && !s.doneAt) return [];
    return [{ ...i, group: s?.doneAt ? 'DONE' : i.group, snoozedCount: s?.snoozeCount ?? 0, seenAt: s?.seenAt ?? null }];
  }).sort((a, b) => GROUP_ORDER[a.group] - GROUP_ORDER[b.group] || a.dueDate.localeCompare(b.dueDate));
  return { unseen: out.filter((i) => i.group !== 'DONE' && !i.seenAt).length, items: out };
}

const r = Router();

r.get('/alerts/prefs', async (_req, res) => res.json(await loadPrefs()));
r.patch('/alerts/prefs', async (req, res) => {
  const b = parse(z.object({
    expiry: z.object({ enabled: z.boolean().optional(), leadDays: z.number().int().min(1).max(60).optional() }).optional(),
    hold: z.object({ enabled: z.boolean().optional() }).optional(), inspection: z.object({ enabled: z.boolean().optional() }).optional(), hideTenantName: z.boolean().optional(),
  }), req.body);
  const cur = await loadPrefs();
  const next = { expiry: { ...cur.expiry, ...b.expiry }, hold: { ...cur.hold, ...b.hold }, inspection: { ...cur.inspection, ...b.inspection }, hideTenantName: b.hideTenantName ?? cur.hideTenantName };
  await AlertPrefs.updateOne({}, { $set: { prefs: next } }, { upsert: true });
  res.json(next);
});

r.get('/alerts', async (req, res) => {
  const qs = req.query;
  const { unseen, items } = await computeAlerts();
  res.json({ unseen, items: items.filter((i) => (!qs.kind || i.kind === qs.kind) && (!qs.from || i.dueDate >= qs.from) && (!qs.to || i.dueDate <= qs.to)) });
});

const keyOf = (req) => z.string().min(1).max(200).parse(req.params.key);
r.post('/alerts/:key/seen', async (req, res) => {
  const key = keyOf(req);
  await AlertState.updateOne({ key, seenAt: null }, { $set: { seenAt: new Date() } }).then(async (u) => { if (!u.matchedCount) await AlertState.updateOne({ key }, { $setOnInsert: { snoozeCount: 0, snoozedUntil: null, doneAt: null, seenAt: new Date() } }, { upsert: true }); });
  res.json({ key, seen: true });
});
r.post('/alerts/:key/done', async (req, res) => {
  const key = keyOf(req);
  const now = new Date();
  await AlertState.updateOne({ key }, { $set: { doneAt: now }, $setOnInsert: { snoozeCount: 0, snoozedUntil: null } }, { upsert: true });
  await AlertState.updateOne({ key, seenAt: null }, { $set: { seenAt: now } });
  res.json({ key, done: true });
});
/** Snooze 1 hour or until 07:00 tomorrow (site time); at most 3 times per item. */
r.post('/alerts/:key/snooze', async (req, res) => {
  const key = keyOf(req);
  const { until } = parse(z.object({ until: z.enum(['1h', 'tomorrow']) }), req.body);
  const out = await withTx(async () => {
    await AlertState.updateOne({ key }, { $setOnInsert: { snoozeCount: 0, snoozedUntil: null, doneAt: null, seenAt: null } }, { upsert: true }).catch((e) => { if (e.code !== 11000) throw e; });
    const s = await lock(AlertState, { key });
    if ((s.snoozeCount || 0) >= 3) throw conflict('SNOOZE_LIMIT', 'Mỗi việc chỉ được hoãn tối đa 3 lần.');
    const when = until === '1h' ? new Date(Date.now() + 3600000) : localToUtc(addDays(await siteToday(), 1), '07:00', await siteTimezone());
    await AlertState.updateOne({ key }, { $set: { snoozedUntil: when }, $inc: { snoozeCount: 1 } });
    return { key, snoozedUntil: when.toISOString(), snoozedCount: (s.snoozeCount || 0) + 1 };
  });
  res.json(out);
});

module.exports = r;
module.exports.computeAlerts = computeAlerts;
module.exports.loadPrefs = loadPrefs;
