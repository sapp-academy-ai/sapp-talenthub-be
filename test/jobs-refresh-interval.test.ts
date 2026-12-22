import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobCatalog } from '../src/jobs/catalog.js';
import { jobsRefresher, type RefreshOutcome } from '../src/jobs/refresh.js';
import type { Logger } from '../src/logger.js';

/**
 * Spec kb/specs/2026-12-22-an-tin-dong-tuc-thi.md, tiêu chí 3: mọi lượt đọc Google thật bắt đầu cách lúc lượt trước KẾT THÚC
 * ít nhất JOBS_REFRESH_MIN_INTERVAL_SECONDS. Đồng hồ giả: không ngủ thật, kết quả xác định.
 */
const quiet: Logger = { info: () => undefined, warn: () => undefined, error: () => undefined };
const SECRET = 'S3cret-khoa-lam-moi';
const READ_MS = 100;
const INTERVAL = 1000;

describe('lệnh làm mới giữ khoảng nghỉ cho cả lượt đọc nối đuôi và lượt hẹn sau 429', () => {
  let skew = 0; // đẩy "đồng hồ nghiệp vụ" đi trước timer để dựng đúng khoảnh khắc timer nổ trễ
  let starts: number[];
  let feCalls: number;
  let t0: number;

  beforeEach(() => {
    vi.useFakeTimers();
    t0 = Date.now();
    skew = 0;
    starts = [];
    feCalls = 0;
  });
  afterEach(() => vi.useRealTimers());

  function build() {
    const catalog = {
      reload: async () => {
        starts.push(Date.now() - t0);
        await new Promise((r) => setTimeout(r, READ_MS));
      },
    } as unknown as JobCatalog;
    const fetchStub: typeof fetch = async () => (feCalls++, new Response('{}'));
    return jobsRefresher(
      catalog,
      { secret: SECRET, minIntervalMs: INTERVAL, feUrl: 'https://fe.example/x', feSecret: 'fe', fetch: fetchStub, now: () => new Date(Date.now() + skew) },
      quiet,
    );
  }

  const gaps = () => starts.slice(1).map((s, i) => s - starts[i]!);

  it('N1: dòng lệnh đều đặn mỗi 60 ms suốt 2 giây (nghỉ 1000 ms, đọc 100 ms) → đúng 3 lượt đọc, hai lượt liền nhau cách ≥ 1000 ms, FE gọi 3 lần', async () => {
    const r = build();
    const outcomes: (RefreshOutcome['kind'] | 'error')[] = [];
    for (let i = 0; i < 34; i++) {
      void r.run().then(
        (o) => outcomes.push(o.kind),
        () => outcomes.push('error'),
      );
      await vi.advanceTimersByTimeAsync(60);
    }
    await vi.advanceTimersByTimeAsync(5000);
    expect(starts).toEqual([0, 1100, 2200]);
    expect(Math.min(...gaps())).toBeGreaterThanOrEqual(INTERVAL);
    expect(feCalls).toBe(3);
    expect(outcomes).toHaveLength(34);
    expect(outcomes).not.toContain('error');
    expect(outcomes.filter((o) => o === 'done')).toHaveLength(3); // lệnh đầu + một lệnh vào lượt 1100 + một lệnh vào lượt 2200
    expect(outcomes.filter((o) => o === 'too_soon')).toHaveLength(31);
  });

  it('N1: một lệnh tới lúc lượt đọc đang chạy chờ lượt nối đuôi qua hết khoảng nghỉ rồi mới nhận 200, không bị 429', async () => {
    const r = build();
    const first = r.run();
    await vi.advanceTimersByTimeAsync(50); // lượt 1 đang đọc
    let second: RefreshOutcome | undefined;
    void r.run().then((o) => (second = o));
    await vi.advanceTimersByTimeAsync(1000); // t=1050: lượt 1 xong từ 100, khoảng nghỉ chưa hết (1100)
    expect(second).toBeUndefined();
    expect(starts).toEqual([0]);
    await vi.advanceTimersByTimeAsync(300); // t=1350: lượt nối đuôi bắt đầu 1100, xong 1200
    expect(second).toEqual({ kind: 'done' });
    expect(starts).toEqual([0, 1100]);
    expect(await first).toEqual({ kind: 'done' });
  });

  it('N2: 429 rồi gọi lại đúng lúc hết khoảng nghỉ (timer nổ trễ một nhịp) → MỘT lượt đọc cho cả hai, không hai lượt sát nhau', async () => {
    const r = build();
    const first = r.run();
    await vi.advanceTimersByTimeAsync(READ_MS);
    await first;
    await vi.advanceTimersByTimeAsync(200); // t=300
    expect(await r.run()).toEqual({ kind: 'too_soon', retryAfterSeconds: 1 });
    await vi.advanceTimersByTimeAsync(799); // t=1099 (lượt 1 xong lúc 100 → hết khoảng nghỉ lúc 1100)
    skew = 1; // máy khách đã tới đúng 1100, timer chưa kịp nổ
    let retry: RefreshOutcome | undefined;
    void r.run().then((o) => (retry = o));
    await vi.advanceTimersByTimeAsync(5000);
    expect(retry).toEqual({ kind: 'done' });
    expect(starts).toEqual([0, 1099]); // đúng hai lượt; lượt hai bắt đầu lúc máy khách tới (đồng hồ timer 1099 = đồng hồ nghiệp vụ 1100)
  });

  it('N2: gọi lại sau khi lượt hẹn đã bắt đầu → lượt thứ ba chỉ bắt đầu sau khi hết khoảng nghỉ của lượt hẹn (không sát nhau)', async () => {
    const r = build();
    const first = r.run();
    await vi.advanceTimersByTimeAsync(READ_MS);
    await first;
    await vi.advanceTimersByTimeAsync(200); // t=300
    expect((await r.run()).kind).toBe('too_soon');
    await vi.advanceTimersByTimeAsync(850); // t=1150: lượt hẹn bắt đầu 1100, đang đọc
    let retry: RefreshOutcome | undefined;
    void r.run().then((o) => (retry = o));
    await vi.advanceTimersByTimeAsync(5000);
    expect(retry).toEqual({ kind: 'done' });
    expect(starts).toEqual([0, 1100, 2200]);
    expect(Math.min(...gaps())).toBeGreaterThanOrEqual(INTERVAL);
  });

  it('N1: lượt đọc lỗi vẫn tính khoảng nghỉ; lệnh chờ lượt nối đuôi nhận lỗi của chính lượt nối đuôi, không phải của lượt trước', async () => {
    let n = 0;
    const catalog = {
      reload: async () => {
        starts.push(Date.now() - t0);
        await new Promise((r) => setTimeout(r, READ_MS));
        if (++n === 1) throw new Error('google 500');
      },
    } as unknown as JobCatalog;
    const r = jobsRefresher(catalog, { secret: SECRET, minIntervalMs: INTERVAL, feUrl: '', feSecret: '', now: () => new Date(Date.now()) }, quiet);
    const first = r.run().then(
      () => 'ok',
      (e: { code?: string }) => e.code,
    );
    await vi.advanceTimersByTimeAsync(50);
    const second = r.run().then(
      () => 'ok',
      (e: { code?: string }) => e.code,
    );
    await vi.advanceTimersByTimeAsync(5000);
    expect(await first).toBe('UPSTREAM_FAILED');
    expect(await second).toBe('ok');
    expect(starts).toEqual([0, 1100]);
  });
});
