/** Terrain module: the battlefield's ground, water, plants and ore, and every question about its height. */

import { ClampToEdgeWrapping, DataTexture, Group, LinearFilter, LinearMipmapLinearFilter, RedFormat, type Texture, type Vector3 } from 'three';
import { SUBTILES_PER_TILE } from '@/engine';
import { getMapDefinition, type MapDefinition } from '@/config/maps';
import { isEarthMapId } from '@/config/maps/catalog';
import type { Frame, ModuleContext, RayHit, Terrain } from '../contract';
import { breathe, offThread } from '../offthread';
import type { FogUniforms } from '../outOfSight';
import { climateOf } from './climate';
import { crestAt } from './rock';
import { Crags } from './crags';
import { Craters } from './craters';
import { Singed } from './singed';
import { landTexture, macroTexture, pictureTexture, nodeTexture, reshade } from './cover';
import { Flora, loadFoliage } from './flora';
import { Furniture } from './furniture';
import { Ground } from './ground';
import { Hinterland } from './hinterland';
import { WATER_LEVEL, type Heightfield, type NodeArea } from './heightfield';
import { Litter } from './litter';
import { livingOf } from './living';
import { Ore } from './ore';
import { Parting } from './parting';
import { uploadOnce, heightTexture, loadDetail, reheight, sharedUniforms, type SharedUniforms } from './shading';
import { Stones } from './stones';
import { revive, survey, type SurveyJob } from './survey';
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
  crags: Crags;
  stones: Stones;
  ore: Ore;
  litter: Litter;
  furniture: Furniture;
  /** 1 on tiles with a house. */
  built: Uint8Array;
  craters: Craters;
  singed: Singed;
  parting: Parting;
  shape: DataTexture;
  textures: Texture[];
}

const PAVING = { dirt: 0, gravel: 1, asphalt: 2 } as const;
/** Brightness of unexplored country seen from the ground, against the haze on the horizon. */
const MIST = 0.72;
/** Crowns part before the crosshair this far out at most, and at least, in tiles. */
const GAZE_TILES = 9;
const GAZE_LEAST = 5;
/** Tiles free of tall crowns round a rider's eye, and round his unit as he follows it; more in a window shorter than this, where the controls take up much of the picture. */
const ELBOW = { first: { eye: 0.35, unit: 0 }, third: { eye: 1.5, unit: 0.35 }, short: { eye: 1.7, unit: 0.6 } } as const;
const SHORT_PX = 500;
/** An enemy this near (tiles) and this close to the line of aim has the leaves part before it. */
const QUARRY_TILES = 14;
const QUARRY_OFF = 0.8;

/** How far from a point rock is looked for, each way. */
const LEDGE = 0.06;

/** Share of the grass drawn at each level of `lighten`. */
const GRASS_SHARE = [1, 0.8, 0.5] as const;

class Battlefield implements Terrain {
  readonly object = new Group();
  readonly waterLevel = WATER_LEVEL;
  readonly picture?: Texture;
  readonly fog: FogUniforms;
  readonly dryness: number;

  constructor(
    private readonly ctx: ModuleContext,
    private readonly parts: Parts,
  ) {
    const { ground, water, hinterland, tracks, flora, crags, stones, ore, litter, furniture } = parts;
    this.fog = parts.shared;
    this.dryness = climateOf(ctx.mapId).dry;
    if (parts.shared.uCharted.value) this.picture = parts.shared.uMacro.value;
    this.object.add(ground.object, water.object, hinterland.object, tracks.object, flora.object, crags.object, stones.object, ore.object, furniture.object);
    if (litter.object) this.object.add(litter.object);
  }

  singe(x: number, z: number, radius: number): void {
    this.parts.singed.burn(x, z, radius);
  }

  heightAt(x: number, z: number): number {
    return this.parts.field.heightAt(x, z);
  }

  solidAt(x: number, z: number): number {
    const { field, furniture } = this.parts;
    let top = furniture.topAt(x, z);
    // Ledges stand out from the point below them.
    for (let k = 0; k < 4; k++) top = Math.max(top, crestAt(field, x + LEDGE * ((k & 2) - 1), z + LEDGE * ((k & 1) * 2 - 1)));
    return top;
  }

  houseAt(x: number, z: number): boolean {
    const { width } = this.parts.field.grid;
    return this.parts.built[Math.floor(z) * width + Math.floor(x)] === 1;
  }

  normalAt(x: number, z: number, out: Vector3): Vector3 {
    return this.parts.field.normalAt(x, z, out);
  }

  /** Stops at the water surface where the ground lies below it. */
  raycast(origin: Readonly<Vector3>, direction: Readonly<Vector3>, out: RayHit, maxDistance?: number): boolean {
    return this.parts.field.raycast(origin, direction, out, maxDistance);
  }

