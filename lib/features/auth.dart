import 'dart:math' as math;
import 'package:flutter/material.dart' hide Text;
import '../core/tr.dart';
import 'package:flutter/material.dart' as m show Text;
import 'package:flutter/services.dart';
import '../core/icons.dart';
import '../core/logo.dart';
import '../core/theme.dart';
import '../core/ui.dart';
import '../data/models.dart';
import '../data/state.dart';

const _lightIcons = SystemUiOverlayStyle(statusBarColor: Colors.transparent, statusBarIconBrightness: Brightness.light, statusBarBrightness: Brightness.dark);

// ───────────────────────── Splash ─────────────────────────

class SplashPage extends StatefulWidget {
  final VoidCallback onDone;
  const SplashPage({super.key, required this.onDone});
  @override
  State<SplashPage> createState() => _SplashPageState();
}

class _SplashPageState extends State<SplashPage> with SingleTickerProviderStateMixin {
  late final AnimationController c = AnimationController(vsync: this, duration: const Duration(milliseconds: 2300))
    ..forward().whenComplete(() => Future.delayed(const Duration(milliseconds: 200), () => mounted ? widget.onDone() : null));

  @override
  void dispose() {
    c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: _lightIcons,
      child: Scaffold(
        backgroundColor: const Color(0xFF150E3A),
        body: AnimatedBuilder(
          animation: c,
          builder: (_, __) {
            final door = Curves.easeInOutCubic.transform(clamp01((c.value - .05) / .55));
            final text = Curves.easeOut.transform(clamp01((c.value - .45) / .4));
            final bar = clamp01((c.value - .2) / .75);
            return Stack(children: [
              Positioned.fill(child: CustomPaint(painter: RibPainter(Colors.white))),
              // big shutter closing the whole screen, rolls up
              Positioned.fill(
                child: FractionallySizedBox(
                  alignment: Alignment.topCenter,
                  heightFactor: 1 - door,
                  child: ClipRect(
                    child: Align(
                      alignment: Alignment.bottomCenter,
                      heightFactor: 1,
                      child: Container(
                        decoration: const BoxDecoration(
                          gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xFF2C3039), Color(0xFF1A1D23)]),
                          border: Border(bottom: BorderSide(color: Pal.orange, width: 5)),
                        ),
                        child: CustomPaint(painter: _SlatPainter()),
                      ),
                    ),
                  ),
                ),
              ),
              Center(
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  Transform.scale(scale: .85 + .15 * door, child: Logo(size: 104, lift: door)),
                  const SizedBox(height: 22),
                  Opacity(
                    opacity: text,
                    child: Transform.translate(
                      offset: Offset(0, 12 * (1 - text)),
                      child: Column(children: [
                        Row(mainAxisSize: MainAxisSize.min, children: [
                          Text('Locker', style: tx(40, w: FontWeight.w800, c: Colors.white, cond: true, ls: .5)),
                          Text('Yard', style: tx(40, w: FontWeight.w800, c: Pal.orange, cond: true, ls: .5)),
                        ]),
                        const SizedBox(height: 2),
                        Text('QUẢN LÝ KHO CHO THUÊ', style: tx(13, w: FontWeight.w700, c: Colors.white54, ls: 3, cond: true)),
                      ]),
                    ),
                  ),
                ]),
              ),
              Positioned(
                left: 60,
                right: 60,
                bottom: MediaQuery.paddingOf(context).bottom + 56,
                child: Opacity(
                  opacity: text,
                  child: Column(children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(3),
                      child: LinearProgressIndicator(value: bar, minHeight: 4, backgroundColor: Colors.white12, valueColor: const AlwaysStoppedAnimation(Pal.orange)),
                    ),
                    const SizedBox(height: 10),
                    Text('Đang mở cổng kho…', style: tx(13.5, w: FontWeight.w600, c: Colors.white38)),
                  ]),
                ),
              ),
            ]);
          },
        ),
      ),
    );
  }
}

