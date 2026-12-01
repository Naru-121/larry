import { describe, expect, it } from 'vitest';
import { findHits } from '../src/viewer/search';

const pages = [
  { page: 1, text: 'The first page mentions jurisprudence once.' },
  { page: 2, text: 'Jurisprudence appears here. Later, jurisprudence appears again in the same page.' },
  { page: 3, text: 'Nothing relevant.' },
];

describe('in-document search', () => {
  it('finds matches on every page and numbers them per page', () => {
    const hits = findHits(pages, 'jurisprudence');
    expect(hits).toHaveLength(3);
    expect(hits[0]).toMatchObject({ page: 1, localIndex: 0 });
    expect(hits[1]).toMatchObject({ page: 2, localIndex: 0 });
    expect(hits[2]).toMatchObject({ page: 2, localIndex: 1 });
  });

  it('is case-insensitive and includes a snippet with the query', () => {
    const hits = findHits(pages, 'JURISPRUDENCE');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].snippet.toLowerCase()).toContain('jurisprudence');
  });

  it('returns nothing for an empty query', () => {
    expect(findHits(pages, '   ')).toEqual([]);
  });

  it('returns nothing when there is no match', () => {
    expect(findHits(pages, 'zzzqqqxx')).toEqual([]);
  });

  it('limits matches per page', () => {
    const many = [{ page: 1, text: 'word '.repeat(100) }];
    const hits = findHits(many, 'word', 5);
    expect(hits).toHaveLength(5);
  });
});

describe('click-to-define word finder', () => {
  it('grows from the clicked character to the whole word', async () => {
    const { wordAt } = await import('../src/viewer/textMarks');
    const text = 'the hypothecation of book-debts, in favour';
    expect(wordAt(text, 8)).toBe('hypothecation');
    expect(wordAt(text, 4)).toBe('hypothecation');
    expect(wordAt(text, 24)).toBe('book-debts');
    expect(wordAt(text, 3)).toBe('the'); // clicking just after a word still finds it
    expect(wordAt('   ', 1)).toBe('');
  });
});

describe('contents search', () => {
  it('keeps matching entries and the parents that lead to them', async () => {
    const { filterOutline } = await import('../src/components/OutlinePanel');
    const tree = [
      { title: 'Chapter 1: Audit', page: 1, children: [{ title: '1.1 Evidence', page: 2, children: [] }, { title: '1.2 Reports', page: 5, children: [] }] },
      { title: 'Chapter 2: Ethics', page: 9, children: [] },
    ];
    const r = filterOutline(tree, 'evidence');
    expect(r).toHaveLength(1);
    expect(r[0].title).toBe('Chapter 1: Audit');
    expect(r[0].children.map((c) => c.title)).toEqual(['1.1 Evidence']);
    expect(filterOutline(tree, '')).toBe(tree);
  });
});
