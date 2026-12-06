import 'dart:math' as math;
import 'package:flutter/material.dart' hide Text;
import '../core/tr.dart';
import 'package:flutter/services.dart';
import '../core/format.dart';
import '../core/icons.dart';
import '../core/theme.dart';
import '../core/ui.dart';
import '../data/models.dart';
import '../data/state.dart';

enum _CFilter { all, soon, grace, ended, draft }

class ContractsTab extends StatefulWidget {
  const ContractsTab({super.key});
  @override
  State<ContractsTab> createState() => _ContractsTabState();
}

class _ContractsTabState extends State<ContractsTab> {
  _CFilter f = _CFilter.all;
  String q = '';

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    var list = app.contracts.where((c) {
      final d = c.daysLeft(app.now);
      final ok = switch (f) {
        _CFilter.all => c.status != CStatus.ended,
        _CFilter.soon => c.status == CStatus.active && d <= 14,
        _CFilter.grace => c.status == CStatus.grace,
        _CFilter.ended => c.status == CStatus.ended,
        _CFilter.draft => c.status == CStatus.draft,
      };
      if (!ok) return false;
      if (q.isEmpty) return true;
      final u = app.unitById(c.unitId);
      return noAccent('${app.tenantOf(c.tenantId)?.name} ${u?.code} ${c.id}').contains(noAccent(q));
    }).toList()
      ..sort((a, b) => a.daysLeft(app.now).compareTo(b.daysLeft(app.now)));
    final active = app.contracts.where((c) => c.status == CStatus.active).length;
    final graceN = app.contracts.where((c) => c.status == CStatus.grace).length;
    return Column(children: [
      YardHeader(
        kicker: '$active đang hiệu lực · $graceN quá hạn chờ xử lý',
        title: 'Hợp đồng',
        actions: [
          HeaderBtn(Ic.doorEnter, () => Navigator.push(context, slide(const AccessLogPage()))),
          HeaderBtn(Ic.plus, () => Navigator.push(context, slide(const NewContractPage())), filled: true),
        ],
        bottomPad: 16,
        child: Container(
          height: 46,
          padding: const EdgeInsets.symmetric(horizontal: 14),
          decoration: BoxDecoration(color: Colors.white.withValues(alpha: .09), borderRadius: BorderRadius.circular(14), border: Border.all(color: Colors.white.withValues(alpha: .10))),
          child: Row(children: [
            const Icon(Ic.search, size: 20, color: Colors.white54),
            const SizedBox(width: 10),
            Expanded(
              child: TextField(
                onChanged: (v) => setState(() => q = v),
                style: tx(16, w: FontWeight.w600, c: Colors.white),
                cursorColor: Pal.orange,
                decoration: InputDecoration(border: InputBorder.none, isCollapsed: true, hintText: tr('Tìm tên, mã ngăn, mã hợp đồng'), hintStyle: tx(15.5, c: Colors.white38)),
              ),
            ),
          ]),
        ),
      ),
      const SizedBox(height: 12),
      Slats<_CFilter>(
        items: _CFilter.values,
        value: f,
        scroll: true,
        onChanged: (v) => setState(() => f = v),
        label: (e) => switch (e) {
          _CFilter.all => 'Đang thuê',
          _CFilter.soon => 'Sắp hết hạn',
          _CFilter.grace => 'Ân hạn · $graceN',
          _CFilter.ended => 'Đã kết thúc',
          _CFilter.draft => 'Nháp',
        },
      ),
      Expanded(
        child: list.isEmpty
            ? Center(child: Empty(Ic.fileText, 'Chưa có hợp đồng', f == _CFilter.all ? 'Tạo hợp đồng đầu tiên: chọn người thuê, ngăn và thu kỳ đầu.' : 'Không có hợp đồng nào trong nhóm này.', action: 'Tạo hợp đồng', onAction: () => Navigator.push(context, slide(const NewContractPage()))))
            : ListView.builder(
                padding: const EdgeInsets.fromLTRB(20, 14, 20, 24),
                itemCount: list.length,
                itemBuilder: (_, i) => _ContractCard(c: list[i]),
              ),
      ),
    ]);
  }
}

