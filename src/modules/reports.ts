import { Router } from 'express';
import type { Request, Response } from 'express';
import type { Db, Queryable } from '../db/driver';
import { crud } from '../lib/crud';
import { Table } from '../lib/table';
import { parse, z, dateStr } from '../lib/validate';
import { unprocessable, notFound } from '../lib/errors';
import { addDays, addMonths, diffDays, newId, pad } from '../lib/util';
import { siteToday, siteTimezone } from '../lib/shared';
import { buildPdf, toCsv } from '../lib/pdf';
import { computeAlerts } from './alerts';
import { shiftTotals } from './billing';

// ===================== Kỳ báo cáo & doanh thu =====================
const PERIODS = ['today', '7d', '14d', '1m', '3m', '6m', '1y', 'all', 'custom'] as const;
export interface Range { from: string; to: string; prevFrom: string | null; prevTo: string | null; days: number }

export async function rangeOf(q: Queryable, acct: string, today: string, tz: string, qs: Record<string, any>): Promise<Range> {
  const period = z.enum(PERIODS).default('1m').parse(qs.range ?? qs.period ?? '1m');
  let from = today; let to = today;
  switch (period) {
    case 'today': break;
    case '7d': from = addDays(today, -6); break;
    case '14d': from = addDays(today, -13); break;
    case '1m': from = addDays(addMonths(today, -1), 1); break;
    case '3m': from = addDays(addMonths(today, -3), 1); break;
    case '6m': from = addDays(addMonths(today, -6), 1); break;
    case '1y': from = addDays(addMonths(today, -12), 1); break;
    case 'all': {
      const [m] = await q.query<{ d: string | null }>(`SELECT min((at AT TIME ZONE $2)::date) AS d FROM payments WHERE account_id=$1`, [acct, tz]);
      from = m?.d ?? today; break;
    }
    case 'custom': {
      const f = dateStr.safeParse(qs.from); const t = dateStr.safeParse(qs.to);
      if (!f.success || !t.success) throw unprocessable('VALIDATION_FAILED', 'range=custom cần from và to dạng YYYY-MM-DD.');
      from = f.data; to = t.data;
      if (to < from) throw unprocessable('VALIDATION_FAILED', 'to phải sau from.');
      if (diffDays(to, from) > 366 * 5) throw unprocessable('VALIDATION_FAILED', 'Khoảng tối đa 5 năm.');
    }
  }
  const days = diffDays(to, from) + 1;
  return period === 'all' ? { from, to, prevFrom: null, prevTo: null, days }
    : { from, to, prevFrom: addDays(from, -days), prevTo: addDays(from, -1), days };
}

/** Doanh thu = tiền đã thu thực tế (Payment trừ Refund) theo ngày thu, loại tiền cọc. */
export async function revenueByDay(q: Queryable, acct: string, tz: string, from: string, to: string): Promise<Map<string, number>> {
  const rows = await q.query<{ d: string; v: number }>(
    `SELECT d, sum(v) AS v FROM (
       SELECT (at AT TIME ZONE $2)::date AS d, amount - deposit_part AS v FROM payments WHERE account_id=$1 AND (at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
       UNION ALL
       SELECT (at AT TIME ZONE $2)::date, -(amount - deposit_part) FROM refunds WHERE account_id=$1 AND (at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
     ) x GROUP BY d`, [acct, tz, from, to]);
  return new Map(rows.map((r) => [r.d, r.v]));
}
const total = (m: Map<string, number>) => [...m.values()].reduce((s, v) => s + v, 0);

type Gran = 'day' | 'week' | 'month';
const autoGran = (days: number): Gran => (days <= 31 ? 'day' : days <= 183 ? 'week' : 'month');
function buildSeries(byDay: Map<string, number>, from: string, to: string, gran: Gran) {
  const buckets = new Map<string, number>();
  for (let d = from; d <= to; d = addDays(d, 1)) {
    let key = d;
    if (gran === 'week') { const dow = new Date(d + 'T00:00:00Z').getUTCDay(); key = addDays(d, -((dow + 6) % 7)); }
    if (gran === 'month') key = d.slice(0, 8) + '01';
    if (key < from) key = from;
    buckets.set(key, (buckets.get(key) ?? 0) + (byDay.get(d) ?? 0));
  }
  return [...buckets].map(([date, value]) => ({
    label: gran === 'month' ? `${date.slice(5, 7)}/${date.slice(0, 4)}` : `${date.slice(8, 10)}/${date.slice(5, 7)}`, date, value,
  }));
}
const deltaPct = (cur: number, prev: number | null) => (prev ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);

