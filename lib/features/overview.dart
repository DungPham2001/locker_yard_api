import 'package:flutter/material.dart' hide Text;
import '../core/tr.dart';
import '../core/format.dart';
import '../core/icons.dart';
import '../core/theme.dart';
import '../core/ui.dart';
import '../data/models.dart';
import '../data/state.dart';
import 'alerts.dart';
import 'charts.dart';
import 'contracts.dart';
import 'manage.dart';
import 'shell.dart';
import 'yardmap.dart';

class OverviewTab extends StatefulWidget {
  const OverviewTab({super.key});
  @override
  State<OverviewTab> createState() => _OverviewTabState();
}

class _OverviewTabState extends State<OverviewTab> {
  int? picked;

  static const weekdays = ['Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy', 'Chủ nhật'];

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final data = app.revenue(app.period);
    final total = app.revenueTotal(app.period);
    final prev = app.revenuePrev(app.period);
    final delta = prev == 0 ? 0.0 : (total - prev) / prev * 100;
    return Column(children: [
      YardHeader(
        kicker: '${weekdays[app.now.weekday - 1]}, ${dm(app.now)} · ${app.siteName}',
        title: 'Tổng quan',
        actions: [
          HeaderBtn(Ic.search, () => Navigator.push(context, slide(const SearchPage()))),
          HeaderBtn(Ic.bell, () => showAlertsSheet(context), badge: app.unseen),
        ],
        bottomPad: 18,
        child: _TodayStrip(app: app),
      ),
      Expanded(
        child: RefreshIndicator(
          color: Pal.orange,
          onRefresh: () async {
            await Future.delayed(const Duration(milliseconds: 600));
            app.refresh();
          },
          child: ListView(padding: const EdgeInsets.only(bottom: 28), children: [
            // ── quick stats + today
            const SizedBox(height: 14),
            _QuickStats(app: app),
            // ── revenue
            const Sect('Doanh thu'),
            Slats<Period>(
              items: Period.values,
              value: app.period,
              label: (e) => e.label,
              scroll: true,
              onChanged: (v) async {
                if (v == Period.custom) {
                  final r = await showDateRangePicker(
                    context: context,
                    firstDate: DateTime(2023),
                    lastDate: app.now,
                    initialDateRange: app.customRange ?? DateTimeRange(start: app.now.subtract(const Duration(days: 9)), end: app.now),
                    builder: (c, w) => Theme(data: Theme.of(c).copyWith(colorScheme: Theme.of(c).colorScheme.copyWith(primary: Pal.orange)), child: w!),
                  );
                  if (r == null) return;
                  app.setPeriod(v, range: r);
                } else {
                  app.setPeriod(v);
                }
                setState(() => picked = null);
              },
            ),
            const SizedBox(height: 12),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: Theme(
                data: buildTheme(Pal.night),
                child: DefaultTextStyle(
                  style: TextStyle(color: Pal.night.ink, fontFamily: kFont),
                  child: Panel(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 14),
                gradient: Pal.gCard,
                border: Border.all(color: Colors.white.withValues(alpha: .10)),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(picked == null ? 'ĐÃ THU · ${app.period.label.toUpperCase()}' : 'ĐÃ THU · ${data[picked!].label}', style: tx(12.5, w: FontWeight.w800, c: Pal.night.ink3, ls: 1.1, cond: true)),
                        const SizedBox(height: 2),
                        BigNum(picked == null ? moneyShort(total) : moneyShort(data[picked!].value), unit: 'đ', size: 46),
                      ]),
                    ),
                    Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                      Tag('${delta >= 0 ? '+' : ''}${delta.toStringAsFixed(1).replaceAll('.', ',')}%', delta >= 0 ? Pal.mint : Pal.red, icon: delta >= 0 ? Ic.arrowUpRight : Ic.arrowDownRight),
                      const SizedBox(height: 4),
                      Text('so với kỳ trước', style: tx(12.5, c: Pal.night.ink3)),
                    ]),
                  ]),
                  const SizedBox(height: 16),
                  BarChartBox(data: data, onPick: (i) => setState(() => picked = i)),
                  const SizedBox(height: 8),
                  Text('Chỉ tính tiền đã thu: tiền thuê, dịch vụ, bán hàng, phí gia hạn muộn.', style: tx(12.5, c: Pal.night.ink3)),
                ]),
              ),
                ),
              ),
            ),
            // ── occupancy waffle
            const Sect('Bãi kho hôm nay'),
            Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: _YardWaffle(app: app)),
            // ── vacant by size
            const Sect('Ngăn trống theo cỡ'),
            Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: _VacantBySize(app: app)),
            const Sect('Lấp đầy theo dãy'),
            Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: _ZoneBars(app: app)),
            const Sect('Hợp đồng theo trạng thái'),
            Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: _ContractMixPanel(app: app)),
            // ── expiring
            Sect('Sắp hết kỳ', action: 'Hợp đồng', onAction: () => ShellState.of(context)?.go(2)),
            Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: _Expiring(app: app)),
            // ── value
            const Sect('Giá trị mỗi m²'),
            Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: _ValuePanel(app: app)),
            const Sect('Tiền cọc và thu trước'),
            Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: _Liabilities(app: app)),
            // ── tenants
            const Sect('Người thuê trong kỳ'),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: Panel(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                child: Column(children: [
                  _TenantLine(Ic.userPlus, Pal.mint, 'Người thuê mới', '${(app.tenants.length * .3).round() + 1}', 'trong kỳ'),
                  _TenantLine(Ic.doorExit, Pal.amber, 'Trả ngăn', '${app.contracts.where((c) => c.status == CStatus.ended).length + 1}', 'trong kỳ'),
                  _TenantLine(Ic.calendarEvent, Pal.sky, 'Xem kho · giữ chỗ', '${app.leads.length + app.count(UStatus.held)}', 'đang chờ', last: true),
                ]),
              ),
            ),
            const Sect('Hoạt động gần đây'),
            Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: _Activity(app: app)),
            // ── shift
            const Sect('Ca đang mở'),
            Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: _ShiftCard(app: app)),
          ]),
        ),
      ),
    ]);
  }
}

