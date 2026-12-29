/**
 * What the pilot of an FPV drone sees over his picture: at the team what a launch goes at, in flight the target's box, where the drone
 * flies, distance and time, battery and signal, and what the button does; when it is over, the one line that says why.
 * Drawn on the battle's canvas like driveHud.ts. Nothing in it flickers: what warns is steady, and the noise only drifts.
 */

import type { BattleView } from '../game3d/BattleView';
import type { Simulation } from '@/engine';
import { forecastWords } from './droneDesk';
import type { DronePilot } from './dronePilot';
import { PAD } from './gamepad';
import { CTA, DIM, HOSTILE, INK, READY, WARN, figure, key, keyWidth, line, meter, plate, setFont, shadeBand, text } from './hudInk';

export interface GogglesInput {
  ctx: CanvasRenderingContext2D;
  dpr: number;
  scale: number;
  /** In units of `scale`, as is everything that markAt and pxPerTile give. */
  w: number;
  h: number;
  sim: Simulation;
  sortie: DronePilot;
  battle: BattleView;
  markAt(x: number, z: number, up: number, out: { x: number; y: number }): boolean;
  pxPerTile(x: number, z: number): number;
  touch: boolean;
  pad: boolean;
  nowMs: number;
  reducedMotion: boolean;
  /** The own base is under attack: one line and the key that goes there. */
  alarm: boolean;
}

/** Where everything stands; the browser tests hold it against the buttons. */
export interface GogglesPlan {
  /** Battery, name of the trouble and signal, in one row. */
  top: number;
  half: number;
  /** The word of the button, where there is no button to touch. */
  prompt: number;
  keys: number;
  small: boolean;
}

export function gogglesPlan(w: number, h: number): GogglesPlan {
  const small = w < 640 || h < 480;
  return { top: small ? 30 : 40, half: Math.min(150, w * 0.3), prompt: h * 0.78, keys: h - 28, small };
}

/** The mark of where it flies is a point so many tiles ahead, at the height of the eye. */
const AHEAD = 9;
/** How dense the noise is for each stage of the signal, and how fast it drifts (px per second). */
const NOISE = [0, 0.1, 0.24, 0.42] as const;
const DRIFT = 26;
const SPECK = 160;

const mark = { x: 0, y: 0 };

/** At the team, over the ride's own picture: what a launch goes at, and the button. */
export function drawLaunch(inp: GogglesInput): void {
  const { ctx, w, h, sortie: s, touch } = inp;
  begin(inp);
  const { word, ready } = s.button;
  const { target } = s;
  if (target && s.aimAt()) {
    const { mid } = s;
    const front = inp.markAt(mid.x, mid.z, mid.y - inp.battle.heightAt(mid.x, mid.z), mark);
    if (front && inside(inp, mark.x, mark.y)) box(inp, target, mark.x, mark.y, ready ? CTA : DIM);
  }
  const plan = gogglesPlan(w, h);
  // Asked of the simulation: true as things stand.
  const words = ready && s.forecast ? forecastWords(s.forecast) : null;
  if (!touch) prompt(inp, plan, word, ready, words);
  else if (words) label(ctx, words.text, w / 2, h * 0.62, words.color, 17);
  ctx.restore();
}

/** In flight, in the torn picture, and from above. */
export function drawGoggles(inp: GogglesInput): void {
  const { ctx, w, h, sortie: s } = inp;
  begin(inp);
  ctx.clearRect(0, 0, w, h);
  const plan = gogglesPlan(w, h);
  if (s.phase === 'above') {
    above(inp, plan);
    alarm(inp, Math.max(plan.top + 34, h * 0.2) + 50);
    ctx.restore();
    return;
  }
  if (!inp.reducedMotion) snow(inp, s.phase === 'static' ? s.tear() * 0.9 : NOISE[s.noise]);
  if (s.phase === 'flight') {
    rim(inp);
    aim(inp, course(inp));
    instruments(inp, plan);
    if (!inp.touch) prompt(inp, plan, s.button.word, s.open || s.committed, null);
    if (!inp.touch) keys(inp, plan);
    alarm(inp, plan.top + 64);
  }
  ctx.restore();
}

function begin({ ctx, dpr, scale }: GogglesInput): void {
  ctx.save();
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
  ctx.textBaseline = 'middle';
  ctx.lineCap = ctx.lineJoin = 'round';
}

const inside = ({ w, h }: GogglesInput, x: number, y: number) => x > 34 && x < w - 34 && y > 40 && y < h - 40;

function label(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, color: string, px: number): void {
  setFont(ctx, 'label', px);
  const w = ctx.measureText(s).width;
  shadeBand(ctx, x - w * 0.7 - 20, y - px * 0.85, w * 1.4 + 40, px * 1.7);
  text(ctx, s, x, y + 1, color, px);
}

