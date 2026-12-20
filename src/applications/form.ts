import { z } from 'zod';
import { AppError } from '../errors.js';

/**
 * Các trường form ứng tuyển của FE1 (site/job/*.html, form#appform) mà BE nhận.
 * Cố ý KHÔNG đọc `gender`: TalentHub cấm lưu giới tính, tuổi, hôn nhân, quê quán (COT_CAM trong B1_KhoiTao.gs).
 * Các trường kỹ thuật của Base (csrf_token, form_id, token, sig, captcha…) cũng bị bỏ qua.
 */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Tối đa ${max} ký tự.`)
    .optional()
    .transform((v) => v ?? '');

const schema = z.object({
  name: z.string({ error: 'Vui lòng nhập họ tên.' }).trim().min(2, 'Vui lòng nhập họ tên.').max(120, 'Họ tên quá dài.'),
  email: z
    .string({ error: 'Vui lòng nhập email.' })
    .trim()
    .toLowerCase()
    .max(254, 'Email quá dài.')
    .pipe(z.email('Email chưa đúng định dạng.')),
  phone: z
    .string({ error: 'Vui lòng nhập số điện thoại.' })
    .transform((v) => v.replace(/[\s.\-()]/g, ''))
    .pipe(z.string().regex(/^\+?\d{9,15}$/, 'Số điện thoại chưa đúng.')),
  job_id: z
    .string({ error: 'Thiếu mã vị trí ứng tuyển.' })
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/, 'Mã vị trí không hợp lệ.'),
  job_title: optionalText(200),
  utm_source: optionalText(200),
  utm_medium: optionalText(200),
  utm_campaign: optionalText(200),
  utm_content: optionalText(200),
  utm_term: optionalText(200),
  referral_id: optionalText(100),
  consent_response: optionalText(50),
});

export interface ApplicationForm {
  name: string;
  email: string;
  phone: string;
  jobId: string;
  jobTitle: string;
  utm: { source: string; medium: string; campaign: string; content: string; term: string };
  referralId: string;
  /** Ứng viên đã tick đồng ý xử lý dữ liệu (cột dong_y_du_lieu). */
  consent: boolean;
}

const CONSENT_YES = new Set(['1', 'true', 'yes', 'on', 'agree', 'accepted', 'đồng ý']);

/** Lấy giá trị đầu tiên nếu một trường bị gửi nhiều lần. */
function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

/** Kiểm tra form; sai thì ném AppError INVALID_INPUT kèm lời nhắc theo từng trường (không lặp lại giá trị đã nhập). */
export function parseApplicationForm(body: Record<string, unknown>): ApplicationForm {
  const input = Object.fromEntries(Object.keys(schema.shape).map((key) => [key, first(body[key])]));
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? 'form');
      fields[key] ??= issue.message;
    }
    throw new AppError('INVALID_INPUT', { fields });
  }
  const d = parsed.data;
  return {
    name: d.name.replace(/\s+/g, ' '),
    email: d.email,
    phone: d.phone,
    jobId: d.job_id,
    jobTitle: d.job_title,
    utm: { source: d.utm_source, medium: d.utm_medium, campaign: d.utm_campaign, content: d.utm_content, term: d.utm_term },
    referralId: d.referral_id,
    consent: CONSENT_YES.has(d.consent_response.toLowerCase()),
  };
}
