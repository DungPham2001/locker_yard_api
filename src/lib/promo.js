const { Promotion } = require('../models');
const { unprocessable } = require('./errors');

/**
 * Promotion kinds: PCT_FIRST value% off the first period; PCT_ALL value% off all periods; FIXED value VND off;
 * FREE_PERIODS `value` free periods when paying >= minPeriods; PREPAY_PCT value% off when paying >= minPeriods ahead.
 */
const PROMO_KINDS = ['PCT_FIRST', 'PCT_ALL', 'FIXED', 'FREE_PERIODS', 'PREPAY_PCT'];

function promoDiscount(p, periods, price) {
  const total = periods * price;
  let d = 0;
  switch (p.kind) {
    case 'PCT_FIRST': d = Math.round((price * p.value) / 100); break;
    case 'PCT_ALL': d = Math.round((total * p.value) / 100); break;
    case 'FIXED': d = p.value; break;
    case 'FREE_PERIODS': d = periods >= (p.minPeriods || 0) ? Math.min(periods, p.value) * price : 0; break;
    case 'PREPAY_PCT': d = periods >= (p.minPeriods || 0) ? Math.round((total * p.value) / 100) : 0; break;
    default: d = 0;
  }
  return Math.max(0, Math.min(d, total));
}

const promoActive = (p, today) =>
  (!p.validFrom || p.validFrom <= today) && (!p.validTo || p.validTo >= today) && (p.maxUses == null || (p.usedCount || 0) < p.maxUses);

async function loadPromo(code, today) {
  const p = await Promotion.findOne({ code: String(code).toUpperCase() }).lean();
  if (!p || !promoActive(p, today)) throw unprocessable('PROMOTION_INVALID', 'Mã ưu đãi không hợp lệ hoặc đã hết hạn/hết lượt.');
  return p;
}

/** Automatic offer when paying several periods ahead (renewal): the program with the biggest discount. */
async function bestPrepayPromo(periods, price, today) {
  const ps = await Promotion.find({ kind: { $in: ['FREE_PERIODS', 'PREPAY_PCT'] } }).lean();
  let best = { promo: null, discount: 0 };
  for (const p of ps) {
    if (!promoActive(p, today)) continue;
    const d = promoDiscount(p, periods, price);
    if (d > best.discount) best = { promo: p, discount: d };
  }
  return best;
}

function lateFeeFor(rule, daysLate) {
  if (daysLate <= 0 || !rule || rule.type === 'NONE') return 0;
  return rule.type === 'PER_DAY' ? rule.amount * daysLate : rule.amount;
}

module.exports = { PROMO_KINDS, promoDiscount, promoActive, loadPromo, bestPrepayPromo, lateFeeFor };