/** The corners of the goggles. */
function rim({ ctx, w, h }: GogglesInput): void {
  const [m, l] = [16, Math.min(w, h) * 0.07];
  ctx.globalAlpha = 0.7;
  line(ctx, DIM, 1.5, () => {
    for (const [x, y, sx, sy] of [[m, m, 1, 1], [w - m, m, -1, 1], [m, h - m, 1, -1], [w - m, h - m, -1, -1]]) {
      ctx.moveTo(x + sx * l, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + sy * l);
    }
  });
  ctx.globalAlpha = 1;
}

/** Where the drone flies: not the middle of the picture, as the camera looks down past the horizon. */
function course(inp: GogglesInput): { x: number; y: number } | null {
  const { ctx, battle, sortie: s } = inp;
  const { fpv } = s;
  const eye = battle.world.camera.position;
  const [x, z] = [fpv.x + Math.cos(fpv.lookYaw) * AHEAD, fpv.z + Math.sin(fpv.lookYaw) * AHEAD];
  if (s.committed || !inp.markAt(x, z, eye.y - battle.heightAt(x, z), mark)) return null;
  const { x: mx, y: my } = mark;
  line(ctx, INK, 2, () => {
    ctx.moveTo(mx + 6, my);
    ctx.arc(mx, my, 6, 0, Math.PI * 2);
    ctx.moveTo(mx - 24, my);
    ctx.lineTo(mx - 9, my);
    ctx.moveTo(mx + 9, my);
    ctx.lineTo(mx + 24, my);
    ctx.moveTo(mx, my - 9);
    ctx.lineTo(mx, my - 16);
  });
  return { x: mx, y: my };
}

function nameOf(sim: Simulation, t: NonNullable<DronePilot['target']>): string {
  return (t.kind === 'unit' ? sim.getUnitDef(t)?.name : sim.getStructureDef(t)?.name) ?? 'Target';
}

/** The box, as large as the unit is drawn, with its name over it and distance, time and side under it. */
function box(inp: GogglesInput, t: NonNullable<DronePilot['target']>, x: number, y: number, color: string, flies: { x: number; y: number } | null = null): { top: number; bottom: number } {
  const { ctx, w, h, battle, sortie: s, sim } = inp;
  const px = inp.pxPerTile(s.mid.x, s.mid.z);
  const size = t.kind === 'unit' ? battle.unitSize(t) : null;
  const most = Math.min(w, h) * 0.36;
  const wide = Math.max(17, Math.min(most, (size?.radius ?? Math.max(t.tileW, t.tileH) * 0.5) * px * 1.05));
  const high = Math.max(14, Math.min(most * 0.8, (size?.height ?? battle.roofOf(t.typeId)) * px * 0.65));
  const c = Math.min(wide, high) * 0.55;
  line(ctx, color, s.locked ? 3 : 2, () => {
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      ctx.moveTo(x + sx * wide, y + sy * (high - c));
      ctx.lineTo(x + sx * wide, y + sy * high);
      ctx.lineTo(x + sx * (wide - c), y + sy * high);
    }
  });
  let top = Math.max(gogglesPlan(w, h).top + 34, y - high - 15);
  // Not over the mark of where it flies, which is as high as a target far away.
  if (flies && Math.abs(flies.x - x) < 70 && Math.abs(flies.y - top) < 20) top = flies.y - 28;
  text(ctx, nameOf(sim, t).toUpperCase(), Math.max(80, Math.min(w - 80, x)), top, color === DIM ? DIM : INK, 17);
  return { top, bottom: y + high };
}

/** From one line under the box to the next. */
const STEP = 20;
const SIDE = { front: 'FRONT', flank: 'SIDE', rear: 'REAR' } as const;

