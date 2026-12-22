/** Terrain module: the battlefield's ground, water, plants and ore, and every question about its height. */

import { Group, type Texture, type Vector3 } from 'three';
import { getMapDefinition } from '@/config/maps';
import { COUNTRY_MAP_IDS, type CountryMapId } from '@/config/maps/catalog';
import type { Frame, ModuleContext, RayHit, Terrain } from '../contract';
import { climateOf } from './climate';
import { buildCover, macroTexture, nodeTexture } from './cover';
import { Flora, loadFoliage } from './flora';
import { Ground } from './ground';
import { Heightfield, WATER_LEVEL, type TileGrid } from './heightfield';
import { loadImagery, measuredRelief, syntheticRelief } from './relief';
import { heightTexture, loadDetail, sharedUniforms, type SharedUniforms } from './shading';
import { Stones } from './stones';
import { TileTexture } from './tileTexture';
import { Water } from './water';

interface Parts {
  field: Heightfield;
  tiles: TileTexture;
  shared: SharedUniforms;
  ground: Ground;
  water: Water;
  flora: Flora;
  stones: Stones;
  textures: Texture[];
}

/** Brightness of unexplored country seen from the ground, against the haze on the horizon. */
const MIST = 0.62;

class Battlefield implements Terrain {
  readonly object = new Group();
  readonly waterLevel = WATER_LEVEL;

  constructor(
    private readonly ctx: ModuleContext,
    private readonly parts: Parts,
  ) {
    const { ground, water, flora, stones } = parts;
    this.object.add(ground.object, water.object, flora.object, stones.object);
  }

  heightAt(x: number, z: number): number {
    return this.parts.field.heightAt(x, z);
  }

  normalAt(x: number, z: number, out: Vector3): Vector3 {
    return this.parts.field.normalAt(x, z, out);
  }

  /** Stops at the water surface where the ground lies below it. */
  raycast(origin: Readonly<Vector3>, direction: Readonly<Vector3>, out: RayHit, maxDistance?: number): boolean {
    return this.parts.field.raycast(origin, direction, out, maxDistance);
  }

  update(frame: Frame): void {
    const { shared, tiles, ground, flora, stones } = this.parts;
    const { env } = this.ctx;
    shared.uTime.value += frame.dt * (frame.reducedMotion ? 0.4 : 1);
    shared.uWind.value.set(env.windX, env.windZ);
    shared.uSun.value.copy(env.sunDirection);
    shared.uDaylight.value = env.daylight;
    const riding = frame.view.mode === 'third' || frame.view.mode === 'first' ? 1 : 0;
    const eye = shared.uAtEyeLevel;
    eye.value += (riding - eye.value) * (frame.reducedMotion ? 1 : 1 - Math.exp(-5 * frame.dt));
    const haze = this.ctx.scene.fog;
    if (haze) shared.uMist.value.copy(haze.color).multiplyScalar(MIST);
    tiles.update(frame);
    const buildingsAppeared = tiles.takeCleared();
    ground.update(frame);
    flora.update(frame, tiles, buildingsAppeared);
    stones.update(frame, tiles, buildingsAppeared);
  }

  dispose(): void {
    const { tiles, ground, water, flora, stones, textures } = this.parts;
    for (const part of [tiles, ground, water, flora, stones, ...textures]) part.dispose();
  }
}

function seedOf(mapId: string): number {
  let h = 2166136261;
  for (let i = 0; i < mapId.length; i++) h = Math.imul(h ^ mapId.charCodeAt(i), 16777619);
  return h & 0xffff;
}

export async function create(ctx: ModuleContext): Promise<Terrain> {
  const { state, mapId, quality } = ctx;
  const country = (COUNTRY_MAP_IDS as readonly string[]).includes(mapId) ? (mapId as CountryMapId) : null;
  const grid: TileGrid = {
    width: state.width,
    height: state.height,
    // Mined-out ore turns to grass in the live tiles; the ground keeps the shape it had at the start.
    tiles: state.tiles.slice(),
    spawns: country ? getMapDefinition(country).spawns : [],
  };
  const anisotropy = ctx.renderer.capabilities.getMaxAnisotropy();
  const [imagery, detail, atlas] = await Promise.all([loadImagery(mapId, grid, country !== null), loadDetail(quality, anisotropy), loadFoliage(anisotropy)]);

  const seed = seedOf(mapId);
  const climate = climateOf(mapId);
  const relief = imagery.height ? measuredRelief(mapId, grid, imagery.height) : syntheticRelief(mapId, grid);
  const field = new Heightfield(grid, relief, seed);
  const cover = buildCover(field, climate, relief, imagery.satellite?.small ?? null, seed);

  const tiles = new TileTexture(state);
  const heights = heightTexture(field);
  const shape = nodeTexture(field, cover.shape);
  const splat = nodeTexture(field, cover.splat);
  const macro = macroTexture(field, cover, climate, imagery.satellite?.bitmap ?? null, anisotropy);
  const shared = sharedUniforms(state.width, state.height, tiles.texture, heights);
  return new Battlefield(ctx, {
    field,
    tiles,
    shared,
    ground: new Ground(field, climate, shared, { detail, macro, splat, shape }),
    water: new Water(field, climate, shared, shape),
    flora: new Flora(field, climate, cover, shared, atlas, splat, quality, seed),
    stones: new Stones(field, climate, cover, shared, detail.albedo, quality, seed),
    textures: [detail.albedo, detail.relief, heights, shape, splat, macro],
  });
}
