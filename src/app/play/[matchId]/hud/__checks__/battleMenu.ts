/**
 * The menu of a running battle (npm run test:relay): the look speed is set in it, step by step, and only where a view turns; it
 * scrolls wherever it is higher than the screen, and Down goes through all its rows. In a browser: `small` of test:corners.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as look from '@/lib/lookSettings';

let failures = 0;
const check = (ok: boolean, what: string) => {
  if (ok) return;
  failures++;
  console.error(`  FAIL ${what}`);
};

async function main() {
  // The sound button brings its stylesheet along, which Node cannot read; compiled for check:all it is left out anyway.
  createRequire(path.join(__dirname, 'battleMenu.ts')).extensions['.css'] = () => undefined;
  const { default: BattleMenu } = await import('../BattleMenu');
  type Hud = ComponentProps<typeof BattleMenu>['hud'];
  const none = () => undefined;
  const menu = (view: unknown) => renderToStaticMarkup(createElement(BattleMenu, { hud: { view, canPause: true, speedPct: 100 } as unknown as Hud, compact: false, onControls: none, onLeave: none, leaveLabel: 'Leave battle', onClose: none }));

  const html = menu({ kind: 'third', pad: false });
  check(/>Look speed</.test(html) && />100%</.test(html), 'the menu does not show the look speed');
  check(/aria-label="Look slower"/.test(html) && /aria-label="Look faster"/.test(html), 'the menu cannot change the look speed');
  check(!/>Look speed</.test(menu(null)), 'the 2D battlefield has no view to turn, but its menu has a look speed');

  const classes = /aria-label="Menu" class="([^"]*)"/.exec(html)?.[1].split(' ') ?? [];
  check(classes.includes('overflow-y-auto') && classes.some((c) => c.startsWith('max-h-')), 'the menu does not scroll on every screen that is too low for it');
  const rows = [...html.matchAll(/<div ([^>]*)class="[^"]*\bitems-center\b[^"]*"[^>]*><span [^>]*\bid="([^"]+)-label"/g)];
  check(rows.length >= 3, `only ${rows.length} rows with their buttons at the right were found`);
  for (const [, attributes, name] of rows) check(/\bdata-row\b/.test(attributes), `the row "${name}" has no data-row: Down goes past it (menu/steer.ts, placeOf)`);

  if (typeof look.lookSpeedBy === 'function') {
    const walk: look.LookSpeed[] = [look.LOOK_SPEEDS[0]];
    for (let i = 0; i < 20; i++) walk.push(look.lookSpeedBy(1, walk[walk.length - 1]));
    check(look.LOOK_SPEEDS.every((v) => walk.includes(v)), `the steps up miss a speed: ${[...new Set(walk)].join()}`);
    check(look.lookSpeedBy(1, 300) === 300 && look.lookSpeedBy(-1, 25) === 25 && look.lookSpeedBy(-1, 100) === 75, 'a step down, or past an end, is wrong');
  } else check(false, 'there is no step from one look speed to the next');

  console.log(`battleMenu: ${failures} failed`);
  process.exit(failures ? 1 : 0);
}
void main();
