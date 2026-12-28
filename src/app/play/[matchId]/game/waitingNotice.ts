/**
 * Text of the lockstep "waiting for…" banner (pure, UI only). The relay holds the match while a seat
 * has not submitted the current tick; it drops a silent (frozen) seat after its stall timeout and then
 * holds the dropped seat for a disconnect grace before the battle goes on without it. The banner says
 * how long the battle has been held and what happens next, so a stall never looks like a hang.
 * Playtest 8: the stall countdown ran to 'dropped in 1s' and a fresh 15 s grace countdown followed,
 * so it promised play at 0 that never came. A silent seat's countdown now runs to the end of the
 * grace that follows the drop: one countdown that ends when the battle goes on.
 */
import { DISCONNECT_GRACE_MS } from '@/shared/types';

export interface WaitingNoticeInput {
  /** Names of the waited-on players (empty: the relay has not named them yet). */
  names: readonly string[];
  /** Seconds the battle has been held (local clock), or null when unknown. */
  elapsedS: number | null;
  /** Seconds until the relay drops a silent seat (stall timeout), or null when not on that timer. */
  stallS: number | null;
  /** Seconds left of a dropped seat's disconnect grace, or null when no waited-on seat is in it. */
  graceS: number | null;
  /** Every waited-on player reconnected and is replaying the match to catch up (not frozen). */
  catchingUp?: boolean;
  /** Seconds of disconnect grace a stall-dropped seat gets before the battle goes on (relay default). */
  dropGraceS?: number;
  /** This player reconnected and is the one replaying to catch up (see HudSnapshot.waitingSelfCatchingUp). */
  selfCatchingUp?: boolean;
}

export interface WaitingNotice {
  title: string;
  detail: string | null;
}

export function waitingNotice({ names, elapsedS, stallS, graceS, catchingUp = false, dropGraceS = Math.round(DISCONNECT_GRACE_MS / 1000), selfCatchingUp = false }: WaitingNoticeInput): WaitingNotice {
  const held = elapsedS !== null && elapsedS >= 1 ? ` · ${Math.floor(elapsedS)}s` : '';
  // Playtest 10: the player who is behind (back from a freeze or drop, replaying its gap) is told so,
  // not 'Waiting for commanders…', which read as if the other side lagged.
  if (names.length === 0 && selfCatchingUp) return { title: 'Catching up…', detail: 'Replaying what happened while you were away' };
  // No names yet: the relay names the waited-on seats after about 1 s. A short stall before that is
  // almost always a slow or hidden player, so the wording blames no one (playtest 9: "Waiting for
  // server…" blamed the relay for a frozen opponent). A lost uplink has its own reconnecting banner.
  if (names.length === 0) return { title: `Waiting for commanders…${held}`, detail: null };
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
    return { title, detail: `Not responding · the battle goes on in ${stallS + dropGraceS}s if they don't return` };
  }
  return { title, detail: null };
}

/** Pages build their battlefields while the war begins, and answer late then: nobody's line is slow because of that. */
const SETTLING_S = 15;
const SETTLED_MS = 5_000;

/** Whether a line may be called slow yet. `shownForMs`: how long this page has shown the battlefield, null = not yet. */
export function tellsSlowLine(shownForMs: number | null, warSeconds: number): boolean {
  return shownForMs !== null && shownForMs >= SETTLED_MS && warSeconds >= SETTLING_S;
}

/** The match keeps moving, but slower than real time: whose line it is. */
export function slowNotice(slow: { name: string; own: boolean } | null): string | null {
  if (!slow) return null;
  return slow.own ? 'Your connection is slow · the battle runs slower for everyone' : `Slow connection: ${slow.name} · the battle runs slower`;
}

/** A lockstep stall shows the banner only once it has lasted this long (short catch-up hiccups stay invisible)... */
export const STALL_BANNER_SHOW_MS = 1200;
/** ...or once the relay names a waited-on seat; once shown, it stays up at least this long (no blinking). */
export const STALL_BANNER_HOLD_MS = 1500;

export interface StallBanner {
  visible: boolean;
  /** performance.now() before which a shown banner is not taken down. */
  holdUntilMs: number;
}

/**
 * The waiting banner's next state (polish loop 47: a peer's hidden tab made it blink on and off).
 * `stalledForMs`: how long this client has had no tick to step (null: ticks are flowing). `named`: the
 * relay's WAITING names a seat other than this one.
 */
export function nextStallBanner(prev: StallBanner, stalledForMs: number | null, named: boolean, nowMs: number): StallBanner {
  if (stalledForMs !== null && (stalledForMs > STALL_BANNER_SHOW_MS || named)) {
    return prev.visible ? prev : { visible: true, holdUntilMs: nowMs + STALL_BANNER_HOLD_MS };
  }
  if (prev.visible && nowMs < prev.holdUntilMs) return prev;
  return { visible: false, holdUntilMs: 0 };
}

/**
 * The status line for seats the relay parked while the battle goes on (playtest 11: after 'Continue
 * without them' only a fading chat line said they could come back, then the win landed out of nowhere).
 * One line for every parked seat, the shortest window first; null when none.
 */
/**
 * Whether a parked seat's nation forfeits when its hold runs out: no other seat of that nation is still
 * in play (active in the sim and not parked too). Polish loop 56: the match-start roster counted a
 * squadmate who had already left, so the notice said 'their seat is released' and the nation forfeited.
 */
export function parkedSeatForfeits(
  seats: readonly { id: string; active: boolean; nationIndex: number }[],
  players: readonly { id: string }[],
  nationId: string,
  seatId: string,
  parkedIds: readonly string[],
): boolean {
  return !seats.some((o) => o.active && players[o.nationIndex]?.id === nationId && o.id !== seatId && !parkedIds.includes(o.id));
}

export interface ParkedSeat {
  name: string;
  secondsLeft: number;
  forfeits: boolean;
  /** World Crisis: "President of Iran", which a bot has meanwhile. */
  post?: string;
  /** He plays for the other side. */
  foe?: boolean;
}

export function parkedNotice(seats: readonly ParkedSeat[]): string | null {
  if (seats.length === 0) return null;
  // The war goes on with a bot in his place. When an enemy comes back is his own affair.
  if (seats.every((s) => s.post !== undefined))
    return seats.map((s) => `${s.name} (${s.post}) lost contact, a bot has the chair${s.foe || s.secondsLeft <= 0 ? '' : ` · can come back for ${s.secondsLeft}s`}`).join('. ');
  const sorted = [...seats].sort((a, b) => a.secondsLeft - b.secondsLeft);
  const who = sorted.map((s) => s.name).join(', ');
  const left = sorted[0].secondsLeft;
  // A seat whose squadmates fight on only loses its seat; the last seat of a nation forfeits it.
  const then = seats.some((s) => s.forfeits) ? 'they forfeit' : 'their seat is released';
  return left > 0 ? `${who} out of contact · can rejoin for ${left}s, then ${then}` : `${who} did not return · ${then}`;
}
