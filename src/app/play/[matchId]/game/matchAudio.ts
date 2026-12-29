/**
 * In-match sound cues. Client-only and purely cosmetic: it reads the local Simulation state once per
 * new tick (diffing against what it saw last time) and tells the audio engine what to play. It never
 * writes to the simulation or issues commands, so it cannot affect lockstep determinism.
 *
 * Every rule is keyed by entity kind / category / weapon stats / power kind (data), never by
 * country or power id.
 */

import { STRIKE_WARNING_S } from '../game3d/shotPath';
import { mapEventLine } from './mapEventText';
import { named, nationCalled, whoIs } from './whoIs';
import type { DamageClass } from '@/config/units';
import type { DroneNews } from './droneDesk';
import { damageClassOf, firedOf } from './fired';
import {
  CREDITS_PER_ORE,
  MCV_UNIT_ID,
  NEUTRAL_OWNER_ID,
  SUBTILES_PER_TILE,
  Visibility,
  entityCenter,
  type Entity,
  type PlayerState,
  type Simulation,
  wasStopped,
} from '@/engine';
import type { PlayerId } from '@/shared/types';
import { seatRoles, unitDutyOf } from './roleGate';
import { STRIKE_TYPES, getTheatre } from '@/config/theatre';
import { HOMES } from './theatre/desk';
import { nameOf } from './theatre/view';
import { applyPct } from '@/config/countries';
import { VETERANCY_RANKS } from '@/config/veterancy';
import { CRISIS_PRELOAD, MATCH_PRELOAD, getAudio, type CueId, type PlayOpts, type ScreenPos, type SpokenId, type UiSfxId } from '@/app/audio/engine';
import type { FieldId, SfxId } from '@/app/audio/catalog';
import { soundsOf } from '@/app/arsenal';
import { CALLS, batteryOf, callOf, fallsOf, waveFalls, waveSpot, type Call } from '@/app/arsenal/calls';
import type { Heard } from '@/app/arsenal/arms';
import { FINAL_RULES } from '@/config/finalRules';
import { LONG_WAR_TEXT, compassName, holdAlertsForPause, pluralUnit } from './hudText';
import { ownEntities } from './known';
import { flightUp } from '../game3d/drawnAt';

/** Map a subtile position, `up` tiles over the ground, to the current screen (camera) position. */
export type ScreenOf = (subX: number, subY: number, up: number) => ScreenPos;

/**
 * Visual twins of the destruction / hit cues (they work with sound off). Fed from the same diff and the
 * same visibility rule as the sounds, so fog never leaks.
 */
export interface MatchFxSink {
  /** Tiles over the ground at which a unit is drawn now; without it, where it flies. */
  drawnUp?(e: Entity): number;
  /** A visible unit or structure was destroyed at subtile (x, y), `up` tiles over the ground; structures pass their footprint and owner. */
  destroyed(x: number, y: number, size: 'small' | 'large', tileW: number, tileH: number, air: boolean, up: number, ownerId?: PlayerId): void;
  /** A visible unit or structure lost hp since the last tick. */
  hit(id: number): void;
  /** An own structure finished construction at subtile (x, y) (centre) with this footprint. */
  completed?(x: number, y: number, tileW: number, tileH: number): void;
  /** An own unit ranked up (veterancy): a short gold chevron burst over it. */
  promoted?(id: number): void;
  /**
   * An own or visible allied harvester paid out `amount` credits at subtile (x, y) (the refinery's
   * centre): a '+$amount' floater, so income shows with sound off.
   */
  income?(x: number, y: number, amount: number): void;
  /**
   * `shooter` fired at `target` since the last update (every shot: the renderer applies the
   * visibility rules when it draws, like the old per-frame probe).
   */
  shot?(shooter: Entity, target: Entity): void;
  /** A driven unit fired at open ground (subtiles). */
  groundShot?(shooter: Entity, at: { readonly x: number; readonly y: number }): void;
  /**
   * A superweapon strike by the local or an allied nation resolved, or a hostile one cost the local
   * nation something: what it destroyed, in one line (visible kills only, so fog never leaks).
   */
  strikeReport?(text: string): void;
}

interface SeenStructure {
  ownerId: PlayerId;
  /** An own base of a World Crisis by the name it has on the map. */
  name?: string;
  typeId: string;
  complete: boolean;
  cx: number;
  cy: number;
  tileW: number;
  tileH: number;
  /** Was visible to the local player last tick (or owned / allied). */
  audible: boolean;
}

interface SeenUnit {
  ownerId: PlayerId;
  /** Veterancy rank (a rise on an own unit is a promotion). */
  rank: number;
  x: number;
  y: number;
  air: boolean;
  /** Tiles over the ground at which it was drawn. */
  up: number;
  audible: boolean;
  /** For the notice of a loss in a World Crisis. */
  name?: string;
  /** A blow to it, and its loss, are worth a notice: in a World Crisis a ship, a launcher, or what the own chair commands. */
  dear: boolean;
  harvestState: string;
  /** For the sound of the shot that ends it. */
  armour: DamageClass;
  /** Carries ore (cargoCapacity > 0): its loss gets the 'harvester_lost' line. */
  harvester: boolean;
  /** Ore carried (the payout when an unload ends). */
  cargo: number;
  /** The refinery it unloads at (harvest target), or null. */
  targetId: number | null;
}

interface SeenPlayer {
  credits: number;
  lowPower: boolean;
  radarOnline: boolean;
  unitsLost: number;
  unitsProduced: number;
  structuresLost: number;
  structuresKilled: number;
  superweaponReady: boolean;
  defeated: boolean;
  allianceId: number;
  leaveAtTick: number;
  powerCooldowns: readonly number[];
}

/** Visual alert kinds (the on-screen twin of the voice cues; display only). */
export type AlertKind =
  | 'base_attack'
  | 'enemy_sighted'
  | 'major_attack'
  | 'units_attack'
  | 'rocket_stopped'
  | 'drone_near'
  | 'drone_end'
  | 'harvester_attack'
  | 'low_power'
  | 'enemy_superweapon'
  | 'enemy_superweapon_fired'
  | 'superweapon_ready'
  | 'alliance_proposal'
  | 'structure_online'
  | 'unit_ready'
  | 'unit_promoted'
  | 'production_stalled'
  | 'unit_lost'
  | 'harvester_lost'
  | 'harvester_idle'
  | 'ore_low'
  | 'structure_lost'
  | 'structure_taken'
  | 'ally_attack'
  | 'ally_defeated'
  | 'enemy_defeated'
  | 'enemy_structure_destroyed'
  | 'event_prize'
  | 'event_news';
/** `good`: a fight that is being won. It comes from both sides of it (tellBothSides), never from one event. */
export type AlertTone = 'danger' | 'warn' | 'info' | 'good';

export interface MatchAlert {
  id: number;
  kind: AlertKind;
  text: string;
  tone: AlertTone;
  /** Tile the alert is about (null when it has no place, e.g. low power). */
  tileX: number | null;
  tileY: number | null;
  /** performance.now() of the latest occurrence. */
  atMs: number;
  /** performance.now() of the first occurrence merged into it (an info chip's time on screen is capped from it). */
  firstAtMs: number;
  /** Occurrences merged into this entry (e.g. "3 units ready"). */
  count: number;
  /** Those occurrences, oldest first: a count tells of the last while (ALERT_COUNT_MS), not of a whole battle. */
  told: { atMs: number; count: number }[];
}

/** What is heard with an alert, once, whatever else goes on. The interface sounds are in every copy of the game, the other two need not be. */
interface Cue {
  ui?: UiSfxId;
  sfx?: SfxId;
  say?: SpokenId;
}

