/**
 * A nation's machine may differ from the others' in everything, not only in its shape. Russia gets a gun truck of its own in
 * place of its main tank, in the table of models and nowhere else, and everybody who asks must know it: the shot, the eye, the
 * boom, the size, the handling, the hull. The truck is only here, never in the game.
 */

import assert from 'node:assert/strict';
import { PerspectiveCamera, Texture, Vector3 } from 'three';
import { SUBTILES_PER_TILE as S, type Entity } from '@/engine';
import { ARMS } from '@/app/arsenal';
import type { Arms } from '@/app/arsenal/arms';
import { BattleView } from '../../BattleView';
import { create as createCamera } from '../../camera';
import type { Frame, ModuleContext, ShotFx } from '../../contract';
import { create as createFx } from '../../fx';
import { pointOnUnit } from '../../unitPoint';
import { ARMIES } from '../armies';
import { Units } from '../index';
import type { Kit } from '../kit';
import { MODELS, modelFor, shapesOf } from '../models';
import type { ByArmy, UnitModel } from '../models/model';

const g = globalThis as { Worker?: unknown; document?: unknown };
g.Worker ??= class { postMessage(): void {} terminate(): void {} };
g.document ??= { createElementNS: () => ({ addEventListener(): void {}, removeEventListener(): void {} }) };

const tank = modelFor('heavy_tank', 'usa')!;
const truck: UnitModel = {
  ...tank,
  motion: 'wheeled',
  turret: null,
  muzzles: [[2.5, 3.4, 0.9]],
  eye: [1.2, 2.6, -0.7],
  eyeOn: 'hull',
  boom: [3.3, 1.4],
  radius: 7,
  hull: [-5, 5, 1.2],
  build: (k: Kit) => void k.paint('camo').box(10, 2, 2.4, 0.1, [0, 1.4, 0]),
};
const before = shapesOf('heavy_tank');
(MODELS as Record<string, ByArmy>).heavy_tank = { ...MODELS.heavy_tank, russia: truck };
assert.deepEqual(shapesOf('heavy_tank'), before, 'a model of its own replaces the one Russia had');
(MODELS as Record<string, ByArmy>).mcv = { ...MODELS.mcv, russia: truck };
assert.deepEqual(shapesOf('mcv'), ['mcv@usa', 'mcv@russia'], 'the four that still have the same share one shape');

const AT = 16;
const unit = (id: number, ownerId: string, z: number) =>
  ({ id, kind: 'unit', typeId: 'heavy_tank', ownerId, layer: 'ground', x: AT * S, y: z * S, prevX: AT * S, prevY: z * S, tileW: 1, tileH: 1, hp: 100, maxHp: 100, heading: 0, facing: 0, drive: null, transportId: null, naval: false, lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'idle', cargo: 0, cargoCapacity: 0 }) as unknown as Entity;
/** One tank of each army, owned by a player named after it. */
const list = ARMIES.map((army, i) => unit(i + 1, army, 4 + i * 5));
const players = ARMIES.map((army) => ({ id: army, countryId: army, techTree: { unitIds: [] } }));

const terrain = { heightAt: () => 0, normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0), waterLevel: -50 };
const camera = new PerspectiveCamera();
const modules: Record<string, unknown> = {};
const state = { tick: 0, width: 32, height: 32, tiles: new Uint8Array(1024), structureGrid: new Int32Array(1024), players };
const ctx = { terrain, modules, state, width: 32, height: 32, env: { daylight: 1, rain: 0, wet: 0, snow: 0, sunDirection: new Vector3(0, 1, 0) }, quality: 'low', camera, veils: [], sceneDepth: new Texture(), cover: new Texture() } as unknown as ModuleContext;
const units = new Units(ctx);

// Before the first frame, when the pilot may already ask.
assert.equal(units.anchors(list[ARMIES.indexOf('russia')])!.motion, 'wheeled', 'nobody knows whose it is before the first frame');

modules.units = units;
const eyes = createCamera(ctx) as { update(frame: Frame): void };
const view = { mode: 'first', followId: 1, lookYaw: 0, lookPitch: 0, sight: 0, focusX: 0, focusZ: 0, altitude: 0, globeBlend: 0 };
const frame = {
  dt: 1 / 20, alpha: 0, nowMs: 0, drive: null, reducedMotion: true, state, units: list, structures: [], remembered: [], theatre: null, viewH: 900, viewW: 1600, dpr: 1, camera, view, cam: { x: 0, y: 0, zoom: 1, viewW: 1600, viewH: 900 },
  fx: { shots: [], deaths: [], strikes: [], hits: new Map() }, sees: () => true, shotSight: () => 3, relationOf: () => 'self', colorOf: () => '#ffffff', selection: new Set(),
  sim: { getEntity: (id: number) => list.find((e) => e.id === id), findPlayer: (id: string) => players.find((p) => p.id === id), isHostile: () => false, getUnitDef: () => undefined },
} as unknown as Frame;
const battle = Object.create(BattleView.prototype, { world: { value: { modules } }, size: { value: { radius: 0, height: 0 } } }) as BattleView;

