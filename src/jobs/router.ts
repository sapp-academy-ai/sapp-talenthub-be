import { Router } from 'express';
import { AppError } from '../errors.js';
import type { JobCatalog } from './catalog.js';
import { JOB_ID } from './text.js';

/** Trình duyệt và CDN được giữ câu trả lời 60 giây (hợp đồng API). */
const CACHE = 'public, max-age=60';

/** GET /api/jobs, GET /api/jobs/:id — công khai, chỉ đọc. Hợp đồng: kb/decisions/2026-12-21-hop-dong-api-tin-tuyen-dung.md */
export function jobsRouter(catalog: JobCatalog): Router {
  const router = Router();

  router.get('/api/jobs', async (_req, res) => {
    const data = await catalog.list();
    res.set('cache-control', CACHE).json({ ok: true, data });
  });

  router.get('/api/jobs/:id', async (req, res) => {
    const id = req.params.id;
    // Mã sai dạng: 404 ngay, không tra cứu. Tin không hiện và mã không có trả cùng một 404 (không lộ tin có tồn tại).
    if (!JOB_ID.test(id)) throw new AppError('NOT_FOUND', { detail: 'job id format' });
    const found = await catalog.detail(id);
    if (!found) throw new AppError('NOT_FOUND', { detail: 'job not visible' });
    res.set('cache-control', CACHE).json({ ok: true, data: found });
  });

  return router;
}
