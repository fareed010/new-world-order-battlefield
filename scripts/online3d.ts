/**
 * Two real browsers and an AI nation play one online match in 3D, through the real relay, over a bad line.
 *
 *   npm run test:online3d                   everything (needs Chrome; under a minute once the pages are compiled)
 *     --delay=150 --jitter=50               one-way delay of the line, and how much later a message may be, in ms
 *     --worse=100                           added to that on one player's line in the middle of the match
 *     --shots=dir                           save pictures of the key moments
 *
 * They open and join a briefing by invite, drive soldiers at each other with the keyboard, shoot, and one
 * falls. One page is reloaded with a key held down, the other's line is cut; both take their seats back. One
 * line gets worse, and the match keeps its pace. An offer between the two is declined, the AI's is accepted, the
 * other commander leaves, and the allies win.
 *
 * Fails on: state hashes that differ, a tick rate well below real time, a driven unit that jumps or stays
 * driven without a driver, more graphics memory than agreed, a draw call the driver refuses, or an enemy handed to the 3D view that none of the nation's own eyes can see.
 * Not part of check:all. Takes one of the two browser slots of `npm run shot`.
 */
import { inputDelayFor } from '../server/relay';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { chromium, type Browser, type Page, type WebSocketRoute } from 'playwright-core';
import WebSocket from 'ws';
import type { ClientMessage, ServerMessage } from '../src/shared/types';
import { GPU_ARGS, ORIGIN, ROOT, ensureServer, ignoreHotUpdates, sleep } from './devServer';
import { countGraphicsMemory } from './graphicsMemory';
import { installProbe, type Probe } from './online3dProbe';
import { acquireLock } from './processLock';

const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const DELAY_MS = Number(flag('delay') ?? 150);
const JITTER_MS = Number(flag('jitter') ?? 50);
const WORSE_MS = Number(flag('worse') ?? 100);
const SHOTS = flag('shots');
/** The whole run, server start excluded. */
const LIMIT_MS = 110_000;
const TICK_HZ = 20;
/** Of real time, while both play. */
const LEAST_PACE = 0.9;
/** Farthest a driven soldier's picture may move between two frames, in tiles, on top of its walk. */
const MOST_JUMP = 0.5;

class Failure extends Error {}
function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Failure(what);
}
async function until<T>(what: string, get: () => Promise<T | null | undefined | false> | T | null | undefined | false, ms = 15_000): Promise<T> {
  for (const end = Date.now() + ms; ; await sleep(60)) {
    const v = await get();
    if (v) return v;
    if (hashes.faults.length) throw new Failure(`the two pages simulate different matches (while waiting for: ${what})`);
    if (Date.now() > end) throw new Failure(`waited ${ms / 1000} s for: ${what}`);
  }
}

// ---------------------------------------------------------------------------
// The line
// ---------------------------------------------------------------------------

/** Every checksum either seat sent, by tick: the same tick must hash the same everywhere, replays included. */
class Hashes {
  readonly bySeat = new Map<string, Map<number, number>>();
  readonly faults: string[] = [];

  note(who: string, tick: number, checksum: number): void {
    for (const [other, seen] of this.bySeat) {
      const theirs = seen.get(tick);
      if (theirs !== undefined && theirs !== checksum) this.faults.push(`tick ${tick}: ${who} ${checksum} against ${other} ${theirs}`);
    }
    let mine = this.bySeat.get(who);
    if (!mine) this.bySeat.set(who, (mine = new Map()));
    mine.set(tick, checksum);
  }

  /** Ticks both seats hashed. */
  get compared(): number {
    const [a, b] = [...this.bySeat.values()];
    return a && b ? [...a.keys()].filter((t) => b.has(t)).length : 0;
  }
}

const hashes = new Hashes();

/** A page's connection to the relay, with the delay of a far-away player: late, but in order, as TCP is. */
class Line {
  private route: WebSocketRoute | null = null;
  private relay: WebSocket | null = null;
  private down = false;
  delayMs = DELAY_MS;
  readonly errors: string[] = [];
  readonly sent = new Map<string, number>();
  connections = 0;
  room: string | null = null;
  nations = new Set<string | null>();

