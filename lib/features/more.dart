import 'package:flutter/material.dart' hide Text;
import '../core/tr.dart';
import '../core/icons.dart';
import '../core/theme.dart';
import '../core/ui.dart';
import '../data/state.dart';
import 'account.dart';
import 'contracts.dart';
import 'manage.dart';
import '../core/logo.dart';

/// "More" tab: profile, every facility tool as a gradient tile, then app settings.
class MoreTab extends StatelessWidget {
  const MoreTab({super.key});

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final tiles = <_Tile>[
      _Tile('Người thuê', '${app.tenants.length} hồ sơ', Ic.users, Pal.orange, const TenantsPage()),
      _Tile('Giá & ưu đãi', '${app.sizes.length} cỡ ngăn', Ic.discount2, Pal.sky, const PricingPage()),
      _Tile('Bán hàng & dịch vụ', '${app.products.where((x) => x.stock <= x.minStock).length} mặt hàng sắp hết', Ic.shoppingCart, Pal.mint, const ServicesPage()),
      _Tile('Bảo trì & an toàn', '${app.incidents.where((i) => !i.resolved).length} sự cố đang mở', Ic.tool, Pal.amber, const MaintenancePage()),
      _Tile('Nhân viên & ca', 'Ca ${app.shiftOpen ? 'đang mở' : 'đã đóng'}', Ic.idBadge, Pal.violet, const StaffPage()),
      _Tile('Chi phí & báo cáo', 'Lãi lỗ, dự báo', Ic.reportMoney, Pal.red, const FinancePage()),
      _Tile('Nhật ký ra vào', 'Ai đang ở trong kho', Ic.doorEnter, Pal.sky, const AccessLogPage()),
      _Tile('Việc cần làm', 'Checklist & ghi chú', Ic.checklist, Pal.orangeHot, const TodoPage()),
      _Tile('Hồ sơ cơ sở', app.siteName, Ic.buildingWarehouse, Pal.steel, const SitePage()),
      _Tile('Tìm kiếm', 'Ngăn, người thuê, hợp đồng', Ic.search, Pal.pink, const SearchPage()),
    ];
    return Column(children: [
      YardHeader(
        kicker: 'Công cụ và cài đặt',
        title: 'Thêm​',
        actions: [HeaderBtn(Ic.search, () => Navigator.push(context, slide(const SearchPage())))],
        bottomPad: 20,
      ),
      Expanded(
        child: ListView(padding: const EdgeInsets.fromLTRB(20, 18, 20, 28), children: [
          // profile
          Panel(
            onTap: () => Navigator.push(context, slide(const Scaffold(body: AccountTab(pushed: true)))),
            child: Row(children: [
              Container(
                width: 54,
                height: 54,
                alignment: Alignment.center,
                decoration: BoxDecoration(gradient: Pal.gOrange, borderRadius: BorderRadius.circular(18)),
                child: Text(app.userName.split(' ').last.substring(0, 1), style: tx(30, w: FontWeight.w800, c: Colors.white, cond: true)),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(app.userName, maxLines: 1, overflow: TextOverflow.ellipsis, style: tx(18, w: FontWeight.w700)),
                  Text(app.email, maxLines: 1, overflow: TextOverflow.ellipsis, style: tx(14, c: p.ink2)),
                  const SizedBox(height: 2),
                  Text(app.siteName, style: tx(13, w: FontWeight.w600, c: Pal.orange)),
                ]),
              ),
              Icon(Ic.chevronRight, color: p.ink3),
            ]),
          ),
          const Sect('Quản lý kho'),
          LayoutBuilder(builder: (context, bc) {
            const gap = 12.0;
            final w = (bc.maxWidth - gap) / 2;
            return Wrap(spacing: gap, runSpacing: gap, children: [for (final t in tiles) SizedBox(width: w, child: t.build(context))]);
          }),
          const Sect('Cài đặt nhanh'),
          Panel(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Chế độ màu', style: tx(14, w: FontWeight.w600, c: p.ink2)),
              const SizedBox(height: 8),
              Slats<ThemeMode>(
                items: const [ThemeMode.light, ThemeMode.dark, ThemeMode.system],
                value: app.themeMode,
                label: (e) => switch (e) { ThemeMode.light => 'Sáng', ThemeMode.dark => 'Tối', _ => 'Theo máy' },
                onChanged: app.setTheme,
              ),
              const SizedBox(height: 14),
              Text('Ngôn ngữ', style: tx(14, w: FontWeight.w600, c: p.ink2)),
              const SizedBox(height: 8),
              Slats<String>(items: const ['vi', 'en'], value: app.lang, label: (e) => e == 'vi' ? 'Tiếng Việt' : 'English', onChanged: (v) {
                app.lang = v;
                app.touch();
              }),
            ]),
          ),
          const SizedBox(height: 12),
          Panel(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            child: Column(children: [
              Row1(icon: Ic.userCircle, color: Pal.orange, title: 'Tài khoản và bảo mật', sub: 'Hồ sơ, mật khẩu, thiết bị, xuất dữ liệu', onTap: () => Navigator.push(context, slide(const Scaffold(body: AccountTab(pushed: true))))),
              Row1(icon: Ic.lifebuoy, color: Pal.sky, title: 'Hỗ trợ và hướng dẫn', sub: 'Câu hỏi thường gặp, liên hệ', onTap: () => showYSheet(context, (c) => const _HelpSheet())),
              Row1(icon: Ic.shieldLock, color: Pal.mint, title: 'Chính sách và quyền riêng tư', sub: 'Dữ liệu được dùng và bảo vệ thế nào', onTap: () => Navigator.push(context, slide(const PrivacyPage()))),
              Row1(icon: Ic.infoCircle, color: Pal.violet, title: 'Về LockerYard', sub: 'Phiên bản 1.0.0', last: true, onTap: () => showYSheet(context, (c) => const _AboutSheet())),
            ]),
          ),
          const SizedBox(height: 14),
          YBtn('Đăng xuất', ghost: true, color: Pal.red, icon: Ic.doorExit, onTap: () async {
            final ok = await confirmDialog(context, 'Đăng xuất?', 'Phiên làm việc sẽ kết thúc trên máy này.', ok: 'Đăng xuất');
            if (ok) app.signOut();
          }),
        ]),
      ),
    ]);
  }
}

