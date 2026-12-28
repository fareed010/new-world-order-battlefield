/**
 * Three whole matches in 3D on three maps, one after another in the same tab, at raised speed.
 *
 *   npm run test:soak              everything (needs Chrome; about a minute a match)
 *     --speed=10                   times real time
 *     --only=deu,irn               some of the maps
 *     --shots=dir                  save pictures along the way
 *     --minutes=20                 of play, after which the enemies of a match that is still going give up
 *
 * An AI commands the player's nation; a scripted driver rides its units with the keyboard, fights, and goes back to
 * the command view, over and over. Each match is started from the skirmish page and left through its results.
 * Who wins and how soon differs from run to run and is not a fault: a long match is called off, and must then end.
 *
 * Fails on: an error on the page, a 3D module switched off, a match that does not end once called off or shows no results, a unit
 * that stands still for a minute on its way, a driven unit that does not answer, frames that get slower from the start
 * of a match to its end, and memory that grows from match to match.
 * Not part of check:all. Takes one of the two browser slots of `npm run shot`.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type CDPSession, type Page } from 'playwright-core';
import { GPU_ARGS, ORIGIN, ensureServer, ignoreHotUpdates, sleep } from './devServer';
import { countGraphicsMemory } from './graphicsMemory';
import { acquireLock } from './processLock';
import { installSoak, type Pace, type Soak } from './soakProbe';

const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const SPEED = Number(flag('speed') ?? 10);
const ONLY = flag('only');
const SHOTS = flag('shots');
const MATCHES = [
  { map: 'deu', country: 'usa', ai: 'russia:easy', partners: '' },
  { map: 'irn', country: 'iran', ai: 'usa:easy,china:easy', partners: '' },
  // Four nations, two against two: alone against three, the AI wins two matches in three and some last over 40 minutes.
  { map: 'rus', country: 'russia', ai: 'usa:easy,united_kingdom:easy', partners: 'china:hard' },
].filter((m) => !ONLY || ONLY.split(',').includes(m.map));
const TICKS_PER_MINUTE = 1200;
const LATEST_TICK = Number(flag('minutes') ?? 20) * TICKS_PER_MINUTE;
/** From giving up to the end: a nation with an MCV left has two minutes. */
const GIVING_UP_TICKS = 4 * TICKS_PER_MINUTE;
/** A slow machine plays fewer ticks a second; a match that stands still ends here. */
const MATCH_LIMIT_MS = 420_000;
/** Seconds on a unit, then over the battlefield. */
const RIDE_S = 9;
const COMMAND_S = 4;
const VIEW = { width: 1280, height: 720 };
/** The menu's scene has at least so many pixels to each of the page's (app/menu/scene/live.ts). */
const LEAST_DENSITY = 1.4;
/** Ten quick seconds for each of three steps, and as long again. */
const WHOLE_PICTURE_MS = 60_000;
/** What may stay behind after a match, back at HQ, in megabytes. */
const HEAP_GROWTH_MB = 15;
const GRAPHICS_GROWTH_MB = 20;
/** Next keeps the last three pages hidden for the back button, a match and its state with each. */
const KEPT_ROUTES = 3;
/** A frame at the end of a match against one at its start, both at real speed. */
const MOST_SLOWER = 1.6;

const faults: string[] = [];
const errors: string[] = [];
const t0 = performance.now();
const said = (text: string) => console.log(`${((performance.now() - t0) / 1000).toFixed(1).padStart(6)} s  ${text}`);

async function until(what: string, get: () => Promise<unknown>, ms: number): Promise<void> {
  for (const end = Date.now() + ms; ; await sleep(80)) {
    if (await get()) return;
    if (Date.now() > end) throw new Error(`waited ${ms / 1000} s for: ${what}`);
  }
}

interface Weight {
  heap: number;
  graphics: number;
  nodes: number;
  listeners: number;
}

class Tab {
  constructor(
    readonly page: Page,
    private readonly cdp: CDPSession,
  ) {}

  soak<T>(run: (s: Soak) => T): Promise<T> {
    return this.page.evaluate(`(${run.toString()})(window.__soak)`) as Promise<T>;
  }

