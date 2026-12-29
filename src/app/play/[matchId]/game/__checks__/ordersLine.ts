/**
 * The orders line, in every state a base can be in: `npm run test:relay`.
 *
 * - One bright button at most, so that the next step is never in doubt.
 * - A building the line names has its button there as soon as the money for it is banked.
 * - With money that nothing waits for and a building that trains, there is always something bright to press.
 */
import FieldOrders, { IDLE_CREDITS, lineRoom, savingText, waitText } from '../../FieldOrders';
import { BASE_STRUCTURES, type StructureDefinition } from '@/config/structures';
import { BASE_UNITS, type UnitDefinition } from '@/config/units';
import { leadUnitOf } from '@/config/leadUnits';
import type { HudStructureButton, HudUnitButton } from '../controller';
import { unitStrength, uncommittedCredits } from '../hudText';
import { Panel, type Pressable } from './panel';

const STRUCTURES: Readonly<Record<string, StructureDefinition>> = BASE_STRUCTURES;
const UNITS: Readonly<Record<string, UnitDefinition>> = BASE_UNITS;

let failed = 0;
let passed = 0;
function check(ok: boolean, what: string): void {
  if (ok) return void passed++;
  if (failed++ < 12) console.error(`  FAIL ${what}`);
}

const OPENING: Record<string, number> = { construction_yard: 1, power_plant: 2, refinery: 2, barracks: 1, gun_turret: 1, war_factory: 1, radar: 1 };
const FOR_SALE = ['power_plant', 'refinery', 'barracks', 'gun_turret', 'war_factory', 'radar', 'airfield', 'tech_center', 'superweapon_site', 'naval_yard'];
const TRAINED = ['rifleman', 'rocket_trooper', 'recon_buggy', 'light_tank', 'heavy_tank', 'artillery', 'attack_helicopter', 'harvester', 'mcv', 'destroyer'];

interface State {
  owned: Record<string, number>;
  credits: number;
  queued?: number;
  repeat?: boolean;
  spare?: number;
  more?: Record<string, unknown>;
}

function props({ owned, credits, queued = 0, repeat = false, spare = 200, more = {} }: State): Record<string, unknown> {
  const has = (id: string) => (owned[id] ?? 0) > 0;
  const lock = (needs: readonly string[], cost: number, names: (id: string) => string): Pick<HudStructureButton, 'available' | 'reason'> => {
    if (!has('construction_yard') && needs.includes('construction_yard')) return { available: false, reason: 'Requires Construction Yard' };
    const missing = needs.filter((id) => !has(id));
    if (missing.length) return { available: false, reason: `Requires ${missing.map(names).join(', ')}` };
    return cost > credits ? { available: false, reason: 'Insufficient funds' } : { available: true };
  };
  const nameOf = (id: string) => STRUCTURES[id].name;
  const structures = FOR_SALE.map((id): HudStructureButton => {
    const d = STRUCTURES[id];
    return { id, name: d.name, description: '', cost: d.cost, footprint: '2x2', power: d.power, defence: null, constructing: null, constructingCount: 0, owned: owned[id] ?? 0, permitted: true, heldBy: null, ...lock(['construction_yard', ...d.prerequisites], d.cost, nameOf) };
  });
  const units = TRAINED.map((id): HudUnitButton => {
    const d = UNITS[id];
    const infantry = d.category === 'infantry';
    return {
      id, name: d.name, description: '', matchup: d.weapon ? 'x' : null, warhead: d.weapon?.warhead ?? null, harvester: id === 'harvester', infantry, cost: d.cost, producerId: null, exclusive: false,
      strength: d.weapon ? unitStrength(d.cost, infantry) : 0, queued: id === 'light_tank' ? queued : 0, progress: null, waitingForFunds: false, repeat: repeat && !!d.weapon, permitted: true, heldBy: null, cancellable: 0,
      ...lock([...new Set([d.producedBy, ...d.prerequisites])], d.cost, nameOf),
    } as HudUnitButton;
  });
  const from = (id: string) => units.filter((u) => UNITS[u.id].producedBy === id);
  const nothing = () => undefined;
  return {
    structures, units, factoryUnits: from('war_factory'), yardUnits: from('naval_yard'), credits, harvesters: 2, armyCount: 12, radar: has('radar') ? 'online' : 'no_radar', enemyDirection: 'north', refineryRoom: true,
    powerSpare: spare, lowPower: spare < 0, mcv: 'none', enemyLevel: 'medium', enemyDefences: 3, touch: false, dock: true, simple: true, elapsedSeconds: 600,
    onBuild: nothing, onTrain: nothing, onToggleRepeat: nothing, onDefend: nothing, onAttack: nothing, onRecall: nothing, onPressOn: nothing, onScout: nothing, onDeployMcv: nothing, onSell: nothing, onSellSpare: nothing, onSideAim: nothing, onGiveUp: nothing, onCancelQueues: nothing, onShowHarvester: nothing,
    ...more,
  };
}

