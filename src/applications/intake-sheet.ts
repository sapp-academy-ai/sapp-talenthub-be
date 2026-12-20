import { AppError } from '../errors.js';
import type { Cell, Sheets } from '../google/sheets.js';

/**
 * Cột của tab nhận hồ sơ từ website (mặc định `ung_tuyen_website`) trong ATS_Data.
 * Đặt tên theo kiểu của TalentHub (snake_case tiếng Việt không dấu). Không có cột giới tính, tuổi, hôn nhân, quê quán.
 * `trang_thai_xu_ly` và `ma_don_ats` để TA (hoặc luồng sau này) đánh dấu khi đã chuyển vào ung_vien / don_ung_tuyen.
 */
export const INTAKE_COLUMNS = [
  'ma_don_web',
  'thoi_diem_nop',
  'ho_ten',
  'email',
  'sdt',
  'job_id_web',
  'ten_vi_tri',
  'link_cv',
  'ten_file_cv',
  'nguon',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'referral_id',
  'dong_y_du_lieu',
  'trang_thai_xu_ly',
  'ma_don_ats',
] as const;

export type IntakeColumn = (typeof INTAKE_COLUMNS)[number];
export type IntakeRow = Record<IntakeColumn, Cell>;

/** Giống lamSachO_ của TalentHub: bỏ xuống dòng, cắt 500 ký tự, chặn chuỗi mở đầu bằng = + - @ thành công thức. */
export function cleanCell(value: Cell): Cell {
  if (typeof value !== 'string') return value;
  const v = value.replace(/[\r\n]+/g, ' ').slice(0, 500);
  return /^[=+\-@]/.test(v) ? `'${v}` : v;
}

export interface IntakeSheet {
  append(row: IntakeRow): Promise<void>;
}

/**
 * Ghi vào tab nhận hồ sơ. Lần đầu: tạo tab nếu chưa có, ghi tiêu đề nếu tab trống.
 * Dòng được xếp theo TÊN cột ở dòng 1, nên TA thêm cột hay đổi thứ tự cột vẫn ghi đúng chỗ.
 * Tab thiếu cột nào của BE thì dừng (không đoán, không ghi đè tiêu đề), giống cách B1 báo "LỆCH CỘT".
 */
export function intakeSheet(sheets: Sheets, spreadsheetId: string, title: string): IntakeSheet {
  let header: Promise<string[]> | undefined;

  async function prepare(): Promise<string[]> {
    const titles = await sheets.listSheetTitles(spreadsheetId);
    if (!titles.includes(title)) {
      await sheets.addSheet(spreadsheetId, title);
    }
    let current = await sheets.readHeader(spreadsheetId, title);
    if (current.every((c) => c.trim() === '')) {
      await sheets.writeHeader(spreadsheetId, title, [...INTAKE_COLUMNS]);
      current = [...INTAKE_COLUMNS];
    }
    const trimmed = current.map((c) => c.trim());
    const missing = INTAKE_COLUMNS.filter((c) => !trimmed.includes(c));
    if (missing.length) {
      throw new AppError('UPSTREAM_FAILED', { detail: `intake sheet "${title}" is missing columns: ${missing.join(', ')}` });
    }
    return trimmed;
  }

  return {
    async append(row) {
      // Chuẩn bị một lần cho cả tiến trình; lỗi thì lần sau thử lại.
      header ??= prepare().catch((err: unknown) => {
        header = undefined;
        throw err;
      });
      const columns = await header;
      const values = columns.map((c) => (c in row ? cleanCell(row[c as IntakeColumn]) : ''));
      // Bỏ ô trống ở cuối để không đè lên các cột TA tự thêm bên phải (append chỉ ghi tới ô cuối có giá trị).
      while (values.length && values[values.length - 1] === '') values.pop();
      await sheets.appendRow(spreadsheetId, title, values);
    },
  };
}
