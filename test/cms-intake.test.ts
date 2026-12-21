/**
 * Hồ sơ website ghi theo cấu trúc CMS TalentHub (spec kb/specs/2026-12-21-ghi-ho-so-theo-cau-truc-cms.md).
 * Tên tab, cột và giá trị lấy theo CMS sapp-talenthub-test ngày 21/12/2026. Dữ liệu giả, không phải người thật.
 */
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { INTAKE_COLUMNS } from '../src/applications/intake-sheet.js';
import type { FakeGoogleState } from './fake-google.js';
import { cvFiles, FOLDER_ID, folderPath, PDF, setup, VALID_FIELDS } from './helpers.js';

const UV_HEADER = ['ma_uv', 'ho_ten', 'email', 'sdt', 'link_linkedin', 'ky_nang_tom_tat', 'kinh_nghiem_nam', 'nguon_dau_tien', 'kho', 'dong_y_du_lieu', 'ngay_tao', 'link_portfolio', 'black_list'];
const DON_HEADER = ['ma_don', 'ma_uv', 'ma_job', 'nguon', 'utm', 'link_cv', 'ngay_nop', 'da_gui_xac_nhan', 'giai_doan', 'ngay_vao_giai_doan', 'trang_thai_kiem_tra', 'ta_da_xem', 'ly_do_tu_choi'];
const NKGD_HEADER = ['thoi_diem', 'ma_don', 'giai_doan_cu', 'giai_doan_moi', 'nguoi_lam', 'ly_do'];
const AI_HEADER = ['ma_viec', 'loai', 'ma_doi_tuong', 'trang_thai', 'thoi_diem_tao', 'thoi_diem_xong', 'ghi_chu'];
const LOG_HEADER = ['thoi_diem', 'nguoi_hoac_agent', 'hanh_dong', 'doi_tuong', 'ma_doi_tuong', 'chi_tiet'];
const JOB_HEADER = ['ma_job', 'ten_vi_tri', 'trang_thai', 'che_do_hien_thi', 'ngay_mo', 'han_dang_web'];

/** Một ứng viên có sẵn trong CMS. */
function uv(ma: string, ten: string, email: string, sdt: string, blackList = false): unknown[] {
  return [ma, ten, email, sdt, '', '', '', 'TopCV', 'CV Apply', true, 46000, '', blackList];
}

function cmsTabs(over: { ung_vien?: unknown[][]; don_ung_tuyen?: unknown[][]; job?: unknown[][]; extra?: Record<string, unknown[][]> } = {}) {
  return {
    job: over.job ?? [
      JOB_HEADER,
      ['26001', 'Chuyên viên Marketing', 'Mở', 'Công khai', '2026-12-15', '2026-12-31'],
      ['26002', 'Tin nháp', 'Nháp', 'Nội bộ', '2026-12-15', '2026-12-31'],
      ['26009', 'Tin đã đóng', 'Đóng', 'Công khai', '2026-12-15', '2026-12-31'],
    ],
    ung_vien: [UV_HEADER, ...(over.ung_vien ?? [uv('UV00041', 'Người Có Sẵn', 'co.san@example.com', '0912000111'), uv('UV00007', 'Người Khác', 'khac@example.com', '0912000222')])],
    don_ung_tuyen: [DON_HEADER, ...(over.don_ung_tuyen ?? [])],
    nhat_ky_giai_doan: [NKGD_HEADER],
    hang_doi_ai: [AI_HEADER],
    nhat_ky: [LOG_HEADER],
    ...over.extra,
  };
}

function post(a: ReturnType<typeof setup>['app'], fields: Record<string, string> = {}) {
  let req = request(a).post('/api/applications');
  for (const [k, v] of Object.entries({ ...VALID_FIELDS, job_id: '26001', job_title: 'Tên form gửi', ...fields })) req = req.field(k, v);
  return req.attach('file', PDF, 'CV của tôi.pdf');
}

/** Dòng `n` (đếm từ 1, dòng 1 là tiêu đề) của tab, theo tên cột. */
function row(state: FakeGoogleState, tab: string, n: number): Record<string, unknown> {
  const t = state.tabs.get(tab)!;
  return Object.fromEntries(t[0]!.map((c, i) => [String(c), t[n - 1]![i] ?? '']));
}

function intake(state: FakeGoogleState): Record<string, unknown> {
  const t = state.tabs.get('ung_tuyen_website')!;
  return Object.fromEntries(INTAKE_COLUMNS.map((c, i) => [c, t[t.length - 1]![i] ?? '']));
}

