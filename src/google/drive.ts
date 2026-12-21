import { randomBytes } from 'node:crypto';
import type { GoogleClient } from './client.js';

export const DRIVE_API = 'https://www.googleapis.com/drive/v3';
export const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';

export interface UploadedFile {
  id: string;
  webViewLink: string;
}

export interface Drive {
  /** Tải một file vào thư mục; file mang quyền của thư mục, không mở chia sẻ bằng link. */
  upload(input: { folderId: string; name: string; mimeType: string; content: Buffer }): Promise<UploadedFile>;
  /** Đưa file vào thùng rác (không xoá cứng, khôi phục được). */
  trash(fileId: string): Promise<void>;
  /**
   * Nội dung một file Google Docs dạng HTML (Drive files.export). File không phải Google Docs, đã xoá hay không có
   * quyền: Google trả lỗi, thành AppError UPSTREAM_FAILED.
   */
  exportHtml(fileId: string): Promise<string>;
}

/** Mã file trong link Drive / Docs (…/d/<id>/…, ?id=<id>); không phải link Google thì null. Giống idFileDrive_ của TalentHub. */
export function driveFileId(link: string): string | null {
  const s = link.trim();
  if (!/^https:\/\/(drive|docs)\.google\.com\//.test(s)) return null;
  const m = /\/d\/([A-Za-z0-9_-]{20,})/.exec(s) ?? /[?&]id=([A-Za-z0-9_-]{20,})/.exec(s);
  return m ? m[1]! : null;
}

export function drive(client: GoogleClient, base = { api: DRIVE_API, upload: DRIVE_UPLOAD_API }): Drive {
  return {
    async upload({ folderId, name, mimeType, content }) {
      const boundary = `talenthub-${randomBytes(12).toString('hex')}`;
      const metadata = JSON.stringify({ name, mimeType, parents: [folderId] });
      const body = Buffer.concat([
        Buffer.from(`--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`),
        Buffer.from(`--${boundary}\r\ncontent-type: ${mimeType}\r\n\r\n`),
        content,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      // supportsAllDrives: thư mục có thể nằm trong Shared Drive sau này mà không phải sửa code.
      const url = `${base.upload}/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink`;
      const file = await client.json<{ id?: unknown; webViewLink?: unknown }>(url, {
        method: 'POST',
        headers: { 'content-type': `multipart/related; boundary=${boundary}` },
        body,
      });
      if (typeof file.id !== 'string') throw new Error('drive upload: answer has no id');
      const link = typeof file.webViewLink === 'string' ? file.webViewLink : `https://drive.google.com/file/d/${file.id}/view`;
      return { id: file.id, webViewLink: link };
    },

    async trash(fileId) {
      const res = await client.request(`${base.api}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=id`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ trashed: true }),
      });
      await res.body?.cancel().catch(() => undefined);
    },

    async exportHtml(fileId) {
      const res = await client.request(`${base.api}/files/${encodeURIComponent(fileId)}/export?mimeType=text%2Fhtml`);
      return res.text();
    },
  };
}
