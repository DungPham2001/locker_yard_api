/**
 * Public privacy policy page (Google Play requirement): GET /privacy (?lang=en).
 * Describes what this API actually stores; keep it in sync when data handling changes.
 * Owner and contact come from PRIVACY_OWNER / PRIVACY_EMAIL.
 */
const express = require('express');
const config = require('../config');
const { langOf } = require('../i18n');

const UPDATED = '2026-12-06';
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function content(lang) {
  const owner = `<strong>${esc(config.privacy.owner)}</strong>`;
  const mail = config.privacy.email ? `<a href="mailto:${esc(config.privacy.email)}">${esc(config.privacy.email)}</a>` : '';
  const del = `${esc(config.publicBaseUrl)}/account/delete`;
  if (lang === 'en') {
    return {
      title: 'LockerYard privacy policy', updated: `Last updated: ${UPDATED}`, other: '<a href="?lang=vi">Tiếng Việt</a>',
      sections: [
        ['Who we are', [`LockerYard is a management app for self-storage locker sites, operated by ${owner}.`]],
        ['Data we store', [
          'Account: email, name, phone, language, password (stored only as a salted hash), signed-in device names.',
          'Site data entered by the operator: units and map, contracts, payments, shifts, staff, leads, access logs, reports. Tenant details (name, phone, ID number, notes) are entered by the operator.',
          'Technical: IP addresses kept briefly to limit abusive traffic, deleted automatically within about two days.',
        ]],
        ['What we do not collect', ['No location, contacts, microphone, camera or photo library; no advertising; no sale of data.']],
        ['Who can see it', ['Only the account that owns the site. Each account is isolated from the others.', 'Infrastructure providers process data for us (database hosting, API hosting, email delivery). Authorities when the law requires.']],
        ['Security', ['HTTPS everywhere. Passwords are hashed. Access tokens expire after 2 hours and can be revoked; every request re-checks the session.']],
        ['Retention and deletion', [`Data is kept while the account exists. Delete the account in the app (Account > Delete account) or at <a href="${del}">${del}</a>: all of the site's data is permanently erased.`]],
        ['Contact', [mail || 'See the app store listing.']],
      ],
    };
  }
  return {
    title: 'Chính sách quyền riêng tư LockerYard', updated: `Cập nhật lần cuối: ${UPDATED.split('-').reverse().join('/')}`, other: '<a href="?lang=en">English</a>',
    sections: [
      ['Chúng tôi là ai', [`LockerYard là ứng dụng quản lý cơ sở cho thuê ngăn kho/locker, do ${owner} vận hành.`]],
      ['Dữ liệu chúng tôi lưu', [
        'Tài khoản: email, họ tên, số điện thoại, ngôn ngữ, mật khẩu (chỉ lưu dạng băm), tên thiết bị đang đăng nhập.',
        'Dữ liệu cơ sở do người vận hành nhập: ngăn và sơ đồ, hợp đồng, thu chi, ca làm, nhân viên, khách tiềm năng, nhật ký ra vào, báo cáo. Thông tin khách thuê (tên, số điện thoại, giấy tờ, ghi chú) do người vận hành nhập.',
        'Kỹ thuật: địa chỉ IP lưu tạm để chống truy cập dồn dập, tự xóa sau khoảng 2 ngày.',
      ]],
      ['Dữ liệu không thu thập', ['Không vị trí, danh bạ, micro, camera hay thư viện ảnh; không quảng cáo; không bán dữ liệu.']],
      ['Ai xem được dữ liệu', ['Chỉ tài khoản sở hữu cơ sở. Dữ liệu mỗi tài khoản được tách riêng.', 'Nhà cung cấp hạ tầng xử lý thay chúng tôi (cơ sở dữ liệu, máy chủ API, gửi email). Cơ quan nhà nước khi pháp luật yêu cầu.']],
      ['Bảo mật', ['Dùng HTTPS. Mật khẩu chỉ lưu dạng băm. Mã truy cập hết hạn sau 2 giờ và thu hồi được; mỗi yêu cầu đều kiểm tra lại phiên.']],
      ['Lưu trữ và xóa dữ liệu', [`Dữ liệu được giữ khi tài khoản còn tồn tại. Xóa tài khoản trong ứng dụng (Tài khoản &gt; Xóa tài khoản) hoặc tại <a href="${del}">${del}</a>: toàn bộ dữ liệu cơ sở bị xóa vĩnh viễn.`]],
      ['Liên hệ', [mail || 'Xem thông tin trên cửa hàng ứng dụng.']],
    ],
  };
}

const router = express.Router();
router.get('/privacy', (req, res) => {
  const lang = req.query.lang === 'en' || req.query.lang === 'vi' ? req.query.lang : langOf(req.get('accept-language'));
  const c = content(lang);
  res.type('html').send(`<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${c.title}</title>
<style>body{margin:0;font:16px/1.6 system-ui,sans-serif;color:#1d1d1b;background:#f7f7f5}main{max-width:720px;margin:0 auto;padding:32px 16px}h1{font-size:26px}h2{font-size:18px;margin-top:28px}li{margin:6px 0}a{color:#1f6f8b}@media(prefers-color-scheme:dark){body{background:#161615;color:#ecece8}}</style></head>
<body><main><h1>${c.title}</h1><p>${c.updated} · ${c.other}</p>${c.sections.map(([h, items]) => `<h2>${h}</h2>${items.length > 1 ? `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>` : `<p>${items[0]}</p>`}`).join('')}</main></body></html>`);
});

module.exports = router;
