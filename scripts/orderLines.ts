/**
 * Every line of Field orders, with its buttons, that a battle of any nation can show: as HTML, for a page that measures it
 * (test:corners, `words`). Lines that look alike are given once, the longest first.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ownCard } from '../src/app/arsenal';
import FieldOrders from '../src/app/play/[matchId]/FieldOrders';
import type { HudStructureButton, HudUnitButton } from '../src/app/play/[matchId]/game/controller';
import { attackCounterText, unitStrength } from '../src/app/play/[matchId]/game/hudText';
import { COUNTRY_IDS, NEW_MATCH_RULES, getCountryTechTree, type PlayableCountryId } from '../src/config/countries';
import { leadUnitOf } from '../src/config/leadUnits';

type Orders = Parameters<typeof FieldOrders>[0];
type Owned = Readonly<Record<string, number>>;

/** The base as it grows, step by step, and what may be shot away from it. */
const GROWTH = ['construction_yard', 'power_plant', 'refinery', 'barracks', 'gun_turret', 'war_factory', 'power_plant', 'refinery', 'radar', 'airfield', 'tech_center', 'naval_yard'];
const grown = (n: number): Owned => GROWTH.slice(0, n).reduce<Record<string, number>>((o, id) => ({ ...o, [id]: (o[id] ?? 0) + 1 }), {});
const WHOLE = grown(9);
const BASES: readonly Owned[] = [
  ...GROWTH.map((_, i) => grown(i + 1)),
  { ...WHOLE, construction_yard: 0 }, { ...WHOLE, war_factory: 0 }, { ...WHOLE, refinery: 0 }, { ...WHOLE, war_factory: 0, barracks: 0 }, { ...WHOLE, war_factory: 2 },
];
const MONEY = [0, 450, 1100, 3500, 30_000];
/** What stands in the queues, and whether they repeat. */
const QUEUES = [[0, false], [5, false], [12, true]] as const;

const nothing = () => undefined;
const army = (n: number) => ({ armyCount: n, attackArmyCount: n, attackArmyStrength: n });
const attack = (more: object) => ({ ...army(38), attackUnderway: { live: 24, sent: 38, losing: false, ...more } });
/** What goes on in the battle, with the longest names and numbers it has. */
const MOMENTS: readonly Partial<Orders>[] = [
  army(2), army(9), army(22), { ...army(60), enemyDefences: null }, { ...army(60), comingHome: 12 }, { ...army(47), enemyLevel: 'normal' },
  { ...army(20), attackArmyInfantry: 18 },
  attack({}), attack({ losing: true }), attack({ losing: true, live: 11 }), attack({ gathering: true, inLine: 12, struck: true }), attack({ gathering: true, onTheWay: true, struck: true }),
  { ...attack({}), fight: 'army' }, { ...attack({ losing: true }), fight: 'army' }, { ...attack({ gathering: true, inLine: 12, struck: true }), fight: 'army' },
  { ...attack({}), enemyRemnantsOnly: true }, { ...attack({}), enemyDirection: 'near your base' },
  { ...army(22), fight: 'base', defenders: 12 }, { ...army(22), fight: 'harvester', defenders: 12 }, { ...army(22), fight: 'army', engaged: 14 }, { ...army(22), fight: 'army', withYou: 14 },
  { ...army(22), warships: { theirs: 4, ours: 0 } }, { ...army(22), harvesters: 0 }, { ...army(22), harvesters: 0, incomePerMin: 0 }, { ...army(1), harvesters: 0, incomePerMin: 0 }, { ...army(22), harvestersStalled: 1 },
  { ...army(22), lowPower: true, powerSpare: -40 }, { ...army(22), powerSpare: 5 }, { ...army(22), oreLow: true }, { ...army(22), oreLow: true, refineryRoom: false, mcv: 'none' }, { ...army(22), refineryRoom: false, mcv: 'field' },
  { ...army(22), sideAim: { text: 'Downed satellite, north-east: hold the crash site, up to $1,200', why: '', units: 10 } },
  { ...army(22), derrick: 'open' }, { ...army(22), mcv: 'field' },
  { ...army(3), lastAttackLost: 38, lastAttackLostReason: attackCounterText(undefined, null, null, 38), lastAttackLostToDefences: true },
  { ...army(22), goalOrder: { text: 'Keep your army home and hold out: 12:30 of 15:00', why: '' } }, { ...army(60), goalOrder: { text: 'Take and hold 3 Superweapon Sites', why: '', then: 'take 3 Superweapon Sites' } },
  { ...army(60), winText: 'Destroy every rival Construction Yard to win.' },
];

