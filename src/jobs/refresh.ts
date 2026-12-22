import { createHash, timingSafeEqual } from 'node:crypto';
import { AppError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { JobCatalog } from './catalog.js';

export interface JobsRefreshOptions {
  /** Khoá của lệnh làm mới (header x-refresh-secret); trống = lệnh không tồn tại. */
  secret: string;
  /** Khoảng nghỉ tối thiểu giữa hai lần đọc Google thật; gọi sớm hơn được hẹn một lượt đọc chung và nhận 202. */
  minIntervalMs: number;
  /** FE nhận yêu cầu làm mới sau khi BE làm mới xong; trống một trong hai (địa chỉ, khoá) = bỏ qua bước này. */
  feUrl: string;
  feSecret: string;
  /** Hạn chờ FE (mặc định 3000 ms). */
  feTimeoutMs?: number;
  fetch?: typeof fetch;
  now?: () => Date;
}

export type RefreshOutcome = { kind: 'done' } | { kind: 'accepted' };

export interface JobsRefresher {
  /** Khoá gửi lên có đúng không (so sánh thời gian không đổi). */
  authorized(given: string | undefined): boolean;
  /** Đọc ngay khi được (done; Google lỗi thì ném UPSTREAM_FAILED); không thì hẹn MỘT lượt đọc chung và trả accepted ngay, không chờ. */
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
 * Lệnh làm mới danh sách tin: một lượt đọc Google tại một thời điểm, mọi lượt bắt đầu cách lúc lượt trước KẾT THÚC ít nhất
 * `minIntervalMs`. Lệnh tới lúc rảnh (không đọc, không hẹn, đã qua khoảng nghỉ) đọc ngay và nhận done/lỗi. Mọi lệnh khác
 * (đang đọc, còn trong khoảng nghỉ, hoặc đã có lượt hẹn) dùng chung MỘT lượt hẹn bắt đầu sau khi lượt đang chạy xong và hết
 * khoảng nghỉ, và nhận accepted ngay, không chờ: lượt hẹn bắt đầu sau lệnh nên không mất thay đổi. Lượt hẹn lỗi chỉ ghi
 * cảnh báo, vẫn tính khoảng nghỉ. Đọc xong thì báo FE làm mới (nếu có cấu hình); FE lỗi chỉ ghi cảnh báo.
 */
export function jobsRefresher(catalog: JobCatalog, options: JobsRefreshOptions, logger: Logger): JobsRefresher {
  const now = options.now ?? (() => new Date());
  const send = options.fetch ?? fetch;
  let inflight: Promise<void> | undefined;
  let scheduled = false;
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

  /** Bắt đầu một lượt đọc thật ngay. */
  function start(): Promise<void> {
    const running: Promise<void> = readAndNotify().finally(() => {
      if (inflight === running) inflight = undefined;
    });
    inflight = running;
    return running;
  }

  /** Còn bao lâu nữa mới được bắt đầu lượt đọc thật kế tiếp (0 = được ngay). Khoảng nghỉ tính từ lúc lượt đọc trước KẾT THÚC. */
  function msUntilAllowed(): number {
    if (lastReadAt === undefined) return 0;
    const at = now().getTime();
    // Đồng hồ hệ thống lùi (NTP, VM tỉnh lại): lấy mốc lại từ bây giờ, để khoảng chờ không dài quá một khoảng nghỉ.
    if (at < lastReadAt) lastReadAt = at;
    return Math.max(0, options.minIntervalMs - (at - lastReadAt));
  }

  /**
   * Bảo đảm có đúng một lượt hẹn: nó chờ lượt đang chạy (đã chụp Sheet trước thay đổi của người gọi) xong, rồi chờ hết khoảng
   * nghỉ, rồi mới đọc. Không ai chờ nó; lỗi chỉ ghi cảnh báo.
   */
  function ensureScheduled(): void {
    if (scheduled) return;
    scheduled = true;
    void (async () => {
      await null;
      for (;;) {
        if (inflight) {
          await inflight.catch(() => undefined);
          continue;
        }
        const waitMs = msUntilAllowed();
        if (waitMs <= 0) break;
        await new Promise<void>((resolve) => {
          setTimeout(resolve, waitMs).unref(); // timer không giữ tiến trình sống
        });
      }
      scheduled = false; // từ đây lệnh mới được hẹn lượt kế (lượt này đã chốt thời điểm đọc)
      try {
        await start();
      } catch (err) {
        logger.warn('jobs_refresh_scheduled_failed', { reason: err instanceof Error ? err.name : 'unknown' });
      }
    })();
  }

  return {
    authorized: (given) => sameSecret(given, options.secret),

    async run() {
      if (!inflight && !scheduled && msUntilAllowed() === 0) {
        await start();
        return { kind: 'done' };
      }
      ensureScheduled();
      return { kind: 'accepted' };
    },
  };
}
