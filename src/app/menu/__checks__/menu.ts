/**
 * The main menu's pure parts, run by `npm run test:relay`: which item the arrow keys and the gamepad go to, what a gamepad's
 * state means, which addresses open a panel, and what the boot script finds before the first paint.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { PROFILE_KEY } from '@/lib/profile';
import { MENU_BOOT_SCRIPT, stillOf } from '../boot';
import { sceneForm, sceneUse, type Machine } from '../form';
import { panelOf } from '../panels';
import { Beat } from '../scene/beat';
import { MENU_NATIONS } from '../scene/posters';
import { TALL_MEDIA, stillUrl } from '../scene/stills';
import { nearest, placeOf, readPad, type Box, type Direction } from '../steer';

let failures = 0;
let passed = 0;
function eq(got: unknown, want: unknown, what: string): void {
  if (JSON.stringify(got) === JSON.stringify(want)) return void passed++;
  failures++;
  console.error(`  FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height });

// The menu as it stands at 1440x810, and the mission card at the right.
const screen: Record<string, Box> = {
  play: box(72, 305, 380, 158),
  campaign: box(72, 478, 182, 44),
  multiplayer: box(72, 522, 181, 44),
  settings: box(72, 698, 135, 44),
  rematch: box(782, 696, 280, 46),
  daily: box(1070, 696, 298, 46),
  launch: box(1101, 640, 110, 44),
  customise: box(1219, 640, 130, 44),
  plate: box(1136, 40, 200, 56),
};
const go = (from: string, dir: Direction): string | null => {
  const names = Object.keys(screen).filter((n) => n !== from);
  return names[nearest(screen[from], names.map((n) => screen[n]), dir)] ?? null;
};
eq(go('play', 'down'), 'campaign', 'down from PLAY');
eq(go('campaign', 'up'), 'play', 'up from CAMPAIGN');
eq(go('campaign', 'down'), 'multiplayer', 'down from CAMPAIGN');
eq(go('settings', 'right'), 'rematch', 'right from SETTINGS reaches what can be continued');
eq(go('rematch', 'right'), 'daily', 'and then the daily operation');
eq(go('launch', 'right'), 'customise', 'right along the mission');
eq(go('customise', 'left'), 'launch', 'and back');
eq(go('daily', 'up'), 'launch', 'up into the operation');
eq(go('rematch', 'left'), 'settings', 'left to the menu');
eq(go('settings', 'down'), null, 'nothing below the last word');

// The battle's menu at 1280x720: the buttons of two of its rows stand at the right.
const line = (top: number): Box => box(979, top, 278, 36);
const control = (at: Box, row?: Box) => ({ closest: (q: string) => (row && q.includes('[data-row]') ? { getBoundingClientRect: () => row } : null), getBoundingClientRect: () => at }) as unknown as Element;
const rows: Record<string, Element> = {
  auto: control(box(979, 293, 53, 36)),
  windowed: control(box(1163, 335, 46, 36), line(335)),
  whole: control(box(1211, 335, 46, 36), line(335)),
  slower: control(box(1125, 381, 34, 36), line(381)),
  leave: control(line(473)),
};
const along = (from: string, dir: Direction): string | null => {
  const names = Object.keys(rows).filter((n) => n !== from);
  return names[nearest(placeOf(rows[from], dir), names.map((n) => placeOf(rows[n], dir)), dir)] ?? null;
};
eq([along('auto', 'down'), along('windowed', 'down'), along('slower', 'down')], ['windowed', 'slower', 'leave'], "Down goes through every row of the battle's menu");
eq([along('leave', 'up'), along('slower', 'up'), along('whole', 'up')], ['slower', 'windowed', 'auto'], 'and Up goes back through them');
eq([along('windowed', 'right'), along('whole', 'left')], ['whole', 'windowed'], 'left and right stay within a row');

const pad = (pressed: number[], axes = [0, 0]) => readPad({ axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) })) });
eq(pad([]), { direction: null, confirm: false, back: false }, 'a gamepad at rest');
eq(pad([13]).direction, 'down', 'the directional pad');
eq(pad([], [0.3, -0.9]).direction, 'up', 'the stick, held a little askew');
eq(pad([], [0.2, 0.2]).direction, null, 'a stick that does not quite rest');
eq([pad([0]).confirm, pad([9]).confirm, pad([1]).back], [true, true, true], 'A and Start confirm, B goes back');
const inBattle = (pressed: number) => readPad({ axes: [0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === pressed })) }, false).confirm;
eq([inBattle(0), inBattle(9)], [true, false], "in the battle's menu Start shuts it and presses nothing");

eq(['#crisis', '#campaign', '#battlefield', '#join', ''].map(panelOf), ['crisis', 'campaign', 'battlefield', null, null], 'addresses that open a panel');

const on = (what: string | null) => ({ closest: (q: string) => (what !== null && q.split(', ').includes(what) ? {} : null) });
type Press = { type: string; key?: string; ctrlKey?: boolean; target?: unknown };
/** `press`: what the player does before React runs, one after the other; `stage`: what the page shows then. */
function boot(stored: Record<string, string>, hash = '', { pathname = '/profile', tall = false, press = [] as Press[], stage = 'boot' } = {}) {
  const style: Record<string, string> = {};
  const dataset: Record<string, string> = {};
  const link: { href: string | null } = { href: null };
  let fetched: string | null = null;
  const heard: Record<string, (e: Press) => void> = {};
  vm.runInNewContext(MENU_BOOT_SCRIPT, {
    localStorage: { getItem: (k: string) => stored[k] ?? null },
    location: { hash, pathname },
    matchMedia: (q: string) => ({ matches: q === TALL_MEDIA && tall }),
    addEventListener: (type: string, f: (e: Press) => void) => (heard[type] = f),
    document: { querySelector: (q: string) => (q.includes(`"${stage}"`) ? {} : null), createElement: () => link, head: { append: () => (fetched = link.href) }, documentElement: { dataset, style: { setProperty: (k: string, v: string) => (style[k] = v) } } },
  });
  for (const p of press) heard[p.type]?.({ target: on(null), ...p });
  if (press.length) return { pressed: dataset.menuPressed ?? null };
  return { seen: 'menuSeen' in dataset, wide: style['--still-wide'] ?? null, fetched };
}
const early = (press: Press | Press[], stored = {}, stage = 'boot') => boot(stored, '', { press: [press].flat(), stage }).pressed;
eq(early({ type: 'keydown', key: 'Enter' }), 'sound', 'a key pressed before the page listens still starts the menu');
eq(early({ type: 'click', target: on('.menu-start') }), 'sound', 'and so does a tap on the title');
const quiet = on('[data-quiet]');
eq(early({ type: 'click', target: quiet }), 'quiet', 'an early click on "Start without sound" starts it, without sound');
eq(early({ type: 'keydown', key: 'Enter', target: quiet }), 'quiet', 'and so does Enter on it');
eq([early([{ type: 'click', target: quiet }, { type: 'keydown', key: 'a' }]), early([{ type: 'keydown', key: 'a' }, { type: 'click', target: quiet }])], ['quiet', 'quiet'], 'whoever asked for no sound gets none, whatever else he presses');
eq([early({ type: 'keydown', key: 'Tab' }), early({ type: 'keydown', key: 'r', ctrlKey: true }), early({ type: 'click', target: on(null) })], [null, null, null], 'Tab, a shortcut and a click beside it do not');
eq([early({ type: 'keydown', key: 'a' }, {}, 'title'), early({ type: 'keydown', key: 'a' }, { 'rts.menu.seen': 'true' })], [null, null], 'nothing is kept once the page listens, nor where there is no title');

