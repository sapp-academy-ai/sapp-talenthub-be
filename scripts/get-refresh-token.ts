/**
 * Lấy GOOGLE_OAUTH_REFRESH_TOKEN cho tài khoản hệ thống (chạy một lần, trên máy của IT).
 *
 *   GOOGLE_OAUTH_CLIENT_ID=... GOOGLE_OAUTH_CLIENT_SECRET=... pnpm get-refresh-token
 *
 * OAuth client cần loại "Desktop app" (cho phép địa chỉ chuyển hướng http://127.0.0.1).
 * Mở link in ra, đăng nhập bằng tài khoản hệ thống (tài khoản có quyền Chỉnh sửa ATS_Data và 03_CV_Apply), đồng ý.
 * Token chỉ in ra màn hình, không ghi file nào.
 */
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';

// drive: tải CV vào thư mục có sẵn (drive.file không đủ, vì thư mục không do app tạo). spreadsheets: ghi ATS_Data.
const SCOPES = ['https://www.googleapis.com/auth/drive', 'https://www.googleapis.com/auth/spreadsheets'];

const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error('Cần đặt GOOGLE_OAUTH_CLIENT_ID và GOOGLE_OAUTH_CLIENT_SECRET.');
  process.exit(1);
}

const state = randomBytes(16).toString('hex');

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (url.pathname !== '/callback') {
    res.writeHead(404).end();
    return;
  }
  const code = url.searchParams.get('code');
  if (url.searchParams.get('state') !== state || !code) {
    res.writeHead(400).end('Sai state hoặc thiếu code.');
    return;
  }
  const redirectUri = `http://127.0.0.1:${(server.address() as { port: number }).port}/callback`;
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
  });
  const body = (await tokenRes.json()) as { refresh_token?: string; error?: string };
  if (!body.refresh_token) {
    res.writeHead(500).end('Không nhận được refresh token, xem màn hình dòng lệnh.');
    console.error('Google không trả refresh token:', body.error ?? tokenRes.status);
  } else {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end('Xong. Quay lại màn hình dòng lệnh, có thể đóng tab này.');
    console.log('\nGOOGLE_OAUTH_REFRESH_TOKEN=' + body.refresh_token + '\n');
  }
  server.close();
});

server.listen(0, '127.0.0.1', () => {
  const port = (server.address() as { port: number }).port;
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `http://127.0.0.1:${port}/callback`,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent', // luôn trả refresh token, kể cả khi tài khoản đã đồng ý trước đó
    state,
  }).toString();
  console.log('Mở link sau trong trình duyệt và đăng nhập bằng tài khoản hệ thống:\n\n' + auth.toString() + '\n');
});
