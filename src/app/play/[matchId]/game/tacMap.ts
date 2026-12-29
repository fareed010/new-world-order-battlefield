/**
 * The round map beside a ridden unit: the ground around it, turned so that ahead is up, with everything the
 * nation sees or remembers there. It needs no radar, because it shows only the surroundings; the whole map does.
 */

import { NEUTRAL_OWNER_ID, SUBTILES_PER_TILE, Terrain, type Entity, type Simulation } from '@/engine';
import type { EntityId, PlayerId } from '@/shared/types';
import type { Box } from '../game3d/hudBoxes';
import { compassRow } from './compassNames';
import type { RememberedStructure } from './fogMemory';
import { BONE, DISC, HOSTILE, INK, PLATE, SHADOW, WARN, DIM, text, unitSpot } from './hudInk';
import type { Pilot } from './pilot';
import { RELATION_MARKS, relationOf } from './relations';
import type { Landmark } from './viewControl';

/** Tiles from the middle to the rim. */
const REACH = 15;
const GROUND_MS = 400;
const VIEW_ANGLE = 0.5;
/** A unit hit this recently blinks (ticks). */
const BLINK_TICKS = 60;

const COLOR = { ...RELATION_MARKS, neutral: DIM } as const;
const GROUND: Readonly<Record<number, readonly [number, number, number]>> = {
  [Terrain.Grass]: [74, 88, 62],
  [Terrain.Rock]: [104, 101, 95],
  [Terrain.Water]: [30, 58, 78],
  [Terrain.Ore]: [150, 104, 48],
  [Terrain.Beach]: [128, 118, 86],
  [Terrain.River]: [36, 70, 90],
  [Terrain.Ford]: [84, 112, 112],
};

export interface TacMapInput {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  /** On-screen controls take the bottom corners. */
  touch: boolean;
  sim: Simulation;
  pilot: Pilot;
  nationId: PlayerId;
  alpha: number;
  nowMs: number;
  visibility: Uint8Array;
  remembered: Iterable<RememberedStructure>;
  landmarks: readonly Landmark[];
  squad: ReadonlySet<EntityId>;
  sees(e: Readonly<Entity>): boolean;
}

/** Middle and radius of the map on the canvas. */
export function tacMapPlace(w: number, h: number, touch: boolean): { x: number; y: number; r: number } {
  if (!touch) return w < 640 || h < 600 ? { x: 74, y: h - 74, r: 62 } : { x: 108, y: h - 108, r: 92 };
  // On the lowest screens it moves up, off the buttons over a left-handed player's stick, as far as the view buttons let it.
  return h < SIDEWAYS_H ? { x: w - 276, y: Math.max(105, Math.min(120, h - 255)), r: 44 } : lowUpright(w, h) ? { x: w - 52, y: 180 + compassRow(w, h), r: 42 } : { x: w - 62, y: 194 + compassRow(w, h), r: 54 };
}

/**
 * An upright phone this low has no height for two rows of buttons between the ridden unit and the thumbs: the squad's
 * orders wait behind one button (hud/TouchDrive.tsx), and the round map is smaller, so that the danger words fit under it.
 */
export const lowUpright = (w: number, h: number) => w < h && h < 800;

/** A touch screen lower than this is a phone held sideways. */
export const SIDEWAYS_H = 500;

/** Under the compass a phone has room for a notice or for the order, not for both: only the tallest have it. */
export const oneNotice = (w: number, h: number) => h < SIDEWAYS_H || (w < h && h < 840);
/** What stands out over the rim, and the name of the button under it (hud/TouchDrive.tsx). */
const RIM = 6;
const NAME_H = 14;

/** All that the map covers on a touch screen, its button's name with it. */
export function tacMapBox(w: number, h: number): Box {
  const { x, y, r } = tacMapPlace(w, h, true);
  return { x0: x - r - RIM, y0: y - r - RIM, x1: x + r + RIM, y1: y + r + NAME_H };
}

export class TacMap {
  private ground: HTMLCanvasElement | null = null;
  private groundMs = -Infinity;