class _SlatPainter extends CustomPainter {
  @override
  void paint(Canvas c, Size s) {
    final p = Paint()..strokeWidth = 2;
    for (double y = 26; y < s.height; y += 26) {
      p.color = Colors.black.withValues(alpha: .35);
      c.drawLine(Offset(0, y), Offset(s.width, y), p);
      p.color = Colors.white.withValues(alpha: .06);
      c.drawLine(Offset(0, y + 2), Offset(s.width, y + 2), p);
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter o) => false;
}

// ───────────────────────── Onboarding ─────────────────────────

class OnboardingPage extends StatefulWidget {
  final VoidCallback onDone;
  const OnboardingPage({super.key, required this.onDone});
  @override
  State<OnboardingPage> createState() => _OnboardingPageState();
}

class _OnbData {
  final String kicker, title, body;
  final List<String> ticks;
  final Color tone;
  const _OnbData(this.kicker, this.title, this.body, this.ticks, this.tone);
}

class _OnboardingPageState extends State<OnboardingPage> {
  final pc = PageController();
  int page = 0;
  static const pages = [
    _OnbData('SƠ ĐỒ NGĂN', 'Nhìn cả bãi kho\ntrong một màn hình', 'Mỗi ngăn một màu: trống, đã thuê, giữ chỗ, ân hạn. Gộp, tách ngăn bằng vách di động.', ['Tự tính m² và m³', 'Gợi ý ngăn theo số thùng'], Pal.orange),
    _OnbData('HỢP ĐỒNG THU TRƯỚC', 'Thu đủ kỳ đầu,\nhợp đồng mới có hiệu lực', 'Gia hạn, chuyển ngăn, trả ngăn hoàn cọc theo chính sách. Không sổ nợ, không trả góp.', ['Tiền cọc giữ riêng', 'Thu nhiều kỳ có giảm giá'], Pal.sky),
    _OnbData('HẾT KỲ & ÂN HẠN', 'Biết trước hợp đồng\nnào sắp hết kỳ', 'Quy trình ân hạn ghi từng bước: liên hệ, kiểm kê có người chứng kiến. App chỉ ghi nhận, không tự khóa.', ['Danh sách để liên hệ', 'Nhật ký ra vào, kiểm tra'], Pal.red),
    _OnbData('DOANH THU MỖI NGÀY', 'Hôm nay thu được\nbao nhiêu?', 'Doanh thu theo giờ, tuần, tháng. Lấp đầy theo m², giá trị mỗi m² và chênh lệch với giá niêm yết.', ['Đồng bộ trên máy chủ của bạn', 'Dùng nhiều máy cùng lúc'], Pal.mint),
  ];

  @override
  Widget build(BuildContext context) {
    final p = context.p;
    final last = page == pages.length - 1;
    final tone = pages[page].tone;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: _lightIcons,
      child: Scaffold(
        backgroundColor: const Color(0xFF150E3A),
        body: Stack(children: [
          Positioned.fill(child: CustomPaint(painter: RibPainter(Colors.white))),
          Column(children: [
            Padding(
              padding: EdgeInsets.fromLTRB(22, MediaQuery.paddingOf(context).top + 12, 16, 0),
              child: Row(children: [
                const Logo(size: 38),
                const SizedBox(width: 11),
                Text('LockerYard', style: tx(24, w: FontWeight.w800, c: Colors.white, cond: true, ls: .5)),
                const Spacer(),
                AnimatedOpacity(
                  duration: const Duration(milliseconds: 200),
                  opacity: last ? 0 : 1,
                  child: GestureDetector(
                    onTap: last ? null : widget.onDone,
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 9),
                      decoration: BoxDecoration(color: Colors.white.withValues(alpha: .10), borderRadius: BorderRadius.circular(12)),
                      child: Text('Bỏ qua', style: tx(14, w: FontWeight.w700, c: Colors.white70)),
                    ),
                  ),
                ),
              ]),
            ),
            Expanded(
              child: PageView.builder(
                controller: pc,
                itemCount: pages.length,
                onPageChanged: (i) => setState(() => page = i),
                itemBuilder: (_, i) => _OnbSlide(key: ValueKey(i), data: pages[i], index: i, active: i == page),
              ),
            ),
            Container(
              color: p.bg,
              padding: EdgeInsets.fromLTRB(24, 6, 24, 20 + MediaQuery.paddingOf(context).bottom),
              child: Row(children: [
                for (var i = 0; i < pages.length; i++)
                  AnimatedContainer(
                    duration: const Duration(milliseconds: 300),
                    curve: Curves.easeOutCubic,
                    width: i == page ? 36 : 12,
                    height: 8,
                    margin: const EdgeInsets.only(right: 6),
                    decoration: BoxDecoration(color: i == page ? tone : p.line, borderRadius: BorderRadius.circular(4)),
                  ),
                const Spacer(),
                GestureDetector(
                  onTap: () => last ? widget.onDone() : pc.nextPage(duration: const Duration(milliseconds: 380), curve: Curves.easeOutCubic),
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 250),
                    height: 58,
                    padding: EdgeInsets.symmetric(horizontal: last ? 28 : 22),
                    decoration: BoxDecoration(gradient: Pal.gOrange, borderRadius: BorderRadius.circular(20), boxShadow: [BoxShadow(color: Pal.orange.withValues(alpha: .35), blurRadius: 16, offset: const Offset(0, 6))]),
                    child: Row(mainAxisSize: MainAxisSize.min, children: [
                      Text(last ? 'Mở kho' : 'Tiếp', style: tx(17.5, w: FontWeight.w800, c: Colors.white)),
                      const SizedBox(width: 8),
                      Icon(last ? Ic.doorEnter : Ic.arrowRight, color: Colors.white, size: 22),
                    ]),
                  ),
                ),
              ]),
            ),
          ]),
        ]),
      ),
    );
  }
}

