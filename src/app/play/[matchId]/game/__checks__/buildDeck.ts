/**
 * The desktop match HUD's pure parts, run by `npm run test:relay`: which card is on which tab, the deck
 * and number keys, the camera insets, and the breakpoint shared by hudLayout.ts and globals.css.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GLYPH_SHAPES } from '@/app/components/icons/glyphs';
import { hasHardwareIcon } from '@/app/components/icons/HardwareIcon';
import { BASE_STRUCTURES } from '@/config/structures';
import { BASE_UNITS } from '@/config/units';
import { PLAYABLE_COUNTRY_IDS, type PlayableCountryId } from '@/config/countries';
import type { Entity } from '@/engine/types';
import { ownEntities } from '../known';
import { DECK_MAX_CARDS, DECK_TABS, cardUsable, deckCards, deckTabOf, missingStructure, moveCursor, nextDeckTab, tabWork } from '../buildDeck';
import { clampCamera, clearRect, focusOffset, gridToScreen, gridToWorld, type Camera } from '../iso';
import { pingEdgeArrow } from '../hudText';
import { HUD_INSETS, NARROW_QUERY, PHONE_INSETS, PHONE_SIDEWAYS_INSETS } from '../../hud/hudLayout';
import PowerRail from '../../hud/PowerRail';

const g = globalThis as unknown as Record<string, unknown>;
g.window ??= globalThis;
g.addEventListener ??= () => {};

let passed = 0;
let failed = 0;
function check(ok: unknown, name: string): void {
  if (ok) passed++;
  else {
    failed++;
    console.error(`  FAIL ${name}`);
  }
}

async function main() {
  const { GameController } = await import('../controller');
  const newSkirmish = (countryId: PlayableCountryId) =>
    new GameController(
      {
        matchId: `SKIRMISH-DECK-${countryId}`,
        matchSeed: 7,
        tickRateHz: 20,
        inputDelayTicks: 3,
        mapId: 'random',
        players: [
          { id: 'me', name: 'Me', slot: 0, countryId },
          { id: 'ai', name: 'AI', slot: 1, countryId: 'russia' },
        ],
      },
      'me',
      [{ playerId: 'ai', difficulty: 'easy' }],
    );
type Internals = { onKeyDown(ev: unknown): void };
const press = (ctrl: unknown, key: string, code: string, mods: Record<string, boolean> = {}) =>
  (ctrl as Internals).onKeyDown({ key, code, target: null, repeat: false, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, timeStamp: 1, preventDefault() {}, ...mods });

for (const id of PLAYABLE_COUNTRY_IDS) {
  const ctrl = newSkirmish(id);
  const hud = ctrl.buildHudSnapshot();
  const all = DECK_TABS.flatMap((t) => deckCards(hud, t.id).map((x) => x.item.id));
  const source = [...hud.structures.map((s) => s.id), ...hud.unitGroups.flatMap((g) => g.units.map((u) => u.id))];
  check(all.length === source.length && new Set(all).size === source.length, `${id}: every buildable thing is on exactly one deck tab`);
  for (const t of DECK_TABS) {
    const n = deckCards(hud, t.id).length;
    check(n > 0 && n <= DECK_MAX_CARDS, `${id}: the ${t.label} tab has 1 to ${DECK_MAX_CARDS} cards (${n})`);
  }
  for (const x of all) check(hasHardwareIcon(x), `${id}: ${x} has a silhouette`);
  const nameless = renderToStaticMarkup(createElement(PowerRail, { powers: hud.powers, targeting: null, onSelect() {}, onExplain() {} }));
  check(hud.powers.length > 0 && (nameless.match(/<svg/g) ?? []).length === hud.powers.length, `${id}: every support power has a glyph`);
}
for (const id of [...Object.values(BASE_STRUCTURES).filter((s) => s.role !== 'tech').map((s) => s.id), ...Object.keys(BASE_UNITS)]) check(hasHardwareIcon(id), `${id} has a silhouette`);
check('lock' in GLYPH_SHAPES && 'cmd_attack' in GLYPH_SHAPES, 'command glyphs exist');

{
  const ctrl = newSkirmish('usa');
  const snap = () => ctrl.buildHudSnapshot();
  const tank = deckCards(snap(), 'armour')[0];
  check(!cardUsable(tank) && missingStructure(snap(), tank) !== null, 'a locked unit names the structure to build first');
  ctrl.pickDeckCard(tank.item.id);
  check(snap().deck.needId !== null && deckTabOf(snap(), snap().deck.needId!) === snap().deck.tab, 'clicking a locked card opens the tab of what it needs and lights that card');

  // Seven cards in rows of three: the edges hold, and down onto the short row takes its last card.
  check(moveCursor(0, 7, 3, 'left') === 0 && moveCursor(6, 7, 3, 'right') === 6 && moveCursor(1, 7, 3, 'up') === 1, 'a gamepad leaves the build cards at an edge');
  check(moveCursor(1, 7, 3, 'down') === 4 && moveCursor(5, 7, 3, 'down') === 6 && moveCursor(6, 7, 3, 'down') === 6 && moveCursor(4, 7, 3, 'up') === 1, 'a gamepad skips rows of build cards');

  ctrl.setDeckTab('structures');
  press(ctrl, '1', 'Digit1');
  check(ctrl.placingType === null, 'digits do not build until Z is pressed');
  press(ctrl, 'z', 'KeyZ');
  check(snap().deck.armed && snap().deck.open && snap().deck.tab === 'structures', 'Z opens the deck on its current tab and gives it the digits');
  press(ctrl, '1', 'Digit1');
  check(ctrl.placingType === deckCards(snap(), 'structures')[0].item.id, 'Z then 1 places the first card');
  press(ctrl, 'Escape', 'Escape');
  check(ctrl.placingType === null && snap().deck.armed, 'Esc cancels the placement first');
  press(ctrl, 'z', 'KeyZ');
  check(snap().deck.tab === nextDeckTab(snap(), 'structures') && snap().deck.tab !== 'structures', 'Z again moves to the next tab');
  press(ctrl, 'Escape', 'Escape');
  check(!snap().deck.armed && !snap().deck.open, 'Esc gives the digits back and folds the deck');

  ctrl.setDeckTab('infantry');
  check(snap().deck.open, 'a tab opens the deck');
  press(ctrl, 'Escape', 'Escape');
  check(!snap().deck.open, 'and Esc folds it again');
  ctrl.setDeckOpen(true);
  press(ctrl, 'z', 'KeyZ');
  press(ctrl, 'Escape', 'Escape');
  check(!snap().deck.armed && snap().deck.open, 'opened with its own button it stays, whatever Esc gives back');
  ctrl.setDeckOpen(false);
}

// A click on a finished building of one's own that makes something brings up what it makes.
{
  const ctrl = newSkirmish('usa');
  ctrl.setViewSize(1440, 900);
  ctrl.setSimpleControls(true);
  const inner = ctrl as unknown as {
    onMouseDown(e: unknown): void;
    onMouseUp(e: unknown): void;
    tap(x: number, y: number, long: boolean): void;
    touchInput: boolean;
    pick(x: number, y: number): { id: number } | null;
    sim: { placeStructure(owner: unknown, def: unknown, x: number, y: number, complete: boolean): Entity };
  };
  const snap = () => ctrl.buildHudSnapshot();
  const me = ctrl.sim.state.players.find((pl) => pl.id === 'me')!;
  const home = ownEntities(ctrl.sim, 'me')[0];
  const hx = Math.floor(home.x / 256);
  const hy = Math.floor(home.y / 256);
  const click = (x: number, y: number) => {
    const ev = { button: 0, clientX: x, clientY: y, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, preventDefault() {} };
    inner.onMouseDown(ev);
    inner.onMouseUp(ev);
  };
  /** Its middle on the screen, with the view on it. */
  const look = (e: { x: number; y: number; tileW: number; tileH: number }) => {
    const gx = e.x / 256 + e.tileW / 2;
    const gy = e.y / 256 + e.tileH / 2;
    ctrl.centerOnTile(gx, gy);
    return gridToScreen(ctrl.cam, gx, gy);
  };
  const makers = [['construction_yard', 'structures'], ['barracks', 'infantry'], ['war_factory', 'armour'], ['airfield', 'air_sea'], ['naval_yard', 'air_sea']] as const;
  makers.forEach(([typeId, tab], i) => {
    const e = inner.sim.placeStructure(me, me.techTree.structures[typeId], hx - 20 + (i % 3) * 14, hy - 14 + Math.floor(i / 3) * 14, true);
    const at = look(e);
    check(inner.pick(at.x, at.y)?.id === e.id, `setup: ${typeId} is under the pointer`);
    ctrl.setDeckTab(tab === 'structures' ? 'defence' : 'structures');
    ctrl.setDeckOpen(false);
    click(at.x, at.y);
    check(snap().deck.open && snap().deck.tab === tab, `a click on the ${typeId} opens ${tab} (${snap().deck.open ? snap().deck.tab : 'folded'})`);
    const hint = snap().selection.hint ?? '';
    check(typeId === 'construction_yard' ? /cards/.test(hint) : /^Click the ground/.test(hint), `${typeId}: a mouse is told to click (${hint})`);
    check(hint.length <= 48, `${typeId}: the hint fits on its line (${hint.length} letters)`);
    click(at.x + 420, at.y + 60);
    check(!snap().deck.open, `${typeId}: a click on the ground folds the cards again`);
    e.complete = false;
    click(at.x, at.y);
    check(!snap().deck.open, `${typeId}: nothing opens while it is still being built`);
    e.complete = true;
    inner.touchInput = true;
    inner.tap(at.x, at.y, false);
    check(typeId === 'construction_yard' || /^Tap the ground/.test(snap().selection.hint ?? ''), `${typeId}: a finger is told to tap`);
    inner.touchInput = false;
    ctrl.setDeckOpen(false);
    ctrl.selection.clear();
  });
}

