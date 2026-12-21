/**
 * Luật của CMS TalentHub (repo sapp-talenthub-test, B5_UngVien.gs) chép sang BE, để hồ sơ website giống hệt hồ sơ TA
 * tự thêm: chuẩn hoá email, SĐT, họ tên khi tìm trùng; mã ứng viên; viết tắt vị trí và tên file CV.
 * Spec: kb/specs/2026-12-21-ghi-ho-so-theo-cau-truc-cms.md.
 */

/** Bỏ dấu tiếng Việt (boDau_). */
export function stripAccents(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}

/** chuanEmail_: bỏ khoảng trắng hai đầu, chữ thường. */
export function normEmail(s: unknown): string {
  return String(s ?? '').trim().toLowerCase();
}

/** chuanSdt_: chỉ giữ chữ số, lấy 9 số cuối; ít hơn 9 số thì coi như không có. */
export function normPhone(s: unknown): string {
  const d = String(s ?? '').replace(/\D/g, '');
  return d.length >= 9 ? d.slice(-9) : '';
}

/** chuanTen_: bỏ dấu, chữ thường, gộp khoảng trắng. */
export function normName(s: unknown): string {
  return stripAccents(String(s ?? '')).toLowerCase().replace(/\s+/g, ' ').trim();
}

/** vietTat_: chữ đầu mỗi từ, bỏ dấu, tối đa 6 ký tự (vd "FBP Procurement Part-time" → FPP); rỗng thì VT. */
export function abbreviate(title: string): string {
  return (
    stripAccents(title)
      .replace(/[^A-Za-z0-9 ]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase())
      .join('')
      .slice(0, 6) || 'VT'
  );
}

/** Ngày dạng ddMMyyyy theo giờ Việt Nam. */
export function vnDdMmYyyy(date: Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(date)
      .map((x) => [x.type, x.value]),
  );
  return `${p.day}${p.month}${p.year}`;
}

/** Năm theo giờ Việt Nam (thư mục 03_CV_Apply/<năm>). */
export function vnYear(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric' }).format(date);
}

/**
 * tenFileCv_: <mã>_<viết tắt vị trí>_<nguồn>_<ddMMyyyy>_<Họ_Tên không dấu>.<đuôi>.
 * Mã là mã UV khi hồ sơ vào CMS, mã đơn website khi không (tin Base, tin đóng).
 */
export function cvFileName(code: string, jobTitle: string, date: Date, fullName: string, extension: string): string {
  const name = stripAccents(fullName).replace(/[^A-Za-z0-9 ]/g, '').trim().replace(/\s+/g, '_');
  return `${[code, abbreviate(jobTitle), 'Website', vnDdMmYyyy(date), name].join('_')}.${extension.toLowerCase()}`;
}

/** Mã UV có dạng đúng của CMS: "UV" + chữ số (phân biệt hoa thường như maUvKeTiep_). */
const UV_CODE = /^UV(\d+)$/;

/** maUvKeTiep_: số lớn nhất trong các mã UV đúng dạng, cộng 1, đủ 5 chữ số (không cắt khi vượt 99999). */
export function nextUvCode(codes: Iterable<unknown>): string {
  let max = 0;
  for (const c of codes) {
    const m = UV_CODE.exec(String(c ?? '').trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `UV${String(max + 1).padStart(5, '0')}`;
}

export interface CandidateRow {
  ma_uv: string;
  ho_ten: string;
  email: string;
  sdt: string;
  black_list: boolean;
}

export type DuplicateMatch =
  | { kind: 'none' }
  | { kind: 'same'; maUv: string; blackList: boolean }
  | { kind: 'name'; maUv: string; blackList: boolean };

/**
 * Tìm ứng viên trùng (timTrung_, quyết định ngày 21/12 cho hồ sơ website):
 * - email hoặc 9 số cuối SĐT trùng → gộp vào ứng viên đó (email trùng được ưu tiên trước SĐT, dòng trên trước dòng dưới);
 * - không trùng email, SĐT mà trùng họ tên đã chuẩn hoá → ứng viên mới, đánh dấu cần TA kiểm tra.
 */
export function findDuplicate(rows: CandidateRow[], person: { name: string; email: string; phone: string }): DuplicateMatch {
  const em = normEmail(person.email);
  const ph = normPhone(person.phone);
  const nm = normName(person.name);
  const withCode = rows.filter((r) => r.ma_uv.trim() !== '');
  const byEmail = em ? withCode.find((r) => normEmail(r.email) === em) : undefined;
  const byPhone = !byEmail && ph ? withCode.find((r) => normPhone(r.sdt) === ph) : undefined;
  const same = byEmail ?? byPhone;
  if (same) return { kind: 'same', maUv: same.ma_uv.trim(), blackList: same.black_list };
  const byName = nm ? withCode.find((r) => normName(r.ho_ten) === nm) : undefined;
  if (byName) return { kind: 'name', maUv: byName.ma_uv.trim(), blackList: byName.black_list };
  return { kind: 'none' };
}

/** laTrue_ của CMS. */
export function isTrue(v: unknown): boolean {
  return v === true || String(v ?? '').toUpperCase() === 'TRUE';
}
