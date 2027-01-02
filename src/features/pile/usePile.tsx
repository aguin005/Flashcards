import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import type { StudyCard } from '../../types';
import StudyPage from '../../pages/StudyPage';
import { hintState, setHint } from '../../lib/hints';
import { reducedMotion, spring, springEase, type Spring } from '../../lib/motion';
import { usePrefs } from '../../lib/storage';
import { clamp, cn } from '../../lib/utils';
import { CARD_CLASS, Face } from '../flashcards/CardFace';
import { PileLayerContext, type PileLayer } from './layer';

/*
 * The due cards lie in the Review card on Home as in a pocket. Pulled up, the top card grows into the study screen;
 * pulled down by the screen around it, it goes back. One number runs it all: 0 is Home, 1 is the study screen.
 *
 * Who owns a touch:
 * - on the pocket: up pulls the card out. Down scrolls Home, and so does everything while Home is still scrolling.
 * - on the study screen above the card: down puts the card back. The card itself turns (see Flashcards).
 * - the 20 px along the left and right edge belong to the phone's back swipe.
 */

/** How much of the top card looks out of the pocket (px). */
const PEEK = 92;
/** Its size there, next to the width of the pocket. */
const FILLS = 0.92;
const EDGE = 20;
const STUDY = { pathname: '/study/flashcards', search: '?review=1', hash: '', state: null, key: 'pile' };

/** The study screen itself. Home renders often while it is open, this does not. */
const Study = memo(function Study() {
  return (
    <Routes location={STUDY}>
      <Route path="study/:mode" element={<StudyPage />} />
    </Routes>
  );
});

interface Way {
  /** The card in the pocket, and in its place on the study screen. */
  from: { left: number; top: number; scale: number };
  to: { left: number; top: number; height: number };
  /** The rim of the pocket: what is below it is still inside. */
  rim: number;
  /** How far the word is from its place on the card while the card is in the pocket. */
  lift: number;
  distance: number;
}

/** The word lies in the middle of what looks out of the pocket; a long one starts at the top of it. */
function liftOf(card: HTMLElement, scale: number): number {
  const word = card.querySelector<HTMLElement>('.card-text');
  if (!word) return 0;
  const rest = word.offsetTop + word.offsetHeight / 2;
  return Math.max(PEEK / 2 / scale, 14 + word.offsetHeight / 2) - rest;
}

interface Hold {
  id: number;
  x: number;
  y: number;
  /** The number when it was taken. */
  from: number;
  going: boolean;
  trail: { t: number; p: number }[];
}