class _Tile {
  final String title, sub;
  final IconData icon;
  final Color color;
  final Widget page;
  _Tile(this.title, this.sub, this.icon, this.color, this.page);
  Widget build(BuildContext context) {
    return Reveal(
      child: Pressable(
        child: GestureDetector(
          onTap: () => Navigator.push(context, slide(page)),
          child: Container(
            height: 128,
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color.lerp(color, Colors.white, .22)!, Color.lerp(color, Colors.black, .18)!]),
              borderRadius: BorderRadius.circular(22),
              boxShadow: [BoxShadow(color: color.withValues(alpha: .32), blurRadius: 16, offset: const Offset(0, 8))],
            ),
            child: Stack(children: [
              Positioned(right: -18, top: -18, child: Container(width: 70, height: 70, decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: .13)))),
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Container(width: 40, height: 40, decoration: BoxDecoration(color: Colors.white.withValues(alpha: .22), borderRadius: BorderRadius.circular(13)), child: Icon(icon, size: 22, color: Colors.white)),
                const Spacer(),
                Text(title, maxLines: 2, overflow: TextOverflow.ellipsis, style: tx(16.5, w: FontWeight.w700, c: Colors.white, h: 1.1)),
                const SizedBox(height: 2),
                Text(sub, maxLines: 1, overflow: TextOverflow.ellipsis, style: tx(12.5, c: Colors.white.withValues(alpha: .88))),
              ]),
            ]),
          ),
        ),
      ),
    );
  }
}

class _HelpSheet extends StatelessWidget {
  const _HelpSheet();
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    const faq = [
      ('Hợp đồng bắt đầu có hiệu lực khi nào?', 'Khi đã thu đủ kỳ đầu và tiền cọc. Trước đó hợp đồng ở trạng thái nháp.'),
      ('Ân hạn là gì?', 'Là số ngày sau khi hết hạn để liên hệ người thuê. App chỉ ghi nhận từng bước, không tự khóa ngăn.'),
      ('Tiền cọc có tính vào doanh thu không?', 'Không. Cọc được giữ riêng và hoàn lại khi trả ngăn, trừ phần hư hại nếu có.'),
      ('Gộp hai ngăn thế nào?', 'Vào Sơ đồ, bấm biểu tượng lớp, chọn hai ngăn trống liền kề cùng cỡ rồi bấm Gộp.'),
    ];
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Hỗ trợ và hướng dẫn', style: tx(22, w: FontWeight.w700)),
        const SizedBox(height: 12),
        for (final f in faq)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(f.$1, style: tx(15.5, w: FontWeight.w700)),
              const SizedBox(height: 2),
              Text(f.$2, style: tx(14.5, c: p.ink2, h: 1.35)),
            ]),
          ),
        const SizedBox(height: 4),
        YBtn('Liên hệ hỗ trợ: support@lockeryard.vn', icon: Ic.messageCircle, onTap: () {
          Navigator.pop(context);
          toast(context, 'Đã sao chép email hỗ trợ');
        }),
      ]),
    );
  }
}

class _AboutSheet extends StatelessWidget {
  const _AboutSheet();
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 4, 20, 28),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Logo(size: 76),
        const SizedBox(height: 12),
        Text('LockerYard', style: tx(26, w: FontWeight.w800, cond: true)),
        Text('Phiên bản 1.0.0', style: tx(14, c: p.ink2)),
        const SizedBox(height: 12),
        Text('Ứng dụng quản lý kho cho thuê tự quản: sơ đồ ngăn, hợp đồng thu trước, doanh thu mỗi ngày.', textAlign: TextAlign.center, style: tx(14.5, c: p.ink2, h: 1.4)),
        const SizedBox(height: 8),
        Text('Dữ liệu hiện chỉ là dữ liệu thử trên máy này.', textAlign: TextAlign.center, style: tx(13, c: p.ink3)),
      ]),
    );
  }
}


