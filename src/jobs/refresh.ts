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
 * Lệnh làm mới danh sách tin: một lượt đọc Google tại một thời điểm. Lệnh tới lúc đang đọc chờ một lượt nối đuôi chung
 * (một cụm lệnh tốn tối đa hai lượt đọc), vì lượt đang chạy có thể đã chụp Sheet trước thay đổi của lệnh đó. Sau mỗi
 * lượt có khoảng nghỉ tối thiểu; lệnh tới trong khoảng nghỉ nhận 429 và được hẹn một lượt đọc khi hết khoảng nghỉ, để
 * không ai phải gọi lại. Đọc xong thì báo FE làm mới (nếu có cấu hình); FE lỗi chỉ ghi cảnh báo, không làm lệnh lỗi.
 */
export function jobsRefresher(catalog: JobCatalog, options: JobsRefreshOptions, logger: Logger): JobsRefresher {
  const now = options.now ?? (() => new Date());
  const send = options.fetch ?? fetch;
  let inflight: Promise<void> | undefined;
  let trailing: Promise<void> | undefined;
  let timer: NodeJS.Timeout | undefined;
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

  /**
   * Yêu cầu một lượt đọc mà Sheet được chụp SAU lúc gọi. Không có lượt nào đang chạy: bắt đầu ngay. Đang có một lượt: nó có
   * thể đã chụp Sheet trước khi thay đổi của người gọi, nên chờ nó xong rồi đọc thêm đúng MỘT lượt nối đuôi; mọi người tới
   * trong lúc lượt đang chạy dùng chung lượt nối đuôi đó. Lỗi của lượt trước không lan sang lượt nối đuôi.
   */
  function readAfterNow(): Promise<void> {
    if (!inflight) return start();
    if (!trailing) {
      const previous = inflight;
      const next: Promise<void> = previous
        .then(
          () => undefined,
          () => undefined,
        )
        .then(() => {
          if (trailing === next) trailing = undefined;
          return start();
        });
      trailing = next;
    }
    return trailing;
  }

  /** Lệnh bị 429 vẫn phải có hiệu lực: hết khoảng nghỉ tự đọc một lượt (nhiều lệnh 429 gộp một lịch). Timer không giữ tiến trình sống. */
  function scheduleTrailingRead(waitMs: number): void {
    if (timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      readAfterNow().catch(() => undefined); // lỗi đã được ghi log ở catalog; không có ai chờ để nhận
    }, waitMs);
    timer.unref();
  }

  return {
    authorized: (given) => sameSecret(given, options.secret),

    async run() {
      if (!inflight && !trailing && lastReadAt !== undefined) {
        const waitMs = options.minIntervalMs - (now().getTime() - lastReadAt);
        if (waitMs > 0) {
          scheduleTrailingRead(waitMs);
          return { kind: 'too_soon', retryAfterSeconds: Math.ceil(waitMs / 1000) };
        }
      }
      await readAfterNow();
      return { kind: 'done' };
    },
  };
}
