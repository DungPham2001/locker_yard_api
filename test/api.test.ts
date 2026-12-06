import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { createDb } from '../src/db/driver';
import { migrate } from '../src/db/migrate';
import { createApp } from '../src/app';
import { mailer } from '../src/modules/auth';

process.env.RATE_LIMIT_OFF = '1';
let base = '';
let close: () => Promise<void>;

async function call(method: string, path: string, o: { token?: string; body?: unknown; key?: string | false } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (o.token) headers.Authorization = `Bearer ${o.token}`;
  if (o.key !== false && method === 'POST') headers['Idempotency-Key'] = o.key ?? randomUUID();
  const res = await fetch(base + '/v1' + path, { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}

before(async () => {
  const db = await createDb({ memory: true });
  await migrate(db);
  const server = createApp(db).listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = async () => { server.close(); await db.close(); };
});
after(async () => { await close(); });

const pw = 'Passw0rdX';
async function register(email: string) {
  const r = await call('POST', '/auth/register', { body: { email, password: pw, displayName: 'Lan', phone: '0900000000' }, key: false });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body as { accessToken: string; refreshToken: string };
}

/** Dựng một cơ sở có dãy A, cỡ nhỏ, 4 ngăn, ngân hàng. */
async function seedSite(token: string) {
  const zone = (await call('POST', '/zones', { token, body: { code: 'a', name: 'Dãy A' }, key: false })).body;
  const size = (await call('POST', '/unit-sizes', { token, body: { name: 'Nhỏ', lengthCm: 300, widthCm: 100, heightCm: 240, listPriceMonth: 650000 }, key: false })).body;
  const bulk = await call('POST', '/units/bulk-create', { token, body: { zoneCode: 'A', count: 4, sizeId: size.id, startNo: 1 }, key: false });
  assert.equal(bulk.status, 201, JSON.stringify(bulk.body));
  const units = (await call('GET', '/units', { token })).body.items;
  const bank = await call('PUT', '/bank-info', { token, body: { bankCode: 'MB', accountNo: '0123456789', holderName: 'NGUYEN VAN A' } });
  assert.equal(bank.status, 200);
  return { zone, size, units };
}

const tenantOf = async (token: string, name = 'Phạm Quang Huy') =>
  (await call('POST', '/tenants', { token, body: { name, phone: '0977 889 900' }, key: false })).body;

const draft = (token: string, tenantId: string, unitId: string, extra: object = {}) =>
  call('POST', '/contracts', {
    token,
    body: { tenantId, unitId, cycle: 'MONTH', startDate: '2026-12-06', pricePerCycle: 650000, deposit: 650000,
            goodsDeclaration: { text: 'Đồ gia dụng', agreedProhibited: true }, termsAccepted: true, ...extra },
  });

test('health công khai, không cần token', async () => {
  const r = await call('GET', '/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'ok');
});

test('đăng ký, đăng nhập, me, lỗi chung khi sai mật khẩu', async () => {
  const t = await register('a@example.com');
  assert.equal((await call('POST', '/auth/register', { body: { email: 'A@example.com', password: pw, displayName: 'x', phone: '' }, key: false })).body.code, 'EMAIL_TAKEN');
  assert.equal((await call('POST', '/auth/register', { body: { email: 'weak@example.com', password: 'abc', displayName: 'x' }, key: false })).status, 400);
  const me = await call('GET', '/me', { token: t.accessToken });
  assert.equal(me.body.email, 'a@example.com');
  const bad = await call('POST', '/auth/login', { body: { email: 'a@example.com', password: 'Wrong1234' }, key: false });
  assert.equal(bad.status, 401);
  assert.equal(bad.body.code, 'INVALID_CREDENTIALS');
  assert.equal((await call('POST', '/auth/login', { body: { email: 'a@example.com', password: pw }, key: false })).status, 200);
  assert.equal((await call('GET', '/me')).status, 401);
});

test('refresh xoay vòng; dùng lại token cũ thu hồi cả phiên', async () => {
  const t = await register('refresh@example.com');
  const r1 = await call('POST', '/auth/refresh', { body: { refreshToken: t.refreshToken }, key: false });
  assert.equal(r1.status, 200);
  const reuse = await call('POST', '/auth/refresh', { body: { refreshToken: t.refreshToken }, key: false });
  assert.equal(reuse.status, 401);
  // token mới cũng đã bị thu hồi theo
  assert.equal((await call('POST', '/auth/refresh', { body: { refreshToken: r1.body.refreshToken }, key: false })).status, 401);
  assert.equal((await call('GET', '/me', { token: r1.body.accessToken })).status, 401);
});

test('quên mật khẩu → đặt lại thu hồi mọi phiên', async () => {
  const t = await register('forgot@example.com');
  let code = '';
  const orig = mailer.sendResetCode;
  mailer.sendResetCode = async (_e, c) => { code = c; };
  assert.equal((await call('POST', '/auth/forgot', { body: { email: 'forgot@example.com' }, key: false })).status, 202);
  assert.equal((await call('POST', '/auth/forgot', { body: { email: 'nobody@example.com' }, key: false })).status, 202);
  mailer.sendResetCode = orig;
  assert.equal((await call('POST', '/auth/reset', { body: { email: 'forgot@example.com', code: '000000', newPassword: 'NewPassw0rd' }, key: false })).status, 400);
  assert.equal((await call('POST', '/auth/reset', { body: { email: 'forgot@example.com', code, newPassword: 'NewPassw0rd' }, key: false })).status, 200);
  assert.equal((await call('GET', '/me', { token: t.accessToken })).status, 401);
  assert.equal((await call('POST', '/auth/login', { body: { email: 'forgot@example.com', password: 'NewPassw0rd' }, key: false })).status, 200);
});

test('cô lập dữ liệu: tài khoản khác đọc/sửa bằng id đoán được đều 404', async () => {
  const a = await register('iso-a@example.com');
  const b = await register('iso-b@example.com');
  const { zone, size, units } = await seedSite(a.accessToken);
  const tenant = await tenantOf(a.accessToken);
  const d = await draft(a.accessToken, tenant.id, units[0].id);
  assert.equal(d.status, 201, JSON.stringify(d.body));
  const bill = d.body.bill.id;

  const probes: [string, string, unknown?][] = [
    ['GET', `/zones/${zone.id}`], ['PATCH', `/zones/${zone.id}`, { name: 'x' }], ['DELETE', `/zones/${zone.id}`],
    ['GET', `/unit-sizes/${size.id}`], ['PATCH', `/unit-sizes/${size.id}`, { listPriceMonth: 1 }],
    ['GET', `/units/${units[0].id}`], ['PATCH', `/units/${units[0].id}`, { note: 'x' }], ['DELETE', `/units/${units[0].id}`],
    ['GET', `/units/${units[0].id}/status-log`],
    ['GET', `/tenants/${tenant.id}`], ['PATCH', `/tenants/${tenant.id}`, { name: 'x' }], ['DELETE', `/tenants/${tenant.id}`],
    ['GET', `/contracts/${d.body.id}`], ['GET', `/contracts/${d.body.id}/periods`], ['GET', `/contracts/${d.body.id}/timeline`], ['DELETE', `/contracts/${d.body.id}`],
    ['GET', `/bills/${bill}`], ['GET', `/bills/${bill}/payment-qr`], ['DELETE', `/bills/${bill}`],
  ];
  for (const [m, p, body] of probes) {
    const r = await call(m, p, { token: b.accessToken, body });
    assert.equal(r.status, 404, `${m} ${p} → ${r.status}`);
  }
  for (const [p, body] of [
    [`/contracts/${d.body.id}/activate`, { method: 'TRANSFER', amount: 1300000 }],
    [`/units/${units[0].id}/split`, { parts: 2 }],
    ['/payments', { billId: bill, method: 'TRANSFER', amount: 1300000 }],
  ] as [string, unknown][]) {
    assert.equal((await call('POST', p, { token: b.accessToken, body })).status, 404, p);
  }
  // tạo hợp đồng bằng tenant/unit của người khác
  const b2 = await seedSite(b.accessToken);
  assert.equal((await draft(b.accessToken, tenant.id, b2.units[0].id)).status, 404);
  assert.equal((await draft(b.accessToken, (await tenantOf(b.accessToken)).id, units[0].id)).status, 404);
  assert.equal((await call('POST', '/units/merge', { token: b.accessToken, body: { unitIds: [units[0].id, units[1].id] }, key: false })).status, 404);
  // danh sách chỉ thấy của mình
  assert.equal((await call('GET', '/tenants', { token: b.accessToken })).body.items.length, 1);
  assert.equal((await call('GET', '/contracts', { token: b.accessToken })).body.items.length, 0);
  assert.equal((await call('GET', '/bills', { token: b.accessToken })).body.items.length, 0);
});

test('sơ đồ: bulk-create dryRun, trùng mã, map', async () => {
  const t = (await register('map@example.com')).accessToken;
  const { size, units } = await seedSite(t);
  assert.deepEqual(units.map((u: any) => u.code), ['A01', 'A02', 'A03', 'A04']);
  const dry = await call('POST', '/units/bulk-create', { token: t, body: { zoneCode: 'A', count: 2, sizeId: size.id, startNo: 5, dryRun: true }, key: false });
  assert.deepEqual(dry.body.codes, ['A05', 'A06']);
  assert.equal((await call('GET', '/units', { token: t })).body.items.length, 4); // dryRun không ghi
  const dup = await call('POST', '/units/bulk-create', { token: t, body: { zoneCode: 'A', count: 2, sizeId: size.id, startNo: 3 }, key: false });
  assert.equal(dup.status, 409);
  const map = (await call('GET', '/units/map', { token: t })).body;
  assert.equal(map.zones[0].units.length, 4);
  assert.equal(map.zones[0].units[0].areaCm2, 30000);
  assert.equal(map.zones[0].units[0].status, 'VACANT');
});

test('gộp/tách ngăn và các lỗi quy tắc', async () => {
  const t = (await register('merge@example.com')).accessToken;
  const { units } = await seedSite(t);
  const big = (await call('POST', '/unit-sizes', { token: t, body: { name: 'Lớn', lengthCm: 500, widthCm: 200, heightCm: 240, listPriceMonth: 1500000 }, key: false })).body;
  const zone = (await call('GET', '/zones', { token: t })).body.items[0];
  const odd = (await call('POST', '/units', { token: t, body: { code: 'A09', zoneId: zone.id, sizeId: big.id }, key: false })).body;

  const e1 = await call('POST', '/units/merge', { token: t, body: { unitIds: [units[0].id, units[2].id] }, key: false });
  assert.equal(e1.body.code, 'MERGE_NOT_ADJACENT');
  const e2 = await call('POST', '/units/merge', { token: t, body: { unitIds: [units[3].id, odd.id] }, key: false });
  assert.equal(e2.body.code, 'MERGE_SIZE_MISMATCH');

  const m = await call('POST', '/units/merge', { token: t, body: { unitIds: [units[0].id, units[1].id] }, key: false });
  assert.equal(m.status, 201, JSON.stringify(m.body));
  assert.equal(m.body.areaCm2, 60000);
  assert.equal(m.body.span, 2);
  assert.equal((await call('GET', `/units/${units[0].id}`, { token: t })).body.status, 'RETIRED');
  const map = (await call('GET', '/units/map', { token: t })).body;
  assert.ok(!map.zones[0].units.some((u: any) => u.code === 'A01'), 'ngăn đã gộp không còn trên sơ đồ');

  const s = await call('POST', `/units/${m.body.id}/split`, { token: t, body: { parts: 2 }, key: false });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.equal((await call('GET', `/units/${units[0].id}`, { token: t })).body.status, 'VACANT');
  assert.equal((await call('GET', `/units/${m.body.id}`, { token: t })).body.status, 'RETIRED');

  // khóa/mở hàng loạt: chỉ ngăn trống mới khóa được
  assert.equal((await call('POST', '/units/bulk-status', { token: t, body: { unitIds: [units[0].id], status: 'MAINTENANCE', reason: 'Sơn' }, key: false })).status, 200);
  assert.equal((await call('POST', '/units/bulk-status', { token: t, body: { unitIds: [units[0].id], status: 'MAINTENANCE' }, key: false })).status, 409);
});

test('thuê ngăn: nháp → kích hoạt, idempotency, thiếu tiền, ca, trùng ngăn', async () => {
  const t = (await register('rent@example.com')).accessToken;
  const { units } = await seedSite(t);
  const tenant = await tenantOf(t);

  assert.equal((await draft(t, tenant.id, units[0].id, { termsAccepted: false })).status, 400);
  assert.equal((await draft(t, tenant.id, units[0].id, { promotionCode: 'X' })).body.code, 'PROMOTION_INVALID');

  const key = randomUUID();
  const d1 = await call('POST', '/contracts', { token: t, key, body: {
    tenantId: tenant.id, unitId: units[0].id, cycle: 'MONTH', startDate: '2026-12-06', pricePerCycle: 650000, deposit: 650000,
    goodsDeclaration: { text: 'x', agreedProhibited: true }, termsAccepted: true } });
  assert.equal(d1.status, 201);
  assert.equal(d1.body.id, 'HD1001');
  assert.equal(d1.body.firstPaymentDue, 1300000);
  const d1again = await call('POST', '/contracts', { token: t, key, body: { tenantId: tenant.id, unitId: units[0].id, cycle: 'MONTH', startDate: '2026-12-06', pricePerCycle: 650000, deposit: 650000,
    goodsDeclaration: { text: 'x', agreedProhibited: true }, termsAccepted: true } });
  assert.equal(d1again.headers.get('idempotent-replayed'), 'true');
  assert.equal(d1again.body.id, 'HD1001');
  assert.equal((await call('GET', '/contracts?filter=draft', { token: t })).body.items.length, 1); // không tạo bản ghi thứ hai
  assert.equal((await call('POST', '/contracts', { token: t, key: false, body: {} })).status, 400);
  assert.equal((await call('POST', `/contracts/HD1001/activate`, { token: t, key, body: { method: 'TRANSFER', amount: 1300000 } })).body.code, 'IDEMPOTENCY_KEY_REUSED');

  const act = `/contracts/${d1.body.id}/activate`;
  assert.equal((await call('POST', act, { token: t, body: { method: 'TRANSFER', amount: 650000 } })).body.code, 'PAYMENT_INCOMPLETE');
  assert.equal((await call('POST', act, { token: t, body: { method: 'FREE', amount: 0 } })).body.code, 'FREE_REASON_REQUIRED');
  assert.equal((await call('POST', act, { token: t, body: { method: 'CASH', amount: 1300000 } })).body.code, 'SHIFT_NOT_OPEN');
  assert.equal((await call('GET', `/units/${units[0].id}`, { token: t })).body.status, 'VACANT'); // lỗi thì không đổi gì

  const sh = await call('POST', '/shifts/open', { token: t, body: { openCash: 2000000 } });
  assert.equal(sh.status, 201);
  assert.equal((await call('POST', '/shifts/open', { token: t, body: { openCash: 1 } })).body.code, 'SHIFT_ALREADY_OPEN');

  const ok = await call('POST', act, { token: t, body: { method: 'CASH', amount: 1300000 } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.status, 'ACTIVE');
  assert.equal(ok.body.unit.status, 'RENTED');
  assert.equal((await call('POST', act, { token: t, body: { method: 'CASH', amount: 1300000 } })).body.code, 'ALREADY_PROCESSED');

  const c = (await call('GET', `/contracts/${d1.body.id}`, { token: t })).body;
  assert.equal(c.status, 'ACTIVE');
  assert.equal(c.endDate, '2027-01-05');
  assert.equal(c.unit.status, 'RENTED');
  const periods = (await call('GET', `/contracts/${d1.body.id}/periods`, { token: t })).body;
  assert.equal(periods.length, 1);
  assert.equal((await call('GET', '/deposit-entries', { token: t })).body.held, 650000);
  assert.equal((await call('GET', `/contracts/${d1.body.id}/timeline`, { token: t })).body.length, 2);

  // ngăn đã thuê: không tạo nháp mới, không xóa ngăn, không xóa hợp đồng đã kích hoạt
  assert.equal((await draft(t, tenant.id, units[0].id)).body.code, 'UNIT_NOT_VACANT');
  assert.equal((await call('DELETE', `/units/${units[0].id}`, { token: t })).status, 409);
  assert.equal((await call('DELETE', `/contracts/${d1.body.id}`, { token: t })).body.code, 'CONTRACT_NOT_DRAFT');
  assert.equal((await call('DELETE', `/tenants/${tenant.id}`, { token: t })).status, 409);
  assert.equal((await call('POST', `/tenants/${tenant.id}/anonymize`, { token: t, key: false })).body.code, 'TENANT_HAS_ACTIVE_CONTRACT');

  // ca: két = đầu ca + tiền mặt thu (gồm cọc) + thu khác − chi
  assert.equal((await call('POST', '/cash-entries', { token: t, body: { kind: 'OUT', amount: 100000, note: 'Mua băng keo' } })).status, 201);
  const shift = (await call('GET', `/shifts/${sh.body.id}`, { token: t })).body;
  assert.equal(shift.expectedInDrawer, 2000000 + 1300000 - 100000);
  const closed = await call('POST', `/shifts/${sh.body.id}/close`, { token: t, body: { countedCash: 3200000 } });
  assert.deepEqual(closed.body, { expected: 3200000, counted: 3200000, difference: 0, status: 'MATCH' });
  assert.equal((await call('POST', `/shifts/${sh.body.id}/close`, { token: t, body: { countedCash: 1 } })).body.code, 'ALREADY_PROCESSED');
  assert.equal((await call('POST', '/cash-entries', { token: t, body: { kind: 'IN', amount: 1 }, key: false })).body.code, 'SHIFT_NOT_OPEN');

  // người thuê hết hợp đồng sống mới ẩn danh được: tạo người khác để kiểm tra ẩn danh
  const t2 = await tenantOf(t, 'Khách Tạm');
  const an = await call('POST', `/tenants/${t2.id}/anonymize`, { token: t, key: false });
  assert.equal(an.status, 200);
  assert.equal(an.body.name, 'Người thuê đã ẩn danh');
  assert.equal(an.body.phone, '');
});

test('hai request cùng kích hoạt một ngăn: đúng một cái thành công', async () => {
  const t = (await register('race@example.com')).accessToken;
  const { units } = await seedSite(t);
  const [t1, t2] = [await tenantOf(t, 'Khách 1'), await tenantOf(t, 'Khách 2')];
  const d1 = (await draft(t, t1.id, units[0].id)).body;
  const d2 = (await draft(t, t2.id, units[0].id)).body; // cả hai nháp cùng ngăn trống
  const go = (id: string) => call('POST', `/contracts/${id}/activate`, { token: t, body: { method: 'TRANSFER', amount: 1300000 } });
  const rs = await Promise.all([go(d1.id), go(d2.id)]);
  const codes = rs.map((r) => r.status).sort();
  assert.deepEqual(codes, [200, 409], JSON.stringify(rs.map((r) => r.body)));
  assert.equal(rs.find((r) => r.status === 409)!.body.code, 'UNIT_NOT_VACANT');
  assert.equal((await call('GET', '/contracts?filter=active', { token: t })).body.items.length, 1);
});

test('hai request cùng Idempotency-Key song song chỉ tạo một bản ghi', async () => {
  const t = (await register('idem@example.com')).accessToken;
  const { units } = await seedSite(t);
  const tenant = await tenantOf(t);
  const key = randomUUID();
  const body = { tenantId: tenant.id, unitId: units[0].id, cycle: 'MONTH', startDate: '2026-12-06', pricePerCycle: 650000, deposit: 0,
    goodsDeclaration: { text: '', agreedProhibited: true }, termsAccepted: true };
  const rs = await Promise.all([1, 2, 3].map(() => call('POST', '/contracts', { token: t, key, body })));
  assert.ok(rs.every((r) => r.status === 201), JSON.stringify(rs.map((r) => r.body)));
  assert.equal(new Set(rs.map((r) => r.body.id)).size, 1);
  assert.equal((await call('GET', '/contracts?filter=draft', { token: t })).body.items.length, 1);
});

test('QR chuyển khoản: payload VietQR có CRC đúng; thanh toán phiếu lẻ', async () => {
  const t = (await register('qr@example.com')).accessToken;
  await seedSite(t);
  const bill = (await call('POST', '/bills', { token: t, body: { subtotal: 50000, note: 'Phí khác' }, key: false })).body;
  const qr = (await call('GET', `/bills/${bill.id}/payment-qr`, { token: t })).body;
  assert.equal(qr.amount, 50000);
  const p: string = qr.qrPayload;
  assert.ok(p.startsWith('000201010212'));
  assert.ok(p.includes('970422'), 'BIN của MB');
  // tự tính lại CRC16/CCITT-FALSE
  const body = p.slice(0, -4);
  let crc = 0xffff;
  for (const ch of body) { crc ^= ch.charCodeAt(0) << 8; for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff; }
  assert.equal(p.slice(-4), crc.toString(16).toUpperCase().padStart(4, '0'));

  assert.equal((await call('POST', '/payments', { token: t, body: { billId: bill.id, method: 'TRANSFER', amount: 10 } })).body.code, 'PAYMENT_INCOMPLETE');
  const pay = await call('POST', '/payments', { token: t, body: { billId: bill.id, method: 'TRANSFER', amount: 50000 } });
  assert.equal(pay.status, 201);
  assert.equal((await call('GET', `/bills/${bill.id}`, { token: t })).body.status, 'PAID');
  assert.equal((await call('POST', '/payments', { token: t, body: { billId: bill.id, method: 'TRANSFER', amount: 50000 } })).body.code, 'ALREADY_PROCESSED');
  assert.equal((await call('DELETE', `/bills/${bill.id}`, { token: t })).status, 409);
});

test('quy tắc cơ sở và xóa tài khoản', async () => {
  const t = await register('rules@example.com');
  const tok = t.accessToken;
  assert.equal((await call('GET', '/site/rules', { token: tok })).body.graceDays, 7);
  assert.equal((await call('PUT', '/site/rules/graceDays', { token: tok, body: { value: 5 } })).status, 200);
  assert.equal((await call('PUT', '/site/rules/graceDays', { token: tok, body: { value: -1 } })).status, 400);
  assert.equal((await call('PUT', '/site/rules/nope', { token: tok, body: { value: 1 } })).status, 404);
  assert.equal((await call('GET', '/site/rules', { token: tok })).body.graceDays, 5);
  const site = await call('PUT', '/site', { token: tok, body: { name: 'Kho A', address: '1 ABC', phone: '0900', openFrom: '07:00', openTo: '21:00', timezone: 'Asia/Ho_Chi_Minh', totalAreaCm2: 1575000 } });
  assert.equal(site.status, 200);
  assert.equal((await call('PUT', '/site', { token: tok, body: { ...site.body, timezone: 'Nowhere/City' } })).status, 400);
  assert.equal((await call('DELETE', '/me', { token: tok, body: { password: 'sai' } })).status, 401);
  assert.equal((await call('DELETE', '/me', { token: tok, body: { password: pw } })).status, 204);
  assert.equal((await call('GET', '/me', { token: tok })).status, 401);
  assert.equal((await call('POST', '/auth/login', { body: { email: 'rules@example.com', password: pw }, key: false })).status, 401);
});

test('giới hạn tần suất đăng nhập theo email', async () => {
  delete process.env.RATE_LIMIT_OFF;
  try {
    let last = 0;
    for (let i = 0; i < 12; i++) {
      last = (await call('POST', '/auth/login', { body: { email: 'victim@example.com', password: 'Wrong1234' }, key: false })).status;
    }
    assert.equal(last, 429);
  } finally { process.env.RATE_LIMIT_OFF = '1'; }
});
