/**
 * Showcases for /dev3d. They feed made-up units through the real module, on flat ground with the sea level with it.
 *
 *   /dev3d?module=units,sky&bare=1&scene=lineup             every type in rows (`only=naval` etc. for one category)
 *   /dev3d?module=units,sky&bare=1&scene=armies             what each army builds its own way, one column per army (`only=heavy_tank,rifleman`, `gap=` tiles between columns)
 *   /dev3d?module=units,sky&bare=1&scene=heavy_tank         one type
 *   /dev3d?module=units,sky&bare=1&scene=formation          200 parked units (`n=` for another number); `march`: on the move
 *
 * With bare=1 the scene sets the camera: `turn` (degrees around, 0 = from the front), `tilt` (degrees above), `far` (tiles),
 * `up` (height looked at), `side` (shift right).
 * `inside=1`: from inside one unit, looking `aim` degrees off the bow and `pitch` degrees up (`sight=1`: through its sight); `at`: where its target stands, if not there).
 * `low=1|2` (under fire, holding), `slope=0.3` (ground rising away). `act=move|course|fire|hit|die|aim|idle` (course: a loop with bends, a corner and a turn about; hit: pieces fly off; die: again every `every` ticks; with module=units,sky,fx also the fire), `rate=40` (ticks between shots), `aim=60` (degrees off the bow, with fire or aim), `hp=0.4`, `nation=iran`, `age=0.05` (seconds since the shot, held still).
 */

import { Color, Group, MathUtils, Mesh, MeshStandardMaterial, PlaneGeometry, Quaternion, RepeatWrapping, Vector3, type Texture } from 'three';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import { COUNTRIES, COUNTRY_IDS } from '@/config/countries';
import { AIR_GUARD } from '@/config/arsenal';
import { BASE_UNITS, type UnitDefinition } from '@/config/units';
import { THEATRE_UNITS } from '@/config/theatre/forces';
import type { DeathFx, Frame, ModuleContext, UnitPose, UnitVisuals, ViewState } from '../contract';
import { flightUp } from '../drawnAt';
import { lookTurn, pointOnUnit } from '../unitPoint';
import { ARMIES, armyOf } from './armies';
import { Units } from './index';
import { MODELS, modelFor, shapesOf } from './models';
import { noiseTexture } from './noise';

const CENTRE = 64;
const TICKS_PER_SECOND = 20;
const START = 1000;
const COURSE = [[2, 0], [3, 1], [3, 2.5], [0, 2.5], [3, 2.5], [0, 0]] as const;
const COLORS = ['#3b82f6', '#ef4444', '#22c55e', '#f59e0b', '#a855f7', '#06b6d4', '#ec4899', '#eab308', '#f97316'];

interface Extra {
  id: number;
  typeId: string;
  /** Tiles from the centre. */
  x: number;
  z: number;
  facing: number;
  nation: number;
  hp?: number;
}

const defs = new Map<string, UnitDefinition>([...Object.values(BASE_UNITS), AIR_GUARD, ...Object.values(THEATRE_UNITS), ...Object.values(COUNTRIES).flatMap((c) => c.exclusiveUnits)].map((u) => [u.id, u]));
const categories = new Map<string, string>([...defs.values()].map((u) => [u.id, u.category]));
const homes = new Map(COUNTRY_IDS.flatMap((id, i) => COUNTRIES[id].exclusiveUnits.map((u): [string, number] => [u.id, i])));

function ground(slope: number): Mesh<PlaneGeometry, MeshStandardMaterial> {
  const map: Texture = noiseTexture();
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.set(90, 90);
  const material = new MeshStandardMaterial({ color: new Color(0x9a8a6c), roughness: 0.96 });
  material.onBeforeCompile = (s) => {
    s.uniforms.uGround = { value: map };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGround;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = position.xy;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uGround;\nvarying vec2 vGround;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= 0.62 + 0.4 * texture2D(uGround, vGround * 0.13).r + 0.3 * (texture2D(uGround, vGround * 0.9).a - 0.5) + 0.3 * (texture2D(uGround, vGround * 5.0).b - 0.5);');
  };
  const m = new Mesh(new PlaneGeometry(160, 160), material);
  m.rotation.x = -Math.PI / 2;
  m.position.set(CENTRE, 0, CENTRE);
  if (slope) m.quaternion.premultiply(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(-0.8 * slope, 1, -0.6 * slope).normalize()));
  m.receiveShadow = true;
  return m;
}

