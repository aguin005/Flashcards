import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AnswerRecord, Card, CardProgress, StudySession, StudySet } from '../types';
import { db, initDb, onOtherTabChange } from '../lib/db';
import { applyReview } from '../lib/spaced-repetition';
import type { ProgressMap } from '../lib/stats';
import { remapSetIds, type ParsedImport } from '../lib/export';
import { clearAppLocalStorage, LS_PREFIX, removeKey } from '../lib/storage';
import { addDraftKey, carryDraft, editorDraftKey } from '../features/sets/draft';
import { errorMessage, uid } from '../lib/utils';
import { useToast } from '../components/ui/feedback';

export type ImportMode = 'copy' | 'merge' | 'replace';

export interface NewSetInput {
  title: string;
  description?: string;
  subject?: string;
  cards: Omit<Card, 'id' | 'createdAt'>[];
  source?: StudySet['source'];
}

interface AppDataValue {
  ready: boolean;
  loadError: string | null;
  persistent: boolean;
  sets: StudySet[];
  progress: ProgressMap;
  sessions: StudySession[];
  getSet: (id: string) => StudySet | undefined;
  createSet: (input: NewSetInput) => Promise<StudySet>;
  saveSet: (set: StudySet) => Promise<void>;
  deleteSet: (id: string) => Promise<void>;
  duplicateSet: (id: string) => Promise<StudySet | undefined>;
  toggleStar: (setId: string, cardId: string) => Promise<void>;
  /** Puts cards at the top of a set and takes others away, on screen at once. If it cannot be saved, it is undone. */
  changeCards: (setId: string, add: Card[], remove?: string[]) => Promise<void>;
  recordAnswer: (answer: AnswerRecord) => void;
  saveSession: (session: StudySession) => void;
  resetSetProgress: (setId: string) => Promise<void>;
  importData: (parsed: ParsedImport, mode: ImportMode) => Promise<{ sets: number }>;
  clearAll: () => Promise<void>;
}

const AppDataContext = createContext<AppDataValue | null>(null);

export function useAppData(): AppDataValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData must be used inside AppDataProvider');
  return ctx;
}

export const flashcardStateKey = (setId: string) => `${LS_PREFIX}fc:${setId}`;
export const matchBestKey = (setId: string) => `${LS_PREFIX}match:${setId}`;

function sortSets(sets: StudySet[]): StudySet[] {
  return [...sets].sort((a, b) => b.updatedAt - a.updatedAt);
}

