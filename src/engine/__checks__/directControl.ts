/**
 * Direct control (DRIVE / FIRE_AT / RELEASE_UNIT, SIM_VERSION 77), run by test:determinism:
 * heading maths against Math.sin / atan2, course and speed, predictDrive == the sim, sliding, corners,
 * water, map edge, naval and air rules, range and rate of fire equal to an ordinary ATTACK, aim line,
 * ground splash, fog, allies, group orders, boarding, deaths, seat and role loss, junk input, and two
 * sims fed the same random commands in different arrival order; and (SIM_VERSION 79) steady aim, hulls that
 * turn slowly, every class's ability, and the brake when a seat falls silent.
 */

import { compareCommands, keepLatestHeld, RELAY_SEAT_ID, type GameCommand, type MatchConfig, type MatchSeat } from '@/shared/types';
import { ROLE_MILITARY, ROLE_MINING, ROLE_PREMIER, ROLE_PRESIDENT } from '@/shared/roles';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import { ABILITIES, DRIVEN_BONUS, abilityOf, drivenWeapon } from '@/config/driving';
import { Simulation } from '../Simulation';
import { LockstepLoop } from '../LockstepLoop';
import { DRIVE_ABANDON_TICKS, DRIVE_BODY_RADIUS, DRIVE_KEEPALIVE_TICKS, DRIVE_SILENCE_TICKS } from '../constants';
import { TRIG_ONE, headingCos, headingOf, headingSin, predictDrive, type DrivePose } from '../drive';
import { Mulberry32 } from '../prng';
import { Terrain, isTilePassable, type Entity, type PlayerState } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: directControl: ${msg}`);
  process.exit(1);
}
function ok(cond: unknown, msg: string): asserts cond {
  if (!cond) fail(msg);
}

type Priv = {
  spawnUnitNear: (p: PlayerState, def: unknown, near: Entity) => Entity;
  placeStructure: (p: PlayerState, def: unknown, x: number, y: number, complete: boolean) => Entity;
  damage: (t: Entity, dmg: number, source: Entity | null) => void;
  updateFog: () => void;
};

const seat = (id: string, nationId: string, roles: number, order: number): MatchSeat => ({ id, name: id, nationId, roles, order, kind: 'human' });
const SEATS = [
  seat('a-mil', 'n-0', ROLE_MILITARY | ROLE_PRESIDENT, 0),
  seat('a-mine', 'n-0', ROLE_MINING | ROLE_PREMIER, 1),
  seat('b-all', 'n-1', 15, 0),
];
const config = (seats?: MatchSeat[], rules: Partial<MatchConfig> = {}): MatchConfig => ({
  ...rules,
  matchId: 'DRIVE',
  matchSeed: 11,
  tickRateHz: 20,
  inputDelayTicks: 1,
  mapId: 'random',
  // A third nation keeps the match (and a nation without seats) running.
  players: ['usa', 'russia', 'china'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
  ...(seats ? { seats } : {}),
});

type Body = { type: GameCommand['type'] } & Record<string, unknown>;

/** A match on a map turned into one empty meadow (yards and starting units kept in their corners). */
export class Field {
  readonly sim: Simulation;
  readonly priv: Priv;
  readonly a: PlayerState;
  readonly b: PlayerState;
  private seq = 0;
  constructor(seats?: MatchSeat[], rules?: Partial<MatchConfig>) {
    this.sim = new Simulation(config(seats, rules));
    this.priv = this.sim as unknown as Priv;
    this.a = this.sim.getPlayer('n-0');
    this.b = this.sim.getPlayer('n-1');
    this.sim.state.tiles.fill(Terrain.Grass);
    this.sim.state.ore.fill(0);
    // Nobody else interferes: every starting unit is gone.
    for (const e of this.sim.state.entities) if (e.kind === 'unit') e.hp = 0;
    this.step();
  }
  unit(p: PlayerState, typeId: string, tx: number, ty: number): Entity {
    const def = p.techTree.units[typeId];
    ok(def, `setup: ${p.countryId} has no ${typeId}`);
    const u = this.priv.spawnUnitNear(p, def, this.sim.state.entities[0]);
    u.x = u.prevX = tx * S + S / 2;
    u.y = u.prevY = ty * S + S / 2;
    this.priv.updateFog();
    return u;
  }
  structure(p: PlayerState, typeId: string, tx: number, ty: number): Entity {
    return this.priv.placeStructure(p, p.techTree.structures[typeId], tx, ty, true);
  }
  wall(p: PlayerState, tx: number, ty: number): Entity {
    return this.structure(p, 'power_plant', tx, ty);
  }
  step(...cmds: [string, Body][]): void {
    this.sim.step(cmds.map(([playerId, c]) => ({ ...c, playerId, tick: this.sim.tick + 1, seq: this.seq++ }) as unknown as GameCommand));
  }
  drive(u: Entity, heading: number | null, throttle: number, who = 'n-0'): void {
    this.step([who, { type: 'DRIVE', unitId: u.id, heading, throttle }]);
  }
  /** `n` ticks; whoever drives repeats its throttle as a client does, so that its unit does not brake. */
  run(n: number): void {
    for (let i = 0; i < n; i++) {
      const { tick } = this.sim;
      this.step(
        ...this.sim.state.entities
          .filter((e) => e.drive && tick - e.drive.heardTick >= DRIVE_KEEPALIVE_TICKS)
          .map((e): [string, Body] => [this.sim.state.seats[e.drive!.seatIndex].id, { type: 'DRIVE', unitId: e.id, heading: null, throttle: e.drive!.throttle }]),
      );
    }
  }
  /** `n` ticks in which nobody sends anything. */
  silence(n: number): void {
    for (let i = 0; i < n; i++) this.step();
  }
}

function checkMaths(): void {
  for (let h = 0; h < 256; h++) {
    const rad = (h * Math.PI) / 128;
    ok(headingSin(h) === Math.round(TRIG_ONE * Math.sin(rad)) + 0 && headingCos(h) === Math.round(TRIG_ONE * Math.cos(rad)) + 0, `sine table wrong at ${h}`);
    ok(headingOf(headingCos(h), headingSin(h)) === h, `headingOf does not invert heading ${h}`);
  }
  const rng = new Mulberry32(5);
  for (let i = 0; i < 5000; i++) {
    const dx = (rng.nextU32() % 4001) - 2000;
    const dy = (rng.nextU32() % 4001) - 2000;
    if (dx === 0 && dy === 0) continue;
    const exact = (Math.atan2(dy, dx) * 128) / Math.PI;
    const off = Math.abs(((headingOf(dx, dy) - exact + 384) % 256) - 128);
    ok(off < 0.51, `headingOf(${dx}, ${dy}) is ${off} steps off`);
  }
}

function checkMovement(): void {
  const f = new Field();
  const tank = f.unit(f.a, 'light_tank', 30, 30);
  const speed = f.sim.getUnitDef(tank)!.speed;
  // Every course: straight, at the unit's own speed; reverse at half of it; and exactly as predicted.
  for (let h = 0; h < 256; h += 5) {
    for (const throttle of [1, -1] as const) {
      const x0 = tank.x;
      const y0 = tank.y;
      let pose: DrivePose | undefined;
      const n = 30;
      for (let i = 0; i < n; i++) {
        pose = predictDrive(f.sim.state, tank, h, throttle, pose);
      }
      f.drive(tank, h, throttle);
      f.run(n - 1);
      ok(pose && pose.x === tank.x && pose.y === tank.y && tank.heading === h, `predictDrive differs from the sim at heading ${h}`);
      const v = throttle > 0 ? speed : -(speed >> 1);
      const ex = (Math.cos((h * Math.PI) / 128) * v * n);
      const ey = (Math.sin((h * Math.PI) / 128) * v * n);
      ok(Math.abs(tank.x - x0 - ex) < 3 && Math.abs(tank.y - y0 - ey) < 3, `heading ${h} throttle ${throttle}: moved ${tank.x - x0},${tank.y - y0}, expected ${ex.toFixed(0)},${ey.toFixed(0)}`);
      tank.x = tank.y = 30 * S + 128;
    }
  }
  f.drive(tank, null, 0);
  const at = [tank.x, tank.y];
  f.run(5);
  ok(tank.x === at[0] && tank.y === at[1], 'throttle 0 still moves');

  // Wall: slides along it, never into it; head-on it stops.
  f.wall(f.a, 33, 26);
  const w = f.sim.state.entities.at(-1)!;
  for (let y = 24; y < 40; y++) f.sim.state.tiles[y * f.sim.state.width + 34] = Terrain.Rock;
  tank.x = 31 * S;
  tank.y = 34 * S + 128;
  f.drive(tank, 0, 1);
  f.run(60);
  ok(tank.x + DRIVE_BODY_RADIUS < 34 * S && tank.x > 33 * S && tank.y === 34 * S + 128, `head-on into rock ended at ${tank.x / S},${tank.y / S}`);
  f.drive(tank, 224, 1); // north-east: pressed against the rock, it goes north until the building
  f.run(120);
  ok(tank.x + DRIVE_BODY_RADIUS < 34 * S && tank.y < 32 * S && tank.y - DRIVE_BODY_RADIUS >= w.y + w.tileH * S, `did not slide north to the building: ${tank.x / S},${tank.y / S}`);
  f.drive(tank, 96, 1);
  f.run(20);
  ok(tank.x < 33 * S && tank.y > 29 * S, 'cannot leave the corner');

  // Catching only a corner: it eases round.
  f.sim.state.tiles.fill(Terrain.Grass);
  f.sim.state.tiles[20 * f.sim.state.width + 40] = Terrain.Rock;
  tank.x = 37 * S;
  tank.y = 21 * S + 20;
  f.drive(tank, 0, 1);
  f.run(60);
  ok(tank.x > 41 * S, `hung on a corner at ${tank.x / S},${tank.y / S}`);

  // A building placed against (and over) a driven unit: pushed out, not stuck, still driven.
  tank.x = 40 * S + 128;
  tank.y = 40 * S + 128;
  f.wall(f.a, 40, 40);
  ok(isTilePassable(f.sim.state, Math.floor(tank.x / S), Math.floor(tank.y / S)) && tank.drive, 'left inside a new building');

  // Random driving through a maze of every terrain: the centre never stands on a forbidden tile.
  const rng = new Mulberry32(99);
  const { width: W, height: H, tiles } = f.sim.state;
  for (let i = 0; i < W * H; i++) tiles[i] = [Terrain.Grass, Terrain.Grass, Terrain.Grass, Terrain.Rock, Terrain.Water, Terrain.Beach, Terrain.Ford, Terrain.River][rng.nextU32() % 8];
  const boat = f.unit(f.a, Object.keys(f.a.techTree.units).find((id) => f.a.techTree.units[id].movement === 'naval')!, 50, 50);
  const land = f.unit(f.b, 'light_tank', 20, 45);
  tiles[50 * W + 50] = Terrain.Water;
  tiles[45 * W + 20] = Terrain.Grass;
  const heli = f.unit(f.a, Object.keys(f.a.techTree.units).find((id) => f.a.techTree.units[id].category === 'aircraft')!, 2, 2);
  const seen = new Set<number>();
  // One seat drives one unit, so the boat and the helicopter take turns.
  for (const ship of [boat, heli]) {
    for (let t = 0; t < 1500; t++) {
      const cmds: [string, Body][] = [];
      if (t % 12 === 0) cmds.push(['n-0', { type: 'DRIVE', unitId: ship.id, heading: rng.nextU32() % 256, throttle: rng.nextU32() % 4 ? 1 : -1 }]);
      if (t % 12 === 6) cmds.push(['n-1', { type: 'DRIVE', unitId: land.id, heading: rng.nextU32() % 256, throttle: rng.nextU32() % 4 ? 1 : -1 }]);
      f.step(...cmds);
      const li = Math.floor(land.y / S) * W + Math.floor(land.x / S);
      seen.add(li);
      for (const [cx, cy] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const bx = Math.floor((land.x + cx * DRIVE_BODY_RADIUS) / S);
        const by = Math.floor((land.y + cy * DRIVE_BODY_RADIUS) / S);
        ok(isTilePassable(f.sim.state, bx, by), `tick ${t}: the tank's body is in terrain ${tiles[by * W + bx]}`);
      }
      const st = tiles[Math.floor(boat.y / S) * W + Math.floor(boat.x / S)];
      ok(st === Terrain.Water || st === Terrain.River, `the ship stands on terrain ${st}`);
      ok(heli.x >= 0 && heli.y >= 0 && heli.x < W * S && heli.y < H * S, 'the helicopter left the map');
    }
  }
  ok(seen.size > 20, `the tank only ever saw ${seen.size} tiles`);
  // Aircraft fly over rock and stop at the edge.
  f.drive(heli, 160, 1);
  f.run(1500);
  ok(heli.x < S && heli.y < S, `the helicopter did not reach the corner over the maze: ${heli.x / S},${heli.y / S}`);
}

