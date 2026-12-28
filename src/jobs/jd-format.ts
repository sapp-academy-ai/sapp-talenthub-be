/**
 * Đưa JD về một kiểu chung. Mỗi JD do một người soạn một kiểu (Heading, dòng đậm, dòng đánh số, PDF không còn định dạng):
 * ở đây mọi tiêu đề mục thành h2 (mục chính) hay h3 (mục con), chữ khác giữ nguyên. Không thêm, bớt, đổi thứ tự chữ.
 * Đầu vào là HTML đã qua danh sách trắng của sanitize.ts: thẻ đóng mở cân, `<` `>` trong chữ và thuộc tính đã được mã hoá.
 */

/** Thuộc tính nội bộ sanitize.ts đặt lên span để báo chữ đậm, nghiêng; không bao giờ ra ngoài. */
export const BOLD = 'data-b';
export const ITALIC = 'data-i';

interface El {
  tag: string;
  open: string;
  close: string;
  kids: Node[];
}
type Node = El | string;

const VOID = new Set(['br', 'hr']);
const INLINE = new Set(['span', 'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'a', 'br']);
const HEADING = /^h[1-6]$/;
/** Dòng dài hơn mức này là câu văn, không phải tiêu đề. */
const TITLE_MAX = 120;

const el = (tag: string, kids: Node[]): El => ({ tag, open: `<${tag}>`, close: `</${tag}>`, kids });
const isEl = (n: Node): n is El => typeof n !== 'string';

function parse(html: string): Node[] {
  const root = el('root', []);
  const stack = [root];
  for (const [token, slash, name] of html.matchAll(/<(\/?)([a-z][a-z0-9]*)\b[^>]*>|[^<]+/g)) {
    const top = stack[stack.length - 1]!;
    if (!name) top.kids.push(token);
    else if (slash) {
      if (stack.length > 1) stack.pop();
    } else {
      const node: El = { tag: name, open: token, close: VOID.has(name) ? '' : `</${name}>`, kids: [] };
      top.kids.push(node);
      if (!VOID.has(name)) stack.push(node);
    }
  }
  return root.kids;
}

const render = (nodes: Node[]): string => nodes.map((n) => (isEl(n) ? n.open + render(n.kids) + n.close : n)).join('');
const raw = (nodes: Node[]): string => nodes.map((n) => (isEl(n) ? (n.tag === 'br' ? ' ' : raw(n.kids)) : n)).join('');
const textOf = (nodes: Node[]): string => raw(nodes).replace(/&nbsp;|\s/g, ' ').replace(/&amp;/g, '&').replace(/ +/g, ' ').trim();
const inlineOnly = (nodes: Node[]): boolean => nodes.every((n) => !isEl(n) || (INLINE.has(n.tag) && inlineOnly(n.kids)));
const allBold = (nodes: Node[]): boolean => nodes.every((n) => (isEl(n) ? n.tag === 'strong' || n.tag === 'b' || allBold(n.kids) : textOf([n]) === ''));

/** span có dấu đậm, nghiêng → strong, em; hai strong (hay em) liền nhau gộp làm một. */
function emphasis(nodes: Node[]): Node[] {
  const out: Node[] = [];
  for (const n of nodes) {
    let next = n;
    if (isEl(n)) {
      n.kids = emphasis(n.kids);
      if (n.tag === 'span') {
        const bold = n.open.includes(BOLD);
        const italic = n.open.includes(ITALIC);
        if (italic) next = el('em', n.kids);
        if (bold) next = el('strong', italic ? [next] : n.kids);
      }
    }
    const prev = out[out.length - 1];
    if (prev && isEl(prev) && isEl(next) && prev.tag === next.tag && (next.tag === 'strong' || next.tag === 'em')) {
      for (const k of next.kids) prev.kids.push(k);
    } else out.push(next);
  }
  return out;
}

/** Bỏ thẻ đậm trong tiêu đề: tiêu đề đã đậm sẵn, và đậm nửa chừng làm các tiêu đề trông khác nhau. */
const withoutBold = (nodes: Node[]): Node[] => nodes.flatMap((n) => (!isEl(n) ? [n] : n.tag === 'strong' || n.tag === 'b' ? withoutBold(n.kids) : [{ ...n, kids: withoutBold(n.kids) }]));

/** Trong gạch đầu dòng, ô bảng, trích dẫn không có tiêu đề: gỡ thẻ, còn khối khác bên cạnh thì để thành đoạn văn. */
function plainInside(node: El): void {
  const alone = node.kids.filter((k) => textOf([k]) !== '').length === 1;
  node.kids = node.kids.flatMap((k) => {
    if (!isEl(k)) return [k];
    plainInside(k);
    if (!HEADING.test(k.tag)) return [k];
    return alone ? k.kids : [el('p', k.kids)];
  });
}

/** Gỡ đoạn văn nằm trong tiêu đề, xuống dòng giữa hai đoạn để chữ không dính nhau. */
function joined(nodes: Node[]): Node[] {
  const out: Node[] = [];
  let wasBlock = false;
  for (const k of nodes) {
    if (textOf([k]) === '') continue;
    const block = isEl(k) && (k.tag === 'p' || k.tag === 'div' || HEADING.test(k.tag));
    if (out.length > 0 && (block || wasBlock)) out.push({ tag: 'br', open: '<br>', close: '', kids: [] });
    for (const x of block ? (k as El).kids : [k]) out.push(x);
    wasBlock = block;
  }
  return out;
}

/** Các khối chữ nằm thẳng trong bài (kể cả trong div, span bọc ngoài): chỉ những khối này mới có thể là tiêu đề mục. */
function flow(nodes: Node[], out: El[] = []): El[] {
  for (const n of nodes) {
    if (!isEl(n) || (INLINE.has(n.tag) && inlineOnly(n.kids))) continue;
    if (HEADING.test(n.tag) && !inlineOnly(n.kids)) {
      n.kids = joined(n.kids);
      // Heading bọc cả danh sách, bảng: chỉ là khung, không phải tiêu đề.
      if (!inlineOnly(n.kids)) Object.assign(n, el('div', n.kids));
    }
    if (HEADING.test(n.tag) || n.tag === 'p' || (n.tag === 'div' && inlineOnly(n.kids))) out.push(n);
    else if (n.tag === 'div' || INLINE.has(n.tag)) flow(n.kids, out);
    else plainInside(n);
  }
  return out;
}

/** letter: số La Mã hay chữ cái (I. II. / A. B.); number: 1. 2.; sub: 1.1. */
type Numbering = 'letter' | 'number' | 'sub' | '';
/** Số đi với đơn vị hay ngày tháng: tiền lương, hạn nộp…, không phải tên mục. */
const AMOUNT = /\d\s?\/\s?\d|\d\s?(%|(triệu|tr|nghìn|usd|vnđ|vnd|đồng|đ|năm|tháng|giờ|điểm)(?!\p{L}))/iu;

function numbering(text: string): Numbering {
  if (/^\d{1,2}(\.\d{1,2}){1,3}(\.(?!\d)|\s)/.test(text)) return /^[\d.]+\s?(%|(triệu|tr|nghìn|usd|vnđ|đồng|đ|năm|tháng|giờ|điểm)(?!\p{L}))/u.test(text) ? '' : 'sub';
  if (/^\d{1,2}\s?[.)](?!\d)/.test(text)) return 'number';
  if (/^([IVX]{1,5}|[A-H])\s?[.)]\s?\p{L}/u.test(text)) return 'letter';
  return '';
}