const trees = new Map(COUNTRY_IDS.map((id) => [id as PlayableCountryId, getCountryTechTree(id as PlayableCountryId, null, NEW_MATCH_RULES)]));

function look(nation: PlayableCountryId, owned: Owned, credits: number, [queued, repeat]: (typeof QUEUES)[number], moment: Partial<Orders>, dock: boolean): Orders {
  const tree = trees.get(nation)!;
  const has = (id: string) => (owned[id] ?? 0) > 0;
  const lock = (needs: readonly string[], cost: number): Pick<HudUnitButton, 'available' | 'reason'> => {
    const missing = needs.filter((id) => !has(id));
    if (missing.length) return { available: false, reason: `Requires ${missing.map((id) => tree.structures[id].name).join(', ')}` };
    return cost > credits ? { available: false, reason: 'Insufficient funds' } : { available: true };
  };
  const structures = tree.structureIds.filter((id) => id !== 'construction_yard').map((id): HudStructureButton => {
    const d = tree.structures[id];
    return { id, name: d.name, description: '', cost: d.cost, footprint: '', power: d.power, defence: null, constructing: null, constructingCount: 0, owned: owned[id] ?? 0, permitted: true, heldBy: null, ...lock(['construction_yard', ...d.prerequisites], d.cost) };
  });
  const units = tree.unitIds.map((id): HudUnitButton => {
    const d = tree.units[id];
    const infantry = d.category === 'infantry';
    return {
      id, name: d.name, own: ownCard(d), description: '', matchup: d.weapon ? 'x' : null, warhead: d.weapon?.warhead ?? null, harvester: id === 'harvester', infantry, cost: d.cost, producerId: null, exclusive: false,
      strength: d.weapon ? unitStrength(d.cost, infantry) : 0, queued: id === 'light_tank' ? queued : 0, progress: null, waitingForFunds: false, repeat: repeat && !!d.weapon, permitted: true, heldBy: null, cancellable: 0,
      ...lock([...new Set([d.producedBy, ...d.prerequisites])], d.cost),
    };
  });
  const from = (id: string) => units.filter((u) => tree.units[u.id].producedBy === id);
  const running = moment.attackUnderway;
  // The support power with the most letters.
  const [power] = [...tree.supportPowers].sort((a, b) => b.name.length - a.name.length);
  return {
    structures, units, factoryUnits: from('war_factory'), yardUnits: from('naval_yard'), credits, incomePerMin: 900, harvesters: 2, armyCount: 0, radar: has('radar') ? 'online' : 'no_radar', enemyDirection: 'north-east', refineryRoom: true, powerSpare: 200,
    mcv: 'none', enemyLevel: 'medium', enemyDefences: 3, touch: !dock, dock, simple: true, elapsedSeconds: 900, leadUnit: leadUnitOf(nation), attackPower: running && !running.gathering && power ? { id: power.id, name: power.name, target: { x: 0, y: 0 }, why: '' } : null,
    onBuild: nothing, onTrain: nothing, onToggleRepeat: nothing, onDefend: nothing, onAttack: nothing, onRecall: nothing, onPressOn: nothing, onScout: nothing, onDeployMcv: nothing, onSell: nothing, onSellSpare: nothing, onSideAim: nothing, onAttackPower: nothing, onGiveUp: nothing, onCancelQueues: nothing, onShowHarvester: nothing, onCaptureDerrick: nothing,
    ...moment,
  };
}

/** `dock`: as it stands in the bar of a desktop, instead of over a phone's battlefield. */
export function orderLines(dock: boolean): string[] {
  const lines = new Set<string>();
  for (const nation of trees.keys())
    for (const base of BASES) for (const credits of MONEY) for (const queue of QUEUES) for (const moment of MOMENTS) {
      const html = renderToStaticMarkup(createElement(FieldOrders, look(nation, base, credits, queue, moment, dock)));
      // The line is the first of the two; the list of a desktop follows it.
      lines.add(html.slice(html.indexOf('<section'), html.indexOf('</section>') + '</section>'.length).replace(/ title="[^"]*"/g, ''));
    }
  const letters = (line: string) => line.replace(/<span class="sr-only">.*?<\/span>|<[^>]+>/g, '').length;
  return [...lines].sort((a, b) => letters(b) - letters(a));
}
