/** The nations on the globe, playable or fought over: borders as a signed distance field, capitals, and which one is where. */

import { DataTexture, LinearFilter, NearestFilter, RedFormat, RepeatWrapping, UnsignedByteType } from 'three';
import { COUNTRY_FACTS } from '@/config/countryFacts';
import { COUNTRY_IDS, PLAYABLE_COUNTRY_IDS, type PlayableCountryId } from '@/config/countries';
import { COUNTRY_MAP_IDS, WORLD_MAP_ID, type EarthMapId } from '@/config/maps/catalog';
import type { LonLat } from './place';

const D = Math.PI / 180;
const wrap = (x: number) => ((x % WIDTH) + WIDTH) % WIDTH;
const KM_PER_DEGREE = 111.2;
const WIDTH = 4096;
const HEIGHT = 2048;
/** Distances are kept up to this far from a border. */
export const BORDER_REACH_KM = 220;
/** Exact this close to a border; farther out, where only the glow reads them, from a coarser outline. */
const EXACT_KM = 32;
const COARSE_DEG = 0.35;
/** The globe draws at most this many nations (size of the shader's glow table). */
export const MAX_NATIONS = 16;

type Ring = readonly LonLat[];

/** The ring without the points closer than COARSE_DEG to the last one kept. */
function coarse(ring: Ring): Ring {
  const out: LonLat[] = [];
  ring.forEach((p, i) => {
    const last = out[out.length - 1];
    if (!last || i === ring.length - 1 || Math.hypot(p[0] - last[0], p[1] - last[1]) >= COARSE_DEG) out.push(p);
  });
  return out;
}

/** The ring with longitudes that run on past 180 degrees instead of jumping back. */
function unwrapped(ring: Ring): Ring {
  let shift = 0;
  return ring.map(([lon, lat], i) => {
    if (i > 0) shift -= Math.round((lon - ring[i - 1][0]) / 360) * 360;
    return [lon + shift, lat];
  });
}

/** public/geo/nations.json: outline rings per ISO alpha-3. */
export type NationOutlines = Readonly<Record<string, readonly Ring[]>>;

export interface Nation {
  readonly id: PlayableCountryId;
  readonly iso3: string;
  readonly capital: LonLat;
  /** Shown at rest and open to a click; the others light up only as the country of a battle. */
  readonly playable: boolean;
}

const isPlayable = (id: PlayableCountryId) => (PLAYABLE_COUNTRY_IDS as readonly PlayableCountryId[]).includes(id);

export const NATIONS: readonly Nation[] = COUNTRY_IDS.map((id) => ({ id, playable: isPlayable(id), iso3: COUNTRY_FACTS[id].iso3, capital: COUNTRY_FACTS[id].capitalLonLat }));
if (NATIONS.length > MAX_NATIONS) throw new Error(`globe: raise MAX_NATIONS to ${NATIONS.length}`);

/** The nation whose land the battle on a country's map is on; the world map and those of World Crisis are on many. */
export function homeOf(map: EarthMapId): PlayableCountryId | null {
  if (map === WORLD_MAP_ID || !(COUNTRY_MAP_IDS as readonly string[]).includes(map)) return null;
  const home = NATIONS.find((n) => n.iso3.toLowerCase() === map);
  if (!home) throw new Error(`globe: no nation for the map ${map}`);
  return home.id;
}

/** What NationField is made from: per texel the distance to a border, whose it is, and whose land it is in. */
export interface NationChart {
  readonly distance: Uint8Array<ArrayBuffer>;
  readonly owner: Uint8Array<ArrayBuffer>;
  readonly inside: Uint8Array<ArrayBuffer>;
}

export class NationField {
  /** Red: 0.5 on the border, 1 deep inside, 0 far outside. */
  readonly distance: DataTexture;
  /** Red: (index in NATIONS + 1) / 255 of the nation this point is in or near. */
  readonly owner: DataTexture;
  private readonly inside: Uint8Array;

  constructor({ distance, owner, inside }: NationChart) {
    this.inside = inside;
    this.distance = field(distance, true);
    this.owner = field(owner, false);
  }

  /** The nation whose land is at a place, or null. */
  at(lon: number, lat: number): Nation | null {
    const x = Math.floor(((((lon + 180) % 360) + 360) % 360) / 360 * WIDTH) % WIDTH;
    const y = Math.min(HEIGHT - 1, Math.max(0, Math.floor(((90 - lat) / 180) * HEIGHT)));
    return NATIONS[this.inside[y * WIDTH + x] - 1] ?? null;
  }

  dispose(): void {
    this.distance.dispose();
    this.owner.dispose();
  }
}

