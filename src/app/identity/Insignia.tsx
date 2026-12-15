'use client';

import type { EmblemOverride } from '@/lib/profile';
import { emblemParts, type EmblemParts } from '@/lib/emblem';
import UnitSprite from '@/app/lobby/ui/UnitSprite';

const STROKE = '#cbd5e1';

/**
 * Baseline of the 2-letter mark per frame: below the device (which ends at y 41) and clear of the
 * frame's bottom edge and, for the diamond and roundel, inside their narrowing sides (playtest 3:
 * at 53 the plate's border cut through the letters).
 */
const MARK_BASELINE: Record<EmblemParts['frame'], number> = { plate: 50, shield: 50, diamond: 49, roundel: 49 };

function Frame({ frame, tone }: { frame: EmblemParts['frame']; tone: string }) {
  const common = { fill: tone, fillOpacity: 0.25, stroke: STROKE, strokeWidth: 1.5, strokeLinejoin: 'miter' as const };
  switch (frame) {
    case 'diamond':
      return <polygon points="32,4 60,32 32,60 4,32" {...common} />;
    case 'shield':
      return <path d="M10 8H54V30C54 45 44 53 32 59C20 53 10 45 10 30Z" {...common} />;
    case 'roundel':
      return (
        <>
          <circle cx="32" cy="32" r="27" {...common} />
          <circle cx="32" cy="32" r="22" fill="none" stroke={STROKE} strokeWidth="1" strokeOpacity="0.5" />
        </>
      );
    case 'plate':
      return <rect x="7" y="10" width="50" height="44" {...common} />;
  }
}

function Device({ device }: { device: EmblemParts['device'] }) {
  const s = { fill: 'none', stroke: STROKE, strokeWidth: 2.2, strokeLinecap: 'square' as const, strokeLinejoin: 'miter' as const };
  const chevron = (y: number) => <polyline key={y} points={`22,${y + 6} 32,${y} 42,${y + 6}`} {...s} />;
  switch (device) {
    case 'chevron1':
      return chevron(24);
    case 'chevron2':
      return <>{[20, 27].map(chevron)}</>;
    case 'chevron3':
      return <>{[17, 24, 31].map(chevron)}</>;
    case 'star':
      return <polygon points="32,17 35.5,26 45,26 37.5,31.5 40.5,41 32,35.5 23.5,41 26.5,31.5 19,26 28.5,26" {...s} strokeWidth={1.6} />;
    case 'wings':
      return (
        <>
          <path d="M31 28H19L14 24M31 31H21L17 28M31 34H23" {...s} strokeWidth={1.6} />
          <path d="M33 28H45L50 24M33 31H43L47 28M33 34H41" {...s} strokeWidth={1.6} />
          <rect x="30" y="26" width="4" height="10" {...s} strokeWidth={1.4} />
        </>
      );
    case 'rifles':
      return <path d="M21 41L43 19M43 41L21 19M40 19H46M18 19H24" {...s} strokeWidth={1.8} />;
  }
}

/**
 * A player's insignia (docs/player-flows.md 9.4): frame, device, muted tone, an optional faint unit
 * silhouette and a 2-letter stencil mark, all from {callSign, seed}. Never a flag. Decorative: the call
 * sign is always printed next to it. Below 32 px only the frame and the mark are drawn.
 */
export default function Insignia({
  callSign,
  emblem,
  size = 32,
  className = '',
}: {
  callSign: string;
  emblem?: EmblemOverride | null;
  size?: 20 | 24 | 32 | 48 | 64 | 128;
  className?: string;
}) {
  const p = emblemParts(callSign, emblem);
  const detail = size >= 32;
  return (
    <span aria-hidden className={`relative inline-flex shrink-0 items-center justify-center ${className}`} style={{ width: size, height: size }}>
      {detail && p.sprite && (
        <span className="absolute inset-0 flex items-center justify-center opacity-20 grayscale">
          <UnitSprite unitId={p.sprite} size={Math.round(size * 0.8)} />
        </span>
      )}
      <svg viewBox="0 0 64 64" width={size} height={size} className="relative">
        <Frame frame={p.frame} tone={p.toneColor} />
        {/* Small sizes (the header chip): the 2-letter mark alone reads as an avatar; a lone device
            such as crossed rifles in a box read as a close 'X' (playtest 6). */}
        {detail ? (
          <Device device={p.device} />
        ) : (
          <text x="32" y="40" textAnchor="middle" fontFamily="var(--font-geist-mono), monospace" fontSize="21" fontWeight="700" letterSpacing="1" fill={STROKE}>
            {p.mark}
          </text>
        )}
        {detail && (
          <text x="32" y={MARK_BASELINE[p.frame]} textAnchor="middle" fontFamily="var(--font-geist-mono), monospace" fontSize="9" fontWeight="700" letterSpacing="1.5" fill={STROKE}>
            {p.mark}
          </text>
        )}
      </svg>
    </span>
  );
}
