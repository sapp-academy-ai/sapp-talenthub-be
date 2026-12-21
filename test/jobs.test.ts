import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { Logger } from '../src/logger.js';
import { JOBS_NOW, setup, type JobsOptions } from './helpers.js';

/** Cột tab `job` của TalentHub (mô hình 1.1), gồm cả cột nội bộ để chứng minh chúng không lọt ra API. */
const JOB_HEADER = [
  'ma_job', 'ten_vi_tri', 'khoi', 'cap_bac', 'so_luong', 'hm_email', 'ta_phu_trach', 'ngay_mo', 'han_tuyen', 'sla_ngay',
  'trang_thai', 'che_do_hien_thi', 'link_jd', 'khung_luong', 'ma_order', 'bo_phan', 'loai_hinh', 'dia_diem', 'talent_pool',
  'han_dang_web', 'ly_do_dong', 'ngay_dong', 'ma_job_goc',
];

const DOC_ID = 'doc1234567890abcdefghijklmnop';
const DOC_LINK = `https://docs.google.com/document/d/${DOC_ID}/edit`;

type JobRow = Partial<Record<(typeof JOB_HEADER)[number], unknown>>;

/** Một dòng tin TalentHub đang hiện; ghi đè từng ô để thử từng điều kiện. Giá trị nội bộ có dấu hiệu "NOIBO" để dò rò rỉ. */
function jobRow(over: JobRow = {}): unknown[] {
  const base: JobRow = {
    ma_job: '26001',
    ten_vi_tri: 'Chuyên viên Marketing',
    khoi: 'Marketing HO',
    cap_bac: 'Specialist',
    so_luong: 7,
    hm_email: 'NOIBO-hm@example.com',
    ta_phu_trach: 'NOIBO-ta@example.com',
    ngay_mo: '2026-12-15',
    han_tuyen: 'NOIBO-han-tuyen',
    sla_ngay: 45,
    trang_thai: 'Mở',
    che_do_hien_thi: 'Công khai',
    link_jd: DOC_LINK,
    khung_luong: '15,000,000 — 20,000,000 VNĐ',
    ma_order: 'NOIBO-order',
    bo_phan: 'Content',
    loai_hinh: 'Toàn thời gian',
    dia_diem: 'Hà Nội (NEU); Hồ Chí Minh',
    talent_pool: 'NOIBO-pool',
    han_dang_web: '2026-12-31',
    ly_do_dong: 'NOIBO-ly-do',
    ngay_dong: '',
    ma_job_goc: 'NOIBO-goc',
    ...over,
  };
  return JOB_HEADER.map((c) => base[c] ?? '');
}

const BASE_HEADER = ['ma_tin', 'ten_vi_tri', 'phong_ban', 'dia_diem_json', 'loai_hinh', 'cap_bac', 'luong_text', 'luong_min', 'luong_max', 'tien_te', 'ngay_mo', 'han_nop', 'jd_html', 'lan_sync'];

function baseRow(over: Record<string, unknown> = {}): unknown[] {
  const base: Record<string, unknown> = {
    ma_tin: '6922',
    ten_vi_tri: 'Marketing Intern',
    phong_ban: 'Marketing HO',
    dia_diem_json: JSON.stringify([{ name: 'Hà Nội (NEU)', address: 'Số 54, Lê Thanh Nghị, Hà Nội' }]),
    loai_hinh: 'it',
    cap_bac: '',
    luong_text: '',
    luong_min: 3000000,
    luong_max: 5000000,
    tien_te: 'vnd',
    ngay_mo: '26/11/2026',
    han_nop: '26/12/2026',
    jd_html: '<p>Mô tả <b>Base</b></p>',
    lan_sync: '2026-12-21 09:00',
    ...over,
  };
  return BASE_HEADER.map((c) => base[c] ?? '');
}

