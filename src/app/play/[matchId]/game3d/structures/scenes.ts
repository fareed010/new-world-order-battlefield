/**
 * Showcases for /dev3d (`?module=structures&scene=lineup`), laid out from the map's corner on a plain floor:
 *   lineup  every type, finished, four to a row, five tiles apart
 *   stages  one type per row: four steps of construction, then damaged, then nearly destroyed
 *   night   the line-up with the lights on
 *   launches  every nation's superweapon site, over and over: the last seconds of the countdown, then the launch
 *   batteries  the missile battery of every nation that has its own, a row each: two steps of construction, finished, damaged, nearly destroyed
 *   batteryRuins  the same, shot down as soon as they have been seen
 *   ownLaunches  as launches, for the nations whose own weapons are switched on
 *   nations one base per nation: a row of what it builds, west to east
 *   ruins   eight types as eight nations build them, shot down as soon as they have been seen
 */

import { Group, Mesh, MeshStandardMaterial, PlaneGeometry, type Light } from 'three';
import { defOf, type StructureTypeId } from './kinds';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import type { DeathFx, Frame, ModuleContext, StructureVisuals } from '../contract';
import { MODEL_IDS } from './models';
import { ARCHITECTURE_IDS } from '@/config/architecture';
import { getCountry, type PlayableCountryId } from '@/config/countries';
import { BATTERY_NATIONS } from './modelsBattery';
import { THEATRE_STRUCTURE_IDS } from '@/config/theatre/types';

const FIRST = 10;
const STEP = 5;
const FLOOR = 90;
const STAGES: readonly (readonly [progress: number, hp: number])[] = [[0.12, 1], [0.4, 1], [0.7, 1], [1, 0.6], [1, 0.15]];
const STAGE_TYPES: readonly StructureTypeId[] = ['war_factory', 'power_plant', 'refinery', 'tech_center'];

function exhibit(id: number, typeId: StructureTypeId, column: number, row: number, ownerId: string, progress = 1, hp = 1): Entity {
  const def = defOf(typeId);
  const { w, h } = def.footprint;
  const at = (n: number, size: number) => Math.round((FIRST + n * STEP - size / 2) * SUBTILES_PER_TILE);
  const shown: Partial<Entity> = {
    id,
    kind: 'structure',
    typeId,
    ownerId,
    x: at(column, w),
    y: at(row, h),
    tileW: w,
    tileH: h,
    hp: Math.round(def.hp * hp),
    maxHp: def.hp,
    complete: progress >= 1,
    constructionProgress: Math.round(1000 * progress),
    buildTimeTicks: 1000,
    productionActive: false,
    targetId: null,
    lastFireTargetId: null,
    lastFireTick: -1,
  };
  return shown as Entity;
}

class Showcase implements StructureVisuals {
  readonly object = new Group();
  readonly ready: Promise<void> | undefined;
  private readonly floor = new Mesh(new PlaneGeometry(FLOOR, FLOOR), new MeshStandardMaterial({ color: 0x6f6654, roughness: 1 }));
  private view: Frame | null = null;
  /** Seconds until everything on show is shot down. */
  fallsIn = Infinity;
  private raze: () => void = () => {};

  constructor(
    private readonly inner: StructureVisuals,
    private readonly exhibits: (owners: readonly string[]) => Entity[],
    private readonly before: (frame: Frame) => void = () => {},
    /** Country of an owner that is not in the match. */
    private readonly countries: ReadonlyMap<string, string> = new Map(),
    /** What the exhibits' simulation answers differently. */
    private readonly answers: Partial<Frame['sim']> = {},
  ) {
    this.ready = inner.ready;
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.set(FIRST + STEP * 2, 0, FIRST + STEP * 2);
    this.floor.receiveShadow = true;
    this.object.add(inner.object, this.floor);
  }

  heightOf(typeId: string): number {
    return this.inner.heightOf(typeId);
  }
  muzzle(...args: Parameters<StructureVisuals['muzzle']>): boolean {
    return this.inner.muzzle(...args);
  }

