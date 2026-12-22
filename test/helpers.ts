import { applicationService } from '../src/applications/service.js';
import { intakeSheet } from '../src/applications/intake-sheet.js';
import { createApp } from '../src/app.js';
import { googleClient } from '../src/google/client.js';
import { jobCatalog, type JobCatalog } from '../src/jobs/catalog.js';
import { drive } from '../src/google/drive.js';
import { sheets } from '../src/google/sheets.js';
import { silentLogger, type Logger } from '../src/logger.js';
import { fakeGoogle, type FakeGoogleState } from './fake-google.js';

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

export interface JobsOptions {
  /** Đồng hồ của danh sách tin (mặc định 2026-12-21 10:00 giờ VN). */
  now?: () => Date;
  ttlMs?: number;
  /** Tuổi tối đa của bản tin (mặc định gấp đôi ttlMs). */
  maxAgeMs?: number;
  /** Hạn chờ đọc lại khi bản quá tuổi tối đa (mặc định 5000). */
  waitMs?: number;
  /** Bật POST /api/jobs/refresh. */
  refresh?: {
    secret: string;
    minIntervalMs?: number;
    feUrl?: string;
    feSecret?: string;
    feTimeoutMs?: number;
    fetch?: typeof fetch;
  };
  talentHubSheet?: string | null;
  baseSheet?: string | null;
  rejectUnknownJob?: boolean;
  jobLookupTimeoutMs?: number;
}

export const JOBS_NOW = new Date('2026-12-21T03:00:00Z'); // 10:00 giờ VN

const FOLDER_MIME = 'application/vnd.google-apps.folder';
/** File CV (bỏ thư mục năm, thư mục tin) theo thứ tự tải lên. */
export function cvFiles(state: FakeGoogleState) {
  return state.files.filter((f) => f.mimeType !== FOLDER_MIME && !f.id.startsWith('copy-'));
}
/** Đường dẫn thư mục của một file: tên các thư mục cha từ 03_CV_Apply xuống. */
export function folderPath(state: FakeGoogleState, fileId: string): string[] {
  const path: string[] = [];
  let parent = state.files.find((f) => f.id === fileId)?.parents[0];
  while (parent) {
    const p = state.files.find((f) => f.id === parent);
    if (!p) {
      path.unshift(parent);
      break;
    }
    path.unshift(p.name);
    parent = p.parents[0];
  }
  return path;
}

export function setup(
  opts: {
    tabs?: Record<string, unknown[][]>;
    docs?: Record<string, string>;
    logSheetName?: string;
    corsOrigins?: string[];
    logger?: Logger;
    /** Bật danh sách tin (GET /api/jobs) và đối chiếu khi nộp hồ sơ. */
    jobs?: JobsOptions;
    /** Đồng hồ của lượt nộp (mặc định 2026-12-20 10:04:05 giờ VN). */
    submitNow?: () => Date;
    newId?: () => string;
    cmsWriteBudgetMs?: number;
  } = {},
) {
  const scheduled: ((() => void) & { ms: number })[] = [];
  const g = fakeGoogle(opts.tabs ?? { nhat_ky: [['thoi_diem', 'nguoi_hoac_agent', 'hanh_dong', 'doi_tuong', 'ma_doi_tuong', 'chi_tiet']] }, opts.docs);
  const client = googleClient({ clientId: 'cid', clientSecret: 'secret', refreshToken: 'rt', fetch: g.fetch });
  const sheetsApi = sheets(client);
  const driveApi = drive(client);
  let jobs: JobCatalog | undefined;
  if (opts.jobs) {
    jobs = jobCatalog({
      sheets: sheetsApi,
      drive: driveApi,
      spreadsheetId: SPREADSHEET_ID,
      talentHubSheet: opts.jobs.talentHubSheet === undefined ? 'job' : opts.jobs.talentHubSheet,
      baseSheet: opts.jobs.baseSheet === undefined ? 'tin_base' : opts.jobs.baseSheet,
      ttlMs: opts.jobs.ttlMs ?? 300_000,
      maxAgeMs: opts.jobs.maxAgeMs ?? (opts.jobs.ttlMs ?? 300_000) * 2,
      waitMs: opts.jobs.waitMs,
      logger: opts.logger ?? silentLogger,
      now: opts.jobs.now ?? (() => JOBS_NOW),
    });
  }
  const service = applicationService({
    drive: driveApi,
    sheets: sheetsApi,
    intake: intakeSheet(sheetsApi, SPREADSHEET_ID, 'ung_tuyen_website'),
    logger: opts.logger ?? silentLogger,
    spreadsheetId: SPREADSHEET_ID,
    intakeSheetName: 'ung_tuyen_website',
    logSheetName: opts.logSheetName ?? 'nhat_ky',
    cvFolderId: FOLDER_ID,
    jobs,
    rejectUnknownJob: opts.jobs?.rejectUnknownJob ?? false,
    jobLookupTimeoutMs: opts.jobs?.jobLookupTimeoutMs,
    now: opts.submitNow ?? (() => new Date('2026-12-20T03:04:05Z')), // 10:04:05 giờ VN
    newId: opts.newId ?? (() => 'WEB261220100405ABCD'),
    retryDelayMs: 0,
    cmsWriteBudgetMs: opts.cmsWriteBudgetMs,
    schedule: (fn, ms) => void scheduled.push(Object.assign(fn, { ms })),
  });
  const app = createApp({
    service,
    cvMaxBytes: 1024 * 1024,
    cvExtensions: ['pdf', 'doc', 'docx'],
    corsOrigins: opts.corsOrigins ?? ['https://careers.example.com'],
    trustProxy: 0,
    logger: opts.logger ?? silentLogger,
    jobs,
    jobsRefresh: opts.jobs?.refresh && {
      secret: opts.jobs.refresh.secret,
      minIntervalMs: opts.jobs.refresh.minIntervalMs ?? 10_000,
      feUrl: opts.jobs.refresh.feUrl ?? '',
      feSecret: opts.jobs.refresh.feSecret ?? '',
      feTimeoutMs: opts.jobs.refresh.feTimeoutMs,
      fetch: opts.jobs.refresh.fetch,
      now: opts.jobs.now ?? (() => JOBS_NOW),
    },
  });
  return { app, google: g, jobs, scheduled };
}