describe('hồ sơ website vào CMS: người mới, tin đang mở', () => {
  it('ghi ung_vien, don_ung_tuyen, lịch sử bước, việc AI, nhat_ky đúng cột và giá trị của CMS; CV đúng thư mục, đúng tên', async () => {
    const { app, google, scheduled } = setup({ tabs: cmsTabs() });
    await post(app).expect(201);
    const s = google.state;

    expect(s.tabs.get('ung_vien')).toHaveLength(4);
    expect(row(s, 'ung_vien', 4)).toEqual({
      ma_uv: 'UV00042',
      ho_ten: 'Nguyễn Văn A',
      email: 'uv01@example.com',
      sdt: '0901234567',
      link_linkedin: '',
      ky_nang_tom_tat: '',
      kinh_nghiem_nam: '',
      nguon_dau_tien: 'Website',
      kho: 'CV Apply',
      dong_y_du_lieu: true,
      ngay_tao: '2026-12-20 10:04:05',
      link_portfolio: '',
      black_list: '',
    });

    const cv = cvFiles(s)[0]!;
    expect(folderPath(s, cv.id)).toEqual([FOLDER_ID, '2026', '26001']);
    expect(cv.name).toBe('UV00042_CVM_Website_20122026_Nguyen_Van_A.pdf');

    expect(row(s, 'don_ung_tuyen', 2)).toEqual({
      ma_don: 'D26001-UV00042',
      ma_uv: 'UV00042',
      ma_job: '26001',
      nguon: 'Website',
      utm: 'utm_source=facebook',
      link_cv: `https://drive.google.com/file/d/${cv.id}/view`,
      ngay_nop: '2026-12-20 10:04:05',
      da_gui_xac_nhan: false,
      giai_doan: 'Application',
      ngay_vao_giai_doan: '2026-12-20 10:04:05',
      trang_thai_kiem_tra: '',
      ta_da_xem: false,
      ly_do_tu_choi: '',
    });
    expect(s.tabs.get('nhat_ky_giai_doan')![1]).toEqual([
      '2026-12-20 10:04:05',
      'D26001-UV00042',
      '',
      'Application',
      'web:sapp-careers',
      'Ứng tuyển qua website (WEB261220100405ABCD)',
    ]);
    const ai = row(s, 'hang_doi_ai', 2);
    expect(ai).toMatchObject({ loai: 'CHAM_CV_V31', ma_doi_tuong: 'D26001-UV00042', trang_thai: 'Chờ', thoi_diem_tao: '2026-12-20 10:04:05', ghi_chu: 'Hồ sơ website' });
    expect(ai.ma_viec).toMatch(/^AI261220100405\d{7}$/);
    expect(s.tabs.get('nhat_ky')![1]).toEqual(['2026-12-20 10:04:05', 'web:sapp-careers', 'THEM_UV', 'don_ung_tuyen', 'D26001-UV00042', 'Job 26001; nguồn Website; hồ sơ mới']);

    expect(intake(s)).toMatchObject({ trang_thai_xu_ly: 'đã vào CMS', ma_don_ats: 'D26001-UV00042' });
    expect(scheduled.map((f) => f.ms)).toEqual([30_000, 300_000, 600_000]);
  });

  it('ghi kiểu USER_ENTERED: ngày gửi không nháy (thành ô ngày), chữ gửi kèm nháy (SĐT giữ số 0, không thành công thức)', async () => {
    const { app, google } = setup({ tabs: cmsTabs() });
    await post(app).expect(201);
    const w = google.state.writes.find((x) => x.tab === 'ung_vien')!;
    expect(w.input).toBe('USER_ENTERED');
    expect(w.values.slice(0, 4)).toEqual(["'UV00042", "'Nguyễn Văn A", "'uv01@example.com", "'0901234567"]);
    expect(w.values[UV_HEADER.indexOf('ngay_tao')]).toBe('2026-12-20 10:04:05');
    expect(w.values[UV_HEADER.indexOf('dong_y_du_lieu')]).toBe(true);
  });

  it('không có họ tên, email, SĐT trong nhat_ky, lịch sử bước, việc AI', async () => {
    const { app, google } = setup({ tabs: cmsTabs() });
    await post(app).expect(201);
    for (const tab of ['nhat_ky', 'nhat_ky_giai_doan', 'hang_doi_ai']) {
      expect(JSON.stringify(google.state.tabs.get(tab))).not.toMatch(/Nguyễn|Nguyen|example\.com|0901/);
    }
  });

  it('tin Nháp vẫn tạo đơn như CMS (CMS chỉ chặn tin Đóng)', async () => {
    const { app, google } = setup({ tabs: cmsTabs() });
    await post(app, { job_id: '26002' }).expect(201);
    expect(row(google.state, 'don_ung_tuyen', 2).ma_don).toBe('D26002-UV00042');
  });
});

