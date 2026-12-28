/** The picture over the third- and first-person views: crosshair, sight, target, hull, reload and compass. */

import type { Protection } from '@/config/units';
import { chargesLeft, mendsIn, refillLeft, type Entity, type Simulation } from '@/engine';
import { FINAL_RULES } from '@/config/finalRules';
import { TICK_RATE_HZ, type EntityId, type PlayerId } from '@/shared/types';
import { hpCondition } from './colors';
import { STRIP_END, compassPlace, compassRow, markAt, placeNames, stripHeight, yields, type PlacedName } from './compassNames';
import { PAD } from './gamepad';
import { drawAimers, drawCover, drawDanger, drawKiller, drawIncoming, drawCrosshair, drawHits, drawLead, drawLowHull, drawSight, drawSplash, drawThreats, recordText, type GunHudInput } from './gunHud';
import { BONE, CTA, DARK, DIM, HOSTILE, INK, PLATE, READY, SHADOW, WARN, figure, figureWidth, key, keyWidth, line, meter, plate, setFont, shadeBand, text } from './hudInk';
import type { Box } from '../game3d/hudBoxes';
import { meets } from './keepOut';
import type { KeyLessons, Lesson } from './keyLessons';
import type { Pilot } from './pilot';
import { PLATE_LEFT, PLATE_RIGHT, platePlan } from './seatPlate';
import { shortName, wayOf } from './seatWords';
import { tacMapBox, tacMapPlace } from './tacMap';
import type { SeatWatch } from './seatWatch';
import type { UnitMarks } from './unitMarks';
import type { CompassMark } from './viewControl';
import { structureName } from './theatre/view';

const POINTS: readonly (readonly [number, string])[] = [[0, 'N'], [45, 'NE'], [90, 'E'], [135, 'SE'], [180, 'S'], [225, 'SW'], [270, 'W'], [315, 'NW']];

