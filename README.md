# sapp-talenthub-be

BE nhận hồ sơ ứng tuyển từ trang tuyển dụng SAPP (**FE1**, repo `sapp-careers`) và lưu vào đúng chỗ **TalentHub**
(**FE2**, repo `sapp-talenthub-demo`) đang dùng:

- **CV** → thư mục `03_CV_Apply` trên Google Drive (trong `SAPP TalentHub`).
- **Thông tin form** → một dòng trong tab `ung_tuyen_website` của file `ATS_Data`.

BE không sửa gì của TalentHub ngoài việc thêm tab này (tự tạo nếu chưa có) và ghi một dòng vào `nhat_ky`.
Việc chuyển hồ sơ từ tab này vào `ung_vien` / `don_ung_tuyen` sẽ làm sau, khi đã xem lại FE2.

## Luồng

```
FE1 (form ứng tuyển)
  │  POST /api/applications   multipart/form-data, CV ở trường "file"
  ▼
sapp-talenthub-be
  1. Kiểm tra form + CV (đuôi pdf/doc/docx, kiểm cả nội dung đầu file, ≤ 10 MB)
  2. Tải CV vào 03_CV_Apply           → tên "WEB…ABCD - <tên file gốc>"
  3. Thêm một dòng vào ung_tuyen_website (nếu hỏng → CV vừa tải vào thùng rác, trả 502)
  4. Ghi một dòng vào nhat_ky (không có tên, email, SĐT; hỏng cũng không làm hỏng lượt nộp)
  ▼
201 { ok: true, data: { applicationId: "WEB261220100405ABCD" } }
```

## API

### `POST /api/applications`

`multipart/form-data`, tên trường giữ như form hiện có của FE1:

| Trường | Bắt buộc | Ghi chú |
|---|---|---|
| `name` | ✓ | 2–120 ký tự |
| `email` | ✓ | lưu dạng chữ thường |
| `phone` | ✓ | bỏ khoảng trắng, `.`, `-`, `()`; 9–15 chữ số, có thể có `+` |
| `job_id` | ✓ | mã vị trí FE1 đang dùng (mã của Base, ví dụ `5353`), lưu nguyên |
| `file` | ✓ | CV: `pdf`, `doc`, `docx`, tối đa `CV_MAX_SIZE_MB` |
| `job_title` | | tên vị trí; form hiện tại của FE1 chưa có trường này, nên thêm vào |
| `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `referral_id` | | như form hiện tại |
| `consent_response` | | `1`/`true`/`on`/`agree`… → `dong_y_du_lieu = TRUE` |

**Bị bỏ qua, không lưu:** `gender` (TalentHub cấm lưu giới tính, tuổi, hôn nhân, quê quán), và các trường kỹ thuật
của Base (`captcha`, `csrf_token`, `form_id`, `token`, `sig`, `redirect_uri`, `hp_contact_url`…).

Trả về:

```json
201 { "ok": true, "data": { "applicationId": "WEB261220100405ABCD" } }
400 { "ok": false, "error": { "code": "INVALID_INPUT", "message": "…", "fields": { "email": "Email chưa đúng định dạng." } } }
```

| Mã | HTTP | Khi nào |
|---|---|---|
| `INVALID_INPUT` | 400 | form sai (`fields` nói trường nào), không phải multipart |
| `CV_REQUIRED` | 400 | thiếu CV |
| `CV_INVALID_TYPE` | 415 | sai đuôi, hoặc nội dung không phải PDF/DOC/DOCX |
| `CV_TOO_LARGE` | 413 | CV quá dung lượng |
| `UPSTREAM_FAILED` | 502 | Google lỗi / quá giờ / thiếu quyền / tab thiếu cột |

`message` là lời hiện được cho ứng viên. Lỗi chi tiết chỉ nằm trong log của BE.

### `GET /healthz`

`{ "ok": true }`. Endpoint này không gọi Google.

## Tab `ung_tuyen_website`

| Cột | Giá trị |
|---|---|
| `ma_don_web` | `WEB` + `yyMMddHHmmss` (giờ VN) + 4 ký tự ngẫu nhiên |
| `thoi_diem_nop` | `yyyy-MM-dd HH:mm:ss`, giờ VN |
| `ho_ten`, `email`, `sdt` | từ form |
| `job_id_web`, `ten_vi_tri` | từ form (`job_id`, `job_title`) |
| `link_cv`, `ten_file_cv` | link Drive của CV, tên file gốc |
| `nguon` | `Website` |
| `utm_source` … `utm_term`, `referral_id` | từ form |
| `dong_y_du_lieu` | `TRUE` / `FALSE` |
| `trang_thai_xu_ly` | `Mới`, để TA hoặc luồng sau này cập nhật |
| `ma_don_ats` | trống; điền `ma_don` khi đã chuyển vào `don_ung_tuyen` |

- Lần ghi đầu tiên: BE tạo tab nếu chưa có, ghi dòng tiêu đề và đóng băng dòng 1.
- BE ghi **theo tên cột** ở dòng 1, nên TA có thể thêm cột hoặc đổi thứ tự cột. Tab thiếu cột nào của BE thì BE
  dừng và báo lỗi, không tự sửa tiêu đề. Tiêu đề chỉ được đọc một lần khi BE khởi động: đổi cột thì khởi động lại BE.
- Ô được ghi dạng `RAW`, nên SĐT giữ số 0 ở đầu. Chuỗi mở đầu bằng `= + - @` được thêm `'` phía trước, giống
  `lamSachO_` của TalentHub.

