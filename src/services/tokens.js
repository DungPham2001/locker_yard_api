/**
 * Sessions and tokens. Access token: JWT HS256 (2 h; claims sub = account, sid = session), never trusted alone:
 * every request re-reads the session, so logout, password reset and device removal take effect at once.
 * Refresh token: "<sessionId>.<random>", only its sha256 is stored, rotated on every use; reuse of an old one revokes the session.
 */
const jwt = require('jsonwebtoken');
const config = require('../config');
const { Session } = require('../models');
const { uuid, sha256, randomToken } = require('../lib/util');
const { unauthenticated } = require('../lib/errors');

const S = config.session;

const signAccess = (accountId, sessionId) =>
  jwt.sign({ sub: accountId, sid: sessionId }, config.jwt.secret, {
    algorithm: 'HS256', expiresIn: S.accessTtlSec, issuer: config.jwt.issuer, audience: config.jwt.audience,
  });

const bundle = (accountId, sessionId, refreshToken) => ({
  accessToken: signAccess(accountId, sessionId), refreshToken, expiresIn: S.accessTtlSec,
});

async function openSession(accountId, deviceName = '') {
  const _id = uuid();
  const refreshToken = `${_id}.${randomToken(32)}`;
  const now = new Date();
  const expireAt = new Date(now.getTime() + S.refreshTtlSec * 1000);
  await Session.create({ _id, accountId, name: String(deviceName).slice(0, 120), refreshHash: sha256(refreshToken), prevRefreshHash: null, lastSeenAt: now, expiresAt: expireAt, expireAt: new Date(expireAt.getTime() + 7 * 86400000) });
  const active = await Session.find({ accountId, revokedAt: null, expiresAt: { $gt: now } }).sort({ lastSeenAt: -1 }).select('_id').lean();
  const extra = active.slice(S.maxPerAccount).map((x) => x._id);
  if (extra.length) await Session.updateMany({ _id: { $in: extra } }, { $set: { revokedAt: now } });
  return bundle(accountId, _id, refreshToken);
}

async function refresh(refreshToken) {
  const raw = typeof refreshToken === 'string' ? refreshToken : '';
  const sessionId = raw.split('.')[0];
  if (!sessionId || !raw.includes('.')) throw unauthenticated();
  const hash = sha256(raw);
  const now = new Date();
  const s = await Session.findById(sessionId).lean();
  if (!s || s.revokedAt || s.expiresAt <= now) throw unauthenticated();
  if (s.prevRefreshHash && hash === s.prevRefreshHash) {
    await Session.updateOne({ _id: sessionId }, { $set: { revokedAt: now } }); // old token reused: stolen? revoke the session
    throw unauthenticated('UNAUTHENTICATED', 'Refresh token đã bị dùng lại, phiên bị thu hồi.');
  }
  if (hash !== s.refreshHash) throw unauthenticated();
  const next = `${sessionId}.${randomToken(32)}`;
  const upd = await Session.findOneAndUpdate({ _id: sessionId, refreshHash: hash, revokedAt: null },
    { $set: { refreshHash: sha256(next), prevRefreshHash: hash, lastSeenAt: now } }, { new: true }).lean();
  if (!upd) throw unauthenticated();
  return bundle(s.accountId, sessionId, next);
}

function verifyAccess(token) {
  try {
    return jwt.verify(token, config.jwt.secret, { algorithms: ['HS256'], issuer: config.jwt.issuer, audience: config.jwt.audience });
  } catch (e) {
    throw unauthenticated(e?.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ.');
  }
}

const revoke = (filter) => Session.updateMany({ ...filter, revokedAt: null }, { $set: { revokedAt: new Date() } });

module.exports = { openSession, refresh, verifyAccess, revoke };
