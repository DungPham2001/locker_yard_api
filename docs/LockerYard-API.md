# LockerYard: tài liệu API cho backend

Viết cho: đội backend sẽ làm máy chủ cho app LockerYard. Tài liệu bám theo các màn hình đã có trong app (hiện chạy bằng dữ liệu mẫu trong `lib/data/state.dart`), nên mỗi mục ghi rõ màn nào gọi endpoint đó. Mô tả nghiệp vụ gốc nằm ở `docs/LockerYard-mo-ta.md`; nếu hai tài liệu lệch nhau thì hỏi lại chủ sản phẩm trước khi làm.

---

## 1. Quy ước chung

| Mục | Quy ước |
|---|---|
| Giao thức | Chỉ HTTPS, tiền tố `/v1`, JSON UTF-8 |
| Xác thực | `Authorization: Bearer <accessToken>` (sống khoảng 2 giờ), refresh token xoay vòng |
| Ngôn ngữ | Header `Accept-Language: vi` hoặc `en` (ảnh hưởng thông điệp lỗi và nhãn trạng thái; dữ liệu người dùng nhập thì giữ nguyên) |
| Tiền | **Số nguyên đồng** (VND), không có số lẻ. Ví dụ `1250000` |
| Thời gian | ISO 8601 kèm múi giờ (`2026-12-06T09:30:00+07:00`). Ngày thuần là `YYYY-MM-DD` |
| Múi giờ nghiệp vụ | Múi giờ của cơ sở (lưu ở `site.timezone`). Mọi tính toán "hôm nay", "hết kỳ", "nửa đêm" theo múi giờ này |
| Kích thước | Số nguyên cm, diện tích cm², thể tích cm³. App tự đổi sang m², m³ khi hiển thị |
| Phân trang | Theo con trỏ: `?limit=50&cursor=...` → `{ "items": [...], "nextCursor": "..." | null }` |
| Lọc chung | `?q=` (tìm không dấu, không phân biệt hoa thường), `?status=`, `?from=&to=` |
| Chống lặp | Header `Idempotency-Key` (UUID) **bắt buộc** với mọi POST ghi sổ: tạo hợp đồng, kích hoạt, thu tiền, gia hạn, chuyển ngăn, trả ngăn, bán hàng, mở/đóng ca. Gửi lại cùng key trả lại kết quả cũ, không tạo bản ghi thứ hai |
| Cô lập dữ liệu | Mỗi tài khoản có một cơ sở riêng. **Mọi truy vấn lọc theo `accountId` lấy từ token**, làm ở tầng truy cập dữ liệu chung, không rải từng endpoint. Truy cập id của tài khoản khác trả `404` (không trả `403`) |
| Xóa | Dữ liệu có quan hệ chỉ xóa mềm và bị từ chối (`409`) khi còn tham chiếu. Các bảng "chỉ ghi thêm" (thanh toán, sổ cọc, sổ kho, bước ân hạn) **không có `PATCH`/`DELETE`** |
| Nhật ký | Mọi sửa/xóa dữ liệu nhạy cảm ghi `AdminAction` (ai, khi nào, giá trị cũ, giá trị mới) |

### Định dạng lỗi

```json
{ "code": "UNIT_NOT_VACANT", "message": "Ngăn không còn trống.", "details": { "unitId": "..." } }
```

| HTTP | Khi nào |
|---|---|
| 400 | Dữ liệu sai định dạng. `code`: `VALIDATION_FAILED`, `details.fields` liệt kê trường lỗi |
| 401 | Thiếu/hết hạn token (`TOKEN_EXPIRED`, `UNAUTHENTICATED`) |
| 404 | Không tồn tại hoặc thuộc tài khoản khác |
| 409 | Xung đột nghiệp vụ: `UNIT_NOT_VACANT`, `UNIT_HAS_ACTIVE_CONTRACT`, `HOLD_EXISTS`, `PAYMENT_INCOMPLETE`, `HAS_REFERENCES`, `SHIFT_NOT_OPEN`, `ALREADY_PROCESSED` |
| 422 | Sai quy tắc nghiệp vụ (ví dụ ghép hai ngăn khác cỡ: `MERGE_SIZE_MISMATCH`) |
| 429 | Vượt giới hạn tần suất (đăng nhập, quên mật khẩu, đăng ký) |

### Enum dùng chung

| Tên | Giá trị |
|---|---|
| `UnitStatus` | `VACANT` trống, `RENTED` đã thuê, `HELD` giữ chỗ, `GRACE` ân hạn, `LOCKED_HOLD` khóa giữ, `MAINTENANCE` bảo trì, `RETIRED` ngừng thuê |
| `ContractStatus` | `DRAFT` nháp, `ACTIVE` hiệu lực, `GRACE` ân hạn, `ENDED` đã kết thúc, `TRANSFERRED` |
| `Cycle` | `WEEK`, `MONTH`, `QUARTER` |
| `PayMethod` | `CASH`, `TRANSFER`, `FREE` |
| `BillStatus` | `OPEN`, `PAID`, `FREE`, `CANCELLED` |
| `Period` (báo cáo) | `today`, `7d`, `14d`, `1m`, `3m`, `6m`, `1y`, `all`, `custom` (kèm `from`, `to`) |

---

## 2. Đăng nhập, đăng ký, tài khoản

Màn: Splash, Đăng nhập, Đăng ký, Quên mật khẩu, Thiết lập cơ sở, Tài khoản và bảo mật.

