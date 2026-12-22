import { driveFileId } from '../google/drive.js';
import { JOB_ID, jobTypeOf, parseDate, slugify, text } from './text.js';
import { records } from './table.js';
import type { Job, JobDescriptionRef } from './types.js';

/** Cột tab `job` của TalentHub mà BE cần (mô hình 1.1: B1_KhoiTao.gs + B2b_DuLieu.gs). */
export const TALENTHUB_REQUIRED = ['ma_job', 'ten_vi_tri', 'trang_thai', 'che_do_hien_thi', 'ngay_mo', 'han_dang_web'] as const;

const OPEN = 'Mở';
const PUBLIC = 'Công khai';

/** Địa điểm TalentHub là ô chữ tự do; nhiều nơi ngăn bằng ";" hoặc xuống dòng. Chưa có địa chỉ (null). */
function locations(raw: unknown): Job['locations'] {
  return String(raw ?? '')
    .split(/[;\n]/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((name) => ({ name, address: null }));
}

function description(link: unknown): JobDescriptionRef {
  const s = String(link ?? '').trim();
  if (!s) return { kind: 'none', reason: 'no link_jd' };
  const id = driveFileId(s);
  return id ? { kind: 'gdoc', fileId: id } : { kind: 'none', reason: 'link_jd is not a Google Drive link' };
}

/**
 * Tin TalentHub đang hiện trên web: trang_thai "Mở", che_do_hien_thi "Công khai", hôm nay (giờ VN) không sau
 * han_dang_web (và không trước ngay_mo: catalog kiểm lúc trả); thiếu mã hợp lệ, tên, ngày mở hay hạn đọc được thì không hiện. Không trả trường nội bộ nào
 * (TA, HM, số lượng, SLA, order…): các cột đó không được đọc ra khỏi hàm này.
 */
export function talentHubJobs(values: unknown[][], today: string, tab = 'job'): Job[] {
  const jobs: Job[] = [];
  for (const r of records(values, TALENTHUB_REQUIRED, tab)) {
    const id = String(r.ma_job ?? '').trim();
    const title = text(r.ten_vi_tri);
    const openDate = parseDate(r.ngay_mo);
    const deadline = parseDate(r.han_dang_web);
    if (!JOB_ID.test(id) || !title || !openDate || !deadline) continue;
    if (String(r.trang_thai ?? '').trim() !== OPEN || String(r.che_do_hien_thi ?? '').trim() !== PUBLIC) continue;
    if (today > deadline) continue;
    jobs.push({
      id,
      source: 'talenthub',
      slug: slugify(title),
      title,
      department: text(r.khoi),
      team: text(r.bo_phan),
      locations: locations(r.dia_diem),
      jobType: jobTypeOf(r.loai_hinh),
      level: text(r.cap_bac),
      // Thu nhập: nguyên ô khung_luong (spec, mục Cần làm rõ 3); TA chỉ ghi phần công khai.
      salary: { text: text(r.khung_luong) ?? 'Thương lượng', min: null, max: null, currency: null },
      openDate,
      deadline,
      description: description(r.link_jd),
    });
  }
  return jobs;
}
