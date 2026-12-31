import { useEffect, useRef, useState } from 'react';

/** Small motion helpers. Everything here animates transform or opacity, and does nothing under Reduce Motion. */

export function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The app's spring curve for element.animate(). The glass runtime replaces the fallback at startup. */
export function springEase(): string {
  return getComputedStyle(document.documentElement).getPropertyValue('--ease-spring').trim() || 'ease-out';
}

export interface Spring {
  /** Stops it where it is and returns that place, so a finger can catch it midway. */
  stop: () => number;
}

/** Moves a value to `to`, starting at `velocity` (units per ms) so it carries on from a finger's speed. */
export function spring(from: number, to: number, velocity: number, onMove: (x: number) => void, onRest?: () => void): Spring {
  const stiffness = 0.00045; // per ms², settles in about 350 ms
  const damping = 2 * 0.82 * Math.sqrt(stiffness); // a little overshoot
  let x = from;
  let v = velocity;
  let last = performance.now();
  let frame = requestAnimationFrame(function step(now) {
    // Small fixed steps, so a slow frame changes the look but never the path.
    for (let left = Math.min(64, now - last); left > 0; left -= 4) {
      const dt = Math.min(4, left);
      v += (stiffness * (to - x) - damping * v) * dt;
      x += v * dt;
    }
    last = now;
    if (Math.abs(to - x) < 0.3 && Math.abs(v) < 0.02) {
      x = to;
      onMove(x);
      onRest?.();
      return;
    }
    onMove(x);
    frame = requestAnimationFrame(step);
  });
  return {
    stop: () => {
      cancelAnimationFrame(frame);
      return x;
    },
  };
}

/** Lets an element that is already in its new place start from its old one and glide over. */
export function glideFrom(el: Element, before: DOMRect, duration = 380): void {
  if (reducedMotion()) return;
  const now = el.getBoundingClientRect();
  const dx = before.left - now.left;
  const dy = before.top - now.top;
  const sx = now.width ? before.width / now.width : 1;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01) return;
  el.animate([{ transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scaleX(${sx})` }, { transformOrigin: '0 0', transform: 'none' }], {
    duration,
    easing: springEase(),
  });
}

/** Keeps something on screen for `ms` after it closes, so it can leave the way it came. */
export function useLeaving(open: boolean, ms: number): { shown: boolean; leaving: boolean } {
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  useEffect(() => {
    if (open || !shown) return;
    const t = setTimeout(() => setShown(false), reducedMotion() ? 0 : ms);
    return () => clearTimeout(t);
  }, [open, shown, ms]);
  return { shown: open || shown, leaving: !open && shown };
}

/** The value of the last render with `keep` true: what a closing sheet still shows. */
export function useLast<T>(value: T, keep: boolean): T {
  const last = useRef(value);
  if (keep) last.current = value;
  return keep ? value : last.current;
}
