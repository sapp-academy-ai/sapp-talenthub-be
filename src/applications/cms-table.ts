import { AppError } from '../errors.js';
import type { Cell, CellWrite, Sheets } from '../google/sheets.js';

/**
 * Giá trị ghi vào tab của CMS. CMS ghi bằng Apps Script (appendRow/setValue): ngày là ô ngày thật, chữ là chữ.
 * BE ghi kiểu USER_ENTERED để giống vậy: ngày thành ô ngày giờ (theo múi giờ bảng tính, Asia/Ho_Chi_Minh như CMS),
 * mọi chữ bị ép thành chữ bằng dấu "'" đầu (SĐT "09…" không mất số 0, họ tên không thành ngày hay công thức).
 */
export type CmsValue = string | boolean | { date: Date };

/** Giống lamSachO_ của CMS: bỏ xuống dòng, cắt 500 ký tự. */
function cleanText(v: string): string {
  return v.replace(/[\r\n]+/g, ' ').slice(0, 500);
}

/** "yyyy-MM-dd HH:mm:ss" giờ Việt Nam: Sheets (USER_ENTERED) hiểu thành ô ngày giờ. */
export function vnDateTime(date: Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

/** Mã hoá một giá trị cho USER_ENTERED. */
export function encodeCms(v: CmsValue): Cell {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'object') return vnDateTime(v.date);
  const t = cleanText(v);
  return t === '' ? '' : `'${t}`;
}

export interface CmsRow {
  /** Số dòng trong tab (đếm từ 1). */
  row: number;
  get(column: string): unknown;
}

export interface CmsTable {
  title: string;
  header: string[];
  rows: CmsRow[];
  /** Vị trí cột (đếm từ 0); không có thì -1. */
  col(column: string): number;
}

/**
 * Đọc cả tab theo dòng tiêu đề. Bỏ dòng có ô đầu trống, như docBang_ của CMS.
 * Thiếu cột nào trong `required` thì lỗi UPSTREAM_FAILED (không đoán, không ghi lệch cột).
 */
export async function readCmsTable(sheets: Sheets, spreadsheetId: string, title: string, required: readonly string[] = []): Promise<CmsTable> {
  const values = await sheets.readValues(spreadsheetId, title);
  const header = (values[0] ?? []).map((c) => String(c ?? '').trim());
  const missing = required.filter((c) => !header.includes(c));
  if (missing.length) {
    throw new AppError('UPSTREAM_FAILED', { detail: `tab "${title}" is missing columns: ${missing.join(', ')}` });
  }
  const index = new Map(header.map((c, i) => [c, i] as const));
  const rows: CmsRow[] = [];
  values.slice(1).forEach((r, i) => {
    if (r[0] === '' || r[0] === null || r[0] === undefined) return;
    rows.push({ row: i + 2, get: (c) => (index.has(c) ? r[index.get(c)!] : undefined) });
  });
  return { title, header, rows, col: (c) => index.get(c) ?? -1 };
}

/** Chỉ dòng tiêu đề (tab chỉ cần thêm dòng): một lượt đọc nhỏ thay vì cả tab. */
export async function readCmsHeader(sheets: Sheets, spreadsheetId: string, title: string, required: readonly string[] = []): Promise<CmsTable> {
  const header = (await sheets.readHeader(spreadsheetId, title)).map((c) => c.trim());
  const missing = required.filter((c) => !header.includes(c));
  if (missing.length) {
    throw new AppError('UPSTREAM_FAILED', { detail: `tab "${title}" is missing columns: ${missing.join(', ')}` });
  }
  const index = new Map(header.map((c, i) => [c, i] as const));
  return { title, header, rows: [], col: (c) => index.get(c) ?? -1 };
}

/**
 * Tìm lại dòng BE đã ghi, theo nội dung, không tin số dòng đã nhớ (TA có thể xoá, chèn dòng phía trên).
 * Đọc dòng đã nhớ trước; khớp thì dùng. Không khớp thì đọc cả tab: đúng một dòng khớp thì trả dòng đó, không có thì
 * 0, nhiều hơn một thì -1 (không biết dòng nào: không sửa gì).
 */
export async function locateRow(
  sheets: Sheets,
  spreadsheetId: string,
  title: string,
  stored: number,
  match: (get: (column: string) => unknown) => boolean,
): Promise<number> {
  const table = await readCmsHeader(sheets, spreadsheetId, title);
  if (stored > 1) {
    const values = await sheets.readRow(spreadsheetId, title, stored);
    if (match((c) => (table.col(c) >= 0 ? values[table.col(c)] : undefined))) return stored;
  }
  const all = await readCmsTable(sheets, spreadsheetId, title);
  const found = all.rows.filter((r) => match(r.get));
  return found.length === 1 ? found[0]!.row : found.length > 1 ? -1 : 0;
}

/**
 * Thêm một dòng theo tên cột (themDong_ của CMS): cột không có trong tab thì bỏ qua, cột của tab mà bản ghi không có
 * để trống. Trả về số dòng vừa ghi.
 */
export async function appendCmsRecord(
  sheets: Sheets,
  spreadsheetId: string,
  table: Pick<CmsTable, 'title' | 'header'>,
  record: Record<string, CmsValue>,
): Promise<number> {
  const values: Cell[] = table.header.map((c) => (c in record ? encodeCms(record[c]!) : ''));
  // Bỏ ô trống ở cuối để không đè lên cột người dùng tự thêm bên phải.
  while (values.length && values[values.length - 1] === '') values.pop();
  return sheets.appendRow(spreadsheetId, table.title, values, 'USER_ENTERED');
}

/** Ô cần sửa trên một dòng BE đã ghi, theo tên cột (cột không có thì bỏ qua). */
export function cmsCells(table: Pick<CmsTable, 'title' | 'col'>, row: number, fields: Record<string, CmsValue>): CellWrite[] {
  if (row <= 0) return [];
  return Object.entries(fields)
    .map(([c, v]) => ({ title: table.title, row, col: table.col(c), value: encodeCms(v) }))
    .filter((w) => w.col >= 0);
}
