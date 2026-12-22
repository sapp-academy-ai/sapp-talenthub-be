---
description: "Tin đóng biến gần như tức thì nhờ lệnh làm mới có khoá, khoảng tin cũ tối đa ~2 phút khi không có lệnh; ẩn tin chưa tới ngày mở và tin Base không đang tuyển"
---

# Web tuyển dụng chỉ hiện tin đang tuyển, tin đóng biến gần như tức thì

Intent: kb/intent/2026-12-22-an-tin-dong-tuc-thi.md
Sửa tiêu chí 3 và 9 của kb/specs/2026-12-21-api-tin-tuyen-dung.md (đọc spec đó cùng spec này); quyết định sync Base:
kb/decisions/2026-12-21-sync-base-o-talenthub.md (thêm cột `trang_thai` tuỳ chọn cho tab `tin_base`).

Đo ngày 2026-12-22: tin 26010 đóng lúc 18:14:50 (`nhat_ky` DONG_TIN), 18:20 vẫn còn thấy trên web, 18:30 đã biến: bộ lọc
đúng, lỗi là độ trễ bộ đệm (BE 5 phút kiểu lượt-đầu-vẫn-nhận-bản-cũ, FE thêm 60 giây).

## Mục tiêu

1. TA đóng tin trên TalentHub thì tin biến khỏi danh sách, trang chi tiết và không còn nhận hồ sơ trong vài giây. → Expected 1
2. Việc báo đóng tin không tới được BE (mạng, HR sửa tay Sheet) thì tin vẫn biến trong khoảng 1–2 phút, trang vẫn không
   treo khi Google chậm. → Expected 2
3. Tin TalentHub chưa tới ngày mở và tin Base có trạng thái không phải đang tuyển không hiện. → Expected 3

## Ràng buộc

- Lệnh làm mới chỉ chạy khi `JOBS_REFRESH_SECRET` có giá trị; để trống (mặc định) thì lệnh không tồn tại với người gọi.
  Khoá so sánh với thời gian không đổi, không bao giờ xuất hiện trong log hay câu trả lời. Khoá từ 16 ký tự trở lên (ngắn
  hơn: BE không khởi động); `JOBS_FE_REVALIDATE_URL` là https (http chỉ nhận localhost, 127.0.0.1).
- Lệnh làm mới không đốt hạn mức Google: gọi dồn dập chỉ gây tối đa một lần đọc Google tại một thời điểm và có khoảng nghỉ
  tối thiểu giữa hai lần đọc thật (tính từ lúc lần trước kết thúc, kể cả lần nối đuôi và lần hẹn sau 429): dòng lệnh liên
  tục trong N giây tốn tối đa ceil(N / khoảng nghỉ) + 1 lần đọc và chừng đó lần gọi FE (xem tiêu chí 3).
- Gọi FE làm mới thất bại (lỗi, chậm, chưa cấu hình) không làm lệnh của BE lỗi 5xx và không chặn quá vài giây.
- Giữ bảo đảm cũ: Google chậm hay sập không làm treo trang hay lượt nộp hồ sơ; có bản tốt gần nhất thì dùng nó.
- Tương thích: mọi biến môi trường mới có mặc định, `.env` đang chạy (kể cả đặt `JOBS_CACHE_SECONDS=300`) không phải sửa
  và không làm BE hỏng khi khởi động; dạng trả về của `GET /api/jobs`,
  `GET /api/jobs/:id`, `POST /api/applications` giữ nguyên; tab `tin_base` không có cột `trang_thai` thì hành vi như cũ.
- BE không phụ thuộc PR của repo khác: thiếu Apps Script hay FE mới, tin đóng vẫn biến theo khoảng làm mới ngắn.
- Ngày tính theo giờ Việt Nam.

## Tiêu chí chấp nhận

1. Khi đã cấu hình khoá và có người gọi `POST /api/jobs/refresh` kèm khoá đúng, thì BE bỏ bản tin đang giữ, đọc lại Google
   và trả 200 `{ok:true}`; lượt hỏi danh sách, chi tiết và nộp hồ sơ ngay sau đó không còn tin vừa đổi sang "Đóng". → Expected 1
2. Khi khoá thiếu hoặc sai, thì trả 401 và BE không đọc Google; khi `JOBS_REFRESH_SECRET` trống, thì đường này trả 404 như
   đường không có, kể cả khi gửi khoá. → Expected 1