/** The opening done first, then the state asked for: what was ticked off stays ticked. */
function look(state: State, over: Record<string, unknown> = {}): { told: Record<string, unknown> | null; line: string; shown: string[]; buttons: Pressable[]; bright: Pressable[] } {
  const panel = new Panel(FieldOrders as (p: never) => unknown, false);
  panel.look(props({ owned: OPENING, credits: 500, more: { elapsedSeconds: 300 } }));
  const buttons = panel.look({ ...props(state), ...over });
  return { told: panel.told, line: panel.line, shown: panel.shown, buttons, bright: buttons.filter((b) => b.tone === 'go') };
}
const offers = (r: { buttons: Pressable[] }, what: RegExp) => r.buttons.some((b) => what.test(b.label));

// Review 3: beside 'Train 5 Rocket Troopers' a phone 390 px wide leaves 108 px, where long names lost their price.
{
  const room = (name: string) => lineRoom(savingText(name, 3000, 900, undefined, true));
  check(room('Barracks') <= 108 && room('Power Plant') <= 108, 'a short name pushes the button to a line of its own');
  check(['Border Checkpoint', 'Attack Helicopter', 'Mobile Construction Vehicle'].every((n) => room(n) > 108), 'a long name stays beside the button and is cut');
  // Loop 276: 'Army 20% ready to…' stood beside 'Train 5 missile troops', as only a price had its room. All lines of all nations: `npm run test:corners -- --only=words`.
  check(lineRoom('Army 20% ready to attack: train more') === 'Army 20% ready'.length * 7, 'an order without a price has no room of its own');
}

// The first enemy drone: one order, one button for what stops it, after a fight and whatever stops the economy.
{
  const droneOrder = { text: 'Drones: keep a Sgt Stout and riflemen beside your tanks', why: 'Why.', unitId: 'light_tank' };
  const met = look({ owned: OPENING, credits: 4000, more: { droneOrder } });
  check(met.line.includes(droneOrder.text) && met.bright.length === 1 && /^Train 1/.test(met.bright[0].label), `the first drone: ${met.line}, ${met.shown.join(' / ')}`);
  check(met.told?.text === undefined || (met.told.text === droneOrder.text && !!met.told.train), 'a rider is told something else');
  const poor = look({ owned: OPENING, credits: 10, more: { droneOrder } });
  check(poor.line.includes(droneOrder.text) && !offers(poor, /^Train/), 'without the money it is told all the same');
  for (const [what, more] of [['a fight at the base', { fight: 'base' }], ['no harvester', { harvesters: 0 }]] as const) check(!look({ owned: OPENING, credits: 4000, more: { droneOrder, ...more } }).line.includes('Drones:'), `${what} is covered by the drones`);
  check(!look({ owned: OPENING, credits: 4000 }).line.includes('Drones:'), 'told of drones that nobody met');
}

