/** Mã lỗi trả cho FE1. Message là lời hiện cho ứng viên, không chứa chi tiết kỹ thuật. */
export const ERRORS = {
  INVALID_INPUT: { status: 400, message: 'Thông tin chưa hợp lệ, vui lòng kiểm tra lại.' },
  CV_REQUIRED: { status: 400, message: 'Vui lòng đính kèm CV.' },
  CV_INVALID_TYPE: { status: 415, message: 'CV cần là file PDF, DOC hoặc DOCX.' },
  CV_TOO_LARGE: { status: 413, message: 'CV vượt quá dung lượng cho phép.' },
  UNAUTHORIZED: { status: 401, message: 'Không có quyền thực hiện thao tác này.' },
  NOT_FOUND: { status: 404, message: 'Không tìm thấy địa chỉ này.' },
  RATE_LIMITED: { status: 429, message: 'Yêu cầu quá dồn dập, vui lòng thử lại sau.' },
  UPSTREAM_FAILED: { status: 502, message: 'Hệ thống đang bận, vui lòng thử lại sau ít phút.' },
  INTERNAL: { status: 500, message: 'Có lỗi xảy ra, vui lòng thử lại sau.' },
} as const;

export type ErrorCode = keyof typeof ERRORS;

export class AppError extends Error {
  readonly code: ErrorCode;
  /** Lỗi theo từng trường (chỉ tên trường và lời nhắc, không lặp lại giá trị người dùng nhập). */
  readonly fields?: Record<string, string>;

  constructor(code: ErrorCode, options: { fields?: Record<string, string>; cause?: unknown; detail?: string } = {}) {
    super(options.detail ?? code, { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.fields = options.fields;
  }

  get status(): number {
    return ERRORS[this.code].status;
  }
}
