/**
 * What the driver is told of the shooting (game/gunnery.ts, the lead in pilot.ts, gamepad.ts), run by
 * test:relay: numbers equal what the simulation took off, sides, kills and chains, where fire comes from,
 * near misses, nothing exact about a shooter in the fog, and a lead mark that is where the target will be.
 */

import { SUBTILES_PER_TILE as S, Terrain, Simulation, type Entity } from '@/engine';
import type { WarheadId } from '@/config/units';
import { NEW_MATCH_RULES, getCountryTechTree } from '@/config/countries';
import { Field } from '@/engine/__checks__/directControl';
import type { GameCommand } from '@/shared/types';
import { closeness, passing } from '../../game3d/shotPath';
import { PadReader, stickOf, type PadLike } from '../gamepad';
import { Gunnery } from '../gunnery';
import { driveBoxes } from '../driveHud';
import { DANGER, NUMBER_HALF, RANGE_HALF, dangerPlace, numbersEnd, numbersFrom, sightOf } from '../gunHud';
import { oneNotice, tacMapBox } from '../tacMap';
import { Pilot, type PilotEyes } from '../pilot';

let failures = 0;
function check(ok: unknown, what: string): void {
  if (ok) return;
  failures++;
  console.error(`FAIL: ${what}`);
}