{
  const cam: Camera = { x: 0, y: 0, zoom: 1, viewW: 1440, viewH: 900 };
  const at = gridToWorld(40, 40);
  const bare = { ...cam, x: at.x, y: at.y };
  clampCamera(bare, 80, 80);
  const zero = { ...cam, x: at.x, y: at.y, insets: { left: 0, top: 0, right: 0, bottom: 0 } };
  clampCamera(zero, 80, 80);
  check(bare.x === zero.x && bare.y === zero.y, 'zero insets clamp exactly as no insets');
  const hudCam: Camera = { ...cam, insets: HUD_INSETS };
  const off = focusOffset(hudCam);
  hudCam.x = at.x - off.x;
  hudCam.y = at.y - off.y;
  const p = gridToScreen(hudCam, 40, 40);
  const r = clearRect(hudCam);
  check(Math.abs(p.x - (r.x0 + r.x1) / 2) < 1 && Math.abs(p.y - (r.y0 + r.y1) / 2) < 1, 'with insets the camera target sits in the middle of the clear view');
  const arrow = pingEdgeArrow(700, 880, 1440, 900, 28, r);
  check(arrow !== null && arrow.y <= r.y1 && arrow.y >= r.y0, 'the edge arrow stays off the HUD panels');
}

{
  const css = readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8');
  const narrow = /\(max-width: (\d+)px\), \(max-height: (\d+)px\)/.exec(NARROW_QUERY);
  const wide = /@custom-variant wide \(@media \(min-width: (\d+)px\) and \(min-height: (\d+)px\)\)/.exec(css);
  check(narrow && wide && Number(wide[1]) === Number(narrow[1]) + 1 && Number(wide[2]) === Number(narrow[2]) + 1, "globals.css `wide:` is the exact opposite of NARROW_QUERY");
}

