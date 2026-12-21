/** Luật chép từ CMS TalentHub (B5_UngVien.gs của sapp-talenthub-test): giá trị kỳ vọng tính tay từ code CMS. */
import { describe, expect, it } from 'vitest';
import { abbreviate, cvFileName, findDuplicate, nextUvCode, normPhone } from '../src/applications/cms-rules.js';

describe('luật chép từ CMS', () => {
  it('viết tắt vị trí theo code vietTat_ của CMS (dấu - tách từ, tối đa 6 ký tự); tên rỗng thành VT', () => {
    // Comment của vietTat_ ghi ví dụ "FPP", nhưng code CMS đổi "-" thành khoảng trắng nên ra FPPT: BE theo code.
    expect([abbreviate('FBP Procurement Part-time'), abbreviate('Chuyên viên Marketing'), abbreviate('  '), abbreviate('Đào tạo & Phát triển Nội bộ Toàn quốc 2027')]).toEqual([
      'FPPT',
      'CVM',
      'VT',
      'DTPTNB',
    ]);
  });

  it('SĐT: 9 số cuối; ít hơn 9 số thì coi như không có', () => {
    expect([normPhone('+84 901 234 567'), normPhone('0901234567'), normPhone('12345678'), normPhone('')]).toEqual(['901234567', '901234567', '', '']);
  });

  it('mã UV kế tiếp: chỉ đếm UV+số đúng dạng; dãy trống bắt đầu UV00001; quá 99999 không bị cắt', () => {
    expect([nextUvCode([]), nextUvCode(['UV00009', 'uv00500', 'UV12', ' UV00010 ', 'KH99999']), nextUvCode(['UV99999'])]).toEqual(['UV00001', 'UV00013', 'UV100000']);
  });

  it('tên file CV theo tenFileCv_', () => {
    expect(cvFileName('UV00042', 'Chuyên viên Marketing', new Date('2026-12-20T03:04:05Z'), 'Nguyễn Văn A', 'PDF')).toBe('UV00042_CVM_Website_20122026_Nguyen_Van_A.pdf');
  });

  it('hồ sơ trùng: dòng không mã bị bỏ; không trùng gì thì none', () => {
    const rows = [{ ma_uv: '', ho_ten: 'Nguyễn Văn A', email: 'uv01@example.com', sdt: '', black_list: false }];
    expect(findDuplicate(rows, { name: 'Nguyễn Văn A', email: 'uv01@example.com', phone: '' })).toEqual({ kind: 'none' });
  });
});
