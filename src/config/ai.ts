/**
 * Skirmish / online AI tuning tables. Pure data, read by src/engine/ai/AIController.ts.
 *
 * Online AI nations run inside the lockstep simulation on every client (LocalAIDriver, M2.5), so
 * these tables are part of the simulation's content: they are folded into SIM_CONTENT_HASH
 * (src/shared/contentHash.ts, `aiTables`). Two builds that differ only in AI tuning must not share
 * a room.
 */

import { TICK_RATE_HZ } from '@/shared/types';

export type AIDifficulty = 'easy' | 'medium' | 'normal' | 'hard';

export interface DifficultyProfile {
  thinkIntervalTicks: number;
  /** Combat units gathered before the first attack wave; each wave adds waveGrowth. */
  firstWave: number;
  waveGrowth: number;
  maxWave: number;
  /** Units sent for an event on the map (MatchConfig.mapEvents), if at least as many stay at home. */
  eventSquad: number;
  /**
   * Early raids (MatchConfig.raids): units in each raid, and most raids in a match. A raid goes to every hostile
   * nation in turn, so a match with one enemy has one.
   */
  raidUnits: number;
  maxRaids: number;
  /**
   * The war at sea (MatchConfig.navies, on AI_NAVAL_MAPS): most warships kept (0 = no navy at all), ships that
   * gather before the fleet leaves for an enemy, and units in each landing by transport (0 = none).
   */
  fleetSize: number;
  fleetWave: number;
  landingUnits: number;
  /** The Naval Yard follows this structure in the build order. */
  navalYardAfter: string;
  /** No attack wave is launched before this sim tick (defence is always allowed). */
  firstAttackTick: number;
  /** Minimum ticks between two attack waves. */
  waveIntervalTicks: number;
  /** Stop queueing combat units while the army at home already fills the next wave. */
  capArmyAtWave: boolean;
  /**
   * Most combat units the AI keeps in all (home army plus wave attackers); 0 = no limit. Playtest 4
   * batch 2: Easy's home army plus returning waves wiped a newcomer's whole 14-unit push in 40 s.
   */
  maxArmy: number;
  /**
   * maxArmy grows by this many units for every 2 minutes past firstAttackTick, up to maxArmyCeiling
   * (0 = fixed cap). Polish loop 32: Medium's flat 16-unit cap (plus capArmyAtWave) left it banking
   * $20-35k with ~10 units, a cliff below Normal's 50-90-unit army.
   */
  maxArmyGrowth: number;
  maxArmyCeiling: number;
  /**
   * With at least AI_ALLY_SURPLUS_CREDITS banked, buy the dearest available combat unit instead of
   * the cost-weighted roll, so a surplus buys quality (polish loop 32, Medium).
   */
  surplusBuysBest: boolean;
  /**
   * A wave sends the whole army at home (all-in) instead of only waveSize units; the rest stay home
   * as defence (polish loop 17: Normal's "first wave of 7" was really the whole 35-unit army).
   */
  waveTakesAll: boolean;
  /**
   * Longest weapon range (tiles) of a combat unit the AI builds; 0 = no limit. Polish loop 34: Easy
   * fielded Artillery / Volna batteries (range 10-11, splash) that outranged the Gun Turret (range 6)
   * Field Orders teach a newcomer to build. With MatchConfig.nativeArms it holds only guns that fire in an arc: soldiers and
   * helicopters of some nations reach further, and an AI without them has no answer to tanks.
   */
  maxUnitRangeTiles: number;
  /**
   * Beyond maxUnitRangeTiles after all: guns that fire in an arc, at most so many kept, from this tick on. Absent = none.
   */
  siege?: { fromTick: number; most: number };
  /**
   * No heavy-armour combat unit (armorClass 'heavy': tanks) is queued before this sim tick; 0 = no
   * limit. Playtest 9 (SIM_VERSION 55): a Recruit probe led by a tank shrugged off the Gun Turret
   * (small arms) and 11 Riflemen that Field Orders' opening gives a newcomer, then razed the base by
   * 10:50. Its early probes are infantry and light vehicles, which that opening can answer.
   */
  heavyArmorFromTick: number;
  /**
   * The superweapon is not fired before this sim tick (it still charges, and the HUD shows it ready);
   * 0 = no limit. Playtest 12: Seasoned, the 'Next challenge' after a first Regular win, razed a
   * newcomer's Construction Yard with its Orbital Lance at 8:45, before the player had any answer to it.
   * Holding the strike (not the site) keeps the AI's economy as it was: delaying the 5000-credit site
   * put that money into its army instead, and Seasoned then beat Ruthless 5 of 8.
   */
  superweaponFromTick: number;
  /** Extra harvesters per refinery beyond the free one. */
  extraHarvestersPerRefinery: number;
  /** Extra harvesters whatever the number of refineries, once one stands. Absent = none. */
  extraHarvesters?: number;
  /** The same in a war that began with three nations or more (MANY_NATIONS). Absent = the same number. */
  extraHarvestersAmongMany?: number;
  usePowers: boolean;
  /**
   * As a partner AI (allied with a live human-led nation), the army cap a banked surplus lifts maxArmy
   * to (0 = no cap; SIM_VERSION 49). Playtest 8: a Recruit partner's surplus lifted every cap, it built
   * 72+ units and won Regular, Seasoned and Ruthless matches on its own while the player sat at base.
   */
  partnerMaxArmy: number;
  /**
   * As a partner AI, launch attack waves of its own (SIM_VERSION 49). Off for Recruit: it defends,
   * guards allied bases near its own and joins its human ally's fights, so the player leads the push.
   */
  partnerWaves: boolean;
  /**
   * One big attack (STEADY_AI_DIFFICULTIES): at `tick` the waves pause while up to `units` gather (raising maxArmy for
   * as long), at most for `gatherTicks`; then the slowest leave first, so that all arrive together. Absent = none.
   */
  push?: { tick: number; gatherTicks: number; units: number };
  /** Waves are waveSize units; the rest of a large army stays home. Absent = everything but a small guard goes. */
  measuredWaves?: boolean;
  /**
   * While a wave is out, home units beyond the size of the next wave follow it, at most `units` every `intervalTicks`.
   * Absent = none.
   */
  reinforce?: { units: number; intervalTicks: number };
  /** Sends everything at a rival that earns nothing any more and has far fewer units (AI_FINISH_TIMES). Absent = no. */
  finishes?: true;
  /** From AI_PRESS_FROM_TICK on also at a rival that still earns, once this army is so many percent of his. Absent = no. */
  pressPct?: number;
  /** It never goes all in with less than this share. Absent = AI_PRESS_LEAST_PCT. */
  pressLeastPct?: number;
  /** With finishes: also at a rival that has earned nothing for AI_STARVED_TICKS and has no more units. Absent = no. */
  starves?: true;
  /** Build order (structure ids by role-independent id; skipped if not in the tech tree). */
  buildOrder: readonly string[];
}

