/** Real deletion (no soft delete) of an account and everything it owns. Used by the app and by the public web form. */
const models = require('../models');
const tenant = require('../lib/tenant');
const password = require('../lib/password');
const attempts = require('../lib/attempts');
const { AppError } = require('../lib/errors');

const invalid = () => new AppError(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng.');

async function wipe(accountId) {
  await tenant.unscoped(async () => {
    for (const name of models.names) {
      const M = models[name];
      if (models.SHARED.has(M.collection.name)) continue;
      await M.deleteMany({ accountId });
    }
    await models.Session.deleteMany({ accountId });
    await models.PasswordReset.deleteMany({ accountId });
    await models.Receipt.deleteMany({ _id: { $regex: `^idem\\|${accountId}\\|` } });
    await models.Counter.deleteMany({ accountId });
    await models.Account.deleteOne({ _id: accountId });
  });
}

/** Email + password (web form / POST /v1/auth/delete-account). Failed attempts are counted per email. */
async function deleteByCredentials({ email, password: plain }) {
  const e = String(email || '').trim().toLowerCase();
  await attempts.assertNotLocked('login', e);
  const acc = await models.Account.findOne({ emailLower: e }).lean();
  const ok = await password.verify(plain, acc?.passwordHash);
  if (!acc || !ok) { await attempts.recordFailure('login', e); throw invalid(); }
  await attempts.clearFailures('login', e);
  await wipe(acc._id);
}

module.exports = { wipe, deleteByCredentials, invalid };
