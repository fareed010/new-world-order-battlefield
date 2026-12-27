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
 * - loop 97: five or more of them within 20 tiles give '<Nation>: major attack from the <direction>' and a spoken warning.
 * - playtest 5: an allied nation's structure hit gives 'Ally <Nation> under attack' (throttled), and
 *   its defeat 'Ally <Nation> defeated' with a place; an enemy's defeat an info line.
 * - polish loop 36: an own unit ranking up gives '<Name> promoted to <Rank>' at the unit and a
 *   promotion burst for the renderer; an enemy's promotion says nothing.
 * - polish loop 47: a hostile superweapon landing says '<Country> <Name> launched' (not 'detected');
 *   a strike reports what it destroyed ('<Name> hit: destroyed ...', '<Country> <Name> hit your
 *   base: lost ...').
 */
import { FINAL_RULES } from '@/config/finalRules';
import { LONG_WAR_TEXT } from '../hudText';
import { CHAIR_NAVY, getTheatre, matchConfigFor } from '@/config/theatre';
import { CREDITS_PER_ORE, NEUTRAL_OWNER_ID, SUBTILES_PER_TILE, Simulation, Visibility, entityCenter, type Entity } from '@/engine';
import { applyPct, getCountry } from '@/config/countries';
import type { GameCommand, MatchConfig } from '@/shared/types';
import { getAudio } from '@/app/audio/engine';
import { mergeCombatAlerts } from '../hudText';
import { HARVESTER_IDLE_TICKS, MatchAudio } from '../matchAudio';
import { HOMES } from '../theatre/desk';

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

// A long fight: the count is of the last while, not of everything since it began.
{
  const s = new Simulation({ ...config, matchId: 'ALERTS-LONG' });
  const a = new MatchAudio(s, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }));
  const raise = (a as unknown as { alert(kind: string, x: number, y: number, nowMs: number): void }).alert.bind(a);
  for (let i = 0; i < 80; i++) raise('unit_lost', 0, 0, 1000 * i);
  const told = a.alerts.filter((x) => x.kind === 'unit_lost');
  check(told.length === 1 && told[0].text === '20 units lost', `eighty losses in eighty seconds are told as the last twenty (${told.map((x) => x.text).join(' | ')})`);
}

// A long war (globe loop 113) is said once, when it begins, and only where the rule holds.
for (const finalRules of [true, false]) {
  const s = new Simulation({ ...config, matchId: 'ALERTS-WAR', ...(finalRules ? { finalRules } : {}) });
  const a = new MatchAudio(s, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }));
  const told: string[] = [];
  (s.state as { tick: number }).tick = FINAL_RULES.longWar.fromTick - 3;
  a.update();
  for (let i = 0; i < 6; i++) {
    s.step([]);
    a.update();
    told.push(...a.alerts.filter((x) => x.text === LONG_WAR_TEXT && !told.includes(x.text)).map((x) => x.text));
  }
  check(told.length === (finalRules ? 1 : 0) && a.alerts.filter((x) => x.text === LONG_WAR_TEXT).length === told.length, `long war with finalRules ${finalRules}: told ${told.length} times`);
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

