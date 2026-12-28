/**
 * Friends play together: two real pages in one room, through the real relay.
 *
 *   npm run test:friends                    everything (needs Chrome)
 *     --only=names,copy                     some of the parts
 *     --relay=8132                          the relay's port instead of a free one
 *     --shots=dir                           save a picture of every step
 *
 * names  every call sign can be read, with two, three and four commanders in one nation, on a phone and on a desktop
 * copy   the button that copies the invite answers, also when the browser refuses, and a message shows over the panel
 * invite a friend who has played before is on his way in at once, with the line to himself, and Cancel undoes it
 * talk   a friend's message is seen on a phone without scrolling, and one tap opens the chat
 * again  after a battle in a private room the lit button brings the same people into one room, as rivals and as a team
 * wait   alone in a quick match: every button of the waiting card is inside it and can be pressed
 * globe  the room's Earth shows the battlefield, and no name on it crosses the room's title or its button
 * sight  in a room the other player and his state are seen on a phone, and at least four lines of the talk on a desktop
 * ready  two quick taps leave a player ready, notices cover nothing that matters, and the new host is told so
 *
 * Not part of check:all. Takes one of the two browser slots of `npm run shot`.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Locator, type Page } from 'playwright-core';
import WebSocket from 'ws';
import { SIM_CONTENT_HASH } from '../src/shared/contentHash';
import { PROTOCOL_VERSION, type ClientMessage, type CountryId } from '../src/shared/types';
import { GPU_ARGS, ORIGIN, ensureServer, ignoreHotUpdates, sleep } from './devServer';
import { Failure, Line, check, freePort, hashes, startRelay, until } from './onlineLine';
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

  async invite(): Promise<Locator> {
    const panel = this.page.getByRole('dialog', { name: 'Invite friends' });
    await this.page.getByRole('button', { name: 'Add teammate' }).click();
    await panel.waitFor({ timeout: 10_000 });
    return panel;
  }

  async closePanel(): Promise<void> {
    await this.page.getByRole('button', { name: 'Close Invite friends' }).click();
  }

  async follow(code: string, team?: CountryId): Promise<void> {
    await this.page.goto(`${ORIGIN}/join/${code}${team ? `?team=${team}` : ''}`, { waitUntil: 'domcontentloaded' });
    await this.page.waitForURL('**/lobby**', { timeout: 60_000 });
    await this.page.locator('#ready').waitFor({ timeout: 30_000 });
  }

  async close(): Promise<void> {
    await this.page.context().close();
    this.line.hangUp();
  }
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

// ---------------------------------------------------------------------------
// An invited friend
// ---------------------------------------------------------------------------

/** On a line this slow an answer takes long enough to press Cancel first. */
const FAR_MS = 250;

async function invite(browser: Browser, port: number): Promise<void> {
  const host = await Person.create(browser, port, DESK, 'VECTOR-02');
  const code = await host.makeRoom();
  const joining = (p: Person) => p.page.getByText(`Joining room ${code}`);

  const friend = await Person.create(browser, port, DESK, 'PALADIN-47');
  friend.line.delayMs = FAR_MS;
  const pictures: string[] = [];
  friend.page.on('request', (r) => /\/terrain\/|\/surface[^/]*\.jpg/.test(r.url()) && pictures.push(new URL(r.url()).pathname));
  await friend.page.goto(`${ORIGIN}/join/${code}`, { waitUntil: 'domcontentloaded' });
  await joining(friend).waitFor({ timeout: 60_000 });
  const from = performance.now();
  await until('the relay to seat the friend', () => friend.line.room === code);
  const took = performance.now() - from;
  await friend.page.locator('#ready').waitFor({ timeout: 60_000 });
  const before = [...pictures];
  await friend.shot('invite-room');
  check(took < 1400, `the friend read "Joining room" for ${Math.round(took)} ms before he had a seat`);
  check(before.length === 0, `${before.length} pictures of a 3D scene came before the room: ${before.slice(0, 3).join(', ')}`);

  const doubter = await Person.create(browser, port, PHONE, 'WARDEN-88');
  doubter.line.delayMs = 4 * FAR_MS;
  await doubter.page.goto(`${ORIGIN}/join/${code}`, { waitUntil: 'domcontentloaded' });
  await joining(doubter).waitFor({ timeout: 60_000 });
  await doubter.page.getByRole('button', { name: 'Cancel' }).click();
  await doubter.page.getByRole('button', { name: 'Join room' }).waitFor({ timeout: 2000 });
  await doubter.page.getByText('2 of').waitFor({ timeout: 20_000 }).catch(() => Promise.reject(new Failure('after Cancel the card does not say who is in the room')));
  await doubter.shot('invite-cancelled');
  check(doubter.page.url().includes('/join/'), `Cancel led to ${doubter.page.url()}`);
  check(!(await host.page.getByText('WARDEN-88').count()), 'after Cancel the host still sees the friend');
  said(`a returning friend had his seat after ${Math.round(took)} ms, with no picture before it, and Cancel took another one back`);
  await finish(host, friend, doubter);
}

