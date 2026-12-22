/** The picture over the third- and first-person views: crosshair, sight, target, hull, reload and compass. */

import type { Entity, Simulation } from '@/engine';
import type { PlayerId } from '@/shared/types';
import type { Pilot } from './pilot';

const FONT = 'ui-monospace, SFMono-Regular, Menlo, monospace';
const INK = '#e8f1ec';
const DIM = 'rgba(232,241,236,0.62)';
const SHADOW = 'rgba(0,0,0,0.55)';
const READY = '#7ef0c1';
const HOSTILE = '#ff6b5e';
const WARN = '#f2b544';
const PANEL = 'rgba(8,13,17,0.62)';

const HIT_MS = 220;
const KILL_MS = 700;
/** Compass strip: degrees shown to each side, and its width. */
const COMPASS_SPAN = 62;
/** Room the compact view buttons take in the top right corner. */
const SWITCH_W = 212;
const POINTS: readonly (readonly [number, string])[] = [[0, 'N'], [45, 'NE'], [90, 'E'], [135, 'SE'], [180, 'S'], [225, 'SW'], [270, 'W'], [315, 'NW']];

export interface DriveHudInput {
  ctx: CanvasRenderingContext2D;
  dpr: number;
  w: number;
  h: number;
  sim: Simulation;
  pilot: Pilot;
  nowMs: number;
  /** No keys to name on a touch screen. */
  touch: boolean;
  /** Bearings (degrees) worth knowing: the own base, enemies in sight. */
  marks: readonly { bearing: number; color: string; label: string }[];
  /** The unit may be steered by this player. */
  mayDrive: boolean;
  colorOf(ownerId: PlayerId): string;
}

/** Compass bearing in degrees (0 north, clockwise) of a world yaw (0 east, clockwise). */
export function bearingOf(yaw: number): number {
  return (((yaw * 180) / Math.PI + 90) % 360 + 360) % 360;
}

export function drawDriveHud(inp: DriveHudInput): void {
  const { ctx, w, h, pilot, sim } = inp;
  ctx.setTransform(inp.dpr, 0, 0, inp.dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const unit = pilot.unit;
  if (!unit) return;
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.lineCap = 'round';
  if (pilot.mode === 'first' && pilot.sight) drawSight(ctx, w, h);
  drawCrosshair(inp, unit);
  drawTarget(inp);
  drawCompass(inp);
  drawVitals(inp, unit, sim);
  if (!inp.touch) drawKeys(inp, unit);
  ctx.restore();
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, color: string, px: number, align: CanvasTextAlign = 'center', weight = 600): void {
  ctx.font = `${weight} ${px}px ${FONT}`;
  ctx.textAlign = align;
  ctx.fillStyle = SHADOW;
  ctx.fillText(s, x + 1, y + 1);
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

/** Strokes a path twice: a dark edge, then the line, so it reads on snow and on smoke. */
function line(ctx: CanvasRenderingContext2D, color: string, width: number, path: () => void): void {
  ctx.strokeStyle = SHADOW;
  ctx.lineWidth = width + 2;
  ctx.beginPath();
  path();
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  path();
  ctx.stroke();
}

function drawCrosshair(inp: DriveHudInput, unit: Entity): void {
  const { ctx, w, h, sim, pilot, nowMs } = inp;
  const [cx, cy] = [w / 2, h / 2];
  const weapon = sim.getUnitDef(unit)?.weapon;
  if (!weapon) {
    line(ctx, DIM, 1.5, () => ctx.arc(cx, cy, 3, 0, Math.PI * 2));
    return;
  }
  const { sighted } = pilot;
  const live = sighted.inRange && sighted.canHit;
  const color = sighted.entity ? (live ? HOSTILE : WARN) : live ? INK : DIM;
  const sinceShot = nowMs - pilot.firedMs;
  const open = 9 + 9 * Math.max(0, 1 - sinceShot / 260);
  line(ctx, color, 2, () => {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1]]) {
      ctx.moveTo(cx + dx * open, cy + dy * open);
      ctx.lineTo(cx + dx * (open + 9), cy + dy * (open + 9));
    }
  });
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, 1.6, 0, Math.PI * 2);
  ctx.fill();

  // Reload: a ring that closes; whole and green when the next round is in.
  const left = Math.min(1, unit.cooldown / Math.max(1, weapon.cooldownTicks));
  const r = 27;
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = left > 0 ? WARN : READY;
  ctx.globalAlpha = left > 0 ? 0.95 : 0.55;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - left));
  ctx.stroke();
  ctx.globalAlpha = 1;

  const range = `${sighted.range.toFixed(1)}`;
  text(ctx, range, cx + r + 10, cy - 7, live ? INK : WARN, 12, 'left');
  text(ctx, `max ${weapon.rangeTiles}`, cx + r + 10, cy + 8, DIM, 11, 'left', 500);
  if (sighted.entity && !sighted.canHit) text(ctx, 'WEAPON CANNOT HIT THIS', cx, cy + r + 16, WARN, 11);
  else if (sighted.entity && !sighted.inRange) text(ctx, 'OUT OF RANGE', cx, cy + r + 16, WARN, 11);

  const kill = nowMs - pilot.killMs;
  const hit = nowMs - pilot.hitMs;
  if (hit < HIT_MS || kill < KILL_MS) {
    const dead = kill < KILL_MS;
    ctx.globalAlpha = dead ? 1 - kill / KILL_MS : 1 - hit / HIT_MS;
    line(ctx, dead ? HOSTILE : INK, dead ? 3 : 2, () => {
      for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        ctx.moveTo(cx + dx * 7, cy + dy * 7);
        ctx.lineTo(cx + dx * 14, cy + dy * 14);
      }
    });
    ctx.globalAlpha = 1;
  }
}

