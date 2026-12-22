/** The picture over the third- and first-person views: crosshair, sight, target, hull, reload and compass. */

import { MCV_UNIT_ID, type Entity, type Simulation } from '@/engine';
import { TICK_RATE_HZ, type PlayerId } from '@/shared/types';
import { PAD } from './gamepad';
import { drawCrosshair, drawHits, drawLead, drawLowHull, drawSight, drawSplash, drawThreats, recordText, type GunHudInput } from './gunHud';
import { DIM, FONT, HOSTILE, INK, PANEL, READY, SHADOW, WARN, line, text } from './hudInk';
import type { UnitMarks } from './unitMarks';
import type { CompassMark } from './viewControl';

/** Compass strip: degrees shown to each side, and its width. */
const COMPASS_SPAN = 62;
/** Room the compact view buttons take in the top right corner. */
const SWITCH_W = 212;
/** Room the full ones take. */
const WIDE_SWITCH_W = 430;
const POINTS: readonly (readonly [number, string])[] = [[0, 'N'], [45, 'NE'], [90, 'E'], [135, 'SE'], [180, 'S'], [225, 'SW'], [270, 'W'], [315, 'NW']];

export interface DriveHudInput extends GunHudInput {
  dpr: number;
  /** No keys to name on a touch screen. */
  touch: boolean;
  /** The last input came from a gamepad: name its buttons. */
  pad: boolean;
  /** Bearings (degrees) worth knowing: enemies in sight, the bases, an attack. */
  marks: readonly CompassMark[];
  unitMarks: UnitMarks;
  nationId: PlayerId;
  /** Units aboard. */
  cargo: number;
  /** The unit E goes to. */
  nextName: string | null;
  /** Where the unit drives by itself (`on`), or would with R. */
  course: { label: string; on: boolean } | null;
  sees(e: Readonly<Entity>): boolean;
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
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.lineCap = 'round';
  if (!unit) {
    ctx.restore();
    return;
  }
  inp.unitMarks.draw({ ctx, w, h, sim, nationId: inp.nationId, riddenId: unit.id, alpha: inp.alpha, nowMs: inp.nowMs, sees: inp.sees });
  const armed = pilot.weaponOf(unit) !== null;
  if (armed) drawSplash(inp, unit);
  if (pilot.mode === 'first' && pilot.sight) drawSight(inp, unit);
  drawThreats(inp);
  drawLowHull(inp, unit, wayOut(inp));
  if (armed) drawLead(inp);
  drawCrosshair(inp, unit);
  drawHits(inp);
  drawTarget(inp);
  drawCompass(inp);
  drawBlocked(inp);
  drawVitals(inp, unit, sim);
  if (inp.mayDrive) drawAbility(inp);
  if (!inp.touch) drawKeys(inp, unit);
  ctx.restore();
}

/** What saves a unit whose hull is nearly gone. */
function wayOut({ pilot, touch, pad, mayDrive }: DriveHudInput): string {
  const a = mayDrive ? pilot.ability() : null;
  return a && a.wait <= 0 && a.def.speedPct > 0 ? `${touch ? 'Ability' : pad ? PAD.ability.name : 'Q'}: ${a.def.name}, then break off` : 'Break off and get repaired at your base';
}

