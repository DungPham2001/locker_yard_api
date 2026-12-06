/**
 * `Idempotency-Key` is REQUIRED on every ledger-writing POST (doc §1): contract create/activate/renew/move/end, payments,
 * refunds, sales, shifts... Same key + same request returns the stored response (header `Idempotent-Replayed`);
 * the same key for another request is 422 IDEMPOTENCY_KEY_REUSED; a retry while the first call still runs is
 * 409 REQUEST_IN_PROGRESS. A failed call leaves no trace so the app may retry with the same key. Receipts live 48 h.
 */
const { Receipt } = require('../models');
const tenant = require('./tenant');
const { sha256 } = require('./util');
const { AppError } = require('./errors');
const { wrap } = require('./router');

const TTL_MS = 48 * 3600 * 1000;
const STALE_PENDING_MS = 2 * 60 * 1000;

async function run(req, fn) {
  const raw = req.get('idempotency-key');
  if (!raw || raw.length > 128) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Thiếu header Idempotency-Key.');
  const _id = `idem|${tenant.current()}|${sha256(raw)}`;
  const fingerprint = sha256(`${req.method} ${(req.baseUrl || '') + req.path} ${JSON.stringify(req.body || {})}`);
  const now = Date.now();
  try {
    await Receipt.create({ _id, state: 'pending', fingerprint, at: now, expireAt: new Date(now + TTL_MS) });
  } catch (err) {
    if (err.code !== 11000) throw err;
    const prior = await Receipt.findById(_id).lean();
    if (!prior) return run(req, fn);
    if (prior.fingerprint !== fingerprint) throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key đã dùng cho request khác.');
    if (prior.state === 'done') return { status: prior.status, body: prior.body, replay: true };
    if (now - (prior.at || 0) < STALE_PENDING_MS) throw new AppError(409, 'REQUEST_IN_PROGRESS', 'Request cùng khóa đang được xử lý.');
    await Receipt.deleteOne({ _id, state: 'pending' });
    return run(req, fn);
  }
  try {
    const out = await fn();
    const status = out.status || 200;
    await Receipt.updateOne({ _id }, { $set: { state: 'done', status, body: out.body ?? null } });
    return { status, body: out.body, replay: false };
  } catch (err) {
    await Receipt.deleteOne({ _id }).catch(() => {});
    throw err;
  }
}

/** Express handler: `fn(req)` resolves to `{ status?, body }`. */
const idempotent = (fn) => wrap(async (req, res) => {
  const out = await run(req, () => fn(req));
  if (out.replay) res.set('Idempotent-Replayed', 'true');
  res.status(out.status).json(out.body);
});

module.exports = { idempotent };