/** Looking through the optics: a dark surround and graduated hairlines. */
function drawSight(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const [cx, cy] = [w / 2, h / 2];
  const r = Math.min(w, h) * 0.46;
  const shade = ctx.createRadialGradient(cx, cy, r * 0.8, cx, cy, r);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(0.75, 'rgba(0,0,0,0.35)');
  shade.addColorStop(1, 'rgba(2,4,5,0.96)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(10,16,14,0.8)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  for (const d of [-1, 1]) {
    ctx.moveTo(cx + d * 46, cy);
    ctx.lineTo(cx + d * r * 0.92, cy);
  }
  ctx.moveTo(cx, cy + 46);
  ctx.lineTo(cx, cy + r * 0.92);
  for (let i = 1; i <= 6; i++) {
    const at = 46 + (i * (r * 0.92 - 46)) / 6;
    const tick = i % 2 ? 5 : 9;
    for (const d of [-1, 1]) {
      ctx.moveTo(cx + d * at, cy - tick);
      ctx.lineTo(cx + d * at, cy + tick);
    }
    ctx.moveTo(cx - tick, cy + at);
    ctx.lineTo(cx + tick, cy + at);
  }
  ctx.stroke();
}

function drawTarget({ ctx, w, h, sim, pilot, colorOf }: DriveHudInput): void {
  const e = pilot.sighted.entity;
  if (!e) return;
  const name = (e.kind === 'structure' ? sim.getStructureDef(e)?.name : sim.getUnitDef(e)?.name) ?? e.typeId;
  const y = h / 2 - 62;
  const width = 132;
  const x = w / 2 - width / 2;
  text(ctx, name, w / 2, y, INK, 13);
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillRect(x - 1, y + 10, width + 2, 6);
  ctx.fillStyle = HOSTILE;
  ctx.fillRect(x, y + 11, width * Math.max(0, e.hp / e.maxHp), 4);
  ctx.fillStyle = colorOf(e.ownerId);
  ctx.fillRect(x - 6, y + 10, 3, 6);
}