| Chức năng | Endpoint | Ghi chú |
|---|---|---|
| Sức khỏe | `GET /v1/health` → `{status, apiVersion, minAppVersion}` | Công khai. App dùng khi mở để biết có phải bắt cập nhật |
| Đăng ký | `POST /v1/auth/register` `{email, password, displayName, phone}` → `201 {accessToken, refreshToken, mustChangePassword}` | **Vào app luôn**, không xác minh email, không duyệt. Tạo `Account` + `Site` rỗng + phiên trong một giao dịch. Email trùng trả `409 EMAIL_TAKEN`. Mật khẩu ≥ 8 ký tự có chữ hoa, chữ thường, số |
| Đăng nhập | `POST /v1/auth/login` `{email, password}` | Sai thông tin trả lỗi chung `INVALID_CREDENTIALS`. Giới hạn số lần thử theo IP và email |
| Làm mới | `POST /v1/auth/refresh` `{refreshToken}` | Xoay vòng; dùng lại token cũ thì thu hồi cả chuỗi |
| Đăng xuất | `POST /v1/auth/logout`, `POST /v1/auth/logout-all` | `logout-all` = "Đăng xuất các thiết bị khác" |
| Quên mật khẩu | `POST /v1/auth/forgot` `{email}` → `202`; `POST /v1/auth/reset` `{email, code, newPassword}` | Phản hồi như nhau dù email có tồn tại. Mã 6 số, một lần, hết hạn ngắn, giới hạn số lần thử. Đặt lại xong thu hồi mọi phiên |
| Đổi mật khẩu | `POST /v1/auth/change-password` `{current, new}` | Thu hồi các phiên khác |
| Hồ sơ của tôi | `GET /v1/me`, `PATCH /v1/me` `{displayName, phone, email, language}` | Đổi email cần `password` |
| Thiết bị đã đăng nhập | `GET /v1/me/sessions` → `[{id, deviceName, lastActiveAt, current}]`, `DELETE /v1/me/sessions/{id}` | Màn "Thiết bị đã đăng nhập" |
| Xóa tài khoản | `DELETE /v1/me` `{password}` | Xóa toàn bộ dữ liệu cơ sở, không khôi phục được. Có thêm đường dẫn web nhận yêu cầu xóa (yêu cầu của Google Play) |
| Tài khoản thử | Tạo sẵn ở máy chủ cho người duyệt Google Play, `mustChangePassword = true` | |

---

## 3. Hồ sơ cơ sở và quy tắc vận hành

Màn: Thiết lập cơ sở, Hồ sơ cơ sở (Thêm → Hồ sơ cơ sở).

| Chức năng | Endpoint |
|---|---|
| Cơ sở | `GET /v1/site`, `PUT /v1/site` `{name, address, phone, openFrom, openTo, timezone, totalAreaCm2}` (một dòng, không xóa) |
| Quy tắc | `GET /v1/site/rules`, `PUT /v1/site/rules/{key}`. Các `key`: `graceDays`, `holdMaxDays`, `lateFeeRule`, `expiryNoticeDays`, `longVacantDays`, `noAccessDays` |
| Ngân hàng nhận chuyển khoản | `GET /v1/bank-info`, `PUT /v1/bank-info` `{bankCode, accountNo, holderName}`; `GET /v1/banks` (danh mục, chỉ đọc) |
| Chính sách soạn một lần | `GET/POST/PATCH/DELETE /v1/policies` (`kind`: `EARLY_RETURN`, `DEPOSIT_REFUND`, `EXPIRY_GRACE`, `PROHIBITED_GOODS`, `LIABILITY`). Hợp đồng và phiếu thu **chụp bản sao** chính sách tại thời điểm tạo |
| Ngày nghỉ | CRUD `/v1/closed-dates` |
| Danh mục khởi động | `GET /v1/setup-checklist`, `PATCH /v1/setup-checklist/{step}` |

---

## 4. Tổng quan

Màn: Tab Tổng quan. Tất cả chỉ đọc; **máy chủ tính**, app không tự tính doanh thu.

### `GET /v1/dashboard?range=1m`

Trả một lần cho cả màn để tiết kiệm request:

