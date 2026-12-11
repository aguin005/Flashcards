import { useEffect, useState } from 'react';

/**
 * The current time, refreshed every `intervalMs`, when the tab comes back
 * into view, on browser history navigation (back, forward, a typed hash), and
 * whenever `resetKey` changes. Pass the location key so a page React keeps
 * mounted across a quick in-app navigation still shows fresh times.
 */
export function useNow(intervalMs = 60_000, resetKey?: unknown): number {
  const [now, setNow] = useState(() => Date.now());
  const [seenKey, setSeenKey] = useState(resetKey);
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setNow(Date.now());
  }
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = window.setInterval(refresh, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('popstate', refresh);
    window.addEventListener('hashchange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('popstate', refresh);
      window.removeEventListener('hashchange', refresh);
    };
  }, [intervalMs]);
  return now;
}
