import 'package:flutter/material.dart' hide Text;
import '../core/tr.dart';
import '../core/format.dart';
import '../core/icons.dart';
import '../core/theme.dart';
import '../core/ui.dart';
import '../data/models.dart';
import '../data/state.dart';
import 'charts.dart';
import 'manage.dart';
import 'overview.dart' show MixPanel;

/// Revenue tab: what was actually collected, where it came from, which units earn most.
class RevenueTab extends StatefulWidget {
  const RevenueTab({super.key});
  @override
  State<RevenueTab> createState() => _RevenueTabState();
}

class _RevenueTabState extends State<RevenueTab> {
  int? picked;

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final data = app.revenue(app.period);
    final total = app.revenueTotal(app.period);
    final prev = app.revenuePrev(app.period);
    final delta = prev == 0 ? 0.0 : (total - prev) / prev * 100;
    final best = data.isEmpty ? null : data.reduce((a, b) => a.value >= b.value ? a : b);
    final avg = data.isEmpty ? 0 : (total / data.length).round();
    final exp = app.expenses.fold(0, (a, e) => a + e.amount);
    final profit = app.revenueTotal(Period.m1) - exp;
    final rows = data.reversed.take(8).toList();
    final maxV = data.fold(1, (a, b) => b.value > a ? b.value : a);
    final top = (app.contracts.where((c) => c.status != CStatus.ended && c.status != CStatus.draft).toList()..sort((a, b) => b.price.compareTo(a.price))).take(5).toList();
    return Column(children: [
      YardHeader(
        kicker: 'Tiền đã thu thực tế',
        title: 'Doanh thu',
        actions: [HeaderBtn(Ic.share, () => toast(context, 'Đã xuất báo cáo doanh thu (CSV)'))],
        bottomPad: 20,
        child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('TỔNG THU · ${app.period.label.toUpperCase()}', style: tx(12.5, w: FontWeight.w800, c: Colors.white60, ls: 1.2, cond: true)),
              const SizedBox(height: 2),
              Row(crossAxisAlignment: CrossAxisAlignment.baseline, textBaseline: TextBaseline.alphabetic, children: [
                Text(moneyShort(total), style: tx(44, w: FontWeight.w800, c: Colors.white, cond: true, h: 1)),
                const SizedBox(width: 5),
                Text('đ', style: tx(18, w: FontWeight.w700, c: Pal.lime)),
              ]),
            ]),
          ),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
            decoration: BoxDecoration(color: (delta >= 0 ? Pal.mint : Pal.red).withValues(alpha: .95), borderRadius: BorderRadius.circular(20)),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Icon(delta >= 0 ? Ic.arrowUpRight : Ic.arrowDownRight, size: 16, color: Colors.white),
              const SizedBox(width: 3),
              Text('${delta >= 0 ? '+' : ''}${delta.toStringAsFixed(1).replaceAll('.', ',')}%', style: tx(14, w: FontWeight.w700, c: Colors.white)),
            ]),
          ),
        ]),
      ),
      Expanded(
        child: ListView(padding: const EdgeInsets.only(top: 16, bottom: 28), children: [
          Slats<Period>(
            items: Period.values.where((e) => e != Period.custom).toList(),
            value: app.period,
            label: (e) => e.label,
            scroll: true,
            onChanged: (v) {
              app.setPeriod(v);
              setState(() => picked = null);
            },
          ),
          const SizedBox(height: 14),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: Panel(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 14),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text(picked == null ? 'Diễn biến thu theo ngày' : 'Ngày ${data[picked!].label}', style: tx(16.5, w: FontWeight.w700))),
                  if (picked != null) Text(money(data[picked!].value), style: tx(16, w: FontWeight.w700, c: Pal.orange)),
                ]),
                const SizedBox(height: 12),
                BarChartBox(data: data, onPick: (i) => setState(() => picked = i)),
                const SizedBox(height: 14),
                Row(children: [
                  _Stat('Trung bình mỗi ngày', moneyShort(avg), Ic.chartBar, Pal.sky),
                  const SizedBox(width: 10),
                  _Stat('Ngày thu cao nhất', best == null ? '—' : '${best.label} · ${moneyShort(best.value)}', Ic.trophy, Pal.amber),
                ]),
              ]),
            ),
          ),
          const Sect('Thu từ đâu?'),
          Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: MixPanel(app: app)),
          const Sect('Chi tiết từng ngày'),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: Panel(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
              child: Column(children: [
                for (var i = 0; i < rows.length; i++)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Row(children: [
                      SizedBox(width: 50, child: Text(rows[i].label, style: tx(14, w: FontWeight.w600, c: p.ink2))),
                      Expanded(
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(5),
                          child: Stack(children: [
                            Container(height: 10, color: p.line),
                            FractionallySizedBox(widthFactor: (rows[i].value / maxV).clamp(.02, 1), child: Container(height: 10, decoration: const BoxDecoration(gradient: Pal.gOrange))),
                          ]),
                        ),
                      ),
                      SizedBox(width: 86, child: Text(moneyShort(rows[i].value), textAlign: TextAlign.right, style: tx(15, w: FontWeight.w700))),
                    ]),
                  ),
              ]),
            ),
          ),
          const Sect('Ngăn mang lại nhiều tiền nhất'),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: Panel(
              padding: const EdgeInsets.fromLTRB(16, 6, 16, 6),
              child: Column(children: [
                for (var i = 0; i < top.length; i++)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 9),
                    child: Row(children: [
                      SizedBox(width: 22, child: Text('${i + 1}', style: tx(18, w: FontWeight.w800, c: i == 0 ? Pal.orange : p.ink3, cond: true))),
                      Plate(app.unitById(top[i].unitId)?.code ?? '—'),
                      const SizedBox(width: 10),
                      Expanded(child: Text(app.tname(top[i].tenantId), maxLines: 1, overflow: TextOverflow.ellipsis, style: tx(15.5, w: FontWeight.w600))),
                      Text('${moneyShort(top[i].price)} đ', style: tx(15, w: FontWeight.w700)),
                    ]),
                  ),
              ]),
            ),
          ),
          const Sect('Thu trừ chi = lãi'),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: Panel(
              gradient: profit >= 0 ? const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFF1FC08A), Color(0xFF0B7A5A)]) : const LinearGradient(colors: [Color(0xFFEF5A4E), Color(0xFFB02A20)]),
              onTap: () => Navigator.push(context, slide(const FinancePage())),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('LÃI TẠM TÍNH THÁNG NÀY', style: tx(12.5, w: FontWeight.w800, c: Colors.white70, ls: 1.2, cond: true)),
                const SizedBox(height: 2),
                Text('${moneyShort(profit)} đ', style: tx(40, w: FontWeight.w800, c: Colors.white, cond: true, h: 1.1)),
                const SizedBox(height: 10),
                Row(children: [
                  Expanded(child: Text('Đã thu ${moneyShort(app.revenueTotal(Period.m1))} đ, đã chi ${moneyShort(exp)} đ', style: tx(14, c: Colors.white))),
                  const Icon(Ic.chevronRight, color: Colors.white70),
                ]),
              ]),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(24, 14, 24, 0),
            child: Text('Chỉ tính tiền đã thu: tiền thuê, dịch vụ, bán hàng, phí gia hạn muộn. Tiền cọc không tính vào doanh thu.', textAlign: TextAlign.center, style: tx(13, c: p.ink3, h: 1.35)),
          ),
        ]),
      ),
    ]);
  }
}

class _Stat extends StatelessWidget {
  final String label, value;
  final IconData icon;
  final Color color;
  const _Stat(this.label, this.value, this.icon, this.color);
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Expanded(
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: p.tint(color), borderRadius: BorderRadius.circular(16)),
        child: Row(children: [
          Container(width: 34, height: 34, decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(11)), child: Icon(icon, size: 19, color: Colors.white)),
          const SizedBox(width: 9),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(label, maxLines: 2, style: tx(12, c: p.ink2, h: 1.1)),
              const SizedBox(height: 2),
              Text(value, maxLines: 1, overflow: TextOverflow.ellipsis, style: tx(15.5, w: FontWeight.w700)),
            ]),
          ),
        ]),
      ),
    );
  }
}