/** A pointer over a unit that asks to be ridden: the key in a box, bobbing. */
export function drawRideMarker(ctx: CanvasRenderingContext2D, dpr: number, x: number, y: number, key: string, nowMs: number): void {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const top = y - 30 + Math.sin(nowMs / 260) * 4;
  ctx.font = `700 15px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const half = Math.max(15, ctx.measureText(key).width / 2 + 9);
  ctx.beginPath();
  ctx.moveTo(x - half, top - 14);
  ctx.lineTo(x + half, top - 14);
  ctx.lineTo(x + half, top + 14);
  ctx.lineTo(x + 7, top + 14);
  ctx.lineTo(x, top + 23);
  ctx.lineTo(x - 7, top + 14);
  ctx.lineTo(x - half, top + 14);
  ctx.closePath();
  ctx.lineWidth = 4;
  ctx.strokeStyle = SHADOW;
  ctx.stroke();
  ctx.fillStyle = WARN;
  ctx.fill();
  ctx.fillStyle = '#14100a';
  ctx.fillText(key, x, top + 1);
  ctx.restore();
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
  const width = small ? w - SWITCH_W - 16 : Math.max(180, Math.min(420, w - 2 * WIDE_SWITCH_W));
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
  ctx.rect(x0, y - 4, width, height + 48);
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
  }
  ctx.restore();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(cx, y + 2);
  ctx.lineTo(cx - 5, y - 5);
  ctx.lineTo(cx + 5, y - 5);
  ctx.fill();
  drawPlaces(ctx, marks, x0, width, y + height + 17, heading, at);
}

/** Names under the strip: beside its ends for what lies off it, with an arrow the way to turn; a name with no room is left out. */
function drawPlaces(ctx: CanvasRenderingContext2D, marks: readonly CompassMark[], x0: number, width: number, y: number, heading: number, at: (bearing: number) => number | null): void {
  const taken: (readonly [number, number])[][] = [[], []];
  const turned = { left: false, right: false };
  const say = (m: CompassMark) => (m.tiles === null ? m.label : `${m.label} ${m.tiles}`);
  ctx.font = `600 11px ${FONT}`;
  for (const m of [...marks].sort((a, b) => b.weight - a.weight)) {
    if (!m.label) continue;
    const x = at(m.bearing);
    if (x === null) {
      // Off the strip: an arrow at the end that leads to it, below a name already there.
      const side = ((m.bearing - heading + 540) % 360) - 180 < 0 ? 'left' : 'right';
      if (turned[side]) continue;
      turned[side] = true;
      const wide = ctx.measureText(say(m)).width;
      const from = side === 'left' ? x0 : x0 + width;
      const d = side === 'left' ? 1 : -1;
      const [l, r] = side === 'left' ? [from, from + wide + 20] : [from - wide - 20, from];
      const row = taken.findIndex((t) => t.every(([a, b]) => r < a || l > b));
      if (row < 0) continue;
      taken[row].push([l, r]);
      const top = y + row * 13;
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.moveTo(from, top);
      ctx.lineTo(from + 8 * d, top - 5);
      ctx.lineTo(from + 8 * d, top + 5);
      ctx.fill();
      text(ctx, say(m), from + 13 * d, top, m.color, 11, side);
      ctx.globalAlpha = 1;
      continue;
    }
    const half = ctx.measureText(say(m)).width / 2 + 5;
    const mid = Math.max(x0 + half, Math.min(x0 + width - half, x));
    const row = taken.findIndex((r) => r.every(([a, b]) => mid + half < a || mid - half > b));
    if (row < 0) continue;
    taken[row].push([mid - half, mid + half]);
    text(ctx, say(m), mid, y + row * 13, m.color, 11);
  }
}

/** Held against a wall: the way round it. */
function drawBlocked({ ctx, w, h, pilot, nowMs, reducedMotion }: DriveHudInput): void {
  const { blocked } = pilot;
  if (blocked === null) return;
  const y = h / 2 + 96;
  if (blocked === 0) return text(ctx, 'BLOCKED: BACK UP', w / 2, y, WARN, 15);
  text(ctx, `BLOCKED: GO ${blocked < 0 ? 'LEFT' : 'RIGHT'}`, w / 2, y, WARN, 15);
  const x = w / 2 + blocked * (96 + (reducedMotion ? 0 : 6 * Math.sin(nowMs / 130)));
  line(ctx, WARN, 3, () => {
    ctx.moveTo(x - 7 * blocked, y - 8);
    ctx.lineTo(x + 3 * blocked, y);
    ctx.lineTo(x - 7 * blocked, y + 8);
  });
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
  if (width > 200 && def?.weapon) text(ctx, recordText(unit), x + width - 12, y + 33, unit.kills ? WARN : DIM, 11, 'right', 500);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(x + 14, y + 46, width - 26, 7);
  ctx.fillStyle = share > 0.6 ? READY : share > 0.3 ? WARN : HOSTILE;
  ctx.fillRect(x + 14, y + 46, (width - 26) * share, 7);
}

/** The unit's ability over its vitals: ready, working (time left) or on its way back. */
function drawAbility({ ctx, w, h, pilot, touch, pad }: DriveHudInput): void {
  const a = pilot.ability();
  if (!a) return;
  const width = w < 640 ? 170 : 230;
  const x = w - width - (w < 640 ? 8 : 20);
  const y = touch ? 134 : h - 132;
  const on = a.left > 0;
  const color = on ? WARN : a.wait > 0 ? DIM : READY;
  const share = on ? (a.left * TICK_RATE_HZ) / a.def.durationTicks : 1 - (a.wait * TICK_RATE_HZ) / a.def.cooldownTicks;
  ctx.fillStyle = PANEL;
  ctx.fillRect(x, y, width, 44);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, 3, 44);
  let tx = x + 14;
  if (!touch) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(tx, y + 7, 18, 18);
    text(ctx, pad ? PAD.ability.name : 'Q', tx + 9, y + 16.5, color, 12);
    tx += 27;
  }
  text(ctx, a.def.name, tx, y + 16, a.wait > 0 && !on ? DIM : INK, 13, 'left');
  text(ctx, on ? `${a.left.toFixed(1)} s` : a.wait > 0 ? `${Math.ceil(a.wait)} s` : 'READY', x + width - 12, y + 16, color, 12, 'right');
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(x + 14, y + 33, width - 26, 4);
  ctx.fillStyle = color;
  ctx.fillRect(x + 14, y + 33, (width - 26) * Math.max(0, Math.min(1, share)), 4);
}

function drawKeys({ ctx, w, h, sim, pilot, mayDrive, nextName, course, cargo, pad }: DriveHudInput, unit: Entity): void {
  const armed = !!sim.getUnitDef(unit)?.weapon;
  const k = pad
    ? { drive: 'Left stick', look: 'Right stick', fire: `aim, ${PAD.fire.name} to fire`, sight: PAD.sight.name, ability: PAD.ability.name, view: PAD.view.name, course: PAD.course.name, next: PAD.next.name, out: PAD.command.name }
    : { drive: 'WASD', look: 'Mouse', fire: 'aim, click to fire', sight: 'Right button', ability: 'Q', view: 'V', course: 'R', next: 'E', out: 'Esc' };
  const keys: (readonly [string, string])[] = [
    ...(mayDrive ? ([[k.drive, 'drive'], [k.look, armed ? k.fire : 'look']] as const) : []),
    ...(armed ? ([[k.sight, 'sight']] as const) : []),
    ...(mayDrive && pilot.ability() ? ([[k.ability, pilot.ability()!.def.hint]] as const) : []),
    [k.view, pilot.mode === 'third' ? 'first person' : 'command'],
    ...(unit.typeId === MCV_UNIT_ID ? ([['F', 'deploy']] as const) : []),
    ...(cargo ? ([['U', `unload ${cargo}`]] as const) : []),
    ...(mayDrive && course ? ([[k.course, course.on ? 'take the wheel' : `drive to ${course.label}`]] as const) : []),
    ...(nextName ? ([[k.next, `next: ${nextName}`]] as const) : []),
    [k.out, 'command'],
  ];
  const gap = 16;
  ctx.font = `600 12px ${FONT}`;
  const widths = keys.map(([k]) => ctx.measureText(k).width);
  ctx.font = `500 12px ${FONT}`;
  const labels = keys.map(([, l]) => ctx.measureText(l).width);
  const room = (n: number) => keys.slice(0, n).reduce((a, _, i) => a + widths[i] + 6 + labels[i] + gap, -gap);
  // The view buttons at the top show their own keys, so those go first; how to shoot goes last.
  for (const known of [k.view, k.out, k.sight, k.look]) {
    if (room(keys.length) <= w - 540) break;
    const i = keys.findIndex(([key]) => key === known);
    if (i < 0) continue;
    for (const list of [keys, widths, labels]) list.splice(i, 1);
  }
  const total = room(keys.length);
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
