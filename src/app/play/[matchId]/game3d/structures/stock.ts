/**
 * What all structures are drawn with, and the model of every type as geometry. A model is put together from kits, lists of
 * numbers that are far bigger than the geometry made of them: 120 MB for all types. They are let go type by type.
 */

import { Group } from 'three';
import type { PlayableCountryId } from '@/config/countries';
import type { Quality } from '../contract';
import { Shape, kitsOf } from './batch';
import { Scars, type Relief } from './damage';
import type { StructureTypeId } from './kinds';
import { SHADE_SIZE } from './kit';
import type { SharedUniforms } from './material';
import { MODEL_IDS, modelOf, type StructureModel } from './models';
import { BATTERY_MODELS, hasBattery, type BatteryNation } from './modelsBattery';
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
  /** The nations' own missile batteries, for those in the match whose own weapons are switched on; their layers come next. */
  readonly batteries = new Map<BatteryNation, Model>();

  /** `natives`: the nations in the match whose own weapons are switched on. */
  constructor(
    quality: Quality,
    readonly natives: readonly PlayableCountryId[] = [],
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

  /** The own battery of a nation, if it has one; after every type of MODEL_IDS. */
  addBattery(nation: PlayableCountryId): void {
    if (hasBattery(nation)) this.batteries.set(nation, this.make({ ...modelOf('missile_emplacement'), build: BATTERY_MODELS[nation].build }, MODEL_IDS.length + this.batteries.size));
  }

  private make(model: StructureModel, layer: number): Model {
    const { w, d } = model;
    const kits = kitsOf(model);
    return { relief: { w, d, map: kits[0].heightMap(w, d, SHADE_SIZE) }, shape: new Shape(model, kits, layer, this.shared, this.object) };
  }

  /** Every type at once. */
  static full(quality: Quality, natives: readonly PlayableCountryId[] = []): Stock {
    const stock = new Stock(quality, natives);
    for (const id of MODEL_IDS) stock.add(id);
    for (const nation of natives) stock.addBattery(nation);
    return stock;
  }
}
