---
description: "API đọc tin tuyển dụng đang hiện từ tab job + JD Google Docs của ATS_Data; nộp hồ sơ đối chiếu với tin đang hiện"
---

# API hiển thị tin tuyển dụng

Intent: kb/intent/2026-12-21-api-tin-tuyen-dung.md

## Mục tiêu

1. Trang tuyển dụng lấy được danh sách tin đang hiện và danh mục bộ lọc từ dữ liệu TalentHub, không cần tin viết cứng. → AC1
2. Chỉ tin TA để mở, công khai, còn hạn đăng website mới ra ngoài; mọi tin khác như không tồn tại. → AC2
3. Trang tuyển dụng lấy được chi tiết một tin, gồm JD hiện được an toàn và vài tin khác. → AC3, AC4
4. Hồ sơ nộp vào gắn đúng tin TalentHub, và (khi bật) tin không còn hiện thì không nhận hồ sơ. → AC5
5. Trang chịu được nhiều lượt xem mà không vượt hạn mức Google, tin mới hiện trong vài phút. → AC6

## Ràng buộc

- Chỉ đọc tab `job` và file JD; BE không ghi gì vào tab `job`, tab `jd`, `tin_dang` hay file JD.
- API đọc là công khai, không đăng nhập: chỉ trả các trường của tin đăng (mã, tên vị trí, phòng ban, bộ phận, địa điểm, loại
  hình, cấp bậc, thu nhập, ngày mở, hạn đăng website, JD). Không bao giờ trả TA phụ trách, email Hiring Manager, số lượng
  cần tuyển, SLA, hạn tuyển nội bộ, mã order, lý do đóng, talent pool, link Drive của JD hay dữ liệu ứng viên.
- JD là HTML do người soạn: trước khi trả ra phải bỏ mọi thứ chạy được hay tải được từ ngoài (script, style, thuộc tính sự
  kiện, link không phải http/https/mailto, iframe, form).
- Không thêm quyền Google mới: dùng tài khoản hệ thống và phạm vi Drive, Sheets đang có.
- Tương thích: `POST /api/applications` giữ nguyên tên trường, mã lỗi, dạng trả về; khi công tắc chặn tin lạ đang tắt, hành
  vi nộp hồ sơ như hiện nay. Mọi biến môi trường mới có giá trị mặc định, `.env` đang chạy không phải sửa.
- Ngày tính theo giờ Việt Nam.

## Tiêu chí chấp nhận

1. Khi hỏi danh sách tin, thì nhận về mọi tin có `trang_thai` là "Mở", `che_do_hien_thi` là "Công khai" và hôm nay (giờ VN)
   không sau `han_dang_web`, xếp tin mở gần nhất lên đầu, mỗi tin có mã, tên vị trí, phòng ban, bộ phận, địa điểm, loại
   hình, cấp bậc, thu nhập, ngày mở, hạn đăng website. → AC1, AC2
2. Khi hỏi danh sách tin, thì kèm danh mục phòng ban, địa điểm, loại hình, mỗi mục có số tin, chỉ đếm trên các tin đang
   hiện. → AC1
3. Khi một tin thiếu mã, thiếu tên vị trí, thiếu `han_dang_web`, hoặc ngày không đọc được, thì tin đó không hiện. → AC2
4. Khi hỏi chi tiết bằng mã của một tin không hiện (nháp, tạm dừng, đóng, nội bộ, riêng tư, quá hạn) hay mã không có, thì
   nhận "không tìm thấy" (404) giống hệt nhau, không lộ là tin có tồn tại. → AC2
5. Khi hỏi chi tiết một tin đang hiện, thì nhận các trường như ở danh sách, JD dạng HTML đã làm sạch, và tối đa 3 tin đang
   hiện khác, ưu tiên cùng phòng ban, không gồm chính tin đó. → AC3
6. Khi tin đang hiện có `link_jd` trỏ tới Google Docs, thì JD là nội dung Doc đó; khi `link_jd` trống, không phải Google
   Docs, file bị xoá hoặc không đọc được, thì chi tiết vẫn trả 200 với JD rỗng, và log ghi lý do. → AC3, AC4
