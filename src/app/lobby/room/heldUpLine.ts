/** The countdown of a quick-play room that waits for somebody who is not ready (relay: HELD_UP_MS). Pure, so that a check can read it. */
import type { LobbyPlayer, LobbyState } from '@/shared/types';
import type { RelaySnapshot } from '@/lib/relayClient';

export interface HeldUpLine {
  /** What the line says before the seconds, for example 'Ready up, or the others start without you in'. */
  text: string;
  seconds: number;
  /** The reader is the one they wait for. */
  mine: boolean;
}

export function heldUpLine(heldUp: RelaySnapshot['heldUp'], lobby: LobbyState, self: LobbyPlayer, now: number): HeldUpLine | null {
  const seconds = (untilMs: number) => Math.max(0, Math.ceil((untilMs - now) / 1000));
  const mine = heldUp.find((h) => h.id === self.id);
  if (mine) return { text: 'The others are ready. Press Ready, or they go on without you in', seconds: seconds(mine.untilMs), mine: true };
  const next = [...heldUp].sort((a, b) => a.untilMs - b.untilMs)[0];
  if (!next) return null;
  const name = lobby.players.find((p) => p.id === next.id)?.name ?? 'the last commander';
  return { text: `Waiting for ${name}. The room goes on without them in`, seconds: seconds(next.untilMs), mine: false };
}
