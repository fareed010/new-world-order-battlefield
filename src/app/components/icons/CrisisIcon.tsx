import type { ReactNode } from 'react';
import { MODEL_FALLBACK } from '@/config/theatre/forces';
import { GLYPH_SHAPES } from './glyphs';
import HardwareIcon, { hasHardwareIcon } from './HardwareIcon';

/** What World Crisis puts on its cards and no other match has. 64x32 box, facing right, one colour, no real insignia. */
const SHAPES: Readonly<Record<string, ReactNode>> = {
  drone: (
    <>
      <path d="M8 6 52 15l5 2-5 2L8 28l6-11Z" />
      <path d="M8 6h5l1 7h8v8h-8l-1 7H8l3-11Z" opacity="0.55" />
      <path d="M4 12h2v10H4Z" />
    </>
  ),
  cruise: (
    <>
      <path d="M10 14h38c5 0 9 1.4 11 3-2 1.6-6 3-11 3H10Z" />
      <path d="M26 20h12l-9 8h-6Z" opacity="0.6" />
      <path d="M5 8h5l5 6v6l-5 6H5l3-9Z" opacity="0.6" />
    </>
  ),
  ballistic: (
    <>
      <path d="M22 10h24c6 1 10 3.4 13 6-3 2.6-7 5-13 6H22Z" transform="rotate(-24 36 16)" />
      <path d="M12 7h7l4 3v12l-4 3h-7l3-9Z" transform="rotate(-24 36 16)" opacity="0.6" />
      <path d="M4 27 15 20l3 5-8 5H3Z" opacity="0.4" />
    </>
  ),
  hypersonic: (
    <>
      <path d="M20 16 61 18.5 24 23H14Z" />
      <path d="M14 8h6l12 9-12 6h-6l4-7Z" opacity="0.6" />
      <path d="M2 14h9v2H2ZM0 18h11v2H0ZM4 22h7v2H4Z" opacity="0.45" />
    </>
  ),
  strike_jet: (
    <>
      <path d="M6 18 20 15h12l5-3h9l15 6-15 2.6H20L8 21Z" />
      <path d="M20 19h20L22 28h-7Z" opacity="0.6" />
      <path d="M6 7h6l9 8H9Z" opacity="0.75" />
      <path d="M26 24h13v2H24Z" />
    </>
  ),
  recon_drone: (
    <>
      <path d="M10 15h36c7 0 12 1.5 12 3.5S53 21 46 21H12Z" />
      <path d="M22 12h22v2H22ZM4 8l7 7 2 5H9Z" opacity="0.6" />
      <circle cx="50" cy="24" r="3" />
    </>
  ),
  carrier: (
    <>
      <path d="M2 17h60l-6 9H8Z" />
      <path d="M1 14h62v2H1Z" opacity="0.75" />
      <path d="M38 5h9l2 9H36ZM42 1h2v4h-2Z" />
      <path d="M8 12h6l3-2v4H8ZM19 12h6l3-2v4h-9Z" opacity="0.6" />
    </>
  ),
  submarine: (
    <>
      <path d="M6 20c6-5 14-6 26-6s23 1.6 28 6c-5 4.6-16 6-28 6S12 25 6 20Z" />
      <path d="M27 7h9l2 7H25ZM31 2h2v5h-2Z" opacity="0.75" />
      <path d="M2 14h3l4 6-4 6H2Z" opacity="0.6" />
    </>
  ),
  missile_boat: (
    <>
      <path d="M4 20h52l5-3-8 9H8Z" />
      <path d="M22 12h13l5 7H20ZM28 5h2v7h-2Z" opacity="0.75" />
      <path d="M7 12l12 4v3H7ZM42 13h10v2H42Z" />
    </>
  ),
  landing_group: (
    <>
      <path d="M4 17h54l3-5v8l-7 7H8Z" />
      <path d="M8 9h12v7H8Z" opacity="0.75" />
      <path d="M26 11h9l2 3h5v2H24v-3h2ZM42 11h6l1 2h5v1h-5v2h-7Z" opacity="0.6" />
    </>
  ),
  ballistic_launcher: (
    <>
      <path d="M8 13 40 4c5-1 9-1 12 1-2 3-5 5-10 6L12 19Z" />
      <path d="M4 20h50v-7h6v9H4Z" opacity="0.75" />
      <circle cx="12" cy="25" r="4" />
      <circle cx="22" cy="25" r="4" />
      <circle cx="40" cy="25" r="4" />
      <circle cx="51" cy="25" r="4" />
    </>
  ),
  sam_point: (
    <>
      <path d="M14 21h32v6H10Z" opacity="0.75" />
      <path d="M22 12h16v9H22Z" />
      <path d="m36 13 20-8 1 2-20 9ZM36 17l21-8 1 2-20 9Z" />
      <path d="M16 3h2v9h8v2H16Z" opacity="0.6" />
    </>
  ),
  sam_medium: (
    <>
      <path d="M8 22h48v5H4Z" opacity="0.75" />
      <path d="m18 18 26-15 3 4-26 15Z" />
      <path d="m24 21 26-14 2 4-23 13Z" opacity="0.6" />
      <path d="M8 8h9v9H8Z" />
    </>
  ),
  sam_long: (
    <>
      <path d="M4 22h56v5H4Z" opacity="0.75" />
      <path d="M22 2h7v20h-7ZM31 2h7v20h-7ZM40 2h7v20h-7Z" />
      <path d="M6 6h12v12H6Z" opacity="0.6" />
    </>
  ),
  forward_base: (
    <>
      <path d="M4 27V17c0-5 5-8 11-8s11 3 11 8v10Z" />
      <path d="M29 17h20v10H29Z" opacity="0.75" />
      <path d="M52 4h2v23h-2ZM54 4l8 3-8 3Z" />
    </>
  ),
  mines: (
    <>
      <path d="M2 10h60v2H2Z" opacity="0.4" />
      <path d="M31 4h2v5h-2ZM22 7l2-1 3 4-2 1ZM42 7l-2-1-3 4 2 1Z" />
      <circle cx="32" cy="17" r="8" />
      <path d="M31 25h2v6h-2Z" opacity="0.6" />
      <circle cx="12" cy="20" r="4" opacity="0.6" />
      <circle cx="52" cy="20" r="4" opacity="0.6" />
    </>
  ),
  satellite: (
    <>
      <path d="M26 11h12v11H26Z" />
      <path d="M4 12h19v9H4ZM41 12h19v9H41Z" opacity="0.6" />
      <path d="M29 22h6l3 7H26ZM31 6h2v5h-2Z" opacity="0.75" />
    </>
  ),
  neighbour: (
    <>
      <path d="M4 12 18 7l10 6-7 12H8Z" opacity="0.6" />
      <path d="M36 12 50 7l10 6-7 12H40Z" opacity="0.6" />
      <path d="M20 15h20v-3l8 5-8 5v-3H20Z" />
    </>
  ),
  coins: (
    <>
      <path d="M12 21h18v5H12ZM12 15h18v5H12ZM12 9h18v5H12Z" />
      <path d="M34 21h18v5H34ZM34 15h18v5H34Z" opacity="0.6" />
    </>
  ),
  budget: (
    <>
      <path d="M8 26h48v2H8Z" opacity="0.6" />
      <path d="M12 16h7v10h-7ZM22 9h7v17h-7ZM32 13h7v13h-7ZM42 4h7v22h-7Z" />
    </>
  ),
  peace: <path d="M12 26 22 5h3v13L45 9l7 6-13 9-9-2-4 6H12Z" />,
  aim: (
    <>
      <path fillRule="evenodd" d="M32 3a13 13 0 1 0 .1 0ZM32 7a9 9 0 1 1-.1 0Z" />
      <circle cx="32" cy="16" r="3.4" />
      <path d="M31 0h2v7h-2ZM31 25h2v7h-2ZM16 15h7v2h-7ZM41 15h7v2h-7Z" />
    </>
  ),
  cabinet: (
    <>
      <path d="M8 18h48l4 6H4Z" />
      <circle cx="16" cy="9" r="4" />
      <circle cx="32" cy="7" r="4.6" />
      <circle cx="48" cy="9" r="4" />
      <path d="M10 24h4v5h-4ZM50 24h4v5h-4Z" opacity="0.6" />
    </>
  ),
  watch: (
    <>
      <path fillRule="evenodd" d="M4 16C12 6 22 3 32 3s20 3 28 13C52 26 42 29 32 29S12 26 4 16Zm28-8a8 8 0 1 0 .1 0Z" />
      <circle cx="32" cy="16" r="4" />
    </>
  ),
  trace: (
    <>
      <path d="M30 20h4v9h-4ZM22 29h20v2H22Z" />
      <path d="M14 4a24 24 0 0 0 36 0l-3 13a17 17 0 0 1-30 0Z" opacity="0.6" />
      <circle cx="32" cy="7" r="3" />
    </>
  ),
  sabotage: (
    <>
      <path d="M14 26V14h12v12ZM30 26V8h8v18Z" opacity="0.6" />
      <path d="m44 4 3 7 7-3-3 7 8 2-8 3 3 7-7-3-3 6-2-7-7 3 4-7-7-3 7-2-3-6 7 2Z" />
      <path d="M6 27h52v2H6Z" />
    </>
  ),
  rescue: (
    <>
      <path d="M12 14c0-7 9-12 20-12s20 5 20 12l-10-3-10 3-10-3Z" />
      <path d="m14 15 16 10M50 15 34 25" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="32" cy="24" r="3" />
      <path d="M29 27h6v4h-6Z" />
    </>
  ),
  decoy: (
    <>
      <path d="M8 13 40 4c5-1 9-1 12 1-2 3-5 5-10 6L12 19Z" opacity="0.4" />
      <path d="M4 20h56v2H4Z" opacity="0.75" />
      <path d="M8 24h6v3H8ZM20 24h6v3h-6ZM38 24h6v3h-6ZM50 24h6v3h-6Z" />
    </>
  ),
  influence: (
    <>
      <path d="M10 12h12l18-8v22l-18-8H10Z" />
      <path d="M14 19h6l3 9h-6Z" opacity="0.6" />
      <path d="M45 10c3 2 3 8 0 10l2 2c5-4 5-10 0-14ZM51 5c6 5 6 15 0 20l2 2c7-7 7-17 0-24Z" opacity="0.6" />
    </>
  ),
  counter_spy: (
    <>
      <path d="M16 9h32l-3-3-4-5H23l-4 5ZM12 10h40v3H12Z" />
      <circle cx="24" cy="21" r="6" />
      <circle cx="40" cy="21" r="6" />
      <path d="M29 20h6v2h-6Z" opacity="0.6" />
    </>
  ),
};
/** What one side has instead, by `id@nation`; its other weapons keep the picture above. */
const OWN: Readonly<Record<string, ReactNode>> = {
  // Four big boxes slanted on a trailer, and a square radar face.
  'sam_long@usa': (
    <>
      <path d="M4 23h54v4H4Z" opacity="0.75" />
      <path d="m16 14 27-12 4 8-27 12Z" />
      <path d="m19.6 13.6 23-10.3.5 1.1-23 10.3ZM21.6 18l23-10.3.5 1.1-23 10.3Z" opacity="0.35" />
      <path d="M26 17h8v6h-8Z" opacity="0.6" />
      <path d="m52 6 6 1-3 15h-6Z" />
    </>
  ),
  // Three bare missiles on rails.
  'sam_medium@iran': (
    <>
      <path d="M4 22h52v5H4Z" opacity="0.75" />
      <path d="m14 14 28-9 7-1-6 4-28 9Z" />
      <path d="m16 20 28-9 7-1-6 4-28 9Z" />
      <path d="m10 12 6-1 2 5-6 2ZM12 18l6-1 1 4-6 1Z" opacity="0.6" />
      <path d="M48 14h9v8h-9Z" />
    </>
  ),
};
/** The same silhouette under another name. */
const SAME: Readonly<Record<string, string>> = {
  fighter: 'strike_jet',
  cruise_launcher: 'ballistic_launcher',
  drone_launcher: 'ballistic_launcher',
  early_radar: 'trace',
  guide: 'watch',
  convoy: 'landing_group',
  dig_in: 'forward_base',
  muster: 'cabinet',
};