class _GlowPainter extends CustomPainter {
  final Color tone;
  const _GlowPainter(this.tone);
  @override
  void paint(Canvas c, Size s) {
    final r = Rect.fromCircle(center: Offset(s.width * .5, s.height * .5), radius: s.width * .75);
    c.drawRect(Offset.zero & s, Paint()..shader = RadialGradient(colors: [tone.withValues(alpha: .55), tone.withValues(alpha: 0)]).createShader(r));
    // floor line with soft shadow
    c.drawRect(Rect.fromLTWH(0, s.height - 1.5, s.width, 1.5), Paint()..color = tone.withValues(alpha: .55));
  }

  @override
  bool shouldRepaint(covariant _GlowPainter o) => o.tone != tone;
}

class _OnbSlide extends StatefulWidget {
  final _OnbData data;
  final int index;
  final bool active;
  const _OnbSlide({super.key, required this.data, required this.index, required this.active});
  @override
  State<_OnbSlide> createState() => _OnbSlideState();
}

class _OnbSlideState extends State<_OnbSlide> with SingleTickerProviderStateMixin {
  late final AnimationController c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1600));
  @override
  void initState() {
    super.initState();
    c.forward();
  }

  @override
  void didUpdateWidget(covariant _OnbSlide o) {
    super.didUpdateWidget(o);
    if (widget.active && !o.active) c.forward(from: 0);
  }

  @override
  void dispose() {
    c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = context.p;
    final d = widget.data;
    return Column(children: [
      Expanded(
        child: Stack(children: [
          Positioned.fill(child: CustomPaint(painter: _GlowPainter(d.tone))),
          Theme(
            data: buildTheme(Pal.night),
            child: DefaultTextStyle(
              style: TextStyle(color: Pal.night.ink, fontFamily: kFont),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(24, 14, 24, 22),
                child: AnimatedBuilder(animation: c, builder: (_, __) => _scene(widget.index, c.value, Pal.night)),
              ),
            ),
          ),
        ]),
      ),
      Container(
        width: double.infinity,
        padding: const EdgeInsets.fromLTRB(24, 24, 24, 10),
        decoration: BoxDecoration(color: p.bg, borderRadius: const BorderRadius.vertical(top: Radius.circular(34))),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          Row(children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
              decoration: BoxDecoration(color: d.tone, borderRadius: BorderRadius.circular(7)),
              child: Text('0${widget.index + 1}', style: tx(16, w: FontWeight.w800, c: Colors.white, cond: true)),
            ),
            const SizedBox(width: 10),
            Text(d.kicker, style: tx(14, w: FontWeight.w800, c: p.ink2, ls: 1.5, cond: true)),
          ]),
          const SizedBox(height: 10),
          Text(d.title, style: tx(34, w: FontWeight.w800, h: 1.06, cond: true)),
          const SizedBox(height: 10),
          Text(d.body, style: tx(15.5, c: p.ink2, h: 1.38)),
          const SizedBox(height: 14),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final t in d.ticks)
              Container(
                padding: const EdgeInsets.fromLTRB(8, 6, 12, 6),
                decoration: BoxDecoration(color: p.tint(d.tone), borderRadius: BorderRadius.circular(12)),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  Icon(Ic.check, size: 16, color: d.tone),
                  const SizedBox(width: 6),
                  Text(t, style: tx(14, w: FontWeight.w700)),
                ]),
              ),
          ]),
          const SizedBox(height: 6),
        ]),
      ),
    ]);
  }

  double _iv(double v, double a, double b) => Curves.easeOutCubic.transform(clamp01((v - a) / (b - a)));

  Widget _scene(int i, double v, Pal p) {
    switch (i) {
      case 0:
        // unit grid
        const statuses = [UStatus.rented, UStatus.rented, UStatus.vacant, UStatus.rented, UStatus.held, UStatus.vacant, UStatus.rented, UStatus.grace, UStatus.rented, UStatus.rented, UStatus.maint, UStatus.vacant, UStatus.rented, UStatus.vacant, UStatus.rented, UStatus.rented, UStatus.locked, UStatus.rented, UStatus.vacant, UStatus.rented];
        return LayoutBuilder(builder: (_, bc) {
          const cols = 5;
          const rows = 4;
          final gap = 8.0;
          final w = (bc.maxWidth - gap * (cols - 1)) / cols;
          final h = math.min(w * 1.05, (bc.maxHeight - gap * (rows - 1)) / rows);
          return Center(
            child: SizedBox(
              height: h * rows + gap * (rows - 1),
              child: Column(children: [
                for (var r = 0; r < rows; r++)
                  Padding(
                    padding: EdgeInsets.only(bottom: r == rows - 1 ? 0 : gap),
                    child: Row(children: [
                      for (var k = 0; k < cols; k++)
                        Padding(
                          padding: EdgeInsets.only(right: k == cols - 1 ? 0 : gap),
                          child: Builder(builder: (_) {
                            final idx = r * cols + k;
                            final s = statuses[idx];
                            final t = _iv(v, idx * .028, idx * .028 + .35);
                            return Opacity(
                              opacity: t,
                              child: Transform.translate(
                                offset: Offset(0, 14 * (1 - t)),
                                child: Container(
                                  width: w,
                                  height: h,
                                  decoration: BoxDecoration(
                                    color: s == UStatus.vacant ? p.card : s.color,
                                    borderRadius: BorderRadius.circular(10),
                                    border: s == UStatus.vacant ? Border.all(color: Pal.mint, width: 2) : null,
                                  ),
                                  alignment: Alignment.center,
                                  child: Text('${String.fromCharCode(65 + r)}${(k + 1).toString().padLeft(2, '0')}', style: tx(15, w: FontWeight.w800, c: s == UStatus.vacant ? Pal.mint : Colors.white, cond: true, ls: .5)),
                                ),
                              ),
                            );
                          }),
                        ),
                    ]),
                  ),
              ]),
            ),
          );
        });
      case 1:
        final rows = [('A03', 'Trần Minh Khoa', .78, 'Còn 24 ngày', Pal.mint), ('B02', 'Gốm Sài Gòn', .35, 'Còn 9 ngày', Pal.amber), ('C01', 'Mộc An', .93, 'Còn 56 ngày', Pal.mint)];
        return Center(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            for (var k = 0; k < rows.length; k++)
              Builder(builder: (_) {
                final t = _iv(v, k * .18, k * .18 + .4);
                final fill = _iv(v, .25 + k * .15, .95);
                final r = rows[k];
                return Opacity(
                  opacity: t,
                  child: Transform.translate(
                    offset: Offset((k.isEven ? -1 : 1) * 30 * (1 - t), 0),
                    child: Container(
                      margin: const EdgeInsets.only(bottom: 12),
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(color: p.card, borderRadius: BorderRadius.circular(16), border: Border.all(color: p.line)),
                      child: Column(children: [
                        Row(children: [
                          Plate(r.$1),
                          const SizedBox(width: 10),
                          Expanded(child: Text(r.$2, style: tx(16, w: FontWeight.w700))),
                          Tag(r.$4, r.$5),
                        ]),
                        const SizedBox(height: 12),
                        ClipRRect(
                          borderRadius: BorderRadius.circular(5),
                          child: LinearProgressIndicator(value: r.$3 * fill, minHeight: 9, backgroundColor: p.line, valueColor: AlwaysStoppedAnimation(r.$5)),
                        ),
                      ]),
                    ),
                  ),
                );
              }),
          ]),
        );
      case 2:
        const steps = [('Hết kỳ', 'Ngày 0'), ('Ân hạn', '7 ngày'), ('Liên hệ', 'Gọi · Zalo'), ('Quyết định', 'Gia hạn / trả')];
        return Center(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            for (var k = 0; k < steps.length; k++)
              Builder(builder: (_) {
                final t = _iv(v, k * .2, k * .2 + .35);
                final tone = [Pal.amber, Pal.red, Pal.violet, Pal.mint][k];
                return Opacity(
                  opacity: t,
                  child: IntrinsicHeight(
                    child: Row(children: [
                      SizedBox(
                        width: 36,
                        child: Column(children: [
                          Container(width: 3, height: 10, color: k == 0 ? Colors.transparent : p.line),
                          Container(width: 30, height: 30, decoration: BoxDecoration(color: tone, borderRadius: BorderRadius.circular(10)), alignment: Alignment.center, child: Text('${k + 1}', style: tx(17, w: FontWeight.w800, c: Colors.white, cond: true))),
                          Expanded(child: Container(width: 3, color: k == steps.length - 1 ? Colors.transparent : p.line)),
                        ]),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Container(
                          margin: const EdgeInsets.only(top: 6, bottom: 6),
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                          decoration: BoxDecoration(color: p.card, borderRadius: BorderRadius.circular(14), border: Border.all(color: p.line)),
                          child: Row(children: [
                            Text(steps[k].$1, style: tx(18, w: FontWeight.w800, cond: true)),
                            const Spacer(),
                            Text(steps[k].$2, style: tx(14, w: FontWeight.w600, c: p.ink2)),
                          ]),
                        ),
                      ),
                    ]),
                  ),
                );
              }),
          ]),
        );
      default:
        const vals = [.35, .52, .44, .7, .6, .86, .74, 1.0];
        return Center(
          child: Container(
            padding: const EdgeInsets.fromLTRB(18, 16, 18, 14),
            decoration: BoxDecoration(color: p.card, borderRadius: BorderRadius.circular(20), border: Border.all(color: p.line)),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Row(children: [
                Text('THU HÔM NAY', style: tx(13, w: FontWeight.w800, c: p.ink3, ls: 1.2, cond: true)),
                const Spacer(),
                Tag('+12%', Pal.mint, icon: Ic.trendingUp),
              ]),
              const SizedBox(height: 4),
              Align(alignment: Alignment.centerLeft, child: BigNum('${(4.85 * _iv(v, 0, .8)).toStringAsFixed(2).replaceAll('.', ',')}', unit: 'triệu đ', size: 44)),
              const SizedBox(height: 14),
              SizedBox(
                height: 120,
                child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                  for (var k = 0; k < vals.length; k++)
                    Expanded(
                      child: Container(
                        margin: const EdgeInsets.symmetric(horizontal: 4),
                        height: 120 * vals[k] * _iv(v, k * .07, k * .07 + .5),
                        decoration: BoxDecoration(color: k == vals.length - 1 ? Pal.orange : (p.dark ? const Color(0xFF3A3F4A) : const Color(0xFF2B2F38)), borderRadius: const BorderRadius.vertical(top: Radius.circular(7))),
                      ),
                    ),
                ]),
              ),
            ]),
          ),
        );
    }
  }
}

