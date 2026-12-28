/**
 * The wide view of World Crisis, for a commander who looks at the whole theatre at once: whose side every country is on,
 * the sea lanes and whether they are open, every flight the own side knows of with its trail and its number, and what was
 * struck. It adds to what war.ts draws and reads Frame.theatre alone.
 */

import { Color } from 'three';
import { LANE_WEIGHTS } from '@/config/theatre';
import { ZONE_HOME, ZONE_NONE, zonesOf } from '@/config/theatre/zones';
import { SUBTILES_PER_TILE, Terrain } from '@/engine';
import type { EntityId } from '@/shared/types';
import type { Frame } from '../contract';
import type { CrisisFlight, CrisisFrame } from '../crisis';
import { arcs, flightAt, newPoint, spent, struck } from '../flightPath';
import { siteGlyph } from '../siteGlyph';
import { filled, leaning, zoneLines, type ZoneLine } from '../zoneLines';
import { Berths } from './berths';
import type { Glows } from './glows';
import { newSpot, type Projector } from './project';

/** Glows all trails together may take. */
const TRAIL_GLOWS = 420;
const BLAST_MS = 1600;
const BURST_MS = 500;
/** Every so many points of a frontier are enough from up here. */
const STEP = 6;
/** Pixels a tile must measure for the number of ships in a lane: in one that is closed, and in an open one. */
const SHIPS_FROM = { closed: 2, open: 3.4 } as const;
/** A name looks at every so many tiles of its country, and at no more places than this. */
const INSIDE = { step: 6, most: 30 } as const;
/** Width of a letter as a share of its height, on average in the font of the map: only to set a name beside something. */
const LETTER = 0.5;

interface Blast {
  x: number;
  y: number;
  high: number;
  bornMs: number;
  big: number;
}
interface Country {
  readonly name: string;
  readonly zone: string;
  readonly x: number;
  readonly y: number;
  /** Tiles of it on the map. */
  readonly size: number;
  /** Tiles well inside it, the middle first: a name that finds the middle taken stands on one of them. */
  readonly inside: readonly (readonly [x: number, y: number])[];
}
/** Writes a name; false when there is no room for it. `plate`: on a dark plate with an edge of this colour. */
export type Letter = (text: string, x: number, y: number, size: number, color: string, alpha: number, plate?: string) => boolean;

export class CrisisMap {
  private zones: string[][] = [];
  private lines: ZoneLine[] = [];
  private countries: Country[] = [];
  private leans = '';
  private readonly last = new Map<number, CrisisFlight>();
  private blasts: Blast[] = [];
  private heard = -1;
  private tick = -1;
  private readonly point = newPoint();
  private readonly spot = newSpot();
  private readonly tint = new Color();

  constructor(
    private readonly width: number,
    private readonly height: number,
  ) {}

  /** Names this map writes itself, in capitals. */
  readonly own = new Set<string>();

  private open({ state }: Frame, def: CrisisFrame['def']): void {
    const rows = zonesOf(def.id);
    const { tiles } = state;
    const dry = (x: number, y: number) => tiles[y * this.width + x] !== Terrain.Water;
    this.zones = filled(rows, dry);
    this.lines = zoneLines(rows, dry);
    const sums = new Map<string, [number, number, number]>();
    this.zones.forEach((r, y) =>
      r.forEach((c, x) => {
        if (c === ZONE_NONE) return;
        const s = sums.get(c) ?? [0, 0, 0];
        s[0] += x + 0.5;
        s[1] += y + 0.5;
        s[2]++;
        sums.set(c, s);
      }),
    );
    const named = [...def.states.map((s) => ({ name: s.name, zone: s.mapChar })), ...def.sides.map((_, i) => ({ name: state.players[i].techTree.country.name, zone: ZONE_HOME[i] }))];
    for (const n of named) {
      const s = sums.get(n.zone);
      if (!s) continue;
      this.own.add(n.name.toUpperCase());
      const [x, y] = [s[0] / s[2], s[1] / s[2]];
      this.countries.push({ ...n, x, y, size: s[2], inside: [[x, y], ...this.inside(n.zone, x, y)] });
    }
    this.countries.sort((a, b) => b.size - a.size);
  }