class _TenantLine extends StatelessWidget {
  final IconData icon;
  final Color color;
  final String label, value, note;
  final bool last;
  const _TenantLine(this.icon, this.color, this.label, this.value, this.note, {this.last = false});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 12),
      decoration: BoxDecoration(border: last ? null : Border(bottom: BorderSide(color: p.line))),
      child: Row(children: [
        Icon(icon, size: 21, color: color),
        const SizedBox(width: 12),
        Expanded(child: Text(label, style: tx(16, w: FontWeight.w600))),
        Text(value, style: tx(26, w: FontWeight.w800, h: 1, cond: true)),
        const SizedBox(width: 6),
        SizedBox(width: 66, child: Text(note, style: tx(13, c: p.ink3))),
      ]),
    );
  }
}

/// One small square per unit, coloured by status (a "waffle" of the whole yard).
class _YardWaffle extends StatelessWidget {
  final AppState app;
  const _YardWaffle({required this.app});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    final rows = <String, List<Unit>>{};
    for (final u in app.units) {
      rows.putIfAbsent(u.zone, () => []).add(u);
    }
    return Panel(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          BigNum('${(app.occupancy * 100).round()}', unit: '% theo ngăn', size: 42, color: Pal.orange),
          const Spacer(),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text('${(app.rentedM2 / app.totalM2 * 100).round()}% theo diện tích', style: tx(14.5, w: FontWeight.w700)),
            Text('${m2s(app.rentedM2)} / ${m2s(app.totalM2)} m²', style: tx(13, c: p.ink3)),
          ]),
        ]),
        const SizedBox(height: 14),
        for (final e in rows.entries)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Row(children: [
              SizedBox(width: 22, child: Text(e.key, style: tx(15, w: FontWeight.w800, c: p.ink3, cond: true))),
              Expanded(
                child: Row(children: [
                  for (final u in e.value)
                    Expanded(
                      flex: u.span,
                      child: GestureDetector(
                        onTap: () => showUnitSheet(context, u),
                        child: Container(
                          height: 26,
                          margin: const EdgeInsets.only(right: 3),
                          decoration: BoxDecoration(
                            color: u.status == UStatus.vacant ? Colors.transparent : u.status.color,
                            borderRadius: BorderRadius.circular(6),
                            border: u.status == UStatus.vacant ? Border.all(color: Pal.mint, width: 1.6) : null,
                          ),
                        ),
                      ),
                    ),
                ]),
              ),
            ]),
          ),
        const SizedBox(height: 8),
        Wrap(spacing: 14, runSpacing: 6, children: [
          for (final s in UStatus.values)
            if (app.count(s) > 0)
              Row(mainAxisSize: MainAxisSize.min, children: [
                Container(width: 11, height: 11, decoration: BoxDecoration(color: s == UStatus.vacant ? Colors.transparent : s.color, borderRadius: BorderRadius.circular(3), border: s == UStatus.vacant ? Border.all(color: Pal.mint, width: 1.6) : null)),
                const SizedBox(width: 5),
                Text('${s.label} ${app.count(s)}', style: tx(13, w: FontWeight.w600, c: p.ink2)),
              ]),
        ]),
        const SizedBox(height: 10),
        Text('Chiều rộng ô theo số vách của ngăn · chạm một ô để mở ngăn.', style: tx(12.5, c: p.ink3)),
      ]),
    );
  }
}

