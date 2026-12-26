import type { StudyCard } from '../../src/types';

export function makeCards(pairs: [string, string][], setId = 's1'): StudyCard[] {
  return pairs.map(([term, definition], i) => ({
    id: `${setId}-c${i}`,
    term,
    definition,
    createdAt: i,
    setId,
    setTitle: 'Test set',
  }));
}

/** Counts how often `run` reads the text of `n` cards. Unlike a time, this is the same on every computer. */
export function countReads(n: number, run: (cards: StudyCard[]) => void): number {
  let reads = 0;
  const cards = makeCards(Array.from({ length: n }, (_, i) => [`Term ${i}`, `Definition ${i}`])).map((card) => ({
    ...card,
    get term() {
      reads++;
      return card.term;
    },
    get definition() {
      reads++;
      return card.definition;
    },
  }));
  run(cards);
  return reads;
}