describe('hồ sơ trùng (quyết định 2.b)', () => {
  it('email trùng (khác hoa thường, có khoảng trắng): gộp vào UV cũ, không thêm dòng ung_vien', async () => {
    const { app, google, scheduled } = setup({ tabs: cmsTabs({ ung_vien: [uv('UV00012', 'Tên Cũ', ' UV01@Example.COM ', '0999888777')] }) });
    await post(app).expect(201);
    const s = google.state;
    expect(s.tabs.get('ung_vien')).toHaveLength(2);
    expect(row(s, 'ung_vien', 2)).toMatchObject({ ma_uv: 'UV00012', ho_ten: 'Tên Cũ', sdt: '0999888777' }); // không điền bổ sung
    expect(row(s, 'don_ung_tuyen', 2)).toMatchObject({ ma_don: 'D26001-UV00012', ma_uv: 'UV00012' });
    expect(cvFiles(s)[0]!.name).toBe('UV00012_CVM_Website_20122026_Nguyen_Van_A.pdf');
    expect(s.tabs.get('nhat_ky_giai_doan')![1]![5]).toBe('Ứng tuyển qua website (WEB261220100405ABCD) · gộp hồ sơ UV00012');
    expect(s.tabs.get('nhat_ky')![1]![5]).toBe('Job 26001; nguồn Website; gộp hồ sơ cũ');
    expect(intake(s)).toMatchObject({ trang_thai_xu_ly: 'đã vào CMS: gộp hồ sơ', ma_don_ats: 'D26001-UV00012' });
    expect(scheduled).toHaveLength(0);
  });

  it('SĐT trùng theo 9 số cuối (+84, dấu cách) khi email khác: gộp', async () => {
    const { app, google } = setup({ tabs: cmsTabs({ ung_vien: [uv('UV00015', 'Tên Cũ', 'khac@example.com', '+84 901 234 567')] }) });
    await post(app).expect(201);
    expect(google.state.tabs.get('ung_vien')).toHaveLength(2);
    expect(row(google.state, 'don_ung_tuyen', 2).ma_uv).toBe('UV00015');
  });

  it('email trùng UV này, SĐT trùng UV khác: theo email', async () => {
    const tabs = cmsTabs({ ung_vien: [uv('UV00020', 'A', 'x@example.com', '0901234567'), uv('UV00021', 'B', 'uv01@example.com', '0911111111')] });
    const { app, google } = setup({ tabs });
    await post(app).expect(201);
    expect(row(google.state, 'don_ung_tuyen', 2).ma_uv).toBe('UV00021');
  });

  it('đã có đơn ở chính tin này: không thêm đơn, lịch sử bước, việc AI; sổ ghi trùng đơn và mã đơn đang có', async () => {
    const tabs = cmsTabs({
      ung_vien: [uv('UV00012', 'Tên Cũ', 'uv01@example.com', '')],
      don_ung_tuyen: [['D26001-UV00012', 'UV00012', 26001, 'TopCV', '', '', 46000, true, 'CV screening', 46000, '', true, '']],
    });
    const { app, google } = setup({ tabs });
    await post(app).expect(201);
    const s = google.state;
    expect(s.tabs.get('don_ung_tuyen')).toHaveLength(2);
    expect(s.tabs.get('nhat_ky_giai_doan')).toHaveLength(1);
    expect(s.tabs.get('hang_doi_ai')).toHaveLength(1);
    expect(cvFiles(s)[0]!.name).toBe('UV00012_CVM_Website_20122026_Nguyen_Van_A.pdf');
    expect(intake(s)).toMatchObject({ trang_thai_xu_ly: 'trùng đơn', ma_don_ats: 'D26001-UV00012' });
  });

  it('chỉ trùng họ tên (bỏ dấu, hoa thường): ứng viên mới, đơn đánh dấu cần TA kiểm tra', async () => {
    const { app, google } = setup({ tabs: cmsTabs({ ung_vien: [uv('UV00003', 'nguyen  van A', 'khac@example.com', '0912000999')] }) });
    await post(app).expect(201);
    const s = google.state;
    expect(row(s, 'ung_vien', 3).ma_uv).toBe('UV00004');
    expect(row(s, 'don_ung_tuyen', 2)).toMatchObject({ ma_don: 'D26001-UV00004', trang_thai_kiem_tra: 'Cần TA kiểm tra trùng' });
    expect(s.tabs.get('nhat_ky_giai_doan')![1]![5]).toBe('Ứng tuyển qua website (WEB261220100405ABCD) · có thể trùng UV00003');
  });

  it('không trùng gì: trang_thai_kiem_tra để trống', async () => {
    const { app, google } = setup({ tabs: cmsTabs() });
    await post(app).expect(201);
    expect(row(google.state, 'don_ung_tuyen', 2).trang_thai_kiem_tra).toBe('');
  });

  it('người trùng đang trong Black list: vẫn nhận, nhat_ky ghi cảnh báo', async () => {
    const { app, google } = setup({ tabs: cmsTabs({ ung_vien: [uv('UV00012', 'Tên Cũ', 'uv01@example.com', '', true)] }) });
    await post(app).expect(201);
    expect(row(google.state, 'don_ung_tuyen', 2).ma_don).toBe('D26001-UV00012');
    expect(google.state.tabs.get('nhat_ky')![1]![5]).toBe('Job 26001; nguồn Website; gộp hồ sơ cũ; UV trong Black list');
  });
});

describe('mã UV chung một dãy với CMS (AC5)', () => {
  it('hai người nộp cùng lúc: hai mã khác nhau', async () => {
    let n = 0;
    const { app, google } = setup({ tabs: cmsTabs(), newId: () => `WEB2612201004050${++n}` });
    await Promise.all([post(app, { email: 'mot@example.com', phone: '0911000001', name: 'Người Một' }), post(app, { email: 'hai@example.com', phone: '0911000002', name: 'Người Hai' })]);
    const codes = google.state.tabs.get('ung_vien')!.slice(1).map((r) => r[0]);
    expect(codes).toEqual(['UV00041', 'UV00007', 'UV00042', 'UV00043']);
    expect(google.state.tabs.get('don_ung_tuyen')!.slice(1).map((r) => r[0])).toEqual(['D26001-UV00042', 'D26001-UV00043']);
  });

  it('mã có sẵn lộn xộn (trống, UV12, chữ thường, mã nguồn khác): mã kế tiếp theo số lớn nhất của dạng UV+số', async () => {
    const tabs = cmsTabs({ ung_vien: [uv('UV12', 'A', 'a@example.com', ''), uv('uv00099', 'B', 'b@example.com', ''), uv('KH00500', 'C', 'c@example.com', ''), uv('UV00007', 'D', 'd@example.com', '')] });
    tabs.ung_vien.push(['', 'Dòng không mã', '', '']);
    const { app, google } = setup({ tabs });
    await post(app).expect(201);
    expect(row(google.state, 'don_ung_tuyen', 2).ma_uv).toBe('UV00013');
  });

  it('CMS tạo cùng mã đúng lúc BE ghi: BE đổi mã của chính mình ở mọi chỗ, dòng CMS giữ nguyên', async () => {
    const { app, google } = setup({ tabs: cmsTabs() });
    let once = true;
    google.state.afterAppend = (tab) => {
      if (tab === 'ung_vien' && once) {
        once = false;
        google.state.tabs.get('ung_vien')!.push(uv('UV00042', 'Người Do CMS Thêm', 'cms@example.com', '0900000000'));
      }
    };
    await post(app).expect(201);
    const s = google.state;
    expect(row(s, 'ung_vien', 4)).toMatchObject({ ma_uv: 'UV00043', ho_ten: 'Nguyễn Văn A' });
    expect(row(s, 'ung_vien', 5)).toMatchObject({ ma_uv: 'UV00042', ho_ten: 'Người Do CMS Thêm' });
    expect(row(s, 'don_ung_tuyen', 2)).toMatchObject({ ma_don: 'D26001-UV00043', ma_uv: 'UV00043' });
    expect(row(s, 'nhat_ky_giai_doan', 2).ma_don).toBe('D26001-UV00043');
    expect(row(s, 'hang_doi_ai', 2).ma_doi_tuong).toBe('D26001-UV00043');
    // Nhật ký không bị sửa: dòng THEM_UV giữ nguyên, thêm dòng DOI_MA_UV.
    expect(row(s, 'nhat_ky', 2)).toMatchObject({ hanh_dong: 'THEM_UV', ma_doi_tuong: 'D26001-UV00042' });
    expect(row(s, 'nhat_ky', 3)).toMatchObject({
      hanh_dong: 'DOI_MA_UV',
      ma_doi_tuong: 'D26001-UV00043',
      chi_tiet: 'Trùng mã UV00042 với hồ sơ tạo cùng lúc: hồ sơ website đổi sang UV00043',
    });
    expect(intake(s).ma_don_ats).toBe('D26001-UV00043');
    expect(cvFiles(s)[0]!.name).toBe('UV00043_CVM_Website_20122026_Nguyen_Van_A.pdf');
  });

  it('CMS ghi cùng mã sau khi BE đã trả lời: lần kiểm sau 30 giây đổi mã của BE', async () => {
    const { app, google, scheduled } = setup({ tabs: cmsTabs() });
    await post(app).expect(201);
    expect(row(google.state, 'ung_vien', 4).ma_uv).toBe('UV00042');
    google.state.tabs.get('ung_vien')!.push(uv('UV00042', 'Người Do CMS Thêm', 'cms@example.com', ''));
    scheduled[0]!();
    await vi.waitFor(() => expect(row(google.state, 'ung_vien', 4).ma_uv).toBe('UV00043'));
    expect(row(google.state, 'ung_vien', 5).ma_uv).toBe('UV00042');
    expect(row(google.state, 'don_ung_tuyen', 2).ma_don).toBe('D26001-UV00043');
  });

  it('không có ai trùng mã: lần kiểm sau 30 giây không đổi gì', async () => {
    const { app, google, scheduled } = setup({ tabs: cmsTabs() });
    await post(app).expect(201);
    const before = JSON.stringify([...google.state.tabs]);
    scheduled[0]!();
    await new Promise((r) => setTimeout(r, 50));
    expect(JSON.stringify([...google.state.tabs])).toBe(before);
  });
});

