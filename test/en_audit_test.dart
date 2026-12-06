import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:locker_yard/data/models.dart';
import 'package:locker_yard/data/state.dart';
import 'package:locker_yard/core/theme.dart';
import 'package:locker_yard/core/ui.dart';
import 'package:locker_yard/core/tr.dart' show Lang, LangScope;
import 'package:locker_yard/features/account.dart';
import 'package:locker_yard/features/auth.dart';
import 'package:locker_yard/features/contracts.dart';
import 'package:locker_yard/features/manage.dart';
import 'package:locker_yard/features/revenue.dart';
import 'package:locker_yard/features/more.dart';
import 'package:locker_yard/features/yardmap.dart';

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

final vi = RegExp(r'[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]', caseSensitive: false);

void main() {
  setUpAll(() async {
    TestWidgetsFlutterBinding.ensureInitialized();
    await _font('Barlow', ['Barlow-Regular.ttf', 'Barlow-Medium.ttf', 'Barlow-SemiBold.ttf', 'Barlow-Bold.ttf', 'Barlow-ExtraBold.ttf']);
    await _font('BarlowCond', ['BarlowCondensed-SemiBold.ttf', 'BarlowCondensed-Bold.ttf', 'BarlowCondensed-ExtraBold.ttf']);
    await _font('Tabler', ['TablerIcons.ttf']);
  });

  testWidgets('english audit', (tester) async {
    tester.view.physicalSize = const Size(1080, 2340);
    tester.view.devicePixelRatio = 2.75;
    addTearDown(tester.view.reset);
    final app = AppState()..signedIn = true..onboarded = true..lang = 'en';
    Lang.code = 'en';
    final left = <String>{};
    void grab() {
      for (final e in find.byType(Text).evaluate()) {
        final t = (e.widget as Text).data;
        if (t != null && vi.hasMatch(t)) left.add(t);
      }
    }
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
      await tester.pumpWidget(AppScope(state: app, child: MaterialApp(builder: (c, ch) => LangScope(code: 'en', child: ch!), theme: buildTheme(Pal.light), home: w)));
      await settle(tester, 600);
      grab();
      final ex = tester.takeException();
      if (ex != null) { print('OVERFLOW in ${w.runtimeType}: ${ex.toString().split('\n').first}'); }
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
      await tester.pumpWidget(AppScope(state: app, child: MaterialApp(builder: (c, ch) => LangScope(code: 'en', child: ch!), theme: buildTheme(Pal.light), home: Scaffold(body: Builder(builder: (ctx) => Center(child: ElevatedButton(onPressed: () => showYSheet(ctx, b, full: true), child: const Text('go'))))))));
      await tester.tap(find.text('go'));
      await settle(tester, 700);
      grab();
      final ex = tester.takeException();
      if (ex != null) { print('OVERFLOW in sheet: ${ex.toString().split('\n').first}'); }
      await tester.tapAt(const Offset(200, 40));
      await settle(tester, 400);
    }
    grab();
    // ignore: avoid_print
    for (final l in left.toList()..sort()) { print('LEFT: $l'); }
  });
}
