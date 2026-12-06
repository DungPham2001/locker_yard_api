# LockerYard: quản lý kho cho thuê tự quản (một cơ sở, mỗi tài khoản một cơ sở riêng, có API)

*Tagline: Run your self-storage yard from your phone: unit map, rentals paid in advance, renewals, grace periods, deposits and daily revenue, synced to your own server.*

Tên **LockerYard** là tên đề xuất, chưa kiểm tra trùng. Bạn tự search Play Store (có dấu và không dấu) và tra nhãn hiệu trước khi chốt. Package name viết liền, không dấu, ví dụ `com.yourname.lockeryard`. **Bản này thay bản offline trước đó.**

**Giả định mình đã áp dụng (hãy báo nếu muốn khác):**
- **Đăng ký tự do, vào app luôn:** nhập tên, email, SĐT, mật khẩu là dùng được ngay, **không xác minh email, không chờ duyệt**. Vì ai cũng đăng ký được nên **mỗi tài khoản có một cơ sở riêng, dữ liệu tách biệt hoàn toàn** (máy chủ lọc mọi truy vấn theo tài khoản), nếu không người lạ đăng ký xong sẽ xem được dữ liệu của người khác.
- **Tài khoản thử tạo ở máy chủ** cho người duyệt Google Play, bắt buộc đổi mật khẩu ở lần đăng nhập đầu.
- **Chỉ MỘT loại tài khoản** (chủ kho, quản lý hay nhân viên quầy dùng chung một tài khoản của cơ sở). **Nhân viên (bảo vệ, tạp vụ, bốc xếp) và người thuê** chỉ là hồ sơ dữ liệu, **không có tài khoản**.
- **Thông báo chỉ nằm trên màn hình Tổng quan** (như yêu cầu của bạn cho app trước), do máy chủ tính và app tải về; không có thông báo hệ thống.

**Đã áp dụng các yêu cầu của bạn:**
- **Có máy chủ và API** với **đủ các thao tác tạo, xem, sửa, xóa (CRUD) cho từng nhóm tính năng** (xem mục thiết kế API), để dùng trên nhiều máy (quầy, điện thoại chủ kho).
- **Đăng nhập, đăng ký, quên mật khẩu và đổi mật khẩu** như các app có API trước.
- **Chỉ một cơ sở.** Tên cơ sở do bạn nhập.
- **Token:** chỉ giữ trong bộ nhớ, access token khoảng 2 giờ và tự làm mới khi đang dùng, mất phiên sau khoảng 1 giờ ở nền hoặc khi thoát hẳn app.
- **5 tab:** Tổng quan, Sơ đồ, Hợp đồng, Quản lý, Tài khoản. **Không có tab Thông báo và không có tab "việc hôm nay".**
- **Biểu đồ doanh thu** chọn được hôm nay, 7 ngày, 14 ngày, 1 tháng, 3 tháng, 6 tháng, 1 năm, tất cả, tùy chọn.
- **Đa ngôn ngữ** Tiếng Việt và English; giao diện sáng và tối.
- **Không ảnh và không Camera** (không ảnh ngăn, không ảnh đồ trong ngăn, không ảnh giấy tờ), **không quét mã vạch, QR hay thẻ** (mã QR chuyển khoản chỉ hiển thị).
- **Không sổ nợ, không trả góp:** tiền thuê **thu đủ trước** mỗi kỳ; hợp đồng chỉ có hiệu lực khi đã thu đủ kỳ đầu và cọc; hết kỳ chưa gia hạn chỉ nằm trong danh sách để liên hệ, **không ghi thành khoản nợ**; phí gia hạn muộn thu cùng kỳ mới; nhập hàng ghi thanh toán ngay. **Tiền thuê trả trước và tiền cọc** là nghĩa vụ của cơ sở, không phải doanh thu kỳ sau.
- **Không hóa đơn hay thuế** (chỉ có phiếu thu tạm tính nội bộ). **Không lưu mã khóa, mật khẩu ngăn và số giấy tờ tùy thân.**
- **Không có dữ liệu mẫu và không có tin nhắn soạn sẵn.** Không có Monetization và lộ trình.
- **Quyền:** chỉ `INTERNET` (tùy chọn `ACCESS_NETWORK_STATE`); **không `POST_NOTIFICATIONS`, không `RECEIVE_BOOT_COMPLETED`**, không Camera, không ảnh, không vị trí.

**Quy mô:** 166 tính năng, 17 nhóm, trong đó 15 tính năng bổ sung đánh dấu **(mới)**; kèm bảng API CRUD cho từng nhóm tính năng.

---

## LockerYard là gì

LockerYard là **bảng điều khiển của một dãy kho cho thuê tự quản**: kho nhỏ chia thành nhiều ngăn từ vài m² đến vài chục m², cho cá nhân, sinh viên và doanh nghiệp nhỏ thuê theo tuần, tháng hoặc quý. Xuyên suốt app là ba câu hỏi: **ngăn nào đang trống, hợp đồng nào sắp hết kỳ, và hôm nay thu được bao nhiêu.** Mỗi ngăn có kích thước tự tính m² và m³, trạng thái tô màu trên sơ đồ; mỗi hợp đồng thu trước theo kỳ, có ân hạn và quy trình xử lý khi hết kỳ do bạn đặt; tiền cọc được giữ riêng và hoàn khi trả ngăn. Dữ liệu nằm ở **máy chủ của bạn** nên nhiều máy dùng chung và có sao lưu ở máy chủ.

**Những chỗ LockerYard khác một app quản lý bán hàng hay kho hàng thông thường:**
- **Không gian là sản phẩm:** bán và theo dõi **ngăn, m² và thời gian thuê**, không theo dõi số lượng hàng hóa bên trong.
- **Sơ đồ ngăn có gộp và tách bằng vách di động,** tô màu theo trạng thái hoặc số ngày còn lại của hợp đồng.
- **Gợi ý ngăn từ nhu cầu:** nhập số thùng và đồ cồng kềnh, app đề xuất cỡ nhỏ nhất đủ chứa và liệt kê ngăn trống.
- **Hợp đồng thu trước,** trả sớm hoàn theo chính sách chụp lại lúc thu, chuyển ngăn tính phần chênh theo ngày.
- **Quy trình hết kỳ ghi nhận từng bước** (ân hạn, liên hệ, kiểm kê có người chứng kiến) mà không tự khóa hay thanh lý.
- **Nhật ký ra vào và kiểm tra định kỳ** nhập tay, có cảnh báo ngăn nhiều tháng không có ai ra vào.
- **Tài khoản tự đăng ký, mỗi tài khoản một cơ sở riêng,** ghi tài khoản và thiết bị thực hiện mọi thao tác.

**Giới hạn cần nói rõ:**
- **Cần mạng và máy chủ:** mất mạng hoặc máy chủ ngừng thì không dùng được, không có chế độ offline. Máy chủ là chi phí và trách nhiệm vận hành của bạn.
- **Người thuê không có app:** không tự thuê, xem hợp đồng, gia hạn hay thanh toán trong app, không nhận thông báo; mọi trao đổi qua điện thoại, Zalo hoặc tại quầy. Tài khoản chỉ dành cho quản trị viên.
- **Thông báo chỉ hiện trong app:** nếu không mở app thì không có gì nhắc; quên mở app là quên hợp đồng sắp hết kỳ.
- **App không điều khiển khóa hay cửa:** không kết nối khóa điện tử, camera hay thiết bị an ninh; việc đóng mở, khóa giữ ngăn do nhân viên làm tay và ghi lại trong app.
- **Không có ảnh:** không ảnh ngăn trước và sau khi thuê, không ảnh đồ trong ngăn; tranh chấp chỉ có bằng chứng chữ, **yếu hơn nhiều so với ảnh**.
- **Quan hệ pháp lý của việc cho thuê ngăn khác với gửi giữ tài sản** và thay đổi theo từng nơi: cơ sở có chịu trách nhiệm với đồ trong ngăn hay không, cách xử lý đồ khi người thuê bỏ ngăn, quyền khóa giữ ngăn, quy định về hàng cấm và phòng cháy. **Mình không phải luật sư:** bạn cần hỏi chuyên gia, soạn điều khoản rõ ràng và có quy trình xử lý hết kỳ hợp pháp. App chỉ ghi nhận theo chính sách bạn đặt, **không tự khóa, tự lấy đồ hay tự thanh lý**.
- **App không kiểm tra hàng trong ngăn:** khai báo loại hàng là do người thuê tự khai; bạn tự chịu trách nhiệm về việc kiểm tra hàng cấm và nguy hiểm.
- **Không có bảo hiểm hàng trong ngăn:** app không bán hay quản lý bảo hiểm.
- **App không giữ tiền, không thu hộ,** không xuất hóa đơn điện tử hay khai thuế; phiếu thu chỉ là tài liệu nội bộ.
- **Không có thẻ nạp tiền hay ví.** Chỉ có tiền thuê theo kỳ, ưu đãi và voucher do cơ sở phát.
- **Một tài khoản có toàn quyền với cơ sở của mình;** ai biết mật khẩu là xem và sửa được hết (kể cả hoàn tiền, miễn phí), nên hãy giữ kín mật khẩu.
- **Không có dữ liệu mẫu,** nên lần đầu dùng phải nhập tay; có checklist khởi động và tạo ngăn hàng loạt để giảm công.

---

## Vai trò

| Vai trò | Cách có tài khoản | Làm được gì |
|---|---|---|
| **Chủ cơ sở** (chủ kho, quản lý, nhân viên quầy dùng chung) | **Tự đăng ký trong app, vào luôn**; mỗi tài khoản một cơ sở riêng | Toàn bộ tính năng bên dưới |

Chỉ có một loại tài khoản. "Nhân viên" và "người thuê" chỉ là hồ sơ dữ liệu, không đăng nhập. Máy chủ **kiểm tra token còn hiệu lực và chỉ trả dữ liệu thuộc tài khoản đó ở mọi endpoint**.

---

## Cấu trúc màn hình (5 tab)