/** `cue: null`: this one is only read. */
const ALERT_TEXT: Record<AlertKind, { text: string; tone: AlertTone; cue: Cue | null }> = {
  base_attack: { text: 'Base under attack', tone: 'danger', cue: { sfx: 'alarm', say: 'base_under_attack' } },
  enemy_sighted: { text: 'Enemy forces approaching', tone: 'danger', cue: { sfx: 'alarm' } },
  major_attack: { text: 'Major attack approaching', tone: 'danger', cue: { sfx: 'alarm', say: 'warning' } },
  units_attack: { text: 'Units under attack', tone: 'warn', cue: { sfx: 'alarm' } },
  rocket_stopped: { text: 'Rocket stopped: use guns, or fire again', tone: 'info', cue: null },
  drone_near: { text: 'Drone coming at you', tone: 'danger', cue: { sfx: 'alarm' } },
  drone_end: { text: 'Drone lost', tone: 'info', cue: null },
  harvester_attack: { text: 'Harvester under attack', tone: 'danger', cue: { say: 'harvester_under_attack' } },
  low_power: { text: 'Low power: build a Power Plant', tone: 'warn', cue: { sfx: 'power_down', say: 'low_power' } },
  enemy_superweapon: { text: 'Enemy superweapon detected', tone: 'danger', cue: { say: 'enemy_superweapon_detected' } },
  // Polish loop 47: a hostile superweapon landing read the same as spotting its site.
  enemy_superweapon_fired: { text: 'Enemy superweapon launched', tone: 'danger', cue: { say: 'enemy_superweapon_detected' } },
  superweapon_ready: { text: 'Superweapon ready', tone: 'info', cue: { say: 'superweapon_ready' } },
  alliance_proposal: { text: 'Alliance proposal received', tone: 'info', cue: { ui: 'ui_notify', say: 'alliance_proposal' } },
  structure_online: { text: 'Structure online', tone: 'info', cue: { sfx: 'construction_complete', say: 'structure_online' } },
  unit_ready: { text: 'Unit ready', tone: 'info', cue: { say: 'unit_ready' } },
  // Polish loop 36: promotions (+damage, +hp, self-repair) went by unnoticed.
  unit_promoted: { text: 'Unit promoted', tone: 'info', cue: { ui: 'ui_notify' } },
  production_stalled: { text: 'Production waiting for funds', tone: 'warn', cue: { say: 'insufficient_funds' } },
  unit_lost: { text: 'Unit lost', tone: 'danger', cue: { say: 'unit_lost' } },
  // Polish loop 26: a newcomer's only harvester died and funds froze with no word why.
  harvester_lost: { text: 'Harvester lost', tone: 'danger', cue: { say: 'unit_lost' } },
  // Playtest 6: a harvester walled in by its own base (or with the ore used up) froze funds silently.
  harvester_idle: { text: 'Harvester idle: no ore it can reach', tone: 'warn', cue: null },
  // Polish loop 51: the base field ran dry with no warning; the expand advice came after the drought.
  ore_low: { text: 'Ore near your base is running low: expand to fresh ore', tone: 'warn', cue: null },
  structure_lost: { text: 'Structure lost', tone: 'danger', cue: { say: 'structure_lost' } },
  structure_taken: { text: 'Building captured by the enemy', tone: 'danger', cue: { ui: 'ui_alliance_broken', say: 'structure_lost' } },
  // Playtest 5: a Hard partner AI lost its whole base with no word to the player.
  ally_attack: { text: 'Ally base under attack', tone: 'warn', cue: { ui: 'ui_notify' } },
  ally_defeated: { text: 'Ally defeated', tone: 'danger', cue: { ui: 'ui_alliance_broken' } },
  enemy_defeated: { text: 'Enemy defeated', tone: 'info', cue: { ui: 'ui_notify' } },
  // Polish loop 54: every own loss was announced, a destroyed enemy building said nothing.
  enemy_structure_destroyed: { text: 'Enemy building destroyed', tone: 'info', cue: { ui: 'ui_notify' } },
  event_prize: { text: 'Prize on the map', tone: 'warn', cue: { sfx: 'radar_online' } },
  event_news: { text: 'Prize on the map', tone: 'info', cue: null },
};
/**
 * Text of a merged alert: one occurrence keeps its own text (e.g. "Rifleman ready"), several become
 * a count. Kinds without a plural keep the first text.
 */
const ALERT_PLURAL: Partial<Record<AlertKind, (n: number) => string>> = {
  unit_ready: (n) => `${n} units ready`,
  unit_lost: (n) => `${n} units lost`,
  structure_lost: (n) => `${n} structures lost`,
  enemy_structure_destroyed: (n) => `${n} enemy buildings destroyed`,
};
/** The merged text of `n` alerts of `kind` ('3 units lost'), or null for a kind that does not count. */
export function alertPluralText(kind: string, n: number): string | null {
  const f = ALERT_PLURAL[kind as AlertKind];
  return f ? f(n) : null;
}
/** A repeat of the same alert within this window refreshes the existing entry instead of adding one. */
const ALERT_MERGE_MS = 6_000;
/** A counted alert that goes on for long counts what happened within this window. */
const ALERT_COUNT_MS = 20_000;
const ALERT_BUFFER = 12;

/** Hostile combat units within this many tiles of an own structure count as an approaching force. */
const THREAT_RADIUS_TILES = 10;
/** This many of them at once raise 'enemy_sighted' (a lone scout does not). */
const THREAT_MIN_UNITS = 2;
/** 'enemy_sighted' at most once per this window. */
const SIGHTED_THROTTLE_MS = 30_000;
/** This many hostile combat units in sight within so many tiles of the base, nearer to it than to their own start, are a major attack. */
const MAJOR_MIN_UNITS = 5;
const MAJOR_RADIUS_TILES = 20;
/** One that slips in and out of sight, or arrives in parts, is announced once: only after this long without one is the next new. */
const MAJOR_QUIET_MS = 45_000;
/** 'ally_attack' at most once per this window per ally. */
const ALLY_ATTACK_THROTTLE_MS = 45_000;
/** An own harvester finding no reachable ore for this many ticks raises 'harvester_idle' (once per stall). */
export const HARVESTER_IDLE_TICKS = 300;
/** 'units_attack' only when no own (non-harvester) unit was hit for this long before. */
const UNITS_HIT_QUIET_MS = 10_000;

/**
 * In a World Crisis some base of twenty is always under fire. The alarm, its line and its banner then rest this long, less where a base or
 * a unit of the player's own chair is hit, and not at all for a blow so many times heavier than the one that last raised it.
 */
const CRISIS_ALARM = { restMs: 50_000, ownRestMs: 20_000, heavier: 2 } as const;

/** What to do about active protection is said at most once per this window. */
const STOPPED_REST_MS = 60_000;

/** Base attacked within this window keeps the battle music tense. */
const INTENSITY_HOLD_MS = 30_000;
/** Battle heat (0..1, for the music): what a shot, a hit on an own unit and a loss in sight add, and how it dies down. */
const HEAT = { shot: 0.025, perDamage: 1 / 2500, hit: 0.03, unitLost: 0.08, structureLost: 0.2, fadeTicks: 260, tense: 0.7 } as const;
/** The least height a sound comes from, in tiles: engines and guns do not lie on the ground. */
const LOW_UP = 0.25;
/** Planes of a support power are no units; they pass as high as those that are. */
const PLANES_UP = flightUp({ layer: 'air' });
/** Delay from a launch / shot to its impact sound. */
const IMPACT_DELAY_MS = 350;
const STRIKE_DELAY_MS = 1200;
/** A dust storm: the recorded wind, slower and so deeper, which swells and dies down. */
const DUST = { level: 1, rate: 0.8, riseTicks: 24, fallTicks: 40 } as const;
/** The engines of a wave of drones. */
const WAVE = { up: 2, level: 1.3, rate: 0.85, fallTicks: 20 } as const;
/** Banks only the nations' own special weapons need in a match that is no World Crisis. */
const CALL_BANKS = ['drone_engine', 'launch_cruise', 'missile_incoming', 'jet_boom'] as const satisfies readonly FieldId[];
const isDust = (owner: PlayerState | undefined) => owner?.techTree.superweapon.kind === 'damage_over_time' && owner.techTree.superweapon.fieldStyle === 'dust';
/** Tiles beyond the listener's near field at which a workshop is still heard. */
const REPAIR_HEARD = 14;
/** A battle whose clock stands still this long (ms) is paused: its workshops fall silent (as in game3d/soundstage.ts). */
const STILL_MS = 400;
/** The base siren wails this long for a superweapon or a major attack. */
const SIREN_MS = 11_000;
const SIREN_LEVEL = 1.4;

/** One superweapon strike resolved this update, and the visible kills in its area. */
interface StrikeTally {
  x: number;
  y: number;
  r: number;
  /** Fired by the local or an allied nation (reports hostile kills) or not (reports own losses). */
  friendly: boolean;
  /** 'Ion Cannon', 'Allied Ion Cannon' or '<Country> Ion Cannon'. */
  by: string;
  /** Destroyed structures by name. */
  structures: Map<string, number>;
  units: number;
}

/** Playtest 13: '2 Ore Refinerys'; the HUD's own plural rules ('2 Ore Refineries', '2 Power Plants'). */
function plural(n: number, name: string): string {
  if (n === 1) return name;
  // 'Barracks' is its own plural.
  return `${n} ${/s$/i.test(name) ? name : pluralUnit(name, n)}`;
}

/**
 * The one-line strike report: 'Ion Cannon hit: destroyed War Factory, 2 Power Plants, 7 units', or
 * '<Country> Ion Cannon hit your base: lost ...'. A hostile strike that cost nothing reports nothing
 * (its launch alert already said it fired).
 */
export function strikeReportText(z: Pick<StrikeTally, 'friendly' | 'by' | 'structures' | 'units'>): string | null {
  const parts = [...z.structures].map(([name, n]) => plural(n, name));
  if (z.units > 0) parts.push(z.units === 1 ? '1 unit' : `${z.units} units`);
  if (!z.friendly) return parts.length ? `${z.by} hit your base: lost ${parts.join(', ')}` : null;
  return parts.length ? `${z.by} hit: destroyed ${parts.join(', ')}` : `${z.by} hit: no confirmed kills`;
}