/** Ticks on which `u` fired over `n` ticks, by a driven trigger or by an ordinary ATTACK. */
function shots(f: Field, u: Entity, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    f.step();
    if (u.lastFireTick === f.sim.tick) out.push(i);
  }
  return out;
}

function checkFiring(): void {
  const f = new Field();
  const { a, b, sim } = f;
  const tank = f.unit(a, 'light_tank', 20, 40);
  const foe = f.unit(b, 'mcv', 24, 40);
  foe.hp = foe.maxHp = 1_000_000;
  const base = sim.getUnitDef(tank)!.weapon!;
  const w = drivenWeapon(base);
  ok(w.rangeTiles > base.rangeTiles && w.damage >= base.damage && w.cooldownTicks < base.cooldownTicks && drivenWeapon(base) === w, 'driving gives no advantage');
  const fireAt = (aim: unknown, u = tank): [string, Body] => ['n-0', { type: 'FIRE_AT', unitId: u.id, aim }];

  // The driven weapon's own rate, faster than an ordinary attack, however often the trigger is sent or control changes hands.
  f.step(['n-0', { type: 'ATTACK', unitIds: [tank.id], targetId: foe.id }]);
  const plain = shots(f, tank, 200).length;
  let last = tank.lastFireTick;
  let held = 0;
  for (let i = 0; i < 200; i++) {
    const c: [string, Body][] = [fireAt(foe.id), fireAt({ x: foe.x, y: foe.y })];
    if (i % 7 === 3) c.unshift(['n-0', { type: 'RELEASE_UNIT', unitId: tank.id }]);
    f.step(...c);
    if (tank.lastFireTick === sim.tick) {
      held++;
      ok(sim.tick - last >= w.cooldownTicks, `fired after ${sim.tick - last} ticks, cooldown ${w.cooldownTicks}`);
      last = sim.tick;
    }
  }
  const due = Math.floor(200 / w.cooldownTicks);
  ok(plain > 3 && held > plain && Math.abs(held - due) <= 1, `driven fire ${held} shots (${due} due), ATTACK ${plain}`);

  // Range: exactly the driven weapon's, and the unit never walks to the target.
  foe.x = tank.x + w.rangeTiles * S + S / 2 + 1;
  const hp = foe.hp;
  const x = tank.x;
  f.step(fireAt(foe.id));
  f.run(60);
  ok(foe.hp === hp && tank.x === x, 'hit or chased a target out of range');
  foe.x--;
  f.run(w.cooldownTicks + 1);
  ok(foe.hp < hp, 'a target exactly at the edge of the range is not hit');

  // Aim line: the hostile nearest the line, the near one of two on it, nothing behind or well off it.
  f.step(['n-0', { type: 'FIRE_AT', unitId: tank.id, aim: null }]);
  const ready = () => {
    f.run(w.cooldownTicks + 1);
    ok(sim.tick - tank.lastFireTick > w.cooldownTicks, 'fires with the trigger released');
  };
  const shotAt = (aim: unknown): number | null => {
    ready();
    f.step(fireAt(aim));
    ok(tank.lastFireTick === sim.tick, 'the trigger did not fire');
    const id = tank.lastFireTargetId;
    f.step(fireAt(null));
    return id;
  };
  const place = (u: Entity, dx: number, dy: number) => {
    u.x = u.prevX = tank.x + Math.round(dx * S);
    u.y = u.prevY = tank.y + Math.round(dy * S);
  };
  const near = f.unit(b, 'mcv', 22, 40);
  near.hp = near.maxHp = 1_000_000;
  place(foe, 4, 0);
  place(near, 2, 0.1);
  ok(shotAt({ x: tank.x + 1000, y: tank.y }) === near.id, 'of two on the line the far one was hit');
  place(near, 2, 0.6);
  ok(shotAt({ x: tank.x + 1000, y: tank.y }) === foe.id, 'the unit off the line was hit instead of the one on it');
  place(near, 2, 1.5);
  place(foe, -3, 0);
  ok(shotAt({ x: tank.x + 5000, y: tank.y }) === null, 'hit something behind or well off the line');
  const aim = tank.lastFireAim;
  ok(aim && aim.x === tank.x + w.rangeTiles * S + S / 2 && aim.y === tank.y, 'a far ground shot is not cut to the range');
  const farWall = f.wall(b, 23, 39);
  ok(shotAt({ x: tank.x + 1000, y: tank.y }) === farWall.id, 'a building across the line is not hit');
  ok(shotAt({ x: tank.x - 1000, y: tank.y }) === foe.id, 'a building behind the gun is hit');
  farWall.hp = 0;
  f.step();

  // Allies and own units are never hit, not even on the line.
  const own = f.unit(a, 'mcv', 22, 40);
  own.hp = own.maxHp;
  place(near, 30, 0);
  place(foe, 30, 1);
  ok(shotAt(own.id === 0 ? null : { x: own.x, y: own.y }) === null && own.hp === own.maxHp, 'hit an own unit');
  f.step(fireAt(own.id));
  f.run(w.cooldownTicks * 2);
  ok(own.hp === own.maxHp && sim.tick - tank.lastFireTick >= w.cooldownTicks, 'fired at an own unit by id');

  // Fog: neither the line, the id nor the splash of a ground shot reaches what the nation does not see.
  const gun = f.unit(a, 'artillery', 20, 50);
  const gw = drivenWeapon(sim.getUnitDef(gun)!.weapon!);
  ok(gw.splashTiles > 0 && gw.rangeTiles > gun.sightTiles + 1, 'setup: artillery no longer outranges its sight');
  const hidden = f.unit(b, 'mcv', 20 + gw.rangeTiles, 50);
  hidden.hp = hidden.maxHp = 1_000_000;
  for (const o of [tank, own]) o.x = o.prevX = 2 * S; // no other eyes nearby
  f.run(5);
  const spotted = () => sim.getVisibility('n-0')[Math.floor(hidden.y / S) * sim.state.width + Math.floor(hidden.x / S)] === 2;
  ok(!spotted(), 'setup: the target is in sight');
  const before = [hidden.hp, a.unitsKilled];
  f.step(fireAt(hidden.id, gun));
  f.run(100);
  ok(gun.lastFireTick < 0, 'fired at a hidden target by id');
  f.step(fireAt({ x: hidden.x, y: hidden.y }, gun));
  f.run(200);
  ok(gun.lastFireTick > 0 && gun.lastFireTargetId === null && hidden.hp === before[0] && !spotted(), 'a blind ground shot hit or revealed a hidden unit');
  const spotter = f.unit(a, 'rifleman', 20 + gw.rangeTiles - 3, 52);
  spotter.holdPosition = true;
  const beside = f.unit(b, 'mcv', 20 + gw.rangeTiles, 51);
  beside.hp = beside.maxHp = 1_000_000;
  f.run(100);
  ok(spotted() && hidden.hp < before[0], 'a spotted unit is still safe');
  spotter.x = spotter.prevX = 2 * S;
  // Past the aim assist, within the splash.
  const bare = { x: hidden.x - 60, y: hidden.y - 200 };
  beside.hp = 0;
  const spotter2 = f.unit(a, 'mcv', 20 + gw.rangeTiles - 3, 48);
  const h0 = hidden.hp;
  f.step(fireAt(bare, gun));
  f.run(170);
  ok(gun.lastFireTargetId === null && hidden.hp < h0, 'ground splash does not hurt a visible hostile');
  spotter2.hp = 0;
}

