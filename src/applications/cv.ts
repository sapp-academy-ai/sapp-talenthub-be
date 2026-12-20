import { CV_TYPES, type CvExtension } from '../config.js';
import { AppError } from '../errors.js';

export interface CvFile {
  extension: CvExtension;
  mimeType: string;
  /** Tên file gốc đã làm sạch (bỏ đường dẫn, ký tự điều khiển), để lưu vào cột ten_file_cv. */
  originalName: string;
  content: Buffer;
}

/** Dấu hiệu nhận dạng ở đầu file: không tin đuôi file hay mime type trình duyệt gửi lên. */
const MAGIC: Record<CvExtension, Buffer> = {
  pdf: Buffer.from('%PDF-'),
  doc: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), // OLE2 (Word 97–2003)
  docx: Buffer.from([0x50, 0x4b, 0x03, 0x04]), // ZIP (Office Open XML)
};

export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  return cleaned.slice(-150) || 'cv';
}

/** Kiểm tra CV: có file, đuôi nằm trong danh sách cho phép, nội dung đúng loại file. */
export function checkCv(
  file: { originalname: string; buffer: Buffer; size: number } | undefined,
  allowed: readonly CvExtension[],
): CvFile {
  if (!file || file.size === 0) throw new AppError('CV_REQUIRED', { fields: { file: 'Vui lòng đính kèm CV.' } });
  const originalName = cleanFileName(file.originalname);
  const ext = originalName.toLowerCase().split('.').pop() ?? '';
  if (!(allowed as readonly string[]).includes(ext)) {
    throw new AppError('CV_INVALID_TYPE', { fields: { file: `CV cần là file ${allowed.join(', ').toUpperCase()}.` } });
  }
  const extension = ext as CvExtension;
  const magic = MAGIC[extension];
  if (file.buffer.length < magic.length || !file.buffer.subarray(0, magic.length).equals(magic)) {
    throw new AppError('CV_INVALID_TYPE', { fields: { file: 'Nội dung file không đúng định dạng CV.' } });
  }
  return { extension, mimeType: CV_TYPES[extension], originalName, content: file.buffer };
}
