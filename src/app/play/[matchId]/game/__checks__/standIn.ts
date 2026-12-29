/**
 * A stand-in for a new player who does what Field orders say and nothing else, in whole battles against the AI levels:
 *
 *   npm run standin                                       Recruit, Regular and Seasoned, all nations, four maps
 *   npm run standin -- --levels=medium --seeds=1,2,3 --maps=deu,usa --nations=iran --verbose
 *   npm run standin -- --without=finalRules               play without a setting, to see what it changes
 *   npm run standin -- --with=RULE                        play with one that new battles do not have yet (TECH_RULES)
 *   npm run standin -- --campaign --seeds=1,2,3             the eight operations of the campaign, or --campaign=first-light,dry-wind;
 *                                                          against Recruit, or --levels=easy,medium,normal
 *   npm run standin -- --log                              with one battle: every order pressed, with its time
 *   npm run standin -- --list                             a player who keeps the whole list open, not only the line
 *
 * The real GameController and the real FieldOrders panel run without a page: every REACTION_S the stand-in looks at the
 * line on screen and presses its first bright button. It scouts when asked to, attacks when the panel says it is ready, pulls back when
 * offered, sends the army where an operation says to (its panel's own button), never drives a unit and never gives an order of its own. A report, not a check.
 */
import { fork } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import type { AIDifficulty } from '@/config/ai';
import { CAMPAIGN, CAMPAIGN_LEVELS, type CampaignOperation } from '@/config/campaign';
import { NEW_BATTLE, PLAYABLE_COUNTRY_IDS, techRule, type TechRule } from '@/config/countries';
import type { SkirmishBot } from '@/engine';
import { campaignSetup } from '@/lib/campaign';
import { createSkirmish } from '@/lib/skirmish';
import type { GameController } from '../controller';
import { Panel } from './panel';
import { TICK_RATE_HZ, isAIDifficultyId, type CountryId, type MatchConfig } from '@/shared/types';

const REACTION_S = 3;
/** A second scout goes when the first has not come through after this long. */
const SCOUT_AGAIN_S = 60;
const FRAME_MS = 100;
/** An attack is judged by what is left this long after it was sent. */
const AFTERMATH_S = 240;
/** Where the goal is to hold buildings it presses Send army once the panel says to take them, and again this long after. */
const PARTY_AGAIN_S = 60;

export interface Battle {
  mapId: string;
  seed: number;
  nation: string;
  rival: string;
  level: AIDifficulty;
  minutes: number;
  /** An operation of the campaign instead of a duel; map and rivals are its own. */
  operation: string | null;
  without: string[];
  added: TechRule[];
  log: boolean;
  /** The whole list of orders is open; else only what the line shows can be pressed. */
  list: boolean;
}
export interface StandInResult extends Battle {
  won: boolean;
  /** Won in time for the operation's star. */
  star: boolean;
  decided: boolean;
  minute: number;
  /** Every two minutes: the player's bank and army, and the rival's army. */
  bank: number[];
  own: number[];
  theirs: number[];
  attacks: number;
  pullbacks: number;
  /** Times it sent part of the army to an event on the map. */
  aims: number;
  /** Support powers used for an attack. */
  powers: number;
  /** What became of each attack: see AttackLog. */
  sent: AttackLog[];
  /** Units trained, by type. */
  trained: Record<string, number>;
}

/** One press of Attack. Strengths as Field orders reckon them (unitStrength), `theirs` with the defences and whether seen or not. */
export interface AttackLog {
  minute: number;
  units: number;
  strength: number;
  asked: number;
  theirs: number;
  /** AFTERMATH_S later, or at the end: how many of them live, and how many buildings the enemy has lost. */
  left: number;
  razed: number;
}

function operationOf(id: string): CampaignOperation {
  const op = CAMPAIGN.find((o) => o.id === id);
  if (!op) throw new Error(`No operation ${id}: ${CAMPAIGN.map((o) => o.id).join(', ')}`);
  return op;
}

interface Seats {
  config: MatchConfig;
  bots: readonly SkirmishBot[];
  playerId: string;
}

