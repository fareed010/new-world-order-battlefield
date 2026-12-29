/**
 * Flying an FPV drone by hand (game/dronePilot.ts) against the real simulation, with 0 to 300 ms between the hand and its effect: one press is
 * one drone, the picture is where the drone will be, a scripted hand hits, every way to end is told apart, and the static is short.
 */
import assert from 'node:assert/strict';
import { DRONE_TEAM } from '@/config/arsenal';
import { Mulberry32, SUBTILES_PER_TILE as S, type Entity, type FlightEnd, type LocalCommand } from '@/engine';
import { Field } from '@/engine/__checks__/directControl';
import type { MatchConfig } from '@/shared/types';
import { DronePilot } from '../dronePilot';
import { isEntityVisibleTo } from '../renderer';
import { DroneRobot, type Hand } from './droneRobot';

const RULES: Partial<MatchConfig> = { steadyWar: true, spacing: true, longGuns: true, bigFights: true, finalRules: true, nativeArms: true, drones: true };
const FPS = 60;
const FRAMES = FPS / 20;
const DELAYS = [0, 100, 200, 300];

/** One launch of the nation that flies here. */
const PRICE = new Field(undefined, RULES).a.techTree.units[DRONE_TEAM.id].weapon!.sends!.cost;

/** A team and its pilot on an empty meadow, with a line of so many ms to the simulation. */
class Sky extends Field {
  readonly team: Entity;
  readonly pilot: DronePilot;
  readonly sent: LocalCommand[] = [];
  readonly flown = new Set<number>();
  private readonly wire: { at: number; cmd: LocalCommand }[] = [];
  look = 0;
  ms = 0;
  /** Extra ticks a command takes: a line that has just become worse. */
  late = 0;
  /** Longest the picture was torn, in seconds, and how often a phase began. */
  tornS = 0;
  readonly phases: string[] = ['team'];
  jump = 0;
  private torn = 0;

  constructor(readonly delay: number, rules: Partial<MatchConfig> = {}) {
    super(undefined, { ...RULES, ...rules });
    this.a.credits = this.b.credits = 10_000;
    this.team = this.put('a', DRONE_TEAM.id, 12, 32);
    this.team.cooldown = 0;
    this.pilot = new DronePilot(
      {
        sim: this.sim, seatId: 'n-0', nationId: 'n-0',
        send: (cmd) => this.send(cmd),
        lag: () => this.lag,
        release: (unitId) => void this.send({ type: 'RELEASE_UNIT', unitId }),
        sees: (e) => isEntityVisibleTo(this.sim, this.sim.getVisibility('n-0'), 'n-0', e as Entity),
      },
      { heightAt: () => 0, roofOf: () => 1, unitSize: () => null },
      this.team.id,
    );
  }
  get lag(): number {
    return 1 + this.delay / 50;
  }
  put(who: 'a' | 'b', type: string, x: number, y: number): Entity {
    return Object.assign(this.unit(this[who], type, x, y), { holdPosition: true, cooldown: 1_000_000, maxHp: 1_000_000, hp: 1_000_000, order: 'idle' });
  }
  /** An enemy, with somebody of ours beside it who sees it. */
  foe(type: string, x: number, y: number): Entity {
    this.put('a', 'engineer', x + 2, y + 2);
    const e = this.put('b', type, x, y);
    this.step();
    return e;
  }
  private send(cmd: LocalCommand): boolean {
    this.sent.push(cmd);
    this.wire.push({ at: this.sim.tick + this.lag + this.late, cmd });
    return true;
  }
  /** One tick and its frames. */
  tick(each?: (dt: number) => void): void {
    const next = this.sim.tick + 1;
    const due = this.wire.filter((w) => w.at === next);
    this.step(...due.map(({ cmd }): [string, never] => ['n-0', cmd as never]));
    for (const e of this.sim.state.entities) if (e.flight && e.ownerId === 'n-0') this.flown.add(e.id);
    this.pilot.afterStep(this.look, this.team.x / S, this.team.y / S);
    for (let f = 0; f < FRAMES; f++) {
      const dt = 1 / FPS;
      this.ms += dt * 1000;
      const { x, z } = this.pilot.fpv;
      const flew = this.pilot.phase === 'flight';
      each?.(dt);
      this.pilot.frame(dt, f / FRAMES);
      if (flew && this.pilot.phase === 'flight' && x > 0) this.jump = Math.max(this.jump, Math.hypot(this.pilot.fpv.x - x, this.pilot.fpv.z - z) - this.pilot.fpv.speed * dt);
      if (this.phases.at(-1) !== this.pilot.phase) this.phases.push(this.pilot.phase);
      this.torn = this.pilot.tear() > 0 ? this.torn + dt : 0;
      this.tornS = Math.max(this.tornS, this.torn);
    }
  }
  run(ticks: number, each?: (dt: number) => void): void {
    for (let i = 0; i < ticks; i++) this.tick(each);
  }
  launch(): void {
    this.run(2);
    assert.equal(this.pilot.button.word, 'LAUNCH', 'the button at the team');
    assert.ok(this.pilot.press(), 'the press does nothing');
    for (let i = 0; i < 20 && this.pilot.phase !== 'flight'; i++) this.tick();
    assert.equal(this.pilot.phase, 'flight', 'no drone after the press');
  }
  /** Until the flight is over. */
  fly(each?: (dt: number) => void): FlightEnd {
    for (let i = 0; i < 520 && !this.pilot.end; i++) this.tick(each);
    assert.ok(this.pilot.end, 'the flight never ends');
    return this.pilot.end;
  }
}

