/**
 * The picture of shooting from a ridden unit: crosshair and reload, a sight for each kind of weapon, where to
 * hold for a moving target, hits with their numbers, kills, where fire comes from, and a hull about to go.
 */

import type { UnitDefinition } from '@/config/units';
import { VETERANCY_RANKS } from '@/config/veterancy';
import { SUBTILES_PER_TILE, entityCenter, type Entity, type IncomingShell, type Simulation } from '@/engine';
import { TICK_RATE_HZ } from '@/shared/types';
import { CTA, DIM, HOSTILE, PLATE, INK, OPTICS, READY, RIM, SHADOW, VEIL, WARN, figure, line, setFont, text } from './hudInk';
import { drawnAt, type DrawsUnits } from '../game3d/drawnAt';
import type { Box } from '../game3d/hudBoxes';
import { SIDEWAYS_H, lowUpright, tacMapBox } from './tacMap';
import type { Point } from './iso';
import type { CoverSpot } from './seatWatch';
import { turnBetween, type Pilot, type Vec3 } from './pilot';
import { structureName } from './theatre/view';

const HIT_MS = 260;
const KILL_MS = 620;
const NUMBER_MS = 1100;
const FEED_MS = 2600;
/** Damage numbers at once. */
const MOST_NUMBERS = 3;
/** They end below the words over the crosshair (who aims at the driver). */
const NUMBERS_TOP = -112;
/** Half the height of the largest number at its first moment, and how far one rises. */
export const NUMBER_HALF = 18;
const NUMBER_RISE = 56;
/** Half the height of the range beside the crosshair, and of the word under a number, which stands this much lower. */
export const RANGE_HALF = 13;
const NOTE_HALF = 9;
const NOTE_DROP = 21;
/** Room a damage number takes beside the round map of a phone held sideways. */
const NUMBER_W = 36;
const READY_MS = 280;
const THREAT_MS = 1500;
const NEAR_MS = 700;
const LOW_HULL = 0.3;
const RING = 27;
/** Reloads from this long (ticks) count down in figures. */
const COUNT_FROM = 30;
/** Height (tiles) of the mark where cover stops the shot. */
const COVER_UP = 0.35;
/** Whoever aims at the player from this near to where he looks (radians) is marked on his own. */
const AHEAD = 0.5;
/** A ring on the ground leaves out what lies this much (tiles) over or under its middle. */
const STEEP = 0.8;
const CHAIN_NAMES = ['', '', 'DOUBLE KILL', 'TRIPLE KILL', 'QUAD KILL', 'RAMPAGE'];
const TAU = Math.PI * 2;
const GLASS = OPTICS.glass;

export interface GunHudInput extends DrawsUnits {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  /** No keys to name on a touch screen, and its lower half belongs to the thumbs when it is upright. */
  touch: boolean;
  sim: Simulation;
  pilot: Pilot;
  nowMs: number;
  alpha: number;
  /** Screen point `up` tiles over the ground, written to `out`; false when it is behind the camera. */
  markAt(tx: number, ty: number, up: number, out: Point): boolean;
  pxPerTile(tx: number, ty: number): number;
  heightAt(x: number, z: number): number;
  /** Field of view of the picture, degrees. */
  fov: number;
  explored(x: number, z: number): boolean;
  numbers: boolean;
  reducedMotion: boolean;
}

// ---------------------------------------------------------------------------
// Sights
// ---------------------------------------------------------------------------

export type SightKind = 'scope' | 'gun' | 'tank' | 'missile' | 'artillery' | 'director' | 'flight';

/** The optics that go with a unit's weapon. `strength`: share of the full magnification (camera/). */
export function sightOf(def: Pick<UnitDefinition, 'category' | 'weapon'>): { kind: SightKind; strength: number } {
  if (def.category === 'aircraft') return { kind: 'flight', strength: 0.6 };
  if (def.category === 'naval') return { kind: 'director', strength: 1 };
  switch (def.weapon?.warhead) {
    case 'he_shell':
      return { kind: 'artillery', strength: 1 };
    case 'ap_rocket':
      return { kind: 'missile', strength: 0.85 };
    case 'cannon':
      return { kind: 'tank', strength: 0.95 };
    default:
      return def.category === 'infantry' ? { kind: 'scope', strength: 0.75 } : { kind: 'gun', strength: 0.65 };
  }
}

const glassRadius = (w: number, h: number) => Math.min(w, h) * 0.46;

/** Dark round the glass, with a hard inner edge. */
function tube(ctx: CanvasRenderingContext2D, w: number, h: number, r: number): void {
  const [cx, cy] = [w / 2, h / 2];
  ctx.fillStyle = OPTICS.tube;
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.arc(cx, cy, r, 0, TAU, true);
  ctx.fill();
  const shade = ctx.createRadialGradient(cx, cy, r * 0.78, cx, cy, r);
  shade.addColorStop(0, VEIL[0]);
  shade.addColorStop(1, VEIL[1]);
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();
}

const ETCHING = OPTICS.etching;