class _VacantBySize extends StatelessWidget {
  final AppState app;
  const _VacantBySize({required this.app});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    final days = {'S': 11, 'M': 4, 'L': 26, 'P': 2};
    return Panel(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
      child: Column(children: [
        for (var i = 0; i < app.sizes.length; i++)
          Builder(builder: (_) {
            final sz = app.sizes[i];
            final all = app.units.where((u) => u.sizeId == sz.id).toList();
            final vac = all.where((u) => u.status == UStatus.vacant).length;
            final d = days[sz.id] ?? 0;
            final stale = d >= 14;
            return Container(
              padding: const EdgeInsets.symmetric(vertical: 12),
              decoration: BoxDecoration(border: i == app.sizes.length - 1 ? null : Border(bottom: BorderSide(color: p.line))),
              child: Row(children: [
                Container(
                  width: 44,
                  height: 44,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: p.card2, borderRadius: BorderRadius.circular(12), border: Border.all(color: p.line)),
                  child: Text(sz.id, style: tx(24, w: FontWeight.w800, cond: true)),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${sz.name} · ${m2s(sz.m2)} m²', style: tx(16, w: FontWeight.w700)),
                    const SizedBox(height: 5),
                    Row(children: [
                      for (var k = 0; k < all.length; k++)
                        Container(width: 9, height: 9, margin: const EdgeInsets.only(right: 3), decoration: BoxDecoration(color: k < vac ? Pal.mint : p.line, borderRadius: BorderRadius.circular(2.5))),
                    ]),
                  ]),
                ),
                Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                  Text('$vac trống', style: tx(16, w: FontWeight.w800, c: vac == 0 ? p.ink3 : Pal.mint)),
                  Text(vac == 0 ? 'hết ngăn' : 'trống ~$d ngày', style: tx(12.5, w: FontWeight.w600, c: stale && vac > 0 ? Pal.red : p.ink3)),
                ]),
              ]),
            );
          }),
      ]),
    );
  }
}

class _Expiring extends StatelessWidget {
  final AppState app;
  const _Expiring({required this.app});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    final act = app.contracts.where((c) => c.status != CStatus.ended && c.status != CStatus.draft).toList();
    final in7 = act.where((c) => c.daysLeft(app.now) >= 0 && c.daysLeft(app.now) <= 7).toList()..sort((a, b) => a.end.compareTo(b.end));
    final in30 = act.where((c) => c.daysLeft(app.now) > 7 && c.daysLeft(app.now) <= 30).length;
    final grace = act.where((c) => c.status == CStatus.grace).toList();
    final value = [...in7, ...act.where((c) => c.daysLeft(app.now) > 7 && c.daysLeft(app.now) <= 30)].fold(0, (a, c) => a + c.price);
    return Panel(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
      child: Column(children: [
        Row(children: [
          _Cnt('${in7.length}', '7 ngày', Pal.orange),
          _Div(p),
          _Cnt('$in30', '30 ngày', Pal.amber),
          _Div(p),
          _Cnt('${grace.length}', 'đang ân hạn', Pal.red),
        ]),
        const SizedBox(height: 12),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: p.orangeTint, borderRadius: BorderRadius.circular(12)),
          child: Row(children: [
            const Icon(Ic.coins, size: 20, color: Pal.orange),
            const SizedBox(width: 10),
            Expanded(child: Text('Kỳ tới nếu gia hạn hết', style: tx(14.5, w: FontWeight.w600))),
            Text(money(value), style: tx(17, w: FontWeight.w800, c: Pal.orange)),
          ]),
        ),
        const SizedBox(height: 6),
        for (var i = 0; i < in7.length.clamp(0, 3); i++)
          _ExpRow(app: app, c: in7[i], last: i == in7.length.clamp(0, 3) - 1),
        if (in7.isEmpty) Padding(padding: const EdgeInsets.all(12), child: Text('Không có hợp đồng hết kỳ trong 7 ngày.', style: tx(14.5, c: p.ink3))),
      ]),
    );
  }
}

