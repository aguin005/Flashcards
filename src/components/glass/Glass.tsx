import {
  createElement,
  useCallback,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { LoaderCircle } from 'lucide-react';
import { cn } from '../../lib/utils';
import { registerGlass, type GlassOptions } from './runtime';

export type GlassVariant = 'regular' | 'thick' | 'tinted';

export function glassClass(variant: GlassVariant = 'regular', ...extra: (string | false | null | undefined)[]): string {
  return cn('glass', variant === 'thick' && 'glass-thick', variant === 'tinted' && 'glass-tinted', ...extra);
}

/** Ref callback that registers an element with the glass runtime while it is mounted. */
export function useGlass<T extends HTMLElement>({ adaptive = false, lens = true }: GlassOptions = {}) {
  return useCallback((el: T | null) => (el ? registerGlass(el, { adaptive, lens }) : undefined), [adaptive, lens]);
}

type GlassTag = 'div' | 'nav' | 'aside' | 'section' | 'span';

interface GlassProps extends HTMLAttributes<HTMLElement>, GlassOptions {
  as?: GlassTag;
  variant?: GlassVariant;
}

/** A floating glass surface for the navigation and control layer. */
export function Glass({ as = 'div', variant = 'regular', adaptive, lens, className, ...rest }: GlassProps) {
  const ref = useGlass({ adaptive, lens });
  return createElement(as, { ...rest, ref, className: glassClass(variant, className) });
}

interface GlassButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, GlassOptions {
  variant?: GlassVariant;
  loading?: boolean;
  icon?: ReactNode;
}

/** A floating glass button. Use variant="tinted" for the primary action. */
export function GlassButton({
  variant = 'regular',
  adaptive,
  lens,
  loading,
  icon,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: GlassButtonProps) {
  const ref = useGlass<HTMLButtonElement>({ adaptive, lens });
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={glassClass(
        variant,
        'glass-press inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap select-none',
        className,
      )}
      {...rest}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}

/**
 * The selection droplet inside a glass bar. It sits behind a row (or column)
 * of equal items and slides to the active one; the leading edge moves first
 * and the trailing edge follows, so it stretches like a drop on the way.
 */
export function Droplet({
  index,
  count,
  axis = 'x',
  pad = 0,
  gap = 0,
  className,
}: {
  /** Active item, or -1 when none is active. */
  index: number;
  count: number;
  axis?: 'x' | 'y';
  /** Inset from the container edge, in px. */
  pad?: number;
  /** Gap between items, in px. */
  gap?: number;
  className?: string;
}) {
  const [motion, setMotion] = useState({ index, shown: index, forward: true });
  if (motion.index !== index) {
    setMotion({
      index,
      shown: index >= 0 ? index : motion.shown,
      forward: index >= 0 && motion.shown >= 0 ? index > motion.shown : motion.forward,
    });
  }
  const at = Math.max(0, index >= 0 ? index : motion.shown);
  const step = `(100% - ${2 * pad}px + ${gap}px) / ${count}`;
  const [start, end, crossStart, crossEnd] = axis === 'x' ? ['left', 'right', 'top', 'bottom'] : ['top', 'bottom', 'left', 'right'];
  const lag = '0.07s';
  const style: CSSProperties = {
    [start]: `calc(${pad}px + ${step} * ${at})`,
    [end]: `calc(${pad}px + ${step} * ${count - 1 - at})`,
    [crossStart]: `${pad}px`,
    [crossEnd]: `${pad}px`,
    opacity: index >= 0 ? 1 : 0,
    transitionProperty: `${start}, ${end}, scale, opacity`,
    transitionDuration: '0.55s, 0.55s, 0.45s, 0.25s',
    transitionTimingFunction: 'var(--ease-spring), var(--ease-spring), var(--ease-spring-bouncy), ease',
    transitionDelay: motion.forward ? `${lag}, 0s, 0s, 0s` : `0s, ${lag}, 0s, 0s`,
  };
  return <span aria-hidden className={cn('glass-droplet', className)} style={style} />;
}
