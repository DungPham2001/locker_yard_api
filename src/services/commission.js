const { CommissionRule, CommissionEntry } = require('../models');
const { uuid } = require('../lib/util');

/** Commission: earned once when a contract becomes active and the first period is fully collected. */
async function earnCommission(c, rentAmount) {
  if (!c.staffId || rentAmount <= 0) return;
  const rule = await CommissionRule.findOne({ active: true }).sort({ createdAt: -1, _id: -1 }).lean();
  if (!rule) return;
  await CommissionEntry.create({ _id: uuid(), contractId: c.code, staffId: c.staffId, ruleId: rule._id, amount: Math.round((rentAmount * Number(rule.ratePct)) / 100), kind: 'EARN' });
}

/** Returning the unit within `clawbackDays` of activation writes a negative entry (the ledger is append-only). */
async function clawbackCommission(contractCode, activatedAt) {
  if (!activatedAt) return;
  const entries = await CommissionEntry.find({ contractId: contractCode }).lean();
  const earns = entries.filter((e) => e.kind === 'EARN'
    && !entries.some((x) => x.kind === 'CLAWBACK' && x.ruleId === e.ruleId && x.staffId === e.staffId));
  const days = (Date.now() - new Date(activatedAt).getTime()) / 86400000;
  for (const e of earns) {
    const rule = e.ruleId ? await CommissionRule.findById(e.ruleId).lean() : null;
    if (days <= (rule?.clawbackDays ?? 0)) {
      await CommissionEntry.create({ _id: uuid(), contractId: contractCode, staffId: e.staffId, ruleId: e.ruleId, amount: -e.amount, kind: 'CLAWBACK' });
    }
  }
}

module.exports = { earnCommission, clawbackCommission };
