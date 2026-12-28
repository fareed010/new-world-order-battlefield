/** Boats and ships of the nations: looks and sounds of their own (what a row may hold: ./arms.ts). Each nation has a block of its own, so that several can be built at once. */

import { RUNNING, voiced } from '@/app/audio/running';
import * as rounds from '@/app/play/[matchId]/game3d/fx/rounds';
import type { ArmsTable, NationArms } from './arms';

const usa: NationArms<'sea'> = {
  gunboat: {
    // 25 mm, fore and aft.
    report: { sound: 'weapon_tank_cannon', each: true, rate: 1.95, gain: 0.5, cutS: 0.34 },
    shot: { ...rounds.MACHINE_GUN, count: 4, gap: 0.11, length: 1.5, width: 0.02 },
    running: voiced(RUNNING.boat, 1.1),
    icon: (
      <>
        <path d="M2.6 20h41l17.8-2.6-8 8.8H5Z" />
        <path fillRule="evenodd" d="M16 19v-4.6h5.4V8.6h13.2l4 5.8h4.8l2.4 4.6ZM24 10.4v2.8h4v-2.8ZM30 10.4v2.8h5.2l-1.8-2.8Z" />
        <path d="M27 1h1.4v6.8H27ZM23.6 2.4h8.2v1.3h-8.2Z" opacity="0.75" />
        <path d="M47.4 17.6v-3l1.2-1.4h3l.6.6h8.4v1.3h-8.4l.4 1.8ZM14 19v-3l-1.2-1.4h-3l-.6.6H1.6v1.3h7.6V19Z" />
        <path d="M2 27.4h53v1.6H2Z" opacity="0.35" />
      </>
    ),
  },
  destroyer: {
    report: { sound: 'weapon_naval_gun' },
    shot: { kind: 'shell', flash: 1 },
    at: { air: { like: 'ap_rocket', report: { sound: 'weapon_rocket', rate: 0.84, gain: 1.1 }, shot: { kind: 'missile', size: 1.15 } } },
    icon: (
      <>
        <path d="M1.4 20.4h43l18.4-3-6.4 9.2H3.4Z" />
        <path fillRule="evenodd" d="M8 19.4v-4h5l1.4-6h4.8l1 6h2.6l1.4-6H29l.8 4.6h2V8.4L34 6.2h6.6l3.4 3.2v10ZM36 9.2l-1.4 1.4v2.2L36 14.2h2.4l1.4-1.4v-2.2l-1.4-1.4Z" />
        <path d="m35.6 5.4-4-5.4h1.8l5 5.4ZM28.6 2h8.6v1.2h-8.6Z" opacity="0.75" />
        <path d="M46.6 18.6v-2.4l1.4-1.8h3.4l.6.8h8v1.2h-8v1.6Z" />
        <path d="M1.4 27.6h56v1.4h-56Z" opacity="0.35" />
      </>
    ),
  },
};

const china: NationArms<'sea'> = {
  gunboat: {
    // All eight in one go, from both sides in turn; against aircraft one.
    report: { sound: 'weapon_rocket', each: true, gain: 0.42, rate: 0.9 },
    shot: { kind: 'salvo', count: 8, gap: 0.15 },
    at: { air: { like: 'ap_rocket', report: { sound: 'weapon_rocket', rate: 1.2 }, shot: { kind: 'missile', size: 1 } } },
    running: voiced(RUNNING.boat, 0.9),
    // Two sharp hulls under one bridge, launchers at the stern.
    icon: (
      <>
        <path d="M4 17.6h38l19.6 2.6L50 23.4H5.4Z" />
        <path d="M5.6 24.2h15.6l-1.6 2.8H7ZM30 24.2h19.6l-7 2.8H31.4Z" />
        <path fillRule="evenodd" d="M21.6 16.8 25 8h10.4l7.6 8.8ZM29.6 10v2.6h7.2L34.6 10Z" />
        <path d="M5 16.8v-6l3-1.6h10.6v7.6Z" />
        <path d="M8 11.4h8.6v1.2H8ZM8 14h8.6v1.2H8Z" opacity="0.35" />
        <path d="M27.4 1h1.2v6.4h-1.2ZM24.8 2.8h6.4v1.2h-6.4ZM45.6 14.6h3l.4 1h5v1h-5l-.4.8h-3Z" opacity="0.75" />
        <path d="M2 27.8h53v1.2H2Z" opacity="0.35" />
      </>
    ),
  },
  destroyer: {
    report: { sound: 'weapon_naval_gun', rate: 0.86, gain: 1.05 },
    shot: { kind: 'shell', flash: 1.15 },
    at: { air: { like: 'ap_rocket', report: { sound: 'cough', rate: 0.72, gain: 1.1, then: { sound: 'weapon_rocket', after: 0.4, rate: 0.9 } }, shot: { kind: 'missile', size: 1.2, climb: 0.2 } } },
    running: voiced(RUNNING.ship, 0.9),
    // A long closed hull and one smooth tower that holds bridge, mast and radars.
    icon: (
      <>
        <path d="M.8 18.6h45.6l17-3.4-6.6 11.6H2.6Z" />
        <path fillRule="evenodd" d="M25.4 17.8 27.6 7.4h4L33 1.4h5.6L40 7.4h2.6l3.8 10.4ZM30.6 9.4v4.2h4.2V9.4ZM36.6 9.4v4.2h5l-1.6-4.2Z" />
        <path d="M5.6 17.8v-6.4h10.2l1-2.8h5l1.6 9.2Z" />
        <path d="M10 14h4v3.8h-4Z" opacity="0.35" />
        <path d="M48.6 17v-2.6l2-1.6h3.4l.6.6h6.8v1.2h-6.8v1.4Z" />
        <path d="M.8 27.8h57V29H.8Z" opacity="0.35" />
      </>
    ),
  },
};

