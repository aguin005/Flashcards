import { LS_PREFIX, readJSON, writeJSON } from './storage';

/** A gesture nobody can see shows itself once. Its words stay until it has been used, then they go for good. */
export type Hint = 'turn' | 'pile' | 'putBack';
export type HintState = 'new' | 'shown' | 'used';

const KEY = `${LS_PREFIX}hints`;

const read = () => readJSON<Partial<Record<Hint, HintState>> | null>(KEY, null) ?? {};

export const hintState = (hint: Hint): HintState => read()[hint] ?? 'new';

export function setHint(hint: Hint, state: 'shown' | 'used'): void {
  const now = read();
  if (now[hint] !== state && now[hint] !== 'used') writeJSON(KEY, { ...now, [hint]: state });
}