  constructor(
    private readonly name: string,
    private readonly port: number,
  ) {}

  async attach(page: Page): Promise<void> {
    await page.routeWebSocket(/^ws:\/\/localhost:8080/, (route) => this.open(route));
  }

  /** One direction: whatever goes in comes out later, never overtaking. */
  private late(): (run: () => void) => void {
    const queue: { at: number; run: () => void }[] = [];
    const pump = () => {
      while (queue.length && queue[0].at <= performance.now()) queue.shift()?.run();
      if (queue.length) setTimeout(pump, Math.max(1, queue[0].at - performance.now()));
    };
    return (run) => {
      queue.push({ at: performance.now() + this.delayMs + Math.random() * JITTER_MS, run });
      if (queue.length === 1) setTimeout(pump, queue[0].at - performance.now());
    };
  }

  private open(route: WebSocketRoute): void {
    if (this.down) {
      void route.close({ code: 1013 });
      return;
    }
    this.connections++;
    const relay = new WebSocket(`ws://127.0.0.1:${this.port}`, { origin: ORIGIN });
    this.route = route;
    this.relay = relay;
    const up = this.late();
    const back = this.late();
    const ready = new Promise<void>((resolve) => relay.once('open', resolve));
    relay.on('error', (e) => this.errors.push(`socket: ${e.message}`));
    route.onMessage((data) => {
      const text = String(data);
      const m = JSON.parse(text) as ClientMessage;
      if (m.type === 'TICK_ACK') hashes.note(this.name, m.tick, m.checksum);
      if (m.type === 'SUBMIT_COMMANDS') for (const c of m.commands) this.sent.set(c.type, (this.sent.get(c.type) ?? 0) + 1);
      void ready.then(() => up(() => relay.readyState === WebSocket.OPEN && relay.send(text)));
    });
    route.onClose(() => void ready.then(() => up(() => relay.close())));
    relay.on('message', (data) => {
      const text = data.toString();
      const m = JSON.parse(text) as ServerMessage;
      if (m.type === 'LOBBY_STATE') {
        this.room = m.lobby.matchId;
        this.nations = new Set(m.lobby.players.map((p) => p.countryId));
      }
      if (m.type === 'DESYNC') this.errors.push(`DESYNC at tick ${m.tick}: ${m.divergedParts.join(', ')}`);
      if (m.type === 'ERROR') this.errors.push(`relay refused: ${m.code} ${m.message}`);
      back(() => {
        if (this.route === route) route.send(text);
      });
    });
    relay.on('close', () => back(() => this.route === route && void route.close()));
  }

  /** What the lobby's settings sheet and nation board send. */
  say(m: ClientMessage): void {
    this.relay?.send(JSON.stringify(m));
  }

  /** The line goes dead for a while, then lets new connections through. */
  async cut(ms: number): Promise<void> {
    this.down = true;
    const { route, relay } = this;
    this.route = null;
    relay?.terminate();
    await route?.close({ code: 1001 });
    await sleep(ms);
    this.down = false;
  }
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });
}

async function startRelay(port: number): Promise<{ child: ChildProcess; log: string[] }> {
  const log: string[] = [];
  const child = spawn(path.join(ROOT, 'node_modules', '.bin', 'tsx'), ['server/index.ts'], { cwd: ROOT, env: { ...process.env, PORT: String(port), MIN_PLAYERS: '2', ALLOWED_ORIGINS: '' } });
  const take = (d: Buffer) => log.push(...d.toString().split('\n').filter(Boolean));
  child.stdout?.on('data', take);
  child.stderr?.on('data', take);
  await until('the relay to listen', () => log.some((l) => l.includes('listening')) || (child.exitCode !== null && Promise.reject(new Failure(`the relay ended:\n${log.join('\n')}`))));
  return { child, log };
}

// ---------------------------------------------------------------------------
// A player
// ---------------------------------------------------------------------------

