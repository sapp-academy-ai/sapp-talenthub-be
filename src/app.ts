import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import multer from 'multer';
import { applicationsRouter, type ApplicationsRouterOptions } from './applications/router.js';
import { AppError, ERRORS } from './errors.js';
import type { JobCatalog } from './jobs/catalog.js';
import { jobsRefresher, type JobsRefreshOptions } from './jobs/refresh.js';
import { jobsRouter } from './jobs/router.js';
import type { Logger } from './logger.js';

export interface AppOptions extends ApplicationsRouterOptions {
  corsOrigins: string[];
  trustProxy: number;
  logger: Logger;
  /** Danh sách tin cho GET /api/jobs; không có thì không mở các đường dẫn này. */
  jobs?: JobCatalog;
  /** Lệnh làm mới POST /api/jobs/refresh; không có hay khoá trống thì không mở đường này. */
  jobsRefresh?: JobsRefreshOptions;
}

const REFRESH_PATH = '/api/jobs/refresh';

/** Đổi lỗi của multer (file quá lớn, quá nhiều trường…) sang mã lỗi của BE. */
function fromMulter(err: multer.MulterError): AppError {
  if (err.code === 'LIMIT_FILE_SIZE') return new AppError('CV_TOO_LARGE', { fields: { file: ERRORS.CV_TOO_LARGE.message } });
  if (err.code === 'LIMIT_UNEXPECTED_FILE') return new AppError('INVALID_INPUT', { fields: { file: 'Chỉ gửi một file CV ở trường "file".' } });
  return new AppError('INVALID_INPUT', { detail: `multer ${err.code}` });
}

/**
 * Lỗi 4xx do Express / body-parser ném (có `status`): là lỗi của yêu cầu, không phải lỗi máy chủ.
 * Đường dẫn mã hoá sai (`/api/jobs/%`, Express ném URIError khi giải mã tham số) → 404 như mã không có;
 * 4xx khác → INVALID_INPUT. Còn lại là lỗi thật của BE → INTERNAL.
 */
function fromHttpError(err: unknown): AppError {
  const status = (err as { status?: unknown })?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    if (err instanceof URIError || status === 404) return new AppError('NOT_FOUND', { detail: 'bad path encoding' });
    return new AppError('INVALID_INPUT', { detail: `http ${status}` });
  }
  return new AppError('INTERNAL', { cause: err });
}

export function createApp(options: AppOptions): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', options.trustProxy);

  const publicCors = cors({
    // Danh sách rỗng = không trả header CORS nào: trình duyệt ở domain khác sẽ bị chặn.
    origin: options.corsOrigins.length ? options.corsOrigins : false,
    methods: ['POST', 'GET', 'OPTIONS'],
    maxAge: 600,
  });
  // Lệnh làm mới chỉ cho máy chủ gọi máy chủ: không bao giờ trả header CORS, kể cả với origin được phép.
  app.use((req, res, next) => (req.path === REFRESH_PATH ? next() : publicCors(req, res, next)));

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });

  app.use(applicationsRouter(options));
  if (options.jobs) {
    const refresher = options.jobsRefresh?.secret ? jobsRefresher(options.jobs, options.jobsRefresh, options.logger) : undefined;
    app.use(jobsRouter(options.jobs, refresher));
  }

  app.use((_req, _res, next) => next(new AppError('NOT_FOUND')));

  const onError: ErrorRequestHandler = (err: unknown, req, res, next) => {
    if (res.headersSent) return next(err);
    const appErr =
      err instanceof AppError
        ? err
        : err instanceof multer.MulterError
          ? fromMulter(err)
          : (err as { type?: string })?.type === 'entity.too.large'
            ? new AppError('INVALID_INPUT', { detail: 'body too large' })
            : fromHttpError(err);

    // Chỉ ghi mã lỗi và lý do kỹ thuật; không ghi giá trị form hay tên file của ứng viên.
    const level = appErr.status >= 500 ? 'error' : 'warn';
    const cause = appErr.cause instanceof Error ? appErr.cause.name : undefined;
    options.logger[level]('request_failed', {
      method: req.method,
      path: req.path,
      code: appErr.code,
      detail: appErr.code === 'INTERNAL' ? (err instanceof Error ? err.name : 'unknown') : appErr.message,
      cause,
    });

    res.status(appErr.status).json({
      ok: false,
      error: { code: appErr.code, message: ERRORS[appErr.code].message, ...(appErr.fields ? { fields: appErr.fields } : {}) },
    });
  };
  app.use(onError);

  return app;
}
