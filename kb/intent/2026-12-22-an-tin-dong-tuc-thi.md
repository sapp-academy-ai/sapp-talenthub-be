---
issue: 5
description: "Web tuyển dụng chỉ hiện job đang mở tuyển: tin vừa đóng biến gần như tức thì, siết lọc ngày mở và tin Base đóng"
type: bug
spec: kb/specs/2026-12-22-an-tin-dong-tuc-thi.md
focus: P1
---

# Web tuyển dụng chỉ hiện job đang mở tuyển, tin đóng biến gần như tức thì

*Ghi lại bằng lời người đặt — 2026-12-22.*

Chị Ngà (HR), trên nhóm chat: "Web tuyển dụng đã nối với BE: gửi form ứng tuyển, lấy danh sách job từ Drive. Dữ liệu lấy từ
TalentHub team HR đang dùng --> phần này đã nối được là chỉ hiển thị các job đang mở tuyển không em? chị vừa test 1 job vừa
close thì vẫn hiển thị trên web tuyển dụng".

Người đặt việc: "Đoạn này bạn hãy check nghiệp vụ api đang trả ra gì nhé, thắt chặt lại theo rule nghiệp vụ mà chị Ngà vừa
nói". Khi được hỏi, người đặt chọn: tin đóng phải biến **gần như tức thì**; ẩn cả tin chưa tới ngày mở; tin Base đã đóng thì
ẩn.

Type: bug · Focus: P1

## Đã kiểm (2026-12-22)

- Lọc của BE đã đúng trạng thái: TalentHub "Đóng tin" ghi `trang_thai = "Đóng"`, BE chỉ trả tin "Mở", "Công khai", chưa quá
  `han_dang_web`.
- Tin đóng vẫn hiện vì bộ đệm: BE giữ bản tin 5 phút và chỉ đọc lại khi có lượt hỏi; lượt đầu sau 5 phút vẫn nhận bản cũ. Trang
  `sapp-careers` còn giữ thêm 60 giây cùng kiểu. Ít người xem thì tin đóng còn hiện vài phút, phải tải lại nhiều lần mới mất.
- Lỗ hổng lọc: tin TalentHub có ngày mở ở tương lai vẫn hiện; tin Base chỉ lọc theo ngày, không theo trạng thái (dựa vào script
  HR không ghi tin đóng, script đó chưa có).

## Reproduce

1. Trang tuyển dụng đang hiện một tin TalentHub đang mở.
2. TA bấm Đóng tin trên TalentHub.
3. Tải lại trang tuyển dụng ngay, rồi vài lần trong 5 phút: tin vẫn hiện.

Thêm: tin TalentHub "Mở", "Công khai" có ngày mở là ngày mai vẫn hiện hôm nay.

## Expected

- Khi TA đóng tin trên TalentHub, tin biến khỏi danh sách và trang chi tiết trong vài giây; nộp hồ sơ vào tin đó được coi là
  tin không còn hiện.
- Khi việc báo đóng tin không tới được BE (mạng, HR sửa tay trên Sheet), tin vẫn biến trong khoảng một đến hai phút.
- Tin chưa tới ngày mở không hiện; tin Base có trạng thái không phải đang tuyển không hiện.

## Test

- Bộ đệm đầy, tab `job` đổi tin sang "Đóng", gọi báo làm mới: lượt hỏi kế tiếp không còn tin đó (đỏ trên main: chưa có cách
  báo).
- Tin TalentHub `ngay_mo` = ngày mai: không có trong danh sách (đỏ trên main).
- Tab `tin_base` có cột `trang_thai` với giá trị đóng: tin không hiện; không có cột thì như cũ (đỏ trên main).

## Phụ thuộc repo khác

- `sapp-talenthub-demo` (Apps Script HR): sau Đóng tin (và Làm mới tin, Tạo tin) gọi lệnh báo làm mới của BE, kèm khoá bí
  mật; lỗi gọi không được làm hỏng việc đóng tin. Ghi intent bên đó, trỏ về intent này.
- `sapp-careers` (FE): một đường làm mới trang theo yêu cầu (on-demand revalidate) mà BE gọi được, kèm khoá bí mật. Ghi intent
  bên đó, trỏ về intent này.
- PR của BE không phải chờ hai PR kia: thiếu chúng thì tin đóng vẫn biến theo khoảng làm mới ngắn hơn.
