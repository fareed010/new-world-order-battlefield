/** Terrain module: the battlefield's ground, water, plants and ore, and every question about its height. */

import { ClampToEdgeWrapping, DataTexture, Group, LinearFilter, LinearMipmapLinearFilter, RedFormat, type Texture, type Vector3 } from 'three';
import { getMapDefinition } from '@/config/maps';
import { COUNTRY_MAP_IDS, type CountryMapId } from '@/config/maps/catalog';
import type { Frame, ModuleContext, RayHit, Terrain } from '../contract';
import { drawBorders } from './borders';
import { climateOf } from './climate';
import { Craters } from './craters';
import { buildCover, macroTexture, pictureTexture, nodeTexture, reshade } from './cover';
import { Flora, loadFoliage } from './flora';
import { Ground } from './ground';
import { Hinterland } from './hinterland';
import { Heightfield, WATER_LEVEL, type NodeArea, type TileGrid } from './heightfield';
import { Litter } from './litter';
import { Ore } from './ore';
import { loadImagery, measuredRelief, syntheticRelief } from './relief';
import { uploadOnce, heightTexture, loadDetail, reheight, sharedUniforms, type SharedUniforms } from './shading';
import { Stones } from './stones';
import { TileTexture, type Site } from './tileTexture';
import { Tracks } from './tracks';
import { Water } from './water';

interface Parts {
  field: Heightfield;
  tiles: TileTexture;
  shared: SharedUniforms;
  ground: Ground;
  water: Water;
  hinterland: Hinterland;
  tracks: Tracks;
  flora: Flora;
  stones: Stones;
  ore: Ore;
  litter: Litter;
  craters: Craters;
  shape: DataTexture;
  textures: Texture[];
}

/** Brightness of unexplored country seen from the ground, against the haze on the horizon. */
const MIST = 0.97;

class Battlefield implements Terrain {
  readonly object = new Group();
  readonly waterLevel = WATER_LEVEL;

  constructor(
    private readonly ctx: ModuleContext,
    private readonly parts: Parts,
  ) {
    const { ground, water, hinterland, tracks, flora, stones, ore, litter } = parts;
    this.object.add(ground.object, water.object, hinterland.object, tracks.object, flora.object, stones.object, ore.object);
    if (litter.object) this.object.add(litter.object);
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
    const { shared, tiles, ground, flora, stones, ore, litter, craters } = this.parts;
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
    const { focusX, focusZ } = frame.view;
    shared.uRider.value.set(focusX, this.heightAt(focusX, focusZ) + 0.2, focusZ, riding);
    tiles.update(frame);
    const sites = tiles.takeSites();
    const buildingsAppeared = sites.length > 0;
    if (buildingsAppeared) this.level(sites);
    for (const blast of craters.take(frame)) {
      const dug = craters.strike(blast);
      if (!dug) continue;
      this.reshape(dug);
      for (const part of [flora, stones, ore]) part.blast(blast.x, blast.z, blast.radius);
    }
    ground.update(frame, env.sunDirection);
    flora.update(frame, tiles, buildingsAppeared);
    stones.update(frame, tiles, buildingsAppeared);
    ore.update(frame, tiles, buildingsAppeared);
    litter.update(frame);
  }

  /** Buildings stand on level ground, and everything round them settles with it. */
  private level(sites: readonly Site[]): void {
    for (const s of sites) {
      const area = this.parts.field.level(s.x, s.z, s.w, s.d);
      if (area) this.reshape(area);
    }
  }

  /** Everything drawn follows a change of the heightfield. */
  private reshape(area: NodeArea): void {
    const { field, ground, flora, stones, ore, shape, shared } = this.parts;
    ground.reshape(area);
    reshade(field, area, shape);
    reheight(field, area, shared.uHeights.value as DataTexture);
    for (const part of [flora, stones, ore]) part.settle(area);
  }

  dispose(): void {
    const { tiles, ground, water, hinterland, tracks, flora, stones, ore, litter, craters, textures } = this.parts;
    for (const part of [tiles, ground, water, hinterland, tracks, flora, stones, ore, litter, craters, ...textures]) part.dispose();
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
  const map = { width: state.width, height: state.height, tiles: state.tiles };
  const anisotropy = ctx.renderer.capabilities.getMaxAnisotropy();
  const [imagery, detail, atlas] = await Promise.all([loadImagery(mapId, map, country !== null), loadDetail(quality, anisotropy), loadFoliage(anisotropy)]);

  const seed = seedOf(mapId);
  const climate = climateOf(mapId);
  const relief = imagery.height ? measuredRelief(mapId, map, imagery.height, imagery.around?.height ?? null) : syntheticRelief(mapId, map);
  const satellite = imagery.satellite?.small ?? null;
  // Mined-out ore turns to grass in the live tiles; the ground keeps the shape it had at the start.
  const borders = drawBorders(state.tiles, state.width, state.height, relief.metresAt, satellite);
  const { metresAt } = relief;
  const landBeyond = metresAt && imagery.around ? (x: number, z: number) => metresAt(x, z) > 0 : undefined;
  const grid: TileGrid = { width: state.width, height: state.height, ...borders, landBeyond, spawns: country ? getMapDefinition(country).spawns : [] };
  const field = new Heightfield(grid, relief, seed);
  const cover = buildCover(field, climate, relief, satellite, seed);

  const tiles = new TileTexture(state, borders.tiles);
  const heights = heightTexture(field);
  const shape = nodeTexture(field, cover.shape);
  const splat = uploadOnce(nodeTexture(field, cover.splat));
  const macro = uploadOnce(macroTexture(field, cover, climate, imagery.satellite?.bitmap ?? null, anisotropy));
  const around = imagery.around ? uploadOnce(pictureTexture(imagery.around.bitmap, anisotropy)) : null;
  const abroad = new DataTexture(borders.abroad, state.width, state.height, RedFormat);
  abroad.magFilter = LinearFilter;
  abroad.minFilter = LinearMipmapLinearFilter;
  abroad.generateMipmaps = true;
  abroad.wrapS = abroad.wrapT = ClampToEdgeWrapping;
  abroad.needsUpdate = true;
  const craters = new Craters(field, seed);
  const shared = sharedUniforms(state.width, state.height, tiles.texture, heights, macro, imagery.satellite !== null, abroad, around, craters.texture);
  return new Battlefield(ctx, {
    field,
    shape,
    tiles,
    shared,
    ground: new Ground(field, climate, shared, { detail, splat, shape }),
    water: new Water(field, climate, shared, shape),
    hinterland: new Hinterland(field, relief, shared),
    tracks: new Tracks(field, shared),
    flora: new Flora(field, climate, cover, shared, atlas, splat, quality, seed, borders.abroad),
    stones: new Stones(field, climate, cover, shared, detail.albedo, quality, seed),
    ore: new Ore(field, shared, quality, seed),
    litter: new Litter(field, climate, shared, splat, quality),
    craters,
    textures: [detail.albedo, detail.relief, heights, shape, splat, macro, abroad, ...(around ? [around] : [])],
  });
}