export function AppDataProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [persistent, setPersistent] = useState(true);
  const [sets, setSets] = useState<StudySet[]>([]);
  const [progress, setProgress] = useState<ProgressMap>({});
  const [sessions, setSessions] = useState<StudySession[]>([]);

  // Refs mirror state so async actions always see the latest values.
  const setsRef = useRef(sets);
  const progressRef = useRef(progress);
  const sessionsRef = useRef(sessions);
  setsRef.current = sets;
  progressRef.current = progress;
  sessionsRef.current = sessions;

  const lastBackgroundError = useRef(0);
  const reportBackgroundError = useCallback(
    (err: unknown) => {
      // Avoid flooding the screen when every answer fails to save.
      if (Date.now() - lastBackgroundError.current < 10_000) return;
      lastBackgroundError.current = Date.now();
      toast({ kind: 'error', title: 'Progress could not be saved', description: errorMessage(err) });
    },
    [toast],
  );

  const load = useCallback(async () => {
    try {
      const { persistent: p } = await initDb();
      setPersistent(p);
      let before: number;
      let rows: [StudySet[], CardProgress[], StudySession[]];
      do {
        // Read again if this tab saved something meanwhile, so an answer just given is not undone on screen.
        before = db.changes();
        rows = await Promise.all([db.getAll('sets'), db.getAll('progress'), db.getAll('sessions')]);
      } while (before !== db.changes());
      const [s, pr, se] = rows;
      setSets(sortSets(s));
      setProgress(Object.fromEntries(pr.map((x) => [x.cardId, x])));
      setSessions(se.sort((a, b) => a.startedAt - b.startedAt));
      setLoadError(null);
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void load();
    // Several saves can belong to one action, so wait for the last of them.
    let timer: ReturnType<typeof setTimeout>;
    const stop = onOtherTabChange(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 50);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [load]);

  const getSet = useCallback((id: string) => setsRef.current.find((s) => s.id === id), []);

  /** Drops progress for cards that were removed from the set. */
  const dropOrphans = useCallback(async (updated: StudySet) => {
    const cardIds = new Set(updated.cards.map((c) => c.id));
    const orphaned = Object.values(progressRef.current)
      .filter((p) => p.setId === updated.id && !cardIds.has(p.cardId))
      .map((p) => p.cardId);
    if (orphaned.length) {
      await db.deleteMany('progress', orphaned);
      setProgress((prev) => {
        const next = { ...prev };
        orphaned.forEach((id) => delete next[id]);
        return next;
      });
    }
  }, []);

  const saveSet = useCallback(
    async (set: StudySet) => {
      const updated = { ...set, updatedAt: Date.now() };
      await db.put('sets', updated);
      setSets((list) => sortSets([updated, ...list.filter((s) => s.id !== set.id)]));
      await dropOrphans(updated);
    },
    [dropOrphans],
  );

  // A star and new cards change the same set. They are written one after the other, each from what is there by then,
  // so neither takes the other back.
  const writing = useRef<Promise<unknown>>(Promise.resolve());
  const inTurn = useCallback((work: () => Promise<void>) => {
    const done = writing.current.then(work);
    writing.current = done.catch(() => undefined);
    return done;
  }, []);
  const show = useCallback((setId: string, change: (set: StudySet) => StudySet) => {
    const put = (list: StudySet[]) => sortSets(list.map((s) => (s.id === setId ? change(s) : s)));
    setsRef.current = put(setsRef.current);
    setSets(put);
  }, []);

  const createSet = useCallback(
    async (input: NewSetInput) => {
      const now = Date.now();
      const set: StudySet = {
        id: uid('s'),
        title: input.title.trim() || 'Untitled set',
        description: input.description?.trim() ?? '',
        subject: input.subject?.trim() || undefined,
        cards: input.cards.map((c, i) => ({ ...c, id: uid('c'), createdAt: now + i })),
        createdAt: now,
        updatedAt: now,
        source: input.source,
      };
      await saveSet(set);
      return set;
    },
    [saveSet],
  );

  const deleteSet = useCallback(async (id: string) => {
    const set = setsRef.current.find((s) => s.id === id);
    await db.delete('sets', id);

    const progressIds = Object.values(progressRef.current)
      .filter((p) => p.setId === id)
      .map((p) => p.cardId);
    await db.deleteMany('progress', progressIds);

    const toDelete: string[] = [];
    const toUpdate: StudySession[] = [];
    for (const s of sessionsRef.current) {
      if (!s.setIds.includes(id)) continue;
      if (s.setIds.length <= 1) toDelete.push(s.id);
      else toUpdate.push({ ...s, setIds: s.setIds.filter((x) => x !== id) });
    }
    await db.deleteMany('sessions', toDelete);
    await db.putMany('sessions', toUpdate);

    // Remove the PDF import draft and stored PDF this set came from, unless another set was made from them too.
    const importId = set?.source?.importId;
    if (importId && !setsRef.current.some((s) => s.id !== id && s.source?.importId === importId)) {
      await db.delete('imports', importId);
      await db.delete('files', importId);
    }
    removeKey(flashcardStateKey(id));
    removeKey(matchBestKey(id));
    removeKey(editorDraftKey(id));
    removeKey(addDraftKey(id));

    setSets((list) => list.filter((s) => s.id !== id));
    setProgress((prev) => {
      const next = { ...prev };
      progressIds.forEach((cid) => delete next[cid]);
      return next;
    });
    const updatedById = new Map(toUpdate.map((s) => [s.id, s]));
    setSessions((list) => list.filter((s) => !toDelete.includes(s.id)).map((s) => updatedById.get(s.id) ?? s));
  }, []);

  const duplicateSet = useCallback(
    async (id: string) => {
      const set = setsRef.current.find((s) => s.id === id);
      if (!set) return undefined;
      const now = Date.now();
      const copy: StudySet = {
        ...set,
        id: uid('s'),
        title: `${set.title} (copy)`,
        cards: set.cards.map((c) => ({ ...c, id: uid('c') })),
        createdAt: now,
        updatedAt: now,
        // The copy does not own the source PDF; deleting it must not delete the original's file.
        source: set.source ? { fileName: set.source.fileName, pageCount: set.source.pageCount } : undefined,
      };
      await saveSet(copy);
      return copy;
    },
    [saveSet],
  );

  const toggleStar = useCallback(
    (setId: string, cardId: string) =>
      inTurn(async () => {
        const set = setsRef.current.find((s) => s.id === setId);
        const card = set?.cards.find((c) => c.id === cardId);
        if (!set || !card) return;
        // Starring is not a content edit, so keep updatedAt unchanged.
        const star = (s: StudySet) => ({ ...s, cards: s.cards.map((c) => (c.id === cardId ? { ...c, starred: !card.starred } : c)) });
        await db.put('sets', star(set));
        show(setId, star);
      }),
    [inTurn, show],
  );

  const changeCards = useCallback(
    async (setId: string, add: Card[], remove: string[] = []) => {
      const set = setsRef.current.find((s) => s.id === setId);
      if (!set) return;
      const removed = set.cards.filter((c) => remove.includes(c.id));
      const change = (added: Card[], gone: Card[], from: number, updatedAt: number) => {
        const ids = new Set(gone.map((c) => c.id));
        show(setId, (s) => ({ ...s, updatedAt, cards: [...added, ...s.cards.filter((c) => !ids.has(c.id))] }));
        carryDraft(setId, from, updatedAt, added, ids);
      };
      const now = Math.max(Date.now(), set.updatedAt + 1);
      change(add, removed, set.updatedAt, now);
      await inTurn(async () => {
        const latest = setsRef.current.find((s) => s.id === setId);
        if (!latest) return;
        try {
          await db.put('sets', latest);
        } catch (err) {
          change(removed, add, now, set.updatedAt);
          throw err;
        }
        if (removed.length) await dropOrphans(latest);
      });
    },
    [inTurn, show, dropOrphans],
  );

  const recordAnswer = useCallback(
    (answer: AnswerRecord) => {
      const next = applyReview(progressRef.current[answer.cardId], answer, answer.correct);
      progressRef.current = { ...progressRef.current, [answer.cardId]: next };
      setProgress(progressRef.current);
      db.put('progress', next).catch(reportBackgroundError);
    },
    [reportBackgroundError],
  );

  const saveSession = useCallback(
    (session: StudySession) => {
      setSessions((list) => {
        const idx = list.findIndex((s) => s.id === session.id);
        if (idx === -1) return [...list, session];
        const copy = list.slice();
        copy[idx] = session;
        return copy;
      });
      db.put('sessions', session).catch(reportBackgroundError);
    },
    [reportBackgroundError],
  );

  const resetSetProgress = useCallback(async (setId: string) => {
    const ids = Object.values(progressRef.current)
      .filter((p) => p.setId === setId)
      .map((p) => p.cardId);
    await db.deleteMany('progress', ids);
    removeKey(flashcardStateKey(setId));
    setProgress((prev) => {
      const next = { ...prev };
      ids.forEach((id) => delete next[id]);
      return next;
    });
  }, []);

  const importData = useCallback(
    async (parsed: ParsedImport, mode: ImportMode) => {
      const current = new Map(setsRef.current.map((s) => [s.id, s]));
      const fileSetIds = new Set(parsed.sets.map((s) => s.id));
      const usedSetIds = new Set(mode === 'copy' ? current.keys() : []);
      /** Which set each card id belongs to, here and in the part of the file already read. */
      const cardOwner = new Map(mode === 'replace' ? [] : setsRef.current.flatMap((s) => s.cards.map((c) => [c.id, s.id] as const)));
      const setsToSave: StudySet[] = [];
      const progressToSave: CardProgress[] = [];
      for (const set of parsed.sets) {
        const cardIds = new Set(set.cards.map((c) => c.id));
        const setProgress = parsed.progress.filter(
          (p) => cardIds.has(p.cardId) && (p.setId === set.id || !fileSetIds.has(p.setId)),
        );
        // A file can also repeat ids itself. Without new ones, the later set would replace the earlier one.
        const collides = usedSetIds.has(set.id) || set.cards.some((c) => (cardOwner.get(c.id) ?? set.id) !== set.id);
        usedSetIds.add(set.id);
        set.cards.forEach((c) => cardOwner.set(c.id, set.id));
        if (collides) {
          const remapped = remapSetIds(set, setProgress);
          setsToSave.push(remapped.set);
          progressToSave.push(...remapped.progress);
        } else {
          // Files leave out the link to the stored PDF, which is still in this browser.
          const source = current.get(set.id)?.source;
          setsToSave.push(source?.importId ? { ...set, source } : set);
          progressToSave.push(...setProgress.map((p) => ({ ...p, setId: set.id })));
        }
      }
      // All in one step, so a failed import leaves the old data as it was.
      await db.putAll(
        { sets: setsToSave, progress: progressToSave, sessions: mode === 'copy' ? [] : parsed.sessions },
        { clearFirst: mode === 'replace' },
      );
      await load();
      return { sets: setsToSave.length };
    },
    [load],
  );

  const clearAll = useCallback(async () => {
    await db.clearAll();
    clearAppLocalStorage();
    setSets([]);
    setProgress({});
    setSessions([]);
  }, []);

  const value = useMemo<AppDataValue>(
    () => ({
      ready,
      loadError,
      persistent,
      sets,
      progress,
      sessions,
      getSet,
      createSet,
      saveSet,
      deleteSet,
      duplicateSet,
      toggleStar,
      changeCards,
      recordAnswer,
      saveSession,
      resetSetProgress,
      importData,
      clearAll,
    }),
    [
      ready,
      loadError,
      persistent,
      sets,
      progress,
      sessions,
      getSet,
      createSet,
      saveSet,
      deleteSet,
      duplicateSet,
      toggleStar,
      changeCards,
      recordAnswer,
      saveSession,
      resetSetProgress,
      importData,
      clearAll,
    ],
  );

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}
