/**
 * GameController: owns the Simulation + LockstepLoop for one match, the camera, input,
 * selection and placement state, and drives rendering with requestAnimationFrame.
 *
 * None of this lives in React state (CLAUDE.md rule 2). React only receives the
 * throttled HudSnapshot (buildHudSnapshot, polled every 250 ms by the HUD) and calls the
 * small command API below (startPlacement, queueUnit, deploySelected, ...).
 *
 * Identity: `localSeatId` is this client's seat (the id the relay stamps on its commands; the
 * LockstepLoop, SkirmishHost and the controller cache key use it). `localNationId` is the nation
 * that seat commands: every ownership check, fog, the minimap, FogMemory and RenderInput use it.
 * Without explicit seats (skirmish, legacy rooms) both are the same id.
 *
 * Lifecycle: one controller per (matchId, seat), cached at module level so React
 * Strict Mode's mount/unmount/mount in development does not create a second Simulation
 * (which would lose already-drained ticks). retain()/release() reference-count mounts;
 * when the last mount is released and nothing re-mounts within a macrotask, the
 * controller is disposed and the player leaves the match (LEAVE_ROOM) so other players
 * are no longer held up waiting for this client's submissions.
 */

import { iconOf, ownCard, type OwnCard } from '@/app/arsenal';
import type { UnitDefinition, WeaponDefinition } from '@/config/units';
import { mayHit } from '@/config/reach';
import { actsLike, matchupWords, rangeWords } from '@/config/weaponWords';
import { strokeDashed } from './dashedRoute';
import { damageClassOf, firedOf } from './fired';
import { COUNTER_HINT, attackEffect, hunters, weakText, type AttackEffect } from './matchup';
import { reducedMotionNow } from '@/app/shell/motion';
import { describePassive, type ResolvedStructure } from '@/config/countries';
import {
  Terrain,
  SkirmishHost,
  type SkirmishBot,
  ABANDON_GRACE,
  LockstepLoop,
  SKIRMISH_SPEEDS_PCT,
  MAX_BUILD_COUNT,
  MAX_QUEUED_PER_SEAT,
  MAX_UNITS_PER_COMMAND,
  MCV_UNIT_ID,
  NEUTRAL_OWNER_ID,
  SUBTILES_PER_TILE,
  Simulation,
  entityCenter,
  isTerrainNavigable,
  isTerrainPassable,
  lerpPosition,
  CREDITS_PER_ORE,
  SELL_INTERVAL,
  type Entity,
  type PlayerState,
  type LocalCommand,
  type LockstepTransport,
  airliftRefusal,
  type MapEvent,
  isTilePassable,
} from '@/engine';
import { AIRLIFT } from '@/config/supportPowers';
import { WORLD_MAP_ID } from '@/config/maps/catalog';
import { CLIMB_MS, FINALE_MS, Finale } from './finale';
import { StrikeView } from './strikeView';
import { FrameLimit, frameRate } from './frameLimit';
import { HighlightLog, type Highlights } from './highlights';
import { VictoryBanner } from './victoryBanner';
import { defeatCopy, finishedCopy, matchStatsRows, type MatchStatsRow, type ResultsCopy } from './results';
import { getRelay, loadRejoin, PING_TTL_MS, type MapPingEntry, type RelayStatus } from '@/lib/relayClient';
import { loadProfile, saveProfile } from '@/lib/profile';
import { finishedCount, loadHistory, NEWCOMER_MATCHES } from '@/lib/history';
import { relationColours, relationColoursOn } from '@/lib/relationColours';
import {
  MAX_REPORTED_EVENTS,
  STATE_HASH_PARTS,
  STOP_WAITING_AFTER_MS,
  CATCH_UP_STOP_WAITING_AFTER_MS,
  TICK_RATE_HZ,
  type AIDifficultyId, isAIDifficultyId,
  nationOfSeat,
  type DesyncMsg,
  type DiplomacyMode,
  type EntityId,
  type GameCommand,
  type MatchConfig,
  type MatchOutcome,
  type PlayerId,
  type TilePos,
  type MapMark,
  type RemovedBy,
} from '@/shared/types';
import {
  diplomacyEvents,
  leaveReason,
  nationRows,
  takeDiplomacySnapshot,
  type DiplomacyEvent,
  type DiplomacyNationRow,
  type DiplomacySnapshot,
  SUGGESTION_PREFIX,
  pendingOffers,
} from './diplomacy';
import { ROLE_KEY_BITS, claimableRoles, isRoleKey, spendEntries, teammateRows, type ClaimableRole, type RoleKey, type SpendEntry, type TeammateRow } from './staff';
import { hpCondition, slotColor } from './colors';
import { displaySlot } from '@/app/components/slotColors';
import { CatchUpFeed, FeedReporter } from './feedReporter';
import { crossingsOf, drawCrossingNames, drawMinimapCrossings } from './crossingNames';
import { EVENT_COLOR, EVENT_RGB, currentMapEvent, drawMapEvents, eventTile } from './mapEventMarks';
import { MAP_EVENTS } from '@/config/mapEvents';
import { FogMemory } from './fogMemory';
import { nextStallBanner, parkedSeatForfeits, tellsSlowLine, type ParkedSeat, type StallBanner } from './waitingNotice';
import { RELATION_COLORS, RELATION_MARKS, leavingSecondsLeft, relationOf, rightClickOrder, seesAsOwn, type Relation } from './relations';
import { VETERANCY_RANKS, describeRank } from '@/config/veterancy';
import { HARVESTER_IDLE_TICKS, MatchAudio, alertPluralText, type AlertTone, type MatchAlert } from './matchAudio';
import { followFocus } from './armyMarch';
import { armyMix, marches, type ArmyMix } from './armyAdvice';
import { SideParty, partyFor, sideAim, type SideAim } from './sideAim';
import { attackPower, type AttackPower } from './attackPower';
import { leadUnitOf, type LeadUnit } from '@/config/leadUnits';
import { Assault, assaultText } from './assault';
import { getAudio } from '@/app/audio/engine';
import { getAudioSettings, toggleMasterMute } from '@/app/audio/settings';
import { claimMuteKey, letterKey } from '@/app/audio/muteKey';
import { isTextEntry } from '@/app/audio/textEntry';
import { drawnAt, flatUp, flightUp, type DrawnPlace } from '../game3d/drawnAt';
import { clampCamera, clearRect, focusOffset, gridToScreen, gridToWorld, homeCameraY, screenToGrid, screenToTile, screenToWorld, stretchY, worldToGrid, type Camera, type Insets, type Point } from './iso';
import type { BattleView } from '../game3d/BattleView';
import { LandingGround, canBeLifted, hasAirlift, planAirlift } from './airliftPlan';
import { drawDriveHud, drawPadCursor, drawRideMarker, driveBoxes, rideMarkerHalf, rideMarkerPlace } from './driveHud';
import { drawGoggles, drawLaunch } from './goggles';
import { NARROW_QUERY } from '../hud/hudLayout';
import { HudBoxes, type Box } from '../game3d/hudBoxes';
import { mapWord, meets, signAt } from './keepOut';
import { CTA, HOSTILE, PLATE, READY, WARN, setFont } from './hudInk';
import { damageNumbers } from './graphics';
import { SeatWatch } from './seatWatch';
import { UnitMarks } from './unitMarks';
import { TacMap } from './tacMap';
import { CrisisDesk, type Blow, type CrisisHud } from './theatre/desk';
import { batterySpot } from './theatre/nextStep';
import { reachLines } from './theatre/preview';
import { ReachLabel } from './reachLabel';
import { drawStepMark } from './stepMark';
import { TALK_TAP_PX, talkFar } from './talkMark';
import { MarkPlate } from './markPlate';
import { withoutLosses } from './theatre/toll';
import { heldChairs, purseOf, structureName } from './theatre/view';
import { WHEEL_PHRASES, pingName } from './theatre/words';
import { diaryOutdated, keepDiary, loadDiary } from '@/lib/battleDiary';
import { CHAIR_SHORT } from '@/lib/crisis';
import { CHAIR_GROUND, CHAIR_NAVY, CHAIR_SPECIAL } from '@/config/theatre';
import { QUICK_TEXT, type QuickId } from '@/shared/talk';
import { CHOICE_MS, FINGER_PX, ViewControl, type Landmark, type ViewKind } from './viewControl';
import { shortName, wayOf, type Way } from './seatWords';
import { TouchLessons, type TouchLesson } from './touchLessons';
import type { Course } from './selfDrive';
import type { RideOption } from './rideChoice';
import type { SquadOrder } from './squad';
import { cardUsable, cursorCard, deckCards, deckTabOf, deckTabOfProducer, missingStructure, moveCursor, nextDeckTab, type DeckTab } from './buildDeck';
import { DECK_PAD, PAD, curve, padHeld, padNow, type DeckPadAct, type PadReader } from './gamepad';
import { mapEventLine } from './mapEventText';
import { named, nationCalled, whoIs } from './whoIs';
import {
  dutiesOf,
  gateCommand,
  heldBy,
  mayCancelQueueItem,
  mayCommandUnit,
  mayPlaceStructure,
  mayQueueUnit,
  mayRepair,
  nationSeats,
  repairDuty,
  roleTitles,
  seatRoles,
  unitDutyOf,
} from './roleGate';
import { ROLE_MINING, ROLE_PREMIER, ROLE_PRESIDENT, roleSetOf, type RoleMask } from '@/shared/roles';
import { structureDuty, unitDuty } from '@/config/roles';
import { AI_DIFFICULTIES } from '@/config/ai';
import { mcvDeploySpot, nearestOreTrip, nearestValidSpot, refinerySpot, structureSpot, type RefinerySpotOpts, type SpotLean } from '@/engine/placementHint';
import { fightAt, fightNear, fightersOf, largestFight, ownFight, type Fighter } from './fightFrame';
import { tellBothSides, compassName, losingFight, superweaponDoes, withArticle, ENEMY_ARMY_SEEN_SECONDS, LOW_INCOME_PER_MIN, mostlyInfantry, alertShown, attackReadyUnits, collapseAlerts, shownStrength, unitStrength, strengthOf, enemyWornBy, WORN_SECONDS, ORE_LOW_SECONDS, attackCounterText, attackLostReason, type AttackKiller, type AttackUnderway, attackWipedText, byBuildOrder, mergeCombatAlerts, byProducerOrder, byUnitCost, noArmyText, pingEdgeArrow, pluralUnit, queuedToastText, spaceAlertTarget, spreadQueue, stackAlerts } from './hudText';
import {
  COMPLETE_FX_MS,
  INCOME_FX_MS,
  PROMOTE_FX_MS,
  HIT_FLASH_MS,
  MARKER_LIFETIME_MS,
  STRIKE_FX_MS,
  deathFxLifetime,
  shotFxLifetime,
  DRONE_FX_MS,
  type DroneFx,
  renderOverlay,
  unitOnScreen,
  hitUp,
  muzzleUp,
  dropRenderCaches,
  isEntityVisibleTo,
  lastFrameArtPending,
  minimapGrid,
  minimapLayout,
  minimapPoint,
  prewarmUnitArt,
  renderFrame,
  FULL_HEALTH,
  renderMinimap,
  renderMinimapOffline,
  type CompleteFx,
  type RenderInput,
  type DeathFx,
  type IncomeFx,
  type ShotFx,
  type StrikeFx,
  type Marker,
  type OrderHover,
  type PlacementGhost,
  type PowerGhost,
  type ToolHover,
  RALLY_FLAG_COLOR,
  structureScreenBox,
  structureHitAt,
} from './renderer';
import { dropRasterCache, rasterCacheLost } from './sprites';
import { derrickOrder, homeDerrick, nearestDerrickByWalk, type DerrickOrder } from './derrick';
import { FLING_WINDOW_MS, decayFling, flingVelocity, type TouchSample } from './touchCamera';
import { DroneWatch, answers, droneScene, droneTeams, dronesHud, forecastWords, isDroneTeam, readyTeams, targetFor, teamHint, type HudDrones } from './droneDesk';
import { DRONE_WORD_MS, drawDroneMarks, type DroneWord } from './droneMarks';
import { ownEntities } from './known';
import { OnTheWay, type QueueOrder } from './onTheWay';

/** End-of-match camera ease to the deciding spot. */
const FINISH_PAN_MS = 900;
/** Most weapon fx kept at once (the newest win). */
const SHOT_FX_CAP = 240;
/** For so long a second tap on a target sends what would be jammed. */
const JAM_ASK_MS = 8000;
/** Units this close to a building held for an operation's goal stay there as its guards. */
const GOAL_GUARD_TILES = 4;
/** A unit farther than this from a building under fire is no help to it; once called it has so long to get there before it is asked again. */
const DEFEND_FROM_TILES = 12;
/** From here on one that stands idle, with nothing to shoot at, is called too. */
const DEFEND_IDLE_TILES = 5;
const CALLED_HOME_TICKS = 25 * TICK_RATE_HZ;
/** A sent SELL that has not run after this many ticks (a dropped submission) stops blocking the structure. */
const SELL_PENDING_MAX_TICKS = 200;
/** Own orders whose outcome the build cards and the funds show. */
const SHOWN_WHEN_RUN: ReadonlySet<string> = new Set(['BUILD_UNIT', 'CANCEL_QUEUE_ITEM', 'BUILD_STRUCTURE', 'SELL']);
/** Tiles around each own refinery whose ore counts as the base field (HudSnapshot.baseOre). */
const BASE_ORE_RADIUS_TILES = 12;
/** A hide at least this long rebuilds the sprite canvases on return (phones evict GPU canvases). */
const LONG_HIDE_REBUILD_MS = 60_000;
/** Visible hostile forces within this many tiles of a suggested refinery mark it contested. */
const CONTESTED_HOSTILE_TILES = 12;
/** How often (ticks) the HUD re-checks whether a refinery fits near ore (HudSnapshot.refineryRoom). */
const REFINERY_ROOM_TICKS = 40;
/** A Field orders drive-and-deploy MCV that never started moving (path blocked) tries to deploy after this many ticks. */
const DRIVE_DEPLOY_START_TICKS = 40;
/** Longest the art cover waits for sprites (a slow or failed load then shows the placeholders). */
const ART_WAIT_MAX_MS = 4000;
/** A battle already further on than this (a reload) opens in the command view, without the descent. */
const OPENING_BEFORE_TICK = 400;

// ---------------------------------------------------------------------------
// HUD snapshot (the only game data that is copied into React state)
// ---------------------------------------------------------------------------

/** Build-card / selection line for a base defence (backlog F1); null for non-defence structures. */
export function defenceLine(def: Pick<ResolvedStructure, 'role' | 'weapon'> | undefined): string | null {
  const w = def?.role === 'defense' ? def.weapon : undefined;
  if (!w) return null;
  const layers = w.targets.includes('air') ? (w.targets.includes('ground') ? 'ground and air' : 'air') : 'ground';
  return `Defence · range ${rangeWords(w, ' tiles')} · hits ${layers} · ${matchupWords(w, w.vs !== undefined)}`;
}

export interface HudStructureButton {
  id: string;
  name: string;
  description: string;
  cost: number;
  available: boolean;
  reason?: string;
  /** Seconds to build at full power (absent in test fixtures). */
  buildSeconds?: number;
  /** Names of what this structure is a direct requirement for. */
  unlocks?: string[];
  footprint: string;
  power: number;
  /**
   * Base defences (backlog F1): "Defence · range 6 tiles · ground targets · Strong vs ..." for the
   * build card; null for every other structure.
   */
  defence: string | null;
  /** 0..1 progress of the most advanced site of this type under construction, or null. */
  constructing: number | null;
  constructingCount: number;
  /** Completed, living structures of this type the local nation owns (drives the Field orders coach). */
  owned: number;
  /** What selling each of those brings now, the most first (absent in test fixtures). */
  refunds?: number[];
  /** The local seat's roles allow placing it (structure duty). */
  permitted: boolean;
  /** When not permitted: "Held by <name> (<title>)". */
  heldBy: string | null;
}

/** Repeat production (polish loop 56): how often the queues are topped up, and to how many items. */
const REPEAT_CHECK_MS = 500;
const REPEAT_QUEUE_LENGTH = 2;
/** Ticks a repeat BUILD_UNIT is given to land (input delay plus relay latency) before that producer is topped up again. */
const REPEAT_SETTLE_TICKS = 40;
/** Whoever fired within this time is in the fight that Space and a double press on an alert show whole. */
/** How slowly the followed army's view comes after it, on the march and in a fight (time constants). */
const FOLLOW_MS = 350;
const FOLLOW_FIGHT_MS = 1100;
/** The followed army's fight is measured anew this often. */
const FOLLOW_LOOK_MS = 250;
const DOUBLE_PRESS_MS = 500;
/** A structure refused for funds (startPlacement) is saved for by repeat for this many ticks (polish loop 58). */
const REPEAT_REFUSAL_HOLD_TICKS = TICK_RATE_HZ * 45;

export interface HudUnitButton {
  id: string;
  name: string;
  /** Its silhouette, where that is not its id's (iconOf). */
  icon?: string;
  /** A nation's own weapon: the card says what it is for before its name. */
  own?: OwnCard | null;
  description: string;
  /** Warhead matchup line ("Strong vs vehicles, weak vs infantry"); null when unarmed. */
  matchup: string | null;
  /** The warhead it acts like ('cannon' marks a main battle line unit for Field orders); null when unarmed. */
  warhead: string | null;
  infantry?: boolean;
  /** A refinery's free unit (the harvester): Field orders' "replace your harvester" Train. */
  harvester: boolean;
  cost: number;
  /** Of a unit of which a nation may have only so many. */
  limit?: { have: number; most: number } | null;
  /** Seconds to train at full power (absent in test fixtures). */
  buildSeconds?: number;
  /** What one adds to the ATTACK's strength (unitStrength, playtest 12); absent (test fixtures): 1. */
  strength?: number;
  available: boolean;
  reason?: string;
  producerId: EntityId | null;
  exclusive: boolean;
  /** Queued across all own producers (including the one in progress). */
  queued: number;
  /** 0..1 progress of the most advanced in-progress item of this type, or null. */
  progress: number | null;
  waitingForFunds: boolean;
  /** Repeat (polish loop 56): the controller keeps REPEAT_QUEUE_LENGTH of it queued while funds allow. */
  repeat: boolean;
  /** Repeat on but held (polish loop 58): the structure whose price it is saving, else null. */
  repeatSavingFor?: string | null;
  /** The local seat's roles allow queuing it (unit duty). */
  permitted: boolean;
  /** When not permitted: "Held by <name> (<title>)". */
  heldBy: string | null;
  /** Queued items of this type the local seat may cancel (its own, or any with Premier / President). */
  cancellable: number;
}

export interface HudUnitGroup {
  producerType: string;
  producerName: string;
  producerCount: number;
  units: HudUnitButton[];
}

/** At most this often a player's presses tell the match that he is there. */
const PRESENT_EVERY_MS = 30_000;

export interface HudSnapshot {
  /** World Crisis: everything its panels show. */
  crisis: CrisisHud | null;
  talkOpen: boolean;
  /** The place of the strike the camera is with, in a World Crisis. */
  watching: { readonly x: number; readonly y: number } | null;
  /** Whole seconds of match time (display only; the raw tick counter stays out of React state). */
  elapsedSeconds: number;
  credits: number;
  /** Harvest income over the last 60 s of game time, in credits per minute (null for the first 10 s). */
  incomePerMin: number | null;
  /** Enemy warships seen near the own base, and the own warships; null while none is near. */
  warships?: { theirs: number; ours: number } | null;
  /**
   * While income is low (below LOW_INCOME_PER_MIN): whether a refinery fits anywhere in reach of ore
   * (placementHint.refinerySpot). Null otherwise. Playtest 9 re-run: with every field near the base
   * mined out, Field orders' "Expand: build a second Refinery" BUILD armed a ghost with nowhere to go.
   */
  refineryRoom: boolean | null;
  /**
   * The one-tap ATTACK is still on its way or fighting (playtest 10: Orders kept saying 'press ATTACK'
   * through the assault): units alive of those sent. Null when no attack is running.
   */
  attackUnderway?: AttackUnderway | null;
  /** Shots are falling on the nation's buildings or on its army, now or a moment ago. */
  fight?: 'base' | 'harvester' | 'army' | null;
  /** Units in a fight far from home that nobody leads (0 = none): Field orders ask whether they attack or pull back. */
  engaged?: number;
  /** Units called back that are not home yet (0 = none): a new attack waits for them. */
  comingHome?: number;
  /** While shots fall on the base: fighting units too far away to help that can be called home (defendBase). */
  defenders?: number;
  /** Units in the last one-tap ATTACK force that was wiped out (0: none): Field orders' rebuild lesson. */
  lastAttackLost?: number;
  /** The strength of the biggest one-tap ATTACK force wiped out this match (0: none): the next push asks for more. */
  wipedPushMax?: number;
  /** Strength (unitStrength summed) of enemy combat units seen in the last ENEMY_ARMY_SEEN_SECONDS (polish loop 67). */
  enemyArmySeen?: number;
  /** The level of the AI nation whose base is the nearest (the ATTACK size starts from it); null for people. */
  enemyLevel?: AIDifficultyId | null;
  /** How much weaker the enemy is for what he lost lately (enemyWornBy): the ATTACK size falls by it. */
  enemyWorn?: number;
  /** The event on the map that part of the army could go for now, with one press. */
  sideAim?: SideAim | null;
  /** A ready support power that helps the attack under way now: Field orders offer it as one press. */
  attackPower?: AttackPower | null;
  /** What this nation leads its attacks with, where that is not its tanks. */
  leadUnit?: LeadUnit | null;
  /** What killed that force and the counter ('mostly to Heavy Tank fire (14 lost)… <counter>'), or null when unknown. */
  lastAttackLostReason?: string | null;
  /** The last wiped push fell mostly to defence structures (its counter says 'bring artillery'; playtest 13). */
  lastAttackLostToDefences?: boolean;
  /** Enemy defence structures this nation has seen and not seen destroyed (Field orders size the push by them). */
  /** Known enemy defence structures; null while no enemy building has been seen (unscouted). */
  enemyDefences?: number | null;
  /** Enemy buildings seen that still stand (null: none seen yet): the running ATTACK's line says what is left (playtest 12). */
  enemyBuildingsKnown?: number | null;
  /**
   * Ore left near the own completed refineries (explored tiles), in credits, and the seconds it lasts
   * at the current income (null while income is unknown or zero); `low` below ORE_LOW_SECONDS or a
   * quarter of the most seen. Null without a completed refinery. Polish loop 51: the expand advice only
   * came once income had already halved.
   */
  baseOre?: { credits: number; secondsLeft: number | null; low: boolean } | null;
  powerProduced: number;
  powerConsumed: number;
  /** Net power of own structures still under construction (+ producers, - consumers): not in the grid yet. */
  powerPending: number;
  /** The structure under construction behind powerPending when there is only one (null: none or several). */
  powerPendingName?: string | null;
  lowPower: boolean;
  /** Minimap state: needs a completed radar structure and enough power. */
  radar: RadarStatus;
  /**
   * The minimap shows and takes clicks (minimapOpen): radar online, or the whole map once the match
   * is over or for a defeated observer (polish loop 33: the sidebar said "Radar offline" over it).
   */
  minimapOpen: boolean;
  playerName: string;
  playerColor: string;
  countryName: string;
  countryColor: string;
  passiveName: string;
  /** Every passive with its effects, one per line ("Air Dominance: Aircraft cost -15%"), for the header tooltip. */
  passiveDetail: string;
  superweapon: { name: string; charge: number; total: number; ready: boolean; built: boolean };
  /**
   * Hostile superweapon sites the local player has seen and that are not known destroyed (FogMemory),
   * with their charge countdown (polish loop 47: after 'Enemy superweapon detected' the defender had
   * no idea how long it had). siteId: jumpToEnemySite.
   */
  /** `siteId` null: the site has not been seen (playtest 10: an unseen site fired with no warning); no place to go. */
  enemySuperweapons: {
    key: string;
    siteId: number | null;
    name: string;
    /** The nation it belongs to (nationCalled). */
    country: string;
    /** What it will do, in a few words. */
    does: string;
    secondsLeft: number;
    ready: boolean;
    /**
     * Playtest 13: an AI that holds a charged superweapon (DifficultyProfile.superweaponFromTick) showed a
     * bare READY for 2.5 minutes, then razed the base. The match second from which it may fire while that
     * is still ahead, else null (it can fire at any moment once ready).
     */
    holdUntilSeconds: number | null;
  }[];
  /** Left HUD: support powers then the superweapon. */
  powers: HudPower[];
  /** Power currently being aimed (left-click fires), or null. */
  powerTargeting: string | null;
  /** MatchConfig.drones and a Drone Team; null = nothing of it is on the screen. */
  drones: HudDrones | null;
  /** Aiming a strike with the enemy HQ out of view: jumpToStrikeIntel() centres on its last-known spot. */
  strikeIntel: boolean;
  structures: HudStructureButton[];
  unitGroups: HudUnitGroup[];
  placing: string | null;
  cursorMode: CursorMode;
  /** Sound effects muted (M). */
  sfxMuted: boolean;
  /**
   * Selection summary. No raw HP (CLAUDE.md rule 2): the exact bar is drawn on the canvas;
   * the HUD only gets a coarse condition band.
   */
  selection: {
    count: number;
    label: string;
    /** Silhouette of the most numerous selected type (HardwareIcon), or null. */
    iconId: string | null;
    /** What is in it, the most numerous kind first (empty for a single building). `share`: hull left, in twentieths; `hurt`: how many are nearly gone. */
    types: { id: string; name: string; icon: string; own: OwnCard | null; count: number; share: number; hurt: number }[];
    /** A selected unit this seat commands is armed (Attack-move applies). */
    canAttackMove: boolean;
    /** One own building selected: what Repair and Sell would do to it. */
    building: {
      repair: { label: string; enabled: boolean; heldBy: string | null; active: boolean };
      sell: { label: string; heldBy: string | null };
    } | null;
    /** 'building': a single structure still under construction (playtest 9: it read HEALTHY); see buildPct. */
    condition: 'healthy' | 'damaged' | 'critical' | 'building' | null;
    /** Construction percent when condition is 'building', else null. */
    buildPct: number | null;
    /** Extra line for a single selected neutral tech building (what capturing it gives). */
    hint: string | null;
    /** Single selected unit: veterancy rank (0 = Rookie), its name and kill count. */
    rank: number;
    rankName: string | null;
    kills: number;
    canDeploy: boolean;
    /** A selected idle MCV this seat may not deploy: "Held by ..." (dimmed Deploy button). */
    deployHeldBy: string | null;
    /** Selected own transports carry passengers (Unload button). */
    canUnload: boolean;
    /** Selected loaded transports this seat may not command: "Held by ..." (dimmed Unload button). */
    unloadHeldBy: string | null;
    /** Selected own units the seat may command. */
    ownUnits: number;
    /** Selected own units held by another seat (selected for info only; lock icon on the canvas). */
    lockedUnits: number;
    /** Why they are locked ("Held by ..."), when any are. */
    lockedHeldBy: string | null;
    /** One own factory selected and this seat may set its rally point (touch shows a battlefield hint). */
    canRally: boolean;
    /** That factory already has the rally point this seat sets (playtest 11: the 'set a rally point' hint stayed after it was set). */
    rallySet: boolean;
  };
  /** The desktop build deck: folded or open, its tab, and whether 1-9 pick cards (Z). */
  deck: { open: boolean; armed: boolean; tab: DeckTab; needId: string | null; /** The card a gamepad was last moved to (see cursorCard). */ cursorId: string | null };
  /** Control groups with living members, by number. */
  groups: { n: number; count: number; iconId: string | null; name: string; selected: boolean }[];
  stalled: boolean;
  bufferedTicks: number;
  waitingFor: string[];
  /** Online, below real time: whose line holds the match back (a name, or this seat's own), else null. */
  slowLine: { name: string; own: boolean; /** World Crisis: this seat's line has been slow for so long that he can be asked to leave. */ remove: PlayerId | null } | null;
  /**
   * Seconds left of the relay's disconnect grace for the waited-on seats it holds (WAITING.away):
   * after it a disconnected commander's seat is released and the match goes on. Null when not
   * waiting on any seat in its grace.
   */
  waitingGraceS: number | null;
  /**
   * Seconds until the relay's stall timeout drops a waited-on seat that is connected but silent (a
   * frozen tab; WAITING.stallMsLeft), or null when no such seat is waited on.
   */
  waitingStallS: number | null;
  /** Seconds this client has been held on the current tick (shown with the waiting banner), or null. */
  waitingElapsedS: number | null;
  /** Every waited-on seat reconnected and is replaying the match (WAITING.catchingUp). */
  waitingCatchingUp: boolean;
  /**
   * This seat is the one being waited on while it replays its gap after a rejoin (WAITING names it in
   * catchingUp, or the relay is held on a tick well ahead of the local sim). Playtest 10: the
   * reconnected player read 'Waiting for commanders…' as if the other side lagged.
   */
  waitingSelfCatchingUp: boolean;
  /**
   * Other seats the relay parked while the battle goes on (out of contact, may still rejoin), with the
   * whole seconds left of their rejoin window (playtest 11: after 'Continue without them' nothing said
   * so, then VICTORY landed out of nowhere). Empty offline, once the match is over, and when none.
   */
  parkedSeats: ParkedSeat[];
  /**
   * The tick the relay is held on (WAITING.tick) once it has been held for STOP_WAITING_AFTER_MS on
   * the relay's clock (WAITING.blockedMs) and a waited-on seat is not just catching up: "Continue
   * without them" (STOP_WAITING) is then on offer. Else null.
   */
  stopWaitingTick: number | null;
  desyncTick: number | null;
  connection: RelayStatus;
  /** Last relay error message (e.g. a failed REJOIN), for the connection-lost overlay. */
  connectionError: string | null;
  /** Its code (e.g. REJOIN_FAILED), so the overlay can say it in plain words (connectionLostCopy). */
  connectionErrorCode: string | null;
  /** This seat was released while away and the battle has since ended (offer Regroup on the connection-lost card). */
  connectionEndedAway: boolean;
  /** With connectionEndedAway: how the battle ended for this nation, when the relay says (playtest 11). */
  connectionEndedOutcome: MatchOutcome | null;
  /** A squadmate / opponent who regrouped from this finished match and waits in a briefing (name), else null. */
  regroupWaiting: string | null;
  /** The automatic resume ran out of time but the seat's secret is kept: the card offers Reconnect. */
  connectionCanReconnect: boolean;
  /** REJOIN_FAILED for a seat released mid-match while the battle goes on (the card says 'dropped'). */
  connectionDropped: boolean;
  /** REJOIN_FAILED for a match the relay no longer runs (it restarted): the card says so. */
  connectionGone: boolean;
  /** KICKED: who asked for it. */
  connectionRemovedBy: RemovedBy | null;
  /**
   * After a page reload the sim is rebuilt from tick 0 and fast-forwards through the relay's history:
   * progress (0..100) and how much match time is still to replay; null when playing live.
   */
  catchUp: { percent: number; secondsLeft: number } | null;
  /**
   * Playtest 8: the first frames after a load or reload leave out structures and units whose art is
   * still loading; true until a frame draws everything (or ART_WAIT_MAX_MS passes), so the HUD can
   * keep a cover up instead of showing bare terrain.
   */
  artLoading: boolean;
  /** The 3D battlefield's view; null while the match is drawn in 2D. */
  view: {
    kind: ViewKind;
    /** The opening descent of the player's first battle is running: there is no HUD yet. */
    opening: boolean;
    /** An own unit is selected that V would take the player to. */
    canRide: boolean;
    /** The unit ridden can fire. */
    armed: boolean;
    /** Another chair commands the unit ridden: the player looks on. */
    looksOn: boolean;
    sight: boolean;
    /** The ridden unit's ability, where this player may use it: seconds it still works, and until it is ready again. */
    ability: { name: string; left: number; wait: number } | null;
    /** The one button of a ridden drone team, and whether the picture is its drone's (`away`). `boost`: seconds until it can. `alarm`: the own base is under attack. */
    drone: { away: boolean; word: string; ready: boolean; lit: boolean; boost: number | null; boosts: boolean; alarm: boolean } | null;
    /** What the ridden unit does on the spot (ViewControl.deed): become a base, or set down so many who are aboard. */
    deed: { what: 'deploy' | 'unload'; count: number } | null;
    /** The last input came from a gamepad: name its buttons. */
    pad: boolean;
    /** What a newcomer is asked to try, until they have ridden a unit: "Drive the Light Tank". */
    firstRide: string | null;
    /** On a unit: the armed units near it and what they are doing. */
    /** On a unit: the armed units near it, what they are doing, and how many idle ones farther off would come. */
    squad: { count: number; order: SquadOrder | null; away: number };
    /** Another own unit under fire that G goes to. */
    trouble: { name: string; /** For a narrow column. */ short: string; hull: number; tiles: number } | null;
    /** The ridden unit was lost: where to go next, and how long there is to choose. */
    /** `airlift`: the unit that can fly back to that place at once. */
    fallen: { name: string; cause: string; ride: string; options: readonly RideOption[]; ms: number; /** Whole seconds until the first is taken. */ inS: number; /** The battle is paused, and that time with it. */ held: boolean; airlift: string | null } | null;
    /** The Airlift for the ridden unit: where it goes, and its price or what it waits for (`wait` in seconds). */
    airlift: { ready: boolean; to: string; note: string; wait: number } | null;
    wholeMap: boolean;
    /** An enemy is marked high in the middle, where the notices stand. */
    foeHigh: boolean;
    /** How the ridden unit gets about: "sail". */
    go: Way['go'];
    /** The key of the whole map is still to be learned. */
    mapHint: boolean;
    /** The attack alert about the ridden unit itself, which needs no pointing out. */
    ownAlert: number | null;
  } | null;
  phase: 'running' | 'finished';
  winnerName: string | null;
  isWinner: boolean;
  localDefeated: boolean;
  /**
   * Legend rows. `color` follows the relation colour toggle; `relation` is seen from the local nation
   * (backlog M3.3); `leavingInS` counts down a leave notice between the local nation and this one.
   */
  players: {
    id: PlayerId;
    name: string;
    color: string;
    defeated: boolean;
    countryName: string;
    relation: Relation;
    leavingInS: number | null;
    /** Every seat of this nation left: seconds until it forfeits (abandonment), else null. */
    abandonedInS: number | null;
  }[];
  /** Own / ally / enemy colours instead of faction colours (C, or the legend toggle). */
  relationColors: boolean;
  /** Scoreboard once the match is over or the local player is defeated; null while playing. */
  matchStats: MatchStatsRow[] | null;
  /** Group the scoreboard by final alliance (matches with a diplomacy mode; legacy stays flat). */
  statsGrouped: boolean;
  /** End-of-match card copy (backlog M3.6: "Allied victory", eliminated winners); null while running. */
  finishedCopy: ResultsCopy | null;
  /** Mid-match defeat card copy ("Your alliance fights on" when allies remain); null unless defeated and running. */
  defeatCopy: ResultsCopy | null;
  /** Visual alerts (newest first, at most HUD_ALERTS, each shown alertVisibleMs): the on-screen twin of the voice cues. */
  /** `placed`: the alert has a spot on the map (jumpToAlert centres on it). */
  /** The alert Space goes to, if any: the others are gone to by a click. */
  spaceAlert: number | null;
  /** `here`: its place is in view already. `key`: the same for as long as it only counts on. */
  alerts: { id: number; key: string; text: string; tone: AlertTone; placed: boolean; here: boolean }[];
  /** Attack-move armed (G): the next left-click orders an attack-move. */
  attackMoveArmed: boolean;
  /** Ping armed (the Ping button, online): the next tap / left-click pings that spot. */
  pingArmed: boolean;
  /** Plain move armed (the touch MOVE button): the next tap moves the selection without fighting. */
  moveArmed: boolean;
  /** The one-tap ATTACK's army is still out: 'following' (the camera rides along), 'idle' (offer Follow), or none. */
  armyFollow: 'following' | 'idle' | null;
  /** Skirmish paused (P / Pause, or the sidebar button): the simulation does not step. */
  paused: boolean;
  /** Game speed in percent of real time: always 100 online; a skirmish picks 75 / 100 / 150 / 200 ([ / ]). */
  speedPct: number;
  /** Simple controls: a left-click on the ground or an enemy orders the selected units. */
  simpleControls: boolean;
  /**
   * Enemy nations with no buildings left, only units: how many (their units are marked on the map
   * through fog, so the last ones can be found). Display only.
   */
  /** Nations with no structure or MCV left (enemies, and the local nation itself): units and seconds to surrender. */
  remnants: { id: PlayerId; units: number; surrenderInS: number; self: boolean; hasMcv: boolean }[];
  /** The local player has given a unit an order this match (the "how to order" hint hides after it). */
  orderGiven: boolean;
  /** A finger's next gesture to learn, or what wins the battle; the page shows it on a touch screen. */
  touchLesson: TouchLesson | null;
  /** Pausing is possible (a running single-player skirmish). */
  canPause: boolean;
  /**
   * The local seat (design (i)). Display strings only: role masks stay in the sim and are re-read on
   * every HUD pass, never held in React state. `shared` = the nation has more than one seat.
   */
  seat: { name: string; titles: string[]; spectator: boolean; shared: boolean };
  /**
   * Every seat of the local nation (sim seat order), the local one included (TeammateList, backlog
   * M3.4). Roles appear as keyed titles; `assignable` lists what the local President may hand over.
   */
  teammates: (TeammateRow & { titles: string[] })[];
  /** Roles of the local nation the local seat may claim (holder left or idle), CLAIM_VACANT_ROLE. */
  claimable: ClaimableRole[];
  /**
   * Players drawer header (backlog M3.4), or null when the match has no diplomacy (legacy
   * free-for-all rooms and skirmish without a diplomacy mode).
   */
  diplomacy: {
    mode: DiplomacyMode;
    /** The local seat holds President (may send diplomacy commands). */
    canAct: boolean;
    /** When not: "Held by Ana (President)". */
    heldBy: string | null;
    /** Online, not President, and the nation has an active President to suggest to. */
    canSuggest: boolean;
    /** False when the alliance cap is below 2 (a 2-nation match): nobody can ever ally. */
    alliancesPossible: boolean;
    /** Current allies (names), the local nation excluded. */
    allies: string[];
    /** Living members of the local alliance, itself included, and the most an alliance may have. */
    size: number;
    cap: number;
    /** The nation that speaks for the local alliance, when not the local nation. */
    leadName: string | null;
    leave: { available: boolean; reason: string | null; leavingInS: number | null };
    /** Live proposals waiting for the local nation's answer (button badge). */
    incoming: number;
  } | null;
  /** Players drawer rows: every other nation (empty when `diplomacy` is null). */
  nations: (DiplomacyNationRow & { color: string })[];
  /** Recent credit spending by the local nation's seats, newest first (SpendLog). */
  spendLog: SpendEntry[];
  /** Production queues of the local nation with who queued each item (queue cancel). */
  queues: {
    producerId: EntityId;
    producerName: string;
    items: { index: number; unitTypeId: string; name: string; owner: string | null; isLocal: boolean; cancellable: boolean }[];
  }[];
  /** Repair / Sell gating: null = usable, else "Held by ...". */
  tools: { repair: string | null; sell: string | null };
  /** Superweapon bar gating (President): null = usable, else "Held by ...". */
  powersHeldBy: string | null;
  /** Why the last action was refused (role gating), shown briefly; null when none. */
  roleHint: string | null;
  /** The Controls reference card is open ('?' / F1, or the sidebar '?' button). */
  controlsOpen: boolean;
  /** The menu of the battle is open (hud/BattleMenu.tsx). */
  menuOpen: boolean;
  /**
   * Living combat units (armed, not harvesters / MCV) the local nation has trained this match, starting
   * units excluded: Field orders' "train units" step (a ticked step stays ticked).
   */
  armyCount: number;
  /**
   * Every living combat unit the one-tap ATTACK would send (starting units included): Field orders'
   * ready / small-force / rebuild state (playtest 8: 'Attack (5/10)' then 'Gathering 10 units').
   */
  attackArmyCount: number;
  /** Their strength (unitStrength summed; playtest 12): what the ready check and attackReadyUnits measure. */
  attackArmyStrength: number;
  /** How many of them are infantry (playtest 13: 8 Light Tanks + 6 Riflemen were told 'Mostly infantry'). */
  attackArmyInfantry: number;
  /** Money in each kind of unit, those in the queues included: Field orders train what the army lacks. */
  armyMix: ArmyMix;
  /**
   * The local nation's living harvesters (units of a refinery's free-unit type, aboard or not): Field
   * orders warns when a refinery stands with none (income has stopped).
   */
  harvesters: number;
  /**
   * Own harvesters that have found no ore they can reach for HARVESTER_IDLE_TICKS (empty, harvest
   * order, seek / waiting): walled in or the ore in reach is used up. Field orders keeps a warning up
   * while any is stalled (playtest 7: the one-shot alert vanished and funds froze for 4 minutes).
   */
  harvestersStalled: number;
  /** The local nation's MCV: on the field (or aboard), queued in a factory, or none (Field orders' no-yard advice). */
  mcv: 'field' | 'queued' | 'none';
  /** Field orders' DEPLOY MCV was pressed and the MCV is on its way or unpacking (playtest 12: the row stayed). */
  mcvDeploying: boolean;
  /** Field orders' Oil Derrick row (polish loop 68): open, Engineer sent, captured, or null (nothing to do). */
  derrickOrder: DerrickOrder;
  /**
   * Compass direction (e.g. 'north-east'; north is the map's, as on a ridden unit's compass) from the local start to the nearest enemy start
   * still in the match, or null. Start locations are in every client's config (display only).
   */
  enemyDirection: string | null;
  /** The direction of every enemy HQ still standing, nearest first (one per direction; the mission line). */
  enemyDirections: string[];
  /** Every enemy left has lost its base: enemyDirection points at their last units. */
  enemyRemnantsOnly: boolean;
}

// ---------------------------------------------------------------------------

/** An entity of the most numerous type in a non-empty list (the first such type on a tie). */
function mostCommonType(list: readonly Entity[]): Entity {
  const counts = new Map<string, number>();
  for (const e of list) counts.set(e.typeId, (counts.get(e.typeId) ?? 0) + 1);
  return list.reduce((best, e) => (counts.get(e.typeId)! > counts.get(best.typeId)! ? e : best), list[0]);
}

/** Commands that order units around (answered with an acknowledgement blip). */
const UNIT_ORDER_COMMANDS = new Set<string>(['MOVE', 'ATTACK', 'LOAD', 'UNLOAD', 'STOP']);
/** Mouse events this soon after a touch are the browser's emulation of that touch: ignored. */
const GHOST_MOUSE_MS = 800;
/** Phones show three pixels to one of the page: marks and names drawn at two look the same and take less than half the memory. */
const MAX_CANVAS_RATIO = 2;
/** How often the enemy-remnant markers are recomputed. */
const REMNANT_REFRESH_MS = 250;
/** The placement ghost snaps to a valid spot this many tiles from the pointer (playtest 9). */
const GHOST_SNAP_TILES = 2;
/** Alerts the minimap rings (the base or a harvester is being hit). */
/** A fight is over this long after its last hit; a stray shot at one unit is none. */
const FIGHT_FRESH_TICKS = 6 * TICK_RATE_HZ;
const FIGHT_UNITS = 3;
/** A fight farther than this from every own building is not a defence of the base; units this near to one that is hit are in it too. */
const HOME_FIGHT_TILES = 16;
const OWN_SQUAD_TILES = 9;
/** An enemy last seen this lately before he fell, fell in sight. */
const FALLEN_IN_SIGHT_TICKS = 20;
const ATTACK_ALERT_KINDS: ReadonlySet<string> = new Set(['base_attack', 'harvester_attack']);
const BASE_ALERT: ReadonlySet<string> = new Set(['base_attack']);
const UNIT_ALERT_KINDS: ReadonlySet<string> = new Set(['units_attack']);

/** Alerts shown in the HUD ticker, and for how long each. */
const HUD_ALERTS = 3;
/** An attack within this many tiles of the ridden unit is its own fight. */
const OWN_FIGHT_TILES = 5;
const CAMERA_FOLLOWS = ': the camera follows them';
/** An alert this near a unit in trouble is about that unit's fight. */
const HELP_FIGHT_TILES = 10;
/** A place picked on the map this near (tiles) to a known enemy base is an attack on it. */
const PICKED_ENEMY_TILES = 10;
/** A place this near (tiles) is no outing any more, and how far round the middle of the way open ground is looked for. */
const OUTING_NEAR = 6;
const OUTING_SEARCH = 14;
/** An attack under which a building fell this lately is getting somewhere. */
const RAZING_TICKS = 15 * TICK_RATE_HZ;
/** So often the units trained since an attack set out are sent after it. */
const FRESH_TICKS = 5 * TICK_RATE_HZ;
/** Minimap ring at the latest attacked spot. */
const ALERT_RING_MS = 3_000;
/** Space goes to no alert and no ping older than this: what they told of is over. */
const SPACE_AGE_MS = 30_000;
/** Enemies this near (tiles) to a unit of the one-tap ATTACK are in the fight with it. */
const FIGHT_TILES = 12;
/** Enemy warships this near a building of the base are told of, for this long after they were last seen. */
const WARSHIP_TILES = 12;
const WARSHIPS_HOLD_TICKS = 20 * TICK_RATE_HZ;
/** How long an attack stays marked on a driver's compass. */
const COMPASS_ALERT_MS = 20_000;
/** Attack-move marker (red) vs a plain move (green). */
const ATTACK_MOVE_COLOR = '#f87171';
export const UNEXPLORED_BUILD_REASON = 'Unexplored: cannot build';

/** Whether any in-map tile of a w x h footprint at (x, y) is unexplored (visibility 0) for `vis`. */
export function footprintUnexplored(vis: Uint8Array, width: number, height: number, x: number, y: number, w: number, h: number): boolean {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      if (tx >= 0 && ty >= 0 && tx < width && ty < height && vis[ty * width + tx] === 0) return true;
    }
  }
  return false;
}

/** The follow camera holds still this long after the mouse last moved over the battlefield. */
const FOLLOW_POINTING_HOLD_MS = 1500;
/** And this long when it rests on an object. No longer: in a battle somebody always passes under a mouse that was left there. */
const FOLLOW_RESTING_HOLD_MS = 4000;
/** The follow camera centres on the units within this many tiles of the army's front. */
const FOLLOW_CLUSTER_TILES = 8;
/** Classic controls: shown when a left-click on empty ground drops a unit selection. */
export const DESELECT_NUDGE = 'Selection cleared · right-click the ground to move (or turn on Simple controls in ?)';
const DESELECT_NUDGE_LIMIT = 3;
/** Simple controls: a left-click on empty ground with nothing selected (playtest 10: it did nothing, silently). */
export const SELECT_FIRST_NUDGE = 'Select units first: click one or drag a box around them, then click the ground to send them';

const EDGE_SCROLL_PX = 14;
/** Over a HUD panel only the outermost pixels scroll, so its buttons near the edge stay usable. */
const EDGE_SCROLL_OVER_HUD_PX = 3;
/** How long the structure a locked card needs stays lit. */
const DECK_NEED_MS = 5000;
const PAN_SPEED = 900; // world px / s at zoom 1
const DRAG_THRESHOLD = 5;
/**
 * Wheel input (polish loop 21): a laptop trackpad's two-finger scroll pans the map; a pinch
 * (ctrlKey), a line-mode wheel or a mouse wheel's big integer steps zoom. A trackpad gesture keeps
 * panning for this long after its last pan event, so a fast swipe's large steps never flip to zoom.
 */
const WHEEL_PAN_STICKY_MS = 250;
/** A mouse wheel notch reports at least this many pixels of deltaY (trackpads send small steps). */
const WHEEL_NOTCH_MIN_PX = 40;

/** What a wheel event should do: 'zoom' (pinch, mouse wheel) or 'pan' (trackpad scroll). */
export function wheelIntent(
  ev: { ctrlKey: boolean; deltaMode: number; deltaX: number; deltaY: number; wheelDeltaY?: number },
  msSinceLastPan: number,
): 'zoom' | 'pan' {
  if (ev.ctrlKey) return 'zoom'; // a trackpad pinch (and Ctrl+wheel)
  if (ev.deltaMode === 1) return 'zoom'; // a line-mode mouse wheel (Firefox)
  if (msSinceLastPan < WHEEL_PAN_STICKY_MS) return 'pan';
  // Playtest 12: a fast two-finger flick's first steps can be integers >= 40 and zoomed. Chrome and
  // Safari give a trackpad's (precise) steps the legacy wheelDeltaY -3 x deltaY; a mouse notch's is a
  // multiple of 120 (so a Mac mouse's 40 px notch, also -120, still zooms).
  const legacy = ev.wheelDeltaY ?? 0;
  if (legacy !== 0 && legacy === -3 * ev.deltaY && legacy % 120 !== 0) return 'pan';
  if (ev.deltaX === 0 && Number.isInteger(ev.deltaY) && Math.abs(ev.deltaY) >= WHEEL_NOTCH_MIN_PX) return 'zoom';
  return 'pan';
}
/** Touch: finger travel (CSS px) that turns a tap into a camera drag, and the hold that clears the selection. */
const TOUCH_TAP_SLOP = 10;
const TOUCH_LONG_PRESS_MS = 450;
/** A superweapon strike shakes the view this long (presentation only; never with reduced motion). */
const STRIKE_SHAKE_MS = 400;
/** Superweapon strike shake amplitude, world px. */
const STRIKE_SHAKE_AMP = 6;
/** A structure destroyed on screen: a shorter, smaller punch than a strike (polish loop 49). */
const STRUCTURE_SHAKE_MS = 180;
const STRUCTURE_SHAKE_AMP = 2.5;
/** The strike report ('Ion Cannon hit: destroyed ...') stays up this long. */
const STRIKE_REPORT_MS = 6_000;
/** Hint shown when an order or a placement is tried while the skirmish is paused. */
const PAUSED_REFUSAL = 'Paused: press P to resume, then give orders';
const PAUSED_REFUSAL_PAD = `Paused: press ${PAD.menu.name} to resume, then give orders`;
/** Touch twin: a phone has no P key (the PAUSE chip reads PLAY while paused, the drawer button RESUME). */
export const PAUSED_REFUSAL_TOUCH = 'Paused: tap PLAY or RESUME, then give orders';
/** Per animation frame, at most this long replaying history after a page-reload rejoin. */
const CATCH_UP_BUDGET_MS = 28;
/** Ticks per stepAvailable() slice while replaying (the budget is checked between slices). */
const CATCH_UP_SLICE = 40;
export type RadarStatus = 'online' | 'no_radar' | 'low_power';

/** One post-match scoreboard row (see MatchStats); built in ./results. */
export type { MatchStatsRow } from './results';

/** One left-HUD support power / superweapon button. */
export interface HudPower {
  id: string;
  name: string;
  description: string;
  kind: string;
  superweapon: boolean;
  ready: boolean;
  /** Required structure is built (cooldown is running or done). */
  online: boolean;
  requires: string;
  /** 0..1 charge. */
  progress: number;
  /** Real time left at the current rate (LOW POWER charges at half speed, so it counts double). */
  secondsLeft: number;
  /** Charging at half speed on low power (playtest 6: the countdown showed about half the real time). */
  slowed: boolean;
  /** The local seat may fire it (President). */
  permitted: boolean;
  /** When not permitted: "Held by <name> (President)". */
  heldBy: string | null;
}

/** Repair / Sell modes: left-click own structures to repair / sell them. */
export type CursorMode = 'normal' | 'repair' | 'sell';

/** STOP feedback (playtest 12): rings under at most this many halted units, in this colour, and the notice's time. */
const STOP_MARKERS_MAX = 12;
const STOP_COLOR = '#f2b544';
const STOP_HINT_MS = 4_000;

/** SpendLog lines kept (newest first). */
const SPEND_LOG_MAX = 8;

/** How long a role-gating refusal stays in the HUD. */
const ROLE_HINT_MS = 3_000;
/** A wiped one-tap attack's lesson stays longer than a passing hint (playtest 7 re-run: 3 s in the middle of a fight was easy to miss). */
const ATTACK_WIPED_HINT_MS = 9_000;
/** An army larger than this is no longer selected once it is on its way. */
const ARMY_MARKS_MOST = 8;
/** The one-tap ATTACK's force idle this long (seconds of match time) is sent on to the enemy (attackPush)... */
const ATTACK_IDLE_RESUME_S = 4;
/** ...at most this many times per ATTACK. */
const ATTACK_MAX_RESUMES = 3;
/** Build cards opened within this many seconds of a shot were opened in the fight, and stay. */
const DECK_CALM_S = 5;
/** After a followed attack is wiped out, the camera heads home this long after the notice. */
const WIPE_RETURN_DELAY_MS = 2_500;
/** An army called back is home when this share of it stands within so many tiles of the place it was sent to. */
const HOME_SHARE = 0.75;
const HOME_TILES = 9;
/** Second click on the last Construction Yard in sell mode must come within this window. */
const SELL_YARD_CONFIRM_MS = 3_000;
/** The sell tool's first click on the last Construction Yard (a second click within SELL_YARD_CONFIRM_MS sells it). */
export const SELL_LAST_YARD_CONFIRM = 'Selling your last Construction Yard stops all building: click or tap it again to confirm';

/** Max gap between two presses of the same group key to count as a double-tap. */
const GROUP_DOUBLE_TAP_MS = 350;
/** Two clicks / taps on the same unit within this window select every unit of its type on screen. */
const SELECT_DOUBLE_CLICK_MS = 300;

/** Relay error codes that concern the seat's link (the connection-lost card reads only these). */
const CONNECTION_ERROR_CODES: ReadonlySet<string> = new Set(['REJOIN_FAILED', 'SEAT_IN_USE', 'PROTOCOL_MISMATCH', 'VERSION_MISMATCH', 'KICKED']);
/**
 * While a building is being placed these move its outline instead of the map. The tiles lie on their corners, so a step
 * straight across the screen would skip every second one: each press goes to a neighbour, by turns on either side of the
 * straight line (from tiles with x + y even, then odd), and the opposite key takes it back.
 */
const OUTLINE_KEYS: Readonly<Record<string, readonly [even: readonly [number, number], odd: readonly [number, number]]>> = {
  ArrowRight: [[1, 0], [0, -1]],
  ArrowLeft: [[0, 1], [-1, 0]],
  ArrowUp: [[-1, 0], [0, -1]],
  ArrowDown: [[0, 1], [1, 0]],
};
/** A gamepad over the battlefield: its pan against the keys', its zoom a second at full tilt, and how far out it goes (Back shows the globe). */
const PAD_PAN = 1.3;
const PAD_ZOOM = 1.6;
const PAD_FARTHEST_ZOOM = 0.35;
/** Columns of the build cards in the command view (hud/BuildDeck.tsx). */
const COMMAND_DECK_COLUMNS = 5;
/** For this long after the mouse moved, a build card picked by key leaves the choice of the ground to it, ms. */
const POINTING_MS = 3000;

/**
 * Camera pan keys by physical position (ev.code; polish loop 38): WASD is where it is on QWERTY on
 * every layout (AZERTY's ZQSD, Cyrillic), and a layout or Shift change between keydown and keyup
 * cannot leave a key stuck in `keys`.
 */
const PAN_KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  KeyD: [1, 0],
  KeyW: [0, -1],
  KeyS: [0, 1],
};

interface Placement {
  typeId: string;
  w: number;
  h: number;
  /** A refinery: the ghost shows the harvester trip to the nearest ore (polish loop 43). */
  refinery: boolean;
  /** The suggested ore-ward spot (Field orders BUILD of a refinery), outlined while placing. */
  suggest: { x: number; y: number } | null;
}

/** The chairs that command ships, vehicles and people. */
const ARMY_CHAIRS = CHAIR_GROUND | CHAIR_NAVY | CHAIR_SPECIAL;

/** A line slow for so long is worth the question whether its owner should leave. */
const SLOW_REMOVE_MS = 20_000;

export class GameController {
  readonly sim: Simulation;
  readonly loop: LockstepLoop;
  readonly config: MatchConfig;
  /** World Crisis: the chairs, the cards and the side's talk (game/theatre). */
  readonly crisis: CrisisDesk | null;
  /** This client's seat: the sender id on its commands. */
  readonly localSeatId: PlayerId;
  /** The nation the local seat commands: the owner id of its entities, fog and score. */
  readonly localNationId: PlayerId;

  readonly cam: Camera = { x: 0, y: 0, zoom: 1, viewW: 800, viewH: 600 };
  private dpr = 1;
  private readonly frameLimit = new FrameLimit();
  private phone: { readonly matches: boolean } = { matches: false };
  /** Globe, command, third and first person, and the 3D view they need. */
  readonly views: ViewControl;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private rafId: number | null = null;
  private hiddenTimer: ReturnType<typeof setInterval> | null = null;
  /**
   * Hidden tab replaying a reload's history: a MessageChannel re-arms the next catch-up slice at
   * once (background timers are throttled to about 1 Hz; channel messages are not).
   */
  private hiddenPump: MessageChannel | null = null;
  private hiddenPumpArmed = false;
  private resizeObs: ResizeObserver | null = null;
  private detachFns: Array<() => void> = [];

  readonly selection = new Set<EntityId>();
  /** Control groups 1-9 (client-side only; never sent to the sim). */
  private readonly groups = new Map<number, EntityId[]>();
  /** Group number per entity, for the on-canvas badge. */
  private readonly groupOfEntity = new Map<EntityId, number>();
  private minimapCanvas: HTMLCanvasElement | null = null;
  private deckOpen = false;
  /** The player opened the deck to stay: a click on the map leaves it open. */
  private deckPinned = false;
  /** Z: the number keys pick build cards instead of control groups. */
  private deckArmed = false;
  /** When it got them in peace: a fight that starts later takes them back (foldDeckUnderFire). Null = opened in the fight. */
  private deckPeaceTick: number | null = null;
  private deckTab: DeckTab = 'structures';
  private deckCursor: string | null = null;
  /** Cards side by side in the cards over a ridden unit's view, as laid out. */
  private deckColumns = 5;
  /** The structure a locked card asked for: its own card is lit until `untilMs`. */
  private deckNeed: { id: string; untilMs: number } | null = null;
  private mode: CursorMode = 'normal';
  private powerTarget: string | null = null;
  /**
   * Playtest 10: a superweapon aimed at the player's own base fired at once and razed it. A damaging
   * power whose blast covers own buildings asks for a second click on the same spot; this is that spot.
   */
  private friendlyFireConfirm: { powerId: string; x: number; y: number } | null = null;
  /** G armed attack-move: the next left-click on the ground issues MOVE with attackMove. */
  private attackMoveArmed = false;
  /**
   * The units of the last one-tap ATTACK (playtest 6: on phones the battle happened off-screen). While
   * `following`, the camera eases after their centre; any other camera move (drag, pan keys, minimap,
   * BASE, alerts) stops it, detected by the camera no longer being where the follow left it.
   */
  private attackGroup: EntityId[] = [];
  /** Size of the last one-tap ATTACK force that was wiped out (HudSnapshot.lastAttackLost; 0: none). */
  private lastAttackLost = 0;
  /** HudSnapshot.wipedPushMax (never reset by a new push): the strength of the biggest wiped push. */
  private wipedPushMax = 0;
  /** Enemy combat units seen (polish loop 67): their strength and the tick they were last seen. Display only. */
  private seenEnemyArmy = new Map<EntityId, { strength: number; tick: number }>();
  private seenEnemyArmyTick = -1;
  /** The strength of the one-tap ATTACK's force when it was sent (armyStrength). */
  private attackGroupStrength = 0;
  /** What killed the last wiped one-tap ATTACK and its counter (HudSnapshot.lastAttackLostReason). */
  private lastAttackLostReason: string | null = null;
  /** HudSnapshot.lastAttackLostToDefences. */
  private lastAttackLostToDefences = false;
  /**
   * Polish loop 51: the last hostile shooter of each attackGroup unit, as a killer key (see armyHit),
   * and each key's display entry. Presentation only: counted from the fx shots the local nation saw.
   */
  private attackLastHit = new Map<EntityId, string>();
  private attackKillerInfo = new Map<string, Omit<AttackKiller, 'count'>>();
  private following = false;
  /** An army called back (recallArmy) until it is home: the camera may ride along with it as with an attack. */
  private retreat: { ids: EntityId[]; home: TilePos; sinceTick: number; /** Where the view last stood over it: it stays with those it is with. */ seen: { x: number; y: number } | null } | null = null;
  /** The one-tap ATTACK until its last group has gone in (assault.ts): it forms a line short of the enemy first. */
  private march: Assault | null = null;
  /**
   * The one-tap ATTACK's force stood idle short of the enemy (playtest 12: 9 units sat by a neutral
   * outpost for three minutes under 'Following army'): since which tick, and how often it was sent on
   * again. `manual`: the player gave its units an order of their own, so it is theirs now.
   */
  private attackPush: {
    idleSinceTick: number | null;
    resumes: number;
    manual: boolean;
    /** Playtest 12: since when part of a still-busy force stands idle (it is sent on after ATTACK_IDLE_RESUME_S). */
    partIdleSinceTick?: number | null;
    /** Enemy buildings standing at the last resume: fewer since means the push is getting somewhere. */
    buildingsAtResume?: number;
  } | null = null;
  /** The target of the last one-tap ATTACK (the follow camera watches the units nearest it). */
  private attackTarget: TilePos | null = null;
  /** Units that Field orders sent to the event on the map. */
  private party: SideParty | null = null;
  /** Set while the march itself issues its orders (a player's own order drops its units from it). */
  private marchIssuing = false;
  /** Until when (performance.now) a second E sends a small force (below ATTACK_READY_UNITS). */
  private attackConfirmUntil = 0;
  /** Where the follow left the view, to know when the player moves it. `before`: the zoom it goes back to after a fight; null once the player chose his own. */
  /** The view of the followed army's fight, looked for anew a few times a second. */
  private followFight: { atMs: number; view: ReturnType<ViewControl['fightView']> } = { atMs: -Infinity, view: null };
  private followCam: { x: number; y: number; zoom: number; before: number | null } | null = null;
  /**
   * The followed army was wiped out: the camera returns to base at `atMs` unless the player moved it
   * first (playtest 10, phone: the view stayed parked on empty fog at the enemy border for a minute).
   */
  private wipeReturn: { atMs: number; cam: { x: number; y: number } } | null = null;
  /** A Deploy order for a moving MCV: STOP went out, deploySelected runs once it is idle (afterStep). */
  private pendingDeployId: EntityId | null = null;
  private readonly onTheWay = new OnTheWay();
  /**
   * SELLs sent and not yet run (polish loop 51: a second sell tap in the input delay sent a second SELL
   * and copied the factory's queue twice; a refused SELL copied it while the factory kept it). Per
   * structure: the entity and its queue, refreshed every step until the SELL runs (settleSells), when
   * the queue moves only if the structure is really gone.
   */
  private pendingSells = new Map<EntityId, { e: Entity; queue: string[]; sinceTick: number }>();
  /** Base ore forecast (HudSnapshot.baseOre), recomputed at most every REFINERY_ROOM_TICKS. */
  private baseOreCache: { tick: number; value: HudSnapshot['baseOre'] } | null = null;
  /** Highest base ore seen (credits): the 'running low' share is measured against it. */
  private baseOrePeak = 0;
  /** The 'ore running low' alert fired for the current low spell (re-arms once ore is plentiful again). */
  private oreLowWarned = false;
  /** The same for 'used up'. */
  private oreDryWarned = false;
  /**
   * Field orders' DEPLOY MCV drove the MCV to open ground (playtest 10: in the base it failed with 'No
   * room'): it deploys once it stops there, whatever is selected by then. `moved`: it has left `sinceTick`'s spot.
   */
  private driveDeploy: { id: EntityId; sinceTick: number; moved: boolean } | null = null;
  /** Times the classic-controls "right-click to move" nudge was shown (DESELECT_NUDGE_LIMIT). */
  private deselectNudges = 0;
  /** Times the Simple-controls "select units first" nudge was shown (DESELECT_NUDGE_LIMIT). */
  private selectFirstNudges = 0;
  /** One-shot map ping armed by the Ping button (touch has no Alt+click). */
  private pingArmed = false;
  /**
   * Polish loop 43: Simple controls and touch send a ground order as an attack-move, so a losing fight
   * could not retreat. The touch MOVE button arms one plain move (no fighting) for the next tap.
   */
  private plainMoveArmed = false;
  /** The next click on an enemy sends a drone (the Drones button). */
  private dronesArmed = false;
  /** The last Simple-controls ground click (a second one there within SELECT_DOUBLE_CLICK_MS is a plain move). */
  private lastGroundOrder: { x: number; y: number; atMs: number } | null = null;
  /** The retreat notice was shown once this match. */
  private retreatExplained = false;
  private lastGroupRecall: { group: number; atMs: number } | null = null;
  private placement: Placement | null = null;
  /** The ghost for the pointer's footprint (px, py) at `tick`; x, y: where it shows (snapped to a valid spot). */
  private ghostCache: (PlacementGhost & { px: number; py: number; tick: number; typeId: string }) | null = null;
  /** Ground point the placement outline is held to while the 3D camera travels (null: it follows the pointer). */
  private ghostTile: (Point & { /** Put there by key: it stays on this very tile, free or not. */ exact?: boolean }) | null = null;
  private markers: Marker[] = [];
  /** Last role-gating refusal (HUD hint). */
  private hint: { text: string; atMs: number; ms?: number } | null = null;
  /** Diplomacy / staff state after the last simulated tick (toast diff baseline). */
  private dipPrev: DiplomacySnapshot;
  private readonly dipListeners = new Set<(ev: DiplomacyEvent) => void>();
  /** Live offer toasts by key with the sim tick they lapse at (re-emitted on pause / resume / speed). */
  private readonly liveOffers = new Map<string, { ev: DiplomacyEvent; lapseTick: number }>();
  /**
   * What the local seat could do with an offer when its toasts were last built (2 = answer as
   * President, 1 = suggest, 0 = neither). A role change (ASSIGN_ROLE, a vacant role claimed)
   * re-emits the open offers so their toast buttons follow the live roles (polish loop 44).
   */
  private offerRights: number | null = null;
  /** SpendLog (presentation only), newest first. */
  private spendLog: SpendEntry[] = [];
  private spendSeq = 1;
  /** Cosmetic sound cues derived from sim state (read-only; never feeds back into the sim). */
  private readonly audio: MatchAudio;
  /** Single-player skirmish (local host, no relay). */
  private readonly offline: boolean;
  /** Last-seen enemy structures (fog of war presentation). */
  private readonly memory: FogMemory;
  /** Notable moments for the homepage live feed (online matches only). */
  private readonly feedReporter = new FeedReporter();
  /** Roster-bounded reports seen while replaying history: sent once caught up (polish loop 37). */
  private readonly catchUpFeed = new CatchUpFeed();
  /** First frame (performance.now) and the first frame that drew every sprite (see HudSnapshot.artLoading). */
  private artWaitFrom: number | null = null;
  private artReady = false;

  /**
   * `moved`: a real mousemove has reported the pointer position since it entered the canvas. Chromium
   * fires mouseenter when the canvas mounts under a still pointer (e.g. right after START), and edge
   * scrolling from the default (0, 0) would drag the camera off the base into the fogged corner.
   */
  private mouse = { x: 0, y: 0, inside: false, shift: false, moved: false, overHud: false };
  /** performance.now() of the last mouse move (the follow camera holds still while the player points). */
  private mouseMovedMs = 0;
  /** Touch input (phones/tablets): one finger drags the camera or taps, two fingers pinch-zoom. */
  private touch: { x0: number; y0: number; x: number; y: number; t0: number; moved: boolean; box?: boolean } | null = null;
  /** Last single click / tap on an own unit (double-click: select its type on screen). */
  private lastUnitClick: { id: EntityId; atMs: number } | null = null;
  /** Two-finger pinch: start distance and zoom, and the world point under the start midpoint (pan + zoom together). */
  private pinch: { dist: number; zoom: number; anchor: { x: number; y: number } } | null = null;
  /** One-finger pan samples (the last FLING_WINDOW_MS set the fling) and the running fling, screen px/s (render-only). */
  private touchSamples: TouchSample[] = [];
  private fling: { vx: number; vy: number } | null = null;
  /** The last input was a touch: no edge scrolling from a stale "pointer" position. */
  private touchInput = false;
  /** performance.now() of the last touchstart / touchend anywhere (ghost-mouse guard). */
  private lastTouchMs = -Infinity;
  /** The last key, touch, button or move of the mouse, anywhere on the page: a battle that stands still is drawn at full pace for a while. */
  private lastInputMs = -Infinity;
  /** Where the camera stood in the last picture. */
  private readonly stood = { x: 0, y: 0, zoom: 0 };
  /** Controls reference card (UI flag only). */
  private controlsOpen = false;
  private menuOpen = false;
  /** Called when a UI flag the HUD shows changes outside the HUD refresh (e.g. a hotkey). */
  private uiListener: (() => void) | null = null;
  /** Client-only destruction effects and hit flashes (presentation; pruned every frame). */
  private deathFx: DeathFx[] = [];
  /** Superweapon strikes that landed (flash, shockwave, blasts, crater; presentation only). */
  private strikeFx: StrikeFx[] = [];
  /** Power events up to this tick were looked at for strike effects. */
  private strikeSeenTick: number;
  /** A strike landed: the view shakes until this performance.now() (never with reduced motion). */
  private shakeUntilMs = -Infinity;
  /** The running shake's amplitude (world px) and full length (ms): a strike's or a structure's. */
  private shakeAmp = STRIKE_SHAKE_AMP;
  private shakeMs = STRIKE_SHAKE_MS;
  /** Own structures that just finished building (a short ring; presentation only). */
  private completeFx: CompleteFx[] = [];
  /** The one-time weak-matchup hint was shown this match (polish loop 44). */
  private weakMatchupHinted = false;
  /** Touch: unit / target pairs whose weak-matchup notice an attack tap already gave. */
  private readonly weakTapHinted = new Set<string>();
  /** Recent shots and harvester payouts (presentation only; pruned every frame). */
  private shotFx: ShotFx[] = [];
  private droneFx: DroneFx[] = [];
  private droneWords: DroneWord[] = [];
  private incomeFx: IncomeFx[] = [];
  /** The last visible structure destroyed (the end-of-match camera goes there). */
  private lastStructureDeath: { x: number; y: number; ownerId: PlayerId } | null = null;
  /**
   * End-of-match moment (polish loop 44): the camera eases to the deciding spot while the HUD holds the
   * results card back. Null when the match ended during a reload catch-up (no moment then).
   */
  private finishMoment: { fromX: number; fromY: number; toX: number; toY: number; startMs: number; setX: number; setY: number } | null = null;
  private finishLive = false;
  /** The end of the match in 3D, from the deciding explosion up to the globe. */
  private finale: Finale | null = null;
  /** An own strike the camera follows down. */
  private strikeView: StrikeView | null = null;
  /** Where the view was before it went to a strike. */
  private strikeFrom: TilePos | 'map' | null = null;
  /** The key under way has just ended a ride with a strike. */
  private leftRide = false;
  private banner: VictoryBanner | null = null;
  private readonly highlightLog: HighlightLog;
  /** Local nation's creditsHarvested once per game second, the last 60 s (the HUD income rate). */
  private harvestSamples: { tick: number; harvested: number }[] = [];
  /** Enemy remnants (no structures left), recomputed at most every REMNANT_REFRESH_MS. */
  private remnantCache: { atMs: number; tick: number; nations: HudSnapshot['remnants']; units: { x: number; y: number; up: number }[] } | null = null;
  private hitFlash = new Map<EntityId, number>();
  /** Own units just promoted -> when (the rising chevron burst; presentation only). */
  private promoteFx = new Map<EntityId, number>();
  private drag: { x0: number; y0: number; x1: number; y1: number; active: boolean } | null = null;
  /** Middle-button drag pan: the last pointer position (camera moves with the pointer). */
  private panDrag: { x: number; y: number } | null = null;
  /** performance.now() of the last wheel pan (keeps a trackpad gesture panning). */
  private lastWheelPanMs = -Infinity;
  private keys = new Set<string>();
  private lastFrameMs: number | null = null;
  private stalledSinceMs: number | null = null;
  private stallVisible = false;
  private stallBanner: StallBanner = { visible: false, holdUntilMs: 0 };

  private refs = 0;
  private disposeTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  /** Single-player skirmish paused: frame() stops calling loop.update (nothing is sent anywhere). */
  private paused = false;
  /** Unit types on repeat (polish loop 56): topUpRepeats() keeps their producers' queues filled. */
  private readonly repeatTypes = new Set<string>();
  /** Producer id -> sim tick of the last repeat BUILD_UNIT sent to it (it lands inputDelay ticks later). */
  private readonly repeatSentTick = new Map<EntityId, number>();
  /** `${producerId}:${unitTypeId}` -> sim tick of the last repeat BUILD_UNIT of that type there (fair turns). */
  private readonly repeatTypeSentTick = new Map<string, number>();
  private repeatCheckMs = 0;
  /**
   * Polish loop 58: repeat spent every $700 as it came in, so the bank never reached a $2,000 building.
   * It keeps back the price of the structure Field Orders shows (setRepeatGoal) or one just refused for
   * funds, and pauses while a structure is being placed. `repeatSavingFor` names the structure (HUD chip).
   */
  private repeatGoal: string | null = null;
  /** The building the line of Field Orders on screen asks for; B puts it up from the seat. */
  private orderBuild: string | null = null;
  private orderTrain: { unitId: string; count: number } | null = null;
  private orderDefend = false;
  private fundsRefusal: { typeId: string; tick: number } | null = null;
  private repeatSavingFor: string | null = null;
  /** The player left this skirmish (endLocally): paused for good, keys ignored. */
  private endedLocally = false;
  /** Simple controls (setting): left-click on ground / enemy orders the selection, right-click moves them without a fight. */
  private simpleControls = false;
  /** A unit order (MOVE / ATTACK / LOAD / UNLOAD) went out this match. */
  private orderGiven = false;
  readonly touchLessons = new TouchLessons();
  private readonly colorByOwner = new Map<PlayerId, string>();
  /** Nations played by skirmish bots (no declared AI seat), for the Players drawer's AI policy hint. */
  private readonly skirmishAiNations: ReadonlySet<PlayerId>;
  /** The superweapon hold (DifficultyProfile.superweaponFromTick) of each AI nation, skirmish bot or online AI seat. */
  private readonly aiSuperweaponFromTick = new Map<PlayerId, number>();
  private readonly aiLevel = new Map<PlayerId, AIDifficultyId>();
  /** Replaying the relay's tick history after a page-reload rejoin (presentation hooks muted). */
  private catchingUp = false;
  /** It was kept before an update of the game: said once, in its first tick. */
  private startsAgain = false;
  /** A battle against bots: the host in this page, whose diary outlives a reload. */
  private readonly host: SkirmishHost | null;

  constructor(config: MatchConfig, localSeatId: PlayerId, bots?: readonly SkirmishBot[]) {
    this.config = config;
    this.localSeatId = localSeatId;
    this.localNationId = nationOfSeat(config, localSeatId);
    this.sim = new Simulation(config);
    this.offline = !!bots;
    // Skirmish bots play through implicit seats; their nations' AI policy is shown in the Players drawer.
    this.skirmishAiNations = new Set((bots ?? []).map((b) => this.sim.nationOfSeat(b.playerId)?.id ?? b.playerId));
    for (const b of bots ?? []) {
      const id = this.sim.nationOfSeat(b.playerId)?.id ?? b.playerId;
      this.aiLevel.set(id, b.difficulty);
      this.aiSuperweaponFromTick.set(id, AI_DIFFICULTIES[b.difficulty]?.superweaponFromTick ?? 0);
    }
    for (const p of config.players) {
      if (p.control !== 'ai') continue;
      const level = isAIDifficultyId(p.aiDifficulty) ? p.aiDifficulty : 'normal';
      this.aiLevel.set(p.id, level);
      this.aiSuperweaponFromTick.set(p.id, AI_DIFFICULTIES[level].superweaponFromTick);
    }
    const relay = getRelay();
    // Skirmish: an in-process host plays the relay's role and runs the AI seats.
    this.startsAgain = !!bots && diaryOutdated(config.matchId);
    this.host = bots ? new SkirmishHost(this.sim, localSeatId, bots, loadDiary(config.matchId)) : null;
    const transport: LockstepTransport = this.host ?? {
          drainTicks: () => relay.drainTicks(),
          submit: (tick, commands) => relay.submitCommands(tick, commands),
          ack: (tick, checksum, parts) => relay.send({ type: 'TICK_ACK', tick, checksum, parts }),
        };
    this.loop = new LockstepLoop(this.sim, transport, localSeatId);
    // A reloaded skirmish keeps the speed picked in it (startSkirmish resets it to 1x for every new match;
    // online stays at 100: setSpeedPct ignores it).
    if (this.offline) this.loop.setSpeedPct(loadProfile().prefs.skirmishSpeedPct);
    this.dipPrev = takeDiplomacySnapshot(this.sim);
    this.loop.onStepped = (_tick, commands) => this.afterStep(commands);
    this.crisis = config.theatre
      ? new CrisisDesk({
          sim: this.sim,
          seatId: localSeatId,
          issue: (cmd) => this.issue(cmd),
          notice: (text) => this.notice(text),
          refuse: (text) => this.explainUnavailable(text),
          place: (typeId) => this.startPlacement(typeId, true),
          look: () => this.viewTile(),
          goTo: (at, ids) => this.goTo(at, ids),
          ride: (id) => {
            const e = this.sim.getEntity(id);
            if (!e) return;
            this.goTo({ x: Math.floor(e.x / SUBTILES_PER_TILE), y: Math.floor(e.y / SUBTILES_PER_TILE) }, [id]);
            this.views.ride('third');
          },
          drones: { aim: () => this.aimFromList(), tally: () => this.droneWatch.tally },
          remove: (seat) => void (this.offline || getRelay().send({ type: 'KICK', seat })),
          cue: (what) => getAudio().playUi(what === 'talk' ? 'ui_talk' : 'ui_request'),
          listBeside: () => !window.matchMedia(NARROW_QUERY).matches,
        })
      : null;
    this.memory = new FogMemory(this.localNationId);
    this.highlightLog = new HighlightLog(this.sim, this.localNationId, localSeatId);
    this.views = new ViewControl({
      sim: this.sim,
      seatId: localSeatId,
      nationId: this.localNationId,
      cam: this.cam,
      aiming: () => !!this.crisis?.armedCard,
      asksWhat: (x, y, reach) => this.markPlate.tap(this.crisis?.now() ?? null, this.views.battle?.markOnGlobe(x, y, reach) ?? null, performance.now()),
      canvas: () => this.canvas,
      send: (cmd) => this.canSend() && gateCommand(this.sim, this.localSeatId, this.localNationId, cmd) === null && this.loop.issue(cmd),
      lag: () => this.loop.lag,
      order: (cmd, spoken) => {
        const sent = spoken ? this.issue(cmd, 'squad') : this.canSend() && gateCommand(this.sim, this.localSeatId, this.localNationId, cmd) === null && this.loop.issue(cmd);
        if (sent && 'unitIds' in cmd) this.leaveAttack(cmd.unitIds as EntityId[]);
        return sent;
      },
      stepBuild: () => this.stepRide(),
      closeBuild: () => {
        const keys = this.deckArmed;
        this.releaseDeck();
        return keys;
      },
      building: () => this.deckArmed,
      padBuild: (act) => this.padDeck(act),
      padCommand: (pad, dt) => this.padCommand(pad, dt),
      deploy: () => this.deploySelected(),
      unload: () => this.unloadSelected(),
      menuUp: () => this.menuOpen,
      pressStart: () => (this.pausedNow && !this.menuOpen ? this.togglePause(false) : this.toggleMenu()),
      mapReady: () => {
        if (!this.minimapOpen()) this.radarOfflineRefusal();
        return this.minimapOpen();
      },
      buildNext: () => {
        if (!this.crisis) return this.buildNext();
        this.views.leave();
        if (this.crisis.openPanel !== 'cabinet') this.crisis.setPanel('cabinet');
      },
      release: (unitId) => {
        if (this.sim.state.phase === 'running' && !this.catchingUp) this.loop.issue({ type: 'RELEASE_UNIT', unitId });
      },
      landmarks: () => this.landmarks(),
      outing: () => this.outing(),
      ended: (eventId) => this.eventEnd(eventId),
      driveKey: () => (this.touchInput || window.matchMedia('(pointer: coarse)').matches ? null : this.views.onPad ? PAD.course.name : 'R'),
      alertPlace: () => this.alertPlace(),
      baseAttack: () => this.baseAttack(),
      graver: (of) => this.graverAlert(of),
      sees: (e) => isEntityVisibleTo(this.sim, this.viewVisibility(), this.localNationId, e),
      selectedUnits: () => this.selectedOwnUnits(),
      driveable: () => this.ownCommandableUnits(() => true),
      ridable: () => {
        const own = this.ownCommandableUnits(() => true);
        if (own.length || !this.crisis) return own;
        const all = ownEntities(this.sim, this.localNationId).filter((e) => e.kind === 'unit' && e.hp > 0 && e.transportId === null);
        const far = all.filter((e) => e.naval || this.sim.getUnitDef(e)?.category === 'aircraft');
        return far.length ? far : all;
      },
      commander: (e) => {
        if (!this.crisis || this.canCommand(e)) return null;
        const chair = heldChairs(unitDutyOf(this.sim, e))[0];
        return chair ? `the ${CHAIR_SHORT[chair]} chair` : 'another chair';
      },
      rideStrike: (commands) => {
        // The Air Forces have launchers to sit in, but what they send is what they want to see.
        if (commands && (this.roles & ARMY_CHAIRS || !this.crisis)) return false;
        // The same key again goes on to a ship.
        const again = this.leftRide || !!this.strikeView?.rides;
        this.leftRide = false;
        if (again) return false;
        const ride = this.crisis?.nextRide(this.crisis.strikeOrdered);
        if (!ride) {
          if (this.crisis?.strikeOrdered) this.notice('Your strike is just leaving: press V again');
          return !!this.crisis?.strikeOrdered;
        }
        this.watchStrike(ride, true);
        this.notice(`You fly along with ${ride.what}`);
        return true;
      },
      attackers: () => {
        const units = this.liveAttackGroup().filter((e) => this.canCommand(e));
        const front = units.length ? followFocus(this.marchPoints(units), this.attackTarget, FOLLOW_CLUSTER_TILES) : null;
        return front && { units, front };
      },
      quiet: () => !this.attackGroup.length && !this.retreat && !this.fight() && !this.latestPlacedAlert(ATTACK_ALERT_KINDS),
      airlift: (unitId, near) => this.airliftRidden(unitId, near),
      flightBack: () => this.flightBack(),
      select: (id) => {
        this.selection.clear();
        this.selection.add(id);
      },
      centerOnTile: (x, y) => this.centerOnTile(x, y),
      centerOnHome: () => this.centerOnHome(),
      canvasPoint: (ev) => this.canvasPoint(ev),
      notice: (text) => this.notice(text),
      changed: () => this.uiListener?.(),
      reducedMotion: reducedMotionNow,
    });
    this.audio = new MatchAudio(
      this.sim,
      this.localNationId,
      localSeatId,
      (sx, sy, up) => {
        // From a unit, sounds are placed around it as if seen from above: the map's compass, not the view's.
        const cam = this.views.pilot ? { ...this.cam, projection: undefined } : this.cam;
        const s = gridToScreen(cam, sx / SUBTILES_PER_TILE, sy / SUBTILES_PER_TILE);
        return { x: s.x, y: s.y - flatUp(up) * this.cam.zoom, viewW: this.cam.viewW, viewH: this.cam.viewH };
      },
      {
        // Presentation only (never read by the sim): explosions, scorch marks, hit flashes.
        drawnUp: (e) => this.drawnUp(e),
        destroyed: (x, y, size, tileW, tileH, air, up, ownerId) => {
          const now = this.pictureMs();
          this.deathFx.push({ x, y, size, tileW, tileH, air, up, bornMs: now });
          if (size === 'large' && ownerId) this.lastStructureDeath = { x, y, ownerId };
          // Polish loop 49: a building falling on screen punches the view (smaller than a superweapon's).
          if (size === 'large' && !this.catchingUp && !reducedMotionNow()) {
            const p = gridToScreen(this.cam, x / SUBTILES_PER_TILE, y / SUBTILES_PER_TILE);
            if (p.x >= 0 && p.y >= 0 && p.x <= this.cam.viewW && p.y <= this.cam.viewH && now + STRUCTURE_SHAKE_MS > this.shakeUntilMs) {
              this.shakeUntilMs = now + STRUCTURE_SHAKE_MS;
              this.shakeAmp = STRUCTURE_SHAKE_AMP;
              this.shakeMs = STRUCTURE_SHAKE_MS;
            }
          }
        },
        hit: (id) => this.hitFlash.set(id, this.pictureMs()),
        completed: (x, y, tileW, tileH) => this.completeFx.push({ x, y, tileW, tileH, bornMs: this.pictureMs() }),
        promoted: (id) => this.promoteFx.set(id, this.pictureMs()),
        income: (x, y, amount) => this.incomeFx.push({ x, y, amount, bornMs: this.pictureMs() }),
        shot: (shooter, target) => {
          this.armyHit(shooter, target);
          const at = entityCenter(target);
          this.pushShot(shooter, target, at.x, at.y, hitUp(target, this.drawnUp(target)));
        },
        groundShot: (shooter, at) => this.pushShot(shooter, null, at.x, at.y, 0),
        // Polish loop 47: the player never learned what a superweapon strike did.
        strikeReport: (text) => this.notice(text, STRIKE_REPORT_MS),
      },
    );
    this.droneWatch = new DroneWatch(this.sim, this.localNationId);
    this.strikeSeenTick = this.sim.state.tick;
    for (const p of this.sim.state.players) this.colorByOwner.set(p.id, slotColor(this.displaySlot(p.slot)));
    // Polish loop 59: the colour mode is a saved preference, on by default for newcomers (as Simple controls).
    const newcomer = finishedCount(loadHistory().filter((e) => e.id !== config.matchId)) < NEWCOMER_MATCHES;
    this.relationColors = relationColoursOn(relationColours.get(), newcomer);
    this.trainedArmyCount(); // snapshot the starting army before any tick
    this.centerOnHome();
  }

  /** Own / ally / enemy palette instead of faction colours (presentation only; never in React state). */
  private relationColors = false;

  colorOf = (ownerId: PlayerId): string => {
    const faction = this.colorByOwner.get(ownerId);
    if (faction === undefined) return '#9ca3af'; // neutral / unknown
    return this.relationColors ? RELATION_COLORS[relationOf(this.sim, this.localNationId, ownerId)] : faction;
  };

  /** Flip (or set) the own / ally / enemy colour mode (C key or the legend toggle); the choice is saved. */
  toggleRelationColors(on = !this.relationColors): void {
    if (on === this.relationColors) return;
    this.relationColors = on;
    relationColours.set(on);
  }

  /**
   * Team colour slot as drawn in this match (presentation only): the local nation always shows slot 0's
   * colour (blue) and the nation in slot 0 takes the local slot's colour, so 'you' are never drawn in
   * red, the enemy marker colour (polish loop 59: every online guest in slot 1 commanded red units).
   */
  private displaySlot(slot: number): number {
    return displaySlot(slot, this.sim.state.players.find((p) => p.id === this.localNationId)?.slot);
  }

  /** The colour mode the unit sprites were asked for in; null = in none: the 3D battlefield needs no sprites. */
  private spritesFor: boolean | null = null;

  /** Rasterize every unit sprite each nation can field, in its current colour (own nation first). Asked by every frame drawn in 2D. */
  private prewarmUnitColours(): void {
    if (this.spritesFor === this.relationColors) return;
    this.spritesFor = this.relationColors;
    const players = [...this.sim.state.players].sort((a, b) => Number(b.id === this.localNationId) - Number(a.id === this.localNationId));
    prewarmUnitArt(players.flatMap((p) => p.techTree.unitIds.map((typeId) => ({ typeId, color: this.colorOf(p.id) }))));
  }

  // -------------------------------------------------------------------------
  // Role gating (backlog M3.2). Roles are read live from sim.state.seats on every use.
  // -------------------------------------------------------------------------

  /** The roles the local seat holds right now. */
  private get roles(): RoleMask {
    return seatRoles(this.sim, this.localSeatId);
  }

  private get duty(): ReturnType<typeof dutiesOf> {
    return dutiesOf(this.sim);
  }

  /** "Held by <name> (<title>)" for the roles in `mask`. */
  private heldByText(mask: RoleMask): string {
    // A defeated nation (or a finished match) holds no roles any more: say why plainly, not in role jargon.
    if (this.sim.state.phase !== 'running') return 'Battle over';
    if (this.sim.findPlayer(this.localNationId)?.defeated) return 'Defeated';
    return heldBy(this.sim, this.localSeatId, mask) ?? 'Not permitted';
  }

  /** Net power of `me`'s structures still being built (they join the grid when complete). */
  private pendingPower(me: PlayerState): number {
    let net = 0;
    for (const e of this.sim.state.entities) {
      if (e.kind !== 'structure' || e.ownerId !== me.id || e.complete || e.hp <= 0) continue;
      net += me.techTree.structures[e.typeId]?.power ?? 0;
    }
    return net;
  }

  /** Name of the one own power-changing structure under construction (null: none or several). */
  private pendingPowerName(me: PlayerState): string | null {
    let name: string | null = null;
    for (const e of this.sim.state.entities) {
      if (e.kind !== 'structure' || e.ownerId !== me.id || e.complete || e.hp <= 0) continue;
      const def = me.techTree.structures[e.typeId];
      if (!def?.power) continue;
      if (name !== null) return null;
      name = def.name;
    }
    return name;
  }

  /** Fingers, before the first touch too: what a hint says to press. */
  private get byTouch(): boolean {
    return this.touchInput || (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
  }

  /** Why an order is refused while paused, worded for the input in use (touch has no P key). */
  private pausedRefusal(): string {
    if (this.views.onPad) return PAUSED_REFUSAL_PAD;
    return this.byTouch ? PAUSED_REFUSAL_TOUCH : PAUSED_REFUSAL;
  }

  /** Refuse an action on role grounds: a short HUD hint plus the invalid-action blip. */
  private refuse(text: string): void {
    this.hint = { text, atMs: performance.now() };
    this.audio.invalidAction();
  }

  /** How many of a kind stand in one queue. */
  private readonly queuedIn = (producerId: EntityId, unitTypeId: string): number =>
    this.sim.getEntity(producerId)?.productionQueue.filter((u) => u === unitTypeId).length ?? 0;

  /** A training order ran and the simulation dropped it: its number leaves the card, and the reason is said. */
  private sayWhyNotQueued(o: QueueOrder): void {
    if (o.type !== 'BUILD_UNIT' || this.queuedIn(o.producerId, o.unitTypeId) > o.had) return;
    const me = this.sim.findPlayer(this.localNationId);
    const def = me?.techTree.units[o.unitTypeId];
    if (!me || me.defeated || !def) return;
    const e = this.sim.getEntity(o.producerId);
    if (!e || e.hp <= 0) return this.refuse(`${def.name} not queued: its ${me.techTree.structures[def.producedBy]?.name ?? 'factory'} is gone`);
    const why = this.sim.getBuildableUnits(me.id).find((b) => b.def.id === def.id);
    if (why && !why.available && why.reason !== 'Insufficient funds') this.refuse(`${def.name} not queued: ${why.reason}`);
    else if (this.sim.queueRoomFor(this.localSeatId, o.producerId).room <= 0) this.refuse(`${def.name} not queued: the queue is full`);
  }

  /** A locked build tile was clicked: show why (HUD hint + refusal cue) right away. */
  explainUnavailable(reason: string): void {
    this.refuse(reason);
    this.uiListener?.();
  }

  /** True when the local seat may command this unit (own, alive, its duty in the seat's roles). */
  private canCommand(e: Entity): boolean {
    return mayCommandUnit(this.sim, this.roles, this.localNationId, e);
  }

  /** Own unit selected for info only (another seat commands it): the renderer draws a lock icon. */
  lockedOf = (e: Entity): boolean => e.kind === 'unit' && e.ownerId === this.localNationId && !this.canCommand(e);

  // -------------------------------------------------------------------------
  // Diplomacy, staff and spend log (backlog M3.4). Read-only observers of the simulated ticks plus
  // small command senders; every command still goes through issue() (role pre-check).
  // -------------------------------------------------------------------------

  /** Called by the LockstepLoop after each simulated tick with the commands it ran. */
  /** Tick at which the match finished, and the stats then: the results card and record stay frozen. */
  private finishTick: number | null = null;
  /** The last relay WAITING and performance.now() when it arrived (grace countdown); UI only. */
  private waitingSeen: { msg: object; atMs: number } | null = null;
  private finalStats: MatchStatsRow[] | null = null;
  /** Local funds when the match finished: the HUD behind the results stops counting (online sims keep ticking). */
  private finalCredits: number | null = null;

  private afterStep(commands: readonly GameCommand[]): void {
    if (this.startsAgain) {
      this.startsAgain = false;
      // One thing at a time: how fast it runs stands on the clock.
      this.speedNoticed = true;
      this.notice('The game was updated, so this battle starts again from its beginning', 10_000);
    }
    this.crisis?.afterStep(this.catchingUp, this.config.tickRateHz > 0 ? this.config.tickRateHz : TICK_RATE_HZ);
    if (!this.catchingUp) this.views.afterStep(performance.now());
    if (this.pendingSells.size) this.settleSells(commands);
    for (const o of this.onTheWay.settle(commands, this.localSeatId, this.sim.tick, this.queuedIn)) this.sayWhyNotQueued(o);
    // What the player bought, placed or took back shows in the tick in which it happens.
    if (!this.catchingUp && commands.some((c) => c.playerId === this.localSeatId && SHOWN_WHEN_RUN.has(c.type))) this.uiListener?.();
    if (this.pendingDeployId !== null) {
      const u = this.sim.getEntity(this.pendingDeployId);
      if (!u || u.hp <= 0 || !this.selection.has(u.id)) this.pendingDeployId = null;
      else if (u.order === 'idle') {
        this.pendingDeployId = null;
        this.deploySelected();
      }
    }
    if (this.driveDeploy !== null) {
      const d = this.driveDeploy;
      const u = this.sim.getEntity(d.id);
      if (!u || u.hp <= 0 || u.ownerId !== this.localNationId) this.driveDeploy = null;
      else if (u.order !== 'idle') d.moved = true;
      else if (d.moved || this.sim.state.tick - d.sinceTick > DRIVE_DEPLOY_START_TICKS) {
        this.driveDeploy = null;
        if (!this.tryDeployAt(u)) this.refuse('No room to deploy here: move the MCV to open ground');
        this.uiListener?.();
      }
    }
    this.stepDrones();
    if (this.finishTick === null) this.highlightLog.afterStep();
    if (this.finishTick === null && this.sim.state.phase === 'finished') {
      this.finishTick = this.sim.state.tick;
      this.finalStats = this.matchStats();
      this.finalCredits = this.sim.findPlayer(this.localNationId)?.credits ?? null;
      this.finishLive = !this.catchingUp;
      this.views.leave();
      // 'You have the wheel' stood over the word DEFEAT.
      this.hint = null;
      if (this.finishLive) this.startFinishMoment();
      else if (this.views.away) this.views.toCommand(null);
      // Nothing left to aim: drop stale attack-move / placement / power / tool / ping modes.
      this.attackMoveArmed = false;
      this.pingArmed = false;
      this.plainMoveArmed = false;
      this.dronesArmed = false;
      this.powerTarget = null;
      this.crisis?.disarm();
      this.cancelPlacement();
      if (this.mode !== 'normal') this.exitCursorMode();
    }
    const next = takeDiplomacySnapshot(this.sim);
    // World Crisis tells of its chairs through its own news.
    const events = this.config.theatre ? [] : diplomacyEvents(this.dipPrev, next, commands, this.localNationId, this.localSeatId);
    this.dipPrev = next;
    const rights = this.canActDiplomacy() ? 2 : this.canSuggest() ? 1 : 0;
    const rightsChanged = this.offerRights !== null && rights !== this.offerRights;
    this.offerRights = rights;
    // Replayed history (reload rejoin): no toasts for proposals long since answered.
    if (!this.catchingUp) {
      for (const ev of events) this.emitDiplomacy(ev);
      if (rightsChanged) this.reemitOffers();
    }
    // Replayed history: the old page reported these moments, but the feed keys count superweapon
    // fires and captures, so the reporter's counters must follow every replayed tick (output dropped).
    // Polish loop 37: match_over / player_defeated are kept (a parked seat never reported them).
    else if (!this.offline) this.catchUpFeed.replayed(this.feedReporter.observe(this.sim.state));
    const hz = this.config.tickRateHz > 0 ? this.config.tickRateHz : 20;
    const tick = this.sim.state.tick;
    if (tick % hz === 0) {
      const harvested = this.sim.findPlayer(this.localNationId)?.creditsHarvested ?? 0;
      this.harvestSamples.push({ tick, harvested });
      while (this.harvestSamples.length && tick - this.harvestSamples[0].tick > 60 * hz) this.harvestSamples.shift();
    }
    const spent = spendEntries(this.sim, commands, this.localNationId, this.spendSeq);
    if (spent.length) {
      this.spendSeq += spent.length;
      this.spendLog = [...spent.reverse(), ...this.spendLog].slice(0, SPEND_LOG_MAX);
    }
  }

  private catchUpProgress(): HudSnapshot['catchUp'] {
    const target = this.replayTarget();
    if (target < 0) return null;
    const done = Math.max(0, this.sim.tick + 1);
    const hz = this.config.tickRateHz > 0 ? this.config.tickRateHz : 20;
    return { percent: Math.min(99, Math.floor((done * 100) / (target + 1))), secondsLeft: Math.ceil((target - this.sim.tick) / hz) };
  }

  /**
   * Hands a diplomacy event to the toasts with its offer time in wall seconds (polish loop 39: at 2x
   * a 60 s offer lapsed after 30 s while its toast still counted; paused, the toast ran out and took
   * Accept with it while the offer still stood). Offers are remembered until their key is settled.
   */
  private emitDiplomacy(ev: DiplomacyEvent): void {
    for (const key of ev.clears ?? []) this.liveOffers.delete(key);
    // Answerable offers only: their toast lasts as long as the offer (a sent proposal's is brief).
    if (ev.expiresInS !== undefined && (ev.kind === 'proposal_in' || ev.kind === 'proposal_group')) {
      const hz = this.config.tickRateHz > 0 ? this.config.tickRateHz : 20;
      this.liveOffers.set(ev.key, { ev, lapseTick: this.sim.tick + ev.expiresInS * hz });
    } else this.liveOffers.delete(ev.key);
    this.sendDiplomacy(ev, ev.expiresInS);
  }

  private sendDiplomacy(ev: DiplomacyEvent, gameS: number | undefined): void {
    const out: DiplomacyEvent =
      gameS === undefined
        ? ev
        : this.pausedNow || this.offersStalled
          ? { ...ev, expiresInS: gameS, frozen: true }
          : { ...ev, expiresInS: (gameS * 100) / (this.offline ? this.loop.speedPct : 100) };
    for (const fn of this.dipListeners) fn(out);
  }

  /** Pause, resume, a speed change or a lockstep stall: the open offer toasts get their wall-clock time again. */
  reemitOffers(): void {
    const hz = this.config.tickRateHz > 0 ? this.config.tickRateHz : 20;
    for (const [key, o] of [...this.liveOffers]) {
      const left = Math.ceil((o.lapseTick - this.sim.tick) / hz);
      if (left <= 0) this.liveOffers.delete(key);
      else this.sendDiplomacy({ ...o.ev, reemit: true }, left);
    }
  }

  /**
   * Online lockstep stall shown (WAITING FOR ...): offers count in game time, so their toasts freeze
   * with the game clock and restart from the game seconds left once it runs again (playtest 8: the
   * toast kept counting through a 15 s stall and vanished while the panel still offered ACCEPT).
   */
  private offersStalled = false;
  private setOffersStalled(stalled: boolean): void {
    if (this.offersStalled === stalled) return;
    this.offersStalled = stalled;
    this.reemitOffers();
  }

  /** Subscribe to diplomacy / staff events (DiplomacyToasts). Returns unsubscribe. */
  onDiplomacyEvent(fn: (ev: DiplomacyEvent) => void): () => void {
    this.dipListeners.add(fn);
    return () => this.dipListeners.delete(fn);
  }

  /** The match has a diplomacy mode (the Players drawer is shown). */
  get diplomacyEnabled(): boolean {
    return this.config.diplomacy !== undefined && this.config.theatre === undefined;
  }

  /** The local seat may send diplomacy commands right now (holds President). */
  canActDiplomacy(): boolean {
    return (this.roles & ROLE_PRESIDENT) !== 0;
  }

  /** Online seats without President can suggest a move to their President (nation chat). */
  canSuggest(): boolean {
    if (this.offline || this.canActDiplomacy()) return false;
    return nationSeats(this.sim, this.localSeatId).some((s) => s.active && s.id !== this.localSeatId && (s.roles & ROLE_PRESIDENT) !== 0);
  }

  private nationName(id: PlayerId): string {
    return whoIs(named(this.sim.state.players), id);
  }

  proposeAlliance(to: PlayerId): boolean {
    return this.issue({ type: 'PROPOSE_ALLIANCE', to });
  }

  respondAlliance(from: PlayerId, accept: boolean): boolean {
    return this.issue({ type: 'RESPOND_ALLIANCE', from, accept });
  }

  cancelProposal(to: PlayerId): boolean {
    return this.issue({ type: 'CANCEL_PROPOSAL', to });
  }

  vetoProposal(to: PlayerId): boolean {
    return this.issue({ type: 'VETO_PROPOSAL', to });
  }

  leaveAlliance(): boolean {
    return this.issue({ type: 'LEAVE_ALLIANCE' });
  }

  /**
   * "Suggest to President": a nation-channel chat line (online only; render-only, never in the sim).
   * `action` names the move, e.g. suggest('accept', 'n-germany').
   */
  suggestToPresident(action: 'propose' | 'accept' | 'decline' | 'cancel' | 'veto' | 'leave', nationId?: PlayerId): boolean {
    if (!this.canSuggest()) return false;
    // The country, as the offer pin and the Players drawer name it.
    const who = nationId ? nationCalled(named(this.sim.state.players), nationId) : '';
    const text =
      action === 'propose'
        ? `${SUGGESTION_PREFIX}propose an alliance to ${who}.`
        : action === 'accept'
          ? `${SUGGESTION_PREFIX}accept ${who}'s alliance proposal.`
          : action === 'decline'
            ? `${SUGGESTION_PREFIX}decline ${who}'s alliance proposal.`
            : action === 'cancel'
              ? `${SUGGESTION_PREFIX}withdraw our proposal to ${who}.`
              : action === 'veto'
                ? `${SUGGESTION_PREFIX}veto the alliance with ${who}.`
                : `${SUGGESTION_PREFIX}leave the alliance.`;
    if (getRelay().chatRoom() < 1) {
      this.hint = { text: 'Slow down: suggestion not sent. Try again in a few seconds', atMs: performance.now() };
      return false;
    }
    getRelay().sendChat(text, 'nation');
    this.hint = { text: 'Suggestion sent to your President', atMs: performance.now() };
    return true;
  }

  /** President: hand role `key` to seat `seatId` of the local nation (ASSIGN_ROLE). */
  assignRole(seatId: PlayerId, key: RoleKey): boolean {
    if (!isRoleKey(key)) return false;
    return this.issue({ type: 'ASSIGN_ROLE', seat: seatId, role: ROLE_KEY_BITS[key] });
  }

  /** Take role `key` when its holder left or has been idle (CLAIM_VACANT_ROLE). */
  claimVacantRole(key: RoleKey): boolean {
    if (!isRoleKey(key)) return false;
    return this.issue({ type: 'CLAIM_VACANT_ROLE', role: ROLE_KEY_BITS[key] });
  }

  /**
   * Cancel item `index` (of type `unitTypeId`, as the player clicked it) of a producer's queue
   * (queue list ✕). `index` comes from a HUD snapshot up to 250 ms old, so the clicked type is
   * what counts (polish loop 34: the live queue[index] could be another type); the engine
   * resolves it by type again when the command runs.
   */
  cancelQueueItem(producerId: EntityId, index: number, unitTypeId: string): void {
    const p = this.sim.getEntity(producerId);
    if (!p || p.ownerId !== this.localNationId) return;
    const q = p.productionQueue;
    if (!q.includes(unitTypeId)) return; // already finished or cancelled
    const may = (k: number) => q[k] === unitTypeId && mayCancelQueueItem(this.sim, this.localSeatId, p, k);
    // The clicked slot if it still holds that type, else (the queue moved) the last item of that
    // type this seat may cancel, as the engine resolves it.
    let ok = may(index);
    for (let k = q.length - 1; !ok && k >= 0; k--) ok = may(k);
    if (!ok) {
      this.refuse(`Queued by another seat · ${this.heldByText(ROLE_PREMIER | ROLE_PRESIDENT)}`);
      return;
    }
    this.stopRepeatOnCancel(unitTypeId, producerId);
    if (this.issue({ type: 'CANCEL_QUEUE_ITEM', producerId, index, unitTypeId })) this.audio.unitCancelled();
    this.uiListener?.();
  }

  /** Broke: nothing in the queues of this seat's factories spends the last money, and no Repeat fills them again. */
  cancelQueues(): void {
    this.repeatTypes.clear();
    let n = 0;
    for (const p of this.sim.state.entities) {
      if (p.kind !== 'structure' || p.hp <= 0 || p.ownerId !== this.localNationId) continue;
      for (let index = p.productionQueue.length - 1; index >= 0; index--) {
        if (!mayCancelQueueItem(this.sim, this.localSeatId, p, index)) continue;
        if (this.issue({ type: 'CANCEL_QUEUE_ITEM', producerId: p.id, index, unitTypeId: p.productionQueue[index] })) n++;
      }
    }
    if (!n) return this.audio.invalidAction();
    this.audio.unitCancelled();
    this.notice(`${n} queued ${n === 1 ? 'unit' : 'units'} cancelled`);
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  /** Attach to a canvas: input listeners, resize handling, rAF loop. Returns detach. */
  attach(canvas: HTMLCanvasElement): () => void {
    // A disposed controller (its route was hidden and came back, e.g. browser Back with Cache
    // Components) never restarts: the caller replaces it or shows that the match ended.
    if (this.disposed) return () => {};
    this.detach();
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    if (this.host) this.detachFns.push(keepDiary(this.config.matchId, this.host.diary, () => this.sim.state.phase === 'running'));
    this.phone = window.matchMedia('(pointer: coarse)');
    const on = <K extends keyof HTMLElementEventMap>(
      target: HTMLElement,
      type: K,
      fn: (ev: HTMLElementEventMap[K]) => void,
      opts?: AddEventListenerOptions,
    ) => {
      target.addEventListener(type, fn as EventListener, opts);
      this.detachFns.push(() => target.removeEventListener(type, fn as EventListener, opts));
    };
    const onWin = <K extends keyof WindowEventMap>(type: K, fn: (ev: WindowEventMap[K]) => void) => {
      window.addEventListener(type, fn as EventListener);
      this.detachFns.push(() => window.removeEventListener(type, fn as EventListener));
    };

    // Playtest 11 (phone): after a long hide the GPU dropped the canvases' backing store and the
    // battlefield stayed black (a rematch drew untextured): rebuild the art caches when the canvas
    // context comes back, or on return from a long hide or a lost sprite canvas.
    const rebuildArt = () => {
      dropRasterCache();
      dropRenderCaches();
      this.ctx = canvas.getContext('2d');
    };
    if (rasterCacheLost()) rebuildArt();
    canvas.addEventListener('contextrestored', rebuildArt);
    this.detachFns.push(() => canvas.removeEventListener('contextrestored', rebuildArt));
    let hiddenAt = document.hidden ? performance.now() : null;
    const onArtVisibility = () => {
      if (document.hidden) {
        hiddenAt ??= performance.now();
        return;
      }
      const long = hiddenAt !== null && performance.now() - hiddenAt >= LONG_HIDE_REBUILD_MS;
      hiddenAt = null;
      const ctx = this.ctx as (CanvasRenderingContext2D & { isContextLost?: () => boolean }) | null;
      if (long || rasterCacheLost() || ctx?.isContextLost?.() === true) rebuildArt();
    };
    document.addEventListener('visibilitychange', onArtVisibility);
    this.detachFns.push(() => document.removeEventListener('visibilitychange', onArtVisibility));

    // Compatibility mouse events a browser fires after a touch elsewhere (e.g. a minimap tap in the
    // phone drawer that closes on touchend, so the emulated click lands on the battlefield) are
    // ghosts: they cleared the selection with a desktop hint (playtest 5).
    onWin('touchstart', () => (this.lastTouchMs = performance.now()));
    onWin('touchend', () => (this.lastTouchMs = performance.now()));
    const stir = () => (this.lastInputMs = performance.now());
    // Before anybody can keep the event to himself.
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'keydown', 'keyup', 'resize'] as const) {
      window.addEventListener(type, stir, { capture: true, passive: true });
      this.detachFns.push(() => window.removeEventListener(type, stir, { capture: true }));
    }
    const ghost = () => performance.now() - this.lastTouchMs < GHOST_MOUSE_MS;
    on(canvas, 'mousedown', (ev) => {
      if (ghost()) return;
      this.onMouseDown(ev);
      this.answer();
    });
    // Browsers only allow audio after a gesture; any click/key in the match unlocks it.
    onWin('pointerdown', () => getAudio().unlock());
    this.audio.start();
    on(canvas, 'mouseenter', (ev) => {
      if (ghost()) return;
      const p = this.canvasPoint(ev);
      this.mouse.x = p.x;
      this.mouse.y = p.y;
      this.mouse.inside = true;
      this.mouse.moved = false;
      this.touchInput = false;
    });
    on(canvas, 'mouseleave', () => {
      this.mouse.inside = false;
      this.mouse.moved = false;
    });
    const onLeaveWindow = () => (this.mouse.overHud = false);
    document.documentElement.addEventListener('mouseleave', onLeaveWindow);
    this.detachFns.push(() => document.documentElement.removeEventListener('mouseleave', onLeaveWindow));
    on(canvas, 'contextmenu', (ev) => ev.preventDefault());
    // Mouse back / forward buttons (X1 / X2) over the battlefield must not navigate away: online,
    // leaving the page forfeits the seat. Chromium navigates on their mouseup / auxclick.
    const noNavButton = (ev: MouseEvent) => {
      if (ev.button === 3 || ev.button === 4) ev.preventDefault();
    };
    on(canvas, 'mouseup', noNavButton);
    on(canvas, 'auxclick', noNavButton);
    on(canvas, 'wheel', (ev) => this.onWheel(ev), { passive: false });
    on(canvas, 'touchstart', (ev) => this.onTouchStart(ev), { passive: false });
    if (this.crisis) for (const kind of ['pointerdown', 'keydown'] as const) onWin(kind, () => this.atTheDesk());
    on(canvas, 'touchmove', (ev) => this.onTouchMove(ev), { passive: false });
    on(canvas, 'touchend', (ev) => {
      this.onTouchEnd(ev);
      this.answer();
    }, { passive: false });
    on(canvas, 'touchcancel', () => {
      this.touch = null;
      this.pinch = null;
      this.drag = null;
      this.views.letGo();
    });
    const onLock = () => this.views.onLockChange();
    document.addEventListener('pointerlockchange', onLock);
    this.detachFns.push(() => document.removeEventListener('pointerlockchange', onLock));
    // Playtest 13 (phone): a tap on a HUD chip (BASE, ARMY) fires an emulated mousemove at the chip, and
    // it dragged the placement outline under the chip. Canvas touches send none (touchstart prevents
    // them), so emulated mouse events after a touch are only ever from the HTML HUD.
    onWin('mousemove', (ev) => {
      if (!ghost()) this.onMouseMove(ev);
    });
    onWin('mouseup', (ev) => {
      if (ghost()) return;
      this.onMouseUp(ev);
      this.answer();
    });
    onWin('keydown', (ev) => this.onKeyDown(ev));
    // The controller answers M while attached; AudioBinder steps aside (src/app/audio/muteKey.ts).
    this.detachFns.push(claimMuteKey());
    onWin('keyup', (ev) => this.onKeyUp(ev));
    onWin('blur', () => {
      this.keys.clear();
      this.drag = null;
      this.panDrag = null;
      this.views.letGo();
    });

    const parent = canvas.parentElement ?? canvas;
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(parent);
    this.resize();
    // The constructor framed the base for a default 800x600 view: reframe it for the real screen.
    if (this.sim.tick <= 0 && !this.views.openFlat()) this.centerOnHome();

    const frame = (now: number) => {
      this.rafId = requestAnimationFrame(frame);
      const fps = this.frameRate(now);
      if (!this.frameLimit.due(now, fps)) return;
      if (this.views.battle) this.views.battle.frameCap = fps;
      const began = performance.now();
      this.frame(now);
      if (this.views.battle) this.views.battle.workMs = performance.now() - began;
    };
    this.rafId = requestAnimationFrame(frame);
    // Background tabs stop rAF and throttle timers, and every peer waits on this client's
    // submissions. While hidden, step every received TICK as it arrives (loop.stepAvailable): the
    // relay paces the broadcast to the wall clock, so this never runs the match faster than real
    // time. The interval is only a backstop.
    const unsubscribe = getRelay().onMessage((msg) => {
      if (this.offline) return;
      if (msg.type === 'TICK' && document.hidden && !this.disposed) this.advanceHidden();
      if (msg.type === 'DESYNC') this.logDesync(msg);
    });
    this.detachFns.push(unsubscribe);
    // A skirmish has no peers waiting on it: it simply pauses while the tab is hidden (rAF stops and
    // LockstepLoop clamps the frame delta on resume), so the bots cannot play on unopposed.
    if (!this.offline) {
      this.hiddenTimer = setInterval(() => {
        if (document.hidden && !this.disposed) this.advanceHidden();
      }, 200);
      // Polish loop 47: on the hide transition, step the ticks rAF left buffered right away, so this
      // seat's submissions go out now instead of after the (throttled, >= 1 s) backstop while every
      // peer waits on them.
      const onVisibility = () => {
        if (document.hidden && !this.disposed) this.advanceHidden();
      };
      document.addEventListener('visibilitychange', onVisibility);
      this.detachFns.push(() => document.removeEventListener('visibilitychange', onVisibility));
    }

    return () => this.detach();
  }

  /**
   * Hold the match for the 3D battlefield: the cover stays up, and a skirmish does not start its clock,
   * until mountWorld or dropWorld says how the battle is drawn.
   */
  awaitWorld(): void {
    this.worldPending = true;
    this.artReady = false;
    this.uiListener?.();
  }
  /** Let the opening descent wait in orbit, while the menu's Earth gives way to this one. */
  holdOpening(ms: number): void {
    this.openingHoldMs = ms;
  }
  private openingHoldMs = 0;

  /** The war did not wait and the player has the HUD: no descent takes it away again. */
  startOnGround(): void {
    this.onGround = true;
  }
  private onGround = false;
  /** When the battlefield could first be drawn, ms. */
  private shownSinceMs: number | null = null;
  private worldPending = false;

  /** Draw through the 3D view from now on; the canvas on top keeps the input and the markings. */
  mountWorld(battle: BattleView): void {
    this.views.mount(battle);
    void battle.ready.then(() => {
      if (this.views.battle === battle) this.worldPending = false;
    });
  }

  /** Back to the 2D battlefield: no WebGL2, a lost graphics context, or the player's choice. */
  dropWorld(): void {
    this.worldPending = false;
    this.views.unmount();
    clampCamera(this.cam, this.sim.state.width, this.sim.state.height);
    this.artReady = false;
    this.artWaitFrom = null;
    this.uiListener?.();
  }

  private canSend(): boolean {
    return this.sim.state.phase === 'running' && !this.catchingUp && !this.pausedNow;
  }

  private detach(): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    if (this.hiddenTimer !== null) clearInterval(this.hiddenTimer);
    this.hiddenTimer = null;
    this.hiddenPump?.port1.close();
    this.hiddenPump = null;
    this.hiddenPumpArmed = false;
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    for (const fn of this.detachFns.splice(0)) fn();
    this.canvas = null;
    this.ctx = null;
    this.keys.clear();
    this.drag = null;
  }

  retain(): void {
    this.refs++;
    if (this.disposeTimer !== null) {
      clearTimeout(this.disposeTimer);
      this.disposeTimer = null;
    }
  }

  release(): void {
    this.refs = Math.max(0, this.refs - 1);
    if (this.refs > 0 || this.disposed) return;
    this.disposeTimer = setTimeout(() => {
      this.disposeTimer = null;
      if (this.refs === 0) this.dispose();
    }, 0);
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  /** Stop everything and leave the match on the server (socket stays open). */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.detach();
    this.audio.dispose();
    const relay = getRelay();
    if (!this.offline && relay.getSnapshot().match?.matchId === this.config.matchId) relay.leaveMatch();
    if (current === this) current = null;
  }

  private resize(): void {
    const canvas = this.canvas;
    if (!canvas) return;
    const parent = canvas.parentElement ?? canvas;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    this.dpr = Math.min(MAX_CANVAS_RATIO, window.devicePixelRatio || 1);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    canvas.width = Math.round(w * this.dpr);
    canvas.height = Math.round(h * this.dpr);
    this.setViewSize(w, h);
    this.lastInputMs = performance.now();
  }

  /** The battlefield's size in screen px (a rotated phone, a resized window). */
  setViewSize(w: number, h: number): void {
    const fitted = this.views.clampZoom(0);
    this.keepSuggestedOutline(() => {
      this.cam.viewW = w;
      this.cam.viewH = h;
      clampCamera(this.cam, this.sim.state.width, this.sim.state.height);
    });
    this.views.refitTheatre(fitted);
  }

  /** Change the view; an outline waiting on a suggested spot stays on its tile, inside the clear view. */
  private keepSuggestedOutline(change: () => void): void {
    const tile = this.placement?.suggest && this.mouse.inside ? (this.ghostTile ?? screenToGrid(this.cam, this.mouse.x, this.mouse.y)) : null;
    change();
    if (!tile) return;
    if (this.cam.projection) this.ghostTile = tile;
    const view = clearRect(this.cam);
    let at = gridToScreen(this.cam, tile.x, tile.y);
    if (at.x < view.x0 || at.x > view.x1 || at.y < view.y0 || at.y > view.y1) {
      this.centerOnTile(tile.x, tile.y);
      at = gridToScreen(this.cam, tile.x, tile.y);
    }
    this.pointAt(at);
  }

  /** Take a place on the battlefield for the pointer until it really moves; only a real pointer scrolls at the edge. */
  private pointAt(at: Point): void {
    this.mouse.x = at.x;
    this.mouse.y = at.y;
    this.mouse.moved = false;
  }

  // -------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------

  /**
   * The last tick of the history to replay after a page-reload rejoin, while the sim is still below
   * it; else -1 (playing live).
   */
  private replayTarget(): number {
    const relay = getRelay();
    if (!this.host && relay.getSnapshot().match?.matchId !== this.config.matchId) return -1;
    const target = this.host ? this.host.replayThrough : relay.replayThrough;
    return this.sim.tick < target ? target : -1;
  }

  /**
   * Page-reload rejoin: replay the received history as fast as the frame budget allows. Lockstep
   * stalls for everyone until this client submits again, so this runs well ahead of real time; each
   * frame still renders, so the page stays responsive and the overlay shows progress.
   */
  private catchUpFrame(target: number): void {
    this.catchingUp = true;
    const t0 = performance.now();
    while (this.sim.tick < target && performance.now() - t0 < CATCH_UP_BUDGET_MS) {
      if (this.loop.stepAvailable(CATCH_UP_SLICE) === 0) break; // the rest is still arriving
    }
    // The relay hears the replay moving on (PING), so a slow device is not stall-dropped mid-replay.
    if (!this.offline) getRelay().noteReplayProgress(this.sim.tick);
  }

  /**
   * The step driver while the tab is hidden (rAF stops): on TICK arrival and from the backstop
   * interval. A reload's replay runs as fast as in frame() (catchingUp set, so no diplomacy toasts
   * or reports for the replayed past) and re-arms itself until it has caught up. Live play steps
   * every received tick at once (stepAvailable): loop.update() is paced by frame deltas, and a TICK
   * arrives a few ms after the previous submission, so it took no step, sent nothing, and the match
   * crawled at the throttled backstop's pace for every peer (playtest 9: 20 -> 4 ticks/s, then a
   * stall drop). The relay already holds ticks to the wall clock.
   */
  private advanceHidden(): void {
    const target = this.replayTarget();
    if (target < 0) {
      this.loop.stepAvailable();
      // rAF is stopped: report here so a background tab still votes on feed moments (match_over too).
      if (!this.catchingUp) this.reportFeedEvents();
      // Polish loop 41: and observe here, so a background tab still raises alerts (the tab title says
      // when the base is hit) and a gathering one-tap ATTACK still goes in.
      this.observeStep();
      // Polish loop 49: strikes that land while hidden are not replayed as fresh impacts (blast and
      // view shake) on the first visible frame; the strike report already tells the player.
      this.strikeSeenTick = this.sim.state.tick;
      return;
    }
    const before = this.sim.tick;
    this.catchUpFrame(target);
    if (this.replayTarget() < 0) {
      this.finishCatchUp();
      return;
    }
    // No progress: the rest of the history is still arriving, and its TICKs drive the next slice.
    if (this.sim.tick === before || this.hiddenPumpArmed || typeof MessageChannel === 'undefined') return;
    if (!this.hiddenPump) {
      this.hiddenPump = new MessageChannel();
      this.hiddenPump.port1.onmessage = () => {
        this.hiddenPumpArmed = false;
        if (!this.disposed && document.hidden) this.advanceHidden();
      };
    }
    this.hiddenPumpArmed = true;
    this.hiddenPump.port2.postMessage(0);
  }

  /** Caught up with the live match: re-baseline the presentation observers (no stale alerts or reports). */
  private finishCatchUp(): void {
    this.catchingUp = false;
    // The replayed past's in-match moments were reported by the old page. Its match_over and
    // player_defeated are sent again (polish loop 37): a seat parked while they happened never
    // reported them, and its nation's vote waits on it once it is back. The relay dedups repeats.
    if (!this.offline) {
      this.catchUpFeed.replayed(this.feedReporter.observe(this.sim.state));
      const final = this.catchUpFeed.drain();
      const relay = getRelay();
      for (let i = 0; i < final.length; i += MAX_REPORTED_EVENTS) relay.send({ type: 'REPORT_EVENT', events: final.slice(i, i + MAX_REPORTED_EVENTS) });
    } else this.feedReporter.observe(this.sim.state);
    this.audio.resync();
    this.centerOnHome();
    this.uiListener?.();
  }

  /** The clock of the 3D picture, which runs slow at the end of the match. */
  private pictureMs(): number {
    const now = performance.now();
    return this.finale?.at(now) ?? now;
  }

  /** Pictures a second to draw now; null = as many as the screen shows. */
  private frameRate(now: number): number | null {
    const { pilot, battle } = this.views;
    const over = this.finishTick !== null && !this.finalePlaying;
    const still = over ? (battle?.overGlobe ? 'waving' : 'paused') : this.pausedNow || this.endedLocally ? 'paused' : null;
    const { cam, stood } = this;
    // A map that glides or is pushed at its edge goes on without another press.
    const slides = cam.x !== stood.x || cam.y !== stood.y || cam.zoom !== stood.zoom;
    Object.assign(stood, { x: cam.x, y: cam.y, zoom: cam.zoom });
    if (still && (slides || padHeld(padNow()))) this.lastInputMs = now;
    return frameRate({
      phone: this.phone.matches,
      moving: !!battle?.flying || !!this.touch || !!this.pinch || !!this.fling || this.keys.size > 0 || this.finalePlaying || this.catchingUp || this.worldPending,
      riding: !!pilot,
      still,
      sinceInputMs: now - this.lastInputMs,
    });
  }

  private frame(now: number): void {
    const seen = this.finale?.tell(now) ?? now;
    const target = this.replayTarget();
    if (target >= 0) this.catchUpFrame(target);
    // A finished or paused skirmish has no peers to keep in step with: freeze it (clock, production,
    // funds, AI). Pausing only decides whether the client steps; the sim and its AI are untouched.
    else if (this.offline && this.worldPending) this.loop.resetPacing();
    // While the end of the match plays, what is left of it moves on, as slow as the picture.
    else if (!(this.offline && ((this.finishTick !== null && !this.finalePlaying) || this.paused))) this.loop.update(this.offline ? seen : now);
    if (this.catchingUp && this.replayTarget() < 0) this.finishCatchUp();
    if (this.repeatTypes.size && now - this.repeatCheckMs >= REPEAT_CHECK_MS) {
      this.repeatCheckMs = now;
      this.topUpRepeats();
    }
    const dt = this.lastFrameMs === null ? 0 : Math.min(100, now - this.lastFrameMs);
    this.lastFrameMs = now;

    if (this.loop.stalled) this.stalledSinceMs ??= now;
    else this.stalledSinceMs = null;
    // Hysteresis (polish loop 47): a peer's hidden tab stalls the lockstep for under a second at a
    // time; showing the banner after 600 ms and dropping it the moment ticks flowed made it blink.
    const relayWaiting = this.offline ? null : getRelay().getSnapshot().waiting;
    const named = !!relayWaiting && relayWaiting.waitingFor.some((id) => id !== this.localSeatId);
    this.stallBanner = nextStallBanner(this.stallBanner, this.stalledSinceMs === null ? null : now - this.stalledSinceMs, named, now);
    this.stallVisible = this.stallBanner.visible;
    if (!this.offline) this.setOffersStalled(this.stallVisible);

    if (!this.catchingUp) this.reportFeedEvents();
    this.panCamera(dt);
    if (this.fling && dt > 0) {
      // Render-only fling (polish loop 68): the map keeps the finger's direction (the camera moves the
      // other way) and slows by FLING_DECAY_PER_16MS a frame.
      this.moveCam((-this.fling.vx * dt) / 1000, (-this.fling.vy * dt) / 1000);
      this.fling = decayFling(this.fling, dt);
    }
    this.observeStep();
    // Playtest 7: a skirmish silently started at the last speed picked (2x after a fast win), so a
    // newcomer's Next Challenge opened rushed. Say it once when the clock starts.
    if (!this.speedNoticed && this.sim.state.tick > 0) {
      this.speedNoticed = true;
      if (this.offline && this.loop.speedPct !== 100)
        // Polish loop 37: the key hint follows the speed (a 0.75x pick was told to press [ to slow down).
        this.notice(
          `Game speed ${this.loop.speedPct / 100}x (your last pick): ${
            this.touchInput || (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
              ? 'change it in Menu'
              : this.loop.speedPct > 100
                ? 'press [ to slow down'
                : 'press ] to speed up'
          }`,
        );
    }
    this.followArmy(dt);
    this.returnHomeAfterWipe();
    const vis = this.viewVisibility();
    this.observeStrikes(seen, vis);
    this.memory.update(this.sim, vis);
    this.updateSeenEnemyArmy(vis);
    this.pruneSelection();
    if (this.deathFx.length) this.deathFx = this.deathFx.filter((f) => seen - f.bornMs < deathFxLifetime(f));
    if (this.strikeFx.length) this.strikeFx = this.strikeFx.filter((f) => seen - f.bornMs < STRIKE_FX_MS);
    if (this.completeFx.length) this.completeFx = this.completeFx.filter((f) => seen - f.bornMs < COMPLETE_FX_MS);
    const reducedMotion = reducedMotionNow();
    this.stepFinishMoment(now, reducedMotion);
    if (this.droneFx.length) this.droneFx = this.droneFx.filter((f) => seen - f.bornMs < DRONE_FX_MS);
    if (this.shotFx.length) this.shotFx = this.shotFx.filter((f) => seen - f.bornMs < shotFxLifetime(f, reducedMotion));
    if (this.incomeFx.length) this.incomeFx = this.incomeFx.filter((f) => seen - f.bornMs < INCOME_FX_MS);
    for (const [id, at] of this.hitFlash) if (seen - at >= HIT_FLASH_MS) this.hitFlash.delete(id);
    for (const [id, at] of this.promoteFx) if (seen - at >= PROMOTE_FX_MS) this.promoteFx.delete(id);
    if (this.markers.length && now - this.markers[0].bornMs > MARKER_LIFETIME_MS) {
      this.markers = this.markers.filter((m) => now - m.bornMs < MARKER_LIFETIME_MS);
    }

    const ctx = this.ctx;
    if (!ctx) return;
    const { battle, pilot } = this.views;
    if (this.worldPending && !battle) return;
    const orderHover = this.views.commanding ? this.orderHover() : null;
    this.updateCursor(orderHover);
    this.views.frame(now, dt, this.loop.renderAlpha);
    if (battle) this.finale?.step(now, battle.view);
    this.stepStrikeView(now, reducedMotion);
    const powerGhost = this.powerGhost();
    const input: RenderInput = {
      ctx,
      dpr: this.dpr,
      cam: battle ? this.cam : this.shakenCam(now, reducedMotion),
      sim: this.sim,
      localNationId: this.localNationId,
      vis,
      memory: this.memory,
      alpha: this.loop.renderAlpha,
      selection: this.selection,
      groupOf: this.groupOf,
      lockedOf: this.lockedOf,
      colorOf: this.colorOf,
      relationColors: this.relationColors,
      placement: this.currentGhost(),
      toolHover: this.toolHover(),
      orderHover,
      cursor: battle && this.views.commanding && this.mouse.inside && !this.mouse.overHud ? battle.toGrid(this.mouse.x, this.mouse.y) : null,
      powerGhost,
      landing: this.landingGround(powerGhost),
      dragRect: this.drag?.active ? this.drag : null,
      markers: this.markers,
      deathFx: this.deathFx,
      completeFx: this.completeFx,
      hitFlash: this.hitFlash,
      promoteFx: this.promoteFx,
      shotFx: this.shotFx,
      droneFx: this.droneFx,
      incomeFx: this.incomeFx,
      strikeFx: this.strikeFx,
      reducedMotion,
      nowMs: seen,
    };
    if (battle) {
      battle.render(input, pilot?.driving ? pilot.drive : null);
      if (!this.artReady) this.worldLoaded(now);
      // The battle over, a ridden unit has nothing more to tell.
      if (pilot && this.finishTick === null && this.views.sortie?.away) this.drawSortie(ctx, now);
      else if (pilot && this.finishTick === null) {
        this.drawPilot(ctx, now);
        if (this.views.sortie && !this.views.mourning) this.drawSortie(ctx, now);
        const taken = this.rideBoxes(now);
        if (!this.views.mourning) drawMapEvents(ctx, this.dpr, this.cam, this.sim, this.localNationId, { x: pilot.drive.x, y: pilot.drive.z }, taken);
        drawCrossingNames(ctx, this.dpr, this.cam, this.crossings, 1, { x: pilot.drive.x, y: pilot.drive.z, markAt: (x, y, up, out) => battle.markAt(x, y, up, out) }, taken);
      }
      else if (this.views.commanding && !this.finalePlaying && !this.strikeView) renderOverlay(input);
      else {
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.clearRect(0, 0, this.cam.viewW, this.cam.viewH);
        if (this.finale && battle.overGlobe) {
          this.banner?.draw(ctx, (out) => battle.earthSeat(out), { w: this.cam.viewW, h: this.cam.viewH, nowMs: reducedMotion ? 0 : now, spread: this.finale.spread(now), won: this.finale.won, bare: this.finalePlaying });
        }
      }
      if (!this.finalePlaying && !this.strikeView && !pilot) this.drawReach(ctx);
      if (!this.views.commanding || this.finalePlaying || this.strikeView) return;
    } else {
      this.prewarmUnitColours();
      renderFrame(input);
    }
    if (!battle && !this.artReady) {
      this.artWaitFrom ??= now;
      if (!lastFrameArtPending() || now - this.artWaitFrom >= ART_WAIT_MAX_MS) {
        this.artReady = true;
        this.uiListener?.();
      }
    }
    this.drawRemnants(ctx, now);
    // Every word takes its place from those after it: the most urgent comes first.
    const taken = [...this.hudBoxes.at(now)];
    if (this.sim.config.drones) {
      const teams = this.dronesArmed ? readyTeams(this.sim, this.localNationId, this.mayCommand) : droneTeams(this.sim, this.localNationId, this.mayCommand).filter((e) => this.selection.has(e.id));
      if (this.droneWords.length) this.droneWords = this.droneWords.filter((w) => seen - w.bornMs < DRONE_WORD_MS);
      drawDroneMarks({ words: this.droneWords, ctx, dpr: this.dpr, cam: this.cam, sim: this.sim, nationId: this.localNationId, vis, alpha: this.loop.renderAlpha, teams, taken });
    }
    this.drawStrikeIntel(ctx, now, taken);
    this.drawPings(ctx, now, taken);
    if (this.views.kind !== 'globe') drawMapEvents(ctx, this.dpr, this.cam, this.sim, this.localNationId, null, taken);
    this.drawFirstRide(ctx, now, taken);
    // The globe writes its own as its picture closes in.
    drawCrossingNames(ctx, this.dpr, this.cam, this.crossings, battle ? 1 - battle.view.globeBlend * 5 : 1, null, taken);
    if (this.views.onPad && (this.views.commanding || this.views.warMap) && this.finishTick === null && !this.strikeView) drawPadCursor(ctx, this.dpr, this.mouse.x, this.mouse.y);
  }

  private crossingList: ReturnType<typeof crossingsOf> | null = null;
  private get crossings(): ReturnType<typeof crossingsOf> {
    return (this.crossingList ??= crossingsOf(this.config.mapId));
  }

  private readonly tacMap = new TacMap();
  private readonly hudBoxes = new HudBoxes();
  private unitMarks: { of: BattleView; marks: UnitMarks } | null = null;
  private readonly seatWatch = new SeatWatch();
  private landmarkCache: { tick: number; marks: Landmark[] } = { tick: -1, marks: [] };

  /**
   * Places for the compass of a ridden unit, renewed twice a second. Nothing hidden is given away: the enemy
   * base is where Field orders already point the army, or a building the nation has seen.
   */
  private landmarks(): readonly Landmark[] {
    const { tick } = this.sim.state;
    const cache = this.landmarkCache;
    if (cache.tick >= 0 && tick >= cache.tick && tick - cache.tick < 10) return cache.marks;
    const marks: Landmark[] = [];
    const yard = ownEntities(this.sim, this.localNationId).find((e) => e.hp > 0 && e.kind === 'structure' && this.sim.getStructureDef(e)?.role === 'construction');
    if (yard) marks.push({ x: yard.x / SUBTILES_PER_TILE + yard.tileW / 2, y: yard.y / SUBTILES_PER_TILE + yard.tileH / 2, label: 'BASE', name: 'your base', color: RELATION_MARKS.self, far: false, weight: 1, kind: 'home' });
    const pilot = this.views.pilot;
    let seen: { x: number; y: number } | null = null;
    let nearest = Infinity;
    for (const m of pilot ? this.memory.values() : []) {
      if (m.ownerId === NEUTRAL_OWNER_ID || relationOf(this.sim, this.localNationId, m.ownerId) !== 'enemy') continue;
      const at = { x: m.x / SUBTILES_PER_TILE + m.tileW / 2, y: m.y / SUBTILES_PER_TILE + m.tileH / 2 };
      const d = Math.hypot(at.x - pilot!.drive.x, at.y - pilot!.drive.z);
      if (d < nearest) [seen, nearest] = [at, d];
    }
    const { tile, remnants } = this.enemyDirection();
    const early = !!pilot && !remnants && !this.attackGroup.length && this.armyStrength(this.ownCommandableUnits((e) => this.isCombatUnit(e))) < this.readyAt();
    if (seen) marks.push({ x: seen.x, y: seen.y, label: 'ENEMY', name: 'the enemy', color: HOSTILE, far: true, weight: 3, kind: 'enemy', early });
    if (tile && (!seen || Math.hypot(tile.x - seen.x, tile.y - seen.y) > 12)) marks.push({ x: tile.x + 0.5, y: tile.y + 0.5, ...(remnants ? { label: 'LAST ENEMIES', name: 'the last enemies' } : { label: 'ENEMY HQ', name: 'the enemy HQ' }), color: HOSTILE, far: true, weight: 4, kind: 'enemy', early });
    const a = this.latestPlacedAlert(ATTACK_ALERT_KINDS);
    if (a && performance.now() - a.atMs < COMPASS_ALERT_MS) marks.push({ x: a.tileX! + 0.5, y: a.tileY! + 0.5, label: 'UNDER ATTACK', name: 'the attack', color: WARN, far: true, weight: 5, kind: 'fight' });
    const event = currentMapEvent(this.sim);
    const spot = event && eventTile(event, pilot ? { x: pilot.drive.x, y: pilot.drive.z } : event);
    if (event && spot) marks.push({ x: spot.x + 0.5, y: spot.y + 0.5, label: MAP_EVENTS[event.kind].name.toUpperCase(), name: `the ${MAP_EVENTS[event.kind].name}`, color: EVENT_COLOR, far: true, weight: 2, kind: event.kind === 'supply' ? 'crate' : 'place', eventId: event.id });
    this.landmarkCache = { tick, marks };
    return marks;
  }

  /** The latest attack on the own side or event, for whoever is on a unit or over the globe. */
  private alertPlace(): Course | null {
    const own = this.alertOnRider();
    const chip = spaceAlertTarget(this.hudAlerts().filter((x) => x.id !== own?.id));
    const a = chip ? this.audio.alerts.find((x) => x.id === chip.id) : own ? null : this.latestPlacedAlert();
    return a && a.tileX !== null && a.tileY !== null ? this.placeOf(a, a.tileX, a.tileY) : null;
  }

  /** The own base under attack a moment ago: what the pilot of a drone is told, and where his key takes him. */
  private baseAttack(): Course | null {
    const a = this.latestPlacedAlert(BASE_ALERT);
    return a && performance.now() - a.atMs < COMPASS_ALERT_MS ? this.placeOf(a, a.tileX!, a.tileY!) : null;
  }

  /** A danger is told of that is neither the ridden unit's own fight nor that of `of`. */
  private graverAlert(of: Entity): boolean {
    const own = this.alertOnRider()?.id;
    return this.hudAlerts().some((h) => {
      const a = h.tone === 'danger' && h.id !== own ? this.audio.alerts.find((x) => x.id === h.id) : undefined;
      return !!a && a.tileX !== null && a.tileY !== null && Math.hypot(a.tileX + 0.5 - of.x / SUBTILES_PER_TILE, a.tileY + 0.5 - of.y / SUBTILES_PER_TILE) > HELP_FIGHT_TILES;
    });
  }

  /** An alert's place, named: an event on the map is where its nearest prize is now. */
  private placeOf(a: MatchAlert, x: number, y: number): Course {
    const event = a.kind === 'event_prize' ? currentMapEvent(this.sim) : null;
    if (!event) return { x: x + 0.5, y: y + 0.5, ...(a.kind === 'ore_low' ? { label: 'fresh ore', kind: 'place' } : ATTACK_ALERT_KINDS.has(a.kind) || UNIT_ALERT_KINDS.has(a.kind) || a.kind === 'major_attack' ? { label: 'the attack', kind: 'fight' } : { label: 'the place of the alert', kind: 'place' }) };
    const p = this.views.pilot?.drive;
    const at = eventTile(event, p ? { x: p.x, y: p.z } : event);
    return { x: at.x + 0.5, y: at.y + 0.5, label: `the ${MAP_EVENTS[event.kind].name}`, kind: event.kind === 'supply' ? 'crate' : 'place', eventId: event.id };
  }

  /** How an event on the map ended, as the alert tells it. */
  private eventEnd(eventId: number): string {
    const news = this.sim.getMapEventNews(-1).findLast((n) => n.eventId === eventId && n.what === 'over');
    const line = news && mapEventLine(news, this.localNationId, (id) => whoIs(named(this.sim.state.players), id));
    return line ? line.text : 'It is over';
  }

  /** ViewHost.outing: the nearest neutral building known on the own half of the map, else a look-out halfway to the enemy; null once there. */
  private outing(): Course | null {
    const u = this.views.pilot?.unit;
    const home = this.sim.findPlayer(this.localNationId)?.spawn;
    const { tile } = this.enemyDirection();
    if (!u || !home || !tile || u.naval) return null;
    const [ux, uy] = [u.x / SUBTILES_PER_TILE, u.y / SUBTILES_PER_TILE];
    const start = { x: Math.floor(ux), y: Math.floor(uy) };
    const open = (x: number, y: number) => u.layer === 'air' || (isTilePassable(this.sim.state, x, y) && this.sim.sameGroundRegion(start, { x, y }));
    let best: Course | null = null;
    let least = Infinity;
    for (const m of this.memory.values()) {
      if (m.ownerId !== NEUTRAL_OWNER_ID || !this.sim.isTechStructure(m)) continue;
      const at = { x: m.x / SUBTILES_PER_TILE + m.tileW / 2, y: m.y / SUBTILES_PER_TILE + m.tileH / 2 };
      const d = Math.hypot(at.x - ux, at.y - uy);
      if (d <= OUTING_NEAR || d >= least || Math.hypot(at.x - home.x, at.y - home.y) > Math.hypot(at.x - tile.x, at.y - tile.y)) continue;
      const name = this.sim.getStructureDef(m)?.name;
      if (name) [best, least] = [{ ...at, label: `the ${name}`, kind: 'place' }, d];
    }
    if (best) return best;
    const mid = { x: Math.round((home.x + tile.x) / 2), y: Math.round((home.y + tile.y) / 2) };
    for (let r = 0; r <= OUTING_SEARCH; r++)
      for (let y = mid.y - r; y <= mid.y + r; y++)
        for (let x = mid.x - r; x <= mid.x + r; x++) {
          if (Math.max(Math.abs(x - mid.x), Math.abs(y - mid.y)) !== r || !this.inMap({ x, y }) || !open(x, y)) continue;
          return Math.hypot(x - ux, y - uy) <= OUTING_NEAR ? null : { x: x + 0.5, y: y + 0.5, label: 'the look-out halfway to the enemy', kind: 'place' };
        }
    return null;
  }

  /** The latest attack, when it is the one the ridden unit is in. */
  private alertOnRider() {
    const p = this.views.pilot;
    const a = p?.unit ? this.latestPlacedAlert(UNIT_ALERT_KINDS) : null;
    return p && a && Math.hypot(a.tileX! + 0.5 - p.drive.x, a.tileY! + 0.5 - p.drive.z) < OWN_FIGHT_TILES ? a : null;
  }

  private rideHud(): Pick<NonNullable<HudSnapshot['view']>, 'firstRide' | 'go' | 'squad' | 'trouble' | 'fallen' | 'airlift' | 'wholeMap' | 'foeHigh' | 'mapHint' | 'ownAlert'> {
    const { views, sim } = this;
    const p = views.pilot;
    const nameOf = (e: Entity | null) => (e ? (sim.getUnitDef(e)?.name ?? e.typeId) : null);
    const hurt = p?.unit ? views.trouble() : null;
    const hurtDef = hurt && sim.getUnitDef(hurt);
    const first = views.firstRide();
    return {
      firstRide: first && `${wayOf(sim.getUnitDef(first)).ask} the ${nameOf(first)}`,
      go: wayOf(p?.unit ? sim.getUnitDef(p.unit) : undefined).go,
      squad: { count: p?.unit ? views.squad.members(p.drive).length : 0, order: views.squad.order, away: p?.unit ? views.squad.away(p.drive).length : 0 },
      trouble: p && hurt ? { name: nameOf(hurt)!, short: hurtDef ? shortName(hurtDef) : hurt.typeId, hull: hurt.hp / hurt.maxHp, tiles: Math.round(Math.hypot(hurt.x / SUBTILES_PER_TILE - p.drive.x, hurt.y / SUBTILES_PER_TILE - p.drive.z)) } : null,
      fallen: p && views.fallen ? { name: p.name, cause: views.fallen.last.cause, ride: views.fallen.last.ride, options: views.fallen.options, ms: CHOICE_MS, inS: Math.max(1, Math.ceil(views.choiceMs / 1000)), held: this.pausedNow, airlift: nameOf(this.flightBack()) } : null,
      airlift: this.rideAirlift(),
      wholeMap: views.wholeMap,
      foeHigh: this.unitMarks?.marks.behindNotices(performance.now()) ?? false,
      mapHint: views.lessons.shown('map', views.onPad, performance.now()) > 0,
      ownAlert: this.alertOnRider()?.id ?? null,
    };
  }

  /** What Y does for the ridden unit (null: this match or this seat has no Airlift, or nobody is ridden). */
  private rideAirlift(): NonNullable<HudSnapshot['view']>['airlift'] {
    const { sim, views, localNationId: nation } = this;
    const unit = views.pilot?.unit;
    if (!unit || !this.canCommand(unit) || (this.roles & this.duty.power) === 0 || !hasAirlift(sim, nation) || !canBeLifted(sim, unit)) return null;
    const near = views.fellPlace();
    const plan = planAirlift(sim, nation, this.localSeatId, unit.id, near);
    const to = near ? 'where you fell' : 'the front';
    return plan.ok ? { ready: true, to, note: `$${AIRLIFT.cost}`, wait: 0 } : { ready: false, to, note: plan.note, wait: plan.wait };
  }

  /** The unit the Airlift would take back to where the ridden one just fell. */
  private flightBack(): Entity | null {
    const { sim, views, localNationId: nation } = this;
    const near = views.fellPlace();
    if (!near || (this.roles & this.duty.power) === 0 || !hasAirlift(sim, nation)) return null;
    const plan = planAirlift(sim, nation, this.localSeatId, null, near);
    const unit = plan.ok ? sim.getEntity(plan.unitId) : undefined;
    return unit && this.canCommand(unit) ? unit : null;
  }

  private riddenAbility(): NonNullable<HudSnapshot['view']>['ability'] {
    const p = this.views.pilot;
    const a = p?.unit && this.canCommand(p.unit) ? p.ability() : null;
    return a && { name: a.def.name, left: a.left, wait: a.wait };
  }

  /** Where the sign over that unit was drawn last: a press on it is a press on the offer. */
  private rideSign: Box | null = null;

  private pressRideSign(x: number, y: number): boolean {
    const b = this.rideSign;
    return !!b && meets(b, { x0: x, y0: y, x1: x, y1: y }) && this.views.takeFirstRide();
  }

  /** "Drive me" over the unit a newcomer is asked to take. */
  private drawFirstRide(ctx: CanvasRenderingContext2D, now: number, taken: Box[]): void {
    this.rideSign = null;
    const u = this.views.firstRide();
    if (!u) return;
    const a = this.loop.renderAlpha;
    const p = gridToScreen(this.cam, (u.prevX + (u.x - u.prevX) * a) / SUBTILES_PER_TILE, (u.prevY + (u.y - u.prevY) * a) / SUBTILES_PER_TILE);
    const key = this.touchInput || window.matchMedia('(pointer: coarse)').matches ? wayOf(this.sim.getUnitDef(u)).ask.toUpperCase() : this.views.onPad ? PAD.view.name : 'V';
    // Never over another unit: whoever presses that one wants that one.
    const others = ownEntities(this.sim, this.localNationId).flatMap((e): Box[] => {
      if (e.kind !== 'unit' || e.id === u.id || e.transportId !== null) return [];
      const q = gridToScreen(this.cam, e.x / SUBTILES_PER_TILE, e.y / SUBTILES_PER_TILE);
      return [{ x0: q.x - 12, y0: q.y - 12, x1: q.x + 12, y1: q.y + 12 }];
    });
    const at = rideMarkerPlace(p.x, p.y, this.cam.zoom, rideMarkerHalf(ctx, key), { w: this.cam.viewW, h: this.cam.viewH }, [...taken, ...others]);
    if (!at) return;
    this.rideSign = at.box;
    taken.push(at.box);
    drawRideMarker(ctx, this.dpr, at, key, reducedMotionNow() ? 0 : now);
  }

  private explored(x: number, z: number): boolean {
    const { width, height } = this.sim.state;
    const [tx, ty] = [Math.floor(x), Math.floor(z)];
    return tx >= 0 && ty >= 0 && tx < width && ty < height && this.viewVisibility()[ty * width + tx] !== 0;
  }

  /** Lift the cover once the 3D battlefield is all there, and open on the globe. World3D.ready decides how long is too long. */
  private worldLoaded(now: number): void {
    if (this.worldPending) return;
    this.artReady = true;
    this.shownSinceMs ??= now;
    if (this.catchingUp || this.sim.tick > OPENING_BEFORE_TICK) this.views.skipOpening();
    else this.views.open(now + this.openingHoldMs, this.onGround);
    this.uiListener?.();
  }

  /** What a drone team's pilot has over the picture: the launch, the flight and its end. */
  private drawSortie(ctx: CanvasRenderingContext2D, now: number): void {
    const { battle, sortie, onPad, wholeMap } = this.views;
    if (!battle || !sortie || (!sortie.away && wholeMap && this.minimapOpen())) return;
    const scale = this.rideScale;
    const draw = sortie.away ? drawGoggles : drawLaunch;
    draw({
      ctx, dpr: this.dpr, scale, w: this.cam.viewW / scale, h: this.cam.viewH / scale, sim: this.sim, sortie, battle,
      markAt: (x, z, up, out) => {
        const ahead = battle.markAt(x, z, up, out);
        out.x /= scale;
        out.y /= scale;
        return ahead;
      },
      pxPerTile: (x, z) => battle.pxPerTile(x, z) / scale,
      touch: this.touchInput || window.matchMedia('(pointer: coarse)').matches,
      pad: onPad, nowMs: now, reducedMotion: reducedMotionNow(), alarm: this.baseAttack() !== null,
    });
  }

  private sortieHud(): NonNullable<HudSnapshot['view']>['drone'] {
    const s = this.views.sortie;
    if (!s) return null;
    return { away: s.away, ...s.button, lit: s.button.ready || s.committed, boost: s.phase === 'flight' && !s.committed ? s.boostWait() : null, boosts: s.boostLeft() > 0, alarm: this.baseAttack() !== null };
  }

  /** What stands on the screen of a ridden unit: the HUD's own parts, and what its canvas draws. */
  private rideBoxes(now: number): Box[] {
    const s = this.rideScale;
    const drawn = driveBoxes(this.cam.viewW / s, this.cam.viewH / s, this.touchInput || window.matchMedia('(pointer: coarse)').matches);
    return [...this.hudBoxes.at(now), ...drawn.map((b) => ({ x0: b.x0 * s, y0: b.y0 * s, x1: b.x1 * s, y1: b.y1 * s }))];
  }

  private drawPilot(ctx: CanvasRenderingContext2D, now: number): void {
    const { pilot } = this.views;
    const { battle } = this.views;
    if (!pilot || !battle) return;
    if (this.unitMarks?.of !== battle) this.unitMarks = { of: battle, marks: new UnitMarks(battle) };
    const unit = pilot.unit;
    const vis = this.viewVisibility();
    if (unit) this.seatWatch.update(this.sim, unit, (e) => isEntityVisibleTo(this.sim, vis, this.localNationId, e), (x, y) => vis[y * this.sim.state.width + x] === 2);
    const next = this.views.nextUnit();
    const touch = this.touchInput || window.matchMedia('(pointer: coarse)').matches;
    const scale = this.rideScale;
    const [w, h] = [this.cam.viewW / scale, this.cam.viewH / scale];
    drawDriveHud({
      ctx,
      dpr: this.dpr,
      scale,
      w,
      h,
      sim: this.sim,
      pilot,
      nowMs: now,
      touch,
      marks: this.views.compass(),
      mayDrive: !!unit && this.canCommand(unit),
      course: this.views.course ? { label: this.views.course.label, on: true } : ((to) => to && { label: to.early ? `${to.label}, too strong yet` : to.label, on: false })(this.views.courseAhead()),
      lessons: this.views.lessons,
      nextName: next ? (this.sim.getUnitDef(next)?.name ?? null) : null,
      unitMarks: this.unitMarks.marks,
      watch: this.seatWatch,
      killer: this.views.fallen ? (this.sim.getEntity(this.views.fallen.last.killerId ?? -1) ?? null) : null,
      nationId: this.localNationId,
      alpha: this.loop.renderAlpha,
      deed: this.views.deed(),
      explored: (x, z) => this.explored(x, z),
      markAt: (x, z, up, out) => {
        const ahead = battle.markAt(x, z, up, out);
        out.x /= scale;
        out.y /= scale;
        return ahead;
      },
      pxPerTile: (x, z) => battle.pxPerTile(x, z) / scale,
      heightAt: (x, z) => battle.heightAt(x, z),
      unitAt: (id, out) => battle.unitAt(id, out),
      fov: battle.world.camera.fov,
      pad: this.views.onPad,
      numbers: damageNumbers.get(),
      reducedMotion: reducedMotionNow(),
      mapOpen: this.views.wholeMap && this.minimapOpen(),
      sees: (e) => isEntityVisibleTo(this.sim, this.viewVisibility(), this.localNationId, e),
      colorOf: this.colorOf,
    });
    if (!unit || (this.views.wholeMap && this.minimapOpen())) return;
    this.tacMap.draw({
      ctx, w, h, touch, sim: this.sim, pilot, nationId: this.localNationId, alpha: this.loop.renderAlpha, nowMs: now,
      visibility: this.viewVisibility(),
      remembered: this.memory.values(),
      landmarks: this.landmarks(),
      squad: this.views.squad.ids,
      sees: (e) => isEntityVisibleTo(this.sim, this.viewVisibility(), this.localNationId, e),
    });
  }

  /**
   * Superweapon strikes resolved since the last frame: their impact effect (seen by the firer, its
   * vision-sharing allies, or anyone who sees the spot) and a short view shake. A reload's replayed
   * past gets neither.
   */
  private observeStrikes(now: number, vis: Uint8Array): void {
    const tick = this.sim.state.tick;
    if (tick <= this.strikeSeenTick) return;
    const since = this.strikeSeenTick + 1;
    this.strikeSeenTick = tick;
    if (this.catchingUp) return;
    const w = this.sim.state.width;
    for (const ev of this.sim.getPowerEvents(since)) {
      if (ev.kind !== 'strike' || this.sim.findPlayer(ev.ownerId)?.techTree.superweapon.id !== ev.powerId) continue;
      if (!seesAsOwn(this.sim, this.localNationId, ev.ownerId) && vis[ev.y * w + ev.x] !== 2) continue;
      this.strikeFx.push({ x: ev.x, y: ev.y, radiusTiles: ev.radiusTiles, bornMs: now });
      if (!reducedMotionNow()) {
        this.shakeUntilMs = now + STRIKE_SHAKE_MS;
        this.shakeAmp = STRIKE_SHAKE_AMP;
        this.shakeMs = STRIKE_SHAKE_MS;
      }
    }
  }

  /** The camera to draw with: a decaying jitter while a strike shakes the view (this.cam is untouched). */
  private shakenCam(now: number, reducedMotion: boolean): Camera {
    const left = this.shakeUntilMs - now;
    if (left <= 0 || reducedMotion) return this.cam;
    const amp = (this.shakeAmp * Math.min(left, this.shakeMs)) / this.shakeMs; // world px: shakeAmp * zoom on screen
    return { ...this.cam, x: this.cam.x + amp * Math.sin(now / 17), y: this.cam.y + amp * Math.cos(now / 23) };
  }

  /**
   * Enemy start positions not in view while a strike power is armed (playtest 8: the first
   * superweapon strike was aimed into pitch-black fog). Starts are public (the offline minimap and
   * Field orders' direction show them too); nothing hidden is revealed.
   */
  private strikeIntel(): TilePos[] {
    if (!this.powerTarget) return [];
    const def = this.powerDef(this.powerTarget);
    if (!def || def.kind === 'spawn') return [];
    const vis = this.viewVisibility();
    const w = this.sim.state.width;
    return this.enemyStarts().filter((t) => vis[t.y * w + t.x] !== 2);
  }

  /**
   * Centre on the nearest out-of-view enemy HQ marker while aiming a strike (playtest 11: the phone
   * hint pointed to a red marker it could not reach, with no minimap). The aim stays armed.
   */
  jumpToStrikeIntel(): void {
    const intel = this.strikeIntel();
    if (!intel.length) return;
    const c = worldToGrid(this.cam.x, this.cam.y);
    let best = intel[0];
    for (const t of intel) if (Math.hypot(t.x - c.x, t.y - c.y) < Math.hypot(best.x - c.x, best.y - c.y)) best = t;
    this.centerOnTile(best.x + 0.5, best.y + 0.5);
    this.uiListener?.();
  }

  private drawStrikeIntel(ctx: CanvasRenderingContext2D, now: number, taken: Box[]): void {
    const intel = this.strikeIntel();
    if (!intel.length) return;
    const z = this.cam.zoom;
    const phase = (now % 1400) / 1400;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    for (const t of intel) {
      const c = gridToScreen(this.cam, t.x + 0.5, t.y + 0.5);
      // Off screen (playtest 13: radar offline, so no minimap either): a red arrow on the view's edge.
      const edge = pingEdgeArrow(c.x, c.y, this.cam.viewW, this.cam.viewH, 36, clearRect(this.cam));
      if (edge) {
        const tip = signAt(this.cam, edge.x, edge.y, 14, taken);
        ctx.save();
        ctx.translate(tip.x, tip.y);
        ctx.rotate(edge.angle);
        ctx.fillStyle = `rgba(248,113,113,${0.6 + 0.4 * (1 - phase)})`;
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(14, 0);
        ctx.lineTo(-9, -10);
        ctx.lineTo(-9, 10);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        mapWord(ctx, this.cam, 'ENEMY HQ', tip.x - Math.cos(edge.angle) * 30, tip.y - Math.sin(edge.angle) * 24 + 5, HOSTILE, taken, Infinity);
        continue;
      }
      ctx.strokeStyle = `rgba(248,113,113,${0.55 + 0.4 * (1 - phase)})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, 70 * z, 35 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(c.x - 12 * z, c.y);
      ctx.lineTo(c.x + 12 * z, c.y);
      ctx.moveTo(c.x, c.y - 6 * z);
      ctx.lineTo(c.x, c.y + 6 * z);
      ctx.stroke();
      mapWord(ctx, this.cam, 'ENEMY HQ · LAST INTEL', c.x, c.y - 35 * z, HOSTILE, taken);
    }
    ctx.restore();
  }

  private revealedVis: Uint8Array | null = null;

  /**
   * A defeated nation with no living ally sharing vision watches the rest of the match with the
   * whole map revealed (polish loop 31: 'Keep watching' after a free-for-all defeat showed a blind,
   * frozen map). A defeated nation whose allies fight on keeps their vision only, so nothing extra
   * reaches its team. Display only.
   */
  private observerReveal(): boolean {
    const me = this.sim.findPlayer(this.localNationId);
    if (!me?.defeated) return false;
    return !this.sim.state.players.some((p) => p.id !== me.id && !p.defeated && this.sim.sharesVision(p.id, me.id));
  }

  /**
   * The minimap works: radar online, the match is over, or the nation is defeated (an observer: the
   * whole map when alone, else its allies' vision only). Playtest 7: 'Keep watching' while an ally
   * fought on showed 'Radar offline · Build a Radar Dome' to a nation that can no longer build.
   */
  private minimapOpen(): boolean {
    if (this.sim.state.phase === 'finished') return true;
    const me = this.sim.findPlayer(this.localNationId);
    return !!me && (me.defeated || me.radarOnline);
  }

  /**
   * Defeated observer ('Keep watching'): centre on the fighting it can see (a visible unit or defence
   * that fired in the last 10 s, the one nearest the allies' units first), else an ally's base, else
   * anything an ally owns. False when there is nothing to show. Display only.
   */
  watchFront(): boolean {
    const st = this.sim.state;
    const me = this.sim.findPlayer(this.localNationId);
    if (!me) return false;
    const vis = this.viewVisibility();
    const W = st.width;
    const allies = st.players.filter((p) => p.id !== me.id && !p.defeated && this.sim.sharesVision(p.id, me.id)).map((p) => p.id);
    const allied = new Set(allies);
    const seen = (e: Entity) => {
      const tx = Math.floor(e.x / SUBTILES_PER_TILE);
      const ty = Math.floor(e.y / SUBTILES_PER_TILE);
      return tx >= 0 && ty >= 0 && tx < W && ty < st.height && vis[ty * W + tx] === 2;
    };
    const recent = st.tick - 10 * this.sim.config.tickRateHz;
    let best: Entity | null = null;
    for (const e of st.entities) {
      if (e.hp <= 0 || e.lastFireTick < recent || e.lastFireTick <= 0 || !seen(e)) continue;
      // Prefer the allies' own fights, then the latest shot.
      if (!best || (allied.has(e.ownerId) && !allied.has(best.ownerId)) || (allied.has(e.ownerId) === allied.has(best.ownerId) && e.lastFireTick > best.lastFireTick)) best = e;
    }
    if (!best) {
      for (const e of st.entities) {
        if (e.hp <= 0 || !allied.has(e.ownerId)) continue;
        if (e.kind === 'structure' && this.sim.getStructureDef(e)?.role === 'construction') {
          best = e;
          break;
        }
        best ??= e;
      }
    }
    if (!best) return false;
    const w = best.kind === 'structure' ? best.tileW / 2 : 0;
    const h = best.kind === 'structure' ? best.tileH / 2 : 0;
    this.centerOnTile(best.x / SUBTILES_PER_TILE + w, best.y / SUBTILES_PER_TILE + h);
    return true;
  }

  /**
   * What the battlefield and minimap draw: the nation's own vision while the match runs, the whole map
   * once it is over (playtest 6: VIEW BATTLEFIELD after a defeat showed only fogged grass). Display only:
   * order checks keep reading the sim's real visibility.
   */
  private viewVisibility(): Uint8Array {
    const st = this.sim.state;
    if (st.phase !== 'finished' && !this.observerReveal()) return this.sim.getVisibility(this.localNationId);
    if (!this.revealedVis || this.revealedVis.length !== st.width * st.height) this.revealedVis = new Uint8Array(st.width * st.height).fill(2);
    return this.revealedVis;
  }

  // -------------------------------------------------------------------------
  // Repair / sell tool modes
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Support powers / superweapon targeting
  // -------------------------------------------------------------------------

  /** Click a ready power in the left HUD: aim it (click again to cancel). */
  togglePowerTargeting(powerId: string): void {
    if (this.powerTarget === powerId) {
      this.powerTarget = null;
      return;
    }
    if ((this.roles & this.duty.power) === 0) return this.refuse(this.heldByText(this.duty.power));
    if (!this.sim.isPowerReady(this.localNationId, powerId)) return;
    if (this.sim.state.phase !== 'running') return this.notice('The battle is over');
    if (this.pausedNow) return this.explainUnavailable(this.pausedRefusal());
    this.disarmPointer('power');
    this.powerTarget = powerId;
    this.friendlyFireConfirm = null;
    // Touch: no aim circle until the first tap, which only shows it (never validate against a stale
    // tap position); a tap on the circle fires.
    if (this.touchInput) this.mouse.inside = false;
    this.audio.targeting();
    // A touch screen has it in the one line that says what the next tap does (aimText).
    if (powerId === AIRLIFT.id && !this.touchInput) this.notice(`Airlift, $${AIRLIFT.cost}: click green ground to land there`);
    else if (this.strikeIntel().length) this.notice(this.touchInput ? 'Enemy HQ is marked in red (last intel): tap Enemy HQ to look there, or scout first' : 'Enemy HQ is marked in red (last intel): scout it first, or strike what you can see');
  }

  /**
   * T: aim the first ready power the local seat may fire; T again moves to the next ready one
   * (wrapping), and with only one ready, T again puts it away. A ready superweapon comes first
   * (playtest 12: T armed the Recon Drone while the superweapon was READY).
   */
  armNextPower(): void {
    const me = this.sim.findPlayer(this.localNationId);
    if (!me) return;
    const ids = me.techTree.supportPowers.map((sp) => sp.id);
    if (me.techTree.superweapon) ids.unshift(me.techTree.superweapon.id);
    const ready = ids.filter((id) => this.sim.isPowerReady(this.localNationId, id));
    // The drones have the turn after the last power.
    const drones = readyTeams(this.sim, this.localNationId, this.mayCommand).length > 0;
    if (drones && !this.dronesArmed && (!ready.length || this.powerTarget === ready.at(-1))) return this.aimDrones(true);
    if (this.dronesArmed) this.aimDrones(false);
    if (!ready.length) {
      if (drones) return;
      if (this.powerTarget) this.powerTarget = null;
      return this.notice(ids.length ? 'No support power is ready yet (T aims the next ready one)' : 'No support powers');
    }
    const at = this.powerTarget ? ready.indexOf(this.powerTarget) : -1;
    this.togglePowerTargeting(ready[(at + 1) % ready.length]);
  }

  private readonly mayCommand = (e: Entity): boolean => this.canCommand(e);

  /** I, the Drones button: the next click on an enemy sends one, whatever is selected. */
  aimDrones(on = !this.dronesArmed): void {
    if (on) {
      const hud = dronesHud(this.sim, this.localNationId, this.mayCommand, false);
      if (!hud) {
        if (this.sim.config.drones) this.refuse(this.crisis ? 'No drone team: the Ground Forces train one at an Army Base' : 'You have no Drone Team: train one at the Barracks');
        return;
      }
      if (this.pausedNow) return this.explainUnavailable(this.pausedRefusal());
      if (hud.why) return this.refuse(hud.why);
      this.disarmPointer('drones');
    }
    this.dronesArmed = on;
    this.uiListener?.();
  }

  /** Send, in the list of a chair: no single enemy can be clicked on the map of the war, so he sees the ground where a team has something to hit. */
  private aimFromList(): void {
    this.aimDrones(true);
    const scene = this.dronesArmed && droneScene(this.sim, this.localNationId, this.mayCommand);
    if (!scene) return;
    const c = entityCenter(scene);
    this.views.toCommand({ x: c.x / SUBTILES_PER_TILE, y: c.y / SUBTILES_PER_TILE });
  }

  /** "3 sent. Again?": the same team at the same target. */
  sendDronesAgain(): void {
    const again = dronesHud(this.sim, this.localNationId, this.mayCommand, false)?.again;
    if (again && this.issue({ type: 'ATTACK', unitIds: [again.teamId], targetId: again.targetId })) this.uiListener?.();
  }

  /** The click or tap after aimDrones. It stays armed until it hits something a drone can be sent at. */
  private sendDroneAt(sx: number, sy: number): void {
    const target = this.pick(sx, sy);
    const hostile = target && rightClickOrder(this.sim, this.localNationId, target.ownerId) === 'ATTACK';
    const best = hostile ? answers(this.sim, readyTeams(this.sim, this.localNationId, this.mayCommand), target) : null;
    if (!target || !best) return this.refuse(hostile ? 'A drone cannot hit that' : this.touchInput ? 'Tap an enemy you can see' : 'Click an enemy you can see');
    if (!this.dronesMayGo([best.team], target)) return;
    if (!this.issue({ type: 'ATTACK', unitIds: [best.team.id], targetId: target.id })) return;
    this.dronesArmed = false;
    const c = entityCenter(target);
    this.markers.push({ tx: Math.floor(c.x / SUBTILES_PER_TILE), ty: Math.floor(c.y / SUBTILES_PER_TILE), color: '#f87171', bornMs: performance.now() });
    this.uiListener?.();
  }

  /** A finger has no cursor to read at: it is told how the drone will fare, and what would be jammed takes a second tap. */
  private dronesMayGo(teams: readonly Entity[], target: Entity): boolean {
    if (!this.touchInput) return true;
    const best = answers(this.sim, teams, target);
    if (!best) return true;
    const now = performance.now();
    const asked = this.jamAsked?.id === target.id && now - this.jamAsked.atMs < JAM_ASK_MS;
    this.jamAsked = best.forecast.jammed && !asked ? { id: target.id, atMs: now } : null;
    const { text } = forecastWords(best.forecast);
    this.notice(this.jamAsked ? `${text}: tap again to send it all the same` : best.forecast.says === 'far' ? `${text}: the team walks closer first` : text);
    return !this.jamAsked;
  }
  private jamAsked: { id: EntityId; atMs: number } | null = null;

  private readonly droneWatch: DroneWatch;
  /** A flight that is over is in the simulation for one tick, so this looks at every tick. */
  private stepDrones(): void {
    const { news, shots } = this.droneWatch.step();
    if (this.catchingUp || this.finishTick !== null) return;
    for (const n of news) {
      const d = this.sim.getEntity(n.drone.id);
      const up = d ? this.drawnUp(d) : 0;
      this.audio.drone(n, up);
      if (n.end && n.text) this.views.sortie?.ended(n.drone.id, n.text);
      if (n.end && n.text) this.droneWords.push({ x: n.drone.x, y: n.drone.y, text: n.text, bornMs: this.pictureMs() });
      if (n.end) this.droneFx.push({ x: n.drone.x, y: n.drone.y, up, way: n.way, why: n.end, bornMs: this.pictureMs() });
    }
    for (const { gun, drone } of shots) {
      const from = entityCenter(gun);
      this.audio.droneGun(from.x, from.y);
      this.shotFx.push({ shooterId: gun.id, targetId: drone.id, fromX: from.x, fromY: from.y, fromUp: muzzleUp(gun, this.drawnUp(gun)), toX: drone.x, toY: drone.y, toUp: this.drawnUp(drone), warhead: 'small_arms', at: null, splashTiles: 0, damage: 5, bornMs: this.pictureMs() });
    }
  }

  /** J, K: the nation's own support powers; L: the superweapon; Y: the Airlift. */
  armPowerKey(k: 'j' | 'k' | 'l' | 'y'): void {
    const me = this.sim.findPlayer(this.localNationId);
    if (!me) return;
    const { supportPowers, superweapon } = me.techTree;
    const p = k === 'l' ? superweapon : k === 'y' ? supportPowers.find((sp) => sp.kind === 'airlift') : supportPowers.filter((sp) => sp.kind !== 'airlift')['jk'.indexOf(k)];
    if (!p) return;
    if ((this.roles & this.duty.power) !== 0 && this.powerTarget !== p.id && !this.sim.isPowerReady(this.localNationId, p.id)) return this.notice(`${p.name} is not ready yet`);
    this.togglePowerTargeting(p.id);
    this.uiListener?.();
  }

  // -------------------------------------------------------------------------
  // Build deck (desktop)
  // -------------------------------------------------------------------------

  /** Open the deck and keep it open, or fold it. Folding also hands the number keys back to control groups. */
  setDeckOpen(open: boolean): void {
    this.deckOpen = open;
    this.deckPinned = open;
    if (!open) this.deckArmed = false;
    this.uiListener?.();
  }

  /** Opened in passing (Z, or one of its tabs): it folds with Esc or the next click on the map. */
  private get deckPassing(): boolean {
    return this.deckArmed || (this.deckOpen && !this.deckPinned);
  }

  setDeckTab(tab: DeckTab): void {
    this.deckTab = tab;
    this.deckOpen = true;
    this.uiListener?.();
  }

  /** The tab with what an own finished building makes, or null. */
  private makerTab(e: Entity | null): DeckTab | null {
    if (this.crisis || !e || e.kind !== 'structure' || e.ownerId !== this.localNationId || !e.complete) return null;
    return deckTabOfProducer(this.buildHudSnapshot(), e.typeId);
  }

  /** Z: open the deck and give it the number keys; again: the next tab this seat can use. */
  stepDeck(): void {
    if (this.sim.findPlayer(this.localNationId)?.defeated || this.finishTick !== null) return;
    if (this.deckArmed) this.deckTab = nextDeckTab(this.buildHudSnapshot(), this.deckTab);
    else this.deckPeaceTick = this.riderShot() > this.sim.tick - DECK_CALM_S * TICK_RATE_HZ ? null : this.sim.tick;
    this.deckOpen = true;
    this.deckArmed = true;
    this.uiListener?.();
  }

  /** Z on a unit: the build cards, or in World Crisis the next step of the chair, which comes back to the map where it needs a place or a list. */
  stepRide(): void {
    if (!this.crisis) return this.stepDeck();
    this.crisis.doNext();
    this.backForDesk();
  }

  private backForDesk(): void {
    if (this.crisis?.armedCard || this.crisis?.openPanel || this.placement) this.views.leave();
    this.uiListener?.();
  }

  /** The number keys go back to control groups, and a deck opened in passing folds. */
  releaseDeck(): boolean {
    if (!this.deckPassing) return false;
    this.deckArmed = false;
    if (!this.deckPinned) this.deckOpen = false;
    this.uiListener?.();
    return true;
  }

  /** In a seat, build cards opened in peace fold at the first shot, taken or given: 1, 2, 3 are the squad's then. */
  private foldDeckUnderFire(): void {
    if (!this.deckArmed || this.deckPeaceTick === null || this.riderShot() <= this.deckPeaceTick) return;
    if (this.releaseDeck()) this.notice('Build cards closed: you are in a fight. Z opens them');
  }

  /** Tick of the ridden unit's last shot, taken or given. */
  private riderShot(): number {
    const u = this.views.pilot?.unit;
    return u ? Math.max(u.lastHitTick > 0 ? u.lastHitTick : -Infinity, u.lastFireTick > 0 ? u.lastFireTick : -Infinity) : -Infinity;
  }

  /** Number key `n` while the deck owns the digits. */
  private pickDeckSlot(n: number, five: boolean): void {
    const card = deckCards(this.buildHudSnapshot(), this.deckTab)[n - 1];
    // A hand on the mouse points at the ground itself; without one the outline starts where the building can stand.
    if (card) this.pickDeckCard(card.item.id, five, !this.pointing());
  }

  /** The build cards were laid out in this many columns: a gamepad's up and down go by them. */
  setDeckColumns(n: number): void {
    this.deckColumns = n;
  }

  /** A gamepad on the build cards: move, change tab, order, take one back, keep training. */
  private padDeck(act: DeckPadAct): void {
    const hud = this.buildHudSnapshot();
    if (act === 'tabBack' || act === 'tabOn') return this.setDeckTab(nextDeckTab(hud, this.deckTab, act === 'tabOn' ? 1 : -1));
    const cards = deckCards(hud, this.deckTab);
    const card = cursorCard(cards, this.deckCursor);
    if (!card) return;
    this.deckCursor = card.item.id;
    if (act === 'pick') return this.padPick(card.item.id);
    if (act === 'cancel') {
      if (card.kind === 'unit' && card.item.cancellable > 0) this.cancelUnit(card.item.id, card.item.producerId);
    } else if (act === 'repeat') {
      if (card.kind === 'unit' && (cardUsable(card) || card.item.repeat)) this.toggleRepeat(card.item.id);
    } else this.deckCursor = cards[moveCursor(cards.indexOf(card), cards.length, this.views.pilot ? this.deckColumns : COMMAND_DECK_COLUMNS, act)].item.id;
    this.uiListener?.();
  }

  /** Over the battlefield the view goes to where the building would stand best: its outline is what the gamepad points at. */
  private padPick(id: string): void {
    this.pickDeckCard(id, false, true);
    const p = this.placement;
    if (!p?.suggest) return;
    this.ghostTile = null;
    this.centerOnTile(p.suggest.x + Math.floor((p.w - 1) / 2) + 0.5, p.suggest.y + Math.floor((p.h - 1) / 2) + 0.5);
  }

  /**
   * A gamepad over the battlefield. The left stick moves the map under a pointer that stays in the middle of the free
   * screen, and A is a tap there: it selects, sends, attacks, builds and fires, as a finger does.
   */
  private padCommand(pad: PadReader, dt: number): void {
    if (this.endedLocally || this.finishTick !== null) return;
    this.touchInput = false;
    const { drive, look } = pad;
    const step = PAN_SPEED * PAD_PAN * dt;
    if (drive.x || drive.y) this.moveCam(curve(drive.x) * step, curve(drive.y) * step);
    const free = clearRect(this.cam);
    const mid = { x: (free.x0 + free.x1) / 2, y: (free.y0 + free.y1) / 2 };
    if (look.y) this.zoomAround(mid.x, mid.y, Math.max(Math.min(this.cam.zoom, PAD_FARTHEST_ZOOM), this.cam.zoom * Math.exp(-curve(look.y) * PAD_ZOOM * dt)));
    this.pointAt(mid);
    this.mouse.inside = true;
    this.mouse.overHud = false;
    this.ghostTile = null;
    if (pad.active) this.endStrikeView();
    const armed = this.placement || this.powerTarget || this.dronesArmed || this.mode !== 'normal';
    if (this.deckArmed && !armed) {
      if (pad.pressed('command')) this.releaseDeck();
      else for (const [button, act] of DECK_PAD) if (pad.pressed(button)) this.padDeck(act);
      return;
    }
    if (pad.pressed('ability')) this.tap(mid.x, mid.y, false);
    else if (pad.pressed('command')) this.cancelOne();
    else if (pad.pressed('next')) this.selectArmy(true);
    else if (pad.pressed('build')) this.stepRide();
    else if (pad.pressed('follow')) this.showBase();
    else if (pad.pressed('hold')) this.stopSelected();
    else if (pad.pressed('attack')) this.attackWithArmy();
    else if (pad.pressed('course')) this.armNextPower();
    else if (pad.pressed('alert')) this.showFight();
    else if (pad.pressed('airlift')) this.armPowerKey('y');
    else if (pad.pressed('deploy')) this.deploySelected();
    else return;
    this.uiListener?.();
  }

  /** A tap on the whole map from a unit: it drives there by itself, and the map closes. */
  driveToMapPoint(mx: number, my: number, cssW: number): void {
    if (!this.minimapOpen()) return this.radarOfflineRefusal();
    const t = this.minimapTile(mx, my, cssW);
    if (!this.inMap(t)) return;
    const atEnemy = this.landmarks().some((l) => l.kind === 'enemy' && Math.hypot(l.x - t.x - 0.5, l.y - t.y - 0.5) <= PICKED_ENEMY_TILES);
    this.views.driveTo({ x: t.x + 0.5, y: t.y + 0.5, label: 'the place you picked', kind: atEnemy ? 'enemy' : 'place' });
    if (this.views.course) this.views.toggleMap();
  }

  /**
   * A build card was clicked or its number pressed: place it, queue it, or say what it needs and light that card.
   * `suggest`: the outline starts on a valid spot (the phone sheet: no pointer is over the map).
   */
  pickDeckCard(id: string, five = false, suggest = false): void {
    const hud = this.buildHudSnapshot();
    const tab = deckTabOf(hud, id);
    const card = tab ? deckCards(hud, tab).find((c) => c.item.id === id) : undefined;
    if (!card) return;
    if (card.kind === 'structure' && this.placement?.typeId === id) this.cancelPlacement();
    else if (cardUsable(card) || (card.kind === 'structure' && card.item.permitted && card.item.reason === 'Insufficient funds')) {
      if (card.kind === 'structure' && this.views.pilot) this.placeAtBase(id);
      else if (card.kind === 'structure') this.startPlacement(id, suggest);
      else this.queueUnit(id, card.item.producerId, five ? MAX_BUILD_COUNT : 1);
    } else {
      const need = card.item.permitted ? missingStructure(hud, card) : null;
      if (need) {
        this.deckNeed = { id: need, untilMs: performance.now() + DECK_NEED_MS };
        this.deckTab = deckTabOf(hud, need) ?? this.deckTab;
        this.deckCursor = need;
      }
      this.explainUnavailable(card.item.heldBy ?? card.item.reason ?? 'Unavailable');
    }
    this.uiListener?.();
  }

  /** What Field orders ask for next, put up at the base or queued without leaving the unit; with the base under fire, the army called to it. */
  buildNext(): void {
    if (this.orderDefend) return this.defendBase();
    if (!this.orderBuild && this.orderTrain) return this.queueUnitSpread(this.orderTrain.unitId, this.orderTrain.count);
    if (this.orderBuild) return this.pickDeckCard(this.orderBuild);
    // What the orders save for is told, never bought: the line on screen does not name it as B's.
    const me = this.sim.findPlayer(this.localNationId);
    const goal = this.repeatGoal ? me?.techTree.structures[this.repeatGoal] : undefined;
    const missing = me && goal ? goal.cost - me.credits : 0;
    if (goal && missing > 0) this.notice(`Saving for ${withArticle(goal.name)}: $${missing.toLocaleString('en-US')} more`);
    else this.notice('Nothing to order right now: Z opens the build cards');
  }

  /** Y while riding: the ridden unit flies to the front, or to `near` (where the last one fell). */
  private airliftRidden(unitId: EntityId, near: TilePos | null): void {
    const { sim, localNationId: nation, localSeatId: seat } = this;
    if (!hasAirlift(sim, nation)) return;
    if ((this.roles & this.duty.power) === 0) return this.refuse(this.heldByText(this.duty.power));
    const plan = planAirlift(sim, nation, seat, unitId, near);
    if (!plan.ok) return this.refuse(plan.why);
    const unit = sim.getEntity(unitId)!;
    // The unit whose seat is at the controls goes first: take them, also when nobody has steered it yet.
    if (!unit.drive && !this.issue({ type: 'DRIVE', unitId, heading: null, throttle: 0 })) return;
    if (this.issue({ type: 'USE_POWER', powerId: AIRLIFT.id, target: plan.spot })) this.notice(near ? 'Airlift: you are back where you fell' : 'Airlift: you are at the front');
  }

  private powerDef(powerId: string): { radiusTiles: number; kind: string } | null {
    const me = this.sim.findPlayer(this.localNationId);
    if (!me) return null;
    if (me.techTree.superweapon.id === powerId) return me.techTree.superweapon;
    return me.techTree.supportPowers.find((sp) => sp.id === powerId) ?? null;
  }

  /** Display name of one of the local nation's powers (support power or superweapon). */
  private powerName(powerId: string): string | null {
    const tree = this.sim.findPlayer(this.localNationId)?.techTree;
    if (!tree) return null;
    if (tree.superweapon.id === powerId) return tree.superweapon.name;
    return tree.supportPowers.find((sp) => sp.id === powerId)?.name ?? null;
  }

  /** Launch toast: what the power now does (a damage field says how long it lasts and that repairs stop). */
  private launchNotice(powerId: string, name: string): string {
    const sw = this.sim.findPlayer(this.localNationId)?.techTree.superweapon;
    if (sw && sw.id === powerId && sw.kind === 'damage_over_time') {
      const s = Math.round(sw.durationTicks / (this.config.tickRateHz > 0 ? this.config.tickRateHz : 20));
      return `${name} launched: ${s} s of damage to everything inside, no repairs under it`;
    }
    if (sw && sw.id === powerId && sw.kind === 'strike') return `${name} launched: heavy damage in the target area`;
    return `${name} launched`;
  }

  /** While the Airlift is aimed: where it can land. */
  private landing: LandingGround | null = null;

  private landingGround(ghost: PowerGhost | null): RenderInput['landing'] {
    if (this.powerTarget !== AIRLIFT.id) return (this.landing = null);
    this.landing ??= new LandingGround(this.sim, this.localNationId, this.localSeatId, ghost ?? screenToTile(this.cam, this.cam.viewW / 2, this.cam.viewH / 2));
    this.landing.scan();
    return { tiles: this.landing.tiles, width: this.landing.width, nearest: ghost && !ghost.valid ? this.landing.nearest(ghost) : null };
  }

  private powerGhost(): PowerGhost | null {
    if (!this.mouse.inside) return null;
    return this.powerGhostAt(this.mouse.x, this.mouse.y);
  }

  /** The aim of the armed power at screen point (sx, sy), with its validity. */
  private powerGhostAt(sx: number, sy: number): PowerGhost | null {
    if (!this.powerTarget) return null;
    const def = this.powerDef(this.powerTarget);
    if (!def) return null;
    const t = screenToTile(this.cam, sx, sy);
    if (!this.inMap(t)) return null;
    const why = this.powerRefusal(def.kind, t.x, t.y, def.radiusTiles);
    return {
      x: t.x,
      y: t.y,
      radiusTiles: def.radiusTiles,
      kind: def.kind,
      valid: why === null,
      why: why?.split(':')[0],
      ...this.friendlyGhost(def.kind, t.x, t.y, def.radiusTiles),
    };
  }

  private friendlyGhost(kind: string, x: number, y: number, radiusTiles: number): Pick<PowerGhost, 'friendly' | 'friendlyLabel'> {
    const own = this.ownInBlast(kind, x, y, radiusTiles);
    if (own.structures + own.units === 0) return { friendly: false };
    return { friendly: true, friendlyLabel: own.structures > 0 ? 'YOUR BASE IN BLAST' : `YOUR UNITS IN BLAST (${own.units})` };
  }

  /**
   * Own living structures and units a damaging power (strike or damage field) aimed at tile (x, y)
   * would hit, by the sim's own reach test (closest footprint point within the radius). Allies are
   * spared by the sim, so only the local nation's own count (units inside a transport are not hit).
   */
  private ownInBlast(kind: string, x: number, y: number, radiusTiles: number): { structures: number; units: number } {
    const out = { structures: 0, units: 0 };
    if (kind !== 'strike' && kind !== 'damage_over_time') return out;
    const S = SUBTILES_PER_TILE;
    const cx = x * S + (S >> 1);
    const cy = y * S + (S >> 1);
    const rr = radiusTiles * S * (radiusTiles * S);
    for (const e of this.sim.state.entities) {
      if (e.hp <= 0 || e.ownerId !== this.localNationId) continue;
      if (e.kind === 'structure') {
        const px = Math.min(Math.max(cx, e.x), e.x + e.tileW * S - 1);
        const py = Math.min(Math.max(cy, e.y), e.y + e.tileH * S - 1);
        if ((px - cx) * (px - cx) + (py - cy) * (py - cy) <= rr) out.structures++;
      } else if (e.kind === 'unit' && e.transportId === null) {
        if ((e.x - cx) * (e.x - cx) + (e.y - cy) * (e.y - cy) <= rr) out.units++;
      }
    }
    return out;
  }

  /** Why a power of `kind` cannot land on tile (x, y), or null when it can (drops need visible open ground, repairs something damaged). */
  private powerRefusal(kind: string, x: number, y: number, radiusTiles: number): string | null {
    if (kind === 'airlift') return airliftRefusal(this.sim, this.localNationId, this.localSeatId, { x, y });
    if (kind === 'repair') return this.sim.hurtNear(this.localNationId, { x, y }, radiusTiles).length ? null : 'Nothing to repair here: aim at damaged units or buildings of yours';
    if (kind !== 'spawn') return null;
    const st = this.sim.state;
    const i = y * st.width + x;
    if (this.sim.getVisibility(this.localNationId)[i] !== 2) return 'Drop zone must be in view: pick a spot you can see';
    if (!isTerrainPassable(st.tiles[i]) || st.structureGrid[i] !== 0) return 'Drop zone must be open ground';
    return null;
  }

  private firePowerAt(sx: number, sy: number): void {
    const id = this.powerTarget;
    if (!id) return;
    // Validate the point actually clicked / tapped (on touch the mouse position is not the tap).
    const g = this.powerGhostAt(sx, sy);
    if (!g || !g.valid) {
      // Keep aiming, and say why on screen (the refusal blip alone is silent while sound is muted).
      const why = g ? (this.powerRefusal(g.kind, g.x, g.y, g.radiusTiles) ?? 'Cannot target there') : 'Pick a spot on the map';
      this.refuse(g && this.landing?.nearest(g) ? `${why}. The nearest place that works is marked` : why);
      this.uiListener?.();
      return;
    }
    const t = screenToTile(this.cam, sx, sy);
    if (!this.inMap(t)) return;
    // Paused (aimed before the pause): keep the aim, so the click after P fires it.
    if (this.pausedNow) return this.explainUnavailable(this.pausedRefusal());
    // Own buildings in the blast: the first click only warns; a second click on the same spot fires.
    const def = this.powerDef(id);
    const own = def ? this.ownInBlast(def.kind, t.x, t.y, def.radiusTiles) : { structures: 0, units: 0 };
    const c = this.friendlyFireConfirm;
    const confirmed = !!c && c.powerId === id && Math.abs(c.x - t.x) <= 1 && Math.abs(c.y - t.y) <= 1;
    if (own.structures + own.units > 0 && !confirmed) {
      this.friendlyFireConfirm = { powerId: id, x: t.x, y: t.y };
      const what = [
        own.structures ? `${own.structures} ${own.structures === 1 ? 'building' : 'buildings'}` : '',
        own.units ? `${own.units} ${own.units === 1 ? 'unit' : 'units'}` : '',
      ].filter(Boolean).join(' and ');
      this.refuse(`Your own forces are in the blast (${what}): ${this.touchInput ? 'tap' : 'click'} the same spot again to fire anyway`);
      this.uiListener?.();
      return;
    }
    this.friendlyFireConfirm = null;
    this.powerTarget = null;
    if (!this.issue({ type: 'USE_POWER', powerId: id, target: { x: t.x, y: t.y } })) return;
    this.audio.powerFired();
    const name = this.powerName(id);
    if (name) this.notice(this.launchNotice(id, name));
    this.markers.push({ tx: t.x, ty: t.y, color: '#f472b6', bornMs: performance.now() });
  }

  get cursorMode(): CursorMode {
    return this.mode;
  }

  /** Toggle a tool mode from the sidebar (clicking the active tool turns it off). */
  toggleCursorMode(m: Exclude<CursorMode, 'normal'>): void {
    if (this.mode !== m) {
      const need = this.duty[m];
      if ((this.roles & need) === 0) return this.refuse(this.heldByText(need));
    }
    this.mode = this.mode === m ? 'normal' : m;
    if (this.mode !== 'normal') this.disarmPointer('mode');
    this.updateCursor();
    this.uiListener?.();
  }

  private exitCursorMode(): void {
    this.mode = 'normal';
    this.updateCursor();
  }

  /**
   * Only one pointer action is ever armed: arming `keep` (placement, a tool mode, a power aim or
   * attack-move) disarms the others, so the next click does what the HUD says it will.
   */
  private disarmPointer(keep: 'placement' | 'mode' | 'power' | 'attackMove' | 'ping' | 'move' | 'drones'): void {
    this.crisis?.disarm();
    if (keep !== 'drones') this.dronesArmed = false;
    if (keep !== 'ping') this.pingArmed = false;
    if (keep !== 'move') this.plainMoveArmed = false;
    if (keep !== 'power') this.powerTarget = null;
    if (keep !== 'attackMove') this.attackMoveArmed = false;
    if (keep !== 'placement') this.cancelPlacement();
    if (keep !== 'mode' && this.mode !== 'normal') this.exitCursorMode();
  }

  /** What a left-click under the cursor would do in the current tool mode (for highlight + cursor). */
  private toolHover(): ToolHover | null {
    if (this.mode === 'normal' || !this.mouse.inside) return null;
    const e = this.pick(this.mouse.x, this.mouse.y);
    if (!e || e.kind !== 'structure' || e.ownerId !== this.localNationId) return null;
    return this.toolOn(e, this.mode);
  }

  /** What the repair or sell tool would do to an own building, with its label. */
  private toolOn(e: Entity, tool: Exclude<CursorMode, 'normal'>): ToolHover {
    if (tool === 'repair') {
      if (!mayRepair(this.sim, this.roles, e)) return { id: e.id, kind: 'repair', valid: false, label: this.heldByText(repairDuty(this.sim, e)) };
      const valid = e.complete && (e.repairing || e.hp < e.maxHp);
      const label = !e.complete ? 'Under construction' : e.repairing ? 'Stop repair' : valid ? 'Repair' : FULL_HEALTH;
      return { id: e.id, kind: 'repair', valid, label };
    }
    if ((this.roles & this.duty.sell) === 0) return { id: e.id, kind: 'sell', valid: false, label: this.heldByText(this.duty.sell) };
    const value = this.sim.sellValue(e);
    // Playtest 7: selling a power plant near the limit dropped the base into LOW POWER unannounced.
    const def = this.sim.getStructureDef(e);
    const me = this.sim.findPlayer(this.localNationId);
    const dropsPower = !!me && !!def && e.complete && def.power > 0 && me.powerProduced - def.power < me.powerConsumed;
    const low = dropsPower ? (me.lowPower ? ' · power stays LOW' : ' · power goes LOW') : '';
    return { id: e.id, kind: 'sell', valid: true, label: (e.complete ? 'Sell +$' : 'Cancel +$') + String(value) + (this.sim.keptFreeUnitCost(e) > 0 ? ' · you keep its harvester' : '') + low };
  }

  /**
   * Normal mode with own units selected: what a click on the hovered spot would order (right-click,
   * or a left-click in Simple controls) — attack a hostile target, capture a tech building with an
   * engineer, or (Simple controls) move to the ground tile. Null when a click would just select.
   */
  /** The match ended live (not during a reload catch-up): the HUD may hold the results for a beat. */
  get finishedLive(): boolean {
    return this.finishTick !== null && this.finishLive;
  }

  /**
   * The deciding spot: the last visible structure destroyed whose nation is now defeated, else the
   * spawn of a defeated nation (a surrender), else nothing (a draw / time limit keeps the camera).
   */
  private startFinishMoment(): void {
    const st = this.sim.state;
    const d = this.lastStructureDeath;
    let to: { x: number; y: number } | null = null;
    const goalMet = this.sim.objectiveStatus?.met ?? false;
    if (d && (goalMet || this.sim.findPlayer(d.ownerId)?.defeated)) to = { x: d.x / SUBTILES_PER_TILE, y: d.y / SUBTILES_PER_TILE };
    else {
      const loser = st.players.find((p) => p.defeated && ((st.winnerMask >> p.index) & 1) === 0 && p.id !== this.localNationId) ?? st.players.find((p) => p.defeated || (goalMet && p.id === this.localNationId));
      if (loser) to = { x: loser.spawn.x + 0.5, y: loser.spawn.y + 0.5 };
    }
    if (to && this.views.battle && !reducedMotionNow()) return this.startFinale(this.views.battle, to);
    // Watching from orbit, the player comes down to the deciding spot.
    if (this.views.away) return this.views.toCommand(to);
    if (!to) return;
    const w = gridToWorld(to.x, to.y);
    const off = focusOffset(this.cam);
    // A fling's drift is not 'the player moved the camera': it would cancel the ease at once.
    this.fling = null;
    this.finishMoment = { fromX: this.cam.x, fromY: this.cam.y, toX: w.x - off.x, toY: w.y - off.y, startMs: performance.now(), setX: this.cam.x, setY: this.cam.y };
  }

  private startFinale(battle: BattleView, spot: { x: number; y: number }): void {
    const { eye } = battle;
    const st = this.sim.state;
    this.views.standOver(spot);
    const won = ((st.winnerMask >> (this.sim.findPlayer(this.localNationId)?.index ?? 0)) & 1) === 1;
    this.fling = null;
    this.finale = new Finale(performance.now(), spot, Math.atan2(eye.z - spot.y, eye.x - spot.x), won, () => this.views.riseOverCountry(spot, CLIMB_MS, this.config.mapId === WORLD_MAP_ID ? (this.winner?.spawn ?? null) : null));
  }

  private get finalePlaying(): boolean {
    return this.finale?.playing(performance.now()) ?? false;
  }

  /** How long the results wait for the end of the match to play out; 0 = there is nothing in 3D to wait for. */
  get finaleMs(): number {
    return this.finale ? FINALE_MS : 0;
  }

  /** The nation whose colours go up at the end: the player's own if it won, else the winner. */
  get victor(): string | null {
    return this.winner?.techTree.country.id ?? null;
  }

  private get winner() {
    const { players, winnerMask } = this.sim.state;
    const winners = players.filter((p) => ((winnerMask >> p.index) & 1) === 1);
    return winners.find((p) => p.id === this.localNationId) ?? winners[0];
  }

  /** The picture of the winner's emblem, for the banner over the country. */
  raiseBanner(emblemSvg: string | null): void {
    if (this.finale && !this.banner && this.victor) this.banner = new VictoryBanner(this.config.mapId, this.victor, emblemSvg);
  }

  /** The results are wanted now: the rest goes on behind them. */
  skipFinale(): void {
    this.finale?.skip();
  }

  /** From the results back down to the battlefield, over the place that decided it. */
  backToField(): void {
    const { finale } = this;
    if (!finale) return;
    if (this.views.battle) this.views.battle.view.orbit = null;
    this.finale = this.banner = null;
    this.views.toCommand(finale.spot);
  }

  get highlights(): Highlights {
    return this.highlightLog.result;
  }

  /** Eases the camera to the finish spot over FINISH_PAN_MS (a jump with reduced motion); the player's own pan ends it. */
  private stepFinishMoment(now: number, reduced: boolean): void {
    const m = this.finishMoment;
    if (!m) return;
    if (this.cam.x !== m.setX || this.cam.y !== m.setY) {
      this.finishMoment = null; // the player moved the camera: they take over
      return;
    }
    const t = reduced ? 1 : Math.min(1, (now - m.startMs) / FINISH_PAN_MS);
    const k = 1 - (1 - t) ** 3;
    this.cam.x = m.fromX + (m.toX - m.fromX) * k;
    this.cam.y = m.fromY + (m.toY - m.fromY) * k;
    clampCamera(this.cam, this.sim.state.width, this.sim.state.height);
    m.setX = this.cam.x;
    m.setY = this.cam.y;
    if (t >= 1) this.finishMoment = null;
  }

  private refineryRoomCache: { tick: number; room: boolean | null } | null = null;

  /** HudSnapshot.refineryRoom, recomputed at most every REFINERY_ROOM_TICKS. */
  private refineryRoom(income: number | null): boolean | null {
    // Polish loop 52: while the base field runs dry, the expand goal needs room by FRESH ore (a refinery
    // by the dry field added nothing and the goal never cleared), so it is checked then too.
    const fresh = this.expandToFreshOre();
    if (!fresh && (income === null || income >= LOW_INCOME_PER_MIN)) return null;
    const tick = this.sim.tick;
    const c = this.refineryRoomCache;
    if (c && tick >= c.tick && tick - c.tick < REFINERY_ROOM_TICKS) return c.room;
    const me = this.sim.findPlayer(this.localNationId);
    const id = me ? Object.keys(me.techTree.structures).find((k) => me.techTree.structures[k].role === 'refinery' && me.techTree.structures[k].buildable) : undefined;
    let room: boolean | null = null;
    if (id) {
      const vis = this.sim.getVisibility(this.localNationId);
      room = refinerySpot(this.sim, this.localNationId, id, (u) => isEntityVisibleTo(this.sim, vis, this.localNationId, u), { ...this.refineryOpts(fresh), any: true }) !== null;
    }
    this.refineryRoomCache = { tick, room };
    return room;
  }

  /** The base field is running out: a new refinery goes by fresh ore (refinerySpot freshFrom), not the dry field. */
  private expandToFreshOre(): boolean {
    return this.baseOre(this.steadyIncomePerMin())?.low ?? false;
  }

  /** A visible hostile structure or armed unit stands within `r` tiles of tile (x, y). */
  private hostilesNear(x: number, y: number, r: number): boolean {
    const vis = this.sim.getVisibility(this.localNationId);
    const S = SUBTILES_PER_TILE;
    for (const e of this.sim.state.entities) {
      if (e.hp <= 0 || e.ownerId === NEUTRAL_OWNER_ID || relationOf(this.sim, this.localNationId, e.ownerId) !== 'enemy') continue;
      if (e.kind === 'unit' && !this.sim.getUnitDef(e)?.weapon) continue;
      if (!isEntityVisibleTo(this.sim, vis, this.localNationId, e)) continue;
      const dx = Math.floor(e.x / S) - x;
      const dy = Math.floor(e.y / S) - y;
      if (dx * dx + dy * dy <= r * r) return true;
    }
    return false;
  }

  /** refinerySpot options: fresh ore only while the base field runs dry; always lean away from the enemy (playtest 11). */
  private refineryOpts(fresh: boolean): RefinerySpotOpts {
    const enemy = this.enemyDirection().tile;
    return fresh ? { freshFrom: BASE_ORE_RADIUS_TILES, enemy } : { enemy };
  }

  /**
   * HudSnapshot.baseOre, recomputed at most every REFINERY_ROOM_TICKS: the ore on explored tiles within
   * BASE_ORE_RADIUS_TILES of each completed own refinery, in credits, and how long it lasts at `income`.
   */
  private baseOre(income: number | null): HudSnapshot['baseOre'] {
    const tick = this.sim.tick;
    const c = this.baseOreCache;
    if (c && tick >= c.tick && tick - c.tick < REFINERY_ROOM_TICKS) return c.value;
    const value = this.measureBaseOre(income);
    this.baseOreCache = { tick, value };
    return value;
  }

  private measureBaseOre(income: number | null): HudSnapshot['baseOre'] {
    const me = this.sim.findPlayer(this.localNationId);
    if (!me) return null;
    const st = this.sim.state;
    const { width, height } = st;
    const refineries = st.entities.filter((e) => e.ownerId === me.id && e.kind === 'structure' && e.complete && e.hp > 0 && this.sim.getStructureDef(e)?.role === 'refinery');
    if (!refineries.length) return null;
    const vis = this.sim.getVisibility(this.localNationId);
    const counted = new Uint8Array(width * height);
    const R = BASE_ORE_RADIUS_TILES;
    let ore = 0;
    for (const r of refineries) {
      const cx = Math.floor(r.x / SUBTILES_PER_TILE) + Math.floor(r.tileW / 2);
      const cy = Math.floor(r.y / SUBTILES_PER_TILE) + Math.floor(r.tileH / 2);
      for (let y = Math.max(0, cy - R); y <= Math.min(height - 1, cy + R); y++)
        for (let x = Math.max(0, cx - R); x <= Math.min(width - 1, cx + R); x++) {
          const i = y * width + x;
          if (counted[i] || (x - cx) * (x - cx) + (y - cy) * (y - cy) > R * R) continue;
          counted[i] = 1;
          if (vis[i] > 0 && st.tiles[i] === Terrain.Ore) ore += st.ore[i];
        }
    }
    const credits = Math.floor((ore * CREDITS_PER_ORE * me.techTree.economy.harvestYieldPct) / 100);
    this.baseOrePeak = Math.max(this.baseOrePeak, credits);
    const secondsLeft = income !== null && income > 0 ? Math.round((credits * 60) / income) : null;
    // Playtest 13: a refinery whose field lies past the radius (or not yet explored) read 0 credits and
    // 'used up' before its first harvest. Empty only counts once ore was seen there.
    const low = (credits === 0 && this.baseOrePeak > 0) || (secondsLeft !== null && secondsLeft < ORE_LOW_SECONDS) || credits * 4 < this.baseOrePeak;
    return { credits, secondsLeft, low };
  }

  /** One warn alert when the base ore forecast turns low (re-armed once it is plentiful again); Space goes to a refinery spot. */
  private watchBaseOre(): void {
    if (this.finishTick !== null || this.sim.state.phase !== 'running') return;
    const ore = this.baseOre(this.steadyIncomePerMin());
    if (!ore) return;
    if (!ore.low) {
      if (ore.secondsLeft !== null && ore.secondsLeft >= 2 * ORE_LOW_SECONDS) this.oreLowWarned = this.oreDryWarned = false;
      return;
    }
    const dry = ore.credits === 0;
    if (dry ? this.oreDryWarned : this.oreLowWarned) return;
    this.oreLowWarned = true;
    this.oreDryWarned = dry;
    const me = this.sim.findPlayer(this.localNationId);
    const id = me ? Object.keys(me.techTree.structures).find((k) => me.techTree.structures[k].role === 'refinery' && me.techTree.structures[k].buildable) : undefined;
    const vis = this.sim.getVisibility(this.localNationId);
    const spot = id ? refinerySpot(this.sim, this.localNationId, id, (u) => isEntityVisibleTo(this.sim, vis, this.localNationId, u), this.refineryOpts(true)) : null;
    const min = ore.secondsLeft !== null && ore.secondsLeft > 0 ? Math.max(1, Math.round(ore.secondsLeft / 60)) : null;
    this.audio.oreLow(spot, dry ? 'Ore near your base is used up: expand to fresh ore' : min !== null ? `Ore near your base runs out in ~${min} min: expand to fresh ore` : undefined);
  }

  /**
   * Harvest income over a full minute of harvesting, else null (the base ore forecast). Playtest 13:
   * the first unload over a 10 s window read as ~$4,000/min, so the field 'ran out' in under 4 minutes
   * at 0:58 and the Expand order came before the first real harvest; the estimate jumped 8 min -> <1 min.
   */
  private steadyIncomePerMin(): number | null {
    const a = this.harvestSamples[0];
    const b = this.harvestSamples.at(-1);
    const hz = this.config.tickRateHz > 0 ? this.config.tickRateHz : 20;
    if (!a || !b || a.harvested <= 0 || b.tick - a.tick < 55 * hz) return null;
    return this.incomePerMin();
  }

  /** Harvest income per minute over the sampled window (at least 10 s of game time), else null. */
  private incomePerMin(): number | null {
    const a = this.harvestSamples[0];
    const b = this.harvestSamples.at(-1);
    const hz = this.config.tickRateHz > 0 ? this.config.tickRateHz : 20;
    if (!a || !b || b.tick - a.tick < 10 * hz) return null;
    // The last minute's harvest says nothing of the next once the refineries or the harvesters are gone.
    if (!this.harvesterCount() || !ownEntities(this.sim, this.localNationId).some((e) => e.kind === 'structure' && e.hp > 0 && e.complete && this.sim.getStructureDef(e)?.role === 'refinery')) return 0;
    return Math.round(((b.harvested - a.harvested) * 60 * hz) / (b.tick - a.tick));
  }

  /** Tiles over the ground at which a unit is drawn now. */
  private drawnUp(e: Entity): number {
    return drawnAt(this.views.battle ?? {}, e, 1, this.drawn).up;
  }
  private readonly drawn: DrawnPlace = { x: 0, y: 0, up: 0 };

  /** Records one shot for the weapon fx (renderer drawShots): ends, warhead and splash at fire time. */
  private pushShot(shooter: Entity, target: Entity | null, toX: number, toY: number, toUp: number): void {
    const fired = firedOf(this.sim, shooter, target && damageClassOf(this.sim, target));
    if (!fired) return;
    // A big battle fires hundreds of shots a second: keep the newest.
    if (this.shotFx.length >= SHOT_FX_CAP) this.shotFx.splice(0, this.shotFx.length - SHOT_FX_CAP + 1);
    const from = shooter.kind === 'structure' ? entityCenter(shooter) : { x: shooter.x, y: shooter.y };
    this.shotFx.push({
      shooterId: shooter.id,
      targetId: target?.id ?? -1,
      fromX: from.x,
      fromY: from.y,
      fromUp: muzzleUp(shooter, this.drawnUp(shooter)),
      toX,
      toY,
      toUp,
      warhead: fired.warhead,
      at: fired.at,
      splashTiles: fired.splashTiles,
      damage: fired.damage,
      bornMs: this.pictureMs(),
    });
  }

  /**
   * A hostile shot at a unit of the one-tap ATTACK: remember its shooter as that unit's last hit (the
   * wipe notice names the main killers). A shooter on a tile the local nation does not see counts as
   * 'unseen', so the notice never names what the fog hides.
   */
  private armyHit(shooter: Entity, target: Entity): void {
    if (!this.attackGroup.length || target.ownerId !== this.localNationId || shooter.ownerId === this.localNationId) return;
    if (!this.attackGroup.includes(target.id)) return;
    const { width, height } = this.sim.state;
    const at = shooter.kind === 'structure' ? entityCenter(shooter) : { x: shooter.x, y: shooter.y };
    const tx = Math.floor(at.x / SUBTILES_PER_TILE);
    const ty = Math.floor(at.y / SUBTILES_PER_TILE);
    const seen = tx >= 0 && ty >= 0 && tx < width && ty < height && this.sim.getVisibility(this.localNationId)[ty * width + tx] === 2;
    const key = seen ? `${shooter.kind}:${shooter.typeId}` : 'unseen';
    if (!this.attackKillerInfo.has(key)) {
      if (!seen) this.attackKillerInfo.set(key, { name: 'unseen', kind: 'unseen', cls: null });
      else if (shooter.kind === 'structure') {
        const def = this.sim.getStructureDef(shooter);
        this.attackKillerInfo.set(key, { name: def?.name ?? shooter.typeId, kind: 'structure', cls: def?.armorClass ?? 'structure' });
      } else {
        const def = this.sim.getUnitDef(shooter);
        this.attackKillerInfo.set(key, { name: def?.name ?? shooter.typeId, kind: 'unit', cls: def?.armorClass ?? 'none' });
      }
    }
    this.attackLastHit.set(target.id, key);
  }

  /** The one-tap ATTACK's main killers (top two by units lost), from each lost unit's last hit. */
  private attackKillers(): AttackKiller[] {
    const counts = new Map<string, number>();
    for (const id of this.attackGroup) {
      const k = this.attackLastHit.get(id);
      if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const out: AttackKiller[] = [];
    for (const [k, count] of counts) {
      const info = this.attackKillerInfo.get(k);
      if (info) out.push({ ...info, count });
    }
    return out.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 2);
  }

  /**
   * An own damaging support power whose structure stands (the wipe counter names it), and the own
   * superweapon once its site stands if it damages. Polish loop 52: only strike / damage-over-time
   * kinds hurt defences; a repair, reveal or spawn power was named as the counter.
   */
  private strikeOptions(): { power: string | null; superweapon: string | null } {
    const me = this.sim.findPlayer(this.localNationId);
    if (!me) return { power: null, superweapon: null };
    const stands = (typeId: string) => ownEntities(this.sim, me.id).some((e) => e.kind === 'structure' && e.complete && e.hp > 0 && e.typeId === typeId);
    const damages = (kind: string) => kind === 'strike' || kind === 'damage_over_time';
    const sp = me.techTree.supportPowers.find((x) => damages(x.kind) && stands(x.requiresStructure));
    const sw = me.techTree.superweapon;
    return { power: sp?.name ?? null, superweapon: sw && damages(sw.kind) && stands(sw.requiresStructure) ? sw.name : null };
  }

  private orderHover(): OrderHover | null {
    if (this.mode !== 'normal' || !this.mouse.inside || this.touchInput || this.drag?.active) return null;
    if (this.placement || this.powerTarget || this.pingArmed || this.attackMoveArmed || this.plainMoveArmed) return null;
    if (this.dronesArmed) {
      const at = this.pick(this.mouse.x, this.mouse.y);
      const best = at && rightClickOrder(this.sim, this.localNationId, at.ownerId) === 'ATTACK' ? answers(this.sim, readyTeams(this.sim, this.localNationId, this.mayCommand), at) : null;
      return at && best ? { kind: 'attack', id: at.id, tile: null, says: forecastWords(best.forecast) } : null;
    }
    const units = this.selectedOwnUnits();
    if (!units.length) return null;
    const e = this.pick(this.mouse.x, this.mouse.y);
    if (!e) {
      if (!this.simpleControls) return null;
      const tile = screenToTile(this.cam, this.mouse.x, this.mouse.y);
      return this.inMap(tile) ? { kind: 'move', id: null, tile: { x: tile.x, y: tile.y } } : null;
    }
    if (rightClickOrder(this.sim, this.localNationId, e.ownerId) !== 'ATTACK') return null;
    // A remembered (fogged) building is not a target: the click moves there (commandAt).
    if (!isEntityVisibleTo(this.sim, this.sim.getVisibility(this.localNationId), this.localNationId, e)) return null;
    if (this.sim.isTechStructure(e)) {
      const capture = this.sim.isEngineerCapturable(e) && units.some((u) => !!this.sim.getUnitDef(u)?.canCapture);
      return capture ? { kind: 'capture', id: e.id, tile: null } : null;
    }
    const teams = units.filter((u) => isDroneTeam(this.sim, u));
    const best = teams.length ? answers(this.sim, teams, e) : null;
    const others = teams.length ? units.filter((u) => !teams.includes(u)) : units;
    const m = this.matchup(others, e);
    if (best) {
      const { text, color } = forecastWords(best.forecast);
      return { kind: 'attack', id: e.id, tile: null, says: { text: m ? `Attack · drone: ${text}` : text, color } };
    }
    if (!m) return null;
    if (m.effect === 'weak' && !this.weakMatchupHinted) {
      this.weakMatchupHinted = true;
      this.notice(m.weakText);
    }
    return { kind: 'attack', id: e.id, tile: null, effect: m.effect };
  }

  /**
   * Matchup (polish loop 44) of `units` against `e`: the same vsPct and armour the sim uses, so
   * the hover (and, on touch, the attack tap) teaches counters. Null when none of them can hit it.
   */
  private matchup(units: readonly Entity[], e: Entity): { effect: AttackEffect; weakText: string; key: string } | null {
    const weapons: WeaponDefinition[] = [];
    const hunts: number[] = [];
    let first: string | null = null;
    for (const u of units) {
      const d = this.sim.getUnitDef(u);
      if (!d?.weapon || !mayHit(d.weapon, e)) continue;
      weapons.push(d.weapon);
      hunts.push(d.hunts?.[e.typeId] ?? 100);
      first ??= d.name;
    }
    if (!weapons.length) return null;
    const cls = damageClassOf(this.sim, e);
    const effect = attackEffect(weapons, cls, e.armor, hunts) ?? 'ok';
    const target = e.kind === 'structure' ? (structureName(this.sim, e) ?? 'this target') : (this.sim.getUnitDef(e)?.name ?? 'this target');
    return {
      effect,
      weakText: weakText(first === null ? 'these units' : pluralUnit(first, 2), pluralUnit(target, 2), (e.kind === 'unit' && e.naval && hunters(this.sim.findPlayer(this.localNationId)?.techTree.units ?? {}, e.typeId, cls, e.armor)) || COUNTER_HINT[cls]),
      key: `${first}|${target}`,
    };
  }

  private updateCursor(order: OrderHover | null = null): void {
    if (!this.canvas) return;
    let cursor = '';
    if (this.views.pilot) cursor = this.views.mourning ? 'default' : 'none';
    else if (this.views.kind === 'globe') cursor = this.crisis?.armedCard ? 'crosshair' : 'zoom-in';
    else if (this.mode !== 'normal') cursor = this.toolHover()?.valid ? 'pointer' : 'not-allowed';
    else if (this.dronesArmed) cursor = order ? 'crosshair' : 'not-allowed';
    else if (order) cursor = order.kind === 'attack' ? 'crosshair' : order.kind === 'capture' ? 'pointer' : 'move';
    if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
  }

  /**
   * Map ping for this nation's seats and, when allied, every ally's seats: the relay has no alliance
   * channel, so each ally gets a direct ping (own seats are in every copy; the client drops repeats).
   */
  /** Arm (or disarm) a one-shot map ping: the next tap / left-click on the battlefield pings that spot. */
  armPing(on = !this.pingArmed): void {
    if (this.offline || this.finishTick !== null) return;
    if (on) this.disarmPointer('ping');
    this.pingArmed = on;
    this.uiListener?.();
  }

  /**
   * Arm (or disarm) a one-shot plain move: the next tap / left-click on the ground moves the selected
   * units without stopping to fight (a retreat). Simple controls and touch otherwise attack-move.
   */
  armPlainMove(on = !this.plainMoveArmed): void {
    if (this.finishTick !== null) return;
    if (on && this.selectedOwnUnits().length === 0) {
      this.notice('Select your units first, then MOVE to pull them back');
      on = false;
    }
    if (on) this.disarmPointer('move');
    this.plainMoveArmed = on;
    this.uiListener?.();
  }

  /** Arm (or disarm) attack-move: the next left-click is a destination, and armed units fight on the way. */
  armAttackMove(on = !this.attackMoveArmed): void {
    if (this.finishTick !== null) return;
    const armed = on && this.armedSelection();
    if (armed) this.disarmPointer('attackMove');
    else if (on) this.notice('Select combat units first, then G to attack-move');
    this.attackMoveArmed = armed;
    this.uiListener?.();
  }

  /** A plain move (retreat) was ordered: say once what it means. */
  private noteRetreat(text = 'Retreating: units will not stop to fight'): void {
    if (this.retreatExplained) return;
    this.retreatExplained = true;
    this.notice(text);
  }

  /** Fire the armed ping at screen point (sx, sy) and disarm it. */
  private firePingAt(sx: number, sy: number): void {
    this.pingArmed = false;
    const t = screenToTile(this.cam, sx, sy);
    if (this.inMap(t)) this.sendPing(t.x, t.y);
    this.uiListener?.();
  }

  private sendPing(x: number, y: number): void {
    const relay = getRelay();
    const allies = this.allyCountryIds();
    if (allies.length === 0) return relay.sendMapPing(x, y);
    for (const to of allies) relay.sendMapPing(x, y, { to });
  }

  /** Country ids of the local nation's live allies (the relay has no alliances: allied comms fan out per ally). */
  allyCountryIds(): string[] {
    return this.sim.state.players
      .filter((p) => p.id !== this.localNationId && !p.defeated && this.sim.isAllied(this.localNationId, p.id))
      .map((p) => p.techTree.country.id);
  }

  /**
   * Chat to the alliance: one direct line per ally (each reaches that ally's seats and our own).
   * 'none' without allies (or text); 'limited' when the relay's chat limit has no room for every
   * ally's copy right now (nothing is sent, so the draft can be kept for a retry).
   */
  sendAllyChat(text: string): 'sent' | 'none' | 'limited' {
    const allies = this.allyCountryIds();
    if (allies.length === 0 || !text.trim()) return 'none';
    const relay = getRelay();
    if (relay.chatRoom() < allies.length) return 'limited';
    for (const to of allies) relay.sendChat(text, { to });
    return 'sent';
  }

  private sellYardArm: { id: EntityId; atMs: number } | null = null;

  private isLastYard(e: Entity): boolean {
    if (this.sim.getStructureDef(e)?.role !== 'construction') return false;
    return !this.sim.state.entities.some(
      (o) => o !== e && o.ownerId === e.ownerId && o.kind === 'structure' && o.hp > 0 && this.sim.getStructureDef(o)?.role === 'construction',
    );
  }

  /** The command bar's Repair / Sell on the one selected building (no tool mode to leave armed). */
  toolOnSelected(tool: Exclude<CursorMode, 'normal'>): void {
    const e = this.selectedBuilding();
    if (!e) return;
    const duty = tool === 'sell' ? this.duty.sell : repairDuty(this.sim, e);
    if (tool === 'sell' ? (this.roles & this.duty.sell) === 0 : !mayRepair(this.sim, this.roles, e)) return this.refuse(this.heldByText(duty));
    this.applyToolTo(e, tool);
    this.uiListener?.();
  }

  private selectedBuilding(): Entity | null {
    if (this.selection.size !== 1) return null;
    const e = this.sim.getEntity([...this.selection][0]);
    return e && e.kind === 'structure' && e.hp > 0 && e.ownerId === this.localNationId ? e : null;
  }

  private hudBuilding(): HudSnapshot['selection']['building'] {
    const e = this.selectedBuilding();
    if (!e || this.finishTick !== null) return null;
    const repair = this.toolOn(e, 'repair');
    const canSell = (this.roles & this.duty.sell) !== 0;
    return {
      repair: { label: repair.label, enabled: repair.valid, heldBy: mayRepair(this.sim, this.roles, e) ? null : repair.label, active: e.repairing },
      sell: { label: this.toolOn(e, 'sell').label, heldBy: canSell ? null : this.heldByText(this.duty.sell) },
    };
  }

  private applyTool(sx: number, sy: number): void {
    if (this.mode === 'normal') return;
    this.applyToolTo(this.pick(sx, sy), this.mode);
  }

  private applyToolTo(e: Entity | null, tool: Exclude<CursorMode, 'normal'>): void {
    if (!e || e.kind !== 'structure' || e.ownerId !== this.localNationId) return;
    const tx = Math.floor(e.x / SUBTILES_PER_TILE) + Math.floor(e.tileW / 2);
    const ty = Math.floor(e.y / SUBTILES_PER_TILE) + Math.floor(e.tileH / 2);
    if (tool === 'repair') {
      if (!e.complete || (!e.repairing && e.hp >= e.maxHp)) return;
      if (!this.issue({ type: 'REPAIR', structureIds: [e.id], enabled: !e.repairing })) return;
      this.markers.push({ tx, ty, color: '#4ade80', bornMs: performance.now() });
    } else {
      // Already sold, the SELL not run yet (the tool stays armed; a double tap sent a second one).
      if (this.pendingSells.has(e.id)) return;
      // Selling the last Construction Yard ends base building: ask for a second click first.
      const lastYard = e.complete && this.isLastYard(e);
      if (lastYard) {
        const now = performance.now();
        if (this.sellYardArm?.id !== e.id || now - this.sellYardArm.atMs > SELL_YARD_CONFIRM_MS) {
          this.sellYardArm = { id: e.id, atMs: now };
          return this.refuse(SELL_LAST_YARD_CONFIRM);
        }
      }
      this.sellYardArm = null;
      if (!this.issue({ type: 'SELL', structureId: e.id })) return;
      // Its queue moves once the SELL has run and the structure is gone (settleSells).
      this.pendingSells.set(e.id, { e, queue: e.complete ? [...e.productionQueue] : [], sinceTick: this.sim.state.tick });
      this.selection.delete(e.id);
      this.markers.push({ tx, ty, color: '#fbbf24', bornMs: performance.now() });
      if (lastYard) {
        // Confirmed (playtest 6): the 'tap it again to confirm' prompt is answered, so it must not sit
        // next to the 'Your base is gone' clock, and the sell tool ends (base building is over).
        if (this.hint?.text === SELL_LAST_YARD_CONFIRM) this.hint = null;
        this.exitCursorMode();
        this.uiListener?.();
      }
    }
  }

  /**
   * Playtest 10: selling one of two War Factories silently dropped its whole queue (the sim refunds the
   * unit in progress and drops the unpaid rest). The queue moves to the same kind of producer with the
   * shortest queue (queued again, paid as each starts); without one, the HUD says it was cancelled.
   */
  /**
   * After each step: a pending SELL that ran either removed its structure (its queue moves, see
   * moveSoldQueue) or was refused by the sim (shared nations sell one building per SELL_INTERVAL): the
   * structure keeps its queue and the HUD says so. A structure destroyed first just drops out.
   */
  private settleSells(commands: readonly GameCommand[]): void {
    const tick = this.sim.state.tick;
    for (const [id, p] of this.pendingSells) {
      const ran = commands.some((c) => c.type === 'SELL' && c.structureId === id && c.playerId === this.localSeatId);
      const e = this.sim.getEntity(id);
      const gone = !e || e.hp <= 0;
      if (ran) {
        this.pendingSells.delete(id);
        if (gone) {
          if (p.queue.length) this.moveSoldQueue(p.e, p.queue);
        } else {
          const me = this.sim.findPlayer(this.localNationId);
          const name = this.sim.getStructureDef(p.e)?.name ?? 'Structure';
          const busy = !!me && me.lastSellTick >= 0 && tick - me.lastSellTick < SELL_INTERVAL;
          this.refuse(busy ? `${name} not sold: your nation sells one building at a time. Try again` : `${name} not sold`);
        }
      } else if (gone || tick - p.sinceTick > SELL_PENDING_MAX_TICKS) this.pendingSells.delete(id);
      else p.queue = e.complete ? [...e.productionQueue] : [];
    }
  }

  private moveSoldQueue(sold: Entity, queue: readonly string[]): void {
    const name = this.sim.getStructureDef(sold)?.name ?? 'Factory';
    let to: Entity | null = null;
    for (const o of this.sim.state.entities) {
      if (o === sold || o.kind !== 'structure' || o.hp <= 0 || !o.complete || o.ownerId !== sold.ownerId || o.typeId !== sold.typeId) continue;
      if (!to || o.productionQueue.length < to.productionQueue.length) to = o;
    }
    if (!to) {
      this.notice(`${name} sold: its queue of ${queue.length} was cancelled (the unit in production refunded)`);
      return;
    }
    // Each run is pre-checked (polish loop 51: a refused one, such as the Mining seat's harvester or
    // the per-commander cap, stopped the move and was reported as 'no room').
    const space = this.sim.queueRoomFor(this.localSeatId, to.id);
    let room = space.room;
    let moved = 0;
    const why = new Map<string, number>();
    const skip = (reason: string, n: number) => why.set(reason, (why.get(reason) ?? 0) + n);
    for (let i = 0; i < queue.length; ) {
      let n = 1;
      while (i + n < queue.length && queue[i + n] === queue[i] && n < MAX_BUILD_COUNT) n++;
      const unitTypeId = queue[i];
      i += n;
      const refusal = gateCommand(this.sim, this.localSeatId, this.localNationId, { type: 'BUILD_UNIT', producerId: to.id, unitTypeId, count: n });
      if (refusal) {
        skip(refusal, n);
        continue;
      }
      const k = Math.max(0, Math.min(n, room));
      const sent = k > 0 && this.issue({ type: 'BUILD_UNIT', producerId: to.id, unitTypeId, count: k }) ? k : 0;
      moved += sent;
      room -= sent;
      if (k > sent) skip('not sent', k - sent);
      if (n > k) skip(space.cap === 'seat' ? `${MAX_QUEUED_PER_SEAT} per commander` : 'queue full', n - k);
    }
    const lost = queue.length - moved;
    this.notice(
      lost > 0
        ? `${name} sold: ${moved} queued ${moved === 1 ? 'unit' : 'units'} moved to your other ${name}, ${lost} cancelled (${[...why.keys()].join('; ')})`
        : `${name} sold: its queue (${moved}) moved to your other ${name}`,
    );
  }

  private panCamera(dtMs: number): void {
    if (dtMs <= 0 || this.views.pilot || this.views.opening) return;
    let dx = 0;
    let dy = 0;
    for (const k of this.keys) {
      const d = PAN_KEYS[k];
      if (d) {
        dx += d[0];
        dy += d[1];
      }
    }
    // A pointer position from before the window shrank is not at the edge.
    const pointerInView = this.mouse.x >= -1 && this.mouse.y >= -1 && this.mouse.x <= this.cam.viewW && this.mouse.y <= this.cam.viewH;
    if ((this.mouse.inside || this.mouse.overHud) && pointerInView && this.mouse.moved && !this.touchInput && !this.drag?.active && document.hasFocus()) {
      const band = this.mouse.overHud ? EDGE_SCROLL_OVER_HUD_PX : EDGE_SCROLL_PX;
      if (this.mouse.x < band) dx -= 1;
      else if (this.mouse.x > this.cam.viewW - band) dx += 1;
      if (this.mouse.y < band) dy -= 1;
      else if (this.mouse.y > this.cam.viewH - band) dy += 1;
    }
    if (!dx && !dy) return;
    const len = Math.hypot(dx, dy);
    const step = (PAN_SPEED * dtMs) / 1000;
    this.moveCam((dx / len) * step, (dy / len) * step);
  }

  /** Live units of the last one-tap ATTACK. */
  private liveAttackGroup(): Entity[] {
    return this.liveOf(this.attackGroup);
  }

  /** Whom the camera rides along with: the attack, or the army on its way home. */
  private followed(): Entity[] {
    return this.retreat ? this.liveOf(this.retreat.ids) : this.liveAttackGroup();
  }

  private liveOf(ids: readonly EntityId[]): Entity[] {
    const out: Entity[] = [];
    for (const id of ids) {
      const e = this.sim.getEntity(id);
      if (e && e.hp > 0 && e.ownerId === this.localNationId && e.transportId === null) out.push(e);
    }
    return out;
  }

  /** The attack is over, or its units are not its own any more. */
  private endAttack(): void {
    this.attackGroup = [];
    this.attackPush = null;
    this.march = null;
    this.following = false;
    this.followCam = null;
    this.uiListener?.();
  }

  /** These units belong to the player's squad, or were called elsewhere: the attack goes on without them, if anyone is left. */
  private leaveAttack(ids: readonly EntityId[]): void {
    const gone = new Set(ids);
    if (this.retreat?.ids.some((id) => gone.has(id))) this.retreat.ids = this.retreat.ids.filter((id) => !gone.has(id));
    if (!this.attackGroup.some((id) => gone.has(id))) return;
    this.march?.drop(gone);
    if (!this.march?.phase) this.march = null;
    this.attackGroupStrength = Math.max(0, this.attackGroupStrength - this.armyStrength(this.liveAttackGroup().filter((e) => gone.has(e.id))));
    this.attackGroup = this.attackGroup.filter((id) => !gone.has(id));
    // The one the player sits in is his own too.
    if (!this.liveAttackGroup().some((e) => e.id !== this.views.pilot?.unitId)) this.endAttack();
  }

  /** HudSnapshot.attackUnderway: the one-tap ATTACK's force is marching, gathering or fighting. */
  private attackUnderway(): AttackUnderway | null {
    if (!this.attackGroup.length || this.finishTick !== null) return null;
    const live = this.liveAttackGroup();
    if (!live.length) return null;
    // An idle force the push will send on again (attackPush) is still under way.
    if (!this.march && !(this.attackPush && !this.attackPush.manual) && live.every((e) => e.order === 'idle')) return null;
    const sent = this.attackGroup.length;
    const razing = this.sim.tick - this.razed.tick < RAZING_TICKS;
    this.attackLosing = losingFight(live.length, sent, this.fightingStrength(live), this.strengthAgainst(live), this.attackLosing, this.attackGroupStrength, razing);
    return { live: live.length, sent, losing: this.attackLosing, gathering: !!this.march?.gathering, onTheWay: !!this.march?.onTheWay, inLine: this.march?.inLine ?? 0, struck: this.march?.underFire ?? false };
  }

  /** A harvester that is being shot at. */
  private harvesterUnderFire(): Entity | null {
    const { tick, entities } = this.sim.state;
    return entities.find((e) => e.kind === 'unit' && e.cargoCapacity > 0 && e.ownerId === this.localNationId && e.hp > 0 && e.lastHitTick > 0 && tick - e.lastHitTick <= FIGHT_FRESH_TICKS) ?? null;
  }

  /**
   * Own units in a fight far from home that nobody leads: a squad whose driver left the seat, or units sent by hand. Field
   * orders ask what they shall do. An attack under way and an army on its way home have their orders.
   */
  private engaged(): Entity[] {
    if (this.finishTick !== null || this.attackGroup.length || this.retreat || this.views.pilot) return [];
    const { tick, entities } = this.sim.state;
    const homes = entities.filter((e) => e.kind === 'structure' && e.ownerId === this.localNationId && e.hp > 0);
    const near = (a: Readonly<Entity>, b: Readonly<Entity>, tiles: number) => Math.hypot(a.x - b.x, a.y - b.y) <= tiles * SUBTILES_PER_TILE;
    const away = this.ownCommandableUnits((e) => this.isCombatUnit(e) && !this.party?.has(e.id) && !homes.some((h) => near(e, h, HOME_FIGHT_TILES)));
    const hit = away.filter((e) => e.lastHitTick > 0 && tick - e.lastHitTick <= FIGHT_FRESH_TICKS);
    const out = away.filter((e) => hit.some((h) => near(e, h, OWN_SQUAD_TILES)));
    return out.length >= FIGHT_UNITS ? out : [];
  }

  /** Field orders' Attack for a squad in a fight that nobody leads: from here on it is an attack like any other. */
  pressOn(): void {
    const units = this.engaged().slice(0, MAX_UNITS_PER_COMMAND);
    const { tile } = this.enemyDirection();
    if (!units.length || !tile || !this.inMap(tile)) return this.notice('Your squad is out of the fight');
    if (!this.issueMarch({ type: 'MOVE', unitIds: units.map((e) => e.id), target: tile, attackMove: true })) return;
    this.startAttack(units, tile);
    this.markers.push({ tx: tile.x, ty: tile.y, color: ATTACK_MOVE_COLOR, bornMs: performance.now() });
    this.notice(`${units.length} units attacking the enemy base`);
    this.uiListener?.();
  }

  /** From here on these units are the attack that Field orders tell of, count and can call back. */
  private startAttack(units: readonly Entity[], target: TilePos): void {
    this.attackGroup = units.map((u) => u.id);
    this.party?.drop(this.attackGroup);
    this.attackGroupStrength = this.armyStrength(units);
    this.attackPush = { idleSinceTick: null, resumes: 0, manual: false };
    this.attackTarget = { x: target.x, y: target.y };
    this.attackLosing = false;
    this.attackLastHit.clear();
    this.attackKillerInfo.clear();
    // Polish loop 52: a new push makes the last wipe's lesson stale (Field orders' rebuild line kept it).
    this.lastAttackLost = 0;
    this.lastAttackLostReason = null;
    this.lastAttackLostToDefences = false;
  }

  private fight(): 'base' | 'harvester' | 'army' | null {
    if (this.finishTick !== null) return null;
    if (this.structureUnderFire()) return 'base';
    if (!this.attackGroup.length && !this.views.pilot && this.harvesterUnderFire()) return 'harvester';
    const { tick, entities } = this.sim.state;
    let hurt = 0;
    for (const e of entities) {
      if (e.ownerId !== this.localNationId || e.hp <= 0 || tick - e.lastHitTick > FIGHT_FRESH_TICKS) continue;
      if (e.kind === 'unit' && this.isCombatUnit(e)) hurt++;
    }
    return hurt >= FIGHT_UNITS || (hurt > 0 && this.attackGroup.length > 0) ? 'army' : null;
  }

  private structureUnderFire(): Entity | null {
    const { tick, entities } = this.sim.state;
    return entities.find((e) => e.kind === 'structure' && e.ownerId === this.localNationId && e.hp > 0 && tick - e.lastHitTick <= FIGHT_FRESH_TICKS && !this.sim.isTechStructure(e)) ?? null;
  }

  private defenders(): number {
    const site = this.finishTick === null ? (this.structureUnderFire() ?? this.harvesterUnderFire()) : null;
    return site ? this.awayFrom(site).length : 0;
  }

  /** Defenders called home are on their way until this tick. */
  private calledHomeUntil = 0;

  /** Own units that stand too far from a building under fire to help it, or near it with nothing to shoot at. Whoever is busy with an attack is not called off. */
  private awayFrom(site: Readonly<Entity>): Entity[] {
    if (this.sim.tick < this.calledHomeUntil) return [];
    const goesOn = !!this.march || (!!this.attackPush && !this.attackPush.manual);
    const busy = new Set(this.liveAttackGroup().flatMap((e) => (goesOn || e.order !== 'idle' ? [e.id] : [])));
    const from = (e: Readonly<Entity>) => (e.order === 'idle' && e.targetId === null ? DEFEND_IDLE_TILES : DEFEND_FROM_TILES) * SUBTILES_PER_TILE;
    return this.ownCommandableUnits((e) => this.isCombatUnit(e) && !e.naval && !busy.has(e.id) && e.id !== this.views.pilot?.unit?.id && (e.layer !== 'air' || e.order === 'idle') && Math.hypot(e.x - site.x, e.y - site.y) > from(e));
  }

  /** Field orders' one tap while the base is under fire: every fighting unit elsewhere comes to where the shots fall. */
  defendBase(): void {
    const site = this.structureUnderFire() ?? this.harvesterUnderFire();
    const away = site ? this.awayFrom(site) : [];
    if (!site || !away.length) return this.notice('Your units are already there');
    const target = { x: Math.max(0, Math.floor(site.x / SUBTILES_PER_TILE) - 1), y: Math.floor(site.y / SUBTILES_PER_TILE) };
    const unitIds = away.slice(0, MAX_UNITS_PER_COMMAND).map((e) => e.id);
    if (!this.issueMarch({ type: 'MOVE', unitIds, target, attackMove: true })) return;
    this.leaveAttack(unitIds);
    this.party?.drop(unitIds);
    // A squad told to follow would turn round again at its leader's next step.
    if (unitIds.some((id) => this.views.squad.ids.has(id))) this.views.squad.dismiss();
    this.calledHomeUntil = this.sim.tick + CALLED_HOME_TICKS;
    this.markers.push({ tx: target.x, ty: target.y, color: ATTACK_MOVE_COLOR, bornMs: performance.now() });
    this.notice(`${away.length} ${away.length === 1 ? 'unit' : 'units'} on the way to defend the ${site.kind === 'unit' ? 'harvester' : 'base'}`);
    this.uiListener?.();
  }

  /** Buildings this nation has brought down, and when the last one fell. */
  private razed = { count: 0, tick: -Infinity };

  private watchRazed(): void {
    const count = this.sim.findPlayer(this.localNationId)?.structuresKilled ?? 0;
    if (count > this.razed.count) this.razed = { count, tick: this.sim.tick };
  }

  /** The last word on the one-tap ATTACK (losingFight): it changes only when the fight clearly turns. */
  private attackLosing = false;

  /** unitStrength of what is left of these: a wreck of a tank counts for little. */
  private fightingStrength(es: readonly Entity[]): number {
    let n = 0;
    for (const e of es) {
      const def = e.kind === 'structure' ? this.sim.getStructureDef(e) : this.sim.getUnitDef(e);
      if (def) n += ((e.kind === 'structure' ? 2 * unitStrength(def.cost, false) : strengthOf(def as UnitDefinition)) * e.hp) / e.maxHp;
    }
    return n;
  }

  /** The strength in sight round these units; null when it cannot be seen though they are being hit. */
  private strengthAgainst(live: readonly Entity[]): number | null {
    const { sim } = this;
    const vis = this.viewVisibility();
    const reach = FIGHT_TILES * SUBTILES_PER_TILE;
    const foes = sim.state.entities.filter(
      (e) =>
        e.hp > 0 && (e.kind === 'structure' ? e.complete && sim.getStructureDef(e)?.role === 'defense' : this.isCombatUnit(e) && e.transportId === null) && sim.isHostile(this.localNationId, e.ownerId) &&
        live.some((u) => Math.abs(u.x - e.x) <= reach && Math.abs(u.y - e.y) <= reach) && isEntityVisibleTo(sim, vis, this.localNationId, e),
    );
    if (!foes.length && live.some((u) => u.lastHitTick > 0 && sim.tick - u.lastHitTick < 3 * TICK_RATE_HZ)) return null;
    return this.fightingStrength(foes);
  }

  private armyFollowState(): 'following' | 'idle' | null {
    if (this.finishTick !== null) return null;
    if (!this.followed().length) return null;
    return this.following ? 'following' : 'idle';
  }

  /** Follow / stop following the one-tap ATTACK's army (the HUD chip). */
  toggleFollowArmy(on = !this.following): void {
    this.following = on && this.followed().length > 0;
    this.followCam = null;
    this.uiListener?.();
  }

  /**
   * The presentation observers that follow the sim: alerts (MatchAudio), the one-tap ATTACK's march
   * and its wiped notice. Runs from frame() and, in a hidden tab (no rAF), from advanceHidden().
   */
  private observeStep(): void {
    if (!this.catchingUp) {
      this.audio.update();
      // A hidden tab is silent (the AudioContext is suspended): drop any line queued in the meantime,
      // so a backlog of announcer lines does not play at once when the player comes back.
      if (typeof document !== 'undefined' && document.hidden) getAudio().clearVoiceQueue();
    }
    this.watchRazed();
    this.advanceMarch();
    if (this.party && !this.catchingUp && !this.pausedNow && this.sim.state.phase === 'running' && !this.party.step()) this.party = null;
    this.advanceAttackPush();
    this.noticeAttackWiped();
    this.watchRetreat();
    this.foldDeckUnderFire();
    if (!this.catchingUp) this.watchBaseOre();
  }

  /** The next orders of an ATTACK on its way (see march). */
  private advanceMarch(): void {
    const m = this.march;
    if (!m || this.catchingUp || this.pausedNow || this.sim.state.phase !== 'running') return;
    this.sendFresh(m);
    const news = m.step();
    if (!m.phase) this.march = null;
    if (!news) return;
    this.markers.push({ tx: m.target.x, ty: m.target.y, color: ATTACK_MOVE_COLOR, bornMs: performance.now() });
    this.notice(assaultText(news));
  }

  private freshTick = -Infinity;

  /** What was trained since the army left follows it, as long as it still draws together. */
  private sendFresh(m: Assault): void {
    if (!m.gathering || this.sim.tick - this.freshTick < FRESH_TICKS || this.fight() === 'base') return;
    this.freshTick = this.sim.tick;
    const free = (e: Entity) => this.isCombatUnit(e) && e.order === 'idle' && e.id !== this.views.pilot?.unitId && !this.views.squad.ids.has(e.id) && !this.party?.has(e.id) && !this.attackGroup.includes(e.id);
    const come = m.join(this.ownCommandableUnits(free).slice(0, MAX_UNITS_PER_COMMAND));
    this.attackGroup.push(...come.map((e) => e.id));
    this.attackGroupStrength += this.armyStrength(come);
  }

  /** Who would go to the event on the map now: units at hand that nobody leads. */
  private partyNow(): { event: MapEvent; units: Entity[] } | null {
    const event = currentMapEvent(this.sim);
    if (!event || this.party || this.attackGroup.length || this.retreat || this.finishTick !== null) return null;
    const units = partyFor(this.sim, event, this.ownCommandableUnits((e) => this.isCombatUnit(e) && e.id !== this.views.pilot?.unitId && !this.views.squad.ids.has(e.id)));
    return units.length ? { event, units } : null;
  }

  /** HudSnapshot.attackPower. */
  private attackPowerNow(): AttackPower | null {
    if (!this.attackGroup.length || this.finishTick !== null || (this.roles & this.duty.power) === 0) return null;
    const vis = this.viewVisibility();
    return attackPower(this.sim, this.localNationId, this.liveAttackGroup(), (e) => isEntityVisibleTo(this.sim, vis, this.localNationId, e), this.sim.getVisibility(this.localNationId));
  }

  /** Field orders' one press for it. */
  usePowerForAttack(): void {
    if (this.pausedNow) return this.explainUnavailable(this.pausedRefusal());
    const p = this.attackPowerNow();
    if (!p) return this.notice('Nothing there to use it on now');
    if (!this.issue({ type: 'USE_POWER', powerId: p.id, target: p.target })) return;
    this.audio.powerFired();
    this.notice(`${this.launchNotice(p.id, p.name)}: ${p.why.replace(/^./, (c) => c.toLowerCase())}`);
    this.markers.push({ tx: p.target.x, ty: p.target.y, color: '#f472b6', bornMs: performance.now() });
    this.uiListener?.();
  }

  /** HudSnapshot.sideAim. */
  private sideAimNow(): SideAim | null {
    const me = this.sim.findPlayer(this.localNationId);
    const now = me && this.partyNow();
    return now ? sideAim(now.event, now.units.length, me.spawn) : null;
  }

  /** Field orders' one press for the event on the map: a party goes for it, the rest of the army stays. */
  goForEvent(): void {
    const now = this.partyNow();
    if (!now) return this.notice('Nobody is free to go there now');
    this.party = new SideParty(this.sim, (cmd) => this.issueMarch(cmd), now.event.id, now.units, (e) => isEntityVisibleTo(this.sim, this.viewVisibility(), this.localNationId, e));
    this.audio.unitOrder();
    this.orderGiven = true;
    this.markers.push({ tx: now.event.x, ty: now.event.y, color: ATTACK_MOVE_COLOR, bornMs: performance.now() });
    this.notice(`${now.units.length} units on their way: ${MAP_EVENTS[now.event.kind].goal}`);
    this.uiListener?.();
  }

  /** An order of the attack itself, not of the player's. */
  private issueMarch(cmd: LocalCommand): boolean {
    this.marchIssuing = true;
    const sent = this.issue(cmd);
    this.marchIssuing = false;
    return sent;
  }

  /**
   * See attackPush: a one-tap ATTACK whose units all stand idle for ATTACK_IDLE_RESUME_S goes on to the
   * enemy (at most ATTACK_MAX_RESUMES times); after that, or when there is no enemy left to find, Field
   * orders say so and offer ATTACK again.
   */
  private advanceAttackPush(): void {
    const p = this.attackPush;
    if (!p || this.march || this.catchingUp || this.pausedNow) return;
    if (!this.attackGroup.length || this.finishTick !== null || this.sim.state.phase !== 'running') return;
    const live = this.liveAttackGroup();
    if (!live.length) return;
    const tick = this.sim.state.tick;
    const idle = live.filter((e) => e.order === 'idle');
    if (p.manual) {
      // What the player told them to do is done: they are an army standing by.
      if (idle.length < live.length) p.idleSinceTick = null;
      else if (p.idleSinceTick === null) p.idleSinceTick = tick;
      else if (tick - p.idleSinceTick >= ATTACK_IDLE_RESUME_S * this.config.tickRateHz) this.endAttack();
      return;
    }
    if (idle.length < live.length) {
      p.idleSinceTick = null;
      // Playtest 12: 58 Riflemen stood on empty grass for minutes while a few shot at a far building,
      // so 'all idle' never came and nothing sent the rest on. The idle part of a busy force goes to the
      // enemy building nearest to it (this is not a resume: the fight is still going).
      if (!idle.length) {
        p.partIdleSinceTick = null;
        return;
      }
      if (p.partIdleSinceTick == null) {
        p.partIdleSinceTick = tick;
        return;
      }
      if (tick - p.partIdleSinceTick < ATTACK_IDLE_RESUME_S * this.config.tickRateHz) return;
      p.partIdleSinceTick = null;
      let cx = 0;
      let cy = 0;
      for (const e of idle) {
        cx += e.x / SUBTILES_PER_TILE;
        cy += e.y / SUBTILES_PER_TILE;
      }
      const near = this.nearestEnemyBuilding({ x: cx / idle.length, y: cy / idle.length }) ?? this.enemyDirection().tile;
      if (!near || !this.inMap(near)) return;
      this.issueMarch({ type: 'MOVE', unitIds: idle.map((e) => e.id), target: near, attackMove: true });
      return;
    }
    p.partIdleSinceTick = null;
    if (p.idleSinceTick === null) {
      p.idleSinceTick = tick;
      return;
    }
    if (tick - p.idleSinceTick < ATTACK_IDLE_RESUME_S * this.config.tickRateHz) return;
    p.idleSinceTick = null;
    const { tile } = this.enemyDirection();
    const n = `${live.length} unit${live.length === 1 ? '' : 's'}`;
    // Buildings fell since the last resume: the push is winning, so it keeps its resumes (playtest 12).
    const buildings = this.enemyBuildingsLeft();
    if (p.buildingsAtResume !== undefined && buildings < p.buildingsAtResume) p.resumes = 0;
    p.buildingsAtResume = buildings;
    if (!tile || !this.inMap(tile) || p.resumes >= ATTACK_MAX_RESUMES) {
      this.endAttack();
      this.notice(tile ? `Attack stalled: ${n} waiting. Train more, then press Attack to push on` : `Attack over: ${n} standing by`, ATTACK_WIPED_HINT_MS);
      this.uiListener?.();
      return;
    }
    const sent = this.issueMarch({ type: 'MOVE', unitIds: live.map((e) => e.id), target: { x: tile.x, y: tile.y }, attackMove: true });
    if (!sent) return;
    p.resumes++;
    this.attackTarget = { x: tile.x, y: tile.y };
    this.markers.push({ tx: tile.x, ty: tile.y, color: ATTACK_MOVE_COLOR, bornMs: performance.now() });
    this.notice(`Army pushing on: ${n} attacking the enemy base`);
  }

  /**
   * The one-tap ATTACK's whole force is dead (playtest 7: the camera just stopped in the fog and the
   * orders still said ATTACK): say so once, with the lesson. Boarded units are alive, not lost.
   */
  private noticeAttackWiped(): void {
    if (!this.attackGroup.length || this.finishTick !== null) return;
    if (this.attackGroup.some((id) => (this.sim.getEntity(id)?.hp ?? 0) > 0)) return;
    this.lastAttackLost = this.attackGroup.length;
    // Playtest 12: in strength, like attackReadyUnits (a wiped 33-Rifleman push is not a 33-strength one).
    this.wipedPushMax = Math.max(this.wipedPushMax, shownStrength(this.attackGroupStrength));
    const killers = this.attackKillers();
    const strike = this.strikeOptions();
    const counter = attackCounterText(killers[0], strike.power, strike.superweapon, this.lastAttackLost);
    this.lastAttackLostReason = attackLostReason(killers, counter);
    this.lastAttackLostToDefences = killers[0]?.kind === 'structure';
    this.attackGroup = [];
    this.march = null;
    // Still riding along (the camera is where the follow left it): head home once the notice has landed.
    if (this.following && this.followCam && this.cam.x === this.followCam.x && this.cam.y === this.followCam.y)
      this.wipeReturn = { atMs: performance.now() + WIPE_RETURN_DELAY_MS, cam: { x: this.cam.x, y: this.cam.y } };
    this.following = false;
    this.followCam = null;
    this.notice(attackWipedText(this.lastAttackLost, killers, counter), ATTACK_WIPED_HINT_MS);
  }

  /** See wipeReturn. Any camera move by the player in the meantime cancels it. */
  private returnHomeAfterWipe(): void {
    const r = this.wipeReturn;
    if (!r) return;
    if (this.cam.x !== r.cam.x || this.cam.y !== r.cam.y || this.following) {
      this.wipeReturn = null;
      return;
    }
    if (performance.now() < r.atMs) return;
    this.wipeReturn = null;
    this.centerOnHome();
  }

  /** An army called back is home once most of it stands there, or nobody is on the way any more. */
  private watchRetreat(): void {
    const r = this.retreat;
    if (!r) return;
    const live = this.liveOf(r.ids);
    const near = live.filter((e) => Math.hypot(e.x / SUBTILES_PER_TILE - r.home.x, e.y / SUBTILES_PER_TILE - r.home.y) <= HOME_TILES);
    const settled = this.sim.tick - r.sinceTick > TICK_RATE_HZ;
    if (live.length && near.length < live.length * HOME_SHARE && !(settled && live.every((e) => e.order === 'idle'))) return;
    this.retreat = null;
    if (!this.following) return;
    this.following = false;
    // Nobody came home: the view does.
    if (!live.length && this.followCam && this.cam.x === this.followCam.x && this.cam.y === this.followCam.y) this.wipeReturn = { atMs: performance.now() + WIPE_RETURN_DELAY_MS, cam: { x: this.cam.x, y: this.cam.y } };
    this.followCam = null;
    this.uiListener?.();
  }

  /** Units in tiles, with who fired lately: what followFocus looks at. */
  private marchPoints(units: readonly Entity[]): { x: number; y: number; firing: boolean }[] {
    const recent = this.sim.state.tick - 3 * this.config.tickRateHz;
    return units.map((e) => {
      const c = entityCenter(e);
      return { x: c.x / SUBTILES_PER_TILE, y: c.y / SUBTILES_PER_TILE, firing: e.lastFireTick > 0 && e.lastFireTick >= recent };
    });
  }

  /** Ease the camera after the followed army's centre (see attackGroup). */
  private followArmy(dtMs: number): void {
    if (!this.following) return;
    if (this.followCam && (this.cam.x !== this.followCam.x || this.cam.y !== this.followCam.y)) {
      // The player moved the camera: they take over.
      this.following = false;
      this.followCam = null;
      this.uiListener?.();
      return;
    }
    const live = this.followed();
    if (!live.length || this.finishTick !== null) {
      this.following = false;
      this.followCam = null;
      if (!live.length && !this.retreat) this.attackGroup = [];
      this.uiListener?.();
      return;
    }
    // Aiming a support power (playtest 11): the view holds still under the aim instead of sliding with the army.
    if (this.followCam && this.powerTarget) return;
    // Playtest 9: the view slid under a pointing cursor, so hovering or clicking a target was near
    // impossible. While the mouse is moving over the battlefield or has just come to rest on an object, it holds
    // still (still following: it resumes soon after, or when the cursor leaves the map or rests on open ground).
    if (
      this.followCam &&
      this.mouse.inside &&
      !this.touchInput &&
      (performance.now() - this.mouseMovedMs < FOLLOW_POINTING_HOLD_MS || (performance.now() - this.mouseMovedMs < FOLLOW_RESTING_HOLD_MS && this.pick(this.mouse.x, this.mouse.y)))
    ) {
      return;
    }
    // The front, not the whole army's centre (playtest 7: empty ground between the lead tanks and the
    // trailing infantry): the units that fired lately, else the one nearest the target, and the units
    // around it.
    const pts = this.marchPoints(live);
    // An army on its way home strings out: the view keeps to the part it is with.
    const f = this.retreat ? followFocus(this.retreat.seen ? pts.map((p) => ({ ...p, firing: false })) : pts, this.retreat.seen ?? this.retreat.home, FOLLOW_CLUSTER_TILES) : followFocus(pts, (this.march?.gathering ? this.march.line : null) ?? this.attackTarget, FOLLOW_CLUSTER_TILES);
    if (!f) return;
    if (this.retreat) this.retreat.seen = { x: f.x, y: f.y };
    const now = performance.now();
    const last = this.followCam;
    const before = last ? (this.cam.zoom === last.zoom ? last.before : null) : this.cam.zoom;
    // Once shots are exchanged, both lines belong in the picture, clear of the bars.
    if (now - this.followFight.atMs > FOLLOW_LOOK_MS) this.followFight = { atMs: now, view: pts.some((p) => p.firing) ? this.views.fightView(ownFight(this.fighters(), f)) : null };
    const fight = this.followFight.view;
    const k = last === null ? 1 : Math.min(1, dtMs / (fight ? FOLLOW_FIGHT_MS : FOLLOW_MS));
    if (before !== null) this.cam.zoom += ((fight?.zoom ?? before) - this.cam.zoom) * k;
    const w = fight ? gridToWorld(fight.x, fight.y) : gridToWorld(f.x, f.y);
    // Phones: the top HUD stack covers the upper part of the view, so the front sits a little low.
    const lift = !fight && this.cam.viewW < 640 ? (this.cam.viewH * 0.08) / this.cam.zoom : 0;
    const off = focusOffset(this.cam);
    this.cam.x += (w.x - off.x - this.cam.x) * k;
    this.cam.y += (w.y - off.y - lift - this.cam.y) * k;
    clampCamera(this.cam, this.sim.state.width, this.sim.state.height);
    this.followCam = { x: this.cam.x, y: this.cam.y, zoom: this.cam.zoom, before };
  }

  /** Drop dead entities and enemy entities the local player can no longer see. */
  private pruneSelection(): void {
    // What the player is shown (the whole map once the match is over): the same array while it runs.
    const vis = this.viewVisibility();
    for (const id of this.selection) {
      const e = this.sim.getEntity(id);
      if (!e || e.hp <= 0 || !isEntityVisibleTo(this.sim, vis, this.localNationId, e)) this.selection.delete(id);
    }
  }

  /**
   * Every programmatic camera jump (minimap, BASE / ARMY chips, alerts, H, centring) goes through here:
   * (x, y) goes to the middle of the view the HUD leaves clear; it stops a touch fling (polish loop 69: the camera jumped, then drifted up to ~300 px away) and clamps.
   */
  private jumpCamera(x: number, y: number): void {
    this.fling = null;
    const off = focusOffset(this.cam);
    this.cam.x = x - off.x;
    this.cam.y = y - off.y;
    clampCamera(this.cam, this.sim.state.width, this.sim.state.height);
  }

  /** Whose line has slowed the match since when. */
  private slowSince: { seat: PlayerId; ms: number } | null = null;

  /** How much larger than CSS px the picture over a ridden unit is drawn: 1, or HUD_SCALE on a large screen. */
  private rideScale = 1;
  setRideScale(scale: number): void {
    this.rideScale = scale;
  }

  /** Screen px the HUD panels cover along each edge (see clampCamera, jumpCamera and the edge arrows). */
  setInsets(insets: Insets | null): void {
    const fitted = this.views.clampZoom(0);
    this.keepSuggestedOutline(() => {
      // What was in the middle of the clear view stays there.
      const before = focusOffset(this.cam);
      this.cam.insets = insets ?? undefined;
      const after = focusOffset(this.cam);
      this.cam.x += before.x - after.x;
      this.cam.y += before.y - after.y;
      clampCamera(this.cam, this.sim.state.width, this.sim.state.height);
    });
    this.views.refitTheatre(fitted);
  }

  /** The tile in the middle of what the HUD leaves clear. */
  private viewTile(): TilePos {
    const r = clearRect(this.cam);
    const t = screenToTile(this.cam, (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2);
    const { width, height } = this.sim.state;
    return { x: Math.max(0, Math.min(width - 1, t.x)), y: Math.max(0, Math.min(height - 1, t.y)) };
  }

  /** Where the HUD points: an own strike about to fall there is followed down. */
  lookAt(at: TilePos): void {
    const blow = this.crisis?.nextBlow();
    if (blow && blow.at.x === at.x && blow.at.y === at.y) this.watchStrike(blow);
    else this.flyTo(at);
  }

  private watchStrike({ at, flights }: Blow, rides = false): void {
    const from = this.strikeView ? this.strikeFrom : this.views.warMap ? 'map' : this.viewTile();
    this.flyTo(at);
    this.strikeFrom = from;
    if (this.views.battle && this.finishTick === null) this.strikeView = new StrikeView({ x: at.x + 0.5, y: at.y + 0.5 }, flights, this.sim.state.tick, rides);
  }

  private stepStrikeView(now: number, still: boolean): void {
    const { battle, pilot } = this.views;
    if (!this.strikeView) return;
    if (!battle || pilot || this.finishTick !== null) return this.endStrikeView();
    if (this.strikeView.step(now, this.sim.state.tick - 1 + this.loop.renderAlpha, this.crisis?.flights ?? [], still, battle.view)) return;
    // Over by itself: on to his next strike if he rode along, else back to where he was.
    const next = this.strikeView.rides ? this.crisis?.nextRide(true) : null;
    if (next) {
      this.watchStrike(next, true);
      this.notice(`On to ${next.what}`);
      return;
    }
    this.endStrikeView();
    if (this.strikeFrom === 'map') this.views.toggleGlobe();
    else if (this.strikeFrom) this.centerOnTile(this.strikeFrom.x + 0.5, this.strikeFrom.y + 0.5);
  }

  /** The view is the player's again. */
  private endStrikeView(): void {
    if (!this.strikeView) return;
    this.strikeView = null;
    if (this.views.battle && !this.finale) this.views.battle.view.orbit = null;
  }

  /** The view goes to a place on the battlefield, down from the map of the theatre too. */
  private flyTo(at: TilePos): void {
    this.endStrikeView();
    if (this.views.away) this.views.toCommand({ x: at.x + 0.5, y: at.y + 0.5 });
    else this.centerOnTile(at.x + 0.5, at.y + 0.5);
  }

  /** The tile under a point of the canvas, on the battlefield or on the map of the theatre. */
  private tileUnder(sx: number, sy: number): TilePos {
    const p = this.views.warMap ? this.views.battle?.placeOnGlobe(sx, sy) : null;
    return p ? { x: Math.floor(p.x), y: Math.floor(p.y) } : screenToTile(this.cam, sx, sy);
  }

  /** Shows a place and selects what stands there. */
  private goTo(at: TilePos, ids?: readonly number[]): void {
    if (!ids?.length) return this.lookAt(at);
    this.flyTo(at);
    this.selection.clear();
    for (const id of ids) if (this.sim.getEntity(id)) this.selection.add(id);
  }

  /** A click on the battlefield while a card of a chair is armed. */
  private aimCrisis(sx: number, sy: number, touch: boolean): boolean {
    if (!this.crisis || !(this.crisis.armedCard || this.talkOpen)) return false;
    const t = this.tileUnder(sx, sy);
    if (this.talkOpen) this.markTalk(t, TALK_TAP_PX);
    else if (this.inMap(t)) this.crisis.aimAt(t, touch, this.views.fingerTiles);
    this.uiListener?.();
    return true;
  }

  /** Somebody is here, though he gives no order: a chair whose person is silent for long goes to a bot. */
  private presentAtMs = -PRESENT_EVERY_MS;
  private atTheDesk(): void {
    const now = performance.now();
    if (now - this.presentAtMs < PRESENT_EVERY_MS || !this.canSend()) return;
    if (this.loop.issue({ type: 'PRESENT' })) this.presentAtMs = now;
  }

  /** What lies open at the desk, one thing at a time: the talk, the armed card, the panel. */
  private foldDesk(): boolean {
    if (this.pingArmed) this.armPing(false);
    else if (this.talkOpen) this.setTalk(false);
    else if (!this.crisis?.disarm()) {
      if (!this.crisis?.openPanel) return false;
      this.crisis.setPanel(null);
    }
    return true;
  }

  /** The player sits in a unit that another chair commands. */
  private get looksOn(): boolean {
    const unit = this.views.pilot?.unit;
    return !!unit && !this.canCommand(unit);
  }

  /** The keys World Crisis has of its own. */
  private crisisKey(k: string): boolean {
    const desk = this.crisis;
    if (!desk) return false;
    if (k === 'z') desk.doNext();
    else if (k === 'b') desk.setPanel('cabinet');
    else if (k === 'i') this.setTalk(!this.talkOpen);
    else if (k === 'u' && !this.carriesSomebody()) desk.setPanel('states');
    else return false;
    return true;
  }

  private carriesSomebody(): boolean {
    return this.sim.state.entities.some((e) => e.transportId !== null && this.selection.has(e.transportId));
  }

  /** The talk wheel, and the place its marks go to: under the pointer when it opened. */
  private talkOpen = false;
  private talkAt: TilePos | null = null;
  /** The board stands on the other half of a wide screen than the place it opened for. */
  talkOnRight = false;
  setTalk(open: boolean): void {
    if (open === this.talkOpen || (open && this.finishTick !== null)) return;
    this.talkOpen = open;
    if (open && this.crisis?.openPanel) this.crisis.setPanel(null);
    if (open) {
      const t = this.mouse.inside && !this.mouse.overHud && !this.touchInput ? this.tileUnder(this.mouse.x, this.mouse.y) : null;
      this.markTalk(t && this.inMap(t) ? t : this.viewTile());
      this.talkOnRight = gridToScreen(this.cam, this.talkAt!.x, this.talkAt!.y).x < this.cam.viewW / 2;
    } else this.crisis?.mark(null);
    this.uiListener?.();
  }

  /** What the open board marks: the nearest place with a name that is seen beside it; after a press on the map only one that was meant. */
  markTalk(at: TilePos = this.talkAt ?? this.viewTile(), only = Infinity): void {
    this.talkAt = this.crisis?.mark(at, talkFar(this.cam, at), only) ?? at;
  }

  /** A ready phrase to the own side: people read it, bots act on it. */
  say(quick: QuickId): void {
    const at = this.talkAt ?? this.viewTile();
    this.setTalk(false);
    if (this.offline) this.crisis?.tell({ who: 'You', chair: 0, text: QUICK_TEXT[quick], at: null, kept: true });
    else getRelay().sendQuick(quick, 'nation');
    this.crisis?.askFor(quick, at);
    this.uiListener?.();
  }

  /** A mark with a meaning for the own side. */
  markMap(mark: MapMark): void {
    const at = this.talkAt ?? this.viewTile();
    const no = this.crisis?.markRefusal(mark);
    if (no) return this.explainUnavailable(no);
    this.setTalk(false);
    if (this.offline) this.goalPing = { type: 'MAP_PING', ...at, name: 'You', fromId: this.localSeatId, person: this.localSeatId, channel: 'nation', mark, serverTime: 0, receivedAt: performance.now() };
    else getRelay().sendMapPing(at.x, at.y, 'nation', mark);
    this.crisis?.askFor(mark, at);
    this.uiListener?.();
  }

  centerOnTile(tx: number, ty: number): void {
    const w = gridToWorld(tx, ty);
    this.jumpCamera(w.x, w.y);
  }

  /** What H and BASE do: from the map of the theatre down to the base, elsewhere the view moves over it. */
  showBase(): void {
    if (this.views.warMap) this.views.toCommand(null);
    else this.centerOnHome();
  }

  /** Centre on the construction yard if any, else the spawn (off-centre in a map corner, see homeCameraY). */
  centerOnHome(): void {
    const desk = this.crisis?.home();
    if (desk) return this.centerOnBase(desk.x + 0.5, desk.y + 0.5);
    const me = this.sim.findPlayer(this.localNationId);
    if (!me) return this.centerOnTile(this.sim.state.width / 2, this.sim.state.height / 2);
    for (const e of this.sim.state.entities) {
      if (e.ownerId === me.id && e.kind === 'structure' && this.sim.getStructureDef(e)?.role === 'construction') {
        return this.centerOnBase(e.x / SUBTILES_PER_TILE + e.tileW / 2, e.y / SUBTILES_PER_TILE + e.tileH / 2);
      }
    }
    this.centerOnBase(me.spawn.x + 0.5, me.spawn.y + 0.5);
  }

  private centerOnBase(tx: number, ty: number): void {
    const { width, height } = this.sim.state;
    const w = gridToWorld(tx, ty);
    this.jumpCamera(w.x, homeCameraY(w.y, this.cam, width, height));
  }

  // -------------------------------------------------------------------------
  // Picking
  // -------------------------------------------------------------------------

  private canvasPoint(ev: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = this.canvas?.getBoundingClientRect();
    return r ? { x: ev.clientX - r.left, y: ev.clientY - r.top } : { x: ev.clientX, y: ev.clientY };
  }

  private unitScreenPos(e: Entity): { x: number; y: number } {
    const p = lerpPosition(e, this.loop.renderAlpha);
    return unitOnScreen(this.cam, e, p.x / SUBTILES_PER_TILE, p.y / SUBTILES_PER_TILE).body;
  }

  private inMap(t: TilePos): boolean {
    return t.x >= 0 && t.y >= 0 && t.x < this.sim.state.width && t.y < this.sim.state.height;
  }

  /** Entity under the cursor that the local player can see (units first, then structures). A finger that hits nothing takes the nearest unit beside it. */
  private pick(sx: number, sy: number): Entity | null {
    const vis = this.viewVisibility();
    const radius = 12 * Math.max(this.cam.zoom, this.cam.projection ? 1 : 0);
    let best: Entity | null = null;
    let bestD = radius * radius;
    let beside: Entity | null = null;
    let besideD = this.touchInput ? FINGER_PX * FINGER_PX : -1;
    for (const e of this.sim.state.entities) {
      // A drone in the air takes no orders and is no target of one: a click goes to what is under it.
      if (e.kind !== 'unit' || e.hp <= 0 || e.flight) continue;
      if (!isEntityVisibleTo(this.sim, vis, this.localNationId, e)) continue;
      // Hit = inside the drawn sprite's box (or near the old centre point); nearest box centre wins.
      const p = lerpPosition(e, this.loop.renderAlpha);
      const { box: b, body } = unitOnScreen(this.cam, e, p.x / SUBTILES_PER_TILE, p.y / SUBTILES_PER_TILE);
      const inBox = sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h;
      const cx = inBox ? b.x + b.w / 2 : body.x;
      const cy = inBox ? b.y + b.h / 2 : body.y - 4 * this.cam.zoom;
      const d = inBox ? Math.min(radius * radius - 1, (cx - sx) ** 2 + (cy - sy) ** 2) : (cx - sx) ** 2 + (cy - sy) ** 2;
      if (d <= bestD) {
        bestD = d;
        best = e;
      }
      const off = (b.x + b.w / 2 - sx) ** 2 + (b.y + b.h / 2 - sy) ** 2;
      if (off <= besideD) {
        besideD = off;
        beside = e;
      }
    }
    if (best) return best;
    // Structures: anywhere on the drawn building (roof and walls too, not just the ground footprint); where
    // sprites overlap, the one drawn in front wins. Fogged enemy structures are only remembered images:
    // not selectable, no live state.
    // Playtest 8: only the drawn pixels (or the footprint) count, not the sprite's whole box: a tall
    // Construction Yard's box (crane included) won clicks aimed at the Tech Center drawn behind it.
    let front: Entity | null = null;
    let frontDepth = -Infinity;
    for (const e of this.sim.state.entities) {
      if (e.kind !== 'structure' || e.hp <= 0) continue;
      const b = structureScreenBox({ cam: this.cam, sim: this.sim }, e);
      if (sx < b.x || sx > b.x + b.w || sy < b.y || sy > b.y + b.h || b.depth <= frontDepth) continue;
      if (!isEntityVisibleTo(this.sim, vis, this.localNationId, e)) continue;
      if (structureHitAt({ cam: this.cam, sim: this.sim, colorOf: this.colorOf }, e, sx, sy) === false) continue;
      front = e;
      frontDepth = b.depth;
    }
    if (front) return front;
    const t = screenToTile(this.cam, sx, sy);
    if (!this.inMap(t)) return beside;
    const st = this.sim.state;
    const sid = st.structureGrid[t.y * st.width + t.x];
    const s = sid ? this.sim.getEntity(sid) : undefined;
    if (!s || !isEntityVisibleTo(this.sim, vis, this.localNationId, s)) return beside;
    return s;
  }

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------

  private onMouseDown(ev: MouseEvent): void {
    this.endStrikeView();
    this.touchInput = false;
    if (this.views.onMouseDown(ev)) {
      this.canvas?.focus();
      return;
    }
    const p = this.canvasPoint(ev);
    this.mouse.x = p.x;
    this.mouse.y = p.y;
    this.mouse.shift = ev.shiftKey;
    this.canvas?.focus();
    // Another click on a building that makes something leaves the cards up: the release opens them on its tab.
    if (ev.button !== 0 || !this.makerTab(this.pick(p.x, p.y))) this.releaseDeck();
    if (ev.button === 1) {
      // Middle-button drag pans the map (and never starts the browser's autoscroll).
      ev.preventDefault();
      this.panDrag = { x: p.x, y: p.y };
      return;
    }
    if (ev.button === 0) {
      if (ev.altKey && !this.offline) {
        // Alt+click: a map ping for this nation's seats (render-only, through the relay).
        const t = screenToTile(this.cam, p.x, p.y);
        if (this.inMap(t)) this.sendPing(t.x, t.y);
        ev.preventDefault();
        return;
      }
      if (this.pingArmed) {
        this.firePingAt(p.x, p.y);
        return;
      }
      if (this.aimCrisis(p.x, p.y, false)) return;
      if (this.powerTarget) {
        this.firePowerAt(p.x, p.y);
        return;
      }
      if (this.dronesArmed) return this.sendDroneAt(p.x, p.y);
      if (this.placement) {
        this.tryPlace(ev.shiftKey);
        return;
      }
      if (this.mode !== 'normal') {
        this.applyTool(p.x, p.y); // tool stays active until right-click / Esc / sidebar toggle
        return;
      }
      if (this.attackMoveArmed) {
        this.attackMoveArmed = false;
        this.commandAt(p.x, p.y, ev.shiftKey, true);
        return;
      }
      if (this.plainMoveArmed) {
        this.plainMoveArmed = false;
        this.commandAt(p.x, p.y, ev.shiftKey, false);
        this.noteRetreat();
        this.uiListener?.();
        return;
      }
      this.drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, active: false };
    } else if (ev.button === 2) {
      ev.preventDefault();
      if (this.pingArmed) {
        this.pingArmed = false;
        this.uiListener?.();
        return;
      }
      if (this.crisis?.disarm()) {
        this.uiListener?.();
        return;
      }
      if (this.dronesArmed) return this.aimDrones(false);
      if (this.powerTarget) {
        this.powerTarget = null;
        return;
      }
      if (this.placement) {
        this.cancelPlacement();
        return;
      }
      if (this.mode !== 'normal') {
        this.exitCursorMode();
        return;
      }
      if (this.attackMoveArmed) {
        this.attackMoveArmed = false;
        return;
      }
      if (this.plainMoveArmed) {
        this.plainMoveArmed = false;
        this.uiListener?.();
        return;
      }
      // The right button gives orders whatever the setting, as in every other strategy game. With nobody to send (a
      // building looked at, an enemy), Simple controls let go of what is selected.
      const nobody = !this.selectedOwnUnits().length && !this.selectedLockedUnits().length && !this.selectedOwnProducers().length;
      const ground = !this.pick(p.x, p.y);
      if (this.simpleControls && nobody && ground) {
        this.selection.clear();
        return;
      }
      this.commandAt(p.x, p.y, ev.shiftKey);
      if (this.simpleControls && ground && this.armedSelection()) this.noteRetreat('Moving without a fight · left-click: fight on the way');
    }
  }

  private onMouseMove(ev: MouseEvent): void {
    if (this.views.onMouseMove(ev)) return;
    this.ghostTile = null;
    const p = this.canvasPoint(ev);
    this.mouse.x = p.x;
    this.mouse.y = p.y;
    this.mouse.moved = true;
    this.mouse.overHud = !!this.canvas && ev.target !== this.canvas;
    this.mouse.shift = ev.shiftKey;
    this.mouseMovedMs = performance.now();
    if (this.crisis?.armedCard) this.crisis.hover(this.mouse.overHud ? null : this.tileUnder(p.x, p.y));
    if (this.panDrag) {
      this.panCameraBy(this.panDrag.x - p.x, this.panDrag.y - p.y);
      this.panDrag = { x: p.x, y: p.y };
    }
    if (this.drag) {
      this.drag.x1 = p.x;
      this.drag.y1 = p.y;
      if (!this.drag.active && Math.hypot(p.x - this.drag.x0, p.y - this.drag.y0) > DRAG_THRESHOLD) this.drag.active = true;
    }
  }

  private onMouseUp(ev: MouseEvent): void {
    if (this.views.onMouseUp(ev)) return;
    if (ev.button === 1) this.panDrag = null;
    if (ev.button !== 0 || !this.drag) return;
    const d = this.drag;
    this.drag = null;
    if (d.active) this.boxSelect(d.x0, d.y0, d.x1, d.y1, ev.shiftKey);
    else if (this.pressRideSign(d.x0, d.y0)) return;
    else if (this.simpleClickOrders(d.x0, d.y0)) this.simpleGroundOrder(d.x0, d.y0, ev.shiftKey, ev.ctrlKey || ev.metaKey);
    else if (!this.doubleClickSelect(d.x0, d.y0)) this.clickSelect(d.x0, d.y0, ev.shiftKey);
  }

  /**
   * A Simple-controls order click. On the ground it attack-moves an armed selection, but a double-click
   * (a second click there within SELECT_DOUBLE_CLICK_MS) or Ctrl / Cmd + click is a plain move: a
   * retreat that does not stop to fight (polish loop 43).
   */
  private simpleGroundOrder(sx: number, sy: number, queue: boolean, plain: boolean): void {
    const ground = !this.pick(sx, sy);
    const now = performance.now();
    const last = this.lastGroundOrder;
    const again = !!last && now - last.atMs <= SELECT_DOUBLE_CLICK_MS && Math.hypot(sx - last.x, sy - last.y) <= DRAG_THRESHOLD * 2;
    const retreat = ground && !queue && (plain || again);
    this.lastGroundOrder = ground && !retreat ? { x: sx, y: sy, atMs: now } : null;
    this.commandAt(sx, sy, queue, retreat ? false : this.armedSelection());
    if (retreat && this.selectedOwnUnits().length) this.noteRetreat();
  }

  /**
   * Simple controls: a plain left-click on the ground or on something hostile, with own commandable
   * units selected, is an order (as a tap is on touch); with an own factory selected (and the rally
   * duty) it sets the rally point. A click on anything else still selects.
   */
  private simpleClickOrders(sx: number, sy: number): boolean {
    if (!this.simpleControls) return false;
    const rally = (this.roles & this.duty.rally) !== 0 && this.selectedOwnProducers().length > 0;
    if (this.selectedOwnUnits().length === 0 && !rally) return false;
    const e = this.pick(sx, sy);
    if (!e) return true;
    if (e.ownerId === this.localNationId) return false;
    return rightClickOrder(this.sim, this.localNationId, e.ownerId) === 'ATTACK';
  }

  /** Simple controls on / off (the player's setting; newcomers start with it on). */
  setSimpleControls(on: boolean): void {
    this.simpleControls = on;
  }

  /**
   * Second click / tap on the same own unit within SELECT_DOUBLE_CLICK_MS: select every unit of its
   * type on screen. Returns true when it did; otherwise remembers this click and returns false.
   */
  private doubleClickSelect(sx: number, sy: number): boolean {
    const e = this.pick(sx, sy);
    const now = performance.now();
    const last = this.lastUnitClick;
    if (!e || e.kind !== 'unit' || !this.canCommand(e)) {
      this.lastUnitClick = null;
      return false;
    }
    if (last && last.id === e.id && now - last.atMs <= SELECT_DOUBLE_CLICK_MS) {
      this.lastUnitClick = null;
      this.selectSameTypeOnScreen(e.typeId);
      return true;
    }
    this.lastUnitClick = { id: e.id, atMs: now };
    return false;
  }

  private onWheel(ev: WheelEvent): void {
    ev.preventDefault();
    this.endStrikeView();
    if (this.views.onWheel(ev)) return;
    const now = performance.now();
    if (wheelIntent(ev, now - this.lastWheelPanMs) === 'pan') {
      this.lastWheelPanMs = now;
      // Page-mode deltas count screens; pixel-mode ones are screen pixels.
      const unit = ev.deltaMode === 2 ? this.cam.viewH : 1;
      this.panCameraBy(ev.deltaX * unit, ev.deltaY * unit);
      return;
    }
    const p = this.canvasPoint(ev);
    // Pinch steps are small (a few px each); a line-mode notch is ~3 lines.
    const k = ev.ctrlKey ? 0.01 : ev.deltaMode === 1 ? 0.05 : 0.0015;
    this.zoomAround(p.x, p.y, this.cam.zoom * Math.exp(-ev.deltaY * k * this.views.wheelGain()));
  }

  /** Move the camera by (dx, dy) screen pixels at the current zoom. */
  private panCameraBy(dx: number, dy: number): void {
    if (dx || dy) this.moveCam(dx, dy);
  }

  private moveCam(dx: number, dy: number): void {
    if (this.views.panGlobe(dx, dy)) return;
    this.cam.x += dx / this.cam.zoom;
    this.cam.y += dy / (this.cam.zoom * stretchY(this.cam));
    clampCamera(this.cam, this.sim.state.width, this.sim.state.height);
  }

  /** Set the zoom, keeping the world point under screen point (sx, sy) fixed. */
  private zoomAround(sx: number, sy: number, zoom: number): void {
    this.fling = null;
    const anchor = screenToWorld(this.cam, sx, sy);
    this.cam.zoom = this.views.clampZoom(zoom);
    this.anchorCam(anchor, sx, sy);
    clampCamera(this.cam, this.sim.state.width, this.sim.state.height);
    this.views.keepTheatre();
  }

  /** Move the camera so world point `anchor` lies under screen point (sx, sy). */
  private anchorCam(anchor: Point, sx: number, sy: number): void {
    this.cam.x = this.cam.y = 0;
    const at = screenToWorld(this.cam, sx, sy);
    this.cam.x = anchor.x - at.x;
    this.cam.y = anchor.y - at.y;
  }

  private touchPoint(t: Touch): { x: number; y: number } {
    const r = this.canvas?.getBoundingClientRect();
    return r ? { x: t.clientX - r.left, y: t.clientY - r.top } : { x: t.clientX, y: t.clientY };
  }

  private onTouchStart(ev: TouchEvent): void {
    // No page scroll / zoom and no emulated mouse events: touch has its own scheme.
    ev.preventDefault();
    this.touchInput = true;
    this.canvas?.focus();
    this.endStrikeView();
    if (this.views.onTouch(ev)) return;
    // A new touch catches a fling (polish loop 68).
    this.fling = null;
    this.touchSamples = [];
    if (ev.touches.length >= 2) {
      const a = this.touchPoint(ev.touches[0]);
      const b = this.touchPoint(ev.touches[1]);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const anchor = screenToWorld(this.cam, mx, my);
      this.pinch = { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), zoom: this.cam.zoom, anchor };
      this.touch = null;
      // A second finger cancels a box-select in progress (it would stay drawn: no touchend ends it).
      this.drag = null;
      return;
    }
    const p = this.touchPoint(ev.touches[0]);
    this.touch = { x0: p.x, y0: p.y, x: p.x, y: p.y, t0: performance.now(), moved: false };
  }

  private onTouchMove(ev: TouchEvent): void {
    ev.preventDefault();
    if (this.views.onTouch(ev)) return;
    if (this.pinch && ev.touches.length >= 2) {
      const a = this.touchPoint(ev.touches[0]);
      const b = this.touchPoint(ev.touches[1]);
      const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      // Polish loop 68: zoom, then keep the start anchor under the current midpoint, so moving both
      // fingers together pans (zoomAround alone kept the map still).
      this.cam.zoom = this.views.clampZoom((this.pinch.zoom * d) / this.pinch.dist);
      if (Math.abs(d - this.pinch.dist) > TOUCH_TAP_SLOP) this.touchLessons.did('pinch');
      this.anchorCam(this.pinch.anchor, (a.x + b.x) / 2, (a.y + b.y) / 2);
      clampCamera(this.cam, this.sim.state.width, this.sim.state.height);
      this.views.keepTheatre();
      return;
    }
    const t = this.touch;
    if (!t || ev.touches.length === 0) return;
    const p = this.touchPoint(ev.touches[0]);
    if (!t.moved && Math.hypot(p.x - t.x0, p.y - t.y0) > TOUCH_TAP_SLOP) {
      t.moved = true;
      // Press and hold, then drag: a selection box instead of panning.
      if (performance.now() - t.t0 >= TOUCH_LONG_PRESS_MS && !this.placement && !this.powerTarget && this.mode === 'normal') {
        t.box = true;
        this.drag = { x0: t.x0, y0: t.y0, x1: p.x, y1: p.y, active: true };
      }
    }
    if (t.box && this.drag) {
      this.drag.x1 = p.x;
      this.drag.y1 = p.y;
      t.x = p.x;
      t.y = p.y;
      return;
    }
    if (t.moved) {
      this.touchLessons.did('drag');
      // Drag the map: the world point under the finger follows it.
      this.moveCam(t.x - p.x, t.y - p.y);
      const now = performance.now();
      this.touchSamples.push({ x: p.x, y: p.y, t: now });
      while (this.touchSamples.length > 2 && now - this.touchSamples[0].t > FLING_WINDOW_MS) this.touchSamples.shift();
    }
    t.x = p.x;
    t.y = p.y;
  }

  private onTouchEnd(ev: TouchEvent): void {
    ev.preventDefault();
    if (this.views.onTouch(ev)) return;
    if (this.pinch) {
      // A pinch never ends in a tap, even when one finger lifts first. Polish loop 68: the finger left
      // down pans on (it did nothing until every finger lifted).
      this.drag = null;
      this.touchSamples = [];
      if (ev.touches.length === 1) {
        this.pinch = null;
        const p = this.touchPoint(ev.touches[0]);
        this.touch = { x0: p.x, y0: p.y, x: p.x, y: p.y, t0: performance.now(), moved: true };
        return;
      }
      if (ev.touches.length === 0) this.pinch = null;
      this.touch = null;
      return;
    }
    const t = this.touch;
    this.touch = null;
    // A pan released while moving flings on and slows down (skipped under reduced motion).
    if (t?.moved && !t.box && ev.touches.length === 0 && !reducedMotionNow()) this.fling = flingVelocity(this.touchSamples, performance.now());
    this.touchSamples = [];
    if (t?.box && this.drag) {
      const d = this.drag;
      this.drag = null;
      this.boxSelect(d.x0, d.y0, d.x1, d.y1, false);
      return;
    }
    if (!t || t.moved) return;
    this.tap(t.x0, t.y0, performance.now() - t.t0 >= TOUCH_LONG_PRESS_MS);
  }

  /**
   * A touch tap. Placing: the first tap previews the footprint, a second tap on the same tile builds.
   * Aiming a power: the first tap shows the blast circle, a tap on the circle fires.
   * Otherwise: tap your own unit or building to select it; with units selected, tap ground or an
   * enemy to order them (move / attack); tap elsewhere to clear; press and hold to clear.
   */
  private tap(sx: number, sy: number, long: boolean): void {
    if (this.views.warMap && this.aimCrisis(sx, sy, true)) return;
    if (!this.views.commanding) return;
    if (this.pingArmed) {
      this.firePingAt(sx, sy);
      return;
    }
    if (this.aimCrisis(sx, sy, true)) return;
    if (this.dronesArmed) return this.sendDroneAt(sx, sy);
    if (this.powerTarget) {
      // Like placement: the first tap shows the blast circle there, a tap on the shown circle fires at
      // its centre, a tap elsewhere moves it (polish loop 54: one imprecise tap spent a superweapon).
      const t = screenToTile(this.cam, sx, sy);
      const aimed = this.mouse.inside ? screenToTile(this.cam, this.mouse.x, this.mouse.y) : null;
      const reach = Math.max(1, this.powerDef(this.powerTarget)?.radiusTiles ?? 0);
      if (aimed && Math.max(Math.abs(aimed.x - t.x), Math.abs(aimed.y - t.y)) <= reach) {
        this.firePowerAt(this.mouse.x, this.mouse.y);
        return;
      }
      this.mouse.x = sx;
      this.mouse.y = sy;
      this.mouse.inside = true;
      this.friendlyFireConfirm = null;
      this.uiListener?.();
      return;
    }
    if (this.placement) {
      // A tap on the ghost builds it (a suggested spot is one tap); a tap elsewhere moves the ghost there.
      const g = this.mouse.inside ? this.currentGhost() : null;
      const next = screenToTile(this.cam, sx, sy);
      // Playtest 10: a 1x1 ghost snapped a tile off the finger (the tapped tile was not buildable), so a
      // second tap on the same spot only moved it again. A tap on the tile the ghost was aimed from
      // builds the snapped (valid) ghost, as a tap on its outline does.
      const aimed = this.mouse.inside ? screenToTile(this.cam, this.mouse.x, this.mouse.y) : null;
      const sameSpot = !!g && g.ok && !!aimed && aimed.x === next.x && aimed.y === next.y;
      if (g && (sameSpot || (next.x >= g.x && next.y >= g.y && next.x < g.x + g.w && next.y < g.y + g.h))) {
        this.tryPlace(false);
        return;
      }
      this.mouse.x = sx;
      this.mouse.y = sy;
      this.mouse.inside = true;
      this.ghostTile = null;
      return;
    }
    if (this.mode !== 'normal') {
      this.applyTool(sx, sy);
      return;
    }
    if (long) {
      if (this.selectedOwnUnits().length > 0) this.touchLessons.did('hold');
      this.selection.clear();
      return;
    }
    if (this.plainMoveArmed) {
      this.plainMoveArmed = false;
      if (this.selectedOwnUnits().length) {
        this.commandAt(sx, sy, false, false);
        this.noteRetreat();
      }
      this.uiListener?.();
      return;
    }
    if (this.pressRideSign(sx, sy)) return;
    const target = this.pick(sx, sy);
    if (target && target.ownerId === this.localNationId && this.doubleClickSelect(sx, sy)) return;
    if (target && target.ownerId === this.localNationId) this.clickSelect(sx, sy, false);
    else if (this.selectedOwnUnits().length > 0 || this.selectedOwnProducers().length > 0) {
      if (this.selectedOwnUnits().length > 0) this.touchLessons.did('send');
      this.commandAt(sx, sy, false, this.armedSelection());
    } else this.clickSelect(sx, sy, false);
  }

  /**
   * Touch has no G key, and Simple controls coach a plain click: a ground tap / Simple click sends an
   * armed selection as an attack-move (units fight what they meet on the way). A plain move into an
   * enemy base let an army be shot apart without firing back.
   */
  private armedSelection(): boolean {
    return this.selectedOwnUnits().some((u) => !!this.sim.getUnitDef(u)?.weapon && !isDroneTeam(this.sim, u));
  }

  private onKeyUp(ev: Pick<KeyboardEvent, 'code' | 'key' | 'shiftKey'>): void {
    this.keys.delete(ev.code);
    this.views.onKeyUp(ev);
    // macOS fires no keyup for a key let go while Cmd is held (a Cmd+click plain move mid-pan), so
    // releasing Cmd drops every held pan key (polish loop 53), or the map would drift on its own.
    if (ev.key === 'Meta') this.keys.clear();
    this.mouse.shift = ev.shiftKey;
  }

  private onKeyDown(ev: KeyboardEvent): void {
    this.keyPressed(ev);
    this.answer();
  }

  /** What the player holds in his hand: what is selected, armed or being placed, and the last thing said to him. */
  private inHand(): string {
    return [this.mode, this.attackMoveArmed, this.plainMoveArmed, this.dronesArmed, this.pingArmed, this.powerTarget, this.placement?.typeId, this.hint?.atMs, ...this.selection].join();
  }

  private shownInHand = '';

  /** After a press: what it changed in the hand shows now and not at the next beat of the HUD. */
  private answer(): void {
    if (this.inHand() !== this.shownInHand) this.uiListener?.();
  }

  private keyPressed(ev: KeyboardEvent): void {
    // A skirmish the player left (endLocally): its report is up, the battlefield takes no keys.
    if (this.endedLocally) return;
    const t = ev.target as HTMLElement | null;
    // A focused field keeps its keys. A non-text input (the audio panel's volume sliders) still lets
    // M toggle mute, as on every other screen (playtest 5); arrows etc. stay with the slider.
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) {
      if (isTextEntry(t as HTMLInputElement) || letterKey(ev) !== 'm' || ev.metaKey || ev.ctrlKey || ev.altKey || ev.repeat) return;
      this.toggleSound();
      ev.preventDefault();
      return;
    }
    if (this.menuOpen && !MENU_KEYS.has(letterKey(ev) ?? normKey(ev.key))) return;
    this.leftRide = ev.key.toLowerCase() === 'v' && !!this.strikeView?.rides;
    // Any key but the ones that go with another gives the view back; Escape does nothing else.
    if (this.strikeView && !ev.repeat && !['Shift', 'Control', 'Alt', 'Meta'].includes(ev.key)) {
      this.endStrikeView();
      if (ev.key === 'Escape') {
        ev.preventDefault();
        return;
      }
    }
    // Space / Enter on a focused HUD control activate that control (keyboard users); never also a hotkey.
    if (t && (t.tagName === 'BUTTON' || t.tagName === 'SELECT') && (ev.key === ' ' || ev.key === 'Enter')) return;
    // On a unit the number keys give the squad its orders, or pick build cards while those are up.
    const rideDigit = this.views.pilot ? /^(?:Digit|Numpad)([1-9])$/.exec(ev.code)?.[1] : undefined;
    if (rideDigit) {
      if (ev.repeat || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (this.deckArmed && !this.views.mourning) this.pickDeckSlot(Number(rideDigit), ev.shiftKey);
      else if (this.crisis && !this.views.fallen && this.looksOn && Number(rideDigit) <= 6) {
        this.crisis.pressSlot(Number(rideDigit));
        this.backForDesk();
      } else this.views.onDigit(Number(rideDigit));
      ev.preventDefault();
      return;
    }
    // Key auto-repeat: only the held pan keys act on it. A held M / P / C / ? would flip its toggle
    // on and off, and a held group digit would alternate select and centre (a repeat reads as a
    // double-tap). The keys this handler owns still swallow their repeats (no page scroll / F1 help).
    if (ev.repeat && !PAN_KEYS[ev.code]) {
      const owned = /^(?:Digit|Numpad)[1-9]$/.test(ev.code) || [' ', '?', 'F1', 'Pause'].includes(ev.key);
      if (owned && !ev.metaKey) ev.preventDefault();
      return;
    }
    // Control groups. Use ev.code so Shift / keyboard layout don't change the digit.
    // Ctrl+N assigns; Alt+N is an alias because some browsers reserve Ctrl+1..9 for tab switching.
    // AltGr (German / French / Nordic layouts) prints [ ] { } on digit keys and arrives as Ctrl+Alt
    // (Windows) or Alt (Mac Option): the printed symbol wins, so it is a speed key, not a group
    // assignment (polish loop 39). A real Ctrl+N / Alt+N gives a digit or a control character.
    const altGr =
      !!ev.getModifierState?.('AltGraph') || (ev.ctrlKey && ev.altKey && ev.key.length === 1 && !/\d/.test(ev.key));
    const printedBracket = ev.key === '[' || ev.key === ']';
    const physicalBracket = (ev.code === 'BracketLeft' || ev.code === 'BracketRight') && !ev.ctrlKey && !ev.metaKey && !ev.altKey;
    if (!ev.metaKey && (printedBracket || physicalBracket)) {
      const dir: -1 | 1 = (printedBracket ? ev.key === '[' : ev.code === 'BracketLeft') ? -1 : 1;
      if (this.offline) this.stepSpeed(dir);
      else this.notice('Online battles always run at normal speed');
      ev.preventDefault();
      return;
    }
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(ev.code)?.[1];
    if (digit && !ev.metaKey && !altGr) {
      const n = Number(digit);
      if (ev.ctrlKey || ev.altKey) this.assignGroup(n);
      else if (this.talkOpen) {
        const phrase = WHEEL_PHRASES[n - 1];
        if (phrase) this.say(phrase);
      } else if (this.crisis && n <= 6) {
        this.crisis.pressSlot(n);
        this.uiListener?.();
      } else if (this.deckArmed) this.pickDeckSlot(n, ev.shiftKey);
      else this.recallGroup(n, ev.timeStamp);
      ev.preventDefault();
      return;
    }
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    // Letter hotkeys: the printed Latin letter, or the physical key on non-Latin layouts (letterKey).
    const k = letterKey(ev) ?? normKey(ev.key);
    this.mouse.shift = ev.shiftKey;
    // The full Controls card lies over whatever view is open: Esc puts it away and nothing else, a change of view too.
    const card = this.controlsOpen;
    if (card && k === 'escape') {
      this.toggleControls(false);
      ev.preventDefault();
      return;
    }
    // On the map of the theatre Esc undoes one thing at a time too, before it goes down to the battlefield.
    if (k === 'escape' && this.views.warMap && this.foldDesk()) {
      this.uiListener?.();
      ev.preventDefault();
      return;
    }
    if (this.views.onKeyDown(ev, k)) {
      if (card && (k === 'v' || k === 'o' || k === 'e')) this.toggleControls(false);
      return;
    }
    if (this.placement && this.placeByKey(ev)) {
      ev.preventDefault();
      return;
    }
    if (PAN_KEYS[ev.code]) {
      this.keys.add(ev.code);
      ev.preventDefault();
      return;
    }
    if (k === '?' || k === 'F1') {
      this.toggleControls();
      ev.preventDefault();
      return;
    }
    if (k === 'escape') {
      if (!this.cancelOne() && !ev.defaultPrevented && !this.views.justLeft) this.toggleMenu(true);
      this.uiListener?.();
      ev.preventDefault();
    } else if (this.crisis && this.crisisKey(k)) {
      this.uiListener?.();
      ev.preventDefault();
    } else if (k === 'z') {
      this.stepDeck();
    } else if (k === 'j' || k === 'k' || k === 'l' || k === 'y') {
      this.armPowerKey(k);
    } else if (k === 'i' && this.sim.config.drones) {
      this.aimDrones();
    } else if (k === 'm') {
      this.toggleSound();
    } else if (k === 'c') {
      this.toggleRelationColors();
      // Playtest 12: the key changed every colour with no word about it.
      this.notice(this.relationColors ? 'Colours: you blue, allies teal, enemies red (C for team colours)' : 'Colours: team colours (C for you blue, allies teal, enemies red)');
    } else if (k === 'h') {
      this.showBase();
    } else if (k === 'f') {
      this.deploySelected();
    } else if (k === 'u') {
      this.unloadSelected();
    } else if (k === 'x') {
      this.stopSelected();
    } else if (k === 'r') {
      this.toggleCursorMode('repair');
    } else if (k === 'n') {
      this.toggleCursorMode('sell');
    } else if (k === 'v') {
      this.views.cycle();
    } else if (k === 'o') {
      this.views.toggleGlobe();
    } else if (k === 'q' || ev.code === 'KeyQ') {
      // Also by physical position: on AZERTY the printed Q is KeyA (pan left), and KeyQ (printed A)
      // is free on every layout (polish loop 39).
      this.selectArmy();
    } else if (k === 'p' || k === 'Pause') {
      if (this.canPause && this.menuOpen) {
        this.toggleMenu(false);
        this.togglePause(false);
      } else if (this.canPause) this.togglePause();
      else if (this.offline) return;
      else this.notice('Online battles cannot be paused');
      ev.preventDefault();
    } else if (k === 'g') {
      // Attack-move: armed units engage what they meet on the way to the clicked spot.
      this.armAttackMove(true);
    } else if (k === 't' || (k !== 'e' && ev.code === 'KeyT')) {
      // Polish loop 42: the support powers had no key. Printed T, or the physical key on layouts
      // where that letter is unbound (as for Q).
      this.armNextPower();
      this.uiListener?.();
    } else if ((k === 'e' || ev.code === 'KeyE') && ev.shiftKey) {
      // Polish loop 51: Shift+E pulls the one-tap ATTACK's survivors back to base (Field orders' Pull back).
      this.recallArmy();
    } else if (k === 'e' || ev.code === 'KeyE') {
      // The Field orders ATTACK: the whole army attack-moves on the enemy.
      this.attackWithArmy();
    } else if (k === ' ') {
      this.showFight();
      ev.preventDefault();
    }
  }

  /** Esc undoes one thing at a time. False with nothing left to undo. */
  private cancelOne(): boolean {
    if (this.pingArmed) this.armPing(false);
    else if (this.talkOpen) this.setTalk(false);
    else if (this.crisis?.disarm()) this.uiListener?.();
    else if (this.plainMoveArmed) this.armPlainMove(false);
    else if (this.dronesArmed) this.aimDrones(false);
    else if (this.attackMoveArmed) this.attackMoveArmed = false;
    else if (this.powerTarget) this.powerTarget = null;
    else if (this.placement) this.cancelPlacement();
    else if (this.mode !== 'normal') this.exitCursorMode();
    else if (this.deckPassing) this.releaseDeck();
    else if (this.crisis?.openPanel) this.crisis.setPanel(null);
    else if (this.selection.size) this.selection.clear();
    else return false;
    return true;
  }

  /**
   * Fly over the largest fight there is to see, the player's own first (the HUD's 'Space: go there' chip names it when it has an alert);
   * to the place of an alert only while nobody fights.
   * A map ping newer than that alert wins (playtest 10: an ally's ping off-screen could not be found).
   */
  private showFight(): void {
    const blow = this.crisis?.nextBlow();
    if (blow) {
      this.watchStrike(blow);
      return;
    }
    const chip = this.spaceChip();
    const a = chip ? (this.audio.alerts.find((x) => x.id === chip.id) ?? null) : this.latestPlacedAlert();
    const ping = this.latestPing();
    if (ping && (!a || ping.receivedAt > a.atMs)) this.centerOnTile(ping.x + 0.5, ping.y + 0.5);
    else if (this.frameFightAt(null)) this.wipeReturn = null;
    else if (chip) this.jumpToAlert(chip.id, true);
    else if (a) this.jumpToAlert(a.id, true);
    else this.notice('Nothing to see right now: Space goes to the next alert');
  }

  /** True while a skirmish is paused (the Leave dialog only undoes a pause it made itself). */
  get isPaused(): boolean {
    return this.pausedNow;
  }

  /** True while a skirmish is paused (orders are refused until it resumes). */
  private get pausedNow(): boolean {
    return this.paused && this.canPause;
  }

  /** Whether this match can be paused: a single-player skirmish that is still running. */
  get canPause(): boolean {
    return this.offline && this.finishTick === null && !this.disposed;
  }

  /**
   * The player left this skirmish (polish loop 56): it stays paused for good and the battlefield
   * ignores keys, so the 'Skirmish left' report never sits over a running battle that could still
   * finish (and overwrite the record) behind it. Pausing alone was undone when the Leave dialog closed.
   */
  endLocally(): void {
    if (!this.canPause || this.endedLocally) return;
    this.togglePause(true);
    this.endedLocally = true;
    this.uiListener?.();
  }

  /** True once endLocally() ran. */
  get hasEndedLocally(): boolean {
    return this.endedLocally;
  }

  /** Pause / resume a single-player skirmish (online matches cannot pause: peers wait on this seat). */
  togglePause(paused = !this.paused): void {
    if (!this.canPause || this.paused === paused || this.endedLocally) return;
    this.paused = paused;
    this.views.hold(paused);
    // Resume from a fresh frame clock, so the time spent paused is not replayed as a burst.
    if (!paused) this.loop.resetPacing();
    this.reemitOffers();
    this.uiListener?.();
  }

  /** Game speed of a single-player skirmish (75 / 100 / 150 / 200 %); online matches always run at 100. */
  setSpeed(pct: number): void {
    if (!this.offline || this.disposed) return;
    const before = this.loop.speedPct;
    const now = this.loop.setSpeedPct(pct);
    if (now === before) return;
    saveProfile({ prefs: { skirmishSpeedPct: now } });
    this.reemitOffers();
    this.uiListener?.();
  }

  /** One step slower (-1) or faster (+1) through SKIRMISH_SPEEDS_PCT (the [ and ] keys). */
  stepSpeed(dir: -1 | 1): void {
    const i = SKIRMISH_SPEEDS_PCT.indexOf(this.loop.speedPct as (typeof SKIRMISH_SPEEDS_PCT)[number]);
    const next = SKIRMISH_SPEEDS_PCT[Math.max(0, Math.min(SKIRMISH_SPEEDS_PCT.length - 1, (i < 0 ? 1 : i) + dir))];
    // Polish loop 37: the notice uses the HUD's 'x' units, and the limits say so instead of nothing.
    const lo = SKIRMISH_SPEEDS_PCT[0] / 100;
    const hi = SKIRMISH_SPEEDS_PCT[SKIRMISH_SPEEDS_PCT.length - 1] / 100;
    if (next === this.loop.speedPct) {
      this.notice(dir < 0 ? `Slowest speed (${lo}x)` : `Fastest speed (${hi}x)`);
      return;
    }
    this.setSpeed(next);
    this.notice(`Game speed ${next / 100}x`);
  }

  /** Open / close (default: flip) the Controls reference card. */
  toggleControls(open = !this.controlsOpen): void {
    if (this.controlsOpen === open) return;
    this.controlsOpen = open;
    this.uiListener?.();
  }

  /** A press in a panel of World Crisis changed what it shows. */
  refreshHud = (): void => this.uiListener?.();

  /** The HUD listens for UI flags changed by hotkeys (shown at once, not on the next refresh). */
  toggleMenu(open = !this.menuOpen): void {
    if (this.menuOpen === open || this.endedLocally) return;
    this.menuOpen = open;
    this.uiListener?.();
  }

  onUiChange(fn: () => void): () => void {
    const show = () => {
      this.shownInHand = this.inHand();
      fn();
    };
    this.uiListener = show;
    return () => {
      if (this.uiListener === show) this.uiListener = null;
    };
  }

  /** Centre the camera on a remembered hostile superweapon site (the enemy countdown chip). */
  jumpToEnemySite(siteId: number | null): void {
    if (siteId === null) return this.notice('Enemy superweapon site not found yet: scout their base to find it');
    const m = this.memory.get(siteId);
    if (m) this.centerOnTile(m.x / SUBTILES_PER_TILE + m.tileW / 2, m.y / SUBTILES_PER_TILE + m.tileH / 2);
  }

  /** Seen hostile superweapon sites still standing as far as the local player knows, and their charge. */
  private enemySuperweapons(tickHz: number): HudSnapshot['enemySuperweapons'] {
    const out: HudSnapshot['enemySuperweapons'] = [];
    if (this.sim.state.phase !== 'running') return out;
    const seenOwners = new Set<PlayerId>();
    for (const id of [...this.audio.announcedSiteIds].sort((a, b) => a - b)) {
      const m = this.memory.get(id);
      if (!m || seenOwners.has(m.ownerId)) continue;
      const owner = this.sim.findPlayer(m.ownerId);
      if (!owner || owner.defeated || seesAsOwn(this.sim, this.localNationId, owner.id)) continue;
      seenOwners.add(owner.id);
      out.push(this.enemySuperweapon(owner, id, tickHz));
    }
    // Hostile superweapons charging at a site not seen yet: the countdown still shows (as in the classics).
    for (const owner of this.sim.state.players) {
      if (seenOwners.has(owner.id) || owner.defeated || seesAsOwn(this.sim, this.localNationId, owner.id)) continue;
      if (owner.superweaponCharge > 0 || owner.superweaponReady) out.push(this.enemySuperweapon(owner, null, tickHz));
    }
    return out;
  }

  private enemySuperweapon(owner: PlayerState, siteId: number | null, tickHz: number): HudSnapshot['enemySuperweapons'][number] {
    const left = Math.max(0, owner.superweaponChargeTicks - owner.superweaponCharge);
    return {
      key: siteId === null ? `nation-${owner.id}` : `site-${siteId}`,
      siteId,
      name: owner.techTree.superweapon.name,
      country: nationCalled(named(this.sim.state.players), owner.id),
      does: superweaponDoes(owner.techTree.superweapon),
      secondsLeft: Math.ceil((left * (owner.lowPower ? 2 : 1)) / tickHz),
      ready: owner.superweaponReady,
      holdUntilSeconds: (() => {
        const from = this.aiSuperweaponFromTick.get(owner.id) ?? 0;
        return from > this.sim.tick ? Math.ceil(from / tickHz) : null;
      })(),
    };
  }

  /** When and which alert was last pressed: a second press shows all of its fight. */
  private alertPressed = { id: -1, ms: -Infinity };

  /**
   * Go to an alert's spot (clicking / tapping an alert, the twin of Space). `whole`: over all of the fight that goes on there,
   * as near as it fits into the view; when that one is over, over the largest that still goes on.
   */
  jumpToAlert(id: number, whole = false): void {
    const now = performance.now();
    if (this.alertPressed.id === id && now - this.alertPressed.ms < DOUBLE_PRESS_MS) whole = true;
    this.alertPressed = { id, ms: now };
    const a = this.audio.alerts.find((x) => x.id === id);
    if (!a || a.tileX === null || a.tileY === null) return;
    const at = this.placeOf(a, a.tileX, a.tileY);
    if (whole && this.frameFightAt(at)) return;
    // Whoever is on a unit stays in the seat: it drives there.
    if (this.views.pilot?.unit) this.views.driveTo(at);
    else this.views.toCommand(at);
  }

  /** The alert that Space goes to: none while it shows a strike, or while the only fight to see is not the one it tells of. */
  private spaceChip(): HudSnapshot['alerts'][number] | null {
    if (this.crisis?.nextBlow()) return null;
    const chip = spaceAlertTarget(this.hudAlerts());
    const a = chip && this.audio.alerts.find((x) => x.id === chip.id);
    if (!a || a.tileX === null || a.tileY === null || !this.views.battle || this.views.pilot) return chip;
    const at = this.placeOf(a, a.tileX, a.tileY);
    const all = this.fighters();
    const fight = largestFight(all);
    return !fight.length || fightAt(all, at).some((f) => fight.includes(f)) ? chip : null;
  }

  /** Fly to a view of the whole fight at a place, or of the largest one when nobody fights there now. False when there is none, or the player is on a unit. */
  private frameFightAt(at: { x: number; y: number } | null): boolean {
    if (!this.views.battle || this.views.pilot) return false;
    const fight = fightNear(this.fighters(), at);
    if (fight.length < 2) return false;
    this.views.frameFight(fight);
    return true;
  }

  private fighters(): Fighter[] {
    return fightersOf(this.sim, this.viewVisibility(), this.localNationId);
  }

  /**
   * Latest alert with a place that is not plain info (Space jumps there); `kinds` narrows it further.
   * Warn alerts count too (polish loop 28): 'Units under attack' and 'Ally base under attack' have a
   * spot, and the alert chips already offer them as 'go there'. An old one is over, as is the call to an event that has ended.
   */
  private latestPlacedAlert(kinds?: ReadonlySet<string>): MatchAlert | null {
    let best: MatchAlert | null = null;
    const now = this.alertsPausedAt ?? performance.now();
    for (const a of this.audio.alerts) {
      if (now - a.atMs > SPACE_AGE_MS || this.eventGone(a)) continue;
      if (a.tone === 'info' || a.tileX === null || a.tileY === null || (kinds && !kinds.has(a.kind))) continue;
      if (!best || a.atMs >= best.atMs) best = a;
    }
    return best;
  }

  /** The call to an event on the map that has ended since. */
  private eventGone(a: MatchAlert): boolean {
    return a.kind === 'event_prize' && !currentMapEvent(this.sim);
  }

  /** Selected own transports that carry passengers (that the local seat may command, or, with false, may not). */
  private selectedLoadedTransports(commandable = true): Entity[] {
    const out: Entity[] = [];
    for (const id of this.selection) {
      const e = this.sim.getEntity(id);
      if (!e || e.ownerId !== this.localNationId || e.kind !== 'unit' || !this.sim.getUnitDef(e)?.transportCapacity) continue;
      if (this.sim.passengersOf(e.id).length && this.canCommand(e) === commandable) out.push(e);
    }
    return out;
  }

  /** Selected units drop their orders and hold where they stand (X / the Stop button). */
  stopSelected(): void {
    const units = this.selectedOwnUnits().filter((e) => e.kind === 'unit' && e.hp > 0);
    if (!units.length) {
      const locked = this.selectedLockedUnits();
      if (locked.length) this.refuse(this.heldByText(unitDutyOf(this.sim, locked[0])));
      else this.notice('Select your units first, then X to stop');
      return;
    }
    this.attackMoveArmed = false;
    const stopped = units.slice(0, MAX_UNITS_PER_COMMAND);
    if (!this.issue({ type: 'STOP', unitIds: stopped.map((e) => e.id) })) return;
    // Playtest 12 (phone): the units stopped and their path lines vanished, but the 3 s 'Units holding'
    // was easy to miss: a longer line with the count, and a ring under each halted unit (up to a few).
    const now = performance.now();
    for (const e of stopped.slice(0, STOP_MARKERS_MAX))
      this.markers.push({ tx: Math.floor(e.x / SUBTILES_PER_TILE), ty: Math.floor(e.y / SUBTILES_PER_TILE), color: STOP_COLOR, bornMs: now });
    this.notice(`Halted: ${stopped.length} ${stopped.length === 1 ? 'unit' : 'units'} holding position`, STOP_HINT_MS);
  }

  /** Unload all selected transports (passengers step onto the shore within 2 tiles). */
  unloadSelected(): void {
    const trs = this.selectedLoadedTransports();
    if (!trs.length) {
      const locked = this.selectedLoadedTransports(false);
      if (locked.length) this.refuse(this.heldByText(unitDutyOf(this.sim, locked[0])));
      else this.notice('Select a loaded transport to unload');
      return;
    }
    if (!trs.some((e) => this.sim.canLandFrom({ x: Math.floor(e.x / SUBTILES_PER_TILE), y: Math.floor(e.y / SUBTILES_PER_TILE) }))) return this.refuse('Too far from land to unload: sail up to the shore');
    this.issue({ type: 'UNLOAD', transportIds: trs.slice(0, MAX_UNITS_PER_COMMAND).map((e) => e.id) });
  }

  // -------------------------------------------------------------------------
  // Control groups
  // -------------------------------------------------------------------------

  /**
   * Living entities of a group the local seat may still command; also prunes the stored group.
   * Groups belong to this seat (one controller per seat) and hold only units it commands: a unit
   * whose role moved to another seat (ASSIGN_ROLE, CLAIM_VACANT_ROLE) drops out.
   */
  private liveGroup(n: number): Entity[] {
    const ids = this.groups.get(n) ?? [];
    const live: Entity[] = [];
    for (const id of ids) {
      const e = this.sim.getEntity(id);
      if (e && e.hp > 0 && e.ownerId === this.localNationId && (e.kind !== 'unit' || this.canCommand(e))) live.push(e);
      else if (this.groupOfEntity.get(id) === n) this.groupOfEntity.delete(id);
    }
    if (live.length !== ids.length) this.groups.set(n, live.map((e) => e.id));
    return live;
  }

  /** Ctrl+N: group N becomes the current selection's own entities. An entity belongs to one group at a time. */
  private assignGroup(n: number): void {
    // Polish loop 38: collect first. Nothing assignable selected keeps the group (a stray Ctrl+N wiped
    // it silently) and says how; an assignment says what it made.
    const ids: EntityId[] = [];
    let structures = 0;
    for (const id of this.selection) {
      const e = this.sim.getEntity(id);
      if (!e || e.hp <= 0 || e.ownerId !== this.localNationId || (e.kind === 'unit' && !this.canCommand(e))) continue;
      ids.push(id);
      if (e.kind === 'structure') structures++;
    }
    if (!ids.length) {
      this.notice(`Select your units first, then Ctrl+${n} to make group ${n}`);
      return;
    }
    for (const id of this.groups.get(n) ?? []) if (this.groupOfEntity.get(id) === n) this.groupOfEntity.delete(id);
    for (const id of ids) {
      const prev = this.groupOfEntity.get(id);
      if (prev !== undefined && prev !== n) {
        this.groups.set(prev, (this.groups.get(prev) ?? []).filter((x) => x !== id));
      }
      this.groupOfEntity.set(id, n);
    }
    this.groups.set(n, ids);
    this.lastGroupRecall = null;
    const units = ids.length - structures;
    const parts = [
      ...(units ? [`${units} ${units === 1 ? 'unit' : 'units'}`] : []),
      ...(structures ? [`${structures} ${structures === 1 ? 'building' : 'buildings'}`] : []),
    ];
    this.notice(`Group ${n}: ${parts.join(', ')} (press ${n} to select)`);
  }

  /** Control groups that still have members (command bar chips). */
  private hudGroups(): HudSnapshot['groups'] {
    const out: HudSnapshot['groups'] = [];
    for (const n of [...this.groups.keys()].sort((a, b) => a - b)) {
      const live = this.liveGroup(n);
      if (!live.length) continue;
      const top = mostCommonType(live);
      const def = top.kind === 'unit' ? this.sim.getUnitDef(top) : this.sim.getStructureDef(top);
      out.push({ n, count: live.length, iconId: this.iconOf(top), name: def?.name ?? top.typeId, selected: live.length === this.selection.size && live.every((e) => this.selection.has(e.id)) });
    }
    return out;
  }

  /** N: select group N. Pressing N again quickly (double-tap) centres the camera on it. */
  recallGroup(n: number, nowMs = performance.now()): void {
    const live = this.liveGroup(n);
    if (!live.length) return this.notice(`Group ${n} is empty: Ctrl+${n} assigns the selection`);
    const doubleTap =
      this.lastGroupRecall?.group === n && nowMs - this.lastGroupRecall.atMs <= GROUP_DOUBLE_TAP_MS;
    const before = new Set(this.selection);
    this.selection.clear();
    for (const e of live) this.selection.add(e.id);
    this.cueSelection(before);
    if (doubleTap) {
      let sx = 0;
      let sy = 0;
      for (const e of live) {
        const c = entityCenter(e);
        sx += c.x;
        sy += c.y;
      }
      this.centerOnTile(sx / live.length / SUBTILES_PER_TILE, sy / live.length / SUBTILES_PER_TILE);
      this.lastGroupRecall = null;
    } else {
      this.lastGroupRecall = { group: n, atMs: nowMs };
    }
  }

  /** For the renderer's group badge. */
  groupOf = (id: EntityId): number | undefined => this.groupOfEntity.get(id);

  private clickSelect(sx: number, sy: number, additive: boolean): void {
    const e = this.pick(sx, sy);
    // Classic controls: a left-click on empty ground drops the selection. A newcomer who meant to
    // move gets told how (the first few times only, playtest 4 batch 2).
    const hadUnits = !e && !additive && this.selectedOwnUnits().length > 0;
    // Simple controls (desktop): a left-click on the ground is an order, so with nothing selected it
    // says what to do first (the first few times), as the classic nudge does.
    const nothingToSend = !e && !additive && this.simpleControls && !this.touchInput && this.selection.size === 0;
    const before = new Set(this.selection);
    if (!additive) this.selection.clear();
    if (hadUnits && !this.simpleControls && this.deselectNudges < DESELECT_NUDGE_LIMIT) {
      this.deselectNudges++;
      this.notice(DESELECT_NUDGE);
    }
    if (nothingToSend && this.selectFirstNudges < DESELECT_NUDGE_LIMIT) {
      this.selectFirstNudges++;
      this.notice(SELECT_FIRST_NUDGE);
    }
    if (!e) return;
    if (additive && e.kind === 'unit' && this.canCommand(e)) {
      if (this.selection.has(e.id)) this.selection.delete(e.id);
      else this.selection.add(e.id);
      this.cueSelection(before);
      return;
    }
    this.selection.clear();
    this.selection.add(e.id);
    this.cueSelection(before);
    const makes = additive ? null : this.makerTab(e);
    if (makes) this.setDeckTab(makes);
  }

  /**
   * Polish loop 53: a short 'reporting' blip when a selection gains own units the seat may command
   * (not on a clear, nor on inspecting an enemy or a structure), so a tap or box that worked is heard.
   */
  private cueSelection(before: ReadonlySet<EntityId>): void {
    for (const id of this.selection) {
      if (before.has(id)) continue;
      const e = this.sim.getEntity(id);
      if (e && e.kind === 'unit' && this.canCommand(e)) {
        this.audio.unitSelected();
        return;
      }
    }
  }

  private boxSelect(x0: number, y0: number, x1: number, y1: number, additive: boolean): void {
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    const picked: Entity[] = [];
    for (const e of this.sim.state.entities) {
      // Only units the local seat may command (duty); others can still be clicked for info.
      if (e.kind !== 'unit' || e.ownerId !== this.localNationId || e.hp <= 0 || e.transportId !== null || !this.canCommand(e)) continue;
      const s = this.unitScreenPos(e);
      if (s.x >= minX && s.x <= maxX && s.y >= minY && s.y <= maxY) picked.push(e);
    }
    // Combat units first: a box over the base must not send harvesters and the MCV into battle.
    // Unarmed units stay in when the box caught nothing else, or with Shift (click them one by one too).
    const combat = additive ? picked : picked.filter((e) => this.isCombatUnit(e));
    const kept = combat.length > 0 ? combat : picked;
    const before = new Set(this.selection);
    if (!additive) this.selection.clear();
    else {
      // Additive box only mixes with own units the seat may command.
      for (const id of this.selection) {
        const e = this.sim.getEntity(id);
        if (!e || e.kind !== 'unit' || !this.canCommand(e)) this.selection.delete(id);
      }
    }
    for (const e of kept) this.selection.add(e.id);
    this.cueSelection(before);
  }

  /** The local nation's MCV: on the field, queued in one of its factories, or none. */
  private mcvStatus(): 'field' | 'queued' | 'none' {
    let queued = false;
    for (const e of this.sim.state.entities) {
      if (e.ownerId !== this.localNationId || e.hp <= 0) continue;
      if (e.kind === 'unit' && e.typeId === MCV_UNIT_ID) return 'field';
      if (e.kind === 'structure' && e.productionQueue.includes(MCV_UNIT_ID)) queued = true;
    }
    return queued ? 'queued' : 'none';
  }

  /** Armed, and not a harvester or the MCV (presentation filter only; no sim change). */
  /** Combat units present at the start (Field orders counts only what the player trains). */
  private startingArmy: Set<EntityId> | null = null;

  /**
   * Living combat units the local nation trained (starting units excluded). Playtest 8: this counted
   * every unit ever trained, dead ones included, so the rebuild order never came back after a wipe.
   */
  private trainedArmyCount(): number {
    const me = this.sim.findPlayer(this.localNationId);
    if (!me) return 0;
    if (!this.startingArmy) {
      this.startingArmy = new Set();
      if (this.sim.state.tick <= 1) for (const e of this.sim.state.entities) if (e.ownerId === me.id && this.isCombatUnit(e)) this.startingArmy.add(e.id);
    }
    let n = 0;
    for (const e of this.sim.state.entities) if (e.ownerId === me.id && e.hp > 0 && this.isCombatUnit(e) && !this.startingArmy.has(e.id)) n++;
    return n;
  }

  /** Unit types a refinery of `p` hands out free (data-driven: structures' freeUnit). */
  private harvesterTypeIds(p: { techTree: { structures: Record<string, { role?: string; freeUnit: string | null }> } }): Set<string> {
    const out = new Set<string>();
    for (const sd of Object.values(p.techTree.structures)) if (sd.role === 'refinery' && sd.freeUnit) out.add(sd.freeUnit);
    return out;
  }

  /** Since which tick each own harvester has been stalled (see HudState.harvestersStalled). */
  private readonly harvesterStallSince = new Map<EntityId, number>();

  private stalledHarvesters(): number {
    const me = this.sim.findPlayer(this.localNationId);
    if (!me) return 0;
    const tick = this.sim.state.tick;
    let n = 0;
    const alive = new Set<EntityId>();
    for (const e of this.sim.state.entities) {
      if (e.kind !== 'unit' || e.ownerId !== me.id || e.hp <= 0 || !(e.cargoCapacity > 0)) continue;
      alive.add(e.id);
      if (e.order === 'harvest' && e.cargo === 0 && (e.harvestState === 'waiting' || e.harvestState === 'seek')) {
        const since = this.harvesterStallSince.get(e.id);
        if (since === undefined) this.harvesterStallSince.set(e.id, tick);
        else if (tick - since >= HARVESTER_IDLE_TICKS) n++;
      } else this.harvesterStallSince.delete(e.id);
    }
    for (const id of this.harvesterStallSince.keys()) if (!alive.has(id)) this.harvesterStallSince.delete(id);
    return n;
  }

  /** Centre the camera on the first stalled harvester (Field orders' 'Show' on its warning). */
  showStalledHarvester(): void {
    const tick = this.sim.state.tick;
    for (const [id, since] of this.harvesterStallSince) {
      if (tick - since < HARVESTER_IDLE_TICKS) continue;
      const e = this.sim.state.entities.find((x) => x.id === id);
      if (e) return this.centerOnTile(e.x / SUBTILES_PER_TILE, e.y / SUBTILES_PER_TILE);
    }
  }

  /** Sell mode on (Field orders' one-tap fix for a walled-in harvester). */
  armSell(): void {
    if (this.mode !== 'sell') this.toggleCursorMode('sell');
  }

  /** Field orders' way out of an empty treasury: sells one building of this type, the one that brings most. A second press waits for the first to be sold. */
  sellSpare(typeId: string): void {
    if (this.pendingSells.size) return;
    const own = ownEntities(this.sim, this.localNationId).filter((e) => e.kind === 'structure' && e.typeId === typeId && e.complete && e.hp > 0);
    if (own.length) this.applyToolTo(own.reduce((a, b) => (this.sim.sellValue(b) > this.sim.sellValue(a) ? b : a)), 'sell');
  }

  private harvesterCount(): number {
    const me = this.sim.findPlayer(this.localNationId);
    if (!me) return 0;
    const types = this.harvesterTypeIds(me);
    let n = 0;
    for (const e of this.sim.state.entities) if (e.kind === 'unit' && e.ownerId === me.id && e.hp > 0 && types.has(e.typeId)) n++;
    return n;
  }

  /** The one-tap ATTACK's strength of `units` (unitStrength summed; playtest 12). */
  private armyStrength(units: readonly Entity[]): number {
    let n = 0;
    for (const u of units) {
      const def = this.sim.getUnitDef(u);
      if (def) n += strengthOf(def);
    }
    return n;
  }

  private trainedMix(army: readonly Entity[]): ArmyMix {
    const me = this.sim.findPlayer(this.localNationId);
    const defs = me?.techTree.units ?? {};
    const lead = leadUnitOf(me?.countryId)?.unitId;
    const queued = this.sim.state.entities.flatMap((e) => (e.kind === 'structure' && e.hp > 0 && e.ownerId === this.localNationId ? e.productionQueue : []));
    return armyMix([...army.map((e) => e.typeId), ...queued].filter(marches).flatMap((id) => (defs[id]?.weapon?.targets.includes('ground') ? [{ cost: defs[id].cost, warhead: actsLike(defs[id].weapon), infantry: defs[id].category === 'infantry', lead: id === lead }] : [])));
  }

  private infantryCount(units: readonly Entity[]): number {
    let n = 0;
    for (const u of units) if (this.sim.getUnitDef(u)?.category === 'infantry') n++;
    return n;
  }

  /**
   * Polish loop 67: the ATTACK ready bar only learned the enemy army's size from a wiped push. Remember
   * each enemy combat unit seen (strength, last tick seen); forget the dead and the long unseen.
   */
  private updateSeenEnemyArmy(vis: Uint8Array): void {
    const tick = this.sim.state.tick;
    if (tick === this.seenEnemyArmyTick) return;
    this.seenEnemyArmyTick = tick;
    for (const e of this.sim.state.entities) {
      if (e.hp <= 0 || !this.isCombatUnit(e) || e.ownerId === NEUTRAL_OWNER_ID) continue;
      if (relationOf(this.sim, this.localNationId, e.ownerId) !== 'enemy' || !isEntityVisibleTo(this.sim, vis, this.localNationId, e)) continue;
      const def = this.sim.getUnitDef(e);
      if (def) this.seenEnemyArmy.set(e.id, { strength: strengthOf(def), tick });
    }
    const stale = ENEMY_ARMY_SEEN_SECONDS * TICK_RATE_HZ;
    for (const [id, seen] of this.seenEnemyArmy) {
      const e = this.sim.getEntity(id);
      if ((!e || e.hp <= 0) && tick - seen.tick <= FALLEN_IN_SIGHT_TICKS) this.enemyFallen.push({ strength: seen.strength, tick });
      if (!e || e.hp <= 0 || tick - seen.tick > stale || tick < seen.tick) this.seenEnemyArmy.delete(id);
    }
    while (this.enemyFallen.length && tick - this.enemyFallen[0].tick > WORN_SECONDS * TICK_RATE_HZ) this.enemyFallen.shift();
  }

  /** Enemy combat units that fell in sight in the last WORN_SECONDS. */
  private readonly enemyFallen: { strength: number; tick: number }[] = [];

  /** HudSnapshot.enemyWorn. */
  private enemyWorn(): number {
    return enemyWornBy(this.enemyFallen.reduce((n, f) => n + f.strength, 0), this.sim.findPlayer(this.localNationId)?.structuresKilled ?? 0, this.sim.tick / (60 * TICK_RATE_HZ));
  }

  /** HudSnapshot.enemyArmySeen: the remembered enemy army's strength (polish loop 67). */
  private enemyArmyStrength(): number {
    let n = 0;
    for (const seen of this.seenEnemyArmy.values()) n += seen.strength;
    return n;
  }

  private warshipsSeen = { tick: -WARSHIPS_HOLD_TICKS, theirs: 0 };

  /** HudSnapshot.warships: remembered for a while, since a ship that slips back into the fog comes again. */
  private warshipsNearBase(): { theirs: number; ours: number } | null {
    const { sim } = this;
    const { tick } = sim.state;
    const vis = this.viewVisibility();
    const reach = WARSHIP_TILES * SUBTILES_PER_TILE;
    const ships = sim.state.entities.filter((e) => e.naval && this.isCombatUnit(e) && e.hp > 0);
    if (!ships.length) return null;
    const base = ownEntities(sim, this.localNationId).filter((e) => e.kind === 'structure' && e.hp > 0).map(entityCenter);
    const theirs = ships.filter(
      (e) => relationOf(sim, this.localNationId, e.ownerId) === 'enemy' && base.some((b) => Math.abs(b.x - e.x) <= reach && Math.abs(b.y - e.y) <= reach) && isEntityVisibleTo(sim, vis, this.localNationId, e),
    ).length;
    if (theirs > 0) this.warshipsSeen = { tick, theirs };
    if (tick - this.warshipsSeen.tick >= WARSHIPS_HOLD_TICKS) return null;
    return { theirs: this.warshipsSeen.theirs, ours: ships.filter((e) => e.ownerId === this.localNationId).length };
  }

  private isCombatUnit(e: Entity): boolean {
    return e.kind === 'unit' && !e.flight && e.typeId !== MCV_UNIT_ID && !(e.cargoCapacity > 0) && !!this.sim.getUnitDef(e)?.weapon && !isDroneTeam(this.sim, e);
  }

  /** Own living, commandable units outside transports matching `keep`. */
  private ownCommandableUnits(keep: (e: Entity) => boolean): Entity[] {
    const out: Entity[] = [];
    for (const e of this.sim.state.entities) {
      if (e.kind !== 'unit' || e.ownerId !== this.localNationId || e.hp <= 0 || e.transportId !== null || !this.canCommand(e)) continue;
      if (keep(e)) out.push(e);
    }
    return out;
  }

  /** The start-of-match speed notice was given (see update). */
  private speedNoticed = false;

  /** This seat has commanded combat units at some point (the 'no army' hint then says it is gone, not 'yet'). */
  private armySeen = false;

  /**
   * Q / the ARMY button: select every combat unit this seat commands. `look` (the touch ARMY button):
   * when most of the army is off-screen, centre on the unit nearest its middle (playtest 9: on a phone
   * ARMY selected units the player could not see).
   */
  selectArmy(look = false): void {
    const army = this.ownCommandableUnits((e) => this.isCombatUnit(e));
    if (!army.length && this.crisis && !(this.roles & ARMY_CHAIRS)) {
      this.notice('Your chair commands no units: Ground, Navy and Special do');
      if (this.crisis.openPanel !== 'cabinet') this.crisis.setPanel('cabinet');
      this.uiListener?.();
      return;
    }
    if (!army.length) {
      this.notice(noArmyText(this.armyProducerNames(), this.armySeen));
      return;
    }
    this.armySeen = true;
    const before = new Set(this.selection);
    this.selection.clear();
    for (const e of army) this.selection.add(e.id);
    this.cueSelection(before);
    if (!look) return;
    const pts = army.map((e) => {
      const c = entityCenter(e);
      return { x: c.x / SUBTILES_PER_TILE, y: c.y / SUBTILES_PER_TILE };
    });
    // Playtest 13: on a phone the bottom band (command chips, PARADROP / RALLY tiles) and the top bar
    // cover the map, so a unit there counts as unseen.
    // On wide screens the HUD's own insets say what is covered.
    const top = this.cam.insets?.top ?? Math.min(56, this.cam.viewH * 0.1);
    const bottom = this.cam.viewH - (this.cam.insets?.bottom ?? Math.min(220, this.cam.viewH * 0.3));
    const seen = pts.filter((p) => {
      const at = gridToScreen(this.cam, p.x, p.y);
      return at.x >= 0 && at.y >= top && at.x <= this.cam.viewW && at.y <= bottom;
    }).length;
    if (seen * 2 > pts.length) return;
    const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
    const my = pts.reduce((a, p) => a + p.y, 0) / pts.length;
    // The unit nearest the middle, so a split army never centres on empty ground between its parts.
    let best = pts[0];
    for (const p of pts) if ((p.x - mx) ** 2 + (p.y - my) ** 2 < (best.x - mx) ** 2 + (best.y - my) ** 2) best = p;
    this.centerOnTile(best.x, best.y);
  }

  /** HudSnapshot.enemyLevel: the level of the AI nation the ATTACK goes for (the nearest base); null for people. The last units of a lost base are no more than Recruit's. */
  private enemyLevel(): AIDifficultyId | null {
    const { remnants, tile } = this.enemyDirection();
    if (remnants) return 'easy';
    const me = this.sim.findPlayer(this.localNationId);
    const at = tile && me ? this.sim.state.players.find((p) => p.id !== me.id && this.enemyBaseTile(p.id, me.spawn)?.x === tile.x && this.enemyBaseTile(p.id, me.spawn)?.y === tile.y) : undefined;
    const levels = at ? [this.aiLevel.get(at.id)] : [...this.aiLevel].filter(([id]) => relationOf(this.sim, this.localNationId, id) === 'enemy').map(([, l]) => l);
    return levels[0] ?? null;
  }

  /**
   * Enemy defence structures in fog memory (seen, not seen destroyed): what a push walks into. Null
   * while no enemy building has been seen at all (polish loop 58): unscouted is not zero turrets.
   */
  private knownEnemyDefences(): number | null {
    let n = 0;
    let seen = false;
    for (const m of this.memory.values()) {
      if (m.ownerId === NEUTRAL_OWNER_ID || relationOf(this.sim, this.localNationId, m.ownerId) !== 'enemy') continue;
      seen = true;
      if (this.sim.findPlayer(m.ownerId)?.techTree.structures[m.typeId]?.role === 'defense') n++;
    }
    return seen ? n : null;
  }

  /**
   * Field orders' Scout (polish loop 58): the fastest own combat unit (the cheapest among equals) moves
   * toward the enemy HQ, so the base's defences are seen before the army goes in.
   */
  scoutEnemy(): void {
    const { tile } = this.enemyDirection();
    if (!tile || !this.inMap(tile)) return this.notice('No enemy to scout');
    let best: Entity | null = null;
    let bestSpeed = -1;
    let bestCost = 0;
    for (const u of this.ownCommandableUnits((e) => this.isCombatUnit(e))) {
      const def = this.sim.getUnitDef(u);
      if (!def) continue;
      if (def.speed > bestSpeed || (def.speed === bestSpeed && def.cost < bestCost)) {
        best = u;
        bestSpeed = def.speed;
        bestCost = def.cost;
      }
    }
    if (!best) return this.selectArmy(); // says where to build some
    if (!this.issue({ type: 'MOVE', unitIds: [best.id], target: { x: tile.x, y: tile.y } })) return;
    this.markers.push({ tx: tile.x, ty: tile.y, color: ATTACK_MOVE_COLOR, bornMs: performance.now() });
    this.notice(`Scouting: ${this.sim.getUnitDef(best)?.name ?? 'a unit'} heads for the enemy base`);
  }

  /** The strength a push needs now, as Field orders ask for it. */
  private readyAt(): number {
    return attackReadyUnits(this.knownEnemyDefences(), this.wipedPushMax, this.enemyArmyStrength(), this.enemyLevel(), this.enemyWorn());
  }

  /**
   * Field orders' ATTACK (the final order's one tap): select every combat unit and attack-move them
   * to the target the order names (the nearest enemy HQ start, or the nearest enemy remnant), then
   * look at the army. Goes through the normal command path: formation slots, the attack-move marker
   * and the order blip as for G + click.
   *
   * Polish loop 43: below attackReadyUnits the order asks twice (the E key sent 2 units to die with
   * no warning; the Field orders button already asked). `confirmed`: the caller already asked.
   */
  attackWithArmy(confirmed = false): void {
    const army = this.ownCommandableUnits((e) => this.isCombatUnit(e));
    if (!army.length) return this.selectArmy(); // says where to build some
    const { tile } = this.enemyDirection();
    if (!tile || !this.inMap(tile)) return this.notice('No enemy to attack');
    const readyAt = this.readyAt();
    const strength = this.armyStrength(army);
    if (strength < readyAt && !confirmed) {
      const now = performance.now();
      if (now > this.attackConfirmUntil) {
        this.attackConfirmUntil = now + 4000;
        // Playtest 12: 33 units, 29 of them Riflemen, read as ready and died to one Gun Turret.
        return this.notice(
          army.length >= readyAt
            ? `${mostlyInfantry(army.length, this.infantryCount(army)) ? 'Mostly infantry' : 'Too light'} for their base: add ${mostlyInfantry(army.length, this.infantryCount(army)) ? 'tanks' : 'heavier tanks or artillery'}, or press E again to attack`
            : 'Your army is still too small for their base: train more, or press E again to attack',
        );
      }
    }
    this.attackConfirmUntil = 0;
    this.disarmPointer('attackMove');
    this.attackMoveArmed = false;
    this.selectArmy();
    const units = this.selectedOwnUnits().slice(0, MAX_UNITS_PER_COMMAND);
    if (!units.length) return;
    const march = new Assault(
      {
        sim: this.sim,
        nationId: this.localNationId,
        order: (cmd) => this.issueMarch(cmd),
        strength: (e) => this.armyStrength([e]),
      },
      units.map((u) => u.id),
      { x: tile.x, y: tile.y },
    );
    if (!march.begin()) return;
    this.audio.unitOrder();
    this.orderGiven = true;
    this.march = march.phase ? march : null;
    const first = march.gathering ? march.line : null;
    const mark = first ?? tile;
    this.markers.push({ tx: mark.x, ty: mark.y, color: ATTACK_MOVE_COLOR, bornMs: performance.now() });
    this.startAttack(units, tile);
    // Rings, health bars and routes of a whole army lie over the fight it is sent to; the attack is followed without them.
    if (units.length > ARMY_MARKS_MOST) this.selection.clear();
    // The camera rides along with the army (playtest 6: the whole battle, and the win, went unseen on
    // phones); any camera move hands control back, and the HUD chip follows again.
    this.following = false;
    this.retreat = null;
    this.toggleFollowArmy(true);
    this.followArmy(0);
    const n = `${units.length} unit${units.length === 1 ? '' : 's'}`;
    this.notice(first ? `${n} ${march.onTheWay ? 'moving up in line' : 'forming a line short of the enemy'}, then attacking together${CAMERA_FOLLOWS}` : `Attacking with ${n}${CAMERA_FOLLOWS}`);
    this.uiListener?.();
  }

  /**
   * Pull the one-tap ATTACK's survivors back to base (polish loop 51: a losing push had no way out but
   * selecting the units and finding MOVE). One plain MOVE to the near side of the Construction Yard
   * (else the spawn); the march, the go-in bands and the follow camera stop, and the force is no longer
   * the watched ATTACK (no wipe notice for it).
   */
  recallArmy(): void {
    const live = this.attackGroup.length ? this.liveAttackGroup() : this.engaged();
    if (!live.length || this.finishTick !== null) return this.notice('No attack under way to pull back');
    const me = this.sim.findPlayer(this.localNationId);
    if (!me) return;
    let cx = 0;
    let cy = 0;
    for (const u of live) {
      cx += u.x / SUBTILES_PER_TILE;
      cy += u.y / SUBTILES_PER_TILE;
    }
    cx /= live.length;
    cy /= live.length;
    const yard = ownEntities(this.sim, me.id).find((e) => e.kind === 'structure' && e.hp > 0 && this.sim.getStructureDef(e)?.role === 'construction');
    let hx = me.spawn.x + 0.5;
    let hy = me.spawn.y + 0.5;
    let out = 3;
    if (yard) {
      hx = yard.x / SUBTILES_PER_TILE + yard.tileW / 2;
      hy = yard.y / SUBTILES_PER_TILE + yard.tileH / 2;
      out = Math.ceil(Math.max(yard.tileW, yard.tileH) / 2) + 2;
    }
    // The yard's side facing the army: the units stop in front of the base, not inside its footprint.
    const d = Math.hypot(cx - hx, cy - hy);
    const { width, height } = this.sim.state;
    const target = {
      x: Math.max(0, Math.min(width - 1, Math.floor(d > out ? hx + ((cx - hx) * out) / d : hx))),
      y: Math.max(0, Math.min(height - 1, Math.floor(d > out ? hy + ((cy - hy) * out) / d : hy + out))),
    };
    const sent = this.issueMarch({ type: 'MOVE', unitIds: live.map((u) => u.id), target, attackMove: false });
    if (!sent) return;
    this.attackLastHit.clear();
    // The way home is watched like the way out, unless the player looks at something in the base or sits in a unit.
    const seen = screenToTile(this.cam, this.cam.viewW / 2, this.cam.viewH / 2);
    const watch = !this.views.pilot && !this.views.away && (this.following || Math.hypot(seen.x - hx, seen.y - hy) > HOME_TILES * 2);
    this.endAttack();
    this.retreat = { ids: live.map((u) => u.id), home: target, sinceTick: this.sim.tick, seen: null };
    this.toggleFollowArmy(watch);
    this.markers.push({ tx: target.x, ty: target.y, color: '#86efac', bornMs: performance.now() });
    this.notice(`Pulling back ${live.length} ${live.length === 1 ? 'unit' : 'units'} to base: repair and regroup there`);
    this.uiListener?.();
  }

  /** "Barracks / War Factory": the nation's buildable structures that produce armed ground units. */
  private armyProducerNames(): string {
    const tree = this.sim.findPlayer(this.localNationId)?.techTree;
    if (!tree) return '';
    const queues = new Set(
      Object.values(tree.units)
        .filter((u) => !!u.weapon && u.category !== 'naval' && u.category !== 'aircraft' && !u.transportCapacity && u.id !== MCV_UNIT_ID)
        .map((u) => u.producedBy),
    );
    // Cheapest first: the factories a new player reaches first (Barracks, then War Factory).
    const defs = tree.structureIds
      .map((id) => tree.structures[id])
      .filter((def) => def.buildable && !!def.productionQueue && queues.has(def.productionQueue))
      .sort((a, b) => a.cost - b.cost);
    const names: string[] = [];
    for (const def of defs) if (!names.includes(def.name)) names.push(def.name);
    return names.slice(0, 2).join(' / ');
  }

  /** The on-screen "N selected ×" chip (touch): drop the whole selection. */
  clearSelection(): void {
    this.selection.clear();
    this.uiListener?.();
  }

  /** Keeps only one kind of what is selected. */
  keepType(typeId: string): void {
    const before = new Set(this.selection);
    for (const id of before) if (this.sim.getEntity(id)?.typeId !== typeId) this.selection.delete(id);
    if (this.selection.size !== before.size) this.cueSelection(before);
    this.uiListener?.();
  }

  private iconOf(e: Entity): string {
    const def = this.sim.getUnitDef(e);
    return def ? iconOf(def) : e.typeId;
  }

  private selectionTypes(units: readonly Entity[]): HudSnapshot['selection']['types'] {
    const by = new Map<string, { id: string; name: string; icon: string; own: OwnCard | null; count: number; hp: number; maxHp: number; hurt: number }>();
    for (const e of units) {
      if (e.kind !== 'unit') continue;
      const def = this.sim.getUnitDef(e);
      const t = by.get(e.typeId) ?? { id: e.typeId, name: def?.name ?? e.typeId, icon: this.iconOf(e), own: def ? ownCard(def) : null, count: 0, hp: 0, maxHp: 0, hurt: 0 };
      t.count++;
      t.hp += Math.max(0, e.hp);
      t.maxHp += e.maxHp;
      if (hpCondition(e.hp / e.maxHp) === 'critical') t.hurt++;
      by.set(e.typeId, t);
    }
    return [...by.values()]
      .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1))
      .map(({ id, name, icon, own, count, hp, maxHp, hurt }) => ({ id, name, icon, own, count, hurt, share: Math.ceil((hp / Math.max(1, maxHp)) * 20) / 20 }));
  }

  /** Double-click / double-tap a unit: select every own unit of that type on screen. */
  selectSameTypeOnScreen(typeId: string): void {
    const same = this.ownCommandableUnits((e) => {
      if (e.typeId !== typeId) return false;
      const p = this.unitScreenPos(e);
      return p.x >= 0 && p.y >= 0 && p.x <= this.cam.viewW && p.y <= this.cam.viewH;
    });
    if (!same.length) return;
    const before = new Set(this.selection);
    this.selection.clear();
    for (const e of same) this.selection.add(e.id);
    this.cueSelection(before);
  }

  /** Selected own units the local seat may command (duty). */
  private selectedOwnUnits(): Entity[] {
    const out: Entity[] = [];
    for (const id of this.selection) {
      const e = this.sim.getEntity(id);
      if (e && this.canCommand(e)) out.push(e);
    }
    return out;
  }

  /** Selected own units held by another seat (selected for info only). */
  private selectedLockedUnits(): Entity[] {
    const out: Entity[] = [];
    for (const id of this.selection) {
      const e = this.sim.getEntity(id);
      if (e && e.hp > 0 && this.lockedOf(e)) out.push(e);
    }
    return out;
  }

  /**
   * Why `tile` cannot be a rally point for these producers, or null: land factories need ground their
   * units can stand on, a Naval Yard open water (aircraft fly anywhere).
   */
  private rallyGroundError(producers: readonly Entity[], tile: TilePos): string | null {
    const t = this.sim.state.tiles[tile.y * this.sim.state.width + tile.x];
    let land = false;
    let water = false;
    for (const p of producers) {
      const def = this.sim.getStructureDef(p);
      if (!def?.productionQueue) continue;
      if (def.placement === 'water') water = true;
      else if (def.productionQueue !== 'airfield') land = true;
    }
    if (land && !isTerrainPassable(t)) return 'Rally point must be on open ground your units can reach';
    if (water && !land && !isTerrainNavigable(t)) return 'A Naval Yard rally point must be on open water';
    return null;
  }

  /** This seat sets Mining Command's rally: it holds MINING without MILITARY (which sets the producer's). */
  private setsMiningRally(): boolean {
    return (this.roles & this.duty.rally) === ROLE_MINING;
  }

  /** The rally point of `e` this seat sets and clears (a seat with both duties clears both), or null. */
  private seatRally(e: Entity): TilePos | null {
    if ((this.roles & this.duty.rally) === 0) return null;
    if (this.setsMiningRally()) return e.miningRally;
    return e.rallyPoint ?? ((this.roles & ROLE_MINING) !== 0 ? e.miningRally : null);
  }

  /** Selected own production structures (barracks, war factory, airfield) for rally points. */
  private selectedOwnProducers(): Entity[] {
    const out: Entity[] = [];
    for (const id of this.selection) {
      const e = this.sim.getEntity(id);
      if (!e || e.kind !== 'structure' || e.ownerId !== this.localNationId || e.hp <= 0) continue;
      if (this.sim.getStructureDef(e)?.productionQueue) out.push(e);
    }
    return out;
  }

  /**
   * Send a command. Pre-checks the seat's roles first (coarse mask and duty, see roleGate): a command
   * the sim would drop on role grounds is not sent, and the HUD shows who holds the role instead.
   * Returns true when the command was queued.
   */
  private issue(cmd: LocalCommand, by: 'player' | 'squad' = 'player'): boolean {
    if (this.sim.state.phase !== 'running') return false;
    // Replaying history: the submissions it would ride on are not sent (the relay already has them).
    if (this.catchingUp) return false;
    // Paused skirmish: refuse with a reason instead of silently queueing an order that fires on resume.
    if (this.pausedNow) {
      this.refuse(this.pausedRefusal());
      return false;
    }
    const refusal = gateCommand(this.sim, this.localSeatId, this.localNationId, cmd);
    if (refusal) {
      this.refuse(refusal);
      return false;
    }
    if (!this.loop.issue(cmd)) return false;
    if (cmd.type === 'BUILD_UNIT' || (cmd.type === 'CANCEL_QUEUE_ITEM' && cmd.unitTypeId !== undefined)) {
      const unitTypeId = cmd.unitTypeId as string;
      this.onTheWay.add({ type: cmd.type, producerId: cmd.producerId, unitTypeId, n: cmd.type === 'BUILD_UNIT' ? (cmd.count ?? 1) : 1, tick: this.sim.tick, had: this.queuedIn(cmd.producerId, unitTypeId) });
    }
    // A player's own order to the ATTACK's units: a target or a place to fight for is still the attack, without the
    // automatic push on; anything else takes them out of it.
    if (by === 'player' && !this.marchIssuing && 'unitIds' in cmd && Array.isArray(cmd.unitIds)) {
      const ids = cmd.unitIds as EntityId[];
      if (cmd.type !== 'ATTACK' && !(cmd.type === 'MOVE' && cmd.attackMove)) this.leaveAttack(ids);
      else if (this.attackPush && ids.some((id) => this.attackGroup.includes(id))) this.attackPush.manual = true;
    }
    if (!this.marchIssuing && 'unitIds' in cmd && Array.isArray(cmd.unitIds)) this.party?.drop(cmd.unitIds as EntityId[]);
    // A player's own order to marching units takes them out of the march (it never overrides it).
    if (this.march && !this.marchIssuing && 'unitIds' in cmd && Array.isArray(cmd.unitIds)) {
      this.march.drop(new Set<EntityId>(cmd.unitIds as EntityId[]));
      if (!this.march.phase) this.march = null;
    }
    if (!this.marchIssuing && UNIT_ORDER_COMMANDS.has(cmd.type)) {
      this.audio.unitOrder();
      this.orderGiven = true;
    }
    return true;
  }

  /** Console report for a server-detected desync: every player's hash plus this client's section hashes. */
  private logDesync(msg: DesyncMsg): void {
    const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
    const players = this.sim.state.players;
    // Checksums are keyed by seat; name each by its nation.
    const name = (seat: PlayerId) => players.find((p) => p.id === nationOfSeat(this.config, seat))?.name ?? seat;
    const local = this.sim.getStateHash(msg.tick);
    const parts = local ? local.parts.map((h, i) => `${STATE_HASH_PARTS[i] ?? i}=${hex(h)}`).join(' ') : 'not recorded';
    console.error(
      `[desync] tick ${msg.tick}: diverged=[${msg.divergedParts.join(',') || 'unknown'}] ` +
        Object.entries(msg.checksums)
          .map(([id, h]) => `${name(id)}${id === this.localSeatId ? ' (you)' : ''}=${hex(h)}`)
          .join(' ') +
        ` | local sections: ${parts}`,
    );
  }

  /** Master mute (audio settings; the M key and the HUD share it). */
  get soundMuted(): boolean {
    return getAudioSettings().master.muted;
  }

  toggleSound(): void {
    getAudio().unlock();
    const muted = toggleMasterMute();
    this.notice(muted ? 'Sound off (M)' : 'Sound on (M)');
  }

  /** A short HUD line for a hotkey that has no other visible effect (no refusal cue). */
  private notice(text: string, ms?: number): void {
    this.hint = { text, atMs: performance.now(), ms };
    this.uiListener?.();
  }

  /** Send newly seen notable moments to the relay's public feed (skirmish vs AI stays private). */
  private reportFeedEvents(): void {
    if (this.offline) return;
    const events = this.feedReporter.observe(this.sim.state);
    const relay = getRelay();
    for (let i = 0; i < events.length; i += MAX_REPORTED_EVENTS) {
      relay.send({ type: 'REPORT_EVENT', events: events.slice(i, i + MAX_REPORTED_EVENTS) });
    }
  }

  private commandAt(sx: number, sy: number, queue: boolean, attackMove = false): void {
    const units = this.selectedOwnUnits();
    const allProducers = this.selectedOwnProducers();
    // Rally points need Chief of Defence or Mining Command; without them producers are just selected.
    const producers = (this.roles & this.duty.rally) !== 0 ? allProducers : [];
    if (!units.length && !producers.length) {
      const locked = this.selectedLockedUnits();
      if (locked.length) this.refuse(this.heldByText(unitDutyOf(this.sim, locked[0])));
      else if (allProducers.length) this.refuse(this.heldByText(this.duty.rally));
      return;
    }
    const target = this.pick(sx, sy);

    // Rally point: right-click sets it for selected production structures; right-clicking one of
    // those structures itself clears it.
    if (producers.length) {
      const structureIds = producers.slice(0, MAX_UNITS_PER_COMMAND).map((e) => e.id);
      const tile = screenToTile(this.cam, sx, sy);
      // Playtest 7: a rally flag tapped into the sea parked new infantry on the beach for the match.
      const ground = this.inMap(tile) ? this.rallyGroundError(producers, tile) : null;
      if (target && producers.some((p) => p.id === target.id)) {
        const wasSet = producers.some((e) => this.seatRally(e) !== null);
        if (this.issue({ type: 'SET_RALLY', structureIds, target: null }) && wasSet) this.notice(this.setsMiningRally() ? 'Mining rally point cleared' : 'Rally point cleared');
      } else if (ground) {
        this.refuse(ground);
      } else if (this.inMap(tile) && this.issue({ type: 'SET_RALLY', structureIds, target: { x: tile.x, y: tile.y } })) {
        this.markers.push({ tx: tile.x, ty: tile.y, color: RALLY_FLAG_COLOR[this.setsMiningRally() ? 'mining' : 'main'], bornMs: performance.now() });
      }
    }
    if (!units.length) return;

    const unitIds = units.slice(0, MAX_UNITS_PER_COMMAND).map((u) => u.id);
    const vis = this.sim.getVisibility(this.localNationId);
    const targetVisible = !!target && isEntityVisibleTo(this.sim, vis, this.localNationId, target);
    if (target && target.ownerId === this.localNationId && target.kind === 'unit' && this.sim.getUnitDef(target)?.transportCapacity) {
      const boarders = units.filter((u) => u.id !== target.id && !u.naval && u.layer !== 'air' && u.cargoCapacity === 0);
      // Boarding needs command of the transport too (design (b)); otherwise the units just move there.
      if (boarders.length && this.canCommand(target)) {
        this.issue({ type: 'LOAD', unitIds: boarders.slice(0, MAX_UNITS_PER_COMMAND).map((u) => u.id), transportId: target.id });
        const tx = Math.floor(target.x / SUBTILES_PER_TILE);
        const ty = Math.floor(target.y / SUBTILES_PER_TILE);
        this.markers.push({ tx, ty, color: '#38bdf8', bornMs: performance.now() });
        return;
      }
    }
    // Allies (and the local nation) are never attacked: a right-click on them just moves there.
    const hostileTarget = !!target && rightClickOrder(this.sim, this.localNationId, target.ownerId) === 'ATTACK';
    if (target && targetVisible && hostileTarget && this.sim.isTechStructure(target)) {
      // Tech building: engineers capture it, everyone else just escorts to it. Territory buildings
      // (border checkpoints) are held by standing on them, so every unit just moves there.
      const capturable = this.sim.isEngineerCapturable(target);
      const capturers = capturable ? units.filter((u) => this.sim.getUnitDef(u)?.canCapture) : [];
      const others = capturable ? units.filter((u) => !this.sim.getUnitDef(u)?.canCapture) : units;
      const tx = Math.floor(target.x / SUBTILES_PER_TILE);
      const ty = Math.floor(target.y / SUBTILES_PER_TILE);
      if (capturers.length) {
        this.issue({ type: 'ATTACK', unitIds: capturers.slice(0, MAX_UNITS_PER_COMMAND).map((u) => u.id), targetId: target.id });
      }
      if (others.length) {
        const near = { x: Math.max(0, tx - 1), y: Math.max(0, ty - 1) };
        this.issue({ type: 'MOVE', unitIds: others.slice(0, MAX_UNITS_PER_COMMAND).map((u) => u.id), target: near });
      }
      // The marker on the building's middle, not its north corner (polish loop 49).
      const c = entityCenter(target);
      this.markers.push({ tx: Math.floor(c.x / SUBTILES_PER_TILE), ty: Math.floor(c.y / SUBTILES_PER_TILE), color: capturers.length ? '#38bdf8' : '#86efac', bornMs: performance.now() });
      return;
    }
    if (target && targetVisible && hostileTarget) {
      const teams = units.filter((u) => isDroneTeam(this.sim, u));
      if (teams.length === units.length && !teams.some((t) => targetFor(this.sim, t, target))) return this.refuse('A drone cannot hit that');
      if (teams.length && !this.dronesMayGo(teams, target) && teams.length === units.length) return;
      if (!this.issue({ type: 'ATTACK', unitIds, targetId: target.id })) return;
      // Playtest 9: touch has no hover, so riflemen tapped onto a tank got no matchup warning. A weak
      // attack tap says so (once per unit / target pair, so repeated taps do not nag).
      if (this.touchInput) {
        const m = this.matchup(units.filter((u) => !teams.includes(u)), target);
        if (m?.effect === 'weak' && !this.weakTapHinted.has(m.key)) {
          this.weakTapHinted.add(m.key);
          this.notice(m.weakText);
        }
      }
      // On a structure's middle tile, not its north corner (polish loop 49: the ring flashed ~1.5 tiles
      // off, half behind the sprite). A unit's centre is its position.
      const c = entityCenter(target);
      this.markers.push({ tx: Math.floor(c.x / SUBTILES_PER_TILE), ty: Math.floor(c.y / SUBTILES_PER_TILE), color: '#f87171', bornMs: performance.now() });
      return;
    }
    const tile = screenToTile(this.cam, sx, sy);
    if (!this.inMap(tile)) return;
    const sent = this.issue({
      type: 'MOVE',
      unitIds,
      target: { x: tile.x, y: tile.y },
      ...(queue ? { queue: true } : {}),
      ...(attackMove ? { attackMove: true } : {}),
    });
    if (!sent) return;
    this.markers.push({ tx: tile.x, ty: tile.y, color: attackMove ? ATTACK_MOVE_COLOR : '#86efac', bornMs: performance.now() });
  }

  // -------------------------------------------------------------------------
  // Placement / production (called from the HUD)
  // -------------------------------------------------------------------------

  /** What pays for it: the money of the nation, or in World Crisis the purse of the chair that builds. */
  private fundsFor(def: ResolvedStructure): number {
    const crisis = this.crisis?.now();
    return crisis ? purseOf(crisis, structureDuty(def)) : (this.sim.findPlayer(this.localNationId)?.credits ?? 0);
  }

  /** Where the game itself would put this building: ready to build on, by the ore, toward the enemy or behind the base. */
  private suggestedSpot(def: ResolvedStructure): TilePos | null {
    const crisis = this.crisis?.now();
    if (crisis) return batterySpot(crisis, def.id)?.at ?? null;
    const vis = this.sim.getVisibility(this.localNationId);
    const unitBlocks = (u: Readonly<Entity>) => isEntityVisibleTo(this.sim, vis, this.localNationId, u);
    let spot: TilePos | null = null;
    if (def.role === 'refinery') {
      const fresh = this.expandToFreshOre();
      const r = refinerySpot(this.sim, this.localNationId, def.id, unitBlocks, this.refineryOpts(fresh));
      spot = r;
      if (fresh && !r) this.notice('No fresh ore in reach of your base: a refinery by the dry field adds nothing. Deploy an MCV by a field with ore.');
      // Playtest 11: an expansion out toward the enemy died at once, twice ($4,000 lost). Say so first.
      else if (r && (r.contested || this.hostilesNear(r.x + (def.footprint.w >> 1), r.y + (def.footprint.h >> 1), CONTESTED_HOSTILE_TILES)))
        this.notice('Contested ground: this ore is toward the enemy. Guard it with a Gun Turret or your army before you build');
    }
    else if (def.role !== 'construction') {
      const lean: SpotLean = def.role === 'defense' ? 'toward' : def.role === 'superweapon' || def.role === 'support' ? 'away' : 'none';
      spot = structureSpot(this.sim, this.localNationId, def.id, { enemy: lean === 'none' ? null : this.enemyDirection().tile, lean, unitBlocks });
    }
    return spot;
  }

  /** One press and the building goes up at the suggested spot: Field orders' Build, and every card from a unit, where there is no ground to point at. */
  placeAtBase(typeId: string, at: TilePos | null = null): void {
    const me = this.sim.findPlayer(this.localNationId);
    const def = me?.techTree.structures[typeId];
    if (!me || !def) return;
    if (!mayPlaceStructure(this.roles, def)) return this.refuse(this.heldByText(structureDuty(def)));
    if (this.pausedNow) return this.explainUnavailable(this.pausedRefusal());
    if (me.credits < def.cost) return this.explainUnavailable(`Need $${(def.cost - me.credits).toLocaleString('en-US')} more for ${def.name}`);
    const spot = at ?? this.suggestedSpot(def);
    if (!spot) return this.explainUnavailable(`No room for ${withArticle(def.name)} at your base: place it from the command view`);
    if (!this.issue({ type: 'BUILD_STRUCTURE', structureTypeId: typeId, position: spot })) return;
    this.orderedBuild = { typeId, tick: this.sim.tick };
    this.notice(`${def.name} going up at your base`);
  }

  /**
   * Field orders' Build: one press and the building goes up at the suggested spot. Where that spot is contested or
   * there is none, the player picks the ground instead.
   */
  buildFromOrders(typeId: string): void {
    const last = this.orderedBuild;
    if (last?.typeId === typeId && this.sim.tick - last.tick < TICK_RATE_HZ) return;
    this.startPlacement(typeId, true);
    const p = this.placement;
    if (p?.typeId !== typeId || !p.suggest) return;
    const { x, y } = p.suggest;
    if (this.hostilesNear(x + (p.w >> 1), y + (p.h >> 1), CONTESTED_HOSTILE_TILES)) return;
    this.cancelPlacement();
    if (!this.issue({ type: 'BUILD_STRUCTURE', structureTypeId: typeId, position: { x, y } })) return;
    this.orderedBuild = { typeId, tick: this.sim.tick };
    this.notice(`${this.sim.findPlayer(this.localNationId)?.techTree.structures[typeId]?.name ?? 'Building'} going up at your base`);
  }
  /** The latest of them: a double-click is one order. */
  private orderedBuild: { typeId: string; tick: number } | null = null;

  /**
   * Arm placement of `typeId`. `suggest` (Field orders BUILD): the ghost starts on a valid suggested
   * spot (src/engine/placementHint.ts), so one click or tap accepts it: a refinery on the best ore-ward
   * spot (the AI's rule), defences toward the enemy, the superweapon and support buildings at the back
   * of the base, everything else by the yard (playtest 9: only the refinery had one, and a War Factory
   * took 7 refused clicks). Touch players (no hover) and refineries get the suggestion from the
   * sidebar too (playtest 9: a refinery rebuilt from the drawer showed no hint of where the ore was).
   */
  startPlacement(typeId: string, suggest = false): void {
    const me = this.sim.findPlayer(this.localNationId);
    const def = me?.techTree.structures[typeId];
    if (!me || !def || !def.buildable) return;
    if (!mayPlaceStructure(this.roles, def)) return this.refuse(this.heldByText(structureDuty(def)));
    if (this.pausedNow) return this.explainUnavailable(this.pausedRefusal());
    // Unaffordable: say how much is missing now, before a spot is picked (playtest 6: placement
    // started, and the refused click left the next ground click ordering the army).
    const funds = this.fundsFor(def);
    if (funds < def.cost) {
      this.fundsRefusal = { typeId, tick: this.sim.tick };
      return this.explainUnavailable(`Need $${(def.cost - funds).toLocaleString('en-US')} more for ${def.name}`);
    }
    if (this.fundsRefusal?.typeId === typeId) this.fundsRefusal = null;
    this.disarmPointer('placement');
    const refinery = def.role === 'refinery';
    const spot = suggest || refinery || this.touchInput ? this.suggestedSpot(def) : null;
    // The player watches his army fight: the building goes up by itself rather than take the view home.
    if (spot && this.attackUnderway() && !this.spotInView(spot, def.footprint.w, def.footprint.h, refinery).seen) return this.placeAtBase(typeId, spot);
    this.placement = { typeId, w: def.footprint.w, h: def.footprint.h, refinery, suggest: spot };
    this.ghostCache = this.ghostTile = null;
    // Enter on the card that was pressed would put the building away again.
    this.canvas?.focus({ preventScroll: true });
    // Touch: no ghost until the first tap, so a stale tap position never builds on the next tap.
    if (this.touchInput) this.mouse.inside = false;
    if (spot) {
      // The ghost starts on the suggested spot (the tile currentGhost centres the footprint on); a tap
      // or click there builds it.
      const tx = spot.x + Math.floor((def.footprint.w - 1) / 2) + 0.5;
      const ty = spot.y + Math.floor((def.footprint.h - 1) / 2) + 0.5;
      this.frameSuggestion(spot, def.footprint.w, def.footprint.h, refinery);
      this.pointAt(gridToScreen(this.cam, tx, ty));
      this.mouse.inside = true;
      // The 3D camera is still on its way there: hold the outline to its tile until the pointer moves.
      this.ghostTile = this.cam.projection ? { x: tx, y: ty } : null;
    }
  }

  /**
   * Keep a suggested spot (and a refinery's line to its ore) well inside the view, clear of the HUD at
   * the screen edges; else centre the camera on it (playtest 9, phone: the outline was cut off at x = 0
   * and the ore line ran off-screen).
   */
  private frameSuggestion(spot: TilePos, w: number, h: number, refinery: boolean): void {
    const { seen, x, y } = this.spotInView(spot, w, h, refinery);
    if (!seen) this.centerOnTile(x, y);
  }

  /** Whether a suggested spot can be seen and pressed where the view stands, and the middle of what belongs in the picture. */
  private spotInView(spot: TilePos, w: number, h: number, refinery: boolean): { seen: boolean; x: number; y: number } {
    const pts: { x: number; y: number }[] = [
      { x: spot.x, y: spot.y },
      { x: spot.x + w, y: spot.y },
      { x: spot.x, y: spot.y + h },
      { x: spot.x + w, y: spot.y + h },
    ];
    let cx = spot.x + w / 2;
    let cy = spot.y + h / 2;
    const trip = refinery ? nearestOreTrip(this.sim.state, spot.x, spot.y, w, h) : null;
    if (trip) {
      pts.push({ x: trip.ore.x + 0.5, y: trip.ore.y + 0.5 });
      cx = (cx + trip.ore.x + 0.5) / 2;
      cy = (cy + trip.ore.y + 0.5) / 2;
    }
    const view = clearRect(this.cam);
    const mx = (view.x1 - view.x0) * 0.12;
    const my = (view.y1 - view.y0) * 0.15;
    const inView = pts.every((p) => {
      const at = gridToScreen(this.cam, p.x, p.y);
      return at.x >= view.x0 + mx && at.y >= view.y0 + my && at.x <= view.x1 - mx && at.y <= view.y1 - my;
    });
    // Playtest 9 re-run: a Power Plant suggestion sat inside the margins but under the Field orders
    // panel, so the click meant for the ghost landed on the panel (3 tries). A spot a HUD panel covers
    // counts as out of view.
    return { seen: inView && !this.hudCovers([...pts, { x: spot.x + w / 2, y: spot.y + h / 2 }]), x: cx, y: cy };
  }

  /** Whether a HUD element that takes clicks (a panel, a button) sits over any of these tile points. */
  private hudCovers(pts: readonly { x: number; y: number }[]): boolean {
    const c = this.canvas;
    if (!c || typeof document === 'undefined') return false;
    const r = c.getBoundingClientRect();
    return pts.some((p) => {
      const at = gridToScreen(this.cam, p.x, p.y);
      const el = document.elementFromPoint(r.left + at.x, r.top + at.y);
      return el !== null && el !== c && !c.contains(el);
    });
  }

  cancelPlacement(): void {
    this.placement = null;
    this.ghostCache = null;
  }

  /**
   * Cancel whatever the pointer is armed with (attack-move, power aim, placement, repair / sell mode):
   * the on-screen Cancel button for touch players, who have no right-click or Esc.
   */
  cancelArmedAction(): void {
    if (this.pingArmed) this.pingArmed = false;
    else if (this.crisis?.disarm()) this.uiListener?.();
    else if (this.plainMoveArmed) this.plainMoveArmed = false;
    else if (this.dronesArmed) this.dronesArmed = false;
    else if (this.attackMoveArmed) this.attackMoveArmed = false;
    else if (this.powerTarget) this.powerTarget = null;
    else if (this.placement) this.cancelPlacement();
    else if (this.mode !== 'normal') this.exitCursorMode();
    this.uiListener?.();
  }

  get placingType(): string | null {
    return this.placement?.typeId ?? null;
  }

  private currentGhost(): PlacementGhost | null {
    const pl = this.placement;
    if (!pl || !this.mouse.inside) return null;
    const g = this.ghostTile ?? screenToGrid(this.cam, this.mouse.x, this.mouse.y);
    const t = { x: Math.floor(g.x), y: Math.floor(g.y) };
    const px = t.x - Math.floor((pl.w - 1) / 2);
    const py = t.y - Math.floor((pl.h - 1) / 2);
    const c = this.ghostCache;
    const tick = this.sim.tick;
    if (c && c.px === px && c.py === py && c.tick === tick && c.typeId === pl.typeId) return c;
    // Only enemy units the player can see may mark the ghost as blocked (no fog leak). If a
    // hidden unit is in the way, the simulation rejects the BUILD_STRUCTURE as usual.
    const vis = this.sim.getVisibility(this.localNationId);
    const unitBlocks = (u: Readonly<Entity>) => isEntityVisibleTo(this.sim, vis, this.localNationId, u);
    let x = px;
    let y = py;
    let preview = this.sim.getPlacementPreview(this.localNationId, pl.typeId, { x, y }, unitBlocks);
    if (!preview) return null;
    // Playtest 9: a click a tile off the buildable ground (ore, water, sand, just outside the zone) was
    // refused, five times in a row for one War Factory. The ghost snaps to the nearest valid spot
    // within GHOST_SNAP_TILES, so what it shows green is what a click builds.
    if (!preview.ok && !this.ghostTile?.exact) {
      const snap = nearestValidSpot(this.sim, this.localNationId, pl.typeId, { x, y }, GHOST_SNAP_TILES, unitBlocks);
      const snapped = snap ? this.sim.getPlacementPreview(this.localNationId, pl.typeId, snap, unitBlocks) : null;
      if (snap && snapped?.ok) {
        x = snap.x;
        y = snap.y;
        preview = snapped;
      }
    }
    // Playtest 9: over black shroud the ghost read 'Water: cannot build', leaking the map. A refused
    // footprint that touches unexplored ground says only that (all tiles blocked, no terrain shown).
    let reason = preview.reason;
    let tiles = preview.tiles;
    if (!preview.ok && footprintUnexplored(vis, this.sim.state.width, this.sim.state.height, x, y, pl.w, pl.h)) {
      reason = UNEXPLORED_BUILD_REASON;
      tiles = new Uint8Array(pl.w * pl.h);
    }
    // The build zone only changes when structures complete or die: reuse it within a tick.
    const zone = c && c.tick === tick ? c.zone : this.sim.getBuildZone(this.localNationId);
    // A refinery shows its harvester trip to the nearest ore (ore positions are public map data).
    const ore = pl.refinery ? nearestOreTrip(this.sim.state, x, y, pl.w, pl.h) : undefined;
    this.ghostCache = {
      x,
      y,
      px,
      py,
      w: pl.w,
      h: pl.h,
      ok: preview.ok,
      reason,
      tiles,
      zone,
      tick,
      typeId: pl.typeId,
      ...(ore !== undefined ? { ore } : {}),
      ...(pl.suggest ? { suggest: pl.suggest } : {}),
    };
    return this.ghostCache;
  }

  /** The mouse is over the battlefield and has just been moved there. */
  private pointing(): boolean {
    return this.mouse.inside && this.mouse.moved && performance.now() - this.mouseMovedMs < POINTING_MS;
  }

  /** Placing without a mouse: the arrow keys move the outline, Enter builds there. False = the key is not for this. */
  private placeByKey(ev: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'repeat'>): boolean {
    const way = OUTLINE_KEYS[ev.key];
    if (way) this.moveOutline(way);
    else if (ev.key !== 'Enter') return false;
    else if (!this.currentGhost()) this.moveOutline(null);
    else if (!ev.repeat) this.tryPlace(ev.shiftKey);
    this.uiListener?.();
    return true;
  }

  /** The outline one tile on, or null: one where the view stands. The view goes along when it would leave the picture. */
  private moveOutline(way: (typeof OUTLINE_KEYS)[string] | null): void {
    const pl = this.placement;
    if (!pl) return;
    const g = this.currentGhost();
    const mid = { x: Math.floor((pl.w - 1) / 2), y: Math.floor((pl.h - 1) / 2) };
    const from = g ? { x: g.x + mid.x, y: g.y + mid.y } : this.viewTile();
    const [dx, dy] = way?.[(from.x + from.y) & 1] ?? [0, 0];
    const { width, height } = this.sim.state;
    const x = Math.max(mid.x, Math.min(width - pl.w + mid.x, from.x + dx));
    const y = Math.max(mid.y, Math.min(height - pl.h + mid.y, from.y + dy));
    this.ghostCache = null;
    this.frameSuggestion({ x: x - mid.x, y: y - mid.y }, pl.w, pl.h, false);
    this.pointAt(gridToScreen(this.cam, x + 0.5, y + 0.5));
    this.mouse.inside = true;
    this.ghostTile = { x: x + 0.5, y: y + 0.5, exact: true };
  }

  private tryPlace(keepPlacing: boolean): void {
    const pl = this.placement;
    const g = this.currentGhost();
    if (!pl || !g) return;
    if (!g.ok) {
      this.audio.invalidAction();
      return;
    }
    // Paused: say so and keep the placement armed (the refusal only asks to resume).
    if (this.pausedNow) return this.explainUnavailable(this.pausedRefusal());
    if (!this.issue({ type: 'BUILD_STRUCTURE', structureTypeId: pl.typeId, position: { x: g.x, y: g.y } })) {
      this.cancelPlacement(); // the seat lost the role while placing
      return;
    }
    this.markers.push({ tx: g.x, ty: g.y, color: '#facc15', bornMs: performance.now() });
    if (!keepPlacing) this.cancelPlacement();
  }

  /** Room in a queue, with the orders on their way counted as in it. */
  private queueRoom(producerId: EntityId): { room: number; cap: 'queue' | 'seat' } {
    const space = this.sim.queueRoomFor(this.localSeatId, producerId);
    return { ...space, room: Math.max(0, space.room - this.onTheWay.room(producerId)) };
  }

  /**
   * Queue `count` units (Shift-click: 5, MAX_BUILD_COUNT). Prefers a selected own producer of the
   * right type, else the HUD's suggestion. The count is trimmed to the queue room left.
   */
  queueUnit(unitTypeId: string, suggestedProducer: EntityId | null, count = 1): void {
    const me = this.sim.findPlayer(this.localNationId);
    const def = me?.techTree.units[unitTypeId];
    if (!me || !def) return;
    if (!mayQueueUnit(this.roles, def)) return this.refuse(this.heldByText(unitDuty(def)));
    let producerId = suggestedProducer;
    for (const id of this.selection) {
      const e = this.sim.getEntity(id);
      if (e && e.ownerId === me.id && e.kind === 'structure' && e.complete && me.techTree.structures[e.typeId]?.productionQueue === def.producedBy) {
        producerId = e.id;
        break;
      }
    }
    if (producerId === null) return;
    // A full queue drops the click in the sim without a word: refuse it here, no confirm cue (polish loop 27).
    const space = this.queueRoom(producerId);
    if (space.room <= 0) return this.refuse(space.cap === 'seat' ? `Queue full: ${MAX_QUEUED_PER_SEAT} per commander` : 'Queue full');
    const want = Math.max(1, Math.min(MAX_BUILD_COUNT, Math.floor(count)));
    const n = Math.min(want, space.room);
    // Playtest 10 (phone): 'Queued 4 Light Tanks' beside 'Training… 6 queued' read as a wrong count.
    // The toast also names how many of the type are now in the queue in all.
    let before = this.onTheWay.more(unitTypeId);
    for (const q of this.sim.getProductionQueues(me.id)) for (const u of q.queue) if (u === unitTypeId) before++;
    if (!this.issue({ type: 'BUILD_UNIT', producerId, unitTypeId, count: n })) return;
    this.audio.unitQueued(me.credits < def.cost);
    if (n < want) this.notice(`Queued ${n} (queue full)`);
    else if (n > 1) this.notice(queuedToastText(n, def.name, before));
  }

  /**
   * Queue `count` units spread over every own complete producer of the type, one at a time to the
   * shortest queue (spreadQueue; polish loop 61: Field Orders' Train put the whole batch in one War
   * Factory while the second sat idle). Each producer's share is trimmed to its queue room.
   */
  queueUnitSpread(unitTypeId: string, count: number): void {
    const me = this.sim.findPlayer(this.localNationId);
    const def = me?.techTree.units[unitTypeId];
    if (!me || !def) return;
    if (!mayQueueUnit(this.roles, def)) return this.refuse(this.heldByText(unitDuty(def)));
    const producers: Array<{ id: EntityId; queued: number; room: number; cap: 'queue' | 'seat' }> = [];
    for (const e of this.sim.state.entities) {
      if (e.kind !== 'structure' || e.hp <= 0 || !e.complete || e.ownerId !== me.id) continue;
      if (me.techTree.structures[e.typeId]?.productionQueue !== def.producedBy) continue;
      const space = this.queueRoom(e.id);
      producers.push({ id: e.id, queued: e.productionQueue.length + this.onTheWay.room(e.id), room: space.room, cap: space.cap });
    }
    if (!producers.length) return;
    const want = Math.max(1, Math.floor(count));
    const shares = spreadQueue(producers, want, MAX_BUILD_COUNT);
    if (shares.every((n) => n === 0)) return this.refuse(producers.some((p) => p.cap === 'seat') ? `Queue full: ${MAX_QUEUED_PER_SEAT} per commander` : 'Queue full');
    let before = this.onTheWay.more(unitTypeId);
    for (const q of this.sim.getProductionQueues(me.id)) for (const u of q.queue) if (u === unitTypeId) before++;
    let sent = 0;
    producers.forEach((p, i) => {
      if (shares[i] > 0 && this.issue({ type: 'BUILD_UNIT', producerId: p.id, unitTypeId, count: shares[i] })) sent += shares[i];
    });
    if (sent === 0) return;
    this.audio.unitQueued(me.credits < def.cost);
    if (sent < want) this.notice(`Queued ${sent} (queue full)`);
    else if (sent > 1) this.notice(queuedToastText(sent, def.name, before));
    else this.uiListener?.();
  }

  /**
   * Repeat on / off for a unit type (polish loop 56: a War Factory emptied its 5-tank batch in a minute
   * and sat idle mid-fight while money piled up). Client-side only: topUpRepeats() sends ordinary
   * BUILD_UNIT commands, so lockstep and the sim are untouched.
   */
  toggleRepeat(unitTypeId: string): void {
    const me = this.sim.findPlayer(this.localNationId);
    const def = me?.techTree.units[unitTypeId];
    if (!me || !def) return;
    if (this.repeatTypes.delete(unitTypeId)) {
      this.notice(`Repeat off: ${def.name}`);
    } else {
      if (!mayQueueUnit(this.roles, def)) return this.refuse(this.heldByText(unitDuty(def)));
      this.repeatTypes.add(unitTypeId);
      this.repeatCheckMs = 0;
      // Playtest 12 (phone): '…keep training while you have the money' was cut off in the drawer's one-line slot.
      this.notice(`Repeat on: ${pluralUnit(def.name, 2)} keep training`);
    }
    this.uiListener?.();
  }

  /**
   * Repeat: every own complete producer of a repeated type with fewer than REPEAT_QUEUE_LENGTH items
   * gets one more, while the credits not already owed to queued items cover it. Off for a seat without
   * the unit's duty, while paused, replaying or once the match is over.
   */
  private topUpRepeats(): void {
    const sim = this.sim;
    const me = sim.findPlayer(this.localNationId);
    if (!me || me.defeated || sim.state.phase !== 'running' || this.catchingUp || this.pausedNow || this.disposed) return;
    const saving = this.repeatReserve(me);
    const wasSaving = this.repeatSavingFor;
    this.repeatSavingFor = null;
    // Placing a structure: its price is spent on the click that places it, so nothing is queued meanwhile.
    if (saving?.placing) {
      this.repeatSavingFor = saving.name;
      if (wasSaving !== this.repeatSavingFor) this.uiListener?.();
      return;
    }
    const reserve = saving?.cost ?? 0;
    const queues = sim.getProductionQueues(me.id);
    let free = me.credits;
    // Credits not owed yet: every queued item but a head already paid for (productionActive).
    for (const q of queues) {
      const paidHead = sim.getEntity(q.producerId)?.productionActive === true;
      q.queue.forEach((id, i) => {
        if (i > 0 || !paidHead) free -= me.techTree.units[id]?.cost ?? 0;
      });
    }
    const buildable = new Map(sim.getBuildableUnits(me.id).map((b) => [b.def.id, b]));
    const types: UnitDefinition[] = [];
    for (const typeId of [...this.repeatTypes].sort()) {
      const def = me.techTree.units[typeId];
      const info = buildable.get(typeId);
      if (!def || !info || !mayQueueUnit(this.roles, def)) continue;
      if (!info.available && info.reason !== 'Insufficient funds') continue;
      types.push(def);
    }
    if (!types.length) {
      if (wasSaving !== this.repeatSavingFor) this.uiListener?.();
      return;
    }
    // Producer by producer (polish loop 57: type by type, the alphabetically first repeated type took
    // every free slot of a shared factory and the others never trained). A free slot goes to the
    // eligible type with the fewest items in that queue, then the one sent there least recently.
    for (const q of queues) {
      const producer = sim.getEntity(q.producerId);
      if (!producer || producer.kind !== 'structure' || !producer.complete) continue;
      if (q.queue.length >= REPEAT_QUEUE_LENGTH) continue;
      const sent = this.repeatSentTick.get(producer.id);
      if (sent !== undefined && sim.tick - sent < REPEAT_SETTLE_TICKS) continue;
      const kind = me.techTree.structures[producer.typeId]?.productionQueue;
      let best: UnitDefinition | null = null;
      let bestCount = 0;
      let bestSent = 0;
      for (const def of types) {
        if (def.producedBy !== kind || free < def.cost) continue;
        if (saving && free - reserve < def.cost) {
          this.repeatSavingFor = saving.name;
          continue;
        }
        const count = q.queue.filter((id) => id === def.id).length;
        const last = this.repeatTypeSentTick.get(`${producer.id}:${def.id}`) ?? -1;
        if (best === null || count < bestCount || (count === bestCount && last < bestSent)) {
          best = def;
          bestCount = count;
          bestSent = last;
        }
      }
      if (!best) continue;
      if (this.sim.queueRoomFor(this.localSeatId, producer.id).room <= 0) continue;
      if (!this.issue({ type: 'BUILD_UNIT', producerId: producer.id, unitTypeId: best.id, count: 1 })) return;
      this.repeatSentTick.set(producer.id, sim.tick);
      this.repeatTypeSentTick.set(`${producer.id}:${best.id}`, sim.tick);
      free -= best.cost;
    }
    if (wasSaving !== this.repeatSavingFor) this.uiListener?.();
  }

  /**
   * The structure repeat saves for (polish loop 58): one being placed (repeat pauses), else the dearest
   * of the Field Orders goal and a structure refused for funds in the last REPEAT_REFUSAL_HOLD_TICKS.
   * Only structures this seat may place count.
   */
  private repeatReserve(me: PlayerState): { name: string; cost: number; placing: boolean } | null {
    if (this.placement) {
      const def = me.techTree.structures[this.placement.typeId];
      if (def) return { name: def.name, cost: def.cost, placing: true };
    }
    if (this.fundsRefusal && this.sim.tick - this.fundsRefusal.tick > REPEAT_REFUSAL_HOLD_TICKS) this.fundsRefusal = null;
    let best: { name: string; cost: number; placing: boolean } | null = null;
    for (const typeId of [this.repeatGoal, this.fundsRefusal?.typeId ?? null]) {
      if (!typeId) continue;
      const def = me.techTree.structures[typeId];
      if (!def || !def.buildable || !mayPlaceStructure(this.roles, def)) continue;
      if (!best || def.cost > best.cost) best = { name: def.name, cost: def.cost, placing: false };
    }
    return best;
  }

  /** The structure Field Orders currently shows (null: none / hidden); repeat keeps its price back. */
  setRepeatGoal(structureId: string | null, order: { build: string | null; train: { unitId: string; count: number } | null; defend?: number } | null = null): void {
    this.repeatGoal = structureId;
    this.orderBuild = order?.build ?? null;
    this.orderTrain = order?.train ?? null;
    this.orderDefend = !!order?.defend;
  }

  /**
   * A cancel of a repeated type (polish loop 57) also switches its repeat off: topUpRepeats() put the
   * item straight back, so '−' could not free the money. The producer waits a settle period too, so a
   * refill already in flight is not stacked on top.
   */
  private stopRepeatOnCancel(unitTypeId: string, producerId: EntityId): void {
    if (!this.repeatTypes.delete(unitTypeId)) return;
    const def = this.sim.findPlayer(this.localNationId)?.techTree.units[unitTypeId];
    this.notice(`Repeat off: ${def?.name ?? unitTypeId}`);
    this.repeatSentTick.set(producerId, this.sim.tick);
    this.uiListener?.();
  }

  /**
   * Dequeue one unit of this type (right-click on its HUD button): the last matching item of the
   * selected own producer of that kind, else of the HUD's suggested producer (CANCEL_QUEUE_ITEM).
   */
  cancelUnit(unitTypeId: string, suggestedProducer: EntityId | null): void {
    const me = this.sim.findPlayer(this.localNationId);
    const def = me?.techTree.units[unitTypeId];
    if (!me || !def) return;
    const candidates: EntityId[] = [];
    for (const id of this.selection) {
      const e = this.sim.getEntity(id);
      if (e && e.ownerId === me.id && e.kind === 'structure' && me.techTree.structures[e.typeId]?.productionQueue === def.producedBy) candidates.push(e.id);
    }
    if (suggestedProducer !== null) candidates.push(suggestedProducer);
    let foreign = false;
    for (const producerId of candidates) {
      const p = this.sim.getEntity(producerId);
      if (!p || p.ownerId !== me.id) continue;
      // The last matching item this seat may cancel (its own, or any with Premier / President).
      let index = -1;
      for (let i = p.productionQueue.length - 1; i >= 0; i--) {
        if (p.productionQueue[i] === unitTypeId && mayCancelQueueItem(this.sim, this.localSeatId, p, i)) {
          index = i;
          break;
        }
      }
      if (index < 0) {
        if (p.productionQueue.includes(unitTypeId)) foreign = true;
        continue;
      }
      this.stopRepeatOnCancel(unitTypeId, producerId);
      if (this.issue({ type: 'CANCEL_QUEUE_ITEM', producerId, index, unitTypeId })) this.audio.unitCancelled();
      this.uiListener?.();
      return;
    }
    if (foreign) this.refuse(`Queued by another seat · ${this.heldByText(ROLE_PREMIER | ROLE_PRESIDENT)}`);
    else this.audio.invalidAction();
  }

  /** One-tap Deploy (Field Orders, no yard): select the nation's MCV, centre on it and deploy it. */
  /**
   * Field orders' Capture (polish loop 68): selects the own Engineer with the shortest walk to a neutral
   * Oil Derrick and sends it to capture (the right-click capture order: ATTACK on the tech building).
   */
  captureDerrick(): void {
    const engineers = this.ownCommandableUnits((e) => !!this.sim.getUnitDef(e)?.canCapture);
    if (!engineers.length) return this.notice('No Engineer to capture the Oil Derrick');
    const st = this.sim.state;
    // Polish loop 69: only the home derrick, as last seen (never one by another base, never a fog read).
    const me = this.sim.findPlayer(this.localNationId);
    const home = me ? homeDerrick(st.entities, me.spawn) : null;
    if (!home || this.derrickSeenOwner(home) !== NEUTRAL_OWNER_ID) return this.notice('The Oil Derrick near your base is not neutral');
    const pick = nearestDerrickByWalk(st.tiles, st.width, st.height, engineers, [home]);
    if (!pick) return this.notice('No Oil Derrick your Engineer can reach');
    if (!this.issue({ type: 'ATTACK', unitIds: [pick.engineer.id], targetId: pick.derrick.id })) return;
    const before = new Set(this.selection);
    this.selection.clear();
    this.selection.add(pick.engineer.id);
    this.cueSelection(before);
    const c = entityCenter(pick.derrick);
    this.markers.push({ tx: Math.floor(c.x / SUBTILES_PER_TILE), ty: Math.floor(c.y / SUBTILES_PER_TILE), color: '#38bdf8', bornMs: performance.now() });
    this.notice('Engineer sent to capture the Oil Derrick');
  }

  /** The owner of a tech building as the player last saw it: live when own / allied, else the fog memory (never seen = neutral). */
  private derrickSeenOwner(e: Readonly<Entity>): string {
    if (seesAsOwn(this.sim, this.localNationId, e.ownerId)) return e.ownerId;
    return this.memory.get(e.id)?.ownerId ?? NEUTRAL_OWNER_ID;
  }

  /** HudSnapshot.derrickOrder (polish loop 68/69). */
  private derrickRow(): DerrickOrder {
    const me = this.sim.findPlayer(this.localNationId);
    if (!me) return null;
    return derrickOrder(this.sim.state.entities, this.localNationId, (e) => !!this.sim.getUnitDef(e)?.canCapture, me.spawn, (e) => this.derrickSeenOwner(e));
  }

  deployMcvNow(): void {
    const mcv = ownEntities(this.sim, this.localNationId).find((e) => e.kind === 'unit' && e.hp > 0 && e.typeId === MCV_UNIT_ID && e.transportId === null);
    if (!mcv) {
      this.notice('No MCV left: build one at the War Factory');
      return;
    }
    this.selection.clear();
    this.selection.add(mcv.id);
    const at = { x: Math.floor(mcv.x / SUBTILES_PER_TILE), y: Math.floor(mcv.y / SUBTILES_PER_TILE) };
    // Playtest 10: the spare MCV (a yard already stands) deployed inside the base, or failed there with
    // 'No room'. A spare one drives to open ground by fresh ore; a last MCV deploys where it stands when it can.
    const me = this.sim.findPlayer(this.localNationId);
    const yardId = me?.techTree.structureIds.find((id) => me.techTree.structures[id].role === 'construction');
    const hasYard =
      !!yardId && ownEntities(this.sim, this.localNationId).some((e) => e.kind === 'structure' && e.hp > 0 && e.typeId === yardId);
    const canHere = !!yardId && mcv.order === 'idle' && this.deployFootprint(mcv) !== null;
    if (yardId && mcv.order === 'idle' && (hasYard || !canHere) && mayPlaceStructure(this.roles, me!.techTree.structures[yardId])) {
      const spot = mcvDeploySpot(this.sim, this.localNationId, yardId, at, mcv.id);
      const def = me!.techTree.structures[yardId];
      if (spot) {
        const dest = { x: spot.x + Math.floor((def.footprint.w - 1) / 2), y: spot.y + Math.floor((def.footprint.h - 1) / 2) };
        if (dest.x !== at.x || dest.y !== at.y) {
          if (this.issue({ type: 'MOVE', unitIds: [mcv.id], target: dest })) {
            this.driveDeploy = { id: mcv.id, sinceTick: this.sim.state.tick, moved: false };
            this.pendingDeployId = null;
            this.markers.push({ tx: dest.x, ty: dest.y, color: '#86efac', bornMs: performance.now() });
            this.centerOnTile(dest.x, dest.y);
            this.notice(
              !hasYard
                ? 'MCV driving to open ground: it deploys there'
                : spot.fresh
                  ? 'MCV driving to open ground by fresh ore: it deploys there'
                  : 'No fresh ore in reach: MCV driving to the nearest open ground, it deploys there',
            );
          }
          return;
        }
      }
    }
    this.centerOnTile(at.x, at.y);
    this.deploySelected();
  }

  /** The Construction Yard footprint an idle MCV can unpack into where it stands (centred first), else null. */
  private deployFootprint(u: Entity): TilePos | null {
    const me = this.sim.findPlayer(this.localNationId);
    const yardId = me?.techTree.structureIds.find((id) => me.techTree.structures[id].role === 'construction');
    if (!me || !yardId) return null;
    const def = me.techTree.structures[yardId];
    const ux = Math.floor(u.x / SUBTILES_PER_TILE);
    const uy = Math.floor(u.y / SUBTILES_PER_TILE);
    // Try the centred footprint first, then every other footprint that still covers the MCV.
    const candidates: TilePos[] = [{ x: ux - Math.floor((def.footprint.w - 1) / 2), y: uy - Math.floor((def.footprint.h - 1) / 2) }];
    for (let dy = 0; dy < def.footprint.h; dy++) for (let dx = 0; dx < def.footprint.w; dx++) candidates.push({ x: ux - dx, y: uy - dy });
    return candidates.find((c) => this.sim.canPlaceStructure(me.id, yardId, c)) ?? null;
  }

  /** Deploy an idle MCV where it stands; false when no footprint fits. */
  private tryDeployAt(u: Entity): boolean {
    const me = this.sim.findPlayer(this.localNationId);
    const yardId = me?.techTree.structureIds.find((id) => me.techTree.structures[id].role === 'construction');
    const pos = this.deployFootprint(u);
    if (!yardId || !pos) return false;
    this.issue({ type: 'BUILD_STRUCTURE', structureTypeId: yardId, position: pos });
    return true;
  }

  /** Deploy a selected MCV into the construction structure (3x3 around it); a moving one stops first. */
  deploySelected(): void {
    const me = this.sim.findPlayer(this.localNationId);
    if (!me) return;
    const yardId = me.techTree.structureIds.find((id) => me.techTree.structures[id].role === 'construction');
    if (!yardId) return;
    const def = me.techTree.structures[yardId];
    if (!mayPlaceStructure(this.roles, def) || !this.selectedOwnUnits().some((u) => u.typeId === MCV_UNIT_ID)) {
      const lockedMcv = this.selectedLockedUnits().find((u) => u.typeId === MCV_UNIT_ID);
      const need = lockedMcv ? unitDutyOf(this.sim, lockedMcv) : structureDuty(def);
      if (lockedMcv || this.selectedOwnUnits().some((u) => u.typeId === MCV_UNIT_ID)) this.refuse(this.heldByText(need));
      else this.notice('Select your MCV, then F to deploy');
      return;
    }
    // A moving MCV deploys once it has stopped (playtest 6: the Deploy button vanished while it moved,
    // and the deploy-or-surrender clock ran out). STOP now; afterStep deploys it when it is idle.
    const mcvs = this.selectedOwnUnits().filter((u) => u.typeId === MCV_UNIT_ID);
    if (!mcvs.some((u) => u.order === 'idle')) {
      const u = mcvs[0];
      if (this.issue({ type: 'STOP', unitIds: [u.id] })) {
        this.pendingDeployId = u.id;
        this.notice('MCV stopping to deploy…');
      }
      return;
    }
    for (const u of this.selectedOwnUnits()) {
      if (u.typeId !== MCV_UNIT_ID || u.order !== 'idle') continue;
      if (this.tryDeployAt(u)) return;
    }
    this.refuse('No room to deploy here: move the MCV to open ground');
  }

  // -------------------------------------------------------------------------
  // Minimap
  // -------------------------------------------------------------------------

  /** 'online' when the sim says so; otherwise why not (for the HUD message). */
  radarStatus(): RadarStatus {
    const me = this.sim.findPlayer(this.localNationId);
    if (!me) return 'no_radar';
    if (me.radarOnline) return 'online';
    const hasRadar = ownEntities(this.sim, me.id).some((e) => e.kind === 'structure' && e.complete && e.hp > 0 && !!this.sim.getStructureDef(e)?.providesRadar);
    return hasRadar ? 'low_power' : 'no_radar';
  }

  drawMinimap(canvas: HTMLCanvasElement): void {
    this.minimapCanvas = canvas;
    // Once the match is over (or a defeated nation watches on alone) the whole map shows
    // (viewVisibility), radar or not.
    if (!this.minimapOpen()) {
      renderMinimapOffline(canvas, this.sim.state, window.devicePixelRatio || 1);
      this.drawMinimapBases(canvas);
      this.drawMinimapNorth(canvas);
      this.drawMinimapRemnants(canvas);
      this.drawAlertRing(canvas);
      return;
    }
    const vis = this.viewVisibility();
    const { pilot } = this.views;
    this.memory.update(this.sim, vis);
    renderMinimap(
      canvas,
      this.sim,
      vis,
      this.localNationId,
      this.memory,
      this.colorOf,
      this.cam,
      window.devicePixelRatio || 1,
      pilot && { x: pilot.drive.x, y: pilot.drive.z, yaw: pilot.lookYaw },
    );
    drawMinimapCrossings(canvas, this.sim.state, this.cam, this.crossings, window.devicePixelRatio || 1);
    this.drawMinimapBases(canvas);
    this.drawMinimapNorth(canvas);
    this.drawMinimapRemnants(canvas);
    // Strike aimed (playtest 8): the enemy starts the fog hides, as on the offline minimap.
    for (const t of this.strikeIntel()) this.drawMinimapRing(canvas, t.x, t.y, performance.now(), '248,113,113');
    this.drawAlertRing(canvas);
  }

  /** Enemy nations still in the match (relation 'enemy'), by start location. */
  private enemyStarts(): TilePos[] {
    const out: TilePos[] = [];
    for (const p of this.sim.state.players) {
      if (p.id === this.localNationId || p.defeated) continue;
      if (relationOf(this.sim, this.localNationId, p.id) !== 'enemy') continue;
      out.push(p.spawn);
    }
    return out;
  }

  /**
   * The bases, large enough to find at a glance: the own yards in blue, and in red where each enemy started, which
   * everybody knows from the outset (Field orders name the way there).
   */
  private drawMinimapBases(canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const L = minimapLayout(this.sim.state, canvas.clientWidth || 256);
    const r = Math.max(5, Math.min(9, L.width / 60));
    const mark = (tx: number, ty: number, color: string) => {
      const at = minimapPoint(L, tx, ty, r);
      ctx.setTransform(dpr, 0, 0, dpr, at.x * dpr, at.y * dpr);
      ctx.beginPath();
      for (const [x, y] of [[0, -r], [r, 0], [0, r], [-r, 0]]) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.lineWidth = 4;
      ctx.strokeStyle = PLATE;
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillRect(-r * 0.3, -r * 0.3, r * 0.6, r * 0.6);
    };
    ctx.save();
    for (const e of this.sim.state.entities)
      if (e.hp > 0 && e.ownerId === this.localNationId && e.kind === 'structure' && this.sim.getStructureDef(e)?.role === 'construction') mark(e.x / SUBTILES_PER_TILE + e.tileW / 2, e.y / SUBTILES_PER_TILE + e.tileH / 2, RELATION_MARKS.self);
    for (const p of this.sim.state.players)
      if (p.id !== this.localNationId && !p.defeated && p.baseLostAtTick < 0 && relationOf(this.sim, this.localNationId, p.id) === 'enemy') mark(p.spawn.x + 0.5, p.spawn.y + 0.5, HOSTILE);
    ctx.restore();
  }

  /**
   * Compass direction from the local start to the nearest enemy start (compassName). Once every enemy left has lost its base (it surrenders soon), the direction points at
   * the nearest of their last units instead (playtest 5: "Enemy HQ is to the south" stayed up while
   * the stragglers razed the player's base); `remnants` says which.
   */
  /**
   * Where nation `owner`'s base really is (playtest 8 phone: ATTACK marched to an empty start tile and
   * the army idled there for 13 minutes while the base stood elsewhere): the centre of its living
   * Construction Yard nearest `from`, else of its living structure nearest `from`; null with none.
   */
  private enemyBaseTile(owner: PlayerId, from: TilePos): TilePos | null {
    let best: { t: TilePos; yard: boolean; d: number } | null = null;
    for (const e of this.sim.state.entities) {
      if (e.kind !== 'structure' || e.ownerId !== owner || e.hp <= 0) continue;
      const t = { x: Math.floor(e.x / SUBTILES_PER_TILE) + (e.tileW >> 1), y: Math.floor(e.y / SUBTILES_PER_TILE) + (e.tileH >> 1) };
      const yard = e.typeId === 'construction_yard';
      const d = (t.x - from.x) ** 2 + (t.y - from.y) ** 2;
      if (!best || (yard && !best.yard) || (yard === best.yard && d < best.d)) best = { t, yard, d };
    }
    return best?.t ?? null;
  }

  /** Hostile nations' standing buildings (tech buildings aside): the one-tap ATTACK's progress. */
  private enemyBuildingsLeft(): number {
    let n = 0;
    for (const e of this.sim.state.entities)
      if (e.kind === 'structure' && e.hp > 0 && !this.sim.isTechStructure(e) && e.ownerId !== this.localNationId && relationOf(this.sim, this.localNationId, e.ownerId) === 'enemy') n++;
    return n;
  }

  /** The middle tile of the hostile building nearest to `from` (tile units), or null. */
  private nearestEnemyBuilding(from: { x: number; y: number }): TilePos | null {
    let best: TilePos | null = null;
    let bestD = Infinity;
    for (const e of this.sim.state.entities) {
      if (e.kind !== 'structure' || e.hp <= 0 || this.sim.isTechStructure(e) || e.ownerId === this.localNationId) continue;
      if (relationOf(this.sim, this.localNationId, e.ownerId) !== 'enemy' || this.sim.findPlayer(e.ownerId)?.defeated) continue;
      const t = { x: Math.floor(e.x / SUBTILES_PER_TILE) + (e.tileW >> 1), y: Math.floor(e.y / SUBTILES_PER_TILE) + (e.tileH >> 1) };
      const d = (t.x + 0.5 - from.x) ** 2 + (t.y + 0.5 - from.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  /** Enemy buildings this nation has seen that still stand (fog memory), or null before any was seen. */
  private knownEnemyBuildings(): number | null {
    let n = 0;
    let seen = false;
    for (const m of this.memory.values()) {
      if (m.ownerId === NEUTRAL_OWNER_ID || relationOf(this.sim, this.localNationId, m.ownerId) !== 'enemy') continue;
      seen = true;
      n++;
    }
    return seen ? n : null;
  }

  private enemyDirection(): { dir: string | null; remnants: boolean; tile: TilePos | null; all: string[] } {
    const me = this.sim.findPlayer(this.localNationId);
    if (!me) return { dir: null, remnants: false, tile: null, all: [] };
    const based = new Set<PlayerId>();
    for (const p of this.sim.state.players) if (!p.defeated && p.baseLostAtTick < 0) based.add(p.id);
    let targets: TilePos[] = this.enemyStarts();
    const hq = this.sim.state.players.filter((p) => p.id !== this.localNationId && based.has(p.id) && relationOf(this.sim, this.localNationId, p.id) === 'enemy');
    let remnants = false;
    if (hq.length > 0) targets = hq.map((p) => this.enemyBaseTile(p.id, me.spawn) ?? p.spawn);
    else {
      const units = this.remnants(performance.now()).units;
      if (units.length > 0) {
        remnants = true;
        targets = units.map((u) => ({ x: Math.floor(u.x / SUBTILES_PER_TILE), y: Math.floor(u.y / SUBTILES_PER_TILE) }));
      }
    }
    const placed: { name: string; d: number; t: TilePos }[] = [];
    for (const t of targets) {
      const dx = t.x - me.spawn.x;
      const dy = t.y - me.spawn.y;
      const d = dx * dx + dy * dy;
      if (d > 0) placed.push({ name: compassName(dx, dy), d, t });
    }
    placed.sort((a, b) => a.d - b.d);
    const best = placed[0];
    if (!best) {
      // Remnants on top of our own start: send the army there.
      const here = remnants && targets.length ? targets[0] : null;
      return { dir: remnants ? 'near your base' : null, remnants, tile: here, all: [] };
    }
    // Every enemy HQ's direction, nearest first (playtest 9: a 3-nation match said 'Enemy HQ: south').
    const all = remnants ? [] : [...new Set(placed.map((p) => p.name))];
    return { dir: best.name, remnants, tile: { x: best.t.x, y: best.t.y }, all };
  }

  /** Pulsing red ring on the minimap at the latest attacked spot, for ALERT_RING_MS; map pings in amber. Display only. */
  private drawAlertRing(canvas: HTMLCanvasElement): void {
    const now = performance.now();
    for (const p of this.livePings(now)) this.drawMinimapRing(canvas, p.x, p.y, now - p.receivedAt, '242,181,68');
    const event = currentMapEvent(this.sim);
    if (event) this.drawMinimapRing(canvas, event.x, event.y, now, EVENT_RGB);
    const a = this.latestPlacedAlert(ATTACK_ALERT_KINDS);
    if (!a) return;
    const age = now - a.atMs;
    if (age > ALERT_RING_MS) return;
    this.drawMinimapRing(canvas, a.tileX!, a.tileY!, age, '248,113,113');
  }

  /** The map lies on its corner, so north is up and to the right: an arrow in the empty corner there says so. */
  private drawMinimapNorth(canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, canvas.width - 14 * dpr, 12 * dpr);
    ctx.fillStyle = ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-16, 8);
    ctx.lineTo(4, -2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(10, -5);
    ctx.lineTo(4.5, 2);
    ctx.lineTo(1, -5);
    ctx.fill();
    setFont(ctx, 'label', 16);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', 5, 12);
    ctx.restore();
  }

  private drawMinimapRing(canvas: HTMLCanvasElement, tileX: number, tileY: number, age: number, rgb: string): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const L = minimapLayout(this.sim.state, canvas.clientWidth || 256);
    const at = minimapPoint(L, tileX + 0.5, tileY + 0.5, 5);
    const phase = (age % 1000) / 1000;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = `rgba(${rgb},${(1 - phase) * 0.9 + 0.1})`;
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    ctx.arc(at.x * dpr, at.y * dpr, (5 + phase * Math.max(9, L.width / 30)) * dpr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Nations that have lost every own structure (Simulation baseLostAtTick: they surrender at
   * Simulation.surrenderAt, later while an MCV is left). Enemy remnant units are marked through fog (client-only); the
   * local nation's own countdown is listed too, so the player knows the clock is running.
   */
  private remnants(now: number): NonNullable<GameController['remnantCache']> {
    const st = this.sim.state;
    const c = this.remnantCache;
    if (c && (c.tick === st.tick || now - c.atMs < REMNANT_REFRESH_MS)) return c;
    const out: NonNullable<GameController['remnantCache']> = { atMs: now, tick: st.tick, nations: [], units: [] };
    this.remnantCache = out;
    if (st.phase !== 'running') return out;
    const hz = this.config.tickRateHz > 0 ? this.config.tickRateHz : 20;
    const hunted = new Map<PlayerId, { id: PlayerId; units: number; surrenderInS: number; self: boolean; hasMcv: boolean }>();
    for (const p of st.players) {
      if (p.defeated || p.baseLostAtTick < 0) continue;
      const self = p.id === this.localNationId;
      if (!self && relationOf(this.sim, this.localNationId, p.id) !== 'enemy') continue;
      // An MCV left: the longer deploy-or-surrender clock (Simulation.surrenderAt, SIM_VERSION 33).
      const at = this.sim.surrenderAt(p);
      const surrenderInS = Math.max(0, Math.ceil((at.tick - st.tick) / hz));
      hunted.set(p.id, { id: p.id, units: 0, surrenderInS, self, hasMcv: at.hasMcv });
    }
    if (!hunted.size) return out;
    for (const e of st.entities) {
      // Only the units that keep the nation alive (armed units: Simulation.isKeyEntity).
      if (e.hp <= 0 || e.kind !== 'unit' || e.transportId !== null || !this.sim.isKeyEntity(e)) continue;
      const n = hunted.get(e.ownerId);
      if (n === undefined) continue;
      n.units++;
      if (!n.self) out.units.push({ x: e.x, y: e.y, up: flightUp(e) });
    }
    for (const n of hunted.values()) if (n.units > 0) out.nations.push(n);
    return out;
  }

  /** Pulsing red markers on the battlefield at the last units of nations with no buildings left. */
  private drawRemnants(ctx: CanvasRenderingContext2D, now: number): void {
    const { units } = this.remnants(now);
    if (!units.length) return;
    const phase = (now % 1200) / 1200;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.strokeStyle = `rgba(248,113,113,${(1 - phase) * 0.8 + 0.2})`;
    ctx.lineWidth = 2;
    for (const u of units) {
      const c = gridToScreen(this.cam, u.x / SUBTILES_PER_TILE, u.y / SUBTILES_PER_TILE);
      if (!this.cam.projection) c.y -= flatUp(u.up) * this.cam.zoom;
      if (c.x < -40 || c.y < -40 || c.x > this.cam.viewW + 40 || c.y > this.cam.viewH + 40) continue;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, (8 + phase * 14) * this.cam.zoom, (4 + phase * 7) * this.cam.zoom, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** The same markers on the minimap (drawn even with the radar offline: there is nowhere else to look). */
  private drawMinimapRemnants(canvas: HTMLCanvasElement): void {
    const now = performance.now();
    for (const u of this.remnants(now).units) {
      this.drawMinimapRing(canvas, Math.floor(u.x / SUBTILES_PER_TILE), Math.floor(u.y / SUBTILES_PER_TILE), now, '248,113,113');
    }
  }

  /** The place an operation's goal asks for, marked like a map ping (offline). */
  private goalPing: MapPingEntry | null = null;
  showGoalSite({ x, y }: TilePos, name: string): void {
    this.goalPing = { type: 'MAP_PING', x, y, name, fromId: this.localSeatId, person: this.localSeatId, channel: 'all', serverTime: 0, receivedAt: performance.now() };
    this.centerOnTile(x + 0.5, y + 0.5);
  }

  /**
   * An operation's one-tap order to take a building it must hold: the Engineer goes in where one is needed (trained
   * first if there is none), and the army goes along, all but the guards beside a building already held.
   */
  takeGoalSite(site: Readonly<Entity>): void {
    const { sim } = this;
    const near = (e: Readonly<Entity>, to: Readonly<Entity>) => Math.hypot(e.x - to.x, e.y - to.y) <= GOAL_GUARD_TILES * SUBTILES_PER_TILE;
    const held = sim.state.entities.filter((e) => e.typeId === site.typeId && e.hp > 0 && sim.isAllied(e.ownerId, this.localNationId));
    const army = this.ownCommandableUnits((e) => this.isCombatUnit(e) && e.layer !== 'air' && !e.naval && !held.some((h) => near(e, h)));
    const at = { x: Math.max(0, Math.floor(site.x / SUBTILES_PER_TILE) - 1), y: Math.floor(site.y / SUBTILES_PER_TILE) };
    const name = sim.getStructureDef(site)?.name ?? 'building';
    if (sim.isEngineerCapturable(site)) {
      const [engineer] = this.ownCommandableUnits((e) => !!sim.getUnitDef(e)?.canCapture);
      if (!engineer) {
        this.notice(`Only an Engineer can take the ${name}: train one at the Barracks`);
        if (!ownEntities(sim, this.localNationId).some((e) => e.productionQueue.includes('engineer'))) this.queueUnitSpread('engineer', 1);
        return;
      }
      if (!this.issue({ type: 'ATTACK', unitIds: [engineer.id], targetId: site.id })) return;
    } else if (!army.length) return this.notice('No free unit to send: train some first');
    if (army.length) this.issue({ type: 'MOVE', unitIds: army.slice(0, MAX_UNITS_PER_COMMAND).map((e) => e.id), target: at, attackMove: true });
    this.markers.push({ tx: at.x, ty: at.y, color: ATTACK_MOVE_COLOR, bornMs: performance.now() });
    this.notice(`Sent to take the ${name}: ${[sim.isEngineerCapturable(site) ? 'an Engineer' : null, army.length ? `${army.length} unit${army.length === 1 ? '' : 's'}` : null].filter(Boolean).join(' and ')}`);
  }

  /** Map pings received in the last PING_TTL_MS (never sim state). */
  private livePings(now: number): MapPingEntry[] {
    const { goalPing } = this;
    if (this.offline) return goalPing && now - goalPing.receivedAt < PING_TTL_MS ? [goalPing] : [];
    return getRelay()
      .getSnapshot()
      .pings.filter((p) => now - p.receivedAt < PING_TTL_MS);
  }

  /** The latest map ping received this match (Space can jump there; online only). */
  private latestPing(): MapPingEntry | null {
    const ping = this.offline ? this.goalPing : getRelay().getSnapshot().pings.at(-1);
    return ping && performance.now() - ping.receivedAt < SPACE_AGE_MS ? ping : null;
  }

  private readonly markPlate = new MarkPlate();
  private readonly reachLabel = new ReachLabel();
  /** How far the armed weapon goes from where it stands: one line round all of its launchers. */
  private drawReach(ctx: CanvasRenderingContext2D): void {
    this.drawRoutes(ctx);
    const step = this.crisis?.nextPlace;
    const now = performance.now();
    const map = this.views.warMap ? this.crisis?.now() : null;
    const { mouse } = this;
    const pointed = map && mouse.inside && !mouse.overHud && !this.touchInput ? (this.views.battle?.markOnGlobe(mouse.x, mouse.y) ?? null) : null;
    const plate = !!map && this.markPlate.draw(ctx, this.dpr, this.cam, map, pointed, this.hudBoxes.at(now), now);
    // What is written on the war map, its marks and the panels.
    const taken = [...(map ? (this.views.battle?.writtenOnGlobe ?? []) : []), ...this.hudBoxes.at(now).flatMap((b) => [b.x0, b.y0, b.x1, b.y1])];
    const named = step && this.finishTick === null ? drawStepMark(ctx, this.dpr, this.cam, step, this.hudBoxes.at(now), plate, taken) : null;
    const c = this.crisis?.armedCard ? this.crisis.now() : null;
    const lines = c?.weapon ? reachLines(c, c.weapon) : [];
    if (!lines.length) return;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const line of lines)
      line.forEach((p, i) => {
        const at = gridToScreen(this.cam, p.x, p.y);
        if (i) ctx.lineTo(at.x, at.y);
        else ctx.moveTo(at.x, at.y);
      });
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.strokeStyle = CTA;
    ctx.lineWidth = 2;
    ctx.stroke();
    // Its name, once, where the line is well inside what no panel covers.
    const free = clearRect(this.cam);
    const spots = lines.flat().map((p) => gridToScreen(this.cam, p.x, p.y)).filter((p) => p.x > free.x0 && p.x < free.x1 && p.y > free.y0 && p.y < free.y1);
    this.reachLabel.draw(ctx, spots, { w: this.cam.viewW, h: this.cam.viewH }, named ? [...taken, named.x0, named.y0, named.x1, named.y1] : taken, now);
    ctx.restore();
  }

  /** Where the troops go that this person sent, a dashed line with its end marked; and the mark of the row under the pointer. */
  private drawRoutes(ctx: CanvasRenderingContext2D): void {
    const routes = this.crisis?.routes ?? [];
    const lit = this.crisis?.litPlace ?? null;
    if (!routes.length && !lit) return;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    for (const { from, to } of routes) {
      const [a, b] = [gridToScreen(this.cam, from.x + 0.5, from.y + 0.5), gridToScreen(this.cam, to.x + 0.5, to.y + 0.5)];
      for (const [width, color] of [[4.5, 'rgba(0,0,0,0.55)'], [2, READY]] as const) {
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        strokeDashed(ctx, this.cam, [[a, b]], [9, 6]);
        ctx.beginPath();
        ctx.arc(b.x, b.y, 7, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (lit) {
      const at = gridToScreen(this.cam, lit.x + 0.5, lit.y + 0.5);
      for (const [width, color] of [[6, 'rgba(0,0,0,0.6)'], [3, CTA]] as const) {
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.arc(at.x, at.y, 20, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Pulsing amber markers with the sender's name on the battlefield for live map pings; an edge arrow when off-screen. */
  private drawPings(ctx: CanvasRenderingContext2D, now: number, taken: Box[]): void {
    const pings = this.livePings(now);
    if (!pings.length) return;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    for (const p of pings) {
      const age = now - p.receivedAt;
      const c = gridToScreen(this.cam, p.x + 0.5, p.y + 0.5);
      const phase = (age % 1000) / 1000;
      const fade = Math.max(0, 1 - age / PING_TTL_MS);
      const edge = pingEdgeArrow(c.x, c.y, this.cam.viewW, this.cam.viewH, 28, clearRect(this.cam));
      if (edge) {
        // Off-screen (playtest 10): an amber arrow on the edge pointing at it, with the sender's name.
        const tip = signAt(this.cam, edge.x, edge.y, 12, taken);
        ctx.save();
        ctx.translate(tip.x, tip.y);
        ctx.rotate(edge.angle);
        ctx.fillStyle = `rgba(242,181,68,${(0.55 + 0.45 * (1 - phase)) * fade})`;
        ctx.strokeStyle = `rgba(0,0,0,${0.7 * fade})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(12, 0);
        ctx.lineTo(-8, -9);
        ctx.lineTo(-8, 9);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        ctx.globalAlpha = fade;
        mapWord(ctx, this.cam, `${pingName(p)} · Space`, tip.x - Math.cos(edge.angle) * 26, tip.y - Math.sin(edge.angle) * 22 + 5, CTA, taken, Infinity);
        ctx.globalAlpha = 1;
        continue;
      }
      ctx.strokeStyle = `rgba(242,181,68,${((1 - phase) * 0.8 + 0.2) * fade})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, (10 + phase * 22) * this.cam.zoom, (5 + phase * 11) * this.cam.zoom, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = fade;
      mapWord(ctx, this.cam, pingName(p), c.x, c.y - 14, CTA, taken);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  private minimapTile(mx: number, my: number, cssW: number): TilePos {
    const at = minimapGrid(minimapLayout(this.sim.state, cssW), mx, my);
    return { x: Math.floor(at.x), y: Math.floor(at.y) };
  }

  /** Alt+click on the minimap: a map ping at that point (online only). */
  minimapPing(mx: number, my: number, cssW: number): void {
    if (this.offline) return;
    const t = this.minimapTile(mx, my, cssW);
    if (this.inMap(t)) this.sendPing(t.x, t.y);
  }

  /**
   * Right-click on the minimap: what it is on the ground, a plain move of the selected units (Shift queues; an armed
   * attack-move is used, and by touch an armed selection attack-moves). Radar offline: no order, but a hint says why (as for minimap navigation).
   */
  minimapCommand(mx: number, my: number, cssW: number, shift: boolean): void {
    if (!this.minimapOpen()) return this.radarOfflineRefusal();
    const units = this.selectedOwnUnits();
    if (!units.length) {
      const locked = this.selectedLockedUnits();
      if (locked.length) this.refuse(this.heldByText(unitDutyOf(this.sim, locked[0])));
      return;
    }
    const t = this.minimapTile(mx, my, cssW);
    if (!this.inMap(t)) return;
    // An armed MOVE (retreat) wins: a plain move, and it is used up like a click on the ground.
    const plain = this.plainMoveArmed;
    const attackMove = !plain && (this.attackMoveArmed || (this.touchInput && this.armedSelection()));
    this.attackMoveArmed = false;
    this.plainMoveArmed = false;
    if (plain) {
      this.noteRetreat();
      this.uiListener?.();
    }
    const sent = this.issue({
      type: 'MOVE',
      unitIds: units.slice(0, MAX_UNITS_PER_COMMAND).map((u) => u.id),
      target: { x: t.x, y: t.y },
      ...(shift ? { queue: true } : {}),
      ...(attackMove ? { attackMove: true } : {}),
    });
    if (sent && !plain && !attackMove && this.simpleControls && this.armedSelection()) this.noteRetreat('Moving without a fight · G, then click the map: fight on the way');
    if (sent) this.markers.push({ tx: t.x, ty: t.y, color: attackMove ? ATTACK_MOVE_COLOR : '#86efac', bornMs: performance.now() });
  }

  /** A minimap click with the radar offline: the HUD says why instead of nothing happening. */
  private radarOfflineRefusal(): void {
    this.refuse(this.radarStatus() === 'low_power' ? 'Radar offline: low power. Build Power Plants to use the minimap' : 'The minimap needs a Radar Dome: build one to use it');
    this.uiListener?.();
  }

  /** In-game comms (chat strip) are available: online matches only. */
  get commsAvailable(): boolean {
    return !this.offline;
  }

  /**
   * Centre the camera on a minimap point (CSS px inside a minimap of the given CSS width). With
   * attack-move (G) or MOVE (retreat) armed and own units selected, the click is the destination instead
   * (playtest 4 batch 2: it only moved the camera and left G armed). Returns true when it gave the
   * order, so the minimap does not start a camera drag.
   */
  minimapJump(mx: number, my: number, cssW: number, shift = false): boolean {
    // Radar offline: no minimap navigation. Say why, and return true so no camera drag starts.
    if (!this.minimapOpen()) {
      this.radarOfflineRefusal();
      return true;
    }
    if ((this.attackMoveArmed || this.plainMoveArmed) && this.selectedOwnUnits().length > 0) {
      this.minimapCommand(mx, my, cssW, shift);
      this.uiListener?.();
      return true;
    }
    const L = minimapLayout(this.sim.state, cssW);
    this.jumpCamera(mx / L.k + L.minX, my / L.k + L.minY);
    // Redraw now so the viewport box tracks the pointer instead of waiting for the 250 ms HUD tick.
    if (this.minimapCanvas?.isConnected) this.drawMinimap(this.minimapCanvas);
    return false;
  }

  // -------------------------------------------------------------------------
  // HUD snapshot (polled every 250 ms)
  // -------------------------------------------------------------------------

  /** performance.now() when the skirmish was paused (alert chips hold while paused), else null. */
  private alertsPausedAt: number | null = null;

  private hudAlerts(): HudSnapshot['alerts'] {
    const wall = performance.now();
    if (this.pausedNow) this.alertsPausedAt ??= wall;
    else if (this.alertsPausedAt !== null) {
      this.audio.resumeAlerts(this.alertsPausedAt, wall);
      this.alertsPausedAt = null;
    }
    const now = this.alertsPausedAt ?? wall;
    const rank = (t: AlertTone) => (t === 'danger' ? 0 : t === 'warn' ? 1 : 2);
    // Danger first when the ticker is full (a burst of "unit ready" never hides "Base under attack"),
    // then newest first.
    const coarse = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const touch = this.touchInput || coarse;
    const shown = this.audio.alerts.filter((a) => !this.eventGone(a) && alertShown({ ...a, placed: a.tileX !== null && a.tileY !== null }, now, touch));
    const list = mergeCombatAlerts(tellBothSides(collapseAlerts(this.crisis ? withoutLosses(shown) : shown, alertPluralText), this.audio.razedLately(now)))
      .sort((a, b) => rank(a.tone) - rank(b.tone) || b.atMs - a.atMs)
      .slice(0, HUD_ALERTS)
      .sort((a, b) => b.atMs - a.atMs)
      .map((a) => ({ id: a.id, key: a.key, text: a.text, tone: a.tone, placed: a.tileX !== null && a.tileY !== null, here: a.tileX !== null && a.tileY !== null && this.looksAt(a.tileX, a.tileY) }));
    return stackAlerts(list);
  }

  /** From above, this tile is on the screen and under none of the rows of the HUD. */
  private looksAt(x: number, y: number): boolean {
    if (!this.views.commanding) return false;
    const { x0, y0, x1, y1 } = clearRect(this.cam);
    const p = gridToScreen(this.cam, x + 0.5, y + 0.5);
    return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
  }

  buildHudSnapshot(): HudSnapshot {
    const sim = this.sim;
    const st = sim.state;
    const relaySnap = this.offline
      ? { waiting: null, desyncTick: null, status: 'open' as RelayStatus, lastError: null, endedAway: null as string | null, parked: [] as { id: PlayerId; untilMs: number }[], regroupWaiting: null as { name: string; matchId: string | null } | null }
      : getRelay().getSnapshot();
    // Only errors about the link itself shape the connection-lost card (polish loop 38: a stale chat
    // RATE_LIMITED hid Reconnect and claimed the battle went on without this player).
    const connectionErr = relaySnap.lastError && CONNECTION_ERROR_CODES.has(relaySnap.lastError.code) ? relaySnap.lastError : null;
    // Online: once the local sim has finished, a dropped link only needs a plain reconnect (no REJOIN).
    if (!this.offline && st.phase === 'finished' && !this.finishReported) {
      this.finishReported = true;
      getRelay().markFinished(this.config.matchId);
    }
    const me = sim.findPlayer(this.localNationId);
    const nameOf = (id: PlayerId) =>
      id === NEUTRAL_OWNER_ID ? 'Neutral' : this.nationName(id);
    const seatName = (id: PlayerId) => {
      const nation = nationOfSeat(this.config, id);
      return nation === this.localNationId ? (sim.findSeat(id)?.name ?? nameOf(nation)) : nameOf(nation);
    };
    // In a World Crisis a country has eight people: it is a person who is waited for, not Iran.
    const whoIs = (id: PlayerId) => {
      const post = this.crisis?.postOf(id)?.post;
      const name = this.crisis && sim.findSeat(id)?.name;
      return name ? (post ? `${name} (${post})` : name) : seatName(id);
    };
    const waitingFor: string[] = [
      ...new Set(
        (relaySnap.waiting?.waitingFor ?? [])
          .filter((id) => id !== this.localSeatId)
          .map(whoIs),
      ),
    ];
    const slowSeat = tellsSlowLine(this.artReady ? performance.now() - (this.shownSinceMs ?? 0) : null, this.sim.tick / TICK_RATE_HZ) ? this.loop.slowSeat : null;
    if (slowSeat !== this.slowSince?.seat) this.slowSince = slowSeat === null ? null : { seat: slowSeat, ms: performance.now() };
    // Count down only for waited-on seats the relay holds in their disconnect grace (WAITING.away):
    // a seat that is connected but slow is not on a timer, so no countdown is promised for it.
    const waitingMsg = relaySnap.waiting;
    if (!waitingMsg) this.waitingSeen = null;
    else if (this.waitingSeen?.msg !== waitingMsg) this.waitingSeen = { msg: waitingMsg, atMs: performance.now() };
    const awayLeftMs = (waitingMsg?.away ?? []).filter((a) => a.id !== this.localSeatId).map((a) => a.graceMsLeft);
    const waitingGraceS =
      waitingFor.length > 0 && awayLeftMs.length > 0 && this.waitingSeen
        ? Math.max(0, Math.ceil((Math.min(...awayLeftMs) - (performance.now() - this.waitingSeen.atMs)) / 1000))
        : null;
    // The stall timer applies to waited-on seats that are connected (not in their grace) but silent.
    const awayIds = new Set((waitingMsg?.away ?? []).map((a) => a.id));
    // A seat that reconnected and still replays the match is busy, not silent: no stall countdown.
    const catchingIds = new Set(waitingMsg?.catchingUp ?? []);
    const silentWaited = (waitingMsg?.waitingFor ?? []).some((id) => id !== this.localSeatId && !awayIds.has(id) && !catchingIds.has(id));
    const waitingCatchingUp =
      waitingFor.length > 0 &&
      (waitingMsg?.waitingFor ?? []).filter((id) => id !== this.localSeatId).every((id) => catchingIds.has(id));
    const hz = this.config.tickRateHz > 0 ? this.config.tickRateHz : 20;
    const waitingSelfCatchingUp =
      !!waitingMsg &&
      ((waitingMsg.waitingFor.includes(this.localSeatId) && catchingIds.has(this.localSeatId)) || waitingMsg.tick - sim.tick > hz);
    const waitingStallS =
      waitingFor.length > 0 && silentWaited && typeof waitingMsg?.stallMsLeft === 'number' && this.waitingSeen
        ? Math.max(0, Math.ceil((waitingMsg.stallMsLeft - (performance.now() - this.waitingSeen.atMs)) / 1000))
        : null;
    const parkedSeats =
      st.phase === 'running'
        ? relaySnap.parked
            .filter((x) => x.id !== this.localSeatId)
            .map((x) => {
              const nation = nationOfSeat(this.config, x.id);
              // In a crisis a person leaves a chair, not a nation: his own name, on either side.
              const name = (this.crisis && sim.findSeat(x.id)?.name) || seatName(x.id);
              // A seat with a squadmate still in the fight leaves its nation playing on. Only seats still in
              // play count (polish loop 56): a squadmate who already left (SEAT_LEFT) is no one fighting on.
              const forfeits = parkedSeatForfeits(st.seats, st.players, nation, x.id, relaySnap.parked.map((q) => q.id));
              return { name, secondsLeft: Math.max(0, Math.ceil((x.untilMs - Date.now()) / 1000)), forfeits, ...this.crisis?.postOf(x.id) };
            })
        : [];
    const waitingElapsedS = this.stallVisible && this.stalledSinceMs !== null ? Math.floor((performance.now() - this.stalledSinceMs) / 1000) : null;
    // Role gating: read live from sim.state.seats on this pass; only derived booleans/strings leave.
    const roles = this.roles;
    // Once the match is over or this nation is defeated, no seat holds anything: the tiles take the
    // plain locked look with their reason (playtest 5: a defeated player's tiles kept the bright
    // "held by" style with hotkey initials, as if they could still be used).
    const outOfPlay = st.phase !== 'running' || !!me?.defeated;
    const gate = (permitted: boolean, mask: RoleMask) => ({ permitted, heldBy: permitted || outOfPlay ? null : this.heldByText(mask) });

    const construction = me ? sim.getConstructionInfo(me.id) : [];
    /** What each own building brings when sold, by type. */
    const ownedByType = new Map<string, number[]>();
    if (me)
      for (const e of st.entities)
        if (e.ownerId === me.id && e.kind === 'structure' && e.complete && e.hp > 0) ownedByType.set(e.typeId, [...(ownedByType.get(e.typeId) ?? []), sim.sellValue(e)]);
    // After the result nothing can be built (the world keeps running behind the results card).
    const over = st.phase === 'finished';
    const outReason = over ? 'Battle over' : me?.defeated ? 'Defeated' : null;
    const structures: HudStructureButton[] = me
      ? sim.getBuildableStructures(me.id).map(({ def, available, reason }) => {
          let best: number | null = null;
          let count = 0;
          for (const c of construction) {
            if (c.typeId !== def.id) continue;
            count++;
            const f = c.total > 0 ? c.progress / c.total : 1;
            best = best === null ? f : Math.max(best, f);
          }
          return {
            id: def.id,
            name: def.name,
            description: def.description,
            cost: def.cost,
            available: available && !outReason,
            reason: outReason ?? reason,
            buildSeconds: Math.ceil(def.buildTimeTicks / hz),
            unlocks: [
              ...Object.values(me.techTree.structures).filter((x) => x.buildable && x.prerequisites.includes(def.id)),
              ...Object.values(me.techTree.units).filter((x) => x.producedBy === def.id || x.prerequisites.includes(def.id)),
            ].map((x) => x.name),
            footprint: `${def.footprint.w}x${def.footprint.h}`,
            power: def.power,
            defence: defenceLine(def),
            constructing: best,
            constructingCount: count,
            owned: ownedByType.get(def.id)?.length ?? 0,
            refunds: (ownedByType.get(def.id) ?? []).sort((a, b) => b - a),
            ...gate(mayPlaceStructure(roles, def), structureDuty(def)),
          };
        }).sort(byBuildOrder)
      : [];

    const queues = me ? sim.getProductionQueues(me.id) : [];
    const groups = new Map<string, HudUnitGroup>();
    if (me) {
      for (const { def, available, reason, producerId } of sim.getBuildableUnits(me.id)) {
        let queued = 0;
        let cancellable = 0;
        let progress: number | null = null;
        let waitingForFunds = false;
        for (const q of queues) {
          const producer = sim.getEntity(q.producerId);
          q.queue.forEach((u, i) => {
            if (u !== def.id) return;
            queued++;
            if (producer && mayCancelQueueItem(sim, this.localSeatId, producer, i)) cancellable++;
          });
          if (q.queue[0] === def.id) {
            const f = q.total > 0 ? q.progress / q.total : 0;
            progress = progress === null ? f : Math.max(progress, f);
            if (q.waitingForFunds) waitingForFunds = true;
          }
        }
        // A press counts at once; the order itself runs a few ticks later.
        queued = Math.max(0, queued + this.onTheWay.more(def.id));
        cancellable = Math.max(0, cancellable - this.onTheWay.cancels(def.id));
        let g = groups.get(def.producedBy);
        if (!g) {
          g = {
            producerType: def.producedBy,
            producerName: me.techTree.structures[def.producedBy]?.name ?? def.producedBy,
            // Finished producers only (playtest 10: a War Factory at 58% read 'x1' while every unit stayed locked).
            producerCount: ownedByType.get(def.producedBy)?.length ?? 0,
            units: [],
          };
          groups.set(def.producedBy, g);
        }
        g.units.push({
          id: def.id,
          name: def.name,
          icon: iconOf(def),
          own: ownCard(def),
          description: def.description,
          matchup: def.weapon ? matchupWords(def.weapon, !!def.native) : null,
          warhead: def.weapon ? actsLike(def.weapon) : null,
          infantry: def.category === 'infantry',
          harvester: this.harvesterTypeIds(me).has(def.id),
          cost: def.cost,
          buildSeconds: Math.ceil(def.buildTimeTicks / hz),
          limit: def.mostOwned ? sim.unitLimit(this.localNationId, def.id) : null,
          strength: strengthOf(def),
          available: available && !outReason,
          reason: outReason ?? reason,
          producerId,
          exclusive: def.exclusive,
          queued,
          progress,
          waitingForFunds,
          repeat: this.repeatTypes.has(def.id),
          repeatSavingFor: this.repeatTypes.has(def.id) ? this.repeatSavingFor : null,
          cancellable,
          ...gate(mayQueueUnit(roles, def), unitDuty(def)),
        });
      }
    }

    const sel = [...this.selection].map((id) => sim.getEntity(id)).filter((e): e is Entity => !!e);
    const own = sel.filter((e) => this.canCommand(e));
    let label = '';
    let condition: HudSnapshot['selection']['condition'] = null;
    let buildPct: number | null = null;
    let hint: string | null = null;
    let rank = 0;
    let rankName: string | null = null;
    let kills = 0;
    let canRally = false;
    let rallySet = false;
    if (sel.length === 1) {
      const e = sel[0];
      if (e.kind === 'unit') {
        rank = e.rank;
        kills = e.kills;
        rankName = VETERANCY_RANKS[e.rank]?.name ?? null;
        if (e.rank > 0) hint = `${rankName}: ${describeRank(e.rank)}`;
        if (this.canCommand(e)) hint = teamHint(sim, e, this.byTouch ? 'tap' : this.simpleControls ? 'click' : 'right-click') ?? hint;
      }
      const def = e.kind === 'unit' ? sim.getUnitDef(e) : sim.getStructureDef(e);
      if (sim.isTechStructure(e)) hint = def?.description ?? null;
      if (e.kind === 'structure') {
        const line = defenceLine(sim.getStructureDef(e));
        if (line) hint = `${line} · fires on its own${e.ownerId === this.localNationId && me?.lowPower ? ' · LOW POWER: half rate' : ''}`;
      }
      canRally = e.kind === 'structure' && e.ownerId === this.localNationId && e.complete && !!sim.getStructureDef(e)?.productionQueue && (roles & this.duty.rally) !== 0;
      rallySet = canRally && this.seatRally(e) !== null;
      const rallyName = this.setsMiningRally() ? 'mining rally point' : 'rally point';
      if (canRally)
        hint = `${this.byTouch ? 'Tap' : this.simpleControls ? 'Click' : 'Right-click'} the ground to ${rallySet ? 'move its' : 'set a'} ${rallyName}`;
      if (!this.crisis && e.ownerId === this.localNationId && e.kind === 'structure' && e.complete && sim.getStructureDef(e)?.role === 'construction' && structures.some((x) => x.permitted)) hint = 'Pick what to build from the cards';
      const cap = e.kind === 'unit' ? sim.getUnitDef(e)?.transportCapacity : undefined;
      if (cap) hint = `${sim.passengersOf(e.id).length}/${cap} aboard · ${this.byTouch ? 'tap it with land units selected to board' : 'right-click it with land units to board, U to unload at the shore'}`;
      const owner = e.ownerId === this.localNationId ? '' : ` (${nameOf(e.ownerId)})`;
      label = `${(e.kind === 'structure' ? structureName(sim, e) : def?.name) ?? e.typeId}${owner}`;
      const frac = e.maxHp > 0 ? e.hp / e.maxHp : 0;
      condition = hpCondition(frac);
      if (e.kind === 'structure' && !e.complete) {
        condition = 'building';
        buildPct = e.buildTimeTicks > 0 ? Math.min(99, Math.floor((e.constructionProgress * 100) / e.buildTimeTicks)) : 0;
      }
    } else if (sel.length > 1) {
      // A group: what is in it (top 3 types by count, then name: a stable UI order) and its overall
      // condition (polish loop 34: '4 units selected' hid a stray harvester and a worn-down army).
      const group = own.length > 0 ? own : sel;
      const counts = new Map<string, number>();
      let hp = 0;
      let maxHp = 0;
      for (const e of group) {
        const name = (e.kind === 'unit' ? sim.getUnitDef(e)?.name : structureName(sim, e)) ?? e.typeId;
        counts.set(name, (counts.get(name) ?? 0) + 1);
        hp += Math.max(0, e.hp);
        maxHp += e.maxHp;
      }
      const ranked = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      const shown = ranked.slice(0, 3);
      const more = ranked.slice(3).reduce((n, [, c]) => n + c, 0);
      label = shown.map(([name, c]) => `${c} ${pluralUnit(name, c)}`).join(' · ') + (more > 0 ? ` · +${more} more` : '');
      if (group.length < sel.length) label += ` · +${sel.length - group.length} other`;
      const frac = maxHp > 0 ? hp / maxHp : 0;
      condition = hpCondition(frac);
    }

    const country = me?.techTree.country;
    const sw = me?.techTree.superweapon;
    const swBuilt =
      !!me &&
      !!sw &&
      st.entities.some((e) => e.ownerId === me.id && e.kind === 'structure' && e.complete && e.typeId === sw.requiresStructure);

    const tickHz = this.config.tickRateHz > 0 ? this.config.tickRateHz : 20;
    const powers: HudPower[] = [];
    const powerGate = gate((roles & this.duty.power) !== 0, this.duty.power);
    if (me) {
      const structName = (id: string) => me.techTree.structures[id]?.name ?? id;
      // Low power: cooldowns and the superweapon charge advance on every other tick (Simulation.canProgress).
      const rateDiv = me.lowPower ? 2 : 1;
      me.techTree.supportPowers.forEach((sp, i) => {
        const left = me.powerCooldowns[i] ?? 0;
        powers.push({
          id: sp.id,
          name: sp.name,
          description: sp.description,
          kind: sp.kind,
          superweapon: false,
          ready: this.sim.isPowerReady(me.id, sp.id),
          online: st.entities.some((e) => e.ownerId === me.id && e.kind === 'structure' && e.complete && e.typeId === sp.requiresStructure),
          requires: structName(sp.requiresStructure),
          progress: sp.cooldownTicks > 0 ? 1 - left / sp.cooldownTicks : 1,
          secondsLeft: Math.ceil((left * rateDiv) / tickHz),
          slowed: me.lowPower && left > 0,
          ...powerGate,
        });
      });
      if (sw) {
        powers.push({
          id: sw.id,
          name: sw.name,
          description: sw.description,
          kind: sw.kind,
          superweapon: true,
          ready: me.superweaponReady,
          online: swBuilt,
          requires: structName(sw.requiresStructure),
          progress: me.superweaponChargeTicks > 0 ? me.superweaponCharge / me.superweaponChargeTicks : 0,
          secondsLeft: Math.ceil((Math.max(0, me.superweaponChargeTicks - me.superweaponCharge) * rateDiv) / tickHz),
          slowed: me.lowPower && swBuilt && !me.superweaponReady,
          ...powerGate,
        });
      }
    }
    if (this.powerTarget && (!powerGate.permitted || !this.sim.isPowerReady(this.localNationId, this.powerTarget))) this.powerTarget = null;
    // A tool mode or placement the seat lost the role for (ASSIGN_ROLE mid-aim) ends here.
    if (this.mode === 'sell' && (roles & this.duty.sell) === 0) this.exitCursorMode();
    // Nothing left to sell (playtest 6: the banner stayed up after the last structure went): sell mode ends.
    if (this.mode === 'sell' && !ownEntities(sim, this.localNationId).some((o) => o.kind === 'structure' && o.hp > 0)) this.exitCursorMode();
    if (this.mode === 'repair' && (roles & this.duty.repair) === 0) this.exitCursorMode();
    const placingDef = this.placement && me ? me.techTree.structures[this.placement.typeId] : undefined;
    if (placingDef && !mayPlaceStructure(roles, placingDef)) this.cancelPlacement();

    // Seat and teammates (display strings only; no role masks leave the controller).
    const mySeats = nationSeats(sim, this.localSeatId);
    const localSeat = sim.findSeat(this.localSeatId);
    const teammates = teammateRows(sim, this.localSeatId).map((t) => ({ ...t, titles: t.badges.map((r) => r.title) }));

    // Diplomacy panel (only in matches with a diplomacy mode).
    const dipOn = this.diplomacyEnabled && !!me;
    const canAct = (roles & ROLE_PRESIDENT) !== 0;
    const nations = dipOn ? nationRows(sim, this.localNationId, this.skirmishAiNations).map((r) => ({ ...r, color: this.colorOf(r.id) })) : [];
    const leaveBlock = dipOn ? sim.leaveBlock(this.localNationId) : null;
    const leadId = me ? sim.allianceLeadId(me.id) : null;
    const diplomacy: HudSnapshot['diplomacy'] =
      dipOn && me
        ? {
            mode: st.diplomacy,
            canAct,
            heldBy: canAct ? null : this.heldByText(ROLE_PRESIDENT),
            canSuggest: this.canSuggest(),
            alliancesPossible: st.maxAllianceSize >= 2,
            allies: sim
              .allianceMembers(me.id)
              .filter((id) => id !== me.id)
              .map((id) => this.nationName(id)),
            size: sim.allianceMembers(me.id).filter((id) => !sim.findPlayer(id)?.defeated).length,
            cap: st.maxAllianceSize,
            leadName: leadId && leadId !== me.id ? this.nationName(leadId) : null,
            leave: {
              available: leaveBlock === null,
              reason: leaveBlock === null ? null : leaveReason(sim, me.id, leaveBlock),
              leavingInS: me.leaveAtTick >= 0 ? Math.ceil((me.leaveAtTick - st.tick) / tickHz) : null,
            },
            incoming: pendingOffers(nations).filter((o) => o.kind === 'offer').length,
          }
        : null;

    // Production queues with the seat that queued each item (queue cancel).
    const queueList: HudSnapshot['queues'] = [];
    const income = this.incomePerMin();
    if (me) {
      for (const q of queues) {
        if (!q.queue.length) continue;
        const producer = sim.getEntity(q.producerId);
        if (!producer) continue;
        queueList.push({
          producerId: q.producerId,
          producerName: me.techTree.structures[q.producerTypeId]?.name ?? q.producerTypeId,
          items: q.queue.map((unitTypeId, index) => {
            const seat = st.seats[producer.productionSeats[index] ?? -1];
            return {
              index,
              unitTypeId,
              name: me.techTree.units[unitTypeId]?.name ?? unitTypeId,
              owner: seat ? seat.name : null,
              isLocal: seat ? seat.id === this.localSeatId : false,
              cancellable: mayCancelQueueItem(sim, this.localSeatId, producer, index),
            };
          }),
        });
      }
    }
    if (!this.armySeen) this.armySeen = this.ownCommandableUnits((e) => this.isCombatUnit(e)).length > 0;
    const lockedUnits = this.selectedLockedUnits();
    const lockedMcv = lockedUnits.find((e) => e.typeId === MCV_UNIT_ID && e.order === 'idle');
    const lockedTransports = this.selectedLoadedTransports(false);
    const roleHint = this.hint && performance.now() - this.hint.atMs <= (this.hint.ms ?? ROLE_HINT_MS) ? this.hint.text : null;
    // From a seat no camera follows them.
    if (!roleHint || (this.views.pilot && roleHint.endsWith(CAMERA_FOLLOWS))) this.hint = null;

    // Alliance victory: every nation in winnerMask won (winnerId is only the lowest-index winner).
    const winners = st.players.filter((p) => ((st.winnerMask >> p.index) & 1) === 1);
    const winnerName = winners.length ? winners.map((p) => nameOf(p.id)).join(' & ') : null;
    return {
      crisis: this.crisis?.hud() ?? null,
      talkOpen: this.talkOpen,
      watching: this.strikeView?.spot ?? null,
      elapsedSeconds: Math.max(0, Math.floor((this.finishTick ?? st.tick) / (this.config.tickRateHz > 0 ? this.config.tickRateHz : 20))),
      credits: this.finalCredits ?? me?.credits ?? 0,
      incomePerMin: income,
      warships: this.warshipsNearBase(),
      refineryRoom: this.refineryRoom(income),
      lastAttackLost: this.lastAttackLost,
      wipedPushMax: this.wipedPushMax,
      enemyArmySeen: this.enemyArmyStrength(),
      enemyLevel: this.enemyLevel(),
      enemyWorn: this.enemyWorn(),
      sideAim: this.sideAimNow(),
      attackPower: this.attackPowerNow(),
      leadUnit: leadUnitOf(me?.countryId, this.config),
      lastAttackLostReason: this.lastAttackLostReason,
      lastAttackLostToDefences: this.lastAttackLostToDefences,
      enemyDefences: this.knownEnemyDefences(),
      enemyBuildingsKnown: this.knownEnemyBuildings(),
      baseOre: this.baseOre(this.steadyIncomePerMin()),
      attackUnderway: this.attackUnderway(),
      fight: this.fight(),
      engaged: this.engaged().length,
      comingHome: this.retreat ? this.liveOf(this.retreat.ids).length : 0,
      defenders: this.defenders(),
      powerProduced: me?.powerProduced ?? 0,
      powerConsumed: me?.powerConsumed ?? 0,
      powerPending: me ? this.pendingPower(me) : 0,
      powerPendingName: me ? this.pendingPowerName(me) : null,
      lowPower: me?.lowPower ?? false,
      radar: this.radarStatus(),
      minimapOpen: this.minimapOpen(),
      // A shared nation's name lists its commanders ("Ana & Ben"); drop the ones who left.
      playerName: me ? (teammates.length > 1 && teammates.some((t) => t.active) ? teammates.filter((t) => t.active).map((t) => t.name).join(' & ') : me.name) : 'Spectator',
      // The active colour mode's 'you' colour (playtest 12: the header kept its team colour while the map drew you in another).
      playerColor: me ? this.colorOf(me.id) : '#9ca3af',
      countryName: country?.name ?? '',
      countryColor: country?.color ?? '#9ca3af',
      passiveName: country?.passiveName ?? '',
      passiveDetail: country ? country.passives.map((p) => `${p.name}: ${describePassive(p, me!.techTree).join(', ') || p.description}`).join('\n') : '',
      superweapon: {
        name: sw?.name ?? '',
        charge: me?.superweaponCharge ?? 0,
        total: me?.superweaponChargeTicks ?? 0,
        ready: me?.superweaponReady ?? false,
        built: swBuilt,
      },
      enemySuperweapons: this.enemySuperweapons(tickHz),
      powers,
      powerTargeting: this.powerTarget,
      drones: over ? null : dronesHud(sim, this.localNationId, this.mayCommand, this.dronesArmed),
      strikeIntel: this.strikeIntel().length > 0,
      structures,
      // Barracks first, then War Factory, then the rest by producer cost; cheapest units first in each.
      unitGroups: [...groups.values()]
        .map((g) => ({ g, key: { id: g.producerType, cost: me?.techTree.structures[g.producerType]?.cost ?? 0, name: g.producerName } }))
        .sort((a, b) => byProducerOrder(a.key, b.key))
        .map(({ g }) => {
          g.units.sort(byUnitCost);
          return g;
        }),
      placing: this.placement?.typeId ?? null,
      deck: { open: this.deckOpen, armed: this.deckArmed, tab: this.deckTab, needId: this.deckNeed && performance.now() < this.deckNeed.untilMs ? this.deckNeed.id : null, cursorId: this.deckCursor },
      groups: this.hudGroups(),
      cursorMode: this.mode,
      sfxMuted: this.soundMuted,
      alerts: this.hudAlerts(),
      spaceAlert: this.spaceChip()?.id ?? null,
      attackMoveArmed: this.attackMoveArmed,
      pingArmed: this.pingArmed,
      moveArmed: this.plainMoveArmed,
      armyFollow: this.armyFollowState(),
      paused: this.paused && this.canPause,
      speedPct: this.offline ? this.loop.speedPct : 100,
      simpleControls: this.simpleControls,
      remnants: this.remnants(performance.now()).nations,
      orderGiven: this.orderGiven,
      touchLesson: this.touchLessons.now(Math.floor(st.tick / TICK_RATE_HZ), this.selectedOwnUnits().length),
      canPause: this.canPause,
      seat: {
        name: localSeat?.name ?? me?.name ?? 'Spectator',
        titles: roleTitles(roles, roleSetOf(sim.config)),
        // A defeated nation's seat is not an observer post (skirmish has no posts at all).
        spectator: roles === 0 && !me?.defeated && st.phase === 'running',
        shared: mySeats.length > 1,
      },
      teammates,
      claimable: claimableRoles(sim, this.localSeatId),
      diplomacy,
      nations,
      spendLog: this.spendLog,
      queues: queueList,
      tools: {
        repair: (roles & this.duty.repair) !== 0 ? null : this.heldByText(this.duty.repair),
        sell: (roles & this.duty.sell) !== 0 ? null : this.heldByText(this.duty.sell),
      },
      powersHeldBy: powerGate.heldBy,
      roleHint,
      controlsOpen: this.controlsOpen,
      menuOpen: this.menuOpen,
      armyCount: this.trainedArmyCount(),
      ...(() => {
        const army = this.ownCommandableUnits((e) => this.isCombatUnit(e));
        return { attackArmyCount: army.length, attackArmyStrength: this.armyStrength(army), attackArmyInfantry: this.infantryCount(army), armyMix: this.trainedMix(army) };
      })(),
      harvesters: this.harvesterCount(),
      harvestersStalled: this.stalledHarvesters(),
      mcv: this.mcvStatus(),
      mcvDeploying: this.driveDeploy !== null || this.pendingDeployId !== null,
      derrickOrder: this.derrickRow(),
      ...(() => {
        const d = this.enemyDirection();
        return { enemyDirection: d.dir, enemyDirections: d.all, enemyRemnantsOnly: d.remnants };
      })(),
      selection: {
        count: sel.length,
        label,
        iconId: sel.length ? this.iconOf(mostCommonType(own.length ? own : sel)) : null,
        types: this.selectionTypes(own.length ? own : sel),
        canAttackMove: this.armedSelection(),
        building: this.hudBuilding(),
        condition,
        buildPct,
        hint,
        rank,
        rankName,
        kills,
        canUnload: this.selectedLoadedTransports().length > 0,
        unloadHeldBy: lockedTransports.length ? this.heldByText(unitDutyOf(sim, lockedTransports[0])) : null,
        // Any selected own MCV: a moving one stops, then deploys (deploySelected).
        canDeploy: own.some((e) => e.typeId === MCV_UNIT_ID),
        deployHeldBy: lockedMcv ? this.heldByText(unitDutyOf(sim, lockedMcv)) : null,
        ownUnits: own.length,
        lockedUnits: lockedUnits.length,
        lockedHeldBy: lockedUnits.length ? this.heldByText(unitDutyOf(sim, lockedUnits[0])) : null,
        canRally,
        rallySet,
      },
      stalled: this.stallVisible,
      bufferedTicks: this.loop.bufferedTicks,
      // The relay names seats: a co-seat of our own nation is shown by its seat name, other seats by
      // their nation (each name once).
      waitingFor,
      slowLine: slowSeat === null ? null : { name: whoIs(slowSeat), own: slowSeat === this.localSeatId, remove: this.crisis && slowSeat !== this.localSeatId && this.slowSince && performance.now() - this.slowSince.ms > SLOW_REMOVE_MS ? slowSeat : null },
      waitingGraceS,
      waitingStallS,
      waitingElapsedS,
      waitingCatchingUp,
      waitingSelfCatchingUp,
      parkedSeats,
      stopWaitingTick:
        !this.offline && waitingFor.length > 0 && waitingMsg && this.waitingSeen &&
        typeof waitingMsg.blockedMs === 'number' &&
        // A seat replaying a reload gets longer (polish loop 39: a slow device held everyone for minutes).
        waitingMsg.blockedMs + (performance.now() - this.waitingSeen.atMs) >= (waitingCatchingUp ? CATCH_UP_STOP_WAITING_AFTER_MS : STOP_WAITING_AFTER_MS)
          ? waitingMsg.tick
          : null,
      desyncTick: relaySnap.desyncTick,
      connection: relaySnap.status,
      connectionError: connectionErr?.message ?? null,
      connectionErrorCode: connectionErr?.code ?? null,
      connectionEndedAway: relaySnap.endedAway === this.config.matchId,
      regroupWaiting: relaySnap.regroupWaiting?.matchId === this.config.matchId ? relaySnap.regroupWaiting.name : null,
      connectionEndedOutcome: relaySnap.endedAway === this.config.matchId ? (relaySnap.lastError?.outcome ?? null) : null,
      connectionDropped: connectionErr?.code === 'REJOIN_FAILED' && connectionErr.dropped === true,
      connectionGone: connectionErr?.code === 'REJOIN_FAILED' && connectionErr.gone === true,
      connectionRemovedBy: connectionErr?.removedBy ?? null,
      connectionCanReconnect:
        !this.offline && relaySnap.status === 'closed' && !connectionErr && getRelay().canReconnectMatch() && loadRejoin(this.config.matchId) !== null,
      catchUp: this.catchUpProgress(),
      artLoading: !this.artReady,
      view: this.views.battle
        ? {
            kind: this.views.kind,
            opening: this.views.arriving,
            canRide: this.selectedOwnUnits().length > 0,
            armed: !!this.views.pilot?.unit && !!sim.getUnitDef(this.views.pilot.unit)?.weapon,
            looksOn: this.looksOn,
            sight: this.views.pilot?.sight ?? false,
            ability: this.riddenAbility(),
            drone: this.sortieHud(),
            deed: this.views.deed(),
            pad: this.views.onPad,
            ...this.rideHud(),
          }
        : null,
      phase: st.phase,
      winnerName,
      isWinner: winners.some((p) => p.id === this.localNationId),
      localDefeated: me?.defeated ?? false,
      players: st.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: this.colorOf(p.id),
        defeated: p.defeated,
        countryName: p.techTree.country.name,
        relation: relationOf(sim, this.localNationId, p.id),
        leavingInS: leavingSecondsLeft(sim, this.localNationId, p.id),
        abandonedInS:
          !p.defeated && st.phase === 'running' && p.abandonedAtTick >= 0
            ? Math.max(0, Math.ceil((p.abandonedAtTick + ABANDON_GRACE - st.tick) / (this.config.tickRateHz > 0 ? this.config.tickRateHz : 20)))
            : null,
      })),
      relationColors: this.relationColors,
      matchStats: this.finalStats ?? (st.phase === 'finished' || me?.defeated ? this.matchStats() : null),
      statsGrouped: this.diplomacyEnabled,
      finishedCopy: st.phase === 'finished' ? finishedCopy(sim, this.localNationId, winnerName) : null,
      defeatCopy: st.phase !== 'finished' && me?.defeated ? defeatCopy(sim, this.localNationId) : null,
    };
  }

  private landTiles = -1;
  private finishReported = false;

  /** The after-action rows as they stand now (playtest 11: a skirmish left mid-battle got no results). */
  statsNow(): MatchStatsRow[] {
    return this.matchStats();
  }

  private matchStats(): MatchStatsRow[] {
    const st = this.sim.state;
    if (this.landTiles < 0) this.landTiles = Math.max(1, st.tiles.filter((t) => t !== Terrain.Water).length);
    return matchStatsRows(this.sim, this.localNationId, (p) => this.colorOf(p.id), this.landTiles, { ...this.droneWatch.tally });
  }
}

/** What the keyboard still does behind the open menu; its other keys belong to the menu. */
const MENU_KEYS: ReadonlySet<string> = new Set(['escape', 'p', 'Pause', 'm', '?', 'F1', '[', ']']);

function normKey(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key === 'Escape' ? 'escape' : key;
}

// ---------------------------------------------------------------------------
// Module-level instance cache (survives Strict Mode remounts)
// ---------------------------------------------------------------------------

let current: GameController | null = null;

/** Get or create the controller for this match + seat. Disposes a controller for another match or seat. */
export function getGameController(config: MatchConfig, seatId: PlayerId, bots?: readonly SkirmishBot[]): GameController {
  if (current && !current.isDisposed && current.config.matchId === config.matchId && current.localSeatId === seatId) {
    return current;
  }
  current?.dispose();
  current = new GameController(config, seatId, bots);
  return current;
}
