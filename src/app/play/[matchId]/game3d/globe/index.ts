/**
 * Globe module: the real Earth around the battlefield. Below `range.from` it draws nothing; climbing on, a
 * satellite picture dissolves in over the map and bends into the sphere (handover.ts). Everything it draws
 * lies on top of the battlefield, which it hides once it is covered.
 */

import { Group, MathUtils, Vector3, type Object3D } from 'three';
import { COUNTRY_MAP_IDS, type CountryMapId } from '@/config/maps/catalog';
import { tileToLonLat } from '@/config/maps/georef';
import type { Frame, Globe, ModuleContext, ModuleFactory, ModuleName } from '../contract';
import { Earth } from './earth';
import { blendAt, handoverRange, stagesAt, type AltitudeRange, type Stages } from './handover';
import { NATIONS } from './nations';
import { placeOf, sunAtHour, type Place } from './place';

/** Not worth drawing under an opaque picture of the same ground. */
const COVERED: readonly ModuleName[] = ['terrain', 'structures', 'units', 'fx'];
/** The nation whose land the battle is on. */
const homeOf = (mapId: string) => NATIONS.find((n) => n.iso3.toLowerCase() === mapId)?.id ?? null;
const isCountryMap = (id: string): id is CountryMapId => (COUNTRY_MAP_IDS as readonly string[]).includes(id);

class EarthGlobe implements Globe {
  readonly object: Object3D;
  readonly ready: Promise<void>;
  readonly place: Place;
  readonly range: AltitudeRange;
  private readonly earth: Earth;
  private readonly stages: Stages = { cover: 0, bend: 0, space: 0, clouds: 0 };
  private readonly hidden: Object3D[] = [];
  private readonly nightSun = new Vector3();
  private shown = false;

  constructor(private readonly ctx: ModuleContext) {
    const { mapId } = ctx;
    const country = isCountryMap(mapId) ? mapId : null;
    this.place = placeOf(ctx.width, ctx.height, country && ((x, y) => tileToLonLat(country, x, y)));
    this.range = handoverRange(this.place);
    this.earth = new Earth(ctx.renderer, { place: this.place, mapId: country, quality: ctx.quality });
    this.earth.highlight(homeOf(mapId));
    this.object = this.earth.object;
    this.object.visible = false;
    this.ready = this.earth.ready;
  }

  get radius(): number {
    return this.place.radius;
  }

  blendAt(altitude: number): number {
    return blendAt(this.range, altitude);
  }

  update(frame: Frame): void {
    const { view, camera } = frame;
    const visible = view.globeBlend > 0;
    this.object.visible = visible;
    if (!visible) {
      this.cover(false);
      this.shown = false;
      return;
    }
    if (!this.shown) {
      this.shown = true;
      this.earth.setGround(this.groundLevel());
    }
    const { stages, ctx } = this;
    stagesAt(view.globeBlend, stages);
    this.cover(stages.cover === 1);
    const { env } = ctx;
    sunAtHour(env.timeOfDay, this.nightSun);
    this.earth.sun.lerpVectors(this.nightSun, env.sunDirection, MathUtils.smoothstep(env.daylight, 0.3, 0.7)).normalize();
    this.earth.update(camera, stages, frame.dt, frame.reducedMotion);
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
    radius: 1,
    update: () => {},
    dispose: () => {
      shown.dispose();
      host.remove();
    },
  };
};

export const scenes: Readonly<Record<string, ModuleFactory<'globe'>>> = { view };
