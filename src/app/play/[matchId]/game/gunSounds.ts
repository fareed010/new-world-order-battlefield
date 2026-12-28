/** What a weapon sounds like: its warhead first, as in the picture (game3d/fx/rounds.ts), then who carries it. */

import type { SfxId } from '@/app/audio/catalog';
import { plainReach } from '@/config/reach';
import type { UnitDefinition, WeaponDefinition } from '@/config/units';

type Gun = Pick<WeaponDefinition, 'warhead' | 'rangeTiles' | 'cooldownTicks' | 'splashTiles'>;

/** The report every nation's weapon of this kind has: the game asks reportOf in src/app/arsenal. */
export function commonReport(category: UnitDefinition['category'], w: Gun): SfxId {
  switch (w.warhead) {
    case 'small_arms':
      return category === 'aircraft' ? 'weapon_heli_gun' : category === 'infantry' ? 'weapon_rifle' : 'weapon_vehicle_mg';
    case 'ap_rocket':
      return 'weapon_rocket';
    case 'cannon':
    case 'he_shell':
      if (category === 'naval') return 'weapon_naval_gun';
      // One man's gun, however heavy its round: a marksman's rifle, a repeating hand cannon.
      if (category === 'infantry') return 'weapon_rifle';
      if (w.splashTiles >= 1 || plainReach(w) >= 8) return 'weapon_artillery';
      return w.cooldownTicks <= 16 ? 'weapon_vehicle_mg' : 'weapon_tank_cannon';
  }
}
