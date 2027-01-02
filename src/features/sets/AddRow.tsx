import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Plus } from 'lucide-react';
import type { Card, StudySet } from '../../types';
import { MasteryBadge } from '../../components/study-ui';
import { Roll } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/feedback';
import { extractFromPlainText } from '../../lib/vocabulary-extractor';
import { reducedMotion, spring, springEase, type Spring } from '../../lib/motion';
import { readJSON, removeKey, writeJSON } from '../../lib/storage';
import { cn, errorMessage, pluralize, termKey, uid } from '../../lib/utils';
import { useAppData } from '../../state/AppData';
import { addDraftKey } from './draft';

/** "la pera - the pear", with a tab, a dash, an equals sign or a colon in between. */
const PAIR = /^\s*(.+?)(?:\t+|\s+[-–—=]\s+|\s*:\s+)(.+?)\s*$/;

interface Text {
  term: string;
  definition: string;
  example?: string;
}
const EMPTY: Text = { term: '', definition: '' };
const isEmpty = (t: Text) => !t.term.trim() && !t.definition.trim();

/** Sets whose half-written card was announced since the app was opened. Once is enough. */
const announced = new Set<string>();

const sameCard = (a: Text, b: Text) => termKey(a.term) === termKey(b.term) && termKey(a.definition) === termKey(b.definition);

/** Whether the phone should start with a capital letter: as the cards that are there already do. */
const capitals = (texts: string[]) => (texts.filter((t) => /^\p{Ll}/u.test(t)).length * 2 > texts.length ? 'none' : 'sentences');

export interface AddRowHandle {
  /** Brings the row into sight, ready to be written on. */
  start: () => void;
}

/**
 * The empty card at the top of the list. It is laid out like every other card, so a finished one is already in its
 * place: Return lets it slide down onto the list, and the row behind it is empty again.
 */
