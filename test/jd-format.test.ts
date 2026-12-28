import { describe, expect, it } from 'vitest';
import { sanitizeJobHtml } from '../src/jobs/sanitize.js';

/** Đoạn văn đậm như Google Docs xuất: chữ đậm nằm trong style của span. */
const b = (t: string) => `<p class="c1"><span style="font-weight:700;font-size:11pt">${t}</span></p>`;
const p = (t: string) => `<p class="c1"><span style="font-weight:400">${t}</span></p>`;
/** Các tiêu đề của kết quả, dạng "h2 chữ". */
const heads = (html: string) => [...html.matchAll(/<(h[1-6])>([\s\S]*?)<\/\1>/g)].map((m) => `${m[1]} ${m[2]!.replace(/<[^>]+>/g, '')}`);
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, '');

describe('JD: giữ chữ đậm, nghiêng của Google Docs', () => {
  it.each([
    ['đậm', '<p>a <span style="color:#000;font-weight:700">b</span></p>', '<p>a <strong>b</strong></p>'],
    ['đậm viết bằng chữ', '<p>a <span style="font-weight: bold">b</span></p>', '<p>a <strong>b</strong></p>'],
    ['nghiêng', '<p>a <span style="font-style:italic">b</span></p>', '<p>a <em>b</em></p>'],
    ['đậm và nghiêng', '<p>a <span style="font-weight:700;font-style:italic">b</span></p>', '<p>a <strong><em>b</em></strong></p>'],
    ['chữ thường', '<p>a <span style="font-weight:400;font-style:normal">b</span></p>', '<p>a <span>b</span></p>'],
    ['hai đoạn đậm liền nhau thành một', '<p>a <span style="font-weight:700">b</span><span style="font-weight:700">c</span></p>', '<p>a <strong>bc</strong></p>'],
    ['thẻ b bọc ngoài khi dán từ Google', '<b style="font-weight:normal"><p>a</p></b>', '<span><p>a</p></span>'],
  ])('%s', (_ten, input, out) => {
    expect(sanitizeJobHtml(input)).toBe(out);
  });
});

