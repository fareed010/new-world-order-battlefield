/**
 * Flying FPV drones by hand in a real browser, for corners3d.ts: a team and its targets are staged, and a scripted hand
 * (droneRobot.ts) sees only what stands in the goggles and moves the real mouse, a real finger or a gamepad's stick.
 * Functions that are sent to the page as source use nothing outside themselves.
 */
import type { Page } from 'playwright-core';
import type { GameController } from '../src/app/play/[matchId]/game/controller';
import { DroneRobot, type Glance, type Hand } from '../src/app/play/[matchId]/game/__checks__/droneRobot';
import type { Entity } from '../src/engine';
import { sleep } from './devServer';

/** What a case of corners3d.ts gives. */
export interface Flyer {
  readonly page: Page;
  run<A extends readonly unknown[]>(f: (...a: A) => unknown, ...args: A): Promise<unknown>;
  shot(name: string): Promise<void>;
}

/** Battles of this page have FPV drones, and so many ticks (50 ms each) between a hand and its effect. */
export const dronesWithDelay = (ticks: number) => `{ const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    try { const s = JSON.parse(v); if (s && s.config && s.bots) { s.config.drones = true; s.config.inputDelayTicks = ${ticks}; v = JSON.stringify(s); } } catch {}
    return set.call(this, k, v);
  }; }`;

/** How a flight is to be spoiled. */
export type Trouble = 'none' | 'jam' | 'guns' | 'smoke' | 'far' | 'miss' | 'crew' | 'battery' | 'stopped';

export interface Staged {
  team: number;
  target: number;
}

/** One Drone Team, an enemy tank so many tiles before it, and one of ours that sees it. The team is ridden in first person and looks at the tank. */
function stage(far: number, kind: string): Staged | null {
  const g = (window as { __game?: GameController }).__game;
  // The host of a skirmish has every tick there at once, and with more than two of them waiting the battle runs at three times its speed.
  // A relay's come one at a time.
  const line = g as unknown as { host: { drainTicks(): unknown[]; paced?: boolean }; loop: { bufferedTicks: number } } | undefined;
  if (line && !line.host.paced) {
    line.host.paced = true;
    const drain = line.host.drainTicks.bind(line.host);
    const waiting: unknown[] = [];
    line.host.drainTicks = () => {
      waiting.push(...drain());
      return line.loop.bufferedTicks < 1 ? waiting.splice(0, 1) : [];
    };
  }
  const me = g?.sim.findPlayer(g.localNationId);
  const foe = g?.sim.state.players.find((p) => p.id !== g.localNationId);
  const home = g?.sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === g.localNationId);
  if (!g || !me || !foe || !home) return null;
  const { width, height } = g.sim.state;
  const sim = g.sim as unknown as { spawnUnitNear(p: unknown, d: unknown, near: { x: number; y: number; tileW: number; tileH: number }): Entity };
  const [dx, dy] = [width / 2 - home.x / 256, height / 2 - home.y / 256].map((v, _i, a) => v / Math.hypot(a[0], a[1]));
  const put = (p: typeof me, id: string, at: number, aside: number): Entity =>
    Object.assign(sim.spawnUnitNear(p, p.techTree.units[id], { x: home.x + (dx * at - dy * aside) * 256, y: home.y + (dy * at + dx * aside) * 256, tileW: 1, tileH: 1 }), { holdPosition: true, maxHp: 1e6, hp: 1e6, order: 'idle', cooldown: 1e6 });
  (g as unknown as { host: { bots: unknown[] } }).host.bots.length = 0;
  me.credits = 50_000;
  // What the flight before was spoiled with, and its team, are gone.
  for (const e of g.sim.state.entities) if (e.kind === 'unit' && (e.ownerId === foe.id || e.typeId === 'drone_team' || e.typeId === 'engineer')) e.hp = 0;
  const team = put(me, 'drone_team', 6, 0);
  team.cooldown = 0;
  const target = put(foe, kind, 6 + far, 1);
  put(me, 'engineer', 4 + far, 4);
  g.views.leave();
  g.views.enter(team, 'first');
  g.views.pilot!.face(Math.atan2(target.y - team.y, target.x - team.x));
  return { team: team.id, target: target.id };
}