/** Damage of one driven shot by the side it meets, and what a driven target is spared. */
function checkBonus(): void {
  const f = new Field();
  const gun = f.unit(f.a, 'light_tank', 20, 40);
  const foe = f.unit(f.b, 'light_tank', 24, 40);
  foe.holdPosition = true;
  const w = drivenWeapon(f.sim.getUnitDef(gun)!.weapon!);
  const hurt = (heading: number): number => {
    f.run(w.cooldownTicks + 1);
    foe.hp = foe.maxHp = 100_000;
    foe.heading = heading;
    f.step(['n-0', { type: 'FIRE_AT', unitId: gun.id, aim: foe.id }]);
    const lost = foe.maxHp - foe.hp;
    f.step(['n-0', { type: 'FIRE_AT', unitId: gun.id, aim: null }]);
    return lost;
  };
  // The shot flies east: a target looking west meets it with its front.
  gun.hp = gun.maxHp = 1_000_000;
  f.drive(gun, 0, 0);
  f.drive(foe, 128, 0, 'n-1');
  const [front, flank, rear] = [hurt(128), hurt(64), hurt(0)];
  const about = (v: number, pct: number) => Math.abs(v - (front * pct) / 100) <= 2;
  ok(front > 0 && about(flank, DRIVEN_BONUS.flankDamagePct) && about(rear, DRIVEN_BONUS.rearDamagePct), `front ${front}, flank ${flank}, rear ${rear}`);
  f.step(['n-1', { type: 'RELEASE_UNIT', unitId: foe.id }]);
  gun.x = gun.prevX = foe.x - 3 * S;
  const idle = hurt(128);
  ok(front <= idle && Math.abs(front - (idle * DRIVEN_BONUS.damageTakenPct) / 100) <= 2, `a driven target takes ${front}, an idle one ${idle}`);
}

