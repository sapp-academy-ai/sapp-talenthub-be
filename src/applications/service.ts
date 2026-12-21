import { randomBytes } from 'node:crypto';
import { AppError } from '../errors.js';
import type { Drive } from '../google/drive.js';
import type { Sheets } from '../google/sheets.js';
import type { Logger } from '../logger.js';
import type { CvFile } from './cv.js';
import type { ApplicationForm } from './form.js';
import { CmsWriteError, cmsIntake, mayHoldNewCode, registerFields, STATUS, type Decided, type JobTarget, type Person, type Written } from './cms-intake.js';
import { cvFileName, vnYear } from './cms-rules.js';
import { cleanCell, type IntakeSheet } from './intake-sheet.js';

const TZ = 'Asia/Ho_Chi_Minh';
/** Người ghi trong nhat_ky của TalentHub (giống quy ước 'agent:talenthub/<bước>'). */
export const LOG_ACTOR = 'web:sapp-careers';

/** Ngày giờ theo giờ Việt Nam, dạng các phần rời để ghép mã và chuỗi thời điểm. */
function vnParts(date: Date): Record<'yyyy' | 'yy' | 'MM' | 'dd' | 'HH' | 'mm' | 'ss', string> {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return { yyyy: parts.year!, yy: parts.year!.slice(-2), MM: parts.month!, dd: parts.day!, HH: parts.hour!, mm: parts.minute!, ss: parts.second! };
}

/** "yyyy-MM-dd HH:mm:ss" giờ Việt Nam. */
export function vnTimestamp(date: Date): string {
  const p = vnParts(date);
  return `${p.yyyy}-${p.MM}-${p.dd} ${p.HH}:${p.mm}:${p.ss}`;
}

/** Mã đơn web: WEB + yyMMddHHmmss (giờ VN) + 4 ký tự ngẫu nhiên, theo kiểu maMoi_ của TalentHub. */
export function newApplicationId(date: Date, random: () => string = () => randomBytes(2).toString('hex').toUpperCase()): string {
  const p = vnParts(date);
  return `WEB${p.yy}${p.MM}${p.dd}${p.HH}${p.mm}${p.ss}${random()}`;
}

export interface ApplicationServiceDeps {
  drive: Drive;
  sheets: Sheets;
  intake: IntakeSheet;
  logger: Logger;
  spreadsheetId: string;
  intakeSheetName: string;
  /** Tab nhật ký; rỗng = không ghi. */
  logSheetName: string;
  /** Thư mục 03_CV_Apply; CV nằm ở <năm>/<mã tin>/ bên trong, như CMS. */
  cvFolderId: string;
  /** Tab tin của CMS (mặc định `job`): quyết định hồ sơ có vào CMS không. */
  jobSheet?: string;
  /** Tra tin đang hiện theo mã (danh sách tin của trang tuyển dụng). Không có: không đối chiếu, như trước. */
  jobs?: { find(id: string): Promise<{ title: string; source?: string } | null> };
  /** Hẹn một việc chạy sau `ms` (kiểm trùng mã UV lần hai). Mặc định setTimeout không giữ tiến trình. */
  schedule?: (fn: () => void, ms: number) => void;
  /**
   * Các lần kiểm lại trùng mã UV sau khi ghi (ms). Mặc định 30 giây, 5 phút, 10 phút: lượt nhập CV Sourcing của CMS giữ
   * khoá tới 4,5 phút và cấp mã từ danh sách đọc lúc bắt đầu, nên trùng có thể lộ ra muộn.
   */
  recheckDelaysMs?: number[];
  /** Phần ghi vào CMS không bắt đầu lần thử mới sau chừng này (ms, mặc định 15000), để khoá không bị giữ lâu. */
  cmsWriteBudgetMs?: number;
  /** Chờ đọc ứng viên, đơn để chống trùng tối đa bao lâu (ms, mặc định 10000). */
  cmsReadTimeoutMs?: number;
  /** Số lần thử mỗi bước ghi Google và khoảng chờ (ms); test đặt 0. */
  attempts?: number;
  retryDelayMs?: number;
  /**
   * Bật: hồ sơ gửi mã không phải tin đang hiện bị từ chối trước khi tải CV. Tắt (mặc định): vẫn nhận, tên vị trí lấy từ form.
   */
  rejectUnknownJob?: boolean;
  /** Khi công tắc tắt: chờ danh sách tin tối đa chừng này (ms), quá thì nhận hồ sơ với tên form. Mặc định 3000. */
  jobLookupTimeoutMs?: number;
  now?: () => Date;
  newId?: (date: Date) => string;
}

