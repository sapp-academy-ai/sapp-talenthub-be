import { AppError } from '../errors.js';
import type { Drive } from '../google/drive.js';
import type { Sheets } from '../google/sheets.js';
import type { Logger } from '../logger.js';
import { baseJobs } from './base-tab.js';
import { sanitizeJobHtml } from './sanitize.js';
import { talentHubJobs } from './talenthub.js';
import { vnToday } from './text.js';
import type { Facet, Job, JobDetail, JobSummary } from './types.js';

export interface JobCatalogDeps {
  sheets: Sheets;
  drive: Drive;
  spreadsheetId: string;
  /** Tab `job` của TalentHub; null = tắt nguồn TalentHub. */
  talentHubSheet: string | null;
  /** Tab tin Base do script HR ghi; null = tắt nguồn Base. */
  baseSheet: string | null;
  /** Bản tin dưới tuổi này dùng thẳng; quá tuổi thì trả ngay bản cũ và đọc lại ở nền. JD có chu kỳ riêng: max(ttlMs, 5 phút). */
  ttlMs: number;
  /** Bản tin từ tuổi này trở lên thì lượt hỏi kế tiếp chờ đọc lại (tối đa waitMs). Mặc định gấp đôi ttlMs. */
  maxAgeMs?: number;
  /** Hạn chờ đọc lại khi bản quá tuổi tối đa; hết hạn vẫn trả bản tốt gần nhất. Mặc định 5000. */
  waitMs?: number;
  logger: Logger;
  now?: () => Date;
}

export interface JobList {
  generatedAt: string;
  jobs: JobSummary[];
  facets: { departments: Facet[]; locations: Facet[]; jobTypes: Facet[] };
}

export interface JobCatalog {
  list(): Promise<JobList>;
  /** Chi tiết một tin đang hiện; không hiện hay không có: null. */
  detail(id: string): Promise<{ job: JobDetail; related: JobSummary[] } | null>;
  /** Tin đang hiện theo mã (dùng khi nhận hồ sơ); không có: null. */
  find(id: string): Promise<Job | null>;
  /**
   * Đọc lại Google ngay và thay bản đang giữ (lệnh làm mới). Lỗi thì ném và giữ nguyên bản cũ. Lượt đọc nền đã bắt đầu
   * trước đó mà xong sau không ghi đè bản mới.
   */
  reload(): Promise<void>;
}

interface Snapshot {
  jobs: Job[];
  loadedAt: number;
  generatedAt: string;
}

