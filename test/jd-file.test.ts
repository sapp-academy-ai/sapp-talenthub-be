/**
 * JD dạng file Word, PDF hiện được trên trang (spec 2026-12-21-ghi-ho-so-theo-cau-truc-cms, tiêu chí 10, 11; rủi ro 8).
 */
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { googleClient } from '../src/google/client.js';
import { drive } from '../src/google/drive.js';
import { fakeGoogle } from './fake-google.js';
import { setup } from './helpers.js';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const JD_ID = 'JDfile0000000000000000000001';
const JOB_TAB = [
  ['ma_job', 'ten_vi_tri', 'trang_thai', 'che_do_hien_thi', 'ngay_mo', 'han_dang_web', 'link_jd'],
  ['26001', 'Chuyên viên Marketing', 'Mở', 'Công khai', '2026-12-15', '2026-12-31', `https://drive.google.com/file/d/${JD_ID}/view`],
];

function withJdFile(mimeType: string, html?: string) {
  const s = setup({ tabs: { job: JOB_TAB, nhat_ky: [['thoi_diem']] }, jobs: {} });
  s.google.state.files.push({ id: JD_ID, name: 'JD_26001_v1.docx', mimeType, parents: ['thu-muc-02-job'], content: Buffer.from('goc'), trashed: false });
  if (html !== undefined) s.google.state.converted.set(JD_ID, html);
  return s;
}

const detail = (a: ReturnType<typeof setup>['app']) => request(a).get('/api/jobs/26001').expect(200);
const copies = (s: ReturnType<typeof setup>) => s.google.state.requests.filter((r) => r.method === 'POST' && r.url.includes('/copy'));

describe('JD là file Word hoặc PDF', () => {
  it('Word: trang có mô tả đã làm sạch; file gốc không đổi; bản Docs tạm bị xoá; lượt sau không chuyển lại', async () => {
    const s = withJdFile(DOCX, '<html><body><h2>Mô tả</h2><p>Lập kế hoạch</p><script>alert(1)</script></body></html>');
    expect((await detail(s.app)).body.data.job.descriptionHtml).toBe('<h2>Mô tả</h2><p>Lập kế hoạch</p>');
    const original = s.google.state.files.find((f) => f.id === JD_ID)!;
    expect([original.name, original.mimeType, original.trashed, original.content.toString()]).toEqual(['JD_26001_v1.docx', DOCX, false, 'goc']);
    expect(s.google.state.files.filter((f) => f.id.startsWith('copy-'))).toHaveLength(0);
    await detail(s.app);
    expect(copies(s)).toHaveLength(1);
  });

  it('bản tạm là Google Docs nằm trong Drive của tài khoản hệ thống (root), không nằm cạnh JD của TA', async () => {
    const s = withJdFile('application/pdf', '<p>PDF</p>');
    await detail(s.app);
    expect(s.google.state.copies).toEqual([{ from: JD_ID, name: `jd-tam-${JD_ID}`, mimeType: 'application/vnd.google-apps.document', parents: ['root'] }]);
  });

  it('PDF: hiện phần chữ', async () => {
    const s = withJdFile('application/pdf', '<p>Yêu cầu: 2 năm kinh nghiệm</p>');
    expect((await detail(s.app)).body.data.job.descriptionHtml).toBe('<p>Yêu cầu: 2 năm kinh nghiệm</p>');
  });

  it('loại file khác (ảnh): JD trống, không tạo bản tạm', async () => {
    const s = withJdFile('image/png', '<p>không dùng</p>');
    expect((await detail(s.app)).body.data.job.descriptionHtml).toBe('');
    expect(copies(s)).toHaveLength(0);
  });

  it('Drive không chuyển được (file hỏng): JD trống, tin vẫn hiện', async () => {
    const s = withJdFile(DOCX); // không có bản chuyển → copy lỗi 400
    const body = (await detail(s.app)).body.data.job;
    expect([body.id, body.descriptionHtml]).toEqual(['26001', '']);
    expect(s.google.state.files.filter((f) => f.id.startsWith('copy-'))).toHaveLength(0);
  });

  it('xuất bản tạm lỗi: bản tạm vẫn bị xoá', async () => {
    const s = withJdFile(DOCX, '<p>x</p>');
    s.google.state.failNext.push({ match: /GET \/drive\/v3\/files\/copy-[^/]+\/export$/, status: 500 });
    expect((await detail(s.app)).body.data.job.descriptionHtml).toBe('');
    expect(s.google.state.files.filter((f) => f.id.startsWith('copy-'))).toHaveLength(0);
  });

  it('xoá bản tạm hỏng hai lần: bỏ vào thùng rác, không để bản tạm nằm lại ngoài thùng rác', async () => {
    const s = withJdFile(DOCX, '<p>x</p>');
    s.google.state.failNext.push({ match: /DELETE \/drive\/v3\/files\/copy-/, status: 500 }, { match: /DELETE \/drive\/v3\/files\/copy-/, status: 500 });
    expect((await detail(s.app)).body.data.job.descriptionHtml).toBe('<p>x</p>');
    const temp = s.google.state.files.filter((f) => f.id.startsWith('copy-'));
    expect(temp.map((f) => f.trashed)).toEqual([true]);
  });

  it('JD Google Docs vẫn xuất thẳng, không qua bản tạm', async () => {
    const s = setup({ tabs: { job: JOB_TAB, nhat_ky: [['thoi_diem']] }, jobs: {}, docs: { [JD_ID]: '<p>Docs</p>' } });
    expect((await detail(s.app)).body.data.job.descriptionHtml).toBe('<p>Docs</p>');
    expect(copies(s)).toHaveLength(0);
  });

  it('xoá và bỏ thùng rác bản tạm đều hỏng: báo log jd_temp_copy_left kèm mã file để IT xoá tay', async () => {
    const g = fakeGoogle();
    g.state.files.push({ id: JD_ID, name: 'JD.docx', mimeType: DOCX, parents: ['p'], content: Buffer.alloc(0), trashed: false });
    g.state.converted.set(JD_ID, '<p>x</p>');
    const D = /DELETE \/drive\/v3\/files\/copy-/;
    g.state.failNext.push({ match: D, status: 500 }, { match: D, status: 500 }, { match: /PATCH \/drive\/v3\/files\/copy-/, status: 500 });
    const logs: [string, Record<string, string>][] = [];
    const api = drive(googleClient({ clientId: 'c', clientSecret: 's', refreshToken: 'r', fetch: g.fetch }), undefined, (e, f) => logs.push([e, f]));
    expect(await api.exportHtml(JD_ID)).toBe('<p>x</p>');
    expect(logs).toEqual([['jd_temp_copy_left', { fileId: 'copy-2' }]]);
  });
});
