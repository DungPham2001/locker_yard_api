import 'package:flutter/material.dart' hide Text;
import '../core/tr.dart';
import 'package:flutter/services.dart';
import '../core/format.dart';
import '../core/icons.dart';
import '../core/theme.dart';
import '../core/ui.dart';
import '../data/models.dart';
import '../data/state.dart';
import 'charts.dart';
import 'contracts.dart';
import 'yardmap.dart';

class ManageTab extends StatelessWidget {
  const ManageTab({super.key});

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final items = <_Sign>[
      _Sign('01', 'Người thuê', '${app.tenants.length} hồ sơ · ${app.tenants.where((t) => t.kind == 'Doanh nghiệp').length} doanh nghiệp', Ic.users, Pal.orange, const TenantsPage()),
      _Sign('02', 'Bảng giá & ưu đãi', '${app.sizes.length} cỡ ngăn · 3 ưu đãi đang chạy', Ic.discount2, Pal.sky, const PricingPage()),
      _Sign('03', 'Dịch vụ & bán hàng', '${app.products.length} mặt hàng · ${app.products.where((x) => x.stock <= x.minStock).length} sắp hết', Ic.shoppingCart, Pal.mint, const ServicesPage()),
      _Sign('04', 'Bảo trì & an toàn', '${app.incidents.where((i) => !i.resolved).length} sự cố đang mở', Ic.tool, Pal.amber, const MaintenancePage()),
      _Sign('05', 'Nhân viên & ca', '${app.staff.length} nhân viên · ca ${app.shiftOpen ? 'đang mở' : 'đã đóng'}', Ic.idBadge, Pal.violet, const StaffPage()),
      _Sign('06', 'Chi phí & báo cáo', 'Lãi lỗ · lấp đầy · cọc · dự báo', Ic.reportMoney, Pal.red, const FinancePage()),
      _Sign('07', 'Hồ sơ cơ sở', '${app.siteName} · quy tắc vận hành', Ic.buildingWarehouse, Pal.steel, const SitePage()),
      _Sign('08', 'Việc cần làm', 'Checklist mở/đóng cửa · ghi chú nhanh', Ic.checklist, Pal.orangeHot, const TodoPage()),
    ];
    return Column(children: [
      YardHeader(
        kicker: 'Công cụ của cơ sở',
        title: 'Quản lý',
        actions: [HeaderBtn(Ic.search, () => Navigator.push(context, slide(const SearchPage())))],
        bottomPad: 20,
      ),
      Expanded(
        child: ListView.builder(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 24),
          itemCount: items.length + 1,
          itemBuilder: (_, i) {
            if (i == items.length) {
              return Padding(padding: const EdgeInsets.only(top: 6), child: Text('Mọi thao tác ghi tài khoản và thiết bị thực hiện.', textAlign: TextAlign.center, style: tx(13, c: p.ink3)));
            }
            return items[i].build(context);
          },
        ),
      ),
    ]);
  }
}

/// Wayfinding-sign row: stencil number block + title + stat line.
class _Sign {
  final String no, title, sub;
  final IconData icon;
  final Color color;
  final Widget page;
  _Sign(this.no, this.title, this.sub, this.icon, this.color, this.page);
  Widget build(BuildContext context) {
    final p = context.p;
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: GestureDetector(
        onTap: () => Navigator.push(context, slide(page)),
        child: Container(
          height: 78,
          decoration: BoxDecoration(color: p.card, borderRadius: BorderRadius.circular(18), border: Border.all(color: p.line)),
          clipBehavior: Clip.antiAlias,
          child: Row(children: [
            Container(
              width: 78,
              color: color,
              child: Stack(children: [
                Positioned(left: 8, top: 4, child: Text(no, style: tx(14, w: FontWeight.w800, c: Colors.white.withValues(alpha: .7), cond: true, ls: 1))),
                Center(child: Padding(padding: const EdgeInsets.only(top: 8), child: Icon(icon, size: 32, color: Colors.white))),
              ]),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: tx(22, w: FontWeight.w800, cond: true)),
                Text(sub, maxLines: 1, overflow: TextOverflow.ellipsis, style: tx(13.5, c: p.ink2)),
              ]),
            ),
            Icon(Ic.chevronRight, color: p.ink3),
            const SizedBox(width: 12),
          ]),
        ),
      ),
    );
  }
}

// ───────────────────────── Tenants ─────────────────────────

class TenantsPage extends StatefulWidget {
  const TenantsPage({super.key});
  @override
  State<TenantsPage> createState() => _TenantsPageState();
}

class _TenantsPageState extends State<TenantsPage> {
  String q = '';
  String kind = 'Tất cả';
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final list = app.tenants.where((t) => (kind == 'Tất cả' || t.kind == kind) && (q.isEmpty || noAccent('${t.name} ${t.phone}').contains(noAccent(q)))).toList();
    return SubPage(
      title: 'Người thuê',
      kicker: '${app.tenants.length} hồ sơ',
      actions: [HeaderBtn(Ic.userPlus, () => showYSheet(context, (c) => const _TenantForm()), filled: true)],
      headerChild: Container(
        height: 46,
        padding: const EdgeInsets.symmetric(horizontal: 14),
        decoration: BoxDecoration(color: Colors.white.withValues(alpha: .09), borderRadius: BorderRadius.circular(14), border: Border.all(color: Colors.white.withValues(alpha: .10))),
        child: Row(children: [
          const Icon(Ic.search, size: 20, color: Colors.white54),
          const SizedBox(width: 10),
          Expanded(child: TextField(onChanged: (v) => setState(() => q = v), style: tx(16, w: FontWeight.w600, c: Colors.white), cursorColor: Pal.orange, decoration: InputDecoration(border: InputBorder.none, isCollapsed: true, hintText: tr('Tên hoặc số điện thoại (không dấu cũng được)'), hintStyle: tx(15, c: Colors.white38)))),
        ]),
      ),
      body: Column(children: [
        const SizedBox(height: 12),
        Slats<String>(items: const ['Tất cả', 'Cá nhân', 'Doanh nghiệp', 'Sinh viên'], value: kind, label: (e) => e, scroll: true, onChanged: (v) => setState(() => kind = v)),
        Expanded(
          child: list.isEmpty
              ? const Center(child: Empty(Ic.users, 'Không tìm thấy', 'Thử từ khóa khác hoặc thêm người thuê mới.'))
              : ListView.builder(
                  padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
                  itemCount: list.length,
                  itemBuilder: (_, i) {
                    final t = list[i];
                    final cs = app.contracts.where((c) => c.tenantId == t.id && c.status != CStatus.ended).toList();
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Panel(
                        padding: const EdgeInsets.all(12),
                        onTap: () => showYSheet(context, (c) => TenantSheet(t.id), full: true),
                        child: Row(children: [
                          CircleAvatar(radius: 22, backgroundColor: p.orangeTint, child: Text(t.name.split(' ').last.substring(0, 1), style: tx(21, w: FontWeight.w800, c: Pal.orange, cond: true))),
                          const SizedBox(width: 12),
                          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(app.tname(t.id), maxLines: 1, overflow: TextOverflow.ellipsis, style: tx(16.5, w: FontWeight.w800)),
                            Text('${t.kind} · ${t.phone}', style: tx(13.5, c: p.ink2)),
                          ])),
                          if (cs.isNotEmpty) Wrap(spacing: 4, children: [for (final c in cs.take(2)) Plate(app.unitById(c.unitId)?.code ?? '', size: .8)]) else const Tag('Chưa thuê', Pal.steel),
                        ]),
                      ),
                    );
                  },
                ),
        ),
      ]),
    );
  }
}