/** The same in a World Crisis, on open ground beside the army base next to the strait: a team of the own side, and what it is sent at. */
function stageCrisis(far: number, kind: string): Staged | null {
  const g = (window as { __game?: GameController }).__game;
  const me = g?.sim.findPlayer(g.localNationId);
  const foe = g?.sim.state.players.find((p) => p.id !== g.localNationId);
  const base = g?.sim.state.entities.find((e) => e.typeId === 'army_base' && e.y < 140 * 256);
  if (!g || !me || !foe || !base) return null;
  const { width, structureGrid } = g.sim.state;
  const open = (x: number, y: number): boolean => {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= far + 3; dx++) if (g.sim.groundRegionAt(x + dx, y + dy) < 0 || structureGrid[(y + dy) * width + x + dx]) return false;
    return true;
  };
  let at: { x: number; y: number } | null = null;
  for (let r = 6; r < 50 && !at; r++) for (let k = 0; k < 48 && !at; k++) {
    const [x, y] = [Math.round(base.x / 256 + r * Math.cos(k / 7.6)), Math.round(base.y / 256 + r * Math.sin(k / 7.6))];
    if (open(x, y)) at = { x, y };
  }
  if (!at) return null;
  (g as unknown as { host: { bots: unknown[] } }).host.bots.length = 0;
  const { x, y } = at;
  for (const e of g.sim.state.entities) if (e.kind === 'unit' && Math.hypot(e.x / 256 - x, e.y / 256 - y) < 25) e.hp = 0;
  const sim = g.sim as unknown as { spawnUnitNear(p: unknown, d: unknown, near: object): Entity; theatre: { s: { sides: { purses: number[] }[] } } };
  for (const side of sim.theatre.s.sides) side.purses.fill(50_000);
  const put = (p: typeof me, id: string, dx: number, dy: number): Entity => {
    const e = sim.spawnUnitNear(p, p.techTree.units[id], { x: (x + dx) * 256, y: (y + dy) * 256, tileW: 1, tileH: 1 });
    // The war goes on around them: neither falls before the drone is there.
    return Object.assign(e, { holdPosition: true, order: 'idle', hp: 100_000, maxHp: 100_000 });
  };
  const team = put(me, 'drone_team', 0, 0);
  const target = put(foe, kind, far, 1);
  target.cooldown = 1e6;
  put(me, 'recon_buggy', far - 3, -2).cooldown = 1e6;
  g.centerOnTile(target.x / 256, target.y / 256);
  return { team: team.id, target: target.id };
}

/** Into the seat of the team, eyes on what it is sent at. */
function rideTeam(ids: Staged): void {
  const g = (window as { __game?: GameController }).__game!;
  const [team, target] = [ids.team, ids.target].map((id) => g.sim.getEntity(id)!);
  g.views.leave();
  g.views.enter(team, 'first');
  g.views.pilot!.face(Math.atan2(target.y - team.y, target.x - team.x));
}