  update(frame: Frame): void {
    this.before(frame);
    if (!this.view) {
      const structures = this.exhibits(frame.state.players.map((p) => p.id));
      const byId = new Map(structures.map((e) => [e.id, e]));
      const sim = Object.assign(Object.create(frame.sim) as Frame['sim'], {
        getEntity: (id: number) => byId.get(id),
        findPlayer: (id: string) => (this.countries.has(id) ? { countryId: this.countries.get(id), lowPower: false } : frame.sim.findPlayer(id)),
        ...this.answers,
      });
      // The workbench reuses one frame, so everything else reads through to it.
      const deaths: DeathFx[] = [];
      this.raze = () => {
        for (const e of structures) deaths.push({ x: e.x + (e.tileW * SUBTILES_PER_TILE) / 2, y: e.y + (e.tileH * SUBTILES_PER_TILE) / 2, size: 'large', tileW: e.tileW, tileH: e.tileH, air: false, up: 0, bornMs: frame.nowMs });
        structures.length = 0;
        byId.clear();
      };
      const fx = Object.create(frame.fx, { deaths: { value: deaths } }) as Frame['fx'];
      this.view = Object.create(frame, { structures: { value: structures }, fx: { value: fx }, remembered: { value: [] }, sim: { value: sim }, ...(this.countries.size ? { colorOf: { value: (id: string) => getCountry(this.countries.get(id) ?? ARCHITECTURE_IDS[0]).color } } : {}) }) as Frame;
    }
    if (this.fallsIn < Infinity && (this.fallsIn -= frame.dt) <= 0) {
      this.fallsIn = Infinity;
      this.raze();
    }
    this.inner.update(this.view);
  }

  dispose(): void {
    this.inner.dispose();
    this.floor.geometry.dispose();
    this.floor.material.dispose();
  }
}

const everyType = (owners: readonly string[]) =>
  MODEL_IDS.map((typeId, i) => exhibit(i + 1, typeId, i % 4, Math.floor(i / 4), defOf(typeId).role === 'tech' ? '' : owners[i % owners.length]));

export function lineup(_ctx: ModuleContext, inner: StructureVisuals): StructureVisuals {
  return new Showcase(inner, everyType);
}

/** The bases and batteries of World Crisis, five to a row. */
export function crisis(_ctx: ModuleContext, inner: StructureVisuals): StructureVisuals {
  return new Showcase(inner, (owners) => THEATRE_STRUCTURE_IDS.map((typeId, i) => exhibit(i + 1, typeId, i % 5, Math.floor(i / 5), owners[i % 2])));
}

/** The three sizes of battery of World Crisis, side by side as each side has them. */
export function crisisBatteries(_ctx: ModuleContext, inner: StructureVisuals): StructureVisuals {
  const nations = ['usa', 'iran'] as const;
  const shown = new Map(nations.map((id) => [`nation-${id}`, id as string]));
  const players = new Map(nations.map((id) => [`nation-${id}`, { countryId: id, lowPower: false, techTree: treeOf(id, id) }]));
  return new Showcase(inner, () => nations.flatMap((id, row) => (['sam_long', 'sam_medium', 'sam_point'] as const).map((typeId, i) => exhibit(row * 10 + i + 1, typeId, i, row, `nation-${id}`))), undefined, shown, { findPlayer: (id: string) => players.get(id) } as unknown as Partial<Frame['sim']>);
}

export function stages(_ctx: ModuleContext, inner: StructureVisuals): StructureVisuals {
  return new Showcase(inner, (owners) => STAGE_TYPES.flatMap((typeId, row) => STAGES.map(([progress, hp], i) => exhibit(row * 10 + i + 1, typeId, i, row, owners[row % owners.length], progress, hp))));
}

export function night(ctx: ModuleContext, inner: StructureVisuals): StructureVisuals {
  const dimmed = new WeakSet<Light>();
  return new Showcase(inner, everyType, () => {
    ctx.env.daylight = 0;
    ctx.scene.traverse((o) => {
      const light = o as Light;
      if (!light.isLight || dimmed.has(light)) return;
      dimmed.add(light);
      light.intensity *= 0.05;
    });
  });
}

const NATION_TYPES: readonly StructureTypeId[] = ['construction_yard', 'barracks', 'war_factory', 'power_plant', 'refinery', 'tech_center'];

export function nations(_ctx: ModuleContext, inner: StructureVisuals): StructureVisuals {
  const shown = new Map(ARCHITECTURE_IDS.map((id) => [`nation-${id}`, id as string]));
  return new Showcase(inner, () => ARCHITECTURE_IDS.flatMap((id, row) => NATION_TYPES.map((typeId, i) => exhibit(row * 10 + i + 1, typeId, i, row, `nation-${id}`))), undefined, shown);
}

