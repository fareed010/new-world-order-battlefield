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

/**
 * The letter a hotkey press stands for (lower case), else null. The printed Latin letter when there is
 * one (QWERTZ / AZERTY keep their labels), else the physical key (ev.code KeyA..KeyZ), so Cyrillic and
 * other non-Latin layouts still reach every letter hotkey (polish loop 38; uncased scripts such as
 * Persian too since polish loop 53).
 */
export function letterKey(ev: { key: string; code: string }): string | null {
  if (ev.key.length === 1 && /^[a-z]$/i.test(ev.key)) return ev.key.toLowerCase();
  // Any letter, cased (Cyrillic, Greek) or not (Persian, Arabic, Hebrew; polish loop 53).
  if (/^\p{L}$/u.test(ev.key)) {
    const m = /^Key([A-Z])$/.exec(ev.code);
    if (m) return m[1].toLowerCase();
  }
  return null;
}
