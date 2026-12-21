---
issue: 3
description: "Hồ sơ nộp từ website vào thẳng CMS TalentHub theo đúng cấu trúc CMS (ứng viên, đơn, lịch sử bước, hàng đợi AI, CV đúng thư mục), mã ứng viên chung dãy; JD Word/PDF hiện được trên trang"
type: story
spec: kb/specs/2026-12-21-ghi-ho-so-theo-cau-truc-cms.md
focus: P1
jira: SAPP-31231
---

# Hồ sơ website vào CMS TalentHub theo đúng cấu trúc của CMS

*Ghi lại bằng lời người đặt — 2026-12-21.*

Type: story · Focus: P1

**Là** người phụ trách luồng tuyển dụng, **tôi muốn** hồ sơ ứng viên nộp từ website tuyển dụng đổ vào Drive và Sheet
đúng cấu trúc CMS TalentHub đã đặt ra, **để** TA thấy và xử lý hồ sơ website như mọi nguồn khác, không phải nhập tay.

**Bối cảnh.** CMS thật là repo `sapp-talenthub-test` (`sapp-talenthub-demo` chỉ là demo giao diện). CMS hiện hồ sơ từ
các tab ứng viên, đơn, lịch sử bước, hàng đợi AI; CV theo thư mục năm và mã tin. BE chỉ ghi một tab riêng CMS không đọc,
nên hồ sơ website chưa hiện trong CMS. JD Word, PDF do TA tải lên thì BE chưa đọc được, trang hiện tin không có mô tả.

**Tiêu chí chấp nhận (AC)**
1. Khi ứng viên nộp hồ sơ cho một tin đang mở của CMS, thì TA thấy ứng viên đó trong danh sách ứng viên của tin trên CMS, ở bước Application, nguồn Website, mở được CV.
2. Khi hồ sơ website vào CMS, thì đơn đó có lịch sử chuyển bước (để tính SLA, báo cáo) và nằm trong hàng đợi AI chấm CV, như hồ sơ TA tự thêm.
3. Khi TA mở thư mục CV của tin trên Drive, thì thấy CV website nằm cùng chỗ và đặt tên cùng quy ước với CV TA tự thêm.
4. Khi người nộp có email hoặc số điện thoại trùng một ứng viên đã có, thì hồ sơ gộp vào ứng viên cũ; đã có đơn ở chính tin đó thì không tạo đơn thứ hai; chỉ trùng tên thì tạo ứng viên mới và đánh dấu cần TA kiểm tra; người trong Black list vẫn được nhận.
5. Khi CMS và website tạo ứng viên mới gần như cùng lúc, thì không có hai ứng viên chung một mã; mọi nguồn vẫn dùng chung một dãy mã ứng viên.
6. Khi JD của tin là file Word hoặc PDF, thì trang chi tiết tin hiện được mô tả công việc, và file JD gốc không bị đổi.
7. Khi ứng viên nộp hồ sơ, thì sổ nhận hồ sơ của website vẫn giữ một dòng cho mỗi lần nộp, chỉ ra đơn tương ứng trong CMS nếu có.

**Không làm**
- Thư xác nhận ứng tuyển cho ứng viên: để CMS và TA xử lý như hiện nay.
- Sửa repo CMS (ô tìm nhanh, script sync Base, mẫu thư); AI chấm CV (BE chỉ xếp việc vào hàng đợi).
- Chống spam, captcha ở form nộp.

**Khẩu phần.** Một PR, 2–3 ngày.

**Lời người hỏi → AC**

| Lời người hỏi | AC |
|---|---|
| "CMS đọc số liệu từ đâu thì ta sẽ sửa để BE đổ dữ liệu vào đó, bạn check xem, rồi báo lại tôi" | AC1, AC2 |
| "nhiệm vụ của ta trong source này chỉ là trung gian nhận cv + form từ website tuyển dụng và đổ vào gg drive + sheet theo đúng cấu trúc đã được cms đề ra thôi" | AC1, AC3, AC7 |
| "Tôi đang mong muốn các nguồn đổ chung vào theo quy tắc sẵn có của CMS" | AC3, AC5 |
| "2.b. Okay theo đề xuất" | AC4 |
| "1, đồng ý" (JD Word, PDF: chuyển tạm sang Google Docs để hiện trên trang) | AC6 |

**Câu hỏi**
1. Hồ sơ nộp cho tin không có trên CMS (tin Base) hoặc tin đã đóng thì xử lý thế nào?
   - **Vì sao có câu hỏi này:** CMS chỉ cho tạo đơn cho tin có trong tab tin của CMS và chưa đóng. Trang tuyển dụng vẫn hiện tin Base (ví dụ mã `6922`) tới khi tắt Base, nên sẽ có người nộp cho những tin đó.
   - **Mỗi phương án nghĩa là gì:** (a) vẫn nhận: lưu CV và ghi một dòng ở sổ nhận hồ sơ của website, đánh dấu "chưa vào CMS" để TA xử lý; (b) từ chối, báo ứng viên tin không còn nhận hồ sơ.
   - **Tác động:** (a) không mất hồ sơ nào nhưng TA phải tự xem sổ cho tin Base; (b) gọn nhưng mất ứng viên của các tin Base còn đang đăng.
   - **Đề xuất:** (a). Lý do: tin Base vẫn đang hiện công khai tới khi tắt Base từ 1/2027; không nên bỏ ứng viên của những tin đó.
