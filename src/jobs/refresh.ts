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
  /** Làm mới thật, gộp lệnh cùng lúc vào một lượt nối đuôi và giữ khoảng nghỉ; Google lỗi thì ném UPSTREAM_FAILED. */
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
 * Lệnh làm mới danh sách tin: một lượt đọc Google tại một thời điểm. Lệnh tới lúc đang đọc chờ một lượt nối đuôi chung,
 * vì lượt đang chạy có thể đã chụp Sheet trước thay đổi của lệnh đó. Mọi lượt đọc thật bắt đầu cách lúc lượt trước KẾT THÚC
 * ít nhất `minIntervalMs` (lượt nối đuôi chờ hết khoảng nghỉ rồi mới đọc, người gọi chờ nó và nhận 200); lệnh tới lúc rảnh
 * mà còn trong khoảng nghỉ nhận 429 và được hẹn một lượt đọc khi hết khoảng nghỉ, để không ai phải gọi lại. Đọc xong thì báo FE làm mới (nếu có cấu hình); FE lỗi chỉ ghi cảnh báo, không làm lệnh lỗi.
 */
export function jobsRefresher(catalog: JobCatalog, options: JobsRefreshOptions, logger: Logger): JobsRefresher {
  const now = options.now ?? (() => new Date());
  const send = options.fetch ?? fetch;
  let inflight: Promise<void> | undefined;
  let scheduled: Promise<void> | undefined;
  let wake: (() => void) | undefined;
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
    return Math.max(0, options.minIntervalMs - (now().getTime() - lastReadAt));
  }

  /**
   * Yêu cầu một lượt đọc mà Sheet được chụp SAU lúc gọi, không bao giờ bắt đầu sớm hơn khoảng nghỉ. Chỉ có một lượt hẹn tại
   * một thời điểm; mọi người gọi trong lúc nó chưa bắt đầu dùng chung nó. Lượt hẹn chờ lượt đang chạy (nếu có, vì nó có thể
   * đã chụp Sheet trước thay đổi của người gọi) xong, rồi chờ hết khoảng nghỉ, rồi mới đọc. Lỗi của lượt trước không lan sang.
   */
  function schedule(): Promise<void> {
    if (scheduled) return scheduled;
    const next: Promise<void> = (async () => {
      await null; // luôn bất đồng bộ, để `scheduled = next` bên dưới chạy trước khi thân hàm xoá nó
      if (inflight) await inflight.catch(() => undefined);
      const waitMs = msUntilAllowed();
      if (waitMs > 0) {
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, waitMs);
          t.unref(); // timer không giữ tiến trình sống
          wake = () => {
            clearTimeout(t);
            resolve();
          };
        });
      }
      wake = undefined;
      scheduled = undefined;
      return start();
    })();
    scheduled = next;
    return next;
  }

  return {
    authorized: (given) => sameSecret(given, options.secret),

    async run() {
      if (inflight) {
        // Lượt đang chạy có thể đã chụp Sheet trước thay đổi của lệnh này: chờ lượt hẹn kế tiếp (tối đa phần còn lại của
        // lượt đang chạy + khoảng nghỉ + một lượt đọc).
        await schedule();
        return { kind: 'done' };
      }
      const waitMs = msUntilAllowed();
      if (scheduled) {
        if (waitMs > 0) return { kind: 'too_soon', retryAfterSeconds: Math.ceil(waitMs / 1000) }; // lượt hẹn sẽ phủ lệnh này
        wake?.(); // khoảng nghỉ vừa hết, timer chưa kịp nổ: lệnh gọi lại gộp vào đúng lượt đó, không đọc thêm lượt nữa
        await scheduled;
        return { kind: 'done' };
      }
      if (waitMs > 0) {
        // Lệnh bị 429 vẫn phải có hiệu lực: hẹn một lượt đọc khi hết khoảng nghỉ (nhiều lệnh 429 dùng chung một lượt).
        schedule().catch(() => undefined); // lỗi đã ghi log ở catalog; không có ai chờ để nhận
        return { kind: 'too_soon', retryAfterSeconds: Math.ceil(waitMs / 1000) };
      }
      await start();
      return { kind: 'done' };
    },
  };
}