| Tab | Nội dung chính |
|---|---|
| **Tổng quan** | **Khu thông báo ở đầu màn hình** (hợp đồng sắp hết kỳ, đang ân hạn, lịch xem kho, giữ chỗ hết hạn, kiểm tra định kỳ, cọc cần hoàn, ca), doanh thu và biểu đồ (hôm nay, 7 ngày, 14 ngày, 1 tháng, 3 tháng, 6 tháng, 1 năm, tất cả, tùy chọn), lấp đầy, ngăn trống theo cỡ, sắp hết kỳ, người thuê, giá trị mỗi m², cơ cấu doanh thu, ca |
| **Sơ đồ** | Sơ đồ khu, dãy, ngăn tô màu theo trạng thái, gộp và tách ngăn, giữ chỗ, danh sách chờ, lịch xem kho, gợi ý ngăn theo nhu cầu |
| **Hợp đồng** | Tạo hợp đồng thuê, thu tiền kỳ đầu và cọc, gia hạn, chuyển ngăn, trả ngăn, hết kỳ và xử lý, nhật ký ra vào |
| **Quản lý** | Người thuê, bảng giá và ưu đãi, dịch vụ phụ và bán hàng, bảo trì và an toàn, nhân viên và ca, chi phí và báo cáo, hồ sơ cơ sở, tìm kiếm và việc cần làm |
| **Tài khoản** | Hồ sơ, thiết bị đã đăng nhập, ngôn ngữ, Light/Dark, xuất dữ liệu, xóa tài khoản |

**Màn hình trước đăng nhập:** đăng nhập, đăng ký, quên mật khẩu (nhập mã đặt lại gửi qua email).

---

## Hành trình một người thuê, từ lần hỏi đầu đến lúc trả ngăn

1. **Hỏi thuê:** ghi người quan tâm (57), gợi ý ngăn theo nhu cầu (60), hẹn xem kho (59) hoặc giữ chỗ có thời hạn (58).
2. **Ký thuê:** tạo hợp đồng (65), người thuê đồng ý điều khoản, khai báo loại hàng (49); **thu đủ kỳ đầu và cọc** (79, 81) thì hợp đồng mới có hiệu lực (66).
3. **Trong thời gian thuê:** ghi ra vào (97), kiểm tra định kỳ (100), bán thùng carton và dịch vụ phụ (108).
4. **Sắp hết kỳ:** khu thông báo hiện hợp đồng sắp hết kỳ; nhân viên liên hệ gia hạn (69); nếu quá hạn thì theo quy trình ân hạn (89).
5. **Trả ngăn:** dọn đồ, kiểm tra ngăn và hoàn cọc (72); ngăn trở lại danh sách trống.
6. **Cuối kỳ:** xem lấp đầy và giữ chân (141, 142) và lãi lỗ (139).

---

## Quyền và kết nối mạng

- **Quyền khai báo:** chỉ `INTERNET` (tùy chọn `ACCESS_NETWORK_STATE`), là quyền thông thường. **Không `POST_NOTIFICATIONS`, không `RECEIVE_BOOT_COMPLETED`,** không Camera, không ảnh, không vị trí, không danh bạ, không bộ nhớ ngoài.
- SĐT nhập tay; nút "gọi" dùng `ACTION_DIAL`; chia sẻ phiếu dùng hộp chia sẻ của hệ thống; xuất báo cáo qua trình chọn tệp của hệ thống.
- **Chỉ HTTPS** (`network_security_config` cấm cleartext); không ghi log nội dung yêu cầu và phản hồi; không để khóa bí mật trong mã.
- **Token chỉ trong bộ nhớ:** thoát hẳn app là phải đăng nhập lại; chuyển sang app khác rồi quay lại vẫn giữ phiên; quá khoảng 1 giờ ở nền thì mất phiên (ngưỡng đề xuất). Máy tại quầy thường mở liên tục nên dễ mất phiên khi tắt app; hãy cân nhắc thời gian giữ phiên cho máy cố định.
- **Khu thông báo không dùng dịch vụ đẩy, không tác vụ nền:** máy chủ tính danh sách (`/v1/alerts`), app tải khi mở app, quay lại app, kéo làm mới và định kỳ ngắn khi màn hình Tổng quan đang mở. **Không có thông báo hệ thống nên không cần FCM và không cần xin quyền thông báo.** Đánh đổi: không mở app thì không có gì nhắc.
- **Email đặt lại mật khẩu do máy chủ gửi** qua dịch vụ gửi thư của bạn; app không chứa khóa dịch vụ gửi thư. Đăng ký không xác minh email nên người đặt lại mật khẩu cần nhập đúng email lúc đăng ký.
- **Cần mạng:** mất mạng thì không dùng được (không có chế độ offline); hãy xử lý hết phiên và mất mạng bằng thông báo rõ ràng, không mất bản nháp phiếu đang nhập.

---

## Chuẩn bị để qua chính sách Google Play

Số lượng tính năng **không tự đảm bảo** được duyệt, và mình không thể biết chắc app có được duyệt hay không.

1. **Mỗi tính năng trong bản phát hành phải chạy trọn vẹn;** không có nút "sắp có". Chưa xong thì **bỏ khỏi bản phát hành**.
2. **Tài khoản thử cho người duyệt (bắt buộc):** toàn bộ app nằm sau đăng nhập, nên phải cung cấp tài khoản thuộc **môi trường thử** với dữ liệu thử, không phải tài khoản thật, không hết hạn, điền vào mục hướng dẫn truy cập app.
3. **Máy chủ chạy ổn định lúc duyệt;** lỗi mạng phải có thông báo rõ, không crash.
4. **Đăng ký và xóa tài khoản:** vì app cho tạo tài khoản, phải có **xóa tài khoản** ngay trong app (có ở tab Tài khoản) và **đường dẫn web** nhận yêu cầu xóa khai trong Play Console; nêu cách người thuê yêu cầu cơ sở xóa thông tin liên hệ của họ.
5. **Data safety:** tài khoản (email, tên), **tên, SĐT, email và loại hàng khai báo của người thuê do bạn nhập**, dữ liệu ngăn, hợp đồng và tài chính; truyền và lưu trên máy chủ; chỉ khai "mã hóa khi truyền" nếu mọi kết nối qua HTTPS. **Không thu thập ảnh, vị trí, mã khóa hay số giấy tờ.**
6. **Chính sách quyền riêng tư** nêu rõ dữ liệu người thuê do cơ sở nhập, mục đích, thời gian lưu, ai xem được, cách yêu cầu xóa.
7. **Quyền với thương hiệu và hoạt động kinh doanh:** tài khoản nhà phát triển nên là của cơ sở hoặc bạn có **thỏa thuận bằng văn bản**; không dùng tên thương hiệu kho cho thuê thật.
8. **Màn hình toàn quyền nằm trong app công khai:** chỉ vào được bằng tài khoản quản trị; không có tài khoản hay mật khẩu mặc định trong mã app.
9. **Thanh toán:** app không bán gì và không xử lý thanh toán; chỉ ghi nhận thu chi cho dịch vụ vật lý. Hãy đọc chính sách thanh toán hiện hành của Google Play.
10. **Không tuyên bố quá mức:** không hứa "an toàn tuyệt đối", "bảo hiểm đồ trong ngăn", "tự động khóa ngăn"; mô tả app là công cụ quản lý ngăn cho thuê, hợp đồng và thu tiền.
11. **Pháp lý:** app không hóa đơn, không thuế, không chứng từ kế toán hay vận đơn pháp lý. **Mình không phải luật sư hay kế toán:** hỏi chuyên gia về trách nhiệm với đồ trong ngăn, xử lý đồ bỏ lại, hàng cấm và phòng cháy.
12. **QR chỉ để hiển thị:** tạo theo chuẩn QR chuyển khoản liên ngân hàng, **tự thử bằng giao dịch nhỏ** với vài app ngân hàng; luôn kèm số tài khoản; không dùng logo ngân hàng nếu chưa được phép.
13. **Không viết** "thanh toán trực tuyến", "xuất hóa đơn", "người thuê tự thuê hoặc gia hạn trong app", "điều khiển khóa", "bảo mật tuyệt đối".
14. **Tài khoản nhà phát triển mới** có thể phải thử nghiệm kín trước khi lên bản chính thức; xem điều kiện hiện hành trong Play Console.
15. **Không nhồi tính năng giả để tăng số lượng.** Không xin `POST_NOTIFICATIONS` hay báo thức chính xác vì app không dùng.
16. **Không có ảnh, không Camera:** không cần khai `CAMERA` hay `READ_MEDIA_*`.

---

## Nhóm 1 Đăng nhập, đăng ký và khởi động
1. Tài khoản thử tạo sẵn **ở máy chủ khi khởi tạo hệ thống** (không nằm trong mã app), **bắt buộc đổi mật khẩu ở lần đăng nhập đầu**; dùng cho người duyệt Google Play và để thử nghiệm
2. Đăng nhập bằng email và mật khẩu: hiện hoặc ẩn mật khẩu, báo lỗi rõ (sai thông tin, hết hạn phiên), giới hạn số lần thử
3. Đăng ký tài khoản: nhập tên, email, SĐT, mật khẩu; **đăng ký xong vào app luôn, không xác minh email, không chờ duyệt**; mỗi tài khoản có **một cơ sở riêng**, dữ liệu tách biệt với tài khoản khác
4. Quên mật khẩu: nhập email, máy chủ gửi mã hoặc liên kết đặt lại có thời hạn ngắn và dùng một lần, đặt mật khẩu mới, **đăng xuất mọi thiết bị sau khi đổi**; phản hồi giống nhau dù email có tồn tại hay không
5. Đổi mật khẩu khi đang đăng nhập: yêu cầu mật khẩu hiện tại, kiểm tra độ mạnh, đăng xuất các thiết bị khác
6. Phiên đăng nhập: token chỉ giữ trong bộ nhớ, tự làm mới khi đang dùng, mất phiên sau khoảng 1 giờ ở nền hoặc khi thoát hẳn app; báo lỗi mạng rõ ràng và giữ bản nháp phiếu đang nhập khi hết phiên
7. Một tài khoản dùng được trên nhiều máy (quầy, điện thoại chủ kho); **mọi hành động ghi tài khoản và thiết bị thực hiện tự động**; nhân viên (bảo vệ, tạp vụ, bốc xếp) vẫn chỉ là hồ sơ, không có tài khoản
8. Thiết lập cơ sở lần đầu (sau khi đổi mật khẩu): nhập tên cơ sở (tự nhập, sửa được sau), địa chỉ, SĐT, giờ mở cửa
9. Danh sách việc khởi động: đổi mật khẩu, hồ sơ cơ sở, thông tin nhận chuyển khoản, khu và dãy, các ngăn, bảng giá, quy tắc ân hạn, nhân viên; tick từng bước, bỏ qua được
10. Màn hình trống hữu ích: mỗi màn hình chưa có dữ liệu hiện hướng dẫn một câu và nút tạo mới; không có dữ liệu mẫu

