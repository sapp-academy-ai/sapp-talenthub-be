import sanitizeHtml from 'sanitize-html';
import { BOLD, ITALIC, formatJd } from './jd-format.js';

const style = (attribs: sanitizeHtml.Attributes): string => attribs.style ?? '';
const isBold = (attribs: sanitizeHtml.Attributes): boolean => /(^|;)\s*font-weight\s*:\s*(bold|[6-9]00)/i.test(style(attribs));
const isItalic = (attribs: sanitizeHtml.Attributes): boolean => /(^|;)\s*font-style\s*:\s*italic/i.test(style(attribs));
/** Dán từ Google Docs vào ô soạn thảo hay kèm <b style="font-weight:normal"> bọc cả bài: đó không phải chữ đậm. */
const boldTag = (tagName: string, attribs: sanitizeHtml.Attributes): sanitizeHtml.Tag => ({
  tagName: /(^|;)\s*font-weight\s*:\s*(normal|[1-5]00)/i.test(style(attribs)) ? 'span' : tagName,
  attribs: {},
});

/**
 * Làm sạch HTML của JD (Google Docs xuất ra, hay nội dung soạn trên Base) trước khi trả ra trang công khai.
 * Danh sách trắng: chỉ thẻ định dạng, không script/style/iframe/form/ảnh, không thuộc tính sự kiện hay style,
 * link chỉ http/https/mailto. Thẻ không được phép bị bỏ nhưng giữ chữ bên trong (trừ script, style… bỏ cả nội dung).
 * Google Docs ghi chữ đậm, nghiêng bằng style của span: đọc ra trước khi bỏ style. Sau đó formatJd đưa tiêu đề mục về một kiểu.
 */
const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    'p', 'br', 'hr', 'div', 'span',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'ul', 'ol', 'li',
    'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'blockquote',
    'a',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
  ],
  // target/rel của <a> do transformTags bên dưới đặt (ghi đè mọi thuộc tính người soạn đưa vào).
  allowedAttributes: { a: ['href', 'target', 'rel'], td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan'], span: [BOLD, ITALIC] },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript', 'title', 'head'],
  transformTags: {
    span: (tagName, attribs): sanitizeHtml.Tag => ({ tagName, attribs: { ...(isBold(attribs) && { [BOLD]: '1' }), ...(isItalic(attribs) && { [ITALIC]: '1' }) } }),
    b: boldTag,
    strong: boldTag,
    // Link trong Google Docs bị bọc qua https://www.google.com/url?q=<link thật>&sa=…: lấy lại link thật.
    // Link ra ngoài mở tab mới, không gửi referrer, không truyền quyền cho trang đích.
    a: (_tagName, attribs): sanitizeHtml.Tag => {
      let href = (attribs.href ?? '').trim();
      try {
        const u = new URL(href);
        if (/(^|\.)google\.com$/.test(u.hostname) && u.pathname === '/url' && u.searchParams.get('q')) href = u.searchParams.get('q')!;
      } catch {
        // href tương đối hay sai dạng: để allowedSchemes quyết định
      }
      // Không có link, hay link không phải http/https/mailto tuyệt đối: thành chữ thường, không để lại thẻ <a> chết.
      if (!/^(https?:\/\/|mailto:)/i.test(href)) return { tagName: 'span', attribs: {} };
      return { tagName: 'a', attribs: { href, target: '_blank', rel: 'noopener noreferrer nofollow' } };
    },
  },
};

export function sanitizeJobHtml(html: string): string {
  // Google Docs xuất cả trang <html><head><style>…: chỉ lấy phần thân. Đoạn HTML thường (JD của Base) giữ nguyên cả đoạn.
  const page = /^\s*(<!doctype[^>]*>\s*)?<html[\s>]/i.test(html);
  const body = page ? (/<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html) : html;
  return formatJd(sanitizeHtml(body, OPTIONS))
    .replace(/<(p|span|div|strong|em|h[1-6])>(\s|&nbsp;)*<\/\1>/g, (_all, tag: string, space?: string) => (space && /^(span|strong|em)$/.test(tag) ? ' ' : ''))
    .trim();
}