/** The menu's words before React runs: which one is lit, and which one is kept, after these presses. */
function onMenu(stored: Record<string, string>, ...press: ((word: (id: string) => unknown) => Press)[]) {
  const heard: Record<string, (e: Press & { preventDefault: () => void }) => void> = {};
  const dataset: Record<string, string> = {};
  const words = ['crisis', 'play', 'campaign'].map((id) => {
    const word = { lit: id === 'crisis' ? 'true' : 'false', dataset: { item: id }, setAttribute: (_: string, v: string) => (word.lit = v), focus() {}, closest: (q: string): unknown => (/^button|, button/.test(q) ? word : null) };
    return word;
  });
  vm.runInNewContext(MENU_BOOT_SCRIPT, {
    localStorage: { getItem: (k: string) => stored[k] ?? null },
    location: { hash: '', pathname: '/profile' },
    matchMedia: () => ({ matches: false }),
    addEventListener: (type: string, f: (typeof heard)[string]) => (heard[type] = f),
    document: { querySelector: (q: string) => (q.startsWith('button[') ? words.find((w) => w.lit === 'true') : {}), querySelectorAll: () => words, documentElement: { dataset, style: { setProperty() {} } } },
  });
  for (const p of press) {
    const e = p((id) => words.find((w) => w.dataset.item === id));
    heard[e.type]?.({ target: on(null), preventDefault() {}, ...e });
  }
  return [dataset.menuItem ?? null, words.filter((w) => w.lit === 'true').map((w) => w.dataset.item).join()];
}
const back = { 'rts.menu.seen': 'true' };
eq(onMenu(back, (word) => ({ type: 'click', target: word('play') })), ['play', 'play'], 'an early click on Quick battle is kept and lit');
eq(onMenu(back, () => ({ type: 'keydown', key: 'Enter' })), ['crisis', 'crisis'], 'Enter confirms the word that is lit');
eq(onMenu(back, (word) => ({ type: 'click', target: word('play') }), (word) => ({ type: 'click', target: word('campaign') })), ['campaign', 'campaign'], 'the last press counts');
eq(onMenu(back, () => ({ type: 'keydown', key: 'ArrowDown' }), () => ({ type: 'click' }), () => ({ type: 'keydown', key: 'Enter', ctrlKey: true })), [null, 'crisis'], 'other keys, a click beside the words and a shortcut keep nothing');
eq(onMenu({}, (word) => ({ type: 'click', target: word('play') }))[0], null, 'behind the title no word is pressed');
eq(boot({}), { seen: false, wide: null, fetched: null }, 'a first visit gets the title moment');
eq(boot({}, '#campaign').seen, true, 'a link to a panel does not');
eq(boot({}, '#join').seen, false, 'any other hash does');
eq(boot({ 'rts.menu.seen': 'true', [PROFILE_KEY]: '{"favouriteNation":"iran"}' }), { seen: true, wide: 'url(/menu/iran-wide.webp)', fetched: null }, 'a later visit gets the menu and its nation');
eq(boot({ [PROFILE_KEY]: '{"favouriteNation":"x)"}' }).wide, null, 'an unknown nation is never put into an address');
eq(boot({ [PROFILE_KEY]: '{broken' }), { seen: false, wide: null, fetched: null }, 'a broken profile breaks nothing');

