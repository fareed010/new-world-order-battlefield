/**
 * World Crisis with several people: three real browsers through the menu and the real relay (docs/theatre-design.md, section 20).
 *
 *   npm run test:crisis                  a minute or two; needs Chrome
 *     --shots=dir                        save pictures (JPEG)
 *     --seconds=40                       how long the three play together
 *
 * Two people take chairs on opposite sides, or bots do; a third joins the war while it runs. Each acts in the chair, one speaks to
 * the side, one reloads the page, one leaves and a bot takes over. Fails on state hashes that differ, a chair that does not take
 * an order, words that do not arrive or reach the enemy, a slow match, or an error on any page.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { CHAIR_AIR, CHAIR_FINANCE, CHAIR_NAVY } from '../src/config/theatre/chairs';
import { GPU_ARGS, ORIGIN, ensureServer, ignoreHotUpdates, sleep } from './devServer';
import { Failure, Line, check, freePort, hashes, startRelay, until } from './onlineLine';
import { acquireLock } from './processLock';

const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const SHOTS = flag('shots');
const TOGETHER_S = Number(flag('seconds') ?? 40);
const LIMIT_MS = 280_000;
const TICK_HZ = 20;
const LEAST_PACE = 0.9;
/** Of the relay's line: a player half a continent away. */
const DELAY_MS = 60;
const JITTER_MS = 20;

const t0 = performance.now();
let lastSaid = 'the start';
const said = (text: string) => {
  lastSaid = text;
  console.log(`${((performance.now() - t0) / 1000).toFixed(1).padStart(5)} s  ${text}`);
};

class Person {
  readonly errors: string[] = [];
  private constructor(
    readonly name: string,
    readonly page: Page,
    readonly line: Line,
    readonly side: 0 | 1,
    readonly chair: number,
  ) {}

  static async create(browser: Browser, name: string, side: 0 | 1, chair: number, port: number): Promise<Person> {
    const context = await browser.newContext({ viewport: { width: 1120, height: 700 } });
    const page = await context.newPage();
    const p = new Person(name, page, new Line(name, port, DELAY_MS, JITTER_MS), side, chair);
    page.on('pageerror', (e) => p.errors.push(`uncaught: ${e.message}`));
    page.on('console', (m) => (m.type() === 'error' || m.text().includes('GL_INVALID')) && p.errors.push(m.text().slice(0, 300)));
    await ignoreHotUpdates(page);
    await p.line.attach(page);
    await page.addInitScript(`localStorage.setItem('rts.crisis', JSON.stringify({ theatre: 'gulf', side: ${side}, chair: ${chair} }))`);
    return p;
  }

  get<T>(js: string): Promise<T> {
    return this.page.evaluate<T>(`(() => { const g = window.__game; return ${js}; })()`);
  }
  tick = () => this.get<number>('g ? g.sim.state.tick : -1').catch(() => -1);
  hud = <T>(path: string) => this.get<T>(`g?.crisis?.hud()?.${path} ?? null`);

  /** Through the menu, as a person goes. */
  async enter(): Promise<void> {
    await this.page.goto(`${ORIGIN}/#crisis`, { waitUntil: 'domcontentloaded' });
    const people = this.page.getByRole('button', { name: 'Play with people' });
    await people.waitFor({ timeout: 40_000 });
    // A click before the page has woken up does nothing.
    await until(`${this.name} to ask for a room`, async () => {
      if (this.line.room || !(await people.isVisible().catch(() => false))) return true;
      await people.click({ timeout: 1000 }).catch(() => undefined);
      await sleep(400);
      return false;
    }, 30_000);
  }
  async inMatch(): Promise<void> {
    const ready = this.page.getByRole('button', { name: 'Ready', exact: true });
    let pressed = false;
    await until(`${this.name}'s war`, async () => {
      if (!pressed && this.page.url().includes('/lobby') && (await ready.isVisible().catch(() => false))) pressed = await ready.click({ timeout: 1000 }).then(() => true, () => false);
      return this.get<boolean>('!!g?.crisis?.hud() && g.sim.state.tick > 20').catch(() => false);
    }, 90_000);
  }
  async shot(name: string): Promise<void> {
    if (SHOTS) await this.page.screenshot({ path: path.join(SHOTS, `${name}-${this.name}.jpg`), type: 'jpeg', quality: 82 });
  }
}

/** Presses the lit step until the match has taken an order of this chair. */
async function act(p: Person): Promise<void> {
  await p.page.locator('canvas[aria-label="Battlefield"]').focus();
  const before = [...p.line.sent.values()].reduce((a, b) => a + b, 0);
  await until(`${p.name} to give an order`, async () => {
    await p.page.keyboard.press('z');
    await sleep(700);
    return [...p.line.sent.entries()].filter(([t]) => t !== 'PRESENT').reduce((a, [, n]) => a + n, 0) > before;
  }, 30_000);
}

