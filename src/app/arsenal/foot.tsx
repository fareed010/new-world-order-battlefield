/** Soldiers and what they carry of the nations: looks and sounds of their own (what a row may hold: ./arms.ts). Each nation has a block of its own, so that several can be built at once. */

import * as rounds from '@/app/play/[matchId]/game3d/fx/rounds';
import type { ArmsTable, NationArms } from './arms';

const usa: NationArms<'foot'> = {
  rifleman: {
    // Suppressed: hardly a flash, two heavy bullets, and a thump that is felt more than heard.
    report: { sound: 'muffled', each: true, rate: 0.76, gain: 1.1 },
    shot: { ...rounds.RIFLE, count: 2, gap: 0.17, flash: 0.07, length: 1.2, width: 0.016 },
    icon: (
      <>
        <path d="M17.6 11h5v9.6h-3.8l-1.2-1.6Z" opacity="0.6" />
        <path d="M25.2 6.8c0-3 2-5 4.8-5s4.8 1.8 5 4.4l1 .5v1.1H25.2Z" />
        <path d="M28 8.6h5.8l-.2 2-1.4 1H28.4Z" opacity="0.75" />
        <path d="M23.6 12.2h8.6l3.4 2H30v4.6h5.4l-.4 1.8H24.2Z" />
        <path d="M31 14.6h12v.4h4.4v-.8h12.8v3.4H47.4v-.8H43v.6h-1.4l.4 4.4h-3.2l-.4-4.4h-1.8l.8 2.8H35l-.9-2.8H31Z" />
        <path d="M35.6 10h7.4l1.2 1v2.4h-8.6Z" opacity="0.75" />
        <path d="M29.8 21.4H35l1.6 5.4 3 .7V29h-6.8l-1.4-4.2Z" />
        <path d="M24.2 21.4H29l-1.8 4.2-2.4 2.3V29h-5.8v-1.4l2.8-1.8Z" opacity="0.6" />
      </>
    ),
  },
  rocket_trooper: {
    // Thrown out of the tube softly; its motor starts well before him, and it comes down on the roof.
    report: { sound: 'cough', rate: 0.86, then: { sound: 'weapon_rocket', after: 0.34, gain: 0.7, rate: 0.96 } },
    shot: { kind: 'missile', size: 1.1, climb: 0.22 },
    icon: (
      <>
        <path d="M25 6.2c0-3.2 1.8-5.1 4.6-5.1S34 2.8 34.4 5.3l.8.5V7H25Z" />
        <path d="M36.8 1.6h8.4v6h-8.4Z" />
        <path d="M45.8 2.8h1.6v3.6h-1.6Z" opacity="0.75" />
        <path d="M12.4 7.6h4.8v1h27.4v-1h4.8v8.2h-4.8v-1H17.2v1h-4.8Z" />
        <path d="M23 15.8h11l2.6 1.4 3.4-1 .8 2-5.4 1.8-1.8-.6-.4 3h-8.4l-1.8-3.6Z" />
        <path d="m9.6 17.8 2.6-1.4 6.8 9-2.6 1.4Z" opacity="0.6" />
        <path d="M27.8 23.2h11l2.2 1.2v3.2l2.6.4v1h-6.2v-2.6l-9.6.4Z" />
        <path d="M22.4 23.2H27l-.8 3 .2 2.8H15.8l-.6-1.6 1.8-.6 4.6-.4Z" opacity="0.6" />
      </>
    ),
  },
};

