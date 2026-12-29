/**
 * A person who flies every FPV drone by hand, in whole battles against the computer (docs/loops/263-native-weapons-and-fpv.md, "A good hand"):
 *
 * Without flags: two battles of `alone` against Seasoned, both lost. To measure:
 *
 *   npx tsx 'src/app/play/[matchId]/game/__checks__/droneHand.ts' --seeds=1,2,3,4 --jobs=3
 *        --plays=alone,guards,both,army   --levels=medium,normal,hard   --nations=usa,china   --maps=deu,usa   --minutes=40   --purse=7500 --tireless   --verbose
 *
 * `alone`: economy, the most Drone Teams, a few guards and no army; `guards`: the same without drones. `fort` and `walls`: the same two, with every
 * other credit in turrets and missile posts at the base. `both`: the stand-in of standIn.ts, who does
 * what Field orders say, and flies besides; `snipe`: so, but harvesters before anything else; `army`: that stand-in alone. The rival has the drones setting too in all of them.
 * `--purse` lets him start with less: with a whole one the stand-in wins nine of ten battles, and nothing could add much to that.
 * The hand is the mouse of DroneRobot: it sees the picture 200 to 300 ms late. It launches as soon as a team is loaded, at whatever in sight a hit in the
 * rear takes the most money of, and turns to something better on its way. While he flies he gives no other order; with `--tireless` he does, as nobody can.
 */
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { AIDifficulty } from '@/config/ai';
import { AIR_GUARD, DRONE_TEAM } from '@/config/arsenal';
import { BIG_FIGHTS } from '@/config/bigFights';
import { PLAYABLE_COUNTRY_IDS } from '@/config/countries';
import { mayHit } from '@/config/reach';
import { vsPct } from '@/config/units';
import { Mulberry32, SUBTILES_PER_TILE as S, entityCenter, type Entity } from '@/engine';
import { isAIDifficultyId } from '@/shared/types';
import type { GameController } from '../controller';
import { DronePilot } from '../dronePilot';
import { ownEntities, seenEntities } from '../known';
import { DroneRobot } from './droneRobot';
import { playOrders, type Aid, type Battle } from './standIn';

const PLAYS = ['alone', 'guards', 'fort', 'walls', 'both', 'snipe', 'army'] as const;
type Play = (typeof PLAYS)[number];
/** Those who fly, and those without an army. */
const FLIES: readonly Play[] = ['alone', 'fort', 'both', 'snipe'];
const NO_ARMY: readonly Play[] = ['alone', 'guards', 'fort', 'walls'];
const TEAM = DRONE_TEAM.id;
const FRAME_MS = 50;

/** Without an army: what he builds, in this order. */
const BASE = ['power_plant', 'refinery', 'barracks', 'refinery', 'power_plant', 'radar', 'gun_turret', 'war_factory', 'gun_turret', 'power_plant', 'tech_center', 'refinery', 'power_plant'];
const FORT = ['power_plant', 'refinery', 'barracks', 'gun_turret', 'refinery', 'power_plant', 'gun_turret', 'gun_turret', 'radar', 'power_plant', 'gun_turret', 'missile_emplacement', 'war_factory', 'gun_turret', 'power_plant', 'tech_center', 'gun_turret', 'missile_emplacement', 'gun_turret', 'power_plant', 'gun_turret', 'missile_emplacement', 'gun_turret', 'gun_turret', 'power_plant', 'gun_turret', 'gun_turret', 'missile_emplacement', 'gun_turret', 'gun_turret'];
const GUARDS = { rifleman: 5, rocket_trooper: 3 } as const;
const HARVESTERS = 5;

