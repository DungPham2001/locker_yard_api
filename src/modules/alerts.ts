import { Router } from 'express';
import type { Db, Queryable } from '../db/driver';
import { parse, z } from '../lib/validate';
import { conflict } from '../lib/errors';
import { addDays, diffDays } from '../lib/util';
import { siteToday, siteTimezone } from '../lib/shared';
import { RULE_DEFAULTS } from './site';

export const PREF_DEFAULTS = { expiry: { enabled: true, leadDays: 7 }, hold: { enabled: true }, inspection: { enabled: true }, hideTenantName: false };
type Prefs = typeof PREF_DEFAULTS;
const GROUP_ORDER: Record<string, number> = { DUE_NOW: 0, TODAY: 1, UPCOMING: 2, DONE: 3 };

export async function loadPrefs(q: Queryable, acct: string): Promise<Prefs> {
  const [p] = await q.query<any>('SELECT prefs FROM alert_prefs WHERE account_id=$1', [acct]);
  const s = p?.prefs ?? {};
  return { expiry: { ...PREF_DEFAULTS.expiry, ...s.expiry }, hold: { ...PREF_DEFAULTS.hold, ...s.hold }, inspection: { ...PREF_DEFAULTS.inspection, ...s.inspection }, hideTenantName: s.hideTenantName ?? false };
}

/** Giờ địa phương (múi giờ cơ sở) → thời điểm UTC. */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number); const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
    .formatToParts(new Date(guess)).reduce<Record<string, number>>((a, p) => (p.type !== 'literal' ? { ...a, [p.type]: Number(p.value) } : a), {});
  const asLocal = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  return new Date(guess - (asLocal - guess));
}

interface Item { key: string; kind: string; group: string; title: string; sub: string; unitId?: string | null; contractId?: string | null; dueDate: string }

