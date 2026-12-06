import 'package:flutter/material.dart';
import 'theme.dart';

/// LockerYard mark: a white storage block whose orange roller door is half
/// raised, revealing lime-coloured boxes inside. [lift] 0 = door closed, 1 = resting pose.
class LogoPainter extends CustomPainter {
  final bool plain; // true = no squircle (adaptive-icon foreground / on coloured bg)
  final double lift;
  const LogoPainter({this.plain = false, this.lift = 1});

  @override
  void paint(Canvas c, Size s) {
    final w = s.width;
    if (!plain) {
      final r = RRect.fromRectAndRadius(Offset.zero & s, Radius.circular(w * .28));
      c.drawRRect(r, Paint()..shader = Pal.gOrange.createShader(Offset.zero & s));
      c.save();
      c.clipRRect(r);
      c.drawRect(Offset.zero & s, Paint()..shader = RadialGradient(center: const Alignment(-.8, -.9), radius: 1.1, colors: [Colors.white.withValues(alpha: .26), Colors.white.withValues(alpha: 0)]).createShader(Offset.zero & s));
      c.restore();
    }
    RRect rr(double l, double t, double r, double b, double rad) => RRect.fromLTRBR(w * l, w * t, w * r, w * b, Radius.circular(w * rad));

    // soft drop shadow of the block
    c.drawRRect(rr(.19, .27, .81, .83, .06).shift(Offset(0, w * .02)), Paint()..color = const Color(0xFF7A1F00).withValues(alpha: plain ? .0 : .28)..maskFilter = MaskFilter.blur(BlurStyle.normal, w * .025));

    // building: roof lip + body
    final white = Paint()..color = Colors.white;
    c.drawRRect(rr(.14, .185, .86, .265, .022), white);
    c.drawRRect(RRect.fromLTRBAndCorners(w * .19, w * .25, w * .81, w * .81, bottomLeft: Radius.circular(w * .035), bottomRight: Radius.circular(w * .035)), white);

    // opening
    final open = Rect.fromLTRB(w * .275, w * .355, w * .725, w * .81);
    c.drawRRect(
      RRect.fromRectAndCorners(open, topLeft: Radius.circular(w * .03), topRight: Radius.circular(w * .03)),
      Paint()..shader = const LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xFF0F1115), Color(0xFF2B2F38)]).createShader(open),
    );
    c.save();
    c.clipRect(open);
    // boxes inside
    c.drawRRect(rr(.30, .575, .50, .81, .022), Paint()..color = Pal.lime);
    c.drawRRect(rr(.30, .575, .50, .62, .022), Paint()..color = Colors.white.withValues(alpha: .38));
    c.drawRRect(rr(.525, .665, .70, .81, .02), Paint()..color = const Color(0xFFFFE2BF));
    c.drawRect(Rect.fromLTWH(w * .393, w * .575, w * .014, w * .075), Paint()..color = const Color(0xFF8DA800).withValues(alpha: .6));
    c.restore();

    // roller door: rolls up from the bottom edge towards the lip
    final full = open.height;
    final shown = full * (1 - .56 * lift.clamp(0, 1));
    final slatH = full / 4;
    c.save();
    c.clipRect(Rect.fromLTWH(open.left, open.top, open.width, shown));
    for (var i = 0; i < 4; i++) {
      final y = open.top + i * slatH;
      c.drawRRect(
        RRect.fromRectAndRadius(Rect.fromLTWH(open.left + w * .012, y + w * .01, open.width - w * .024, slatH - w * .02), Radius.circular(w * .014)),
        Paint()..color = i.isEven ? const Color(0xFFFF8A1F) : const Color(0xFFFF5A00),
      );
    }
    c.restore();
    // bottom bar + handle of the door
    final by = open.top + shown;
    c.drawRRect(RRect.fromRectAndRadius(Rect.fromLTRB(open.left - w * .005, by - w * .018, open.right + w * .005, by + w * .012), Radius.circular(w * .012)), Paint()..color = const Color(0xFF16181D));
    c.drawRRect(RRect.fromRectAndRadius(Rect.fromCenter(center: Offset(w * .5, by - w * .03), width: w * .11, height: w * .026), Radius.circular(w * .013)), Paint()..color = Pal.lime);

    // ground
    c.drawRRect(rr(.12, .82, .88, .855, .017), Paint()..color = Colors.white.withValues(alpha: .95));
  }

  @override
  bool shouldRepaint(covariant LogoPainter o) => o.lift != lift || o.plain != plain;
}

class Logo extends StatelessWidget {
  final double size;
  final double lift;
  const Logo({super.key, this.size = 64, this.lift = 1});
  @override
  Widget build(BuildContext context) => CustomPaint(size: Size.square(size), painter: LogoPainter(lift: lift));
}