/// Privacy policy and terms of use, readable in-app.
class PrivacyPage extends StatelessWidget {
  const PrivacyPage({super.key});

  static const sections = <(String, String, IconData)>[
    ('Chúng tôi thu thập gì', 'Thông tin tài khoản của chủ cơ sở (họ tên, email, số điện thoại) và dữ liệu bạn nhập khi vận hành: ngăn, hợp đồng, thu tiền, người thuê, nhân viên. App không lưu số giấy tờ tùy thân, không lưu ảnh và không dùng camera hay vị trí.', Ic.database),
    ('Dùng để làm gì', 'Chỉ để hiển thị và tính toán cho cơ sở của bạn: sơ đồ ngăn, hợp đồng, doanh thu, nhắc việc. Chúng tôi không bán dữ liệu và không dùng dữ liệu của bạn để quảng cáo.', Ic.target),
    ('Dữ liệu người thuê', 'Bạn là người chịu trách nhiệm với dữ liệu người thuê mà mình nhập. Hãy chỉ ghi những thông tin cần thiết (tên, số điện thoại) và thông báo cho người thuê khi lưu thông tin của họ.', Ic.users),
    ('Lưu trữ và bảo mật', 'Dữ liệu được mã hóa khi truyền đi và tách riêng cho từng tài khoản. Mật khẩu không bao giờ được lưu dạng chữ thường. Bạn có thể xem và đăng xuất các thiết bị đang đăng nhập trong mục Tài khoản và bảo mật.', Ic.shieldLock),
    ('Chia sẻ với bên thứ ba', 'Chúng tôi không chia sẻ dữ liệu của bạn với bên thứ ba, trừ nhà cung cấp hạ tầng máy chủ để vận hành dịch vụ hoặc khi pháp luật yêu cầu.', Ic.share),
    ('Quyền của bạn', 'Bạn có thể xem, sửa và xuất dữ liệu bất cứ lúc nào (CSV, PDF). Bạn cũng có thể ẩn danh hồ sơ người thuê sau khi họ trả ngăn, hoặc xóa vĩnh viễn tài khoản cùng toàn bộ dữ liệu trong mục Tài khoản và bảo mật.', Ic.userCheck),
    ('Thời gian lưu giữ', 'Dữ liệu được giữ khi tài khoản còn hoạt động. Sau khi xóa tài khoản, dữ liệu bị xóa khỏi máy chủ và không thể khôi phục.', Ic.clock),
    ('Điều khoản sử dụng', 'LockerYard là công cụ ghi nhận và hỗ trợ quản lý. App không thay thế tư vấn pháp lý: phiếu thu là tài liệu nội bộ, không phải hóa đơn; mọi quyết định xử lý đồ trong ngăn cần tuân theo hợp đồng và quy định pháp luật.', Ic.fileText),
  ];

  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return SubPage(
      title: 'Chính sách và quyền riêng tư',
      kicker: 'Cập nhật ngày 01/12/2026',
      body: ListView(padding: const EdgeInsets.fromLTRB(20, 18, 20, 28), children: [
        Panel(
          gradient: Pal.gCard,
          child: Row(children: [
            Container(width: 48, height: 48, decoration: BoxDecoration(color: Colors.white.withValues(alpha: .18), borderRadius: BorderRadius.circular(15)), child: const Icon(Ic.shieldLock, color: Colors.white, size: 26)),
            const SizedBox(width: 14),
            Expanded(child: Text('Dữ liệu của bạn thuộc về bạn. Chúng tôi chỉ dùng nó để app hoạt động.', style: tx(15.5, w: FontWeight.w600, c: Colors.white, h: 1.3))),
          ]),
        ),
        const SizedBox(height: 6),
        for (var i = 0; i < sections.length; i++)
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Panel(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Container(width: 36, height: 36, decoration: BoxDecoration(color: p.tint(Pal.orange), borderRadius: BorderRadius.circular(11)), child: Icon(sections[i].$3, size: 20, color: Pal.orange)),
                  const SizedBox(width: 10),
                  Expanded(child: Text('${i + 1}. ${sections[i].$1}', style: tx(17, w: FontWeight.w700))),
                ]),
                const SizedBox(height: 10),
                Text(sections[i].$2, style: tx(14.5, c: p.ink2, h: 1.45)),
              ]),
            ),
          ),
        const SizedBox(height: 16),
        YBtn('Mở bản đầy đủ trên web', ghost: true, icon: Ic.world, onTap: () => toast(context, 'Mở chính sách quyền riêng tư trên web')),
        const SizedBox(height: 10),
        Text('Liên hệ về quyền riêng tư: privacy@lockeryard.vn', textAlign: TextAlign.center, style: tx(13, c: p.ink3)),
      ]),
    );
  }
}
