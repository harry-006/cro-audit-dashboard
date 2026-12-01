'use client';

import { useCallback, useEffect, useState } from 'react';
import { signInAgain } from './audit-client';

type State<T> = { data?: T; status?: number; failed: boolean };

/**
 * Loads JSON, then loads it again after `delay(data)` milliseconds; null stops.
 * A failed request keeps the last data and tries again.
 */
export function usePoll<T>(url: string, delay: (data: T) => number | null) {
  const [state, setState] = useState<State<T>>({ failed: false });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      let wait: number | null = 3000;
      try {
        const response = await fetch(url, { cache: 'no-store' });
        if (response.status === 404) {
          if (!stopped) setState({ status: 404, failed: true });
          return;
        }
        if (response.status === 401) {
          if (!stopped) signInAgain();
          return;
        }
        if (!response.ok) throw new Error(String(response.status));
        const data = (await response.json()) as T;
        if (stopped) return;
        setState({ data, failed: false });
        wait = delay(data);
      } catch {
        if (stopped) return;
        setState((last) => ({ ...last, failed: true }));
      }
      if (wait !== null) timer = setTimeout(load, wait);
    }
    load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
    // `delay` is a constant function at every call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, retry };
}
