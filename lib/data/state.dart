import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../core/icons.dart';
import '../core/theme.dart';
import '../core/format.dart';
import 'models.dart';

class Bucket {
  final String label;
  final int value;
  const Bucket(this.label, this.value);
}

/// In-memory store. Replace the seed + mutators with calls to the
/// LockerYard REST API (`/v1/...`) when the backend is connected.
class AppState extends ChangeNotifier {
  AppState() {
    _seed();
  }

  // ── session / settings ──
  bool signedIn = false;
  bool onboarded = false;
  bool setupDone = false;
  String userName = 'Nguyễn Hoàng Long';
  String email = 'long@lockeryard.vn';
  String phone = '0903 456 789';
  String siteName = 'Kho Tân Phú';
  String siteAddr = '128 Lũy Bán Bích, Tân Phú, TP.HCM';
  String sitePhone = '0903 456 789';
  String hours = '07:00 – 21:00';
  ThemeMode themeMode = ThemeMode.light;
  String lang = 'vi';
  bool hideTenantNames = false;
  Period period = Period.m1;
  DateTimeRange? customRange;
  DateTime serverAt = DateTime.now();
  int graceDays = 7;
  int holdDays = 3;
  int lateFeePct = 5;

  final DateTime now = DateTime.now();

  void signIn() {
    signedIn = true;
    notifyListeners();
  }

  void signOut() {
    signedIn = false;
    notifyListeners();
  }

  void setTheme(ThemeMode m) {
    themeMode = m;
    notifyListeners();
  }

  void setPeriod(Period p, {DateTimeRange? range}) {
    period = p;
    customRange = range;
    notifyListeners();
  }

  void refresh() {
    serverAt = DateTime.now();
    notifyListeners();
  }

  void touch() => notifyListeners();

  // ── data ──
  late List<UnitSize> sizes;
  late List<Unit> units;
  late List<Tenant> tenants;
  late List<Contract> contracts;
  late List<AlertItem> alerts;
  late List<Lead> leads;
  late List<Staff> staff;
  late List<Product> products;
  late List<Expense> expenses;
  late List<Incident> incidents;
  late List<AccessEntry> access;
  final List<String> waitlist = ['Chị Mai Phương · cỡ Vừa', 'Anh Quốc Bảo · cỡ Lớn'];
  bool shiftOpen = true;
  int shiftOpenCash = 2000000;
  int shiftCollected = 4850000;
  int monthGoal = 62000000;
  List<bool> startChecks = [true, false, false, true, false, false, false];

  UnitSize size(String id) => sizes.firstWhere((s) => s.id == id);
  Tenant? tenantOf(String? id) => tenants.where((t) => t.id == id).firstOrNull;
  Contract? contractOf(String? id) => contracts.where((c) => c.id == id).firstOrNull;
  Unit? unitById(String id) => units.where((u) => u.id == id).firstOrNull;
  String tname(String? id) {
    final t = tenantOf(id);
    if (t == null) return '—';
    return hideTenantNames ? '${t.name.split(' ').first} ••••' : t.name;
  }

  int count(UStatus s) => units.where((u) => u.status == s).length;
  double m2(Unit u) => size(u.sizeId).m2 * u.mult;
  double get totalM2 => units.fold(0.0, (a, u) => a + m2(u));
  double get rentedM2 => units.where((u) => u.status == UStatus.rented || u.status == UStatus.grace || u.status == UStatus.locked).fold(0.0, (a, u) => a + m2(u));
  int get occupiedCount => units.where((u) => const [UStatus.rented, UStatus.grace, UStatus.locked].contains(u.status)).length;
  int get rentableCount => units.where((u) => u.status != UStatus.retired && u.status != UStatus.maint).length;
  double get occupancy => rentableCount == 0 ? 0 : occupiedCount / rentableCount;
  int get depositHeld => contracts.where((c) => c.status != CStatus.ended && c.status != CStatus.draft).fold(0, (a, c) => a + c.deposit);
  int get prepaidLiability => contracts
      .where((c) => c.status == CStatus.active)
      .fold(0, (a, c) => a + (c.daysLeft(now).clamp(0, 365) / 30 * c.price).round());