// ---------------------------------------------------------------------------
// Copy link answers
// ---------------------------------------------------------------------------

async function copy(browser: Browser, port: number): Promise<void> {
  for (const [size, tag] of [[DESK, 'desk'], [PHONE, 'phone']] as const) {
    const host = await Person.create(browser, port, size, 'VECTOR-02');
    await host.page.addInitScript(`localStorage['rts.contacts.v1'] ??= JSON.stringify({ recent: [], pinned: [{ name: 'RAPTOR-75', pinnedAt: 1 }] })`);
    const context = host.page.context();
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
    const code = await host.makeRoom();
    const panel = await host.invite();
    const link = `${ORIGIN}/join/${code}?team=usa`;

    for (const [button, what] of [[panel.getByRole('button', { name: 'Copy link' }), 'link'], [panel.getByRole('button', { name: 'Copy invite for RAPTOR-75' }), 'squad']] as const) {
      const handle = (await button.elementHandle())!;
      await host.page.evaluate(() => navigator.clipboard.writeText('nothing'));
      await button.click();
      await until(`the ${what} button to say Copied`, async () => /copied/i.test((await handle.textContent()) ?? ''), 300);
      await host.shot(`copy-${tag}-${what}`);
      check((await host.page.evaluate(() => navigator.clipboard.readText())) === link, `the clipboard does not hold ${link}`);
      await until(`the ${what} button to offer itself again`, async () => /^copy/i.test((await handle.textContent()) ?? '') && !/copied/i.test((await handle.textContent()) ?? ''), 4000);
    }

    // Too many presses in a few seconds: the relay's refusal comes as a message, and the panel is open.
    const listed = panel.locator('#invite-listed');
    for (let i = 0; i < 14; i++) await listed.press(i % 2 ? 'ArrowLeft' : 'ArrowRight');
    const message = host.page.locator('[data-toasts] .hud-toast').first();
    await message.waitFor({ timeout: 5000 });
    await sleep(400);
    await host.shot(`copy-${tag}-message`);
    const inFront = await message.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const words = el.querySelector('.text-\\[20px\\]')!.getBoundingClientRect();
      return { top: r.top, shown: document.elementsFromPoint(words.left + 5, words.top + words.height / 2).some((e) => el.contains(e)), layer: !!el.closest(':popover-open') };
    });
    check(inFront.layer, `a message lies under the open panel (${JSON.stringify(inFront)})`);

    // The browser refuses, as it does where a person or a company has shut the clipboard.
    const { targetInfo } = await (await context.newCDPSession(host.page)).send('Target.getTargetInfo');
    const whole = await browser.newBrowserCDPSession();
    await whole.send('Browser.setPermission', { permission: { name: 'clipboard-write' }, setting: 'denied', origin: ORIGIN, browserContextId: targetInfo.browserContextId });
    await panel.getByRole('button', { name: 'Copy link' }).click();
    const own = panel.getByLabel('Copy this link');
    await own.waitFor({ timeout: 2000 }).catch(() => Promise.reject(new Failure('the browser refused to copy and the panel shows no link to take by hand')));
    await sleep(200);
    await host.shot(`copy-${tag}-refused`);
    const [value, chosen, inside] = await own.evaluate((e) => {
      const f = e as HTMLInputElement;
      const r = f.getBoundingClientRect();
      return [f.value, f.value.slice(f.selectionStart ?? 0, f.selectionEnd ?? 0), r.top >= 0 && r.bottom <= innerHeight] as const;
    });
    check(value === link && chosen === link && inside, `the link to copy by hand: ${value}, selected "${chosen}", on the screen: ${inside}`);
    // The refusal of too many presses is what was asked for.
    host.line.errors.length = 0;
    await finish(host);
  }
  said('Copy link and Copy invite answer, a refused copy leaves the link selected, messages show over the panel');
}