function snapPlayer(p: PlayerState): SeenPlayer {
  return {
    credits: p.credits,
    lowPower: p.lowPower,
    radarOnline: p.radarOnline,
    unitsLost: p.unitsLost,
    unitsProduced: p.unitsProduced,
    structuresLost: p.structuresLost,
    structuresKilled: p.structuresKilled,
    superweaponReady: p.superweaponReady,
    defeated: p.defeated,
    allianceId: p.allianceId,
    leaveAtTick: p.leaveAtTick,
    powerCooldowns: [...p.powerCooldowns],
  };
}

export class MatchAudio {
  private lastTick = -1;
  private tickAtMs = -Infinity;
  private started = false;
  private units = new Map<number, SeenUnit>();
  private structures = new Map<number, SeenStructure>();
  private hp = new Map<number, number>();
  /** hp of every entity visible last tick (for the hit flash). */
  private seenHp = new Map<number, number>();
  private players = new Map<PlayerId, SeenPlayer>();
  private proposals: Int32Array | null = null;
  private announcedSites = new Set<number>();
  /** Hostile nations whose superweapon was announced (site seen, or charging unseen). */
  private announcedOwners = new Set<PlayerId>();
  private stalled = false;
  private seatRoles = -1;
  private attackedAtMs = -Infinity;
  /** Visible hostile combat units near the base last update, and when 'enemy_sighted' last fired. */
  private threatCount = 0;
  private sightedAtMs = -Infinity;
  /** When a major attack was last in sight. */
  private majorAtMs = -Infinity;
  /** Last 'ally_attack' per allied nation (throttle). */
  private allyAttackAtMs = new Map<PlayerId, number>();
  /** Last time an own non-harvester unit whose blows are told lost hp. */
  private unitHitAtMs = -Infinity;
  /** Own harvesters with no ore to go to: the tick the stall began (-1 once alerted for this stall). */
  private harvesterIdleSince = new Map<number, number>();
  /** Last 'rocket_stopped'. */
  private stoppedAtMs = -Infinity;
  private superweaponAtMs = -Infinity;
  /** The last alarm of a World Crisis, and the health the blow that raised it cost. */
  private alarmed = { atMs: -Infinity, weight: 0 };
  private heat = 0;
  private ended = false;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  /** Ring buffer of recent alerts, oldest first (recorded even when sound is muted). */
  private alertLog: MatchAlert[] = [];
  private nextAlertId = 1;
  /** Of the alerts of this update. */
  private cues: Cue[] = [];

  constructor(
    private readonly sim: Simulation,
    private readonly localNationId: PlayerId,
    private readonly localSeatId: PlayerId,
    private readonly screenOf: ScreenOf,
    private readonly fxSink: MatchFxSink | null = null,
  ) {}

  private get audio() {
    return getAudio();
  }

  /** Hostile superweapon sites the local player has seen (the HUD's enemy countdown reads these). */
  get announcedSiteIds(): ReadonlySet<number> {
    return this.announcedSites;
  }

  /** Recent alerts, oldest first (read by the controller for the HUD ticker / minimap / Space). */
  get alerts(): readonly MatchAlert[] {
    return this.alertLog;
  }

  /** The skirmish resumed after a pause from `pausedAtMs`: the chips' clocks skip the pause (holdAlertsForPause). */
  resumeAlerts(pausedAtMs: number, resumedAtMs: number): void {
    holdAlertsForPause(this.alertLog, pausedAtMs, resumedAtMs);
  }

  /**
   * Record a visual alert (shown whether or not sound is on). `text` overrides the kind's default;
   * `count` occurrences at once (merged as "<n> units ready"). A repeat within ALERT_MERGE_MS
   * refreshes the entry: kinds with a plural add up, others merge only with the same text. Its cue
   * (ALERT_TEXT) is heard at the end of the update, unless `quiet`.
   */
  private alert(kind: AlertKind, subX: number | null, subY: number | null, nowMs: number, text?: string, count = 1, quiet = false): void {
    const { tone, cue } = ALERT_TEXT[kind];
    if (cue && !quiet) this.cues.push(cue);
    const tileX = subX === null ? null : Math.floor(subX / SUBTILES_PER_TILE);
    const tileY = subY === null ? null : Math.floor(subY / SUBTILES_PER_TILE);
    const plural = ALERT_PLURAL[kind];
    const own = text ?? ALERT_TEXT[kind].text;
    const last = this.alertLog.findLast((a) => a.kind === kind && (plural !== undefined || a.text === own));
    if (last && nowMs - last.atMs < ALERT_MERGE_MS) {
      last.atMs = nowMs;
      last.told = [...last.told.filter((t) => nowMs - t.atMs < ALERT_COUNT_MS), { atMs: nowMs, count }];
      last.count = last.told.reduce((n, t) => n + t.count, 0);
      if (plural) last.text = last.count > 1 ? plural(last.count) : own;
      if (tileX !== null) {
        last.tileX = tileX;
        last.tileY = tileY;
      }
      return;
    }
    const shown = count > 1 && plural ? plural(count) : own;
    this.alertLog.push({ id: this.nextAlertId++, kind, text: shown, tone, tileX, tileY, atMs: nowMs, firstAtMs: nowMs, count, told: [{ atMs: nowMs, count }] });
    if (this.alertLog.length > ALERT_BUFFER) this.alertLog.shift();
  }

  /** Enemy buildings destroyed in the time that a counted alert counts over. */
  razedLately(nowMs: number): number {
    return this.alertLog.flatMap((a) => (a.kind === 'enemy_structure_destroyed' ? a.told : [])).reduce((n, t) => (nowMs - t.atMs < ALERT_COUNT_MS ? n + t.count : n), 0);
  }

  /** Match is on screen: preload the in-match set and start the battle music. */
  start(): void {
    const calls = this.sim.state.players.some((p) => Object.keys(CALLS[p.countryId as keyof typeof CALLS] ?? {}).some((id) => callOf(p.techTree, id)));
    this.audio.preload(this.sim.config.theatre ? [...MATCH_PRELOAD, ...CRISIS_PRELOAD] : calls ? [...MATCH_PRELOAD, ...CALL_BANKS] : MATCH_PRELOAD);
    if (this.sim.state.phase === 'running' && !this.sim.findPlayer(this.localNationId)?.defeated) {
      this.audio.setMusicScene('battle');
    }
  }

  /**
   * The sim jumped ahead (history replayed after a page-reload rejoin): take the next update as a
   * fresh baseline, so the jump plays no sounds or alerts.
   */
  resync(): void {
    this.started = false;
  }

  dispose(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.audio.stopAllLoops();
    this.audio.clearVoiceQueue();
    // Leaving the match: stop the battle track (menu screens set their own scene on mount).
    if (this.audio.musicScene === 'battle') this.audio.setMusicScene('off');
  }

  private later(ms: number, fn: () => void): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  /** Record a visible entity's hp; report a drop since the last tick it was seen. */
  private trackHit(e: Entity, seenHp: Map<number, number>, first: boolean): void {
    seenHp.set(e.id, e.hp);
    const before = this.seenHp.get(e.id);
    if (!first && before !== undefined && e.hp < before) this.fxSink?.hit(e.id);
  }

  private shotFx(e: Entity): void {
    if (e.lastFireTargetId === null) {
      if (e.lastFireAim) this.fxSink?.groundShot?.(e, e.lastFireAim);
      return;
    }
    if (!this.fxSink?.shot) return;
    const t = this.sim.getEntity(e.lastFireTargetId);
    if (t) this.fxSink.shot(e, t);
  }

  private upOf(e: Entity): number {
    return this.fxSink?.drawnUp?.(e) ?? flightUp(e);
  }

  /** A sound of the battlefield at a place: around the 3D camera, or by where it is on the 2D screen. */
  private playAt(id: CueId, subX: number, subY: number, up = 0, opts: PlayOpts = {}): void {
    const { audio } = this;
    if (audio.placed) audio.playInWorld(id, subX / SUBTILES_PER_TILE, subY / SUBTILES_PER_TILE, Math.max(LOW_UP, up), opts);
    else audio.playSfxAt(id, this.screenOf(subX, subY, up), opts);
  }

  /** A gun or launcher as its nation's sounds, in the rhythm in which it is seen to fire. */
  private report(heard: Heard, subX: number, subY: number, up: number): void {
    for (const [sound, how] of soundsOf(heard)) this.playAt(sound, subX, subY, up, how);
  }

  /** An explosion at a place. `size` 0..1: how much comes down again, and how it hits whoever stands beside it. */
  private blastAt(id: FieldId, subX: number, subY: number, size: number, up = 0, gain = 1, delayS = 0): void {
    const { audio } = this;
    if (audio.placed) audio.blastInWorld(id, subX / SUBTILES_PER_TILE, subY / SUBTILES_PER_TILE, Math.max(LOW_UP, up), size, { gain, delayS });
    else audio.playSfxAt(id, this.screenOf(subX, subY, up), { gain, delayS });
  }

