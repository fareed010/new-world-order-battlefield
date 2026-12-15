/**
 * The on-screen twins of the voice cues (polish loop 12), run by `npm run test:relay`. A real
 * Simulation and MatchAudio (sound muted / absent: the alerts must not depend on it):
 * - an own structure finishing gives "<Name> online" and a completion ring for the renderer;
 * - a produced unit gives "<Name> ready"; several at once merge into "<n> units ready";
 * - production waiting for funds gives a warning line;
 * - a lost unit / structure gives a danger line with a tile (Space jumps there); losing the last
 *   harvester says income stopped (polish 26);
 * - two visible hostile combat units near the base give 'Enemy forces approaching' (polish 13),
 *   once per throttle window; an own combat unit taking fire gives 'Units under attack'.
 * - playtest 5: an allied nation's structure hit gives 'Ally <Nation> under attack' (throttled), and
 *   its defeat 'Ally <Nation> defeated' with a place; an enemy's defeat an info line.
 * - polish loop 36: an own unit ranking up gives '<Name> promoted to <Rank>' at the unit and a
 *   promotion burst for the renderer; an enemy's promotion says nothing.
 */
import { SUBTILES_PER_TILE, Simulation } from '@/engine';
import type { MatchConfig } from '@/shared/types';
import { HARVESTER_IDLE_TICKS, MatchAudio } from '../matchAudio';

let failures = 0;
let passed = 0;
function check(cond: unknown, msg: string) {
  if (cond) passed++;
  else {
    failures++;
    console.error(`  FAIL ${msg}`);
  }
}

const config: MatchConfig = {
  matchId: 'ALERTS',
  matchSeed: 4242,
  tickRateHz: 20,
  inputDelayTicks: 3,
  mapId: 'random',
  players: [
    { id: 'n-a', name: 'Alpha', slot: 0, countryId: 'usa' },
    { id: 'n-b', name: 'Bravo', slot: 1, countryId: 'germany' },
  ],
};

const sim = new Simulation(config);
const completed: Array<[number, number]> = [];
const audio = new MatchAudio(sim, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }), {
  destroyed: () => undefined,
  hit: () => undefined,
  completed: (x, y) => void completed.push([x, y]),
});
const step = (n = 1) => {
  for (let i = 0; i < n; i++) {
    sim.step([]);
    audio.update();
  }
};
step(3);
const me = sim.state.players.find((p) => p.id === 'n-a')!;
const texts = () => audio.alerts.map((a) => a.text);

// An own structure completes.
const yard = sim.state.entities.find((e) => e.ownerId === 'n-a' && e.kind === 'structure');
check(yard, 'the nation starts with a structure');
if (yard) {
  // Seen under construction for one tick (the sim itself completes it again on its next step).
  sim.step([]);
  yard.complete = false;
  audio.update();
  step();
  const name = sim.getStructureDef(yard)?.name ?? '';
  check(texts().includes(`${name} online`), `structure online line (${texts().join(' | ')})`);
  check(completed.length === 1, 'completion ring handed to the renderer');
}

// Units produced: one, then two more at once (merged).
me.unitsProduced += 1;
step();
check(audio.alerts.some((a) => a.kind === 'unit_ready'), 'unit ready line');
me.unitsProduced += 2;
step();
check(texts().includes('3 units ready'), `merged into one line (${texts().join(' | ')})`);

// A unit is lost: danger, with a tile.
const unit = sim.state.entities.find((e) => e.ownerId === 'n-a' && e.kind === 'unit');
check(unit, 'the nation starts with a unit');
if (unit) {
  unit.hp = 0;
  me.unitsLost += 1;
  step();
  const lost = audio.alerts.find((a) => a.kind === 'unit_lost');
  check(lost && lost.tone === 'danger' && lost.tileX !== null, 'unit lost line with a tile');
}

