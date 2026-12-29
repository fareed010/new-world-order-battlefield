/**
 * The command view without a mouse (controller.ts, viewControl.ts), run by test:relay: a building goes up by key alone,
 * and with a gamepad alone the player selects, sends, attacks, builds and rides, with its buttons named on the screen.
 */
import type { MatchConfig } from '@/shared/types';
import { gridToScreen } from '../iso';
import { aimText } from '../notices';
import { PAD, type PadAction } from '../gamepad';
import type { BattleView } from '../../game3d/BattleView';

const g = globalThis as unknown as Record<string, unknown>;
g.window ??= globalThis;
g.matchMedia = () => ({ matches: false, addEventListener() {} });
g.addEventListener ??= () => {};

let failures = 0;
function check(ok: unknown, what: string): void {
  if (ok) return;
  failures++;
  console.error(`FAIL: ${what}`);
}

async function main(): Promise<void> {
  const { GameController } = await import('../controller');
  const config: MatchConfig = {
    matchId: 'COMMAND-KEYS', matchSeed: 7, tickRateHz: 20, inputDelayTicks: 1, mapId: 'random',
    players: [
      { id: 'me', name: 'Me', slot: 0, countryId: 'usa' },
      { id: 'ai', name: 'AI', slot: 1, countryId: 'russia' },
    ],
  };
  const c = new GameController(config, 'me', []);
  c.setViewSize(1280, 720);
  c.centerOnHome();
  const inner = c as unknown as { onKeyDown(e: unknown): void; currentGhost(): { x: number; y: number; w: number; h: number; ok: boolean } | null; loop: { stepAvailable(n: number): number } };
  const press = (key: string, shiftKey = false) =>
    inner.onKeyDown({ key, code: /^\d$/.test(key) ? `Digit${key}` : key.length === 1 ? `Key${key.toUpperCase()}` : key, repeat: false, shiftKey, target: null, preventDefault() {}, stopPropagation() {} });
  const run = (n: number) => {
    for (let i = 0; i < n; i++) inner.loop.stepAvailable(1);
  };
  run(2);
  const mine = (typeId: string) => c.sim.state.entities.filter((e) => e.ownerId === 'me' && e.typeId === typeId);

  // Z, 1: an outline that can be built on, without a pointer on the map.
  press('z');
  press('1');
  const typeId = c.placingType;
  check(typeId !== null, 'Z, 1 does not place the first building');
  const first = inner.currentGhost();
  check(first?.ok, 'Z, 1 by key shows no outline where the building can stand');

  // Every arrow moves it, the way it points, and back again to the same tile.
  const at = () => {
    const o = inner.currentGhost()!;
    return { ...gridToScreen(c.cam, o.x + o.w / 2, o.y + o.h / 2), gx: o.x, gy: o.y, tile: `${o.x},${o.y}` };
  };
  if (first) {
    const start = at();
    for (const [key, back, axis, sign] of [['ArrowRight', 'ArrowLeft', 'x', 1], ['ArrowUp', 'ArrowDown', 'y', -1]] as const) {
      const from = at();
      press(key);
      const to = at();
      check((to[axis] - from[axis]) * sign > 0, `${key} does not move the outline that way`);
      check(Math.abs(to.gx - from.gx) + Math.abs(to.gy - from.gy) === 1, `${key} moves the outline by more than a tile`);
      press(back);
      check(at().tile === start.tile, `${back} does not undo ${key}`);
    }
    // Far enough and the view goes along.
    for (let i = 0; i < 40; i++) press('ArrowLeft');
    const far = at();
    check(far.x > 0 && far.x < 1280 && far.y > 0 && far.y < 720, `the outline leaves the picture (${Math.round(far.x)}, ${Math.round(far.y)})`);
    for (let i = 0; i < 40; i++) press('ArrowRight');
  }
  press('Escape');
  check(c.placingType === null, 'Esc does not put the building away');

  // Enter builds it at the outline. A card chosen with Tab and Enter gives the keys to the battlefield, or Enter would press the card again.
  let focused = 0;
  (c as unknown as { canvas: unknown }).canvas = { focus: () => void focused++, style: {} };
  press('1');
  check(focused === 1, 'after a card is chosen the keys stay on the card');
  (c as unknown as { canvas: unknown }).canvas = null;
  const spot = inner.currentGhost();
  press('Enter');
  run(4);
  check(typeId && mine(typeId).length === 1 && c.placingType === null, 'Enter does not build at the outline');
  check(spot && typeId && Math.abs(mine(typeId)[0]?.x / 256 - (spot.x + spot.w / 2)) <= spot.w, 'Enter builds somewhere else than the outline');

  const text = aimText({ ...c.buildHudSnapshot(), placing: 'power_plant' as never }, false) ?? '';
  check(/Enter/.test(text) && /arrow/i.test(text), `the notice does not name the keys: ${text}`);

  // Esc undoes one thing at a time; with nothing left it opens the menu.
  const menu = () => c.buildHudSnapshot().menuOpen;
  press('Escape');
  c.selectArmy(true);
  press('Escape');
  check(!c.selection.size && !menu(), 'Esc with units selected does more or less than let them go');
  press('Escape');
  check(menu(), 'Esc with nothing left to cancel does not open the menu');

  // Behind the open menu no key gives an order, and P goes back to the battle. The page pauses it while the menu is up.
  c.togglePause(true);
  for (const key of ['q', 'v', 'e', 'o', 'z', '1']) press(key);
  check(!c.selection.size && !c.buildHudSnapshot().deck.armed && c.isPaused && menu(), 'a key gives an order behind the menu');
  press('p');
  check(!c.isPaused && !menu(), 'P in the menu does not go back to the battle');
  c.toggleMenu(true);
  press('?');
  check(c.buildHudSnapshot().controlsOpen, '? in the menu does not open the controls');
  c.toggleControls(false);
  c.toggleMenu(false);

  // Online nothing can be paused: P says so and leaves the menu alone.
  {
    const online = new GameController({ ...config, matchId: 'COMMAND-KEYS-ONLINE' }, 'me');
    online.toggleMenu(true);
    for (const key of ['q', 'p']) (online as unknown as typeof inner).onKeyDown({ key, code: `Key${key.toUpperCase()}`, target: null, preventDefault() {} });
    const hud = online.buildHudSnapshot();
    check(hud.menuOpen && !hud.paused && !online.selection.size && /cannot be paused/.test(JSON.stringify(hud)), 'online, a key gives an order behind the menu, or P shuts it or says nothing');
    online.dispose();
  }

  // The same with a gamepad. The 3D view here only says where the camera hangs.
  const { views } = c;
  views.battle = { view: { mode: 'command', followId: null, lookYaw: 0, lookPitch: 0, sight: 0 }, overGlobe: false, flying: false, globeZoom: () => 0.01, snap() {}, groundAhead: () => 2, heightAt: () => 0, unitSize: () => null, roofOf: () => 1, hasTurret: () => true, cabinOf: () => false, motionOf: () => 'wheeled', toScreen: () => ({ x: 0, y: 0 }), toGrid: () => ({ x: 0, y: 0 }), pxPerTile: () => 40, aim: { x: 0, y: 0, z: 0 }, eye: { x: 0, y: 5, z: 0 }, look: { x: 1, y: 0, z: 0 } } as unknown as BattleView;
  const pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  g.document ??= { hasFocus: () => true, documentElement: { dataset: {} } };
  Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => [pad] });
  const frame = () => views.frame(performance.now(), 16, 1);
  const tap = (a: PadAction) => {
    for (const on of [true, false]) {
      pad.buttons[PAD[a].button] = { pressed: on, value: on ? 1 : 0 };
      frame();
    }
  };
  const pointed = () => ({ x: c.cam.viewW / 2, y: c.cam.viewH / 2 });

  // While the camera flies the last press counts, by key, by gamepad and by the buttons (hud/ViewSwitch.tsx goes by the same `bound`).
  {
    const where = (): string => {
      const real = performance.now;
      const end = real.call(performance) + 60_000;
      performance.now = () => end;
      try {
        views.frame(end, 16, 1);
      } finally {
        performance.now = real;
      }
      return c.cam.zoom < 0.1 ? 'globe' : 'command';
    };
    check(where() === 'command' && views.bound === 'command', 'setup: over the battlefield');
    press('o');
    check(views.bound === 'globe' && views.kind === 'command', 'on the way up the camera is not bound for the globe');
    press('o');
    check(views.bound === 'command' && where() === 'command', 'O twice in quick order ends on the globe');
    press('o');
    press('Escape');
    check(where() === 'command' && !c.buildHudSnapshot().menuOpen, 'Esc on the way up does not lead back, or opens the menu');
    press('o');
    check(where() === 'globe', 'O does not lead to the globe');
    (views.battle as { overGlobe: boolean }).overGlobe = true;
    press('o');
    check(views.bound === 'command', 'O over the globe does not lead down');
    press('o');
    check(views.bound === 'globe' && where() === 'globe', 'O on the way down does not lead up again');
    press('Escape');
    press('Escape');
    check(views.bound === 'command' && !c.buildHudSnapshot().menuOpen, 'a second Esc on the way down leads up again, or opens the menu');
    (views.battle as { overGlobe: boolean }).overGlobe = false;
    where();
  }

  pad.axes[0] = 1;
  const before = c.cam.x;
  for (let i = 0; i < 10; i++) frame();
  pad.axes[0] = 0;
  check(c.cam.x > before && views.onPad, 'the left stick does not move the map');

  const man = c.sim.state.entities.find((e) => e.ownerId === 'me' && e.kind === 'unit' && !!c.sim.getUnitDef(e)?.weapon)!;
  c.centerOnTile(man.x / 256, man.y / 256);
  tap('ability');
  check(c.selection.size === 1, 'A on a unit does not select it');
  c.cam.y += 60;
  const picked = c.sim.getEntity([...c.selection][0]);
  tap('ability');
  run(4);
  check(picked && picked.order !== 'idle', `A on the ground does not send the unit (${picked?.order})`);
  tap('command');
  check(c.selection.size === 0, 'B does not let go of the selection');
  tap('next');
  check(c.selection.size > 1, 'X does not take the army');

  const stood = mine('power_plant').length;
  tap('build');
  check(c.buildHudSnapshot().deck.armed, 'D-pad left does not open the build cards');
  c.setDeckTab('structures');
  tap('ability');
  check(c.placingType === 'power_plant', `A on the first card places ${c.placingType}`);
  const under = inner.currentGhost();
  const middle = under && gridToScreen(c.cam, under.x + under.w / 2, under.y + under.h / 2);
  check(under?.ok && middle && Math.hypot(middle.x - pointed().x, middle.y - pointed().y) < 80, 'the outline is not where the gamepad points, on ground that can be built on');
  tap('ability');
  run(4);
  check(mine('power_plant').length === stood + 1 && c.placingType === null, 'A does not build at the outline');
  tap('build');
  tap('command');
  check(!c.buildHudSnapshot().deck.armed, 'B does not close the build cards');

  // Start opens the menu and shuts it again, also on a unit, but not under another dialog.
  for (const where of ['over the battlefield', 'on a unit']) {
    if (where === 'on a unit') tap('view');
    tap('menu');
    check(menu(), `Start does not open the menu ${where}`);
    // The page lets nothing else through while it is up.
    views.suspend(true);
    const { size } = c.selection;
    tap('command');
    check(c.selection.size === size && (where !== 'on a unit' || views.pilot), `B in the menu also acts ${where}`);
    tap('menu');
    check(!menu(), `Start does not shut the menu ${where}`);
    tap('menu');
    check(!menu(), 'Start opens the menu under a dialog');
    views.suspend(false);
    frame();
  }
  // Paused with P, Start goes on, as the bar on the screen says; the next one is the menu again.
  press('p');
  tap('menu');
  check(!c.isPaused && !menu(), 'Start does not end a pause that P made');
  tap('menu');
  check(menu(), 'Start does not open the menu after it ended a pause');
  tap('menu');
  tap('command');
  check(!views.pilot, 'B does not leave the unit');
  press('p');
  tap('attack');
  tap('attack');
  check(/press Start/.test(c.buildHudSnapshot().roleHint ?? ''), `an order in a pause does not name Start: ${c.buildHudSnapshot().roleHint}`);
  tap('menu');
  press('Escape');
  press('Escape');
  check(!menu(), 'Esc right after a unit was left opens the menu');
  await new Promise((r) => setTimeout(r, 700));
  press('Escape');
  check(menu(), 'Esc some time after a unit was left does not open the menu');
  tap('menu');
  const buttons = Object.values(PAD).map((b) => b.button);
  check(new Set(buttons).size === buttons.length, 'two things lie on one button of the gamepad');

  const said = aimText({ ...c.buildHudSnapshot(), placing: 'power_plant' as never }, false) ?? '';
  check(/\bA builds/.test(said) && !/click|Esc/.test(said), `the notice names no button of the gamepad: ${said}`);
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { FirstRide } = await import('../../hud/RideOrders');
  const { OnGamepad } = await import('../../hud/ui');
  for (const on of [false, true]) {
    const html = renderToStaticMarkup(createElement(OnGamepad, { value: on }, createElement(FirstRide, { ask: 'Drive the Tank', views, narrow: false, onDone() {} })));
    check(html.includes(`>${on ? 'Y' : 'V'}</kbd>`) && html.includes(`${on ? 'B' : 'Esc'} brings you back`), `the offer to drive names the wrong keys ${on ? 'on a gamepad' : 'on a keyboard'}`);
  }

  // In 2D too, or the choice of 2D could not be taken back; but not under another dialog.
  views.unmount();
  tap('menu');
  check(menu(), 'Start does not open the menu in 2D');
  views.suspend(true);
  tap('menu');
  check(!menu(), 'Start does not shut the menu in 2D');
  tap('menu');
  check(!menu(), 'Start opens the menu under a dialog in 2D');
  views.suspend(false);

  if (failures) process.exit(1);
  console.log('command keys check passed (a building placed by key; a gamepad selects, sends, builds, and is told its buttons)');
  process.exit(0);
}
void main();
