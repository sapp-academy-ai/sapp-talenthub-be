import { randomInt } from 'node:crypto';
import type { Drive } from '../google/drive.js';
import type { CellWrite, Sheets } from '../google/sheets.js';
import type { Logger } from '../logger.js';
import { cvFileName, findDuplicate, isTrue, nextUvCode, type CandidateRow } from './cms-rules.js';
import { appendCmsRecord, cmsCells, readCmsTable, type CmsTable, type CmsValue } from './cms-table.js';
import type { IntakeSheet } from './intake-sheet.js';

/**
 * Ghi hồ sơ website vào đúng chỗ CMS TalentHub đọc (repo sapp-talenthub-test, apiThemUngVien của B5_UngVien.gs):
 * ung_vien, don_ung_tuyen, nhat_ky_giai_doan, hang_doi_ai, nhat_ky. Spec: kb/specs/2026-12-21-ghi-ho-so-theo-cau-truc-cms.md.
 * BE chỉ thêm dòng và chỉ sửa dòng của chính mình.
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
  processing: 'đang vào CMS',
  added: 'đã vào CMS',
  merged: 'đã vào CMS: gộp hồ sơ',
  duplicate: 'trùng đơn',
  base: 'chưa vào CMS: tin Base',
  other: 'chưa vào CMS: tin không có trên CMS',
  closed: 'chưa vào CMS: tin đã đóng',
  failed: 'chưa vào CMS: lỗi ghi',
} as const;

const REQUIRED = {
  job: ['ma_job', 'ten_vi_tri', 'trang_thai'],
  [CMS.candidates]: ['ma_uv', 'ho_ten', 'email', 'sdt'],
  [CMS.applications]: ['ma_don', 'ma_uv', 'ma_job', 'giai_doan'],
  [CMS.stages]: ['ma_don', 'giai_doan_moi'],
  [CMS.aiQueue]: ['ma_viec', 'loai', 'ma_doi_tuong'],
} as const;

export type JobTarget =
  | { kind: 'cms'; jobId: string; title: string }
  | { kind: 'closed'; jobId: string; title: string }
  | { kind: 'absent'; jobId: string }
  | { kind: 'error'; jobId: string };

export type CandidateDecision =
  | { kind: 'new'; maUv: string; nameMatch: string | null }
  | { kind: 'merge'; maUv: string; blackList: boolean }
  | { kind: 'duplicate'; maUv: string; maDon: string };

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
  intakeRow: number;
  /** Dòng BE đã ghi ở từng tab (0 = không ghi hay không biết). */
  rows: { candidate: number; application: number; stage: number; ai: number; log: number };
  tables: Partial<Record<string, CmsTable>>;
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

  async function retry<T>(fn: () => Promise<T>): Promise<T> {
    let last: unknown;
    for (let i = 0; i < attempts; i++) {
      try {
        return await fn();
      } catch (err) {
        last = err;
        if (i < attempts - 1) await wait(delayMs);
      }
    }
    throw last;
  }

  const read = (title: string) =>
    retry(() => readCmsTable(deps.sheets, deps.spreadsheetId, title, (REQUIRED as Record<string, readonly string[]>)[title] ?? []));

  /**
   * Thêm một dòng, thử lại khi lỗi. Trước mỗi lần thử lại, đọc lại tab: dòng mang đúng khoá của mình đã có (lần trước
   * Google ghi rồi mới hỏng đường về) thì dùng dòng đó, không thêm dòng thứ hai.
   */
  async function appendOnce(table: CmsTable, record: Record<string, CmsValue>, key: Record<string, string>): Promise<number> {
    let last: unknown;
    for (let i = 0; i < attempts; i++) {
      if (i > 0) {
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

  return {
    /** Tin theo tab job của CMS: đang nhận (mọi trạng thái trừ Đóng, như CMS), đã đóng, không có, hay đọc lỗi. */
    async classify(jobId: string): Promise<JobTarget> {
      let jobs: CmsTable;
      try {
        jobs = await read(deps.jobSheet);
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
    async decide(person: Person, jobId: string): Promise<CandidateDecision> {
      const [candidates, applications] = await Promise.all([read(CMS.candidates), read(CMS.applications)]);
      const rows: CandidateRow[] = candidates.rows.map((r) => ({
        ma_uv: text(r.get('ma_uv')),
        ho_ten: text(r.get('ho_ten')),
        email: text(r.get('email')),
        sdt: text(r.get('sdt')),
        black_list: isTrue(r.get('black_list')),
      }));
      const match = findDuplicate(rows, person);
      if (match.kind === 'same') {
        const existing = applications.rows.find((r) => text(r.get('ma_uv')) === match.maUv && text(r.get('ma_job')) === jobId.trim());
        if (existing) return { kind: 'duplicate', maUv: match.maUv, maDon: text(existing.get('ma_don')) };
        return { kind: 'merge', maUv: match.maUv, blackList: match.blackList };
      }
      return { kind: 'new', maUv: nextUvCode(rows.map((r) => r.ma_uv)), nameMatch: match.kind === 'name' ? match.maUv : null };
    },

    /**
     * Ghi ứng viên (khi mới), đơn, lịch sử bước, việc AI, nhật ký. Bước nào hỏng hẳn thì ném lỗi; `partial` trong log
     * cho biết bước nào đã ghi xong để TA đối chiếu.
     */
    async write(
      base: Omit<Written, 'maDon' | 'rows' | 'tables'>,
      decision: Exclude<CandidateDecision, { kind: 'duplicate' }>,
      linkCv: string,
    ): Promise<Written> {
      const { person, at, jobId, maUv } = base;
      const maDon = `D${jobId}-${maUv}`;
      const w: Written = { ...base, maDon, rows: { candidate: 0, application: 0, stage: 0, ai: 0, log: 0 }, tables: {} };
      try {
        if (decision.kind === 'new') {
          const t = (w.tables[CMS.candidates] = await read(CMS.candidates));
          w.rows.candidate = await appendOnce(
            t,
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
          );
        }
        const apps = (w.tables[CMS.applications] = await read(CMS.applications));
        w.rows.application = await appendOnce(
          apps,
          {
            ma_don: maDon,
            ma_uv: maUv,
            ma_job: jobId,
            nguon: SOURCE_WEBSITE,
            utm: person.utm,
            link_cv: linkCv,
            ngay_nop: { date: at },
            da_gui_xac_nhan: false,
            giai_doan: STAGE_APPLICATION,
            ngay_vao_giai_doan: { date: at },
            trang_thai_kiem_tra: decision.kind === 'new' && decision.nameMatch ? NAME_CHECK_FLAG : '',
            ta_da_xem: false,
          },
          { ma_don: maDon },
        );
        const note =
          decision.kind === 'merge'
            ? ` · gộp hồ sơ ${maUv}`
            : decision.nameMatch
              ? ` · có thể trùng ${decision.nameMatch}`
              : '';
        const stages = (w.tables[CMS.stages] = await read(CMS.stages));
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
        );
        const ai = (w.tables[CMS.aiQueue] = await read(CMS.aiQueue));
        const taskId = aiTaskId(at);
        w.rows.ai = await appendOnce(
          ai,
          { ma_viec: taskId, loai: 'CHAM_CV_V31', ma_doi_tuong: maDon, trang_thai: 'Chờ', thoi_diem_tao: { date: at }, ghi_chu: 'Hồ sơ website' },
          { ma_viec: taskId },
        );
      } catch (err) {
        const done = Object.entries(w.rows)
          .filter(([, row]) => row > 0)
          .map(([step]) => step)
          .join(',');
        deps.logger.error('cms_write_failed', { applicationId: base.applicationId, partial: done || 'none' });
        throw err;
      }
      // Nhật ký thao tác: không có tên, email, SĐT. Hỏng không làm hỏng hồ sơ đã vào CMS.
      if (deps.logSheetName) {
        try {
          const log = (w.tables[deps.logSheetName] = await read(deps.logSheetName));
          const blackList = decision.kind === 'merge' && decision.blackList ? '; UV trong Black list' : '';
          w.rows.log = await appendCmsRecord(deps.sheets, deps.spreadsheetId, log, {
            thoi_diem: { date: at },
            nguoi_hoac_agent: deps.actor,
            hanh_dong: 'THEM_UV',
            doi_tuong: CMS.applications,
            ma_doi_tuong: maDon,
            chi_tiet: `Job ${jobId}; nguồn Website; ${decision.kind === 'merge' ? 'gộp hồ sơ cũ' : 'hồ sơ mới'}${blackList}`,
          });
        } catch {
          deps.logger.warn('audit_log_failed', { applicationId: base.applicationId });
        }
      }
      return w;
    },

    /**
     * Mã UV BE vừa cấp mà trùng với một dòng khác (CMS tạo cùng lúc, ngoài khoá của BE): đổi mã của chính BE sang mã kế
     * tiếp ở mọi chỗ BE đã ghi; dòng của CMS giữ nguyên. Gọi trong khoá của BE. Trả về true khi đã đổi mã.
     */
    async fixCodeClash(w: Written): Promise<boolean> {
      if (w.rows.candidate <= 0) return false;
      let changed = false;
      for (let round = 0; round < 3; round++) {
        const candidates = await read(CMS.candidates);
        const clash = candidates.rows.some((r) => r.row !== w.rows.candidate && text(r.get('ma_uv')) === w.maUv);
        if (!clash) return changed;
        const from = { maUv: w.maUv, maDon: w.maDon };
        const maUv = nextUvCode(candidates.rows.map((r) => r.get('ma_uv')));
        const maDon = `D${w.jobId}-${maUv}`;
        const apps = w.tables[CMS.applications];
        const stages = w.tables[CMS.stages];
        const ai = w.tables[CMS.aiQueue];
        const log = w.tables[deps.logSheetName];
        const cells: CellWrite[] = [
          ...cmsCells(candidates, w.rows.candidate, { ma_uv: maUv }),
          ...(apps ? cmsCells(apps, w.rows.application, { ma_don: maDon, ma_uv: maUv }) : []),
          ...(stages ? cmsCells(stages, w.rows.stage, { ma_don: maDon }) : []),
          ...(ai ? cmsCells(ai, w.rows.ai, { ma_doi_tuong: maDon }) : []),
          ...(log ? cmsCells(log, w.rows.log, { ma_doi_tuong: maDon }) : []),
        ];
        await retry(() => deps.sheets.writeCells(deps.spreadsheetId, cells, 'USER_ENTERED'));
        w.maUv = maUv;
        w.maDon = maDon;
        changed = true;
        await retry(() => deps.intake.update(w.intakeRow, { ma_don_ats: maDon })).catch(() =>
          deps.logger.error('intake_update_failed', { applicationId: w.applicationId }),
        );
        await retry(() => deps.drive.rename(w.fileId, cvFileName(maUv, w.jobTitle, w.at, w.person.name, w.extension))).catch(() =>
          deps.logger.error('cv_rename_failed', { applicationId: w.applicationId, fileId: w.fileId }),
        );
        deps.logger.warn('uv_code_renumbered', { applicationId: w.applicationId, from: from.maUv, to: maUv });
      }
      return changed;
    },

    /** Đọc tab có thử lại (dùng ngoài, ví dụ thư mục CV). */
    retry,
  };
}

export type CmsIntake = ReturnType<typeof cmsIntake>;
