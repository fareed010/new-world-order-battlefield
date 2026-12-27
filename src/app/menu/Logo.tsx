import { BARS, FIRST_LINE, FRONT, LOGO_HEIGHT, LOGO_WIDTH, NORTH, SECOND_LINE, SOUTH, WEAR } from './logoPaths';

/** The game's logo: the word broken by the front that runs through it. Decorative: the name is written beside it for screen readers. */
export default function Logo({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden viewBox={`0 0 ${LOGO_WIDTH} ${LOGO_HEIGHT}`} className={className}>
      <defs>
        <linearGradient id="logo-steel" x1="0" y1="14" x2="0" y2="132" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset=".55" stopColor="#dcd9cf" />
          <stop offset="1" stopColor="#9c9a90" />
        </linearGradient>
        <clipPath id="logo-north">
          <polygon points={NORTH} />
        </clipPath>
        <clipPath id="logo-south">
          <polygon points={SOUTH} />
        </clipPath>
        <mask id="logo-wear" maskUnits="userSpaceOnUse" x="-20" y="0" width={LOGO_WIDTH + 40} height={LOGO_HEIGHT}>
          <rect x="-20" width={LOGO_WIDTH + 40} height={LOGO_HEIGHT} fill="#fff" />
          <path d={WEAR} fill="#000" />
        </mask>
      </defs>
      {/* Its own thickness, so that it stands on any picture. */}
      <g fill="#0a0c0e" opacity=".75" transform="translate(3 4)">
        <path d={FIRST_LINE} />
        <path d={SECOND_LINE} />
        <path d={BARS} />
      </g>
      <g mask="url(#logo-wear)">
        <g clipPath="url(#logo-north)">
          <path d={FIRST_LINE} transform="translate(5 0)" fill="url(#logo-steel)" />
        </g>
        <g clipPath="url(#logo-south)">
          <path d={FIRST_LINE} fill="url(#logo-steel)" />
        </g>
        <path d={SECOND_LINE} fill="var(--cta)" />
        <path d={BARS} fill="var(--cta)" />
      </g>
      <polyline points={FRONT} fill="none" stroke="#ff6a2b" strokeWidth="2.2" />
    </svg>
  );
}