export function AddRow({ set, list, onAdded, ref }: {
  set: StudySet;
  /** The cards below the row. */
  list: RefObject<HTMLDivElement | null>;
  /** The ids of new cards, so the list can keep them in sight whatever it is sorted by. */
  onAdded: (ids: string[]) => void;
  ref?: Ref<AddRowHandle>;
}) {
  const { changeCards } = useAppData();
  const { toast } = useToast();
  const key = addDraftKey(set.id);
  const [kept] = useState(() => readJSON<Text | null>(key, null));
  const [draft, setDraft] = useState<Text>(() => ({ term: String(kept?.term ?? ''), definition: String(kept?.definition ?? '') }));
  const [active, setActive] = useState(false);
  /** The cards added in this visit, step by step, newest first. */
  const [steps, setSteps] = useState<Card[][]>([]);
  const [refused, setRefused] = useState(false);
  const [said, setSaid] = useState('');
  const row = useRef<HTMLDivElement>(null);
  const term = useRef<HTMLTextAreaElement>(null);
  const meaning = useRef<HTMLTextAreaElement>(null);
  const scrolling = useRef<Spring | null>(null);
  const latest = useRef(draft);
  latest.current = draft;

  // ---------- A half-written card stays ----------
  const keep = useCallback(() => {
    if (isEmpty(latest.current)) removeKey(key);
    else writeJSON(key, latest.current);
  }, [key]);
  useEffect(() => {
    const timer = setTimeout(keep, 400);
    return () => clearTimeout(timer);
  }, [draft, keep]);
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && keep();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', keep);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', keep);
      scrolling.current?.stop();
      keep();
    };
  }, [keep]);
  useEffect(() => {
    if (!kept || isEmpty(latest.current) || announced.has(key)) return;
    toast({ title: 'Your unfinished card is back', description: 'It is at the top of the cards.' });
    announced.add(key);
  }, [kept, key, toast]);

  // ---------- Adding and undoing ----------
  const ids = new Set(set.cards.map((c) => c.id));
  const count = steps.flat().filter((c) => ids.has(c.id)).length;
  /** The list goes from where it was to where it is now. */
  const change = (update: () => void) => {
    const el = list.current!;
    const before = el.offsetHeight;
    flushSync(update);
    const far = Math.min(window.innerHeight, Math.abs(before - el.offsetHeight)) * Math.sign(before - el.offsetHeight);
    if (!far || reducedMotion()) return;
    // Only what can be seen moves: a list of hundreds would be one huge picture.
    const easing = springEase();
    const end = window.innerHeight + Math.abs(far);
    for (const child of el.children) {
      if (child.getBoundingClientRect().top > end) break;
      child.animate([{ transform: `translateY(${far}px)` }, { transform: 'none' }], { duration: 460, easing });
    }
  };

  const add = (texts: Text[]) => {
    const now = Date.now();
    const cards = texts.map(
      (t, i): Card => ({
        id: uid('c'),
        term: t.term.trim(),
        definition: t.definition.trim(),
        ...(t.example?.trim() && { example: t.example.trim() }),
        createdAt: now + i,
      }),
    );
    change(() => {
      onAdded(cards.map((c) => c.id));
      setSteps((s) => [cards, ...s]);
      setDraft(EMPTY);
      setSaid(cards.length === 1 ? `${cards[0].term} added` : `${pluralize(cards.length, 'card')} added`);
      changeCards(set.id, cards).catch((err: unknown) => {
        // They are off the list again. What was written by hand goes back to where it was written.
        setSteps((s) => s.filter((step) => step !== cards));
        if (cards.length === 1 && isEmpty(latest.current)) setDraft({ term: cards[0].term, definition: cards[0].definition });
        toast({ kind: 'error', title: cards.length === 1 ? 'Could not save the card' : 'Could not save the cards', description: errorMessage(err) });
      });
    });
  };

  const undo = () => {
    const [step, ...rest] = steps;
    if (!step) return;
    const here = set.cards.filter((c) => step.some((s) => s.id === c.id));
    if (here.length === 0) return setSteps(rest);
    change(() => {
      setSteps(rest);
      // A single card goes back onto the row, unless the next one is already being written there.
      if (here.length === 1 && isEmpty(draft)) setDraft({ term: here[0].term, definition: here[0].definition });
      setSaid(here.length === 1 ? `${here[0].term} taken back` : `${pluralize(here.length, 'card')} taken back`);
      changeCards(set.id, [], here.map((c) => c.id)).catch((err: unknown) =>
        toast({ kind: 'error', title: 'Could not undo', description: errorMessage(err) }),
      );
    });
  };

  const finish = () => {
    if (!draft.term.trim()) return focus(term);
    if (!draft.definition.trim()) return focus(meaning);
    if (set.cards.some((c) => sameCard(c, draft))) {
      setRefused(true);
      setSaid('This card is already in the set.');
      return;
    }
    add([draft]);
    focus(term);
  };

  /** Several lines are several cards. Returns false if the text should simply land in the field. */
  const paste = (text: string): boolean => {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const pair = lines.length === 1 ? PAIR.exec(lines[0]) : null;
    const entries: Text[] = pair ? [{ term: pair[1], definition: pair[2] }] : extractFromPlainText(text);
    const whole = entries.filter((e) => e.term.trim() && e.definition.trim());
    if (lines.length < 2 && whole.length !== 1) return false;
    if (whole.length === 1 && entries.length === 1) {
      setDraft({ term: whole[0].term, definition: whole[0].definition });
      focus(meaning);
      return true;
    }
    if (whole.length === 0) {
      if (lines.length > 2)
        toast({ title: 'No meanings found in this text', description: 'To add several cards, put each term and its meaning on one line.' });
      return false;
    }
    const fresh: Text[] = [];
    for (const e of whole) if (![...set.cards, ...fresh].some((c) => sameCard(c, e))) fresh.push(e);
    const bare = entries.filter((e) => !e.definition.trim()).map((e) => `“${e.term.trim()}”`);
    const notes = [
      fresh.length < whole.length && `${pluralize(whole.length - fresh.length, 'card')} already in this set.`,
      bare.length > 0 && `Without a meaning: ${bare.slice(0, 3).join(', ')}${bare.length > 3 ? ` and ${bare.length - 3} more` : ''}.`,
    ].filter(Boolean);
    if (notes.length) toast({ title: fresh.length ? 'Some lines were left out' : 'Nothing new to add', description: notes.join(' ') });
    if (fresh.length) add(fresh);
    return true;
  };

  useImperativeHandle(ref, () => ({
    start: () => {
      focus(term);
      const top = row.current!.getBoundingClientRect().top + window.scrollY;
      const section = row.current!.closest('section')!.getBoundingClientRect().top + window.scrollY - 84;
      const end = document.documentElement.scrollHeight - window.innerHeight;
      const to = Math.max(0, Math.min(window.innerHeight >= 640 ? section : top - 130, end));
      scrolling.current?.stop();
      if (reducedMotion()) return window.scrollTo(0, to);
      scrolling.current = spring(window.scrollY, to, 0, (y) => window.scrollTo(0, y));
      const stop = () => scrolling.current?.stop();
      window.addEventListener('pointerdown', stop, { once: true });
      window.addEventListener('wheel', stop, { once: true, passive: true });
    },
  }));

  // ---------- What the row shows ----------
  const meanings = useMemo(() => new Map(set.cards.map((c) => [termKey(c.term), c.definition])), [set.cards]);
  const other = draft.term.trim() ? meanings.get(termKey(draft.term)) : undefined;
  const [termCase, meaningCase] = useMemo(() => {
    const some = set.cards.slice(0, 20);
    return [capitals(some.map((c) => c.term)), capitals(some.map((c) => c.definition))];
  }, [set.cards]);
  const ready = Boolean(draft.term.trim() && draft.definition.trim());
  const write = (patch: Partial<Text>) => {
    setDraft({ ...draft, ...patch });
    setRefused(false);
  };

  return (
    <div
      ref={row}
      data-testid="add-row"
      role="group"
      aria-label="New card"
      onFocus={() => setActive(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setActive(false)}
      onClick={(e) => e.target === e.currentTarget && focus(term)}
      className={cn(
        'flex cursor-text gap-3 p-4 transition-colors duration-200 sm:gap-5',
        active ? 'bg-brand-50/70 dark:bg-brand-500/10' : 'bg-white dark:bg-slate-900',
      )}
    >
      <div className="grid min-w-0 flex-1 content-start gap-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:gap-5">
        <Line
          field={term}
          oneLine
          value={draft.term}
          onText={(v) => write({ term: v })}
          onReturn={() => {
            const pair = draft.definition ? null : PAIR.exec(draft.term);
            if (pair) write({ term: pair[1], definition: pair[2] });
            if (draft.term.trim()) focus(meaning);
          }}
          onPaste={(e) => {
            const { selectionStart, selectionEnd, value } = e.currentTarget;
            // Text pasted into the middle of something is just text.
            if (selectionStart > 0 || selectionEnd < value.length || draft.definition.trim()) return;
            if (paste(e.clipboardData.getData('text'))) e.preventDefault();
          }}
          placeholder="New term"
          aria-label="Term of the new card"
          enterKeyHint="next"
          autoCapitalize={termCase}
          autoCorrect="off"
          spellCheck={false}
          className="font-medium text-slate-900 dark:text-white"
        />
        <div className="min-w-0">
          <Line
            field={meaning}
            value={draft.definition}
            onText={(v) => write({ definition: v })}
            onReturn={finish}
            onKeyDown={(e) => {
              if (e.key !== 'Backspace' || draft.definition) return;
              e.preventDefault();
              focus(term);
            }}
            placeholder="What it means"
            aria-label="Meaning of the new card"
            enterKeyHint="done"
            autoCapitalize={meaningCase}
            className="text-slate-700 dark:text-slate-300"
          />
          <div className="mt-2 flex h-5 items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            {other !== undefined ? (
              <span className={cn('min-w-0 truncate', refused && 'font-medium text-warning-700 dark:text-warning-300')}>
                {refused ? 'This card is already in the set.' : `Already in this set: ${other}`}
              </span>
            ) : count === 0 ? (
              <MasteryBadge progress={undefined} />
            ) : (
              <span className="tabular-nums">
                <Roll value={count} /> added
              </span>
            )}
            {count > 0 && (
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()} // the keyboard stays open
                onClick={undo}
                aria-label="Undo the last card"
                className="press -my-3 -ml-2 rounded-lg px-2 py-3 font-medium text-brand-700 dark:text-brand-300"
              >
                Undo
              </button>
            )}
          </div>
        </div>
      </div>
      <button
        type="button"
        data-testid="add-plus"
        aria-label="Add the card"
        onPointerDown={(e) => e.preventDefault()}
        onClick={finish}
        className={cn(
          'press-deep -mt-1 inline-flex size-11 shrink-0 items-center justify-center rounded-full sm:size-9',
          ready ? 'bg-brand-600 text-white shadow-tinted shadow-brand-600/30' : 'text-slate-500 dark:text-slate-400',
        )}
      >
        <Plus className="size-5" aria-hidden />
      </button>
      <span role="status" className="sr-only">
        {said}
      </span>
    </div>
  );
}

