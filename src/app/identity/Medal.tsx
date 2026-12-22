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

/** A medal on its ribbon; an unearned one is only its outline. */
export default function Medal({ id, earned = true, size = 40 }: { id: MedalId; earned?: boolean; size?: number }) {
  const { ribbon, device } = LOOK[id];
  return (
    <svg aria-hidden width={size} height={size * 1.4} viewBox="0 0 40 56" className="shrink-0" fill="none">
      <path d="M10 1h20v17l-10 7-10-7Z" fill={earned ? ribbon[0] : 'none'} stroke={earned ? '#0b1016' : '#3a4a5a'} />
      {earned && <path d="M16.5 1h7v21.5L20 25l-3.5-2.5Z" fill={ribbon[1]} />}
      <circle cx="20" cy="38" r="16" fill={earned ? '#8a6420' : 'none'} stroke={earned ? '#0b1016' : '#3a4a5a'} />
      {earned && <circle cx="20" cy="37.3" r="14.5" fill="#d9a441" />}
      {earned && <circle cx="20" cy="37.7" r="12.3" fill="#b98228" />}
      <path d={device} transform="translate(20 37.7) scale(1.25) translate(-12 -12)" stroke={earned ? '#fff1cc' : '#4d5f70'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
