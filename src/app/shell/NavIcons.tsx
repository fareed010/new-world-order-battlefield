import type { NavIconId } from './navItems';

/** Squared line icons: 1.5 px strokes, square caps, no fills (docs/player-flows.md section 8). */
export default function NavIcon({ id, className = 'h-[22px] w-[22px]' }: { id: NavIconId; className?: string }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'square' as const, strokeLinejoin: 'miter' as const };
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      {id === 'home' && <path d="M4 11 12 4l8 7M6 10v10h4v-6h4v6h4V10" {...p} />}
      {id === 'play' && (
        <>
          <path d="M12 3v4M12 17v4M3 12h4M17 12h4" {...p} />
          <rect x="7" y="7" width="10" height="10" {...p} />
          <path d="M11 10v4l3-2z" {...p} />
        </>
      )}
      {id === 'matches' && <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" {...p} />}
      {id === 'profile' && (
        <>
          <rect x="5" y="3" width="14" height="18" {...p} />
          <path d="M9 3V1.5h6V3M9 9h6M8 14h8M8 17h5" {...p} />
        </>
      )}
      {id === 'settings' && <path d="M5 4v16M12 4v16M19 4v16M3 8h4M10 15h4M17 10h4" {...p} />}
    </svg>
  );
}
