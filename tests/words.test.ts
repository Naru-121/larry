import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { lemmaCandidates } from '../src/words/morphology';
import { clearDictionaryCache, lookupWord, setGlossary } from '../src/words/dictionary';

const publicDir = path.resolve('public/wordnet');

beforeAll(() => {
  // Serve the real WordNet shards to the dictionary module from disk.
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any) => {
    const url = String(input);
    const match = /wordnet\/([a-z_])\.json$/.exec(url);
    if (!match) return realFetch(input);
    const file = path.join(publicDir, `${match[1]}.json`);
    if (!fs.existsSync(file)) return new Response('{}', { status: 404 });
    return new Response(fs.readFileSync(file, 'utf8'), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  clearDictionaryCache();
  setGlossary([]);
});

afterAll(() => {
  setGlossary([]);
  clearDictionaryCache();
});

describe('morphology', () => {
  it('reduces regular plurals and verb forms', () => {
    expect(lemmaCandidates('studies')).toContain('study');
    expect(lemmaCandidates('running')).toContain('run');
    expect(lemmaCandidates('obfuscated')).toContain('obfuscate');
    expect(lemmaCandidates('wolves')).toContain('wolf');
    expect(lemmaCandidates('happily')).toContain('happy');
  });

  it('handles common irregular forms', () => {
    expect(lemmaCandidates('went')).toContain('go');
    expect(lemmaCandidates('children')).toContain('child');
    expect(lemmaCandidates('phenomena')).toContain('phenomenon');
  });
});

describe('dictionary', () => {
  it('finds a real WordNet definition', async () => {
    const definition = await lookupWord('epistemology');
    expect(definition).not.toBeNull();
    expect(definition!.base).toBe('epistemology');
    expect(definition!.definition.length).toBeGreaterThan(10);
  });

  it('resolves an inflected form to its base', async () => {
    const definition = await lookupWord('litigating');
    expect(definition).not.toBeNull();
    expect(['litigate', 'litigating']).toContain(definition!.base);
  });

  it('prefers the user glossary', async () => {
    setGlossary([['flurb', 'A word invented for this test.']]);
    const definition = await lookupWord('flurb');
    expect(definition?.definition).toContain('invented for this test');
    setGlossary([]);
  });

  it('returns null for words that are not in the dictionary', async () => {
    expect(await lookupWord('zzzqqqxx')).toBeNull();
  });
});

describe('sense selection (simplified Lesk)', () => {
  it('picks the company sense of "subsidiary" in a company-law passage', async () => {
    const { lookupWord: lookup, contextOf } = await import('../src/words/dictionary');
    const context = contextOf('The holding company controls each subsidiary company and its shares; the subsidiaries file accounts with the registrar.');
    const def = await lookup('subsidiaries', context);
    expect(def?.definition.toLowerCase()).toContain('company');
    expect(def?.others?.length).toBeGreaterThan(0);
  });

  it('without context it falls back to the most common sense', async () => {
    const { lookupWord: lookup } = await import('../src/words/dictionary');
    const def = await lookup('subsidiary');
    expect(def).not.toBeNull();
  });
});

describe('sense selection keeps sensible defaults', () => {
  it('a textbook "chapter" stays a subdivision of a written work', async () => {
    const { lookupWord: lookup, contextOf } = await import('../src/words/dictionary');
    const context = contextOf('Chapter 1: Corporate Governance. In practice, the distinction is often blurred, and the courts have emphasised substance over form.');
    const def = await lookup('chapter', context);
    expect(def?.definition).toMatch(/written work/);
  });
  it('"remuneration" in a pay context means paying, not "something that remunerates"', async () => {
    const { lookupWord: lookup, contextOf } = await import('../src/words/dictionary');
    const context = contextOf('The remuneration payable to managerial personnel shall be approved by the shareholders.');
    const def = await lookup('remuneration', context);
    expect(def?.definition).toMatch(/paying/);
  });
});

describe('sense selection on dense statute text', () => {
  it('"subsidiaries" in a companies act means the controlled company, despite generic overlaps', async () => {
    const { lookupWord: lookup, contextOf } = await import('../src/words/dictionary');
    const context = contextOf(
      'Subject to the provisions of sub-section (2), unless the contrary intention appears, the regulator shall ' +
      'have authority to control any pecuniary relationship with the company or its subsidiaries. The company ' +
      'shall file accounts with the registrar within thirty days of the annual general meeting.');
    const def = await lookup('subsidiaries', context);
    expect(def?.definition).toMatch(/company/);
  });
});
