import { randomBytes } from 'node:crypto';
import { AppError } from '../errors.js';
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
  /** Đổi tên file. */
  rename(fileId: string, name: string): Promise<void>;
  /** Mã thư mục con tên `name` trong `parentId`; chưa có thì tạo (như thuMucCon_ của TalentHub). */
  ensureFolder(parentId: string, name: string): Promise<string>;
  /**
   * Nội dung file dạng HTML. Google Docs: xuất thẳng. Word (.doc, .docx) và PDF: tạo một bản Google Docs tạm trong
   * Drive của tài khoản hệ thống, xuất, rồi xoá bản tạm (kể cả khi xuất lỗi); file gốc không đổi.
   * Loại file khác, file đã xoá hay không có quyền: AppError UPSTREAM_FAILED.
   */
  exportHtml(fileId: string): Promise<string>;
}

const GOOGLE_DOC = 'application/vnd.google-apps.document';
const FOLDER = 'application/vnd.google-apps.folder';
/** File Drive chuyển được sang Google Docs để đọc JD. */
export const CONVERTIBLE_TO_DOC = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // .docx
  'application/msword', // .doc
  'application/pdf',
]);

/** Chuỗi trong câu truy vấn Drive (q=): bọc nháy đơn, thoát \ và '. */
function qString(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

/** Mã file trong link Drive / Docs (…/d/<id>/…, ?id=<id>); không phải link Google thì null. Giống idFileDrive_ của TalentHub. */
export function driveFileId(link: string): string | null {
  const s = link.trim();
  if (!/^https:\/\/(drive|docs)\.google\.com\//.test(s)) return null;
  const m = /\/d\/([A-Za-z0-9_-]{20,})/.exec(s) ?? /[?&]id=([A-Za-z0-9_-]{20,})/.exec(s);
  return m ? m[1]! : null;
}

/** `log`: báo việc dọn dẹp không xong (bản JD tạm còn lại) để IT xoá tay; không có thì im lặng. */
export function drive(
  client: GoogleClient,
  base = { api: DRIVE_API, upload: DRIVE_UPLOAD_API },
  log?: (event: string, fields: Record<string, string>) => void,
): Drive {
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

    async rename(fileId, name) {
      const res = await client.request(`${base.api}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=id`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      await res.body?.cancel().catch(() => undefined);
    },

    async ensureFolder(parentId, name) {
      const q = `${qString(parentId)} in parents and name = ${qString(name)} and mimeType = ${qString(FOLDER)} and trashed = false`;
      const found = await client.json<{ files?: { id?: unknown }[] }>(
        `${base.api}/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1&supportsAllDrives=true&includeItemsFromAllDrives=true`,
      );
      const existing = found.files?.[0]?.id;
      if (typeof existing === 'string') return existing;
      const created = await client.json<{ id?: unknown }>(`${base.api}/files?supportsAllDrives=true&fields=id`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, mimeType: FOLDER, parents: [parentId] }),
      });
      if (typeof created.id !== 'string') throw new Error('drive folder: answer has no id');
      return created.id;
    },

    async exportHtml(fileId) {
      const exportOf = async (id: string) =>
        (await client.request(`${base.api}/files/${encodeURIComponent(id)}/export?mimeType=text%2Fhtml`)).text();
      const meta = await client.json<{ mimeType?: unknown }>(
        `${base.api}/files/${encodeURIComponent(fileId)}?fields=mimeType&supportsAllDrives=true`,
      );
      if (meta.mimeType === GOOGLE_DOC) return exportOf(fileId);
      if (typeof meta.mimeType !== 'string' || !CONVERTIBLE_TO_DOC.has(meta.mimeType)) {
        throw new AppError('UPSTREAM_FAILED', { detail: 'drive: jd file type cannot be shown' });
      }
      // Bản tạm nằm trong Drive của tài khoản hệ thống (root), không nằm cạnh JD của TA.
      const copy = await client.json<{ id?: unknown }>(
        `${base.api}/files/${encodeURIComponent(fileId)}/copy?supportsAllDrives=true&fields=id`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: `jd-tam-${fileId}`, mimeType: GOOGLE_DOC, parents: ['root'] }),
        },
      );
      if (typeof copy.id !== 'string') throw new AppError('UPSTREAM_FAILED', { detail: 'drive: jd copy has no id' });
      const tempId = copy.id;
      try {
        return await exportOf(tempId);
      } finally {
        // Xoá hẳn bản tạm; hỏng thì thử lại một lần rồi bỏ vào thùng rác, để không còn bản tạm nào nằm lại.
        const remove = async () => {
          const res = await client.request(`${base.api}/files/${encodeURIComponent(tempId)}?supportsAllDrives=true`, { method: 'DELETE' });
          await res.body?.cancel().catch(() => undefined);
        };
        await remove()
          .catch(remove)
          .catch(async () => {
            const res = await client.request(`${base.api}/files/${encodeURIComponent(tempId)}?supportsAllDrives=true&fields=id`, {
              method: 'PATCH',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ trashed: true }),
            });
            await res.body?.cancel().catch(() => undefined);
          })
          .catch(() => log?.('jd_temp_copy_left', { fileId: tempId }));
      }
    },
  };
}