class Player {
  readonly errors: string[] = [];
  private constructor(
    readonly name: string,
    readonly page: Page,
    readonly line: Line,
  ) {}

  static async create(browser: Browser, name: string, port: number): Promise<Player> {
    const context = await browser.newContext({ viewport: { width: 1120, height: 700 } });
    const page = await context.newPage();
    const p = new Player(name, page, new Line(name, port));
    page.on('pageerror', (e) => p.errors.push(`uncaught: ${e.message}`));
    // The driver reports a wrong draw call as a warning.
    page.on('console', (m) => (m.type() === 'error' || m.text().includes('GL_INVALID')) && p.errors.push(m.text().replace(/^\[\S+\] /, '').slice(0, 400)));
    await ignoreHotUpdates(page);
    await p.line.attach(page);
    // Functions passed to the page carry esbuild's name helper.
    await page.addInitScript('globalThis.__name = (f) => f');
    // The heaviest pictures, whatever this machine would be given.
    await page.addInitScript(`localStorage.setItem('rts.graphics', JSON.stringify('high'))`);
    await page.addInitScript(countGraphicsMemory);
    await page.addInitScript(installProbe);
    return p;
  }

  probe<T>(run: (p: Probe) => T): Promise<T> {
    return this.page.evaluate(`(${run.toString()})(window.__probe)`) as Promise<T>;
  }

  /** In the match, landed, and drawing it in 3D. */
  async landed(): Promise<void> {
    await until(`${this.name}'s battlefield`, () => this.probe((p) => p.drawing()).catch(() => false), 40_000);
    await this.page.keyboard.press('Shift');
    await until(`${this.name} to be over the base`, () => this.probe((p) => p.ready()), 10_000);
  }

  /** Take a soldier in third person. */
  async ride(): Promise<number> {
    await this.page.keyboard.press('v');
    return until(`${this.name} to ride a unit`, () => this.probe((p) => p.riding()), 5000);
  }

  async shot(name: string): Promise<void> {
    if (SHOTS) await this.page.screenshot({ path: path.join(SHOTS, `${name}-${this.name}.png`) });
  }
}

const t0 = performance.now();
const said = (text: string) => console.log(`${((performance.now() - t0) / 1000).toFixed(1).padStart(5)} s  ${text}`);

async function brief(a: Player, b: Player): Promise<void> {
  await Promise.all([a.page.goto(`${ORIGIN}/play`, { waitUntil: 'domcontentloaded' }), b.page.goto(`${ORIGIN}/play`, { waitUntil: 'domcontentloaded' })]);
  const create = a.page.locator('#entry-create');
  // A click before the page has woken up does nothing.
  await until('the briefing form', async () => (await create.isVisible()) || void (await a.page.getByRole('button', { name: 'Set up a briefing' }).click({ timeout: 1000 }).catch(() => undefined)));
  await create.click({ timeout: 5000 });
  await a.page.waitForURL('**/lobby**');
  const code = await until('a room code', () => a.line.room);
  await b.page.goto(`${ORIGIN}/join/${code}`, { waitUntil: 'domcontentloaded' });
  await b.page.waitForURL('**/lobby**');
  await a.page.locator('#ready').waitFor({ timeout: 10_000 });
  await b.page.locator('#ready').waitFor({ timeout: 10_000 });
  a.line.say({ type: 'SELECT_COUNTRY', countryId: 'russia' });
  b.line.say({ type: 'SELECT_COUNTRY', countryId: 'iran' });
  await until('both nations', () => a.line.nations.has('russia') && a.line.nations.has('iran'), 5000);
  a.line.say({ type: 'UPDATE_SETTINGS', settings: { mapId: 'world', diplomacy: 'open', mapEvents: false, aiNations: [{ countryId: 'china', difficulty: 'easy' }] } });
  // The relay picks the match's input delay from the pings the pages report.
  await sleep(2500);
  for (const p of [a, b]) await p.page.locator('#ready').click({ timeout: 10_000 });
  said(`both ready in briefing ${code}`);
}

