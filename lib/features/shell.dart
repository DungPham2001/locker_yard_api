import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/icons.dart';
import '../core/shutter_nav.dart';
import '../data/state.dart';
import 'contracts.dart';
import 'more.dart';
import 'revenue.dart';
import 'overview.dart';
import 'yardmap.dart';

class Shell extends StatefulWidget {
  const Shell({super.key});
  @override
  State<Shell> createState() => ShellState();
}

class ShellState extends State<Shell> with SingleTickerProviderStateMixin {
  int tab = 0;
  late final AnimationController fade = AnimationController(vsync: this, duration: const Duration(milliseconds: 320), value: 1);
  @override
  void dispose() {
    fade.dispose();
    super.dispose();
  }

  static ShellState? of(BuildContext c) => c.findAncestorStateOfType<ShellState>();
  void go(int i) {
    if (i != tab) fade.forward(from: 0);
    setState(() => tab = i);
  }

  @override
  Widget build(BuildContext context) {
    context.app; // rebuild on theme change
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent, systemNavigationBarColor: const Color(0xFF160F3D)),
      child: Scaffold(
        body: FadeTransition(
          opacity: CurvedAnimation(parent: fade, curve: Curves.easeOut),
          child: SlideTransition(
            position: Tween(begin: const Offset(0, .02), end: Offset.zero).animate(CurvedAnimation(parent: fade, curve: Curves.easeOutCubic)),
            child: IndexedStack(index: tab, children: const [OverviewTab(), YardTab(), ContractsTab(), RevenueTab(), MoreTab()]),
          ),
        ),
        bottomNavigationBar: ShutterNav(
          index: tab,
          onTap: go,
          items: const [
            NavItem(Ic.layoutDashboard, 'Tổng quan'),
            NavItem(Ic.map2, 'Sơ đồ'),
            NavItem(Ic.fileText, 'Hợp đồng'),
            NavItem(Ic.chartBar, 'Doanh thu'),
            NavItem(Ic.layoutGrid, 'Thêm​', special: true),
          ],
        ),
      ),
    );
  }
}
