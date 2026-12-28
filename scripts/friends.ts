/**
 * Friends play together: two real pages in one room, through the real relay.
 *
 *   npm run test:friends                    everything (needs Chrome)
 *     --only=names                          some of the parts
 *     --relay=8132                          the relay's port instead of a free one
 *     --shots=dir                           save a picture of every step
 *
 * names  every call sign can be read, with two, three and four commanders in one nation, on a phone and on a desktop
 *
 * Not part of check:all. Takes one of the two browser slots of `npm run shot`.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import WebSocket from 'ws';
import { SIM_CONTENT_HASH } from '../src/shared/contentHash';
import { PROTOCOL_VERSION, type ClientMessage, type CountryId } from '../src/shared/types';
import { GPU_ARGS, ORIGIN, ensureServer, ignoreHotUpdates } from './devServer';
import { Failure, Line, check, freePort, startRelay, until } from './onlineLine';
import { acquireLock } from './processLock';

const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const ONLY = flag('only')?.split(',');
const SHOTS = flag('shots');

const PHONE = { width: 390, height: 844 };
const DESK = { width: 1280, height: 720 };
type Size = typeof PHONE;
const said = (text: string) => console.log(`  ${text}`);

class Person {
  readonly errors: string[] = [];
  private constructor(
    readonly name: string,
    readonly page: Page,
    readonly line: Line,
  ) {}

  /** `name`: the call sign of somebody who has played before; without one he comes for the first time. */
  static async create(browser: Browser, port: number, size: Size, name?: string): Promise<Person> {
    const phone = size.width < 640;
    const context = await browser.newContext({ viewport: size, hasTouch: phone, isMobile: phone });
    const page = await context.newPage();
    const p = new Person(name ?? 'newcomer', page, new Line(name ?? 'newcomer', port, 0, 0));
    page.on('pageerror', (e) => p.errors.push(`uncaught: ${e.message}`));
    await ignoreHotUpdates(page);
    await p.line.attach(page);
    await page.addInitScript('globalThis.__name = (f) => f');
    if (name) await page.addInitScript(`localStorage['rts.profile.v1'] ??= JSON.stringify({ v: 1, callSign: ${JSON.stringify(name)}, createdAt: 1 })`);
    return p;
  }

  async shot(what: string): Promise<void> {
    if (SHOTS) await this.page.screenshot({ path: path.join(SHOTS, `${what}.png`) });
  }

  /** A private room of his own. */
  async makeRoom(): Promise<string> {
    await this.page.goto(`${ORIGIN}/play`, { waitUntil: 'domcontentloaded' });
    const create = this.page.locator('#entry-create');
    await create.waitFor({ timeout: 60_000 });
    // A click before the page has woken up does nothing.
    await until('the lobby', async () => this.page.url().includes('/lobby') || void (await create.click({ timeout: 1000 }).catch(() => undefined)), 60_000);
    const code = await until('a room code', () => this.line.room);
    await this.page.locator('#ready').waitFor({ timeout: 60_000 });
    return code;
  }

  async follow(code: string, team?: CountryId): Promise<void> {
    await this.page.goto(`${ORIGIN}/join/${code}${team ? `?team=${team}` : ''}`, { waitUntil: 'domcontentloaded' });
    await this.page.waitForURL('**/lobby**', { timeout: 60_000 });
    await this.page.locator('#ready').waitFor({ timeout: 30_000 });
  }

  close = () => this.page.context().close();
}

