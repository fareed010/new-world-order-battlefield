import type { MedalId } from '@/lib/career';

/** Ribbon colours (edge, centre) and the device struck on the disc, in a 24-unit box. */
const LOOK: Record<MedalId, { ribbon: [string, string]; device: string }> = {
  first_trigger: { ribbon: ['#2f6f68', '#d9e2ea'], device: 'M12 5v4M12 15v4M5 12h4M15 12h4M12 11.9v.2' },
  hot_seat: { ribbon: ['#a63d2f', '#f2b544'], device: 'M12 5c1 3 4 4.5 4 8.5a4 4 0 0 1-8 0c0-2 1-3 2-4 .5 1.5 1.5 1.5 2 1 .5-1.5.5-3.5 0-5.5Z' },
  long_shot: { ribbon: ['#33557a', '#d9e2ea'], device: 'M5 17 17 7M12.5 6.5H17.5V11.5M5 13v4h4' },
  against_odds: { ribbon: ['#5b3d73', '#f2b544'], device: 'M5 17h14M7 17v-3h3v3M12 17V6h5v11' },
  combined_arms: { ribbon: ['#3f6b3a', '#a63d2f'], device: 'M6 6l12 12M18 6 6 18M6 15v3h3M18 15v3h-3' },
  long_road: { ribbon: ['#7a5a2c', '#d9e2ea'], device: 'M9 5 6 19M15 5l3 14M12 6v2M12 11v2M12 16v2' },
  unit_master: { ribbon: ['#1f2a36', '#f2b544'], device: 'M6 9l6-3 6 3M6 13l6-3 6 3M6 17l6-3 6 3' },
  victory: { ribbon: ['#2f6f68', '#f2b544'], device: 'M12 5l2 4.6 5 .4-3.8 3.3 1.2 4.9L12 15.6 7.6 18.2l1.2-4.9L5 10l5-.4Z' },
  unbroken: { ribbon: ['#4a5a6a', '#d9e2ea'], device: 'M12 5l6 2v5c0 4-2.5 6-6 7.5C8.5 18 6 16 6 12V7Z' },
  side_by_side: { ribbon: ['#33557a', '#2dd4bf'], device: 'M10 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM14 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z' },
  ruthless: { ribbon: ['#1f2a36', '#a63d2f'], device: 'M13.5 5 8 13h4l-1.5 6L16 11h-4Z' },
  five_fronts: { ribbon: ['#3f6b3a', '#d9e2ea'], device: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM5 12h14M12 5c-4 4-4 10 0 14M12 5c4 4 4 10 0 14' },
};

/** A medal on its ribbon: struck in gold, or still blank steel. */
export default function Medal({ id, earned = true, size = 40 }: { id: MedalId; earned?: boolean; size?: number }) {
  const { ribbon, device } = LOOK[id];
  const [metal, rim, glint] = earned ? [['#ffe9ae', '#d09a35', '#7c5312'], '#3f2a08', '#fff6da'] : [['#8d99a5', '#55616d', '#2c343c'], '#12171c', '#aeb9c4'];
  const face = `medal-${id}-${earned ? 'gold' : 'steel'}`;
  const [edge, middle] = earned ? ribbon : ['#333c45', '#48535e'];
  const struck = { d: device, strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <svg aria-hidden width={size} height={size * 1.4} viewBox="0 0 40 56" className="shrink-0" fill="none">
      <defs>
        <linearGradient id={face} x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor={metal[0]} />
          <stop offset="0.5" stopColor={metal[1]} />
          <stop offset="1" stopColor={metal[2]} />
        </linearGradient>
      </defs>
      <path d="M10 1h20v17l-10 7-10-7Z" fill={edge} stroke="#0b1016" />
      <path d="M16.5 1h7v21.5L20 25l-3.5-2.5Z" fill={middle} />
      <path d="M10 1h20v3H10Z" fill="#000" fillOpacity="0.28" />
      <circle cx="20" cy="38" r="16.5" fill={rim} />
      <circle cx="20" cy="38" r="15.6" fill={`url(#${face})`} />
      {/* The dished face: lit from the other side. */}
      <circle cx="20" cy="38" r="12.4" fill={`url(#${face})`} transform="rotate(180 20 38)" />
      <circle cx="20" cy="38" r="12.4" stroke={rim} strokeOpacity="0.55" strokeWidth="0.8" />
      <g transform="translate(20 38) scale(1.2) translate(-12 -12)">
        <path {...struck} stroke={glint} strokeOpacity={earned ? 0.95 : 0.35} transform="translate(0.5 0.6)" />
        <path {...struck} stroke={earned ? '#5a3a08' : '#20272e'} />
      </g>
      <path d="M8 31a14 14 0 0 1 15-7.2" stroke={glint} strokeOpacity={earned ? 0.75 : 0.3} strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}