// The faults of review round 2, each as it stood on the screen.
const usa = { leadUnit: leadUnitOf('usa'), attackArmyCount: 25, attackArmyStrength: 25, wipedPushMax: 40 };
{
  const short = look({ owned: OPENING, credits: 4000, spare: 5, more: usa });
  check(/Build a Power Plant: an Airfield needs 30 power/.test(short.line) && short.bright[0]?.label === 'Build Power Plant' && offers(short, /^Train/), `an Airfield without the power for it: ${short.line}`);
  const ready = look({ owned: OPENING, credits: 1500, more: usa });
  check(/Build an Airfield/.test(ready.line) && ready.bright[0]?.label === 'Build Airfield' && !offers(ready, /^Train/), `an Airfield that can be paid for: ${ready.line}`);
  const saving = look({ owned: OPENING, credits: 700, more: usa });
  check(/Save for an Airfield: \$700 of/.test(saving.line) && !offers(saving, /^Train/), `an Airfield being saved for: ${saving.line}`);
  // A newcomer watched '$939 of $1,320, about 45 s' fall to $4 and 65 s: the tanks he had just queued were paid first.
  const queue = [939, 339, 4].map((credits) => look({ owned: OPENING, credits, queued: 5, more: { ...usa, incomePerMin: 900 } }).line);
  check(queue.every((line) => line === queue[0]) && /Save for an Airfield \(\$[\d,]+\) after the 5 units in training/.test(queue[0]), `an Airfield saved for while five tanks take the money: ${queue.join(' / ')}`);
  const phone = savingText('Airfield', 1320, 300, undefined, true, 40, 5);
  check(phone === 'Airfield, after 5 units: $1,320', `a phone, five units first: ${phone}`);
  const rich = look({ owned: OPENING, credits: 13000, more: usa });
  check(rich.bright[0]?.label === 'Build Airfield' && offers(rich, /^Train/), `$13,000 and an Airfield to build: ${rich.line}`);
}
{
  const noYard: Record<string, number> = { ...OPENING, construction_yard: 0 };
  const stranded = look({ owned: noYard, credits: 25308, more: { attackArmyCount: 82, attackArmyStrength: 53, wipedPushMax: 60 } });
  check(/attack with all you have/.test(stranded.line) && stranded.bright[0]?.label === 'Attack' && offers(stranded, /^Train/) && !offers(stranded, /MCV|Give up/), `no yard, 82 units: ${stranded.line}`);
  const few = look({ owned: noYard, credits: 300, more: { attackArmyCount: 4, attackArmyStrength: 4 } });
  check(few.bright[0]?.label === 'Attack' && offers(few, /Give up/), `no yard, 4 units: ${few.line}`);
}
{
  const lost = look({ owned: { ...OPENING, war_factory: 0 }, credits: 5000, more: { attackArmyCount: 10, attackArmyStrength: 10 } });
  check(/Rebuild your War Factory/.test(lost.line) && lost.bright[0]?.label === 'Build War Factory', `War Factory gone: ${lost.line}`);
  const both = look({ owned: { ...OPENING, war_factory: 0, barracks: 0 }, credits: 5000, more: { attackArmyCount: 10, attackArmyStrength: 10 } });
  check(/Build a Barracks, then a War Factory/.test(both.line) && both.bright[0]?.label === 'Build Barracks', `War Factory and Barracks gone: ${both.line}`);
  const poor = look({ owned: { ...OPENING, war_factory: 0 }, credits: 600, more: { attackArmyCount: 10, attackArmyStrength: 10 } });
  check(/Save for a War Factory: \$600 of/.test(poor.line), `War Factory gone, no money: ${poor.line}`);
}
{
  const sea = { warships: { theirs: 3, ours: 0 }, attackArmyCount: 10, attackArmyStrength: 10 };
  const yard = look({ owned: OPENING, credits: 900, more: sea });
  check(/save for a Naval Yard: \$900 of \$1,200/.test(yard.line) && offers(yard, /^Train/), `warships, no money for a yard: ${yard.line}`);
  const ship = look({ owned: { ...OPENING, naval_yard: 1 }, credits: 900, more: sea });
  check(/save for a Destroyer: \$900 of/.test(ship.line) && offers(ship, /^Train/), `warships, no money for a ship: ${ship.line}`);
  const go = look({ owned: { ...OPENING, naval_yard: 1 }, credits: 6000, more: sea });
  check(/^Train 4 Destroyers/.test(go.bright[0]?.label ?? '') && offers(go, /^Train .*(Tank|Trooper|Rifle)/), `warships and the money for ships: ${go.line}`);
}

{
  const dry = look({ owned: { ...OPENING, tech_center: 1 }, credits: 225, more: { incomePerMin: 0, refineryRoom: false, attackArmyCount: 40, attackArmyStrength: 34, wipedPushMax: 38 } });
  check(/No income left/.test(dry.line) && dry.bright[0]?.label === 'Attack', `no ore, no money, 34 of 46: ${dry.line}`);
}
{
  // Seen in round 2: the way out went whenever the base was hit.
  const broke: Record<string, number> = { ...OPENING, refinery: 0 };
  const hopeless = look({ owned: { ...broke, power_plant: 0, war_factory: 0, radar: 0, gun_turret: 0, barracks: 0 }, credits: 100, more: { harvesters: 0, attackArmyCount: 2, attackArmyStrength: 1, fight: 'base' } });
  check(offers(hopeless, /Give up/), `nothing left to win with and the base under fire: ${hopeless.line}`);
}

