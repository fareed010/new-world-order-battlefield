/**
 * With closed eyes a player hears which nation fires, with open eyes he sees which weapon it is:
 * - in every slot any two nations with weapons of their own differ in the report of the gun, by more than chance makes of it, and in what is seen of the shot;
 * - a launcher fires as many rockets as the row says, each out of a tube of its own, and what is heard keeps their rhythm;
 * - a drone and its team fire no shot: what is heard and seen of them is their flight (app/audio/__checks__/space.ts);
 * - a burst is put together from single rounds only.
 */
import assert from 'node:assert/strict';
import { Color, PerspectiveCamera, Texture, Vector3 } from 'three';
import { pitchSpread } from '@/app/audio/engine';
import { hasRounds } from '@/app/audio/catalog';
import { RECIPES } from '@/app/audio/recipes';
import type { Frame, ModuleContext, ShotFx } from '@/app/play/[matchId]/game3d/contract';
import { create as createFx } from '@/app/play/[matchId]/game3d/fx';
import { lookOf, type RoundLook } from '@/app/play/[matchId]/game3d/fx/rounds';
import { Units } from '@/app/play/[matchId]/game3d/units';
import { ARSENALS, hasOwnArms } from '@/config/arsenal';
import { NEW_MATCH_RULES, getCountryTechTree, type PlayableCountryId, type ResolvedUnit } from '@/config/countries';
import type { DamageClass } from '@/config/units';
import { SUBTILES_PER_TILE as S, type Entity } from '@/engine';
import type { SlotId } from '../arms';
import { firedAt, runningOf, type Fired } from '../index';
import { ROLES } from '../roles';

const NATIONS = (Object.keys(ARSENALS) as PlayableCountryId[]).filter(hasOwnArms);
const tree = (nation: PlayableCountryId) => Object.values(getCountryTechTree(nation, null, { ...NEW_MATCH_RULES, nativeArms: true }).units);
/** What each kind of unit mostly shoots at. */
const PREY: Partial<Record<SlotId, DamageClass>> = { rocket_trooper: 'heavy', light_tank: 'light', heavy_tank: 'heavy', air_guard: 'air', attack_helicopter: 'heavy', artillery: 'structure', volna_battery: 'structure', zagros_battery: 'structure', destroyer: 'structure' };

// --- Any two nations, slot by slot. ---
/** Seconds from one round to the next, on average. */
const pace = ({ rhythm }: Fired) => (rhythm.length > 1 ? rhythm[rhythm.length - 1] / (rhythm.length - 1) : 0);
const apart = (a: number, b: number, share: number) => Math.abs(Math.log((a || 1e-3) / (b || 1e-3))) > Math.log(1 + share);

/** Whether the ear tells two reports from each other. */
function soundsApart(a: Fired, b: Fired): boolean {
  const [p, q] = [a.report, b.report];
  if (p.sound !== q.sound || p.then?.sound !== q.then?.sound || !!p.each !== !!q.each) return true;
  // The pitch of every shot is drawn anew: closer together than that, two of them are one.
  if (apart(p.rate ?? 1, q.rate ?? 1, 2 * pitchSpread(p.sound))) return true;
  if (p.each && (a.rhythm.length !== b.rhythm.length || apart(pace(a), pace(b), 0.2))) return true;
  return apart(p.cutoffHz ?? 20_000, q.cutoffHz ?? 20_000, 0.5) || apart(p.cutS ?? 3, q.cutS ?? 3, 0.4);
}
/** Whether the eye does. A look without a row is the common one. */
function looksApart(a: ResolvedUnit, b: ResolvedUnit, at: DamageClass | null): boolean {
  const [p, q] = [a, b].map((u): RoundLook => {
    const { shot, warhead } = firedAt(u, u.weapon!, at);
    return shot ?? lookOf(warhead, u.weapon!.damage, 1);
  });
  return JSON.stringify(p) !== JSON.stringify(q);
}