function lineup(only: string | null): Extra[] {
  const rows = ['infantry', 'vehicle', 'naval', 'aircraft'].filter((c) => !only || c === only);
  const out: Extra[] = [];
  let z = 0;
  for (const row of rows) {
    const types = Object.keys(MODELS).filter((t) => categories.get(t) === row);
    const gap = row === 'infantry' ? 0.7 : row === 'vehicle' ? 1.15 : row === 'aircraft' ? 1.9 : 2.3;
    types.forEach((typeId, i) => out.push({ id: out.length + 1, typeId, x: (i - (types.length - 1) / 2) * gap, z, facing: 2, nation: homes.get(typeId) ?? (i * 4 + 4) % COUNTRY_IDS.length }));
    z -= row === 'infantry' ? 1.2 : row === 'vehicle' ? 2.3 : 1.4;
  }
  const mid = z / 2;
  return out.map((e) => ({ ...e, z: e.z - mid }));
}

/** One column per army: tanks behind, soldiers before them. */
function armies(only: string | null, gap: number): Extra[] {
  const own = Object.keys(MODELS).filter((t) => shapesOf(t).length > 1 && (!only || only.split(',').includes(t)));
  const out: Extra[] = [];
  let z = 0;
  for (const types of [own.filter((t) => categories.get(t) === 'infantry'), ...own.filter((t) => categories.get(t) !== 'infantry').map((t) => [t])]) {
    if (!types.length) continue;
    ARMIES.forEach((army, i) => types.forEach((typeId, j) => out.push({ id: out.length + 1, typeId, x: (i - 2) * gap + (j - (types.length - 1) / 2) * 0.32, z, facing: 2, nation: COUNTRY_IDS.indexOf(army) })));
    z -= types.length > 1 || categories.get(types[0]) === 'infantry' ? 0.9 : 1.25;
  }
  const mid = Math.min(...out.map((e) => e.z)) / 2;
  return out.map((e) => ({ ...e, z: e.z - mid }));
}

function formation(n: number): Extra[] {
  const mix = ['rifleman', 'rifleman', 'heavy_tank', 'light_tank', 'rocket_trooper', 'recon_buggy', 'artillery', 'rifleman', 'light_tank', 'zagros_battery', 'attack_helicopter', 'jade_guard'];
  const cols = Math.ceil(Math.sqrt(n * 1.6));
  return Array.from({ length: n }, (_, i): Extra => ({
    id: i + 1,
    typeId: mix[(i * 7 + Math.floor(i / cols) * 3) % mix.length],
    x: ((i % cols) - (cols - 1) / 2) * 1.05,
    z: (Math.floor(i / cols) - (n / cols - 1) / 2) * 1.05,
    facing: 1,
    nation: i % cols < cols / 2 ? COUNTRY_IDS.indexOf('iran') : COUNTRY_IDS.indexOf('united_kingdom'),
  }));
}

