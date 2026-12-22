/**
 * Google giả trong bộ nhớ: token OAuth, Drive upload/trash, Sheets đọc/ghi.
 * Chỉ hiểu đúng các URL mà src/google/* gọi; URL lạ trả 404 để test bắt được gọi sai.
 */
export interface FakeFile {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  content: Buffer;
  trashed: boolean;
}

export interface FakeGoogleState {
  tokenCalls: number;
  files: FakeFile[];
  /** tab → các dòng (dòng 0 là tiêu đề). Ô có thể là số (ngày dạng serial) như Sheets trả về. */
  tabs: Map<string, unknown[][]>;
  /** Google Docs: id → HTML xuất ra. id có trong `files` mà không có ở đây: export trả 403 như file không phải Docs. */
  docs: Map<string, string>;
  /** Lỗi ép cho lượt gọi kế tiếp khớp mẫu URL. */
  failNext: { match: RegExp; status: number }[];
  /** Lượt gọi khớp mẫu URL bị treo (không trả lời, chỉ dừng khi bị huỷ): giả Google rất chậm. */
  hang: RegExp[];
  /** Lượt gọi khớp mẫu URL: trả lời đúng nội dung lúc gọi nhưng chỉ giao sau khi `until` xong. */
  hold: { match: RegExp; until: Promise<void> }[];
  /** Trả 401 một lần cho lượt gọi API kế tiếp (giả token bị thu hồi). */
  revokeOnce: boolean;
  requests: { method: string; url: string }[];
  /** File Word/PDF chuyển được sang Docs: id file gốc → HTML của bản Docs tạo ra khi copy. */
  converted: Map<string, string>;
  /** Mỗi lượt ghi Sheets: tab, kiểu ghi (RAW / USER_ENTERED) và giá trị gửi lên đúng như BE gửi. */
  writes: { tab: string; input: string; values: unknown[] }[];
  /** Chạy ngay sau mỗi lượt append thành công (giả người khác ghi cùng lúc). */
  afterAppend?: (tab: string) => void;
  /** Lượt append kế tiếp khớp mẫu: Google ghi xong rồi mới trả lỗi 500 (mất đường về). */
  failAfterWrite: RegExp[];
  /** Chạy trước mỗi lượt gọi API (giả người khác sửa Sheet đúng lúc đó). */
  beforeRequest?: (method: string, url: URL) => void;
  /** Mỗi lần copy (chuyển sang Docs): file gốc và nội dung yêu cầu. */
  copies: { from: string; name: string; mimeType: string; parents: string[] }[];
}

/** Giống Sheets với USER_ENTERED: chuỗi mở đầu bằng "'" là chữ, dấu nháy không lưu lại. */
function entered(v: unknown): unknown {
  return typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v;
}

/** "B12" → [cột 1, dòng 12]. */
function cellOf(ref: string): [number, number] {
  const m = /^([A-Z]+)(\d+)$/.exec(ref)!;
  const col = [...m[1]!].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  return [col, Number(m[2])];
}

