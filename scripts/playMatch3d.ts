/**
 * Whole matches in the browser as a player has them: from the command view, going to every large fight with Space, or from
 * the seat of a tank, driven with the keys. Prints how large the fights get, how long the driver lasts, and how it ends.
 *
 *   npm run test:play                                  Recruit, Regular and Seasoned, from above and from a seat (needs Chrome; about 25 minutes)
 *     --levels=easy,medium,normal --views=command,careful,careless
 *     --speed=4                                        times real time
 *     --map=deu --country=usa --enemy=russia --seed=1 --helper=medium
 *     --minutes=25                                     of play, after which a match is left
 *     --before                                         by the rules before bigger fights (MatchConfig.bigFights off)
 *     --size=1440x810                                  of the window
 *     --shots=dir                                      JPEG pictures of the largest fights and of the seat
 *
 * An AI of --helper builds and commands for the player; the driver (playMatch3dProbe.ts) keeps with the army, holds his
 * range, breaks off at a third of his hull and comes back mended, or, careless, drives straight at the enemy.
 * Fails only on an error on the page or a part of the picture switched off: the rest is a report.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { GPU_ARGS, ORIGIN, ensureServer, ignoreHotUpdates, sleep } from './devServer';
import { installPlay, type Framed, type Hands, type Report } from './playMatch3dProbe';
import { acquireLock } from './processLock';

const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const LEVELS = (flag('levels') ?? 'easy,medium,normal').split(',');
const VIEWS = (flag('views') ?? 'command,careful').split(',');
const SPEED = Number(flag('speed') ?? 4);
const MAP = flag('map') ?? 'deu';
const COUNTRY = flag('country') ?? 'usa';
const ENEMY = flag('enemy') ?? 'russia';
const SEED = Number(flag('seed') ?? 1);
const HELPER = flag('helper') ?? 'medium';
const MINUTES = Number(flag('minutes') ?? 25);
const OLD = process.argv.includes('--before');
const SHOTS = flag('shots');
const SIZE = (flag('size') ?? '1440x810').split('x').map(Number);
const DECIDE_MS = 100;
/** A fight this large is gone to, and again once it has grown by a quarter. */
const WORTH_SEEING = 8;

const ask = <T>(page: Page, run: string) => page.evaluate(`window.__play.${run}`) as Promise<T>;
const mean = (a: readonly number[]) => (a.length ? a.reduce((x, y) => x + y) / a.length : 0);