/** Steady aim, slow hulls, abilities, and the brake of a silent seat. */
function checkSkill(): void {
  const f = new Field();
  const { sim, a, b } = f;
  const wall = (typeId: string, x: number, y: number, p = b): Entity => {
    const u = f.unit(p, typeId, x, y);
    u.holdPosition = true;
    return u;
  };
  /** Damage and gap to the next shot of `u` at `foe`. */
  const shoot = (u: Entity, foe: Entity): number => {
    while (u.cooldown > 1) f.run(1);
    foe.hp = foe.maxHp = 1_000_000;
    f.step(['n-0', { type: 'FIRE_AT', unitId: u.id, aim: foe.id }]);
    ok(u.lastFireTick === sim.tick, `${u.typeId} did not fire`);
    const lost = foe.maxHp - foe.hp;
    f.step(['n-0', { type: 'FIRE_AT', unitId: u.id, aim: null }]);
    return lost;
  };

  // Standing still for a second steadies the aim; moving loses it.
  const tank = f.unit(a, 'light_tank', 20, 40);
  const mcv = wall('mcv', 23, 40);
  mcv.heading = 128;
  f.drive(tank, 0, 1);
  f.drive(tank, 0, -1);
  const rash = shoot(tank, mcv);
  f.drive(tank, 0, 0);
  f.run(DRIVEN_BONUS.steadyTicks + 1);
  const steady = shoot(tank, mcv);
  ok(steady > rash && Math.abs(steady - (rash * DRIVEN_BONUS.steadyDamagePct) / 100) <= 2, `steady ${steady}, on the move ${rash}`);

  // A tank attacked from behind brings its gun round at once and its hull only slowly.
  const foe = f.unit(b, 'light_tank', 23, 42);
  foe.heading = 0;
  tank.hp = tank.maxHp = 1_000_000;
  mcv.hp = 0;
  f.step(['n-1', { type: 'ATTACK', unitIds: [foe.id], targetId: tank.id }]);
  f.run(10);
  const bearing = headingOf(tank.x - foe.x, tank.y - foe.y);
  ok(foe.lastFireTick > 0 && foe.facing === ((bearing + 16) >> 5) % 8 && foe.heading !== bearing, 'the hull of an automatic tank snaps round to its attacker');
  f.run(140);
  ok(foe.heading === bearing, 'the hull never comes round');
  foe.hp = 0;

  // Every unit type has an ability that does something.
  const trigger = (u: Entity, who = 'n-0') => f.step([who, { type: 'USE_ABILITY', unitId: u.id }]);
  const seen = new Set<string>();
  for (const p of sim.state.players) for (const def of Object.values(p.techTree.units)) seen.add(abilityOf(def));
  ok(seen.size === Object.keys(ABILITIES).length - 1 && !seen.has('boost'), // of drones: drones.ts
    `abilities in use: ${[...seen].join()}`);

  // Faster on foot and on wheels, as predicted tick by tick; over in time; not again before it is ready.
  for (const typeId of ['rifleman', 'recon_buggy']) {
    const u = f.unit(a, typeId, 20, 30);
    const speed = sim.getUnitDef(u)!.speed;
    const ab = ABILITIES[abilityOf(sim.getUnitDef(u)!)];
    f.drive(u, 0, 1);
    trigger(u);
    const readyTick = u.ability!.readyTick;
    let x = u.x;
    let pose: DrivePose | undefined;
    for (let i = 1; i <= ab.durationTicks + 5; i++) pose = predictDrive(sim.state, u, 0, 1, pose, sim.tick + i);
    for (let i = 1; i < ab.durationTicks; i++) {
      x = u.x;
      f.run(1);
      ok(u.x - x === Math.floor((speed * ab.speedPct) / 100), `${typeId} runs ${u.x - x} a tick, not ${speed} * ${ab.speedPct}%`);
      trigger(u);
      i++;
    }
    ok(u.ability!.readyTick === readyTick, 'used again before it is ready');
    while (sim.tick < u.ability!.untilTick + 1) f.run(1);
    x = u.x;
    f.run(1);
    ok(u.x - x === speed, 'the ability never ends');
    f.run(3);
    ok(pose, 'no prediction');
    f.step(['n-0', { type: 'RELEASE_UNIT', unitId: u.id }]);
    trigger(u);
    ok(!u.drive && u.ability!.readyTick === readyTick, 'getting out and in again resets the wait');
    u.hp = 0;
  }
  const scout = f.unit(a, 'recon_buggy', 20, 30);
  f.drive(scout, 0, 1);
  trigger(scout);
  let ahead: DrivePose | undefined;
  for (let i = 1; i <= 60; i++) ahead = predictDrive(sim.state, scout, 0, 1, ahead, sim.tick + i);
  f.run(60);
  ok(ahead!.x === scout.x && ahead!.y === scout.y, 'the prediction misses the end of a dash');
  scout.hp = 0;

  // Smoke halves a hit, on a driven unit only.
  const hitBy = (typeId: string, target: Entity): number => {
    const p = a;
    const g = f.unit(p, typeId, Math.floor(target.x / S) - 2, Math.floor(target.y / S));
    target.hp = target.maxHp = 1_000_000;
    f.step(['n-0', { type: 'ATTACK', unitIds: [g.id], targetId: target.id }]);
    const lost = target.maxHp - target.hp;
    g.hp = 0;
    ok(lost > 0, `${typeId} did not hit`);
    return lost;
  };
  const guarded = (typeId: string, by: string): [number, number, number] => {
    const t = wall(typeId, 40, 30);
    f.drive(t, 128, 0, 'n-1');
    const open = hitBy(by, t);
    trigger(t, 'n-1');
    const under = hitBy(by, t);
    f.step(['n-1', { type: 'RELEASE_UNIT', unitId: t.id }]);
    const left = hitBy(by, t);
    t.hp = 0;
    return [open, under, left];
  };
  const [open, under, left] = guarded('light_tank', 'light_tank');
  ok(Math.abs(under - (open * ABILITIES.smoke.damageTakenPct) / 100) <= 1 && left === open, `smoke: ${open}, ${under}, after leaving ${left}`);
  const air = Object.values(a.techTree.units).find((u) => u.category === 'aircraft' && u.weapon?.targets.includes('air'))!.id;
  const flyer = Object.values(b.techTree.units).find((u) => u.category === 'aircraft')!.id;
  const [rocket, lured] = guarded(flyer, air);
  ok(Math.abs(lured - (rocket * ABILITIES.flares.damageTakenPct) / 100) <= 1, `flares: ${rocket}, ${lured}`);

  // Siege stance: rooted, and quicker to reload.
  const gun = f.unit(a, 'artillery', 20, 50);
  const mark = wall('mcv', 25, 50);
  const slow = drivenWeapon(sim.getUnitDef(gun)!.weapon!).cooldownTicks;
  shoot(gun, mark);
  ok(gun.cooldown === slow - 1, 'setup: reload of a driven gun');
  trigger(gun);
  f.drive(gun, 0, 1);
  const x0 = gun.x;
  shoot(gun, mark);
  ok(gun.x === x0 && gun.cooldown === Math.floor((slow * ABILITIES.siege.reloadPct) / 100) - 1, `siege: moved ${gun.x - x0}, reload ${gun.cooldown + 1}`);
  mark.hp = gun.hp = 0;

  // Field repair: itself and the machines around it, not soldiers, not what is far away.
  const engineer = f.unit(a, 'engineer', 30, 50);
  const [near, far, man, theirs] = [wall('mcv', 31, 50, a), wall('mcv', 36, 50, a), wall('engineer', 30, 51, a), wall('mcv', 30, 49)];
  for (const u of [engineer, near, far, man, theirs]) u.hp = Math.floor(u.maxHp / 2);
  const hurt = [far.hp, man.hp, theirs.hp];
  f.drive(engineer, 0, 0);
  trigger(engineer);
  f.run(ABILITIES.repair.durationTicks + 40);
  const heal = ABILITIES.repair.heal!;
  const share = (heal.pctOfMax * ABILITIES.repair.durationTicks) / heal.everyTicks;
  ok(Math.abs(near.hp - near.maxHp * (0.5 + share / 100)) <= 15 && engineer.hp > engineer.maxHp * 0.6, `repair: MCV ${near.hp}/${near.maxHp}, engineer ${engineer.hp}/${engineer.maxHp}`);
  ok([far.hp, man.hp, theirs.hp].join() === hurt.join(), 'repairs what it should not');

  // A seat that falls silent: brakes, holds fire, goes on when it speaks, and in the end lets go.
  const runner = f.unit(a, 'light_tank', 20, 55);
  runner.hp = runner.maxHp = 1_000_000;
  const post = wall('mcv', 24, 57);
  post.hp = post.maxHp = 1_000_000;
  f.drive(runner, 0, 1);
  f.step(['n-0', { type: 'FIRE_AT', unitId: runner.id, aim: post.id }]);
  f.silence(DRIVE_SILENCE_TICKS + 1);
  const [stood, shot] = [runner.x, runner.lastFireTick];
  f.silence(DRIVE_ABANDON_TICKS - DRIVE_SILENCE_TICKS - 10);
  ok(stood > 20 * S + 700 && runner.x === stood && runner.lastFireTick === shot && runner.drive, 'a silent seat drives or shoots on');
  f.drive(runner, null, 1);
  f.run(30);
  ok(runner.x > stood && runner.lastFireTick > shot, 'it does not go on when the seat is back');
  f.silence(DRIVE_ABANDON_TICKS + 1);
  ok(!runner.drive, 'a unit nobody speaks for is never let go');
}

