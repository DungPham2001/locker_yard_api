import type { Request, RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import type { Db } from '../db/driver';
import { unauthenticated } from '../lib/errors';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { auth?: { accountId: string; sessionId: string } }
  }
}

export const signAccess = (accountId: string, sessionId: string) =>
  jwt.sign({ sub: accountId, sid: sessionId }, config.jwtSecret, { expiresIn: config.accessTtlSec });

export function requireAuth(db: Db): RequestHandler {
  return async (req: Request, _res, next) => {
    const h = req.header('Authorization') ?? '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!token) throw unauthenticated();
    let payload: any;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch (e: any) {
      throw unauthenticated(e?.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ.');
    }
    // Kiểm tra phiên chưa bị thu hồi (đăng xuất, đổi mật khẩu, xóa thiết bị).
    const rows = await db.query<{ stale: boolean }>(
      `SELECT last_active_at < now() - interval '1 minute' AS stale FROM sessions
       WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL AND expires_at > now()`,
      [payload.sid, payload.sub],
    );
    if (!rows.length) throw unauthenticated('UNAUTHENTICATED', 'Phiên đã hết hạn hoặc bị thu hồi.');
    if (rows[0].stale) await db.query('UPDATE sessions SET last_active_at = now() WHERE id = $1', [payload.sid]);
    req.auth = { accountId: payload.sub, sessionId: payload.sid };
    next();
  };
}