  /** A special weapon or a call for support as its nation's own: what brings it, then every blow when it is seen. */
  private call(call: Call, subX: number, subY: number, heavy: boolean): void {
    for (const { sound, after, rate, gain } of call.sounds) this.playAt(sound, subX, subY, PLANES_UP, { rate, gain, delayS: after });
    if (!('blows' in call.look)) return;
    const [first, ...rest] = [...new Set(fallsOf(call.look.blows))];
    this.blastAt(heavy ? 'impact_heavy' : 'explosion_large', subX, subY, heavy ? 1 : 0.8, 0, 1, first);
    if (rest.length) this.playAt('explosion_large', subX, subY, 0, { gain: heavy ? 0.6 : 0.75, delayS: rest[0], rounds: rest.map((t) => t - rest[0]) });
  }

  /** Whether an attack is worth the alarm now: always, but in a World Crisis (CRISIS_ALARM). `weight`: the health it cost. */
  private raises(nowMs: number, weight: number, own: boolean): boolean {
    if (!this.sim.config.theatre) return true;
    const { alarmed } = this;
    const rested = nowMs - alarmed.atMs >= (own ? CRISIS_ALARM.ownRestMs : CRISIS_ALARM.restMs);
    if (!rested && weight <= alarmed.weight * CRISIS_ALARM.heavier) return false;
    this.alarmed = { atMs: nowMs, weight };
    return true;
  }

  /** The siren of the own base, while a great danger is on its way. */
  private wail(nowMs: number, base: { x: number; y: number } | undefined): void {
    // In a World Crisis there is one siren in the whole theatre: that of game3d/crisisSound.ts.
    if (nowMs >= this.sirenUntilMs || !base || this.ended || this.sim.config.theatre) return;
    this.audio.holdInWorld('base-siren', 'siren', base.x / SUBTILES_PER_TILE, base.y / SUBTILES_PER_TILE, 1.2, { level: SIREN_LEVEL });
  }
  private sirenUntilMs = -Infinity;

  // -------------------------------------------------------------------------
  // Local UI events (called by the controller)
  // -------------------------------------------------------------------------

  /** The controller's base ore forecast ran low (once per low spell): a warn alert at `tile` (a refinery spot), if any. */
  oreLow(tile: { x: number; y: number } | null, text?: string): void {
    const sub = (t: number) => t * SUBTILES_PER_TILE + (SUBTILES_PER_TILE >> 1);
    this.alert('ore_low', tile ? sub(tile.x) : null, tile ? sub(tile.y) : null, performance.now(), text);
  }

  /** What a DroneWatch saw: its line, and what the end of a flight sounds like. `up`: tiles over the ground. */
  drone(n: DroneNews, up: number): void {
    if (this.ended) return;
    if (n.text) this.alert(n.kind, n.x, n.y, performance.now(), n.text);
    if (n.end === 'hit' || n.end === 'slipped') this.blastAt('explosion_small', n.drone.x, n.drone.y, 0.5, up);
    else if (n.end === 'stopped') this.playAt('stopped', n.drone.x, n.drone.y, up);
    else if (n.end === 'shot') this.blastAt('explosion_small', n.drone.x, n.drone.y, 0.2, up, 0.6);
    else if (n.end) this.playAt('ricochet', n.drone.x, n.drone.y, up, { rate: 0.6 });
  }

  /** A gun that fires at a drone: many short rounds. */
  droneGun(x: number, y: number): void {
    this.playAt('weapon_vehicle_mg', x, y, 0, { rate: 1.25, gain: 0.7 });
  }

  unitOrder(): void {
    this.audio.playSfx('unit_ack', { gain: 0.9 });
  }

  /**
   * Own units joined the selection (polish loop 53): the order ack, quieter and higher, at most every
   * 120 ms so a drag-box or a run of clicks does not stutter.
   */
  unitSelected(): void {
    const now = performance.now();
    if (now - this.lastSelectCueMs < 120) return;
    this.lastSelectCueMs = now;
    this.audio.playSfx('unit_ack', { gain: 0.5, rate: 1.35 });
  }
  private lastSelectCueMs = -Infinity;

  invalidAction(): void {
    this.audio.playUi('ui_error');
  }

  /** A queued unit was cancelled from the HUD. */
  unitCancelled(): void {
    this.audio.playUi('ui_click');
  }

  /** A unit was queued from the HUD (short of funds: the item waits). */
  unitQueued(shortOfFunds: boolean): void {
    if (shortOfFunds) {
      this.audio.playUi('ui_error');
      this.audio.say('insufficient_funds');
    } else {
      this.audio.playUi('ui_confirm');
    }
  }

  /** Entered support-power / superweapon targeting. */
  targeting(): void {
    this.audio.playUi('ui_confirm');
    this.audio.say('select_target');
  }

  powerFired(): void {
    this.audio.playUi('ui_confirm');
  }

  // -------------------------------------------------------------------------
  // Per-tick diff
  // -------------------------------------------------------------------------