const slots = new Map<string, { nation: PlayableCountryId; unit: ResolvedUnit }[]>();
for (const nation of NATIONS)
  for (const unit of tree(nation)) {
    const role = ROLES[unit.id as SlotId];
    if (unit.native && unit.weapon && !unit.weapon.sends && !unit.flight && role) slots.set(role, [...(slots.get(role) ?? []), { nation, unit }]);
  }

const alike: string[] = [];
let pairs = 0;
for (const [role, rows] of slots)
  rows.forEach((a, i) => {
    for (const b of rows.slice(i + 1)) {
      pairs++;
      const at = PREY[a.unit.id as SlotId] ?? null;
      const who = `${role}: ${a.nation} and ${b.nation}`;
      if (!soundsApart(firedAt(a.unit, a.unit.weapon!, at), firedAt(b.unit, b.unit.weapon!, at))) alike.push(`${who} sound alike`);
      if (!looksApart(a.unit, b.unit, at)) alike.push(`${who} fire alike`);
    }
  });
assert.deepEqual(alike, [], 'give one of the two a report or a shot of its own in src/app/arsenal');
assert.ok(pairs >= 10 * 10, `only ${pairs} pairs were compared`);

// --- Bursts are made of what is one round. ---
for (const rows of slots.values())
  for (const { nation, unit } of rows)
    for (const at of ['none', 'light', 'heavy', 'structure', 'air', null] as const)
      for (const turn of [0, 1]) {
        const { report, rhythm } = firedAt(unit, unit.weapon!, at, turn);
        const who = `${nation}, ${unit.id} at ${at}`;
        if (report.each) assert.ok(rhythm.length > 1 || report.sound === 'weapon_rifle', `${who}: a burst of one round`);
        if (report.each) assert.ok(report.sound in RECIPES || hasRounds(report.sound), `${who}: every take of ${report.sound} is a burst already`);
        // The next shot must not come before this one is over.
        const lasts = rhythm[rhythm.length - 1];
        assert.ok(lasts < unit.weapon!.cooldownTicks / 20, `${who}: its ${rhythm.length} rounds take ${lasts.toFixed(2)} s, it fires every ${(unit.weapon!.cooldownTicks / 20).toFixed(2)} s`);
        assert.ok(runningOf(unit) !== undefined);
      }

// --- Launchers, through the module that draws them. ---
const g = globalThis as { Worker?: unknown; document?: unknown };
g.Worker ??= class { postMessage(): void {} terminate(): void {} };
g.document ??= { createElementNS: () => ({ addEventListener(): void {}, removeEventListener(): void {} }) };

const launchers = [...slots.values()].flat().filter(({ unit }) => firedAt(unit, unit.weapon!, 'structure').shot?.kind === 'salvo');
const list = launchers.map(({ nation, unit }, i) => ({ id: i + 1, kind: 'unit', typeId: unit.id, ownerId: nation, layer: 'ground', x: 16 * S, y: (4 + i * 5) * S, prevX: 16 * S, prevY: (4 + i * 5) * S, tileW: 1, tileH: 1, hp: 100, maxHp: 100, heading: 0, facing: 0, drive: null, transportId: null, naval: unit.id === 'gunboat', lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'idle', cargo: 0, cargoCapacity: 0 }) as unknown as Entity);
const players = NATIONS.map((id) => ({ id, countryId: id, techTree: { unitIds: [] } }));
const camera = new PerspectiveCamera();
const modules: Record<string, unknown> = {};
const state = { tick: 0, width: 32, height: 32, tiles: new Uint8Array(1024), structureGrid: new Int32Array(1024), players };
const terrain = { heightAt: () => 0, normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0), waterLevel: -50 };
const ctx = { terrain, modules, state, width: 32, height: 32, env: { daylight: 1, rain: 0, wet: 0, snow: 0, windX: 0, windZ: 0, airTint: new Color(1, 1, 1), sunDirection: new Vector3(0, 1, 0) }, scene: {}, quality: 'high', camera, veils: [], sceneDepth: new Texture(), cover: new Texture() } as unknown as ModuleContext;
const units = new Units(ctx);
modules.units = units;
const frame = {
  dt: 1 / 20, alpha: 0, nowMs: 0, drive: null, reducedMotion: false, state, units: list, structures: [], remembered: [], theatre: null, viewH: 900, viewW: 1600, dpr: 1, camera, cam: { x: 0, y: 0, zoom: 1, viewW: 1600, viewH: 900 },
  view: { mode: 'command', followId: null, lookYaw: 0, lookPitch: 0, sight: 0, focusX: 16, focusZ: 16, altitude: 10, globeBlend: 0 },
  fx: { shots: [], deaths: [], strikes: [], hits: new Map() }, sees: () => true, shotSight: () => 3, relationOf: () => 'self', colorOf: () => '#ffffff', selection: new Set(),
  sim: { getEntity: (id: number) => list.find((e) => e.id === id), findPlayer: (id: string) => players.find((p) => p.id === id), isHostile: () => false, getUnitDef: (e: Entity) => launchers[e.id - 1].unit },
} as unknown as Frame;
units.update(frame);