/** A line in the glass; dark ones get a pale edge, to be seen on a dark hull. */
function etched(ctx: CanvasRenderingContext2D, color: string, width: number, path: () => void): void {
  if (color === ETCHING) {
    ctx.strokeStyle = OPTICS.etchingEdge;
    ctx.lineWidth = width + 1.6;
    ctx.beginPath();
    path();
    ctx.stroke();
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  path();
  ctx.stroke();
}

export function drawSight(inp: GunHudInput, unit: Entity): void {
  const { ctx, w, h, pilot, sim } = inp;
  const def = sim.getUnitDef(unit);
  const weapon = pilot.weaponOf(unit);
  if (!def || !weapon) return;
  const { kind } = sightOf(def);
  const [cx, cy] = [w / 2, h / 2];
  const r = glassRadius(w, h);
  const at = (x: number, y: number, dx: number, dy: number) => {
    ctx.moveTo(cx + x, cy + y);
    ctx.lineTo(cx + x + dx, cy + y + dy);
  };
  switch (kind) {
    case 'scope':
      tube(ctx, w, h, r);
      etched(ctx, ETCHING, 1.4, () => {
        for (const d of [-1, 1]) at(d * 34, 0, d * r * 0.5, 0);
        at(0, 34, 0, r * 0.5);
        for (let i = 1; i <= 4; i++) at(-12 + i * 2, 34 + i * 26, 24 - i * 4, 0);
      });
      etched(ctx, ETCHING, 5, () => {
        for (const d of [-1, 1]) at(d * r * 0.55, 0, d * r * 0.42, 0);
        at(0, r * 0.55, 0, r * 0.42);
      });
      break;
    case 'gun':
      etched(ctx, OPTICS.holo, 1.6, () => {
        for (const [k, q] of [[62, 0.5], [112, 0.62]]) for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2 + Math.PI / 4;
          ctx.moveTo(cx + Math.cos(a - q) * k, cy + Math.sin(a - q) * k);
          ctx.arc(cx, cy, k, a - q, a + q);
        }
        for (const d of [-1, 1]) at(d * 112, 0, d * 40, 0);
        at(0, 112, 0, 40);
      });
      break;
    case 'tank':
      tube(ctx, w, h, r);
      // Chevron over the aim point, stadia to the sides.
      etched(ctx, ETCHING, 2, () => {
        ctx.moveTo(cx - 12, cy + 48);
        ctx.lineTo(cx, cy + 36);
        ctx.lineTo(cx + 12, cy + 48);
        for (let i = 1; i <= 5; i++) for (const d of [-1, 1]) at(d * (36 + i * 30), i % 2 ? 0 : -6, 0, i % 2 ? 9 : 15);
        for (const d of [-1, 1]) at(d * 40, 0, d * r * 0.5, 0);
      });
      drum(inp, r, pilot.sighted.reach, INK);
      break;
    case 'artillery':
      ctx.fillStyle = OPTICS.night;
      ctx.fillRect(0, 0, w, h);
      tube(ctx, w, h, r);
      etched(ctx, GLASS, 1.3, () => {
        for (const d of [-1, 1]) at(d * 38, 0, d * r * 0.5, 0);
        at(0, 38, 0, r * 0.6);
        for (let i = 1; i <= 5; i++) {
          const y = 38 + (i * r * 0.6) / 5;
          at(-22 + i * 3, y, 44 - i * 6, 0);
        }
        for (let i = 1; i <= 6; i++) for (const d of [-1, 1]) at(d * (38 + (i * r * 0.5) / 6), -5, 0, 10);
      });
      drum(inp, r, pilot.sighted.reach, GLASS);
      break;
    case 'director':
      tube(ctx, w, h, r);
      etched(ctx, ETCHING, 1.4, () => {
        for (const d of [-1, 1]) at(d * 36, 0, d * r * 0.52, 0);
        for (let i = 1; i <= 16; i++) for (const d of [-1, 1]) at(d * (36 + (i * r * 0.52) / 16), 0, 0, i % 4 ? -7 : -16);
        at(0, 36, 0, r * 0.3);
      });
      drum(inp, r, pilot.sighted.reach, INK);
      break;
    case 'missile': {
      const [bw, bh] = [Math.min(w * 0.36, r), r * 0.72];
      const frame = ctx.createRadialGradient(cx, cy, r * 0.7, cx, cy, Math.hypot(w, h) / 2);
      frame.addColorStop(0, VEIL[0]);
      frame.addColorStop(1, VEIL[1]);
      ctx.fillStyle = frame;
      ctx.fillRect(0, 0, w, h);
      line(ctx, GLASS, 1.6, () => {
        for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          ctx.moveTo(cx + sx * bw, cy + sy * (bh - 34));
          ctx.lineTo(cx + sx * bw, cy + sy * bh);
          ctx.lineTo(cx + sx * (bw - 34), cy + sy * bh);
        }
        for (const d of [-1, 1]) at(d * 40, 0, d * bw * 0.5, 0);
        at(0, 40, 0, bh * 0.4);
        at(0, -40, 0, -bh * 0.4);
      });
      lockBox(inp, bw * 0.98, bh * 0.98);
      break;
    }
    case 'flight': {
      // Pitch ladder and wings, as projected on a cockpit's glass.
      const px = h / 2 / Math.tan((inp.fov * Math.PI) / 360);
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.8, 0, TAU);
      ctx.clip();
      ctx.globalAlpha = 0.85;
      for (let deg = -60; deg <= 30; deg += 5) {
        const y = -Math.tan((deg * Math.PI) / 180 - pilot.lookPitch) * px;
        if (Math.abs(y) > r || Math.abs(y) < 44) continue;
        const half = deg === 0 ? 170 : 96;
        etched(ctx, GLASS, deg === 0 ? 2 : 1.3, () => {
          for (const d of [-1, 1]) {
            at(d * 62, y, d * (half - 62), 0);
            if (deg !== 0) at(d * half, y, 0, deg < 0 ? -7 : 7);
          }
        });
        if (deg !== 0) figure(ctx, `${Math.abs(deg)}`, cx + half + 12, cy + y, GLASS, 16);
      }
      ctx.restore();
      line(ctx, GLASS, 1.6, () => ctx.arc(cx, cy, 46, 0, TAU));
      break;
    }
  }
  const zoom = Math.tan((58 * Math.PI) / 360) / Math.tan((inp.fov * Math.PI) / 360);
  if (zoom > 1.15) figure(ctx, `x${zoom.toFixed(1)}`, cx + r * 0.62, cy + r * 0.6, GLASS, 20, 'center');
}

