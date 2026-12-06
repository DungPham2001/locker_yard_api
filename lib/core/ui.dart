import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart' hide Text;
import 'tr.dart';
import 'package:flutter/services.dart';
import 'theme.dart';
import 'icons.dart';

// ───────────────────────── Ribbed (corrugated) header slab ─────────────────────────

class RibPainter extends CustomPainter {
  final Color color;
  RibPainter(this.color);
  @override
  void paint(Canvas c, Size s) {
    final p = Paint()..strokeWidth = 1;
    for (double x = 0; x < s.width; x += 9) {
      p.color = color.withValues(alpha: .07);
      c.drawLine(Offset(x, 0), Offset(x, s.height), p);
      p.color = Colors.black.withValues(alpha: .18);
      c.drawLine(Offset(x + 1, 0), Offset(x + 1, s.height), p);
    }
  }

  @override
  bool shouldRepaint(covariant RibPainter o) => false;
}

/// Graphite roller-door slab used as the top of every main page.
class YardHeader extends StatelessWidget {
  final String? kicker;
  final String title;
  final List<Widget> actions;
  final Widget? leading;
  final Widget? child;
  final double bottomPad;
  const YardHeader({
    super.key,
    this.kicker,
    required this.title,
    this.actions = const [],
    this.leading,
    this.child,
    this.bottomPad = 22,
  });

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top;
    return Container(
      decoration: const BoxDecoration(
        gradient: Pal.gHeader,
        borderRadius: BorderRadius.vertical(bottom: Radius.circular(30)),
        boxShadow: [BoxShadow(color: Color(0x553B1F9A), blurRadius: 24, offset: Offset(0, 10))],
      ),
      child: Stack(children: [
        Positioned.fill(
          child: ClipRRect(
            borderRadius: const BorderRadius.vertical(bottom: Radius.circular(30)),
            child: Stack(children: [
              Positioned(right: -70, bottom: -90, child: Container(width: 260, height: 260, decoration: BoxDecoration(shape: BoxShape.circle, gradient: RadialGradient(colors: [Pal.orange.withValues(alpha: .55), Pal.orange.withValues(alpha: 0)])))),
              Positioned(left: -60, top: -90, child: Container(width: 220, height: 220, decoration: BoxDecoration(shape: BoxShape.circle, gradient: RadialGradient(colors: [Colors.white.withValues(alpha: .16), Colors.white.withValues(alpha: 0)])))),
              Positioned.fill(child: Opacity(opacity: .5, child: CustomPaint(painter: RibPainter(Colors.white)))),
            ]),
          ),
        ),
        Padding(
          padding: EdgeInsets.fromLTRB(20, top + 12, 16, bottomPad),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              if (leading != null) ...[leading!, const SizedBox(width: 12)],
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  if (kicker != null)
                    Row(children: [
                      Container(width: 8, height: 8, decoration: const BoxDecoration(gradient: Pal.gOrange, shape: BoxShape.circle)),
                      const SizedBox(width: 7),
                      Flexible(
                        child: Text(kicker!.toUpperCase(),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: tx(12, w: FontWeight.w700, c: Colors.white60, ls: 1.4, cond: true)),
                      ),
                    ]),
                  const SizedBox(height: 2),
                  Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: tx(30, w: FontWeight.w800, c: Colors.white, h: 1.1, cond: true)),
                ]),
              ),
              ...actions,
            ]),
            if (child != null) ...[const SizedBox(height: 16), child!],
          ]),
        ),
      ]),
    );
  }
}

