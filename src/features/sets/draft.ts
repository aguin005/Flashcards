import type { Card } from '../../types';
import { LS_PREFIX, readJSON, writeJSON } from '../../lib/storage';
import { uid } from '../../lib/utils';

/** One card as the editor shows it: every field is text. */
export interface Row {
  key: string;
  cardId?: string;
  term: string;
  definition: string;
  example: string;
  alternates: string;
  sourcePage: string;
  starred: boolean;
  createdAt?: number;
}

export const emptyRow = (): Row => ({
  key: uid('r'),
  term: '',
  definition: '',
  example: '',
  alternates: '',
  sourcePage: '',
  starred: false,
});

export function cardToRow(c: Card): Row {
  return {
    key: c.id,
    cardId: c.id,
    term: c.term,
    definition: c.definition,
    example: c.example ?? '',
    alternates: (c.alternates ?? []).join('; '),
    sourcePage: c.sourcePage ? String(c.sourcePage) : '',
    starred: Boolean(c.starred),
    createdAt: c.createdAt,
  };
}

/** Unsaved edits, kept in localStorage: leaving the page or a phone reloading the tab must not lose them. */
export interface Draft {
  /** updatedAt of the set the edits belong to. Edits to an older version are not brought back. */
  base?: number;
  title: string;
  subject: string;
  description: string;
  rows: Row[];
}

/** Unsaved edits of a set, or of a new one. */
export const editorDraftKey = (setId = 'new') => `${LS_PREFIX}edit:${setId}`;
/** The half-written card on the page of a set. */
export const addDraftKey = (setId: string) => `${LS_PREFIX}add:${setId}`;

export function readDraft(key: string, base: number | undefined): Draft | null {
  const draft = readJSON<Draft | null>(key, null);
  return draft && draft.base === base && Array.isArray(draft.rows) ? draft : null;
}

/** Cards were added or taken away on the page of the set: unsaved edits in the editor get the same change and stay. */
export function carryDraft(setId: string, from: number, to: number, added: Card[], gone: Set<string>): void {
  const key = editorDraftKey(setId);
  const draft = readDraft(key, from);
  if (!draft) return;
  const rows = [...added.map(cardToRow), ...draft.rows.filter((r) => !r.cardId || !gone.has(r.cardId))];
  writeJSON(key, { ...draft, base: to, rows });
}
