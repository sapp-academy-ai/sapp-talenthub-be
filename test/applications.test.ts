import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { INTAKE_COLUMNS } from '../src/applications/intake-sheet.js';
import type { Logger } from '../src/logger.js';
import { cvFiles, FOLDER_ID, folderPath, PDF, setup, VALID_FIELDS } from './helpers.js';

/** Tab job của CMS không có tin 5353 (tin của trang cũ): hồ sơ không vào CMS, chỉ vào sổ. */
const JOB_TAB_WITHOUT_5353 = [['ma_job', 'ten_vi_tri', 'trang_thai'], ['26001', 'Tin khác', 'Mở']];

function post(app: ReturnType<typeof setup>['app'], fields: Record<string, string> = VALID_FIELDS, file?: { content: Buffer; name: string } | null) {
  let req = request(app).post('/api/applications');
  for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
  if (file !== null) {
    const f = file ?? { content: PDF, name: 'CV Nguyễn Văn A.pdf' };
    req = req.attach('file', f.content, f.name);
  }
  return req;
}

describe('POST /api/applications', () => {
  it('lưu CV vào 03_CV_Apply/<năm>/Khac-<mã tin>/ và thêm một dòng vào tab mới, tự tạo tab + tiêu đề', async () => {
    const { app, google } = setup({ tabs: { job: JOB_TAB_WITHOUT_5353, nhat_ky: [['x']] } });
    const res = await post(app);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ ok: true, data: { applicationId: 'WEB261220100405ABCD' } });

    expect(cvFiles(google.state)).toHaveLength(1);
    const file = cvFiles(google.state)[0]!;
    expect(folderPath(google.state, file.id)).toEqual([FOLDER_ID, '2026', 'Khac-5353']);
    expect(file.name).toBe('WEB261220100405ABCD_BBCS_Website_20122026_Nguyen_Van_A.pdf');
    expect(file.mimeType).toBe('application/pdf');
    expect(file.content.equals(PDF)).toBe(true);

    const tab = google.state.tabs.get('ung_tuyen_website')!;
    expect(tab[0]).toEqual([...INTAKE_COLUMNS]);
    expect(tab).toHaveLength(2);
    const row = Object.fromEntries(INTAKE_COLUMNS.map((c, i) => [c, tab[1]![i] ?? '']));
    expect(row).toMatchObject({
      ma_don_web: 'WEB261220100405ABCD',
      thoi_diem_nop: '2026-12-20 10:04:05',
      ho_ten: 'Nguyễn Văn A',
      email: 'uv01@example.com',
      sdt: '0901234567',
      job_id_web: '5353',
      ten_vi_tri: 'B2B Business Consultant Specialist',
      link_cv: `https://drive.google.com/file/d/${file.id}/view`,
      ten_file_cv: 'CV Nguyễn Văn A.pdf',
      nguon: 'Website',
      utm_source: 'facebook',
      dong_y_du_lieu: 'true',
      trang_thai_xu_ly: 'chưa vào CMS: tin không có trên CMS',
      ma_don_ats: '',
    });
  });

  it('không lưu giới tính hay trường kỹ thuật của Base ở bất cứ đâu', async () => {
    const { app, google } = setup();
    await post(app).expect(201);
    const header = google.state.tabs.get('ung_tuyen_website')![0]!;
    expect(header.some((c) => /gioi_tinh|gender|tuoi|hon_nhan|que_quan|captcha|csrf/.test(String(c)))).toBe(false);
  });

  it('ghi nhat_ky không có tên, email, SĐT của ứng viên', async () => {
    const { app, google } = setup();
    await post(app).expect(201);
    const log = google.state.tabs.get('nhat_ky')!;
    expect(log).toHaveLength(2);
    expect(log[1]).toEqual(['2026-12-20 10:04:05', 'web:sapp-careers', 'NHAN_UNG_TUYEN', 'ung_tuyen_website', 'WEB261220100405ABCD', 'Job web 5353']);
    const text = log[1]!.join(' ');
    expect(text).not.toMatch(/Nguyễn|example\.com|0901/);
  });

  it('log ứng dụng không chứa dữ liệu cá nhân', async () => {
    const lines: string[] = [];
    const capture: Logger = {
      info: (e, f) => lines.push(JSON.stringify({ e, ...f })),
      warn: (e, f) => lines.push(JSON.stringify({ e, ...f })),
      error: (e, f) => lines.push(JSON.stringify({ e, ...f })),
    };
    const { app } = setup({ logger: capture });
    await post(app).expect(201);
    await post(app, { ...VALID_FIELDS, email: 'sai-email' }).expect(400);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toMatch(/Nguyễn|example\.com|0901|sai-email|CV Nguy/);
  });

  it('tab đã có (TA thêm cột, đổi thứ tự) thì ghi theo tên cột, không ghi đè tiêu đề', async () => {
    const header = ['ghi_chu_ta', ...[...INTAKE_COLUMNS].reverse()];
    const { app, google } = setup({ tabs: { nhat_ky: [['x']], ung_tuyen_website: [header] } });
    await post(app).expect(201);
    const tab = google.state.tabs.get('ung_tuyen_website')!;
    expect(tab[0]).toEqual(header);
    const row = tab[1]!;
    expect(row[0]).toBe('');
    expect(row[header.indexOf('ma_don_web')]).toBe('WEB261220100405ABCD');
    expect(row[header.indexOf('email')]).toBe('uv01@example.com');
  });

  it('tab thiếu cột của BE thì báo lỗi, đưa CV vừa tải vào thùng rác', async () => {
    const { app, google } = setup({ tabs: { ung_tuyen_website: [['ma_don_web', 'ho_ten']] } });
    const res = await post(app);
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('UPSTREAM_FAILED');
    expect(cvFiles(google.state)[0]!.trashed).toBe(true);
    expect(google.state.tabs.get('ung_tuyen_website')).toHaveLength(1);
  });

  it('Sheets lỗi khi ghi dòng → 502 và CV vào thùng rác; lượt sau vẫn chạy', async () => {
    const { app, google } = setup();
    google.state.failNext.push({ match: /POST .*:append$/, status: 500 });
    const res = await post(app);
    expect(res.status).toBe(502);
    expect(cvFiles(google.state)[0]!.trashed).toBe(true);

    await post(app).expect(201);
    expect(google.state.tabs.get('ung_tuyen_website')).toHaveLength(2);
  });

  it('Drive lỗi → 502, không ghi dòng nào', async () => {
    const { app, google } = setup();
    google.state.failNext.push({ match: /POST \/upload\/drive/, status: 403 });
    const res = await post(app);
    expect(res.status).toBe(502);
    expect(res.body.error.message).toMatch(/thử lại/);
    expect(google.state.tabs.get('ung_tuyen_website')).toBeUndefined();
  });

  it('nhat_ky lỗi không làm hỏng lượt nộp đã lưu', async () => {
    const { app, google } = setup({ tabs: {} }); // không có tab nhat_ky
    await post(app).expect(201);
    expect(google.state.tabs.get('ung_tuyen_website')).toHaveLength(2);
  });

  it('ATS_LOG_SHEET_NAME rỗng thì không ghi nhật ký', async () => {
    const { app, google } = setup({ logSheetName: '' });
    await post(app).expect(201);
    expect(google.state.tabs.get('nhat_ky')).toHaveLength(1);
  });

  it('chặn chuỗi mở đầu bằng = (chèn công thức)', async () => {
    const { app, google } = setup();
    await post(app, { ...VALID_FIELDS, name: '=HYPERLINK("http://x")', job_title: '+cmd' }).expect(201);
    const row = google.state.tabs.get('ung_tuyen_website')![1]!;
    expect(row[INTAKE_COLUMNS.indexOf('ho_ten')]).toBe('\'=HYPERLINK("http://x")');
    expect(row[INTAKE_COLUMNS.indexOf('ten_vi_tri')]).toBe("'+cmd");
  });

  it('thiếu trường bắt buộc → 400 kèm lời nhắc từng trường', async () => {
    const { app, google } = setup();
    const res = await post(app, { name: '', email: 'khong-phai-email', phone: '12', job_id: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_INPUT');
    expect(Object.keys(res.body.error.fields).sort()).toEqual(['email', 'job_id', 'name', 'phone']);
    expect(google.state.files).toHaveLength(0);
  });

  it('thiếu CV → 400 CV_REQUIRED', async () => {
    const { app } = setup();
    const res = await post(app, VALID_FIELDS, null);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CV_REQUIRED');
  });

  it('đuôi file không cho phép → 415', async () => {
    const { app } = setup();
    const res = await post(app, VALID_FIELDS, { content: Buffer.from('hello'), name: 'cv.txt' });
    expect(res.status).toBe(415);
  });

  it('đổi đuôi .pdf nhưng nội dung không phải PDF → 415', async () => {
    const { app } = setup();
    const res = await post(app, VALID_FIELDS, { content: Buffer.from('MZ fake exe'), name: 'cv.pdf' });
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('CV_INVALID_TYPE');
  });

  it('nhận DOCX (ZIP) và DOC (OLE2)', async () => {
    const { app, google } = setup();
    await post(app, VALID_FIELDS, { content: Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]), name: 'cv.docx' }).expect(201);
    await post(app, VALID_FIELDS, { content: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]), name: 'cv.DOC' }).expect(201);
    expect(cvFiles(google.state).map((f) => f.mimeType)).toEqual([
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
    ]);
  });

  it('CV quá dung lượng → 413', async () => {
    const { app } = setup();
    const big = Buffer.concat([PDF, Buffer.alloc(1024 * 1024 + 10)]);
    const res = await post(app, VALID_FIELDS, { content: big, name: 'cv.pdf' });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('CV_TOO_LARGE');
  });

  it('gửi JSON thay vì multipart → 400', async () => {
    const { app } = setup();
    const res = await request(app).post('/api/applications').send({ name: 'x' });
    expect(res.status).toBe(400);
  });
});

describe('HTTP chung', () => {
  it('/healthz', async () => {
    const { app } = setup();
    await request(app).get('/healthz').expect(200, { ok: true });
  });

  it('CORS chỉ mở cho origin trong danh sách', async () => {
    const { app } = setup();
    const ok = await request(app).options('/api/applications').set('Origin', 'https://careers.example.com').set('Access-Control-Request-Method', 'POST');
    expect(ok.headers['access-control-allow-origin']).toBe('https://careers.example.com');
    const other = await request(app).options('/api/applications').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('đường dẫn lạ → 404 JSON', async () => {
    const { app } = setup();
    const res = await request(app).get('/khong-co');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