{
  // Review 3: a player with nothing left stood for over ten minutes until the enemy had shot every building.
  const ruin = { owned: { construction_yard: 1, power_plant: 1, refinery: 1, barracks: 1 }, credits: 40 };
  const panel = new Panel(FieldOrders as (p: never) => unknown, false);
  const at = (elapsedSeconds: number, more: Record<string, unknown> = {}, credits = ruin.credits) => {
    const buttons = panel.look(props({ ...ruin, credits, more: { harvesters: 0, attackArmyCount: 0, attackArmyStrength: 0, elapsedSeconds, ...more } }));
    return { line: panel.line, bright: buttons.filter((b) => b.tone === 'go').map((b) => b.label) };
  };
  at(600);
  check(!/battle is lost/.test(at(700).line), 'the battle is called lost at once');
  const over = at(725);
  check(/battle is lost/.test(over.line) && over.bright.join() === 'Give up', `two minutes with nothing: ${over.line} [${over.bright}]`);
  const hit = at(730, { fight: 'base' });
  check(/battle is lost/.test(hit.line) && hit.bright.join() === 'Give up', `and while the base is hit: ${hit.line}`);
  check(!/battle is lost/.test(at(735, {}, 5000).line), 'the battle is called lost with money in the bank');
  check(!/battle is lost/.test(at(740).line), 'the two minutes do not start again');
}
{
  // Review 3: attacks called ready lost two thirds of the army in most battles against Seasoned, and nothing said so.
  const go = (strength: number, enemyLevel: string, enemyWorn = 0) => look({ owned: { ...OPENING, tech_center: 1 }, credits: 300, more: { attackArmyCount: strength, attackArmyStrength: strength, enemyLevel, enemyWorn } });
  const even = go(47, 'normal');
  check(/even fight/.test(even.line) && even.bright[0]?.label === 'Attack', `just enough against Seasoned: ${even.line}`);
  for (const [r, what] of [[go(75, 'normal'), 'far more than enough'], [go(47, 'normal', 12), 'an enemy just beaten off'], [go(47, 'medium'), 'Regular']] as const) check(!/even fight/.test(r.line), `an even fight against ${what}: ${r.line}`);
}
{
  // Review 2: ten minutes of 'Build up to strength 46' with an army of twenty that stood at home.
  const sideAim = { text: 'Supply drop to the north: collect the crates (up to $2,500)', why: 'One press sends 8 units.', units: 8 };
  const some = { attackArmyCount: 26, attackArmyStrength: 22, sideAim };
  const go = look({ owned: OPENING, credits: 700, more: some });
  check(/^Orders\W*Supply drop|Supply drop to the north/.test(go.line) && go.bright[0]?.label === 'Send 8 units' && offers(go, /^Train/), `an event for part of the army: ${go.line}`);
  for (const [what, more] of [['the base is under fire', { fight: 'base', defenders: 6 }], ['the army is strong enough', { attackArmyStrength: 60 }], ['an attack is under way', { attackUnderway: { live: 20, sent: 26, losing: false } }], ['nothing earns', { harvesters: 0 }]] as const)
    check(!offers(look({ owned: OPENING, credits: 700, more: { ...some, ...more } }), /^Send/), `units are sent away to an event while ${what}`);
  // Review 2: 'Mostly infantry' stood above a bright 'Train 5 more Riflemen'.
  const foot = { armyMix: { lead: 0, tank: 2500, rocket: 900, siege: 0, foot: 1500 }, attackArmyCount: 29, attackArmyStrength: 20, attackArmyInfantry: 24 };
  check(offers(look({ owned: OPENING, credits: 2000, more: foot }), /^Train .*(Tank|Artillery)/) && !offers(look({ owned: OPENING, credits: 300, more: foot }), /^Train .*(Rifle|Trooper)/), 'an army that is mostly infantry is told to train more of it');
  // Review 2: 'Save for an Airfield' could not be obeyed: five tanks in the queue had the money already.
  const early = { ...usa, attackArmyCount: 6, attackArmyStrength: 6, incomePerMin: 600 };
  check(offers(look({ owned: OPENING, credits: 700, more: early }), /^Train [12] /) && offers(look({ owned: { ...OPENING, airfield: 1 }, credits: 700, more: early }), /^Train 5 /), 'before the Airfield more tanks are queued than can be paid for soon');
}

