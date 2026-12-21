---
description: "Sync tin Base E-Hiring vào tab riêng + đọc tab job TalentHub; API hiển thị tin gộp hai nguồn; nộp hồ sơ đối chiếu tin đang hiện"
---

# API hiển thị tin tuyển dụng

Intent: kb/intent/2026-12-21-api-tin-tuyen-dung.md

## Mục tiêu

1. Trang tuyển dụng lấy được danh sách tin đang hiện và danh mục bộ lọc, không cần tin viết cứng. → AC1
2. Chỉ tin đang tuyển công khai, còn hạn mới ra ngoài; mọi tin khác như không tồn tại. → AC2
3. Trang tuyển dụng lấy được chi tiết một tin, gồm JD hiện được an toàn và vài tin khác. → AC3, AC4
4. Hồ sơ nộp vào gắn đúng tin, và khi bật công tắc thì tin không còn hiện không nhận hồ sơ. → AC5
5. Trang chịu được nhiều lượt xem mà không vượt hạn mức Google, tin mới hiện trong vài phút. → AC6
6. Tin đang đăng trên Base có bản sao trong `ATS_Data`, tự làm mới định kỳ, làm mới tay được. → AC7
7. Trang thấy tin của cả Base và TalentHub; mỗi nguồn bật tắt độc lập. → AC8

## Ràng buộc

- Base: chỉ gọi các API đọc (`opening/list`, `opening/get`, danh sách phòng ban, văn phòng); không bao giờ tạo, sửa, xoá tin
  hay ứng viên trên Base. Token Base chỉ nằm trong biến môi trường, không vào log, không vào repo.
- `ATS_Data`: BE chỉ ghi vào tab sync Base (tên cấu hình được) và các tab đang ghi hôm nay; không ghi tab `job`, `jd`,
  `tin_dang`, không sửa file JD.
- API đọc là công khai: chỉ trả trường của tin đăng (mã, nguồn, tên vị trí, phòng ban, bộ phận, địa điểm và địa chỉ, loại
  hình, cấp bậc, thu nhập, ngày mở, hạn, JD). Không bao giờ trả TA phụ trách, email Hiring Manager, người quản lý tin trên
  Base, số lượng cần tuyển, SLA, mã order, lý do đóng, talent pool, link Drive, dữ liệu ứng viên.
- JD là HTML do người soạn: trước khi trả ra bỏ mọi thứ chạy được hay tải từ ngoài (script, style, thuộc tính sự kiện,
  link không phải http/https/mailto, iframe, form).
- Không thêm quyền Google mới. Thiếu token Base thì BE vẫn chạy: sync tắt, chỉ hiện tin TalentHub.
- Tương thích: `POST /api/applications` giữ nguyên tên trường, mã lỗi, dạng trả về; khi công tắc chặn tắt, hành vi như hôm
  nay. Mọi biến môi trường mới có mặc định, `.env` đang chạy không phải sửa.
- Ngày tính theo giờ Việt Nam.

## Tiêu chí chấp nhận

1. Khi hỏi danh sách tin, thì nhận mọi tin đang hiện của các nguồn đang bật, tin mở gần nhất lên đầu, mỗi tin có mã, nguồn,
   tên vị trí, phòng ban, địa điểm, loại hình, cấp bậc, thu nhập, ngày mở, hạn. → AC1, AC8
2. Khi hỏi danh sách tin, thì kèm danh mục phòng ban, địa điểm, loại hình, mỗi mục có số tin, chỉ đếm tin đang hiện. → AC1
3. Tin TalentHub hiện khi `trang_thai` là "Mở", `che_do_hien_thi` là "Công khai" và hôm nay không sau `han_dang_web`; tin
   Base hiện khi đang ở trạng thái đăng công khai trên Base và hôm nay nằm trong khoảng nhận hồ sơ. Khi thiếu mã, tên, hạn
   hay ngày không đọc được, thì tin không hiện. → AC2
4. Khi hỏi chi tiết bằng mã của tin không hiện hay mã không có, thì nhận 404 giống hệt nhau, không lộ tin có tồn tại. → AC2
5. Khi hỏi chi tiết một tin đang hiện, thì nhận các trường như ở danh sách, JD dạng HTML đã làm sạch, và tối đa 3 tin đang
   hiện khác, ưu tiên cùng phòng ban, không gồm chính tin đó. → AC3
6. Khi JD trống, không phải Google Docs (tin TalentHub), file bị xoá hay không đọc được, thì chi tiết vẫn trả 200 với JD
   rỗng, log ghi lý do. → AC3, AC4
7. Khi nộp hồ sơ với mã của tin đang hiện, thì tên vị trí lưu trong `ung_tuyen_website` là tên của nguồn tin, không phải tên
   form gửi. → AC5
8. Khi công tắc chặn bật và hồ sơ gửi mã không phải tin đang hiện, thì bị từ chối 400 `INVALID_INPUT` ở trường `job_id`,
   không tải CV, không ghi dòng nào. Khi công tắc tắt (mặc định), mã lạ vẫn được nhận như hiện nay. → AC5
