/**
 * The menus as a player meets them, in a real Chrome: what is in sight, what a press shows and what it sounds like.
 *
 *   npm run test:menus                  everything (needs Chrome; about six minutes)
 *   npm run test:menus -- --only=hint   one of: settings, hint, nation, press, sound, stills, loading, online
 *   npm run test:menus -- --shots=DIR   keeps a picture of every screen it looks at
 *
 * `stills` compares the picture that stands there first with the live scene that comes up over it, for every nation.
 * `online` also plays on a slow machine and without 3D: from the buttons to the battlefield nobody looks at a black screen.
 *
 * Uses this folder's dev server as `npm run shot` does (DEV_PORT). The menus are looked at offline; `online` starts a relay of its own.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import sharp from 'sharp';
import { GPU_ARGS, ORIGIN, ROOT, ensureServer, ignoreHotUpdates } from './devServer';
import { Line, brief, freePort, hashes, startRelay } from './onlineLine';
import { acquireLock } from './processLock';
import { STILL_SIZE, type StillShape } from '../src/app/menu/scene/poster';
import { MENU_NATIONS } from '../src/app/menu/scene/posters';
import { stillUrl } from '../src/app/menu/scene/stills';

const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const shots = flag('shots');
const [DESK, UPRIGHT, SIDEWAYS, ZOOMED] = ['1280x720', '390x844', '844x390', '720x450'];
const isPhone = (size: string) => size === UPRIGHT || size === SIDEWAYS;

let failures = 0;
function check(ok: boolean, what: string): void {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`);
}

async function open(browser: Browser, size: string, url: string, store: Readonly<Record<string, string>> = {}): Promise<Page> {
  const [width, height] = size.split('x').map(Number);
  const context = await browser.newContext({ viewport: { width, height }, ...(isPhone(size) ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}) });
  await context.addInitScript('globalThis.__name = (f) => f');
  // Behind the menus a picture that keeps still.
  await context.addInitScript((s) => Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, v)), { 'rts.menu.seen': 'true', 'rts.graphics': '"low"', ...store });
  const page = await context.newPage();
  page.on('pageerror', (e) => check(false, `uncaught on ${url}: ${e.message}`));
  // Offline, whatever relay somebody runs on this machine.
  await page.routeWebSocket((at) => at.port !== new URL(ORIGIN).port, (line) => line.close());
  await ignoreHotUpdates(page);
  await page.goto(ORIGIN + url, { waitUntil: 'load', timeout: 120_000 });
  // On a low phone the list is still there behind an open panel, but not to be seen.
  await page.locator('.menu-panel, .menu-list').filter({ visible: true }).first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  return page;
}

async function picture(page: Page, name: string): Promise<void> {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, `${name.replace(/\W+/g, '-')}.png`) });
}

/** The names of the rows of a panel that lie whole in its list. */
const rowsInSight = (page: Page, within = '') =>
  page.evaluate((q) => {
    const list = document.querySelector('.menu-panel-body')!.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>(`.menu-panel-body ${q} .menu-option`)]
      .filter((row) => {
        const b = row.getBoundingClientRect();
        return b.height > 0 && b.top >= list.top - 1 && b.bottom <= list.bottom + 1;
      })
      .map((row) => row.querySelector('.menu-option-name')!.firstElementChild!.textContent!.trim());
  }, within);