## Chuẩn bị Google (một lần, IT làm)

BE đăng nhập bằng **OAuth refresh token của một tài khoản hệ thống**, cùng cách `sapp-mcp-hub` làm, không dùng
service account. Lý do: service account không có dung lượng Drive, nên không tải file vào thư mục My Drive được.

1. **Google Cloud project**: bật **Google Drive API** và **Google Sheets API**. Tạo OAuth client loại
   **Desktop app**, lấy `client_id` và `client_secret`. Nếu màn hình đồng ý OAuth đang ở chế độ *External* +
   *Testing*, refresh token hết hạn sau 7 ngày, nên chọn *Internal* (chỉ tài khoản `sapp.edu.vn`).
2. **Quyền**: tài khoản hệ thống (ví dụ `tuyendung@`, chủ sở hữu thư mục TalentHub) cần quyền **Chỉnh sửa**
   `ATS_Data` và thư mục `03_CV_Apply`.
3. **Refresh token**: chạy trên máy IT, đăng nhập bằng tài khoản hệ thống:
   ```bash
   GOOGLE_OAUTH_CLIENT_ID=... GOOGLE_OAUTH_CLIENT_SECRET=... pnpm get-refresh-token
   ```
   Script xin hai scope: `drive` và `spreadsheets`. `drive.file` không đủ, vì thư mục `03_CV_Apply` không do app tạo.
   Token chỉ được in ra màn hình. Dán nó vào `.env`, không đưa lên git hay kênh chat.
4. **ID**: lấy `ATS_DATA_SPREADSHEET_ID` từ link Sheets (đoạn giữa `/d/` và `/edit`). Lấy `CV_APPLY_FOLDER_ID` từ
   link thư mục (đoạn sau `/folders/`). Trong TalentHub, hai ID này cũng nằm ở tab `cau_hinh`, khoá `id_ats_data`
   và `id_03_cv_apply`.

## Chạy

Cần Node.js 22 trở lên và pnpm 9.

```bash
pnpm install
cp .env.example .env          # điền các giá trị ở trên
node --env-file=.env --import tsx src/main.ts   # hoặc: pnpm build && node --env-file=.env dist/main.js
pnpm check                    # typecheck + lint + test + build
```

Biến môi trường: xem [.env.example](.env.example). Thiếu biến bắt buộc thì BE dừng lúc khởi động và liệt kê đủ các
biến còn thiếu, không in giá trị.

## Deploy trên Ubuntu

Dùng [deploy/vm.sh](deploy/vm.sh), cùng cách với `deploy/vm.sh` của sapp-mcp-hub. Script build image Docker từ một
phiên bản git, chạy nó, kiểm tra `/healthz`, và nhớ bản chạy tốt để rollback.

**Chuẩn bị máy chủ (một lần).** Ubuntu 22.04 hoặc 24.04:

```bash
sudo apt-get update && sudo apt-get install -y git curl docker.io docker-compose-v2
sudo usermod -aG docker "$USER"        # rồi đăng xuất, đăng nhập lại
git clone <địa-chỉ-repo> ~/sapp-talenthub-be && cd ~/sapp-talenthub-be
cp .env.example deploy/.env && chmod 600 deploy/.env
nano deploy/.env                       # điền Google, ID, CORS; BE_PUBLISH_PORT=127.0.0.1:8080 nếu có nginx đứng trước
```

Repo để riêng tư thì máy chủ cần một **deploy key** chỉ đọc (GitHub → Settings → Deploy keys), clone bằng địa chỉ SSH.

**Các lệnh:** chạy từ thư mục repo, bằng tài khoản giữ thư mục, không dùng `sudo`.