class _ContractCard extends StatelessWidget {
  final Contract c;
  const _ContractCard({required this.c});
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final u = app.unitById(c.unitId);
    final d = c.daysLeft(app.now);
    final ended = c.status == CStatus.ended;
    final col = ended ? Pal.steel : d < 0 ? Pal.red : d <= 7 ? Pal.orange : d <= 14 ? Pal.amber : Pal.mint;
    final total = c.end.difference(c.start).inDays.clamp(1, 9999);
    final used = app.now.difference(c.start).inDays.clamp(0, total);
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Reveal(
        child: Material(
        color: p.card,
        borderRadius: BorderRadius.circular(22),
        elevation: 0,
        shadowColor: Colors.transparent,
        child: InkWell(
          borderRadius: BorderRadius.circular(22),
          onTap: () => Navigator.push(context, slide(ContractDetail(c.id))),
          child: Container(
            decoration: BoxDecoration(color: p.card, borderRadius: BorderRadius.circular(22), border: p.dark ? Border.all(color: p.line) : null, boxShadow: p.dark ? null : [BoxShadow(color: const Color(0xFF3B1F9A).withValues(alpha: .08), blurRadius: 20, offset: const Offset(0, 8))]),
            child: IntrinsicHeight(
              child: Row(children: [
                // countdown stub
                Container(
                  width: 84,
                  decoration: BoxDecoration(
                    gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color.lerp(col, Colors.white, .22)!, Color.lerp(col, Colors.black, .12)!]),
                    borderRadius: const BorderRadius.horizontal(left: Radius.circular(22)),
                  ),
                  child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                    if (ended) const Icon(Ic.check, size: 30, color: Colors.white) else Text('${d.abs()}', style: tx(38, w: FontWeight.w800, c: Colors.white, h: 1, cond: true)),
                    const SizedBox(height: 2),
                    Text(ended ? 'đã kết thúc' : d < 0 ? 'ngày quá hạn' : d == 0 ? 'hết hạn hôm nay' : 'ngày còn lại', textAlign: TextAlign.center, style: tx(11.5, w: FontWeight.w700, c: Colors.white.withValues(alpha: .92))),
                  ]),
                ),
                // perforation
                CustomPaint(size: const Size(2, double.infinity), painter: _Perf(p.line)),
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(14, 12, 12, 12),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        Plate(u?.code ?? '—', color: u?.status.color ?? Pal.steel),
                        const SizedBox(width: 8),
                        Tag(c.status.label, c.status.color),
                        const Spacer(),
                        Text(c.id, style: tx(12.5, w: FontWeight.w700, c: p.ink3)),
                      ]),
                      const SizedBox(height: 8),
                      Text(app.tname(c.tenantId), maxLines: 1, overflow: TextOverflow.ellipsis, style: tx(17.5, w: FontWeight.w800)),
                      Text('${money(c.price)} mỗi ${c.cycle.toLowerCase()} · hết hạn ${dm(c.end)}', style: tx(14, c: p.ink2)),
                      const SizedBox(height: 9),
                      ClipRRect(borderRadius: BorderRadius.circular(3), child: LinearProgressIndicator(value: used / total, minHeight: 5, backgroundColor: p.line, valueColor: AlwaysStoppedAnimation(col))),
                    ]),
                  ),
                ),
              ]),
            ),
          ),
        ),
      )),
    );
  }
}

