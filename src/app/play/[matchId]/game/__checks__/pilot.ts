/**
 * Driving by hand (game/pilot.ts), run by test:relay: steering, commands only on change and one of a kind per
 * tick, the picture ahead of the simulation by exactly the input delay, corrections gone within 200 ms, orders
 * respected until the player takes over, and the camera boom.
 */

import { SUBTILES_PER_TILE as S, Simulation, Terrain, type Entity, type LocalCommand } from '@/engine';
import type { GameCommand } from '@/shared/types';
import { boomReach, clearOfHulls, reachPastHulls } from '../../game3d/camera/boom';
import { Feel } from '../../game3d/camera/feel';
import { HANDLING } from '../../game3d/handling';
import { Pilot, headingOfYaw, steer, turnBetween, type PilotEyes } from '../pilot';

let failures = 0;
function check(ok: unknown, what: string): void {
  if (ok) return;
  failures++;
  console.error(`FAIL: ${what}`);
}

const FRAMES = 3;
const DT = 0.05 / FRAMES;

class Range {
  readonly sim: Simulation;
  readonly unit: Entity;
  readonly pilot: Pilot;
  readonly sent: LocalCommand[] = [];
  private readonly wire: { at: number; cmd: LocalCommand }[] = [];
  private seq = 0;
  ground: number | null = 2;

