import { JOB_ID, jobTypeOf, parseDate, slugify, text } from './text.js';
import { records } from './table.js';
import type { Job, JobLocation, JobSalary } from './types.js';

/**
 * Tab tin Base trong ATS_Data, do script Apps Script của HR (repo sapp-talenthub-demo) ghi.
 * Cấu trúc: kb/decisions/2026-12-21-sync-base-o-talenthub.md. BE chỉ đọc tab này.
 */
export const BASE_REQUIRED = ['ma_tin', 'ten_vi_tri', 'ngay_mo', 'han_nop'] as const;

function locations(raw: unknown): JobLocation[] {
  const s = String(raw ?? '').trim();
  if (!s) return [];
  try {
    const parsed: unknown = JSON.parse(s);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item: unknown) => {
      if (typeof item !== 'object' || item === null) return [];
      const name = text((item as Record<string, unknown>).name);
      if (!name) return [];
      return [{ name, address: text((item as Record<string, unknown>).address) }];
    });
  } catch {
    return []; // ô hỏng: tin vẫn hiện, không có địa điểm
  }
}

function amount(raw: unknown): number | null {
  if (raw === '' || raw === null || raw === undefined) return null;
  const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Mã tiền tệ ISO 4217 viết hoa (hợp đồng API) từ giá trị Base, và chữ hiện trong chuỗi lương. */
const ISO_CURRENCY: Record<string, string> = { VND: 'VND', USD: 'USD', JPY: 'JPY', BAHT: 'THB', THB: 'THB' };
const CURRENCY_LABEL: Record<string, string> = { VND: 'VNĐ' };

/** Lương: luong_text nếu có; không thì ghép "min — max <tiền tệ>" như trang Base; không có gì thì "Thương lượng". */
export function salaryOf(r: Record<string, unknown>): JobSalary {
  const min = amount(r.luong_min);
  const max = amount(r.luong_max);
  const raw = text(r.tien_te)?.toUpperCase() ?? null;
  const currency = raw ? (ISO_CURRENCY[raw] ?? raw) : null;
  const given = text(r.luong_text);
  if (given) return { text: given, min, max, currency };
  if (min === null && max === null) return { text: 'Thương lượng', min, max, currency };
  const fmt = (n: number) => n.toLocaleString('en-US');
  const unit = currency ? ` ${CURRENCY_LABEL[currency] ?? currency}` : '';
  const range = min !== null && max !== null ? `${fmt(min)} — ${fmt(max)}` : min !== null ? `Từ ${fmt(min)}` : `Đến ${fmt(max!)}`;
  return { text: `${range}${unit}`, min, max, currency };
}

/** Giá trị cột trang_thai (so sau khi bỏ khoảng trắng thừa, không phân biệt hoa thường) nghĩa là tin đang tuyển. */
const BASE_OPEN_STATUS = new Set(['mở', 'đang tuyển', 'open', 'active']);

function isOpenStatus(raw: unknown): boolean {
  return BASE_OPEN_STATUS.has(String(raw ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase());
}

/**
 * Tin Base đang hiện: dòng đủ mã hợp lệ, tên, ngày đọc được, hôm nay (giờ VN) không sau han_nop (kiểm ngày mở ở
 * catalog lúc trả, để bản đệm đọc từ hôm trước vẫn đúng). Tab có cột trang_thai (tuỳ chọn): chỉ dòng "đang tuyển"
 * mới hiện, ô trống hay giá trị khác thì ẩn; tab không có cột này: mọi dòng hợp lệ hiện như trước.
 */
export function baseJobs(values: unknown[][], today: string, tab = 'tin_base'): Job[] {
  const jobs: Job[] = [];
  for (const r of records(values, BASE_REQUIRED, tab)) {
    const id = String(r.ma_tin ?? '').trim();
    const title = text(r.ten_vi_tri);
    const openDate = parseDate(r.ngay_mo);
    const deadline = parseDate(r.han_nop);
    if (!JOB_ID.test(id) || !title || !openDate || !deadline) continue;
    if (today > deadline) continue;
    if ('trang_thai' in r && !isOpenStatus(r.trang_thai)) continue;
    const html = String(r.jd_html ?? '').trim();
    jobs.push({
      id,
      source: 'base',
      slug: slugify(title),
      title,
      department: text(r.phong_ban),
      team: null,
      locations: locations(r.dia_diem_json),
      jobType: jobTypeOf(r.loai_hinh),
      level: text(r.cap_bac),
      salary: salaryOf(r),
      openDate,
      deadline,
      description: html ? { kind: 'html', html } : { kind: 'none', reason: 'no jd_html' },
    });
  }
  return jobs;
}