interface Sorties {
  launches: number;
  spent: number;
  hits: number;
  rear: number;
  /** Credits destroyed or damaged. */
  took: number;
  teamsLost: number;
  /** What destroyed them. */
  killers: Record<string, number>;
  /** What drones destroyed, by type. */
  kills: Record<string, number>;
  ends: Record<string, number>;
  /** Main tanks and light armour destroyed by drones. */
  tanks: number;
  firstMinute: number;
  /** Air defence vehicles that the rival has trained. */
  airGuards: number;
}
/** `tireless`: he builds, trains and commands while he flies, as nobody can. `purse`: he starts with so many credits at most, where a whole purse would win nearly every battle anyway. */
type Job = Battle & { play: Play; purse: number; tireless: boolean };
interface Result extends Job {
  won: boolean;
  decided: boolean;
  minute: number;
  sorties: Sorties;
}
const add = (t: Record<string, number>, k: string) => void (t[k] = (t[k] ?? 0) + 1);
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The hand, its teams and its guards. */
class Flyer {
  private readonly rnd: () => number;
  private readonly alone: boolean;
  private readonly flies: boolean;
  private readonly pilots = new Map<number, DronePilot>();
  /** The one he flies. */
  at: DronePilot | null = null;
  private robot: DroneRobot | null = null;
  private goal: number | null = null;
  private seenGuards = new Set<number>();
  readonly sorties: Sorties = { launches: 0, spent: 0, hits: 0, rear: 0, took: 0, teamsLost: 0, killers: {}, kills: {}, ends: {}, tanks: 0, firstMinute: 0, airGuards: 0 };

  constructor(
    private readonly ctrl: GameController,
    private readonly me: string,
    private readonly issue: (cmd: unknown) => boolean,
    private readonly place: () => void,
    private readonly play: Play,
    private readonly tireless: boolean,
    seed: number,
  ) {
    this.alone = NO_ARMY.includes(play);
    this.flies = FLIES.includes(play);
    const rng = new Mulberry32(seed);
    this.rnd = () => rng.nextInt(1_000_000) / 1_000_000;
    this.watch();
  }

  private get sim() {
    return this.ctrl.sim;
  }

  /** Counts what drones of this player do. Reads everything: it is the judge, not the player. */
  private watch(): void {
    const { sim, sorties, me } = this;
    const inside = sim as unknown as { damage(t: Entity, dmg: number, source?: Entity | null, by?: string | null, ignoreArmor?: boolean, incoming?: string | null): boolean };
    const real = inside.damage.bind(sim);
    inside.damage = (t, dmg, source, by, plain, incoming) => {
      const before = t.hp;
      const stopped = real(t, dmg, source, by, plain, incoming);
      if (before <= 0 || t.flight) return stopped;
      if (incoming === 'drone' && by === me) {
        const def = t.kind === 'unit' ? sim.getUnitDef(t)! : sim.getStructureDef(t)!;
        sorties.took += (def.cost * (before - Math.max(0, t.hp))) / t.maxHp;
        if (t.hp <= 0) {
          add(sorties.kills, t.typeId);
          if (t.typeId === 'heavy_tank' || t.typeId === 'light_tank') sorties.tanks++;
        }
      }
      if (t.hp <= 0 && t.ownerId === me && t.typeId === TEAM) {
        sorties.teamsLost++;
        add(sorties.killers, incoming === 'drone' ? 'drone' : (source?.typeId ?? 'other'));
      }
      return stopped;
    };
  }

  private own(): Entity[] {
    return ownEntities(this.sim, this.me).filter((e) => e.hp > 0 && e.transportId === null);
  }

  /** Credits that a hit in its rear takes of it; 0 = no target. */
  private value(t: Readonly<Entity>): number {
    const { sim, me } = this;
    const team = sim.getPlayer(me).techTree.units[TEAM];
    const w = team.weapon!;
    if (t.hp <= 0 || t.transportId !== null || t.flight || !sim.isHostile(me, t.ownerId) || sim.isTechStructure(t) || !mayHit(w, t)) return 0;
    const def = t.kind === 'unit' ? sim.getUnitDef(t)! : sim.getStructureDef(t)!;
    const cls = t.kind === 'unit' ? sim.getUnitDef(t)!.armorClass : 'structure';
    const side = t.kind === 'unit' && cls !== 'none' ? BIG_FIGHTS.rearDamagePct : 100;
    const hit = ((((w.damage * w.sends!.count * vsPct(w, cls)) / 100) * (100 - t.armor)) / 100) * (side / 100);
    return ((this.play === 'snipe' && t.typeId === 'harvester' ? 10 : 1) * def.cost * Math.min(t.hp, hit)) / t.maxHp;
  }

