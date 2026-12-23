/** The pictures shown before, or instead of, the live scene. Taken from the engine by `npx tsx scripts/menuStills.ts`. No 3D code comes with this file. */

import type { StillShape } from './poster';
import type { MenuNation } from './posters';

export const stillUrl = (nation: MenuNation, shape: StillShape): string => `/menu/${nation}-${shape}.webp`;
export const emblemUrl = (nation: MenuNation): string => `/menu/${nation}-emblem.svg`;
/** Screens that take the tall still, as shapeFor() in poster.ts decides it for the live camera: for `<source media>`. */
export const TALL_MEDIA = '(max-aspect-ratio: 85/100)';
