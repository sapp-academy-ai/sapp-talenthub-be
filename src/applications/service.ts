import { randomBytes } from 'node:crypto';
import { AppError } from '../errors.js';
import type { Drive } from '../google/drive.js';
import type { Sheets } from '../google/sheets.js';
import type { Logger } from '../logger.js';
import type { CvFile } from './cv.js';
import type { ApplicationForm } from './form.js';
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
  cvFolderId: string;
  /** Tra tin đang hiện theo mã (danh sách tin của trang tuyển dụng). Không có: không đối chiếu, như trước. */
  jobs?: { find(id: string): Promise<{ title: string } | null> };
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

  /** Tên vị trí lưu kèm hồ sơ: tên của tin đang hiện nếu mã khớp; không khớp thì chặn (khi bật) hoặc lấy tên form. */
  async function jobTitleFor(form: ApplicationForm): Promise<string> {
    if (!deps.jobs) return form.jobTitle;
    let job: { title: string } | null;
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
      return form.jobTitle;
    }
    if (job) return job.title;
    if (deps.rejectUnknownJob) throw new AppError('INVALID_INPUT', { fields: { job_id: JOB_CLOSED_MESSAGE }, detail: 'job not visible' });
    return form.jobTitle;
  }

  return {
    async submit(form, cv) {
      const jobTitle = await jobTitleFor(form);
      const at = now();
      const id = newId(at);
      const started = Date.now();

      // 1) CV vào 03_CV_Apply. Tên file: mã đơn + tên gốc, để TA tìm được cả hai chiều.
      const file = await deps.drive.upload({
        folderId: deps.cvFolderId,
        name: `${id} - ${cv.originalName}`,
        mimeType: cv.mimeType,
        content: cv.content,
      });

      // 2) Một dòng vào tab nhận hồ sơ. Ghi hỏng thì đưa CV vừa tải vào thùng rác, để không còn CV không có dòng nào trỏ tới.
      try {
        await deps.intake.append({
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
          trang_thai_xu_ly: 'Mới',
          ma_don_ats: '',
        });
      } catch (err) {
        await deps.drive.trash(file.id).catch(() => {
          deps.logger.error('cv_trash_failed', { applicationId: id, fileId: file.id });
        });
        throw err;
      }

      // 3) Nhật ký TalentHub (không có tên, email, SĐT). Lỗi ở đây không làm hỏng lượt nộp đã lưu xong.
      if (deps.logSheetName) {
        const line = [vnTimestamp(at), LOG_ACTOR, 'NHAN_UNG_TUYEN', deps.intakeSheetName, id, `Job web ${form.jobId}`].map(cleanCell);
        await deps.sheets.appendRow(deps.spreadsheetId, deps.logSheetName, line).catch(() => {
          deps.logger.warn('audit_log_failed', { applicationId: id });
        });
      }

      deps.logger.info('application_received', { applicationId: id, jobId: form.jobId, ms: Date.now() - started });
      return { applicationId: id };
    },
  };
}
