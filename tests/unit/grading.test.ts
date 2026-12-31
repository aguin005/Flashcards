import { describe, expect, it } from 'vitest';
import { gradeAnswer, keywordSimilarity, normalizeAnswer } from '../../src/lib/grading';

describe('written answer grading', () => {
  it('normalizes case, whitespace, punctuation, and leading articles', () => {
    expect(normalizeAnswer('  The  Mitochondria!! ')).toBe('mitochondria');
    expect(normalizeAnswer('Café-au-lait')).toBe('cafe au lait');
  });

  it('accepts stored alternates and listed variants', () => {
    expect(gradeAnswer('DNA', 'Deoxyribonucleic acid', { kind: 'term', alternates: ['DNA'] }).verdict).toBe('correct');
    expect(gradeAnswer('mitochondrion', 'Mitochondrion (pl. mitochondria)', { kind: 'term' }).verdict).toBe('correct');
    expect(gradeAnswer('soma', 'Cell body / soma', { kind: 'term' }).verdict).toBe('correct');
  });

  it('flags small typos as close instead of auto-accepting', () => {
    expect(gradeAnswer('photosynthesys', 'Photosynthesis', { kind: 'term' }).verdict).toBe('close');
    expect(gradeAnswer('osmosis', 'Diffusion', { kind: 'term' }).verdict).toBe('incorrect');
    expect(gradeAnswer('', 'Diffusion', { kind: 'term' }).verdict).toBe('incorrect');
  });

  it('grades definitions by key word overlap', () => {
    const def = 'The movement of water across a semipermeable membrane';
    const reordered = 'across a semipermeable membrane, the movement of water';
    expect(gradeAnswer(reordered, def, { kind: 'definition' }).verdict).toBe('correct');
    expect(gradeAnswer('water moving across a membrane', def, { kind: 'definition' }).verdict).toBe('close');
    expect(gradeAnswer('a type of cell division', def, { kind: 'definition' }).verdict).toBe('incorrect');
    expect(keywordSimilarity('', def)).toBe(0);
  });

  it('grades answers made only of symbols', () => {
    expect(gradeAnswer('≤', '≤', { kind: 'term' }).verdict).toBe('correct');
    expect(gradeAnswer('≥', '≤', { kind: 'term' }).verdict).toBe('incorrect');
    expect(gradeAnswer('∞', '∞', { kind: 'definition' }).verdict).toBe('correct');
  });

  it('asks when only a sign or a "not" is different', () => {
    const term = (given: string, expected: string) => gradeAnswer(given, expected, { kind: 'term' }).verdict;
    expect(term('C', 'C++')).toBe('close');
    expect(term('c++', 'C++')).toBe('correct');
    expect(term('5', '-5')).toBe('close');
    expect(term('−5', '-5')).toBe('correct');
    expect(term('covid 19', 'COVID-19')).toBe('correct');
    expect(term('anti', 'anti-')).toBe('correct');
    const definition = (given: string, expected: string) => gradeAnswer(given, expected, { kind: 'definition' }).verdict;
    expect(definition('a cell that has a nucleus', 'A cell that has no nucleus')).toBe('close');
    expect(definition('cell that has no nucleus', 'A cell that has no nucleus')).toBe('correct');
    expect(definition('2H2 + O2 -> 2H2O', '2H2 + O2 → 2H2O')).toBe('correct');
  });

  it('tells letters apart that only differ in a mark, and still ignores accents', () => {
    const term = (given: string, expected: string) => gradeAnswer(given, expected, { kind: 'term' }).verdict;
    expect(term('かき', 'かぎ')).toBe('incorrect');
    expect(term('かぎ', 'かぎ')).toBe('correct');
    expect(term('की', 'का')).toBe('incorrect');
    expect(term('pajaro', 'pájaro')).toBe('correct');
    expect(term('שלום', 'שָׁלוֹם')).toBe('correct');
    expect(term('كتاب', 'كِتَاب')).toBe('correct');
  });

  it('does not split definitions on "or"', () => {
    const def = 'A cell or tissue that stores energy';
    expect(gradeAnswer('a cell', def, { kind: 'definition' }).verdict).not.toBe('correct');
  });
});
