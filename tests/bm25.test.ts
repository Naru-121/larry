import { describe, expect, it } from 'vitest';
import { buildIndex, chunkMarkdown, search, splitPages, tokenize } from '../src/ai/bm25';

const markdown = [
  '<!-- page 1 -->',
  'The introduction explains the scope of the handbook and its intended audience.',
  '<!-- page 2 -->',
  'Photosynthesis converts light energy into chemical energy inside chloroplasts.',
  '<!-- page 3 -->',
  'The conclusion restates the argument and offers practical exercises for readers.',
].join('\n\n');

describe('tokenize', () => {
  it('lowercases, drops stop words and very short tokens', () => {
    const tokens = tokenize('The QUICK brown fox is in the garden');
    expect(tokens).toContain('quick');
    expect(tokens).toContain('garden');
    expect(tokens).not.toContain('the');
    expect(tokens).not.toContain('is');
    expect(tokens).not.toContain('in');
  });
});

describe('splitPages', () => {
  it('splits on page markers', () => {
    const pages = splitPages(markdown);
    expect(pages.map((p) => p.page)).toEqual([1, 2, 3]);
    expect(pages[1].text).toContain('Photosynthesis');
    expect(pages[0].text).not.toContain('Photosynthesis');
  });

  it('treats markdown without markers as page 1', () => {
    expect(splitPages('plain text')).toEqual([{ page: 1, text: 'plain text' }]);
  });
});

describe('BM25', () => {
  it('chunks long text with overlap and page tracking', () => {
    const long = Array.from({ length: 400 }, (_, i) => `token${i}`).join(' ');
    const chunks = chunkMarkdown(`<!-- page 1 -->\n${long}`, 100, 20);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks[0].pages).toEqual([1]);
    expect(chunks[0].length).toBe(100);
  });

  it('retrieves the page containing the query term', () => {
    const index = buildIndex(chunkMarkdown(markdown, 200, 40));
    const hits = search(index, 'photosynthesis chloroplasts', 1);
    expect(hits).toHaveLength(1);
    expect(hits[0].chunk.pages).toContain(2);
  });

  it('returns nothing for a term that is absent', () => {
    const index = buildIndex(chunkMarkdown(markdown, 200, 40));
    expect(search(index, 'zzzqqqxx')).toEqual([]);
  });

  it('returns nothing for an empty index or query', () => {
    expect(search(buildIndex([]), 'anything')).toEqual([]);
    const index = buildIndex(chunkMarkdown(markdown, 200, 40));
    expect(search(index, '')).toEqual([]);
  });
});