```bash
deploy/vm.sh deploy            # build và chạy main mới nhất, chờ /healthz
deploy/vm.sh deploy v0.2.0     # một tag, nhánh hoặc commit cụ thể
deploy/vm.sh rollback          # quay về bản chạy tốt trước lần deploy gần nhất
deploy/vm.sh status            # phiên bản, container, /healthz
deploy/vm.sh logs 200          # 200 dòng log cuối
deploy/vm.sh stop              # dừng BE
```

Trước khi đổi gì, `deploy` kiểm tra:
- đủ lệnh `git`, `docker`, `curl` và quyền gọi Docker;
- `deploy/.env` có đủ biến bắt buộc và chỉ chủ file đọc được (`600`);
- thư mục repo không có file bị sửa tại chỗ.

Script chỉ nêu tên biến thiếu, không in giá trị. Build hỏng thì container đang chạy giữ nguyên. Bản mới không healthy
sau 60 giây (đổi bằng `BE_DEPLOY_WAIT_SECONDS`) thì script in log và dừng; khi đó gõ `deploy/vm.sh rollback`.
Trạng thái deploy nằm trong `.deploy/`, không đưa lên git.

**HTTPS.** FE1 chạy trên HTTPS nên BE cũng phải có HTTPS. Thường đặt nginx đứng trước với
`BE_PUBLISH_PORT=127.0.0.1:8080` và `TRUST_PROXY=1`:

```nginx
server {
  server_name api-careers.example.vn;      # tên miền của BE
  client_max_body_size 12m;                # CV 10 MB + các trường form
  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 60s;
  }
  # listen 443 ssl + chứng chỉ: dùng certbot --nginx
}
```

## Nối FE1

Form của FE1 hiện vẫn gửi theo kiểu của Base (`action='apply'` và `Apply.submit` của Base). Cần đổi sang gửi
`fetch` tới BE. Ví dụ tối thiểu:

```html
<script>
document.querySelector('#appform form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  fd.set('job_title', document.querySelector('.job-detail h1.title').textContent.trim());
  const res = await fetch('https://<địa-chỉ-BE>/api/applications', { method: 'POST', body: fd });
  const out = await res.json();
  alert(out.ok ? 'Nộp hồ sơ thành công!' : out.error.message);   // out.error.fields: lỗi theo từng trường
});
</script>
```

Ngoài ra:

- Thêm domain của FE1 vào `CORS_ALLOWED_ORIGINS`.
- Bỏ ô **Giới tính** và ô **Mã bảo mật** (captcha của Base) khỏi form.
- Thêm ô đồng ý xử lý dữ liệu (gửi trong `consent_response`).

## Chưa làm

- **Chống spam**: chưa có captcha, giới hạn số lần gửi hay chặn qua ô bẫy bot (theo quyết định 20/12/2026).
  Khi cần thì thêm vào `src/applications/router.ts`.
- **Ghép mã job**: `job_id_web` là mã của Base, chưa ghép với `ma_job` (dạng `26001`) của TalentHub.
- **Chuyển vào `ung_vien` / `don_ung_tuyen`** và gửi email xác nhận cho ứng viên.

## Dữ liệu cá nhân

Theo `docs/ai/personal-data.md` của TalentHub:

- Log của BE chỉ ghi mã đơn, mã job, mã lỗi và thời gian xử lý. Không ghi tên, email, SĐT hay tên file.
- CV chỉ nằm trong bộ nhớ trong lúc xử lý, không ghi ra đĩa máy chủ.
- Không đưa dữ liệu thật vào repo, test hay ví dụ. Test dùng `Nguyễn Văn A`, `uv01@example.com`.

## Cấu trúc

```
src/
  main.ts                    khởi động: đọc env, nối các phần
  app.ts                     Express: CORS, /healthz, xử lý lỗi
  config.ts                  env (zod)
  errors.ts, logger.ts       mã lỗi; log JSON không có dữ liệu cá nhân
  google/client.ts           OAuth refresh token, gọi Google API, thử lại khi gặp 401
  google/drive.ts            tải CV, đưa vào thùng rác
  google/sheets.ts           đọc/ghi tab
  applications/
    router.ts                POST /api/applications (multer, CV trong bộ nhớ)
    form.ts                  kiểm tra trường form
    cv.ts                    kiểm tra CV (đuôi + nội dung đầu file)
    intake-sheet.ts          tab ung_tuyen_website: cột, tạo tab, ghi theo tên cột
    service.ts               luồng nộp: Drive → Sheet → nhat_ky
scripts/get-refresh-token.ts lấy refresh token cho tài khoản hệ thống
test/                        vitest + Google giả trong bộ nhớ (test/fake-google.ts)
deploy/                      Dockerfile, compose.yaml, vm.sh (deploy tay trên Ubuntu)
```
