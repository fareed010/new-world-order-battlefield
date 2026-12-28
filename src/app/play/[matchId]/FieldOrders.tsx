'use client';

import { cloneElement, useEffect, useState, type PointerEvent, type ReactElement } from 'react';
import type { AIDifficultyId, EntityId } from '@/shared/types';
import type { HudStructureButton, HudUnitButton, RadarStatus } from './game/controller';
import { useArmyKey } from './useArmyKey';
import { raisable, refundOf, toSell, wayOut, wayOutText } from './game/wayOut';
import { DERRICK_ENROUTE_TEXT, DERRICK_ORDER_TEXT, DERRICK_ORDER_WHY, type DerrickOrder } from './game/derrick';
import type { GoalOrder } from './game/operationGoal';
import { MCV_UNIT_ID } from '@/engine/constants';
import type { LeadUnit } from '@/config/leadUnits';
import { NO_ARMY, armyPlan, enoughFoot, nextToTrain, type ArmyMix, type PlanOption } from './game/armyAdvice';
import { inOrders } from '@/app/arsenal/roles';
import type { SlotId } from '@/app/arsenal/arms';
import type { DroneOrder } from './game/droneLesson';
import type { SideAim } from './game/sideAim';
import type { AttackPower } from './game/attackPower';
import { type AttackUnderway, ATTACK_ORDER_SHORT_TEXT, EVEN_FIGHT_TEXT, evenFight, LOW_INCOME_PER_MIN, attackReadyUnits, mostlyInfantry, smallForceText, strengthTrainCount, REBUILD_ARMY_TEXT, SURPLUS_CREDITS, rebuildArmyWhy, armyTrainCount, surplusTrainCount, uncommittedCredits, attackOrderText, expandGoalText, expandNoRoomWhy, heldLateGoal, isRebuildGoal, nextLateGoal, noYardOrder, pluralUnit, withArticle, dutyHolder, waitingForText, seatAdvice } from './game/hudText';

const ORDER_CLASS = 'hud-btn h-8 pointer-coarse:h-11';

/** Shown ahead of every step while the base is on low power. */
const POWER_LOW = 'Power low: build a Power Plant';
/** Low power with a Power Plant already going up (playtest 13: the line kept asking for one, with no button). */
export const POWER_LOW_UNDERWAY = 'Power low: Power Plant under construction…';

/** Shown ahead of every step while a refinery stands with no harvester (income has stopped). */
const NO_HARVESTER_TRAIN = 'No harvester: train one at the War Factory';
const NO_HARVESTER_FACTORY = 'No harvester: build a War Factory to replace it';
/** Without a War Factory a new refinery is the short way back to income: it brings its own harvester. */
export const NO_HARVESTER_REFINERY = 'No harvester: build an Ore Refinery, it brings one';
export const WARSHIPS_TEXT = 'Enemy warships off your base';
/** Playtest 9: the refinery (ticked off long ago) was razed and the orders moved on to a second Power Plant. */
export const NO_REFINERY = 'No income: rebuild your Ore Refinery';

/** No harvester, but one is in the War Factory queue (playtest 13): nothing to sell or train. */
export const HARVESTER_IN_PRODUCTION = 'Harvester in production: income resumes once it rolls out';

/** The harvester costs more than the bank (income is $0 without one): sell to afford it. */
export function noHarvesterBrokeText(cost: number, credits: number, sell: string | null = null): string {
  return `No harvester and only $${Math.floor(Math.max(0, credits)).toLocaleString('en-US')}: ${sell ? `sell ${withArticle(sell)} to afford one` : 'one costs more'} ($${cost.toLocaleString('en-US')})`;
}

/**
 * The final order while the one-tap ATTACK runs (playtest 10). Playtest 12: through a 3-minute mop-up
 * it only said '58 of 86 units pushing to the west', with no word of what was left: `buildingsLeft`
 * (enemy buildings seen that still stand) comes first, and once only their last units are left
 * (`remnants`) it says the army is hunting them. Polish loop 61: the count is of buildings spotted so
 * far (fog memory), so it rises as the army reveals the base: it reads 'spotted', not 'left'.
 */
export function attackUnderwayText(live: number, sent: number, enemyDirection: string | null, buildingsLeft: number | null = null, remnants = false): string {
  const where = enemyDirection ? (enemyDirection === 'near your base' ? ' near your base' : ` to the ${enemyDirection}`) : '';
  if (remnants) return `Enemy base destroyed: ${live} of ${sent} units hunting their last units${where}`;
  if (buildingsLeft !== null && buildingsLeft > 0)
    return `${buildingsLeft} enemy ${buildingsLeft === 1 ? 'building' : 'buildings'} spotted${where}: ${live} of ${sent} units pushing in`;
  return `Attack under way: ${live} of ${sent} units ${enemyDirection ? `pushing${where}` : 'in the fight'}`;
}
/**
 * Phones, collapsed (playtest 13): the full line clamped to '8 enemy buildings spotted to the…' for the
 * whole attack, hiding the direction and the progress. The short form leads with both.
 */
export function attackUnderwayShortText(live: number, sent: number, enemyDirection: string | null, remnants = false): string {
  const where = enemyDirection ? (enemyDirection === 'near your base' ? ' near base' : ` ${enemyDirection}`) : '';
  if (remnants) return `Hunting their last units${where}: ${live} of ${sent} left`;
  return `Attacking${where}: ${live} of ${sent} units in`;
}
/** While the army draws together short of the enemy: tanks that stand still then are waiting, not stuck. */
export function gatheringText({ live, inLine = 0, struck = false, onTheWay = false }: AttackUnderway): string {
  const units = live === 1 ? 'unit' : 'units';
  // Every leg of the march has a line of its own: counted there, the number fell back to 0 at each.
  if (onTheWay) return `Army on the way${struck ? ' under fire' : ''}: ${live} ${units}`;
  return `Army forming a line${struck ? ' under fire' : ' short of the enemy'}: ${inLine} of ${live} ${units} there`;
}
/** The Field Orders 'Keep training' (Repeat) button's title (polish loop 61). */
export const BASE_FIGHT_TEXT = 'Your base is under attack';
/** Fewer than this change nothing at the base. */
const DEFENDERS_WORTH_CALLING = 3;
export const ARMY_FIGHT_TEXT = 'Your army is in a fight';
export const HARVESTER_FIGHT_TEXT = 'Your harvester is under attack';
/** Nobody leads them: they stand where they are until told. */
export const engagedText = (n: number) => `${n} of your units are in a fight without orders`;
/** ...and it is the one that follows the player's own unit. */
/** What an order asks for: with weapons of its own what the card says large, as a real name fills a phone's line; else the unit's name. */
const upperFirst = (s: string) => s[0].toUpperCase() + s.slice(1);
const asked = (u: Pick<HudUnitButton, 'id' | 'name' | 'own'>, count: number): string => (u.own ? inOrders(u.id as SlotId, count) : pluralUnit(u.name, count));
export const withYouText = (n: number) => `With you: ${n} ${n === 1 ? 'unit' : 'units'}`;
/** How far the army is, in steps of five: it moves with what stands in the field, not with every press of Train or trooper lost. */
export function readyPercent(strength: number, readyAt: number): number {
  return Math.max(0, Math.min(95, Math.floor((strength / readyAt) * 20 + 1e-9) * 5));
}
/** What an army still too small waits for: the bright Train beside the line, a batch there is no money for yet, or its queues. */
export type BuildUp = { kind: 'press' } | { kind: 'money'; what: string; count: number } | { kind: 'queue' } | null;
export function buildUpText(percent: number, wait: BuildUp, then = 'attack'): string {
  const army = `Army ${percent}% ready to ${then}`;
  if (!wait) return army;
  if (wait.kind === 'press') return `${army}: train more`;
  if (wait.kind === 'money') return `${army}. Next: ${wait.count} ${wait.what}`;
  return `${army}: the rest is in training`;
}
const moneyFor = (u: Pick<HudUnitButton, 'id' | 'name' | 'own'>, count: number): BuildUp => ({ kind: 'money', what: asked(u, count), count });
/** What a mixed plan is made of: '6 Light Tanks, 3 Rocket Troopers'. */
function planParts(plan: readonly (PlanOption & Pick<HudUnitButton, 'own'>)[]): string {
  const count = new Map<string, number>();
  for (const { id } of plan) count.set(id, (count.get(id) ?? 0) + 1);
  return [...count].map(([id, n]) => `${n} ${asked(plan.find((p) => p.id === id)!, n)}`).join(', ');
}
export const REPEAT_WHY = 'Repeat: every War Factory keeps building it while the money lasts.';
export const ATTACK_UNDERWAY_WHY = 'Your army is on its way in. Keep training: new units follow it while it gathers, later ones join the next attack.';
/** From this share of the advised strength on, the money goes into the building that trains the nation's best unit: tanks one after another would never leave enough for it. */
const SAVE_FROM_SHARE = 0.35;
/** `ahead`: units in the queues that still have to be paid for. They take the money first, so neither the bank nor a time says when the building's turn comes. */
export function savingText(name: string, cost: number, credits: number, order = `Build ${withArticle(name)}`, brief = false, wait: number | null = null, ahead = 0): string {
  if (credits < cost && ahead > 0) {
    const [price, units] = [`$${cost.toLocaleString('en-US')}`, `${ahead} ${ahead === 1 ? 'unit' : 'units'}`];
    return brief ? `${name}, after ${units}: ${price}` : `Save for ${withArticle(name)} (${price}) after the ${units} in training`;
  }
  // The money comes in loads: with the reckoned time up, the last of it is with the harvester that comes home next.
  const load = wait !== null && wait <= NEXT_LOAD_S;
  const soon = wait === null ? '' : waitText(wait);
  // A phone's line stands beside a button: the price is what must not be cut off.
  if (brief && credits < cost) return `${name}${load ? ', next ore' : soon && ` in ${soon}`}: $${Math.floor(credits).toLocaleString('en-US')} / $${cost.toLocaleString('en-US')}`;
  return credits < cost ? `Save for ${withArticle(name)}: $${Math.floor(credits).toLocaleString('en-US')} of $${cost.toLocaleString('en-US')}${load ? ', with the next load of ore' : soon && `, about ${soon}`}` : order;
}
/** Seconds as a player counts them: in fives, and in minutes from a minute and a half on. */
export function waitText(seconds: number): string {
  return seconds >= 90 ? `${Math.round(seconds / 60)} min` : `${Math.max(5, Math.ceil(seconds / 5) * 5)} s`;
}
/** Less than this (seconds) is no time to name: see savingText. */
const NEXT_LOAD_S = 5;
/** A letter of the phone's line (px) on average. */
const PHONE_LETTER = 7;
/** Lines beside a button: as many as stand in the height of the button and a little more. */
const PHONE_LINES = 3;
/** What stands before the words of the phone's line: its title and the gap after it. */
const PHONE_TITLE = 58;
/** The least room (px) for the words of a phone's order: with less than this beside them, the buttons go below. A price is never parted from its name but by the end of a line. */
export function lineRoom(text: string): number {
  const [, name, price] = /^(.+:) (\$[\d,]+(?: \/ \$[\d,]+)?)$/.exec(text) ?? [];
  if (name && price) return Math.max(name.length, price.length) * PHONE_LETTER;
  const words = text.split(' ');
  let letters = Math.max(...words.map((w) => w.length));
  const lines = () => {
    let [n, used] = [1, -1];
    for (const w of words) {
      if (used + 1 + w.length > letters) [n, used] = [n + 1, -1];
      used += 1 + w.length;
    }
    return n;
  };
  while (lines() > PHONE_LINES) letters++;
  return letters * PHONE_LETTER;
}
/** From this much money that nothing waits for, the line always has something bright to spend it on. */
export const IDLE_CREDITS = 2500;
/** Fewer than this share of the advised strength, with no way to build again: giving up is offered. */
const LOST_SHARE = 0.5;
/** An army on its way home is sent out again only when it is this much stronger than asked for. */
const CLEARLY_STRONGER = 1.3;
/** With so many units behind the player's own, he leads the attack himself. */
const LED_UNITS = 8;
/** What a base with money and no factory left can still put up, first things first. */
const LAST_STAND = ['gun_turret', 'barracks', 'refinery', 'power_plant'] as const;
export const homewardText = (n: number) => `${n} ${n === 1 ? 'unit' : 'units'} on the way home: attack once they are there`;
/** No income, no army and no money for a single unit for this long (seconds): the match is lost, and the orders say so. */
const BEATEN_SECONDS = 120;
const BEATEN_TEXT = 'This battle is lost: no income, no army and no money for a unit';
/** What comes in within so many seconds counts as money for the units queued now. */
const SOON_S = 45;
/** Buttons side by side on the wide line. */
const LINE_BUTTONS = 3;

type LineButton = ReactElement<{ 'data-tone'?: string; disabled?: boolean; title?: string }>;
type LineItem = LineButton | null | undefined | false;
/** Keep training is the quiet button of the list; on the line it may be the one thing to press. */
const lift = (b: LineButton | null): LineButton | null => (b && !b.props.disabled ? cloneElement(b, { 'data-tone': 'go' }) : b);
/** The buttons of the line, in order of weight: the first that can be pressed is bright and the others step back. */
function oneBright(buttons: readonly LineItem[], most: number): LineButton[] {
  const given = buttons.filter((b): b is LineButton => !!b);
  // Two reasons for the same press are one button.
  const all = given.filter((b, i) => given.findIndex((o) => o === b || (o.key !== null && o.key === b.key)) === i);
  const bright = all.find((b) => b.props['data-tone'] === 'go' && !b.props.disabled);
  const shown = all.slice(0, most);
  if (bright && !shown.includes(bright)) shown[most - 1] = bright;
  return shown.map((b) => cloneElement(b, { key: b.key ?? all.indexOf(b), ...(b.props['data-tone'] === 'go' && b !== bright && !b.props.disabled ? { 'data-tone': 'main' } : null) }));
}
/** Without an income and without the money for a harvester, an army this near the advised strength is worth more in the enemy's base than waiting. */
const LAST_PUSH_SHARE = 0.5;
export const LAST_PUSH_WHY = 'Your army does not grow without an income, and nothing of the enemy seen lately matches it: attack now, or sell a building for a harvester.';
/** The ore is gone and so is the money. */
export const DRIED_UP_TEXT = 'No income left: attack with what you have';
const RECALL_ANYTIME = 'Bring the army home to repair and regroup.';
export const RECALL_WHY = 'Losing this fight: bring the survivors home to repair and regroup.';

/** Phones, while every open step is going up: 'Under construction: Power Plant and Radar Dome…'. */
export const UNDERWAY_PREFIX = 'Under construction:';

/** Shown while a harvester finds no ore it can reach (walled in, or the ore in reach is used up). */
const HARVESTER_STALLED = 'Harvester idle: no ore it can reach';

/** Units to train before the attack step. */
const ARMY_GOAL = 5;
export const SPARE_MCV_TEXT = 'Deploy your spare MCV';
export const SPARE_MCV_WHY = 'DEPLOY drives it to open ground by fresh ore: a second Construction Yard there builds in parallel, reaches new ore when the base field runs dry, and keeps you in the fight if the first falls.';

/** An order as a job for someone else: 'Build a Power Plant' -> 'build a Power Plant'. */
function jobOf(text: string): string {
  return text.replace(/^(Expand|Their army is stronger): /, '').replace(/^./, (c) => c.toLowerCase());
}

const READ_MS = 4000;

interface OrdersState {
  owned: (id: string) => number;
  armyCount: number;
  radar: RadarStatus;
  /** Living harvesters (the economy steps). */
  harvesters: number;
  /** HudSnapshot.refineryRoom: false when no refinery fits by ore (the late Expand goal then says how). */
  refineryRoom: boolean | null;
  /** Every step before this one is done (a 'no room' answer only counts once the step is really reached). */
  earlierDone: boolean;
}

/** What a rider is told, and what B then does: put a building up, or queue units. */
export interface OrderTold {
  text: string;
  build: string | null;
  train: { unitId: string; count: number } | null;
  /** The line tells of a fight: what B does waits unnamed. */
  fight: boolean;
  /** The base is under fire and this many units elsewhere would come: B calls them. */
  defend?: number;
  /** What the army is doing, where `text` is about something else. */
  status?: string | null;
  /** The army is strong enough for the enemy's base: whoever drives leads it there. */
  ready?: 'call' | 'lead' | null;
}

