const tenant = require('./tenant');
const config = require('../config');
const { AdminAction, Counter, Site, Unit, UnitStatusLog, ContractEvent } = require('../models');
const { todayIn, sid } = require('./util');

const audit = (action, entity, entityId, oldValue, newValue) =>
  AdminAction.create({ action, entity, entityId: entityId ?? null, oldValue: oldValue ?? null, newValue: newValue ?? null });

/**
 * Reserves `count` consecutive numbers per account and name and returns the first (contract code HD1001, unit seq...).
 * First number is `start`. Joins the running transaction, so a rolled back call gives the numbers back.
 */
async function nextSeq(name, start = 1, count = 1) {
  const acct = tenant.current();
  const _id = `${acct}|${name}`;
  const opts = { session: tenant.session() || undefined };
  await Counter.updateOne({ _id }, { $setOnInsert: { accountId: acct, name, value: start - 1 } }, { upsert: true, ...opts }).catch((e) => { if (e.code !== 11000) throw e; });
  const doc = await Counter.findOneAndUpdate({ _id }, { $inc: { value: count } }, { new: true, ...opts }).lean();
  return doc.value - count + 1;
}

const getSite = () => tenant.memo('site', () => Site.findOne({}).lean());
const siteTimezone = async () => (await getSite())?.timezone || config.timezone;
const siteToday = async () => todayIn(await siteTimezone());

/** Moves a unit to `to` and keeps the status history. */
async function logUnitStatus(unitId, from, to, reason = '', ref = null) {
  await UnitStatusLog.create({ _id: sid(), unitId, fromStatus: from, toStatus: to, reason, ref, at: new Date() });
  await Unit.updateOne({ _id: unitId }, { $set: { status: to, statusSince: new Date() } });
}

const contractEvent = (contractId, kind, text) => ContractEvent.create({ _id: sid(), contractId, kind, text, at: new Date() });

module.exports = { audit, nextSeq, getSite, siteTimezone, siteToday, logUnitStatus, contractEvent };