export function usePile(due: StudyCard[]): { count: number; open: () => void; pocket: ReactNode; layer: ReactNode } {
  const navigate = useNavigate();
  const location = useLocation();
  /** The browser's history knows that the study screen is open, so the phone's back gesture closes it. */
  const inHistory = Boolean((location.state as { pile?: boolean } | null)?.pile);
  const inHistoryRef = useRef(inHistory);
  inHistoryRef.current = inHistory;

  const [layerId, setLayerId] = useState<number | null>(null);
  const [active, setActive] = useState(false);
  const [closing, setClosing] = useState(false);
  const [topId, setTopId] = useState<string | null>(null);
  const top = due.find((c) => c.id === topId) ?? due[0];
  const first = useRef<string | undefined>(undefined);
  /** What the layer was made from. Another list, or another card on top, needs a new one. */
  const madeFor = useRef('');
  const wanted = `${top?.id}|${due.map((c) => c.id).join()}`;
  // Home counts down when the card is back, where it can be seen.
  const [count, setCount] = useState(due.length);

  const pocketRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const at = useRef(0);
  const way = useRef<Way | null>(null);
  const moving = useRef<Spring | null>(null);
  const isOpen = useRef(false);
  const hold = useRef<Hold | null>(null);
  /** Where Home was when the card was pulled out. */
  const place = useRef<{ scroll: number; pocket: number | null; focus: Element | null } | null>(null);

  const showHome = (yes: boolean) => {
    const app = document.querySelector<HTMLElement>('[data-app]');
    if (app) app.style.visibility = yes ? '' : 'hidden';
  };
  const lockPage = (yes: boolean) => {
    const { style, clientWidth } = document.documentElement;
    if (yes && clientWidth < window.innerWidth) style.scrollbarGutter = 'stable';
    style.overflow = yes ? 'hidden' : '';
    if (!yes) style.scrollbarGutter = '';
  };

  /** The study screen's card, if it is the one the pocket shows. Otherwise the whole screen just comes and goes. */
  const cardEl = () => {
    const card = layerRef.current?.querySelector<HTMLElement>('[data-part=card]');
    return card && pocketRef.current && first.current === pocketRef.current.dataset.card ? card : null;
  };

  const makeLayer = useCallback((id: string | undefined, key: string) => {
    first.current = id;
    madeFor.current = key;
    setClosing(false);
    setLayerId((n) => (n ?? 0) + 1);
  }, []);

  const measure = () => {
    const pocket = pocketRef.current;
    const card = cardEl();
    if (!pocket || !card) {
      way.current = { from: { left: 0, top: 0, scale: 1 }, to: { left: 0, top: 0, height: 0 }, rim: 0, lift: 0, distance: 320 };
      return;
    }
    const { transform, clipPath } = card.style;
    card.style.transition = 'none';
    card.style.transform = card.style.clipPath = '';
    const to = card.getBoundingClientRect();
    card.style.transform = transform;
    card.style.clipPath = clipPath;
    const lying = pocket.querySelector('[data-pile-top]')!.getBoundingClientRect();
    const scale = lying.width / card.offsetWidth;
    const height = card.offsetHeight;
    way.current = {
      from: { left: lying.left, top: lying.top, scale },
      to: { left: to.left + (to.width - card.offsetWidth) / 2, top: to.top + (to.height - height) / 2, height },
      rim: pocket.getBoundingClientRect().bottom,
      lift: liftOf(card.querySelector<HTMLElement>('.flip-face')!, scale),
      distance: Math.max(110, lying.top - to.top),
    };
  };

  const paint = (p: number) => {
    at.current = p;
    const layer = layerRef.current;
    if (!layer || (reducedMotion() && p !== 1)) return;
    const card = cardEl();
    layer.style.visibility = 'visible';
    pocketRef.current?.style.setProperty('--top-shown', card ? '0' : '1');
    if (p === 1) {
      delete layer.dataset.moving;
      if (card) card.style.transform = card.style.clipPath = card.style.transition = '';
      return;
    }
    const { from, to, rim, lift, distance } = way.current!;
    layer.dataset.moving = card ? 'card' : 'screen';
    // Home stays until the card is out of its pocket, then the study screen takes over.
    const out = clamp((to.height * from.scale - PEEK) / distance, 0.3, 0.72);
    const after = clamp((p - out) / (1 - out), 0, 1);
    const set = (name: string, value: string) => layer.style.setProperty(name, value);
    set('--ground', String(clamp(p / out, 0, 1) * 0.45 + clamp(after * 2, 0, 1) * 0.55));
    set('--ui', String(clamp((after - 0.3) / 0.6, 0, 1)));
    set('--rim', String(clamp((p - 0.3) * 2, 0, 1)));
    set('--lift', `${(lift * (1 - clamp(p * 1.5, 0, 1))).toFixed(2)}px`);
    if (!card) {
      set('--dy', `${((1 - p) * 60).toFixed(1)}px`);
      return;
    }
    const q = Math.min(1, p);
    const scale = from.scale + (1 - from.scale) * q;
    const y = from.top + (to.top - from.top) * p - to.top;
    const x = from.left + (to.left - from.left) * q - to.left;
    set('--dy', `${y.toFixed(2)}px`); // what belongs below the card comes along
    card.style.transition = 'none'; // the finger moves it, nothing may lag behind
    card.style.transformOrigin = '0 0';
    card.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${scale.toFixed(4)})`;
    // It comes out of the pocket: only what is above the rim shows.
    const inside = (to.height * scale - (rim - to.top - y)) * clamp((1 - p) / 0.3, 0, 1);
    card.style.clipPath = inside > 0.5 ? `inset(-60px -60px ${(inside / scale).toFixed(2)}px -60px)` : '';
  };

  const finish = (to: 0 | 1) => {
    moving.current = null;
    hold.current = null;
    const layer = layerRef.current;
    if (to === 1) {
      isOpen.current = true;
      paint(1);
      showHome(false);
      lockPage(true);
      setClosing(false);
      setActive(true);
      layer?.focus({ preventScroll: true });
      if (!inHistoryRef.current) navigate('/', { state: { pile: true } });
      return;
    }
    const wasOpen = isOpen.current;
    isOpen.current = false;
    at.current = 0;
    showHome(true);
    lockPage(false);
    pocketRef.current?.style.removeProperty('--top-shown');
    if (layer) layer.style.visibility = 'hidden';
    setActive(false);
    setClosing(false);
    if (wasOpen || madeFor.current !== wantedRef.current) setLayerId(null);
    if (wasOpen && layer?.contains(document.activeElement)) {
      const before = place.current?.focus as HTMLElement | null | undefined;
      (before?.isConnected && before !== document.body ? before : document.getElementById('main'))?.focus({ preventScroll: true });
    }
    place.current = null;
    if (inHistoryRef.current) {
      leaving.current = true;
      if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) navigate(-1);
      else navigate('/', { replace: true });
    }
  };

  const run = (to: 0 | 1, speed = 0) => {
    moving.current?.stop();
    if (to === 0 && isOpen.current) {
      setActive(false);
      setClosing(true);
    }
    if (reducedMotion()) return finish(to);
    const d = way.current!.distance;
    moving.current = spring(at.current * d, to * d, clamp(speed * d, -3, 3), (v) => paint(v / d), () => finish(to));
  };

  /** Home as it was, under the study screen, before any of it shows. */
  const uncover = () => {
    showHome(true);
    if (!place.current) return;
    window.scrollTo(0, place.current.scroll);
    // The cards above may have changed their height: the pocket is where the card came from.
    if (place.current.pocket !== null && pocketRef.current)
      window.scrollBy(0, pocketRef.current.getBoundingClientRect().top - place.current.pocket);
  };

  /** Gets the study screen ready below Home, or takes the one that is waiting there. */
  const prepare = () => {
    place.current ??= {
      scroll: window.scrollY,
      pocket: pocketRef.current?.getBoundingClientRect().top ?? null,
      focus: document.activeElement,
    };
    if (layerId === null || madeFor.current !== wanted) flushSync(() => makeLayer(top?.id, wanted));
    measure();
  };

  const open = () => {
    if (isOpen.current || moving.current) return;
    prepare();
    paint(0);
    run(1);
  };
  const close = () => {
    if (!isOpen.current || closing) return;
    uncover();
    measure();
    run(0);
  };
  const latest = useRef({ close, finish });
  latest.current = { close, finish };
  const wantedRef = useRef(wanted);
  wantedRef.current = wanted;

  // Back and forward in the browser. A phone that slid the old page away itself needs no second movement.
  const slid = useRef(false);
  const leaving = useRef(false);
  useEffect(() => {
    const onPop = (e: PopStateEvent) => (slid.current = e.hasUAVisualTransition ?? true);
    window.addEventListener('popstate', onPop, true);
    return () => window.removeEventListener('popstate', onPop, true);
  }, []);
  useLayoutEffect(() => {
    leaving.current = false;
    // Came forward to it, or reloaded the page: it is simply there.
    if (inHistory && !isOpen.current && !moving.current) makeLayer(top?.id, wanted);
    if (!inHistory && isOpen.current && !moving.current) {
      if (slid.current) {
        uncover();
        finish(0);
      } else close();
    }
  }, [inHistory]);
  useLayoutEffect(() => {
    if (layerId === null || !inHistoryRef.current || leaving.current || isOpen.current || moving.current) return;
    place.current = { scroll: window.scrollY, pocket: null, focus: null };
    finish(1);
  }, [layerId]);

  // While Home rests, the study screen is made ready below it, so a pull starts without a pause.
  const [near, setNear] = useState(false);
  useEffect(() => {
    const pocket = pocketRef.current;
    if (!pocket) return setNear(false);
    const seen = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '150px' });
    seen.observe(pocket);
    return () => seen.disconnect();
  }, [due.length === 0]);
  useEffect(() => {
    if (!near || active || closing || (layerId !== null && madeFor.current === wanted)) return;
    const timer = setTimeout(() => !hold.current && !moving.current && !isOpen.current && makeLayer(top?.id, wanted), 350);
    return () => clearTimeout(timer);
  }, [near, active, closing, layerId, wanted]);

  useEffect(() => {
    if (!active && !closing) setCount(due.length);
  }, [active, closing, due.length]);
  useEffect(() => {
    const onResize = () => {
      if (!moving.current && !hold.current?.going) return;
      moving.current?.stop();
      latest.current.finish(at.current > 0.5 ? 1 : 0);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      moving.current?.stop();
      showHome(true);
      lockPage(false);
    };
  }, []);

  // ---------- The finger ----------
  const grab = (e: React.PointerEvent, from: number, going: boolean) => {
    hold.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from, going, trail: [] };
  };
  const follow = (e: React.PointerEvent) => {
    const h = hold.current!;
    let p = h.from - (e.clientY - h.y) / way.current!.distance;
    if (p > 1) p = 1 + (p - 1) * 0.25;
    if (p < 0) p *= 0.25;
    h.trail.push({ t: performance.now(), p });
    if (h.trail.length > 12) h.trail.shift();
    paint(p);
  };
  const letGo = (cancelled: boolean) => {
    const h = hold.current;
    hold.current = null;
    if (!h?.going) return false;
    const now = performance.now();
    const last = h.trail.filter((t) => now - t.t < 90);
    const speed = last.length > 1 && !cancelled ? (last[last.length - 1].p - last[0].p) / Math.max(8, now - last[0].t) : 0;
    const back = h.from >= 0.5 ? 1 : 0;
    const to = cancelled ? back : at.current + speed * 160 > (back ? 0.72 : 0.28) ? 1 : 0; // a third of the way is enough
    if (to !== back) setHint(back ? 'putBack' : 'pile', 'used');
    run(to, speed);
    return true;
  };
  const mine = (e: React.PointerEvent) => hold.current?.id === e.pointerId;
  const atEdge = (e: React.PointerEvent) => e.pointerType === 'touch' && (e.clientX < EDGE || e.clientX > window.innerWidth - EDGE);

  /** Home moved a moment ago: whoever touches the pocket now is still scrolling. */
  const scrolled = useRef(-1e9);
  useEffect(() => {
    const onScroll = () => (scrolled.current = performance.now());
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // ---------- What Home shows ----------
  const [tell] = useState(() => hintState('pile') === 'new');
  useTip(pocketRef, near && tell && !active && !closing && hintState('pile') === 'new');

  const pocket = due.length > 0 && (
    <>
      {tell && hintState('pile') !== 'used' && (
        <p aria-hidden className="mt-4 -mb-1 text-center text-xs text-slate-500 dark:text-slate-400">Pull the top card up to study it.</p>
      )}
      <div
        ref={pocketRef}
        aria-hidden // the button above does the same
        data-testid="pile"
        data-card={top.id}
        className="pile-pocket relative -mx-5 mt-4 -mb-5 touch-pan-y overflow-hidden rounded-b-2xl select-none"
        style={{ height: PEEK + 20 }}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0 || atEdge(e) || isOpen.current) return;
          const caught = moving.current !== null;
          if (!caught && performance.now() - scrolled.current < 300) return;
          moving.current?.stop();
          moving.current = null;
          prepare();
          if (caught) e.currentTarget.setPointerCapture(e.pointerId);
          grab(e, caught ? at.current : 0, caught);
        }}
        onPointerMove={(e) => {
          const h = hold.current;
          if (!h || !mine(e)) return;
          if (!h.going) {
            const [dx, dy] = [e.clientX - h.x, e.clientY - h.y];
            if (Math.hypot(dx, dy) < 6) return;
            if (-dy < Math.abs(dx)) {
              hold.current = null;
              return;
            }
            e.currentTarget.setPointerCapture(e.pointerId);
            h.going = true;
            h.y -= 6;
          }
          follow(e);
        }}
        onPointerUp={(e) => {
          if (!mine(e) || letGo(false)) return;
          setHint('pile', 'used');
          paint(0);
          run(1);
        }}
        onPointerCancel={(e) => void (mine(e) && letGo(true))}
      >
        <Claim
          area={pocketRef}
          takes={(dx, dy) => Boolean(hold.current && (hold.current.going || (dy < 0 && -dy >= Math.abs(dx))))}
        />
        <Pocket cards={due} top={top} />
      </div>
    </>
  );

  const value = useMemo<PileLayer>(
    () => ({
      first: first.current,
      active,
      closing,
      onCard: (id) => {
        first.current = id ?? undefined;
        setTopId(id);
      },
      close: () => latest.current.close(),
      scroller: () => layerRef.current,
    }),
    [active, closing, layerId],
  );

  const layer =
    layerId !== null &&
    createPortal(
      <div
        key={layerId}
        ref={layerRef}
        tabIndex={-1}
        data-testid="pile-layer"
        className="pile-layer fixed inset-0 z-40 overflow-x-hidden overflow-y-auto overscroll-none outline-none"
        style={{ visibility: 'hidden' }}
        onDragStart={(e) => e.preventDefault()}
        onClickCapture={(e) => {
          if (isOpen.current && !closing) return;
          e.preventDefault();
          e.stopPropagation();
        }}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          const caught = moving.current !== null;
          if (caught) {
            moving.current!.stop();
            moving.current = null;
            e.currentTarget.setPointerCapture(e.pointerId);
            return grab(e, at.current, true);
          }
          const card = layerRef.current!.querySelector('[data-part=card]');
          const edge = card ? card.getBoundingClientRect().top : layerRef.current!.querySelector('header')!.getBoundingClientRect().bottom;
          if (!isOpen.current || atEdge(e) || e.clientY > edge || (e.target as Element).closest('dialog')) return;
          grab(e, 1, false);
        }}
        onPointerMove={(e) => {
          const h = hold.current;
          if (!h || !mine(e)) return;
          if (!h.going) {
            const [dx, dy] = [e.clientX - h.x, e.clientY - h.y];
            if (Math.hypot(dx, dy) < 8) return;
            if (dy < Math.abs(dx) * 1.2 || layerRef.current!.scrollTop > 0) {
              hold.current = null;
              return;
            }
            e.currentTarget.setPointerCapture(e.pointerId);
            uncover();
            measure();
            h.going = true;
            h.y += 8;
          }
          follow(e);
        }}
        onPointerUp={(e) => void (mine(e) && letGo(false))}
        onPointerCancel={(e) => void (mine(e) && letGo(true))}
      >
        <Claim
          area={layerRef}
          takes={(dx, dy, target) => {
            const el = layerRef.current!;
            if (hold.current) return hold.current.going || (el.scrollTop <= 0 && dy > 0 && dy > Math.abs(dx));
            // With nothing to scroll here, the browser would scroll Home behind it.
            return el.scrollHeight <= el.clientHeight + 1 && !target.closest('dialog, [data-part=card]');
          }}
        />
        <div aria-hidden className="pile-ground fixed inset-0 -z-1 bg-slate-50 dark:bg-slate-950" />
        <PileLayerContext.Provider value={value}>
          <Study />
        </PileLayerContext.Provider>
      </div>,
      document.body,
    );

  return { count, open, pocket, layer };
}

/** Takes a touch from the browser at its first movement. Later the page would be scrolling already. */
function Claim({ area, takes }: { area: RefObject<HTMLElement | null>; takes: (dx: number, dy: number, target: Element) => boolean }) {
  const latest = useRef(takes);
  latest.current = takes;
  useEffect(() => {
    const el = area.current!;
    let [x, y] = [0, 0];
    const onStart = (e: TouchEvent) => ([x, y] = [e.touches[0].clientX, e.touches[0].clientY]);
    const onMove = (e: TouchEvent) => {
      if (e.cancelable && latest.current(e.touches[0].clientX - x, e.touches[0].clientY - y, e.target as Element)) e.preventDefault();
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
    };
  }, []);
  return null;
}

/** The first time the pile is in sight, its top card looks out a little further once. */
function useTip(pocket: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    if (!on) return;
    let timer = 0;
    const el = pocket.current!;
    const seen = new IntersectionObserver(
      ([e]) => {
        clearTimeout(timer);
        if (!e.isIntersecting) return;
        timer = window.setTimeout(() => {
          if (document.hidden) return;
          setHint('pile', 'shown');
          seen.disconnect();
          if (reducedMotion()) return;
          el.querySelector('[data-pile-tip]')?.animate(
            [{ transform: 'none', easing: 'cubic-bezier(0.4, 0, 0.3, 1)' }, { transform: 'translateY(-14px)', offset: 0.4, easing: springEase() }, { transform: 'none' }],
            { duration: 1000 },
          );
        }, 900);
      },
      { threshold: 0.95 },
    );
    const stop = () => clearTimeout(timer);
    seen.observe(el);
    window.addEventListener('pointerdown', stop);
    return () => {
      stop();
      seen.disconnect();
      window.removeEventListener('pointerdown', stop);
    };
  }, [on]);
}

/** As many cards as there are, up to three. They have the width they will have on the study screen, only smaller. */
function Pocket({ cards, top }: { cards: StudyCard[]; top: StudyCard }) {
  const { flashcardFront } = usePrefs();
  const ref = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const size = () => {
      const width = Math.min(window.innerWidth, 768) - 32;
      const scale = Math.min(FILLS, (el.clientWidth / width) * FILLS);
      el.style.setProperty('--width', `${width}px`);
      el.style.setProperty('--scale', String(scale));
      el.style.setProperty('--lift', `${liftOf(topRef.current!, scale)}px`);
    };
    size();
    const sizes = new ResizeObserver(size);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [top.id, flashcardFront]);
  const low = (scale: number, place: string) => <div className={cn(CARD_CLASS, 'pile-card h-72', place)} style={{ scale: `calc(var(--scale) * ${scale})` }} />;
  return (
    <div ref={ref} className="absolute inset-0">
      {cards.length > 2 && low(0.89, 'top-0.5')}
      {cards.length > 1 && low(0.945, 'top-[11px]')}
      <div data-pile-tip className="absolute inset-0">
        <div ref={topRef} key={top.id} data-pile-top className={cn(CARD_CLASS, 'pile-card pile-top top-5 min-h-[18rem]')} style={{ scale: 'var(--scale)' }}>
          <Face card={top} side="front" front={flashcardFront} starred={Boolean(top.starred)} isReview />
        </div>
      </div>
    </div>
  );
}
