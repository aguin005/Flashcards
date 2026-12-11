import { Suspense, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Settings, ShieldCheck, TriangleAlert } from 'lucide-react';
import { NAV_ITEMS, type NavItem } from './nav';
import { GlobalSearch } from './GlobalSearch';
import { ThemeToggle } from './ThemeToggle';
import { Logo } from './Logo';
import { useAppData } from '../../state/AppData';
import { dueCards } from '../../lib/stats';
import { cn } from '../../lib/utils';
import { Spinner } from '../ui/primitives';
import { StreakChip } from '../../features/streak/StreakParts';
import { Droplet, Glass, glassClass, useGlass } from '../glass/Glass';

function useDueCount(): number {
  const { sets, progress } = useAppData();
  return useMemo(() => dueCards(sets, progress).length, [sets, progress]);
}

function DueBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        'inline-flex min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] leading-5 font-semibold text-white tabular-nums',
        className,
      )}
      aria-label={`${count} due`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

/** Index of the nav item for the current path, or -1 (for example on the streak screen). */
function activeIndex(items: NavItem[], pathname: string): number {
  return items.findIndex((item) => (item.to === '/' ? pathname === '/' : pathname === item.to || pathname.startsWith(`${item.to}/`)));
}

/** Collapses the tab bar while scrolling down; it expands on the way back up, near the top and at the end. */
function useScrollCollapse(): boolean {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const y = window.scrollY;
        const dy = y - last;
        const atEnd = y + window.innerHeight >= document.documentElement.scrollHeight - 8;
        if (y < 64 || atEnd) setCollapsed(false);
        else if (dy > 8) setCollapsed(true);
        else if (dy < -8) setCollapsed(false);
        if (Math.abs(dy) > 8 || y < 64) last = y;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);
  return collapsed;
}

function Sidebar() {
  const due = useDueCount();
  const { pathname } = useLocation();
  return (
    <Glass
      as="aside"
      adaptive
      lens={false}
      className="fixed top-3 bottom-3 left-3 z-30 hidden w-60 flex-col rounded-[28px] p-2.5 lg:flex"
    >
      <div className="flex h-12 items-center px-2.5">
        <Link to="/" className="rounded-lg" aria-label="Recall home">
          <Logo />
        </Link>
      </div>
      <nav aria-label="Main" className="mt-2 flex-1">
        <div className="relative flex flex-col gap-1">
          <Droplet index={activeIndex(NAV_ITEMS, pathname)} count={NAV_ITEMS.length} axis="y" gap={4} className="rounded-[18px]" />
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                cn(
                  'glass-item relative flex h-11 items-center gap-3 rounded-[18px] px-3 text-sm font-medium',
                  isActive ? 'text-(--glass-active)' : 'text-(--glass-muted) hover:bg-(--glass-hover) hover:text-(--glass-fg)',
                )
              }
            >
              <item.icon className="size-5 shrink-0" aria-hidden />
              <span className="flex-1">{item.label}</span>
              {item.to === '/review' && <DueBadge count={due} />}
            </NavLink>
          ))}
        </div>
      </nav>
      <div className="rounded-[18px] bg-(--glass-hover) p-3 text-xs text-(--glass-muted)">
        <div className="mb-1 flex items-center gap-1.5 font-medium text-(--glass-fg)">
          <ShieldCheck className="size-4 text-(--glass-success)" aria-hidden /> Private by design
        </div>
        Your PDFs and study data stay in this browser. Export backups from{' '}
        <Link to="/settings" className="font-medium text-(--glass-active) underline underline-offset-2">
          Settings
        </Link>
        .
      </div>
    </Glass>
  );
}