/** "2026-12-21T10:00:00+07:00" */
function vnIso(date: Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}+07:00`;
}

function summary(job: Job): JobSummary {
  // Liệt kê từng trường của hợp đồng: trường nội bộ thêm vào Job sau này không lọt ra ngoài.
  const { id, source, slug, title, department, team, locations, jobType, level, salary, openDate, deadline } = job;
  return { id, source, slug, title, department, team, locations, jobType, level, salary, openDate, deadline };
}

function facet(values: { value: string; label: string }[]): Facet[] {
  const counts = new Map<string, Facet>();
  for (const v of values) {
    const f = counts.get(v.value) ?? { value: v.value, label: v.label, count: 0 };
    f.count++;
    counts.set(v.value, f);
  }
  return [...counts.values()].sort((a, b) => a.label.localeCompare(b.label, 'vi'));
}

const JD_CACHE_MAX = 500;
/** JD không đọc lại thường hơn mỗi 5 phút dù khoảng đệm tin ngắn hơn: rút ngắn đệm tin không được tăng số lần gọi Drive. */
const JD_MIN_TTL_MS = 300_000;

export function jobCatalog(deps: JobCatalogDeps): JobCatalog {
  const now = deps.now ?? (() => new Date());
  const maxAgeMs = deps.maxAgeMs ?? deps.ttlMs * 2;
  const waitMs = deps.waitMs ?? 5000;
  const jdTtlMs = Math.max(deps.ttlMs, JD_MIN_TTL_MS);
  let snapshot: Snapshot | undefined;
  let loading: Promise<Snapshot> | undefined;
  /** Tăng mỗi lần reload(): kết quả của lượt đọc thuộc đời cũ hơn là bản cũ hơn, không được ghi đè. */
  let generation = 0;
  const jdCache = new Map<string, { html: string; at: number }>();
  const jdLoading = new Map<string, Promise<string>>();

  async function readBase(today: string): Promise<Job[]> {
    const tab = deps.baseSheet!;
    const titles = await deps.sheets.listSheetTitles(deps.spreadsheetId);
    if (!titles.includes(tab)) return []; // script HR chưa tạo tab: chỉ có tin TalentHub
    const values = await deps.sheets.readValues(deps.spreadsheetId, tab);
    try {
      return baseJobs(values, today, tab);
    } catch (err) {
      // Tab sai cấu trúc (thiếu cột): bỏ nguồn Base lần này, tin TalentHub vẫn hiện.
      if (err instanceof AppError) {
        deps.logger.warn('jobs_base_tab_invalid', { detail: err.message });
        return [];
      }
      throw err;
    }
  }

  async function load(): Promise<Snapshot> {
    const at = now();
    const today = vnToday(at);
    const [th, base] = await Promise.all([
      deps.talentHubSheet
        ? deps.sheets.readValues(deps.spreadsheetId, deps.talentHubSheet).then((v) => talentHubJobs(v, today, deps.talentHubSheet!))
        : Promise.resolve([]),
      deps.baseSheet ? readBase(today) : Promise.resolve([]),
    ]);
    // Mỗi mã một tin: trùng trong cùng nguồn (hai dòng cùng mã) giữ dòng đầu; trùng giữa hai nguồn giữ tin TalentHub.
    const ids = new Set<string>();
    const merged: Job[] = [];
    for (const job of [...th, ...base]) {
      if (ids.has(job.id)) {
        deps.logger.warn('jobs_duplicate_id', { id: job.id, dropped: job.source });
        continue;
      }
      ids.add(job.id);
      merged.push(job);
    }
    merged.sort((a, b) => (a.openDate === b.openDate ? a.title.localeCompare(b.title, 'vi') : a.openDate < b.openDate ? 1 : -1));
    deps.logger.info('jobs_loaded', { talenthub: merged.filter((j) => j.source === 'talenthub').length, base: merged.filter((j) => j.source === 'base').length });
    return { jobs: merged, loadedAt: at.getTime(), generatedAt: vnIso(at) };
  }

  /** Bắt đầu một lượt đọc Google; lỗi thì giữ bản cũ (nếu có) và ghi log. */
  function startLoad(): Promise<Snapshot> {
    const born = generation;
    const reading: Promise<Snapshot> = load()
      .then((fresh) => {
        // Lệnh làm mới đã chen vào: lượt này là bản cũ hơn nên không ghi đè bản đã có. Nhưng chưa có bản nào (lệnh làm mới
        // lỗi) thì bản này vẫn tốt hơn không có gì: giữ lại.
        if (born !== generation && snapshot) return snapshot;
        return (snapshot = fresh);
      })
      .catch((err: unknown) => {
        deps.logger.error('jobs_refresh_failed', {
          detail: err instanceof Error ? err.message : 'unknown',
          servingFrom: snapshot?.generatedAt ?? null,
        });
        // Lùi lại một chu kỳ trước khi thử lại, để lúc Google sập không mỗi lượt xem lại gọi Google.
        if (snapshot && born === generation) snapshot = { ...snapshot, loadedAt: now().getTime() };
        throw err;
      })
      .finally(() => {
        if (loading === reading) loading = undefined;
      });
    return reading;
  }

  /** Một lượt đọc Google tại một thời điểm. */
  function refresh(): Promise<Snapshot> {
    loading ??= startLoad();
    return loading;
  }

  /**
   * Bản tin hiện hành. Chưa có bản nào: chờ đọc (lỗi thì 502). Tuổi dưới ttlMs: dùng thẳng. Từ ttlMs tới dưới maxAgeMs:
   * trả ngay bản cũ và đọc lại ở nền. Từ maxAgeMs: chờ lượt đọc lại tối đa waitMs rồi trả bản mới (hoặc bản tốt gần nhất
   * nếu Google chậm hay lỗi). Có bản tốt thì không bao giờ lỗi, để Google chậm không làm treo trang hay lượt nộp hồ sơ.
   */
  async function current(): Promise<Snapshot> {
    if (!snapshot) return refresh();
    const age = now().getTime() - snapshot.loadedAt;
    if (age < deps.ttlMs) return snapshot;
    const reading = refresh();
    reading.catch(() => undefined);
    if (age < maxAgeMs) return snapshot;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, waitMs);
    });
    try {
      await Promise.race([reading, timeout]);
    } catch {
      // Đọc lại lỗi: refresh() đã ghi log; trả bản tốt gần nhất.
    } finally {
      clearTimeout(timer);
    }
    return snapshot;
  }

  /**
   * Tin đang hiện ở thời điểm hỏi: đã tới ngày mở và chưa quá hạn (giờ VN). Bản đệm có thể được đọc từ hôm qua:
   * tin hết hạn lúc 0h phải biến ngay, tin tới ngày mở lúc 0h hiện ngay.
   */
  async function visible(): Promise<{ snap: Snapshot; jobs: Job[] }> {
    const snap = await current();
    const today = vnToday(now());
    return { snap, jobs: snap.jobs.filter((j) => j.openDate <= today && j.deadline >= today) };
  }

  async function exportJd(fileId: string): Promise<string> {
    const hit = jdCache.get(fileId);
    if (hit && now().getTime() - hit.at < jdTtlMs) return hit.html;
    let pending = jdLoading.get(fileId);
    if (!pending) {
      pending = deps.drive
        .exportHtml(fileId)
        .then((raw) => {
          const html = sanitizeJobHtml(raw);
          if (jdCache.size >= JD_CACHE_MAX) jdCache.clear();
          jdCache.set(fileId, { html, at: now().getTime() });
          return html;
        })
        .finally(() => jdLoading.delete(fileId));
      jdLoading.set(fileId, pending);
    }
    return pending;
  }

  async function descriptionOf(job: Job): Promise<string> {
    const d = job.description;
    if (d.kind === 'html') return sanitizeJobHtml(d.html);
    if (d.kind === 'none') {
      deps.logger.info('job_description_empty', { id: job.id, reason: d.reason });
      return '';
    }
    try {
      return await exportJd(d.fileId);
    } catch (err) {
      // Không phải Google Docs, bị xoá, hết quyền…: vẫn trả tin (AC4). Đã có JD tốt từ trước thì giữ JD đó (lỗi Drive
      // thoáng qua không làm trang mất JD); chưa có thì JD rỗng. Nhớ kết quả một chu kỳ để không gọi Drive lại mỗi lượt xem.
      deps.logger.warn('job_description_failed', { id: job.id, detail: err instanceof Error ? err.message : 'unknown' });
      const html = jdCache.get(d.fileId)?.html ?? '';
      if (jdCache.size >= JD_CACHE_MAX) jdCache.clear();
      jdCache.set(d.fileId, { html, at: now().getTime() });
      return html;
    }
  }

  return {
    async reload() {
      generation++;
      loading = startLoad();
      await loading;
    },

    async list() {
      const { snap, jobs } = await visible();
      return {
        generatedAt: snap.generatedAt,
        jobs: jobs.map(summary),
        facets: {
          departments: facet(jobs.flatMap((j) => (j.department ? [{ value: j.department, label: j.department }] : []))),
          locations: facet(jobs.flatMap((j) => [...new Set(j.locations.map((l) => l.name))].map((n) => ({ value: n, label: n })))),
          jobTypes: facet(jobs.map((j) => ({ value: j.jobType.code, label: j.jobType.label }))),
        },
      };
    },

    async find(id) {
      const { jobs } = await visible();
      return jobs.find((j) => j.id === id) ?? null;
    },

    async detail(id) {
      const { jobs } = await visible();
      const job = jobs.find((j) => j.id === id);
      if (!job) return null;
      const others = jobs.filter((j) => j.id !== id);
      const related = [
        ...others.filter((j) => job.department !== null && j.department === job.department),
        ...others.filter((j) => job.department === null || j.department !== job.department),
      ].slice(0, 3);
      return { job: { ...summary(job), descriptionHtml: await descriptionOf(job) }, related: related.map(summary) };
    },
  };
}
