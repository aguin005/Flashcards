import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck, CircleX, RotateCcw, Trophy } from 'lucide-react';
import type { DirectionPref, StudyCard } from '../../types';
import { useAppData } from '../../state/AppData';
import { isDifficult } from '../../lib/spaced-repetition';
import { cn, pluralize } from '../../lib/utils';
import { reducedMotion, spring } from '../../lib/motion';
import { Button, buttonClass } from '../../components/ui/Button';
import { Panel, ProgressBar, Roll, Segmented } from '../../components/ui/primitives';
import { StreakCelebration } from '../streak/StreakCelebration';

export type CardPool = 'all' | 'difficult';

/** Cards matching the chosen pool. Difficult = starred or currently in the Learning box. */
export function useCardPool(cards: StudyCard[], pool: CardPool): StudyCard[] {
  const { progress, sets } = useAppData();
  return useMemo(() => {
    if (pool === 'all') return cards;
    const starred = new Set(sets.flatMap((s) => s.cards.filter((c) => c.starred).map((c) => c.id)));
    return cards.filter((c) => isDifficult(progress[c.id], starred.has(c.id)));
  }, [cards, pool, progress, sets]);
}

/** Starts every new step (a question, the results) at the top of the page, also after scrolling down a long one. */
export function useStartAtTop(step: string) {
  useLayoutEffect(() => {
    window.scrollTo(0, 0); // in braces: newer browsers return a promise, which React would take for a clean-up
  }, [step]);
}

