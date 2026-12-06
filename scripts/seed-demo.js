/**
 * Demo account with a full set of data, created through the API itself (same rules as the app).
 *   npm run seed:demo                 (DEMO_EMAIL / DEMO_PASSWORD optional; DEMO_RESET=1 recreates it)
 */
process.env.RATE_LIMIT = 'off';
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const config = require('../src/config');
const { Account } = require('../src/models');
const accounts = require('../src/services/accounts');
const jobs = require('../src/services/jobs');
const { addDays } = require('../src/lib/time');
const { todayIn } = require('../src/lib/util');
const app = require('../src/app');

const EMAIL = (process.env.DEMO_EMAIL || 'adminlocker@gmail.com').toLowerCase();
const PASSWORD = process.env.DEMO_PASSWORD || 'Demo12345';
let base = '';
let token = '';
const today = todayIn(config.timezone);
const day = (n) => addDays(today, n);

async function call(method, path, body, key = true) {
  const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  if (key && method === 'POST') headers['Idempotency-Key'] = randomUUID();
  const res = await fetch(`${base}/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  const out = text ? JSON.parse(text) : null;
  if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${text}`);
  return out;
}

async function main() {
  await mongoose.connect(config.mongoUri);
  const old = await Account.findOne({ emailLower: EMAIL }).lean();
  if (old) {
    if (!process.env.DEMO_RESET) { console.log(`${EMAIL} already exists (DEMO_RESET=1 to recreate)`); await mongoose.disconnect(); return; }
    await accounts.wipe(old._id);
  }
  const server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;

  token = (await call('POST', '/auth/register', { email: EMAIL, password: PASSWORD, displayName: 'Chị Lan (demo)', phone: '0901234567' }, false)).accessToken;

  await call('PUT', '/site', { name: 'Kho LockerYard Quận 7', address: '12 Nguyễn Thị Thập, Q.7, TP.HCM', phone: '0901234567', openFrom: '07:00', openTo: '21:00', timezone: config.timezone, totalAreaCm2: 1200000 });
  await call('PUT', '/bank-info', { bankCode: 'MB', accountNo: '0123456789', holderName: 'NGUYEN THI LAN' });
  await call('PUT', '/site/rules/graceDays', { value: 7 });
  await call('PUT', '/site/rules/lateFeeRule', { value: { type: 'PER_DAY', amount: 20000 } });
  for (const [kind, title, body] of [
    ['EARLY_RETURN', 'Trả sớm', 'Trả ngăn trước hạn không hoàn lại tiền thuê của kỳ đang chạy.'],
    ['DEPOSIT_REFUND', 'Hoàn cọc', 'Cọc được hoàn khi trả ngăn sạch sẽ, trừ chi phí hư hại (nếu có).'],
    ['EXPIRY_GRACE', 'Quá hạn', 'Sau hạn có 7 ngày ân hạn; quá ân hạn tính phí 20.000đ/ngày.'],
    ['PROHIBITED_GOODS', 'Hàng cấm', 'Cấm chứa chất cháy nổ, hàng lậu, thực phẩm tươi sống, động vật.'],
    ['LIABILITY', 'Trách nhiệm', 'Kho không chịu trách nhiệm với hàng hóa không khai báo giá trị.'],
  ]) await call('POST', '/policies', { kind, title, body });
  await call('POST', '/closed-dates', { date: day(20), note: 'Nghỉ lễ' });

  // yard
  for (const [code, name, sort] of [['A', 'Dãy A (tầng trệt)', 1], ['B', 'Dãy B (tầng trệt)', 2], ['C', 'Dãy C (lầu 1)', 3]]) await call('POST', '/zones', { code, name, level: 'AISLE', sort });
  const small = await call('POST', '/unit-sizes', { name: 'Nhỏ 3m²', lengthCm: 300, widthCm: 100, heightCm: 240, listPriceMonth: 650000 });
  const mid = await call('POST', '/unit-sizes', { name: 'Vừa 6m²', lengthCm: 300, widthCm: 200, heightCm: 240, listPriceMonth: 1200000 });
  const big = await call('POST', '/unit-sizes', { name: 'Lớn 10m²', lengthCm: 500, widthCm: 200, heightCm: 240, listPriceMonth: 1900000 });
  await call('POST', '/units/bulk-create', { zoneCode: 'A', count: 10, sizeId: small.id });
  await call('POST', '/units/bulk-create', { zoneCode: 'B', count: 6, sizeId: mid.id });
  await call('POST', '/units/bulk-create', { zoneCode: 'C', count: 4, sizeId: big.id });
  const units = (await call('GET', '/units?limit=100')).items;
  const U = Object.fromEntries(units.map((u) => [u.code, u]));

  // staff and commission
  const staff = await call('POST', '/staff', { name: 'Trần Văn Bảo', phone: '0912345678', position: 'RECEPTION' });
  const guard = await call('POST', '/staff', { name: 'Lê Minh Hải', phone: '0923456789', position: 'SECURITY' });
  await call('POST', '/staff', { name: 'Phạm Thu Hà', phone: '0934567890', position: 'MANAGER' });
  await call('POST', '/commission-rules', { name: 'Hoa hồng 5%', ratePct: 5, clawbackDays: 30, active: true });
  await call('POST', '/staff-schedules', { staffId: staff.id, date: today, fromTime: '07:00', toTime: '15:00' });
  await call('POST', '/staff-schedules', { staffId: guard.id, date: today, fromTime: '15:00', toTime: '21:00' });

  // pricing
  await call('POST', '/promotions', { code: 'TRA3', name: 'Trả 3 kỳ giảm 10%', kind: 'PREPAY_PCT', value: 10, minPeriods: 3 });
  await call('POST', '/promotions', { code: 'CHAO20', name: 'Giảm 20% kỳ đầu', kind: 'PCT_FIRST', value: 20, validTo: day(60) });
  await call('POST', '/vouchers', { value: 100000, oneTime: true });

  // tenants
  const names = ['Nguyễn Văn An', 'Trần Thị Bích', 'Lê Hoàng Cường', 'Phạm Quang Dũng', 'Võ Thị Em', 'Đặng Gia Phúc', 'Bùi Thanh Giang', 'Hoàng Minh Huy', 'Công ty TNHH Sao Mai'];
  const T = [];
  for (const [i, name] of names.entries()) {
    T.push(await call('POST', '/tenants', { name, phone: `09${String(10000000 + i * 1111111).slice(0, 8)}`, email: `khach${i + 1}@example.com`, address: 'TP.HCM', kind: i === 8 ? 'BUSINESS' : 'INDIVIDUAL', goodsDeclaration: 'Đồ gia dụng, hồ sơ, hàng online' }));
  }
  await call('POST', `/tenants/${T[0].id}/emergency-contacts`, { name: 'Nguyễn Thị Mai', phone: '0987654321', relation: 'Vợ' });
  await call('POST', `/tenants/${T[8].id}/authorized-persons`, { name: 'Lý Văn Kho', phone: '0976543210', note: 'Thủ kho công ty' });

  // cash shift, then contracts in different states
  await call('POST', '/shifts/open', { openCash: 2000000 });
  const rent = async (tenant, unit, o = {}, method = 'TRANSFER') => {
    const d = await call('POST', '/contracts', {
      tenantId: tenant.id, unitId: unit.id, cycle: 'MONTH', startDate: day(-10), pricePerCycle: unit.listPriceMonth, deposit: unit.listPriceMonth,
      goodsDeclaration: { text: 'Đồ gia dụng', agreedProhibited: true }, termsAccepted: true, ...o,
    });
    await call('POST', `/contracts/${d.id}/activate`, { method, amount: d.firstPaymentDue });
    return d;
  };
  const c1 = await rent(T[0], U.A01, { staffId: staff.id }, 'CASH');
  await rent(T[1], U.A02, { startDate: day(-3), promotionCode: 'CHAO20' });
  const c3 = await rent(T[2], U.A03, { startDate: day(-25) }); // expires in ~5 days
  await rent(T[3], U.B01, { startDate: day(-40) }, 'CASH'); // period over -> grace
  const c5 = await rent(T[4], U.B02, { startDate: day(-70), cycle: 'MONTH' }); // grace too
  await rent(T[5], U.C01, { startDate: day(-60) });
  await rent(T[8], U.C02, { startDate: day(-90) });
  const done = await rent(T[6], U.A04, { startDate: day(-45) });
  await call('POST', `/contracts/${done.id}/end`, { cleared: true, damaged: true, damageDeduction: 50000, note: 'Trầy cửa', refundMethod: 'CASH' });
  await call('POST', `/contracts/${c1.id}/renew`, { periods: 3, method: 'TRANSFER', amount: 1755000 });
  await call('POST', '/contracts', {
    tenantId: T[7].id, unitId: U.A05.id, cycle: 'MONTH', startDate: day(1), pricePerCycle: 650000, deposit: 650000,
    goodsDeclaration: { text: 'Hàng online', agreedProhibited: true }, termsAccepted: true,
  }); // draft
  await jobs.run(); // expired periods -> GRACE
  void c3; void c5;

  // CRM
  const lead1 = await call('POST', '/leads', { name: 'Chị Hoa', phone: '0965432198', need: 'Cần ngăn 6m² để đồ 3 tháng', source: 'SOCIAL', callbackAt: new Date(Date.now() + 86400000).toISOString() });
  const lead2 = await call('POST', '/leads', { name: 'Anh Nam', phone: '0954321987', need: 'Kho nhỏ chứa hàng', source: 'SIGNAGE' });
  await call('POST', '/holds', { unitId: U.A06.id, leadName: 'Chị Hoa', fee: 100000, days: 3 });
  await call('POST', '/tours', { leadId: lead2.id, unitId: U.A07.id, staffId: staff.id, startAt: new Date(Date.now() + 3 * 3600000).toISOString(), note: 'Xem kho chiều nay' });
  await call('POST', '/waitlist', { sizeId: big.id, leadId: lead1.id });
  await call('POST', '/units/bulk-status', { unitIds: [U.A10.id], status: 'MAINTENANCE', reason: 'Sửa cửa cuốn' });

  // operations
  await call('POST', '/access-logs', { unitId: U.A01.id, personName: 'Nguyễn Văn An' });
  const acc = await call('POST', '/access-logs', { unitId: U.B01.id, personName: 'Phạm Quang Dũng' });
  await call('PATCH', `/access-logs/${acc.id}`, {});
  await call('POST', '/incidents', { unitId: U.B03.id, kind: 'LEAK', description: 'Nước thấm tường góc ngăn B03' });
  await call('POST', '/complaints', { tenantId: T[1].id, subject: 'Đèn hành lang tối', description: 'Dãy A thiếu sáng buổi tối' });
  await call('POST', '/inspections', { title: 'Kiểm tra PCCC', dueDate: day(2), note: 'Bình chữa cháy dãy A, B' });
  const fac = await call('POST', '/facilities', { name: 'Bình chữa cháy dãy A', category: 'PCCC', nextDueDate: day(5), intervalDays: 180 });
  await call('POST', `/facilities/${fac.id}/serviced`, { text: 'Kiểm định định kỳ', cost: 300000 });
  await call('POST', '/security-devices', { name: 'Camera cổng chính', kind: 'CAMERA', location: 'Cổng' });
  await call('POST', '/utility-readings', { kind: 'ELECTRIC', reading: 12345, at: today });
  await call('POST', '/todos', { title: 'Gọi khách hết hạn tuần này', dueAt: new Date(Date.now() + 86400000).toISOString() });
  await call('POST', '/notes', { text: 'Đặt thêm khóa dự phòng cho dãy B' });

  // retail and expenses
  const tape = await call('POST', '/stock-items', { name: 'Băng keo', price: 25000, minQty: 5, unitLabel: 'cuộn' });
  const lock = await call('POST', '/stock-items', { name: 'Khóa số', price: 90000, minQty: 3, unitLabel: 'cái' });
  await call('POST', '/stock/receive', { itemId: tape.id, qty: 20, unitCost: 15000 });
  await call('POST', '/stock/receive', { itemId: lock.id, qty: 10, unitCost: 60000 });
  await call('POST', '/sales', { items: [{ itemId: tape.id, qty: 2 }, { itemId: lock.id, qty: 1 }], method: 'CASH' });
  const svc = await call('POST', '/services', { name: 'Hỗ trợ bốc xếp', price: 150000, unitLabel: 'lần' });
  await call('POST', `/services/${svc.id}/charge`, { tenantId: T[0].id, qty: 1, method: 'TRANSFER' });
  await call('POST', '/suppliers', { name: 'Cửa hàng văn phòng phẩm An Phát', phone: '0281234567' });
  await call('POST', '/expenses', { title: 'Tiền điện', category: 'UTILITIES', amount: 1800000, at: day(-5) });
  await call('POST', '/expenses', { title: 'Lương lễ tân', category: 'SALARY', amount: 8000000, at: day(-3), recurringRule: { every: 'MONTH' } });
  await call('POST', '/sales-targets', { month: today.slice(0, 7), amount: 25000000 });

  server.close();
  console.log(`Demo account ready:\n  email:    ${EMAIL}\n  password: ${PASSWORD}`);
  await mongoose.disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