/** Passes the order on screen on; gone (and the order with it) while the panel is folded. */
function TellOrder({ text, status, ready, build, unitId, count, fight, defend, onOrder }: { text: string; status: string | null; ready: 'call' | 'lead' | null; fight: boolean; defend: number; build: string | null; unitId: string | null; count: number; onOrder: (order: OrderTold | null) => void }) {
  useEffect(() => {
    onOrder(text || status || ready ? { text, status, ready, build, train: !build && unitId && count > 0 ? { unitId, count } : null, fight, defend } : null);
  }, [text, status, ready, build, unitId, count, fight, defend, onOrder]);
  useEffect(() => () => onOrder(null), [onOrder]);
  return null;
}

/** What is told only once counts as told when it has stood there long enough to be read. */
function ReadOnce({ onRead }: { onRead?: () => void }) {
  useEffect(() => {
    const timer = setTimeout(() => onRead?.(), READ_MS);
    return () => clearTimeout(timer);
  }, [onRead]);
  return null;
}

/** Polish loop 62: the economy steps. Seasoned ran about 4 harvesters to the player's 1 (68 units vs 31). */
export const HARVESTER2_TEXT = 'Train a second Harvester';
export const REFINERY2_TEXT = 'Build a second Ore Refinery';

/** The opening, in order. Structure ids are base structure ids from src/config/structures.ts. */
/** The army step while the War Factory is still going up (its tanks are the army the step asks for). */
export const FACTORY_WAIT_HINT = 'Tanks roll out once your War Factory is built.';
/**
 * The army step's line while the War Factory goes up (playtest 13, phone: 'Train 5 combat units · 0/5'
 * beside a disabled AFTER WAR FACTORY read as broken, with 6 Riflemen already on the field).
 */
export const ARMY_WAIT_TEXT = 'Waiting for your War Factory: then train 5 tanks';

const STEPS: ReadonlyArray<{ key: string; text: string; why: string; done: (s: OrdersState) => boolean; structure?: string }> = [
  { key: 'power_plant', structure: 'power_plant', text: 'Build a Power Plant', why: 'Everything else needs power.', done: (s) => s.owned('power_plant') > 0 },
  { key: 'refinery', structure: 'refinery', text: 'Build an Ore Refinery', why: 'Its harvester brings in funds.', done: (s) => s.owned('refinery') > 0 },
  { key: 'barracks', structure: 'barracks', text: 'Build a Barracks', why: 'Train infantry to hold ground.', done: (s) => s.owned('barracks') > 0 },
  {
    key: 'gun_turret',
    structure: 'gun_turret',
    text: 'Build a Gun Turret at your base edge',
    // Playtest 9: the turret was the opening's only defence, and a tank shrugged it off.
    why: 'It guards the base on its own against infantry and light vehicles. Tanks shrug it off: answer them with tanks from the War Factory.',
    done: (s) => s.owned('gun_turret') > 0,
  },
  { key: 'war_factory', structure: 'war_factory', text: 'Build a War Factory', why: 'Tanks win battles.', done: (s) => s.owned('war_factory') > 0 },
  // Playtest 13 (phone): the opening up to the War Factory left 5 spare power, so one more Gun Turret
  // drove the base to LOW POWER, and the second Refinery (-30) came before this step. It comes first.
  {
    key: 'power2',
    structure: 'power_plant',
    text: 'Build a second Power Plant',
    why: 'Your first plant is nearly maxed out: one more turret or a Refinery would put the base on low power.',
    done: (s) => s.owned('power_plant') >= 2,
  },
  {
    key: 'harvester2',
    text: HARVESTER2_TEXT,
    why: 'Each harvester trip brings in about $500: two harvesters double your income.',
    // An army outranks it: the orders move on to the war.
    done: (s) => s.harvesters >= 2 || s.armyCount >= ARMY_GOAL,
  },
  {
    key: 'army',
    text: `Train ${ARMY_GOAL} combat units`,
    why: 'Queue infantry and tanks from the build cards.',
    done: (s) => s.armyCount >= ARMY_GOAL,
  },
  {
    key: 'refinery2',
    structure: 'refinery',
    text: REFINERY2_TEXT,
    why: 'It comes with a free harvester and shortens the trips: more income for a bigger army.',
    // No room by ore near the base: the late Expand goal says how to reach fresh ore instead.
    // Playtest 13: at 0:10 income is $0 and no Power Plant stands, so refinerySpot found no room and
    // this step ticked (for good) before anything was built. 'No room' only counts once a refinery
    // stands and the opening has reached this step.
    done: (s) => s.owned('refinery') >= 2 || (s.refineryRoom === false && s.earlierDone && s.owned('refinery') >= 1),
  },
  {
    key: 'radar',
    text: 'Build a Radar to switch on the minimap',
    why: 'Without it the minimap stays dark.',
    // Built but unpowered does not count: the minimap is still dark.
    done: (s) => s.radar === 'online',
  },
];

/**
 * Field orders (new commanders only): a small checklist of the opening, ticked from the HUD's
 * owned-structure counts, army size and radar state, then where the enemy is and how to attack.
 * Phones get the current step as one compact line. Hide folds it into an 'Orders' chip that brings it
 * back. No game state of its own.
 */