class _Perf extends CustomPainter {
  final Color c;
  _Perf(this.c);
  @override
  void paint(Canvas canvas, Size s) {
    final p = Paint()..color = c..strokeWidth = 2;
    for (double y = 4; y < s.height; y += 8) {
      canvas.drawLine(Offset(1, y), Offset(1, y + 4), p);
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter o) => false;
}

// ───────────────────────── Detail ─────────────────────────

class ContractDetail extends StatelessWidget {
  final String id;
  const ContractDetail(this.id, {super.key});

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final c = app.contractOf(id);
    if (c == null) return const Scaffold();
    final u = app.unitById(c.unitId);
    final t = app.tenantOf(c.tenantId);
    final d = c.daysLeft(app.now);
    final ended = c.status == CStatus.ended;
    final col = ended ? Pal.steel : d < 0 ? Pal.red : d <= 7 ? Pal.orange : Pal.mint;
    return SubPage(
      title: u?.code ?? c.id,
      kicker: 'Hợp đồng ${c.id}',
      actions: [HeaderBtn(Ic.share, () {
        Clipboard.setData(ClipboardData(text: 'Phiếu thu tạm tính ${c.id}\nNgăn ${u?.code} · ${money(c.price)} mỗi ${c.cycle.toLowerCase()}\nHết hạn ${dmy(c.end)}\n(Tài liệu nội bộ, không phải hóa đơn)'));
        toast(context, 'Đã sao chép phiếu thu để chia sẻ');
      })],
      bottom: ended
          ? null
          : Row(children: [
              Expanded(flex: 3, child: YBtn('Chuyển', ghost: true, icon: Ic.arrowsExchange, onTap: () => showYSheet(context, (x) => _MoveSheet(c: c)))),
              const SizedBox(width: 10),
              Expanded(flex: 7, child: YBtn(c.status == CStatus.grace ? 'Gia hạn + phí muộn' : 'Gia hạn', icon: Ic.refresh, onTap: () => showYSheet(context, (x) => RenewSheet(c: c), full: true))),
            ]),
      body: ListView(padding: const EdgeInsets.fromLTRB(20, 18, 20, 24), children: [
        // term card
        Panel(
          gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color.lerp(col, Colors.white, .18)!, Color.lerp(col, Colors.black, .22)!]),
          padding: const EdgeInsets.all(18),
          child: Column(children: [
            Row(children: [
              Container(width: 60, height: 60, alignment: Alignment.center, decoration: BoxDecoration(color: Colors.white.withValues(alpha: .20), borderRadius: BorderRadius.circular(18)), child: ended ? const Icon(Ic.check, size: 30, color: Colors.white) : Text('${d.abs()}', style: tx(34, w: FontWeight.w800, c: Colors.white, cond: true))),
              const SizedBox(width: 14),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(ended ? 'Hợp đồng đã kết thúc' : d < 0 ? 'Đã quá hạn ${-d} ngày' : d == 0 ? 'Hết hạn hôm nay' : 'Còn $d ngày là hết hạn', style: tx(19, w: FontWeight.w700, c: Colors.white)),
                  const SizedBox(height: 2),
                  Text('Từ ${dmy(c.start)} đến ${dmy(c.end)}', style: tx(14, c: Colors.white.withValues(alpha: .85))),
                ]),
              ),
            ]),
            const SizedBox(height: 16),
            Builder(builder: (_) {
              final total = c.end.difference(c.start).inDays.clamp(1, 9999);
              final used = app.now.difference(c.start).inDays.clamp(0, total);
              return ClipRRect(borderRadius: BorderRadius.circular(6), child: LinearProgressIndicator(value: used / total, minHeight: 10, backgroundColor: Colors.white.withValues(alpha: .25), valueColor: const AlwaysStoppedAnimation(Colors.white)));
            }),
            const SizedBox(height: 10),
            Row(children: [
              Text('Trạng thái: ${c.status.label}', style: tx(13.5, w: FontWeight.w600, c: Colors.white)),
              const Spacer(),
              Text('Đã qua ${app.now.difference(c.start).inDays.clamp(0, 9999)} ngày', style: tx(13.5, c: Colors.white.withValues(alpha: .85))),
            ]),
          ]),
        ),
        // tenant
        const Sect('Người thuê', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
        Panel(
          child: Row(children: [
            CircleAvatar(radius: 24, backgroundColor: p.orangeTint, child: Text((t?.name ?? '?').split(' ').last.substring(0, 1), style: tx(22, w: FontWeight.w800, c: Pal.orange, cond: true))),
            const SizedBox(width: 12),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(app.tname(c.tenantId), style: tx(17.5, w: FontWeight.w800)), Text('${t?.kind} · ${t?.phone}', style: tx(14, c: p.ink2))])),
            RoundBtn(Ic.phone, () {
              Clipboard.setData(ClipboardData(text: t?.phone ?? ''));
              toast(context, 'Đã sao chép SĐT');
            }),
          ]),
        ),
        // money
        const Sect('Tiền', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
        Panel(
          child: Column(children: [
            KV('Giá thuê mỗi ${c.cycle.toLowerCase()}', money(c.price)),
            KV('Tiền cọc đang giữ hộ', ended ? 'Đã hoàn' : money(c.deposit)),
            KV('Tiền thuê đã đóng, còn dùng', ended ? '—' : money((d.clamp(0, 365) / (c.cycle == 'Tuần' ? 7 : c.cycle == 'Quý' ? 91 : 30) * c.price).round())),
            KV('Tiền cọc có vào doanh thu không?', 'Không tính', last: true),
          ]),
        ),
        // grace workflow
        if (c.status == CStatus.grace) ...[
          const Sect('Việc cần làm khi quá hạn', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
          _GraceSteps(c: c),
        ],
        // history
        const Sect('Lịch sử hợp đồng', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
        Panel(
          child: Column(children: [
            for (var i = 0; i < c.history.length; i++)
              IntrinsicHeight(
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  SizedBox(
                    width: 22,
                    child: Column(children: [
                      Container(margin: const EdgeInsets.only(top: 5), width: 12, height: 12, decoration: BoxDecoration(color: i == 0 ? Pal.orange : p.ink3, borderRadius: BorderRadius.circular(4))),
                      if (i < c.history.length - 1) Expanded(child: Container(width: 2, color: p.line)),
                    ]),
                  ),
                  Expanded(child: Padding(padding: const EdgeInsets.only(bottom: 14), child: Text(c.history[i], style: tx(15, h: 1.3)))),
                ]),
              ),
          ]),
        ),
        if (!ended) ...[
          const SizedBox(height: 16),
          Row(children: [
            Expanded(child: YBtn('Ghi liên hệ', ghost: true, small: true, icon: Ic.messageCircle, onTap: () {
              c.history.insert(0, '${dmy(app.now)} · Đã gọi điện cho ${t?.name.split(' ').last}, hẹn gia hạn trong tuần');
              app.touch();
              toast(context, 'Đã ghi lần liên hệ');
            })),
            const SizedBox(width: 10),
            Expanded(child: YBtn('Trả ngăn', ghost: true, small: true, color: Pal.red, icon: Ic.doorExit, onTap: () => showYSheet(context, (x) => _ReturnSheet(c: c)))),
          ]),
        ],
      ]),
    );
  }
}

class _GraceSteps extends StatefulWidget {
  final Contract c;
  const _GraceSteps({required this.c});
  @override
  State<_GraceSteps> createState() => _GraceStepsState();
}

