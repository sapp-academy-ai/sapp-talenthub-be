import { applicationService } from '../src/applications/service.js';
import { intakeSheet } from '../src/applications/intake-sheet.js';
import { createApp } from '../src/app.js';
import { googleClient } from '../src/google/client.js';
import { drive } from '../src/google/drive.js';
import { sheets } from '../src/google/sheets.js';
import { silentLogger, type Logger } from '../src/logger.js';
import { fakeGoogle } from './fake-google.js';

export const SPREADSHEET_ID = 'ss-test';
export const FOLDER_ID = 'folder-03-cv-apply';

/** PDF tối thiểu (chỉ cần đúng dấu hiệu đầu file). */
export const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

/** Dữ liệu giả rõ ràng, không phải người thật. */
export const VALID_FIELDS = {
  name: 'Nguyễn Văn A',
  email: 'UV01@Example.com',
  phone: '0901 234 567',
  gender: '1',
  job_id: '5353',
  job_title: 'B2B Business Consultant Specialist',
  utm_source: 'facebook',
  consent_response: 'agree',
  captcha: 'abc',
  csrf_token: 'xyz',
};

export function setup(opts: { tabs?: Record<string, string[][]>; logSheetName?: string; corsOrigins?: string[]; logger?: Logger } = {}) {
  const g = fakeGoogle(opts.tabs ?? { nhat_ky: [['thoi_diem', 'nguoi_hoac_agent', 'hanh_dong', 'doi_tuong', 'ma_doi_tuong', 'chi_tiet']] });
  const client = googleClient({ clientId: 'cid', clientSecret: 'secret', refreshToken: 'rt', fetch: g.fetch });
  const sheetsApi = sheets(client);
  const service = applicationService({
    drive: drive(client),
    sheets: sheetsApi,
    intake: intakeSheet(sheetsApi, SPREADSHEET_ID, 'ung_tuyen_website'),
    logger: opts.logger ?? silentLogger,
    spreadsheetId: SPREADSHEET_ID,
    intakeSheetName: 'ung_tuyen_website',
    logSheetName: opts.logSheetName ?? 'nhat_ky',
    cvFolderId: FOLDER_ID,
    now: () => new Date('2026-12-20T03:04:05Z'), // 10:04:05 giờ VN
    newId: () => 'WEB261220100405ABCD',
  });
  const app = createApp({
    service,
    cvMaxBytes: 1024 * 1024,
    cvExtensions: ['pdf', 'doc', 'docx'],
    corsOrigins: opts.corsOrigins ?? ['https://careers.example.com'],
    trustProxy: 0,
    logger: opts.logger ?? silentLogger,
  });
  return { app, google: g };
}