class _Cnt extends StatelessWidget {
  final String v, l;
  final Color c;
  const _Cnt(this.v, this.l, this.c);
  @override
  Widget build(BuildContext context) => Expanded(
        child: Column(children: [
          Text(v, style: tx(40, w: FontWeight.w800, c: c, h: 1, cond: true)),
          Text(l, style: tx(13.5, w: FontWeight.w600, c: context.p.ink2)),
        ]),
      );
}

class _Div extends StatelessWidget {
  final Pal p;
  const _Div(this.p);
  @override
  Widget build(BuildContext context) => Container(width: 1, height: 38, color: p.line);
}

class _ExpRow extends StatelessWidget {
  final AppState app;
  final Contract c;
  final bool last;
  const _ExpRow({required this.app, required this.c, required this.last});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    final u = app.unitById(c.unitId)!;
    final d = c.daysLeft(app.now);
    return InkWell(
      onTap: () => Navigator.push(context, slide(ContractDetail(c.id))),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 11),
        decoration: BoxDecoration(border: last ? null : Border(bottom: BorderSide(color: p.line))),
        child: Row(children: [
          Plate(u.code, color: Pal.orange),
          const SizedBox(width: 10),
          Expanded(child: Text(app.tname(c.tenantId), maxLines: 1, overflow: TextOverflow.ellipsis, style: tx(15.5, w: FontWeight.w600))),
          Text(d == 0 ? 'Hôm nay' : 'còn $d ngày', style: tx(14, w: FontWeight.w800, c: d <= 2 ? Pal.red : Pal.orange)),
        ]),
      ),
    );
  }
}

class _ValuePanel extends StatelessWidget {
  final AppState app;
  const _ValuePanel({required this.app});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    final rented = app.units.where((u) => u.contractId != null && app.contractOf(u.contractId)?.status != CStatus.ended).toList();
    var money30 = 0.0, m2 = 0.0, list = 0.0;
    for (final u in rented) {
      final c = app.contractOf(u.contractId)!;
      final sz = app.size(u.sizeId);
      final per = c.cycle == 'Tuần' ? c.price * 4.3 : c.cycle == 'Quý' ? c.price / 3 : c.price.toDouble();
      money30 += per;
      list += sz.priceMonth;
      m2 += sz.m2;
    }
    final perM2 = m2 == 0 ? 0 : money30 / m2;
    final perUnit = rented.isEmpty ? 0 : money30 / rented.length;
    final listPerM2 = m2 == 0 ? 0 : list / m2;
    final diff = list == 0 ? 0 : (money30 - list) / list * 100;
    return Panel(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('MỖI M² / THÁNG', style: tx(12.5, w: FontWeight.w800, c: p.ink3, ls: 1.1, cond: true)),
            BigNum(moneyShort(perM2), unit: 'đ', size: 34),
          ])),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('MỖI NGĂN / THÁNG', style: tx(12.5, w: FontWeight.w800, c: p.ink3, ls: 1.1, cond: true)),
            BigNum(moneyShort(perUnit), unit: 'đ', size: 34),
          ])),
        ]),
        const SizedBox(height: 14),
        _Bullet(label: 'Thực thu', value: perM2.toDouble(), max: [perM2, listPerM2.toDouble()].reduce((a, b) => a > b ? a : b) * 1.15, color: Pal.orange),
        const SizedBox(height: 8),
        _Bullet(label: 'Giá niêm yết', value: listPerM2.toDouble(), max: [perM2, listPerM2.toDouble()].reduce((a, b) => a > b ? a : b) * 1.15, color: p.ink3),
        const SizedBox(height: 10),
        Text('Chênh lệch so với giá niêm yết: ${diff >= 0 ? '+' : ''}${diff.toStringAsFixed(1).replaceAll('.', ',')}% (do ưu đãi và thu nhiều kỳ).', style: tx(13.5, c: p.ink2, h: 1.3)),
      ]),
    );
  }
}