/** The range scale over a gunner's glass: it turns with the measured range; the red part is out of reach. */
function drum({ ctx, w, h, pilot, explored }: GunHudInput, r: number, most: number, color: string): void {
  const [cx, cy] = [w / 2, h / 2];
  const at = r * 0.84;
  const { aim } = pilot.drive;
  const known = pilot.sighted.entity !== null || explored(aim.x, aim.z);
  const range = known ? Math.min(pilot.sighted.range, most + 6) : 0;
  const step = 0.085;
  // Down the left side: the top of the glass lies under the compass.
  for (let t = 0; t <= most + 6; t++) {
    const a = (t - range) * step;
    if (Math.abs(a) > 0.52) continue;
    const [x, y] = [-Math.cos(a), -Math.sin(a)];
    const big = t % 5 === 0;
    ctx.globalAlpha = 1 - Math.abs(a) / 0.56;
    line(ctx, t > most ? HOSTILE : color, big ? 2 : 1.2, () => {
      ctx.moveTo(cx + x * at, cy + y * at);
      ctx.lineTo(cx + x * (at - (big ? 13 : 7)), cy + y * (at - (big ? 13 : 7)));
    });
    if (big) figure(ctx, `${t}`, cx + x * (at - 25), cy + y * (at - 25), t > most ? HOSTILE : color, 18, 'center');
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = CTA;
  ctx.beginPath();
  ctx.moveTo(cx - at - 1, cy);
  ctx.lineTo(cx - at - 13, cy - 6);
  ctx.lineTo(cx - at - 13, cy + 6);
  ctx.fill();
}

const spot: Point = { x: 0, y: 0 };
const mid: Vec3 = { x: 0, y: 0, z: 0 };

/** The seeker's box round its target. */
function lockBox(inp: GunHudInput, maxW: number, maxH: number): void {
  const { ctx, w, h, pilot, sim } = inp;
  const { entity: e, canHit, inRange, cover } = pilot.sighted;
  if (!e) return;
  pilot.middle(e, mid);
  const { x, z } = mid;
  if (!inp.markAt(x, z, e.kind === 'structure' ? 0.25 : mid.y - inp.heightAt(x, z), spot)) return;
  const s = Math.max(18, Math.min(maxH * 0.8, inp.pxPerTile(x, z) * (e.kind === 'structure' ? Math.max(e.tileW, e.tileH) * 0.6 : 0.42)));
  if (Math.abs(spot.x - w / 2) > maxW || Math.abs(spot.y - h / 2) > maxH) return;
  const locked = canHit && inRange && !cover;
  const color = locked ? HOSTILE : WARN;
  line(ctx, color, 2, () => {
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      ctx.moveTo(spot.x + dx * s, spot.y + dy * s * 0.45);
      ctx.lineTo(spot.x + dx * s, spot.y + dy * s);
      ctx.lineTo(spot.x + dx * s * 0.45, spot.y + dy * s);
    }
  });
  const name = (e.kind === 'structure' ? structureName(sim, e) : sim.getUnitDef(e)?.name) ?? e.typeId;
  text(ctx, locked ? `LOCK ${name.toUpperCase()}` : cover ? 'BLOCKED' : canHit ? 'TOO FAR' : 'NO LOCK', spot.x, spot.y + s + 16, color, 19);
}

// ---------------------------------------------------------------------------
// Crosshair, reload, lead
// ---------------------------------------------------------------------------