{
  // B in a seat: its plate says what it does, and what the army is doing stands beside it.
  const seat = look({ owned: OPENING, credits: 9000, more: { attackArmyCount: 30, attackArmyStrength: 30, attackUnderway: { live: 30, sent: 30, losing: false, gathering: true, inLine: 3 }, onOrder: () => undefined } });
  check(/(Train \d+|[Bb]uild an? )/.test(String(seat.told?.text)) && /3 of 30 units there/.test(String(seat.told?.status)) && !/forming/.test(String(seat.told?.text)), `the seat is told "${seat.told?.text}" with "${seat.told?.status}"`);
}

{
  // 'Train about 35 more units' read 30, 28, 23, 21 as the bright button was pressed, with not one of them in the field yet.
  const army = (credits: number, queued: number, strength = 9) => look({ owned: OPENING, credits, queued, more: { attackArmyCount: 12, attackArmyStrength: strength, enemyLevel: 'easy', enemyDefences: 2 } });
  const pressed = [0, 2, 4].map((queued) => army(4000, queued));
  check(pressed.every((r) => r.line.includes('Army 45% ready to attack: train more') && offers(r, /^Train \d/)), `each press of Train changes how far the army is: ${pressed.map((r) => r.line).join(' / ')}`);
  check(/Army 45% ready to attack. Next: \d Light Tanks?/.test(army(100, 0).line), `without money nothing says what comes next: ${army(100, 0).line}`);
  check(/Army 45% ready to attack: the rest is in training/.test(army(300, 10).line), `a queue that is enough: ${army(300, 10).line}`);
  check(/Army 95% ready/.test(army(4000, 0, 19.9).line) && !/ready to attack/.test(army(4000, 0, 20).line), 'the count does not end where the attack begins');
}

{
  // With $400 in the bank and the army on its way, a bright 'Train Recon Buggies' took the money for the next tank.
  const [buggy, tank] = [UNITS.recon_buggy.cost, UNITS.light_tank.cost];
  const between = Math.floor((buggy + tank) / 2);
  const attack = { attackArmyCount: 40, attackArmyStrength: 40, attackUnderway: { live: 40, sent: 40, losing: false } };
  const first = { armyCount: 1, attackArmyCount: 1, attackArmyStrength: 1 };
  for (const [what, r] of [['an attack', look({ owned: OPENING, credits: between, more: attack })], ['the first five tanks', (() => {
    const panel = new Panel(FieldOrders as (p: never) => unknown, false);
    const buttons = panel.look(props({ owned: { ...OPENING, refinery: 1, radar: 0 }, credits: between, more: first }));
    return { line: panel.line, shown: panel.shown, buttons, bright: buttons.filter((b) => b.tone === 'go') };
  })()]] as const) check(buggy < tank && !offers(r, /Bugg|Rifle/) && r.shown.some((b) => b.startsWith(`${UNITS.light_tank.name} at $`)), `${what} with $${between}: "${r.line}" [${r.shown.join(', ')}]`);
}

{
  // The way to the enemy has several lines: '35 of 47 units there' fell back to '0 of 48' at each of them.
  const march = (inLine: number, onTheWay: boolean) => look({ owned: OPENING, credits: 300, more: { attackArmyCount: 47, attackArmyStrength: 40, attackUnderway: { live: 47, sent: 47, losing: false, gathering: true, onTheWay, inLine } } }).line;
  check(march(35, true) === march(0, true) && /Army on the way: 47 units/.test(march(0, true)), `the count starts again at each leg of the march: ${march(35, true)} / ${march(0, true)}`);
  check(/12 of 47 units there/.test(march(12, false)), `the last line does not say how many stand in it: ${march(12, false)}`);
}