/** Custom battle: its settings in the first picture, and what a press on the armies opens. */
async function settings(browser: Browser): Promise<void> {
  const wanted: Readonly<Record<string, readonly string[]>> = { [DESK]: ['Battlefield'], [UPRIGHT]: ['Battlefield', 'Enemy'], [SIDEWAYS]: ['Battlefield'] };
  for (const [size, rows] of Object.entries(wanted)) {
    for (const by of isPhone(size) ? ['touch'] : ['mouse', 'keys', 'reduced motion']) {
      const page = await open(browser, size, '/skirmish?country=usa&map=random');
      if (by === 'reduced motion') await page.emulateMedia({ reducedMotion: 'reduce' });
      const first = await rowsInSight(page);
      check(rows.every((r) => first.includes(r)), `${size}: untouched, Custom battle shows ${first.join(', ') || 'no setting'}`);
      await picture(page, `settings-${size}`);
      const armies = page.locator('[aria-controls="skirmish-advanced"]');
      if (by === 'touch') await armies.tap();
      else if (by === 'keys') {
        await armies.focus();
        await page.keyboard.press('Enter');
      } else await armies.click();
      await page.waitForTimeout(by === 'reduced motion' ? 60 : 900);
      const opened = await rowsInSight(page, '#skirmish-advanced');
      check(opened.length >= (size === SIDEWAYS ? 2 : 3), `${size}, ${by}: the armies open with ${opened.join(', ') || 'nothing'} in sight`);
      await picture(page, `settings-${size}-${by}-armies`);
      await page.context().close();
    }
  }
}

const PANELS = ['/#nation', '/#battlefield', '/#campaign', '/#multiplayer', '/#crisis', '/skirmish?country=usa&map=random', '/settings', '/settings#graphics', '/profile', '/play'];

/** The sign that a list goes on lies on no word and no control; upright, the logo is clear of the buttons beside it. */
async function hint(browser: Browser): Promise<void> {
  for (const size of [DESK, UPRIGHT, SIDEWAYS, ZOOMED])
    for (const url of PANELS) {
      const page = await open(browser, size, url);
      const seen = await page.evaluate(() => {
        const mark = document.querySelector('.menu-more[data-on]');
        const list = document.querySelector('.menu-panel-body')!;
        const box = list.getBoundingClientRect();
        const whole = [...list.querySelectorAll('.menu-option, [role="radio"], .menu-entry, .menu-chip, .menu-act, p, dt')].filter((el) => {
          const b = el.getBoundingClientRect();
          return b.height > 0 && b.top >= box.top - 1 && b.bottom <= box.bottom - (list.matches(':has(+ [data-scrolls])') ? 0 : 12);
        }).length;
        if (!mark) return { on: false, under: [] as string[], whole };
        const m = (mark.firstElementChild ?? mark).getBoundingClientRect();
        const under = new Set<string>();
        const meets = (b: DOMRect, what: string) => {
          const [top, bottom] = [Math.max(b.top, box.top), Math.min(b.bottom, box.bottom)];
          if (bottom - top > 1 && b.width > 1 && b.left < m.right - 1 && b.right > m.left + 1 && top < m.bottom - 1 && bottom > m.top + 1) under.add(what.trim().slice(0, 40));
        };
        const words = document.createTreeWalker(list, NodeFilter.SHOW_TEXT);
        for (let n = words.nextNode(); n; n = words.nextNode()) {
          if (!n.textContent!.trim() || !n.parentElement!.checkVisibility()) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const b of range.getClientRects()) meets(b, n.textContent!);
        }
        for (const el of list.querySelectorAll('button, a[href], .menu-option')) meets(el.getBoundingClientRect(), `control ${el.textContent}`);
        return { on: true, under: [...under], whole };
      });
      check(seen.under.length === 0, `${size} ${url}: ${seen.on ? 'more below' : 'no more below'}, ${seen.whole} whole parts in sight${seen.under.length ? `; it lies on ${seen.under.join(' | ')}` : ''}`);
      await picture(page, `hint-${size}${url}`);
      await page.context().close();
    }
  for (const size of [UPRIGHT, '360x640', '320x640']) {
    const page = await open(browser, size, '/');
    await page.getByText('Offline').filter({ visible: true }).first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(900);
    const gap = await page.evaluate(() => document.querySelector('.menu-plate')!.getBoundingClientRect().left - document.querySelector('.menu-logo svg')!.getBoundingClientRect().right);
    check(gap >= 4, `${size}: offline, ${Math.round(gap)} px lie between the logo and the buttons`);
    await picture(page, `logo-${size}`);
    await page.context().close();
  }
}

