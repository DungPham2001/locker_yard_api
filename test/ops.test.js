const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const mongoose = require('mongoose');
const jobs = require('../src/services/jobs');
const { addDays, daysBetween } = require('../src/lib/dates');
const { call, today, daysFromToday, draftBody } = h;

before(h.start);
after(h.stop);

const okc = async (method, path, t, body, status = 200) => {
  const r = await call(method, path, { token: t, body });
  assert.equal(r.status, status, `${method} ${path} → ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};

test('gia hạn có giảm giá trả trước; ân hạn có phí muộn tính tại thời điểm thu', async () => {
  const t = await h.token('renew@example.com');
  const { u } = await h.seedSite(t);
  const tenant = await h.newTenant(t);
  await okc('POST', '/promotions', t, { code: 'tra3', kind: 'PREPAY_PCT', value: 10, minPeriods: 3 }, 201);
  const c = await h.rent(t, tenant.id, u.A01.id);

  const pv = await okc('POST', `/contracts/${c.id}/renew/preview`, t, { periods: 3 });
  assert.deepEqual(pv, { periodsPrice: 1950000, discount: 195000, lateFee: 0, total: 1755000 });
  assert.equal((await call('POST', `/contracts/${c.id}/renew`, { token: t, body: { periods: 3, method: 'TRANSFER', amount: 1000 } })).body.code, 'PAYMENT_INCOMPLETE');
  const rn = await okc('POST', `/contracts/${c.id}/renew`, t, { periods: 3, method: 'TRANSFER', amount: 1755000 });
  assert.equal(rn.discount, 195000);
  const periods = await okc('GET', `/contracts/${c.id}/periods`, t);
  assert.equal(periods.length, 4);
  assert.equal(periods[1].fromDate, addDays(periods[0].toDate, 1)); // kỳ mới bắt đầu ngày sau toDate kỳ trước
  assert.equal(periods.slice(1).reduce((s, p) => s + p.amount, 0), 1755000);
  assert.equal((await okc('GET', `/contracts/${c.id}`, t)).endDate, rn.newEndDate);

  // hợp đồng bắt đầu cách đây 40 ngày → hết kỳ ~10 ngày trước → job chuyển ân hạn
  await okc('PUT', '/site/rules/lateFeeRule', t, { value: { type: 'PER_DAY', amount: 10000 } });
  const old = await h.rent(t, (await h.newTenant(t, 'Khách Trễ')).id, u.A02.id, { startDate: daysFromToday(-40) });
  const j = await jobs.run();
  assert.equal(j.toGrace, 1);
  assert.equal((await okc('GET', `/contracts/${old.id}`, t)).status, 'GRACE');
  assert.equal((await okc('GET', `/units/${u.A02.id}`, t)).status, 'GRACE');
  const daysLate = daysBetween(today(), (await okc('GET', `/contracts/${old.id}`, t)).endDate);
  assert.ok(daysLate > 0);
  assert.equal((await okc('GET', '/contracts/overdue', t)).items.length, 1);

  const pv2 = await okc('POST', `/contracts/${old.id}/renew/preview`, t, { periods: 1 });
  assert.equal(pv2.lateFee, daysLate * 10000);
  const rn2 = await okc('POST', `/contracts/${old.id}/renew`, t, { periods: 1, method: 'TRANSFER', amount: pv2.total });
  assert.equal(rn2.lateFee, daysLate * 10000);
  assert.equal((await okc('GET', `/contracts/${old.id}`, t)).status, 'ACTIVE');
  assert.equal((await okc('GET', `/units/${u.A02.id}`, t)).status, 'RENTED');
  const mix = await okc('GET', '/revenue/mix?range=today', t);
  assert.equal(mix.LATE_FEE, daysLate * 10000);
});

test('chuyển ngăn: tính chênh lệch ở máy chủ, ngăn cũ chờ dọn', async () => {
  const t = await h.token('move@example.com');
  const { u } = await h.seedSite(t);
  const c = await h.rent(t, (await h.newTenant(t)).id, u.A01.id);
  const pv = await okc('POST', `/contracts/${c.id}/move/preview`, t, { toUnitId: u.B01.id });
  assert.equal(pv.direction, 'COLLECT');
  assert.ok(pv.adjustAmount > 0 && pv.adjustAmount <= 1500000 - 650000);
  assert.equal((await call('POST', `/contracts/${c.id}/move`, { token: t, body: { toUnitId: u.A02.id, reason: 'x', method: 'TRANSFER' } })).status, 200); // cùng giá → NONE
  const mv = await okc('POST', `/contracts/${c.id}/move`, t, { toUnitId: u.B01.id, method: 'TRANSFER', reason: 'Cần ngăn lớn hơn' });
  assert.equal(mv.direction, 'COLLECT');
  const ct = await okc('GET', `/contracts/${c.id}`, t);
  assert.equal(ct.unit.code, 'B01');
  assert.equal(ct.pricePerCycle, 1500000);
  assert.equal((await okc('GET', `/units/${u.A02.id}`, t)).status, 'MAINTENANCE'); // ngăn cũ chờ dọn
  assert.equal((await okc('GET', `/units/${u.B01.id}`, t)).status, 'RENTED');
  assert.equal((await call('POST', `/contracts/${c.id}/move`, { token: t, body: { toUnitId: u.A02.id, method: 'CASH', reason: '' } })).body.code, 'UNIT_NOT_VACANT');
});

test('trả ngăn: hoàn cọc trừ hư hại, hoàn tiền mặt trừ két, hoa hồng đảo lại', async () => {
  const t = await h.token('end@example.com');
  const { u } = await h.seedSite(t);
  const staff = await okc('POST', '/staff', t, { name: 'Bình', position: 'RECEPTION' }, 201);
  await okc('POST', '/commission-rules', t, { name: 'Chốt hợp đồng', ratePct: 10, clawbackDays: 30 }, 201);
  const c = await h.rent(t, (await h.newTenant(t)).id, u.A01.id, { staffId: staff.id });
  const earn = (await okc('GET', '/commission-entries', t)).items;
  assert.equal(earn.length, 1); assert.equal(earn[0].amount, 65000); // 10% tiền thuê, không tính cọc

  assert.equal((await call('POST', `/contracts/${c.id}/end`, { token: t, body: { cleared: false } })).body.code, 'UNIT_NOT_CLEARED');
  assert.equal((await call('POST', `/contracts/${c.id}/end`, { token: t, body: { cleared: true, damaged: true, damageDeduction: 999999999 } })).body.code, 'DEDUCTION_TOO_LARGE');
  assert.equal((await call('POST', `/contracts/${c.id}/end`, { token: t, body: { cleared: true, damaged: true, damageDeduction: 100000 } })).body.code, 'SHIFT_NOT_OPEN');
  const sh = await okc('POST', '/shifts/open', t, { openCash: 1000000 }, 201);
  const end = await okc('POST', `/contracts/${c.id}/end`, t, { cleared: true, damaged: true, damageDeduction: 100000, note: 'Trầy cửa' });
  assert.equal(end.depositRefund, 550000);
  assert.equal(end.unitStatus, 'VACANT');
  assert.equal(end.earlyReturn, true);
  assert.equal((await okc('GET', `/units/${u.A01.id}`, t)).status, 'VACANT');
  assert.equal((await okc('GET', '/deposit-entries', t)).held, 0);
  assert.equal((await okc('GET', `/shifts/${sh.id}`, t)).expectedInDrawer, 1000000 - 550000);
  const entries = (await okc('GET', '/commission-entries', t)).items.map((e) => e.amount).sort((a, b) => a - b);
  assert.deepEqual(entries, [-65000, 65000]);
  // doanh thu không gồm cọc: 650000 tiền thuê, hoàn cọc không trừ doanh thu
  assert.equal((await okc('GET', '/revenue/summary?range=today', t)).total, 650000);
  assert.equal((await call('POST', `/contracts/${c.id}/end`, { token: t, body: { cleared: true } })).body.code, 'CONTRACT_NOT_ACTIVE');
});

test('giữ chỗ: một ngăn một giữ chỗ, hết hạn tự nhả, chuyển thành hợp đồng', async () => {
  const t = await h.token('hold@example.com');
  const { u } = await h.seedSite(t);
  const h1 = await okc('POST', '/holds', t, { unitId: u.A01.id, leadName: 'Chị Hoa', fee: 50000, days: 3 }, 201);
  assert.equal((await okc('GET', `/units/${u.A01.id}`, t)).status, 'HELD');
  assert.equal((await call('POST', '/holds', { token: t, body: { unitId: u.A01.id, leadName: 'Khác', days: 2 } })).body.code, 'HOLD_EXISTS');
  assert.equal((await call('POST', '/holds', { token: t, body: { unitId: u.A02.id, leadName: 'Dài', days: 30 } })).body.code, 'HOLD_TOO_LONG');

  await okc('POST', `/holds/${h1.id}/cancel`, t, {});
  assert.equal((await okc('GET', `/units/${u.A01.id}`, t)).status, 'VACANT');
  assert.equal((await call('POST', `/holds/${h1.id}/cancel`, { token: t, body: {} })).body.code, 'ALREADY_PROCESSED');

  const h2 = await okc('POST', '/holds', t, { unitId: u.A02.id, leadName: 'Anh Nam', days: 1 }, 201);
  await mongoose.model('Hold').updateOne({ _id: h2.id }, { $set: { expiresAt: new Date(Date.now() - 60000) } });
  assert.equal((await jobs.run()).expiredHolds, 1);
  assert.equal((await okc('GET', `/units/${u.A02.id}`, t)).status, 'VACANT');
  assert.equal((await okc('GET', `/holds/${h2.id}`, t)).status, 'EXPIRED');

  const h3 = await okc('POST', '/holds', t, { unitId: u.A03.id, leadName: 'Cô Mai', days: 2 }, 201);
  const tenant = await h.newTenant(t, 'Cô Mai');
  const body = { tenantId: tenant.id, startDate: today(), goodsDeclaration: { text: '', agreedProhibited: true }, termsAccepted: true };
  const d = await okc('POST', `/holds/${h3.id}/convert`, t, body, 201);
  assert.equal(d.status, 'DRAFT');
  assert.equal(d.firstPaymentDue, 1300000); // giá niêm yết, cọc = 1 kỳ
  assert.equal((await okc('GET', `/units/${u.A03.id}`, t)).status, 'HELD');
  const act = await okc('POST', `/contracts/${d.id}/activate`, t, { method: 'TRANSFER', amount: 1300000 });
  assert.equal(act.unit.status, 'RENTED');
  assert.equal((await okc('GET', `/holds/${h3.id}`, t)).status, 'CONVERTED');
});

test('thông báo: tính từ dữ liệu, xem/hoãn/xong lưu ở máy chủ, hoãn tối đa 3 lần', async () => {
  const t = await h.token('alerts@example.com');
  const { u } = await h.seedSite(t);
  const c = await h.rent(t, (await h.newTenant(t)).id, u.A01.id, { startDate: daysFromToday(-30) }); // hết hạn hôm qua
  await jobs.run();
  await okc('PUT', '/site/rules/graceDays', t, { value: 1 });
  const a = await okc('GET', '/alerts', t);
  const g = a.items.find((i) => i.kind === 'GRACE_END');
  assert.ok(g, JSON.stringify(a));
  assert.equal(g.group, 'DUE_NOW');
  assert.equal(g.contractId, c.id);
  assert.ok(a.unseen >= 1);
  const key = encodeURIComponent(g.key);

  await okc('POST', `/alerts/${key}/seen`, t, {});
  assert.equal((await okc('GET', '/alerts', t)).unseen, a.unseen - 1);
  for (let i = 1; i <= 3; i++) {
    const s = await okc('POST', `/alerts/${key}/snooze`, t, { until: '1h' });
    assert.equal(s.snoozedCount, i);
  }
  assert.equal((await okc('GET', '/alerts', t)).items.some((i) => i.key === g.key), false); // đang hoãn thì ẩn
  assert.equal((await call('POST', `/alerts/${key}/snooze`, { token: t, body: { until: 'tomorrow' } })).body.code, 'SNOOZE_LIMIT');
  await mongoose.model('AlertState').updateMany({}, { $set: { snoozedUntil: new Date(Date.now() - 1000) } });
  await okc('POST', `/alerts/${key}/done`, t, {});
  assert.equal((await okc('GET', '/alerts', t)).items.find((i) => i.key === g.key).group, 'DONE');
  assert.equal((await okc('GET', '/alerts?kind=TOUR', t)).items.length, 0);
  assert.equal((await okc('PATCH', '/alerts/prefs', t, { hideTenantName: true })).hideTenantName, true);
});

test('tổng quan và doanh thu: doanh thu = tiền đã thu trừ hoàn, loại cọc', async () => {
  const t = await h.token('dash@example.com');
  const { u } = await h.seedSite(t);
  await h.rent(t, (await h.newTenant(t)).id, u.A01.id);
  await h.rent(t, (await h.newTenant(t, 'Khách 2')).id, u.B01.id, { pricePerCycle: 1500000, deposit: 1500000 });
  await okc('POST', '/shifts/open', t, { openCash: 2000000 }, 201);
  const sale = await okc('POST', '/stock-items', t, { name: 'Băng keo', price: 20000, minQty: 5 }, 201);
  await okc('POST', '/stock/receive', t, { itemId: sale.id, qty: 10 }, 201);
  await okc('POST', '/sales', t, { items: [{ itemId: sale.id, qty: 3 }], method: 'CASH' }, 201);

  const d = await okc('GET', '/dashboard?range=1m', t);
  assert.equal(d.today.revenue, 650000 + 1500000 + 60000);
  assert.equal(d.revenue.total, 2210000);
  assert.equal(d.quickStats.depositHeld, 650000 + 1500000);
  assert.equal(d.quickStats.occupiedUnits, 2);
  assert.equal(d.quickStats.rentableUnits, 6);
  assert.equal(d.quickStats.occupancyPct, 33);
  assert.equal(d.quickStats.vacantUnits, 4);
  assert.equal(d.liabilities.prepaidUnused > 0, true);
  assert.equal(d.yard.statusCounts.RENTED, 2);
  assert.equal(d.occupancyByZone.find((z) => z.zone === 'A').occupied, 1);
  assert.equal(d.openShift.openCash, 2000000);
  assert.equal(d.openShift.cashCollected, 60000);
  assert.ok(d.revenue.series.length >= 28);
  assert.equal(d.revenue.deltaPct, null); // kỳ trước chưa có doanh thu

  const mix = await okc('GET', '/revenue/mix?range=1m', t);
  assert.equal(mix.RENT, 2150000); assert.equal(mix.RETAIL, 60000);
  assert.equal((await okc('GET', '/revenue/top-units?range=1m&limit=1', t))[0].unitCode, 'B01');
  assert.equal((await okc('GET', '/revenue/summary?range=7d', t)).bestDay.value, 2210000);
  assert.equal((await call('GET', '/dashboard?range=custom', { token: t })).status, 422);
  assert.equal((await okc('GET', '/revenue/daily?range=7d&limit=3', t)).length, 3);

  const report = await call('GET', '/reports/revenue?range=7d&format=csv', { token: t, raw: true });
  assert.equal(report.status, 200); assert.match(report.headers.get('content-type'), /text\/csv/);
  assert.match(report.body, /TỔNG,2210000/);
  const pdf = await call('GET', '/reports/occupancy?format=pdf', { token: t, raw: true });
  assert.match(pdf.headers.get('content-type'), /application\/pdf/); assert.ok(pdf.body.startsWith('%PDF'));
  assert.equal((await okc('GET', '/reports/occupancy', t)).rows.length, 4);
  assert.equal((await call('GET', '/reports/unknown', { token: t })).status, 404);

  await okc('POST', '/expenses', t, { title: 'Tiền điện', category: 'UTILITIES', amount: 500000, at: today() }, 201);
  await okc('POST', '/expenses', t, { title: 'Thuê mặt bằng', category: 'RENT', amount: 1000000, at: daysFromToday(-60), recurringRule: { every: 'MONTH' } }, 201);
  await okc('POST', '/sales-targets', t, { month: today().slice(0, 7), amount: 5000000 }, 201);
  const pnl = await okc('GET', '/reports/pnl', t);
  assert.equal(pnl.expenses, 1500000); assert.equal(pnl.profit, 2210000 - 1500000); assert.equal(pnl.target, 5000000);
  assert.equal((await okc('GET', '/reports/liabilities', t)).depositHeld, 2150000);

  const ex = await call('POST', '/exports', { token: t, body: { kind: 'payments', format: 'csv' } });
  assert.equal(ex.status, 202);
  const info = await okc('GET', `/exports/${ex.body.id}`, t);
  assert.equal(info.status, 'DONE');
  const dl = await call('GET', `/exports/${ex.body.id}/download`, { token: t, raw: true });
  assert.match(dl.body, /RENT/);
});

test('kho, bán hàng, dịch vụ: sổ kho chỉ ghi thêm, hết hàng thì từ chối', async () => {
  const t = await h.token('retail@example.com');
  await h.seedSite(t);
  const it = await okc('POST', '/stock-items', t, { name: 'Thùng carton', price: 15000, minQty: 5 }, 201);
  assert.equal((await call('POST', '/sales', { token: t, body: { items: [{ itemId: it.id, qty: 1 }], method: 'TRANSFER' } })).body.code, 'OUT_OF_STOCK');
  await okc('POST', '/stock/receive', t, { itemId: it.id, qty: 10, unitCost: 9000 }, 201);
  const sale = await okc('POST', '/sales', t, { items: [{ itemId: it.id, qty: 4 }, { itemId: it.id, qty: 1 }], method: 'TRANSFER' }, 201);
  assert.equal(sale.total, 75000);
  assert.equal((await okc('GET', `/stock-items/${it.id}`, t)).stock, 5);
  assert.equal((await call('POST', '/sales', { token: t, body: { items: [{ itemId: it.id, qty: 6 }], method: 'TRANSFER' } })).status, 409);
  await okc('POST', '/stock/waste', t, { itemId: it.id, qty: 1, reason: 'Ướt' }, 201);
  assert.equal((await okc('GET', '/stock-items?belowMin=true', t)).items.length, 1); // còn 4 < 5
  const take = await okc('POST', '/stock/stocktake', t, { itemId: it.id, counted: 7 }, 201);
  assert.equal(take.difference, 3);
  assert.equal((await okc('GET', `/stock-items/${it.id}`, t)).stock, 7);
  assert.equal((await okc('GET', `/stock-movements?itemId=${it.id}`, t)).items.length, 4);
  assert.equal((await call('PATCH', `/stock-movements/${take.movement.id}`, { token: t, body: { qty: 0 } })).status, 404); // sổ không có PATCH
  assert.equal((await call('DELETE', `/stock-movements/${take.movement.id}`, { token: t })).status, 404);
  assert.equal((await okc('GET', '/search?q=thung', t)).products.length, 1); // tìm không dấu

  const svc = await okc('POST', '/services', t, { name: 'Thuê xe đẩy', price: 30000 }, 201);
  const ch = await okc('POST', `/services/${svc.id}/charge`, t, { qty: 2, method: 'TRANSFER' }, 201);
  assert.equal(ch.total, 60000);
  assert.equal((await okc('GET', '/revenue/mix?range=today', t)).SERVICE, 60000);
  assert.equal((await okc('GET', '/revenue/summary?range=today', t)).total, 135000);
});

test('khách quan tâm, báo giá, ưu đãi, voucher, danh sách chờ', async () => {
  const t = await h.token('crm@example.com');
  const { u, small } = await h.seedSite(t);
  const lead = await okc('POST', '/leads', t, { name: 'Anh Tuấn', phone: '0911 222 333', source: 'SOCIAL' }, 201);
  await okc('POST', '/waitlist', t, { sizeId: small.id, leadId: lead.id }, 201);
  const match = await okc('GET', `/waitlist/match?unitId=${u.A01.id}`, t);
  assert.equal(match.entry.leadName, 'Anh Tuấn');
  await okc('POST', '/promotions', t, { code: 'sv10', kind: 'PCT_ALL', value: 10, maxUses: 1 }, 201);
  const q = await okc('POST', '/quotes', t, { unitId: u.A01.id, months: 3, promotionCode: 'SV10' });
  assert.equal(q.rent, 1950000); assert.equal(q.discount, 195000); assert.equal(q.deposit, 650000); assert.equal(q.firstPaymentTotal, 2405000);
  assert.match(q.text, /A01/);
  assert.equal((await call('POST', '/quotes', { token: t, body: { unitId: u.A01.id, months: 3, promotionCode: 'NOPE' } })).body.code, 'PROMOTION_INVALID');

  const conv = await okc('POST', `/leads/${lead.id}/convert`, t, {}, 201);
  assert.equal((await call('POST', `/leads/${lead.id}/convert`, { token: t, body: {} })).body.code, 'ALREADY_PROCESSED');
  const c1 = await h.rent(t, conv.tenantId, u.A01.id, { promotionCode: 'SV10' });
  assert.equal(c1.firstPaymentDue, 650000 - 65000 + 650000);
  assert.equal((await okc('GET', '/promotions', t)).items[0].usedCount, 1);
  // hết lượt thì không tạo nháp mới với mã đó
  const d2 = await call('POST', '/contracts', { token: t, body: draftBody((await h.newTenant(t, 'B')).id, u.A02.id, { promotionCode: 'SV10' }) });
  assert.equal(d2.body.code, 'PROMOTION_INVALID');

  const v = await okc('POST', '/vouchers', t, { value: 50000 }, 201);
  const bill = await okc('POST', '/bills', t, { subtotal: 100000, note: 'Phí khác' }, 201);
  const red = await okc('POST', `/vouchers/${v.code}/redeem`, t, { billId: bill.id });
  assert.equal(red.applied, 50000);
  assert.equal((await okc('GET', `/bills/${bill.id}`, t)).total, 50000);
  assert.equal((await call('POST', `/vouchers/${v.code}/redeem`, { token: t, body: {} })).body.code, 'VOUCHER_USED');
  assert.equal((await call('DELETE', `/vouchers/${v.id}`, { token: t })).status, 409);
});

test('ân hạn, kiểm kê cần 2 người chứng kiến, khóa giữ, ra vào, sự cố, việc cần làm, nhập liệu', async () => {
  const t = await h.token('misc@example.com');
  const { u, small } = await h.seedSite(t);
  const c = await h.rent(t, (await h.newTenant(t)).id, u.A01.id, { startDate: daysFromToday(-40) });
  await jobs.run();
  await okc('POST', '/grace-steps', t, { contractId: c.id, step: 'CONTACT_1', note: 'Gọi lần 1' }, 201);
  assert.equal((await okc('GET', `/grace-steps?contractId=${c.id}`, t)).items.length, 1);
  assert.equal((await call('PATCH', '/grace-steps/x', { token: t, body: {} })).status, 404); // sổ chỉ ghi thêm
  await okc('POST', '/contact-logs', t, { contractId: c.id, channel: 'ZALO', result: 'Chưa trả lời' }, 201);

  const s1 = await okc('POST', '/staff', t, { name: 'An', position: 'SECURITY' }, 201);
  const s2 = await okc('POST', '/staff', t, { name: 'Bình', position: 'MANAGER' }, 201);
  const inv = await okc('POST', '/inventories', t, { contractId: c.id, witnessAStaffId: s1.id, itemsText: '3 thùng' }, 201);
  assert.equal((await call('PATCH', `/inventories/${inv.id}`, { token: t, body: { final: true } })).body.code, 'WITNESSES_REQUIRED');
  assert.equal((await call('PATCH', `/inventories/${inv.id}`, { token: t, body: { witnessBStaffId: s1.id, final: true } })).body.code, 'WITNESSES_REQUIRED');
  await okc('PATCH', `/inventories/${inv.id}`, t, { witnessBStaffId: s2.id, final: true });
  assert.equal((await call('PATCH', `/inventories/${inv.id}`, { token: t, body: { itemsText: 'sửa' } })).body.code, 'INVENTORY_FINAL');

  await okc('POST', `/contracts/${c.id}/lock-hold`, t, {});
  assert.equal((await okc('GET', `/units/${u.A01.id}`, t)).status, 'LOCKED_HOLD');
  assert.equal((await call('POST', `/contracts/${c.id}/lock-hold`, { token: t, body: {} })).status, 409);
  await okc('POST', `/contracts/${c.id}/unlock-hold`, t, {});
  assert.equal((await okc('GET', `/units/${u.A01.id}`, t)).status, 'GRACE');

  const log = await okc('POST', '/access-logs', t, { unitId: u.A01.id, personName: 'Anh Huy' }, 201);
  assert.equal((await okc('GET', '/access-logs?inside=true', t)).items.length, 1);
  await okc('PATCH', `/access-logs/${log.id}`, t, { outAt: new Date(Date.now() + 1000).toISOString() });
  assert.equal((await okc('GET', '/access-logs?inside=true', t)).items.length, 0);
  assert.equal((await call('DELETE', `/access-logs/${log.id}`, { token: t })).status, 400); // xóa cần lý do
  assert.equal((await call('DELETE', `/access-logs/${log.id}?reason=Ghi+nh%E1%BA%A7m`, { token: t })).status, 204);
  const noAcc = await okc('GET', '/units/no-access?days=1', t);
  assert.ok(Array.isArray(noAcc.items));

  const inc = await okc('POST', '/incidents', t, { unitId: u.A01.id, kind: 'LEAK', description: 'Dột mái' }, 201);
  await okc('POST', `/incidents/${inc.id}/resolve`, t, { resolution: 'Đã vá' });
  assert.equal((await call('POST', `/incidents/${inc.id}/resolve`, { token: t, body: { resolution: 'x' } })).status, 409);
  const fac = await okc('POST', '/facilities', t, { name: 'Bình chữa cháy', nextDueDate: daysFromToday(3), intervalDays: 180 }, 201);
  assert.equal((await okc('GET', '/facilities/due?days=7', t)).items.length, 1);
  await okc('POST', `/facilities/${fac.id}/serviced`, t, { cost: 100000 });
  assert.equal((await okc('GET', '/facilities/due?days=7', t)).items.length, 0);

  const todo = await okc('POST', '/todos', t, { title: 'Gọi khách', dueAt: new Date().toISOString(), repeatRule: 'DAILY' }, 201);
  const rolled = await okc('POST', `/todos/${todo.id}/done`, t, {});
  assert.equal(rolled.doneAt, null); assert.ok(new Date(rolled.dueAt) > new Date(todo.dueAt));
  assert.equal((await okc('GET', '/search?q=A01', t)).units[0].code, 'A01');
  assert.equal((await okc('GET', '/search?q=0977889900', t)).tenants.length, 1);

  const bad = await call('POST', '/import/units', { token: t, body: { rows: [{ code: 'A01', zoneCode: 'A', sizeId: small.id }, { code: 'Z9', zoneCode: 'Q', sizeId: small.id }] }, key: false });
  assert.equal(bad.status, 422); assert.equal(bad.body.details.errors.length, 2);
  const dry = await okc('POST', '/import/units', t, { dryRun: true, rows: [{ code: 'A20', zoneCode: 'A', sizeId: small.id }] });
  assert.equal(dry.valid, 1);
  assert.equal((await okc('GET', '/units?q=A20', t)).items.length, 0);
  await okc('POST', '/import/units', t, { rows: [{ code: 'A20', zoneCode: 'A', sizeId: small.id }] }, 201);
  assert.equal((await okc('GET', '/units?q=A20', t)).items.length, 1);
  await okc('POST', '/import/price-list', t, { rows: [{ sizeId: small.id, listPriceMonth: 700000 }] });
  assert.equal((await okc('GET', `/unit-sizes/${small.id}`, t)).listPriceMonth, 700000);
  assert.equal((await okc('GET', '/pricing/suggestions', t)).length >= 0, true);
  assert.equal((await okc('GET', '/reports/forecast', t)).note, 'Chỉ là ước tính.');
});

test('cô lập dữ liệu cho các nhóm mới: id của tài khoản khác đều 404/422', async () => {
  const a = await h.token('iso2-a@example.com'); const b = await h.token('iso2-b@example.com');
  const { u, small } = await h.seedSite(a);
  const sb = await h.seedSite(b);
  const tenant = await h.newTenant(a);
  const c = await h.rent(a, tenant.id, u.A01.id);
  const lead = await okc('POST', '/leads', a, { name: 'X' }, 201);
  const hold = await okc('POST', '/holds', a, { unitId: u.A02.id, leadName: 'Y', days: 2 }, 201);
  const item = await okc('POST', '/stock-items', a, { name: 'Hàng', price: 1 }, 201);
  const todo = await okc('POST', '/todos', a, { title: 'T' }, 201);
  const inc = await okc('POST', '/incidents', a, { kind: 'OTHER' }, 201);
  const staff = await okc('POST', '/staff', a, { name: 'S', position: 'MANAGER' }, 201);
  const ex = (await call('POST', '/exports', { token: a, body: { kind: 'contracts' } })).body;

  const probes = [
    ['GET', `/leads/${lead.id}`], ['PATCH', `/leads/${lead.id}`, { name: 'z' }], ['DELETE', `/leads/${lead.id}`],
    ['GET', `/holds/${hold.id}`], ['DELETE', `/holds/${hold.id}`], ['GET', `/stock-items/${item.id}`], ['PATCH', `/stock-items/${item.id}`, { price: 5 }],
    ['GET', `/todos/${todo.id}`], ['GET', `/incidents/${inc.id}`], ['GET', `/staff/${staff.id}`], ['GET', `/exports/${ex.id}`], ['GET', `/exports/${ex.id}/download`],
    ['GET', `/contracts/${c.id}/receipt`], ['GET', `/tenants/${tenant.id}/emergency-contacts`],
  ];
  for (const [m, p, body] of probes) assert.equal((await call(m, p, { token: b, body })).status, 404, `${m} ${p}`);
  for (const [p, body] of [
    [`/holds/${hold.id}/cancel`, {}], [`/leads/${lead.id}/convert`, {}], [`/todos/${todo.id}/done`, {}], [`/incidents/${inc.id}/resolve`, { resolution: 'x' }],
    [`/contracts/${c.id}/renew`, { periods: 1, method: 'TRANSFER', amount: 650000 }], [`/contracts/${c.id}/end`, { cleared: true }],
    [`/contracts/${c.id}/move`, { toUnitId: sb.u.A02.id, reason: '' }], [`/contracts/${c.id}/renew/preview`, { periods: 1 }],
    [`/stock/receive`, { itemId: item.id, qty: 1 }], ['/refunds', { contractId: c.id, method: 'TRANSFER', amount: 1, reason: 'x' }],
  ]) assert.equal((await call('POST', p, { token: b, body })).status, 404, p);
  // tham chiếu chéo tài khoản khi tạo mới bị từ chối
  assert.equal((await call('POST', '/holds', { token: b, body: { unitId: u.A03.id, leadName: 'Z', days: 1 } })).status, 404);
  assert.equal((await call('POST', '/waitlist', { token: b, body: { sizeId: small.id, leadId: lead.id } })).status, 422);
  assert.equal((await call('POST', '/incidents', { token: b, body: { kind: 'OTHER', unitId: u.A01.id } })).status, 422);
  assert.equal((await call('POST', '/stock/receive', { token: b, body: { itemId: item.id, qty: 5 } })).status, 404);
  assert.equal((await call('GET', '/stock-items', { token: b })).body.items.length, 0);
  assert.equal((await call('GET', '/commission-entries', { token: b })).body.items.length, 0);
  assert.equal((await call('GET', '/payments', { token: b })).body.items.length, 0);
});

test('xóa tài khoản qua đường dẫn web và dọn khóa chống lặp', async () => {
  const t = await h.token('web-del@example.com');
  const { u } = await h.seedSite(t);
  await h.rent(t, (await h.newTenant(t)).id, u.A01.id);
  const id = (await call('GET', '/me', { token: t })).body.id;
  assert.ok(await mongoose.model('Receipt').countDocuments({ _id: { $regex: `^idem\\|${id}\\|` } }) > 0, 'bulk calls with a key left receipts');
  assert.equal((await call('POST', '/auth/delete-account', { body: { email: 'web-del@example.com', password: 'sai' }, key: false })).status, 401);
  assert.equal((await call('POST', '/auth/delete-account', { body: { email: 'web-del@example.com', password: 'Passw0rdX' }, key: false })).status, 204);
  assert.equal((await call('GET', '/me', { token: t })).status, 401);
  assert.equal((await h.raw('GET', '/account/delete')).status, 200);
  assert.equal(await mongoose.model('Receipt').countDocuments({ _id: { $regex: `^idem\\|${id}\\|` } }), 0);
  for (const name of ['Zone', 'Unit', 'UnitSize', 'Site', 'BankInfo']) assert.equal(await mongoose.model(name).countDocuments({ accountId: id }), 0, name);
});
