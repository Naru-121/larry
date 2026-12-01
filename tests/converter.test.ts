import { describe, expect, it } from 'vitest';
import { convertToMarkdown, type PdfLike, type TextItemLike } from '../src/pdf2md/converter';

function item(str: string, x: number, y: number, size = 10, bold = false): TextItemLike {
  return {
    str,
    transform: [size, 0, 0, size, x, y],
    width: str.length * size * 0.5,
    height: size,
    fontName: bold ? 'Helvetica-Bold' : 'Helvetica',
  };
}

/** Four pages with running header/footer, headings, a list and a table. */
function fixture(): PdfLike {
  const pages: TextItemLike[][] = [
    [
      item('RUNNING HEADER', 56, 780, 8),
      item('Chapter One', 56, 730, 24, true),
      item('This is the first sentence of the paragraph and it continues', 56, 690),
      item('onto a second line without a full stop at the end', 56, 675),
      item('inter-', 56, 640),
      item('national agreement', 56, 625),
      item('• First bullet', 56, 590),
      item('• Second bullet', 56, 575),
      item('Name', 56, 540),
      item('Value', 220, 540),
      item('Notes', 380, 540),
      item('Alpha', 56, 520),
      item('12', 220, 520),
      item('short', 380, 520),
      item('Page 1 of 4', 56, 30, 8),
    ],
    [
      item('RUNNING HEADER', 56, 780, 8),
      item('Chapter Two', 56, 730, 24, true),
      item('Second page body text that should survive conversion.', 56, 700),
      item('Page 2 of 4', 56, 30, 8),
    ],
    [
      item('RUNNING HEADER', 56, 780, 8),
      item('Chapter Three', 56, 730, 24, true),
      item('Third page body text.', 56, 700),
      item('Page 3 of 4', 56, 30, 8),
    ],
    [
      item('RUNNING HEADER', 56, 780, 8),
      item('Chapter Four', 56, 730, 24, true),
      item('Fourth page body text.', 56, 700),
      item('Page 4 of 4', 56, 30, 8),
    ],
  ];

  return {
    numPages: pages.length,
    async getPage(n: number) {
      return {
        async getTextContent() {
          return { items: pages[n - 1] };
        },
      };
    },
  };
}

describe('PDF → Markdown converter', () => {
  it('marks pages and keeps document order', async () => {
    const result = await convertToMarkdown(fixture());
    expect(result.pages).toHaveLength(4);
    expect(result.fullMarkdown).toContain('<!-- page 1 -->');
    expect(result.fullMarkdown).toContain('<!-- page 4 -->');
    expect(result.fullMarkdown.indexOf('Chapter One')).toBeLessThan(
      result.fullMarkdown.indexOf('Chapter Two'),
    );
  });

  it('turns large bold lines into headings', async () => {
    const result = await convertToMarkdown(fixture());
    expect(result.pages[0].markdown).toContain('# Chapter One');
    expect(result.headings.map((h) => h.text)).toContain('Chapter Two');
    expect(result.headings.find((h) => h.text === 'Chapter Two')?.page).toBe(2);
  });

  it('removes repeated running headers and footers', async () => {
    const result = await convertToMarkdown(fixture());
    expect(result.fullMarkdown).not.toContain('RUNNING HEADER');
    expect(result.fullMarkdown).not.toMatch(/Page \d of 4/);
  });

  it('rejoins words split across lines with a hyphen', async () => {
    const result = await convertToMarkdown(fixture());
    expect(result.pages[0].markdown).toContain('international');
  });

  it('keeps bullets as Markdown list items', async () => {
    const result = await convertToMarkdown(fixture());
    expect(result.pages[0].markdown).toContain('- First bullet');
    expect(result.pages[0].markdown).toContain('- Second bullet');
  });

  it('detects simple tables', async () => {
    const result = await convertToMarkdown(fixture());
    const md = result.pages[0].markdown;
    expect(md).toContain('| Name | Value | Notes |');
    expect(md).toContain('| --- | --- | --- |');
    expect(md).toContain('| Alpha | 12 | short |');
  });

  it('can keep headers when removal is disabled', async () => {
    const result = await convertToMarkdown(fixture(), { removeHeadersFooters: false });
    expect(result.fullMarkdown).toContain('RUNNING HEADER');
  });

  it('uses OCR text for pages that have no text layer', async () => {
    const scanned: PdfLike = {
      numPages: 1,
      async getPage() {
        return { async getTextContent() { return { items: [] }; } };
      },
    };
    const result = await convertToMarkdown(scanned, {
      ocrText: (page) => (page === 1
        ? 'SCANNED PAGE TITLE\n\nThe recognised words appear here.\nThey continue on a second line.'
        : null),
    });
    expect(result.pages[0].markdown).toContain('# SCANNED PAGE TITLE');
    expect(result.pages[0].markdown).toContain('recognised words');
    // OCR blocks become separate paragraphs instead of one run-on line.
    expect(result.pages[0].markdown).toContain(
      'The recognised words appear here. They continue on a second line.',
    );
  });
});
