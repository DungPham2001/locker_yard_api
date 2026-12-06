const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const h = require('./helpers');
const mailer = require('../src/lib/mailer');
const { call, pw } = h;

before(h.start);
after(h.stop);

test('health is public, needs no token', async () => {
  const r = await call('GET', '/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'ok');
});

test('register, login, me, same error for wrong password', async () => {
  const t = await h.register('a@example.com');
  assert.equal((await call('POST', '/auth/register', { body: { email: 'A@example.com', password: pw, displayName: 'x', phone: '' }, key: false })).body.code, 'EMAIL_TAKEN');
  assert.equal((await call('POST', '/auth/register', { body: { email: 'weak@example.com', password: 'abc', displayName: 'x' }, key: false })).status, 400);
  const me = await call('GET', '/me', { token: t.accessToken });
  assert.equal(me.body.email, 'a@example.com');
  const bad = await call('POST', '/auth/login', { body: { email: 'a@example.com', password: 'Wrong1234' }, key: false });
  assert.equal(bad.status, 401);
  assert.equal(bad.body.code, 'INVALID_CREDENTIALS');
  assert.ok(bad.body.requestId);
  assert.equal((await call('POST', '/auth/login', { body: { email: 'a@example.com', password: pw }, key: false })).status, 200);
  assert.equal((await call('GET', '/me')).status, 401);
});

test('english error messages with Accept-Language', async () => {
  const r = await call('POST', '/auth/login', { body: { email: 'nobody@example.com', password: 'Wrong1234' }, key: false, headers: { 'Accept-Language': 'en' } });
  assert.equal(r.body.message, 'Incorrect email or password.');
});

test('refresh rotates; reusing the old token revokes the session', async () => {
  const t = await h.register('r@example.com');
  const n = await call('POST', '/auth/refresh', { body: { refreshToken: t.refreshToken }, key: false });
  assert.equal(n.status, 200);
  assert.notEqual(n.body.refreshToken, t.refreshToken);
  const reuse = await call('POST', '/auth/refresh', { body: { refreshToken: t.refreshToken }, key: false });
  assert.equal(reuse.status, 401);
  assert.equal((await call('GET', '/me', { token: n.body.accessToken })).status, 401);
});

test('lockout after 5 wrong passwords', async () => {
  await h.register('lock@example.com');
  for (let i = 0; i < 5; i++) await call('POST', '/auth/login', { body: { email: 'lock@example.com', password: 'Wrong1234' }, key: false });
  const r = await call('POST', '/auth/login', { body: { email: 'lock@example.com', password: pw }, key: false });
  assert.equal(r.status, 429);
  assert.ok(r.headers.get('retry-after'));
});

test('forgot/reset: same answer for unknown email, code is single use, sessions revoked', async () => {
  const t = await h.register('f@example.com');
  assert.equal((await call('POST', '/auth/forgot', { body: { email: 'ghost@example.com' }, key: false })).status, 202);
  assert.equal((await call('POST', '/auth/forgot', { body: { email: 'f@example.com' }, key: false })).status, 202);
  const mail = mailer.testOutbox.filter((m) => m.to === 'f@example.com').pop();
  assert.ok(mail, JSON.stringify(mailer.testOutbox.map((m) => m.to)));
  const code = /(\d{3}) (\d{3})/.exec(mail.text).slice(1).join('');
  const bad = await call('POST', '/auth/reset', { body: { email: 'f@example.com', code: code === '000000' ? '111111' : '000000', newPassword: 'NewPass123' }, key: false });
  assert.equal(bad.status, 400);
  assert.equal((await call('POST', '/auth/reset', { body: { email: 'f@example.com', code, newPassword: 'NewPass123' }, key: false })).status, 200);
  assert.equal((await call('POST', '/auth/reset', { body: { email: 'f@example.com', code, newPassword: 'NewPass123' }, key: false })).status, 400);
  assert.equal((await call('GET', '/me', { token: t.accessToken })).status, 401);
  assert.equal((await call('POST', '/auth/login', { body: { email: 'f@example.com', password: 'NewPass123' }, key: false })).status, 200);
});

test('change password keeps this session, revokes others; sessions list; logout-all', async () => {
  const a = await h.register('c@example.com');
  const b = (await call('POST', '/auth/login', { body: { email: 'c@example.com', password: pw, deviceName: 'phone 2' }, key: false })).body;
  const r = await call('POST', '/auth/change-password', { token: a.accessToken, body: { current: pw, new: 'Another123' }, key: false });
  assert.equal(r.status, 200);
  assert.equal((await call('GET', '/me', { token: a.accessToken })).status, 200);
  assert.equal((await call('GET', '/me', { token: b.accessToken })).status, 401);
  const c = (await call('POST', '/auth/login', { body: { email: 'c@example.com', password: 'Another123' }, key: false })).body;
  const list = await call('GET', '/me/sessions', { token: c.accessToken });
  assert.equal(list.body.length, 2, JSON.stringify(list.body));
  assert.equal((await call('POST', '/auth/logout-all', { token: c.accessToken, key: false })).status, 204);
  assert.equal((await call('GET', '/me', { token: a.accessToken })).status, 401);
  assert.equal((await call('POST', '/auth/logout', { token: c.accessToken, key: false })).status, 204);
  assert.equal((await call('GET', '/me', { token: c.accessToken })).status, 401);
});

test('delete account removes everything; web page and API path both exist', async () => {
  const t = await h.register('d@example.com');
  await call('POST', '/zones', { token: t.accessToken, body: { code: 'A', name: 'A' }, key: false }).catch(() => {});
  assert.match(await (await h.raw('GET', '/account/delete')).text(), /LockerYard/);
  assert.match(await (await h.raw('GET', '/privacy')).text(), /LockerYard/);
  assert.equal((await call('POST', '/auth/delete-account', { body: { email: 'd@example.com', password: 'Wrong1234' }, key: false })).status, 401);
  assert.equal((await call('POST', '/auth/delete-account', { body: { email: 'd@example.com', password: pw }, key: false })).status, 204);
  assert.equal((await call('POST', '/auth/login', { body: { email: 'd@example.com', password: pw }, key: false })).status, 401);
  assert.equal(await mongoose.model('Account').countDocuments({ emailLower: 'd@example.com' }), 0);
});

test('cron endpoint needs the secret', async () => {
  assert.equal((await call('GET', '/jobs/run')).status, 401);
});

test('cron endpoint runs the sweep with the right secret', async () => {
  const config = require('../src/config');
  config.cronSecret = 'cron-secret-for-test';
  try {
    assert.equal((await call('GET', '/jobs/run', { headers: { Authorization: 'Bearer wrong' } })).status, 401);
    const ok = await call('GET', '/jobs/run', { headers: { Authorization: 'Bearer cron-secret-for-test' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.ok, true);
  } finally { config.cronSecret = ''; }
});
