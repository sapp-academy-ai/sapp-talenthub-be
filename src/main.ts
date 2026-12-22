import { applicationService } from './applications/service.js';
import { intakeSheet } from './applications/intake-sheet.js';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { googleClient } from './google/client.js';
import { drive } from './google/drive.js';
import { jobCatalog } from './jobs/catalog.js';
import { sheets } from './google/sheets.js';
import { logger } from './logger.js';

const config = loadConfig(process.env, (message) => logger.warn('config_adjusted', { detail: message }));

const google = googleClient({
  clientId: config.GOOGLE_OAUTH_CLIENT_ID,
  clientSecret: config.GOOGLE_OAUTH_CLIENT_SECRET,
  refreshToken: config.GOOGLE_OAUTH_REFRESH_TOKEN,
  timeoutMs: config.GOOGLE_TIMEOUT_MS,
});
const sheetsApi = sheets(google);
const driveApi = drive(google, undefined, (event, fields) => logger.error(event, fields));

const jobs = jobCatalog({
  sheets: sheetsApi,
  drive: driveApi,
  spreadsheetId: config.ATS_DATA_SPREADSHEET_ID,
  talentHubSheet: config.JOBS_TALENTHUB_SHEET_NAME || null,
  baseSheet: config.JOBS_BASE_SHEET_NAME || null,
  ttlMs: config.JOBS_CACHE_SECONDS * 1000,
  maxAgeMs: config.JOBS_CACHE_MAX_AGE_SECONDS * 1000,
  waitMs: config.JOBS_REFRESH_WAIT_SECONDS * 1000,
  logger,
});

const service = applicationService({
  drive: driveApi,
  sheets: sheetsApi,
  intake: intakeSheet(sheetsApi, config.ATS_DATA_SPREADSHEET_ID, config.ATS_INTAKE_SHEET_NAME),
  logger,
  spreadsheetId: config.ATS_DATA_SPREADSHEET_ID,
  intakeSheetName: config.ATS_INTAKE_SHEET_NAME,
  logSheetName: config.ATS_LOG_SHEET_NAME,
  cvFolderId: config.CV_APPLY_FOLDER_ID,
  jobSheet: config.JOBS_TALENTHUB_SHEET_NAME || 'job',
  jobs,
  rejectUnknownJob: config.APPLICATIONS_REJECT_UNKNOWN_JOB,
});

const app = createApp({
  service,
  cvMaxBytes: config.CV_MAX_SIZE_MB * 1024 * 1024,
  cvExtensions: config.CV_ALLOWED_EXTENSIONS,
  corsOrigins: config.CORS_ALLOWED_ORIGINS,
  trustProxy: config.TRUST_PROXY,
  logger,
  jobs,
  jobsRefresh: {
    secret: config.JOBS_REFRESH_SECRET,
    minIntervalMs: config.JOBS_REFRESH_MIN_INTERVAL_SECONDS * 1000,
    feUrl: config.JOBS_FE_REVALIDATE_URL,
    feSecret: config.JOBS_FE_REVALIDATE_SECRET,
  },
});

const server = app.listen(config.PORT, () => {
  logger.info('server_started', {
    port: config.PORT,
    intakeSheet: config.ATS_INTAKE_SHEET_NAME,
    jobsTalentHub: config.JOBS_TALENTHUB_SHEET_NAME || 'off',
    jobsBase: config.JOBS_BASE_SHEET_NAME || 'off',
    rejectUnknownJob: config.APPLICATIONS_REJECT_UNKNOWN_JOB,
    jobsRefreshRoute: config.JOBS_REFRESH_SECRET ? 'on' : 'off',
    jobsFeRevalidate: config.JOBS_FE_REVALIDATE_URL && config.JOBS_FE_REVALIDATE_SECRET ? 'on' : 'off',
  });
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    logger.info('server_stopping', { signal });
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