  // ── revenue series (deterministic mock) ──
  List<Bucket> revenue(Period p) {
    final r = math.Random(p.index * 31 + 7);
    List<Bucket> gen(int n, String Function(int) lab, int base, int spread) =>
        List.generate(n, (i) => Bucket(lab(i), base + r.nextInt(spread) + (i % 7 == 5 ? spread ~/ 2 : 0)));
    String wd(int back) {
      final d = now.subtract(Duration(days: back));
      return dm(d);
    }

    switch (p) {
      case Period.today:
        return gen(12, (i) => '${7 + i}h', 120000, 900000);
      case Period.d7:
        return gen(7, (i) => wd(6 - i), 700000, 2300000);
      case Period.d14:
        return gen(14, (i) => wd(13 - i), 700000, 2300000);
      case Period.m1:
        return gen(30, (i) => wd(29 - i), 600000, 2400000);
      case Period.m3:
        return gen(13, (i) => 'T${13 - i}', 9000000, 9000000);
      case Period.m6:
        return gen(26, (i) => 'T${26 - i}', 9000000, 9000000);
      case Period.y1:
        return gen(12, (i) => 'Th${((now.month - 11 + i - 1) % 12) + 1}', 38000000, 26000000);
      case Period.all:
        return gen(18, (i) => 'Th${((now.month - 17 + i - 1) % 12) + 1}', 24000000, 36000000);
      case Period.custom:
        final days = customRange == null ? 10 : customRange!.duration.inDays.clamp(1, 60) + 1;
        return gen(days, (i) => dm((customRange?.start ?? now.subtract(const Duration(days: 9))).add(Duration(days: i))), 600000, 2400000);
    }
  }

  int revenueTotal(Period p) => revenue(p).fold(0, (a, b) => a + b.value);
  int revenuePrev(Period p) => (revenueTotal(p) * (p == Period.today ? 0.82 : 0.91)).round();

  Map<String, int> mixOf(Period p) {
    final t = revenueTotal(p);
    return {
      'Tiền thuê': (t * .78).round(),
      'Phí dịch vụ': (t * .09).round(),
      'Bán hàng': (t * .10).round(),
      'Phí gia hạn muộn': (t * .03).round(),
    };
  }

  // ── actions ──
  int _seq = 100;
  String nid(String p) => '$p${_seq++}';

  Contract? createContract({
    required String tenantId,
    required String unitId,
    required String cycle,
    required int periods,
    required int price,
    required int deposit,
  }) {
    final u = unitById(unitId);
    if (u == null) return null;
    final days = cycle == 'Tuần' ? 7 : cycle == 'Quý' ? 91 : 30;
    final c = Contract(
      id: nid('HD'),
      tenantId: tenantId,
      unitId: unitId,
      start: now,
      end: now.add(Duration(days: days * periods)),
      cycle: cycle,
      price: price,
      deposit: deposit,
      history: ['${dmy(now)} · Thu kỳ đầu và cọc, hợp đồng có hiệu lực'],
    );
    contracts.insert(0, c);
    u.status = UStatus.rented;
    u.contractId = c.id;
    shiftCollected += price * periods + deposit;
    notifyListeners();
    return c;
  }

  void renew(Contract c, int periods) {
    final days = c.cycle == 'Tuần' ? 7 : c.cycle == 'Quý' ? 91 : 30;
    final base = c.end.isBefore(now) ? now : c.end;
    c.end = base.add(Duration(days: days * periods));
    c.status = CStatus.active;
    final u = unitById(c.unitId);
    if (u != null) u.status = UStatus.rented;
    c.history.insert(0, '${dmy(now)} · Gia hạn $periods kỳ, đã thu ${money(c.price * periods)}');
    shiftCollected += c.price * periods;
    notifyListeners();
  }

  void returnUnit(Contract c) {
    c.status = CStatus.ended;
    c.history.insert(0, '${dmy(now)} · Trả ngăn, hoàn cọc ${money(c.deposit)}');
    final u = unitById(c.unitId);
    if (u != null) {
      u.status = UStatus.vacant;
      u.contractId = null;
    }
    notifyListeners();
  }

  void moveUnit(Contract c, String toUnitId) {
    final from = unitById(c.unitId);
    final to = unitById(toUnitId);
    if (to == null) return;
    from?.status = UStatus.maint;
    from?.contractId = null;
    from?.note = 'Chờ dọn sau khi chuyển ngăn';
    to.status = UStatus.rented;
    to.contractId = c.id;
    c.history.insert(0, '${dmy(now)} · Chuyển ngăn ${from?.code} sang ${to.code}');
    c.unitId = toUnitId;
    notifyListeners();
  }

  void holdUnit(Unit u, String who) {
    u.status = UStatus.held;
    u.note = 'Giữ cho $who đến ${dm(now.add(Duration(days: holdDays)))}';
    notifyListeners();
  }