// ---------------------------------------------------------------------------
// A friend's message is seen
// ---------------------------------------------------------------------------

/** All of it on the screen, and nothing over its middle. */
async function inSight(l: Locator): Promise<boolean> {
  return l.evaluate((e) => {
    const r = e.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && !!top && (e.contains(top) || top.contains(e));
  }).catch(() => false);
}

async function talk(browser: Browser, port: number): Promise<void> {
  const host = await Person.create(browser, port, DESK, 'VECTOR-02');
  const code = await host.makeRoom();
  const guest = await Person.create(browser, port, PHONE, 'RAPTOR-75');
  await guest.follow(code);
  const write = async (p: Person, text: string) => {
    await p.page.locator('#composer').fill(text);
    await p.page.locator('#composer').press('Enter');
  };
  const news = guest.page.locator('#lobby-status').getByRole('button', { name: /Open chat/ });
  const seen = async (text: string, count: number, what: string) => {
    await until(`"${text}" to be on the ${what} without scrolling`, async () => (await inSight(news)) && ((await news.textContent()) ?? '').includes(text), 5000);
    const says = (await news.textContent()) ?? '';
    check(says.includes('VECTOR-02') && says.includes(String(count)), `the message on the ${what} reads "${says}", without the sender or the number ${count}`);
  };
  await sleep(600);
  await guest.shot('talk-0-quiet');
  await write(host, 'Take the east, I take the west');
  await seen('Take the east, I take the west', 1, 'phone');
  await guest.shot('talk-1-message');
  await write(host, 'And bring some air defence, they had jets last time and it hurt us a lot');
  await seen('And bring some air defence', 2, 'phone');
  await guest.shot('talk-2-two');
  await guest.page.setViewportSize({ width: 844, height: 390 });
  await seen('And bring some air defence', 2, 'phone held sideways');
  await sleep(300);
  await guest.shot('talk-3-sideways');
  await guest.page.setViewportSize(PHONE);

  await news.tap();
  const field = guest.page.locator('#composer');
  await until('the chat to open with its field in sight', () => inSight(field), 5000);
  await until('the message to be in sight in the open chat', () => inSight(guest.page.locator('#comms-log').getByText('And bring some air defence')), 3000);
  await until('the count to go', async () => (await news.count()) === 0, 3000);
  await guest.shot('talk-4-open');
  await write(guest, 'Will do');
  await write(host, 'Good');
  await guest.page.locator('#comms-log').getByText('Good').waitFor({ timeout: 5000 });
  await sleep(400);
  check((await news.count()) === 0, 'a message that is read in the open chat is counted as new');

  // Back up at the jobs, with the chat still open further down.
  await guest.page.evaluate(() => scrollTo(0, 0));
  await sleep(400);
  await write(host, 'Ready when you are');
  await seen('Ready when you are', 1, 'phone, scrolled back up');
  check((await host.page.getByRole('button', { name: /Open chat/ }).count()) === 0, 'a desktop with the chat in sight is told about messages as well');
  await host.shot('talk-5-host');
  said("a friend's message is seen without scrolling, one tap opens the chat, and what was read is not counted");
  await finish(host, guest);
}

// ---------------------------------------------------------------------------
// Again with the same people
// ---------------------------------------------------------------------------

const lit = (p: Person) => p.page.locator('.hud-results-acts [data-tone="go"]');

/** All his buildings are sold: with nobody else on the field his nation surrenders. The press on each building is not what is tested here. */
const giveUp = (p: Person) =>
  p.page.evaluate(`(() => { const g = window.__game; for (const e of g.sim.state.entities) if (e.kind === 'structure' && e.hp > 0 && e.ownerId === g.localNationId) g.issue({ type: 'SELL', structureId: e.id }); })()`);