class _Bullet extends StatelessWidget {
  final String label;
  final double value, max;
  final Color color;
  const _Bullet({required this.label, required this.value, required this.max, required this.color});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Row(children: [
      SizedBox(width: 92, child: Text(label, style: tx(13.5, w: FontWeight.w600, c: p.ink2))),
      Expanded(
        child: TweenAnimationBuilder<double>(
          tween: Tween(begin: 0, end: max == 0 ? 0 : value / max),
          duration: const Duration(milliseconds: 700),
          curve: Curves.easeOutCubic,
          builder: (_, t, __) => Container(
            height: 14,
            alignment: Alignment.centerLeft,
            decoration: BoxDecoration(color: p.card2, borderRadius: BorderRadius.circular(5)),
            child: FractionallySizedBox(widthFactor: t.clamp(0, 1), child: Container(decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(5)))),
          ),
        ),
      ),
      SizedBox(width: 56, child: Text(moneyShort(value), textAlign: TextAlign.right, style: tx(14, w: FontWeight.w800))),
    ]);
  }
}

class MixPanel extends StatelessWidget {
  final AppState app;
  const MixPanel({super.key, required this.app});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    final mix = app.mixOf(app.period);
    final colors = [Pal.orange, Pal.sky, Pal.violet, Pal.amber];
    final total = mix.values.fold(0, (a, b) => a + b);
    final byMethod = {'Chuyển khoản': .64, 'Tiền mặt': .34, 'Miễn phí': .02};
    return Panel(
      child: Column(children: [
        Row(children: [
          Donut(
            slices: [for (var i = 0; i < mix.length; i++) DonutSlice(mix.values.elementAt(i).toDouble(), colors[i])],
            size: 128,
            thick: 22,
            center: Column(mainAxisSize: MainAxisSize.min, children: [Text(moneyShort(total), style: tx(24, w: FontWeight.w800, cond: true)), Text('tổng thu', style: tx(12, c: p.ink3))]),
          ),
          const SizedBox(width: 16),
          Expanded(
            child: Column(children: [
              for (var i = 0; i < mix.length; i++)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(children: [
                    Container(width: 11, height: 11, decoration: BoxDecoration(color: colors[i], borderRadius: BorderRadius.circular(3))),
                    const SizedBox(width: 8),
                    Expanded(child: Text(mix.keys.elementAt(i), style: tx(14, w: FontWeight.w600, c: p.ink2))),
                    Text('${(mix.values.elementAt(i) / total * 100).round()}%', style: tx(14.5, w: FontWeight.w800)),
                  ]),
                ),
            ]),
          ),
        ]),
        const SizedBox(height: 14),
        Container(height: 1, color: p.line),
        const SizedBox(height: 12),
        Row(children: [
          for (final e in byMethod.entries)
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(e.key, style: tx(12.5, w: FontWeight.w600, c: p.ink3)),
                Text(moneyShort(total * e.value), style: tx(21, w: FontWeight.w800, cond: true)),
              ]),
            ),
        ]),
      ]),
    );
  }
}