type Launch = (shape: string, now: number, life: number, size: number, x: number, y: number, z: number) => object;
interface Stage { now: number; calm: boolean; begin(frame: Frame, now: number): void; bodies: { launch: Launch } }
const fx = createFx(ctx) as unknown as { shot(frame: Frame, s: ShotFx): void; stage: Stage };
const { stage } = fx;
const flown: { at: number; from: string }[] = [];
const launch = stage.bodies.launch.bind(stage.bodies) as Launch;
stage.bodies.launch = (...a) => {
  if (a[0] === 'missile') flown.push({ at: stage.now, from: a.slice(4, 7).map((v) => (v as number).toFixed(3)).join(' ') });
  return launch(...a);
};
const said: string[] = [];
let clock = 0;
/** One salvo, watched to its end; `gone`: seconds after which the launcher is no longer to be seen. */
function salvo(i: number, gone = Infinity): typeof flown {
  const e = list[i];
  flown.length = 0;
  const start = clock;
  stage.begin(frame, clock);
  fx.shot(frame, { shooterId: e.id, targetId: -1, fromX: e.x, fromY: e.y, toX: e.x + 7 * S, toY: e.y, fromUp: 0, toUp: 0, at: 'structure', warhead: launchers[i].unit.weapon!.warhead, damage: 80, bornMs: 0 } as unknown as ShotFx);
  const { pose } = units;
  for (; clock < start + 4; clock += 0.01) {
    if (clock - start > gone) units.pose = () => false;
    stage.begin(frame, clock);
  }
  units.pose = pose;
  return flown.map((f) => ({ ...f, at: f.at - start }));
}
launchers.forEach(({ nation, unit }, i) => {
  const { rhythm, shot } = firedAt(unit, unit.weapon!, 'structure');
  assert.ok(shot?.kind === 'salvo');
  const seen = salvo(i);
  const tubes = units.anchors(list[i])!.muzzles.length;
  assert.equal(seen.length, shot.count, `${nation}, ${unit.id}: ${seen.length} rockets are seen, its row says ${shot.count}`);
  assert.equal(shot.count, tubes, `${nation}, ${unit.id}: ${shot.count} rockets out of ${tubes} tubes`);
  assert.equal(new Set(seen.map((f) => f.from)).size, tubes, `${nation}, ${unit.id}: rockets share a tube`);
  seen.forEach((f, n) => assert.ok(Math.abs(f.at - rhythm[n]) < 0.03, `${nation}, ${unit.id}: rocket ${n + 1} is seen at ${f.at.toFixed(2)} s and heard at ${rhythm[n].toFixed(2)} s`));
  said.push(`${nation} ${seen.length} in ${rhythm[rhythm.length - 1].toFixed(1)} s`);
});
assert.ok(launchers.length >= 5, 'the rocket launchers have no rows any more');
assert.ok(salvo(0, 0.3).length < 3, 'a launcher that is gone or out of sight goes on firing');

console.log(`voices: ${pairs} pairs of nations in ${slots.size} slots sound and fire apart; rockets: ${said.join(', ')}`);
process.exit(0);