  /** Call every frame; work happens only when the simulation advanced. */
  update(): void {
    const sim = this.sim;
    const st = sim.state;
    const nowMs = performance.now();
    if (st.tick === this.lastTick) {
      if (nowMs - this.tickAtMs > STILL_MS) this.audio.stopLoop('repair');
      return;
    }
    const prevTick = this.lastTick;
    this.lastTick = st.tick;
    this.tickAtMs = nowMs;
    const audio = this.audio;
    const first = !this.started;
    this.started = true;
    const me = sim.findPlayer(this.localNationId);
    const vis = sim.getVisibility(this.localNationId);
    const W = st.width;
    const H = st.height;
    const tileVisible = (subX: number, subY: number) => {
      const tx = Math.floor(subX / SUBTILES_PER_TILE);
      const ty = Math.floor(subY / SUBTILES_PER_TILE);
      return tx >= 0 && ty >= 0 && tx < W && ty < H && vis[ty * W + tx] === Visibility.Visible;
    };
    const allied = (owner: PlayerId) => {
      if (!me) return false;
      if (owner === me.id) return true;
      const p = sim.findPlayer(owner);
      return !!p && p.allianceId === me.allianceId;
    };
    /** A neighbour's base changes hands because he opens or closes it; only what stands to be taken is captured. */
    const byTreaty = (e: Entity) => !!sim.config.theatre && !sim.getStructureDef(e)?.tech;

    // --- entities ---------------------------------------------------------
    const units = new Map<number, SeenUnit>();
    const structures = new Map<number, SeenStructure>();
    const hp = new Map<number, number>();
    const seenHp = new Map<number, number>();
    let ownStructureHit = false;
    /** Health the own bases lost, and whether one of them, or a unit, belongs to a chair of this seat. */
    let baseLoss = 0;
    let ownChairHit = false;
    let ownChairUnitHit = false;
    const roles = seatRoles(sim, this.localSeatId);
    const crisisView = sim.config.theatre ? { sim, view: { def: getTheatre(sim.config.theatre) } } : null;
    const kept = sim.config.theatre ? new Set(Object.entries(HOMES).flatMap(([chair, types]) => (Number(chair) & roles ? types : []))) : null;
    const dear = (e: Entity) => !sim.config.theatre || e.naval || STRIKE_TYPES.includes(e.typeId) || (unitDutyOf(sim, e) & roles) !== 0;
    let harvesterHit = false;
    /** Where the latest hit landed (subtile centre), for the visual alert. */
    let hitAt: { x: number; y: number } | null = null;
    /** Playtest 7: the 5000-credit superweapon site was lost behind a generic "Base under attack". */
    let superSiteHit: string | null = null;
    /** Its name, in a World Crisis. */
    let hitName: string | null = null;
    let superSiteAt: { x: number; y: number } | null = null;
    let harvesterAt: { x: number; y: number } | null = null;
    let ownUnitHit = false;
    let unitHitAt: { x: number; y: number } | null = null;
    /** Visible hostile combat units (weapon; not harvesters / MCVs) and own structure centres. */
    const hostiles: { x: number; y: number; ownerId: PlayerId }[] = [];
    const ownStructures: { x: number; y: number }[] = [];
    let defenceFiredAt: { x: number; y: number } | null = null;
    /** An allied nation's structure took damage this tick (the first seen per ally). */
    const allyHit = new Map<PlayerId, { x: number; y: number }>();
    let repairing = false;
    const fx: Array<() => void> = [];

    for (const e of st.entities) {
      if (e.hp <= 0) continue;
      const c = entityCenter(e);
      const mine = !!me && e.ownerId === me.id;
      if (e.kind === 'unit') {
        if (e.transportId !== null) continue;
        const air = e.layer === 'air';
        const audible = mine || tileVisible(e.x, e.y);
        units.set(e.id, { ownerId: e.ownerId, rank: e.rank, x: e.x, y: e.y, air, up: air ? this.upOf(e) : 0, audible, harvestState: e.harvestState, armour: damageClassOf(sim, e), harvester: e.cargoCapacity > 0, cargo: e.cargo, targetId: e.targetId, name: sim.config.theatre ? sim.getUnitDef(e)?.name : undefined, dear: dear(e) });
        if (me && !allied(e.ownerId) && e.ownerId !== NEUTRAL_OWNER_ID && e.cargoCapacity === 0 && tileVisible(e.x, e.y)) {
          const def = sim.getUnitDef(e);
          if (def?.weapon && !e.flight && e.typeId !== MCV_UNIT_ID) hostiles.push({ x: e.x, y: e.y, ownerId: e.ownerId });
        }
        if (audible) this.trackHit(e, seenHp, first);
        if (!first && e.lastFireTick > prevTick && (e.lastFireTargetId !== null || e.lastFireAim)) {
          if (audible) {
            this.heat += HEAT.shot + (sim.getUnitDef(e)?.weapon?.damage ?? 0) * HEAT.perDamage;
            const at = this.firedAtClass(e);
            fx.push(() => this.weapon(e, at));
          }
          this.shotFx(e);
          const met = e.lastFireTargetId !== null && wasStopped(e, e.lastFireTargetId) ? sim.getEntity(e.lastFireTargetId) : undefined;
          if (met && me) {
            // It cost no health, and is an attack all the same.
            if (met.ownerId === me.id) {
              ownUnitHit = true;
              if (dear(met)) unitHitAt = { x: met.x, y: met.y };
            } else if (mine && !e.flight && tileVisible(met.x, met.y) && nowMs - this.stoppedAtMs >= STOPPED_REST_MS) {
              this.stoppedAtMs = nowMs;
              this.alert('rocket_stopped', met.x, met.y, nowMs, `${sim.getUnitDef(met)?.name ?? 'It'} stops rockets: use guns, or fire again`);
            }
          }
        }
        // An unload that just ended paid its cargo (Simulation: unloading -> seek, cargo -> 0).
        if (!first && e.cargoCapacity > 0 && (mine || (allied(e.ownerId) && tileVisible(e.x, e.y)))) {
          const prevH = this.units.get(e.id);
          if (prevH && prevH.harvestState === 'unloading' && e.harvestState !== 'unloading' && prevH.cargo > 0 && e.cargo === 0) {
            const owner = sim.findPlayer(e.ownerId);
            const amount = owner ? applyPct(prevH.cargo * CREDITS_PER_ORE, owner.techTree.economy.harvestYieldPct) : 0;
            const ref = prevH.targetId !== null ? sim.getEntity(prevH.targetId) : undefined;
            const at = ref && ref.hp > 0 ? entityCenter(ref) : { x: e.x, y: e.y };
            if (amount > 0) this.fxSink?.income?.(at.x, at.y, amount);
          }
        }
        if (mine) {
          const before = this.hp.get(e.id);
          if (before !== undefined && e.hp < before && e.cargoCapacity > 0) {
            harvesterHit = true;
            harvesterAt = { x: e.x, y: e.y };
          } else if (before !== undefined && e.hp < before) {
            ownUnitHit = true;
            if (dear(e)) {
              ownChairUnitHit ||= (unitDutyOf(sim, e) & roles) !== 0;
              unitHitAt = { x: e.x, y: e.y };
            }
          }
          // A harvester that keeps finding no ore (seek -> waiting, empty) is stalled: walled in by its
          // own buildings, or the ore it can reach is used up.
          if (e.cargoCapacity > 0 && e.order === 'harvest' && e.cargo === 0 && (e.harvestState === 'waiting' || e.harvestState === 'seek')) {
            const since = this.harvesterIdleSince.get(e.id);
            if (since === undefined) this.harvesterIdleSince.set(e.id, st.tick);
            else if (since >= 0 && st.tick - since >= HARVESTER_IDLE_TICKS) {
              this.harvesterIdleSince.set(e.id, -1);
              this.alert('harvester_idle', c.x, c.y, nowMs, 'Harvester idle: no ore it can reach. Sell a building walling it in, or expand to fresh ore');
            }
          } else if (e.cargoCapacity > 0) this.harvesterIdleSince.delete(e.id);
          const prevU = this.units.get(e.id);
          if (!first && prevU && prevU.harvestState !== 'unloading' && e.harvestState === 'unloading') {
            fx.push(() => this.playAt('harvester_unload', e.x, e.y));
          }
          if (!first && prevU && prevU.ownerId === e.ownerId && e.rank > prevU.rank) {
            const rankName = VETERANCY_RANKS[e.rank]?.name;
            const name = sim.getUnitDef(e)?.name ?? 'Unit';
            // A war has news enough: only a unit of his own chair is worth it.
            if (!sim.config.theatre || (unitDutyOf(sim, e) & roles) !== 0) this.alert('unit_promoted', e.x, e.y, nowMs, rankName ? `${name} promoted to ${rankName}` : undefined);
            this.fxSink?.promoted?.(e.id);
          }
        }
      } else {
        const audible = mine || allied(e.ownerId) || this.structureVisible(e, vis, W, H);
        const prevS = this.structures.get(e.id);
        const name = mine && crisisView ? nameOf(crisisView, e) : undefined;
        structures.set(e.id, { ownerId: e.ownerId, name, typeId: e.typeId, complete: e.complete, cx: c.x, cy: c.y, tileW: e.tileW, tileH: e.tileH, audible });
        if (audible) this.trackHit(e, seenHp, first);
        // Base defences (backlog F1) fire like units.
        if (!first && e.lastFireTick > prevTick && e.lastFireTargetId !== null) {
          if (audible) {
            this.heat += HEAT.shot;
            fx.push(() => this.defenceWeapon(e, c));
          }
          this.shotFx(e);
        }
        if (!mine && me && e.ownerId !== NEUTRAL_OWNER_ID && allied(e.ownerId) && !allyHit.has(e.ownerId)) {
          const before = this.hp.get(e.id);
          if (before !== undefined && e.hp < before) allyHit.set(e.ownerId, { x: c.x, y: c.y });
        }
        if (mine) {
          ownStructures.push({ x: c.x, y: c.y });
          // An own defence opened fire: the threat is real now, even if it came into view one unit at a time.
          if (!first && e.lastFireTick > prevTick && e.lastFireTargetId !== null && !defenceFiredAt) {
            const t = sim.getEntity(e.lastFireTargetId);
            defenceFiredAt = t ? { x: t.x, y: t.y } : { x: c.x, y: c.y };
          }
          // In the 3D world a workshop is heard beside it, not all over the theatre.
          if (e.repairing && audio.isNear(e.x / SUBTILES_PER_TILE, e.y / SUBTILES_PER_TILE, REPAIR_HEARD)) repairing = true;
          const before = this.hp.get(e.id);
          if (before !== undefined && e.hp < before) {
            ownStructureHit = true;
            baseLoss += before - e.hp;
            const own = kept?.has(e.typeId) === true;
            // The banner points at a base of his own before any other.
            if (own || !ownChairHit) {
              hitAt = { x: c.x, y: c.y };
              hitName = name ?? null;
            }
            ownChairHit ||= own;
            if (me && me.techTree.superweapon.requiresStructure === e.typeId) {
              superSiteHit = `${sim.getStructureDef(e)?.name ?? 'Superweapon site'} under attack`;
              superSiteAt = hitAt;
            }
          }
          if (!first && !prevS && !e.complete) {
            fx.push(() => {
              this.playAt('construction_place', c.x, c.y);
              audio.say('building');
            });
          }
          if (!first && prevS && !prevS.complete && e.complete) {
            const name = sim.getStructureDef(e)?.name;
            this.alert('structure_online', c.x, c.y, nowMs, name ? `${name} online` : undefined);
            this.fxSink?.completed?.(c.x, c.y, e.tileW, e.tileH);
          }
          if (!first && prevS && prevS.ownerId !== e.ownerId) fx.push(() => (byTreaty(e) ? audio.playUi('ui_notify') : audio.say('structure_captured')));
        } else if (!first && me && prevS?.ownerId === me.id) {
          if (byTreaty(e)) fx.push(() => audio.playUi('ui_alliance_broken'));
          else if (!me.defeated) {
            const taker = sim.findPlayer(e.ownerId);
            this.alert('structure_taken', c.x, c.y, nowMs, `${sim.getStructureDef(e)?.name ?? 'Building'} captured by ${taker ? nationCalled(named(st.players), taker.id) : 'the enemy'}`);
          }
        }
        // A hostile superweapon structure the local player can see.
        if (me && !allied(e.ownerId) && e.complete && audible && !this.announcedSites.has(e.id)) {
          const owner = sim.findPlayer(e.ownerId);
          if (owner && owner.techTree.superweapon.requiresStructure === e.typeId) {
            this.announcedSites.add(e.id);
            this.announcedOwners.add(e.ownerId);
            if (!first) this.alert('enemy_superweapon', c.x, c.y, nowMs);
          }
        }
      }
      if (mine || (e.kind === 'structure' && me && e.ownerId !== NEUTRAL_OWNER_ID && allied(e.ownerId))) hp.set(e.id, e.hp);
    }

    // Playtest 10: an unseen enemy site charged and fired with no warning. As in the classics, a hostile
    // superweapon that starts charging (its owner has a finished site) is announced at once, seen or
    // not; the place is only known once the site is seen (then the alert above carries it).
    if (me) {
      for (const p of st.players) {
        if (p.defeated || allied(p.id) || !(p.superweaponCharge > 0 || p.superweaponReady) || this.announcedOwners.has(p.id)) continue;
        this.announcedOwners.add(p.id);
        if (first) continue;
        const text = `${nationCalled(named(st.players), p.id)} ${p.techTree.superweapon.name} detected`;
        this.alert('enemy_superweapon', null, null, nowMs, text);
      }
    }

    // --- superweapon strikes resolved this update (their kills are reported below) ---------------
    // Strike damage lands on the event's own tick, so its kills vanish in this same diff.
    const strikes: StrikeTally[] = [];
    if (!first && me) {
      for (const ev of sim.getPowerEvents(prevTick + 1)) {
        const owner = sim.findPlayer(ev.ownerId);
        if (!owner || ev.kind !== 'strike' || owner.techTree.superweapon.id !== ev.powerId) continue;
        const friendly = allied(ev.ownerId);
        const name = owner.techTree.superweapon.name;
        const by = ev.ownerId === me.id ? name : friendly ? `Allied ${name}` : `${nationCalled(named(st.players), owner.id)} ${name}`;
        strikes.push({
          x: ev.x * SUBTILES_PER_TILE + SUBTILES_PER_TILE / 2,
          y: ev.y * SUBTILES_PER_TILE + SUBTILES_PER_TILE / 2,
          r: ev.radiusTiles * SUBTILES_PER_TILE,
          friendly,
          by,
          structures: new Map(),
          units: 0,
        });
      }
    }
    /** The strike whose area holds a kill at (x, y) (half-extent `half` subtiles), counted for this report. */
    const strikeAt = (x: number, y: number, half: number, ownerId: PlayerId): StrikeTally | undefined => {
      if (!strikes.length || !me) return undefined;
      return strikes.find((z) => {
        // Own strikes report hostile kills; hostile strikes report the local nation's losses.
        if (z.friendly ? allied(ownerId) || ownerId === NEUTRAL_OWNER_ID : ownerId !== me.id) return false;
        const reach = z.r + half;
        return (x - z.x) ** 2 + (y - z.y) ** 2 <= reach * reach;
      });
    };

    // --- events on the map --------------------------------------------------
    const eventNews = first ? [] : sim.getMapEventNews(prevTick);
    for (const n of eventNews) {
      const line = me && !me.defeated ? mapEventLine(n, me.id, (id) => whoIs(named(st.players), id)) : null;
      if (!line) continue;
      const [x, y] = [(n.x + 0.5) * SUBTILES_PER_TILE, (n.y + 0.5) * SUBTILES_PER_TILE];
      this.alert(line.call ? 'event_prize' : 'event_news', x, y, nowMs, line.text);
      if (n.playerId === me!.id && n.credits > 0) this.fxSink?.income?.(x, y, n.credits);
    }

    // --- a long war (MatchConfig.finalRules) ---------------------------------
    const { fromTick } = FINAL_RULES.longWar;
    if (!first && sim.config.finalRules === true && prevTick < fromTick && st.tick >= fromTick && me && !me.defeated) {
      this.alert('event_news', me.spawn.x * SUBTILES_PER_TILE, me.spawn.y * SUBTILES_PER_TILE, nowMs, LONG_WAR_TEXT);
    }

    // --- destroyed / sold -------------------------------------------------
    if (!first) {
      const lostGrowth = new Map<PlayerId, { units: number; structures: number }>();
      for (const p of st.players) {
        const prev = this.players.get(p.id);
        lostGrowth.set(p.id, {
          units: prev ? p.unitsLost - prev.unitsLost : 0,
          structures: prev ? p.structuresLost - prev.structuresLost : 0,
        });
      }
      const vanishedS = new Map<PlayerId, SeenStructure[]>();
      for (const [id, s] of this.structures) {
        if (structures.has(id)) continue;
        const list = vanishedS.get(s.ownerId) ?? [];
        list.push(s);
        vanishedS.set(s.ownerId, list);
      }
      // Hostile buildings this nation destroyed since the last frame: only those are credited to it (in
      // a free-for-all another enemy's kill is not the local player's win).
      const prevMeKills = me ? this.players.get(me.id)?.structuresKilled : undefined;
      let myKills = me && prevMeKills !== undefined ? Math.max(0, me.structuresKilled - prevMeKills) : 0;
      for (const [owner, list] of vanishedS) {
        const destroyed = Math.max(0, Math.min(list.length, lostGrowth.get(owner)?.structures ?? 0));
        list.forEach((s, i) => {
          if (i < destroyed) {
            if (me && owner === me.id) {
              const name = s.name ?? me.techTree.structures[s.typeId]?.name;
              this.alert('structure_lost', s.cx, s.cy, nowMs, name ? `${name} lost` : undefined);
            } else if (me && s.audible && myKills > 0 && owner !== NEUTRAL_OWNER_ID && !allied(owner)) {
              myKills--;
              const name = sim.findPlayer(owner)?.techTree.structures[s.typeId]?.name;
              this.alert('enemy_structure_destroyed', s.cx, s.cy, nowMs, name ? `Enemy ${name} destroyed` : undefined);
            }
            if (s.audible) {
              this.heat += HEAT.structureLost;
              const z = strikeAt(s.cx, s.cy, (Math.max(s.tileW, s.tileH) * SUBTILES_PER_TILE) / 2, owner);
              if (z) {
                const name = sim.findPlayer(owner)?.techTree.structures[s.typeId]?.name ?? 'Structure';
                z.structures.set(name, (z.structures.get(name) ?? 0) + 1);
              }
              this.fxSink?.destroyed(s.cx, s.cy, 'large', s.tileW, s.tileH, false, 0, owner);
              fx.push(() => {
                this.playAt('building_collapse', s.cx, s.cy);
                this.blastAt('explosion_large', s.cx, s.cy, 0.9);
              });
            }
          } else if (me && owner === me.id && i === destroyed) {
            fx.push(() => audio.playSfx('sell'));
          }
        });
      }
      // Units: vanished (not boarded: boarded units keep existing with transportId set) and counted lost.
      const unitBudget = new Map<PlayerId, number>();
      for (const [owner, g] of lostGrowth) unitBudget.set(owner, g.units);
      // Convoy trucks belong to nobody: those shot are in the news, the others drove off the map.
      unitBudget.set(NEUTRAL_OWNER_ID, eventNews.filter((n) => n.kind === 'convoy' && n.what === 'taken').length);
      for (const [id, u] of this.units) {
        if (units.has(id)) continue;
        const left = unitBudget.get(u.ownerId) ?? 0;
        if (left <= 0) continue;
        unitBudget.set(u.ownerId, left - 1);
        const ent = sim.getEntity(id);
        const boarded = !!ent && ent.transportId !== null;
        // A defeated nation's units are removed with it (surrender, abandonment): no 'units lost · go
        // there' chip over the DEFEAT banner (playtest 9).
        if (me && u.ownerId === me.id && !boarded && !me.defeated) {
          if (u.harvester) {
            // The last one (none left, aboard or not): income has stopped until a new one is trained.
            const left = ownEntities(sim, me.id).some((e) => e.kind === 'unit' && e.hp > 0 && e.cargoCapacity > 0);
            this.alert('harvester_lost', u.x, u.y, nowMs, left ? undefined : 'Harvester lost: income stopped');
          } else if (u.dear) this.alert('unit_lost', u.x, u.y, nowMs, sim.config.theatre && u.name ? `${u.name} lost` : undefined);
        }
        if (u.audible && !boarded) {
          this.heat += HEAT.unitLost;
          const z = strikeAt(u.x, u.y, SUBTILES_PER_TILE / 2, u.ownerId);
          if (z) z.units++;
          this.fxSink?.destroyed(u.x, u.y, 'small', 1, 1, u.air, u.up);
          fx.push(() => this.blastAt('explosion_small', u.x, u.y, 0.55, u.up, 1.1));
        }
      }
    }

    for (const z of strikes) {
      const report = strikeReportText(z);
      if (report) this.fxSink?.strikeReport?.(report);
    }

    // --- power events (support powers and superweapons) -------------------
    if (!first) {
      for (const ev of sim.getPowerEvents(prevTick + 1)) {
        const owner = sim.findPlayer(ev.ownerId);
        const isSuper = !!owner && owner.techTree.superweapon.id === ev.powerId;
        const sx = ev.x * SUBTILES_PER_TILE + SUBTILES_PER_TILE / 2;
        const sy = ev.y * SUBTILES_PER_TILE + SUBTILES_PER_TILE / 2;
        const friendly = allied(ev.ownerId);
        const seen = friendly || tileVisible(sx, sy);
        const local = !!me && ev.ownerId === me.id;
        const own = callOf(owner?.techTree, ev.powerId);
        if (isSuper) {
          this.superweaponAtMs = nowMs;
          fx.push(() => audio.playSfx('superweapon_launch'));
          if (!friendly) {
            this.sirenUntilMs = nowMs + SIREN_MS;
            const sw = owner.techTree.superweapon;
            this.alert('enemy_superweapon_fired', sx, sy, nowMs, `${nationCalled(named(st.players), owner.id)} ${sw.name} launched`);
          }
          // The damage lands on this tick (with its death blasts): the boom plays now, not 2.4 s later
          // over empty ground (polish loop 47).
          const storm = audio.placed && isDust(owner);
          if (own) fx.push(() => this.call(own, sx, sy, true));
          else if (ev.kind === 'strike' || (ev.kind === 'damage_over_time' && !storm)) {
            fx.push(() => this.blastAt('impact_heavy', sx, sy, 1, 0, 1, ev.kind === 'strike' ? STRIKE_WARNING_S : 0));
          }
          if (ev.kind === 'spawn' && local) fx.push(() => audio.say('reinforcements'));
          continue;
        }
        if (own) {
          if (seen) fx.push(() => this.call(own, sx, sy, false));
          if (ev.kind === 'spawn' && local) this.later(STRIKE_DELAY_MS, () => audio.say('reinforcements'));
        } else if (ev.kind === 'strike') {
          if (seen) {
            fx.push(() => {
              this.playAt('jet_pass', sx, sy, PLANES_UP);
              this.blastAt('explosion_large', sx, sy, 0.8);
            });
          }
        } else if (ev.kind === 'spawn') {
          if (seen) fx.push(() => this.playAt('jet_pass', sx, sy, PLANES_UP));
          if (local) this.later(STRIKE_DELAY_MS, () => audio.say('reinforcements'));
        }
      }
    }

    // A dust storm blows for as long as it lasts, where it can be seen.
    for (const z of sim.getPowerZones()) {
      const owner = sim.findPlayer(z.ownerId);
      const look = callOf(owner?.techTree, z.powerId)?.look;
      if (look?.kind === 'wave') {
        const lasts = z.superweaponTicks ?? 0;
        const start = z.untilTick - lasts;
        if (!allied(z.ownerId) && !tileVisible((z.x + 0.5) * SUBTILES_PER_TILE, (z.y + 0.5) * SUBTILES_PER_TILE)) continue;
        // Their engines never stop while they last: one is falling, the next is already on its way.
        audio.holdInWorld(`wave ${z.ownerId}`, 'drone_engine', z.x + 0.5, z.y + 0.5, WAVE.up, { level: WAVE.level * Math.min(1, (z.untilTick - st.tick) / WAVE.fallTicks), rate: WAVE.rate });
        waveFalls(look, lasts).forEach((at, i) => {
          if (start + at <= prevTick || start + at > st.tick) return;
          const [ox, oy] = waveSpot(i);
          fx.push(() => this.blastAt('explosion_large', (z.x + 0.5 + ox * z.radiusTiles) * SUBTILES_PER_TILE, (z.y + 0.5 + oy * z.radiusTiles) * SUBTILES_PER_TILE, 0.7, 0, 0.85));
        });
        continue;
      }
      if (!isDust(owner) || owner?.techTree.superweapon.id !== z.powerId) continue;
      const [sx, sy] = [(z.x + 0.5) * SUBTILES_PER_TILE, (z.y + 0.5) * SUBTILES_PER_TILE];
      const age = (z.superweaponTicks ?? 0) - (z.untilTick - st.tick);
      const swell = Math.max(0, Math.min(1, age / DUST.riseTicks, (z.untilTick - st.tick) / DUST.fallTicks));
      if (allied(z.ownerId) || tileVisible(sx, sy)) audio.holdInWorld(`storm ${z.ownerId}`, 'wind_open', z.x + 0.5, z.y + 0.5, 1, { level: DUST.level * swell, rate: DUST.rate });
    }

    // --- players ------------------------------------------------------------
    const prevMe = me ? this.players.get(me.id) : undefined;
    if (!first && me && prevMe) {
      if (me.credits > prevMe.credits) fx.push(() => audio.playSfx('money_tick'));
      if (me.radarOnline && !prevMe.radarOnline) fx.push(() => audio.playSfx('radar_online'));
      if (me.lowPower && !prevMe.lowPower) {
        this.alert('low_power', null, null, nowMs);
      }
      if (me.unitsProduced > prevMe.unitsProduced) {
        let n = me.unitsProduced - prevMe.unitsProduced;
        // Name the unit when one is ready: a new own unit this tick (not one leaving a transport).
        let name: string | undefined;
        let at: { x: number; y: number } | null = null;
        // In a World Crisis each chair hears only of what it commands.
        const crisis = !!sim.config.theatre;
        if (n === 1 || crisis) {
          let mine = 0;
          for (const [id, u] of units) {
            if (u.ownerId !== me.id || this.units.has(id)) continue;
            const ent = sim.getEntity(id);
            if (!ent || (crisis && !(unitDutyOf(sim, ent) & roles))) continue;
            mine++;
            name = sim.getUnitDef(ent)?.name;
            at = { x: u.x, y: u.y };
            if (!crisis) break;
          }
          if (crisis) n = Math.min(n, mine);
        }
        if (n > 0) {
          const one = n === 1 ? at : null;
          this.alert('unit_ready', one?.x ?? null, one?.y ?? null, nowMs, n === 1 && name ? `${name} ready` : undefined, n);
        }
      }
      if (me.superweaponReady && !prevMe.superweaponReady) this.alert('superweapon_ready', null, null, nowMs);
      // Support powers only: the superweapon has its own voice line.
      if (!me.defeated && me.powerCooldowns.some((left, i) => left === 0 && prevMe.powerCooldowns[i] > 0)) fx.push(() => audio.playUi('ui_power_ready'));
      // A nation beside us that was not before. Not a change of our own allianceId: that is the lowest
      // member index, so it stays put when nation 0 gains an ally and moves when a lead leaves.
      const joined = st.players.some((p) => {
        const was = this.players.get(p.id);
        return p.id !== me.id && !!was && p.allianceId === me.allianceId && was.allianceId !== prevMe.allianceId;
      });
      if (joined) fx.push(() => audio.say('alliance_formed'));
      // The leave took effect (the 'ally_leaving' voice marks the notice before it). Membership, not
      // allianceId, for the same reason as above.
      const parted = st.players.some((p) => {
        const was = this.players.get(p.id);
        return p.id !== me.id && !!was && was.allianceId === prevMe.allianceId && p.allianceId !== me.allianceId;
      });
      if (parted && !me.defeated) fx.push(() => audio.playUi('ui_alliance_broken'));
    }
    if (!first && me) {
      for (const p of st.players) {
        if (p.id === me.id) continue;
        const prev = this.players.get(p.id);
        if (!prev) continue;
        if (p.leaveAtTick >= 0 && prev.leaveAtTick < 0 && prev.allianceId === me.allianceId) fx.push(() => audio.say('ally_leaving'));
        // Playtest 5: an ally's base fell with no word. Warn while it is hit, and say when it falls.
        const name = nationCalled(named(st.players), p.id);
        if (p.defeated && !prev.defeated && !me.defeated) {
          if (prev.allianceId === me.allianceId) this.alert('ally_defeated', p.spawn.x * SUBTILES_PER_TILE, p.spawn.y * SUBTILES_PER_TILE, nowMs, `Ally ${name} defeated`);
          else this.alert('enemy_defeated', null, null, nowMs, `${name} defeated`);
        }
        const hitAtAlly = allyHit.get(p.id);
        if (hitAtAlly && !p.defeated && nowMs - (this.allyAttackAtMs.get(p.id) ?? -Infinity) >= ALLY_ATTACK_THROTTLE_MS) {
          this.allyAttackAtMs.set(p.id, nowMs);
          this.alert('ally_attack', hitAtAlly.x, hitAtAlly.y, nowMs, `Ally ${name} under attack`, 1, !!sim.config.theatre);
        }
        if (p.superweaponReady === false && prev.superweaponReady && !allied(p.id)) {
          // Hostile superweapon spent (fired): the PowerEvent path above also covers it when it resolves.
          this.superweaponAtMs = nowMs;
        }
      }
      // New alliance proposal addressed to the local nation.
      const n = st.players.length;
      const pe = st.proposalExpiry;
      for (let from = 0; from < n; from++) {
        if (from === me.index) continue;
        const v = pe[from * n + me.index];
        const before = this.proposals ? this.proposals[from * n + me.index] : 0;
        if (v > st.tick && v !== before) {
          this.alert('alliance_proposal', null, null, nowMs);
        }
      }
    }
    this.proposals = Int32Array.from(st.proposalExpiry);

    // Production stalled for lack of credits.
    if (me) {
      const stalled = sim.getProductionQueues(me.id).some((q) => q.waitingForFunds);
      if (!first && stalled && !this.stalled) {
        this.alert('production_stalled', null, null, nowMs);
      }
      this.stalled = stalled;
    }

    // Seat roles (shared command of a nation): announce the local seat's roles.
    const seat = st.seats.find((s) => s.id === this.localSeatId);
    if (seat && !seat.implicit && st.seats.filter((s) => s.nationIndex === seat.nationIndex).length > 1) {
      if (seat.roles !== this.seatRoles && seat.roles !== 0) fx.push(() => audio.say('role_assigned'));
      this.seatRoles = seat.roles;
    }

    // Under attack.
    if (!first && ownStructureHit) {
      this.attackedAtMs = nowMs;
      // The superweapon site is named (and the alert points at it) so Space jumps to it in time.
      const at = superSiteAt ?? hitAt;
      if (this.raises(nowMs, baseLoss, ownChairHit)) {
        this.alert('base_attack', at?.x ?? null, at?.y ?? null, nowMs, superSiteHit ?? (hitName ? `${hitName} under attack` : undefined));
      }
    }
    // Early warning: a hostile force closing on the base, before anything is hit.
    const r = THREAT_RADIUS_TILES * SUBTILES_PER_TILE;
    let threat = 0;
    let threatAt: { x: number; y: number } | null = null;
    for (const h of hostiles) {
      if (!ownStructures.some((o) => (h.x - o.x) ** 2 + (h.y - o.y) ** 2 <= r * r)) continue;
      threat++;
      threatAt ??= h;
    }
    const major = this.majorAttack(hostiles, ownStructures);
    if (major) {
      if (!first && nowMs - this.majorAtMs >= MAJOR_QUIET_MS) {
        // It says all that 'enemy_sighted' would.
        this.sightedAtMs = nowMs;
        this.sirenUntilMs = nowMs + SIREN_MS;
        this.alert('major_attack', major.x, major.y, nowMs, major.text);
      }
      this.majorAtMs = nowMs;
    }
    // Raised when a force closes in, or (playtest 4) as soon as an own defence opens fire: the alert
    // came seconds after the turrets were already shooting when the attackers arrived one at a time.
    const closing = this.threatCount < THREAT_MIN_UNITS && threat >= THREAT_MIN_UNITS;
    if (!first && (closing || defenceFiredAt) && nowMs - this.sightedAtMs >= SIGHTED_THROTTLE_MS) {
      this.sightedAtMs = nowMs;
      const at = closing ? threatAt : (defenceFiredAt ?? threatAt);
      this.alert('enemy_sighted', at?.x ?? null, at?.y ?? null, nowMs, undefined, 1, !this.raises(nowMs, 0, false));
    }
    this.threatCount = threat;
    // Own combat units taking fire away from the base (the first hit after a quiet spell).
    if (!first && unitHitAt) {
      if (nowMs - this.unitHitAtMs >= UNITS_HIT_QUIET_MS) {
        this.alert('units_attack', unitHitAt.x, unitHitAt.y, nowMs, undefined, 1, ownStructureHit || !this.raises(nowMs, 0, ownChairUnitHit));
      }
      this.unitHitAtMs = nowMs;
    }
    if (!first && ownUnitHit) this.heat += HEAT.hit;
    if (!first && harvesterHit) {
      this.alert('harvester_attack', harvesterAt?.x ?? null, harvesterAt?.y ?? null, nowMs);
    }

    this.wail(nowMs, ownStructures[0]);

    // Repair loop while any own structure is repairing.
    if (repairing && !this.ended) audio.startLoop('repair', 'repair', 0.45);
    else audio.stopLoop('repair');

    // End of match / local defeat.
    let endedNow = false;
    if (!this.ended && me) {
      const won = ((st.winnerMask >> me.index) & 1) === 1;
      if (st.phase === 'finished' || (me.defeated && !prevMe?.defeated && !first)) {
        this.ended = true;
        endedNow = true;
        audio.clearVoiceQueue();
        audio.stopAllLoops();
        const victory = st.phase === 'finished' && won;
        audio.playSting(victory ? 'victory_sting' : 'defeat_sting');
        audio.say(victory ? 'victory' : 'defeat');
      } else if (me.defeated && first) {
        this.ended = true;
      }
    }

    // Battle music rises with the fighting in sight, and stays tense while the base is under fire or a superweapon is live.
    this.heat = Math.min(1, this.heat) * Math.exp(-Math.max(1, st.tick - prevTick) / HEAT.fadeTicks);
    const tense = nowMs - this.attackedAtMs < INTENSITY_HOLD_MS || !!me?.superweaponReady || nowMs - this.superweaponAtMs < 2 * INTENSITY_HOLD_MS;
    audio.setBattleHeat(tense ? Math.max(HEAT.tense, this.heat) : this.heat);

    // Commit.
    this.units = units;
    for (const id of [...this.harvesterIdleSince.keys()]) if (!units.has(id)) this.harvesterIdleSince.delete(id);
    this.structures = structures;
    this.hp = hp;
    this.seenHp = seenHp;
    for (const p of st.players) this.players.set(p.id, snapPlayer(p));
    // The end-of-match tick plays only the sting and the result line.
    const cues = this.cues.splice(0);
    if (endedNow) return;
    for (const f of fx) f();
    for (const { ui, sfx, say } of cues) {
      if (ui) audio.playUi(ui);
      if (sfx) audio.playSfx(sfx);
      if (say) audio.say(say);
    }
  }