  private inside(zone: string, x: number, y: number): [number, number][] {
    const out: [number, number][] = [];
    const { step, most } = INSIDE;
    const own = (tx: number, ty: number) => this.zones[ty]?.[tx] === zone;
    for (let ty = step >> 1; ty < this.height; ty += step)
      for (let tx = step >> 1; tx < this.width; tx += step) if (own(tx, ty) && own(tx - step, ty) && own(tx + step, ty)) out.push([tx, ty]);
    const far = ([tx, ty]: readonly [number, number]) => Math.hypot(tx - x, ty - y);
    return out.sort((a, b) => far(a) - far(b)).slice(0, most);
  }

  /** Whose friend every tile is, as codes of the claims picture; true when that changed. Alliances are no secret. */
  chart(frame: Frame, theatre: CrisisFrame, codes: Uint8Array): boolean {
    if (!this.zones.length) this.open(frame, theatre.def);
    const key = theatre.states.map((s) => s.grant.join('')).join();
    if (key === this.leans) return false;
    this.leans = key;
    const of = new Map<string, number>();
    for (let y = 0; y < this.height; y++)
      for (let x = 0; x < this.width; x++) {
        const c = this.zones[y][x];
        if (!of.has(c)) of.set(c, c === ZONE_NONE ? 0 : leaning(c, ZONE_HOME, theatre.def.states, theatre.states) + 1);
        codes[y * this.width + x] = of.get(c)!;
      }
    return true;
  }

  // -------------------------------------------------------------------------
  // Light
  // -------------------------------------------------------------------------

  shine(frame: Frame, theatre: CrisisFrame, at: Projector, glows: Glows, amount: number): void {
    const { state, nowMs, alpha } = frame;
    const { spot, point, tint } = this;
    if (state.tick !== this.tick) this.listen(frame, theatre);
    const tick = state.tick - 1 + alpha;
    const flying = theatre.flights.filter((f) => f.phase !== 'ready');
    const steps = Math.max(3, Math.min(26, Math.floor(TRAIL_GLOWS / Math.max(1, flying.length))));
    for (const f of flying) {
      tint.set(frame.colorOf(state.players[f.side].id));
      const arc = arcs(f.kind);
      const heft = Math.min(1.5, 0.75 + f.count / 24);
      const long = Math.max(1, f.legEnd - f.legStart);
      // An arc shows most of the way it came, the others a short tail.
      const tail = arc ? long * 0.7 : Math.min(130, long * 0.4);
      const now = Math.min(tick, f.phase === 'loiter' ? tick : f.legEnd);
      for (let i = steps - 1; i >= 0; i--) {
        const t = now - (i / steps) * tail;
        if (t < f.legStart) continue;
        flightAt(f, t, Infinity, point);
        at.tile(point.x, point.z, point.high, spot);
        const k = amount * spot.shown * (1 - i / steps) ** 1.7;
        if (k < 0.02) continue;
        if (i === 0) glows.add(spot.world, (arc ? 17 : 10) * heft, (arc ? 5 : 2) * k + tint.r * 2 * k, (arc ? 3.6 : 1.7) * k + tint.g * 2 * k, (arc ? 2 : 1.5) * k + tint.b * 2 * k);
        else glows.add(spot.world, (arc ? 8 : 5.5) * heft, (0.35 + tint.r * 2) * k, (0.25 + tint.g * 2) * k, (0.15 + tint.b * 2) * k);
      }
    }
    this.blasts = this.blasts.filter((b) => nowMs - b.bornMs < (b.big ? BLAST_MS : BURST_MS));
    for (const b of this.blasts) {
      const t = (nowMs - b.bornMs) / (b.big ? BLAST_MS : BURST_MS);
      at.tile(b.x, b.y, b.high, spot);
      const k = amount * spot.shown * (1 - t) ** 2;
      glows.add(spot.world, (b.big ? 40 + 26 * b.big : 13) * (0.5 + 0.6 * Math.sqrt(t)), 6 * k, (b.big ? 3.2 : 4.6) * k, (b.big ? 1.2 : 3) * k);
    }
  }