const MINUTE = TICK_RATE_HZ * 60;

const NORMAL: DifficultyProfile = {
  thinkIntervalTicks: 20,
  firstWave: 7,
  waveGrowth: 2,
  maxWave: 24,
  eventSquad: 4,
  fleetSize: 5,
  fleetWave: 2,
  landingUnits: 3,
  navalYardAfter: 'radar',
  raidUnits: 3,
  maxRaids: 4,
  firstAttackTick: MINUTE * 4,
  waveIntervalTicks: MINUTE,
  capArmyAtWave: false,
  maxArmy: 0,
  maxArmyGrowth: 0,
  maxArmyCeiling: 0,
  surplusBuysBest: false,
  waveTakesAll: false,
  maxUnitRangeTiles: 0,
  heavyArmorFromTick: 0,
  superweaponFromTick: MINUTE * 12,
  extraHarvestersPerRefinery: 1,
  usePowers: true,
  partnerMaxArmy: 0,
  partnerWaves: true,
  buildOrder: [
    'power_plant',
    'refinery',
    'barracks',
    'power_plant',
    'war_factory',
    'gun_turret',
    'refinery',
    'radar',
    'missile_emplacement',
    'power_plant',
    'airfield',
    'tech_center',
    'power_plant',
    'superweapon_site',
  ],
};

