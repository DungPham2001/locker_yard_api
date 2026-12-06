import type { Queryable } from '../db/driver';
import { unprocessable } from './errors';

export type Promo = { id: string; code: string; kind: string; value: number; minPeriods: number; validFrom: string | null; validTo: string | null; maxUses: number | null; usedCount: number };

/**
 * Loại ưu đãi:
 *  PCT_FIRST   giảm value% kỳ đầu · PCT_ALL giảm value% toàn bộ số kỳ · FIXED giảm value đồng
 *  FREE_PERIODS tặng value kỳ khi trả từ minPeriods kỳ · PREPAY_PCT giảm value% khi trả trước từ minPeriods kỳ
 */
export const PROMO_KINDS = ['PCT_FIRST', 'PCT_ALL', 'FIXED', 'FREE_PERIODS', 'PREPAY_PCT'] as const;

export function promoDiscount(p: Promo, periods: number, price: number): number {
  const total = periods * price;
  let d = 0;
  switch (p.kind) {
    case 'PCT_FIRST': d = Math.round((price * p.value) / 100); break;
    case 'PCT_ALL': d = Math.round((total * p.value) / 100); break;
    case 'FIXED': d = p.value; break;
    case 'FREE_PERIODS': d = periods >= p.minPeriods ? Math.min(periods, p.value) * price : 0; break;
    case 'PREPAY_PCT': d = periods >= p.minPeriods ? Math.round((total * p.value) / 100) : 0; break;
  }
  return Math.max(0, Math.min(d, total));
}

export const promoActive = (p: Promo, today: string) =>
  (!p.validFrom || p.validFrom <= today) && (!p.validTo || p.validTo >= today) && (p.maxUses == null || p.usedCount < p.maxUses);

export async function loadPromo(q: Queryable, acct: string, code: string, today: string): Promise<Promo> {
  const [p] = await q.query<Promo>('SELECT * FROM promotions WHERE account_id=$1 AND code=$2', [acct, code.toUpperCase()]);
  if (!p || !promoActive(p, today)) throw unprocessable('PROMOTION_INVALID', 'Mã ưu đãi không hợp lệ hoặc đã hết hạn/hết lượt.');
  return p;
}

/** Ưu đãi tự áp khi trả trước nhiều kỳ (gia hạn): chọn chương trình giảm nhiều nhất. */
export async function bestPrepayPromo(q: Queryable, acct: string, periods: number, price: number, today: string) {
  const ps = await q.query<Promo>(`SELECT * FROM promotions WHERE account_id=$1 AND kind IN ('FREE_PERIODS','PREPAY_PCT')`, [acct]);
  let best: { promo: Promo | null; discount: number } = { promo: null, discount: 0 };
  for (const p of ps) {
    if (!promoActive(p, today)) continue;
    const d = promoDiscount(p, periods, price);
    if (d > best.discount) best = { promo: p, discount: d };
  }
  return best;
}

export function lateFeeFor(rule: any, daysLate: number): number {
  if (daysLate <= 0 || !rule || rule.type === 'NONE') return 0;
  return rule.type === 'PER_DAY' ? rule.amount * daysLate : rule.amount;
}
