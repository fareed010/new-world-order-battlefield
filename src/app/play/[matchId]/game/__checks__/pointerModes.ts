/**
 * GameController pointer regressions (polish loop 15), run by `npm run test:relay`. Headless: a
 * skirmish controller with no canvas attached; private state is read through a cast.
 * - arming a build placement, a repair / sell tool, a support power or attack-move disarms the others;
 * - Simple controls and touch can set a factory's rally point (a ground click / tap with only a
 *   factory selected is an order, not a deselect);
 * - a second finger or a touchcancel clears a touch box-select rectangle;
 * - F on an MCV with no room to deploy says so.
 * Polish loop 16:
 * - in a paused skirmish, a power click keeps the aim and a placement click keeps the placement;
 * - Q, G, F, U and an empty control group say what to do instead of doing nothing.
 * Polish loop 18:
 * - X stops the selected units (STOP) and says so; with nothing selected it explains;
 * - hovering a hostile unit with armed units selected shows an Attack order hover; Simple controls
 *   show a Move tile over empty ground (plain controls: nothing, a click there selects);
 * - a hidden tab replaying a reload's history runs the fast catch-up, not the paced update.
 * Playtest 4 batch 2:
 * - G then a left-click on the minimap gives the attack-move there (it only moved the camera);
 * - classic controls: a left-click on empty ground that drops a unit selection says how to move.
 * Playtest 4 batch 3:
 * - a minimap click (left or right) with the radar offline explains instead of doing nothing.
 * Polish loop 31:
 * - a defeated nation with no vision-sharing ally, and a finished match, get the whole map and a
 *   working minimap (no Radar Dome advice); revealed enemy units can be picked;
 * - unit groups: Barracks, then War Factory; units cheapest first.
 * Polish loop 21:
 * - a trackpad two-finger scroll pans (it zoomed); a pinch and a mouse wheel notch zoom;
 * - a middle-button drag pans the map;
 * - R and V toggle the repair and sell tools.
 * Polish loop 42:
 * - T aims the next ready support power (wrapping; T again with one ready puts it away); E ATTACKs.
 *   Playtest 12: a ready superweapon comes first.
 * Polish loop 43:
 * - E (and the ATTACK call) with a small force asks first; the second press sends it.
 * - Simple controls: a double-click or Ctrl + click on the ground is a plain move; touch: MOVE arms one.
 * - a Field orders refinery BUILD starts the ghost on an ore-ward spot; the refinery ghost shows its ore trip.
 * Polish loop 49:
 * - the red ATTACK marker on a structure lands on its middle tile, not its north corner.
 * Polish loop 52:
 * - the wipe counter names only a damaging power (Germany with only a yard: not Emergency Repair);
 * - a new one-tap ATTACK clears the last wipe's lesson;
 * - while the base field runs dry, a refinery BUILD starts the ghost by fresh ore, not the dry field.
 * Loop 169:
 * - Emergency Repair aimed where nothing is damaged is refused with the reason, and stays armed.
 */
import type { MatchConfig } from '@/shared/types';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import type { Entity, PlayerState } from '@/engine/types';
import { ROLE_MILITARY, ROLE_MINING, ROLE_PREMIER, ROLE_PRESIDENT } from '@/shared/roles';
import { RALLY_FLAG_COLOR, unitOnScreen } from '../renderer';
import { gridToScreen } from '../iso';
import { Assault } from '../assault';
import { attackCounterText, type AttackKiller } from '../hudText';
import { refinerySpot } from '@/engine/placementHint';

const g = globalThis as unknown as Record<string, unknown>;
g.window ??= globalThis;
// The stores of settings and of muted people listen on it.
(g.window as { addEventListener?: unknown }).addEventListener ??= () => {};

let failures = 0;
let passed = 0;
function check(cond: unknown, msg: string) {
  if (cond) passed++;
  else {
    failures++;
    console.error(`  FAIL ${msg}`);
  }
}

type Priv = {
  powerTarget: string | null;
  attackMoveArmed: boolean;
  placement: unknown;
  mode: string;
  drag: { x0: number; y0: number; x1: number; y1: number; active: boolean } | null;
  touch: unknown;
  pinch: unknown;
  markers: unknown[];
  hint: { text: string } | null;
  mouse: { x: number; y: number; inside: boolean };
  firePowerAt(sx: number, sy: number): void;
  tryPlace(keepPlacing: boolean): void;
  currentGhost(): { ok: boolean } | null;
  simpleClickOrders(sx: number, sy: number): boolean;
  onMouseDown(ev: unknown): void;
  onMouseMove(ev: unknown): void;
  onMouseUp(ev: unknown): void;
  onWheel(ev: unknown): void;
  lastWheelPanMs: number;
  onKeyDown(ev: unknown): void;
  onKeyUp(ev: unknown): void;
  onTouchStart(ev: unknown): void;
  onTouchEnd(ev: unknown): void;
  tap(sx: number, sy: number, long: boolean): void;
  pick(sx: number, sy: number): Entity | null;
  commandAt(sx: number, sy: number, queue: boolean, attackMove?: boolean): void;
  controlsOpen: boolean;
};
type SimPriv = {
  footprintError: (p: PlayerState, x: number, y: number, w: number, h: number, ignoreId: number) => string | null;
  placeStructure: (p: PlayerState, def: unknown, x: number, y: number, complete: boolean) => Entity;
  spawnUnitNear: (p: PlayerState, def: unknown, near: Entity) => Entity;
};