export function drawCrosshair(inp: GunHudInput, unit: Entity): void {
  const { ctx, w, h, pilot, nowMs } = inp;
  const [cx, cy] = [w / 2, h / 2];
  const weapon = pilot.weaponOf(unit);
  if (!weapon) {
    line(ctx, DIM, 1.5, () => ctx.arc(cx, cy, 3, 0, TAU));
    return;
  }
  const { sighted } = pilot;
  const live = sighted.inRange && sighted.canHit && !sighted.cover;
  const color = sighted.entity ? (live ? HOSTILE : WARN) : live ? INK : DIM;
  const sinceShot = nowMs - pilot.firedMs;
  const open = 9 + (5 + 9 * pilot.firedForce) * Math.max(0, 1 - sinceShot / 260);
  line(ctx, color, 2, () => {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1]]) {
      ctx.moveTo(cx + dx * open, cy + dy * open);
      ctx.lineTo(cx + dx * (open + 9), cy + dy * (open + 9));
    }
  });
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, 1.6, 0, TAU);
  ctx.fill();

  drawReload(inp, unit, weapon.cooldownTicks);

  // Standing still steadies the aim: brackets close in on the ring, and lock.
  const steady = pilot.steadiness();
  if (steady > 0) {
    const locked = steady >= 1;
    const at = RING + 5 + 9 * (1 - steady);
    ctx.globalAlpha = locked ? 0.95 : 0.25 + 0.45 * steady;
    line(ctx, locked ? READY : INK, 2, () => {
      for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const [px, py] = [cx + dx * at * 0.74, cy + dy * at * 0.74];
        ctx.moveTo(px - dx * 6, py);
        ctx.lineTo(px, py);
        ctx.lineTo(px, py - dy * 6);
      }
    });
    ctx.globalAlpha = 1;
  }

  // Ground nobody has seen yet keeps its distance to itself.
  const { aim } = pilot.drive;
  if (sighted.entity || inp.explored(aim.x, aim.z)) {
    const wide = figure(ctx, sighted.range.toFixed(1), cx + RING + 12, cy, live ? INK : WARN, 23);
    text(ctx, `/ ${sighted.reach}`, cx + RING + 17 + wide, cy + 2, DIM, 17, 'left', 'fact');
  } else text(ctx, `Range ${sighted.reach}`, cx + RING + 12, cy + 1, DIM, 17, 'left', 'fact');
  if (sighted.entity && !sighted.canHit) text(ctx, 'WEAPON CANNOT HIT THIS', cx, cy + RING + 22, WARN, 18);
  else if (sighted.entity && !sighted.inRange) text(ctx, `OUT OF RANGE · ${Math.ceil(sighted.range - sighted.reach - 0.5)} CLOSER`, cx, cy + RING + 22, WARN, 18);
  else if (sighted.entity && !sighted.cover && sighted.hitPct < 100) text(ctx, `LONG SHOT · ${Math.round(sighted.hitPct)}% DAMAGE`, cx, cy + RING + 22, INK, 18);
  if (sighted.cover) {
    const wall = sighted.cover.structureId ? inp.sim.getEntity(sighted.cover.structureId) : undefined;
    text(ctx, `BLOCKED BY ${(wall ? (structureName(inp.sim, wall) ?? 'a building') : sighted.coverIsHouse ? 'a house' : 'rock').toUpperCase()}`, cx, cy + RING + 22, WARN, 18);
    // Where the shell would burst.
    if (inp.markAt(sighted.cover.x / SUBTILES_PER_TILE, sighted.cover.y / SUBTILES_PER_TILE, COVER_UP, spot)) {
      const [x, y] = [spot.x, spot.y];
      line(ctx, WARN, 2, () => {
        for (const d of [-1, 1]) {
          ctx.moveTo(x - 6, y - 6 * d);
          ctx.lineTo(x + 6, y + 6 * d);
        }
      });
    }
  }

  const { hit, kill } = pilot.gunnery.landed(nowMs);
  const sinceKill = kill ? nowMs - kill.atMs : Infinity;
  const sinceHit = hit ? nowMs - hit.atMs : Infinity;
  if (sinceHit < HIT_MS || sinceKill < KILL_MS) {
    const dead = sinceKill < KILL_MS;
    const t = dead ? sinceKill / KILL_MS : sinceHit / HIT_MS;
    const hard = hit?.side === 'rear';
    // Snaps in, then opens as it fades.
    const near = (dead ? 9 : 7) + (inp.reducedMotion ? 0 : 5 * t);
    const long = dead ? 12 : hard ? 10 : 7;
    ctx.globalAlpha = 1 - t * t;
    line(ctx, dead ? HOSTILE : hard ? WARN : hit?.weak ? DIM : INK, dead || hard ? 3 : 2, () => {
      for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        ctx.moveTo(cx + dx * near, cy + dy * near);
        ctx.lineTo(cx + dx * (near + long), cy + dy * (near + long));
      }
    });
    ctx.globalAlpha = 1;
  }
}

/** A ring that closes evenly, a mark where it will be whole, and a pulse when the round is in. */
function drawReload({ ctx, w, h, pilot, nowMs, alpha, reducedMotion }: GunHudInput, unit: Entity, full: number): void {
  const [cx, cy] = [w / 2, h / 2];
  const rest = unit.cooldown > 0 ? Math.max(0, unit.cooldown - alpha) : 0;
  const left = Math.min(1, rest / Math.max(1, full));
  const loading = left > 0;
  ctx.strokeStyle = SHADOW;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, RING, 0, TAU);
  ctx.stroke();
  // Loaded, it steps back: the pulse below has said so.
  ctx.strokeStyle = loading ? CTA : INK;
  ctx.globalAlpha = loading ? 1 : 0.5;
  ctx.lineWidth = loading ? 3.5 : 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, RING, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - left));
  ctx.stroke();
  ctx.globalAlpha = 1;
  if (loading && full >= COUNT_FROM) figure(ctx, (rest / TICK_RATE_HZ).toFixed(1), cx - RING - 12, cy, CTA, 23, 'right');
  const since = nowMs - pilot.gunnery.readyMs;
  if (since < READY_MS && full >= 14) {
    const t = since / READY_MS;
    ctx.globalAlpha = 1 - t;
    line(ctx, READY, 4, () => ctx.arc(cx, cy, RING + (reducedMotion ? 0 : 12 * t), 0, TAU));
    ctx.globalAlpha = 1;
  }
}

/** Where to hold for a moving target, joined to it by a dotted line. */
export function drawLead(inp: GunHudInput): void {
  const { ctx, pilot, nowMs } = inp;
  const { lead } = pilot;
  const e = lead.entity;
  if (!e || !inp.markAt(lead.x, lead.z, lead.y - inp.heightAt(lead.x, lead.z), spot)) return;
  const [lx, ly] = [spot.x, spot.y];
  pilot.middle(e, mid);
  if (!inp.markAt(mid.x, mid.z, lead.y - inp.heightAt(lead.x, lead.z), spot)) return;
  const off = Math.hypot(lx - spot.x, ly - spot.y);
  if (off < 7) return;
  // Through a sight, only what is in the glass.
  if (pilot.sight && pilot.mode === 'first' && Math.hypot(lx - inp.w / 2, ly - inp.h / 2) > glassRadius(inp.w, inp.h)) return;
  const color = lead.held ? HOSTILE : lead.inRange ? INK : WARN;
  ctx.setLineDash([3, 5]);
  ctx.globalAlpha = 0.6;
  etched(ctx, color, 1.4, () => {
    ctx.moveTo(spot.x, spot.y);
    ctx.lineTo(lx - ((lx - spot.x) / off) * 9, ly - ((ly - spot.y) / off) * 9);
  });
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  const r = lead.held ? 10 + (inp.reducedMotion ? 0 : Math.sin(nowMs / 90)) : 9;
  line(ctx, color, 2, () => ctx.arc(lx, ly, r, 0, TAU));
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(lx, ly, 2, 0, TAU);
  ctx.fill();
}