const JD_HTML = `<html><head><style>.c1{color:red}</style><script>alert(1)</script></head><body>
<h2 class="c1">Mô tả công việc</h2><p style="color:red">Viết <b>nội dung</b> &amp; <i>kịch bản</i></p>
<ul><li>Ý một</li></ul>
<p><a href="https://www.google.com/url?q=https://sapp.edu.vn/gioi-thieu&amp;sa=D">Giới thiệu</a></p>
<p><a href="javascript:alert(1)">bấm</a><img src=x onerror="alert(1)"></p>
<iframe src="https://evil.example"></iframe><form action="https://evil.example"><input name="q"></form>
<p onclick="alert(1)">hết</p></body></html>`;

function app(tabs: Record<string, unknown[][]>, jobs: JobsOptions = {}, extra: { docs?: Record<string, string>; logger?: Logger; corsOrigins?: string[] } = {}) {
  return setup({ tabs, jobs, docs: extra.docs ?? { [DOC_ID]: JD_HTML }, logger: extra.logger, corsOrigins: extra.corsOrigins });
}

const list = (a: ReturnType<typeof setup>['app']) => request(a).get('/api/jobs');
const detail = (a: ReturnType<typeof setup>['app'], id: string) => request(a).get(`/api/jobs/${id}`);