function campaignBattle(op: CampaignOperation, b: Battle): Seats {
  const { config, bots, playerId } = createSkirmish(campaignSetup(op, b.nation as CountryId, 'Me', CAMPAIGN_LEVELS.find((l) => l === b.level)));
  return { config: { ...config, matchSeed: b.seed }, bots, playerId };
}

function duel(b: Battle): Seats {
  return {
    config: {
      matchId: 'SKIRMISH-STANDIN', matchSeed: b.seed, tickRateHz: TICK_RATE_HZ, inputDelayTicks: 1, mapId: b.mapId,
      players: [{ id: 'me', name: 'Me', slot: 0, countryId: b.nation }, { id: 'ai', name: 'AI', slot: 1, countryId: b.rival }],
      mapEvents: true, ...NEW_BATTLE,
    },
    bots: [{ playerId: 'ai', difficulty: b.level }],
    playerId: 'me',
  };
}

/** What another check adds to the stand-in (droneHand.ts). */
export interface Aid {
  rules: Partial<MatchConfig>;
  /** Game time between two looks at the battle. */
  frameMs: number;
  /** Buttons that this player never presses. */
  leaves(label: string): boolean;
  /** Once, before the battle, and then after every frame. */
  begin(seat: { ctrl: GameController; me: string; issue(cmd: unknown): boolean; place(): void }): () => void;
}

