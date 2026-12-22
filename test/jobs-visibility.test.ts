import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { INTAKE_COLUMNS } from '../src/applications/intake-sheet.js';
import { cvFiles, PDF, setup, VALID_FIELDS } from './helpers.js';

/** Spec kb/specs/2026-12-22-an-tin-dong-tuc-thi.md, tiêu chí 8 và 9: tin chưa tới ngày mở và tin Base không đang tuyển không hiện. "Hôm nay" là 2026-12-21 10:00 giờ VN (JOBS_NOW). */

const JOB_HEADER = ['ma_job', 'ten_vi_tri', 'trang_thai', 'che_do_hien_thi', 'ngay_mo', 'han_dang_web'];
const jobRow = (id: string, over: { trang_thai?: string; ngay_mo?: string; han_dang_web?: string } = {}) => [
  id,
  `Tin ${id}`,
  over.trang_thai ?? 'Mở',
  'Công khai',
  over.ngay_mo ?? '2026-12-15',
  over.han_dang_web ?? '2026-12-31',
];

const BASE_HEADER_NO_STATUS = ['ma_tin', 'ten_vi_tri', 'ngay_mo', 'han_nop'];
const BASE_HEADER = ['ma_tin', 'ten_vi_tri', 'ngay_mo', 'han_nop', 'trang_thai'];

type App = ReturnType<typeof setup>['app'];
const list = (a: App) => request(a).get('/api/jobs');
const detail = (a: App, id: string) => request(a).get(`/api/jobs/${id}`);
const ids = async (a: App) => ((await list(a).expect(200)).body.data.jobs as { id: string }[]).map((j) => j.id);
const jobReads = (g: ReturnType<typeof setup>['google']) => g.state.requests.filter((r) => /\/values\/'job'\?/.test(decodeURIComponent(r.url))).length;

function postApplication(a: App, jobId: string) {
  let req = request(a).post('/api/applications');
  for (const [k, v] of Object.entries({ ...VALID_FIELDS, job_id: jobId, job_title: 'Tên form gửi' })) req = req.field(k, v);
  return req.attach('file', PDF, 'cv.pdf');
}

describe('AC8 — tin TalentHub chưa tới ngày mở không hiện (giờ VN)', () => {
  it('ngay_mo hôm qua và hôm nay hiện; ngày mai, trống, sai dạng ẩn — ở danh sách, chi tiết và khi nộp hồ sơ', async () => {
    const { app: a, google } = setup({
      tabs: {
        job: [
          JOB_HEADER,
          jobRow('26001', { ngay_mo: '2026-12-20' }),
          jobRow('26002', { ngay_mo: '2026-12-21' }),
          jobRow('26003', { ngay_mo: '2026-12-22' }),
          jobRow('26004', { ngay_mo: '' }),
          jobRow('26005', { ngay_mo: 'sắp mở' }),
        ],
        nhat_ky: [['thoi_diem']],
      },
      jobs: { rejectUnknownJob: true },
    });
    expect((await ids(a)).sort()).toEqual(['26001', '26002']);
    await detail(a, '26002').expect(200);
    await detail(a, '26003').expect(404);

    const res = await postApplication(a, '26003').expect(400);
    expect(res.body.error.code).toBe('INVALID_INPUT');
    expect(Object.keys(res.body.error.fields)).toEqual(['job_id']);
    expect(cvFiles(google.state)).toHaveLength(0);
    await postApplication(a, '26002').expect(201);
    expect(google.state.tabs.get('ung_tuyen_website')![1]![INTAKE_COLUMNS.indexOf('ten_vi_tri')]).toBe('Tin 26002');
  });

  it('máy chủ chạy UTC: 23:59:59 ngày 21 giờ VN tin mở ngày 22 còn ẩn, 00:00 ngày 22 hiện ngay dù bản đệm đọc từ hôm trước', async () => {
    let now = new Date('2026-12-21T16:59:59Z');
    const { app: a, google } = setup({ tabs: { job: [JOB_HEADER, jobRow('26003', { ngay_mo: '2026-12-22' })] }, jobs: { now: () => now, ttlMs: 3_600_000 } });
    expect(await ids(a)).toEqual([]);
    await detail(a, '26003').expect(404);
    now = new Date('2026-12-21T17:00:00Z');
    const reads = jobReads(google);
    expect(await ids(a)).toEqual(['26003']);
    await detail(a, '26003').expect(200);
    expect(jobReads(google)).toBe(reads);
  });

  it('tin Base cũng chỉ hiện từ 00:00 ngày ngay_mo theo bản đệm cũ', async () => {
    let now = new Date('2026-12-21T16:59:59Z');
    const { app: a } = setup({
      tabs: { job: [JOB_HEADER], tin_base: [BASE_HEADER_NO_STATUS, ['6922', 'Base', '2026-12-22', '2026-12-31']] },
      jobs: { now: () => now, ttlMs: 3_600_000 },
    });
    expect(await ids(a)).toEqual([]);
    now = new Date('2026-12-21T17:00:00Z');
    expect(await ids(a)).toEqual(['6922']);
  });
});

describe('AC9 — tin Base chỉ hiện khi trang_thai nghĩa là đang tuyển', () => {
  const baseApp = (rows: unknown[][], header = BASE_HEADER) =>
    setup({ tabs: { job: [JOB_HEADER], tin_base: [header, ...rows] }, jobs: {} }).app;
  const row = (id: string, status: unknown) => [id, `Base ${id}`, '2026-12-01', '2026-12-31', status];

  it('chỉ "Mở", "Đang tuyển", open, active (không phân biệt hoa thường, dấu cách thừa) hiện; trống và giá trị khác ẩn', async () => {
    const a = baseApp([
      row('1001', 'Mở'),
      row('1002', '  đang tuyển  '),
      row('1003', 'OPEN'),
      row('1004', ' Active '),
      row('1005', ''),
      row('1006', 'Đóng'),
      row('1007', 'closed'),
      row('1008', 'Tạm dừng'),
      row('1009', 'đang tuyển gấp'),
      ['1010', 'Base 1010', '2026-12-01', '2026-12-31'], // dòng thiếu ô trang_thai
    ]);
    expect((await ids(a)).sort()).toEqual(['1001', '1002', '1003', '1004']);
  });

  it('tab không có cột trang_thai: mọi dòng hợp lệ hiện như cũ', async () => {
    const a = baseApp([['1001', 'Base 1001', '2026-12-01', '2026-12-31'], ['1002', 'Base 1002', '2026-12-01', '2026-12-31']], BASE_HEADER_NO_STATUS);
    expect((await ids(a)).sort()).toEqual(['1001', '1002']);
  });

  it('tin Base đóng: chi tiết 404 và nộp hồ sơ bị từ chối khi bật chặn', async () => {
    const { app: a } = setup({
      tabs: { job: [JOB_HEADER], tin_base: [BASE_HEADER, row('1006', 'Đóng')], nhat_ky: [['thoi_diem']] },
      jobs: { rejectUnknownJob: true },
    });
    await detail(a, '1006').expect(404);
    await postApplication(a, '1006').expect(400);
  });
});
