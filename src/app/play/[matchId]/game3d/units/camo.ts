/** How each nation paints its army: three camouflage tones for its climate, and the dust its roads leave on it. */

import { Color, Vector3 } from 'three';
import { COUNTRY_IDS, type PlayableCountryId } from '@/config/countries';

/** Pattern shapes, as the shader numbers them. */
const PATTERN = { blotch: 0, digital: 1, bands: 2 } as const;

interface CamoScheme {
  /** Main tone, second, third. */
  tones: readonly [number, number, number];
  /** Share of the surface the second and third tones cover, 0..1. */
  cover: readonly [number, number];
  pattern: keyof typeof PATTERN;
  dust: number;
}

/** Fighting climates: temperate forest, arid plateau, jungle, taiga and steppe, outback. */
const SCHEMES: Readonly<Record<PlayableCountryId, CamoScheme>> = {
  usa: { tones: [0xa08a64, 0x7a6a4a, 0x5a5b45], cover: [0.3, 0.14], pattern: 'blotch', dust: 0x9a8461 },
  germany: { tones: [0x4a5638, 0x5a4431, 0x23251f], cover: [0.36, 0.2], pattern: 'blotch', dust: 0x857559 },
  china: { tones: [0x6b7348, 0x3f4c30, 0x8f8559], cover: [0.38, 0.22], pattern: 'digital', dust: 0x8f7d5c },
  australia: { tones: [0x8a7547, 0x5b5a35, 0x4a3524], cover: [0.36, 0.2], pattern: 'blotch', dust: 0xa06a40 },
  united_kingdom: { tones: [0x55603f, 0x23261f, 0x4d5638], cover: [0.38, 0.1], pattern: 'bands', dust: 0x776a51 },
  japan: { tones: [0x4f5c3c, 0x5d4632, 0x46533a], cover: [0.42, 0.08], pattern: 'blotch', dust: 0x7d6e55 },
  brazil: { tones: [0x4b5a33, 0x2f3a22, 0x6a5a36], cover: [0.4, 0.2], pattern: 'bands', dust: 0x8f5c3a },
  russia: { tones: [0x59634b, 0x8b8a70, 0x2f362c], cover: [0.28, 0.2], pattern: 'blotch', dust: 0x7f7460 },
  iran: { tones: [0xb0976b, 0x82683f, 0x6d6a48], cover: [0.34, 0.16], pattern: 'digital', dust: 0xb59a72 },
};

export const CAMO_COUNT = COUNTRY_IDS.length;

export function camoIndex(countryId: string): number {
  return Math.max(0, COUNTRY_IDS.indexOf(countryId as PlayableCountryId));
}

/** Four colours per nation (tones, dust) for the shader, and (cover 2, cover 3, pattern) per nation. */
export function camoUniforms(): { tones: Vector3[]; shapes: Vector3[] } {
  const tones: Vector3[] = [];
  const shapes: Vector3[] = [];
  const c = new Color();
  for (const id of COUNTRY_IDS) {
    const s = SCHEMES[id];
    for (const hex of [...s.tones, s.dust]) {
      c.set(hex);
      tones.push(new Vector3(c.r, c.g, c.b));
    }
    shapes.push(new Vector3(s.cover[0], s.cover[1], PATTERN[s.pattern]));
  }
  return { tones, shapes };
}
