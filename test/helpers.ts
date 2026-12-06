import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { createDb } from '../src/db/driver';
import type { Db } from '../src/db/driver';
import { migrate } from '../src/db/migrate';
import { createApp } from '../src/app';
import { addDays, todayIn } from '../src/lib/util';

process.env.RATE_LIMIT_OFF = '1';
process.env.DASHBOARD_CACHE_SEC = '0';

export let base = '';
export let db: Db;
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
export const today = () => todayIn('Asia/Ho_Chi_Minh');
export const daysFromToday = (n: number) => addDays(today(), n);

export async function start() {
  db = await createDb({ memory: true });
  await migrate(db);
  server = createApp(db).listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
export async function stop() { server.close(); await db.close(); }

export async function call(method: string, path: string, o: { token?: string; body?: unknown; key?: string | false; raw?: boolean } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (o.token) headers.Authorization = `Bearer ${o.token}`;
  if (o.key !== false && method === 'POST') headers['Idempotency-Key'] = o.key ?? randomUUID();
  const res = await fetch(base + '/v1' + path, { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
  const text = await res.text();
  let body: any = text;
  if (!o.raw && text) { try { body = JSON.parse(text); } catch { /* giữ nguyên chữ */ } }
  return { status: res.status, body, headers: res.headers };
}

export const pw = 'Passw0rdX';
export async function register(email: string): Promise<string> {
  const r = await call('POST', '/auth/register', { body: { email, password: pw, displayName: 'Lan', phone: '0900000000' }, key: false });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.accessToken;
}

/** Cơ sở mẫu: dãy A (4 ngăn cỡ nhỏ), dãy B (2 ngăn cỡ lớn), có ngân hàng. */
export async function seedSite(t: string) {
  const ok = async (p: string, body: unknown, method = 'POST') => { const r = await call(method, p, { token: t, body, key: false }); assert.ok(r.status < 300, `${method} ${p} → ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
  await ok('/zones', { code: 'A', name: 'Dãy A' }); await ok('/zones', { code: 'B', name: 'Dãy B' });
  const small = await ok('/unit-sizes', { name: 'Nhỏ', lengthCm: 300, widthCm: 100, heightCm: 240, listPriceMonth: 650000 });
  const big = await ok('/unit-sizes', { name: 'Lớn', lengthCm: 500, widthCm: 200, heightCm: 240, listPriceMonth: 1500000 });
  await ok('/units/bulk-create', { zoneCode: 'A', count: 4, sizeId: small.id });
  await ok('/units/bulk-create', { zoneCode: 'B', count: 2, sizeId: big.id });
  await ok('/bank-info', { bankCode: 'MB', accountNo: '0123456789', holderName: 'NGUYEN VAN A' }, 'PUT');
  const units = (await call('GET', '/units', { token: t })).body.items as any[];
  const byCode = Object.fromEntries(units.map((u) => [u.code, u]));
  return { small, big, units, u: byCode };
}

export const newTenant = async (t: string, name = 'Phạm Quang Huy') => (await call('POST', '/tenants', { token: t, body: { name, phone: '0977 889 900' }, key: false })).body;

export const draftBody = (tenantId: string, unitId: string, extra: object = {}) => ({
  tenantId, unitId, cycle: 'MONTH', startDate: today(), pricePerCycle: 650000, deposit: 650000,
  goodsDeclaration: { text: 'Đồ gia dụng', agreedProhibited: true }, termsAccepted: true, ...extra,
});

/** Tạo nháp rồi kích hoạt bằng chuyển khoản (không cần ca). */
export async function rent(t: string, tenantId: string, unitId: string, extra: object = {}, pay: { method?: string } = {}) {
  const d = await call('POST', '/contracts', { token: t, body: draftBody(tenantId, unitId, extra) });
  assert.equal(d.status, 201, JSON.stringify(d.body));
  const a = await call('POST', `/contracts/${d.body.id}/activate`, { token: t, body: { method: pay.method ?? 'TRANSFER', amount: d.body.firstPaymentDue } });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  return d.body as { id: string; firstPaymentDue: number };
}
