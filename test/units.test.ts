import { describe, expect, it } from 'vitest';
import { cleanFileName } from '../src/applications/cv.js';
import { parseApplicationForm } from '../src/applications/form.js';
import { cleanCell } from '../src/applications/intake-sheet.js';
import { newApplicationId, vnTimestamp } from '../src/applications/service.js';
import { loadConfig } from '../src/config.js';
import { a1 } from '../src/google/sheets.js';

const ENV = {
  GOOGLE_OAUTH_CLIENT_ID: 'cid',
  GOOGLE_OAUTH_CLIENT_SECRET: 's',
  GOOGLE_OAUTH_REFRESH_TOKEN: 'rt',
  ATS_DATA_SPREADSHEET_ID: 'ss',
  CV_APPLY_FOLDER_ID: 'f',
};

describe('loadConfig', () => {
  it('giá trị mặc định', () => {
    const c = loadConfig(ENV);
    expect(c.PORT).toBe(8080);
    expect(c.ATS_INTAKE_SHEET_NAME).toBe('ung_tuyen_website');
    expect(c.ATS_LOG_SHEET_NAME).toBe('nhat_ky');
    expect(c.CV_ALLOWED_EXTENSIONS).toEqual(['pdf', 'doc', 'docx']);
    expect(c.CV_MAX_SIZE_MB).toBe(10);
    expect(c.CORS_ALLOWED_ORIGINS).toEqual([]);
  });

  it('liệt kê mọi biến thiếu, không in giá trị', () => {
    expect(() => loadConfig({ GOOGLE_OAUTH_CLIENT_SECRET: 'bi-mat-123' })).toThrowError(/GOOGLE_OAUTH_CLIENT_ID[\s\S]*ATS_DATA_SPREADSHEET_ID[\s\S]*CV_APPLY_FOLDER_ID/);
    try {
      loadConfig({ GOOGLE_OAUTH_CLIENT_SECRET: 'bi-mat-123' });
    } catch (e) {
      expect(String(e)).not.toContain('bi-mat-123');
    }
  });

  it('đọc danh sách CORS và đuôi CV', () => {
    const c = loadConfig({ ...ENV, CORS_ALLOWED_ORIGINS: 'https://a.vn, https://b.vn', CV_ALLOWED_EXTENSIONS: '.PDF;docx' });
    expect(c.CORS_ALLOWED_ORIGINS).toEqual(['https://a.vn', 'https://b.vn']);
    expect(c.CV_ALLOWED_EXTENSIONS).toEqual(['pdf', 'docx']);
  });

  it('từ chối đuôi CV BE không kiểm được', () => {
    expect(() => loadConfig({ ...ENV, CV_ALLOWED_EXTENSIONS: 'pdf;exe' })).toThrowError(/CV_ALLOWED_EXTENSIONS/);
  });
});

describe('parseApplicationForm', () => {
  const base = { name: ' Nguyễn   Văn A ', email: 'UV01@Example.com', phone: '+84 (90) 123-4567', job_id: '5353' };

  it('chuẩn hoá họ tên, email, SĐT; bỏ qua giới tính', () => {
    const f = parseApplicationForm({ ...base, gender: '1' });
    expect(f).toMatchObject({ name: 'Nguyễn Văn A', email: 'uv01@example.com', phone: '+84901234567', jobId: '5353', consent: false });
    expect(JSON.stringify(f)).not.toContain('gender');
  });

  it('trường gửi hai lần thì lấy giá trị đầu', () => {
    expect(parseApplicationForm({ ...base, job_id: ['111', '222'] }).jobId).toBe('111');
  });

  it('nhận các cách ghi đồng ý', () => {
    for (const v of ['1', 'TRUE', 'on', 'agree']) expect(parseApplicationForm({ ...base, consent_response: v }).consent).toBe(true);
    expect(parseApplicationForm({ ...base, consent_response: '0' }).consent).toBe(false);
  });

  it('mã job lạ bị từ chối', () => {
    expect(() => parseApplicationForm({ ...base, job_id: '../x' })).toThrowError();
  });
});

describe('tiện ích', () => {
  it('cleanCell giống lamSachO_', () => {
    expect(cleanCell('=1+1')).toBe("'=1+1");
    expect(cleanCell('@x')).toBe("'@x");
    expect(cleanCell('-5')).toBe("'-5");
    expect(cleanCell('a\r\nb')).toBe('a b');
    expect(String(cleanCell('x'.repeat(600))).length).toBe(500);
    expect(cleanCell(true)).toBe(true);
  });

  it('cleanFileName bỏ đường dẫn và ký tự điều khiển', () => {
    expect(cleanFileName('C:\\fakepath\\CV\u0000 A.pdf')).toBe('CV A.pdf');
    expect(cleanFileName('../../etc/passwd')).toBe('passwd');
    expect(cleanFileName('')).toBe('cv');
  });

  it('mã đơn và thời điểm theo giờ Việt Nam', () => {
    const d = new Date('2026-12-31T18:30:00Z'); // 01:30 ngày 01/01/2027 giờ VN
    expect(vnTimestamp(d)).toBe('2027-01-01 01:30:00');
    expect(newApplicationId(d, () => 'A1B2')).toBe('WEB270101013000A1B2');
    expect(newApplicationId(new Date())).toMatch(/^WEB\d{12}[0-9A-F]{4}$/);
  });

  it('a1 bọc tên tab', () => {
    expect(a1("tab của TA's", 'A1')).toBe("'tab của TA''s'!A1");
  });
});
