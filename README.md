# LockerYard API

Backend Node.js (Express 5 + TypeScript + PostgreSQL) theo `docs/LockerYard-API.md`.

```bash
npm install
npm run dev        # không có DATABASE_URL → dùng PGlite nhúng, lưu ở .pgdata (chỉ để dev)
npm test           # test tích hợp, chạy trên PGlite trong RAM
npm run build && DATABASE_URL=postgres://... JWT_SECRET=... npm start   # production dùng PostgreSQL thật
```

Biến môi trường: `DATABASE_URL`, `JWT_SECRET` (bắt buộc ở production), `PORT`, `MIN_APP_VERSION`.
Migration chạy tự động khi khởi động (`src/db/migrations`).

## Cấu trúc
- `src/lib/table.ts`: tầng truy cập dữ liệu chung, mọi câu lệnh tự gắn `account_id`.
- `src/lib/idempotency.ts`: bọc các POST ghi sổ (`Idempotency-Key`).
- `src/modules/*`: auth/me, site, units, tenants, crm (giữ chỗ, khách, báo giá, ưu đãi), contracts + contract-ops (gia hạn, chuyển, trả, ân hạn),
  billing (phiếu, thu tiền, cọc, ca), staff, ops (ra vào, sự cố, cơ sở vật chất, todos, tìm kiếm, nhập liệu), retail (kho, bán hàng, dịch vụ),
  alerts, reports (tổng quan, doanh thu, báo cáo, xuất dữ liệu).
- `src/jobs.ts`: tác vụ định kỳ (nhả giữ chỗ hết hạn, hợp đồng hết kỳ → ân hạn), chạy mỗi phút trong tiến trình máy chủ.
- `npm run seed:review`: tạo tài khoản thử cho người duyệt Google Play (`REVIEW_EMAIL`, `REVIEW_PASSWORD`).
