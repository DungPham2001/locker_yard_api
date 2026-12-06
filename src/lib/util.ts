import crypto from 'node:crypto';

export const newId = () => crypto.randomUUID();
export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

/** Bỏ dấu tiếng Việt + hạ chữ thường, dùng cho tìm kiếm không dấu. */
export const unaccent = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();

// ---------- Ngày (chuỗi YYYY-MM-DD, tính theo UTC để không lệch múi giờ máy chủ) ----------
const toUtc = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day));
};
const fmt = (dt: Date) => dt.toISOString().slice(0, 10);

export const addDays = (d: string, n: number) => {
  const dt = toUtc(d);
  dt.setUTCDate(dt.getUTCDate() + n);
  return fmt(dt);
};
/** Cộng tháng, dồn về cuối tháng nếu ngày không tồn tại (31/01 + 1 tháng = 28/02). */
export const addMonths = (d: string, n: number) => {
  const [y, m, day] = d.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return fmt(target);
};
export const diffDays = (a: string, b: string) => Math.round((toUtc(a).getTime() - toUtc(b).getTime()) / 86_400_000);

export function todayIn(tz: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export type Cycle = 'WEEK' | 'MONTH' | 'QUARTER';
/** Ngày cuối của kỳ thứ `k` (k ≥ 1) tính từ `start`; tính từ ngày bắt đầu hợp đồng để không bị lệch tháng. */
export function periodEnd(start: string, cycle: Cycle, k = 1): string {
  if (cycle === 'WEEK') return addDays(start, 7 * k - 1);
  return addDays(addMonths(start, (cycle === 'MONTH' ? 1 : 3) * k), -1);
}

export const pad = (n: number, w = 2) => String(n).padStart(w, '0');
