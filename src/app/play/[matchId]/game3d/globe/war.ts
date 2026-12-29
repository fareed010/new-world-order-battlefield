/**
 * The war as it looks from orbit: whose ground is whose, lights in the bases, armies gathered into marks,
 * gunfire, rockets and strikes, and the names of countries and seas. It reads only the Frame's fogged lists
 * and events, and shows frontiers on explored ground alone, as the command view does.
 */

import { Color, DataTexture, NearestFilter, RedFormat, Vector3, type Object3D } from 'three';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import type { EntityId, PlayerId } from '@/shared/types';
import { HudBoxes } from '../hudBoxes';
import type { Frame, GlobeMark, ShotFx, StrikeFx } from '../contract';
import { UNKNOWN_CODE, basesOf, chartClaims, muster, rankOf, type Arm, type Army, type Base, type Muster } from './armies';
import { CrisisMap, type Letter } from './crisis';
import { FlagPlaces, type Box } from './flags';
import { Glows } from './glows';
import { besideMark, clear, loadNames, type PlaceName } from './names';
import { newSpot, type Projector, type Spot } from './project';

/** Nations a match can hold (size of the shader's tint table is one more). */
export const MAX_CLAIMS = 8;

const GROUP_PX = 44;
/** Around the name of a sea lane: on sand by day no letters of the sea's own colour can be read. */
const LANE_PLATE = { side: 8, up: 3 } as const;
/** The pips of its strength over a flag. */
const PIPS_PX = 5;
const BASE_PX = 80;
/** Height of a base's name with a little air. */
const BASE_NAME_PX = 20;
const REGROUP_MS = 400;
const FRONTIER_MS = 500;
const FIGHTS = 32;
/** Shots within this many tiles are one fight. */
const FIGHT_REACH = 5;
const STRIKE = { flightMs: 1500, blastMs: 2600 } as const;
/** Rockets and shells that fly at least this far (tiles) draw an arc. */
const ARC_FROM = 3;
const ARC_MS = 520;
const BLAST_MS = 900;

interface Fight {
  x: number;
  y: number;
  heat: number;
}
interface Launch {
  fx: StrikeFx;
  from: { x: number; y: number } | null;
}
interface Label {
  readonly name: PlaceName;
  readonly spot: Spot;
  width: number;
  shown: number;
}
/** An army as drawn: with those that stand behind it. */
interface Flag {
  readonly spot: Spot;
  units: number;
  ids: readonly EntityId[];
  strength: number;
  alpha: number;
  size: number;
  count: string;
  box: Box;
}
interface Mark {
  x: number;
  y: number;
  reach: number;
  /** Half the size of what is drawn. */
  half: number;
  tileX: number;
  tileY: number;
  ids: readonly EntityId[];
}

export class War {
  readonly object: Object3D;
  readonly ready: Promise<void>;
  /** Territory code per tile. */
  readonly claims: DataTexture;
  readonly tints: readonly Color[] = Array.from({ length: MAX_CLAIMS + 1 }, () => new Color(0, 0, 0));
  private readonly codes: Uint8Array<ArrayBuffer>;
  private readonly glows: Glows;
  private readonly canvas = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d')!;
  private readonly abort = new AbortController();
  private labels: Label[] = [];
  private armies: Army[] = [];
  private bases: Base[] = [];
  private readonly hud = new HudBoxes();
  private readonly crisis: CrisisMap;
  private readonly marks: Mark[] = [];
  private readonly flags: Flag[] = [];
  private readonly fights: Fight[] = [];
  private launches: Launch[] = [];
  private readonly spot = newSpot();
  private readonly tint = new Color();
  private readonly boxes: number[] = [];
  /** Of these boxes: the panels, the marks and the flags, for the place of the next flag. */
  private readonly ground = { viewW: 1, viewH: 1, hud: [] as number[], marks: [] as number[], flags: [] as number[] };
  private readonly places = new FlagPlaces<Army>();
  private regroupMs = -Infinity;
  private regroupScale = 0;
  private claimsMs = -Infinity;
  private heardMs = -1;
  private struckMs = -1;
  private font = 'system-ui, sans-serif';
  private viewW = 1;
  private viewH = 1;

