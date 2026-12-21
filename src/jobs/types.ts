/**
 * Dạng dữ liệu trả cho trang tuyển dụng: đúng hợp đồng kb/decisions/2026-12-21-hop-dong-api-tin-tuyen-dung.md.
 * Đổi gì ở đây phải sửa hợp đồng và báo bên FE (sapp-careers).
 */
export type JobSource = 'base' | 'talenthub';
export type JobTypeCode = 'ft' | 'pt' | 'intern' | 'fl' | 'other';

export interface JobLocation {
  name: string;
  address: string | null;
}

export interface JobSalary {
  text: string;
  min: number | null;
  max: number | null;
  currency: string | null;
}

export interface JobSummary {
  id: string;
  source: JobSource;
  slug: string;
  title: string;
  department: string | null;
  team: string | null;
  locations: JobLocation[];
  jobType: { code: JobTypeCode; label: string };
  level: string | null;
  salary: JobSalary;
  /** YYYY-MM-DD giờ VN. */
  openDate: string;
  /** YYYY-MM-DD giờ VN; tin còn hiện tới hết ngày này. */
  deadline: string;
}

export interface JobDetail extends JobSummary {
  descriptionHtml: string;
}

export interface Facet {
  value: string;
  label: string;
  count: number;
}

/** Nơi lấy JD của một tin: Google Docs (tin TalentHub) hoặc HTML đã có sẵn (tin Base, lưu trong tab sync). */
export type JobDescriptionRef = { kind: 'gdoc'; fileId: string } | { kind: 'html'; html: string } | { kind: 'none'; reason: string };

/** Một tin đang hiện, kèm chỗ lấy JD (không trả ra ngoài). */
export interface Job extends JobSummary {
  description: JobDescriptionRef;
}
