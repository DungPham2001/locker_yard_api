/**
 * Identity comes only from the access token; the session is re-read on every request. After authentication the rest of
 * the request runs inside the account's tenant context (`accountId` never comes from the client).
 */
const { Session } = require('../models');
const { verifyAccess } = require('../services/tokens');
const tenant = require('../lib/tenant');
const jobs = require('../services/jobs');
const { wrap } = require('../lib/router');
const { unauthenticated } = require('../lib/errors');

const TOUCH_MS = 60 * 1000;

const authenticate = wrap(async (req, _res, next) => {
  const m = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '');
  if (!m) throw unauthenticated();
  const claims = verifyAccess(m[1]);
  const s = await Session.findById(claims.sid).lean();
  if (!s || s.accountId !== claims.sub || s.revokedAt || s.expiresAt <= new Date()) throw unauthenticated('UNAUTHENTICATED', 'Phiên đã hết hạn hoặc bị thu hồi.');
  if (Date.now() - new Date(s.lastSeenAt).getTime() > TOUCH_MS) Session.updateOne({ _id: s._id }, { $set: { lastSeenAt: new Date() } }).catch(() => {});
  req.auth = { accountId: claims.sub, sessionId: claims.sid };
  await new Promise((resolve, reject) => {
    tenant.run(claims.sub, async () => {
      try {
        await jobs.sweepSoon(claims.sub); // hold expiry / contract period end, throttled, so no minute-level cron is needed
        next();
        resolve();
      } catch (e) { reject(e); }
    });
  });
});

module.exports = { authenticate };