## Nhóm 2 Màn hình chính: số liệu kinh doanh
11. Thẻ doanh thu theo khoảng thời gian đã chọn, so với kỳ trước cùng độ dài; **chỉ tính tiền đã thu**; gồm tiền thuê, phí dịch vụ, bán hàng, phí gia hạn muộn
12. Biểu đồ doanh thu với bộ chọn: **Hôm nay** (cột theo giờ), **7 ngày, 14 ngày, 1 tháng** (cột theo ngày), **3 tháng, 6 tháng** (cột theo tuần), **1 năm, tất cả** (cột theo tháng), **tùy chọn** (chọn từ ngày đến ngày); chạm cột xem chi tiết
13. Thẻ lấp đầy: số ngăn đang thuê, trống, giữ chỗ, bảo trì; tỷ lệ lấp đầy theo số ngăn và theo diện tích (m²); so với tháng trước
14. Thẻ ngăn trống theo cỡ: mỗi cỡ còn bao nhiêu ngăn trống và bao nhiêu ngày đã trống, để biết cỡ nào ế
15. Thẻ sắp hết kỳ: số hợp đồng hết kỳ trong 7 và 30 ngày, đã hết kỳ trong thời gian ân hạn, tổng giá trị kỳ sắp tới nếu gia hạn
16. Thẻ người thuê: người thuê mới trong kỳ, người trả ngăn trong kỳ, người đang tham quan hoặc giữ chỗ
17. Thẻ giá trị: doanh thu trung bình mỗi m² và mỗi ngăn trong tháng; chênh lệch so với giá niêm yết
18. Thẻ cơ cấu doanh thu: tiền thuê, phí dịch vụ, bán hàng, phí gia hạn muộn; theo hình thức thu (tiền mặt, chuyển khoản, miễn phí)
19. Thẻ ca đang mở: ai mở, giờ mở, tiền đầu ca, thu trong ca
20. Cảnh báo cần chú ý: hợp đồng quá hạn, ngăn bảo trì lâu, kiểm tra định kỳ đến hạn, thiết bị an ninh chưa kiểm, ca chưa đóng
21. Khoảng thời gian chọn ở biểu đồ áp cho các thẻ số liệu; có nút đặt lại mặc định
22. Kéo để làm mới các số liệu và hiện thời điểm máy chủ tính cuối

## Nhóm 3 Màn hình chính: khu thông báo (chỉ trong app)
23. Khu thông báo nằm đầu màn hình Tổng quan: một **dải thông báo** gọn với số việc chưa xem; chạm để mở bảng đầy đủ. **Không có tab riêng, không thông báo hệ thống, không chạy ngầm**; danh sách do máy chủ tính và app tải mỗi khi mở app, quay lại app hoặc kéo để làm mới
24. Các loại thông báo: hợp đồng sắp hết kỳ, hợp đồng đã hết kỳ đang trong ân hạn, hết ân hạn cần xử lý, giữ chỗ sắp hết hạn, lịch xem kho hôm nay, người thuê hẹn dọn đồ, kiểm tra định kỳ đến hạn, thiết bị an ninh cần kiểm, ngăn bảo trì, danh sách chờ có ngăn phù hợp, cọc cần hoàn, mở và đóng ca
25. **"Đến giờ" và "đến ngày":** việc có giờ hiện ở nhóm **Sắp tới** trước một khoảng đặt được rồi chuyển sang **Đến giờ** khi tới giờ, tự cập nhật khi đang mở app; việc chỉ có ngày hiện từ đầu ngày hoặc trước số ngày đặt được
26. Dòng tóm tắt đầu ngày: "Hôm nay: 5 hợp đồng sắp hết kỳ, 2 lịch xem kho, 1 ngăn trong ân hạn"; việc đã nằm trong tóm tắt không lặp thành nhiều thẻ
27. Bảng thông báo đầy đủ: nhóm **Đến giờ, Hôm nay, Sắp tới, Đã xong**, lọc theo loại, chạm mở đúng hợp đồng, ngăn hoặc người thuê, tick đã xong, đánh dấu đã xem tất cả
28. Hoãn việc: 15 phút, 1 giờ, đến sáng mai; giới hạn số lần hoãn mỗi việc; **trạng thái đã xem, đã hoãn, đã xong lưu ở máy chủ** nên dùng chung giữa các máy
29. Thu gọn khi bận: bật chế độ chỉ hiện việc quan trọng (lịch xem kho, hợp đồng hết ân hạn) trong khung giờ đặt được; việc còn lại vẫn nằm trong bảng
30. Cài đặt khu thông báo nằm ngay trong bảng: bật hoặc tắt từng loại, chọn số ngày báo trước, ẩn dải khi không có việc; lưu theo tài khoản
31. Nội dung gọn và kín đáo: chỉ ghi mã ngăn, giờ và loại việc; tùy chọn ẩn tên người thuê khi đưa máy cho người khác xem màn hình chính
32. **(mới)** **Chống ngập giao diện:** mỗi loại chỉ hiện tối đa vài thẻ rồi gộp thành "và N việc khác"; việc trùng lặp gộp một thẻ; dải thông báo không chiếm quá một khoảng cố định của màn hình
33. Nhắc mở app khi cần: **không có thông báo hệ thống nên không mở app thì không có gì nhắc**; lần mở app sau, khu thông báo gom việc bị lỡ vào nhóm riêng và xử lý được hàng loạt
34. Lịch sử thông báo lưu ở máy chủ 30 ngày; việc đã xử lý không hiện lại
35. **(mới)** **Thẻ trạng thái kết nối:** hiện thời điểm tải dữ liệu cuối, cảnh báo mất mạng hoặc phiên sắp hết, nút thử lại, giữ bản nháp phiếu đang nhập; bản sao sao lưu nằm ở máy chủ nên không có nhắc sao lưu trên máy

## Nhóm 4 Sơ đồ ngăn và không gian
36. Cấu trúc cơ sở: khu (tòa, tầng, bãi), dãy, ngăn; mã và tên do bạn tự đặt, gõ tay; xem dạng danh sách lồng và dạng lưới theo dãy
37. Ngăn cho thuê: mã ngăn, chiều dài, chiều rộng, chiều cao (cm), **diện tích m² và thể tích m³ tự tính**, loại (ngăn kín, ngăn lưới, ngăn có mái che, ngoài trời, chỗ đậu xe), tầng, ghi chú; **không ảnh**
38. Trạng thái ngăn: trống, đã thuê, giữ chỗ, hết kỳ trong ân hạn, khóa giữ (chờ xử lý), bảo trì, ngừng cho thuê; tô màu trên sơ đồ
39. Cỡ ngăn: nhóm các ngăn cùng kích thước thành cỡ (nhỏ, vừa, lớn do bạn đặt tên), giá niêm yết theo cỡ, dùng cho thống kê và danh sách chờ
40. Tạo ngăn hàng loạt: cùng kích thước, mã theo quy tắc (ví dụ A01 đến A20), có xem trước
41. Điều kiện đặc biệt của ngăn: gần cửa, tầng trệt, có điện, thông gió, chịu tải; gắn nhãn để gợi ý theo nhu cầu
42. **(mới)** **Xem mức lấp đầy trên sơ đồ:** tô màu theo trạng thái hoặc theo số ngày còn lại của hợp đồng hoặc theo thời gian đã trống
43. Sửa sơ đồ có kiểm soát: không xóa ngăn đang có hợp đồng; đổi mã ngăn thì lịch sử vẫn tìm được theo mã cũ
44. **(mới)** **Gộp và tách ngăn bằng vách di động:** gộp hai ngăn liền kề thành một ngăn lớn hoặc tách một ngăn lớn thành các ngăn nhỏ, chỉ khi các ngăn liên quan đang trống; giữ lịch sử và giá riêng
45. **(mới)** **Khóa ngăn tạm cho đợt dọn dẹp:** chọn nhiều ngăn đánh dấu bảo trì cùng lúc, đặt ngày mở lại, ngăn khóa không nhận người thuê mới

## Nhóm 5 Người thuê
46. Hồ sơ người thuê: tên, tên không dấu, SĐT, email, địa chỉ, loại (cá nhân, doanh nghiệp, sinh viên), nguồn biết đến, ghi chú, nhãn; **không lưu số giấy tờ tùy thân và không ảnh**
47. Người liên hệ khẩn cấp: tên, quan hệ, SĐT; dùng khi không liên lạc được người thuê
48. Người được phép vào ngăn: danh sách tên và SĐT do người thuê đăng ký (người nhà, nhân viên); khi ghi ra vào chọn từ danh sách, người lạ cần xác nhận
49. Khai báo loại hàng bằng chữ: người thuê khai đồ để trong ngăn (đồ gia đình, hàng hóa, hồ sơ, xe), tick đã cam kết không để hàng cấm, hàng nguy hiểm, thực phẩm tươi, động vật; **app không kiểm tra thực tế**
50. Nhu cầu của người thuê: ước lượng khối lượng đồ, thời gian dự kiến thuê, cần điện hay không, mức độ ra vào; dùng gợi ý ngăn phù hợp
51. Lịch sử người thuê: các ngăn đã thuê, số kỳ, tổng tiền đã thu, số lần gia hạn muộn, thời gian gắn bó
52. Ghi chú nội bộ và nhãn (khách quen, cần nhắc, doanh nghiệp, sinh viên); gộp người thuê trùng theo SĐT và tên
53. Ngày đặc biệt: ngày bắt đầu thuê, ngày hết kỳ; hiện trong khu thông báo
54. Quyền xóa và ẩn danh: xóa hồ sơ theo yêu cầu của người thuê sau khi trả ngăn, hoặc ẩn danh thay tên, SĐT, email bằng giá trị rỗng, giữ số liệu tổng hợp
55. Người thuê giới thiệu người thuê: ghi người giới thiệu, thống kê, tặng ưu đãi
56. **(mới)** **Người thuê doanh nghiệp nhiều ngăn:** gom các ngăn của một doanh nghiệp vào một nhóm để xem chung hợp đồng, gia hạn một lượt và thu một phiếu