/** Danh sách thông báo do máy chủ tính từ dữ liệu hiện tại mỗi lần gọi; không có bảng thông báo để tạo/xóa. */
export async function computeAlerts(q: Queryable, acct: string) {
  const tz = await siteTimezone(q, acct);
  const today = await siteToday(q, acct);
  const rules: Record<string, any> = { ...RULE_DEFAULTS };
  for (const r of await q.query<any>('SELECT key, value FROM site_rules WHERE account_id=$1', [acct])) rules[r.key] = r.value;
  const prefs = await loadPrefs(q, acct);
  const who = (name: string) => (prefs.hideTenantName ? '' : ` · ${name}`);
  const items: Item[] = [];

  const live = await q.query<any>(
    `SELECT c.id, c.status, c.end_date, c.unit_id, u.code AS unit_code, t.name AS tenant_name FROM contracts c
     JOIN units u ON u.account_id=c.account_id AND u.id=c.unit_id JOIN tenants t ON t.account_id=c.account_id AND t.id=c.tenant_id
     WHERE c.account_id=$1 AND c.status IN ('ACTIVE','GRACE')`, [acct]);
  for (const c of live) {
    if (c.status === 'GRACE') {
      const graceEnd = addDays(c.endDate, Number(rules.graceDays));
      const left = diffDays(graceEnd, today);
      if (left <= 2) items.push({ key: `grace-end:${c.id}:${graceEnd}`, kind: 'GRACE_END', group: left <= 0 ? 'DUE_NOW' : 'UPCOMING', unitId: c.unitId, contractId: c.id, dueDate: graceEnd,
        title: left === 0 ? `${c.unitCode} · hết ân hạn hôm nay` : left < 0 ? `${c.unitCode} · quá hạn ân hạn ${-left} ngày` : `${c.unitCode} · hết ân hạn sau ${left} ngày`,
        sub: `Hợp đồng ${c.id}${who(c.tenantName)} · cần quyết định xử lý` });
    } else if (prefs.expiry.enabled) {
      const left = diffDays(c.endDate, today);
      if (left >= 0 && left <= prefs.expiry.leadDays) items.push({ key: `expiring:${c.id}:${c.endDate}`, kind: 'EXPIRING', group: left === 0 ? 'TODAY' : 'UPCOMING', unitId: c.unitId, contractId: c.id, dueDate: c.endDate,
        title: left === 0 ? `${c.unitCode} · hết hạn hôm nay` : `${c.unitCode} · còn ${left} ngày hết hạn`, sub: `Hợp đồng ${c.id}${who(c.tenantName)}` });
    }
  }

  for (const t of await q.query<any>(
    `SELECT t.id, t.start_at, u.code AS unit_code, l.name AS lead_name FROM tours t LEFT JOIN units u ON u.account_id=t.account_id AND u.id=t.unit_id
     LEFT JOIN leads l ON l.account_id=t.account_id AND l.id=t.lead_id WHERE t.account_id=$1 AND t.status='PLANNED' AND (t.start_at AT TIME ZONE $2)::date BETWEEN $3::date AND ($3::date + 1)`, [acct, tz, today])) {
    const d = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(t.startAt));
    items.push({ key: `tour:${t.id}`, kind: 'TOUR', group: d === today ? 'TODAY' : 'UPCOMING', dueDate: d, unitId: null,
      title: `Lịch xem kho${t.unitCode ? ` · ${t.unitCode}` : ''}`, sub: prefs.hideTenantName ? 'Có khách hẹn xem kho' : `${t.leadName ?? 'Khách'} hẹn xem kho` });
  }

  if (prefs.hold.enabled) {
    for (const h of await q.query<any>(
      `SELECT h.id, h.unit_id, h.expires_at, u.code FROM holds h JOIN units u ON u.account_id=h.account_id AND u.id=h.unit_id
       WHERE h.account_id=$1 AND h.status='ACTIVE' AND h.expires_at < now() + interval '24 hours'`, [acct])) {
      items.push({ key: `hold:${h.id}`, kind: 'HOLD_EXPIRING', group: 'TODAY', unitId: h.unitId, dueDate: today, title: `${h.code} · giữ chỗ sắp hết hạn`, sub: 'Liên hệ khách hoặc nhả ngăn' });
    }
  }
  if (prefs.inspection.enabled) {
    for (const i of await q.query<any>(`SELECT id, title, due_date, unit_id FROM inspections WHERE account_id=$1 AND done_at IS NULL AND due_date <= ($2::date + 3)`, [acct, today])) {
      const left = diffDays(i.dueDate, today);
      items.push({ key: `inspection:${i.id}`, kind: 'INSPECTION_DUE', group: left < 0 ? 'DUE_NOW' : left === 0 ? 'TODAY' : 'UPCOMING', unitId: i.unitId, dueDate: i.dueDate, title: i.title, sub: left < 0 ? `Trễ ${-left} ngày` : 'Kiểm tra định kỳ' });
    }
  }
  for (const c of await q.query<any>(
    `SELECT c.id, c.unit_id, u.code, sum(CASE WHEN e.kind='IN' THEN e.amount ELSE -e.amount END) AS held FROM contracts c
     JOIN deposit_entries e ON e.account_id=c.account_id AND e.contract_id=c.id JOIN units u ON u.account_id=c.account_id AND u.id=c.unit_id
     WHERE c.account_id=$1 AND c.status='ENDED' GROUP BY c.id, c.unit_id, u.code HAVING sum(CASE WHEN e.kind='IN' THEN e.amount ELSE -e.amount END) > 0`, [acct])) {
    items.push({ key: `deposit:${c.id}`, kind: 'DEPOSIT_TO_REFUND', group: 'DUE_NOW', unitId: c.unitId, contractId: c.id, dueDate: today, title: `${c.code} · còn cọc cần hoàn`, sub: `Hợp đồng ${c.id} · ${Number(c.held).toLocaleString('vi-VN')}đ` });
  }
  for (const w of await q.query<any>(
    `SELECT u.id AS unit_id, u.code, w.lead_id FROM units u JOIN LATERAL (SELECT lead_id FROM waitlist w WHERE w.account_id=u.account_id AND w.size_id=u.size_id AND w.status='WAITING' ORDER BY w.seq LIMIT 1) w ON true
     WHERE u.account_id=$1 AND u.status='VACANT'`, [acct])) {
    items.push({ key: `waitlist:${w.unitId}:${w.leadId}`, kind: 'WAITLIST_MATCH', group: 'TODAY', unitId: w.unitId, dueDate: today, title: `${w.code} · có khách đang chờ cỡ này`, sub: 'Liên hệ người đầu danh sách chờ' });
  }
  const [sh] = await q.query<any>(`SELECT id, opened_at FROM shifts WHERE account_id=$1 AND closed_at IS NULL AND (opened_at AT TIME ZONE $2)::date < $3::date`, [acct, tz, today]);
  if (sh) items.push({ key: `shift:${sh.id}`, kind: 'SHIFT', group: 'DUE_NOW', dueDate: today, title: 'Ca làm việc chưa đóng từ hôm trước', sub: 'Đếm tiền và đóng ca' });

  for (const u of await q.query<any>(`SELECT id, code FROM units WHERE account_id=$1 AND status='VACANT' AND status_since < now() - ($2 || ' days')::interval`, [acct, String(rules.longVacantDays)])) {
    items.push({ key: `long-vacant:${u.id}`, kind: 'LONG_VACANT', group: 'UPCOMING', unitId: u.id, dueDate: today, title: `${u.code} · trống lâu`, sub: `Trống quá ${rules.longVacantDays} ngày, cân nhắc ưu đãi` });
  }
  for (const u of await q.query<any>(
    `SELECT u.id, u.code FROM units u JOIN contracts c ON c.account_id=u.account_id AND c.unit_id=u.id AND c.status IN ('ACTIVE','GRACE')
     WHERE u.account_id=$1 AND COALESCE(c.activated_at, c.created_at) < now() - ($2 || ' days')::interval
       AND NOT EXISTS (SELECT 1 FROM access_logs a WHERE a.account_id=u.account_id AND a.unit_id=u.id AND a.in_at >= now() - ($2 || ' days')::interval)`, [acct, String(rules.noAccessDays)])) {
    items.push({ key: `no-access:${u.id}`, kind: 'NO_ACCESS', group: 'UPCOMING', unitId: u.id, dueDate: today, title: `${u.code} · lâu không ra vào`, sub: `Không có lượt ra vào ${rules.noAccessDays} ngày` });
  }
  for (const s of await q.query<any>(
    `SELECT i.id, i.name, i.min_qty, COALESCE(sum(m.qty),0) AS stock FROM stock_items i LEFT JOIN stock_movements m ON m.account_id=i.account_id AND m.item_id=i.id
     WHERE i.account_id=$1 GROUP BY i.account_id, i.id HAVING COALESCE(sum(m.qty),0) < i.min_qty`, [acct])) {
    items.push({ key: `low-stock:${s.id}`, kind: 'LOW_STOCK', group: 'TODAY', dueDate: today, title: `${s.name} · sắp hết hàng`, sub: `Còn ${s.stock}, tối thiểu ${s.minQty}` });
  }

  // Trạng thái xem/hoãn/xong lưu ở máy chủ để dùng chung giữa các máy.
  const st = new Map((await q.query<any>('SELECT * FROM alert_state WHERE account_id=$1', [acct])).map((s) => [s.key, s]));
  const now = Date.now();
  const out = items.flatMap((i) => {
    const s = st.get(i.key);
    if (s?.snoozedUntil && new Date(s.snoozedUntil).getTime() > now && !s.doneAt) return [];
    return [{ ...i, group: s?.doneAt ? 'DONE' : i.group, snoozedCount: s?.snoozeCount ?? 0, seenAt: s?.seenAt ?? null }];
  }).sort((a, b) => GROUP_ORDER[a.group] - GROUP_ORDER[b.group] || a.dueDate.localeCompare(b.dueDate));
  return { unseen: out.filter((i) => i.group !== 'DONE' && !i.seenAt).length, items: out };
}

