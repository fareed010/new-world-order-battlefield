/**
 * Who is who from a unit's own height: a red triangle over every enemy in sight nearby, a small blue one
 * over the player's own and a teal one over allies. A mark fades out while a hill or a building stands in front of its unit.
 */

import { SUBTILES_PER_TILE, type Entity, type Simulation } from '@/engine';
import type { EntityId, PlayerId } from '@/shared/types';
import { drawnAt, type DrawnPlace } from '../game3d/drawnAt';
import { DIM, HOSTILE, SHADOW, line, text } from './hudInk';
import { meetsBox, type PilotEyes } from './pilot';
import { RELATION_MARKS, relationOf } from './relations';
import type { Point } from './iso';
import { structureName } from './theatre/view';

/** How far marks reach, in tiles. */
const REACH = { enemy: 16, friend: 9 } as const;
const MOST = 40;
/** Fades per second, and tiles in front of the target where cover stops counting. */
const FADE_RATE = 7;
const BODY = 0.45;

export interface MarkEyes extends PilotEyes {
  /** Screen point `up` tiles over the ground, written to `out`; false when it is behind the camera. */
  markAt(tx: number, ty: number, up: number, out: Point): boolean;
  /** Distance from the eye to the ground along a direction, up to `most` tiles; null = nothing in the way. */
  groundToward(dir: { x: number; y: number; z: number }, most: number): number | null;
}

export interface MarkInput {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  sim: Simulation;
  nationId: PlayerId;
  riddenId: EntityId;
  /** Who aims at the ridden unit: their marks are larger and framed. */
  aiming: ReadonlySet<EntityId>;
  alpha: number;
  nowMs: number;
  /** The canvas is drawn this much larger than CSS px (HUD_SCALE); w and h are in its own units. */
  scale: number;
  sees(e: Readonly<Entity>): boolean;
}

export class UnitMarks {
  private readonly shown = new Map<EntityId, number>();
  private readonly at: Point = { x: 0, y: 0 };
  private readonly dir = { x: 0, y: 0, z: 0 };
  private walls: Entity[] = [];
  private lastMs = 0;
  /** When an enemy was last marked where the notices stand, high in the middle. */
  private highMs = -Infinity;

  private readonly drawn: DrawnPlace = { x: 0, y: 0, up: 0 };

  constructor(private readonly eyes: MarkEyes) {}

  /** The notices have an enemy behind them, or had a moment ago. */
  behindNotices(nowMs: number): boolean {
    return nowMs - this.highMs < 2000;
  }