export const AI_DIFFICULTIES: Record<AIDifficulty, DifficultyProfile> = {
  easy: {
    thinkIntervalTicks: 40,
    // Playtest 4: an earlier, tiny first probe (the opening was 6 empty minutes, and the defences the
    // Field Orders ask for had nothing to shoot), then slower, smaller waves that a newcomer's turret
    // and starter army can hold (Easy waves of 8 every 2 min razed a phone player's base by 13:00).
    firstWave: 3,
    waveGrowth: 1,
    maxWave: 6,
    eventSquad: 2,
    fleetSize: 0,
    fleetWave: 0,
    landingUnits: 0,
    navalYardAfter: '',
    raidUnits: 2,
    maxRaids: 2,
    firstAttackTick: (MINUTE * 9) / 2,
    waveIntervalTicks: (MINUTE * 5) / 2,
    capArmyAtWave: true,
    maxArmy: 8,
    maxArmyGrowth: 0,
    maxArmyCeiling: 0,
    surplusBuysBest: false,
    waveTakesAll: false,
    maxUnitRangeTiles: 6,
    heavyArmorFromTick: MINUTE * 9,
    superweaponFromTick: 0,
    extraHarvestersPerRefinery: 0,
    usePowers: false,
    partnerMaxArmy: 12,
    partnerWaves: false,
    // One Gun Turret, last (backlog F1: fewer defences on Easy, so a newcomer's raids still land).
    buildOrder: ['power_plant', 'refinery', 'barracks', 'power_plant', 'war_factory', 'radar', 'gun_turret'],
  },
  // Polish loop 21: the step between Easy and Normal ('Next challenge' after a first Easy win went
  // straight to uncapped minute-by-minute waves with powers). Easy's build plus a turret and a second
  // refinery, a capped army, waves every 2 minutes, no powers.
  medium: {
    thinkIntervalTicks: 30,
    firstWave: 5,
    waveGrowth: 1,
    maxWave: 18,
    eventSquad: 3,
    fleetSize: 3,
    fleetWave: 2,
    landingUnits: 3,
    navalYardAfter: 'radar',
    raidUnits: 2,
    maxRaids: 3,
    firstAttackTick: (MINUTE * 9) / 2,
    waveIntervalTicks: MINUTE * 2,
    // Polish loop 32: no wave-size cap and an army cap that grows over the game (16, +4 every 2 min
    // after the first attack, at most 40), and a bank of $3000+ buys the best unit on offer: Medium
    // hoarded $20-35k with ~10 units while Normal fielded 50-90.
    // Polish loop 56 (SIM_VERSION 64): no surplus-buys-best and direct-fire units only (range <= 6).
    // Buying the dearest unit made Regular field only Artillery / Volna batteries and rocket troopers
    // that outranged the Gun Turret a newcomer is taught, and it beat Seasoned 8 of 16 AI-vs-AI
    // matches (2 of 16 after this change).
    // Globe loop 61 (SIM_VERSION 85): waves up to 18, not 12: 12 could not break a base, and 28 of 60 matches
    // between two Regulars were still undecided at 30 minutes (5 of 60 at 18, 13 of 60 at 16).
    capArmyAtWave: false,
    maxArmy: 16,
    maxArmyGrowth: 4,
    maxArmyCeiling: 40,
    surplusBuysBest: false,
    waveTakesAll: false,
    maxUnitRangeTiles: 6,
    heavyArmorFromTick: 0,
    superweaponFromTick: 0,
    extraHarvestersPerRefinery: 0,
    usePowers: false,
    partnerMaxArmy: 40,
    partnerWaves: true,
    buildOrder: ['power_plant', 'refinery', 'barracks', 'power_plant', 'war_factory', 'gun_turret', 'refinery', 'radar', 'gun_turret'],
  },
  normal: NORMAL,
  // Polish loop 57 (SIM_VERSION 65): Seasoned plus a faster think, a surplus that buys the best unit, a
  // second extra harvester per refinery and bigger waves. Ruthless's own all-in waves every 30 s from
  // 2:30 and its early second War Factory / Airfield left its base bare and its economy short: it won
  // 0 of 8 mirror matches against Seasoned (17 of 24 after this change).
  hard: {
    ...NORMAL,
    thinkIntervalTicks: 10,
    surplusBuysBest: true,
    // Ruthless keeps the early superweapon (only Seasoned, the step after Regular, waits for it).
    superweaponFromTick: 0,
    extraHarvestersPerRefinery: 2,
    waveGrowth: 3,
    maxWave: 32,
    eventSquad: 6,
    fleetSize: 8,
    // Straight after the Radar it lost the match on land: 34 of 150 won against a Ruthless without a navy.
    navalYardAfter: 'tech_center',
    raidUnits: 4,
  },
};