  private listen(frame: Frame, theatre: CrisisFrame): void {
    this.tick = frame.state.tick;
    const { last, blasts } = this;
    for (const i of theatre.intercepts) {
      if (i.tick <= this.heard) continue;
      const f = last.get(i.flightId);
      const high = f ? flightAt(f, this.tick, Infinity, this.point).high : 1.5;
      if (i.hit) blasts.push({ x: i.x / SUBTILES_PER_TILE, y: i.y / SUBTILES_PER_TILE, high, bornMs: frame.nowMs, big: 0 });
    }
    this.heard = Math.max(this.heard, theatre.intercepts.reduce((a, i) => Math.max(a, i.tick), -1));
    const here = new Set<number>();
    for (const f of theatre.flights) {
      here.add(f.id);
      const was = last.get(f.id);
      if (was && was.phase === 'out' && f.phase === 'back' && f.kind === 'strike_jet') this.blast(was, frame.nowMs);
      last.set(f.id, f);
    }
    for (const [id, f] of last) {
      if (here.has(id)) continue;
      last.delete(id);
      if (struck(f, this.tick)) this.blast(f, frame.nowMs);
    }
    if (blasts.length > 60) blasts.splice(0, blasts.length - 60);
  }

  private blast(f: CrisisFlight, nowMs: number): void {
    this.blasts.push({ x: f.target.x + 0.5, y: f.target.y + 0.5, high: 0, bornMs: nowMs, big: f.kind === 'hypersonic' ? 2.4 : Math.min(2, 0.5 + f.count / 10) });
  }

  // -------------------------------------------------------------------------
  // Lines, marks and names
  // -------------------------------------------------------------------------

  /** What lies on the ground, under the marks of bases and armies. */
  ground(ctx: CanvasRenderingContext2D, frame: Frame, theatre: CrisisFrame, at: Projector, amount: number, scale: number): void {
    const { spot } = this;
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const pass of [0, 1]) {
      ctx.beginPath();
      for (const { points: p } of this.lines) {
        let pen = false;
        for (let i = 0; i < p.length; i = i + STEP < p.length || i === p.length - 2 ? i + STEP : p.length - 2) {
          at.tile(p[i], p[i + 1], 0, spot);
          if (spot.shown < 0.3) pen = false;
          else if (pen) ctx.lineTo(spot.x, spot.y);
          else {
            ctx.moveTo(spot.x, spot.y);
            pen = true;
          }
        }
      }
      ctx.globalAlpha = amount * (pass ? 0.75 : 0.4);
      ctx.strokeStyle = pass ? '#f4ead0' : '#0a0f16';
      ctx.lineWidth = pass ? 1.1 : 3;
      ctx.setLineDash(pass ? [6, 4] : []);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    theatre.def.lanes.forEach((l, i) => {
      at.tile(l.x + 0.5, l.y + 0.5, 0, spot);
      const { closed } = theatre.lanes[i];
      ctx.globalAlpha = amount * spot.shown * 0.95;
      ctx.lineWidth = 2;
      const shut = closed[theatre.side];
      ctx.strokeStyle = laneInk(closed, theatre.side, frame);
      ctx.setLineDash([4, 4]);
      const r = Math.max(9, l.radius * scale);
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (!shut) return;
      const d = r * Math.SQRT1_2;
      ctx.beginPath();
      ctx.moveTo(spot.x - d, spot.y - d);
      ctx.lineTo(spot.x + d, spot.y + d);
      ctx.stroke();
    });
    for (const c of theatre.crews) this.sign(ctx, at, c.x, c.y, '+', '#7dffb0', amount);
  }