/** Now something goes wrong. */
function spoil(ids: Staged, how: Trouble): void {
  const g = (window as { __game?: GameController }).__game;
  const s = g?.views.sortie;
  const t = g?.sim.getEntity(ids.target);
  const foe = g?.sim.state.players.find((p) => p.id === t?.ownerId);
  if (!g || !s || !t || !foe) return;
  const sim = g.sim as unknown as { spawnUnitNear(p: unknown, d: unknown, near: object): Entity; damage(t: Entity, n: number, source: null, by: null, ignoreArmor: boolean): void };
  const put = (id: string, x: number, y: number) => Object.assign(sim.spawnUnitNear(foe, foe.techTree.units[id], { x, y, tileW: 1, tileH: 1 }), { holdPosition: true, maxHp: 1e6, hp: 1e6, order: 'idle' });
  const d = s.drone;
  // Every enemy with a machine gun shoots at drones: what is not about that has a hull that lasts.
  if (d && how !== 'guns') d.hp = 1e6;
  if (how === 'jam') {
    put('air_guard', t.x, t.y + 256);
  } else if (how === 'guns' && d) {
    d.hp = 1;
    for (let i = 0; i < 6; i++) put('recon_buggy', t.x + (i % 3) * 300, t.y + 500);
  }
  else if (how === 'smoke') {
    // Nobody sits at its controls here, so what a driver would do has to be held.
    const held = { ability: { id: 'smoke', untilTick: g.sim.tick + 400, readyTick: g.sim.tick + 900 }, drive: { seatIndex: 0, throttle: 0, fracX: 0, fracY: 0, aim: null, heardTick: g.sim.tick + 900, stillTicks: 0 } };
    for (const [k, v] of Object.entries(held)) Object.defineProperty(t, k, { configurable: true, get: () => v, set: () => undefined });
  } else if (how === 'stopped') {
    // Whoever has it: the rule is the same for every nation's.
    const real = g.sim.getUnitDef.bind(g.sim);
    const plated = { ...real(t)!, guards: { against: ['drone' as const], charges: 2, refillTicks: 400 } };
    g.sim.getUnitDef = (e) => (e.id === t.id ? plated : real(e));
  } else if (how === 'crew') sim.damage(g.sim.getEntity(ids.team)!, 1e8, null, null, true);
  else if (how === 'battery' && d?.flight) (d.flight as { launchedTick: number }).launchedTick = g.sim.tick - 385;
  else if (how === 'miss' && d) {
    // Aside at the very last, faster than anything drives.
    const step = setInterval(() => {
      if (s.to > 0.45) return;
      clearInterval(step);
      const yaw = (d.heading * Math.PI) / 128;
      t.x = t.prevX = Math.round(t.x - Math.sin(yaw) * 900);
      t.y = t.prevY = Math.round(t.y + Math.cos(yaw) * 900);
    }, 10);
  }
}

/** Somebody shoots at the base. */
function raid(): void {
  const g = (window as { __game?: GameController }).__game!;
  const foe = g.sim.state.players.find((p) => p.id !== g.localNationId)!;
  const home = g.sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === g.localNationId)!;
  (g.sim as unknown as { damage(t: Entity, n: number, source: null, by: string, ignoreArmor: boolean): void }).damage(home, 20, null, foe.id, true);
}

