import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, ChevronLeft, ChevronRight, Lock, Snowflake } from 'lucide-react';
import { FREEZE_EVERY, MAX_FREEZES, nextMilestone, projectedDate, WIN_BACK_DAYS, type StreakState } from '../lib/streak';
import { usePrefs } from '../lib/storage';
import { addDays, cn, pluralize } from '../lib/utils';
import { buttonClass } from '../components/ui/Button';
import { PageHeader, Panel } from '../components/ui/primitives';
import { dayStatus, FlameMark, FreezeNotice, shortDate, weekdayName, weekStart, WinBackPanel } from '../features/streak/StreakParts';
import { useStreak, useToday } from '../features/streak/useStreak';

const monthStart = (ts: number) => {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
};
const addMonths = (ts: number, n: number) => {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth() + n, 1).getTime();
};

function when(date: number, today: number): string {
  if (date === today) return 'today';
  if (date === addDays(today, 1)) return 'tomorrow';
  return shortDate(date, today);
}

const BAND: Record<string, string> = {
  studied: 'bg-streak-100 dark:bg-streak-500/20',
  frozen: 'bg-info-100 dark:bg-info-500/20',
  restored: 'bg-brand-100 dark:bg-brand-500/25',
};

const CELL_LABEL: Record<string, string> = {
  studied: 'studied',
  frozen: 'freeze used',
  restored: 'won back',
  missed: 'missed, streak ended',
  today: 'today, not studied yet',
  future: 'upcoming',
  empty: 'not studied',
};

function Calendar({ streak, today }: { streak: StreakState; today: number }) {
  const firstStudied = useMemo(() => {
    let min = today;
    for (const key of streak.days.keys()) {
      const [y, m, d] = key.split('-').map(Number);
      min = Math.min(min, new Date(y, m - 1, d).getTime());
    }
    return monthStart(min);
  }, [streak.days, today]);
  const [month, setMonth] = useState(() => monthStart(today));
  const thisMonth = monthStart(today);

  const d = new Date(month);
  const lead = (d.getDay() + 6) % 7;
  const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const cellCount = Math.ceil((lead + daysInMonth) / 7) * 7;
  const dateAt = (i: number) => {
    const n = i - lead + 1;
    return n >= 1 && n <= daysInMonth ? new Date(d.getFullYear(), d.getMonth(), n).getTime() : null;
  };
  const bandOf = (i: number) => {
    const date = dateAt(i);
    if (date === null) return null;
    const status = dayStatus(streak, date, today);
    return status in BAND ? status : null;
  };
  const weekdays = Array.from({ length: 7 }, (_, i) => addDays(weekStart(today), i));
  const monthLabel = d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  return (
    <Panel className="p-4 sm:p-5" data-testid="streak-calendar">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Previous month"
          disabled={month <= firstStudied}
          onClick={() => setMonth(addMonths(month, -1))}
          className={buttonClass('ghost', 'icon')}
        >
          <ChevronLeft className="size-5" />
        </button>
        <h2 className="text-base font-semibold text-slate-900 dark:text-white" aria-live="polite" data-testid="calendar-month">
          {monthLabel}
        </h2>
        <button
          type="button"
          aria-label="Next month"
          disabled={month >= thisMonth}
          onClick={() => setMonth(addMonths(month, 1))}
          className={buttonClass('ghost', 'icon')}
        >
          <ChevronRight className="size-5" />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-7 text-center text-xs font-semibold text-slate-500 dark:text-slate-400" aria-hidden>
        {weekdays.map((w) => (
          <span key={w}>{weekdayName(w, 'narrow')}</span>
        ))}
      </div>
      <ol className="mt-2 grid grid-cols-7 gap-y-1.5" aria-label={`Study days in ${monthLabel}`}>
        {Array.from({ length: cellCount }, (_, i) => {
          const date = dateAt(i);
          if (date === null) return <li key={`blank-${i}`} aria-hidden className="h-10" />;
          const col = i % 7;
          const status = dayStatus(streak, date, today);
          const band = bandOf(i);
          const isToday = date === today;
          const label = `${new Date(date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}, ${
            isToday && status === 'studied' ? 'today, studied' : CELL_LABEL[status]
          }`;
          const dayNum = new Date(date).getDate();
          return (
            <li
              key={date}
              data-status={status}
              className={cn(
                'flex h-10 items-center justify-center',
                band && BAND[band],
                band && (col === 0 || !bandOf(i - 1)) && 'rounded-l-full',
                band && (col === 6 || !bandOf(i + 1)) && 'rounded-r-full',
              )}
            >
              <span className="sr-only">{label}</span>
              {isToday ? (
                <span
                  aria-hidden
                  className={cn(
                    'flex size-9 items-center justify-center rounded-full text-sm font-bold tabular-nums',
                    status === 'studied'
                      ? 'bg-streak-700 text-white'
                      : 'border-2 border-dashed border-streak-400 text-streak-800 dark:text-streak-200',
                  )}
                >
                  {dayNum}
                </span>
              ) : status === 'frozen' ? (
                <Snowflake aria-hidden className="size-[18px] text-info-700 dark:text-info-300" strokeWidth={2.25} />
              ) : (
                <span
                  aria-hidden
                  className={cn(
                    'text-sm tabular-nums',
                    status === 'studied' && 'font-semibold text-streak-900 dark:text-streak-100',
                    status === 'restored' && 'font-semibold text-brand-900 dark:text-brand-100',
                    status === 'missed' && 'text-slate-500 line-through dark:text-slate-400',
                    (status === 'empty' || status === 'future') && 'text-slate-600 dark:text-slate-400',
                  )}
                >
                  {dayNum}
                </span>
              )}
            </li>
          );
        })}
      </ol>

      <ul className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
        <li className="flex items-center gap-1.5">
          <span className="size-3.5 rounded bg-streak-100 ring-1 ring-streak-300 dark:bg-streak-500/20 dark:ring-streak-500/40" /> Studied
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-3.5 rounded bg-info-100 ring-1 ring-info-300 dark:bg-info-500/20 dark:ring-info-500/40" /> Freeze used
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-3.5 rounded bg-brand-100 ring-1 ring-brand-300 dark:bg-brand-500/25 dark:ring-brand-500/40" /> Won back
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-3.5 rounded-full bg-streak-700" /> Today
        </li>
      </ul>
    </Panel>
  );
}

