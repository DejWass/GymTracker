import { useEffect, useState } from 'react';

export type AsyncState<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: T };

/**
 * Runs `load` whenever `key` changes; a newer run always wins over a stale one.
 * `reload` refreshes in place: the data already shown stays until the new answer arrives.
 */
export function useAsync<T>(key: string, load: () => Promise<T>): AsyncState<T> & { reload: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; attempt: number; state: AsyncState<T> } | null>(null);

  useEffect(() => {
    let active = true;
    load().then(
      (data) => active && setResult({ key, attempt, state: { status: 'ready', data } }),
      (error: unknown) => {
        console.error(error);
        if (active) setResult({ key, attempt, state: { status: 'error' } });
      },
    );
    return () => {
      active = false;
    };
    // `load` is intentionally not a dependency: callers pass inline closures keyed by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const current = result?.key === key && result.attempt === attempt;
  const refreshing = result?.key === key && result.attempt !== attempt && result.state.status === 'ready';
  const state: AsyncState<T> = current || refreshing ? result!.state : { status: 'loading' };
  return { ...state, reload: () => setAttempt((n) => n + 1) };
}
