/**
 * The main menu's pure parts, run by `npm run test:relay`: which item the arrow keys and the gamepad go to, what a gamepad's
 * state means, which addresses open a panel, and what the boot script finds before the first paint.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { PROFILE_KEY } from '@/lib/profile';
import { MENU_BOOT_SCRIPT, stillOf } from '../boot';
import { panelOf } from '../panels';
import { MENU_NATIONS } from '../scene/posters';
import { TALL_MEDIA, stillUrl } from '../scene/stills';
import { nearest, readPad, type Box, type Direction } from '../steer';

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
  rematch: box(1028, 506, 340, 46),
  launch: box(1051, 686, 119, 44),
  customise: box(1186, 686, 66, 44),
  plate: box(1136, 40, 200, 56),
};
const go = (from: string, dir: Direction): string | null => {
  const names = Object.keys(screen).filter((n) => n !== from);
  return names[nearest(screen[from], names.map((n) => screen[n]), dir)] ?? null;
};
eq(go('play', 'down'), 'campaign', 'down from PLAY');
eq(go('campaign', 'up'), 'play', 'up from CAMPAIGN');
eq(go('campaign', 'down'), 'multiplayer', 'down from CAMPAIGN');
eq(go('settings', 'right'), 'launch', 'right from SETTINGS reaches the mission');
eq(go('launch', 'right'), 'customise', 'right along the mission');
eq(go('customise', 'left'), 'launch', 'and back');
eq(go('launch', 'up'), 'rematch', 'up to what can be continued');
eq(go('launch', 'left'), 'settings', 'left to the menu');
eq(go('settings', 'down'), null, 'nothing below the last word');

const pad = (pressed: number[], axes = [0, 0]) => readPad({ axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) })) });
eq(pad([]), { direction: null, confirm: false, back: false }, 'a gamepad at rest');
eq(pad([13]).direction, 'down', 'the directional pad');
eq(pad([], [0.3, -0.9]).direction, 'up', 'the stick, held a little askew');
eq(pad([], [0.2, 0.2]).direction, null, 'a stick that does not quite rest');
eq([pad([0]).confirm, pad([9]).confirm, pad([1]).back], [true, true, true], 'A and Start confirm, B goes back');

eq(['#campaign', '#battlefield', '#join', ''].map(panelOf), ['campaign', 'battlefield', null, null], 'addresses that open a panel');

function boot(stored: Record<string, string>, hash = '') {
  const style: Record<string, string> = {};
  const dataset: Record<string, string> = {};
  vm.runInNewContext(MENU_BOOT_SCRIPT, {
    localStorage: { getItem: (k: string) => stored[k] ?? null },
    location: { hash },
    document: { documentElement: { dataset, style: { setProperty: (k: string, v: string) => (style[k] = v) } } },
  });
  return { seen: 'menuSeen' in dataset, wide: style['--still-wide'] ?? null };
}
eq(boot({}), { seen: false, wide: null }, 'a first visit gets the title moment');
eq(boot({}, '#campaign').seen, true, 'a link to a panel does not');
eq(boot({}, '#join').seen, false, 'any other hash does');
eq(boot({ 'rts.menu.seen': 'true', [PROFILE_KEY]: '{"favouriteNation":"iran"}' }), { seen: true, wide: 'url(/menu/iran-wide.webp)' }, 'a later visit gets the menu and its nation');
eq(boot({ [PROFILE_KEY]: '{"favouriteNation":"x)"}' }).wide, null, 'an unknown nation is never put into an address');
eq(boot({ [PROFILE_KEY]: '{broken' }), { seen: false, wide: null }, 'a broken profile breaks nothing');

// The script and the stylesheet spell the stills' addresses out: the same ones as the scene's, and the files are there.
for (const n of MENU_NATIONS) {
  eq(boot({ [PROFILE_KEY]: JSON.stringify({ favouriteNation: n }) }).wide, stillOf(n, 'wide'), `${n}: the boot script's picture`);
  for (const shape of ['wide', 'tall'] as const) eq(existsSync(path.join('public', stillUrl(n, shape))), true, `${n}: ${shape} still`);
}
const css = readFileSync(path.join(__dirname, '../menu.css'), 'utf8');
eq(css.includes(`@media ${TALL_MEDIA}`), true, 'the tall still takes over where the scene composes tall');

console.log(`menu: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
