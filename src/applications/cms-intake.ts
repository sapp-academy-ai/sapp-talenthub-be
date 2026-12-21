import { randomInt } from 'node:crypto';
import type { Drive } from '../google/drive.js';
import type { CellWrite, Sheets } from '../google/sheets.js';
import type { Logger } from '../logger.js';
import { cvFileName, findDuplicate, isTrue, nextUvCode, type CandidateRow } from './cms-rules.js';
import { appendCmsRecord, cmsCells, locateRow, readCmsHeader, readCmsTable, type CmsTable, type CmsValue } from './cms-table.js';
import type { IntakeSheet } from './intake-sheet.js';

/**
 * Ghi hồ sơ website vào đúng chỗ CMS TalentHub đọc (repo sapp-talenthub-test, apiThemUngVien của B5_UngVien.gs):
 * ung_vien, don_ung_tuyen, nhat_ky_giai_doan, hang_doi_ai, nhat_ky. Spec: kb/specs/2026-12-21-ghi-ho-so-theo-cau-truc-cms.md.
 * BE chỉ thêm dòng, và chỉ sửa dòng của chính mình, tìm theo nội dung (không theo số dòng đã nhớ).
 */
export const CMS = {
  candidates: 'ung_vien',
  applications: 'don_ung_tuyen',
  stages: 'nhat_ky_giai_doan',
  aiQueue: 'hang_doi_ai',
} as const;

/** Tên bước đầu của đơn ứng tuyển (QUY_TRINH[1] của CMS). */
export const STAGE_APPLICATION = 'Application';
export const SOURCE_WEBSITE = 'Website';
export const NAME_CHECK_FLAG = 'Cần TA kiểm tra trùng';

/** Trạng thái xử lý ghi ở sổ nhận hồ sơ (cột trang_thai_xu_ly). */
export const STATUS = {
  added: 'đã vào CMS',
  merged: 'đã vào CMS: gộp hồ sơ',
  duplicate: 'trùng đơn',
  base: 'chưa vào CMS: tin Base',
  other: 'chưa vào CMS: tin không có trên CMS',
  closed: 'chưa vào CMS: tin đã đóng',
  failed: 'chưa vào CMS: lỗi ghi',
} as const;

/** Ghi hỏng sau khi đã tạo ứng viên: sổ nói rõ mã đã tạo để TA đối chiếu. */
export function failedWithCandidate(maUv: string): string {
  return `${STATUS.failed} (đã có ${maUv}, chưa có đơn)`;
}

const REQUIRED: Record<string, readonly string[]> = {
  [CMS.candidates]: ['ma_uv', 'ho_ten', 'email', 'sdt'],
  [CMS.applications]: ['ma_don', 'ma_uv', 'ma_job', 'giai_doan', 'link_cv'],
  [CMS.stages]: ['ma_don', 'giai_doan_moi', 'ly_do'],
  [CMS.aiQueue]: ['ma_viec', 'loai', 'ma_doi_tuong'],
};
const JOB_REQUIRED = ['ma_job', 'ten_vi_tri', 'trang_thai'];

export type JobTarget =
  | { kind: 'cms'; jobId: string; title: string }
  | { kind: 'closed'; jobId: string; title: string }
  | { kind: 'absent'; jobId: string }
  | { kind: 'error'; jobId: string };

export type CandidateDecision =
  | { kind: 'new'; maUv: string; nameMatch: string | null }
  | { kind: 'merge'; maUv: string; blackList: boolean }
  | { kind: 'duplicate'; maUv: string; maDon: string };

export interface Decided {
  decision: CandidateDecision;
  /** Bảng đã đọc khi quyết định: dùng lại tiêu đề khi ghi, khỏi đọc lại. */
  candidates: CmsTable;
  applications: CmsTable;
}

export interface Person {
  name: string;
  email: string;
  phone: string;
  consent: boolean;
  utm: string;
}

export interface Written {
  applicationId: string;
  jobId: string;
  jobTitle: string;
  person: Person;
  at: Date;
  extension: string;
  maUv: string;
  maDon: string;
  fileId: string;
  linkCv: string;
  intakeRow: number;
  taskId: string;
  /** Chỗ BE đã ghi ở từng tab (0 = chưa ghi). Chỉ là gợi ý: khi sửa luôn tìm lại theo nội dung. */
  rows: { candidate: number; application: number; stage: number; ai: number };
}

/** Ghi vào CMS hỏng; `partial` cho biết phần nào đã ghi (ứng viên mới có thể đã có). */
export class CmsWriteError extends Error {
  constructor(
    readonly partial: Written,
    readonly error: unknown,
  ) {
    super('cms write failed');
  }
}