class _GraceStepsState extends State<_GraceSteps> {
  final done = <int>{0};
  static const steps = [
    ('Hợp đồng hết hạn, bắt đầu ân hạn', 'Hệ thống tự ghi lại ngày hết hạn'),
    ('Gọi điện cho người thuê lần 1', 'Ghi lại kết quả và ngày hẹn'),
    ('Nhắn Zalo hoặc gặp trực tiếp lần 2', 'Nhắc khoản phí gia hạn muộn'),
    ('Kiểm kê đồ trong ngăn', 'Cần 2 nhân viên chứng kiến, ghi tên và danh sách đồ'),
    ('Chốt phương án xử lý', 'Trả ngăn, gia hạn hoặc xử lý theo chính sách'),
  ];
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Panel(
      padding: const EdgeInsets.fromLTRB(16, 6, 16, 6),
      child: Column(children: [
        for (var i = 0; i < steps.length; i++)
          InkWell(
            onTap: () => setState(() => done.contains(i) ? done.remove(i) : done.add(i)),
            child: Container(
              padding: const EdgeInsets.symmetric(vertical: 11),
              decoration: BoxDecoration(border: i == steps.length - 1 ? null : Border(bottom: BorderSide(color: p.line))),
              child: Row(children: [
                AnimatedContainer(
                  duration: const Duration(milliseconds: 160),
                  width: 26,
                  height: 26,
                  decoration: BoxDecoration(color: done.contains(i) ? Pal.mint : Colors.transparent, borderRadius: BorderRadius.circular(8), border: Border.all(color: done.contains(i) ? Pal.mint : p.ink3, width: 1.8)),
                  child: done.contains(i) ? const Icon(Ic.check, size: 17, color: Colors.white) : null,
                ),
                const SizedBox(width: 12),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(steps[i].$1, style: tx(15.5, w: FontWeight.w700)), Text(steps[i].$2, style: tx(13.5, c: p.ink2))])),
              ]),
            ),
          ),
        Padding(padding: const EdgeInsets.only(top: 8, bottom: 8), child: Text('App chỉ ghi nhận từng bước, không tự khóa ngăn và không tự thanh lý.', style: tx(12.5, c: p.ink3, h: 1.3))),
      ]),
    );
  }
}

// ───────────────────────── Payment box (cash / transfer + QR) ─────────────────────────

class PayBox extends StatelessWidget {
  final int amount;
  final String method;
  final ValueChanged<String> onMethod;
  final String note;
  const PayBox({super.key, required this.amount, required this.method, required this.onMethod, required this.note});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Column(children: [
      Slats<String>(items: const ['Tiền mặt', 'Chuyển khoản', 'Miễn phí'], value: method, label: (e) => e, onChanged: onMethod),
      if (method == 'Chuyển khoản') ...[
        const SizedBox(height: 12),
        Panel(
          child: Row(children: [
            Container(
              width: 112,
              height: 112,
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12), border: Border.all(color: p.line)),
              child: CustomPaint(painter: _QrPainter(amount)),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Quét để chuyển khoản', style: tx(15, w: FontWeight.w800)),
                const SizedBox(height: 4),
                Text('Số TK 0071 0004 8821', style: tx(14.5, w: FontWeight.w700, c: p.ink2)),
                Text('Nội dung: $note', style: tx(13.5, c: p.ink2)),
                const SizedBox(height: 6),
                Text('Chỉ hiển thị. App không biết người thuê đã chuyển hay chưa, hãy đối chiếu rồi mới ghi nhận.', style: tx(12, c: p.ink3, h: 1.25)),
              ]),
            ),
          ]),
        ),
      ],
      if (method == 'Miễn phí')
        Padding(
          padding: const EdgeInsets.only(top: 12),
          child: YField('Lý do miễn phí (bắt buộc)', hint: 'Ví dụ: khách thân thiết, bù sự cố'),
        ),
    ]);
  }
}

class _QrPainter extends CustomPainter {
  final int seed;
  _QrPainter(this.seed);
  @override
  void paint(Canvas c, Size s) {
    const n = 25;
    final cell = s.width / n;
    final r = math.Random(seed);
    final paint = Paint()..color = const Color(0xFF150E3A);
    bool finder(int x, int y) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        if (finder(x, y)) continue;
        if (r.nextDouble() > .52) c.drawRect(Rect.fromLTWH(x * cell, y * cell, cell, cell), paint);
      }
    }
    void eye(int ox, int oy) {
      c.drawRect(Rect.fromLTWH(ox * cell, oy * cell, 7 * cell, 7 * cell), paint);
      c.drawRect(Rect.fromLTWH((ox + 1) * cell, (oy + 1) * cell, 5 * cell, 5 * cell), Paint()..color = Colors.white);
      c.drawRect(Rect.fromLTWH((ox + 2) * cell, (oy + 2) * cell, 3 * cell, 3 * cell), paint);
    }

    eye(0, 0);
    eye(n - 7, 0);
    eye(0, n - 7);
  }

  @override
  bool shouldRepaint(covariant _QrPainter o) => o.seed != seed;
}

// ───────────────────────── Renew / Move / Return ─────────────────────────

class RenewSheet extends StatefulWidget {
  final Contract c;
  const RenewSheet({super.key, required this.c});
  @override
  State<RenewSheet> createState() => _RenewSheetState();
}