// Loop 97: a large force in sight of the base is a major attack, told once by voice and with its direction.
{
  const sM = new Simulation({ ...config, matchId: 'ALERTS-MAJOR' });
  const aM = new MatchAudio(sM, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }));
  const said: string[] = [];
  const engine = getAudio();
  const say = engine.say;
  engine.say = (id) => void said.push(id);
  const spawn = (sM as unknown as { spawnUnitNear: (p: unknown, def: unknown, near: unknown) => Entity }).spawnUnitNear;
  const foe = sM.state.players.find((p) => p.id === 'n-b')!;
  const [home, away] = ['n-a', 'n-b'].map((id) => sM.state.entities.find((e) => e.ownerId === id && e.kind === 'structure')!);
  const force = Array.from({ length: 6 }, () => spawn.call(sM, foe, foe.techTree.units.light_tank ?? Object.values(foe.techTree.units).find((u) => u.weapon), away));
  const vis = sM.getVisibility('n-a');
  const place = (n: number) => {
    sM.step([]);
    // Lined up south of the base, 12 tiles off, in sight.
    for (const [i, f] of force.entries()) {
      [f.x, f.y] = i < n ? [home.x + (i - 2) * SUBTILES_PER_TILE, home.y + 12 * SUBTILES_PER_TILE] : [away.x, away.y];
      if (i < n) vis[Math.floor(f.y / SUBTILES_PER_TILE) * sM.state.width + Math.floor(f.x / SUBTILES_PER_TILE)] = Visibility.Visible;
    }
    aM.update();
  };
  const major = () => aM.alerts.filter((a) => a.kind === 'major_attack');
  place(0);
  place(4);
  check(major().length === 0, 'four units are no major attack');
  place(6);
  check(major().length === 1 && major()[0].text === 'Germany: major attack from the south' && major()[0].tone === 'danger' && major()[0].tileX !== null, `major attack line (${aM.alerts.map((a) => a.text).join(' | ')})`);
  check(said.filter((id) => id === 'warning').length === 1, `the announcer warns (${said.join()})`);
  place(0);
  place(6);
  check(major().length === 1 && major()[0].count === 1 && said.filter((id) => id === 'warning').length === 1, 'told once while it slips in and out of sight');
  engine.say = say;
  const [loss, coming] = [{ kind: 'unit_lost' }, { kind: 'major_attack' }];
  check(mergeCombatAlerts([loss, coming, { kind: 'units_attack' }]).length === 1 && mergeCombatAlerts([loss, coming])[0] === coming && mergeCombatAlerts([loss])[0] === loss, 'a newer loss does not hide the major attack');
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

// Polish loop 44: a harvester payout hands '+$N' at the refinery to the renderer (own nation only
// here: the enemy's payout says nothing); every shot is handed over with its shooter and target.
{
  const s5 = new Simulation(config);
  const income: Array<{ x: number; y: number; amount: number }> = [];
  const shots: Array<[number, number]> = [];
  const a5 = new MatchAudio(s5, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }), {
    destroyed: () => undefined,
    hit: () => undefined,
    income: (x, y, amount) => void income.push({ x, y, amount }),
    shot: (from, to) => void shots.push([from.id, to.id]),
  });
  type Priv = {
    placeStructure: (p: unknown, def: unknown, x: number, y: number, complete: boolean) => Entity;
    footprintError: (p: unknown, x: number, y: number, w: number, h: number, ignoreId: number) => string | null;
  };
  const priv = s5 as unknown as Priv;
  const setup = (owner: 'n-a' | 'n-b') => {
    const p = s5.getPlayer(owner);
    const yardE = s5.state.entities.find((e) => e.ownerId === owner && e.kind === 'structure')!;
    const def = Object.values(p.techTree.structures).find((d) => d.role === 'refinery')!;
    let ref: Entity | null = null;
    for (let r = 4; r <= 12 && !ref; r++)
      for (let d = -r; d <= r && !ref; d++) {
        const x = Math.floor(yardE.x / SUBTILES_PER_TILE) + d;
        const y = Math.floor(yardE.y / SUBTILES_PER_TILE) + r;
        if (priv.footprintError(p, x, y, def.footprint.w, def.footprint.h, -1) === null) ref = priv.placeStructure(p, def, x, y, true);
      }
    const harv = s5.state.entities.find((e) => e.ownerId === owner && e.kind === 'unit' && e.cargoCapacity > 0)!;
    return { p, ref: ref!, harv };
  };
  s5.step([]);
  a5.update();
  const own = setup('n-a');
  const foe = setup('n-b');
  check(own.ref && own.harv && foe.ref && foe.harv, 'setup: refineries and harvesters');
  for (const k of [own, foe]) {
    k.harv.order = 'harvest';
    k.harv.harvestState = 'unloading';
    k.harv.harvestTimer = 3;
    k.harv.targetId = k.ref.id;
    k.harv.cargo = 20;
  }
  // Keep them parked next to their refineries (unloading needs no adjacency check once started).
  const credits = own.p.credits;
  for (let i = 0; i < 6; i++) {
    s5.step([]);
    a5.update();
  }
  const paid = own.p.credits - credits;
  const want = applyPct(20 * CREDITS_PER_ORE, own.p.techTree.economy.harvestYieldPct);
  const c = entityCenter(own.ref);
  check(paid === want, `setup: the payout landed (${paid}, want ${want})`);
  check(income.length === 1 && income[0].amount === want && income[0].x === c.x && income[0].y === c.y, `one '+$${want}' at the own refinery (${JSON.stringify(income)})`);
  // A shot: an own unit fires at an enemy unit.
  const shooter = s5.state.entities.find((e) => e.ownerId === 'n-a' && e.kind === 'unit' && !!s5.getUnitDef(e)?.weapon)!;
  const target = s5.state.entities.find((e) => e.ownerId === 'n-b' && e.kind === 'unit')!;
  s5.step([]);
  shooter.lastFireTick = s5.state.tick;
  shooter.lastFireTargetId = target.id;
  a5.update();
  check(shots.some(([a, b]) => a === shooter.id && b === target.id), `the shot is handed to the renderer (${JSON.stringify(shots.slice(-3))})`);
}

