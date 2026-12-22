import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { JOBS_NOW, PDF, setup, VALID_FIELDS } from './helpers.js';

/** Spec kb/specs/2026-12-22-an-tin-dong-tuc-thi.md, tiêu chí 6 và 7: khoảng đệm ngắn có tuổi tối đa, và cấu hình. "Hôm nay" là 2026-12-21 10:00 giờ VN (JOBS_NOW). */

const JOB_HEADER = ['ma_job', 'ten_vi_tri', 'trang_thai', 'che_do_hien_thi', 'ngay_mo', 'han_dang_web'];
const jobRow = (id: string, over: { trang_thai?: string; ngay_mo?: string; han_dang_web?: string } = {}) => [
  id,
  `Tin ${id}`,
  over.trang_thai ?? 'Mở',
  'Công khai',
  over.ngay_mo ?? '2026-12-15',
  over.han_dang_web ?? '2026-12-31',
];

type App = ReturnType<typeof setup>['app'];
const list = (a: App) => request(a).get('/api/jobs');
const detail = (a: App, id: string) => request(a).get(`/api/jobs/${id}`);
const ids = async (a: App) => ((await list(a).expect(200)).body.data.jobs as { id: string }[]).map((j) => j.id);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const at = (seconds: number) => new Date(JOBS_NOW.getTime() + seconds * 1000);
const jobReads = (g: ReturnType<typeof setup>['google']) => g.state.requests.filter((r) => /\/values\/'job'\?/.test(decodeURIComponent(r.url))).length;

function postApplication(a: App, jobId: string) {
  let req = request(a).post('/api/applications');
  for (const [k, v] of Object.entries({ ...VALID_FIELDS, job_id: jobId, job_title: 'Tên form gửi' })) req = req.field(k, v);
  return req.attach('file', PDF, 'cv.pdf');
}