function MobileNav() {
  const due = useDueCount();
  const { pathname } = useLocation();
  const collapsed = useScrollCollapse();
  const items = NAV_ITEMS.filter((i) => i.to !== '/settings');
  return (
    <nav
      aria-label="Main"
      data-chrome
      className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:hidden"
    >
      <div aria-hidden className="scroll-edge scroll-edge-bottom" />
      <Glass
        adaptive
        data-collapsed={collapsed || undefined}
        className="tabbar pointer-events-auto mx-auto grid grid-cols-5 rounded-full p-1.5"
      >
        <Droplet index={activeIndex(items, pathname)} count={items.length} pad={6} className="rounded-full" />
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              cn(
                'glass-item tab-item relative z-[1] flex flex-col items-center justify-center gap-0.5 rounded-full text-[11px] leading-4 font-medium',
                isActive ? 'text-(--glass-active)' : 'text-(--glass-muted)',
              )
            }
          >
            <item.icon className="size-5 shrink-0" aria-hidden />
            <span className="tab-label">{item.short}</span>
            {item.to === '/review' && <DueBadge count={due} className="absolute top-0.5 left-1/2 ml-2 text-[10px]" />}
          </NavLink>
        ))}
      </Glass>
    </nav>
  );
}

/** On phones and tablets the logo is the home button, in its own glass circle like the other toolbar items. */
function GlassHomeLink() {
  const ref = useGlass<HTMLAnchorElement>({ adaptive: true });
  return (
    <Link ref={ref} to="/" aria-label="Recall home" className={glassClass('regular', 'glass-press inline-flex size-12 shrink-0 items-center justify-center rounded-full lg:hidden')}>
      <Logo compact />
    </Link>
  );
}

function TopBar() {
  return (
    <header data-chrome className="sticky top-0 z-20 pt-[env(safe-area-inset-top)]">
      <div aria-hidden className="scroll-edge scroll-edge-top" />
      <div className="relative mx-auto flex h-16 max-w-6xl items-center gap-2 px-3 sm:gap-3 sm:px-6 lg:px-8">
        <GlassHomeLink />
        <div className="min-w-0 flex-1">
          <GlobalSearch />
        </div>
        <Glass adaptive className="toolbar-cluster flex shrink-0 items-center gap-0.5 rounded-full p-1">
          <StreakChip />
          <ThemeToggle desktopOnly />
          <NavLink
            to="/settings"
            aria-label="Settings"
            className="glass-item inline-flex size-10 items-center justify-center rounded-full text-(--glass-fg) hover:bg-(--glass-hover) lg:hidden"
          >
            <Settings className="size-5" />
          </NavLink>
        </Glass>
      </div>
    </header>
  );
}

export function StorageBanner() {
  const { persistent, loadError } = useAppData();
  if (loadError) {
    return (
      <div role="alert" className="mb-6 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
        <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
        <div>
          <p className="font-medium">Your saved data could not be loaded.</p>
          <p className="mt-0.5">{loadError} Try reloading the page. If the problem continues, check that site data is allowed for this page.</p>
        </div>
      </div>
    );
  }
  if (!persistent) {
    return (
      <div role="alert" className="mb-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
        <div>
          <p className="font-medium">Browser storage is unavailable.</p>
          <p className="mt-0.5">
            This browser (or a private window) blocked IndexedDB, so anything you create will be lost when you close the tab.
            Export a backup from Settings before leaving.
          </p>
        </div>
      </div>
    );
  }
  return null;
}

export function AppLayout() {
  const { ready } = useAppData();
  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="sr-only z-50 rounded-lg bg-brand-600 px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <Sidebar />
      <div className="lg:pl-64">
        <TopBar />
        <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 pt-6 pb-28 outline-none sm:px-6 lg:px-8 lg:pb-12">
          <StorageBanner />
          {ready ? (
            <Suspense
              fallback={
                <div className="flex justify-center py-24">
                  <Spinner />
                </div>
              }
            >
              <Outlet />
            </Suspense>
          ) : (
            <div className="flex justify-center py-24">
              <Spinner label="Loading your study data" />
            </div>
          )}
        </main>
      </div>
      <MobileNav />
    </div>
  );
}
