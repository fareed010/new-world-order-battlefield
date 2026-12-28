/**
 * Everything that meets the picture of a unit is at the height the unit is drawn at: a driver's aim, the box of its bar, the
 * marks, the guns of tanks and buildings, sounds, shadow and camera, for a helicopter and a jet in the air, a helicopter on
 * the ground and on its way up, and a tank. Through the real callers; and a new copy of the height is a lint error. Run by test:relay.
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Linter } from 'eslint';
import { InstancedMesh, PerspectiveCamera, Sphere, Vector3 } from 'three';
import { getAudio } from '@/app/audio/engine';
import { SUBTILES_PER_TILE as S, type Entity } from '@/engine';
import plugin from '../../../../../../tools/eslintRules.mjs';
import { drawKiller, type GunHudInput } from '../../game/gunHud';
import { Gunnery, type GunneryHost } from '../../game/gunnery';
import type { Camera } from '../../game/iso';
import { MatchAudio } from '../../game/matchAudio';
import { Pilot } from '../../game/pilot';
import { hitUp, muzzleUp, unitOnScreen } from '../../game/renderer';
import { BattleView } from '../BattleView';
import { create as createCamera } from '../camera';
import type { Frame, ModuleContext, ShotFx, UnitPose } from '../contract';
import { bodyAt, drawnAt, flatUp, flightUp, middleOver, tilesUp, type DrawnPlace, type OwnedUnit } from '../drawnAt';
import { Stage } from '../fx/stage';
import { Soundstage } from '../soundstage';
import type { Structures as StructuresModule } from '../structures';
import { Units } from '../units';

const DT = 1 / 60;
const WIDTH = 60;
const heightAt = (x: number) => x * 0.05;
const newPose = (): UnitPose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 });
const any = <T>(o: unknown) => o as T;

// The buildings bring their pictures along; here a picture is its address.
const load = createRequire(import.meta.url);
for (const kind of ['.webp', '.jpg', '.png']) any<{ extensions: Record<string, (m: { exports: unknown }, file: string) => void> }>(load).extensions[kind] = (m, file) => void (m.exports = file);
const { Structures } = load('../structures') as { Structures: typeof StructuresModule };

// The models are built on the spot: a worker that never answers keeps the module from trying.
any<{ Worker?: unknown }>(globalThis).Worker ??= class { postMessage(): void {} terminate(): void {} };
const terrain = { heightAt, solidAt: heightAt, normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0), waterLevel: -1 };
const ctx = any<ModuleContext>({ terrain, modules: {}, state: { players: [] }, env: { daylight: 1 }, quality: 'low', camera: new PerspectiveCamera(), veils: [] });
const units = new Units(ctx);

const make = (id: number, typeId: string, x: number, z: number, more: object = {}): Entity => any<Entity>({
  id, kind: 'unit', typeId, ownerId: 'a', category: 'aircraft', layer: 'air', x: x * S, y: z * S, prevX: x * S, prevY: z * S, hp: 100, maxHp: 100, heading: 0, facing: 0, drive: null, transportId: null, naval: false,
  lastFireTick: -1, lastFireTargetId: null, lastFireAim: null, targetId: null, order: 'idle', cargo: 0, cargoCapacity: 0, tileW: 0, tileH: 0, cooldown: 0, kills: 0, lastCrushTick: -1, ...more,
});
const parked = make(1, 'attack_helicopter', 10, 10);
const helicopter = make(2, 'attack_helicopter', 40, 10);
const jet = make(3, 'talon_vtol', 40, 20);
const tank = make(4, 'heavy_tank', 40, 30, { category: 'vehicle', layer: 'ground' });
const gunner = make(5, 'heavy_tank', 40, 40, { category: 'vehicle', layer: 'ground', order: 'attack' });
const all = [parked, helicopter, jet, tank, gunner];
const airfield = any<Entity>({ id: 50, kind: 'structure', typeId: 'airfield', ownerId: 'a', complete: true, hp: 1, x: 9 * S, y: 7 * S, tileW: 3, tileH: 2 });
const structureGrid = new Int32Array(WIDTH * WIDTH);
for (let z = 7; z < 9; z++) for (let x = 9; x < 12; x++) structureGrid[z * WIDTH + x] = 50;
const sim = {
  getEntity: (id: number) => all.find((e) => e.id === id), findPlayer: () => undefined, isHostile: () => true, config: {}, tick: 0, state: { entities: all },
  getUnitDef: () => ({ name: 'x', producedBy: 'airfield', category: 'vehicle', weapon: { damage: 50, warhead: 'cannon', splashTiles: 0 } }),
};
const camera = new PerspectiveCamera();
const view = { mode: 'command', followId: null as number | null, focusX: 0, focusZ: 0, lookYaw: 0, lookPitch: 0, sight: 0, altitude: 0, globeBlend: 0 };
const frame = {
  dt: DT, alpha: 0, nowMs: 0, drive: null as unknown, reducedMotion: false, state: { tick: 0, width: WIDTH, height: WIDTH, tiles: new Uint8Array(WIDTH * WIDTH), structureGrid }, units: all, structures: [airfield], remembered: [],
  viewW: 1600, viewH: 900, dpr: 1, camera, view, cam: { x: 0, y: 0, zoom: 1, viewW: 1600, viewH: 900 }, theatre: null, localNationId: 'a',
  fx: { shots: [], deaths: [], strikes: [], hits: new Map() }, sees: () => true, seesPoint: () => true, relationOf: () => 'self', colorOf: () => '#ffffff', sim,
};
const run = (seconds: number) => {
  for (let i = 0; i < seconds * 60; i++) {
    if (i % 3 === 0) frame.state.tick++;
    frame.alpha = (i % 3) / 3;
    frame.nowMs += DT * 1000;
    units.update(any<Frame>(frame));
  }
};

/** The same moment once more. */
const again = () => {
  frame.dt = 0;
  units.update(any<Frame>(frame));
  frame.dt = DT;
};

