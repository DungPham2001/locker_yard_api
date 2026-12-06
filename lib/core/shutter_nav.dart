import 'package:flutter/material.dart' hide Text;
import 'tr.dart';
import 'package:flutter/services.dart';
import 'theme.dart';
import 'ui.dart';

class NavItem {
  final IconData icon;
  final String label;
  final bool special;
  const NavItem(this.icon, this.label, {this.special = false});
}

/// Bottom bar styled as a row of roller doors. The selected door rolls up
/// (slats compress to the top) and lights orange.
class ShutterNav extends StatelessWidget {
  final List<NavItem> items;
  final int index;
  final ValueChanged<int> onTap;
  const ShutterNav({super.key, required this.items, required this.index, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final bottom = MediaQuery.paddingOf(context).bottom;
    return Container(
      decoration: const BoxDecoration(
        gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xFF2C1A78), Color(0xFF160F3D)]),
      ),
      child: Stack(children: [
        Positioned.fill(child: CustomPaint(painter: RibPainter(Colors.white))),
        Padding(
          padding: EdgeInsets.fromLTRB(8, 9, 8, 8 + bottom),
          child: Row(
            children: [
              for (var i = 0; i < items.length; i++)
                Expanded(
                  child: GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onTap: () {
                      if (i != index) HapticFeedback.selectionClick();
                      onTap(i);
                    },
                    child: TweenAnimationBuilder<double>(
                      tween: Tween(end: i == index ? 1 : 0),
                      duration: const Duration(milliseconds: 380),
                      curve: Curves.easeOutBack,
                      builder: (_, t, __) => _Door(item: items[i], t: t),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ]),
    );
  }
}

class _Door extends StatelessWidget {
  final NavItem item;
  final double t;
  const _Door({required this.item, required this.t});
  @override
  Widget build(BuildContext context) {
    final tc = t.clamp(0.0, 1.0);
    if (item.special) {
      // "More" is a round gradient button instead of a door.
      return Column(mainAxisSize: MainAxisSize.min, children: [
        SizedBox(
          width: 58,
          height: 44,
          child: Center(
            child: Transform.scale(
              scale: 1 + .08 * tc,
              child: Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: Pal.gOrange,
                  boxShadow: [BoxShadow(color: Pal.orange.withValues(alpha: .35 + .3 * tc), blurRadius: 8 + 8 * tc, offset: const Offset(0, 3))],
                  border: Border.all(color: Colors.white.withValues(alpha: .25 + .5 * tc), width: 1.6),
                ),
                child: Icon(item.icon, size: 23, color: Colors.white),
              ),
            ),
          ),
        ),
        const SizedBox(height: 4),
        Text(item.label, maxLines: 1, overflow: TextOverflow.ellipsis, style: tx(12.5, w: tc > .5 ? FontWeight.w800 : FontWeight.w600, c: Color.lerp(Colors.white54, Pal.lime, tc), ls: .2)),
      ]);
    }
    return Column(mainAxisSize: MainAxisSize.min, children: [
      SizedBox(
        width: 58,
        height: 44,
        child: Stack(alignment: Alignment.center, children: [
          CustomPaint(size: const Size(58, 44), painter: _DoorPainter(tc)),
          Padding(
            padding: EdgeInsets.only(top: 8 * tc),
            child: Icon(item.icon, size: 23, color: Color.lerp(Colors.white54, Colors.white, tc)),
          ),
        ]),
      ),
      const SizedBox(height: 4),
      Text(item.label,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: tx(12.5, w: tc > .5 ? FontWeight.w800 : FontWeight.w600, c: Color.lerp(Colors.white54, Pal.lime, tc), ls: .2)),
    ]);
  }
}

class _DoorPainter extends CustomPainter {
  final double t;
  _DoorPainter(this.t);
  @override
  void paint(Canvas c, Size s) {
    final r = RRect.fromRectAndRadius(Offset.zero & s, const Radius.circular(13));
    // door body
    c.drawRRect(
      r,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color.lerp(const Color(0xFF5A44B0), const Color(0xFFFF8A1F), t)!, Color.lerp(const Color(0xFF43309A), const Color(0xFFFF4B14), t)!],
        ).createShader(Offset.zero & s),
    );
    c.save();
    c.clipRRect(r);
    // slats: spread across full height when closed, compressed to the top when open
    const n = 5;
    final p = Paint()..strokeWidth = 1.6;
    for (var i = 1; i <= n; i++) {
      final closedY = s.height * i / (n + 1);
      final openY = 2.5 + i * 2.6;
      final y = closedY + (openY - closedY) * t;
      p.color = Colors.black.withValues(alpha: .28);
      c.drawLine(Offset(0, y), Offset(s.width, y), p);
      p.color = Colors.white.withValues(alpha: .07 + .10 * t);
      c.drawLine(Offset(0, y + 1.6), Offset(s.width, y + 1.6), p);
    }
    // opening revealed below the rolled slats
    if (t > 0) {
      final top = 2.5 + 6 * 2.6 + 2;
      c.drawRect(Rect.fromLTWH(0, top, s.width, s.height - top), Paint()..color = Colors.black.withValues(alpha: .20 * t));
    }
    c.restore();
    // handle
    final hy = s.height - 5 - (s.height - 20) * t;
    c.drawRRect(
      RRect.fromRectAndRadius(Rect.fromCenter(center: Offset(s.width / 2, hy.clamp(8, s.height)), width: 12, height: 3), const Radius.circular(2)),
      Paint()..color = Color.lerp(Colors.white24, Pal.lime, t)!,
    );
  }

  @override
  bool shouldRepaint(covariant _DoorPainter o) => o.t != t;
}