describe('sửa sau review: chỉ sửa dòng của BE, tìm theo nội dung (R1), kiểm muộn (R2), cùng email cùng lúc, số lượt đọc (R5)', () => {
  it('TA xoá một dòng phía trên rồi CMS thêm ứng viên kế tiếp bình thường: không báo trùng nhầm, không sửa dòng nào', async () => {
    const { app, google, scheduled } = setup({ tabs: cmsTabs() });
    await post(app).expect(201);
    const uvTab = google.state.tabs.get('ung_vien')!;
    uvTab.splice(1, 1); // TA xoá dòng UV00041: dòng UV00042 của BE dồn từ dòng 4 lên dòng 3
    uvTab.push(uv('UV00043', 'Người Do CMS Thêm', 'cms@example.com', '0900000000'));
    const before = JSON.stringify([...google.state.tabs]);
    for (const f of scheduled) f();
    await new Promise((r) => setTimeout(r, 50));
    expect(JSON.stringify([...google.state.tabs])).toBe(before);
    expect(uvTab.map((r) => r[0])).toEqual(['ma_uv', 'UV00007', 'UV00042', 'UV00043']);
  });

  it('trùng mã thật sau khi dòng bị dồn: BE tìm lại dòng của mình theo nội dung, dòng CMS cùng mã giữ nguyên', async () => {
    const { app, google, scheduled } = setup({ tabs: cmsTabs() });
    await post(app).expect(201);
    const uvTab = google.state.tabs.get('ung_vien')!;
    uvTab.splice(1, 1);
    uvTab.push(uv('UV00042', 'Người Do CMS Thêm', 'cms@example.com', '0900000000'));
    google.state.tabs.get('don_ung_tuyen')!.splice(1, 0, ['D26001-UV00099', 'UV00099', '26001', 'TopCV', '', 'https://x', 1, false, 'Application', 1, '', false, '']); // dòng đơn của BE dồn xuống
    scheduled[0]!();
    await vi.waitFor(() => expect(row(google.state, 'ung_vien', 3).ma_uv).toBe('UV00043'));
    expect(row(google.state, 'ung_vien', 3).ho_ten).toBe('Nguyễn Văn A');
    expect(row(google.state, 'ung_vien', 4)).toMatchObject({ ma_uv: 'UV00042', ho_ten: 'Người Do CMS Thêm' });
    expect(google.state.tabs.get('don_ung_tuyen')!.slice(1).map((r) => [r[0], r[1]])).toEqual([
      ['D26001-UV00099', 'UV00099'],
      ['D26001-UV00043', 'UV00043'],
    ]);
  });

  it('lượt nhập hàng loạt của CMS lộ trùng ở lần kiểm 5 phút, rồi cấp đúng mã mới ở lần sau: lần kiểm 10 phút bắt tiếp', async () => {
    const { app, google, scheduled } = setup({ tabs: cmsTabs() });
    await post(app).expect(201);
    const uvTab = google.state.tabs.get('ung_vien')!;
    scheduled[0]!(); // 30 giây: chưa có gì
    await new Promise((r) => setTimeout(r, 30));
    uvTab.push(uv('UV00042', 'Nhập Sourcing 1', 's1@example.com', ''));
    scheduled[1]!(); // 5 phút
    await vi.waitFor(() => expect(row(google.state, 'ung_vien', 4).ma_uv).toBe('UV00043'));
    uvTab.push(uv('UV00043', 'Nhập Sourcing 2', 's2@example.com', '')); // lượt nhập vẫn cấp từ danh sách cũ
    scheduled[2]!(); // 10 phút
    await vi.waitFor(() => expect(row(google.state, 'ung_vien', 4).ma_uv).toBe('UV00044'));
    expect(uvTab.slice(1).map((r) => r[0])).toEqual(['UV00041', 'UV00007', 'UV00044', 'UV00042', 'UV00043']);
    expect(row(google.state, 'don_ung_tuyen', 2).ma_don).toBe('D26001-UV00044');
    expect(intake(google.state).ma_don_ats).toBe('D26001-UV00044');
  });

  it('hai lượt cùng email cho cùng tin đến cùng lúc: một ứng viên, một đơn; lượt sau ghi trùng đơn', async () => {
    let n = 0;
    const { app, google } = setup({ tabs: cmsTabs(), newId: () => `WEB2612201004050${++n}` });
    await Promise.all([post(app), post(app)]);
    const s = google.state;
    expect(s.tabs.get('ung_vien')!.slice(1).map((r) => r[0])).toEqual(['UV00041', 'UV00007', 'UV00042']);
    expect(s.tabs.get('don_ung_tuyen')!.slice(1).map((r) => r[0])).toEqual(['D26001-UV00042']);
    const reg = s.tabs.get('ung_tuyen_website')!;
    expect(reg.slice(1).map((r) => r[INTAKE_COLUMNS.indexOf('trang_thai_xu_ly')])).toEqual(['đã vào CMS', 'trùng đơn']);
  });

  it('một lượt nộp: ung_vien đọc cả tab 2 lần (chống trùng, kiểm mã); nhat_ky, hang_doi_ai, lịch sử bước chỉ đọc tiêu đề', async () => {
    const { app, google } = setup({ tabs: cmsTabs() });
    await post(app).expect(201);
    const wholeReads = (tab: string) =>
      google.state.requests.filter((r) => r.method === 'GET' && decodeURIComponent(new URL(r.url).pathname).endsWith(`/values/'${tab}'`)).length;
    expect([wholeReads('ung_vien'), wholeReads('don_ung_tuyen'), wholeReads('job'), wholeReads('nhat_ky'), wholeReads('hang_doi_ai'), wholeReads('nhat_ky_giai_doan'), wholeReads('ung_tuyen_website')]).toEqual([
      2, 1, 1, 0, 0, 0, 0,
    ]);
  });
});

