---
status: live
applyTo: "src/jobs/**"
---

# Sync tin Base nằm ở TalentHub (Apps Script của HR), BE chỉ đọc tab kết quả

Story: kb/intent/2026-12-21-api-tin-tuyen-dung.md (AC7 đổi theo quyết định này)

## Quyết định

Lời người hỏi, 2026-12-21: "Vừa thay đổi luồng: luoognf syn từ base về đây sẽ khong nằm trong source BE này, mà sẽ nằm
trong source telanthub-demo (source script của HR) vì họ không muốn trao IT access token của base"

- Luồng sync tin từ Base E-Hiring về `ATS_Data` do script Apps Script của HR (repo `sapp-talenthub-demo`) làm, bằng token
  Base của HR. Token không rời phía HR.
- BE `sapp-talenthub-be` không gọi Base, không giữ token Base, không ghi tab sync: chỉ đọc tab sync như đọc tab `job`.
- Lịch sync (định kỳ + chạy tay) do phía HR đặt.

## Phương án bị loại

- BE gọi API Base bằng token v2 (đề xuất trước đó): bị loại vì HR không muốn trao token Base cho IT.
- Đọc trang công khai sapp.talent.vn: không cần token nhưng phụ thuộc giao diện Base; không được chọn.

## Tab sync: hợp đồng giữa script HR (ghi) và BE (đọc)

Tab trong `ATS_Data`, tên mặc định `tin_base` (BE cấu hình được bằng `JOBS_BASE_SHEET_NAME`). Dòng 1 là tiêu đề; BE đọc
theo TÊN cột, thứ tự tuỳ ý, cột thừa bị bỏ qua. Mỗi dòng một tin Base **đang đăng công khai**; tin đóng, nháp, nội bộ
không ghi vào. Mỗi lần sync nên thay cả tab (tin đóng trên Base biến khỏi tab).

| Cột | Bắt buộc | Nội dung |
|---|---|---|
| `ma_tin` | ✓ | Mã tin trên Base (ví dụ `6922`, mã trang sapp.talent.vn đang dùng). Chỉ `A-Za-z0-9_-`, tối đa 40 ký tự |
| `ten_vi_tri` | ✓ | Tên tin |
| `ngay_mo` | ✓ | Ngày bắt đầu nhận hồ sơ: ô ngày, `YYYY-MM-DD` hay `DD/MM/YYYY` |
| `han_nop` | ✓ | Hạn nhận hồ sơ, cùng dạng; tin hiện tới hết ngày này (giờ VN) |
| `phong_ban` | | Tên phòng ban |
| `dia_diem_json` | | JSON `[{"name":"Hà Nội (NEU)","address":"Số 54, Lê Thanh Nghị, …"}]`; `address` có thể `null` |
| `loai_hinh` | | Mã Base `ft`/`pt`/`it`/`fl` hoặc chữ (Toàn thời gian…) |
| `cap_bac` | | |
| `luong_text` | | Chuỗi hiện ra (ví dụ "17,000,000 — 27,000,000 VNĐ"); trống thì BE tự ghép từ min/max, không có thì "Thương lượng". Base để ẩn lương thì để trống cả ba cột lương |
| `luong_min`, `luong_max` | | Số |
| `tien_te` | | `vnd`, `usd`… |
| `jd_html` | | Nội dung JD (HTML của Base). BE làm sạch trước khi trả ra. Một ô Sheets tối đa 50.000 ký tự |
| `trang_thai` | | Trạng thái tin trên Base. Có cột thì chỉ dòng mang "Mở", "Đang tuyển", `open` hay `active` (không phân biệt hoa thường) được hiện; giá trị khác, ô trống bị ẩn. Không có cột thì mọi dòng hợp lệ hiện (spec `kb/specs/2026-12-22-an-tin-dong-tuc-thi.md`) |
| `lan_sync` | | Thời điểm sync (chỉ để người xem tab biết) |

Không ghi vào tab này: người quản lý tin, số lượng cần tuyển, ứng viên, hay bất kỳ dữ liệu cá nhân nào.