// Superweapon strikes (polish loop 47): the launch alert and the report of what they destroyed.
{
  const s6 = new Simulation(config);
  const reports: string[] = [];
  const a6 = new MatchAudio(s6, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }), {
    destroyed: () => undefined,
    hit: () => undefined,
    strikeReport: (text) => void reports.push(text),
  });
  const step6 = (n = 1) => {
    for (let i = 0; i < n; i++) {
      s6.step([]);
      a6.update();
    }
  };
  step6(3);
  const pa = s6.state.players.find((p) => p.id === 'n-a')!;
  const pb = s6.state.players.find((p) => p.id === 'n-b')!;
  const events = (s6 as unknown as { powerEvents: { kind: string; powerId: string; ownerId: string; x: number; y: number; radiusTiles: number; tick: number }[] }).powerEvents;
  const strike = (owner: typeof pa, x: number, y: number) =>
    events.push({ kind: 'strike', powerId: owner.techTree.superweapon.id, ownerId: owner.id, x, y, radiusTiles: 3, tick: s6.state.tick });
  const tileOf = (e: Entity) => entityCenter(e);
  const base = s6.state.entities.find((e) => e.ownerId === 'n-a' && e.kind === 'structure' && e.hp > 0)!;
  const c = tileOf(base);
  const tx = Math.floor(c.x / SUBTILES_PER_TILE);
  const ty = Math.floor(c.y / SUBTILES_PER_TILE);
  // Enemy units next to the base (in sight), then an own strike kills them.
  const foes = s6.state.entities.filter((e) => e.ownerId === 'n-b' && e.kind === 'unit' && e.hp > 0).slice(0, 2);
  check(foes.length === 2, 'setup: two enemy units');
  s6.step([]);
  foes.forEach((f, i) => {
    f.x = f.prevX = c.x + (2 + i) * SUBTILES_PER_TILE;
    f.y = f.prevY = c.y;
  });
  step6(12);
  s6.step([]);
  for (const f of foes) f.hp = 0;
  pb.unitsLost += foes.length;
  strike(pa, tx + 2, ty);
  a6.update();
  const swA = pa.techTree.superweapon.name;
  check(reports.at(-1) === `${swA} hit: destroyed 2 units`, `own strike report (${JSON.stringify(reports)})`);
  // An own strike that hit nothing visible says so.
  step6();
  s6.step([]);
  strike(pa, 1, 1);
  a6.update();
  check(reports.at(-1) === `${swA} hit: no confirmed kills`, `empty strike report (${JSON.stringify(reports)})`);
  // A hostile strike on the base: its launch alert, and what this nation lost.
  step6();
  s6.step([]);
  base.hp = 0;
  pa.structuresLost += 1;
  strike(pb, tx, ty);
  a6.update();
  const swB = pb.techTree.superweapon.name;
  const country = getCountry(pb.countryId).name;
  const fired = a6.alerts.find((a) => a.kind === 'enemy_superweapon_fired');
  check(fired && fired.text === `${country} ${swB} launched` && fired.tone === 'danger' && fired.tileX === tx, `hostile launch alert (${JSON.stringify(fired)})`);
  check(!a6.alerts.some((a) => a.text === 'Enemy superweapon detected'), 'a landing strike is not called a sighting');
  const yardName = pa.techTree.structures[base.typeId]?.name;
  check(reports.at(-1) === `${country} ${swB} hit your base: lost ${yardName}`, `hostile strike report (${JSON.stringify(reports)})`);
}

