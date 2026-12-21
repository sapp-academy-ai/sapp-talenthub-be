import { AppError } from '../errors.js';
import type { Cell, Sheets } from '../google/sheets.js';

/**
 * Cột của tab nhận hồ sơ từ website (mặc định `ung_tuyen_website`) trong ATS_Data.
 * Đặt tên theo kiểu của TalentHub (snake_case tiếng Việt không dấu). Không có cột giới tính, tuổi, hôn nhân, quê quán.
 * Sổ nhận hồ sơ: mỗi lần nộp một dòng. `trang_thai_xu_ly` cho biết hồ sơ đã vào CMS chưa (STATUS của cms-intake.ts),
 * `ma_don_ats` là mã đơn trong don_ung_tuyen.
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
  /** Thêm một dòng, trả về số dòng (đếm từ 1; 0 khi Google không nói). */
  append(row: IntakeRow): Promise<number>;
  /**
   * Sửa vài ô (trạng thái xử lý, mã đơn CMS) của dòng có `ma_don_web` = `applicationId`. `row` là chỗ dòng được ghi;
   * TA đã xoá, chèn dòng thì tìm lại theo mã. Không thấy thì không sửa gì.
   */
  update(applicationId: string, row: number, fields: Partial<IntakeRow>): Promise<boolean>;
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

  function columns(): Promise<string[]> {
    // Chuẩn bị một lần cho cả tiến trình; lỗi thì lần sau thử lại.
    header ??= prepare().catch((err: unknown) => {
      header = undefined;
      throw err;
    });
    return header;
  }

  return {
    async append(row) {
      const cols = await columns();
      const values = cols.map((c) => (c in row ? cleanCell(row[c as IntakeColumn]) : ''));
      // Bỏ ô trống ở cuối để không đè lên các cột TA tự thêm bên phải (append chỉ ghi tới ô cuối có giá trị).
      while (values.length && values[values.length - 1] === '') values.pop();
      return sheets.appendRow(spreadsheetId, title, values);
    },

    async update(applicationId, row, fields) {
      const cols = await columns();
      const idCol = cols.indexOf('ma_don_web');
      let target = 0;
      if (row > 1 && String((await sheets.readRow(spreadsheetId, title, row))[idCol] ?? '').trim() === applicationId) target = row;
      if (!target) {
        const values = await sheets.readValues(spreadsheetId, title);
        const at = values.findIndex((r, i) => i > 0 && String(r[idCol] ?? '').trim() === applicationId);
        target = at > 0 ? at + 1 : 0;
      }
      if (!target) return false;
      row = target;
      const cells = Object.entries(fields)
        .map(([c, v]) => ({ title, row, col: cols.indexOf(c), value: cleanCell(v as Cell) }))
        .filter((w) => w.col >= 0);
      await sheets.writeCells(spreadsheetId, cells);
      return true;
    },
  };
}