## Nhóm 6 Giữ chỗ, tham quan và danh sách chờ
57. Người quan tâm: tên, SĐT, nhu cầu (cỡ, thời gian thuê, ngân sách), nguồn biết đến, ngày hẹn gọi lại; chuyển thành người thuê một chạm khi ký thuê
58. Giữ chỗ ngăn: chọn ngăn và người quan tâm, thu tiền giữ chỗ (nếu có), **thời hạn giữ do bạn đặt**; hết hạn giữ tự nhả ngăn, tiền giữ chỗ xử lý theo chính sách đã lưu
59. Lịch xem kho: ngày giờ, người xem, ngăn muốn xem, nhân viên dẫn; kiểm tra nhân viên không có hai lịch trùng giờ; ghi kết quả (thuê, cân nhắc, không thuê và lý do)
60. Danh sách chờ theo cỡ ngăn: người muốn thuê cỡ đang hết; khi có ngăn trống app gợi ý người đầu danh sách để nhân viên gọi, **không tự xếp vào**
61. Gợi ý ngăn theo nhu cầu: nhập số thùng, đồ cồng kềnh, số m³ ước tính; app đề xuất cỡ ngăn nhỏ nhất đủ chứa và liệt kê ngăn trống phù hợp
62. **(mới)** **Báo giá nhanh dạng chữ:** chọn ngăn, thời gian thuê, ưu đãi; app tính tổng để bạn gửi qua Zalo; **không phải hợp đồng**
63. Nguồn người thuê: truyền miệng, mạng xã hội, bảng hiệu, giới thiệu; thống kê theo nguồn và tỷ lệ chuyển đổi
64. **(mới)** **Gợi ý khi ngăn trống lâu:** ngăn trống quá số ngày đặt được hiện trong khu thông báo cùng danh sách người chờ phù hợp và các ưu đãi đang chạy

## Nhóm 7 Hợp đồng thuê
65. Hợp đồng thuê ngăn: người thuê, ngăn, ngày bắt đầu, chu kỳ (tuần, tháng, quý), số kỳ, giá mỗi kỳ, tiền cọc, ưu đãi; **ghi nhận bằng bản ghi do bạn nhập, không phải hợp đồng pháp lý**
66. **Thu đủ kỳ đầu mới có hiệu lực:** hợp đồng ở trạng thái nháp cho đến khi thu đủ tiền kỳ đầu và cọc hoặc ghi miễn phí kèm lý do; khi có hiệu lực ngăn chuyển sang đã thuê
67. Điều khoản do bạn tự soạn: nội dung thuê, nội quy, hàng cấm, ân hạn, xử lý khi quá hạn; hiện khi ký và trên phiếu chia sẻ; lưu bản đã dùng cho từng hợp đồng
68. Tick đã đọc và đồng ý: người thuê đồng ý nội quy và điều khoản ghi bằng ô tick kèm ngày và người thực hiện; **không có chữ ký ảnh**
69. Gia hạn: tạo kỳ mới nối tiếp ngày hết kỳ cũ, giá có thể đổi theo bảng giá mới và báo trước; **thu đủ mới ghi nhận gia hạn**
70. Thu trước nhiều kỳ: trả 3, 6 hoặc 12 kỳ một lần với mức giảm do bạn đặt; ngày hết kỳ lùi tương ứng
71. Chuyển ngăn: sang ngăn khác cùng cỡ hoặc đổi cỡ, tính phần chênh theo ngày còn lại, chênh thu ngay hoặc hoàn theo chính sách; ngăn cũ chuyển sang chờ dọn
72. Trả ngăn: ghi ngày dọn đồ, kiểm tra ngăn trống, tình trạng ngăn bằng chữ, hoàn cọc theo tình trạng; **trả sớm hoàn phần chưa dùng theo chính sách chụp lại lúc thu** (có thể không hoàn)
73. Thời gian báo trước khi trả ngăn do bạn đặt; trả không báo trước theo chính sách
74. Chuyển nhượng hợp đồng sang người khác: ghi lý do, phí chuyển nếu có, ngăn không bỏ trống
75. Tạm giữ ngăn khi đi xa: giữ ngăn không dùng với mức phí giảm theo chính sách; ghi khoảng thời gian
76. Lịch sử mỗi hợp đồng: các kỳ, thanh toán, gia hạn, chuyển ngăn, ra vào, sự cố theo thứ tự thời gian
77. **(mới)** **Hợp đồng theo mùa:** thuê ngắn cho sinh viên giữa kỳ, hàng mùa vụ hoặc chuyển nhà, đặt ngày bắt đầu và kết thúc cố định, tự không gia hạn

## Nhóm 8 Thu tiền
78. Phiếu thu tạm tính: tiền thuê kỳ, phí dịch vụ, cọc, giảm giá, tổng phải thu; **tài liệu nội bộ, không phải hóa đơn**
79. Ghi nhận thanh toán: tiền mặt hoặc chuyển khoản trực tiếp (đối chiếu rồi ghi nhận); **thu đủ mới ghi nhận kỳ thuê**, miễn phí phải có lý do; **không có sổ nợ và không thu sau**
80. Hiện mã QR chuyển khoản cho người thuê quét, tạo theo thông tin ngân hàng của cơ sở kèm số tiền và nội dung; **chỉ hiển thị, luôn kèm số tài khoản**; app không biết người thuê đã chuyển hay chưa
81. Tiền cọc: ghi nhận như khoản riêng **không tính vào doanh thu**, hoàn khi trả ngăn hoặc trừ phần hư hại có lý do; số cọc đang giữ báo riêng
82. Giảm giá theo phần trăm hoặc số tiền, mã giảm giá, thuê dài hạn; giảm lớn cần ghi lý do
83. Phí gia hạn muộn: do bạn đặt theo số ngày trễ; thu cùng với kỳ gia hạn mới, **không tích thành khoản nợ**
84. Làm tròn tiền theo quy tắc của cơ sở, phần chênh ghi rõ
85. Hoàn tiền một phần hoặc toàn bộ: lý do, người thực hiện, ảnh hưởng đến báo cáo
86. Chia sẻ phiếu thu dạng chữ sang Zalo hoặc ứng dụng khác
87. Mở lại phiếu đã đóng trong thời hạn đặt được, có ghi nhật ký
88. Mở ca và đóng ca: tiền đầu ca, tiền mặt cuối ca đếm được, chênh lệch so với sổ, thu chi trong ca kèm lý do; chốt cuối ngày tổng thu theo hình thức

## Nhóm 9 Hết kỳ và xử lý
89. Quy trình hết kỳ do bạn đặt: số ngày ân hạn, khi hết ân hạn ngăn chuyển sang trạng thái khóa giữ; mỗi bước có ghi người xử lý và ngày; **app chỉ ghi nhận, không tự khóa ngăn và không tự thanh lý**
90. Ghi các lần liên hệ: ngày, cách liên hệ (gọi, Zalo, đến trực tiếp), kết quả, hẹn gì; hiện trong hồ sơ hợp đồng
91. Cho phép lấy đồ khi hết kỳ: ghi người nhận, giờ, danh sách đồ lấy ra, ngăn vẫn ở trạng thái giữ cho đến khi thu đủ hoặc có quyết định
92. Hết kỳ chưa gia hạn: danh sách hợp đồng theo số ngày đã hết kỳ; **đây là danh sách để liên hệ, không phải khoản nợ**
93. Đồ không người nhận: khi người thuê không liên lạc được, ghi các bước đã làm theo chính sách bạn soạn (thông báo, chờ, kiểm kê có hai người chứng kiến) và lưu biên bản chữ; **pháp lý về xử lý đồ khác nhau theo nơi, app không tự quyết định**
94. **(mới)** **Kiểm kê ngăn có chứng kiến:** ghi tên hai nhân viên, giờ, danh sách đồ bằng chữ; lưu bản ghi chữ
95. Quyết định cuối cho ngăn: trả lại, gia hạn, chuyển đồ sang khu giữ, xử lý theo chính sách; ghi người duyệt và lý do
96. Thống kê hết kỳ: tỷ lệ gia hạn đúng hạn, trễ vài ngày, bỏ ngăn; theo cỡ và nguồn người thuê

## Nhóm 10 Ra vào và an toàn
97. Nhật ký ra vào: người thuê hoặc người được phép, ngăn, giờ vào, giờ ra, ghi chú; nhập tay tại quầy, **không thẻ, không vân tay, không quét mã**
98. Giờ mở cửa theo khu: khu nào mở giờ nào, ra vào ngoài giờ cần ghi lý do và người duyệt
99. Chìa và ổ khóa: ghi ổ khóa do người thuê tự mang hay của cơ sở, chìa dự phòng đang giữ ở đâu (chữ); **không lưu mã khóa hoặc mật khẩu**
100. Kiểm tra định kỳ ngăn trống và ngăn đang thuê (từ bên ngoài): checklist do bạn tự soạn (rò nước, côn trùng, mùi lạ, cửa hỏng); ghi người làm và ngày; việc chưa làm hiện trong khu thông báo
101. Sự cố: rò nước, ngập, côn trùng, mất điện, cửa cuốn kẹt, nghi vào trái phép; mô tả bằng chữ, ngày, người xử lý, ngăn liên quan, kết quả
102. Khiếu nại của người thuê: loại (mất đồ, hư hại, ồn, vệ sinh), mô tả chữ, trạng thái, người xử lý, cách giải quyết (giảm giá, đổi ngăn, từ chối kèm lý do)
103. Đối chiếu bằng chứng chữ: hồ sơ khiếu nại hiện lại nhật ký ra vào, kiểm tra gần nhất, khai báo loại hàng; **không có ảnh làm bằng chứng**
104. Hàng cấm và nguy hiểm: danh sách do bạn soạn; khi nghi ngờ ghi nhận và xử lý theo chính sách; **app không thay quy định phòng cháy và quy định về hàng cấm**
105. Thiết bị an ninh: đèn, camera, báo cháy, cửa, ổ khóa chung; danh sách, lịch kiểm tra, ghi bằng chữ ai đã kiểm tra khi nào; **app không kết nối camera và không lưu hình**
106. Checklist an toàn và phòng cháy do bạn tự soạn: bình chữa cháy, lối thoát, đường điện; ghi người làm và ngày
107. **(mới)** **Cảnh báo ngăn không ra vào lâu:** ngăn đã thuê nhưng nhiều tháng không ghi ra vào hiện trong danh sách để liên hệ người thuê (có thể sắp bỏ ngăn) và kiểm tra tình trạng