/** The match's own answer to where a unit is drawn, over these units. */
const eyes = any<BattleView>(Object.create(BattleView.prototype, {
  overGlobe: { value: false }, world: { value: { modules: { units }, terrain } }, pose: { value: newPose() }, size: { value: { radius: 0, height: 0 } },
}));

const audio = getAudio();
let heard = NaN;
Object.defineProperty(audio, 'placed', { get: () => true });
audio.playInWorld = audio.blastInWorld = (_id: string, _x: number, _z: number, up: number) => {
  heard = up;
  return true;
};
/** How high each of them takes this unit to be, over the ground. `posed`: the 3D world drew it. */
type Ask = (e: Entity, posed: boolean) => number;
const place: DrawnPlace = { x: 0, y: 0, up: 0 };
const pose = newPose();
const over = (p: { x: number; y: number }) => p.y - heightAt(p.x);

const ears = new MatchAudio(any(sim), 'a', 'a', () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }), any({ drawnUp: (e: Entity) => drawnAt(shown ? eyes : {}, e, 1, place).up }));
let shown = true;
const stageOf = (posed: boolean) => new Soundstage({ modules: posed ? { units } : {}, groundAt: heightAt, wind: { windX: 0, windZ: 0 } });
const shotAt = (e: Entity) => any<ShotFx>({ targetId: e.id, shooterId: gunner.id, fromX: gunner.x, fromY: gunner.y, toX: e.x, toY: e.y, fromUp: 4, toUp: 2, warhead: 'cannon', damage: 50 });