{
  // Review 3: $9,300 in the bank, the base overrun, and nothing bright to press.
  const razed: Record<string, number>[] = [{ refinery: 0 }, { war_factory: 0, refinery: 0 }, { barracks: 0, refinery: 0 }, { war_factory: 0, barracks: 0 }, { war_factory: 0, barracks: 0, refinery: 0 }, { power_plant: 1, radar: 0 }];
  for (const loss of razed) for (const harvesters of [0, 2]) for (const fight of ['base', 'harvester', 'army']) for (const strength of [0, 12, 60]) for (const credits of [2600, 9300]) {
    const r = look({ owned: { ...OPENING, ...loss }, credits, more: { harvesters, fight, attackArmyCount: strength, attackArmyStrength: strength } });
    check(r.bright.length === 1, `$${credits} in a fight and nothing to press: ${JSON.stringify({ loss, harvesters, fight, strength })} "${r.line}" [${r.buttons.map((b) => `${b.label}/${b.tone}`).join(', ')}]`);
  }
  // A power station is a step to something: it is asked for only when that needs it, and says so.
  const spare = look({ owned: OPENING, credits: 4000, spare: 85, more: usa });
  check(!offers(spare, /Power Plant/), `85 power to spare and a Power Plant asked for: ${spare.line}`);
  for (const credits of [2600, 6000, 30000]) for (const power of [0, 5, 40, 85, 95]) for (const owned of [OPENING, { ...OPENING, airfield: 1 }, { ...OPENING, airfield: 1, tech_center: 1 }]) {
    const r = look({ owned, credits, spare: power, more: usa });
    const plant = r.buttons.find((b) => /^Build Power Plant/.test(b.label));
    if (plant) check(/ for /.test(plant.label) || /Power Plant/.test(r.line), `a Power Plant with no reason, ${power} to spare: ${plant.label} "${r.line}"`);
  }
  // The seat: during an attack, and with the army behind the driver, B's plate names what the line has there.
  const attack = { attackArmyCount: 30, attackArmyStrength: 30, onOrder: () => undefined };
  const during = look({ owned: OPENING, credits: 6000, more: { ...attack, attackUnderway: { live: 30, sent: 30, losing: false }, fight: 'army' } });
  check(/^Train \d+ /.test(String(during.told?.text)) && during.told?.unitId === 'light_tank' && offers(during, /^Train .*Light Tank/), `an attack runs, the seat is told "${during.told?.text}" and the line has ${during.buttons.map((b) => b.label).join(', ')}`);
  const onTheWay = look({ owned: OPENING, credits: 9000, more: { ...attack, attackUnderway: { live: 30, sent: 30, losing: false, gathering: true } } });
  check(/^Train \d+ Light Tanks/.test(String(onTheWay.told?.text)) && /Light Tank/.test(String(onTheWay.bright[0]?.label)), `an attack on its way, the seat is told "${onTheWay.told?.text}" and the line has ${onTheWay.bright[0]?.label}`);
  const leading = look({ owned: OPENING, credits: 6000, more: { ...attack, withYou: 20 } });
  check(/(Train \d+|[Bb]uild an?) /.test(String(leading.told?.text)) && !!(leading.told?.unitId ?? leading.told?.build), `he leads the army and the seat is told "${leading.told?.text}"`);
  const ready = look({ owned: { ...OPENING, airfield: 1, tech_center: 1 }, credits: 300, more: { ...attack, attackArmyStrength: 90 } });
  check(ready.told?.ready === 'call', `an army that is ready, and the seat is told ${JSON.stringify(ready.told)}`);
}

// The opening: the line that names a building says what is missing while it is too dear, and what trains is told once.
{
  const start = (state: State) => {
    const panel = new Panel(FieldOrders as (p: never) => unknown, false);
    panel.look(props(state));
    return panel;
  };
  const early: Record<string, number> = { construction_yard: 1, power_plant: 1 };
  const poor = start({ owned: early, credits: 300, more: { elapsedSeconds: 60, armyCount: 0 } });
  check(/Save for an Ore Refinery: \$300 of/.test(poor.line), `the opening with too little money: ${poor.line}`);
  const paid = start({ owned: early, credits: 5000, more: { elapsedSeconds: 60, armyCount: 0 } });
  check(/Build an Ore Refinery/.test(paid.line) && paid.shown.length === 1, `the opening with the money: ${paid.line}`);
  const army = start({ owned: { ...OPENING, refinery: 1, radar: 0 }, credits: 1500, queued: 5, more: { elapsedSeconds: 120, armyCount: 1 } });
  check(new Set(army.shown).size === army.shown.length, `five tanks queued, the same button twice: ${army.shown.join(', ')}`);
}