```json
{
  "serverTime": "2026-12-06T17:25:00+07:00",
  "today": { "revenue": 8170000 },
  "quickStats": {
    "occupancyPct": 74, "occupiedUnits": 17, "rentableUnits": 23,
    "revenueThisMonth": 57400000,
    "vacantUnits": 4,
    "expiringIn14Days": 5,
    "graceContracts": 2,
    "depositHeld": 12450000
  },
  "revenue": { "total": 57400000, "previousTotal": 52230000, "deltaPct": 9.9,
               "series": [ {"label": "07/11", "date": "2026-11-07", "value": 1900000} ] },
  "yard": { "byUnitPct": 74, "byAreaPct": 59, "rentedM2": 93.5, "totalM2": 157.5,
            "statusCounts": { "VACANT": 4, "RENTED": 14, "HELD": 2, "GRACE": 2, "LOCKED_HOLD": 1, "MAINTENANCE": 1, "RETIRED": 1 } },
  "occupancyByZone": [ { "zone": "A", "name": "Dãy A", "occupied": 9, "rentable": 11 } ],
  "vacancyBySize": [ { "sizeId": "S", "name": "Nhỏ", "areaCm2": 30000, "vacant": 1, "total": 13, "avgVacantDays": 11 } ],
  "contractsByStatus": { "ACTIVE": 14, "GRACE": 2, "DRAFT": 0, "ENDED": 3 },
  "contractStats": { "avgLeaseMonths": 3.6, "avgPricePerContract": 780000 },
  "expiring": { "in7Days": 3, "in30Days": 5, "grace": 2, "nextPeriodRevenueIfAllRenew": 7062500,
                "next": [ { "contractId": "...", "unitCode": "A11", "tenantName": "Hoàng Thị Lan", "daysLeft": 2 } ] },
  "valuePerM2": { "actualPerM2Month": 198000, "listPerM2Month": 199000, "perUnitMonth": 1080000, "diffPct": -0.9 },
  "tenants": { "new": 5, "returned": 1, "waiting": 5 },
  "liabilities": { "depositHeld": 12450000, "prepaidUnused": 9200000 },
  "recentActivity": [ { "kind": "ACCESS_IN", "unitCode": "A07", "who": "Gốm Sài Gòn", "at": "..." },
                      { "kind": "CONTRACT_EVENT", "contractId": "...", "text": "04/12/2026 · Gia hạn 1 kỳ", "at": "..." } ],
  "openShift": { "id": "...", "openedAt": "...", "openedBy": "Lan", "openCash": 2000000, "cashCollected": 4850000, "expectedInDrawer": 6850000 },
  "unseenAlerts": 9
}
```

Quy tắc tính:
- **Doanh thu = tiền đã thu thực tế** (`Payment` trừ `Refund`) theo **ngày thu**, loại bỏ tiền cọc. Kỳ trước = khoảng liền trước cùng độ dài.
- `series`: gom theo ngày (khoảng ≤ 1 tháng), theo tuần (≤ 6 tháng), theo tháng (dài hơn). Luôn trả `label` đã định dạng sẵn.
- `occupancyPct` = ngăn `RENTED|GRACE|LOCKED_HOLD` / ngăn cho thuê được (loại `MAINTENANCE`, `RETIRED`).
- `prepaidUnused` = tiền thuê đã thu cho phần kỳ chưa hết. Báo riêng, **không cộng vào doanh thu kỳ sau**.
- Hết kỳ chưa gia hạn **không sinh bản ghi nợ**.

Có thể tách: `GET /v1/dashboard/revenue-series?range=&granularity=`, `/occupancy`, `/vacancy-by-size` để làm mới riêng từng khối.

---

## 5. Doanh thu (tab Doanh thu)

| Chức năng | Endpoint |
|---|---|
| Tổng hợp | `GET /v1/revenue/summary?range=1m` → `{total, previousTotal, deltaPct, dailyAverage, bestDay:{date,value}}` |
| Chuỗi theo ngày | `GET /v1/revenue/series?range=&granularity=day|week|month` → `[{label, date, value}]` |
| Cơ cấu thu | `GET /v1/revenue/mix?range=` → `{ "RENT": 44800000, "SERVICE": 5100000, "RETAIL": 5700000, "LATE_FEE": 1800000 }` và `byMethod: {TRANSFER: .64, CASH: .34, FREE: .02}` |
| Chi tiết từng ngày | `GET /v1/revenue/daily?range=&limit=8` → `[{date, value}]` (mới nhất trước) |
| Ngăn mang lại nhiều tiền nhất | `GET /v1/revenue/top-units?range=&limit=5` → `[{unitId, unitCode, tenantName, revenue, pricePerCycle}]` |
| Lãi tạm tính | `GET /v1/reports/pnl?month=2026-12` → `{revenue, expenses, profit, target, breakEven}` |
| Xuất báo cáo | `GET /v1/reports/revenue?range=&format=csv|pdf` |

`range=custom` bắt buộc `from` và `to` (ngày, tối đa 5 năm).

---

## 6. Thông báo (nút chuông)

Màn: Bảng thông báo. **Không có push**, không FCM; app tải khi mở, quay lại app, kéo làm mới.

| Chức năng | Endpoint |
|---|---|
| Danh sách | `GET /v1/alerts?from=&to=&kind=` |
| Đã xem / Hoãn / Xong | `POST /v1/alerts/{key}/seen`, `POST /v1/alerts/{key}/snooze` `{until: "1h" | "tomorrow"}`, `POST /v1/alerts/{key}/done` |
| Tùy chọn | `GET /v1/alerts/prefs`, `PATCH /v1/alerts/prefs` `{expiry:{enabled,leadDays}, hold:{enabled}, inspection:{enabled}, hideTenantName}` |

Danh sách **do máy chủ tính** từ dữ liệu hiện tại mỗi lần gọi, không có `POST` tạo hay `DELETE`.

```json
{ "unseen": 9,
  "items": [ { "key": "grace-end:HD1013:2026-12-06", "kind": "GRACE_END", "group": "DUE_NOW",
               "title": "B05 · hết ân hạn hôm nay", "sub": "Hợp đồng HD1013 · cần quyết định xử lý",
               "unitId": "...", "contractId": "...", "snoozedCount": 0, "seenAt": null } ] }
```

