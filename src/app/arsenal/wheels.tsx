/** Scouts and long-range fire of the nations: looks and sounds of their own (what a row may hold: ./arms.ts). Each nation has a block of its own, so that several can be built at once. */

import { RUNNING, voiced } from '@/app/audio/running';
import * as rounds from '@/app/play/[matchId]/game3d/fx/rounds';
import { wheels } from './draw';
import type { ArmsTable, NationArms } from './arms';

const usa: NationArms<'wheels'> = {
  recon_buggy: {
    report: { sound: 'weapon_vehicle_mg', rate: 0.84 },
    shot: { ...rounds.MACHINE_GUN, count: 4, gap: 0.12 },
    running: voiced(RUNNING.truck, 1.08),
    icon: (
      <>
        <path fillRule="evenodd" d="M4.6 21.4v-8h11.8L18.8 6h19l5.6 6.4 13 2 2.4 2.4v4.6H53A7 7 0 0 0 39 21.4H25.4A7 7 0 0 0 11.4 21.4ZM31.4 8v4.4h7.8L35.8 8ZM21 8l-1.4 4.4h9V8Z" />
        <path fillRule="evenodd" d={wheels([18.4, 46], 6.2, 2.2)} />
        <path d="M26 22.4h12.4L34 26h-3.6Z" opacity="0.6" />
        <path d="M22.4 5V1.4h1.8l3.4 1h5v.5h13v1.3h-13V5Z" />
      </>
    ),
  },
  artillery: {
    // One pod of six.
    report: { sound: 'weapon_rocket', each: true, gain: 0.9, rate: 1, cutS: 0.42 },
    shot: { kind: 'salvo', count: 6, gap: 0.24, size: 0.85 },
    running: voiced(RUNNING.truck, 0.96),
    icon: (
      <>
        <g transform="rotate(-24 20 12)">
          <path fillRule="evenodd" d="M6 3.4h27v11.4H6ZM8.4 6.2v1.2h22.2V6.2ZM8.4 10.6v1.2h22.2v-1.2Z" />
        </g>
        <path d="M4 20h37.4v2.8H4ZM12 16h9.6l2 4H10Z" opacity="0.6" />
        <path fillRule="evenodd" d="M42.4 22.6V9.4h11.8l5 6.6 1.4 1.4v5.2ZM45 11.6v4h11l-3-4Z" />
        <path fillRule="evenodd" d={wheels([11.6, 22.4, 51], 4.8, 1.8)} />
      </>
    ),
  },
};

const china: NationArms<'wheels'> = {
  recon_buggy: {
    // Heavy rounds one can count.
    report: { sound: 'weapon_rifle', each: true, rate: 0.62, gain: 1.1, cutS: 0.5 },
    shot: { ...rounds.MACHINE_GUN, count: 4, gap: 0.105, length: 1.5, width: 0.02 },
    running: voiced(RUNNING.truck, 1.06),
    // Flat nose, sloping back, a shielded gun on the roof and a spare wheel behind.
    icon: (
      <>
        <path fillRule="evenodd" d="M7 22 9.6 11.4 17 7.2h21.6l4.2 5.4h13.6l1.6 1.6V22h-4.9A6.8 6.8 0 0 0 39.5 22H25.3A6.8 6.8 0 0 0 11.9 22ZM31.6 9v3.8h7.2L35.8 9ZM20.6 9v3.8h8.2V9Z" />
        <path fillRule="evenodd" d={wheels([18.6, 46.2], 5.8, 2.4)} />
        <path fillRule="evenodd" d={wheels([4.6], 4, 1.4, 17)} opacity="0.75" />
        <path d="M22 6.4V1.6h2.2l1.2 1.6h4V2.6h4.4v.8h13v1.4h-13v.6h-4.4v1Z" />
        <path d="M26 22.8h12.8l-.8 2.4H26.8Z" opacity="0.6" />
      </>
    ),
  },
  artillery: {
    // Five out of one pod, a breath, five out of the other.
    report: { sound: 'weapon_rocket', each: true, gain: 0.8, rate: 0.74, cutS: 0.6 },
    shot: { kind: 'salvo', count: 10, gap: 0.19, size: 0.8, rest: { after: 5, for: 0.55 } },
    running: voiced(RUNNING.truck, 0.8),
    // Two closed boxes, one behind the other, high over a long lorry with its cab in front of the wheels.
    icon: (
      <>
        <g transform="rotate(-17 21 10)">
          <path fillRule="evenodd" d="M1 4.4h18.8v10H1ZM3 6.6v1.2h14.8V6.6ZM3 10.8V12h14.8v-1.2Z" />
          <path fillRule="evenodd" d="M21.4 4.4h18.8v10H21.4ZM23.4 6.6v1.2h14.8V6.6ZM23.4 10.8V12h14.8v-1.2Z" />
        </g>
        <path d="M2 19.8h45v2.8H2ZM12 16.4h9l3 3.4H9Z" opacity="0.6" />
        <path fillRule="evenodd" d="M48.4 24V9.8h11.2l2.4 2.4V24ZM52.4 12v4.6h7.8V13l-1-1Z" />
        <path fillRule="evenodd" d={wheels([7, 16.4, 34, 43.4], 3.9, 1.4)} />
      </>
    ),
  },
};

