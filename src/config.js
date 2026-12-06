require('dotenv').config();

const num = (v, d) => (v === undefined || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));
const env = process.env.NODE_ENV || 'development';

const jwtSecret = process.env.JWT_SECRET || (env === 'production' ? '' : 'lockeryard-dev-only-secret-do-not-use-in-production');
if (!jwtSecret || (env === 'production' && jwtSecret.length < 32)) {
  throw new Error('JWT_SECRET (>= 32 chars) is required in production');
}

module.exports = {
  env,
  isTest: env === 'test',
  port: num(process.env.PORT, 4000),
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/lockeryard',
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  /** Fallback timezone; every site has its own `timezone`. */
  timezone: process.env.TIMEZONE || 'Asia/Ho_Chi_Minh',
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, ''),

  apiVersion: 'v1',
  minAppVersion: process.env.MIN_APP_VERSION || '1.0.0',
  latestAppVersion: process.env.LATEST_APP_VERSION || process.env.MIN_APP_VERSION || '1.0.0',

  jwt: { secret: jwtSecret, issuer: 'lockeryard-api', audience: 'lockeryard-app' },
  session: {
    accessTtlSec: num(process.env.ACCESS_TOKEN_MINUTES, 120) * 60, // 2 h
    refreshTtlSec: num(process.env.REFRESH_TOKEN_DAYS, 30) * 86400, // rotating refresh token
    maxPerAccount: num(process.env.MAX_SESSIONS_PER_ACCOUNT, 10),
  },
  bcryptRounds: env === 'test' ? 4 : 10,
  resetCodeSec: num(process.env.RESET_CODE_MINUTES, 15) * 60,
  resetMaxAttempts: 5,

  smtp: {
    host: env === 'test' ? '' : process.env.SMTP_HOST || '',
    port: num(process.env.SMTP_PORT, 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'LockerYard <no-reply@example.com>',
  },

  cronSecret: process.env.CRON_SECRET || '',
  privacy: { owner: process.env.PRIVACY_OWNER || 'LockerYard', email: process.env.PRIVACY_EMAIL || '' },
  dashboardCacheSec: num(process.env.DASHBOARD_CACHE_SEC, env === 'test' ? 0 : 15),

  rate: {
    enabled: process.env.RATE_LIMIT !== 'off' && env !== 'test',
    readPerMin: num(process.env.RATE_READ_PER_MIN, 600),
    writePerMin: num(process.env.RATE_WRITE_PER_MIN, 180),
    authPerMin: num(process.env.RATE_AUTH_PER_MIN, 10),
    registerPerHour: num(process.env.RATE_REGISTER_PER_HOUR, 5),
    banAfterViolations: num(process.env.RATE_BAN_AFTER, 30),
    banMinutes: num(process.env.RATE_BAN_MINUTES, 15),
  },
  // 5 wrong passwords lock that email for a few minutes (doc: giới hạn đăng nhập theo email)
  login: { maxFailures: num(process.env.LOGIN_MAX_FAILURES, 5), lockSec: num(process.env.LOGIN_LOCK_MINUTES, 5) * 60 },
};