eq(boot({ [PROFILE_KEY]: '{"favouriteNation":"iran"}' }, '', { pathname: '/', tall: true }).fetched, '/menu/iran-tall.webp', 'the front page fetches its picture ahead');
eq(boot({}, '', { pathname: '/' }).fetched, '/menu/usa-wide.webp', 'the first nation without a profile');

// The script and the stylesheet spell the stills' addresses out: the same ones as the scene's, and the files are there.
for (const n of MENU_NATIONS) {
  eq(boot({ [PROFILE_KEY]: JSON.stringify({ favouriteNation: n }) }).wide, stillOf(n, 'wide'), `${n}: the boot script's picture`);
  for (const shape of ['wide', 'tall'] as const) eq(existsSync(path.join('public', stillUrl(n, shape))), true, `${n}: ${shape} still`);
}
const css = readFileSync(path.join(__dirname, '../menu.css'), 'utf8');
eq(css.includes(`@media ${TALL_MEDIA}`), true, 'the tall still takes over where the scene composes tall');

const phone: Machine = { touch: true, cores: 8, memoryGb: 8, slow: false };
const formOf = (choice: Parameters<typeof sceneForm>[0], changes: Partial<Machine> = {}) => sceneForm(choice, { ...phone, ...changes });
eq(formOf('auto'), 'light', 'a good phone has the scene live in its light form');
eq(formOf('auto', { touch: false, memoryGb: undefined, cores: 4 }), 'full', 'a desktop has it in full');
eq([formOf('auto', { memoryGb: undefined, cores: 6 }), formOf('auto', { memoryGb: undefined, cores: 2 })], ['light', null], 'without word of the memory the cores decide');
eq([{ memoryGb: 2 }, { cores: 4 }, { cores: undefined, memoryGb: undefined }, { network: '3g' }, { saveData: true }, { slow: true }].map((c) => formOf('auto', c)), [null, null, null, null, null, null], 'a small, old, metered or slow phone keeps the still');
eq([formOf('high'), formOf('medium'), formOf('low'), formOf('2d')], ['full', null, null, null], 'a choice of graphics is kept');

