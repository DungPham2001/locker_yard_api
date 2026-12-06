import 'package:flutter/material.dart' hide Text;
import '../core/tr.dart';
import 'package:flutter/services.dart';

import '../core/format.dart';
import '../core/icons.dart';
import '../core/theme.dart';
import '../core/ui.dart';
import '../data/models.dart';
import '../data/state.dart';
import 'contracts.dart';

enum _ColorBy { status, days, vacantFor }

class YardTab extends StatefulWidget {
  const YardTab({super.key});
  @override
  State<YardTab> createState() => _YardTabState();
}

class _YardTabState extends State<YardTab> {
  int sub = 0;
  _ColorBy by = _ColorBy.status;
  bool selecting = false;
  final Set<String> picked = {};

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    return Column(
      children: [
        YardHeader(
          kicker: '${app.units.length} ngăn · ${m2s(app.totalM2)} m²',
          title: 'Sơ đồ kho',
          actions: [
            if (sub == 0)
              HeaderBtn(
                selecting ? Ic.x : Ic.layersIntersect,
                () => setState(() {
                  selecting = !selecting;
                  picked.clear();
                }),
                filled: selecting,
              ),
            HeaderBtn(
              Ic.plus,
              () => showYSheet(context, (c) => const _BulkCreate()),
            ),
          ],
          bottomPad: 16,
          child: Container(
            padding: const EdgeInsets.all(4),
            decoration: BoxDecoration(
              color: Colors.white.withValues(alpha: .08),
              borderRadius: BorderRadius.circular(14),
            ),
            child: Row(
              children: [
                for (final e in const [
                  'Mặt bằng',
                  'Tìm ngăn',
                  'Giữ chỗ & chờ',
                ].asMap().entries)
                  Expanded(
                    child: GestureDetector(
                      onTap: () => setState(() {
                        sub = e.key;
                        selecting = false;
                        picked.clear();
                      }),
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 200),
                        padding: const EdgeInsets.symmetric(vertical: 9),
                        decoration: BoxDecoration(
                          color: sub == e.key ? Pal.orange : Colors.transparent,
                          borderRadius: BorderRadius.circular(11),
                        ),
                        alignment: Alignment.center,
                        child: Text(
                          e.value,
                          style: tx(
                            14.5,
                            w: FontWeight.w800,
                            c: sub == e.key ? Colors.white : Colors.white60,
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
        Expanded(
          child: IndexedStack(
            index: sub,
            children: [
              _PlanView(
                by: by,
                onBy: (v) => setState(() => by = v),
                selecting: selecting,
                picked: picked,
                onToggle: (id) => setState(
                  () =>
                      picked.contains(id) ? picked.remove(id) : picked.add(id),
                ),
              ),
              const _FinderView(),
              const _HoldView(),
            ],
          ),
        ),
        if (selecting && sub == 0)
          Container(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
            decoration: BoxDecoration(
              color: p.card,
              border: Border(top: BorderSide(color: p.line)),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    picked.isEmpty
                        ? 'Chạm để chọn ngăn'
                        : 'Đã chọn ${picked.length} ngăn',
                    style: tx(15, w: FontWeight.w700),
                  ),
                ),
                YBtn(
                  'Gộp',
                  icon: Ic.layersIntersect,
                  small: true,
                  full: false,
                  ghost: true,
                  onTap: picked.length == 2 ? () => _merge(context, app) : null,
                ),
                const SizedBox(width: 8),
                YBtn(
                  'Khóa dọn',
                  icon: Ic.tool,
                  small: true,
                  full: false,
                  onTap: picked.isNotEmpty ? () => _lock(context, app) : null,
                ),
              ],
            ),
          ),
      ],
    );
  }

  void _merge(BuildContext context, AppState app) {
    final us = picked.map((id) => app.unitById(id)!).toList();
    final err = app.mergeUnits(us[0], us[1]);
    if (err != null) {
      toast(context, err, error: true);
    } else {
      toast(context, 'Đã gộp thành một ngăn lớn');
      setState(() {
        picked.clear();
        selecting = false;
      });
    }
  }

  Future<void> _lock(BuildContext context, AppState app) async {
    final ok = await confirmDialog(
      context,
      'Khóa ngăn tạm',
      'Đánh dấu ${picked.length} ngăn là bảo trì (không nhận người thuê mới). Chỉ ngăn đang trống mới được khóa.',
      ok: 'Khóa',
    );
    if (!ok) return;
    var n = 0;
    for (final id in picked) {
      final u = app.unitById(id)!;
      if (u.status == UStatus.vacant) {
        u.status = UStatus.maint;
        u.note = 'Dọn dẹp, mở lại ${dm(app.now.add(const Duration(days: 2)))}';
        n++;
      }
    }
    app.touch();
    if (!context.mounted) return;
    toast(
      context,
      n == 0
          ? 'Không có ngăn trống để khóa'
          : 'Đã khóa $n ngăn đến ${dm(app.now.add(const Duration(days: 2)))}',
      error: n == 0,
    );
    setState(() {
      picked.clear();
      selecting = false;
    });
  }
}

// ───────────────────────── Plan view ─────────────────────────

class _PlanView extends StatelessWidget {
  final _ColorBy by;
  final ValueChanged<_ColorBy> onBy;
  final bool selecting;
  final Set<String> picked;
  final ValueChanged<String> onToggle;
  const _PlanView({
    required this.by,
    required this.onBy,
    required this.selecting,
    required this.picked,
    required this.onToggle,
  });

  static const rowTitles = {
    'A': 'Dãy A · ngăn nhỏ',
    'B': 'Dãy B · ngăn vừa',
    'C': 'Dãy C · có mái che',
    'D': 'Bãi D · ngoài trời',
  };

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final zones = <String, List<Unit>>{};
    for (final u in app.units) {
      zones.putIfAbsent(u.zone, () => []).add(u);
    }
    const cell = 58.0;
    return ListView(
      padding: const EdgeInsets.only(bottom: 24),
      children: [
        const SizedBox(height: 14),
        Slats<_ColorBy>(
          items: _ColorBy.values,
          value: by,
          scroll: true,
          onChanged: onBy,
          label: (e) => switch (e) {
            _ColorBy.status => 'Theo trạng thái',
            _ColorBy.days => 'Theo ngày còn lại',
            _ColorBy.vacantFor => 'Theo thời gian trống',
          },
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
          child: by == _ColorBy.status
              ? _StatusSummary(app: app)
              : Row(
                  children: [
                    Text(
                      by == _ColorBy.days ? 'Còn nhiều' : 'Mới trống',
                      style: tx(12.5, w: FontWeight.w600, c: p.ink3),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Container(
                        height: 10,
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(5),
                          gradient: LinearGradient(
                            colors: by == _ColorBy.days
                                ? const [Pal.mint, Pal.amber, Pal.red]
                                : const [
                                    Color(0xFFD9F5E6),
                                    Pal.mint,
                                    Color(0xFF0B7A44),
                                  ],
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      by == _ColorBy.days ? 'Sắp hết' : 'Trống lâu',
                      style: tx(12.5, w: FontWeight.w600, c: p.ink3),
                    ),
                  ],
                ),
        ),
        const SizedBox(height: 14),
        // gate marker
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: Row(
            children: [
              Container(
                padding: const EdgeInsets.fromLTRB(9, 6, 13, 6),
                decoration: BoxDecoration(gradient: Pal.gOrange, borderRadius: BorderRadius.circular(20), boxShadow: [BoxShadow(color: Pal.orange.withValues(alpha: .3), blurRadius: 10, offset: const Offset(0, 4))]),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  const Icon(Ic.doorEnter, size: 17, color: Colors.white),
                  const SizedBox(width: 6),
                  Text('CỔNG VÀO', style: tx(13, w: FontWeight.w800, c: Colors.white, ls: 1.2, cond: true)),
                ]),
              ),
              const SizedBox(width: 10),
              Expanded(child: _Dashed(color: p.line)),
            ],
          ),
        ),
        for (final e in zones.entries)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
            child: Reveal(
              child: Container(
                decoration: BoxDecoration(
                  color: p.card,
                  borderRadius: BorderRadius.circular(24),
                  border: p.dark ? Border.all(color: p.line) : null,
                  boxShadow: p.dark ? null : [BoxShadow(color: const Color(0xFF3B1F9A).withValues(alpha: .08), blurRadius: 22, offset: const Offset(0, 8))],
                ),
                child: Column(children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(14, 14, 14, 10),
                    child: Row(children: [
                      Container(
                        width: 36,
                        height: 36,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(gradient: Pal.gHeader, borderRadius: BorderRadius.circular(12), boxShadow: [BoxShadow(color: const Color(0xFF5B2BD0).withValues(alpha: .35), blurRadius: 8, offset: const Offset(0, 3))]),
                        child: Text(e.key, style: tx(21, w: FontWeight.w800, c: Colors.white, cond: true)),
                      ),
                      const SizedBox(width: 11),
                      Expanded(child: Text(rowTitles[e.key] ?? 'Dãy ${e.key}', style: tx(17, w: FontWeight.w700))),
                      Builder(builder: (_) {
                        final v = e.value.where((u) => u.status == UStatus.vacant).length;
                        return Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                          decoration: BoxDecoration(color: (v > 0 ? Pal.mint : p.ink3).withValues(alpha: .13), borderRadius: BorderRadius.circular(20)),
                          child: Text('$v/${e.value.length} trống', style: tx(12.5, w: FontWeight.w700, c: v > 0 ? Pal.mint : p.ink3)),
                        );
                      }),
                    ]),
                  ),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    padding: const EdgeInsets.fromLTRB(10, 0, 10, 12),
                    child: Row(children: [
                      for (final u in e.value)
                        _UnitCell(
                          u: u,
                          w: cell * u.span,
                          by: by,
                          selected: picked.contains(u.id),
                          selecting: selecting,
                          onTap: () => selecting ? onToggle(u.id) : showUnitSheet(context, u),
                        ),
                    ]),
                  ),
                ]),
              ),
            ),
          ),
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 22, 20, 0),
          child: Text(
            selecting
                ? 'Chọn 2 ngăn trống liền kề để gộp, hoặc nhiều ngăn trống để khóa dọn dẹp.'
                : 'Vuốt ngang để xem hết dãy · chạm một ngăn để xem chi tiết. Bấm biểu tượng lớp ở góc để gộp hoặc khóa nhiều ngăn.',
            style: tx(13, c: p.ink3, h: 1.35),
          ),
        ),
      ],
    );
  }
}