describe('JD: tiêu đề mục về hai cấp h2, h3', () => {
  it('kiểu Heading: cấp cao nhất là mục chính, tiêu đề không còn thẻ đậm bên trong', () => {
    const out = sanitizeJobHtml('<h1><span style="font-weight:700">Về vị trí</span></h1><p>x</p><h1>Quyền lợi</h1><h2>Lương</h2><h4>Thưởng</h4>');
    expect(out).toBe('<h2>Về vị trí</h2><p>x</p><h2>Quyền lợi</h2><h3>Lương</h3><h3>Thưởng</h3>');
  });

  it('tên vị trí là Heading 1 duy nhất ở đầu: thành dòng đậm, các mục bên dưới vẫn là mục chính', () => {
    const out = sanitizeJobHtml('<h1>Chuyên viên CFA</h1><h2>1. MỤC TIÊU</h2><h3>Kinh nghiệm</h3><h2>2. QUYỀN LỢI</h2>');
    expect(out).toBe('<p><strong>Chuyên viên CFA</strong></p><h2>1. MỤC TIÊU</h2><h3>Kinh nghiệm</h3><h2>2. QUYỀN LỢI</h2>');
  });

  it('gạch đầu dòng, ô bảng đặt kiểu Heading: là chữ thường', () => {
    expect(sanitizeJobHtml('<h1>Về vị trí</h1><ul><li><h1><span style="font-weight:400">Dùng AI thành thạo</span></h1></li></ul>')).toBe(
      '<h2>Về vị trí</h2><ul><li><span>Dùng AI thành thạo</span></li></ul>',
    );
    expect(sanitizeJobHtml('<table><tbody><tr><td><h2>Cấp bậc</h2><p>Nhân viên</p></td></tr></tbody></table>')).toBe(
      '<table><tbody><tr><td><p>Cấp bậc</p><p>Nhân viên</p></td></tr></tbody></table>',
    );
  });

  it('tiêu đề đậm lẻ giữa các Heading: theo cấp của mục cùng dãy số', () => {
    const out = sanitizeJobHtml(`<h1>Mô tả công việc</h1><h2>3. Thúc đẩy kết quả</h2><ul><li>x</li></ul>${b('4. Điều phối dịch vụ')}<h2>5. Cải tiến</h2><h1>Quyền lợi</h1>`);
    expect(heads(out)).toEqual(['h2 Mô tả công việc', 'h3 3. Thúc đẩy kết quả', 'h3 4. Điều phối dịch vụ', 'h3 5. Cải tiến', 'h2 Quyền lợi']);
  });

  it('không có Heading, đánh số La Mã và 3.1.: tên vị trí và dòng "Nhãn: giá trị" không thành tiêu đề', () => {
    const out = sanitizeJobHtml(
      b('B2B Consultant Specialist') + b('Phòng ban: HO') + b('I. GIỚI THIỆU') + p('SAPP là…') + b('Các lĩnh vực trọng tâm:') + b('III. NHIỆM VỤ') + b('3.1. Phân tích nhu cầu') + b('V. QUYỀN LỢI') + b('Thu nhập và ghi nhận'),
    );
    expect(heads(out)).toEqual(['h2 I. GIỚI THIỆU', 'h2 III. NHIỆM VỤ', 'h3 3.1. Phân tích nhu cầu', 'h2 V. QUYỀN LỢI', 'h3 Thu nhập và ghi nhận']);
    expect(out).toContain('<p><strong>B2B Consultant Specialist</strong></p><p><strong>Phòng ban: HO</strong></p>');
    expect(out).toContain('<p><strong>Các lĩnh vực trọng tâm:</strong></p>');
  });

  it('tên mục quen thuộc, không đậm, không số: vẫn là mục chính', () => {
    const out = sanitizeJobHtml(p('Mô tả công việc') + p('Quay video.') + p('Yêu cầu:') + '<ul><li>Yêu cầu</li></ul>' + p('ĐÃI NGỘ'));
    expect(heads(out)).toEqual(['h2 Mô tả công việc', 'h2 Yêu cầu:', 'h2 ĐÃI NGỘ']);
  });

  it('PDF không có chữ đậm: nhận mục theo số và chữ hoa, không nhận ý đánh số hay câu văn', () => {
    const out = sanitizeJobHtml(
      [
        'MÔ TẢ CÔNG VIỆC (JOB DESCRIPTION)', '1. TỔNG QUAN (ROLE OVERVIEW)', 'SAPP đang tìm người.', '2.1. Tư vấn khách hàng (Consulting)', '1. Professional Track – Lộ trình',
        '5. THÔNG TIN ỨNG TUYỂN (HOW TO APPLY)', '1. CV cá nhân (tiếng Việt).', '2.5 năm kinh nghiệm trở lên', '4.000.000 đồng phụ cấp', '1.5. Tư vấn khách hàng và chăm sóc đến khi đăng ký.',
      ].map(p).join(''),
    );
    expect(heads(out)).toEqual(['h2 1. TỔNG QUAN (ROLE OVERVIEW)', 'h3 2.1. Tư vấn khách hàng (Consulting)', 'h2 5. THÔNG TIN ỨNG TUYỂN (HOW TO APPLY)']);
  });

  it('PDF dính tiêu đề vào cuối đoạn trước: tách ra thành mục riêng', () => {
    expect(sanitizeJobHtml('<p><span>Xử lý phản hồi.</span><span> </span><span>3. YÊU CẦU ỨNG VIÊN (REQUIREMENTS)</span></p>')).toBe(
      '<p><span>Xử lý phản hồi.</span> </p><h2><span>3. YÊU CẦU ỨNG VIÊN (REQUIREMENTS)</span></h2>',
    );
  });

  it('đoạn đậm dài, đoạn đậm kết bằng dấu chấm: giữ là đoạn văn đậm', () => {
    const dai = 'Đây là một đoạn văn được bôi đậm toàn bộ '.repeat(5).trim();
    const out = sanitizeJobHtml(b('I. VỀ SAPP') + b(dai) + b('Gửi CV trước ngày 31.'));
    expect(out).toBe(`<h2>I. VỀ SAPP</h2><p><strong>${dai}</strong></p><p><strong>Gửi CV trước ngày 31.</strong></p>`);
  });

  it('JD soạn trên Base: div đậm là tiêu đề, JD không có mục nào giữ nguyên', () => {
    expect(heads(sanitizeJobHtml('<div><b>Mô tả công việc</b></div><div>Viết bài</div><div><b>Quyền lợi</b></div>'))).toEqual(['h2 Mô tả công việc', 'h2 Quyền lợi']);
    expect(sanitizeJobHtml('<p>Mô tả <b>Base</b></p>')).toBe('<p>Mô tả <b>Base</b></p>');
    expect(sanitizeJobHtml('')).toBe('');
  });
});

