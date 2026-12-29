/** The winner's colours and emblem over the country the battle was for, drawn over the 3D globe. */

import { Quaternion, Vector3 } from 'three';
import { COUNTRY_FACTS } from '@/config/countryFacts';
import { nationAccent } from '@/app/theme/nations';
import type { EarthSeat } from '../game3d/contract';

type Ring = readonly (readonly [lon: number, lat: number])[];

const D = Math.PI / 180;
/** Islands and corners smaller than this (pixels) have no room for the emblem's middle. */
const LEAST = 6;
const SHEEN_PX = 90;

export interface BannerLook {
  w: number;
  h: number;
  nowMs: number;
  /** 0..1. */
  spread: number;
  won: boolean;
  /** Nothing lies over the picture: under the report the emblem would show in pieces. */
  bare: boolean;
}

/** The emblem's square in the middle of the country, null where the picture would cut it off: a piece of it looks like something broken. */
export function emblemPlace({ x0, y0, x1, y1 }: { x0: number; y0: number; x1: number; y1: number }, w: number, h: number): { x: number; y: number; size: number } | null {
  const size = Math.min(x1 - x0, y1 - y0, w, h) * 0.5;
  const [x, y] = [(x0 + x1 - size) / 2, (y0 + y1 - size) / 2];
  return x >= 0 && y >= 0 && x + size <= w && y + size <= h ? { x, y, size } : null;
}

export class VictoryBanner {
  private rings: readonly Ring[] = [];
  private largest = 0;
  private emblem: HTMLImageElement | null = null;
  private readonly color: string;
  private readonly seat: EarthSeat = { lon: 0, lat: 0, at: new Vector3(), turn: new Quaternion(), fov: 45, sun: new Vector3() };
  private readonly back = new Quaternion();
  private readonly point = new Vector3();
  private readonly screen = { x: 0, y: 0 };

  /** `mapId`: a country map is that country; anywhere else the banner goes over the winner's own. */
  constructor(mapId: string, winnerCountry: string, emblemSvg: string | null) {
    this.color = nationAccent(winnerCountry);
    const facts: Readonly<Record<string, { iso3: string } | undefined>> = COUNTRY_FACTS;
    const own = facts[winnerCountry]?.iso3;
    void fetch('/geo/nations.json')
      .then((r) => (r.ok ? r.json() : {}))
      .then((all: Record<string, Ring[] | undefined>) => {
        this.rings = all[mapId.toUpperCase()] ?? (own ? all[own] : undefined) ?? [];
        this.largest = this.rings.reduce((best, r, i) => (area(r) > area(this.rings[best]) ? i : best), 0);
      })
      .catch(() => undefined);
    if (emblemSvg) {
      this.emblem = new Image();
      this.emblem.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(emblemSvg)}`;
    }
  }

  draw(ctx: CanvasRenderingContext2D, seatOf: (out: EarthSeat) => void, { w, h, nowMs, spread, won, bare }: BannerLook): void {
    if (!this.rings.length || spread <= 0) return;
    const { seat } = this;
    seatOf(seat);
    this.back.copy(seat.turn).invert();
    const f = h / 2 / Math.tan((seat.fov * D) / 2);
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    const path = new Path2D();
    this.rings.forEach((ring, i) => {
      let started = false;
      for (const [lon, lat] of ring) {
        if (!this.place(lon * D, lat * D, f, w, h)) continue;
        const { x, y } = this.screen;
        if (started) path.lineTo(x, y);
        else path.moveTo(x, y);
        started = true;
        if (i !== this.largest) continue;
        [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
      }
      if (started) path.closePath();
    });
    if (x1 - x0 < LEAST) return;
    const cy = (y0 + y1) / 2;
    const wide = Math.max(x1 - x0, y1 - y0);

    ctx.save();
    // It unrolls from the hoist to the fly, along a wavering edge.
    ctx.beginPath();
    const edge = x0 - wide * 0.1 + (x1 - x0 + wide * 0.2) * spread;
    ctx.moveTo(0, 0);
    for (let i = 0; i <= 24; i++) {
      const y = (h * i) / 24;
      ctx.lineTo(spread < 1 ? edge + Math.sin(y * 0.03 + nowMs * 0.006) * wide * 0.03 : w, y);
    }
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.clip();

    ctx.save();
    ctx.clip(path);
    ctx.globalAlpha = won ? 0.86 : 0.5;
    ctx.fillStyle = this.color;
    ctx.fillRect(0, 0, w, h);
    // Folds of cloth, running along it.
    ctx.globalAlpha = 1;
    const drift = nowMs * 0.028;
    for (let x = x0 - SHEEN_PX * 2 + (drift % SHEEN_PX); x < x1 + SHEEN_PX; x += SHEEN_PX) {
      const fold = ctx.createLinearGradient(x, cy, x + SHEEN_PX, cy + SHEEN_PX * 0.35);
      fold.addColorStop(0, 'rgba(4,10,18,0)');
      fold.addColorStop(0.35, 'rgba(4,10,18,0.34)');
      fold.addColorStop(0.62, 'rgba(255,255,255,0.2)');
      fold.addColorStop(1, 'rgba(4,10,18,0)');
      ctx.fillStyle = fold;
      ctx.fillRect(x, 0, SHEEN_PX, h);
    }
    ctx.restore();

    ctx.lineJoin = 'round';
    ctx.strokeStyle = this.color;
    ctx.globalAlpha = won ? 0.35 : 0.2;
    ctx.lineWidth = 7;
    ctx.stroke(path);
    ctx.globalAlpha = won ? 1 : 0.7;
    ctx.strokeStyle = '#f4f7fb';
    ctx.lineWidth = 1.4;
    ctx.stroke(path);
    const mark = bare ? emblemPlace({ x0, y0, x1, y1 }, w, h) : null;
    if (mark && this.emblem?.complete && this.emblem.naturalWidth) {
      ctx.globalAlpha = won ? 0.95 : 0.6;
      ctx.shadowColor = 'rgba(4,10,18,0.7)';
      ctx.shadowBlur = 10;
      ctx.drawImage(this.emblem, mark.x, mark.y, mark.size, mark.size);
    }
    ctx.restore();
  }

  /** A place on Earth to `screen`; false behind the horizon. */
  private place(lon: number, lat: number, f: number, w: number, h: number): boolean {
    const { seat, point } = this;
    const [turn, cos, sin] = [lon - seat.lon, Math.cos(lat), Math.sin(lat)];
    const [cos0, sin0] = [Math.cos(seat.lat), Math.sin(seat.lat)];
    point.set(cos * Math.sin(turn), sin * sin0 + cos * cos0 * Math.cos(turn), cos * sin0 * Math.cos(turn) - sin * cos0);
    if (point.dot(seat.at) < 1) return false;
    point.sub(seat.at).applyQuaternion(this.back);
    if (point.z >= 0) return false;
    this.screen.x = w / 2 - (point.x / point.z) * f;
    this.screen.y = h / 2 + (point.y / point.z) * f;
    return true;
  }
}

function area(ring: Ring): number {
  let sum = 0;
  ring.forEach(([x, y], i) => {
    const [px, py] = ring[(i || ring.length) - 1];
    sum += (px * y - x * py) * Math.cos(y * D);
  });
  return Math.abs(sum) / 2;
}
