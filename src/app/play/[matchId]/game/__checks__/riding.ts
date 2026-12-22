/**
 * Riding a unit (game/viewControl.ts through the real controller), run by test:relay: a unit left in a paused
 * match or driven by a page that was reloaded is always handed back, an idle one looks after itself, the
 * view moves on when its unit falls, stale keys never reach the next unit, and the ride offered first is one worth having.
 */

import { SUBTILES_PER_TILE as S, type Entity, type LocalCommand } from '@/engine';
import type { MatchConfig } from '@/shared/types';
import type { BattleView } from '../../game3d/BattleView';

const g = globalThis as unknown as Record<string, unknown>;
g.window ??= globalThis;
g.matchMedia = () => ({ matches: true });

let failures = 0;
function check(ok: unknown, what: string): void {
  if (ok) return;
  failures++;
  console.error(`FAIL: ${what}`);
}

const battle = {
  view: { mode: 'command', followId: null, lookYaw: 0, lookPitch: 0, sight: 0 },
  aim: { x: 0, y: 0, z: 0 },
  eye: { x: 0, y: 5, z: 0 },
  look: { x: 1, y: 0, z: 0 },
  overGlobe: false,
  flying: false,
  globeZoom: () => 0.01,
  snap: () => {},
  groundAhead: () => 2,
  heightAt: () => 0,
  unitSize: () => null,
  roofOf: () => 1,
  hasTurret: () => true,
  toScreen: () => ({ x: 0, y: 0 }),
  toGrid: () => ({ x: 0, y: 0 }),
  pxPerTile: () => 40,
} as unknown as BattleView;

async function main(): Promise<void> {
  const { GameController } = await import('../controller');
  const config: MatchConfig = {
    matchId: 'RIDING', matchSeed: 5, tickRateHz: 20, inputDelayTicks: 1, mapId: 'random',
    players: [
      { id: 'me', name: 'Me', slot: 0, countryId: 'usa' },
      { id: 'ai', name: 'AI', slot: 1, countryId: 'russia' },
    ],
  };
  const c = new GameController(config, 'me', []);
  const { sim, views } = c;
  sim.state.tiles.fill(0);
  views.mount(battle);
  const loop = (c as unknown as { loop: { stepAvailable(n: number): number } }).loop;
  const keys = c as unknown as { onKeyDown(e: unknown): void; onKeyUp(e: unknown): void; issue(c: LocalCommand): boolean };
  const event = (key: string, repeat = false) => ({ key, code: key === ' ' ? 'Space' : `Key${key.toUpperCase()}`, repeat, target: null, preventDefault() {}, stopPropagation() {} });
  const press = (key: string, repeat = false) => keys.onKeyDown(event(key, repeat));
  const run = (n: number) => {
    for (let i = 0; i < n; i++) if (!c.isPaused) loop.stepAvailable(1);
  };
  run(2);
  const own = () => sim.state.entities.filter((e) => e.kind === 'unit' && e.ownerId === 'me' && e.hp > 0);
  const spawn = (typeId: string, tx: number, ty: number): Entity => {
    const p = sim.getPlayer('me');
    const u = (sim as unknown as { spawnUnitNear(a: unknown, b: unknown, near: Entity): Entity }).spawnUnitNear(p, p.techTree.units[typeId], own()[0]);
    u.x = u.prevX = tx * S + S / 2;
    u.y = u.prevY = ty * S + S / 2;
    return u;
  };
  const home = sim.getPlayer('me').spawn;
  for (const u of own()) if (u.typeId !== 'mcv') u.hp = 0;
  const [bx, by] = [Math.min(50, Math.max(14, home.x)), Math.min(50, Math.max(14, home.y))];
  spawn('rifleman', bx + 1, by + 1);
  const tank = spawn('light_tank', bx + 4, by);
  const buggy = spawn('recon_buggy', bx - 4, by);
  run(2);
  c.centerOnTile(bx, by);

  // V with nothing selected: something quick on wheels, not the soldier who happens to be nearest.
  press('v');
  check(views.pilot && ['light_tank', 'recon_buggy'].includes(views.pilot.unit?.typeId ?? ''), `V rides ${views.pilot?.unit?.typeId}`);
  check(c.cursorMode === 'normal', 'V armed the Sell tool');
  run(12);
  check(!sim.drivenUnitOf('me'), 'a unit nobody steers is taken from its own orders');

  // W drives; E goes on, and the W still held does not steer the next unit.
  press('w');
  run(6);
  const first = views.pilot!.unitId;
  check(sim.drivenUnitOf('me')?.id === first, 'W does not take the wheel');
  press('e');
  const second = views.pilot!.unitId;
  check(second !== first && second !== own().find((u) => u.typeId === 'mcv')?.id, 'E did not go to another armed unit');
  press('w', true);
  run(6);
  check(!sim.drivenUnitOf('me') && views.pilot!.ahead === 0, 'a key held since the last unit steers this one');
  keys.onKeyUp(event('w'));
  press('w');
  run(6);
  check(sim.drivenUnitOf('me')?.id === second, 'a fresh W does not steer');
  keys.onKeyUp(event('w'));
  run(5 * 20);
  check(!sim.drivenUnitOf('me') && views.pilot?.unitId === second, 'hands off for a while: the unit is not given back to itself');

  // Left while paused: handed back as soon as the match goes on, and it obeys again.
  press('w');
  run(6);
  c.togglePause(true);
  press('Escape');
  check(!views.pilot, 'Esc does not leave the unit while paused');
  c.togglePause(false);
  run(4);
  const u = sim.getEntity(second)!;
  check(!u.drive, 'a unit left in a paused match drives on by itself');
  keys.issue({ type: 'MOVE', unitIds: [second], target: { x: bx, y: by + 5 } });
  run(4);
  check(u.order === 'move', 'the unit left while paused ignores its orders');

  // A page reloaded with W held: the replay leaves the seat driving and nobody in the seat.
  keys.issue({ type: 'DRIVE', unitId: second, heading: 0, throttle: 1 });
  run(20);
  check(!sim.drivenUnitOf('me'), 'a unit driven before a reload is never handed back');

  // The unit falls: the view stays a moment, then goes on to the next armed one; E and V do nothing silly.
  let attacks = 0;
  c.attackWithArmy = () => void attacks++;
  views.enter(tank);
  tank.hp = 0;
  run(1);
  check(views.pilot && views.mourning, 'the view is thrown out the moment its unit falls');
  press('v');
  check(views.mourning && c.cursorMode === 'normal', 'V does something while the unit falls');
  press('e');
  check(views.pilot?.unitId === buggy.id || views.pilot?.unit?.typeId === 'rifleman', 'E does not take over the next unit');
  for (const e of own()) if (e.typeId !== 'mcv') e.hp = 0;
  run(1);
  views.afterStep(performance.now() + 5000);
  check(!views.pilot, 'the ride goes on without an armed unit');
  press('e');
  press('v');
  check(attacks === 0 && !views.pilot, 'E or V just after the loss gives an order');

  // A dialog frees the mouse and lets go of the keys, and the ride goes on after it.
  const last = spawn('light_tank', bx, by + 3);
  run(1);
  views.enter(last);
  press('w');
  run(3);
  views.suspend(true);
  run(3);
  check(views.pilot?.unitId === last.id && last.drive?.throttle === 0, 'a dialog leaves the unit driving, or ends the ride');

  c.dispose();
  if (failures) process.exit(1);
  console.log('riding check passed (hand-back after a pause and a reload, idle units, E and held keys, a lost unit, dialogs)');
  process.exit(0);
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
