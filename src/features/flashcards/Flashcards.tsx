import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Keyboard,
  RotateCcw,
  Settings2,
  Shuffle,
  Star,
  X,
} from 'lucide-react';
import type { StudyModeProps } from '../../pages/StudyPage';
import type { StudyCard } from '../../types';
import { useAppData } from '../../state/AppData';
import { useStudySession } from '../../hooks/useStudySession';
import { readJSON, removeKey, setPrefs, usePrefs, writeJSON } from '../../lib/storage';
import { clamp, cn, pluralize, shuffle as shuffleArray } from '../../lib/utils';
import { reducedMotion, spring, springEase, type Spring } from '../../lib/motion';
import { Button, buttonClass } from '../../components/ui/Button';
import { Kbd, Panel, ProgressBar, Roll, Segmented, Switch } from '../../components/ui/primitives';
import { StarButton } from '../../components/study-ui';
import { toggleFullscreen } from '../../components/layout/FocusLayout';
import { StreakCelebration } from '../streak/StreakCelebration';

/** The next card grows to full size as the one on top is dragged away. */
const pileScale = (x: number) => 0.94 + 0.06 * Math.min(1, Math.abs(x) / 220);

interface FlashState {
  /** Card ids in this round, in study order. */
  order: string[];
  index: number;
  known: string[];
  learning: string[];
  round: number;
  finished: boolean;
  starredOnly: boolean;
  updatedAt: number;
}

function textSize(text: string): string {
  if (text.length > 400) return 'text-base sm:text-lg';
  if (text.length > 220) return 'text-lg sm:text-xl';
  if (text.length > 90) return 'text-xl sm:text-2xl';
  return 'text-2xl sm:text-4xl';
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el?.closest('input, textarea, select, [contenteditable="true"]'));
}

const CARD_CLASS =
  'flex flex-col rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-10 dark:border-slate-800 dark:bg-slate-900';