  /**
   * Once the page has loaded what it shows. While frames come slowly the scene behind the menu is drawn at 90, 75 or 60% of its
   * size (game3d/pacing.ts), up to 80 MB less: a reading then says nothing beside one of the whole picture.
   */
  async settled(): Promise<Weight> {
    const whole = Math.round(VIEW.width * LEAST_DENSITY);
    const drawn = () => this.page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('canvas')].filter((c) => c.getClientRects().length).map((c) => c.width)));
    await until(`the scene behind the menu to be drawn ${whole} pixels wide (other programs keep this machine busy)`, async () => (await drawn()) >= whole, WHOLE_PICTURE_MS);
    for (let [was, now] = [-1, 0], i = 0; i < 6 && was !== now; i++) {
      was = now;
      await sleep(2500);
      now = await this.page.evaluate<number>('__graphicsMemory.now()');
    }
    return this.weigh();
  }

  async weigh(): Promise<Weight> {
    await this.cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await this.cdp.send('Runtime.getHeapUsage');
    const { nodes, jsEventListeners } = await this.cdp.send('Memory.getDOMCounters');
    return { heap: Math.round(usedSize / 1e6), graphics: await this.page.evaluate<number>('__graphicsMemory.now()'), nodes, listeners: jsEventListeners };
  }

  async shot(name: string): Promise<void> {
    if (SHOTS) await this.page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  }
}

const weightText = (w: Weight) => `${w.heap} MB heap, ${w.graphics} MB graphics, ${w.nodes} nodes, ${w.listeners} listeners`;
const paceText = (p: Pace) => `${p.middle} ms a frame (95%: ${p.p95}, worst ${p.worst}, ${p.hitches} over 100), drawing ${p.cpuMs} ms, ${p.drawCalls} calls, ${(p.triangles / 1e6).toFixed(2)} M triangles`;

/** Four seconds at real speed over the base: what a player would feel. */
async function realSpeed(tab: Tab): Promise<Pace> {
  await tab.page.evaluate('__soak.speed(1)');
  await sleep(1000);
  await tab.page.evaluate('__soak.restart()');
  await sleep(3000);
  const pace = await tab.soak((s) => s.pace());
  await tab.page.evaluate(`__soak.speed(${SPEED})`);
  return pace;
}

/** What it rode, by type. */
async function drive(tab: Tab, seconds: number): Promise<Set<string>> {
  const ridden = new Set<string>();
  const { keyboard } = tab.page;
  await keyboard.press('v');
  await keyboard.down('w');
  let firing = false;
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(100)) {
    const s = await tab.soak((q) => ({ fire: q.steer(), ...q.state() }));
    if (s.riding) ridden.add(s.riding);
    if (s.finished) break;
    if (s.fire !== firing) {
      await keyboard[s.fire ? 'down' : 'up']('Space');
      await keyboard[s.fire ? 'up' : 'down']('w');
    }
    firing = s.fire;
  }
  if (firing) await keyboard.up('Space');
  await keyboard.up('w');
  return ridden;
}

async function play(tab: Tab, m: (typeof MATCHES)[number]): Promise<void> {
  const { page } = tab;
  const query = new URLSearchParams({ country: m.country, map: m.map, ai: m.ai, ...(m.partners ? { partners: m.partners, mode: 'locked' } : { mode: 'ffa' }) }).toString();
  await page.evaluate(`next.router.push(${JSON.stringify(`/skirmish?${query}`)})`);
  await page.getByRole('button', { name: 'Start battle' }).click({ timeout: 20_000 });
  await until(`the battlefield of ${m.map}`, () => tab.soak((s) => s.landed()), 40_000);
  await page.keyboard.press('Shift');
  const seed = await page.evaluate<number>(`__soak.begin('hard', ${SPEED})`);
  const from = Date.now();
  said(`${m.map}: under way (seed ${seed}); ${weightText(await tab.weigh())}`);

  const early = await realSpeed(tab);
  said(`${m.map}: at the start ${paceText(early)}`);
  let late: Pace | null = null;
  let rides = 0;
  let calledOff = false;
  const ridden = new Set<string>();
  for (let round = 0; ; round++) {
    const types = await drive(tab, RIDE_S);
    if (types.size) rides++;
    for (const t of types) ridden.add(t);
    const s = await tab.soak((q) => q.state());
    if (round === 1 || round === 4) await tab.shot(`${m.map}-ride-${round}`);
    if (s.finished) break;
    if (s.failures.length) throw new Error(`${m.map}: ${s.failures.join('; ')}`);
    if (!calledOff && s.tick >= LATEST_TICK) {
      calledOff = true;
      await tab.soak((q) => q.callOff());
      said(`${m.map}: still going at tick ${s.tick}; the enemies give up`);
    }
    if (s.tick > LATEST_TICK + GIVING_UP_TICKS || Date.now() - from > MATCH_LIMIT_MS) throw new Error(`${m.map}: the match did not end by tick ${s.tick} (${s.units} units, ${s.structures} buildings)`);
    await page.keyboard.press('Escape');
    await until('the command view', () => tab.soak((q) => q.state().riding === null || q.state().finished), 4000);
    await sleep(COMMAND_S * 1000);
    if (round % 2 === 1 && !(await tab.soak((q) => q.state().finished))) {
      late = await realSpeed(tab);
      said(`${m.map}: tick ${s.tick}, ${s.units} units, effort step ${s.step}, ${paceText(late)}`);
      const g = await tab.soak((q) => q.geometry());
      said(`${m.map}: ${weightText(await tab.weigh())}, ${g.geometries} geometries, ${g.textures} textures`);
      if (round === 3) await tab.shot(`${m.map}-command`);
    }
  }
  const end = await tab.soak((q) => ({ ...q.state(), stuck: q.stuck() }));
  said(`${m.map}: over at tick ${end.tick} (${(end.tick / TICKS_PER_MINUTE).toFixed(1)} min of play in ${((Date.now() - from) / 1000).toFixed(0)} s), ${end.won ? 'won' : 'lost'}; ${rides} rides on ${[...ridden].join(', ')}`);
  if (end.stuck.length) faults.push(...end.stuck.slice(0, 6).map((l) => `${m.map} (seed ${seed}): ${l}`), `${m.map}: ${end.stuck.length} stuck in all`);
  if (!rides) faults.push(`${m.map}: the driver never rode a unit`);
  if (late && late.middle > Math.max(18, early.middle * MOST_SLOWER)) faults.push(`${m.map}: a frame takes ${late.middle} ms late in the match, ${early.middle} ms at its start`);

  const leave = page.getByRole('button', { name: 'Main menu' }).first();
  await leave.waitFor({ timeout: 15_000 });
  await sleep(600);
  await tab.shot(`${m.map}-results`);
  // The match ended under the player's hands: the key for the next ride still comes, and must not take the mouse.
  await page.keyboard.press('v');
  await sleep(300);
  await leave.click({ timeout: 8000 }).catch(async () => {
    const over = await leave.evaluate((b) => {
      const r = b.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return `${document.querySelectorAll('[role=dialog]').length} dialogs, "${top?.textContent?.slice(0, 80)}" (${top?.className}) at it, the mouse is ${document.pointerLockElement ? 'locked' : 'free'}`;
    });
    throw new Error(`${m.map}: Main menu cannot be clicked: ${over}`);
  });
  await page.waitForURL((u) => !u.pathname.startsWith('/play/'), { timeout: 15_000 });
}