/** A shared nation may not sell its last headquarters. So the base falls on both pages in the same tick: they still simulate one match. */
const loseBase = (p: Person, at: number) =>
  p.page.evaluate(`(() => { const { sim, localNationId } = window.__game; if (sim.state.tick >= ${at}) throw new Error('too late to lose the base together'); const step = sim.step.bind(sim); sim.step = (...input) => { if (sim.state.tick === ${at}) for (const e of sim.state.entities) if (e.kind === 'structure' && e.ownerId === localNationId) e.hp = 0; return step(...input); }; })()`);

async function again(browser: Browser, port: number): Promise<void> {
  for (const team of [false, true]) {
    const tag = team ? 'again-team' : 'again-rivals';
    // Another battle with the same names and ticks.
    hashes.bySeat.clear();
    const host = await Person.create(browser, port, DESK, 'VECTOR-02');
    const code = await host.makeRoom();
    // After a Same team invite the AI opponent comes along with the friend.
    if (team) {
      await (await host.invite()).getByRole('button', { name: 'Copy link' }).click();
      await host.closePanel();
    }
    const guest = await Person.create(browser, port, PHONE, 'RAPTOR-75');
    await guest.follow(code, team ? 'usa' : undefined);
    const nationsBefore = [...host.line.nations].sort().join();
    await sleep(1500);
    for (const p of [guest, host]) await p.page.locator('#ready').click({ timeout: 10_000 });
    const tick = (p: Person) => p.page.evaluate<number>('window.__game?.sim.state.tick ?? -1').catch(() => -1);
    for (const p of [host, guest]) await until(`${p.name}'s battle`, async () => (await tick(p)) > 40, 120_000);
    if (team) {
      const at = Math.max(await tick(host), await tick(guest)) + 100;
      for (const p of [host, guest]) await loseBase(p, at);
    } else await giveUp(guest);
    for (const p of [host, guest]) await until(`${p.name}'s report`, async () => (await p.page.evaluate('window.__game.sim.state.phase').catch(() => '')) === 'finished' && (await lit(p).isVisible()), 240_000);
    await sleep(800);
    await host.shot(`${tag}-1-report-host`);
    await guest.shot(`${tag}-1-report-guest`);
    await guest.page.setViewportSize({ width: 844, height: 390 });
    await sleep(500);
    await guest.shot(`${tag}-1-report-guest-sideways`);
    await guest.page.setViewportSize(PHONE);
    for (const [p, other] of [[host, 'RAPTOR-75'], [guest, 'VECTOR-02']] as const) {
      const says = (await lit(p).textContent()) ?? '';
      check(says.includes('Again with') && says.includes(other), `after a private battle the lit button on ${p.name}'s report reads "${says}"`);
      check((await lit(p).evaluate((b) => [...b.querySelectorAll<HTMLElement>('*')].every((e) => e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).display === 'inline'))), `"${says}" is cut off on ${p.name}'s page`);
    }
    await lit(host).click();
    await host.page.waitForURL('**/lobby**', { timeout: 60_000 });
    const bar = host.page.locator('#lobby-status');
    await bar.waitFor({ timeout: 30_000 });
    await sleep(1200);
    await host.shot(`${tag}-2-room-asked`);
    check(host.line.room !== code, 'no new room was opened');
    check(await host.page.getByText('RAPTOR-75 has been asked to join').isVisible(), 'the room does not say who has been asked');
    const main = (await bar.locator('.menu-act-main').allTextContents()).join();
    check(!/AI/.test(main), `while his friend can still come the lit button is "${main}"`);
    await sleep(500);
    await guest.shot(`${tag}-3-guest-asked`);
    const notices = await guest.page.locator('[data-toasts] .hud-toast').allTextContents();
    check(notices.length === 0, `the lit button offers the rematch, and a notice over the report says it again: "${notices.join('", "')}"`);
    const second = guest.page.locator('.hud-results-acts button').nth(1);
    check(((await second.textContent()) ?? '') === 'New opponents', `beside his waiting friend the second choice reads "${await second.textContent()}"`);
    await lit(guest).click();
    await guest.page.waitForURL('**/lobby**', { timeout: 60_000 });
    await until('both in one room', () => guest.line.room !== code && guest.line.room === host.line.room, 15_000);
    await guest.page.locator('#ready').waitFor({ timeout: 30_000 });
    await until('the line about the friend to go', async () => (await host.page.getByText('has been asked to join').count()) === 0, 5000);
    await until('both seated', () => !host.line.nations.has(null), 8000);
    await sleep(500);
    await host.shot(`${tag}-4-together-host`);
    await guest.shot(`${tag}-4-together-guest`);
    const now = [...host.line.nations].sort().join();
    check(now === nationsBefore, `they played as ${nationsBefore} and now sit as ${now}`);
    said(`${team ? 'a team' : 'two rivals'} came together again in one press each, as ${now}`);
    await finish(host, guest);
  }
}