export interface CmsIntakeDeps {
  sheets: Sheets;
  drive: Drive;
  intake: IntakeSheet;
  logger: Logger;
  spreadsheetId: string;
  jobSheet: string;
  logSheetName: string;
  actor: string;
  /** Số lần thử mỗi bước ghi Google (mặc định 3) và khoảng chờ giữa hai lần (ms, mặc định 500). */
  attempts?: number;
  retryDelayMs?: number;
}

/** Mã việc AI cùng dạng maMoi_('AI') của CMS: AI + yyMMddHHmmss (giờ VN) + 3 số đếm + 4 số ngẫu nhiên. */
let aiCounter = 0;
function aiTaskId(at: Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: '2-digit',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  aiCounter = (aiCounter + 1) % 1000;
  return `AI${p.year}${p.month}${p.day}${p.hour}${p.minute}${p.second}${String(aiCounter).padStart(3, '0')}${randomInt(1000, 10000)}`;
}

const text = (v: unknown) => String(v ?? '').trim();

export function cmsIntake(deps: CmsIntakeDeps) {
  const attempts = deps.attempts ?? 3;
  const delayMs = deps.retryDelayMs ?? 500;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  /** Thử lại; `deadline` (Date.now()) thì không bắt đầu lần thử mới sau mốc đó. */
  async function retry<T>(fn: () => Promise<T>, deadline = Infinity): Promise<T> {
    let last: unknown;
    for (let i = 0; i < attempts; i++) {
      if (i > 0 && Date.now() >= deadline) break;
      try {
        return await fn();
      } catch (err) {
        last = err;
        if (i < attempts - 1) await wait(delayMs);
      }
    }
    throw last;
  }

  const read = (title: string, required: readonly string[] = REQUIRED[title] ?? []) =>
    retry(() => readCmsTable(deps.sheets, deps.spreadsheetId, title, required));

  /**
   * Thêm một dòng, thử lại khi lỗi. Trước mỗi lần thử lại, đọc lại tab: dòng mang đúng khoá của mình đã có (lần trước
   * Google ghi rồi mới hỏng đường về) thì dùng dòng đó, không thêm dòng thứ hai.
   */
  async function appendOnce(table: CmsTable, record: Record<string, CmsValue>, key: Record<string, string>, deadline: number): Promise<number> {
    let last: unknown;
    for (let i = 0; i < attempts; i++) {
      if (i > 0) {
        if (Date.now() >= deadline) break;
        await wait(delayMs);
        const again = await readCmsTable(deps.sheets, deps.spreadsheetId, table.title).catch(() => null);
        const found = again?.rows.find((r) => Object.entries(key).every(([c, v]) => text(r.get(c)) === v));
        if (found) return found.row;
      }
      try {
        return await appendCmsRecord(deps.sheets, deps.spreadsheetId, table, record);
      } catch (err) {
        last = err;
      }
    }
    throw last;
  }

  /** Dòng nhat_ky (không có tên, email, SĐT); hỏng thì chỉ ghi log ứng dụng. */
  async function audit(applicationId: string, at: Date, action: string, maDon: string, detail: string): Promise<void> {
    if (!deps.logSheetName) return;
    try {
      const log = await readCmsHeader(deps.sheets, deps.spreadsheetId, deps.logSheetName);
      await appendCmsRecord(deps.sheets, deps.spreadsheetId, log, {
        thoi_diem: { date: at },
        nguoi_hoac_agent: deps.actor,
        hanh_dong: action,
        doi_tuong: CMS.applications,
        ma_doi_tuong: maDon,
        chi_tiet: detail,
      });
    } catch {
      deps.logger.warn('audit_log_failed', { applicationId });
    }
  }

  return {
    /** Tin theo tab job của CMS: đang nhận (mọi trạng thái trừ Đóng, như CMS), đã đóng, không có, hay đọc lỗi. */
    async classify(jobId: string): Promise<JobTarget> {
      let jobs: CmsTable;
      try {
        jobs = await read(deps.jobSheet, JOB_REQUIRED);
      } catch {
        deps.logger.warn('cms_job_read_failed', { jobId });
        return { kind: 'error', jobId };
      }
      const row = jobs.rows.find((r) => text(r.get('ma_job')) === jobId.trim());
      if (!row) return { kind: 'absent', jobId };
      const title = text(row.get('ten_vi_tri'));
      return text(row.get('trang_thai')) === 'Đóng' ? { kind: 'closed', jobId, title } : { kind: 'cms', jobId, title };
    },

    /** Ứng viên mới hay gộp, hay đã có đơn ở chính tin này. Gọi trong khoá của BE. */
    async decide(person: Person, jobId: string): Promise<Decided> {
      const [candidates, applications] = await Promise.all([read(CMS.candidates), read(CMS.applications)]);
      const rows: CandidateRow[] = candidates.rows.map((r) => ({
        ma_uv: text(r.get('ma_uv')),
        ho_ten: text(r.get('ho_ten')),
        email: text(r.get('email')),
        sdt: text(r.get('sdt')),
        black_list: isTrue(r.get('black_list')),
      }));
      const match = findDuplicate(rows, person);
      let decision: CandidateDecision;
      if (match.kind === 'same') {
        const existing = applications.rows.find((r) => text(r.get('ma_uv')) === match.maUv && text(r.get('ma_job')) === jobId.trim());
        decision = existing
          ? { kind: 'duplicate', maUv: match.maUv, maDon: text(existing.get('ma_don')) }
          : { kind: 'merge', maUv: match.maUv, blackList: match.blackList };
      } else {
        decision = { kind: 'new', maUv: nextUvCode(rows.map((r) => r.ma_uv)), nameMatch: match.kind === 'name' ? match.maUv : null };
      }
      return { decision, candidates, applications };
    },

    /**
     * Ghi ứng viên (khi mới), đơn, lịch sử bước, việc AI, rồi nhật ký. Không bắt đầu lần thử mới sau `deadline`.
     * Hỏng thì ném CmsWriteError kèm phần đã ghi.
     */
    async write(
      base: Omit<Written, 'maDon' | 'rows' | 'taskId'>,
      decided: Decided & { decision: Exclude<CandidateDecision, { kind: 'duplicate' }> },
      deadline: number,
    ): Promise<Written> {
      const { decision } = decided;
      const { person, at, jobId, maUv } = base;
      const maDon = `D${jobId}-${maUv}`;
      const w: Written = { ...base, maDon, taskId: aiTaskId(at), rows: { candidate: 0, application: 0, stage: 0, ai: 0 } };
      try {
        if (decision.kind === 'new') {
          w.rows.candidate = await appendOnce(
            decided.candidates,
            {
              ma_uv: maUv,
              ho_ten: person.name,
              email: person.email,
              sdt: person.phone,
              nguon_dau_tien: SOURCE_WEBSITE,
              kho: 'CV Apply',
              dong_y_du_lieu: person.consent,
              ngay_tao: { date: at },
            },
            { ma_uv: maUv, email: person.email },
            deadline,
          );
        }
        w.rows.application = await appendOnce(
          decided.applications,
          {
            ma_don: maDon,
            ma_uv: maUv,
            ma_job: jobId,
            nguon: SOURCE_WEBSITE,
            utm: person.utm,
            link_cv: base.linkCv,
            ngay_nop: { date: at },
            da_gui_xac_nhan: false,
            giai_doan: STAGE_APPLICATION,
            ngay_vao_giai_doan: { date: at },
            trang_thai_kiem_tra: decision.kind === 'new' && decision.nameMatch ? NAME_CHECK_FLAG : '',
            ta_da_xem: false,
          },
          { ma_don: maDon, link_cv: base.linkCv },
          deadline,
        );
        const note = decision.kind === 'merge' ? ` · gộp hồ sơ ${maUv}` : decision.nameMatch ? ` · có thể trùng ${decision.nameMatch}` : '';
        const stages = await retry(() => readCmsHeader(deps.sheets, deps.spreadsheetId, CMS.stages, REQUIRED[CMS.stages]), deadline);
        w.rows.stage = await appendOnce(
          stages,
          {
            thoi_diem: { date: at },
            ma_don: maDon,
            giai_doan_cu: '',
            giai_doan_moi: STAGE_APPLICATION,
            nguoi_lam: deps.actor,
            ly_do: `Ứng tuyển qua website (${base.applicationId})${note}`,
          },
          { ma_don: maDon, giai_doan_moi: STAGE_APPLICATION },
          deadline,
        );
        const ai = await retry(() => readCmsHeader(deps.sheets, deps.spreadsheetId, CMS.aiQueue, REQUIRED[CMS.aiQueue]), deadline);
        w.rows.ai = await appendOnce(
          ai,
          { ma_viec: w.taskId, loai: 'CHAM_CV_V31', ma_doi_tuong: maDon, trang_thai: 'Chờ', thoi_diem_tao: { date: at }, ghi_chu: 'Hồ sơ website' },
          { ma_viec: w.taskId },
          deadline,
        );
      } catch (err) {
        const done = Object.entries(w.rows)
          .filter(([, row]) => row > 0)
          .map(([step]) => step)
          .join(',');
        deps.logger.error('cms_write_failed', { applicationId: base.applicationId, partial: done || 'none' });
        throw new CmsWriteError(w, err);
      }
      const blackList = decision.kind === 'merge' && decision.blackList ? '; UV trong Black list' : '';
      await audit(base.applicationId, at, 'THEM_UV', maDon, `Job ${jobId}; nguồn Website; ${decision.kind === 'merge' ? 'gộp hồ sơ cũ' : 'hồ sơ mới'}${blackList}`);
      return w;
    },

    /**
     * Mã UV BE vừa cấp mà trùng với một dòng khác (CMS tạo cùng lúc, ngoài khoá của BE): đổi mã của chính BE sang mã kế
     * tiếp ở mọi chỗ BE đã ghi. Dòng của BE luôn được tìm lại theo nội dung (ứng viên: mã + email + họ tên; đơn: mã đơn
     * + link CV; lịch sử bước: mã đơn + mã đơn website trong lý do; việc AI: mã việc; sổ: mã đơn website). Không chắc
     * dòng nào là của BE thì không sửa, chỉ ghi log. Gọi trong khoá của BE. Trả về true khi đã đổi mã.
     */
    async fixCodeClash(w: Written): Promise<boolean> {
      if (w.rows.candidate <= 0) return false;
      let changed = false;
      for (let round = 0; round < 3; round++) {
        const candidates = await read(CMS.candidates);
        const withCode = candidates.rows.filter((r) => text(r.get('ma_uv')) === w.maUv);
        const ours = withCode.filter((r) => text(r.get('email')) === w.person.email && text(r.get('ho_ten')) === w.person.name);
        const mine = ours.length === 1 ? ours[0]! : ours.find((r) => r.row === w.rows.candidate);
        if (!mine) {
          if (withCode.length > 1 || ours.length > 1) deps.logger.error('uv_code_check_ambiguous', { applicationId: w.applicationId, maUv: w.maUv });
          return changed;
        }
        if (withCode.length <= 1) return changed;

        const from = { maUv: w.maUv, maDon: w.maDon };
        const maUv = nextUvCode(candidates.rows.map((r) => r.get('ma_uv')));
        const maDon = `D${w.jobId}-${maUv}`;
        const loc = (title: string, stored: number, match: (get: (c: string) => unknown) => boolean) =>
          retry(() => locateRow(deps.sheets, deps.spreadsheetId, title, stored, match));
        const appRow = await loc(CMS.applications, w.rows.application, (g) => text(g('ma_don')) === from.maDon && text(g('link_cv')) === w.linkCv);
        const stageRow = await loc(
          CMS.stages,
          w.rows.stage,
          (g) => text(g('ma_don')) === from.maDon && text(g('ly_do')).includes(`(${w.applicationId})`),
        );
        const aiRow = await loc(CMS.aiQueue, w.rows.ai, (g) => text(g('ma_viec')) === w.taskId);
        const [apps, stages, ai] = await Promise.all(
          [CMS.applications, CMS.stages, CMS.aiQueue].map((t) => retry(() => readCmsHeader(deps.sheets, deps.spreadsheetId, t))),
        );
        const cells: CellWrite[] = [
          ...cmsCells(candidates, mine.row, { ma_uv: maUv }),
          ...cmsCells(apps!, appRow, { ma_don: maDon, ma_uv: maUv }),
          ...cmsCells(stages!, stageRow, { ma_don: maDon }),
          ...cmsCells(ai!, aiRow, { ma_doi_tuong: maDon }),
        ];
        await retry(() => deps.sheets.writeCells(deps.spreadsheetId, cells, 'USER_ENTERED'));
        w.maUv = maUv;
        w.maDon = maDon;
        w.rows = { candidate: mine.row, application: appRow, stage: stageRow, ai: aiRow };
        changed = true;
        const hadApplication = appRow > 0;
        await retry(() => deps.intake.update(w.applicationId, w.intakeRow, hadApplication ? { ma_don_ats: maDon } : { trang_thai_xu_ly: failedWithCandidate(maUv) }))
          .then((ok) => (ok ? undefined : deps.logger.error('intake_row_not_found', { applicationId: w.applicationId })))
          .catch(() => deps.logger.error('intake_update_failed', { applicationId: w.applicationId }));
        await retry(() => deps.drive.rename(w.fileId, cvFileName(maUv, w.jobTitle, w.at, w.person.name, w.extension))).catch(() =>
          deps.logger.error('cv_rename_failed', { applicationId: w.applicationId, fileId: w.fileId }),
        );
        await audit(w.applicationId, new Date(), 'DOI_MA_UV', maDon, `Trùng mã ${from.maUv} với hồ sơ tạo cùng lúc: hồ sơ website đổi sang ${maUv}`);
        deps.logger.warn('uv_code_renumbered', { applicationId: w.applicationId, from: from.maUv, to: maUv });
      }
      return changed;
    },

    retry,
  };
}

export type CmsIntake = ReturnType<typeof cmsIntake>;
