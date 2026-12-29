/**
 * Where a nation's own roofs and towers go on each type, and its finishes for the shader. The nations themselves
 * are data in src/config/architecture.ts.
 */

import { Color, DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three';
import { ARCHITECTURE, ARCHITECTURE_IDS, type Architecture, type Finish, type Landmark, type RoofForm } from '@/config/architecture';
import { COUNTRIES } from '@/config/countries';
import type { StructureTypeId } from './kinds';
import { LAYER, ROLE, type Fit, type LayerName } from './kit';
import { ROOFS } from './modelsNation';
import { PLAIN, mechanismOf, type Mechanism } from './silo';

/** Row of a nation in the style texture; 0 = nobody's (the neutral buildings), as the models are painted. */
export const styleOf = (countryId: string | undefined): number => (ARCHITECTURE_IDS as readonly string[]).indexOf(countryId ?? '') + 1;
export const STYLES = ARCHITECTURE_IDS.length + 1;
export const styleAt = (row: number): Architecture | undefined => (row ? ARCHITECTURE[ARCHITECTURE_IDS[row - 1]] : undefined);

/** What stands in the silo of that nation's superweapon site; `own`: with the nation's own weapons switched on. */
export const mechanismAt = (row: number, own = false): Mechanism => (row ? WORKS[own ? 'own' : 'common'][row - 1] : PLAIN);
const worksOf = (own: boolean) => ARCHITECTURE_IDS.map((id) => mechanismOf(COUNTRIES[id].superweapon.id, own));
const WORKS = { common: worksOf(false), own: worksOf(true) };

interface FlatRoof {
  readonly x: number;
  readonly z: number;
  readonly w: number;
  readonly d: number;
  readonly y: number;
}

/** The flat roofs of each type that take a nation's own roof: centre, size and height. */
const FLAT_ROOFS: Readonly<Partial<Record<StructureTypeId, readonly FlatRoof[]>>> = {
  construction_yard: [{ x: -0.28, z: -0.88, w: 2.24, d: 1.02, y: 0.79 }],
  power_plant: [{ x: 0.42, z: 0.34, w: 1.0, d: 0.86, y: 0.6 }],
  barracks: [
    { x: -0.08, z: -0.6, w: 1.72, d: 0.62, y: 0.7 },
    { x: -0.68, z: 0.09, w: 0.52, d: 0.68, y: 0.7 },
  ],
  refinery: [{ x: -0.5, z: -0.56, w: 0.5, d: 0.5, y: 1.14 }],
  war_factory: [{ x: 1.1, z: -0.62, w: 0.62, d: 1.5, y: 0.7 }],
  naval_yard: [{ x: -1.1, z: -0.72, w: 0.68, d: 1.4, y: 0.935 }],
  tech_center: [{ x: 0.16, z: -0.2, w: 0.94, d: 0.92, y: 1.18 }],
  superweapon_site: [{ x: 0, z: 1.22, w: 0.8, d: 0.4, y: 0.33 }],
};

export interface Stand {
  readonly x: number;
  readonly z: number;
  readonly y: number;
  readonly scale: number;
}

/** Clear ground in the yard for the nation's tower. */
export const STANDS: Readonly<Partial<Record<StructureTypeId, Stand>>> = {
  construction_yard: { x: 0.24, z: 1.24, y: 0.045, scale: 1 },
  barracks: { x: 0.4, z: 0.14, y: 0.045, scale: 0.85 },
  naval_yard: { x: -0.24, z: -1.1, y: 0.18, scale: 1.1 },
  tech_center: { x: -0.78, z: -0.6, y: 0.045, scale: 0.9 },
};

/** Where the roof form goes on a type: one piece, or bays side by side along the longer way. */
export function roofFits(type: StructureTypeId, form: RoofForm): Fit[] {
  const { pitch, most, eaves, bay } = ROOFS[form];
  return (FLAT_ROOFS[type] ?? []).flatMap((r): Fit[] => {
    const turned = r.d > r.w;
    const [long, short] = turned ? [r.d, r.w] : [r.w, r.d];
    const n = bay ? Math.max(1, Math.round(long / (short * bay))) : 1;
    const step = long / n;
    const sy = Math.min(most, pitch * Math.min(short, bay ? Math.max(step, short * 0.6) : short));
    return Array.from({ length: n }, (_, i) => {
      const off = (i + 0.5 - n / 2) * step;
      const [across, along] = [short + eaves * 2, step + (bay ? 0 : eaves * 2)];
      return { x: r.x + (turned ? 0 : off), y: r.y, z: r.z + (turned ? off : 0), sx: turned ? across : along, sy, sz: turned ? along : across, turned };
    });
  });
}

export function standFit(type: StructureTypeId): Fit | null {
  const s = STANDS[type];
  return s ? { x: s.x, y: s.y, z: s.z, sx: s.scale, sy: s.scale, sz: s.scale, turned: false } : null;
}

export type { Landmark, RoofForm };

const FINISH_ROLES = { cladding: ROLE.cladding, walls: ROLE.walls, roof: ROLE.roof, trim: ROLE.trim } as const;
/** Texels per row: one per role (colour, texture layer or -1 = as modelled); the first says whether roofs are covered. */
export const STYLE_WIDTH = 8;

export function styleTexture(): DataTexture {
  const data = new Float32Array(STYLE_WIDTH * STYLES * 4);
  const c = new Color();
  for (let row = 1; row < STYLES; row++) {
    const a = styleAt(row)!;
    const put = (role: number, tint: string, layer: number) => data.set([...c.set(tint).toArray(), layer], (row * STYLE_WIDTH + role) * 4);
    data[row * STYLE_WIDTH * 4] = 1;
    for (const [name, role] of Object.entries(FINISH_ROLES)) {
      const f: Finish = a[name as keyof typeof FINISH_ROLES];
      put(role, f.tint, LAYER[f.material satisfies LayerName]);
    }
    put(ROLE.field, a.field, -1);
    put(ROLE.ground, a.ground, -1);
  }
  const t = new DataTexture(data, STYLE_WIDTH, STYLES, RGBAFormat, FloatType);
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
}