export interface DriveHudInput extends GunHudInput {
  dpr: number;
  /** Large screens draw all of it this much larger; w, h, markAt and pxPerTile are in units of that size. */
  scale: number;
  /** The last input came from a gamepad: name its buttons. */
  pad: boolean;
  /** Bearings (degrees) worth knowing: enemies in sight, the bases, an attack. */
  marks: readonly CompassMark[];
  /** The whole map lies over the lower left. */
  mapOpen: boolean;
  /** Keys the player knows by now are not named any more. */
  lessons: KeyLessons;
  unitMarks: UnitMarks;
  watch: SeatWatch;
  /** What ended the ride, while the player chooses the next. */
  killer: Entity | null;
  nationId: PlayerId;
  /** What the unit does on the spot (ViewControl.deed). */
  deed: { what: 'deploy' | 'unload'; count: number } | null;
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
  ctx.setTransform(inp.dpr * inp.scale, 0, 0, inp.dpr * inp.scale, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const unit = pilot.unit;
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.lineCap = 'round';
  if (!unit) {
    if (inp.killer && inp.sees(inp.killer)) drawKiller(inp, inp.killer);
    ctx.restore();
    return;
  }
  inp.unitMarks.draw({ ctx, w, h, sim, nationId: inp.nationId, riddenId: unit.id, aiming: inp.watch.aiming, alpha: inp.alpha, nowMs: inp.nowMs, scale: inp.scale, sees: inp.sees });
  const armed = pilot.weaponOf(unit) !== null;
  if (armed) drawSplash(inp, unit);
  if (pilot.mode === 'first' && pilot.sight) drawSight(inp, unit);
  drawAimers(inp, unit, inp.watch.aimers);
  if (inp.watch.cover && inp.mayDrive) drawCover(inp, unit, inp.watch.cover);
  if (inp.watch.shells.length) drawIncoming(inp, unit, inp.watch.shells);
  drawThreats(inp);
  drawDanger(inp, inp.watch);
  drawLowHull(inp, unit, wayOut(inp));
  if (armed) drawLead(inp);
  drawCrosshair(inp, unit);
  drawHits(inp);
  drawTarget(inp);
  drawCompass(inp);
  drawBlocked(inp);
  const felt = feel(inp, unit);
  drawVitals(inp, unit, sim, felt);
  // On a touch screen its button says the same.
  if (inp.mayDrive && !inp.touch) drawAbility(inp, felt);
  if (!inp.touch && !inp.mapOpen) drawKeys(inp, unit);
  ctx.restore();
}

/** What saves a unit whose hull is nearly gone. */
function wayOut({ sim, pilot, touch, pad, mayDrive }: DriveHudInput): string {
  const a = mayDrive ? pilot.ability() : null;
  const mends = sim.config.bigFights ? 'the crew mends it' : 'get repaired at your base';
  return a && a.wait <= 0 && a.def.speedPct > 0 ? `${touch ? 'Ability' : pad ? PAD.ability.name : 'Q'}: ${a.def.name}, then get clear: ${mends}` : sim.config.bigFights ? 'Break off: out of the fight the crew mends it' : 'Break off and get repaired at your base';
}

/** A pointer to a unit that asks to be ridden: where its tip is, the middle of its plate, and the room it takes with its bobbing. */
export interface RideMarkerPlace {
  readonly side: 'over' | 'left' | 'right';
  readonly x: number;
  readonly y: number;
  readonly box: Box;
}

const MARKER_TIP = 9;
const MARKER_BOB = 4;

/** Half the width of its plate. */
export function rideMarkerHalf(ctx: CanvasRenderingContext2D, key: string): number {
  setFont(ctx, 'label', 22);
  return Math.max(17, ctx.measureText(key).width / 2 + 14);
}

/** Over the unit at (x, y); where the HUD stands there, on its freer side with the tip towards it; null = it would cover something. */
export function rideMarkerPlace(x: number, y: number, zoom: number, half: number, view: { w: number; h: number }, taken: readonly Box[]): RideMarkerPlace | null {
  const top = y - 34 * zoom;
  const beside = (d: -1 | 1): RideMarkerPlace => {
    const cx = x + d * (30 * zoom + MARKER_TIP + MARKER_BOB + half);
    const cy = y - 8 * zoom;
    const wide = half + MARKER_TIP + MARKER_BOB;
    return { side: d < 0 ? 'left' : 'right', x: cx, y: cy, box: { x0: cx - wide, y0: cy - 17, x1: cx + wide, y1: cy + 16 } };
  };
  const over: RideMarkerPlace = { side: 'over', x, y: top - 30, box: { x0: x - half - 2, y0: top - 51, x1: x + half + 2, y1: top } };
  const free = x > view.w / 2 ? [beside(-1), beside(1)] : [beside(1), beside(-1)];
  return [over, ...free].find(({ box: b }) => b.x0 >= 0 && b.y0 >= 0 && b.x1 <= view.w && b.y1 <= view.h && !taken.some((t) => meets(t, b))) ?? null;
}

/** Its key on an amber plate, bobbing towards the unit. */
export function drawRideMarker(ctx: CanvasRenderingContext2D, dpr: number, at: RideMarkerPlace, key: string, nowMs: number): void {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const half = rideMarkerHalf(ctx, key);
  const bob = Math.sin(nowMs / 260) * MARKER_BOB;
  const x = at.x + (at.side === 'over' ? 0 : bob);
  const y = at.y + (at.side === 'over' ? bob : 0);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.beginPath();
  ctx.moveTo(x - half + 6, y - 15);
  ctx.lineTo(x + half, y - 15);
  if (at.side === 'left') {
    ctx.lineTo(x + half - 2, y - 7);
    ctx.lineTo(x + half + MARKER_TIP, y);
    ctx.lineTo(x + half - 4, y + 7);
  }
  ctx.lineTo(x + half - 6, y + 14);
  if (at.side === 'over') {
    ctx.lineTo(x + 7, y + 14);
    ctx.lineTo(x, y + 14 + MARKER_TIP);
    ctx.lineTo(x - 7, y + 14);
  }
  ctx.lineTo(x - half, y + 14);
  if (at.side === 'right') {
    ctx.lineTo(x - half + 2, y + 7);
    ctx.lineTo(x - half - MARKER_TIP, y);
    ctx.lineTo(x - half + 4, y - 7);
  }
  ctx.closePath();
  ctx.lineWidth = 4;
  ctx.strokeStyle = SHADOW;
  ctx.stroke();
  ctx.fillStyle = CTA;
  ctx.fill();
  ctx.fillStyle = DARK;
  ctx.fillText(key, x, y + 1);
  ctx.restore();
}

/** What a gamepad points at over the battlefield: the middle of the free screen. */
export function drawPadCursor(ctx: CanvasRenderingContext2D, dpr: number, x: number, y: number): void {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.beginPath();
  ctx.arc(x, y, 15, 0, Math.PI * 2);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    ctx.moveTo(x + dx * 10, y + dy * 10);
    ctx.lineTo(x + dx * 22, y + dy * 22);
  }
  for (const [width, colour] of [[5, SHADOW], [2.5, INK]] as const) {
    ctx.lineWidth = width;
    ctx.strokeStyle = colour;
    ctx.stroke();
  }
  ctx.fillStyle = INK;
  ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
  ctx.restore();
}

