# Hiện trạng — sapp-talenthub-be

Chỉ ghi trạng thái hiện hành, viết đè khi repo đổi. Không lịch sử, không cách làm: chi tiết ở `kb/specs/` và `kb/decisions/`.

## Đang chạy

- BE Node.js + TypeScript (Express), phục vụ trang tuyển dụng `sapp-careers` (FE1); lưu dữ liệu vào chỗ TalentHub (FE2) dùng.
- `POST /api/applications` nhận form + CV: CV vào thư mục Drive `03_CV_Apply`, form thành một dòng tab `ung_tuyen_website` của `ATS_Data`.
- `job_id` của form được lưu nguyên, chưa đối chiếu với tab `job`; `job_title` lấy từ form.
- Ghi `nhat_ky` của `ATS_Data` một dòng mỗi lượt nộp, không có tên, email, SĐT.
- `GET /healthz` trả `{ ok: true }`, không gọi Google.
- Google: đăng nhập bằng OAuth refresh token của một tài khoản hệ thống, gọi thẳng REST Drive v3 và Sheets v4.
- CORS chỉ mở cho các origin trong `CORS_ALLOWED_ORIGINS`.
- Deploy: Docker (`deploy/Dockerfile`, `deploy/compose.yaml`), deploy tay trên Ubuntu bằng `deploy/vm.sh`.
- Test: vitest với Google giả (`test/fake-google.ts`), không gọi Google thật.

## Chưa có / đang tắt

- API đọc tin tuyển dụng cho FE (danh sách, chi tiết).
- Chống spam, captcha cho form nộp hồ sơ.
- Email xác nhận cho ứng viên, thông báo cho bộ phận tuyển dụng.
- Chuyển dòng `ung_tuyen_website` vào `ung_vien` / `don_ung_tuyen` của TalentHub.