describe('sửa sau review lượt 2: sổ đúng với những gì đã ghi (N1), không biết chắc (N2), khoá thử lại (N3), đổi hết hoặc không (N5)', () => {
  it('đã có đơn nhưng lịch sử bước hỏng: sổ ghi đã có đơn và mã đơn, không nói "chưa có đơn"', async () => {
    const { app, google } = setup({ tabs: cmsTabs() });
    for (let i = 0; i < 3; i++) google.state.failNext.push({ match: /POST .*nhat_ky_giai_doan.*:append$/, status: 500 });
    await post(app).expect(201);
    expect(row(google.state, 'don_ung_tuyen', 2).ma_don).toBe('D26001-UV00042');
    expect(intake(google.state)).toMatchObject({
      trang_thai_xu_ly: 'chưa vào CMS: lỗi ghi (đã có đơn D26001-UV00042, thiếu lịch sử bước hoặc việc AI)',
      ma_don_ats: 'D26001-UV00042',
    });
  });

  it('gộp hồ sơ, đơn đã ghi, việc AI hỏng: sổ có mã đơn để TA không thêm trùng', async () => {
    const { app, google } = setup({ tabs: cmsTabs({ ung_vien: [uv('UV00012', 'Tên Cũ', 'uv01@example.com', '')] }) });
    for (let i = 0; i < 3; i++) google.state.failNext.push({ match: /POST .*hang_doi_ai.*:append$/, status: 500 });
    await post(app).expect(201);
    expect(intake(google.state)).toMatchObject({
      trang_thai_xu_ly: 'chưa vào CMS: lỗi ghi (đã có đơn D26001-UV00012, thiếu lịch sử bước hoặc việc AI)',
      ma_don_ats: 'D26001-UV00012',
    });
  });

  it('Google ghi ứng viên rồi mất câu trả lời, đọc lại cũng hỏng: không thêm dòng thứ hai, sổ ghi "có thể đã có", giữ tên CV, vẫn hẹn kiểm mã', async () => {
    const { app, google, scheduled } = setup({ tabs: cmsTabs() });
    google.state.failAfterWrite.push(/POST .*ung_vien.*:append$/);
    let once = true;
    google.state.afterAppend = (tab) => {
      if (tab === 'ung_vien' && once) {
        once = false;
        for (let i = 0; i < 3; i++) google.state.failNext.push({ match: /GET .*\/values\/'?ung_vien'?$/, status: 500 });
      }
    };
    await post(app).expect(201);
    expect(google.state.tabs.get('ung_vien')!.slice(1).map((r) => r[0])).toEqual(['UV00041', 'UV00007', 'UV00042']);
    expect(intake(google.state)).toMatchObject({ trang_thai_xu_ly: 'chưa vào CMS: lỗi ghi (có thể đã có UV00042, chưa có đơn)', ma_don_ats: '' });
    expect(cvFiles(google.state)[0]!.name).toBe('UV00042_CVM_Website_20122026_Nguyen_Van_A.pdf');
    expect(scheduled).toHaveLength(3);
  });

  it('đã có dòng lịch sử bước của CMS cùng mã đơn, lần ghi đầu hỏng: BE vẫn ghi dòng của mình, không nhận nhầm dòng CMS', async () => {
    const tabs = cmsTabs();
    // Dòng CMS ghi khi TA thêm CV cũ (đơn đó đã bị xoá, mã UV00042 được dùng lại): cùng mã đơn, cùng bước Application.
    tabs.nhat_ky_giai_doan.push(['2026-12-01 09:00:00', 'D26001-UV00042', '', 'Application', 'ta@example.com', 'TA thêm CV (TopCV)']);
    const { app, google } = setup({ tabs });
    google.state.failNext.push({ match: /POST .*nhat_ky_giai_doan.*:append$/, status: 500 });
    await post(app).expect(201);
    const stages = google.state.tabs.get('nhat_ky_giai_doan')!.slice(1).map((r) => [r[1], r[5]]);
    expect(stages).toEqual([
      ['D26001-UV00042', 'TA thêm CV (TopCV)'],
      ['D26001-UV00042', 'Ứng tuyển qua website (WEB261220100405ABCD)'],
    ]);
    expect(intake(google.state).trang_thai_xu_ly).toBe('đã vào CMS');
  });

  it('trùng mã nhưng không tìm lại được đơn của BE (TA đã sửa link CV): không đổi gì cả, không gắn đơn vào nhầm người', async () => {
    const { app, google, scheduled } = setup({ tabs: cmsTabs() });
    await post(app).expect(201);
    google.state.tabs.get('don_ung_tuyen')![1]![DON_HEADER.indexOf('link_cv')] = 'https://drive.google.com/file/d/khac/view';
    google.state.tabs.get('ung_vien')!.push(uv('UV00042', 'Người Do CMS Thêm', 'cms@example.com', ''));
    const before = JSON.stringify([...google.state.tabs]);
    scheduled[0]!();
    await new Promise((r) => setTimeout(r, 50));
    expect(JSON.stringify([...google.state.tabs])).toBe(before);
  });
});

