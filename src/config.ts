import { z } from 'zod';

/** Đuôi file CV BE biết kiểm tra nội dung. */
export const CV_TYPES = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
} as const;
export type CvExtension = keyof typeof CV_TYPES;

const list = (value: string) =>
  value
    .split(/[,;]/)
    .map((item) => item.trim())
    .filter(Boolean);

const required = (name: string) => z.string({ error: `${name} là bắt buộc.` }).trim().min(1, `${name} là bắt buộc.`);

/** '' (tắt), https://…, hoặc http:// tới localhost / 127.0.0.1 (chạy thử trên máy). */
function isSafeFeUrl(v: string): boolean {
  if (v === '') return true;
  try {
    const u = new URL(v);
    if (u.protocol === 'https:') return u.hostname !== '';
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

/** Tuổi tối đa mặc định của bản tin (giây): tin đóng biến trong khoảng này dù không có lệnh làm mới. */
const DEFAULT_MAX_AGE_SECONDS = 120;

const emptyToUndefined = (v: unknown) => (v === '' ? undefined : v);

const schema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    /** Số proxy đứng trước BE (nginx, Cloudflare…), để lấy đúng IP người gửi. 0 = không có proxy. */
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    /** Các origin của trang tuyển dụng được gọi BE từ trình duyệt, ngăn bằng dấu phẩy. Để trống = không mở CORS. */
    CORS_ALLOWED_ORIGINS: z.string().default('').transform(list),

    GOOGLE_OAUTH_CLIENT_ID: required('GOOGLE_OAUTH_CLIENT_ID'),
    GOOGLE_OAUTH_CLIENT_SECRET: required('GOOGLE_OAUTH_CLIENT_SECRET'),
    GOOGLE_OAUTH_REFRESH_TOKEN: required('GOOGLE_OAUTH_REFRESH_TOKEN'),
    GOOGLE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(30_000),

    /** ID file ATS_Data (đoạn giữa /d/ và /edit trong link). */
    ATS_DATA_SPREADSHEET_ID: required('ATS_DATA_SPREADSHEET_ID'),
    /** Tab nhận hồ sơ từ website; BE tự tạo nếu chưa có. */
    ATS_INTAKE_SHEET_NAME: z.string().trim().min(1).max(100).default('ung_tuyen_website'),
    /** Tab nhật ký của TalentHub. Để trống = không ghi nhật ký. */
    ATS_LOG_SHEET_NAME: z.string().trim().max(100).default('nhat_ky'),
    /** ID thư mục 03_CV_Apply trên Drive. */
    CV_APPLY_FOLDER_ID: required('CV_APPLY_FOLDER_ID'),

    /** Tab tin của TalentHub trong ATS_Data. Để trống = tắt nguồn TalentHub. */
    JOBS_TALENTHUB_SHEET_NAME: z.string().trim().max(100).default('job'),
    /** Tab tin Base do script Apps Script của HR ghi (kb/decisions/2026-12-21-sync-base-o-talenthub.md). Để trống = tắt nguồn Base. */
    JOBS_BASE_SHEET_NAME: z.string().trim().max(100).default('tin_base'),
    /** Bản tin dưới tuổi này (giây) dùng thẳng; quá tuổi thì trả ngay bản cũ và đọc lại ở nền. */
    JOBS_CACHE_SECONDS: z.coerce.number().int().min(10).max(3600).default(60),
    /**
     * Tuổi tối đa (giây) của bản tin được trả mà không chờ: quá tuổi này, lượt hỏi kế tiếp chờ đọc lại (tối đa
     * JOBS_REFRESH_WAIT_SECONDS). Không đặt: 120. Khoảng đệm JOBS_CACHE_SECONDS lớn hơn mức này bị kẹp xuống một nửa mức này (có cảnh báo).
     */
    JOBS_CACHE_MAX_AGE_SECONDS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(10).max(7200).optional()),
    /** Hạn chờ đọc lại (giây) khi bản tin quá tuổi tối đa; hết hạn vẫn trả bản tốt gần nhất. */
    JOBS_REFRESH_WAIT_SECONDS: z.coerce.number().int().min(1).max(30).default(5),
    /** Khoá của POST /api/jobs/refresh (header x-refresh-secret). Để trống = lệnh làm mới không tồn tại (404). */
    JOBS_REFRESH_SECRET: z
      .string()
      .trim()
      .default('')
      .refine((v) => v === '' || v.length >= 16, 'JOBS_REFRESH_SECRET cần ít nhất 16 ký tự (hoặc để trống để tắt lệnh làm mới).'),
    /** Khoảng nghỉ tối thiểu (giây) giữa hai lần đọc Google thật theo lệnh làm mới; gọi sớm hơn được hẹn một lượt đọc chung (trả 202). */
    JOBS_REFRESH_MIN_INTERVAL_SECONDS: z.coerce.number().int().min(1).max(3600).default(10),
    /** Địa chỉ FE nhận yêu cầu làm mới sau khi BE làm mới xong (POST, khoá trong header). Để trống = bỏ qua bước này. */
    JOBS_FE_REVALIDATE_URL: z
      .string()
      .trim()
      .default('')
      .refine(isSafeFeUrl, 'JOBS_FE_REVALIDATE_URL cần là địa chỉ https (http chỉ cho localhost hay 127.0.0.1).'),
    /** Khoá gửi kèm (header x-revalidate-secret) khi gọi JOBS_FE_REVALIDATE_URL. */
    JOBS_FE_REVALIDATE_SECRET: z.string().trim().default(''),
    /** true: hồ sơ gửi mã không phải tin đang hiện bị từ chối. Mặc định tắt để form đang chạy (mã Base) không hỏng. */
    APPLICATIONS_REJECT_UNKNOWN_JOB: z
      .enum(['true', 'false', '1', '0', ''])
      .default('false')
      .transform((v) => v === 'true' || v === '1'),

    CV_MAX_SIZE_MB: z.coerce.number().int().min(1).max(25).default(10),
    /** Đuôi CV được nhận, khớp khoá cv_dinh_dang_cho_phep trong cau_hinh của TalentHub. */
    CV_ALLOWED_EXTENSIONS: z
      .string()
      .default('pdf;doc;docx')
      .transform((value) => list(value).map((ext) => ext.toLowerCase().replace(/^\./, '')))
      .refine((exts) => exts.length > 0, 'CV_ALLOWED_EXTENSIONS cần ít nhất một đuôi file.')
      .refine((exts) => exts.every((ext) => ext in CV_TYPES), `CV_ALLOWED_EXTENSIONS chỉ nhận: ${Object.keys(CV_TYPES).join(', ')}.`),
  })
  .transform((env) => ({ ...env, JOBS_CACHE_MAX_AGE_SECONDS: env.JOBS_CACHE_MAX_AGE_SECONDS ?? DEFAULT_MAX_AGE_SECONDS }));