/** The pilot's hand holds the look on the target. */
const follow = (s: Sky) => () => {
  if (s.pilot.phase === 'flight') s.pilot.turn(s.pilot.aside, 0);
};

// ---- One press, one drone ----
for (const delay of DELAYS) {
  const s = new Sky(delay);
  s.foe('light_tank', 32, 32);
  s.run(2);
  // A finger that hammers the button for a second, long before and after the drone is there.
  let presses = 0;
  for (let i = 0; i < 20; i++) s.tick(() => void (s.pilot.phase === 'flight' || (s.pilot.press() && presses++)));
  assert.equal(presses, 1, `${delay} ms: ${presses} launches were sent`);
  assert.equal(s.flown.size, 1, `${delay} ms: ${s.flown.size} drones after one press`);
  assert.equal(s.a.credits, 10_000 - PRICE, `${delay} ms: what was paid`);
  assert.equal(s.sent.filter((c) => c.type === 'FIRE_AT').length, 1, `${delay} ms`);
}

// A line that has just become worse: the launch comes after the pilot stopped waiting for it, and he presses again.
for (const delay of DELAYS) {
  const s = new Sky(delay);
  s.foe('light_tank', 32, 32);
  s.run(2);
  s.late = 9;
  s.pilot.press();
  s.late = 0;
  for (let i = 0; i < 60; i++) s.tick(() => void (s.pilot.phase === 'flight' || s.pilot.press()));
  s.run(5);
  assert.equal(s.flown.size, 1, `${delay} ms, late: ${s.flown.size} drones`);
}

// Refused by the simulation (the target went behind the fog as he pressed): the word that it is off leaves before he may press again.
{
  const s = new Sky(200);
  const t = s.foe('light_tank', 32, 32);
  s.run(2);
  assert.ok(s.pilot.press());
  for (const e of s.sim.state.entities) if (e.typeId === 'engineer') e.hp = 0;
  s.run(4);
  s.run(25);
  assert.equal(s.flown.size, 0);
  assert.ok(!s.pilot.launching, 'he waits for ever');
  assert.equal(s.pilot.button.word, 'NO TARGET');
  // It comes back into sight: nobody pressed, so nothing leaves.
  s.put('a', 'engineer', t.x / S + 1, t.y / S + 1);
  s.run(40);
  assert.equal(s.flown.size, 0, 'a launch from long ago');
}

