import { useEffect, useRef } from 'react';
import { lobbyActions } from '../useLobbyActions';

/** Whoever taps twice meant Ready both times, not the button that has taken its place. */
const HOLD_MS = 700;

/** What a press on the Ready button does, given whether this player is ready. */
export function useReadyPress(ready: boolean): () => void {
  const since = useRef(-Infinity);
  useEffect(() => {
    if (ready) since.current = performance.now();
  }, [ready]);
  return () => {
    if (ready && performance.now() - since.current < HOLD_MS) return;
    lobbyActions.setReady(!ready);
  };
}