const united_kingdom: NationArms<'wheels'> = {
  recon_buggy: {
    report: { sound: 'weapon_vehicle_mg', rate: 0.68, gain: 1.1 },
    shot: { ...rounds.MACHINE_GUN, count: 4, gap: 0.145, width: 0.024 },
    // A diesel, and nobody sits behind glass.
    running: { ...voiced(RUNNING.truck, 1.3), enclosed: 0.1 },
    icon: (
      <>
        <path fillRule="evenodd" d="M4 21.6v-6h27l2-1.8h15.4l10.4 1.8 1.6 2.4v3.6H55A6.6 6.6 0 0 0 41.8 21.6H22.6A6.6 6.6 0 0 0 9.4 21.6H4Z" />
        <path d="M12 14.6V5h1.4v9.6ZM27 14.6V5h1.4v9.6ZM12 4.6h16.4v1.2H12ZM36 13l-2.6-5h1.4l3 5Z" opacity="0.75" />
        <path d="M17.6 14.6v-4l1.4-1.2-.4-2.4L20.4 6l1.8 1-.4 2.4 2.4 1.6v3.6ZM29.8 13.8l.4-3.2 1.2-.8-.4-1.8 1.4-.8 1.2.8.2 5.8Z" />
        <path d="M16 1.6h7.6v-.8h4v.9h13.2v1.2H27.6v1H16Z" />
        <path fillRule="evenodd" d={wheels([16, 48.4], 5.6, 2)} />
      </>
    ),
  },
  artillery: {
    // Three rounds close together, and it is gone.
    report: { sound: 'weapon_artillery', each: true, gain: 0.75, rate: 1.1 },
    shot: { kind: 'shell', count: 3, gap: 0.42 },
    running: voiced(RUNNING.truck, 0.95),
    icon: (
      <>
        <g transform="rotate(-9 14 12)">
          <path d="M7 8.6h17v5.6H7Z" />
          <path d="M24 10h34v2.2H24ZM58 9.2h4.4v3.8H58Z" />
        </g>
        <path d="M5 13.6h12l3 5H5Z" opacity="0.75" />
        <path d="M2 19h42v3.2H2ZM.6 19.4h1.4v7.4H.6Z" opacity="0.6" />
        <path fillRule="evenodd" d="M45 22.4V11.8h8.4l1.8 4.4 6 1.4 1 1.6v3.2ZM47.4 13.6v3h5.4l-1.2-3Z" />
        <path fillRule="evenodd" d={wheels([11.6, 22.6, 51.8], 4.8, 1.8)} />
      </>
    ),
  },
};