class _TenantForm extends StatefulWidget {
  const _TenantForm();
  @override
  State<_TenantForm> createState() => _TenantFormState();
}

class _TenantFormState extends State<_TenantForm> {
  final name = TextEditingController();
  final phone = TextEditingController();
  final email = TextEditingController();
  String kind = 'Cá nhân';
  @override
  Widget build(BuildContext context) {
    return ListView(shrinkWrap: true, padding: const EdgeInsets.all(20), children: [
      Text('Người thuê mới', style: tx(26, w: FontWeight.w800, cond: true)),
      const SizedBox(height: 14),
      YField('Họ tên / doanh nghiệp', ctrl: name, icon: Ic.user),
      const SizedBox(height: 12),
      YField('Số điện thoại', ctrl: phone, icon: Ic.phone, type: TextInputType.phone),
      const SizedBox(height: 12),
      YField('Email (tùy chọn)', ctrl: email, icon: Ic.mail, type: TextInputType.emailAddress),
      const SizedBox(height: 12),
      Slats<String>(items: const ['Cá nhân', 'Doanh nghiệp', 'Sinh viên'], value: kind, label: (e) => e, onChanged: (v) => setState(() => kind = v)),
      const SizedBox(height: 8),
      Text('Không lưu số giấy tờ tùy thân và không ảnh.', style: tx(13, c: context.p.ink3)),
      const SizedBox(height: 16),
      YBtn('Lưu hồ sơ', onTap: () {
        if (name.text.trim().isEmpty || phone.text.trim().length < 9) {
          toast(context, 'Nhập tên và SĐT hợp lệ', error: true);
          return;
        }
        context.app.addTenant(name.text.trim(), phone.text.trim(), kind, email: email.text.trim());
        Navigator.pop(context);
        toast(context, 'Đã thêm người thuê');
      }),
    ]);
  }
}

class TenantSheet extends StatelessWidget {
  final String id;
  const TenantSheet(this.id, {super.key});
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final t = app.tenantOf(id);
    if (t == null) return const SizedBox(height: 80);
    final cs = app.contracts.where((c) => c.tenantId == id).toList();
    final paid = cs.fold(0, (a, c) => a + c.price * 3);
    return ListView(shrinkWrap: true, padding: EdgeInsets.fromLTRB(20, 16, 20, 20 + MediaQuery.paddingOf(context).bottom), children: [
      Row(children: [
        CircleAvatar(radius: 28, backgroundColor: p.orangeTint, child: Text(t.name.split(' ').last.substring(0, 1), style: tx(28, w: FontWeight.w800, c: Pal.orange, cond: true))),
        const SizedBox(width: 14),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(app.tname(id), style: tx(24, w: FontWeight.w800, cond: true)), Text('${t.kind} · ${t.phone}', style: tx(14.5, c: p.ink2))])),
      ]),
      if (t.tags.isNotEmpty) ...[const SizedBox(height: 10), Wrap(spacing: 8, children: [for (final g in t.tags) Tag(g, Pal.sky)])],
      const SizedBox(height: 16),
      Panel(
        child: Column(children: [
          KV('Số hợp đồng', '${cs.length}'),
          KV('Tổng tiền đã thu (ước tính)', money(paid)),
          KV('Nhóm doanh nghiệp', t.group ?? '—', last: true),
        ]),
      ),
      if (cs.isNotEmpty) ...[
        const Sect('Hợp đồng', pad: EdgeInsets.fromLTRB(0, 20, 0, 8)),
        Panel(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          child: Column(children: [
            for (var i = 0; i < cs.length; i++)
              Row1(
                leading: Plate(app.unitById(cs[i].unitId)?.code ?? '—', color: cs[i].status.color),
                icon: Ic.fileText,
                title: '${cs[i].id} · ${cs[i].status.label}',
                sub: 'Hết kỳ ${dmy(cs[i].end)}',
                last: i == cs.length - 1,
                onTap: () {
                  Navigator.pop(context);
                  Navigator.push(context, slide(ContractDetail(cs[i].id)));
                },
              ),
          ]),
        ),
      ],
      const SizedBox(height: 18),
      YBtn('Tạo hợp đồng mới', icon: Ic.fileText, onTap: () {
        Navigator.pop(context);
        Navigator.push(context, slide(NewContractPage(tenantId: id)));
      }),
      const SizedBox(height: 10),
      YBtn('Ẩn danh hồ sơ (sau khi trả ngăn)', ghost: true, small: true, color: Pal.red, onTap: cs.every((c) => c.status == CStatus.ended)
          ? () async {
              final ok = await confirmDialog(context, 'Ẩn danh hồ sơ?', 'Tên, SĐT, email sẽ bị xóa, số liệu tổng hợp được giữ lại.', ok: 'Ẩn danh', danger: true);
              if (!ok || !context.mounted) return;
              t.name = 'Đã ẩn danh';
              t.phone = '';
              t.email = '';
              app.touch();
              Navigator.pop(context);
            }
          : () => toast(context, 'Chỉ ẩn danh được sau khi người thuê đã trả ngăn', error: true)),
    ]);
  }
}

// ───────────────────────── Pricing ─────────────────────────

class PricingPage extends StatefulWidget {
  const PricingPage({super.key});
  @override
  State<PricingPage> createState() => _PricingPageState();
}