// The last harvester is lost (polish 26): its own line says income stopped, with a tile.
{
  // The nation starts without a refinery: hand it a harvester first (seen for a frame).
  const spawn = (sim as unknown as { spawnUnitNear: (p: unknown, def: unknown, near: unknown) => { hp: number } }).spawnUnitNear;
  const base = sim.state.entities.find((e) => e.ownerId === 'n-a' && e.kind === 'structure' && e.hp > 0);
  if (base) spawn.call(sim, me, me.techTree.units.harvester, base);
  step();
  const hv = sim.state.entities.filter((e) => e.ownerId === 'n-a' && e.kind === 'unit' && e.hp > 0 && e.cargoCapacity > 0);
  check(hv.length > 0, 'the nation has a harvester');
  for (const h of hv) h.hp = 0;
  me.unitsLost += hv.length;
  step();
  const lost = audio.alerts.find((a) => a.kind === 'harvester_lost');
  check(lost && lost.tone === 'danger' && lost.tileX !== null && lost.text === 'Harvester lost: income stopped', `harvester lost line (${texts().join(' | ')})`);
}

// Early warning (polish 13): two hostile combat units close on the base, before anything is hit.
{
  const base = sim.state.entities.find((e) => e.ownerId === 'n-a' && e.kind === 'structure' && e.hp > 0);
  const foes = sim.state.entities.filter((e) => e.ownerId === 'n-b' && e.kind === 'unit' && e.hp > 0 && sim.getUnitDef(e)?.weapon && e.cargoCapacity === 0);
  check(base && foes.length >= 2, 'setup: a base and two enemy combat units');
  if (base && foes.length >= 2) {
    sim.step([]);
    for (const [i, f] of foes.slice(0, 2).entries()) {
      // A few tiles off the base, inside its sight (the fog is lifted there).
      f.x = base.x + (3 + i) * SUBTILES_PER_TILE;
      f.y = base.y;
    }
    audio.update();
    const sighted = audio.alerts.filter((a) => a.kind === 'enemy_sighted');
    check(sighted.length === 1 && sighted[0].tone === 'danger' && sighted[0].tileX !== null, `enemy sighted line with a tile (${texts().join(' | ')})`);
    step(3);
    check(audio.alerts.filter((a) => a.kind === 'enemy_sighted').length === 1, 'not repeated while they stay');
  }
}

// Own combat unit hit: 'Units under attack' (warn).
{
  const mine = sim.state.entities.find((e) => e.ownerId === 'n-a' && e.kind === 'unit' && e.hp > 1 && e.cargoCapacity === 0);
  check(mine, 'the nation has a combat unit');
  if (mine) {
    sim.step([]);
    mine.hp -= 1;
    audio.update();
    const hit = audio.alerts.find((a) => a.kind === 'units_attack');
    check(hit && hit.tone === 'warn' && hit.tileX !== null, `units under attack line (${texts().join(' | ')})`);
  }
}

// Allies (playtest 5): a partner's base under attack, then its defeat, are announced.
{
  const ac: MatchConfig = {
    matchId: 'ALERTS-ALLY',
    matchSeed: 77,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    diplomacy: 'blocs',
    players: [
      { id: 'n-a', name: 'Alpha', slot: 0, countryId: 'usa', blocId: 'west' },
      { id: 'n-p', name: 'Partner', slot: 1, countryId: 'united_kingdom', blocId: 'west' },
      { id: 'n-e', name: 'Enemy', slot: 2, countryId: 'russia', blocId: 'east' },
    ],
  };
  const s2 = new Simulation(ac);
  const a2 = new MatchAudio(s2, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }));
  const step2 = (n = 1) => {
    for (let i = 0; i < n; i++) {
      s2.step([]);
      a2.update();
    }
  };
  step2(3);
  const partner = s2.state.players.find((p) => p.id === 'n-p')!;
  check(partner.allianceId === s2.state.players[0].allianceId, 'setup: partner allied');
  const pStructs = s2.state.entities.filter((e) => e.ownerId === 'n-p' && e.kind === 'structure');
  s2.step([]);
  pStructs[0].hp -= 5;
  a2.update();
  const hit = a2.alerts.find((a) => a.kind === 'ally_attack');
  check(hit && hit.text === 'Ally United Kingdom under attack' && hit.tileX !== null, `ally under attack line (${a2.alerts.map((a) => a.text).join(' | ')})`);
  s2.step([]);
  pStructs[0].hp -= 5;
  a2.update();
  check(a2.alerts.filter((a) => a.kind === 'ally_attack').length === 1 && a2.alerts.find((a) => a.kind === 'ally_attack')!.count === 1, 'ally attack throttled');
  for (const e of s2.state.entities) if (e.ownerId === 'n-p') e.hp = 0;
  step2(2);
  const fell = a2.alerts.find((a) => a.kind === 'ally_defeated');
  check(partner.defeated && fell && fell.text === 'Ally United Kingdom defeated' && fell.tone === 'danger' && fell.tileX !== null, `ally defeated line (${a2.alerts.map((a) => a.text).join(' | ')})`);
}

