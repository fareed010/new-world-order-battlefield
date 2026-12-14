'use client';

import { unitThumbKeys } from '@/app/play/[matchId]/game/sprites';
import { useSpriteUrl } from '@/app/play/[matchId]/game/useSpriteUrl';

/**
 * The in-game unit art (public/sprites, south-east facing), recoloured to a slot colour when one is
 * given. Decorative: the unit name is always printed next to it. Renders an empty box of the same
 * size while loading so rows do not shift.
 */
export default function UnitSprite({
  unitId,
  color = null,
  size = 56,
  className = '',
}: {
  unitId: string;
  color?: string | null;
  size?: number;
  className?: string;
}) {
  const url = useSpriteUrl(unitThumbKeys(unitId), color);
  const box = { width: size, height: Math.round((size * 56) / 72) };
  if (!url) return <span aria-hidden className={`inline-block shrink-0 ${className}`} style={box} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static SVG sprite via blob URL; next/image cannot optimise it
    <img src={url} alt="" aria-hidden draggable={false} className={`shrink-0 object-contain ${className}`} style={box} />
  );
}