// ---------------------------------------------------------------------------
// The waiting card
// ---------------------------------------------------------------------------

const SIDEWAYS = { width: 844, height: 390 };

/** A quick match, alone; its room's code. */
async function quickMatch(p: Person): Promise<string> {
  await p.page.goto(`${ORIGIN}/play`, { waitUntil: 'domcontentloaded' });
  const quick = p.page.locator('.menu-quick').first();
  await quick.waitFor({ timeout: 60_000 });
  // A second press calls the first one off.
  for (let i = 0; i < 6 && !p.page.url().includes('/lobby'); i++) {
    await sleep(1000);
    await quick.click();
    await p.page.waitForURL('**/lobby**', { timeout: 10_000 }).catch(() => undefined);
  }
  const code = await until('a room code', () => p.line.room);
  await p.page.locator('#ready').waitFor({ timeout: 60_000 });
  return code;
}

async function wait(browser: Browser, port: number): Promise<void> {
  const p = await Person.create(browser, port, DESK, 'VECTOR-02');
  await quickMatch(p);
  const card = p.page.locator('section[aria-labelledby="qp-title"]');
  await card.getByRole('button', { name: 'Keep waiting' }).waitFor({ timeout: 15_000 });
  const faults: string[] = [];
  for (const size of [{ width: 1024, height: 768 }, DESK, { width: 1920, height: 1080 }, PHONE, SIDEWAYS]) {
    await p.page.setViewportSize(size);
    await sleep(400);
    await p.shot(`wait-${size.width}x${size.height}`);
    const wrong = await card.evaluate((el) => {
      const c = el.getBoundingClientRect();
      const out = [...el.querySelectorAll('button')].flatMap((b) => {
        b.scrollIntoView({ block: 'center', inline: 'nearest' });
        const r = b.getBoundingClientRect();
        const hit = b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        return r.right <= c.right && r.left >= c.left && hit ? [] : [`"${b.textContent}" ends at ${Math.round(r.right)}, the card at ${Math.round(c.right)}${hit ? '' : ', and a press misses it'}`];
      });
      for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 1) out.push(`${e.className.slice(0, 40)} can be pushed sideways: ${e.scrollWidth} in ${e.clientWidth}`);
      return out;
    });
    faults.push(...wrong.map((w) => `${size.width}x${size.height}: ${w}`));
  }
  check(faults.length === 0, faults.join('\n    '));
  said('all buttons of the waiting card stand inside it at five sizes');
  await finish(p);
}

// ---------------------------------------------------------------------------
// The room's Earth
// ---------------------------------------------------------------------------