/** The Nation panel: the battle first, the country behind one press. */
async function nation(browser: Browser): Promise<void> {
  for (const size of [DESK, UPRIGHT, SIDEWAYS])
    for (const id of ['usa', 'united_kingdom', 'iran', ...(size === DESK ? ['china', 'russia'] : [])]) {
      const page = await open(browser, size, '/#nation', { 'rts.profile.v1': JSON.stringify({ v: 1, callSign: 'ADA-01', favouriteNation: id }) });
      const at = await page.evaluate(() => {
        const list = document.querySelector('.menu-panel-body')!;
        const last = [...list.querySelectorAll('ul > li')].filter((el) => !el.querySelector('.menu-chip')).at(-1)!.getBoundingClientRect();
        return { name: list.querySelector('.menu-name')!.textContent, hidden: list.scrollHeight - list.clientHeight, whole: list.scrollHeight, battle: last.bottom <= list.getBoundingClientRect().bottom + 1 };
      });
      check(size !== DESK || at.battle, `${size} ${at.name}: ${Math.max(0, at.hidden)} of ${at.whole} px out of sight, the last line about the battle ${at.battle ? 'in' : 'out of'} sight`);
      await picture(page, `nation-${size}-${id}`);
      const about = page.getByRole('button', { name: /^About\s+this country$/ });
      if ((await about.count()) === 0) check(false, `${size} ${at.name}: no "About this country"`);
      else {
        check(!(await page.getByText('World Bank').isVisible()), `${size} ${at.name}: the sources are folded away`);
        await about.click();
        await page.waitForTimeout(700);
        check(await page.getByText('World Bank').isVisible(), `${size} ${at.name}: one press shows them`);
        await picture(page, `nation-${size}-${id}-about`);
      }
      await page.context().close();
    }
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
const pixels = async (page: Page, clip: Rect) => sharp(await page.screenshot({ clip, scale: 'css' })).removeAlpha().raw().toBuffer();
/** The share of pixels that differ clearly, in percent. */
function changed(a: Buffer, b: Buffer): number {
  let n = 0;
  for (let i = 0; i < a.length; i += 3) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 40) n++;
  return Math.round((300 * n) / a.length);
}

const HELD: readonly (readonly [url: string, controls: readonly string[]])[] = [
  ['/', ['.menu-crisis', '.menu-battle', '[data-item="campaign"]', '.menu-plate-me', '.menu-mission']],
  ['/#crisis', ['.menu-big', '.menu-way', '[role=radio][aria-checked=false]', '[role=radio][aria-checked=true]', '.menu-back']],
  ['/#nation', ['.menu-tabs button[aria-pressed=false]', '.menu-tabs button[aria-pressed=true]', '.menu-chip']],
  ['/settings#graphics', ['.menu-option']],
  ['/settings#audio', ['.menu-option-level']],
  ['/play', ['.menu-quick, .menu-big', '.menu-link']],
  ['/settings#commander', ['a.menu-act']],
];

/** Every control answers while it is held down, by mouse and by finger. */
async function press(browser: Browser): Promise<void> {
  for (const size of [DESK, UPRIGHT])
    for (const [url, controls] of HELD) {
      const page = await open(browser, size, url);
      const line = await page.context().newCDPSession(page);
      // Only the look of it: nothing opens.
      await page.evaluate(() => window.addEventListener('click', (e) => (e.preventDefault(), e.stopImmediatePropagation()), true));
      for (const q of controls) {
        const control = page.locator(q).filter({ visible: true }).first();
        if ((await control.count()) === 0) {
          check(false, `${size} ${url}: no ${q}`);
          continue;
        }
        await control.scrollIntoViewIfNeeded();
        const b = (await control.boundingBox())!;
        const [x, y] = [b.x + b.width * 0.3, b.y + b.height / 2];
        const away = async () => {
          await page.mouse.move(size === DESK ? 1000 : 385, size === DESK ? 400 : 5);
          await page.waitForTimeout(300);
        };
        await away();
        if (!isPhone(size)) await page.mouse.move(x, y);
        await page.waitForTimeout(300);
        const before = await pixels(page, b);
        // Only a whole tap is a press to the browser; it says so once it is sure that nobody scrolls.
        const tap = isPhone(size) ? line.send('Input.synthesizeTapGesture', { x, y, duration: 1500 }) : page.mouse.down();
        // Awaited below; until then a failure of it must not end the run without the first reason.
        tap.catch(() => undefined);
        await page.waitForTimeout(isPhone(size) ? 500 : 60);
        const share = changed(before, await pixels(page, b));
        check(share > 20, `${size} ${url} ${q}: ${share}% of it changes while it is held`);
        if (q === controls[0]) await picture(page, `press-${size}${url}`);
        await tap;
        if (!isPhone(size)) await page.mouse.up();
      }
      await page.context().close();
    }
}