class _RenewSheetState extends State<RenewSheet> {
  int periods = 1;
  String method = 'Tiền mặt';
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final c = widget.c;
    final base = c.price * periods;
    final disc = periods >= 12 ? .10 : periods >= 6 ? .06 : periods >= 3 ? .03 : 0.0;
    final late = c.status == CStatus.grace ? (c.price * app.lateFeePct / 100).round() : 0;
    final total = (base * (1 - disc)).round() + late;
    return ListView(shrinkWrap: true, padding: EdgeInsets.fromLTRB(20, 16, 20, 20 + MediaQuery.paddingOf(context).bottom), children: [
      Text('Gia hạn ${c.id}', style: tx(28, w: FontWeight.w800, cond: true)),
      Text('Thu đủ mới ghi nhận gia hạn. Không ghi nợ.', style: tx(14.5, c: p.ink2)),
      const SizedBox(height: 16),
      Text('Số kỳ thu trước', style: tx(13.5, w: FontWeight.w700, c: p.ink2)),
      const SizedBox(height: 8),
      Slats<int>(items: const [1, 3, 6, 12], value: periods, label: (e) => '$e kỳ', onChanged: (v) => setState(() => periods = v)),
      const SizedBox(height: 14),
      Panel(
        child: Column(children: [
          KV('$periods kỳ × ${money(c.price)}', money(base)),
          if (disc > 0) KV('Giảm thu trước ${(disc * 100).round()}%', '-${money((base * disc).round())}', vc: Pal.mint),
          if (late > 0) KV('Phí gia hạn muộn ${app.lateFeePct}%', '+${money(late)}', vc: Pal.red),
          KV('Cần thu', money(total), bold: true, last: true, vc: Pal.orange),
        ]),
      ),
      const SizedBox(height: 14),
      PayBox(amount: total, method: method, onMethod: (v) => setState(() => method = v), note: 'GIAHAN ${c.id}'),
      const SizedBox(height: 18),
      YBtn('Đã thu đủ ${money(total)}', icon: Ic.circleCheck, onTap: () {
        app.renew(c, periods);
        Navigator.pop(context);
        toast(context, 'Đã gia hạn $periods kỳ, hết kỳ mới ${dm(c.end)}');
      }),
    ]);
  }
}

class _MoveSheet extends StatefulWidget {
  final Contract c;
  const _MoveSheet({required this.c});
  @override
  State<_MoveSheet> createState() => _MoveSheetState();
}

class _MoveSheetState extends State<_MoveSheet> {
  String? to;
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final vac = app.units.where((u) => u.status == UStatus.vacant).toList();
    final from = app.unitById(widget.c.unitId)!;
    final cur = app.size(from.sizeId);
    final tu = to == null ? null : app.unitById(to!);
    final diffMonth = tu == null ? 0 : app.size(tu.sizeId).priceMonth * tu.mult - cur.priceMonth * from.mult;
    final days = widget.c.daysLeft(app.now).clamp(0, 365);
    final diff = (diffMonth * days / 30).round();
    return ListView(shrinkWrap: true, padding: EdgeInsets.fromLTRB(20, 16, 20, 20 + MediaQuery.paddingOf(context).bottom), children: [
      Text('Chuyển khỏi ${from.code}', style: tx(28, w: FontWeight.w800, cond: true)),
      Text('Chọn ngăn trống. Phần chênh tính theo $days ngày còn lại.', style: tx(14.5, c: p.ink2)),
      const SizedBox(height: 14),
      Wrap(spacing: 10, runSpacing: 10, children: [
        for (final u in vac)
          GestureDetector(
            onTap: () => setState(() => to = u.id),
            child: Container(
              padding: const EdgeInsets.fromLTRB(10, 8, 12, 8),
              decoration: BoxDecoration(color: to == u.id ? p.orangeTint : p.card, borderRadius: BorderRadius.circular(13), border: Border.all(color: to == u.id ? Pal.orange : p.line, width: to == u.id ? 2 : 1)),
              child: Row(mainAxisSize: MainAxisSize.min, children: [Plate(u.code, color: Pal.mint), const SizedBox(width: 8), Text('${m2s(app.m2(u))}m²', style: tx(13.5, w: FontWeight.w700, c: p.ink2))]),
            ),
          ),
      ]),
      if (tu != null) ...[
        const SizedBox(height: 16),
        Panel(
          child: Column(children: [
            KV('Ngăn mới', '${tu.code} · ${m2s(app.m2(tu))} m²'),
            KV(diff >= 0 ? 'Thu thêm phần chênh' : 'Hoàn phần chênh', money(diff.abs()), bold: true, last: true, vc: diff >= 0 ? Pal.orange : Pal.mint),
          ]),
        ),
      ],
      const SizedBox(height: 18),
      YBtn('Xác nhận chuyển ngăn', onTap: to == null
          ? null
          : () {
              app.moveUnit(widget.c, to!);
              Navigator.pop(context);
              toast(context, 'Đã chuyển sang ${tu!.code}, ${from.code} chờ dọn');
            }),
    ]);
  }
}

class _ReturnSheet extends StatefulWidget {
  final Contract c;
  const _ReturnSheet({required this.c});
  @override
  State<_ReturnSheet> createState() => _ReturnSheetState();
}

class _ReturnSheetState extends State<_ReturnSheet> {
  bool clean = true, damaged = false;
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final c = widget.c;
    final dmg = damaged ? 150000 : 0;
    final refund = (c.deposit - dmg).clamp(0, c.deposit);
    return ListView(shrinkWrap: true, padding: EdgeInsets.fromLTRB(20, 16, 20, 20 + MediaQuery.paddingOf(context).bottom), children: [
      Text('Trả ngăn', style: tx(28, w: FontWeight.w800, cond: true)),
      Text('Kiểm tra ngăn bằng chữ, hoàn cọc theo tình trạng.', style: tx(14.5, c: p.ink2)),
      const SizedBox(height: 14),
      _Check('Đã dọn hết đồ', clean, (v) => setState(() => clean = v)),
      _Check('Ngăn có hư hại (trừ cọc 150.000 đ)', damaged, (v) => setState(() => damaged = v)),
      const SizedBox(height: 12),
      Panel(
        child: Column(children: [
          KV('Cọc đang giữ', money(c.deposit)),
          if (damaged) KV('Trừ hư hại', '-${money(dmg)}', vc: Pal.red),
          KV('Hoàn cọc', money(refund), bold: true, last: true, vc: Pal.mint),
        ]),
      ),
      const SizedBox(height: 8),
      Text('Trả sớm: phần chưa dùng hoàn theo chính sách chụp lại lúc thu (có thể không hoàn).', style: tx(13, c: p.ink3, h: 1.3)),
      const SizedBox(height: 16),
      YBtn('Xác nhận trả ngăn', color: Pal.red, onTap: clean
          ? () {
              app.returnUnit(c);
              Navigator.pop(context);
              toast(context, 'Đã trả ngăn, hoàn cọc ${money(refund)}');
            }
          : null),
    ]);
  }
}