function aim(inp: GogglesInput, flies: { x: number; y: number } | null): void {
  const { ctx, w, h, sortie: s, battle } = inp;
  const { target, mid } = s;
  const at = target ? { x: mid.x, z: mid.z, up: mid.y - battle.heightAt(mid.x, mid.z) } : s.lastSeen && { ...s.lastSeen, up: 0.25 };
  if (!at) return;
  const front = inp.markAt(at.x, at.z, at.up, mark);
  const color = s.open || s.committed ? CTA : s.locked ? HOSTILE : INK;
  const { x, y } = mark;
  if (!front || !inside(inp, x, y)) return arrow(inp, target ? HOSTILE : DIM);
  if (!target) {
    ctx.setLineDash([5, 5]);
    line(ctx, DIM, 2, () => ctx.rect(x - 18, y - 14, 36, 28));
    ctx.setLineDash([]);
    text(ctx, 'OUT OF SIGHT', x, y - 28, DIM, 17);
    return;
  }
  const b = box(inp, target, x, y, color, flies);
  const mx = Math.max(70, Math.min(w - 70, x));
  // Seconds while they count, tiles until then. Under the box, or over it where the word of the button stands.
  const lines: (readonly [string, string, number])[] = [];
  if (s.to < 9.95) lines.push([`${s.to.toFixed(1)} s`, color, 22]);
  if (s.tiles >= 1.5) lines.push([`${Math.round(s.tiles)} TILES`, DIM, 15]);
  if (s.side && s.to < 3.5) lines.push([SIDE[s.side], s.side === 'rear' ? READY : s.side === 'flank' ? INK : DIM, 16]);
  const tall = lines.length * STEP;
  const free = inp.touch || Math.abs(mx - w / 2) > 170 ? h - 8 : gogglesPlan(w, h).prompt - 24;
  let ly = b.bottom + 8 + tall > free ? b.top - 14 - tall + STEP / 2 : b.bottom + 18;
  for (const [words, tone, px] of lines) {
    if (px === 22) figure(ctx, words, mx, ly, tone, px, 'center');
    else text(ctx, words, mx, ly, tone, px);
    ly += STEP;
  }
}

/** At the rim, on the side to turn to. */
function arrow({ ctx, w, h, sortie: s }: GogglesInput, color: string): void {
  const side = s.aside < 0 ? -1 : 1;
  const [x, y] = [side < 0 ? 40 : w - 40, h * 0.42];
  line(ctx, color, 4, () => {
    ctx.moveTo(x - side * 8, y - 15);
    ctx.lineTo(x + side * 8, y);
    ctx.lineTo(x - side * 8, y + 15);
  });
  figure(ctx, `${Math.round(s.tiles)}`, x, y + 32, color, 19, 'center');
  text(ctx, 'TARGET', x - side * 6, y - 32, color, 15);
}

const TROUBLE = { jammed: 'JAMMED', far: 'TOO FAR', crew: 'TEAM LOST' } as const;

/** Battery left of the middle, signal right of it, and between them the one word for trouble. */
function instruments({ ctx, w, sortie: s }: GogglesInput, plan: GogglesPlan): void {
  const { top: y, half } = plan;
  const left = s.battery();
  const low = left < 0.25;
  const x = w / 2;
  shadeBand(ctx, x - half * 1.5, y - 17, half * 3, 34);
  text(ctx, low ? 'BATTERY LOW' : 'BATTERY', x - half, y - 9, low ? WARN : DIM, 13, 'left');
  meter(ctx, x - half, y + 1, half * 0.62, 9, left, low ? WARN : READY);
  text(ctx, 'SIGNAL', x + half, y - 9, s.noise ? WARN : DIM, 13, 'right');
  const bars = s.trouble === null && !s.noise ? 4 : 4 - s.noise;
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i < bars ? (bars < 3 ? HOSTILE : READY) : 'rgba(207, 214, 221, 0.22)';
    ctx.fillRect(x + half - 38 + i * 10, y + 9 - i * 3, 7, 3 + i * 3);
  }
  if (s.trouble) label(ctx, TROUBLE[s.trouble], x, y + 30, HOSTILE, 22);
}

/** What the button does, with its key, for those who have no button on the screen. */
function prompt(inp: GogglesInput, plan: GogglesPlan, word: string, ready: boolean, more: { text: string; color: string } | null): void {
  const { ctx, w, pad } = inp;
  const y = plan.prompt;
  const px = ready ? 28 : 20;
  setFont(ctx, 'label', px);
  const wide = ctx.measureText(word).width;
  const live = ready && word !== 'LOCKED IN';
  const cap = live ? (pad ? PAD.fire.name : 'CLICK') : '';
  const capW = live ? keyWidth(ctx, cap) + 10 : 0;
  const x = w / 2 - (wide + capW) / 2;
  if (ready) plate(ctx, x - 24, y - 22, wide + capW + 48, 44, CTA);
  else shadeBand(ctx, x - wide * 0.4 - 20, y - 17, wide * 1.8 + 40, 34);
  if (live) key(ctx, cap, x, y, CTA);
  text(ctx, word, x + capW, y + 1, ready ? CTA : DIM, px, 'left');
  if (more) label(ctx, more.text, w / 2, y + 40, more.color, 17);
}