class HeaderBtn extends StatelessWidget {
  final IconData icon;
  final VoidCallback onTap;
  final int badge;
  final bool filled;
  const HeaderBtn(this.icon, this.onTap, {super.key, this.badge = 0, this.filled = false});
  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(left: 8),
      child: Pressable(child: GestureDetector(
        onTap: onTap,
        child: SizedBox(
          width: 42,
          height: 42,
          child: Stack(clipBehavior: Clip.none, children: [
            Container(
              width: 42,
              height: 42,
              decoration: BoxDecoration(
                color: filled ? Pal.orange : Colors.white.withValues(alpha: .09),
                borderRadius: BorderRadius.circular(13),
                border: Border.all(color: Colors.white.withValues(alpha: .10)),
              ),
              child: Icon(icon, size: 21, color: Colors.white),
            ),
            if (badge > 0)
              Positioned(
                right: -4,
                top: -5,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                  decoration: BoxDecoration(color: Pal.lime, borderRadius: BorderRadius.circular(9), border: Border.all(color: const Color(0xFF221659), width: 2)),
                  child: Text('$badge', style: tx(11, w: FontWeight.w800, c: Colors.black)),
                ),
              ),
          ]),
        ),
      )),
    );
  }
}

// ───────────────────────── Motion helpers ─────────────────────────

/// Hands out small increasing delays to widgets built in the same frame so they
/// fade in one after another.
class _Stagger {
  static int _n = 0;
  static bool _armed = false;
  static Duration take() {
    final d = Duration(milliseconds: 45 * math.min(_n, 9));
    _n++;
    if (!_armed) {
      _armed = true;
      scheduleMicrotask(() {
        _n = 0;
        _armed = false;
      });
    }
    return d;
  }
}

/// Fade + rise on first build, staggered with its siblings.
class Reveal extends StatefulWidget {
  final Widget child;
  final double dy;
  const Reveal({super.key, required this.child, this.dy = 14});
  @override
  State<Reveal> createState() => _RevealState();
}

class _RevealState extends State<Reveal> with SingleTickerProviderStateMixin {
  late final AnimationController c = AnimationController(vsync: this, duration: const Duration(milliseconds: 420));
  late final Animation<double> a = CurvedAnimation(parent: c, curve: Curves.easeOutCubic);
  Timer? t;
  @override
  void initState() {
    super.initState();
    final d = _Stagger.take();
    if (d == Duration.zero) {
      c.forward();
    } else {
      t = Timer(d, () => mounted ? c.forward() : null);
    }
  }

  @override
  void dispose() {
    t?.cancel();
    c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
        animation: a,
        child: widget.child,
        builder: (_, ch) => Opacity(opacity: a.value, child: Transform.translate(offset: Offset(0, widget.dy * (1 - a.value)), child: ch)),
      );
}

/// Scales its child down slightly while a finger is on it.
class Pressable extends StatefulWidget {
  final Widget child;
  final double scale;
  const Pressable({super.key, required this.child, this.scale = .95});
  @override
  State<Pressable> createState() => _PressableState();
}

class _PressableState extends State<Pressable> {
  bool down = false;
  void set(bool v) => setState(() => down = v);
  @override
  Widget build(BuildContext context) => Listener(
        onPointerDown: (_) => set(true),
        onPointerUp: (_) => set(false),
        onPointerCancel: (_) => set(false),
        child: AnimatedScale(scale: down ? widget.scale : 1, duration: const Duration(milliseconds: 110), curve: Curves.easeOut, child: widget.child),
      );
}

// ───────────────────────── Cards, sections, tags ─────────────────────────

class Panel extends StatelessWidget {
  final Widget child;
  final EdgeInsets padding;
  final Color? color;
  final VoidCallback? onTap;
  final double radius;
  final Border? border;
  final Gradient? gradient;
  const Panel({super.key, required this.child, this.padding = const EdgeInsets.all(16), this.color, this.onTap, this.radius = 22, this.border, this.gradient});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    final box = Container(
      padding: padding,
      decoration: BoxDecoration(
        color: gradient == null ? (color ?? p.card) : null,
        gradient: gradient,
        borderRadius: BorderRadius.circular(radius),
        border: border ?? (p.dark ? Border.all(color: p.line) : null),
        boxShadow: p.dark ? null : [BoxShadow(color: const Color(0xFF3B1F9A).withValues(alpha: gradient == null ? .07 : .22), blurRadius: 22, offset: const Offset(0, 8))],
      ),
      child: child,
    );
    if (onTap == null) return Reveal(child: box);
    return Reveal(
      child: Material(
        color: Colors.transparent,
        child: InkWell(borderRadius: BorderRadius.circular(radius), onTap: onTap, child: box),
      ),
    );
  }
}

