'use client';

import { glyphPolygon, slotColor, slotGlyph, slotLabel } from './slotColors';

/**
 * Slot colour + shape for a spawn / team (slots 0..7). Decorative by default (the surrounding text
 * names the slot); pass `label` to expose it to screen readers.
 */
export default function SlotGlyph({
  slot,
  size = 14,
  hollow = false,
  label,
  color: colorOverride,
  className = '',
}: {
  slot: number;
  /** Paint the slot's shape in this colour instead (e.g. the match's you / ally / enemy colour). */
  color?: string;
  size?: number;
  hollow?: boolean;
  label?: string | true;
  className?: string;
}) {
  const color = colorOverride ?? (slot >= 0 ? slotColor(slot) : '#64748B');
  const glyph = slot >= 0 ? slotGlyph(slot) : 'ring';
  const poly = glyphPolygon(glyph);
  const fill = hollow ? 'none' : color;
  const a11y =
    label === undefined
      ? { 'aria-hidden': true as const }
      : { role: 'img', 'aria-label': label === true ? slotLabel(slot) : label };
  return (
    <svg
      viewBox="-1.2 -1.2 2.4 2.4"
      width={size}
      height={size}
      className={`inline-block shrink-0 ${className}`}
      {...a11y}
    >
      {glyph === 'circle' && <circle r={0.9} fill={fill} stroke={color} strokeWidth={0.2} />}
      {glyph === 'ring' && <circle r={0.8} fill="none" stroke={color} strokeWidth={hollow ? 0.2 : 0.42} />}
      {poly && (
        <polygon
          points={poly.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(' ')}
          fill={fill}
          stroke={color}
          strokeWidth={0.2}
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
