---
description: "Hồ sơ website ghi vào ung_vien, don_ung_tuyen, nhat_ky_giai_doan, hang_doi_ai, nhat_ky và thư mục CV theo đúng quy ước CMS sapp-talenthub-test; mã UV chung dãy, tự sửa khi trùng; JD Word/PDF hiện được"
---

# Ghi hồ sơ website theo cấu trúc CMS TalentHub

Intent: kb/intent/2026-12-21-ghi-ho-so-theo-cau-truc-cms.md

## Mục tiêu

1. Hồ sơ nộp từ website cho tin đang mở của CMS hiện trong danh sách ứng viên của tin trên CMS, như hồ sơ TA tự thêm. → AC1
2. Đơn website có lịch sử chuyển bước và nằm trong hàng đợi AI chấm CV. → AC2
3. CV website nằm cùng thư mục và theo cùng quy ước tên với CV TA tự thêm. → AC3
4. Người đã có trong CMS không bị tạo thành hai ứng viên; đơn trùng ở cùng tin không sinh đơn thứ hai. → AC4
5. Mọi nguồn dùng chung một dãy mã ứng viên mà không có hai ứng viên chung mã. → AC5
6. Tin có JD Word hoặc PDF hiện được mô tả công việc trên trang. → AC6
7. Mỗi lần nộp vẫn có một dòng ở sổ nhận hồ sơ của website, trỏ sang đơn trong CMS. → AC7

## Ràng buộc

- Cấu trúc đích là CMS `sapp-talenthub-test` bản ngày 21/12/2026: tên tab, tên cột, giá trị (bước `Application`, nguồn `Website`, kho `CV Apply`, việc AI `CHAM_CV_V31`, trạng thái `Chờ`), dạng mã `UV` + 5 chữ số và `D<mã tin>-<mã UV>`. Ghi theo tên cột, không theo vị trí.
- BE không sửa, không xoá dòng hay file do CMS tạo; chỉ sửa dòng, file của chính BE (kể cả khi đổi mã ở AC5), tìm lại theo nội dung chứ không theo số dòng đã nhớ; không chắc dòng nào là của BE thì không sửa.
- Không gửi email, không tạo thư nháp cho ứng viên; không chấm CV.
- Không ghi họ tên, email, SĐT ứng viên vào `nhat_ky`, `nhat_ky_giai_doan`, `hang_doi_ai` hay log của BE (luật của CMS).
- Chuỗi người nộp gõ vào không được thành công thức Sheets (cùng cách làm sạch như CMS: bỏ xuống dòng, cắt 500 ký tự, chặn ký tự đầu `= + - @`).
- JD: file gốc không bị đổi; bản Google Docs tạm luôn bị xoá, kể cả khi xuất lỗi; không tải gì lên chỗ công khai.
- Ứng viên không phải chờ lâu hơn hiện nay quá vài giây; các lần kiểm trùng mã muộn không bắt người nộp chờ.

## Tiêu chí chấp nhận