class _ShiftCard extends StatelessWidget {
  final AppState app;
  const _ShiftCard({required this.app});
  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(gradient: const LinearGradient(colors: [Color(0xFF4A28B5), Color(0xFF1F1355)]), borderRadius: BorderRadius.circular(18)),
      child: Column(children: [
        Row(children: [
          Container(width: 38, height: 38, decoration: BoxDecoration(color: app.shiftOpen ? Pal.lime : Colors.white24, borderRadius: BorderRadius.circular(11)), child: Icon(Ic.clock, size: 21, color: app.shiftOpen ? Colors.black : Colors.white)),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(app.shiftOpen ? 'Ca sáng đang mở' : 'Chưa mở ca', style: tx(17, w: FontWeight.w800, c: Colors.white)),
              Text(app.shiftOpen ? 'Mở lúc 07:02 · ${app.userName.split(' ').last}' : 'Mở ca để ghi nhận thu chi', style: tx(13.5, c: Colors.white60)),
            ]),
          ),
          GestureDetector(
            onTap: () {
              app.shiftOpen = !app.shiftOpen;
              app.touch();
            },
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
              decoration: BoxDecoration(color: Colors.white.withValues(alpha: .1), borderRadius: BorderRadius.circular(11)),
              child: Text(app.shiftOpen ? 'Đóng ca' : 'Mở ca', style: tx(14, w: FontWeight.w700, c: Colors.white)),
            ),
          ),
        ]),
        if (app.shiftOpen) ...[
          const SizedBox(height: 16),
          Row(children: [
            Expanded(child: _ShiftNum('Đầu ca', moneyShort(app.shiftOpenCash))),
            Expanded(child: _ShiftNum('Đã thu trong ca', moneyShort(app.shiftCollected), hot: true)),
            Expanded(child: _ShiftNum('Dự kiến trong két', moneyShort(app.shiftOpenCash + (app.shiftCollected * .36).round()))),
          ]),
        ],
      ]),
    );
  }
}

class _ShiftNum extends StatelessWidget {
  final String l, v;
  final bool hot;
  const _ShiftNum(this.l, this.v, {this.hot = false});
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(l, style: tx(12.5, w: FontWeight.w600, c: Colors.white54)),
        Text(v, style: tx(26, w: FontWeight.w800, c: hot ? Pal.lime : Colors.white, h: 1.15, cond: true)),
      ]);
}


/// Dark header strip: today's take on the left, occupancy on the right, and one
/// slat per unit coloured by status.
class _TodayStrip extends StatelessWidget {
  final AppState app;
  const _TodayStrip({required this.app});
  @override
  Widget build(BuildContext context) {
    final today = app.revenueTotal(Period.today);
    final units = app.units;
    final pct = (app.occupancy * 100).round();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('THU HÔM NAY', style: tx(12.5, w: FontWeight.w800, c: Colors.white54, ls: 1.4, cond: true)),
            const SizedBox(height: 2),
            Row(crossAxisAlignment: CrossAxisAlignment.baseline, textBaseline: TextBaseline.alphabetic, children: [
              Text(moneyShort(today), style: tx(40, w: FontWeight.w800, c: Colors.white, cond: true, h: 1)),
              const SizedBox(width: 5),
              Text('đ', style: tx(17, w: FontWeight.w700, c: Pal.lime)),
            ]),
          ]),
        ),
        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Text('LẤP ĐẦY', style: tx(12.5, w: FontWeight.w800, c: Colors.white54, ls: 1.4, cond: true)),
          const SizedBox(height: 2),
          Text('$pct%', style: tx(40, w: FontWeight.w800, c: Pal.orange, cond: true, h: 1)),
        ]),
      ]),
      const SizedBox(height: 12),
      Row(children: [
        for (final u in units)
          Expanded(child: Container(height: 7, margin: const EdgeInsets.symmetric(horizontal: 1), decoration: BoxDecoration(color: u.status.color, borderRadius: BorderRadius.circular(2)))),
      ]),
    ]);
  }
}