// ───────────────────────── Login / Register / Forgot ─────────────────────────

class AuthFlow extends StatefulWidget {
  const AuthFlow({super.key});
  @override
  State<AuthFlow> createState() => _AuthFlowState();
}

enum _Mode { login, register, forgot }

class _AuthFlowState extends State<AuthFlow> {
  _Mode mode = _Mode.login;
  final email = TextEditingController();
  final pass = TextEditingController();
  final name = TextEditingController();
  final phone = TextEditingController();
  final code = TextEditingController();
  bool hide = true, remember = true, busy = false;
  int forgotStep = 0; // 0 email, 1 code+new
  String? err;

  @override
  void dispose() {
    for (final c in [email, pass, name, phone, code]) {
      c.dispose();
    }
    super.dispose();
  }

  int get strength {
    final s = pass.text;
    var n = 0;
    if (s.length >= 8) n++;
    if (RegExp(r'[A-Z]').hasMatch(s) && RegExp(r'[a-z]').hasMatch(s)) n++;
    if (RegExp(r'\d').hasMatch(s)) n++;
    if (RegExp(r'[^A-Za-z0-9]').hasMatch(s)) n++;
    return n;
  }

  Future<void> submit() async {
    final app = context.app;
    setState(() => err = null);
    if (mode == _Mode.login) {
      if (!email.text.contains('@') || pass.text.length < 6) {
        setState(() => err = 'Email hoặc mật khẩu chưa đúng định dạng.');
        return;
      }
    } else if (mode == _Mode.register) {
      if (name.text.trim().isEmpty || !email.text.contains('@') || phone.text.trim().length < 9 || strength < 2) {
        setState(() => err = 'Vui lòng nhập đủ tên, email, SĐT và mật khẩu mạnh hơn.');
        return;
      }
      app.userName = name.text.trim();
      app.phone = phone.text.trim();
    } else {
      if (forgotStep == 0) {
        if (!email.text.contains('@')) {
          setState(() => err = 'Nhập email đã đăng ký.');
          return;
        }
        setState(() => busy = true);
        await Future.delayed(const Duration(milliseconds: 700));
        setState(() {
          busy = false;
          forgotStep = 1;
        });
        return;
      }
      if (code.text.trim().length < 4 || pass.text.length < 8) {
        setState(() => err = 'Nhập mã đã gửi và mật khẩu mới từ 8 ký tự.');
        return;
      }
      setState(() {
        mode = _Mode.login;
        forgotStep = 0;
        pass.clear();
        code.clear();
      });
      toast(context, 'Đã đặt lại mật khẩu. Các thiết bị khác đã bị đăng xuất.');
      return;
    }
    setState(() => busy = true);
    await Future.delayed(const Duration(milliseconds: 650));
    if (!mounted) return;
    app.email = email.text.trim();
    app.signIn();
  }