function drawCompass({ ctx, w, pilot, marks }: DriveHudInput): void {
  // Small windows: beside the view buttons in the corner, not under them.
  const small = w < 1024;
  const width = small ? w - SWITCH_W - 16 : Math.min(420, w * 0.56);
  const cx = small ? 8 + width / 2 : w / 2;
  const x0 = cx - width / 2;
  const y = 14;
  const height = 30;
  const heading = bearingOf(pilot.lookYaw);
  const at = (bearing: number): number | null => {
    const d = ((bearing - heading + 540) % 360) - 180;
    return Math.abs(d) <= COMPASS_SPAN ? cx + (d / COMPASS_SPAN) * (width / 2) : null;
  };
  ctx.fillStyle = PANEL;
  ctx.fillRect(x0, y, width, height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y - 4, width, height + 22);
  ctx.clip();
  ctx.strokeStyle = DIM;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let b = 0; b < 360; b += 5) {
    const x = at(b);
    if (x === null) continue;
    ctx.moveTo(x, y + height);
    ctx.lineTo(x, y + height - (b % 15 === 0 ? 8 : 4));
  }
  ctx.stroke();
  for (const [b, label] of POINTS) {
    const x = at(b);
    if (x !== null) text(ctx, label, x, y + 11, b % 90 === 0 ? INK : DIM, b % 90 === 0 ? 13 : 11);
  }
  for (const m of marks) {
    const x = at(m.bearing);
    if (x === null) continue;
    ctx.fillStyle = m.color;
    ctx.beginPath();
    ctx.moveTo(x, y + height + 1);
    ctx.lineTo(x - 5, y + height + 9);
    ctx.lineTo(x + 5, y + height + 9);
    ctx.fill();
    if (m.label) text(ctx, m.label, x, y + height + 15, m.color, 10);
  }
  ctx.restore();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(cx, y + 2);
  ctx.lineTo(cx - 5, y - 5);
  ctx.lineTo(cx + 5, y - 5);
  ctx.fill();
}

function drawVitals({ ctx, h, w, touch }: DriveHudInput, unit: Entity, sim: Simulation): void {
  const def = sim.getUnitDef(unit);
  const width = w < 640 ? 170 : 230;
  const x = w - width - (w < 640 ? 8 : 20);
  const y = touch ? 66 : h - 82;
  const share = Math.max(0, unit.hp / unit.maxHp);
  ctx.fillStyle = PANEL;
  ctx.fillRect(x, y, width, 62);
  ctx.fillStyle = share > 0.6 ? READY : share > 0.3 ? WARN : HOSTILE;
  ctx.fillRect(x, y, 3, 62);
  text(ctx, def?.name ?? unit.typeId, x + 14, y + 16, INK, 13, 'left');
  text(ctx, `${Math.ceil(unit.hp)} / ${unit.maxHp}`, x + 14, y + 33, DIM, 12, 'left', 500);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(x + 14, y + 46, width - 26, 7);
  ctx.fillStyle = share > 0.6 ? READY : share > 0.3 ? WARN : HOSTILE;
  ctx.fillRect(x + 14, y + 46, (width - 26) * share, 7);
}

function drawKeys({ ctx, w, h, sim, pilot, mayDrive }: DriveHudInput, unit: Entity): void {
  const armed = !!sim.getUnitDef(unit)?.weapon;
  const keys: (readonly [string, string])[] = [
    ...(mayDrive ? ([['WASD', 'drive'], ['Mouse', armed ? 'aim, click to fire' : 'look']] as const) : []),
    ...(armed ? ([['Right button', 'sight']] as const) : []),
    ['V', pilot.mode === 'third' ? 'first person' : 'command'],
    ['E', 'next unit'],
    ['Esc', 'command'],
  ];
  const gap = 16;
  ctx.font = `600 12px ${FONT}`;
  const widths = keys.map(([k]) => ctx.measureText(k).width);
  ctx.font = `500 12px ${FONT}`;
  const labels = keys.map(([, l]) => ctx.measureText(l).width);
  const total = keys.reduce((a, _, i) => a + widths[i] + 6 + labels[i] + gap, -gap);
  if (total > w - 540) return;
  let x = w / 2 - total / 2;
  const y = h - 26;
  ctx.fillStyle = PANEL;
  ctx.fillRect(x - 12, y - 13, total + 24, 26);
  keys.forEach(([k, l], i) => {
    text(ctx, k, x, y, READY, 12, 'left');
    x += widths[i] + 6;
    text(ctx, l, x, y, DIM, 12, 'left', 500);
    x += labels[i] + gap;
  });
}
