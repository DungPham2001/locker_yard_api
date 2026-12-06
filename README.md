# LockerYard API

Backend Node.js (Express 4 + MongoDB/Mongoose) theo `docs/LockerYard-API.md`. Cùng cấu trúc với các API khác của bạn: `MONGODB_URI`, `.env`, `vercel.json`, `api/index.js`, `npm run db:init`.

## Chạy thử

```bash
cp .env.example .env      # điền MONGODB_URI (cùng cụm Atlas, database "lockeryard") và JWT_SECRET
npm install
npm run db:init           # tạo collection + index (chạy một lần, chạy lại cũng an toàn)
npm run dev               # http://localhost:4000/v1/health
npm test                  # test tích hợp trên MongoDB (replica set) chạy trong RAM
```

- Không cần cài sẵn MongoDB để chạy test: `mongodb-memory-server` tự tải bản mongod (hoặc dùng `/opt/homebrew/bin/mongod` nếu có).
- Biến môi trường: xem `.env.example`. Bắt buộc ở production: `MONGODB_URI`, `JWT_SECRET` (>= 32 ký tự).
- Tài khoản thử cho người duyệt Google Play: `REVIEW_EMAIL=... REVIEW_PASSWORD=... npm run seed:review` (bắt buộc đổi mật khẩu lần đầu).

## Triển khai Vercel

`vercel.json` chuyển mọi request về `api/index.js` (kết nối MongoDB được giữ lại giữa các lần gọi). Đặt các biến trong `.env.example` ở Project Settings, thêm `CRON_SECRET`.
Cron `GET /v1/jobs/run` (gói Hobby chỉ chạy được mỗi ngày) nhả giữ chỗ hết hạn và chuyển hợp đồng hết kỳ sang ân hạn; ngoài ra mỗi tài khoản tự được quét tối đa mỗi phút khi gọi API, nên app luôn thấy trạng thái đúng.

## Cấu trúc

- `src/models/index.js`: toàn bộ collection. Collection của cơ sở có plugin tenant: mọi truy vấn và bản ghi mới tự gắn `accountId` (lấy từ token, không từ client), nên id của tài khoản khác chỉ có thể trả 404.
- `src/lib/tx.js`: `withTx` (giao dịch MongoDB, tự nối vào mọi truy vấn) và `lock` (ghi chạm để hai giao dịch cùng ngăn phải nối đuôi). Cần replica set (Atlas có sẵn).
- `src/lib/idempotency.js`: các POST ghi sổ bắt buộc có `Idempotency-Key`; cùng khóa trả lại kết quả cũ (`Idempotent-Replayed`), gọi song song cùng khóa thì một cái chạy, cái kia nhận `409 REQUEST_IN_PROGRESS`.
- Chặn thuê trùng bằng index duy nhất từng phần: `contracts.live`, `shifts.open`, `holds.active`.
- `src/routes/*`: auth/me, site, units, tenants, crm, contracts + contractOps (gia hạn, chuyển, trả, ân hạn), billing (phiếu, thu tiền, cọc, ca), staff, ops, retail, alerts, reports.
- `src/services/*`: tokens (JWT + refresh xoay vòng), jobs, hoa hồng, thống kê.
- `src/web/*`: trang công khai `/privacy` và `/account/delete` (Google Play); API xóa tài khoản: `POST /v1/auth/delete-account`.
- Giới hạn tần suất và khóa đăng nhập đếm trong MongoDB nên đúng cả khi chạy nhiều instance.
