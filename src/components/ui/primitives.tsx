import {
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { LoaderCircle } from 'lucide-react';
import { cn } from '../../lib/utils';
import { glideFrom } from '../../lib/motion';

export function Panel({ className, ref, ...rest }: HTMLAttributes<HTMLDivElement> & { ref?: Ref<HTMLDivElement> }) {
  return (
    <div
      ref={ref}
      className={cn(
        'rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900',
        className,
      )}
      {...rest}
    />
  );
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-sm font-medium text-brand-600 dark:text-brand-400">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl dark:text-white">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-slate-600 dark:text-slate-400">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export type BadgeTone = 'slate' | 'brand' | 'green' | 'amber' | 'red' | 'sky' | 'violet';

const BADGE_TONES: Record<BadgeTone, string> = {
  slate: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  brand: 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300',
  green: 'bg-success-50 text-success-700 dark:bg-success-500/15 dark:text-success-300',
  amber: 'bg-warning-50 text-warning-800 dark:bg-warning-500/15 dark:text-warning-300',
  red: 'bg-danger-50 text-danger-700 dark:bg-danger-500/15 dark:text-danger-300',
  sky: 'bg-info-50 text-info-700 dark:bg-info-500/15 dark:text-info-300',
  violet: 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
};

export function Badge({
  tone = 'slate',
  className,
  children,
  title,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        BADGE_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const fieldBase =
  'w-full rounded-xl border border-slate-200 bg-white px-3 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 shadow-xs transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500';

export function Input({
  className,
  ref,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input ref={ref} className={cn(fieldBase, 'h-10', className)} {...rest} />;
}

export function Textarea({
  className,
  ref,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return <textarea ref={ref} className={cn(fieldBase, 'py-2 leading-relaxed', className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(fieldBase, 'h-10 pr-8', className)} {...rest}>
      {children}
    </select>
  );
}

export function Label({ htmlFor, children, hint }: { htmlFor?: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
      {children}
      {hint && <span className="ml-1 font-normal text-slate-500 dark:text-slate-400">{hint}</span>}
    </label>
  );
}

export function Checkbox({
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <input
      type="checkbox"
      className={cn(
        'size-5 shrink-0 rounded border-slate-300 accent-brand-600 sm:size-4 dark:border-slate-600',
        className,
      )}
      {...rest}
    />
  );
}

export function Spinner({ className, label = 'Loading' }: { className?: string; label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-slate-500 dark:text-slate-400">
      <LoaderCircle className={cn('size-5 animate-spin', className)} aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function ProgressBar({
  value,
  className,
  tone = 'brand',
  label,
  size = 'md',
}: {
  value: number;
  className?: string;
  tone?: 'brand' | 'green' | 'amber' | 'red';
  label?: string;
  size?: 'sm' | 'md';
}) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  const tones = {
    brand: 'bg-brand-600 dark:bg-brand-500',
    green: 'bg-success-500',
    amber: 'bg-warning-500',
    red: 'bg-danger-500',
  };
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label={label}
      className={cn(
        'w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800',
        size === 'sm' ? 'h-1.5' : 'h-2.5',
        className,
      )}
    >
      {/* Slides instead of growing, so the browser never has to lay the page out again. */}
      <div
        className={cn('h-full w-full rounded-full transition-[translate,background-color] duration-400 ease-(--ease-spring)', tones[tone])}
        style={{ translate: `${pct - 100}%` }}
      />
    </div>
  );
}

/** A number that rolls over to its new value: up when it grows, down when it shrinks. */
export function Roll({ value }: { value: number }) {
  const [seen, setSeen] = useState<{ value: number; from: number | null }>({ value, from: null });
  if (seen.value !== value) setSeen({ value, from: seen.value });
  const { from } = seen;
  return (
    <span className="roll">
      <span key={value} data-from={from ?? undefined} className={cn('roll-in', from !== null && from > value && 'roll-down')}>
        {value}
      </span>
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  actions,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900/40',
        className,
      )}
    >
      {icon && (
        <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
          {icon}
        </div>
      )}
      <h3 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h3>
      {description && <p className="mt-1.5 max-w-md text-sm text-slate-600 dark:text-slate-400">{description}</p>}
      {actions && <div className="mt-5 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatTile({
  label,
  value,
  hint,
  icon,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <Panel className={cn('p-4 sm:p-5', className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-slate-500 dark:text-slate-400">{label}</span>
        {icon && <span className="text-slate-400 dark:text-slate-500">{icon}</span>}
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
        {value}
      </div>
      {hint && <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</div>}
    </Panel>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
  size = 'md',
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
  size?: 'sm' | 'md';
}) {
  // On phones every option gets an equal share of the full width, so a row of
  // choices always lines up and never runs off the screen; longer labels wrap
  // inside their own segment, and five or more options wrap onto rows of three.
  // From the sm breakpoint options size to their labels.
  const pill = useRef<HTMLSpanElement>(null);
  const before = useRef<DOMRect | null>(null);
  useLayoutEffect(() => {
    if (before.current && pill.current) glideFrom(pill.current, before.current);
    before.current = null;
  }, [value]);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        'grid w-full rounded-xl bg-slate-100 p-1 sm:inline-flex sm:w-auto sm:flex-wrap dark:bg-slate-800',
        options.length > 4 ? 'grid-cols-3' : 'auto-cols-[minmax(0,1fr)] grid-flow-col',
        className,
      )}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => {
            before.current = pill.current?.getBoundingClientRect() ?? null;
            onChange(o.value);
          }}
          className={cn(
            'press relative isolate inline-flex items-center justify-center gap-1.5 rounded-lg text-center leading-tight font-medium text-balance',
            size === 'sm' ? 'min-h-10 px-1 py-1.5 text-xs sm:min-h-0 sm:px-2.5 sm:py-1' : 'min-h-11 px-2 py-1.5 text-sm sm:min-h-0 sm:px-3',
            value === o.value
              ? 'text-slate-900 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white',
          )}
        >
          {value === o.value && <span ref={pill} aria-hidden className="absolute inset-0 -z-1 rounded-lg bg-white shadow-sm dark:bg-slate-950" />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  description,
  id,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  id: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <label htmlFor={id} className="text-sm font-medium text-slate-800 dark:text-slate-200">
          {label}
        </label>
        {description && <p className="text-sm text-slate-500 dark:text-slate-400">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors after:absolute after:-inset-2.5 after:content-[""]',
          checked ? 'bg-brand-600' : 'bg-slate-300 dark:bg-slate-700',
        )}
      >
        <span
          className={cn(
            'inline-block size-5 rounded-full bg-white shadow transition-transform duration-300 ease-(--ease-spring)',
            checked ? 'translate-x-5.5' : 'translate-x-0.5',
          )}
        />
      </button>
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex min-w-6 items-center justify-center rounded-md border border-slate-300 bg-white px-1.5 py-0.5 font-sans text-xs font-medium text-slate-600 shadow-[0_1px_0_0] shadow-slate-300 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:shadow-slate-700">
      {children}
    </kbd>
  );
}