describe('sửa sau review lượt 3: bước đơn không biết chắc đã ghi (M1)', () => {
  /** Google ghi đơn rồi mất câu trả lời; 3 lần đọc lại tab đơn ngay sau đó đều hỏng. */
  function lostApplicationAnswer(google: ReturnType<typeof setup>['google']) {
    google.state.failAfterWrite.push(/POST .*don_ung_tuyen.*:append$/);
    let once = true;
    const before = google.state.afterAppend;
    google.state.afterAppend = (tab) => {
      before?.(tab);
      if (tab === 'don_ung_tuyen' && once) {
        once = false;
        for (let i = 0; i < 3; i++) google.state.failNext.push({ match: /GET .*\/values\/'?don_ung_tuyen'?$/, status: 500 });
      }
    };
  }

  it('không trùng mã: sổ ghi "có thể đã có đơn" kèm mã đơn để TA kiểm, không thêm đơn thứ hai, vẫn hẹn kiểm mã', async () => {
    const { app, google, scheduled } = setup({ tabs: cmsTabs() });
    lostApplicationAnswer(google);
    await post(app).expect(201);
    expect(google.state.tabs.get('don_ung_tuyen')!.slice(1).map((r) => r[0])).toEqual(['D26001-UV00042']);
    expect(intake(google.state)).toMatchObject({ trang_thai_xu_ly: 'chưa vào CMS: lỗi ghi (có thể đã có đơn D26001-UV00042, cần kiểm tra)', ma_don_ats: 'D26001-UV00042' });
    expect(scheduled).toHaveLength(3);
  });

  it('có trùng mã: lượt đổi mã tìm được đơn theo nội dung và đổi kèm, đơn không bị gắn vào người của CMS', async () => {
    const { app, google } = setup({ tabs: cmsTabs() });
    let once = true;
    google.state.afterAppend = (tab) => {
      if (tab === 'ung_vien' && once) {
        once = false;
        google.state.tabs.get('ung_vien')!.push(uv('UV00042', 'Người Do CMS Thêm', 'cms@example.com', ''));
      }
    };
    lostApplicationAnswer(google);
    await post(app).expect(201);
    expect(row(google.state, 'ung_vien', 4)).toMatchObject({ ma_uv: 'UV00043', ho_ten: 'Nguyễn Văn A' });
    expect(row(google.state, 'ung_vien', 5)).toMatchObject({ ma_uv: 'UV00042', ho_ten: 'Người Do CMS Thêm' });
    expect(row(google.state, 'don_ung_tuyen', 2)).toMatchObject({ ma_don: 'D26001-UV00043', ma_uv: 'UV00043' });
    expect(intake(google.state)).toMatchObject({
      trang_thai_xu_ly: 'chưa vào CMS: lỗi ghi (đã có đơn D26001-UV00043, thiếu lịch sử bước hoặc việc AI)',
      ma_don_ats: 'D26001-UV00043',
    });
  });
});

describe('sửa sau review lượt 4: đọc lại dòng ứng viên ngay trước khi đổi mã', () => {
  it('TA xoá một dòng ứng viên đúng lúc BE đang tìm các dòng kia: lần kiểm ngay không ghi gì, dòng CMS giữ mã; lần hẹn sau đổi đúng dòng BE', async () => {
    const { app, google, scheduled } = setup({ tabs: cmsTabs() });
    let clash = true;
    google.state.afterAppend = (tab) => {
      if (tab === 'ung_vien' && clash) {
        clash = false;
        google.state.tabs.get('ung_vien')!.push(uv('UV00042', 'Người Do CMS Thêm', 'cms@example.com', ''));
      }
    };
    let deleted = false;
    google.state.beforeRequest = (method, url) => {
      // Lượt tìm dòng việc AI của lần kiểm ngay: TA xoá dòng UV00041, các dòng dưới dồn lên một.
      if (!deleted && method === 'GET' && /\/values\/'?hang_doi_ai'?!\d+:\d+$/.test(decodeURIComponent(url.pathname)) && !/!1:1$/.test(decodeURIComponent(url.pathname))) {
        deleted = true;
        google.state.tabs.get('ung_vien')!.splice(1, 1);
      }
    };
    await post(app).expect(201);
    const s = google.state;
    expect(deleted).toBe(true);
    expect(s.tabs.get('ung_vien')!.slice(1).map((r) => [r[0], r[1]])).toEqual([
      ['UV00007', 'Người Khác'],
      ['UV00042', 'Nguyễn Văn A'],
      ['UV00042', 'Người Do CMS Thêm'],
    ]);
    scheduled[0]!();
    await vi.waitFor(() => expect(row(s, 'ung_vien', 3).ma_uv).toBe('UV00043'));
    expect(row(s, 'ung_vien', 3).ho_ten).toBe('Nguyễn Văn A');
    expect(row(s, 'ung_vien', 4)).toMatchObject({ ma_uv: 'UV00042', ho_ten: 'Người Do CMS Thêm' });
    expect(row(s, 'don_ung_tuyen', 2).ma_don).toBe('D26001-UV00043');
  });
});