/** One sound for one change, by whatever made it. */
async function sound(browser: Browser): Promise<void> {
  const on = { volume: 0.8, muted: false };
  const mix = JSON.stringify({ master: on, music: { volume: 0.5, muted: true }, sfx: on, voice: on, ui: on });
  const listen = async (url: string) => {
    const page = await open(browser, DESK, url, { 'fc:audio:v1': mix });
    await page.evaluate(() => {
      const heard: number[] = ((window as unknown as { __heard: number[] }).__heard = []);
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        heard.push(Math.round((args[2] ?? this.buffer?.duration ?? 0) * 1000));
        return start.apply(this, args);
      };
    });
    // The first press wakes the sound; its own files come after it.
    await page.mouse.click(1200, 300);
    await page.waitForTimeout(1500);
    return page;
  };
  let lastMs = 0;
  const heard = async (page: Page, what: string, act: () => Promise<unknown>) => {
    // The announcer finishes his line before he says the next.
    await page.waitForTimeout(500 + lastMs);
    await page.evaluate(() => void ((window as unknown as { __heard: number[] }).__heard.length = 0));
    await act();
    await page.waitForTimeout(500);
    const all = await page.evaluate(() => (window as unknown as { __heard: number[] }).__heard);
    lastMs = Math.max(0, ...all);
    check(all.length === 1, `${what}: ${all.length} sounds${all.length ? ` (${all.join(', ')} ms)` : ''}`);
  };
  let page = await listen('/settings#graphics');
  const quality = page.locator('#pref-graphics');
  const row = page.locator('.menu-option', { has: quality });
  await row.hover();
  await heard(page, 'a choice by click', () => row.locator('[data-step="1"]').click());
  await quality.focus();
  await heard(page, 'a choice by arrow', () => page.keyboard.press('ArrowLeft'));
  await heard(page, 'a choice by Enter', () => page.keyboard.press('Enter'));
  await page.context().close();

  page = await listen('/settings#audio');
  await heard(page, 'a switch by click', () => page.locator('.menu-option', { has: page.locator('#pref-background') }).click());
  await page.locator('#pref-background').focus();
  await heard(page, 'a switch by Enter', () => page.keyboard.press('Enter'));
  for (const bus of ['master', 'sfx', 'voice', 'ui']) {
    const level = page.locator(`#audio-${bus}`);
    await level.focus();
    await heard(page, `level ${bus} by arrow`, () => page.keyboard.press('ArrowLeft'));
    const b = (await level.boundingBox())!;
    await heard(page, `level ${bus} dragged`, async () => {
      await page.mouse.move(b.x + b.width * 0.5, b.y + b.height / 2);
      await page.mouse.down();
      for (const at of [0.6, 0.7, 0.8]) await page.mouse.move(b.x + b.width * at, b.y + b.height / 2);
      await page.mouse.up();
    });
  }
  await page.context().close();

  page = await listen('/#crisis');
  await page.locator('.menu-chair[aria-checked=true]').focus();
  await heard(page, 'a chair by arrow', () => page.keyboard.press('ArrowRight'));
  await page.locator('.menu-chair').nth(5).hover();
  await heard(page, 'a chair by click', () => page.locator('.menu-chair').nth(5).click());
  await page.context().close();
}

