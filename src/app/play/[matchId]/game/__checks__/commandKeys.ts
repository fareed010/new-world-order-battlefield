/**
 * The command view without a mouse (controller.ts, viewControl.ts), run by test:relay: a building goes up by key alone.
 */
import type { MatchConfig } from '@/shared/types';
import { gridToScreen } from '../iso';
import { aimText } from '../notices';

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

  // Enter builds it at the outline.
  press('1');
  const spot = inner.currentGhost();
  press('Enter');
  run(4);
  check(typeId && mine(typeId).length === 1 && c.placingType === null, 'Enter does not build at the outline');
  check(spot && typeId && Math.abs(mine(typeId)[0]?.x / 256 - (spot.x + spot.w / 2)) <= spot.w, 'Enter builds somewhere else than the outline');

  const text = aimText({ ...c.buildHudSnapshot(), placing: 'power_plant' as never }, false) ?? '';
  check(/Enter/.test(text) && /arrow/i.test(text), `the notice does not name the keys: ${text}`);

  if (failures) process.exit(1);
  console.log('command keys check passed (a building placed by key)');
  process.exit(0);
}
void main();