class _Dashed extends StatelessWidget {
  final Color color;
  const _Dashed({required this.color});
  @override
  Widget build(BuildContext context) => SizedBox(
    height: 2,
    child: CustomPaint(
      painter: _DashPainter(color),
      size: const Size(double.infinity, 2),
    ),
  );
}

class _DashPainter extends CustomPainter {
  final Color c;
  _DashPainter(this.c);
  @override
  void paint(Canvas canvas, Size s) {
    final p = Paint()
      ..color = c
      ..strokeWidth = 2;
    for (double x = 0; x < s.width; x += 10) {
      canvas.drawLine(Offset(x, 1), Offset(x + 5, 1), p);
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter o) => false;
}

class _HatchPainter extends CustomPainter {
  final Color c;
  _HatchPainter(this.c);
  @override
  void paint(Canvas canvas, Size s) {
    final p = Paint()
      ..color = c
      ..strokeWidth = 3;
    for (double x = -s.height; x < s.width; x += 11) {
      canvas.drawLine(Offset(x, s.height), Offset(x + s.height, 0), p);
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter o) => false;
}

class _UnitCell extends StatelessWidget {
  final Unit u;
  final double w;
  final _ColorBy by;
  final bool selected, selecting;
  final VoidCallback onTap;
  const _UnitCell({
    required this.u,
    required this.w,
    required this.by,
    required this.selected,
    required this.selecting,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final c = app.contractOf(u.contractId);
    Color bg;
    Color fg = Colors.white;
    String line2;
    Border? border;
    switch (by) {
      case _ColorBy.status:
        bg = u.status == UStatus.vacant ? Color.alphaBlend(Pal.mint.withValues(alpha: .12), p.card) : u.status.color;
        if (u.status == UStatus.vacant) {
          fg = Pal.mint;
          border = Border.all(color: Pal.mint, width: 1.6);
        }
        line2 = u.status == UStatus.vacant
            ? 'Trống'
            : (c != null
                  ? _short(app.tenantOf(c.tenantId)?.name ?? '')
                  : u.status.label);
      case _ColorBy.days:
        if (c != null && c.status != CStatus.ended) {
          final d = c.daysLeft(app.now);
          final t = clamp01(1 - d / 60);
          bg = Color.lerp(
            Color.lerp(Pal.mint, Pal.amber, clamp01(t * 2))!,
            Pal.red,
            clamp01((t - .5) * 2),
          )!;
          line2 = d < 0 ? 'Quá ${-d}n' : 'còn ${d}n';
        } else {
          bg = p.card;
          fg = p.ink3;
          border = Border.all(color: p.line);
          line2 = '—';
        }
      case _ColorBy.vacantFor:
        if (u.status == UStatus.vacant) {
          final d = (u.code.codeUnitAt(u.code.length - 1) * 3 + u.col * 5) % 40;
          bg = Color.lerp(
            const Color(0xFFBDEBD3),
            const Color(0xFF0B7A44),
            clamp01(d / 30),
          )!;
          fg = d < 10 ? const Color(0xFF0B5A33) : Colors.white;
          line2 = '$d ngày';
        } else {
          bg = p.card;
          fg = p.ink3;
          border = Border.all(color: p.line);
          line2 = '—';
        }
    }
    final hatch =
        by == _ColorBy.status &&
        (u.status == UStatus.held || u.status == UStatus.maint);
    return GestureDetector(
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 250),
        width: w,
        height: 74,
        padding: const EdgeInsets.all(2),
        child: Stack(
          children: [
            Positioned.fill(
              child: Container(
                decoration: BoxDecoration(
                  color: border != null ? bg : null,
                  gradient: border != null
                      ? null
                      : LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color.lerp(bg, Colors.white, .24)!, bg]),
                  borderRadius: BorderRadius.circular(13),
                  border: selected ? Border.all(color: Pal.orangeHot, width: 3) : border,
                  boxShadow: border == null ? [BoxShadow(color: bg.withValues(alpha: .35), blurRadius: 8, offset: const Offset(0, 3))] : null,
                ),
                clipBehavior: Clip.antiAlias,
                child: Stack(
                  children: [
                    if (hatch)
                      Positioned.fill(
                        child: CustomPaint(
                          painter: _HatchPainter(
                            Colors.white.withValues(alpha: .22),
                          ),
                        ),
                      ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(6, 5, 4, 4),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            u.code,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: tx(
                              w > 90 ? 20 : 17,
                              w: FontWeight.w800,
                              c: fg,
                              ls: .3,
                              cond: true,
                            ),
                          ),
                          Text(
                            line2,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: tx(
                              11.5,
                              w: FontWeight.w700,
                              c: fg.withValues(alpha: .9),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
            if (selected)
              Positioned(
                right: 3,
                top: 3,
                child: Container(
                  width: 20,
                  height: 20,
                  decoration: const BoxDecoration(
                    gradient: Pal.gOrange,
                    shape: BoxShape.circle,
                  ),
                  child: const Icon(Ic.check, size: 14, color: Colors.white),
                ),
              ),
          ],
        ),
      ),
    );
  }

  String _short(String n) {
    final parts = n.split(' ');
    return parts.length > 1 ? parts.last : n;
  }
}

// ───────────────────────── Unit sheet ─────────────────────────

void showUnitSheet(BuildContext context, Unit u) =>
    showYSheet(context, (c) => UnitSheet(unitId: u.id), full: true);

class UnitSheet extends StatelessWidget {
  final String unitId;
  const UnitSheet({super.key, required this.unitId});

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final u = app.unitById(unitId);
    if (u == null) return const SizedBox(height: 120);
    final sz = app.size(u.sizeId);
    final c = app.contractOf(u.contractId);
    final t = c == null ? null : app.tenantOf(c.tenantId);
    final area = app.m2(u);
    final vol = sz.m3 * u.mult;
    return ListView(
      shrinkWrap: true,
      padding: EdgeInsets.fromLTRB(
        20,
        16,
        20,
        20 + MediaQuery.paddingOf(context).bottom,
      ),
      children: [
        Row(
          children: [
            Plate(u.code, color: u.status.color, size: 1.5),
            const SizedBox(width: 12),
            Tag(u.status.label, u.status.color),
            const Spacer(),
            Text(
              'Cỡ ${sz.name}',
              style: tx(14.5, w: FontWeight.w700, c: p.ink3),
            ),
          ],
        ),
        const SizedBox(height: 16),
        Row(
          children: [
            Expanded(
              child: _Spec(
                'Kích thước',
                '${sz.wCm * u.mult ~/ u.mult}×${sz.lCm}${u.mult > 1 ? ' ×${u.mult}' : ''}',
                'cm',
              ),
            ),
            Expanded(child: _Spec('Diện tích', m2s(area), 'm²')),
            Expanded(
              child: _Spec('Thể tích', sz.hCm == 0 ? '—' : m2s(vol), 'm³'),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            Tag(u.kind, Pal.steel, icon: Ic.building),
            for (final tg in u.tags) Tag(tg, Pal.sky),
            Tag(
              '${money(sz.priceMonth * u.mult)}/tháng',
              Pal.orange,
              icon: Ic.tag,
            ),
          ],
        ),
        if (u.note.isNotEmpty) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: p.card2,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: p.line),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(Ic.notes, size: 18, color: p.ink3),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(u.note, style: tx(14.5, c: p.ink2, h: 1.3)),
                ),
              ],
            ),
          ),
        ],
        if (c != null && t != null) ...[
          const Sect(
            'Hợp đồng hiện tại',
            pad: EdgeInsets.fromLTRB(0, 22, 0, 10),
          ),
          Panel(
            onTap: () {
              Navigator.pop(context);
              Navigator.push(context, slide(ContractDetail(c.id)));
            },
            child: Column(
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        app.tname(t.id),
                        style: tx(18, w: FontWeight.w800),
                      ),
                    ),
                    Tag(c.status.label, c.status.color),
                  ],
                ),
                const SizedBox(height: 4),
                Row(
                  children: [
                    Text(
                      '${c.id} · ${c.cycle} · ${money(c.price)}',
                      style: tx(14, c: p.ink2),
                    ),
                    const Spacer(),
                    Text(
                      c.daysLeft(app.now) < 0
                          ? 'Quá ${-c.daysLeft(app.now)} ngày'
                          : 'còn ${c.daysLeft(app.now)} ngày',
                      style: tx(
                        15,
                        w: FontWeight.w800,
                        c: c.daysLeft(app.now) <= 7 ? Pal.red : Pal.mint,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                _TermBar(c: c, now: app.now),
              ],
            ),
          ),
        ],
        const SizedBox(height: 18),
        ..._actions(context, app, u, c),
      ],
    );
  }

  List<Widget> _actions(
    BuildContext context,
    AppState app,
    Unit u,
    Contract? c,
  ) {
    final w = <Widget>[];
    void close() => Navigator.pop(context);
    switch (u.status) {
      case UStatus.vacant:
        w.add(
          YBtn(
            'Tạo hợp đồng thuê',
            icon: Ic.fileText,
            onTap: () {
              close();
              Navigator.push(context, slide(NewContractPage(unitId: u.id)));
            },
          ),
        );
        w.add(const SizedBox(height: 10));
        w.add(
          Row(
            children: [
              Expanded(
                child: YBtn(
                  'Giữ chỗ',
                  icon: Ic.lock,
                  ghost: true,
                  small: true,
                  onTap: () {
                    close();
                    showYSheet(context, (c2) => HoldSheet(unit: u));
                  },
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: YBtn(
                  'Báo giá',
                  icon: Ic.receipt,
                  ghost: true,
                  small: true,
                  onTap: () {
                    close();
                    showYSheet(context, (c2) => QuoteSheet(unit: u));
                  },
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: YBtn(
                  'Bảo trì',
                  icon: Ic.tool,
                  ghost: true,
                  small: true,
                  onTap: () {
                    app.setUnitStatus(u, UStatus.maint);
                    close();
                    toast(context, '${u.code} chuyển sang bảo trì');
                  },
                ),
              ),
            ],
          ),
        );
        if (u.mult > 1) {
          w.add(const SizedBox(height: 10));
          w.add(
            YBtn(
              'Tách ngăn',
              icon: Ic.layersIntersect,
              ghost: true,
              small: true,
              onTap: () {
                final e = app.splitUnit(u);
                close();
                toast(
                  context,
                  e ?? 'Đã tách thành ${u.mult} ngăn nhỏ',
                  error: e != null,
                );
              },
            ),
          );
        }
      case UStatus.rented:
      case UStatus.grace:
      case UStatus.locked:
        if (c != null) {
          w.add(
            YBtn(
              u.status == UStatus.rented ? 'Mở hợp đồng' : 'Xử lý hết kỳ',
              icon: Ic.fileText,
              onTap: () {
                close();
                Navigator.push(context, slide(ContractDetail(c.id)));
              },
            ),
          );
          w.add(const SizedBox(height: 10));
          w.add(
            Row(
              children: [
                Expanded(
                  child: YBtn(
                    'Gọi',
                    icon: Ic.phone,
                    ghost: true,
                    small: true,
                    onTap: () {
                      Clipboard.setData(
                        ClipboardData(
                          text: app.tenantOf(c.tenantId)?.phone ?? '',
                        ),
                      );
                      toast(context, 'Đã sao chép SĐT để gọi');
                    },
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: YBtn(
                    'Ghi ra vào',
                    icon: Ic.doorEnter,
                    ghost: true,
                    small: true,
                    onTap: () {
                      app.addAccess(
                        u.code,
                        app.tenantOf(c.tenantId)?.name ?? '',
                      );
                      close();
                      toast(context, 'Đã ghi người thuê vào ${u.code}');
                    },
                  ),
                ),
              ],
            ),
          );
        }
        if (u.status == UStatus.locked) {
          w.add(const SizedBox(height: 10));
          w.add(
            YBtn(
              'Mở lại thành trống',
              ghost: true,
              small: true,
              onTap: () {
                app.setUnitStatus(u, UStatus.vacant);
                close();
              },
            ),
          );
        }
      case UStatus.held:
        w.add(
          YBtn(
            'Tạo hợp đồng cho người giữ chỗ',
            icon: Ic.fileText,
            onTap: () {
              close();
              Navigator.push(context, slide(NewContractPage(unitId: u.id)));
            },
          ),
        );
        w.add(const SizedBox(height: 10));
        w.add(
          YBtn(
            'Nhả giữ chỗ',
            ghost: true,
            small: true,
            onTap: () {
              app.releaseHold(u);
              close();
              toast(context, '${u.code} đã nhả giữ chỗ');
            },
          ),
        );
      case UStatus.maint:
      case UStatus.retired:
        w.add(
          YBtn(
            'Mở lại cho thuê',
            icon: Ic.lockOpen,
            onTap: () {
              u.note = '';
              app.setUnitStatus(u, UStatus.vacant);
              close();
              toast(context, '${u.code} đã trống, sẵn sàng cho thuê');
            },
          ),
        );
    }
    return w;
  }
}

class _Spec extends StatelessWidget {
  final String l, v, unit;
  const _Spec(this.l, this.v, this.unit);
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(
        l.toUpperCase(),
        style: tx(
          11.5,
          w: FontWeight.w800,
          c: context.p.ink3,
          ls: 1,
          cond: true,
        ),
      ),
      BigNum(v, unit: unit, size: 28),
    ],
  );
}

