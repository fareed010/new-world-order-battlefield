/**
 * What a unit gains while a player drives it (DRIVE / FIRE_AT / USE_ABILITY). Pure integer data: the engine
 * applies it and the client shows it. Percentages: 100 = unchanged. Sitting in a unit gives little by itself;
 * the edge comes from hitting flanks and rears, standing still to aim, and using the ability in time
 * (src/engine/__checks__/duels.ts holds a well-driven unit to about 65-75% wins against its equal).
 */

import { reachTo, withReach, type ReachTarget } from './reach';
import { SUBTILES_PER_TILE, type UnitCategory, type UnitDefinition, type WarheadId, type WeaponDefinition } from './units';

export const DRIVEN_BONUS = {
  /** Weapon range, rounded to whole tiles and always at least one tile more. */
  rangePct: 110,
  /**
   * A long shot (MatchConfig.longGuns): full damage as far as the range above, then falling evenly to this at the end
   * of the weapon's aimed range. Walls are built for it: a defence is broken from close by, or by artillery.
   */
  longShotPct: 50,
  longShotStructurePct: 10,
  damagePct: 100,
  cooldownPct: 95,
  /** Added to its sight, so that it sees what it can hit. */
  sightTiles: 2,
  /** Damage it takes. */
  damageTakenPct: 100,
  /** Its shots into a vehicle's flank and rear. */
  flankDamagePct: 115,
  rearDamagePct: 145,
  /** Steady aim: its shots after standing still for this many ticks. */
  steadyTicks: 20,
  steadyDamagePct: 112,
  /** Aimed at the crew, the cab and the tyres: its hits on what carries no weapon, counted as on a soft target. */
  unarmedDamagePct: 400,
  /** A machine's guns, laid by hand, on soldiers ... */
  soldierDamagePct: 250,
  /** ... and a soldier's on another soldier; who leads from the front is shot at the harder by soldiers. */
  duelDamagePct: 200,
  duelTakenPct: 190,
} as const;

export type AbilityId = 'sprint' | 'dash' | 'smoke' | 'siege' | 'flares' | 'repair' | 'boost';

export interface AbilityDefinition {
  name: string;
  /** What it does, in a few words (HUD). */
  hint: string;
  durationTicks: number;
  /** From its start until it can be used again. */
  cooldownTicks: number;
  /** Movement speed meanwhile; 0 = rooted. */
  speedPct: number;
  /** Damage taken from weapons meanwhile, of every warhead or only of `against`. */
  damageTakenPct: number;
  against?: readonly WarheadId[];
  /** Reload time meanwhile. */
  reloadPct: number;
  /** Repairs the unit and its nation's vehicles, ships and structures around it. */
  heal?: { everyTicks: number; pctOfMax: number; radiusTiles: number };
}

const ability = (a: Partial<AbilityDefinition> & Pick<AbilityDefinition, 'name' | 'hint' | 'durationTicks' | 'cooldownTicks'>): AbilityDefinition => ({
  speedPct: 100,
  damageTakenPct: 100,
  reloadPct: 100,
  ...a,
});

export const ABILITIES: Readonly<Record<AbilityId, AbilityDefinition>> = {
  sprint: ability({ name: 'Sprint', hint: 'run fast, hard to hit', durationTicks: 80, cooldownTicks: 300, speedPct: 180, damageTakenPct: 80 }),
  dash: ability({ name: 'Dash', hint: 'full throttle, hard to hit', durationTicks: 50, cooldownTicks: 240, speedPct: 180, damageTakenPct: 80 }),
  smoke: ability({ name: 'Smoke', hint: 'shots at you do half damage', durationTicks: 80, cooldownTicks: 400, damageTakenPct: 50 }),
  siege: ability({ name: 'Siege stance', hint: 'dig in: no driving, faster fire', durationTicks: 200, cooldownTicks: 500, speedPct: 0, reloadPct: 65 }),
  flares: ability({ name: 'Flares', hint: 'half the rockets lose you', durationTicks: 40, cooldownTicks: 360, damageTakenPct: 50, against: ['ap_rocket'] }),
  repair: ability({ name: 'Field repair', hint: 'mend yourself and what is near', durationTicks: 100, cooldownTicks: 600, heal: { everyTicks: 10, pctOfMax: 3, radiusTiles: 2 } }),
  /** Of drones: how fast is in each one's Flight.boostSpeed. */
  boost: ability({ name: 'Boost', hint: 'faster, but not once it dives at the target', durationTicks: 40, cooldownTicks: 120 }),
};
export const ABILITY_IDS = Object.keys(ABILITIES) as AbilityId[];