- `kind`: `GRACE_END`, `TOUR`, `EXPIRING`, `HOLD_EXPIRING`, `INSPECTION_DUE`, `DEPOSIT_TO_REFUND`, `WAITLIST_MATCH`, `SHIFT`, `LONG_VACANT`, `NO_ACCESS`, `LOW_STOCK`.
- `group`: `DUE_NOW`, `TODAY`, `UPCOMING`, `DONE`.
- `key` là khóa chống trùng (loại + đối tượng + mốc thời gian). Trạng thái xem/hoãn/xong **lưu ở máy chủ** để dùng chung giữa các máy.
- Hoãn tối đa **3 lần**/việc, sau đó `409 SNOOZE_LIMIT`. "Hoãn" là 1 giờ hoặc đến 07:00 sáng mai (giờ cơ sở).

---

## 7. Sơ đồ ngăn

Màn: Sơ đồ (Mặt bằng, Tìm ngăn, Giữ chỗ và chờ), Chi tiết ngăn.

| Chức năng | Endpoint | Ghi chú |
|---|---|---|
| Khu/dãy | CRUD `/v1/zones` | `level`: `AREA|BUILDING|FLOOR|AISLE`. App hiện dùng dãy A đến D |
| Cỡ ngăn | CRUD `/v1/unit-sizes` | `{name, lengthCm, widthCm, heightCm, listPriceMonth}` |
| Ngăn | CRUD `/v1/units` | `DELETE` chỉ khi chưa từng có hợp đồng |
| Sơ đồ | `GET /v1/units/map?zoneId=` | Trả theo dãy, xem mẫu bên dưới |
| Lịch sử trạng thái | `GET /v1/units/{id}/status-log` | Chỉ ghi thêm |
| Tạo hàng loạt | `POST /v1/units/bulk-create` `{zoneCode, count, sizeId, startNo, dryRun}` | `dryRun=true` trả danh sách mã sẽ tạo (bản "XEM TRƯỚC" trong app) |
| Gộp | `POST /v1/units/merge` `{unitIds:[a,b]}` | Xem quy tắc dưới |
| Tách | `POST /v1/units/{id}/split` `{parts: 2}` | Chỉ ngăn đã gộp, đang trống |
| Khóa/mở hàng loạt | `POST /v1/units/bulk-status` `{unitIds, status: "MAINTENANCE"|"VACANT", reason}` | Chỉ ngăn `VACANT` mới khóa được |
| Gợi ý cỡ | `GET /v1/units/suggest?cartons=12&bulky=1&power=true` → `{recommendedSizeId, neededVolumeCm3, matches:[Unit]}` | Màn "Tìm ngăn". Ước lượng thể tích thùng carton ở máy chủ |
| Ngăn không ra vào | `GET /v1/units/no-access?days=90` | |

`GET /v1/units/map` mẫu:

```json
{ "zones": [ { "code": "A", "name": "Dãy A · ngăn nhỏ", "units": [
   { "id": "...", "code": "A01", "status": "RENTED", "span": 1, "sizeId": "S",
     "areaCm2": 30000, "volumeCm3": 72000000,
     "contractId": "...", "tenantShortName": "Khoa", "daysLeft": 24, "vacantSinceDays": null } ] } ] }
```

`span` = số vách/ngăn rộng bao nhiêu ô (app vẽ độ rộng ô theo giá trị này). `daysLeft`, `vacantSinceDays` phục vụ hai chế độ tô màu "Theo ngày còn lại" và "Theo thời gian trống".

**Quy tắc gộp/tách:**
- Gộp: các ngăn **cùng dãy, liền kề, cùng cỡ, đều `VACANT`**. Khóa các ngăn trong một giao dịch. Các ngăn cũ chuyển `RETIRED` (giữ lịch sử), ngăn mới có `mergedFromJson`. Lỗi: `MERGE_NOT_SAME_ROW`, `MERGE_NOT_ADJACENT`, `MERGE_SIZE_MISMATCH`, `UNIT_NOT_VACANT`.
- Tách: chỉ khi ngăn là ngăn gộp và đang `VACANT`; khôi phục các ngăn thành phần.

---

## 8. Người thuê, giữ chỗ, xem kho

Màn: Thêm → Người thuê; Sơ đồ → Giữ chỗ và chờ; Chi tiết ngăn → Báo giá, Giữ chỗ.

| Chức năng | Endpoint | Ghi chú |
|---|---|---|
| Người thuê | CRUD `/v1/tenants` (`?q=&kind=INDIVIDUAL|BUSINESS`) | Tìm không dấu theo tên và SĐT. Danh sách kèm `contractCount`, `activeUnitCodes`, `totalCollected` |
| Ẩn danh | `POST /v1/tenants/{id}/anonymize` | **Chỉ khi người thuê đã trả hết ngăn** (`409 TENANT_HAS_ACTIVE_CONTRACT`). Xóa tên, SĐT, email, địa chỉ, khai báo hàng; giữ số liệu tổng hợp |
| Nhóm doanh nghiệp | CRUD `/v1/tenant-groups` | |
| Liên hệ khẩn, người được phép | CRUD `/v1/tenants/{id}/emergency-contacts`, `/authorized-persons` | |
| Khách quan tâm | CRUD `/v1/leads` | `{name, phone, need, source, callbackAt}`. `source`: `SOCIAL`, `REFERRAL`, `SIGNAGE`, `OTHER` |
| Giữ chỗ | CRUD `/v1/holds` | `{unitId, leadName, fee, days}` (≤ `holdMaxDays`). **Một ngăn một giữ chỗ còn hiệu lực** (`409 HOLD_EXISTS`). Hết hạn: tác vụ định kỳ ở máy chủ nhả ngăn về `VACANT` và ghi `UnitStatusLog` |
| Nhả giữ chỗ | `POST /v1/holds/{id}/cancel` | |
| Giữ chỗ → hợp đồng | `POST /v1/holds/{id}/convert` → tạo hợp đồng nháp | |
| Lịch xem kho | CRUD `/v1/tours` `{leadId, unitId, staffId, startAt}` | |
| Danh sách chờ | CRUD `/v1/waitlist` `{sizeId, leadId}`; `GET /v1/waitlist/match?unitId=` | **Chỉ gợi ý** người đầu danh sách, không tự xếp |
| Khách → người thuê | `POST /v1/leads/{id}/convert` → `{tenantId}` | |
| Báo giá nhanh | `POST /v1/quotes` `{unitId, months, promotionCode?}` → `{rent, discount, deposit, firstPaymentTotal, text}` | **Không lưu**. `text` là đoạn chữ app sao chép để gửi Zalo |

