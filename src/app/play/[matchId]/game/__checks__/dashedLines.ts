/**
 * No dashed line is stroked far beyond the view, run by `npm run test:relay`. The browser cuts a dashed line into
 * dashes over its whole length: with an army strung out behind the camera, its order lines were half a million px
 * long and a march fell to 8 pictures a second. Everything the overlay can dash is drawn here over a view in which
 * half of the map lies behind the camera.
 */
import { Simulation, Visibility } from '@/engine';
import type { MatchConfig } from '@/shared/types';
import type { Camera, GroundProjection, Point } from '../iso';
import { FogMemory } from '../fogMemory';
import { shareInView } from '../dashedRoute';
import { renderOverlay, type PlacementGhost, type RenderInput } from '../renderer';

const VIEW = { viewW: 1440, viewH: 810 };
const DIAGONAL = Math.hypot(VIEW.viewW, VIEW.viewH) + 40;

function fail(msg: string): never {
  console.error(`FAIL: dashedLines: ${msg}`);
  process.exit(1);
}

/** Records the lines stroked while a dash is set. */
function recorder(): { ctx: CanvasRenderingContext2D; dashed: number[] } {
  const dashed: number[] = [];
  let path: number[] = [];
  let at: Point = { x: 0, y: 0 };
  let dash = false;
  const calls: Record<string, (...a: never[]) => unknown> = {
    beginPath: () => (path = []),
    moveTo: (x: number, y: number) => (at = { x, y }),
    lineTo: (x: number, y: number) => {
      path.push(Math.hypot(x - at.x, y - at.y));
      at = { x, y };
    },
    setLineDash: (d: number[]) => (dash = d.length > 0),
    stroke: () => dash && dashed.push(...path),
    restore: () => (dash = false),
    measureText: () => ({ width: 40 }),
  };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => calls[k as string] ?? t[k as string] ?? (() => undefined),
    set: (t, k, v) => {
      t[k as string] = v;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, dashed };
}

const sim = new Simulation({
  matchId: 'DASH',
  matchSeed: 5,
  tickRateHz: 20,
  inputDelayTicks: 1,
  mapId: 'deu',
  players: [
    { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
    { id: 'b', name: 'B', slot: 1, countryId: 'russia' },
  ],
} as MatchConfig);
const { width, height, entities } = sim.state;
const yard = entities.find((e) => e.ownerId === 'a' && e.kind === 'structure')!;
const mine = entities.filter((e) => e.ownerId === 'a' && e.kind === 'unit');
const foe = entities.find((e) => e.ownerId === 'b' && e.kind === 'structure')!;
/** World3D.gridToScreen: a camera over the yard looking away from the units that follow; what is behind it is held at 0.05 tiles. */
const eye = { x: yard.x / 256, y: yard.y / 256 - 6, up: 12 };
const toScreen = (tx: number, ty: number, up = 0): Point => {
  const ahead = Math.max(0.05, eye.y + 4 - ty);
  return { x: 720 + ((tx - eye.x) / ahead) * 900, y: 405 + ((eye.up - up) / ahead - 1) * 500 };
};
const projection: GroundProjection = { toScreen, toGrid: () => ({ x: 0, y: 0 }), pxPerTile: () => 30, unitSize: () => null, roofOf: () => 1 };
const cam: Camera = { x: 0, y: 0, zoom: 1, ...VIEW, projection };

const [ahead, behind] = [{ x: Math.floor(eye.x), y: Math.floor(eye.y) - 15 }, { x: Math.floor(eye.x) + 9, y: Math.floor(eye.y) + 12 }];
mine.forEach((u, i) => {
  if (i === 0) return Object.assign(u, { order: 'attack', targetId: foe.id, autoTarget: false });
  Object.assign(u, { order: 'move', moveTarget: i % 2 ? ahead : behind, waypoints: i % 2 ? [behind, ahead] : [ahead] });
});
yard.rallyPoint = ahead;
yard.miningRally = behind;
const zone = new Uint8Array(width * height);
for (let y = -9; y < 9; y++) for (let x = -9; x < 9; x++) zone[(Math.floor(eye.y) + y) * width + Math.floor(eye.x) + x] = 1;
const placement: PlacementGhost = { x: ahead.x, y: ahead.y, w: 3, h: 3, ok: true, tiles: new Uint8Array(9).fill(1), zone, reason: null, suggest: behind, ore: { ore: behind, steps: 12 } };

function draw(over: Partial<RenderInput>): number[] {
  const { ctx, dashed } = recorder();
  const vis = new Uint8Array(width * height).fill(Visibility.Visible);
  renderOverlay({ ctx, dpr: 1, cam, sim, localNationId: 'a', vis, memory: new FogMemory('a'), alpha: 1, selection: new Set(), colorOf: () => '#ffffff', placement: null, dragRect: null, markers: [], nowMs: 0, ...over });
  return dashed;
}

if (toScreen(behind.x, behind.y).x < 100_000) fail('the view of this check has nothing far behind the camera');
const cases: [string, Partial<RenderInput>][] = [
  ['order lines', { selection: new Set(mine.map((u) => u.id)) }],
  ['rally lines', { selection: new Set([yard.id]) }],
  ['a building site', { placement }],
];
for (const [what, over] of cases) {
  const lines = draw(over);
  if (!lines.length) fail(`${what}: nothing dashed was drawn`);
  const longest = Math.max(...lines);
  if (longest > DIAGONAL) fail(`${what}: a dashed line of ${Math.round(longest)} px in a view ${Math.round(DIAGONAL)} px across. Dash through strokeDashed (dashedRoute.ts), which keeps to the view`);
}

const near = (share: [number, number] | null, want: [number, number] | null) => (share === null || want === null ? share === want : Math.abs(share[0] - want[0]) + Math.abs(share[1] - want[1]) < 1e-9);
if (!near(shareInView({ x: 10, y: 10 }, { x: 900, y: 700 }, VIEW), [0, 1])) fail('a line in the view is cut');
if (!near(shareInView({ x: 0, y: 100 }, { x: 14480, y: 100 }, VIEW), [0, 0.1])) fail('a line leaving the view is not cut at its edge');
if (!near(shareInView({ x: -900, y: 100 }, { x: 100, y: -900 }, VIEW), null)) fail('a line past the corner of the view is drawn');
console.log(`dashedLines: ${cases.length} kinds of dashed lines keep to the view with the far ends over 100,000 px away`);
