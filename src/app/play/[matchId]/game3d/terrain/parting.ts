/**
 * Where trees duck so that the player looking down sees who is among them: one small texture, 0 = as they grow,
 * 1 = no higher than a bush. It opens before units in sight and under the pointer, and closes again behind them. Only
 * what Frame shows is asked, so a parting never gives a hidden unit away.
 */

import { ClampToEdgeWrapping, DataTexture, LinearFilter, RedFormat } from 'three';
import { SUBTILES_PER_TILE } from '@/engine';
import type { Frame } from '../contract';

/** Tiles from a unit, and from the pointer, within which trees duck; and how far that reaches towards the eye, which looks over the nearer trees. */
const ROOM = { unit: 1, pointer: 1.9, eye: 1.2 } as const;
/** Seconds in which trees duck and stand up again. */
const PART_S = 0.35;
const CLOSE_S = 1.6;

export class Parting {
  readonly texture: DataTexture;
  private readonly pixels: Uint8Array;
  private readonly open: Float32Array;
  /** The pass in which a tile was last asked to open. */
  private readonly asked: Uint32Array;
  /** Tiles that are open at all, in no order. */
  private readonly active: number[] = [];
  /** 1 for each of those. */
  private readonly listed: Uint8Array;
  private pass = 0;

  constructor(
    private readonly width: number,
    private readonly height: number,
  ) {
    const n = width * height;
    this.pixels = new Uint8Array(n);
    this.open = new Float32Array(n);
    this.asked = new Uint32Array(n);
    this.listed = new Uint8Array(n);
    this.texture = new DataTexture(this.pixels, width, height, RedFormat);
    this.texture.magFilter = this.texture.minFilter = LinearFilter;
    this.texture.wrapS = this.texture.wrapT = ClampToEdgeWrapping;
    this.texture.unpackAlignment = 1;
    this.texture.needsUpdate = true;
  }

  /** How open the woods are at a tile, 0..1. */
  at(x: number, z: number): number {
    return this.open[Math.floor(z) * this.width + Math.floor(x)] ?? 0;
  }

  update(frame: Frame): void {
    const { open, pixels, asked, active, listed } = this;
    this.pass++;
    if (frame.view.mode === 'command') {
      const eye = frame.camera.position;
      const { focusX, focusZ } = frame.view;
      const back = Math.hypot(eye.x - focusX, eye.z - focusZ) || 1;
      const [ex, ez] = [((eye.x - focusX) / back) * ROOM.eye, ((eye.z - focusZ) / back) * ROOM.eye];
      for (let i = 0; i < frame.units.length; i++) {
        const e = frame.units[i];
        if (e.layer === 'air' || e.transportId !== null) continue;
        this.ask(e.x / SUBTILES_PER_TILE, e.y / SUBTILES_PER_TILE, ex, ez, ROOM.unit);
      }
      const { cursor } = frame.overlay;
      if (cursor) this.ask(cursor.x, cursor.y, 0, 0, ROOM.pointer);
    }
    if (active.length === 0) return;
    const [up, down] = frame.reducedMotion ? [1, 1] : [frame.dt / PART_S, frame.dt / CLOSE_S];
    let n = 0;
    let changed = false;
    for (let i = 0; i < active.length; i++) {
      const c = active[i];
      const was = open[c];
      open[c] = asked[c] === this.pass ? Math.min(1, was + up) : Math.max(0, was - down);
      if (open[c] !== was) {
        pixels[c] = Math.round(open[c] * 255);
        changed = true;
      }
      if (open[c] > 0 || asked[c] === this.pass) active[n++] = c;
      else listed[c] = 0;
    }
    active.length = n;
    if (changed) this.texture.needsUpdate = true;
  }

  /** Open the tiles whose middle lies within `room` of the way from (x, z) to (x + ex, z + ez). */
  private ask(x: number, z: number, ex: number, ez: number, room: number): void {
    const { width, height, listed, asked, active, pass } = this;
    const x0 = Math.max(0, Math.floor(Math.min(x, x + ex) - room));
    const x1 = Math.min(width - 1, Math.floor(Math.max(x, x + ex) + room));
    const z0 = Math.max(0, Math.floor(Math.min(z, z + ez) - room));
    const z1 = Math.min(height - 1, Math.floor(Math.max(z, z + ez) + room));
    const long = ex * ex + ez * ez;
    for (let tz = z0; tz <= z1; tz++) {
      for (let tx = x0; tx <= x1; tx++) {
        const c = tz * width + tx;
        if (asked[c] === pass) continue;
        const [dx, dz] = [tx + 0.5 - x, tz + 0.5 - z];
        const t = long > 0 ? Math.min(1, Math.max(0, (dx * ex + dz * ez) / long)) : 0;
        if ((dx - ex * t) ** 2 + (dz - ez * t) ** 2 > room * room) continue;
        if (!listed[c]) {
          listed[c] = 1;
          active.push(c);
        }
        asked[c] = pass;
      }
    }
  }

  dispose(): void {
    this.texture.dispose();
  }
}