const focus = (field: RefObject<HTMLTextAreaElement | null>) => field.current?.focus({ preventScroll: true });

// Measuring from JS forces a page layout for every letter.
const sizedByCss = CSS.supports('field-sizing', 'content');

/** A field without a box that grows with its text. Return goes on; Shift and Return is a new line where that makes sense. */
function Line({
  field,
  oneLine = false,
  value,
  onText,
  onReturn,
  onKeyDown,
  className,
  ...rest
}: {
  field: RefObject<HTMLTextAreaElement | null>;
  oneLine?: boolean;
  value: string;
  onText: (v: string) => void;
  onReturn: () => void;
} & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'>) {
  const newLine = useRef(false);
  useLayoutEffect(() => {
    if (sizedByCss) return;
    const el = field.current!;
    el.style.height = '0';
    el.style.height = `${Math.max(24, el.scrollHeight)}px`;
  }, [value, field]);
  return (
    <textarea
      ref={field}
      rows={1}
      value={value}
      onChange={(e) => {
        // Some phone keyboards send Return only as a line break in the text.
        const typed = /^insert(LineBreak|Paragraph)$/.test((e.nativeEvent as InputEvent).inputType ?? '');
        const wanted = newLine.current;
        newLine.current = false;
        if (typed && !wanted) onReturn();
        else onText(oneLine ? e.target.value.replace(/\s*\n\s*/g, ' ') : e.target.value);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return onKeyDown?.(e);
        if (e.nativeEvent.isComposing || e.keyCode === 229) return; // picks a word, does not finish the card
        if (e.shiftKey && !oneLine) return void (newLine.current = true);
        e.preventDefault();
        onReturn();
      }}
      autoComplete="off"
      className={cn(
        'add-line field-sizing-content block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-base leading-6 break-words outline-none placeholder:font-normal placeholder:text-slate-500 dark:placeholder:text-slate-400',
        className,
      )}
      {...rest}
    />
  );
}
