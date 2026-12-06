import express from 'express';
import type { Db } from './db/driver';
import { config } from './config';
import { requireAuth } from './middleware/auth';
import { errorHandler, notFoundHandler } from './middleware/error';
import { authRouter, meRouter } from './modules/auth';
import { siteRouter } from './modules/site';
import { unitsRouter } from './modules/units';
import { tenantsRouter } from './modules/tenants';
import { contractsRouter } from './modules/contracts';
import { billingRouter } from './modules/billing';
import { contractOpsRouter } from './modules/contract-ops';
import { staffRouter } from './modules/staff';
import { crmRouter } from './modules/crm';
import { opsRouter } from './modules/ops';
import { retailRouter } from './modules/retail';
import { alertsRouter } from './modules/alerts';
import { reportsRouter } from './modules/reports';

export function createApp(db: Db) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.isProd ? 1 : false); // sau reverse proxy thì req.ip mới đúng cho rate limit
  app.use(express.json({ limit: '1mb' }));

  app.get('/delete-account', (_req, res) => {
    res.type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Xóa tài khoản LockerYard</title><body style="font-family:sans-serif;max-width:420px;margin:40px auto;padding:0 16px">
<h1>Xóa tài khoản LockerYard</h1><p>Toàn bộ dữ liệu cơ sở của tài khoản sẽ bị xóa vĩnh viễn và không thể khôi phục.</p>
<form id="f"><p><input name="email" type="email" placeholder="Email" required style="width:100%;padding:8px"></p>
<p><input name="password" type="password" placeholder="Mật khẩu" required style="width:100%;padding:8px"></p>
<button style="padding:10px 16px">Xóa tài khoản</button></form><p id="m"></p>
<script>f.onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(f));
const r=await fetch('/v1/auth/delete-account',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});
m.textContent=r.status===204?'Đã xóa tài khoản.':((await r.json()).message||'Có lỗi xảy ra.')}</script></body>`);
  });

  const v1 = express.Router();
  v1.get('/health', (_req, res) => res.json({ status: 'ok', apiVersion: config.apiVersion, minAppVersion: config.minAppVersion }));
  v1.use('/auth', authRouter(db));

  const authed = express.Router();
  authed.use(requireAuth(db));
  authed.use('/me', meRouter(db));
  authed.use(siteRouter(db));
  authed.use(opsRouter(db));            // trước unitsRouter: /units/no-access không bị /units/:id nuốt
  authed.use(unitsRouter(db));
  authed.use('/tenants', tenantsRouter(db));
  authed.use(crmRouter(db));
  authed.use(contractOpsRouter(db));    // trước contractsRouter: /contracts/overdue không bị /contracts/:id nuốt
  authed.use('/contracts', contractsRouter(db));
  authed.use(billingRouter(db));
  authed.use(staffRouter(db));
  authed.use(retailRouter(db));
  authed.use(alertsRouter(db));
  authed.use(reportsRouter(db));
  v1.use(authed);

  app.use('/v1', v1);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
