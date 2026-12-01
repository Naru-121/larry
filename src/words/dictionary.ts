import { lemmaCandidates } from './morphology';
import { rankOf } from './frequency';

export type PartOfSpeech = 'n' | 'v' | 'a' | 'r' | 'other';

export interface Definition {
  /** The dictionary headword (lemma). */
  base: string;
  /** The word as encountered. */
  word: string;
  pos: PartOfSpeech;
  definition: string;
  example: string;
  /** Other WordNet senses (best-first after the chosen one), for the expanded view. */
  others?: Array<{ pos: PartOfSpeech; definition: string }>;
}

type Sense = [string, string, string];
type Shard = Record<string, Sense[]>;

const shards = new Map<string, Promise<Shard>>();
let glossary = new Map<string, string>();

const POS_LABEL: Record<string, PartOfSpeech> = {
  n: 'n', v: 'v', a: 'a', s: 'a', r: 'r',
};

function shardUrl(letter: string): string {
  const base = typeof document !== 'undefined' ? document.baseURI : 'http://localhost/';
  return new URL(`wordnet/${letter}.json`, base).href;
}

function loadShard(letter: string): Promise<Shard> {
  const lower = letter.toLowerCase();
  const key = /[a-z]/.test(lower) ? lower : '_';
  let promise = shards.get(key);
  if (!promise) {
    promise = fetch(shardUrl(key))
      .then((resp) => {
        if (!resp.ok) throw new Error(`wordnet shard ${key}: ${resp.status}`);
        return resp.json() as Promise<Shard>;
      })
      .catch(() => ({} as Shard));
    shards.set(key, promise);
  }
  return promise;
}

export function setGlossary(entries: Map<string, string> | Array<[string, string]>): void {
  glossary = entries instanceof Map ? entries : new Map(entries);
}

export function glossarySize(): number {
  return glossary.size;
}

const STOP = new Set(('a an the of or and to in on for by with as at from that this which who whom is are be '
  + 'been being was were it its into than other such any some not no one two more most especially used '
  + 'having has have something someone person thing act state quality way').split(' '));

/** Crude stem so 'companies' ~ 'company' and 'payable' ~ 'paying' match. */
function stem(token: string): string {
  const t = token.toLowerCase();
  return t.length > 5 ? t.slice(0, 5) : t.length > 3 ? t.slice(0, 4) : t;
}

/** Context set for sense selection: stems of the content words around a word. */
export function contextOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.toLowerCase().matchAll(/[a-z]{3,}/g)) {
    if (!STOP.has(m[0])) out.add(stem(m[0]));
  }
  return out;
}

/**
 * The reader studies law, audit and company secretarial practice: senses that
 * talk about these domains are preferred, strongly so when the same domain word
 * also appears on the page being read.
 */
const DOMAIN_WORDS = new Set(('law laws legal court courts judge judicial company companies corporation corporate '
  + 'commercial financial finance pay paying payment payments money contract contracts property business debt debts '
  + 'account accounts accounting share shares shareholder stock stocks tax taxes audit auditor credit creditor creditors '
  + 'debtor loan loans asset assets liability liabilities statute statutory legislation owner owners trade price cost '
  + 'costs investment investor bank banks crime criminal agreement claim claims securities fund funds goods services '
  + 'lender borrower mortgage interest dividend capital insolvency bankruptcy partnership firm employer employee').split(' '));

/** Overlap with a common word says little; with a rare word, a lot. */
function overlapWeight(token: string): number {
  const r = rankOf(token);
  return r < 1000 ? 0.15 : r < 5000 ? 0.4 : 0.75;
}

export function senseScore(gloss: string, context: Set<string> | null, index: number, headword = ''): number {
  const own = headword ? stem(headword) : '';
  // WordNet lists the most common sense first.
  let score = index === 0 ? 1.0 : 0;
  for (const m of gloss.toLowerCase().matchAll(/[a-z]{3,}/g)) {
    const token = m[0];
    if (STOP.has(token)) continue;
    const st = stem(token);
    // A circular gloss ("something that remunerates") matches the word itself.
    if (st === own) continue;
    const inContext = !!context?.has(st);
    if (inContext) score += overlapWeight(token);
    if (DOMAIN_WORDS.has(token)) score += inContext ? 1.2 : 0.6;
  }
  return score;
}

function fromShard(shard: Shard, base: string, word: string, context: Set<string> | null): Definition | null {
  const senses = shard[base];
  if (!senses || !senses.length) return null;
  const ranked = senses
    .map((sense, i) => ({ sense, score: senseScore(sense[1], context, i, base), i }))
    .sort((a, b) => b.score - a.score || a.i - b.i);
  const [pos, definition, example] = ranked[0].sense;
  return {
    base,
    word,
    pos: POS_LABEL[pos] ?? 'other',
    definition,
    example: example ?? '',
    others: ranked.slice(1, 4).map(({ sense }) => ({ pos: POS_LABEL[sense[0]] ?? 'other', definition: sense[1] })),
  };
}

/**
 * Look a word up, checking the user glossary first, then WordNet. With a
 * `context` (see contextOf), the sense that best fits the surrounding text is
 * chosen (simplified Lesk); otherwise the most common sense.
 */
export async function lookupWord(raw: string, context: Set<string> | null = null): Promise<Definition | null> {
  const word = raw.toLowerCase().trim();
  if (!word) return null;

  const custom = glossary.get(word);
  if (custom) {
    return { base: word, word, pos: 'other', definition: custom, example: '' };
  }

  const candidates = lemmaCandidates(word);
  // Group candidates by shard letter to avoid repeated loads.
  const byLetter = new Map<string, string[]>();
  for (const candidate of candidates) {
    const letter = candidate[0];
    if (!/[a-z]/.test(letter)) continue;
    if (!byLetter.has(letter)) byLetter.set(letter, []);
    byLetter.get(letter)!.push(candidate);
  }
  for (const [letter, group] of byLetter) {
    const shard = await loadShard(letter);
    for (const candidate of group) {
      const hit = fromShard(shard, candidate, word, context);
      if (hit) return hit;
    }
  }
  return null;
}

export async function hasDefinition(word: string): Promise<boolean> {
  return (await lookupWord(word)) !== null;
}

export function posLabel(pos: PartOfSpeech): string {
  switch (pos) {
    case 'n': return 'noun';
    case 'v': return 'verb';
    case 'a': return 'adjective';
    case 'r': return 'adverb';
    default: return '';
  }
}

/** Test helper: reset the shard cache. */
export function clearDictionaryCache(): void {
  shards.clear();
}