/** The scripted hand takes over, from the next picture on. Every flight that ends is put down. */
function letRobotFly(source: string, hand: Hand, targetId: number, seed: number, goal: 'straight' | 'rear', away: boolean): void {
  type Page = { __game?: GameController; __pad?: { axes: number[]; buttons: { pressed: boolean; value: number }[] }; __flights?: string[]; __robot?: number; __away?: boolean; __strike?: boolean };
  const w = window as unknown as Page;
  if (w.__robot) cancelAnimationFrame(w.__robot);
  const Robot = (0, eval)(`(${source})`) as typeof DroneRobot;
  let n = seed;
  const rnd = () => (n = (n * 48271) % 2147483647) / 2147483647;
  const robot = new Robot(hand, goal, rnd);
  const flights: string[] = (w.__flights = []);
  w.__away = away;
  w.__strike = true;
  let last = performance.now();
  let told: object | null = null;
  let press = 0;
  let turned = 0;
  const canvas = document.querySelector<HTMLCanvasElement>('canvas[aria-label="Battlefield"]')!;
  const finger = { x: innerWidth * 0.4, y: innerHeight * 0.4, down: false };
  const touch = (type: string) => {
    const t = new Touch({ identifier: 7, target: canvas, clientX: finger.x, clientY: finger.y });
    canvas.dispatchEvent(new TouchEvent(type, { changedTouches: [t], touches: type === 'touchend' ? [] : [t], bubbles: true, cancelable: true }));
  };
  const frame = () => {
    w.__robot = requestAnimationFrame(frame);
    const g = w.__game;
    const s = g?.views.sortie;
    const t = g?.sim.getEntity(targetId);
    if (!g || !s || !t) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (s.end && s.end !== told) {
      told = s.end;
      flights.push(`${s.end.why}${s.end.side ? ` ${s.end.side}` : ''}`);
    }
    const half = Math.atan(Math.tan((g.views.battle!.world.camera.fov * Math.PI) / 360) * (innerWidth / innerHeight));
    const from = Math.atan2(s.fpv.z - t.y / 256, s.fpv.x - t.x / 256);
    const aspect = (t.heading * Math.PI) / 128 - from;
    const glance: Glance = { aside: s.aside, on: Math.abs(s.aside) < half, tiles: s.tiles, to: s.to, open: s.open && w.__strike!, flying: s.phase === 'flight', committed: s.committed, aspect: Math.atan2(Math.sin(aspect), Math.cos(aspect)) };
    const a = robot.see(now / 1000, glance, dt);
    if (w.__away) {
      // Half round, and then away from everything.
      if (s.phase === 'flight') turned += dt;
      a.yaw = turned < 1.9 ? 1.5 * dt : 0;
      a.boost = a.fire = false;
    }
    if (hand === 'mouse') {
      if (a.yaw) canvas.dispatchEvent(new MouseEvent('mousemove', { movementX: a.yaw / 0.0023, movementY: 0, bubbles: true }));
      if (a.fire) for (const type of ['mousedown', 'mouseup']) canvas.dispatchEvent(new MouseEvent(type, { button: 0, bubbles: true, cancelable: true }));
      if (a.boost) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', bubbles: true }));
    } else if (hand === 'thumb') {
      // A stroke that nears the edge of the glass is lifted and begun again.
      if (finger.down && (Math.abs(finger.x - innerWidth * 0.4) > innerWidth * 0.3 || s.phase !== 'flight')) {
        touch('touchend');
        finger.down = false;
      }
      if (a.yaw && s.phase === 'flight') {
        if (!finger.down) {
          finger.x = innerWidth * 0.4;
          finger.down = true;
          touch('touchstart');
        }
        finger.x += a.yaw / 0.0062;
        touch('touchmove');
      }
      if (a.fire) {
        const b = document.querySelector<HTMLElement>('[data-drone] button:last-of-type.border-\\[3px\\]');
        const r = b?.getBoundingClientRect();
        if (b && r) for (const type of ['pointerdown', 'pointerup']) b.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: r.x + 40, clientY: r.y + 40, bubbles: true }));
      }
    } else if (w.__pad) {
      // The stick is curved: what turns by this much a second.
      const v = Math.max(-1, Math.min(1, a.yaw / Math.max(0.001, dt) / 2.9));
      w.__pad.axes[2] = Math.abs(v) < 0.02 ? 0 : Math.sign(v) * (0.16 + 0.84 * Math.sqrt(Math.abs(v)));
      if (a.fire) press = 4;
      const on = press-- > 0;
      w.__pad.buttons[7] = { pressed: on, value: on ? 1 : 0 };
      w.__pad.buttons[0] = { pressed: a.boost, value: a.boost ? 1 : 0 };
    }
  };
  w.__robot = requestAnimationFrame(frame);
}

export interface Sky {
  phase: string | null;
  word: string | null;
  to: number;
  noise: number;
  committed: boolean;
  line: string;
  why: string | null;
  flights: string[];
  aloft: number;
  driven: string | null;
  tick: number;
  age: number;
  /** "Base under attack" is up. */
  alarm: boolean;
  riding: boolean;
  /** From the middle of the view from above to the base: 0.5 is the rim. */
  fromHome: number;
}

function sky(): Sky {
  const w = window as unknown as { __game?: GameController; __flights?: string[] };
  const g = w.__game!;
  const s = g.views.sortie;
  const inner = g as unknown as { baseAttack(): object | null; cam: { viewW: number; viewH: number }; unitScreenPos(e: Entity): { x: number; y: number } };
  const home = g.sim.state.entities.find((e) => e.kind === 'structure' && e.ownerId === g.localNationId);
  const at = home && inner.unitScreenPos(home);
  return {
    alarm: inner.baseAttack() !== null, riding: g.views.pilot !== null, fromHome: at ? Math.max(Math.abs(at.x / inner.cam.viewW - 0.5), Math.abs(at.y / inner.cam.viewH - 0.5)) : 9,
    tick: g.sim.tick, age: s?.drone?.flight ? g.sim.tick - s.drone.flight.launchedTick : -1,
    phase: s?.phase ?? null, word: s?.button.word ?? null, to: s && Number.isFinite(s.to) ? s.to : 99, noise: s?.noise ?? 0, committed: s?.committed ?? false, line: s?.line ?? '', why: s?.end?.why ?? null, flights: w.__flights ?? [],
    aloft: g.sim.state.entities.filter((e) => e.flight && !e.flight.end && e.ownerId === g.localNationId).length,
    driven: g.sim.state.entities.find((e) => e.drive && e.ownerId === g.localNationId)?.typeId ?? null,
  };
}