eq(['/', '/settings', '/profile', '/matches', '/play', '/join/ABCDE', '/lobby', '/play/ABCDE', '/skirmish'].map((at) => sceneUse(at, null)), ['live', 'beside', 'beside', 'beside', 'beside', 'covered', 'covered', 'covered', 'earth'], 'only the menu itself has the whole scene, and an invitation none of its own');

/** A screen of `hz` before a graphics chip that needs `ms` for a picture: what is drawn in `seconds`, and the share that came late for its rate. */
function watch(beat: Beat, hz: number, ms: (atMs: number) => number, seconds: number, from = 0): { fps: number; late: number } {
  let [drawn, late, free, last] = [0, 0, 0, -1];
  for (let i = 0; i < seconds * hz; i++) {
    const now = from + (i * 1000) / hz;
    // The browser holds one picture back at most.
    if (free > now + 1000 / hz || !beat.due(now)) continue;
    free = Math.max(free, now) + ms(now);
    if (last >= 0 && now - last > 1400 / beat.fps) late++;
    last = now;
    drawn++;
    beat.drawn(now, true);
  }
  return { fps: Math.round(drawn / seconds), late: late / drawn };
}
const seen = (beat: Beat, ms: number, hz = 60) => {
  watch(beat, hz, () => ms, 40);
  const { fps, late } = watch(beat, hz, () => ms, 60, 40_000);
  return [fps, late < 0.02];
};
eq([seen(new Beat(), 8), seen(new Beat(), 8, 120)], [[60, true], [60, true]], 'a quick machine draws the scene 60 times a second, whatever the screen');
eq([seen(new Beat(), 22), seen(new Beat(), 19), seen(new Beat(), 22, 120)], [[30, true], [30, true], [30, true]], 'one that misses 60 draws an even 30, not 45 by fits');
const busy = new Beat();
eq([watch(busy, 60, () => 24, 10).fps < 50, watch(busy, 60, () => 8, 60, 10_000).fps > 45, busy.fps], [true, true, 60], 'one that was only busy at the start gets its 60 back');
const beside = new Beat();
beside.aside = true;
eq(seen(beside, 8), [20, true], 'beside a page a third of it does');
beside.aside = false;
eq(beside.fps, 60, 'and back on the menu all of it');
eq(seen(new Beat(30), 8), [30, true], 'a phone never draws more than 30');

console.log(`menu: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
