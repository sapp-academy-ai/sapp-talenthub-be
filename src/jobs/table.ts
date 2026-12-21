import { AppError } from '../errors.js';

/**
 * Đổi giá trị một tab (dòng 0 là tiêu đề) thành bản ghi theo TÊN cột: TA thêm cột hay đổi thứ tự cột vẫn đọc đúng.
 * Thiếu cột bắt buộc: dừng với lỗi nêu tên cột (không đoán, không trả dữ liệu lệch). Tab rỗng hoàn toàn: không có bản ghi.
 */
export function records(values: unknown[][], required: readonly string[], tab: string): Record<string, unknown>[] {
  if (values.length === 0) return [];
  const header = (values[0] ?? []).map((h) => String(h ?? '').trim());
  const missing = required.filter((c) => !header.includes(c));
  if (missing.length) throw new AppError('UPSTREAM_FAILED', { detail: `tab "${tab}" is missing columns: ${missing.join(', ')}` });
  return values.slice(1).map((row) => {
    const rec: Record<string, unknown> = {};
    header.forEach((name, i) => {
      if (name && !(name in rec)) rec[name] = row[i] ?? '';
    });
    return rec;
  });
}
