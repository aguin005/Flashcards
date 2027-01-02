import { useMemo, type MouseEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  CalendarClock,
  CalendarCheck,
  ClipboardPaste,
  FileUp,
  Layers,
  ListChecks,
  Plus,
  ShieldCheck,
  Target,
} from 'lucide-react';
import { useAppData } from '../state/AppData';
import {
  answersOnDay,
  dueCards,
  lastStudiedBySet,
  masteryCounts,
  overallAccuracy,
  overdueCount,
  recentlyStudiedSets,
  upcomingReviews,
} from '../lib/stats';
import { useNow } from '../hooks/useNow';
import { usePrefs } from '../lib/storage';
import { formatRelative } from '../lib/utils';
import { buttonClass } from '../components/ui/Button';
import { Panel, ProgressBar, Roll } from '../components/ui/primitives';
import { SetCard } from '../components/study-ui';
import { StreakCard } from '../features/streak/StreakCard';
import { usePile } from '../features/pile/usePile';

/** "3 are overdue." with the right grammar when it is one card or all of them. */
function overdueLine(due: number, overdue: number): string {
  if (overdue >= due) return due === 1 ? 'It is overdue.' : 'All of them are overdue.';
  return `${overdue} ${overdue === 1 ? 'is' : 'are'} overdue.`;
}