class _PricingPageState extends State<PricingPage> {
  final promos = [
    ['THANG1', 'Giảm 50% tháng đầu', true, 'Còn 12 lượt'],
    ['DAIHAN6', 'Tặng 1 kỳ khi thuê 6 tháng', true, 'Không giới hạn'],
    ['SINHVIEN', 'Giảm 10% cho sinh viên', false, 'Hết hạn 31/12'],
  ];
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final lVac = app.units.where((u) => u.sizeId == 'L' && u.status == UStatus.vacant).length;
    return SubPage(
      title: 'Giá & ưu đãi',
      kicker: 'Bảng giá niêm yết',
      body: ListView(padding: const EdgeInsets.all(20), children: [
        Panel(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          child: Column(children: [
            for (var i = 0; i < app.sizes.length; i++)
              Row1(
                leading: Container(width: 44, height: 44, alignment: Alignment.center, decoration: BoxDecoration(color: p.card2, borderRadius: BorderRadius.circular(12), border: Border.all(color: p.line)), child: Text(app.sizes[i].id, style: tx(24, w: FontWeight.w800, cond: true))),
                icon: Ic.tag,
                title: '${app.sizes[i].name} · ${m2s(app.sizes[i].m2)} m²',
                sub: '${app.sizes[i].wCm}×${app.sizes[i].lCm}×${app.sizes[i].hCm} cm',
                last: i == app.sizes.length - 1,
                trailing: GestureDetector(
                  onTap: () => showYSheet(context, (c) => _PriceEdit(app.sizes[i], (v) {
                    app.sizes[i] = UnitSize(app.sizes[i].id, app.sizes[i].name, app.sizes[i].wCm, app.sizes[i].lCm, app.sizes[i].hCm, v);
                    app.touch();
                  })),
                  child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [Text(moneyShort(app.sizes[i].priceMonth), style: tx(22, w: FontWeight.w800, c: Pal.orange, cond: true)), Text('/tháng · sửa', style: tx(12, c: p.ink3))]),
                ),
              ),
          ]),
        ),
        const Sect('Gợi ý giá theo mức lấp đầy', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: p.tint(Pal.amber), borderRadius: BorderRadius.circular(16)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [const Icon(Ic.bulb, color: Pal.amber, size: 22), const SizedBox(width: 8), Flexible(child: Text('Chỉ là gợi ý, giá hiện có không tự đổi', style: tx(14, w: FontWeight.w700, c: p.ink2)))]),
            const SizedBox(height: 8),
            Text(lVac >= 1 ? 'Cỡ Lớn đã trống $lVac ngăn, nhiều ngày. Cân nhắc giảm 5% giá niêm yết hoặc tặng nửa tháng.' : 'Mức lấp đầy các cỡ đang ổn.', style: tx(15, h: 1.35)),
            const SizedBox(height: 4),
            Text('Cỡ Vừa gần đầy (${app.units.where((u) => u.sizeId == 'M' && u.status == UStatus.vacant).length} trống): có thể tăng 3%.', style: tx(15, h: 1.35)),
          ]),
        ),
        const Sect('Ưu đãi & mã giảm giá', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
        for (final pr in promos)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Panel(
              padding: EdgeInsets.zero,
              child: IntrinsicHeight(
                child: Row(children: [
                  Container(
                    width: 100,
                    decoration: BoxDecoration(color: pr[2] == true ? Pal.orange : Pal.steel, borderRadius: const BorderRadius.horizontal(left: Radius.circular(17))),
                    alignment: Alignment.center,
                    padding: const EdgeInsets.all(6),
                    child: Text(pr[0] as String, textAlign: TextAlign.center, style: tx(18, w: FontWeight.w800, c: Colors.white, cond: true, ls: .5)),
                  ),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
                      child: Row(children: [
                        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(pr[1] as String, style: tx(15.5, w: FontWeight.w700, h: 1.2)), Text(pr[3] as String, style: tx(13, c: p.ink3))])),
                        Switch(value: pr[2] as bool, activeThumbColor: Colors.white, activeTrackColor: Pal.orange, onChanged: (v) => setState(() => pr[2] = v)),
                      ]),
                    ),
                  ),
                ]),
              ),
            ),
          ),
        const SizedBox(height: 6),
        YBtn('Tạo voucher một lần dùng', ghost: true, icon: Ic.ticket, onTap: () {
          final code = 'VC${(app.now.millisecondsSinceEpoch % 100000).toString().padLeft(5, '0')}';
          Clipboard.setData(ClipboardData(text: code));
          toast(context, 'Voucher $code (giảm 100.000 đ) đã sao chép');
        }),
      ]),
    );
  }
}

class _PriceEdit extends StatefulWidget {
  final UnitSize s;
  final ValueChanged<int> onSave;
  const _PriceEdit(this.s, this.onSave);
  @override
  State<_PriceEdit> createState() => _PriceEditState();
}

class _PriceEditState extends State<_PriceEdit> {
  late final c = TextEditingController(text: widget.s.priceMonth.toString());
  @override
  Widget build(BuildContext context) => ListView(shrinkWrap: true, padding: const EdgeInsets.all(20), children: [
        Text('Giá niêm yết cỡ ${widget.s.name}', style: tx(26, w: FontWeight.w800, cond: true)),
        const SizedBox(height: 14),
        YField('Giá mỗi tháng (đ)', ctrl: c, icon: Ic.currencyDong, type: TextInputType.number),
        const SizedBox(height: 16),
        YBtn('Lưu giá', onTap: () {
          final v = int.tryParse(c.text.replaceAll(RegExp(r'\D'), ''));
          if (v == null || v < 10000) {
            toast(context, 'Giá không hợp lệ', error: true);
            return;
          }
          widget.onSave(v);
          Navigator.pop(context);
        }),
      ]);
}

// ───────────────────────── Services & POS ─────────────────────────

class ServicesPage extends StatefulWidget {
  const ServicesPage({super.key});
  @override
  State<ServicesPage> createState() => _ServicesPageState();
}

class _ServicesPageState extends State<ServicesPage> {
  int tab = 0;
  final cart = <String, int>{};
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final total = cart.entries.fold(0, (a, e) => a + app.products.firstWhere((x) => x.id == e.key).price * e.value);
    return SubPage(
      title: 'Dịch vụ & bán hàng',
      kicker: 'Quầy',
      bottom: cart.isEmpty || tab != 1
          ? null
          : Row(children: [
              Expanded(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [Text('${cart.values.fold(0, (a, b) => a + b)} món', style: tx(13, c: p.ink3)), Text(money(total), style: tx(24, w: FontWeight.w800, c: Pal.orange, cond: true))])),
              YBtn('Thu tiền', full: false, icon: Ic.cash, onTap: () {
                for (final e in cart.entries) {
                  app.products.firstWhere((x) => x.id == e.key).stock -= e.value;
                }
                app.shiftCollected += total;
                cart.clear();
                app.touch();
                toast(context, 'Đã thu ${money(total)} và trừ kho');
                setState(() {});
              }),
            ]),
      body: Column(children: [
        const SizedBox(height: 14),
        Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: Slats<int>(items: const [0, 1, 2], value: tab, label: (e) => const ['Dịch vụ phụ', 'Bán tại quầy', 'Kho hàng'][e], onChanged: (v) => setState(() => tab = v))),
        Expanded(
          child: ListView(padding: const EdgeInsets.fromLTRB(20, 14, 20, 24), children: [
            if (tab == 0)
              Panel(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                child: Column(children: [
                  for (final s in const [
                    ['Bốc xếp, chuyển đồ đến ngăn', '150.000 đ / lượt', Ic.forklift],
                    ['Thuê xe đẩy', '20.000 đ / ngày', Ic.truckDelivery],
                    ['Thuê kệ sắt', '60.000 đ / kỳ', Ic.stack2],
                    ['Giữ chìa dự phòng', '30.000 đ / tháng', Ic.key],
                    ['Nhận bưu kiện hộ', '10.000 đ / kiện', Ic.box],
                  ])
                    Row1(icon: s[2] as IconData, color: Pal.mint, title: s[0] as String, sub: s[1] as String, last: s[0] == 'Nhận bưu kiện hộ', trailing: GestureDetector(onTap: () => toast(context, 'Đã ghi dịch vụ: ${s[0]}'), child: const Tag('Ghi thu', Pal.orange, solid: true))),
                ]),
              ),
            if (tab == 1)
              for (final pr in app.products)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Panel(
                    padding: const EdgeInsets.all(12),
                    child: Row(children: [
                      Container(width: 46, height: 46, decoration: BoxDecoration(color: p.tint(Pal.mint), borderRadius: BorderRadius.circular(13)), child: const Icon(Ic.box, color: Pal.mint)),
                      const SizedBox(width: 12),
                      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(pr.name, style: tx(15.5, w: FontWeight.w700, h: 1.15)), Text('${money(pr.price)} / ${pr.unit}', style: tx(13.5, c: p.ink2))])),
                      if ((cart[pr.id] ?? 0) > 0) ...[RoundBtn(Ic.minus, () => setState(() => cart[pr.id] = cart[pr.id]! - 1 <= 0 ? (cart..remove(pr.id)).length * 0 : cart[pr.id]! - 1), size: 34), SizedBox(width: 30, child: Center(child: Text('${cart[pr.id]}', style: tx(20, w: FontWeight.w800, cond: true))))],
                      RoundBtn(Ic.plus, () => setState(() {
                        if ((cart[pr.id] ?? 0) < pr.stock) cart[pr.id] = (cart[pr.id] ?? 0) + 1;
                      }), size: 34, color: p.orangeTint),
                    ]),
                  ),
                ),
            if (tab == 2) ...[
              Text('Sổ kho chỉ ghi thêm: nhập, bán, hao hụt, kiểm kho. Tồn là tổng các dòng.', style: tx(13.5, c: p.ink3, h: 1.35)),
              const SizedBox(height: 12),
              for (final pr in app.products)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Panel(
                    child: Column(children: [
                      Row(children: [
                        Expanded(child: Text(pr.name, style: tx(15.5, w: FontWeight.w700))),
                        Text('${pr.stock}', style: tx(28, w: FontWeight.w800, c: pr.stock <= pr.minStock ? Pal.red : p.ink, cond: true)),
                        Text(' ${pr.unit}', style: tx(13, c: p.ink3)),
                      ]),
                      const SizedBox(height: 8),
                      ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: clamp01(pr.stock / (pr.minStock * 4)), minHeight: 8, backgroundColor: p.line, valueColor: AlwaysStoppedAnimation(pr.stock <= pr.minStock ? Pal.red : Pal.mint))),
                      const SizedBox(height: 10),
                      Row(children: [
                        Text(pr.stock <= pr.minStock ? 'Dưới mức tối thiểu ${pr.minStock}' : 'Tối thiểu ${pr.minStock}', style: tx(13, w: FontWeight.w600, c: pr.stock <= pr.minStock ? Pal.red : p.ink3)),
                        const Spacer(),
                        GestureDetector(onTap: () { pr.stock += 20; app.touch(); toast(context, 'Nhập thêm 20 ${pr.unit}, thanh toán ngay'); }, child: const Tag('+ Nhập 20', Pal.sky)),
                      ]),
                    ]),
                  ),
                ),
              const SizedBox(height: 6),
              Text('Cần mua hôm nay: ${app.products.where((x) => x.stock <= x.minStock).map((x) => x.name).join(', ')}', style: tx(14.5, w: FontWeight.w600, c: p.ink2, h: 1.3)),
            ],
          ]),
        ),
      ]),
    );
  }
}