/**
 * The four levels in even steps (MatchConfig.steadyWar, SIM_VERSION 87; the table above stays for older configs).
 * A player who only follows the taught opening lost no building to Recruit in 20 minutes, and everything to Seasoned
 * in 7, because Seasoned's second wave was its whole army; Ruthless won only half its matches against Seasoned.
 */
export const STEADY_AI_DIFFICULTIES: Record<AIDifficulty, DifficultyProfile> = {
  easy: {
    ...AI_DIFFICULTIES.easy,
    heavyArmorFromTick: MINUTE * 7,
    push: { tick: (MINUTE * 13) / 2, gatherTicks: MINUTE * 3, units: 16 },
  },
  medium: {
    ...AI_DIFFICULTIES.medium,
    waveGrowth: 2,
    measuredWaves: true,
    maxArmyCeiling: 36,
  },
  normal: {
    ...AI_DIFFICULTIES.normal,
    firstWave: 6,
    waveIntervalTicks: (MINUTE * 3) / 2,
    measuredWaves: true,
    maxArmy: 20,
    maxArmyGrowth: 6,
    maxArmyCeiling: 50,
  },
  hard: { ...AI_DIFFICULTIES.hard, firstWave: 8, waveGrowth: 5, maxWave: 36, waveIntervalTicks: (MINUTE * 3) / 2, measuredWaves: true },
};

/**
 * The same levels where ore lasts (MatchConfig.lastingOre, SIM_VERSION 91). A Regular banked $15,000-22,000 by minute
 * ten behind an army of 20: its cap now grows sooner and a second War Factory follows its build order, so the money
 * becomes units, and those follow a wave instead of standing at home. With digging slower it needs a third harvester: two
 * won 3 of 30 matches against Seasoned, four won 20. Recruit stays as gentle as it was.
 * SIM_VERSION 92: Regular keeps two warships instead of three and lands nobody. With three, a stand-in for a newcomer who
 * had beaten Recruit won 1 of 15 battles in Britain and 6 of 15 in Japan, against 34 of 42 on the maps without a fleet.
 */
export const LASTING_AI_DIFFICULTIES: Record<AIDifficulty, DifficultyProfile> = {
  easy: STEADY_AI_DIFFICULTIES.easy,
  medium: {
    ...STEADY_AI_DIFFICULTIES.medium,
    maxArmyGrowth: 6,
    maxArmyCeiling: 40,
    extraHarvesters: 1,
    reinforce: { units: 3, intervalTicks: MINUTE / 2 },
    fleetSize: 2,
    landingUnits: 0,
    buildOrder: [...STEADY_AI_DIFFICULTIES.medium.buildOrder, 'war_factory'],
  },
  normal: { ...STEADY_AI_DIFFICULTIES.normal, reinforce: { units: 3, intervalTicks: MINUTE / 2 } },
  hard: { ...STEADY_AI_DIFFICULTIES.hard, reinforce: { units: 5, intervalTicks: MINUTE / 2 } },
};