## Nhóm 11 Dịch vụ phụ và bán hàng
108. Dịch vụ phụ: bốc xếp, chuyển đồ đến ngăn, thuê xe đẩy, thuê kệ, giữ chìa, gửi nhận bưu kiện (ghi nhận); bảng giá, thu theo lượt hoặc theo kỳ
109. Hàng bán: thùng carton, băng keo, bọc chống sốc, khóa, ổ khóa, kệ; mã, tên, đơn vị, giá bán, giá nhập, mức tồn tối thiểu (nhập tay, không quét mã vạch)
110. Sổ kho chỉ ghi thêm: nhập, bán, hao hụt, kiểm kho; tồn là tổng các dòng, không sửa số trực tiếp
111. Bán tại quầy: chọn món, số lượng, thu tiền cùng phiếu thuê hoặc riêng; tự trừ kho
112. Nhập hàng: số lượng, giá nhập, nhà cung cấp, **ghi nhận thanh toán ngay, không ghi nợ nhà cung cấp**
113. Kiểm kho và hao hụt: nhập số đếm thực tế, so với sổ, ghi chênh lệch và lý do
114. Xe đẩy và thiết bị cho mượn: ghi ai đang cầm, giờ mượn và trả, tiền cọc nếu có, danh sách chưa trả cuối ngày
115. Nhà cung cấp: tên, SĐT, mặt hàng; **danh sách cần mua hôm nay** chia sẻ dạng chữ
116. **(mới)** **Gói chuyển đồ:** kết hợp thuê ngăn, thùng carton, bốc xếp và ưu đãi vào một gói giá, bán một lần, theo dõi từng phần đã dùng

## Nhóm 12 Bảo trì và cơ sở vật chất
117. Hạng mục cơ sở vật chất: cửa cuốn, mái, nền, đèn, hệ thống điện, nước, quạt thông gió, bảo vệ; mã, vị trí, ngày xây hoặc lắp, tình trạng
118. Lịch bảo trì: chu kỳ, lần gần nhất, lần kế tiếp, đơn vị bảo trì; cảnh báo trước hạn
119. Phiếu sửa chữa: mô tả bằng chữ, ngăn hoặc hạng mục liên quan, người xử lý, chi phí, ngày hoàn thành; ngăn bị ảnh hưởng chuyển trạng thái bảo trì
120. Vệ sinh và diệt côn trùng định kỳ: lịch theo khu, ghi người làm và ngày, nhắc trong khu thông báo
121. Chi phí điện nước theo tháng: nhập số đo hoặc số tiền, chia theo khu để biết chi phí mỗi m²
122. Lịch sử và chi phí của từng hạng mục
123. Hồ sơ nhà thầu và đơn vị bảo trì: tên, SĐT, loại việc, lần làm gần nhất; **thanh toán ngay, không sổ nợ**
124. **(mới)** **Dự phòng sửa chữa theo tuổi hạng mục:** hạng mục đã dùng lâu hơn tuổi thọ dự kiến bạn nhập hiện trong danh sách cần xem xét thay

## Nhóm 13 Nhân viên và ca
125. Hồ sơ nhân viên: quản lý, lễ tân, bảo vệ, tạp vụ, bốc xếp; tên, SĐT, vị trí, ngày vào làm, trạng thái; **không có tài khoản đăng nhập**
126. Lịch làm và ca: xếp ca theo tuần, ngày nghỉ, giờ làm; phân người cho quầy và khu
127. Chấm công nhập tay và bảng lương theo tháng
128. Thưởng cho thuê mới: tính theo số ngăn cho thuê thành công hoặc giá trị hợp đồng, **chỉ tính khi hợp đồng có hiệu lực và thu đủ kỳ đầu**; quy tắc do bạn đặt; hợp đồng trả sớm theo quy tắc thì trừ
129. Thống kê nhân viên: số lịch xem kho, tỷ lệ thành công, số hợp đồng gia hạn, số sự cố xử lý
130. Phân việc: kiểm tra định kỳ, vệ sinh, trực quầy, đóng mở cửa

## Nhóm 14 Ưu đãi và giữ chân
131. Ưu đãi thuê mới: giảm tháng đầu, tặng thêm kỳ khi thuê dài, giảm theo cỡ ngăn ế; thời hạn, điều kiện, số lượt dùng
132. Mã giảm giá theo phần trăm hoặc số tiền, hạn, số lượt dùng
133. Voucher do cơ sở phát: mã, giá trị, hạn, trạng thái đã dùng; mỗi voucher dùng một lần
134. Ưu đãi gia hạn sớm và thuê dài hạn: giảm khi gia hạn trước ngày hết kỳ một số ngày
135. Ưu đãi giới thiệu: thưởng cho người giới thiệu và người được giới thiệu, bật tắt theo chiến dịch
136. Ghi nhận phản hồi của người thuê (số sao, nhận xét do bạn nhập) và thống kê theo nhân viên
137. **(mới)** **Gợi ý giá theo mức lấp đầy:** khi một cỡ ngăn trống nhiều hoặc quá đầy, app gợi ý giảm hoặc tăng giá niêm yết theo ngưỡng bạn đặt; chỉ gợi ý, bạn quyết định và giá hiện có không tự đổi

## Nhóm 15 Chi phí và báo cáo
138. Chi phí cố định và biến đổi: thuê mặt bằng, điện, nước, lương, bảo hiểm, bảo trì, quảng cáo; tạo chi phí lặp lại theo kỳ
139. Lãi lỗ theo ngày và tháng: doanh thu đã thu trừ chi phí vận hành, lương, bảo trì và chi phí khác
140. Sổ đối soát theo ngày: tổng thu theo hình thức, cọc nhận và hoàn, thu chi tiền mặt, chênh lệch với số đếm thực tế
141. Báo cáo lấp đầy theo thời gian: tỷ lệ theo ngày, tuần, tháng, theo cỡ ngăn và theo khu; ngăn trống lâu nhất
142. Báo cáo giữ chân: tỷ lệ gia hạn, số ngăn trả trong kỳ, thời gian thuê trung bình theo cỡ và nguồn
143. Báo cáo giá: giá trung bình mỗi m² và mỗi ngăn, chênh lệch so với giá niêm yết, ảnh hưởng của ưu đãi
144. Báo cáo hết kỳ: số hợp đồng hết kỳ theo tháng, tỷ lệ gia hạn đúng hạn, trễ ân hạn, bỏ ngăn
145. Báo cáo cọc: tổng cọc đang giữ theo hợp đồng, cọc đã hoàn, cọc trừ hư hại; **báo riêng và không cộng vào doanh thu**
146. Báo cáo thu trước: **tiền thuê đã thu cho kỳ chưa hết là nghĩa vụ phục vụ, báo riêng và không cộng vào doanh thu kỳ sau**
147. Báo cáo sự cố và khiếu nại theo loại, khu, tháng
148. **(mới)** **Dự báo lấp đầy và doanh thu:** từ các hợp đồng sắp hết, tỷ lệ gia hạn các kỳ trước và người đang chờ, ước tính số ngăn trống và doanh thu những tháng tới; chỉ là ước tính
149. Doanh thu theo nguồn và theo cỡ ngăn; **mục tiêu doanh thu tháng** với tiến độ
150. So sánh cùng kỳ năm trước và điểm hòa vốn tháng
151. Xuất báo cáo Excel hoặc PDF nội bộ

## Nhóm 16 Hồ sơ cơ sở, chính sách và công cụ chung
152. Hồ sơ cơ sở: tên, mô tả, SĐT, địa chỉ, giờ mở cửa, người đại diện, tổng diện tích
153. Quy tắc vận hành: số ngày ân hạn, số ngày giữ chỗ tối đa, số ngày báo trước khi trả ngăn, ngưỡng cảnh báo ngăn trống lâu, ngưỡng không ra vào, mức phí gia hạn muộn
154. Chính sách soạn một lần: trả ngăn sớm, hoàn cọc, hết kỳ và ân hạn, hàng cấm, trách nhiệm với đồ trong ngăn; bạn tự soạn, hiện khi ký và trên phiếu chia sẻ
155. Ngày nghỉ và ngày lễ dùng khi tính giờ mở cửa và khu thông báo
156. Thông tin nhận chuyển khoản: chọn ngân hàng từ danh mục, số tài khoản, tên chủ tài khoản
157. Tìm kiếm toàn cục ngăn, người thuê, hợp đồng, phiếu, hàng bán, không dấu
158. Danh sách việc cần làm có lặp lại, ghi chú nhanh, checklist mở cửa và đóng cửa do bạn tự soạn
159. Cấu hình chung: múi giờ của cơ sở, giờ chốt ngày, đơn vị diện tích mặc định, số ngày giữ nhật ký

## Nhóm 17 Tab Tài khoản và cài đặt
160. Hồ sơ tài khoản: tên, email, SĐT, ngôn ngữ; thanh đầu app hiện tên tài khoản
161. Quản lý tài khoản: đổi tên, SĐT, email đăng nhập (xác nhận bằng mật khẩu), đăng xuất mọi thiết bị
162. Thiết bị đã đăng nhập: danh sách, đăng xuất từ xa
163. Xóa tài khoản ngay trong app, có xác nhận mật khẩu; yêu cầu xóa cũng gửi được qua đường dẫn web
164. Đa ngôn ngữ Tiếng Việt và English cho giao diện
165. Light/Dark theme
166. Xuất dữ liệu hợp đồng, thu tiền, lấp đầy, đối soát qua trình chọn tệp của hệ thống (CSV, PDF nội bộ)

---

## Data schema (máy chủ)

Máy chủ là nơi lưu dữ liệu chính. App giữ bản sao nhỏ trong Room chỉ để hiển thị danh sách vừa xem. Khóa chính UUID; tiền là **số nguyên đồng**; kích thước lưu **số nguyên cm**, diện tích lưu **cm²**, thể tích lưu **cm³**; ngày bắt đầu và hết kỳ lưu dạng ngày; thời gian lưu dạng giờ chuẩn kèm múi giờ của cơ sở; mọi bảng có `createdAt`, `updatedAt`, và `deletedAt` cho dữ liệu xóa mềm; **một cơ sở nên không có `siteId`**.

