import { Router } from 'express';
import { AppError } from '../errors.js';
import type { JobCatalog } from './catalog.js';
import type { JobsRefresher } from './refresh.js';
import { JOB_ID } from './text.js';

/** Trình duyệt và CDN được giữ câu trả lời 60 giây (hợp đồng API). */
const CACHE = 'public, max-age=60';

/**
 * POST /api/jobs/refresh — máy chủ gọi máy chủ. Router riêng, phải gắn TRƯỚC middleware CORS: Express tự trả OPTIONS cho
 * đường này (không header CORS), nên không bao giờ có access-control-allow-origin, và khớp đường theo đúng luật của Express
 * (không phân biệt hoa thường, dấu / cuối) thay vì so chuỗi riêng. Chỉ gắn khi đã cấu hình khoá; không thì đường này 404.
 */
export function jobsRefreshRouter(refresher: JobsRefresher): Router {
  const router = Router();
  router.post('/api/jobs/refresh', async (req, res) => {
    res.set('cache-control', 'no-store');
    if (!refresher.authorized(req.get('x-refresh-secret'))) throw new AppError('UNAUTHORIZED', { detail: 'refresh secret' });
    const outcome = await refresher.run();
    if (outcome.kind === 'too_soon') {
      res.set('retry-after', String(outcome.retryAfterSeconds));
      throw new AppError('RATE_LIMITED', { detail: 'refresh too soon' });
    }
    res.json({ ok: true });
  });
  return router;
}

/**
 * GET /api/jobs, GET /api/jobs/:id — công khai, chỉ đọc. Hợp đồng: kb/decisions/2026-12-21-hop-dong-api-tin-tuyen-dung.md
 */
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
