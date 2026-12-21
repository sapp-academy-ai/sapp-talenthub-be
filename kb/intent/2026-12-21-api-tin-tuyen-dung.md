---
issue: 1
description: "API đọc tin tuyển dụng từ TalentHub cho trang sapp-careers, và chỉ nhận hồ sơ cho tin đang hiện"
type: story
spec: kb/specs/2026-12-21-api-tin-tuyen-dung.md
focus: P1
jira: SAPP-31231
---

# API hiển thị tin tuyển dụng cho trang tuyển dụng

*Ghi lại bằng lời người đặt — 2026-12-21.*

Type: story · Focus: P1

**Là** người phụ trách trang tuyển dụng SAPP, **tôi muốn** BE trả ra các tin tuyển dụng đang mở lấy từ TalentHub, **để** trang
tuyển dụng hiện tin từ dữ liệu TA quản lý, thay cho các trang chép tĩnh từ Base E-Hiring.

**Bối cảnh.** BE đã nhận hồ sơ ứng tuyển. Trang tuyển dụng đang là bản chụp tĩnh của sapp.talent.vn, tin viết cứng.
TalentHub giữ tin ở tab `job` của `ATS_Data`, JD là Google Docs trên Drive. Đã chốt: dùng quy tắc hiện tin đề xuất, chưa
bắt buộc G2 (bước TA Lead duyệt tin đăng kênh), thông luồng trước, dữ liệu thiếu thừa chỉnh sau.

**Tiêu chí chấp nhận (AC)**
1. Khi trang tuyển dụng hỏi danh sách tin, thì nhận được mọi tin đang mở, công khai và chưa quá hạn đăng website, mỗi tin có mã, tên vị trí, phòng ban, địa điểm, loại hình, thu nhập, ngày mở và hạn nhận hồ sơ, kèm danh mục để lọc theo phòng ban, địa điểm, loại hình.
2. Khi một tin đang nháp, tạm dừng, đã đóng, chỉ nội bộ hoặc riêng tư, hoặc đã quá hạn đăng website, thì tin đó không có trong danh sách và hỏi chi tiết tin đó nhận câu trả lời "không tìm thấy".
3. Khi trang tuyển dụng hỏi chi tiết một tin đang hiện, thì nhận được các thông tin như ở danh sách, nội dung JD đã được làm sạch để hiện an toàn, và vài tin đang hiện khác cho mục "Công việc khác".
4. Khi một tin đang hiện chưa có JD, hoặc JD không đọc được dưới dạng Google Docs, thì chi tiết tin vẫn trả về bình thường với phần JD để trống.
5. Khi ứng viên nộp hồ sơ cho một tin đang hiện, thì tên vị trí lưu kèm hồ sơ là tên trong TalentHub; khi nộp cho tin không tồn tại hoặc không còn hiện, thì bị từ chối với lời báo rõ và CV không được lưu (theo câu hỏi 1 bên dưới).
6. Khi nhiều người mở trang cùng lúc, thì BE không hỏi Google ở mỗi lượt xem, và tin TA vừa thêm hay sửa hiện lên trang trong vòng vài phút.

**Không làm**
- Phần FE: dựng trang từ API, sinh HTML tĩnh, dữ liệu cấu trúc cho Google và sitemap (việc của repo `sapp-careers`).
- Thêm cột hay tab mới vào `ATS_Data` (lương công khai, danh mục văn phòng, slug).
- Bước duyệt G2, chống spam, email cho ứng viên.

**Khẩu phần.** Một PR, 1–2 ngày.

**Lời người hỏi → AC**

| Lời người hỏi | AC |
|---|---|
| "ta còn phải viết các luồng và api để phục vụ show tin tuyển dụng ra cho FE đó" | AC1, AC3 |
| "okay như đề xuất và làm api theo quy tắc của bạn" | AC2 |
| "truowcs hết cứ xây luồng BE để phục vụ show ra đã (nếu cần)" | AC3, AC4 |
| "cứ xây luồng trước, trông thiếu hoặc thừa cũng dduoqwwcj, sau này ta điều chỉnh code sau, truowcs mắt cần phải thông luồng" | AC1, AC4, AC6 |
| "đây là viết cả source BE, bao gồm nhận CV và cung cấp api đê show tin tuyển dụng mà" | AC5 |

**Câu hỏi**
1. Trong lúc trang tuyển dụng chưa chuyển sang tin của TalentHub, BE có chặn hồ sơ gửi kèm mã tin lạ không?
   - **Vì sao có câu hỏi này:** form trên trang hiện tại vẫn gửi mã tin của Base, ví dụ `6922` cho Marketing Intern, mà mã này không có trong TalentHub (mã dạng `26001`). Chặn ngay thì mọi hồ sơ nộp từ trang hiện tại bị từ chối.
   - **Mỗi phương án nghĩa là gì:** (a) chặn ngay mọi mã không phải tin đang hiện; (b) có một công tắc cấu hình: tắt thì vẫn nhận mã lạ như hôm nay và lấy tên vị trí từ form, bật thì chặn; bật khi trang đã dùng tin TalentHub.
   - **Tác động:** (a) đơn giản nhưng làm hỏng form đang chạy tới khi FE xong; (b) thêm một biến cấu hình, không hỏng gì.
   - **Đề xuất:** (b), mặc định tắt. Lý do: trang hiện tại vẫn nhận hồ sơ trong lúc làm FE.