// What the button says while it can do nothing.
{
  const s = new Sky(0);
  s.run(2);
  assert.equal(s.pilot.button.word, 'NO TARGET');
  s.foe('light_tank', 32, 32);
  s.a.credits = PRICE - 1;
  s.run(6);
  assert.deepEqual(s.pilot.button, { word: `NEED $${PRICE}`, ready: false });
  s.a.credits = 1000;
  s.team.cooldown = 70;
  s.run(1);
  assert.deepEqual(s.pilot.button, { word: 'READY IN 4', ready: false });
  assert.ok(!s.pilot.press());
}

// ---- The picture is where the drone will be ----
for (const delay of DELAYS) {
  const s = new Sky(delay);
  s.foe('harvester', 38, 32);
  s.launch();
  const shown: { tick: number; x: number; y: number }[] = [];
  let worst = 0;
  const p = s.pilot as unknown as { next: { x: number; y: number } };
  for (let i = 0; i < 70; i++) {
    s.tick(() => s.pilot.turn(0.05 * Math.sin(i / 7), 0));
    shown.push({ tick: s.sim.tick + s.lag, ...p.next });
    const d = s.pilot.drone;
    const then = shown.find((o) => o.tick === s.sim.tick);
    if (d && then) worst = Math.max(worst, Math.hypot(d.x - then.x, d.y - then.y));
  }
  assert.ok(worst <= 2, `${delay} ms: the drone is ${worst.toFixed(0)} subtiles from where it was shown`);
  assert.ok(s.jump < 0.05, `${delay} ms: the picture jumps by ${s.jump.toFixed(3)} tiles`);
}

// ---- The look ----
{
  const s = new Sky(100);
  s.foe('light_tank', 34, 32);
  s.launch();
  s.tick(() => s.pilot.turn(3, 0));
  const off = Math.abs(Math.atan2(Math.sin(s.pilot.lookYaw - s.pilot.fpv.yaw), Math.cos(s.pilot.lookYaw - s.pilot.fpv.yaw)));
  assert.ok(off <= Math.PI / 3 + 1e-6, `the look is ${((off * 180) / Math.PI).toFixed()} degrees off the nose`);
  // The first half second is deaf: a double tap commits nothing.
  assert.ok(!s.pilot.press());
}

// ---- Boost: once, for two seconds, ready again six after it began ----
{
  const s = new Sky(200);
  s.foe('light_tank', 38, 32);
  s.launch();
  assert.ok(s.pilot.boost());
  assert.ok(!s.pilot.boost(), 'the boost is asked for twice');
  s.run(3);
  assert.ok(s.pilot.fpv.boost && s.pilot.fpv.speed > 4.6, `boosting it flies ${s.pilot.fpv.speed.toFixed(1)} tiles a second`);
  assert.ok(s.pilot.boostWait()! > 5 && s.pilot.boostWait()! <= 6);
}