describe('tin không vào CMS được (AC7, tiêu chí 13, 14)', () => {
  const baseTab = [['ma_tin', 'ten_vi_tri', 'ngay_mo', 'han_nop'], ['6922', 'Tên Base', '2026-12-01', '2026-12-31']];

  it('tin Base đang hiện: CV ở <năm>/Base-<mã>/, tên bắt đầu bằng mã đơn website, sổ ghi tin Base, không tạo ứng viên hay đơn', async () => {
    const { app, google } = setup({ tabs: cmsTabs({ extra: { tin_base: baseTab } }), jobs: {} });
    await post(app, { job_id: '6922' }).expect(201);
    const s = google.state;
    const cv = cvFiles(s)[0]!;
    expect(folderPath(s, cv.id)).toEqual([FOLDER_ID, '2026', 'Base-6922']);
    expect(cv.name).toBe('WEB261220100405ABCD_TB_Website_20122026_Nguyen_Van_A.pdf');
    expect(intake(s)).toMatchObject({ trang_thai_xu_ly: 'chưa vào CMS: tin Base', ma_don_ats: '', ten_vi_tri: 'Tên Base' });
    expect(s.tabs.get('ung_vien')).toHaveLength(3);
    expect(s.tabs.get('don_ung_tuyen')).toHaveLength(1);
    expect(s.tabs.get('nhat_ky')![1]![2]).toBe('NHAN_UNG_TUYEN');
  });

  it('mã không có ở CMS cũng không phải tin Base: thư mục Khac-<mã>', async () => {
    const { app, google } = setup({ tabs: cmsTabs({ extra: { tin_base: baseTab } }), jobs: {} });
    await post(app, { job_id: '7777' }).expect(201);
    const cv = cvFiles(google.state)[0]!;
    expect(folderPath(google.state, cv.id)).toEqual([FOLDER_ID, '2026', 'Khac-7777']);
    expect(intake(google.state).trang_thai_xu_ly).toBe('chưa vào CMS: tin không có trên CMS');
  });

  it('tin Đóng trên CMS: CV ở thư mục của tin, tên theo mã đơn website, sổ ghi tin đã đóng, không tạo đơn', async () => {
    const { app, google } = setup({ tabs: cmsTabs() });
    await post(app, { job_id: '26009' }).expect(201);
    const s = google.state;
    const cv = cvFiles(s)[0]!;
    expect(folderPath(s, cv.id)).toEqual([FOLDER_ID, '2026', '26009']);
    expect(cv.name).toBe('WEB261220100405ABCD_TDD_Website_20122026_Nguyen_Van_A.pdf');
    expect(intake(s).trang_thai_xu_ly).toBe('chưa vào CMS: tin đã đóng');
    expect(s.tabs.get('don_ung_tuyen')).toHaveLength(1);
  });
});

describe('ghi CMS hỏng (tiêu chí 15, rủi ro 3, 4)', () => {
  it('ghi đơn hỏng cả 3 lần sau khi đã tạo ứng viên: vẫn 201, sổ ghi lỗi ghi kèm mã đã tạo, mã đó vẫn được kiểm trùng', async () => {
    const { app, google, scheduled } = setup({ tabs: cmsTabs() });
    for (let i = 0; i < 3; i++) google.state.failNext.push({ match: /POST .*don_ung_tuyen.*:append$/, status: 500 });
    const res = await post(app).expect(201);
    expect(res.body.data.applicationId).toBe('WEB261220100405ABCD');
    expect(intake(google.state)).toMatchObject({ trang_thai_xu_ly: 'chưa vào CMS: lỗi ghi (đã có UV00042, chưa có đơn)', ma_don_ats: '' });
    expect(row(google.state, 'ung_vien', 4).ma_uv).toBe('UV00042');
    expect(cvFiles(google.state)[0]!).toMatchObject({ trashed: false, name: 'UV00042_CVM_Website_20122026_Nguyen_Van_A.pdf' });
    expect(google.state.tabs.get('don_ung_tuyen')).toHaveLength(1);
    expect(scheduled).toHaveLength(3);
  });

  it('ghi ứng viên mới hỏng hẳn: mã UV không được ghi ở đâu, CV đổi về tên theo mã đơn website, không hẹn kiểm', async () => {
    const { app, google, scheduled } = setup({ tabs: cmsTabs() });
    for (let i = 0; i < 3; i++) google.state.failNext.push({ match: /POST .*ung_vien.*:append$/, status: 500 });
    await post(app).expect(201);
    expect(intake(google.state)).toMatchObject({ trang_thai_xu_ly: 'chưa vào CMS: lỗi ghi', ma_don_ats: '' });
    expect(cvFiles(google.state)[0]!.name).toBe('WEB261220100405ABCD_CVM_Website_20122026_Nguyen_Van_A.pdf');
    expect(scheduled).toHaveLength(0);
  });

  it('cập nhật sổ hỏng sau khi vào CMS: sổ vẫn ở trạng thái an toàn "lỗi ghi", không kẹt ở trạng thái lạ', async () => {
    const { app, google } = setup({ tabs: cmsTabs() });
    for (let i = 0; i < 3; i++) google.state.failNext.push({ match: /POST .*values:batchUpdate$/, status: 500 });
    await post(app).expect(201);
    expect(row(google.state, 'don_ung_tuyen', 2).ma_don).toBe('D26001-UV00042');
    expect(intake(google.state).trang_thai_xu_ly).toBe('chưa vào CMS: lỗi ghi');
  });

  it('hết thời gian ghi CMS (hạn 0 ms): không gọi Google để ghi CMS lần nào, CV về tên mã đơn website, sổ lỗi ghi', async () => {
    const { app, google, scheduled } = setup({ tabs: cmsTabs(), cmsWriteBudgetMs: 0 });
    await post(app).expect(201);
    const cmsAppends = google.state.requests.filter((r) => r.method === 'POST' && /ung_vien|don_ung_tuyen|hang_doi_ai|nhat_ky_giai_doan/.test(decodeURIComponent(r.url)));
    expect(cmsAppends).toHaveLength(0);
    expect(cvFiles(google.state)[0]!.name).toBe('WEB261220100405ABCD_CVM_Website_20122026_Nguyen_Van_A.pdf');
    expect(intake(google.state)).toMatchObject({ trang_thai_xu_ly: 'chưa vào CMS: lỗi ghi', ma_don_ats: '' });
    expect(scheduled).toHaveLength(0);
  });

  it('Google ghi xong rồi mới báo lỗi: lần thử lại thấy dòng đã có, không thêm đơn thứ hai', async () => {
    const { app, google } = setup({ tabs: cmsTabs() });
    google.state.failAfterWrite.push(/POST .*don_ung_tuyen.*:append$/);
    await post(app).expect(201);
    expect(google.state.tabs.get('don_ung_tuyen')).toHaveLength(2);
    expect(intake(google.state).trang_thai_xu_ly).toBe('đã vào CMS');
  });

  it('một lần lỗi rồi được: vẫn vào CMS', async () => {
    const { app, google } = setup({ tabs: cmsTabs() });
    google.state.failNext.push({ match: /POST .*hang_doi_ai.*:append$/, status: 503 });
    await post(app).expect(201);
    expect(google.state.tabs.get('hang_doi_ai')).toHaveLength(2);
    expect(intake(google.state).trang_thai_xu_ly).toBe('đã vào CMS');
  });

  it('tab ung_vien thiếu cột sdt: không ghi gì vào CMS, sổ ghi lỗi ghi, vẫn 201', async () => {
    const tabs = cmsTabs();
    tabs.ung_vien = [['ma_uv', 'ho_ten', 'email']];
    const { app, google } = setup({ tabs });
    await post(app).expect(201);
    expect(google.state.tabs.get('ung_vien')).toHaveLength(1);
    expect(google.state.tabs.get('don_ung_tuyen')).toHaveLength(1);
    expect(intake(google.state).trang_thai_xu_ly).toBe('chưa vào CMS: lỗi ghi');
  });

  it('tab đơn đổi thứ tự cột và có cột lạ: ghi đúng theo tên cột', async () => {
    const tabs = cmsTabs();
    tabs.don_ung_tuyen = [['cot_la', ...[...DON_HEADER].reverse()]];
    const { app, google } = setup({ tabs });
    await post(app).expect(201);
    expect(row(google.state, 'don_ung_tuyen', 2)).toMatchObject({ cot_la: '', ma_don: 'D26001-UV00042', giai_doan: 'Application', nguon: 'Website' });
  });

  it('không có tab job: hồ sơ vẫn lưu, sổ ghi lỗi ghi', async () => {
    const tabs: Record<string, unknown[][]> = cmsTabs();
    delete tabs.job;
    const { app, google } = setup({ tabs });
    await post(app).expect(201);
    expect(intake(google.state).trang_thai_xu_ly).toBe('chưa vào CMS: lỗi ghi');
    expect(folderPath(google.state, cvFiles(google.state)[0]!.id)).toEqual([FOLDER_ID, '2026', '26001']);
  });
});

