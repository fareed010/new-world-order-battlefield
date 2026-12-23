import { getCountry } from '@/config/countries';
import type { MatchConfig } from '@/shared/types';

/** Who fights whom, in one line: "United States vs Iran". Allies are not told apart, so a battle of many counts nations. */
export function matchup(players: MatchConfig['players'], me: string): string {
  const mine = players.find((p) => p.id === me) ?? players[0];
  if (!mine) return '';
  const others = players.filter((p) => p !== mine);
  const name = getCountry(mine.countryId).name;
  if (others.length === 0) return name;
  return others.length === 1 ? `${name} vs ${getCountry(others[0].countryId).name}` : `${name}, battle of ${players.length} nations`;
}
