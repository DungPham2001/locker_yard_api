import 'package:flutter/material.dart' hide Text;
import '../core/tr.dart';
import '../core/icons.dart';
import '../core/theme.dart';
import '../core/ui.dart';
import '../data/state.dart';

class AccountTab extends StatelessWidget {
  final bool pushed;
  const AccountTab({super.key, this.pushed = false});

  @override
  Widget build(BuildContext context) {
    final app = context.app;
    final p = context.p;
    final initials = app.userName.split(' ').last.substring(0, 1);
    return Column(children: [
      YardHeader(
        kicker: 'Tài khoản của cơ sở',
        title: app.userName,
        bottomPad: 22,
        leading: pushed
            ? GestureDetector(
                onTap: () => Navigator.maybePop(context),
                child: Container(width: 42, height: 42, decoration: BoxDecoration(color: Colors.white.withValues(alpha: .09), borderRadius: BorderRadius.circular(13), border: Border.all(color: Colors.white.withValues(alpha: .10))), child: const Icon(Ic.arrowLeft, color: Colors.white, size: 21)),
              )
            : Container(
          width: 52,
          height: 52,
          alignment: Alignment.center,
          decoration: BoxDecoration(gradient: Pal.gOrange, borderRadius: BorderRadius.circular(16)),
          child: Text(initials, style: tx(30, w: FontWeight.w800, c: Colors.white, cond: true)),
        ),
        actions: [HeaderBtn(Ic.pencil, () => showYSheet(context, (c) => const _EditProfile()))],
      ),
      Expanded(
        child: ListView(padding: const EdgeInsets.fromLTRB(20, 18, 20, 28), children: [
          Panel(
            child: Column(children: [
              KV('Email đăng nhập', app.email),
              KV('Số điện thoại', app.phone),
              KV('Cơ sở', app.siteName, last: true),
            ]),
          ),
          const Sect('Giao diện', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
          Panel(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Chế độ màu', style: tx(14, w: FontWeight.w700, c: p.ink2)),
              const SizedBox(height: 8),
              Slats<ThemeMode>(
                items: const [ThemeMode.light, ThemeMode.dark, ThemeMode.system],
                value: app.themeMode,
                label: (e) => switch (e) { ThemeMode.light => 'Sáng', ThemeMode.dark => 'Tối', _ => 'Theo máy' },
                onChanged: app.setTheme,
              ),
              const SizedBox(height: 16),
              Text('Ngôn ngữ', style: tx(14, w: FontWeight.w700, c: p.ink2)),
              const SizedBox(height: 8),
              Slats<String>(items: const ['vi', 'en'], value: app.lang, label: (e) => e == 'vi' ? 'Tiếng Việt' : 'English', onChanged: (v) {
                app.lang = v;
                app.touch();
              }),
            ]),
          ),
          const Sect('Thông báo trong app', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
          Panel(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            child: Column(children: [
              _Toggle('Ẩn tên người thuê trên màn hình chính', app.hideTenantNames, (v) {
                app.hideTenantNames = v;
                app.touch();
              }),
              const _Toggle2('Hợp đồng sắp hết kỳ (báo trước 7 ngày)', true),
              const _Toggle2('Giữ chỗ sắp hết hạn', true),
              const _Toggle2('Kiểm tra định kỳ đến hạn', true, last: true),
            ]),
          ),
          const Sect('Bảo mật', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
          Panel(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            child: Column(children: [
              Row1(icon: Ic.key, color: Pal.violet, title: 'Đổi mật khẩu', sub: 'Đăng xuất các thiết bị khác', onTap: () => showYSheet(context, (c) => const _ChangePass())),
              Row1(icon: Ic.deviceMobile, color: Pal.sky, title: 'Thiết bị đã đăng nhập', sub: '3 thiết bị', onTap: () => showYSheet(context, (c) => const _Devices()), last: true),
            ]),
          ),
          const Sect('Dữ liệu', pad: EdgeInsets.fromLTRB(0, 22, 0, 10)),
          Panel(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            child: Column(children: [
              Row1(icon: Ic.download, color: Pal.mint, title: 'Xuất dữ liệu', sub: 'Hợp đồng, thu tiền, lấp đầy, đối soát (CSV, PDF)', onTap: () => showYSheet(context, (c) => const _Export())),
              Row1(icon: Ic.shieldLock, color: Pal.steel, title: 'Chính sách quyền riêng tư', last: true, onTap: () => toast(context, 'Mở chính sách quyền riêng tư trên web')),
            ]),
          ),
          const SizedBox(height: 20),
          YBtn('Đăng xuất', ghost: true, icon: Ic.logout, onTap: () async {
            final ok = await confirmDialog(context, 'Đăng xuất?', 'Phiên làm việc sẽ kết thúc trên máy này.', ok: 'Đăng xuất');
            if (ok) app.signOut();
          }),
          const SizedBox(height: 10),
          YBtn('Xóa tài khoản', ghost: true, color: Pal.red, small: true, icon: Ic.trash, onTap: () => showYSheet(context, (c) => const _DeleteAccount())),
          const SizedBox(height: 18),
          Center(child: Text('LockerYard 1.0.0 · dữ liệu thử trên máy', style: tx(12.5, c: p.ink3))),
        ]),
      ),
    ]);
  }
}

class _Toggle extends StatelessWidget {
  final String t;
  final bool v;
  final ValueChanged<bool> on;
  final bool last;
  const _Toggle(this.t, this.v, this.on, {this.last = false});
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return Container(
      decoration: BoxDecoration(border: last ? null : Border(bottom: BorderSide(color: p.line))),
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(children: [
        Expanded(child: Text(t, style: tx(15.5, w: FontWeight.w600, h: 1.2))),
        Switch(value: v, activeThumbColor: Colors.white, activeTrackColor: Pal.orange, onChanged: on),
      ]),
    );
  }
}