function ready(id: number, credits: number): void {
  const g = (window as { __game?: GameController }).__game!;
  g.sim.getEntity(id)!.cooldown = 0;
  g.sim.findPlayer(g.localNationId)!.credits = credits;
}

export class Flights {
  staged: Staged | null = null;
  constructor(
    private readonly t: Flyer,
    readonly hand: Hand,
  ) {}

  look = () => this.t.run(sky) as Promise<Sky>;

  async wait(what: string, ok: (s: Sky) => boolean, ms = 20_000): Promise<Sky> {
    let s = await this.look();
    for (const end = Date.now() + ms; !ok(s); s = await this.look()) {
      if (Date.now() > end) throw new Error(`${this.hand}: waited ${ms / 1000} s for ${what}: ${JSON.stringify(s)}`);
      await sleep(40);
    }
    return s;
  }

  async stage(far = 17, kind = 'light_tank'): Promise<void> {
    this.staged = (await this.t.run(stage, far, kind)) as Staged | null;
    if (!this.staged) throw new Error('no battle to stage a Drone Team in');
  }

  /** In a World Crisis; seen from above until `ride`. */
  async stageCrisis(far = 8, kind = 'light_tank'): Promise<Staged> {
    this.staged = (await this.t.run(stageCrisis, far, kind)) as Staged | null;
    if (!this.staged) throw new Error('no open ground to stage a drone team on');
    return this.staged;
  }

  ride = () => this.t.run(rideTeam, this.staged!);

  spoil = (how: Trouble) => this.t.run(spoil, this.staged!, how);

  /** The base is shot at until the pilot is told of it. */
  async alarm(): Promise<void> {
    for (const end = Date.now() + 15_000; !(await this.look()).alarm; await sleep(300)) {
      if (Date.now() > end) throw new Error(`${this.hand}: nobody tells the pilot that the base is under attack`);
      await this.t.run(raid);
    }
  }

  robot = (seed = 11, goal: 'straight' | 'rear' = 'straight', away = false) => this.t.run(letRobotFly, DroneRobot.toString(), this.hand, this.staged!.target, seed, goal, away);

  /** The hand no longer presses, or no longer steers for the target. */
  set = (key: '__strike' | '__away', on: boolean) => this.t.page.evaluate(`window.${key} = ${on}`);

  /** The one button, as a player presses it; `times` for a finger that hammers. */
  async press(times = 1): Promise<void> {
    const { page } = this.t;
    for (let i = 0; i < times; i++) {
      if (this.hand === 'mouse') await page.mouse.click(400, 300);
      else if (this.hand === 'thumb') await page.locator('button.border-\\[3px\\]').last().tap({ force: true, timeout: 3000 }).catch(() => undefined);
      else {
        await page.evaluate('__pad.buttons[7] = { pressed: true, value: 1 }');
        await sleep(60);
        await page.evaluate('__pad.buttons[7] = { pressed: false, value: 0 }');
        await sleep(60);
      }
    }
  }

  async launch(times = 1): Promise<void> {
    await this.t.run(ready, this.staged!.team, 50_000);
    await this.wait('the button to be ready', (s) => s.word === 'LAUNCH' || /^NEXT \d+$/.test(s.word ?? ''), 6000);
    await this.press(times);
    await this.wait('a flight after the press', (s) => s.phase === 'flight', 3000);
  }

  /** So many flights by the scripted hand; how each of them ended. */
  async fly(n: number, seed: number, goal: 'straight' | 'rear' = 'straight'): Promise<string[]> {
    for (let i = 0; i < n; i++) {
      if (i === 0) await this.wait('the team', (s) => s.phase === 'team');
      await this.launch();
      if (i === 0) await this.robot(seed, goal);
      await this.wait('the end of the flight', (s) => s.phase === 'above' && s.flights.length > i, 40_000);
      await sleep(300);
    }
    return (await this.look()).flights;
  }
}