  /**
   * Every base by what it is, on both sides, and whatever is known of the enemy's ships and launchers; all go to `put`, so
   * that a press near one means it. One that is out of action is crossed out, a damaged one has its bar. Ships that lie
   * close together on the screen, and launchers, are one badge with their number; a battery on top of what it guards is left out.
   */
  sites(ctx: CanvasRenderingContext2D, frame: Frame, theatre: CrisisFrame, at: Projector, amount: number, scale: number, font: string, put: (x: number, y: number, tileX: number, tileY: number, ids: readonly EntityId[], theirs: boolean) => void): void {
    const { spot } = this;
    const own = frame.colorOf(frame.state.players[theatre.side].id);
    const foe = frame.colorOf(frame.state.players[1 - theatre.side].id);
    const big = Math.max(6.5, Math.min(11, scale * 2.4));
    const draw = (typeId: string, x: number, y: number, color: string, alpha: number, hp: number, hidden: boolean) => {
      at.tile(x, y, 0, spot);
      if (spot.shown < 0.05) return;
      const small = SMALL.has(typeId);
      const r = small ? big * 0.62 : big;
      ctx.globalAlpha = amount * spot.shown * alpha;
      ctx.beginPath();
      if (hidden) {
        ctx.moveTo(spot.x, spot.y - r * 1.25);
        ctx.lineTo(spot.x + r * 1.25, spot.y);
        ctx.lineTo(spot.x, spot.y + r * 1.25);
        ctx.lineTo(spot.x - r * 1.25, spot.y);
        ctx.closePath();
      } else if (small) ctx.arc(spot.x, spot.y, r, 0, Math.PI * 2);
      else ctx.roundRect(spot.x - r, spot.y - r, r * 2, r * 2, 2);
      ctx.fillStyle = 'rgba(6,11,18,0.86)';
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = hidden ? '#ffb648' : color;
      ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle = hp < DOWN ? 'rgba(200,205,212,0.55)' : hidden ? '#ffb648' : color;
      siteGlyph(ctx, typeId, spot.x, spot.y, r * 0.66);
      if (hp < DOWN) {
        ctx.strokeStyle = '#ff6a4d';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(spot.x - r * 0.8, spot.y + r * 0.8);
        ctx.lineTo(spot.x + r * 0.8, spot.y - r * 0.8);
        ctx.stroke();
      }
      if (hp < 95 && !small) {
        ctx.fillStyle = 'rgba(6,11,18,0.86)';
        ctx.fillRect(spot.x - r, spot.y + r + 2, r * 2, 3);
        ctx.fillStyle = hp < DOWN ? '#ff6a4d' : hp < 70 ? '#ffb648' : '#7dffb0';
        ctx.fillRect(spot.x - r, spot.y + r + 2, (r * 2 * hp) / 100, 3);
      }
    };
    let groups = 0;
    let bases = 0;
    const { crowd, stand } = this;
    const placed = (x: number, y: number, side: number) => {
      at.tile(x, y, 0, spot);
      const b = (stand[bases++] ??= { x: 0, y: 0, side });
      [b.x, b.y, b.side] = [spot.x, spot.y, side];
    };
    for (const c of theatre.contacts) if (c.site && !SMALL.has(c.typeId)) placed(c.x + 0.5, c.y + 0.5, 1);
    for (const e of frame.structures) if (e.complete && e.ownerId === frame.localNationId && !SMALL.has(e.typeId)) placed(e.x / SUBTILES_PER_TILE + e.tileW / 2, e.y / SUBTILES_PER_TILE + e.tileH / 2, 0);
    const covered = (x: number, y: number, side: number) => {
      at.tile(x, y, 0, spot);
      for (let i = 0; i < bases; i++) if (stand[i].side === side && Math.hypot(stand[i].x - spot.x, stand[i].y - spot.y) < big + 2) return true;
      return false;
    };
    // The small ones first: a battery stands beside what it guards.
    for (const pass of [true, false]) {
      for (const c of theatre.contacts) {
        if (SMALL.has(c.typeId) !== pass) continue;
        if (pass && covered(c.x + 0.5, c.y + 0.5, 1)) continue;
        if (!pass && !c.site) {
          const kind = LANE_WEIGHTS[c.typeId] ? 0 : 1;
          at.tile(c.x + 0.5, c.y + 0.5, 0, spot);
          let g = crowd.findIndex((o, i) => i < groups && o.kind === kind && Math.hypot(o.x - spot.x, o.y - spot.y) < CROWD_PX);
          if (g < 0) {
            g = groups++;
            crowd[g] ??= { kind, x: 0, y: 0, n: 0, first: c, ids: [] };
            Object.assign(crowd[g], { kind, x: spot.x, y: spot.y, n: 0, first: c, ids: [] });
          }
          const own = crowd[g];
          own.n++;
          own.ids.push(c.id);
          // A press on any of them means the badge they share.
          put(spot.x, spot.y, c.x, c.y, own.ids, true);
          // The heaviest gives its picture, and of two alike the one seen last.
          const [w, v] = [LANE_WEIGHTS[c.typeId] ?? 0, LANE_WEIGHTS[own.first.typeId] ?? 0];
          if (w > v || (w === v && c.tick > own.first.tick)) own.first = c;
          continue;
        }
        draw(c.typeId, c.x + 0.5, c.y + 0.5, foe, c.site ? 1 : Math.max(0.4, 1 - (frame.state.tick - c.tick) / 1800), c.hpPct, !c.site);
        put(spot.x, spot.y, c.x, c.y, [c.id], true);
      }
      for (const e of frame.structures) {
        if (SMALL.has(e.typeId) !== pass || !e.complete || (e.ownerId && e.ownerId !== frame.localNationId)) continue;
        if (pass && e.ownerId && covered(e.x / SUBTILES_PER_TILE + e.tileW / 2, e.y / SUBTILES_PER_TILE + e.tileH / 2, 0)) continue;
        draw(e.typeId, e.x / SUBTILES_PER_TILE + e.tileW / 2, e.y / SUBTILES_PER_TILE + e.tileH / 2, e.ownerId ? own : '#cfc8b4', e.ownerId ? 1 : 0.6, (e.hp * 100) / e.maxHp, false);
        put(spot.x, spot.y, Math.floor(e.x / SUBTILES_PER_TILE) + (e.tileW >> 1), Math.floor(e.y / SUBTILES_PER_TILE) + (e.tileH >> 1), [e.id], false);
      }
    }
    for (let i = 0; i < groups; i++) {
      const { first: c, n } = crowd[i];
      const alpha = Math.max(0.4, 1 - (frame.state.tick - c.tick) / 1800);
      draw(c.typeId, c.x + 0.5, c.y + 0.5, foe, alpha, n > 1 ? 100 : c.hpPct, true);
      if (n < 2 || spot.shown < 0.05) continue;
      ctx.globalAlpha = amount * spot.shown * Math.max(0.75, alpha);
      ctx.font = `700 14px ${font}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(4,9,16,0.9)';
      ctx.strokeText(String(n), spot.x + big * 1.25 + 3, spot.y);
      ctx.fillStyle = '#ffd08a';
      ctx.fillText(String(n), spot.x + big * 1.25 + 3, spot.y);
    }
  }
  /** What sites() gathers for one picture, kept for the next. */
  private readonly crowd: { kind: number; x: number; y: number; n: number; first: CrisisFrame['contacts'][number]; ids: EntityId[] }[] = [];
  private readonly stand: { x: number; y: number; side: number }[] = [];

  private sign(ctx: CanvasRenderingContext2D, at: Projector, x: number, y: number, text: string, color: string, alpha: number): void {
    const { spot } = this;
    at.tile(x + 0.5, y + 0.5, 0, spot);
    ctx.globalAlpha = alpha * spot.shown;
    ctx.beginPath();
    ctx.arc(spot.x, spot.y, 8, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(6,11,18,0.8)';
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, spot.x, spot.y + 0.5);
  }

  /** Flights over everything else: an arrow where each is, how many, and the way it still has to go. */
  flights(ctx: CanvasRenderingContext2D, frame: Frame, theatre: CrisisFrame, at: Projector, amount: number, font: string): void {
    const { spot, point } = this;
    const tick = frame.state.tick - 1 + frame.alpha;
    for (const f of theatre.flights) {
      if (f.phase === 'ready') continue;
      const color = frame.colorOf(frame.state.players[f.side].id);
      flightAt(f, tick, Infinity, point);
      at.tile(point.x, point.z, point.high, spot);
      const [x, y, shown] = [spot.x, spot.y, spot.shown];
      if (shown < 0.05) continue;
      ctx.strokeStyle = color;
      if (f.phase === 'out') {
        const span = f.legEnd - f.legStart;
        const from = Math.max(tick, f.legStart);
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let i = 1; i <= 10; i++) {
          flightAt(f, from + ((f.legStart + span - from) * i) / 10, Infinity, point);
          at.tile(point.x, point.z, point.high, spot);
          ctx.lineTo(spot.x, spot.y);
        }
        ctx.globalAlpha = amount * shown * 0.75;
        ctx.lineWidth = 1.3;
        ctx.setLineDash([2, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
        if (spent(f.kind) || f.kind === 'strike_jet') {
          ctx.beginPath();
          ctx.arc(spot.x, spot.y, 5, 0, Math.PI * 2);
          ctx.moveTo(spot.x - 8, spot.y);
          ctx.lineTo(spot.x + 8, spot.y);
          ctx.moveTo(spot.x, spot.y - 8);
          ctx.lineTo(spot.x, spot.y + 8);
          ctx.stroke();
        }
      }
      // Which way it goes on the screen.
      flightAt(f, Math.min(tick + 4, f.phase === 'loiter' ? Infinity : f.legEnd), Infinity, point);
      at.tile(point.x, point.z, point.high, spot);
      const a = Math.atan2(spot.y - y, spot.x - x);
      const r = f.count >= 12 ? 8 : f.count >= 4 ? 7 : 6;
      ctx.globalAlpha = amount * shown;
      ctx.beginPath();
      for (const [turn, far] of [[0, 1.25], [2.5, 1], [Math.PI, 0.35], [-2.5, 1]]) ctx.lineTo(x + Math.cos(a + turn) * r * far, y + Math.sin(a + turn) * r * far);
      ctx.closePath();
      ctx.strokeStyle = 'rgba(6,11,18,0.9)';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
      if (f.count < 2) continue;
      ctx.font = `700 14px ${font}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(4,9,16,0.8)';
      ctx.strokeText(String(f.count), x + r + 3, y - 6);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(f.count), x + r + 3, y - 6);
    }
  }

  private readonly berths = new Berths();

  /** The countries of the theatre with whom they side, the largest first, and the lanes: the strait, which is the first of them, and those that are closed before anything else. */
  names(frame: Frame, theatre: CrisisFrame, at: Projector, names: number, scale: number, write: Letter): void {
    if (names < 0.02) return;
    const first = (i: number) => i === 0 || theatre.lanes[i].closed.some((c) => c);
    theatre.def.lanes.forEach((_, i) => first(i) && this.lane(theatre, i, at, names, scale, frame, write));
    for (const c of this.countries) this.country(c, frame, theatre, at, names, scale, write);
    theatre.def.lanes.forEach((_, i) => first(i) || this.lane(theatre, i, at, names, scale, frame, write));
  }

  private lane(theatre: CrisisFrame, i: number, at: Projector, names: number, scale: number, frame: Frame, write: Letter): void {
    const { spot } = this;
    const l = theatre.def.lanes[i];
    const { closed, forces } = theatre.lanes[i];
    const [ours, theirs] = [forces?.[theatre.side].ships ?? 0, forces?.[1 - theatre.side].ships ?? 0];
    const ships = ours + theirs > 0 && scale >= (closed[0] || closed[1] ? SHIPS_FROM.closed : SHIPS_FROM.open) ? `: you ${ours}, they ${theirs}` : '';
    const state = closed[theatre.side] ? ' closed to us' : closed[1 - theatre.side] ? ' closed to them' : '';
    const words = [...(ships ? [`${l.name}${state}${ships}`] : []), ...(state ? [`${l.name}${state}`] : []), l.name, l.name.replace(/^Strait of /, '')];
    at.tile(l.x + 0.5, l.y + 0.5, 0, spot);
    const [x, y, alpha] = [spot.x, spot.y, names * spot.shown];
    const size = 15;
    const laneColor = laneInk(closed, theatre.side, frame);
    // Round the ring: under it, over it, beside it, and a line further away.
    const off = Math.max(9, l.radius * scale) + 10;
    const round = (text: string, n: number) => {
      const half = (text.length * size * LETTER) / 2;
      const [dx, dy] = ROUND[n];
      return [x + dx * (dy === 0 ? off + half : half), y + Math.sign(dy) * (off + (Math.abs(dy) - 1) * size * 1.3)] as const;
    };
    this.berths.put(l.id, words, (text) => (i > 0 ? CLOSE_BY : (text.length > l.name.length ? NEAR : ROUND).length), round, frame.nowMs, (text, tx, ty) => write(text, tx, ty, size, closed[theatre.side] ? '#ffb3a0' : '#d3f1ff', alpha, laneColor));
  }

  private country(c: Country, frame: Frame, theatre: CrisisFrame, at: Projector, names: number, scale: number, write: Letter): void {
    const { spot } = this;
    const side = leaning(c.zone, ZONE_HOME, theatre.def.states, theatre.states);
    const leans = side < 0 ? '#d8d2c0' : `#${this.tint.set(frame.colorOf(frame.state.players[side].id)).lerp(WHITE, 0.45).getHexString()}`;
    const wide = Math.sqrt(c.size) * scale;
    // "United Arab Emirates" is "Emirates" where there is little room, as in the names of its bases.
    const parts = c.name.split(' ');
    const words = parts.length > 2 ? [c.name, parts[parts.length - 1]] : [c.name];
    const small = wide < 34;
    const size = small ? 14 : wide > 170 ? 21 : 17;
    // No room on its own ground: beside it, in the colour of whose friend it is.
    const inside = small ? 0 : c.inside.length;
    let alpha = 0;
    const place = (text: string, n: number) => {
      const [tx, ty] = n < inside ? c.inside[n] : [c.x, c.y];
      at.tile(tx, ty, 0, spot);
      alpha = names * spot.shown;
      if (n < inside) return [spot.x, spot.y] as const;
      const [dx, dy] = BESIDE[n - inside];
      return [spot.x + dx * (10 + (text.length * size * LETTER) / 2), spot.y + dy] as const;
    };
    const stands = this.berths.put(c.zone, words, () => inside + BESIDE.length, place, frame.nowMs, (text, x, y) => write(text, x, y, size, small ? leans : '#f6f8fb', alpha));
    if (!stands || small || ZONE_HOME.includes(c.zone)) return;
    write(side < 0 ? 'Neutral' : side === theatre.side ? 'With us' : 'Against us', stands[0], stands[1] + 17, 14, leans, alpha);
  }
}