export function SetupRow({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}</div>
        {hint && <div className="text-xs text-slate-500 dark:text-slate-400">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

export function PoolPicker({
  value,
  onChange,
  allCount,
  difficultCount,
}: {
  value: CardPool;
  onChange: (v: CardPool) => void;
  allCount: number;
  difficultCount: number;
}) {
  return (
    <SetupRow label="Cards" hint="Difficult cards are starred or recently missed.">
      <Segmented<CardPool>
        label="Cards to study"
        value={value}
        onChange={(v) => (v === 'difficult' && difficultCount === 0 ? undefined : onChange(v))}
        options={[
          { value: 'all', label: `All (${allCount})` },
          { value: 'difficult', label: `Difficult (${difficultCount})` },
        ]}
      />
    </SetupRow>
  );
}

export function DirectionPicker({
  value,
  onChange,
  hint,
}: {
  value: DirectionPref;
  onChange: (v: DirectionPref) => void;
  hint: string;
}) {
  return (
    <SetupRow label="Answer with" hint={hint}>
      <Segmented<DirectionPref>
        label="Answer with"
        value={value}
        onChange={onChange}
        options={[
          { value: 'definition-to-term', label: 'Term' },
          { value: 'term-to-definition', label: 'Definition' },
          { value: 'mixed', label: 'Mixed' },
        ]}
      />
    </SetupRow>
  );
}

export function CountPicker({ value, onChange, max }: { value: number; onChange: (n: number) => void; max: number }) {
  const presets = [5, 10, 20].filter((n) => n < max);
  // What is typed so far, so the box can be emptied to type another number.
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <SetupRow label="Number of questions">
      <div className="flex items-center gap-2">
        <Segmented<string>
          label="Number of questions"
          className="min-w-0 flex-1"
          value={String(Math.min(value, max))}
          onChange={(v) => onChange(Number(v))}
          options={[...presets.map((n) => ({ value: String(n), label: String(n) })), { value: String(max), label: 'All' }]}
        />
        <input
          type="number"
          min={1}
          max={max}
          value={typed ?? Math.min(value, max)}
          aria-label="Custom number of questions"
          onBlur={() => setTyped(null)}
          onChange={(e) => {
            setTyped(e.target.value);
            const n = parseInt(e.target.value, 10);
            if (Number.isFinite(n)) onChange(Math.max(1, Math.min(max, n)));
          }}
          className="h-10 w-16 rounded-lg border border-slate-200 bg-white px-2 text-base sm:h-9 sm:text-sm dark:border-slate-700 dark:bg-slate-900"
        />
      </div>
    </SetupRow>
  );
}

export interface MissedItem {
  id: string;
  prompt: string;
  promptLabel: string;
  given: string;
  correct: string;
}

export function ResultsPanel({
  correct,
  total,
  missed,
  onRetryMissed,
  onNew,
  backTo,
  extra,
}: {
  correct: number;
  total: number;
  missed: MissedItem[];
  onRetryMissed: () => void;
  onNew: () => void;
  backTo: string;
  extra?: ReactNode;
}) {
  // 100% only when nothing was missed: 199 of 200 rounds up to it.
  const pct = correct === total && total ? 100 : Math.min(99, Math.round((correct / Math.max(1, total)) * 100));
  const message =
    pct === 100 ? 'Perfect score!' : pct >= 80 ? 'Great work!' : pct >= 60 ? 'Good progress.' : 'Keep practicing. Retry the ones you missed.';
  return (
    <div className="space-y-6" data-testid="results">
      <StreakCelebration />
      <Panel className="animate-pop p-6 text-center sm:p-10">
        <div className="mx-auto mb-3 flex size-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
          <Trophy className="size-7" aria-hidden />
        </div>
        <p className="text-5xl font-semibold tracking-tight text-slate-900 tabular-nums dark:text-white" data-testid="score-percent">
          {pct}%
        </p>
        <p className="mt-2 text-slate-600 dark:text-slate-400" data-testid="score">
          {correct} of {total} correct · {message}
        </p>
        {extra}
        <div className="mt-8 flex flex-col justify-center gap-2 sm:flex-row">
          {missed.length > 0 && (
            <Button onClick={onRetryMissed} icon={<RotateCcw className="size-4" />}>
              Retry {pluralize(missed.length, 'missed question')}
            </Button>
          )}
          <Button variant={missed.length ? 'secondary' : 'primary'} onClick={onNew}>
            New round
          </Button>
          <Link to={backTo} className={buttonClass('ghost')}>
            Done
          </Link>
        </div>
      </Panel>

      {missed.length > 0 && (
        <section aria-labelledby="missed-heading">
          <h2 id="missed-heading" className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
            Missed questions
          </h2>
          <Panel className="divide-y divide-slate-100 dark:divide-slate-800">
            {missed.map((m) => (
              <div key={m.id} className="p-4" data-testid="missed-item">
                <p className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400 uppercase">{m.promptLabel}</p>
                <p dir="auto" className="mt-1 font-medium break-words whitespace-pre-line text-slate-900 dark:text-white">
                  {m.prompt}
                </p>
                <p className="mt-2 flex items-start gap-2 text-sm text-danger-700 dark:text-danger-300">
                  <CircleX className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span className="min-w-0 break-words whitespace-pre-line">
                    <span className="sr-only">Your answer: </span>
                    {m.given || <em>No answer</em>}
                  </span>
                </p>
                <p className="mt-1 flex items-start gap-2 text-sm text-success-700 dark:text-success-300">
                  <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span className="min-w-0 break-words whitespace-pre-line">
                    <span className="sr-only">Correct answer: </span>
                    {m.correct}
                  </span>
                </p>
              </div>
            ))}
          </Panel>
        </section>
      )}
    </div>
  );
}

/**
 * The row with the button for the next question. On phones it floats at the bottom edge while the answer
 * is too long for the screen, with a soft fade behind it, so going on never needs a scroll first.
 */
export function NextBar({ ready, children }: { ready: boolean; children: ReactNode }) {
  const end = useRef<HTMLDivElement>(null);
  const [floating, setFloating] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => setFloating(!e.isIntersecting && e.boundingClientRect.top > 0));
    watch.observe(end.current!);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    // If the answer ends just below the edge, the page moves up that little bit by itself. A finger stops it.
    const below = ready ? end.current!.getBoundingClientRect().bottom + 16 - window.innerHeight : 0;
    if (below <= 0 || below > 180) return;
    const y = window.scrollY;
    if (reducedMotion()) {
      window.scrollTo(0, y + below); // not returned: in new browsers it is a promise, and React would call it
      return;
    }
    const { stop } = spring(y, y + below, 0, (to) => window.scrollTo(0, to));
    const inputs = ['pointerdown', 'wheel', 'keydown'];
    inputs.forEach((type) => window.addEventListener(type, stop, { passive: true }));
    return () => {
      stop();
      inputs.forEach((type) => window.removeEventListener(type, stop));
    };
  }, [ready]);
  return (
    <>
      <div className="next-bar mt-4 flex items-center justify-between gap-3" data-ready={ready || undefined} data-floating={floating || undefined}>
        {children}
      </div>
      <div ref={end} className="h-px" aria-hidden />
    </>
  );
}

export function QuestionHeader({
  index,
  total,
  correct,
  answered,
  label,
}: {
  index: number;
  total: number;
  correct: number;
  answered: number;
  label?: string;
}) {
  return (
    <div className="mb-5">
      <div className="mb-2 flex items-center justify-between text-sm">
        <span className="font-medium text-slate-700 tabular-nums dark:text-slate-300" data-testid="question-progress">
          {label ? `${label} · ` : ''}Question {index + 1} of {total}
        </span>
        <span className="text-slate-500 tabular-nums dark:text-slate-400">
          <Roll value={correct} /> / {answered} correct
        </span>
      </div>
      {total > 30 ? (
        <ProgressBar value={answered / total} size="sm" label="Quiz progress" />
      ) : (
        <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
          {Array.from({ length: total }, (_, i) => (
            <div key={i} className="h-full flex-1 bg-slate-200 dark:bg-slate-800">
              <div className={cn('h-full origin-left bg-brand-500 transition-transform duration-300 ease-out', i >= answered && 'scale-x-0')} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
