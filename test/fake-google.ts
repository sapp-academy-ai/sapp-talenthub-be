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
  /** Trả 401 một lần cho lượt gọi API kế tiếp (giả token bị thu hồi). */
  revokeOnce: boolean;
  requests: { method: string; url: string }[];
}

export function fakeGoogle(initialTabs: Record<string, unknown[][]> = {}, docs: Record<string, string> = {}) {
  const state: FakeGoogleState = {
    tokenCalls: 0,
    files: [],
    tabs: new Map(Object.entries(initialTabs).map(([k, v]) => [k, v.map((r) => [...r])])),
    docs: new Map(Object.entries(docs)),
    failNext: [],
    hang: [],
    revokeOnce: false,
    requests: [],
  };
  let validToken = '';

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  /** "'tab'!A1" → tên tab. */
  const tabOf = (range: string) => {
    const m = /^'((?:[^']|'')*)'/.exec(decodeURIComponent(range));
    return m ? m[1]!.replace(/''/g, "'") : decodeURIComponent(range).split('!')[0]!;
  };

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = (init?.method ?? 'GET').toUpperCase();
    state.requests.push({ method, url: url.toString() });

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
    const trash = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
    if (url.hostname === 'www.googleapis.com' && trash && method === 'PATCH') {
      const file = state.files.find((f) => f.id === decodeURIComponent(trash[1]!));
      if (!file) return json(404, {});
      file.trashed = (JSON.parse(String(init?.body)) as { trashed: boolean }).trashed;
      return json(200, { id: file.id });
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
      const values = /^\/values\/([^:]+)(:append)?$/.exec(p);
      if (values) {
        const tab = state.tabs.get(tabOf(values[1]!));
        if (!tab) return json(400, { error: { status: 'INVALID_ARGUMENT' } });
        if (values[2] && method === 'POST') {
          const row = (JSON.parse(String(init?.body)) as { values: unknown[][] }).values[0]!;
          tab.push(row.map((v) => String(v)));
          return json(200, {});
        }
        if (method === 'PUT') {
          const row = (JSON.parse(String(init?.body)) as { values: unknown[][] }).values[0]!;
          tab[0] = row.map(String);
          return json(200, {});
        }
        // "'tab'!1:1" → dòng tiêu đề; "'tab'" → cả tab.
        const whole = !decodeURIComponent(values[1]!).includes('!');
        if (method === 'GET') return json(200, whole ? (tab.length ? { values: tab } : {}) : tab[0] ? { values: [tab[0]] } : {});
      }
    }
    return json(404, { error: { status: 'NOT_FOUND', url: url.toString() } });
  };

  return { state, fetch: fetchImpl };
}