describe('GET /api/jobs — danh sách', () => {
  it('trả tin đang hiện đúng hợp đồng, tin mở gần nhất lên đầu, kèm danh mục có số tin', async () => {
    const { app: a } = app({
      job: [
        JOB_HEADER,
        jobRow(),
        jobRow({ ma_job: '26002', ten_vi_tri: 'Giảng viên CFA', khoi: 'Giảng viên', ngay_mo: '2026-12-18', loai_hinh: 'Bán thời gian', dia_diem: 'Hà Nội (NEU)', bo_phan: '', cap_bac: '', khung_luong: '' }),
      ],
    });
    const res = await list(a).expect(200);
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    expect(res.body.ok).toBe(true);
    expect(res.body.data.generatedAt).toBe('2026-12-21T10:00:00+07:00');
    expect(res.body.data.jobs).toEqual([
      {
        id: '26002',
        source: 'talenthub',
        slug: 'giang-vien-cfa',
        title: 'Giảng viên CFA',
        department: 'Giảng viên',
        team: null,
        locations: [{ name: 'Hà Nội (NEU)', address: null }],
        jobType: { code: 'pt', label: 'Bán thời gian' },
        level: null,
        salary: { text: 'Thương lượng', min: null, max: null, currency: null },
        openDate: '2026-12-18',
        deadline: '2026-12-31',
      },
      {
        id: '26001',
        source: 'talenthub',
        slug: 'chuyen-vien-marketing',
        title: 'Chuyên viên Marketing',
        department: 'Marketing HO',
        team: 'Content',
        locations: [
          { name: 'Hà Nội (NEU)', address: null },
          { name: 'Hồ Chí Minh', address: null },
        ],
        jobType: { code: 'ft', label: 'Toàn thời gian' },
        level: 'Specialist',
        salary: { text: '15,000,000 — 20,000,000 VNĐ', min: null, max: null, currency: null },
        openDate: '2026-12-15',
        deadline: '2026-12-31',
      },
    ]);
    expect(res.body.data.facets).toEqual({
      departments: [
        { value: 'Giảng viên', label: 'Giảng viên', count: 1 },
        { value: 'Marketing HO', label: 'Marketing HO', count: 1 },
      ],
      locations: [
        { value: 'Hà Nội (NEU)', label: 'Hà Nội (NEU)', count: 2 },
        { value: 'Hồ Chí Minh', label: 'Hồ Chí Minh', count: 1 },
      ],
      jobTypes: [
        { value: 'pt', label: 'Bán thời gian', count: 1 },
        { value: 'ft', label: 'Toàn thời gian', count: 1 },
      ],
    });
  });

  it('không lộ trường nội bộ nào (TA, HM, số lượng, SLA, order, talent pool, lý do đóng, link JD) ở danh sách và chi tiết', async () => {
    const { app: a } = app({ job: [JOB_HEADER, jobRow(), jobRow({ ma_job: '26002' })] });
    const body = JSON.stringify((await list(a).expect(200)).body) + JSON.stringify((await detail(a, '26001').expect(200)).body);
    expect(body).not.toMatch(/NOIBO|so_luong|sla|hm_email|ta_phu_trach|docs\.google\.com|"7"|:7[,}]/);
  });

  it.each([
    ['trạng thái Nháp', { trang_thai: 'Nháp' }],
    ['trạng thái Tạm dừng', { trang_thai: 'Tạm dừng' }],
    ['trạng thái Đóng', { trang_thai: 'Đóng' }],
    ['chế độ Nội bộ', { che_do_hien_thi: 'Nội bộ' }],
    ['chế độ Riêng tư', { che_do_hien_thi: 'Riêng tư' }],
    ['hạn đăng web hôm qua', { han_dang_web: '2026-12-20' }],
    ['hạn đăng web trống', { han_dang_web: '' }],
    ['hạn đăng web sai dạng', { han_dang_web: 'sắp hết hạn' }],
    ['ngày mở trống', { ngay_mo: '' }],
    ['thiếu tên', { ten_vi_tri: '  ' }],
    ['mã có ký tự lạ', { ma_job: 'JOB 01/../x' }],
  ])('tin %s không hiện ở danh sách và chi tiết trả 404', async (_name, over) => {
    const { app: a } = app({ job: [JOB_HEADER, jobRow(over)] });
    expect((await list(a).expect(200)).body.data.jobs).toEqual([]);
    const id = String((over as JobRow).ma_job ?? '26001');
    if (/^[A-Za-z0-9_-]+$/.test(id)) {
      expect((await detail(a, id).expect(404)).body).toEqual({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy địa chỉ này.' } });
    }
  });

  it.each([
    ['hạn hôm nay', '2026-12-21', true],
    ['hạn ngày mai', '2026-12-22', true],
    ['hạn hôm qua', '2026-12-20', false],
  ])('%s', async (_n, han, shown) => {
    const { app: a } = app({ job: [JOB_HEADER, jobRow({ han_dang_web: han })] });
    expect((await list(a).expect(200)).body.data.jobs).toHaveLength(shown ? 1 : 0);
  });

  it('đọc ngày dạng số serial của Sheets và DD/MM/YYYY', async () => {
    // 46371 = 2026-12-15, 46386 = 2026-12-30 (ngày từ 30/12/1899)
    const { app: a } = app({ job: [JOB_HEADER, jobRow({ ngay_mo: 46371, han_dang_web: 46386 }), jobRow({ ma_job: '26002', ngay_mo: '15/12/2026', han_dang_web: '31/12/2026' })] });
    const jobs = (await list(a).expect(200)).body.data.jobs as { id: string; openDate: string; deadline: string }[];
    expect(jobs.map((j) => [j.id, j.openDate, j.deadline])).toEqual([
      ['26001', '2026-12-15', '2026-12-30'],
      ['26002', '2026-12-15', '2026-12-31'],
    ]);
  });

  it('biên ngày theo giờ VN: tin hạn hôm nay còn lúc 23:59:59, mất lúc 00:00 hôm sau dù bản đệm đọc từ hôm trước', async () => {
    let now = new Date('2026-12-21T16:59:59Z'); // 23:59:59 giờ VN ngày 21
    const { app: a, google } = app({ job: [JOB_HEADER, jobRow({ han_dang_web: '2026-12-21' })] }, { now: () => now, ttlMs: 3_600_000 });
    expect((await list(a).expect(200)).body.data.jobs).toHaveLength(1);
    now = new Date('2026-12-21T17:00:00Z'); // 00:00 giờ VN ngày 22, bản đệm còn hạn
    const reads = google.state.requests.length;
    expect((await list(a).expect(200)).body.data.jobs).toHaveLength(0);
    expect(google.state.requests.length).toBe(reads); // không đọc lại Google: lọc theo ngày lúc trả
    await detail(a, '26001').expect(404);
  });

  it('đọc theo tên cột: tab đổi thứ tự cột và có cột lạ vẫn đúng', async () => {
    const header = [...JOB_HEADER].reverse().concat(['cot_moi_cua_TA']);
    const row = [...jobRow()].reverse().concat(['gì đó']);
    const { app: a } = app({ job: [header, row] });
    const [job] = (await list(a).expect(200)).body.data.jobs;
    expect(job).toMatchObject({ id: '26001', title: 'Chuyên viên Marketing', department: 'Marketing HO', deadline: '2026-12-31' });
  });

  it('tab job thiếu cột bắt buộc và chưa có bản nào: 502, log nêu tên cột thiếu', async () => {
    const lines: string[] = [];
    const logger: Logger = { info: () => {}, warn: () => {}, error: (m, f) => lines.push(`${m} ${JSON.stringify(f)}`) };
    const { app: a } = app({ job: [JOB_HEADER.filter((c) => c !== 'han_dang_web'), ['26001']] }, {}, { logger });
    expect((await list(a).expect(502)).body.error.code).toBe('UPSTREAM_FAILED');
    expect(lines.join('\n')).toContain('han_dang_web');
  });

  it('tab job rỗng hay chỉ có tiêu đề: danh sách và danh mục rỗng', async () => {
    for (const tab of [[], [JOB_HEADER]]) {
      const { app: a } = app({ job: tab });
      expect((await list(a).expect(200)).body.data).toMatchObject({ jobs: [], facets: { departments: [], locations: [], jobTypes: [] } });
    }
  });
});

describe('GET /api/jobs/:id — chi tiết', () => {
  it('trả tin, JD Google Docs đã làm sạch, và tối đa 3 tin khác (cùng phòng ban trước)', async () => {
    const rows = [
      jobRow(),
      jobRow({ ma_job: '26002', ten_vi_tri: 'A khác phòng', khoi: 'CX HO', ngay_mo: '2026-12-20' }),
      jobRow({ ma_job: '26003', ten_vi_tri: 'B cùng phòng', ngay_mo: '2026-12-10' }),
      jobRow({ ma_job: '26004', ten_vi_tri: 'C khác phòng', khoi: 'CX HO', ngay_mo: '2026-12-19' }),
      jobRow({ ma_job: '26005', ten_vi_tri: 'D khác phòng', khoi: 'SX HO', ngay_mo: '2026-12-01' }),
    ];
    const { app: a } = app({ job: [JOB_HEADER, ...rows] });
    const res = await detail(a, '26001').expect(200);
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    const { job, related } = res.body.data as { job: Record<string, unknown>; related: { id: string }[] };
    expect(job).toMatchObject({ id: '26001', title: 'Chuyên viên Marketing', source: 'talenthub' });
    expect(related.map((r) => r.id)).toEqual(['26003', '26002', '26004']);

    const html = String(job.descriptionHtml);
    expect(html).toContain('<h2>Mô tả công việc</h2>');
    expect(html).toContain('<p>Viết <b>nội dung</b> &amp; <i>kịch bản</i></p>');
    expect(html).toContain('<li>Ý một</li>');
    expect(html).toContain('<a href="https://sapp.edu.vn/gioi-thieu" target="_blank" rel="noopener noreferrer nofollow">Giới thiệu</a>');
    expect(html).not.toMatch(/<script|alert\(1\)<|onerror|onclick|javascript:|<iframe|<form|<input|<img|<style|color:red|class=/i);
  });

  it.each([
    ['link_jd trống', { link_jd: '' }, {}],
    ['link_jd không phải link Google', { link_jd: 'https://example.com/jd.pdf' }, {}],
    ['file không phải Google Docs / đã xoá (export 403)', {}, { docs: {} }],
  ])('%s: vẫn trả 200 với JD rỗng', async (_n, over, extra) => {
    const { app: a } = app({ job: [JOB_HEADER, jobRow(over)] }, {}, extra);
    const res = await detail(a, '26001').expect(200);
    expect(res.body.data.job.descriptionHtml).toBe('');
  });

  it.each(['..%2F..%2Fetc', 'a'.repeat(41), '%E1%BB%87', 'abc%20def', 'x%3Cscript%3E'])('mã lạ "%s": 404, không đọc Google', async (id) => {
    const { app: a, google } = app({ job: [JOB_HEADER, jobRow()] });
    const res = await detail(a, id).expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(google.state.requests).toHaveLength(0);
  });

  it('mã không có và tin bị ẩn trả 404 giống hệt nhau', async () => {
    const { app: a } = app({ job: [JOB_HEADER, jobRow({ ma_job: '26009', trang_thai: 'Đóng' })] });
    const hidden = await detail(a, '26009').expect(404);
    const missing = await detail(a, '99999').expect(404);
    expect(hidden.body).toEqual(missing.body);
  });
});

describe('bộ nhớ đệm', () => {
  const tabReads = (g: ReturnType<typeof setup>['google']) => g.state.requests.filter((r) => /\/values\/'job'\?/.test(decodeURIComponent(r.url))).length;

  it('nhiều lượt hỏi cùng lúc khi chưa có bản: một lần đọc tab; hết hạn đệm thì đọc lại', async () => {
    let now = JOBS_NOW;
    const { app: a, google } = app({ job: [JOB_HEADER, jobRow()] }, { now: () => now, ttlMs: 60_000 });
    await Promise.all([list(a), list(a), detail(a, '26001'), list(a)]);
    expect(tabReads(google)).toBe(1);
    now = new Date(JOBS_NOW.getTime() + 30_000);
    await list(a).expect(200);
    expect(tabReads(google)).toBe(1);
    google.state.tabs.get('job')!.push(jobRow({ ma_job: '26002' }));
    now = new Date(JOBS_NOW.getTime() + 61_000);
    // Quá hạn đệm: trả ngay bản cũ, làm mới ở nền; lượt sau thấy tin mới.
    expect((await list(a).expect(200)).body.data.jobs).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 20));
    expect((await list(a).expect(200)).body.data.jobs).toHaveLength(2);
    expect(tabReads(google)).toBe(2);
  });

  it('JD được đệm: hai lượt chi tiết chỉ xuất Docs một lần', async () => {
    const { app: a, google } = app({ job: [JOB_HEADER, jobRow()] });
    await Promise.all([detail(a, '26001'), detail(a, '26001')]);
    await detail(a, '26001');
    expect(google.state.requests.filter((r) => r.url.includes('/export')).length).toBe(1);
  });

  it('Google lỗi khi làm mới: trả bản gần nhất; chưa có bản nào thì 502', async () => {
    let now = JOBS_NOW;
    const { app: a, google } = app({ job: [JOB_HEADER, jobRow()] }, { now: () => now, ttlMs: 60_000 });
    google.state.failNext.push({ match: /GET \/v4\/spreadsheets\/.*values/, status: 500 });
    await list(a).expect(502);
    expect((await list(a).expect(200)).body.data.jobs).toHaveLength(1);
    now = new Date(JOBS_NOW.getTime() + 61_000);
    google.state.failNext.push({ match: /GET \/v4\/spreadsheets\/.*values/, status: 503 });
    expect((await list(a).expect(200)).body.data.jobs).toHaveLength(1);
  });
});

