# sapp-talenthub-be

BE của trang tuyển dụng SAPP (**FE1**, repo `sapp-careers`), dùng dữ liệu của CMS **TalentHub** (**FE2**, repo
`sapp-talenthub-test`) trên Google Drive. BE làm hai việc:

1. **Hiển thị tin tuyển dụng** (`GET /api/jobs`, `GET /api/jobs/:id`): đọc tin từ tab `job` của TalentHub và tab tin
   Base (`tin_base`, do script Apps Script của HR sync từ Base E-Hiring), trả JSON cho FE1.
2. **Nhận hồ sơ ứng tuyển** (`POST /api/applications`), ghi đúng chỗ và đúng quy ước CMS đọc, như hồ sơ TA tự thêm:
   - **CV** → `03_CV_Apply/<năm>/<mã tin>/` trên Google Drive, tên theo quy ước của CMS.
   - **Hồ sơ** → tab `ung_vien`, `don_ung_tuyen`, `nhat_ky_giai_doan`, `hang_doi_ai`, `nhat_ky` của `ATS_Data`.
   - **Sổ nhận hồ sơ** → một dòng mỗi lần nộp ở tab `ung_tuyen_website`, kể cả khi hồ sơ không vào CMS được.

BE chỉ đọc tab `job`, `tin_base` và file JD; chỉ thêm dòng và chỉ sửa dòng của chính mình. BE không gọi Base, không giữ
token Base, không gửi email cho ứng viên và không chấm CV (chỉ xếp việc vào `hang_doi_ai`).
Spec: [kb/specs/2026-12-21-ghi-ho-so-theo-cau-truc-cms.md](kb/specs/2026-12-21-ghi-ho-so-theo-cau-truc-cms.md).

## Luồng

