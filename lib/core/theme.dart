import 'package:flutter/cupertino.dart' show CupertinoPageTransitionsBuilder;import 'package:flutter/material.dart';

/// "Safety Orange & Graphite" palette for LockerYard.
@immutable
class Pal extends ThemeExtension<Pal> {
  final bool dark;
  final Color bg, card, card2, line, ink, ink2, ink3, graphite, onGraphite;

  const Pal({
    required this.dark,
    required this.bg,
    required this.card,
    required this.card2,
    required this.line,
    required this.ink,
    required this.ink2,
    required this.ink3,
    required this.graphite,
    required this.onGraphite,
  });

  // Brand constants (same in both modes)
  static const orange = Color(0xFFFF6A00);
  static const orangeHot = Color(0xFFFF3D00);
  static const orangeSoft = Color(0xFFFFEBDD);
  static const lime = Color(0xFFC6F432);
  static const mint = Color(0xFF16B364);
  static const amber = Color(0xFFF5A700);
  static const red = Color(0xFFE5382D);
  static const violet = Color(0xFF7A5AF8);
  static const sky = Color(0xFF1C93E6);
  static const steel = Color(0xFF8A94A3);

  static const pink = Color(0xFFF0307A);
  static const gOrange = LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [Color(0xFFFF9A2E), Color(0xFFFF5A1F), Color(0xFFF0307A)],
    stops: [0, .55, 1],
  );
  /// Deep indigo → violet used for headers and hero cards.
  static const gHeader = LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [Color(0xFF2A1380), Color(0xFF5B2BD0), Color(0xFF8B3FD9)],
    stops: [0, .62, 1],
  );
  static const gCard = LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [Color(0xFF4A28B5), Color(0xFF241468)],
  );

  static const light = Pal(
    dark: false,
    bg: Color(0xFFF4F2FB),
    card: Color(0xFFFFFFFF),
    card2: Color(0xFFF8F6FD),
    line: Color(0xFFE8E4F4),
    ink: Color(0xFF1B1540),
    ink2: Color(0xFF58527A),
    ink3: Color(0xFF9792B5),
    graphite: Color(0xFF221659),
    onGraphite: Color(0xFFFFFFFF),
  );

  static const night = Pal(
    dark: true,
    bg: Color(0xFF0D0A1F),
    card: Color(0xFF181334),
    card2: Color(0xFF211A44),
    line: Color(0xFF2E2756),
    ink: Color(0xFFF3F1FC),
    ink2: Color(0xFFB9B3D6),
    ink3: Color(0xFF857FA8),
    graphite: Color(0xFF241B52),
    onGraphite: Color(0xFFFFFFFF),
  );

  Color get orangeTint => dark ? const Color(0xFF3A1F2E) : orangeSoft;
  Color tint(Color c) => c.withValues(alpha: dark ? .20 : .12);

  @override
  Pal copyWith() => this;
  @override
  Pal lerp(ThemeExtension<Pal>? other, double t) => t < .5 ? this : (other as Pal);
}

extension PalCtx on BuildContext {
  Pal get p => Theme.of(this).extension<Pal>()!;
}

const kFont = 'Barlow';
const kCond = 'BarlowCond';

/// Weights are stepped down one notch globally so the UI reads lighter and
/// the Vietnamese diacritics stay crisp (Barlow gets heavy fast).
FontWeight _soften(FontWeight w, bool cond) {
  if (cond) return w.value >= 800 ? FontWeight.w700 : w;
  return switch (w.value) { >= 800 => FontWeight.w700, 700 => FontWeight.w600, 600 => FontWeight.w500, _ => FontWeight.w400 };
}

TextStyle tx(double size, {FontWeight w = FontWeight.w500, Color? c, double? h, double? ls, bool cond = false}) =>
    TextStyle(
      fontFamily: cond ? kCond : kFont,
      fontSize: size,
      fontWeight: _soften(w, cond),
      color: c,
      height: h,
      letterSpacing: ls,
    );

ThemeData buildTheme(Pal p) {
  final base = ThemeData(
    useMaterial3: true,
    brightness: p.dark ? Brightness.dark : Brightness.light,
    fontFamily: kFont,
    scaffoldBackgroundColor: p.bg,
    colorScheme: ColorScheme.fromSeed(
      seedColor: Pal.orange,
      brightness: p.dark ? Brightness.dark : Brightness.light,
      primary: Pal.orange,
      surface: p.card,
    ),
    extensions: [p],
    splashFactory: InkRipple.splashFactory,
    dividerColor: p.line,
  );
  return base.copyWith(
    textTheme: base.textTheme.apply(bodyColor: p.ink, displayColor: p.ink, fontFamily: kFont),
    switchTheme: SwitchThemeData(
      trackOutlineColor: WidgetStateProperty.all(Colors.transparent),
      thumbColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Colors.white : (p.dark ? const Color(0xFFB4B9C2) : Colors.white)),
      trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Pal.orange : (p.dark ? const Color(0xFF3A404B) : const Color(0xFFCFCBC4))),
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: p.card,
      surfaceTintColor: Colors.transparent,
      showDragHandle: false,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(28))),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: p.card,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
    ),
    pageTransitionsTheme: const PageTransitionsTheme(builders: {
      TargetPlatform.android: FadeForwardsPageTransitionsBuilder(),
      TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
    }),
  );
}