// ───────────────────────── Maintenance & safety ─────────────────────────

class MaintenancePage extends StatefulWidget {
  const MaintenancePage({super.key});
  @override
  State<MaintenancePage> createState() => _MaintenancePageState();
}

class _MaintenancePageState extends State<MaintenancePage> {
  final checks = <String, bool>{'Rò nước, ẩm mốc': true, 'Côn trùng, chuột': false, 'Mùi lạ': false, 'Cửa cuốn, ổ khóa chung': false, 'Đèn khu vực': true, 'Bình chữa cháy còn hạn': false, 'Lối thoát hiểm thông thoáng': true};
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    return SubPage(
      title: 'Bảo trì & an toàn',
      kicker: '${app.incidents.where((i) => !i.resolved).length} sự cố đang mở',
      actions: [HeaderBtn(Ic.plus, () => showYSheet(context, (c) => const _IncidentForm()), filled: true)],
      body: ListView(padding: const EdgeInsets.all(20), children: [
        const Sect('Sự cố', pad: EdgeInsets.fromLTRB(0, 0, 0, 10)),
        if (app.incidents.isEmpty) const Empty(Ic.shieldCheck, 'Chưa có sự cố', 'Ghi rò nước, côn trùng, cửa kẹt… bằng chữ để theo dõi.'),
        for (final i in app.incidents)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Panel(
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Container(width: 6, height: 52, decoration: BoxDecoration(color: i.resolved ? Pal.mint : Pal.red, borderRadius: BorderRadius.circular(3))),
                const SizedBox(width: 12),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [Plate(i.unitCode, size: .85, color: Pal.steel), const SizedBox(width: 8), Text(i.kind, style: tx(16.5, w: FontWeight.w800)), const Spacer(), Text(dm(i.at), style: tx(13, c: p.ink3))]),
                  const SizedBox(height: 4),
                  Text(i.text, style: tx(14.5, c: p.ink2, h: 1.3)),
                ])),
                const SizedBox(width: 8),
                GestureDetector(onTap: () { i.resolved = !i.resolved; app.touch(); }, child: Tag(i.resolved ? 'Đã xử lý' : 'Đang mở', i.resolved ? Pal.mint : Pal.red)),
              ]),
            ),
          ),
        const Sect('Kiểm tra định kỳ (checklist của bạn)', pad: EdgeInsets.fromLTRB(0, 20, 0, 10)),
        Panel(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
          child: Column(children: [
            for (final e in checks.entries)
              InkWell(
                onTap: () => setState(() => checks[e.key] = !e.value),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  child: Row(children: [
                    AnimatedContainer(duration: const Duration(milliseconds: 150), width: 24, height: 24, decoration: BoxDecoration(color: e.value ? Pal.mint : Colors.transparent, borderRadius: BorderRadius.circular(7), border: Border.all(color: e.value ? Pal.mint : p.ink3, width: 1.8)), child: e.value ? const Icon(Ic.check, size: 16, color: Colors.white) : null),
                    const SizedBox(width: 12),
                    Expanded(child: Text(e.key, style: tx(15.5, w: FontWeight.w600, c: e.value ? p.ink3 : p.ink))),
                  ]),
                ),
              ),
          ]),
        ),
        const Sect('Hạng mục cơ sở vật chất', pad: EdgeInsets.fromLTRB(0, 20, 0, 10)),
        Panel(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          child: Column(children: [
            for (final h in const [
              ['Cửa cuốn khu B', 'Bảo trì kế tiếp 12/01', Ic.door, Pal.mint],
              ['Mái tôn khu A', 'Xem xét thay · tuổi 11 năm', Ic.building, Pal.amber],
              ['Hệ thống điện', 'Đã kiểm 20 ngày trước', Ic.bolt, Pal.mint],
              ['Camera & đèn bảo vệ', 'Ghi tay: chưa kiểm tuần này', Ic.cameraOff, Pal.red],
            ])
              Row1(icon: h[2] as IconData, color: h[3] as Color, title: h[0] as String, sub: h[1] as String, last: h[0] == 'Camera & đèn bảo vệ'),
          ]),
        ),
        const SizedBox(height: 8),
        Text('App không kết nối camera và không lưu hình, chỉ ghi chữ ai đã kiểm tra khi nào.', style: tx(13, c: p.ink3, h: 1.35)),
      ]),
    );
  }
}

class _IncidentForm extends StatefulWidget {
  const _IncidentForm();
  @override
  State<_IncidentForm> createState() => _IncidentFormState();
}

class _IncidentFormState extends State<_IncidentForm> {
  String kind = 'Rò nước';
  final text = TextEditingController();
  final unit = TextEditingController();
  @override
  Widget build(BuildContext context) => ListView(shrinkWrap: true, padding: const EdgeInsets.all(20), children: [
        Text('Ghi sự cố', style: tx(26, w: FontWeight.w800, cond: true)),
        const SizedBox(height: 14),
        Slats<String>(items: const ['Rò nước', 'Côn trùng', 'Mất điện', 'Cửa kẹt', 'Nghi vào trái phép'], value: kind, scroll: true, label: (e) => e, onChanged: (v) => setState(() => kind = v)),
        const SizedBox(height: 14),
        YField('Ngăn liên quan', ctrl: unit, icon: Ic.lock, hint: 'Ví dụ A07'),
        const SizedBox(height: 12),
        YField('Mô tả bằng chữ', ctrl: text, lines: 3),
        const SizedBox(height: 16),
        YBtn('Lưu sự cố', onTap: () {
          if (text.text.trim().isEmpty) {
            toast(context, 'Nhập mô tả', error: true);
            return;
          }
          context.app.addIncident(kind, text.text.trim(), unit.text.trim().toUpperCase());
          Navigator.pop(context);
        }),
      ]);
}