/** Round a shell's aim point: the ground its burst covers. */
export function drawSplash(inp: GunHudInput, unit: Entity): void {
  const { pilot, sim } = inp;
  const splash = sim.getUnitDef(unit)?.weapon?.splashTiles ?? 0;
  const { aim } = pilot.drive;
  if (splash <= 0 || (!pilot.sighted.entity && !inp.explored(aim.x, aim.z)) || pilot.sighted.range > 24) return;
  onGround(inp, aim.x, aim.z, splash, pilot.sighted.inRange ? HOSTILE : WARN, 1.8);
}

// ---------------------------------------------------------------------------
// Hits and kills
// ---------------------------------------------------------------------------

export function drawHits(inp: GunHudInput): void {
  const { ctx, w, h, pilot, nowMs } = inp;
  const { hits, kills } = pilot.gunnery;
  if (inp.numbers) {
    const told: number[] = [];
    let top = Infinity;
    const end = numbersEnd(w, h, inp.touch);
    const map = inp.touch && h < SIDEWAYS_H ? tacMapBox(w, h) : null;
    for (let i = hits.length - 1; i >= 0 && told.length < MOST_NUMBERS; i--) {
      const n = hits[i];
      const t = (nowMs - n.atMs) / NUMBER_MS;
      // One number for each target: the newest, with what came just before it.
      if (t < 0 || t >= 1 || told.includes(n.targetId) || !inp.markAt(n.x, n.z, n.up, spot)) continue;
      const rise = inp.reducedMotion ? 16 : 16 + 40 * (1 - (1 - t) ** 2);
      const pop = inp.reducedMotion ? 1 : 1 + 0.35 * Math.max(0, 1 - t * 7);
      // Beside the crosshair, not on it, and each over the one before.
      const beside = Math.max(w / 2 + 62, spot.x + 26);
      const x = map && beside < map.x1 ? Math.min(beside, map.x0 - NUMBER_W) : beside;
      const noted = !!n.side || n.weak || n.stopped !== undefined;
      const y = Math.min(top - (noted ? 50 : 32), Math.max(end + NUMBER_RISE, Math.min(spot.y, h / 2)) - rise, numbersFrom(h, noted));
      if (y < end) break;
      told.push(n.targetId);
      top = y;
      ctx.globalAlpha = Math.min(1, (1 - t) * 2.4);
      if (n.stopped !== undefined) {
        // Wider than a number: beside the round map it stands left of the target's bar.
        const [at, side] = map ? ([w / 2 - 88, 'right'] as const) : ([x, 'left'] as const);
        text(ctx, 'STOPPED', at, y, WARN, Math.round(26 * pop), side);
        text(ctx, n.stopped > 0 ? `${n.stopped} MORE, OR USE GUNS` : 'NEXT ONE HITS', at, y + NOTE_DROP, n.stopped > 0 ? INK : READY, 16, side);
        ctx.globalAlpha = 1;
        continue;
      }
      figure(ctx, `${n.total}`, x, y, n.kill ? HOSTILE : n.side === 'rear' ? WARN : n.weak ? DIM : INK, Math.round((n.side === 'rear' || n.kill ? 32 : n.weak ? 20 : 26) * pop));
      const note = n.side === 'rear' ? 'REAR HIT' : n.side === 'flank' ? 'FLANK' : n.weak ? 'ARMOUR HELD' : '';
      if (note) text(ctx, note, x, y + NOTE_DROP, n.side === 'rear' ? WARN : INK, 16, 'left');
      ctx.globalAlpha = 1;
    }
  }

  const last = kills.findLast((k) => k.atMs <= nowMs);
  if (!last || nowMs - last.atMs > FEED_MS) return;
  const t = nowMs - last.atMs;
  // Clear of the unit itself, which stands below the crosshair when seen from behind.
  const y = inp.touch && h > w ? h / 2 - 112 : pilot.mode === 'third' ? Math.min(h * 0.79, h - 150) : h / 2 + Math.min(150, h * 0.19);
  ctx.globalAlpha = Math.min(1, (FEED_MS - t) / 400);
  const pop = inp.reducedMotion ? 1 : 1 + 0.3 * Math.max(0, 1 - t / 160);
  text(ctx, `${last.name.toUpperCase()} DESTROYED`, w / 2, y, HOSTILE, Math.round(28 * pop));
  let row = y + 34;
  if (last.chain > 1) {
    text(ctx, CHAIN_NAMES[Math.min(last.chain, CHAIN_NAMES.length - 1)], w / 2, row, CTA, Math.round(38 * pop));
    row += 32;
  }
  const { streak } = pilot.gunnery;
  // The place belongs to the warning while the hull is about to go.
  if (streak > 1 && !(pilot.unit && hullLow(pilot.unit))) text(ctx, `${streak} kills this ride`, w / 2, row, INK, 19, 'center', 'fact');
  ctx.globalAlpha = 1;
}