  constructor(
    host: HTMLElement | null,
    private readonly width: number,
    private readonly height: number,
    crossings: readonly PlaceName[],
    order: number,
  ) {
    this.crisis = new CrisisMap(width, height);
    this.codes = new Uint8Array(width * height).fill(UNKNOWN_CODE);
    this.claims = new DataTexture(this.codes, width, height, RedFormat);
    this.claims.minFilter = this.claims.magFilter = NearestFilter;
    this.claims.unpackAlignment = 1;
    this.claims.needsUpdate = true;
    this.glows = new Glows(order);
    this.object = this.glows.mesh;
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:none';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.dataset.marks = '';
    if (host) {
      host.appendChild(this.canvas);
      this.font = getComputedStyle(host).getPropertyValue('--display') || this.font;
    }
    this.ready = loadNames(this.abort.signal).then(
      (names) => {
        this.labels = [...names, ...crossings].map((name) => ({ name, spot: newSpot(), width: 0, shown: 0 }));
      },
      (e) => {
        if (!this.abort.signal.aborted) throw e;
      },
    );
  }

  hide(): void {
    if (this.canvas.style.display !== 'none') this.canvas.style.display = 'none';
  }

  /** `amount`: how far the marks have come in. `names`: the same for what is written on the ground. */
  update(frame: Frame, at: Projector, sun: Readonly<Vector3>, amount: number, names: number): void {
    this.listen(frame);
    this.chart(frame);
    const scale = at.scale();
    if (frame.nowMs - this.regroupMs > REGROUP_MS || Math.abs(Math.log(scale / this.regroupScale)) > 0.12) this.regroup(frame, scale);
    this.shine(frame, at, sun, amount, scale);
    this.draw(frame, at, amount, names, scale);
  }

  /** The army or base drawn at a point of the canvas, as the tile to fly to. */
  markAt(sx: number, sy: number, out: { x: number; y: number }, reach = 0): boolean {
    const m = this.nearest(sx, sy, reach);
    if (m) [out.x, out.y] = [m.tileX, m.tileY];
    return m !== null;
  }

  /** What the mark drawn there stands for. */
  marked(sx: number, sy: number, reach = 0): GlobeMark | null {
    const m = this.nearest(sx, sy, reach);
    return m && { x: m.tileX, y: m.tileY, ids: m.ids };
  }

  /** What names, marks and panels take of the picture, four numbers for each. */
  get written(): readonly number[] {
    return this.boxes;
  }

  private nearest(sx: number, sy: number, reach: number): Mark | null {
    let best = Infinity;
    let found: Mark | null = null;
    for (const m of this.marks) {
      const d = Math.hypot(m.x - sx, m.y - sy) / Math.max(reach, m.reach);
      if (d > 1 || d >= best) continue;
      best = d;
      found = m;
    }
    return found;
  }

  // -------------------------------------------------------------------------
  // What is known
  // -------------------------------------------------------------------------

  private chart(frame: Frame): void {
    const { sim, vis, nowMs, theatre } = frame;
    if (nowMs - this.claimsMs < FRONTIER_MS) return;
    this.claimsMs = nowMs;
    if (theatre ? this.crisis.chart(frame, theatre, this.codes) : chartClaims(sim.getTerritory().owners, vis, this.codes)) this.claims.needsUpdate = true;
  }

  private readonly worth = (e: Entity): Muster | null => {
    const def = this.sim?.getUnitDef(e);
    if (!def?.weapon) return null;
    const arm: Arm = e.naval ? 'fleet' : e.layer === 'air' ? 'air' : def.category === 'infantry' ? 'foot' : 'armour';
    return { arm, strength: def.cost };
  };
  private sim: Frame['sim'] | null = null;

  private regroup(frame: Frame, scale: number): void {
    this.regroupMs = frame.nowMs;
    this.regroupScale = scale;
    this.sim = frame.sim;
    this.armies = muster(frame.units, GROUP_PX / scale, this.worth, this.armies);
    this.bases = basesOf(frame.structures, frame.remembered, BASE_PX / scale, (e) => frame.sim.getStructureDef(e)?.role === 'construction');
  }