const ASKED: Readonly<Record<string, Ask>> = {
  'the aim of a driver': (e, posed) => {
    const out = { x: 0, y: 0, z: 0 };
    const from = posed ? eyes : { heightAt, unitSize: () => null };
    Pilot.prototype.middle.call(any({ eyes: from, drawn: { x: 0, y: 0, up: 0 } }), e, out);
    return over(out) - middleOver(e, from.unitSize(e)?.height);
  },
  'the box of its bar': (e, posed) => {
    let up = 0;
    const projection = { unitAt: posed ? eyes.unitAt.bind(eyes) : undefined, toScreen: (x: number, y: number, high = 0) => ((up = Math.max(up, high)), { x, y }), pxPerTile: () => 60, unitSize: (u: OwnedUnit) => eyes.unitSize(u) };
    unitOnScreen(any<Camera>({ x: 0, y: 0, zoom: 1, viewW: 1600, viewH: 900, projection }), e, e.x / S, e.y / S);
    return up;
  },
  'the number over a hit': (e, posed) => {
    const guns = new (any<new (host: GunneryHost, unit: Entity, eyes?: unknown) => Gunnery>(Gunnery))(any({ sim, nationId: 'a', sees: () => true }), e, posed ? eyes : {});
    return any<{ watched: Map<number, { up: number }> }>(guns).watched.get(e.id)!.up - middleOver(e, posed ? eyes.unitSize(e)?.height : undefined) - 0.5;
  },
  'the mark over a killer': (e, posed) => {
    let up = 0;
    drawKiller(any<GunHudInput>({ w: 1600, h: 900, alpha: 1, unitAt: posed ? eyes.unitAt.bind(eyes) : undefined, markAt: (_x: number, _y: number, high: number) => ((up = high), false) }), e);
    return up - 0.9;
  },
  'the gun of a tank': (e) => {
    gunner.targetId = e.id;
    again();
    const { aimX, aimY } = any<{ aimX: number; aimY: number }>(units.rig(gunner.id));
    return over({ x: aimX, y: aimY }) - 0.15;
  },
  'the gun of a building': (e, posed) => {
    let up = NaN;
    const building = { type: 'missile_emplacement', x: 45, y: heightAt(45), z: 15, watch: null, alert: 1, idle: 0, look: { yaw: 0, pitch: 0, light: 1, seed: 0 } };
    const on = any<Entity>({ id: 60, complete: true, lastFireTick: -1, targetId: e.id });
    const self = { ctx: { terrain, modules: posed ? { units } : {} }, threat: { guard: () => undefined, defence: (_b: unknown, _m: boolean, at: Vector3 | null) => at && (up = over(at)) }, mark: new Vector3(), aimPose: newPose(), groundAt: heightAt };
    any<{ aim(b: unknown, e: Entity, f: Frame): void }>(Structures.prototype).aim.call(self, building, on, any<Frame>({ ...frame, theatre: null }));
    return up - 0.15;
  },
  'smoke parting before a rider': (e, posed) => {
    let up = NaN;
    const p = bodyAt(posed ? units : undefined, e, frame.alpha, heightAt, newPose());
    camera.position.set(p.x - 6, p.y + 1, p.z);
    const self = {
      ctx: { modules: posed ? { units } : {} }, riding: true, sight: { clearing: { value: 0 }, clearAt: { value: { z: 0 } }, riderAt: { value: { w: 0, set: () => undefined } } }, sightLine: new Vector3(), ball: new Sphere(), mark: new Vector3(), pose: newPose(),
      ground: heightAt, groundAt: heightAt, frame: (_f: Frame, at: Vector3) => (up = over(at)),
    };
    any<{ part(f: Frame): void }>(Stage.prototype).part.call(self, any<Frame>({ ...frame, units: [e], structures: [], view: { ...view, mode: 'first' }, drive: { aim: new Vector3(p.x, p.y + 0.2, p.z) } }));
    return up - 0.2;
  },
  'the sound of a hit on it': (e, posed) => {
    any<{ lands(f: Frame, s: ShotFx, own: null, riding: boolean): void }>(stageOf(posed)).lands(any<Frame>(frame), shotAt(e), null, false);
    return heard;
  },
  'the sound of its engine': (e, posed) => {
    const stage = any<{ pose: UnitPose; run(...of: unknown[]): void }>(stageOf(posed));
    const voice = { yaw: null, work: 0, distance: -1, running: { reach: 40 }, sound: { update: () => undefined } };
    stage.run(frame, e, voice, false, false, 0, false, DT);
    return over(stage.pose);
  },
  'the sound of its gun': (e, posed) => {
    shown = posed;
    any<{ weapon(e: Entity, at: null): void }>(ears).weapon(e, null);
    return heard;
  },
  'the camera behind it': (e, posed) => {
    if (!posed) return flightUp(e);
    const rig = createCamera(any<ModuleContext>({ terrain, modules: { units } }));
    rig.update(any<Frame>({ ...frame, units: [], structures: [], reducedMotion: true, view: { ...view, mode: 'third', followId: e.id } }));
    const high = (id: number) => 0.8 * (units.anchors(all.find((o) => o.id === id)!)?.boomHeight ?? 0);
    return over(any<{ body: Vector3 }>(rig).body) - high(e.id);
  },
  'its shadow': (e, posed) => {
    if (!posed) return flightUp(e);
    units.pose(e.id, pose);
    let up = NaN;
    camera.position.set(pose.x - 4, pose.y + 6, pose.z);
    camera.lookAt(pose.x, pose.y, pose.z);
    camera.updateMatrixWorld();
    again();
    units.object.traverse((o) => {
      if (!(o instanceof InstancedMesh) || !o.castShadow) return;
      const m = o.instanceMatrix.array;
      for (let i = 0; i + 15 < m.length; i += 16) if (Math.hypot(m[i + 12] - pose.x, m[i + 14] - pose.z) < 0.02 && m[i + 15] === 1) up = m[i + 13] - heightAt(pose.x);
    });
    return up;
  },
};
/** The quietest height of a sound (matchAudio.ts, soundstage.ts): a unit on the ground is heard from there. */
const LEAST_HEARD = 0.25;
/** Guns meet a body a little over or under its middle: that much is no other height. */
const NEAR = 0.22;

const wrong: string[] = [];
function ask(name: string, e: Entity, posed: boolean): void {
  const truth = posed && units.pose(e.id, pose) ? over(pose) : flightUp(e);
  const row: string[] = [];
  for (const [who, of] of Object.entries(ASKED)) {
    if (who === 'the gun of a tank' && !posed) continue;
    const said = of(e, posed);
    const off = Math.abs(said - truth);
    const quiet = who.startsWith('the sound') && said <= LEAST_HEARD && truth <= LEAST_HEARD;
    row.push(`${who} ${said.toFixed(2)}`);
    if (!(off < NEAR) && !quiet) wrong.push(`${name}, drawn ${truth.toFixed(2)} up: ${who} has ${Number.isNaN(said) ? 'nothing there' : said.toFixed(2)}`);
  }
  if (process.env.VERBOSE) console.log(`${name} ${truth.toFixed(2)}: ${row.join(', ')}`);
}