/** Everything the loading screen says and how full its bar is, from now until the battle is there. */
async function watchLoading(page: Page, name: string, fullBar = true): Promise<void> {
  const from = Date.now();
  const seen: { ms: number; words: string; share: number }[] = [];
  let half = false;
  for (;;) {
    const now = await page
      .evaluate(() => {
        const all = [...document.querySelectorAll<HTMLElement>('.deploying')].filter((el) => el.checkVisibility({ opacityProperty: true }));
        // The one on top is what the player sees.
        const onTop = (el: HTMLElement) => {
          const r = el.getBoundingClientRect();
          return document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2).findIndex((x) => el.contains(x) || x.contains(el));
        };
        const top = all.map((el) => ({ el, at: onTop(el) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at).at(0)?.el ?? all.at(-1);
        const bar = top?.querySelector<HTMLElement>('.deploying-bar > i');
        const say = (q: string) => top?.querySelector(q)?.textContent ?? '';
        return top ? { words: ['.deploying-to', '.deploying-who', '.deploying-wins', '.deploying-tip'].map(say).join(' / '), share: bar ? bar.getBoundingClientRect().width / bar.parentElement!.getBoundingClientRect().width : 0 } : null;
      })
      .catch(() => undefined);
    const ms = Date.now() - from;
    if (now) seen.push({ ms, ...now });
    if (!half && now && ms > 500) {
      half = true;
      await picture(page, name);
    }
    if ((now === null && seen.length > 0 && page.url().includes('/play/')) || ms > 60_000) break;
    await page.waitForTimeout(80);
  }
  await picture(page, `${name}-end`);
  const words = [...new Set(seen.map((s) => s.words))];
  const falls = seen.filter((s, i) => i > 0 && s.share < seen[i - 1].share - 0.01);
  check(words.length === 1 && words[0].split(' / ').every((w) => w.trim()), `${name}: ${words.join('  THEN  ') || 'no loading screen'}`);
  check(falls.length === 0 && (!fullBar || (seen.at(-1)?.share ?? 0) > 0.9), `${name}: ${seen.at(-1)?.ms} ms, the bar ${seen.filter((_, i) => i % 6 === 0).map((s) => s.share.toFixed(2)).join(' ')}`);
}

async function loading(browser: Browser): Promise<void> {
  const ways: readonly (readonly [name: string, url: string, button: string])[] = [
    ['quick battle', '/', '.menu-battle'],
    ['custom', '/skirmish?country=usa&map=deu&ai=russia:easy&mode=ffa', '.menu-big'],
    ['campaign', '/#campaign', '.menu-big'],
    ['world crisis', '/#crisis', '.menu-big'],
  ];
  for (const size of [DESK, UPRIGHT, SIDEWAYS])
    for (const [name, url, button] of size === SIDEWAYS ? ways.slice(2) : ways) {
      const page = await open(browser, size, url, { 'rts.graphics': '"auto"' });
      await page.waitForTimeout(1500);
      await page.locator(button).filter({ visible: true }).first().click();
      await watchLoading(page, `loading-${size}-${name}`);
      await page.context().close();
    }
}

/** An old machine on a poor line, from now on. */
async function slowDown(page: Page): Promise<void> {
  const chrome = await page.context().newCDPSession(page);
  await chrome.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await chrome.send('Network.enable');
  await chrome.send('Network.emulateNetworkConditions', { offline: false, latency: 80, downloadThroughput: (10 * 2 ** 20) / 8, uploadThroughput: (5 * 2 ** 20) / 8 });
}

const withoutWebGL2 = (page: Page) =>
  page.addInitScript(`{ const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return kind.startsWith('webgl') ? null : get.call(this, kind, ...a); }; }`);

/** The pictures of the land are asked for and never come. */
const withoutLand = (page: Page) => page.route(/\/geo\/maps\//, () => undefined);

/** The code of the 3D battlefield is asked for and never comes. The small file named after BattleView only asks for the rest, and the page needs it too. */
const withoutCode = (page: Page) => page.route(/_next\/.*_game3d_(?!BattleView_ts)/, () => undefined);

/** From the buttons to the battlefield: a picture stands behind them all the time, and they can be pressed. `late`: the battlefield is not there yet. */
async function neverBlack(page: Page, name: string, late: boolean): Promise<void> {
  const { width, height } = page.viewportSize()!;
  const clip = { x: width * 0.15, y: height * 0.3, width: width * 0.7, height: height * 0.28 };
  const from = Date.now();
  const lit: number[] = [];
  let free = false;
  for (;;) {
    const loading = await page.evaluate(() => {
      const game = (window as { __game?: unknown }).__game as { artReady: boolean } | undefined;
      return !game?.artReady;
    });
    const { data } = await sharp(await page.screenshot({ clip, path: shots && loading && !lit.length ? path.join(shots, `${name.replace(/\W+/g, '-')}-behind.png`) : undefined })).greyscale().raw().toBuffer({ resolveWithObject: true });
    lit.push(data.filter((v) => v > 24).length / data.length);
    if (!loading) break;
    free ||= await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button')].some((b) => {
        const r = b.getBoundingClientRect();
        return /^menu/i.test(b.getAttribute('aria-label') ?? b.textContent ?? '') && r.width > 0 && b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }),
    );
    if (Date.now() - from > 90_000) break;
    await page.waitForTimeout(150);
  }
  await picture(page, `${name}-battlefield`);
  const least = Math.min(...lit);
  check(least > 0.1, `${name}: ${((Date.now() - from) / 1000).toFixed(1)} s from the buttons to the battlefield, ${Math.round(least * 100)} % of the middle lit at the least (${lit.slice(-40).map((l) => Math.round(l * 100)).join(' ')})`);
  if (late) check(free, `${name}: the buttons work while the battlefield loads`);
}