export async function playOrders(b: Battle, aid?: Aid): Promise<StandInResult> {
  const g = globalThis as unknown as Record<string, unknown>;
  g.window ??= globalThis;
  g.addEventListener ??= () => undefined;
  let clock = 1000;
  performance.now = () => clock;
  const { GameController } = await import('../controller');
  const { default: FieldOrders } = await import('../../FieldOrders');
  const { attackReadyUnits, strengthOf, unitStrength } = await import('../hudText');
  const { goalOrder, goalWinText, nextGoalSite } = await import('../operationGoal');
  const op = b.operation === null ? null : operationOf(b.operation);
  const { config, bots, playerId: me } = op ? campaignBattle(op, b) : duel(b);
  for (const key of b.without) Reflect.deleteProperty(config, key);
  for (const key of b.added) config[key] = true;
  Object.assign(config, aid?.rules);
  const ctrl = new GameController(config, me, bots);
  const inside = ctrl as unknown as { frame(now: number): void; phone: { matches: boolean }; placement: { typeId: string; suggest: { x: number; y: number } | null } | null; issue(c: unknown): boolean };
  inside.phone = { matches: false };
  const { sim } = ctrl;
  const panel = new Panel(FieldOrders as (props: never) => unknown, b.list);
  let asked: string | null = null;
  const place = () => {
    const p = inside.placement;
    if (!p) return;
    if (p.suggest) inside.issue({ type: 'BUILD_STRUCTURE', structureTypeId: p.typeId, position: p.suggest });
    ctrl.cancelPlacement();
  };
  /** Sell mode: what the hint names first. */
  const sell = () => {
    const spare = ['gun_turret', 'barracks', 'radar', 'war_factory'].map((id) => sim.state.entities.find((e) => e.ownerId === me && e.typeId === id && e.complete && e.hp > 0)).find(Boolean);
    if (spare) inside.issue({ type: 'SELL', structureId: spare.id });
  };
  const out: StandInResult = { ...b, won: false, star: false, decided: false, minute: 0, bank: [], own: [], theirs: [], attacks: 0, pullbacks: 0, aims: 0, powers: 0, sent: [], trained: {} };
  const weigh = (e: { typeId: string; kind: string }, owner: string) => {
    const tree = sim.findPlayer(owner)?.techTree;
    const unit = e.kind === 'unit' ? tree?.units[e.typeId] : undefined;
    const site = e.kind === 'structure' ? tree?.structures[e.typeId] : undefined;
    return unit?.weapon ? strengthOf(unit) : site?.role === 'defense' ? unitStrength(site.cost, false) : 0;
  };
  const standing = () => sim.state.entities.filter((e) => e.kind === 'structure' && e.hp > 0 && sim.isHostile(me, e.ownerId)).length;
  const watched: { log: AttackLog; ids: number[]; buildings: number; until: number }[] = [];
  const judge = (all: boolean) => {
    for (let i = watched.length - 1; i >= 0; i--) {
      const w = watched[i];
      if (!all && clock < w.until) continue;
      w.log.left = w.ids.filter((id) => (sim.getEntity(id)?.hp ?? 0) > 0).length;
      w.log.razed = Math.max(0, w.buildings - standing());
      watched.splice(i, 1);
    }
  };
  const watch = (asked: number) => {
    const army = sim.state.entities.filter((e) => e.kind === 'unit' && e.ownerId === me && e.hp > 0 && weigh(e, me) > 0);
    const total = (es: typeof army) => Math.round(es.reduce((n, e) => n + weigh(e, e.ownerId), 0));
    const log: AttackLog = { minute: sim.tick / 1200, units: army.length, strength: total(army), asked, theirs: total(sim.state.entities.filter((e) => e.hp > 0 && sim.isHostile(me, e.ownerId))), left: 0, razed: 0 };
    out.sent.push(log);
    watched.push({ log, ids: army.map((e) => e.id), buildings: standing(), until: clock + AFTERMATH_S * 1000 });
  };
  const help = aid?.begin({ ctrl, me, issue: (cmd) => inside.issue(cmd), place });
  let next = 6 * 1000 + clock;
  let scouted = -Infinity;
  let sent = -Infinity;
  const last = b.minutes * 60 * TICK_RATE_HZ;
  while (sim.state.phase !== 'finished' && sim.tick < last) {
    clock += aid?.frameMs ?? FRAME_MS;
    inside.frame(clock);
    help?.();
    judge(false);
    if (sim.tick % 2400 === 0 || sim.tick % 2400 === 1) {
      const k = Math.floor(sim.tick / 2400);
      const army = (counts: (owner: string) => boolean) => sim.state.entities.filter((e) => counts(e.ownerId) && e.kind === 'unit' && e.hp > 0 && sim.getUnitDef(e)?.weapon).length;
      out.bank[k] = sim.getPlayer(me).credits;
      out.own[k] = army((id) => id === me);
      out.theirs[k] = army((id) => sim.isHostile(me, id));
    }
    if (clock < next) continue;
    next = clock + REACTION_S * 1000;
    const hud = ctrl.buildHudSnapshot();
    const of = (type: string) => hud.unitGroups.filter((u) => u.producerType === type).flatMap((u) => u.units);
    const goal = goalOrder(sim.objectiveStatus);
    const all = panel.look({
      ...hud,
      units: hud.unitGroups.flatMap((u) => u.units),
      factoryUnits: of('war_factory'),
      yardUnits: of('naval_yard'),
      powerSpare: hud.powerProduced - hud.powerConsumed + hud.powerPending,
      oreLow: hud.baseOre?.low ?? false,
      derrick: hud.derrickOrder,
      goalOrder: goal,
      winText: goalWinText(sim.objectiveStatus),
      touch: false, dock: true, simple: true, initialHidden: false,
      onBuild: (id: string) => { ctrl.buildFromOrders(id); place(); },
      onTrain: (id: string, _producer: unknown, count: number) => { out.trained[id] = (out.trained[id] ?? 0) + count; ctrl.queueUnitSpread(id, count); },
      onToggleRepeat: (id: string) => ctrl.toggleRepeat(id),
      onDefend: () => ctrl.defendBase(),
      onAttack: () => { out.attacks++; watch(attackReadyUnits(hud.enemyDefences ?? null, hud.wipedPushMax, hud.enemyArmySeen, hud.enemyLevel, hud.enemyWorn)); ctrl.attackWithArmy(true); },
      onRecall: () => { out.pullbacks++; ctrl.recallArmy(); },
      onPressOn: () => ctrl.pressOn(),
      onAttackPower: () => { out.powers++; ctrl.usePowerForAttack(); },
      onSideAim: () => { out.aims++; ctrl.goForEvent(); },
      onScout: () => { scouted = clock; ctrl.scoutEnemy(); },
      onDeployMcv: () => ctrl.deployMcvNow(),
      onCaptureDerrick: () => ctrl.captureDerrick(),
      onCancelQueues: () => ctrl.cancelQueues(),
      onSell: sell,
      onSellSpare: (id: string) => ctrl.sellSpare(id),
      onNextStructure: (id: string | null) => { asked = id; },
    });
    const buttons = aid ? all.filter((x) => !aid.leaves(x.label)) : all;
    ctrl.setRepeatGoal(asked, null);
    const site = nextGoalSite(sim, me);
    if (site && goal && panel.words.includes(goal.text) && clock - sent > PARTY_AGAIN_S * 1000) {
      sent = clock;
      ctrl.takeGoalSite(site);
      if (b.log) console.log(`${(sim.tick / 1200).toFixed(1).padStart(5)} sent the army to ${site.typeId} ${site.id}`);
      continue;
    }
    // Bright buttons first, in the order the panel shows them; then scouting, pulling back and Repeat. Never an attack it is warned about.
    const pick = buttons.find((x) => /^Pull back/.test(x.label) && x.tone === 'go') ?? buttons.find((x) => x.tone === 'go') ?? buttons.find((x) => (/^Scout/.test(x.label) && clock - scouted > SCOUT_AGAIN_S * 1000) || /^Keep training/.test(x.label));
    if (!pick) continue;
    if (b.log) console.log(`${(sim.tick / 1200).toFixed(1).padStart(5)} $${String(hud.credits).padStart(6)} army ${hud.attackArmyCount}  [${pick.label}]  ${buttons.filter((x) => x !== pick).map((x) => x.label).join(' | ')}`);
    pick.press();
  }
  judge(true);
  out.minute = sim.tick / 1200;
  out.decided = sim.state.phase === 'finished';
  out.won = out.decided && ((sim.state.winnerMask >> sim.getPlayer(me).index) & 1) === 1;
  out.star = out.won && op !== null && out.minute <= op.starMinutes;
  return out;
}