run(24);
units.pose(parked.id, pose);
assert.ok(over(pose) < 0.05, 'setup: the helicopter by its airfield is not down');
ask('a helicopter in the air', helicopter, true);
ask('a jet', jet, true);
ask('a helicopter on the ground', parked, true);
ask('a tank', tank, true);
parked.order = 'move';
run(0.9);
units.pose(parked.id, pose);
assert.ok(over(pose) > 0.3 && over(pose) < 1.3, `setup: the helicopter is ${over(pose).toFixed(2)} up, not on its way`);
ask('a helicopter taking off', parked, true);
ask('a helicopter the 3D world has not drawn yet', helicopter, false);
ask('a tank the 3D world has not drawn yet', tank, false);
units.dispose();

// The shot that destroys its target finds nobody there any more, and is heard where it was.
for (const [what, at, toUp, up] of [['a helicopter', 'air', 24, flightUp(helicopter)], ['a tank', 'heavy', 2, 0], ['a building', 'structure', 12, 0]] as const) {
  any<{ lands(f: Frame, s: ShotFx, own: null, riding: boolean): void }>(stageOf(true)).lands(any<Frame>(frame), any<ShotFx>({ ...shotAt(tank), targetId: 99, toUp, at }), null, false);
  if (Math.abs(heard - Math.max(0.2, up)) > 0.16) wrong.push(`the last shot at ${what}, ${up.toFixed(2)} up, is heard ${heard.toFixed(2)} up`);
}

for (const w of wrong) console.error(`FAIL: ${w}`);
assert.equal(wrong.length, 0, `${wrong.length} heights that are not the height of the picture: ask game3d/drawnAt.ts`);

// The flat picture: aircraft are painted 22 pixels over their shadow, and shots leave and meet them there.
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} px, not ${b}`);
near(flatUp(flightUp(helicopter)), 22);
near(tilesUp(flatUp(0.55)), 0.55);
near(muzzleUp(helicopter, flightUp(helicopter)), 26);
near(hitUp(helicopter, flightUp(helicopter)), 24);
near(muzzleUp(tank, 0), 4);
near(hitUp(tank, 0), 2);

// The copies there were, word for word, and what may stay.
const rule = [{ plugins: { frontline: plugin }, rules: { 'frontline/flight-height': 'error' } }] as unknown as Linter.Config[];
const faults = (code: string) => new Linter().verify(code, rule).map((m) => m.message);
const COPIES = {
  'units/rig.ts': 'const AIR_HEIGHT = 1.6;',
  'units/rig.ts, aim': "const y = ground + (t.layer === 'air' ? AIR_HEIGHT : building ? 0.4 : 0.15);",
  'matchAudio.ts': 'const AIR_UP = 1.6;',
  'matchAudio.ts, playAt': 'play(id, air ? AIR_UP : LOW_UP);',
  'soundstage.ts': "const up = target?.layer === 'air' ? 1.6 : 0.2;",
  'fx/stage.ts': "for (const e of units) consider(e, e.layer === 'air' ? 1.6 : 0.2, 0.5);",
  'fx/movers.ts': "p.y = ground + (e.layer === 'air' ? 1.6 : 0);",
  'structures/index.ts': "const lift = ground + (target.layer === 'air' ? 1.6 : 0.2) - b.y;",
  'gunnery.ts': "w.up = e.kind === 'structure' ? 1.1 : e.layer === 'air' ? 2.1 : 0.75;",
  'renderer.ts': 'const AIR_OFFSET = 22;',
  'renderer.ts, blast': 'if (air) p.y -= AIR_OFFSET * cam.zoom;',
  'controller.ts, shot': "push(target.kind === 'structure' ? 12 : target.layer === 'air' ? 24 : 2);",
  'controller.ts, ring': 'if (u.air && !cam.projection) c.y -= 22 * zoom;',
};
for (const [where, code] of Object.entries(COPIES)) {
  const [said] = faults(code);
  assert.ok(said?.includes('drawnAt('), `the copy that was in ${where} is no lint error: ${said}`);
}
for (const code of ["const up = drawnAt(view, e, 1, out).up;", "const arm = e.naval ? 'fleet' : e.layer === 'air' ? 'air' : 'armour';", 'if (air) n += 1;'])
  assert.deepEqual(faults(code), [], `no height of its own: ${code}`);

console.log(`drawnAt: ${Object.keys(ASKED).length} callers agree on the height of what flies, stands and takes off`);
process.exit(0);