// The phone sheet: a structure card starts its outline on a valid spot, and the view sliding back as the
// sheet closes leaves the outline on that tile (a tap on it builds).
{
  const ctrl = newSkirmish('usa');
  const inner = ctrl as unknown as { cam: Camera; currentGhost(): { ok: boolean; x: number; y: number } | null };
  Object.assign(inner.cam, { viewW: 390, viewH: 844 });
  ctrl.setInsets({ left: 0, right: 0, top: 56, bottom: 439 });
  ctrl.pickDeckCard('power_plant', false, true);
  const before = inner.currentGhost();
  ctrl.setInsets(PHONE_INSETS);
  const after = inner.currentGhost();
  check(before?.ok && after?.ok, 'phone sheet: a picked structure starts on a valid spot, with no touch on the map before it');
  check(before && after && before.x === after.x && before.y === after.y, `phone sheet: closing it leaves the outline on its tile (${before?.x},${before?.y} to ${after?.x},${after?.y})`);
  // Rotating the phone (and back) while the outline waits.
  for (const [w, h, insets] of [[844, 390, PHONE_SIDEWAYS_INSETS], [390, 844, PHONE_INSETS]] as const) {
    ctrl.setViewSize(w, h);
    ctrl.setInsets(insets);
    const turned = inner.currentGhost();
    const at = gridToScreen(inner.cam, turned?.x ?? -99, turned?.y ?? -99);
    const view = clearRect(inner.cam);
    check(turned && after && turned.x === after.x && turned.y === after.y, `rotate to ${w}x${h}: the outline keeps its tile (${turned?.x},${turned?.y})`);
    check(at.x > view.x0 && at.x < view.x1 && at.y > view.y0 && at.y < view.y1, `rotate to ${w}x${h}: the outline is in the clear view (${Math.round(at.x)},${Math.round(at.y)})`);
  }
}

// The bar on a tab: the thing that is ready first, by the time left and not by its share; what waits for funds only when nothing else is made.
{
  const hud = newSkirmish('usa').buildHudSnapshot();
  const group = hud.unitGroups.find((g) => g.producerType === 'barracks')!;
  const [slow, quick] = group.units;
  const put = (a: Partial<typeof slow>, b: Partial<typeof quick>) => tabWork({ structures: hud.structures, unitGroups: [{ ...group, units: [{ ...slow, ...a }, { ...quick, ...b }] }] }, 'infantry');
  check(put({ progress: null }, { progress: null }) === null, 'a tab where nothing is made has a bar');
  check(put({ progress: 0.8, buildSeconds: 60 }, { progress: 0.5, buildSeconds: 10 })?.share === 0.5, 'the tab does not show the unit that is ready first');
  const held = put({ progress: 0.9, buildSeconds: 10, waitingForFunds: true }, { progress: 0.2, buildSeconds: 10 });
  check(held?.share === 0.2 && !held.waiting, 'a unit that waits for funds hides the one that is trained');
  check(put({ progress: 0.9, buildSeconds: 10, waitingForFunds: true }, { progress: null })?.waiting === true, 'a tab where all waits for funds does not say so');
  const site = hud.structures.find((b) => b.defence === null)!;
  check(tabWork({ structures: [{ ...site, constructing: 0.4 }], unitGroups: [] }, 'structures')?.share === 0.4, 'a building under way has no bar on its tab');
}

console.log(`buildDeck: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
}
void main();