/** Phần chữ của tiêu đề, bỏ số thứ tự ở đầu và chú thích trong ngoặc ở cuối. */
const nameOf = (text: string): string => text.replace(/^(\d[\d.]*\)?|([IVX]{1,5}|[A-H])\s?[.)])\s*/, '').replace(/\s*\([^)]*\)\s*$/, '').trim();
const isCaps = (text: string): boolean => /\p{L}{2}/u.test(nameOf(text)) && nameOf(text) === nameOf(text).toUpperCase();

const KNOWN = new RegExp(
  '^(' +
    [
      'mô tả( công việc)?',
      '(trách nhiệm|nhiệm vụ)( chính| công việc)?',
      'mục tiêu (vị trí|công việc)',
      'tổng quan',
      '(về|giới thiệu( về)?|tổng quan) (vị trí|công ty|sapp( academy)?)',
      'yêu cầu( ứng viên| công việc| năng lực)?',
      'chỉ số đánh giá hiệu quả',
      '(quyền lợi|phúc lợi|đãi ngộ|chế độ đãi ngộ)( và đãi ngộ| và phúc lợi)?',
      '(thời gian|địa điểm)( và địa điểm)? làm việc',
      '(thông tin|cách thức) ứng tuyển',
      'job description|responsibilities|requirements|benefits',
    ].join('|') +
    ')$',
);
const isKnown = (text: string): boolean => text.length <= TITLE_MAX && KNOWN.test(nameOf(text.replace(/\s*:$/, '')).normalize('NFC').toLowerCase());