/** `sam_long@usa` (iconOf, src/app/arsenal): the side's own picture of it, or what all have. */
const shapeOf = (icon: string): ReactNode => {
  const id = icon.split('@')[0];
  return OWN[icon] ?? SHAPES[SAME[id] ?? id];
};

/** A card's picture: a weapon, a unit, a building or a deed. Its name is always printed beside it. */
export default function CrisisIcon({ id, className = 'h-8 w-16' }: { id: string; className?: string }) {
  const shape = shapeOf(id);
  if (shape)
    return (
      <svg viewBox="0 0 64 32" aria-hidden fill="currentColor" className={`shrink-0 ${className}`}>
        {shape}
      </svg>
    );
  const glyph = GLYPH_SHAPES[id];
  if (glyph)
    return (
      <svg viewBox="-20 0 64 24" aria-hidden fill="currentColor" className={`shrink-0 ${className}`}>
        {glyph}
      </svg>
    );
  return <HardwareIcon id={hasHardwareIcon(id) ? id : (MODEL_FALLBACK[id as keyof typeof MODEL_FALLBACK] ?? id)} className={className} />;
}

/** Whether there is a picture under this name (game/theatre/__checks__). */
export const hasCrisisIcon = (id: string): boolean => !!shapeOf(id) || !!GLYPH_SHAPES[id] || hasHardwareIcon(id) || id in MODEL_FALLBACK;