async function mixOf(q: Queryable, acct: string, tz: string, from: string, to: string) {
  const [p] = await q.query<any>(
    `SELECT COALESCE(sum(amount-deposit_part-late_fee_part) FILTER (WHERE category='RENT'),0) AS rent, COALESCE(sum(late_fee_part),0) AS late,
            COALESCE(sum(amount-deposit_part) FILTER (WHERE category='SERVICE'),0) AS service, COALESCE(sum(amount-deposit_part) FILTER (WHERE category='RETAIL'),0) AS retail,
            COALESCE(sum(amount-deposit_part) FILTER (WHERE method='CASH'),0) AS cash, COALESCE(sum(amount-deposit_part) FILTER (WHERE method='TRANSFER'),0) AS transfer,
            COALESCE(sum(amount-deposit_part),0) AS gross
     FROM payments WHERE account_id=$1 AND (at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date`, [acct, tz, from, to]);
  const [rf] = await q.query<any>(`SELECT COALESCE(sum(amount-deposit_part),0) AS s FROM refunds WHERE account_id=$1 AND (at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date`, [acct, tz, from, to]);
  const share = (v: number) => (p.gross ? Math.round((v / p.gross) * 100) / 100 : 0);
  return {
    RENT: p.rent - rf.s, SERVICE: p.service, RETAIL: p.retail, LATE_FEE: p.late, // hoàn tiền thuê trừ vào tiền thuê
    byMethod: { TRANSFER: share(p.transfer), CASH: share(p.cash), FREE: 0 },
  };
}

// ===================== Chỉ số bãi (dùng cho tổng quan và báo cáo) =====================
export async function unitStats(q: Queryable, acct: string) {
  const rows = await q.query<any>(
    `SELECT u.status, u.zone_id, u.size_id, count(*)::int AS n, sum(s.length_cm*s.width_cm*u.merged_count) AS area,
            avg(floor(extract(epoch FROM (now()-u.status_since))/86400)) FILTER (WHERE u.status='VACANT') AS vacant_days
     FROM units u JOIN unit_sizes s ON s.account_id=u.account_id AND s.id=u.size_id WHERE u.account_id=$1 GROUP BY u.status, u.zone_id, u.size_id`, [acct]);
  return rows;
}
const OCC = ['RENTED', 'GRACE', 'LOCKED_HOLD'];
const NONRENT = ['MAINTENANCE', 'RETIRED'];

const PREPAID_SQL = `CASE WHEN p.from_date > $2::date THEN p.amount WHEN p.to_date > $2::date
  THEN round(p.amount * (p.to_date - $2::date)::numeric / (p.to_date - p.from_date + 1)) ELSE 0 END`;
export async function liabilities(q: Queryable, acct: string, today: string) {
  const [d] = await q.query<{ v: number }>(`SELECT COALESCE(sum(CASE WHEN kind='IN' THEN amount ELSE -amount END),0) AS v FROM deposit_entries WHERE account_id=$1`, [acct]);
  const [p] = await q.query<{ v: number }>(
    `SELECT COALESCE(sum(${PREPAID_SQL}),0) AS v FROM contract_periods p JOIN contracts c ON c.account_id=p.account_id AND c.id=p.contract_id
     WHERE p.account_id=$1 AND c.status IN ('ACTIVE','GRACE')`, [acct, today]);
  return { depositHeld: d.v, prepaidUnused: p.v };
}

const dashCache = new Map<string, { at: number; body: unknown }>();