export function alertsRouter(db: Db) {
  const r = Router();

  r.get('/alerts/prefs', async (req, res) => res.json(await loadPrefs(db, req.auth!.accountId)));
  r.patch('/alerts/prefs', async (req, res) => {
    const acct = req.auth!.accountId;
    const b = parse(z.object({
      expiry: z.object({ enabled: z.boolean().optional(), leadDays: z.number().int().min(1).max(60).optional() }).optional(),
      hold: z.object({ enabled: z.boolean().optional() }).optional(), inspection: z.object({ enabled: z.boolean().optional() }).optional(), hideTenantName: z.boolean().optional(),
    }), req.body);
    const cur = await loadPrefs(db, acct);
    const next = { expiry: { ...cur.expiry, ...b.expiry }, hold: { ...cur.hold, ...b.hold }, inspection: { ...cur.inspection, ...b.inspection }, hideTenantName: b.hideTenantName ?? cur.hideTenantName };
    await db.query(`INSERT INTO alert_prefs (account_id, prefs) VALUES ($1,$2::jsonb) ON CONFLICT (account_id) DO UPDATE SET prefs=EXCLUDED.prefs`, [acct, JSON.stringify(next)]);
    res.json(next);
  });

  r.get('/alerts', async (req, res) => {
    const qs = req.query as Record<string, string | undefined>;
    const { unseen, items } = await computeAlerts(db, req.auth!.accountId);
    const filtered = items.filter((i) => (!qs.kind || i.kind === qs.kind) && (!qs.from || i.dueDate >= qs.from) && (!qs.to || i.dueDate <= qs.to));
    res.json({ unseen, items: filtered });
  });

  const keyOf = (req: any) => z.string().min(1).max(200).parse(req.params.key);
  r.post('/alerts/:key/seen', async (req, res) => {
    await db.query(`INSERT INTO alert_state (account_id, key, seen_at) VALUES ($1,$2,now()) ON CONFLICT (account_id, key) DO UPDATE SET seen_at = COALESCE(alert_state.seen_at, now())`, [req.auth!.accountId, keyOf(req)]);
    res.json({ key: keyOf(req), seen: true });
  });
  r.post('/alerts/:key/done', async (req, res) => {
    await db.query(`INSERT INTO alert_state (account_id, key, seen_at, done_at) VALUES ($1,$2,now(),now()) ON CONFLICT (account_id, key) DO UPDATE SET done_at = now(), seen_at = COALESCE(alert_state.seen_at, now())`, [req.auth!.accountId, keyOf(req)]);
    res.json({ key: keyOf(req), done: true });
  });
  /** Hoãn 1 giờ hoặc đến 07:00 sáng mai (giờ cơ sở); tối đa 3 lần/việc. */
  r.post('/alerts/:key/snooze', async (req, res) => {
    const acct = req.auth!.accountId; const key = keyOf(req);
    const { until } = parse(z.object({ until: z.enum(['1h', 'tomorrow']) }), req.body);
    const out = await db.tx(async (q) => {
      await q.query(`INSERT INTO alert_state (account_id, key) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [acct, key]);
      const [s] = await q.query<any>('SELECT * FROM alert_state WHERE account_id=$1 AND key=$2 FOR UPDATE', [acct, key]);
      if (s.snoozeCount >= 3) throw conflict('SNOOZE_LIMIT', 'Mỗi việc chỉ được hoãn tối đa 3 lần.');
      const when = until === '1h' ? new Date(Date.now() + 3_600_000) : zonedToUtc(addDays(await siteToday(q, acct), 1), '07:00', await siteTimezone(q, acct));
      await q.query('UPDATE alert_state SET snoozed_until=$3, snooze_count=snooze_count+1 WHERE account_id=$1 AND key=$2', [acct, key, when]);
      return { key, snoozedUntil: when.toISOString(), snoozedCount: s.snoozeCount + 1 };
    });
    res.json(out);
  });
  return r;
}
