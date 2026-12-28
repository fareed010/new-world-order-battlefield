/**
 * Globe module: the real Earth around the battlefield. Below `range.from` it draws nothing; climbing on, a
 * satellite picture dissolves in over the map and bends into the sphere (handover.ts). Everything it draws
 * lies on top of the battlefield, which it hides once it is covered.
 */

import { Group, MathUtils, Vector3, type Object3D, type PerspectiveCamera } from 'three';
import { getMapDefinition } from '@/config/maps';
import { THEATRE_MAP_IDS, isEarthMapId, type EarthMapId } from '@/config/maps/catalog';
import { GEOREF, tileToLonLat, unmagnify } from '@/config/maps/georef';
import type { EarthSeat, Frame, Globe, GlobeMark, ModuleContext, ModuleFactory, ModuleName } from '../contract';
import { Earth } from './earth';
import { blendAt, handoverRange, stagesAt, swellAt, theatreDistance, wholeEarthDistance, type AltitudeRange, type Stages } from './handover';
import { homeOf } from './nations';
import type { PlaceName } from './names';
import { placeOf, spansEarth, sunAtHour, type Place } from './place';
import { Projector } from './project';
import { War } from './war';

/** Not worth drawing under an opaque picture of the same ground. */
const COVERED: readonly ModuleName[] = ['terrain', 'structures', 'units', 'fx'];

/** Drawn after the air, so that it does not veil them. */
const WAR_ORDER = 905;
const D = Math.PI / 180;

/** The straits armies cross on foot, by name. */
function crossingsOf(map: EarthMapId | null): PlaceName[] {
  const list = (map && getMapDefinition(map).crossings) || [];
  return list.map(({ name, x, y }) => {
    const [lon, lat] = tileToLonLat(map!, x + 0.5, y + 0.5);
    return { text: name, lon: lon * D, lat: lat * D, across: 0, kind: 'crossing' };
  });
}

/** A battle falls through the globe in less. */
const FALL_S = 2;

class EarthGlobe implements Globe {
  readonly object = new Group();
  readonly ready: Promise<void>;
  readonly place: Place;
  readonly range: AltitudeRange;
  private readonly earth: Earth;
  private readonly war: War;
  private readonly projector: Projector;
  private readonly stages: Stages = { cover: 0, bend: 0, space: 0, clouds: 0 };
  private readonly hidden: Object3D[] = [];
  private readonly nightSun = new Vector3();
  private shown = false;
  /** It has only its small pictures, which do for the fall a battle opens with. The sharp ones come when the camera first climbs, and a phone keeps the small ones. */
  private small: boolean;
  /** How much of it was seen in the last frame, and how long it has been in the picture, in seconds. */
  private blend = 0;
  private seenFor = 0;
  readonly theatre: boolean;
  readonly tilesAround: number;
  swell = 1;

  constructor(private readonly ctx: ModuleContext) {
    const { mapId } = ctx;
    const country = isEarthMapId(mapId) ? mapId : null;
    this.place = placeOf(ctx.width, ctx.height, country && ((x, y) => tileToLonLat(country, x, y)));
    this.theatre = (THEATRE_MAP_IDS as readonly string[]).includes(mapId);
    this.range = handoverRange(this.place, this.theatre);
    this.tilesAround = spansEarth(this.place) ? this.place.tilesPerRadian * Math.PI * 2 : 0;
    this.war = new War(ctx.renderer.domElement.parentElement, ctx.width, ctx.height, crossingsOf(country), WAR_ORDER);
    this.projector = new Projector(this.place, { plain: (x, y) => (country ? unmagnify(country, x, y) : [x, y]) });
    this.small = ctx.quality !== 'low';
    this.earth = new Earth(ctx.renderer, {
      place: this.place,
      mapId: country,
      picture: ctx.modules.terrain?.picture,
      quality: ctx.quality,
      claims: { codes: this.war.claims, tints: this.war.tints, lenses: (country && GEOREF[country].lenses) || [] },
    });
    if (country) this.earth.highlight(homeOf(country));
    this.object.add(this.earth.object, this.war.object);
    this.object.visible = false;
    this.ready = Promise.all([this.earth.ready, this.war.ready]).then(() => undefined);
  }

  get radius(): number {
    return this.place.radius;
  }

  blendAt(altitude: number): number {
    return blendAt(this.range, altitude);
  }

  wholeDistance(aspect: number): number {
    return wholeEarthDistance(this.radius * this.range.swell, (a) => this.blendAt(a), aspect);
  }

  theatreDistance(free: { w: number; h: number }, viewH: number, fovY: number): number | null {
    return this.theatre ? theatreDistance(this.range, this.place, free, viewH, fovY) : null;
  }

