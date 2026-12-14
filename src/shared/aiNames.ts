/**
 * Display names for AI nations (relay rooms and skirmish), shared by the client and the relay.
 * A call sign that fits the military look plus the difficulty, e.g. "Bastion · Easy AI" (playtest 4:
 * "AI 1 (easy)" read like a debug label in toasts, Nations and Diplomacy). Names are display only:
 * they never enter the simulation hash.
 */
const CALL_SIGNS = ['Bastion', 'Ironside', 'Rampart', 'Sentinel', 'Warden', 'Citadel', 'Vanguard', 'Bulwark'] as const;

/** `n`: 1-based AI counter (or slot) in the match. Partners say so, since they start on the player's side. */
export function aiDisplayName(n: number, difficulty: string, partner = false): string {
  const i = Math.max(0, Math.floor(n) - 1);
  const sign = CALL_SIGNS[i % CALL_SIGNS.length] + (i >= CALL_SIGNS.length ? ` ${Math.floor(i / CALL_SIGNS.length) + 1}` : '');
  const level = difficulty ? difficulty[0].toUpperCase() + difficulty.slice(1) : '';
  return `${sign} · ${level ? `${level} ` : ''}${partner ? 'partner AI' : 'AI'}`;
}