  /** Share of the drones that get through what he sees around it, a guess from the guns' own figures. */
  private through(t: Readonly<Entity>): number {
    const { sim, me } = this;
    const { sends } = sim.getPlayer(me).techTree.units[TEAM].weapon!;
    const drone = sim.getPlayer(me).techTree.units[sends!.unit];
    const at = entityCenter(t);
    let hurt = 0;
    for (const e of seenEntities(sim, sim.getVisibility(me), me)) {
      if (!sim.isHostile(me, e.ownerId) || e.hp <= 0) continue;
      const gun = e.kind === 'unit' ? sim.getUnitDef(e)?.droneGun : sim.getStructureDef(e)?.droneGun;
      const c = entityCenter(e);
      if (gun && Math.hypot(c.x - at.x, c.y - at.y) <= gun.reachTiles * S) hurt += (gun.damage * ((gun.reachTiles * S) / drone.speed)) / gun.ticks;
    }
    return 1 / (1 + hurt / (drone.hp * sends!.count));
  }

  private targets(): Readonly<Entity>[] {
    const { sim, me } = this;
    return seenEntities(sim, sim.getVisibility(me), me).filter((e) => this.value(e) > 0);
  }

  step(): void {
    const { sim } = this;
    if (sim.state.phase !== 'running') return;
    const free = this.tireless || !this.at;
    if (this.alone && free && sim.tick % 40 === 0) this.build();
    for (const e of sim.state.entities) {
      if (e.typeId !== AIR_GUARD.id || e.ownerId === this.me || this.seenGuards.has(e.id)) continue;
      this.seenGuards.add(e.id);
      this.sorties.airGuards++;
    }
    if (!this.flies) return;
    if (free && sim.tick % 40 === 20) this.train();
    if (this.at) this.fly(this.at);
    else if (sim.tick % 5 === 0) this.launch();
    if (free && sim.tick % 40 === 30) this.march();
  }

  private build(): void {
    const { sim, me, ctrl } = this;
    const p = sim.getPlayer(me);
    const own = this.own();
    const have = (id: string) => own.filter((e) => e.typeId === id).length + own.reduce((n, e) => n + e.productionQueue.filter((q) => q === id).length, 0);
    const need = new Map<string, number>();
    const next = (this.play === 'fort' || this.play === 'walls' ? FORT : BASE).find((id) => {
      need.set(id, (need.get(id) ?? 0) + 1);
      return have(id) < need.get(id)!;
    });
    if (next && p.credits >= p.techTree.structures[next].cost) {
      ctrl.buildFromOrders(next);
      this.place();
    }
    const spare = p.credits - 300;
    for (const [id, n] of [['harvester', HARVESTERS], ...Object.entries(GUARDS)] as [string, number][]) if (have(id) < n && spare > p.techTree.units[id].cost) return ctrl.queueUnitSpread(id, 1);
  }

  private train(): void {
    const { sim, me, ctrl } = this;
    const limit = sim.unitLimit(me, TEAM);
    const p = sim.getPlayer(me);
    if (limit && limit.have < limit.most && p.credits >= p.techTree.units[TEAM].cost && this.own().some((e) => e.typeId === 'radar' && e.complete)) ctrl.queueUnitSpread(TEAM, 1);
  }

  private pilotOf(team: Entity): DronePilot {
    const { sim, me } = this;
    let pilot = this.pilots.get(team.id);
    if (!pilot) {
      pilot = new DronePilot(
        {
          sim, seatId: me, nationId: me, send: (cmd) => this.issue(cmd), lag: () => 1,
          release: (unitId) => void this.issue({ type: 'RELEASE_UNIT', unitId }),
          sees: (e) => seenEntities(sim, sim.getVisibility(me), me).includes(e),
        },
        { heightAt: () => 0, roofOf: () => 1, unitSize: () => null },
        team.id,
      );
      this.pilots.set(team.id, pilot);
    }
    return pilot;
  }