describe('đầu vào lạ (rủi ro 5, 7, 10)', () => {
  it('họ tên mở đầu bằng = (chèn công thức): ô ghi là chữ, tên file chỉ còn chữ số', async () => {
    const { app, google } = setup({ tabs: cmsTabs() });
    await post(app, { name: '=HYPERLINK("http://x","y")' }).expect(201);
    const w = google.state.writes.find((x) => x.tab === 'ung_vien')!;
    expect(w.values[1]).toBe(`'=HYPERLINK("http://x","y")`);
    expect(cvFiles(google.state)[0]!.name).toBe('UV00042_CVM_Website_20122026_HYPERLINKhttpxy.pdf');
  });

  it('họ tên có emoji và chữ đ: tên file bỏ dấu, bỏ ký tự lạ', async () => {
    const { app, google } = setup({ tabs: cmsTabs() });
    await post(app, { name: 'Đặng Thị 😀 Bé' }).expect(201);
    expect(cvFiles(google.state)[0]!.name).toBe('UV00042_CVM_Website_20122026_Dang_Thi_Be.pdf');
    expect(row(google.state, 'ung_vien', 4).ho_ten).toBe('Đặng Thị 😀 Bé');
  });

  it('nộp 00:30 ngày 1/1 giờ VN (17:30 UTC ngày 31/12): thư mục năm và ngày trong tên theo giờ VN', async () => {
    const { app, google } = setup({ tabs: cmsTabs(), submitNow: () => new Date('2026-12-31T17:30:00Z') });
    await post(app).expect(201);
    const cv = cvFiles(google.state)[0]!;
    expect(folderPath(google.state, cv.id)).toEqual([FOLDER_ID, '2027', '26001']);
    expect(cv.name).toBe('UV00042_CVM_Website_01012027_Nguyen_Van_A.pdf');
  });

  it('nộp 23:59:59 ngày 31/12 giờ VN: vẫn năm cũ', async () => {
    const { app, google } = setup({ tabs: cmsTabs(), submitNow: () => new Date('2026-12-31T16:59:59Z') });
    await post(app).expect(201);
    const cv = cvFiles(google.state)[0]!;
    expect(folderPath(google.state, cv.id)).toEqual([FOLDER_ID, '2026', '26001']);
    expect(cv.name).toBe('UV00042_CVM_Website_31122026_Nguyen_Van_A.pdf');
  });

  it('thư mục năm do CMS tạo sẵn trên Drive: dùng lại, chỉ tạo thư mục tin còn thiếu, lượt sau không tạo thêm', async () => {
    let n = 0;
    const { app, google } = setup({ tabs: cmsTabs(), newId: () => `WEB2612201004050${++n}` });
    const FOLDER = 'application/vnd.google-apps.folder';
    google.state.files.push({ id: 'nam-2026-cua-cms', name: '2026', mimeType: FOLDER, parents: [FOLDER_ID], content: Buffer.alloc(0), trashed: false });
    await post(app, { email: 'mot@example.com', phone: '0911000001' }).expect(201);
    await post(app, { email: 'hai@example.com', phone: '0911000002' }).expect(201);
    const folders = google.state.files.filter((f) => f.mimeType === FOLDER);
    expect(folders.map((f) => [f.name, f.parents[0]])).toEqual([
      ['2026', FOLDER_ID],
      ['26001', 'nam-2026-cua-cms'],
    ]);
  });
});
