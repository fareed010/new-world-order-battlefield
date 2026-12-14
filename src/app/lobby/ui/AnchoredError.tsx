'use client';

import { useSyncExternalStore } from 'react';
import { relayStore } from '@/lib/relayClient';
import { anchorForAction, placeError } from '../errors';
import { minNations } from '../model';
import { useLobbySession } from '../useLobbyActions';
import InlineError from './InlineError';

/**
 * The inline error for one anchor (a control's DOM id): the relay's last error when placeError puts it
 * here, or "No answer from the server" when the action sent from here timed out.
 */
export default function AnchoredError({ anchor, className = '' }: { anchor: string; className?: string }) {
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const s = useLobbySession();
  const lobby = snap.lobby ?? s.heldLobby;
  if (snap.lastError) {
    const placed = placeError(snap.lastError, s.last, {
      seatCap: lobby?.settings.maxSeatsPerNation,
      minNations: lobby ? minNations(lobby) : undefined,
    });
    if (placed.anchor === anchor)
      return (
        <div className={className}>
          <InlineError id={`err-${anchor}`} title={placed.copy.title} tone={placed.copy.tone}>
            {placed.copy.body}
          </InlineError>
        </div>
      );
  }
  if (s.timedOut && anchorForAction(s.timedOut) === anchor)
    return (
      <div className={className}>
        <InlineError id={`err-${anchor}`} tone="warning">
          No answer from the server. Try again.
        </InlineError>
      </div>
    );
  return null;
}
