/**
 * Server-side periodic work (the app has no background tasks, no push): release expired holds to VACANT and move ACTIVE
 * contracts past their end date to GRACE (per site timezone). Serverless friendly: `sweepSoon` runs it for one account at
 * most once a minute from the auth middleware; `run` does every account (GET/POST /v1/jobs/run for a cron).
 */
const { Hold, Contract, Unit, Site } = require('../models');
const tenant = require('../lib/tenant');
const { withTx } = require('../lib/tx');
const { logUnitStatus, contractEvent, siteToday } = require('../lib/shared');

const SWEEP_EVERY_MS = 60 * 1000;
const lastSweep = new Map();

async function sweepAccount() {
  const now = new Date();
  const holds = await Hold.find({ status: 'ACTIVE', expiresAt: { $lt: now } }).lean();
  for (const h of holds) {
    await withTx(async () => {
      const u = await Hold.findOneAndUpdate({ _id: h._id, status: 'ACTIVE' }, { $set: { status: 'EXPIRED', active: false } });
      if (!u) return;
      const unit = await Unit.findById(h.unitId).lean();
      if (unit?.status === 'HELD') await logUnitStatus(h.unitId, 'HELD', 'VACANT', 'HOLD_EXPIRED', h._id);
    });
  }
  const today = await siteToday();
  const cs = await Contract.find({ status: 'ACTIVE', endDate: { $lt: today } }).lean();
  for (const c of cs) {
    await withTx(async () => {
      const u = await Contract.findOneAndUpdate({ _id: c._id, status: 'ACTIVE' }, { $set: { status: 'GRACE' } });
      if (!u) return;
      const unit = await Unit.findById(c.unitId).lean();
      if (unit?.status === 'RENTED') await logUnitStatus(c.unitId, 'RENTED', 'GRACE', 'PERIOD_ENDED', c._id);
      await contractEvent(c._id, 'GRACE', 'Hết kỳ, chuyển sang ân hạn');
    });
  }
  return { expiredHolds: holds.length, toGrace: cs.length };
}

/** Call inside `tenant.run(accountId, ...)`. Never throws: a failed sweep must not break the user's request. */
async function sweepSoon(accountId) {
  const last = lastSweep.get(accountId) || 0;
  if (Date.now() - last < SWEEP_EVERY_MS) return;
  lastSweep.set(accountId, Date.now());
  try { await sweepAccount(); } catch (e) { console.error('[jobs] sweep failed', e.message); }
}

async function run() {
  const sites = await tenant.unscoped(() => Site.find({}, { accountId: 1 }).lean());
  let expiredHolds = 0;
  let toGrace = 0;
  for (const s of sites) {
    const out = await tenant.run(s.accountId, () => sweepAccount());
    expiredHolds += out.expiredHolds;
    toGrace += out.toGrace;
  }
  return { accounts: sites.length, expiredHolds, toGrace };
}

module.exports = { run, sweepSoon, sweepAccount, _reset: () => lastSweep.clear() };
