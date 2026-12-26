import type { ReactNode } from 'react';

/** One mark per chair of a side in World Crisis (CHAIR_ORDER): plain shapes, no real insignia. */
const MARKS: Readonly<Record<number, ReactNode>> = {
  // President: a star.
  1: <path d="m12 2 2.9 6.6 7.1.7-5.4 4.7 1.6 7L12 17.3 5.8 21l1.6-7L2 9.3l7.1-.7Z" />,
  // Defence: a shield.
  2: (
    <>
      <path d="M12 2 4 5v6.5c0 5 3.3 8.6 8 10.5Z" />
      <path d="m12 2 8 3v6.5c0 5-3.3 8.6-8 10.5Z" opacity="0.6" />
    </>
  ),
  // Finance: stacked coins.
  4: (
    <>
      <path d="M3 17h11v4H3Z" />
      <path d="M3 12h11v4H3Z" opacity="0.75" />
      <path d="M3 7h11v4H3Z" opacity="0.55" />
      <path d="M16 11h5v10h-5Z" />
      <path d="M16 6h5v4h-5Z" opacity="0.6" />
    </>
  ),
  // Ground: a tank from the side.
  8: (
    <>
      <path d="M8 7h7l1.5 2H22v2h-5.5L16 13H7Z" />
      <path d="M2 14h19l-1.5 5h-16Z" opacity="0.75" />
    </>
  ),
  // Navy: an anchor.
  16: (
    <path
      d="M12 2a3 3 0 0 0-1.3 5.7V10H7v2.4h3.7v6.8c-2.7-.5-4.8-2.1-5.5-4.5L7.4 14 4 10.6 1.8 15l1.4-.2C4.3 19 7.8 21.8 12 22c4.2-.2 7.7-3 8.8-7.2l1.4.2-2.2-4.4-3.4 3.4 2.2.7c-.7 2.4-2.8 4-5.5 4.5v-6.8H17V10h-3.7V7.7A3 3 0 0 0 12 2Zm0 2a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z"
    />
  ),
  // Air: a jet from above.
  32: (
    <>
      <path d="M12 1.5 10.3 8 2 15v2.5l8-2.5V19l-2.5 2v1.5L12 21Z" />
      <path d="M12 1.5 13.7 8 22 15v2.5l-8-2.5V19l2.5 2v1.5L12 21Z" opacity="0.65" />
    </>
  ),
  // Special: a sight.
  64: (
    <>
      <path d="M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm0 2.4a4.6 4.6 0 1 1 0 9.2 4.6 4.6 0 0 1 0-9.2Z" />
      <path d="M11 1h2v7h-2ZM11 16h2v7h-2ZM1 11h7v2H1ZM16 11h7v2h-7Z" opacity="0.75" />
    </>
  ),
  // Intel: an eye.
  128: (
    <>
      <path d="M12 5C7 5 3.2 8 1 12c2.2 4 6 7 11 7s8.8-3 11-7c-2.2-4-6-7-11-7Zm0 2.2A4.8 4.8 0 1 1 12 16.8 4.8 4.8 0 0 1 12 7.2Z" opacity="0.75" />
      <circle cx="12" cy="12" r="2.7" />
    </>
  ),
};

/** Decorative: the chair's name stands beside it or in its button's label. */
export default function ChairSeal({ chair, size = 24, className = '' }: { chair: number; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden fill="currentColor" className={`shrink-0 ${className}`}>
      {MARKS[chair]}
    </svg>
  );
}