/** Kills of the ridden unit and what they lead to, for its panel. */
export function recordText(unit: Entity): string {
  const next = VETERANCY_RANKS[unit.rank + 1];
  return next ? `${unit.kills}/${next.killsRequired} to ${next.name}` : `${VETERANCY_RANKS[unit.rank].name}, ${unit.kills} kills`;
}

// ---------------------------------------------------------------------------
// Under fire
// ---------------------------------------------------------------------------

/** The ring round the crosshair on which those who shoot are pointed out, and how far a wedge may stand out from it: on a low phone the danger words are right over it. */
export function ringPlace(w: number, h: number, touch: boolean): { at: number; most: number } {
  const line = dangerLine(w, h, touch);
  return line ? { at: TARGET_FROM, most: h / 2 - TARGET_FROM - line.from - line.px } : { at: Math.min(w, h) * 0.24, most: Infinity };
}

/** Wedges round the crosshair point at whoever is shooting; near misses are thin, hidden shooters blurred. */
export function drawThreats({ ctx, w, h, touch, pilot, nowMs, reducedMotion }: GunHudInput): void {
  const [cx, cy] = [w / 2, h / 2];
  const { at, most } = ringPlace(w, h, touch);
  let blow = 0;
  for (const t of pilot.gunnery.threats) {
    const age = (nowMs - t.atMs) / (t.hit ? THREAT_MS : NEAR_MS);
    if (age < 0 || age >= 1) continue;
    // The red swells as the flash of the hit dies down: both at once would leave nothing to see by.
    if (t.hit) blow = Math.max(blow, (1 - age * 3) * (0.35 + 0.65 * t.force) * Math.min(1, 0.3 + (nowMs - t.atMs) / 250));
    if (t.yaw === null) continue;
    const a = turnBetween(pilot.lookYaw, t.yaw) - Math.PI / 2;
    const half = (t.hit ? 0.17 + 0.1 * t.force : 0.1) * (t.exact ? 1 : 1.9);
    const thick = Math.min(most, t.hit ? 12 + 14 * t.force : 4);
    ctx.globalAlpha = (1 - age) * (t.hit ? 0.95 : 0.7) * (t.exact ? 1 : 0.65);
    ctx.fillStyle = t.hit ? HOSTILE : WARN;
    ctx.strokeStyle = SHADOW;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, at, a - half, a + half);
    ctx.lineTo(cx + Math.cos(a) * (at + thick), cy + Math.sin(a) * (at + thick));
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (blow > 0.02) rim(ctx, w, h, 'hit', blow * (reducedMotion ? 0.3 : 0.55));
}

/** Where those who aim at the player stand: a thin dash each on the ring that blows light up, for whoever is not in the picture. */
export function drawAimers({ ctx, w, h, touch, pilot }: GunHudInput, unit: Entity, aimers: readonly Entity[]): void {
  if (!aimers.length) return;
  const { at } = ringPlace(w, h, touch);
  line(ctx, HOSTILE, 3, () => {
    for (const e of aimers) {
      const c = entityCenter(e);
      const a = turnBetween(pilot.lookYaw, Math.atan2(c.y - unit.y, c.x - unit.x)) - Math.PI / 2;
      if (Math.abs(a + Math.PI / 2) < AHEAD) continue;
      ctx.moveTo(w / 2 + Math.cos(a - 0.05) * at, h / 2 + Math.sin(a - 0.05) * at);
      ctx.arc(w / 2, h / 2, at, a - 0.05, a + 0.05);
    }
  });
}

/** A place on the ground that no one who aims at the player can hit; out of the picture, mostly behind him, the way there from the crosshair. */
export function drawCover(inp: GunHudInput, unit: Entity, at: CoverSpot): void {
  const { ctx, w, h, pilot } = inp;
  const seen = inp.markAt(at.x, at.y, COVER_UP, spot) && spot.x >= 40 && spot.x <= w - 40 && spot.y >= 100 && spot.y <= h - 100;
  let { x, y } = spot;
  ctx.globalAlpha = 0.9;
  if (!seen) {
    const a = turnBetween(pilot.lookYaw, Math.atan2(at.y - unit.y / SUBTILES_PER_TILE, at.x - unit.x / SUBTILES_PER_TILE)) - Math.PI / 2;
    const [ox, oy] = [Math.cos(a), Math.sin(a)];
    const r = Math.min(w, h) * 0.24;
    [x, y] = [w / 2 + ox * (r - 44), h / 2 + oy * (r - 44)];
    line(ctx, READY, 3, () => {
      const [tx, ty] = [w / 2 + ox * (r - 12), h / 2 + oy * (r - 12)];
      ctx.moveTo(tx - ox * 8 - oy * 10, ty - oy * 8 + ox * 10);
      ctx.lineTo(tx, ty);
      ctx.lineTo(tx - ox * 8 + oy * 10, ty - oy * 8 - ox * 10);
    });
  }
  // A dark shield under the green one, for grass and foliage.
  ctx.fillStyle = PLATE;
  ctx.beginPath();
  ctx.moveTo(x - 13, y - 15);
  ctx.lineTo(x + 13, y - 15);
  ctx.lineTo(x + 13, y + 1);
  ctx.lineTo(x, y + 15);
  ctx.lineTo(x - 13, y + 1);
  ctx.fill();
  line(ctx, READY, 2.5, () => {
    ctx.moveTo(x - 8, y - 10);
    ctx.lineTo(x + 8, y - 10);
    ctx.lineTo(x + 8, y - 1);
    ctx.lineTo(x, y + 8);
    ctx.lineTo(x - 8, y - 1);
    ctx.closePath();
  });
  text(ctx, `COVER ${Math.max(1, Math.round(at.away))}`, x, y - 23, READY, 17);
  ctx.globalAlpha = 1;
}