/// Stencil section label with an orange square marker.
class Sect extends StatelessWidget {
  final String title;
  final String? action;
  final VoidCallback? onAction;
  final EdgeInsets pad;
  const Sect(this.title, {super.key, this.action, this.onAction, this.pad = const EdgeInsets.fromLTRB(20, 24, 20, 10)});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Padding(
      padding: pad,
      child: Row(children: [
        Container(width: 5, height: 18, decoration: BoxDecoration(gradient: const LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xFFFF9A2E), Color(0xFFF0307A)]), borderRadius: BorderRadius.circular(3))),
        const SizedBox(width: 9),
        Expanded(child: Text(title, style: tx(19, w: FontWeight.w800, c: p.ink, h: 1.1))),
        if (action != null)
          GestureDetector(
            onTap: onAction,
            child: Row(children: [
              Text(action!, style: tx(13.5, w: FontWeight.w700, c: Pal.orange)),
              const Icon(Ic.chevronRight, size: 16, color: Pal.orange),
            ]),
          ),
      ]),
    );
  }
}

class Tag extends StatelessWidget {
  final String text;
  final Color color;
  final IconData? icon;
  final bool solid;
  const Tag(this.text, this.color, {super.key, this.icon, this.solid = false});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3.5),
      decoration: BoxDecoration(
        color: solid ? color : p.tint(color),
        borderRadius: BorderRadius.circular(7),
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (icon != null) ...[Icon(icon, size: 13, color: solid ? Colors.white : color), const SizedBox(width: 4)],
        Text(text, style: tx(12.5, w: FontWeight.w700, c: solid ? Colors.white : (p.dark ? color : _deep(color)))),
      ]),
    );
  }

  static Color _deep(Color c) => HSLColor.fromColor(c).withLightness((HSLColor.fromColor(c).lightness * .78).clamp(0, 1)).toColor();
}

/// Stencil unit plate: "A07" on a riveted rounded tag.
class Plate extends StatelessWidget {
  final String code;
  final Color color;
  final double size;
  final bool dark;
  const Plate(this.code, {super.key, this.color = Pal.orange, this.size = 1, this.dark = false});
  @override
  Widget build(BuildContext context) {
    final bg = dark ? const Color(0xFF221659) : color;
    return Container(
      padding: EdgeInsets.symmetric(horizontal: 9 * size, vertical: 3 * size),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(7 * size)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        _rivet(size),
        SizedBox(width: 5 * size),
        Text(code, style: tx(17 * size, w: FontWeight.w800, c: Colors.white, ls: .8, cond: true)),
        SizedBox(width: 5 * size),
        _rivet(size),
      ]),
    );
  }

  Widget _rivet(double s) => Container(width: 3.4 * s, height: 3.4 * s, decoration: BoxDecoration(color: Colors.white.withValues(alpha: .55), shape: BoxShape.circle));
}

class BigNum extends StatelessWidget {
  final String value;
  final String? unit;
  final double size;
  final Color? color;
  const BigNum(this.value, {super.key, this.unit, this.size = 34, this.color});
  @override
  Widget build(BuildContext context) {
    final c = color ?? context.p.ink;
    return Row(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.baseline,
      textBaseline: TextBaseline.alphabetic,
      children: [
        Text(value, style: tx(size, w: FontWeight.w800, c: c, h: 1, cond: true)),
        if (unit != null) ...[
          const SizedBox(width: 4),
          Text(unit!, style: tx(size * .42, w: FontWeight.w700, c: c.withValues(alpha: .6))),
        ],
      ],
    );
  }
}

// ───────────────────────── Buttons ─────────────────────────