function Freezes({ streak, today }: { streak: StreakState; today: number }) {
  return (
    <Panel className="p-5" data-testid="streak-freezes">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Streak freezes</h2>
        <span className="rounded-full bg-info-50 px-2.5 py-1 text-xs font-semibold text-info-800 dark:bg-info-500/15 dark:text-info-200">
          {streak.freezes} of {MAX_FREEZES}
        </span>
      </div>
      <div className="mt-4 flex items-center gap-3">
        {Array.from({ length: MAX_FREEZES }, (_, i) =>
          i < streak.freezes ? (
            <span key={i} role="img" aria-label="Freeze ready" className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-info-100 text-info-700 dark:bg-info-500/20 dark:text-info-300">
              <Snowflake className="size-6" aria-hidden />
            </span>
          ) : (
            <span key={i} role="img" aria-label="Empty freeze slot" className="size-12 shrink-0 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-600" />
          ),
        )}
        <p className="min-w-0 text-sm text-slate-600 dark:text-slate-400">
          {streak.nextFreezeAt === null
            ? 'You are holding the most freezes you can.'
            : `Earn the next one at ${streak.nextFreezeAt} days in a row (${when(projectedDate(streak, streak.nextFreezeAt), today)}).`}
        </p>
      </div>
      <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">
        If you miss a day, a freeze is used automatically. It keeps your streak alive but does not add a day.
      </p>
    </Panel>
  );
}