  @override
  Widget build(BuildContext context) {
    final p = context.p;
    final title = switch (mode) { _Mode.login => 'Đăng nhập', _Mode.register => 'Tạo tài khoản', _Mode.forgot => 'Quên mật khẩu' };
    final sub = switch (mode) {
      _Mode.login => 'Vào bảng điều khiển kho của bạn.',
      _Mode.register => 'Mỗi tài khoản có một cơ sở riêng, dữ liệu tách biệt.',
      _Mode.forgot => forgotStep == 0 ? 'Nhập email, chúng tôi gửi mã đặt lại có hạn ngắn.' : 'Nhập mã 6 số trong email và mật khẩu mới.',
    };
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: _lightIcons,
      child: Scaffold(
        resizeToAvoidBottomInset: true,
        body: Column(children: [
          AnimatedSize(
            duration: const Duration(milliseconds: 300),
            curve: Curves.easeOutCubic,
            child: Container(
              width: double.infinity,
              decoration: const BoxDecoration(gradient: Pal.gHeader, borderRadius: BorderRadius.vertical(bottom: Radius.circular(34))),
              child: Stack(children: [
                Positioned.fill(child: ClipRRect(borderRadius: const BorderRadius.vertical(bottom: Radius.circular(34)), child: Stack(children: [
                  Positioned(right: -60, bottom: -80, child: Container(width: 240, height: 240, decoration: BoxDecoration(shape: BoxShape.circle, gradient: RadialGradient(colors: [Pal.orange.withValues(alpha: .5), Pal.orange.withValues(alpha: 0)])))),
                  Positioned.fill(child: Opacity(opacity: .5, child: CustomPaint(painter: RibPainter(Colors.white)))),
                ]))),
                Padding(
                  padding: EdgeInsets.fromLTRB(24, MediaQuery.paddingOf(context).top + (mode == _Mode.login ? 36 : 14), 24, mode == _Mode.login ? 34 : 20),
                  child: Row(children: [
                    if (mode != _Mode.login)
                      Padding(
                        padding: const EdgeInsets.only(right: 12),
                        child: GestureDetector(
                          onTap: () => setState(() {
                            mode = _Mode.login;
                            forgotStep = 0;
                            err = null;
                          }),
                          child: Container(width: 42, height: 42, decoration: BoxDecoration(color: Colors.white.withValues(alpha: .09), borderRadius: BorderRadius.circular(13)), child: const Icon(Ic.arrowLeft, color: Colors.white, size: 21)),
                        ),
                      ),
                    Logo(size: mode == _Mode.login ? 64 : 42),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          Text('Locker', style: tx(mode == _Mode.login ? 34 : 26, w: FontWeight.w800, c: Colors.white, cond: true)),
                          Text('Yard', style: tx(mode == _Mode.login ? 34 : 26, w: FontWeight.w800, c: Pal.orange, cond: true)),
                        ]),
                        if (mode == _Mode.login) Text('Quản lý kho cho thuê tự quản', style: tx(14.5, w: FontWeight.w600, c: Colors.white60)),
                      ]),
                    ),
                  ]),
                ),
                Positioned(left: 0, right: 0, bottom: 0, child: Center(child: Container(width: 56, height: 5, decoration: const BoxDecoration(color: Pal.orange, borderRadius: BorderRadius.vertical(top: Radius.circular(5)))))),
              ]),
            ),
          ),
          Expanded(
            child: SingleChildScrollView(
              padding: EdgeInsets.fromLTRB(24, 26, 24, 20 + MediaQuery.paddingOf(context).bottom),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: tx(32, w: FontWeight.w800, cond: true)),
                const SizedBox(height: 2),
                Text(sub, style: tx(15.5, c: p.ink2, h: 1.3)),
                const SizedBox(height: 22),
                if (mode == _Mode.register) ...[
                  YField('Họ tên', ctrl: name, icon: Ic.user, hint: 'Nguyễn Văn A'),
                  const SizedBox(height: 14),
                ],
                if (!(mode == _Mode.forgot && forgotStep == 1)) ...[
                  YField('Email', ctrl: email, icon: Ic.mail, type: TextInputType.emailAddress, hint: 'ban@email.com'),
                  const SizedBox(height: 14),
                ],
                if (mode == _Mode.register) ...[
                  YField('Số điện thoại', ctrl: phone, icon: Ic.phone, type: TextInputType.phone, hint: '09xx xxx xxx'),
                  const SizedBox(height: 14),
                ],
                if (mode == _Mode.forgot && forgotStep == 1) ...[
                  YField('Mã đặt lại', ctrl: code, icon: Ic.key, type: TextInputType.number, hint: '6 chữ số'),
                  const SizedBox(height: 14),
                ],
                if (!(mode == _Mode.forgot && forgotStep == 0)) ...[
                  YField(mode == _Mode.forgot ? 'Mật khẩu mới' : 'Mật khẩu', ctrl: pass, icon: Ic.lock, obscure: hide, hint: '••••••••', onChanged: (_) => setState(() {}), suffix: IconButton(icon: Icon(hide ? Ic.eye : Ic.eyeOff, size: 20, color: p.ink3), onPressed: () => setState(() => hide = !hide))),
                ],
                if (mode != _Mode.login && !(mode == _Mode.forgot && forgotStep == 0)) ...[
                  const SizedBox(height: 10),
                  Row(children: [
                    for (var i = 0; i < 4; i++)
                      Expanded(
                        child: Container(
                          height: 6,
                          margin: EdgeInsets.only(right: i == 3 ? 0 : 5),
                          decoration: BoxDecoration(color: i < strength ? [Pal.red, Pal.amber, Pal.mint, Pal.mint][strength - 1] : p.line, borderRadius: BorderRadius.circular(3)),
                        ),
                      ),
                  ]),
                  const SizedBox(height: 6),
                  Text('Từ 8 ký tự, có chữ hoa, chữ thường và số.', style: tx(13.5, c: p.ink3)),
                ],
                if (mode == _Mode.login) ...[
                  const SizedBox(height: 12),
                  Row(children: [
                    GestureDetector(
                      onTap: () => setState(() => remember = !remember),
                      child: Row(children: [
                        AnimatedContainer(
                          duration: const Duration(milliseconds: 150),
                          width: 22,
                          height: 22,
                          decoration: BoxDecoration(color: remember ? Pal.orange : Colors.transparent, borderRadius: BorderRadius.circular(7), border: Border.all(color: remember ? Pal.orange : p.ink3, width: 1.6)),
                          child: remember ? const Icon(Ic.check, size: 15, color: Colors.white) : null,
                        ),
                        const SizedBox(width: 8),
                        Text('Ghi nhớ email', style: tx(14.5, w: FontWeight.w600, c: p.ink2)),
                      ]),
                    ),
                    const Spacer(),
                    GestureDetector(onTap: () => setState(() => mode = _Mode.forgot), child: Text('Quên mật khẩu?', style: tx(14.5, w: FontWeight.w700, c: Pal.orange))),
                  ]),
                ],
                if (err != null) ...[
                  const SizedBox(height: 14),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(color: p.tint(Pal.red), borderRadius: BorderRadius.circular(12)),
                    child: Row(children: [const Icon(Ic.alertCircle, size: 18, color: Pal.red), const SizedBox(width: 8), Expanded(child: Text(err!, style: tx(14, w: FontWeight.w600, c: Pal.red)))]),
                  ),
                ],
                const SizedBox(height: 22),
                YBtn(
                  busy ? 'Đang xử lý…' : switch (mode) { _Mode.login => 'Đăng nhập', _Mode.register => 'Đăng ký và vào kho', _Mode.forgot => forgotStep == 0 ? 'Gửi mã' : 'Đặt lại mật khẩu' },
                  onTap: busy ? null : submit,
                ),
                if (mode != _Mode.forgot) ...[
                  const SizedBox(height: 22),
                  Center(
                    child: GestureDetector(
                      onTap: () => setState(() {
                        mode = mode == _Mode.login ? _Mode.register : _Mode.login;
                        err = null;
                      }),
                      child: m.Text.rich(TextSpan(style: tx(15.5, c: p.ink2), children: [
                        TextSpan(text: tr(mode == _Mode.login ? 'Chưa có tài khoản? ' : 'Đã có tài khoản? ')),
                        TextSpan(text: tr(mode == _Mode.login ? 'Đăng ký' : 'Đăng nhập'), style: tx(15.5, w: FontWeight.w800, c: Pal.orange)),
                      ])),
                    ),
                  ),
                ],
              ]),
            ),
          ),
        ]),
      ),
    );
  }
}