3. Khi lệnh làm mới bị gọi nhiều lần liền nhau, thì lệnh tới lúc đang có một lượt đọc chạy chờ đúng một lượt đọc nối đuôi
   (mọi lệnh tới trong lúc đó dùng chung lượt nối đuôi) và nhận 200 khi lượt đó xong, nên thay đổi xảy ra giữa chừng không
   bị bỏ sót. Lượt nối đuôi bắt đầu khi lượt kia đã xong và đã qua khoảng nghỉ `JOBS_REFRESH_MIN_INTERVAL_SECONDS`
   (mặc định 10) kể từ lúc lượt kia kết thúc, nên người gọi chờ tối đa phần còn lại của lượt đang chạy + khoảng nghỉ + một
   lượt đọc; một cụm lệnh đọc Google tối đa hai lần. Lệnh tới lúc không có lượt nào đang chạy mà còn trong khoảng nghỉ
   nhận 429 kèm `retry-after`, không lần nào là 500, và BE hẹn một lượt đọc khi hết khoảng nghỉ (nhiều 429 chỉ một lượt;
   xong thì gọi FE như tiêu chí 4) để không ai phải gọi lại. Gọi lại đúng lúc khoảng nghỉ hết mà lượt hẹn chưa bắt đầu thì
   gộp vào lượt hẹn đó; gọi lại sau khi nó đã bắt đầu thì lượt kế chờ hết khoảng nghỉ, không bao giờ hai lượt sát nhau. → Expected 1
4. Khi đã cấu hình `JOBS_FE_REVALIDATE_URL` và `JOBS_FE_REVALIDATE_SECRET`, thì sau khi làm mới xong BE gọi URL đó một
   lần (khoá gửi trong header, không trong URL) với thời hạn chờ ngắn; khi FE lỗi, chậm hay trả không phải 2xx, thì lệnh
   của BE vẫn 200 và log cảnh báo. Khi hai biến này trống (mặc định), thì BE bỏ qua bước này. → Expected 1
5. Khi Google lỗi lúc đọc lại theo lệnh làm mới, thì BE giữ bản cũ, trả 502 `UPSTREAM_FAILED` cho lệnh đó và các lượt hỏi
   khác vẫn nhận bản cũ như trước. → Expected 1 (giữ bảo đảm cũ)
6. Khi không có lệnh làm mới (Apps Script chưa nối, HR sửa tay Sheet), thì tin đóng biến khỏi mọi câu trả lời của BE trong
   `JOBS_CACHE_SECONDS` (mặc định đổi từ 300 xuống 60) cộng một lần đọc, và tuyệt đối không quá `JOBS_CACHE_MAX_AGE_SECONDS`
   (mặc định 120, không phụ thuộc `JOBS_CACHE_SECONDS`). `JOBS_CACHE_SECONDS` lớn hơn tuổi tối đa (vd. `.env` cũ đặt 300)
   không làm BE hỏng: bị kẹp xuống một nửa tuổi tối đa (60 với mặc định, để vẫn còn đoạn trả bản cũ lúc đọc nền) và log một
   cảnh báo nêu cả hai giá trị; giá trị đặt rõ không lớn hơn tuổi tối đa giữ nguyên. JD (file Drive) vẫn đọc lại
   không thường hơn mỗi 300 giây, không bị rút ngắn theo. Cách hai việc đi chung: bản tin tuổi dưới 60 giây dùng thẳng; tuổi từ 60 đến 120 giây vẫn trả ngay bản
   cũ và đọc lại ở nền (như hôm nay); tuổi quá 120 giây thì lượt hỏi kế tiếp chờ lượt đọc lại, tối đa
   `JOBS_REFRESH_WAIT_SECONDS` (mặc định 5), hết hạn chờ vẫn trả bản tốt gần nhất. → Expected 2
7. Khi Google chậm hơn hạn chờ ở tiêu chí 6 hay lỗi, thì danh sách, chi tiết và nộp hồ sơ vẫn trả trong hạn chờ đó với bản
   tốt gần nhất; chưa từng có bản nào thì 502 như tiêu chí 10 của spec cũ. → Expected 2 (giữ bảo đảm cũ)
8. Khi tin TalentHub có "Mở", "Công khai", còn hạn nhưng `ngay_mo` sau hôm nay (giờ VN), thì tin không hiện ở danh sách,
   chi tiết, danh mục và không được coi là tin đang hiện khi nộp hồ sơ; từ 00:00 ngày `ngay_mo` thì hiện. Thay phần điều kiện
   hiện của tiêu chí 3 spec cũ. → Expected 3