// Playtest 10: an enemy superweapon charging at a site never seen is announced at once (no place).
{
  const s7 = new Simulation(config);
  const a7 = new MatchAudio(s7, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }), null);
  for (let i = 0; i < 3; i++) {
    s7.step([]);
    a7.update();
  }
  const pb = s7.state.players.find((p) => p.id === 'n-b')!;
  const text = `${getCountry(pb.countryId).name} ${pb.techTree.superweapon.name} detected`;
  check(!a7.alerts.some((a) => a.text === text), 'setup: no enemy superweapon yet');
  for (let i = 0; i < 2; i++) {
    s7.step([]);
    pb.superweaponCharge = 10 + i; // as if its (unseen) site were charging
    a7.update();
  }
  const found = a7.alerts.filter((a) => a.text === text);
  check(found.length === 1 && found[0].kind === 'enemy_superweapon' && found[0].tone === 'danger' && found[0].tileX === null, `unseen charging superweapon: one danger alert, no place (${JSON.stringify(found)})`);
}

// Polish loop 54: a visible enemy building destroyed by this nation is announced (info); one that
// another nation destroyed (no growth in this nation's structuresKilled) is not credited.
for (const credited of [true, false]) {
  const s8 = new Simulation(config);
  const seen = new Uint8Array(s8.state.width * s8.state.height).fill(Visibility.Visible);
  (s8 as unknown as { getVisibility: () => Uint8Array }).getVisibility = () => seen;
  const a8 = new MatchAudio(s8, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }), null);
  for (let i = 0; i < 3; i++) {
    s8.step([]);
    a8.update();
  }
  const pa = s8.state.players.find((p) => p.id === 'n-a')!;
  const pb = s8.state.players.find((p) => p.id === 'n-b')!;
  const target = s8.state.entities.find((e) => e.ownerId === 'n-b' && e.kind === 'structure' && e.hp > 0)!;
  s8.step([]);
  target.hp = 0;
  pb.structuresLost += 1;
  if (credited) pa.structuresKilled += 1;
  a8.update();
  const name = pb.techTree.structures[target.typeId]?.name;
  const got = a8.alerts.filter((a) => a.kind === 'enemy_structure_destroyed');
  if (credited) check(got.length === 1 && got[0].text === `Enemy ${name} destroyed` && got[0].tone === 'info' && got[0].tileX !== null, `enemy building destroyed line (${JSON.stringify(got)})`);
  if (credited) check(a8.razedLately(performance.now()) === 1 && a8.razedLately(performance.now() + 60_000) === 0, 'a building destroyed is not counted for the line of the fight, or for ever');
  if (!credited) check(got.length === 0, `another nation's kill is not credited (${JSON.stringify(got)})`);
}

// The 'Alliance confirmed' voice was keyed to our own allianceId (the lowest member index): nation 0
// never heard it, and two members left behind by a departing lead did.
{
  const s9 = new Simulation({
    ...config,
    matchId: 'ALERTS9',
    diplomacy: 'open',
    players: ['usa', 'united_kingdom', 'russia', 'china', 'iran'].map((countryId, slot) => ({ id: `v${slot}`, name: `N${slot}`, slot, countryId })) as MatchConfig['players'],
  });
  const engine = getAudio();
  const realSay = engine.say;
  const realUi = engine.playUi;
  let hears = '';
  const heard: string[] = [];
  const broken: string[] = [];
  engine.playUi = (id) => void (id === 'ui_alliance_broken' && broken.push(hears));
  engine.say = (id) => void (id === 'alliance_formed' && heard.push(hears));
  const ears = ['v0', 'v1', 'v2', 'v3'].map((id) => ({ id, audio: new MatchAudio(s9, id, id, () => ({ x: 0, y: 0, viewW: 1, viewH: 1 })) }));
  const seqs = new Map<string, number>();
  const step9 = (...cmds: [string, object][]) => {
    s9.step(
      cmds.map(([playerId, body]) => {
        const seq = seqs.get(playerId) ?? 0;
        seqs.set(playerId, seq + 1);
        return { ...body, playerId, tick: s9.tick + 1, seq } as unknown as GameCommand;
      }),
    );
    for (const e of ears) {
      hears = e.id;
      e.audio.update();
    }
  };
  const ally = (from: string, to: string) => {
    step9([from, { type: 'PROPOSE_ALLIANCE', to }]);
    step9([to, { type: 'RESPOND_ALLIANCE', from, accept: true }]);
    return heard.splice(0).join();
  };
  step9();
  step9();
  check(ally('v0', 'v1') === 'v0,v1', 'both sides of a new alliance hear it confirmed, nation 0 included');
  check(ally('v0', 'v2') === 'v0,v1,v2', 'every member hears a third one join, the outsider does not');
  while (s9.leaveBlock('v0') !== null) step9();
  step9(['v0', { type: 'LEAVE_ALLIANCE' }]);
  check(broken.length === 0, `no break cue while the notice runs (${broken.join()})`);
  while (s9.isAllied('v0', 'v1')) step9();
  step9();
  check(broken.join() === 'v0,v1,v2', `the leaver and both former partners hear the break once, the outsider does not (${broken.join()})`);
  check(s9.isAllied('v1', 'v2') && heard.length === 0, `nobody hears "confirmed" when the lead leaves (${heard.join()})`);
  engine.say = realSay;
  engine.playUi = realUi;
}