interface Line {
  node: El;
  text: string;
  kind: Numbering;
  /** Dòng đậm ngắn, không phải câu văn hay "Nhãn: giá trị". */
  bold: boolean;
  /** Không cần chữ đậm vẫn chắc là tiêu đề: "1. CHỮ HOA", "2.1. Tên mục". */
  sure: boolean;
}

function lineOf(node: El): Line {
  const text = textOf(node.kids);
  const kind = numbering(text);
  const short = text !== '' && text.length <= TITLE_MAX && !/[.;:,]$/.test(text) && !/^[^:]{1,40}:\s*\S/.test(text);
  if (!short) return { node, text, kind, bold: false, sure: false };
  const name = nameOf(text);
  // Không đậm thì phải chặt hơn: "1. CV", "2. IELTS 7.0" là ý trong danh sách, không phải tên mục.
  const sure = kind === 'sub' ? /^[\d.]+\.\s/.test(text) : kind !== '' && isCaps(text) && name.length >= 8 && !/[\d,]/.test(name);
  const phrase = kind !== '' || !(/!$|^\d/.test(text) || AMOUNT.test(text));
  return { node, text, kind, bold: phrase && allBold(node.kids), sure };
}

/** Dòng có thể là tiêu đề mục. */
const isTitle = (l: Line): boolean => l.bold || l.sure || isKnown(l.text);

const setTag = (node: El, tag: string, kids: Node[] = node.kids): void => void Object.assign(node, el(tag, kids));
const setHeading = (node: El, level: 2 | 3): void => setTag(node, `h${level}`, withoutBold(node.kids));

/** JD dùng kiểu Heading: cấp cao nhất là mục chính, còn lại là mục con. */
function fromHeadings(lines: Line[], heads: Line[]): void {
  const depth = (l: Line): number => Number(l.node.tag[1]);
  const [first, ...rest] = heads;
  // Tên vị trí đặt Heading ở đầu bài, cao hơn mọi mục bên dưới: trang đã có tên tin, để thành dòng đậm.
  const at = first && !first.kind ? lines.indexOf(first) : -1;
  const leads = first && (at === 0 || (at === 1 && !isKnown(first.text))) && (!isKnown(first.text) || rest.some((l) => isKnown(l.text))) && rest.every((l) => depth(l) > depth(first));
  const below = lines.slice(at + 1);
  const title = leads && (rest.length > 0 || (!isKnown(first.text) && below.some(isTitle))) ? first : undefined;
  if (title) setTag(title.node, 'p', [el('strong', withoutBold(title.node.kids))]);
  // Chỉ tên vị trí dùng Heading, các mục là dòng đậm hay đánh số.
  if (title && rest.length === 0) return fromLines(below, true);
  const sections = title ? rest : heads;
  const top = sections.reduce((min, l) => Math.min(min, depth(l)), 6);
  const levels = new Map(sections.map((l): [Line, 2 | 3] => [l, l.kind === 'sub' || depth(l) > top ? 3 : 2]));
  const peers = new Map<Numbering, 2 | 3>();
  for (const [l, level] of levels) if (l.kind && !peers.has(l.kind)) peers.set(l.kind, level);
  for (const l of lines) {
    if (levels.has(l) || l === title) continue;
    const peer = l.bold ? peers.get(l.kind) : undefined;
    if (peer) levels.set(l, peer);
    else if (isKnown(l.text)) levels.set(l, 2);
  }
  for (const [l, level] of levels) setHeading(l.node, level);
}