const china: NationArms<'foot'> = {
  rifleman: {
    report: { sound: 'weapon_rifle', each: true, rate: 1.76, gain: 0.95, cutS: 0.4 },
    shot: { ...rounds.RIFLE, count: 4, gap: 0.062, length: 0.75 },
    // At the ready with one knee forward: short rifle, optic, drum.
    icon: (
      <>
        <path d="M14.6 11.4h5.2v9h-4l-1.2-1.6Z" opacity="0.6" />
        <path d="M22.4 7c0-3.2 2-5.2 4.8-5.2s4.6 1.8 5 4.4l1.2.6v1.3h-11Z" />
        <path d="M25 9h5.8l-.2 2-1.4.9h-3.8Z" opacity="0.75" />
        <path d="M20.6 12.6h9l3.4 1.8v3.8l5 .2-.2 1.9H21.4Z" />
        <path d="M29.4 14h5.2l.6-.8h8.6v.8h8v1.4h-8v1H29.4ZM35 10.6h6v1.8h-6Z" />
        <path d="M40.4 16.8a3 3 0 1 0 .01 6 3 3 0 0 0-.01-6Z" />
        <path d="M27.4 21.4h6l5.4 3v3.4l2.4.2v1h-6l-.4-3.2-5.4-1.4Z" />
        <path d="M21.4 21.4h5.4l-3.6 4.4-5.6 2.4V29h-3.8v-2.4l5-2.2Z" opacity="0.6" />
      </>
    ),
  },
  rocket_trooper: {
    report: { sound: 'cough', rate: 1.22, gain: 0.8, then: { sound: 'weapon_rocket', after: 0.17, gain: 0.66, rate: 1.24 } },
    shot: { kind: 'missile', size: 0.95, climb: 0.15 },
    // Tube on the shoulder, muzzle high: it climbs and comes down on the roof. A second tube on the back.
    icon: (
      <>
        <g transform="rotate(-24 30 11)">
          <path d="M9.4 6.2h5.2v7.6H9.4ZM45.4 6.2h5.2v7.6h-5.2Z" />
          <path d="M14.6 7.4h30.8v5.2H14.6Z" />
          <path d="M32 13.2h6.4v4.4H32Z" opacity="0.75" />
        </g>
        <path d="M20.6 9.4c0-3 1.8-4.8 4.4-4.8 1.6 0 2.8.6 3.6 1.8L20.6 10Z" />
        <path d="M27.6 13.6h4.6v1.8h-4.6Z" opacity="0.75" />
        <path d="M22.4 14.8h8.8l3 1.6 4-2.2 1.2 1.8-5 3.4-2.4-.6-.4 2.6h-8Z" />
        <path d="M13.6 15.4h6.6v7h-6.6Z" opacity="0.6" />
        <path d="M27.6 22.4H34l1.8 5 3 .5V29h-6.6l-1.6-4Z" />
        <path d="M23.4 22.4h4l-1.6 3.4-2 2.2v1h-6v-1.3l2.6-1.7Z" opacity="0.6" />
      </>
    ),
  },
  jade_guard: {
    // Slow, fat grenades instead of a cannon's tracer, and a hollow knock instead of a crack.
    report: { sound: 'thunk' },
    shot: { ...rounds.LIGHT_GUN, flash: 0.3, length: 0.45, width: 0.03, vapour: 0.03 },
    // Down on one knee behind a long launcher on its two legs, drum below.
    icon: (
      <>
        <path fillRule="evenodd" d="M15 8.8V5.4L17.2 3h5l2.2 2v3.8l-1.6 1.6h-6.4ZM20 5.4v1.8h4.4V5.4Z" />
        <path d="M11 11.6l3-.8 9 .6 3.4 2.6 5-.2v2.6l-6 .8-1 4.4H13l-2.4-4.6Z" />
        <path d="M23.6 11.2h13.6v-1h6v1h13V10h5.4v5h-5.4v-1.2h-13l-1.6 1.6H28l-4.4 1.4Z" />
        <path d="M30 7.4h7v2.6h-7Z" opacity="0.75" />
        <path d="M36.6 15.6a3.6 3.6 0 1 0 .01 7.2 3.6 3.6 0 0 0-.01-7.2Z" />
        <path d="M49.6 14.6h2L56 29h-1.8L50.6 18 47 29h-1.8Z" opacity="0.6" />
        <path d="M14.6 22.6h9.6l5 .8 1 4.4 2.2.2v1h-6.2l-1-3-6.6.6Z" />
        <path d="M11.4 22.6h4.4l-1.4 3.6.6 2.8H4.6v-2.2l5.4-.6Z" opacity="0.6" />
      </>
    ),
  },
};

