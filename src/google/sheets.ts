import type { GoogleClient } from './client.js';

export const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';

export type Cell = string | number | boolean;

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
   * Thêm một dòng vào cuối tab. Ghi kiểu RAW: Sheets giữ nguyên chuỗi (SĐT không mất số 0 đầu,
   * chuỗi bắt đầu bằng "=" không thành công thức).
   */
  appendRow(spreadsheetId: string, title: string, row: Cell[]): Promise<void>;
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

    async appendRow(spreadsheetId, title, row) {
      const range = encodeURIComponent(a1(title, 'A1'));
      // values.append là thao tác nguyên tử: nhiều lượt nộp cùng lúc không ghi đè dòng của nhau.
      await client.json(
        `${base(spreadsheetId)}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        { method: 'POST', headers: json, body: JSON.stringify({ values: [row] }) },
      );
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