const RUIN_TYPES: readonly StructureTypeId[] = ['war_factory', 'barracks', 'power_plant', 'refinery', 'tech_center', 'construction_yard', 'hospital', 'radar'];

export function ruins(_ctx: ModuleContext, inner: StructureVisuals): StructureVisuals {
  const owners = ARCHITECTURE_IDS.map((id) => `nation-${id}`);
  const shown = new Map(ARCHITECTURE_IDS.map((id, i) => [owners[i], id as string]));
  const show = new Showcase(inner, () => RUIN_TYPES.map((typeId, i) => exhibit(i + 1, typeId, i % 4, Math.floor(i / 4), owners[i % owners.length], 1, 0.3)), undefined, shown);
  show.fallsIn = 0.5;
  return show;
}

/** As much of a player's tree as the structures look at; `native`: with the own weapons of this nation. */
const treeOf = (country: string, native?: PlayableCountryId) => ({ superweapon: getCountry(country).superweapon, units: native ? { rifleman: { native: { nation: native } } } : {} });

export function batteryRuins(ctx: ModuleContext, inner: StructureVisuals): StructureVisuals {
  const show = batteries(ctx, inner);
  show.fallsIn = 0.5;
  return show;
}

export function batteries(_ctx: ModuleContext, inner: StructureVisuals): Showcase {
  const shown = new Map(BATTERY_NATIONS.map((id) => [`nation-${id}`, id as string]));
  const players = new Map(BATTERY_NATIONS.map((id) => [`nation-${id}`, { countryId: id, lowPower: false, techTree: treeOf(id, id) }]));
  const steps = [[0.4, 1], [0.75, 1], [1, 1], [1, 0.55], [1, 0.15]] as const;
  return new Showcase(inner, () => BATTERY_NATIONS.flatMap((id, row) => steps.map(([progress, hp], i) => exhibit(row * 10 + i + 1, 'missile_emplacement', i, row, `nation-${id}`, progress, hp))), undefined, shown, { findPlayer: (id: string) => players.get(id) } as unknown as Partial<Frame['sim']>);
}

/** A round of the launch scene: the order comes this long after its start, and the next round this long after that. */
const ORDER_S = 9;
const AFTER_S = 19;
const BATTERY = 100;

export const ownLaunches = (ctx: ModuleContext, inner: StructureVisuals): StructureVisuals => launches(ctx, inner, BATTERY_NATIONS);

/** `natives`: these nations, with their own weapons. */
export function launches(_ctx: ModuleContext, inner: StructureVisuals, natives?: readonly PlayableCountryId[]): StructureVisuals {
  const shown: readonly PlayableCountryId[] = natives ?? ARCHITECTURE_IDS;
  const owners = new Map(shown.map((id) => [`nation-${id}`, id as string]));
  let clock = 0;
  const player = (id: string) => {
    const country = owners.get(id)!;
    // Charge left over at the start of a round, so that the doors open before the order.
    const left = clock < ORDER_S ? ORDER_S - 1 - clock : BATTERY;
    return { countryId: country, lowPower: false, techTree: treeOf(country, natives?.find((n) => n === country)), superweaponCharge: (BATTERY - Math.max(0, left)) * 20, superweaponChargeTicks: BATTERY * 20 };
  };
  const answers = {
    findPlayer: (id: string) => (owners.has(id) ? player(id) : undefined),
    getPowerEvents: () => (clock >= ORDER_S && clock < ORDER_S + 0.2 ? [...owners].map(([ownerId, country]) => ({ kind: '', powerId: getCountry(country).superweapon.id, ownerId, x: 60, y: 14, radiusTiles: 3, tick: 0 })) : []),
  } as unknown as Partial<Frame['sim']>;
  const count = (frame: Frame) => {
    clock = (clock + frame.dt) % (ORDER_S + AFTER_S);
    // Seconds since the order, for scripts that take pictures.
    inner.object.userData.launchS = clock - ORDER_S;
  };
  return new Showcase(inner, () => shown.map((id, i) => exhibit(i + 1, 'superweapon_site', (i % 3) * 2, Math.floor(i / 3) * 2, `nation-${id}`)), count, owners, answers);
}
