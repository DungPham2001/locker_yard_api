import type { Request, Response, RequestHandler } from 'express';
import type { Db, Queryable } from '../db/driver';
import { AppError, unprocessable } from './errors';

export interface Ctx { q: Queryable; acct: string; req: Request<any, any, any, any> }
export interface Result { status?: number; body: unknown }

/**
 * Bọc handler ghi sổ: bắt buộc `Idempotency-Key`; chạy trong MỘT giao dịch cùng với việc ghi khóa.
 * Gửi lại cùng key trả đúng kết quả cũ, không tạo bản ghi thứ hai. Request lỗi thì giao dịch
 * rollback (kể cả khóa) nên client được thử lại. Hai request cùng key chạy song song: request sau
 * bị chặn ở ràng buộc duy nhất cho tới khi request trước commit, rồi nhận kết quả đã lưu.
 */
export function idempotent(db: Db, fn: (ctx: Ctx) => Promise<Result>): RequestHandler {
  return async (req: Request, res: Response) => {
    const key = req.header('Idempotency-Key');
    if (!key || key.length > 128) {
      throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Thiếu header Idempotency-Key.');
    }
    const acct = req.auth!.accountId;
    const path = req.baseUrl + req.path;
    const out = await db.tx(async (q) => {
      const claimed = await q.query(
        `INSERT INTO idempotency_keys (account_id, key, method, path, status) VALUES ($1,$2,$3,$4,0)
         ON CONFLICT (account_id, key) DO NOTHING RETURNING key`,
        [acct, key, req.method, path],
      );
      if (!claimed.length) {
        const [prev] = await q.query<any>('SELECT * FROM idempotency_keys WHERE account_id=$1 AND key=$2', [acct, key]);
        if (prev.method !== req.method || prev.path !== path) {
          throw unprocessable('IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key đã dùng cho request khác.');
        }
        return { status: prev.status, body: prev.response, replay: true };
      }
      const r = await fn({ q, acct, req: req as Request<any, any, any, any> });
      const status = r.status ?? 200;
      await q.query('UPDATE idempotency_keys SET status=$3, response=$4::jsonb WHERE account_id=$1 AND key=$2', [
        acct, key, status, JSON.stringify(r.body ?? null),
      ]);
      return { status, body: r.body, replay: false };
    });
    if (out.replay) res.setHeader('Idempotent-Replayed', 'true');
    res.status(out.status).json(out.body);
  };
}
