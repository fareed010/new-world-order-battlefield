/**
 * Where tiles, and places on Earth, are in the world while the sheet curls into the sphere: the same sums as
 * PLACE in shaders.ts, for everything that is set down on the Earth one by one.
 */

import { MathUtils, Matrix3, Vector3, type PerspectiveCamera } from 'three';
import { geoDirection, localToGeo, type Place } from './place';

const D = Math.PI / 180;
const TURN = Math.PI * 2;
/** Radians over which an open end of the sheet fades out. */
export const EDGE = 0.09;
/** Tiles from the drawn map to the plain Mercator sheet and back, where a map enlarges small countries. */
export interface Sheet {
  plain(x: number, y: number): readonly [number, number];
}

export interface Spot {
  readonly world: Vector3;
  readonly up: Vector3;
  /** Pixels in the canvas. */
  x: number;
  y: number;
  /** 0 behind the Earth or the camera, 1 in plain view. */
  shown: number;
}
export const newSpot = (): Spot => ({ world: new Vector3(), up: new Vector3(), x: 0, y: 0, shown: 0 });

/** The world map shows its enlarged countries until the globe's own picture has taken over (Earth.update). */
export const enlargedAt = (bend: number): number => 1 - MathUtils.smoothstep(bend, 0.05, 0.6);

export class Projector {
  private readonly geo = new Vector3();
  private readonly local = new Vector3();
  private readonly toLocal = new Matrix3();
  private readonly origin = new Vector3();
  private readonly sight = new Vector3();
  private lon = 0;
  private mercator = 0;
  private bend = 0;
  private swell = 1;
  private camera: PerspectiveCamera | null = null;
  private viewW = 1;
  private viewH = 1;

  constructor(
    private readonly place: Place,
    private readonly sheet: Sheet,
  ) {}

  /** The Earth as it stands this frame: centred on (lon, lat) in radians, which lies at `origin`, `swell` times as large as the map. */
  set(lon: number, lat: number, origin: Readonly<Vector3>, bend: number, swell: number, camera: PerspectiveCamera, viewW: number, viewH: number): void {
    this.lon = lon;
    this.mercator = Math.asinh(Math.tan(lat));
    this.toLocal.copy(localToGeo(lon, lat)).transpose();
    this.origin.copy(origin);
    this.bend = bend;
    this.swell = swell;
    this.camera = camera;
    this.viewW = viewW;
    this.viewH = viewH;
  }

  get radius(): number {
    return this.place.radius;
  }

  /** Pixels per tile at the middle of the view. */
  scale(): number {
    const { camera, origin } = this;
    return camera ? (this.swell * this.viewH * camera.projectionMatrix.elements[5]) / (2 * Math.max(1, camera.position.y - origin.y)) : 1;
  }

  tile(x: number, y: number, height: number, out: Spot): Spot {
    const { place } = this;
    let [px, py] = [x, y];
    const large = enlargedAt(this.bend);
    if (large < 1) {
      const [qx, qy] = this.sheet.plain(x, y);
      px = MathUtils.lerp(qx, x, large);
      py = MathUtils.lerp(qy, y, large);
    }
    const lon = place.lon + (px - place.width / 2) / place.tilesPerRadian;
    const mercator = Math.asinh(Math.tan(place.lat)) - (py - place.height / 2) / place.tilesPerRadian;
    return this.at(lon, Math.atan(Math.sinh(mercator)), height, out);
  }

  /** `height` in tiles. Radians. */
  at(lon: number, lat: number, height: number, out: Spot): Spot {
    const { place, bend, local } = this;
    geoDirection(lon / D, lat / D, this.geo);
    local.copy(this.geo).applyMatrix3(this.toLocal);
    const across = Math.hypot(local.x, local.z);
    const angle = Math.atan2(across, local.y) / Math.max(across, 1e-9);
    let ex = local.x * angle * place.radius;
    let ez = local.z * angle * place.radius;
    let turn = lon - this.lon;
    turn -= TURN * Math.round(turn / TURN);
    if (bend < 1) {
      const m = Math.asinh(Math.tan(MathUtils.clamp(lat, -84 * D, 84 * D)));
      ex = MathUtils.lerp(place.tilesPerRadian * turn, ex, bend);
      ez = MathUtils.lerp(place.tilesPerRadian * (this.mercator - m), ez, bend);
    }
    const r = place.radius / Math.max(bend, 1e-4);
    const reach = Math.hypot(ex, ez);
    const a = Math.min(reach / r, Math.PI);
    const s = Math.sin(a / 2);
    const k = Math.sin(a) / Math.max(reach, 1e-9);
    out.up.set(ex * k, Math.cos(a), ez * k);
    out.world.set(out.up.x * (r + height), -2 * r * s * s + height * out.up.y, out.up.z * (r + height)).multiplyScalar(this.swell).add(this.origin);
    this.see(r * this.swell, out);
    // The far ends of the sheet are not drawn while it is open (EDGES in shaders.ts).
    if (bend < 0.95) out.shown *= 1 - MathUtils.smoothstep(Math.abs(turn), Math.PI - EDGE * 2, Math.PI - EDGE * 0.5);
    return out;
  }

  private see(r: number, out: Spot): void {
    const { camera, sight } = this;
    if (!camera) return;
    sight.copy(camera.position).sub(out.world);
    const distance = sight.length();
    // Over the horizon it fades; what stands high is seen a little beyond it.
    const rise = (out.world.distanceTo(sight.copy(this.origin).setY(this.origin.y - r)) - r) / r;
    const facing = out.up.dot(sight.copy(camera.position).sub(out.world)) / distance;
    out.shown = MathUtils.smoothstep(facing + Math.sqrt(Math.max(0, 2 * rise)), 0.03, 0.2);
    sight.copy(out.world).applyMatrix4(camera.matrixWorldInverse);
    if (sight.z > -camera.near) {
      out.shown = 0;
      return;
    }
    sight.applyMatrix4(camera.projectionMatrix);
    out.x = ((sight.x + 1) / 2) * this.viewW;
    out.y = ((1 - sight.y) / 2) * this.viewH;
  }

  private readonly probe = newSpot();

  /** The tile drawn at a point of the canvas, written to `out`; false when the battlefield is not there. */
  tileAt(sx: number, sy: number, out: { x: number; y: number }): boolean {
    const { width, height } = this.place;
    const { probe } = this;
    let best = Infinity;
    const attempt = (x: number, y: number): void => {
      if (x < 0 || y < 0 || x > width || y > height) return;
      this.tile(x, y, 0, probe);
      const d = Math.hypot(probe.x - sx, probe.y - sy);
      if (probe.shown > 0 && d < best) {
        best = d;
        out.x = x;
        out.y = y;
      }
    };
    for (let y = 2; y < height; y += 4) for (let x = 2; x < width; x += 4) attempt(x, y);
    if (best === Infinity) return false;
    for (let step = 2; step > 0.2; step /= 2) {
      for (let again = 0; again < 3; again++) {
        const { x, y } = out;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) attempt(x + i * step, y + j * step);
        if (out.x === x && out.y === y) break;
      }
    }
    return best <= Math.max(3, this.scale() * 1.5);
  }
}