async function duel(a: Player, b: Player): Promise<void> {
  const [ua, ub] = await Promise.all([a.ride(), b.ride()]);
  await Promise.all([a, b].map((p) => p.probe((q) => q.measure())));
  // The mouse turns the look.
  const look = await a.probe((p) => p.look());
  await a.page.mouse.move(500, 350);
  await a.page.mouse.move(640, 350, { steps: 4 });
  await until('the mouse to turn the view', async () => Math.abs((await a.probe((p) => p.look())) - look) > 0.1, 3000);
  await a.page.keyboard.down('w');
  await b.page.keyboard.down('w');
  said('both drive at each other');
  let shown = false;
  const fallen = await until(
    'one of the two to fall',
    async () => {
      const [ra, rb] = await Promise.all([a.probe((p) => p.hunt()), b.probe((p) => p.hunt())]);
      for (const [p, r] of [[a, ra], [b, rb]] as const) {
        if (r.fire) {
          await p.page.keyboard.up('w');
          await p.page.keyboard.down('Space');
        }
      }
      if (ra.fire && rb.fire && !shown) {
        shown = true;
        await Promise.all([a.shot('1-duel'), b.shot('1-duel')]);
      }
      const { hz, seconds } = await a.probe((p) => p.measured());
      check(seconds < 6 || hz > TICK_HZ * LEAST_PACE, `the match runs at ${hz.toFixed(1)} ticks a second instead of ${TICK_HZ}`);
      return ra.fallen ? a : rb.fallen ? b : null;
    },
    40_000,
  );
  const pace = await Promise.all([a, b].map((p) => p.probe((q) => q.measured())));
  await fallen.shot('2-fallen');
  for (const p of [a, b]) {
    await p.page.keyboard.up('Space');
    await p.page.keyboard.up('w');
  }
  for (const [p, m] of [[a, pace[0]], [b, pace[1]]] as const) {
    said(`${p.name}: ${m.hz.toFixed(1)} ticks/s, waited ${Math.round(m.stalled * 100)}% of frames, largest jump ${m.jump.toFixed(2)} tiles, walked ${m.walked.toFixed(1)} tiles, ${m.shots} shots, ${m.fps.toFixed(0)} fps`);
    check(m.walked > 2, `${p.name} hardly moved`);
    check(m.jump < MOST_JUMP, `${p.name}'s soldier jumped ${m.jump.toFixed(2)} tiles`);
  }
  check(pace[0].shots + pace[1].shots > 0, 'nobody fired');
  said(`${fallen.name} fell (units ${ua} and ${ub})`);
}

const faults: string[] = [];

/** What the 3D view was given so far on this page (a reload starts the count again). */
async function checkFog(p: Player): Promise<void> {
  const f = await p.probe((q) => q.fog());
  said(`${p.name}: ${f.looks} looks at the battlefield, enemies drawn in ${f.seen}, others hidden in ${f.hidden}`);
  check(f.looks > 50 && f.hidden > 0, `${p.name}'s fog check saw nothing to hide`);
  faults.push(...f.leaks.map((l) => `fog on ${p.name}'s page: ${l}`));
}

/** Reload one page in the middle of driving, cut the other's line, and see both play on. */
async function comeBack(a: Player, b: Player): Promise<void> {
  if ((await a.probe((p) => p.riding())) === null) await a.ride();
  await until('the wreck to be left', () => a.probe((p) => !p.isFallen()), 12_000);
  await a.page.keyboard.down('w');
  const unit = await until('the relay to hear the drive', () => a.probe((p) => p.driven()), 5000);
  await checkFog(a);
  await a.page.reload({ waitUntil: 'domcontentloaded' });
  await a.page.keyboard.up('w');
  await a.landed();
  said(`${a.name} is back after a reload at tick ${await a.probe((p) => p.tick())}`);
  for (const p of [a, b]) await until(`unit ${unit} to be nobody's on ${p.name}'s page`, () => p.probe((q) => !q.anyDriven()), 8000).catch(async (e: Error) => {
    throw new Failure(`${e.message}: ${await p.probe((q) => q.drivers())}`);
  });
  const before = await b.probe((p) => p.tick());
  const connections = b.line.connections;
  await b.line.cut(1200);
  await until(`${b.name} to play on after the cut`, async () => b.line.connections > connections && (await b.probe((p) => p.tick())) > before + 40, 15_000);
  said(`${b.name} is back after a cut line`);
  // The unit left behind takes orders again.
  await a.ride();
  const at = await a.probe((p) => p.place());
  await a.page.keyboard.down('w');
  await until('a unit to move again after the reload', () => a.page.evaluate(([x, y]) => window.__probe.away(x, y) > 0.5, at), 6000);
  await a.page.keyboard.up('w');
  await a.shot('3-back');
  await a.page.keyboard.press('Escape');
}