async function globe(browser: Browser, port: number): Promise<void> {
  const host = await Person.create(browser, port, PHONE, 'VECTOR-02');
  await host.makeRoom();
  await host.page.locator('[data-earth=ready]').waitFor({ timeout: 60_000 });
  const faults: string[] = [];
  for (const mapId of ['aus', 'bra', 'random'])
    for (const rival of [null, 'china'] as const) {
      host.line.say({ type: 'UPDATE_SETTINGS', settings: { mapId, aiNations: rival ? [{ countryId: rival, difficulty: 'easy' }] : [] } });
      for (const size of [PHONE, { width: 360, height: 740 }, DESK]) {
        await host.page.setViewportSize(size);
        // The Earth turns there.
        await sleep(2500);
        const tag = `${mapId}-${rival ?? 'alone'}-${size.width}`;
        await host.shot(`globe-${tag}`);
        const seen = await host.page.evaluate(() => {
          const names = [...document.querySelectorAll<HTMLElement>('[data-earth] [data-lon]')].filter((e) => e.style.visibility === 'visible');
          const button = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Room settings')!;
          const line = button.parentElement!.querySelector('p')!;
          const crossed = names.flatMap((n) => {
            const a = n.getBoundingClientRect();
            return [button, line].flatMap((e) => {
              const b = e.getBoundingClientRect();
              return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top ? [`"${n.textContent}" lies on "${e.textContent}"`] : [];
            });
          });
          return { crossed, field: names.some((n) => n.textContent!.startsWith('Battlefield')), dot: names.length };
        });
        faults.push(...seen.crossed.map((c) => `${tag}: ${c}`));
        if (size === DESK && !seen.field) faults.push(`${tag}: the battlefield has no name on the Earth`);
      }
    }
  check(faults.length === 0, faults.join('\n    '));
  said("the Earth shows the battlefield, and no name lies on the room's title or button");
  await finish(host);
}

// ---------------------------------------------------------------------------
// The others and the talk
// ---------------------------------------------------------------------------