// ---- Every way to end ----
const ends: Record<string, string> = {};
function ends_(name: string, want: FlightEnd['why'], delay: number, stage: (s: Sky) => ((dt: number) => void) | void): Sky {
  const s = new Sky(delay);
  const each = stage(s) ?? follow(s);
  const { why } = s.fly(each);
  ends[`${name}, ${delay} ms`] = why;
  assert.equal(why, want, `${name}, ${delay} ms`);
  s.run(12);
  assert.equal(s.pilot.phase, 'above', `${name}: after the static`);
  assert.ok(s.tornS <= 0.5, `${name}: static for ${s.tornS} s`);
  assert.equal(s.sim.drivenUnitOf('n-0')?.id, s.team.hp > 0 ? s.team.id : undefined, `${name}: he is not back at his team`);
  return s;
}
for (const delay of [0, 200]) {
  ends_('committed', 'hit', delay, (s) => {
    s.foe('light_tank', 30, 32);
    s.launch();
    return () => {
      follow(s)();
      if (s.pilot.open) s.pilot.press();
    };
  });
  ends_('uncommitted', 'hit', delay, (s) => {
    s.foe('light_tank', 30, 32);
    s.launch();
  });
  ends_('jammed', 'jammed', delay, (s) => {
    const t = s.foe('light_tank', 30, 32);
    s.launch();
    s.put('b', 'air_guard', t.x / S, t.y / S + 1);
    // Its guns alone would do as well: this one is about its jammer, and he does not commit in time.
    return () => {
      follow(s)();
      if (s.pilot.drone) s.pilot.drone.hp = 1e6;
    };
  });
  ends_('too far', 'far', delay, (s) => {
    s.foe('light_tank', 38, 32);
    s.launch();
    let t = 0;
    return (dt) => {
      t += dt;
      // Past the target and across the map: that way there is room for the longest reach of any nation.
      if (t < 0.2) s.pilot.turn(0.06, 0);
    };
  });
  ends_('battery', 'battery', delay, (s) => {
    s.foe('light_tank', 34, 32);
    s.launch();
    return () => s.pilot.turn(0.2, 0);
  });
  ends_('shot down', 'shot', delay, (s) => {
    s.foe('light_tank', 34, 32);
    s.launch();
    for (let i = 0; i < 8; i++) s.put('b', 'recon_buggy', 28 + i, 34);
  });
  ends_('slipped away', 'slipped', delay, (s) => {
    const t = s.foe('recon_buggy', 32, 32);
    s.launch();
    return () => {
      follow(s)();
      if (s.pilot.open) s.pilot.press();
      // At the last moment it is somewhere else.
      if (s.pilot.committed && s.pilot.to < 0.5 && t.y < 34 * S) t.y = t.prevY = t.y + 4 * S;
    };
  });
  ends_('crew dead', 'crew', delay, (s) => {
    s.foe('light_tank', 38, 32);
    s.launch();
    s.run(5);
    s.team.hp = 0;
  });
}
// Smoke: an uncommitted drone loses its target, and the box goes.
{
  const s = new Sky(200);
  const t = s.foe('light_tank', 30, 32);
  s.launch();
  s.run(20, follow(s));
  t.ability = { id: 'smoke', untilTick: s.sim.tick + 400, readyTick: s.sim.tick + 800 };
  t.drive = { seatIndex: 1, throttle: 0, fracX: 0, fracY: 0, aim: null, heardTick: s.sim.tick + 400, stillTicks: 0 };
  let open = false;
  let smoked = false;
  const end = s.fly(() => {
    const lost = s.pilot.drone?.flight?.sees === false;
    smoked ||= lost;
    if (lost) open ||= s.pilot.open || s.pilot.locked || !!s.pilot.target;
  });
  assert.ok(smoked && !open, 'the box stays on what is in the smoke');
  assert.notEqual(end.why, 'hit');
  ends['smoked, 200 ms'] = end.why;
}
console.log(`dronePilot: ${Object.entries(ends).map(([k, v]) => `${k}: ${v}`).join(' · ')}`);

// ---- The battle stalls just as a hit is shown: the static is over in half a second all the same ----
{
  const s = new Sky(200);
  s.foe('light_tank', 32, 32);
  s.launch();
  for (let i = 0; i < 200 && s.pilot.phase !== 'static'; i++) s.tick(follow(s));
  assert.ok(s.pilot.phase === 'static' && s.pilot.flying, 'setup: no hit is shown before its time');
  let torn = 0;
  for (let i = 0; i < 180; i++) {
    s.pilot.frame(1 / 60, 0);
    if (s.pilot.tear() > 0) torn += 1 / 60;
  }
  assert.ok(torn > 0.2 && torn <= 0.5, `static for ${torn.toFixed(2)} s`);
}

// ---- A hit that is shown and does not come true: it flies on ----
{
  const s = new Sky(300);
  const t = s.foe('recon_buggy', 32, 32);
  s.launch();
  let moved = false;
  for (let i = 0; i < 200 && !s.pilot.end; i++) {
    s.tick(follow(s));
    if (s.pilot.phase === 'static' && !moved) {
      moved = true;
      t.y = t.prevY = t.y + 3 * S;
    }
  }
  assert.ok(moved, 'setup: never shown as a hit');
  assert.deepEqual(s.phases.slice(0, 4), ['team', 'flight', 'static', 'flight'], 'after a hit that was none');
}

