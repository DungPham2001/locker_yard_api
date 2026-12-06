/** Calendar-date arithmetic on `YYYY-MM-DD` strings (UTC based so the server timezone never shifts a date). */
const { addDays } = require('./time');

const toUtc = (d) => { const [y, m, day] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, day)); };
const fmt = (dt) => dt.toISOString().slice(0, 10);

/** Add months, clamping to the month end (31/01 + 1 month = 28/02). */
function addMonths(d, n) {
  const [y, m, day] = d.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return fmt(target);
}
/** a - b in days (note: opposite sign of time.diffDays(a, b) = b - a). */
const daysBetween = (a, b) => Math.round((toUtc(a).getTime() - toUtc(b).getTime()) / 86400000);

/** Last day of period k (k >= 1) counted from `start`; counted from the contract start so months do not drift. */
function periodEnd(start, cycle, k = 1) {
  if (cycle === 'WEEK') return addDays(start, 7 * k - 1);
  return addDays(addMonths(start, (cycle === 'MONTH' ? 1 : 3) * k), -1);
}
const pad = (n, w = 2) => String(n).padStart(w, '0');

module.exports = { addDays, addMonths, daysBetween, periodEnd, pad };
