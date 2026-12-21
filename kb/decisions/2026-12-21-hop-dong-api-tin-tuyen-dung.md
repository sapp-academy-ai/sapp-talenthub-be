---
status: live
applyTo: "src/jobs/**,src/app.ts,src/applications/**"
---

# Hợp đồng API tin tuyển dụng (BE `sapp-talenthub-be` ↔ FE `sapp-careers`)

Spec: kb/specs/2026-12-21-api-tin-tuyen-dung.md

Chốt dạng dữ liệu để BE và FE làm song song. Đổi hợp đồng: sửa file này trong PR của BE, báo bên FE.

## Chung

- Gốc: `<SAPP_CAREERS_API>` (FE đã có biến này cho form nộp hồ sơ). JSON UTF-8. Đọc không cần đăng nhập.
- Thành công: `{ "ok": true, "data": … }`. Lỗi: `{ "ok": false, "error": { "code": "…", "message": "…" } }` như API nộp hồ sơ.
- Mã lỗi dùng ở đây: `NOT_FOUND` (404), `UPSTREAM_FAILED` (502), `INTERNAL` (500).
- Ngày: chuỗi `YYYY-MM-DD` theo giờ Việt Nam. Trường không có giá trị: `null`, không bỏ trường.
- Header `Cache-Control: public, max-age=60`.

## `GET /api/jobs`

```json
{
  "ok": true,
  "data": {
    "generatedAt": "2026-12-21T10:00:00+07:00",
    "jobs": [JobSummary],
    "facets": {
      "departments": [Facet],
      "locations": [Facet],
      "jobTypes": [Facet]
    }
  }
}
```

`jobs`: mọi tin đang hiện, tin có `openDate` mới nhất lên đầu, cùng ngày thì theo `title`. Không chia trang (số tin nhỏ).

`Facet`: `{ "value": "…", "label": "…", "count": 3 }`. `value` khớp với giá trị tương ứng trong `JobSummary`
(`department`, `locations[].name`, `jobType.code`); `count` chỉ đếm tin trong `jobs`. Xếp theo `label`.

## `GET /api/jobs/:id`

```json
{
  "ok": true,
  "data": {
    "job": JobDetail,
    "related": [JobSummary]
  }
}
```

`related`: tối đa 3 tin đang hiện khác, cùng `department` trước. Tin không hiện hoặc mã không có: 404 `NOT_FOUND`.

## `JobSummary`

| Trường | Kiểu | Ghi chú |
|---|---|---|
| `id` | string | Mã tin, dùng cho đường dẫn và trường `job_id` của form. Tin Base: mã Base (ví dụ `"6922"`). Tin TalentHub: `ma_job` (ví dụ `"26001"`). Chỉ gồm `A-Za-z0-9_-` |
| `source` | `"base"` \| `"talenthub"` | |
| `slug` | string | Tên không dấu, chữ thường, gạch nối, ví dụ `"marketing-intern"`. FE dùng `job/<slug>-<id>.html` |
| `title` | string | |
| `department` | string \| null | Phòng ban (Base: tên phòng ban; TalentHub: `khoi`) |
| `team` | string \| null | Bộ phận (TalentHub `bo_phan`; Base: `null`) |
| `locations` | `{ "name": string, "address": string \| null }[]` | Có thể rỗng |
| `jobType` | `{ "code": "ft" \| "pt" \| "intern" \| "fl" \| "other", "label": string }` | `label` tiếng Việt: Toàn thời gian, Bán thời gian, Thực tập, Freelancer, Khác |
| `level` | string \| null | Cấp bậc |
| `salary` | `{ "text": string, "min": number \| null, "max": number \| null, "currency": string \| null }` (`currency`: mã ISO 4217 viết hoa, ví dụ `"VND"`) | `text` là chuỗi để hiện ("17,000,000 — 27,000,000 VNĐ", "Thương lượng"); không có thông tin: `{ "text": "Thương lượng", … null }` |
| `openDate` | `YYYY-MM-DD` | Ngày bắt đầu nhận hồ sơ |
| `deadline` | `YYYY-MM-DD` | Hạn nhận hồ sơ (tin còn hiện tới hết ngày này) |

## `JobDetail`

`JobSummary` cộng:

| Trường | Kiểu | Ghi chú |
|---|---|---|
| `descriptionHtml` | string | JD đã làm sạch: chỉ thẻ định dạng (`p`, `br`, `h1`–`h6`, `ul`, `ol`, `li`, `strong`, `b`, `em`, `i`, `u`, `a`, `table`…), link chỉ `http`/`https`/`mailto`. Chưa có JD: `""` |

## Nộp hồ sơ (`POST /api/applications`, không đổi dạng)

- `job_id` = `JobSummary.id`. `job_title` vẫn gửi; BE dùng tên của nguồn tin khi `job_id` khớp tin đang hiện.
- Khi BE bật công tắc chặn, `job_id` không khớp tin đang hiện bị trả 400 `INVALID_INPUT` với `fields.job_id`.