/** What the panel remembers of the ridden unit: the hull before the last blow, and when its ability came back. */
interface Felt {
  id: EntityId;
  hull: number;
  waited: boolean;
  readyMs: number;
  atMs: number;
}
const feelings = new WeakMap<Pilot, Felt>();
/** Share of the hull that the pale part loses in a second. */
const EBB = 0.45;
const FLASH_MS = 700;

function feel({ pilot, nowMs, reducedMotion }: DriveHudInput, unit: Entity): Felt {
  const share = unit.hp / unit.maxHp;
  let f = feelings.get(pilot);
  if (!f || f.id !== unit.id) feelings.set(pilot, (f = { id: unit.id, hull: share, waited: false, readyMs: -Infinity, atMs: nowMs }));
  f.hull = reducedMotion ? share : Math.max(share, f.hull - (EBB * Math.max(0, nowMs - f.atMs)) / 1000);
  f.atMs = nowMs;
  const a = pilot.ability();
  const waits = !!a && a.wait > 0;
  if (f.waited && !waits) f.readyMs = nowMs;
  f.waited = waits;
  return f;
}

function drawTarget({ ctx, w, h, sim, pilot, colorOf }: DriveHudInput): void {
  const e = pilot.sighted.entity;
  if (!e) return;
  const name = (e.kind === 'structure' ? structureName(sim, e) : sim.getUnitDef(e)?.name) ?? e.typeId;
  const y = h / 2 - 66;
  const width = 136;
  const x = w / 2 - width / 2;
  text(ctx, name.toUpperCase(), w / 2, y, INK, 19);
  ctx.fillStyle = SHADOW;
  ctx.fillRect(x - 11, y + 11, width + 15, 11);
  meter(ctx, x, y + 13, width, 7, e.hp / e.maxHp, HOSTILE);
  const guards = e.kind === 'unit' ? sim.getUnitDef(e)?.guards : undefined;
  if (guards) lamps(ctx, x + width + 12, y + 16.5, guards, e, sim.tick, 9, HOSTILE);
  // Whose it is.
  ctx.fillStyle = colorOf(e.ownerId);
  ctx.fillRect(x - 9, y + 13, 5, 7);
}

/** One square for each charge of active protection, filled while it is there; the empty ones fill as they come back. Returns the width. */
function lamps(ctx: CanvasRenderingContext2D, x: number, y: number, guards: Protection, e: Entity, tick: number, size: number, color: string): number {
  const left = chargesLeft(e, guards, tick);
  const back = 1 - refillLeft(e, guards, tick) / guards.refillTicks;
  for (let i = 0; i < guards.charges; i++) {
    const at = x + i * (size + 5);
    ctx.fillStyle = SHADOW;
    ctx.fillRect(at - 3, y - size / 2 - 3, size + 6, size + 6);
    ctx.fillStyle = i < left ? color : DIM;
    const tall = i < left ? size : size * back;
    ctx.fillRect(at, y + size / 2 - tall, size, tall);
    ctx.strokeStyle = i < left ? color : DIM;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(at, y - size / 2, size, size);
  }
  return guards.charges * (size + 5) - 5;
}