export function fakeGoogle(initialTabs: Record<string, unknown[][]> = {}, docs: Record<string, string> = {}) {
  const state: FakeGoogleState = {
    tokenCalls: 0,
    files: [],
    tabs: new Map(Object.entries(initialTabs).map(([k, v]) => [k, v.map((r) => [...r])])),
    docs: new Map(Object.entries(docs)),
    failNext: [],
    hang: [],
    hold: [],
    revokeOnce: false,
    requests: [],
    converted: new Map(),
    writes: [],
    failAfterWrite: [],
    copies: [],
  };
  let validToken = '';

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  /** "'tab'!A1" → tên tab. */
  const tabOf = (range: string) => {
    const m = /^'((?:[^']|'')*)'/.exec(decodeURIComponent(range));
    return m ? m[1]!.replace(/''/g, "'") : decodeURIComponent(range).split('!')[0]!;
  };

  const answer: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = (init?.method ?? 'GET').toUpperCase();
    state.requests.push({ method, url: url.toString() });
    state.beforeRequest?.(method, url);

    if (state.hang.some((h) => h.test(`${method} ${url.pathname}`))) {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      });
    }
    const forced = state.failNext.findIndex((f) => f.match.test(`${method} ${url.pathname}`));
    if (forced >= 0) {
      const [f] = state.failNext.splice(forced, 1);
      return json(f!.status, { error: { status: 'FORCED' } });
    }

    if (url.hostname === 'oauth2.googleapis.com') {
      state.tokenCalls++;
      validToken = `tok-${state.tokenCalls}`;
      return json(200, { access_token: validToken, expires_in: 3600 });
    }

    const auth = new Headers(init?.headers).get('authorization');
    if (state.revokeOnce) {
      state.revokeOnce = false;
      return json(401, { error: { status: 'UNAUTHENTICATED' } });
    }
    if (auth !== `Bearer ${validToken}`) return json(401, { error: { status: 'UNAUTHENTICATED' } });

    // Drive upload (multipart/related)
    if (url.hostname === 'www.googleapis.com' && url.pathname === '/upload/drive/v3/files' && method === 'POST') {
      const boundary = /boundary=(.+)$/.exec(new Headers(init?.headers).get('content-type') ?? '')?.[1];
      const raw = Buffer.from(init?.body as Buffer);
      const parts = raw.toString('latin1').split(`--${boundary}`);
      const meta = JSON.parse(Buffer.from(parts[1]!.split('\r\n\r\n')[1]!.trim(), 'latin1').toString('utf8')) as {
        name: string;
        mimeType: string;
        parents: string[];
      };
      const contentPart = parts[2]!;
      const body = contentPart.slice(contentPart.indexOf('\r\n\r\n') + 4, -2);
      const id = `file-${state.files.length + 1}`;
      state.files.push({ id, ...meta, content: Buffer.from(body, 'latin1'), trashed: false });
      return json(200, { id, webViewLink: `https://drive.google.com/file/d/${id}/view` });
    }
    const exported = /^\/drive\/v3\/files\/([^/]+)\/export$/.exec(url.pathname);
    if (url.hostname === 'www.googleapis.com' && exported && method === 'GET') {
      const html = state.docs.get(decodeURIComponent(exported[1]!));
      if (html === undefined) return json(403, { error: { status: 'PERMISSION_DENIED', message: 'Export only supports Docs Editors files.' } });
      return new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
    }
    const one = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
    if (url.hostname === 'www.googleapis.com' && one && method === 'PATCH') {
      const file = state.files.find((f) => f.id === decodeURIComponent(one[1]!));
      if (!file) return json(404, {});
      const patch = JSON.parse(String(init?.body)) as { trashed?: boolean; name?: string };
      if (patch.trashed !== undefined) file.trashed = patch.trashed;
      if (patch.name !== undefined) file.name = patch.name;
      return json(200, { id: file.id });
    }
    if (url.hostname === 'www.googleapis.com' && one && method === 'GET') {
      const id = decodeURIComponent(one[1]!);
      if (state.docs.has(id)) return json(200, { mimeType: 'application/vnd.google-apps.document' });
      const file = state.files.find((f) => f.id === id && !f.trashed);
      return file ? json(200, { mimeType: file.mimeType }) : json(404, { error: { status: 'NOT_FOUND' } });
    }
    if (url.hostname === 'www.googleapis.com' && one && method === 'DELETE') {
      const id = decodeURIComponent(one[1]!);
      const at = state.files.findIndex((f) => f.id === id);
      if (at < 0) return json(404, {});
      state.files.splice(at, 1);
      state.docs.delete(id);
      return new Response(null, { status: 204 });
    }
    const copy = /^\/drive\/v3\/files\/([^/]+)\/copy$/.exec(url.pathname);
    if (url.hostname === 'www.googleapis.com' && copy && method === 'POST') {
      const src = state.files.find((f) => f.id === decodeURIComponent(copy[1]!) && !f.trashed);
      const html = src ? state.converted.get(src.id) : undefined;
      if (!src || html === undefined) return json(400, { error: { status: 'INVALID_ARGUMENT', message: 'conversion failed' } });
      const meta = JSON.parse(String(init?.body)) as { name: string; mimeType: string; parents: string[] };
      state.copies.push({ from: src.id, ...meta });
      const id = `copy-${state.files.length + 1}`;
      state.files.push({ id, name: meta.name, mimeType: meta.mimeType, parents: meta.parents, content: Buffer.alloc(0), trashed: false });
      state.docs.set(id, html);
      return json(200, { id });
    }
    if (url.hostname === 'www.googleapis.com' && url.pathname === '/drive/v3/files' && method === 'GET') {
      // q = "'<cha>' in parents and name = '<tên>' and mimeType = '<folder>' and trashed = false"
      const q = url.searchParams.get('q') ?? '';
      const m = /^'(.*)' in parents and name = '(.*)' and mimeType = '(.*)' and trashed = false$/.exec(q);
      if (!m) return json(400, { error: { status: 'INVALID_ARGUMENT', q } });
      const unq = (v: string) => v.replace(/\\'/g, "'").replace(/\\\\/g, '\\');
      const found = state.files.filter((f) => !f.trashed && f.parents.includes(unq(m[1]!)) && f.name === unq(m[2]!) && f.mimeType === unq(m[3]!));
      return json(200, { files: found.map((f) => ({ id: f.id })) });
    }
    if (url.hostname === 'www.googleapis.com' && url.pathname === '/drive/v3/files' && method === 'POST') {
      const meta = JSON.parse(String(init?.body)) as { name: string; mimeType: string; parents: string[] };
      const id = `folder-${state.files.length + 1}`;
      state.files.push({ id, name: meta.name, mimeType: meta.mimeType, parents: meta.parents, content: Buffer.alloc(0), trashed: false });
      return json(200, { id });
    }

    // Sheets
    if (url.hostname === 'sheets.googleapis.com') {
      const p = url.pathname.replace(/^\/v4\/spreadsheets\/[^/:]+/, '');
      if (p === '' && method === 'GET') {
        return json(200, { sheets: [...state.tabs.keys()].map((title) => ({ properties: { title } })) });
      }
      if (p === ':batchUpdate' && method === 'POST') {
        const req = JSON.parse(String(init?.body)) as { requests: { addSheet: { properties: { title: string } } }[] };
        const title = req.requests[0]!.addSheet.properties.title;
        if (state.tabs.has(title)) return json(400, { error: { status: 'INVALID_ARGUMENT' } });
        state.tabs.set(title, []);
        return json(200, {});
      }
      if (p === '/values:batchUpdate' && method === 'POST') {
        const req = JSON.parse(String(init?.body)) as { valueInputOption: string; data: { range: string; values: unknown[][] }[] };
        for (const d of req.data) {
          const title = tabOf(d.range);
          const tab = state.tabs.get(title);
          if (!tab) return json(400, { error: { status: 'INVALID_ARGUMENT' } });
          const [col, row] = cellOf(d.range.split('!')[1]!);
          const v = d.values[0]![0];
          state.writes.push({ tab: title, input: req.valueInputOption, values: [v] });
          while (tab.length < row) tab.push([]);
          tab[row - 1]![col] = req.valueInputOption === 'USER_ENTERED' ? entered(v) : String(v);
        }
        return json(200, {});
      }
      const values = /^\/values\/([^:]+)(:append)?$/.exec(p);
      if (values) {
        const title = tabOf(values[1]!);
        const tab = state.tabs.get(title);
        if (!tab) return json(400, { error: { status: 'INVALID_ARGUMENT' } });
        if (values[2] && method === 'POST') {
          const row = (JSON.parse(String(init?.body)) as { values: unknown[][] }).values[0]!;
          const input = url.searchParams.get('valueInputOption') ?? 'RAW';
          state.writes.push({ tab: title, input, values: row });
          tab.push(row.map((v) => (input === 'USER_ENTERED' ? entered(v) : String(v))));
          const n = tab.length;
          state.afterAppend?.(title);
          const lost = state.failAfterWrite.findIndex((m) => m.test(`${method} ${url.pathname}`));
          if (lost >= 0) {
            state.failAfterWrite.splice(lost, 1);
            return json(500, { error: { status: 'INTERNAL' } });
          }
          return json(200, { updates: { updatedRange: `'${title}'!A${n}:Z${n}` } });
        }
        if (method === 'PUT') {
          const row = (JSON.parse(String(init?.body)) as { values: unknown[][] }).values[0]!;
          tab[0] = row.map(String);
          return json(200, {});
        }
        // "'tab'!N:N" → dòng N (1 là tiêu đề); "'tab'" → cả tab.
        const decoded = decodeURIComponent(values[1]!);
        if (method === 'GET' && !decoded.includes('!')) return json(200, tab.length ? { values: tab } : {});
        const one = /!(\d+):\1$/.exec(decoded);
        if (method === 'GET' && one) {
          const r = tab[Number(one[1]) - 1];
          return json(200, r && r.length ? { values: [r] } : {});
        }
      }
    }
    return json(404, { error: { status: 'NOT_FOUND', url: url.toString() } });
  };

  /** Giữ câu trả lời (đã tính theo nội dung Sheet lúc gọi) cho tới khi `until` xong: giả Google trả chậm. */
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const key = `${(init?.method ?? 'GET').toUpperCase()} ${url.pathname}`;
    const held = state.hold.find((h) => h.match.test(key));
    const res = await answer(input, init);
    if (held) await held.until;
    return res;
  };

  return { state, fetch: fetchImpl };
}