class _Check extends StatelessWidget {
  final String t;
  final bool v;
  final ValueChanged<bool> on;
  const _Check(this.t, this.v, this.on);
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return GestureDetector(
      onTap: () => on(!v),
      behavior: HitTestBehavior.opaque,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(children: [
          AnimatedContainer(
            duration: const Duration(milliseconds: 150),
            width: 26,
            height: 26,
            decoration: BoxDecoration(color: v ? Pal.orange : Colors.transparent, borderRadius: BorderRadius.circular(8), border: Border.all(color: v ? Pal.orange : p.ink3, width: 1.8)),
            child: v ? const Icon(Ic.check, size: 17, color: Colors.white) : null,
          ),
          const SizedBox(width: 12),
          Expanded(child: Text(t, style: tx(15.5, w: FontWeight.w600))),
        ]),
      ),
    );
  }
}

// ───────────────────────── New contract wizard ─────────────────────────

class NewContractPage extends StatefulWidget {
  final String? unitId, tenantId;
  const NewContractPage({super.key, this.unitId, this.tenantId});
  @override
  State<NewContractPage> createState() => _NewContractPageState();
}

class _NewContractPageState extends State<NewContractPage> {
  int step = 0;
  String? tenantId, unitId;
  String cycle = 'Tháng';
  int periods = 1;
  bool goods = false, agree = false;
  String method = 'Tiền mặt';
  final newName = TextEditingController();
  final newPhone = TextEditingController();
  bool addingTenant = false;
  final goodsText = TextEditingController(text: 'Đồ gia dụng, thùng carton');

  @override
  void initState() {
    super.initState();
    tenantId = widget.tenantId;
    unitId = widget.unitId;
    if (tenantId != null) step = unitId != null ? 2 : 1;
    if (tenantId == null && unitId != null) step = 0;
  }

  int priceOf(AppState app) {
    final u = unitId == null ? null : app.unitById(unitId!);
    if (u == null) return 0;
    final m = app.size(u.sizeId).priceMonth * u.mult;
    return cycle == 'Tuần' ? (m / 4).round() : cycle == 'Quý' ? (m * 2.8).round() : m;
  }

