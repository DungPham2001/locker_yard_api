import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import type { Db, Queryable } from '../db/driver';
import { config } from '../config';
import { AppError, conflict, notFound, unauthenticated, badRequest } from '../lib/errors';
import { newId, randomToken, sha256 } from '../lib/util';
import { parse, z } from '../lib/validate';
import { rateLimit, ipOf, emailOf } from '../lib/ratelimit';
import { requireAuth, signAccess } from '../middleware/auth';

export const passwordSchema = z
  .string()
  .min(8, 'Mật khẩu tối thiểu 8 ký tự')
  .max(128)
  .refine((p) => /[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p), 'Mật khẩu cần chữ hoa, chữ thường và số');

const emailSchema = z.string().trim().toLowerCase().email().max(254);

// Hash giả để thời gian phản hồi không lộ email có tồn tại hay không.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

/** Chỗ gửi mã đặt lại mật khẩu. Hiện chỉ ghi log; cắm dịch vụ email/SMS thật vào đây. */
export const mailer = {
  sendResetCode: async (email: string, code: string) => {
    if (!config.isProd) console.log(`[mail] mã đặt lại mật khẩu cho ${email}: ${code}`);
  },
};

async function createSession(q: Queryable, accountId: string, deviceName: string) {
  const id = newId();
  const secret = randomToken();
  await q.query(
    `INSERT INTO sessions (id, account_id, refresh_hash, device_name, expires_at)
     VALUES ($1,$2,$3,$4, now() + ($5 || ' days')::interval)`,
    [id, accountId, sha256(secret), deviceName, String(config.refreshTtlDays)],
  );
  return { accessToken: signAccess(accountId, id), refreshToken: `${id}.${secret}` };
}

const deviceOf = (req: any, given?: string) => (given ?? String(req.header('User-Agent') ?? '')).slice(0, 120);

