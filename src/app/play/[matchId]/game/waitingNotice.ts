/**
 * Text of the lockstep "waiting for…" banner (pure, UI only). The relay holds the match while a seat
 * has not submitted the current tick; it drops a silent (frozen) seat after its stall timeout and then
 * holds the dropped seat for a disconnect grace before the battle goes on without it. The banner says
 * how long the battle has been held and what happens next, so a stall never looks like a hang.
 */
export interface WaitingNoticeInput {
  /** Names of the waited-on players (empty: waiting on the relay itself). */
  names: readonly string[];
  /** Seconds the battle has been held (local clock), or null when unknown. */
  elapsedS: number | null;
  /** Seconds until the relay drops a silent seat (stall timeout), or null when not on that timer. */
  stallS: number | null;
  /** Seconds left of a dropped seat's disconnect grace, or null when no waited-on seat is in it. */
  graceS: number | null;
  /** Every waited-on player reconnected and is replaying the match to catch up (not frozen). */
  catchingUp?: boolean;
}

export interface WaitingNotice {
  title: string;
  detail: string | null;
}

export function waitingNotice({ names, elapsedS, stallS, graceS, catchingUp = false }: WaitingNoticeInput): WaitingNotice {
  const held = elapsedS !== null && elapsedS >= 1 ? ` · ${Math.floor(elapsedS)}s` : '';
  if (names.length === 0) return { title: `Waiting for server…${held}`, detail: null };
  const who = names.join(', ');
  // Reconnected and replaying (a reload): say so, never "Not responding" (playtest 6).
  if (catchingUp && graceS === null && stallS === null)
    return { title: `${who} ${names.length > 1 ? 'are' : 'is'} catching up…${held}`, detail: 'Reconnected · replaying the battle to rejoin' };
  const title = `Waiting for ${who}…${held}`;
  if (graceS !== null) {
    return {
      title,
      detail: graceS > 0 ? `Connection lost · the battle goes on in ${graceS}s if they don't return` : 'Releasing their seat…',
    };
  }
  if (stallS !== null) {
    return { title, detail: stallS > 0 ? `Not responding · dropped in ${stallS}s if they don't respond` : 'Dropping them…' };
  }
  return { title, detail: null };
}