function greeting(now: number): string {
  const h = new Date(now).getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

function Welcome() {
  return (
    <div>
      <div className="rounded-3xl bg-gradient-to-br from-brand-600 to-brand-800 p-6 text-white shadow-tinted shadow-brand-700/35 sm:p-10">
        <p className="text-sm font-medium text-brand-100">Welcome to Recall</p>
        <h1 className="mt-2 max-w-xl text-3xl font-semibold tracking-tight sm:text-4xl">Turn your PDFs into flashcards you will remember.</h1>
        <p className="mt-3 max-w-xl text-brand-100">
          Upload class notes or a study guide, or paste text, review the terms and definitions found, then study with flashcards,
          quizzes, written recall, and matching. Spaced repetition brings back what you are about to forget.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Link
            to="/upload"
            className="press inline-flex h-12 items-center gap-2 rounded-xl bg-white px-5 font-medium text-brand-800 shadow-sm hover:bg-brand-50"
          >
            <FileUp className="size-5" /> Upload a PDF
          </Link>
          <Link
            to="/upload?mode=paste"
            className="press inline-flex h-12 items-center gap-2 rounded-xl px-5 font-medium text-white ring-1 ring-white/30 hover:bg-white/10 active:bg-white/20"
          >
            <ClipboardPaste className="size-5" /> Paste text
          </Link>
          <Link
            to="/sets/new"
            className="press inline-flex h-12 items-center gap-2 rounded-xl px-5 font-medium text-white ring-1 ring-white/30 hover:bg-white/10 active:bg-white/20"
          >
            <Plus className="size-5" /> Create a set by hand
          </Link>
        </div>
      </div>
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        {[
          { icon: FileUp, title: '1. Upload', text: 'Text is extracted in your browser. Common term and definition formats are detected.' },
          { icon: ListChecks, title: '2. Review', text: 'Edit, delete, or add entries. Uncertain pairs are flagged instead of guessed.' },
          { icon: Layers, title: '3. Study', text: 'Flashcards, quizzes, written answers, and matching, with progress tracked per card.' },
        ].map(({ icon: Icon, title, text }) => (
          <Panel key={title} className="p-5">
            <Icon className="size-5 text-brand-600 dark:text-brand-400" aria-hidden />
            <h2 className="mt-3 font-semibold text-slate-900 dark:text-white">{title}</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{text}</p>
          </Panel>
        ))}
      </div>
      <p className="mt-6 flex items-start gap-2 text-sm text-slate-500 dark:text-slate-400">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success-600" aria-hidden />
        Everything stays on this device. Browsers can clear site data, so export a backup from Settings now and then.
      </p>
    </div>
  );
}

export function DashboardPage() {
  const { sets, progress, sessions } = useAppData();
  const { dailyGoal } = usePrefs();
  // The clock moves on while Home stays open, so today's count and the due cards never show yesterday's.
  const now = useNow(60_000, useLocation().key);

  const due = useMemo(() => dueCards(sets, progress, now), [sets, progress, now]);
  const overdue = useMemo(() => overdueCount(due, progress, now), [due, progress, now]);
  const upcoming = useMemo(() => upcomingReviews(sets, progress, now), [sets, progress, now]);
  const today = useMemo(() => answersOnDay(sessions, now), [sessions, now]);
  const recent = useMemo(() => recentlyStudiedSets(sets, progress, 3), [sets, progress]);
  const lastStudied = useMemo(() => lastStudiedBySet(progress), [progress]);
  const counts = useMemo(() => masteryCounts(sets, progress), [sets, progress]);
  const accuracy = useMemo(() => overallAccuracy(progress), [progress]);
  const totalCards = sets.reduce((n, s) => n + s.cards.length, 0);

  const pile = usePile(due);
  /** Starts the review right here, over Home. In a new tab it is a page of its own. */
  const review = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    pile.open();
  };

  if (sets.length === 0) return <Welcome />;

  const goalPct = Math.min(1, today / dailyGoal);
  const dueBySet = new Map<string, number>();
  for (const c of due) dueBySet.set(c.setId, (dueBySet.get(c.setId) ?? 0) + 1);
  const recentIds = new Set(recent.map((r) => r.set.id));
  const otherSets = sets.filter((s) => !recentIds.has(s.id)).slice(0, 6);

  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {new Date(now).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl dark:text-white">{greeting(now)}</h1>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Link to="/sets/new" className={buttonClass('secondary')}>
            <Plus className="size-4" /> New set
          </Link>
          <Link to="/upload" className={buttonClass('primary')} data-testid="dashboard-upload">
            <FileUp className="size-4" /> Upload PDF
          </Link>
        </div>
      </div>

      <StreakCard dueCount={due.length} onReview={review} />

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Panel className="p-5 lg:col-span-2" data-testid="review-due-card">
          {/* On phones the button sits beside the number, and the text below it has the whole width. */}
          <div className="grid grid-cols-[1fr_auto] items-center gap-x-2 sm:gap-x-4">
            <h2 className="col-span-2 flex items-center gap-2 text-sm font-semibold text-slate-900 sm:col-span-1 dark:text-white">
              <CalendarClock className="size-4 text-brand-600 dark:text-brand-400" aria-hidden /> Review due
            </h2>
            {due.length > 0 ? (
              <>
                <p className="mt-3 flex flex-wrap items-baseline gap-x-2 text-slate-900 max-sm:gap-x-1.5 sm:col-start-1 dark:text-white">
                  <span className="text-4xl font-semibold tracking-tight tabular-nums">
                    <Roll value={pile.count} />
                  </span>
                  <span className="text-base font-semibold">{pile.count === 1 ? 'card' : 'cards'} due now</span>
                </p>
                <Link
                  to="/study/flashcards?review=1"
                  onClick={review}
                  className={buttonClass('primary', 'md', 'max-sm:mt-3 sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:self-start')}
                  data-testid="start-review"
                >
                  Review {pile.count > 1 ? `${pile.count} now` : 'now'} <ArrowRight className="size-4" />
                </Link>
                <p className="col-span-2 text-sm text-pretty text-slate-600 max-sm:mt-1.5 dark:text-slate-400" data-testid="due-detail">
                  {overdue > 0 && (
                    <span className="font-semibold text-danger-700 dark:text-danger-300">{overdueLine(due.length, overdue)} </span>
                  )}
                  {due.length === 1 ? 'Review it today so it stays fresh.' : 'Review them today so they stay fresh.'}
                </p>
              </>
            ) : (
              <div className="col-span-2">
                <p className="mt-3 flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white">
                  <CalendarCheck className="size-5 text-success-600" aria-hidden /> All caught up
                </p>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {upcoming.nextAt ? `Next review ${formatRelative(upcoming.nextAt, now)}` : 'Study a set to schedule reviews.'}
                  {upcoming.tomorrow > 0 && ` · ${upcoming.tomorrow} due tomorrow`}
                </p>
              </div>
            )}
          </div>
          {due.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2">
              {[...dueBySet.entries()].slice(0, 5).map(([setId, n]) => (
                <li key={setId} className="max-w-full">
                  <Link
                    to={`/study/flashcards?review=1&set=${setId}`}
                    className="press inline-flex max-w-full items-center gap-2 rounded-full border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:border-brand-300 hover:bg-brand-50 active:border-brand-300 active:bg-brand-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-brand-500/10 dark:active:bg-brand-500/10"
                  >
                    <span className="min-w-0 break-words">{sets.find((s) => s.id === setId)?.title}</span>
                    <span className="text-slate-500 tabular-nums">{n}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {pile.pocket}
        </Panel>
        {pile.layer}

        <Panel className="p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Target className="size-4 text-brand-600 dark:text-brand-400" aria-hidden /> Today
          </h2>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">
            <span className="text-2xl font-semibold text-slate-900 dark:text-white">{today}</span> of {dailyGoal} cards
          </p>
          <ProgressBar value={goalPct} className="mt-2" label="Daily goal progress" tone={goalPct >= 1 ? 'green' : 'brand'} />
          <Link to="/settings" className="-mb-2 inline-block py-2.5 text-xs font-medium text-brand-700 hover:underline dark:text-brand-300">
            Change daily goal
          </Link>
        </Panel>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: 'Study sets', value: sets.length.toLocaleString() },
          { label: 'Cards', value: totalCards.toLocaleString() },
          { label: 'Mastered', value: counts.mastered.toLocaleString() },
          { label: 'Accuracy', value: accuracy === null ? '–' : `${Math.round(accuracy * 100)}%` },
        ].map((s) => (
          <Link key={s.label} to="/progress" className="press-soft rounded-2xl">
            <Panel className="p-4 hover:shadow-md">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{s.label}</div>
              <div className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">{s.value}</div>
            </Panel>
          </Link>
        ))}
      </div>

      {recent.length > 0 && (
        <section className="mt-8" aria-labelledby="recent-heading">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="recent-heading" className="text-base font-semibold text-slate-900 dark:text-white">
              Recently studied
            </h2>
            {otherSets.length === 0 && (
              <Link to="/sets" className="-my-2 py-2 text-sm font-medium text-brand-700 hover:underline dark:text-brand-300">
                View all sets
              </Link>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {recent.map(({ set, lastStudiedAt }) => (
              <SetCard key={set.id} set={set} progress={progress} lastStudiedAt={lastStudiedAt} />
            ))}
          </div>
        </section>
      )}

      {otherSets.length > 0 && (
        <section className="mt-8" aria-labelledby="sets-heading">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="sets-heading" className="text-base font-semibold text-slate-900 dark:text-white">
              {recent.length > 0 ? 'Your other study sets' : 'Your study sets'}
            </h2>
            <Link to="/sets" className="-my-2 py-2 text-sm font-medium text-brand-700 hover:underline dark:text-brand-300">
              View all {sets.length}
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {otherSets.map((set) => (
              <SetCard key={set.id} set={set} progress={progress} lastStudiedAt={lastStudied.get(set.id)} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