---

## 9. Hợp đồng

Màn: Tab Hợp đồng, Chi tiết hợp đồng, Tạo hợp đồng (4 bước), Gia hạn, Chuyển ngăn, Trả ngăn.

| Chức năng | Endpoint |
|---|---|
| Danh sách | `GET /v1/contracts?filter=active|soon|grace|ended|draft&q=` (sắp theo số ngày còn lại tăng dần) |
| Chi tiết | `GET /v1/contracts/{id}` |
| Tạo nháp | `POST /v1/contracts` |
| Xóa nháp | `DELETE /v1/contracts/{id}` (chỉ `DRAFT`) |
| Kỳ | `GET /v1/contracts/{id}/periods` |
| Dòng thời gian | `GET /v1/contracts/{id}/timeline` (lịch sử hiển thị ở chi tiết) |
| Kích hoạt | `POST /v1/contracts/{id}/activate` |
| Gia hạn | `POST /v1/contracts/{id}/renew` |
| Chuyển ngăn | `POST /v1/contracts/{id}/move` |
| Trả ngăn | `POST /v1/contracts/{id}/end` |
| Quá hạn | `GET /v1/contracts/overdue?days=` |

`GET /v1/contracts` mỗi phần tử:

```json
{ "id": "HD1003", "status": "GRACE", "unit": {"id": "...", "code": "A03", "status": "GRACE"},
  "tenant": {"id": "...", "name": "Phạm Quang Huy", "kind": "INDIVIDUAL", "phone": "0977 889 900"},
  "cycle": "MONTH", "pricePerCycle": 650000, "deposit": 650000,
  "startDate": "2026-09-04", "endDate": "2026-12-03", "daysLeft": -3, "prepaidRemaining": 0 }
```

`daysLeft` tính ở máy chủ theo múi giờ cơ sở; âm = quá hạn. App hiển thị "N ngày quá hạn" / "N ngày còn lại" / "hết hạn hôm nay".

### Tạo và kích hoạt (wizard 4 bước)

App thu thập đủ 4 bước (người thuê, ngăn, điều khoản, thu tiền) rồi gọi **hai lệnh**:

```http
POST /v1/contracts
Idempotency-Key: <uuid>
{ "tenantId": "...", "unitId": "...", "cycle": "MONTH", "startDate": "2026-12-06",
  "pricePerCycle": 650000, "deposit": 650000, "promotionCode": null,
  "goodsDeclaration": { "text": "Đồ gia dụng, thùng carton", "agreedProhibited": true },
  "termsAccepted": true }
→ 201 { "id": "HD1021", "status": "DRAFT", "firstPaymentDue": 1300000, "bill": { "id": "...", "total": 1300000 } }
```

```http
POST /v1/contracts/HD1021/activate
Idempotency-Key: <uuid>
{ "method": "TRANSFER", "amount": 1300000, "freeReason": null }
→ 200 { "status": "ACTIVE", "unit": { "status": "RENTED" }, "payment": {...} }
```

Quy tắc:
- Hợp đồng ở `DRAFT` cho đến khi **thu đủ kỳ đầu + cọc** (hoặc `method=FREE` kèm `freeReason` bắt buộc). Thiếu tiền: `409 PAYMENT_INCOMPLETE`.
- Chuyển trạng thái hợp đồng, ngăn và ghi `Payment`, `DepositEntry`, `ContractPeriod` trong **một giao dịch**.
- **Một ngăn chỉ có một hợp đồng `ACTIVE` hoặc `GRACE`** (ràng buộc duy nhất có điều kiện). Hai request đồng thời cùng thuê một ngăn: một cái thất bại `409 UNIT_NOT_VACANT`.
- Điều khoản, chính sách, thông tin ngân hàng **chụp bản sao** vào hợp đồng và phiếu tại thời điểm tạo.
- Không có "thu sau", không ghi nợ.

### Gia hạn

```http
POST /v1/contracts/{id}/renew
{ "periods": 3, "method": "CASH", "amount": 1755000, "freeReason": null }
→ { "newEndDate": "2027-03-03", "totalPaid": 1755000, "lateFee": 0, "discount": 195000 }
```

