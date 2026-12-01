/**
 * PDF → Markdown converter.
 *
 * Works on any object implementing `PdfLike`, so it can be unit-tested with
 * fixtures (no PDF.js / DOM required).
 */
export interface TextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
  fontName?: string;
}

export interface TextPageLike {
  getTextContent(): Promise<{ items: any[] }>;
}

export interface PdfLike {
  numPages: number;
  getPage(pageNumber: number): Promise<TextPageLike>;
}

export interface Heading {
  level: number;
  text: string;
  page: number;
  y: number;
}

export interface PageMarkdown {
  page: number;
  markdown: string;
  headings: Heading[];
}

export interface ConvertOptions {
  removeHeadersFooters?: boolean;
  /** Per-page OCR text override for scanned pages. */
  ocrText?: (page: number) => Promise<string | null> | string | null;
}

export interface ConvertResult {
  pages: PageMarkdown[];
  fullMarkdown: string;
  headings: Heading[];
}

interface Line {
  y: number;
  size: number;
  bold: boolean;
  items: TextItemLike[];
  text: string;
  x: number[];
}

const BULLET = /^[•●◦▪▫‣·\-*–—]\s+/;
const NUMBERED = /^(\d{1,3}|[a-zA-Z])[.)]\s+/;

function normalizeHeader(text: string): string {
  return text
    .toLowerCase()
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
}

function joinItems(items: TextItemLike[]): string {
  let out = '';
  for (const item of items) {
    const s = item.str ?? '';
    if (!s) continue;
    if (out && !/[\s-]$/.test(out) && !/^\s/.test(s)) out += ' ';
    out += s;
  }
  return out.replace(/\s+/g, ' ').trim();
}

function groupLines(items: TextItemLike[]): Line[] {
  const rows = new Map<number, TextItemLike[]>();
  const keys: number[] = [];
  for (const item of items) {
    if (!item.str || !item.str.trim()) continue;    const y = item.transform?.[5] ?? 0;
    let key = keys.find((k) => Math.abs(k - y) <= 2.5);
    if (key === undefined) {
      key = y;
      keys.push(key);
      rows.set(key, []);
    }
    rows.get(key)!.push(item);
  }
  const lines: Line[] = [];
  for (const [y, row] of rows) {
    row.sort((a, b) => (a.transform?.[4] ?? 0) - (b.transform?.[4] ?? 0));
    const text = joinItems(row);
    if (!text) continue;
    const sizes = row.map((i) => i.height ?? Math.abs(i.transform?.[3] ?? 10)).filter((n) => n > 0);
    const size = sizes.length ? Math.max(...sizes) : 10;
    const bold = row.some((i) => /bold|black|heavy/i.test(i.fontName ?? ''));
    lines.push({ y, size, bold, items: row, text, x: row.map((i) => i.transform?.[4] ?? 0) });
  }
  lines.sort((a, b) => b.y - a.y);
  return lines;
}

function median(values: number[]): number {
  if (!values.length) return 10;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** Does this line look like a table row? (3+ cells with wide gaps) */
function tableCells(line: Line): string[] | null {
  if (line.items.length < 3) return null;
  const cells = line.items.map((i) => (i.str ?? '').trim()).filter(Boolean);
  if (cells.length < 3) return null;
  const xs = line.x;
  let wideGaps = 0;
  for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] > 35) wideGaps++;
  return wideGaps >= 2 ? cells : null;
}

function headingLevel(line: Line, bodySize: number): number | null {
  const text = line.text.trim();
  if (!text || text.length > 90) return null;
  if (BULLET.test(text) || NUMBERED.test(text)) return null;
  const ratio = line.size / Math.max(bodySize, 1);
  if (ratio >= 1.75) return 1;
  if (ratio >= 1.4) return 2;
  if (ratio >= 1.18 && line.bold) return 3;
  if (ratio >= 1.18 && text.length < 60 && !/[.!?]$/.test(text)) return 3;
  return null;
}

function appendParagraph(paragraph: string, line: string): string {
  if (!paragraph) return line;
  // Rejoin words split by a hyphen at a line end.
  if (/[A-Za-z]-$/.test(paragraph) && /^[a-z]/.test(line)) {
    return paragraph.slice(0, -1) + line;
  }
  if (/[A-Za-z][,;:]$/.test(paragraph) || /^[a-z(]/.test(line)) {
    return paragraph + ' ' + line;
  }
  return paragraph + ' ' + line;
}

/** OCR has no font sizes, so a short standalone block without sentence punctuation is a heading. */
function isOcrHeading(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 80) return false;
  if (/[.,;:!?]$/.test(trimmed)) return false;
  if (BULLET.test(trimmed) || NUMBERED.test(trimmed)) return false;
  return trimmed.split(/\s+/).length <= 12;
}

function ocrLines(text: string): { lines: Line[]; headingFlags: boolean[] } {
  const blocks: string[] = [];
  let current = '';
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) {
      if (current) { blocks.push(current); current = ''; }
      continue;
    }
    current = current ? appendParagraph(current, line) : line;
  }
  if (current) blocks.push(current);

  const headingFlags = blocks.map(isOcrHeading);
  const lines: Line[] = blocks.map((block, idx) => {
    const size = headingFlags[idx] ? 18 : 10;
    const y = 10000 - idx * 40;
    return {
      y,
      size,
      bold: false,
      items: [{ str: block, transform: [1, 0, 0, size, 0, y], height: size }],
      text: block,
      x: [0],
    };
  });
  return { lines, headingFlags };
}