/** A first attack after this many minutes is late. */
const LATE_MINUTE = 9;

const flag = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const list = (name: string, fallback: string) => flag(name, fallback).split(',').filter(Boolean);

function schedule(): Battle[] {
  const out: Battle[] = [];
  const nations = list('nations', PLAYABLE_COUNTRY_IDS.join());
  const common = { without: list('without', ''), added: list('with', '').map(techRule), log: process.argv.includes('--log'), list: process.argv.includes('--list') };
  if (process.argv.some((a) => a === '--campaign' || a.startsWith('--campaign='))) {
    const campaignLevels = CAMPAIGN_LEVELS.filter((l) => list('levels', CAMPAIGN_LEVELS[0]).includes(l));
    for (const id of list('campaign', CAMPAIGN.map((o) => o.id).join())) {
      const { mapId } = operationOf(id);
      for (const level of campaignLevels) for (const seed of list('seeds', '1').map(Number)) for (const nation of nations) out.push({ mapId, seed, nation, rival: '', level, minutes: Number(flag('minutes', '60')), operation: id, ...common });
    }
    return out;
  }
  for (const level of list('levels', 'easy,medium,normal')) {
    if (!isAIDifficultyId(level)) throw new Error(`Unknown AI level: ${level}`);
    for (const seed of list('seeds', '1').map(Number)) for (const [m, mapId] of list('maps', 'random,deu,usa,irn').entries())
      for (const nation of nations) {
        const others = PLAYABLE_COUNTRY_IDS.filter((c) => c !== nation);
        out.push({ mapId, seed, nation, rival: others[(seed + m) % others.length], level, minutes: Number(flag('minutes', '40')), operation: null, ...common });
      }
  }
  return out;
}