function checkControl(): void {
  // Orders, boarding, death.
  const f = new Field();
  const { a, b, sim } = f;
  const tank = f.unit(a, 'light_tank', 20, 40);
  const mate = f.unit(a, 'light_tank', 21, 41);
  f.drive(tank, 0, 0);
  const x = tank.x;
  f.step(['n-0', { type: 'MOVE', unitIds: [tank.id, mate.id], target: { x: 30, y: 45 } }], ['n-0', { type: 'STOP', unitIds: [tank.id] }], ['n-0', { type: 'MOVE', unitIds: [tank.id], target: { x: 30, y: 45 } }]);
  f.run(60);
  ok(tank.x === x && tank.drive && !tank.holdPosition && mate.x > 22 * S, 'a group order moved the driven unit (or not its group)');
  const foe = f.unit(b, 'light_tank', 23, 40);
  foe.holdPosition = true;
  f.run(60);
  ok(tank.hp < tank.maxHp && tank.lastFireTick < 0 && tank.order === 'idle', 'a driven unit fired or chased by itself');
  tank.hp = tank.maxHp = 100_000;
  f.step(['n-0', { type: 'RELEASE_UNIT', unitId: tank.id }]);
  f.run(60);
  ok(!tank.drive && tank.lastFireTick > 0, 'a released unit does not guard');
  foe.hp = 0;
  f.step();

  f.drive(tank, 0, 0);
  f.drive(mate, 0, 0);
  ok(!tank.drive && sim.drivenUnitOf('n-0') === mate, 'one seat drives two units');
  mate.hp = 0;
  f.step();
  ok(sim.drivenUnitOf('n-0') === undefined, 'a dead unit is still driven');

  // A driver boards by naming its unit alone, and is released; the transport can be driven with it aboard.
  const { width: W, tiles } = sim.state;
  const ferry = f.unit(a, 'hover_transport', 20, 44);
  for (let ty = 43; ty < 60; ty++) for (let tx = 10; tx < 40; tx++) tiles[ty * W + tx] = Terrain.Water;
  tank.x = 20 * S + 128;
  tank.y = 42 * S + 128;
  f.drive(tank, 0, 0);
  const other = f.unit(a, 'rifleman', 21, 42);
  f.step(['n-0', { type: 'LOAD', unitIds: [tank.id, other.id], transportId: ferry.id }]);
  f.run(20);
  ok(tank.drive && tank.transportId === null && other.transportId === ferry.id, 'a group LOAD took the driven unit');
  f.step(['n-0', { type: 'LOAD', unitIds: [tank.id], transportId: ferry.id }]);
  f.run(20);
  ok(!tank.drive && tank.transportId === ferry.id, 'the driver could not board');
  f.drive(tank, 0, 1);
  ok(!tank.drive, 'drives a passenger');
  f.drive(ferry, 64, 1);
  f.run(60);
  ok(ferry.drive && ferry.y > 47 * S && tank.y === ferry.prevY, 'passengers do not ride along');
  f.drive(ferry, 192, 1);
  f.run(120);
  f.step(['n-0', { type: 'UNLOAD', transportIds: [ferry.id] }]);
  ok(tank.transportId === null && ferry.drive, 'a driven transport cannot unload');

  // Released harvesters go back to work.
  const harvester = f.unit(a, 'harvester', 50, 30);
  f.drive(harvester, 0, 1);
  ok(harvester.drive && harvester.order === 'idle', 'cannot drive a harvester');
  f.step(['n-0', { type: 'RELEASE_UNIT', unitId: harvester.id }]);
  ok((harvester as Entity).order === 'harvest', 'a released harvester stays idle for good');

  // Junk never throws, moves or takes control.
  const h = sim.state.entities.map((e) => [e.id, e.drive]);
  const ids = [tank.id, -1, 1.5, NaN, '3', null, undefined, [tank.id], b.index, sim.state.entities.find((e) => e.kind === 'structure')!.id, sim.state.entities.find((e) => e.ownerId === b.id)!.id];
  for (const unitId of ids) {
    for (const heading of [256, -1, 1.5, NaN, Infinity, '0', undefined, {}]) f.step(['n-0', { type: 'DRIVE', unitId, heading, throttle: 1 }]);
    for (const throttle of [2, -2, 0.5, NaN, '1', null, undefined]) f.step(['n-0', { type: 'DRIVE', unitId, heading: 0, throttle }]);
    for (const aim of [1.5, NaN, 'x', {}, { x: 1 }, { x: 0.5, y: 1 }, { x: 1e12, y: 0 }, undefined, [1, 2]]) f.step(['n-0', { type: 'FIRE_AT', unitId, aim }]);
    if (unitId !== tank.id) f.step(['n-0', { type: 'USE_ABILITY', unitId }], ['n-0', { type: 'DRIVE', unitId, heading: 0, throttle: 1 }], ['n-0', { type: 'FIRE_AT', unitId, aim: { x: 1, y: 1 } }], ['n-0', { type: 'RELEASE_UNIT', unitId }]);
  }
  ok(JSON.stringify(sim.state.entities.map((e) => [e.id, e.drive])) === JSON.stringify(h), 'junk took control of a unit');

  // Seats: duty gates, no stealing, role loss and SEAT_LEFT release.
  const g = new Field(SEATS);
  const t2 = g.unit(g.a, 'light_tank', 20, 40);
  const buggy = g.unit(g.a, 'recon_buggy', 24, 40); // both seats may command it
  const drives = (who: string) => g.sim.drivenUnitOf(who)?.id;
  g.drive(t2, 0, 1, 'a-mine');
  g.drive(t2, 0, 1, 'b-all');
  g.drive(t2, 0, 1, 'nobody');
  g.drive(t2, 0, 1, RELAY_SEAT_ID);
  ok(!t2.drive, 'a seat without the duty (or of another nation) drives the tank');
  g.drive(buggy, 0, 0, 'a-mine');
  g.drive(buggy, 64, 1, 'a-mil');
  ok(drives('a-mine') === buggy.id && buggy.heading === 0, 'a seat took the controls from another');
  g.step(['a-mil', { type: 'RELEASE_UNIT', unitId: buggy.id }], ['a-mil', { type: 'MOVE', unitIds: [buggy.id], target: { x: 30, y: 40 } }]);
  g.run(10);
  ok(drives('a-mine') === buggy.id && buggy.x === 24 * S + 128, 'another seat released or moved a driven unit');
  g.drive(t2, 0, 1, 'a-mil');
  ok(drives('a-mil') === t2.id, 'the Chief of Defence cannot drive a tank');
  g.step(['a-mil', { type: 'ASSIGN_ROLE', seat: 'a-mine', role: ROLE_MILITARY }]);
  ok(!t2.drive && buggy.drive, 'losing the role keeps the controls');
  g.drive(t2, 0, 1, 'a-mine');
  ok(drives('a-mine') === t2.id && !buggy.drive, 'the new holder cannot drive');
  g.step([RELAY_SEAT_ID, { type: 'SEAT_LEFT', seat: 'a-mine' }], ['a-mil', { type: 'MOVE', unitIds: [t2.id], target: { x: 40, y: 40 } }]);
  ok(!t2.drive && t2.order === 'move', 'a unit whose driver left does not obey the heir at once');
  const lone = g.unit(g.b, 'light_tank', 50, 40);
  g.drive(lone, 0, 1, 'b-all');
  ok(drives('b-all') === lone.id, 'setup: b-all does not drive');
  g.step([RELAY_SEAT_ID, { type: 'SEAT_LEFT', seat: 'b-all' }]);
  ok(!lone.drive && lone.hp > 0, "the nation's last seat left and its unit drives on");
}