- Kỳ mới bắt đầu **ngày sau `toDate` kỳ trước**. Thu trước nhiều kỳ tạo nhiều `ContractPeriod` trong một giao dịch.
- Giảm giá theo số kỳ trả trước tính ở máy chủ theo chương trình ưu đãi đang chạy. App có thể gọi `POST /v1/quotes`-tương tự: `POST /v1/contracts/{id}/renew/preview` → `{periodsPrice, discount, lateFee, total}` để hiển thị số "Cần thu".
- Hợp đồng `GRACE`: cộng **phí gia hạn muộn** tính **tại thời điểm thu** theo số ngày trễ và quy tắc lúc đó; lưu vào phiếu. Gia hạn xong trả về `ACTIVE`, ngăn về `RENTED`.
- Chỉ ghi nhận gia hạn khi **thu đủ**.

### Chuyển ngăn

```http
POST /v1/contracts/{id}/move   { "toUnitId": "...", "method": "TRANSFER", "reason": "Cần ngăn lớn hơn" }
→ { "adjustAmount": 180000, "direction": "COLLECT", "remainingDays": 24 }
```

- Phần chênh = (giá kỳ ngăn mới − giá kỳ ngăn cũ) × số ngày còn lại / số ngày kỳ hiện tại, **tính ở máy chủ**. `direction`: `COLLECT` (thu thêm), `REFUND` (hoàn), `NONE`.
- Ngăn mới phải `VACANT`. Ngăn cũ chuyển trạng thái **chờ dọn** (`MAINTENANCE` với `reason=CLEANUP`). Ghi `ContractMove`. Preview: `POST /v1/contracts/{id}/move/preview`.

### Trả ngăn

```http
POST /v1/contracts/{id}/end   { "cleared": true, "damaged": false, "damageDeduction": 0, "note": "" }
→ { "depositRefund": 650000, "unitStatus": "VACANT" }
```

- Cọc hoàn = cọc đang giữ − trừ hư hại. Ghi `DepositEntry` loại `OUT`/`DEDUCT`, `Refund` nếu hoàn tiền mặt/chuyển khoản.
- **Trả sớm**: phần kỳ chưa dùng xử lý theo **chính sách đã chụp lúc thu** (có thể không hoàn), không dùng chính sách hiện hành.
- Cọc **không tính vào doanh thu**.

### Quy trình quá hạn (ân hạn)

| Chức năng | Endpoint |
|---|---|
| Các bước | `GET /v1/grace-steps?contractId=`, `POST /v1/grace-steps` `{contractId, step: "CONTACT_1"|"CONTACT_2"|"INVENTORY"|"FINAL_DECISION", note}` (chỉ ghi thêm) |
| Ghi liên hệ | CRUD `/v1/contact-logs` `{contractId, channel: "CALL"|"ZALO"|"VISIT", result, note}` |
| Kiểm kê | CRUD `/v1/inventories` `{contractId, witnessAStaffId, witnessBStaffId, itemsText}`, **cần đủ 2 nhân viên chứng kiến** mới chốt (`PATCH ... {final:true}`) |
| Khóa giữ | `POST /v1/contracts/{id}/lock-hold`, `/unlock-hold` (chỉ đổi trạng thái ghi nhận) |

**Máy chủ không có endpoint tự khóa ngăn, lấy đồ hay thanh lý.** App chỉ ghi nhận từng bước.

---

## 10. Thu tiền, phiếu, ca

| Chức năng | Endpoint | Ghi chú |
|---|---|---|
| Phiếu | `GET/POST /v1/bills`, `GET/PATCH/DELETE /v1/bills/{id}` | `PATCH`/`DELETE` chỉ khi `OPEN` |
| Mã QR chuyển khoản | `GET /v1/bills/{id}/payment-qr` → `{amount, transferContent, bankSnapshot, qrPayload}` | `qrPayload` là chuỗi VietQR; **app vẽ mã QR**. Nội dung CK có mã hợp đồng (ví dụ `GIAHAN HD1003`) |
| Ghi thanh toán | `POST /v1/payments` `{billId, method, amount}` | Chỉ ghi thêm. **Máy chủ không biết người thuê đã chuyển khoản thật hay chưa**: nhân viên tự đối chiếu rồi mới ghi nhận |
| Giảm giá phiếu | `POST /v1/bills/{id}/discounts` | |
| Mở lại phiếu | `POST /v1/bills/{id}/reopen` | |
| Hoàn tiền | `GET/POST /v1/refunds` | Chỉ ghi thêm |
| Sổ cọc | `GET/POST /v1/deposit-entries` | `kind: IN|OUT|DEDUCT`, cọc đang giữ = tổng |
| Phiếu thu để chia sẻ | `GET /v1/contracts/{id}/receipt` → `{text}` | Đoạn chữ "Phiếu thu tạm tính", ghi rõ là tài liệu nội bộ, không phải hóa đơn |
| Chốt ngày | `GET /v1/day-close?date=` | |

**Làm tròn:** tính tổng một lần ở cuối rồi làm tròn một lần, phần chênh vào `roundingDiff`.

### Ca làm việc

Màn: Nhân viên và ca, thẻ "Ca đang mở" trên Tổng quan.

| Chức năng | Endpoint |
|---|---|
| Mở ca | `POST /v1/shifts/open` `{openCash}` (chỉ một ca mở tại một thời điểm, `409 SHIFT_ALREADY_OPEN`) |
| Đóng ca | `POST /v1/shifts/{id}/close` `{countedCash}` → `{expected, counted, difference, status: "MATCH"|"OVER"|"SHORT"}` |
| Danh sách / chi tiết | `GET /v1/shifts`, `GET /v1/shifts/{id}` |
| Thu/chi tiền mặt trong ca | CRUD `/v1/cash-entries` (chỉ khi ca đang mở) |

