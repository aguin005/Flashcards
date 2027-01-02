import { useCallback, useEffect, useRef, useState } from 'react';
import { clamp } from '../../lib/utils';
import { reducedMotion, spring, springEase, type Spring } from '../../lib/motion';

/** How far the card turns per px of the finger: it stands on its edge after 66 px. */
const PER_PX = 1.36;
/** From here on it falls onto its other side by itself. */
const FALLS_AT = 100;
/** How much a card that lies flat gives way when it is pulled on. */
const GIVES = 7;

const isBack = (angle: number) => Math.cos((angle * Math.PI) / 180) < 0;

interface Hold {
  /** The side it lies on when it is let go too early: a multiple of 180. */
  from: number;
  /** Where the finger would be with the card flat on that side. */
  y: number;
  trail: { t: number; a: number }[];
}

/**
 * Turns the card with a pull. Down brings its top edge forward, up its bottom edge. `flipped` is the side that shows;
 * the angle only exists while the card is moving, after that the stylesheet holds it.
 */
export function useTurn() {
  const [flipped, setFlipped] = useState(false);
  /** The card is off the table: the pile shows below it. */
  const [turning, setTurning] = useState(false);
  const inner = useRef<HTMLDivElement>(null);
  const angle = useRef(0);
  const falling = useRef<Spring | null>(null);
  const hold = useRef<Hold | null>(null);
  const showing = useRef<Animation | null>(null);

  const paint = (a: number) => {
    angle.current = a;
    if (!inner.current) return;
    const lift = Math.abs(Math.sin((a * Math.PI) / 180)); // it comes a little closer while it stands on its edge
    inner.current.style.transform = `translateY(${(-6 * lift).toFixed(2)}px) rotateX(${a.toFixed(2)}deg)`;
  };

  /** On its back the card was turned over sideways (a tap) or head over heels (a pull). It looks the same, so it can change unseen. */
  const lie = (way: 'x' | 'y') => {
    const el = inner.current;
    if (!el || (el.dataset.way ?? 'y') === way) return;
    el.style.transition = 'none';
    el.dataset.way = way;
    void el.offsetWidth;
    if (way === 'y') el.style.transition = '';
  };

  /** Of a card longer than the screen only the part in sight turns, around its own middle. */
  const cut = (top: number, bottom: number) => {
    const el = inner.current!;
    const r = el.getBoundingClientRect();
    const from = Math.max(0, top - r.top - 24);
    const to = Math.min(el.offsetHeight, bottom - r.top + 24);
    if (from === 0 && to === el.offsetHeight) return;
    el.dataset.cut = '';
    const scene = el.parentElement!;
    scene.style.setProperty('--cut-top', `${from}px`);
    scene.style.setProperty('--cut-bottom', `${el.offsetHeight - to}px`);
    scene.style.setProperty('--turn-y', `${(from + to) / 2}px`);
  };

  const flat = useCallback(() => {
    falling.current?.stop();
    falling.current = hold.current = null;
    angle.current = 0;
    const el = inner.current;
    if (el) {
      el.style.transform = '';
      delete el.dataset.cut;
      for (const name of ['--cut-top', '--cut-bottom', '--turn-y']) el.parentElement!.style.removeProperty(name);
    }
    setTurning(false);
  }, []);

  /** Lands on a side, with the speed it has (degrees per ms). */
  const land = (side: number, speed: number) => {
    falling.current?.stop();
    setFlipped(isBack(side));
    if (reducedMotion()) return flat();
    falling.current = spring(angle.current, side, clamp(speed, -1.6, 1.6), paint, flat);
  };

  const speedOf = ({ trail }: Hold) => {
    const now = performance.now();
    const last = trail.filter((p) => now - p.t < 90);
    return last.length > 1 ? (last[last.length - 1].a - last[0].a) / Math.max(8, now - last[0].t) : 0;
  };

  /** The finger at `y` takes the card; `top` and `bottom` are the edges of what can be seen of the page. */
  const take = (y: number, top: number, bottom: number) => {
    showing.current?.cancel();
    lie('x');
    cut(top, bottom);
    setTurning(true);
    angle.current = flipped ? 180 : 0;
    hold.current = { from: angle.current, y, trail: [] };
  };

  /** Takes hold of a card that is still moving. */
  const catchIt = (y: number): boolean => {
    if (!falling.current) return false;
    falling.current.stop();
    falling.current = null;
    const from = Math.round(angle.current / 180) * 180;
    hold.current = { from, y: y + (angle.current - from) / PER_PX, trail: [] };
    return true;
  };

  /** Follows the finger. Returns true in the moment the card falls over. */
  const pull = (y: number): boolean => {
    const h = hold.current;
    if (!h) return false;
    const a = h.from - clamp((y - h.y) * PER_PX, -180, 180);
    h.trail.push({ t: performance.now(), a });
    if (h.trail.length > 12) h.trail.shift();
    if (reducedMotion()) angle.current = a;
    else paint(a);
    if (Math.abs(a - h.from) < FALLS_AT) return false;
    hold.current = null;
    land(h.from + 180 * Math.sign(a - h.from), speedOf(h));
    return true;
  };

  /** Lets go before it fell: it goes on if it was moving, otherwise it falls back. Returns whether it turned. */
  const letGo = (cancelled: boolean): boolean => {
    const h = hold.current;
    hold.current = null;
    if (!h) return false;
    const speed = cancelled ? 0 : speedOf(h);
    const gone = angle.current - h.from + speed * 120;
    const over = !cancelled && Math.abs(gone) > 80;
    land(h.from + (over ? 180 * Math.sign(gone) : 0), speed);
    return over;
  };

  /** A card that lies flat and is pulled further gives a little, and no more. 0 lets it lie flat again. */
  const give = (dy: number) => {
    if (reducedMotion() || falling.current) return;
    const rest = Math.round(angle.current / 180) * 180;
    if (dy === 0) {
      if (angle.current !== rest) land(rest, 0);
      return;
    }
    // At rest the angle is 0 on both sides, because the stylesheet holds the card.
    const side = flipped && rest === 0 ? 180 : rest;
    paint(side - GIVES * Math.tanh(dy / 90));
  };

  /** A tap, a click or a key. */
  const flip = useCallback(() => {
    showing.current?.cancel();
    if (falling.current || hold.current) flat();
    lie('y');
    setFlipped((f) => !f);
  }, [flat]);

  /** Back to the front, for the next card. */
  const reset = useCallback(() => {
    flat();
    setFlipped(false);
  }, [flat]);

  /** Turns it to the front where everybody can see it, as a tap would. */
  const faceUp = useCallback(() => {
    if (!flipped) return;
    flat();
    lie('y');
    setFlipped(false);
  }, [flat, flipped]);

  /** Tips the card once, to show that it can be pulled. */
  const show = () => {
    const el = inner.current;
    if (!el || reducedMotion()) return;
    showing.current = el.animate(
      [
        { transform: 'rotateX(0deg)', easing: 'cubic-bezier(0.4, 0, 0.3, 1)' },
        { transform: 'translateY(-2px) rotateX(-24deg)', offset: 0.42, easing: springEase() },
        { transform: 'rotateX(0deg)' },
      ],
      { duration: 1100 },
    );
  };
  const stopShowing = () => showing.current?.cancel();

  // A phone that is turned in the middle of it changes the size of the card.
  useEffect(() => {
    const onResize = () => (falling.current || hold.current) && flat();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      falling.current?.stop();
    };
  }, [flat]);

  return { flipped, turning, inner, take, catchIt, pull, letGo, give, flip, reset, faceUp, show, stopShowing };
}