class _TermBar extends StatelessWidget {
  final Contract c;
  final DateTime now;
  const _TermBar({required this.c, required this.now});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    final total = c.end.difference(c.start).inDays.clamp(1, 9999);
    final used = now.difference(c.start).inDays.clamp(0, total);
    final left = c.daysLeft(now);
    final col = left < 0
        ? Pal.red
        : left <= 7
        ? Pal.amber
        : Pal.mint;
    return Column(
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(5),
          child: LinearProgressIndicator(
            value: used / total,
            minHeight: 9,
            backgroundColor: p.line,
            valueColor: AlwaysStoppedAnimation(col),
          ),
        ),
        const SizedBox(height: 6),
        Row(
          children: [
            Text(dm(c.start), style: tx(12.5, c: p.ink3)),
            const Spacer(),
            Text(
              'hết kỳ ${dm(c.end)}',
              style: tx(12.5, w: FontWeight.w700, c: p.ink2),
            ),
          ],
        ),
      ],
    );
  }
}

// ───────────────────────── Hold / Quote sheets ─────────────────────────

class HoldSheet extends StatefulWidget {
  final Unit unit;
  const HoldSheet({super.key, required this.unit});
  @override
  State<HoldSheet> createState() => _HoldSheetState();
}

class _HoldSheetState extends State<HoldSheet> {
  final name = TextEditingController();
  final fee = TextEditingController(text: '0');
  int days = 3;
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    return ListView(
      shrinkWrap: true,
      padding: const EdgeInsets.all(20),
      children: [
        Text(
          'Giữ chỗ ${widget.unit.code}',
          style: tx(26, w: FontWeight.w800, cond: true),
        ),
        const SizedBox(height: 4),
        Text(
          'Hết hạn giữ, ngăn tự nhả. Tiền giữ chỗ xử lý theo chính sách đã lưu.',
          style: tx(14.5, c: context.p.ink2),
        ),
        const SizedBox(height: 16),
        YField('Người quan tâm', ctrl: name, icon: Ic.user, hint: 'Tên khách'),
        const SizedBox(height: 12),
        YField(
          'Tiền giữ chỗ (nếu có)',
          ctrl: fee,
          icon: Ic.coins,
          type: TextInputType.number,
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            Text('Giữ trong', style: tx(15.5, w: FontWeight.w700)),
            const Spacer(),
            RoundBtn(
              Ic.minus,
              () =>
                  setState(() => days = (days - 1).clamp(1, app.holdDays + 4)),
            ),
            SizedBox(
              width: 70,
              child: Center(
                child: Text(
                  '$days ngày',
                  style: tx(20, w: FontWeight.w800, cond: true),
                ),
              ),
            ),
            RoundBtn(
              Ic.plus,
              () =>
                  setState(() => days = (days + 1).clamp(1, app.holdDays + 4)),
            ),
          ],
        ),
        const SizedBox(height: 20),
        YBtn(
          'Xác nhận giữ chỗ',
          onTap: () {
            if (name.text.trim().isEmpty) {
              toast(context, 'Nhập tên người quan tâm', error: true);
              return;
            }
            widget.unit.status = UStatus.held;
            widget.unit.note =
                'Giữ cho ${name.text.trim()} đến ${dm(app.now.add(Duration(days: days)))}';
            app.touch();
            Navigator.pop(context);
            toast(context, '${widget.unit.code} được giữ $days ngày');
          },
        ),
      ],
    );
  }
}

