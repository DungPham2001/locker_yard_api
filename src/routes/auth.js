const crypto = require('node:crypto');
const { Router } = require('../lib/router');
const config = require('../config');
const { Account, Site, PasswordReset, Session } = require('../models');
const tokens = require('../services/tokens');
const accounts = require('../services/accounts');
const mailer = require('../lib/mailer');
const password = require('../lib/password');
const attempts = require('../lib/attempts');
const tenant = require('../lib/tenant');
const { parse, z } = require('../lib/validate');
const { AppError, conflict, notFound, badRequest } = require('../lib/errors');
const { uuid, sha256, normalizePhone } = require('../lib/util');
const { authenticate } = require('../middleware/auth');

const passwordSchema = z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự').max(128)
  .refine((p) => /[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p), 'Mật khẩu cần chữ hoa, chữ thường và số');
const emailSchema = z.string().trim().toLowerCase().email().max(254);
const invalidCreds = () => new AppError(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng.');
const deviceOf = (req, given) => String(given ?? req.get('user-agent') ?? '').slice(0, 120);

const view = (a) => ({
  id: a._id, email: a.email, displayName: a.displayName, phone: a.phone || '', language: a.language || 'vi',
  mustChangePassword: !!a.mustChangePassword, createdAt: a.createdAt,
});

const auth = Router();

auth.post('/register', async (req, res) => {
  const b = parse(z.object({
    email: emailSchema, password: passwordSchema, displayName: z.string().trim().min(1).max(100),
    phone: z.string().trim().max(30).default(''), deviceName: z.string().max(120).optional(), language: z.enum(['vi', 'en']).optional(),
  }), req.body);
  const _id = uuid();
  try {
    await Account.create({ _id, email: b.email, emailLower: b.email, name: b.displayName, displayName: b.displayName, phone: b.phone, language: b.language || 'vi', passwordHash: await password.hash(b.password), mustChangePassword: false });
  } catch (e) {
    if (e.code === 11000) throw conflict('EMAIL_TAKEN', 'Email đã được đăng ký.');
    throw e;
  }
  await tenant.run(_id, () => Site.create({ _id: uuid(), name: '', address: '', phone: '', openFrom: '07:00', openTo: '21:00', timezone: config.timezone, totalAreaCm2: 0 }));
  res.status(201).json({ ...(await tokens.openSession(_id, deviceOf(req, b.deviceName))), mustChangePassword: false });
});

auth.post('/login', async (req, res) => {
  const b = parse(z.object({ email: emailSchema, password: z.string().min(1), deviceName: z.string().max(120).optional() }), req.body);
  await attempts.assertNotLocked('login', b.email);
  const acc = await Account.findOne({ emailLower: b.email }).lean();
  const ok = await password.verify(b.password, acc?.passwordHash);
  if (!acc || !ok) { await attempts.recordFailure('login', b.email); throw invalidCreds(); }
  await attempts.clearFailures('login', b.email);
  res.json({ ...(await tokens.openSession(acc._id, deviceOf(req, b.deviceName))), mustChangePassword: !!acc.mustChangePassword });
});

auth.post('/refresh', async (req, res) => {
  const { refreshToken } = parse(z.object({ refreshToken: z.string().min(10) }), req.body);
  res.json(await tokens.refresh(refreshToken));
});

// Same answer whether or not the email exists.
auth.post('/forgot', async (req, res) => {
  const { email } = parse(z.object({ email: emailSchema }), req.body);
  await attempts.bump(`forgot|${sha256(email)}`, 3600).then((n) => { if (n > 5) throw new AppError(429, 'RATE_LIMITED', 'Thao tác quá nhiều lần, hãy thử lại sau.', { retryAfter: 3600 }); });
  const acc = await Account.findOne({ emailLower: email }).lean();
  let devToken;
  if (acc) {
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    await PasswordReset.updateOne({ _id: acc._id }, { $set: { accountId: acc._id, codeHash: sha256(`${acc._id}:${code}`), attempts: 0, expireAt: new Date(Date.now() + config.resetCodeSec * 1000) } }, { upsert: true });
    const sent = await mailer.sendResetCode(acc.email, code, acc.language, acc.name);
    if (!sent && !mailer.enabled() && config.env !== 'production' && !config.isTest) devToken = code;
  }
  res.status(202).json({ ok: true, ...(devToken ? { devToken } : {}) });
});

auth.post('/reset', async (req, res) => {
  const b = parse(z.object({ email: emailSchema, code: z.string().regex(/^\d{6}$/), newPassword: passwordSchema }), req.body);
  const invalid = () => badRequest('Mã không đúng hoặc đã hết hạn.');
  const acc = await Account.findOne({ emailLower: b.email }).lean();
  if (!acc) throw invalid();
  const pr = await PasswordReset.findById(acc._id).lean();
  if (!pr || pr.expireAt <= new Date() || pr.attempts >= config.resetMaxAttempts) throw invalid();
  if (pr.codeHash !== sha256(`${acc._id}:${b.code}`)) {
    await PasswordReset.updateOne({ _id: acc._id }, { $inc: { attempts: 1 } });
    throw invalid();
  }
  const used = await PasswordReset.findOneAndDelete({ _id: acc._id, codeHash: pr.codeHash });
  if (!used) throw invalid(); // single use even under a race
  await Account.updateOne({ _id: acc._id }, { $set: { passwordHash: await password.hash(b.newPassword), mustChangePassword: false } });
  await tokens.revoke({ accountId: acc._id });
  await attempts.clearFailures('login', b.email);
  await mailer.sendPasswordChanged(acc, { via: 'reset', deviceName: deviceOf(req) });
  res.json({ ok: true });
});

/** Web/app request to delete the account with email + password (Google Play): wipes all of the account's data. */
auth.post('/delete-account', async (req, res) => {
  const b = parse(z.object({ email: emailSchema, password: z.string().min(1) }), req.body);
  await accounts.deleteByCredentials(b);
  res.status(204).end();
});

// ----- signed in -----
auth.post('/logout', authenticate, async (req, res) => {
  await Session.updateOne({ _id: req.auth.sessionId }, { $set: { revokedAt: new Date() } });
  res.status(204).end();
});

/** "Sign out other devices": revoke every session but the current one. */
auth.post('/logout-all', authenticate, async (req, res) => {
  await tokens.revoke({ accountId: req.auth.accountId, _id: { $ne: req.auth.sessionId } });
  res.status(204).end();
});

auth.post('/change-password', authenticate, async (req, res) => {
  const b = parse(z.object({ current: z.string().min(1), new: passwordSchema }), req.body);
  const acc = await Account.findById(req.auth.accountId).lean();
  await attempts.assertNotLocked('pwd', acc._id);
  if (!(await password.verify(b.current, acc.passwordHash))) { await attempts.recordFailure('pwd', acc._id); throw new AppError(401, 'INVALID_CREDENTIALS', 'Mật khẩu hiện tại không đúng.'); }
  await Account.updateOne({ _id: acc._id }, { $set: { passwordHash: await password.hash(b.new), mustChangePassword: false } });
  await tokens.revoke({ accountId: acc._id, _id: { $ne: req.auth.sessionId } });
  await mailer.sendPasswordChanged(acc, { via: 'change', deviceName: deviceOf(req) });
  res.json({ ok: true });
});

const me = Router();

me.get('/', async (req, res) => res.json(view(await Account.findById(req.auth.accountId).lean())));

me.patch('/', async (req, res) => {
  const b = parse(z.object({
    displayName: z.string().trim().min(1).max(100).optional(), phone: z.string().trim().max(30).optional(),
    email: emailSchema.optional(), language: z.enum(['vi', 'en']).optional(), password: z.string().optional(),
  }), req.body);
  const a = await Account.findById(req.auth.accountId).lean();
  const set = {};
  if (b.email && b.email !== a.emailLower) {
    await attempts.assertNotLocked('pwd', a._id);
    if (!(await password.verify(b.password || '', a.passwordHash))) { await attempts.recordFailure('pwd', a._id); throw new AppError(401, 'INVALID_CREDENTIALS', 'Đổi email cần nhập đúng mật khẩu.'); }
    set.email = b.email; set.emailLower = b.email;
  }
  if (b.displayName !== undefined) { set.displayName = b.displayName; set.name = b.displayName; }
  if (b.phone !== undefined) set.phone = normalizePhone(b.phone) || b.phone;
  if (b.language) set.language = b.language;
  try {
    const u = await Account.findOneAndUpdate({ _id: a._id }, { $set: set }, { new: true }).lean();
    res.json(view(u));
  } catch (e) {
    if (e.code === 11000) throw conflict('EMAIL_TAKEN', 'Email đã được đăng ký.');
    throw e;
  }
});

me.get('/sessions', async (req, res) => {
  const rows = await Session.find({ accountId: req.auth.accountId, revokedAt: null, expiresAt: { $gt: new Date() } }).sort({ lastSeenAt: -1 }).lean();
  res.json(rows.map((s) => ({ id: s._id, deviceName: s.name, lastActiveAt: s.lastSeenAt, current: s._id === req.auth.sessionId })));
});

me.delete('/sessions/:id', async (req, res) => {
  const r = await Session.updateOne({ _id: req.params.id, accountId: req.auth.accountId, revokedAt: null }, { $set: { revokedAt: new Date() } });
  if (!r.matchedCount) throw notFound();
  res.status(204).end();
});

/** Delete all of the site's data for good (no recovery). */
me.delete('/', async (req, res) => {
  const { password: plain } = parse(z.object({ password: z.string().min(1) }), req.body);
  const a = await Account.findById(req.auth.accountId).lean();
  await attempts.assertNotLocked('pwd', a._id);
  if (!(await password.verify(plain, a.passwordHash))) { await attempts.recordFailure('pwd', a._id); throw new AppError(401, 'INVALID_CREDENTIALS', 'Mật khẩu không đúng.'); }
  await accounts.wipe(a._id);
  res.status(204).end();
});

module.exports = { auth, me };