export default function FieldOrders({
  structures,
  armyCount,
  attackArmyCount,
  attackArmyStrength,
  attackArmyInfantry = 0,
  armyMix = NO_ARMY,
  harvesters = 1,
  harvestersStalled = 0,
  radar,
  enemyDirection,
  enemyRemnantsOnly = false,
  fight = null,
  engaged = 0,
  comingHome = 0,
  onPressOn,
  defenders = 0,
  withYou = 0,
  onDefend,
  touch,
  minimapInDrawer = false,
  simple = false,
  lowPower = false,
  powerSpare = null,
  mcv = 'field',
  mcvDeploying = false,
  derrick = null,
  onCaptureDerrick,
  credits = 0,
  incomePerMin = null,
  elapsedSeconds = 0,
  enemyDefences = 0,
  enemyBuildingsKnown = null,
  onScout,
  initialHidden = false,
  dock = false,
  refineryRoom = null,
  lastAttackLost = 0,
  wipedPushMax = 0,
  enemyArmySeen = 0,
  enemyLevel = 'easy',
  enemyWorn = 0,
  leadUnit = null,
  sideAim = null,
  attackPower = null,
  onAttackPower,
  onSideAim,
  lastAttackLostReason = null,
  lastAttackLostToDefences = false,
  attackUnderway = null,
  oreLow = false,
  onRecall,
  units = [],
  factoryUnits = [],
  onBuild,
  onTrain,
  onToggleRepeat,
  droneOrder = null,
  onDroneOrderRead,
  goalOrder = null,
  winText,
  onAttack,
  onDeployMcv,
  onShowHarvester,
  onSell,
  onSellSpare,
  onGiveUp,
  onCancelQueues,
  warships = null,
  yardUnits = [],
  onNextStructure,
  onOrder,
  onPointerUp,
}: {
  structures: readonly HudStructureButton[];
  /** HudSnapshot.refineryRoom: false when no refinery fits in reach of ore (the expand goal then says how to get there). */
  refineryRoom?: boolean | null;
  /** HudSnapshot.lastAttackLost: a big force wiped out turns the rebuild lesson to the enemy defences. */
  lastAttackLost?: number;
  /** HudSnapshot.wipedPushMax: the biggest push wiped this match (the next strong push asks for more). */
  wipedPushMax?: number;
  /** HudSnapshot.enemyArmySeen: strength of the enemy combat units seen recently (the next strong push outnumbers it). */
  enemyArmySeen?: number;
  /** HudSnapshot.enemyLevel: how strong a push must be depends on it first of all. */
  enemyLevel?: AIDifficultyId | null;
  /** HudSnapshot.enemyWorn: his losses lower it. */
  enemyWorn?: number;
  /** HudSnapshot.leadUnit: the nation's own best buy, first in what Train offers. */
  leadUnit?: LeadUnit | null;
  /** HudSnapshot.sideAim: the event on the map, for part of the army while the rest grows. */
  sideAim?: SideAim | null;
  onSideAim?: () => void;
  /** HudSnapshot.attackPower: a ready support power that helps the attack now. */
  attackPower?: AttackPower | null;
  onAttackPower?: () => void;
  /** HudSnapshot.lastAttackLostReason: what killed that force and its counter (the rebuild order repeats it). */
  lastAttackLostReason?: string | null;
  /** HudSnapshot.lastAttackLostToDefences: the wipe's counter said 'bring artillery', so the rebuild Train offers it. */
  lastAttackLostToDefences?: boolean;
  /** HudSnapshot.attackUnderway: the one-tap ATTACK is marching or fighting (the order says so, no second ATTACK). */
  attackUnderway?: AttackUnderway | null;
  /** Pull the one-tap ATTACK's survivors back to base (offered once it is losing, see losingFight). */
  onRecall?: () => void;
  /** HudSnapshot.baseOre.low: the ore near the own refineries is running out (expand comes first, even in the opening). */
  oreLow?: boolean;
  /** Every unit build button (all producers): the army step's one-tap Train falls back to the cheapest combat unit. */
  units?: readonly HudUnitButton[];
  /** The War Factory's unit buttons: the army step's Train prefers its cheapest cannon unit (a battle tank). */
  factoryUnits?: readonly HudUnitButton[];
  /** The nation's living harvesters: none with a refinery standing means income has stopped. */
  harvesters?: number;
  /** Own harvesters stalled with no ore in reach (see HudState.harvestersStalled). */
  harvestersStalled?: number;
  /** Centre the camera on the stalled harvester. */
  onShowHarvester?: () => void;
  /** Arm sell mode (the stalled harvester's one-tap fix: sell a building walling it in). */
  onSell?: () => void;
  /** Sells one building of this type: broke, the one that is needed least (wayOut.ts). */
  onSellSpare?: (structureId: string) => void;
  /** Asks whether to end the match as a defeat. */
  onGiveUp?: () => void;
  /** Empty the unit queues and stop every Repeat (broke, with units still waiting to spend the last money). */
  onCancelQueues?: () => void;
  /** HudSnapshot.warships: enemy warships near the own base, and the own ones. */
  warships?: { theirs: number; ours: number } | null;
  /** The Naval Yard's unit buttons (what answers warships). */
  yardUnits?: readonly HudUnitButton[];
  /** One-tap Build for the current step's structure (starts placement). */
  onBuild?: (structureId: string) => void;
  /**
   * One-tap Train for the army step (`count` units: what the step still needs, up to 5). The play page
   * spreads the batch over every producer of the type (polish loop 61), so `producerId` is only a hint.
   */
  onTrain?: (unitTypeId: string, producerId: EntityId | null, count: number) => void;
  /** Repeat on / off for a unit type (the build card's ↻): the surplus row's 'Keep training' (polish loop 61). */
  onToggleRepeat?: (unitTypeId: string) => void;
  /** The first enemy drone this player meets: what stops it (game/droneLesson.ts). */
  droneOrder?: DroneOrder | null;
  onDroneOrderRead?: () => void;
  /** An operation won by holding or surviving: its order takes the place of the final attack order. */
  goalOrder?: GoalOrder | null;
  /** What wins, where that is not defeating every rival. */
  winText?: string;
  /** One-tap ATTACK for the final order: the whole army attack-moves to the enemy it names. */
  onAttack?: () => void;
  /** One-tap Deploy for the no-yard order while an MCV is on the field (it stops first if moving). */
  onDeployMcv?: () => void;
  /** The structure the current order asks for while it can be built now (its build card is highlighted), else null. */
  onNextStructure?: (structureId: string | null) => void;
  /** The line on screen and the building it asks for; null while the orders are folded away. Riders are told the same. */
  onOrder?: (order: OrderTold | null) => void;
  /** Pointer released on the panel: the play page hands focus back to the battlefield (Space / Enter never re-fire Build / Train). */
  onPointerUp?: (e: PointerEvent) => void;
  armyCount: number;
  /**
   * Living combat units the ATTACK would send, starting units included (defaults to armyCount). The
   * final order's ready / small-force / rebuild state reads it (playtest 8: the trained-only count
   * said 'Attack with only 5?' and the next toast 'Gathering 10 units').
   */
  attackArmyCount?: number;
  /**
   * HudSnapshot.attackArmyStrength: the ATTACK's strength (unitStrength summed), which the ready check
   * reads (playtest 12: 29 Riflemen and 4 Light Tanks read as ready and died). Defaults to the count.
   */
  attackArmyStrength?: number;
  /** HudSnapshot.attackArmyInfantry: the not-ready line blames infantry only when most of the force is (playtest 13). */
  attackArmyInfantry?: number;
  /** HudSnapshot.armyMix: money in each kind of unit, so that Train offers what the army lacks. */
  armyMix?: ArmyMix;
  radar: RadarStatus;
  /** Power use above output: production runs at half speed, defences fire at half rate and the radar is off. */
  lowPower?: boolean;
  /**
   * Spare power (output minus use, counting sites still going up); null when unknown. A step or goal
   * whose building would push it below zero asks for a Power Plant first (playtest 7: the guided Tech
   * Center goal led straight into low power).
   */
  powerSpare?: number | null;
  enemyDirection: string | null;
  /** Every enemy left has lost its base: the final order points at its last units. */
  enemyRemnantsOnly?: boolean;
  /** HudSnapshot.fight: shots are falling on the base or on the army. The line is about that, and what to build waits. */
  fight?: 'base' | 'harvester' | 'army' | null;
  /** HudSnapshot.engaged: units in a fight far from home that nobody leads. */
  engaged?: number;
  /** HudSnapshot.comingHome: units called back that are still on the way. */
  comingHome?: number;
  /** Sends them on at the enemy base. */
  onPressOn?: () => void;
  /** HudSnapshot.defenders: units elsewhere that one press calls to the base under fire. */
  defenders?: number;
  /** Units that follow the one the player drives. */
  withYou?: number;
  onDefend?: () => void;
  touch: boolean;
  /** Phones: the minimap opens from the Map button, not on the battlefield. */
  minimapInDrawer?: boolean;
  /** Simple controls (desktop): a left-click on the ground already sends the selected units. */
  simple?: boolean;
  /** The nation's MCV: on the field, queued in a factory, or none (for the no-yard advice). */
  mcv?: 'field' | 'queued' | 'none';
  /** HudSnapshot.mcvDeploying: DEPLOY MCV was pressed and the MCV is on its way (the spare-MCV row goes). */
  mcvDeploying?: boolean;
  /** HudSnapshot.derrickOrder: the optional Oil Derrick row (polish loop 68), shown after the first Power Plant. */
  derrick?: DerrickOrder;
  /** One-tap Capture: the Engineer with the shortest walk heads for the nearest neutral Oil Derrick. */
  onCaptureDerrick?: () => void;
  /** Banked funds: a large bank gets a 'spend it' suggestion (playtest 9: $23,000 unspent by 9:30). */
  credits?: number;
  /** Harvest income per minute (null early): low income puts expanding first. */
  incomePerMin?: number | null;
  /** Match clock in seconds (HudSnapshot.elapsedSeconds): keeps the NEXT GOAL steady (heldLateGoal). */
  elapsedSeconds?: number;
  /** HudSnapshot.enemyDefences: known enemy defence structures (the ATTACK size grows with them); null: unscouted. */
  enemyDefences?: number | null;
  /** HudSnapshot.enemyBuildingsKnown: the running ATTACK's line says how many are left (playtest 12). */
  enemyBuildingsKnown?: number | null;
  /** One-tap Scout while the enemy base is unscouted: one fast unit heads there (polish loop 58). */
  onScout?: () => void;
  /** Start folded into the 'Orders ›' chip (a veteran who never chose, polish loop 62). */
  initialHidden?: boolean;
  /** Wide HUD: the current step as one line in the command bar; pressing it opens the whole list above. */
  dock?: boolean;
}) {
  const [hidden, setHidden] = useState(initialHidden);
  const armyKey = useArmyKey();
  /** Phones: tap the order line to show it whole / collapse it (null = default: one line). */
  const [expandedPref, setExpanded] = useState<boolean | null>(null);
  /** The NEXT GOAL shown and the game second it appeared (heldLateGoal keeps it steady). */
  const [heldGoal, setHeldGoal] = useState<{ key: string; since: number } | null>(null);
  // A finished step stays finished (losing the Power Plant later must not un-tick the opening).
  const [ticked] = useState(() => new Set<string>());
  const owned = (id: string) => structures.find((s) => s.id === id)?.owned ?? 0;
  const building = (id: string) => (structures.find((s) => s.id === id)?.constructingCount ?? 0) > 0;
  // Shared nation: the lock text of a job another seat holds ("Held by Ben (Premier)"), null when it is
  // this seat's own. Units and structures missing from the lists count as this seat's.
  const heldText = (b: { permitted: boolean; heldBy: string | null } | undefined) => (b && !b.permitted ? (b.heldBy ?? 'Held by another commander') : null);
  const structureHeld = (id: string | undefined) => heldText(id ? structures.find((s) => s.id === id) : undefined);
  /** The Power Plant's duty is the Premier's alone, as is SELL. */
  const baseHeld = structureHeld('power_plant');
  const mcvHeld = heldText(units.find((u) => u.id === MCV_UNIT_ID));
  const harvesterHeld = heldText(units.find((u) => u.harvester));
  const engineerHeld = heldText(units.find((u) => u.id === 'engineer'));
  // Mining Command may train the armed Recon Buggy: the army belongs to whoever trains the tanks.
  const armyHeld = heldText([...units, ...factoryUnits].find((u) => u.warhead === 'cannon'));
  const advice = seatAdvice({ army: !armyHeld, mining: !harvesterHeld, base: !baseHeld, superweapon: structures.some((s) => s.id === 'superweapon_site' && s.permitted) });
  /** Low power with a plant already going up: the line says so instead of asking for another. */
  const powerLowText = building('power_plant') ? POWER_LOW_UNDERWAY : baseHeld ? `Power low: ${waitingForText(baseHeld, 'build a Power Plant')}` : POWER_LOW;
  const done: boolean[] = [];
  for (const s of STEPS) {
    const state: OrdersState = { owned, armyCount, radar, harvesters, refineryRoom, earlierDone: done.every(Boolean) };
    if (s.done(state)) ticked.add(s.key);
    done.push(ticked.has(s.key));
  }
  /** The structure a step asks for (the radar step: the Radar itself until one stands). */
  const stepStructure = (i: number) => STEPS[i].structure ?? (STEPS[i].key === 'radar' && owned('radar') === 0 ? 'radar' : undefined);
  /** An open step whose structure is going up: it shows as under way, not as the current order. */
  const underway = STEPS.map((_, i) => {
    const id = stepStructure(i);
    // The second Power Plant step is not under way while the first plant is (one site, one step).
    return !done[i] && id !== undefined && building(id) && !STEPS.some((_t, j) => j < i && !done[j] && stepStructure(j) === id);
  });
  // Construction runs in parallel (polish loop 33: the orders waited for each building to finish, about
  // 20 s of idle opening): the current order is the first open step not already under way; when every
  // open step is going up, the first of them (its hint says so).
  const firstOpen = done.indexOf(false);
  /** The lock text of a step another seat does, else null (a Radar without power waits for a Power Plant). */
  const stepHeld = (i: number) =>
    STEPS[i].key === 'army' ? armyHeld : STEPS[i].key === 'harvester2' ? harvesterHeld : structureHeld(stepStructure(i) ?? 'power_plant');
  /** The army's first units need a Barracks or a War Factory that another seat has yet to build. */
  const noArmyProducer = !!structureHeld('barracks') && owned('barracks') === 0 && owned('war_factory') === 0;
  // The second harvester comes from the War Factory: until one stands, the orders move past it. They
  // also move past the steps other seats of the nation do.
  const blocked = STEPS.map((s, i) => (s.key === 'harvester2' && owned('war_factory') === 0) || (s.key === 'army' && noArmyProducer) || !!stepHeld(i));
  const firstFree = done.findIndex((ok, i) => !ok && !underway[i] && !blocked[i]);
  const next = firstFree === -1 ? firstOpen : firstFree;
  // Every open step is going up (playtest 8: placing the Radar while the second plant built flipped the
  // phone line back to 'Build a second Power Plant' with no button): the line says what is building.
  const allUnderway = firstFree === -1 && firstOpen !== -1 && underway[firstOpen];
  const underwayNames = allUnderway
    ? STEPS.map((_, i) => (underway[i] ? structures.find((x) => x.id === stepStructure(i))?.name : undefined)).filter((n): n is string => !!n)
    : [];
  const force = attackArmyCount ?? armyCount;
  // Opening done but the army is gone (playtest 7: the ATTACK order stayed up after a wipe): rebuild first.
  const rebuild = next === -1 && force === 0 && !armyHeld;
  // Polish loop 37: ATTACK launched with any army (even one unit) though the wipe lesson says 10+.
  // Below attackReadyUnits it stays clickable but amber, offers Train, and asks for a second tap.
  // Playtest 10 (phone): through the whole assault the order still said 'press ATTACK' with a live
  // 'ATTACK (8/10)' button, as if the attack had never started. While it runs, the order follows it.
  const attackRunning = next === -1 && !rebuild && !!attackUnderway && attackUnderway.live > 0;
  // Polish loop 51 (playtest 9: 28 units died in ~70 s with no way out offered): a losing push can be pulled back.
  const losing = attackRunning && !!attackUnderway && !!onRecall && attackUnderway.losing;
  const runningWhy = losing ? RECALL_WHY : ATTACK_UNDERWAY_WHY;
  // Playtest 11: sized by the enemy defences seen so far (an 18-unit push died to 7 Gun Turrets).
  const readyAt = attackReadyUnits(enemyDefences, wipedPushMax, enemyArmySeen, enemyLevel, enemyWorn);
  const strength = attackArmyStrength ?? force;
  /** Too light to go anywhere: train first, whatever the operation asks for. */
  const light = next === -1 && !armyHeld && !rebuild && !attackRunning && strength < readyAt;
  const smallForce = light && !goalOrder;
  /** Called back a moment ago: Attack would turn them round again. */
  const homeward = comingHome > 0 && !attackRunning && strength < readyAt * CLEARLY_STRONGER;
  const [confirmAttack, setConfirmAttack] = useState(false);
  useEffect(() => {
    if (!confirmAttack) return;
    const t = setTimeout(() => setConfirmAttack(false), 4000);
    return () => clearTimeout(t);
  }, [confirmAttack]);
  // Playtest 7 (phone): one tap left every later step expanded, up to 7 lines over the map. A new
  // order starts as one line again.
  const stepKey = `${next}:${rebuild}:${attackRunning}`;
  const [expandedFor, setExpandedFor] = useState(stepKey);
  if (expandedFor !== stepKey) {
    setExpandedFor(stepKey);
    // The wide HUD's list stays open until the player closes it: it covers no build ground there.
    if (!dock) setExpanded(null);
  }
  const expanded = !dock && (expandedPref ?? false);
  const brief = !dock && !expanded;
  const listOpen = dock && (expandedPref ?? false);
  // No Construction Yard (sold or lost): nothing can be built until the MCV deploys.
  const noYard = structures.length > 0 && structures.every((s) => s.reason === 'Requires Construction Yard');
  /** A structure the player can start placing right now (not already going up). */
  const buildable = (id: string | undefined) => {
    const b = id ? structures.find((x) => x.id === id) : undefined;
    return b && b.available && b.permitted && !building(b.id) ? b.id : null;
  };
  /** It could be started but for the money. */
  const short = (b: HudStructureButton | undefined) => (b && b.permitted && !b.available && b.reason === 'Insufficient funds' && !building(b.id) ? b : null);
  /** What a locked structure ('Requires Radar Dome') waits for: the first missing building that money alone can start. */
  const missingFor = (id: string | undefined): HudStructureButton | null => {
    const b = id ? structures.find((x) => x.id === id) : undefined;
    if (!b || b.available || !b.reason?.startsWith('Requires ') || b.reason === 'Requires Construction Yard') return null;
    for (const name of b.reason.replace(/^Requires /, '').split(/,\s*/)) {
      const pre = structures.find((x) => x.name === name);
      if (!pre) continue;
      if (buildable(pre.id) || short(pre)) return pre;
      const deeper = missingFor(pre.id);
      if (deeper) return deeper;
    }
    return null;
  };
  /** ...and that can be started now. */
  const prereqOf = (id: string | undefined): HudStructureButton | null => {
    const pre = missingFor(id);
    return pre && buildable(pre.id) ? pre : null;
  };
  /** 'Ben (Premier) builds the Barracks': a missing prerequisite of `id` that another seat builds, else null. */
  const prereqHeldText = (id: string | undefined): string | null => {
    const reason = structures.find((x) => x.id === id)?.reason;
    if (!reason?.startsWith('Requires ')) return null;
    for (const name of reason.replace(/^Requires /, '').split(/,\s*/)) {
      const pre = structures.find((x) => x.name === name);
      const held = heldText(pre);
      if (pre && held && !building(pre.id)) return `${waitingForText(held, `build ${withArticle(pre.name)}`)}.`;
    }
    return null;
  };
  /** A power consumer the grid cannot carry: its order turns into 'build a Power Plant first'. */
  const overloads = (id: string | undefined) => {
    const b = id ? structures.find((x) => x.id === id) : undefined;
    return !!b && powerSpare !== null && b.power < 0 && powerSpare + b.power < 0;
  };
  // Playtest 10: powerSpare already counts the draw of sites going up, so a site under construction
  // was subtracted twice and its goal asked for an unneeded Power Plant. A site already placed is not checked.
  const powerFirst = (id: string | undefined) => (id && !building(id) && overloads(id) ? buildable('power_plant') : null);
  /** The step's line while the grid cannot carry its building. */
  const stepPowerText = (i: number) => {
    const b = structures.find((x) => x.id === stepStructure(i));
    return b && powerFirst(b.id) ? `Build a Power Plant: ${withArticle(b.name)} needs ${-b.power} power` : null;
  };
  // Harvesters bring the money in loads, so the bank stands still between two of them: the wait is counted down from the last one.
  const [bank, setBank] = useState({ credits, since: elapsedSeconds });
  if (bank.credits !== credits) setBank({ credits, since: elapsedSeconds });
  /** About how long (seconds) until `cost` is there, what the queues still take included; null without an income. */
  const secondsTo = (cost: number) =>
    incomePerMin ? Math.max(0, ((cost - uncommittedCredits(credits, units)) * 60) / incomePerMin - (elapsedSeconds - bank.since)) : null;
  /** Queued units that still have to be paid for (each is when it starts). */
  const unpaid = units.reduce((n, u) => n + Math.max(0, u.queued - (u.progress !== null && !u.waitingForFunds ? 1 : 0)), 0);
  /** What the line says while the money for something is still coming in. */
  const saveText = (item: { name: string; cost: number }, order?: string, have = credits) => savingText(item.name, item.cost, have, order, brief, secondsTo(item.cost), unpaid);
  const stepSaveText = (i: number) => {
    const b = noYard ? null : short(structures.find((x) => x.id === stepStructure(i)));
    return b && saveText(b);
  };
  const stepBuild = (i: number) => (noYard ? null : (powerFirst(stepStructure(i)) ?? buildable(stepStructure(i))));
  // After the checklist: the next build goal (Tech Center, Superweapon Site, a second Refinery).
  // Polish loop 51: the base field running out (a forecast, before income falls) puts expanding first,
  // and once the opening is past the War Factory it shows as an extra row before the checklist is done.
  const oreLowNow = oreLow && owned('refinery') > 0;
  const incomeLow = (incomePerMin !== null && incomePerMin < LOW_INCOME_PER_MIN && owned('refinery') > 0) || oreLowNow;
  // It outranks the opening only when it can be done: an MCV waits for the Tech Center, which the next steps lead to.
  const canExpand = refineryRoom !== false || mcv !== 'none' || !!units.find((u) => u.id === MCV_UNIT_ID)?.available;
  const oreEarly = oreLowNow && canExpand && next > STEPS.findIndex((x) => x.key === 'war_factory');
  const exists = (id: string) => structures.some((x) => x.id === id);
  /** A building that trains the army is gone: nothing of the opening asks for it again. */
  const producerLost = !noYard && ['war_factory', 'barracks'].some((id) => ticked.has(id) && owned(id) === 0 && exists(id) && !structureHeld(id));
  const goalRaw = next === -1 || oreEarly || producerLost ? nextLateGoal(owned, exists, incomeLow, oreLowNow, next === -1 && enemyArmySeen > strength, leadUnit, (attackRunning || rebuild || light) && !building('superweapon_site'), producerLost) : null;
  const goalPick = heldLateGoal(heldGoal, goalRaw, elapsedSeconds, owned, exists, oreLowNow, building);
  if ((goalPick?.key ?? null) !== (heldGoal?.key ?? null)) setHeldGoal(goalPick ? { key: goalPick.key, since: elapsedSeconds } : null);
  const lateGoal = next === -1 ? goalPick : goalPick && (goalPick.key === 'expand' || isRebuildGoal(goalPick.key)) ? goalPick : null;
  /** Phones in the opening: the one line is the expand order while the base ore runs out. */
  const orePhone = next !== -1 && !!lateGoal;
  // Playtest 8: the starting spare MCV sat idle all match. Once the opening is done, suggest it.
  // Playtest 12: the row stayed while the MCV was already driving to deploy.
  const spareMcv = next === -1 && !noYard && mcv === 'field' && !mcvDeploying && !!onDeployMcv && !mcvHeld;
  const latePowerFirst = lateGoal ? !building(lateGoal.structure) && overloads(lateGoal.structure) : false;
  // Playtest 9: the Radar Dome was razed after its step was ticked, and the Tech Center goal showed
  // '(Requires Radar Dome)' with no button. Its missing prerequisite gets the BUILD instead.
  const latePrereq = lateGoal && !latePowerFirst && !building(lateGoal.structure) ? prereqOf(lateGoal.structure) : null;
  const lateBuild = lateGoal ? (latePowerFirst ? buildable('power_plant') : (buildable(lateGoal.structure) ?? latePrereq?.id ?? null)) : null;
  const lateButton = lateGoal ? structures.find((x) => x.id === lateGoal.structure) : undefined;
  const lateReason = lateButton && !lateButton.available ? (lateButton.reason ?? null) : null;
  const latePrereqText = latePrereq && lateButton ? `Build ${withArticle(latePrereq.name)} first: the ${lateButton.name} needs one.` : null;
  const expandNoRoom = lateGoal?.key === 'expand' && refineryRoom === false && !latePowerFirst && !latePrereq;
  /** The late goal's lock text when another seat does it (no room by ore: the MCV's holder). */
  const lateHeld = !lateGoal ? null : expandNoRoom ? mcvHeld : structureHeld(lateGoal.structure);
  const latePowerText = baseHeld ? `It needs more power than you have spare. ${waitingForText(baseHeld, 'build a Power Plant first')}.` : null;
  const goalWhyText = lateGoal?.key === 'lead' ? (leadUnit?.why ?? '') : (lateGoal?.why ?? '');
  const lateWhy = lateGoal ? (latePrereqText ?? (expandNoRoom ? (mcvHeld ? 'No fresh ore in reach of your base.' : expandNoRoomWhy(mcv === 'field')) : goalWhyText)) : null;
  // The goal's headline: the expand goal names what to do now (no room: the MCV route, as its why and the
  // stalled-harvester notice say; two refineries already: not 'a second').
  const lateGoalText = !lateGoal ? '' : lateGoal.key === 'expand' ? expandGoalText(expandNoRoom, mcv === 'field', owned('refinery')) : lateGoal.text;
  const lateText = lateHeld ? waitingForText(lateHeld, jobOf(lateGoalText)) : lateGoalText;
  // The order on screen: on low power the Power Plant comes first (the phone line says so too).
  const shownBuild = hidden || noYard ? null : lowPower ? buildable('power_plant') : next === -1 ? (expandNoRoom ? null : lateBuild) : stepBuild(next);
  // Army step: a combat unit that can be queued now.
  // Playtest 5: always the cheapest meant five riflemen even with a War Factory up (they lost to a few
  // tanks). Polish loop 26: the War Factory's cheapest armed unit is the Recon Buggy, a scout that small
  // arms make weak against armour, so its cheapest main-line unit (cannon warhead: a battle tank, or a
  // country's unique tank) comes first ("Tanks win battles"), then its cheapest armed unit, then any.
  const cheapest = (list: readonly HudUnitButton[]) =>
    list.filter((u) => u.available && u.permitted && u.matchup !== null && u.strength !== 0).reduce<HudUnitButton | null>((best, u) => (!best || u.cost < best.cost ? u : best), null);
  const lineUnit = (list: readonly HudUnitButton[]) => cheapest(list.filter((u) => u.warhead === 'cannon'));
  // Polish loop 38: while the War Factory is still going up its units are not available yet, and the
  // Barracks fallback offered 'TRAIN 5 RIFLEMEN' (an infantry army that ticked the step off and lost to
  // tanks). Wait for the factory instead; the Barracks fallback stays for a nation with no factory at all.
  /** The tank that only the money is missing for: it is waited for. A buggy in its place dies to the first turret and takes the money for it. */
  const tankShort = lineUnit(factoryUnits)
    ? null
    : factoryUnits.reduce<HudUnitButton | null>((best, u) => (u.warhead === 'cannon' && u.permitted && u.reason === 'Insufficient funds' && (!best || u.cost < best.cost) ? u : best), null);
  const factoryPick = lineUnit(factoryUnits) ?? (tankShort ? null : cheapest(factoryUnits));
  // Playtest 11: with money piling up, the surplus and rebuild Train still offered Light Tanks after
  // Heavy Tanks were unlocked. A big bank buys the factory's strongest main-line unit.
  const priciest = (list: readonly HudUnitButton[]) =>
    list.filter((u) => u.available && u.permitted && u.matchup !== null).reduce<HudUnitButton | null>((best, u) => (!best || u.cost > best.cost ? u : best), null);
  const richPick = credits >= SURPLUS_CREDITS ? (priciest(factoryUnits.filter((u) => u.warhead === 'cannon')) ?? factoryPick) : factoryPick;
  const siegeUnit = cheapest(factoryUnits.filter((u) => u.warhead === 'he_shell'));
  const queuedCombat = units.reduce((n, u) => (u.matchup !== null && !u.harvester ? n + u.queued : n), 0);
  const queuedFoot = units.reduce((n, u) => (u.infantry && u.matchup !== null ? n + u.queued : n), 0);
  const defencesAhead = lastAttackLostToDefences || (enemyDefences ?? 0) > 2;
  // Tanks first, then rockets, artillery and a few riflemen: one cheap unit over and over fell to the first turret.
  const inFactory = new Set(factoryUnits.map((u) => u.id));
  const options = units.flatMap((u) => (u.warhead !== null && !u.harvester && u.strength !== 0 && (inFactory.has(u.id) || u.infantry || u.id === leadUnit?.unitId) ? [{ ...u, warhead: u.warhead, strength: u.strength ?? 1, infantry: !!u.infantry, lead: u.id === leadUnit?.unitId, available: u.available && u.permitted }] : []));
  const training = { rich: credits >= SURPLUS_CREDITS, factory: owned('war_factory') > 0, defences: enemyDefences ?? 0, leadShare: leadUnit?.share };
  const mixed = nextToTrain(options, armyMix, { ...training, footEnough: enoughFoot(force + queuedCombat, attackArmyInfantry + queuedFoot) });
  const mixPick = units.find((u) => u.id === mixed?.id) ?? null;
  const awaitFactory = !factoryPick && !tankShort && building('war_factory');
  // A refinery with no harvester earns nothing (its free harvester comes once): say so and offer one.
  const noHarvester = owned('refinery') > 0 && harvesters === 0;
  // Playtest 10: with no harvester the army TRAIN buttons spent the last funds below the harvester's
  // price and income stayed at $0. The harvester comes first: no army Train until one is back.
  /** A goal that comes before more units: the building of the nation's best unit, or one that was lost. */
  const urgentGoal =
    lateGoal && !lateHeld && !noYard && !building(lateGoal.structure) &&
    (isRebuildGoal(lateGoal.key) || (lateGoal.key === 'expand' && oreLowNow && !expandNoRoom && !!buildable(lateGoal.structure)) || (lateGoal.key === 'lead' && light && !fight && strength >= readyAt * SAVE_FROM_SHARE))
      ? lateGoal
      : null;
  const urgentSite = urgentGoal ? structures.find((x) => x.id === (latePowerFirst ? 'power_plant' : (missingFor(urgentGoal.structure)?.id ?? urgentGoal.structure))) : undefined;
  /** What it takes first (a Power Plant, a missing building, itself), where money alone is wanting. */
  const savingFor = urgentSite && (buildable(urgentSite.id) || short(urgentSite)) ? urgentSite : null;
  /** Its price, with the goal's own where another building comes first. */
  const savingCost = savingFor ? savingFor.cost + (savingFor.id !== lateGoal?.structure ? (lateButton?.cost ?? 0) : 0) : 0;
  const urgentText =
    savingFor && lateGoal && lateButton
      ? saveText(
          savingFor,
          savingFor.id === lateGoal.structure
            ? lateText
            : latePowerFirst
              ? `Build a Power Plant: ${withArticle(lateButton.name)} needs ${-lateButton.power} power`
              : `Build ${withArticle(savingFor.name)}, then ${withArticle(lateButton.name)}`,
          short(savingFor) ? credits : savingFor.cost,
        )
      : null;
  /** Money that no queued unit waits for. */
  const spare = uncommittedCredits(credits, units);
  const wantedUnit =
    !noHarvester && !armyHeld && ((next >= 0 && STEPS[next].key === 'army') || rebuild || light)
      ? (rebuild || light ? (awaitFactory ? factoryPick : mixPick) : (factoryPick ?? (awaitFactory || tankShort ? null : cheapest(units))))
      : null;
  // While the building is saved for, only what is left over goes into units.
  const trainUnit = wantedUnit && savingFor && spare - savingCost < wantedUnit.cost ? null : wantedUnit;
  /** The nation's own building is still to come: a long queue would swallow the money for it, so no more is queued than pays off soon. */
  const leadToCome = !!leadUnit?.structureId && !noYard && exists(leadUnit.structureId) && owned(leadUnit.structureId) === 0 && !building(leadUnit.structureId);
  const soon = savingFor ? -savingCost : ((incomePerMin ?? 0) * SOON_S) / 60;
  const payable = leadToCome && trainUnit ? Math.max(1, Math.floor((spare + soon) / trainUnit.cost)) : Infinity;
  // The army step's Train queues what the step still needs (counting combat units already queued),
  // up to 5 per tap (the sim's MAX_BUILD_COUNT; the controller trims it to the queue room).
  const queuedArmy = queuedCombat;
  // 0 once the queue covers the step: the button turns into a disabled "Training… n queued".
  const queuedStrength = units.reduce((n, u) => (u.matchup !== null && !u.harvester ? n + u.queued * (u.strength ?? 1) : n), 0);
  /** What is still to be trained for an attack; a unit that only the money is missing for counts, so that the number does not jump with the bank. */
  const plan = light
    ? armyPlan(options.map((o) => ({ ...o, available: o.permitted && (o.available || o.reason === 'Insufficient funds') })), armyMix, readyAt - strength - queuedStrength, { ...training, units: force + queuedCombat, infantry: attackArmyInfantry + queuedFoot })
    : [];
  const trainCount =
    light || rebuild
      ? Math.min(strengthTrainCount(readyAt, strength, queuedStrength, trainUnit?.strength ?? 1), payable)
      : armyTrainCount(ARMY_GOAL, armyCount, queuedArmy);
  const percent = readyPercent(strength, readyAt);
  const buildUp: BuildUp =
    plan.length === 0
      ? queuedCombat > 0 ? { kind: 'queue' } : null
      : trainUnit && trainCount > 0 && onTrain
        ? { kind: 'press' }
        : moneyFor(plan[0], Math.max(1, strengthTrainCount(readyAt, strength, queuedStrength, plan[0].strength)));
  const harvesterButton = noHarvester ? (units.find((u) => u.harvester) ?? null) : null;
  // The second-harvester step's one-tap Train (polish loop 62), the same button as the replacement's.
  const harvesterStep = next >= 0 && STEPS[next].key === 'harvester2' && !noYard ? (units.find((u) => u.harvester && u.permitted) ?? null) : null;
  // Playtest 13: after TRAIN HARVESTER the funds dropped to $85 and the order flipped back to 'sell a
  // building to afford one' while it was already building. A queued harvester is on its way.
  const harvesterQueued = !!harvesterButton && harvesterButton.queued > 0;
  const harvesterUnit = harvesterButton && !harvesterQueued && harvesterButton.available && harvesterButton.permitted ? harvesterButton : null;
  // Playtest 8: with the Barracks lost too, the War Factory is locked: name what to rebuild first.
  const factoryBtn = structures.find((x) => x.id === 'war_factory');
  const factoryPrereq =
    factoryBtn && !factoryBtn.available && factoryBtn.reason?.startsWith('Requires ') && factoryBtn.reason !== 'Requires Construction Yard'
      ? factoryBtn.reason.replace(/^Requires /, '')
      : null;
  // Playtest 10: the harvester cost more than the bank and income was $0: the only way out is selling.
  const harvesterBroke = !!harvesterButton && !harvesterQueued && !harvesterButton.available && harvesterButton.reason === 'Insufficient funds' && owned('war_factory') > 0;
  /** What goes first. The factory that trains it and the refinery it drives to stay. */
  const harvesterSpare = harvesterBroke && harvesterButton ? toSell(structures, harvesterButton.cost - credits, ['refinery', 'war_factory']) : null;
  /** No factory to train one in: a refinery costs no more, needs less and brings a harvester. */
  const refineryBtn = structures.find((x) => x.id === 'refinery');
  const harvesterByRefinery = noHarvester && !harvesterQueued && !noYard && owned('war_factory') === 0 && !building('war_factory') && refineryRoom !== false && !!(buildable('refinery') ?? short(refineryBtn));
  const harvesterText = harvesterQueued
    ? HARVESTER_IN_PRODUCTION
    : harvesterByRefinery
    ? NO_HARVESTER_REFINERY
    : harvesterBroke && harvesterButton
    ? baseHeld
      ? `No harvester and too little money: ${waitingForText(baseHeld, 'sell a building')}`
      : noHarvesterBrokeText(harvesterButton.cost, credits, harvesterSpare?.name)
    : harvesterButton && owned('war_factory') > 0 ? (harvesterHeld ? `No harvester: ${waitingForText(harvesterHeld, 'train one')}` : NO_HARVESTER_TRAIN)
    : structureHeld('war_factory') ? `No harvester: ${waitingForText(structureHeld('war_factory'), `build ${factoryPrereq ? `${withArticle(factoryPrereq)}, then ` : ''}a War Factory`)}` : factoryPrereq ? `No harvester: build ${withArticle(factoryPrereq)}, then a War Factory to replace it` : NO_HARVESTER_FACTORY;
  // No harvester to train: BUILD the War Factory, or what it waits for, in one tap.
  const harvesterBuild = noHarvester && !harvesterQueued && !harvesterButton?.available && owned('war_factory') === 0
    ? ((harvesterByRefinery ? buildable('refinery') : null) ?? buildable('war_factory') ?? (factoryPrereq ? buildable(structures.find((x) => x.name === factoryPrereq)?.id) : null))
    : null;
  const stalled = !noHarvester && harvestersStalled > 0;
  // Playtest 9 (phone): the refinery step stays ticked, so a razed refinery (income $0) left the order
  // on 'Build a second Power Plant'. Rebuilding it comes first, with its own BUILD.
  const noRefinery = !noYard && ticked.has('refinery') && owned('refinery') === 0 && !building('refinery');
  const refineryBuild = noRefinery ? (buildable('refinery') ?? prereqOf('refinery')?.id ?? null) : null;
  const refineryPre = noRefinery && !buildable('refinery') ? prereqOf('refinery') : null;
  const refineryHeld = structureHeld('refinery');
  // Loop 100: 'rebuild your Ore Refinery' stood there without a button while 17 queued tanks spent the last money.
  /** What a new refinery waits for itself. */
  const refineryFirst = noRefinery ? (missingFor('refinery') ?? undefined) : undefined;
  const brokeFor = noYard || baseHeld ? null : noRefinery ? (short(refineryBtn) ?? (refineryBtn && short(refineryFirst) ? refineryBtn : null)) : noHarvester && !harvesterQueued && owned('war_factory') === 0 && !harvesterBuild ? (short(refineryBtn) ?? short(factoryBtn)) : null;
  const brokeCost = brokeFor ? brokeFor.cost + (brokeFor === refineryBtn && noRefinery ? (short(refineryFirst)?.cost ?? 0) : 0) : 0;
  const queuedUnits = units.reduce((n, u) => n + u.queued, 0);
  const way = brokeFor ? wayOut(brokeCost, credits, onCancelQueues ? queuedUnits : 0, raisable(structures)) : null;
  const toSpare = way === 'sell' ? toSell(structures, brokeCost - credits) : harvesterSpare;
  const noIncome = (ticked.has('refinery') && owned('refinery') === 0 && !building('refinery')) || (harvesters === 0 && !harvesterQueued);
  const spentNow = noIncome && force === 0 && queuedUnits === 0 && mcv === 'none' && !armyHeld && !baseHeld && units.every((u) => !u.available || u.cost > credits);
  const [spentSince, setSpentSince] = useState<number | null>(null);
  if (spentNow !== (spentSince !== null)) setSpentSince(spentNow ? elapsedSeconds : null);
  const beaten = !!onGiveUp && spentNow && spentSince !== null && elapsedSeconds - spentSince >= BEATEN_SECONDS;
  const mayAttack = !!onAttack && force > 0 && !armyHeld && !(attackUnderway && attackUnderway.live > 0);
  const lastPush = (way === 'sell' || (harvesterBroke && !baseHeld)) && mayAttack && strength >= readyAt * LAST_PUSH_SHARE && strength > enemyArmySeen;
  const wayText = brokeFor && way ? wayOutText(way, withArticle(brokeFor.name), brokeCost, credits, queuedUnits, toSpare?.name) : null;
  const brokeText = wayText && lastPush ? { ...wayText, why: LAST_PUSH_WHY } : wayText;
  const refineryLine = brokeText ? brokeText.text : refineryHeld ? `No income: ${waitingForText(refineryHeld, 'rebuild the Ore Refinery')}` : NO_REFINERY;
  const refineryHint = brokeText
    ? brokeText.why
    : refineryHeld
    ? `Your funds stop without one. ${advice}`
    : !refineryBuild && prereqHeldText('refinery')
    ? `Your funds stop without one. ${prereqHeldText('refinery')}`
    : refineryPre
    ? `Your funds stop without one. Build ${withArticle(refineryPre.name)} first, then the Ore Refinery.`
    : 'Your funds stop without one. Press Build: it goes up next to ore.';
  // Playtest 9: funds piled up to $23,000 while one War Factory trained. A large bank once the army is
  // under way gets a way to spend it: a second War Factory, else a batch of tanks.
  const armyStep = STEPS.findIndex((x) => x.key === 'army');
  // Playtest 10: 'Funds piling up: spend them' showed while saving for the $5,000 Superweapon Site the
  // Next goal asked for. Money the shown goal still needs is not surplus.
  // While the army fights, reinforcements come before the building.
  const led = withYou >= LED_UNITS;
  const goalSaving = !attackRunning && !led && lateGoal && lateButton && lateButton.permitted && !building(lateGoal.structure) ? lateButton.cost : 0;
  const surplus =
    !noYard &&
    !noRefinery &&
    !noHarvester &&
    !lowPower &&
    uncommittedCredits(credits, units) - goalSaving >= SURPLUS_CREDITS &&
    (next === -1 || next >= armyStep);
  // Playtest 11: a second War Factory the grid cannot carry drove power LOW (production at half speed),
  // so the surplus row offers the Power Plant it needs first.
  // Polish loop 61: with Repeat on in both War Factories and still twice the surplus banked, the money
  // needs a third factory to go anywhere.
  const repeatOverflow = owned('war_factory') === 2 && !!richPick?.repeat && uncommittedCredits(credits, units) - goalSaving >= 2 * SURPLUS_CREDITS;
  const moreFactories = owned('war_factory') === 1 || repeatOverflow;
  const surplusFactoryPower = surplus && moreFactories && !building('war_factory') && overloads('war_factory');
  const surplusBuild = surplus && moreFactories ? (surplusFactoryPower ? buildable('power_plant') : buildable('war_factory')) : null;
  const factoryPowerUse = -(structures.find((x) => x.id === 'war_factory')?.power ?? 0);
  // The army step (and a small force's or a lost army's ATTACK row) already offers a capped Train: no
  // second copy below (playtest 10: 'Army lost' and 'Surplus' both showed TRAIN 5 LIGHT TANKS).
  // Playtest 12: during an ATTACK the line said 'Keep training' with no Train button, and both War
  // Factories sat empty while $3,600 piled up. While it runs, the attack row tops the queue up to 5,
  // once the money for the shown goal is kept back.
  const keepTrainUnit =
    (attackRunning || (led && next === -1 && !armyHeld)) && !noYard && !noRefinery && !noHarvester && !lowPower && owned('war_factory') > 0 && richPick && uncommittedCredits(credits, units) - goalSaving >= richPick.cost
      ? richPick
      : null;
  // Polish loop 61: the cap was 5 for the whole nation, so a second War Factory never got a batch.
  const factories = owned('war_factory');
  const keepTrainCount = surplusTrainCount(queuedArmy, factories);
  // Playtest 13 (phone): with a small force the capped Train turned into 'Training… 5 queued' and the
  // bank piled to $96k with no way to spend it. That row's Train stays the only Train, but the surplus
  // row still offers a War Factory (or its Power Plant), or Keep training (Repeat) on the same unit.
  const armyRowTrain = light || rebuild;
  const surplusUnit =
    surplus && !armyHeld && !surplusBuild && !keepTrainUnit && owned('war_factory') > 0 && STEPS[next]?.key !== 'army'
      ? armyRowTrain
        ? trainUnit && !trainUnit.harvester ? trainUnit : null
        : richPick
      : null;
  const surplusCount = armyRowTrain ? trainCount : surplusTrainCount(queuedArmy, factories);
  const surplusText = `Funds piling up ($${Math.floor(credits).toLocaleString('en-US')}): spend them`;
  const factoryGain = repeatOverflow ? 'A third War Factory trains tanks half as fast again' : 'A second War Factory trains tanks twice as fast';
  const surplusWhy = surplusBuild
    ? surplusFactoryPower
      ? `${factoryGain}, but it uses ${factoryPowerUse} power and you have ${Math.max(0, powerSpare ?? 0)} spare. Build a Power Plant first: press Build.`
      : `${factoryGain}. Press Build.`
    : surplusUnit
      ? `Unspent money does not fight. Queue more ${asked(surplusUnit, 2)}.`
      : 'Unspent money does not fight: train more units.';
  // Repeat keeps the price of what the orders pursue (polish loop 58). Playtest 12: shownBuild is null
  // while that structure is unaffordable, so repeat spent the bank to $44 and the $2,000 Expand refinery
  // never came. A structure refused only for funds is still the goal to save for.
  const wanted = (id: string | undefined) => {
    const b = id ? structures.find((x) => x.id === id) : undefined;
    return b && b.permitted && !building(b.id) && (b.available || b.reason === 'Insufficient funds') ? b.id : null;
  };
  const stepWanted = (i: number) => {
    const id = stepStructure(i);
    return id && !building(id) && overloads(id) ? wanted('power_plant') : wanted(id);
  };
  const lateWanted = lateGoal && !latePrereq ? (latePowerFirst ? wanted('power_plant') : wanted(lateGoal.structure)) : null;
  const saveFor =
    shownBuild ?? (hidden || noYard ? null : lowPower ? wanted('power_plant') : next === -1 ? (expandNoRoom ? null : lateWanted) : stepWanted(next));
  useEffect(() => {
    onNextStructure?.(saveFor);
  }, [onNextStructure, saveFor]);
  useEffect(() => () => onNextStructure?.(null), [onNextStructure]);
  if (structures.length === 0) return null;
  if (hidden) {
    // Polish loop 33: hiding is undoable (one mis-tap lost the newcomer's guide for the whole match).
    // Urgent advice (low power, no harvester, no yard) tints the chip so it is still one tap away.
    const urgent = noYard || noRefinery || noHarvester || stalled || lowPower;
    return (
      <button
        type="button"
        onClick={() => setHidden(false)}
        onPointerUp={onPointerUp}
        aria-label={urgent ? 'Show field orders (urgent advice)' : 'Show field orders'}
        data-keep
        data-tone="main"
        className={`${ORDER_CLASS} ${urgent ? 'text-[var(--warn)] motion-safe:animate-pulse [--bar:var(--warn)]' : ''}`}
      >
        Orders ›
      </button>
    );
  }
  const attack = goalOrder && !rebuild && !attackRunning
    ? (light && goalOrder.then ? buildUpText(percent, buildUp, goalOrder.then) : goalOrder.text)
    : armyHeld && next === -1 && !attackRunning
    ? waitingForText(armyHeld, enemyDirection && enemyDirection !== 'near your base' ? `lead the attack to the ${enemyDirection}` : 'lead the attack')
    : rebuild
    ? REBUILD_ARMY_TEXT
    : attackRunning && attackUnderway
      ? attackUnderway.gathering
        ? gatheringText(attackUnderway)
        : attackUnderwayText(attackUnderway.live, attackUnderway.sent, enemyDirection, enemyBuildingsKnown, enemyRemnantsOnly)
      : smallForce && onAttack
      ? `${buildUpText(percent, buildUp)}. ${winText ?? ATTACK_ORDER_SHORT_TEXT}.`
      : attackOrderText(enemyDirection, touch, simple, enemyRemnantsOnly, !!onAttack, armyKey, winText);
  const canBuildMcv = owned('war_factory') > 0 && owned('tech_center') > 0;
  const mcvJob = mcv === 'field' ? 'deploy the MCV' : mcv === 'queued' ? 'deploy the MCV once it rolls out' : canBuildMcv ? 'build an MCV and deploy it' : null;
  const yardShort = mcvHeld && mcvJob ? waitingForText(mcvHeld, mcvJob) : null;
  const mcvPrice = noYard && mcv === 'none' && canBuildMcv ? units.find((u) => u.id === MCV_UNIT_ID && u.permitted && !u.available && u.reason === 'Insufficient funds')?.cost : undefined;
  const yardOrder = yardShort ? { short: yardShort, long: `No Construction Yard: nothing new can be built. ${advice}` } : noYardOrder(mcv, canBuildMcv, touch, force > 0 && !armyHeld, owned('war_factory') > 0);
  if (mcvPrice !== undefined) yardOrder.short = saveText({ name: 'MCV', cost: mcvPrice });
  const deploy = yardOrder.long;
  /** A step's line: another seat's step says who it waits for. */
  const stepText = (i: number) => {
    const held = stepHeld(i);
    if (!held || underway[i]) return STEPS[i].text;
    return waitingForText(held, STEPS[i].key === 'radar' && !stepStructure(i) ? 'build a Power Plant: the Radar has no power' : jobOf(STEPS[i].text));
  };
  const hint = (i: number) => {
    const s = STEPS[i];
    if (s.structure && noYard) return deploy;
    if (s.structure && building(s.structure)) return 'Under construction…';
    // Shared nation: another seat does this step, so the hint is what this seat can do meanwhile.
    if (stepHeld(i)) return advice;
    const btn = s.structure ? structures.find((x) => x.id === s.structure) : undefined;
    // Its prerequisite is still going up (the order moved on while it builds): say what it waits for.
    if (btn && !btn.available && btn.reason?.startsWith('Requires ') && !noYard) return `${s.why} ${btn.reason}: it unlocks once that is built.${prereqHeldText(btn.id) ? ` ${prereqHeldText(btn.id)}` : ''}`;
    const want = stepStructure(i);
    const wantBtn = want ? structures.find((x) => x.id === want) : undefined;
    if (wantBtn && want && !building(want) && overloads(want) && buildable('power_plant'))
      return `Build a Power Plant first: ${withArticle(wantBtn.name)} uses ${-wantBtn.power} power and you have ${Math.max(0, powerSpare ?? 0)} spare. Press Build.`;
    if (want && !building(want) && overloads(want) && baseHeld && !building('power_plant')) return `${s.why} It would put the base on low power: ask ${dutyHolder(baseHeld)} for a Power Plant first.`;
    // The step's own Build button puts the building up in one press; its build card lets the player pick the ground.
    const pick = stepBuild(i) && onBuild ? 'Press Build' : 'Pick its build card';
    if (s.structure === 'gun_turret')
      return stepBuild(i) && onBuild
        ? `${s.why} Press Build: it goes up facing the enemy.`
        : `${s.why} ${pick}, then ${touch ? 'tap' : 'click'} on the side facing the enemy.`;
    // Playtest 5: a refinery placed on the far side of the base sent its harvester on a long detour.
    if (s.structure === 'refinery')
      return stepBuild(i) && onBuild
        ? `${s.why} Press Build: it goes up next to ore (a short trip means faster income).`
        : `${s.why} ${pick}, then ${touch ? 'tap' : 'click'} between your base and the nearest ore field (short harvester trips).`;
    if (s.structure)
      return stepBuild(i) && onBuild
        ? `${s.why} Press Build: it goes up at your base.`
        : `${s.why} ${pick}, then ${touch ? 'tap' : 'click'} near your base.`;
    // Playtest 8: '4/5 ready' beside a tanks-only line read as if the infantry did not count. They do.
    // Playtest 10: 'Infantry from the Barracks count too' beside a locked AFTER WAR FACTORY read as an
    // order with no button. Units already on the field count (infantry included); new ones are tanks.
    if (s.key === 'army' && awaitFactory) return `${FACTORY_WAIT_HINT} Every unit you train counts, infantry included (not your starting squad): ${Math.min(armyCount, ARMY_GOAL)}/${ARMY_GOAL} ready.`;
    if (s.key === 'army') return `${s.why} ${Math.min(armyCount, ARMY_GOAL)}/${ARMY_GOAL} trained (your starting squad does not count).`;
    if (s.key === 'radar' && radar === 'low_power') return 'Radar is built but unpowered: build a Power Plant.';
    // Playtest 6 phone: the minimap opens from the Map button, so 'switch on the minimap' found nothing on screen.
    if (s.key === 'radar' && minimapInDrawer) return `${s.why} Tap Map to see it.`;
    return s.why;
  };
  const harvesterStepAction =
    harvesterStep && onTrain ? (
      harvesterStep.queued > 0 ? (
        <button type="button" disabled data-tone="go" className={ORDER_CLASS} title="Your harvester is in the War Factory queue">
          Training… 1 queued
        </button>
      ) : (
        <button
          type="button"
          disabled={!harvesterStep.available}
          onClick={() => onTrain(harvesterStep.id, harvesterStep.producerId, 1)}
          data-tone="go" className={ORDER_CLASS}
          title={harvesterStep.available ? `Train ${withArticle(harvesterStep.name)} ($${harvesterStep.cost})` : (harvesterStep.reason ?? `Train ${withArticle(harvesterStep.name)}`)}
        >
          Train<span className="sr-only"> {harvesterStep.name}</span>
        </button>
      )
    ) : null;
  const trainButton = (unit: HudUnitButton, count: number) =>
    !onTrain ? null : count === 0 ? (
      <button key="training" type="button" disabled data-tone="go" className={ORDER_CLASS} title="Enough units are queued">
        Training… {queuedArmy} queued
      </button>
    ) : (
      <button
        key={`train ${unit.id}`}
        type="button"
        onClick={() => onTrain(unit.id, unit.producerId, count)}
        data-tone="go" className={ORDER_CLASS}
        title={count > 1 ? `Train ${count} ${pluralUnit(unit.name, count)} ($${unit.cost} each)` : `Train ${withArticle(unit.name)} ($${unit.cost})`}
      >
        {/* The unit is on the button (playtest 6: 'TRAIN ×5' did not say what it trains). Playtest 12: after
            'Train 5 Light Tanks' the button read 'Train 1 Light Tank', as if the tap had queued one: with
            some already queued it asks for 'more'. */}
        Train {count} {queuedArmy > 0 ? 'more ' : ''}{asked(unit, count)}
      </button>
    );
  const actionButton = (build: string | null, label: string, allowTrain: boolean) =>
    build && onBuild ? (
      <button type="button" onClick={() => onBuild(build)} data-tone="go" className={ORDER_CLASS}>
        Build<span className="sr-only"> {label}</span>
      </button>
    ) : trainUnit && allowTrain ? (
      trainButton(trainUnit, trainCount)
    ) : null;
  // Playtest 7 (phone): while a step's prerequisite is still going up (the orders move on during
  // construction), the step had no BUILD button and no word why. A disabled chip names what it waits for.
  const waitFor = (i: number) => {
    if (STEPS[i].key === 'army' && awaitFactory && !trainUnit) return 'War Factory';
    const id = stepStructure(i);
    const b = id ? structures.find((x) => x.id === id) : undefined;
    return !noYard && b && b.permitted && !b.available && b.reason?.startsWith('Requires ') ? b.reason.replace(/^Requires /, '') : null;
  };
  const waitChip = (i: number) => {
    const w = waitFor(i);
    return w ? (
      <button type="button" disabled data-tone="go" className={ORDER_CLASS} title={`Unlocks once your ${w} is built`}>
        After {w}
      </button>
    ) : null;
  };
  // Playtest 13: 'Build an MCV at your War Factory' was text only; the MCV hid at the end of the sidebar.
  const mcvUnit = (noYard || expandNoRoom) && mcv === 'none' ? (units.find((u) => u.id === MCV_UNIT_ID && u.permitted) ?? null) : null;
  // Nothing left that could win the match: the way out is said here, not looked for in the menu.
  const giveUp = onGiveUp ? (
    <button type="button" onClick={onGiveUp} data-tone={beaten ? 'go' : 'main'} className={ORDER_CLASS} title="Ends the battle as a defeat. You are asked once more.">
      Give up
    </button>
  ) : null;
  const deployAction =
    (noYard || expandNoRoom) && mcv === 'field' && onDeployMcv && !mcvHeld ? (
      <button
        type="button"
        disabled={mcvDeploying}
        onClick={onDeployMcv}
        data-tone="go" className={ORDER_CLASS}
        title={noYard ? 'Your MCV stops and unpacks into a Construction Yard (F)' : 'Drives your MCV to open ground by fresh ore and unpacks it there'}
      >
        {mcvDeploying ? 'MCV on its way' : 'Deploy MCV'}
      </button>
    ) : mcvUnit?.available && onTrain ? (
      <button
        type="button"
        onClick={() => onTrain(mcvUnit.id, mcvUnit.producerId, 1)}
        data-tone="go" className={ORDER_CLASS}
        title={`Train ${withArticle(mcvUnit.name)} ($${mcvUnit.cost.toLocaleString('en-US')})`}
      >
        Train MCV
      </button>
    ) : null;
  const stalledSell = baseHeld ? undefined : onSell;
  const stalledButtons: LineItem[] = [
    !!onShowHarvester && (
      <button type="button" onClick={onShowHarvester} data-tone="go" className={ORDER_CLASS} title="Centre the view on the idle harvester">
        Show
      </button>
    ),
    !!stalledSell && (
      <button type="button" onClick={stalledSell} data-tone="go" className={ORDER_CLASS} title={`Sell mode: ${touch ? 'tap' : 'click'} a building that walls the harvester in`}>
        Sell<span className="sr-only"> a building in the way</span>
      </button>
    ),
  ];
  // Playtest 13: with no refinery room by fresh ore the Expand goal said 'Drive your MCV to a field with
  // ore' while this said 'build a Refinery by fresh ore': both now give the same way out.
  const stalledHint = `Funds stop until it reaches ore. If your buildings wall it in, ${baseHeld ? `ask ${dutyHolder(baseHeld)} to sell` : `press Sell and ${touch ? 'tap' : 'click'}`} one in the way; ${
    refineryRoom === false && mcvHeld ? `if the ore nearby is used up, ask ${dutyHolder(mcvHeld)} to take an MCV to fresh ore.` : refineryRoom !== false && structureHeld('refinery') ? `if the ore nearby is used up, ask ${dutyHolder(structureHeld('refinery'))} for a Refinery by fresh ore.` : refineryRoom === false ? `if the ore nearby is used up: ${expandNoRoomWhy(mcv === 'field').replace(/^No fresh ore in reach of your base\. (.)/, (_m, c: string) => c.toLowerCase())}` : 'if the ore nearby is used up, build a Refinery by fresh ore.'
  }`;
  const lastAttack: LineButton = (
    <button type="button" onClick={onAttack} data-tone="go" className={ORDER_CLASS} title="Send your whole army">
      Attack
    </button>
  );
  const sellOne =
    toSpare && onSellSpare ? (
      <button type="button" onClick={() => onSellSpare(toSpare.id)} data-tone={lastPush || beaten ? 'main' : 'go'} className={ORDER_CLASS} title={`Sells one ${toSpare.name} for up to $${refundOf(toSpare).toLocaleString('en-US')}`}>
        {`Sell ${toSpare.name}`}
      </button>
    ) : null;
  const sellOut = sellOne ? (
    <span className="flex gap-1.5">
      {lastPush && lastAttack}
      {sellOne}
      {giveUp}
    </span>
  ) : null;
  const wayAction =
    way === 'cancel' ? (
      <button type="button" onClick={onCancelQueues} data-tone="go" className={ORDER_CLASS} title="Empties every unit queue and stops Keep training">
        Cancel {queuedUnits} queued
      </button>
    ) : way === 'sell' && sellOut ? (
      sellOut
    ) : way === 'attack' ? (
      <span className="flex gap-1.5">
        {mayAttack && lastAttack}
        {giveUp}
      </span>
    ) : null;
  const harvesterAction = wayAction ? (
      wayAction
    ) : harvesterQueued ? (
      <button type="button" disabled data-tone="go" className={ORDER_CLASS} title="Your harvester is in the War Factory queue">
        Training… 1 queued
      </button>
    ) : harvesterUnit && onTrain ? (
      <button
        type="button"
        onClick={() => onTrain(harvesterUnit.id, harvesterUnit.producerId, 1)}
        data-tone="go" className={ORDER_CLASS}
        title={`Train ${withArticle(harvesterUnit.name)} ($${harvesterUnit.cost})`}
      >
        Train<span className="sr-only"> {harvesterUnit.name}</span>
      </button>
    ) : harvesterBroke && !baseHeld ? (
      (sellOut ?? (
        <span className="flex gap-1.5">
          {mayAttack && lastAttack}
          {giveUp}
        </span>
      ))
    ) : harvesterBuild && onBuild && !noYard ? (
      <button type="button" onClick={() => onBuild(harvesterBuild)} data-tone="go" className={ORDER_CLASS}>
        Build<span className="sr-only"> {structures.find((x) => x.id === harvesterBuild)?.name}</span>
      </button>
    ) : null;
  const refineryAction =
    wayAction ? (
      wayAction
    ) : refineryBuild && onBuild ? (
      <button type="button" onClick={() => onBuild(refineryBuild)} data-tone="go" className={ORDER_CLASS}>
        Build<span className="sr-only"> {structures.find((x) => x.id === refineryBuild)?.name}</span>
      </button>
    ) : null;
  // Polish loop 61: with every queue full, or two War Factories or more, a capped Train batch left
  // money piling up beside a greyed-out button. Repeat keeps every factory building instead.
  // Playtest 13: $33k unspent at the win: each 'Train Heavy Tanks' tap queued only 5. A bank this big
  // gets Keep training (Repeat) at once.
  const bigBank = uncommittedCredits(credits, units) - goalSaving >= 3 * SURPLUS_CREDITS;
  const repeatAction = (u: HudUnitButton, count: number) =>
    !onToggleRepeat ? null : u.repeat ? (
      <button type="button" disabled data-tone="main" className={ORDER_CLASS} title={`${REPEAT_WHY} Turn it off on the unit's build card.`}>
        Repeat on<span className="sr-only">: {pluralUnit(u.name, 2)} training</span>
      </button>
    ) : count === 0 || factories >= 2 || bigBank ? (
      <button type="button" onClick={() => onToggleRepeat(u.id)} data-tone="main" className={ORDER_CLASS} title={REPEAT_WHY}>
        Keep training {asked(u, 2)}
      </button>
    ) : null;
  /** The money the opening still asks for. */
  const openingCost = STEPS.reduce((n, step, i) => {
    if (done[i] || underway[i] || blocked[i]) return n;
    return n + (step.key === 'harvester2' ? (units.find((u) => u.harvester)?.cost ?? 0) : (structures.find((x) => x.id === stepStructure(i))?.cost ?? 0));
  }, 0);
  const idleMoney = spare - (next === -1 ? 0 : openingCost) >= IDLE_CREDITS;
  /** Reinforcements, whatever the line is about: what the army needs, else what money to spare buys. */
  const incomeCost = noHarvester && !harvesterQueued ? (harvesterButton?.cost ?? 0) : noRefinery ? (refineryBtn?.cost ?? 0) : 0;
  const extraUnit = trainUnit ?? (idleMoney && !armyHeld && spare - incomeCost >= (incomeCost ? 0 : IDLE_CREDITS) ? (mixPick ?? richPick ?? cheapest(units.filter((u) => !u.harvester))) : null);
  const extraCount = trainUnit ? trainCount : surplusTrainCount(queuedArmy, factories);
  const trainAction = trainUnit ? trainButton(trainUnit, trainCount) : null;
  // A full queue and money for more than it: keep the producers at it, else one more batch.
  const trainExtra: LineButton | null = !extraUnit ? null : extraCount > 0 || !idleMoney ? trainButton(extraUnit, extraCount) : extraUnit.repeat || !onToggleRepeat ? trainButton(extraUnit, 5) : lift(repeatAction(extraUnit, 0));
  /** The next building, named: the line beside it is about something else. */
  const namedBuild = (id: string | null, why?: string, aim?: string) =>
    id && onBuild ? (
      <button key={`build ${id}`} type="button" onClick={() => onBuild(id)} data-tone="go" className={ORDER_CLASS} title={why}>
        Build {structures.find((x) => x.id === id)?.name ?? ''}{aim && ` for ${aim}`}
      </button>
    ) : null;
  /** What a building that is only a step stands for, where the line does not say so. */
  const goalAim = lateButton && lateBuild !== lateGoal?.structure && !urgentText ? lateButton.name : undefined;
  const goalBuild = expandNoRoom || !lateGoal || building(lateGoal.structure) ? null : namedBuild(lateBuild, urgentText ?? (latePowerFirst && lateButton ? `${withArticle(lateButton.name).replace(/^./, (c) => c.toUpperCase())} needs ${-lateButton.power} power and you have ${Math.max(0, powerSpare ?? 0)} to spare` : lateText), goalAim);
  /** Where every queue is full and money still lies about, one more factory takes it. */
  const spareFactory = idleMoney && next === -1 && !noYard ? namedBuild(overloads('war_factory') ? buildable('power_plant') : buildable('war_factory'), 'One more War Factory puts idle money to work', overloads('war_factory') ? 'War Factory' : undefined) : null;
  const surplusRepeat = surplusUnit ? repeatAction(surplusUnit, surplusCount) : null;
  const surplusAction = surplusBuild ? (
    actionButton(surplusBuild, surplusFactoryPower ? 'Power Plant' : 'War Factory', false)
  ) : surplusRepeat ? (
    surplusRepeat
  ) : surplusUnit && onTrain && !armyRowTrain ? (
    // Playtest 11: the label counted the top-up (5 -> 1 -> 3 -> 4 -> 2) and turned into 'Training...'
    // as the queue moved, so the rows below jumped and clicks hit ATTACK. One steady label; the count
    // is in the title, and a full queue only dims it.
    <button
      type="button"
      disabled={surplusCount === 0}
      onClick={() => onTrain(surplusUnit.id, surplusUnit.producerId, surplusCount)}
      data-tone="go" className={ORDER_CLASS}
      title={
        surplusCount === 0
          ? `${queuedArmy} queued: each starts when the one before it finishes`
          : `Train ${surplusCount} ${pluralUnit(surplusUnit.name, surplusCount)} ($${surplusUnit.cost} each)`
      }
    >
      Train {asked(surplusUnit, 2)}
    </button>
  ) : null;
  // The line has no 'Funds piling up' row above the button: it names what it builds.
  const namedSurplus: LineButton | null = surplusBuild ? namedBuild(surplusBuild, surplusText, surplusFactoryPower ? 'War Factory' : undefined) : lift(surplusAction);
  /** Nothing in training, and a tank as soon as it can be paid for. */
  const tankWait: LineButton | null =
    tankShort && !tankShort.available && queuedCombat === 0 && onTrain && !armyHeld ? (
      <button key="tank wait" type="button" disabled data-tone="go" className={ORDER_CLASS} title={`The money goes into the next ${tankShort.name}: lighter units fall to the first turret`}>
        {upperFirst(asked(tankShort, 1))} at ${tankShort.cost.toLocaleString('en-US')}
      </button>
    ) : null;
  const keepTrainRepeat = keepTrainUnit ? repeatAction(keepTrainUnit, keepTrainCount) : null;
  const keepTrainAction = keepTrainRepeat ? (
    keepTrainRepeat
  ) : keepTrainUnit && onTrain ? (
      <button
        type="button"
        disabled={keepTrainCount === 0}
        onClick={() => onTrain(keepTrainUnit.id, keepTrainUnit.producerId, keepTrainCount)}
        data-tone="go" className={ORDER_CLASS}
        title={
          keepTrainCount === 0
            ? `${queuedArmy} queued: they follow the army while it gathers`
            : `Train ${keepTrainCount} ${pluralUnit(keepTrainUnit.name, keepTrainCount)} ($${keepTrainUnit.cost} each): they follow the army while it gathers`
        }
      >
        Train {asked(keepTrainUnit, 2)}
      </button>
    ) : null;
  // The final order's one tap (polish loop 28): newcomers finished the checklist and stalled at a
  // paragraph that asked for Q, G and a click somewhere off-screen.
  // The defence counter names artillery; while it is locked the rebuild line says what the Train gives instead.
  const siegeLocked = defencesAhead && !siegeUnit ? factoryUnits.find((u) => u.warhead === 'he_shell' && u.reason?.startsWith('Requires ')) : undefined;
  const rebuildWhy =
    rebuildArmyWhy(lastAttackLost, lastAttackLostReason) +
    (lastAttackLostToDefences && siegeLocked && trainUnit ? ` ${siegeLocked.name} ${siegeLocked.reason?.replace(/^Requires /, 'needs a ')}: until then, bring more ${pluralUnit(trainUnit.name, 2)} than last time.` : '');
  const smallForceHint = `${smallForceText(force, readyAt, enemyDefences, attackArmyInfantry, enemyArmySeen, enemyLevel)}${plan.some((p) => p.id !== plan[0].id) ? `. For example ${planParts(plan)}` : ''}${leadUnit?.plan ? `. Plan: ${leadUnit.plan.replace(/\.$/, '')}` : ''}`;
  // Playtest 12: a big infantry army has the numbers but not the strength: the confirm says which.
  // Playtest 13: only when most of it is infantry (8 Light Tanks + 6 Riflemen read 'Mostly infantry?').
  const manyWeak = force >= readyAt;
  const weakInfantry = manyWeak && mostlyInfantry(force, attackArmyInfantry);
  const attackAction = rebuild ? (
    actionButton(null, REBUILD_ARMY_TEXT, true)
  ) : attackRunning ? (
    attackUnderway && onRecall ? (
      <button type="button" onClick={onRecall} data-tone={losing ? 'go' : 'main'} className={ORDER_CLASS} title={`${losing ? RECALL_WHY : RECALL_ANYTIME}${touch ? '' : ' (Shift+E)'}`}>
        Pull back ({attackUnderway.live}/{attackUnderway.sent})
      </button>
    ) : null
  ) : next === -1 && !goalOrder && onAttack && !armyHeld ? (
      force > 0 && smallForce ? (
        <button
          type="button"
          onClick={() => {
            if (!confirmAttack) {
              setConfirmAttack(true);
              return;
            }
            setConfirmAttack(false);
            onAttack();
          }}
          data-tone="main" className={ORDER_CLASS}
          title={smallForceHint}
        >
          {/* Playtest 13 (phone): 'MOSTLY INFANTRY? TAP AGAIN' (210 px) pushed TRAINING off the panel's left edge: short labels. */}
          {confirmAttack
            ? manyWeak
              ? touch
                ? weakInfantry
                  ? 'Infantry? Tap again'
                  : 'Too light? Tap again'
                : weakInfantry
                  ? 'Attack with mostly infantry? Click again'
                  : 'Attack with a light army? Click again'
              : touch
                ? `Only ${percent}% ready? Tap again`
                : `Attack with an army ${percent}% ready? Click again`
            : 'Attack early'}
        </button>
      ) : force > 0 ? (
        <button type="button" onClick={onAttack} data-tone={homeward ? 'main' : 'go'} className={ORDER_CLASS} title={homeward ? homewardText(comingHome) : 'Send your whole army: it attack-moves there and fights on the way'}>
          Attack
        </button>
      ) : (
        <button type="button" disabled data-tone="go" className={ORDER_CLASS} title="Train units first">
          Train units first
        </button>
      )
    ) : null;
  // Polish loop 58: before the enemy base has been seen, one tap sends a scout so its turrets show.
  const scoutAction =
    enemyDefences === null && next === -1 && !goalOrder && !rebuild && !attackRunning && force > 0 && onScout ? (
      <button type="button" onClick={onScout} data-tone="main" className={ORDER_CLASS} title="Send one fast unit to see the enemy base and its defences">
        Scout
      </button>
    ) : null;
  // Loop 100: the UK base burned under a veteran fleet while the orders asked for riflemen. Ships answer ships.
  const shipsNear = !!warships && warships.theirs > warships.ours && !noYard;
  const warship = priciest(yardUnits);
  const shipsQueued = yardUnits.reduce((n, u) => (u.matchup !== null ? n + u.queued : n), 0);
  const shipsWanted = shipsNear && warship && warships ? Math.max(0, Math.min(5, warships.theirs - warships.ours + 1 - shipsQueued)) : 0;
  const shipsBuild = shipsNear && !warship && owned('naval_yard') === 0 ? (buildable('naval_yard') ?? buildable('missile_emplacement')) : null;
  /** The yard or the ship that only money keeps back. */
  const shipsSave =
    shipsNear && !warship && !shipsBuild && !building('naval_yard')
      ? ((owned('naval_yard') === 0 ? short(structures.find((x) => x.id === 'naval_yard')) : null) ?? yardUnits.find((u) => u.matchup !== null && u.permitted && u.reason === 'Insufficient funds') ?? null)
      : null;
  const shipsAdvice = () => {
    if (building('naval_yard')) return 'Naval Yard under construction…';
    if (warship && shipsWanted > 0) return `train ${shipsWanted} ${asked(warship, shipsWanted)}`;
    if (shipsQueued > 0) return `${shipsQueued} on the way`;
    if (shipsSave) return brief ? saveText(shipsSave) : saveText(shipsSave).replace(/^./, (c) => c.toLowerCase());
    if (shipsBuild) return `build ${withArticle(structures.find((x) => x.id === shipsBuild)?.name ?? '')} ${shipsBuild === 'missile_emplacement' ? 'by the shore' : 'to answer them'}`;
    return 'keep your army off the shore';
  };
  const shipsText = shipsNear ? `${brief && shipsSave ? 'Warships' : WARSHIPS_TEXT}: ${shipsAdvice()}` : '';
  const shipsWhy = 'Tanks cannot follow them out to sea. Keep your army off the shore until you have ships of your own.';
  const shipsAction = !shipsNear ? null : warship && onTrain ? (
    <button type="button" disabled={shipsWanted === 0} onClick={() => onTrain(warship.id, warship.producerId, shipsWanted)} data-tone="go" className={ORDER_CLASS} title={`$${warship.cost} each`}>
      {shipsWanted === 0 ? 'Training…' : `Train ${shipsWanted} ${asked(warship, shipsWanted)}`}
    </button>
  ) : shipsBuild && onBuild ? (
    <button type="button" onClick={() => onBuild(shipsBuild)} data-tone="go" className={ORDER_CLASS}>
      Build<span className="sr-only"> {structures.find((x) => x.id === shipsBuild)?.name}</span>
    </button>
  ) : null;
  // The low-power alert's own one-tap BUILD (playtest 7: it was the only urgent alert without one).
  const powerBuild = lowPower && !noYard ? buildable('power_plant') : null;
  /** The build this seat can start for the late goal, named (a seat without the army leads with it). */
  const lateBuildText = lateBuild && !expandNoRoom ? `Build ${withArticle(structures.find((x) => x.id === lateBuild)?.name ?? '')}` : null;
  /** No money comes in and none is left for a tank: the army will not grow, so what stands goes in. */
  const driedUp = next === -1 && light && !goalOrder && !trainUnit && !savingFor && !lateBuild && !deployAction && incomePerMin === 0 && mayAttack;
  const shownText = noYard
    ? attackUnderway && attackUnderway.live > 0
      ? attackUnderwayShortText(attackUnderway.live, attackUnderway.sent, enemyDirection, enemyRemnantsOnly)
      : yardOrder.short
    : noRefinery
      ? refineryLine
      : noHarvester
      ? (brokeText?.text ?? harvesterText)
      : stalled
        ? HARVESTER_STALLED
        : lowPower
          ? powerLowText
          : shipsNear
          ? shipsText
          : next === -1
            ? (armyHeld && !attackRunning && lateBuildText) || attack
            : orePhone && lateGoal
              ? building(lateGoal.structure) && lateButton
                ? `${UNDERWAY_PREFIX} ${lateButton.name}…`
                : (urgentText ?? lateText)
              : allUnderway && underwayNames.length > 0
              ? `${UNDERWAY_PREFIX} ${[...new Set(underwayNames)].join(' and ')}…`
              : STEPS[next].key === 'army' && awaitFactory && !trainUnit
                ? ARMY_WAIT_TEXT
                : stepPowerText(next) ?? stepSaveText(next) ?? stepText(next);
  // Phones, collapsed: the one-tap attack order in a form that fits two lines with its win rule.
  const oneTapOrder = next === -1 && !goalOrder && !armyHeld && !rebuild && !attackRunning && !enemyRemnantsOnly && !!onAttack;
  /** The fight takes the line, but not from a base that cannot build or fire at full rate. */
  const fightText =
    !fight || noYard || expanded || (fight === 'base' && lowPower)
      ? null
      : fight === 'base'
        ? BASE_FIGHT_TEXT
        : fight === 'harvester'
        ? HARVESTER_FIGHT_TEXT
        : attackUnderway && attackUnderway.live > 0
          ? attackUnderway.gathering ? gatheringText(attackUnderway) : attackUnderwayShortText(attackUnderway.live, attackUnderway.sent, enemyDirection, enemyRemnantsOnly)
          : withYou > 0 ? withYouText(withYou) : engaged > 0 ? engagedText(engaged) : ARMY_FIGHT_TEXT;
  const canDefend = !!fightText && (fight === 'base' || fight === 'harvester') && defenders >= DEFENDERS_WORTH_CALLING && !!onDefend;
  /** The way back is there for as long as an attack runs, and bright once it is being lost. */
  const recallAction =
    attackUnderway && attackUnderway.live > 0 && onRecall ? (
      <button type="button" onClick={onRecall} data-tone={attackUnderway.losing ? 'go' : 'main'} className={ORDER_CLASS} title={`${attackUnderway.losing ? RECALL_WHY : RECALL_ANYTIME}${touch ? '' : ' (Shift+E)'}`}>
        Pull back
      </button>
    ) : null;
  /** Ready and of use to the attack this moment: before more units, which come too late for it. */
  const powerAction =
    attackPower && onAttackPower && attackUnderway && attackUnderway.live > 0 ? (
      <button key="power" type="button" onClick={onAttackPower} data-tone="go" className={ORDER_CLASS} title={attackPower.why}>
        {attackPower.name}
      </button>
    ) : null;
  /** Nothing can be built again: what stands goes in, however strong it is. */
  const yardButtons: LineItem[] = [
    deployAction,
    mcv === 'none' && !deployAction && !mcvHeld && mayAttack && lastAttack,
    trainExtra,
    mcv === 'none' && !deployAction && strength < readyAt * LOST_SHARE && giveUp,
  ];
  /** In a fight: the way out of one that is being lost, help for the base, then reinforcements. */
  const reinforce = lift(keepTrainAction) ?? trainExtra ?? (attackRunning ? tankWait : null);
  const lastStandId = LAST_STAND.find((id) => buildable(id)) ?? null;
  const lastStand = namedBuild(lastStandId, 'Money in the bank defends nothing');
  const fightButtons: LineItem[] = [
    !!attackUnderway?.losing && recallAction,
    canDefend && (
      <button type="button" onClick={onDefend} data-tone="go" className={ORDER_CLASS} title="Calls every fighting unit that is not firing to where the shots fall">
        Defend ({defenders})
      </button>
    ),
    powerAction,
    reinforce,
    !attackUnderway?.losing && recallAction,
    ...(!attackUnderway && engaged > 0 && withYou === 0 && fight === 'army' && onRecall && onPressOn
      ? [
          <button key="on" type="button" onClick={onPressOn} data-tone="main" className={ORDER_CLASS} title="They fight their way to the enemy base">
            Attack
          </button>,
          <button key="back" type="button" onClick={onRecall} data-tone="main" className={ORDER_CLASS} title="They come home to repair and regroup">
            Pull back
          </button>,
        ]
      : []),
    !!urgentGoal && goalBuild,
    way !== null && giveUp,
    noRefinery && namedBuild(refineryBuild),
    noHarvester &&
      (harvesterUnit && onTrain ? (
        <button key="harvester" type="button" onClick={() => onTrain(harvesterUnit.id, harvesterUnit.producerId, 1)} data-tone="go" className={ORDER_CLASS} title={`$${harvesterUnit.cost}`}>
          Train {harvesterUnit.name}
        </button>
      ) : (
        namedBuild(harvesterBuild)
      )),
    idleMoney && (!reinforce || reinforce.props.disabled) && (fight === 'base' ? (lastStand ?? namedSurplus) : (namedSurplus ?? goalBuild ?? spareFactory ?? lastStand)),
  ];
  /** The event on the map, for part of an army that is not ready for the enemy's base. */
  const aimAction =
    light && sideAim && onSideAim && !fight && !noYard && !noRefinery && !noHarvester && !stalled && !lowPower && !shipsNear ? (
      <button key="aim" type="button" onClick={onSideAim} data-tone="go" className={ORDER_CLASS} title={sideAim.why}>
        Send {sideAim.units} units
      </button>
    ) : null;
  const droneLine = droneOrder && !beaten && fightText === null && !noYard && !noRefinery && !noHarvester && !stalled && !lowPower ? droneOrder : null;
  const droneGuard = droneLine ? (units.find((u) => u.id === droneLine.unitId && u.available) ?? null) : null;
  const phoneText =
    beaten
      ? BEATEN_TEXT
      : fightText !== null
      ? fightText
      : droneLine
      ? droneLine.text
      : !expanded && aimAction && sideAim && !(urgentGoal && goalBuild)
      ? sideAim.text
      : !expanded && shownText === attack && urgentText && !attackRunning
      ? urgentText
      : !expanded && shownText === attack && driedUp
      ? DRIED_UP_TEXT
      : !expanded && shownText === attack && oneTapOrder && homeward && !smallForce
      ? homewardText(comingHome)
      : !expanded && shownText === attack && oneTapOrder
      ? smallForce ? buildUpText(percent, buildUp) : (winText ?? (evenFight(strength, readyAt, enemyLevel, enemyWorn) ? EVEN_FIGHT_TEXT : ATTACK_ORDER_SHORT_TEXT))
      : !expanded && shownText === attack && attackRunning && attackUnderway
        ? attackUnderway.gathering ? gatheringText(attackUnderway) : attackUnderwayShortText(attackUnderway.live, attackUnderway.sent, enemyDirection, enemyRemnantsOnly)
        : shownText;
  // Phones: the army step carries its count on the line itself, and tapping the line shows the step's
  // 'why' (the desktop list's hint). Playtest 5: phone players never saw progress or guidance.
  const phoneProgress = !fightText && !droneLine && !shipsNear && !noYard && !noRefinery && !noHarvester && !stalled && !lowPower && !orePhone && next >= 0 && STEPS[next].key === 'army' ? ` · ${Math.min(armyCount, ARMY_GOAL)}/${ARMY_GOAL} trained` : '';
  const phoneHint = droneLine ? droneLine.why : noYard ? deploy : noRefinery ? refineryHint : brokeText ? brokeText.why : shipsNear && !noHarvester && !stalled && !lowPower ? shipsWhy : stalled ? stalledHint : noHarvester || lowPower ? (lowPower ? baseHeld : harvesterHeld) ? advice : null : rebuild ? rebuildWhy : attackRunning ? runningWhy : aimAction && sideAim ? `${sideAim.why} ${smallForceHint}.` : smallForce ? `${smallForceHint}.` : next === -1 ? ([armyHeld ? advice : null, spareMcv ? `${SPARE_MCV_TEXT}: ${SPARE_MCV_WHY}` : null, lateGoal ? `Next goal: ${lateText}. ${latePowerFirst ? (latePowerText ?? 'Build a Power Plant first: it needs more power than you have spare.') : lateWhy}` : null, surplus ? `${surplusText}. ${surplusWhy}` : null].filter(Boolean).join(' ') || null) : orePhone && lateWhy ? `Ore near your base is running out. ${lateWhy}` : hint(next);
  // Playtest 10: with ATTACK, SURPLUS, SPARE MCV and NEXT GOAL all up the panel grew to ~480 px over
  // the west third of the battlefield. Only the first of these extra rows keeps its explanation; the
  // others are one line with their button (the explanation moves to the hover title).
  const surplusShown = surplus && (!!surplusAction || (next === -1 && !armyHeld && !rebuild && !light));
  const goalShown = !!lateGoal && !noYard;
  // Polish loop 68: the free Engineer and the Oil Derrick were never mentioned. An optional row once the
  // first Power Plant stands; it goes once the derrick is taken or no Engineer is left.
  const derrickShown = ((derrick === 'open' && !engineerHeld) || derrick === 'enroute') && done[0] && !noYard;
  /** What the list offers besides, where nothing of the order itself can be pressed. */
  const besides: LineItem[] = [
    expandNoRoom && deployAction,
    idleMoney && (namedSurplus ?? goalBuild ?? spareFactory),
    spareMcv && (
      <button type="button" onClick={onDeployMcv} data-tone="go" className={ORDER_CLASS} title={SPARE_MCV_WHY}>
        Deploy spare MCV
      </button>
    ),
    derrickShown && derrick === 'open' && !!onCaptureDerrick && (
      <button type="button" onClick={onCaptureDerrick} data-tone="go" className={ORDER_CLASS} title={DERRICK_ORDER_WHY}>
        Capture Oil Derrick
      </button>
    ),
  ];
  const urgentBuild = urgentGoal ? goalBuild : null;
  /** What the army is told; with none left that button trains one. */
  const armyAction = rebuild ? null : attackAction;
  /** The buttons of the order on the line, in order of weight. */
  const orderButtons = (): LineItem[] => {
    if (beaten) return [giveUp, sellOne];
    if (fightText) return fightButtons;
    if (droneLine) return [droneGuard && trainButton(droneGuard, 1), attackRunning && attackAction];
    if (noYard) return attackRunning ? [losing && attackAction, trainExtra, attackAction] : yardButtons;
    if (noRefinery) return [refineryAction];
    if (noHarvester) return [harvesterAction];
    if (stalled) return [...stalledButtons, next === -1 && !light ? armyAction : trainExtra];
    if (shipsNear && !lowPower) return [losing && attackAction, shipsAction, urgentBuild, trainExtra, armyAction];
    if (lowPower) return [actionButton(powerBuild, 'Power Plant', false), losing && attackAction, trainExtra, armyAction];
    if (attackRunning) return [losing && attackAction, powerAction, urgentBuild, reinforce, !losing && attackAction, goalBuild, ...besides];
    if (next === -1) {
      if (driedUp) return [lastAttack, attackRunning ? null : scoutAction, ...besides];
      if (light || rebuild) return [urgentBuild, aimAction, trainAction, idleMoney && (namedSurplus ?? goalBuild), armyAction, scoutAction, goalBuild, ...besides, (!trainUnit || trainCount === 0) && trainExtra];
      return [attackAction, urgentBuild, !!lateButton && spare >= lateButton.cost && goalBuild, scoutAction, trainExtra, goalBuild, ...besides];
    }
    if (orePhone) return [expandNoRoom ? deployAction : goalBuild, trainExtra, ...besides];
    return [harvesterStepAction ?? actionButton(shownBuild, shownText, true) ?? waitChip(next) ?? (STEPS[next].key === 'army' && tankWait), surplusShown && namedSurplus, trainExtra, ...besides];
  };
  const extras = [derrickShown ? 'derrick' : null, surplusShown ? 'surplus' : null, spareMcv ? 'mcv' : null, goalShown ? 'goal' : null].filter((x): x is string => x !== null);
  const fullRow = (k: string) => extras[0] === k;
  /** The goal's state when it changes what BUILD does (else null), and its plain explanation. */
  const goalState = !lateGoal
    ? null
    : building(lateGoal.structure)
      ? 'Under construction…'
      : latePowerFirst && lateButton
        ? latePowerText ?? `Build a Power Plant first: ${withArticle(lateButton.name)} uses ${-lateButton.power} power and you have ${Math.max(0, powerSpare ?? 0)} spare.`
        : expandNoRoom
          ? lateWhy
          : latePrereqText;
  const goalWhy = lateGoal ? `${goalWhyText}${lateReason ? ` (${lateReason})` : ''}${prereqHeldText(lateGoal.structure) ? ` ${prereqHeldText(lateGoal.structure)}` : ''}` : '';
  const extraClass = (k: string) =>
    `mt-1.5 border-t border-[var(--wash-hover)] pt-2 text-[13px] leading-snug text-[var(--text-strong)] ${fullRow(k) ? '' : 'flex flex-wrap items-center justify-between gap-x-2 gap-y-1'}`;
  const hideButton = (
    <button
      type="button"
      onClick={() => setHidden(true)}
      className="-mr-1 min-h-[28px] shrink-0 px-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11 hud-fact hover:text-[var(--text-strong)] focus-visible:text-[var(--cta)]"
    >
      Hide<span className="sr-only"> field orders</span>
    </button>
  );
  const seaFirst = shipsNear && !noRefinery && !noHarvester && !lowPower;
  const shownOrder = noYard || stalled || brokeText ? null : noRefinery ? refineryBuild : noHarvester ? harvesterBuild : seaFirst ? shipsBuild : orePhone && !lowPower ? lateBuild : shownBuild;
  // Loop 100: B went quiet for a rider once the orders turned from buildings to units. It trains them too.
  const finalOrder = shownText === attack && !rebuild;
  /** In a fight, and while an attack is on its way, B gives the reinforcements the line has a button for. */
  const fightTrain = !fightText && (!attackRunning || urgentText)
    ? null
    : keepTrainUnit && keepTrainCount > 0
      ? { unit: keepTrainUnit, count: keepTrainCount }
      : extraUnit && extraCount > 0
        ? { unit: extraUnit, count: extraCount }
        : null;
  const riderTrain: { unit: HudUnitButton; count: number } | null = fightTrain ?? (
    noYard || noRefinery || stalled || brokeText || lowPower
      ? null
      : noHarvester
        ? harvesterUnit && { unit: harvesterUnit, count: 1 }
        : seaFirst
          ? warship && { unit: warship, count: shipsWanted }
          : harvesterStep
            ? harvesterStep.available && harvesterStep.queued === 0 ? { unit: harvesterStep, count: 1 } : null
            : trainUnit && trainCount > 0
              ? { unit: trainUnit, count: trainCount }
              : finalOrder && surplusUnit && surplusCount > 0
                ? { unit: surplusUnit, count: surplusCount }
                : finalOrder && keepTrainUnit && keepTrainCount > 0
                  ? { unit: keepTrainUnit, count: keepTrainCount }
                  : finalOrder && extraUnit && extraCount > 0
                    ? { unit: extraUnit, count: extraCount }
                    : null);
  const riderBuild = fightTrain ? null : fight === 'base' && fightText ? (idleMoney ? lastStandId : null) : finalOrder && urgentBuild ? lateBuild : finalOrder && surplusBuild ? surplusBuild : finalOrder && riderTrain ? null : shownOrder;
  /** What B does, in the order's own words where they name it. */
  const deed = riderBuild ? `Build ${withArticle(structures.find((x) => x.id === riderBuild)?.name ?? '')}` : riderTrain ? `Train ${riderTrain.count} ${asked(riderTrain.unit, riderTrain.count)}` : null;
  const names = (text: string) => {
    const name = riderBuild ? structures.find((x) => x.id === riderBuild)?.name : riderTrain && asked(riderTrain.unit, 2);
    return !!name && text.toLowerCase().includes(name.toLowerCase());
  };
  // The attack order is about buttons a rider does not have: they lead it themselves.
  // In a fight he sees what goes on: the plate is for what he can order meanwhile, the same as on the line.
  const riderText = fightText
    ? (deed ?? '')
    : !finalOrder
      ? deed && !names(shownText) && !noHarvester && !noRefinery ? deed : shownText
      : urgentText ?? (deed ? `${riderTrain?.unit === surplusUnit || riderBuild === surplusBuild ? 'Money to spare: ' : ''}${deed}`.replace(/: (Build|Train)/, (m) => m.toLowerCase()) : '');
  const riderStatus = fightText ?? (attackUnderway?.gathering ? gatheringText(attackUnderway) : null);
  const riderReady = oneTapOrder && !smallForce && !fightText && !homeward && shownText === attack ? (withYou > 0 ? 'lead' : 'call') : null;
  const offered = orderButtons();
  const wide = oneBright(offered, dock ? LINE_BUTTONS : 6);
  const bright = wide.find((b) => b.props['data-tone'] === 'go' && !b.props.disabled);
  /** A phone has room for one button until its line is opened: what money to spare buys before more units. A fight without a clear answer shows two. */
  const spending = !fightText && !droneLine && surplusShown && (light || (next >= 0 && STEPS[next].key === 'army')) ? wide.find((b) => b.props.title === namedSurplus?.props.title && !b.props.disabled) : undefined;
  const lineButtons = dock || expanded ? wide : spending ? [spending] : bright ? [bright] : wide.slice(0, fightText ? 2 : 1);
  return (
    <>
      {droneLine && <ReadOnce onRead={onDroneOrderRead} />}
      {onOrder && droneLine && <TellOrder fight={false} defend={0} text={droneLine.text} status={null} ready={null} build={null} unitId={droneGuard?.id ?? null} count={droneGuard ? 1 : 0} onOrder={onOrder} />}
      {onOrder && !droneLine && <TellOrder fight={!!fightText} defend={canDefend ? defenders : 0} text={riderText} status={riderStatus} ready={riderReady} build={riderBuild} unitId={riderTrain?.unit.id ?? null} count={riderTrain?.count ?? 0} onOrder={onOrder} />}
      {/* Phones (narrow or short, as GameCanvas's `narrow`): the current step only, one line. */}
      <section
        aria-label="Field orders"
        data-keep={dock ? undefined : ''}
        onPointerUp={onPointerUp}
        className={dock ? `flex min-h-11 items-center gap-2 px-3 py-1 text-[14px] leading-snug text-[var(--text-strong)] flex-wrap` : `pointer-events-auto flex flex-wrap max-w-[calc(100vw-1rem)] items-center gap-2 short:max-w-[calc(100vw-6rem)] border-l-[6px] border-[var(--cta)] bg-[var(--plate)] py-1 pl-2.5 pr-2 text-[14px] leading-snug text-[var(--text-strong)] sm:hidden short:flex`}
      >
        <span className="hud-label text-[var(--cta)]">Orders</span>
        {/* Tap the line to read it whole with its hint (the final attack order does not fit one phone line).
            It is never cut (loop 276): too long for the room beside the buttons, it sends them below. */}
        <button
          type="button"
          aria-expanded={dock ? listOpen : expanded}
          title={dock ? 'Show every step' : undefined}
          onClick={() => setExpanded(dock ? !listOpen : !expanded)}
          // Playtest 13: expanded beside one wide button the text ran in an 82 px column, 15 lines tall.
          // Expanded, it keeps most of the row and the buttons wrap below it.
          className={`flex min-h-6 flex-1 flex-col justify-center text-left pointer-coarse:min-h-11 ${dock ? 'min-w-[14rem]' : expanded ? 'min-w-[45%]' : 'min-w-0'}`}
          style={dock || expanded ? undefined : { minWidth: `min(${lineRoom(phoneText + phoneProgress)}px, calc(100% - ${PHONE_TITLE}px))` }}
        >
          <span data-tone={fight === 'base' && fightText ? 'err' : undefined} className={expanded ? 'whitespace-normal' : 'hud-label break-words leading-[18px] tracking-[0.02em]'}>
            {phoneText}
            {phoneProgress && <span className="hud-figure text-[18px] text-[var(--cta)]">{phoneProgress}</span>}
          </span>
          {expanded && phoneHint && <span className="block text-[12px] text-[var(--text-muted)]">{phoneHint}</span>}
        </button>
        {expanded && hideButton}
        {dock && hideButton}
        {lineButtons.length > 0 && <span className="ml-auto flex max-w-full flex-wrap justify-end gap-1.5">{lineButtons}</span>}
      </section>
      <section
        aria-labelledby="orders-title"
        onPointerUp={onPointerUp}
        className={
          dock
            ? `pointer-events-auto absolute bottom-full left-0 mb-2 max-h-[calc(100vh-20rem)] w-[20rem] overflow-y-auto hud-panel hud-solid px-4 py-3 ${listOpen ? '' : 'hidden'}`
            : 'pointer-events-auto hidden w-[17rem] max-w-[calc(100vw-1.5rem)] shrink-0 border-l-[6px] border-[var(--cta)] bg-[var(--plate)] px-3.5 py-3 text-[var(--text)] sm:block short:hidden'
        }
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="orders-title" className="hud-label text-[21px] text-[var(--cta)]">
            Field orders
          </h2>
          {hideButton}
        </div>
        {noRefinery && (
          <p role="status" className="mt-2 border-l-[5px] border-[var(--err)] pl-2.5 text-[14px] font-semibold leading-snug text-[var(--err)]">
            {refineryLine}
            <span className="block text-[12px] font-normal text-[var(--text-muted)]">{refineryHint}</span>
            {refineryAction && <span className="mt-1 block">{refineryAction}</span>}
          </p>
        )}
        {noHarvester && (
          <p role="status" className="mt-2 border-l-[5px] border-[var(--err)] pl-2.5 text-[14px] font-semibold leading-snug text-[var(--err)]">
            {brokeText?.text ?? harvesterText}
            <span className="block text-[12px] font-normal text-[var(--text-muted)]">
              {brokeText
                ? brokeText.why
                : harvesterByRefinery
                ? 'You have no War Factory to train one in. A new refinery comes with its own harvester.'
                : harvesterQueued
                ? 'It rolls out of the War Factory and starts harvesting on its own: no need to sell anything.'
                : lastPush
                ? LAST_PUSH_WHY
                : harvesterBroke && !baseHeld
                ? `Income is stopped. Press Sell and ${touch ? 'tap' : 'click'} a building you can spare (a Gun Turret or a Barracks)${harvesterHeld ? `: ${dutyHolder(harvesterHeld)} trains the harvester` : ', then train the harvester'}.`
                : 'Your refinery earns nothing without one: funds stay frozen until a harvester is back.'}
            </span>
            {harvesterAction && <span className="mt-1 block">{harvesterAction}</span>}
          </p>
        )}
        {stalled && (
          <p role="status" className="mt-2 border-l-[5px] border-[var(--err)] pl-2.5 text-[14px] font-semibold leading-snug text-[var(--err)]">
            {HARVESTER_STALLED}
            <span className="block text-[12px] font-normal text-[var(--text-muted)]">{stalledHint}</span>
            <span className="mt-1 flex gap-1.5">{oneBright(stalledButtons, 2)}</span>
          </p>
        )}
        {noYard && (
          <p role="status" className="mt-2 border-l-[5px] border-[var(--warn)] pl-2.5 text-[14px] font-semibold leading-snug text-[var(--warn)]">
            {yardOrder.short}
            <span className="block text-[12px] font-normal text-[var(--text-muted)]">{deploy}</span>
            <span className="mt-1 flex flex-wrap gap-1.5">{oneBright(yardButtons, LINE_BUTTONS)}</span>
          </p>
        )}
        {lowPower && !noYard && (
          <p role="status" className="mt-2 border-l-[5px] border-[var(--warn)] pl-2.5 text-[14px] font-semibold leading-snug text-[var(--warn)]">
            {powerLowText}
            <span className="block text-[12px] font-normal text-[var(--text-muted)]">Production and repairs run at half speed, turrets and emplacements fire at half rate, and the radar is off until power is back.</span>
            {powerBuild && onBuild && <span className="mt-1 block">{actionButton(powerBuild, 'Power Plant', false)}</span>}
          </p>
        )}
        {droneLine && (
          <p role="status" className="mt-2 border-l-[5px] border-[var(--warn)] pl-2.5 text-[14px] font-semibold leading-snug text-[var(--warn)]">
            {droneLine.text}
            <span className="block text-[12px] font-normal text-[var(--text-muted)]">{droneLine.why}</span>
            {droneGuard && <span className="mt-1 block">{trainButton(droneGuard, 1)}</span>}
          </p>
        )}
        {shipsNear && (
          <p role="status" className="mt-2 border-l-[5px] border-[var(--err)] pl-2.5 text-[14px] font-semibold leading-snug text-[var(--err)]">
            {shipsText}
            <span className="block text-[12px] font-normal text-[var(--text-muted)]">{shipsWhy}</span>
            {shipsAction && <span className="mt-1 block">{shipsAction}</span>}
          </p>
        )}
        <ol className="mt-1.5 flex flex-col gap-1">
          {/* Playtest 9: once the opening is done its eight ticked lines kept the panel ~600 px tall over
              the west of the base. They fold into one line. */}
          {next === -1 && done.every(Boolean) && (
            <li className="flex gap-2.5 text-[14px] leading-snug text-[var(--text-muted)]">
              <span aria-hidden className="mt-0.5 w-3.5 shrink-0 text-center text-[14px] font-bold leading-4 text-[var(--ok)]">
                ✓
              </span>
              <span>Opening complete ({STEPS.length} of {STEPS.length} steps)</span>
            </li>
          )}
          {STEPS.map((s, i) => {
            const ok = done[i];
            if (next === -1 && done.every(Boolean)) return null;
            const current = i === next;
            const going = underway[i] && !current;
            return (
              <li key={s.key} className={`flex gap-2.5 text-[14px] leading-snug ${current && !ok ? 'text-[var(--text-strong)]' : 'text-[var(--text-muted)]'}`}>
                <span
                  aria-hidden
                  className={`mt-0.5 h-4 w-3.5 shrink-0 text-center text-[14px] font-bold leading-4 ${ok ? 'text-[var(--ok)]' : current ? '[clip-path:var(--slant-s)] bg-[var(--cta)]' : going ? 'text-[var(--cta)]' : '[clip-path:var(--slant-s)] bg-[var(--wash-hover)]'}`}
                >
                  {ok ? '✓' : going ? <span className="motion-safe:animate-pulse">…</span> : ''}
                </span>
                <span>
                  <span className={current && !ok ? 'font-semibold' : going ? 'text-[var(--text)]' : ''}>{current && !ok ? stepText(i) : s.text}</span>
                  {!ok && !current && !going && stepHeld(i) && <span> · {dutyHolder(stepHeld(i))}</span>}
                  <span className="sr-only">{ok ? ' (done)' : current ? ' (next)' : going ? ' (under construction)' : ''}</span>
                  {going && <span className="block text-[12px] text-[var(--text-muted)]">Under construction…</span>}
                  {current && <span className="block text-[12px] text-[var(--text-muted)]">{hint(i)}</span>}
                  {current && s.key === 'harvester2' && harvesterStepAction ? (
                    <span className="mt-1 block">{harvesterStepAction}</span>
                  ) : current && !noYard && (stepBuild(i) || (s.key === 'army' && trainUnit)) ? (
                    <span className="mt-1 block">{actionButton(stepBuild(i), s.text, true)}</span>
                  ) : (
                    current && waitFor(i) && <span className="mt-1 block">{waitChip(i)}</span>
                  )}
                </span>
              </li>
            );
          })}
          {next === -1 && (
            <li className="text-[14px] font-semibold leading-snug text-[var(--text-strong)]">
              {attack}
              {rebuild && <span className="block text-[12px] font-normal text-[var(--text-muted)]">{rebuildWhy}</span>}
              {attackRunning && <span className={`block text-[12px] font-normal ${losing ? 'text-[var(--warn)]' : 'text-[var(--text-muted)]'}`}>{runningWhy}</span>}
              {goalOrder && !rebuild && !attackRunning && <span className="block text-[12px] font-normal text-[var(--text-muted)]">{goalOrder.why}</span>}
              {smallForce && <span className="block text-[12px] font-normal text-[var(--warn)]">{smallForceHint}.</span>}
              {armyHeld && !attackRunning && <span className="block text-[12px] font-normal text-[var(--text-muted)]">{advice}</span>}
              {(attackAction || keepTrainAction || scoutAction || light) && (
                <span className="mt-1 flex flex-wrap gap-1.5">
                  {light && actionButton(null, 'combat units', true)}
                  {keepTrainAction}
                  {attackAction}
                  {scoutAction}
                </span>
              )}
            </li>
          )}
          {aimAction && sideAim && (
            <li className="mt-1.5 border-t border-[var(--wash-hover)] pt-2 text-[13px] leading-snug text-[var(--text-strong)]">
              <span className="block font-semibold">{sideAim.text}</span>
              <span className="block text-[12px] text-[var(--text-muted)]">{sideAim.why}</span>
              <span className="mt-1 block">{aimAction}</span>
            </li>
          )}
          {derrickShown && (
            <li className={extraClass('derrick')} title={fullRow('derrick') ? undefined : DERRICK_ORDER_WHY}>
              <span className="min-w-0">
                <span className="hud-label text-[var(--cta)]">Optional</span>
                <span className="block font-semibold">{derrick === 'enroute' ? DERRICK_ENROUTE_TEXT : DERRICK_ORDER_TEXT}</span>
              </span>
              {fullRow('derrick') && <span className="block text-[12px] text-[var(--text-muted)]">{DERRICK_ORDER_WHY}</span>}
              {derrick === 'open' && onCaptureDerrick && (
                <span className={fullRow('derrick') ? 'mt-1 block' : 'shrink-0'}>
                  <button type="button" onClick={onCaptureDerrick} data-tone="go" className={ORDER_CLASS} title="Selects your Engineer and sends it to the nearest Oil Derrick">
                    Capture
                  </button>
                </span>
              )}
            </li>
          )}
          {surplusShown && (
            <li className={extraClass('surplus')} title={fullRow('surplus') ? undefined : surplusWhy}>
              <span className="min-w-0">
                <span className="hud-label text-[var(--cta)]">Surplus</span>
                <span className="block font-semibold">{surplusText}</span>
              </span>
              {fullRow('surplus') && <span className="block text-[12px] text-[var(--text-muted)]">{surplusWhy}</span>}
              {surplusAction && <span className={fullRow('surplus') ? 'mt-1 block' : 'shrink-0'}>{surplusAction}</span>}
            </li>
          )}
          {spareMcv && (
            <li className={extraClass('mcv')} title={fullRow('mcv') ? undefined : SPARE_MCV_WHY}>
              <span className="min-w-0">
                <span className="hud-label text-[var(--cta)]">Spare MCV</span>
                <span className="block font-semibold">{SPARE_MCV_TEXT}</span>
              </span>
              {fullRow('mcv') && <span className="block text-[12px] text-[var(--text-muted)]">{SPARE_MCV_WHY}</span>}
              <span className={fullRow('mcv') ? 'mt-1 block' : 'shrink-0'}>
                <button type="button" onClick={onDeployMcv} data-tone="go" className={ORDER_CLASS} title="Drives your MCV to open ground by fresh ore and unpacks it there">
                  Deploy MCV
                </button>
              </span>
            </li>
          )}
          {goalShown && lateGoal && (
            <li className={extraClass('goal')} title={fullRow('goal') || goalState ? undefined : goalWhy}>
              <span className="min-w-0">
                <span className="hud-label text-[var(--cta)]">Next goal</span>
                <span className="block font-semibold">{lateText}</span>
              </span>
              {fullRow('goal') && <span className="block text-[12px] text-[var(--text-muted)]">{goalState ?? goalWhy}</span>}
              {lateBuild && onBuild && !expandNoRoom && <span className={fullRow('goal') ? 'mt-1 block' : 'shrink-0'}>{actionButton(lateBuild, latePowerFirst ? 'Power Plant' : latePrereq ? latePrereq.name : lateText, false)}</span>}
              {expandNoRoom && !spareMcv && deployAction && <span className={fullRow('goal') ? 'mt-1 block' : 'shrink-0'}>{deployAction}</span>}
              {/* Compact, the goal's state still shows (under construction, power or a prerequisite first): it changes what BUILD does. */}
              {!fullRow('goal') && goalState && <span className="block w-full text-[12px] text-[var(--text-muted)]">{goalState}</span>}
            </li>
          )}
        </ol>
      </section>
    </>
  );
}
