/**
 * Longer guns (globe loop 78, SIM_VERSION 89; MatchConfig.longGuns, LONG_GUNS):
 * - every weapon of every nation reaches one tile further, so what outranged what still does; without the setting the
 *   tech trees are the old ones;
 * - a tank driven by a player hits what stands ten tiles away, for all its damage near by and half of it at the end of
 *   its aimed range, and sees that far;
 * - a Gun Turret holds out against a tank on its own orders as long as before, stops a Recon Buggy, and standing off
 *   with a driven tank takes at least twice as long as going in;
 * - two sims fed the same shots agree.
 * Fair duels with longer guns: duels.ts (part longGunDuels).
 */

import { LONG_GUNS, OLD_MATCH_RULES, PLAYABLE_COUNTRY_IDS, getCountryTechTree } from '@/config/countries';
import { DRIVEN_BONUS, drivenWeapon } from '@/config/driving';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import type { Entity } from '../types';
import { Field } from './directControl';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: longGuns: ${msg}`);
  process.exit(1);
}

const field = (longGuns = true) => new Field(undefined, longGuns ? { longGuns } : undefined);

function checkTrees(): void {
  for (const id of PLAYABLE_COUNTRY_IDS) {
    const [old, long] = [false, true].map((longGuns) => getCountryTechTree(id, null, { ...OLD_MATCH_RULES, longGuns }));
    for (const kind of ['units', 'structures'] as const) {
      for (const [type, def] of Object.entries(old[kind])) {
        const now = long[kind][type];
        assert(now.weapon?.rangeTiles === (def.weapon ? def.weapon.rangeTiles + LONG_GUNS.rangeTiles : undefined), `${id} ${type}: range ${def.weapon?.rangeTiles} -> ${now.weapon?.rangeTiles}`);
        assert(def.weapon?.aimedRangeTiles === undefined, `${id} ${type}: an old match has an aimed range`);
        assert(!def.weapon || def.sightTiles < def.weapon.rangeTiles || now.sightTiles >= now.weapon!.rangeTiles, `${id} ${type}: shoots further than it sees`);
      }
    }
  }
}

/** Damage of one driven shot of `gun` at `foe`; 0 = it did not reach. */
function shot(f: Field, gun: Entity, foe: Entity): number {
  while (gun.cooldown > 1) f.run(1);
  foe.hp = foe.maxHp = 100_000;
  f.step(['n-0', { type: 'FIRE_AT', unitId: gun.id, aim: foe.id }]);
  const lost = foe.maxHp - foe.hp;
  f.step(['n-0', { type: 'FIRE_AT', unitId: gun.id, aim: null }]);
  return lost;
}

function checkFalloff(): string {
  const f = field();
  const gun = f.unit(f.a, 'light_tank', 20, 40);
  const foe = f.unit(f.b, 'light_tank', 24, 40);
  gun.hp = gun.maxHp = 1_000_000;
  const w = drivenWeapon(f.sim.getUnitDef(gun)!.weapon!);
  assert(w.rangeTiles >= 10, `a driven Light Tank reaches ${w.rangeTiles} tiles`);
  f.drive(gun, 0, 0);
  // In a driver's hands it neither answers nor moves.
  f.drive(foe, 128, 0, 'n-1');
  f.run(DRIVEN_BONUS.steadyTicks + 1);
  const at = (tiles: number, extra = 0): number => {
    foe.x = foe.prevX = gun.x + tiles * S + extra;
    f.run(12);
    return shot(f, gun, foe);
  };
  const by: number[] = [];
  for (let d = 3; d <= w.rangeTiles; d++) by.push(at(d));
  const edge = at(w.rangeTiles, S / 2);
  const say = `damage from 3 to ${w.rangeTiles} tiles: ${by.join(' ')}`;
  assert(by.every((v, i) => v > 0 && (i === 0 || v <= by[i - 1])), `it does not fall evenly: ${say}`);
  assert(by[w.full.rangeTiles - 3] === by[0], `less than all of it within ${w.full.rangeTiles} tiles: ${say}`);
  assert(Math.abs(edge - (by[0] * DRIVEN_BONUS.longShotPct) / 100) <= 2, `${edge} at the very end: ${say}`);
  assert(at(w.rangeTiles, S / 2 + 1) === 0, 'it hits beyond its aimed range');
  return say;
}

/** A tank against a Gun Turret: seconds until one of them falls, and whether it was the turret. */
function siege(typeId: string, from: number | null, longGuns = true): { won: boolean; seconds: number } {
  const f = field(longGuns);
  const turret = f.priv.placeStructure(f.b, f.b.techTree.structures['gun_turret'], 40, 40, true);
  // Power for it, away from the fight.
  f.priv.placeStructure(f.b, f.b.techTree.structures['power_plant'], 60, 60, true);
  const tank = f.unit(f.a, typeId, 40 - (from ?? 12), 40);
  const since = f.sim.tick;
  if (from === null) f.step(['n-0', { type: 'ATTACK', unitIds: [tank.id], targetId: turret.id }]);
  else {
    f.drive(tank, 0, 0);
    f.step(['n-0', { type: 'FIRE_AT', unitId: tank.id, aim: turret.id }]);
  }
  while (turret.hp > 0 && tank.hp > 0 && f.sim.tick - since < 20 * 300) f.run(1);
  return { won: turret.hp <= 0, seconds: (f.sim.tick - since) / 20 };
}

function checkTurret(): string {
  const [now, before] = [siege('light_tank', null), siege('light_tank', null, false)];
  assert(now.won === before.won && Math.abs(now.seconds - before.seconds) <= before.seconds / 10, `a Light Tank against a Gun Turret: ${now.seconds} s, ${before.seconds} s in an old match`);
  assert(!siege('recon_buggy', null).won, 'a Recon Buggy beats a Gun Turret');
  const range = field().a.techTree.units['light_tank'].weapon!.aimedRangeTiles!;
  const [near, far] = [siege('light_tank', 6), siege('light_tank', range)];
  assert(far.seconds >= near.seconds * 2, `a driven Light Tank breaks a Gun Turret from ${range} tiles in ${far.seconds} s, from 6 in ${near.seconds} s`);
  return `a Gun Turret stands ${now.seconds.toFixed(0)} s against a Light Tank, ${near.seconds.toFixed(0)} s against one driven up to it and ${far.seconds.toFixed(0)} s from ${range} tiles away`;
}

function checkTwins(): void {
  const sums = [field(), field()].map((f) => {
    const gun = f.unit(f.a, 'heavy_tank', 20, 40);
    const foe = f.unit(f.b, 'heavy_tank', 33, 43);
    f.step(['n-1', { type: 'ATTACK', unitIds: [foe.id], targetId: gun.id }]);
    f.drive(gun, 10, 1);
    f.step(['n-0', { type: 'FIRE_AT', unitId: gun.id, aim: foe.id }]);
    f.run(400);
    return f.sim.checksum();
  });
  assert(sums[0] === sums[1], 'two sims differ');
}

export function checkLongGuns(): void {
  checkTrees();
  const falloff = checkFalloff();
  const turret = checkTurret();
  checkTwins();
  console.log(`longGuns: ${falloff}; ${turret}`);
}