  /** New shots warm up a fight; new strikes are followed from their silo, if that is known. */
  private listen(frame: Frame): void {
    const { fx, dt, nowMs, sim, state } = frame;
    for (const f of this.fights) f.heat *= Math.exp(-dt * 0.9);
    let heard = this.heardMs;
    for (const s of fx.shots) {
      if (s.bornMs <= this.heardMs) continue;
      heard = Math.max(heard, s.bornMs);
      const sight = frame.shotSight(s);
      if (sight) this.warm((sight & 2 ? s.toX : s.fromX) / SUBTILES_PER_TILE, (sight & 2 ? s.toY : s.fromY) / SUBTILES_PER_TILE, 0.12 + Math.min(0.4, s.damage / 300));
    }
    this.heardMs = heard;

    let struck = this.struckMs;
    for (const s of fx.strikes) {
      if (s.bornMs <= this.struckMs) continue;
      struck = Math.max(struck, s.bornMs);
      if (nowMs - s.bornMs > STRIKE.flightMs + STRIKE.blastMs) continue;
      const ev = sim.getPowerEvents(state.tick - 40).find((p) => p.x === s.x && p.y === s.y);
      const silo = (e: Readonly<Entity>) => e.ownerId === ev?.ownerId && sim.getStructureDef(e)?.role === 'superweapon';
      const from = ev ? (frame.structures.find(silo) ?? frame.remembered.find(silo)) : undefined;
      this.launches.push({ fx: s, from: from ? { x: from.x / SUBTILES_PER_TILE + from.tileW / 2, y: from.y / SUBTILES_PER_TILE + from.tileH / 2 } : null });
    }
    this.struckMs = struck;
    if (this.launches.length) this.launches = this.launches.filter((l) => nowMs - l.fx.bornMs < STRIKE.flightMs + STRIKE.blastMs);
  }

  private warm(x: number, y: number, heat: number): void {
    let coolest: Fight | null = null;
    for (const f of this.fights) {
      if (Math.hypot(f.x - x, f.y - y) < FIGHT_REACH) {
        f.x += (x - f.x) * 0.1;
        f.y += (y - f.y) * 0.1;
        f.heat = Math.min(3, f.heat + heat);
        return;
      }
      if (!coolest || f.heat < coolest.heat) coolest = f;
    }
    if (this.fights.length < FIGHTS) this.fights.push({ x, y, heat });
    else Object.assign(coolest!, { x, y, heat });
  }

  // -------------------------------------------------------------------------
  // Light
  // -------------------------------------------------------------------------

  private shine(frame: Frame, at: Projector, sun: Readonly<Vector3>, amount: number, scale: number): void {
    const { glows, spot, tint } = this;
    const { fx, nowMs, reducedMotion } = frame;
    glows.begin(frame.viewW, frame.viewH);
    for (const [i, p] of frame.state.players.entries()) if (i < MAX_CLAIMS) this.tints[i + 1].set(frame.colorOf(p.id));

    // Base lamps: every building a lamp, brightest where it is night.
    const lamp = Math.min(13, Math.max(3.2, scale * 1.5));
    const house = (e: Readonly<Entity>, dim: number): void => {
      if (!e.ownerId) return;
      at.tile(e.x / SUBTILES_PER_TILE + e.tileW / 2, e.y / SUBTILES_PER_TILE + e.tileH / 2, 0, spot);
      if (!spot.shown) return;
      const night = 1 - Math.min(1, Math.max(0, spot.up.dot(sun) * 4 + 0.3));
      const k = amount * spot.shown * dim * (0.35 + 0.9 * night);
      tint.copy(this.tintOf(frame, e.ownerId));
      glows.add(spot.world, lamp * (1 + 0.5 * night), (0.55 + tint.r) * k, (0.36 + tint.g) * k, (0.16 + tint.b) * k);
    };
    for (const e of frame.structures) house(e, 1);
    for (const e of frame.remembered) house(e, 0.4);

    // Fights flicker as long as they last.
    this.fights.forEach((f, i) => {
      if (f.heat < 0.03) return;
      at.tile(f.x, f.y, 0, spot);
      const flicker = reducedMotion ? 0.8 : 0.55 + 0.3 * Math.sin(nowMs * 0.021 + i * 2) + 0.25 * Math.sin(nowMs * 0.047 + i);
      const k = amount * spot.shown * Math.min(1.3, f.heat) * flicker;
      glows.add(spot.world, 20 + 14 * Math.min(1.5, f.heat), 2 * k, 0.8 * k, 0.2 * k);
    });

    for (const s of fx.shots) this.gunfire(frame, at, s, amount);
    for (const d of fx.deaths) {
      const t = (nowMs - d.bornMs) / BLAST_MS;
      if (t < 0 || t >= 1) continue;
      at.tile(d.x / SUBTILES_PER_TILE, d.y / SUBTILES_PER_TILE, 0, spot);
      const k = amount * spot.shown * (1 - t) ** 2 * (d.size === 'large' ? 4 : 2);
      glows.add(spot.world, (d.size === 'large' ? 46 : 24) * (0.6 + 0.6 * t), 3 * k, 1.5 * k, 0.55 * k);
    }
    for (const l of this.launches) this.strike(frame, at, l, amount);
    if (frame.theatre) this.crisis.shine(frame, frame.theatre, at, glows, amount);
    glows.end();
  }

