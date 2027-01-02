import type { MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { Check, Clock, Snowflake } from 'lucide-react';
import { MAX_FREEZES, msUntilMidnight, type StreakState } from '../../lib/streak';
import { cn, pluralize } from '../../lib/utils';
import { buttonClass } from '../../components/ui/Button';
import { Panel } from '../../components/ui/primitives';
import { FlameMark, formatCountdown, FreezeNotice, WeekStrip, WinBackPanel } from './StreakParts';
import { useNow } from '../../hooks/useNow';
import { useStreak, useToday } from './useStreak';

function message(s: StreakState): { headline: string; detail: string } {
  const next = s.current + 1;
  if (s.winBack) {
    return {
      headline: `Your ${s.winBack.lostLength}-day streak ended`,
      detail: s.current > 0 ? 'Your new streak counts too, and there is still time to win the old one back.' : 'There is still time to win it back.',
    };
  }
  if (s.current === 0) {
    if (s.ended) {
      return {
        headline: `Your ${s.ended.length}-day streak ended`,
        detail: `Answer one card today to start a new one. Your best is ${pluralize(s.longest, 'day')}.`,
      };
    }
    return { headline: 'Start a streak today', detail: 'Answer one card in any study mode, then come back each day to build it up.' };
  }
  if (!s.studiedToday) {
    return { headline: `Keep your ${s.current}-day streak going`, detail: `Answer one card before midnight to make it ${next}.` };
  }
  return {
    headline: s.current === 1 ? 'You started a streak' : `Streak extended to ${s.current} days`,
    detail: s.freezeEarnedToday
      ? `You earned a streak freeze. Come back tomorrow to make it ${next}.`
      : `Come back tomorrow to make it ${next}.`,
  };
}

function StatusPill({ streak, now }: { streak: StreakState; now: number }) {
  if (streak.studiedToday) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-success-50 px-2.5 py-1 text-xs font-semibold text-success-700 dark:bg-success-500/15 dark:text-success-300">
        <Check className="size-3.5" strokeWidth={3} aria-hidden /> Done today
      </span>
    );
  }
  if (streak.current === 0) return null;
  const left = formatCountdown(msUntilMidnight(now));
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-streak-50 px-2.5 py-1 text-xs font-semibold text-streak-700 dark:bg-streak-500/15 dark:text-streak-300"
      data-testid="streak-countdown"
    >
      <Clock className="size-3.5" strokeWidth={2.5} aria-hidden />
      {streak.freezes > 0 ? `${left} left today` : `Ends in ${left}`}
    </span>
  );
}

export function StreakCard({ dueCount, onReview }: { dueCount: number; onReview?: (e: MouseEvent) => void }) {
  const streak = useStreak();
  const today = useToday();
  const now = useNow();
  const { headline, detail } = message(streak);

  return (
    <Panel className="p-5" data-testid="streak-card">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:gap-8">
        <div className="flex min-w-0 flex-1 items-start gap-4">
          {/* Wide screens: a big flame beside the text, with the week strip to the right.
              Narrower: the flame joins the count row, so every block starts on one edge. */}
          <FlameMark lit={streak.studiedToday} className="hidden size-12 shrink-0 lg:block" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <FlameMark lit={streak.studiedToday} className="-my-1 -ml-0.5 size-8 shrink-0 lg:hidden" />
              <span className="text-3xl leading-none font-extrabold tracking-tight text-slate-900 tabular-nums dark:text-white" data-testid="streak-count">
                {streak.current}
              </span>
              <span className="text-sm font-medium text-slate-500 dark:text-slate-400">day streak</span>
              <StatusPill streak={streak} now={now} />
            </div>
            <h2 className="mt-2 text-base font-semibold text-slate-900 dark:text-white" data-testid="streak-headline">
              {headline}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{detail}</p>
          </div>
        </div>
        <div className="w-full shrink-0 lg:w-80">
          <WeekStrip streak={streak} today={today} />
        </div>
      </div>

      {(streak.recentFreezes.length > 0 || streak.winBack) && (
        <div className={cn('mt-4 grid gap-3', streak.recentFreezes.length > 0 && streak.winBack && 'lg:grid-cols-2')}>
          <FreezeNotice dates={streak.recentFreezes} />
          {streak.winBack && <WinBackPanel winBack={streak.winBack} today={today} />}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
        <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400" data-testid="freeze-count">
          <Snowflake className="size-4 shrink-0 text-info-600 dark:text-info-400" aria-hidden />
          {streak.freezes > 0
            ? `${pluralize(streak.freezes, 'streak freeze')} ready${streak.freezes >= MAX_FREEZES ? ', the most you can hold' : ''}`
            : `No freezes ready. Earn one at ${streak.nextFreezeAt} days in a row.`}
        </p>
        <div className="flex flex-wrap gap-2">
          {!streak.studiedToday && (
            <Link to={dueCount > 0 ? '/study/flashcards?review=1' : '/sets'} onClick={dueCount > 0 ? onReview : undefined} className={buttonClass('primary', 'sm')}>
              Study now
            </Link>
          )}
          <Link to="/streak" className={buttonClass('secondary', 'sm')} data-testid="view-streak">
            View streak
          </Link>
        </div>
      </div>
    </Panel>
  );
}
