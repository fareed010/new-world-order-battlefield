/** The one way to a World Crisis match: online (server/relay.ts) and against bots alone. */
import { aiSeatIdOf, nationIdOf, type AIDifficultyId, type CountryId, type MatchConfig, type MatchSeat, type PlayerId } from '@/shared/types';
import { COUNTRIES, NEW_BATTLE, isCountryId } from '../countries';
import { BOT_SEAT_ORDER, cabinetRoles } from './chairs';
import type { TheatreDefinition } from './types';

export interface CrisisPerson {
  id: PlayerId;
  name: string;
  countryId: CountryId;
  /** The chairs claimed before the match; 0 = whatever is free. */
  chairs: number;
}

export interface CrisisMatchInput {
  def: TheatreDefinition;
  matchId: string;
  matchSeed: number;
  tickRateHz: number;
  inputDelayTicks: number;
  /** In join order. */
  people: readonly CrisisPerson[];
  /** Ids of empty seats that people can take later, per side. Every match needs new ones: the relay finds a connection by its seat id. */
  vacantIds?: readonly [readonly PlayerId[], readonly PlayerId[]];
  difficulty?: AIDifficultyId;
  contentHash?: string;
  /** FPV drones: as in every new battle, unless somebody measures. */
  drones?: boolean;
}

export function matchConfigFor(input: CrisisMatchInput): MatchConfig {
  const { def, people, vacantIds, difficulty = 'normal', drones = NEW_BATTLE.drones } = input;
  const seats: MatchSeat[] = [];
  const players: MatchConfig['players'] = def.sides.map((side, i) => {
    const nationId = nationIdOf(side.countryId);
    const own = people.filter((p) => p.countryId === side.countryId);
    const roles = cabinetRoles(own.map((p) => p.chairs));
    own.forEach((p, k) => seats.push({ id: p.id, name: p.name, nationId, roles: roles.people[k], order: k, kind: 'human' }));
    vacantIds?.[i].forEach((id, k) => seats.push({ id, name: 'Free seat', nationId, roles: 0, order: own.length + k, kind: 'human', vacant: true }));
    seats.push({ id: aiSeatIdOf(side.countryId), name: 'Bots', nationId, roles: roles.bot, order: BOT_SEAT_ORDER, kind: 'ai' });
    const name = isCountryId(side.countryId) ? COUNTRIES[side.countryId].name : side.countryId;
    return { id: nationId, name, slot: i, countryId: side.countryId, control: own.length > 0 ? ('human' as const) : ('ai' as const), aiDifficulty: difficulty };
  });
  return {
    matchId: input.matchId,
    matchSeed: input.matchSeed,
    tickRateHz: input.tickRateHz,
    inputDelayTicks: input.inputDelayTicks,
    mapId: def.mapId,
    theatre: def.id,
    diplomacy: 'locked',
    spacing: true,
    longGuns: true,
    bigFights: true,
    finalRules: true,
    ...(drones && { drones }),
    players,
    seats,
    ...(input.contentHash === undefined ? {} : { contentHash: input.contentHash }),
  };
}