class YBtn extends StatelessWidget {
  final String label;
  final VoidCallback? onTap;
  final IconData? icon;
  final bool ghost, dark, full, small;
  final Color? color;
  const YBtn(this.label, {super.key, this.onTap, this.icon, this.ghost = false, this.dark = false, this.full = true, this.small = false, this.color});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    final enabled = onTap != null;
    final h = small ? 40.0 : 52.0;
    Color fg = Colors.white;
    BoxDecoration deco;
    if (ghost) {
      fg = color ?? p.ink;
      deco = BoxDecoration(borderRadius: BorderRadius.circular(small ? 12 : 16), border: Border.all(color: color ?? p.line, width: 1.4));
    } else if (dark) {
      deco = BoxDecoration(color: const Color(0xFF221659), borderRadius: BorderRadius.circular(small ? 12 : 16));
    } else if (color != null) {
      deco = BoxDecoration(color: color, borderRadius: BorderRadius.circular(small ? 12 : 16));
    } else {
      deco = BoxDecoration(gradient: Pal.gOrange, borderRadius: BorderRadius.circular(small ? 14 : 18), boxShadow: enabled ? [BoxShadow(color: Pal.orange.withValues(alpha: .38), blurRadius: 16, offset: const Offset(0, 6))] : null);
    }
    return Opacity(
      opacity: enabled ? 1 : .45,
      child: Pressable(child: GestureDetector(
        onTap: onTap == null
            ? null
            : () {
                HapticFeedback.selectionClick();
                onTap!();
              },
        child: Container(
          height: h,
          width: full ? double.infinity : null,
          padding: EdgeInsets.symmetric(horizontal: small ? 16 : 22),
          decoration: deco,
          alignment: Alignment.center,
          child: Row(mainAxisSize: MainAxisSize.min, mainAxisAlignment: MainAxisAlignment.center, children: [
            if (icon != null) ...[Icon(icon, size: small ? 18 : 20, color: fg), const SizedBox(width: 8)],
            Flexible(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: tx(small ? 15 : 16.5, w: FontWeight.w700, c: fg))),
          ]),
        ),
      )),
    );
  }
}

class RoundBtn extends StatelessWidget {
  final IconData icon;
  final VoidCallback onTap;
  final Color? color;
  final double size;
  const RoundBtn(this.icon, this.onTap, {super.key, this.color, this.size = 40});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Pressable(child: GestureDetector(
      onTap: onTap,
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(color: color ?? p.card2, borderRadius: BorderRadius.circular(size * .32), border: Border.all(color: p.line)),
        child: Icon(icon, size: size * .5, color: p.ink),
      ),
    ));
  }
}

// ───────────────────────── Fields ─────────────────────────

class YField extends StatelessWidget {
  final String label;
  final TextEditingController? ctrl;
  final String? hint;
  final IconData? icon;
  final bool obscure;
  final TextInputType? type;
  final Widget? suffix;
  final int lines;
  final ValueChanged<String>? onChanged;
  final String? error;
  const YField(this.label, {super.key, this.ctrl, this.hint, this.icon, this.obscure = false, this.type, this.suffix, this.lines = 1, this.onChanged, this.error});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Padding(
        padding: const EdgeInsets.only(left: 2, bottom: 6),
        child: Text(label, style: tx(13.5, w: FontWeight.w700, c: p.ink2)),
      ),
      TextField(
        controller: ctrl,
        obscureText: obscure,
        keyboardType: type,
        maxLines: lines,
        onChanged: onChanged,
        style: tx(16.5, w: FontWeight.w600, c: p.ink),
        cursorColor: Pal.orange,
        decoration: InputDecoration(
          hintText: hint == null ? null : tr(hint!),
          hintStyle: tx(16, c: p.ink3),
          prefixIcon: icon == null ? null : Icon(icon, size: 20, color: p.ink3),
          suffixIcon: suffix,
          errorText: error == null ? null : tr(error!),
          filled: true,
          fillColor: p.card2,
          contentPadding: EdgeInsets.symmetric(horizontal: 16, vertical: lines > 1 ? 14 : 15),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: p.line)),
          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: p.line)),
          focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: Pal.orange, width: 1.8)),
          errorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: Pal.red)),
          focusedErrorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: Pal.red, width: 1.8)),
        ),
      ),
    ]);
  }
}

