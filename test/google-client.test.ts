import { describe, expect, it } from 'vitest';
import { AppError } from '../src/errors.js';
import { googleClient } from '../src/google/client.js';
import { fakeGoogle } from './fake-google.js';

const opts = { clientId: 'cid', clientSecret: 'secret', refreshToken: 'rt' };
const LIST = 'https://sheets.googleapis.com/v4/spreadsheets/x?fields=sheets.properties.title';

describe('googleClient', () => {
  it('lấy token một lần cho nhiều lượt gọi đồng thời, dùng lại khi còn hạn', async () => {
    const g = fakeGoogle({ a: [] });
    const client = googleClient({ ...opts, fetch: g.fetch });
    await Promise.all([client.json(LIST), client.json(LIST), client.json(LIST)]);
    await client.json(LIST);
    expect(g.state.tokenCalls).toBe(1);
  });

  it('làm mới token khi sắp hết hạn', async () => {
    const g = fakeGoogle({ a: [] });
    let t = 0;
    const client = googleClient({ ...opts, fetch: g.fetch, now: () => t });
    await client.json(LIST);
    t = 3600 * 1000 - 60 * 1000; // còn 1 phút
    await client.json(LIST);
    expect(g.state.tokenCalls).toBe(2);
  });

  it('gặp 401 thì lấy token mới và thử lại một lần', async () => {
    const g = fakeGoogle({ a: [] });
    const client = googleClient({ ...opts, fetch: g.fetch });
    await client.json(LIST);
    g.state.revokeOnce = true;
    await expect(client.json(LIST)).resolves.toBeTruthy();
    expect(g.state.tokenCalls).toBe(2);
  });

  it('refresh token bị từ chối → UPSTREAM_FAILED', async () => {
    const g = fakeGoogle();
    g.state.failNext.push({ match: /\/token$/, status: 400 });
    const client = googleClient({ ...opts, fetch: g.fetch });
    const err = await client.json(LIST).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('UPSTREAM_FAILED');
  });

  it('lỗi mạng → UPSTREAM_FAILED', async () => {
    const client = googleClient({ ...opts, fetch: async () => { throw new TypeError('fetch failed'); } });
    await expect(client.json(LIST)).rejects.toMatchObject({ code: 'UPSTREAM_FAILED' });
  });
});

describe('reason', () => {
  it('kèm lời giải thích của Google để biết phải sửa gì', async () => {
    const { reason } = await import('../src/google/client.js');
    const res = new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED', message: 'Google Drive API has not been used in project 1 before or it is disabled.' } }), { status: 403 });
    expect(await reason(res)).toBe('403 PERMISSION_DENIED Google Drive API has not been used in project 1 before or it is disabled.');
    expect(await reason(new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }), { status: 400 }))).toBe(
      '400 invalid_grant Token has been expired or revoked.',
    );
    expect(await reason(new Response('<html>', { status: 500 }))).toBe('500');
  });
});