async function main() {
  const { GameController } = await import('../controller');
  const cfg: MatchConfig = {
    matchId: 'SKIRMISH-POINTER',
    matchSeed: 7,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'me', name: 'Me', slot: 0, countryId: 'china' },
      { id: 'ai', name: 'AI', slot: 1, countryId: 'russia' },
    ],
  };
  const c = new GameController(cfg, 'me', [{ playerId: 'ai', difficulty: 'easy' }]);
  const p = c as unknown as Priv;
  const sim = c.sim;
  const sp = sim as unknown as SimPriv;
  const me = sim.getPlayer('me');
  const yard = sim.state.entities.find((e) => e.ownerId === 'me' && e.typeId === 'construction_yard')!;
  const place = (id: string): Entity => {
    const def = me.techTree.structures[id];
    const x0 = Math.floor(yard.x / S);
    const y0 = Math.floor(yard.y / S);
    for (let r = 4; r <= 12; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++)
          if (Math.max(Math.abs(dx), Math.abs(dy)) === r && sp.footprintError(me, x0 + dx, y0 + dy, def.footprint.w, def.footprint.h, -1) === null)
            return sp.placeStructure(me, def, x0 + dx, y0 + dy, true);
    throw new Error(`no room for ${id}`);
  };
  /** Screen point of the nearest empty, visible ground tile to (tx, ty). */
  const groundNear = (tx: number, ty: number): { x: number; y: number } => {
    for (let r = 0; r < 10; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const s = gridToScreen(c.cam, tx + dx + 0.5, ty + dy + 0.5);
          if (!p.pick(s.x, s.y)) return s;
        }
    throw new Error('no empty ground');
  };

  // --- Playtest 6: an unaffordable structure never enters placement; it says what is missing ---
  {
    const meState = sim.state.players.find((pl) => pl.id === 'me')!;
    const saved = meState.credits;
    meState.credits = 0;
    p.hint = null;
    c.startPlacement('power_plant');
    check(c.placingType === null, 'unaffordable: no placement mode');
    const hint = p.hint as { text: string } | null; // set by startPlacement (TS narrowed it to null above)
    check(!!hint && /^Need \$[\d,]+ more for /.test(hint.text), `unaffordable: says how much is missing (${hint?.text})`);
    meState.credits = saved;
  }

  // --- One armed pointer action at a time ---
  p.powerTarget = 'paratrooper_drop';
  p.attackMoveArmed = true;
  c.startPlacement('power_plant');
  check(c.placingType === 'power_plant', 'placement started');
  check(p.powerTarget === null && !p.attackMoveArmed, 'starting a placement disarms an aimed power and attack-move');
  c.toggleCursorMode('sell');
  check(c.cursorMode === 'sell' && c.placingType === null, 'a tool mode cancels the placement');
  p.powerTarget = 'paratrooper_drop';
  p.attackMoveArmed = true;
  c.toggleCursorMode('repair');
  check(c.cursorMode === 'repair' && p.powerTarget === null && !p.attackMoveArmed, 'switching tools disarms the power and attack-move');
  c.toggleCursorMode('repair');
  const tank = sim.state.entities.find((e) => e.ownerId === 'me' && e.kind === 'unit' && sim.getUnitDef(e)?.weapon);
  if (tank) {
    c.selection.clear();
    c.selection.add(tank.id);
    p.powerTarget = 'paratrooper_drop';
    c.startPlacement('power_plant');
    p.onKeyDown({ key: 'g', code: 'KeyG', target: null, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault() {} });
    check(p.attackMoveArmed && c.placingType === null && p.powerTarget === null, 'G arms attack-move alone');
  } else check(false, 'setup: no armed starting unit');

  // --- Rally points in Simple controls and on touch ---
  const barracks = place('barracks');
  const bx = Math.floor(barracks.x / S);
  const by = Math.floor(barracks.y / S);
  p.attackMoveArmed = false;
  c.selection.clear();
  c.selection.add(barracks.id);
  c.setSimpleControls(true);
  const ground = groundNear(bx + 6, by + 6);
  check(p.simpleClickOrders(ground.x, ground.y), 'Simple controls: a ground click with a factory selected is an order');
  const before = p.markers.length;
  p.onMouseDown({ button: 2, clientX: ground.x, clientY: ground.y, shiftKey: false, altKey: false, preventDefault() {} });
  check(c.selection.has(barracks.id), 'Simple controls: a right-click on the ground keeps the factory selected');
  check(p.markers.length > before, 'Simple controls: the right-click set the rally point');
  c.setSimpleControls(false);
  const beforeTap = p.markers.length;
  p.tap(ground.x, ground.y, false);
  check(c.selection.has(barracks.id) && p.markers.length > beforeTap, 'touch: a ground tap with a factory selected sets the rally point');

  // --- Touch box-select cleared by a second finger / touchcancel ---
  const finger = (x: number, y: number) => ({ clientX: x, clientY: y });
  p.drag = { x0: 1, y0: 1, x1: 50, y1: 50, active: true };
  p.touch = { x0: 1, y0: 1, x: 50, y: 50, t0: 0, moved: true, box: true };
  p.onTouchStart({ preventDefault() {}, touches: [finger(50, 50), finger(90, 90)] });
  check(p.drag === null, 'a second finger cancels the box-select rectangle');
  p.drag = { x0: 1, y0: 1, x1: 50, y1: 50, active: true };
  p.onTouchEnd({ preventDefault() {}, touches: [] });
  check(p.drag === null, 'the end of a pinch clears a box-select rectangle');

  // --- F with no room to deploy ---
  const mcv = sp.spawnUnitNear(me, me.techTree.units.mcv, yard);
  c.selection.clear();
  c.selection.add(mcv.id);
  p.hint = null;
  const realCanPlace = sim.canPlaceStructure.bind(sim);
  (sim as unknown as { canPlaceStructure: () => boolean }).canPlaceStructure = () => false;
  c.deploySelected();
  (sim as unknown as { canPlaceStructure: typeof realCanPlace }).canPlaceStructure = realCanPlace;
  const hintText = (): string => p.hint?.text ?? 'none';
  check(hintText().startsWith('No room to deploy here'), `F with no room says so (hint: ${hintText()})`);

  // --- Paused skirmish: clicks keep the armed power / placement ---
  const key = (k: string, code = `Key${k.toUpperCase()}`) =>
    p.onKeyDown({ key: k, code, target: null, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault() {} });
  c.selection.clear();
  c.togglePause(true);
  const sw = me.techTree.superweapon.id;
  p.powerTarget = sw;
  p.hint = null;
  const spot = groundNear(Math.floor(yard.x / S) + 8, Math.floor(yard.y / S) + 8);
  p.firePowerAt(spot.x, spot.y);
  check(p.powerTarget === sw, 'paused: a power click keeps the aim');
  check(hintText().startsWith('Paused'), `paused: the power click says why (hint: ${hintText()})`);
  c.togglePause(false);
  c.startPlacement('power_plant');
  let placed = false;
  for (let dy = -10; dy <= 10 && !placed; dy++)
    for (let dx = -10; dx <= 10 && !placed; dx++) {
      const s2 = gridToScreen(c.cam, Math.floor(yard.x / S) + dx + 0.5, Math.floor(yard.y / S) + dy + 0.5);
      p.mouse = { x: s2.x, y: s2.y, inside: true };
      if (p.currentGhost()?.ok) placed = true;
    }
  check(placed, 'setup: a valid power plant spot');
  c.togglePause(true);
  p.hint = null;
  p.tryPlace(false);
  check(c.placingType === 'power_plant', 'paused: a placement click keeps the placement');
  check(hintText().startsWith('Paused'), `paused: the placement click says why (hint: ${hintText()})`);
  c.togglePause(false);
  c.cancelPlacement();
  p.powerTarget = null;

  // --- Playtest 9: every Field orders BUILD starts on a valid spot; the ghost snaps to a valid spot ---
  {
    const pt = p as unknown as { touchInput: boolean; placement: { suggest: { x: number; y: number } | null } | null };
    const wasTouch = pt.touchInput;
    pt.touchInput = false;
    c.startPlacement('power_plant', true);
    const g0 = p.currentGhost() as { ok: boolean; x: number; y: number } | null;
    check(!!g0 && g0.ok, `suggest: the Power Plant ghost starts on a valid spot (${JSON.stringify(g0 && { ok: g0.ok, x: g0.x, y: g0.y })})`);
    c.cancelPlacement();
    // Sidebar on desktop: no suggestion (the ghost follows the mouse); touch: suggested too.
    c.startPlacement('power_plant');
    check(pt.placement?.suggest === null, 'suggest: a desktop sidebar pick does not jump the ghost');
    c.cancelPlacement();
    pt.touchInput = true;
    c.startPlacement('power_plant');
    check(!!pt.placement?.suggest && !!p.currentGhost()?.ok, 'suggest: on touch a sidebar pick starts on a valid spot');
    // One tap on the suggested ghost builds it (the prompt says so).
    const gt = p.currentGhost() as unknown as { x: number; y: number; w: number; h: number };
    const at = gridToScreen(c.cam, gt.x + 0.5, gt.y + 0.5);
    p.tap(at.x, at.y, false);
    check(c.placingType === null, 'touch: one tap on the suggested outline builds it');
    pt.touchInput = wasTouch;
    // The ghost snaps: pointing at the yard itself (invalid) shows a valid ghost a tile or two away.
    c.startPlacement('power_plant');
    const yc = gridToScreen(c.cam, Math.floor(yard.x / S) + 1.5, Math.floor(yard.y / S) + yard.tileH + 0.5);
    p.mouse = { x: yc.x, y: yc.y, inside: true };
    const gs = p.currentGhost() as { ok: boolean; x: number; y: number } | null;
    check(!!gs && gs.ok, `snap: a pointer on the yard's edge snaps the ghost to a valid spot (${JSON.stringify(gs && { ok: gs.ok, x: gs.x, y: gs.y })})`);
    c.cancelPlacement();
    // Fix batch 2: over unexplored shroud the ghost names no terrain ('Water: cannot build' leaked the map).
    if (sim.tick < 1) sim.step([]); // visibility is computed by the first step
    const vis = sim.getVisibility('me');
    const W = sim.state.width;
    // The unexplored patch farthest from the yard (out of the ghost's snap reach).
    let dark: { x: number; y: number } | null = null;
    let darkD = -1;
    const yx = Math.floor(yard.x / S);
    const yy = Math.floor(yard.y / S);
    for (let ty = 2; ty < sim.state.height - 4; ty++)
      for (let tx = 2; tx < W - 4; tx++) {
        let all = true;
        for (let dy = -2; dy <= 4 && all; dy++) for (let dx = -2; dx <= 4 && all; dx++) if (vis[(ty + dy) * W + tx + dx] !== 0) all = false;
        const d = Math.abs(tx - yx) + Math.abs(ty - yy);
        if (all && d > darkD) {
          dark = { x: tx, y: ty };
          darkD = d;
        }
      }
    if (!dark) check(false, 'unexplored: the test map has no unexplored patch');
    else {
      c.startPlacement('power_plant');
      const ds = gridToScreen(c.cam, dark.x + 0.5, dark.y + 0.5);
      p.mouse = { x: ds.x, y: ds.y, inside: true };
      const gd = p.currentGhost() as { ok: boolean; reason: string | null; tiles: Uint8Array } | null;
      check(!!gd && !gd.ok && gd.reason === 'Unexplored: cannot build' && gd.tiles.every((t) => t === 0), `unexplored: the ghost over shroud says Unexplored (${JSON.stringify(gd && { ok: gd.ok, reason: gd.reason })} at ${dark.x},${dark.y})`);
      c.cancelPlacement();
    }
  }

  // --- Fix batch 2: the follow-army camera holds still while the mouse points at the battlefield ---
  {
    type F = { following: boolean; followCam: { x: number; y: number } | null; attackGroup: number[]; attackTarget: { x: number; y: number } | null; mouseMovedMs: number; touchInput: boolean; followArmy(dt: number): void };
    const f = p as unknown as F;
    const unit = sim.state.entities.find((e) => e.ownerId === 'me' && e.kind === 'unit' && e.hp > 0)!;
    const far = { x: sim.state.width - 4, y: sim.state.height - 4 };
    const home = { x: c.cam.x, y: c.cam.y };
    f.touchInput = false;
    f.attackGroup = [unit.id];
    f.attackTarget = far;
    f.following = true;
    f.followCam = { x: c.cam.x, y: c.cam.y };
    // Shift the camera's mark off the army so easing would move it.
    c.cam.x += 400;
    f.followCam = { x: c.cam.x, y: c.cam.y };
    const at = { x: c.cam.x, y: c.cam.y };
    p.mouse = { x: c.cam.viewW / 2, y: c.cam.viewH / 2, inside: true };
    f.mouseMovedMs = performance.now();
    f.followArmy(100);
    check(c.cam.x === at.x && c.cam.y === at.y && f.following, 'follow: a moving cursor over the battlefield holds the camera (still following)');
    // Left on a unit, it holds for as long as a click takes, not for as long as somebody stands there.
    const pick = (p as unknown as { pick: unknown }).pick;
    Object.assign(p, { pick: () => unit });
    f.mouseMovedMs = performance.now() - 2500;
    f.followArmy(100);
    check(c.cam.x === at.x && c.cam.y === at.y, 'follow: a cursor that has just come to rest on a unit holds the camera');
    f.mouseMovedMs = performance.now() - 8000;
    f.followArmy(100);
    check(c.cam.x !== at.x && f.following, 'follow: a mouse left lying on the battlefield does not hold the camera for good');
    Object.assign(p, { pick });
    [c.cam.x, c.cam.y] = [at.x, at.y];
    f.followCam = { ...at };
    f.mouseMovedMs = 0;
    p.mouse = { x: 0, y: 0, inside: false };
    f.followArmy(100);
    check(c.cam.x !== at.x && f.following, 'follow: with the cursor off the battlefield the camera follows again');
    f.following = false;
    f.followCam = null;
    f.attackGroup = [];
    f.attackTarget = null;
    c.cam.x = home.x;
    c.cam.y = home.y;
  }

  // --- Fix batch 2: a structure under construction reads 'building N%', not 'healthy' ---
  {
    const def = me.techTree.structures.power_plant;
    const x0 = Math.floor(yard.x / S);
    const y0 = Math.floor(yard.y / S);
    let site: Entity | null = null;
    for (let r = 4; r <= 12 && !site; r++)
      for (let dy = -r; dy <= r && !site; dy++)
        for (let dx = -r; dx <= r && !site; dx++)
          if (Math.max(Math.abs(dx), Math.abs(dy)) === r && sp.footprintError(me, x0 + dx, y0 + dy, def.footprint.w, def.footprint.h, -1) === null)
            site = sp.placeStructure(me, def, x0 + dx, y0 + dy, false);
    if (!site) check(false, 'building: no room for the site');
    else {
      site.constructionProgress = Math.floor(site.buildTimeTicks / 4);
      c.selection.clear();
      c.selection.add(site.id);
      // The HUD snapshot reads the audio settings store, which listens on window.
      const w = g.window as { addEventListener?: unknown };
      if (typeof w.addEventListener !== 'function') w.addEventListener = () => {};
      const seen = p as unknown as { armySeen: boolean };
      const armySeen = seen.armySeen;
      const sel = c.buildHudSnapshot().selection;
      seen.armySeen = armySeen; // the snapshot notes the army; later Q checks expect none seen yet
      check(sel.condition === 'building' && sel.buildPct === 25, `building: a site under construction reads building 25% (${sel.condition} ${sel.buildPct})`);
      site.hp = 0;
      c.selection.clear();
    }
  }

  // --- Hotkeys with nothing to act on say so ---
  c.selection.clear();
  p.hint = null;
  key('g');
  check(/^Select combat units first/.test(hintText()), `G with nothing selected explains (hint: ${hintText()})`);
  p.hint = null;
  key('f');
  check(/^Select your MCV/.test(hintText()), `F with no MCV selected explains (hint: ${hintText()})`);
  p.hint = null;
  key('u');
  check(/^Select a loaded transport/.test(hintText()), `U with no transport explains (hint: ${hintText()})`);
  p.hint = null;
  key('7', 'Digit7');
  check(hintText() === 'Group 7 is empty: Ctrl+7 assigns the selection', `an empty group explains (hint: ${hintText()})`);
  for (const e of sim.state.entities) if (e.ownerId === 'me' && e.kind === 'unit' && sim.getUnitDef(e)?.weapon) e.hp = 0;
  p.hint = null;
  key('q');
  check(/^No combat units yet: build some at your \S/.test(hintText()), `Q with no army names the producers (hint: ${hintText()})`);
  // Playtest 6: once the seat had an army, Q no longer says 'yet'.
  (p as unknown as { armySeen: boolean }).armySeen = true;
  p.hint = null;
  key('q');
  check(/^Your army is gone: train more at your \S/.test(hintText()), `Q after losing the army says it is gone (hint: ${hintText()})`);

  // --- Polish 17: key auto-repeat is ignored outside panning ---
  const relationBefore = (p as unknown as { relationColors: boolean }).relationColors;
  p.onKeyDown({ key: 'c', code: 'KeyC', repeat: true, target: null, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault() {} });
  check((p as unknown as { relationColors: boolean }).relationColors === relationBefore, 'a held C (key repeat) does not flip relation colours');
  key('c');
  check((p as unknown as { relationColors: boolean }).relationColors !== relationBefore, 'a fresh C press still flips them');
  key('c');
  p.hint = null;
  p.onKeyDown({ key: '7', code: 'Digit7', repeat: true, target: null, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault() {} });
  check(p.hint === null, 'a held group digit (key repeat) does nothing');

  // --- Polish 17: the Ping button (touch has no Alt+click) ---
  const pp = p as unknown as { pingArmed: boolean; offline: boolean };
  c.armPing(true);
  check(!pp.pingArmed, 'a skirmish has no ping');
  pp.offline = false; // pretend online for the pointer-mode rules (the relay socket is not connected)
  c.startPlacement('power_plant');
  c.armPing(true);
  check(pp.pingArmed && c.placingType === null, 'arming a ping cancels the placement');
  c.cancelArmedAction();
  check(!pp.pingArmed, 'Cancel disarms the ping');
  c.armPing(true);
  c.startPlacement('power_plant');
  check(!pp.pingArmed && c.placingType === 'power_plant', 'a placement disarms the ping');
  c.cancelPlacement();
  c.armPing(true);
  c.selection.clear();
  c.selection.add(barracks.id);
  const markersBefore = p.markers.length;
  p.tap(ground.x, ground.y, false);
  check(!pp.pingArmed && c.selection.has(barracks.id) && p.markers.length === markersBefore, 'a tap with the ping armed pings once (no order) and disarms');
  pp.offline = true;

  // --- Polish 18: STOP (X) ---
  c.selection.clear();
  p.hint = null;
  key('x');
  check(/^Select your units first/.test(hintText()), `X with nothing selected explains (hint: ${hintText()})`);
  const armedId = me.techTree.unitIds.find((id) => me.techTree.units[id].weapon?.targets.includes('ground') && me.techTree.units[id].category !== 'aircraft' && me.techTree.units[id].movement !== 'naval');
  check(!!armedId, 'setup: an armed ground unit type');
  const mine = sp.spawnUnitNear(me, me.techTree.units[armedId!], yard);
  c.selection.add(mine.id);
  const queued = (p as unknown as { loop: { issue: (cmd: { type: string }) => boolean } }).loop;
  const realIssue = queued.issue.bind(queued);
  const sent: string[] = [];
  queued.issue = (cmd) => {
    sent.push(cmd.type);
    return realIssue(cmd);
  };
  p.hint = null;
  const stopMarkersBefore = p.markers.length;
  key('x');
  queued.issue = realIssue;
  check(p.markers.length > stopMarkersBefore, 'STOP rings the halted units (playtest 12: no feedback on phone)');
  check(sent.includes('STOP') && /^Halted: \d+ units? holding position$/.test(hintText()), `X sends STOP and says so (sent ${sent.join(',')}, hint: ${hintText()})`);

  // --- Polish 18: order hover (cursor feedback before a click) ---
  const ph = p as unknown as { orderHover(): { kind: string; id: number | null } | null; unitScreenPos(e: Entity): { x: number; y: number } };
  const foe = sp.spawnUnitNear(sim.getPlayer('ai'), sim.getPlayer('ai').techTree.units[armedId!] ?? me.techTree.units[armedId!], yard);
  foe.x = foe.prevX = mine.x + 2 * S;
  foe.y = foe.prevY = mine.y;
  for (let i = 0; i < 12; i++) sim.step([]); // fog catches up with the new units
  c.setSimpleControls(false);
  (p as unknown as { touchInput: boolean }).touchInput = false; // a mouse, after the touch cases above
  p.drag = null;
  const foeAt = ph.unitScreenPos(foe);
  p.mouse = { x: foeAt.x, y: foeAt.y - 4 * c.cam.zoom, inside: true };
  const overFoe = ph.orderHover();
  check(overFoe?.kind === 'attack' && overFoe.id === foe.id, `hovering a visible enemy with an armed unit selected shows Attack (${JSON.stringify(overFoe)})`);
  c.selection.clear();
  check(ph.orderHover() === null, 'nothing selected: no order hover');
  c.selection.add(mine.id);
  const open = groundNear(Math.floor(mine.x / S) - 3, Math.floor(mine.y / S) - 3);
  p.mouse = { x: open.x, y: open.y, inside: true };
  check(ph.orderHover() === null, 'plain controls: empty ground has no order hover (a click selects)');
  c.setSimpleControls(true);
  check(ph.orderHover()?.kind === 'move', 'Simple controls: empty ground shows the Move tile');
  c.setSimpleControls(false);

  // --- Fix batch 2: touch has no hover; a weak attack tap (riflemen onto a heavy tank) says so ---
  {
    const ai = sim.getPlayer('ai');
    const tank = sp.spawnUnitNear(ai, ai.techTree.units.heavy_tank ?? me.techTree.units.heavy_tank, yard);
    tank.x = tank.prevX = mine.x - 2 * S;
    tank.y = tank.prevY = mine.y;
    const rifle = sp.spawnUnitNear(me, me.techTree.units.rifleman, yard);
    for (let i = 0; i < 12; i++) sim.step([]);
    c.selection.clear();
    c.selection.add(rifle.id);
    const pt = p as unknown as { touchInput: boolean };
    pt.touchInput = true;
    p.hint = null;
    const at = ph.unitScreenPos(tank);
    p.tap(at.x, at.y - 4 * c.cam.zoom, false);
    check(/^Weak matchup: Riflemen barely scratch/.test(hintText()), `touch: a rifleman tapped onto a tank warns of the weak matchup (hint: ${hintText()})`);
    p.hint = null;
    p.tap(at.x, at.y - 4 * c.cam.zoom, false);
    check(!/^Weak matchup/.test(hintText()), 'touch: the same pair does not warn twice');
    pt.touchInput = false;
    tank.hp = 0;
    rifle.hp = 0;
    c.selection.clear();
    c.selection.add(mine.id);
  }

  // --- Polish 18: a hidden tab replays a reload's history with the fast catch-up ---
  const hp = p as unknown as {
    advanceHidden(): void;
    replayTarget(): number;
    catchUpFrame(target: number): void;
    loop: { update(now: number): void; stepAvailable(max?: number): number };
  };
  const calls: string[] = [];
  const realUpdate = hp.loop.update.bind(hp.loop);
  const realStep = hp.loop.stepAvailable.bind(hp.loop);
  hp.loop.update = () => void calls.push('update');
  hp.loop.stepAvailable = () => (calls.push('stepAvailable'), 0);
  hp.replayTarget = () => sim.tick + 500;
  hp.catchUpFrame = (target: number) => void calls.push(`catchUp ${target - sim.tick}`);
  hp.advanceHidden();
  check(calls.join() === 'catchUp 500', `hidden + replaying: the catch-up runs, not the paced update (${calls.join()})`);
  calls.length = 0;
  hp.replayTarget = () => -1;
  hp.advanceHidden();
  // Playtest 9: the frame-paced update() took no step on a TICK that arrived ms after the last
  // submission, so a hidden tab ran every peer's match at ~4 ticks/s. Live, it steps every tick at once.
  check(calls.join() === 'stepAvailable', `hidden + live: every received tick is stepped at once (${calls.join()})`);
  hp.loop.update = realUpdate;
  hp.loop.stepAvailable = realStep;

  // --- Playtest 4 batch 2: G + minimap left-click is an attack-move ---
  const { DESELECT_NUDGE } = await import('../controller');
  me.radarOnline = true;
  c.selection.clear();
  c.selection.add(mine.id);
  p.attackMoveArmed = true;
  const mmSent: { type: string; attackMove?: boolean }[] = [];
  queued.issue = (cmd) => {
    mmSent.push(cmd as { type: string; attackMove?: boolean });
    return realIssue(cmd);
  };
  const camBefore = { x: c.cam.x, y: c.cam.y };
  const gave = c.minimapJump(100, 50, 200);
  queued.issue = realIssue;
  check(
    gave && !p.attackMoveArmed && mmSent.some((m) => m.type === 'MOVE' && m.attackMove === true) && c.cam.x === camBefore.x && c.cam.y === camBefore.y,
    `G + minimap click attack-moves without panning (gave ${gave}, sent ${JSON.stringify(mmSent)})`,
  );
  check(c.minimapJump(100, 50, 200) === false, 'a plain minimap click still just moves the camera');

  // --- With Simple controls the right button is a plain move on the minimap as on the ground; G first fights on the way ---
  c.setSimpleControls(true);
  c.selection.clear();
  c.selection.add(mine.id);
  p.attackMoveArmed = false;
  const rmSent: { type: string; attackMove?: boolean }[] = [];
  queued.issue = (cmd) => {
    rmSent.push(cmd as { type: string; attackMove?: boolean });
    return realIssue(cmd);
  };
  c.minimapCommand(100, 50, 200, false);
  check(rmSent.length === 1 && rmSent[0].type === 'MOVE' && !rmSent[0].attackMove, `simple controls: a right-click on the minimap is a plain move, as on the ground (sent ${JSON.stringify(rmSent)})`);
  check(/without a fight/.test(hintText()), `simple controls: the first one says what it does (hint: ${hintText()})`);
  (p as unknown as { retreatExplained: boolean }).retreatExplained = false;
  p.attackMoveArmed = true;
  c.minimapCommand(100, 50, 200, false);
  queued.issue = realIssue;
  check(rmSent.length === 2 && rmSent[1].attackMove === true && !p.attackMoveArmed, `simple controls: G, then a right-click on the minimap attack-moves (sent ${JSON.stringify(rmSent)})`);

  // --- Polish loop 59: an armed MOVE (retreat) makes the minimap order a plain move, and is used up ---
  {
    const pm = p as unknown as { plainMoveArmed: boolean; retreatExplained: boolean };
    const mvSent: { type: string; attackMove?: boolean }[] = [];
    queued.issue = (cmd) => {
      mvSent.push(cmd as { type: string; attackMove?: boolean });
      return realIssue(cmd);
    };
    c.armPlainMove(true);
    c.minimapCommand(100, 50, 200, false);
    check(
      mvSent.length === 1 && mvSent[0].type === 'MOVE' && !mvSent[0].attackMove && !pm.plainMoveArmed,
      `MOVE armed + minimap right-click: a plain move, and MOVE is disarmed (sent ${JSON.stringify(mvSent)}, armed ${pm.plainMoveArmed})`,
    );
    mvSent.length = 0;
    c.armPlainMove(true);
    const camAt = { x: c.cam.x, y: c.cam.y };
    const tapGave = c.minimapJump(100, 50, 200);
    queued.issue = realIssue;
    check(
      tapGave && mvSent.length === 1 && !mvSent[0].attackMove && !pm.plainMoveArmed && c.cam.x === camAt.x && c.cam.y === camAt.y,
      `MOVE armed + minimap tap orders the retreat instead of panning (gave ${tapGave}, sent ${JSON.stringify(mvSent)})`,
    );
    pm.retreatExplained = false; // the double-click retreat check below asserts the first-time note
  }

  // --- Playtest 6: one-tap ATTACK: the camera follows the army until the player moves it ---
  {
    const fp = p as unknown as { following: boolean; followArmy(dt: number): void; attackGroup: number[] };
    // Polish loop 43: below ATTACK_READY_UNITS the first ATTACK (E key) only asks; the second sends.
    c.attackWithArmy();
    check(!fp.following && /press E again to attack/.test(hintText()), `a small-force ATTACK asks first (hint: ${hintText()})`);
    c.attackWithArmy();
    check(fp.following && fp.attackGroup.length > 0, `ATTACK follows the army (following ${fp.following}, group ${fp.attackGroup.length})`);
    fp.followArmy(16);
    check(fp.following, 'still following on the next frame');
    c.cam.x += 300;
    fp.followArmy(16);
    check(!fp.following, 'a camera move by the player stops the follow');
    c.toggleFollowArmy(true);
    check(fp.following, 'the Watch army chip follows again');
    // Playtest 10 (phone): a followed army wiped out left the view parked on empty fog. It heads home.
    {
      const wp = p as unknown as { followCam: unknown; wipeReturn: { atMs: number } | null; noticeAttackWiped(): void; returnHomeAfterWipe(): void };
      fp.followArmy(16);
      const group = fp.attackGroup.map((id) => c.sim.getEntity(id)!).filter(Boolean);
      const hps = group.map((e) => e.hp);
      for (const e of group) e.hp = 0;
      wp.noticeAttackWiped();
      check(!fp.following && wp.wipeReturn !== null, 'wiped while following: a return home is pending');
      const parked = { x: c.cam.x, y: c.cam.y };
      wp.returnHomeAfterWipe();
      check(c.cam.x === parked.x && c.cam.y === parked.y, 'wiped: the camera waits for the notice before heading home');
      wp.wipeReturn!.atMs = 0;
      wp.returnHomeAfterWipe();
      const homeAt = { x: c.cam.x, y: c.cam.y };
      c.centerOnHome();
      check(homeAt.x === c.cam.x && homeAt.y === c.cam.y && (homeAt.x !== parked.x || homeAt.y !== parked.y), 'wiped: the camera returns to base');
      group.forEach((e, i) => (e.hp = hps[i]));
    }
    c.toggleFollowArmy(false);
    c.selection.clear();
  }

  // --- Playtest 6: Deploy on a moving MCV stops it, then deploys once it is idle ---
  {
    const mcv2 = sp.spawnUnitNear(me, me.techTree.units.mcv, yard);
    mcv2.order = 'move';
    c.selection.clear();
    c.selection.add(mcv2.id);
    const dSent: { type: string }[] = [];
    queued.issue = (cmd) => {
      dSent.push(cmd as { type: string });
      return realIssue(cmd);
    };
    c.deploySelected();
    check(dSent.length === 1 && dSent[0].type === 'STOP' && (p as unknown as { pendingDeployId: number | null }).pendingDeployId === mcv2.id, `deploy on a moving MCV stops it first (sent ${JSON.stringify(dSent)})`);
    mcv2.order = 'idle';
    (p as unknown as { afterStep(cmds: readonly unknown[]): void }).afterStep([]);
    queued.issue = realIssue;
    check(dSent.some((m) => m.type === 'BUILD_STRUCTURE') && (p as unknown as { pendingDeployId: number | null }).pendingDeployId === null, `once idle it deploys (sent ${JSON.stringify(dSent)})`);
    mcv2.hp = 0;
    c.selection.clear();
  }

  // --- Playtest 4 batch 3: a minimap click with the radar offline says why ---
  me.radarOnline = false;
  p.hint = null;
  const camOff = { x: c.cam.x, y: c.cam.y };
  check(c.minimapJump(10, 10, 200) === true && c.cam.x === camOff.x && c.cam.y === camOff.y, 'radar offline: a minimap click does not pan (and starts no drag)');
  check(/Radar Dome|Radar offline/.test(hintText()), `radar offline: a minimap left-click explains (hint: ${hintText()})`);
  p.hint = null;
  const offSent: unknown[] = [];
  queued.issue = (cmd) => {
    offSent.push(cmd);
    return realIssue(cmd);
  };
  c.minimapCommand(100, 50, 200, false);
  queued.issue = realIssue;
  check(offSent.length === 0 && /Radar Dome|Radar offline/.test(hintText()), `radar offline: a minimap right-click explains, no order (hint: ${hintText()})`);

  // --- Polish loop 31: a defeated nation watching alone, and a finished match, get the whole map ---
  {
    const view = () => (p as unknown as { viewVisibility(): Uint8Array }).viewVisibility();
    check(view().some((v) => v !== 2), 'running, not defeated: own vision only');
    me.defeated = true;
    p.hint = null;
    check(c.minimapJump(10, 10, 200) === false, 'defeated in a free-for-all: a minimap click pans (no radar needed)');
    check(!/Radar Dome|Radar offline/.test(hintText()), `defeated: no Radar Dome advice (hint: ${hintText()})`);
    check(view().every((v) => v === 2), 'defeated in a free-for-all: the whole map is revealed');
    me.defeated = false;
    check(view().some((v) => v !== 2), 'back to own vision once not defeated');
    const phase = sim.state.phase;
    (sim.state as { phase: string }).phase = 'finished';
    p.hint = null;
    check(c.minimapJump(10, 10, 200) === false && !/Radar Dome/.test(hintText()), `finished: a minimap click pans, radar or not (hint: ${hintText()})`);
    // A unit in tiles the player never saw can be picked once the map is revealed.
    const foe = sim.state.entities.find((e) => e.ownerId === 'ai' && e.kind === 'unit' && e.hp > 0);
    if (foe) {
      c.centerOnTile(foe.x / S, foe.y / S);
      const s2 = gridToScreen(c.cam, foe.x / S, foe.y / S);
      check(p.pick(s2.x, s2.y - 4 * c.cam.zoom)?.id === foe.id, 'finished: a revealed enemy unit can be clicked');
      (sim.state as { phase: string }).phase = phase;
      check(p.pick(s2.x, s2.y - 4 * c.cam.zoom)?.id !== foe.id, 'running: the same fogged enemy unit cannot be clicked');
    }
    (sim.state as { phase: string }).phase = phase;
  }
  me.radarOnline = true;

  // --- Polish loop 31: unit groups list the Barracks first, then the War Factory; cheapest units first ---
  {
    g.addEventListener ??= () => {}; // the HUD snapshot reads the audio settings (window listeners)
    const groups = c.buildHudSnapshot().unitGroups;
    const order = groups.map((g) => g.producerType);
    check(order[0] === 'barracks' && order[1] === 'war_factory', `unit groups: Barracks, then War Factory (got ${order.join(', ')})`);
    for (const g of groups) {
      const costs = g.units.map((u) => u.cost);
      check(costs.every((v, i) => i === 0 || costs[i - 1] <= v), `unit group ${g.producerType}: cheapest first (${costs.join(', ')})`);
    }
  }

  // --- Playtest 4 batch 2: classic left-click on empty ground explains the deselect ---
  c.setSimpleControls(false);
  c.selection.clear();
  c.selection.add(mine.id);
  p.hint = null;
  const empty = groundNear(Math.floor(mine.x / S) - 3, Math.floor(mine.y / S) - 3);
  check(p.pick(empty.x, empty.y) === null, 'setup: empty ground to click');
  (p as unknown as { clickSelect(sx: number, sy: number, additive: boolean): void }).clickSelect(empty.x, empty.y, false);
  check(c.selection.size === 0 && hintText() === DESELECT_NUDGE, `classic deselect on the ground says how to move (hint: ${hintText()})`);
  // Playtest 10: Simple controls, nothing selected, a left-click on the ground said nothing.
  {
    const { SELECT_FIRST_NUDGE } = await import('../controller');
    c.setSimpleControls(true);
    c.selection.clear();
    p.hint = null;
    (p as unknown as { clickSelect(sx: number, sy: number, additive: boolean): void }).clickSelect(empty.x, empty.y, false);
    check(hintText() === SELECT_FIRST_NUDGE, `simple controls: an empty-ground click with nothing selected says to select units first (hint: ${hintText()})`);
    c.setSimpleControls(false);
  }

  // --- Polish loop 21: wheel / trackpad camera, middle-drag pan, R / V tools ---
  const { wheelIntent } = await import('../controller');
  const wheel = (deltaX: number, deltaY: number, extra: { ctrlKey?: boolean; deltaMode?: number } = {}) => ({
    deltaX,
    deltaY,
    deltaMode: extra.deltaMode ?? 0,
    ctrlKey: extra.ctrlKey ?? false,
    clientX: 400,
    clientY: 300,
    preventDefault() {},
  });
  check(wheelIntent(wheel(0, 4.5), Infinity) === 'pan', 'a trackpad scroll step pans');
  check(wheelIntent(wheel(12, 3), Infinity) === 'pan', 'a sideways trackpad scroll pans');
  check(wheelIntent(wheel(0, 3, { ctrlKey: true }), 0) === 'zoom', 'a pinch zooms');
  check(wheelIntent(wheel(0, 3, { deltaMode: 1 }), Infinity) === 'zoom', 'a line-mode wheel zooms');
  check(wheelIntent(wheel(0, 100), Infinity) === 'zoom', 'a mouse wheel notch zooms');
  check(wheelIntent(wheel(0, 100), 50) === 'pan', 'a fast trackpad swipe keeps panning');
  // Playtest 12: a quick flick's first step (no pan before it) is a big integer: the trackpad's legacy delta says so.
  check(wheelIntent({ ...wheel(0, 48), wheelDeltaY: -144 }, Infinity) === 'pan', 'a fast trackpad flick (wheelDeltaY -3 x deltaY) pans from its first step');
  check(wheelIntent({ ...wheel(0, 100), wheelDeltaY: -120 }, Infinity) === 'zoom', 'a mouse notch (wheelDeltaY -120) zooms');
  check(wheelIntent({ ...wheel(0, 40), wheelDeltaY: -120 }, Infinity) === 'zoom', 'a Mac mouse notch (40 px, wheelDeltaY -120) zooms');
  c.cam.viewW = 800;
  c.cam.viewH = 600;
  c.cam.zoom = 1;
  c.centerOnTile(Math.floor(sim.state.width / 2), Math.floor(sim.state.height / 2));
  const cam0 = { x: c.cam.x, y: c.cam.y, zoom: c.cam.zoom };
  p.lastWheelPanMs = -Infinity;
  p.onWheel(wheel(30, 20));
  check(c.cam.zoom === cam0.zoom && c.cam.x > cam0.x && c.cam.y > cam0.y, `a two-finger scroll pans without zooming (cam ${c.cam.x},${c.cam.y} zoom ${c.cam.zoom})`);
  p.lastWheelPanMs = -Infinity;
  p.onWheel(wheel(0, -3, { ctrlKey: true }));
  check(c.cam.zoom > cam0.zoom, 'a pinch zooms in');
  c.cam.zoom = 1;
  const cam1 = { x: c.cam.x, y: c.cam.y };
  p.onMouseDown({ button: 1, clientX: 400, clientY: 300, shiftKey: false, altKey: false, preventDefault() {} });
  p.onMouseMove({ clientX: 360, clientY: 280, shiftKey: false });
  p.onMouseUp({ button: 1, clientX: 360, clientY: 280, shiftKey: false });
  check(Math.abs(c.cam.x - (cam1.x + 40)) < 1e-6 && Math.abs(c.cam.y - (cam1.y + 20)) < 1e-6, `a middle-drag pans with the pointer (cam ${c.cam.x - cam1.x},${c.cam.y - cam1.y})`);
  p.onMouseMove({ clientX: 300, clientY: 200, shiftKey: false });
  check(Math.abs(c.cam.x - (cam1.x + 40)) < 1e-6, 'the pan stops on mouse-up');
  check(p.drag === null, 'a middle-drag starts no box-select');
  const press = (k: string) => p.onKeyDown({ key: k, code: `Key${k.toUpperCase()}`, target: null, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault() {} });
  if (c.cursorMode !== 'normal') c.toggleCursorMode(c.cursorMode as 'repair' | 'sell');
  press('r');
  check(c.cursorMode === 'repair', 'R arms the repair tool');
  press('n');
  check(c.cursorMode === 'sell', 'N switches to the sell tool');
  press('n');
  check(c.cursorMode === 'normal', 'N again turns the sell tool off');

  // --- Polish 25: a Simple-controls ground click sends an armed army as an attack-move ---
  if (c.cursorMode !== 'normal') c.toggleCursorMode(c.cursorMode as 'repair' | 'sell');
  c.setSimpleControls(true);
  p.attackMoveArmed = false;
  c.selection.clear();
  c.selection.add(mine.id);
  const scSent: { type: string; attackMove?: boolean }[] = [];
  queued.issue = (cmd) => {
    scSent.push(cmd as { type: string; attackMove?: boolean });
    return realIssue(cmd);
  };
  const scGround = groundNear(Math.floor(mine.x / S) + 5, Math.floor(mine.y / S) + 5);
  p.onMouseDown({ button: 0, clientX: scGround.x, clientY: scGround.y, shiftKey: false, altKey: false, preventDefault() {} });
  p.onMouseUp({ button: 0, clientX: scGround.x, clientY: scGround.y, shiftKey: false });
  queued.issue = realIssue;
  c.setSimpleControls(false);
  check(scSent.some((m) => m.type === 'MOVE' && m.attackMove === true), `Simple controls: a ground click attack-moves an armed army (sent ${JSON.stringify(scSent)})`);

  // --- Polish 33: Simple controls: Shift + right-click on the ground queues a waypoint (keeps the selection) ---
  c.setSimpleControls(true);
  c.selection.clear();
  c.selection.add(mine.id);
  const shSent: { type: string; queue?: boolean }[] = [];
  queued.issue = (cmd) => {
    shSent.push(cmd as { type: string; queue?: boolean });
    return realIssue(cmd);
  };
  p.onMouseDown({ button: 2, clientX: scGround.x, clientY: scGround.y, shiftKey: true, altKey: false, preventDefault() {} });
  queued.issue = realIssue;
  c.setSimpleControls(false);
  check(c.selection.has(mine.id), 'Simple controls: Shift + right-click on the ground keeps the selection');
  check(shSent.some((m) => m.type === 'MOVE' && m.queue === true), `Simple controls: Shift + right-click queues a MOVE (sent ${JSON.stringify(shSent)})`);

  // --- Loop 341: a right-click on the ground sends the units, whatever the setting ---
  for (const simple of [false, true]) {
    const name = simple ? 'Simple controls' : 'classic controls';
    const sent: { type: string; attackMove?: boolean; queue?: boolean; unitIds?: number[] }[] = [];
    queued.issue = (cmd) => {
      sent.push(cmd as (typeof sent)[number]);
      return realIssue(cmd);
    };
    c.setSimpleControls(simple);
    c.selection.clear();
    c.selection.add(mine.id);
    const right = () => p.onMouseDown({ button: 2, clientX: scGround.x, clientY: scGround.y, shiftKey: false, altKey: false, preventDefault() {} });
    right();
    check(sent.length === 1 && sent[0].type === 'MOVE' && sent[0].unitIds?.join() === String(mine.id) && !sent[0].attackMove && !sent[0].queue, `${name}: a right-click on the ground is a plain move (sent ${JSON.stringify(sent)})`);
    check(c.selection.has(mine.id), `${name}: and the unit stays selected`);
    press('Escape');
    check(c.selection.size === 0, `${name}: Esc lets go of it`);
    // Armed orders are still put away by the right button, not carried out.
    c.selection.add(mine.id);
    sent.length = 0;
    p.attackMoveArmed = true;
    right();
    check(!p.attackMoveArmed && sent.length === 0 && c.selection.has(mine.id), `${name}: with attack-move armed a right-click only puts it away`);
    // A building that is only looked at has nobody to send.
    const plant = place('power_plant');
    c.selection.clear();
    c.selection.add(plant.id);
    right();
    check(sent.length === 0 && c.selection.has(plant.id) === !simple, `${name}: a right-click with only a Power Plant selected (${c.selection.size} selected)`);
    queued.issue = realIssue;
  }
  c.setSimpleControls(false);
  (p as unknown as { retreatExplained: boolean }).retreatExplained = false;
  c.selection.clear();
  c.selection.add(mine.id);

  // --- Polish 43: Simple controls and touch have a plain move (a retreat that does not stop to fight) ---
  {
    const pm = p as unknown as { plainMoveArmed: boolean; lastGroundOrder: unknown; retreatExplained: boolean };
    const mvSent: { type: string; attackMove?: boolean }[] = [];
    queued.issue = (cmd) => {
      mvSent.push(cmd as { type: string; attackMove?: boolean });
      return realIssue(cmd);
    };
    const click = (ctrlKey = false) => {
      p.onMouseDown({ button: 0, clientX: scGround.x, clientY: scGround.y, shiftKey: false, altKey: false, ctrlKey, metaKey: false, preventDefault() {} });
      p.onMouseUp({ button: 0, clientX: scGround.x, clientY: scGround.y, shiftKey: false, ctrlKey, metaKey: false });
    };
    c.setSimpleControls(true);
    c.selection.clear();
    c.selection.add(mine.id);
    pm.lastGroundOrder = null;
    p.hint = null;
    click();
    click();
    const moves = mvSent.filter((m) => m.type === 'MOVE');
    check(
      moves.length === 2 && moves[0].attackMove === true && moves[1].attackMove === undefined,
      `Simple controls: a double-click on the ground sends a plain MOVE (sent ${JSON.stringify(mvSent)})`,
    );
    check(/Retreating: units will not stop to fight/.test(hintText()), `the first retreat says what it does (hint: ${hintText()})`);
    mvSent.length = 0;
    pm.lastGroundOrder = null;
    click(true);
    check(mvSent.length === 1 && mvSent[0].type === 'MOVE' && mvSent[0].attackMove === undefined, `Simple controls: Ctrl + click sends a plain MOVE (sent ${JSON.stringify(mvSent)})`);
    pm.lastGroundOrder = null;
    // Touch: MOVE arms one plain move for the next tap; the tap after it attack-moves again.
    (p as unknown as { touchInput: boolean }).touchInput = true;
    mvSent.length = 0;
    c.armPlainMove();
    check(pm.plainMoveArmed, 'MOVE arms a plain move');
    p.tap(scGround.x, scGround.y, false);
    check(!pm.plainMoveArmed, 'the tap uses it up');
    p.tap(scGround.x, scGround.y, false);
    check(
      mvSent.length === 2 && mvSent[0].attackMove === undefined && mvSent[1].attackMove === true,
      `touch: MOVE then a tap moves without fighting; the next tap attack-moves (sent ${JSON.stringify(mvSent)})`,
    );
    c.armPlainMove();
    c.cancelArmedAction();
    check(!pm.plainMoveArmed, 'Cancel disarms the plain move');
    c.selection.clear();
    c.armPlainMove();
    check(!pm.plainMoveArmed && /Select your units first/.test(hintText()), `MOVE with nothing selected explains (hint: ${hintText()})`);
    (p as unknown as { touchInput: boolean }).touchInput = false;
    queued.issue = realIssue;
    c.setSimpleControls(false);
    c.selection.add(mine.id);
  }

  // --- Playtest 6: confirming the sale of the last Construction Yard clears its prompt and ends sell mode ---
  {
    const yards = sim.state.entities.filter((e) => e.ownerId === 'me' && e.kind === 'structure' && e.hp > 0 && sim.getStructureDef(e)?.role === 'construction');
    const lastYard = yards[0];
    for (const y of yards.slice(1)) y.hp = 0;
    if (c.cursorMode !== 'sell') c.toggleCursorMode('sell');
    c.centerOnTile(lastYard.x / S + lastYard.tileW / 2, lastYard.y / S + lastYard.tileH / 2);
    const at2 = gridToScreen(c.cam, lastYard.x / S + lastYard.tileW / 2, lastYard.y / S + lastYard.tileH / 2);
    const applyTool = (p as unknown as { applyTool(x: number, y: number): void }).applyTool.bind(c);
    const sells: string[] = [];
    queued.issue = (cmd) => {
      sells.push((cmd as { type: string }).type);
      return realIssue(cmd);
    };
    p.hint = null;
    applyTool(at2.x, at2.y);
    check(/again to confirm/.test(hintText()) && sells.length === 0 && c.cursorMode === 'sell', `last yard: the first tap asks to confirm (hint: ${hintText()})`);
    applyTool(at2.x, at2.y);
    queued.issue = realIssue;
    check(sells.includes('SELL'), 'last yard: the second tap sells it');
    check(!/again to confirm/.test(hintText()), `last yard: the confirm prompt is gone once sold (hint: ${hintText()})`);
    check(c.cursorMode === 'normal', 'last yard: sell mode ends once it is sold');
  }

  // --- Polish 39: AZERTY select-army by position; AltGr brackets change speed, not a group ---
  {
    const kp = p as unknown as { keys: Set<string>; offline: boolean; groups: Map<number, number[]>; loop: { speedPct: number; setSpeedPct(n: number): number } };
    kp.offline = true;
    c.togglePause(false);
    const soldier = sp.spawnUnitNear(me, me.techTree.units[armedId!], yard);
    const ev = (key: string, code: string, mods: { ctrlKey?: boolean; altKey?: boolean; altGr?: boolean } = {}) => ({
      key,
      code,
      target: null,
      shiftKey: false,
      metaKey: false,
      ctrlKey: !!mods.ctrlKey,
      altKey: !!mods.altKey,
      getModifierState: (m: string) => m === 'AltGraph' && !!mods.altGr,
      preventDefault() {},
    });
    c.selection.clear();
    kp.keys.clear();
    p.onKeyDown(ev('a', 'KeyQ'));
    check(c.selection.has(soldier.id), 'AZERTY: physical KeyQ (prints a) selects the army');
    check(kp.keys.size === 0, 'AZERTY: physical KeyQ does not pan');
    c.selection.clear();
    p.onKeyDown(ev('q', 'KeyA'));
    check(kp.keys.has('KeyA') && c.selection.size === 0, 'AZERTY: printed Q on physical KeyA pans (not select-army)');
    kp.keys.clear();
    // Polish loop 53: macOS sends no keyup for W let go while Cmd is held (Cmd+click mid-pan).
    p.onKeyDown(ev('w', 'KeyW'));
    check(kp.keys.has('KeyW'), 'setup: W pans');
    p.onKeyDown({ ...ev('Meta', 'MetaLeft'), metaKey: true });
    p.onKeyUp({ key: 'Meta', code: 'MetaLeft', shiftKey: false });
    check(kp.keys.size === 0, `releasing Cmd drops a pan key whose keyup macOS never sent (${[...kp.keys].join(',')})`);
    kp.keys.clear();
    // Polish loop 53: selecting own units plays the select blip; re-selecting the same set does not.
    {
      const au = (p as unknown as { audio: { unitSelected(): void } }).audio;
      const real = au.unitSelected.bind(au);
      let cues = 0;
      au.unitSelected = () => {
        cues++;
      };
      c.selection.clear();
      c.selectArmy();
      check(c.selection.has(soldier.id) && cues === 1, `selecting the army plays the select cue once (${cues})`);
      c.selectArmy();
      check(cues === 1, `re-selecting the same army is silent (${cues})`);
      c.selection.clear();
      check(cues === 1, 'clearing the selection is silent');
      au.unitSelected = real;
    }
    // Playtest 13: the touch ARMY button looks at an army hidden under the phone's bottom chips / tiles.
    {
      const sx = soldier.x / S;
      const sy = soldier.y / S;
      c.centerOnTile(sx, sy);
      for (let i = 0; i < 400 && gridToScreen(c.cam, sx, sy).y < c.cam.viewH - 60; i++) c.cam.y -= 4;
      const hidden = gridToScreen(c.cam, sx, sy).y;
      check(hidden >= c.cam.viewH - 64 && hidden <= c.cam.viewH, `setup: the soldier sits in the bottom HUD band (y ${hidden.toFixed(0)})`);
      c.selection.clear();
      c.selectArmy(true);
      const after = gridToScreen(c.cam, sx, sy).y;
      check(c.selection.has(soldier.id) && after < c.cam.viewH - 180, `touch ARMY centres on an army under the bottom HUD (y ${after.toFixed(0)} of ${c.cam.viewH})`);
      c.selection.clear();
    }
    c.selection.add(soldier.id);
    p.onKeyDown(ev('8', 'Digit8', { ctrlKey: true }));
    const g8 = [...(kp.groups.get(8) ?? [])];
    check(g8.includes(soldier.id), 'setup: Ctrl+8 assigns group 8');
    c.selection.clear();
    kp.loop.setSpeedPct(100);
    // Windows German: AltGr+8 = '[' (Ctrl+Alt); Mac German: Option+5 = '[' (Alt); AltGraph modifier state.
    p.onKeyDown(ev('[', 'Digit8', { ctrlKey: true, altKey: true }));
    check(kp.loop.speedPct === 75, `AltGr+8 '[' slows the game (speed ${kp.loop.speedPct})`);
    check(JSON.stringify(kp.groups.get(8) ?? []) === JSON.stringify(g8), "AltGr+8 '[' leaves group 8 alone");
    p.onKeyDown(ev(']', 'Digit9', { ctrlKey: true, altKey: true, altGr: true }));
    check(kp.loop.speedPct === 100, `AltGr+9 ']' speeds the game up (speed ${kp.loop.speedPct})`);
    check(!kp.groups.has(9), "AltGr+9 ']' assigns no group 9");
    p.onKeyDown(ev('[', 'Digit5', { altKey: true }));
    check(kp.loop.speedPct === 75 && !kp.groups.has(5), `Mac Option+5 '[' slows the game, no group 5 (speed ${kp.loop.speedPct})`);
    p.onKeyDown(ev('§', 'Digit6', { ctrlKey: true, altKey: true, altGr: true }));
    check(!kp.groups.has(6), 'another AltGr symbol on a digit assigns no group');
    kp.loop.setSpeedPct(100);
    p.onKeyDown(ev(']', 'BracketRight'));
    check(kp.loop.speedPct === 150, `US: ] speeds the game up (speed ${kp.loop.speedPct})`);
    kp.loop.setSpeedPct(100);
  }

  // --- Polish 39: diplomacy offer toasts count in wall seconds (skirmish speed) and freeze while paused ---
  {
    type DipEv = { kind: string; key: string; title: string; tone: 'info'; expiresInS?: number; frozen?: boolean };
    const dp = p as unknown as { emitDiplomacy(ev: DipEv): void; loop: { setSpeedPct(n: number): number } };
    const got: DipEv[] = [];
    const off = c.onDiplomacyEvent((ev) => got.push(ev as DipEv));
    c.togglePause(false);
    dp.loop.setSpeedPct(200);
    dp.emitDiplomacy({ kind: 'proposal_in', key: 'dip-p-x', title: 'X proposes an alliance', tone: 'info', expiresInS: 60 });
    check(got.at(-1)?.expiresInS === 30 && !got.at(-1)?.frozen, `at 2x a 60 s offer shows 30 wall seconds (got ${got.at(-1)?.expiresInS})`);
    c.togglePause(true);
    check(got.at(-1)?.key === 'dip-p-x' && got.at(-1)?.frozen === true && got.at(-1)?.expiresInS === 60, `pausing freezes the offer toast (got ${JSON.stringify(got.at(-1))})`);
    c.togglePause(false);
    check(got.at(-1)?.frozen !== true && got.at(-1)?.expiresInS === 30, `resuming restarts its countdown in wall seconds (got ${JSON.stringify(got.at(-1))})`);
    dp.emitDiplomacy({ kind: 'proposal_lapsed', key: 'dip-p-x', title: 'Lapsed', tone: 'info' });
    const n = got.length;
    c.togglePause(true);
    c.togglePause(false);
    check(got.length === n, 'a settled offer is not re-shown on pause / resume');
    // Playtest 8: an online lockstep stall freezes offer toasts like the game clock (game seconds).
    const ds = p as unknown as { setOffersStalled(s: boolean): void };
    dp.loop.setSpeedPct(100);
    dp.emitDiplomacy({ kind: 'proposal_in', key: 'dip-p-y', title: 'Y proposes an alliance', tone: 'info', expiresInS: 48 });
    ds.setOffersStalled(true);
    const st = got.at(-1) as DipEv & { reemit?: boolean };
    check(st?.key === 'dip-p-y' && st.frozen === true && st.expiresInS === 48 && st.reemit === true, `a stall freezes the offer toast (got ${JSON.stringify(st)})`);
    ds.setOffersStalled(false);
    check(got.at(-1)?.frozen !== true && got.at(-1)?.expiresInS === 48, `the stall ending restarts it from the game seconds left (got ${JSON.stringify(got.at(-1))})`);
    dp.emitDiplomacy({ kind: 'proposal_lapsed', key: 'dip-p-y', title: 'Lapsed', tone: 'info' });
    off();
  }

  // --- Polish 44: a role change re-emits open offer toasts, so their buttons follow the live roles ---
  {
    type DipEv = { kind: string; key: string; title: string; tone: 'info'; expiresInS?: number; reemit?: boolean };
    const dp = p as unknown as { emitDiplomacy(ev: DipEv): void; afterStep(cmds: unknown[]): void };
    const got: DipEv[] = [];
    const off = c.onDiplomacyEvent((ev) => got.push(ev as DipEv));
    c.togglePause(false);
    const seat = sim.findSeat('me')!;
    const roles = seat.roles;
    dp.afterStep([]);
    dp.emitDiplomacy({ kind: 'proposal_in', key: 'dip-p-z', title: 'Z proposes an alliance', tone: 'info', expiresInS: 60 });
    const n = got.length;
    dp.afterStep([]);
    check(got.length === n, 'no re-emit while the roles stay the same');
    const wasPresident = c.canActDiplomacy();
    seat.roles = wasPresident ? roles & ~1 : roles | 1; // ROLE_PRESIDENT
    check(c.canActDiplomacy() !== wasPresident, 'setup: the President role moved');
    dp.afterStep([]);
    check(got.slice(n).filter((e) => e.key === 'dip-p-z' && e.reemit === true).length === 1, `losing / gaining President re-emits the open offer toast (got ${JSON.stringify(got.slice(n))})`);
    seat.roles = roles;
    dp.afterStep([]);
    dp.emitDiplomacy({ kind: 'proposal_lapsed', key: 'dip-p-z', title: 'Lapsed', tone: 'info' });
    off();
  }

  // --- Polish 42: T aims the next ready support power (wrapping); E is the one-tap ATTACK ---
  {
    c.togglePause(false);
    p.attackMoveArmed = false;
    if (c.placingType) c.cancelPlacement();
    // Playtest 12: a ready superweapon is aimed first, then the support powers in order.
    const ids = [me.techTree.superweapon.id, ...me.techTree.supportPowers.map((x) => x.id)];
    const ready = new Set(ids);
    const sim2 = sim as unknown as { isPowerReady: (pid: string, id: string) => boolean };
    const realReady = sim2.isPowerReady.bind(sim);
    sim2.isPowerReady = (_pid, id) => ready.has(id);
    p.powerTarget = null;
    const seen: (string | null)[] = [];
    for (let i = 0; i < ids.length; i++) {
      key('t');
      seen.push(p.powerTarget);
    }
    check(JSON.stringify(seen) === JSON.stringify(ids), `T steps through the ready powers in order (got ${JSON.stringify(seen)})`);
    key('t');
    check(p.powerTarget === ids[0], 'T after the last ready power wraps to the first');
    ready.clear();
    ready.add(ids[1]);
    p.powerTarget = null;
    key('t');
    check(p.powerTarget === ids[1], 'T skips powers that are not ready');
    key('t');
    check(p.powerTarget === null, 'with one ready power, T again puts it away');
    ready.clear();
    p.hint = null;
    key('t');
    check(p.powerTarget === null && /No support power is ready/.test(hintText()), `T with nothing ready says so (hint: ${hintText()})`);
    sim2.isPowerReady = realReady;
    c.selection.clear();
    key('e');
    // Polish loop 43: a small force (below ATTACK_READY_UNITS) asks first; E again sends it.
    check(c.selection.size === 0 && /press E again to attack/.test(hintText()), `E with a small force asks first (hint: ${hintText()})`);
    key('e');
    const army = sim.state.entities.filter((e) => e.ownerId === 'me' && e.kind === 'unit' && e.hp > 0 && sim.getUnitDef(e)?.weapon);
    check(army.length > 0 && army.every((u) => c.selection.has(u.id)), 'E selects the army for the ATTACK');
    check(/Attacking with|forming a line|moving up in line/.test(hintText()), `E sends the army in (hint: ${hintText()})`);
    // Playtest 9, loop 112: a mixed army (fast buggy, slow riflemen) leaves for its line slowest first, so the buggy does not reach the enemy alone at the head of a column.
    const pg = p as unknown as { march: { groups: { ids: number[]; leaves: number; sent: boolean }[] } | null };
    const fast = me.techTree.unitIds.find((id) => me.techTree.units[id].weapon && me.techTree.units[id].speed >= 40 && me.techTree.units[id].category === 'vehicle');
    check(!!fast, 'setup: a fast armed vehicle type');
    const buggy = sp.spawnUnitNear(me, me.techTree.units[fast!], yard);
    p.hint = null;
    c.attackWithArmy(true);
    if (pg.march) {
      const group = pg.march.groups.find((g) => g.ids.includes(buggy.id));
      check(!!group && !group.sent && group.leaves > sim.tick, `the fast ${fast} leaves after the slow ones (${JSON.stringify(group)})`);
    } else check(false, `setup: the army gathers first (hint: ${hintText()})`);
  }

  // --- Polish 43: Field orders BUILD of a refinery starts the ghost on the ore-ward spot, with its trip ---
  {
    if (!sim.state.entities.some((e) => e.ownerId === 'me' && e.typeId === 'power_plant' && e.hp > 0)) place('power_plant');
    me.credits = Math.max(me.credits, 5000);
    sim.step([]);
    c.cancelPlacement();
    c.startPlacement('refinery', true);
    const gh = p.currentGhost() as { ok: boolean; x: number; y: number; ore?: { steps: number } | null; suggest?: { x: number; y: number } } | null;
    check(
      c.placingType === 'refinery' && !!gh && gh.ok && !!gh.suggest && gh.x === gh.suggest.x && gh.y === gh.suggest.y,
      `a Field orders refinery BUILD starts the ghost on the suggested spot (ghost ${JSON.stringify(gh && { x: gh.x, y: gh.y, ok: gh.ok, suggest: gh.suggest })})`,
    );
    check(!!gh?.ore && gh.ore.steps <= 4, `the refinery ghost shows a short trip to ore there (${JSON.stringify(gh?.ore)})`);
    c.cancelPlacement();
    c.startPlacement('power_plant', true);
    const pg = p.currentGhost() as { ore?: unknown; suggest?: unknown } | null;
    // Playtest 9: other structures get a suggested spot too, but no ore trip.
    check(!!pg && pg.ore === undefined && pg.suggest !== undefined, 'other structures get a suggested spot but no ore trip');
    c.cancelPlacement();
  }

  // --- Esc and the Controls card ---
  {
    const key = (k: string) => p.onKeyDown({ key: k, code: k === '?' ? 'Slash' : k, target: null, shiftKey: k === '?', metaKey: false, ctrlKey: false, altKey: false, preventDefault() {} });
    me.credits = Math.max(me.credits, 5000);
    c.toggleControls(true);
    c.startPlacement('power_plant');
    key('Escape');
    check(!p.controlsOpen && c.placingType === 'power_plant', 'Esc closes the Controls card first');
    key('Escape');
    check(c.placingType === null, 'a second Esc cancels the placement');
    key('?');
    check(p.controlsOpen, '? opens the Controls card');
    key('?');
    check(!p.controlsOpen, '? again closes it');
  }

  // --- First minute: Field orders' Build is one press, and a double-click is one order ---
  {
    const first = new GameController({ ...cfg, matchId: 'SKIRMISH-ONEPRESS' }, 'me', []);
    first.sim.step([]);
    first.setViewSize(1600, 900);
    const sent: { type: string; position?: { x: number; y: number } }[] = [];
    (first as unknown as { issue(cmd: { type: string }): boolean }).issue = (cmd) => (sent.push(cmd), true);
    first.buildFromOrders('power_plant');
    first.buildFromOrders('power_plant');
    check(sent.length === 1 && sent[0].type === 'BUILD_STRUCTURE' && first.placingType === null, `one press on Build is one order and arms nothing (${sent.length} sent, placing ${first.placingType})`);
    check(Object.keys(sent[0]?.position ?? {}).join() === 'x,y', 'the order carries a plain position');
    first.dispose();
  }

  // --- Polish 52: the wipe counter names only a power that damages defences ---
  {
    const gc = new GameController({ ...cfg, matchId: 'SKIRMISH-DE', players: [{ ...cfg.players[0], countryId: 'germany' }, cfg.players[1]] }, 'me', [{ playerId: 'ai', difficulty: 'easy' }]);
    const gp = gc as unknown as { strikeOptions(): { power: string | null; superweapon: string | null } };
    const so = gp.strikeOptions();
    const killer: AttackKiller = { name: 'Gun Turrets', count: 9, kind: 'structure', cls: 'structure' };
    const text = attackCounterText(killer, so.power, so.superweapon);
    check(so.power === null && !/Emergency Repair/.test(text), `Germany with only a yard: no Emergency Repair as the counter (${JSON.stringify(so)}: ${text})`);
    const gme = gc.sim.getPlayer('me');
    const gyard = gc.sim.state.entities.find((e) => e.ownerId === 'me' && e.typeId === 'construction_yard')!;
    const gsp = gc.sim as unknown as SimPriv;
    const adef = gme.techTree.structures['airfield'];
    let airfield: Entity | null = null;
    if (adef)
      for (let r = 4; r <= 14 && !airfield; r++)
        for (let dy = -r; dy <= r && !airfield; dy++)
          for (let dx = -r; dx <= r && !airfield; dx++) {
            const x = Math.floor(gyard.x / S) + dx;
            const y = Math.floor(gyard.y / S) + dy;
            if (gsp.footprintError(gme, x, y, adef.footprint.w, adef.footprint.h, -1) === null) airfield = gsp.placeStructure(gme, adef, x, y, true);
          }
    check(!!airfield && gp.strikeOptions().power === 'Airstrike', `Germany names its Airstrike once an Airfield stands (${JSON.stringify(gp.strikeOptions())})`);
  }

  // --- Polish 49: an ATTACK marker on a structure sits on its middle tile ---
  {
    const ai = sim.getPlayer('ai');
    const def = ai.techTree.structures.war_factory;
    let enemy: Entity | null = null;
    const x0 = Math.floor(yard.x / S);
    const y0 = Math.floor(yard.y / S);
    for (let r = 5; r <= 12 && !enemy; r++)
      for (let dy = -r; dy <= r && !enemy; dy++)
        for (let dx = -r; dx <= r && !enemy; dx++)
          if (Math.max(Math.abs(dx), Math.abs(dy)) === r && sp.footprintError(ai, x0 + dx, y0 + dy, def.footprint.w, def.footprint.h, -1) === null)
            enemy = sp.placeStructure(ai, def, x0 + dx, y0 + dy, true);
    const shooter = sim.state.entities.find((e) => e.ownerId === 'me' && e.kind === 'unit' && e.hp > 0 && sim.getUnitDef(e)?.weapon);
    if (!enemy || !shooter) check(false, 'setup: an enemy war factory next to the base and an armed unit');
    else {
      for (let i = 0; i < 12; i++) sim.step([]);
      c.selection.clear();
      c.selection.add(shooter.id);
      const mid = { x: Math.floor(enemy.x / S) + (enemy.tileW >> 1), y: Math.floor(enemy.y / S) + (enemy.tileH >> 1) };
      const at = gridToScreen(c.cam, mid.x + 0.5, mid.y + 0.5);
      check(p.pick(at.x, at.y)?.id === enemy.id, 'setup: the war factory is under its middle tile');
      const before = p.markers.length;
      p.commandAt(at.x, at.y, false);
      const m = p.markers.at(-1) as { tx: number; ty: number; color: string } | undefined;
      check(
        p.markers.length > before && !!m && m.color === '#f87171' && m.tx === mid.x && m.ty === mid.y,
        `the ATTACK marker is on the structure's middle tile ${mid.x},${mid.y} (got ${m && `${m.tx},${m.ty}`}, corner ${Math.floor(enemy.x / S)},${Math.floor(enemy.y / S)})`,
      );
    }
  }

  // --- Playtest 10: a superweapon aimed at the own base warns first; a second click fires ---
  {
    const ic = new GameController({ ...cfg, matchId: 'SKIRMISH-FF', players: [{ ...cfg.players[0], countryId: 'iran' }, cfg.players[1]] }, 'me', [{ playerId: 'ai', difficulty: 'easy' }]);
    const ip = ic as unknown as Priv & { powerGhostAt(sx: number, sy: number): { friendly?: boolean; valid: boolean } | null; loop: { issue: (cmd: { type: string }) => boolean } };
    const iyard = ic.sim.state.entities.find((e) => e.ownerId === 'me' && e.typeId === 'construction_yard')!;
    const swId = ic.sim.getPlayer('me').techTree.superweapon.id;
    const sent: string[] = [];
    ip.loop.issue = (cmd) => (sent.push(cmd.type), true);
    ip.powerTarget = swId;
    const onBase = gridToScreen(ic.cam, Math.floor(iyard.x / S) + 1.5, Math.floor(iyard.y / S) + 1.5);
    check(ip.powerGhostAt(onBase.x, onBase.y)?.friendly === true, 'friendly fire: the aim ring over the own yard is flagged');
    ip.hint = null;
    ip.firePowerAt(onBase.x, onBase.y);
    const ihint = (): string => (ip as Priv).hint?.text ?? 'none';
    check(!sent.includes('USE_POWER') && ip.powerTarget === swId && /Your own forces are in the blast \(\d+ buildings?/.test(ihint()), `friendly fire: the first click warns and keeps the aim (hint: ${ihint()})`);
    ip.firePowerAt(onBase.x, onBase.y);
    check(sent.includes('USE_POWER') && ip.powerTarget === null, 'friendly fire: a second click on the same spot fires');
    // Far from any own building: one click fires.
    sent.length = 0;
    ip.powerTarget = swId;
    const far = gridToScreen(ic.cam, ic.sim.state.width - 3.5, ic.sim.state.height - 3.5);
    const farTile = { x: ic.sim.state.width - 4, y: ic.sim.state.height - 4 };
    const ownNear = ic.sim.state.entities.some((e) => e.ownerId === 'me' && e.kind === 'structure' && Math.abs(e.x / S - farTile.x) < 20 && Math.abs(e.y / S - farTile.y) < 20);
    if (!ownNear) {
      ip.firePowerAt(far.x, far.y);
      check(sent.includes('USE_POWER'), 'friendly fire: a strike away from the base fires on the first click');
    }
    ip.powerTarget = null;
    // Playtest 11: own units in the blast (no building) warn too: amber ring and a second click.
    const tank = ic.sim.state.entities.find((e) => e.ownerId === 'me' && e.kind === 'unit' && e.hp > 0 && e.transportId === null);
    if (tank && !ownNear) {
      const [ox, oy] = [tank.x, tank.y];
      tank.x = farTile.x * S + (S >> 1);
      tank.y = farTile.y * S + (S >> 1);
      ip.powerTarget = swId;
      const g = ip.powerGhostAt(far.x, far.y) as { friendly?: boolean; friendlyLabel?: string } | null;
      check(g?.friendly === true && /YOUR UNITS IN BLAST/.test(g.friendlyLabel ?? ''), `friendly fire: own units in the ring flag it (${g?.friendlyLabel})`);
      sent.length = 0;
      ip.hint = null;
      ip.firePowerAt(far.x, far.y);
      check(!sent.includes('USE_POWER') && /Your own forces are in the blast \(1 unit\)/.test(ihint()), `friendly fire: own units warn on the first click (hint: ${ihint()})`);
      tank.x = ox;
      tank.y = oy;
      ip.powerTarget = null;
    } else check(false, 'setup: an own unit and open ground far from the base');

    // Playtest 10: Field orders' DEPLOY MCV on a spare MCV (a yard stands) drives it to open ground and
    // deploys it on arrival, even if the selection changed meanwhile.
    for (let i = 0; i < 12; i++) ic.sim.step([]);
    const spare = ic.sim.state.entities.find((e) => e.ownerId === 'me' && e.typeId === 'mcv' && e.hp > 0);
    if (!spare) throw new Error('setup: Iran starts with a spare MCV');
    const cmds: { type: string; target?: { x: number; y: number } }[] = [];
    (ip.loop as unknown as { issue: (cmd: { type: string; target?: { x: number; y: number } }) => boolean }).issue = (cmd) => (cmds.push(cmd), true);
    ic.deployMcvNow();
    const mv = cmds.find((m) => m.type === 'MOVE');
    check(!!mv && !cmds.some((m) => m.type === 'BUILD_STRUCTURE'), `spare MCV: DEPLOY drives it to open ground first (sent ${cmds.map((m) => m.type).join(',')})`);
    if (mv?.target) {
      spare.x = mv.target.x * S + (S >> 1);
      spare.y = mv.target.y * S + (S >> 1);
      spare.order = 'move';
      const after = (ip as unknown as { afterStep(c: readonly unknown[]): void }).afterStep.bind(ip);
      after([]);
      ic.selection.clear();
      spare.order = 'idle';
      after([]);
      check(cmds.some((m) => m.type === 'BUILD_STRUCTURE'), `spare MCV: it deploys on arrival (sent ${cmds.map((m) => m.type).join(',')}, hint ${ihint()})`);
    }

    // Playtest 10: selling one of two War Factories moves its queue to the other one.
    const isp = ic.sim as unknown as SimPriv;
    const ime = ic.sim.getPlayer('me');
    const wfDef = ime.techTree.structures.war_factory;
    const x0 = Math.floor(iyard.x / S);
    const y0 = Math.floor(iyard.y / S);
    const wfs: Entity[] = [];
    for (let r = 4; r <= 14 && wfs.length < 2; r++)
      for (let dy = -r; dy <= r && wfs.length < 2; dy++)
        for (let dx = -r; dx <= r && wfs.length < 2; dx++)
          if (Math.max(Math.abs(dx), Math.abs(dy)) === r && isp.footprintError(ime, x0 + dx, y0 + dy, wfDef.footprint.w, wfDef.footprint.h, -1) === null)
            wfs.push(isp.placeStructure(ime, wfDef, x0 + dx, y0 + dy, true));
    const unitId = ime.techTree.unitIds.find((id) => ime.techTree.units[id].producedBy === 'war_factory' && ime.techTree.units[id].weapon)!;
    const wfAt = gridToScreen(ic.cam, Math.floor(wfs[0].x / S) + 1.5, Math.floor(wfs[0].y / S) + 1.5);
    const soldWf = ip.pick(wfAt.x, wfAt.y)!;
    const otherWf = wfs.find((w) => w !== soldWf)!;
    check(wfs.includes(soldWf), 'setup: a War Factory under the click');
    soldWf.productionQueue.push(unitId, unitId, unitId, unitId);
    soldWf.productionSeats.push(0, 0, 0, 0);
    cmds.length = 0;
    ic.armSell();
    const ap = ip as unknown as { applyTool(sx: number, sy: number): void };
    const settle = (ip as unknown as { afterStep(c: readonly unknown[]): void }).afterStep.bind(ip);
    const sellRan = [{ type: 'SELL', structureId: soldWf.id, playerId: 'me', tick: ic.sim.tick }];
    // Polish loop 51: a double tap in the input delay sent two SELLs and copied the queue twice.
    ap.applyTool(wfAt.x, wfAt.y);
    ap.applyTool(wfAt.x, wfAt.y);
    check(
      cmds.filter((m) => m.type === 'SELL').length === 1 && !cmds.some((m) => m.type === 'BUILD_UNIT'),
      `sell: a second tap before the SELL runs sends nothing, and the queue waits for the sale (sent ${JSON.stringify(cmds)})`,
    );
    // The sim refused it (a shared nation's sell interval): the factory keeps its queue, nothing is copied.
    settle(sellRan);
    check(!cmds.some((m) => m.type === 'BUILD_UNIT') && /War Factory not sold/.test(ihint()), `sell: a refused SELL copies no queue and says so (hint ${ihint()})`);
    cmds.length = 0;
    ap.applyTool(wfAt.x, wfAt.y);
    check(cmds.filter((m) => m.type === 'SELL').length === 1, 'sell: once settled, the structure can be sold again');
    soldWf.hp = 0;
    ic.sim.step([]);
    settle(sellRan);
    const moved = cmds.filter((m) => m.type === 'BUILD_UNIT') as unknown as { producerId: number; count: number }[];
    check(
      cmds[0]?.type === 'SELL' && moved.length === 1 && moved[0].producerId === otherWf.id && moved[0].count === 4,
      `sell: once the SELL lands, the sold War Factory's 4 queued units move to the other one (sent ${JSON.stringify(cmds)})`,
    );
    settle(sellRan);
    check(cmds.filter((m) => m.type === 'BUILD_UNIT').length === 1, 'sell: the queue moves once');

    // Polish loop 51: Pull back sends the attack's survivors home with one plain MOVE and ends the watch.
    {
      type AP = { attackGroup: number[]; march: unknown; following: boolean; lastAttackLost: number; armyHit(a: Entity, b: Entity): void; noticeAttackWiped(): void };
      const ap2 = ip as unknown as AP;
      const army = ic.sim.state.entities.filter((e) => e.ownerId === 'me' && e.kind === 'unit' && e.hp > 0 && !!ic.sim.getUnitDef(e)?.weapon);
      if (army.length < 2) check(false, 'setup: Iran starts with two armed units');
      else {
        ap2.attackGroup = army.map((u) => u.id);
        ap2.march = new Assault({ sim: ic.sim, nationId: 'me', order: () => true, strength: () => 1 }, army.map((u) => u.id), { x: 0, y: 0 });
        ap2.following = true;
        cmds.length = 0;
        ic.recallArmy();
        const mv = cmds.find((m) => m.type === 'MOVE') as unknown as { unitIds: number[]; attackMove: boolean; target: { x: number; y: number } } | undefined;
        check(
          !!mv && mv.attackMove === false && mv.unitIds.length === army.length && ap2.attackGroup.length === 0 && ap2.march === null && ap2.following,
          `recall: one plain MOVE home for the survivors, the march ends and the view goes home with them (sent ${JSON.stringify(cmds)})`,
        );
        {
          const rp = ip as unknown as { retreat: { ids: number[] } | null; watchRetreat(): void; attackPush: unknown };
          rp.watchRetreat();
          const near = army.every((u) => Math.hypot(u.x / S - mv!.target.x, u.y / S - mv!.target.y) <= 9);
          check((rp.retreat === null) === near, 'recall: the view leaves the army before it is home, or stays with it there');
          for (const u of army) [u.x, u.y] = [mv!.target.x * S, mv!.target.y * S];
          rp.watchRetreat();
          check(rp.retreat === null && !ap2.following, 'recall: the view still follows an army that is home');
        }
        if (mv) check(!ic.sim.state.entities.some((e) => e.kind === 'structure' && e.ownerId === 'me' && e.x <= mv.target.x * S && mv.target.x * S < e.x + e.tileW * S && e.y <= mv.target.y * S && mv.target.y * S < e.y + e.tileH * S), 'recall: the target is outside the yard footprint');
        // Killers: a wipe names the last visible shooter of each lost unit; a fogged one is 'in the fog'.
        const enemy = ic.sim.state.entities.find((e) => e.ownerId === 'ai' && e.kind === 'structure' && e.hp > 0)!;
        const name = ic.sim.getStructureDef(enemy)!.name;
        ap2.attackGroup = army.map((u) => u.id);
        const vis = ic.sim.getVisibility('me');
        const w = ic.sim.state.width;
        const ex = Math.floor((enemy.x + ((enemy.tileW * S) >> 1)) / S);
        const ey = Math.floor((enemy.y + ((enemy.tileH * S) >> 1)) / S);
        const was = vis[ey * w + ex];
        vis[ey * w + ex] = 2;
        for (const u of army.slice(1)) ap2.armyHit(enemy, u);
        vis[ey * w + ex] = 0;
        ap2.armyHit(enemy, army[0]);
        vis[ey * w + ex] = was;
        const hp = army.map((u) => u.hp);
        for (const u of army) u.hp = 0;
        ap2.noticeAttackWiped();
        army.forEach((u, i) => (u.hp = hp[i]));
        const n = army.length - 1;
        const text = ihint();
        check(text.includes(`mostly by ${name.slice(0, -1)}`) && text.includes(`fire (${n} lost)`) && /guns in the fog \(1 lost\)/.test(text) && !/enemy defences/.test(text), `wipe notice: names the visible killer and counts the fogged one apart (${text})`);
        check(ap2.lastAttackLost === army.length && !!(ip as unknown as { lastAttackLostReason: string | null }).lastAttackLostReason, 'wipe: the reason is kept for the rebuild order');
        // Polish loop 52: a new one-tap ATTACK clears the last wipe's lesson (it stayed on the rebuild line for good).
        ic.attackWithArmy(true);
        check(
          ap2.attackGroup.length > 0 && ap2.lastAttackLost === 0 && (ip as unknown as { lastAttackLostReason: string | null }).lastAttackLostReason === null,
          `a new ATTACK clears the last wipe's lesson (group ${ap2.attackGroup.length}, lost ${ap2.lastAttackLost})`,
        );
        ic.recallArmy();
        // Loop 112: struck on the way to its line, whoever still waits to leave goes at once, and nobody falls back.
        {
          type MP = {
            march: unknown;
            attackGroup: number[];
            attackPush: { idleSinceTick: number | null; resumes: number; manual: boolean } | null;
            advanceMarch(): void;
            advanceAttackPush(): void;
          };
          const mp = ip as unknown as MP;
          const lead = army[0];
          const { width, height } = ic.sim.state;
          const target = { x: lead.x > (width * S) / 2 ? 2 : width - 3, y: lead.y > (height * S) / 2 ? 2 : height - 3 };
          const march = new Assault({ sim: ic.sim, nationId: 'me', order: (cmd) => (ip as unknown as { issue(c: unknown): boolean }).issue(cmd), strength: () => 1 }, army.map((u) => u.id), target);
          march.begin();
          const { groups } = march as unknown as { groups: { ids: number[]; leaves: number; sent: boolean }[] };
          check(march.gathering && groups.length > 0, 'setup: the army forms a line');
          const late = groups[groups.length - 1];
          Object.assign(late, { leaves: ic.sim.tick + 1000, sent: false });
          mp.march = march;
          cmds.length = 0;
          mp.advanceMarch();
          check(!cmds.some((m) => m.type === 'MOVE'), 'march: a group leaves before its time');
          const hitTick = lead.lastHitTick;
          (march as unknown as { startTick: number }).startTick = ic.sim.tick - 1;
          lead.lastHitTick = ic.sim.tick;
          mp.advanceMarch();
          const moves = cmds.filter((m) => m.type === 'MOVE') as unknown as { unitIds: number[]; attackMove: boolean }[];
          check(moves.length === 1 && moves[0].attackMove && late.ids.every((id) => moves[0].unitIds.includes(id)), `march hit: the rest comes up at once, nobody falls back (sent ${JSON.stringify(moves)})`);
          lead.lastHitTick = hitTick;
          mp.march = null;
          // An idle ATTACK force short of the enemy is sent on (playtest 12: it sat by an outpost for 3 minutes).
          for (const u of army) {
            ic.sim.getEntity(u.id)!.order = 'idle';
          }
          mp.attackGroup = army.map((u) => u.id);
          mp.attackPush = { idleSinceTick: null, resumes: 0, manual: false };
          cmds.length = 0;
          mp.advanceAttackPush();
          const t0 = ic.sim.state.tick;
          (ic.sim.state as { tick: number }).tick = t0 + 5 * 20;
          mp.advanceAttackPush();
          (ic.sim.state as { tick: number }).tick = t0;
          const push = cmds.find((m) => m.type === 'MOVE') as unknown as { attackMove: boolean; unitIds: number[] } | undefined;
          check(!!push && push.attackMove && push.unitIds.length === army.length && mp.attackPush?.resumes === 1, `idle ATTACK force: pushed on to the enemy (sent ${JSON.stringify(cmds)})`);
          // Playtest 12: 58 Riflemen idled on grass for minutes while a few still fought ('all idle' never
          // came). The idle part of a busy force is sent on after the same wait, and it is not a resume.
          if (army.length >= 2) {
            const busy = ic.sim.getEntity(army[0].id)!;
            busy.order = 'move';
            for (const u of army.slice(1)) ic.sim.getEntity(u.id)!.order = 'idle';
            mp.attackPush = { idleSinceTick: null, resumes: 0, manual: false };
            cmds.length = 0;
            mp.advanceAttackPush();
            const sentEarly = cmds.length;
            (ic.sim.state as { tick: number }).tick = t0 + 5 * 20;
            mp.advanceAttackPush();
            (ic.sim.state as { tick: number }).tick = t0;
            const nudge = cmds.find((m) => m.type === 'MOVE') as unknown as { attackMove: boolean; unitIds: number[] } | undefined;
            check(
              sentEarly === 0 && !!nudge && nudge.attackMove && nudge.unitIds.length === army.length - 1 && !nudge.unitIds.includes(busy.id) && mp.attackPush?.resumes === 0,
              `idle part of a busy ATTACK force: sent on, not counted as a resume (sent ${JSON.stringify(cmds)})`,
            );
            busy.order = 'idle';
          } else check(false, 'setup: an ATTACK force of 2+ units');
          mp.attackPush = { idleSinceTick: null, resumes: 0, manual: true };
          cmds.length = 0;
          mp.advanceAttackPush();
          (ic.sim.state as { tick: number }).tick = t0 + 5 * 20;
          mp.advanceAttackPush();
          (ic.sim.state as { tick: number }).tick = t0;
          check(cmds.length === 0, 'idle ATTACK force the player took over: not pushed on');
          ic.recallArmy();
        }
      }
    }

    // Review round 1: an attack whose units the player took over held them back while the base burned, and its text went on.
    {
      type RP = {
        attackGroup: number[]; attackPush: { manual: boolean } | null; march: unknown; following: boolean; calledHomeUntil: number;
        defenders(): number; attackUnderway(): { gathering: boolean } | null; issue(c: unknown, by?: string): boolean; leaveAttack(ids: number[]): void; advanceAttackPush(): void; spotInView(): { seen: boolean };
      };
      const rp = ip as unknown as RP;
      const { width, height } = ic.sim.state;
      const mine = ic.sim.state.entities.filter((e) => e.ownerId === 'me' && e.kind === 'unit' && e.hp > 0 && !!ic.sim.getUnitDef(e)?.weapon);
      const base = ic.sim.state.entities.find((e) => e.ownerId === 'me' && e.kind === 'structure' && e.hp > 0)!;
      const were = mine.map((u) => [u.x, u.y]);
      const away = { x: base.x > (width * S) / 2 ? 3 : width - 4, y: base.y > (height * S) / 2 ? 3 : height - 4 };
      for (const u of mine) [u.x, u.y, u.order] = [away.x * S, away.y * S, 'move'];
      const hit = base.lastHitTick;
      const ids = mine.map((u) => u.id);
      const start = (manual: boolean) => {
        rp.attackGroup = [...ids];
        rp.attackPush = { idleSinceTick: null, resumes: 0, manual } as never;
        rp.march = null;
        rp.calledHomeUntil = 0;
      };
      base.lastHitTick = ic.sim.tick;
      start(false);
      check(rp.defenders() === 0, 'Defend calls off an attack that goes on');
      // The squad's order, as the seat gives it.
      rp.march = new Assault({ sim: ic.sim, nationId: 'me', order: () => true, strength: () => 1 }, ids, { x: 0, y: 0 });
      (rp.march as { phase: string }).phase = 'forming';
      check(rp.attackUnderway()?.gathering, 'setup: the army gathers');
      const took = (ic.views as unknown as { host: { order(cmd: unknown, spoken: boolean): boolean } }).host.order({ type: 'MOVE', unitIds: ids, target: away, attackMove: true }, true);
      check(took && rp.attackGroup.length === 0 && rp.attackUnderway() === null, `a squad order leaves the units in the attack (${rp.attackGroup.length} still in it)`);
      check(rp.defenders() === ids.length, `after attack, squad order and a hit on the base Defend offers ${rp.defenders()} of ${ids.length}`);
      start(false);
      rp.leaveAttack(ids.slice(1));
      check(rp.attackGroup.join() === `${ids[0]}`, 'a squad of some units ends the attack of the others');
      // By hand to a new target: still an attack, until they stand idle.
      start(false);
      rp.issue({ type: 'MOVE', unitIds: ids, target: away, attackMove: true });
      check(rp.attackPush?.manual && rp.defenders() === 0, 'an attack-move by hand ends the attack');
      for (const u of mine) u.order = 'idle';
      check(rp.defenders() === ids.length, 'idle units of an attack taken over by hand are not offered to defend');
      const now = ic.sim.state.tick;
      rp.advanceAttackPush();
      (ic.sim.state as { tick: number }).tick = now + 5 * 20;
      rp.advanceAttackPush();
      (ic.sim.state as { tick: number }).tick = now;
      check(rp.attackGroup.length === 0, 'an army standing by after an attack by hand still counts as attacking');
      // Build during an attack: up it goes, and the view stays with the army.
      for (const u of mine) u.order = 'move';
      start(false);
      base.lastHitTick = hit;
      ic.sim.getPlayer('me').credits = 9000;
      ic.centerOnTile(away.x, away.y);
      const view = { ...ic.cam };
      cmds.length = 0;
      ic.buildFromOrders('power_plant');
      ic.buildFromOrders('power_plant');
      check(cmds.filter((m) => m.type === 'BUILD_STRUCTURE').length === 1 && ic.placingType === null, `Build during an attack: one press, one building (sent ${JSON.stringify(cmds)})`);
      check(ic.cam.x === view.x && ic.cam.y === view.y, 'Build during an attack takes the view home');
      rp.leaveAttack(ids);
      mine.forEach((u, i) => ([u.x, u.y, u.order] = [were[i][0], were[i][1], 'idle']));
    }

    // Polish loop 51: the base ore forecast (ore near own refineries / income) warns once before it runs dry.
    {
      const refId = Object.keys(ime.techTree.structures).find((k) => ime.techTree.structures[k].role === 'refinery')!;
      const rdef = ime.techTree.structures[refId];
      let placed = false;
      for (let r = 4; r <= 16 && !placed; r++)
        for (let dy = -r; dy <= r && !placed; dy++)
          for (let dx = -r; dx <= r && !placed; dx++)
            if (Math.max(Math.abs(dx), Math.abs(dy)) === r && isp.footprintError(ime, x0 + dx, y0 + dy, rdef.footprint.w, rdef.footprint.h, -1) === null) {
              isp.placeStructure(ime, rdef, x0 + dx, y0 + dy, true);
              placed = true;
            }
      type BP = {
        baseOre(income: number | null): { credits: number; secondsLeft: number | null; low: boolean } | null;
        baseOreCache: unknown;
        harvestSamples: { tick: number; harvested: number }[];
        watchBaseOre(): void;
        audio: { alerts: readonly { kind: string; text: string }[] };
      };
      const bp = ip as unknown as BP;
      bp.baseOreCache = null;
      const idle = bp.baseOre(null);
      check(!!idle && idle.secondsLeft === null && idle.credits >= 0, `ore forecast: no income, no time estimate (${JSON.stringify(idle)})`);
      bp.baseOreCache = null;
      const fast = bp.baseOre(Math.max(1, idle?.credits ?? 1));
      check(!!fast && fast.secondsLeft !== null && fast.secondsLeft <= 60 && fast.low, `ore forecast: a minute of ore left is low (${JSON.stringify(fast)})`);
      bp.baseOreCache = null;
      // Playtest 13: no forecast from a short window or before the first harvest (one unload over 10 s
      // read as a field running dry at 0:58).
      bp.harvestSamples = [{ tick: 0, harvested: 0 }, { tick: 400, harvested: 10_000_000 }];
      const early = bp.audio.alerts.filter((a) => a.kind === 'ore_low').length;
      bp.watchBaseOre();
      bp.baseOreCache = null;
      check(bp.audio.alerts.filter((a) => a.kind === 'ore_low').length === early && !(ic as unknown as { expandToFreshOre(): boolean }).expandToFreshOre(), 'ore forecast: a 20 s window from the first harvest raises no ore-low alert and no expand');
      bp.baseOreCache = null;
      bp.harvestSamples = [{ tick: 0, harvested: 700 }, { tick: 1200, harvested: 10_000_000 }];
      const before = bp.audio.alerts.filter((a) => a.kind === 'ore_low').length;
      bp.watchBaseOre();
      bp.baseOreCache = null;
      bp.watchBaseOre();
      const raised = bp.audio.alerts.filter((a) => a.kind === 'ore_low');
      check(raised.length === before + 1 && /expand to fresh ore/.test(raised.at(-1)?.text ?? ''), `ore forecast: one warn alert per low spell (${JSON.stringify(raised)})`);
      // Polish loop 52: while the base field runs dry, a refinery BUILD aims at fresh ore (it went by the
      // dry field, so the expand goal never cleared), and with none in reach suggests no spot.
      bp.baseOreCache = null;
      ime.credits = Math.max(ime.credits, 10_000);
      const pdef = ime.techTree.structures.power_plant;
      let powered = ic.sim.state.entities.some((e) => e.ownerId === 'me' && e.typeId === 'power_plant' && e.hp > 0);
      for (let r = 4; r <= 16 && !powered; r++)
        for (let dy = -r; dy <= r && !powered; dy++)
          for (let dx = -r; dx <= r && !powered; dx++)
            if (Math.max(Math.abs(dx), Math.abs(dy)) === r && isp.footprintError(ime, x0 - dx, y0 - dy, pdef.footprint.w, pdef.footprint.h, -1) === null) {
              isp.placeStructure(ime, pdef, x0 - dx, y0 - dy, true);
              powered = true;
            }
      // Refinery #1 by the base field (the real opening), so the field it mines is the one running dry.
      const first = refinerySpot(ic.sim, 'me', refId);
      if (first) isp.placeStructure(ime, rdef, first.x, first.y, true);
      bp.baseOreCache = null;
      ic.startPlacement(refId, true);
      const sug = (ip as unknown as { placement: { suggest: { x: number; y: number } | null } | null }).placement?.suggest ?? null;
      // The ghost also leans away from the enemy (playtest 11), as the controller asks.
      const enemyTile = (ic as unknown as { enemyDirection(): { tile: { x: number; y: number } | null } }).enemyDirection().tile;
      const fresh = refinerySpot(ic.sim, 'me', refId, undefined, { freshFrom: 12, enemy: enemyTile });
      const plain = refinerySpot(ic.sim, 'me', refId, undefined, { enemy: enemyTile });
      check(
        ic.placingType === refId && !!plain && JSON.stringify(sug) === JSON.stringify(fresh) && JSON.stringify(sug) !== JSON.stringify(plain),
        `expand: the refinery ghost starts by fresh ore, not the dry field (got ${JSON.stringify(sug)}, fresh ${JSON.stringify(fresh)}, by the dry field ${JSON.stringify(plain)})`,
      );
      ic.cancelPlacement();
      bp.harvestSamples = [];
      bp.baseOreCache = null;
    }

    // Playtest 10 (phone): a 1x1 ghost snapped a tile off the finger; a second tap on the same spot builds it.
    {
      (ic as unknown as { exitCursorMode(): void }).exitCursorMode();
      const tp = ip as unknown as { touchInput: boolean; currentGhost(): { ok: boolean; x: number; y: number } | null };
      tp.touchInput = true;
      const bdef = ime.techTree.structures.barracks;
      outer: for (let r = 4; r <= 14; r++)
        for (let dy = -r; dy <= r; dy++)
          for (let dx = -r; dx <= r; dx++)
            if (Math.max(Math.abs(dx), Math.abs(dy)) === r && isp.footprintError(ime, x0 + dx, y0 + dy, bdef.footprint.w, bdef.footprint.h, -1) === null) {
              isp.placeStructure(ime, bdef, x0 + dx, y0 + dy, true);
              break outer;
            }
      ic.sim.getPlayer('me').credits = 10000;
      ic.startPlacement('gun_turret');
      let found: { sx: number; sy: number } | null = null;
      for (let dy = -12; dy <= 12 && !found; dy++)
        for (let dx = -12; dx <= 12 && !found; dx++) {
          const tx = x0 + dx;
          const ty = y0 + dy;
          if (ic.sim.getPlacementPreview('me', 'gun_turret', { x: tx, y: ty })?.ok) continue;
          const at = gridToScreen(ic.cam, tx + 0.5, ty + 0.5);
          ip.mouse = { x: at.x, y: at.y, inside: true };
          const g = tp.currentGhost();
          if (g && g.ok && (g.x !== tx || g.y !== ty)) found = { sx: at.x, sy: at.y };
        }
      if (!found) check(false, 'setup: a tile whose 1x1 ghost snaps off the finger');
      else {
        ip.mouse = { x: 0, y: 0, inside: false };
        cmds.length = 0;
        ip.tap(found.sx, found.sy, false);
        check(!cmds.some((m) => m.type === 'BUILD_STRUCTURE') && ic.placingType === 'gun_turret', 'turret: the first tap off the outline only moves the ghost');
        ip.tap(found.sx, found.sy, false);
        check(cmds.some((m) => m.type === 'BUILD_STRUCTURE'), `turret: a second tap on the same spot builds the snapped ghost (sent ${cmds.map((m) => m.type).join(',')})`);
      }
      tp.touchInput = false;
      ic.cancelPlacement();
    }
  }

  // --- Polish loop 54: touch power aim previews first; only a tap on the shown circle fires ---
  {
    const pt = p as unknown as { touchInput: boolean; firePowerAt: (sx: number, sy: number) => void };
    const wasTouch = pt.touchInput;
    const realFire = pt.firePowerAt;
    const fired: { x: number; y: number }[] = [];
    pt.firePowerAt = (x, y) => void fired.push({ x, y });
    pt.touchInput = true;
    const sw = me.techTree.superweapon.id;
    p.powerTarget = sw;
    p.mouse = { x: 0, y: 0, inside: false };
    const x0 = Math.floor(yard.x / S) + 8;
    const y0 = Math.floor(yard.y / S) + 8;
    const first = gridToScreen(c.cam, x0 + 0.5, y0 + 0.5);
    p.tap(first.x, first.y, false);
    check(fired.length === 0 && p.mouse.inside && p.powerTarget === sw, 'touch power: the first tap only shows the blast circle');
    const far = me.techTree.superweapon.radiusTiles + 3;
    const moved = gridToScreen(c.cam, x0 + far + 0.5, y0 + 0.5);
    p.tap(moved.x, moved.y, false);
    check(fired.length === 0 && p.mouse.x === moved.x && p.mouse.y === moved.y, 'touch power: a tap off the circle moves the aim, no strike');
    const near = gridToScreen(c.cam, x0 + far + 1.5, y0 + 0.5);
    p.tap(near.x, near.y, false);
    check(fired.length === 1 && fired[0].x === moved.x && fired[0].y === moved.y, 'touch power: a tap on the shown circle fires at its centre');
    pt.firePowerAt = realFire;
    pt.touchInput = wasTouch;
    p.powerTarget = null;
  }

  // --- Polish 56: a left skirmish stays paused behind its report (the Leave dialog's pause was undone) ---
  {
    const lc = new GameController({ ...cfg, matchId: 'SKIRMISH-LEFT' }, 'me', [{ playerId: 'ai', difficulty: 'easy' }]);
    const lp = lc as unknown as Priv;
    // The Leave dialog pauses; Leave ends the skirmish locally; the dialog closing undoes its pause.
    lc.togglePause(true);
    lc.endLocally();
    lc.togglePause(false);
    check(lc.isPaused, 'a left skirmish stays paused when the Leave dialog closes');
    lp.onKeyDown({ key: 'p', code: 'KeyP', target: null, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault() {} });
    check(lc.isPaused, 'P does not resume a left skirmish');
    lp.onKeyDown({ key: 'Pause', code: 'Pause', target: null, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault() {} });
    check(lc.isPaused && lc.hasEndedLocally, 'Pause does not resume a left skirmish');
    lc.dispose();
  }

  // --- Polish 56: Repeat keeps a factory's queue topped up with ordinary BUILD_UNIT commands ---
  {
    const rc = new GameController({ ...cfg, matchId: 'SKIRMISH-REPEAT' }, 'me', [{ playerId: 'ai', difficulty: 'easy' }]);
    const rsim = rc.sim;
    const rme = rsim.getPlayer('me');
    const ryard = rsim.state.entities.find((e) => e.ownerId === 'me' && e.typeId === 'construction_yard')!;
    const rsp = rsim as unknown as SimPriv;
    const bdef = rme.techTree.structures['barracks'];
    let barracks: Entity | null = null;
    for (let r = 4; r <= 12 && !barracks; r++)
      for (let dy = -r; dy <= r && !barracks; dy++)
        for (let dx = -r; dx <= r && !barracks; dx++) {
          const x = Math.floor(ryard.x / S) + dx;
          const y = Math.floor(ryard.y / S) + dy;
          if (Math.max(Math.abs(dx), Math.abs(dy)) === r && rsp.footprintError(rme, x, y, bdef.footprint.w, bdef.footprint.h, -1) === null)
            barracks = rsp.placeStructure(rme, bdef, x, y, true);
        }
    check(!!barracks, 'repeat: setup barracks');
    const infantry = rme.techTree.unitIds.find((id) => rme.techTree.units[id].producedBy === 'barracks' && rme.techTree.units[id].prerequisites.every((q) => q === 'barracks'))!;
    const sent: { type: string; producerId?: number; unitTypeId?: string }[] = [];
    const rp = rc as unknown as { loop: { issue(cmd: unknown): boolean }; topUpRepeats(): void };
    rp.loop.issue = (cmd) => {
      sent.push(cmd as (typeof sent)[number]);
      return true;
    };
    rme.credits = 5000;
    rc.toggleRepeat(infantry);
    check(rc.buildHudSnapshot().unitGroups.some((g) => g.units.some((u) => u.id === infantry && u.repeat)), 'repeat: the HUD marks the unit as repeating');
    rp.topUpRepeats();
    check(sent.length === 1 && sent[0].type === 'BUILD_UNIT' && sent[0].producerId === barracks!.id && sent[0].unitTypeId === infantry, `repeat: one BUILD_UNIT to the idle barracks (${JSON.stringify(sent)})`);
    rp.topUpRepeats();
    check(sent.length === 1, 'repeat: no second order before the first has landed');
    rc.toggleRepeat(infantry);
    rsim.step([]);
    for (let i = 0; i < 60; i++) rsim.step([]);
    rp.topUpRepeats();
    check(sent.length === 1, 'repeat off: nothing more is queued');
    rc.toggleRepeat(infantry);
    rme.credits = 0;
    rp.topUpRepeats();
    check(sent.length === 1, 'repeat: nothing is queued without the money');
    rc.toggleRepeat(infantry);

    // Polish 58: repeat keeps back the price of the building Field Orders shows (the bank never reached
    // a $2,000 building while repeat spent each unit's price as it arrived).
    {
      barracks!.productionQueue.length = 0;
      barracks!.productionActive = false;
      const goal = 'refinery';
      const goalCost = rme.techTree.structures[goal]?.cost ?? 0;
      check(goalCost >= 1800, `repeat: setup a refinery near $2,000 ($${goalCost})`);
      const unitCost = rme.techTree.units[infantry].cost;
      const savingFor = () => rc.buildHudSnapshot().unitGroups.flatMap((g) => g.units).find((u) => u.id === infantry)?.repeatSavingFor ?? null;
      rc.toggleRepeat(infantry);
      rc.setRepeatGoal(goal);
      rme.credits = 900;
      const n0 = sent.length;
      (rp as unknown as { repeatSentTick: Map<number, number> }).repeatSentTick.clear();
      rp.topUpRepeats();
      check(sent.length === n0, `repeat: $900 with a $2,000 goal shown queues nothing (sent ${JSON.stringify(sent.slice(n0))})`);
      check(savingFor() === rme.techTree.structures[goal].name, `repeat: the badge says what it is saving for (${savingFor()})`);
      rme.credits = goalCost + unitCost;
      rp.topUpRepeats();
      check(sent.length === n0 + 1 && sent[n0].type === 'BUILD_UNIT', 'repeat: trains again once the goal price is covered');
      check(savingFor() === null, 'repeat: the saving chip clears');
      // A structure being placed pauses repeat whatever the bank.
      rc.setRepeatGoal(null);
      (rp as unknown as { repeatSentTick: Map<number, number> }).repeatSentTick.clear();
      barracks!.productionQueue.length = 0;
      rme.credits = 50_000;
      rc.startPlacement(goal);
      rp.topUpRepeats();
      check(sent.length === n0 + 1, 'repeat: nothing is queued while a structure is being placed');
      rc.cancelPlacement();
      // A structure refused for funds is saved for too.
      rme.credits = 900;
      rc.startPlacement(goal);
      check(rc.placingType === null, 'setup: the refused placement does not arm');
      rme.credits = 1500;
      rp.topUpRepeats();
      check(sent.length === n0 + 1, 'repeat: a structure just refused for funds is saved for');
      rc.toggleRepeat(infantry);
    }

    // Polish 57: two repeated types at one producer both train (the first in id order took every slot).
    const pair = rme.techTree.unitIds.filter((id) => rme.techTree.units[id].producedBy === 'barracks' && rme.techTree.units[id].prerequisites.every((q) => q === 'barracks')).slice(0, 2);
    check(pair.length === 2, 'repeat: setup two barracks types');
    sent.length = 0;
    barracks!.productionQueue.length = 0;
    barracks!.productionActive = false;
    for (const id of pair) rc.toggleRepeat(id);
    for (let round = 0; round < 12; round++) {
      rme.credits = 5000;
      const before = sent.length;
      rp.topUpRepeats();
      for (const cmd of sent.slice(before)) if (cmd.type === 'BUILD_UNIT') barracks!.productionQueue.push(cmd.unitTypeId!);
      // The head finishes between top-ups.
      if (barracks!.productionQueue.length >= 2) barracks!.productionQueue.shift();
      for (let t = 0; t < 41; t++) rsim.step([]);
      barracks!.productionActive = false;
    }
    const counts = pair.map((id) => sent.filter((c) => c.type === 'BUILD_UNIT' && c.unitTypeId === id).length);
    check(counts[0] >= 3 && counts[1] >= 3, `repeat: both repeated types at one barracks get queued (${pair.join(', ')}: ${counts.join(', ')})`);

    // Polish 57: cancelling a repeated type ('−' / right-click, queue ✕) switches its repeat off.
    barracks!.productionQueue.length = 0;
    barracks!.productionQueue.push(pair[0], pair[1]);
    rme.credits = 5000;
    sent.length = 0;
    rc.cancelUnit(pair[0], barracks!.id);
    check(sent.length === 1 && sent[0].type === 'CANCEL_QUEUE_ITEM', `repeat cancel: '−' sends the cancel (${JSON.stringify(sent)})`);
    check(!rc.buildHudSnapshot().unitGroups.some((g) => g.units.some((u) => u.id === pair[0] && u.repeat)), "repeat cancel: '−' on a repeated type turns its repeat off");
    rc.cancelQueueItem(barracks!.id, 1, pair[1]);
    check(!rc.buildHudSnapshot().unitGroups.some((g) => g.units.some((u) => u.id === pair[1] && u.repeat)), 'repeat cancel: queue ✕ on a repeated type turns its repeat off');
    barracks!.productionQueue.length = 0;
    for (let t = 0; t < 41; t++) rsim.step([]);
    sent.length = 0;
    rp.topUpRepeats();
    check(!sent.some((c) => c.type === 'BUILD_UNIT'), `repeat cancel: nothing is queued back after the cancel (${JSON.stringify(sent)})`);
    rc.dispose();
  }

  // --- Shared nation: each seat's rally hint, flag marker and clear follow its own duty ---
  {
    const seats = [
      { id: 'ana', name: 'Ana', nationId: 'me', roles: ROLE_PRESIDENT | ROLE_PREMIER, order: 0, kind: 'human' as const },
      { id: 'cy', name: 'Cy', nationId: 'me', roles: ROLE_MINING, order: 1, kind: 'human' as const },
      { id: 'dee', name: 'Dee', nationId: 'me', roles: ROLE_MILITARY, order: 2, kind: 'human' as const },
    ];
    const open = (seat: string, over: typeof seats = seats) => {
      const gc = new GameController({ ...cfg, matchId: 'SKIRMISH-RALLY', seats: over }, seat, [{ playerId: 'ai', difficulty: 'easy' }]);
      const gp = gc as unknown as Priv;
      const nation = gc.sim.getPlayer('me');
      const site = gc.sim.state.entities.find((e) => e.id === yard.id)!;
      const def = nation.techTree.structures.barracks;
      let made: Entity | null = null;
      for (let r = 4; r <= 12 && !made; r++)
        for (let dy = -r; dy <= r && !made; dy++)
          for (let dx = -r; dx <= r && !made; dx++) {
            const [tx, ty] = [Math.floor(site.x / S) + dx, Math.floor(site.y / S) + dy];
            const gs = gc.sim as unknown as SimPriv;
            if (gs.footprintError(nation, tx, ty, def.footprint.w, def.footprint.h, -1) === null) made = gs.placeStructure(nation, def, tx, ty, true);
          }
      const b = made!;
      gc.selection.clear();
      gc.selection.add(b.id);
      const sent: { type: string; target: unknown }[] = [];
      (gc as unknown as { issue: (x: { type: string; target: unknown }) => boolean }).issue = (x) => (sent.push(x), true);
      return { gc, gp, b, sent, sel: () => gc.buildHudSnapshot().selection };
    };
    const tile = { x: 3, y: 4 };
    const mine = open('cy');
    check(mine.sel().canRally && !mine.sel().rallySet, 'rally: Mining Command may set one, none set yet');
    mine.b.rallyPoint = tile;
    check(!mine.sel().rallySet, "rally: the Chief of Defence's rally is not Mining Command's");
    mine.b.miningRally = tile;
    check(mine.sel().rallySet && /move its mining rally point/.test(mine.sel().hint ?? ''), `rally: Mining Command's own rally counts as set (${mine.sel().hint})`);
    const at = gridToScreen(mine.gc.cam, mine.b.x / S + mine.b.tileW / 2, mine.b.y / S + mine.b.tileH / 2);
    mine.gp.hint = null;
    mine.gp.commandAt(at.x, at.y, false);
    const said = mine.gp.hint as { text: string } | null;
    check(mine.sent.length === 1 && mine.sent[0].target === null && said?.text === 'Mining rally point cleared', `rally: a right-click on the factory clears the mining rally and says so (${said?.text})`);
    // The first open ground tile around the factory takes the flag.
    for (let dy = -6; dy <= 6 && mine.sent.length < 2; dy++)
      for (let dx = -6; dx <= 6 && mine.sent.length < 2; dx++) {
        const s = gridToScreen(mine.gc.cam, Math.floor(mine.b.x / S) + dx + 0.5, Math.floor(mine.b.y / S) + dy + 0.5);
        if (!mine.gp.pick(s.x, s.y)) mine.gp.commandAt(s.x, s.y, false);
      }
    check(mine.sent.length === 2 && mine.sent[1].target !== null, 'rally: Mining Command sets its rally on open ground');
    check((mine.gp.markers.at(-1) as { color: string } | undefined)?.color === RALLY_FLAG_COLOR.mining, 'rally: the marker takes the mining flag colour');
    mine.gc.dispose();
    const mil = open('dee');
    mil.b.miningRally = tile;
    check(mil.sel().canRally && !mil.sel().rallySet, "rally: Mining Command's rally is not the Chief of Defence's");
    mil.b.rallyPoint = tile;
    check(mil.sel().rallySet, "rally: the Chief of Defence's own rally counts as set");
    mil.gc.dispose();
    const both = open('dee', [seats[0], { ...seats[2], roles: ROLE_MILITARY | ROLE_MINING, order: 1 }]);
    both.b.miningRally = tile;
    check(both.sel().rallySet, 'rally: a seat with both duties can clear a leftover mining rally');
    both.gc.dispose();
  }

  // --- Loop 169: a repair with nothing to mend cost its 150 s; now it says so and keeps the aim ---
  {
    const gc = new GameController({ ...cfg, matchId: 'SKIRMISH-REPAIR', players: [{ ...cfg.players[0], countryId: 'iran' }, cfg.players[1]] }, 'me', []);
    const gp = gc as unknown as Priv;
    gc.sim.step([]);
    const nation = gc.sim.getPlayer('me');
    const home = gc.sim.state.entities.find((e) => e.ownerId === 'me' && e.kind === 'structure')!;
    const sent: { type: string }[] = [];
    (gc as unknown as { issue: (x: { type: string }) => boolean }).issue = (x) => (sent.push(x), true);
    const at = gridToScreen(gc.cam, home.x / S + 1.5, home.y / S + 1.5);
    const power = nation.techTree.supportPowers.find((s) => s.kind === 'repair')!;
    gp.powerTarget = power.id;
    gp.hint = null;
    gp.firePowerAt(at.x, at.y);
    const said = gp.hint as { text: string } | null;
    check(sent.length === 0 && gp.powerTarget === power.id && /^Nothing to repair here/.test(said?.text ?? ''), `repair power: with nothing damaged it is sent, or nothing is said (${said?.text})`);
    home.hp -= 100;
    gp.firePowerAt(at.x, at.y);
    check(sent.length === 1 && sent[0].type === 'USE_POWER' && gp.powerTarget === null, 'repair power: over a damaged building it is not sent');
    gc.dispose();
  }

  // The Orders panel's Build with the 3D view far from the base: the outline waits at the base and the camera
  // stops there. Its place on the screen, still far outside the picture, scrolled the view away as if a
  // pointer were held at the edge.
  {
    const far = new GameController({ ...cfg, matchId: 'SKIRMISH-FARBUILD' }, 'me', []);
    const fp = far as unknown as Priv & { ghostTile: { x: number; y: number } | null; panCamera(ms: number): void };
    far.sim.step([]);
    far.setViewSize(1600, 900);
    far.cam.projection = {
      toScreen: (tx: number, ty: number) => ({ x: 800 + tx * 40, y: -3000 + ty * 40 }),
      toGrid: (sx: number, sy: number) => ({ x: (sx - 800) / 40, y: (sy + 3000) / 40 }),
      pxPerTile: () => 40,
      unitSize: () => null,
      roofOf: () => 1,
    };
    fp.onMouseMove({ clientX: 100, clientY: 400, target: null, shiftKey: false });
    const doc = g.document;
    g.document = { ...(doc as object | undefined), hasFocus: () => true };
    far.startPlacement('power_plant', true);
    const [x, y] = [far.cam.x, far.cam.y];
    for (let i = 0; i < 100; i++) fp.panCamera(50);
    check(fp.ghostTile !== null && far.cam.x === x && far.cam.y === y, `build from afar: the view drifts away from the outline (${far.cam.x - x}, ${far.cam.y - y})`);
    g.document = doc;
    far.dispose();
  }

  // Loop 332: a finger that lands within 22 px of a unit takes it when nothing is nearer; an exact hit always wins, and a mouse stays exact.
  {
    const gc = new GameController({ ...cfg, matchId: 'SKIRMISH-FINGER' }, 'me', []);
    const gp = gc as unknown as Priv & { selection: Set<number> };
    gc.sim.step([]);
    const nation = gc.sim.getPlayer('me');
    const home = gc.sim.state.entities.find((e) => e.ownerId === 'me' && e.kind === 'structure')!;
    const sent: { type: string; unitIds?: number[]; targetId?: number }[] = [];
    (gc as unknown as { issue: (x: { type: string }) => boolean }).issue = (x) => (sent.push(x), true);
    const soldier = (owner: PlayerState) => (gc.sim as unknown as SimPriv).spawnUnitNear(owner, owner.techTree.units.rifleman, home);
    const one = soldier(nation);
    const middle = (e: Entity) => {
      const { box } = unitOnScreen(gc.cam, e, e.x / S, e.y / S);
      return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    };
    const put = (e: Entity, x: number, y: number) => {
      e.x = e.prevX = Math.round(x * S);
      e.y = e.prevY = Math.round(y * S);
    };
    const [hx, hy] = [home.x / S, home.y / S];
    // Open, seen ground with nothing on it for 60 px round.
    const free = (x: number, y: number) => {
      const s = gridToScreen(gc.cam, x, y);
      return [-60, -30, 0, 30, 60].every((dx) => [-60, -30, 0, 30].every((dy) => !gp.pick(s.x + dx, s.y + dy)));
    };
    put(one, hx, hy);
    const spots = Array.from({ length: 169 }, (_, i) => [hx - 6 + (i % 13), hy - 6 + Math.floor(i / 13)] as const);
    const [x, y] = spots.find(([sx, sy]) => sx > 3 && sy > 3 && free(sx, sy))!;
    put(one, x, y);
    const at = middle(one);
    const touchAt = (px: number, py: number) => {
      gp.onTouchStart({ preventDefault() {}, touches: [{ clientX: px, clientY: py }] });
      gp.onTouchEnd({ preventDefault() {}, touches: [] });
    };
    const taken = (px: number, py: number) => {
      gp.selection.clear();
      (gc as unknown as { lastUnitClick: unknown }).lastUnitClick = null;
      touchAt(px, py);
      return [...gp.selection];
    };
    for (const off of [0, 12, 20, -20]) check(taken(at.x + off, at.y).includes(one.id), `finger: a tap ${off} px beside a soldier does not select him`);
    check(!taken(at.x + 30, at.y).length, 'finger: a tap 30 px beside a soldier selects him');
    // A mouse is exact.
    gp.selection.clear();
    const click = { clientX: at.x + 20, clientY: at.y, button: 0, target: null, preventDefault() {} };
    gp.onMouseDown(click);
    check(gp.pick(at.x + 20, at.y) === null, 'finger: the mouse reaches as far as a finger');
    gp.onMouseUp(click);
    // Of two, the nearer.
    const two = soldier(nation);
    put(two, x + 0.65, y - 0.65);
    const other = middle(two);
    const gap = other.x - at.x;
    check(gap > 30, `setup: the two soldiers stand ${gap.toFixed(0)} px apart`);
    check(taken(at.x + gap * 0.4, at.y).includes(one.id) && taken(at.x + gap * 0.6, at.y).includes(two.id), 'finger: between two soldiers the farther one is selected');
    put(two, hx, hy);
    // With somebody selected a tap on open ground sends him, and one beside an enemy attacks.
    taken(at.x, at.y);
    sent.length = 0;
    touchAt(at.x + 30, at.y);
    check(sent.length === 1 && /MOVE/.test(sent[0].type), `finger: a tap on open ground 30 px beside a soldier sends nobody (${JSON.stringify(sent)})`);
    const foe = soldier(gc.sim.getPlayer('ai'));
    put(foe, x + 1, y - 1);
    const his = middle(foe);
    sent.length = 0;
    touchAt(his.x + 20, his.y);
    check(sent[0]?.type === 'ATTACK' && sent[0].targetId === foe.id, `finger: a tap 20 px beside an enemy does not attack him (${JSON.stringify(sent)})`);
    // Nobody whom the fog hides is found this way.
    const visible = gc as unknown as { viewVisibility(): Uint8Array };
    const dark = new Uint8Array(gc.sim.state.width * gc.sim.state.height);
    visible.viewVisibility = () => dark;
    check(gp.pick(his.x + 20, his.y) === null, 'finger: a tap finds an enemy in the fog');
    gc.dispose();
  }

  console.log(`pointerModes: ${passed} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
