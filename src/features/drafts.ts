import { useCallback, useState } from 'react';

/**
 * In-memory form drafts: what the user typed survives leaving the screen
 * temporarily (or a failed save) until it is saved or discarded. Drafts hold
 * captured page blobs too, so they are deliberately not written to storage.
 */
const drafts = new Map<string, unknown>();

export function useDraft<T>(key: string, initial: () => T): [T, (patch: Partial<T> | ((s: T) => T)) => void, () => void] {
  const [state, setState] = useState<T>(() => (drafts.has(key) ? (drafts.get(key) as T) : initial()));
  const update = useCallback(
    (patch: Partial<T> | ((s: T) => T)) => {
      setState((s) => {
        const next = typeof patch === 'function' ? (patch as (s: T) => T)(s) : { ...s, ...patch };
        drafts.set(key, next);
        return next;
      });
    },
    [key],
  );
  const clear = useCallback(() => {
    drafts.delete(key);
  }, [key]);
  return [state, update, clear];
}

export function hasDraft(key: string) {
  return drafts.has(key);
}
