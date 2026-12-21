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

const schema = z.object({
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
  /** Bao lâu đọc lại tin và JD từ Google (giây). */
  JOBS_CACHE_SECONDS: z.coerce.number().int().min(10).max(3600).default(300),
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
});

export type AppConfig = Omit<z.output<typeof schema>, 'CV_ALLOWED_EXTENSIONS'> & {
  CV_ALLOWED_EXTENSIONS: CvExtension[];
};

/** Đọc cấu hình từ biến môi trường; sai thì ném một lỗi liệt kê mọi chỗ sai (không in giá trị). */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `- ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Cấu hình chưa đúng:\n${problems.join('\n')}`);
  }
  return parsed.data as AppConfig;
}