class _Toggle2 extends StatefulWidget {
  final String t;
  final bool v, last;
  const _Toggle2(this.t, this.v, {this.last = false});
  @override
  State<_Toggle2> createState() => _Toggle2State();
}

class _Toggle2State extends State<_Toggle2> {
  late bool v = widget.v;
  @override
  Widget build(BuildContext context) => _Toggle(widget.t, v, (x) => setState(() => v = x), last: widget.last);
}

class _EditProfile extends StatefulWidget {
  const _EditProfile();
  @override
  State<_EditProfile> createState() => _EditProfileState();
}

class _EditProfileState extends State<_EditProfile> {
  late final name = TextEditingController(text: context.app.userName);
  late final phone = TextEditingController(text: context.app.phone);
  @override
  Widget build(BuildContext context) => ListView(shrinkWrap: true, padding: const EdgeInsets.all(20), children: [
        Text('Sửa hồ sơ', style: tx(26, w: FontWeight.w800, cond: true)),
        const SizedBox(height: 14),
        YField('Họ tên', ctrl: name, icon: Ic.user),
        const SizedBox(height: 12),
        YField('Số điện thoại', ctrl: phone, icon: Ic.phone, type: TextInputType.phone),
        const SizedBox(height: 8),
        Text('Đổi email đăng nhập cần xác nhận bằng mật khẩu.', style: tx(13, c: context.p.ink3)),
        const SizedBox(height: 16),
        YBtn('Lưu', onTap: () {
          final a = context.app;
          if (name.text.trim().isNotEmpty) a.userName = name.text.trim();
          a.phone = phone.text.trim();
          a.touch();
          Navigator.pop(context);
        }),
      ]);
}

class _ChangePass extends StatefulWidget {
  const _ChangePass();
  @override
  State<_ChangePass> createState() => _ChangePassState();
}

class _ChangePassState extends State<_ChangePass> {
  final cur = TextEditingController();
  final nw = TextEditingController();
  @override
  Widget build(BuildContext context) => ListView(shrinkWrap: true, padding: const EdgeInsets.all(20), children: [
        Text('Đổi mật khẩu', style: tx(26, w: FontWeight.w800, cond: true)),
        const SizedBox(height: 14),
        YField('Mật khẩu hiện tại', ctrl: cur, obscure: true, icon: Ic.lock),
        const SizedBox(height: 12),
        YField('Mật khẩu mới', ctrl: nw, obscure: true, icon: Ic.key, hint: 'Từ 8 ký tự'),
        const SizedBox(height: 16),
        YBtn('Đổi mật khẩu', onTap: () {
          if (cur.text.length < 6 || nw.text.length < 8) {
            toast(context, 'Kiểm tra lại mật khẩu (mới từ 8 ký tự)', error: true);
            return;
          }
          Navigator.pop(context);
          toast(context, 'Đã đổi mật khẩu, các thiết bị khác bị đăng xuất');
        }),
      ]);
}

