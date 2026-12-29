/**
 * One structure type as it is drawn: the type's model, the roofs and tower of the nation that built it, all as
 * coarse as their size on screen allows.
 */

import type { Group, Matrix4, PerspectiveCamera } from 'three';
import type { StructureTypeId } from './kinds';
import { Shape, UNMOVED, kitsOf, levelAt, type Base, type Batch, type Look } from './batch';
import type { Relief } from './damage';
import { FITTED, Kit, SHADE_SIZE, type Fit, type Level } from './kit';
import type { SharedUniforms } from './material';
import { MECHANISMS, OWN_MECHANISMS, type Mechanism } from './silo';
import { LANDMARKS, ROOFS } from './modelsNation';
import { BUILDS, siloWorks } from './modelsSilo';
import { mechanismAt, roofFits, standFit, styleAt, type Landmark, type RoofForm } from './nations';

/** Where everything is seen from this frame. */
export class Eye {
  private x = 0;
  private y = 0;
  private z = 0;
  /** Pixels a tile takes up at a distance of one tile. */
  private scale = 1;

  set(camera: PerspectiveCamera, viewH: number): void {
    const e = camera.matrixWorld.elements;
    [this.x, this.y, this.z] = [e[12], e[13], e[14]];
    this.scale = (viewH / 2) * camera.projectionMatrix.elements[5];
  }

  level(at: Matrix4): Level {
    const e = at.elements;
    return levelAt(this.scale / Math.max(0.1, Math.hypot(e[12] - this.x, e[13] - this.y, e[14] - this.z)));
  }
}

interface Extra {
  readonly shape: Shape;
  readonly kit: Kit;
  readonly base: Base;
}

const mapKeys = <K extends string, V, R>(o: Readonly<Record<K, V>>, f: (v: V) => R) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v as V)])) as Record<K, R>;

/** The roofs, towers and superweapons, shared by every type and nation. */
export class NationParts {
  private readonly roofs: Record<RoofForm, { shape: Shape; kit: Kit }>;
  private readonly towers: Record<Landmark, { shape: Shape; kit: Kit }>;

  private readonly silos: ReadonlyMap<Mechanism, { shape: Shape; kit: Kit }>;

  /** `own`: some nation in this match has its own weapons. */
  constructor(shared: SharedUniforms, parent: Group, all: Batch[], own: boolean) {
    const make = (build: (k: Kit) => void) => {
      const kits = kitsOf({ w: 1, d: 1, build });
      const shape = new Shape({ w: 1, d: 1, build }, kits, 0, shared, parent);
      all.push(...shape.levels);
      return { shape, kit: kits[0] };
    };
    this.roofs = mapKeys(ROOFS, (r) => make(r.build));
    this.towers = mapKeys(LANDMARKS, make);
    const silos = new Map(Object.values(MECHANISMS).map((m) => [m, make((k) => siloWorks(k, m))]));
    // Works that look the same and are only fired in another way are drawn as one.
    if (own) for (const m of Object.values(OWN_MECHANISMS)) silos.set(m, silos.get(Object.values(MECHANISMS).find((c) => BUILDS[c.drill] === BUILDS[m.drill])!) ?? make((k) => siloWorks(k, m)));
    this.silos = silos;
  }

  extras(type: StructureTypeId, style: number, { w, d, shade }: Base, own: boolean): Extra[] {
    const a = styleAt(style);
    const on = (fit: Fit): Base => ({ fit, w, d, shade });
    const silo = type === 'superweapon_site' ? [{ ...this.silos.get(mechanismAt(style, own))!, base: on(UNMOVED) }] : [];
    if (!a) return silo;
    const stand = standFit(type);
    return [...silo, ...roofFits(type, a.roofForm).map((fit) => ({ ...this.roofs[a.roofForm], base: on(fit) })), ...(stand ? [{ ...this.towers[a.landmark], base: on(stand) }] : [])];
  }
}

interface Dressed {
  readonly extras: readonly Extra[];
  readonly relief: Relief;
  readonly height: number;
}

export class House {
  private readonly dressed: (Dressed | undefined)[] = [];

  constructor(
    private readonly type: StructureTypeId,
    readonly shape: Shape,
    private readonly bare: Relief,
    private readonly parts: NationParts,
    private readonly eye: Eye,
    /** Belongs to a nation whose own weapons are switched on. */
    private readonly own = false,
  ) {}

  get full(): Batch {
    return this.shape.full;
  }

  /** The type as this nation builds it; worked out when the first one is seen. */
  private as(style: number): Dressed {
    return (this.dressed[style] ??= this.dress(style));
  }

  private dress(style: number): Dressed {
    const extras = this.parts.extras(this.type, style, this.full.base, this.own);
    const { w, d, map } = this.bare;
    const relief = { w, d, map: map.slice() };
    let height = this.full.height;
    for (const e of extras) {
      e.kit.heightMap(w, d, SHADE_SIZE, relief.map, e.base.fit);
      height = Math.max(height, e.base.fit.y + e.kit.height * e.base.fit.sy);
    }
    return { extras, relief, height };
  }

  height(style: number): number {
    return this.as(style).height;
  }
  relief(style: number): Relief {
    return this.as(style).relief;
  }

  /** `near`: draw the small fittings too. */
  add(matrix: Matrix4, look: Look, near: boolean): void {
    const level = this.eye.level(matrix);
    this.shape.add(matrix, look, level, near);
    for (const e of this.as(look.style).extras) e.shape.add(matrix, look, level, false, e.base);
  }

  /** The slab and what still stands on it, cut down by the row of scars in `look`. */
  remains(matrix: Matrix4, look: Look): void {
    this.shape.add(matrix, look, Math.max(FITTED, this.eye.level(matrix)) as Level);
  }
}
