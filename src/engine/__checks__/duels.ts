/**
 * Driving skill (globe loop 26), run by test:determinism: many duels between two equal units, one on its own
 * orders, the other driven by a player of a given skill through commands alone, on what it saw a quarter of
 * a second ago. Both start worn (60-100% hp), some way apart, at random angles. A good driver must win clearly
 * more often than a plain one (points and shoots), and neither may be a sure winner.
 *
 *   npx tsx src/engine/__checks__/duels.ts [duels per pair]     prints the tables, without and with MatchConfig.longGuns
 */

import { fileURLToPath } from 'node:url';
import { compareCommands, type GameCommand } from '@/shared/types';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import { ABILITIES, abilityOf, drivenWeapon } from '@/config/driving';
import { Simulation } from '../Simulation';
import { headingOf } from '../drive';
import { Mulberry32 } from '../prng';
import { Terrain, type Entity, type PlayerState } from '../types';

/** 'far': points and shoots from as far as its own aim carries, and stays there. */
type Skill = 'auto' | 'plain' | 'good' | 'far';
/** Ticks from seeing something to the command taking effect: reaction plus the input delay of an online match. */
const LAG = 6;
/** A driver changes its mind this often. */
const DECIDE_EVERY = 5;
const MAX_TICKS = 4000;

/** Ground and sea pairs. Attack helicopters cannot shoot at each other, so they have no duel. */
const PAIRS = ['rifleman', 'rocket_trooper', 'recon_buggy', 'light_tank', 'heavy_tank', 'artillery', 'talon_vtol', 'gunboat', 'destroyer'] as const;

interface Seen {
  x: number;
  y: number;
  heading: number;
  lastFireTick: number;
}

class Arena {
  readonly sim: Simulation;
  private readonly a: PlayerState;
  private readonly b: PlayerState;
  private seq = 0;
  private patience = 0;