function isTableRow(line: Line): string[] | null {
  const cells = tableCells(line);
  if (!cells) return null;
  // Avoid treating ordinary justified text as a table: each cell should be short.
  if (cells.some((c) => c.length > 55)) return null;
  return cells;
}

export async function convertToMarkdown(
  pdf: PdfLike,
  options: ConvertOptions = {},
): Promise<ConvertResult> {
  const pageLines: Line[][] = [];
  const pageHeadingCandidates: Set<string>[] = [];
  const allSizes: number[] = [];

  for (let n = 1; n <= pdf.numPages; n++) {
    const ocr = options.ocrText ? await options.ocrText(n) : null;
    if (ocr && ocr.trim()) {
      const { lines, headingFlags } = ocrLines(ocr);
      pageLines.push(lines);
      pageHeadingCandidates.push(new Set());
      // Body size must ignore the synthetic heading sizes (10 = body text).
      lines.forEach((_, idx) => { if (!headingFlags[idx]) allSizes.push(10); });
    } else {
      const content = await (await pdf.getPage(n)).getTextContent();
      const lines = groupLines(content.items ?? []);
      pageLines.push(lines);
      allSizes.push(...lines.map((l) => l.size));
      const candidates = new Set<string>();
      for (const line of [...lines.slice(0, 2), ...lines.slice(-2)]) {
        candidates.add(normalizeHeader(line.text));
      }
      pageHeadingCandidates.push(candidates);
    }
  }

  const bodySize = median(allSizes);
  const repeated = new Set<string>();
  if (options.removeHeadersFooters !== false && pdf.numPages >= 3) {
    const counts = new Map<string, number>();
    for (const set of pageHeadingCandidates) {
      for (const text of set) counts.set(text, (counts.get(text) ?? 0) + 1);
    }
    const threshold = Math.ceil(pdf.numPages * 0.6);
    for (const [text, count] of counts) {
      if (count >= threshold && text.length > 1) repeated.add(text);
    }
  }

  const pages: PageMarkdown[] = [];
  const allHeadings: Heading[] = [];

  for (let i = 0; i < pageLines.length; i++) {
    const pageNumber = i + 1;
    const lines = pageLines[i].filter((line) => !repeated.has(normalizeHeader(line.text)));
    const out: string[] = [];
    const headings: Heading[] = [];
    let paragraph = '';
    let previous: Line | null = null;
    let tableBuffer: string[][] = [];

    const flushParagraph = () => {
      if (paragraph) {
        out.push(paragraph);
        out.push('');
        paragraph = '';
      }
    };
    const flushTable = () => {
      if (!tableBuffer.length) return;
      const width = Math.max(...tableBuffer.map((r) => r.length));
      const rows = tableBuffer.map((r) => {
        const cells = [...r];
        while (cells.length < width) cells.push('');
        return `| ${cells.join(' | ')} |`;
      });
      rows.splice(1, 0, `| ${Array(width).fill('---').join(' | ')} |`);
      out.push(rows.join('\n'));
      out.push('');
      tableBuffer = [];
    };

    for (const line of lines) {
      const text = line.text.trim();
      if (!text) continue;

      const cells = isTableRow(line);
      if (cells) {
        flushParagraph();
        tableBuffer.push(cells);
        previous = line;
        continue;
      }
      flushTable();

      const level = headingLevel(line, bodySize);
      if (level) {
        flushParagraph();
        out.push(`${'#'.repeat(level)} ${text}`);
        out.push('');
        headings.push({ level, text, page: pageNumber, y: line.y });
        previous = line;
        continue;
      }

      const bullet = BULLET.exec(text);
      if (bullet) {
        flushParagraph();
        out.push(`- ${text.slice(bullet[0].length).trim()}`);
        previous = line;
        continue;
      }
      const numbered = NUMBERED.exec(text);
      if (numbered) {
        flushParagraph();
        out.push(`${numbered[1]}. ${text.slice(numbered[0].length).trim()}`);
        previous = line;
        continue;
      }

      // A new block if the previous line was a heading/list or the vertical gap is large.
      const gap = previous ? previous.y - line.y : 0;
      const newBlock = !previous || gap > Math.max(bodySize * 1.9, 18);
      if (newBlock) {
        flushParagraph();
        paragraph = text;
      } else {
        paragraph = appendParagraph(paragraph, text);
      }
      previous = line;
    }
    flushTable();
    flushParagraph();

    const markdown = out.join('\n').trim();
    pages.push({ page: pageNumber, markdown, headings });
    allHeadings.push(...headings);
  }

  const fullMarkdown = pages
    .map((p) => `<!-- page ${p.page} -->\n\n${p.markdown}`.trimEnd())
    .join('\n\n');

  return { pages, fullMarkdown, headings: allHeadings };
}

export default { convertToMarkdown };
