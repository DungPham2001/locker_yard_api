const env = process.env;

export const config = {
  port: Number(env.PORT ?? 3000),
  /** Có DATABASE_URL thì dùng PostgreSQL thật (pg); không có thì dùng PGlite nhúng (dev/test). */
  databaseUrl: env.DATABASE_URL ?? '',
  pgliteDir: env.PGLITE_DIR ?? '.pgdata',
  jwtSecret: env.JWT_SECRET ?? 'dev-only-secret-change-me',
  accessTtlSec: 2 * 60 * 60,
  refreshTtlDays: 30,
  minAppVersion: env.MIN_APP_VERSION ?? '1.0.0',
  apiVersion: 'v1',
  isProd: env.NODE_ENV === 'production',
  defaultTimezone: 'Asia/Ho_Chi_Minh',
};

if (config.isProd && config.jwtSecret === 'dev-only-secret-change-me') {
  throw new Error('JWT_SECRET phải được đặt khi chạy production');
}
