import { Router } from 'express';
import multer from 'multer';
import type { CvExtension } from '../config.js';
import { AppError } from '../errors.js';
import { checkCv } from './cv.js';
import { parseApplicationForm } from './form.js';
import type { ApplicationService } from './service.js';

export interface ApplicationsRouterOptions {
  service: ApplicationService;
  cvMaxBytes: number;
  cvExtensions: readonly CvExtension[];
}

/** POST /api/applications — multipart/form-data từ form ứng tuyển của FE1, CV ở trường `file`. */
export function applicationsRouter({ service, cvMaxBytes, cvExtensions }: ApplicationsRouterOptions): Router {
  const upload = multer({
    storage: multer.memoryStorage(), // CV chỉ nằm trong bộ nhớ trong lúc xử lý, không ghi ra đĩa máy chủ
    defParamCharset: 'utf8', // tên file tiếng Việt
    limits: { fileSize: cvMaxBytes, files: 1, fields: 40, fieldSize: 10 * 1024, parts: 45 },
  });

  const router = Router();

  router.post('/api/applications', upload.single('file'), async (req, res) => {
    if (!req.is('multipart/form-data')) throw new AppError('INVALID_INPUT', { detail: 'not multipart' });
    const form = parseApplicationForm((req.body ?? {}) as Record<string, unknown>);
    const cv = checkCv(req.file, cvExtensions);
    const { applicationId } = await service.submit(form, cv);
    res.status(201).json({ ok: true, data: { applicationId } });
  });

  return router;
}
