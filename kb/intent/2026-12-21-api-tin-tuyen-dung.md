---
issue: 1
description: "Sync tin từ Base E-Hiring + đọc tin TalentHub, API hiển thị tin cho trang sapp-careers, nộp hồ sơ đối chiếu tin đang hiện"
type: story
spec: kb/specs/2026-12-21-api-tin-tuyen-dung.md
focus: P1
jira: SAPP-31231
---

# API hiển thị tin tuyển dụng cho trang tuyển dụng

*Ghi lại bằng lời người đặt — 2026-12-21.*

Type: story · Focus: P1

**Là** người phụ trách trang tuyển dụng SAPP, **tôi muốn** BE trả ra các tin đang tuyển, lấy từ Base E-Hiring và TalentHub,
**để** trang tuyển dụng hiện tin thật thay cho bản chép tĩnh, và vẫn đúng khi TA chuyển dần sang TalentHub.

**Bối cảnh.** Trang gốc lấy tin và JD từ Base. TalentHub giữ tin ở tab `job` của `ATS_Data`, JD là Google Docs. Đã chốt:
script của HR sync tin Base vào một tab riêng; API gộp hai nguồn; quy tắc hiện tin như đề xuất,
chưa bắt buộc G2 (bước TA Lead duyệt tin đăng kênh); thông luồng trước, dữ liệu thiếu thừa chỉnh sau.

**Tiêu chí chấp nhận (AC)**
1. Khi trang hỏi danh sách tin, thì nhận mọi tin đang hiện, mỗi tin có tên vị trí, phòng ban, địa điểm, loại hình, thu nhập, hạn nhận hồ sơ, kèm danh mục để lọc.
2. Khi một tin nháp, tạm dừng, đóng, nội bộ, riêng tư hoặc quá hạn, thì tin đó không có trong danh sách và hỏi chi tiết nhận "không tìm thấy".
3. Khi trang hỏi chi tiết một tin đang hiện, thì nhận thông tin tin, JD đã làm sạch để hiện an toàn, và vài tin khác.
4. Khi tin chưa có JD hoặc JD không đọc được, thì chi tiết vẫn trả về với JD để trống.
5. Khi ứng viên nộp hồ sơ cho tin đang hiện, thì tên vị trí lưu theo nguồn tin; khi công tắc chặn bật, nộp cho tin không còn hiện bị từ chối và CV không được lưu.
6. Khi nhiều người mở trang cùng lúc, thì BE không hỏi Google mỗi lượt xem, và tin mới hiện lên trong vài phút.
7. Khi script của HR đã chép tin Base vào tab riêng, thì trang thấy các tin đó; tab chưa có hay rỗng thì trang chỉ hiện tin TalentHub.
8. Khi cả hai nguồn đang bật, thì trang thấy tin Base và tin TalentHub cùng lúc; tắt một nguồn bằng cấu hình thì tin nguồn đó biến mất.

**Không làm**
- Phần FE: dựng trang từ API, HTML tĩnh, dữ liệu cấu trúc, sitemap (repo `sapp-careers`).
- Gọi Base hay giữ token Base (script HR làm); sửa tab `job`; thêm cột cho TalentHub.
- Bước duyệt G2, chống spam, email cho ứng viên.

**Khẩu phần.** Một PR, 2–3 ngày.

**Lời người hỏi → AC**

| Lời người hỏi | AC |
|---|---|
| "ta còn phải viết các luồng và api để phục vụ show tin tuyển dụng ra cho FE đó" | AC1, AC3 |
| "okay như đề xuất và làm api theo quy tắc của bạn" | AC2 |
| "truowcs hết cứ xây luồng BE để phục vụ show ra đã (nếu cần)" | AC3, AC4 |
| "cứ xây luồng trước, trông thiếu hoặc thừa cũng dduoqwwcj, sau này ta điều chỉnh code sau, truowcs mắt cần phải thông luồng" | AC4, AC6 |
| "đây là viết cả source BE, bao gồm nhận CV và cung cấp api đê show tin tuyển dụng mà" | AC5 |
| "ta sẽ cần làm thêm 1 luồng sync dữ liệu từ Base để lưu lại, sau đó các luồng khác vẫn như ta đã chốt" | AC7, AC8 |

**Câu hỏi**
1. Công tắc chặn hồ sơ gửi mã tin không còn hiện có bật mặc định không?
   - **Vì sao có câu hỏi này:** form hiện tại gửi mã Base, ví dụ `6922`. Khi tab sync của HR có tin thì mã này khớp; khi chưa có thì chưa khớp.
   - **Mỗi phương án nghĩa là gì:** (a) bật ngay; (b) mặc định tắt, nhận như hôm nay, bật khi tab sync đã có tin.
   - **Tác động:** (a) chặn hồ sơ rác sớm nhưng hỏng form nếu sync chưa chạy; (b) không hỏng gì.
   - **Đề xuất:** (b). Lý do: tab sync của HR chưa có.