const united_kingdom: NationArms<'foot'> = {
  rifleman: {
    // Aimed, one at a time.
    report: { sound: 'weapon_rifle', each: true, gain: 1.1 },
    shot: { ...rounds.RIFLE, count: 1, length: 1.4 },
    icon: (
      <>
        <path d="M16.4 10.6h6v11h-4.6l-1.4-1.8Z" opacity="0.6" />
        <path d="M24.4 6.6c0-3.2 2.2-5.2 5.4-5.2s5.2 1.8 5.4 4.6l1.4.6v1.2H24.4Z" />
        <path d="M27.8 8.8h5.8l-.2 1.8-1.4 1h-3.8Z" opacity="0.75" />
        <path d="M22.8 12.2h7v8.4h-6.2Z" />
        <path d="M31 12.8h15.4v1h7v1.3h-7v1.7h-2.6l.6 3.4h-2.4l-.8-3.4h-3.4l1.2 6.2h-3.6l-1.2-6.2H31Z" />
        <path d="M36.4 9.4h6v2.4h-6Z" opacity="0.75" />
        <path d="M29.8 21.4H35l1.6 5.4 3 .7V29h-6.8l-1.4-4.2Z" />
        <path d="M24.2 21.4H29l-1.8 4.2-2.4 2.3V29h-5.8v-1.4l2.8-1.8Z" opacity="0.6" />
      </>
    ),
  },
  rocket_trooper: {
    // A sharp crack and no long motor.
    report: { sound: 'weapon_rocket', rate: 1.42, cutS: 0.5, then: { sound: 'cough', after: 0, rate: 1.5 } },
    shot: { kind: 'missile', size: 0.85, climb: 0.05 },
    // Starstreak: three darts side by side, far too fast to follow.
    at: { air: { like: 'cannon', report: { sound: 'dart' }, shot: { kind: 'darts', size: 0.8, apart: 0.13 } } },
    icon: (
      <>
        <path d="M26.4 5.6c0-3 1.8-4.8 4.6-4.8s4.4 1.6 4.8 4l.8.5v1.3H26.4Z" />
        <g transform="rotate(-7 32 11)">
          <path d="M13 7h3.8v8H13ZM17.6 7.8h24.8v6.4H17.6ZM43.2 7H47v8h-3.8Z" />
          <path d="M36.4 14.8h2.2v3h-2.2Z" opacity="0.75" />
        </g>
        <path d="M23 16.6l11-1.4 4.6 1.2 1 2-5 .8-.6 2.4H24.2Z" />
        <path d="M29.6 22.4h5.2l3 4.6 2.6.6V29h-6.2Z" />
        <path d="M24.2 22.4h4.6l-2.4 4.4-2.4 1.2v1h-5.6v-1.4l2.6-1.2Z" opacity="0.6" />
      </>
    ),
  },
  highland_ranger: {
    report: { sound: 'weapon_rifle', each: true, rate: 0.7, gain: 1.35 },
    shot: rounds.MARKSMAN,
    icon: (
      <>
        <path d="M1 27.2l1.2-2.6 7.4.8 9-3.6 3.4 4-10 3.2H1Z" opacity="0.6" />
        <path d="M17.6 21.8l9-4.4 5.4-.4 2.2 2.4-1.4 4-7.4 3.2-6.2-.6Z" />
        <path d="M24.8 15.8l1.4-4.6 3.2-1.6 3.8 1 1.4 3 .2 2.6-2.8 1.4h-5Z" />
        <path d="M31 18.4h7.4v-1h9.4v.6h11v-.8h4.4V20h-4.4v-.8h-11v1.2h-8.4l-1.8 1.8h-3.4Z" />
        <path d="M36.6 13.6h2.2v.6h5.4v-.8h2.4v3h-2.4v-.6h-5.4v.6h-2.2Z" opacity="0.75" />
        <path d="M30 23.6l5.8-1.6 2 1.8-4.6 5.2h-5Z" />
        <path d="M47.4 20.6h1.4l3.8 8.4H51l-2.8-6-2.8 6h-1.6Z" opacity="0.6" />
      </>
    ),
  },
};

const russia: NationArms<'foot'> = {
  rifleman: {
    report: { sound: 'weapon_rifle', each: true, rate: 0.8, gain: 0.95, cutS: 0.14 },
    shot: { ...rounds.RIFLE, count: 4, gap: 0.094 },
    icon: (
      <>
        <path d="M17.6 11h5v9.6h-3.8l-1.2-1.6Z" opacity="0.6" />
        <path d="M25.2 6.8c0-3 2-5 4.8-5s4.8 1.8 5 4.4l1 .5v1.1H25.2Z" />
        <path d="M28 8.6h5.8l-.2 2-1.4 1H28.4Z" opacity="0.75" />
        <path d="M23.6 12.2h8.6l3.4 2H30v4.6h5.4l-.4 1.8H24.2Z" />
        <path d="M31 14.8h7.6v-1.4h7v1.2h5V13h1.2v1.8h6.6v1.1H46.6v.9h-3.2c.2 2 .8 3.6 2.2 5l-2.4 1.4c-1.6-1.8-2.6-3.8-2.8-6.2h-2.6l.8 3h-2.4l-1-3H31Z" />
        <path d="M29.8 21.4H35l1.6 5.4 3 .7V29h-6.8l-1.4-4.2Z" />
        <path d="M24.2 21.4H29l-1.8 4.2-2.4 2.3V29h-5.8v-1.4l2.8-1.8Z" opacity="0.6" />
      </>
    ),
  },
  rocket_trooper: {
    // Loud out of the tube, then a long hiss all the way.
    report: { sound: 'weapon_rocket', rate: 0.78, then: { sound: 'hiss', after: 0.12 } },
    shot: { kind: 'missile', size: 1.25 },
    icon: (
      <>
        <path d="M15.2 8.8c0-3 1.8-4.8 4.4-4.8s4.2 1.6 4.6 4l.8.5v1.1h-9.8Z" />
        <path d="M17.4 10.4H23l-.2 1.8h-5Z" opacity="0.75" />
        <path d="M12.2 13h9.4l3 2 6.6-.6.6 2-7.6 1.8-.6 3H12.6l-1.4-3.4Z" />
        <path d="M14 22.4h10.4l2.4 1.4v3.8l2.4.4v1h-6v-3l-8.4.4Z" />
        <path d="M9.4 22.4H14l-.8 3.6.4 3H3.8l-1-3.6 2-.2 1 1.4 3.4-.6Z" opacity="0.6" />
        <path d="M26 7.2h3.4l1.2 1.2h25L57 7h4.6v6H57l-1.4-1.4h-25l-1.2 1.2H26Z" />
        <path d="M34.6 12.4h7.2v3.4h-7.2ZM36 3.6h4.4v4H36Z" opacity="0.75" />
        <path d="M37.2 15.8h2.2l1.2 4.4 8.8 7.6V29h-1.8l-8.4-6.6.4 6.6h-1.8l-.6-6.6-6.4 6.6h-2.2l7.6-8.4Z" />
      </>
    ),
  },
};

