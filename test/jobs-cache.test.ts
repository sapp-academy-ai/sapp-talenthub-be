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

  it('D1/N3: .env cũ đặt JOBS_CACHE_SECONDS=300: vẫn nạp được, tuổi tối đa vẫn 120, khoảng đệm bị kẹp xuống một nửa (60, còn đoạn trả bản cũ lúc đọc nền) và có đúng một cảnh báo nêu cả hai giá trị và giá trị mới', () => {
    const warnings: string[] = [];
    const c = loadConfig({ ...base, JOBS_CACHE_SECONDS: '300' }, (m) => warnings.push(m));
    expect([c.JOBS_CACHE_SECONDS, c.JOBS_CACHE_MAX_AGE_SECONDS]).toEqual([60, 120]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('JOBS_CACHE_SECONDS=300');
    expect(warnings[0]).toContain('JOBS_CACHE_MAX_AGE_SECONDS=120');
    expect(warnings[0]).toContain('dùng 60 giây');
  });

  it('D1/N3: tuổi tối đa đặt rõ nhỏ hơn khoảng đệm: không từ chối, kẹp khoảng đệm xuống một nửa tuổi tối đa và cảnh báo; bằng nhau cũng không cảnh báo; không lệch thì không cảnh báo', () => {
    const warnings: string[] = [];
    const c = loadConfig({ ...base, JOBS_CACHE_SECONDS: '60', JOBS_CACHE_MAX_AGE_SECONDS: '30' }, (m) => warnings.push(m));
    expect([c.JOBS_CACHE_SECONDS, c.JOBS_CACHE_MAX_AGE_SECONDS]).toEqual([15, 30]);
    expect(warnings).toHaveLength(1);
    const quiet: string[] = [];
    const ok = loadConfig({ ...base, JOBS_CACHE_SECONDS: '60', JOBS_CACHE_MAX_AGE_SECONDS: '180' }, (m) => quiet.push(m));
    expect([ok.JOBS_CACHE_SECONDS, ok.JOBS_CACHE_MAX_AGE_SECONDS, quiet.length]).toEqual([60, 180, 0]);
    const equal = loadConfig({ ...base, JOBS_CACHE_SECONDS: '60', JOBS_CACHE_MAX_AGE_SECONDS: '60' }, (m) => quiet.push(m));
    expect([equal.JOBS_CACHE_SECONDS, equal.JOBS_CACHE_MAX_AGE_SECONDS, quiet.length]).toEqual([60, 60, 0]);
  });

  it('D1: với .env cũ (JOBS_CACHE_SECONDS=300), tin đóng vẫn biến khi bản tuổi 121 giây, không cần lệnh làm mới', async () => {
    const c = loadConfig({ ...base, JOBS_CACHE_SECONDS: '300' });
    let now = JOBS_NOW;
    const { app: a, google } = setup({
      tabs: { job: [JOB_HEADER, jobRow('26001')] },
      jobs: { now: () => now, ttlMs: c.JOBS_CACHE_SECONDS * 1000, maxAgeMs: c.JOBS_CACHE_MAX_AGE_SECONDS * 1000, waitMs: 50 },
    });
    expect(await ids(a)).toEqual(['26001']);
    google.state.tabs.get('job')![1]![2] = 'Đóng';
    now = at(121);
    expect(await ids(a)).toEqual([]);
  });

  it('N3: với .env cũ (JOBS_CACHE_SECONDS=300), bản tuổi 100 giây trả ngay bản cũ và đọc lại ở nền, nên lượt sau thấy tin đã đóng', async () => {
    const c = loadConfig({ ...base, JOBS_CACHE_SECONDS: '300' });
    let now = JOBS_NOW;
    const { app: a, google } = setup({
      tabs: { job: [JOB_HEADER, jobRow('26001')] },
      jobs: { now: () => now, ttlMs: c.JOBS_CACHE_SECONDS * 1000, maxAgeMs: c.JOBS_CACHE_MAX_AGE_SECONDS * 1000, waitMs: 3000 },
    });
    expect(await ids(a)).toEqual(['26001']);
    google.state.tabs.get('job')![1]![2] = 'Đóng';
    now = at(100);
    expect(await ids(a)).toEqual(['26001']); // trả ngay bản cũ, không chờ
    await new Promise((r) => setTimeout(r, 50)); // lượt đọc nền xong
    expect(await ids(a)).toEqual([]);
  });

  it('địa chỉ FE: ftp và http khác localhost bị từ chối nêu tên biến; https, http://localhost và http://127.0.0.1 nhận', () => {
    for (const bad of ['ftp://fe.example/x', 'http://fe.example/x', 'https://']) {
      expect(() => loadConfig({ ...base, JOBS_FE_REVALIDATE_URL: bad })).toThrow(/JOBS_FE_REVALIDATE_URL/);
    }
    for (const good of ['https://fe.example/api/revalidate', 'http://localhost:3000/api/revalidate', 'http://127.0.0.1:3000/x']) {
      expect(loadConfig({ ...base, JOBS_FE_REVALIDATE_URL: good }).JOBS_FE_REVALIDATE_URL).toBe(good);
    }
  });

  it('D7: khoá làm mới ngắn hơn 16 ký tự bị từ chối nêu tên biến (không in giá trị); 16 ký tự và rỗng nhận', () => {
    expect(() => loadConfig({ ...base, JOBS_REFRESH_SECRET: 'ngan-15-ky-tu-x' })).toThrow(/JOBS_REFRESH_SECRET/);
    try {
      loadConfig({ ...base, JOBS_REFRESH_SECRET: 'ngan-15-ky-tu-x' });
    } catch (e) {
      expect(String(e)).not.toContain('ngan-15-ky-tu-x');
    }
    expect(loadConfig({ ...base, JOBS_REFRESH_SECRET: 'dung-16-ky-tu-xx' }).JOBS_REFRESH_SECRET).toBe('dung-16-ky-tu-xx');
    expect(loadConfig({ ...base, JOBS_REFRESH_SECRET: '' }).JOBS_REFRESH_SECRET).toBe('');
  });
});