  draw(inp: MarkInput): void {
    const { ctx, sim, w, h } = inp;
    const { eyes } = this;
    const step = Math.min(0.1, Math.max(0, (inp.nowMs - this.lastMs) / 1000)) * FADE_RATE;
    this.lastMs = inp.nowMs;
    const { eye } = eyes;
    this.walls = sim.state.entities.filter(
      (e) => e.kind === 'structure' && e.hp > 0 && Math.hypot(e.x / SUBTILES_PER_TILE - eye.x, e.y / SUBTILES_PER_TILE - eye.z) < REACH.enemy + 4 && inp.sees(e),
    );
    let count = 0;
    for (const e of sim.state.entities) {
      if (e.kind !== 'unit' || e.id === inp.riddenId) continue;
      const rel = relationOf(sim, inp.nationId, e.ownerId);
      const enemy = rel === 'enemy';
      const { x, y: z, up: base } = drawnAt(eyes, e, inp.alpha, this.drawn);
      const far = Math.hypot(x - eye.x, z - eye.z);
      const inReach = count < MOST && e.hp > 0 && e.transportId === null && far <= (enemy ? REACH.enemy : REACH.friend) && inp.sees(e);
      if (!inReach) {
        this.shown.delete(e.id);
        continue;
      }
      count++;
      const height = eyes.unitSize(e)?.height ?? 0.5;
      const want = this.covered(x, eyes.heightAt(x, z) + base + height * 0.8, z) ? 0 : 1;
      const was = this.shown.get(e.id) ?? 0;
      const a = want > was ? Math.min(want, was + step) : Math.max(want, was - step);
      this.shown.set(e.id, a);
      if (a <= 0.02 || !eyes.markAt(x, z, base + height + 0.12, this.at)) continue;
      const [sx, sy] = [this.at.x / inp.scale, this.at.y / inp.scale];
      if (sx < -20 || sy < -20 || sx > w + 20 || sy > h + 20) continue;
      const edge = 1 - Math.max(0, far / (enemy ? REACH.enemy : REACH.friend) - 0.8) * 4;
      ctx.globalAlpha = a * edge * (enemy ? 0.95 : 0.7);
      const aims = enemy && inp.aiming.has(e.id);
      if (enemy && sy < 150 && Math.abs(sx - w / 2) < 230) this.highMs = inp.nowMs;
      triangle(ctx, sx, sy, aims ? 8 : enemy ? 6.5 : 4, RELATION_MARKS[rel] ?? DIM);
      if (aims) line(ctx, HOSTILE, 2, () => corners(ctx, sx, sy - 6, 14));
    }
    for (const s of this.walls) {
      if (!inp.aiming.has(s.id)) continue;
      const [x, z] = [s.x / SUBTILES_PER_TILE + s.tileW / 2, s.y / SUBTILES_PER_TILE + s.tileH / 2];
      if (!eyes.markAt(x, z, eyes.roofOf(s.typeId) + 0.12, this.at)) continue;
      const [sx, sy] = [this.at.x / inp.scale, this.at.y / inp.scale];
      if (sx < -20 || sy < -20 || sx > w + 20 || sy > h + 20) continue;
      ctx.globalAlpha = this.covered(x, eyes.heightAt(x, z) + eyes.roofOf(s.typeId) * 0.9, z, s) ? 0.5 : 0.95;
      triangle(ctx, sx, sy, 8, HOSTILE);
      line(ctx, HOSTILE, 2, () => corners(ctx, sx, sy - 6, 14));
      text(ctx, (structureName(sim, s) ?? s.typeId).toUpperCase(), sx, sy - 34, HOSTILE, 17);
    }
    ctx.globalAlpha = 1;
    if (this.shown.size > 200) this.shown.clear();
  }

  private covered(x: number, y: number, z: number, but?: Entity): boolean {
    const { eye } = this.eyes;
    const d = this.dir;
    d.x = x - eye.x;
    d.y = y - eye.y;
    d.z = z - eye.z;
    const length = Math.hypot(d.x, d.y, d.z);
    if (length < BODY * 2) return false;
    d.x /= length;
    d.y /= length;
    d.z /= length;
    if (this.eyes.groundToward(d, length - BODY) !== null) return true;
    for (const s of this.walls) {
      if (s === but) continue;
      const x0 = s.x / SUBTILES_PER_TILE;
      const z0 = s.y / SUBTILES_PER_TILE;
      const y0 = this.eyes.heightAt(x0 + s.tileW / 2, z0 + s.tileH / 2);
      const t = meetsBox(eye, d, x0 + 0.15, y0 - 0.2, z0 + 0.15, x0 + s.tileW - 0.15, y0 + this.eyes.roofOf(s.typeId) * 0.85, z0 + s.tileH - 0.15);
      if (t !== null && t < length - BODY) return true;
    }
    return false;
  }
}

/** Two brackets round a mark. */
function corners(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  for (const d of [-1, 1]) {
    ctx.moveTo(x + d * (r - 5), y - r);
    ctx.lineTo(x + d * r, y - r);
    ctx.lineTo(x + d * r, y + r);
    ctx.lineTo(x + d * (r - 5), y + r);
  }
}

function triangle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - r, y - r * 1.5);
  ctx.lineTo(x + r, y - r * 1.5);
  ctx.closePath();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = SHADOW;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
}