  private gunfire(frame: Frame, at: Projector, s: ShotFx, amount: number): void {
    const age = frame.nowMs - s.bornMs;
    if (age < 0 || age > ARC_MS) return;
    const sight = frame.shotSight(s);
    if (!sight) return;
    const { spot, glows } = this;
    const [ax, ay, bx, by] = [s.fromX / SUBTILES_PER_TILE, s.fromY / SUBTILES_PER_TILE, s.toX / SUBTILES_PER_TILE, s.toY / SUBTILES_PER_TILE];
    const far = Math.hypot(bx - ax, by - ay);
    const flash = Math.max(0, 1 - age / 200) * amount;
    if (sight & 1 && flash > 0) {
      at.tile(ax, ay, 0, spot);
      glows.add(spot.world, 9, 3 * flash * spot.shown, 2.2 * flash * spot.shown, flash * spot.shown);
    }
    if (sight !== 3 || far < ARC_FROM || frame.reducedMotion || (s.warhead !== 'he_shell' && s.warhead !== 'ap_rocket')) return;
    const head = age / ARC_MS;
    for (let i = 0; i < 9; i++) {
      const t = head - i * 0.045;
      if (t < 0) break;
      at.tile(ax + (bx - ax) * t, ay + (by - ay) * t, Math.sin(Math.PI * t) * far * 0.3, spot);
      const k = amount * spot.shown * (1 - i / 9) ** 2;
      glows.add(spot.world, i === 0 ? 7 : 4.5, 2.6 * k, 1.9 * k, 1.1 * k);
    }
  }

  /** A superweapon: a rocket climbs out of its silo and falls on its target, or comes out of the dark above it. */
  private strike(frame: Frame, at: Projector, { fx, from }: Launch, amount: number): void {
    const { spot, glows } = this;
    const age = frame.nowMs - fx.bornMs;
    const [bx, by] = [fx.x + 0.5, fx.y + 0.5];
    const flight = frame.reducedMotion ? 0 : STRIKE.flightMs;
    if (age < flight) {
      const head = age / flight;
      const far = from ? Math.hypot(bx - from.x, by - from.y) : 0;
      const high = Math.max(far * 0.42, this.width * 0.07);
      const trail = 70;
      for (let i = 0; i < trail; i++) {
        const t = head - (i / trail) * 0.75;
        if (t < 0) break;
        if (from) at.tile(from.x + (bx - from.x) * t, from.y + (by - from.y) * t, Math.sin(Math.PI * t) * high, spot);
        else at.tile(bx, by, (1 - t) * high * 2, spot);
        const k = amount * spot.shown * (1 - i / trail) ** 1.6;
        if (i === 0) glows.add(spot.world, 22, 6 * k, 5 * k, 3.6 * k);
        else glows.add(spot.world, 9, 3 * k, 1.7 * k, 0.8 * k);
      }
      return;
    }
    const t = (age - flight) / STRIKE.blastMs;
    if (t >= 1) return;
    at.tile(bx, by, 0, spot);
    const k = amount * spot.shown * (1 - t) ** 2.2;
    glows.add(spot.world, 130 * (0.5 + 0.6 * Math.sqrt(t)), 9 * k, 5.2 * k, 2.2 * k);
    glows.add(spot.world, 44, 10 * k, 9 * k, 7 * k);
  }