/** JD không dùng Heading: nhận tiêu đề theo số thứ tự, chữ đậm, tên mục quen thuộc. */
function fromLines(lines: Line[], titled = false): void {
  const titles = lines.filter(isTitle);
  const opening = titled ? undefined : lines[0];
  const has = (test: (l: Line) => boolean): boolean => titles.some(test);
  // Kiểu đánh số của mục chính là kiểu chứa nhiều tên mục quen thuộc nhất; bằng nhau thì La Mã hay chữ cái, rồi số thường,
  // rồi dòng không số (cần từ hai tên quen thuộc, vì một tên có thể là tên của cả bài).
  const known = (kind: Numbering): number => titles.filter((l) => l.kind === kind && isKnown(l.text)).length;
  const score = (kind: Numbering): number => (!has((l) => l.kind === kind) ? -1 : kind === '' && known(kind) < 2 ? -0.5 : known(kind));
  const main = (['letter', 'number', ''] as const).reduce((best, kind) => (score(kind) > score(best) ? kind : best));
  const capsNumber = has((l) => l.kind === 'number' && isCaps(l.text));
  let isMain: (l: Line) => boolean;
  const byName = (l: Line): boolean => !l.kind && (isKnown(l.text) || (l !== opening && isCaps(l.text)));
  if (main === 'letter' && score(main) >= 0) isMain = (l) => l.kind === 'letter';
  else if (main === 'number') isMain = (l) => l.kind === 'number' && (!capsNumber || isCaps(l.text) || isKnown(l.text));
  else if (has((l) => isKnown(l.text))) isMain = byName;
  else isMain = (l) => l !== opening && l.kind !== 'sub';
  let started = false;
  for (const l of titles) {
    const top = isMain(l);
    started ||= top;
    // Trước mục chính đầu tiên là tên vị trí, thông tin chung: giữ nguyên.
    if (started) setHeading(l.node, top ? 2 : 3);
  }
}

/** PDF hay dính tiêu đề mục vào cuối đoạn trước, thành mảnh chữ cuối cùng của đoạn: tách ra. */
function splitGlued(nodes: Node[]): Node[] {
  return nodes.flatMap((n): Node[] => {
    if (!isEl(n)) return [n];
    if (n.tag === 'div') n.kids = splitGlued(n.kids);
    const last = n.kids[n.kids.length - 1];
    if (n.tag !== 'p' || n.kids.length < 2 || !last || !isEl(last) || last.tag === 'a') return [n];
    const line = lineOf(el('p', [last]));
    // Đoạn trước phải đã hết câu, nếu không thì mảnh cuối là phần còn lại của câu.
    if (!line.sure || line.kind === 'sub' || !/[.!?;:)]$/.test(textOf(n.kids.slice(0, -1)))) return [n];
    n.kids = n.kids.slice(0, -1);
    return [n, line.node];
  });
}

export function formatJd(html: string): string {
  const nodes = splitGlued(emphasis(parse(html)));
  const all = flow(nodes).map(lineOf);
  const lines = all.filter((l) => l.text !== '');
  const heads = lines.filter((l) => HEADING.test(l.node.tag) && l.text.length <= TITLE_MAX * 2);
  // Dòng trống hay cả đoạn văn dài bị đặt kiểu Heading: là đoạn văn.
  for (const l of all) if (HEADING.test(l.node.tag) && (l.text === '' || l.text.length > TITLE_MAX * 2)) setTag(l.node, 'p');
  if (heads.length > 0) fromHeadings(lines, heads);
  else fromLines(lines);
  return render(nodes);
}
