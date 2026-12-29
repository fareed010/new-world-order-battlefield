/** Where the sun and moon stand, their colour, and the colour of the air near the horizon. */

import { Color, MathUtils, Vector3 } from 'three';

/** Local hour a match starts at when nothing else is said. */
export const FIRST_HOUR = 9;
/** Real seconds the first local hour of a match takes. */
const HOUR_S = 150;
/** The parts of a day, each up to an hour (past midnight counted on) the sun or moon nears but never reaches. */
const PARTS = [
  { from: 5, last: 16.9 },
  { from: 17, last: 18.4 },
  { from: 19, last: 27.5 },
] as const;

/** Local hour after `seconds` of a match that began at `start`: a battle by night, by day or at sunset stays one. */
export function hourAt(seconds: number, start = FIRST_HOUR): number {
  const from = start < PARTS[0].from ? start + 24 : start;
  const { last } = PARTS.findLast((p) => from >= p.from) ?? PARTS[0];
  const left = Math.max(0.01, last - from);
  return (from + left * (1 - Math.exp(-seconds / (HOUR_S * left)))) % 24;
}

const LATITUDE = MathUtils.degToRad(36);
const DECLINATION = MathUtils.degToRad(12);

/** Unit vector to the sun; it rises in the east (+X) and stands in the south (+Z) at noon. */
export function sunAt(hour: number, out: Vector3): Vector3 {
  const h = MathUtils.degToRad((hour - 12) * 15);
  const flat = Math.cos(DECLINATION) * Math.cos(h);
  return out
    .set(
      -Math.cos(DECLINATION) * Math.sin(h),
      Math.sin(LATITUDE) * Math.sin(DECLINATION) + Math.cos(LATITUDE) * flat,
      Math.sin(LATITUDE) * flat - Math.cos(LATITUDE) * Math.sin(DECLINATION),
    )
    .normalize();
}

/** Sunlight after its path through the air: near white overhead, deep orange at the horizon. */
export function sunColor(up: number, out: Color): Color {
  const path = 1 / (Math.max(0, up) + 0.09);
  return out.setRGB(Math.exp(-0.03 * path), Math.exp(-0.12 * path), Math.exp(-0.27 * path));
}

/** Daylight that has come through blown sand, in the middle of a cloud of smoke: as sandy as the ground and the sky around it. */
const SANDY_AIR = new Color(1.12, 0.8, 0.46);

/** What blown sand makes of the light in the air; by night there is no sun behind it to colour it. */
export function airTint(dust: number, daylight: number, out: Color): Color {
  return out.setRGB(1, 1, 1).lerp(SANDY_AIR, dust * daylight);
}

// The scattering of three's Sky shader for one direction, so haze and sky meet without a seam.
const RAYLEIGH = [5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5] as const;
const MIE = 7.0812e-4;
const MIE_TINT = [0.451084, 0.681483, 1] as const;
const OZONE = [0.3125, 1, 0.04375] as const;

export interface Air {
  rayleigh: number;
  mie: number;
  mieG: number;
}

/** Clear-sky colour `lift` above the horizon, `toSun` = cosine of the angle to the sun. */
export function airColor(air: Air, sunUp: number, lift: number, toSun: number, out: Color): Color {
  const energy = 1000 * Math.max(0, 1 - Math.exp(-(1.6110731556870734 - Math.acos(MathUtils.clamp(sunUp, -1, 1))) / 1.5));
  const cos = Math.max(0, sunUp);
  const ozonePath = 1 / Math.sqrt(cos * cos + 0.004);
  const sunFade = 1 - MathUtils.clamp(1 - Math.exp(sunUp), 0, 1);
  const rayleigh = Math.max(0, air.rayleigh - (1 - sunFade));
  const path = 1 / (lift + 0.02739 / (1 + lift * (18.6 + 26 * lift)));
  const g = air.mieG;
  const rPhase = 0.05968310365946075 * (1 + (toSun * 0.5 + 0.5) ** 2);
  const mPhase = (0.07957747154594767 * (1 - g * g)) / Math.pow(Math.max(1e-4, 1 - 2 * g * toSun + g * g), 1.5);
  const low = MathUtils.clamp(1 - sunUp, 0, 1) ** 5;
  const at = (i: 0 | 1 | 2): number => {
    const r = RAYLEIGH[i] * rayleigh;
    const m = MIE * air.mie * MIE_TINT[i];
    const through = Math.exp(-(r * 8400 * path + m * 1250 * path));
    const scatter = (energy * Math.exp(-0.016 * OZONE[i] * ozonePath) * (r * rPhase + m * mPhase)) / (r + m);
    const lin = Math.max(0, scatter * (1 - through)) ** 1.5;
    return lin * MathUtils.lerp(1, Math.sqrt(Math.max(0, scatter * through)), low) * 0.04 + 0.004 * through + [0, 0.0003, 0.00075][i];
  };
  return out.setRGB(at(0), at(1), at(2));
}