/// Flat "slat" segmented switch (squared, graphite when selected).
class Slats<T> extends StatelessWidget {
  final List<T> items;
  final T value;
  final String Function(T) label;
  final ValueChanged<T> onChanged;
  final bool scroll;
  const Slats({super.key, required this.items, required this.value, required this.label, required this.onChanged, this.scroll = false});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    Widget one(T t) {
      final sel = t == value;
      return GestureDetector(
        onTap: () => onChanged(t),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
          alignment: scroll ? null : Alignment.center,
          margin: scroll ? const EdgeInsets.only(right: 8) : EdgeInsets.zero,
          decoration: BoxDecoration(
            gradient: sel ? Pal.gOrange : null,
            color: sel ? null : (scroll ? p.card : Colors.transparent),
            borderRadius: BorderRadius.circular(13),
            border: scroll && !sel ? Border.all(color: p.line) : null,
            boxShadow: sel ? [BoxShadow(color: Pal.orange.withValues(alpha: .35), blurRadius: 12, offset: const Offset(0, 4))] : null,
          ),
          child: Text(label(t), style: tx(14.5, w: FontWeight.w700, c: sel ? Colors.white : p.ink2)),
        ),
      );
    }

    if (scroll) {
      return SingleChildScrollView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 20), child: Row(children: items.map(one).toList()));
    }
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: p.card2, borderRadius: BorderRadius.circular(14), border: Border.all(color: p.line)),
      child: Row(children: items.map((t) => Expanded(child: one(t))).toList()),
    );
  }
}

// ───────────────────────── Sheets, toast, empty ─────────────────────────

Future<T?> showYSheet<T>(BuildContext context, Widget Function(BuildContext) builder, {bool full = false}) {
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * (full ? .94 : .88)),
    builder: (c) => Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(c).bottom),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        const SizedBox(height: 10),
        Container(width: 44, height: 5, decoration: BoxDecoration(color: c.p.line, borderRadius: BorderRadius.circular(3))),
        Flexible(child: builder(c)),
      ]),
    ),
  );
}

void toast(BuildContext context, String msg, {bool error = false}) {
  final m = ScaffoldMessenger.of(context);
  m.hideCurrentSnackBar();
  m.showSnackBar(SnackBar(
    behavior: SnackBarBehavior.floating,
    backgroundColor: error ? Pal.red : const Color(0xFF221659),
    margin: const EdgeInsets.fromLTRB(16, 0, 16, 96),
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
    content: Row(children: [
      Icon(error ? Ic.alertCircle : Ic.circleCheck, color: error ? Colors.white : Pal.lime, size: 20),
      const SizedBox(width: 10),
      Expanded(child: Text(msg, style: tx(15, w: FontWeight.w600, c: Colors.white))),
    ]),
  ));
}

Future<bool> confirmDialog(BuildContext context, String title, String body, {String ok = 'Xác nhận', bool danger = false}) async {
  final r = await showDialog<bool>(
    context: context,
    builder: (c) => AlertDialog(
      title: Text(title, style: tx(22, w: FontWeight.w800, cond: true)),
      content: Text(body, style: tx(15.5, c: c.p.ink2, h: 1.35)),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c, false), child: Text('Hủy', style: tx(15.5, w: FontWeight.w700, c: c.p.ink2))),
        TextButton(onPressed: () => Navigator.pop(c, true), child: Text(ok, style: tx(15.5, w: FontWeight.w800, c: danger ? Pal.red : Pal.orange))),
      ],
    ),
  );
  return r ?? false;
}

class Empty extends StatelessWidget {
  final IconData icon;
  final String title, hint;
  final String? action;
  final VoidCallback? onAction;
  const Empty(this.icon, this.title, this.hint, {super.key, this.action, this.onAction});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Padding(
      padding: const EdgeInsets.all(32),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        Container(
          width: 72,
          height: 72,
          decoration: BoxDecoration(color: p.orangeTint, borderRadius: BorderRadius.circular(22)),
          child: Icon(icon, size: 34, color: Pal.orange),
        ),
        const SizedBox(height: 16),
        Text(title, style: tx(22, w: FontWeight.w800, cond: true), textAlign: TextAlign.center),
        const SizedBox(height: 6),
        Text(hint, style: tx(15, c: p.ink2, h: 1.35), textAlign: TextAlign.center),
        if (action != null) ...[const SizedBox(height: 18), YBtn(action!, onTap: onAction, full: false, small: true, icon: Ic.plus)],
      ]),
    );
  }
}