  get northAt(): number {
    return this.range.northAt;
  }

  update(frame: Frame): void {
    const { view, camera } = frame;
    const visible = view.globeBlend > 0;
    if (this.small) {
      if (visible) this.seenFor += frame.dt;
      // World Crisis is run from the globe: there they come as soon as all that the battle waits for is here.
      if (this.theatre || (this.shown && view.globeBlend > this.blend) || this.seenFor > FALL_S) {
        this.small = false;
        this.earth.sharpen();
      }
    }
    this.blend = view.globeBlend;
    this.object.visible = visible;
    if (!visible) {
      this.swell = 1;
      this.cover(false);
      if (this.shown) this.war.hide();
      this.shown = false;
      return;
    }
    if (!this.shown) {
      this.shown = true;
      this.earth.setGround(this.groundLevel());
    }
    const { stages, ctx } = this;
    stagesAt(this.range, view.globeBlend, stages);
    this.swell = swellAt(this.range, stages.bend);
    this.cover(stages.cover === 1);
    const { env } = ctx;
    sunAtHour(env.timeOfDay, this.nightSun);
    this.earth.sun.lerpVectors(this.nightSun, env.sunDirection, MathUtils.smoothstep(env.daylight, 0.3, 0.7)).normalize();
    const { earth, projector, war } = this;
    earth.turnTo(view.focusX, view.focusZ, stages.bend, this.swell);
    earth.update(camera, stages, frame.dt, frame.reducedMotion);
    projector.set(earth.lon, earth.lat, earth.object.position, stages.bend, this.swell, camera, frame.viewW, frame.viewH);
    // The marks take over as the units themselves fade under the picture.
    war.update(frame, projector, earth.sun, MathUtils.smoothstep(stages.cover, 0.3, 1), MathUtils.smoothstep(stages.cover, 0.6, 1));
  }

  seat(camera: PerspectiveCamera, out: EarthSeat): void {
    const { earth } = this;
    const r = this.place.radius * this.swell;
    out.lon = earth.lon;
    out.lat = earth.lat;
    out.at.copy(camera.position).sub(earth.object.position).divideScalar(r);
    out.at.y += 1;
    out.turn.copy(camera.quaternion);
    out.fov = camera.fov;
    out.sun.copy(earth.sun);
  }

  placeAt(sx: number, sy: number, out: { x: number; y: number }, reach?: number): boolean {
    return this.shown && (this.war.markAt(sx, sy, out, reach) || this.projector.tileAt(sx, sy, out));
  }

  markAt(sx: number, sy: number, reach?: number): GlobeMark | null {
    return this.shown ? this.war.marked(sx, sy, reach) : null;
  }

  get written(): readonly number[] {
    return this.shown ? this.war.written : [];
  }

  /** Mean height of the ground, where the flat picture parts least from it. */
  private groundLevel(): number {
    const { terrain, width, height } = this.ctx;
    const n = 12;
    let sum = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) sum += terrain.heightAt(((i + 0.5) / n) * width, ((j + 0.5) / n) * height);
    return sum / (n * n);
  }

  private cover(on: boolean): void {
    if (!on) {
      for (const o of this.hidden) o.visible = true;
      this.hidden.length = 0;
      return;
    }
    for (const name of COVERED) {
      const o = this.ctx.modules[name]?.object;
      if (!o?.visible) continue;
      o.visible = false;
      if (!this.hidden.includes(o)) this.hidden.push(o);
    }
  }

  dispose(): void {
    this.cover(false);
    this.war.dispose();
    this.earth.dispose();
  }
}

export function create(ctx: ModuleContext): Globe {
  return new EarthGlobe(ctx);
}

/** `?module=globe&scene=view&bare=1`: EarthView as a page would mount it, reachable as window.__earthView. */
const view: ModuleFactory<'globe'> = async (ctx) => {
  const { EarthView } = await import('./EarthView');
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;inset:0;z-index:1';
  ctx.renderer.domElement.parentElement!.appendChild(host);
  const shown = new EarthView({ container: host, quality: ctx.quality, reducedMotion: ctx.reducedMotion, onPick: (id) => shown.setChosen(id) });
  Object.assign(window, { __earthView: shown });
  return {
    object: new Group(),
    ready: shown.ready,
    blendAt: () => 0,
    theatreDistance: () => null,
    theatre: false,
    northAt: 0.8,
    wholeDistance: () => 1,
    placeAt: () => false,
    markAt: () => null,
    written: [],
    seat: () => {},
    radius: 1,
    tilesAround: 0,
    swell: 1,
    update: () => {},
    dispose: () => {
      shown.dispose();
      host.remove();
    },
  };
};

export const scenes: Readonly<Record<string, ModuleFactory<'globe'>>> = { view };
