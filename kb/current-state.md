# Hiện trạng — sapp-talenthub-be

Chỉ ghi trạng thái hiện hành, viết đè khi repo đổi. Không lịch sử, không cách làm: chi tiết ở `kb/specs/` và `kb/decisions/`.

## Đang chạy

- BE Node.js + TypeScript (Express), phục vụ trang tuyển dụng `sapp-careers` (FE1); dữ liệu ở chỗ TalentHub (FE2) dùng.
- `GET /api/jobs`, `GET /api/jobs/:id`: tin đang hiện gộp từ tab `job` (TalentHub) và tab `tin_base` (Base, script HR ghi).
- Hợp đồng API với FE: `kb/decisions/2026-12-21-hop-dong-api-tin-tuyen-dung.md`; quy tắc hiện tin: `kb/specs/2026-12-21-api-tin-tuyen-dung.md`.
- Tab `tin_base` do Apps Script của HR (`sapp-talenthub-demo`) ghi; BE chỉ đọc: `kb/decisions/2026-12-21-sync-base-o-talenthub.md`.
- JD tin TalentHub: Google Docs ở `link_jd`, xuất HTML qua Drive; JD tin Base: cột `jd_html`. Cả hai được làm sạch trước khi trả.
- Tin và JD đệm trong bộ nhớ `JOBS_CACHE_SECONDS`; Google lỗi thì trả bản gần nhất.
- `POST /api/applications` nhận form + CV: CV vào `03_CV_Apply`, form thành một dòng tab `ung_tuyen_website` của `ATS_Data`.
- Nộp hồ sơ: `ten_vi_tri` lấy theo tin đang hiện khi `job_id` khớp; chặn mã lạ khi `APPLICATIONS_REJECT_UNKNOWN_JOB=true` (mặc định tắt).
- Ghi `nhat_ky` của `ATS_Data` một dòng mỗi lượt nộp, không có tên, email, SĐT.
- `GET /healthz` trả `{ ok: true }`, không gọi Google.
- Google: OAuth refresh token của một tài khoản hệ thống (scope `drive`, `spreadsheets`), gọi thẳng REST Drive v3, Sheets v4.
- CORS chỉ mở cho các origin trong `CORS_ALLOWED_ORIGINS`.
- Deploy: Docker (`deploy/Dockerfile`, `deploy/compose.yaml`), deploy tay trên Ubuntu bằng `deploy/vm.sh`.
- Test: vitest với Google giả (`test/fake-google.ts`), không gọi Google thật.

## Chưa có / đang tắt

- Script sync Base → `tin_base` (phía HR, repo `sapp-talenthub-demo`).
- Chống spam, captcha cho form nộp hồ sơ.
- Email xác nhận cho ứng viên, thông báo cho bộ phận tuyển dụng.
- Chuyển dòng `ung_tuyen_website` vào `ung_vien` / `don_ung_tuyen` của TalentHub.