  void releaseHold(Unit u) {
    u.status = UStatus.vacant;
    u.note = '';
    notifyListeners();
  }

  /// Merge two adjacent vacant units of the same row into one big unit.
  String? mergeUnits(Unit a, Unit b) {
    if (a.zone != b.zone) return 'Hai ngăn phải cùng một dãy.';
    if (a.status != UStatus.vacant || b.status != UStatus.vacant) return 'Chỉ gộp được khi cả hai ngăn đang trống.';
    final l = a.col < b.col ? a : b;
    final r = a.col < b.col ? b : a;
    if (l.col + l.span != r.col) return 'Hai ngăn phải liền kề nhau.';
    if (l.sizeId != r.sizeId) return 'Hai ngăn phải cùng cỡ.';
    final m = Unit(
      id: nid('U'),
      code: '${l.code}+${r.code.substring(1)}',
      zone: l.zone,
      sizeId: l.sizeId,
      col: l.col,
      span: l.span + r.span,
      mult: l.mult + r.mult,
      kind: l.kind,
      tags: {...l.tags, ...r.tags}.toList(),
      note: 'Gộp từ ${l.code} và ${r.code} bằng vách di động',
    );
    final i = units.indexOf(l);
    units.remove(l);
    units.remove(r);
    units.insert(i.clamp(0, units.length), m);
    notifyListeners();
    return null;
  }

  /// Split a merged unit back into base units (code letters + number).
  String? splitUnit(Unit u) {
    if (u.mult < 2) return 'Ngăn này chưa được gộp.';
    if (u.status != UStatus.vacant) return 'Chỉ tách được khi ngăn đang trống.';
    final base = u.span ~/ u.mult;
    final n = int.tryParse(u.code.substring(1, u.code.indexOf('+'))) ?? 1;
    final i = units.indexOf(u);
    units.remove(u);
    for (var k = 0; k < u.mult; k++) {
      units.insert(i + k, Unit(id: nid('U'), code: '${u.zone}${(n + k).toString().padLeft(2, '0')}', zone: u.zone, sizeId: u.sizeId, col: u.col + k * base, span: base, kind: u.kind, tags: u.tags));
    }
    notifyListeners();
    return null;
  }

  void setUnitStatus(Unit u, UStatus s) {
    u.status = s;
    notifyListeners();
  }

  Tenant addTenant(String name, String phone, String kind, {String email = '', String note = ''}) {
    final t = Tenant(nid('NT'), name, phone, kind: kind, email: email, note: note);
    tenants.insert(0, t);
    notifyListeners();
    return t;
  }

  void addExpense(String title, String cat, int amount) {
    expenses.insert(0, Expense(nid('CP'), title, cat, amount, now));
    notifyListeners();
  }

  void addLead(String name, String phone, String need, String source) {
    leads.insert(0, Lead(nid('LD'), name, phone, need, source, dm(now.add(const Duration(days: 1)))));
    notifyListeners();
  }

  void addIncident(String kind, String text, String unit) {
    incidents.insert(0, Incident(nid('SC'), kind, text, unit, now, false));
    notifyListeners();
  }

  void addAccess(String unit, String who, {bool out = false}) {
    access.insert(0, AccessEntry(nid('RV'), unit, who, now, out ? now : null));
    notifyListeners();
  }

  void closeAlert(AlertItem a) {
    a.group = AlertGroup.done;
    notifyListeners();
  }

  void snooze(AlertItem a) {
    if (a.snoozed >= 3) return;
    a.snoozed++;
    a.group = AlertGroup.soon;
    notifyListeners();
  }

  int get unseen => alerts.where((a) => a.group != AlertGroup.done).length;