  constructor(private readonly rng: Mulberry32, longGuns: boolean) {
    this.sim = new Simulation({
      matchId: 'DUEL', matchSeed: 5, tickRateHz: 20, inputDelayTicks: 1, mapId: 'random',
      // The same country on both sides, and a third nation so that the match never ends.
      players: ['usa', 'usa', 'usa'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
      ...(longGuns ? { longGuns: true } : {}),
    });
    this.sim.state.ore.fill(0);
    for (const e of this.sim.state.entities) if (e.kind === 'unit') e.hp = 0;
    this.a = this.sim.getPlayer('n-0');
    this.b = this.sim.getPlayer('n-1');
    this.step([]);
  }

  private step(cmds: (Record<string, unknown> & { type: string })[]): void {
    const list = cmds.map((c) => ({ ...c, playerId: 'n-0', tick: this.sim.tick + 1, seq: this.seq++ }) as unknown as GameCommand);
    this.sim.step(list.sort(compareCommands));
  }

  private below(n: number): number {
    return this.rng.nextU32() % n;
  }

  private spawn(p: PlayerState, typeId: string, x: number, y: number): Entity {
    const make = this.sim as unknown as { spawnUnitNear(p: PlayerState, def: unknown, near: Entity): Entity };
    const u = make.spawnUnitNear(p, p.techTree.units[typeId], this.sim.state.entities[0]);
    u.x = u.prevX = x;
    u.y = u.prevY = y;
    u.hp = Math.floor((u.maxHp * (60 + this.below(41))) / 100);
    u.heading = this.below(256);
    return u;
  }

  /** 1 = the unit of n-0 won, 0 = lost, 0.5 = neither or both fell. */
  duel(typeId: string, skill: Skill): number {
    const { sim, rng } = this;
    const naval = this.a.techTree.units[typeId].movement === 'naval';
    sim.state.tiles.fill(naval ? Terrain.Water : Terrain.Grass);
    const cx = (sim.state.width * S) >> 1;
    const cy = (sim.state.height * S) >> 1;
    const def = this.a.techTree.units[typeId];
    const gap = (def.weapon!.rangeTiles + 1 + this.below(4)) * S;
    const turn = this.below(256) * (Math.PI / 128);
    const dx = Math.round((Math.cos(turn) * gap) / 2);
    const dy = Math.round((Math.sin(turn) * gap) / 2);
    // Units act in id order, so either may come first.
    const late = this.below(2) ? this.spawn(this.b, typeId, cx + dx, cy + dy) : null;
    const me = this.spawn(this.a, typeId, cx - dx, cy - dy);
    const foe = late ?? this.spawn(this.b, typeId, cx + dx, cy + dy);
    const order = (u: Entity, to: Entity, playerId: string): GameCommand =>
      ({ type: 'MOVE', attackMove: true, unitIds: [u.id], target: { x: Math.floor(to.x / S), y: Math.floor(to.y / S) }, playerId, tick: sim.tick + 1, seq: this.seq++ }) as GameCommand;
    // Whoever runs on its own orders was sent at the other.
    sim.step([...(skill === 'auto' ? [order(me, foe, 'n-0')] : []), order(foe, me, 'n-1')]);

    const past: Seen[] = [];
    const reach = skill === 'far' ? drivenWeapon(def.weapon!).rangeTiles * S : Math.min(def.weapon!.rangeTiles + 1, def.sightTiles + 2) * S;
    const side = rng.nextU32() & 1 ? 1 : -1;
    const ability = ABILITIES[abilityOf(def)];
    for (let t = 0; t < MAX_TICKS && me.hp > 0 && foe.hp > 0; t++) {
      past.push({ x: foe.x, y: foe.y, heading: foe.heading, lastFireTick: foe.lastFireTick });
      const seen = past[Math.max(0, past.length - 1 - LAG)];
      const cmds: (Record<string, unknown> & { type: string })[] = [];
      if (skill !== 'auto' && t >= LAG && t % DECIDE_EVERY === 0) {
        const ex = seen.x - me.x;
        const ey = seen.y - me.y;
        const d = Math.hypot(ex, ey);
        const towards = headingOf(ex || 1, ey);
        const wobble = this.below(25) - 12;
        // One look in eight the crosshair is off the target.
        const off = this.below(8) === 0;
        let aim: { x: number; y: number } | number | null = off ? { x: me.x - ey, y: me.y + ex } : foe.id;
        let heading: number | null = (towards + wobble) & 255;
        let throttle = d > reach ? 1 : 0;
        if (skill === 'good') {
          let hold = false;
          const armoured = def.armorClass !== 'none' && def.category === 'vehicle' && def.weapon!.warhead !== 'he_shell';
          // Round it at close quarters, so that its flank and rear come into the sights.
          if (armoured && d <= reach) {
            const close = 1.7 * S;
            const lean = d > close * 1.5 ? 20 : d < close * 0.7 ? 90 : 64;
            heading = towards + side * lean + wobble & 255;
            throttle = 1;
            // It waits for the turn of its target to show a flank.
            const front = Math.abs(((towards + 128 - seen.heading + 384) & 255) - 128) < 36;
            hold = d < close * 1.5 && front && this.patience++ < 4;
            if (!hold) this.patience = 0;
          }
          if (hold) aim = null;
          const hurt = seen.lastFireTick > 0;
          const ready = !me.ability || sim.tick >= me.ability.readyTick;
          if (ready && hurt && d <= reach && (ability.speedPct > 0 || throttle === 0)) cmds.push({ type: 'USE_ABILITY', unitId: me.id });
        }
        cmds.push({ type: 'FIRE_AT', unitId: me.id, aim });
        cmds.push({ type: 'DRIVE', unitId: me.id, heading: throttle ? heading : null, throttle });
      }
      this.step(cmds);
    }
    const result = me.hp > 0 === foe.hp > 0 ? 0.5 : me.hp > 0 ? 1 : 0;
    me.hp = foe.hp = 0;
    this.step([]);
    return result;
  }
}

export function duelTable(duels: number, skills: readonly Skill[] = ['auto', 'plain', 'good'], longGuns = false): Record<string, Partial<Record<Skill, number>>> {
  const out: Record<string, Partial<Record<Skill, number>>> = {};
  const arena = new Arena(new Mulberry32(26), longGuns);
  for (const type of PAIRS) {
    out[type] = {};
    for (const skill of skills) {
      let won = 0;
      for (let i = 0; i < duels; i++) won += arena.duel(type, skill);
      out[type][skill] = Math.round((won * 1000) / duels) / 10;
    }
  }
  return out;
}

/** Bounds of the average over all pairs, in percent, and of any single pair. */
const FAIR = { plain: [48, 64], good: [65, 75] } as const;
const PAIR_GOOD = [52, 92] as const;
/** With MatchConfig.longGuns: over 150 duels a pair the averages are 60 and 76, and forty stray by three. */
const FAIR_LONG = { plain: [50, 67], good: [66, 79], far: [48, 70] } as const;
const PAIR_GOOD_LONG = [52, 96] as const;

export function checkDuels(duels = 40, longGuns = false): void {
  const table = duelTable(duels, longGuns ? ['plain', 'good', 'far'] : ['plain', 'good'], longGuns);
  const say = JSON.stringify(table);
  const rows = Object.entries(table);
  const mean = (skill: Skill) => rows.reduce((a, [, r]) => a + (r[skill] ?? 0), 0) / rows.length;
  const wrong: string[] = [];
  const fair: Partial<Record<Skill, readonly [number, number]>> = longGuns ? FAIR_LONG : FAIR;
  const [least, most] = longGuns ? PAIR_GOOD_LONG : PAIR_GOOD;
  for (const skill of Object.keys(fair) as Skill[]) {
    const [from, to] = fair[skill]!;
    if (mean(skill) < from || mean(skill) > to) wrong.push(`${skill} wins ${mean(skill).toFixed(1)}%, meant ${from}-${to}%`);
  }
  for (const [type, r] of rows) if (r.good! < least || r.good! > most) wrong.push(`a well-driven ${type} wins ${r.good}%`);
  if (wrong.length) {
    console.error(`FAIL: duels: ${wrong.join('; ')}\n${say}`);
    process.exit(1);
  }
  console.log(`duels${longGuns ? ' with longer guns' : ''}: against its equal a unit wins ${mean('plain').toFixed(0)}% plainly driven, ${mean('good').toFixed(0)}% well driven${longGuns ? `, ${mean('far').toFixed(0)}% from afar` : ''}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const duels = Number(process.argv[2]) || 200;
  console.table(duelTable(duels));
  console.log('With MatchConfig.longGuns:');
  console.table(duelTable(duels, ['auto', 'plain', 'good', 'far'], true));
}