export function showcase(real: ModuleContext, name: string): UnitVisuals {
  const q = new URLSearchParams(window.location.search);
  const num = (key: string, or: number) => Number(q.get(key) ?? or);
  const act = q.get('act') ?? (name === 'march' ? 'move' : 'idle');
  const nationParam = COUNTRY_IDS.findIndex((id) => id === q.get('nation'));
  const single = modelFor(name, armyOf(COUNTRY_IDS[nationParam >= 0 ? nationParam : (homes.get(name) ?? COUNTRY_IDS.indexOf('iran'))]));
  const list: Extra[] = single && q.has('squad')
    ? Array.from({ length: num('squad', 6) }, (_, i) => ({ id: i + 1, typeId: name, x: (i % 3) * 0.02, z: 0, facing: 0, nation: nationParam >= 0 ? nationParam : COUNTRY_IDS.indexOf('iran') }))
    : single
    ? [{ id: 1, typeId: name, x: 0, z: 0, facing: 0, nation: nationParam >= 0 ? nationParam : (homes.get(name) ?? COUNTRY_IDS.indexOf('iran')), hp: num('hp', 1) }]
    : name === 'lineup'
      ? lineup(q.get('only'))
      : name === 'armies'
      ? armies(q.get('only'), num('gap', 1.2))
      : formation(num('n', 200));

  const flat = {
    heightAt: (x: number, z: number) => (x - CENTRE) * num('slope', 0) * 0.8 + (z - CENTRE) * num('slope', 0) * 0.6,
    normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0),
    raycast: () => false,
    waterLevel: 0,
    object: real.terrain.object,
    update: () => {},
    dispose: () => {},
  };
  const ctx: ModuleContext = Object.create(real, { terrain: { value: flat } });
  const units = new Units(ctx);
  const floor = ground(num('slope', 0));
  const object = new Group();
  object.add(units.object, floor);

  const entities = list.map((l) => {
    const def = categories.get(l.typeId);
    const [x, y] = [(CENTRE + l.x) * SUBTILES_PER_TILE, (CENTRE + l.z) * SUBTILES_PER_TILE];
    const e: Partial<Entity> = {
      id: l.id, kind: 'unit', typeId: l.typeId, ownerId: String(l.nation), x, y, prevX: x, prevY: y, tileW: 1, tileH: 1, hp: Math.round((l.hp ?? 1) * 1000), maxHp: 1000,
      layer: def === 'aircraft' ? 'air' : 'ground', naval: def === 'naval', holdPosition: num('low', 0) === 2, facing: l.facing, heading: l.facing * 32, drive: null, transportId: null, lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'idle',
      cooldown: 0, cargo: 70, cargoCapacity: l.typeId === 'harvester' ? 100 : 0,
    };
    return e as Entity;
  });
  // Something in front of each unit to aim at.
  const targets = new Map(entities.map((e) => {
    const yaw = (e.facing * Math.PI) / 4 + MathUtils.degToRad(num('at', num('aim', 0)));
    return [-e.id, { ...e, id: -e.id, layer: 'ground', x: e.x + Math.cos(yaw) * 5 * SUBTILES_PER_TILE, prevX: e.x + Math.cos(yaw) * 5 * SUBTILES_PER_TILE, y: e.y + Math.sin(yaw) * 5 * SUBTILES_PER_TILE, prevY: e.y + Math.sin(yaw) * 5 * SUBTILES_PER_TILE } as Entity];
  }));
  const sim = {
    getEntity: (id: number) => targets.get(id) ?? entities.find((e) => e.id === id),
    getUnitDef: (e: Entity) => defs.get(e.typeId),
    findPlayer: (id: string) => ({ countryId: COUNTRY_IDS[Number(id)] }),
    isHostile: () => false,
  };
  let tick = START;
  let owed = 0;
  let view: Frame | null = null;
  const speed = num('speed', name === 'march' ? 12 : 20);
  const age = q.get('age');

  const deaths: DeathFx[] = [];
  /** Ticks between one death and the next. */
  const every = num('every', 100);
  let shown = entities;
  let leg = 0;
  const step = () => {
    tick++;
    if (act === 'die' && (tick - START) % every === 40) {
      for (const e of entities) deaths.push({ x: e.x, y: e.y, size: 'small', tileW: 1, tileH: 1, air: e.layer === 'air', up: flightUp(e), bornMs: performance.now() });
      shown = [];
    }
    if ((tick - START) % every === 0) {
      shown = entities;
      deaths.length = 0;
    }
    for (const e of entities) {
      e.cooldown = Math.max(0, e.cooldown - 1);
      e.prevX = e.x;
      e.prevY = e.y;
      if (num('low', 0) === 1) e.hp = e.hp < 995 ? 1000 : e.hp - 1;
      if (act === 'hit' && tick % 40 === 20) e.hp = e.hp < 400 ? 1000 : e.hp - 150;
      if (act === 'course') {
        // Every entity drives the same loop from where it started.
        const [tx, tz] = COURSE[leg];
        const l = list[e.id - 1];
        const [dx, dy] = [(CENTRE + l.x + tx) * SUBTILES_PER_TILE - e.x, (CENTRE + l.z + tz) * SUBTILES_PER_TILE - e.y];
        const d = Math.hypot(dx, dy);
        const go = Math.min(1, speed / Math.max(d, 1));
        e.x += dx * go;
        e.y += dy * go;
        if (d > 0) e.heading = Math.round((Math.atan2(dy, dx) / (Math.PI * 2)) * 256) & 255;
        if (go === 1 && e.id === entities.length) leg = (leg + 1) % COURSE.length;
      }
      if (act === 'move') {
        const yaw = (e.facing * Math.PI) / 4;
        e.x += Math.cos(yaw) * speed;
        e.y += Math.sin(yaw) * speed;
      } else if (act === 'fire' || act === 'aim') {
        e.lastFireTargetId = -e.id;
        if (act === 'fire' && (tick + e.id * 7) % num('rate', 40) === 0) {
          e.lastFireTick = tick;
          e.cooldown = defs.get(e.typeId)?.weapon?.cooldownTicks ?? 0;
        }
        e.order = 'attack';
        e.targetId = -e.id;
      }
    }
  };
  if (act !== 'idle' || q.has('low')) for (let i = 0; i < 2; i++) step();

  const inside = single && q.get('inside') === '1';
  const eyes: ViewState = { mode: 'first', followId: 1, lookYaw: 0, lookPitch: MathUtils.degToRad(num('pitch', 0)), sight: num('sight', 0), focusX: CENTRE, focusZ: CENTRE, altitude: 1, globeBlend: 0 };
  const seat: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  const gaze = new Vector3();
  /** As the camera module sits in a unit. */
  const sit = ({ camera, view: out }: Frame) => {
    const a = units.anchors(entities[0]);
    if (!a || !units.pose(1, seat)) return;
    const look = seat.yaw + MathUtils.degToRad(num('aim', 0));
    eyes.lookYaw = look;
    const head = a.eyeOn === 'head';
    pointOnUnit(a.eye, a.eyeOn === 'hull' ? null : a.turretPivot, head ? look - seat.yaw : lookTurn(gaze.set(Math.cos(look), Math.tan(eyes.lookPitch), Math.sin(look)), seat), head ? eyes.lookPitch : 0, seat, camera.position);
    camera.fov = eyes.sight > 0 ? 15 : 58;
    camera.near = num('near', 0.03);
    camera.far = 900;
    camera.updateProjectionMatrix();
    const flat = Math.cos(eyes.lookPitch);
    camera.lookAt(camera.position.x + Math.cos(look) * flat, camera.position.y + Math.sin(eyes.lookPitch), camera.position.z + Math.sin(look) * flat);
    camera.updateMatrixWorld();
    [out.focusX, out.focusZ, out.altitude] = [seat.x, seat.z, 2];
  };

  const place = (frame: Frame) => {
    if (inside) return;
    if (real.modules.camera) return;
    const first = entities[0];
    const follow = single && (act === 'move' || (act === 'course' && !q.has('far')));
    const [cx, cz] = follow ? [(first.prevX + (first.x - first.prevX) * (view?.alpha ?? 1)) / SUBTILES_PER_TILE, (first.prevY + (first.y - first.prevY) * (view?.alpha ?? 1)) / SUBTILES_PER_TILE] : [CENTRE, CENTRE];
    const r = single ? single.radius * single.scale : 6;
    const foot = single?.motion === 'foot' || single?.motion === 'walker';
    const far = num('far', single ? r * (foot ? 3.7 : 3) : name === 'lineup' ? 13 : name === 'armies' ? 11 : 18);
    const turn = MathUtils.degToRad(num('turn', single ? 38 : 90));
    const tilt = MathUtils.degToRad(num('tilt', single ? 18 : 32));
    const air = single ? flightUp(first) : 0;
    const up = air + num('up', single ? r * (foot ? 0.8 : 0.28) : 0);
    const side = num('side', 0);
    const look = new Vector3(cx - Math.sin(turn) * side, up, cz + Math.cos(turn) * side);
    frame.camera.position.set(look.x + Math.cos(turn) * Math.cos(tilt) * far, look.y + Math.sin(tilt) * far, look.z + Math.sin(turn) * Math.cos(tilt) * far);
    frame.camera.fov = num('fov', 30);
    frame.camera.near = 0.02;
    frame.camera.updateProjectionMatrix();
    frame.camera.lookAt(look);
    frame.camera.updateMatrixWorld();
    [frame.view.focusX, frame.view.focusZ, frame.view.altitude] = [look.x, look.z, single ? r * 1.2 : far * 0.6];
  };

  return {
    object,
    ready: units.ready.then(() => {
      for (const l of list) units.warm(l.typeId, COUNTRY_IDS[l.nation]);
    }),
    anchors: (u) => units.anchors(u),
    get aftermath() {
      return units.aftermath;
    },
    mourns: (d) => units.mourns(d),
    pose: (id, out) => units.pose(id, out),
    sizeOf: (u) => units.sizeOf(u),
    update(frame) {
      owed += frame.dt * TICKS_PER_SECOND;
      while (owed >= 1) {
        owed--;
        step();
      }
      view ??= Object.create(frame, {
        units: { get: () => shown },
        fx: { value: { deaths, shots: [] } },
        structures: { value: [] },
        relationOf: { value: (id: string) => (q.get('foe') === '1' || Number(id) % 2 === 1 ? 'enemy' : 'self') },
        seesPoint: { value: () => true },
        sim: { value: sim },
        sees: { value: () => true },
        colorOf: { value: (id: string) => COLORS[Number(id) % COLORS.length] },
        alpha: { get: () => owed },
        state: { get: () => ({ ...frame.state, tick }) },
        drive: { value: null },
        ...(inside ? { view: { value: eyes } } : {}),
      }) as Frame;
      place(frame);
      if (age !== null) for (const e of entities) units.rig(e.id)?.shoot(Number(age) - frame.dt);
      units.update(view);
      if (inside) sit(frame);
    },
    dispose() {
      units.dispose();
      floor.geometry.dispose();
      floor.material.dispose();
    },
  };
}