7. Khi nộp hồ sơ với mã của một tin đang hiện, thì tên vị trí lưu trong `ung_tuyen_website` là tên vị trí trong TalentHub,
   không phải tên form gửi. → AC5
8. Khi công tắc chặn tin lạ đang bật và hồ sơ gửi mã không phải tin đang hiện, thì bị từ chối 400 `INVALID_INPUT` với lời báo
   ở trường `job_id`, không tải CV lên Drive, không ghi dòng nào. Khi công tắc tắt (mặc định), mã lạ vẫn được nhận và tên
   vị trí lấy từ form như hiện nay. → AC5
9. Khi nhiều lượt hỏi danh sách hay chi tiết tới trong khoảng làm mới (mặc định 5 phút, cấu hình được), thì BE chỉ đọc
   Google một lần cho tab `job` và một lần cho mỗi JD; sau khoảng đó, thay đổi của TA hiện ra ở lượt hỏi kế tiếp. → AC6
10. Khi Google lỗi hay quá giờ lúc làm mới, thì BE trả bản đã có gần nhất nếu có; chưa từng có bản nào thì trả 502
    `UPSTREAM_FAILED`. → AC6
11. Khi trang tuyển dụng (origin trong `CORS_ALLOWED_ORIGINS`) gọi API đọc từ trình duyệt, thì được phép; origin khác bị chặn
    như với nộp hồ sơ. → AC1, AC3

## Rủi ro cần test phủ

1. JD chứa `<script>`, `onerror=`, `href="javascript:…"`, `<iframe>`, `<style>`: không còn trong HTML trả ra; chữ thường và
   định dạng cơ bản (tiêu đề, đoạn, danh sách, đậm, nghiêng, link http) vẫn giữ.
2. Mã tin lạ trong đường dẫn: chữ có dấu, `../`, rất dài, ký tự đặc biệt: luôn 404, không lỗi 500, không gọi Google bằng mã đó.
3. Tin bị lọc ở từng điều kiện một (mỗi trạng thái, mỗi chế độ hiển thị, hạn hôm qua, hạn hôm nay, hạn ngày mai, hạn trống,
   ngày sai dạng): đúng tin nào hiện, tin nào không.
4. Biên ngày theo giờ VN: tin hạn hôm nay vẫn hiện lúc 23:59 giờ VN, mất lúc 00:00 hôm sau, kể cả khi máy chủ chạy giờ UTC.
5. Tab `job` có cột đổi thứ tự hay thêm cột lạ: vẫn đọc đúng theo tên cột; thiếu cột cần thiết thì báo lỗi rõ, không trả dữ liệu lệch.
6. Hai lượt hỏi cùng lúc khi bộ nhớ đệm trống: chỉ một lần đọc Google.
7. Google lỗi khi đã có bản cũ: trả bản cũ; chưa có bản nào: 502.
8. Không trường nội bộ nào (TA, email HM, SLA, mã order…) xuất hiện trong bất kỳ câu trả lời nào, kể cả khi ô có dữ liệu.
9. Nộp hồ sơ khi công tắc bật với tin đóng: 400, Drive không nhận file nào, Sheet không thêm dòng.
10. Tab `job` rỗng (chỉ có tiêu đề): danh sách rỗng, danh mục rỗng, không lỗi.

## Cần làm rõ

1. **Thu nhập** lấy nguyên ô `khung_luong`, mà ô này có thể ghi ghi chú nội bộ (tin thử ghi "lương cứng tối đa 24 tr + KPI").
   Đề xuất: lúc này trả nguyên ô, nhắc TA chỉ ghi phần công khai; sau thêm cột lương công khai. Lý do: người hỏi đã chốt
   "thiếu thừa chỉnh sau", và đây là dữ liệu tin đăng chứ không phải dữ liệu cá nhân.
2. **Công tắc chặn tin lạ** (câu hỏi 1 của intent): spec làm theo đề xuất (b), mặc định tắt. Cần người hỏi xác nhận.
