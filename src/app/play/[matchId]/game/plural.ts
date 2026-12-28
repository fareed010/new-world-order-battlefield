/** More than one of a unit. */

import { ARSENALS, DRONE_ROWS, type NationalArms, type NationalUnit } from '@/config/arsenal';

type Units = NationalArms['units'] | Readonly<Record<string, Pick<NationalUnit, 'name' | 'plural'>>>;
/** The plurals that nations' own weapons bring with them, by name. */
export const pluralsOf = (units: Units): [name: string, plural: string][] => Object.values(units).flatMap((u) => (u.name && u.plural ? [[u.name, u.plural] as [string, string]] : []));
const OWN_PLURALS = new Map([...Object.values(ARSENALS).map((arms) => arms.units), ...Object.values(DRONE_ROWS).map(({ drone, team }) => ({ drone, team }))].flatMap(pluralsOf));

/** "Light Tank" -> "Light Tanks", "Rifleman" -> "Riflemen", "Recon Buggy" -> "Recon Buggies"; n === 1 keeps the name. */
export function pluralUnit(name: string, n: number, own: ReadonlyMap<string, string> = OWN_PLURALS): string {
  const plural = own.get(name);
  if (n !== 1 && plural) return plural;
  if (n === 1 || /(?:artillery|infantry|cavalry)$/i.test(name)) return name;
  if (/man$/.test(name)) return `${name.slice(0, -3)}men`;
  if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies`;
  if (/(?:s|x|z|ch|sh)$/i.test(name)) return `${name}es`;
  return `${name}s`;
}