async function dashboard(q: Queryable, acct: string, qs: Record<string, any>) {
  const tz = await siteTimezone(q, acct); const today = await siteToday(q, acct);
  const range = await rangeOf(q, acct, today, tz, qs);
  const monthStart = today.slice(0, 8) + '01';
  const [byDay, prevByDay, monthByDay] = await Promise.all([
    revenueByDay(q, acct, tz, range.from, range.to),
    range.prevFrom ? revenueByDay(q, acct, tz, range.prevFrom, range.prevTo!) : Promise.resolve(null),
    revenueByDay(q, acct, tz, monthStart, today),
  ]);
  const revTotal = total(byDay); const prevTotal = prevByDay ? total(prevByDay) : null;

  const us = await unitStats(q, acct);
  const sum = (f: (r: any) => boolean, k: 'n' | 'area') => us.filter(f).reduce((s, r) => s + Number(r[k]), 0);
  const rentable = sum((r) => !NONRENT.includes(r.status), 'n'); const occupied = sum((r) => OCC.includes(r.status), 'n');
  const rentableArea = sum((r) => !NONRENT.includes(r.status), 'area'); const rentedArea = sum((r) => OCC.includes(r.status), 'area');
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const statusCounts = Object.fromEntries(['VACANT', 'RENTED', 'HELD', 'GRACE', 'LOCKED_HOLD', 'MAINTENANCE', 'RETIRED'].map((s) => [s, sum((r) => r.status === s, 'n')]));

  const zones = await q.query<any>('SELECT id, code, name FROM zones WHERE account_id=$1 ORDER BY sort, code', [acct]);
  const sizes = await q.query<any>('SELECT id, name, length_cm*width_cm AS area FROM unit_sizes WHERE account_id=$1 ORDER BY area', [acct]);
  const live = await q.query<any>(
    `SELECT c.id, c.status, c.end_date, c.price_per_cycle, c.cycle, u.code, u.merged_count, t.name AS tenant_name, s.list_price_month, s.length_cm*s.width_cm*u.merged_count AS area
     FROM contracts c JOIN units u ON u.account_id=c.account_id AND u.id=c.unit_id JOIN unit_sizes s ON s.account_id=u.account_id AND s.id=u.size_id
     JOIN tenants t ON t.account_id=c.account_id AND t.id=c.tenant_id WHERE c.account_id=$1 AND c.status IN ('ACTIVE','GRACE')`, [acct]);
  const active = live.filter((c) => c.status === 'ACTIVE');
  const left = (c: any) => diffDays(c.endDate, today);
  const monthly = (c: any) => c.pricePerCycle * (c.cycle === 'MONTH' ? 1 : c.cycle === 'QUARTER' ? 1 / 3 : 52 / 12);
  const liveArea = live.reduce((s, c) => s + Number(c.area), 0) / 10_000;
  const actualM2 = liveArea ? Math.round(live.reduce((s, c) => s + monthly(c), 0) / liveArea) : 0;
  const listM2 = liveArea ? Math.round(live.reduce((s, c) => s + c.listPriceMonth * c.mergedCount, 0) / liveArea) : 0;
  const nextRenew = [...active.filter((c) => left(c) <= 30), ...live.filter((c) => c.status === 'GRACE')];

  const [cs] = await q.query<any>(`SELECT status, count(*)::int FROM contracts WHERE account_id=$1 GROUP BY status LIMIT 0`, [acct]).then(() => [null]);
  void cs;
  const byStatus = await q.query<any>('SELECT status, count(*)::int AS n FROM contracts WHERE account_id=$1 GROUP BY status', [acct]);
  const cnt = (s: string) => byStatus.find((r) => r.status === s)?.n ?? 0;
  const [stats] = await q.query<any>(
    `SELECT avg(months) AS m, avg(paid) AS p FROM (
       SELECT (max(cp.to_date) - min(cp.from_date) + 1) / 30.4375 AS months, sum(cp.amount) AS paid FROM contract_periods cp WHERE cp.account_id=$1 GROUP BY cp.contract_id) x`, [acct]);
  const [tn] = await q.query<any>(
    `SELECT (SELECT count(*)::int FROM tenants WHERE account_id=$1 AND (created_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date) AS new_t,
            (SELECT count(DISTINCT c.tenant_id)::int FROM contracts c WHERE c.account_id=$1 AND (c.activated_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
               AND EXISTS (SELECT 1 FROM contracts o WHERE o.account_id=c.account_id AND o.tenant_id=c.tenant_id AND o.status='ENDED' AND o.id<>c.id)) AS returned,
            (SELECT count(*)::int FROM waitlist WHERE account_id=$1 AND status='WAITING') AS waiting`, [acct, tz, range.from, range.to]);
  const liab = await liabilities(q, acct, today);

  const acts = await q.query<any>(
    `(SELECT 'ACCESS_IN' AS kind, a.in_at AS at, u.code AS unit_code, a.person_name AS who, NULL::text AS contract_id, NULL::text AS text
        FROM access_logs a JOIN units u ON u.account_id=a.account_id AND u.id=a.unit_id WHERE a.account_id=$1 ORDER BY a.in_at DESC LIMIT 10)
     UNION ALL
     (SELECT 'CONTRACT_EVENT', e.at, NULL, NULL, e.contract_id, e.text FROM contract_events e WHERE e.account_id=$1 ORDER BY e.at DESC LIMIT 10)
     ORDER BY at DESC LIMIT 10`, [acct]);
  const [shift] = await q.query<any>('SELECT * FROM shifts WHERE account_id=$1 AND closed_at IS NULL', [acct]);
  const sh = shift ? await shiftTotals(q, acct, shift) : null;
  const alerts = await computeAlerts(q, acct);

  return {
    serverTime: new Date().toISOString(),
    today: { revenue: byDay.get(today) ?? (await revenueByDay(q, acct, tz, today, today)).get(today) ?? 0 },
    quickStats: {
      occupancyPct: pct(occupied, rentable), occupiedUnits: occupied, rentableUnits: rentable, revenueThisMonth: total(monthByDay),
      vacantUnits: statusCounts.VACANT, expiringIn14Days: active.filter((c) => left(c) >= 0 && left(c) <= 14).length, graceContracts: live.length - active.length, depositHeld: liab.depositHeld,
    },
    revenue: { total: revTotal, previousTotal: prevTotal, deltaPct: deltaPct(revTotal, prevTotal), series: buildSeries(byDay, range.from, range.to, autoGran(range.days)) },
    yard: { byUnitPct: pct(occupied, rentable), byAreaPct: pct(rentedArea, rentableArea), rentedM2: Math.round(rentedArea / 1000) / 10, totalM2: Math.round(rentableArea / 1000) / 10, statusCounts },
    occupancyByZone: zones.map((z) => ({ zone: z.code, name: z.name,
      occupied: us.filter((r) => r.zoneId === z.id && OCC.includes(r.status)).reduce((s, r) => s + r.n, 0), rentable: us.filter((r) => r.zoneId === z.id && !NONRENT.includes(r.status)).reduce((s, r) => s + r.n, 0) })),
    vacancyBySize: sizes.map((s) => {
      const v = us.find((r) => r.sizeId === s.id && r.status === 'VACANT');
      return { sizeId: s.id, name: s.name, areaCm2: s.area, vacant: v?.n ?? 0, total: us.filter((r) => r.sizeId === s.id && r.status !== 'RETIRED').reduce((a, r) => a + r.n, 0), avgVacantDays: v ? Math.round(Number(v.vacantDays)) : 0 };
    }),
    contractsByStatus: { ACTIVE: cnt('ACTIVE'), GRACE: cnt('GRACE'), DRAFT: cnt('DRAFT'), ENDED: cnt('ENDED') },
    contractStats: { avgLeaseMonths: Math.round(Number(stats?.m ?? 0) * 10) / 10, avgPricePerContract: Math.round(Number(stats?.p ?? 0)) },
    expiring: {
      in7Days: active.filter((c) => left(c) >= 0 && left(c) <= 7).length, in30Days: active.filter((c) => left(c) >= 0 && left(c) <= 30).length, grace: live.length - active.length,
      nextPeriodRevenueIfAllRenew: nextRenew.reduce((s, c) => s + c.pricePerCycle, 0),
      next: [...live].sort((a, b) => left(a) - left(b)).slice(0, 5).map((c) => ({ contractId: c.id, unitCode: c.code, tenantName: c.tenantName, daysLeft: left(c) })),
    },
    valuePerM2: { actualPerM2Month: actualM2, listPerM2Month: listM2, perUnitMonth: live.length ? Math.round(live.reduce((s, c) => s + monthly(c), 0) / live.length) : 0,
      diffPct: listM2 ? Math.round(((actualM2 - listM2) / listM2) * 1000) / 10 : 0 },
    tenants: { new: tn.newT, returned: tn.returned, waiting: tn.waiting },
    liabilities: liab,
    recentActivity: acts.map((a) => (a.kind === 'ACCESS_IN' ? { kind: a.kind, unitCode: a.unitCode, who: a.who, at: a.at } : { kind: a.kind, contractId: a.contractId, text: a.text, at: a.at })),
    openShift: shift ? { id: shift.id, openedAt: shift.openedAt, openedBy: shift.openedBy, openCash: shift.openCash, cashCollected: sh!.cashCollected, expectedInDrawer: sh!.expectedInDrawer } : null,
    unseenAlerts: alerts.unseen,
  };
}

