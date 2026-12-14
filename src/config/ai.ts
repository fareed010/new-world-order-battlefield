/**
 * Skirmish / online AI tuning tables. Pure data, read by src/engine/ai/AIController.ts.
 *
 * Online AI nations run inside the lockstep simulation on every client (LocalAIDriver, M2.5), so
 * these tables are part of the simulation's content: they are folded into SIM_CONTENT_HASH
 * (src/shared/contentHash.ts, `aiTables`). Two builds that differ only in AI tuning must not share
 * a room.
 */

import { TICK_RATE_HZ } from '@/shared/types';

export type AIDifficulty = 'easy' | 'normal' | 'hard';

export interface DifficultyProfile {
  thinkIntervalTicks: number;
  /** Combat units gathered before the first attack wave; each wave adds waveGrowth. */
  firstWave: number;
  waveGrowth: number;
  maxWave: number;
  /** No attack wave is launched before this sim tick (defence is always allowed). */
  firstAttackTick: number;
  /** Minimum ticks between two attack waves. */
  waveIntervalTicks: number;
  /** Stop queueing combat units while the army at home already fills the next wave. */
  capArmyAtWave: boolean;
  /**
   * A wave sends the whole army at home (all-in) instead of only waveSize units; the rest stay home
   * as defence (polish loop 17: Normal's "first wave of 7" was really the whole 35-unit army).
   */
  waveTakesAll: boolean;
  /** Extra harvesters per refinery beyond the free one. */
  extraHarvestersPerRefinery: number;
  usePowers: boolean;
  /** Build order (structure ids by role-independent id; skipped if not in the tech tree). */
  buildOrder: readonly string[];
}

const MINUTE = TICK_RATE_HZ * 60;

export const AI_DIFFICULTIES: Record<AIDifficulty, DifficultyProfile> = {
  easy: {
    thinkIntervalTicks: 40,
    firstWave: 4,
    waveGrowth: 2,
    // A newcomer's first match: waves stay small enough to hold with a starter army.
    maxWave: 8,
    firstAttackTick: MINUTE * 6,
    waveIntervalTicks: MINUTE * 2,
    capArmyAtWave: true,
    waveTakesAll: false,
    extraHarvestersPerRefinery: 0,
    usePowers: false,
    // One Gun Turret, last (backlog F1: fewer defences on Easy, so a newcomer's raids still land).
    buildOrder: ['power_plant', 'refinery', 'barracks', 'power_plant', 'war_factory', 'radar', 'gun_turret'],
  },
  normal: {
    thinkIntervalTicks: 20,
    firstWave: 7,
    waveGrowth: 2,
    maxWave: 24,
    firstAttackTick: MINUTE * 4,
    waveIntervalTicks: MINUTE,
    capArmyAtWave: false,
    waveTakesAll: false,
    extraHarvestersPerRefinery: 1,
    usePowers: true,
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
      'tech_center',
      'power_plant',
      'superweapon_site',
    ],
  },
  hard: {
    thinkIntervalTicks: 10,
    firstWave: 6,
    waveGrowth: 3,
    maxWave: 32,
    firstAttackTick: (MINUTE * 5) / 2,
    waveIntervalTicks: MINUTE / 2,
    capArmyAtWave: false,
    waveTakesAll: true,
    extraHarvestersPerRefinery: 1,
    usePowers: true,
    buildOrder: [
      'power_plant',
      'refinery',
      'barracks',
      'power_plant',
      'war_factory',
      'gun_turret',
      'refinery',
      'radar',
      'power_plant',
      'war_factory',
      'airfield',
      'missile_emplacement',
      'tech_center',
      'power_plant',
      'power_plant',
      'superweapon_site',
    ],
  },
};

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
 * In 'open' diplomacy an AI President proposes to its lowest-index hostile solo bloc mate from this
 * think on (no RNG: the policy is a pure function of the hashed sim state and the think count).
 */
export const AI_PROPOSE_FROM_THINK = 3;