describe('nguồn tin Base (tab do script HR ghi)', () => {
  it('gộp tin Base với tin TalentHub: địa điểm kèm địa chỉ, lương ghép từ min/max, JD làm sạch', async () => {
    const { app: a } = app({
      job: [JOB_HEADER, jobRow()],
      tin_base: [BASE_HEADER, baseRow({ jd_html: '<p onclick="x()">Mô tả <b>Base</b><script>alert(1)</script></p>' })],
    });
    const jobs = (await list(a).expect(200)).body.data.jobs as Record<string, unknown>[];
    expect(jobs.map((j) => [j.id, j.source])).toEqual([
      ['26001', 'talenthub'],
      ['6922', 'base'],
    ]);
    expect(jobs[1]).toMatchObject({
      slug: 'marketing-intern',
      department: 'Marketing HO',
      locations: [{ name: 'Hà Nội (NEU)', address: 'Số 54, Lê Thanh Nghị, Hà Nội' }],
      jobType: { code: 'intern', label: 'Thực tập' },
      salary: { text: '3,000,000 — 5,000,000 VNĐ', min: 3000000, max: 5000000, currency: 'VND' },
      openDate: '2026-11-26',
      deadline: '2026-12-26',
    });
    const d = await detail(a, '6922').expect(200);
    expect(d.body.data.job.descriptionHtml).toBe('<p>Mô tả <b>Base</b></p>');
  });

  it('luong_text có thì dùng nguyên; không có lương thì "Thương lượng"', async () => {
    const { app: a } = app({
      job: [JOB_HEADER],
      tin_base: [BASE_HEADER, baseRow({ luong_text: 'Lên tới 30 triệu' }), baseRow({ ma_tin: '6923', luong_min: '', luong_max: '' })],
    });
    const jobs = (await list(a).expect(200)).body.data.jobs as { id: string; salary: { text: string } }[];
    expect(Object.fromEntries(jobs.map((j) => [j.id, j.salary.text]))).toEqual({ '6922': 'Lên tới 30 triệu', '6923': 'Thương lượng' });
  });

  it('tin Base chưa tới ngày mở hoặc quá hạn nộp thì không hiện', async () => {
    const { app: a } = app({
      job: [JOB_HEADER],
      tin_base: [BASE_HEADER, baseRow({ ma_tin: '1', ngay_mo: '2026-12-22' }), baseRow({ ma_tin: '2', han_nop: '2026-12-20' }), baseRow({ ma_tin: '3' })],
    });
    expect(((await list(a).expect(200)).body.data.jobs as { id: string }[]).map((j) => j.id)).toEqual(['3']);
  });

  it('chưa có tab sync, hay tab chỉ có tiêu đề: chỉ có tin TalentHub, không lỗi', async () => {
    for (const tabs of <Record<string, unknown[][]>[]>[{ job: [JOB_HEADER, jobRow()] }, { job: [JOB_HEADER, jobRow()], tin_base: [BASE_HEADER] }]) {
      const { app: a } = app(tabs);
      expect(((await list(a).expect(200)).body.data.jobs as { id: string }[]).map((j) => j.id)).toEqual(['26001']);
    }
  });

  it('tab sync thiếu cột bắt buộc: bỏ nguồn Base lần đó, log tên cột, tin TalentHub vẫn hiện', async () => {
    const warns: string[] = [];
    const logger: Logger = { info: () => {}, error: () => {}, warn: (m, f) => warns.push(`${m} ${JSON.stringify(f)}`) };
    const { app: a } = app({ job: [JOB_HEADER, jobRow()], tin_base: [BASE_HEADER.filter((c) => c !== 'han_nop'), ['6922']] }, {}, { logger });
    expect(((await list(a).expect(200)).body.data.jobs as { id: string }[]).map((j) => j.id)).toEqual(['26001']);
    expect(warns.join('\n')).toContain('han_nop');
  });

  it('dia_diem_json hỏng: tin vẫn hiện, không có địa điểm', async () => {
    const { app: a } = app({ job: [JOB_HEADER], tin_base: [BASE_HEADER, baseRow({ dia_diem_json: '[{"name":' })] });
    expect((await list(a).expect(200)).body.data.jobs[0].locations).toEqual([]);
  });

  it('cùng mã ở cả hai nguồn: dùng tin TalentHub', async () => {
    const { app: a } = app({ job: [JOB_HEADER, jobRow({ ma_job: '6922', ten_vi_tri: 'Tin TalentHub' })], tin_base: [BASE_HEADER, baseRow()] });
    expect((await list(a).expect(200)).body.data.jobs).toMatchObject([{ id: '6922', source: 'talenthub', title: 'Tin TalentHub' }]);
  });

  it('tắt từng nguồn bằng cấu hình thì tin nguồn đó biến mất', async () => {
    const tabs = { job: [JOB_HEADER, jobRow()], tin_base: [BASE_HEADER, baseRow()] };
    const ids = async (opts: JobsOptions) => ((await list(app(tabs, opts).app).expect(200)).body.data.jobs as { id: string }[]).map((j) => j.id);
    expect(await ids({ baseSheet: null })).toEqual(['26001']);
    expect(await ids({ talentHubSheet: null })).toEqual(['6922']);
  });
});