async function play(browser: Browser, port: number, all: Person[]): Promise<void> {
  const ana = await Person.create(browser, 'Ana', 0, CHAIR_AIR, port);
  const ben = await Person.create(browser, 'Ben', 1, CHAIR_NAVY, port);
  all.push(ana, ben);
  await ana.enter();
  await until('Ana in a room', () => ana.line.room, 20_000);
  await ben.enter();
  await Promise.all([ana.inMatch(), ben.inMatch()]);
  said(`Ana and Ben are in the war (room ${ana.line.room}), tick ${await ana.tick()}`);
  check(ana.line.room === ben.line.room, `two rooms: ${ana.line.room} and ${ben.line.room}`);
  for (const p of all) check((await p.hud<number>('chair')) === p.chair, `${p.name} did not get the chair asked for but ${await p.hud<number>('chair')}`);
  await Promise.all([act(ana), act(ben)]);
  said('both gave their first order');

  const cho = await Person.create(browser, 'Cho', 0, CHAIR_FINANCE, port);
  all.push(cho);
  const joined = performance.now();
  await cho.enter();
  await cho.inMatch();
  await until('Cho to catch up', async () => Math.abs((await cho.tick()) - (await ana.tick())) < 40, 60_000);
  said(`Cho joined the running war after ${((performance.now() - joined) / 1000).toFixed(1)} s, at tick ${await cho.tick()}`);
  await until('a chair for Cho', async () => ((await cho.hud<number>('chair')) ?? 0) !== 0, 6000);
  await until('Ana to see that a person sits beside her', async () => ((await ana.hud<{ bot: boolean }[]>('seals')) ?? []).filter((s) => !s.bot).length >= 2, 5000);
  await act(cho);

  // The side hears it, the enemy does not.
  const word = 'Strike when the drones arrive';
  await ana.page.keyboard.press('Enter');
  await ana.page.keyboard.type(word);
  await ana.page.keyboard.press('Enter');
  await cho.page.getByText(word).first().waitFor({ timeout: 8000 }).catch(() => {
    throw new Failure('Ana wrote to her side and Cho never saw it');
  });
  check(!(await ben.page.getByText(word).first().isVisible()), 'the enemy reads the talk of the side');
  said('the side talks, the enemy does not hear it');

  const from = [await ana.tick(), performance.now()] as const;
  for (const end = performance.now() + TOGETHER_S * 1000; performance.now() < end; await sleep(1500)) for (const p of all) await p.page.keyboard.press('z');
  const hz = ((await ana.tick()) - from[0]) / ((performance.now() - from[1]) / 1000);
  said(`three pages on one machine: ${hz.toFixed(1)} ticks a second`);
  check(hz > TICK_HZ * LEAST_PACE, `the war runs at ${hz.toFixed(1)} ticks a second instead of ${TICK_HZ}`);
  for (const p of all) await p.shot('together');

  await cho.page.reload({ waitUntil: 'domcontentloaded' });
  await cho.inMatch();
  await until('Cho to catch up after the reload', async () => Math.abs((await cho.tick()) - (await ana.tick())) < 40, 60_000);
  await until('the chair of Cho after the reload', async () => ((await cho.hud<number>('chair')) ?? 0) !== 0, 6000);
  said(`Cho is back after a reload at tick ${await cho.tick()}`);

  // The lit step may have put him into a unit: Esc leads back to the command view.
  const menu = ben.page.getByRole('button', { name: 'Menu', exact: true });
  if (!(await menu.isVisible())) await ben.page.keyboard.press('Escape');
  await menu.click();
  await ben.page.getByRole('button', { name: 'Leave the war' }).click();
  await ben.page.getByRole('alertdialog').getByRole('button', { name: 'Leave the war' }).click();
  await until('a bot in the chair Ben left', () => ana.get<boolean>(`g.sim.theatreView(g.sim.state.players[1].id).chairs.find((c) => c.chair === ${CHAIR_NAVY}).bot`), 10_000);
  const at = await ana.tick();
  await until('the war to go on', async () => (await ana.tick()) > at + 100, 12_000);
  said('Ben left, a bot has his chair, and the war goes on');
}

async function main(): Promise<void> {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const release = await acquireLock('shot', (pids) => console.log(`two browsers are running (pids ${pids.join(', ')}); waiting`));
  await ensureServer();
  const port = await freePort();
  const relay = await startRelay(port);
  const faults: string[] = [];
  const all: Person[] = [];
  let browser: Browser | null = null;
  const guard = setTimeout(() => {
    console.error(`FAIL\n  it took more than ${LIMIT_MS / 1000} s; the last step that went well: ${lastSaid}`);
    relay.child.kill();
    void browser?.close();
    setTimeout(() => process.exit(1), 5000).unref();
  }, LIMIT_MS);
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
    await play(browser, port, all);
  } catch (e) {
    faults.push(e instanceof Failure ? e.message : String(e instanceof Error ? e.stack : e));
    for (const p of all) await p.shot('failed').catch(() => undefined);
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
  if (faults.length) console.error(`FAIL\n${[...new Set(faults)].map((f) => `  ${f}`).join('\n')}\nrelay:\n${relay.log.slice(-8).map((l) => `  ${l}`).join('\n')}`);
  else console.log(`PASS in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  process.exit(faults.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