  /** The large force in sight that closes on the base: where it is and what to say of it. Null without one. */
  private majorAttack(hostiles: readonly { x: number; y: number; ownerId: PlayerId }[], base: readonly { x: number; y: number }[]): { x: number; y: number; text: string } | null {
    if (hostiles.length < MAJOR_MIN_UNITS || !base.length) return null;
    const r = MAJOR_RADIUS_TILES * SUBTILES_PER_TILE;
    const starts = new Map(this.sim.state.players.map((p) => [p.id, p.spawn]));
    let [n, x, y, bx, by] = [0, 0, 0, 0, 0];
    const owners = new Set<PlayerId>();
    for (const h of hostiles) {
      let near = Infinity;
      let gate = base[0];
      for (const o of base) {
        const d = Math.hypot(h.x - o.x, h.y - o.y);
        if (d < near) [near, gate] = [d, o];
      }
      const start = starts.get(h.ownerId);
      if (near > r || (start && Math.hypot(h.x - start.x * SUBTILES_PER_TILE, h.y - start.y * SUBTILES_PER_TILE) < near)) continue;
      n++;
      x += h.x;
      y += h.y;
      bx += gate.x;
      by += gate.y;
      owners.add(h.ownerId);
    }
    if (n < MAJOR_MIN_UNITS) return null;
    const [only] = owners;
    const nation = owners.size === 1 ? this.sim.findPlayer(only) : undefined;
    return { x: x / n, y: y / n, text: `${nation ? `${nationCalled(named(this.sim.state.players), nation.id)}: major` : 'Major'} attack from the ${compassName(x - bx, y - by)}` };
  }

