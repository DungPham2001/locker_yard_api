import 'package:flutter/material.dart' hide Text;
import '../core/tr.dart';
import '../core/icons.dart';
import '../core/theme.dart';
import '../core/ui.dart';
import '../data/models.dart';
import '../data/state.dart';
import 'yardmap.dart';

void showAlertsSheet(BuildContext context) {
  showYSheet(context, (c) => const _AlertSheet(), full: true);
}

class _AlertSheet extends StatefulWidget {
  const _AlertSheet();
  @override
  State<_AlertSheet> createState() => _AlertSheetState();
}

class _AlertSheetState extends State<_AlertSheet> {
  AlertGroup g = AlertGroup.due;
  String kind = 'Tất cả';
  bool quiet = false;

  static const labels = {AlertGroup.due: 'Đến giờ', AlertGroup.today: 'Hôm nay', AlertGroup.soon: 'Sắp tới', AlertGroup.done: 'Đã xong'};

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final kinds = ['Tất cả', ...{...app.alerts.map((a) => a.kind)}];
    final list = app.alerts.where((a) => a.group == g && (kind == 'Tất cả' || a.kind == kind)).toList();
    final shown = list.take(4).toList();
    final more = list.length - shown.length;
    return Column(mainAxisSize: MainAxisSize.min, children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(20, 14, 12, 6),
        child: Row(children: [
          Expanded(child: Text('Thông báo', style: tx(28, w: FontWeight.w800, cond: true))),
          TextButton.icon(
            onPressed: () {
              for (final a in app.alerts) {
                if (a.group == AlertGroup.due) a.group = AlertGroup.today;
              }
              app.touch();
              toast(context, 'Đã đánh dấu đã xem tất cả');
            },
            icon: const Icon(Ic.checklist, size: 18, color: Pal.orange),
            label: Text('Đã xem hết', style: tx(14.5, w: FontWeight.w700, c: Pal.orange)),
          ),
        ]),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 10),
        child: Row(children: [
          for (final e in labels.entries)
            Expanded(
              child: GestureDetector(
                onTap: () => setState(() => g = e.key),
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 180),
                  margin: const EdgeInsets.only(right: 6),
                  padding: const EdgeInsets.symmetric(vertical: 9),
                  decoration: BoxDecoration(color: g == e.key ? const Color(0xFF221659) : p.card2, borderRadius: BorderRadius.circular(11), border: g == e.key ? null : Border.all(color: p.line)),
                  child: Column(children: [
                    Text(e.value, style: tx(13.5, w: FontWeight.w700, c: g == e.key ? Colors.white : p.ink2)),
                    Text('${app.alerts.where((a) => a.group == e.key).length}', style: tx(18, w: FontWeight.w800, c: g == e.key ? Pal.lime : p.ink, h: 1.1, cond: true)),
                  ]),
                ),
              ),
            ),
        ]),
      ),
      SizedBox(
        height: 42,
        child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 20), children: [
          for (final k in kinds)
            GestureDetector(
              onTap: () => setState(() => kind = k),
              child: Container(
                margin: const EdgeInsets.only(right: 8, bottom: 6),
                padding: const EdgeInsets.symmetric(horizontal: 12),
                alignment: Alignment.center,
                decoration: BoxDecoration(color: kind == k ? p.orangeTint : Colors.transparent, borderRadius: BorderRadius.circular(10), border: Border.all(color: kind == k ? Pal.orange : p.line)),
                child: Text(k, style: tx(13.5, w: FontWeight.w700, c: kind == k ? Pal.orange : p.ink2)),
              ),
            ),
        ]),
      ),
      Flexible(
        child: ListView(shrinkWrap: true, padding: const EdgeInsets.fromLTRB(20, 4, 20, 8), children: [
          if (shown.isEmpty) const Empty(Ic.checklist, 'Không có việc nào', 'Nhóm này đang trống. Kéo làm mới ở màn hình Tổng quan để tải lại.'),
          for (final a in shown) _AlertTile(a: a),
          if (more > 0)
            Container(
              margin: const EdgeInsets.only(top: 4),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: p.card2, borderRadius: BorderRadius.circular(14), border: Border.all(color: p.line)),
              child: Text('và $more việc khác cùng loại', style: tx(14.5, w: FontWeight.w700, c: p.ink2)),
            ),
        ]),
      ),
      Container(
        padding: EdgeInsets.fromLTRB(20, 8, 12, 8 + MediaQuery.paddingOf(context).bottom),
        decoration: BoxDecoration(border: Border(top: BorderSide(color: p.line))),
        child: Row(children: [
          Expanded(child: Text('Chỉ hiện việc quan trọng khi bận', style: tx(14.5, w: FontWeight.w600, c: p.ink2))),
          Switch(value: quiet, activeThumbColor: Colors.white, activeTrackColor: Pal.orange, onChanged: (v) => setState(() => quiet = v)),
        ]),
      ),
    ]);
  }
}

class _AlertTile extends StatelessWidget {
  final AlertItem a;
  const _AlertTile({required this.a});
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final done = a.group == AlertGroup.done;
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.fromLTRB(14, 12, 8, 12),
      decoration: BoxDecoration(color: p.card, borderRadius: BorderRadius.circular(16), border: Border.all(color: p.line)),
      child: InkWell(
        onTap: () {
          if (a.refUnit != null) {
            final u = app.unitById(a.refUnit!);
            if (u != null) {
              Navigator.pop(context);
              showUnitSheet(context, u);
            }
          }
        },
        child: Row(children: [
          Container(width: 6, height: 44, decoration: BoxDecoration(color: a.color, borderRadius: BorderRadius.circular(3))),
          const SizedBox(width: 12),
          Container(width: 40, height: 40, decoration: BoxDecoration(color: p.tint(a.color), borderRadius: BorderRadius.circular(12)), child: Icon(a.icon, size: 21, color: a.color)),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(a.kind.toUpperCase(), style: tx(11.5, w: FontWeight.w800, c: a.color, ls: 1, cond: true)),
              Text(a.title, style: tx(15.5, w: FontWeight.w700, c: done ? p.ink3 : p.ink, h: 1.2).copyWith(decoration: done ? TextDecoration.lineThrough : null)),
              Text(a.sub, maxLines: 2, overflow: TextOverflow.ellipsis, style: tx(13.5, c: p.ink2, h: 1.25)),
            ]),
          ),
          if (!done)
            PopupMenuButton<String>(
              icon: Icon(Ic.dotsVertical, size: 20, color: p.ink3),
              color: p.card,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
              onSelected: (v) {
                if (v == 'done') app.closeAlert(a);
                if (v == 'snooze') {
                  if (a.snoozed >= 3) {
                    toast(context, 'Việc này đã hoãn tối đa 3 lần', error: true);
                  } else {
                    app.snooze(a);
                    toast(context, 'Đã hoãn đến sáng mai (${a.snoozed}/3)');
                  }
                }
              },
              itemBuilder: (_) => [
                PopupMenuItem(value: 'done', child: Text('Đánh dấu đã xong', style: tx(15, w: FontWeight.w600))),
                PopupMenuItem(value: 'snooze', child: Text('Hoãn 1 giờ / đến sáng mai', style: tx(15, w: FontWeight.w600))),
              ],
            ),
        ]),
      ),
    );
  }
}
