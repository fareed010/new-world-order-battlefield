/** A made-up row of ARSENALS with the longest words a card may carry, for /dev3d?cards=1 and the checks. Never in the game. */

import { SLOTS, type SlotId } from '@/app/arsenal/arms';
import { AIR_GUARD, type NationalArms } from '@/config/arsenal';
import { playedTree, type PlayableCountryId } from '@/config/countries';

/** What a card has room for: src/app/arsenal/__checks__/arms.ts holds every real row to it. */
export const CARD_ROOM = { name: 27, trait: 17, traitWords: 4 } as const;

const NAMES: Readonly<Record<SlotId, string>> = {
  rifleman: 'QBZ-191 Rifleman',
  rocket_trooper: 'NLAW and Starstreak Trooper',
  jade_guard: 'QLU-11 Grenadier',
  highland_ranger: 'L115A3 Sniper',
  recon_buggy: 'Mengshi CSK-181',
  light_tank: 'Type 15 Light Tank',
  heavy_tank: 'Challenger 2',
  artillery: 'PHL-16 Rocket Artillery',
  volna_battery: 'Tornado-S Rocket Battery',
  zagros_battery: 'Fajr-5 Rocket Launcher',
  air_guard: 'Pantsir-S1 Air Defence',
  attack_helicopter: 'Z-10 Attack Helicopter',
  talon_vtol: 'F-35B Lightning',
  gunboat: 'River-class Patrol Ship',
  destroyer: 'Admiral Gorshkov Frigate',
  drone_team: 'Prince Vandal Drone Team',
  fpv_drone: 'KVN Prince Vandal',
};

export function madeUpArms(nation: PlayableCountryId): NationalArms {
  const { units } = playedTree(nation);
  return { units: Object.fromEntries(Object.values(SLOTS).flat().filter((id) => id in units || id === AIR_GUARD.id).map((id) => [id, { name: NAMES[id], trait: 'Stops two rockets' }])) };
}
