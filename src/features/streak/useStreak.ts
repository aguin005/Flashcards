import { useEffect, useMemo, useState } from 'react';
import { useAppData } from '../../state/AppData';
import { usePrefs } from '../../lib/storage';
import { computeStreak, msUntilMidnight, type StreakState } from '../../lib/streak';
import { startOfDay } from '../../lib/utils';

/** Start of today. Updates at midnight and when the tab comes back into view. */
export function useToday(): number {
  const [today, setToday] = useState(() => startOfDay(Date.now()));
  useEffect(() => {
    const refresh = () => setToday(startOfDay(Date.now()));
    const timer = window.setTimeout(refresh, msUntilMidnight() + 50);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [today]);
  return today;
}

/** The current time, refreshed every `intervalMs`. */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function useStreak(): StreakState {
  const { sessions } = useAppData();
  const { dailyGoal } = usePrefs();
  const today = useToday();
  return useMemo(() => computeStreak(sessions, dailyGoal, Math.max(Date.now(), today)), [sessions, dailyGoal, today]);
}