// ---- The next one with the same button ----
for (const delay of DELAYS) {
  const s = new Sky(delay);
  const t = s.foe('light_tank', 30, 32);
  s.launch();
  s.fly(follow(s));
  s.team.cooldown = 0;
  s.run(10);
  assert.deepEqual([s.pilot.phase, s.pilot.button.word], ['above', `NEXT ${PRICE}`], `${delay} ms`);
  for (let i = 0; i < 14; i++) s.tick(() => void (s.pilot.phase === 'flight' || s.pilot.press()));
  assert.equal(s.flown.size, 2, `${delay} ms: ${s.flown.size - 1} more drones after NEXT`);
  assert.equal(s.pilot.targetId, t.id);
  // Let go, it flies on to what it was sent at, and nobody holds the team.
  s.pilot.release();
  s.run(s.lag + 1);
  assert.equal(s.sim.drivenUnitOf('n-0'), undefined);
  assert.ok(s.sim.state.entities.some((e) => e.flight && !e.flight.end), 'a drone let go is gone');
}

// ---- Ten flights each, by a scripted hand ----
type Scene = 'stands' | 'drives' | 'rear';
function flights(hand: Hand, delay: number, scene: Scene): { hits: number; rear: number; committed: number } {
  const rng = new Mulberry32(977 * (delay + 1) + hand.length);
  const rnd = () => rng.nextU32() / 2 ** 32;
  const tally = { hits: 0, rear: 0, committed: 0 };
  for (let n = 0; n < 10; n++) {
    const s = new Sky(delay);
    const [x, y] = [28 + (n % 5), 28 + ((n * 3) % 9)];
    const t = s.foe('light_tank', x, y);
    t.heading = 128;
    s.look = Math.atan2(y - 32, x - 12);
    s.launch();
    const robot = new DroneRobot(hand, scene === 'rear' ? 'rear' : 'straight', rnd);
    let committed = false;
    const end = s.fly((dt) => {
      const { pilot } = s;
      if (scene === 'drives') {
        t.prevX = t.x;
        t.prevY = t.y;
        t.y += ((Math.floor(s.ms / 2500) + n) % 2 ? 1 : -1) * 6;
        t.heading = (Math.floor(s.ms / 2500) + n) % 2 ? 64 : 192;
      }
      committed ||= pilot.committed;
      const d = pilot.fpv;
      const a = robot.see(s.ms / 1000, { aside: pilot.aside, on: Math.abs(pilot.aside) < 0.6, tiles: pilot.tiles, to: pilot.to, open: pilot.open, flying: pilot.phase === 'flight', committed: pilot.committed, aspect: Math.atan2(Math.sin(((t.heading * Math.PI) / 128) - Math.atan2(d.z - t.y / S, d.x - t.x / S)), Math.cos(((t.heading * Math.PI) / 128) - Math.atan2(d.z - t.y / S, d.x - t.x / S))) }, dt);
      pilot.turn(a.yaw, 0, hand === 'thumb');
      if (a.boost) pilot.boost();
      if (a.fire) pilot.press();
    });
    if (end.why === 'hit') tally.hits++;
    if (end.side === 'rear') tally.rear++;
    if (committed) tally.committed++;
  }
  return tally;
}
const rows: string[] = [];
for (const hand of ['mouse', 'thumb', 'pad'] as const)
  for (const delay of [0, 200]) {
    const [stands, drives, rear] = (['stands', 'drives', 'rear'] as const).map((scene) => flights(hand, delay, scene));
    rows.push(`${hand}, ${delay} ms: stands ${stands.hits}/10, drives ${drives.hits}/10, to the rear ${rear.hits}/10 (${rear.rear} in the rear)`);
    assert.ok(stands.hits === 10 && stands.committed === 10, `${hand}, ${delay} ms: ${stands.hits} of 10 hit what stands still, ${stands.committed} committed`);
    assert.ok(drives.hits >= 7, `${hand}, ${delay} ms: ${drives.hits} of 10 hit what drives`);
    assert.ok(rear.hits >= 8, `${hand}, ${delay} ms: ${rear.hits} of 10 by way of the rear`);
  }
console.log(rows.join('\n'));
console.log('dronePilot: ok');