// ───────────────────────── Staff & shift ─────────────────────────

class StaffPage extends StatelessWidget {
  const StaffPage({super.key});
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    const days = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
    return SubPage(
      title: 'Nhân viên & ca',
      kicker: '${app.staff.length} người · hồ sơ, không tài khoản',
      body: ListView(padding: const EdgeInsets.all(20), children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(gradient: const LinearGradient(colors: [Color(0xFF4A28B5), Color(0xFF1F1355)]), borderRadius: BorderRadius.circular(18)),
          child: Column(children: [
            Row(children: [
              Container(width: 42, height: 42, decoration: BoxDecoration(color: app.shiftOpen ? Pal.lime : Colors.white24, borderRadius: BorderRadius.circular(12)), child: Icon(Ic.clock, color: app.shiftOpen ? Colors.black : Colors.white)),
              const SizedBox(width: 12),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(app.shiftOpen ? 'Ca đang mở' : 'Chưa mở ca', style: tx(20, w: FontWeight.w800, c: Colors.white, cond: true)), Text(app.shiftOpen ? 'Đầu ca ${money(app.shiftOpenCash)} · thu ${money(app.shiftCollected)}' : 'Nhập tiền đầu ca để mở', style: tx(13.5, c: Colors.white60))])),
            ]),
            const SizedBox(height: 14),
            YBtn(app.shiftOpen ? 'Đếm tiền & đóng ca' : 'Mở ca mới', small: true, color: app.shiftOpen ? Colors.white.withValues(alpha: .12) : null, onTap: () => showYSheet(context, (c) => const _ShiftSheet())),
          ]),
        ),
        const Sect('Lịch tuần', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
        Panel(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
          child: Column(children: [
            Row(children: [const SizedBox(width: 74), for (final d in days) Expanded(child: Center(child: Text(d, style: tx(13, w: FontWeight.w800, c: p.ink3, cond: true))))]),
            const SizedBox(height: 6),
            for (var i = 0; i < app.staff.length; i++)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Row(children: [
                  SizedBox(width: 74, child: Text(app.staff[i].name.split(' ').last, style: tx(14, w: FontWeight.w700), maxLines: 1)),
                  for (var d = 0; d < 7; d++)
                    Expanded(
                      child: Container(
                        height: 22,
                        margin: const EdgeInsets.symmetric(horizontal: 2),
                        decoration: BoxDecoration(color: (d + i) % 7 == 6 ? p.line : [Pal.orange, Pal.sky, Pal.violet, Pal.mint, Pal.amber][i % 5].withValues(alpha: .85), borderRadius: BorderRadius.circular(6)),
                      ),
                    ),
                ]),
              ),
            const SizedBox(height: 4),
          ]),
        ),
        const Sect('Hồ sơ nhân viên', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
        Panel(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          child: Column(children: [
            for (var i = 0; i < app.staff.length; i++)
              Row1(
                icon: Ic.user,
                color: [Pal.orange, Pal.sky, Pal.violet, Pal.mint, Pal.amber][i % 5],
                title: app.staff[i].name,
                sub: '${app.staff[i].role} · ${app.staff[i].shift}',
                last: i == app.staff.length - 1,
                trailing: GestureDetector(onTap: () { Clipboard.setData(ClipboardData(text: app.staff[i].phone)); toast(context, 'Đã sao chép SĐT'); }, child: Icon(Ic.phone, size: 20, color: p.ink3)),
              ),
          ]),
        ),
      ]),
    );
  }
}

class _ShiftSheet extends StatefulWidget {
  const _ShiftSheet();
  @override
  State<_ShiftSheet> createState() => _ShiftSheetState();
}

class _ShiftSheetState extends State<_ShiftSheet> {
  final cash = TextEditingController();
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final expected = app.shiftOpenCash + (app.shiftCollected * .36).round();
    final counted = int.tryParse(cash.text.replaceAll(RegExp(r'\D'), ''));
    final diff = counted == null ? null : counted - expected;
    return ListView(shrinkWrap: true, padding: const EdgeInsets.all(20), children: [
      Text(app.shiftOpen ? 'Đóng ca' : 'Mở ca', style: tx(28, w: FontWeight.w800, cond: true)),
      const SizedBox(height: 14),
      if (app.shiftOpen)
        Panel(child: Column(children: [KV('Tiền đầu ca', money(app.shiftOpenCash)), KV('Thu tiền mặt trong ca', money((app.shiftCollected * .36).round())), KV('Sổ ghi trong két', money(expected), bold: true, last: true)])),
      const SizedBox(height: 12),
      YField(app.shiftOpen ? 'Tiền mặt đếm được' : 'Tiền đầu ca', ctrl: cash, icon: Ic.cash, type: TextInputType.number, onChanged: (_) => setState(() {})),
      if (diff != null && app.shiftOpen) ...[
        const SizedBox(height: 10),
        Tag(diff == 0 ? 'Khớp sổ' : diff > 0 ? 'Dư ${money(diff)}' : 'Thiếu ${money(-diff)}', diff == 0 ? Pal.mint : Pal.red),
      ],
      const SizedBox(height: 18),
      YBtn(app.shiftOpen ? 'Đóng ca' : 'Mở ca', onTap: () {
        if (app.shiftOpen) {
          app.shiftOpen = false;
        } else {
          app.shiftOpen = true;
          app.shiftOpenCash = counted ?? 2000000;
          app.shiftCollected = 0;
        }
        app.touch();
        Navigator.pop(context);
        toast(context, app.shiftOpen ? 'Đã mở ca mới' : 'Đã đóng ca');
      }),
      const SizedBox(height: 8),
      Text('Chênh lệch được ghi lại, không tự điều chỉnh sổ.', textAlign: TextAlign.center, style: tx(13, c: p.ink3)),
    ]);
  }
}

// ───────────────────────── Expenses & reports ─────────────────────────

class FinancePage extends StatefulWidget {
  const FinancePage({super.key});
  @override
  State<FinancePage> createState() => _FinancePageState();
}