class QuoteSheet extends StatefulWidget {
  final Unit unit;
  const QuoteSheet({super.key, required this.unit});
  @override
  State<QuoteSheet> createState() => _QuoteSheetState();
}

class _QuoteSheetState extends State<QuoteSheet> {
  int months = 3;
  int promo = 0; // % off
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final sz = app.size(widget.unit.sizeId);
    final base = sz.priceMonth * widget.unit.mult * months;
    final long = months >= 6
        ? .08
        : months >= 3
        ? .04
        : 0.0;
    final disc = (base * (long + promo / 100)).round();
    final total = base - disc + sz.priceMonth * widget.unit.mult;
    final text =
        'Báo giá ngăn ${widget.unit.code} (${m2s(app.m2(widget.unit))} m²)\n• Thuê $months tháng: ${money(base)}\n• Ưu đãi: -${money(disc)}\n• Cọc: ${money(sz.priceMonth * widget.unit.mult)}\n= Tổng thu lần đầu: ${money(total)}\n(Báo giá tham khảo, không phải hợp đồng)';
    return ListView(
      shrinkWrap: true,
      padding: const EdgeInsets.all(20),
      children: [
        Text(
          'Báo giá nhanh · ${widget.unit.code}',
          style: tx(26, w: FontWeight.w800, cond: true),
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            Text('Thời gian thuê', style: tx(15.5, w: FontWeight.w700)),
            const Spacer(),
            RoundBtn(
              Ic.minus,
              () => setState(() => months = (months - 1).clamp(1, 24)),
            ),
            SizedBox(
              width: 78,
              child: Center(
                child: Text(
                  '$months tháng',
                  style: tx(20, w: FontWeight.w800, cond: true),
                ),
              ),
            ),
            RoundBtn(
              Ic.plus,
              () => setState(() => months = (months + 1).clamp(1, 24)),
            ),
          ],
        ),
        const SizedBox(height: 14),
        Text('Ưu đãi thêm', style: tx(15.5, w: FontWeight.w700)),
        const SizedBox(height: 8),
        Slats<int>(
          items: const [0, 5, 10, 15],
          value: promo,
          label: (e) => e == 0 ? 'Không' : '$e%',
          onChanged: (v) => setState(() => promo = v),
        ),
        const SizedBox(height: 16),
        Panel(
          child: Column(
            children: [
              KV('Tiền thuê', money(base)),
              KV('Ưu đãi', '-${money(disc)}', vc: Pal.mint),
              KV(
                'Cọc (hoàn khi trả ngăn)',
                money(sz.priceMonth * widget.unit.mult),
              ),
              KV(
                'Tổng thu lần đầu',
                money(total),
                bold: true,
                last: true,
                vc: Pal.orange,
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        YBtn(
          'Sao chép để gửi Zalo',
          icon: Ic.copy,
          onTap: () {
            Clipboard.setData(ClipboardData(text: text));
            Navigator.pop(context);
            toast(context, 'Đã sao chép báo giá');
          },
        ),
        const SizedBox(height: 8),
        Text(
          'Báo giá chỉ để tham khảo, không phải hợp đồng.',
          textAlign: TextAlign.center,
          style: tx(13, c: p.ink3),
        ),
      ],
    );
  }
}

// ───────────────────────── Bulk create ─────────────────────────

class _BulkCreate extends StatefulWidget {
  const _BulkCreate();
  @override
  State<_BulkCreate> createState() => _BulkCreateState();
}

class _BulkCreateState extends State<_BulkCreate> {
  final prefix = TextEditingController(text: 'E');
  int count = 10;
  String size = 'S';
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final pre = prefix.text.trim().isEmpty
        ? 'E'
        : prefix.text.trim().toUpperCase();
    return ListView(
      shrinkWrap: true,
      padding: const EdgeInsets.all(20),
      children: [
        Text(
          'Tạo ngăn hàng loạt',
          style: tx(26, w: FontWeight.w800, cond: true),
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(
              child: YField(
                'Mã dãy',
                ctrl: prefix,
                onChanged: (_) => setState(() {}),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.only(left: 2, bottom: 6),
                    child: Text(
                      'Số ngăn',
                      style: tx(13.5, w: FontWeight.w700, c: p.ink2),
                    ),
                  ),
                  Row(
                    children: [
                      RoundBtn(
                        Ic.minus,
                        () => setState(() => count = (count - 1).clamp(1, 40)),
                        size: 46,
                      ),
                      Expanded(
                        child: Center(
                          child: Text(
                            '$count',
                            style: tx(26, w: FontWeight.w800, cond: true),
                          ),
                        ),
                      ),
                      RoundBtn(
                        Ic.plus,
                        () => setState(() => count = (count + 1).clamp(1, 40)),
                        size: 46,
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),
        Text(
          'Cỡ ngăn',
          style: tx(13.5, w: FontWeight.w700, c: p.ink2),
        ),
        const SizedBox(height: 8),
        Slats<String>(
          items: app.sizes.map((e) => e.id).toList(),
          value: size,
          label: (e) => '${app.size(e).name} ${m2s(app.size(e).m2)}m²',
          onChanged: (v) => setState(() => size = v),
        ),
        const SizedBox(height: 16),
        Panel(
          color: p.card2,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'XEM TRƯỚC',
                style: tx(
                  12.5,
                  w: FontWeight.w800,
                  c: p.ink3,
                  ls: 1.1,
                  cond: true,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                '$pre${'1'.padLeft(2, '0')} – $pre${count.toString().padLeft(2, '0')}',
                style: tx(24, w: FontWeight.w800, cond: true),
              ),
              Text(
                '${m2s(app.size(size).m2 * count)} m² · ${money(app.size(size).priceMonth)}/ngăn/tháng',
                style: tx(14, c: p.ink2),
              ),
            ],
          ),
        ),
        const SizedBox(height: 18),
        YBtn(
          'Tạo $count ngăn',
          icon: Ic.plus,
          onTap: () {
            final sz = app.size(size);
            final span = sz.id == 'S'
                ? 1
                : sz.id == 'M'
                ? 2
                : sz.id == 'L'
                ? 3
                : 4;
            for (var i = 0; i < count; i++) {
              app.units.add(
                Unit(
                  id: app.nid('U'),
                  code: '$pre${(i + 1).toString().padLeft(2, '0')}',
                  zone: pre.substring(0, 1),
                  sizeId: size,
                  col: i * span,
                  span: span,
                ),
              );
            }
            app.touch();
            Navigator.pop(context);
            toast(context, 'Đã tạo $count ngăn dãy $pre');
          },
        ),
      ],
    );
  }
}

// ───────────────────────── Finder ─────────────────────────

class _FinderView extends StatefulWidget {
  const _FinderView();
  @override
  State<_FinderView> createState() => _FinderViewState();
}

class _FinderViewState extends State<_FinderView> {
  int boxes = 20;
  int bulky = 1;
  bool power = false;
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final need = app.needM3(boxes, bulky);
    final sorted = [...app.sizes.where((s) => s.id != 'P')]
      ..sort((a, b) => a.m3.compareTo(b.m3));
    final fit = sorted.firstWhere(
      (s) => s.m3 * .8 >= need,
      orElse: () => sorted.last,
    );
    final list = app.suggest(boxes: boxes, bulky: bulky, power: power);
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Text(
          'Khách có bao nhiêu đồ?',
          style: tx(24, w: FontWeight.w800, cond: true),
        ),
        const SizedBox(height: 4),
        Text(
          'Nhập số thùng và đồ cồng kềnh, app đề xuất cỡ nhỏ nhất đủ chứa.',
          style: tx(14.5, c: p.ink2),
        ),
        const SizedBox(height: 16),
        Panel(
          child: Column(
            children: [
              _Stepper(
                icon: Ic.box,
                label: 'Thùng carton',
                value: boxes,
                onChanged: (v) => setState(() => boxes = v.clamp(0, 300)),
                step: 5,
              ),
              Divider(color: p.line, height: 22),
              _Stepper(
                icon: Ic.armchair2,
                label: 'Đồ cồng kềnh',
                value: bulky,
                onChanged: (v) => setState(() => bulky = v.clamp(0, 30)),
              ),
              Divider(color: p.line, height: 22),
              Row(
                children: [
                  const Icon(Ic.bolt, size: 22, color: Pal.amber),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      'Cần ổ điện',
                      style: tx(16, w: FontWeight.w700),
                    ),
                  ),
                  Switch(
                    value: power,
                    activeThumbColor: Colors.white,
                    activeTrackColor: Pal.orange,
                    onChanged: (v) => setState(() => power = v),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            gradient: const LinearGradient(
              colors: [Color(0xFF4A28B5), Color(0xFF1F1355)],
            ),
            borderRadius: BorderRadius.circular(18),
          ),
          child: Row(
            children: [
              Container(
                width: 62,
                height: 62,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  gradient: Pal.gOrange,
                  borderRadius: BorderRadius.circular(18),
                ),
                child: Text(
                  fit.id,
                  style: tx(
                    38,
                    w: FontWeight.w800,
                    c: Colors.white,
                    cond: true,
                  ),
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Đề xuất: ngăn ${fit.name}',
                      style: tx(
                        20,
                        w: FontWeight.w800,
                        c: Colors.white,
                        cond: true,
                      ),
                    ),
                    Text(
                      '${m2s(fit.m2)} m² · ${m2s(fit.m3)} m³ · cần ~${m2s(need)} m³',
                      style: tx(13.5, c: Colors.white60),
                    ),
                    Text(
                      '${money(fit.priceMonth)} / tháng',
                      style: tx(15, w: FontWeight.w800, c: Pal.lime),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        Sect(
          'Ngăn trống phù hợp · ${list.length}',
          pad: const EdgeInsets.fromLTRB(0, 22, 0, 10),
        ),
        if (list.isEmpty)
          const Empty(
            Ic.boxMultiple,
            'Chưa có ngăn phù hợp',
            'Thử bỏ điều kiện ổ điện hoặc thêm khách vào danh sách chờ.',
          ),
        Wrap(
          spacing: 10,
          runSpacing: 10,
          children: [
            for (final u in list)
              GestureDetector(
                onTap: () => showUnitSheet(context, u),
                child: Container(
                  padding: const EdgeInsets.fromLTRB(12, 10, 14, 10),
                  decoration: BoxDecoration(
                    color: p.card,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: Pal.mint, width: 1.8),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Plate(u.code, color: Pal.mint),
                      const SizedBox(width: 8),
                      Text(
                        u.tags.isEmpty ? u.kind : u.tags.first,
                        style: tx(13.5, w: FontWeight.w600, c: p.ink2),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }
}

class _Stepper extends StatelessWidget {
  final IconData icon;
  final String label;
  final int value, step;
  final ValueChanged<int> onChanged;
  const _Stepper({
    required this.icon,
    required this.label,
    required this.value,
    required this.onChanged,
    this.step = 1,
  });
  @override
  Widget build(BuildContext context) => Row(
    children: [
      Icon(icon, size: 22, color: Pal.orange),
      const SizedBox(width: 10),
      Expanded(
        child: Text(label, style: tx(16, w: FontWeight.w700)),
      ),
      RoundBtn(Ic.minus, () => onChanged(value - step), size: 38),
      SizedBox(
        width: 52,
        child: Center(
          child: Text('$value', style: tx(24, w: FontWeight.w800, cond: true)),
        ),
      ),
      RoundBtn(Ic.plus, () => onChanged(value + step), size: 38),
    ],
  );
}

// ───────────────────────── Hold & waitlist ─────────────────────────

class _HoldView extends StatelessWidget {
  const _HoldView();
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final held = app.units.where((u) => u.status == UStatus.held).toList();
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
      children: [
        Sect(
          'Lịch xem kho hôm nay',
          pad: const EdgeInsets.fromLTRB(0, 16, 0, 10),
          action: 'Đặt lịch',
          onAction: () =>
              toast(context, 'Đã thêm lịch xem kho 16:00 · nhân viên Tuấn'),
        ),
        Panel(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          child: Column(
            children: [
              _TourRow(
                '14:30',
                'Anh Quốc Bảo',
                'Ngăn cỡ Vừa · dẫn: Tuấn',
                Pal.sky,
                false,
              ),
              _TourRow(
                '16:00',
                'Cô Trúc Linh',
                'Ngăn cỡ Nhỏ · dẫn: Hiền',
                Pal.violet,
                true,
              ),
            ],
          ),
        ),
        Sect(
          'Giữ chỗ · ${held.length}',
          pad: const EdgeInsets.fromLTRB(0, 24, 0, 10),
        ),
        if (held.isEmpty)
          Panel(
            child: Text(
              'Chưa có ngăn nào đang giữ chỗ.',
              style: tx(15, c: p.ink3),
            ),
          )
        else
          Panel(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            child: Column(
              children: [
                for (var i = 0; i < held.length; i++)
                  Row1(
                    leading: Plate(held[i].code, color: Pal.amber),
                    icon: Ic.lock,
                    title: held[i].note.isEmpty ? 'Giữ chỗ' : held[i].note,
                    sub: 'Hết hạn tự nhả ngăn',
                    last: i == held.length - 1,
                    onTap: () => showUnitSheet(context, held[i]),
                  ),
              ],
            ),
          ),
        Sect(
          'Người quan tâm · ${app.leads.length}',
          pad: const EdgeInsets.fromLTRB(0, 24, 0, 10),
          action: 'Thêm',
          onAction: () => showYSheet(context, (c) => const _LeadSheet()),
        ),
        Panel(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          child: Column(
            children: [
              for (var i = 0; i < app.leads.length; i++)
                Row1(
                  icon: Ic.userCircle,
                  color: Pal.sky,
                  title: app.leads[i].name,
                  sub: '${app.leads[i].need} · ${app.leads[i].source}',
                  last: i == app.leads.length - 1,
                  trailing: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Text('Gọi lại', style: tx(11.5, c: p.ink3)),
                      Text(
                        app.leads[i].callback,
                        style: tx(14, w: FontWeight.w800, c: Pal.orange),
                      ),
                    ],
                  ),
                  onTap: () =>
                      showYSheet(context, (c) => _LeadActions(app.leads[i])),
                ),
            ],
          ),
        ),
        Sect(
          'Danh sách chờ theo cỡ',
          pad: const EdgeInsets.fromLTRB(0, 24, 0, 10),
        ),
        Panel(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          child: Column(
            children: [
              for (var i = 0; i < app.waitlist.length; i++)
                Row1(
                  leading: Container(
                    width: 42,
                    height: 42,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: p.tint(Pal.violet),
                      borderRadius: BorderRadius.circular(13),
                    ),
                    child: Text(
                      '${i + 1}',
                      style: tx(
                        22,
                        w: FontWeight.w800,
                        c: Pal.violet,
                        cond: true,
                      ),
                    ),
                  ),
                  icon: Ic.users,
                  title: app.waitlist[i].split(' · ').first,
                  sub: app.waitlist[i].split(' · ').last,
                  last: i == app.waitlist.length - 1,
                  trailing: Tag(
                    i == 0 ? 'Gọi ngay' : 'Đang chờ',
                    i == 0 ? Pal.mint : Pal.steel,
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 8),
        Text(
          'Khi có ngăn trống, app gợi ý người đầu danh sách để nhân viên gọi, không tự xếp vào.',
          style: tx(13, c: p.ink3, h: 1.35),
        ),
      ],
    );
  }
}

class _TourRow extends StatelessWidget {
  final String time, who, sub;
  final Color color;
  final bool last;
  const _TourRow(this.time, this.who, this.sub, this.color, this.last);
  @override
  Widget build(BuildContext context) => Row1(
    leading: Container(
      width: 56,
      height: 42,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Text(
        time,
        style: tx(18, w: FontWeight.w800, c: Colors.white, cond: true),
      ),
    ),
    icon: Ic.calendar,
    title: who,
    sub: sub,
    last: last,
  );
}

class _LeadSheet extends StatefulWidget {
  const _LeadSheet();
  @override
  State<_LeadSheet> createState() => _LeadSheetState();
}

class _LeadSheetState extends State<_LeadSheet> {
  final name = TextEditingController();
  final phone = TextEditingController();
  final need = TextEditingController();
  String source = 'Truyền miệng';
  @override
  Widget build(BuildContext context) {
    return ListView(
      shrinkWrap: true,
      padding: const EdgeInsets.all(20),
      children: [
        Text(
          'Người quan tâm mới',
          style: tx(26, w: FontWeight.w800, cond: true),
        ),
        const SizedBox(height: 14),
        YField('Tên', ctrl: name, icon: Ic.user),
        const SizedBox(height: 12),
        YField(
          'Số điện thoại',
          ctrl: phone,
          icon: Ic.phone,
          type: TextInputType.phone,
        ),
        const SizedBox(height: 12),
        YField(
          'Nhu cầu',
          ctrl: need,
          icon: Ic.box,
          hint: 'Cỡ, thời gian thuê, ngân sách',
        ),
        const SizedBox(height: 12),
        Text(
          'Nguồn biết đến',
          style: tx(13.5, w: FontWeight.w700, c: context.p.ink2),
        ),
        const SizedBox(height: 8),
        Slats<String>(
          items: const ['Truyền miệng', 'Mạng xã hội', 'Bảng hiệu'],
          value: source,
          label: (e) => e,
          onChanged: (v) => setState(() => source = v),
          scroll: true,
        ),
        const SizedBox(height: 18),
        YBtn(
          'Lưu',
          onTap: () {
            if (name.text.trim().isEmpty) {
              toast(context, 'Nhập tên người quan tâm', error: true);
              return;
            }
            context.app.addLead(
              name.text.trim(),
              phone.text.trim(),
              need.text.trim(),
              source,
            );
            Navigator.pop(context);
            toast(context, 'Đã thêm người quan tâm');
          },
        ),
      ],
    );
  }
}

class _LeadActions extends StatelessWidget {
  final Lead l;
  const _LeadActions(this.l);
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    return ListView(
      shrinkWrap: true,
      padding: const EdgeInsets.all(20),
      children: [
        Text(l.name, style: tx(26, w: FontWeight.w800, cond: true)),
        Text('${l.phone} · ${l.need}', style: tx(14.5, c: context.p.ink2)),
        const SizedBox(height: 18),
        YBtn(
          'Chuyển thành người thuê và ký hợp đồng',
          icon: Ic.userCheck,
          onTap: () {
            final t = app.addTenant(l.name, l.phone, 'Cá nhân');
            app.leads.remove(l);
            app.touch();
            Navigator.pop(context);
            Navigator.push(context, slide(NewContractPage(tenantId: t.id)));
          },
        ),
        const SizedBox(height: 10),
        YBtn(
          'Thêm vào danh sách chờ',
          ghost: true,
          onTap: () {
            app.waitlist.add('${l.name} · ${l.need.split(' · ').first}');
            app.touch();
            Navigator.pop(context);
            toast(context, 'Đã thêm vào danh sách chờ');
          },
        ),
        const SizedBox(height: 10),
        YBtn(
          'Xóa',
          ghost: true,
          color: Pal.red,
          onTap: () {
            app.leads.remove(l);
            app.touch();
            Navigator.pop(context);
          },
        ),
      ],
    );
  }
}


/// Occupancy hero: stacked status bar with counts, replaces the plain legend.
class _StatusSummary extends StatelessWidget {
  final AppState app;
  const _StatusSummary({required this.app});
  @override
  Widget build(BuildContext context) {
    final total = app.units.length;
    final shown = [for (final s in UStatus.values) if (app.count(s) > 0) s];
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
      decoration: BoxDecoration(
        gradient: Pal.gCard,
        borderRadius: BorderRadius.circular(22),
        boxShadow: [BoxShadow(color: const Color(0xFF3B1F9A).withValues(alpha: .25), blurRadius: 20, offset: const Offset(0, 8))],
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Text('${(app.occupancy * 100).round()}%', style: tx(38, w: FontWeight.w800, c: Colors.white, cond: true, h: 1)),
          const SizedBox(width: 8),
          Padding(padding: const EdgeInsets.only(bottom: 4), child: Text('đang được thuê', style: tx(14, c: Colors.white70))),
          const Spacer(),
          Padding(padding: const EdgeInsets.only(bottom: 4), child: Text('$total ngăn', style: tx(14, w: FontWeight.w600, c: Colors.white70))),
        ]),
        const SizedBox(height: 12),
        ClipRRect(
          borderRadius: BorderRadius.circular(6),
          child: Row(children: [
            for (final s in shown)
              Expanded(flex: app.count(s), child: Container(height: 10, margin: const EdgeInsets.only(right: 2), color: s == UStatus.vacant ? Pal.mint : s.color)),
          ]),
        ),
        const SizedBox(height: 12),
        Wrap(spacing: 14, runSpacing: 6, children: [
          for (final s in shown)
            Row(mainAxisSize: MainAxisSize.min, children: [
              Container(width: 9, height: 9, decoration: BoxDecoration(color: s == UStatus.vacant ? Pal.mint : s.color, shape: BoxShape.circle)),
              const SizedBox(width: 6),
              Text('${s.label} ${app.count(s)}', style: tx(13, w: FontWeight.w600, c: Colors.white)),
            ]),
        ]),
      ]),
    );
  }
}
