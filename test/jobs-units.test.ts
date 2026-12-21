import { describe, expect, it } from 'vitest';
import { driveFileId } from '../src/google/drive.js';
import { sanitizeJobHtml } from '../src/jobs/sanitize.js';
import { jobTypeOf, parseDate, slugify, vnToday } from '../src/jobs/text.js';

describe('parseDate', () => {
  it.each([
    [46371, '2026-12-15'],
    [46371.75, '2026-12-15'],
    ['2026-12-15', '2026-12-15'],
    ['2026-12-15 08:30:00', '2026-12-15'],
    ['15/12/2026', '2026-12-15'],
    ['5/1/2027', '2027-01-05'],
    // 1797267600 = 2026-12-15 00:00 giờ VN (2026-12-14 17:00 UTC)
    [1797267600, '2026-12-15'],
    ['1797267600', '2026-12-15'],
    // 17:00 UTC ngày 25 là 0h ngày 26 giờ VN
    ['2026-12-25T17:00:00Z', '2026-12-26'],
    ['2026-12-25T16:59:59+00:00', '2026-12-25'],
    ['2026-12-26T00:30:00+07:00', '2026-12-26'],
    ['2026-12-25 17:00:00Z', '2026-12-26'],
    ['2026-12-25T23:00:00-05', '2026-12-26'],
    ['2026-12-25T12:00:00+0700', '2026-12-25'],
  ])('%s → %s', (input, out) => {
    expect(parseDate(input)).toBe(out);
  });

  it.each([['31/02/2026'], ['2026-13-01'], [''], ['sắp hết hạn'], [0], [-5], [Number.NaN], [null], [true], ['1899-12-31'], ['2026-02-30T10:00:00Z'], ['2026-12-25T25:00:00Z']])('%s → null', (input) => {
    expect(parseDate(input)).toBeNull();
  });
});

describe('vnToday', () => {
  it('theo giờ VN, không theo giờ máy chủ', () => {
    expect(vnToday(new Date('2026-12-21T16:59:59Z'))).toBe('2026-12-21');
    expect(vnToday(new Date('2026-12-21T17:00:00Z'))).toBe('2026-12-22');
  });
});

describe('slugify', () => {
  it.each([
    ['Chuyên viên vận hành lớp học', 'chuyen-vien-van-hanh-lop-hoc'],
    ['B2B Financial Advisory & Solutions Manager/ B2B Portfolio Manager (SAPP Business)', 'b2b-financial-advisory-solutions-manager-b2b-portfolio-manager-sapp-business'],
    ['Đào tạo — Giảng viên', 'dao-tao-giang-vien'],
    ['!!!', 'tin-tuyen-dung'],
  ])('%s → %s', (title, slug) => {
    expect(slugify(title)).toBe(slug);
  });

  it('cắt tối đa 80 ký tự, không để gạch nối cuối', () => {
    const slug = slugify('a '.repeat(100));
    expect(slug.length).toBeLessThanOrEqual(80);
    expect(slug.endsWith('-')).toBe(false);
  });
});

describe('jobTypeOf', () => {
  it.each([
    ['Toàn thời gian', 'ft'],
    ['ft', 'ft'],
    ['Bán thời gian', 'pt'],
    ['parttime', 'pt'],
    ['Thực tập', 'intern'],
    ['it', 'intern'],
    ['Freelancer', 'fl'],
    ['', 'other'],
    ['volunteer', 'other'],
  ])('%s → %s', (raw, code) => {
    expect(jobTypeOf(raw).code).toBe(code);
  });
});

describe('driveFileId', () => {
  it.each([
    ['https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz_-123/edit', '1AbCdEfGhIjKlMnOpQrStUvWxYz_-123'],
    ['https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz', '1AbCdEfGhIjKlMnOpQrStUvWxYz'],
    ['https://example.com/d/1AbCdEfGhIjKlMnOpQrStUvWxYz', null],
    ['http://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit', null],
    ['', null],
  ])('%s → %s', (link, id) => {
    expect(driveFileId(link)).toBe(id);
  });
});

describe('sanitizeJobHtml', () => {
  it.each([
    ['<a href="javascript:alert(1)">x</a>', '<span>x</span>'],
    ['<a href=" JaVaScRiPt:alert(1)">x</a>', '<span>x</span>'],
    ['<a href="//evil.example/x">x</a>', '<span>x</span>'],
    ['<a href="https://www.google.com/url?q=javascript:alert(1)">x</a>', '<span>x</span>'],
    ['<a>không link</a>', '<span>không link</span>'],
    ['<p>x</p><body>y</body>', '<p>x</p>y'],
    ['<!DOCTYPE html><html><head><title>t</title></head><body><p>thân</p></body></html>', '<p>thân</p>'],
    ['<a href="mailto:hr@example.com" onclick="x()" target="_self">mail</a>', '<a href="mailto:hr@example.com" target="_blank" rel="noopener noreferrer nofollow">mail</a>'],
    ['<svg><script>alert(1)</script></svg>chữ', 'chữ'],
    ['<p>a<style>p{}</style>b</p>', '<p>ab</p>'],
    ['<td colspan="2" style="x">ô</td>', '<td colspan="2">ô</td>'],
    ['<p>&nbsp;</p><p>giữ</p>', '<p>giữ</p>'],
  ])('%s', (input, out) => {
    expect(sanitizeJobHtml(input)).toBe(out);
  });
});