class _FinancePageState extends State<FinancePage> {
  int tab = 0;
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final rev = app.revenueTotal(Period.m1);
    final exp = app.expenses.fold(0, (a, e) => a + e.amount);
    final profit = rev - exp;
    return SubPage(
      title: 'Chi phí & báo cáo',
      kicker: 'Tháng này',
      actions: [HeaderBtn(Ic.download, () => toast(context, 'Đã xuất báo cáo nội bộ (CSV)'))],
      body: Column(children: [
        const SizedBox(height: 14),
        Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: Slats<int>(items: const [0, 1, 2], value: tab, label: (e) => const ['Lãi lỗ', 'Chi phí', 'Báo cáo'][e], onChanged: (v) => setState(() => tab = v))),
        Expanded(
          child: ListView(padding: const EdgeInsets.fromLTRB(20, 14, 20, 24), children: [
            if (tab == 0) ...[
              Panel(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('LÃI TẠM TÍNH', style: tx(12.5, w: FontWeight.w800, c: p.ink3, ls: 1.1, cond: true)),
                  BigNum(moneyShort(profit), unit: 'đ', size: 50, color: profit >= 0 ? Pal.mint : Pal.red),
                  const SizedBox(height: 14),
                  _Flow('Doanh thu đã thu', rev, Pal.orange, rev),
                  const SizedBox(height: 10),
                  _Flow('Chi phí', exp, Pal.red, rev),
                ]),
              ),
              const Sect('Mục tiêu tháng', pad: EdgeInsets.fromLTRB(0, 20, 0, 10)),
              Panel(
                child: Column(children: [
                  Row(children: [Text('${(rev / app.monthGoal * 100).round()}%', style: tx(32, w: FontWeight.w800, c: Pal.orange, cond: true)), const Spacer(), Text('${moneyShort(rev)} / ${moneyShort(app.monthGoal)}', style: tx(15, w: FontWeight.w700, c: p.ink2))]),
                  const SizedBox(height: 8),
                  ClipRRect(borderRadius: BorderRadius.circular(6), child: LinearProgressIndicator(value: clamp01(rev / app.monthGoal), minHeight: 12, backgroundColor: p.line, valueColor: const AlwaysStoppedAnimation(Pal.orange))),
                  const SizedBox(height: 8),
                  Text('Điểm hòa vốn tháng: ${moneyShort(exp)} đ', style: tx(13.5, c: p.ink3)),
                ]),
              ),
              const Sect('Hai khoản báo riêng', pad: EdgeInsets.fromLTRB(0, 20, 0, 10)),
              Panel(
                child: Column(children: [
                  KV('Cọc đang giữ (không phải doanh thu)', money(app.depositHeld)),
                  KV('Tiền thuê đã thu cho kỳ chưa hết', money(app.prepaidLiability), last: true),
                ]),
              ),
              const SizedBox(height: 8),
              Text('Hai khoản này là nghĩa vụ của cơ sở, không cộng vào doanh thu kỳ sau.', style: tx(13, c: p.ink3, h: 1.35)),
            ],
            if (tab == 1) ...[
              YBtn('Thêm chi phí', icon: Ic.plus, small: true, onTap: () => showYSheet(context, (c) => const _ExpenseForm())),
              const SizedBox(height: 14),
              Panel(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                child: Column(children: [
                  for (var i = 0; i < app.expenses.length; i++)
                    Row1(
                      icon: switch (app.expenses[i].cat) { 'Điện nước' => Ic.bolt, 'Lương' => Ic.users, 'Bảo trì' => Ic.tool, 'Quảng cáo' => Ic.sparkles, _ => Ic.building },
                      color: [Pal.amber, Pal.violet, Pal.sky, Pal.orange, Pal.steel][i % 5],
                      title: app.expenses[i].title,
                      sub: '${app.expenses[i].cat} · ${dm(app.expenses[i].at)}',
                      last: i == app.expenses.length - 1,
                      trailing: Text('-${moneyShort(app.expenses[i].amount)}', style: tx(18, w: FontWeight.w800, c: Pal.red, cond: true)),
                    ),
                ]),
              ),
            ],
            if (tab == 2) ...[
              Panel(
                child: Row(children: [
                  Donut(
                    size: 108,
                    thick: 18,
                    slices: [for (final e in <String, double>{'Điện nước': 4.12, 'Lương': 21.5, 'Bảo trì': 1.35, 'Quảng cáo': 1.8, 'Mặt bằng': 18}.entries.toList().asMap().entries) DonutSlice(e.value.value, [Pal.amber, Pal.violet, Pal.sky, Pal.orange, Pal.steel][e.key])],
                    center: Text('Chi phí', style: tx(14, w: FontWeight.w700, c: p.ink3)),
                  ),
                  const SizedBox(width: 16),
                  Expanded(child: Column(children: [
                    for (final e in const [['Mặt bằng', Pal.steel], ['Lương', Pal.violet], ['Điện nước', Pal.amber], ['Quảng cáo', Pal.orange], ['Bảo trì', Pal.sky]])
                      Padding(padding: const EdgeInsets.symmetric(vertical: 3), child: Row(children: [Container(width: 10, height: 10, decoration: BoxDecoration(color: e[1] as Color, borderRadius: BorderRadius.circular(3))), const SizedBox(width: 8), Text(e[0] as String, style: tx(14, w: FontWeight.w600, c: p.ink2))])),
                  ])),
                ]),
              ),
              const Sect('Dự báo lấp đầy (ước tính)', pad: EdgeInsets.fromLTRB(0, 20, 0, 10)),
              Panel(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  SizedBox(
                    height: 110,
                    child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                      for (var i = 0; i < 6; i++)
                        Expanded(child: Column(mainAxisAlignment: MainAxisAlignment.end, children: [
                          Text('${[68, 72, 70, 75, 78, 76][i]}%', style: tx(12, w: FontWeight.w700, c: p.ink3)),
                          const SizedBox(height: 4),
                          Container(height: 80.0 * [68, 72, 70, 75, 78, 76][i] / 100, margin: const EdgeInsets.symmetric(horizontal: 5), decoration: BoxDecoration(color: p.orangeTint, border: Border.all(color: Pal.orange, width: 1.6), borderRadius: const BorderRadius.vertical(top: Radius.circular(6)))),
                        ])),
                    ]),
                  ),
                  const SizedBox(height: 8),
                  Text('Dựa trên các hợp đồng sắp hết, tỷ lệ gia hạn trước đây và người đang chờ. Chỉ là ước tính.', style: tx(13, c: p.ink3, h: 1.3)),
                ]),
              ),
              const Sect('Báo cáo khác', pad: EdgeInsets.fromLTRB(0, 20, 0, 10)),
              Panel(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                child: Column(children: [
                  for (final r in const [['Báo cáo lấp đầy theo cỡ & khu', Ic.chartBar], ['Giữ chân & gia hạn', Ic.refresh], ['Cọc: giữ, hoàn, trừ hư hại', Ic.coins], ['Hết kỳ & ân hạn', Ic.hourglass], ['Sự cố & khiếu nại', Ic.alertTriangle]])
                    Row1(icon: r[1] as IconData, color: Pal.orange, title: r[0] as String, last: r[0] == 'Sự cố & khiếu nại', onTap: () => toast(context, 'Mở: ${r[0]}')),
                ]),
              ),
            ],
          ]),
        ),
      ]),
    );
  }
}

class _Flow extends StatelessWidget {
  final String l;
  final int v, max;
  final Color c;
  const _Flow(this.l, this.v, this.c, this.max);
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [Text(l, style: tx(14, w: FontWeight.w600, c: p.ink2)), const Spacer(), Text(money(v), style: tx(15, w: FontWeight.w800))]),
      const SizedBox(height: 5),
      ClipRRect(borderRadius: BorderRadius.circular(5), child: LinearProgressIndicator(value: clamp01(v / max), minHeight: 10, backgroundColor: p.line, valueColor: AlwaysStoppedAnimation(c))),
    ]);
  }
}

class _ExpenseForm extends StatefulWidget {
  const _ExpenseForm();
  @override
  State<_ExpenseForm> createState() => _ExpenseFormState();
}

