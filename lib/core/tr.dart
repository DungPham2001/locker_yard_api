import 'package:flutter/material.dart' as m;
import 'package:flutter/widgets.dart' hide Text;
import 'en_table.dart';

/// Runtime language. The app's source strings are Vietnamese; English output is
/// produced by a longest-phrase-first lookup so interpolated strings translate too.
class Lang {
  static String code = 'vi';
  static final Map<String, String> _cache = {};
  static RegExp? _re;
  static RegExp? _reCi;
  static Map<String, String>? _low;

  static final List<(RegExp, String)> _pre = [
    (RegExp(r'Còn (\d+) ngày'), r'$1 days left'),
    (RegExp(r'Quá (\d+) ngày'), r'$1 days overdue'),
    (RegExp(r'còn (\d+)n\b'), r'$1d left'),
    (RegExp(r'Quá (\d+)n\b'), r'$1d over'),
  ];
  static final List<(RegExp, String)> _post = [
    (RegExp(r'(?<=\d),(?=\d{1,2}(?!\d))'), '.'),
    (RegExp(r'(\d) (M|B)\b'), r'$1$2'),
    (RegExp(r'\b1 (day|unit|month|period|item|device|profile|business|incident)s\b'), r'1 $1'),
    (RegExp(r'\b1 people\b'), '1 person'),
    (RegExp(r'\b1 staff\b'), '1 staff'),
  ];

  static String en(String s) {
    final hit = _cache[s];
    if (hit != null) return hit;
    if (_re == null) {
      final keys = enPhrases.keys.toList()..sort((a, b) => b.length.compareTo(a.length));
      final word = RegExp(r'[\p{L}\p{N}]', unicode: true);
      final alt = keys.map((k) {
        final pre = word.hasMatch(k[0]) ? r'(?<![\p{L}\p{N}])' : '';
        final suf = word.hasMatch(k[k.length - 1]) ? r'(?![\p{L}\p{N}])' : '';
        return '$pre${RegExp.escape(k)}$suf';
      }).join('|');
      _re = RegExp(alt, unicode: true);
      _reCi = RegExp(alt, unicode: true, caseSensitive: false);
      _low = {for (final e in enPhrases.entries) e.key.toLowerCase(): e.value};
    }
    final caps = s == s.toUpperCase() && s != s.toLowerCase();
    var r = s;
    for (final (re, to) in _pre) {
      r = r.replaceAllMapped(re, (mt) => to.replaceAllMapped(RegExp(r'\$(\d)'), (g) => mt.group(int.parse(g.group(1)!)) ?? ''));
    }
    r = caps
        ? r.replaceAllMapped(_reCi!, (mt) => (_low![mt.group(0)!.toLowerCase()] ?? mt.group(0)!).toUpperCase())
        : r.replaceAllMapped(_re!, (mt) => enPhrases[mt.group(0)] ?? mt.group(0)!);
    for (final (re, to) in _post) {
      r = r.replaceAllMapped(re, (mt) => to.replaceAllMapped(RegExp(r'\$(\d)'), (g) => mt.group(int.parse(g.group(1)!)) ?? ''));
    }
    if (_cache.length > 4000) _cache.clear();
    return _cache[s] = r;
  }
}

/// Translate a plain string outside the widget tree (hints, labels).
String tr(String s) => Lang.code == 'en' ? Lang.en(s) : s;

/// Inherited marker so every [Text] rebuilds when the language changes.
class LangScope extends InheritedWidget {
  const LangScope({super.key, required this.code, required super.child});
  final String code;
  @override
  bool updateShouldNotify(LangScope old) => old.code != code;
}

/// Drop-in replacement for Flutter's Text that translates its content.
class Text extends StatelessWidget {
  const Text(this.data, {super.key, this.style, this.maxLines, this.overflow, this.textAlign, this.softWrap, this.textDirection});
  final String data;
  final TextStyle? style;
  final int? maxLines;
  final TextOverflow? overflow;
  final TextAlign? textAlign;
  final bool? softWrap;
  final TextDirection? textDirection;

  @override
  Widget build(BuildContext context) {
    final scope = context.dependOnInheritedWidgetOfExactType<LangScope>();
    final en = (scope?.code ?? Lang.code) == 'en';
    return m.Text(en ? Lang.en(data) : data, style: style, maxLines: maxLines, overflow: overflow, textAlign: textAlign, softWrap: softWrap, textDirection: textDirection);
  }
}