- Kỳ vọng trong két = tiền đầu ca + tiền mặt thu − chi tiền mặt trong ca.
- **Chênh lệch chỉ được ghi lại, không tự điều chỉnh sổ.**

---

## 11. Ra vào và an toàn

Màn: Nhật ký ra vào, Bảo trì và an toàn.

| Chức năng | Endpoint | Ghi chú |
|---|---|---|
| Nhật ký ra vào | CRUD `/v1/access-logs` | `POST {unitId, personName, authorizedId?}` ghi giờ vào; `PATCH {outAt}` ghi giờ ra; `DELETE` cần `reason`. `afterHours` máy chủ tự gắn theo giờ mở cửa. **Nhập tay tại quầy, không thẻ, không vân tay, không quét mã** |
| Đang ở trong kho | `GET /v1/access-logs?inside=true` | |
| Sự cố | CRUD `/v1/incidents` `{unitId?, kind, description}` | `kind`: `LEAK`, `PEST`, `SMELL`, `POWER`, `DOOR_STUCK`, `TRESPASS`, `OTHER`. `POST /v1/incidents/{id}/resolve` `{resolution}` |
| Khiếu nại | CRUD `/v1/complaints`, `POST /v1/complaints/{id}/resolve` | |
| Kiểm tra định kỳ | CRUD `/v1/inspections`, `/v1/checklist-runs` | |
| Hạng mục cơ sở vật chất | CRUD `/v1/facilities`, `/v1/facility-logs`, `/v1/vendors`, `/v1/utility-readings`; `GET /v1/facilities/due?days=` | |
| Thiết bị an ninh | CRUD `/v1/security-devices`, `/v1/security-checks` | **Không kết nối camera, không lưu hình**, chỉ ghi chữ ai kiểm tra khi nào |

---

## 12. Bảng giá, ưu đãi, dịch vụ, bán hàng

| Chức năng | Endpoint | Ghi chú |
|---|---|---|
| Giá niêm yết | `PATCH /v1/unit-sizes/{id}` `{listPriceMonth}` | Giá dương, số nguyên |
| Gợi ý giá | `GET /v1/pricing/suggestions` → `[{kind: "LARGE_LONG_VACANT"|"MEDIUM_NEARLY_FULL", text, suggestedChangePct}]` | **Chỉ là gợi ý**, giá hiện có không tự đổi |
| Ưu đãi | CRUD `/v1/promotions` `{code, kind, value, validFrom, validTo, maxUses}` | Kèm `usedCount`. Ví dụ: giảm 50% tháng đầu, tặng 1 kỳ khi thuê 6 tháng, giảm 10% sinh viên |
| Voucher | CRUD `/v1/vouchers` (`DELETE` khi chưa dùng), `POST /v1/vouchers/{code}/redeem` | `POST /v1/vouchers` `{value, oneTime:true}` → `{code}` (nút "Tạo voucher một lần dùng") |
| Dịch vụ phụ | CRUD `/v1/services` | Bốc xếp, thuê xe đẩy, thuê kệ sắt, giữ chìa dự phòng, nhận bưu kiện hộ. `POST /v1/services/{id}/charge` `{tenantId?, qty, method}` = "Ghi thu" |
| Hàng bán | CRUD `/v1/stock-items` | Trả `stock` = tổng sổ kho, `minQty` |
| Sổ kho | `GET/POST /v1/stock-movements`; `POST /v1/stock/receive`, `/waste`, `/stocktake` | **Chỉ ghi thêm**: nhập, bán, hao hụt, kiểm kho. Tồn là tổng các dòng, không sửa trực tiếp |
| Bán tại quầy | `POST /v1/sales` `{items:[{itemId, qty}], method}` | Trừ kho và ghi thu trong một giao dịch. Hết hàng: `409 OUT_OF_STOCK` |
| Nhà cung cấp, cho mượn | CRUD `/v1/suppliers`, `/v1/loans` | |
| Cần mua | `GET /v1/stock-items?belowMin=true` | |

---

## 13. Nhân viên

| Chức năng | Endpoint |
|---|---|
| Hồ sơ | CRUD `/v1/staff` `{name, phone, position}` (`position`: `MANAGER`, `RECEPTION`, `SECURITY`, `CLEANER`, `PORTER`). **Hồ sơ dữ liệu, không có tài khoản đăng nhập** |
| Lịch tuần | CRUD `/v1/staff-schedules` `{staffId, date, fromTime, toTime, zoneId}` |
| Hoa hồng | CRUD `/v1/commission-rules`, `GET /v1/commission-entries` (chỉ ghi thêm, sinh một lần khi hợp đồng có hiệu lực và kỳ đầu đã thu đủ; trả ngăn trong `clawbackDays` tạo dòng âm) |

---

## 14. Chi phí và báo cáo

Màn: Chi phí và báo cáo (Lãi lỗ, Chi phí, Báo cáo).

