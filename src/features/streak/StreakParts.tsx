import { Link } from 'react-router-dom';
import { Check, RotateCcw, Snowflake, X } from 'lucide-react';
import type { StreakState, WinBack } from '../../lib/streak';
import { addDays, cn, dayKey, pluralize } from '../../lib/utils';
import { ProgressBar } from '../../components/ui/primitives';
import { useStreak } from './useStreak';

const FLAME_PATH =
  'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z';

/** The streak flame: orange once today is done, grey until then. */
export function FlameMark({ lit, className }: { lit: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        d={FLAME_PATH}
        strokeWidth={1.5}
        strokeLinejoin="round"
        className={lit ? 'fill-orange-500 stroke-orange-600' : 'fill-slate-200 stroke-slate-400 dark:fill-slate-700 dark:stroke-slate-500'}
      />
      <path d={FLAME_PATH} transform="translate(6 9.6) scale(0.5)" className={lit ? 'fill-amber-200' : 'fill-slate-50 dark:fill-slate-800'} />
    </svg>
  );
}

// ---------- Dates ----------

/** Monday of the week that contains `date`. */
export function weekStart(date: number): number {
  return addDays(date, -((new Date(date).getDay() + 6) % 7));
}

export function weekdayName(date: number, style: 'long' | 'narrow' = 'long'): string {
  return new Date(date).toLocaleDateString(undefined, { weekday: style });
}

/** "Today", "Tomorrow", "Yesterday", or the weekday. */
export function relativeDay(date: number, today: number): string {
  if (date === today) return 'Today';
  if (date === addDays(today, 1)) return 'Tomorrow';
  if (date === addDays(today, -1)) return 'Yesterday';
  return weekdayName(date);
}

export function shortDate(date: number, today: number): string {
  const sameYear = new Date(date).getFullYear() === new Date(today).getFullYear();
  return new Date(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** "6h 33m", or "12m" in the last hour. */
export function formatCountdown(ms: number): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function joinWords(words: string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

// ---------- Week strip ----------

type DotStatus = 'studied' | 'frozen' | 'restored' | 'missed' | 'today' | 'future' | 'empty';

const DOT_LABEL: Record<DotStatus, string> = {
  studied: 'studied',
  frozen: 'freeze used',
  restored: 'won back',
  missed: 'missed, streak ended',
  today: 'not studied yet',
  future: 'upcoming',
  empty: 'not studied',
};

export function dayStatus(streak: StreakState, date: number, today: number): DotStatus {
  if (date > today) return 'future';
  const status = streak.days.get(dayKey(date));
  if (status) return status;
  return date === today ? 'today' : 'empty';
}

export function WeekStrip({ streak, today, animateToday }: { streak: StreakState; today: number; animateToday?: boolean }) {
  const start = weekStart(today);
  const week = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <ol className="grid grid-cols-7 gap-1" aria-label="This week" data-testid="week-strip">
      {week.map((date) => {
        const status = dayStatus(streak, date, today);
        const isToday = date === today;
        return (
          <li key={date} className="flex flex-col items-center gap-1.5">
            <span
              className={cn(
                'text-xs',
                isToday ? 'font-semibold text-brand-700 dark:text-brand-300' : 'font-medium text-slate-500 dark:text-slate-400',
              )}
              aria-hidden
            >
              {isToday ? 'Today' : weekdayName(date, 'narrow')}
            </span>
            <span
              role="img"
              aria-label={`${weekdayName(date)}, ${DOT_LABEL[status]}`}
              data-status={status}
              className={cn(
                'flex size-9 items-center justify-center rounded-full',
                status === 'studied' && 'bg-orange-500 text-white',
                status === 'frozen' && 'bg-sky-500 text-white',
                status === 'restored' && 'bg-brand-600 text-white',
                status === 'missed' && 'border-2 border-slate-300 bg-white text-slate-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-400',
                status === 'today' && 'border-2 border-dashed border-orange-400 bg-orange-50 dark:bg-orange-500/10',
                (status === 'future' || status === 'empty') && 'bg-slate-100 dark:bg-slate-800',
                isToday && animateToday && status === 'studied' && 'animate-dot-in',
              )}
            >
              {status === 'studied' && <Check className="size-[18px]" strokeWidth={3} aria-hidden />}
              {status === 'frozen' && <Snowflake className="size-[18px]" strokeWidth={2.5} aria-hidden />}
              {status === 'restored' && <RotateCcw className="size-4" strokeWidth={2.5} aria-hidden />}
              {status === 'missed' && <X className="size-4" strokeWidth={2.5} aria-hidden />}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// ---------- Notices ----------

export function FreezeNotice({ dates }: { dates: number[] }) {
  if (dates.length === 0) return null;
  const names = joinWords(dates.map((d) => weekdayName(d)));
  return (
    <div
      className="flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50 p-3.5 dark:border-sky-500/30 dark:bg-sky-500/10"
      data-testid="freeze-notice"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300">
        <Snowflake className="size-5" aria-hidden />
      </span>
      <div className="text-sm">
        <p className="font-semibold text-sky-950 dark:text-sky-100">Your streak is safe</p>
        <p className="mt-0.5 text-sky-900 dark:text-sky-200">
          {dates.length === 1 ? 'A streak freeze' : 'Streak freezes'} covered {names}.
        </p>
      </div>
    </div>
  );
}

export function WinBackPanel({ winBack, today }: { winBack: WinBack; today: number }) {
  const last = winBack.days[winBack.days.length - 1];
  return (
    <div
      className="rounded-xl border border-brand-200 bg-brand-50 p-4 dark:border-brand-500/30 dark:bg-brand-500/10"
      data-testid="win-back"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold text-brand-900 dark:text-brand-100">
        <RotateCcw className="size-4" aria-hidden /> Win back your {winBack.lostLength}-day streak
      </h3>
      <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
        Meet your daily goal of {pluralize(winBack.goal, 'card')} on both days below to get all {winBack.lostLength} days back.
      </p>
      <ul className="mt-3 grid grid-cols-2 gap-2">
        {winBack.days.map((d) => (
          <li key={d.date} className="rounded-lg bg-white p-2.5 dark:bg-slate-900">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">{relativeDay(d.date, today)}</div>
            {d.met ? (
              <div className="mt-0.5 flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-300">
                <Check className="size-4" strokeWidth={3} aria-hidden /> Goal met
              </div>
            ) : d.date === today ? (
              <>
                <div className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
                  {d.answers} of {winBack.goal} cards
                </div>
                <ProgressBar value={d.answers / winBack.goal} size="sm" className="mt-1.5" label={`${relativeDay(d.date, today)} progress`} />
              </>
            ) : (
              <div className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{d === last ? 'Last chance' : 'Not started'}</div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- Header chip ----------

export function StreakChip() {
  const streak = useStreak();
  const lit = streak.studiedToday;
  const label = lit
    ? `${pluralize(streak.current, 'day')} streak, extended today`
    : streak.current > 0
      ? `${pluralize(streak.current, 'day')} streak, not extended today`
      : 'No current streak';
  return (
    <Link
      to="/streak"
      aria-label={label}
      title={label}
      data-testid="streak-chip"
      className={cn(
        'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-semibold tabular-nums transition-colors',
        lit
          ? 'bg-orange-50 text-orange-700 hover:bg-orange-100 dark:bg-orange-500/15 dark:text-orange-300 dark:hover:bg-orange-500/25'
          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700',
      )}
    >
      <FlameMark lit={lit} className="size-5" />
      {streak.current}
    </Link>
  );
}