/**
 * One line gets worse for good: the match plans far enough ahead for its round trip and keeps its pace. A slow PING of the
 * page that just came back may have raised the delay already, so what counts is what the line needs, not that it rose.
 */
async function worsen(a: Player, b: Player): Promise<void> {
  const before = await a.probe((p) => p.inputDelay());
  said(`before the line of ${b.name} gets worse, commands take ${before} ticks`);
  b.line.delayMs += WORSE_MS;
  const needed = inputDelayFor([2 * b.line.delayMs]);
  await until(`the match to plan ${needed} ticks ahead instead of ${before}`, async () => (await a.probe((p) => p.inputDelay())) >= needed, 9000);
  await sleep(2500);
  await a.probe((p) => p.measure());
  await sleep(4000);
  const { hz } = await a.probe((p) => p.measured());
  const [da, db] = await Promise.all([a, b].map((p) => p.probe((q) => q.inputDelay())));
  said(`${b.name}'s line got ${WORSE_MS} ms worse: commands take ${da} ticks instead of ${before}, ${hz.toFixed(1)} ticks/s`);
  check(Math.min(da, db) >= needed, `the pages plan ${da} and ${db} ticks ahead where the line needs ${needed}`);
  check(hz > TICK_HZ * LEAST_PACE, `the match runs at ${hz.toFixed(1)} ticks a second after a line got worse`);
  check(Math.abs(da - db) <= 1, `the pages plan ${da} and ${db} ticks ahead`);
}

async function makeAllies(a: Player, b: Player): Promise<{ ally: Player; rival: Player }> {
  const players = (p: Player) => p.page.getByRole('button', { name: /^Players/ });
  const pins = (p: Player) => p.page.getByRole('list', { name: 'Alliance offers' });
  if (await b.probe((p) => p.riding())) await b.page.keyboard.press('Escape');
  // B asks A; A says no.
  await players(b).click();
  await b.page.getByRole('listitem').filter({ hasText: 'Russia' }).getByRole('button', { name: 'Propose alliance' }).click({ timeout: 5000 });
  await b.page.getByRole('button', { name: 'Close players' }).click({ timeout: 2000 });
  await pins(a).getByRole('listitem').filter({ hasText: 'Iran' }).getByRole('button', { name: 'Decline' }).click({ timeout: 8000 });
  await until('the refusal to reach both', async () => (await Promise.all([a, b].map((p) => p.probe((q) => q.cooling('n-iran', 'n-russia'))))).every(Boolean), 5000);
  said("Iran's offer was declined");
  // The AI asks one of them (the weaker); they accept.
  const ally = await until('an offer from the AI', async () => ((await a.probe((p) => p.offered('n-china'))) ? a : (await b.probe((p) => p.offered('n-china'))) ? b : null), 10_000);
  await pins(ally).getByRole('listitem').filter({ hasText: 'China' }).getByRole('button', { name: 'Accept' }).click({ timeout: 8000 });
  const rival = ally === a ? b : a;
  await until('the alliance on both pages', async () => (await Promise.all([a, b].map((p) => p.probe((q) => q.alliances())))).every((g) => g === 1), 6000);
  said(`${ally.name} and the AI are allies`);
  await sleep(800);
  await ally.shot('4-allied');
  return { ally, rival };
}

