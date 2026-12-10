import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, RotateCcw, Snowflake } from 'lucide-react';
import { MILESTONES, nextMilestone, WIN_BACK_DAYS } from '../../lib/streak';
import { LS_PREFIX, readJSON, writeJSON } from '../../lib/storage';
import { addDays, dayKey, pluralize } from '../../lib/utils';
import { Button, buttonClass } from '../../components/ui/Button';
import { ProgressBar } from '../../components/ui/primitives';
import { FlameMark, WeekStrip } from './StreakParts';
import { useStreak, useToday } from './useStreak';

/** The day the celebration was last shown, so it appears once per day. */
export const CELEBRATED_KEY = `${LS_PREFIX}streak-celebrated`;

/**
 * Shown over a study mode's results screen the first time today's study
 * extends the streak.
 */
export function StreakCelebration() {
  const streak = useStreak();
  const today = useToday();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const key = dayKey(today);

  useEffect(() => {
    if (!streak.studiedToday || readJSON<string | null>(CELEBRATED_KEY, null) === key) return;
    writeJSON(CELEBRATED_KEY, key);
    setOpen(true);
  }, [streak.studiedToday, key]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const close = () => setOpen(false);
  const { current } = streak;
  const wonBack = streak.days.get(dayKey(addDays(today, -WIN_BACK_DAYS))) === 'restored';
  const milestone = (MILESTONES as readonly number[]).includes(current);
  const next = nextMilestone(current);
  const offer = streak.winBack;
  const message = wonBack
    ? 'You won your streak back. Keep it going tomorrow.'
    : offer
      ? offer.days.some((d) => d.date === today && !d.met)
        ? `Reach your daily goal of ${pluralize(offer.goal, 'card')} today and tomorrow to win back your ${offer.lostLength}-day streak.`
        : `Meet your daily goal again tomorrow to win back your ${offer.lostLength}-day streak.`
      : current === 1
      ? 'Your streak starts today. Come back tomorrow to make it 2.'
      : `Come back tomorrow to make it ${current + 1}.`;

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      data-testid="streak-celebration"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-3xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/50 backdrop:backdrop-blur-[2px] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      {open && (
        <div className="flex max-h-[90dvh] flex-col overflow-y-auto px-5 pt-6 pb-5 text-center">
          <FlameMark lit className="mx-auto size-20 animate-flame-in [transform-origin:50%_90%]" />
          <h2 id={titleId} className="mt-2 flex animate-rise-in flex-col items-center">
            <span className="text-6xl leading-none font-extrabold tracking-tight text-orange-600 tabular-nums dark:text-orange-400" data-testid="celebration-count">
              {current}
            </span>
            <span className="mt-1.5 text-xl font-bold">day streak</span>
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{message}</p>

          {(milestone || streak.freezeEarnedToday) && (
            <ul className="mt-4 space-y-2 text-left">
              {milestone && (
                <li className="flex items-center gap-3 rounded-xl bg-orange-50 px-3 py-2.5 text-sm font-medium text-orange-900 dark:bg-orange-500/10 dark:text-orange-100">
                  <Award className="size-5 shrink-0 text-orange-600 dark:text-orange-400" aria-hidden />
                  You reached the {current}-day milestone
                </li>
              )}
              {streak.freezeEarnedToday && (
                <li className="flex items-center gap-3 rounded-xl bg-sky-50 px-3 py-2.5 text-sm font-medium text-sky-900 dark:bg-sky-500/10 dark:text-sky-100">
                  <Snowflake className="size-5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden />
                  You earned a streak freeze
                </li>
              )}
            </ul>
          )}
          {wonBack && (
            <p className="mt-4 flex items-center justify-center gap-2 text-sm font-medium text-brand-800 dark:text-brand-200">
              <RotateCcw className="size-4" aria-hidden /> Streak won back
            </p>
          )}

          <div className="mt-5 rounded-2xl border border-slate-200 p-3 dark:border-slate-700">
            <WeekStrip streak={streak} today={today} animateToday />
          </div>

          {next && (
            <div className="mt-3 rounded-2xl border border-slate-200 p-3 text-left dark:border-slate-700">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2 font-medium">
                  <Award className="size-4 text-brand-600 dark:text-brand-400" aria-hidden />
                  {pluralize(next - current, 'day')} to the {next}-day milestone
                </span>
                <span className="text-slate-500 tabular-nums dark:text-slate-400">
                  {current}/{next}
                </span>
              </div>
              <ProgressBar value={current / next} size="sm" className="mt-2" label={`Progress to ${next} days`} />
            </div>
          )}

          <div className="mt-5 grid gap-2">
            <Button size="lg" onClick={close} autoFocus data-testid="celebration-continue">
              Continue
            </Button>
            <Link to="/streak" className={buttonClass('ghost', 'lg')}>
              See streak calendar
            </Link>
          </div>
        </div>
      )}
    </dialog>
  );
}