| Chức năng | Endpoint |
|---|---|
| Chi phí | CRUD `/v1/expenses` `{title, category, amount, at}`. `category`: `UTILITIES`, `SALARY`, `REPAIR`, `ADS`, `RENT`, `OTHER`; hỗ trợ `recurringRule` |
| Mục tiêu tháng | CRUD `/v1/sales-targets` `{month, amount}` |
| Lãi lỗ | `GET /v1/reports/pnl?month=` → `{revenue, expenses, profit, target, breakEvenPoint}` |
| Hai khoản báo riêng | `GET /v1/reports/liabilities` → `{depositHeld, prepaidUnused}` (**không cộng vào doanh thu**) |
| Dự báo lấp đầy | `GET /v1/reports/forecast` | Dựa trên hợp đồng sắp hết, tỷ lệ gia hạn trước đây và người đang chờ. Chỉ là ước tính |
| Báo cáo khác | `GET /v1/reports/{occupancy|churn|pricing|expiry|deposits|prepaid|incidents|recon}?format=json|csv|pdf` | Lấp đầy theo cỡ và khu, giữ chân và gia hạn, cọc, hết kỳ và ân hạn, sự cố, đối soát ca |
| Xuất dữ liệu | `POST /v1/exports` `{kind: "contracts"|"payments"|"occupancy"|"shift-recon", format}` → `202 {id}`; `GET /v1/exports/{id}` → `{status, downloadUrl}` | Màn "Xuất dữ liệu". Báo cáo lớn chạy bất đồng bộ |

Báo cáo chạy ở máy chủ, không để app tự cộng.

---

## 15. Công cụ chung

| Chức năng | Endpoint |
|---|---|
| Tìm kiếm | `GET /v1/search?q=` → `{units, tenants, contracts, products}`. Tìm **không dấu**, khớp đúng mã ngăn và SĐT trước |
| Việc cần làm | CRUD `/v1/todos` `{title, dueAt, repeatRule}`; `POST /v1/todos/{id}/done` |
| Ghi chú nhanh | CRUD `/v1/notes` |
| Checklist mở/đóng cửa | `GET /v1/checklist-runs?kind=OPEN|CLOSE`, `POST /v1/checklist-runs` |
| Nhập dữ liệu | `POST /v1/import/units`, `/import/price-list` (hỗ trợ `dryRun=true`) |

---

## 16. Các điểm kỹ thuật cần cẩn thận

1. **Cô lập dữ liệu giữa tài khoản:** quên lọc `accountId` ở một endpoint là lộ dữ liệu người khác. Viết test: hai tài khoản đọc dữ liệu của nhau bằng id đoán được, phải bị `404`.
2. **Giao dịch và đồng thời:** kích hoạt hợp đồng, gia hạn, chuyển ngăn, trả ngăn, gộp/tách ngăn, đóng ca đều trong một giao dịch có khóa. Hai request cùng thuê một ngăn: đúng một cái thành công.
3. **Idempotency:** lưu kết quả theo `Idempotency-Key` ít nhất 24 giờ. App khóa nút trong lúc gửi và khi mạng đứt giữa chừng sẽ hỏi lại trạng thái thật trước khi cho thử lại.
4. **Múi giờ và nửa đêm:** ngày hết kỳ, ngày thu, "hôm nay" đều theo múi giờ cơ sở. Kiểm thử ranh giới 23:59 → 00:00.
5. **Sổ chỉ ghi thêm:** `Payment`, `Refund`, `DepositEntry`, `StockMovement`, `GraceStep`, `UnitStatusLog`, `CommissionEntry`. Sửa sai bằng dòng đảo, không sửa/xóa.
6. **Doanh thu:** chỉ tiền đã thu thực tế theo ngày thu, trừ hoàn tiền, **loại cọc**. Tiền thuê trả trước chưa dùng và cọc báo riêng.
7. **Không nợ:** hết kỳ chưa gia hạn không sinh khoản nợ, không có "thu sau".
8. **Chính sách chụp lại:** hợp đồng và phiếu lưu bản sao chính sách tại thời điểm tạo; đổi chính sách sau đó không ảnh hưởng hợp đồng cũ.
9. **Quyền riêng tư:** chỉ thu thông tin cần thiết (tên, SĐT), không lưu giấy tờ tùy thân hay ảnh. Ẩn danh và xóa tài khoản phải thật sự xóa; tài khoản xóa thì dữ liệu bị xóa khỏi máy chủ và không khôi phục.
10. **Tác vụ định kỳ ở máy chủ:** nhả giữ chỗ hết hạn, chuyển hợp đồng `ACTIVE` → `GRACE` khi hết kỳ, tính danh sách thông báo. App không có tác vụ nền và không dùng push.
11. **Hiệu năng:** nhật ký ra vào có thể hàng trăm nghìn dòng. Chỉ mục theo (ngăn, ngày), (hợp đồng, ngày), (trạng thái, ngày hết kỳ). `GET /v1/dashboard` nên cache ngắn (vài chục giây) theo tài khoản và khoảng thời gian.
12. **Giới hạn tần suất:** đăng ký, đăng nhập, quên mật khẩu theo IP và email.

## 17. Thứ tự làm đề xuất

1. Auth + `me` + `site` + `health`
2. `zones`, `unit-sizes`, `units` + `units/map` (cho màn Sơ đồ chạy được)
3. `tenants`, `contracts` + `activate`, `payments`, `bills`, `shifts` (luồng cốt lõi: thuê và thu tiền)
4. `renew`, `move`, `end`, `grace-steps`, `contact-logs`
5. `dashboard`, `revenue/*`, `alerts` (Tổng quan, Doanh thu, chuông)
6. `leads`, `holds`, `tours`, `waitlist`, `quotes`, `units/suggest`
7. Các phần còn lại: bán hàng, kho, bảo trì, nhân viên, chi phí, báo cáo, xuất dữ liệu, tìm kiếm, todos
