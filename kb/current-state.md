# Hiện trạng — sapp-talenthub-be

Chỉ ghi trạng thái hiện hành, viết đè khi repo đổi. Không lịch sử, không cách làm: chi tiết ở `kb/specs/` và `kb/decisions/`.

## Đang chạy

- BE Node.js + TypeScript (Express), phục vụ trang tuyển dụng `sapp-careers` (FE1); dữ liệu ở chỗ CMS TalentHub (FE2, repo `sapp-talenthub-test`) dùng.
- `GET /api/jobs`, `GET /api/jobs/:id`: tin đang hiện gộp từ tab `job` (TalentHub) và tab `tin_base` (Base, script HR ghi).
- Hợp đồng API với FE: `kb/decisions/2026-12-21-hop-dong-api-tin-tuyen-dung.md`; quy tắc hiện tin: `kb/specs/2026-12-21-api-tin-tuyen-dung.md`.
- Tab `tin_base` do Apps Script của HR ghi; BE chỉ đọc: `kb/decisions/2026-12-21-sync-base-o-talenthub.md`.
- JD tin TalentHub: file ở `link_jd` (Google Docs xuất thẳng; Word, PDF qua bản Docs tạm rồi xoá); JD tin Base: cột `jd_html`. Đều làm sạch trước khi trả, giữ chữ đậm, nghiêng.
- Tiêu đề mục trong JD đưa về `h2` (mục chính), `h3` (mục con) dù file soạn kiểu nào (`src/jobs/jd-format.ts`, spec `kb/specs/2026-12-28-jd-dong-bo-dinh-dang.md`).
- Tin hiện khi đang mở, công khai, đã tới ngày mở và còn hạn; tin Base có cột `trang_thai` thì chỉ giá trị đang tuyển: `kb/specs/2026-12-22-an-tin-dong-tuc-thi.md`.
- Tin và JD đệm trong bộ nhớ (`JOBS_CACHE_SECONDS`, tối đa `JOBS_CACHE_MAX_AGE_SECONDS`); Google lỗi thì trả bản gần nhất.
- `POST /api/jobs/refresh` (khoá `JOBS_REFRESH_SECRET`, trống = tắt) đọc lại tin ngay và báo FE làm mới khi có `JOBS_FE_REVALIDATE_URL`; Apps Script HR và `sapp-careers` chưa gọi/nhận lệnh này.
- `POST /api/applications` ghi hồ sơ vào các tab CMS đọc, CV ở `03_CV_Apply/<năm>/<mã tin>/`: `kb/specs/2026-12-21-ghi-ho-so-theo-cau-truc-cms.md`.
- Mỗi lần nộp có một dòng sổ ở tab `ung_tuyen_website`, ghi trạng thái vào CMS và `ma_don_ats`; tin Base, tin đóng, lỗi ghi chỉ có ở sổ.
- Nộp hồ sơ: `ten_vi_tri` lấy theo tin đang hiện khi `job_id` khớp; chặn mã lạ khi `APPLICATIONS_REJECT_UNKNOWN_JOB=true` (mặc định tắt).
- Ghi `nhat_ky` một dòng mỗi lượt nộp (`THEM_UV` khi vào CMS, `NHAN_UNG_TUYEN` khi không), không có tên, email, SĐT.
- `GET /healthz` trả `{ ok: true }`, không gọi Google.
- Google: OAuth refresh token của một tài khoản hệ thống (scope `drive`, `spreadsheets`), gọi thẳng REST Drive v3, Sheets v4.
- CORS chỉ mở cho các origin trong `CORS_ALLOWED_ORIGINS`.
- Deploy: Docker (`deploy/Dockerfile`, `deploy/compose.yaml`), deploy tay trên Ubuntu bằng `deploy/vm.sh`.
- Test: vitest với Google giả (`test/fake-google.ts`), không gọi Google thật.

## Chưa có / đang tắt

- Script sync Base → `tin_base` trên CMS thật `sapp-talenthub-test` (phía HR).
- Chống spam, captcha cho form nộp hồ sơ.
- Email xác nhận cho ứng viên (thư TH-01/02 do CMS và TA xử lý), thông báo cho bộ phận tuyển dụng.
- Nhập hồ sơ tin Base trong sổ vào CMS: thuộc bước chuyển dữ liệu từ E-hiring.
