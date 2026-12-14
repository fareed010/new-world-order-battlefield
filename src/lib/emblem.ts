/**
 * Insignia parts (docs/player-flows.md D4, 9.4): deterministic from {callSign, seed}, each part
 * overridable. Pure; the SVG lives in src/app/identity/Insignia.tsx. Other players' insignia use seed 0
 * and no overrides (no protocol field), so everyone sees the same mark for a call sign.
 */
import { CAMO_TONES } from '@/app/components/slotColors';
import { EMBLEM_DEVICES, EMBLEM_FRAMES, type EmblemDevice, type EmblemFrame, type EmblemOverride } from './profile';

/** Unit sprites an insignia may carry as a faint silhouette (existing art in public/sprites). */
export const EMBLEM_SPRITES = ['rifleman', 'rocket_trooper', 'light_tank', 'heavy_tank', 'artillery', 'recon_buggy', 'attack_helicopter', 'destroyer'] as const;

export interface EmblemParts {
  frame: EmblemFrame;
  device: EmblemDevice;
  /** Index into CAMO_TONES. */
  tone: number;
  toneColor: string;
  /** A unit sprite id, or null for none. */
  sprite: string | null;
  /** Two-letter stencil mark from the call sign. */
  mark: string;
}

/** FNV-1a, 32 bit. */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Two letters: the initials of the first two words, else the first two letters. */
export function stencilMark(callSign: string): string {
  const words = callSign.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  const letters = words.filter((w) => /[A-Z]/.test(w));
  if (letters.length >= 2) return letters[0][0] + letters[1][0];
  const w = letters[0] ?? words[0] ?? '??';
  const digits = words.find((x) => /^\d+$/.test(x));
  return (w[0] + (digits ? digits[0] : (w[1] ?? w[0]))).slice(0, 2);
}

export function emblemParts(callSign: string, override?: EmblemOverride | null): EmblemParts {
  const seed = override?.seed ?? 0;
  const h = fnv1a(`${callSign.toUpperCase()}|${seed}`);
  const pick = (shift: number, n: number) => ((h >>> shift) ^ (h >>> (shift + 11))) % n;
  const tone = override?.tone ?? pick(0, CAMO_TONES.length);
  const spriteIx = pick(9, EMBLEM_SPRITES.length + 2);
  return {
    frame: override?.frame ?? EMBLEM_FRAMES[pick(3, EMBLEM_FRAMES.length)],
    device: override?.device ?? EMBLEM_DEVICES[pick(6, EMBLEM_DEVICES.length)],
    tone,
    toneColor: CAMO_TONES[tone % CAMO_TONES.length],
    sprite: override && 'sprite' in override && override.sprite !== undefined ? override.sprite : spriteIx < EMBLEM_SPRITES.length ? EMBLEM_SPRITES[spriteIx] : null,
    mark: stencilMark(callSign),
  };
}