const sim = new Simulation({
  matchId: 'GUNS', matchSeed: 3, tickRateHz: 20, inputDelayTicks: 1, mapId: 'random',
  players: ['usa', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
});
sim.state.tiles.fill(0);
sim.state.ore.fill(0);
const near = sim.state.entities.find((e) => e.ownerId === 'n-0')!;
for (const e of sim.state.entities) if (e.kind === 'unit') e.hp = 0;
let seq = 0;
const step = (...cmds: object[]) => sim.step(cmds.map((c) => ({ ...c, playerId: 'n-0', tick: sim.tick + 1, seq: seq++ }) as unknown as GameCommand));
function put(owner: string, type: string, x: number, y: number, heading = 0): Entity {
  const p = sim.getPlayer(owner);
  const u = (sim as unknown as { spawnUnitNear(a: unknown, b: unknown, n: Entity): Entity }).spawnUnitNear(p, p.techTree.units[type], near);
  u.x = u.prevX = x * S;
  u.y = u.prevY = y * S;
  u.heading = heading;
  return u;
}
step();

const me = put('n-0', 'heavy_tank', 40, 40);
const foe = put('n-1', 'harvester', 43, 40, 0);
let fog = false;
const guns = new Gunnery({ sim, nationId: 'n-0', sees: () => !fog }, me);
let now = 1000;
const tick = (...cmds: object[]) => {
  // Hands stay on the controls: a silent seat brakes and holds its fire.
  step({ type: 'DRIVE', unitId: me.id, heading: null, throttle: 0 }, ...cmds);
  now += 50;
  if (me.hp > 0) guns.afterStep(me, now);
};

// Into the rear: the number is what the simulation took off.
const before = foe.hp;
tick({ type: 'FIRE_AT', unitId: me.id, aim: foe.id });
for (let i = 0; i < 5 && !guns.hits.length; i++) tick();
check(guns.hits.length === 1 && guns.hits[0].amount === before - foe.hp, `the number is the damage done (${guns.hits[0]?.amount}, ${before - foe.hp})`);
check(guns.hits[0]?.total === guns.hits[0]?.amount, 'a first hit is told alone');
{
  // A second one at once grows the number, and one long after starts anew.
  const hit = (guns as unknown as { hit(id: number, note: object): void }).hit.bind(guns);
  const note = guns.hits[0];
  hit(9999, { ...note, amount: 5, atMs: now });
  hit(9999, { ...note, amount: 7, atMs: now + 300 });
  hit(9998, { ...note, amount: 4, atMs: now + 300 });
  hit(9999, { ...note, amount: 6, atMs: now + 2000 });
  check(guns.hits.slice(-4).map((h) => h.total).join() === '5,12,4,6', `quick hits on one target add up (${guns.hits.slice(-4).map((h) => h.total)})`);
  guns.hits.length = 1;
}
check(guns.hits[0]?.side === 'rear', `a shot along its heading is a rear hit (${guns.hits[0]?.side})`);
check(guns.hits[0]?.atMs > now, 'the hit is told when the shot lands, not when it leaves');
const second = put('n-1', 'harvester', 42, 40, 128);
for (const e of [foe, second]) e.hp = 5;
for (let i = 0; i < 60 && foe.hp > 0; i++) tick();
check(guns.kills.length === 1 && guns.streak === 1 && guns.kills[0].chain === 1, 'a kill is told once');
tick({ type: 'FIRE_AT', unitId: me.id, aim: second.id });
for (let i = 0; i < 60 && second.hp > 0; i++) tick();
check(guns.kills.at(-1)?.chain === 2 && guns.streak === 2, `two kills in a row are a double (${guns.kills.at(-1)?.chain})`);
check(guns.hits.at(-1)?.side === null && guns.hits.at(-1)?.kill, 'a frontal hit has no side, and the last one is marked as the kill');
tick({ type: 'FIRE_AT', unitId: me.id, aim: null });
for (let i = 0; i < 60 && me.cooldown > 0; i++) tick();
check(guns.readyMs === now, 'the end of a reload is noticed');

// Under fire from the south.
const gun = put('n-1', 'light_tank', 40, 43);
for (let i = 0; i < 60 && !guns.threats.some((t) => t.hit); i++) tick();
const hit = guns.threats.find((t) => t.hit);
check(hit && hit.exact && Math.abs(hit.yaw! - Math.PI / 2) < 0.05 && hit.shooterId === gun.id, `fire from the south is shown from the south (${hit?.yaw})`);
guns.threats.length = 0;
fog = true;
gun.x = gun.prevX = 41 * S;
for (let i = 0; i < 80 && !guns.threats.length; i++) tick();
const hidden = guns.threats[0];
check(hidden && !hidden.exact && hidden.shooterId === null && Math.abs((hidden.yaw! / (Math.PI / 4)) % 1) < 1e-9, 'a shooter in the fog is given only as one of eight directions');
fog = false;

// A shot at a neighbour passes close; one far off does not count.
const pass = { x: 0, z: 0, miss: 0, along: 0 };
const close = (w: WarheadId, x: number, z: number) => closeness(w, 40, passing(0, 0, 6, 0, x, z, pass), Math.hypot(6 - x, z));
check(close('cannon', 3, 0.4) > 0.2 && close('cannon', 3, 1.5) === 0 && close('small_arms', 6, 2) === 0, 'only what passes close is a near miss');
check(close('he_shell', 5, 1) > 0.2 && close('he_shell', 2, 0) === 0, 'a shell is felt where it bursts, not under its arc');

// The lead: a target running north is met where it will be, and the mark counts as the target.
{
  gun.hp = 0;
  me.hp = me.maxHp;
  const run = put('n-1', 'recon_buggy', 44, 41);
  const look = { x: 1, y: 0, z: 0 };
  const eyes: PilotEyes = {
    eye: { x: 40, y: 0.5, z: 40 }, look,
    groundAhead: () => null, heightAt: () => 0, unitSize: () => ({ radius: 0.3, height: 0.5 }), roofOf: () => 1, houseAt: (x, z) => Math.floor(x) === 43 && Math.floor(z) === 40, hasTurret: () => true, cabinOf: () => false, motionOf: () => 'tracked',
  };
  const p = new Pilot({ sim, seatId: 'n-0', nationId: 'n-0', send: () => true, lag: () => sim.config.inputDelayTicks + 1, release: () => {}, sees: () => true }, eyes, me, 'first', { x: 0, y: 0, z: 0 });
  let asked: { at: number; z: number } | null = null;
  let met = Infinity;
  for (let i = 0; i < 24; i++) {
    const y = run.y;
    step();
    run.prevY = y;
    run.y = y - 12;
    run.x = run.prevX = 44 * S;
    p.afterStep(now);
    p.frame(0.05, 1);
    if (i === 10) asked = { at: i + 2 + Math.round((4 / 34) * 20), z: p.lead.z };
    if (asked?.at === i) met = Math.abs(run.y / S - asked.z);
  }
  check(met < 0.06, `the mark is where the target gets to (${met} tiles off)`);
  const d = Math.hypot(p.lead.x - 40, p.lead.y - 0.5, p.lead.z - 40);
  [look.x, look.y, look.z] = [(p.lead.x - 40) / d, (p.lead.y - 0.5) / d, (p.lead.z - 40) / d];
  run.x += 0;
  p.frame(0.05, 1);
  check(p.sighted.entity === run, 'holding on the mark is holding on the target');
}

// Behind a rock (globe loop 27): in range, in the crosshair, and marked as out of the gun's reach.
{
  for (const e of sim.state.entities) if (e.kind === 'unit' && e !== me) e.hp = 0;
  const target = put('n-1', 'mcv', 44, 40);
  const eyes: PilotEyes = {
    eye: { x: 40, y: 0.5, z: 40 }, look: { x: 1, y: 0, z: 0 },
    groundAhead: () => null, heightAt: () => 0, unitSize: () => ({ radius: 0.3, height: 0.5 }), roofOf: () => 1, houseAt: (x, z) => Math.floor(x) === 43 && Math.floor(z) === 40, hasTurret: () => true, cabinOf: () => false, motionOf: () => 'tracked',
  };
  const p = new Pilot({ sim, seatId: 'n-0', nationId: 'n-0', send: () => true, lag: () => sim.config.inputDelayTicks + 1, release: () => {}, sees: () => true }, eyes, me, 'first', { x: 0, y: 0, z: 0 });
  p.frame(0.05, 1);
  check(p.sighted.entity === target && p.sighted.inRange && !p.sighted.cover, `a target in the open is not blocked (${p.sighted.entity?.typeId}, ${p.sighted.range})`);
  sim.state.tiles[40 * sim.state.width + 42] = Terrain.Rock;
  p.frame(0.05, 1);
  check(p.sighted.entity === target && p.sighted.cover?.structureId === 0, 'the crosshair does not tell that rock is in the way');
  check(!p.sighted.coverIsHouse, 'rock in the way is called a house');
  sim.state.tiles[40 * sim.state.width + 42] = 0;
  sim.state.tiles[40 * sim.state.width + 43] = Terrain.Rock;
  p.frame(0.05, 1);
  check(p.sighted.cover?.structureId === 0 && p.sighted.coverIsHouse, 'a house in the way is called rock');
  sim.state.tiles[40 * sim.state.width + 43] = 0;
  target.hp = 0;
}

// Running a soldier over counts as this unit's kill.
{
  const man = put('n-1', 'rifleman', 41.2, 40);
  man.holdPosition = true;
  tick();
  const told = guns.kills.length;
  for (let i = 0; i < 30 && man.hp > 0; i++) tick({ type: 'DRIVE', unitId: me.id, heading: 0, throttle: 1 });
  check(man.hp <= 0 && guns.kills.length === told + 1 && guns.hits.at(-1)?.kill, `a soldier run over is not told as a kill (${man.hp} hp, ${guns.kills.length - told} told)`);
}

// Active protection, from both ends: a stopped rocket is told as stopped with what is left, and is no hit; the crew of the tank hears of it too.
{
  const f = new Field(undefined, { bigFights: true, nativeArms: true });
  f.a.techTree = f.b.techTree = getCountryTechTree('usa', null, { ...NEW_MATCH_RULES, nativeArms: true });
  const [trooper, tank] = [f.unit(f.a, 'rocket_trooper', 40, 40), f.unit(f.b, 'heavy_tank', 43, 40)];
  trooper.holdPosition = tank.holdPosition = true;
  const notes = [new Gunnery({ sim: f.sim, nationId: 'n-0', sees: () => true }, trooper), new Gunnery({ sim: f.sim, nationId: 'n-1', sees: () => true }, tank)] as const;
  let at = 5000;
  const told: string[] = [];
  for (let shot = 0; shot < 3; shot++) {
    Object.assign(trooper, { cooldown: 0, hp: trooper.maxHp });
    tank.cooldown = 10_000;
    const count = notes[0].hits.length;
    for (let i = 0; i < 40 && notes[0].hits.length === count; i++) {
      f.step(['n-0', { type: 'ATTACK', unitIds: [trooper.id], targetId: tank.id }]);
      at += 50;
      notes[0].afterStep(trooper, at);
      notes[1].afterStep(tank, at);
    }
    const n = notes[0].hits.at(-1);
    told.push(n?.stopped === undefined ? `hit ${n && n.amount > 0}` : `stopped, ${n.stopped} left, marker ${notes[0].landed(n.atMs).hit !== null}, crew ${notes[1].savedMs === n.atMs}`);
  }
  check(told.join('; ') === 'stopped, 1 left, marker false, crew true; stopped, 0 left, marker false, crew true; hit true', `three rockets at a tank with active protection: ${told.join('; ')}`);
}

for (const id of Object.keys(sim.getPlayer('n-0').techTree.units)) {
  const def = sim.getPlayer('n-0').techTree.units[id];
  if (def.weapon) check(sightOf(def).strength > 0.3, `${id} has a sight`);
}

const pad = new PadReader();
const state = (axes: number[], ...down: number[]): PadLike => ({ connected: true, axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 })) });
pad.read(state([0.1, 0.05, 0, 0]));
check(!pad.active && pad.drive.x === 0, 'a stick at rest is at rest');
pad.read(state([0, -1, 0, 0], 7));
check(pad.drive.y === -1 && pad.turned('fire') === true && pad.pressed('fire'), 'stick and trigger are read');
pad.read(state([0, -1, 0, 0], 7));
check(pad.turned('fire') === null, 'a held trigger is pressed once');
pad.read(null);
check(pad.turned('fire') === false && pad.drive.y === 0, 'an unplugged pad lets go of everything');
check(Math.abs(Math.hypot(stickOf(1, 1).x, stickOf(1, 1).y) - 1) < 1e-9, 'a stick in the corner is not faster');