```
Account(id, email, passwordHash, displayName, phone, language, mustChangePassword, createdAt, deletedAt)   -- mỗi tài khoản sở hữu một cơ sở; MỌI bảng dữ liệu bên dưới có thêm cột accountId (chủ sở hữu), mọi truy vấn lọc theo accountId lấy từ token
ResetCode(id, accountId, codeHash, expiresAt, usedAt, attempts, sentCount)
RefreshSession(id, accountId, deviceName, tokenHash, expiresAt, revokedAt)
AlertPref(id, accountId, kind, enabled, leadMinutes, hideTenantName)
AlertState(id, dedupeKey, kind, refId, firstSeenAt, handledAt, snoozedUntil)
SiteProfile(id, name, description, phone, address, totalAreaCm2, representativeName)   // một dòng
SiteRule(id, key, value)    // ân hạn, hạn giữ chỗ, ngày báo trước, ngưỡng ngăn trống lâu, ngưỡng không ra vào, mức phí gia hạn muộn
PolicyText(id, kind, text)
ClosedDate(id, date, reason)
BankCatalog(code, bin, name)
BankInfo(id, bankCode, accountNo, holderName)    // một dòng; phiếu lưu bản sao trong bankSnapshotJson
Zone(id, parentId, level[AREA|BUILDING|FLOOR|AISLE], code, name, openFrom, openTo)
UnitSize(id, name, lengthCm, widthCm, heightCm, listPriceMonth)
Unit(id, zoneId, sizeId, code, lengthCm, widthCm, heightCm, areaCm2, volumeCm3, kind, floorNo, tags, status[VACANT|RENTED|HELD|GRACE|LOCKED_HOLD|MAINTENANCE|RETIRED], note, mergedFromJson)
UnitStatusLog(id, unitId, status, at, byAccountId, reason)       // chỉ ghi thêm
Tenant(id, name, nameNoAccent, phone, email, address, kind, source, referrerId, groupId, note, tags, anonymizedAt)
TenantGroup(id, name)
EmergencyContact(id, tenantId, name, relation, phone)
AuthorizedPerson(id, tenantId, name, phone)
GoodsDeclaration(id, tenantId, contractId, text, agreedProhibited, at, byAccountId)
Lead(id, name, phone, needJson, source, callbackAt, note, convertedTenantId)
Hold(id, leadId, unitId, fee, startedAt, expiresAt, status, policySnapshot)
Tour(id, leadId, unitId, staffId, startAt, endAt, result, reason)
Waitlist(id, sizeId, leadId, position, addedAt)
Contract(id, tenantId, unitId, kind, startDate, endDate, cycle, pricePerCycle, deposit, status[DRAFT|ACTIVE|GRACE|ENDED|TRANSFERRED], termsSnapshot, policySnapshot, byAccountId)
ContractPeriod(id, contractId, fromDate, toDate, price, billId, paidAt)
ContractMove(id, contractId, fromUnitId, toUnitId, at, adjustAmount, reason)
GraceStep(id, contractId, step, at, byAccountId, note)           // chỉ ghi thêm
ContactLog(id, contractId, tenantId, at, channel, result, note, byAccountId)
Inventory(id, contractId, at, witnessAStaffId, witnessBStaffId, itemsText)
AccessLog(id, unitId, contractId, personName, authorizedId, inAt, outAt, afterHours, approvedBy, note, byAccountId)
Inspection(id, scopeJson, itemsJson, at, staffId)
Incident(id, unitId, kind, description, at, resolvedAt, resolution, byAccountId)
Complaint(id, tenantId, unitId, kind, description, status, resolution, openedAt, closedAt)
SecurityDevice(id, kind, zoneId, code, status)
SecurityCheck(id, deviceId, at, staffId, note)
Bill(id, tenantId, kind, refId, subtotal, discount, total, roundingDiff, bankSnapshotJson, status[OPEN|PAID|FREE|CANCELLED], freeReason, paidAt, policySnapshot)
Payment(id, billId, kind, method[CASH|TRANSFER|FREE], amount, at, byAccountId)         // chỉ ghi thêm
DepositEntry(id, contractId, kind[IN|OUT|DEDUCT], amount, reason, at, byAccountId)      // chỉ ghi thêm
Refund(id, paymentId, amount, reason, at, byAccountId)                                   // chỉ ghi thêm
Shift(id, openedAt, closedAt, openCash, countedCash, byAccountId)
CashEntry(id, shiftId, kind[IN|OUT], amount, reason, at)
Promotion(id, code, kind, value, conditions, validFrom, validTo, maxUses, usedCount)
Voucher(id, code, value, expiresAt, usedAt, billId)
ServiceItem(id, name, kind, price)
StockItem(id, code, name, unit, buyPrice, sellPrice, minQty, active)
StockMovement(id, itemId, kind[IN|SALE|LOSS|COUNT|ADJUST], qty, refId, at)              // chỉ ghi thêm
Supplier(id, name, phone, items)
Loan(id, tenantId, item, deposit, takenAt, returnedAt)
Facility(id, zoneId, kind, code, builtAt, lifespanYears, status)
FacilityLog(id, facilityId, kind[MAINTENANCE|REPAIR|INCIDENT], note, cost, at, vendorId, byAccountId)
Vendor(id, name, phone, trade)
UtilityReading(id, zoneId, month, kind[POWER|WATER], amount, cost)
Staff(id, name, phone, position, joinedAt, active)         // hồ sơ, không có tài khoản
StaffSchedule(id, staffId, date, fromTime, toTime, zoneId)
CommissionRule(id, basis, rate, clawbackDays)
CommissionEntry(id, staffId, contractId, amount, at)                                    // chỉ ghi thêm
Feedback(id, tenantId, stars, comment, at)
Expense(id, category, amount, at, note, recurringRule)
SalesTarget(id, month, amount)
TodoItem(id, title, dueAt, doneAt, repeatRule)
Note(id, body, at)
ChecklistRun(id, kind[OPEN|CLOSE|SAFETY|CLEAN], itemsJson, at, accountId)
AdminAction(id, accountId, action, entity, entityId, oldValue, newValue, at)
```

---

## Thiết kế API (đề xuất)

Đây là **hợp đồng đề xuất** để backend làm theo; nếu bạn đã có API, hãy gửi tài liệu để đối chiếu.

**Quy ước chung:** chỉ HTTPS; tiền tố `/v1`; JSON; header `Authorization: Bearer <access token>` và `Accept-Language`; thời gian trả theo chuẩn ISO 8601 kèm múi giờ; lỗi trả `{ "code": "...", "message": "..." }`; yêu cầu tạo hợp đồng, thu tiền, gia hạn, trả ngăn, xuất bán hàng và mọi ghi sổ có `Idempotency-Key`; danh sách phân trang theo con trỏ, có lọc `?q=&status=&from=&to=&limit=&cursor=`. **Mọi endpoint (trừ đăng nhập, đăng ký, xác minh email, quên và đặt lại mật khẩu, sức khỏe) yêu cầu đăng nhập; tài khoản chưa duyệt chỉ gọi được nhóm "Tài khoản của tôi".**

**Quy ước CRUD** cho mọi tài nguyên `R` trong các bảng bên dưới (trừ ghi chú riêng): `GET /v1/R` (danh sách, lọc, phân trang), `POST /v1/R` (tạo), `GET /v1/R/{id}` (xem), `PATCH /v1/R/{id}` (sửa một phần), `DELETE /v1/R/{id}` (xóa).
- **Xóa mềm** (`deletedAt`) cho dữ liệu có quan hệ; **từ chối xóa** (409) nếu còn bản ghi tham chiếu (ví dụ ngăn còn hợp đồng, người thuê còn hợp đồng đang hiệu lực).
- **Bảng chỉ ghi thêm** (thanh toán, hoàn tiền, sổ cọc, sổ kho, thưởng, nhật ký trạng thái, bước hết kỳ, lịch sử thao tác) **chỉ có `GET` và `POST`**; sửa sai bằng bản ghi đảo qua endpoint hành động, không có `PATCH` hay `DELETE`.
- Sửa và xóa bản ghi đã chốt (hóa đơn đã thu, ca đã đóng, hợp đồng đã kết thúc) bị chặn hoặc cần endpoint mở lại có lý do và ghi `AdminAction`.

### Tài khoản, đăng nhập, đăng ký, quên mật khẩu

| Chức năng | Endpoint đề xuất | Ghi chú |
|---|---|---|
| Đăng ký | `POST /v1/auth/register` {email, password, displayName, phone} → 201 {accessToken, refreshToken, mustChangePassword} | Tạo `Account` và đăng nhập luôn, không xác minh email, không duyệt; email trùng trả lỗi rõ để người dùng đăng nhập thay vì đăng ký; giới hạn số lần theo IP |
| Đăng nhập | `POST /v1/auth/login` → {accessToken, refreshToken, mustChangePassword} | Sai thông tin trả lỗi chung; giới hạn số lần thử |
| Làm mới, đăng xuất | `POST /v1/auth/refresh`, `/auth/logout`, `/auth/logout-all` | Refresh token xoay vòng, thu hồi khi dùng lại |
| Quên mật khẩu | `POST /v1/auth/forgot` {email} → 202, `POST /v1/auth/reset` {email, code, newPassword} | Phản hồi như nhau dù email có tồn tại; mã dùng một lần; đặt lại xong thu hồi mọi phiên |
| Đổi mật khẩu | `POST /v1/auth/change-password` {current, new} | Thu hồi các phiên khác |
| Tài khoản của tôi | `GET /v1/me`, `PATCH /v1/me` (tên, SĐT, email, ngôn ngữ), `DELETE /v1/me` (kèm mật khẩu), `GET /v1/me/sessions`, `DELETE /v1/me/sessions/{id}` | Xóa tài khoản trong app; có thêm đường dẫn web nhận yêu cầu xóa |
| Sức khỏe máy chủ | `GET /v1/health` → {status, apiVersion, minAppVersion} | Công khai |

### CRUD theo nhóm tính năng