const russia: NationArms<'wheels'> = {
  recon_buggy: {
    report: { sound: 'weapon_vehicle_mg', rate: 1.2, gain: 0.85 },
    shot: { ...rounds.MACHINE_GUN, count: 6, gap: 0.055, length: 0.95, width: 0.014 },
    running: voiced(RUNNING.truck, 1.18),
    icon: (
      <>
        <path fillRule="evenodd" d="M6 22V7.6l1.6-1.8h30.2l4.4 6.4 13.4 1.4 2.6 2.4v6H52.7A6.8 6.8 0 0 0 39.3 22H25.1A6.8 6.8 0 0 0 11.7 22H6ZM33 8v4.4h6.2L36.4 8ZM23 8v3.6h7V8ZM12.6 8v3.6h7V8Z" />
        <path fillRule="evenodd" d={wheels([18.4, 46], 5.8, 2.1)} />
        <path d="M25.8 22.8h12.8l-.8 2.4H26.6Z" opacity="0.6" />
        <path d="M20.6 5V2.2h4.8l.8.8h12v1.1h-12l-.8.9ZM3.6 9.4h1.8v7H3.6Z" />
      </>
    ),
  },
  volna_battery: {
    // Twelve tubes, one row after the other without a pause.
    report: { sound: 'weapon_rocket', each: true, gain: 0.8, rate: 1.42, cutS: 0.2 },
    shot: { kind: 'salvo', count: 12, gap: 0.125, size: 0.75 },
    running: voiced(RUNNING.truck, 0.86),
    icon: (
      <>
        <g transform="rotate(-11 22 9)">
          <path d="M3 3.4h37v2.3H3ZM3 6.4h37v2.3H3ZM3 9.4h37v2.3H3ZM3 12.4h37v2.3H3Z" />
          <path d="M8 2.6h1.6v13H8ZM31 2.6h1.6v13H31Z" opacity="0.6" />
        </g>
        <path d="M2 19.4h43v3H2ZM18 15.6h8l3 3.8H15Z" opacity="0.6" />
        <path fillRule="evenodd" d="M46 22.4V10.6h10.4l4.6 5v6.8ZM49 12.6v3.4h9l-2.8-3.4Z" />
        <path fillRule="evenodd" d={wheels([8.4, 18, 40, 51.6], 4, 1.5)} />
      </>
    ),
  },
};

const iran: NationArms<'wheels'> = {
  recon_buggy: {
    report: { sound: 'weapon_rocket', rate: 1.04, then: { sound: 'whirr', after: 0.08, gain: 0.8 } },
    shot: { kind: 'missile', size: 1.1 },
    running: voiced(RUNNING.buggy, 1.12),
    icon: (
      <>
        <path d="M8 22v-6.4h19.6l2 2.6h7.6v-3.4l18.6 1.6 1.4 2V22h-5.4a6 6 0 0 0-11.6 0H26a6 6 0 0 0-11.6 0Z" />
        <path fillRule="evenodd" d={wheels([20.2, 46], 5, 1.9)} />
        <path d="m36.6 14 -3-6.4h1.4l3.2 6.4Z" />
        <path d="M27.4 11.4h3l1.4 5.6h-3.6Z" opacity="0.6" />
        <path d="M15.4 9.4H19l1.2 5.6h-6ZM12 9.4h1.2v5.6H12Z" opacity="0.6" />
        <path d="M4 5h4l1 .9h31V5h2v4.4h-2v-.9H9l-1 .9H4Z" />
        <path d="M4.6 12.8h2.6v7H4.6Z" opacity="0.75" />
      </>
    ),
  },
  zagros_battery: {
    // Its four tubes, one after another.
    report: { sound: 'weapon_rocket', each: true, gain: 1.05, rate: 0.54 },
    shot: { kind: 'salvo', count: 4, gap: 0.5, size: 1.3 },
    running: voiced(RUNNING.truck, 0.93),
    icon: (
      <>
        <g transform="rotate(-15 20 10)">
          <path d="M0 2.8h38v5.4H0ZM0 9.4h38v5.4H0Z" />
          <path d="M6.6 1.8h1.8v14H6.6ZM27.6 1.8h1.8v14h-1.8Z" opacity="0.6" />
        </g>
        <path d="M4 19h40v3.2H4ZM15 16.4h9l3 2.6H12Z" opacity="0.6" />
        <path fillRule="evenodd" d="M45 22.2V8.6h8l1.6 6.4 6 1.2 1 1.4v4.6ZM47.4 10.6v4h5l-1-4Z" />
        <path fillRule="evenodd" d={wheels([11.6, 22.4, 51.4], 4.8, 1.8)} />
      </>
    ),
  },
};

export const WHEELS: ArmsTable<'wheels'> = { usa, china, united_kingdom, russia, iran };
