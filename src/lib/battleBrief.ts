/**
 * What a player reads from the press until a battle is there: where, who fights whom, what wins, and one tip. Made from the
 * battle's own setup alone, so that the menu, the change of pages and the battle's loading screen say the same words.
 */
import { CAMPAIGN } from '@/config/campaign';
import { graphics } from '@/app/play/[matchId]/game/graphics';
import { getCountry } from '@/config/countries';
import { leadUnitOf } from '@/config/leadUnits';
import { getMapCatalogEntry, isMapId } from '@/config/maps/catalog';
import { CHAIR_ORDER, CHAIR_TITLES } from '@/config/theatre/chairs';
import { nationOfSeat, type MatchConfig, type PlayerId } from '@/shared/types';
import { CHAIR_LINES } from './crisis';
import { loadMatchSession } from './relayClient';
import { loadSkirmish, startingAllies } from './skirmish';

export interface BattleBrief {
  mapId: string;
  to: string;
  who: string;
  wins: string;
  tip: string;
}
type Nation = MatchConfig['players'][number];

/** More nations than this are counted instead of named. */
const MOST_NAMED = 4;
/** So many people of one nation are named. */
const MOST_PEOPLE = 2;

/** What a hand can do in 3D, with keys and by touch. The flat map has no wheel to take and no Earth. */
const TIPS_BY_KEYS = ['Press V to drive any of your units yourself.', 'Press Space to see the largest fight.', 'Zoom all the way out to see the whole Earth.'];
const TIPS_BY_TOUCH = ['Pick a unit and take the wheel: you can drive any of them yourself.', 'Pinch all the way out to see the whole Earth.'];
const TIPS = ['Missile troops hurt tanks. Riflemen stop infantry.', 'Put up a Gun Turret early: the first raid comes within minutes.', 'Bring tanks and artillery together, and go in with everyone at once.'];

/** Who fights whom, in one line. With other people in the battle every side has their names. */
export function matchup(config: Pick<MatchConfig, 'players' | 'seats' | 'diplomacy'>, seatId: PlayerId): string {
  const { players, seats = [] } = config;
  const mine = players.find((p) => p.id === nationOfSeat(config, seatId)) ?? players[0];
  if (!mine) return '';
  const people = seats.filter((s) => s.kind === 'human' && !s.vacant);
  const named = people.some((s) => s.id !== seatId);
  const say = (p: Nation): string => {
    const name = getCountry(p.countryId).name;
    const who = named ? people.filter((s) => s.nationId === p.id).map((s) => s.name) : [];
    if (who.length === 0) return name;
    return `${name} ${who.slice(0, MOST_PEOPLE).join(', ')}${who.length > MOST_PEOPLE ? ` +${who.length - MOST_PEOPLE}` : ''}`;
  };
  if (players.length > MOST_NAMED) return `${say(mine)}, battle of ${players.length} nations`;
  const allies = startingAllies(config, mine.id);
  const others = players.filter((p) => p !== mine && !allies.has(p.id));
  const ours = [mine, ...players.filter((p) => allies.has(p.id))].map(say).join(' & ');
  return others.length === 0 ? ours : `${ours} vs ${others.map(say).join(', ')}`;
}

function crisisOrder(config: MatchConfig, seatId: PlayerId): Pick<BattleBrief, 'wins' | 'tip'> {
  const roles = config.seats?.find((s) => s.id === seatId)?.roles ?? 0;
  const chair = CHAIR_ORDER.find((c) => (roles & c) !== 0) ?? CHAIR_ORDER[0];
  return { wins: 'Break the other side’s will to fight', tip: `${CHAIR_TITLES[chair]}: ${CHAIR_LINES[chair].first}` };
}

export function battleBrief(config: MatchConfig, seatId: PlayerId, { operation, hands }: { /** Of the campaign. */ operation?: string; hands: 'keys' | 'touch' | 'flat' }): BattleBrief {
  const place = { mapId: config.mapId, to: isMapId(config.mapId) ? getMapCatalogEntry(config.mapId).name : 'Battlefield', who: matchup(config, seatId) };
  if (config.theatre) return { ...place, ...crisisOrder(config, seatId) };
  const nation = config.players.find((p) => p.id === nationOfSeat(config, seatId));
  const plan = leadUnitOf(nation?.countryId, config)?.plan;
  const tips = [...(plan ? [plan] : []), ...(hands === 'flat' ? [] : hands === 'touch' ? TIPS_BY_TOUCH : TIPS_BY_KEYS), ...TIPS];
  return {
    ...place,
    wins: CAMPAIGN.find((op) => op.id === operation)?.objective ?? 'Destroy every enemy building',
    tip: tips[config.matchSeed % tips.length],
  };
}

/** Of the battle with this id, as this tab keeps it; null when it does not know it. */
export function briefOf(matchId: string): BattleBrief | null {
  const alone = loadSkirmish(matchId);
  const kept = alone ?? loadMatchSession(matchId);
  const hands = graphics.get() === '2d' ? 'flat' : window.matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
  return kept && battleBrief(kept.config, kept.playerId, { operation: alone?.setup?.operation?.campaignId, hands });
}