describe('JD: ca khó khi nhận tiêu đề', () => {
  it.each([
    ['tên mục không số, ý con có số', b, ['Mô tả công việc', '1. Tư vấn', 'Yêu cầu', '1. Học vấn', 'Quyền lợi'], ['h2 Mô tả công việc', 'h3 1. Tư vấn', 'h2 Yêu cầu', 'h3 1. Học vấn', 'h2 Quyền lợi']],
    ['như trên, không đậm, chữ hoa', p, ['MÔ TẢ CÔNG VIỆC', 'x.', 'YÊU CẦU', 'QUYỀN LỢI'], ['h2 MÔ TẢ CÔNG VIỆC', 'h2 YÊU CẦU', 'h2 QUYỀN LỢI']],
    ['mục chính đánh chữ cái', b, ['A. MÔ TẢ CÔNG VIỆC', '1. Tư vấn', 'B. YÊU CẦU', 'C. QUYỀN LỢI'], ['h2 A. MÔ TẢ CÔNG VIỆC', 'h3 1. Tư vấn', 'h2 B. YÊU CẦU', 'h2 C. QUYỀN LỢI']],
    ['mục chính đánh số, ý con đánh chữ cái', b, ['1. Mô tả công việc', 'A. Kỹ năng', 'B. Thái độ', '2. Yêu cầu'], ['h2 1. Mô tả công việc', 'h3 A. Kỹ năng', 'h3 B. Thái độ', 'h2 2. Yêu cầu']],
    ['mục chính viết hoa lẫn viết thường', b, ['1. TỔNG QUAN', '2. Yêu cầu', '1. Học vấn'], ['h2 1. TỔNG QUAN', 'h2 2. Yêu cầu', 'h3 1. Học vấn']],
    ['mục con không có chấm sau số, tên bắt đầu bằng từ chỉ đơn vị', b, ['2. YÊU CẦU', '2.1 Giờ làm việc', '2.2 Điểm cộng', '2.3 Năm kinh nghiệm'], ['h2 2. YÊU CẦU', 'h3 2.1 Giờ làm việc', 'h3 2.2 Điểm cộng', 'h3 2.3 Năm kinh nghiệm']],
    ['ngày, tiền, lời kêu gọi in đậm', b, ['Mô tả công việc', 'HẠN NỘP HỒ SƠ 31/12/2026', 'ỨNG TUYỂN NGAY!', 'Lương từ 15 đến 20 triệu', '1.000 USD thưởng', '10.5 triệu thưởng'], ['h2 Mô tả công việc']],
    ['ý đánh số viết tắt, không đậm', p, ['1. TỔNG QUAN VỊ TRÍ', '1. CV', '2. IELTS 7.0', '3. MBA, MSC'], ['h2 1. TỔNG QUAN VỊ TRÍ']],
  ])('%s', (_ten, dong, vao, ra) => {
    expect(heads(sanitizeJobHtml(vao.map(dong).join('')))).toEqual(ra);
  });

  it('tên vị trí là Heading 1 sau một dòng mở đầu, hay các mục bên dưới chỉ là dòng đậm: không thành mục', () => {
    expect(heads(sanitizeJobHtml('<p>SAPP tuyển dụng</p><h1>Chuyên viên Marketing</h1><h2>Mô tả công việc</h2><h2>Yêu cầu</h2>'))).toEqual(['h2 Mô tả công việc', 'h2 Yêu cầu']);
    const out = sanitizeJobHtml('<h1>Chuyên viên</h1>' + b('I. GIỚI THIỆU') + b('II. MÔ TẢ') + b('III. LƯƠNG THƯỞNG'));
    expect(out).toBe('<p><strong>Chuyên viên</strong></p><h2>I. GIỚI THIỆU</h2><h2>II. MÔ TẢ</h2><h2>III. LƯƠNG THƯỞNG</h2>');
  });

  it('câu văn kết bằng số và chữ viết tắt không bị cắt đôi', () => {
    const cau = '<p><span>Ưu tiên ứng viên đã đỗ </span><span>2. CFA LEVEL HAI</span></p>';
    expect(sanitizeJobHtml(cau)).toBe(cau);
  });

  it('tên mục quen thuộc là Heading 1 duy nhất, mục sau chỉ là dòng đậm: vẫn là mục chính', () => {
    expect(heads(sanitizeJobHtml('<h1>Mô tả công việc</h1><h2>1. Tư vấn</h2>' + b('Yêu cầu')))).toEqual(['h2 Mô tả công việc', 'h3 1. Tư vấn', 'h2 Yêu cầu']);
  });

  it('dòng trống đặt kiểu Heading: không để lại tiêu đề rỗng', () => {
    expect(sanitizeJobHtml('<h1><br></h1><h1>Quyền lợi</h1>')).toBe('<p><br /></p><h2>Quyền lợi</h2>');
  });

  it('khối nằm trong Heading: hai đoạn không dính chữ, danh sách không nằm trong tiêu đề', () => {
    expect(sanitizeJobHtml('<h2><p>Kỹ năng</p><p>Thái độ</p></h2>')).toBe('<h2>Kỹ năng<br>Thái độ</h2>');
    expect(sanitizeJobHtml('<h1><ul><li>x</li></ul></h1><h2>Yêu cầu</h2>')).toBe('<div><ul><li>x</li></ul></div><h2>Yêu cầu</h2>');
  });

  it('đoạn văn nằm trong Heading: không để p lồng trong p hay trong tiêu đề', () => {
    expect(sanitizeJobHtml('<h1><p>Chuyên viên</p></h1><h2><p>Mô tả</p></h2>')).toBe('<p><strong>Chuyên viên</strong></p><h2>Mô tả</h2>');
  });
});