/**
 * Places round the ring of a lane, in half widths of the name and lines from the ring. Those to the left come last and are for the name
 * alone: a long line there would stand on another sea or country.
 */
const LINES = [1, 2, 3];
const NEAR: readonly (readonly [dx: number, dy: number])[] = [[0, 1], [0, -1], [0.9, 1], [0.9, -1], [1, 0], ...LINES.slice(1).flatMap((n) => [[0, n], [0, -n], [0.9, n], [0.9, -n]] as const)];
const ROUND = [...NEAR, [-1, 0] as const, ...LINES.flatMap((n) => [[-0.9, n], [-0.9, -n]] as const)];
/** Only the strait, on which the war turns, has its name further off than this; another sea goes without one before it is written on a country. */
const CLOSE_BY = 5;
/** Places beside a small country: half widths of the name, and pixels down. */
const BESIDE: readonly (readonly [dx: number, dy: number])[] = [[0, 16], [0, -16], [-1, 0], [1, 0], [-1, 16], [1, 16], [-1, -16], [1, -16], [0, 32], [0, -32], [-1, 32], [1, 32], [-1, -32], [1, -32]];
/** The ring of a lane and the edge of its name: closed to us, closed to them, or open. */
const laneInk = (closed: readonly boolean[], side: 0 | 1, frame: Frame): string => (closed[side] ? '#ff6a4d' : closed[1 - side] ? frame.colorOf(frame.state.players[side].id) : '#9fe3ff');
const WHITE = new Color(1, 1, 1);
/** Ships, or launchers, this near each other on the screen are one badge. */
const CROWD_PX = 25;
/** Below this share of its hp a base is out of action. */
const DOWN = 40;
/** What stands beside a base and guards it. */
const SMALL: ReadonlySet<string> = new Set(['sam_point', 'sam_medium', 'sam_long', 'early_radar', 'sea_post']);
