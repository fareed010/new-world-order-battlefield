/**
 * The site and the relay as the public has them: two browsers meet on the live site and play an online match for half a minute.
 *
 *   npm run test:live                         https://newworldorderbattlefield.com (needs Chrome; about a minute)
 *     --site=https://...  --shots=dir         another deployment; save pictures
 *
 * Run it after every deploy. Fails on: a page that does not answer, a sound that is missing, a relay that refuses the site, state
 * hashes that differ, a tick rate well below real time, or an error on a page. It opens one room and leaves it.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import type { ClientMessage, ServerMessage } from '../src/shared/types';
import { PREVIEW } from '../src/lib/preview';
import { GPU_ARGS, sleep } from './devServer';
import { Hashes, check, until } from './onlineLine';
import { acquireLock } from './processLock';
import { SAFE_HEADERS } from './siteHeaders';

const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const SITE = (flag('site') ?? 'https://newworldorderbattlefield.com').replace(/\/$/, '');
const SHOTS = flag('shots');
const PLAY_MS = 30_000;
const TICK_HZ = 20;
const LEAST_PACE = 0.9;

const hashes = new Hashes();

class Visitor {
  readonly errors: string[] = [];
  room: string | null = null;
  seats = 0;
  tick = 0;
  relay = '';
  constructor(readonly name: string, readonly page: Page) {
    page.on('pageerror', (e) => this.errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && this.errors.push(m.text().slice(0, 300)));
    page.on('response', (r) => r.status() >= 400 && this.errors.push(`${r.status()} ${r.url()}`));
    page.on('websocket', (ws) => {
      this.relay = ws.url();
      ws.on('framesent', ({ payload }) => {
        const m = JSON.parse(String(payload)) as ClientMessage;
        if (m.type === 'TICK_ACK') hashes.note(name, m.tick, m.checksum);
      });
      ws.on('framereceived', ({ payload }) => {
        const m = JSON.parse(String(payload)) as ServerMessage;
        if (m.type === 'LOBBY_STATE') [this.room, this.seats] = [m.lobby.matchId, m.lobby.players.length];
        if (m.type === 'TICK') this.tick = m.tick;
        if (m.type === 'DESYNC') this.errors.push(`DESYNC at tick ${m.tick}`);
        if (m.type === 'ERROR') this.errors.push(`the relay refused: ${m.code} ${m.message}`);
      });
    });
  }
  static async create(browser: Browser, name: string): Promise<Visitor> {
    const context = await browser.newContext({ viewport: { width: 1120, height: 700 } });
    // A robot is not a visitor: nothing for Google Analytics.
    await context.addInitScript(`localStorage.setItem('rts.usageStats', 'false')`);
    return new Visitor(name, await context.newPage());
  }
  async shot(what: string): Promise<void> {
    if (SHOTS) await this.page.screenshot({ path: path.join(SHOTS, `${what}-${this.name}.png`) });
  }
}

async function main(): Promise<void> {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const release = await acquireLock('shot', (pids) => console.log(`two browsers are running (pids ${pids.join(', ')}); waiting`));
  // This machine may still remember that a new domain did not exist.
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: [...GPU_ARGS, ...(flag('ip') ? [`--host-resolver-rules=MAP ${new URL(SITE).host} ${flag('ip')}`] : [])] });
  const all: Visitor[] = [];
  try {
    const [a, b] = [await Visitor.create(browser, 'host'), await Visitor.create(browser, 'guest')];
    all.push(a, b);
    const front = await a.page.goto(SITE, { waitUntil: 'domcontentloaded' });
    check(front?.status() === 200, `${SITE} answers ${front?.status()}`);
    const answered = front?.headers() ?? {};
    for (const [key, part] of SAFE_HEADERS) check(answered[key]?.includes(part) ?? false, `the site answers without ${key}: ${part}`);
    for (const file of ['/audio/music/menu_lobby_loop.mp3', '/robots.txt', PREVIEW.url]) check(await a.page.evaluate(async (f) => (await fetch(f)).ok, file), `${file} is missing`);
    await a.shot('front');

    await a.page.goto(`${SITE}/play`, { waitUntil: 'domcontentloaded' });
    const create = a.page.locator('#entry-create');
    await until('the lobby', async () => a.page.url().includes('/lobby') || void (await create.click({ timeout: 1000 }).catch(() => undefined)), 25_000);
    const code = await until('a room code from the relay', () => a.room);
    await b.page.goto(`${SITE}/join/${code}`, { waitUntil: 'domcontentloaded' });
    await b.page.getByRole('button', { name: 'Join room' }).click({ timeout: 25_000 });
    await until('both in one room', () => b.room === code && a.seats === 2);
    await a.shot('lobby');
    for (const p of [a, b]) await p.page.locator('#ready').click({ timeout: 15_000 });
    for (const p of [a, b]) await p.page.waitForURL('**/play/**', { timeout: 60_000 });
    await until('the match to run for both', () => a.tick > 0 && b.tick > 0, 60_000);
    await until('both to report their state', () => hashes.compared > 0, 90_000);
    const [from, at] = [a.tick, performance.now()];
    await sleep(PLAY_MS);
    const pace = (a.tick - from) / ((performance.now() - at) / 1000) / TICK_HZ;
    for (const p of all) await p.shot('battle');
    check(hashes.faults.length === 0, `the two pages simulate different matches: ${hashes.faults[0]}`);
    check(pace >= LEAST_PACE, `the match runs at ${Math.round(pace * 100)}% of real time`);
    for (const p of all) check(p.errors.length === 0, `${p.name}: ${p.errors.slice(0, 5).join(' | ')}`);
    console.log(`live: ok. ${SITE} through ${a.relay}: ${hashes.compared} states compared, ${Math.round(pace * 100)}% of real time, no errors`);
  } catch (e) {
    for (const p of all) {
      await p.shot('failed').catch(() => undefined);
      console.log(`${p.name}: ${p.page.url()} room ${p.room}, ${p.seats} seats, tick ${p.tick}, relay ${p.relay || 'never asked'}; ${p.errors.slice(0, 5).join(' | ') || 'no errors'}`);
    }
    throw e;
  } finally {
    await browser.close();
    await release();
  }
}

main().catch((e: Error) => {
  console.error(`FAIL live: ${e.message}`);
  process.exit(1);
});
