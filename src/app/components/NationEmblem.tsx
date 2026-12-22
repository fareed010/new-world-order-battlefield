import type { ReactNode } from 'react';
import { nationAccent } from '@/app/theme/nations';

/**
 * Original geometric marks, one per playable nation, each drawn from its play style: no flags, no real
 * insignia. Every mark has a lit half and a shaded half and stays readable at 16 px.
 */
const MARKS: Readonly<Record<string, ReactNode>> = {
  // Air power: a delta wing.
  usa: (
    <>
      <path d="M16 3 4 28l12-6Z" />
      <path d="m16 3 12 25-12-6Z" opacity="0.55" />
    </>
  ),
  // Mass production: stacked modules.
  china: (
    <>
      <path d="M12 5h4v6h-4ZM8 13h8v6H8ZM4 21h12v6H4Z" />
      <path d="M16 5h4v6h-4ZM16 13h8v6h-8ZM16 21h12v6H16Z" opacity="0.55" />
    </>
  ),
  // Naval power: three swells.
  united_kingdom: (
    <g fill="none" stroke="currentColor" strokeWidth="3.6" strokeLinejoin="bevel">
      <path d="m3 11 6.5-5L16 11l6.5-5L29 11" />
      <path d="m3 19 6.5-5 6.5 5 6.5-5 6.5 5" opacity="0.75" />
      <path d="m3 27 6.5-5 6.5 5 6.5-5 6.5 5" opacity="0.5" />
    </g>
  ),
  // Winter and heavy industry: a six-spoke hub.
  russia: (
    <>
      <path d="M14 3h4v9h-4ZM14 20h4v9h-4Z" />
      <path d="M14 3h4v9h-4ZM14 20h4v9h-4Z" transform="rotate(60 16 16)" opacity="0.75" />
      <path d="M14 3h4v9h-4ZM14 20h4v9h-4Z" transform="rotate(120 16 16)" opacity="0.55" />
      <path d="m16 11.5 3.9 2.25v4.5L16 20.5l-3.9-2.25v-4.5Z" />
    </>
  ),
  // High plateau between two seas: twin peaks over water lines.
  iran: (
    <>
      <path d="M12 5 2 22h10ZM22 11l-4 6.5V22h4Z" />
      <path d="m12 5 6 11.5V22h-6ZM22 11l8 11h-8Z" opacity="0.55" />
      <path d="M2 25h28v3H2Z" opacity="0.8" />
    </>
  ),
};

/** Partner nations: a plain faceted diamond. */
const PARTNER_MARK = (
  <>
    <path d="M16 4 4 16l12 12Z" />
    <path d="m16 4 12 12-12 12Z" opacity="0.55" />
  </>
);

export const hasOwnMark = (nation: string): boolean => nation in MARKS;

/** Nation emblem, in the nation's accent unless `color` says otherwise. Decorative: the name sits next to it. */
export default function NationEmblem({ nation, color, size = 28, dim = false }: { nation: string; color?: string; size?: number; dim?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden fill="currentColor" className="shrink-0" style={{ color: color ?? nationAccent(nation), opacity: dim ? 0.55 : 1 }}>
      {MARKS[nation] ?? PARTNER_MARK}
    </svg>
  );
}
