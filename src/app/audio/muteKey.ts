/**
 * Who answers the M key. The match controller claims it while it is attached (it shows its own HUD
 * notice); everywhere else, including the /play dead-end screens ("Not your battle", "Skirmish
 * ended") that have no controller, AudioBinder toggles the master mute (playtest 6).
 */
let claims = 0;

/** Claim M for a mounted match controller; returns the release (idempotent). */
export function claimMuteKey(): () => void {
  claims++;
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    claims--;
  };
}

export function muteKeyClaimed(): boolean {
  return claims > 0;
}