  draw(inp: TacMapInput): void {
    const { ctx, sim, pilot, nationId, alpha } = inp;
    const { x: cx, y: cy, r } = tacMapPlace(inp.w, inp.h, inp.touch);
    if (inp.nowMs - this.groundMs > GROUND_MS) this.paintGround(inp);
    const k = r / REACH;
    const { x: px, z: pz } = pilot.drive;
    const turn = -pilot.lookYaw - Math.PI / 2;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const at = (x: number, z: number): [number, number] => {
      const [dx, dz] = [(x - px) * k, (z - pz) * k];
      return [cx + dx * cos - dz * sin, cy + dx * sin + dz * cos];
    };

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = DISC.ground;
    ctx.fill();
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(turn);
    ctx.scale(k, k);
    ctx.translate(-px, -pz);
    if (this.ground) ctx.drawImage(this.ground, 0, 0, sim.state.width, sim.state.height);
    const block = (x: number, z: number, w: number, h: number, color: string) => {
      ctx.fillStyle = SHADOW;
      ctx.fillRect(x - 0.15, z - 0.15, w + 0.3, h + 0.3);
      ctx.fillStyle = color;
      ctx.fillRect(x, z, w, h);
    };
    const colorOf = (id: PlayerId) => (id === NEUTRAL_OWNER_ID ? COLOR.neutral : COLOR[relationOf(sim, nationId, id)]);
    const near = (x: number, z: number, more: number) => Math.hypot(x - px, z - pz) < REACH + more;
    for (const e of sim.state.entities) {
      if (e.kind !== 'structure' || e.hp <= 0) continue;
      const rel = relationOf(sim, nationId, e.ownerId);
      const [x, z] = [e.x / SUBTILES_PER_TILE, e.y / SUBTILES_PER_TILE];
      if ((rel === 'self' || rel === 'ally') && near(x, z, 4)) block(x, z, e.tileW, e.tileH, COLOR[rel]);
    }
    for (const m of inp.remembered) {
      const [x, z] = [m.x / SUBTILES_PER_TILE, m.y / SUBTILES_PER_TILE];
      if (near(x, z, 4)) block(x, z, m.tileW, m.tileH, colorOf(m.ownerId));
    }
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    // What the player looks at.
    const cone = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    cone.addColorStop(0, DISC.lookFrom);
    cone.addColorStop(1, DISC.lookTo);
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, -Math.PI / 2 - VIEW_ANGLE, -Math.PI / 2 + VIEW_ANGLE);
    ctx.fill();
    for (const e of sim.state.entities) {
      if (e.kind !== 'unit' || e.hp <= 0 || e.transportId !== null || e.id === pilot.unitId) continue;
      const x = (e.prevX + (e.x - e.prevX) * alpha) / SUBTILES_PER_TILE;
      const z = (e.prevY + (e.y - e.prevY) * alpha) / SUBTILES_PER_TILE;
      if (!near(x, z, 1) || !inp.sees(e)) continue;
      const [sx, sy] = at(x, z);
      const rel = relationOf(sim, nationId, e.ownerId);
      const mine = rel === 'self';
      const hit = mine && sim.tick - e.lastHitTick < BLINK_TICKS && inp.nowMs % 500 < 250;
      unitSpot(ctx, sx, sy, rel === 'enemy' ? 4 : 3, rel === 'enemy');
      ctx.strokeStyle = SHADOW;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = hit ? WARN : colorOf(e.ownerId);
      ctx.fill();
      if (!inp.squad.has(e.id)) continue;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = PLATE;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = BONE;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.globalAlpha = 1;
    // Places beyond the rim wait on it.
    for (const l of inp.landmarks) {
      const [sx, sy] = at(l.x, l.y);
      const d = Math.hypot(sx - cx, sy - cy);
      if (d <= r - 4) continue;
      const [ux, uy] = [(sx - cx) / d, (sy - cy) / d];
      ctx.fillStyle = l.color;
      ctx.strokeStyle = SHADOW;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx + ux * (r + 5), cy + uy * (r + 5));
      ctx.lineTo(cx + ux * (r - 5) - uy * 6, cy + uy * (r - 5) + ux * 6);
      ctx.lineTo(cx + ux * (r - 5) + uy * 6, cy + uy * (r - 5) - ux * 6);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
    }
    const [nx, ny] = [cx + sin * (r - 11), cy - cos * (r - 11)];
    ctx.textBaseline = 'middle';
    text(ctx, 'N', nx, ny, INK, 17);
    // The ridden unit: its hull against the look.
    ctx.translate(cx, cy);
    ctx.rotate(pilot.drive.yaw - pilot.lookYaw);
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(5.5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5.5, 6);
    ctx.closePath();
    ctx.strokeStyle = SHADOW;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = pilot.unit && pilot.unit.hp / pilot.unit.maxHp < 0.3 ? HOSTILE : COLOR.self;
    ctx.fill();
    ctx.restore();
  }

  /** One pixel per tile, smoothed when it is drawn: seen ground bright, remembered ground dark, the rest not at all. */
  private paintGround({ sim, visibility, nowMs }: TacMapInput): void {
    const { width, height, tiles } = sim.state;
    this.groundMs = nowMs;
    this.ground ??= document.createElement('canvas');
    if (this.ground.width !== width || this.ground.height !== height) [this.ground.width, this.ground.height] = [width, height];
    const ctx = this.ground.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(width, height);
    for (let i = 0; i < width * height; i++) {
      const v = visibility[i];
      if (!v) continue;
      const c = GROUND[tiles[i]] ?? GROUND[Terrain.Grass];
      const k = v === 2 ? 1.15 : 0.6;
      img.data[i * 4] = c[0] * k;
      img.data[i * 4 + 1] = c[1] * k;
      img.data[i * 4 + 2] = c[2] * k;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
}
