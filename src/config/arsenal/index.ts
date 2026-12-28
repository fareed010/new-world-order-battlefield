/**
 * Native weapons (MatchConfig.nativeArms; docs/loops/263-native-weapons-and-fpv.md): what each nation has in the slots every
 * nation shares. Ids stay, so whatever knows a `heavy_tank` still does. buildTechTree in ../countries merges a row; a nation
 * without one has the common arms. One file a nation: its looks and sounds are in src/app/arsenal.
 */

import type { PlayableCountryId } from '../countries';
import { china } from './china';
import { iran } from './iran';
import { russia } from './russia';
import type { NationalArms } from './types';
import { united_kingdom } from './united_kingdom';
import { usa } from './usa';

export { AIR_GUARD } from './airGuard';
export { DRONE_ROWS, DRONE_RULES, DRONE_TEAM, FPV_DRONE, POSTS_AGAINST_DRONES, againstDrones, dronesOf } from './drones';
export type { AgainstDrones, DroneRow } from './drones';
export type { NationalArms, NationalUnit } from './types';

export const ARSENALS: Readonly<Partial<Record<PlayableCountryId, NationalArms>>> = { usa, china, united_kingdom, russia, iran };

/** Whether this nation's weapons are built yet. */
export const hasOwnArms = (nation: PlayableCountryId): boolean => Object.keys(ARSENALS[nation]?.units ?? {}).length > 0;
