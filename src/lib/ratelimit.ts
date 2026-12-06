import type { Request, RequestHandler } from 'express';
import { tooMany } from './errors';

/**
 * Giới hạn tần suất trong bộ nhớ (một tiến trình). Chạy nhiều bản máy chủ thì thay bằng Redis.
 * `keyFn` trả nhiều khóa (ví dụ IP và email); vượt ngưỡng ở khóa nào cũng bị chặn.
 */
export function rateLimit(name: string, max: number, windowMs: number, keyFn: (req: Request) => string[]): RequestHandler {
  const hits = new Map<string, number[]>();
  return (req, _res, next) => {
    if (process.env.RATE_LIMIT_OFF === '1') return next(); // chỉ dùng trong test
    const now = Date.now();
    for (const k of keyFn(req)) {
      const key = `${name}:${k}`;
      const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (arr.length >= max) return next(tooMany());
      arr.push(now);
      hits.set(key, arr);
    }
    if (hits.size > 50_000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
    next();
  };
}
export const ipOf = (req: Request) => req.ip ?? 'unknown';
export const emailOf = (req: Request) => String(req.body?.email ?? '').toLowerCase();