async function playOne(browser: Browser, level: string, view: string, faults: string[]): Promise<void> {
  const name = `${level}-${view}`;
  const page = await browser.newPage({ viewport: { width: SIZE[0], height: SIZE[1] } });
  page.on('pageerror', (e) => faults.push(`${name}: ${e.message}`));
  await ignoreHotUpdates(page);
  await page.addInitScript('globalThis.__name = (f) => f');
  await page.addInitScript(installPlay, { seed: SEED, old: OLD });
  await page.routeWebSocket(/^ws:\/\/localhost:8080/, () => undefined);
  const query = new URLSearchParams({ country: COUNTRY, map: MAP, ai: `${ENEMY}:${level}`, mode: 'ffa' });
  await page.goto(`${ORIGIN}/skirmish?${query}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Start battle' }).click({ timeout: 60_000 });
  await page.waitForFunction('window.__play.landed()', undefined, { timeout: 90_000 });
  await sleep(3000);
  await page.keyboard.press('Shift');
  await ask(page, `begin(${JSON.stringify(HELPER)}, ${SPEED})`);

  const taken = new Map<string, number>();
  const shot = async (what: string, most: number) => {
    const n = taken.get(what) ?? 0;
    if (!SHOTS || n >= most) return;
    taken.set(what, n + 1);
    await page.screenshot({ path: path.join(SHOTS, `${name}-${what}-${n + 1}.jpg`), type: 'jpeg', quality: 78 });
  };
  const looks: Framed[] = [];
  const held = new Set<string>();
  const hold = async (keys: readonly string[]) => {
    for (const k of [...held].filter((k) => !keys.includes(k))) await page.keyboard.up(k);
    for (const k of keys.filter((k) => !held.has(k))) await page.keyboard.down(k);
    held.clear();
    for (const k of keys) held.add(k);
  };
  let seen = 0;
  let r: Report;
  for (;;) {
    r = await ask<Report>(page, 'report()');
    if (r.finished || r.minute >= MINUTES) break;
    if (view === 'command') {
      if (r.fight < WORTH_SEEING) seen = 0;
      if (r.fight >= Math.max(WORTH_SEEING, seen * 1.25)) {
        seen = r.fight;
        await ask(page, 'look()');
        await page.keyboard.press('Space');
        await sleep(1300);
        const look = await ask<Framed>(page, 'framed()');
        if (look.units) looks.push(look);
        if (look.units >= 14) await shot('fight', 6);
      }
      await sleep(400);
      continue;
    }
    if (r.fallen) {
      await hold([]);
      await shot('fallen', 2);
      await page.keyboard.press('Escape');
      await sleep(700);
    } else if (!r.riding) {
      await hold([]);
      if (r.tank) {
        await ask(page, 'pick()');
        await page.keyboard.press('v');
      }
      await sleep(500);
    } else {
      const h = await ask<Hands>(page, `drive(${JSON.stringify(view)})`);
      await hold([...h.keys, ...(h.fire ? ['Space'] : [])]);
      if (h.smoke) await page.keyboard.press('q');
      if (r.shells) await shot('shell', 2);
      else if (r.cover) await shot('cover', 3);
      else if (r.contact && r.fight >= 14) await shot('seat', 4);
      await sleep(DECIDE_MS);
    }
  }
  await hold([]);
  if (r.finished) {
    await sleep(4000);
    await shot('end', 1);
  }
  const failures = await page.evaluate<string[]>('[...(window.__game?.views.battle?.world.failures.keys() ?? [])]');
  faults.push(...failures.map((f) => `${name}: ${f} switched off`));
  const list = (a: readonly number[]) => a.map((n) => n ?? 0).join(' ');
  console.log(`${name}: ${r.finished ? (r.won ? 'won' : 'lost') : 'still going'} at ${r.minute.toFixed(1)} min; largest fight per two minutes ${list(r.largest)}; armies ${list(r.own)} v ${list(r.enemy)}; lost ${r.lost}, destroyed ${r.destroyed}; bank ${r.bank}`);
  const others = looks.filter((l) => l.same < 0.5);
  if (looks.length) console.log(`  ${looks.length} fights gone to${others.length ? ` (to another than the largest: ${others.map((l) => `${l.chosen} units, not ${l.units}`).join(', ')})` : ', each the largest'}: ${Math.round(100 * mean(looks.map((l) => l.inView)))}% of their units clear of the panels, soldiers ${mean(looks.map((l) => l.footPx)).toFixed(0)} px, vehicles ${mean(looks.map((l) => l.machinePx)).toFixed(0)} px, at worst ${Math.round(100 * Math.min(...looks.map((l) => l.inView)))}% and ${Math.min(...looks.map((l) => l.footPx || 99))} px; slow frames ${Math.round(100 * mean(looks.map((l) => l.slow)))}%`);
  for (const d of r.rides) console.log(`  ${d.typeId}: ${d.life.toFixed(0)} s from the first shot (${d.contact.toFixed(0)} in contact), ${d.kills} kills, ${d.fell ? 'fell' : 'alive'}, lowest ${d.lowest}%, won back ${d.regained.toFixed(0)}% (${d.mended} times from under a half), ${d.shells} shells announced, cover shown ${d.cover.toFixed(0)} s`);
  await page.close();
}

async function main(): Promise<void> {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const release = await acquireLock('shot', (pids) => console.log(`two browsers are running (pids ${pids.join(', ')}); waiting`));
  const faults: string[] = [];
  try {
    await ensureServer();
    const browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
    try {
      for (const level of LEVELS) for (const view of VIEWS) await playOne(browser, level, view, faults);
    } finally {
      await browser.close();
    }
  } catch (e) {
    faults.push(e instanceof Error ? e.message : String(e));
  } finally {
    await release();
  }
  if (faults.length) console.error(`FAIL\n${[...new Set(faults)].map((f) => `  ${f}`).join('\n')}`);
  process.exit(faults.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