const iran: NationArms<'foot'> = {
  rifleman: {
    // One or two heavy rounds at a time, not a burst.
    report: { sound: 'weapon_rifle', each: true, rate: 0.76, gain: 1.15 },
    shot: { ...rounds.RIFLE, count: 2, gap: 0.2, flash: 0.24, length: 1.3, width: 0.015, hit: 1.4 },
    icon: (
      <>
        <path d="M14.4 11.6h7.2v3.6h-7.2ZM15.6 16h6v4.4h-4.8Z" opacity="0.6" />
        <path d="M25.2 6.8c0-3 2-5 4.8-5s4.8 1.8 5 4.4l1 .5v1.1H25.2Z" />
        <path d="M28 8.6h5.8l-.2 2-1.4 1H28.4Z" opacity="0.75" />
        <path d="M23.6 12.2h5.6l1.4 6.4 4.4-1.4.8 1.8-4.6 1.6h-7Z" />
        <g transform="translate(-1 2.2) rotate(-22 32 15)">
          <path d="M31.4 13.4h4.4v-.6h10.4v.7h14v1.4h-14v1.3h-3.4v4h-3.2v-4h-3.8l-4.4 1.4Z" />
          <path d="M38 10.4h5v1.5h-5ZM56 11.4h1.2v1.4H56Z" opacity="0.75" />
        </g>
        <path d="M29.8 21.4H35l1.6 5.4 3 .7V29h-6.8l-1.4-4.2Z" />
        <path d="M24.2 21.4H29l-1.8 4.2-2.4 2.3V29h-5.8v-1.4l2.8-1.8Z" opacity="0.6" />
      </>
    ),
  },
  rocket_trooper: {
    // Two wires run out behind it.
    report: { sound: 'weapon_rocket', rate: 1.08, then: { sound: 'whirr', after: 0.1 } },
    shot: { kind: 'missile', size: 1.05 },
    // Misagh, from the shoulder.
    at: { air: { like: 'ap_rocket', report: { sound: 'weapon_rocket', rate: 1.38, cutS: 0.9, gain: 0.8 }, shot: { kind: 'missile', size: 0.7 } } },
    icon: (
      <>
        <path d="M13.2 10.8c0-3 1.8-4.8 4.4-4.8s4.2 1.6 4.6 4l.8.5v1.1h-9.8Z" />
        <path d="M15.4 12.4H21l-.2 1.6h-5Z" opacity="0.75" />
        <path d="M10.6 14.8h9l3 1.6 6.4-.4.4 2-7.2 1.4-.6 2.8H11l-1.2-3Z" />
        <path d="M12 23.2h10.4l2.4 1.2v3.4l2.4.3v.9h-6v-2.6l-8.4.4Z" />
        <path d="M7.4 23.2H12l-.8 3.2.4 2.6H1.8l-1-3.2 2-.2 1 1.2 3.4-.5Z" opacity="0.6" />
        <path d="M2.6 5.2 4.8 4l7.4 14.4-2.2 1.2Z" opacity="0.6" />
        <path d="M27.4 9.8h28v5.4h-28ZM56.2 9h2.6v7h-2.6Z" />
        <path d="M33 4.2h9.4v4.8H33Z" opacity="0.75" />
        <path d="M37 16h7v2.6h-7Z" opacity="0.75" />
        <path d="M39.2 19.2h2.8l12.6 8.4V29h-2.4L42 23v6h-2v-6l-9.4 6h-2.4v-1.4Z" />
      </>
    ),
  },
};

export const FOOT: ArmsTable<'foot'> = { usa, china, united_kingdom, russia, iran };