/** Shades (of 255) between a still and the live scene: 3 for one just taken, 12 and more for those of before the nations had their own machines. */
const STILL_FAR = 6;
/** The first picture is the one of the live scene. */
async function stills(browser: Browser): Promise<void> {
  const small = (picture: string | Buffer) => sharp(picture).resize(96, 54, { fit: 'fill' }).removeAlpha().greyscale().raw().toBuffer();
  for (const nation of MENU_NATIONS)
    for (const [shape, deviceScaleFactor] of [['wide', 1], ['tall', 2]] as const satisfies readonly (readonly [StillShape, number])[]) {
      const [width, height] = STILL_SIZE[shape];
      const page = await browser.newPage({ viewport: { width: width / deviceScaleFactor, height: height / deviceScaleFactor }, deviceScaleFactor });
      await ignoreHotUpdates(page);
      await page.goto(`${ORIGIN}/menu/scene?nation=${nation}&posed=1`, { waitUntil: 'load', timeout: 60_000 });
      await page.waitForFunction('window.__menuScene', undefined, { timeout: 60_000 });
      const shown = await page.evaluate('window.__menuScene.ready');
      const [still, live] = await Promise.all([small(path.join(ROOT, 'public', stillUrl(nation, shape))), small(await page.screenshot())]);
      const far = Math.sqrt(still.reduce((n, x, i) => n + (x - live[i]) ** 2, 0) / still.length);
      check(shown === 'live' && far < STILL_FAR, `${nation}, ${shape}: the first picture is ${far.toFixed(1)} shades from the live scene${far < STILL_FAR ? '' : ' (npx tsx scripts/menuStills.ts takes it anew)'}`);
      await page.close();
    }
}

