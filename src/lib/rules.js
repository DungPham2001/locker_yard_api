const { SiteRule } = require('../models');
const tenant = require('./tenant');

const RULE_DEFAULTS = {
  graceDays: 7, holdMaxDays: 7, lateFeeRule: { type: 'NONE', amount: 0 },
  expiryNoticeDays: 7, longVacantDays: 30, noAccessDays: 90,
};
/** Rules with defaults filled in (one read per request). */
const loadRules = () => tenant.memo('rules', async () => {
  const rows = await SiteRule.find({}).lean();
  const out = { ...RULE_DEFAULTS };
  for (const r of rows) out[r.key] = r.value;
  return out;
});


module.exports = { loadRules, RULE_DEFAULTS };
