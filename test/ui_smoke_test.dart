import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:locker_yard/core/icons.dart';
import 'package:locker_yard/data/models.dart';
import 'package:locker_yard/data/state.dart';
import 'package:locker_yard/core/theme.dart';
import 'package:locker_yard/core/ui.dart';
import 'package:locker_yard/features/account.dart';
import 'package:locker_yard/features/auth.dart';
import 'package:locker_yard/features/contracts.dart';
import 'package:locker_yard/features/manage.dart';
import 'package:locker_yard/features/revenue.dart';
import 'package:locker_yard/features/more.dart';
import 'package:locker_yard/features/yardmap.dart';
import 'package:locker_yard/main.dart';

Future<void> _font(String family, List<String> files) async {
  final l = FontLoader(family);
  for (final f in files) {
    l.addFont(Future.value(ByteData.view(File('assets/fonts/$f').readAsBytesSync().buffer)));
  }
  await l.load();
}

Future<void> settle(WidgetTester t, [int ms = 1000]) async {
  for (var i = 0; i < ms ~/ 50; i++) {
    await t.pump(const Duration(milliseconds: 50));
  }
}

void main() {
  setUpAll(() async {
    TestWidgetsFlutterBinding.ensureInitialized();
    await _font('Barlow', ['Barlow-Regular.ttf', 'Barlow-Medium.ttf', 'Barlow-SemiBold.ttf', 'Barlow-Bold.ttf', 'Barlow-ExtraBold.ttf']);
    await _font('BarlowCond', ['BarlowCondensed-SemiBold.ttf', 'BarlowCondensed-Bold.ttf', 'BarlowCondensed-ExtraBold.ttf']);
    await _font('Tabler', ['TablerIcons.ttf']);
  });

  testWidgets('full walk-through has no exceptions', (tester) async {
    tester.view.physicalSize = const Size(1080, 2340);
    tester.view.devicePixelRatio = 2.75;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(const LockerYardApp());
    await settle(tester, 4000); // splash
    await settle(tester, 1000);

    // onboarding
    for (var i = 0; i < 3; i++) {
      await tester.tap(find.text('Tiếp'), warnIfMissed: true);
      await settle(tester, 900);
    }
    await tester.tap(find.text('Mở kho'));
    await settle(tester, 1000);

    // login
    final fields = find.byType(TextField);
    await tester.enterText(fields.at(0), 'long@lockeryard.vn');
    await tester.enterText(fields.at(1), 'secret123');
    await tester.tap(find.text('Đăng nhập').last);
    await settle(tester, 2000);
    expect(find.text('Tổng quan'), findsWidgets);

    // overview scroll
    final list = find.byType(Scrollable).first;
    await tester.drag(list, const Offset(0, -1500));
    await settle(tester, 1000);
    await tester.drag(list, const Offset(0, -1500));
    await settle(tester, 1000);

    for (final tab in ['Sơ đồ', 'Hợp đồng', 'Doanh thu', 'Thêm​', 'Tổng quan']) {
      await tester.tap(find.text(tab).last);
      await settle(tester, 700);
    }

    // alerts sheet
    await tester.tap(find.byIcon(Ic.bell));
    await settle(tester, 1000);
    expect(find.text('Thông báo'), findsOneWidget);
    await tester.tapAt(const Offset(200, 60));
    await settle(tester, 1000);
  });

  testWidgets('sub screens build without overflow', (tester) async {
    tester.view.physicalSize = const Size(1080, 2340);
    tester.view.devicePixelRatio = 2.75;
    addTearDown(tester.view.reset);
    final app = AppState()..signedIn = true..onboarded = true;
    final pages = <Widget>[
      const AuthFlow(),
      const SetupPage(),
      const Scaffold(body: ContractsTab()),
      ContractDetail(app.contracts.first.id),
      ContractDetail(app.contracts.firstWhere((c) => c.status == CStatus.grace).id),
      const NewContractPage(),
      NewContractPage(unitId: app.units.firstWhere((u) => u.status == UStatus.vacant).id),
      const AccessLogPage(),
      const TenantsPage(),
      const PricingPage(),
      const ServicesPage(),
      const MaintenancePage(),
      const StaffPage(),
      const FinancePage(),
      const SitePage(),
      const TodoPage(),
      const SearchPage(),
      const Scaffold(body: AccountTab()),
      const Scaffold(body: RevenueTab()),
      const Scaffold(body: MoreTab()),
      const PrivacyPage(),
    ];
    for (final w in pages) {
      await tester.pumpWidget(AppScope(state: app, child: MaterialApp(theme: buildTheme(Pal.light), home: w)));
      await settle(tester, 600);
    }
    // sheets
    final vac = app.units.firstWhere((u) => u.status == UStatus.vacant);
    final sheets = <Widget Function(BuildContext)>[
      (c) => UnitSheet(unitId: vac.id),
      (c) => UnitSheet(unitId: app.units.firstWhere((u) => u.status == UStatus.grace).id),
      (c) => HoldSheet(unit: vac),
      (c) => QuoteSheet(unit: vac),
      (c) => RenewSheet(c: app.contracts.first),
      (c) => TenantSheet('T1'),
    ];
    for (final b in sheets) {
      await tester.pumpWidget(AppScope(state: app, child: MaterialApp(theme: buildTheme(Pal.light), home: Scaffold(body: Builder(builder: (ctx) => Center(child: ElevatedButton(onPressed: () => showYSheet(ctx, b, full: true), child: const Text('go'))))))));
      await tester.tap(find.text('go'));
      await settle(tester, 700);
      await tester.tapAt(const Offset(200, 40));
      await settle(tester, 400);
    }
    // wizard to the last step
    await tester.pumpWidget(AppScope(state: app, child: MaterialApp(theme: buildTheme(Pal.light), home: NewContractPage(tenantId: 'T1', unitId: vac.id))));
    await settle(tester, 500);
    await tester.tap(find.text('Đã đọc và đồng ý nội quy, điều khoản (ghi ngày và người thực hiện)'));
    await tester.tap(find.textContaining('Người thuê cam kết'));
    await settle(tester, 300);
    await tester.tap(find.text('Tiếp tục'));
    await settle(tester, 500);
    await tester.tap(find.text('Chuyển khoản'));
    await settle(tester, 500);
    expect(find.textContaining('Quét để chuyển khoản'), findsOneWidget);
    await tester.tap(find.textContaining('kích hoạt'));
    await settle(tester, 500);
    expect(app.unitById(vac.id)!.status, UStatus.rented);
  });
}