export function authRouter(db: Db) {
  const r = Router();
  const authLimit = rateLimit('auth', 10, 15 * 60_000, (req) => [ipOf(req), emailOf(req)].filter(Boolean));
  const registerLimit = rateLimit('register', 10, 60 * 60_000, (req) => [ipOf(req)]);

  r.post('/register', registerLimit, async (req, res) => {
    const b = parse(
      z.object({
        email: emailSchema, password: passwordSchema,
        displayName: z.string().trim().min(1).max(100), phone: z.string().trim().max(30).default(''),
        deviceName: z.string().max(120).optional(),
      }),
      req.body,
    );
    const out = await db.tx(async (q) => {
      const id = newId();
      const hash = await bcrypt.hash(b.password, 10);
      const ins = await q.query(
        `INSERT INTO accounts (id, email, password_hash, display_name, phone) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT DO NOTHING RETURNING id`,
        [id, b.email, hash, b.displayName, b.phone],
      );
      if (!ins.length) throw conflict('EMAIL_TAKEN', 'Email đã được đăng ký.');
      await q.query('INSERT INTO sites (account_id) VALUES ($1)', [id]);
      const tokens = await createSession(q, id, deviceOf(req, b.deviceName));
      return { ...tokens, mustChangePassword: false };
    });
    res.status(201).json(out);
  });

  r.post('/login', authLimit, async (req, res) => {
    const b = parse(z.object({ email: emailSchema, password: z.string().min(1), deviceName: z.string().max(120).optional() }), req.body);
    const [acc] = await db.query<any>('SELECT * FROM accounts WHERE lower(email) = $1', [b.email]);
    const ok = await bcrypt.compare(b.password, acc?.passwordHash ?? DUMMY_HASH);
    if (!acc || !ok) throw new AppError(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng.');
    const tokens = await db.tx((q) => createSession(q, acc.id, deviceOf(req, b.deviceName)));
    res.json({ ...tokens, mustChangePassword: acc.mustChangePassword });
  });

  r.post('/refresh', rateLimit('refresh', 60, 60_000, (req) => [ipOf(req)]), async (req, res) => {
    const { refreshToken } = parse(z.object({ refreshToken: z.string().min(10) }), req.body);
    const [sid, secret] = refreshToken.split('.');
    const bad = () => unauthenticated('UNAUTHENTICATED', 'Refresh token không hợp lệ.');
    if (!sid || !secret) throw bad();
    const [s] = await db.query<any>('SELECT * FROM sessions WHERE id = $1', [sid]);
    if (!s || s.revokedAt || new Date(s.expiresAt) < new Date()) throw bad();
    const h = sha256(secret);
    if (s.prevRefreshHash === h) {
      // Token cũ bị dùng lại = nghi bị đánh cắp → thu hồi cả chuỗi.
      await db.query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [sid]);
      throw unauthenticated('UNAUTHENTICATED', 'Refresh token đã bị dùng lại, phiên bị thu hồi.');
    }
    const next = randomToken();
    const upd = await db.query(
      `UPDATE sessions SET refresh_hash = $3, prev_refresh_hash = refresh_hash, last_active_at = now()
       WHERE id = $1 AND refresh_hash = $2 AND revoked_at IS NULL RETURNING id`,
      [sid, h, sha256(next)],
    );
    if (!upd.length) throw bad();
    res.json({ accessToken: signAccess(s.accountId, sid), refreshToken: `${sid}.${next}` });
  });

  r.post('/forgot', rateLimit('forgot', 5, 60 * 60_000, (req) => [ipOf(req), emailOf(req)].filter(Boolean)), async (req, res) => {
    const { email } = parse(z.object({ email: emailSchema }), req.body);
    const [acc] = await db.query<any>('SELECT id FROM accounts WHERE lower(email) = $1', [email]);
    if (acc) {
      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
      await db.query(
        `INSERT INTO password_resets (account_id, code_hash, expires_at, attempts) VALUES ($1,$2, now() + interval '15 minutes', 0)
         ON CONFLICT (account_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, attempts = 0`,
        [acc.id, sha256(`${acc.id}:${code}`)],
      );
      await mailer.sendResetCode(email, code);
    }
    res.status(202).json({ ok: true }); // phản hồi như nhau dù email có tồn tại hay không
  });

  r.post('/reset', authLimit, async (req, res) => {
    const b = parse(z.object({ email: emailSchema, code: z.string().regex(/^\d{6}$/), newPassword: passwordSchema }), req.body);
    const invalid = () => badRequest('Mã không đúng hoặc đã hết hạn.');
    const [acc] = await db.query<any>('SELECT id FROM accounts WHERE lower(email) = $1', [b.email]);
    if (!acc) throw invalid();
    await db.tx(async (q) => {
      const [pr] = await q.query<any>('SELECT * FROM password_resets WHERE account_id = $1 FOR UPDATE', [acc.id]);
      if (!pr || new Date(pr.expiresAt) < new Date() || pr.attempts >= 5) throw invalid();
      if (pr.codeHash !== sha256(`${acc.id}:${b.code}`)) {
        // throw làm giao dịch rollback nên bộ đếm lần thử được tăng ở ngoài (xem catch bên dưới)
        throw Object.assign(invalid(), { bumpAttempts: true });
      }
      await q.query('UPDATE accounts SET password_hash = $2, must_change_password = false WHERE id = $1', [acc.id, await bcrypt.hash(b.newPassword, 10)]);
      await q.query('UPDATE sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL', [acc.id]);
      await q.query('DELETE FROM password_resets WHERE account_id = $1', [acc.id]);
    }).catch(async (e) => {
      if (e?.bumpAttempts) await db.query('UPDATE password_resets SET attempts = attempts + 1 WHERE account_id = $1', [acc.id]);
      throw e;
    });
    res.json({ ok: true });
  });

  /** Đường dẫn web nhận yêu cầu xóa tài khoản (Google Play yêu cầu); xác thực bằng email + mật khẩu rồi xóa toàn bộ dữ liệu. */
  r.post('/delete-account', authLimit, async (req, res) => {
    const b = parse(z.object({ email: emailSchema, password: z.string().min(1) }), req.body);
    const [acc] = await db.query<any>('SELECT * FROM accounts WHERE lower(email) = $1', [b.email]);
    const ok = await bcrypt.compare(b.password, acc?.passwordHash ?? DUMMY_HASH);
    if (!acc || !ok) throw new AppError(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng.');
    await db.query('DELETE FROM accounts WHERE id = $1', [acc.id]);
    res.status(204).end();
  });

  // ----- cần đăng nhập -----
  const authed = requireAuth(db);

  r.post('/logout', authed, async (req, res) => {
    await db.query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [req.auth!.sessionId]);
    res.status(204).end();
  });

  /** "Đăng xuất các thiết bị khác": thu hồi mọi phiên trừ phiên hiện tại. */
  r.post('/logout-all', authed, async (req, res) => {
    await db.query(
      'UPDATE sessions SET revoked_at = now() WHERE account_id = $1 AND id <> $2 AND revoked_at IS NULL',
      [req.auth!.accountId, req.auth!.sessionId],
    );
    res.status(204).end();
  });

  r.post('/change-password', authed, async (req, res) => {
    const b = parse(z.object({ current: z.string().min(1), new: passwordSchema }), req.body);
    const [acc] = await db.query<any>('SELECT * FROM accounts WHERE id = $1', [req.auth!.accountId]);
    if (!(await bcrypt.compare(b.current, acc.passwordHash))) throw new AppError(401, 'INVALID_CREDENTIALS', 'Mật khẩu hiện tại không đúng.');
    await db.tx(async (q) => {
      await q.query('UPDATE accounts SET password_hash = $2, must_change_password = false WHERE id = $1', [acc.id, await bcrypt.hash(b.new, 10)]);
      await q.query('UPDATE sessions SET revoked_at = now() WHERE account_id = $1 AND id <> $2 AND revoked_at IS NULL', [acc.id, req.auth!.sessionId]);
    });
    res.json({ ok: true });
  });

  return r;
}

