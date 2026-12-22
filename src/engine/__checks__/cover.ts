/**
 * Terrain that counts for driven units (globe loop 27, SIM_VERSION 80), run by test:determinism: lines
 * of fire against a slow, obvious reference and the same from both ends; rock, buildings, arcs and aircraft;
 * automatic units and defences against a driver behind cover; hostile hulls; crushed soldiers.
 */

import { SUBTILES_PER_TILE as S } from '@/config/units';
import { HULL_RADIUS } from '@/config/driving';
import { coverBetween, headingOf, predictDrive } from '../drive';
import { Mulberry32 } from '../prng';
import { Terrain, type Entity, type PlayerState } from '../types';
import { Field } from './directControl';

function ok(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: cover: ${msg}`);
  process.exit(1);
}

const mid = (tile: number) => tile * S + S / 2;

function checkLines(): void {
  const rng = new Mulberry32(27);
  const W = 12;
  const H = 12;
  const grid = { width: W, height: H, tiles: new Uint8Array(W * H).fill(Terrain.Grass), structureGrid: new Int32Array(W * H) } as unknown as Parameters<typeof coverBetween>[0];
  let stopped = 0;
  for (let n = 0; n < 6000; n++) {
    if (n % 20 === 0) {
      for (let i = 0; i < W * H; i++) {
        const roll = rng.nextU32() % 10;
        grid.tiles[i] = roll === 0 ? Terrain.Rock : roll === 1 ? Terrain.Water : Terrain.Grass;
        grid.structureGrid[i] = roll === 2 ? 7 : roll === 3 ? 9 : 0;
      }
    }
    // Every fourth line joins round coordinates, so that corners and edges are met exactly.
    const at = () => (n % 4 === 0 ? (rng.nextU32() % (W * 2)) * (S / 2) : rng.nextU32() % (W * S));
    const [ax, ay, bx, by] = [at(), at(), at(), at()];
    const there = coverBetween(grid, ax, ay, bx, by, 9);
    ok(!there === !coverBetween(grid, bx, by, ax, ay, 9), `the line ${ax},${ay} to ${bx},${by} is clear from one end only`);
    // Reference: every tile whose inside the segment crosses, by clipping it against each of them.
    let blocked = false;
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const i = ty * W + tx;
        if (!(grid.structureGrid[i] === 7 || (grid.structureGrid[i] === 0 && grid.tiles[i] === Terrain.Rock))) continue;
        if ((tx === Math.floor(ax / S) && ty === Math.floor(ay / S)) || (tx === Math.floor(bx / S) && ty === Math.floor(by / S))) continue;
        let lo = 0;
        let hi = 1;
        for (const [p, q, t] of [[ax, bx, tx], [ay, by, ty]]) {
          // Along an edge the line belongs to the tile that starts there.
          if (p === q) hi = Math.floor(p / S) === t ? hi : -1;
          else {
            const [u, v] = [(t * S - p) / (q - p), ((t + 1) * S - p) / (q - p)];
            lo = Math.max(lo, Math.min(u, v));
            hi = Math.min(hi, Math.max(u, v));
          }
        }
        if (hi - lo > 1e-9) blocked = true;
      }
    }
    ok(blocked === !!there, `the line ${ax},${ay} to ${bx},${by} is ${there ? 'stopped' : 'clear'}, should not be`);
    if (there) stopped++;
  }
  ok(stopped > 1000 && stopped < 5500, `setup: ${stopped} lines stopped`);
}

/** A field whose units stay put unless ordered, with health to spare. */
class Range extends Field {
  put(p: PlayerState, typeId: string, x: number, y: number, tough = true): Entity {
    const u = this.unit(p, typeId, x, y);
    u.holdPosition = true;
    if (tough) u.hp = u.maxHp = 1_000_000;
    return u;
  }
  rock(x: number, y: number, on = true): void {
    this.sim.state.tiles[y * this.sim.state.width + x] = on ? Terrain.Rock : Terrain.Grass;
  }
  /** What one driven shot costs `foe`, aimed at it by id or at the ground under it. */
  shot(u: Entity, foe: Entity, byId: boolean): number {
    while (u.cooldown > 1) this.run(1);
    const before = foe.hp;
    this.step(['n-0', { type: 'FIRE_AT', unitId: u.id, aim: byId ? foe.id : { x: foe.x, y: foe.y } }]);
    ok(u.lastFireTick === this.sim.tick, `${u.typeId} held its fire`);
    const lost = before - foe.hp;
    this.step(['n-0', { type: 'FIRE_AT', unitId: u.id, aim: null }]);
    return lost;
  }
}

function checkShots(): void {
  const f = new Range();
  const { a, b, sim } = f;
  const tank = f.put(a, 'light_tank', 20, 40);
  const foe = f.put(b, 'mcv', 24, 40);
  for (const byId of [true, false]) {
    ok(f.shot(tank, foe, byId) > 0, 'no hit in the open');
    f.rock(22, 40);
    ok(f.shot(tank, foe, byId) === 0, `a tank shell flew through rock (by id: ${byId})`);
    const at = tank.lastFireAim;
    ok(at && tank.lastFireTargetId === null && at.x < 22 * S && at.x > 22 * S - 20, `the shell burst at ${at?.x}, not at the rock`);
    f.rock(22, 40, false);
  }

  // Of two hostiles the one behind the rock is passed over, though it is nearer to the crosshair.
  f.rock(22, 40);
  const beside = f.put(b, 'mcv', 23, 41);
  beside.y = beside.prevY = tank.y + 150;
  beside.x = beside.prevX = 21 * S + 128;
  while (tank.cooldown > 1) f.run(1);
  f.step(['n-0', { type: 'FIRE_AT', unitId: tank.id, aim: { x: foe.x, y: foe.y } }]);
  ok(tank.lastFireTargetId === beside.id, 'the crosshair clings to a hostile behind rock');
  f.step(['n-0', { type: 'FIRE_AT', unitId: tank.id, aim: null }]);
  beside.hp = 0;

  // Artillery lobs over it, a helicopter shoots over it.
  tank.x = tank.prevX = 2 * S;
  const gun = f.put(a, 'artillery', 20, 40);
  ok(f.shot(gun, foe, true) > 0, 'an artillery shell does not clear rock');
  gun.x = gun.prevX = 2 * S;
  const heli = f.put(a, 'attack_helicopter', 20, 40);
  ok(f.shot(heli, foe, true) > 0, 'a helicopter cannot shoot over rock');
  heli.x = heli.prevX = 2 * S;
  f.rock(22, 40, false);

  // Buildings: a hostile one takes the shell, an own one only stops it.
  tank.x = tank.prevX = mid(20);
  foe.x = foe.prevX = mid(25);
  for (const p of [b, a]) {
    const house = f.wall(p, 22, 40);
    const hp = house.hp;
    ok(f.shot(tank, foe, true) === 0, 'a tank shell flew through a building');
    ok(p === b ? house.hp < hp : house.hp === hp, `the ${p === b ? 'hostile' : 'own'} building in the way lost ${hp - house.hp}`);
    house.hp = 0;
    f.step();
  }
  ok(f.shot(tank, foe, true) > 0, 'a fallen building still gives cover');
  ok(sim.state.structureGrid.every((id) => id === 0 || sim.getEntity(id)), 'setup');
}

/** A driver behind rock is safe from guns that wait, and hunted by those that can walk. */
function checkCoverFromOthers(): void {
  const f = new Range();
  const { a, b, sim } = f;
  const mine = f.put(a, 'light_tank', 20, 40);
  const guard = f.put(b, 'light_tank', 24, 40);
  f.drive(mine, 0, 0);
  f.rock(22, 40);
  mine.hp = mine.maxHp;
  f.run(80);
  ok(mine.hp === mine.maxHp && guard.x === mid(24), 'a tank holding its ground hit a driver through rock');
  f.step(['n-1', { type: 'ATTACK', unitIds: [guard.id], targetId: mine.id }]);
  f.run(200);
  ok(mine.hp < mine.maxHp && guard.y !== mid(40), 'an attacker does not come round the rock');
  // The same shot at a unit nobody drives: as ever.
  f.step(['n-0', { type: 'RELEASE_UNIT', unitId: mine.id }]);
  guard.hp = 0;
  const other = f.put(b, 'light_tank', 24, 40);
  mine.hp = mine.maxHp;
  f.run(80);
  ok(mine.hp < mine.maxHp && other.x === mid(24), 'cover protects a unit nobody drives');
  other.hp = 0;

  const turret = Object.values(b.techTree.structures).find((s) => s.weapon?.targets.includes('ground') && s.weapon.warhead !== 'he_shell');
  ok(turret, 'setup: no turret');
  f.priv.placeStructure(b, turret, 24, 40, true);
  sim.state.players[1].lowPower = false;
  f.drive(mine, 0, 0);
  mine.hp = mine.maxHp;
  f.run(80);
  ok(mine.hp === mine.maxHp, 'a turret hit a driver through rock');
  f.rock(22, 40, false);
  f.run(120);
  ok(mine.hp < mine.maxHp, 'a turret spares a driver in the open');
}

function checkHulls(): void {
  const f = new Range();
  const { a, b, sim } = f;
  const mine = f.put(a, 'light_tank', 20, 40);
  const foe = f.put(b, 'heavy_tank', 23, 40);
  const gap = 2 * HULL_RADIUS.vehicle;
  const dist = (u: Entity, o: Entity) => Math.hypot(u.x - o.x, u.y - o.y);
  f.drive(mine, 0, 1);
  f.run(80);
  ok(dist(mine, foe) >= gap && dist(mine, foe) < gap + 12 && mine.y === foe.y, `head-on it stopped ${dist(mine, foe)} away`);
  f.drive(mine, 0, -1);
  f.run(20);
  ok(dist(mine, foe) > gap + 100, 'cannot back away');
  // A little off the middle it slides round and goes on.
  mine.x = foe.x - 500;
  mine.y = foe.y + 40;
  f.drive(mine, 0, 1);
  for (let i = 0; i < 120; i++) {
    f.run(1);
    ok(dist(mine, foe) >= gap, `inside the other tank at ${dist(mine, foe)}`);
  }
  ok(mine.x > foe.x + gap, `did not get round it: ${mine.x - foe.x}, ${mine.y - foe.y}`);
  // Own vehicles and hostile soldiers do not stand in the way; a vehicle that drove into it does not pin it.
  const own = f.put(a, 'mcv', 30, 45);
  mine.x = mid(28);
  mine.y = own.y;
  f.drive(mine, 0, 1);
  f.run(80);
  ok(mine.x > own.x + S, 'stuck behind an own vehicle');
  foe.x = foe.prevX = mine.x + 30;
  foe.y = foe.prevY = mine.y;
  f.drive(mine, 0, 1);
  f.run(10);
  ok(dist(mine, foe) >= 29, 'drove deeper into a tank it overlaps');
  f.drive(mine, 128, 1);
  f.run(40);
  ok(dist(mine, foe) > gap, 'pinned by a tank it overlaps');

  // Between a wall and moving hostiles: never in the wall, never through them, each tick as predicted.
  for (let y = 0; y < 60; y++) f.rock(36, y);
  const rng = new Mulberry32(3);
  const crowd = [0, 1, 2, 3].map((i) => f.put(b, i % 2 ? 'light_tank' : 'harvester', 30 + i, 30 + i));
  mine.x = mid(33);
  mine.y = mid(36);
  let touched = 0;
  for (let t = 0; t < 1200; t++) {
    if (t % 30 === 0) f.step(['n-1', { type: 'MOVE', unitIds: crowd.filter((_, i) => i % 2).map((u) => u.id), target: { x: 29 + (rng.nextU32() % 7), y: 28 + (rng.nextU32() % 9) } }]);
    const near = crowd[rng.nextU32() % 4];
    const heading = t % 9 === 0 ? headingOf(near.x - mine.x || 1, near.y - mine.y) : null;
    const was = crowd.map((o) => dist(mine, o));
    const told = predictDrive(sim.state, mine, heading, 1);
    f.drive(mine, heading, 1);
    ok(told.x === mine.x && told.y === mine.y, `tick ${t}: predicted ${told.x},${told.y}, went to ${mine.x},${mine.y}`);
    ok(mine.x + 80 < 36 * S, 'pushed into the wall');
    crowd.forEach((o, i) => {
      const d = Math.hypot(mine.x - o.prevX, mine.y - o.prevY);
      ok(d >= Math.min(gap, was[i]) - 1, `tick ${t}: went from ${was[i]} to ${d} of a hostile hull`);
      if (d < gap + 8) touched++;
    });
  }
  ok(touched > 50, `setup: only ${touched} contacts`);
}

function checkCrush(): void {
  const f = new Range();
  const { a, b, sim } = f;
  const run = (typeId: string, throttle: number, heading: number, p = b): { man: Entity; tank: Entity } => {
    const tank = f.put(a, typeId, 20, 40);
    const man = f.put(p, 'rifleman', 22, 40);
    f.drive(tank, heading, throttle);
    f.run(60);
    tank.hp = 0;
    return { man, tank };
  };
  const lost = b.unitsLost;
  const { man, tank } = run('heavy_tank', 1, 0);
  ok(man.hp <= 0 && tank.kills === 1 && a.unitsKilled === 1 && b.unitsLost === lost + 1 && tank.lastCrushTick > 0, 'a heavy tank does not run a soldier over');
  ok(run('light_tank', -1, 128).man.hp <= 0, 'backing over a soldier spares him');
  const spared = run('recon_buggy', 1, 0).man;
  ok(spared.hp > 0, 'a buggy crushes soldiers');
  spared.hp = 0;
  const own = run('heavy_tank', 1, 0, a).man;
  ok(own.hp > 0, 'a tank crushes its own soldiers');
  own.hp = 0;
  // Standing still, on its own orders, or rolling away it does nothing.
  const still = f.put(a, 'heavy_tank', 30, 40);
  const by = f.put(b, 'rifleman', 30, 40);
  by.x = by.prevX = still.x - 60;
  f.drive(still, 0, 0);
  f.run(10);
  f.drive(still, 0, 1);
  f.run(10);
  ok(by.hp > 0, 'crushed a soldier it stood by or left behind');
  still.hp = 0;
  by.hp = 0;
  const auto = f.put(a, 'heavy_tank', 20, 40);
  const walker = f.put(b, 'engineer', 22, 40);
  f.step(['n-0', { type: 'MOVE', unitIds: [auto.id], target: { x: 25, y: 40 } }]);
  f.run(120);
  ok(auto.x > walker.x && walker.hp > 0 && sim.tick > 0, 'a tank on its own orders crushes soldiers');
}

export function checkCover(): void {
  checkLines();
  checkShots();
  checkCoverFromOthers();
  checkHulls();
  checkCrush();
  console.log('cover: lines of fire, rock and buildings against straight shells, arcs and aircraft over them, cover from automatic guns, hostile hulls and crushed soldiers ok');
}
