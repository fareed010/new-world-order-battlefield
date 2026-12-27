/**
 * Plays operations of the campaign headless to their end, each in its own process.
 *
 *   npx tsx scripts/playCampaign.ts                                  all eight once
 *   npx tsx scripts/playCampaign.ts --seeds=5 --level=easy            each with five seeds, one per nation
 *   npx tsx scripts/playCampaign.ts first-light dry-wind --nation=iran --level=hard --seed=2
 *
 *   npx tsx scripts/playCampaign.ts --rivals=normal --jobs=3          against Seasoned rivals, three battles at a time
 *
 * An AI of --level (default normal) stands in for the player; where the goal is to hold buildings, a few of its units are
 * sent to them and kept there, and where it is to survive, its army stays home (--sally: it goes out to defeat the rivals,
 * the way to a star given for less than the time to survive). Prints each battle, then per operation how often and how
 * fast it was won. A report, not a check.
 */
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { CAMPAIGN, CAMPAIGN_LEVELS } from '../src/config/campaign';
import { PLAYABLE_NATION_ORDER } from '../src/config/countryFacts';
import { AIController, type AIDifficulty } from '../src/engine/ai/AIController';
import type { LocalCommand } from '../src/engine/LockstepLoop';
import { Simulation } from '../src/engine/Simulation';
import { SUBTILES_PER_TILE } from '../src/engine/types';
import { campaignSetup } from '../src/lib/campaign';
import { createSkirmish } from '../src/lib/skirmish';
import { TICK_RATE_HZ, compareCommands, isAIDifficultyId, type CountryId, type GameCommand } from '../src/shared/types';

const LIMIT_MINUTES = 60;
const flag = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;

/** Keeps a guard at each of the `count` buildings nearest the start; engineers go in where one is needed. */
class Holder {
  private readonly posted = new Map<number, number>();
  constructor(
    private readonly sim: Simulation,
    private readonly me: string,
    private readonly structureId: string,
    private readonly count: number,
  ) {}

  /** The AI's orders without those for the guards, and the guards' own. */
  orders(ai: LocalCommand[]): LocalCommand[] {
    const { sim, me } = this;
    if (sim.tick % 100 !== 0) return this.without(ai);
    const { spawn } = sim.getPlayer(me);
    const far = (e: { x: number; y: number }) => Math.hypot(e.x / SUBTILES_PER_TILE - spawn.x, e.y / SUBTILES_PER_TILE - spawn.y);
    const sites = sim.state.entities.filter((e) => e.typeId === this.structureId).sort((a, b) => far(a) - far(b)).slice(0, this.count);
    const mine = sim.state.entities.filter((e) => e.ownerId === me && e.kind === 'unit' && e.hp > 0);
    for (const id of this.posted.keys()) if (!mine.some((e) => e.id === id)) this.posted.delete(id);
    const out: LocalCommand[] = [];
    for (const site of sites) {
      const engineers = sim.isEngineerCapturable(site);
      if (engineers) {
        if (sim.isAllied(site.ownerId, me)) continue;
        const engineer = mine.find((e) => sim.getUnitDef(e)?.canCapture);
        if (engineer) {
          this.posted.set(engineer.id, site.id);
          if (engineer.order !== 'capture') out.push({ type: 'ATTACK', unitIds: [engineer.id], targetId: site.id } satisfies LocalCommand);
        } else {
          const barracks = sim.state.entities.find((e) => e.ownerId === me && e.typeId === 'barracks' && e.complete);
          if (barracks && !barracks.productionQueue.includes('engineer')) out.push({ type: 'BUILD_UNIT', producerId: barracks.id, unitTypeId: 'engineer' } satisfies LocalCommand);
        }
        continue;
      }
      for (const e of mine) {
        if ([...this.posted.values()].filter((s) => s === site.id).length >= 6) break;
        if (!this.posted.has(e.id) && e.layer !== 'air' && !e.naval && sim.getUnitDef(e)?.weapon) this.posted.set(e.id, site.id);
      }
      const away = [...this.posted].filter(([id, s]) => s === site.id && Math.hypot(sim.getEntity(id)!.x - site.x, sim.getEntity(id)!.y - site.y) > 3 * SUBTILES_PER_TILE).map(([id]) => id);
      if (away.length) out.push({ type: 'MOVE', unitIds: away, target: { x: Math.floor(site.x / SUBTILES_PER_TILE) - 1, y: Math.floor(site.y / SUBTILES_PER_TILE) } } satisfies LocalCommand);
    }
    return [...this.without(ai), ...out];
  }

  private without(ai: LocalCommand[]): LocalCommand[] {
    return ai.flatMap((c) => {
      if (!('unitIds' in c) || !Array.isArray(c.unitIds)) return [c];
      const unitIds = c.unitIds.filter((id) => !this.posted.has(id));
      return unitIds.length ? [{ ...c, unitIds } as LocalCommand] : [];
    });
  }
}

const HOME_TILES = 22;