export function meRouter(db: Db) {
  const r = Router();
  const view = (a: any) => ({
    id: a.id, email: a.email, displayName: a.displayName, phone: a.phone, language: a.language,
    mustChangePassword: a.mustChangePassword, createdAt: a.createdAt,
  });

  r.get('/', async (req, res) => {
    const [a] = await db.query('SELECT * FROM accounts WHERE id = $1', [req.auth!.accountId]);
    res.json(view(a));
  });

  r.patch('/', async (req, res) => {
    const b = parse(
      z.object({
        displayName: z.string().trim().min(1).max(100).optional(), phone: z.string().trim().max(30).optional(),
        email: emailSchema.optional(), language: z.enum(['vi', 'en']).optional(), password: z.string().optional(),
      }),
      req.body,
    );
    const [a] = await db.query<any>('SELECT * FROM accounts WHERE id = $1', [req.auth!.accountId]);
    if (b.email && b.email !== a.email.toLowerCase()) {
      if (!b.password || !(await bcrypt.compare(b.password, a.passwordHash))) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Đổi email cần nhập đúng mật khẩu.');
      }
    }
    const [u] = await db.query(
      `UPDATE accounts SET display_name = COALESCE($2, display_name), phone = COALESCE($3, phone),
         email = COALESCE($4, email), language = COALESCE($5, language) WHERE id = $1 RETURNING *`,
      [a.id, b.displayName ?? null, b.phone ?? null, b.email ?? null, b.language ?? null],
    ).catch((e) => {
      if ((e?.code ?? e?.cause?.code) === '23505') throw conflict('EMAIL_TAKEN', 'Email đã được đăng ký.');
      throw e;
    });
    res.json(view(u));
  });

  r.get('/sessions', async (req, res) => {
    const rows = await db.query<any>(
      `SELECT id, device_name, last_active_at FROM sessions
       WHERE account_id = $1 AND revoked_at IS NULL AND expires_at > now() ORDER BY last_active_at DESC`,
      [req.auth!.accountId],
    );
    res.json(rows.map((s) => ({ id: s.id, deviceName: s.deviceName, lastActiveAt: s.lastActiveAt, current: s.id === req.auth!.sessionId })));
  });

  r.delete('/sessions/:id', async (req, res) => {
    const rows = await db.query(
      'UPDATE sessions SET revoked_at = now() WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL RETURNING id',
      [req.params.id, req.auth!.accountId],
    );
    if (!rows.length) throw notFound();
    res.status(204).end();
  });

  /** Xóa toàn bộ dữ liệu cơ sở, không khôi phục được (ON DELETE CASCADE). */
  r.delete('/', async (req, res) => {
    const { password } = parse(z.object({ password: z.string().min(1) }), req.body);
    const [a] = await db.query<any>('SELECT * FROM accounts WHERE id = $1', [req.auth!.accountId]);
    if (!(await bcrypt.compare(password, a.passwordHash))) throw new AppError(401, 'INVALID_CREDENTIALS', 'Mật khẩu không đúng.');
    await db.query('DELETE FROM accounts WHERE id = $1', [a.id]);
    res.status(204).end();
  });

  return r;
}
