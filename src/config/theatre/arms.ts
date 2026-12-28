/**
 * What each side of World Crisis fights with, by name: the real type in every slot, and whose looks and sounds it has. Its numbers are
 * those of ./forces.ts, the same for both sides, so there is no place here for a number, a description or a claim.
 *
 * ./index.ts does not export it on purpose: all of that module is part of SIM_CONTENT_HASH, and a name decides nothing in a match.
 * Types of public knowledge only: no single ship, unit or base.
 */
import type { CountryId, UnitTypeId } from '@/shared/types';
import { ARSENALS } from '../arsenal';
import type { PlayableCountryId } from '../countries';
import type { BaseUnitId } from '../units';
import type { FlightKind, SiteSpec, TheatreStructureId, TheatreUnitId } from './types';

/** Units whose names are the same as in every other match: ../arsenal has them. */
type Shared = 'rifleman' | 'rocket_trooper' | 'recon_buggy' | 'light_tank' | 'heavy_tank' | 'artillery' | 'attack_helicopter' | 'destroyer';
type Unit = Shared | TheatreUnitId | Extract<BaseUnitId, 'hover_transport'>;
type Battery = Extract<TheatreStructureId, `sam_${string}`>;

export interface OwnName {
  name: string;
  /** For the small line of a card, under what the thing is for. */
  short: string;
  /** The slot of src/app/arsenal it looks and sounds like, where that is not its own id. */
  as?: UnitTypeId;
  /** Of a point defence: it has missiles alone, so no tracers are seen. */
  gunless?: true;
}
/** Counted in a sentence: "6 Shahed drones". */
export interface OwnFlight {
  one: string;
  many: string;
  short: string;
}
/** null = nothing certain to say: it keeps the plain word for what it is. */
export interface SideArms {
  nation: PlayableCountryId;
  units: Readonly<Record<Unit, OwnName | null>>;
  structures: Readonly<Record<Battery, OwnName>>;
  flights: Readonly<Record<FlightKind, OwnFlight | null>>;
}

/** The nation's name for a slot of ../arsenal. */
function known(nation: PlayableCountryId, slot: UnitTypeId, short: string, as?: UnitTypeId): OwnName {
  const name = ARSENALS[nation]?.units[slot]?.name;
  if (!name) throw new Error(`${nation} has no name for its ${slot}`);
  return { name, short, ...(as && { as }) };
}
const flight = (type: string, what: string, short = type): OwnFlight => ({ one: `${type} ${what}`, many: `${type} ${what}s`, short });
const PLAIN = { hypersonic: null, recon_drone: null, strike_jet: null, fighter: null, raid_helo: null } as const;

export const THEATRE_ARMS: Readonly<Partial<Record<CountryId, SideArms>>> = {
  usa: {
    nation: 'usa',
    units: {
      rifleman: known('usa', 'rifleman', 'M7'),
      rocket_trooper: known('usa', 'rocket_trooper', 'Javelin'),
      recon_buggy: known('usa', 'recon_buggy', 'JLTV'),
      light_tank: known('usa', 'light_tank', 'M2A4 Bradley'),
      heavy_tank: known('usa', 'heavy_tank', 'M1A2 Abrams'),
      artillery: known('usa', 'artillery', 'M142 HIMARS'),
      attack_helicopter: known('usa', 'attack_helicopter', 'AH-64E Apache'),
      missile_boat: known('usa', 'gunboat', 'Mark VI', 'gunboat'),
      destroyer: known('usa', 'destroyer', 'Arleigh Burke'),
      ballistic_launcher: { name: 'PrSM Launcher', short: 'PrSM' },
      cruise_launcher: { name: 'Typhon Launcher', short: 'Typhon' },
      drone_launcher: { name: 'LUCAS Launcher', short: 'LUCAS' },
      submarine: null,
      carrier: null,
      landing_group: null,
      hover_transport: null,
    },
    structures: {
      sam_point: { name: 'Sgt Stout', short: 'Sgt Stout' },
      sam_medium: { name: 'NASAMS Battery', short: 'NASAMS' },
      sam_long: { name: 'Patriot Battery', short: 'Patriot' },
    },
    // Tomahawk: what the Typhon, the destroyer and the submarine all fire.
    flights: { ...PLAIN, drone: flight('LUCAS', 'drone'), cruise: flight('Tomahawk', 'missile'), ballistic: flight('PrSM', 'missile') },
  },
  iran: {
    nation: 'iran',
    units: {
      rifleman: known('iran', 'rifleman', 'Masaf-2'),
      rocket_trooper: known('iran', 'rocket_trooper', 'Toophan'),
      recon_buggy: known('iran', 'recon_buggy', 'Safir'),
      light_tank: known('iran', 'light_tank', 'Makran'),
      heavy_tank: known('iran', 'heavy_tank', 'Karrar'),
      artillery: known('iran', 'zagros_battery', 'Fajr-5', 'zagros_battery'),
      attack_helicopter: known('iran', 'attack_helicopter', 'Toufan'),
      missile_boat: { name: 'Zolfaghar Missile Boat', short: 'Zolfaghar' },
      destroyer: known('iran', 'destroyer', 'Moudge'),
      ballistic_launcher: { name: 'Fateh-110 Launcher', short: 'Fateh-110' },
      cruise_launcher: { name: 'Qader Launcher', short: 'Qader' },
      drone_launcher: { name: 'Shahed 136 Launcher', short: 'Shahed 136' },
      submarine: null,
      carrier: null,
      landing_group: null,
      hover_transport: null,
    },
    structures: {
      sam_point: { name: 'Majid', short: 'Majid', gunless: true },
      sam_medium: { name: '3rd Khordad Battery', short: '3rd Khordad' },
      sam_long: { name: 'Bavar-373 Battery', short: 'Bavar-373' },
    },
    // A number behind a count reads as another count: "6 Shahed 136 drones".
    flights: { ...PLAIN, drone: flight('Shahed', 'drone', 'Shahed 136'), cruise: flight('Qader', 'missile'), ballistic: flight('Fateh', 'missile', 'Fateh-110') },
  },
};

/** A battery that a neighbour lends with his base stays what he has, whoever commands it: it is not named or drawn as one of the side's. */
export const isLent = (sites: readonly SiteSpec[], at: { readonly x: number; readonly y: number }): boolean => sites.some((s) => s.x === at.x && s.y === at.y && s.stateId !== null && s.owner === null);
