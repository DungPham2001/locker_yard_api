const express = require('express');
const config = require('../config');
const jobs = require('../services/jobs');
const { Router, wrap } = require('../lib/router');
const { safeEqual } = require('../lib/util');
const { AppError } = require('../lib/errors');
const { authenticate } = require('../middleware/auth');
const { auth, me } = require('./auth');

const api = Router();

api.get('/health', (_req, res) => res.json({ status: 'ok', apiVersion: config.apiVersion, minAppVersion: config.minAppVersion, latestAppVersion: config.latestAppVersion }));

// Cron (Vercel sends `Authorization: Bearer $CRON_SECRET`): release expired holds, move overdue ACTIVE contracts to GRACE.
api.all('/jobs/run', wrap(async (req, res) => {
  if (!['GET', 'POST'].includes(req.method)) throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
  const m = /^Bearer\s+(.+)$/i.exec(req.get('authorization') || '');
  if (!config.cronSecret || !m || !safeEqual(m[1], config.cronSecret)) throw new AppError(401, 'UNAUTHENTICATED', 'Chưa đăng nhập.');
  res.json({ ok: true, ...(await jobs.run()) });
}));

api.use('/auth', auth);

const authed = express.Router();
authed.use(authenticate);
authed.use('/me', me);
// Literal paths are registered before `/:id` ones (units/no-access, contracts/overdue, waitlist/match): modules with
// literal routes come first, `/contracts` and the unit routes come after them.
const mount = (path, router) => authed.use(path, router);
mount('/', require('./site'));
mount('/', require('./ops'));
mount('/', require('./units'));
mount('/tenants', require('./tenants'));
mount('/', require('./crm'));
mount('/', require('./contractOps'));
mount('/contracts', require('./contracts'));
mount('/', require('./billing'));
mount('/', require('./staff'));
mount('/', require('./retail'));
mount('/', require('./alerts'));
mount('/', require('./reports'));
api.use(authed);

module.exports = api;