1. Khi một người mới nộp cho tin có trong tab `job` của CMS và chưa đóng, thì có một dòng `ung_vien` (mã UV kế tiếp, họ tên, email, SĐT, `nguon_dau_tien` Website, `kho` CV Apply, `dong_y_du_lieu`, `ngay_tao`) và một dòng `don_ung_tuyen` (`D<mã tin>-<mã UV>`, nguồn Website, `utm`, `link_cv`, `ngay_nop`, bước `Application`, `ngay_vao_giai_doan`, `da_gui_xac_nhan` và `ta_da_xem` là FALSE). → AC1
2. Khi đơn website được tạo, thì `nhat_ky_giai_doan` có một dòng từ trống sang `Application` ghi người làm là BE, `hang_doi_ai` có một việc `CHAM_CV_V31` trạng thái `Chờ` cho đơn đó, và `nhat_ky` có một dòng `THEM_UV` không chứa dữ liệu cá nhân. → AC2
3. Khi CV được lưu, thì file nằm ở `03_CV_Apply/<năm giờ VN>/<mã tin>/` (thư mục tạo khi chưa có, dùng lại khi đã có) và tên theo quy ước CMS: `<mã UV>_<viết tắt vị trí>_Website_<ddMMyyyy>_<Họ_Tên không dấu>.<đuôi>`. → AC3
4. Khi email (không phân biệt hoa thường, bỏ khoảng trắng) hoặc 9 số cuối SĐT trùng một ứng viên có sẵn, thì đơn mới gắn vào mã UV cũ, không thêm dòng `ung_vien`. → AC4
5. Khi ứng viên đó đã có đơn ở chính tin này, thì không thêm đơn, việc AI hay lịch sử bước; sổ nhận hồ sơ ghi trạng thái trùng đơn kèm mã đơn đang có. → AC4, AC7
6. Khi không trùng email, SĐT nhưng trùng họ tên (bỏ dấu, không phân biệt hoa thường), thì tạo ứng viên mới và đơn có `trang_thai_kiem_tra` là "Cần TA kiểm tra trùng". → AC4
7. Khi ứng viên trùng đang trong Black list, thì vẫn nhận như trên, không tự loại. → AC4
8. Khi hai người nộp qua website cùng lúc, thì hai ứng viên mới nhận hai mã khác nhau. → AC5
9. Khi CMS cũng tạo một ứng viên cùng mã với ứng viên BE vừa tạo, phát hiện lúc ghi hay ở lần kiểm sau 30 giây, 5 phút, 10 phút (lượt nhập CV Sourcing của CMS giữ khoá tới 4,5 phút và cấp mã từ danh sách đọc lúc bắt đầu), thì BE đổi mã của chính mình sang mã kế tiếp còn trống ở mọi chỗ BE đã ghi (ung_vien, đơn, lịch sử bước, việc AI, sổ nhận hồ sơ, tên file CV) và thêm một dòng nhật ký đổi mã; dòng của CMS giữ nguyên. → AC5
10. Khi JD của tin là `.docx`, `.doc` hoặc `.pdf` trên Drive, thì chi tiết tin trả mô tả công việc đã làm sạch như với Google Docs, và lần xem sau dùng bộ nhớ đệm, không chuyển lại. → AC6
11. Khi chuyển JD lỗi hoặc file là loại khác, thì chi tiết tin vẫn trả về với JD trống như hiện nay, và không còn bản tạm nào trên Drive. → AC6
12. Khi một lần nộp được nhận, thì sổ nhận hồ sơ có đúng một dòng cho lần đó, ghi trạng thái xử lý (đã vào CMS, gộp hồ sơ, trùng đơn, chưa vào CMS kèm lý do) và `ma_don_ats` khi có đơn. → AC7
13. Khi mã tin không có trong tab `job` của CMS, thì không tạo ứng viên hay đơn; CV lưu ở `03_CV_Apply/<năm>/Base-<mã tin>/` nếu là tin Base đang hiện, ngược lại ở `03_CV_Apply/<năm>/Khac-<mã tin>/`, tên file bắt đầu bằng mã đơn website; sổ ghi "chưa vào CMS: tin Base" hoặc "chưa vào CMS: tin không có trên CMS". → AC7
14. Khi tin có trong tab `job` nhưng trạng thái `Đóng`, thì không tạo ứng viên hay đơn (như CMS); CV lưu ở thư mục `<năm>/<mã tin>/` của tin, tên bắt đầu bằng mã đơn website; sổ ghi "chưa vào CMS: tin đã đóng". Tin `Nháp`, `Tạm dừng` vẫn tạo đơn như CMS. → AC7
15. Khi CV và sổ đã lưu nhưng ghi vào các tab CMS vẫn hỏng sau vài lần thử lại, thì ứng viên nhận thành công, sổ ghi "chưa vào CMS: lỗi ghi", log có mã đơn website. → AC7

## Rủi ro cần test phủ

1. TA thêm ứng viên trên CMS đúng lúc website ghi: trùng mã phải được BE tự sửa, dòng CMS không bị đụng.
2. Hai lượt nộp cùng email đến cùng lúc cho cùng tin: chỉ một đơn.
3. Ghi hỏng giữa chừng (đã có `ung_vien`, chưa có đơn; đã tải CV, ghi sổ lỗi): không còn CV mồ côi, sổ nói rõ trạng thái.
4. Tab CMS thiếu một cột BE cần, hoặc thêm cột lạ, đổi thứ tự cột.
5. Họ tên có dấu, ký tự lạ, emoji, bắt đầu bằng `=`; email hoa thường, có khoảng trắng; SĐT dạng `+84`, `0…`, có dấu cách.
6. Mã UV có sẵn lộn xộn (ô trống, `UV12`, chữ thường, mã của nguồn khác): mã kế tiếp vẫn đúng.
7. Nộp lúc 23:59 ngày 31/12 giờ VN: thư mục năm và ngày trong tên file theo giờ VN.
8. JD PDF nhiều trang, file hỏng, file đã xoá, không có quyền; xoá bản tạm thất bại.
9. Mã tin lạ (không có trên CMS) và tin đã đóng.
10. Chuỗi chèn công thức hoặc HTML trong mọi ô ghi vào Sheet.

## Cần làm rõ

Không còn. Đã chốt ngày 21/12/2026 (người đặt duyệt story và spec, trả lời ba điểm):

1. Tin không có trên CMS (tin Base) hoặc tin đã đóng: vẫn nhận, lưu CV, ghi sổ "chưa vào CMS" theo loại, không tạo ứng viên hay đơn (tiêu chí 13, 14). Lời người đặt: "SAu này ta sẽ migrate để đổ các dữ liệu đang có từ E-hering sang, bạn xem có ảnh hưởng gì tới quyết định của câu này không", rồi "Đồng ý" với phương án vẫn nhận kèm thư mục `Base-<mã tin>` và trạng thái riêng, để bước chuyển dữ liệu E-hiring nhập được các hồ sơ này.
2. Ghi CMS hỏng sau khi CV và sổ đã lưu: báo thành công cho ứng viên, sổ ghi "chưa vào CMS: lỗi ghi" (tiêu chí 15). Lời người đặt: "Báo thành công (Recommended)".
3. Gộp vào hồ sơ cũ thiếu email hoặc SĐT: BE không điền bổ sung, không sửa dòng CMS tạo. Lời người đặt: "Không điền (Recommended)".