/// Horizontally scrolling gradient cards with the numbers an owner checks first.
class _QuickStats extends StatelessWidget {
  final AppState app;
  const _QuickStats({required this.app});
  @override
  Widget build(BuildContext context) {
    final vacant = app.count(UStatus.vacant);
    final soon = app.contracts.where((c) => c.status == CStatus.active && c.daysLeft(app.now) <= 14).length;
    final over = app.contracts.where((c) => c.status == CStatus.grace).length;
    final cards = <(String, String, String, IconData, Color)>[
      ('Lấp đầy', '${(app.occupancy * 100).round()}%', '${app.occupiedCount}/${app.rentableCount} ngăn đang thuê', Ic.chartDonut, Pal.orange),
      ('Thu tháng này', moneyShort(app.revenueTotal(Period.m1)), 'đồng, đã thu thực tế', Ic.cash, Pal.mint),
      ('Ngăn đang trống', '$vacant', 'sẵn sàng cho thuê', Ic.doorEnter, Pal.sky),
      ('Sắp hết hạn', '$soon', 'hợp đồng trong 14 ngày', Ic.calendarEvent, Pal.amber),
      ('Quá hạn', '$over', 'đang trong ân hạn', Ic.alertTriangle, Pal.red),
      ('Cọc đang giữ', moneyShort(app.depositHeld), 'đồng, không tính doanh thu', Ic.lock, Pal.violet),
    ];
    return SizedBox(
      height: 124,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 20),
        itemCount: cards.length,
        separatorBuilder: (_, __) => const SizedBox(width: 12),
        itemBuilder: (_, i) {
          final c = cards[i];
          return Reveal(
            dy: 0,
            child: Container(
              width: 158,
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color.lerp(c.$5, Colors.white, .22)!, Color.lerp(c.$5, Colors.black, .2)!]),
                borderRadius: BorderRadius.circular(22),
                boxShadow: [BoxShadow(color: c.$5.withValues(alpha: .3), blurRadius: 14, offset: const Offset(0, 6))],
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text(c.$1, maxLines: 1, overflow: TextOverflow.ellipsis, style: tx(13.5, w: FontWeight.w600, c: Colors.white.withValues(alpha: .92)))),
                  Icon(c.$4, size: 19, color: Colors.white.withValues(alpha: .9)),
                ]),
                const Spacer(),
                Text(c.$2, maxLines: 1, style: tx(34, w: FontWeight.w800, c: Colors.white, cond: true, h: 1)),
                const SizedBox(height: 3),
                Text(c.$3, maxLines: 2, overflow: TextOverflow.ellipsis, style: tx(12, c: Colors.white.withValues(alpha: .88), h: 1.15)),
              ]),
            ),
          );
        },
      ),
    );
  }
}

class _ZoneBars extends StatelessWidget {
  final AppState app;
  const _ZoneBars({required this.app});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    final zones = <String, List<Unit>>{};
    for (final u in app.units) {
      zones.putIfAbsent(u.zone, () => []).add(u);
    }
    const names = {'A': 'Dãy A · nhỏ', 'B': 'Dãy B · vừa', 'C': 'Dãy C · mái che', 'D': 'Bãi D · ngoài trời'};
    return Panel(
      child: Column(children: [
        for (final e in zones.entries)
          Builder(builder: (_) {
            final tot = e.value.where((u) => u.status != UStatus.maint && u.status != UStatus.retired).length;
            final occ = e.value.where((u) => const [UStatus.rented, UStatus.grace, UStatus.locked].contains(u.status)).length;
            final f = tot == 0 ? 0.0 : occ / tot;
            return Padding(
              padding: const EdgeInsets.symmetric(vertical: 7),
              child: Column(children: [
                Row(children: [
                  Expanded(child: Text(names[e.key] ?? 'Dãy ${e.key}', style: tx(15, w: FontWeight.w600))),
                  Text('$occ/$tot ngăn · ${(f * 100).round()}%', style: tx(13.5, w: FontWeight.w700, c: p.ink2)),
                ]),
                const SizedBox(height: 7),
                ClipRRect(
                  borderRadius: BorderRadius.circular(6),
                  child: Stack(children: [
                    Container(height: 11, color: p.line),
                    TweenAnimationBuilder<double>(
                      tween: Tween(begin: 0, end: f),
                      duration: const Duration(milliseconds: 800),
                      curve: Curves.easeOutCubic,
                      builder: (_, v, __) => FractionallySizedBox(widthFactor: v.clamp(.001, 1), child: Container(height: 11, decoration: const BoxDecoration(gradient: Pal.gOrange))),
                    ),
                  ]),
                ),
              ]),
            );
          }),
      ]),
    );
  }
}