/** The effects as the match has them, but for what they do with a shot once they know where it starts. */
const fx = createFx(ctx) as unknown as { shot(frame: Frame, s: ShotFx): void; from: Vector3; mark(): void; fire(): void; stage: { bodies: { launch(kind: string): unknown } } };
const fire = fx.fire;
fx.mark = fx.fire = () => {};

const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
const said: string[] = [];
for (const e of list) {
  const army = e.ownerId;
  const m = army === 'russia' ? truck : tank;
  view.followId = e.id;
  for (let i = 0; i < 30; i++) {
    units.update(frame);
    eyes.update(frame);
  }
  assert.ok(units.pose(e.id, pose));
  /** A point of the model in the world: everything looks straight ahead on level ground. */
  const place = (p: readonly [number, number, number]) => pointOnUnit(new Vector3(...p).multiplyScalar(m.scale), null, 0, 0, pose, new Vector3());

  fx.shot(frame, { shooterId: e.id, targetId: -1, fromX: e.x, fromY: e.y, toX: e.x + 5 * S, toY: e.y, fromUp: 0, toUp: 0, warhead: 'cannon', damage: 70, bornMs: 0 } as unknown as ShotFx);
  const off = fx.from.distanceTo(place(m.muzzles[0]));
  assert.ok(off < 0.02, `${army}: its shot leaves ${off.toFixed(2)} tiles from its own muzzle`);
  said.push(`${army} ${fx.from.clone().sub(new Vector3(pose.x, pose.y, pose.z)).toArray().map((v) => v.toFixed(2)).join(' ')}`);

  const seat = camera.position.distanceTo(place(m.eye));
  assert.ok(seat < 0.1, `${army}: its rider's eye is ${seat.toFixed(2)} tiles from his seat`);

  const size = battle.unitSize(e)!;
  assert.ok(Math.abs(size.radius / units.growOf(e) - m.radius * m.scale) < 1e-9, `${army}: its size is another machine's`);
  assert.equal(battle.motionOf(e), m.motion);
  assert.equal(battle.hasTurret(e), m.turret !== null);
  assert.equal(battle.cabinOf(e), m.eyeOn === 'hull');
  assert.equal(units.anchors(e)!.boomLength, m.boom[0]);
  assert.ok(Math.abs(units.bodyOf(e).wide - m.hull![2] * m.scale) < 1e-6, `${army}: others keep clear of another machine's hull`);
  assert.equal(units.rig(e.id)!.model.motion, m.motion);
}

// Russia's tank fires a missile where the others fire a shell, in the table of looks (src/app/arsenal) and nowhere else.
{
  const table = ARMS as Record<string, Record<string, Arms>>;
  const before = table.russia;
  table.russia = { ...before, heavy_tank: { shot: { kind: 'missile', size: 1, count: 1 } } };
  (frame.sim as unknown as { getUnitDef(e: Entity): unknown }).getUnitDef = (e) => ({ id: e.typeId, category: 'vehicle', weapon: { warhead: 'cannon', damage: 70, splashTiles: 0, cooldownTicks: 40, rangeTiles: 5 }, native: { nation: e.ownerId, trait: '' } });
  fx.fire = fire;
  const flew: string[] = [];
  const { bodies } = fx.stage;
  const launch = bodies.launch.bind(bodies);
  let who = '';
  bodies.launch = (...args) => (flew.push(`${who} ${args[0]}`), launch(...args));
  for (const e of list) {
    who = e.ownerId;
    fx.shot(frame, { shooterId: e.id, targetId: -1, fromX: e.x, fromY: e.y, toX: e.x + 5 * S, toY: e.y, fromUp: 0, toUp: 0, warhead: 'cannon', damage: 70, bornMs: 0 } as unknown as ShotFx);
  }
  assert.deepEqual(flew, ['russia missile'], 'only the tank with a shot of its own fires it');
  table.russia = before;
}

// Whoever asks by type alone does not compile.
// @ts-expect-error -- a type does not say whose machine it is
void (() => units.anchors('heavy_tank'));
// @ts-expect-error -- a type does not say whose machine it is
void (() => battle.unitSize('heavy_tank'));
// @ts-expect-error -- the table holds one model per army
void (() => MODELS.heavy_tank.muzzles);

console.log(`nations: Russia's own machine is known to all who ask; shots leave at ${said.join(', ')}`);
// The units module opens a message port of its own (offthread.ts), which would keep this process waiting.
process.exit(0);