// On phones the warning of danger is read whole: beside the round map, under the compass, over the target's name.
for (const [w, h] of [[390, 844], [844, 390], [360, 640], [375, 667], [390, 664], [360, 740], [360, 780], [430, 932], [667, 375], [740, 360], [932, 430]]) {
  const [compass, hull, , middle] = driveBoxes(w, h, true);
  const over = [tacMapBox(w, h), hull, { ...middle, y0: h / 2 - 76 }, compass];
  // The HUD's lettering at its widest (measured in the browser: 0.40 of its height a letter).
  const measure = (s: string, px: number) => s.length * px * 0.42;
  for (const [name, wordings] of Object.entries({ bare: DANGER.bare(12), aimed: DANGER.aimed(12), ahead: DANGER.ahead(12), shell: DANGER.shell('MOVE') })) {
    const { box, lines, px } = dangerPlace(w, h, true, wordings, measure);
    check(box.x0 >= 0 && box.x1 <= w && !over.some((o) => box.x0 < o.x1 && o.x0 < box.x1 && box.y0 < o.y1 && o.y0 < box.y1), `${w}x${h}: '${lines.join(' / ')}' at ${[box.x0, box.y0, box.x1, box.y1].map(Math.round)} is covered`);
    check(w > h || box.y0 >= (oneNotice(w, h) ? 204 : 256), `${w}x${h}: '${lines.join(' / ')}' begins at ${box.y0}, over an alert of four lines, and where there is room the order under it`);
    check(px >= 17, `${w}x${h}: '${lines.join(' / ')}' is ${px} px small`);
    check(numbersEnd(w, h, true) - NUMBER_HALF >= box.y1 && numbersEnd(w, h, true) < h / 2 - 40, `${w}x${h}: a damage number rises to ${numbersEnd(w, h, true)}, over '${lines.join(' / ')}' that ends at ${box.y1}`);
    check(name !== 'bare' || lines.join(' ').includes('BACK OFF'), `${w}x${h}: the warning lost its advice`);
  }
  for (const noted of [false, true]) check(numbersFrom(h, noted) >= numbersEnd(w, h, true), `${w}x${h}: a damage number starts at ${numbersFrom(h, noted)}, over the place where it ends`);
  const map = tacMapBox(w, h);
  check(map.x1 <= w + 6 && (map.x1 <= hull.x0 || map.y0 >= hull.y1), `${w}x${h}: the round map touches the hull panel`);
}

// Review 3: 'FLANK' stood over the range beside the crosshair.
for (const [w, h] of [[390, 844], [844, 390], [360, 640], [667, 375], [1024, 600], [1366, 768], [1920, 1080], [2560, 1440]]) {
  const top = h / 2 - RANGE_HALF;
  check(numbersFrom(h, true) + 21 + 9 <= top, `${w}x${h}: the word under a damage number is over the range`);
  check(numbersFrom(h, false) + NUMBER_HALF <= top, `${w}x${h}: a damage number is over the range`);
}

if (failures) process.exit(1);
console.log('gunnery check passed (damage numbers, sides, kills, incoming fire, near misses, lead, sights, gamepad)');