/// Key/value row with hairline.
class KV extends StatelessWidget {
  final String k, v;
  final bool bold, last;
  final Color? vc;
  const KV(this.k, this.v, {super.key, this.bold = false, this.last = false, this.vc});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 11),
      decoration: BoxDecoration(border: last ? null : Border(bottom: BorderSide(color: p.line))),
      child: Row(children: [
        Expanded(child: Text(k, style: tx(15, c: p.ink2))),
        const SizedBox(width: 10),
        ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 190),
          child: Text(v, textAlign: TextAlign.right, style: tx(bold ? 17 : 15.5, w: bold ? FontWeight.w800 : FontWeight.w700, c: vc ?? p.ink)),
        ),
      ]),
    );
  }
}

/// Flat list row with leading tinted icon square.
class Row1 extends StatelessWidget {
  final IconData icon;
  final Color color;
  final String title;
  final String? sub;
  final Widget? trailing;
  final VoidCallback? onTap;
  final bool last;
  final Widget? leading;
  const Row1({super.key, required this.icon, required this.title, this.sub, this.trailing, this.onTap, this.color = Pal.orange, this.last = false, this.leading});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Reveal(dy: 8, child: InkWell(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 12),
        decoration: BoxDecoration(border: last ? null : Border(bottom: BorderSide(color: p.line))),
        child: Row(children: [
          leading ??
              Container(
                width: 42,
                height: 42,
                decoration: BoxDecoration(color: p.tint(color), borderRadius: BorderRadius.circular(13)),
                child: Icon(icon, size: 21, color: color),
              ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: tx(16.5, w: FontWeight.w700)),
              if (sub != null) Text(sub!, maxLines: 1, overflow: TextOverflow.ellipsis, style: tx(14, c: p.ink2)),
            ]),
          ),
          if (trailing != null) trailing! else if (onTap != null) Icon(Ic.chevronRight, size: 18, color: p.ink3),
        ]),
      ),
    ));
  }
}

/// Simple pushed-page scaffold with the ribbed header + back button.
class SubPage extends StatelessWidget {
  final String title;
  final String? kicker;
  final List<Widget> actions;
  final Widget body;
  final Widget? bottom;
  final Widget? headerChild;
  final Widget? fab;
  const SubPage({super.key, required this.title, this.kicker, this.actions = const [], required this.body, this.bottom, this.headerChild, this.fab});
  @override
  Widget build(BuildContext context) {
    return Scaffold(
      floatingActionButton: fab,
      body: Column(children: [
        YardHeader(
          kicker: kicker,
          title: title,
          leading: GestureDetector(
            onTap: () => Navigator.maybePop(context),
            child: Container(
              width: 42,
              height: 42,
              decoration: BoxDecoration(color: Colors.white.withValues(alpha: .09), borderRadius: BorderRadius.circular(13), border: Border.all(color: Colors.white.withValues(alpha: .10))),
              child: const Icon(Ic.arrowLeft, color: Colors.white, size: 21),
            ),
          ),
          actions: actions,
          bottomPad: 18,
          child: headerChild,
        ),
        Expanded(child: body),
        if (bottom != null)
          Container(
            padding: EdgeInsets.fromLTRB(20, 12, 20, 12 + MediaQuery.paddingOf(context).bottom),
            decoration: BoxDecoration(color: context.p.card, border: Border(top: BorderSide(color: context.p.line))),
            child: bottom,
          ),
      ]),
    );
  }
}

Route<T> slide<T>(Widget page) => PageRouteBuilder<T>(
      pageBuilder: (_, __, ___) => page,
      transitionDuration: const Duration(milliseconds: 320),
      reverseTransitionDuration: const Duration(milliseconds: 240),
      transitionsBuilder: (_, a, __, child) {
        final c = CurvedAnimation(parent: a, curve: Curves.easeOutCubic);
        return SlideTransition(position: Tween(begin: const Offset(0, .06), end: Offset.zero).animate(c), child: FadeTransition(opacity: c, child: child));
      },
    );

double clamp01(double v) => math.max(0, math.min(1, v));