export function chartNations(outlinesByIso: NationOutlines): NationChart {
  const outlines = NATIONS.map(({ iso3 }) => {
    const rings = outlinesByIso[iso3];
    if (!rings) throw new Error(`nations.json has no outline for ${iso3}`);
    return rings.map(unwrapped);
  });
  const n = WIDTH * HEIGHT;
  const inside = new Uint8Array(n);
  const near = new Float32Array(n).fill(BORDER_REACH_KM);
  const owner = new Uint8Array(n);
  outlines.forEach((rings, i) => fill(rings, i + 1, inside));
  outlines.forEach((rings, i) => {
    for (const ring of rings) stroke(ring, i + 1, 0, EXACT_KM, near, owner);
  });
  outlines.forEach((rings, i) => {
    for (const ring of rings) stroke(coarse(ring), i + 1, EXACT_KM, BORDER_REACH_KM, near, owner);
  });
  const distance = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (inside[i]) owner[i] = inside[i];
    const d = near[i] / BORDER_REACH_KM;
    distance[i] = Math.round(127.5 + (inside[i] ? d : -d) * 127.5);
  }
  return { distance, owner, inside };
}

/** Even-odd scanline fill at texel centres. */
function fill(rings: readonly Ring[], id: number, inside: Uint8Array): void {
  const crossings: number[][] = Array.from({ length: HEIGHT }, () => []);
  const row = (lat: number) => ((90 - lat) / 180) * HEIGHT - 0.5;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      const last = Math.min(HEIGHT, Math.ceil(Math.max(row(yi), row(yj))));
      for (let y = Math.max(0, Math.ceil(Math.min(row(yi), row(yj)))); y < last; y++) {
        const lat = 90 - ((y + 0.5) / HEIGHT) * 180;
        crossings[y].push(((xj - xi) * (lat - yi)) / (yj - yi) + xi);
      }
    }
  }
  crossings.forEach((at, y) => {
    at.sort((a, b) => a - b);
    for (let c = 0; c + 1 < at.length; c += 2) {
      const from = Math.ceil(((at[c] + 180) / 360) * WIDTH - 0.5);
      const to = Math.floor(((at[c + 1] + 180) / 360) * WIDTH - 0.5);
      for (let x = from; x <= to; x++) inside[y * WIDTH + wrap(x)] = id;
    }
  });
}

/** Distance to a border, for the texels between `from` and `to` kilometres from it. */
function stroke(ring: Ring, id: number, from: number, to: number, near: Float32Array, owner: Uint8Array): void {
  const reachY = to / KM_PER_DEGREE;
  for (let k = 0; k + 1 < ring.length; k++) {
    const a = ring[k];
    const b = ring[k + 1];
    // Edges that only cut a country at the antimeridian are not borders.
    if (Math.abs(Math.abs(a[0]) - 180) < 0.06 && Math.abs(Math.abs(b[0]) - 180) < 0.06) continue;
    const squeeze = Math.max(0.12, Math.cos(((a[1] + b[1]) / 2) * D));
    const reachX = reachY / squeeze;
    const y0 = Math.max(0, Math.floor(((90 - Math.max(a[1], b[1]) - reachY) / 180) * HEIGHT));
    const y1 = Math.min(HEIGHT - 1, Math.ceil(((90 - Math.min(a[1], b[1]) + reachY) / 180) * HEIGHT));
    const x0 = Math.floor(((Math.min(a[0], b[0]) - reachX + 180) / 360) * WIDTH);
    const x1 = Math.ceil(((Math.max(a[0], b[0]) + reachX + 180) / 360) * WIDTH);
    const bx = (b[0] - a[0]) * squeeze;
    const by = b[1] - a[1];
    const len2 = bx * bx + by * by || 1e-9;
    for (let y = y0; y <= y1; y++) {
      const py = 90 - ((y + 0.5) / HEIGHT) * 180 - a[1];
      for (let x = x0; x <= x1; x++) {
        const i = y * WIDTH + wrap(x);
        if (near[i] <= from) continue;
        const px = (((x + 0.5) / WIDTH) * 360 - 180 - a[0]) * squeeze;
        const t = Math.min(1, Math.max(0, (px * bx + py * by) / len2));
        const dx = px - bx * t;
        const dy = py - by * t;
        const km = Math.max(from, Math.sqrt(dx * dx + dy * dy) * KM_PER_DEGREE);
        if (km < near[i]) {
          near[i] = km;
          owner[i] = id;
        }
      }
    }
  }
}

function field(data: Uint8Array<ArrayBuffer>, smooth: boolean): DataTexture {
  const t = new DataTexture(data, WIDTH, HEIGHT, RedFormat, UnsignedByteType);
  t.magFilter = t.minFilter = smooth ? LinearFilter : NearestFilter;
  t.wrapS = RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  // Never changed again: the graphics card has the only copy that is needed.
  t.onUpdate = () => {
    (t.image as { data: unknown }).data = null;
  };
  return t;
}
