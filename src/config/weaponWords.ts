/** What the pages say of a weapon, from its numbers: a nation's own differs from its warhead's line and has more than one range. */

import { plainReach } from './reach';
import { WARHEAD_MATCHUP, WARHEAD_VS, vsPct, type DamageClass, type WarheadId, type WeaponDefinition } from './units';

/** "7", "8 (7 at buildings)"; `unit` follows the first number. */
export function rangeWords(w: WeaponDefinition, unit = ''): string {
  const plain = plainReach(w);
  const { air, structure } = w.rangeVs ?? {};
  const others = [air !== undefined && air !== plain && w.targets.includes('air') && `${air} at aircraft`, structure !== undefined && structure !== plain && `${structure} at buildings`].filter(Boolean);
  return `${plain}${unit}${others.length ? ` (${others.join(', ')})` : ''}`;
}

const STRONG_PCT = 100;
const WEAK_PCT = 50;
const list = (words: readonly string[]) => words.join(', ').replace(/, ([^,]*)$/, ' and $1');

/** What it is good and bad against. `own`: a nation's own weapon is read from its percentages, all others keep their warhead's line. */
export function matchupWords(w: WeaponDefinition, own: boolean): string {
  if (!w.targets.includes('ground')) return 'Only for aircraft';
  if (!own) return WARHEAD_MATCHUP[w.warhead];
  const those = (is: (pct: number) => boolean) => {
    const hit = (cls: DamageClass) => is(vsPct(w, cls));
    const vehicles = hit('light') && hit('heavy') ? 'vehicles' : hit('light') ? 'light vehicles' : hit('heavy') ? 'heavy armor' : null;
    return [hit('none') && 'infantry', vehicles, w.targets.includes('air') && hit('air') && 'aircraft', hit('structure') && 'structures'].filter((x): x is string => !!x);
  };
  const [strong, weak] = [those((pct) => pct >= STRONG_PCT), those((pct) => pct <= WEAK_PCT)];
  const said = [strong.length > 0 && `strong vs ${list(strong)}`, weak.length > 0 && `weak vs ${list(weak)}`].filter(Boolean).join(', ') || 'no special targets';
  return `${said[0].toUpperCase()}${said.slice(1)}`;
}

const CLASSES = Object.keys(WARHEAD_VS.cannon) as DamageClass[];

/** The warhead its percentages come nearest to: what the army advice takes it for. */
export function actsLike(w: Pick<WeaponDefinition, 'warhead' | 'vs'>): WarheadId {
  if (!w.vs) return w.warhead;
  const off = (id: WarheadId) => CLASSES.reduce((sum, cls) => sum + Math.abs(vsPct(w, cls) - WARHEAD_VS[id][cls]), 0);
  // A shell's arc and a rocket's flight stay what they are: only another warhead that is truly nearer replaces its own.
  return (Object.keys(WARHEAD_VS) as WarheadId[]).reduce((best, id) => (off(id) < off(best) ? id : best), w.warhead);
}
