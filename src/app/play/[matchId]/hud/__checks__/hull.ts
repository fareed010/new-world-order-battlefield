/**
 * One hull has one colour (game/colors.ts hpCondition), run by test:relay: the tiles of what is selected, the choice
 * after a loss and the ridden unit's own figures say the same as the bar over the unit.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { hpColor } from '../../game/colors';
import { hullColor } from '../../game/driveHud';
import { HOSTILE, READY, WARN } from '../../game/hudInk';
import SelectionTiles from '../SelectionTiles';

const TONE: Readonly<Record<string, { css: string; ink: string }>> = {
  '#4ade80': { css: '--ok', ink: READY },
  '#facc15': { css: '--warn', ink: WARN },
  '#ef4444': { css: '--err', ink: HOSTILE },
};

let failures = 0;
const check = (ok: boolean, what: string) => {
  if (ok) return;
  failures++;
  console.error(`FAIL: ${what}`);
};
for (let percent = 5; percent <= 100; percent += 5) {
  const share = percent / 100;
  const bar = TONE[hpColor(share)];
  const type = { id: 'heavy_tank', icon: 'heavy_tank', own: null, name: 'Main Tank', count: 2, hurt: 0, share };
  for (const types of [[type], [type, { ...type, id: 'rifleman' }]]) {
    const html = renderToStaticMarkup(createElement(SelectionTiles, { sel: { types, label: '', rank: 0, rankName: null } as never, onKeep() {} }));
    const other = Object.values(TONE).filter((t) => t !== bar && html.includes(`var(${t.css})`));
    check(html.includes(`var(${bar.css})`) && !other.length, `at ${percent}% the bar over the unit says ${bar.css} and its tile ${other.map((t) => t.css).join() || 'nothing'}`);
  }
  check(hullColor(share) === bar.ink, `at ${percent}% the bar over the unit says ${bar.css} and the ridden unit's figures something else`);
}
if (failures) process.exit(1);
console.log('hull check passed (one colour for one hull, 5 % to 100 %)');
