import { buildIndex, chunkMarkdown, search, splitPages } from './bm25';

export interface BuildContextOptions {
  /** Max tokens for the whole context block (4 chars ≈ 1 token). */
  contextLimit?: number;
  /** Pages before/after the current page to always include. */
  pageWindow?: number;
  /** BM25 chunks to add. */
  topChunks?: number;
}

export interface AiContext {
  /** The text sent to the model as document context. */
  text: string;
  /** Pages included, in order. */
  pages: number[];
  /** Pages cited / retrievable for the UI. */
  citations: number[];
  /** Approximate token count. */
  tokens: number;
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function pageSection(sections: Array<{ page: number; text: string }>, page: number): string {
  const section = sections.find((s) => s.page === page);
  return section ? section.text : '';
}

/**
 * Build the model context:
 *   current page ±1 (priority), then top BM25 chunks from the whole document,
 *   trimmed to the model's context budget.
 */
export function buildContext(
  markdown: string,
  currentPage: number,
  question: string,
  options: BuildContextOptions = {},
): AiContext {
  const contextLimit = options.contextLimit ?? 8192;
  const pageWindow = options.pageWindow ?? 1;
  const topChunks = options.topChunks ?? 4;

  if (!markdown || !markdown.trim()) {
    return {
      text: `CURRENT PAGE: ${currentPage}\n\n(No document text is available yet.)`,
      pages: [currentPage],
      citations: [currentPage],
      tokens: 20,
    };
  }

  const sections = splitPages(markdown);
  const maxPage = sections.reduce((m, s) => Math.max(m, s.page), currentPage);
  const includePages: number[] = [];
  for (let p = Math.max(1, currentPage - pageWindow); p <= Math.min(maxPage, currentPage + pageWindow); p++) {
    includePages.push(p);
  }

  const pieces: string[] = [];
  const usedPages = new Set<number>();

  // Always keep the current page window, even if it alone exceeds the budget.
  for (const page of includePages) {
    const text = pageSection(sections, page);
    if (!text) continue;
    pieces.push(`<!-- page ${page} -->\n${text}`);
    usedPages.add(page);
  }

  const chunks = chunkMarkdown(markdown, 800, 150);
  const index = buildIndex(chunks);
  const hits = search(index, question, topChunks);

  const header = `CURRENT PAGE: ${currentPage}\n\nDOCUMENT CONTEXT:\n`;
  const budgetChars = contextLimit * 4;
  let used = header.length + pieces.join('\n\n').length;

  for (const hit of hits) {
    if (used >= budgetChars) break;
    const already = hit.chunk.pages.every((p) => usedPages.has(p));
    if (already) continue;
    const remaining = budgetChars - used;
    if (remaining < 200) break;
    let text = hit.chunk.text;
    if (text.length > remaining - 80) text = text.slice(0, Math.max(0, remaining - 80)).trim();
    if (!text) continue;
    const label = hit.chunk.pages.length > 1
      ? `pages ${hit.chunk.pages[0]}–${hit.chunk.pages[hit.chunk.pages.length - 1]}`
      : `page ${hit.chunk.page}`;
    const block = `<!-- ${label} (retrieved) -->\n${text}`;
    pieces.push(block);
    used += block.length + 2;
    hit.chunk.pages.forEach((p) => usedPages.add(p));
  }

  let text = header + pieces.join('\n\n');
  if (text.length > budgetChars) text = text.slice(0, budgetChars).trimEnd();

  const pages = [...usedPages].sort((a, b) => a - b);
  return {
    text,
    pages,
    citations: pages,
    tokens: estimateTokens(text),
  };
}

export default { buildContext, estimateTokens };