```
FE1 (form ứng tuyển)
  │  POST /api/applications   multipart/form-data, CV ở trường "file"
  ▼
sapp-talenthub-be
  1. Kiểm tra form + CV (đuôi pdf/doc/docx, kiểm cả nội dung đầu file, ≤ 10 MB)
  2. Tin theo tab job của CMS: đang nhận (mọi trạng thái trừ Đóng), đã đóng, hay không có
  3. Tin đang nhận: tìm ứng viên trùng (email; 9 số cuối SĐT; họ tên) và cấp mã UV kế tiếp
  4. Tải CV vào 03_CV_Apply/<năm>/<mã tin>/  → "<mã UV>_<viết tắt vị trí>_Website_<ddMMyyyy>_<Ho_Ten>.<đuôi>"
  5. Thêm một dòng vào ung_tuyen_website (nếu hỏng → CV vừa tải vào thùng rác, trả 502)
  6. Tin đang nhận: ghi ung_vien (người mới), don_ung_tuyen, nhat_ky_giai_doan, hang_doi_ai, nhat_ky
     (hỏng sau vài lần thử → vẫn 201, sổ ghi "chưa vào CMS: lỗi ghi")
  7. Cập nhật sổ (trạng thái, mã đơn); kiểm trùng mã UV ngay, sau 30 giây, 5 phút và 10 phút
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
| `UNAUTHORIZED` | 401 | `POST /api/jobs/refresh` thiếu hoặc sai khoá |
| `RATE_LIMITED` | 429 | `POST /api/jobs/refresh` gọi sát nhau (kèm `Retry-After`) |
| `UPSTREAM_FAILED` | 502 | Google lỗi / quá giờ / thiếu quyền / tab thiếu cột |

`message` là lời hiện được cho ứng viên. Lỗi chi tiết chỉ nằm trong log của BE.

### `GET /api/jobs`, `GET /api/jobs/:id`

Hợp đồng đầy đủ (từng trường, kiểu, ví dụ): [kb/decisions/2026-12-21-hop-dong-api-tin-tuyen-dung.md](kb/decisions/2026-12-21-hop-dong-api-tin-tuyen-dung.md).

- `GET /api/jobs` → `{ ok, data: { generatedAt, jobs: JobSummary[], facets: { departments, locations, jobTypes } } }`:
  mọi tin đang hiện, tin mở gần nhất lên đầu, danh mục lọc kèm số tin.
- `GET /api/jobs/:id` → `{ ok, data: { job: JobDetail, related: JobSummary[] } }`: `descriptionHtml` là JD đã làm sạch
  (chỉ thẻ định dạng, link http/https/mailto), `related` tối đa 3 tin, cùng phòng ban trước.
- Tin không hiện hay mã không có: `404 NOT_FOUND`, giống hệt nhau. Google lỗi khi chưa có bản nào: `502 UPSTREAM_FAILED`.
- Công khai, không đăng nhập; `Cache-Control: public, max-age=60`. Chỉ trả trường tin đăng; không bao giờ trả TA phụ trách,
  email Hiring Manager, số lượng, SLA, mã order, link Drive hay dữ liệu ứng viên.

**Tin nào được hiện**

| Nguồn | Điều kiện |
|---|---|
| TalentHub (tab `job`) | `trang_thai` = `Mở`, `che_do_hien_thi` = `Công khai`, hôm nay (giờ VN) từ `ngay_mo` tới hết `han_dang_web`; có `ma_job`, `ten_vi_tri`, `ngay_mo`, `han_dang_web` đọc được. JD: file ở `link_jd`: Google Docs xuất thẳng; Word, PDF chuyển qua một bản Google Docs tạm (xoá ngay sau khi xuất); loại khác thì JD rỗng. Thu nhập: nguyên ô `khung_luong` |
| Base (tab `tin_base`) | Hôm nay nằm trong `ngay_mo` … `han_nop`. Tab có cột `trang_thai` (tuỳ chọn) thì chỉ dòng `Mở`, `Đang tuyển`, `open`, `active` (không phân biệt hoa thường, bỏ khoảng trắng thừa) hiện; ô trống hay giá trị khác thì ẩn. Cấu trúc tab: [kb/decisions/2026-12-21-sync-base-o-talenthub.md](kb/decisions/2026-12-21-sync-base-o-talenthub.md). Tab chưa có hay sai cấu trúc: bỏ nguồn Base, tin TalentHub vẫn hiện |

Cùng một mã ở cả hai nguồn: dùng tin TalentHub. Mã tin chỉ gồm `A-Za-z0-9_-`.

**Bộ nhớ đệm.** Nhiều lượt hỏi cùng lúc chỉ đọc Google một lần. Bản tin tuổi dưới `JOBS_CACHE_SECONDS` (mặc định 60) dùng
thẳng; từ đó tới dưới `JOBS_CACHE_MAX_AGE_SECONDS` (mặc định 120; `JOBS_CACHE_SECONDS` lớn hơn mức này, như `.env` cũ đặt 300, bị kẹp xuống
một nửa mức này, 60 với mặc định, và BE ghi một cảnh báo khi khởi động) vẫn được trả ngay trong lúc BE đọc lại ở nền; từ tuổi tối đa trở đi, lượt hỏi kế tiếp chờ đọc lại tối đa
`JOBS_REFRESH_WAIT_SECONDS` (mặc định 5) rồi trả bản mới, hoặc bản tốt gần nhất nếu Google chậm hay lỗi. JD tin đọc lại
mỗi `max(JOBS_CACHE_SECONDS, 300 giây)`; JD đọc lỗi cũng được nhớ một chu kỳ. Tin hết hạn biến khỏi danh sách đúng 0h giờ VN, tin tới
ngày mở hiện đúng 0h giờ VN, không chờ làm mới. Khi công tắc chặn tắt, lượt nộp hồ sơ chờ danh sách tin tối đa 3 giây rồi
nhận với tên form.

**Lệnh làm mới (`POST /api/jobs/refresh`).** Để tin vừa đóng biến ngay, nơi đóng tin (Apps Script của TalentHub) gọi
lệnh này với header `x-refresh-secret: <JOBS_REFRESH_SECRET>`. Chỉ có khi `JOBS_REFRESH_SECRET` có giá trị; để trống thì
đường này trả `404` như đường không có. Khoá sai hay thiếu: `401`, BE không đọc Google. Khoá đúng: BE bỏ bản đang giữ,
đọc lại Google và trả `200 { "ok": true }`. Lệnh tới lúc BE đang đọc chờ một lượt đọc nối đuôi dùng chung (lượt đang chạy có thể đã chụp Sheet
trước thay đổi), nên một cụm lệnh đọc Google tối đa hai lần. Mọi lượt đọc thật bắt đầu cách lúc lượt trước kết thúc ít nhất
`JOBS_REFRESH_MIN_INTERVAL_SECONDS` (mặc định 10): lượt nối đuôi chờ hết khoảng nghỉ rồi mới đọc (người gọi chờ nó, tối đa
phần còn lại của lượt đang chạy + khoảng nghỉ + một lượt đọc, rồi nhận `200`); lệnh tới lúc rảnh mà còn trong khoảng nghỉ nhận
`429` kèm `Retry-After`, và BE tự đọc một lượt khi hết khoảng nghỉ (nhiều lệnh 429 chỉ một lượt) nên không ai phải gọi lại. `JOBS_REFRESH_SECRET` phải từ 16 ký tự; `JOBS_FE_REVALIDATE_URL` phải là https (http chỉ nhận
`localhost` / `127.0.0.1`), không thì BE không khởi động. Google lỗi: `502 UPSTREAM_FAILED` cho
lệnh đó, các lượt hỏi khác vẫn nhận bản cũ. Đường này không trả header CORS (chỉ dành cho máy chủ gọi máy chủ).
Khi cả `JOBS_FE_REVALIDATE_URL` và `JOBS_FE_REVALIDATE_SECRET` có giá trị, sau mỗi lần đọc thật BE gọi `POST` địa chỉ đó
(khoá trong header `x-revalidate-secret`, chờ tối đa 3 giây); FE lỗi hay chậm chỉ ghi cảnh báo, lệnh của BE vẫn `200`.

**Nộp hồ sơ đối chiếu tin.** `job_id` khớp một tin đang hiện thì `ten_vi_tri` lưu theo tên của nguồn tin. Khi
`APPLICATIONS_REJECT_UNKNOWN_JOB=true`, mã không phải tin đang hiện bị trả `400 INVALID_INPUT` ở `fields.job_id`
trước khi tải CV. Mặc định tắt: nhận mọi mã, tên lấy từ form.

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
| `trang_thai_xu_ly` | `đã vào CMS`, `đã vào CMS: gộp hồ sơ`, `trùng đơn`, `chưa vào CMS: tin Base`, `chưa vào CMS: tin không có trên CMS`, `chưa vào CMS: tin đã đóng`, `chưa vào CMS: lỗi ghi` |
| `ma_don_ats` | `ma_don` của đơn trong `don_ung_tuyen` (đơn đang có khi trùng đơn); trống khi không vào CMS |

- Lần ghi đầu tiên: BE tạo tab nếu chưa có, ghi dòng tiêu đề và đóng băng dòng 1.
- BE ghi **theo tên cột** ở dòng 1, nên TA có thể thêm cột hoặc đổi thứ tự cột. Tab thiếu cột nào của BE thì BE
  dừng và báo lỗi, không tự sửa tiêu đề. Tiêu đề chỉ được đọc một lần khi BE khởi động: đổi cột thì khởi động lại BE.
- Ô được ghi dạng `RAW`, nên SĐT giữ số 0 ở đầu. Chuỗi mở đầu bằng `= + - @` được thêm `'` phía trước, giống
  `lamSachO_` của TalentHub.