class _Devices extends StatelessWidget {
  const _Devices();
  @override
  Widget build(BuildContext context) {
    return ListView(shrinkWrap: true, padding: const EdgeInsets.all(20), children: [
      Text('Thiết bị đã đăng nhập', style: tx(26, w: FontWeight.w800, cond: true)),
      const SizedBox(height: 10),
      for (final d in const [['Máy này', 'Android · vừa xong', true], ['Máy quầy lễ tân', 'Android · 2 giờ trước', false], ['Điện thoại chủ kho', 'iPhone · hôm qua', false]])
        Row1(icon: Ic.deviceMobile, color: d[2] == true ? Pal.mint : Pal.steel, title: d[0] as String, sub: d[1] as String, last: d[0] == 'Điện thoại chủ kho', trailing: d[2] == true ? const Tag('Đang dùng', Pal.mint) : GestureDetector(onTap: () => toast(context, 'Đã đăng xuất ${d[0]}'), child: const Tag('Đăng xuất', Pal.red))),
    ]);
  }
}

class _Export extends StatelessWidget {
  const _Export();
  @override
  Widget build(BuildContext context) {
    return ListView(shrinkWrap: true, padding: const EdgeInsets.all(20), children: [
      Text('Xuất dữ liệu', style: tx(26, w: FontWeight.w800, cond: true)),
      const SizedBox(height: 4),
      Text('Chọn nơi lưu bằng trình chọn tệp của hệ thống.', style: tx(14.5, c: context.p.ink2)),
      const SizedBox(height: 10),
      for (final e in const ['Hợp đồng (CSV)', 'Thu tiền (CSV)', 'Lấp đầy theo ngày (CSV)', 'Đối soát ca (PDF nội bộ)'])
        Row1(icon: Ic.fileText, color: Pal.orange, title: e, last: e.startsWith('Đối soát'), onTap: () {
          Navigator.pop(context);
          toast(context, 'Đã xuất: $e');
        }),
    ]);
  }
}

class _DeleteAccount extends StatefulWidget {
  const _DeleteAccount();
  @override
  State<_DeleteAccount> createState() => _DeleteAccountState();
}

class _DeleteAccountState extends State<_DeleteAccount> {
  final pw = TextEditingController();
  @override
  Widget build(BuildContext context) {
    final p = context.p;
    return ListView(shrinkWrap: true, padding: const EdgeInsets.all(20), children: [
      Row(children: [Container(width: 44, height: 44, decoration: BoxDecoration(color: p.tint(Pal.red), borderRadius: BorderRadius.circular(13)), child: const Icon(Ic.alertTriangle, color: Pal.red)), const SizedBox(width: 12), Text('Xóa tài khoản', style: tx(26, w: FontWeight.w800, cond: true))]),
      const SizedBox(height: 12),
      Text('Toàn bộ dữ liệu cơ sở (ngăn, hợp đồng, thu tiền, người thuê) sẽ bị xóa khỏi máy chủ và không khôi phục được. Hãy xuất dữ liệu trước.', style: tx(15, c: p.ink2, h: 1.35)),
      const SizedBox(height: 14),
      YField('Nhập mật khẩu để xác nhận', ctrl: pw, obscure: true, icon: Ic.lock),
      const SizedBox(height: 16),
      YBtn('Xóa vĩnh viễn', color: Pal.red, onTap: () {
        if (pw.text.length < 6) {
          toast(context, 'Nhập mật khẩu để xác nhận', error: true);
          return;
        }
        Navigator.pop(context);
        context.app.signOut();
      }),
      const SizedBox(height: 8),
      Text('Bạn cũng có thể gửi yêu cầu xóa qua đường dẫn web trong mô tả app.', textAlign: TextAlign.center, style: tx(13, c: p.ink3)),
    ]);
  }
}