/** Height of the letters on one line, and on each of two; at least so much on a low screen. */
const DANGER_PX = { one: 22, two: 19, least: 17 } as const;
/** What the compass and its names, and the target's name and hull, take over the crosshair of a phone held sideways. */
const COMPASS_END = 54;
const TARGET_FROM = 76;
/** The notices of a phone end about here; upright, an alert of four lines ends this far down. */
const NOTICES_W = 204;
const NOTICES_END = 206;

/** A wedge under the danger words is at least so tall. */
const WEDGE_LEAST = 13;

/** A low phone has height for one line of danger words between what stands at the top and the wedges: where it begins, and its height. Null = there is room. */
function dangerLine(w: number, h: number, touch: boolean): { from: number; px: number } | null {
  if (!touch || !(h < SIDEWAYS_H || lowUpright(w, h))) return null;
  const from = h < SIDEWAYS_H ? COMPASS_END : NOTICES_END;
  return { from, px: Math.max(DANGER_PX.least, Math.min(DANGER_PX.one, Math.floor(h / 2 - TARGET_FROM - from - WEDGE_LEAST))) };
}

/**
 * Where danger is named, over the crosshair: the first of the wordings (each one or more lines) that fits beside the round
 * map, as near the middle as that leaves room. `measure`: the width of a line at so many pixels.
 */
export function dangerPlace(w: number, h: number, touch: boolean, all: readonly (readonly string[])[], measure: (s: string, px: number) => number): { lines: readonly string[]; px: number; x: number; y: number; box: Box } {
  const sideways = touch && h < SIDEWAYS_H;
  const line = dangerLine(w, h, touch);
  const wordings = line ? all.filter((l) => l.length === 1) : all;
  const y = line ? line.from + line.px / 2 : h / 2 - Math.min(touch ? 142 : 146, h * 0.2);
  const size = (lines: readonly string[]) => (lines.length > 1 ? DANGER_PX.two : (line?.px ?? DANGER_PX.one));
  const tall = (lines: readonly string[]) => lines.length * size(lines);
  let [x0, x1] = [8, w - 8];
  if (touch) {
    const map = tacMapBox(w, h);
    const most = Math.max(...wordings.map(tall));
    if (y + most / 2 > map.y0 && y - most / 2 < map.y1) x1 = map.x0 - 6;
    if (sideways) x0 = NOTICES_W;
  }
  const widest = (lines: readonly string[], px: number) => Math.max(...lines.map((s) => measure(s, px)));
  const lines = wordings.find((l) => widest(l, size(l)) <= x1 - x0) ?? wordings[wordings.length - 1];
  let px: number = size(lines);
  while (px > 13 && widest(lines, px) > x1 - x0) px--;
  const half = widest(lines, px) / 2;
  const x = Math.max(x0 + half, Math.min(x1 - half, w / 2));
  return { lines, px, x, y, box: { x0: x - half, y0: y - tall(lines) / 2, x1: x + half, y1: y + tall(lines) / 2 } };
}

/** How far up a damage number may go: a phone has the danger's words right over the crosshair. */
export function numbersEnd(w: number, h: number, touch: boolean): number {
  if (!touch) return h / 2 + NUMBERS_TOP;
  return dangerPlace(w, h, touch, [['', ''], ['']], () => 0).box.y1 + NUMBER_HALF;
}

/** How far down one may stand: over the range beside the crosshair, with its word if it has one. */
export function numbersFrom(h: number, noted: boolean): number {
  return h / 2 - RANGE_HALF - (noted ? NOTE_DROP + NOTE_HALF : NUMBER_HALF);
}

/** The same, shorter each time, for what a phone has room for. */
export const DANGER = {
  bare: (n: number) => [[`${n} AIM AT YOU, NO COVER: BACK OFF`], [`${n} AIM AT YOU: BACK OFF`], [`${n} AIM AT YOU`, 'BACK OFF'], [`${n} AIM: BACK OFF`]],
  aimed: (n: number) => [[`${n} AIM AT YOU`]],
  ahead: (n: number) => [[`${n} GUNS REACH YOU AHEAD`], [`${n} GUNS REACH`, 'YOU AHEAD'], [`${n} GUNS AHEAD`]],
  shell: (todo: 'TURN' | 'MOVE') => [[`SHELL INCOMING: ${todo}`], ['SHELL INCOMING', todo], [`SHELL: ${todo}`]],
} as const;

function sayDanger({ ctx, w, h, touch }: GunHudInput, wordings: readonly (readonly string[])[], color: string): void {
  const { lines, px, x, y } = dangerPlace(w, h, touch, wordings, (s, size) => {
    setFont(ctx, 'label', size);
    return ctx.measureText(s).width;
  });
  lines.forEach((s, i) => text(ctx, s, x, y + (i - (lines.length - 1) / 2) * px, color, px));
}

/** Fewer guns than this ahead are an ordinary fight. */
const GUNS_AHEAD = 3;

/** Before contact, how many guns the unit drives in front of; in it, how many aim at it, and that there is no cover. */
export function drawDanger(inp: GunHudInput, { aimers, ahead, bare, shells }: { aimers: readonly Entity[]; ahead: number; bare: boolean; shells: readonly IncomingShell[] }): void {
  if (shells.length) return;
  if (bare) sayDanger(inp, DANGER.bare(aimers.length), HOSTILE);
  else if (aimers.length >= GUNS_AHEAD) sayDanger(inp, DANGER.aimed(aimers.length), HOSTILE);
  else if (ahead >= GUNS_AHEAD && ahead > aimers.length) sayDanger(inp, DANGER.ahead(ahead), WARN);
}