  lighten(level: 0 | 1 | 2): void {
    this.parts.flora.thin(GRASS_SHARE[level]);
  }

  update(frame: Frame): void {
    const { crags, shared, tiles, ground, water, flora, stones, ore, litter, craters, furniture } = this.parts;
    const { env } = this.ctx;
    shared.uTime.value += frame.dt * (frame.reducedMotion ? 0.4 : 1);
    shared.uWind.value.set(env.windX, env.windZ);
    shared.uSun.value.copy(env.sunDirection);
    shared.uDaylight.value = env.daylight;
    shared.uMapped.value = frame.theatre ? 1 : 0;
    shared.uSnow.value = env.snow;
    shared.uFallen.value = this.ctx.quality === 'low' ? env.snow : 0;
    const riding = frame.view.mode === 'third' || frame.view.mode === 'first' ? 1 : 0;
    const eye = shared.uAtEyeLevel;
    eye.value += (riding - eye.value) * (frame.reducedMotion ? 1 : 1 - Math.exp(-5 * frame.dt));
    shared.uMist.value.copy(env.mist).multiplyScalar(MIST);
    const { focusX, focusZ } = frame.view;
    shared.uRider.value.set(focusX, this.heightAt(focusX, focusZ) + 0.2, focusZ, riding);
    const elbow = frame.view.mode === 'first' ? ELBOW.first : frame.viewH < SHORT_PX ? ELBOW.short : ELBOW.third;
    shared.uElbow.value.set(elbow.eye, elbow.unit);
    this.partLeaves(frame);
    this.clearGaze(frame);
    this.parts.parting.update(frame);
    tiles.update(frame);
    const sites = tiles.takeSites();
    const buildingsAppeared = sites.length > 0;
    if (buildingsAppeared) this.level(sites);
    for (const blast of craters.take(frame)) {
      const dug = craters.strike(blast);
      if (!dug) continue;
      this.reshape([dug]);
      for (const part of [flora, stones, ore, furniture]) part.blast(blast.x, blast.z, blast.radius);
    }
    crags.update();
    water.update(env.shut);
    ground.update(frame, env.sunDirection);
    flora.update(frame, tiles, buildingsAppeared);
    stones.update(frame, tiles, buildingsAppeared);
    ore.update(frame, tiles, buildingsAppeared);
    litter.update(frame);
    furniture.update(frame, tiles, buildingsAppeared);
  }

  /** Crowns part before whatever the crosshair rests on, so that in the woods a driver sees friends and enemies ahead of him. */
  private clearGaze({ view, drive, camera, dt }: Frame): void {
    const at = this.parts.shared.uGaze.value;
    const seated = view.mode === 'third' || view.mode === 'first';
    at.w += ((seated ? 1 : 0) - at.w) * (1 - Math.exp(-5 * dt));
    if (at.w < 0.01) at.w = 0;
    if (!seated) return;
    const eye = camera.position;
    const flat = Math.cos(view.lookPitch);
    const far = drive && drive.unitId === view.followId ? Math.hypot(drive.aim.x - eye.x, drive.aim.y - eye.y, drive.aim.z - eye.z) : GAZE_TILES;
    this.gaze += (Math.min(GAZE_TILES, Math.max(GAZE_LEAST, far)) - this.gaze) * (1 - Math.exp(-5 * dt));
    at.x = eye.x + Math.cos(view.lookYaw) * flat * this.gaze;
    at.y = eye.y + Math.sin(view.lookPitch) * this.gaze;
    at.z = eye.z + Math.sin(view.lookYaw) * flat * this.gaze;
  }
  private gaze = 0;

  /** Leaves part before an enemy the player sees and aims at, as they do before the own unit. */
  private partLeaves(frame: Frame): void {
    const at = this.parts.shared.uQuarry.value;
    const { drive, camera, view } = frame;
    let least = Infinity;
    if (view.mode === 'third' || view.mode === 'first') {
      const eye = camera.position;
      const [ax, az] = drive ? [drive.aim.x - eye.x, drive.aim.z - eye.z] : [Math.cos(view.lookYaw), Math.sin(view.lookYaw)];
      const reach = Math.hypot(ax, az) || 1;
      for (let i = 0; i < frame.units.length; i++) {
        const e = frame.units[i];
        if (e.transportId !== null || e.layer === 'air' || frame.relationOf(e.ownerId) !== 'enemy') continue;
        const [x, z] = [e.x / SUBTILES_PER_TILE, e.y / SUBTILES_PER_TILE];
        const [dx, dz] = [x - eye.x, z - eye.z];
        const along = (dx * ax + dz * az) / reach;
        const off = Math.abs(dx * az - dz * ax) / reach;
        if (along < 0.5 || along > QUARRY_TILES || off > QUARRY_OFF + along * 0.05 || off + along * 0.1 >= least) continue;
        least = off + along * 0.1;
        at.x = x;
        at.y = this.heightAt(x, z) + 0.2;
        at.z = z;
      }
    }
    at.w += ((least < Infinity ? 1 : 0) - at.w) * (1 - Math.exp(-7 * frame.dt));
    if (at.w < 0.01) at.w = 0;
  }