/** Two people in one room, at a desk and on a phone, through a relay of its own: both read both names. */
async function online(browser: Browser): Promise<void> {
  const port = await freePort();
  const relay = await startRelay(port);
  try {
    const rooms: readonly (readonly [name: string, settings: Parameters<typeof brief>[2], still: boolean, how?: 'slow' | 'no 3D' | 'no 3D code'])[] = [
      ['online slow', { mapId: 'deu' }, false, 'slow'],
      ['online slow reduced motion', { mapId: 'deu' }, true, 'slow'],
      ['online no 3D', { mapId: 'deu' }, false, 'no 3D'],
      ['online no 3D code', { mapId: 'deu' }, false, 'no 3D code'],
      ['online reduced motion', { mapId: 'deu' }, true],
      ['online', { mapId: 'deu' }, false],
      ['online four nations', { mapId: 'world', aiNations: [{ countryId: 'iran', difficulty: 'easy' }, { countryId: 'russia', difficulty: 'easy' }] }, false],
    ];
    for (const [name, settings, still, how] of rooms) {
      const guests = await Promise.all(
        ([[DESK, 'china', 'RAPTOR-75'], [UPRIGHT, 'usa', 'VECTOR-02']] as const).map(async ([size, nation, callSign]) => {
          const [width, height] = size.split('x').map(Number);
          const context = await browser.newContext({ viewport: { width, height }, reducedMotion: still ? 'reduce' : null, ...(isPhone(size) ? { hasTouch: true, isMobile: true } : {}) });
          await context.addInitScript('globalThis.__name = (f) => f');
          await context.addInitScript((me) => localStorage.setItem('rts.profile.v1', me), JSON.stringify({ v: 1, callSign }));
          const page = await context.newPage();
          page.on('console', (m) => m.type() === 'error' && console.log(`  page ${callSign}: ${m.text().slice(0, 200)}`));
          await ignoreHotUpdates(page);
          if (how === 'no 3D') await (size === DESK ? withoutWebGL2(page) : withoutLand(page));
          if (how === 'no 3D code') await withoutCode(page);
          const line = new Line(callSign, port, 20, 5);
          await line.attach(page);
          return { size, page, line, nation };
        }),
      );
      // Another room is another match: its ticks hash differently.
      hashes.bySeat.clear();
      await brief(guests[0], guests[1], settings, how === 'slow' ? () => Promise.all(guests.map((g) => slowDown(g.page))).then(() => undefined) : undefined);
      // A war with people begins at once: its words give way to the buttons a moment later, loaded or not (useEarthLanding.ts).
      await Promise.all(guests.map(async (g) => {
        await watchLoading(g.page, `loading-${g.size}-${name}`, false);
        await neverBlack(g.page, `loading-${g.size}-${name}`, how === 'slow');
        if (how?.startsWith('no 3D')) check(await g.page.evaluate('window.__game.views.battle === null'), `loading-${g.size}-${name}: the battle is drawn in 2D`);
      }));
      for (const g of guests) {
        const said = await g.page.evaluate(() => sessionStorage.getItem('rts.match') ?? '');
        check(said.includes('RAPTOR-75') && said.includes('VECTOR-02'), `${g.size} ${name}: both names came with the match`);
        await g.page.context().close();
      }
    }
  } catch (e) {
    console.error(relay.log.slice(-8).join('\n'));
    throw e;
  } finally {
    relay.child.kill();
  }
}

const PARTS = { settings, hint, nation, press, sound, stills, loading, online };

async function main(): Promise<void> {
  const only = flag('only')?.split(',');
  const parts = Object.entries(PARTS).filter(([name]) => !only || only.includes(name));
  if (parts.length === 0) throw new Error(`--only is one of ${Object.keys(PARTS).join(', ')}`);
  const release = await acquireLock('shot', (pids) => console.log(`two browsers are running (pids ${pids.join(', ')}); waiting`));
  let browser: Browser | null = null;
  try {
    await ensureServer();
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
    for (const [name, run] of parts) {
      console.log(name);
      await run(browser);
    }
  } finally {
    await browser?.close();
    await release();
  }
  console.log(failures === 0 ? 'menus: all passed' : `menus: ${failures} failed`);
  process.exit(failures > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