  private tintOf(frame: Frame, id: PlayerId): Color {
    const p = frame.sim.findPlayer(id);
    return this.tints[p && p.index < MAX_CLAIMS ? p.index + 1 : 0];
  }

  // -------------------------------------------------------------------------
  // Marks and names
  // -------------------------------------------------------------------------

  private draw(frame: Frame, at: Projector, amount: number, names: number, scale: number): void {
    const { canvas, ctx, spot, marks, boxes } = this;
    const { viewW, viewH, dt, nowMs, reducedMotion } = frame;
    [this.viewW, this.viewH] = [viewW, viewH];
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const [w, h] = [Math.round(viewW * dpr), Math.round(viewH * dpr)];
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (canvas.style.display !== 'block') canvas.style.display = 'block';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewW, viewH);
    marks.length = boxes.length = 0;
    // No name is written under the HUD.
    for (const b of this.hud.at(nowMs)) boxes.push(b.x0, b.y0, b.x1, b.y1);
    const { ground } = this;
    [ground.viewW, ground.viewH] = [viewW, viewH];
    ground.hud = [...boxes];
    ground.marks.length = ground.flags.length = 0;

    if (frame.theatre) this.crisis.ground(ctx, frame, frame.theatre, at, amount, scale);
    // Blast rings of strikes.
    for (const l of this.launches) {
      const t = (nowMs - l.fx.bornMs - (reducedMotion ? 0 : STRIKE.flightMs)) / STRIKE.blastMs;
      if (t <= 0 || t >= 1) continue;
      at.tile(l.fx.x + 0.5, l.fx.y + 0.5, 0, spot);
      ctx.globalAlpha = (1 - t) * spot.shown * amount;
      ctx.strokeStyle = '#ffd9a0';
      ctx.lineWidth = 2.5 * (1 - t) + 0.5;
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, 12 + 70 * Math.sqrt(t), 0, Math.PI * 2);
      ctx.stroke();
    }

    if (frame.theatre) {
      this.crisis.sites(ctx, frame, frame.theatre, at, amount, scale, this.font, (x, y, tileX, tileY, ids, theirs) => {
        // Names keep clear of the enemy's alone: the own ones stand under their troops.
        marks.push({ x, y, reach: 13, half: 9, tileX, tileY, ids });
        if (theirs) boxes.push(x - 8, y - 8, x + 8, y + 8);
      });
    } else this.eachBase(at, amount, (b, alpha) => this.base(b, spot, alpha, frame));
    for (const m of marks) ground.marks.push(m.x - m.half, m.y - m.half, m.x + m.half, m.y + m.half);
    // A weaker army joins a stronger one, which has the first choice of its place.
    this.armies.sort((a, b) => a.strength - b.strength);
    const ease = reducedMotion ? 1 : 1 - Math.exp(-6 * dt);
    const { flags } = this;
    while (flags.length < this.armies.length) flags.push({ spot: newSpot(), units: 0, ids: [], strength: 0, alpha: 0, size: 0, count: '', box: [0, 0, 0, 0] });
    this.armies.forEach((a, i) => {
      a.atX += (a.x - a.atX) * ease;
      a.atY += (a.y - a.atY) * ease;
      a.shown += (1 - a.shown) * ease;
      const f = flags[i];
      at.tile(a.atX, a.atY, 0, f.spot);
      f.units = a.units;
      f.ids = a.ids;
      f.strength = a.strength;
      f.alpha = 0;
    });
    // Towards the edge of the Earth places crowd together: a weaker army joins the flag it would hide behind.
    for (let i = 0; i < this.armies.length; i++) {
      const a = this.armies[i];
      const f = flags[i];
      let into: Flag | null = null;
      for (let j = i + 1; j < this.armies.length && !into; j++) {
        const g = flags[j];
        if (this.armies[j].ownerId === a.ownerId && g.spot.shown > 0.1 && Math.hypot(g.spot.x - f.spot.x, g.spot.y - f.spot.y) < GROUP_PX * 0.8) into = g;
      }
      if (into) {
        into.units += f.units;
        into.ids = [...into.ids, ...f.ids];
        into.strength += f.strength;
        continue;
      }
      const alpha = amount * f.spot.shown * a.shown;
      f.alpha = alpha;
    }
    for (let i = this.armies.length - 1; i >= 0; i--) if (flags[i].alpha >= 0.02) this.staff(this.armies[i], flags[i], frame);
    this.armies.forEach((a, i) => flags[i].alpha >= 0.02 && this.flag(a, flags[i], frame));
    if (!frame.theatre) this.eachBase(at, amount, (b, alpha, i) => {
      const name = this.nameOf(b, i, frame);
      if (name) this.baseName(name, spot, alpha);
    });
    if (frame.theatre) {
      this.crisis.names(frame, frame.theatre, at, names, scale, this.letter);
      ctx.letterSpacing = '0px';
      this.crisis.flights(ctx, frame, frame.theatre, at, amount, this.font);
    }
    this.write(frame, at, names, scale, ease);
    ctx.globalAlpha = 1;
  }

  /** Every base in the picture, with its place in `spot`. */
  private eachBase(at: Projector, amount: number, draw: (b: Base, alpha: number, i: number) => void): void {
    for (const [i, b] of this.bases.entries()) {
      at.tile(b.x, b.y, 0, this.spot);
      const alpha = amount * this.spot.shown * (b.remembered ? 0.6 : 1);
      if (alpha >= 0.02) draw(b, alpha, i);
    }
  }

  private nameOf(b: Base, i: number, { sim, localNationId }: Frame): string {
    if (this.bases.findIndex((o) => o.ownerId === b.ownerId) !== i) return '';
    return b.ownerId === localNationId ? 'Your base' : `${sim.findPlayer(b.ownerId)?.techTree.country.name ?? 'Enemy'} base`;
  }

  private base(b: Base, { x, y }: Spot, alpha: number, frame: Frame): void {
    const { ctx } = this;
    const color = frame.colorOf(b.ownerId);
    const own = b.ownerId === frame.localNationId;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) ctx.lineTo(x + 9 * Math.cos((i * Math.PI) / 3 + Math.PI / 6), y + 9 * Math.sin((i * Math.PI) / 3 + Math.PI / 6));
    ctx.closePath();
    ctx.fillStyle = 'rgba(6,11,18,0.72)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.setLineDash(b.remembered ? [3, 2.5] : []);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    if (own) star(ctx, x, y, 5);
    else ctx.fillRect(x - 2.5, y - 2.5, 5, 5);

    this.marks.push({ x, y, reach: 20, half: 12, tileX: b.x, tileY: b.y, ids: [] });
    this.boxes.push(x - 12, y - 12, x + 12, y + 12);
  }

  /** A base's name, once every mark and flag has its place. */
  private baseName(text: string, { x, y }: Spot, alpha: number): void {
    const { ctx } = this;
    ctx.font = `700 18px ${this.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const words = text.toUpperCase();
    const half = ctx.measureText(words).width / 2;
    const place = besideMark(this.boxes, x, y, half, BASE_NAME_PX);
    if (!place) return;
    ctx.globalAlpha = alpha;
    this.lettering(words, place.x, place.y, '#f4f7fb', 3);
    this.boxes.push(place.x - half, place.y, place.x + half, place.y + BASE_NAME_PX);
  }

  /** The place of a flag, and its staff, planted where the army stands. */
  private staff(a: Army, f: Flag, frame: Frame): void {
    const { ctx } = this;
    const { x, y } = f.spot;
    f.size = 11 + rankOf(f.strength) * 1.6;
    f.count = f.units > 1 ? String(f.units) : '';
    ctx.font = `700 ${Math.round(f.size * 1.3)}px ${this.font}`;
    const wide = f.size * 1.7 + (f.count ? ctx.measureText(f.count).width + f.size * 0.45 : 0);
    const box = this.places.put(a, x, y, wide, f.size * 1.5 + PIPS_PX, this.ground, frame.nowMs);
    const [left, high, right, foot] = (f.box = box);
    this.ground.flags.push(left - 2, high - 1, right + 2, foot + 2);
    const [endX, endY] = [Math.min(right - 3, Math.max(left + 3, x)), Math.min(foot - 2, Math.max(high + PIPS_PX + 2, y))];
    ctx.globalAlpha = f.alpha;
    ctx.strokeStyle = 'rgba(6,11,18,0.85)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(endX, endY);
    ctx.stroke();
    ctx.strokeStyle = ctx.fillStyle = frame.colorOf(a.ownerId);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 2.6, 0, Math.PI * 2);
    ctx.fill();
    // The flag, and its staff: a name may stand beside that.
    this.boxes.push(left - 2, high - 1, right + 2, foot + 2, Math.min(x, endX) - 4, Math.min(y, endY), Math.max(x, endX) + 4, Math.max(y, endY));
    this.marks.push({ x: (left + right) / 2, y: (high + PIPS_PX + foot) / 2, reach: Math.max(18, wide * 0.65), half: 9, tileX: a.x, tileY: a.y, ids: f.ids });
  }

  /** The flag itself: arm of service, how many, and pips for its strength. */
  private flag(a: Army, { box: [left, high, right, foot], size, count, alpha, strength }: Flag, frame: Frame): void {
    const { ctx } = this;
    const rank = rankOf(strength);
    const color = frame.colorOf(a.ownerId);
    const [top, wide, tall] = [high + PIPS_PX, right - left, foot - high - PIPS_PX];
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    slanted(ctx, left, top, wide, tall);
    ctx.fillStyle = 'rgba(6,11,18,0.84)';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = color;
    ctx.fillRect(left, top, size * 1.7, tall);
    ctx.restore();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = 'rgba(4,8,14,0.9)';
    emblem(ctx, a.arm, left + size * 0.85, top + tall / 2, size * 0.58);
    if (count) {
      ctx.font = `700 ${Math.round(size * 1.3)}px ${this.font}`;
      ctx.fillStyle = '#f7fafc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(count, left + size * 1.7 + size * 0.22, top + tall / 2 + 0.5);
    }
    ctx.fillStyle = color;
    for (let i = 0; i < rank; i++) ctx.fillRect(left + wide / 2 - rank * 2.5 + i * 5 + 0.5, high, 4, 3);
  }

  private readonly letter: Letter = (text, x, y, size, color, alpha, plate) => {
    const { ctx, boxes } = this;
    if (alpha < 0.02) return false;
    ctx.font = `700 ${size}px ${this.font}`;
    ctx.letterSpacing = '0.8px';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const words = text.toUpperCase();
    const half = ctx.measureText(words).width / 2 + (plate ? LANE_PLATE.side : 3);
    // In full on the screen, or somewhere else.
    const up = size / 2 + (plate ? LANE_PLATE.up : 0);
    if (x - half < 0 || x + half > this.viewW || y - up < 0 || y + up > this.viewH) return false;
    if (!clear(boxes, x - half, y - up, x + half, y + up)) return false;
    boxes.push(x - half, y - up, x + half, y + up);
    ctx.globalAlpha = alpha;
    if (!plate) {
      this.lettering(words, x, y, color, 3);
      return true;
    }
    ctx.fillStyle = 'rgba(6,11,18,0.84)';
    ctx.fillRect(x - half, y - up, half * 2, up * 2);
    ctx.fillStyle = plate;
    ctx.fillRect(x - half, y - up, 3, up * 2);
    ctx.fillStyle = color;
    ctx.fillText(words, x + 1.5, y + 0.5);
    return true;
  };

  /** Names fade in as their ground grows large enough to hold them, the largest first, never over a mark. */
  private write(frame: Frame, at: Projector, names: number, scale: number, ease: number): void {
    const { ctx, boxes } = this;
    const { viewW, viewH } = frame;
    if (names <= 0) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const perRadian = scale * at.radius;
    for (const l of this.labels) {
      const { name, spot } = l;
      const sea = name.kind === 'sea';
      const crossing = name.kind === 'crossing';
      const room = name.across * perRadian;
      if (this.crisis.own.has(name.text.toUpperCase())) continue;
      let wanted = room > (sea ? 40 : 34) || crossing ? 1 : 0;
      if (wanted || l.shown > 0.01) at.at(name.lon, name.lat, 0, spot);
      if (!wanted && l.shown <= 0.01) continue;
      const size = crossing ? 15 : Math.round(Math.min(sea ? 22 : 21, Math.max(15, room * 0.17)));
      ctx.font = `${sea ? '500' : '700'} ${size}px ${this.font}`;
      ctx.letterSpacing = sea ? '2px' : '0.8px';
      const words = name.text.toUpperCase();
      const wide = ctx.measureText(words).width;
      // Written in full only where the ground holds it, or nearly.
      if (!crossing && wide > room * (sea ? 1.05 : 1.45)) wanted = 0;
      if (spot.shown < 0.75) wanted = 0;
      const [x0, y0, x1, y1] = [spot.x - wide / 2 - 4, spot.y - size / 2 - 2, spot.x + wide / 2 + 4, spot.y + size / 2 + 2];
      // A name is there in full or not at all.
      if (wanted && (x0 < 0 || y0 < 0 || x1 > viewW || y1 > viewH || !clear(boxes, x0, y0, x1, y1))) wanted = 0;
      if (wanted) boxes.push(x0, y0, x1, y1);
      l.shown += (wanted - l.shown) * ease;
      ctx.globalAlpha = names * l.shown * spot.shown * (crossing ? 0.9 : 1);
      if (ctx.globalAlpha < 0.01) continue;
      this.lettering(words, spot.x, spot.y, sea ? '#c4e3f7' : crossing ? '#ffe2a8' : '#f1f4f8', sea ? 2 : 3);
    }
    ctx.letterSpacing = '0px';
  }

  private lettering(text: string, x: number, y: number, color: string, halo: number): void {
    const { ctx } = this;
    ctx.lineJoin = 'round';
    ctx.lineWidth = halo;
    ctx.strokeStyle = 'rgba(4,9,16,0.62)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  dispose(): void {
    this.abort.abort();
    this.canvas.remove();
    this.glows.dispose();
    this.claims.dispose();
  }
}

/** The slant of the HUD's plates. */
function slanted(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const s = h * 0.22;
  ctx.moveTo(x + s, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w - s, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const d = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + d * Math.cos(a), y + d * Math.sin(a));
  }
  ctx.fill();
}

/** The arm of service in one plain shape, `r` half its size. */
function emblem(ctx: CanvasRenderingContext2D, arm: Arm, x: number, y: number, r: number): void {
  ctx.beginPath();
  if (arm === 'armour') {
    ctx.roundRect(x - r, y + r * 0.1, r * 2, r * 0.7, r * 0.35);
    ctx.roundRect(x - r * 0.55, y - r * 0.55, r * 1.05, r * 0.6, r * 0.15);
    ctx.rect(x + r * 0.4, y - r * 0.4, r * 0.75, r * 0.22);
  } else if (arm === 'foot') {
    ctx.arc(x, y - r * 0.55, r * 0.38, 0, Math.PI * 2);
    ctx.moveTo(x - r * 0.7, y + r * 0.85);
    ctx.quadraticCurveTo(x - r * 0.7, y, x, y);
    ctx.quadraticCurveTo(x + r * 0.7, y, x + r * 0.7, y + r * 0.85);
    ctx.closePath();
  } else if (arm === 'air') {
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r * 0.22, y - r * 0.2);
    ctx.lineTo(x + r, y + r * 0.35);
    ctx.lineTo(x + r * 0.2, y + r * 0.3);
    ctx.lineTo(x + r * 0.4, y + r * 0.9);
    ctx.lineTo(x - r * 0.4, y + r * 0.9);
    ctx.lineTo(x - r * 0.2, y + r * 0.3);
    ctx.lineTo(x - r, y + r * 0.35);
    ctx.lineTo(x - r * 0.22, y - r * 0.2);
    ctx.closePath();
  } else {
    ctx.moveTo(x - r, y + r * 0.1);
    ctx.lineTo(x + r, y + r * 0.1);
    ctx.lineTo(x + r * 0.6, y + r * 0.75);
    ctx.lineTo(x - r * 0.65, y + r * 0.75);
    ctx.closePath();
    ctx.rect(x - r * 0.35, y - r * 0.35, r * 0.7, r * 0.35);
    ctx.rect(x - r * 0.08, y - r * 0.9, r * 0.18, r * 0.5);
  }
  ctx.fill();
}
