import type { GoogleClient } from './client.js';

export const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';

export type Cell = string | number | boolean;

/**
 * Cách Sheets hiểu giá trị ghi vào. RAW: giữ nguyên chuỗi. USER_ENTERED: như người gõ tay, nên "2026-12-21 10:00:00"
 * thành ô ngày giờ thật (theo múi giờ của bảng tính) và chuỗi mở đầu bằng "'" là chữ (dấu nháy không lưu lại).
 */
export type ValueInput = 'RAW' | 'USER_ENTERED';

/** Một ô cần ghi: `row` đếm từ 1 như Sheets, `col` đếm từ 0 theo thứ tự cột ở dòng tiêu đề. */
export interface CellWrite {
  title: string;
  row: number;
  col: number;
  value: Cell;
}

export interface Sheets {
  /** Tên các tab đang có trong bảng tính. */
  listSheetTitles(spreadsheetId: string): Promise<string[]>;
  /** Thêm một tab, đóng băng dòng tiêu đề. */
  addSheet(spreadsheetId: string, title: string): Promise<void>;
  /** Đọc dòng 1 của tab (chuỗi rỗng ở cuối bị bỏ). */
  readHeader(spreadsheetId: string, title: string): Promise<string[]>;
  /** Ghi dòng tiêu đề vào dòng 1. */
  writeHeader(spreadsheetId: string, title: string, header: string[]): Promise<void>;
  /**
   * Thêm một dòng vào cuối tab, trả về số dòng vừa ghi (đếm từ 1; 0 khi Google không nói). Mặc định RAW: Sheets giữ
   * nguyên chuỗi (SĐT không mất số 0 đầu, chuỗi bắt đầu bằng "=" không thành công thức).
   */
  appendRow(spreadsheetId: string, title: string, row: Cell[], input?: ValueInput): Promise<number>;
  /** Một dòng của tab (đếm từ 1), giá trị thô như readValues; dòng trống thì []. */
  readRow(spreadsheetId: string, title: string, row: number): Promise<unknown[]>;
  /** Ghi nhiều ô rời trong một lượt gọi. */
  writeCells(spreadsheetId: string, cells: CellWrite[], input?: ValueInput): Promise<void>;
  /**
   * Đọc mọi dòng của tab, giá trị thô: số là số, ngày là số serial của Sheets (ngày từ 30/12/1899), chữ là chữ.
   * Tab không có thì lỗi UPSTREAM_FAILED như mọi lỗi Google.
   */
  readValues(spreadsheetId: string, title: string): Promise<unknown[][]>;
}

/** Tên tab trong ký hiệu A1: luôn bọc nháy đơn, nháy đơn bên trong nhân đôi. */
export function a1(title: string, range = ''): string {
  return `'${title.replace(/'/g, "''")}'${range ? `!${range}` : ''}`;
}

/** Chữ cột A1 của cột thứ `index` (đếm từ 0): 0 → A, 25 → Z, 26 → AA. */
export function columnLetter(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Số dòng trong "'tab'!A12:K12" (dòng đầu của vùng); không đọc được thì 0. */
export function firstRowOf(range: unknown): number {
  const m = typeof range === 'string' ? /![A-Z]+(\d+)/.exec(range) : null;
  return m ? Number(m[1]) : 0;
}

export function sheets(client: GoogleClient, api = SHEETS_API): Sheets {
  const base = (id: string) => `${api}/${encodeURIComponent(id)}`;
  const json = { 'content-type': 'application/json' };

  return {
    async listSheetTitles(spreadsheetId) {
      const body = await client.json<{ sheets?: { properties?: { title?: string } }[] }>(
        `${base(spreadsheetId)}?fields=sheets.properties.title`,
      );
      return (body.sheets ?? []).map((s) => s.properties?.title).filter((t): t is string => typeof t === 'string');
    },

    async addSheet(spreadsheetId, title) {
      await client.json(`${base(spreadsheetId)}:batchUpdate`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({
          requests: [{ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } }],
        }),
      });
    },

    async readHeader(spreadsheetId, title) {
      const range = encodeURIComponent(a1(title, '1:1'));
      const body = await client.json<{ values?: unknown[][] }>(`${base(spreadsheetId)}/values/${range}`);
      return (body.values?.[0] ?? []).map((v) => String(v ?? ''));
    },

    async writeHeader(spreadsheetId, title, header) {
      const range = encodeURIComponent(a1(title, 'A1'));
      await client.json(`${base(spreadsheetId)}/values/${range}?valueInputOption=RAW`, {
        method: 'PUT',
        headers: json,
        body: JSON.stringify({ values: [header] }),
      });
    },

    async appendRow(spreadsheetId, title, row, input = 'RAW') {
      const range = encodeURIComponent(a1(title, 'A1'));
      // values.append là thao tác nguyên tử: nhiều lượt nộp cùng lúc không ghi đè dòng của nhau.
      const body = await client.json<{ updates?: { updatedRange?: unknown } }>(
        `${base(spreadsheetId)}/values/${range}:append?valueInputOption=${input}&insertDataOption=INSERT_ROWS`,
        { method: 'POST', headers: json, body: JSON.stringify({ values: [row] }) },
      );
      return firstRowOf(body.updates?.updatedRange);
    },

    async readRow(spreadsheetId, title, row) {
      const range = encodeURIComponent(a1(title, `${row}:${row}`));
      const body = await client.json<{ values?: unknown[][] }>(
        `${base(spreadsheetId)}/values/${range}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`,
      );
      return body.values?.[0] ?? [];
    },

    async writeCells(spreadsheetId, cells, input = 'RAW') {
      if (!cells.length) return;
      await client.json(`${base(spreadsheetId)}/values:batchUpdate`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({
          valueInputOption: input,
          data: cells.map((c) => ({ range: a1(c.title, `${columnLetter(c.col)}${c.row}`), values: [[c.value]] })),
        }),
      });
    },

    async readValues(spreadsheetId, title) {
      const range = encodeURIComponent(a1(title));
      const body = await client.json<{ values?: unknown[][] }>(
        `${base(spreadsheetId)}/values/${range}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`,
      );
      return body.values ?? [];
    },
  };
}