  constructor(readonly delay: number, before?: (r: Range) => void) {
    this.sim = new Simulation({
      matchId: 'PILOT', matchSeed: 3, tickRateHz: 20, inputDelayTicks: delay, mapId: 'random',
      players: ['usa', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
    });
    this.sim.state.tiles.fill(0);
    this.sim.state.ore.fill(0);
    const own = this.sim.state.entities.find((e) => e.typeId === 'recon_buggy' && e.ownerId === 'n-0');
    if (!own) throw new Error('no buggy to drive');
    this.unit = own;
    for (const e of this.sim.state.entities) if (e.kind === 'unit' && e !== own) e.hp = 0;
    own.x = own.prevX = 40 * S;
    own.y = own.prevY = 40 * S;
    this.tick();
    before?.(this);
    const eyes: PilotEyes = {
      eye: { x: 0, y: 5, z: 0 }, look: { x: 1, y: 0, z: 0 },
      groundAhead: () => this.ground, heightAt: () => 0, unitSize: () => null, roofOf: () => 1, houseAt: () => false, hasTurret: () => true, cabinOf: () => true, motionOf: () => 'wheeled',
    };
    this.pilot = new Pilot({ sim: this.sim, seatId: 'n-0', nationId: 'n-0', send: (c) => this.send(c), lag: () => this.delay + 1, release: (unitId) => void this.send({ type: 'RELEASE_UNIT', unitId }), sees: () => true }, eyes, own, 'third', { x: 0, y: 0, z: 0 });
  }

  send(cmd: LocalCommand): boolean {
    this.sent.push(cmd);
    this.wire.push({ at: this.sim.tick + this.delay + 1, cmd });
    return true;
  }

  tick(): void {
    const next = this.sim.tick + 1;
    const due = this.wire.filter((w) => w.at === next);
    this.sim.step(due.map(({ cmd }) => ({ ...cmd, playerId: 'n-0', tick: next, seq: this.seq++ }) as unknown as GameCommand));
  }

  /** Run ticks with frames between; `each` sees every frame. */
  run(ticks: number, each?: () => void): void {
    for (let t = 0; t < ticks; t++) {
      this.tick();
      const from = this.sent.length;
      this.pilot.afterStep(0);
      const now = this.sent.slice(from).map((c) => c.type);
      check(new Set(now).size === now.length, `two commands of a kind in one tick: ${now.join(', ')}`);
      for (let f = 0; f < FRAMES; f++) {
        this.pilot.frame(DT, f / FRAMES);
        each?.();
      }
    }
  }
}

const eighth = Math.PI / 4;
check(steer(0, 0, 0) === null, 'no input stands still');
check(steer(0, 1, 0)?.throttle === 1 && steer(0, 1, 0)?.heading === 0, 'W goes where the view looks');
check(steer(eighth, 0, 1)?.heading === headingOfYaw(eighth * 3), 'D goes to the right of the view');
check(steer(eighth, -1, 0)?.throttle === -1 && steer(eighth, -1, 0)?.heading === headingOfYaw(eighth), 'S backs up without turning round');

for (const delay of [1, 4]) {
  const r = new Range(delay);
  r.run(delay + 12);
  check(!r.pilot.driving && !r.sim.drivenUnitOf('n-0'), `delay ${delay}: a unit nobody steers is taken from its own orders`);
  const quiet = r.sent.length;
  r.run(20);
  check(r.sent.length === quiet, `delay ${delay}: nothing is sent while nothing changes`);

  r.pilot.lookYaw = 0;
  r.pilot.ahead = 1;
  const x0 = r.pilot.drive.x;
  r.run(2);
  check(r.pilot.drive.x > x0 + 0.02, `delay ${delay}: the unit answers within two ticks`);
  const history: { tick: number; x: number }[] = [];
  let worst = 0;
  let last = r.pilot.drive.x;
  r.run(40, () => {
    worst = Math.max(worst, Math.abs(r.pilot.drive.x - last));
    last = r.pilot.drive.x;
  });
  for (let i = 0; i < 12; i++) {
    r.run(1);
    r.pilot.frame(0, 1);
    history.push({ tick: r.sim.tick + delay + 1, x: r.pilot.drive.x });
    const was = history.find((h) => h.tick === r.sim.tick);
    if (was) check(Math.abs(was.x - r.unit.x / S) < 0.01, `delay ${delay}: shown at ${was.x}, simulated at ${r.unit.x / S}`);
  }
  check(r.sent.filter((c) => c.type === 'DRIVE').length <= 3, `delay ${delay}: holding W is one command`);
  check(worst < 0.15, `delay ${delay}: a frame jumped ${worst} tiles while driving straight`);

  // The simulation disagrees by most of a tile: the picture slides there and is right within 200 ms.
  r.pilot.ahead = 0;
  r.run(20);
  r.unit.y += Math.round(0.8 * S);
  const shown = r.pilot.drive.z;
  r.run(1);
  check(Math.abs(r.pilot.drive.z - shown) < 0.55, `delay ${delay}: a correction slides, it does not jump (${r.pilot.drive.z - shown})`);
  r.run(3);
  check(Math.abs(r.pilot.drive.z - r.unit.y / S) < 0.05, `delay ${delay}: a correction is over in 200 ms (${r.pilot.drive.z - r.unit.y / S} left)`);

  r.pilot.trigger = true;
  r.run(30);
  r.pilot.trigger = false;
  r.run(delay + 2);
  const aims = r.sent.filter((c) => c.type === 'FIRE_AT');
  check(aims.length === 2 && (aims[1] as { aim: unknown }).aim === null, `delay ${delay}: a steady trigger is one FIRE_AT, letting go another (${aims.length})`);
  check(r.unit.lastFireTick > 0, `delay ${delay}: the gun fired at the ground`);
  r.pilot.release();
  for (let t = 0; t < delay + 2; t++) r.tick();
  check(!r.sim.drivenUnitOf('n-0'), `delay ${delay}: leaving hands the unit back`);
}

// The ability: taken with one key, also as the first thing done, and shown working, then waiting.
{
  const r = new Range(2);
  check(r.pilot.ability()?.wait === 0 && r.pilot.useAbility(), 'the ability is not ready at the start');
  r.run(6);
  const a = r.pilot.ability();
  check(!!r.unit.drive && !!r.unit.ability && a !== null && a.left > 0 && a.wait > a.left, 'the ability does not start, or does not take the controls');
  check(!r.pilot.useAbility(), 'the ability is offered again while it works');
  r.run(20);
  check(r.sent.filter((c) => c.type === 'USE_ABILITY').length === 1, 'one press is not one USE_ABILITY');
  check(r.pilot.steadiness() === 1, 'standing still does not steady the aim');
}

const busy = new Range(2, (r) => r.send({ type: 'MOVE', unitIds: [r.unit.id], target: { x: 60, y: 40 } }));
busy.run(25);
check(!busy.pilot.driving && busy.unit.order === 'move', 'riding along leaves an order just given alone');
busy.pilot.side = 1;
busy.run(6);
check(busy.pilot.driving && busy.sim.drivenUnitOf('n-0')?.id === busy.unit.id, 'the first key takes the wheel');
busy.unit.hp = 0;
check(!busy.pilot.afterStep(0), 'a dead unit ends the ride');

const flat = () => 0;
const ahead = { x: 1, y: 0, z: 0 };
check(boomReach({ x: 0, y: 1, z: 0 }, ahead, 3, [], 0, flat) === 3, 'an open boom is full length');
const wall = [{ x0: -3, z0: -1, x1: -2, z1: 1, top: 2 }];
const short = boomReach({ x: 0, y: 1, z: 0 }, ahead, 3, wall, 1, flat);
check(short < 1.95 && short > 1.6, `a building stops the boom in front of it (${short})`);
check(boomReach({ x: 0, y: 3, z: 0 }, ahead, 3, wall, 1, flat) === 3, 'the boom passes over a low roof');
check(boomReach({ x: 0, y: 1, z: 0 }, { x: 0.8, y: 0.6, z: 0 }, 3, [], 0, flat) < 1.7, 'the ground stops it when looking up');

const tank = [{ x: -2, z: 0, c: 1, s: 0, long: 0.5, wide: 0.3, base: 0, top: 1.2 }];
const past = reachPastHulls({ x: 0, y: 1, z: 0 }, ahead, 3, tank, 1);
check(past < 1.5 && past > 1.2, `another unit stops the boom in front of it (${past})`);
check(reachPastHulls({ x: 0, y: 2, z: 0 }, ahead, 3, tank, 1) === 3, 'the boom passes over another unit');
check(clearOfHulls(tank, 1, -2, 0.5, 0) > 1.2 && clearOfHulls(tank, 1, 0, 0.5, 0) === 0.5, 'an eye inside another unit is lifted out of it');

// Pulling away starts late and never shows the unit past its predicted place.
{
  const r = new Range(1);
  r.run(3);
  r.pilot.lookYaw = 0;
  r.pilot.ahead = 1;
  const seen: number[] = [];
  let last = r.pilot.drive.x;
  r.run(30, () => {
    seen.push(r.pilot.drive.x - last);
    last = r.pilot.drive.x;
    const inputs = r.pilot as unknown as { next: { x: number } };
    check(r.pilot.drive.x <= inputs.next.x / S + 0.001, 'shown past its predicted place');
  });
  const steady = seen[seen.length - 1];
  const first = seen.find((d) => d > 1e-4)!;
  check(first < steady * 0.6, `the first step is short (${first} of ${steady})`);
  check(Math.min(...seen) > -1e-6, 'pulling away never rolls back');
}

// Jammed on rock, the driver is told so, whatever the shape: easing it round corners, the simulation can swing such a unit
// to and fro by up to half its speed for ever, which is no way on. Whoever does get on is never told so.
{
  const shapes: Record<string, readonly (readonly [number, number])[]> = {
    wall: [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((z) => [2, z] as const),
    pocket: [[2, -1], [2, 0], [2, 1], [1, -1], [1, 1], [0, -1], [0, 1]],
    corner: [[2, -2], [2, -1], [2, 0], [2, 1], [1, 1], [0, 1], [-1, 1]],
    gap: [[2, -1], [2, 1], [3, 0], [2, -2], [2, 2]],
    steps: [[2, 0], [1, 1], [0, 2], [3, -1], [-1, 3]],
  };
  let jams = 0;
  const silent: string[] = [];
  const wrong: string[] = [];
  for (const [name, rocks] of Object.entries(shapes)) {
    const r = new Range(1);
    for (const [x, z] of rocks) r.sim.state.tiles[(40 + z) * r.sim.state.width + 40 + x] = Terrain.Rock;
    for (let heading = -48; heading <= 48; heading += 3) {
      for (const off of [0, 37, 90, 128, 200]) {
        r.unit.x = r.unit.prevX = 40 * S + 128;
        r.unit.y = r.unit.prevY = 40 * S + off;
        r.pilot.lookYaw = (heading / 256) * Math.PI * 2;
        r.pilot.ahead = 0;
        r.run(4);
        r.pilot.ahead = 1;
        r.run(70);
        const [x, y] = [r.unit.x, r.unit.y];
        let told = 0;
        let reach = 0;
        for (let i = 0; i < 30; i++) {
          r.run(1);
          if (r.pilot.blocked !== null) told++;
          reach = Math.max(reach, Math.hypot(r.unit.x - x, r.unit.y - y));
        }
        const what = `${name} at heading ${heading}, ${off} in the tile`;
        if (reach < 32) {
          jams++;
          if (told < 30) silent.push(`${what} (swings ${reach.toFixed(0)} subtiles, told ${told} of 30 ticks)`);
        } else if (reach > S / 2 && told > 0) wrong.push(what);
      }
    }
  }
  check(jams > 100, `the shapes jam a unit too rarely to prove anything (${jams})`);
  check(silent.length === 0, `${silent.length} of ${jams} jams never say BLOCKED: ${silent.slice(0, 4).join('; ')}`);
  check(wrong.length === 0, `BLOCKED while getting on: ${wrong.slice(0, 4).join('; ')}`);
}

// The camera's own movement: bounded, the same at any frame rate, and over soon after a shot.
for (const [motion, h] of Object.entries(HANDLING)) {
  const trail = (dt: number) => {
    const f = new Feel();
    for (let t = 0; t < 3; t += dt) f.update(dt, { x: 2 * t, y: 0, z: 0, pitch: 0, lookYaw: 0, topSpeed: 2 }, h, false, 0);
    return -f.trailX;
  };
  check(Math.abs(trail(1 / 120) - trail(1 / 30)) < 0.05, `${motion}: the camera trails differently at 30 and 120 fps (${trail(1 / 30)}, ${trail(1 / 120)})`);
  const f = new Feel();
  const still = { x: 0, y: 0, z: 0, pitch: 0, lookYaw: 0, topSpeed: 2 };
  f.update(1 / 60, still, h, true, 0);
  f.shot(1, h);
  let most = 0;
  for (let i = 0; i < 60; i++) {
    f.update(1 / 60, still, h, true, 0);
    most = Math.max(most, Math.abs(f.pitch));
  }
  check(most > 0.005 && most < 0.1, `${motion}: a big gun kicks the view (${most})`);
  check(Math.abs(f.pitch) < 0.004 && Math.abs(f.shove) < 0.003, `${motion}: the kick is over within a second (${f.pitch}, ${f.shove})`);
}

// Going into first person out of a cabin: over the bow, unless the look is near it already.
for (const [off, keeps] of [[2.4, false], [-1.8, false], [0.6, true]] as const) {
  const { pilot } = new Range(0);
  pilot.lookYaw = pilot.drive.yaw + off;
  pilot.setMode('first');
  check(Math.abs(turnBetween(pilot.drive.yaw + (keeps ? off : 0), pilot.lookYaw)) < 1e-6, `looking ${off} from the bow, first person opens at ${turnBetween(pilot.drive.yaw, pilot.lookYaw)}`);
}

if (failures) process.exit(1);
console.log('pilot check passed (steering, send on change, prediction, corrections, weight, camera boom and shake)');