// ===================== Báo cáo dạng bảng (json / csv / pdf) =====================
interface Report { title: string; columns: { key: string; label: string }[]; rows: Record<string, unknown>[] }
const col = (key: string, label: string) => ({ key, label });
const REPORTS: Record<string, (q: Queryable, acct: string, c: { tz: string; today: string; range: Range }) => Promise<Report>> = {
  occupancy: async (q, acct) => {
    const us = await unitStats(q, acct);
    const zones = await q.query<any>('SELECT id, code, name FROM zones WHERE account_id=$1 ORDER BY sort, code', [acct]);
    const sizes = await q.query<any>('SELECT id, name FROM unit_sizes WHERE account_id=$1 ORDER BY list_price_month', [acct]);
    const row = (type: string, name: string, f: (r: any) => boolean) => {
      const occ = us.filter((r) => f(r) && OCC.includes(r.status)).reduce((s, r) => s + r.n, 0);
      const rent = us.filter((r) => f(r) && !NONRENT.includes(r.status)).reduce((s, r) => s + r.n, 0);
      return { type, name, occupied: occ, rentable: rent, pct: rent ? Math.round((occ / rent) * 100) : 0 };
    };
    return { title: 'Bao cao lap day', columns: [col('type', 'Nhóm'), col('name', 'Tên'), col('occupied', 'Đã thuê'), col('rentable', 'Cho thuê được'), col('pct', 'Tỷ lệ %')],
      rows: [...zones.map((z) => row('Khu', `${z.code} · ${z.name}`, (r) => r.zoneId === z.id)), ...sizes.map((s) => row('Cỡ', s.name, (r) => r.sizeId === s.id))] };
  },
  churn: async (q, acct, { tz, range }) => {
    const [r] = await q.query<any>(
      `SELECT (SELECT count(*)::int FROM contracts WHERE account_id=$1 AND status='ENDED' AND (ended_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date) AS ended,
              (SELECT count(*)::int FROM contract_events WHERE account_id=$1 AND kind='RENEWED' AND (at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date) AS renewed,
              (SELECT count(*)::int FROM contracts WHERE account_id=$1 AND (activated_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date) AS started`, [acct, tz, range.from, range.to]);
    const rate = r.renewed + r.ended ? Math.round((r.renewed / (r.renewed + r.ended)) * 100) : 0;
    return { title: 'Bao cao giu chan va gia han', columns: [col('metric', 'Chỉ số'), col('value', 'Giá trị')],
      rows: [{ metric: 'Hợp đồng mới', value: r.started }, { metric: 'Lượt gia hạn', value: r.renewed }, { metric: 'Hợp đồng đã kết thúc', value: r.ended }, { metric: 'Tỷ lệ gia hạn %', value: rate }] };
  },
  pricing: async (q, acct) => ({ title: 'Bao cao gia', columns: [col('size', 'Cỡ'), col('list', 'Giá niêm yết/tháng'), col('actual', 'Giá TB thực tế/tháng'), col('diffPct', 'Chênh %')],
    rows: (await q.query<any>(
      `SELECT s.name, s.list_price_month, avg(c.price_per_cycle * CASE c.cycle WHEN 'MONTH' THEN 1 WHEN 'QUARTER' THEN 1.0/3 ELSE 52.0/12 END / u.merged_count) AS actual
       FROM unit_sizes s LEFT JOIN units u ON u.account_id=s.account_id AND u.size_id=s.id
       LEFT JOIN contracts c ON c.account_id=u.account_id AND c.unit_id=u.id AND c.status IN ('ACTIVE','GRACE') WHERE s.account_id=$1 GROUP BY s.account_id, s.id ORDER BY s.list_price_month`, [acct]))
      .map((r) => ({ size: r.name, list: r.listPriceMonth, actual: r.actual == null ? null : Math.round(Number(r.actual)), diffPct: r.actual == null ? null : Math.round(((Number(r.actual) - r.listPriceMonth) / r.listPriceMonth) * 1000) / 10 })) }),
  expiry: async (q, acct, { today }) => ({ title: 'Bao cao het ky va an han', columns: [col('contract', 'Hợp đồng'), col('unit', 'Ngăn'), col('tenant', 'Người thuê'), col('status', 'Trạng thái'), col('endDate', 'Hết hạn'), col('daysLeft', 'Ngày còn lại')],
    rows: (await q.query<any>(
      `SELECT c.id, c.status, c.end_date, u.code, t.name FROM contracts c JOIN units u ON u.account_id=c.account_id AND u.id=c.unit_id JOIN tenants t ON t.account_id=c.account_id AND t.id=c.tenant_id
       WHERE c.account_id=$1 AND (c.status='GRACE' OR (c.status='ACTIVE' AND c.end_date <= $2::date + 30)) ORDER BY c.end_date`, [acct, today]))
      .map((r) => ({ contract: r.id, unit: r.code, tenant: r.name, status: r.status, endDate: r.endDate, daysLeft: diffDays(r.endDate, today) })) }),
  deposits: async (q, acct) => ({ title: 'Bao cao tien coc', columns: [col('contract', 'Hợp đồng'), col('unit', 'Ngăn'), col('status', 'Trạng thái'), col('held', 'Cọc đang giữ')],
    rows: (await q.query<any>(
      `SELECT c.id, c.status, u.code, sum(CASE WHEN e.kind='IN' THEN e.amount ELSE -e.amount END) AS held FROM contracts c JOIN units u ON u.account_id=c.account_id AND u.id=c.unit_id
       JOIN deposit_entries e ON e.account_id=c.account_id AND e.contract_id=c.id WHERE c.account_id=$1 GROUP BY c.account_id, c.id, u.code HAVING sum(CASE WHEN e.kind='IN' THEN e.amount ELSE -e.amount END) <> 0 ORDER BY c.id`, [acct]))
      .map((r) => ({ contract: r.id, unit: r.code, status: r.status, held: r.held })) }),
  prepaid: async (q, acct, { today }) => ({ title: 'Bao cao tien thue tra truoc', columns: [col('contract', 'Hợp đồng'), col('unit', 'Ngăn'), col('prepaid', 'Trả trước chưa dùng')],
    rows: (await q.query<any>(
      `SELECT c.id, u.code, sum(${PREPAID_SQL}) AS v FROM contract_periods p JOIN contracts c ON c.account_id=p.account_id AND c.id=p.contract_id JOIN units u ON u.account_id=c.account_id AND u.id=c.unit_id
       WHERE p.account_id=$1 AND c.status IN ('ACTIVE','GRACE') GROUP BY c.id, u.code HAVING sum(${PREPAID_SQL}) > 0 ORDER BY c.id`, [acct, today]))
      .map((r) => ({ contract: r.id, unit: r.code, prepaid: r.v })) }),
  incidents: async (q, acct, { tz, range }) => ({ title: 'Bao cao su co', columns: [col('at', 'Ngày'), col('kind', 'Loại'), col('unit', 'Ngăn'), col('status', 'Trạng thái'), col('description', 'Mô tả')],
    rows: (await q.query<any>(
      `SELECT i.created_at, i.kind, i.status, i.description, u.code FROM incidents i LEFT JOIN units u ON u.account_id=i.account_id AND u.id=i.unit_id
       WHERE i.account_id=$1 AND (i.created_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date ORDER BY i.seq DESC`, [acct, tz, range.from, range.to]))
      .map((r) => ({ at: new Date(r.createdAt).toISOString().slice(0, 10), kind: r.kind, unit: r.code, status: r.status, description: r.description })) }),
  recon: async (q, acct, { tz, range }) => ({ title: 'Doi soat ca', columns: [col('date', 'Ngày'), col('openedBy', 'Người mở'), col('openCash', 'Đầu ca'), col('expected', 'Kỳ vọng'), col('counted', 'Đếm được'), col('difference', 'Chênh'), col('result', 'Kết quả')],
    rows: (await q.query<any>(
      `SELECT opened_at, opened_by, open_cash, expected_cash, counted_cash, difference, result FROM shifts
       WHERE account_id=$1 AND (opened_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date ORDER BY seq`, [acct, tz, range.from, range.to]))
      .map((r) => ({ date: new Date(r.openedAt).toISOString().slice(0, 10), openedBy: r.openedBy, openCash: r.openCash, expected: r.expectedCash, counted: r.countedCash, difference: r.difference, result: r.result ?? 'OPEN' })) }),
  contracts: async (q, acct) => ({ title: 'Danh sach hop dong', columns: [col('id', 'Mã'), col('status', 'Trạng thái'), col('unit', 'Ngăn'), col('tenant', 'Người thuê'), col('cycle', 'Kỳ'), col('price', 'Giá kỳ'), col('deposit', 'Cọc'), col('start', 'Bắt đầu'), col('end', 'Hết hạn')],
    rows: (await q.query<any>(
      `SELECT c.*, u.code, t.name FROM contracts c JOIN units u ON u.account_id=c.account_id AND u.id=c.unit_id JOIN tenants t ON t.account_id=c.account_id AND t.id=c.tenant_id WHERE c.account_id=$1 ORDER BY c.seq`, [acct]))
      .map((r) => ({ id: r.id, status: r.status, unit: r.code, tenant: r.name, cycle: r.cycle, price: r.pricePerCycle, deposit: r.deposit, start: r.startDate, end: r.endDate })) }),
  payments: async (q, acct, { tz, range }) => ({ title: 'Danh sach thanh toan', columns: [col('date', 'Ngày'), col('contract', 'Hợp đồng'), col('category', 'Loại'), col('method', 'Hình thức'), col('amount', 'Số tiền'), col('deposit', 'Trong đó cọc')],
    rows: (await q.query<any>(
      `SELECT (at AT TIME ZONE $2)::date AS d, contract_id, category, method, amount, deposit_part FROM payments WHERE account_id=$1 AND (at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date ORDER BY seq`, [acct, tz, range.from, range.to]))
      .map((r) => ({ date: r.d, contract: r.contractId, category: r.category, method: r.method, amount: r.amount, deposit: r.depositPart })) }),
  revenue: async (q, acct, { tz, range }) => {
    const byDay = await revenueByDay(q, acct, tz, range.from, range.to);
    return { title: `Bao cao doanh thu ${range.from} - ${range.to}`, columns: [col('date', 'Ngày'), col('value', 'Doanh thu')],
      rows: [...buildSeries(byDay, range.from, range.to, 'day').map((s) => ({ date: s.date, value: s.value })), { date: 'TỔNG', value: total(byDay) }] };
  },
};

