import type { SearchHit } from '../types';

export interface PageText {
  page: number;
  text: string;
}

/** Find every occurrence of `query`, grouped per page with a readable snippet. */
export function findHits(pages: PageText[], query: string, perPage = 30): SearchHit[] {
  const q = query.trim();
  if (!q) return [];
  const needle = q.toLowerCase();
  const hits: SearchHit[] = [];

  for (const page of pages) {
    const haystack = page.text.toLowerCase();
    let from = 0;
    let localIndex = 0;
    while (from <= haystack.length) {
      const idx = haystack.indexOf(needle, from);
      if (idx < 0) break;
      const start = Math.max(0, idx - 55);
      const end = Math.min(page.text.length, idx + q.length + 55);
      let snippet = page.text.slice(start, end).replace(/\s+/g, ' ').trim();
      if (start > 0) snippet = '…' + snippet;
      if (end < page.text.length) snippet = snippet + '…';
      hits.push({ page: page.page, localIndex, snippet });
      localIndex += 1;
      if (localIndex >= perPage) break;
      from = idx + Math.max(1, needle.length);
    }
  }
  return hits;
}

export default { findHits };