const united_kingdom: NationArms<'sea'> = {
  gunboat: {
    report: { sound: 'weapon_tank_cannon', each: true, rate: 1.5, gain: 0.6, cutS: 0.6 },
    shot: { ...rounds.MACHINE_GUN, count: 3, gap: 0.22, flash: 0.36, width: 0.022, hit: 1.8 },
    // A ship's engine, not a racing boat's.
    running: voiced(RUNNING.ship, 1.2),
    icon: (
      <>
        <path d="M2 20.4h32l1.4-3h27l-5.8 9.2H4Z" />
        <path fillRule="evenodd" d="M27 19.4V13h4V8.4h11.4l3 4v4H34.6l-1.4 3ZM34 10v2h8l-1.4-2Z" />
        <path d="M35.6 1h1.2v7h-1.2ZM32.6 2.6h7.2v1.2h-7.2Z" opacity="0.75" />
        <path d="M48.6 16.4v-2.6h3.2l.6.6h6v1h-6v1Z" />
        <path d="M22 19.4v-5h3.6v5ZM11 19.4V9.6h1.2v5.2l8-4.8.6 1-8.6 5.4v3Z" opacity="0.6" />
        <path d="M1.4 27.6h56v1.4h-56Z" opacity="0.35" />
      </>
    ),
  },
  destroyer: {
    report: { sound: 'weapon_naval_gun', rate: 1.32, gain: 0.95, cutS: 1.1 },
    shot: { kind: 'shell', flash: 0.85 },
    at: { air: { like: 'ap_rocket', report: { sound: 'weapon_rocket', rate: 0.72, gain: 1.15 }, shot: { kind: 'missile', size: 1.25, climb: 0.15 } } },
    icon: (
      <>
        <path d="M1.4 20.6h43l18.4-2.8-6 8.8H3.6Z" />
        <path d="M6 19.6v-3.8h9V11h7v4.8h3v3.8Z" />
        <path fillRule="evenodd" d="M26 19.6v-6h4.6L33 5.6h4.4l2.4 8H44v6ZM34 15.4v1.6h7.4v-1.6Z" />
        <path d="M35.2.2a2.9 2.9 0 1 1 0 5.8 2.9 2.9 0 0 1 0-5.8Z" />
        <path d="M17.6 5.6h1v5h-1ZM15 6.4h6.2v2.2H15Z" opacity="0.75" />
        <path d="M47 18.8v-3h4.4l.6 1h7.4V18H52v.8Z" />
        <path d="M1.4 27.6h56v1.4h-56Z" opacity="0.35" />
      </>
    ),
  },
};