async function sight(browser: Browser, port: number): Promise<void> {
  const host = await Person.create(browser, port, DESK, 'VECTOR-02');
  const code = await host.makeRoom();
  const guest = await Person.create(browser, port, PHONE, 'RAPTOR-75');
  await guest.follow(code);
  const faults: string[] = [];
  const other = guest.page.getByRole('region', { name: 'Other nations' }).getByText('VECTOR-02');
  await other.waitFor({ timeout: 10_000 });
  // Notices go by themselves.
  await sleep(4500);
  await guest.shot('sight-1-phone');
  if (!(await inSight(other)) || !(await inSight(other.locator('span').last()))) faults.push('390x844: the other player and his state are not in sight without scrolling');
  await guest.page.setViewportSize(SIDEWAYS);
  await sleep(300);
  await guest.shot('sight-2-sideways');
  await guest.page.setViewportSize(PHONE);

  const words = ['Hello there', 'Which map?', 'Germany', 'Fine by me', 'Go'];
  for (const text of words) {
    await host.page.locator('#composer').fill(text);
    await host.page.locator('#composer').press('Enter');
    await sleep(900);
  }
  await host.shot('sight-3-talk');
  const talked = await host.page.locator('#comms-log').evaluate((log, said) => {
    const b = log.getBoundingClientRect();
    const whole = [...log.children].filter((c) => {
      const r = c.getBoundingClientRect();
      return said.some((w) => c.textContent?.endsWith(w)) && r.top >= b.top - 1 && r.bottom <= b.bottom + 1;
    }).length;
    const row = [...log.closest('section')!.querySelectorAll<HTMLElement>('[role=tab], [aria-haspopup]')].map((e) => Math.round(e.getBoundingClientRect().top));
    return { whole, rows: new Set(row).size, height: b.height };
  }, words);
  if (talked.whole < 4 || talked.rows !== 1) faults.push(`1280x720: ${talked.whole} of 5 messages in sight (the list is ${talked.height} px high), the buttons over it take ${talked.rows} rows`);

  guest.line.say({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  await until('both in one nation', () => guest.line.nations.size === 1, 5000);
  await sleep(600);
  await guest.shot('sight-4-team-phone');
  await host.shot('sight-5-team-desk');
  for (const p of [host, guest]) if ((await p.page.getByRole('list', { name: 'Roles' }).getByRole('listitem').filter({ visible: true }).count()) !== 4) faults.push(`${p.name}: the four jobs of a shared nation are not shown`);
  await finish(host, guest);

  const chief = await Person.create(browser, port, DESK, 'VECTOR-02');
  await chief.page.goto(`${ORIGIN}/#crisis`, { waitUntil: 'domcontentloaded' });
  const friends = chief.page.getByRole('button', { name: 'Play with people' });
  await friends.waitFor({ timeout: 60_000 });
  await until('the room of the crisis', async () => chief.page.url().includes('/lobby') || void (await friends.click({ timeout: 1000 }).catch(() => undefined)), 60_000);
  const log = chief.page.locator('#comms-log');
  await log.waitFor({ timeout: 60_000 });
  await sleep(1500);
  await chief.shot('sight-6-crisis');
  const over = await log.evaluate((el) => ({ log: el.getBoundingClientRect().bottom, field: document.querySelector('#composer')!.getBoundingClientRect().top, cut: el.scrollHeight - el.clientHeight }));
  if (over.log > over.field || over.cut > 1) faults.push(`World Crisis: the list ends at ${over.log}, the field begins at ${over.field}, and ${over.cut} px of the words are cut off`);
  check(faults.length === 0, faults.join('\n    '));
  said('the other player and the talk are in sight');
  await finish(chief);
}

// ---------------------------------------------------------------------------
// Ready, and the notices
// ---------------------------------------------------------------------------

async function ready(browser: Browser, port: number): Promise<void> {
  const faults: string[] = [];
  const host = await Person.create(browser, port, DESK, 'VECTOR-02');
  const code = await host.makeRoom();
  const guest = await Person.create(browser, port, PHONE, 'RAPTOR-75');
  await guest.follow(code);
  const button = guest.page.locator('#ready');
  const says = async () => ((await button.textContent()) ?? '').toLowerCase();
  const area = () => button.evaluate((b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height);
  await sleep(1500);
  const lit = await area();
  for (const gap of [100, 200, 400]) {
    const b = (await button.boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await guest.page.touchscreen.tap(x, y);
    await sleep(gap);
    await guest.page.touchscreen.tap(x, y);
    await sleep(1200);
    if (!/stand down/.test(await says())) faults.push(`two taps ${gap} ms apart: the button says "${await says()}"`);
    else {
      if (gap === 100) {
        await guest.shot('ready-1-standing-by');
        if ((await area()) > lit * 0.6) faults.push(`Stand down takes ${Math.round(((await area()) / lit) * 100)} % of the room of Ready`);
      }
      await button.tap();
      await until('to stand down again', async () => /ready/.test(await says()), 3000).catch(() => faults.push('a press after a second does not stand down'));
      await sleep(900);
    }
  }
  const notice = guest.page.locator('[data-toasts] .hud-toast');
  await until('the notices to go', async () => (await notice.count()) === 0, 10_000);
  await host.page.goto(`${ORIGIN}/play`, { waitUntil: 'domcontentloaded' });
  await host.close();
  await notice.first().waitFor({ timeout: 90_000 });
  await sleep(300);
  await guest.shot('ready-2-host-left');
  const left = (await notice.allTextContents()).join(' ');
  if (!/you are the host now/i.test(left)) faults.push(`the host has left, and the other reads "${left}"`);
  await finish(guest);

  const first = await Person.create(browser, port, DESK, 'VECTOR-02');
  const open = await quickMatch(first);
  if (/ready/i.test((await first.page.locator('#ready').textContent()) ?? '')) await first.page.locator('#ready').click();
  for (const size of [PHONE, DESK]) {
    const late = await Person.create(browser, port, size, 'WARDEN-88');
    await late.follow(open);
    const line = late.page.getByText(/The others are ready/);
    await line.waitFor({ timeout: 10_000 });
    await late.page.locator('[data-toasts] .hud-toast').first().waitFor({ timeout: 5000 }).catch(() => faults.push(`${size.width}: no notice came to look at`));
    await sleep(300);
    await late.shot(`ready-3-notice-${size.width}`);
    const crossed = await line.evaluate((el) => {
      const b = el.parentElement!.getBoundingClientRect();
      return [...document.querySelectorAll('[data-toasts] .hud-toast')].filter((t) => {
        const a = t.getBoundingClientRect();
        return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      }).map((t) => t.textContent);
    });
    if (crossed.length) faults.push(`${size.width}: "${crossed.join('", "')}" covers how long the others wait`);
    await finish(late);
  }
  check(faults.length === 0, faults.join('\n    '));
  said('two taps leave a player ready, notices cover nothing, and the new host knows it');
  await finish(first);
}

const PARTS: Record<string, (browser: Browser, port: number) => Promise<void>> = { names, copy, invite, talk, again, wait, globe, sight, ready };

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
