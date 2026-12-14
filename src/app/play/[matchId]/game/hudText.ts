/** Small pure HUD wording helpers (no React), shared by HUD components and their checks. */
import { nationOfSeat, type MatchConfig, type PlayerId } from '@/shared/types';

/** "an Airfield", "a Radar Dome": the indefinite article for a structure name. */
export function withArticle(name: string): string {
  return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
}

/**
 * Field orders' final step: how to send the army at the enemy HQ. Touch taps, Simple controls
 * (desktop) clicks the ground, classic controls arm attack-move (G) first.
 */
export function attackOrderText(enemyDirection: string | null, touch: boolean, simple: boolean): string {
  const select = touch ? 'tap ARMY to select your army' : 'select your army (Q)';
  const send = touch ? 'then tap there' : simple ? 'then click there' : 'press G, then click there';
  return `${
    enemyDirection ? `Enemy HQ is to the ${enemyDirection}: ${select}, ${send}.` : `Find the enemy: ${select}, ${send}.`
  } Destroy every enemy building and armed unit to win.`;
}

/**
 * Sidebar order of the structure tiles: the opening a newcomer follows (Field orders), then the rest
 * by cost. Fixed, so tiles never jump around as funds or prerequisites change.
 */
const BUILD_ORDER: readonly string[] = ['power_plant', 'refinery', 'barracks', 'war_factory', 'radar'];
export function byBuildOrder(a: { id: string; cost: number; name: string }, b: { id: string; cost: number; name: string }): number {
  const rank = (id: string) => {
    const i = BUILD_ORDER.indexOf(id);
    return i < 0 ? BUILD_ORDER.length : i;
  };
  return rank(a.id) - rank(b.id) || a.cost - b.cost || a.name.localeCompare(b.name);
}

/**
 * True when another human seat shares this seat's nation (co-op). Without one, a 'nation' message
 * would reach nobody but the sender, so plain Enter goes to everyone instead.
 */
export function hasSquadmates(match: Pick<MatchConfig, 'seats'> | null, me: PlayerId | null): boolean {
  if (!match?.seats || !me) return false;
  const nation = nationOfSeat(match, me);
  return match.seats.some((s) => s.id !== me && s.nationId === nation && s.kind === 'human');
}

/**
 * The connection-lost card's title and line, in player words (playtest 3: no "relay", "grace
 * period" or "roles"). `code` is the relay's last error code, if any.
 */
export function connectionLostCopy(code: string | null): { title: string; body: string } {
  switch (code) {
    case 'REJOIN_FAILED':
      return { title: 'Connection lost', body: 'You were away too long, so the battle went on without you.' };
    case 'SEAT_IN_USE':
      return { title: 'Playing in another tab', body: 'This battle is open in another tab or window. Carry on there.' };
    case 'PROTOCOL_MISMATCH':
    case 'VERSION_MISMATCH':
      return { title: 'Game updated', body: 'A new version of the game is out. Reload the page to keep playing.' };
    default:
      return { title: 'Connection lost', body: 'Your link to the battle dropped and could not be restored in time. The battle went on without you.' };
  }
}