function Milestones({ streak, today }: { streak: StreakState; today: number }) {
  const next = nextMilestone(streak.current);
  return (
    <Panel className="p-5" data-testid="streak-milestones">
      <h2 className="text-base font-semibold text-slate-900 dark:text-white">Milestones</h2>
      <ul className="mt-4 grid grid-cols-4 gap-x-2 gap-y-4">
        {streak.milestones.map((m) => {
          const reached = m.reachedAt !== null;
          const isNext = !reached && m.days === next;
          const date = reached ? m.reachedAt! : projectedDate(streak, m.days);
          const dateText = reached ? shortDate(date, today) : when(date, today);
          return (
            <li key={m.days} className="flex flex-col items-center gap-1 text-center" data-reached={reached}>
              <span className="sr-only">
                {reached
                  ? `${m.days}-day milestone, reached ${shortDate(date, today)}`
                  : `${m.days}-day milestone${isNext ? ', next' : ''}, ${dateText} if you study every day`}
              </span>
              <span
                aria-hidden
                className={cn(
                  'flex size-12 items-center justify-center rounded-full',
                  reached && 'bg-streak-500 text-white',
                  isNext && 'border-2 border-dashed border-streak-500 bg-streak-50 text-streak-700 dark:bg-streak-500/10 dark:text-streak-300',
                  !reached && !isNext && 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
                )}
              >
                {reached || isNext ? <Award className="size-6" /> : <Lock className="size-5" />}
              </span>
              <span aria-hidden className="text-sm font-semibold text-slate-900 dark:text-white">
                {m.days} days
              </span>
              <span aria-hidden className="text-xs text-slate-500 capitalize dark:text-slate-400">
                {dateText}
              </span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export default function StreakPage() {
  const streak = useStreak();
  const today = useToday();
  const { dailyGoal } = usePrefs();

  return (
    <div>
      <PageHeader
        title="Streak"
        description="Study at least one card a day to keep your streak going."
        actions={
          <Link to="/progress" className={buttonClass('secondary')}>
            All progress
          </Link>
        }
      />

      <div className="grid grid-cols-2 gap-3">
        <Panel className="p-4 sm:p-5" data-testid="current-streak">
          <FlameMark lit={streak.studiedToday} className="size-7" />
          <div className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
            {pluralize(streak.current, 'day')}
          </div>
          <div className="text-sm text-slate-500 dark:text-slate-400">
            {streak.startedOn ? `Current streak, since ${shortDate(streak.startedOn, today)}` : 'Current streak'}
          </div>
        </Panel>
        <Panel className="p-4 sm:p-5" data-testid="longest-streak">
          <Award className="size-7 text-brand-600 dark:text-brand-400" aria-hidden />
          <div className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
            {pluralize(streak.longest, 'day')}
          </div>
          <div className="text-sm text-slate-500 dark:text-slate-400">
            {streak.longest > 0 && streak.longest === streak.current ? 'Longest streak, this one' : 'Longest streak'}
          </div>
        </Panel>
      </div>

      {(streak.recentFreezes.length > 0 || streak.winBack) && (
        <div className={cn('mt-4 grid gap-3', streak.recentFreezes.length > 0 && streak.winBack && 'lg:grid-cols-2')}>
          <FreezeNotice dates={streak.recentFreezes} />
          {streak.winBack && <WinBackPanel winBack={streak.winBack} today={today} />}
        </div>
      )}

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <Calendar streak={streak} today={today} />
        <div className="grid gap-4">
          <Freezes streak={streak} today={today} />
          <Milestones streak={streak} today={today} />
        </div>
      </div>

      <Panel className="mt-4 p-5">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">How streaks work</h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-slate-600 dark:text-slate-400">
          <li>A day counts once you answer at least one card in any study mode. Days end at midnight on this device.</li>
          <li>
            Every {FREEZE_EVERY} days in a row earns a streak freeze, and you can hold {MAX_FREEZES}. A freeze covers a missed day
            automatically.
          </li>
          <li>
            If your streak ends, meet your daily goal ({pluralize(dailyGoal, 'card')}) on each of the next {WIN_BACK_DAYS} days to
            win it back.{' '}
            <Link to="/settings" className="font-medium text-brand-700 hover:underline dark:text-brand-300">
              Change daily goal
            </Link>
          </li>
          <li>Your streak is worked out from your study history, so backups include it.</li>
        </ul>
      </Panel>
    </div>
  );
}
