import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { LogFields, Logger } from '../src/logger.js';
import { JOBS_NOW, PDF, setup, VALID_FIELDS } from './helpers.js';

/** Spec kb/specs/2026-12-22-an-tin-dong-tuc-thi.md, tiêu chí 1 đến 5: POST /api/jobs/refresh. "Hôm nay" là 2026-12-21 10:00 giờ VN (JOBS_NOW). */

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

function capture(): { logger: Logger; lines: { level: string; event: string; fields: LogFields | undefined }[] } {
  const lines: { level: string; event: string; fields: LogFields | undefined }[] = [];
  const mk = (level: string) => (event: string, fields?: LogFields) => void lines.push({ level, event, fields });
  return { logger: { info: mk('info'), warn: mk('warn'), error: mk('error') }, lines };
}

function postApplication(a: App, jobId: string) {
  let req = request(a).post('/api/applications');
  for (const [k, v] of Object.entries({ ...VALID_FIELDS, job_id: jobId, job_title: 'Tên form gửi' })) req = req.field(k, v);
  return req.attach('file', PDF, 'cv.pdf');
}

describe('POST /api/jobs/refresh', () => {
  const SECRET = 'S3cret-khoa-lam-moi';
  const refresh = (a: App, secret?: string) => {
    const r = request(a).post('/api/jobs/refresh');
    return secret === undefined ? r : r.set('x-refresh-secret', secret);
  };
  const openTab = () => ({ job: [JOB_HEADER, jobRow('26001'), jobRow('26002')], nhat_ky: [['thoi_diem']] });

  it('AC1: khoá đúng → 200 {ok:true}; tin vừa đóng biến khỏi danh sách, chi tiết và nộp hồ sơ ngay sau đó', async () => {
    const { app: a, google } = setup({ tabs: openTab(), jobs: { refresh: { secret: SECRET }, rejectUnknownJob: true } });
    expect(await ids(a)).toEqual(['26001', '26002']);
    await detail(a, '26001').expect(200);
    google.state.tabs.get('job')![1]![2] = 'Đóng';

    const res = await refresh(a, SECRET).expect(200);
    expect(res.body).toEqual({ ok: true });
    expect(await ids(a)).toEqual(['26002']);
    await detail(a, '26001').expect(404);
    await postApplication(a, '26001').expect(400);
    await postApplication(a, '26002').expect(201);
  });

  it('AC1: lần làm mới đầu tiên khi chưa có bản nào cũng đọc Google và trả 200', async () => {
    const { app: a, google } = setup({ tabs: openTab(), jobs: { refresh: { secret: SECRET } } });
    await refresh(a, SECRET).expect(200);
    expect(jobReads(google)).toBe(1);
    expect(await ids(a)).toEqual(['26001', '26002']);
    expect(jobReads(google)).toBe(1);
  });

  const BAD = [
    ['thiếu header', undefined],
    ['header rỗng', ''],
    ['sai một ký tự', 'S3cret-khoa-lam-moj'],
    ['ngắn hơn', 'S3cret'],
    ['dài hơn một ký tự', `${SECRET}x`],
    ['rất dài', 'A'.repeat(5000)],
    ['ký tự lạ', 'Khoá-ã-à-ÿ-%00-<script>'],
  ] as const;

  it.each(BAD)('AC2: khoá %s → 401 không đọc Google, khoá không nằm trong câu trả lời hay log', async (_name, sent) => {
    const { logger, lines } = capture();
    const { app: a, google } = setup({ tabs: openTab(), logger, jobs: { refresh: { secret: SECRET } } });
    const res = await (sent === undefined ? refresh(a) : refresh(a, sent)).expect(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
    expect(google.state.requests).toHaveLength(0);
    expect(JSON.stringify([res.body, lines])).not.toContain(SECRET);
    if (sent) expect(JSON.stringify(lines)).not.toContain(sent.slice(0, 50));
  });

  it('AC2: JOBS_REFRESH_SECRET trống → 404 như đường không có, kể cả khi gửi khoá, và không đọc Google', async () => {
    const { app: a, google } = setup({ tabs: openTab(), jobs: { refresh: { secret: '' } } });
    for (const key of [undefined, '', SECRET]) {
      const res = await (key === undefined ? refresh(a) : refresh(a, key)).expect(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
    expect(google.state.requests).toHaveLength(0);
  });

  it('AC2: không cấu hình lệnh làm mới (mặc định) → 404', async () => {
    const { app: a, google } = setup({ tabs: openTab(), jobs: {} });
    await refresh(a, SECRET).expect(404);
    expect(google.state.requests).toHaveLength(0);
  });

  it('AC3: 20 lệnh cùng lúc → hai lần đọc Google (lượt đang chạy + một lượt nối đuôi dùng chung chờ hết khoảng nghỉ), cả 20 đều 200', async () => {
    const { app: a, google } = setup({ tabs: openTab(), jobs: { refresh: { secret: SECRET, minIntervalMs: 200 } } });
    let release!: () => void;
    google.state.hold.push({ match: /values/, until: new Promise<void>((r) => (release = r)) });
    const calls = Array.from({ length: 20 }, () => refresh(a, SECRET).then((r) => r));
    await sleep(150); // đủ để cả 20 lệnh tới BE trong lúc lượt đọc đang chờ
    release();
    const results = await Promise.all(calls);
    expect(results.map((r) => r.status)).toEqual(Array(20).fill(200));
    expect(jobReads(google)).toBe(2);
  });

  it('AC3: lệnh sát nhau trong khoảng nghỉ → 429 kèm retry-after, không đọc Google; hết khoảng nghỉ đọc lại', async () => {
    let now = JOBS_NOW;
    const { app: a, google } = setup({ tabs: openTab(), jobs: { now: () => now, refresh: { secret: SECRET, minIntervalMs: 10_000 } } });
    await refresh(a, SECRET).expect(200);
    now = at(3);
    const res = await refresh(a, SECRET).expect(429);
    expect(res.headers['retry-after']).toBe('7');
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(jobReads(google)).toBe(1);
    now = at(10);
    await refresh(a, SECRET).expect(200);
    expect(jobReads(google)).toBe(2);
  });

  it('AC4: cấu hình FE → gọi đúng một lần sau khi làm mới, khoá trong header chứ không trong URL', async () => {
    const calls: { url: string; method: string | undefined; headers: Headers }[] = [];
    const fakeFetch: typeof fetch = async (url, init) => {
      calls.push({ url: String(url), method: init?.method, headers: new Headers(init?.headers) });
      return new Response('{}', { status: 200 });
    };
    const { app: a } = setup({
      tabs: openTab(),
      jobs: { refresh: { secret: SECRET, feUrl: 'https://fe.example/api/revalidate', feSecret: 'fe-khoa-rieng', fetch: fakeFetch } },
    });
    await refresh(a, SECRET).expect(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://fe.example/api/revalidate');
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.headers.get('x-revalidate-secret')).toBe('fe-khoa-rieng');
  });

  it('AC4: hai biến FE trống (mặc định) → không gọi FE', async () => {
    let called = 0;
    const fakeFetch: typeof fetch = async () => (called++, new Response('{}'));
    const { app: a } = setup({ tabs: openTab(), jobs: { refresh: { secret: SECRET, fetch: fakeFetch } } });
    await refresh(a, SECRET).expect(200);
    // Chỉ có URL mà thiếu khoá (hay ngược lại) cũng là chưa cấu hình xong: bỏ qua.
    const { app: b } = setup({ tabs: openTab(), jobs: { refresh: { secret: SECRET, feUrl: 'https://fe.example/x', fetch: fakeFetch } } });
    await refresh(b, SECRET).expect(200);
    expect(called).toBe(0);
  });

  it('AC4: 20 lệnh cùng lúc gọi FE hai lần (mỗi lần đọc thật một lần), không phải 20', async () => {
    let called = 0;
    const fakeFetch: typeof fetch = async () => (called++, new Response('{}'));
    const { app: a, google } = setup({
      tabs: openTab(),
      jobs: { refresh: { secret: SECRET, minIntervalMs: 200, feUrl: 'https://fe.example/x', feSecret: 'fe', fetch: fakeFetch } },
    });
    let release!: () => void;
    google.state.hold.push({ match: /values/, until: new Promise<void>((r) => (release = r)) });
    const calls = Array.from({ length: 20 }, () => refresh(a, SECRET).then((r) => r));
    await sleep(150);
    release();
    expect((await Promise.all(calls)).map((r) => r.status)).toEqual(Array(20).fill(200));
    expect(called).toBe(2);
  });

  const FE_FAILURES: [string, typeof fetch, number?][] = [
    ['trả 500', async () => new Response('lỗi', { status: 500 })],
    ['trả 302', async () => new Response(null, { status: 302 })],
    ['địa chỉ sai (mất kết nối)', async () => Promise.reject(new TypeError('fetch failed'))],
    [
      'treo quá hạn chờ',
      (_url, init) => new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))),
      60,
    ],
  ];
  it.each(FE_FAILURES)('AC4: FE %s → lệnh BE vẫn 200 đúng hạn, log cảnh báo, khoá không lọt log', async (_name, fakeFetch, feTimeoutMs) => {
    const { logger, lines } = capture();
    const { app: a } = setup({
      tabs: openTab(),
      logger,
      jobs: { refresh: { secret: SECRET, feUrl: 'https://fe.example/x', feSecret: 'fe-khoa-rieng', fetch: fakeFetch, feTimeoutMs } },
    });
    const started = Date.now();
    const res = await refresh(a, SECRET).expect(200);
    expect(Date.now() - started).toBeLessThan(2500);
    expect(res.body).toEqual({ ok: true });
    expect(lines.filter((l) => l.level === 'warn' && l.event === 'jobs_fe_revalidate_failed')).toHaveLength(1);
    expect(JSON.stringify(lines)).not.toContain('fe-khoa-rieng');
    expect(JSON.stringify(lines)).not.toContain(SECRET);
  });

  it('AC5: Google lỗi lúc làm mới → 502 UPSTREAM_FAILED, không gọi FE, các lượt hỏi khác vẫn nhận bản cũ', async () => {
    let called = 0;
    const fakeFetch: typeof fetch = async () => (called++, new Response('{}'));
    const { app: a, google } = setup({
      tabs: openTab(),
      jobs: { refresh: { secret: SECRET, feUrl: 'https://fe.example/x', feSecret: 'fe', fetch: fakeFetch } },
    });
    expect(await ids(a)).toEqual(['26001', '26002']);
    google.state.tabs.get('job')![1]![2] = 'Đóng';
    google.state.failNext.push({ match: /GET \/v4\/spreadsheets\/.*values/, status: 500 });
    const res = await refresh(a, SECRET).expect(502);
    expect(res.body.error.code).toBe('UPSTREAM_FAILED');
    expect(called).toBe(0);
    expect(await ids(a)).toEqual(['26001', '26002']);
  });

  it('risk 7: lượt đọc nền bắt đầu trước lệnh làm mới nhưng xong sau nó không ghi đè bản mới', async () => {
    let now = JOBS_NOW;
    const { app: a, google } = setup({
      tabs: openTab(),
      jobs: { now: () => now, ttlMs: 60_000, maxAgeMs: 120_000, refresh: { secret: SECRET } },
    });
    expect(await ids(a)).toEqual(['26001', '26002']);
    let release!: () => void;
    const hold = { match: /values/, until: new Promise<void>((r) => (release = r)) };
    google.state.hold.push(hold);
    now = at(61);
    expect(await ids(a)).toEqual(['26001', '26002']); // trả bản cũ, lượt đọc nền chụp Sheet cũ rồi bị giữ lại
    google.state.tabs.get('job')![1]![2] = 'Đóng';
    google.state.hold.length = 0; // lệnh làm mới không bị giữ
    now = at(62);
    await refresh(a, SECRET).expect(200);
    expect(await ids(a)).toEqual(['26002']);
    release();
    await sleep(30);
    expect(await ids(a)).toEqual(['26002']);
  });

  const live = () => {
    const t0 = Date.now();
    return () => new Date(JOBS_NOW.getTime() + Date.now() - t0);
  };
  const three = () => ({ job: [JOB_HEADER, jobRow('26001'), jobRow('26002'), jobRow('26003')], nhat_ky: [['thoi_diem']] });

  it('D2: lệnh tới khi lượt đọc trước đang chạy (đã chụp Sheet cũ) chờ một lượt đọc nối đuôi → tin đóng giữa chừng cũng biến', async () => {
    const { app: a, google } = setup({ tabs: three(), jobs: { refresh: { secret: SECRET, minIntervalMs: 200 } } });
    let release!: () => void;
    google.state.hold.push({ match: /values/, until: new Promise<void>((r) => (release = r)) });
    google.state.tabs.get('job')![1]![2] = 'Đóng'; // tin A (26001) đóng trước lệnh #1
    const first = refresh(a, SECRET).then((r) => r);
    await sleep(150); // lệnh #1 đã chụp Sheet và đang bị giữ
    google.state.tabs.get('job')![2]![2] = 'Đóng'; // tin B (26002) đóng sau khi lượt đọc #1 đã chụp
    google.state.hold.length = 0;
    const second = refresh(a, SECRET).then((r) => r);
    await sleep(50);
    release();
    expect((await Promise.all([first, second])).map((r) => r.status)).toEqual([200, 200]);
    expect(jobReads(google)).toBe(2);
    expect(await ids(a)).toEqual(['26003']);
  });

  it('D2: lệnh bị 429 trong khoảng nghỉ tự đọc lại đúng một lần khi hết khoảng nghỉ (nhiều 429 chỉ một lượt), gọi FE, không cần ai gọi lại', async () => {
    let feCalls = 0;
    const fakeFetch: typeof fetch = async () => (feCalls++, new Response('{}'));
    const { app: a, google } = setup({
      tabs: three(),
      jobs: { now: live(), refresh: { secret: SECRET, minIntervalMs: 300, feUrl: 'https://fe.example/x', feSecret: 'fe', fetch: fakeFetch } },
    });
    await refresh(a, SECRET).expect(200);
    google.state.tabs.get('job')![2]![2] = 'Đóng';
    for (let i = 0; i < 4; i++) await refresh(a, SECRET).expect(429);
    expect(jobReads(google)).toBe(1);
    expect(await ids(a)).toEqual(['26001', '26002', '26003']); // chưa hết khoảng nghỉ: chưa đọc lại
    await sleep(600);
    expect(jobReads(google)).toBe(2);
    expect(feCalls).toBe(2);
    expect(await ids(a)).toEqual(['26001', '26003']);
  });

  it('D2: lượt đọc đặt lịch sau 429 mà Google lỗi → không ném lỗi ra ngoài, vẫn giữ bản cũ và lệnh sau hết khoảng nghỉ chạy bình thường', async () => {
    const { app: a, google } = setup({ tabs: three(), jobs: { now: live(), refresh: { secret: SECRET, minIntervalMs: 300 } } });
    await refresh(a, SECRET).expect(200);
    await refresh(a, SECRET).expect(429);
    google.state.failNext.push({ match: /GET \/v4\/spreadsheets\/.*values/, status: 500 });
    await sleep(600);
    expect(jobReads(google)).toBe(2);
    expect(await ids(a)).toEqual(['26001', '26002', '26003']);
    await sleep(350); // lượt hẹn vừa đọc (lỗi) cũng tính khoảng nghỉ
    await refresh(a, SECRET).expect(200);
    expect(jobReads(google)).toBe(3);
  });

  it.each(['/api/jobs/refresh/', '/API/jobs/refresh', '/api/JOBS/Refresh/'])('D3: %s cũng không bao giờ có access-control-allow-origin (OPTIONS và POST)', async (path) => {
    const { app: a } = setup({ tabs: openTab(), corsOrigins: ['https://careers.example.com'], jobs: { refresh: { secret: SECRET } } });
    const pre = await request(a)
      .options(path)
      .set('Origin', 'https://careers.example.com')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'x-refresh-secret');
    expect(pre.headers['access-control-allow-origin']).toBeUndefined();
    const res = await request(a).post(path).set('x-refresh-secret', SECRET).set('Origin', 'https://careers.example.com').expect(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('risk 10: câu trả lời và log của lệnh làm mới không chứa nội dung tin hay dữ liệu ứng viên', async () => {
    const { logger, lines } = capture();
    const { app: a } = setup({ tabs: openTab(), logger, jobs: { refresh: { secret: SECRET } } });
    const res = await refresh(a, SECRET).expect(200);
    expect(res.text).toBe('{"ok":true}');
    const logged = JSON.stringify(lines);
    expect(logged).not.toContain('Tin 26001');
    expect(logged).not.toContain(SECRET);
  });

  it('CORS: lệnh làm mới không mở cho trình duyệt — cả OPTIONS lẫn POST đều không có access-control-allow-origin', async () => {
    const { app: a } = setup({ tabs: openTab(), corsOrigins: ['https://careers.example.com'], jobs: { refresh: { secret: SECRET } } });
    const pre = await request(a)
      .options('/api/jobs/refresh')
      .set('Origin', 'https://careers.example.com')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'x-refresh-secret');
    expect(pre.headers['access-control-allow-origin']).toBeUndefined();
    const res = await refresh(a, SECRET).set('Origin', 'https://careers.example.com').expect(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    // Các đường công khai khác vẫn mở cho trang tuyển dụng.
    const pub = await list(a).set('Origin', 'https://careers.example.com').expect(200);
    expect(pub.headers['access-control-allow-origin']).toBe('https://careers.example.com');
  });

  it('GET /api/jobs/refresh không phải lệnh làm mới: chỉ là tra tin mã "refresh" → 404', async () => {
    const { app: a } = setup({ tabs: openTab(), jobs: { refresh: { secret: SECRET } } });
    await request(a).get('/api/jobs/refresh').set('x-refresh-secret', SECRET).expect(404);
  });
});
