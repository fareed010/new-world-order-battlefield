/** How ground looks that somebody of the nation has seen and nobody sees now: one shade for the land and for all that lies on it. */

import type { IUniform } from 'three';

/** What the terrain knows of the fog of war, shared with whoever else draws on the ground. `uTiles`: red = 0 unexplored, 0.5 explored, 1 in sight, per tile. */
export type FogUniforms = Record<'uTiles' | 'uSize' | 'uDaylight' | 'uAtEyeLevel' | 'uMapped', IUniform>;

/** Needs the uniforms uDaylight, uAtEyeLevel and uMapped. */
export const OUT_OF_SIGHT = /* glsl */ `
// Land of a theatre, all of which is on the map, where nobody of the side looks now.
vec3 mapped(vec3 color) {
  return mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, 0.74) * mix(mix(vec3(0.8, 0.83, 0.88), vec3(0.56, 0.6, 0.67), uDaylight), vec3(0.82, 0.85, 0.89), uAtEyeLevel);
}
vec3 outOfSight(vec3 color) {
  if (uMapped > 0.5) return mapped(color);
  float grey = dot(color, vec3(0.2126, 0.7152, 0.0722));
  return mix(vec3(grey), color, mix(0.3, 0.72, uAtEyeLevel)) * mix(vec3(0.42, 0.45, 0.5), vec3(0.82, 0.85, 0.89), uAtEyeLevel);
}
`;