async function main(): Promise<void> {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const release = await acquireLock('shot', (pids) => console.log(`two browsers are running (pids ${pids.join(', ')}); waiting`));
  await ensureServer();
  let browser: Browser | null = null;
  let tab: Tab | null = null;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
    const page = await browser.newPage({ viewport: VIEW });
    page.on('pageerror', (e) => errors.push(`uncaught: ${e.message}`));
    page.on('console', (c) => (c.type() === 'error' || c.text().includes('GL_INVALID')) && errors.push(c.text().slice(0, 400)));
    await ignoreHotUpdates(page);
    // Functions passed to the page carry esbuild's name helper.
    await page.addInitScript('globalThis.__name = (f) => f');
    await page.addInitScript(countGraphicsMemory);
    await page.addInitScript(installSoak);
    tab = new Tab(page, await page.context().newCDPSession(page));
    // No relay: these matches need none, and a refused connection is not a fault of the page.
    await page.routeWebSocket(/^ws:\/\/localhost:8080/, () => undefined);
    await page.goto(ORIGIN, { waitUntil: 'load' });
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
    await sleep(1000);
    const between: Weight[] = [];
    for (const m of MATCHES) {
      await play(tab, m);
      between.push(await tab.settled());
      const kept = await tab.soak((s) => s.kept());
      said(`back at HQ: ${weightText(between[between.length - 1])}, ${kept} of ${between.length} matches still in memory`);
      if (kept > KEPT_ROUTES) faults.push(`${kept} matches are still in memory after ${m.map}`);
    }
    // The first match loads what every later one shares.
    const [first, last] = [between[0], between[between.length - 1]];
    if (last.heap - first.heap > HEAP_GROWTH_MB * (between.length - 1)) faults.push(`the page keeps ${last.heap - first.heap} MB more after ${between.length} matches than after one`);
    if (last.graphics - first.graphics > GRAPHICS_GROWTH_MB) faults.push(`the graphics card keeps ${last.graphics - first.graphics} MB more after ${between.length} matches than after one`);
  } catch (e) {
    faults.push(e instanceof Error ? e.message : String(e));
    await tab?.shot('failed').catch(() => undefined);
  } finally {
    await browser?.close();
    await release();
  }
  faults.push(...errors.map((e) => `on the page: ${e}`));
  if (faults.length) console.error(`FAIL\n${[...new Set(faults)].map((f) => `  ${f}`).join('\n')}`);
  else console.log(`PASS in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
  process.exit(faults.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
