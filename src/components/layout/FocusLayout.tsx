import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation, type LinkProps } from 'react-router-dom';
import { Layers, ListChecks, Maximize2, Minimize2, PenLine, Puzzle, X } from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';
import { cn } from '../../lib/utils';
import { Droplet, Glass, glassClass, useGlass } from '../glass/Glass';
import { BackLink } from '../../features/pile/BackLink';
import { usePileLayer } from '../../features/pile/layer';

const MODES = [
  { mode: 'flashcards', label: 'Flashcards', icon: Layers },
  { mode: 'quiz', label: 'Quiz', icon: ListChecks },
  { mode: 'written', label: 'Written', icon: PenLine },
  { mode: 'match', label: 'Match', icon: Puzzle },
];

/** iPhone Safari cannot make a page full screen; hide the control there. */
const canFullscreen = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);

export function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen?.();
  else void document.documentElement.requestFullscreen?.().catch(() => undefined);
}

/** A round glass button that leaves the screen. */
function GlassLink({ className, ...rest }: LinkProps) {
  const ref = useGlass<HTMLAnchorElement>({ adaptive: true });
  return <BackLink ref={ref} className={glassClass('regular', className as string)} {...rest} />;
}

/** Distraction-free layout for study modes: no sidebar, just the essentials. */
export function FocusLayout({ title, backTo, children }: { title: string; backTo: string; children: ReactNode }) {
  const { pathname, search, state } = useLocation();
  const layer = usePileLayer();
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const active = MODES.findIndex(({ mode }) => pathname === `/study/${mode}`);
  const modeLinks = (size: 'sm' | 'lg') =>
    MODES.map(({ mode, label, icon: Icon }) => (
      <NavLink
        key={mode}
        to={`/study/${mode}${search}`}
        // Another mode is a page of its own, which still leads back to Home if that is where the round began.
        state={layer ? { from: '/' } : state}
        onClick={(e) => layer && pathname === `/study/${mode}` && e.preventDefault()}
        className={({ isActive }) =>
          cn(
            'glass-item relative z-[1] flex items-center justify-center rounded-full font-medium',
            // Phones stack the icon over the label, like the tab bar, so all four fit equally.
            size === 'lg' ? 'h-9 gap-1.5 px-3 text-xs' : 'h-12 flex-col gap-0.5 px-1 text-xs leading-4',
            isActive ? 'text-(--glass-active)' : 'text-(--glass-muted) hover:text-(--glass-fg)',
          )
        }
      >
        <Icon className={size === 'lg' ? 'size-3.5 shrink-0' : 'size-5 shrink-0'} aria-hidden /> {label}
      </NavLink>
    ));

  return (
    <div className={cn('flex flex-col', layer ? 'min-h-full' : 'min-h-dvh bg-slate-50 dark:bg-slate-950')}>
      <header data-chrome data-part="above" className="sticky top-0 z-20 pt-[env(safe-area-inset-top)]">
        <div aria-hidden className="scroll-edge scroll-edge-top" />
        <div className="relative mx-auto flex h-16 max-w-5xl items-center gap-2 px-3 sm:px-6">
          <GlassLink
            to={backTo}
            state={{ back: true }}
            aria-label="Exit study mode"
            className="glass-press inline-flex size-11 shrink-0 items-center justify-center rounded-full text-(--glass-fg)"
          >
            <X className="size-5" />
          </GlassLink>
          <h1 className="min-w-0 flex-1 truncate px-1 text-sm font-semibold text-slate-900 sm:text-base dark:text-white">{title}</h1>
          <Glass as="nav" adaptive aria-label="Study modes" className="hidden grid-cols-4 rounded-full p-1 sm:grid">
            <Droplet index={active} count={MODES.length} pad={4} className="rounded-full" />
            {modeLinks('lg')}
          </Glass>
          <Glass adaptive className="flex shrink-0 items-center gap-0.5 rounded-full p-0.5">
            {canFullscreen && (
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
                title={isFullscreen ? 'Exit full screen (F)' : 'Full screen (F)'}
                className="glass-item inline-flex size-10 shrink-0 items-center justify-center rounded-full text-(--glass-fg) hover:bg-(--glass-hover)"
              >
                {isFullscreen ? <Minimize2 className="size-5" /> : <Maximize2 className="size-5" />}
              </button>
            )}
            <ThemeToggle />
          </Glass>
        </div>
        <div className="relative px-3 pb-2 sm:hidden">
          <Glass as="nav" adaptive aria-label="Study modes" className="mx-auto grid max-w-md grid-cols-4 rounded-full p-1">
            <Droplet index={active} count={MODES.length} pad={4} className="rounded-full" />
            {modeLinks('sm')}
          </Glass>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:py-10">{children}</main>
    </div>
  );
}