async function renderReport(res: Response, rep: Report, format: string, filename: string) {
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);
    return void res.send(toCsv(rep.columns, rep.rows));
  }
  if (format === 'pdf') {
    res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
    return void res.send(buildPdf(rep.title, rep.columns.map((c) => c.label), rep.rows.map((r) => rep.columns.map((c) => r[c.key] as any))));
  }
  res.json(rep);
}
const formatOf = (req: Request) => z.enum(['json', 'csv', 'pdf']).default('json').parse(req.query.format);

async function ctxOf(q: Queryable, acct: string, qs: Record<string, any>) {
  const tz = await siteTimezone(q, acct); const today = await siteToday(q, acct);
  return { tz, today, range: await rangeOf(q, acct, today, tz, qs) };
}

export function reportsRouter(db: Db) {
  const r = Router();

  r.get('/dashboard', async (req, res) => {
    const acct = req.auth!.accountId;
    const ttl = Number(process.env.DASHBOARD_CACHE_SEC ?? 15) * 1000; // cache ngắn theo tài khoản và khoảng thời gian
    const key = `${acct}:${JSON.stringify(req.query)}`;
    const hit = dashCache.get(key);
    if (ttl > 0 && hit && Date.now() - hit.at < ttl) return void res.json(hit.body);
    const body = await dashboard(db, acct, req.query);
    if (ttl > 0) { if (dashCache.size > 500) dashCache.clear(); dashCache.set(key, { at: Date.now(), body }); }
    res.json(body);
  });
  r.get('/dashboard/revenue-series', async (req, res) => {
    const acct = req.auth!.accountId; const c = await ctxOf(db, acct, req.query);
    const gran = z.enum(['day', 'week', 'month']).default(autoGran(c.range.days)).parse(req.query.granularity);
    res.json(buildSeries(await revenueByDay(db, acct, c.tz, c.range.from, c.range.to), c.range.from, c.range.to, gran));
  });
  r.get('/dashboard/occupancy', async (req, res) => { const d: any = await dashboard(db, req.auth!.accountId, req.query); res.json({ quickStats: d.quickStats, yard: d.yard, occupancyByZone: d.occupancyByZone }); });
  r.get('/dashboard/vacancy-by-size', async (req, res) => { const d: any = await dashboard(db, req.auth!.accountId, req.query); res.json(d.vacancyBySize); });

  // ----- Doanh thu -----
  r.get('/revenue/summary', async (req, res) => {
    const acct = req.auth!.accountId; const c = await ctxOf(db, acct, req.query);
    const byDay = await revenueByDay(db, acct, c.tz, c.range.from, c.range.to);
    const prev = c.range.prevFrom ? total(await revenueByDay(db, acct, c.tz, c.range.prevFrom, c.range.prevTo!)) : null;
    const t = total(byDay);
    const best = [...byDay].sort((a, b) => b[1] - a[1])[0];
    res.json({ total: t, previousTotal: prev, deltaPct: deltaPct(t, prev), dailyAverage: Math.round(t / c.range.days), bestDay: best ? { date: best[0], value: best[1] } : null });
  });
  r.get('/revenue/series', async (req, res) => {
    const acct = req.auth!.accountId; const c = await ctxOf(db, acct, req.query);
    const gran = z.enum(['day', 'week', 'month']).default(autoGran(c.range.days)).parse(req.query.granularity);
    res.json(buildSeries(await revenueByDay(db, acct, c.tz, c.range.from, c.range.to), c.range.from, c.range.to, gran));
  });
  r.get('/revenue/mix', async (req, res) => { const c = await ctxOf(db, req.auth!.accountId, req.query); res.json(await mixOf(db, req.auth!.accountId, c.tz, c.range.from, c.range.to)); });
  r.get('/revenue/daily', async (req, res) => {
    const acct = req.auth!.accountId; const c = await ctxOf(db, acct, req.query);
    const limit = Math.min(Math.max(Number(req.query.limit) || 8, 1), 366);
    const byDay = await revenueByDay(db, acct, c.tz, c.range.from, c.range.to);
    res.json(buildSeries(byDay, c.range.from, c.range.to, 'day').reverse().slice(0, limit).map((s) => ({ date: s.date, value: s.value })));
  });
  r.get('/revenue/top-units', async (req, res) => {
    const acct = req.auth!.accountId; const c = await ctxOf(db, acct, req.query);
    const limit = Math.min(Math.max(Number(req.query.limit) || 5, 1), 50);
    const rows = await db.query<any>(
      `SELECT u.id AS unit_id, u.code AS unit_code, t.name AS tenant_name, c.price_per_cycle, sum(p.amount - p.deposit_part) AS revenue
       FROM payments p JOIN contracts c ON c.account_id=p.account_id AND c.id=p.contract_id JOIN units u ON u.account_id=c.account_id AND u.id=c.unit_id
       JOIN tenants t ON t.account_id=c.account_id AND t.id=c.tenant_id
       WHERE p.account_id=$1 AND (p.at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date GROUP BY u.id, u.code, t.name, c.price_per_cycle
       HAVING sum(p.amount - p.deposit_part) > 0 ORDER BY revenue DESC LIMIT $5`, [acct, c.tz, c.range.from, c.range.to, limit]);
    res.json(rows.map((x) => ({ unitId: x.unitId, unitCode: x.unitCode, tenantName: x.tenantName, revenue: x.revenue, pricePerCycle: x.pricePerCycle })));
  });

  // ----- Chi phí, mục tiêu, lãi lỗ -----
  crud(r, db, '/expenses', { table: 'expenses', filters: ['category'], dateCol: 'at', search: ['title'], order: 'at DESC, seq DESC', json: ['recurringRule'], shape: {
    title: z.string().trim().min(1).max(200), category: z.enum(['UTILITIES', 'SALARY', 'REPAIR', 'ADS', 'RENT', 'OTHER']).default('OTHER'),
    amount: z.number().int().positive(), at: dateStr, recurringRule: z.object({ every: z.literal('MONTH') }).nullish() } });
  crud(r, db, '/sales-targets', { table: 'sales_targets', order: 'month DESC', shape: { month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), amount: z.number().int().positive() } });

  const pnl = async (req: Request, res: Response) => {
    const acct = req.auth!.accountId; const tz = await siteTimezone(db, acct);
    const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).default((await siteToday(db, acct)).slice(0, 7)).parse(req.query.month);
    const first = `${month}-01`; const last = addDays(addMonths(first, 1), -1);
    const revenue = total(await revenueByDay(db, acct, tz, first, last));
    const [e] = await db.query<{ s: number }>(
      `SELECT COALESCE(sum(amount),0) AS s FROM expenses WHERE account_id=$1 AND ((at BETWEEN $2::date AND $3::date) OR (recurring_rule->>'every'='MONTH' AND at < $2::date))`, [acct, first, last]);
    const [t] = await db.query<{ amount: number }>('SELECT amount FROM sales_targets WHERE account_id=$1 AND month=$2', [acct, month]);
    res.json({ month, revenue, expenses: e.s, profit: revenue - e.s, target: t?.amount ?? null, targetPct: t ? Math.round((revenue / t.amount) * 100) : null,
      breakEven: e.s, breakEvenPoint: e.s, breakEvenReached: revenue >= e.s, breakEvenRemaining: Math.max(0, e.s - revenue) });
  };
  r.get('/reports/pnl', pnl);

  r.get('/reports/liabilities', async (req, res) => res.json(await liabilities(db, req.auth!.accountId, await siteToday(db, req.auth!.accountId))));

  /** Dự báo chỉ là ước tính từ hợp đồng sắp hết, tỷ lệ gia hạn trước đây và người đang chờ. */
  r.get('/reports/forecast', async (req, res) => {
    const acct = req.auth!.accountId; const today = await siteToday(db, acct);
    const [h] = await db.query<any>(
      `SELECT (SELECT count(*)::int FROM contract_events WHERE account_id=$1 AND kind='RENEWED') AS renewed,
              (SELECT count(*)::int FROM contracts WHERE account_id=$1 AND status='ENDED') AS ended`, [acct]);
    const rate = h.renewed + h.ended >= 3 ? h.renewed / (h.renewed + h.ended) : 0.7; // chưa đủ lịch sử thì lấy giả định 70%
    const us = await unitStats(db, acct);
    const rentable = us.filter((r) => !NONRENT.includes(r.status)).reduce((s, r) => s + r.n, 0);
    const occupied = us.filter((r) => OCC.includes(r.status)).reduce((s, r) => s + r.n, 0);
    const [w] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM waitlist WHERE account_id=$1 AND status='WAITING'`, [acct]);
    const horizon = z.coerce.number().int().min(7).max(90).default(30).parse(req.query.days);
    const [x] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM contracts WHERE account_id=$1 AND status='ACTIVE' AND end_date BETWEEN $2::date AND ($2::date + $3::int)`, [acct, today, horizon]);
    const stay = Math.round(x.n * rate); const leave = x.n - stay;
    const filled = Math.min(w.n, leave + us.filter((r) => r.status === 'VACANT').reduce((s, r) => s + r.n, 0));
    const projected = occupied - leave + filled;
    res.json({ horizonDays: horizon, renewalRate: Math.round(rate * 100) / 100, expiring: x.n, expectedRenewals: stay, expectedLeaving: leave, waiting: w.n,
      currentOccupancyPct: rentable ? Math.round((occupied / rentable) * 100) : 0, projectedOccupancyPct: rentable ? Math.round((projected / rentable) * 100) : 0, note: 'Chỉ là ước tính.' });
  });

  r.get('/reports/:kind', async (req, res) => {
    const kind = String(req.params.kind);
    const fn = REPORTS[kind];
    if (!fn || ['contracts', 'payments'].includes(kind)) throw notFound('Báo cáo không tồn tại.');
    const acct = req.auth!.accountId; const c = await ctxOf(db, acct, req.query);
    await renderReport(res, await fn(db, acct, c), formatOf(req), `${kind}-${c.today}`);
  });

  // ----- Xuất dữ liệu -----
  const exportsT = new Table('exports', ['kind', 'format', 'status', 'content'], { paginated: true });
  const EXPORT_KINDS: Record<string, string> = { contracts: 'contracts', payments: 'payments', occupancy: 'occupancy', 'shift-recon': 'recon' };
  r.post('/exports', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(z.object({ kind: z.enum(['contracts', 'payments', 'occupancy', 'shift-recon']), format: z.enum(['csv', 'pdf']).default('csv'),
      range: z.enum(PERIODS).optional(), from: dateStr.optional(), to: dateStr.optional() }), req.body);
    const c = await ctxOf(db, acct, { range: b.range ?? 'all', from: b.from, to: b.to });
    const rep = await REPORTS[EXPORT_KINDS[b.kind]](db, acct, c);
    const content = b.format === 'csv' ? toCsv(rep.columns, rep.rows) : buildPdf(rep.title, rep.columns.map((x) => x.label), rep.rows.map((r) => rep.columns.map((x) => r[x.key] as any))).toString('base64');
    const row: any = await exportsT.insert(db, acct, { kind: b.kind, format: b.format, status: 'DONE', content });
    res.status(202).json({ id: row.id });
  });
  r.get('/exports/:id', async (req, res) => {
    const x: any = await exportsT.need(db, req.auth!.accountId, req.params.id);
    res.json({ id: x.id, kind: x.kind, format: x.format, status: x.status, downloadUrl: x.status === 'DONE' ? `/v1/exports/${x.id}/download` : null });
  });
  r.get('/exports/:id/download', async (req, res) => {
    const x: any = await exportsT.need(db, req.auth!.accountId, req.params.id);
    res.setHeader('Content-Disposition', `attachment; filename="${x.kind}.${x.format}"`);
    if (x.format === 'csv') { res.type('text/csv; charset=utf-8').send(x.content); } else { res.type('application/pdf').send(Buffer.from(x.content, 'base64')); }
  });

  void newId; void pad;
  return r;
}