describe('AC6, AC7 — khoảng đệm: dùng thẳng / trả cũ và đọc nền / chờ đọc lại có hạn', () => {
  const FRESH = { ttlMs: 60_000, maxAgeMs: 120_000, waitMs: 50 };
  const twoJobs = (g: ReturnType<typeof setup>['google']) => g.state.tabs.get('job')!.push(jobRow('26002'));

  it('tuổi 59 giây: dùng thẳng, không đọc Google', async () => {
    let now = JOBS_NOW;
    const { app: a, google } = setup({ tabs: { job: [JOB_HEADER, jobRow('26001')] }, jobs: { now: () => now, ...FRESH } });
    await ids(a);
    twoJobs(google);
    now = at(59);
    expect(await ids(a)).toEqual(['26001']);
    await sleep(20);
    expect(jobReads(google)).toBe(1);
  });

  it.each([61, 119])('tuổi %i giây: trả ngay bản cũ, đọc lại ở nền, lượt sau thấy bản mới', async (age) => {
    let now = JOBS_NOW;
    const { app: a, google } = setup({ tabs: { job: [JOB_HEADER, jobRow('26001')] }, jobs: { now: () => now, ...FRESH } });
    await ids(a);
    twoJobs(google);
    now = at(age);
    expect(await ids(a)).toEqual(['26001']);
    await sleep(20);
    expect(jobReads(google)).toBe(2);
    expect((await ids(a)).sort()).toEqual(['26001', '26002']);
  });

  it('tuổi 121 giây: lượt hỏi chờ đọc lại và trả ngay bản mới', async () => {
    let now = JOBS_NOW;
    const { app: a, google } = setup({ tabs: { job: [JOB_HEADER, jobRow('26001')] }, jobs: { now: () => now, ...FRESH } });
    await ids(a);
    google.state.tabs.get('job')![1]![2] = 'Đóng';
    now = at(121);
    expect(await ids(a)).toEqual([]);
    await detail(a, '26001').expect(404);
  });

  it('tuổi 121 giây mà Google treo: chờ tối đa waitMs rồi trả bản tốt gần nhất, cả danh sách, chi tiết và nộp hồ sơ', async () => {
    let now = JOBS_NOW;
    const { app: a, google } = setup({
      tabs: { job: [JOB_HEADER, jobRow('26001')], nhat_ky: [['thoi_diem']] },
      jobs: { now: () => now, ...FRESH, rejectUnknownJob: true },
    });
    await ids(a);
    google.state.hang.push(/GET .*values\/(%27|')job/); // chỉ lượt đọc tab tin; ghi sổ hồ sơ vẫn chạy
    now = at(121);
    const started = Date.now();
    expect(await ids(a)).toEqual(['26001']);
    const waited = Date.now() - started;
    expect(waited).toBeGreaterThanOrEqual(40);
    expect(waited).toBeLessThan(1500);
    await detail(a, '26001').expect(200);
    await postApplication(a, '26001').expect(201);
  });

  it('tuổi 121 giây mà Google sập: vẫn 200 với bản cũ, không 500/502', async () => {
    let now = JOBS_NOW;
    const { app: a, google } = setup({ tabs: { job: [JOB_HEADER, jobRow('26001')] }, jobs: { now: () => now, ...FRESH } });
    await ids(a);
    google.state.failNext.push({ match: /GET \/v4\/spreadsheets\/.*values/, status: 500 });
    now = at(121);
    expect(await ids(a)).toEqual(['26001']);
  });

  it('chưa từng có bản nào mà Google sập: 502 UPSTREAM_FAILED', async () => {
    const { app: a, google } = setup({ tabs: { job: [JOB_HEADER, jobRow('26001')] }, jobs: { ...FRESH } });
    google.state.failNext.push({ match: /GET \/v4\/spreadsheets\/.*values/, status: 500 });
    const res = await list(a).expect(502);
    expect(res.body.error.code).toBe('UPSTREAM_FAILED');
  });
});

describe('cấu hình', () => {
  const base = {
    GOOGLE_OAUTH_CLIENT_ID: 'a',
    GOOGLE_OAUTH_CLIENT_SECRET: 'b',
    GOOGLE_OAUTH_REFRESH_TOKEN: 'c',
    ATS_DATA_SPREADSHEET_ID: 'd',
    CV_APPLY_FOLDER_ID: 'e',
  };

  it('không đặt biến mới nào: mặc định đệm 60 giây, tuổi tối đa 120, chờ 5, nghỉ 10; lệnh làm mới và FE tắt', () => {
    const c = loadConfig(base);
    expect([c.JOBS_CACHE_SECONDS, c.JOBS_CACHE_MAX_AGE_SECONDS, c.JOBS_REFRESH_WAIT_SECONDS, c.JOBS_REFRESH_MIN_INTERVAL_SECONDS]).toEqual([60, 120, 5, 10]);
    expect([c.JOBS_REFRESH_SECRET, c.JOBS_FE_REVALIDATE_URL, c.JOBS_FE_REVALIDATE_SECRET]).toEqual(['', '', '']);
  });

  it('.env cũ chỉ đặt JOBS_CACHE_SECONDS=300: vẫn nạp được, tuổi tối đa tự là 600', () => {
    const c = loadConfig({ ...base, JOBS_CACHE_SECONDS: '300' });
    expect([c.JOBS_CACHE_SECONDS, c.JOBS_CACHE_MAX_AGE_SECONDS]).toEqual([300, 600]);
  });

  it('tuổi tối đa nhỏ hơn khoảng đệm, hay địa chỉ FE không phải http(s): báo lỗi nêu tên biến', () => {
    expect(() => loadConfig({ ...base, JOBS_CACHE_SECONDS: '60', JOBS_CACHE_MAX_AGE_SECONDS: '30' })).toThrow(/JOBS_CACHE_MAX_AGE_SECONDS/);
    expect(() => loadConfig({ ...base, JOBS_FE_REVALIDATE_URL: 'ftp://fe.example/x' })).toThrow(/JOBS_FE_REVALIDATE_URL/);
  });
});

describe('giữ nguyên dạng trả về', () => {
  it('GET /api/jobs vẫn gửi cache-control: public, max-age=60', async () => {
    const { app: a } = setup({ tabs: { job: [JOB_HEADER, jobRow('26001')] }, jobs: {} });
    expect((await list(a).expect(200)).headers['cache-control']).toBe('public, max-age=60');
  });
});
