/**
 * Team (slot) colours and shape glyphs shared by the lobby and the game renderer.
 * A spawn / team is always shown with its colour AND its glyph, so it never relies on colour alone.
 * Pure TS: no React.
 */

export const SLOT_COLORS: readonly string[] = [
  '#3b82f6', // blue
  '#ef4444', // red
  '#22c55e', // green
  '#eab308', // yellow
  '#a855f7', // purple
  '#f97316', // orange
  '#14b8a6', // teal
  '#ec4899', // pink
];

export function slotColor(slot: number): string {
  return SLOT_COLORS[((slot % SLOT_COLORS.length) + SLOT_COLORS.length) % SLOT_COLORS.length];
}

/**
 * The slot whose team colour a nation wears in a match, seen by the local nation `mine` (its own
 * slot, undefined for a spectator): the local nation always wears slot 0's colour, swapped with
 * whoever holds slot 0. Shared by the match renderer and the DEPLOYING screen (playtest 13).
 */
export function displaySlot(slot: number, mine: number | undefined): number {
  if (mine === undefined || mine === 0) return slot;
  return slot === mine ? 0 : slot === 0 ? mine : slot;
}

/**
 * Own / ally / enemy palette for the match's relation colour mode (C key), also used by DEPLOYING. Blue, teal and red stay
 * apart for eyes that see no red or no green (__checks__/colourSight.ts), which green and red do not.
 */
export type RelationColour = 'self' | 'ally' | 'leaving' | 'enemy';
export const RELATION_COLORS: Readonly<Record<RelationColour, string>> = {
  self: '#3b82f6',
  ally: '#2dd4bf',
  /** The --warn token's orange: a leaving ally looks alike in the HUD, on units and on buildings. */
  leaving: '#fb923c',
  enemy: '#ef4444',
};
/** The same sides as small marks: rings, triangles, dots and pips over the picture, a shade lighter to be seen there. */
export const RELATION_MARKS: Readonly<Record<RelationColour, string>> = { self: '#60a5fa', ally: '#5eead4', leaving: '#fb923c', enemy: '#f87171' };

export const GLYPH_IDS = ['circle', 'square', 'triangle', 'diamond', 'hexagon', 'star', 'cross', 'ring'] as const;
export type GlyphId = (typeof GLYPH_IDS)[number];

/** Shape per slot (0 circle, 1 square, 2 triangle, 3 diamond, 4 hexagon, 5 star, 6 cross, 7 ring). */
export const SLOT_GLYPHS: readonly GlyphId[] = GLYPH_IDS;

export function slotGlyph(slot: number): GlyphId {
  return SLOT_GLYPHS[((slot % SLOT_GLYPHS.length) + SLOT_GLYPHS.length) % SLOT_GLYPHS.length];
}

/** Human-readable slot label, e.g. "Slot 2 (blue square)". */
export const SLOT_COLOR_NAMES: readonly string[] = ['blue', 'red', 'green', 'yellow', 'purple', 'orange', 'teal', 'pink'];

export function slotLabel(slot: number): string {
  const i = ((slot % 8) + 8) % 8;
  return `Slot ${slot + 1} (${SLOT_COLOR_NAMES[i]} ${slotGlyph(slot)})`;
}

/**
 * Glyph outlines as polygons in a unit box centred on 0,0 (radius 1). `circle` and `ring` are drawn
 * as arcs; `cross` is a plus-shaped polygon. Used by both the SVG glyph and the canvas map.
 */
export function glyphPolygon(g: GlyphId): ReadonlyArray<readonly [number, number]> | null {
  switch (g) {
    case 'square':
      return [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]];
    case 'triangle':
      return [[0, -1], [0.95, 0.75], [-0.95, 0.75]];
    case 'diamond':
      return [[0, -1], [1, 0], [0, 1], [-1, 0]];
    case 'hexagon':
      return Array.from({ length: 6 }, (_, i) => {
        const a = (Math.PI / 3) * i - Math.PI / 2;
        return [Math.cos(a), Math.sin(a)] as const;
      });
    case 'star':
      return Array.from({ length: 10 }, (_, i) => {
        const a = (Math.PI / 5) * i - Math.PI / 2;
        const r = i % 2 === 0 ? 1 : 0.45;
        return [Math.cos(a) * r, Math.sin(a) * r] as const;
      });
    case 'cross':
      return [
        [-0.3, -1], [0.3, -1], [0.3, -0.3], [1, -0.3], [1, 0.3], [0.3, 0.3],
        [0.3, 1], [-0.3, 1], [-0.3, 0.3], [-1, 0.3], [-1, -0.3], [-0.3, -0.3],
      ];
    default:
      return null;
  }
}

/**
 * Muted camo tones for player insignia (docs/player-flows.md 9.4): olive, khaki, field grey, slate,
 * sand, bronze, moss, steel. Low saturation on purpose: an insignia never reads as a team colour.
 */
export const CAMO_TONES: readonly string[] = ['#6b7a4f', '#8a7d5a', '#6f747a', '#55677a', '#a08f6c', '#8a6a48', '#5a6b55', '#7b8794'];
