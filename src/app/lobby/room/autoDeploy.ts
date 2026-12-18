/**
 * Quick-play auto-deploy countdown (QuickPlayWait), pure so a check can drive it. Polish loop 68: the
 * countdown keyed on time since waiting began, so once auto-deploy became possible after second 55
 * (uplink back, nation picked, setting turned on) it deployed at once with no countdown. It now counts
 * from when auto-deploy became possible, never earlier than AUTO_AFTER_S into the wait.
 */
export const AUTO_AFTER_S = 45;
export const COUNTDOWN_S = 10;

/** Whether auto-deploy was possible at the last render, and since when (ms) it has been. */
export interface AutoTrack {
  auto: boolean;
  since: number | null;
}

export const AUTO_TRACK_INIT: AutoTrack = { auto: false, since: null };

/** The same object when `auto` did not change; a fresh one (since = now, or null) when it did. */
export function nextAutoTrack(prev: AutoTrack, auto: boolean, now: number): AutoTrack {
  if (auto === prev.auto) return prev;
  return { auto, since: auto ? now : null };
}

/**
 * `counting`: the "Deploying vs AI in N s" banner shows (and deploys at left <= 0). The countdown
 * starts at the later of AUTO_AFTER_S into the wait and the moment auto-deploy became possible, so
 * the player always sees the full COUNTDOWN_S with Keep waiting first.
 */
export function autoCountdown(startMs: number, nowMs: number, track: AutoTrack): { counting: boolean; left: number } {
  if (!track.auto || track.since === null) return { counting: false, left: COUNTDOWN_S };
  const from = Math.max(startMs + AUTO_AFTER_S * 1000, track.since);
  if (nowMs < from) return { counting: false, left: COUNTDOWN_S };
  return { counting: true, left: COUNTDOWN_S - Math.floor((nowMs - from) / 1000) };
}