describe('JD: an toàn và không mất chữ', () => {
  it('span rỗng giữa từ không thêm dấu cách, span chỉ có dấu cách giữ dấu cách', () => {
    expect(sanitizeJobHtml('<p>Mar<span></span>keting</p>')).toBe('<p>Marketing</p>');
    expect(sanitizeJobHtml('<p><span>a</span><span> </span><span>b</span></p>')).toBe('<p><span>a</span> <span>b</span></p>');
  });

  it('đầu vào rất lớn không làm nghẽn hay lỗi', { timeout: 5000 }, () => {
    expect(sanitizeJobHtml(`<p>${'('.repeat(160_000)}</p>`)).toHaveLength(160_007);
    expect(sanitizeJobHtml(`<p>1. ${'('.repeat(160_000)}</p>`)).toHaveLength(160_010);
    expect(sanitizeJobHtml(`<p>${'<span style="font-weight:700">a</span>'.repeat(40_000)}</p>`)).toContain('aaa');
    expect(sanitizeJobHtml('<h2>a</h2>'.repeat(150_000))).toContain('<h2>a</h2>');
  });

  it('chữ giữ nguyên thứ tự, không để lại thuộc tính nội bộ hay style', () => {
    const input = `<h1></h1>${b('I. A')}<ul><li>một<ul><li>hai</li></ul></li></ul><hr><p>a &lt;b&gt; &amp; c<br>d</p><table><tr><td colspan="2">ô</td></tr></table>${p('hết')}`;
    const out = sanitizeJobHtml(input);
    expect(text(out)).toBe(text(input));
    expect(out).toContain('<td colspan="2">ô</td>');
    expect(out).not.toMatch(/style|class|data-|<h1>/);
  });

  it('người soạn tự chèn thuộc tính nội bộ, script trong tiêu đề: bị bỏ', () => {
    const out = sanitizeJobHtml('<p>x <span data-b="1" data-i="1" onclick="x()">y</span></p><h1 onclick="x()">Mục<script>alert(1)</script></h1>');
    expect(out).toBe('<p>x <span>y</span></p><h2>Mục</h2>');
  });
});
