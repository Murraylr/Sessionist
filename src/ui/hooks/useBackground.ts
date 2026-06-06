/**
 * Hook for calling the background router with loading/error handling.
 * The background replies with a BgEnvelope (see background.ts).
 *
 * `loading` is tracked with an in-flight counter so concurrent calls (e.g. a
 * view that refreshes two lists at once) don't flip it off prematurely. `call`
 * is referentially stable (useCallback with no deps) so it is safe in effect
 * dependency arrays.
 */

import { useCallback, useRef, useState } from 'react';
import type { BgRequest, BgResponse, BgEnvelope } from '@/types/messages';

export function useBackground() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(0);

  const call = useCallback(
    async <T extends BgRequest>(req: T): Promise<BgResponse<T['type']> | null> => {
      inFlight.current += 1;
      setLoading(true);
      try {
        const res = (await chrome.runtime.sendMessage(req)) as BgEnvelope<BgResponse<T['type']>>;
        if (!res?.ok) {
          setError(res?.error ?? 'Unknown error');
          return null;
        }
        setError(null);
        return res.value;
      } catch (e) {
        setError(String(e));
        return null;
      } finally {
        inFlight.current -= 1;
        if (inFlight.current === 0) setLoading(false);
      }
    },
    [],
  );

  return { call, loading, error };
}