class _ContractMixPanel extends StatelessWidget {
  final AppState app;
  const _ContractMixPanel({required this.app});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    final by = {for (final s in CStatus.values) s: app.contracts.where((c) => c.status == s).length};
    final live = app.contracts.where((c) => c.status != CStatus.draft).toList();
    final avgDays = live.isEmpty ? 0 : live.fold(0, (a, c) => a + c.end.difference(c.start).inDays) / live.length;
    final avgPrice = live.isEmpty ? 0 : (live.fold(0, (a, c) => a + c.price) / live.length).round();
    return Panel(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(7),
          child: Row(children: [
            for (final e in by.entries.where((e) => e.value > 0)) Expanded(flex: e.value, child: Container(height: 14, margin: const EdgeInsets.only(right: 2), color: e.key.color)),
          ]),
        ),
        const SizedBox(height: 12),
        Wrap(spacing: 16, runSpacing: 6, children: [
          for (final e in by.entries.where((e) => e.value > 0))
            Row(mainAxisSize: MainAxisSize.min, children: [
              Container(width: 10, height: 10, decoration: BoxDecoration(color: e.key.color, shape: BoxShape.circle)),
              const SizedBox(width: 6),
              Text('${e.key.label} ${e.value}', style: tx(14, w: FontWeight.w600, c: p.ink2)),
            ]),
        ]),
        const SizedBox(height: 14),
        Container(height: 1, color: p.line),
        const SizedBox(height: 12),
        Row(children: [
          Expanded(child: _MiniStat('Thời gian thuê trung bình', '${(avgDays / 30).toStringAsFixed(1).replaceAll('.', ',')} tháng')),
          Expanded(child: _MiniStat('Giá thuê trung bình mỗi hợp đồng', '${moneyShort(avgPrice)} đ')),
        ]),
      ]),
    );
  }
}

class _MiniStat extends StatelessWidget {
  final String label, value;
  const _MiniStat(this.label, this.value);
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(value, style: tx(26, w: FontWeight.w800, cond: true)),
      Text(label, style: tx(12.5, c: p.ink3, h: 1.15)),
    ]);
  }
}

class _Liabilities extends StatelessWidget {
  final AppState app;
  const _Liabilities({required this.app});
  @override
  Widget build(BuildContext context) {
    return Panel(
      gradient: Pal.gCard,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: _LiaCol('Tiền cọc đang giữ', app.depositHeld, Ic.lock)),
          Container(width: 1, height: 56, color: Colors.white24),
          const SizedBox(width: 16),
          Expanded(child: _LiaCol('Tiền thuê thu trước, chưa dùng', app.prepaidLiability, Ic.wallet)),
        ]),
        const SizedBox(height: 12),
        Text('Hai khoản này là nghĩa vụ của cơ sở với người thuê, không cộng vào doanh thu.', style: tx(12.5, c: Colors.white70, h: 1.3)),
      ]),
    );
  }
}

class _LiaCol extends StatelessWidget {
  final String label;
  final int value;
  final IconData icon;
  const _LiaCol(this.label, this.value, this.icon);
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(right: 8),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [Icon(icon, size: 16, color: Pal.lime), const SizedBox(width: 6), Expanded(child: Text(label, maxLines: 2, style: tx(12.5, w: FontWeight.w600, c: Colors.white70, h: 1.1)))]),
          const SizedBox(height: 6),
          Text(moneyShort(value), style: tx(30, w: FontWeight.w800, c: Colors.white, cond: true, h: 1)),
          Text('đồng', style: tx(12, c: Colors.white60)),
        ]),
      );
}

class _Activity extends StatelessWidget {
  final AppState app;
  const _Activity({required this.app});
  @override
  Widget build(BuildContext context) {
    final items = <(IconData, Color, String, String)>[];
    for (final a in app.access.take(2)) {
      items.add((a.outAt == null ? Ic.doorEnter : Ic.doorExit, Pal.sky, '${a.unitCode} · ${a.who}', a.outAt == null ? 'Vào kho lúc ${hm(a.inAt)}' : 'Ra khỏi kho lúc ${hm(a.outAt!)}'));
    }
    for (final c in app.contracts.where((c) => c.history.isNotEmpty).take(3)) {
      items.add((Ic.fileText, Pal.orange, '${app.unitById(c.unitId)?.code ?? c.id} · ${app.tname(c.tenantId)}', c.history.first));
    }
    return Panel(
      padding: const EdgeInsets.fromLTRB(16, 6, 16, 6),
      child: Column(children: [
        for (var i = 0; i < items.length; i++) Row1(icon: items[i].$1, color: items[i].$2, title: items[i].$3, sub: items[i].$4, last: i == items.length - 1),
      ]),
    );
  }
}