  /** Buildings stand on level ground, and everything round them settles with it. */
  private level(sites: readonly Site[]): void {
    const areas = sites.map((s) => this.parts.field.level(s.x, s.z, s.w, s.d)).filter((area) => area !== null);
    if (areas.length > 0) this.reshape(areas);
  }

  /** Everything drawn follows a change of the heightfield. All areas at once: a base is many of them on the same rock. */
  private reshape(areas: readonly NodeArea[]): void {
    const { field, ground, flora, crags, stones, ore, shape, shared, furniture } = this.parts;
    for (const area of areas) {
      ground.reshape(area);
      reshade(field, area, shape);
      reheight(field, area, shared.uHeights.value as DataTexture);
    }
    crags.settle(areas);
    for (const area of areas) for (const part of [flora, stones, ore, furniture]) part.settle(area);
  }

  dispose(): void {
    const { tiles, ground, water, hinterland, tracks, flora, crags, stones, ore, litter, craters, singed, parting, furniture, textures } = this.parts;
    for (const part of [tiles, parting, ground, water, hinterland, tracks, flora, crags, stones, ore, litter, craters, singed, furniture, ...textures]) part.dispose();
  }
}

function seedOf(mapId: string): number {
  let h = 2166136261;
  for (let i = 0; i < mapId.length; i++) h = Math.imul(h ^ mapId.charCodeAt(i), 16777619);
  return h & 0xffff;
}

/** Every place on land a nation may start at, in matches of today and in recorded ones. A side of World Crisis may be at home at sea. */
function sitesOf(def: MapDefinition): MapDefinition['spawns'] {
  return [...def.spawns, ...(def.starts ?? []).filter((s) => !def.spawns.some((o) => o.x === s.x && o.y === s.y))].filter((s) => def.rows[s.y][s.x] !== 'W');
}

export async function create(ctx: ModuleContext): Promise<Terrain> {
  const { state, mapId, quality } = ctx;
  const country = isEarthMapId(mapId) ? mapId : null;
  const anisotropy = ctx.renderer.capabilities.getMaxAnisotropy();
  const seed = seedOf(mapId);
  const climate = climateOf(mapId);
  const living = livingOf(mapId);
  const job: SurveyJob = { mapId, map: { width: state.width, height: state.height, tiles: state.tiles }, real: country !== null, spawns: country ? sitesOf(getMapDefinition(country)) : [], climate, living, seed };
  const [ground, detail, atlas] = await Promise.all([
    offThread(() => new Worker(new URL('./survey.worker.ts', import.meta.url), { type: 'module' }), job, survey),
    loadDetail(quality, anisotropy),
    loadFoliage(anisotropy, quality),
  ]);
  const { imagery, borders, cover, rock, country: places } = ground;
  const { field, relief } = revive(job, ground);
  await breathe();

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
  const parting = new Parting(state.width, state.height);
  const singed = new Singed(state.width, state.height);
  const use = uploadOnce(landTexture(field, places.use));
  const shared = sharedUniforms(state.width, state.height, tiles.texture, heights, macro, imagery.satellite !== null, abroad, around, craters.texture, use, PAVING[living.road]);
  shared.uParted.value = parting.texture;
  shared.uSinged.value = singed.texture;
  /** One part at a time, with a pause before each. */
  const part = async <T>(make: () => T): Promise<T> => {
    await breathe();
    return make();
  };
  return new Battlefield(ctx, {
    field,
    shape,
    tiles,
    shared,
    ground: new Ground(field, climate, shared, { detail, splat, shape }),
    water: await part(() => new Water(field, climate, shared, shape)),
    hinterland: await part(() => new Hinterland(field, relief, climate, shared, detail)),
    tracks: await part(() => new Tracks(field, shared, places)),
    flora: await part(() => new Flora(field, climate, cover, shared, atlas, splat, quality, seed, borders.abroad, places, living.bounds === 'hedge')),
    crags: await part(() => new Crags(field, climate, shared, { detail, splat }, rock, seed)),
    stones: await part(() => new Stones(field, climate, cover, shared, detail.albedo, quality, seed)),
    ore: await part(() => new Ore(field, shared, quality, seed)),
    litter: await part(() => new Litter(field, climate, shared, splat, quality)),
    furniture: await part(() => new Furniture(field, cover, living, places, shared, quality, seed)),
    built: places.homes.built,
    craters,
    singed,
    parting,
    textures: [detail.albedo, detail.relief, heights, shape, splat, macro, abroad, use, shared.uNoise.value, ...(around ? [around] : [])],
  });
}