const russia: NationArms<'sea'> = {
  gunboat: {
    report: { sound: 'weapon_vehicle_mg', rate: 1.04 },
    shot: { ...rounds.MACHINE_GUN, count: 6, gap: 0.06 },
    running: voiced(RUNNING.boat, 1.2),
    icon: (
      <>
        <path d="M5 19.6h38l17.6-2.4-9 9H7.4Z" />
        <path fillRule="evenodd" d="M13 18.6l2-7.4h17.6l9 7.4ZM19 12.8v2.8h5v-2.8ZM26 12.8v2.8h7.8L31 12.8Z" />
        <path d="M22 10.2V7.6h4.4l.8.8h9.4v1.1h-9.4l-.8.7ZM15.4 3h1v8h-1ZM12.6 4.4h6.6v1.2h-6.6Z" opacity="0.75" />
        <path d="M2 27.4h53v1.6H2Z" opacity="0.35" />
      </>
    ),
  },
  destroyer: {
    report: { sound: 'weapon_naval_gun', rate: 0.72, gain: 1.1 },
    shot: { kind: 'shell', flash: 1.3 },
    at: { air: { like: 'ap_rocket', report: { sound: 'cough', rate: 0.9, then: { sound: 'weapon_rocket', after: 0.28, rate: 1.06 } }, shot: { kind: 'missile', size: 1.05, climb: 0.2 } } },
    icon: (
      <>
        <path d="M1.4 20.6h43l18.4-3.2-6 9.2H3.6Z" />
        <path d="M8 19.6v-4.4h12l1.4-3h6l2 7.4Z" />
        <path fillRule="evenodd" d="M27.6 19.6 31.4 3h4l4.6 9.6 3.4 1.4v5.6ZM33.6 13v1.6h5V13Z" />
        <path d="M32.8 0h1.2v3h-1.2ZM30.6 4.4h6.2v1.2h-6.2Z" opacity="0.75" />
        <path d="M46.4 18.8v-2.4l1.6-1.8h3.2l.6.8h7.6v1.2h-7.6v2Z" />
        <path d="M1.4 27.6h56v1.4h-56Z" opacity="0.35" />
      </>
    ),
  },
};

const iran: NationArms<'sea'> = {
  gunboat: {
    report: { sound: 'weapon_rocket', rate: 1.36, gain: 0.85 },
    shot: { kind: 'missile', size: 0.75 },
    // Petrol engines at full cry, and nothing round the crew.
    running: { layers: [{ sound: null, made: 'racer', level: [0.3, 0.85], pitch: [0.5, 1.2] }, RUNNING.boat.layers[1]], reach: 3.4, enclosed: 0.1 },
    icon: (
      <>
        <path d="M8 21.4 39.4 17 62 11.6 45.6 24.2 12 27Z" />
        <path d="M30.4 17.4l3.4-5h1.4l-1 4.6ZM5.4 17.6h4.4l.6 6.6H6.6Z" opacity="0.75" />
        <path d="M25 11.2c0-1.4.9-2.3 2.2-2.3s2.2.9 2.2 2.3-.9 2.2-2.2 2.2-2.2-.8-2.2-2.2ZM24.6 14h5l.8 3.4-6 .9Z" />
        <path d="M11 11.6 21.6 8.4l1.6 5.2-10.6 3.2ZM16 17.4h3v2H16Z" />
        <path d="M0 27.6h8L4.6 25ZM10 28h38v1.2H10Z" opacity="0.35" />
      </>
    ),
  },
  destroyer: {
    // A small gun: quick, light, twice in a row.
    report: { sound: 'weapon_naval_gun', each: true, rate: 1.42, gain: 0.7, cutS: 0.9 },
    shot: { kind: 'shell', count: 2, gap: 0.5, flash: 0.7 },
    at: { air: { like: 'ap_rocket', report: { sound: 'weapon_rocket', rate: 1.24 }, shot: { kind: 'missile', size: 0.8 } } },
    running: voiced(RUNNING.ship, 1.14),
    icon: (
      <>
        <path d="M1.4 21.8h46l15.4-2.6-5.4 7.6H4Z" />
        <path d="M20 20.8v-5.2h4.4l.8-3.6h4l.6 3.6h2.6l1-4.4h6l3.2 4.4v5.2Z" />
        <path d="M34.6 1h1.1l1.7 9.6h-1.2l-.5-3h-1.1l-.5 3h-1.2ZM32.4 3.4h5.6v1.1h-5.6Z" opacity="0.75" />
        <path d="M46.6 20.4v-2.2l1.2-1.4h2.4l.6.6h6.6v1.1h-6.6v1.9Z" />
        <path d="M3 17.4h10.6v.9H3ZM5.6 19.6c0-1 .8-1.5 2-1.5h2.2l1.2 1.5v1.2H5.6Z" opacity="0.6" />
        <path d="M1.4 27.6h56v1.4h-56Z" opacity="0.35" />
      </>
    ),
  },
};

export const SEA: ArmsTable<'sea'> = { usa, china, united_kingdom, russia, iran };
