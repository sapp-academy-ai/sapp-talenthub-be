import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobCatalog } from '../src/jobs/catalog.js';
import { jobsRefresher, type RefreshOutcome } from '../src/jobs/refresh.js';
import type { Logger } from '../src/logger.js';

/**
 * Spec kb/specs/2026-12-22-an-tin-dong-tuc-thi.md, tiêu chí 3: mọi lượt đọc Google thật bắt đầu cách lúc lượt trước KẾT THÚC
 * ít nhất JOBS_REFRESH_MIN_INTERVAL_SECONDS. Đồng hồ giả: không ngủ thật, kết quả xác định.
 */
const SECRET = 'S3cret-khoa-lam-moi';
const READ_MS = 100;
const INTERVAL = 1000;

describe('lệnh làm mới trả 202 ngay và hẹn một lượt đọc chung, giữ khoảng nghỉ giữa mọi lượt đọc', () => {
  let starts: number[];
  let feCalls: number;
  let t0: number;
  let warns: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    t0 = Date.now();
    starts = [];
    feCalls = 0;
    warns = [];
  });
  afterEach(() => vi.useRealTimers());

  const logger: Logger = { info: () => undefined, warn: (e) => void warns.push(e), error: () => undefined };

  function build(failReads: number[] = [], fe = true) {
    let n = 0;
    const catalog = {
      reload: async () => {
        starts.push(Date.now() - t0);
        await new Promise((r) => setTimeout(r, READ_MS));
        if (failReads.includes(++n)) throw new Error('google 500');
      },
    } as unknown as JobCatalog;
    const fetchStub: typeof fetch = async () => (feCalls++, new Response('{}'));
    return jobsRefresher(
      catalog,
      { secret: SECRET, minIntervalMs: INTERVAL, feUrl: fe ? 'https://fe.example/x' : '', feSecret: fe ? 'fe' : '', fetch: fetchStub, now: () => new Date(Date.now()) },
      logger,
    );
  }

  /** Gọi lệnh lúc rảnh và chạy đồng hồ qua lượt đọc (100 ms) để nhận kết quả. */
  async function readNow(r: ReturnType<typeof build>): Promise<RefreshOutcome> {
    const p = r.run();
    await vi.advanceTimersByTimeAsync(READ_MS);
    return p;
  }

  const gaps = () => starts.slice(1).map((s, i) => s - starts[i]!);

  it('N1: dòng lệnh mỗi 60 ms suốt 2 giây (nghỉ 1000, đọc 100) → đọc bắt đầu [0, 1100, 2200], 33 lệnh sau lệnh đầu đều 202, FE = số lượt đọc thành công, không lỗi', async () => {
    const r = build();
    const outcomes: string[] = [];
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
    expect(outcomes.filter((o) => o === 'accepted')).toHaveLength(33);
    expect(outcomes.filter((o) => o === 'done')).toHaveLength(1); // chỉ lệnh đầu đọc ngay
    expect(outcomes).not.toContain('error');
  });

  it('N1: lệnh tới lúc lượt đọc đang chạy nhận accepted ngay (0 ms), lượt hẹn bắt đầu đúng lúc lượt trước xong + khoảng nghỉ (1100)', async () => {
    const r = build();
    const first = r.run();
    await vi.advanceTimersByTimeAsync(50); // lượt 1 đang đọc
    const callAt = Date.now() - t0;
    let second: RefreshOutcome | undefined;
    let answeredAt = -1;
    void r.run().then((o) => ((second = o), (answeredAt = Date.now() - t0)));
    await vi.advanceTimersByTimeAsync(0);
    expect(second).toEqual({ kind: 'accepted' });
    expect(answeredAt).toBe(callAt);
    await vi.advanceTimersByTimeAsync(1049); // t=1099
    expect(starts).toEqual([0]);
    await vi.advanceTimersByTimeAsync(1); // t=1100
    expect(starts).toEqual([0, 1100]);
    expect(await first).toEqual({ kind: 'done' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(starts).toEqual([0, 1100]); // chỉ một lượt hẹn
    expect(feCalls).toBe(2);
  });

  it('N2: lệnh trong khoảng nghỉ (t=300) → accepted, đọc bắt đầu đúng 1100 (= lượt trước xong 100 + 1000); lệnh tới 1100 và 1150 khi lượt hẹn đang đọc → một lượt nữa ở 2200 (1200 + 1000)', async () => {
    const r = build();
    expect(await readNow(r)).toEqual({ kind: 'done' }); // đọc 0..100
    await vi.advanceTimersByTimeAsync(200); // t=300
    expect(await r.run()).toEqual({ kind: 'accepted' });
    expect(starts).toEqual([0]);
    await vi.advanceTimersByTimeAsync(850); // t=1150: lượt hẹn bắt đầu 1100, đang đọc
    expect(starts).toEqual([0, 1100]);
    expect(await r.run()).toEqual({ kind: 'accepted' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(starts).toEqual([0, 1100, 2200]); // lượt 1100 xong 1200, cộng khoảng nghỉ 1000
  });

  it('N2: lượt hẹn lỗi → chỉ log cảnh báo (không ném), vẫn tính khoảng nghỉ; lệnh sau khoảng nghỉ đọc lại ngay (done)', async () => {
    const r = build([2]);
    await readNow(r); // đọc 1: 0..100
    expect(await r.run()).toEqual({ kind: 'accepted' });
    await vi.advanceTimersByTimeAsync(1100); // lượt hẹn 1100..1200 lỗi
    expect(starts).toEqual([0, 1100]);
    expect(warns).toEqual(['jobs_refresh_scheduled_failed']);
    expect(feCalls).toBe(1); // lượt lỗi không gọi FE
    await vi.advanceTimersByTimeAsync(500); // t=1700 < 1200 + 1000
    expect(await r.run()).toEqual({ kind: 'accepted' }); // còn trong khoảng nghỉ của lượt lỗi
    await vi.advanceTimersByTimeAsync(5000);
    expect(starts).toEqual([0, 1100, 2200]);
    expect(Math.min(...gaps())).toBeGreaterThanOrEqual(INTERVAL);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await readNow(r)).toEqual({ kind: 'done' }); // rảnh và hết khoảng nghỉ: đọc ngay
  });

  it('N1: lượt đọc đầu lỗi vẫn tính khoảng nghỉ; lệnh gọi trong lúc đọc nhận accepted, lượt hẹn đọc ở 1100 chứ không sớm hơn', async () => {
    const r = build([1], false);
    const first = r.run().then(
      () => 'ok',
      (e: { code?: string }) => e.code,
    );
    await vi.advanceTimersByTimeAsync(50);
    expect(await r.run()).toEqual({ kind: 'accepted' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(await first).toBe('UPSTREAM_FAILED');
    expect(starts).toEqual([0, 1100]);
  });

  it('L1: đồng hồ hệ thống lùi 60 giây sau một lượt đọc → lượt hẹn vẫn đọc sau tối đa một khoảng nghỉ, không chờ thêm 60 giây', async () => {
    const r = build();
    expect((await readNow(r)).kind).toBe('done');
    vi.setSystemTime(Date.now() - 60_000);
    expect((await r.run()).kind).toBe('accepted');
    await vi.advanceTimersByTimeAsync(INTERVAL + READ_MS);
    expect(starts.length).toBe(2);
  });
});
