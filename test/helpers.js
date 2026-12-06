process.env.NODE_ENV = 'test';
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
// Tests never read the developer's .env (real SMTP, cron secret, Atlas URI): blank every key it defines.
try {
  for (const k of Object.keys(require('dotenv').parse(fs.readFileSync(path.join(__dirname, '..', '.env'))))) {
    if (!(k in process.env)) process.env[k] = '';
  }
} catch { /* no .env */ }
// Offline machines: reuse a locally installed mongod instead of downloading one.
if (!process.env.MONGOMS_SYSTEM_BINARY && fs.existsSync('/opt/homebrew/bin/mongod')) {
  process.env.MONGOMS_SYSTEM_BINARY = '/opt/homebrew/bin/mongod';
  process.env.MONGOMS_VERSION = process.env.MONGOMS_VERSION || '9.0.4';
}

const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const app = require('../src/app');
const { addDays } = require('../src/lib/time');
const { todayIn } = require('../src/lib/util');

const TZ = 'Asia/Ho_Chi_Minh';
const today = () => todayIn(TZ);
const daysFromToday = (n) => addDays(today(), n);

let rs;
let server;
let base = '';

async function start() {
  rs = await MongoMemoryReplSet.create({ replSet: { count: 1, configSettings: { electionTimeoutMillis: 10000 } } });
  mongoose.set('strictQuery', false); // schemas are loose (strict: false): never drop unknown filter fields
  await mongoose.connect(rs.getUri());
  for (const name of mongoose.modelNames()) await mongoose.model(name).syncIndexes();
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
}
async function stop() {
  server.close();
  await mongoose.disconnect();
  await rs.stop();
}

/** `key: false` omits the Idempotency-Key header; by default every POST gets a fresh one. */
async function call(method, p, o = {}) {
  const headers = { 'Content-Type': 'application/json', ...(o.headers || {}) };
  if (o.token) headers.Authorization = `Bearer ${o.token}`;
  if (o.key !== false && method === 'POST') headers['Idempotency-Key'] = o.key ?? randomUUID();
  const res = await fetch(`${base}/v1${p}`, { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
  const text = await res.text();
  let body = text;
  if (!o.raw && text) { try { body = JSON.parse(text); } catch { /* keep text */ } }
  return { status: res.status, body, headers: res.headers };
}
const raw = (method, p, o = {}) => fetch(`${base}${p}`, { method, ...o });

const pw = 'Passw0rdX';
async function register(email) {
  const r = await call('POST', '/auth/register', { body: { email, password: pw, displayName: 'Lan', phone: '0900000000' }, key: false });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
const token = async (email) => (await register(email)).accessToken;

/** Sample site: row A (4 small units), row B (2 large), bank info. */
async function seedSite(t) {
  const ok = async (p, body, method = 'POST') => {
    const r = await call(method, p, { token: t, body, key: false });
    assert.ok(r.status < 300, `${method} ${p} -> ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  await ok('/zones', { code: 'A', name: 'Dãy A' });
  await ok('/zones', { code: 'B', name: 'Dãy B' });
  const small = await ok('/unit-sizes', { name: 'Nhỏ', lengthCm: 300, widthCm: 100, heightCm: 240, listPriceMonth: 650000 });
  const big = await ok('/unit-sizes', { name: 'Lớn', lengthCm: 500, widthCm: 200, heightCm: 240, listPriceMonth: 1500000 });
  await ok('/units/bulk-create', { zoneCode: 'A', count: 4, sizeId: small.id });
  await ok('/units/bulk-create', { zoneCode: 'B', count: 2, sizeId: big.id });
  await ok('/bank-info', { bankCode: 'MB', accountNo: '0123456789', holderName: 'NGUYEN VAN A' }, 'PUT');
  const units = (await call('GET', '/units', { token: t })).body.items;
  return { small, big, units, u: Object.fromEntries(units.map((u) => [u.code, u])) };
}

const newTenant = async (t, name = 'Phạm Quang Huy') => (await call('POST', '/tenants', { token: t, body: { name, phone: '0977 889 900' }, key: false })).body;

const draftBody = (tenantId, unitId, extra = {}) => ({
  tenantId, unitId, cycle: 'MONTH', startDate: today(), pricePerCycle: 650000, deposit: 650000,
  goodsDeclaration: { text: 'Đồ gia dụng', agreedProhibited: true }, termsAccepted: true, ...extra,
});

/** Create a draft then activate it by bank transfer (no shift needed). */
async function rent(t, tenantId, unitId, extra = {}, pay = {}) {
  const d = await call('POST', '/contracts', { token: t, body: draftBody(tenantId, unitId, extra) });
  assert.equal(d.status, 201, JSON.stringify(d.body));
  const a = await call('POST', `/contracts/${d.body.id}/activate`, { token: t, body: { method: pay.method ?? 'TRANSFER', amount: d.body.firstPaymentDue } });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  return d.body;
}

module.exports = { start, stop, call, raw, pw, register, token, seedSite, newTenant, draftBody, rent, today, daysFromToday, TZ };