/**
 * The same levels in bigger fights (MatchConfig.bigFights, SIM_VERSION 93), where an army costs less and trains faster: about
 * twice the units by the middle of a match, in waves that form up before they attack (AI_FORM_UP_TILES).
 */
export const BIG_AI_DIFFICULTIES: Record<AIDifficulty, DifficultyProfile> = {
  easy: {
    ...LASTING_AI_DIFFICULTIES.easy,
    firstWave: 5,
    waveGrowth: 3,
    maxWave: 16,
    maxArmy: 18,
    maxArmyGrowth: 3,
    maxArmyCeiling: 27,
    push: { tick: (MINUTE * 13) / 2, gatherTicks: MINUTE * 3, units: 26 },
    partnerMaxArmy: 22,
  },
  medium: {
    ...LASTING_AI_DIFFICULTIES.medium,
    finishes: true,
    firstWave: 8,
    waveGrowth: 5,
    maxWave: 32,
    maxArmy: 28,
    maxArmyGrowth: 12,
    maxArmyCeiling: 60,
    reinforce: { units: 6, intervalTicks: (MINUTE * 3) / 4 },
    siege: { fromTick: MINUTE * 8, most: 3 },
    partnerMaxArmy: 60,
  },
  normal: {
    // Without fresh units trickling after a wave: they wait and attack with the next one.
    ...STEADY_AI_DIFFICULTIES.normal,
    finishes: true,
    thinkIntervalTicks: 15,
    // A wave every 90 s went at the defences before the next army stood: with two minutes it beats Regular in 64% of 90 matches, not in half.
    waveIntervalTicks: MINUTE * 2,
    firstWave: 10,
    waveGrowth: 5,
    maxWave: 40,
    maxArmy: 36,
    maxArmyGrowth: 12,
    maxArmyCeiling: 72,
  },
  hard: {
    // As Seasoned: nobody trickles after a wave.
    ...STEADY_AI_DIFFICULTIES.hard,
    finishes: true,
    waveIntervalTicks: MINUTE * 2,
    firstWave: 12,
    waveGrowth: 8,
    maxWave: 50,
    maxArmy: 50,
    maxArmyGrowth: 15,
    maxArmyCeiling: 90,
  },
};

/**
 * The levels with MatchConfig.finalRules: nobody lets a beaten rival recover. Regular brings more artillery, sooner: a stand-in who only
 * follows Field orders won 88% of 180 battles against three pieces from minute 8 and 81% of the same battles against these. From
 * minute 6 it was 72% of 100, but a Chinese stand-in then won only 4 of 20.
 */
export const FINAL_AI_DIFFICULTIES: Record<AIDifficulty, DifficultyProfile> = {
  easy: { ...BIG_AI_DIFFICULTIES.easy },
  medium: { ...BIG_AI_DIFFICULTIES.medium, starves: true, pressPct: 200, siege: { fromTick: MINUTE * 7, most: 8 } },
  // Fewer, larger waves than Regular's: with ten every two minutes it won 58% of 100 matches against Regular, with these 67%. A larger
  // army cap changed nothing. One more harvester: 76% of 100.
  normal: { ...BIG_AI_DIFFICULTIES.normal, starves: true, pressPct: 200, firstWave: 14, waveIntervalTicks: (MINUTE * 5) / 2, extraHarvesters: 1 },
  // The same two means against that Seasoned: 48% of 100 without them, 61% with the harvesters, 66% with the waves, 72% with both.
  // Among many two harvesters, not four: with four the USA, whom nobody reaches early, won 60% of 60 wars of five on the world map.
  hard: { ...BIG_AI_DIFFICULTIES.hard, starves: true, pressPct: 200, pressLeastPct: 200, firstWave: 18, waveIntervalTicks: (MINUTE * 5) / 2, extraHarvesters: 4, extraHarvestersAmongMany: 2, thinkIntervalTicks: 7 },
};

