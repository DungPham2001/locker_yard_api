const mongoose = require('mongoose');
const tenant = require('./tenant');

const noTransactions = (err) => err?.code === 20 || /replica set|Transaction numbers are only allowed/i.test(err?.message || '');

/**
 * Runs `fn()` in one MongoDB transaction. Every query/save done inside (any model, via the tenant plugin) joins it,
 * so services do not pass sessions around. The callback may be retried on transient errors (write conflicts), so keep
 * it free of side effects outside the DB. On a standalone mongod without transactions it falls back to plain writes
 * (the unique indexes still reject double rentals; `lock()` below then only gives per-document atomicity).
 */
let supported = null; // probed once: transactions need a replica set or mongos
async function probe() {
  if (supported !== null) return supported;
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    supported = Boolean(hello.setName || hello.msg === 'isdbgrid');
  } catch {
    supported = true;
  }
  return supported;
}

async function withTx(fn) {
  if (tenant.session()) return fn(); // nested: join the outer transaction
  if (!(await probe())) return fn();
  const session = await mongoose.startSession();
  try {
    try {
      let result;
      await session.withTransaction(async () => {
        tenant.setSession(session);
        try {
          result = await fn();
        } finally {
          tenant.setSession(null);
        }
      }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
      return result;
    } catch (err) {
      if (noTransactions(err)) return await fn();
      throw err;
    }
  } finally {
    await session.endSession();
  }
}

/**
 * Replacement for `SELECT ... FOR UPDATE`: a write to the document makes two concurrent transactions conflict, the
 * loser is retried by `withTx` and re-reads the new state (so only one of two renters of a unit wins).
 */
async function lock(Model, filter) {
  return Model.findOneAndUpdate(filter, { $inc: { lockVersion: 1 } }, { new: true }).lean();
}

module.exports = { withTx, lock };
