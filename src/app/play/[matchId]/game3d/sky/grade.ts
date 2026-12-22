/**
 * One grade for every hour and weather: how bright the picture is, and how country out of sight stands back from
 * what the player sees now. The light in the open is metered, so dusk is no black hole and a night with a lifted sky
 * is not brighter than the morning.
 */

import { MathUtils, type Color } from 'three';

/** What a white sheet in the open should come to in the view from above, by night and by day. */
const AIM_NIGHT = 0.66;
const AIM_DAY = 1.12;
/** Added while the sun is low: level ground gets little of a light that still fills the sky. */
const AIM_LOW_SUN = 0.35;
/** How much of the way to it the exposure goes: the rest is left to the hour and the weather. */
const PULL = 0.8;
/** At eye level the light is as it falls, but never darker than this. */
const EYE_FLOOR = 0.3;
/** The most the lens may open or close; beyond it fires and lamps would blind, so the light of the sky makes up the rest. */
const RANGE = [0.4, 2.4] as const;
/** Light on the picture of unexplored country, as a share of the light in the open. */
const UNSEEN_SHARE = 0.34;
/** That picture's own light by night, the air over it included, and what the day adds. */
const UNSEEN_NIGHT = 0.22;
const UNSEEN_DAY = 0.17;

export function luminance(c: Readonly<Color>): number {
  return c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
}

export interface Metered {
  exposure: number;
  /** What the light of the sky is multiplied by. */
  sky: number;
}

/** Exposure and sky light for a white sheet of colour `open`; `above` = 1 in the view from above, 0 at eye level; `space` = 1 at the globe, which has its own light. */
export function meter(open: Readonly<Color>, daylight: number, shut: number, above: number, space: number, out: Metered): Metered {
  const plain = MathUtils.lerp(1.75 + 0.15 * shut, 0.95 + 0.38 * shut, daylight);
  const level = Math.max(1e-4, plain * luminance(open));
  const aim = MathUtils.lerp(AIM_NIGHT, AIM_DAY, daylight) + AIM_LOW_SUN * 4 * daylight * (1 - daylight);
  const metered = Math.pow(aim / level, PULL);
  const floored = Math.max(1, Math.pow(EYE_FLOOR / level, PULL));
  const wanted = MathUtils.lerp(MathUtils.lerp(floored, metered, above), 1, space);
  const lens = MathUtils.clamp(wanted, RANGE[0], RANGE[1]);
  out.exposure = plain * lens;
  out.sky = Math.max(1, wanted / lens);
  return out;
}

/** What the picture of unexplored country, which knows only day and night, is multiplied by to lie in the same light as the rest. */
export function unseenGain(open: Readonly<Color>, daylight: number, out: Color): Color {
  const level = luminance(open);
  // The low sun leaves the land in sight in long shadows, which this picture has none of.
  const share = (UNSEEN_SHARE * (1 - 0.9 * daylight * (1 - daylight))) / (UNSEEN_NIGHT + UNSEEN_DAY * daylight);
  // Half the colour of the light: the air over the land has the other half already.
  return out.setRGB((open.r + level) / 2, (open.g + level) / 2, (open.b + level) / 2).multiplyScalar(share);
}
