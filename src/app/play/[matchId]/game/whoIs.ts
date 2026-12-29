import type { PlayerId } from '@/shared/types';
import type { PlayerState } from '@/engine/types';
import { splitAiName } from '@/shared/aiNames';

interface Named {
  id: PlayerId;
  /** What a person called himself, or a bot's 'Bastion · Recruit AI'. */
  name: string;
  countryName: string;
}

const callSign = (p: Named): string => splitAiName(p.name).callSign;

/** The nation: 'Iran', or 'Iran (Bastion)' while somebody else, the player himself included, leads Iran as well. */
export function nationCalled(players: readonly Named[], id: PlayerId): string {
  const p = players.find((x) => x.id === id);
  if (!p) return id;
  return players.some((x) => x.id !== id && x.countryName === p.countryName) ? `${p.countryName} (${callSign(p)})` : p.countryName;
}

/** Whoever leads it, as a line in a battle names him: a bot by its nation, a person by his own name, with the nation where two share that name. */
export function whoIs(players: readonly Named[], id: PlayerId): string {
  const p = players.find((x) => x.id === id);
  if (!p) return id;
  if (splitAiName(p.name).level !== null) return nationCalled(players, id);
  return players.some((x) => x.id !== id && x.name === p.name) ? `${p.name} (${p.countryName})` : p.name;
}

/** The players of a match, for the two above. */
export const named = (players: readonly PlayerState[]): Named[] => players.map((p) => ({ id: p.id, name: p.name, countryName: p.techTree.country.name }));
