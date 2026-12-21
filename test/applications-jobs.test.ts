import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { INTAKE_COLUMNS } from '../src/applications/intake-sheet.js';
import { cvFiles, PDF, setup, VALID_FIELDS, type JobsOptions } from './helpers.js';

/** Tab `job` tối thiểu: một tin đang hiện (26001) và một tin đã đóng (26009). */
const JOB_TAB = [
  ['ma_job', 'ten_vi_tri', 'trang_thai', 'che_do_hien_thi', 'ngay_mo', 'han_dang_web'],
  ['26001', 'Chuyên viên Marketing (TalentHub)', 'Mở', 'Công khai', '2026-12-15', '2026-12-31'],
  ['26009', 'Tin đã đóng', 'Đóng', 'Công khai', '2026-12-15', '2026-12-31'],
];

function app(jobs: JobsOptions) {
  return setup({ tabs: { job: JOB_TAB, nhat_ky: [['thoi_diem']] }, jobs });
}

function post(a: ReturnType<typeof setup>['app'], jobId: string) {
  let req = request(a).post('/api/applications');
  for (const [k, v] of Object.entries({ ...VALID_FIELDS, job_id: jobId, job_title: 'Tên form gửi' })) req = req.field(k, v);
  return req.attach('file', PDF, 'cv.pdf');
}

function savedTitle(g: ReturnType<typeof setup>['google']): unknown {
  const tab = g.state.tabs.get('ung_tuyen_website')!;
  return tab[1]![INTAKE_COLUMNS.indexOf('ten_vi_tri')];
}

describe('POST /api/applications đối chiếu với tin đang hiện', () => {
  it('mã khớp tin đang hiện: tên vị trí lưu theo TalentHub, không theo form', async () => {
    const { app: a, google } = app({});
    await post(a, '26001').expect(201);
    expect(savedTitle(google)).toBe('Chuyên viên Marketing (TalentHub)');
  });

  it('công tắc tắt (mặc định): mã lạ hay tin đã đóng vẫn được nhận, tên lấy từ form', async () => {
    for (const id of ['6922', '26009']) {
      const { app: a, google } = app({});
      await post(a, id).expect(201);
      expect(savedTitle(google)).toBe('Tên form gửi');
    }
  });

  it('công tắc bật: tin đã đóng hay mã không có bị từ chối 400 ở job_id, không tải CV, không ghi dòng', async () => {
    for (const id of ['26009', '6922']) {
      const { app: a, google } = app({ rejectUnknownJob: true });
      const res = await post(a, id).expect(400);
      expect(res.body).toEqual({
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'Thông tin chưa hợp lệ, vui lòng kiểm tra lại.', fields: { job_id: 'Vị trí này hiện không nhận hồ sơ.' } },
      });
      expect(cvFiles(google.state)).toHaveLength(0);
      expect(google.state.tabs.has('ung_tuyen_website')).toBe(false);
    }
  });

  it('công tắc bật, tin đang hiện: nhận bình thường', async () => {
    const { app: a, google } = app({ rejectUnknownJob: true });
    await post(a, '26001').expect(201);
    expect(cvFiles(google.state)).toHaveLength(1);
  });

  it('không đọc được danh sách tin: công tắc bật thì 502 và không tải CV; tắt thì vẫn nhận', async () => {
    const on = app({ rejectUnknownJob: true });
    on.google.state.failNext.push({ match: /GET \/v4\/spreadsheets\/.*values/, status: 500 });
    await post(on.app, '26001').expect(502);
    expect(cvFiles(on.google.state)).toHaveLength(0);

    const off = app({});
    off.google.state.failNext.push({ match: /GET \/v4\/spreadsheets\/.*values/, status: 500 });
    await post(off.app, '26001').expect(201);
    expect(savedTitle(off.google)).toBe('Tên form gửi');
  });
});

describe('nộp hồ sơ khi Google chậm (sửa sau review, Q3)', () => {
  it('công tắc tắt và danh sách tin chưa tải được vì Google treo: không chờ quá giới hạn, nhận với tên form', async () => {
    const { app: a, google } = setup({ tabs: { job: JOB_TAB, nhat_ky: [['thoi_diem']] }, jobs: { jobLookupTimeoutMs: 100 } });
    google.state.hang.push(/values\/'?job/);
    google.state.hang.push(/values\/%27job/);
    const started = Date.now();
    await post(a, '26001').expect(201);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(savedTitle(google)).toBe('Tên form gửi');
  });
});

describe('cùng mã ở hai nguồn khi nộp hồ sơ', () => {
  it('tên vị trí lấy theo tin TalentHub', async () => {
    const { app: a, google } = setup({
      tabs: {
        job: [JOB_TAB[0]!, ['6922', 'Tên TalentHub', 'Mở', 'Công khai', '2026-12-15', '2026-12-31']],
        tin_base: [['ma_tin', 'ten_vi_tri', 'ngay_mo', 'han_nop'], ['6922', 'Tên Base', '2026-12-01', '2026-12-31']],
        nhat_ky: [['thoi_diem']],
      },
      jobs: {},
    });
    await post(a, '6922').expect(201);
    expect(savedTitle(google)).toBe('Tên TalentHub');
  });
});