/** One side of a card. Without onStar it is a picture of the card: the one below, or one on its way out. */
function Face({
  card,
  side,
  front,
  starred,
  isReview,
  onStar,
}: {
  card: StudyCard;
  side: 'front' | 'back';
  front: 'term' | 'definition';
  starred: boolean;
  isReview: boolean;
  onStar?: () => void;
}) {
  const isTerm = (side === 'front') === (front === 'term');
  const text = isTerm ? card.term : card.definition;
  return (
    <>
      <div className="flex items-start justify-between">
        <span className="card-side text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400 uppercase">{isTerm ? 'Term' : 'Definition'}</span>
        {onStar ? (
          <StarButton starred={starred} label={card.term} onToggle={onStar} className="card-star -mt-2 -mr-2" />
        ) : (
          <span className={cn('card-star -mt-2 -mr-2 inline-flex size-11 items-center justify-center sm:size-9', starred ? 'text-warning-500' : 'text-slate-500 dark:text-slate-400')}>
            <Star className={cn('size-5', starred && 'fill-current')} />
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col items-center justify-center py-4 text-center">
        <p
          dir="auto"
          className={cn('max-w-full font-medium break-words whitespace-pre-line text-slate-900 dark:text-white', textSize(text))}
          data-testid={onStar && `flashcard-${side}`}
        >
          {text}
        </p>
        {side === 'back' && front === 'term' && card.example && (
          <p className="mt-4 max-w-xl text-sm text-slate-500 italic dark:text-slate-400">{card.example}</p>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span className="truncate">{isReview ? card.setTitle : ''}</span>
        {side === 'back' && card.sourcePage ? (
          <span>Page {card.sourcePage}</span>
        ) : side === 'front' ? (
          <span>
            <span className="pointer-coarse:hidden">Click or press Space to flip</span>
            <span className="hidden pointer-coarse:inline">Tap to flip</span>
          </span>
        ) : null}
      </div>
    </>
  );
}

/** What a dragged card says, and the edge in the same color. Both follow the drag through --yes and --no. */
function Verdict() {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 z-10">
      <span className="card-yes absolute inset-0 rounded-3xl border-2 border-success-400 dark:border-success-600" />
      <span className="card-no absolute inset-0 rounded-3xl border-2 border-warning-400 dark:border-warning-600" />
      <span className="card-yes absolute top-4 left-4 rounded-full bg-success-700 px-3 py-1 text-sm font-semibold text-white shadow">Know it</span>
      <span className="card-no absolute top-4 right-4 rounded-full bg-warning-700 px-3 py-1 text-sm font-semibold text-white shadow">Still learning</span>
    </span>
  );
}

/** Where the cards start; from then on place() moves them. */
const CARD_STYLE = { transform: 'translateX(0px) rotate(0deg)' };
const PILE_STYLE = { transform: 'scale(0.94)' };

/** The card's lean while it is dragged. */
const lean = (x: number) => clamp(x / 25, -12, 12);

/** A card that has been answered or skipped, on its way off the screen. The next one is already in use. */
interface Leaving {
  key: number;
  card: StudyCard;
  flipped: boolean;
  /** Where the card was on the screen, because the page may scroll to the top under it. */
  box: { left: number; top: number; width: number; height: number };
  /** How far it had been dragged, and how fast it was going (px per ms). */
  x: number;
  speed: number;
  /** -1 left, 1 right, 0 stays where it is while the previous card comes back over it. */
  dir: -1 | 0 | 1;
  verdict: 'yes' | 'no' | null;
}

const RETURN_MS = 420;

function LeavingCard({
  leaving: { card, flipped, box, x, speed, dir, verdict },
  onGone,
  ...face
}: {
  leaving: Leaving;
  onGone: () => void;
  front: 'term' | 'definition';
  starred: boolean;
  isReview: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    // It keeps the finger's speed: the curve starts at the slope the drag had when it was let go.
    const target = dir > 0 ? window.innerWidth - box.left + 60 : -(box.left + box.width + 60);
    const way = Math.max(1, Math.abs(target - x));
    const ms = dir ? clamp(way / Math.max(speed, 1.4), 200, 400) : RETURN_MS;
    const slope = Math.min(1.6, (speed * ms) / way);
    const to = dir ? `translateX(${target}px) rotate(${dir * 14}deg)` : 'none';
    const flight = el.animate([{ transform: `translateX(${x}px) rotate(${lean(x)}deg)` }, { transform: to }], {
      duration: ms,
      easing: `cubic-bezier(0.3, ${(0.12 + 0.3 * slope).toFixed(3)}, 0.7, 0.9)`,
      fill: 'forwards',
    });
    flight.onfinish = onGone;
    return () => {
      flight.onfinish = null;
      flight.cancel();
    };
    // Set off once, with what it was given.
  }, []);
  return (
    <div
      ref={ref}
      aria-hidden
      data-leaving
      className={cn('pointer-events-none fixed', dir ? 'z-10' : 'z-0')}
      style={{ ...box, ['--yes' as string]: verdict === 'yes' ? 1 : 0, ['--no' as string]: verdict === 'no' ? 1 : 0 }}
    >
      <div className={cn(CARD_CLASS, 'h-full overflow-hidden')}>
        <Face card={card} side={flipped ? 'back' : 'front'} {...face} />
      </div>
      <Verdict />
    </div>
  );
}

export default function Flashcards({ cards, setIds, isReview, persistKey, backTo }: StudyModeProps) {
  const { sets, toggleStar } = useAppData();
  const prefs = usePrefs();
  const { record } = useStudySession('flashcards', setIds, isReview);
  const front = prefs.flashcardFront;
  const shuffleOn = prefs.flashcardShuffle;

  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);

  // Starred status is read live so starring from this screen shows immediately.
  const starredIds = useMemo(() => {
    const ids = new Set<string>();
    for (const s of sets) for (const c of s.cards) if (c.starred) ids.add(c.id);
    return ids;
  }, [sets]);

  const buildOrder = useCallback(
    (ids: string[]) => (shuffleOn ? shuffleArray(ids) : ids),
    [shuffleOn],
  );

  const freshState = useCallback(
    (starredOnly: boolean): FlashState => {
      const ids = cards.filter((c) => !starredOnly || starredIds.has(c.id)).map((c) => c.id);
      return {
        order: buildOrder(ids),
        index: 0,
        known: [],
        learning: [],
        round: 1,
        finished: false,
        starredOnly,
        updatedAt: Date.now(),
      };
    },
    [cards, starredIds, buildOrder],
  );

  const [resumed, setResumed] = useState(false);
  const [state, setState] = useState<FlashState>(() => {
    if (persistKey) {
      const saved = readJSON<FlashState | null>(persistKey, null);
      if (saved && Array.isArray(saved.order)) {
        const order = saved.order.filter((id) => byId.has(id));
        // Cards added to the set since then join the end of a round that has every card.
        if (order.length > 0 && saved.round === 1 && !saved.starredOnly) {
          const had = new Set(order);
          order.push(...cards.filter((c) => !had.has(c.id)).map((c) => c.id));
        }
        if (order.length > 0 && !saved.finished) {
          return {
            ...saved,
            order,
            // Counted, so a card deleted from the set does not make the place jump ahead.
            index: Math.min(saved.order.slice(0, saved.index).filter((id) => byId.has(id)).length, order.length - 1),
            known: saved.known.filter((id) => byId.has(id)),
            learning: saved.learning.filter((id) => byId.has(id)),
          };
        }
      }
    }
    return freshState(false);
  });
  const [flipped, setFlipped] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showKeys, setShowKeys] = useState(false);

  const cardRef = useRef<HTMLDivElement>(null);

  // Swipe gestures: drag right for "Know it", left for "Still learning"; a tap flips. The drag moves the
  // card directly, without a React render per movement, so it stays under the finger.
  const sceneRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const drag = useRef(0);
  const settle = useRef<Spring | null>(null);
  const gesture = useRef<{
    id: number;
    x: number;
    y: number;
    /** Where the card was when it was taken hold of; not 0 if it was caught on its way back. */
    base: number;
    axis: 'x' | 'y' | null;
    trail: { t: number; x: number }[];
    /** A second finger touched the card, so this is no flick. */
    second: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  // A sideways swipe is taken from the browser. Chrome otherwise counts a quick one as scrolling, and the next tap
  // only stops that: it gets no click, so the next card did not flip.
  const swipeArea = useCallback((el: HTMLDivElement) => {
    cardRef.current = el;
    const claim = (e: TouchEvent) => {
      if (gesture.current?.axis === 'x' && e.cancelable) e.preventDefault();
    };
    el.addEventListener('touchmove', claim, { passive: false });
    return () => {
      cardRef.current = null;
      el.removeEventListener('touchmove', claim);
    };
  }, []);
  /** Until when buttons and keys wait after a swipe, so one swipe cannot answer two cards. */
  const swipedUntil = useRef(0);
  const [leaving, setLeaving] = useState<Leaving[]>([]);
  const leavingKey = useRef(0);
  /** How the card that is about to show gets there: from the pile below (its size), or back from a side. */
  const arrival = useRef<{ from: 'pile'; scale: number } | { from: 'side'; dir: -1 | 1 } | null>(null);

  const place = (x: number) => {
    drag.current = x;
    const scene = sceneRef.current;
    if (!scene) return;
    scene.style.transform = `translateX(${x}px) rotate(${lean(x)}deg)`;
    scene.style.setProperty('--yes', String(clamp(x / 90, 0, 1)));
    scene.style.setProperty('--no', String(clamp(-x / 90, 0, 1)));
    if (nextRef.current) nextRef.current.style.transform = `scale(${pileScale(x)})`;
  };
  useEffect(() => () => void settle.current?.stop(), []);

  useEffect(() => {
    if (persistKey && state.index > 0 && !state.finished) setResumed(true);
    // Only on mount: tells the user they picked up where they left off.
  }, []);

  // Remember position between sessions.
  useEffect(() => {
    if (!persistKey) return;
    if (state.finished && state.round === 1 && state.learning.length === 0) removeKey(persistKey);
    else writeJSON(persistKey, { ...state, updatedAt: Date.now() });
  }, [state, persistKey]);

  const current: StudyCard | undefined = byId.get(state.order[state.index]);
  const total = state.order.length;

  // The buttons are below the card, so after a long card the next one starts at its top again.
  useLayoutEffect(() => {
    if (!cardRef.current || cardRef.current.getBoundingClientRect().top < 0) window.scrollTo(0, 0);
  }, [current?.id, state.finished]);

  /** Sends the card that shows now off the screen. The next one is live at once, so nobody waits for it. */
  const send = useCallback(
    (dir: -1 | 0 | 1, verdict: Leaving['verdict'], speed = 0) => {
      settle.current?.stop();
      const x = drag.current;
      drag.current = 0;
      setDragging(false);
      const el = cardRef.current;
      if (!current || !el || reducedMotion()) return;
      const r = el.getBoundingClientRect(); // its middle, because a pressed card is a little smaller
      const [width, height] = [el.offsetWidth, el.offsetHeight];
      const box = { left: r.left + (r.width - width) / 2, top: r.top + (r.height - height) / 2, width, height };
      const key = ++leavingKey.current;
      setLeaving((list) => [...list, { key, card: current, flipped, box, x, speed, dir, verdict }]);
      arrival.current = { from: 'pile', scale: pileScale(x) };
    },
    [current, flipped],
  );

  // The card that just came to the top grows out of the pile, or slides back from the side it left to.
  useLayoutEffect(() => {
    const how = arrival.current;
    arrival.current = null;
    if (!how || !sceneRef.current) return;
    const from = how.from === 'pile' ? `scale(${how.scale})` : `translateX(${how.dir * window.innerWidth}px) rotate(${how.dir * 10}deg)`;
    sceneRef.current.animate([{ transform: from }, { transform: 'none' }], {
      duration: how.from === 'pile' ? 350 : RETURN_MS,
      easing: springEase(),
    });
  }, [current?.id]);

  const go = useCallback(
    (delta: 1 | -1) => {
      if (performance.now() < swipedUntil.current || state.index + delta < 0) return;
      if (delta > 0) send(-1, null);
      else {
        send(0, null);
        const id = state.order[state.index - 1];
        if (arrival.current) arrival.current = { from: 'side', dir: state.known.includes(id) ? 1 : -1 };
      }
      setFlipped(false);
      setState((s) => {
        const next = s.index + delta;
        if (next < 0) return s;
        if (next >= s.order.length) return { ...s, finished: true };
        return { ...s, index: next };
      });
    },
    [send, state.index, state.order, state.known],
  );

  const mark = useCallback(
    (know: boolean, speed = 0) => {
      if (!current || performance.now() < swipedUntil.current) return;
      send(know ? 1 : -1, know ? 'yes' : 'no', speed);
      record(current, know);
      setFlipped(false);
      setState((s) => {
        const id = s.order[s.index];
        const known = know ? [...new Set([...s.known, id])] : s.known.filter((x) => x !== id);
        const learning = know ? s.learning.filter((x) => x !== id) : [...new Set([...s.learning, id])];
        const next = s.index + 1;
        return { ...s, known, learning, index: Math.min(next, s.order.length - 1), finished: next >= s.order.length };
      });
    },
    [current, record, send],
  );

  /** Lets go of the card: a long or quick swipe answers it, anything else springs back. */
  const release = (cancelled: boolean, raw = 0) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g || g.axis !== 'x') return;
    suppressClick.current = true;
    const now = performance.now();
    const trail = g.trail.filter((p) => now - p.t < 90);
    const speed = trail.length > 1 && !g.second ? (trail[trail.length - 1].x - trail[0].x) / Math.max(8, now - trail[0].t) : 0;
    const x = drag.current;
    const ahead = x + speed * 160; // where it is heading
    const threshold = Math.min(110, (cardRef.current?.clientWidth ?? 440) * 0.25);
    if (!cancelled && Math.abs(raw) >= 36 && Math.abs(ahead) > threshold && ahead * x > 0) {
      mark(x > 0, Math.abs(speed));
      if (!reducedMotion()) swipedUntil.current = now + 180;
      return;
    }
    const rest = () => setDragging(false);
    if (!reducedMotion()) settle.current = spring(x, 0, speed, place, rest);
    else {
      place(0);
      rest();
    }
  };

  const studyLearningAgain = () => {
    setFlipped(false);
    setState((s) => ({
      ...s,
      order: buildOrder(s.learning),
      index: 0,
      known: [],
      learning: [],
      round: s.round + 1,
      finished: false,
    }));
  };

  const restart = (starredOnly = state.starredOnly) => {
    setFlipped(false);
    setResumed(false);
    setState(freshState(starredOnly));
  };

  const reorder = (shuffleNext: boolean) => {
    setPrefs({ flashcardShuffle: shuffleNext });
    setFlipped(false);
    setState((s) => {
      const currentId = s.order[s.index];
      const rest = s.order.filter((id) => id !== currentId);
      const original = cards.map((c) => c.id).filter((id) => rest.includes(id));
      const ordered = shuffleNext ? shuffleArray(rest) : original;
      const done = new Set([...s.known, ...s.learning]);
      // Keep the current card in place; cards already marked stay before it.
      const before = ordered.filter((id) => done.has(id));
      const after = ordered.filter((id) => !done.has(id));
      const order = currentId ? [...before, currentId, ...after] : [...before, ...after];
      return { ...s, order, index: currentId ? before.length : 0 };
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (state.finished) return;
      const key = e.key.toLowerCase();
      if (key === ' ' || key === 'arrowup' || key === 'arrowdown') {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (key === 'arrowright') {
        e.preventDefault();
        go(1);
      } else if (key === 'arrowleft') {
        e.preventDefault();
        go(-1);
      } else if (key === '1') {
        mark(false);
      } else if (key === '2') {
        mark(true);
      } else if (key === 's' && current) {
        void toggleStar(current.setId, current.id);
      } else if (key === 'f') {
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, mark, current, toggleStar, state.finished]);

  const leavingCards = leaving.map((l) => (
    <LeavingCard
      key={l.key}
      leaving={l}
      onGone={() => setLeaving((list) => list.filter((x) => x.key !== l.key))}
      front={front}
      starred={starredIds.has(l.card.id)}
      isReview={isReview}
    />
  ));

  if (state.finished || !current) {
    const learningCount = state.learning.length;
    const knownCount = state.known.length;
    const skipped = Math.max(0, total - knownCount - learningCount);
    return (
      <>
      <Panel className="animate-pop p-6 text-center sm:p-10" data-testid="flashcards-summary">
        <StreakCelebration />
        <h2 className="text-2xl font-semibold text-slate-900 dark:text-white">
          {total === 0 ? 'No cards to study' : learningCount === 0 && knownCount > 0 ? 'Nice work!' : 'Round complete'}
        </h2>
        {total === 0 ? (
          <p className="mt-2 text-slate-600 dark:text-slate-400">No starred cards in this set. Star difficult terms to study them here.</p>
        ) : (
          <div className="mx-auto mt-6 grid max-w-md grid-cols-3 gap-3">
            <div className="rounded-xl bg-success-50 p-3 dark:bg-success-500/10">
              <div className="text-2xl font-semibold text-success-700 tabular-nums dark:text-success-300">{knownCount}</div>
              <div className="text-xs text-success-800 dark:text-success-300">Know it</div>
            </div>
            <div className="rounded-xl bg-warning-50 p-3 dark:bg-warning-500/10">
              <div className="text-2xl font-semibold text-warning-700 tabular-nums dark:text-warning-300">{learningCount}</div>
              <div className="text-xs text-warning-800 dark:text-warning-300">Still learning</div>
            </div>
            <div className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800">
              <div className="text-2xl font-semibold text-slate-700 tabular-nums dark:text-slate-200">{skipped}</div>
              <div className="text-xs text-slate-600 dark:text-slate-400">Not marked</div>
            </div>
          </div>
        )}
        <div className="mt-8 flex flex-col justify-center gap-2 sm:flex-row">
          {learningCount > 0 && (
            <Button
              onClick={studyLearningAgain}
              icon={<RotateCcw className="size-4 shrink-0" />}
              className="h-auto! min-h-10 py-2 whitespace-normal!"
            >
              Study {pluralize(learningCount, 'still-learning card')} again
            </Button>
          )}
          {state.starredOnly && total === 0 ? (
            <Button variant="secondary" onClick={() => restart(false)}>
              Study all cards
            </Button>
          ) : (
            <Button variant={learningCount > 0 ? 'secondary' : 'primary'} onClick={() => restart()}>
              Restart {state.starredOnly ? 'starred cards' : 'all cards'}
            </Button>
          )}
          <Link to={backTo} className={buttonClass('ghost')}>
            Done
          </Link>
        </div>
      </Panel>
      {leavingCards}
      </>
    );
  }

  const next = byId.get(state.order[state.index + 1]);
  const starred = starredIds.has(current.id);
  const marked = state.known.includes(current.id) ? 'known' : state.learning.includes(current.id) ? 'learning' : null;

  return (
    <>
    <div>
      {resumed && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl bg-brand-50 px-4 py-2.5 text-sm text-brand-800 dark:bg-brand-500/10 dark:text-brand-200">
          <span>Picked up where you left off.</span>
          <button type="button" className="font-medium underline-offset-2 hover:underline" onClick={() => restart()}>
            Start over
          </button>
        </div>
      )}

      <div className="mb-3 flex items-center justify-between gap-3 text-sm">
        <span className="font-medium text-slate-700 tabular-nums dark:text-slate-300" data-testid="flashcard-progress">
          <Roll value={state.index + 1} /> of {total}
          {state.round > 1 && <span className="ml-2 text-slate-500">Round {state.round}</span>}
        </span>
        <span className="flex items-center gap-3 text-xs tabular-nums">
          <span className="text-warning-700 dark:text-warning-300"><Roll value={state.learning.length} /> learning</span>
          <span className="text-success-700 dark:text-success-300"><Roll value={state.known.length} /> known</span>
        </span>
      </div>
      <ProgressBar value={(state.index + 1) / total} size="sm" label="Card progress" />

      <div
        ref={swipeArea}
        className="press-soft relative mt-5 touch-pan-y select-none"
        onPointerDown={(e) => {
          if (!e.isPrimary) {
            if (gesture.current) gesture.current.second = true;
            return;
          }
          suppressClick.current = false;
          if (e.button !== 0) return;
          sceneRef.current?.getAnimations().forEach((a) => a.finish());
          // A card on its way back can be caught again.
          const base = settle.current?.stop() ?? 0;
          settle.current = null;
          const caught = Math.abs(drag.current) > 4;
          gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, base: caught ? base : 0, axis: caught ? 'x' : null, trail: [], second: false };
          if (caught) e.currentTarget.setPointerCapture(e.pointerId);
          else if (drag.current) place(0);
        }}
        onPointerMove={(e) => {
          const g = gesture.current;
          if (!g || g.id !== e.pointerId) return;
          const dx = e.clientX - g.x;
          const dy = e.clientY - g.y;
          if (!g.axis && Math.hypot(dx, dy) > 10) {
            g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
            if (g.axis === 'x') {
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging(true);
              g.base -= Math.sign(dx) * 10; // starts from where it lies, without a jump
            }
          }
          if (g.axis !== 'x') return;
          const x = g.base + dx;
          g.trail.push({ t: performance.now(), x });
          if (g.trail.length > 12) g.trail.shift();
          place(x);
        }}
        onPointerUp={(e) => {
          if (gesture.current?.id === e.pointerId) release(false, e.clientX - gesture.current.x + gesture.current.base);
        }}
        onPointerCancel={(e) => {
          if (gesture.current?.id === e.pointerId) release(true);
        }}
        data-testid="flashcard-swipe"
      >
        {dragging && next && (
          <div ref={nextRef} aria-hidden className={cn(CARD_CLASS, 'absolute inset-0 overflow-hidden will-change-transform')} style={PILE_STYLE}>
            <Face card={next} side="front" front={front} starred={starredIds.has(next.id)} isReview={isReview} />
          </div>
        )}
        <div key={current.id} ref={sceneRef} className="flip-scene relative z-[1]" style={CARD_STYLE}>
          <Verdict />
          <div
            role="button"
            tabIndex={0}
            aria-label={flipped ? `Showing ${front === 'term' ? 'definition' : 'term'}. Press to flip back.` : 'Press to reveal the answer'}
            onClick={() => {
              if (suppressClick.current) {
                suppressClick.current = false;
                return;
              }
              setFlipped((f) => !f);
            }}
            onKeyDown={(e) => {
              // Enter on the star inside the card belongs to the star.
              if (e.key === 'Enter' && e.target === e.currentTarget) {
                e.preventDefault();
                setFlipped((f) => !f);
              }
            }}
            data-testid="flashcard"
            data-flipped={flipped}
            className={cn(
              'flip-inner relative grid min-h-[18rem] w-full cursor-pointer touch-manipulation sm:min-h-[22rem]',
              flipped && 'is-flipped',
            )}
          >
            {(['front', 'back'] as const).map((side) => (
              <div
                key={side}
                aria-hidden={(side === 'back') !== flipped}
                className={cn('flip-face col-start-1 row-start-1', CARD_CLASS, side === 'back' && 'flip-back')}
              >
                <Face
                  card={current}
                  side={side}
                  front={front}
                  starred={starred}
                  isReview={isReview}
                  onStar={() => void toggleStar(current.setId, current.id)}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="mt-2 hidden text-center text-xs text-slate-500 pointer-coarse:block dark:text-slate-400">
        Swipe right if you know it, left if you are still learning.
      </p>

      <div className="mt-5 grid grid-cols-2 gap-3">
        <Button
          variant="learning"
          size="lg"
          onClick={() => mark(false)}
          className={cn(marked === 'learning' && 'ring-2 ring-warning-400')}
          icon={<X className="size-5" />}
        >
          Still learning
        </Button>
        <Button
          variant="known"
          size="lg"
          onClick={() => mark(true)}
          className={cn(marked === 'known' && 'ring-2 ring-success-400')}
          icon={<Check className="size-5" />}
        >
          Know it
        </Button>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={() => go(-1)} disabled={state.index === 0} icon={<ArrowLeft className="size-4" />} aria-label="Previous card">
          <span className="hidden sm:inline">Previous</span>
        </Button>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label={shuffleOn ? 'Turn shuffle off' : 'Shuffle cards'}
            aria-pressed={shuffleOn}
            title="Shuffle"
            onClick={() => reorder(!shuffleOn)}
            className={cn(shuffleOn && 'text-brand-600 dark:text-brand-400')}
          >
            <Shuffle className="size-5" />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Flashcard options" aria-expanded={showSettings} onClick={() => setShowSettings((s) => !s)}>
            <Settings2 className="size-5" />
          </Button>
          <span className="hidden pointer-fine:inline-flex">
            <Button variant="ghost" size="icon" aria-label="Keyboard shortcuts" aria-expanded={showKeys} onClick={() => setShowKeys((s) => !s)}>
              <Keyboard className="size-5" />
            </Button>
          </span>
        </div>
        <Button variant="ghost" onClick={() => go(1)} aria-label="Next card">
          <span className="hidden sm:inline">Next</span> <ArrowRight className="size-4" />
        </Button>
      </div>

      {showSettings && (
        <Panel className="mt-4 animate-fade-in space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Show first</span>
            <Segmented
              label="Show first"
              size="sm"
              value={front}
              onChange={(v) => {
                setFlipped(false);
                setPrefs({ flashcardFront: v });
              }}
              options={[
                { value: 'term', label: 'Term' },
                { value: 'definition', label: 'Definition' },
              ]}
            />
          </div>
          <Switch
            id="starred-only"
            checked={state.starredOnly}
            onChange={(v) => restart(v)}
            label={
              <span className="inline-flex items-center gap-1.5">
                <Star className="size-4 text-warning-500" aria-hidden /> Starred cards only
              </span>
            }
            description="Restarts the round with just the cards you starred."
          />
        </Panel>
      )}

      {showKeys && (
        <Panel className="mt-4 animate-fade-in p-5 text-sm text-slate-600 dark:text-slate-300">
          <ul className="grid gap-2 sm:grid-cols-2">
            <li><Kbd>Space</Kbd> Flip card</li>
            <li><Kbd>←</Kbd> <Kbd>→</Kbd> Previous / next</li>
            <li><Kbd>1</Kbd> Still learning</li>
            <li><Kbd>2</Kbd> Know it</li>
            <li><Kbd>S</Kbd> Star card</li>
            <li><Kbd>F</Kbd> Full screen</li>
          </ul>
        </Panel>
      )}
    </div>
    {leavingCards}
    </>
  );
}