export type AppConfig = Omit<z.output<typeof schema>, 'CV_ALLOWED_EXTENSIONS'> & {
  CV_ALLOWED_EXTENSIONS: CvExtension[];
};

/**
 * Đọc cấu hình từ biến môi trường; sai thì ném một lỗi liệt kê mọi chỗ sai (không in giá trị).
 * Khoảng đệm JOBS_CACHE_SECONDS lớn hơn tuổi tối đa (vd. .env cũ đặt 300) không làm BE hỏng: kẹp xuống một nửa tuổi tối đa
 * và báo qua `onWarning`.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env, onWarning: (message: string) => void = () => undefined): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `- ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Cấu hình chưa đúng:\n${problems.join('\n')}`);
  }
  const config = parsed.data as AppConfig;
  if (config.JOBS_CACHE_SECONDS > config.JOBS_CACHE_MAX_AGE_SECONDS) {
    const clamped = Math.max(1, Math.floor(config.JOBS_CACHE_MAX_AGE_SECONDS / 2));
    onWarning(
      `JOBS_CACHE_SECONDS=${config.JOBS_CACHE_SECONDS} lớn hơn JOBS_CACHE_MAX_AGE_SECONDS=${config.JOBS_CACHE_MAX_AGE_SECONDS}: dùng ${clamped} giây làm khoảng đệm (một nửa tuổi tối đa, để vẫn còn đoạn trả bản cũ trong lúc đọc lại ở nền).`,
    );
    config.JOBS_CACHE_SECONDS = clamped;
  }
  return config;
}
