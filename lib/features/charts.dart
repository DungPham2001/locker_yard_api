import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../core/tr.dart' show tr;
import '../core/format.dart';
import '../core/theme.dart';
import '../data/state.dart';

/// Revenue bars with 3 hairline grid lines, tap/drag to pick a bar.
class BarChartBox extends StatefulWidget {
  final List<Bucket> data;
  final double height;
  final ValueChanged<int?>? onPick;
  const BarChartBox({super.key, required this.data, this.height = 170, this.onPick});
  @override
  State<BarChartBox> createState() => _BarChartBoxState();
}

class _BarChartBoxState extends State<BarChartBox> with SingleTickerProviderStateMixin {
  int? sel;
  late final AnimationController c = AnimationController(vsync: this, duration: const Duration(milliseconds: 700))..forward();

  @override
  void didUpdateWidget(covariant BarChartBox o) {
    super.didUpdateWidget(o);
    if (o.data.length != widget.data.length || o.data.first.label != widget.data.first.label) {
      sel = null;
      c.forward(from: 0);
    }
  }

  @override
  void dispose() {
    c.dispose();
    super.dispose();
  }

  void pick(Offset o, double w) {
    final n = widget.data.length;
    final i = ((o.dx - 34) / ((w - 34) / n)).floor().clamp(0, n - 1);
    if (i != sel) {
      setState(() => sel = i);
      widget.onPick?.call(i);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return LayoutBuilder(builder: (_, bc) {
      return GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTapDown: (d) => pick(d.localPosition, bc.maxWidth),
        onHorizontalDragUpdate: (d) => pick(d.localPosition, bc.maxWidth),
        child: AnimatedBuilder(
          animation: c,
          builder: (_, __) => CustomPaint(
            size: Size(bc.maxWidth, widget.height),
            painter: _BarPainter(widget.data, sel, Curves.easeOutCubic.transform(c.value), p),
          ),
        ),
      );
    });
  }
}

class _BarPainter extends CustomPainter {
  final List<Bucket> d;
  final int? sel;
  final double t;
  final Pal p;
  _BarPainter(this.d, this.sel, this.t, this.p);

  @override
  void paint(Canvas c, Size s) {
    final maxV = d.map((e) => e.value).reduce(math.max).toDouble();
    final top = _nice(maxV);
    const left = 34.0;
    final bottom = s.height - 20;
    final h = bottom - 14;
    final line = Paint()..color = p.line..strokeWidth = 1;
    for (var i = 0; i <= 3; i++) {
      final y = bottom - h * i / 3;
      c.drawLine(Offset(left, y), Offset(s.width, y), line);
      final tp = TextPainter(text: TextSpan(text: tr(moneyShort(top * i / 3)), style: tx(10.5, w: FontWeight.w600, c: p.ink3)), textDirection: TextDirection.ltr)..layout();
      tp.paint(c, Offset(0, y - tp.height / 2));
    }
    final n = d.length;
    final slot = (s.width - left) / n;
    final bw = math.max(3.0, slot * .62);
    final every = (n / 7).ceil();
    for (var i = 0; i < n; i++) {
      final x = left + slot * i + (slot - bw) / 2;
      final bh = h * (d[i].value / top) * t;
      final isSel = sel == i;
      final r = RRect.fromRectAndCorners(Rect.fromLTWH(x, bottom - bh, bw, bh), topLeft: Radius.circular(math.min(5, bw / 2)), topRight: Radius.circular(math.min(5, bw / 2)));
      final paint = Paint();
      if (isSel || (sel == null && i == n - 1)) {
        paint.shader = Pal.gOrange.createShader(r.outerRect);
      } else {
        paint.color = p.dark ? const Color(0xFF7A8292) : const Color(0xFF2B2F38).withValues(alpha: sel == null ? 1 : .85);
      }
      c.drawRRect(r, paint);
      if (i % every == 0 || i == n - 1) {
        final tp = TextPainter(text: TextSpan(text: d[i].label, style: tx(10.5, w: FontWeight.w600, c: p.ink3)), textDirection: TextDirection.ltr)..layout();
        final dx = (x + bw / 2 - tp.width / 2).clamp(left - 4, s.width - tp.width);
        tp.paint(c, Offset(dx, bottom + 5));
      }
    }
    if (sel != null) {
      final i = sel!;
      final x = left + slot * i + slot / 2;
      final bh = h * (d[i].value / top);
      final tp = TextPainter(text: TextSpan(text: tr(moneyShort(d[i].value)), style: tx(13, w: FontWeight.w800, c: Colors.white)), textDirection: TextDirection.ltr)..layout();
      final bw2 = tp.width + 16;
      final bx = (x - bw2 / 2).clamp(left, s.width - bw2);
      final by = math.max(0.0, bottom - bh - 30);
      c.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(bx, by, bw2, 24), const Radius.circular(8)), Paint()..color = p.dark ? const Color(0xFF353B47) : const Color(0xFF221659));
      tp.paint(c, Offset(bx + 8, by + 12 - tp.height / 2));
    }
  }

  double _nice(double v) {
    final mag = math.pow(10, (math.log(v) / math.ln10).floor()).toDouble();
    for (final m in [1, 1.5, 2, 3, 4, 5, 6, 8, 10]) {
      if (m * mag >= v) return m * mag;
    }
    return v;
  }

  @override
  bool shouldRepaint(covariant _BarPainter o) => true;
}

class DonutSlice {
  final double v;
  final Color color;
  const DonutSlice(this.v, this.color);
}

class Donut extends StatelessWidget {
  final List<DonutSlice> slices;
  final double size, thick;
  final Widget? center;
  const Donut({super.key, required this.slices, this.size = 130, this.thick = 20, this.center});
  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 900),
      curve: Curves.easeOutCubic,
      builder: (_, t, __) => SizedBox(
        width: size,
        height: size,
        child: Stack(alignment: Alignment.center, children: [
          CustomPaint(size: Size.square(size), painter: _DonutPainter(slices, thick, t, context.p.line)),
          if (center != null) center!,
        ]),
      ),
    );
  }
}

class _DonutPainter extends CustomPainter {
  final List<DonutSlice> s;
  final double thick, t;
  final Color track;
  _DonutPainter(this.s, this.thick, this.t, this.track);
  @override
  void paint(Canvas c, Size sz) {
    final rect = Offset(thick / 2, thick / 2) & Size(sz.width - thick, sz.height - thick);
    final total = s.fold(0.0, (a, b) => a + b.v);
    final paint = Paint()..style = PaintingStyle.stroke..strokeWidth = thick..strokeCap = StrokeCap.butt;
    c.drawArc(rect, 0, math.pi * 2, false, paint..color = track);
    var a = -math.pi / 2;
    const gap = .035;
    for (final e in s) {
      final sweep = e.v / total * math.pi * 2 * t;
      if (sweep > gap) {
        c.drawArc(rect, a + gap / 2, sweep - gap, false, paint..color = e.color);
      }
      a += sweep;
    }
  }

  @override
  bool shouldRepaint(covariant _DonutPainter o) => o.t != t || o.s != s;
}