/** What did it, still in sight: a mark over it. The loss screen names it, and keeps the middle to itself. */
export function drawKiller(inp: GunHudInput, killer: Entity): void {
  const { ctx, w, h } = inp;
  const c = entityCenter(killer);
  const on = killer.kind === 'structure' ? { x: c.x / SUBTILES_PER_TILE, y: c.y / SUBTILES_PER_TILE, up: 1.6 } : drawnAt(inp, killer, inp.alpha, { x: 0, y: 0, up: 0 });
  if (!inp.markAt(on.x, on.y, on.up + (killer.kind === 'structure' ? 0 : 0.9), spot)) return;
  const { x, y } = spot;
  if (Math.abs(x - w / 2) < Math.min(360, w / 2) && y > h * 0.18 && y < h * 0.65) return;
  line(ctx, HOSTILE, 3, () => {
    ctx.moveTo(x - 9, y - 12);
    ctx.lineTo(x, y);
    ctx.lineTo(x + 9, y - 12);
  });
}

/** A shell on its way to the player: the ground it will burst on, closing in as it comes, and what to do. */
export function drawIncoming(inp: GunHudInput, unit: Entity, shells: readonly IncomingShell[]): void {
  const { sim } = inp;
  let under = false;
  const [vx, vy] = [unit.x - unit.prevX, unit.y - unit.prevY];
  for (const s of shells) {
    const [x, z] = [s.x / SUBTILES_PER_TILE, s.y / SUBTILES_PER_TILE];
    const come = Math.min(1, Math.max(0, (sim.tick + inp.alpha - s.firedTick) / Math.max(1, s.landTick - s.firedTick)));
    // Where it is by then, if it goes on like this.
    const left = s.landTick - sim.tick;
    under ||= Math.hypot(unit.x + vx * left - s.x, unit.y + vy * left - s.y) <= s.radiusTiles * SUBTILES_PER_TILE;
    onGround(inp, x, z, s.radiusTiles, HOSTILE, 2.5);
    onGround(inp, x, z, s.radiusTiles * (1 - come), WARN, 2);
  }
  // Between the wedges that point at shooters and the damage numbers over the target.
  if (under) sayDanger(inp, DANGER.shell(vx || vy ? 'TURN' : 'MOVE'), WARN);
}

function onGround(inp: GunHudInput, x: number, z: number, r: number, color: string, width: number): void {
  const level = inp.heightAt(x, z);
  line(inp.ctx, color, width, () => {
    let pen = false;
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * TAU;
      const [px, pz] = [x + Math.cos(a) * r, z + Math.sin(a) * r];
      // Not up the side of a rock: near the camera that draws a line across the sky.
      const seen = Math.abs(inp.heightAt(px, pz) - level) < STEEP && inp.markAt(px, pz, 0.05, spot);
      if (seen && pen) inp.ctx.lineTo(spot.x, spot.y);
      else if (seen) inp.ctx.moveTo(spot.x, spot.y);
      pen = seen;
    }
  });
}

const rims = new Map<keyof typeof RIM, { w: number; h: number; paint: CanvasGradient }>();

/** Red from the edges of the picture inwards. */
function rim(ctx: CanvasRenderingContext2D, w: number, h: number, kind: 'hit' | 'dying', force: number): void {
  let g = rims.get(kind);
  if (!g || g.w !== w || g.h !== h) {
    const paint = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.hypot(w, h) * 0.52);
    paint.addColorStop(0, RIM.none);
    paint.addColorStop(1, RIM[kind]);
    rims.set(kind, (g = { w, h, paint }));
  }
  ctx.globalAlpha = Math.max(0, Math.min(1, force));
  ctx.fillStyle = g.paint;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;
}

export function hullLow(unit: Readonly<Entity>): boolean {
  return unit.hp / unit.maxHp <= LOW_HULL;
}

/** Where the hull's last warning stands: its middle, and that of the way out under it. An upright phone has the ridden unit there and the buttons below. */
export function lowHullPlace(w: number, h: number, touch: boolean): { y: number; adviceY: number } {
  const y = touch && h > w ? h / 2 + 68 : h < 500 ? h / 2 + 72 : h - 92;
  return { y, adviceY: y + 27 };
}

/** The hull is about to go: a red beat round the picture, and the way out. */
export function drawLowHull({ ctx, w, h, touch, sim, nowMs, reducedMotion }: GunHudInput, unit: Entity, wayOut: string): void {
  if (!hullLow(unit)) return;
  const beat = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.cos((nowMs % 900) / 900 * TAU);
  rim(ctx, w, h, 'dying', 0.24 + 0.24 * beat);
  const soldier = sim.getUnitDef(unit)?.category === 'infantry';
  // A low window has the squad and the keys along its lower edge.
  const { y, adviceY } = lowHullPlace(w, h, touch);
  ctx.globalAlpha = 0.7 + 0.3 * beat;
  text(ctx, soldier ? 'BADLY WOUNDED' : 'HULL CRITICAL', w / 2, y, HOSTILE, 30);
  ctx.globalAlpha = 1;
  setFont(ctx, 'fact', 19);
  const long = ctx.measureText(wayOut).width;
  text(ctx, wayOut, w / 2, adviceY, INK, Math.min(19, Math.floor((19 * (w - 16)) / long)), 'center', 'fact');
}