describe('D4, D5 — bộ nhớ đệm JD và lượt đọc đầu tiên', () => {
  const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const JD_ID = 'JDfile0000000000000000000001';

  it('D4: JD chỉ đọc lại sau 300 giây dù JOBS_CACHE_SECONDS ngắn hơn (không tăng số lần gọi Drive)', async () => {
    let now = JOBS_NOW;
    const jobTab = [
      [...JOB_HEADER, 'link_jd'],
      [...jobRow('26001'), `https://drive.google.com/file/d/${JD_ID}/view`],
    ];
    const { app: a, google } = setup({ tabs: { job: jobTab }, jobs: { now: () => now, ttlMs: 60_000, maxAgeMs: 120_000, waitMs: 50 } });
    google.state.files.push({ id: JD_ID, name: 'JD.docx', mimeType: DOCX, parents: ['thu-muc-02-job'], content: Buffer.from('goc'), trashed: false });
    google.state.converted.set(JD_ID, '<p>JD</p>');
    const copies = () => google.state.requests.filter((r) => r.method === 'POST' && r.url.includes('/copy')).length;
    await detail(a, '26001').expect(200);
    expect(copies()).toBe(1);
    now = at(200);
    expect((await detail(a, '26001').expect(200)).body.data.job.descriptionHtml).toBe('<p>JD</p>');
    expect(copies()).toBe(1);
    now = at(301);
    await detail(a, '26001').expect(200);
    expect(copies()).toBe(2);
  });

  it('D5: lượt đọc đầu tiên xong sau khi lệnh làm mới (lỗi) chen vào vẫn được giữ, lượt hỏi sau không phải đọc lại', async () => {
    const { app: a, google } = setup({
      tabs: { job: [JOB_HEADER, jobRow('26001')] },
      jobs: { refresh: { secret: 'khoa-lam-moi-du-dai' } },
    });
    let release!: () => void;
    google.state.hold.push({ match: /values/, until: new Promise<void>((r) => (release = r)) });
    const first = list(a).then((r) => r);
    await sleep(150); // lượt đọc đầu đã chụp Sheet và đang bị giữ, chưa có bản nào
    google.state.hold.length = 0;
    google.state.failNext.push({ match: /GET \/v4\/spreadsheets\/.*values/, status: 500 });
    await request(a).post('/api/jobs/refresh').set('x-refresh-secret', 'khoa-lam-moi-du-dai').expect(502);
    release();
    const res = await first;
    expect(res.status).toBe(200);
    expect(await ids(a)).toEqual(['26001']);
    expect(jobReads(google)).toBe(2);
  });
});

describe('giữ nguyên dạng trả về', () => {
  it('GET /api/jobs vẫn gửi cache-control: public, max-age=60', async () => {
    const { app: a } = setup({ tabs: { job: [JOB_HEADER, jobRow('26001')] }, jobs: {} });
    expect((await list(a).expect(200)).headers['cache-control']).toBe('public, max-age=60');
  });
});
