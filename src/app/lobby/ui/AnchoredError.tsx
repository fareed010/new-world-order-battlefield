'use client';

import { useSyncExternalStore } from 'react';
import { relayStore } from '@/lib/relayClient';
import { anchorForAction, placeError } from '../errors';
import { minNations, type CommandSubState } from '../model';
import { useLobbySession } from '../useLobbyActions';
import InlineError from './InlineError';

/**
 * The inline error for one anchor (a control's DOM id): the relay's last error when placeError puts it
 * here, or "No answer from the server" when the action sent from here timed out.
 */
export default function AnchoredError({
  anchor,
  className = '',
  sub,
}: {
  anchor: string;
  className?: string;
  /** The CommandBar's state: its 'blocked' line already names a missing nation (and offers the fix). */
  sub?: CommandSubState;
}) {
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const s = useLobbySession();
  const lobby = snap.lobby ?? s.heldLobby;
  if (snap.lastError) {
    const placed = placeError(snap.lastError, s.last, {
      seatCap: lobby?.settings.maxSeatsPerNation,
      minNations: lobby ? minNations(lobby) : undefined,
      host: !!lobby && lobby.hostId === snap.playerId,
    });
    // One message and one button: the bar's 'blocked' summary already says the same.
    if (placed.anchor === anchor && snap.lastError.code === 'NOT_ENOUGH_NATIONS' && sub === 'blocked') return null;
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
