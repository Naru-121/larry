import frequency from './data/frequency.json';

let rankMap: Map<string, number> | null = null;

/** Frequency rank (1 = most common) from the bundled 50k list; 50 001 if absent. */
export function rankOf(word: string): number {
  if (!rankMap) {
    rankMap = new Map();
    (frequency as string[]).forEach((w, i) => rankMap!.set(w, i + 1));
  }
  return rankMap.get(word.toLowerCase()) ?? 50001;
}

export function getRankMap(): Map<string, number> {
  rankOf('a');
  return rankMap!;
}
