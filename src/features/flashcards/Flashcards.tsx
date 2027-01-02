import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { toggleFullscreen } from '../../components/layout/FocusLayout';
import { StreakCelebration } from '../streak/StreakCelebration';
import { hintState, setHint } from '../../lib/hints';
import { BackLink } from '../pile/BackLink';
import { usePileLayer } from '../pile/layer';
import { CARD_CLASS, Face } from './CardFace';
import { useTurn } from './useTurn';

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

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el?.closest('input, textarea, select, [contenteditable="true"]'));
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

const HELP = {
  turn: 'Pull down to turn it, then right if you know it, left if not.',
  swipe: 'Swipe right if you know it, left if you are still learning.',
  back: 'Pull down above the card to put it back on Home.',
};

/** What a finger can do with the card. All lines keep their place, so nothing below moves when another one shows. */
function CardHelp({ show }: { show: keyof typeof HELP }) {
  return (
    <div data-part="below" className="mt-2 hidden text-center text-xs text-balance text-slate-500 pointer-coarse:grid dark:text-slate-400">
      {(Object.keys(HELP) as (keyof typeof HELP)[]).map((key) => (
        <p key={key} aria-hidden={key !== show} className={cn('col-start-1 row-start-1 transition-[opacity,visibility] duration-300', key !== show && 'invisible opacity-0')}>
          {HELP[key]}
        </p>
      ))}
    </div>
  );
}

/** Where the cards start; from then on place() moves them. */
const CARD_STYLE = { transform: 'translateX(0px) rotate(0deg)' };
const PILE_STYLE = { transform: 'scale(0.94)' };

/** The card's lean while it is dragged. */
const lean = (x: number) => clamp(x / 25, -12, 12);