/** A wave of at least AI_FORM_UP_LEAST gathers in a line this far (tiles) from its target, so many abreast, and attacks together. */
export const AI_FORM_UP_TILES = 15;
export const AI_FORM_UP_LEAST = 4;
export const AI_FORM_UP_ABREAST = 9;
/** It goes once so many percent are there, or this long after the slowest should have been. */
export const AI_FORM_UP_READY_PCT = 80;
export const AI_FORM_UP_PATIENCE_TICKS = TICK_RATE_HZ * 10;

/** An army this many times as large as that of a rival without income goes to finish it, whoever is at home every so often. */
export const AI_FINISH_TIMES = 3;
export const AI_FINISH_INTERVAL_TICKS = MINUTE / 2;
/** DifficultyProfile.pressPct counts from this tick on: a lucky first fight decides nothing. */
export const AI_PRESS_FROM_TICK = MINUTE * 9;
/** The longer the war, the sooner it goes all in: so many percent less every minute after that, never below AI_PRESS_LEAST_PCT. */
export const AI_PRESS_EASE_PCT = 12;
export const AI_PRESS_LEAST_PCT = 110;
/** Never with fewer than this; and one of his defences counts as so many units. */
export const AI_PRESS_LEAST_UNITS = 6;
export const AI_PRESS_DEFENCE_UNITS = 2;

/** DifficultyProfile.starves: a rival without a refinery or a harvester for so long is finished. */
export const AI_STARVED_TICKS = MINUTE * 3;

/**
 * Where only computers play. Two Recruits sat behind full army caps with $10,000 banked, and 154 of 200 of their matches were undecided
 * at 30 minutes; with an all-in attack they end. Against a person Recruit makes none: a slow beginner won 22% of 320 instead of 39%.
 */
const AMONG_AI_DIFFICULTIES: Record<AIDifficulty, DifficultyProfile> = {
  ...FINAL_AI_DIFFICULTIES,
  easy: { ...FINAL_AI_DIFFICULTIES.easy, finishes: true, starves: true, pressPct: 200 },
};

/**
 * Three sides or more (AIController.worthAttacking). A nation's strength is the price of its armed units and so much for each building;
 * percentages are of the average over the nations still in the war.
 */
export const AI_BUILDING_STRENGTH = 100;
/** Weaker than this it gets no new wave, and below the second number those at its base go home. */
export const AI_SPARE_PCT = 80;
export const AI_BREAK_OFF_PCT = 70;
/** From this strength on the leader is everybody's first target... */
export const AI_LEADER_PCT = 115;
/** ...but nobody joins this many others: a party of so many units within so many tiles of the start counts. */
export const AI_CROWD = 2;
export const AI_SIEGE_UNITS = 4;
export const AI_SIEGE_TILES = 18;
/** The turn passes to the next rival this often. */
export const AI_TURN_TICKS = MINUTE * 2;
/** From here on the strongest may finish the weak, or the war would not end. */
export const AI_FINISH_WEAK_TICK = MINUTE * 12;

/** The profiles a match with these settings plays by. */
export function aiProfiles(config: {
  steadyWar?: boolean;
  lastingOre?: boolean;
  bigFights?: boolean;
  finalRules?: boolean;
  players?: readonly { control?: 'human' | 'ai' }[];
}): Record<AIDifficulty, DifficultyProfile> {
  if (config.finalRules === true) return config.players?.every((p) => p.control === 'ai') ? AMONG_AI_DIFFICULTIES : FINAL_AI_DIFFICULTIES;
  if (config.bigFights === true) return BIG_AI_DIFFICULTIES;
  if (config.lastingOre === true) return LASTING_AI_DIFFICULTIES;
  return config.steadyWar === true ? STEADY_AI_DIFFICULTIES : AI_DIFFICULTIES;
}

/**
 * An AI allied with a human-led nation (a skirmish partner AI) that has finished its build order and
 * banks at least this many credits ignores capArmyAtWave and maxArmy, so it spends on an army that
 * defends the shared front instead of hoarding (playtest 4 batch 2: an Easy partner sat on $23,475).
 */