9. Khi nhiều lượt hỏi tới trong khoảng làm mới (mặc định 5 phút, cấu hình được), thì BE chỉ đọc Google một lần cho mỗi
   nguồn và mỗi JD; sau khoảng đó thay đổi hiện ở lượt hỏi kế tiếp. → AC6
10. Khi Google lỗi lúc làm mới, thì BE trả bản gần nhất nếu có; chưa từng có thì 502 `UPSTREAM_FAILED`. → AC6
11. Khi tới chu kỳ sync (mặc định 60 phút, cấu hình được) hoặc người vận hành chạy lệnh sync tay, thì tab sync chứa đúng các
    tin Base đang đăng công khai, mỗi tin một dòng có JD; tin đã đóng hay hết hạn trên Base không còn trong tab. → AC7
12. Khi Base lỗi, trả sai dạng hay hết giờ giữa chừng, thì tab sync giữ nguyên nội dung lần sync tốt gần nhất, log ghi lỗi
    (không có token). → AC7
13. Khi hai lần sync chạy chồng nhau (định kỳ và chạy tay), thì chỉ một lần ghi, tab không bị ghi lẫn. → AC7
14. Khi một nguồn bị tắt bằng cấu hình, thì tin của nguồn đó không hiện ở danh sách, chi tiết, và không được coi là tin đang
    hiện khi nộp hồ sơ. Khi cùng một mã có ở cả hai nguồn, thì tin TalentHub được dùng, log ghi cảnh báo. → AC8
15. Khi trang tuyển dụng (origin trong `CORS_ALLOWED_ORIGINS`) gọi API đọc, thì được phép; origin khác bị chặn. → AC1, AC3

## Rủi ro cần test phủ

1. JD chứa `<script>`, `onerror=`, `href="javascript:…"`, `<iframe>`, `<style>`: bị bỏ; định dạng cơ bản và link http giữ.
2. Mã tin lạ trong đường dẫn (có dấu, `../`, rất dài, ký tự đặc biệt): luôn 404, không 500, không gọi Google hay Base.
3. Lọc từng điều kiện một ở mỗi nguồn (trạng thái, chế độ hiển thị, hạn hôm qua, hôm nay, ngày mai, trống, sai dạng).
4. Biên ngày giờ VN: tin hạn hôm nay còn hiện lúc 23:59, mất lúc 00:00 hôm sau, kể cả máy chủ chạy UTC.
5. Tab `job` hay tab sync đổi thứ tự cột, thêm cột lạ: đọc đúng theo tên cột; thiếu cột cần thì báo lỗi rõ.
6. Sync: Base trả trang thứ hai (nhiều hơn một trang tin), Base lỗi giữa trang, Base trả dữ liệu rỗng hợp lệ (mọi tin đóng
   thì tab rỗng) khác Base lỗi (tab giữ nguyên).
7. Hai lượt hỏi cùng lúc khi bộ nhớ đệm trống: một lần đọc; hai lần sync chồng nhau: một lần ghi.
8. Không trường nội bộ nào xuất hiện trong câu trả lời, kể cả khi ô hay Base có dữ liệu; token Base không xuất hiện trong log.
9. Nộp hồ sơ khi công tắc bật với tin đóng: 400, Drive không nhận file, Sheet không thêm dòng.
10. Không có token Base: BE khởi động, sync không chạy, API chỉ trả tin TalentHub.

## Cần làm rõ

1. **Token Base E-Hiring**: chỉ Owner của tài khoản Base tạo được (account.base.vn → Tích hợp với bên thứ ba ver 2 → Thêm
   token ứng dụng, chọn ứng dụng E-Hiring). Đề xuất: nhờ HR/Owner tạo token v2 cho E-Hiring, phạm vi nhỏ nhất đủ đọc tin,
   gửi qua kênh an toàn để đặt vào `deploy/.env`. Lý do: không có token thì sync không chạy (code vẫn làm và test được).
2. **Trường trả về của Base chưa kiểm**: tài liệu API không có ví dụ phản hồi cho `opening/list`, `opening/get`. Ánh xạ
   trạng thái "đăng công khai", khoảng nhận hồ sơ (`stime`/`etime`/`deadline`), lương (`salary_min/max/display`), văn
   phòng và địa chỉ sẽ chốt khi gọi thử bằng token thật; spec cập nhật theo.
3. **Thu nhập tin TalentHub** lấy nguyên ô `khung_luong` (có thể lẫn ghi chú nội bộ). Đề xuất: trả nguyên ô, nhắc TA chỉ ghi
   phần công khai. Lý do: đã chốt "thiếu thừa chỉnh sau".
4. **Công tắc chặn tin lạ** (câu hỏi 1 của intent): mặc định tắt, bật khi sync Base đã chạy. Cần người hỏi xác nhận.
