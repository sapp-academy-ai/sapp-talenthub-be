---
description: "Làm sạch JD giữ chữ đậm, nghiêng của Google Docs và đưa tiêu đề mục về hai cấp h2, h3"
---

# JD các tin trả về cùng một kiểu

Intent: kb/intent/2026-12-28-jd-dong-bo-dinh-dang.md

## Mục tiêu

1. Tiêu đề mục trong JD của mọi tin dùng cùng hai cấp: mục chính `h2`, mục con `h3`. → Expected
2. Chữ đậm, nghiêng trong file gốc còn trên trang. → Expected

## Ràng buộc

- Không thêm, bớt, đổi thứ tự chữ của JD.
- Bảo mật giữ như cũ: danh sách trắng thẻ, không trả thuộc tính `style`, `class`.
- Hợp đồng API không đổi: `descriptionHtml` vẫn là HTML chỉ có thẻ định dạng.

## Tiêu chí chấp nhận

1. Khi file gốc có chữ đậm hay nghiêng đặt bằng định dạng chữ, thì JD trả về có thẻ đậm, nghiêng ở đúng chữ đó. → Expected
2. Khi JD dùng kiểu Heading, thì cấp cao nhất thành mục chính, các cấp dưới thành mục con. → Expected
3. Khi gạch đầu dòng hay ô bảng bị đặt kiểu Heading, thì nó là chữ thường. → Expected
4. Khi JD không dùng Heading mà tiêu đề là dòng đậm ngắn, dòng đánh số ("I.", "3.", "3.1.") hay tên mục quen thuộc ("Mô tả công việc", "Yêu cầu", "Quyền lợi"…), thì dòng đó thành tiêu đề đúng cấp. → Expected
5. Khi dòng đầu là tên vị trí, hay dòng đậm dạng "Nhãn: giá trị", thì nó không thành tiêu đề mục. → Expected

## Rủi ro cần test phủ

1. Câu văn thường hay ý đánh số ("1. CV cá nhân.") bị nhận nhầm là tiêu đề.
2. Tiêu đề đậm lẻ giữa các Heading (tin 26018, mục 4) lệch cấp với mục cùng dãy số.
3. JD độc (script, onerror, style) vẫn phải bị bỏ.
4. Mất chữ, thẻ lồng sai khi đổi thẻ.
5. JD của Base (HTML soạn sẵn) và JD rỗng.

## Cần làm rõ

Không có. Bố cục chung (gồm những mục nào, thứ tự) chờ HR chốt mẫu, ngoài phạm vi.