/** Somebody in the room without a page: only his seat matters. */
async function extra(port: number, code: string, name: string, countryId: CountryId): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: ORIGIN });
  const say = (m: ClientMessage) => ws.send(JSON.stringify(m));
  await new Promise<void>((done, fail) => ws.once('open', done).once('error', fail));
  say({ type: 'JOIN_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, matchId: code, name });
  say({ type: 'SELECT_COUNTRY', countryId });
  return ws;
}

// ---------------------------------------------------------------------------
// Every name can be read
// ---------------------------------------------------------------------------

/** The names of my nation's commanders that are cut off, with the pixels shown and needed. */
async function cutNames(p: Person, names: readonly string[]): Promise<string[]> {
  const list = p.page.getByRole('list', { name: 'Commanders of your nation' });
  await until(`${names.length} commanders on ${p.name}'s page`, async () => (await list.getByRole('listitem').count()) === names.length);
  return list.evaluate((ul, wanted) => {
    const all = [...ul.querySelectorAll<HTMLElement>('*')];
    return wanted.flatMap((name) => {
      const el = all.find((e) => e.childElementCount === 0 && e.textContent === name);
      if (!el) return [`${name} is missing`];
      const [box, row] = [el.getBoundingClientRect(), ul.getBoundingClientRect()];
      const whole = el.scrollWidth <= el.clientWidth && el.clientWidth > 0 && box.right <= row.right + 1;
      return whole ? [] : [`${name} shows ${el.clientWidth} of ${el.scrollWidth} px`];
    });
  }, names);
}

async function names(browser: Browser, port: number): Promise<void> {
  const host = await Person.create(browser, port, DESK, 'VECTOR-02');
  const code = await host.makeRoom();

  // A first visitor reads his own call sign on the invitation: this is the longest the game makes up.
  const guest = await Person.create(browser, port, PHONE);
  await guest.page.goto(`${ORIGIN}/join/${code}?team=usa`, { waitUntil: 'domcontentloaded' });
  const field = guest.page.getByLabel('Call sign');
  await field.waitFor({ timeout: 60_000 });
  const own = 'MAVERICK-88';
  await until('the field to take a name', async () => {
    await field.fill(own);
    await field.press('Enter');
    return guest.page.evaluate((n) => (localStorage['rts.profile.v1'] as string | undefined)?.includes(n) ?? false, own);
  });
  const cut: string[] = [];
  const fieldFits = async (p: Person, where: string) => {
    for (const width of [360, 390, 412]) {
      await p.page.setViewportSize({ width, height: 844 });
      const [shown, needed] = await p.page.getByLabel('Call sign').evaluate((e) => [e.clientWidth, e.scrollWidth]);
      if (needed > shown) cut.push(`${where}, ${width} px wide: the call sign shows ${shown} of ${needed} px`);
      await p.shot(`names-${where}-${width}`);
    }
  };
  await fieldFits(guest, 'invitation');
  await guest.page.setViewportSize(PHONE);
  await guest.page.getByRole('button', { name: 'Join room' }).click();
  await guest.page.waitForURL('**/lobby**', { timeout: 60_000 });

  const there = ['VECTOR-02', own];
  const others: WebSocket[] = [];
  for (const next of [null, 'PALADIN-47', 'ABCDEFGHIJKLMNOPQRSTUVWX']) {
    if (next) {
      others.push(await extra(port, code, next, 'usa'));
      there.push(next);
    }
    for (const p of [host, guest])
      for (const size of [PHONE, DESK, { width: 1600, height: 900 }]) {
        await p.page.setViewportSize(size);
        for (const c of await cutNames(p, there)) cut.push(`${there.length} commanders, ${p.name}'s page at ${size.width}x${size.height}: ${c}`);
        await p.shot(`names-room-${there.length}-${p === host ? 'host' : 'guest'}-${size.width}`);
      }
  }
  for (const ws of others) ws.close();

  await guest.page.goto(`${ORIGIN}/profile#insignia`, { waitUntil: 'domcontentloaded' });
  await guest.page.getByLabel('Call sign').waitFor({ timeout: 60_000 });
  await fieldFits(guest, 'profile');
  check(cut.length === 0, `names are cut off:\n    ${cut.join('\n    ')}`);
  said('every name can be read, with two, three and four commanders');
  await finish(host, guest);
}

async function finish(...people: Person[]): Promise<void> {
  const wrong = people.flatMap((p) => [...p.errors, ...p.line.errors].map((e) => `${p.name}: ${e}`));
  for (const p of people) await p.close();
  check(wrong.length === 0, wrong.join('\n    '));
}

const PARTS: Record<string, (browser: Browser, port: number) => Promise<void>> = { names };

async function main(): Promise<void> {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  for (const o of ONLY ?? []) if (!PARTS[o]) throw new Error(`there is no part "${o}": ${Object.keys(PARTS).join(', ')}`);
  const release = await acquireLock('shot', (pids) => console.log(`two browsers are running (pids ${pids.join(', ')}); waiting`));
  await ensureServer();
  const port = Number(flag('relay')) || (await freePort());
  const relay = await startRelay(port);
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
  let failed = 0;
  for (const [name, run] of Object.entries(PARTS)) {
    if (ONLY && !ONLY.includes(name)) continue;
    const t0 = performance.now();
    try {
      await run(browser, port);
      console.log(`PASS ${name} (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
    } catch (e) {
      failed++;
      console.error(`FAIL ${name}: ${e instanceof Failure ? e.message : String(e instanceof Error ? e.stack : e)}`);
      if (SHOTS) for (const [i, page] of browser.contexts().flatMap((c) => c.pages()).entries()) await page.screenshot({ path: path.join(SHOTS, `${name}-failed-${i}.png`) }).catch(() => undefined);
    }
    for (const c of browser.contexts()) await c.close();
  }
  await browser.close();
  relay.child.kill();
  await release();
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