class _ExpenseFormState extends State<_ExpenseForm> {
  final title = TextEditingController();
  final amount = TextEditingController();
  String cat = 'Điện nước';
  @override
  Widget build(BuildContext context) => ListView(shrinkWrap: true, padding: const EdgeInsets.all(20), children: [
        Text('Thêm chi phí', style: tx(26, w: FontWeight.w800, cond: true)),
        const SizedBox(height: 14),
        YField('Nội dung', ctrl: title, icon: Ic.notes),
        const SizedBox(height: 12),
        YField('Số tiền (đ)', ctrl: amount, icon: Ic.currencyDong, type: TextInputType.number),
        const SizedBox(height: 12),
        Slats<String>(items: const ['Điện nước', 'Lương', 'Bảo trì', 'Quảng cáo', 'Mặt bằng'], value: cat, scroll: true, label: (e) => e, onChanged: (v) => setState(() => cat = v)),
        const SizedBox(height: 16),
        YBtn('Lưu chi phí', onTap: () {
          final v = int.tryParse(amount.text.replaceAll(RegExp(r'\D'), ''));
          if (title.text.trim().isEmpty || v == null || v <= 0) {
            toast(context, 'Nhập nội dung và số tiền', error: true);
            return;
          }
          context.app.addExpense(title.text.trim(), cat, v);
          Navigator.pop(context);
        }),
      ]);
}

// ───────────────────────── Site profile ─────────────────────────

class SitePage extends StatelessWidget {
  const SitePage({super.key});
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    Widget step(String l, int v, ValueChanged<int> on, String unit) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 7),
          child: Row(children: [
            Expanded(child: Text(l, style: tx(15.5, w: FontWeight.w600))),
            RoundBtn(Ic.minus, () => on(v - 1), size: 36),
            SizedBox(width: 62, child: Center(child: Text('$v $unit', style: tx(18, w: FontWeight.w800, cond: true)))),
            RoundBtn(Ic.plus, () => on(v + 1), size: 36),
          ]),
        );
    return SubPage(
      title: 'Hồ sơ cơ sở',
      kicker: app.siteName,
      body: ListView(padding: const EdgeInsets.all(20), children: [
        Panel(
          onTap: () => Navigator.push(context, slide(const SetupEditPage())),
          child: Row(children: [
            Container(width: 52, height: 52, decoration: BoxDecoration(color: Pal.orange, borderRadius: BorderRadius.circular(15)), child: const Icon(Ic.buildingWarehouse, color: Colors.white, size: 28)),
            const SizedBox(width: 14),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(app.siteName, style: tx(22, w: FontWeight.w800, cond: true)), Text(app.siteAddr, maxLines: 2, style: tx(13.5, c: p.ink2)), Text('${app.hours} · ${m2s(app.totalM2)} m²', style: tx(13.5, c: p.ink3))])),
            Icon(Ic.chevronRight, color: p.ink3),
          ]),
        ),
        const Sect('Quy tắc vận hành', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
        Panel(
          child: Column(children: [
            step('Ngày ân hạn sau hết kỳ', app.graceDays, (v) { app.graceDays = v.clamp(0, 30); app.touch(); }, 'ngày'),
            Divider(color: p.line, height: 8),
            step('Giữ chỗ tối đa', app.holdDays, (v) { app.holdDays = v.clamp(1, 14); app.touch(); }, 'ngày'),
            Divider(color: p.line, height: 8),
            step('Phí gia hạn muộn', app.lateFeePct, (v) { app.lateFeePct = v.clamp(0, 30); app.touch(); }, '%'),
          ]),
        ),
        const Sect('Chuyển khoản', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
        Panel(child: Column(children: [KV('Ngân hàng', 'Vietcombank'), KV('Số tài khoản', '0071 0004 8821'), KV('Chủ tài khoản', app.userName.toUpperCase(), last: true)])),
        const Sect('Chính sách soạn một lần', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
        Panel(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          child: Column(children: [
            for (final r in const ['Trả ngăn sớm', 'Hoàn cọc', 'Hết kỳ & ân hạn', 'Hàng cấm & nguy hiểm', 'Trách nhiệm với đồ trong ngăn'])
              Row1(icon: Ic.fileText, color: Pal.sky, title: r, last: r.startsWith('Trách'), onTap: () => toast(context, 'Mở bản soạn: $r')),
          ]),
        ),
        const SizedBox(height: 10),
        Text('Mình không phải luật sư: hãy hỏi chuyên gia về trách nhiệm với đồ trong ngăn và xử lý đồ bỏ lại.', style: tx(13, c: p.ink3, h: 1.35)),
      ]),
    );
  }
}

class SetupEditPage extends StatefulWidget {
  const SetupEditPage({super.key});
  @override
  State<SetupEditPage> createState() => _SetupEditPageState();
}

class _SetupEditPageState extends State<SetupEditPage> {
  late final name = TextEditingController(text: context.app.siteName);
  late final addr = TextEditingController(text: context.app.siteAddr);
  late final phone = TextEditingController(text: context.app.sitePhone);
  late final hours = TextEditingController(text: context.app.hours);
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    return SubPage(
      title: 'Sửa hồ sơ',
      kicker: 'Cơ sở',
      body: ListView(padding: const EdgeInsets.all(20), children: [
        YField('Tên cơ sở', ctrl: name, icon: Ic.buildingWarehouse),
        const SizedBox(height: 14),
        YField('Địa chỉ', ctrl: addr, icon: Ic.mapPin),
        const SizedBox(height: 14),
        YField('Số điện thoại', ctrl: phone, icon: Ic.phone),
        const SizedBox(height: 14),
        YField('Giờ mở cửa', ctrl: hours, icon: Ic.clock),
      ]),
      bottom: YBtn('Lưu', onTap: () {
        app.siteName = name.text.trim().isEmpty ? app.siteName : name.text.trim();
        app.siteAddr = addr.text.trim();
        app.sitePhone = phone.text.trim();
        app.hours = hours.text.trim();
        app.touch();
        Navigator.pop(context);
        toast(context, 'Đã lưu hồ sơ cơ sở');
      }),
    );
  }
}

// ───────────────────────── To-do ─────────────────────────

class TodoPage extends StatefulWidget {
  const TodoPage({super.key});
  @override
  State<TodoPage> createState() => _TodoPageState();
}