  private structureVisible(e: Entity, vis: Uint8Array, W: number, H: number): boolean {
    const tx = Math.floor(e.x / SUBTILES_PER_TILE);
    const ty = Math.floor(e.y / SUBTILES_PER_TILE);
    for (let y = ty; y < ty + e.tileH; y++) {
      for (let x = tx; x < tx + e.tileW; x++) {
        if (x >= 0 && y >= 0 && x < W && y < H && vis[y * W + x] === Visibility.Visible) return true;
      }
    }
    return false;
  }

  /** A base defence's shot: machine gun for small arms, rocket for missiles. */
  private defenceWeapon(e: Entity, c: { x: number; y: number }): void {
    const w = this.sim.getStructureDef(e)?.weapon;
    if (!w) return;
    const own = batteryOf(this.sim.findPlayer(e.ownerId)?.techTree, e.typeId);
    if (own) return this.report(own, c.x, c.y, 0);
    this.playAt(w.warhead === 'small_arms' ? 'weapon_vehicle_mg' : 'weapon_rocket', c.x, c.y);
  }

  /** The class of what it fired at. What that shot destroyed is gone from the simulation, so it is asked of the last tick. */
  private firedAtClass(e: Entity): DamageClass | null {
    if (e.lastFireTargetId === null) return null;
    const target = this.sim.getEntity(e.lastFireTargetId);
    return target ? damageClassOf(this.sim, target) : (this.units.get(e.lastFireTargetId)?.armour ?? (this.structures.has(e.lastFireTargetId) ? 'structure' : null));
  }

  /** Weapon report for a unit that fired this tick. */
  private weapon(e: Entity, at: DamageClass | null): void {
    const def = this.sim.getUnitDef(e);
    const w = def?.weapon;
    if (!def || !w) return;
    const target = e.lastFireTargetId === null ? undefined : this.sim.getEntity(e.lastFireTargetId);
    const fired = firedOf(this.sim, e, at);
    // A drone let go: the scream that follows is its own (audio/running.ts).
    if (w.sends) this.playAt('thunk', e.x, e.y, 0, { gain: 0.5, rate: 1.5 });
    if (!fired) return;
    if (fired.heard) this.report(fired.heard, e.x, e.y, this.upOf(e));
    // Splash weapons: impact at the target (in 3D, game3d/soundstage.ts plays every impact as its shell lands).
    if (w.splashTiles >= 1 && !this.audio.placed) {
      const c = target ? entityCenter(target) : e.lastFireAim;
      if (c) {
        this.later(IMPACT_DELAY_MS, () => this.playAt('explosion_small', c.x, c.y, 0, { gain: 0.8 }));
      }
    }
  }
}