/** Vehicles this quick (subtiles per tick) dash; slower armed ones lay smoke. */
const DASH_SPEED = 40;

/** The ability of a unit, by what kind of unit it is: a new unit gets one without being named here. */
export function abilityOf(u: Pick<UnitDefinition, 'category' | 'weapon' | 'speed' | 'flight'>): AbilityId {
  if (u.flight) return 'boost';
  if (!u.weapon) return 'repair';
  if (u.category === 'infantry') return 'sprint';
  if (u.category === 'aircraft') return 'flares';
  if (u.category === 'naval') return 'smoke';
  if (u.weapon.warhead === 'he_shell') return 'siege';
  return u.speed >= DASH_SPEED ? 'dash' : 'smoke';
}

/** Shells that arc over buildings and rock; the rest fly straight and hit what stands in between. */
const ARCS: Readonly<Record<WarheadId, boolean>> = { small_arms: false, ap_rocket: false, cannon: false, he_shell: true };

/** Its shots clear buildings and rock: from the gun alone, whoever fires it. */
export const arcs = (w: Pick<WeaponDefinition, 'warhead'>): boolean => ARCS[w.warhead];

/** Body radius (subtiles) by which a driven unit is kept out of hostile vehicles and ships; 0 = walked through. */
export const HULL_RADIUS: Readonly<Record<UnitCategory, number>> = { infantry: 0, vehicle: 92, naval: 120, aircraft: 0 };

/** A driven unit that crushes runs over hostile soldiers this close (subtiles) to its centre. */
export const CRUSH_RADIUS = 112;

/** Heavy tracks, and a walker's feet, crush soldiers. */
export function crushes(u: Pick<UnitDefinition, 'category' | 'armorClass'>): boolean {
  return u.category === 'vehicle' && u.armorClass === 'heavy';
}

export type Gun = Pick<WeaponDefinition, 'damage' | 'rangeTiles' | 'rangeVs' | 'cooldownTicks' | 'aimedRangeTiles'>;
/** A weapon in a player's hands: its ranges are how far his aim carries, `full` how far it does all its damage. */
export type HandGun<W extends Gun = Gun> = W & { full: Pick<Gun, 'rangeTiles' | 'rangeVs'> };
const known = new WeakMap<Gun, HandGun<Gun>>();

/** The weapon as it fires from a unit driven by a player (one object per weapon, reused). */
export function drivenWeapon<W extends Gun>(w: W): HandGun<W> {
  let d = known.get(w);
  if (!d) {
    const full = (tiles: number) => Math.max(tiles + 1, Math.floor((tiles * DRIVEN_BONUS.rangePct + 50) / 100));
    const further = w.aimedRangeTiles === undefined ? 0 : w.aimedRangeTiles - w.rangeTiles;
    d = {
      ...withReach<Gun>(w, (tiles) => Math.max(full(tiles), tiles + further)),
      damage: Math.max(1, Math.floor((w.damage * DRIVEN_BONUS.damagePct) / 100)),
      full: withReach({ rangeTiles: w.rangeTiles, rangeVs: w.rangeVs }, full),
      cooldownTicks: Math.max(1, Math.floor((w.cooldownTicks * DRIVEN_BONUS.cooldownPct) / 100)),
    };
    known.set(w, d);
  }
  return d as HandGun<W>;
}

/** Damage of a hand-aimed shot at this distance (subtiles), percent: 100 as far as `full`. Null = at the ground. */
export function aimedPct(w: Pick<Gun, 'rangeTiles' | 'rangeVs'> & Partial<Pick<HandGun, 'full'>>, distance: number, target: ReachTarget | null): number {
  if (!w.full) return 100;
  const fullTiles = target ? reachTo(w.full, target) : w.full.rangeTiles;
  const past = distance - (fullTiles * SUBTILES_PER_TILE + (SUBTILES_PER_TILE >> 1));
  const over = ((target ? reachTo(w, target) : w.rangeTiles) - fullTiles) * SUBTILES_PER_TILE;
  if (past <= 0 || over <= 0) return 100;
  const least = target?.kind === 'structure' ? DRIVEN_BONUS.longShotStructurePct : DRIVEN_BONUS.longShotPct;
  return 100 - Math.floor(((100 - least) * Math.min(past, over)) / over);
}
