---
issue: 7
description: "JD của mọi tin trả về cùng một kiểu tiêu đề mục và giữ chữ đậm, dù file gốc soạn kiểu nào"
type: bug
focus: P1
spec: kb/specs/2026-12-28-jd-dong-bo-dinh-dang.md
---

# JD các tin hiển thị cùng một kiểu (phần BE)

*Ghi lại bằng lời người báo (HR), 2026-12-28.*

> phần hiển thị nội dung JD trên website đang bị lỗi chưa được đồng bộ giữa các job nhé em. Ví dụ cần đồng bộ về font và cỡ chữ, bôi đậm các phần ví dụ như Mô tả công việc....
> Hiện tại nó đang đơn thuần là copy y nguyên JD sang mà chưa đồng bộ lại theo 1 template và format tiêu chuẩn đó em

Chủ repo: "Sửa BE và website (nên làm trước) trước đi, vì 2 source này ta nắm giữ".

Phần website: repo `sapp-careers`, `kb/intent/2026-12-28-jd-dong-bo-dinh-dang.md`.

Type: bug · Focus: P1

## Reproduce

Mở các tin 26014–26021 trên talent.sapp.edu.vn: không tin nào còn chữ đậm; tin này tiêu đề là `h1`/`h2`, tin kia là đoạn văn thường; tin 26018 có hai gạch đầu dòng là `h1`.

## Expected

Mọi tin có tiêu đề mục cùng một kiểu, chữ đậm trong file gốc được giữ, gạch đầu dòng không bao giờ là tiêu đề. Chữ của JD không bị thêm, bớt.

## Test

`pnpm check` xanh; test mới đỏ khi chưa sửa.