// Playtest 6: a harvester that finds no reachable ore (walled in, or the ore is used up) says so once.
{
  const s3 = new Simulation({ ...config, matchId: 'ALERTS3' });
  const a3 = new MatchAudio(s3, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }), null);
  const me3 = s3.state.players.find((p) => p.id === 'n-a')!;
  const spawn = (s3 as unknown as { spawnUnitNear: (p: unknown, def: unknown, near: unknown) => { id: number } }).spawnUnitNear;
  const base = s3.state.entities.find((e) => e.ownerId === 'n-a' && e.kind === 'structure' && e.hp > 0)!;
  const hv = spawn.call(s3, me3, me3.techTree.units.harvester, base);
  const h = s3.getEntity(hv.id)!;
  const stall = (n: number) => {
    for (let i = 0; i < n; i++) {
      s3.step([]);
      h.order = 'harvest';
      h.cargo = 0;
      h.harvestState = i % 2 ? 'seek' : 'waiting';
      a3.update();
    }
  };
  stall(HARVESTER_IDLE_TICKS - 5);
  check(!a3.alerts.some((a) => a.kind === 'harvester_idle'), 'no idle-harvester line before the stall is long');
  stall(10);
  const idle = a3.alerts.filter((a) => a.kind === 'harvester_idle');
  check(idle.length === 1 && idle[0].tone === 'warn' && idle[0].tileX !== null, `idle harvester line with a tile (${a3.alerts.map((a) => a.text).join(' | ')})`);
  stall(HARVESTER_IDLE_TICKS * 2);
  check(a3.alerts.filter((a) => a.kind === 'harvester_idle').length === 1, 'said once per stall');
}

// Polish loop 36: promotions are announced (own units only).
{
  const s4 = new Simulation({ ...config, matchId: 'ALERTS4' });
  const promoted: number[] = [];
  const a4 = new MatchAudio(s4, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }), {
    destroyed: () => undefined,
    hit: () => undefined,
    promoted: (id) => void promoted.push(id),
  });
  s4.step([]);
  a4.update();
  const mine = s4.state.entities.find((e) => e.ownerId === 'n-a' && e.kind === 'unit' && e.hp > 0 && e.transportId === null)!;
  const theirs = s4.state.entities.find((e) => e.ownerId === 'n-b' && e.kind === 'unit' && e.hp > 0 && e.transportId === null)!;
  mine.rank = 1;
  theirs.rank = 1;
  s4.step([]);
  a4.update();
  const name = s4.getUnitDef(mine)?.name;
  const line = a4.alerts.find((a) => a.kind === 'unit_promoted');
  check(line && line.text === `${name} promoted to Veteran` && line.tone === 'info' && line.tileX !== null, `promotion line with a place (${a4.alerts.map((a) => a.text).join(' | ')})`);
  check(promoted.length === 1 && promoted[0] === mine.id, `promotion burst for the own unit only (${promoted.join(',')})`);
  s4.step([]);
  a4.update();
  check(a4.alerts.filter((a) => a.kind === 'unit_promoted').length === 1, 'said once per promotion');
}

console.log(`alertsTwin: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