  /** The dearest thing in sight that a loaded team reaches. */
  private launch(): void {
    const { sim, me } = this;
    const { cost } = sim.getPlayer(me).techTree.units[TEAM].weapon!.sends!;
    if (sim.getPlayer(me).credits < cost) return;
    const teams = this.own().filter((e) => e.typeId === TEAM && e.cooldown === 0);
    if (!teams.length) return;
    let best: { team: Entity; t: Readonly<Entity>; worth: number } | null = null;
    for (const t of this.targets()) {
      const worth = this.value(t) * this.through(t);
      if (worth < cost || (best && worth <= best.worth)) continue;
      const team = teams.find((c) => {
        const f = sim.droneForecast(c.id, t.id);
        return f?.tiles === 0 && !f.jammed;
      });
      if (team) best = { team, t, worth };
    }
    if (!best) return;
    const pilot = this.pilotOf(best.team);
    pilot.targetId = best.t.id;
    if (!pilot.press()) return;
    this.at = pilot;
    this.goal = best.t.id;
    this.robot = new DroneRobot('mouse', best.t.kind === 'unit' && this.through(best.t) > 0.7 ? 'rear' : 'straight', this.rnd);
    this.sorties.launches++;
    this.sorties.spent += cost;
    this.sorties.firstMinute ||= sim.tick / 1200;
  }

  /** One tick of a flight: he looks at what he wants to hit, not at what the box is on. */
  private fly(pilot: DronePilot): void {
    const { sim, sorties } = this;
    pilot.afterStep(0, 0, 0);
    pilot.frame(FRAME_MS / 1000, 1);
    if (pilot.phase === 'flight') {
      const d = pilot.drone!;
      let goal = this.goal === null ? undefined : sim.getEntity(this.goal);
      if (!pilot.committed && sim.tick % 10 === 0) {
        // Something better on the way, or the first is gone.
        const worth = goal ? this.value(goal) : 0;
        const other = this.targets()
          .map((t) => ({ t, worth: this.value(t), far: Math.hypot(entityCenter(t).x - d.x, entityCenter(t).y - d.y) / S }))
          .filter(({ far }) => far > 4 && far < 14)
          .sort((a, b) => b.worth - a.worth)[0];
        if (other && other.worth > worth * 1.3) [goal, this.goal] = [other.t as Entity, other.t.id];
      }
      if (!goal) return;
      const c = entityCenter(goal);
      const [dx, dz] = [c.x / S - pilot.fpv.x, c.y / S - pilot.fpv.z];
      const aside = turn(Math.atan2(dz, dx) - pilot.lookYaw);
      const mine = pilot.targetId === goal.id;
      const a = this.robot!.see(sim.tick / 20, {
        aside, on: Math.abs(aside) < 0.6, tiles: Math.hypot(dx, dz), to: pilot.to, open: mine && pilot.open, flying: true, committed: pilot.committed,
        aspect: turn((goal.heading * Math.PI) / 128 - Math.atan2(-dz, -dx)),
      }, FRAME_MS / 1000);
      pilot.turn(a.yaw, 0);
      if (a.boost) pilot.boost();
      if (a.fire) pilot.press();
      return;
    }
    if (pilot.launching || pilot.flying) return;
    if (pilot.end) {
      add(sorties.ends, pilot.end.why);
      if (pilot.end.why === 'hit') sorties.hits++;
      if (pilot.end.side === 'rear') sorties.rear++;
    } else {
      add(sorties.ends, 'refused');
      sorties.launches--;
      sorties.spent -= sim.getPlayer(this.me).techTree.units[TEAM].weapon!.sends!.cost;
    }
    pilot.release();
    pilot.end = null;
    this.at = null;
    // He is above again: the team is free for other orders.
    this.issue({ type: 'RELEASE_UNIT', unitId: pilot.teamId });
    this.pilots.delete(pilot.teamId);
  }