  int depositOf(AppState app) {
    final u = unitId == null ? null : app.unitById(unitId!);
    return u == null ? 0 : app.size(u.sizeId).priceMonth * u.mult;
  }

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    const titles = ['Người thuê', 'Chọn ngăn', 'Điều khoản', 'Thu tiền'];
    final price = priceOf(app);
    final dep = depositOf(app);
    final disc = periods >= 4 ? .06 : periods >= 3 ? .04 : 0.0;
    final rent = (price * periods * (1 - disc)).round();
    final total = rent + dep;
    final canNext = switch (step) { 0 => tenantId != null, 1 => unitId != null, 2 => goods && agree, _ => true };
    return SubPage(
      title: 'Hợp đồng mới',
      kicker: 'Bước ${step + 1}/4 · ${titles[step]}',
      headerChild: Row(children: [
        for (var i = 0; i < 4; i++)
          Expanded(
            child: Container(
              height: 6,
              margin: EdgeInsets.only(right: i == 3 ? 0 : 6),
              decoration: BoxDecoration(color: i <= step ? Pal.orange : Colors.white24, borderRadius: BorderRadius.circular(3)),
            ),
          ),
      ]),
      bottom: Row(children: [
        if (step > 0) ...[Expanded(child: YBtn('Quay lại', ghost: true, onTap: () => setState(() => step--))), const SizedBox(width: 12)],
        Expanded(
          flex: 2,
          child: YBtn(step == 3 ? 'Đã thu ${money(total)} · kích hoạt' : 'Tiếp tục', icon: step == 3 ? Ic.circleCheck : null, onTap: !canNext
              ? null
              : () {
                  if (step < 3) {
                    setState(() => step++);
                  } else {
                    final c = app.createContract(tenantId: tenantId!, unitId: unitId!, cycle: cycle, periods: periods, price: price, deposit: dep);
                    Navigator.pop(context);
                    toast(context, 'Hợp đồng ${c?.id} đã có hiệu lực');
                  }
                }),
        ),
      ]),
      body: AnimatedSwitcher(
        duration: const Duration(milliseconds: 260),
        child: KeyedSubtree(
          key: ValueKey(step),
          child: ListView(padding: const EdgeInsets.all(20), children: [
            if (step == 0) ..._stepTenant(app, p),
            if (step == 1) ..._stepUnit(app, p),
            if (step == 2) ..._stepTerms(app, p, price, dep, disc),
            if (step == 3) ..._stepPay(app, p, rent, dep, total),
          ]),
        ),
      ),
    );
  }

  List<Widget> _stepTenant(AppState app, Pal p) => [
        Slats<bool>(items: const [false, true], value: addingTenant, label: (e) => e ? 'Người thuê mới' : 'Đã có hồ sơ', onChanged: (v) => setState(() => addingTenant = v)),
        const SizedBox(height: 16),
        if (addingTenant) ...[
          YField('Họ tên / tên doanh nghiệp', ctrl: newName, icon: Ic.user),
          const SizedBox(height: 12),
          YField('Số điện thoại', ctrl: newPhone, icon: Ic.phone, type: TextInputType.phone),
          const SizedBox(height: 8),
          Text('Không lưu số giấy tờ tùy thân và không ảnh.', style: tx(13, c: p.ink3)),
          const SizedBox(height: 14),
          YBtn('Lưu và chọn người này', small: true, onTap: () {
            if (newName.text.trim().isEmpty || newPhone.text.trim().length < 9) {
              toast(context, 'Nhập tên và SĐT hợp lệ', error: true);
              return;
            }
            final t = app.addTenant(newName.text.trim(), newPhone.text.trim(), 'Cá nhân');
            setState(() {
              tenantId = t.id;
              addingTenant = false;
            });
          }),
        ] else
          for (final t in app.tenants.take(12))
            GestureDetector(
              onTap: () => setState(() => tenantId = t.id),
              child: Container(
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: tenantId == t.id ? p.orangeTint : p.card, borderRadius: BorderRadius.circular(14), border: Border.all(color: tenantId == t.id ? Pal.orange : p.line, width: tenantId == t.id ? 2 : 1)),
                child: Row(children: [
                  CircleAvatar(radius: 20, backgroundColor: p.card2, child: Text(t.name.split(' ').last.substring(0, 1), style: tx(19, w: FontWeight.w800, cond: true))),
                  const SizedBox(width: 12),
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(t.name, style: tx(16, w: FontWeight.w700)), Text('${t.kind} · ${t.phone}', style: tx(13.5, c: p.ink2))])),
                  if (tenantId == t.id) const Icon(Ic.circleCheck, color: Pal.orange),
                ]),
              ),
            ),
      ];

  List<Widget> _stepUnit(AppState app, Pal p) {
    final vac = app.units.where((u) => u.status == UStatus.vacant || u.id == unitId).toList();
    return [
      Text('${vac.length} ngăn đang trống', style: tx(15, w: FontWeight.w700, c: p.ink2)),
      const SizedBox(height: 12),
      Wrap(spacing: 10, runSpacing: 10, children: [
        for (final u in vac)
          GestureDetector(
            onTap: () => setState(() => unitId = u.id),
            child: Container(
              width: (MediaQuery.sizeOf(context).width - 50) / 2,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: unitId == u.id ? p.orangeTint : p.card, borderRadius: BorderRadius.circular(14), border: Border.all(color: unitId == u.id ? Pal.orange : p.line, width: unitId == u.id ? 2 : 1)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [Plate(u.code, color: Pal.mint), const Spacer(), if (unitId == u.id) const Icon(Ic.circleCheck, size: 20, color: Pal.orange)]),
                const SizedBox(height: 8),
                Text('${m2s(app.m2(u))} m² · cỡ ${app.size(u.sizeId).name}', style: tx(14, w: FontWeight.w600, c: p.ink2)),
                Text('${moneyShort(app.size(u.sizeId).priceMonth * u.mult)}/tháng', style: tx(16, w: FontWeight.w800)),
              ]),
            ),
          ),
      ]),
    ];
  }

  List<Widget> _stepTerms(AppState app, Pal p, int price, int dep, double disc) => [
        Text('Chu kỳ thu', style: tx(13.5, w: FontWeight.w700, c: p.ink2)),
        const SizedBox(height: 8),
        Slats<String>(items: const ['Tuần', 'Tháng', 'Quý'], value: cycle, label: (e) => e, onChanged: (v) => setState(() => cycle = v)),
        const SizedBox(height: 16),
        Row(children: [
          Text('Số kỳ thu trước', style: tx(15.5, w: FontWeight.w700)),
          const Spacer(),
          RoundBtn(Ic.minus, () => setState(() => periods = (periods - 1).clamp(1, 12))),
          SizedBox(width: 56, child: Center(child: Text('$periods', style: tx(26, w: FontWeight.w800, cond: true)))),
          RoundBtn(Ic.plus, () => setState(() => periods = (periods + 1).clamp(1, 12))),
        ]),
        const SizedBox(height: 14),
        Panel(
          child: Column(children: [
            KV('Giá mỗi kỳ', money(price)),
            KV('Tiền cọc (giữ riêng)', money(dep)),
            if (disc > 0) KV('Giảm thu trước', '-${(disc * 100).round()}%', vc: Pal.mint),
            KV('Bắt đầu', dmy(app.now), last: true),
          ]),
        ),
        const SizedBox(height: 16),
        YField('Khai báo loại hàng (do người thuê tự khai)', ctrl: goodsText, icon: Ic.box, lines: 2),
        const SizedBox(height: 10),
        _Check('Người thuê cam kết không để hàng cấm, nguy hiểm, thực phẩm tươi, động vật', goods, (v) => setState(() => goods = v)),
        _Check('Đã đọc và đồng ý nội quy, điều khoản (ghi ngày và người thực hiện)', agree, (v) => setState(() => agree = v)),
        Text('App không kiểm tra hàng thực tế. Không có chữ ký ảnh.', style: tx(12.5, c: p.ink3)),
      ];

  List<Widget> _stepPay(AppState app, Pal p, int rent, int dep, int total) => [
        Panel(
          child: Column(children: [
            KV('Người thuê', app.tname(tenantId)),
            KV('Ngăn', app.unitById(unitId!)?.code ?? '—'),
            KV('Tiền thuê $periods kỳ', money(rent)),
            KV('Tiền cọc', money(dep)),
            KV('Tổng phải thu', money(total), bold: true, last: true, vc: Pal.orange),
          ]),
        ),
        const SizedBox(height: 14),
        PayBox(amount: total, method: method, onMethod: (v) => setState(() => method = v), note: 'THUE ${app.unitById(unitId!)?.code}'),
        const SizedBox(height: 12),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: p.tint(Pal.amber), borderRadius: BorderRadius.circular(12)),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Icon(Ic.infoCircle, size: 19, color: Pal.amber),
            const SizedBox(width: 8),
            Expanded(child: Text('Hợp đồng ở trạng thái nháp cho đến khi thu đủ kỳ đầu và cọc. Không có thu sau, không ghi nợ.', style: tx(13.5, c: p.ink2, h: 1.3))),
          ]),
        ),
      ];
}