/** For a goal of surviving: the AI's orders without those that send units far from home, as the goal asks of a player. */
function staysHome(sim: Simulation, me: string, orders: LocalCommand[]): LocalCommand[] {
  const { spawn } = sim.getPlayer(me);
  return orders.filter((c) => {
    if (c.type !== 'ATTACK' && c.type !== 'MOVE') return true;
    const target = c.type === 'ATTACK' ? sim.getEntity(c.targetId) : null;
    const at = c.type === 'MOVE' ? c.target : target && { x: target.x / SUBTILES_PER_TILE, y: target.y / SUBTILES_PER_TILE };
    return !at || Math.hypot(at.x - spawn.x, at.y - spawn.y) <= HOME_TILES;
  });
}

interface Result {
  id: string;
  won: boolean;
  seconds: number;
  line: string;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function play(id: string, nation: CountryId, seed: number): Result {
  const op = CAMPAIGN.find((o) => o.id === id);
  if (!op) throw new Error(`No operation ${id}: ${CAMPAIGN.map((o) => o.id).join(', ')}`);
  const level = flag('level', 'normal');
  if (!isAIDifficultyId(level)) throw new Error(`Unknown AI level: ${level}`);
  const rivals = CAMPAIGN_LEVELS.find((l) => l === flag('rivals', CAMPAIGN_LEVELS[0]));
  if (!rivals) throw new Error(`The rivals' level is one of ${CAMPAIGN_LEVELS.join(', ')}`);
  const { config, bots, playerId } = createSkirmish(campaignSetup(op, nation, 'Test', rivals));
  const sim = new Simulation({ ...config, matchSeed: seed });
  const ais = [{ playerId, difficulty: level as AIDifficulty }, ...bots].map((b) => new AIController(sim, b.playerId, b.difficulty, new Set([playerId])));
  const goal = sim.objectiveStatus?.goal;
  const holder = goal?.kind === 'hold' ? new Holder(sim, playerId, goal.structureId, goal.count) : null;
  const lead = (own: LocalCommand[]) => (holder ? holder.orders(own) : goal?.kind === 'survive' && !process.argv.includes('--sally') ? staysHome(sim, playerId, own) : own);
  while (sim.state.phase !== 'finished' && sim.tick < LIMIT_MINUTES * 60 * TICK_RATE_HZ) {
    const commands = ais.flatMap((ai) => {
      const own = ai.update();
      return (ai.playerId === playerId ? lead(own) : own).map((c, seq) => ({ ...c, playerId: ai.playerId, tick: sim.tick + 1, seq }) as GameCommand);
    });
    sim.step(commands.sort(compareCommands));
  }
  const seconds = Math.floor(sim.tick / TICK_RATE_HZ);
  const status = sim.objectiveStatus;
  const won = ((sim.state.winnerMask >> sim.getPlayer(playerId).index) & 1) === 1;
  const how = sim.state.phase !== 'finished' ? 'time limit' : won ? (status?.met ? 'goal met' : 'every rival defeated') : 'lost';
  const progress = status ? (status.goal.kind === 'destroy' ? `${status.count} targets left` : `${Math.floor(status.ticks / TICK_RATE_HZ)} of ${status.goal.ticks / TICK_RATE_HZ} s`) : 'no goal';
  return { id, won, seconds, line: `${op.codename.padEnd(15)} ${nation.padEnd(8)} seed ${seed}  ${how.padEnd(20)} ${clock(seconds)}  ${progress}` };
}

/** One line per operation: how often it was won, how fast, and how often with the star. */
function summary(id: string, results: readonly Result[]): string {
  const op = CAMPAIGN.find((o) => o.id === id)!;
  const times = results.filter((r) => r.won).map((r) => r.seconds).sort((a, b) => a - b);
  const stars = times.filter((s) => s <= op.starMinutes * 60).length;
  return `${op.codename.padEnd(15)} won ${times.length} of ${results.length}, star (${op.starMinutes} min) ${stars}  wins at ${times.map(clock).join(' ') || '-'}`;
}

const self = fileURLToPath(import.meta.url);
if (process.send) process.send(play(process.argv[2], process.argv[3] as CountryId, Number(process.argv[4])), () => process.exit(0));
else {
  const named = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
  const ids = named.length ? named : CAMPAIGN.map((o) => o.id);
  const first = Number(flag('seed', '1'));
  const battles = Array.from({ length: Number(flag('seeds', '1')) }, (_, i) => ids.map((id) => [id, flag('nation', PLAYABLE_NATION_ORDER[i % PLAYABLE_NATION_ORDER.length]), String(first + i)])).flat();
  const results: Result[] = [];
  const next = (): void => {
    const battle = battles.shift();
    if (!battle) return;
    fork(self, [...battle, ...flags])
      .on('message', (r: Result) => {
        results.push(r);
        console.log(r.line);
      })
      .on('exit', next);
  };
  for (let i = 0; i < Math.max(1, Number(flag('jobs', String(availableParallelism() - 3)))); i++) next();
  process.on('exit', () => console.log(`\n${ids.map((id) => summary(id, results.filter((r) => r.id === id))).join('\n')}`));
}