| Nhóm tính năng | Tài nguyên và endpoint (đều theo quy ước CRUD, trừ khi ghi chú) | Hành động và ghi chú thêm |
|---|---|---|
| **Khởi động và hồ sơ cơ sở** | `/v1/site` (`GET`, `PUT` một dòng), `/v1/site/rules` (key-value: `GET`, `PUT /{key}`, `DELETE /{key}`), `/v1/policies` (CRUD), `/v1/closed-dates` (CRUD), `/v1/bank-info` (`GET`, `PUT`), `GET /v1/banks`, `/v1/setup-checklist` (`GET`, `PATCH /{step}`) | `GET /v1/banks` chỉ đọc; không xóa `/v1/site` |
| **Tổng quan** (chỉ đọc) | `GET /v1/dashboard?from=&to=`, `GET /v1/dashboard/revenue-series?range=&granularity=`, `GET /v1/dashboard/occupancy`, `GET /v1/dashboard/vacancy-by-size` | `range`: today, 7d, 14d, 1m, 3m, 6m, 1y, all, custom |
| **Khu thông báo** | `GET /v1/alerts?from=&to=`, `POST /v1/alerts/{key}/seen`, `/snooze`, `/done`, `GET`, `PATCH /v1/alerts/prefs` | Danh sách do máy chủ tính, không có `POST` tạo hay `DELETE`; trạng thái lưu ở máy chủ |
| **Sơ đồ ngăn** | `/v1/zones` (CRUD), `/v1/unit-sizes` (CRUD), `/v1/units` (CRUD), `GET /v1/units/{id}/status-log` | `POST /v1/units/bulk-create` (có `dryRun`), `POST /v1/units/merge`, `POST /v1/units/{id}/split`, `POST /v1/units/bulk-status`, `GET /v1/units/map?zoneId=`, `GET /v1/units/suggest?areaCm2=&volumeCm3=&tags=`; `DELETE` ngăn chỉ khi chưa từng có hợp đồng |
| **Người thuê** | `/v1/tenants` (CRUD), `/v1/tenant-groups` (CRUD), `/v1/tenants/{id}/emergency-contacts` (CRUD), `/v1/tenants/{id}/authorized-persons` (CRUD), `/v1/goods-declarations` (`GET`, `POST`, `PATCH` khi chưa gắn hợp đồng hiệu lực) | `POST /v1/tenants/{id}/anonymize`, `POST /v1/tenants/merge`; `DELETE /v1/tenants/{id}` là xóa thật theo yêu cầu, chỉ khi đã trả hết ngăn và hoàn cọc |
| **Giữ chỗ, tham quan, danh sách chờ** | `/v1/leads` (CRUD), `/v1/holds` (CRUD), `/v1/tours` (CRUD), `/v1/waitlist` (CRUD) | `POST /v1/leads/{id}/convert`, `POST /v1/holds/{id}/convert`, `/cancel`, `GET /v1/waitlist/match?unitId=`, `POST /v1/quotes` (không lưu) |
| **Hợp đồng thuê** | `/v1/contracts` (CRUD; `DELETE` chỉ khi DRAFT), `GET /v1/contracts/{id}/periods`, `GET /v1/contracts/{id}/timeline` | `POST /v1/contracts/{id}/activate`, `/renew`, `/prepay`, `/move`, `/end`, `/transfer`, `/pause`; `GET /v1/contracts/{id}/moves`; điều khoản và chính sách lưu bản sao vào hợp đồng |
| **Thu tiền** | `/v1/bills` (`GET`, `POST`, `GET /{id}`, `PATCH` khi OPEN, `DELETE` khi OPEN), `/v1/payments` (`GET`, `POST`), `/v1/refunds` (`GET`, `POST`), `/v1/deposit-entries` (`GET`, `POST`), `/v1/shifts` (`GET`, `GET /{id}`), `/v1/cash-entries` (CRUD trong ca đang mở) | `GET /v1/bills/{id}/payment-qr` → {amount, transferContent, qrPayload}; `POST /v1/bills/{id}/discounts`, `/reopen`; `POST /v1/shifts/open`, `/shifts/{id}/close`; `GET /v1/day-close?date=` |
| **Hết kỳ và xử lý** | `/v1/grace-steps` (`GET`, `POST`), `/v1/contact-logs` (CRUD), `/v1/inventories` (CRUD khi chưa chốt) | `GET /v1/contracts/overdue?days=`, `POST /v1/contracts/{id}/lock-hold`, `/unlock-hold` (chỉ đổi trạng thái ghi nhận) |
| **Ra vào và an toàn** | `/v1/access-logs` (CRUD; `PATCH` để ghi giờ ra; `DELETE` cần lý do), `/v1/inspections` (CRUD), `/v1/incidents` (CRUD), `/v1/complaints` (CRUD), `/v1/security-devices` (CRUD), `/v1/security-checks` (CRUD), `/v1/checklist-runs` (CRUD) | `GET /v1/units/no-access?days=`, `POST /v1/complaints/{id}/resolve` |
| **Dịch vụ phụ và bán hàng** | `/v1/services` (CRUD), `/v1/stock-items` (CRUD), `/v1/stock-movements` (`GET`, `POST`), `/v1/suppliers` (CRUD), `/v1/loans` (CRUD) | `POST /v1/stock/receive`, `/waste`, `/stocktake`, `POST /v1/sales` (tạo phiếu bán hàng); tồn là tổng sổ, không sửa trực tiếp |
| **Bảo trì và cơ sở vật chất** | `/v1/facilities` (CRUD), `/v1/facility-logs` (CRUD), `/v1/vendors` (CRUD), `/v1/utility-readings` (CRUD) | `GET /v1/facilities/due?days=`; phiếu sửa chữa đổi trạng thái ngăn qua `POST /v1/units/bulk-status` |
| **Nhân viên và ca** | `/v1/staff` (CRUD), `/v1/staff-schedules` (CRUD), `/v1/commission-rules` (CRUD), `/v1/commission-entries` (`GET`) | Hồ sơ nhân viên không có tài khoản; thưởng chỉ ghi thêm bằng máy chủ |
| **Ưu đãi và giữ chân** | `/v1/promotions` (CRUD), `/v1/vouchers` (CRUD; `DELETE` khi chưa dùng), `/v1/feedback` (CRUD) | `POST /v1/vouchers/{code}/redeem`, `GET /v1/pricing/suggestions` (chỉ gợi ý) |
| **Chi phí và báo cáo** | `/v1/expenses` (CRUD), `/v1/sales-targets` (CRUD), `GET /v1/reports/occupancy`, `/churn`, `/pricing`, `/expiry`, `/deposits`, `/prepaid`, `/incidents`, `/pnl`, `/recon`, `/forecast` | `GET /v1/reports/...?format=json|csv|pdf` |
| **Công cụ chung** | `/v1/todos` (CRUD), `/v1/notes` (CRUD), `GET /v1/search?q=`, `POST /v1/import/units`, `/import/price-list` (có `dryRun`) | Tìm kiếm không dấu |

**Backend phải làm đúng (không thuộc phần app):** băm mật khẩu bằng Argon2 hoặc bcrypt; giới hạn số lần thử đăng nhập, đăng ký và gửi mã; kiểm tra token và lọc theo accountId ở mọi endpoint (không để tài khoản này đọc dữ liệu tài khoản khác); mã đặt lại băm trong cơ sở dữ liệu; mọi ghi tiền, hợp đồng và sổ có idempotency; sao lưu định kỳ; không ghi dữ liệu cá nhân vào log; xóa thật khi xóa tài khoản hoặc khi cơ sở xóa hồ sơ người thuê.

---

## Điểm kỹ thuật cần cẩn thận

- **Đăng ký và cô lập dữ liệu (3):** đăng ký tạo tài khoản và phiên trong một giao dịch; mọi bảng có `accountId` và chỉ mục theo cột này; quên lọc `accountId` ở một endpoint là lộ dữ liệu giữa các tài khoản, nên lọc ở tầng truy cập dữ liệu chung chứ không rải từng endpoint.
- **Quên mật khẩu (4):** mã đặt lại ngẫu nhiên đủ mạnh, hết hạn ngắn, dùng một lần, giới hạn số lần thử; phản hồi không phân biệt email có hay không; đặt lại xong thu hồi mọi `RefreshSession`.
- **Ngày hết kỳ và gia hạn (65, 69):** mỗi kỳ là một `ContractPeriod` có `fromDate` và `toDate`; kỳ mới bắt đầu ngày sau `toDate` của kỳ trước; thu trước nhiều kỳ tạo nhiều dòng kỳ trong một giao dịch; ngày tính theo **múi giờ của cơ sở** lưu ở `SiteProfile`, kiểm thử ranh giới nửa đêm.
- **Hợp đồng có hiệu lực (66):** chỉ khi tổng `Payment` kỳ đầu và cọc đủ hoặc có lý do miễn phí; chuyển trạng thái hợp đồng và ngăn trong **một giao dịch**; hai request đồng thời hoặc gửi lại với cùng `Idempotency-Key` không tạo hai hợp đồng; **một ngăn chỉ có một hợp đồng ACTIVE hoặc GRACE** (ràng buộc duy nhất có điều kiện).
- **Giữ chỗ (58, 60):** một ngăn chỉ có một giữ chỗ còn hiệu lực; hết hạn xử lý bằng tác vụ định kỳ ở máy chủ; danh sách chờ chỉ gợi ý.
- **Gộp và tách ngăn (44):** chỉ khi các ngăn liên quan đang trống; giao dịch khóa các ngăn; ngăn cũ chuyển sang RETIRED giữ lịch sử.
- **Chuyển ngăn (71):** phần chênh theo số ngày còn lại của kỳ hiện tại, tính ở máy chủ; ngăn cũ chuyển sang chờ dọn; ghi `ContractMove`.
- **Trả ngăn và cọc (72, 81):** `DepositEntry` chỉ ghi thêm; số cọc đang giữ là tổng; trả sớm dùng **chính sách chụp lại lúc thu**; cọc không tính vào doanh thu.
- **Doanh thu và thanh toán (11, 79):** doanh thu tính theo **tiền đã thu** (`Payment` trừ `Refund`) theo ngày thu, loại bỏ cọc; tiền thuê trả trước là nghĩa vụ phục vụ **không cộng vào doanh thu kỳ sau** và báo riêng; hết kỳ chưa gia hạn **không sinh bản ghi nợ**.
- **Tiền và làm tròn:** tổng tính một lần ở cuối rồi làm tròn một lần, phần chênh vào `roundingDiff`; phí gia hạn muộn tính tại thời điểm thu theo số ngày trễ và quy tắc lúc đó, lưu vào phiếu.
- **Quy trình hết kỳ (89, 93):** chỉ ghi nhận các bước và trạng thái; `GraceStep` chỉ ghi thêm; không có endpoint tự khóa, lấy đồ hay thanh lý.
- **Khu thông báo (23, 24):** máy chủ tính danh sách từ dữ liệu hiện tại mỗi lần gọi, mỗi việc có khóa trùng `dedupeKey` (loại, đối tượng, mốc); trạng thái đã xem, hoãn, xong lưu ở máy chủ nên dùng chung giữa các máy; không có tác vụ nền trên máy.
- **Chống lặp thao tác:** nút tạo hợp đồng, thu tiền, gia hạn, trả ngăn, đóng ca khóa trong lúc đang gửi, gửi lại dùng cùng `Idempotency-Key`; lỗi mạng giữa chừng phải hỏi lại máy chủ trạng thái thật trước khi cho thử lại.
- **Xóa và CRUD an toàn:** `DELETE` trên dữ liệu có quan hệ là xóa mềm và bị từ chối khi còn tham chiếu; bảng chỉ ghi thêm không có `PATCH` và `DELETE`; mọi sửa hoặc xóa dữ liệu nhạy cảm ghi `AdminAction`.
- **Thưởng cho thuê mới (128):** `CommissionEntry` chỉ ghi thêm, sinh một lần khi hợp đồng có hiệu lực và kỳ đầu đã thu đủ; trả ngăn trong số ngày `clawbackDays` tạo dòng âm theo quy tắc.
- **Quyền riêng tư người thuê (46, 54):** chỉ thu thông tin cần thiết; **ẩn danh** thay tên, SĐT, email, địa chỉ và khai báo hàng bằng giá trị rỗng, giữ số liệu tổng hợp; xóa thật khi có yêu cầu, sau khi trả ngăn và hoàn cọc.
- **Tìm kiếm không dấu (157):** lưu thêm cột tên không dấu viết thường; tìm mã ngăn và SĐT theo khớp đúng trước.
- **Hiệu năng:** nhật ký ra vào có thể lên hàng trăm nghìn dòng; chỉ mục theo (ngăn, ngày), (hợp đồng, ngày), (trạng thái, ngày hết kỳ); báo cáo chạy ở máy chủ; sơ đồ tải theo khu.
- **Kiểm thử:** đăng ký trùng email; hai tài khoản cố đọc dữ liệu của nhau bằng id đoán được (phải bị từ chối); quên mật khẩu rồi đăng nhập thiết bị cũ; hai lần gửi liên tiếp khi tạo hợp đồng, thu tiền và gia hạn (không trùng); hai request đồng thời cùng thuê một ngăn; giữ chỗ hết hạn; hết kỳ đúng nửa đêm; chuyển ngăn giữa kỳ; trả sớm hoàn theo chính sách cũ sau khi đổi chính sách; hoàn cọc có trừ hư hại; gộp rồi tách ngăn; xóa bản ghi còn tham chiếu (phải bị từ chối); mất mạng và hết phiên giữa chừng lúc đang nhập phiếu; khu thông báo khi lâu không mở app; ẩn danh người thuê.