/** Two sims, the same commands, a different arrival order (and one over JSON): equal hashes on every tick. */
function checkSync(): void {
  const f = new Field(SEATS);
  const g = new Field(SEATS);
  const rng = new Mulberry32(2024);
  const pick = (n: number) => rng.nextU32() % n;
  for (const x of [f, g]) {
    for (let i = 0; i < 12; i++) {
      x.unit(x.a, ['light_tank', 'recon_buggy', 'artillery', 'rifleman'][i % 4], 22 + (i % 4), 28 + i);
      x.unit(x.b, ['light_tank', 'recon_buggy', 'light_tank', 'rifleman'][i % 4], 34 + (i % 4), 28 + i);
    }
  }
  ok(f.sim.checksum() === g.sim.checksum(), 'setup: the sims differ');
  let driven = 0;
  let kills = 0;
  const seqs = new Map<string, number>();
  for (let t = 0; t < 1200; t++) {
    const cmds: GameCommand[] = [];
    for (const [who, nation] of [['a-mil', 'n-0'], ['a-mine', 'n-0'], ['b-all', 'n-1']] as const) {
      const mine = f.sim.state.entities.filter((e) => e.ownerId === nation && e.kind === 'unit');
      if (!mine.length) continue;
      const add = (c: Body) => {
        const seq = seqs.get(who) ?? 0;
        seqs.set(who, seq + 1);
        cmds.push({ ...c, playerId: who, tick: f.sim.tick + 1, seq } as unknown as GameCommand);
      };
      const unitId = t % 90 === 0 ? mine[pick(mine.length)].id : (f.sim.drivenUnitOf(who)?.id ?? mine[0].id);
      if (pick(3) === 0) add({ type: 'DRIVE', unitId, heading: pick(5) ? pick(256) : null, throttle: pick(3) - 1 });
      const foes = f.sim.state.entities.filter((e) => e.ownerId !== nation && e.ownerId !== '');
      const foe = foes[pick(foes.length)];
      if (foe && pick(3) === 0) add({ type: 'FIRE_AT', unitId, aim: pick(2) ? foe.id : { x: foe.x, y: foe.y } });
      if (pick(40) === 0) add({ type: 'USE_ABILITY', unitId });
      if (pick(200) === 0) add({ type: 'RELEASE_UNIT', unitId });
      if (pick(60) === 0) add({ type: 'MOVE', unitIds: mine.map((e) => e.id), target: { x: 20 + pick(20), y: 28 + pick(12) }, attackMove: true });
      if (f.sim.drivenUnitOf(who)) driven++;
    }
    const shuffled = JSON.parse(JSON.stringify(cmds)) as GameCommand[];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = pick(i + 1);
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    f.sim.step([...cmds].sort(compareCommands));
    g.sim.step(shuffled.sort(compareCommands));
    ok(f.sim.checksum() === g.sim.checksum(), `desync at tick ${t}`);
  }
  kills = f.a.unitsKilled + f.b.unitsKilled;
  ok(driven > 1000 && kills > 3, `the sync run was too quiet (driven ${driven}, kills ${kills})`);

  // The hash sees every part of the held state.
  const u = f.sim.state.entities.find((e) => e.kind === 'unit')!;
  u.drive = { seatIndex: 0, throttle: 0, fracX: 0, fracY: 0, aim: null, heardTick: 0, stillTicks: 0 };
  const hashes = new Set([f.sim.checksum()]);
  const variants: (() => void)[] = [() => (u.drive!.seatIndex = 1), () => (u.drive!.throttle = 1), () => (u.drive!.fracX = 1), () => (u.drive!.fracY = 2), () => (u.drive!.heardTick = 9), () => (u.drive!.stillTicks = 9), () => (u.ability = { id: 'dash', untilTick: 5, readyTick: 9 }), () => (u.ability!.untilTick = 6), () => (u.ability!.readyTick = 8), () => (u.ability!.id = 'smoke'), () => (u.heading ^= 1), () => (u.drive!.aim = 5), () => (u.drive!.aim = { x: 5, y: 6 }), () => (u.drive = null)];
  for (const v of variants) {
    v();
    hashes.add(f.sim.checksum());
  }
  ok(hashes.size === variants.length + 1, 'a part of the drive state is not hashed');

  const c = (type: 'DRIVE' | 'FIRE_AT' | 'STOP', seq: number) => ({ type, seq });
  const kept = keepLatestHeld([c('DRIVE', 1), c('STOP', 2), c('FIRE_AT', 3), c('DRIVE', 6), c('FIRE_AT', 5), c('DRIVE', 4)]).map((x) => x.seq);
  ok(kept.join() === '2,6,5', `keepLatestHeld kept ${kept.join()}`);

  // The client sends only the newest steering and aim of a frame burst, and never runs out of queue.
  const sim = new Simulation(config());
  const sent: string[] = [];
  const loop = new LockstepLoop(sim, { drainTicks: () => [{ type: 'TICK', tick: sim.tick + 1, commands: [] }], submit: (_t, cs) => void sent.push(cs.map((x) => `${x.type}${'heading' in x ? x.heading : ''}`).join()), ack: () => {} }, 'n-0');
  for (let i = 0; i < 1000; i++) {
    if (i === 10) loop.issue({ type: 'STOP', unitIds: [1] });
    ok(loop.issue({ type: 'DRIVE', unitId: 1, heading: i % 256, throttle: 1 }) && loop.issue({ type: 'FIRE_AT', unitId: 1, aim: i }), 'the queue filled up with steering');
  }
  loop.stepAvailable(1);
  ok(sent[0] === `STOP,DRIVE${999 % 256},FIRE_AT`, `sent ${sent[0]}`);
}

export function checkDirectControl(): void {
  checkMaths();
  checkMovement();
  checkFiring();
  checkBonus();
  checkSkill();
  checkControl();
  checkSync();
  console.log('directControl: headings, driving, prediction, sliding, domains, rate and range of fire, aim line, fog, control rules, junk and shuffled sync, steady aim, slow hulls, abilities and the silent brake ok');
}