## Ghi vào CMS

| Việc | Quy tắc |
|---|---|
| Tin | Có trong tab `job` và không `Đóng` thì vào CMS. Không có: CV ở `<năm>/Base-<mã>/` (tin Base đang hiện) hoặc `<năm>/Khac-<mã>/`, tên bắt đầu bằng mã đơn website. `Đóng`: CV ở thư mục của tin |
| Trùng | Email (bỏ khoảng trắng, chữ thường) hoặc 9 số cuối SĐT trùng: gộp vào ứng viên cũ, không sửa dòng của họ. Đã có đơn ở tin này: không thêm đơn. Chỉ trùng họ tên (bỏ dấu): ứng viên mới, `trang_thai_kiem_tra` = `Cần TA kiểm tra trùng`. Black list: vẫn nhận |
| Mã | `UV` + 5 chữ số kế tiếp số lớn nhất trong `ung_vien` (chung dãy với CMS); đơn `D<mã tin>-<mã UV>`. Các lượt nộp qua BE ghi lần lượt. Trùng mã với dòng CMS tạo cùng lúc (kể cả lượt nhập CV Sourcing giữ khoá tới 4,5 phút): BE đổi mã của chính mình ở mọi chỗ đã ghi, đổi tên file CV, thêm dòng `DOI_MA_UV` vào `nhat_ky`; kiểm ngay, sau 30 giây, 5 phút, 10 phút. Dòng của BE được tìm lại theo nội dung; không chắc thì không sửa |
| Giá trị | Đơn ở bước `Application`, nguồn `Website`, kho `CV Apply`, việc AI `CHAM_CV_V31` trạng thái `Chờ`, người làm `web:sapp-careers`. Ghi kiểu `USER_ENTERED`: ngày giờ thành ô ngày (giờ VN, theo múi giờ của bảng tính), chữ ép thành chữ |
| Lỗi | Mỗi bước thử lại trong 15 giây; trước khi thử lại đọc lại tab, dòng mang mã của BE đã có thì không thêm lần nữa. Sổ ghi "lỗi ghi" từ đầu, chỉ đổi khi CMS đã ghi xong; đã tạo ứng viên mà chưa có đơn thì sổ ghi kèm mã UV. Đọc tab `job` quá 3 giây hay đọc `ung_vien` quá 10 giây: vẫn lưu CV và sổ, ghi "lỗi ghi" |

