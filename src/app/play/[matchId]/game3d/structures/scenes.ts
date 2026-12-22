/**
 * Showcases for /dev3d (`?module=structures&scene=lineup`), laid out from the map's corner on a plain floor:
 *   lineup  every type, finished, four to a row, five tiles apart
 *   stages  one type per row: four steps of construction, then damaged, then nearly destroyed
 *   night   the line-up with the lights on
 *   nations one base per nation: a row of what it builds, west to east
 */

import { Group, Mesh, MeshStandardMaterial, PlaneGeometry, type Light } from 'three';
import { BASE_STRUCTURES, type BaseStructureId } from '@/config/structures';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import type { Frame, ModuleContext, StructureVisuals } from '../contract';
import { MODEL_IDS } from './models';
import { ARCHITECTURE_IDS } from '@/config/architecture';
import { getCountry } from '@/config/countries';

const FIRST = 10;
const STEP = 5;
const FLOOR = 90;
const STAGES: readonly (readonly [progress: number, hp: number])[] = [[0.12, 1], [0.4, 1], [0.7, 1], [1, 0.6], [1, 0.15]];
const STAGE_TYPES: readonly BaseStructureId[] = ['war_factory', 'power_plant', 'refinery', 'tech_center'];

function exhibit(id: number, typeId: BaseStructureId, column: number, row: number, ownerId: string, progress = 1, hp = 1): Entity {
  const def = BASE_STRUCTURES[typeId];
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

  constructor(
    private readonly inner: StructureVisuals,
    private readonly exhibits: (owners: readonly string[]) => Entity[],
    private readonly before: (frame: Frame) => void = () => {},
    /** Country of an owner that is not in the match. */
    private readonly countries: ReadonlyMap<string, string> = new Map(),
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
      });
      // The workbench reuses one frame, so everything else reads through to it.
      this.view = Object.create(frame, { structures: { value: structures }, remembered: { value: [] }, sim: { value: sim }, ...(this.countries.size ? { colorOf: { value: (id: string) => getCountry(this.countries.get(id) ?? ARCHITECTURE_IDS[0]).color } } : {}) }) as Frame;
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
  MODEL_IDS.map((typeId, i) => exhibit(i + 1, typeId, i % 4, Math.floor(i / 4), BASE_STRUCTURES[typeId].role === 'tech' ? '' : owners[i % owners.length]));

export function lineup(_ctx: ModuleContext, inner: StructureVisuals): StructureVisuals {
  return new Showcase(inner, everyType);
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

const NATION_TYPES: readonly BaseStructureId[] = ['construction_yard', 'barracks', 'war_factory', 'power_plant', 'refinery', 'tech_center'];

export function nations(_ctx: ModuleContext, inner: StructureVisuals): StructureVisuals {
  const shown = new Map(ARCHITECTURE_IDS.map((id) => [`nation-${id}`, id as string]));
  return new Showcase(inner, () => ARCHITECTURE_IDS.flatMap((id, row) => NATION_TYPES.map((typeId, i) => exhibit(row * 10 + i + 1, typeId, i, row, `nation-${id}`))), undefined, shown);
}