function keys({ ctx, sortie: s, pad, w }: GogglesInput, plan: GogglesPlan): void {
  const wait = s.boostWait();
  const all: [string, string, string][] = [];
  if (wait !== null && !s.committed) all.push([pad ? PAD.ability.name : 'Q', s.boostLeft() > 0 ? 'BOOST ON' : wait > 0 ? `BOOST ${Math.ceil(wait)}` : 'BOOST', s.boostLeft() > 0 ? CTA : wait > 0 ? DIM : READY]);
  all.push([pad ? PAD.command.name : 'ESC', 'LET IT FLY ON', DIM]);
  row(ctx, all, w / 2, plan.keys);
}

/** News from home. On a touch screen it is a button (TouchDrone). */
function alarm({ ctx, w, pad, touch, alarm: on }: GogglesInput, y: number): void {
  if (!on || touch) return;
  const words = 'BASE UNDER ATTACK';
  const cap = pad ? PAD.alert.name : 'G';
  setFont(ctx, 'label', 18);
  const wide = ctx.measureText(words).width + keyWidth(ctx, cap) + 9;
  plate(ctx, w / 2 - wide / 2 - 16, y - 17, wide + 32, 34, HOSTILE);
  text(ctx, words, w / 2 - wide / 2 + key(ctx, cap, w / 2 - wide / 2, y, HOSTILE) + 9, y + 1, INK, 18, 'left');
}

function row(ctx: CanvasRenderingContext2D, all: readonly (readonly [string, string, string])[], x: number, y: number): void {
  const wide = all.map(([k, s]) => {
    const cap = keyWidth(ctx, k);
    setFont(ctx, 'label', 17);
    return cap + 7 + ctx.measureText(s).width;
  });
  const total = wide.reduce((a, b) => a + b + 26, -26);
  shadeBand(ctx, x - total * 0.7, y - 16, total * 1.4, 32);
  let at = x - total / 2;
  all.forEach(([k, s, color], i) => {
    const cap = key(ctx, k, at, y, color);
    text(ctx, s, at + cap + 7, y + 1, color === DIM ? INK : color, 17, 'left');
    at += wide[i] + 26;
  });
}

/** From above: why it is over, and what the button does next. */
function above(inp: GogglesInput, plan: GogglesPlan): void {
  const { ctx, w, h, sortie: s } = inp;
  if (s.line) {
    let px = plan.small ? 22 : 28;
    setFont(ctx, 'label', px);
    while (px > 15 && ctx.measureText(s.line).width > w - 60) setFont(ctx, 'label', --px);
    const wide = ctx.measureText(s.line).width;
    const y = Math.max(plan.top + 34, h * 0.2);
    plate(ctx, w / 2 - wide / 2 - 24, y - 22, wide + 48, 44, s.end?.why === 'hit' ? READY : WARN);
    text(ctx, s.line, w / 2 + 2, y + 1, INK, px);
  }
  if (inp.touch) return;
  const { word, ready } = s.button;
  prompt(inp, plan, word, ready, null);
  row(ctx, [[inp.pad ? PAD.command.name : 'ESC', 'COMMAND', DIM]], w / 2, plan.keys);
}

let specks: HTMLCanvasElement | null = null;

/** Two sheets of grain that slide over each other: it never blinks. */
function snow({ ctx, w, h, nowMs }: GogglesInput, dense: number): void {
  if (dense <= 0) return;
  if (!specks) {
    specks = document.createElement('canvas');
    specks.width = specks.height = SPECK;
    const c = specks.getContext('2d')!;
    const img = c.createImageData(SPECK, SPECK);
    for (let i = 0; i < img.data.length; i += 4) {
      // Grain is only seen: any row of numbers does.
      const v = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 40 + v * 200;
      img.data[i + 3] = v > 0.45 ? 255 : 90;
    }
    c.putImageData(img, 0, 0);
  }
  const t = (nowMs / 1000) * DRIFT;
  const paint = ctx.createPattern(specks, 'repeat')!;
  ctx.fillStyle = paint;
  for (const [k, vx, vy] of [[1, 1, -0.6], [1.7, -0.7, 0.9]]) {
    ctx.save();
    ctx.globalAlpha = dense * 0.6;
    ctx.translate(-SPECK * k + ((t * vx) % (SPECK * k)), -SPECK * k + ((t * vy) % (SPECK * k)));
    ctx.scale(k, k);
    ctx.fillRect(0, 0, w / k + SPECK * 3, h / k + SPECK * 3);
    ctx.restore();
  }
  // Torn lines wander down the picture.
  ctx.globalAlpha = Math.min(0.55, dense);
  ctx.fillStyle = 'rgba(8, 11, 14, 0.8)';
  for (let i = 0; i < 4; i++) ctx.fillRect(0, (h * (i / 4) + t * (1 + i * 0.35)) % h, w, 3 + i * 3);
  ctx.globalAlpha = 1;
}