describe('CORS cho API đọc', () => {
  it('origin được phép nhận header CORS; origin khác thì không', async () => {
    const { app: a } = app({ job: [JOB_HEADER] }, {}, { corsOrigins: ['https://careers.example.com'] });
    const ok = await list(a).set('origin', 'https://careers.example.com').expect(200);
    expect(ok.headers['access-control-allow-origin']).toBe('https://careers.example.com');
    const other = await list(a).set('origin', 'https://evil.example').expect(200);
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('sửa sau review', () => {
  it.each(['%E0%A4%A', '%', '%zz'])('Q1: đường dẫn mã hoá sai "%s": 404 NOT_FOUND, log mức warn, không phải 500', async (id) => {
    const errors: string[] = [];
    const warns: string[] = [];
    const logger: Logger = { info: () => {}, warn: (m) => warns.push(m), error: (m) => errors.push(m) };
    const { app: a, google } = app({ job: [JOB_HEADER, jobRow()] }, {}, { logger });
    const res = await request(a).get(`/api/jobs/${id}`).expect(404);
    expect(res.body).toEqual({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy địa chỉ này.' } });
    expect(errors).toEqual([]);
    expect(warns).toEqual(['request_failed']);
    expect(google.state.requests).toHaveLength(0);
  });

  it('Q2: JD xuất lỗi (file bị xoá) được nhớ một chu kỳ: nhiều lượt xem chỉ gọi Drive một lần', async () => {
    const { app: a, google } = app({ job: [JOB_HEADER, jobRow()] }, {}, { docs: {} });
    for (let i = 0; i < 3; i++) expect((await detail(a, '26001').expect(200)).body.data.job.descriptionHtml).toBe('');
    // Mỗi lượt đọc JD hỏi Drive loại file trước rồi mới xuất; file đã xoá thì dừng ở câu hỏi đầu. Một chu kỳ: một lượt gọi.
    expect(google.state.requests.filter((r) => /\/drive\/v3\/files\//.test(r.url)).length).toBe(1);
  });

  it('Q3: bản đệm quá hạn mà Google treo: vẫn trả ngay bản cũ, không chờ', async () => {
    let now = JOBS_NOW;
    const { app: a, google } = app({ job: [JOB_HEADER, jobRow()] }, { now: () => now, ttlMs: 60_000 });
    await list(a).expect(200);
    google.state.hang.push(/values/);
    now = new Date(JOBS_NOW.getTime() + 61_000);
    const started = Date.now();
    expect((await list(a).expect(200)).body.data.jobs).toHaveLength(1);
    await detail(a, '26001').expect(200);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('Q6: hai dòng cùng mã trong một tab: chỉ hiện một tin (dòng đầu)', async () => {
    const { app: a } = app({
      job: [JOB_HEADER, jobRow({ ten_vi_tri: 'Dòng đầu' }), jobRow({ ten_vi_tri: 'Dòng sau' })],
      tin_base: [BASE_HEADER, baseRow(), baseRow({ ten_vi_tri: 'Base trùng' })],
    });
    const jobs = (await list(a).expect(200)).body.data.jobs as { id: string; title: string }[];
    expect(jobs.map((j) => [j.id, j.title])).toEqual([
      ['26001', 'Dòng đầu'],
      ['6922', 'Marketing Intern'],
    ]);
  });

  it.each([
    ['thiếu mã', { ma_tin: '' }],
    ['mã có ký tự lạ', { ma_tin: '69 22' }],
    ['thiếu tên', { ten_vi_tri: '' }],
    ['hạn nộp sai dạng', { han_nop: 'cuối tháng' }],
    ['ngày mở trống', { ngay_mo: '' }],
  ])('tin Base %s thì không hiện', async (_n, over) => {
    const { app: a } = app({ job: [JOB_HEADER], tin_base: [BASE_HEADER, baseRow(over)] });
    expect((await list(a).expect(200)).body.data.jobs).toEqual([]);
  });

  it('tab sync: ngày dạng số serial đọc qua API', async () => {
    // 46351 = 2026-11-25, 46386 = 2026-12-30
    const { app: a } = app({ job: [JOB_HEADER], tin_base: [BASE_HEADER, baseRow({ ngay_mo: 46351, han_nop: 46386 })] });
    expect((await list(a).expect(200)).body.data.jobs[0]).toMatchObject({ openDate: '2026-11-25', deadline: '2026-12-30' });
  });

  it('nhiều lượt hỏi cùng lúc: tab sync cũng chỉ đọc một lần', async () => {
    const { app: a, google } = app({ job: [JOB_HEADER, jobRow()], tin_base: [BASE_HEADER, baseRow()] });
    await Promise.all([list(a), list(a), detail(a, '6922')]);
    expect(google.state.requests.filter((r) => /\/values\/'tin_base'\?/.test(decodeURIComponent(r.url))).length).toBe(1);
  });

  it('cùng mã ở hai nguồn: chi tiết cũng là tin TalentHub', async () => {
    const { app: a } = app({ job: [JOB_HEADER, jobRow({ ma_job: '6922', ten_vi_tri: 'Tin TalentHub' })], tin_base: [BASE_HEADER, baseRow()] });
    expect((await detail(a, '6922').expect(200)).body.data.job).toMatchObject({ source: 'talenthub', title: 'Tin TalentHub' });
  });
});

describe('sửa sau review vòng 2', () => {
  it('N1: JD tốt đã có, lần xuất lại gặp lỗi Drive thoáng qua: vẫn giữ JD tốt', async () => {
    let now = JOBS_NOW;
    const { app: a, google } = app({ job: [JOB_HEADER, jobRow()] }, { now: () => now, ttlMs: 60_000 });
    const first = (await detail(a, '26001').expect(200)).body.data.job.descriptionHtml as string;
    expect(first).toContain('<h2>Mô tả công việc</h2>');
    now = new Date(JOBS_NOW.getTime() + 61_000);
    google.state.failNext.push({ match: /GET \/drive\/v3\/files\/.*\/export/, status: 503 });
    expect((await detail(a, '26001').expect(200)).body.data.job.descriptionHtml).toBe(first);
  });

  it('làm mới lỗi khi đã có bản: lùi một chu kỳ, các lượt xem trong chu kỳ đó không gọi Google', async () => {
    let now = JOBS_NOW;
    const { app: a, google } = app({ job: [JOB_HEADER, jobRow()] }, { now: () => now, ttlMs: 60_000 });
    await list(a).expect(200);
    google.state.failNext.push({ match: /GET \/v4\/spreadsheets\/.*values/, status: 500 });
    now = new Date(JOBS_NOW.getTime() + 61_000);
    await list(a).expect(200);
    await new Promise((r) => setTimeout(r, 20));
    const reads = google.state.requests.length;
    now = new Date(JOBS_NOW.getTime() + 90_000);
    for (let i = 0; i < 3; i++) expect((await list(a).expect(200)).body.data.jobs).toHaveLength(1);
    expect(google.state.requests.length).toBe(reads);
  });

  it('tiền tệ Base: baht thành mã ISO THB', async () => {
    const { app: a } = app({ job: [JOB_HEADER], tin_base: [BASE_HEADER, baseRow({ tien_te: 'baht' })] });
    expect((await list(a).expect(200)).body.data.jobs[0].salary).toMatchObject({ currency: 'THB', text: '3,000,000 — 5,000,000 THB' });
  });
});