  // ── seed ──
  void _seed() {
    sizes = const [
      UnitSize('S', 'Nhỏ', 150, 200, 240, 650000),
      UnitSize('M', 'Vừa', 200, 300, 240, 1250000),
      UnitSize('L', 'Lớn', 300, 400, 260, 2400000),
      UnitSize('P', 'Chỗ đậu xe', 250, 500, 0, 1800000),
    ];
    units = [];
    void row(String z, int n, String size, int span, String kind) {
      for (var i = 0; i < n; i++) {
        units.add(Unit(id: '$z${i + 1}', code: '$z${(i + 1).toString().padLeft(2, '0')}', zone: z, sizeId: size, col: i * span, span: span, kind: kind));
      }
    }

    row('A', 12, 'S', 1, 'Ngăn kín');
    row('B', 6, 'M', 2, 'Ngăn kín');
    row('C', 4, 'L', 3, 'Ngăn có mái che');
    row('D', 3, 'P', 4, 'Chỗ đậu xe');
    for (final u in units) {
      if (u.zone == 'A' && (u.col == 2 || u.col == 3)) u.tags = ['Gần cửa'];
      if (u.zone == 'B' && u.col < 4) u.tags = ['Có điện'];
      if (u.zone == 'C') u.tags = ['Chịu tải', 'Thông gió'];
    }

    tenants = [
      Tenant('T1', 'Trần Minh Khoa', '0912 345 678', kind: 'Cá nhân', tags: ['Khách quen']),
      Tenant('T2', 'Công ty TNHH Gốm Sài Gòn', '028 3822 1199', kind: 'Doanh nghiệp', tags: ['Doanh nghiệp'], group: 'Gốm Sài Gòn'),
      Tenant('T3', 'Lê Thị Bích Ngọc', '0938 112 233', kind: 'Sinh viên'),
      Tenant('T4', 'Phạm Quang Huy', '0977 889 900', kind: 'Cá nhân', tags: ['Cần nhắc']),
      Tenant('T5', 'Võ Thị Thu Hà', '0905 667 788', kind: 'Cá nhân'),
      Tenant('T6', 'Shop Nắng Mới', '0918 221 330', kind: 'Doanh nghiệp', tags: ['Doanh nghiệp'], group: 'Nắng Mới'),
      Tenant('T7', 'Đặng Văn Tài', '0966 120 450', kind: 'Cá nhân'),
      Tenant('T8', 'Ngô Hải Yến', '0944 551 207', kind: 'Sinh viên'),
      Tenant('T9', 'Bùi Anh Dũng', '0988 774 411', kind: 'Cá nhân', tags: ['Khách quen']),
      Tenant('T10', 'Hoàng Thị Lan', '0933 009 221', kind: 'Cá nhân'),
      Tenant('T11', 'Công ty Nội thất Mộc An', '028 3911 7788', kind: 'Doanh nghiệp', group: 'Mộc An'),
      Tenant('T12', 'Trịnh Đức Thịnh', '0902 660 118', kind: 'Cá nhân'),
      Tenant('T13', 'Lý Mỹ Duyên', '0919 330 447', kind: 'Cá nhân'),
    ];

    contracts = [];
    void rent(String unit, String tenant, int daysLeft, {String cycle = 'Tháng', CStatus st = CStatus.active, int? price}) {
      final u = units.firstWhere((x) => x.id == unit);
      final sz = size(u.sizeId);
      final cyclePrice = price ?? (cycle == 'Tuần' ? (sz.priceMonth / 4).round() : cycle == 'Quý' ? (sz.priceMonth * 2.8).round() : sz.priceMonth);
      final len = cycle == 'Tuần' ? 7 : cycle == 'Quý' ? 91 : 30;
      final end = now.add(Duration(days: daysLeft));
      final c = Contract(
        id: 'HD${contracts.length + 1}'.padRight(2),
        tenantId: tenant,
        unitId: unit,
        start: end.subtract(Duration(days: len * 3)),
        end: end,
        cycle: cycle,
        price: cyclePrice,
        deposit: sz.priceMonth,
        status: st,
        history: [
          '${dmy(end.subtract(Duration(days: len * 3)))} · Thu kỳ đầu và cọc, hợp đồng có hiệu lực',
          '${dmy(end.subtract(Duration(days: len * 2)))} · Gia hạn 1 kỳ',
        ],
      );
      contracts.add(c);
      u.status = st == CStatus.grace ? UStatus.grace : UStatus.rented;
      u.contractId = c.id;
    }

    rent('A1', 'T1', 41);
    rent('A2', 'T3', 4, cycle: 'Tuần');
    rent('A3', 'T4', -3, st: CStatus.grace);
    rent('A5', 'T5', 18);
    rent('A6', 'T8', 6);
    rent('A8', 'T7', 73, cycle: 'Quý');
    rent('A9', 'T9', 25);
    rent('A11', 'T10', 2);
    rent('A12', 'T13', 12);
    rent('B1', 'T2', 56);
    rent('B2', 'T2', 56);
    rent('B3', 'T6', 9);
    rent('B5', 'T12', -9, st: CStatus.grace);
    rent('C1', 'T11', 88, cycle: 'Quý');
    rent('C3', 'T6', 29);
    rent('D1', 'T9', 33);
    for (var i = 0; i < contracts.length; i++) {
      contracts[i] = Contract(
        id: 'HD${1001 + i}',
        tenantId: contracts[i].tenantId,
        unitId: contracts[i].unitId,
        start: contracts[i].start,
        end: contracts[i].end,
        cycle: contracts[i].cycle,
        price: contracts[i].price,
        deposit: contracts[i].deposit,
        status: contracts[i].status,
        history: contracts[i].history,
      );
      units.firstWhere((u) => u.id == contracts[i].unitId).contractId = contracts[i].id;
    }
    // other statuses
    units.firstWhere((u) => u.id == 'A4').status = UStatus.held;
    units.firstWhere((u) => u.id == 'A4').note = 'Giữ cho Chị Mai Phương đến ${dm(now.add(const Duration(days: 2)))}';
    units.firstWhere((u) => u.id == 'A7').status = UStatus.maint;
    units.firstWhere((u) => u.id == 'A7').note = 'Rò nước mái, sửa xong ${dm(now.add(const Duration(days: 3)))}';
    units.firstWhere((u) => u.id == 'B6').status = UStatus.locked;
    units.firstWhere((u) => u.id == 'B6').note = 'Hết ân hạn, chờ quyết định xử lý';
    units.firstWhere((u) => u.id == 'C4').status = UStatus.retired;
    units.firstWhere((u) => u.id == 'D3').status = UStatus.held;
    units.firstWhere((u) => u.id == 'D3').note = 'Giữ cho Anh Quốc Bảo';

    alerts = [
      AlertItem('a1', 'Hết ân hạn', 'B05 · hết ân hạn hôm nay', 'Hợp đồng ${contracts.firstWhere((c) => c.unitId == 'B5').id} · cần quyết định xử lý', Ic.alertTriangle, Pal.red, AlertGroup.due, refUnit: 'B5'),
      AlertItem('a2', 'Lịch xem kho', '14:30 · Xem kho cỡ Vừa', 'Anh Quốc Bảo · nhân viên dẫn: Tuấn', Ic.calendarTime, Pal.sky, AlertGroup.due),
      AlertItem('a3', 'Sắp hết kỳ', 'A11 · còn 2 ngày hết kỳ', 'Liên hệ gia hạn · 0933 009 221', Ic.hourglass, Pal.orange, AlertGroup.today, refUnit: 'A11'),
      AlertItem('a4', 'Sắp hết kỳ', 'A02 · còn 4 ngày hết kỳ', 'Hợp đồng theo tuần', Ic.hourglass, Pal.orange, AlertGroup.today, refUnit: 'A2'),
      AlertItem('a5', 'Giữ chỗ', 'A04 · giữ chỗ hết hạn sau 2 ngày', 'Chị Mai Phương', Ic.lock, Pal.amber, AlertGroup.today, refUnit: 'A4'),
      AlertItem('a6', 'Ân hạn', 'A03 · đang trong ân hạn (3 ngày)', 'Đã gọi 1 lần, chưa gia hạn', Ic.alertCircle, Pal.red, AlertGroup.today, refUnit: 'A3'),
      AlertItem('a7', 'Kiểm tra định kỳ', 'Khu B · kiểm tra rò nước, côn trùng', 'Đến hạn ngày mai', Ic.clipboardCheck, Pal.violet, AlertGroup.soon),
      AlertItem('a8', 'Cọc cần hoàn', 'A07 · cọc 650.000 đ chờ hoàn', 'Người thuê đã dọn đồ hôm qua', Ic.coins, Pal.mint, AlertGroup.soon),
      AlertItem('a9', 'Danh sách chờ', 'Có ngăn Vừa trống, gọi chị Mai Phương', 'Ngăn B04', Ic.users, Pal.sky, AlertGroup.soon),
      AlertItem('a10', 'Ca làm', 'Ca sáng đã mở lúc 07:02', 'Tiền đầu ca 2.000.000 đ', Ic.clock, Pal.steel, AlertGroup.done),
    ];

    leads = [
      Lead('L1', 'Chị Mai Phương', '0909 112 998', 'Cỡ Vừa · 3 tháng · ngân sách 1,3 tr', 'Mạng xã hội', dm(now.add(const Duration(days: 1)))),
      Lead('L2', 'Anh Quốc Bảo', '0985 221 760', 'Cỡ Lớn · cần điện · 6 tháng', 'Truyền miệng', dm(now)),
      Lead('L3', 'Cô Trúc Linh', '0913 884 100', '10 thùng carton · 2 tháng', 'Bảng hiệu', dm(now.add(const Duration(days: 3)))),
    ];
    staff = [
      Staff('S1', 'Lê Anh Tuấn', 'Quản lý', '0907 551 332', 'Sáng · 07:00–15:00'),
      Staff('S2', 'Nguyễn Thu Hiền', 'Lễ tân', '0932 884 021', 'Chiều · 13:00–21:00'),
      Staff('S3', 'Trần Văn Bình', 'Bảo vệ', '0969 330 128', 'Đêm · 21:00–07:00'),
      Staff('S4', 'Phạm Thị Sương', 'Tạp vụ', '0911 440 902', 'Sáng · 07:00–15:00'),
      Staff('S5', 'Đỗ Văn Lộc', 'Bốc xếp', '0944 120 776', 'Theo lượt'),
    ];
    products = [
      Product('P1', 'Thùng carton 50×40×40', 'cái', 18000, 142, 40),
      Product('P2', 'Băng keo trong 100 yard', 'cuộn', 22000, 36, 20),
      Product('P3', 'Màng bọc chống sốc', 'cuộn', 65000, 9, 10),
      Product('P4', 'Ổ khóa thân dài', 'cái', 85000, 22, 8),
      Product('P5', 'Kệ sắt V lỗ 4 tầng', 'bộ', 420000, 5, 3),
    ];
    expenses = [
      Expense('E1', 'Tiền điện tháng trước', 'Điện nước', 4120000, now.subtract(const Duration(days: 5))),
      Expense('E2', 'Lương nhân viên', 'Lương', 21500000, now.subtract(const Duration(days: 6))),
      Expense('E3', 'Sửa cửa cuốn ngăn B2', 'Bảo trì', 1350000, now.subtract(const Duration(days: 9))),
      Expense('E4', 'Quảng cáo Facebook', 'Quảng cáo', 1800000, now.subtract(const Duration(days: 12))),
      Expense('E5', 'Thuê mặt bằng', 'Mặt bằng', 18000000, now.subtract(const Duration(days: 20))),
    ];
    incidents = [
      Incident('I1', 'Rò nước', 'Nước nhỏ giọt từ mái khu A, đã chặn tạm', 'A07', now.subtract(const Duration(days: 2)), false),
      Incident('I2', 'Cửa cuốn kẹt', 'Ray cửa B2 bị lệch, đã sửa', 'B02', now.subtract(const Duration(days: 9)), true),
    ];
    access = [
      AccessEntry('R1', 'A01', 'Trần Minh Khoa', now.subtract(const Duration(hours: 5)), now.subtract(const Duration(hours: 4, minutes: 20))),
      AccessEntry('R2', 'C01', 'Nhân viên Mộc An', now.subtract(const Duration(hours: 3)), null),
      AccessEntry('R3', 'B03', 'Lan (nhân viên Nắng Mới)', now.subtract(const Duration(hours: 1, minutes: 10)), now.subtract(const Duration(minutes: 35))),
      AccessEntry('R4', 'A09', 'Bùi Anh Dũng', now.subtract(const Duration(days: 1, hours: 2)), now.subtract(const Duration(days: 1, hours: 1)), afterHours: true),
    ];
  }

  List<Unit> suggest({required int boxes, required int bulky, required bool power}) {
    final need = boxes * 0.07 + bulky * 0.6; // m³ estimate
    final sorted = [...sizes.where((s) => s.id != 'P')]..sort((a, b) => a.m3.compareTo(b.m3));
    final fit = sorted.firstWhere((s) => s.m3 * .8 >= need, orElse: () => sorted.last);
    return units.where((u) => u.status == UStatus.vacant && u.sizeId == fit.id && (!power || u.tags.contains('Có điện'))).toList();
  }

  double needM3(int boxes, int bulky) => boxes * 0.07 + bulky * 0.6;
}

class AppScope extends InheritedNotifier<AppState> {
  const AppScope({super.key, required AppState state, required super.child}) : super(notifier: state);
  static AppState of(BuildContext c) => c.dependOnInheritedWidgetOfExactType<AppScope>()!.notifier!;
  static AppState read(BuildContext c) => c.getInheritedWidgetOfExactType<AppScope>()!.notifier!;
}

extension StateCtx on BuildContext {
  AppState get app => AppScope.of(this);
}