// A support power coming off cooldown is heard once; the superweapon keeps its voice line alone.
{
  const s10 = new Simulation(config);
  const engine = getAudio();
  const realSay = engine.say;
  const realUi = engine.playUi;
  const cues: string[] = [];
  engine.say = (id) => void cues.push(id);
  engine.playUi = (id) => void cues.push(id);
  const a10 = new MatchAudio(s10, 'n-a', 'n-a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }));
  const tick = (edit: () => void = () => undefined) => {
    s10.step([]);
    edit();
    a10.update();
    return cues.splice(0).join();
  };
  const [pa, pb] = ['n-a', 'n-b'].map((id) => s10.state.players.find((p) => p.id === id)!);
  tick();
  check(tick() === '', 'powers still charging: silent');
  check(tick(() => (pb.powerCooldowns[0] = 0)) === '', "an enemy's power is not announced");
  check(tick(() => pa.powerCooldowns.fill(0)) === 'ui_power_ready', 'both support powers ready in one tick: one cue');
  check(tick() === '', 'and not again while they stay ready');
  a10.resync();
  check(tick() === '', 'a rejoin with powers ready is silent');
  // The sim clears superweaponReady without a site, so it is set after the step.
  check(tick(() => (pa.superweaponReady = true)) === 'superweapon_ready', 'superweapon: the voice line, no second cue');
  engine.say = realSay;
  engine.playUi = realUi;
}

// A World Crisis: a neighbour that opens or closes its bases has not been captured, and with bases under fire all the time the alarm rests.
{
  const config = matchConfigFor({ def: getTheatre('gulf'), matchId: 'ALERTS-CRISIS', matchSeed: 5, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: 'usa', chairs: CHAIR_NAVY }] });
  const s = new Simulation(config);
  const nation = s.nationOfSeat('me')!.id;
  const a = new MatchAudio(s, nation, 'me', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }));
  const engine = getAudio();
  const [say, playUi, playSfx, clock] = [engine.say, engine.playUi, engine.playSfx, performance.now];
  const heard: string[] = [];
  engine.say = (id) => void heard.push(id);
  engine.playUi = ((id: string) => void heard.push(id)) as typeof engine.playUi;
  engine.playSfx = ((id: string) => (heard.push(id), true)) as typeof engine.playSfx;
  let ms = 1_000_000;
  performance.now = () => ms;
  const turn = (change: () => void) => {
    heard.length = 0;
    s.step([]);
    change();
    a.update();
    ms += 50;
    return heard.join();
  };
  turn(() => undefined);
  const base = s.state.entities.find((e) => e.ownerId === NEUTRAL_OWNER_ID && e.typeId === 'air_base')!;
  const post = s.state.entities.find((e) => e.typeId === 'sea_post' && e.ownerId !== nation);
  const opened = turn(() => (base.ownerId = nation));
  check(opened.includes('ui_notify') && !opened.includes('structure_captured'), `a base that is opened to us: ${opened}`);
  const closed = turn(() => (base.ownerId = NEUTRAL_OWNER_ID));
  check(closed.includes('ui_alliance_broken') && !closed.includes('structure_captured'), `a base that is closed to us: ${closed}`);
  if (post) check(turn(() => (post.ownerId = nation)).includes('structure_captured'), 'a sea post that was taken is captured');
  else check(false, 'no sea post to take');

  const radar = s.state.entities.find((e) => e.ownerId === nation && e.kind === 'structure' && !HOMES[CHAIR_NAVY].includes(e.typeId))!;
  const naval = s.state.entities.find((e) => e.ownerId === nation && HOMES[CHAIR_NAVY].includes(e.typeId))!;
  const alarms = (of: Entity, seconds: number, loss: number) => {
    let n = 0;
    for (const end = ms + seconds * 1000; ms < end; ms += 950) {
      of.hp = of.maxHp;
      turn(() => undefined);
      if (turn(() => (of.hp -= loss)).includes('alarm')) n++;
    }
    return n;
  };
  ms += 100_000;
  const [others, heavy, own] = [alarms(radar, 140, 10), alarms(radar, 5, 100), alarms(naval, 140, 10)];
  check(others === 3, `the alarm sounds ${others} times in 140 s of blows on a base of another chair`);
  check(heavy === 1, `a much heavier blow sounds it ${heavy} times`);
  check(own >= 5 && own <= 8, `the alarm sounds ${own} times in 140 s of blows on a base of the own chair`);

  // Every rifleman of a war is no news: a ship or a launcher is, and what the own chair commands. The voice says no more than the screen.
  const mine = s.state.players.find((p) => p.id === nation)!;
  const fall = (e: Entity) => {
    ms += 100_000;
    const before = Math.max(-1, ...a.alerts.map((q) => q.id));
    const voice = turn(() => {
      e.hp = 0;
      mine[e.kind === 'unit' ? 'unitsLost' : 'structuresLost']++;
    });
    return { told: a.alerts.filter((q) => q.id > before).map((q) => q.text).join(), voice: voice.includes('unit_lost') };
  };
  const unitOf = (fits: (e: Entity) => boolean) => s.state.entities.find((e) => e.kind === 'unit' && e.ownerId === nation && e.hp > 0 && fits(e))!;
  const soldier = unitOf((e) => s.getUnitDef(e)?.category === 'infantry');
  // They come on ships: this one has landed.
  soldier.transportId = null;
  turn(() => undefined);
  // Under fire the same units are news as when they are lost; what is not told keeps nothing else quiet, on the screen or in the ear.
  const under = (e: Entity, restMs = 100_000) => {
    ms += restMs;
    const before = a.alerts.filter((q) => q.kind === 'units_attack').map((q) => q.atMs).join();
    const sounds = turn(() => (e.hp -= 1));
    return { told: a.alerts.filter((q) => q.kind === 'units_attack').map((q) => q.atMs).join() !== before, alarm: sounds.includes('alarm') };
  };
  const vessel = unitOf((e) => e.naval);
  const shot = under(soldier);
  check(!shot.told && !shot.alarm, `the Navy hears that a soldier is under fire: ${JSON.stringify(shot)}`);
  const struck = under(vessel, 1000);
  check(struck.told && struck.alarm, `a ship under fire a second after a soldier: ${JSON.stringify(struck)}`);
  const foot = fall(soldier);
  check(foot.told === '' && !foot.voice, `the Navy hears of a soldier: "${foot.told}"`);
  const ship = fall(unitOf((e) => e.naval));
  check(/lost$/.test(ship.told) && ship.voice, `a ship is lost: "${ship.told}"`);

  // A base by its own name.
  const site = getTheatre('gulf').sites.find((q) => q.owner === 'usa')!;
  const known = s.state.entities.find((e) => e.kind === 'structure' && e.ownerId === nation && Math.floor(e.x / SUBTILES_PER_TILE) === site.x && Math.floor(e.y / SUBTILES_PER_TILE) === site.y)!;
  known.hp = known.maxHp;
  ms += 100_000;
  turn(() => undefined);
  turn(() => (known.hp -= 100));
  check(a.alerts.some((q) => q.kind === 'base_attack' && q.text === `${site.name} under attack`), `a base is hit: ${a.alerts.filter((q) => q.kind === 'base_attack').map((q) => q.text).join(' | ')}`);
  const gone = fall(known);
  check(gone.told === `${site.name} lost`, `a base is lost: "${gone.told}"`);
  Object.assign(engine, { say, playUi, playSfx });
  performance.now = clock;
}

console.log(`alertsTwin: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
