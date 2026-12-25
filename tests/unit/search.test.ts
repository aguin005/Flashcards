import { describe, expect, it, vi } from 'vitest';
import type { Card, StudySet } from '../../src/types';
import { searchSets } from '../../src/lib/search';

function card(term: string, definition: string, id = 'c1'): Card {
  return { id, term, definition, createdAt: 0 };
}

function set(id: string, cards: Card[], title = 'Untitled'): StudySet {
  return { id, title, description: '', createdAt: 0, updatedAt: 0, cards };
}

const found = (sets: StudySet[], query: string) => searchSets(sets, query).map((r) => [r.set.id, r.cardMatches]);

describe('searchSets', () => {
  it('normalizes each card once, not on every keystroke', () => {
    const sets = [set('s1', [card('Ribosome', 'builds proteins')])];
    searchSets(sets, 'r');
    const normalize = vi.spyOn(String.prototype, 'normalize');
    searchSets(sets, 'ri');
    expect(normalize.mock.contexts.map(String)).not.toContain('Ribosome builds proteins');
    normalize.mockRestore();
  });

  it('searches a replaced card by its new text, even under the same id', () => {
    const before = card('mitosis', 'cell division');
    expect(found([set('s1', [before])], 'mitosis')).toEqual([['s1', 1]]);
    const after = [set('s1', [{ ...before, term: 'osmosis' }])];
    expect(found(after, 'osmosis')).toEqual([['s1', 1]]);
    expect(found(after, 'mitosis')).toEqual([]);
  });

  it.each([
    ['accents', card('Café', 'a coffee house'), 'cafe'],
    ['a phrase across term and definition', card('red cell', 'carries oxygen'), 'cell carries'],
  ])('matches %s the same on the first and on a repeated search', (_, c, query) => {
    const sets = [set('s1', [c])];
    expect(found(sets, query)).toEqual([['s1', 1]]);
    expect(found(sets, query)).toEqual([['s1', 1]]);
  });

  it('returns every set in its own order for an empty query, and ranks title matches first', () => {
    const sets = [set('cards', [card('cell', 'unit', 'a')]), set('title', [], 'Cell biology')];
    expect(found(sets, 'cell')).toEqual([['title', 0], ['cards', 1]]);
    expect(searchSets(sets, '  ')).toEqual(sets.map((s) => ({ set: s, cardMatches: 0, titleMatch: true })));
  });
});