// ───────────────────────── First-run setup ─────────────────────────

class SetupPage extends StatefulWidget {
  const SetupPage({super.key});
  @override
  State<SetupPage> createState() => _SetupPageState();
}

class _SetupPageState extends State<SetupPage> {
  late final name = TextEditingController(text: context.app.siteName);
  late final addr = TextEditingController(text: context.app.siteAddr);
  late final phone = TextEditingController(text: context.app.sitePhone);
  late final hours = TextEditingController(text: context.app.hours);

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    return SubPage(
      title: 'Thiết lập cơ sở',
      kicker: 'Lần đầu sử dụng',
      body: ListView(padding: const EdgeInsets.all(20), children: [
        Text('Tên cơ sở hiển thị trên phiếu thu và thanh đầu app. Bạn sửa được sau.', style: tx(15.5, c: context.p.ink2, h: 1.35)),
        const SizedBox(height: 18),
        YField('Tên cơ sở', ctrl: name, icon: Ic.buildingWarehouse),
        const SizedBox(height: 14),
        YField('Địa chỉ', ctrl: addr, icon: Ic.mapPin),
        const SizedBox(height: 14),
        YField('Số điện thoại', ctrl: phone, icon: Ic.phone, type: TextInputType.phone),
        const SizedBox(height: 14),
        YField('Giờ mở cửa', ctrl: hours, icon: Ic.clock),
      ]),
      bottom: Row(children: [
        Expanded(child: YBtn('Để sau', ghost: true, onTap: () => Navigator.pop(context))),
        const SizedBox(width: 12),
        Expanded(
          flex: 2,
          child: YBtn('Lưu cơ sở', onTap: () {
            app.siteName = name.text.trim().isEmpty ? app.siteName : name.text.trim();
            app.siteAddr = addr.text.trim();
            app.sitePhone = phone.text.trim();
            app.hours = hours.text.trim();
            app.setupDone = true;
            app.startChecks[1] = true;
            app.touch();
            Navigator.pop(context);
          }),
        ),
      ]),
    );
  }
}