9. Khi tab `tin_base` có cột `trang_thai`, thì chỉ dòng có giá trị nghĩa là đang tuyển mới hiện (so không phân biệt hoa
   thường và dấu cách thừa); dòng trống hay giá trị khác thì ẩn. Khi không có cột này, thì mọi dòng hợp lệ hiện như cũ.
   Giá trị nhận là điểm cần làm rõ 1. → Expected 3

## Rủi ro cần test phủ

1. Khoá rỗng, thiếu header, sai một ký tự, sai độ dài, rất dài, ký tự lạ: luôn 401 (hoặc 404 khi tắt), không so sánh lộ
   thời gian, khoá không xuất hiện trong log.
2. Lệnh làm mới khi `JOBS_REFRESH_SECRET` trống: 404 và không đọc Google; kể cả gửi header khoá.
3. 20 lệnh cùng lúc rồi nối tiếp: số lần đọc Google theo đúng tiêu chí 3, không 500; thay đổi xảy ra khi lượt đọc trước đang
   chạy vẫn hiện sau đó; lệnh 429 tự được đọc lại khi hết khoảng nghỉ; dòng lệnh đều đặn dài hơn khoảng nghỉ (đồng hồ giả)
   không có hai lượt đọc cách nhau chưa đủ khoảng nghỉ, kể cả gọi lại đúng lúc lượt hẹn sau 429; đường làm mới không có header CORS dù viết hoa/thường
   hay có dấu / cuối.
4. FE revalidate trả 500, treo quá hạn, URL sai: lệnh BE vẫn 200, log có cảnh báo, không treo quá hạn chờ.
5. Bản đệm tuổi 59, 61, 119, 121 giây (đồng hồ giả): đúng nhánh dùng thẳng / trả cũ và đọc nền / chờ đọc lại.
6. Google treo khi bản tuổi >120 giây: chờ tối đa `JOBS_REFRESH_WAIT_SECONDS` rồi trả bản cũ; Google sập sau khi đã có bản: không 500.
7. Làm mới xong lúc đang có lượt đọc nền: kết quả cũ của lượt nền không ghi đè bản mới.
8. Biên `ngay_mo`: hôm qua, hôm nay, ngày mai, trống hay sai dạng, 23:59 và 00:00 giờ VN khi máy chủ chạy UTC.
9. `trang_thai` Base: đúng giá trị mở, hoa/thường lẫn dấu cách, trống, giá trị lạ; cột có tiêu đề nhưng thiếu ở một số dòng; không có cột.
10. Câu trả lời của lệnh làm mới và log không chứa dữ liệu ứng viên hay nội dung tin.

## Cần làm rõ

Đã chốt hết (chủ việc duyệt spec, 2026-12-22):

1. **Giá trị `trang_thai` của Base nghĩa là đang tuyển:** "Mở", "Đang tuyển", `open`, `active` (không phân biệt hoa thường,
   bỏ khoảng trắng hai đầu); mọi giá trị khác ẩn. Phía HR khớp theo khi viết script sync.
2. **Tin "Mở", "Công khai" nhưng `han_dang_web` trống** (tin 26004): giữ ẩn, nhắc TA điền hạn. Spec này không đổi hành vi đó.
3. **Header `cache-control: public, max-age=60`** của `GET /api/jobs`: giữ nguyên (FE gọi từ máy chủ).
4. **Việc ở repo khác (BE không phụ thuộc):**
   - `sapp-talenthub-demo` (Apps Script HR): sau `apiDongTin`, `apiLamMoiTin`, `apiTaoTin` gọi `POST <BE>/api/jobs/refresh`
     với header `x-refresh-secret: <khoá>`; lỗi gọi chỉ ghi log, không làm hỏng việc đóng tin; không chờ quá vài giây.
   - `sapp-careers` (FE): một đường làm mới theo yêu cầu (on-demand revalidate) nhận `POST` kèm khoá trong header, làm mới
     danh sách và trang chi tiết tin; trả 2xx khi xong. Địa chỉ đường này và khoá là `JOBS_FE_REVALIDATE_URL`,
     `JOBS_FE_REVALIDATE_SECRET` của BE.
   - Mỗi repo ghi intent riêng trỏ về intent này.