## Chuẩn bị Google (một lần, IT làm)

BE đăng nhập bằng **OAuth refresh token của một tài khoản hệ thống**, cùng cách `sapp-mcp-hub` làm, không dùng
service account. Lý do: service account không có dung lượng Drive, nên không tải file vào thư mục My Drive được.

1. **Google Cloud project**: bật **Google Drive API** và **Google Sheets API**. Tạo OAuth client loại
   **Desktop app**, lấy `client_id` và `client_secret`. Nếu màn hình đồng ý OAuth đang ở chế độ *External* +
   *Testing*, refresh token hết hạn sau 7 ngày, nên chọn *Internal* (chỉ tài khoản `sapp.edu.vn`).
2. **Quyền**: tài khoản hệ thống (ví dụ `tuyendung@`, chủ sở hữu thư mục TalentHub) cần quyền **Chỉnh sửa**
   `ATS_Data` và thư mục `03_CV_Apply` (BE tạo thư mục năm, thư mục tin bên trong), và quyền **Xem** các file JD trong
   `02_Job` mà `link_jd` trỏ tới. JD Word, PDF được chép tạm thành Google Docs trong Drive của chính tài khoản này rồi xoá.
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
- **Script sync Base → `tin_base`**: thuộc repo `sapp-talenthub-demo` (HR làm, giữ token Base).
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
  google/drive.ts            tải CV, thư mục con, đổi tên, thùng rác; JD Docs/Word/PDF sang HTML
  google/sheets.ts           đọc/ghi tab
  jobs/
    router.ts                GET /api/jobs, GET /api/jobs/:id, POST /api/jobs/refresh
    refresh.ts               lệnh làm mới: kiểm khoá, gộp lệnh cùng lúc, khoảng nghỉ, báo FE
    catalog.ts               gộp hai nguồn, bộ nhớ đệm, danh mục lọc, tin liên quan, JD
    talenthub.ts             tab job → tin (quy tắc hiện tin)
    base-tab.ts              tab tin_base → tin
    sanitize.ts              làm sạch HTML của JD
    text.ts, table.ts        ngày giờ VN, slug, loại hình; đọc tab theo tên cột
    types.ts                 dạng dữ liệu theo hợp đồng API
  applications/
    router.ts                POST /api/applications (multer, CV trong bộ nhớ)
    form.ts                  kiểm tra trường form
    cv.ts                    kiểm tra CV (đuôi + nội dung đầu file)
    intake-sheet.ts          tab ung_tuyen_website (sổ nhận hồ sơ): cột, tạo tab, ghi và sửa theo tên cột
    cms-rules.ts             luật chép từ CMS: chuẩn hoá trùng, mã UV, viết tắt vị trí, tên file CV
    cms-table.ts             đọc, ghi tab CMS theo tên cột (USER_ENTERED: ngày là ô ngày, chữ là chữ)
    cms-intake.ts            hồ sơ vào CMS: phân loại tin, trùng, ghi các tab, tự sửa trùng mã UV
    service.ts               luồng nộp: tin → trùng → Drive → sổ → CMS
scripts/get-refresh-token.ts lấy refresh token cho tài khoản hệ thống
test/                        vitest + Google giả trong bộ nhớ (test/fake-google.ts)
deploy/                      Dockerfile, compose.yaml, vm.sh (deploy tay trên Ubuntu)
```