  /** Teams go where a drone reaches something, and away from guns; without an army the guards go before them, as their eyes. */
  private march(): void {
    const { sim, me } = this;
    const own = this.own();
    const teams = own.filter((e) => e.typeId === TEAM && e.drive === null);
    if (!teams.length) return;
    const reach = sim.getPlayer(me).techTree.units[TEAM].weapon!.rangeTiles;
    const home = sim.getPlayer(me).spawn;
    const foe = sim.state.players.find((p) => sim.isHostile(me, p.id) && !p.defeated)?.spawn;
    if (!foe) return;
    const tile = (e: Readonly<Entity>) => ({ x: entityCenter(e).x / S, y: entityCenter(e).y / S });
    const gap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
    const seen = this.targets();
    const armed = seenEntities(sim, sim.getVisibility(me), me).filter((e) => sim.isHostile(me, e.ownerId) && e.kind === 'unit' && !e.flight && sim.getUnitDef(e)?.weapon);
    const goal = seen.length ? tile(seen.reduce((a, b) => (this.value(b) / (10 + gap(tile(b), tile(teams[0]))) > this.value(a) / (10 + gap(tile(a), tile(teams[0]))) ? b : a))) : foe;
    const from = (to: { x: number; y: number }, tiles: number) => {
      const len = Math.max(1, gap(home, to));
      const k = Math.min(1, tiles / len);
      return { x: Math.round(to.x + (home.x - to.x) * k), y: Math.round(to.y + (home.y - to.y) * k) };
    };
    const go = (e: Entity, to: { x: number; y: number }) => {
      if (gap(e.moveTarget && e.order === 'move' ? e.moveTarget : tile(e), to) > 3) this.issue({ type: 'MOVE', unitIds: [e.id], target: to });
    };
    // All of them, as one is no use without the others.
    const together = teams.length >= (sim.unitLimit(me, TEAM)?.most ?? 1);
    for (const t of teams) {
      const near = armed.find((e) => gap(tile(e), tile(t)) < 9);
      if (near) go(t, home);
      else if (together || !this.alone) go(t, from(goal, this.alone ? reach - 4 : reach - 2));
    }
    if (!this.alone || !together) return;
    for (const g of own) if (g.typeId in GUARDS && g.order !== 'attack') go(g, from(goal, seen.length ? 14 : 8));
  }
}

export async function playHand(job: Job): Promise<Result> {
  const alone = NO_ARMY.includes(job.play);
  let flyer: Flyer | null = null;
  const aid: Aid = {
    rules: { drones: true },
    frameMs: FRAME_MS,
    leaves: (label) => (!job.tireless && !!flyer?.at) || (alone && !/^Defend|^Deploy/.test(label)),
    begin: ({ ctrl, me, issue, place }) => {
      // The page would take back a drone that it does not show in flight.
      Object.assign(ctrl.views, { reconcile: () => {} });
      const nation = ctrl.sim.getPlayer(me);
      nation.credits = Math.min(nation.credits, job.purse);
      flyer = new Flyer(ctrl, me, issue, place, job.play, job.tireless, job.seed);
      return () => flyer!.step();
    },
  };
  const { won, decided, minute } = await playOrders(job, aid);
  return { ...job, won, decided, minute, sorties: flyer!.sorties };
}

const flag = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const list = (name: string, fallback: string) => flag(name, fallback).split(',').filter(Boolean);
const has = (name: string) => process.argv.includes(`--${name}`);

function schedule(): Job[] {
  const maps = list('maps', 'random,deu,usa,irn');
  const nations = list('nations', PLAYABLE_COUNTRY_IDS.join());
  return list('plays', 'alone,guards,both,army').flatMap((play) => list('levels', 'medium,normal,hard').flatMap((level) => list('seeds', '1,2,3,4').map(Number).flatMap((seed) => nations.map((nation, i): Job => {
    assert.ok(PLAYS.includes(play as Play) && isAIDifficultyId(level), `${play}, ${level}`);
    const others = PLAYABLE_COUNTRY_IDS.filter((c) => c !== nation);
    return { play: play as Play, level: level as AIDifficulty, seed, nation, rival: others[seed % others.length], mapId: maps[(seed + i) % maps.length], minutes: Number(flag('minutes', '40')), purse: Number(flag('purse', '1000000')), tireless: has('tireless'), operation: null, without: [], added: [], log: false, list: false };
  }))));
}

const sum = (rs: readonly Result[], of: (r: Result) => number) => rs.reduce((n, r) => n + of(r), 0);
const words = (rs: readonly Result[], of: (s: Sorties) => Record<string, number>) => {
  const all: Record<string, number> = {};
  for (const r of rs) for (const [k, n] of Object.entries(of(r.sorties))) all[k] = (all[k] ?? 0) + n;
  return Object.entries(all).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
};