async function main(): Promise<void> {
  const t0 = Date.now();
  const queue = schedule();
  const done: StandInResult[] = [];
  await Promise.all(Array.from({ length: Math.min(queue.length, Number(flag('jobs', String(Math.max(1, os.cpus().length - 3))))) }, () => new Promise<void>((resolve, reject) => {
    const child = fork(fileURLToPath(import.meta.url), ['--worker'], { execArgv: process.execArgv });
    const next = () => {
      const b = queue.shift();
      if (b) child.send(b);
      else child.disconnect();
    };
    child.on('message', (r: StandInResult) => {
      done.push(r);
      if (process.argv.includes('--verbose')) console.log(`${r.operation ?? r.level} ${r.mapId} seed ${r.seed} ${r.nation} v ${r.rival}: ${r.won ? 'won' : r.decided ? 'lost' : 'undecided'} at ${r.minute.toFixed(1)}, ${r.attacks} attacks, ${r.pullbacks} pulled back, ${r.aims} side aims, ${r.powers} powers; bank ${r.bank.join(' ')}; armies ${r.own.join(' ')} v ${r.theirs.join(' ')}; attacks ${r.sent.map((a) => `${a.minute.toFixed(1)}: ${a.units} (${a.strength}, asked ${a.asked}) v ${a.theirs}, left ${a.left}, razed ${a.razed}`).join(' | ')}; trained ${Object.entries(r.trained).map(([id, n]) => `${n} ${id}`).join(', ')}`);
      next();
    });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`stand-in worker exited with ${code}`))));
    next();
  })));
  const middle = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;
  const line = (name: string, rs: StandInResult[]) => {
    const won = rs.filter((r) => r.won);
    console.log(`${name.padEnd(26)} won ${won.length}/${rs.length} (${Math.round((100 * won.length) / rs.length)}%), wins at ${middle(won.map((r) => r.minute)).toFixed(1)} min, losses at ${middle(rs.filter((r) => r.decided && !r.won).map((r) => r.minute)).toFixed(1)}, ${rs.filter((r) => !r.decided).length} undecided; middle bank at minute 6/10/14: ${[3, 5, 7].map((k) => middle(rs.flatMap((r) => (r.bank[k] === undefined ? [] : [r.bank[k]])))).join(' / ')}`);
  };
  for (const { id } of CAMPAIGN) {
    for (const level of CAMPAIGN_LEVELS) {
      const rs = done.filter((r) => r.operation === id && r.level === level);
      if (rs.length) line(`${id} ${level}, ${rs.filter((r) => r.star).length} stars`, rs);
    }
  }
  for (const level of [...new Set(done.flatMap((r) => (r.operation === null ? [r.level] : [])))].sort()) {
    const rs = done.filter((r) => r.level === level);
    line(level, rs);
    for (const key of ['nation', 'mapId'] as const) for (const v of [...new Set(rs.map((r) => r[key]))].sort()) line(`  ${v}`, rs.filter((r) => r[key] === v));
  }
  // By nation and map: a mean over both hides a pairing that is lost every time.
  const duels = done.filter((r) => r.operation === null);
  for (const level of [...new Set(duels.map((r) => r.level))]) {
    const rs = duels.filter((r) => r.level === level);
    const maps = [...new Set(rs.map((r) => r.mapId))].sort();
    console.log(`${`${level}: won, and battles without an attack by minute ${LATE_MINUTE}`.padEnd(26)}\n  ${''.padEnd(16)}${maps.map((m) => m.padStart(12)).join('')}`);
    for (const nation of [...new Set(rs.map((r) => r.nation))].sort())
      console.log(`  ${nation.padEnd(16)}${maps.map((m) => {
        const own = rs.filter((r) => r.nation === nation && r.mapId === m);
        const late = own.filter((r) => r.minute > LATE_MINUTE && !(r.sent[0]?.minute <= LATE_MINUTE)).length;
        return `${own.filter((r) => r.won).length}/${own.length}, ${late}`.padStart(12);
      }).join('')}`);
  }
  for (const [name, pick] of [['first', (r: StandInResult) => r.sent.slice(0, 1)], ['later', (r: StandInResult) => r.sent.slice(1)]] as const) {
    const all = done.flatMap(pick);
    if (!all.length) continue;
    const share = (test: (a: AttackLog) => boolean) => `${Math.round((100 * all.filter(test).length) / all.length)}%`;
    console.log(`${name} attacks: ${all.length} at ${middle(all.map((a) => a.minute)).toFixed(1)} min, strength ${middle(all.map((a) => a.strength))} v ${middle(all.map((a) => a.theirs))}; ${AFTERMATH_S / 60} min later ${middle(all.map((a) => Math.round((100 * a.left) / a.units)))}% live, two thirds or more lost in ${share((a) => a.left * 3 <= a.units)}, a building razed in ${share((a) => a.razed > 0)}`);
  }
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--worker')) {
    process.on('message', (b: Battle) => void playOrders(b).then((r) => process.send!(r)));
    // The controller's timers would keep it alive.
    process.on('disconnect', () => process.exit(0));
  }
  else void main();
}
