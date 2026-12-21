import type { JobTypeCode } from './types.js';

const TZ = 'Asia/Ho_Chi_Minh';

/** Mã tin hợp lệ (hợp đồng: chỉ A-Za-z0-9_-). Mã khác: tin không hiện, đường dẫn trả 404. */
export const JOB_ID = /^[A-Za-z0-9_-]{1,40}$/;

/** Hôm nay theo giờ Việt Nam, YYYY-MM-DD (máy chủ chạy UTC vẫn đúng). */
export function vnToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function iso(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (y < 2000 || y > 2100) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Đọc một ngày về YYYY-MM-DD giờ VN. Nhận:
 * - số serial của Google Sheets (ngày từ 30/12/1899; phần lẻ là giờ, bỏ qua),
 * - chuỗi `YYYY-MM-DD` (có thể kèm giờ phía sau), `DD/MM/YYYY`,
 * - dấu thời gian ISO có múi giờ (`…T17:00:00Z`, `…+00:00`): đổi sang ngày giờ VN,
 * - dấu thời gian Unix tính bằng giây (chuỗi hay số ≥ 10^9), đổi sang ngày giờ VN.
 * Không đọc được: null.
 */
export function parseDate(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value >= 1e9) return vnToday(new Date(value * 1000));
    if (value > 0 && value < 100_000) {
      const ms = Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000;
      const d = new Date(ms);
      return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
    return null;
  }
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (/^\d{9,11}$/.test(s)) return parseDate(Number(s));
  const t = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)$/i.exec(s);
  if (t) {
    // Có múi giờ: đổi sang ngày giờ VN. Ngày phải có thật (30/02 bị từ chối như ở nhánh chỉ có ngày).
    const [, y, mo, d, hh, mi, ss = '00', zone] = t;
    if (!iso(Number(y), Number(mo), Number(d)) || Number(hh) > 23 || Number(mi) > 59 || Number(ss) > 59) return null;
    const z = zone!.toUpperCase() === 'Z' ? 'Z' : `${zone!.slice(0, 3)}:${zone!.slice(3).replace(':', '').padEnd(2, '0')}`;
    const date = new Date(`${y}-${mo}-${d}T${hh}:${mi}:${ss}${z}`);
    return Number.isNaN(date.getTime()) ? null : vnToday(date);
  }
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[ T])/.exec(s);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:$|\s)/.exec(s);
  if (m) return iso(Number(m[3]), Number(m[2]), Number(m[1]));
  return null;
}

/** Bỏ dấu tiếng Việt, chữ thường. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

/** Slug cho đường dẫn: không dấu, chữ thường, gạch nối, tối đa 80 ký tự. */
export function slugify(title: string): string {
  const slug = fold(title)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return slug || 'tin-tuyen-dung';
}

export const JOB_TYPE_LABELS: Record<JobTypeCode, string> = {
  ft: 'Toàn thời gian',
  pt: 'Bán thời gian',
  intern: 'Thực tập',
  fl: 'Freelancer',
  other: 'Khác',
};

/** Loại hình từ TalentHub (chữ tiếng Việt) hay Base (mã ft/pt/fl…, chữ tiếng Anh). */
export function jobTypeOf(raw: unknown): { code: JobTypeCode; label: string } {
  const s = fold(String(raw ?? '').trim());
  const code: JobTypeCode =
    s === 'ft' || s === 'fulltime' || s === 'full-time' || s === 'toan thoi gian'
      ? 'ft'
      : s === 'pt' || s === 'parttime' || s === 'part-time' || s === 'ban thoi gian'
        ? 'pt'
        : s === 'it' || s === 'intern' || s === 'internship' || s === 'thuc tap'
          ? 'intern'
          : s === 'fl' || s === 'freelancer' || s === 'freelance'
            ? 'fl'
            : 'other';
  return { code, label: JOB_TYPE_LABELS[code] };
}

/** Ô chữ: trim, gộp khoảng trắng; rỗng → null. */
export function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).replace(/\s+/g, ' ').trim();
  return s ? s : null;
}
