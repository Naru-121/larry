/** Pure-JS BM25 over page-aware Markdown chunks. No dependencies. */

export interface DocChunk {
  id: number;
  /** First page in the chunk. */
  page: number;
  /** All pages covered by the chunk. */
  pages: number[];
  text: string;
  tokens: string[];
  length: number;
}

export interface ScoredChunk {
  chunk: DocChunk;
  score: number;
}

export interface BM25Index {
  chunks: DocChunk[];
  df: Map<string, number>;
  avgdl: number;
  total: number;
}

const STOP = new Set([
  'a','an','the','and','or','of','to','in','on','for','with','is','are','was','were','be',
  'been','being','it','its','this','that','these','those','as','at','by','from','but','not',
  'we','you','they','he','she','i','do','does','did','has','have','had','will','would','can',
  'could','should','may','might','must','than','then','so','if','into','about','which','who',
  'what','when','where','why','how','their','our','your','my','his','her','them','us','me',
]);

export function tokenize(text: string): string[] {
  const out: string[] = [];
  const matches = text.toLowerCase().match(/[a-z][a-z0-9'-]{1,}/g) ?? [];
  for (const token of matches) {
    const t = token.replace(/^[-']+|[-']+$/g, '');
    if (t.length < 2 || STOP.has(t)) continue;
    out.push(t);
  }
  return out;
}

/** Split `<!-- page N -->` Markdown into ordered page sections. */
export function splitPages(markdown: string): Array<{ page: number; text: string }> {
  const sections: Array<{ page: number; text: string }> = [];
  const regex = /<!--\s*page\s+(\d+)\s*-->/gi;
  const matches = [...markdown.matchAll(regex)];
  if (!matches.length) return [{ page: 1, text: markdown }];
  for (let i = 0; i < matches.length; i++) {
    const page = Number(matches[i][1]);
    const start = (matches[i].index ?? 0) + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index ?? markdown.length : markdown.length;
    sections.push({ page, text: markdown.slice(start, end).trim() });
  }
  return sections;
}

export function chunkMarkdown(
  markdown: string,
  chunkTokens = 800,
  overlap = 150,
): DocChunk[] {
  const sections = splitPages(markdown);
  const tokens: string[] = [];
  const pages: number[] = [];
  for (const section of sections) {
    const t = tokenize(section.text);
    for (const token of t) {
      tokens.push(token);
      pages.push(section.page);
    }
  }
  if (!tokens.length) return [];
  const chunks: DocChunk[] = [];
  const step = Math.max(1, chunkTokens - overlap);
  let id = 0;
  for (let start = 0; start < tokens.length; start += step) {
    const end = Math.min(tokens.length, start + chunkTokens);
    const slice = tokens.slice(start, end);
    if (!slice.length) break;
    const pageSlice = pages.slice(start, end);
    const uniquePages = [...new Set(pageSlice)];
    chunks.push({
      id: id++,
      page: uniquePages[0] ?? 1,
      pages: uniquePages,
      text: slice.join(' '),
      tokens: slice,
      length: slice.length,
    });
    if (end >= tokens.length) break;
  }
  return chunks;
}

export function buildIndex(chunks: DocChunk[]): BM25Index {
  const df = new Map<string, number>();
  let total = 0;
  for (const chunk of chunks) {
    total += chunk.length;
    const seen = new Set(chunk.tokens);
    for (const token of seen) df.set(token, (df.get(token) ?? 0) + 1);
  }
  return {
    chunks,
    df,
    avgdl: chunks.length ? total / chunks.length : 0,
    total: chunks.length,
  };
}

export function search(index: BM25Index, query: string, k = 4): ScoredChunk[] {
  const terms = [...new Set(tokenize(query))];
  if (!terms.length || !index.chunks.length) return [];
  const k1 = 1.5;
  const b = 0.75;
  const scored: ScoredChunk[] = [];

  for (const chunk of index.chunks) {
    const tf = new Map<string, number>();
    for (const token of chunk.tokens) tf.set(token, (tf.get(token) ?? 0) + 1);
    let score = 0;
    for (const term of terms) {
      const freq = tf.get(term) ?? 0;
      if (!freq) continue;
      const df = index.df.get(term) ?? 0;
      const idf = Math.log(1 + (index.total - df + 0.5) / (df + 0.5));
      const denom = freq + k1 * (1 - b + b * (chunk.length / Math.max(index.avgdl, 1)));
      score += idf * ((freq * (k1 + 1)) / denom);
    }
    if (score > 0) scored.push({ chunk, score });
  }
  scored.sort((a, b2) => b2.score - a.score);
  return scored.slice(0, k);
}

export default { tokenize, splitPages, chunkMarkdown, buildIndex, search };