const PLACE_PX = 17;
/** The strip from its top: the middle of the letters, the foot of the scale, the middle of the names; and the size of the letters. */
const STRIP = { small: { letters: 9, scale: 21, names: 36, main: 17, between: 15 }, wide: { letters: 11, scale: 30, names: 45, main: 21, between: 16 } } as const;

function drawCompass({ ctx, w, h, touch, sim, pilot, marks }: DriveHudInput): void {
  const small = w < 1024;
  const { x0, width, y } = compassPlace(w, h, touch, !!sim.config.theatre);
  const at = small ? STRIP.small : STRIP.wide;
  const cx = x0 + width / 2;
  const foot = y + at.scale;
  const heading = bearingOf(pilot.lookYaw);
  const spot = (bearing: number) => markAt(bearing, heading, x0, width);
  ctx.fillStyle = PLATE;
  ctx.fillRect(x0 - STRIP_END, y, width + 2 * STRIP_END, stripHeight(w));
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y, width, stripHeight(w));
  ctx.clip();
  ctx.strokeStyle = DIM;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let b = 0; b < 360; b += 5) {
    const x = spot(b);
    if (x === null) continue;
    ctx.moveTo(x, foot);
    ctx.lineTo(x, foot - (b % 15 === 0 ? 8 : 4) * (small ? 0.6 : 1));
  }
  ctx.stroke();
  for (const [b, label] of POINTS) {
    const x = spot(b);
    if (x === null) continue;
    // Gone before the end of the strip cuts it.
    ctx.globalAlpha = Math.max(0, Math.min(1, (width / 2 - Math.abs(x - cx) - 8) / 18));
    text(ctx, label, x, y + at.letters, b % 90 === 0 ? INK : DIM, b % 90 === 0 ? at.main : at.between, 'center', b % 90 === 0 ? 'label' : 'fact');
  }
  ctx.globalAlpha = 1;
  setFont(ctx, 'label', PLACE_PX);
  const names = placeNames(marks, heading, x0, width, (s) => ctx.measureText(s).width);
  for (const m of marks) {
    const x = spot(m.bearing);
    if (x === null || yields(m, x, names)) continue;
    ctx.fillStyle = m.color;
    // An enemy in sight has no name: a stroke on the scale, so that the name of a place is never read under it.
    if (!m.label) {
      ctx.fillRect(x - 1.5, foot - 8, 3, 8);
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(x, foot + 1);
    ctx.lineTo(x - 5, foot + 8);
    ctx.lineTo(x + 5, foot + 8);
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = BONE;
  ctx.fillRect(cx - 1, foot - (small ? 7 : 12), 2, small ? 7 : 12);
  drawPlaces(ctx, names, y + at.names);
}

/** Names under the scale, with an arrow the way to turn for what lies off it. */
function drawPlaces(ctx: CanvasRenderingContext2D, names: readonly PlacedName[], y: number): void {
  for (const { mark, text: name, left, right, side } of names) {
    if (!side) {
      text(ctx, name, (left + right) / 2, y, mark.color, PLACE_PX);
      continue;
    }
    const from = side === 'left' ? left : right;
    const d = side === 'left' ? 1 : -1;
    ctx.fillStyle = mark.color;
    ctx.beginPath();
    ctx.moveTo(from, y);
    ctx.lineTo(from + 8 * d, y - 5);
    ctx.lineTo(from + 8 * d, y + 5);
    ctx.fill();
    text(ctx, name, from + 13 * d, y, mark.color, PLACE_PX, side);
  }
}

/** Held against a wall, or about to be stopped by water or rock: the way round it. */
function drawBlocked({ ctx, w, h, touch, pilot, nowMs, reducedMotion }: DriveHudInput): void {
  const side = pilot.blocked ?? pilot.barred?.side;
  if (side === undefined) return;
  const what = pilot.blocked !== null ? 'BLOCKED' : pilot.barred?.by === 'water' ? 'WATER AHEAD' : 'ROCK AHEAD';
  const y = touch && h > w ? h / 2 - 104 : h / 2 + 96;
  if (side === 0) return text(ctx, `${what}: ${pilot.blocked !== null ? 'BACK UP' : 'TURN'}`, w / 2, y, WARN, 24);
  const words = `${what}: GO ${side < 0 ? 'LEFT' : 'RIGHT'}`;
  text(ctx, words, w / 2, y, WARN, 24);
  const x = w / 2 + side * (ctx.measureText(words).width / 2 + 16 + (reducedMotion ? 0 : 6 * Math.sin(nowMs / 130)));
  line(ctx, WARN, 3, () => {
    ctx.moveTo(x - 7 * side, y - 8);
    ctx.lineTo(x + 3 * side, y);
    ctx.lineTo(x - 7 * side, y + 8);
  });
}

/** Held sideways, a phone has the round map beside it. */
const panelOf = (w: number, h: number) => (w < 640 ? { x: w - 178, width: 170 } : h < 500 ? { x: w - 224, width: 216 } : { x: w - 276, width: 260 });
const VITALS_H = 66;
/** On a touch screen the panel is at the top, under the view buttons. */
const vitalsTop = (w: number, h: number, touch: boolean) => (touch ? 66 + compassRow(w, h) : h - VITALS_H - 16);
const ABILITY_H = 42;

/** Where this HUD writes, for whoever else would write over the battlefield. */
export function driveBoxes(w: number, h: number, touch: boolean): Box[] {
  const { x, width } = panelOf(w, h);
  const map = tacMapPlace(w, h, touch);
  const top0 = vitalsTop(w, h, touch);
  const [top, bottom] = touch ? [top0, top0 + VITALS_H] : [h - VITALS_H - ABILITY_H - 20, h];
  return [
    { x0: 0, y0: 0, x1: w, y1: compassPlace(w, h, touch, false).y + stripHeight(w) },
    { x0: x, y0: top, x1: x + width, y1: bottom },
    touch ? tacMapBox(w, h) : { x0: map.x - map.r, y0: map.y - map.r, x1: map.x + map.r, y1: map.y + map.r },
    // The crosshair, the name over it and the range beside it.
    { x0: w / 2 - 120, y0: h / 2 - 84, x1: w / 2 + 120, y1: h / 2 + 70 },
  ];
}

const HULL_COLOR = { healthy: READY, damaged: WARN, critical: HOSTILE } as const;
/** As on the bars over the units. */
export const hullColor = (share: number) => HULL_COLOR[hpCondition(share)];

/** A charge of active protection beside the hull, and how long the panel says that one was used. */
const LAMP_PX = 12;
const SAVED_MS = 2600;

/** Whose hull it is, how much of it is left in large figures, and what is happening to it. */
function drawVitals({ ctx, h, w, touch, pilot, nowMs }: DriveHudInput, unit: Entity, sim: Simulation, felt: Felt): void {
  const def = sim.getUnitDef(unit);
  const { x, width } = panelOf(w, h);
  const y = vitalsTop(w, h, touch);
  const share = Math.max(0, unit.hp / unit.maxHp);
  const color = hullColor(share);
  plate(ctx, x, y, width, VITALS_H, color);
  const [left, right] = [x + PLATE_LEFT, x + width - PLATE_RIGHT];
  const hp = Math.ceil(unit.hp);
  const guards = def?.guards;
  const { texts, tone } = seatNote(unit, sim, pilot, nowMs);
  const plan = platePlan(width, { hp, maxHp: unit.maxHp }, (def ? [def.name, shortName(def)] : [unit.typeId]).map((s) => s.toUpperCase()), texts, (s, px, face) => {
    if (face === 'figure') return figureWidth(ctx, s, px);
    setFont(ctx, face, px);
    return ctx.measureText(s).width;
  });
  text(ctx, plan.name.text, left, y + 14, INK, plan.name.px, 'left');
  figure(ctx, `${hp}`, left, y + 35, color === READY ? INK : color, plan.figurePx);
  if (plan.max) text(ctx, plan.max.text, x + plan.max.x, y + 38, DIM, plan.max.px, 'left', 'fact');
  if (plan.note) text(ctx, plan.note.text, right, y + 36, tone, plan.note.px, 'right');
  const beside = guards ? guards.charges * (LAMP_PX + 5) + 7 : 0;
  meter(ctx, left - 4, y + VITALS_H - 18, width - 36 - beside, 10, share, color, felt.hull);
  if (guards) lamps(ctx, left - 4 + width - 36 - beside + 12, y + VITALS_H - 13, guards, unit, sim.tick, LAMP_PX, READY);
}

/** What is happening to the unit, in one colour and in wordings from long to short; its kills when nothing is. */
function seatNote(unit: Entity, sim: Simulation, pilot: Pilot, nowMs: number): { texts: readonly string[]; tone: string } {
  const def = sim.getUnitDef(unit);
  const saved = nowMs - pilot.gunnery.savedMs;
  if (def?.guards && saved >= 0 && saved < SAVED_MS) {
    const left = chargesLeft(unit, def.guards, sim.tick);
    return left ? { texts: [`ROCKET STOPPED, ${left} LEFT`, `STOPPED, ${left} LEFT`], tone: READY } : { texts: ['STOPPED, NONE LEFT', 'NONE LEFT'], tone: HOSTILE };
  }
  const mends = sim.config.bigFights ? mendsIn(unit, sim.tick) : null;
  const ranged = unit.drive?.ranged ?? 0;
  if (ranged > 0 && (mends === null || sim.tick - unit.lastHitTick <= FINAL_RULES.ranging.underFireTicks)) {
    const share = Math.floor((ranged * 100) / FINAL_RULES.ranging.fullTicks);
    return { texts: [`THEY RANGE IN ${share}%`, `RANGED ${share}%`], tone: HOSTILE };
  }
  if (mends !== null) return mends > 0 ? { texts: [`MENDS IN ${Math.ceil(mends / sim.config.tickRateHz)}`], tone: WARN } : { texts: ['MENDING'], tone: READY };
  if (unit.drive?.road) return { texts: [def?.category === 'infantry' ? 'FASTER ON ROAD' : 'ROAD SPEED', 'ON ROAD'], tone: READY };
  return { texts: def?.weapon ? [recordText(unit)] : [], tone: unit.kills ? CTA : DIM };
}

/** The unit's ability over its hull: ready, working (time left) or on its way back. */
function drawAbility({ ctx, w, h, pilot, pad, nowMs }: DriveHudInput, felt: Felt): void {
  const a = pilot.ability();
  if (!a) return;
  const { x, width } = panelOf(w, h);
  const y = h - VITALS_H - 16 - ABILITY_H - 4;
  const on = a.left > 0;
  const color = on ? CTA : a.wait > 0 ? DIM : READY;
  const share = on ? (a.left * TICK_RATE_HZ) / a.def.durationTicks : 1 - (a.wait * TICK_RATE_HZ) / a.def.cooldownTicks;
  plate(ctx, x, y, width, ABILITY_H, on ? CTA : undefined);
  const since = nowMs - felt.readyMs;
  if (since < FLASH_MS) {
    ctx.globalAlpha = 0.85 * (1 - since / FLASH_MS);
    plate(ctx, x, y, width, ABILITY_H, undefined, READY);
    ctx.globalAlpha = 1;
  }
  const cap = key(ctx, pad ? PAD.ability.name : 'Q', x + 22, y + 17, color);
  text(ctx, a.def.name.toUpperCase(), x + 30 + cap, y + 18, a.wait > 0 && !on ? DIM : INK, 19, 'left');
  if (on || a.wait > 0) figure(ctx, on ? a.left.toFixed(1) : `${Math.ceil(a.wait)}`, x + width - 16, y + 18, color, 21, 'right');
  else text(ctx, 'READY', x + width - 16, y + 18, READY, 19, 'right');
  if (on || a.wait > 0) meter(ctx, x + 20, y + ABILITY_H - 10, width - 36, 5, share, color);
}

const HINT_PX = 17;
/** The round map and the hull panel stand to both sides. */
const HINTS_CLEAR = 620;

/** The keys the player has yet to learn; each fades once it has been used, and the line with the last. */
function drawKeys({ ctx, w, h, sim, pilot, mayDrive, nextName, course, deed, pad, lessons, nowMs }: DriveHudInput, unit: Entity): void {
  const weapon = sim.getUnitDef(unit)?.weapon;
  const armed = !!weapon;
  const shoot = weapon?.sends ? 'launch' : 'fire';
  const k = pad
    ? { drive: 'Left stick', look: 'Right stick', fire: `aim, ${PAD.fire.name} to ${shoot}`, sight: PAD.sight.name, ability: PAD.ability.name, view: PAD.view.name, course: PAD.course.name, next: PAD.next.name, out: PAD.command.name, deploy: PAD.deploy.name, unload: PAD.deploy.name }
    : { drive: 'WASD', look: 'Mouse', fire: `aim, click to ${shoot}`, sight: 'Right button', ability: 'Q', view: 'V', course: 'R', next: 'E', out: 'Esc', deploy: 'F', unload: 'U' };
  const ability = mayDrive ? pilot.ability() : null;
  const way = wayOf(sim.getUnitDef(unit));
  const all: (readonly [Lesson, string, string] | null)[] = [
    mayDrive ? ['drive', k.drive, way.go] : null,
    mayDrive ? (armed ? ['fire', k.look, k.fire] : ['drive', k.look, 'look']) : null,
    mayDrive && armed ? ['sight', k.sight, 'sight'] : null,
    ability ? ['ability', k.ability, ability.def.hint] : null,
    ['view', k.view, pilot.mode === 'third' ? 'first person' : 'third person'],
    deed ? [deed.what, k[deed.what], deed.what === 'unload' ? `unload ${deed.count}` : 'deploy'] : null,
    mayDrive && course ? ['course', k.course, course.on ? way.take : `${way.go} to ${course.label}`] : null,
    nextName ? ['next', k.next, `next: ${nextName}`] : null,
    ['command', k.out, 'command'],
  ];
  const gap = 20;
  const keys = all.flatMap((e) => {
    const alpha = e ? lessons.shown(e[0], pad, nowMs) : 0;
    if (!e || alpha <= 0) return [];
    const cap = keyWidth(ctx, e[1]);
    setFont(ctx, 'fact', HINT_PX);
    return [{ name: e[1], does: e[2], alpha, cap, wide: cap + 6 + ctx.measureText(e[2]).width + gap }];
  });
  const room = () => keys.reduce((a, e) => a + e.wide, -gap);
  // The view buttons at the top show their own keys, so those go first; how to shoot goes last.
  for (const known of [k.view, k.out, k.sight, k.look]) {
    if (room() <= w - HINTS_CLEAR) break;
    const i = keys.findIndex((e) => e.name === known);
    if (i >= 0) keys.splice(i, 1);
  }
  const total = room();
  if (!keys.length || total > w - HINTS_CLEAR) return;
  let x = w / 2 - total / 2;
  const y = h - 26;
  ctx.globalAlpha = Math.max(...keys.map((e) => e.alpha));
  shadeBand(ctx, x - total * 0.2, y - 16, total * 1.4, 32);
  for (const e of keys) {
    ctx.globalAlpha = e.alpha;
    key(ctx, e.name, x, y);
    text(ctx, e.does, x + e.cap + 6, y + 1, INK, HINT_PX, 'left', 'fact');
    x += e.wide;
  }
  ctx.globalAlpha = 1;
}
