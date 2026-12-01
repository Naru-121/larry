/**
 * Lightweight English lemmatiser. Produces candidate base forms; the dictionary
 * decides which candidate is real.
 */

const IRREGULAR: Record<string, string> = {
  went: 'go', gone: 'go', ran: 'run', children: 'child', men: 'man', women: 'woman',
  feet: 'foot', teeth: 'tooth', mice: 'mouse', geese: 'goose', people: 'person',
  better: 'good', best: 'good', worse: 'bad', worst: 'bad', was: 'be', were: 'be',
  been: 'be', is: 'be', are: 'be', am: 'be', had: 'have', has: 'have', did: 'do',
  done: 'do', said: 'say', made: 'make', took: 'take', taken: 'take', gave: 'give',
  given: 'give', found: 'find', thought: 'think', brought: 'bring', bought: 'buy',
  wrote: 'write', written: 'write', spoke: 'speak', spoken: 'speak', chose: 'choose',
  chosen: 'choose', began: 'begin', begun: 'begin', knew: 'know', known: 'know',
  saw: 'see', seen: 'see', came: 'come', got: 'get', gotten: 'get', left: 'leave',
  felt: 'feel', kept: 'keep', held: 'hold', stood: 'stand', understood: 'understand',
  lost: 'lose', met: 'meet', paid: 'pay', sent: 'send', spent: 'spend', built: 'build',
  heard: 'hear', told: 'tell', broke: 'break', broken: 'break', drove: 'drive',
  driven: 'drive', ate: 'eat', eaten: 'eat', fell: 'fall', fallen: 'fall',
  forgot: 'forget', forgotten: 'forget', grew: 'grow', grown: 'grow', hid: 'hide',
  hidden: 'hide', led: 'lead', lain: 'lie', rose: 'rise', risen: 'rise',
  slept: 'sleep', wore: 'wear', worn: 'wear', won: 'win', threw: 'throw',
  thrown: 'throw', drawn: 'draw', drew: 'draw', flew: 'fly', flown: 'fly',
  sought: 'seek', taught: 'teach', caught: 'catch', fought: 'fight',
  brought2: 'bring', analyses: 'analysis', crises: 'crisis', phenomena: 'phenomenon',
  criteria: 'criterion', data: 'datum', matrices: 'matrix', vertices: 'vertex',
  oxen: 'ox', lice: 'louse', dice: 'die',
};

export function lemmaCandidates(raw: string): string[] {
  const word = raw.toLowerCase().trim();
  if (!word) return [];
  const out = new Set<string>([word]);
  const irregular = IRREGULAR[word];
  if (irregular) out.add(irregular);

  const add = (w: string) => {
    if (w.length >= 3) out.add(w);
  };

  if (word.endsWith('ies') && word.length > 4) add(word.slice(0, -3) + 'y');
  if (word.endsWith('ied') && word.length > 4) add(word.slice(0, -3) + 'y');
  if (word.endsWith('ves') && word.length > 4) {
    add(word.slice(0, -3) + 'f');
    add(word.slice(0, -3) + 'fe');
  }
  if (word.endsWith('ing') && word.length > 5) {
    const stem = word.slice(0, -3);
    add(stem);
    add(stem + 'e');
    if (/([b-df-hj-np-tv-z])\1$/.test(stem)) add(stem.slice(0, -1));
    if (stem.endsWith('at') || stem.endsWith('iz') || stem.endsWith('iv')) add(stem + 'e');
  }
  if (word.endsWith('ed') && word.length > 4) {
    const stem = word.slice(0, -2);
    add(stem);
    add(stem + 'e');
    if (/([b-df-hj-np-tv-z])\1$/.test(stem)) add(stem.slice(0, -1));
    if (stem.endsWith('i')) add(stem.slice(0, -1) + 'y');
  }
  if (word.endsWith('es') && word.length > 4) {
    add(word.slice(0, -2));
    add(word.slice(0, -1));
  }
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) add(word.slice(0, -1));
  if (word.endsWith('ly') && word.length > 5) {
    add(word.slice(0, -2));
    add(word.slice(0, -2) + 'le');
    if (word.endsWith('ily')) add(word.slice(0, -3) + 'y');
  }
  if (word.endsWith('ment') && word.length > 6) add(word.slice(0, -4));
  if (word.endsWith('ness') && word.length > 6) add(word.slice(0, -4));
  if (word.endsWith('ance') || word.endsWith('ence')) add(word.slice(0, -4));
  if (word.endsWith('able') || word.endsWith('ible')) add(word.slice(0, -4));
  if (word.endsWith('al') && word.length > 5) add(word.slice(0, -2));

  return [...out];
}
