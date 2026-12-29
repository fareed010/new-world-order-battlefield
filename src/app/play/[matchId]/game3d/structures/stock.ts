/**
 * What all structures are drawn with, and the model of every type as geometry. A model is put together from kits, lists of
 * numbers that are far bigger than the geometry made of them: 120 MB for all types. They are let go type by type.
 */

import { Group } from 'three';
import type { Quality } from '../contract';
import { Shape, kitsOf } from './batch';
import { Scars, type Relief } from './damage';
import type { StructureTypeId } from './kinds';
import { SHADE_SIZE } from './kit';
import type { SharedUniforms } from './material';
import { MODEL_IDS, modelOf, type StructureModel } from './models';
import { ownModel, partsOf, type OwnId } from './modelsBattery';
import { styleTexture } from './nations';
import { Parting } from './sight';
import { SurfaceTextures } from './textures';

export interface Model {
  readonly shape: Shape;
  readonly relief: Relief;
}

export class Stock {
  readonly object = new Group();
  readonly textures: SurfaceTextures;
  readonly scars = new Scars();
  readonly parting = new Parting();
  readonly shared: SharedUniforms;
  /** In the order of MODEL_IDS, which is also that of their layers in the contact shade. */
  readonly models: Model[] = [];
  /** What nations in the match build otherwise; their layers come next. */
  readonly batteries = new Map<OwnId, Model>();

  /** `own`: what nations in the match build otherwise. */
  constructor(
    quality: Quality,
    readonly own: readonly OwnId[] = [],
  ) {
    this.textures = new SurfaceTextures(quality === 'low' ? 2 : 8);
    this.shared = {
      uColor: { value: this.textures.color },
      uSurface: { value: this.textures.surface },
      uShade: { value: null },
      uScars: { value: this.scars.texture },
      uStyles: { value: styleTexture() },
      uNight: { value: 0 },
      uTime: { value: 0 },
      uSightEnd: { value: this.parting.end },
      uSightRoom: { value: this.parting.room },
    };
  }

  /** The next type of MODEL_IDS. */
  add(id: StructureTypeId): void {
    this.models.push(this.make(modelOf(id), this.models.length));
  }

  /** A nation's own model of a type; after every type of MODEL_IDS. */
  addBattery(id: OwnId): void {
    const [type, nation] = partsOf(id);
    const own = ownModel(type, nation);
    if (own) this.batteries.set(id, this.make({ ...modelOf(type), build: own.build }, MODEL_IDS.length + this.batteries.size));
  }

  /** A nation with a battery of its own on a base has a launch site of its own too. */
  get ownSites(): boolean {
    return this.own.some((id) => partsOf(id)[0] === 'missile_emplacement');
  }

  private make(model: StructureModel, layer: number): Model {
    const { w, d } = model;
    const kits = kitsOf(model);
    return { relief: { w, d, map: kits[0].heightMap(w, d, SHADE_SIZE) }, shape: new Shape(model, kits, layer, this.shared, this.object) };
  }

  /** Every type at once. */
  static full(quality: Quality, own: readonly OwnId[] = []): Stock {
    const stock = new Stock(quality, own);
    for (const id of MODEL_IDS) stock.add(id);
    for (const id of own) stock.addBattery(id);
    return stock;
  }
}