async function win(ally: Player, rival: Player): Promise<void> {
  await rival.page.getByRole('button', { name: 'Menu', exact: true }).click();
  await rival.page.getByRole('button', { name: 'Leave match' }).click();
  await rival.page.getByRole('alertdialog').getByRole('button', { name: 'Leave match' }).click();
  await until('the victory', () => ally.probe((p) => p.won()), 8000);
  await ally.page.getByRole('heading', { name: /victory/i }).first().waitFor({ timeout: 10_000 });
  await ally.shot('5-victory');
  said(`${ally.name} and the AI won`);
}

/** What a page of 1120 x 700 may keep on the graphics card, in megabytes; a Retina one keeps about 100 more. */
const GRAPHICS_MB = 440;
/** And for the second in which the Earth of the briefing fades over the battle's own. */
const HANDOVER_MB = 560;

async function weigh(p: Player): Promise<void> {
  await until(`the Earth of the briefing to leave ${p.name}'s page`, () => p.page.evaluate<boolean>(`!document.querySelector('[data-earth-fall]')`), 5000);
  const { now, peak, largest } = await p.page.evaluate('({ now: __graphicsMemory.now(), peak: __graphicsMemory.peak(), largest: __graphicsMemory.largest(6) })') as { now: number; peak: number; largest: string[] };
  said(`${p.name} keeps ${now} MB on the graphics card, ${peak} MB at most on the way`);
  if (peak > HANDOVER_MB) faults.push(`${p.name} had ${peak} MB on the graphics card on the way into the battle, more than ${HANDOVER_MB}`);
  if (now > GRAPHICS_MB) faults.push(`${p.name} keeps ${now} MB on the graphics card, more than ${GRAPHICS_MB}: ${largest.join(', ')}`);
}

async function main(): Promise<void> {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const release = await acquireLock('shot', (pids) => console.log(`two browsers are running (pids ${pids.join(', ')}); waiting`));
  await ensureServer();
  const port = await freePort();
  const relay = await startRelay(port);
  let browser: Browser | null = null;
  const all: Player[] = [];
  const guard = setTimeout(() => {
    console.error(`gave up after ${LIMIT_MS / 1000} s`);
    relay.child.kill();
    void Promise.race([browser?.close(), sleep(3000)]).finally(() => process.exit(1));
  }, LIMIT_MS);
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
    const a = await Player.create(browser, 'Russia', port);
    const b = await Player.create(browser, 'Iran', port);
    all.push(a, b);
    await brief(a, b);
    await Promise.all([a.landed(), b.landed()]);
    said(`both landed; commands take ${await a.probe((p) => p.inputDelay())} ticks`);
    for (const p of all) await weigh(p);
    await duel(a, b);
    await comeBack(a, b);
    await worsen(a, b);
    const { ally, rival } = await makeAllies(a, b);
    // The rival's page is about to go.
    for (const p of all) await checkFog(p);
    await win(ally, rival);
  } catch (e) {
    faults.push(e instanceof Failure ? e.message : String(e instanceof Error ? e.stack : e));
    for (const p of all) {
      await p.shot('failed').catch(() => undefined);
      await checkFog(p).catch(() => undefined);
    }
  } finally {
    clearTimeout(guard);
    await browser?.close();
    relay.child.kill();
    await release();
  }
  faults.push(...hashes.faults.slice(0, 5));
  if (hashes.compared < 5) faults.push(`only ${hashes.compared} state hashes could be compared`);
  for (const p of all) {
    faults.push(...p.line.errors.map((e) => `${p.name}: ${e}`), ...p.errors.map((e) => `${p.name}'s page: ${e}`));
    said(`${p.name} sent ${[...p.line.sent].map(([t, n]) => `${n} ${t}`).join(', ')}`);
  }
  said(`${hashes.compared} state hashes compared`);
  if (faults.length) {
    console.error(`FAIL\n${[...new Set(faults)].map((f) => `  ${f}`).join('\n')}`);
    console.error(`relay:\n${relay.log.slice(-8).map((l) => `  ${l}`).join('\n')}`);
  } else console.log(`PASS in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  process.exit(faults.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
