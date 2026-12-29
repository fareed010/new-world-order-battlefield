/** A key stands on one button at a time, the one it presses now: from above Esc is the menu's, on a unit and over the Earth it leads back. */
import { createRequire } from 'node:module';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { HudSnapshot } from '../../game/controller';
import type { ViewControl } from '../../game/viewControl';

let failures = 0;
const check = (ok: unknown, what: string) => {
  if (ok) return;
  failures++;
  console.error(`FAIL: ${what}`);
};

async function main() {
  // The sound button brings its stylesheet along, which Node cannot read; compiled for check:all it is left out anyway.
  createRequire(path.join(__dirname, 'keysOnce.ts')).extensions['.css'] = () => undefined;
  const { default: TopActions } = await import('../TopActions');
  const { default: ViewSwitch } = await import('../ViewSwitch');

  /** The key on each button that shows one: "Menu" -> "Esc". */
  function keys(kind: 'globe' | 'command' | 'third' | 'first', menuOpen: boolean): [string, string][] {
    const view = { kind, pad: false } as NonNullable<HudSnapshot['view']>;
    const hud = { view, menuOpen, crisis: null, diplomacy: null, players: [], canPause: true, paused: false } as unknown as HudSnapshot;
    const none = () => undefined;
    const html = renderToStaticMarkup(createElement(ViewSwitch, { view, menuOpen, views: {} as ViewControl, onDone: none })) + renderToStaticMarkup(createElement(TopActions, { hud, playersOpen: false, onPlayers: none, onPause: none, onMenu: none }));
    return [...html.matchAll(/<button.*?<\/button>/g)].flatMap(([b]) => {
      const key = /<kbd[^>]*>(.*?)<\/kbd>/.exec(b)?.[1];
      return key ? [[b.replace(/<kbd.*?<\/kbd>/g, '').replace(/<[^>]*>/g, '').trim(), key] as [string, string]] : [];
    });
  }

  for (const kind of ['globe', 'command', 'third', 'first'] as const)
    for (const menuOpen of [false, true]) {
      const on = keys(kind, menuOpen);
      const twice = on.filter(([, k], i) => on.findIndex(([, o]) => o === k) !== i);
      check(on.length > 3 && !twice.length, `${kind}${menuOpen ? ', the menu open' : ''}: ${twice.map(([b, k]) => `${k} stands on ${b} and on ${on.find(([, o]) => o === k)![0]}`).join('; ')}`);
      const esc = on.find(([, k]) => k === 'Esc')?.[0];
      // The open menu has a row of its own for it: Back to the battle.
      const want = menuOpen ? undefined : kind === 'command' ? 'Menu' : 'Command';
      check(esc === want, `${kind}${menuOpen ? ', the menu open' : ''}: Esc stands on ${esc}, not on ${want}`);
    }

}

void main().then(() => {
  if (failures) process.exit(1);
  console.log('keysOnce: every key stands on the one button it presses');
});