function say(rs: readonly Result[]): void {
  const share = (some: readonly Result[]) => `${some.filter((r) => r.won).length}/${some.length}`;
  const { play, level } = rs[0];
  const won = rs.filter((r) => r.won).length;
  const n = (of: (s: Sorties) => number) => sum(rs, (r) => of(r.sorties));
  const minutes = sum(rs, (r) => r.minute);
  console.log(`\n${play}, ${level}: won ${share(rs)} = ${Math.round((100 * won) / rs.length)}% (+-${Math.round(100 * Math.sqrt((won / rs.length) * (1 - won / rs.length) / rs.length))}), ${rs.filter((r) => !r.decided).length} undecided, ${(minutes / rs.length).toFixed(1)} min; ${PLAYABLE_COUNTRY_IDS.map((c) => `${c} ${share(rs.filter((r) => r.nation === c))}`).join(', ')}`);
  console.log(`  ${(n((s) => s.airGuards) / rs.length).toFixed(1)} air defence vehicles of the rival in a battle`);
  if (!n((s) => s.launches)) return;
  const flown = sum(rs.filter((r) => r.sorties.launches), (r) => r.minute - r.sorties.firstMinute);
  console.log(`  ${(n((s) => s.launches) / rs.length).toFixed(0)} launches a battle (first at ${(n((s) => s.firstMinute) / rs.length).toFixed(1)} min), ${Math.round((100 * n((s) => s.hits)) / n((s) => s.launches))}% hit, ${Math.round((100 * n((s) => s.rear)) / Math.max(1, n((s) => s.hits)))}% of those the rear; $${Math.round(n((s) => s.took) / n((s) => s.launches))} a launch, $1 takes $${(n((s) => s.took) / n((s) => s.spent)).toFixed(2)}`);
  console.log(`  tanks destroyed by drones: ${(n((s) => s.tanks) / flown).toFixed(2)} a minute from the first launch on; ${(n((s) => s.teamsLost) / rs.length).toFixed(1)} teams lost in a battle`);
  console.log(`  ends: ${words(rs, (s) => s.ends)}\n  destroyed: ${words(rs, (s) => s.kills)}\n  teams lost to: ${words(rs, (s) => s.killers)}`);
}

/** In every `check:all`. A hand that could not hit anything would prove nothing. */
async function check(): Promise<void> {
  const jobs = schedule().filter((j) => j.play === 'alone' && j.level === 'normal' && j.seed === 1 && ['usa', 'united_kingdom'].includes(j.nation));
  assert.equal(jobs.length, 2, 'setup');
  const done = [];
  for (const job of jobs) done.push(await playHand(job));
  say(done);
  assert.ok(sum(done, (r) => r.sorties.launches) >= 40 && sum(done, (r) => r.sorties.hits) >= 12, 'he hardly flies');
  assert.ok(done.every((r) => r.decided && !r.won), 'Drone Teams and a good hand beat Seasoned without an army, or hold it off for good');
  console.log('droneHand: ok');
  process.exit(0); // the controller's timers would keep it alive
}

async function main(): Promise<void> {
  const queue = schedule();
  const done: Result[] = [];
  await Promise.all(Array.from({ length: Math.min(queue.length, Number(flag('jobs', '2'))) }, () => new Promise<void>((resolve, reject) => {
    const child = fork(fileURLToPath(import.meta.url), ['--worker'], { execArgv: process.execArgv });
    const next = () => {
      const job = queue.shift();
      if (job) child.send(job);
      else child.disconnect();
    };
    child.on('message', (r: Result) => {
      done.push(r);
      if (has('verbose')) console.log(`${r.play} ${r.level} ${r.mapId} seed ${r.seed} ${r.nation} v ${r.rival}: ${r.won ? 'won' : r.decided ? 'lost' : 'undecided'} at ${r.minute.toFixed(1)}; ${JSON.stringify(r.sorties)}`);
      next();
    });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`a worker exited with ${code}`))));
    next();
  })));
  for (const play of PLAYS) for (const level of list('levels', 'medium,normal,hard')) {
    const rs = done.filter((r) => r.play === play && r.level === level);
    if (rs.length) say(rs);
  }
}

if (has('worker')) {
  process.on('message', (job: Job) => void playHand(job).then((r) => process.send!(r)));
  process.on('disconnect', () => process.exit(0));
} else void (process.argv.length > 2 ? main() : check());