/** The strip along the edge where the phone's own back swipe starts (px). */
const EDGE = 20;
/** After a pull has turned the card, this long (ms) the finger does not move it sideways yet: nobody has read it so soon. */
const READ_MS = 300;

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
  /** Set when this screen came out of the pile on Home. */
  const layer = usePileLayer();
  const active = layer?.active ?? true;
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
    const fresh = freshState(false);
    // The card that was pulled out of the pile stays the first one, also when the rest is shuffled.
    const first = layer?.first;
    if (first && byId.has(first)) fresh.order = [first, ...fresh.order.filter((id) => id !== first)];
    return fresh;
  });
  const turn = useTurn();
  const { flipped, turning, reset: showFront, flip } = turn;
  const [showSettings, setShowSettings] = useState(false);
  const [showKeys, setShowKeys] = useState(false);

  const cardRef = useRef<HTMLDivElement>(null);

  // A finger on the card is about the card. Sideways answers: right for "Know it", left for "Still learning". Down or
  // up turns it, and the same finger can then answer; a tap turns it too. Only where the page has more to show in that
  // direction does it scroll instead. The drag moves the card directly, without a React render per movement.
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
    /** 'over': it has been turned and the finger is still down. 'page': the browser scrolls. */
    axis: 'x' | 'y' | 'over' | 'page' | null;
    /** It began where the phone's back swipe begins. */
    edge: boolean;
    /** When and where a pull turned the card, and where the finger was when the card lay flat again. */
    turnedAt: number;
    turnedY: number;
    rest: number;
    trail: { t: number; x: number }[];
    /** A second finger touched the card, so this is no flick. */
    second: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const scroller = (): HTMLElement => layer?.scroller() ?? document.documentElement;
  /** Whether a finger that goes down or up turns the card. If not, the page has more to show and scrolls. */
  const turns = (down: boolean): boolean => {
    const page = scroller();
    const r = cardRef.current!.getBoundingClientRect();
    const { top, bottom } = sight();
    if (down) return r.height <= bottom - top || r.top >= top - 40;
    return page.scrollTop + page.clientHeight >= page.scrollHeight - 1;
  };
  /** The part of the screen below the bar at the top. */
  const sight = () => ({
    top: (cardRef.current!.closest('main')?.previousElementSibling as HTMLElement | null)?.offsetHeight ?? 0,
    bottom: window.innerHeight,
  });
  const turnsRef = useRef(turns);
  turnsRef.current = turns;
  // What the card does is taken from the browser at the first movement; later it would be scrolling already. Chrome also
  // counts a quick sideways swipe as scrolling, and the next tap only stops that: it gets no click and does not flip.
  const swipeArea = useCallback((el: HTMLDivElement) => {
    cardRef.current = el;
    const claim = (e: TouchEvent) => {
      const g = gesture.current;
      if (!g || g.edge || !e.cancelable) return;
      const [dx, dy] = [e.touches[0].clientX - g.x, e.touches[0].clientY - g.y];
      if (g.axis ? g.axis !== 'page' : dy !== 0 && Math.abs(dy) >= Math.abs(dx) && turnsRef.current(dy > 0)) e.preventDefault();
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

  // Until somebody has pulled a card over, the words below it say so, and the first card once tips by itself.
  const [wantsOut, setWantsOut] = useState<string | null>(null); // the card that was pulled on although it was turned
  const help = useMemo((): keyof typeof HELP => {
    if (layer && wantsOut === current?.id) return 'back';
    if (hintState('turn') !== 'used') return 'turn';
    if (!layer || hintState('putBack') !== 'new') return 'swipe';
    return 'back';
  }, [current?.id, wantsOut, active]);
  useEffect(() => {
    if (active && help === 'back') setHint('putBack', 'shown');
  }, [help, current?.id, active]);
  useEffect(() => {
    if (!active || !current || hintState('turn') !== 'new' || !window.matchMedia('(pointer: coarse)').matches) return;
    const timer = setTimeout(() => {
      if (document.hidden) return;
      turn.show();
      setHint('turn', 'shown');
    }, 1100);
    const stop = () => clearTimeout(timer);
    window.addEventListener('pointerdown', stop);
    window.addEventListener('keydown', stop);
    return () => {
      stop();
      window.removeEventListener('pointerdown', stop);
      window.removeEventListener('keydown', stop);
    };
  }, [current?.id, active]);

  // The pile on Home shows the card that is on top here, and gets it back with its front up.
  useLayoutEffect(() => layer?.onCard(state.finished ? null : (current?.id ?? null)), [current?.id, state.finished]);
  useLayoutEffect(() => {
    if (layer?.closing) turn.faceUp();
  }, [layer?.closing]);

  // Where the whole page fits on the screen there is nothing to scroll, so the browser need not wait to find out.
  useEffect(() => {
    const el = cardRef.current;
    const main = el?.closest('main');
    if (!el || !main) return;
    const fit = () => (el.style.touchAction = scroller().scrollHeight <= scroller().clientHeight + 1 ? 'none' : '');
    const sizes = new ResizeObserver(fit);
    sizes.observe(main);
    return () => sizes.disconnect();
  }, [state.finished]);

  // The buttons are below the card, so after a long card the next one starts at its top again.
  useLayoutEffect(() => {
    if (!cardRef.current || cardRef.current.getBoundingClientRect().top < 0) scroller().scrollTo(0, 0);
  }, [current?.id, state.finished]);

  /** Sends the card that shows now off the screen. The next one is live at once, so nobody waits for it. */
  const send = useCallback(
    (dir: -1 | 0 | 1, verdict: Leaving['verdict'], speed = 0) => {
      turn.stopShowing();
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
      showFront();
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
      showFront();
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
    if (!g?.axis || g.axis === 'page') return;
    suppressClick.current = true;
    if (g.axis === 'y') {
      if (turn.letGo(cancelled)) setHint('turn', 'used');
      return;
    }
    if (g.axis === 'over') return turn.give(0);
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
    showFront();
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
    showFront();
    setResumed(false);
    setState(freshState(starredOnly));
  };

  const reorder = (shuffleNext: boolean) => {
    setPrefs({ flashcardShuffle: shuffleNext });
    showFront();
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
      if (state.finished || !active) return;
      const key = e.key.toLowerCase();
      if (key === ' ' || key === 'arrowup' || key === 'arrowdown') {
        e.preventDefault();
        flip();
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
  }, [go, mark, flip, current, toggleStar, state.finished, active]);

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
      <Panel data-part="above" className="animate-pop p-6 text-center sm:p-10" data-testid="flashcards-summary">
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
          <BackLink to={backTo} className={buttonClass('ghost')}>
            Done
          </BackLink>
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

      <div data-part="above" className="mb-3 flex items-center justify-between gap-3 text-sm">
        <span className="font-medium text-slate-700 tabular-nums dark:text-slate-300" data-testid="flashcard-progress">
          <Roll value={state.index + 1} /> of {total}
          {state.round > 1 && <span className="ml-2 text-slate-500">Round {state.round}</span>}
        </span>
        <span className="flex items-center gap-3 text-xs tabular-nums">
          <span className="text-warning-700 dark:text-warning-300"><Roll value={state.learning.length} /> learning</span>
          <span className="text-success-700 dark:text-success-300"><Roll value={state.known.length} /> known</span>
        </span>
      </div>
      <div data-part="above">
        <ProgressBar value={(state.index + 1) / total} size="sm" label="Card progress" />
      </div>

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
          turn.stopShowing();
          sceneRef.current?.getAnimations().forEach((a) => a.finish());
          // A card on its way can be caught again, also halfway through a turn.
          const base = settle.current?.stop() ?? 0;
          settle.current = null;
          const caught = Math.abs(drag.current) > 4;
          const axis = caught ? 'x' : turn.catchIt(e.clientY) ? 'y' : null;
          const edge = e.pointerType === 'touch' && (e.clientX < EDGE || e.clientX > window.innerWidth - EDGE);
          gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, base: caught ? base : 0, axis, edge, turnedAt: 0, turnedY: 0, rest: 0, trail: [], second: false };
          if (axis) e.currentTarget.setPointerCapture(e.pointerId);
          else if (drag.current) place(0);
        }}
        onPointerMove={(e) => {
          const g = gesture.current;
          if (!g || g.id !== e.pointerId || g.axis === 'page') return;
          const now = performance.now();
          const dx = e.clientX - g.x;
          const dy = e.clientY - g.y;
          const sideways = Math.abs(dx) > Math.abs(dy);
          if (g.axis === 'over') {
            const early = now - g.turnedAt < READ_MS;
            if (early) g.rest = e.clientY;
            const far = Math.hypot(dx, dy) >= 10;
            if (early || !far || !sideways) {
              // Pulled on, the card gives a little. Sideways counts from where the finger last went down or up.
              if (early || far) Object.assign(g, { x: e.clientX, y: e.clientY });
              turn.give(e.clientY - g.rest);
              // Who pulls on and on may want to go back: say how, and keep the card.
              if (e.clientY - g.turnedY > 90) setWantsOut(current.id);
              return;
            }
            turn.give(0);
            g.axis = null;
          }
          if (!g.axis) {
            if (Math.hypot(dx, dy) < 10) return;
            if (g.edge) g.axis = 'page';
            else if (sideways) g.axis = 'x';
            else g.axis = e.pointerType !== 'touch' || turns(dy > 0) ? 'y' : 'page';
            if (g.axis === 'page') return;
            e.currentTarget.setPointerCapture(e.pointerId);
            if (g.axis === 'x') {
              setDragging(true);
              g.base -= Math.sign(dx) * 10; // starts from where it lies, without a jump
            } else turn.take(g.y + Math.sign(dy) * 10, sight().top, sight().bottom);
          }
          if (g.axis === 'y') {
            if (!turn.pull(e.clientY)) return;
            setHint('turn', 'used');
            if (flipped && e.clientY > g.y) setWantsOut(current.id);
            Object.assign(g, { axis: 'over', turnedAt: now, turnedY: e.clientY, x: e.clientX, y: e.clientY, rest: e.clientY, base: 0, trail: [] });
            return;
          }
          const x = g.base + dx;
          g.trail.push({ t: now, x });
          if (g.trail.length > 12) g.trail.shift();
          place(x);
        }}
        onPointerUp={(e) => {
          if (gesture.current?.id === e.pointerId) release(false, e.clientX - gesture.current.x + gesture.current.base);
        }}
        onPointerCancel={(e) => {
          if (gesture.current?.id === e.pointerId) release(true);
        }}
        data-part="card"
        data-testid="flashcard-swipe"
      >
        {(dragging || turning) && next && (
          <div ref={nextRef} aria-hidden className={cn(CARD_CLASS, 'absolute inset-0 overflow-hidden will-change-transform')} style={PILE_STYLE}>
            {/* While the card turns, what lies below it is not given away yet. */}
            <div className={cn('flex flex-1 flex-col transition-opacity duration-150', !dragging && 'opacity-0')}>
              <Face card={next} side="front" front={front} starred={starredIds.has(next.id)} isReview={isReview} />
            </div>
          </div>
        )}
        <div key={current.id} ref={sceneRef} className="flip-scene relative z-[1]" style={CARD_STYLE}>
          <Verdict />
          <div
            ref={turn.inner}
            role="button"
            tabIndex={0}
            aria-label={flipped ? `Showing ${front === 'term' ? 'definition' : 'term'}. Press to flip back.` : 'Press to reveal the answer'}
            onClick={() => {
              if (suppressClick.current) {
                suppressClick.current = false;
                return;
              }
              flip();
            }}
            onKeyDown={(e) => {
              // Enter on the star inside the card belongs to the star.
              if (e.key === 'Enter' && e.target === e.currentTarget) {
                e.preventDefault();
                flip();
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
      <CardHelp show={help} />

      <div data-part="below" className="mt-5 grid grid-cols-2 gap-3">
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

      <div data-part="below" className="mt-4 flex items-center justify-between gap-2">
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
                showFront();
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
