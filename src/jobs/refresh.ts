import { createHash, timingSafeEqual } from 'node:crypto';
import { AppError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { JobCatalog } from './catalog.js';

export interface JobsRefreshOptions {
  /** Khoá của lệnh làm mới (header x-refresh-secret); trống = lệnh không tồn tại. */
  secret: string;
  /** Khoảng nghỉ tối thiểu giữa hai lần đọc Google thật; gọi sớm hơn nhận 429. */
  minIntervalMs: number;
  /** FE nhận yêu cầu làm mới sau khi BE làm mới xong; trống một trong hai (địa chỉ, khoá) = bỏ qua bước này. */
  feUrl: string;
  feSecret: string;
  /** Hạn chờ FE (mặc định 3000 ms). */
  feTimeoutMs?: number;
  fetch?: typeof fetch;
  now?: () => Date;
}

export type RefreshOutcome = { kind: 'done' } | { kind: 'too_soon'; retryAfterSeconds: number };

export interface JobsRefresher {
  /** Khoá gửi lên có đúng không (so sánh thời gian không đổi). */
  authorized(given: string | undefined): boolean;
  /** Làm mới thật, gộp lệnh cùng lúc và giữ khoảng nghỉ; Google lỗi thì ném UPSTREAM_FAILED. */
  run(): Promise<RefreshOutcome>;
}

const FE_TIMEOUT_MS = 3000;

/** So khoá bằng băm SHA-256 của hai bên để độ dài và nội dung khoá gửi lên không lộ qua thời gian so sánh. */
function sameSecret(given: string | undefined, expected: string): boolean {
  const a = createHash('sha256').update(given ?? '').digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Lệnh làm mới danh sách tin: một lượt đọc Google tại một thời điểm (lệnh tới lúc đang đọc dùng chung kết quả), và sau
 * mỗi lượt đọc có khoảng nghỉ tối thiểu để gọi dồn dập không đốt hạn mức Google. Đọc xong thì báo FE làm mới (nếu có
 * cấu hình); FE lỗi chỉ ghi cảnh báo, không làm lệnh lỗi.
 */
export function jobsRefresher(catalog: JobCatalog, options: JobsRefreshOptions, logger: Logger): JobsRefresher {
  const now = options.now ?? (() => new Date());
  const send = options.fetch ?? fetch;
  let inflight: Promise<void> | undefined;
  let lastReadAt: number | undefined;

  async function notifyFrontend(): Promise<void> {
    if (!options.feUrl || !options.feSecret) return;
    try {
      const res = await send(options.feUrl, {
        method: 'POST',
        headers: { 'x-revalidate-secret': options.feSecret },
        signal: AbortSignal.timeout(options.feTimeoutMs ?? FE_TIMEOUT_MS),
        redirect: 'manual', // không theo chuyển hướng: không gửi khoá sang địa chỉ khác
      });
      void res.body?.cancel().catch(() => undefined);
      if (!res.ok) logger.warn('jobs_fe_revalidate_failed', { status: res.status });
    } catch (err) {
      // Chỉ ghi loại lỗi: không ghi địa chỉ hay khoá.
      logger.warn('jobs_fe_revalidate_failed', { reason: err instanceof Error ? err.name : 'unknown' });
    }
  }

  async function readAndNotify(): Promise<void> {
    try {
      await catalog.reload();
    } catch (err) {
      throw err instanceof AppError ? err : new AppError('UPSTREAM_FAILED', { cause: err });
    } finally {
      lastReadAt = now().getTime();
    }
    await notifyFrontend();
  }

  return {
    authorized: (given) => sameSecret(given, options.secret),

    async run() {
      if (inflight) {
        await inflight;
        return { kind: 'done' };
      }
      if (lastReadAt !== undefined) {
        const waitMs = options.minIntervalMs - (now().getTime() - lastReadAt);
        if (waitMs > 0) return { kind: 'too_soon', retryAfterSeconds: Math.ceil(waitMs / 1000) };
      }
      const running = readAndNotify().finally(() => {
        inflight = undefined;
      });
      inflight = running;
      await running;
      return { kind: 'done' };
    },
  };
}