class _TodoPageState extends State<TodoPage> {
  final open = {'Mở cổng, bật đèn khu A và B': true, 'Kiểm tra cửa cuốn và ổ khóa chung': true, 'Ghi nhận ca và tiền đầu ca': true};
  final close = {'Rà khu vực, tắt đèn': false, 'Khóa cổng, ghi giờ': false, 'Chốt ca và đếm tiền mặt': false};
  final notes = <String>['Gọi anh Quốc Bảo xác nhận lịch xem 14:30', 'Đặt thêm 100 thùng carton'];
  final note = TextEditingController();
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    Widget list(Map<String, bool> m) => Panel(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          child: Column(children: [
            for (final e in m.entries)
              InkWell(
                onTap: () => setState(() => m[e.key] = !e.value),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 11),
                  child: Row(children: [
                    AnimatedContainer(duration: const Duration(milliseconds: 150), width: 24, height: 24, decoration: BoxDecoration(color: e.value ? Pal.orange : Colors.transparent, borderRadius: BorderRadius.circular(7), border: Border.all(color: e.value ? Pal.orange : p.ink3, width: 1.8)), child: e.value ? const Icon(Ic.check, size: 16, color: Colors.white) : null),
                    const SizedBox(width: 12),
                    Expanded(child: Text(e.key, style: tx(15.5, w: FontWeight.w600, c: e.value ? p.ink3 : p.ink).copyWith(decoration: e.value ? TextDecoration.lineThrough : null))),
                  ]),
                ),
              ),
          ]),
        );
    const startTitles = ['Đổi mật khẩu', 'Hồ sơ cơ sở', 'Thông tin nhận chuyển khoản', 'Khu, dãy và các ngăn', 'Bảng giá', 'Quy tắc ân hạn', 'Nhân viên'];
    return SubPage(
      title: 'Việc cần làm',
      kicker: 'Checklist của bạn',
      body: ListView(padding: const EdgeInsets.all(20), children: [
        Panel(
          color: p.orangeTint,
          border: Border.all(color: Pal.orange.withValues(alpha: .4)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [Text('Khởi động cơ sở', style: tx(20, w: FontWeight.w800, cond: true)), const Spacer(), Text('${app.startChecks.where((e) => e).length}/${startTitles.length}', style: tx(16, w: FontWeight.w800, c: Pal.orange))]),
            const SizedBox(height: 8),
            ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: app.startChecks.where((e) => e).length / startTitles.length, minHeight: 8, backgroundColor: Colors.white.withValues(alpha: .6), valueColor: const AlwaysStoppedAnimation(Pal.orange))),
            const SizedBox(height: 6),
            for (var i = 0; i < startTitles.length; i++)
              InkWell(
                onTap: () { app.startChecks[i] = !app.startChecks[i]; app.touch(); },
                child: Padding(padding: const EdgeInsets.symmetric(vertical: 7), child: Row(children: [Icon(app.startChecks[i] ? Ic.circleCheck : Ic.circleDashed, size: 22, color: app.startChecks[i] ? Pal.mint : p.ink3), const SizedBox(width: 10), Text(startTitles[i], style: tx(15, w: FontWeight.w600))])),
              ),
          ]),
        ),
        const Sect('Mở cửa', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
        list(open),
        const Sect('Đóng cửa', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
        list(close),
        const Sect('Ghi chú nhanh', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
        for (final n in notes) Padding(padding: const EdgeInsets.only(bottom: 8), child: Panel(padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12), child: Row(children: [Icon(Ic.notes, size: 18, color: p.ink3), const SizedBox(width: 10), Expanded(child: Text(n, style: tx(15, h: 1.3)))]))),
        Row(children: [
          Expanded(child: TextField(controller: note, style: tx(16, w: FontWeight.w600), decoration: InputDecoration(hintText: tr('Thêm ghi chú…'), hintStyle: tx(15, c: p.ink3), filled: true, fillColor: p.card2, contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13), border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: p.line)), enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: p.line)), focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: Pal.orange, width: 1.8))))),
          const SizedBox(width: 10),
          RoundBtn(Ic.plus, () {
            if (note.text.trim().isEmpty) return;
            setState(() => notes.add(note.text.trim()));
            note.clear();
          }, size: 50, color: p.orangeTint),
        ]),
      ]),
    );
  }
}

// ───────────────────────── Global search ─────────────────────────

class SearchPage extends StatefulWidget {
  const SearchPage({super.key});
  @override
  State<SearchPage> createState() => _SearchPageState();
}

class _SearchPageState extends State<SearchPage> {
  String q = '';
  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final k = noAccent(q.trim());
    final units = k.isEmpty ? <Unit>[] : app.units.where((u) => noAccent(u.code).contains(k)).toList();
    final tenants = k.isEmpty ? <Tenant>[] : app.tenants.where((t) => noAccent('${t.name} ${t.phone}').contains(k)).toList();
    final cons = k.isEmpty ? <Contract>[] : app.contracts.where((c) => noAccent('${c.id} ${app.tenantOf(c.tenantId)?.name}').contains(k)).toList();
    final prods = k.isEmpty ? <Product>[] : app.products.where((x) => noAccent(x.name).contains(k)).toList();
    final none = k.isNotEmpty && units.isEmpty && tenants.isEmpty && cons.isEmpty && prods.isEmpty;
    return SubPage(
      title: 'Tìm kiếm',
      kicker: 'Ngăn · người thuê · hợp đồng · hàng bán',
      headerChild: Container(
        height: 48,
        padding: const EdgeInsets.symmetric(horizontal: 14),
        decoration: BoxDecoration(color: Colors.white.withValues(alpha: .12), borderRadius: BorderRadius.circular(14), border: Border.all(color: Pal.orange.withValues(alpha: .7), width: 1.5)),
        child: Row(children: [
          const Icon(Ic.search, size: 20, color: Colors.white70),
          const SizedBox(width: 10),
          Expanded(child: TextField(autofocus: true, onChanged: (v) => setState(() => q = v), style: tx(17, w: FontWeight.w600, c: Colors.white), cursorColor: Pal.orange, decoration: InputDecoration(border: InputBorder.none, isCollapsed: true, hintText: tr('Gõ không dấu cũng tìm được'), hintStyle: tx(16, c: Colors.white38)))),
        ]),
      ),
      body: ListView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 24), children: [
        if (k.isEmpty) const Empty(Ic.search, 'Tìm nhanh', 'Nhập mã ngăn (A07), tên, số điện thoại, mã hợp đồng hoặc tên hàng.'),
        if (none) const Empty(Ic.search, 'Không có kết quả', 'Thử từ khóa ngắn hơn.'),
        if (units.isNotEmpty) ...[
          const Sect('Ngăn', pad: EdgeInsets.fromLTRB(0, 14, 0, 8)),
          Panel(padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4), child: Column(children: [for (var i = 0; i < units.length.clamp(0, 6); i++) Row1(leading: Plate(units[i].code, color: units[i].status.color), icon: Ic.lock, title: units[i].status.label, sub: '${m2s(app.m2(units[i]))} m² · ${units[i].kind}', last: i == units.length.clamp(0, 6) - 1, onTap: () => showUnitSheet(context, units[i]))])),
        ],
        if (tenants.isNotEmpty) ...[
          const Sect('Người thuê', pad: EdgeInsets.fromLTRB(0, 14, 0, 8)),
          Panel(padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4), child: Column(children: [for (var i = 0; i < tenants.length; i++) Row1(icon: Ic.user, color: Pal.sky, title: tenants[i].name, sub: tenants[i].phone, last: i == tenants.length - 1, onTap: () => showYSheet(context, (c) => TenantSheet(tenants[i].id), full: true))])),
        ],
        if (cons.isNotEmpty) ...[
          const Sect('Hợp đồng', pad: EdgeInsets.fromLTRB(0, 14, 0, 8)),
          Panel(padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4), child: Column(children: [for (var i = 0; i < cons.length; i++) Row1(icon: Ic.fileText, color: Pal.orange, title: '${cons[i].id} · ${app.tname(cons[i].tenantId)}', sub: cons[i].status.label, last: i == cons.length - 1, onTap: () => Navigator.push(context, slide(ContractDetail(cons[i].id))))])),
        ],
        if (prods.isNotEmpty) ...[
          const Sect('Hàng bán', pad: EdgeInsets.fromLTRB(0, 14, 0, 8)),
          Panel(padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4), child: Column(children: [for (var i = 0; i < prods.length; i++) Row1(icon: Ic.box, color: Pal.mint, title: prods[i].name, sub: 'Tồn ${prods[i].stock} ${prods[i].unit}', last: i == prods.length - 1)])),
        ],
      ]),
    );
  }
}
