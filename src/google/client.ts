import { AppError } from '../errors.js';

export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

/** Token còn ít hơn chừng này thì làm mới trước, để không hết hạn giữa chừng một lượt gọi. */
const TOKEN_REFRESH_MARGIN_MS = 2 * 60 * 1000;

export interface GoogleClientOptions {
  clientId: string;
  clientSecret: string;
  /** Refresh token của tài khoản hệ thống có quyền Chỉnh sửa ATS_Data và thư mục 03_CV_Apply. */
  refreshToken: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
  now?: () => number;
  tokenUrl?: string;
}

export interface GoogleRequest {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Buffer | URLSearchParams;
}

/** Gọi Google API kèm access token; tự làm mới token và thử lại một lần khi gặp 401. */
export interface GoogleClient {
  /** Trả về Response đã ok (2xx). Lỗi mạng, quá giờ hay mã khác 2xx đều thành AppError UPSTREAM_FAILED. */
  request(url: string, init?: GoogleRequest): Promise<Response>;
  json<T>(url: string, init?: GoogleRequest): Promise<T>;
}

interface Token {
  value: string;
  expiresAt: number;
}

async function discard(res: Response): Promise<void> {
  await res.body?.cancel().catch(() => undefined);
}

/**
 * Đọc lý do Google trả về, chỉ để ghi vào log nội bộ, không gửi cho ứng viên. Có kèm lời giải thích của Google
 * (ví dụ "Drive API has not been used in project … or it is disabled") để IT biết ngay phải sửa gì.
 * Lời của Google chỉ nói về project, quyền, file ID — không chứa dữ liệu ứng viên.
 */
export async function reason(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  try {
    const body = JSON.parse(text) as { error?: { status?: string; message?: string } | string; error_description?: string };
    const parts =
      typeof body.error === 'string'
        ? [String(res.status), body.error, body.error_description]
        : [String(res.status), body.error?.status, body.error?.message];
    return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, 300);
  } catch {
    return String(res.status);
  }
}

export function googleClient(options: GoogleClientOptions): GoogleClient {
  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const tokenUrl = options.tokenUrl ?? GOOGLE_TOKEN_URL;

  let token: Token | undefined;
  let refreshing: Promise<Token> | undefined;

  async function send(url: string, init: RequestInit): Promise<Response> {
    try {
      return await doFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (cause) {
      throw new AppError('UPSTREAM_FAILED', { cause, detail: 'google: network error or timeout' });
    }
  }

  async function refresh(): Promise<Token> {
    const res = await send(tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: options.clientId,
        client_secret: options.clientSecret,
        refresh_token: options.refreshToken,
      }),
    });
    if (!res.ok) throw new AppError('UPSTREAM_FAILED', { detail: `google token: ${await reason(res)}` });
    const body = (await res.json().catch(() => null)) as { access_token?: unknown; expires_in?: unknown } | null;
    if (typeof body?.access_token !== 'string' || typeof body.expires_in !== 'number') {
      throw new AppError('UPSTREAM_FAILED', { detail: 'google token: unexpected answer' });
    }
    return { value: body.access_token, expiresAt: now() + body.expires_in * 1000 };
  }

  async function accessToken(): Promise<string> {
    if (token && token.expiresAt - now() > TOKEN_REFRESH_MARGIN_MS) return token.value;
    // Một lượt làm mới tại một thời điểm: các yêu cầu đồng thời chờ chung.
    refreshing ??= refresh()
      .then((fresh) => (token = fresh))
      .finally(() => {
        refreshing = undefined;
      });
    return (await refreshing).value;
  }

  async function callOnce(url: string, init: GoogleRequest): Promise<Response> {
    const bearer = await accessToken();
    return send(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${bearer}` } });
  }

  async function request(url: string, init: GoogleRequest = {}): Promise<Response> {
    let res = await callOnce(url, init);
    if (res.status === 401) {
      // Token bị thu hồi hoặc hết hạn sớm: lấy token mới, thử lại một lần.
      await discard(res);
      token = undefined;
      res = await callOnce(url, init);
    }
    if (!res.ok) throw new AppError('UPSTREAM_FAILED', { detail: `google ${init.method ?? 'GET'}: ${await reason(res)}` });
    return res;
  }

  return {
    request,
    async json<T>(url: string, init?: GoogleRequest): Promise<T> {
      const res = await request(url, init);
      try {
        return (await res.json()) as T;
      } catch (cause) {
        throw new AppError('UPSTREAM_FAILED', { cause, detail: 'google: answer is not JSON' });
      }
    },
  };
}