export const JOB_CLOSED_MESSAGE = 'Vị trí này hiện không nhận hồ sơ.';

export interface SubmitResult {
  applicationId: string;
}

export interface ApplicationService {
  submit(form: ApplicationForm, cv: CvFile): Promise<SubmitResult>;
}

export function applicationService(deps: ApplicationServiceDeps): ApplicationService {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? ((d: Date) => newApplicationId(d));
  const schedule = deps.schedule ?? ((fn: () => void, ms: number) => void setTimeout(fn, ms).unref());
  const recheckDelaysMs = deps.recheckDelaysMs ?? [30_000, 300_000, 600_000];
  const cmsWriteBudgetMs = deps.cmsWriteBudgetMs ?? 15_000;
  const cms = cmsIntake({
    sheets: deps.sheets,
    drive: deps.drive,
    intake: deps.intake,
    logger: deps.logger,
    spreadsheetId: deps.spreadsheetId,
    jobSheet: deps.jobSheet || 'job',
    logSheetName: deps.logSheetName,
    actor: LOG_ACTOR,
    attempts: deps.attempts,
    retryDelayMs: deps.retryDelayMs,
  });

  // Khoá của BE: các lượt nộp qua website ghi CMS lần lượt, nên hai lượt cùng lúc không lấy chung một mã UV.
  // (Một tiến trình BE; CMS có khoá riêng, chạm nhau với CMS thì fixCodeClash xử lý.)
  let chain: Promise<unknown> = Promise.resolve();
  function locked<T>(fn: () => Promise<T>): Promise<T> {
    const run = chain.then(fn, fn);
    chain = run.catch(() => undefined);
    return run;
  }

  /** Thư mục con trong 03_CV_Apply, nhớ mã thư mục trong tiến trình. */
  const folders = new Map<string, string>();
  async function folder(parent: string, name: string): Promise<string> {
    const key = `${parent}/${name}`;
    const known = folders.get(key);
    if (known) return known;
    const id = await cms.retry(() => deps.drive.ensureFolder(parent, name));
    folders.set(key, id);
    return id;
  }

  /** Chờ tối đa `ms`; quá thì lỗi (lượt gọi Google bên dưới tự dừng theo giới hạn của client). */
  function within<T>(work: Promise<T>, ms: number): Promise<T> {
    work.catch(() => undefined);
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), ms);
    });
    return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
  }

  interface Lookup {
    title: string;
    source: string | null;
  }

  /** Tên vị trí lưu kèm hồ sơ: tên của tin đang hiện nếu mã khớp; không khớp thì chặn (khi bật) hoặc lấy tên form. */
  async function lookupJob(form: ApplicationForm): Promise<Lookup> {
    if (!deps.jobs) return { title: form.jobTitle, source: null };
    let job: { title: string; source?: string } | null;
    try {
      const lookup = deps.jobs.find(form.jobId);
      if (deps.rejectUnknownJob) {
        job = await lookup;
      } else {
        // Công tắc tắt: tên vị trí chỉ là thông tin thêm, không để Google chậm làm treo lượt nộp.
        lookup.catch(() => undefined);
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('job lookup timeout')), deps.jobLookupTimeoutMs ?? 3000);
        });
        job = await Promise.race([lookup, timeout]).finally(() => clearTimeout(timer));
      }
    } catch (err) {
      // Không tra được danh sách tin: khi bật chặn thì không nhận mù; khi tắt thì nhận như trước.
      if (deps.rejectUnknownJob) throw err;
      deps.logger.warn('job_lookup_failed', { jobId: form.jobId });
      return { title: form.jobTitle, source: null };
    }
    if (job) return { title: job.title, source: job.source ?? null };
    if (deps.rejectUnknownJob) throw new AppError('INVALID_INPUT', { fields: { job_id: JOB_CLOSED_MESSAGE }, detail: 'job not visible' });
    return { title: form.jobTitle, source: null };
  }

  /** Tên thư mục của tin trong 03_CV_Apply/<năm>/: mã tin CMS; tin không có trên CMS thì Base-<mã> hoặc Khac-<mã>. */
  function folderName(target: JobTarget, lookup: Lookup): string {
    const safe = target.jobId.replace(/[^A-Za-z0-9_-]/g, '_') || 'khong-ma';
    if (target.kind !== 'absent') return safe;
    return lookup.source === 'base' ? `Base-${safe}` : `Khac-${safe}`;
  }

  async function auditNotInCms(at: Date, id: string, jobId: string): Promise<void> {
    if (!deps.logSheetName) return;
    const line = [vnTimestamp(at), LOG_ACTOR, 'NHAN_UNG_TUYEN', deps.intakeSheetName, id, `Job web ${jobId}`].map(cleanCell);
    await deps.sheets.appendRow(deps.spreadsheetId, deps.logSheetName, line).catch(() => {
      deps.logger.warn('audit_log_failed', { applicationId: id });
    });
  }

  return {
    async submit(form, cv) {
      const lookup = await lookupJob(form);
      const at = now();
      const id = newId(at);
      const started = Date.now();
      const person: Person = {
        name: form.name,
        email: form.email,
        phone: form.phone,
        consent: form.consent,
        utm: [
          ['utm_source', form.utm.source],
          ['utm_medium', form.utm.medium],
          ['utm_campaign', form.utm.campaign],
          ['utm_content', form.utm.content],
          ['utm_term', form.utm.term],
        ]
          .filter(([, v]) => v)
          .map(([k, v]) => `${k}=${v}`)
          .join('; '),
      };

      const outcome = await locked(async () => {
        // Google chậm không được làm treo lượt nộp: quá giờ thì vẫn lưu CV, sổ ghi "lỗi ghi" để TA xử lý.
        const target: JobTarget = await within(cms.classify(form.jobId), deps.jobLookupTimeoutMs ?? 3000).catch(() => {
          deps.logger.warn('cms_job_read_timeout', { applicationId: id });
          return { kind: 'error' as const, jobId: form.jobId };
        });
        // Tên trong sổ giữ như trước (theo tin đang hiện, không thì theo form); tên file CV viết tắt theo tên tin của CMS.
        const jobTitle = lookup.title;
        const fileTitle = target.kind === 'cms' || target.kind === 'closed' ? target.title || lookup.title : lookup.title;
        let decided: Decided | null = null;
        // Sổ ghi "lỗi ghi" trước, chỉ đổi khi CMS đã ghi xong: cập nhật sổ có hỏng thì vẫn ở thế an toàn cho TA.
        let status: string;
        if (target.kind === 'cms') {
          try {
            decided = await within(cms.decide(person, target.jobId), deps.cmsReadTimeoutMs ?? 10_000);
            status = decided.decision.kind === 'duplicate' ? STATUS.duplicate : STATUS.failed;
          } catch {
            deps.logger.warn('cms_read_failed', { applicationId: id });
            status = STATUS.failed;
          }
        } else {
          status = target.kind === 'closed' ? STATUS.closed : target.kind === 'error' ? STATUS.failed : lookup.source === 'base' ? STATUS.base : STATUS.other;
        }

        // 1) CV vào 03_CV_Apply/<năm>/<thư mục tin>/, tên theo quy ước CMS (mã UV khi vào CMS, mã đơn website khi không).
        const parent = await folder(await folder(deps.cvFolderId, vnYear(at)), folderName(target, lookup));
        const decision = decided?.decision ?? null;
        const fileName = cvFileName(decision?.maUv ?? id, fileTitle, at, form.name, cv.extension);
        // Không thử lại: tải lên không an toàn khi gọi lại (hết giờ mà Google đã nhận thì sẽ có hai file).
        const file = await deps.drive.upload({ folderId: parent, name: fileName, mimeType: cv.mimeType, content: cv.content });

        // 2) Một dòng vào sổ nhận hồ sơ. Ghi hỏng thì đưa CV vừa tải vào thùng rác, để không còn CV không có dòng nào trỏ tới.
        let intakeRow: number;
        try {
          intakeRow = await deps.intake.append({
            ma_don_web: id,
            thoi_diem_nop: vnTimestamp(at),
            ho_ten: form.name,
            email: form.email,
            sdt: form.phone,
            job_id_web: form.jobId,
            ten_vi_tri: jobTitle,
            link_cv: file.webViewLink,
            ten_file_cv: cv.originalName,
            nguon: 'Website',
            utm_source: form.utm.source,
            utm_medium: form.utm.medium,
            utm_campaign: form.utm.campaign,
            utm_content: form.utm.content,
            utm_term: form.utm.term,
            referral_id: form.referralId,
            dong_y_du_lieu: form.consent,
            trang_thai_xu_ly: status,
            ma_don_ats: decision?.kind === 'duplicate' ? decision.maDon : '',
          });
        } catch (err) {
          await deps.drive.trash(file.id).catch(() => {
            deps.logger.error('cv_trash_failed', { applicationId: id, fileId: file.id });
          });
          throw err;
        }

        // 3) Hồ sơ vào CMS. Hỏng thì ứng viên vẫn nhận thành công (hồ sơ đã an toàn ở Drive và sổ), sổ ghi "lỗi ghi".
        if (!decided || decided.decision.kind === 'duplicate' || target.kind !== 'cms') {
          if (decided?.decision.kind !== 'duplicate') await auditNotInCms(at, id, form.jobId);
          return { written: null, status };
        }
        const toWrite = decided as Decided & { decision: Exclude<Decided['decision'], { kind: 'duplicate' }> };
        const deadline = Date.now() + cmsWriteBudgetMs;
        let result: Written | null;
        try {
          result = await cms.write(
            {
              applicationId: id,
              jobId: target.jobId,
              jobTitle: fileTitle,
              person,
              at,
              extension: cv.extension,
              maUv: toWrite.decision.maUv,
              fileId: file.id,
              linkCv: file.webViewLink,
              intakeRow,
            },
            toWrite,
            deadline,
          );
        } catch (err) {
          result = err instanceof CmsWriteError ? err.partial : null;
          if (result && result.issuedNew && result.rows.candidate === 0 && result.unknown.length === 0) {
            // Chắc chắn mã UV chưa được ghi ở đâu: CV không mang mã đó (sau này CMS có thể cấp mã ấy cho người khác).
            await cms
              .retry(() => deps.drive.rename(file.id, cvFileName(id, fileTitle, at, form.name, cv.extension)))
              .catch(() => deps.logger.error('cv_rename_failed', { applicationId: id, fileId: file.id }));
          }
        }
        // Mã UV BE vừa cấp mà có thể đã nằm trong ung_vien: kiểm trùng ngay (khi còn thời gian), rồi hẹn kiểm lại.
        const issued = result && mayHoldNewCode(result) ? result : null;
        if (issued && Date.now() < deadline) {
          // Có hạn chót: không làm người nộp chờ lâu; các lần kiểm hẹn sau không có hạn và sẽ làm nốt.
          await cms.fixCodeClash(issued, deadline).catch(() => deps.logger.warn('uv_code_check_deferred', { applicationId: id }));
        }
        // Trạng thái sổ tính sau lượt kiểm mã, từ những gì đã thật sự ghi (không ghi đè mã đơn mới).
        const fields = result ? registerFields(result) : { trang_thai_xu_ly: STATUS.failed, ma_don_ats: '' };
        status = fields.trang_thai_xu_ly;
        await cms
          .retry(() => deps.intake.update(id, intakeRow, fields))
          .then((ok) => (ok ? undefined : deps.logger.error('intake_row_not_found', { applicationId: id })))
          .catch(() => deps.logger.error('intake_update_failed', { applicationId: id }));
        return { written: issued, status };
      });

      // Kiểm lại trùng mã muộn hơn: lượt nhập hàng loạt của CMS có thể cấp mã từ danh sách đọc trước khi BE ghi.
      if (outcome.written) {
        const w = outcome.written;
        for (const ms of recheckDelaysMs) {
          schedule(() => {
            void locked(() => cms.fixCodeClash(w)).catch(() => deps.logger.error('uv_code_check_failed', { applicationId: id }));
          }, ms);
        }
      }

      deps.logger.info('application_received', { applicationId: id, jobId: form.jobId, status: outcome.status, ms: Date.now() - started });
      return { applicationId: id };
    },
  };
}
