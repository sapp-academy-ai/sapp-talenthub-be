import { applicationService } from './applications/service.js';
import { intakeSheet } from './applications/intake-sheet.js';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { googleClient } from './google/client.js';
import { drive } from './google/drive.js';
import { sheets } from './google/sheets.js';
import { logger } from './logger.js';

const config = loadConfig();

const google = googleClient({
  clientId: config.GOOGLE_OAUTH_CLIENT_ID,
  clientSecret: config.GOOGLE_OAUTH_CLIENT_SECRET,
  refreshToken: config.GOOGLE_OAUTH_REFRESH_TOKEN,
  timeoutMs: config.GOOGLE_TIMEOUT_MS,
});
const sheetsApi = sheets(google);

const service = applicationService({
  drive: drive(google),
  sheets: sheetsApi,
  intake: intakeSheet(sheetsApi, config.ATS_DATA_SPREADSHEET_ID, config.ATS_INTAKE_SHEET_NAME),
  logger,
  spreadsheetId: config.ATS_DATA_SPREADSHEET_ID,
  intakeSheetName: config.ATS_INTAKE_SHEET_NAME,
  logSheetName: config.ATS_LOG_SHEET_NAME,
  cvFolderId: config.CV_APPLY_FOLDER_ID,
});

const app = createApp({
  service,
  cvMaxBytes: config.CV_MAX_SIZE_MB * 1024 * 1024,
  cvExtensions: config.CV_ALLOWED_EXTENSIONS,
  corsOrigins: config.CORS_ALLOWED_ORIGINS,
  trustProxy: config.TRUST_PROXY,
  logger,
});

const server = app.listen(config.PORT, () => {
  logger.info('server_started', { port: config.PORT, intakeSheet: config.ATS_INTAKE_SHEET_NAME });
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    logger.info('server_stopping', { signal });
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
