/** The five pictures behind the main menu. The left third stays open and calm: the menu stands there. */

import type { PlayableCountryId } from '@/config/countries';
import type { Actor, Poster } from './poster';

export const MENU_NATIONS = ['usa', 'china', 'united_kingdom', 'russia', 'iran'] as const satisfies readonly PlayableCountryId[];
export type MenuNation = (typeof MENU_NATIONS)[number];
export const isMenuNation = (id: string): id is MenuNation => (MENU_NATIONS as readonly string[]).includes(id);

/** A helicopter on its round over the base; it never comes nearer than it starts, so it stays in the picture. */
const patrol = (ahead: number, right: number): Actor => ({
  type: 'attack_helicopter',
  at: [ahead, right],
  turn: 225,
  route: [[ahead + 0.5, right - 1.6], [ahead + 3, right - 2.4], [ahead + 5, right + 0.8], [ahead + 2.6, right + 1.8], [ahead, right]],
  speed: 0.4,
  wide: true,
});

export const POSTERS: Readonly<Record<MenuNation, Poster>> = {
  // First light over the dry west: the sun comes up behind the base.
  usa: {
    map: 'usa',
    origin: [37, 72],
    yaw: 345,
    hour: 6.4,
    weather: 'clear',
    air: 'dust',
    look: { exposure: 1.05, contrast: 1.42, saturation: 0.98, shadows: '#c6d6ea', lights: '#ffdfb4' },
    key: { power: 5, color: '#ffe6cc', at: [-0.4, -1.6, 1.3] },
    actors: [
      { type: 'heavy_tank', at: [1.26, 0.46], turn: 218 },
      { type: 'heavy_tank', at: [3.3, 1.75], turn: 208 },
      { type: 'rifleman', at: [2.05, -0.02], turn: 205 },
      { type: 'rifleman', at: [2.3, 0.1], turn: 150 },
      { type: 'talon_vtol', at: [10, 4.4], turn: 215, route: [[4, 1.5], [2, -6], [12, -9], [20, 2]], speed: 1.6, wide: true },
      { type: 'recon_buggy', at: [5.2, -1.2], turn: 90, route: [[5.2, 0.6], [6.2, 1], [6.4, -4], [5.4, -4]], speed: 0.6 },
      patrol(6.6, 0.75),
    ],
    buildings: [
      { type: 'war_factory', at: [8.4, 3.6] },
      { type: 'barracks', at: [8.4, -1] },
      { type: 'radar', at: [11, 1.2] },
      { type: 'power_plant', at: [24, 3.5], health: 0.2 },
    ],
    flags: [{ at: [3.3, -0.12], high: 0.8 }],
    flashes: [-24, 4],
    wide: { eye: [0, 0, 0.17], look: [1.5, 0.04, 0.17], fov: 35 },
    tall: { eye: [-0.55, 0.2, 0.24], look: [1.4, 0.42, -0.5], fov: 58 },
  },
  // Evening on the road to the front, one tank behind the other.
  china: {
    map: 'chn',
    origin: [83, 91],
    yaw: 165,
    hour: 17.7,
    weather: 'clear',
    air: 'dust',
    look: { exposure: 1.12, contrast: 1.4, saturation: 0.98, shadows: '#c9d4e6', lights: '#ffd9ac' },
    key: { power: 6.5, color: '#ffe2c4', at: [-0.4, -1.6, 1.3] },
    actors: [
      { type: 'heavy_tank', at: [1.4, 0.5], turn: 218 },
      { type: 'heavy_tank', at: [3, 1.35], turn: 212 },
      { type: 'heavy_tank', at: [4.4, 2.1], turn: 212 },
      { type: 'light_tank', at: [4.2, 0.35], turn: 200 },
      { type: 'jade_guard', at: [2, -0.1], turn: 205 },
      { type: 'jade_guard', at: [2.2, 0.03], turn: 205 },
      { type: 'jade_guard', at: [2.42, -0.14], turn: 205 },
      patrol(6.4, 0.6),
    ],
    buildings: [
      { type: 'war_factory', at: [8.4, 3.6] },
      { type: 'barracks', at: [8.4, -0.6] },
      { type: 'radar', at: [12, 1.4] },
      { type: 'power_plant', at: [24, 3.5], health: 0.2 },
    ],
    flags: [{ at: [3.5, -0.15], high: 1.02 }],
    flashes: [-26, 2],
    wide: { eye: [0, 0, 0.2], look: [1.5, 0.04, 0.3], fov: 34 },
    tall: { eye: [-0.55, 0.2, 0.24], look: [1.4, 0.42, -0.22], fov: 58 },
  },
  // A village in the hills as the sun comes up.
  united_kingdom: {
    map: 'gbr',
    origin: [20, 66],
    yaw: 325,
    hour: 6.4,
    weather: 'clear',
    air: 'dust',
    look: { exposure: 1.2, contrast: 1.38, saturation: 0.86, shadows: '#c4d2e4', lights: '#ffdcb0' },
    key: { power: 6, color: '#ffe9d0', at: [-0.4, -1.6, 1.3] },
    actors: [
      { type: 'heavy_tank', at: [1.4, 0.5], turn: 218 },
      { type: 'light_tank', at: [3.2, 1.7], turn: 205 },
      { type: 'highland_ranger', at: [1.95, -0.06], turn: 215 },
      { type: 'highland_ranger', at: [2.15, 0.08], turn: 170 },
      { type: 'highland_ranger', at: [2.6, -0.2], turn: 200 },
      patrol(6, 0.7),
    ],
    buildings: [
      { type: 'war_factory', at: [9, 3.6] },
      { type: 'barracks', at: [7.6, -0.6] },
      { type: 'radar', at: [10, 1.4] },
      { type: 'power_plant', at: [24, 3.5], health: 0.2 },
    ],
    flags: [{ at: [3.3, -0.12], high: 0.8 }],
    flashes: [-26, 2],
    wide: { eye: [0, 0, 0.2], look: [1.5, 0.04, 0.3], fov: 34 },
    tall: { eye: [-0.55, 0.2, 0.26], look: [1.4, 0.42, -0.22], fov: 58 },
  },
  // Rocket launchers in the snow.
  russia: {
    map: 'rus',
    origin: [73, 56],
    yaw: 150,
    hour: 17.9,
    weather: 'clear',
    snow: 1,
    air: 'snow',
    look: { exposure: 1, contrast: 1.4, saturation: 0.88, shadows: '#c2d6ee', lights: '#ffdcb6' },
    key: { power: 4.5, color: '#ffe6cc', at: [-0.4, -1.6, 1.3] },
    actors: [
      { type: 'volna_battery', at: [1.75, 0.5], turn: 240, aims: [8, -14] },
      { type: 'volna_battery', at: [3.5, 1.7], turn: 240, aims: [8, -14] },
      { type: 'heavy_tank', at: [4.6, -0.2], turn: 215 },
      { type: 'rifleman', at: [2, -0.35], turn: 205 },
      { type: 'rifleman', at: [2.25, -0.22], turn: 150 },
      patrol(6.2, 0.4),
    ],
    buildings: [
      { type: 'war_factory', at: [8.4, 3.6] },
      { type: 'barracks', at: [8.4, -0.6] },
      { type: 'radar', at: [12, 1.4] },
      { type: 'power_plant', at: [24, 3.5], health: 0.2 },
    ],
    flags: [{ at: [3.4, -0.5], high: 0.8 }],
    flashes: [-26, 2],
    wide: { eye: [0, 0, 0.2], look: [1.5, 0.04, 0.3], fov: 35 },
    tall: { eye: [-0.55, 0.2, 0.24], look: [1.4, 0.42, -0.22], fov: 58 },
  },
  // Dawn on the plateau.
  iran: {
    map: 'irn',
    origin: [85, 71],
    yaw: 325,
    hour: 6.4,
    weather: 'clear',
    air: 'dust',
    look: { exposure: 1.05, contrast: 1.4, saturation: 0.98, shadows: '#cdd4e2', lights: '#ffdca8' },
    key: { power: 4, color: '#ffe2c0', at: [-0.4, -1.6, 1.3] },
    actors: [
      { type: 'zagros_battery', at: [1.75, 0.5], turn: 240, aims: [8, -14] },
      { type: 'zagros_battery', at: [3.5, 1.7], turn: 240, aims: [8, -14] },
      { type: 'heavy_tank', at: [4.6, -0.2], turn: 215 },
      { type: 'rifleman', at: [2, -0.35], turn: 205 },
      { type: 'rifleman', at: [2.25, -0.22], turn: 150 },
      patrol(6.4, 0.5),
    ],
    buildings: [
      { type: 'war_factory', at: [8.4, 3.6] },
      { type: 'barracks', at: [8.4, -0.6] },
      { type: 'radar', at: [12, 1.4] },
      { type: 'power_plant', at: [24, 3.5], health: 0.2 },
    ],
    flags: [{ at: [3.4, -0.5], high: 0.8 }],
    flashes: [-26, 2],
    wide: { eye: [0, 0, 0.2], look: [1.5, 0.04, 0.3], fov: 35 },
    tall: { eye: [-0.55, 0.2, 0.24], look: [1.4, 0.42, -0.22], fov: 58 },
  },
};
