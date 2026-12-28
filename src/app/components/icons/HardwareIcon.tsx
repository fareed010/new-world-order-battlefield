import { ARMS } from '@/app/arsenal';
import { STRUCTURE_SHAPES } from './structures';
import { UNIT_SHAPES } from './units';

/**
 * Side-view silhouettes for build cards and the command bar, keyed by unit or structure id; `heavy_tank@russia`
 * (iconOf, src/app/arsenal) is a nation's own, or the common one while it has none. 64x32 box,
 * facing right, ground line at y 29. One colour (currentColor); shaded parts use opacity only.
 */
const shapeOf = (icon: string) => {
  const [id, nation] = icon.split('@');
  return (nation && ARMS[id]?.[nation]?.icon) || UNIT_SHAPES[id] || STRUCTURE_SHAPES[id];
};

export const hasHardwareIcon = (id: string): boolean => !!shapeOf(id);

/** Decorative: the unit or structure name is always printed beside it. */
export default function HardwareIcon({ id, className = 'h-8 w-16' }: { id: string; className?: string }) {
  const shape = shapeOf(id);
  if (!shape) return null;
  return (
    <svg viewBox="0 0 64 32" aria-hidden fill="currentColor" className={`shrink-0 ${className}`}>
      {shape}
    </svg>
  );
}