export const AI_ALLY_SURPLUS_CREDITS = 3000;

/** The AI flies a unit to its attack only with this many times the price of an Airlift in the bank. */
export const AI_AIRLIFT_RESERVE = 4;

/** While a rival holds a building to win (MatchConfig.objective), an AI sends another squad to it this often. */
export const AI_CONTEST_INTERVAL_TICKS = (MINUTE * 3) / 2;

/**
 * Early raids (MatchConfig.raids, SIM_VERSION 84): each AI nation's first raid leaves in time to arrive about now, and
 * each later one this much after the one before. On the world map nobody fought the player for eight minutes.
 */
export const AI_RAID_DUE_TICK = (MINUTE * 13) / 4;
export const AI_RAID_INTERVAL_TICKS = (MINUTE * 3) / 2;
/** Percent of the straight line that a raid reckons its road to be. */
export const AI_RAID_ROAD_PERCENT = 125;
/** After this long a raid's survivors join the attack waves. */
export const AI_RAID_TICKS = MINUTE * 2;

/** Maps whose nations meet at sea: AI nations build ships only here (MatchConfig.navies, SIM_VERSION 86). */
export const AI_NAVAL_MAPS: readonly string[] = ['world', 'jpn', 'gbr'];
/** At most one landing by transport in this long. */
export const AI_LANDING_INTERVAL_TICKS = MINUTE * 2;
/** A landing leaves only when the army at home is this many times its size. */
export const AI_LANDING_HOME_SHARE = 4;
/** The boat leaves with whoever is aboard after this long, and turns back when it has not arrived after that long. */
export const AI_LANDING_BOARD_TICKS = MINUTE / 2;
export const AI_LANDING_SAIL_TICKS = MINUTE * 3;
/** A landing beach lies at most this far from the enemy's start, and at least this far from any of its defences. */
export const AI_LANDING_SEARCH_TILES = 20;
export const AI_LANDING_CLEAR_TILES = 9;

/** Tiles around the yard that count as "the base" for defence. */
export const AI_BASE_RADIUS_TILES = 16;
/** Search radius (tiles from the yard) for structure placement. */
export const AI_PLACEMENT_RADIUS_TILES = 18;
/**
 * Base defences (role 'defense', backlog F1) are placed this many tiles from the yard centre toward
 * the nearest hostile nation's spawn (inside the yard's build radius), so they cover the approach.
 */
export const AI_DEFENCE_OFFSET_TILES = 5;
/** Wave attackers left idle re-acquire the nearest enemy every this many thinks. */
export const AI_RETARGET_INTERVAL_THINKS = 3;
/**
 * Alliance awareness (backlog M4.4, design (g)). An AI's own army also defends allied construction
 * yards whose centre lies within this many tiles of its own yard's centre (ally assist).
 */
export const AI_ALLY_ASSIST_RADIUS_TILES = 24;
/**
 * In 'open' diplomacy an AI President proposes to its weakest hostile solo bloc mate (ties in a
 * match-seed rotated order, SIM_VERSION 43) from this think on (no RNG: the policy is a pure function
 * of the hashed sim state and the think count).
 */
export const AI_PROPOSE_FROM_THINK = 3;
/**
 * After an AI's alliance offer ends unanswered (it expired) the AI waits this many ticks (3 min at
 * 20 Hz) before it proposes again (SIM_VERSION 63; playtest 11: it re-proposed 2 s after its offer
 * lapsed, so a player who wanted to stay solo got a toast every minute). A decline has the sim's own
 * pair cooldown on top.
 */
export const AI_REPROPOSE_GAP_TICKS = 3600;
/**
 * A partner AI (allied with a human-led nation, SIM_VERSION 43; playtest 7: an Easy partner sat on
 * 60+ idle units all match while the player's attacks died alone) keeps this many combat units at
 * home; its waves take every other home unit, and they join a human ally's fight away from its base.
 */