// ───────────────────────── Access log ─────────────────────────

class AccessLogPage extends StatelessWidget {
  const AccessLogPage({super.key});
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final inside = app.access.where((a) => a.outAt == null).length;
    return SubPage(
      title: 'Nhật ký ra vào',
      kicker: '$inside người đang trong kho',
      actions: [HeaderBtn(Ic.plus, () => showYSheet(context, (c) => const _AccessSheet()), filled: true)],
      body: ListView(padding: const EdgeInsets.fromLTRB(20, 16, 20, 24), children: [
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: p.tint(Pal.amber), borderRadius: BorderRadius.circular(14)),
          child: Row(children: [
            const Icon(Ic.alertTriangle, color: Pal.amber, size: 22),
            const SizedBox(width: 10),
            Expanded(child: Text('A08 đã thuê nhưng 94 ngày không ghi ra vào. Liên hệ người thuê để kiểm tra tình trạng.', style: tx(14, c: p.ink2, h: 1.3))),
          ]),
        ),
        const Sect('Hôm nay', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
        Panel(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          child: Column(children: [
            for (var i = 0; i < app.access.length; i++)
              Row1(
                leading: Plate(app.access[i].unitCode, color: app.access[i].outAt == null ? Pal.orange : Pal.steel),
                icon: Ic.user,
                title: app.access[i].who,
                sub: '${hm(app.access[i].inAt)} – ${app.access[i].outAt == null ? 'đang trong kho' : hm(app.access[i].outAt!)}',
                last: i == app.access.length - 1,
                trailing: app.access[i].outAt == null
                    ? GestureDetector(
                        onTap: () {
                          app.access[i].outAt = app.now;
                          app.touch();
                        },
                        child: const Tag('Ghi ra', Pal.orange, solid: true),
                      )
                    : (app.access[i].afterHours ? const Tag('Ngoài giờ', Pal.red) : null),
              ),
          ]),
        ),
        const SizedBox(height: 10),
        Text('Nhập tay tại quầy, không thẻ, không vân tay, không quét mã. Người lạ cần xác nhận của người thuê.', style: tx(13, c: p.ink3, h: 1.35)),
      ]),
    );
  }
}

class _AccessSheet extends StatefulWidget {
  const _AccessSheet();
  @override
  State<_AccessSheet> createState() => _AccessSheetState();
}

class _AccessSheetState extends State<_AccessSheet> {
  String? unit;
  final who = TextEditingController();
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final rented = app.units.where((u) => u.contractId != null).toList();
    return ListView(shrinkWrap: true, padding: const EdgeInsets.all(20), children: [
      Text('Ghi người vào kho', style: tx(26, w: FontWeight.w800, cond: true)),
      const SizedBox(height: 14),
      Text('Ngăn', style: tx(13.5, w: FontWeight.w700, c: p.ink2)),
      const SizedBox(height: 8),
      Wrap(spacing: 8, runSpacing: 8, children: [
        for (final u in rented)
          GestureDetector(
            onTap: () => setState(() {
              unit = u.code;
              who.text = app.tenantOf(app.contractOf(u.contractId)?.tenantId)?.name ?? '';
            }),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              decoration: BoxDecoration(color: unit == u.code ? p.orangeTint : p.card, borderRadius: BorderRadius.circular(11), border: Border.all(color: unit == u.code ? Pal.orange : p.line, width: unit == u.code ? 2 : 1)),
              child: Text(u.code, style: tx(16, w: FontWeight.w800, cond: true)),
            ),
          ),
      ]),
      const SizedBox(height: 14),
      YField('Người vào', ctrl: who, icon: Ic.user, hint: 'Người thuê hoặc người được phép'),
      const SizedBox(height: 18),
      YBtn('Ghi giờ vào', onTap: () {
        if (unit == null || who.text.trim().isEmpty) {
          toast(context, 'Chọn ngăn và nhập tên', error: true);
          return;
        }
        app.addAccess(unit!, who.text.trim());
        Navigator.pop(context);
        toast(context, 'Đã ghi $unit vào lúc ${hm(app.now)}');
      }),
    ]);
  }
}