// 'Save for an Ore Refinery: $819 of $1,760' stood still for a quarter of a minute, without a word on how long.
{
  const after5 = { owned: { ...OPENING, refinery: 1, radar: 0 }, credits: 819, more: { elapsedSeconds: 200, armyCount: 5, attackArmyCount: 7, attackArmyStrength: 7, enemyDefences: null, incomePerMin: 2000 } };
  const panel = new Panel(FieldOrders as (p: never) => unknown, false);
  const at = (elapsedSeconds: number, more: Record<string, unknown> = {}, credits = 819) => {
    panel.look(props({ ...after5, credits, more: { ...after5.more, elapsedSeconds, ...more } }));
    return panel.line;
  };
  const cost = STRUCTURES.refinery.cost;
  const left = ((cost - 819) * 60) / 2000;
  const first = at(200);
  check(first.includes(`$819 of $${cost.toLocaleString('en-US')}, about ${waitText(left)}`), `saving: ${first}`);
  check(at(210).includes(`about ${waitText(left - 10)}`), `the wait does not count down while no harvester unloads: ${at(210)}`);
  // Seen in the game: $819 of $880 said 'about 5 s' for ten seconds and more, until a harvester came home.
  check(/next load of ore/.test(at(210 + left)) && !/about \d/.test(panel.line), `the wait is over and nothing came, yet it promises seconds: ${panel.line}`);
  check(at(211, {}, 1319).includes(`about ${waitText(((cost - 1319) * 60) / 2000)}`), `a load of ore does not shorten the wait: ${panel.line}`);
  check(!/about/.test(at(215, { incomePerMin: null })), `a wait is promised without an income: ${panel.line}`);
}

// Every state, by what it is made of.
const losses: Record<string, number>[] = [{}, { war_factory: 0 }, { barracks: 0 }, { war_factory: 0, barracks: 0 }, { radar: 0 }, { construction_yard: 0 }, { airfield: 1, tech_center: 1 }, { naval_yard: 1, war_factory: 2 }];
const attacks = [null, { live: 9, sent: 12, losing: false }, { live: 3, sent: 12, losing: true }, { live: 9, sent: 12, losing: false, gathering: true }];
let states = 0;
for (const loss of losses) for (const credits of [300, 1500, 2600, 6000, 30000]) for (const strength of [0, 12, 60]) for (const attackUnderway of attacks) {
  if (attackUnderway && !strength) continue;
  for (const fight of [null, 'base', 'harvester', 'army']) for (const spare of [-10, 5, 200]) for (const queued of [0, 5, 10]) for (const nation of ['usa', 'russia'] as const) {
    const sea = strength === 12 && !fight ? [null, { theirs: 2, ours: 0 }] : [null];
    for (const warships of sea) {
      states++;
      const owned = { ...OPENING, ...loss };
      const state = { owned, credits, queued, spare, repeat: queued > 5, more: { leadUnit: leadUnitOf(nation), attackArmyCount: strength, attackArmyStrength: strength, attackUnderway, fight, warships, defenders: fight === 'base' ? 6 : 0 } };
      const r = look(state);
      const at = `${JSON.stringify({ loss, credits, strength, fight, spare, queued, nation, attack: attackUnderway?.live ?? 0, warships: !!warships })}: "${r.line}" [${r.buttons.map((b) => `${b.label}/${b.tone}`).join(', ')}]`;
      check(r.bright.length <= 1, `more than one bright button ${at}`);
      check(new Set(r.shown).size === r.shown.length, `the same button twice (${r.shown.join(', ')}) ${at}`);
      const named = /(?:^|: )(?:Re)?[Bb]uild (?:an?|your) (?:second )?([A-Z][a-z]+(?: [A-Z][a-z]+)*)/.exec(r.line.replace(/^Orders/, ''))?.[1];
      const site = named ? Object.values(STRUCTURES).find((d) => d.name === named) : undefined;
      if (site && site.cost <= credits && owned.construction_yard) check(offers(r, new RegExp(`^Build ${site.name}|^Build$`)), `no button for the building the line names ${at}`);
      const works = owned.war_factory > 0 || owned.barracks > 0;
      const idle = uncommittedCredits(credits, [{ queued, cost: UNITS.light_tank.cost }]);
      if (works && idle >= IDLE_CREDITS) check(r.bright.length === 1, `$${idle} idle and nothing bright ${at}`);
    }
  }
}

console.log(`ordersLine: ${passed} passed, ${failed} failed, ${states} states`);
if (failed) process.exit(1);