---

## Quản trị và tài khoản

- **Không viết tên đăng nhập và mật khẩu mặc định vào mã app hay tài liệu công khai;** bắt buộc đổi ở lần đầu.
- **Đăng ký tự do, vào luôn:** không xác minh email, không duyệt; đổi lại phải chống tạo tài khoản hàng loạt (giới hạn theo IP, có thể thêm CAPTCHA phía máy chủ) và tách dữ liệu tuyệt đối giữa các tài khoản.
- **Giới hạn số lần thử đăng nhập, đăng ký và gửi mã;** dùng mật khẩu mạnh; một tài khoản có toàn quyền (hoàn tiền, miễn phí, mở lại phiếu) nên mật khẩu cần giữ kín.
- **Cung cấp cho người duyệt Google Play tài khoản thử** thuộc môi trường thử (không cần đăng ký mới) và hướng dẫn cách đăng ký.
- **Lịch sử thao tác** (`AdminAction`) ghi những việc nhạy cảm như hoàn tiền, miễn phí, giảm giá lớn, mở lại phiếu, sửa giá, xóa dữ liệu.

## Cách dùng thực tế

- Mở app đầu ngày và vài lần trong ngày để xem khu thông báo ở màn Tổng quan, vì app không tự nhắc khi đóng.
- Máy quầy nên cắm sạc, dùng mạng ổn định và có phương án dự phòng (sổ giấy) khi mất mạng.
- **Ghi ra vào và tình trạng ngăn bằng chữ kỹ lúc nhận và lúc trả ngăn,** vì không có ảnh; cho người thuê xem và đồng ý bằng ô tick.
- Soạn **điều khoản thuê, chính sách hết kỳ, hoàn cọc và trách nhiệm với đồ trong ngăn** rõ ràng với chuyên gia pháp lý, cho người thuê đọc trước khi trả tiền.
- Tuyệt đối **không tự mở ngăn hay lấy đồ** của người thuê ngoài quy trình pháp lý bạn đã được tư vấn; app chỉ ghi nhận.
- Đối chiếu sao kê ngân hàng với bản ghi thu (140) cuối ngày.
- Máy chủ là chi phí và trách nhiệm vận hành của bạn: thuê máy chủ, dịch vụ gửi email, sao lưu, vá bảo mật, xử lý yêu cầu xóa dữ liệu. Máy chủ ngừng thì app không dùng được.

## Hệ quả khi áp các quy tắc của bạn

- **Cần mạng và máy chủ:** mất mạng ở quầy là ngừng nhập liệu; chi phí vận hành máy chủ và email nằm ở bạn.
- **Đăng ký không xác minh email:** ai cũng tạo được tài khoản bằng email bất kỳ, kể cả email của người khác; nếu quên mật khẩu mà email sai thì không đặt lại được. Chấp nhận để đơn giản; nếu về sau gặp lạm dụng, thêm xác minh email.
- **Không ảnh:** không ảnh ngăn hay đồ trong ngăn; tranh chấp chỉ có bằng chứng chữ.
- **Không điều khiển khóa, không camera:** việc khóa giữ ngăn và an ninh làm ngoài app.
- **Thông báo chỉ trong app:** không nhắc khi app đóng; người thuê không nhận thông báo từ app.
- **Không sổ nợ, không trả góp:** tiền thuê thu trước từng kỳ; người thuê muốn trả dần phải chọn kỳ ngắn (tuần) hoặc xử lý ngoài app.
- **Không hóa đơn, không thuế:** cơ sở cần giải pháp riêng.
- **Người thuê không có tài khoản:** mọi thao tác do nhân viên nhập.
- **Quyền ngang nhau:** không phân quyền chủ kho và nhân viên quầy.

## Lưu ý khi đăng Google Play

- Category **Business** hoặc **Productivity**. Mô tả xoay quanh "quản lý ngăn cho thuê, hợp đồng thuê, thu tiền theo kỳ và doanh thu cho kho cho thuê nhỏ".
- Nói rõ app dành cho **chủ kho và nhân viên quầy**, không dành cho người thuê.
- **Không tuyên bố quá mức:** không hứa "an toàn tuyệt đối", "bảo hiểm hàng", "tự động khóa ngăn".
- **Không viết** "thanh toán trực tuyến", "xuất hóa đơn", "người thuê tự thuê trong app", "nhắc người thuê gia hạn", "bảo mật tuyệt đối".
- **Khai Data safety theo thực tế** (xem mục chuẩn bị chính sách, điểm 5) và có chính sách quyền riêng tư, đường dẫn xóa tài khoản, xóa tài khoản trong app.
- Ghi trong app: "điều khoản, chính sách hết kỳ và nội dung đồng ý do bạn tự soạn và tự chịu trách nhiệm; kiểm tra quy định tại địa phương".
- **Tài khoản thử cho người duyệt** (xem điểm 2). Ảnh chụp màn hình dùng dữ liệu thử trung tính; soạn trang cửa hàng bằng tiếng Việt và tiếng Anh.

---

## Nội dung gợi ý cho trang cửa hàng Google Play

**Tên (tối đa 30 ký tự):** LockerYard: Storage Unit Manager

**Mô tả ngắn (tối đa 80 ký tự):**
Quản lý ngăn kho cho thuê: sơ đồ, hợp đồng, gia hạn, thu tiền.

**Mô tả đầy đủ (tiếng Việt):**

LockerYard giúp chủ dãy kho cho thuê nhỏ biết ngăn nào đang trống, hợp đồng nào sắp hết kỳ và hôm nay thu được bao nhiêu. Dữ liệu lưu trên máy chủ riêng của bạn, nhiều thiết bị dùng chung; cần tài khoản (đăng ký trong app, dùng ngay).

• Sơ đồ khu, dãy, ngăn, tự tính m² và m³, tô màu theo trạng thái, gộp và tách ngăn
• Hồ sơ người thuê, người được phép vào ngăn, khai báo loại hàng
• Giữ chỗ có thời hạn, lịch xem kho, danh sách chờ theo cỡ ngăn, gợi ý ngăn theo nhu cầu
• Hợp đồng thuê theo tuần, tháng, quý; thu trước kỳ đầu và cọc, gia hạn, chuyển ngăn, trả ngăn
• Quy trình hết kỳ: ân hạn, ghi các lần liên hệ, kiểm kê có người chứng kiến
• Nhật ký ra vào, kiểm tra định kỳ, sự cố và khiếu nại
• Thu tiền, hiện mã QR chuyển khoản cho người thuê quét, ca và quỹ tiền mặt
• Bán thùng carton, dịch vụ phụ, kho vật tư
• Bảo trì cơ sở, nhân viên và ca, báo cáo lấp đầy, giữ chân, doanh thu mỗi m²
• Khu thông báo ngay trên màn hình chính: hợp đồng sắp hết kỳ, lịch xem kho, cọc cần hoàn
• Biểu đồ doanh thu hôm nay, 7 ngày, 14 ngày, 1 tháng, 3 tháng, 6 tháng, 1 năm
• Tiếng Việt và English, giao diện sáng và tối

Lưu ý: ứng dụng là công cụ quản lý cho chủ kho, không điều khiển khóa hay camera, không xử lý thanh toán, không xuất hóa đơn, không lưu ảnh, không gửi thông báo cho người thuê. Cần mạng để sử dụng.

**Short description (EN, 80 chars):**
Self-storage unit manager: unit map, rentals, renewals, payments.

**Full description (EN, tóm tắt):** viết tương ứng bản tiếng Việt, nhấn mạnh: "for self-storage owners and front-desk staff, not for tenants", "requires your own server and an account (sign up in the app and start right away)", "records payments you received, does not process payments or issue invoices", "does not control locks or cameras", "QR code is for display only", "alerts appear inside the app on the home screen only, no system notifications", "no photos are stored".
