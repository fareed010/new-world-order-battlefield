import { GLYPH_SHAPES } from './glyphs';

/** A square power, role or command glyph. Decorative: its name is always printed or in the button's label. */
export default function Glyph({ id, className = 'h-5 w-5' }: { id: string; className?: string }) {
  const shape = GLYPH_SHAPES[id];
  if (!shape) return null;
  return (
    <svg viewBox="0 0 24 24" aria-hidden fill="currentColor" className={`shrink-0 ${className}`}>
      {shape}
    </svg>
  );
}