export const AI_PARTNER_HOME_GUARD = 4;
/** A partner AI sends spare home units to a human ally's fight at most this often (ticks)... */
export const AI_PARTNER_JOIN_INTERVAL_TICKS = TICK_RATE_HZ * 20;
/** ...and only with at least this many spare units. */
export const AI_PARTNER_JOIN_MIN_UNITS = 3;

/** With `nativeArms`, once an enemy aircraft has been in sight: one air defence vehicle for so many other armed units, or part of so many. */
export const AI_UNITS_PER_AIR_GUARD = 10;
/** With `drones`, not before so many ticks after the last one: it cannot fire at the ground, and whoever lost one for every cheap drone in sight had no money left for an army. */
export const AI_AIR_GUARD_AGAIN_TICKS = TICK_RATE_HZ * 120;
/** With `nativeArms`, an army cap (maxArmy, capArmyAtWave) counts so much money as one unit: about what one costs on average over the nations. */
export const AI_ARMY_UNIT_PRICE = 270;
/** One that has nothing to fire at stays this near to a unit of its wave. */
export const AI_ESCORT_TILES = 4;

/**
 * FPV drones (MatchConfig.drones, src/engine/ai/DroneForce.ts), by level: the most Drone Teams it keeps, and whether it sends drones at
 * harvesters as well as at armed vehicles. Null = it has none. The simulation allows one with the Radar, three with the Tech Center.
 */
export const AI_DRONES: Readonly<Record<AIDifficulty, { readonly teams: number; readonly harvesters: boolean } | null>> = {
  easy: null,
  medium: { teams: 1, harvesters: false },
  normal: { teams: 2, harvesters: true },
  hard: { teams: 3, harvesters: true },
};
/** The army comes first: so many other armed units for each team. */
export const AI_DRONE_ARMY = 14;
/**
 * A launch leaves this much in the bank. An AI spends its money as it comes, so it keeps the price of a launch from other units while there
 * is something worth it, as it does for an air defence vehicle.
 */
export const AI_DRONE_BANK = 150;
/** The next launch of an order has to be paid for by so long before the team is ready. */
export const AI_DRONE_SOON_TICKS = TICK_RATE_HZ * 2;
/** A launch goes only where so many of a hundred would arrive, by the drone guns that its nation knows of. */
export const AI_DRONE_LEAST_PCT = 45;
/**
 * Where a team waits: among those at home (AI_DRONE_HOME_TILES), or alone this far behind the middle of its base; while a wave of at least
 * AI_DRONE_FRONT_UNITS is out, so far behind the middle of that instead, where its guns still cover it. It is sent there when it is further
 * away than AI_DRONE_STRAY_TILES, and walks at most AI_DRONE_WALK_TILES further than it could reach from there.
 */
export const AI_DRONE_POST_TILES = 5;
export const AI_DRONE_BEHIND_TILES = 10;
export const AI_DRONE_FRONT_UNITS = 5;
export const AI_DRONE_STRAY_TILES = 5;
export const AI_DRONE_WALK_TILES = 6;
/** It is found: a hostile gun in sight this near, or it was hit this recently. */
export const AI_DRONE_FOUND_TILES = 10;
export const AI_DRONE_FOUND_TICKS = TICK_RATE_HZ * 5;
/** At home it waits with its nation's armed land units that stand so near to the base, so far behind them; with fewer than AI_DRONE_COMPANY behind the base. */
export const AI_DRONE_HOME_TILES = 14;
export const AI_DRONE_SHELTER_TILES = 2;
/** So many armed friends so near, or one gun that is built: it stays with them when it is found, and goes on launching. */
export const AI_DRONE_COMPANY = 3;
export const AI_DRONE_COMPANY_TILES = 6;
/** Below this share of its health and hit so recently, a target is somebody else's: it is destroyed before a drone is there. */
export const AI_DRONE_FADING_PCT = 60;
export const AI_DRONE_FADING_TICKS = TICK_RATE_HZ * 4;
