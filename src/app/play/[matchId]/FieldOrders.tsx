'use client';

import { useEffect, useState, type PointerEvent } from 'react';
import type { EntityId } from '@/shared/types';
import type { HudStructureButton, HudUnitButton, RadarStatus } from './game/controller';
import { useArmyKey } from './useArmyKey';
import { ATTACK_ORDER_SHORT_TEXT, LOW_INCOME_PER_MIN, attackReadyUnits, shownStrength, smallForceText, strengthTrainCount, REBUILD_ARMY_TEXT, SURPLUS_CREDITS, rebuildArmyWhy, armyTrainCount, surplusTrainCount, uncommittedCredits, attackOrderText, expandNoRoomWhy, heldLateGoal, nextLateGoal, noYardOrder, pluralUnit, withArticle } from './game/hudText';

/** Shown ahead of every step while the base is on low power. */
const POWER_LOW = 'Power low: build a Power Plant';

/** Shown ahead of every step while a refinery stands with no harvester (income has stopped). */
const NO_HARVESTER_TRAIN = 'No harvester: train one at the War Factory';
const NO_HARVESTER_FACTORY = 'No harvester: build a War Factory to replace it';
/** Playtest 9: the refinery (ticked off long ago) was razed and the orders moved on to a second Power Plant. */
export const NO_REFINERY = 'No income: rebuild your Ore Refinery';

/** The harvester costs more than the bank (income is $0 without one): sell to afford it. */
export function noHarvesterBrokeText(cost: number, credits: number): string {
  return `No harvester and only $${Math.floor(Math.max(0, credits)).toLocaleString('en-US')}: sell a building to afford one ($${cost.toLocaleString('en-US')})`;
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
/** The Field Orders 'Keep training' (Repeat) button's title (polish loop 61). */
export const REPEAT_WHY = 'Repeat: every War Factory keeps building it while the money lasts.';
export const ATTACK_UNDERWAY_WHY = 'Your army is on its way in. Keep training: new units join the next ATTACK once this one is over.';
/** Polish loop 51: the Pull back offer shows once this share or less of the force is left. */
export const RECALL_AT_SHARE = 0.6;
export const RECALL_WHY = 'Losing this fight: bring the survivors home to repair and regroup.';

/** Phones, while every open step is going up: 'Under construction: Power Plant and Radar Dome…'. */
export const UNDERWAY_PREFIX = 'Under construction:';

/** Shown while a harvester finds no ore it can reach (walled in, or the ore in reach is used up). */
const HARVESTER_STALLED = 'Harvester idle: no ore it can reach';

/** Units to train before the attack step. */
const ARMY_GOAL = 5;
export const SPARE_MCV_TEXT = 'Deploy your spare MCV';
export const SPARE_MCV_WHY = 'DEPLOY drives it to open ground by fresh ore: a second Construction Yard there builds in parallel, reaches new ore when the base field runs dry, and keeps you in the fight if the first falls.';

interface OrdersState {
  owned: (id: string) => number;
  armyCount: number;
  radar: RadarStatus;
  /** Living harvesters (the economy steps). */
  harvesters: number;
  /** HudSnapshot.refineryRoom: false when no refinery fits by ore (the late Expand goal then says how). */
  refineryRoom: boolean | null;
}

/** Polish loop 62: the economy steps. Seasoned ran about 4 harvesters to the player's 1 (68 units vs 31). */
export const HARVESTER2_TEXT = 'Train a second Harvester';
export const REFINERY2_TEXT = 'Build a second Ore Refinery';

/** The opening, in order. Structure ids are base structure ids from src/config/structures.ts. */
/** The army step while the War Factory is still going up (its tanks are the army the step asks for). */
export const FACTORY_WAIT_HINT = 'Tanks roll out once your War Factory is built.';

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
  {
    key: 'harvester2',
    text: HARVESTER2_TEXT,
    why: 'Each harvester trip brings in about $500: two harvesters double your income.',
    done: (s) => s.harvesters >= 2,
  },
  {
    key: 'army',
    text: `Train ${ARMY_GOAL} combat units`,
    why: 'Queue infantry and tanks in the sidebar.',
    done: (s) => s.armyCount >= ARMY_GOAL,
  },
  {
    key: 'refinery2',
    structure: 'refinery',
    text: REFINERY2_TEXT,
    why: 'It comes with a free harvester and shortens the trips: more income for a bigger army.',
    // No room by ore near the base: the late Expand goal says how to reach fresh ore instead.
    done: (s) => s.owned('refinery') >= 2 || s.refineryRoom === false,
  },
  {
    key: 'power2',
    structure: 'power_plant',
    text: 'Build a second Power Plant',
    why: 'Radar and factories need more power than one plant gives.',
    done: (s) => s.owned('power_plant') >= 2,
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
  harvesters = 1,
  harvestersStalled = 0,
  radar,
  enemyDirection,
  enemyRemnantsOnly = false,
  touch,
  minimapInDrawer = false,
  simple = false,
  lowPower = false,
  powerSpare = null,
  mcv = 'field',
  mcvDeploying = false,
  credits = 0,
  incomePerMin = null,
  elapsedSeconds = 0,
  enemyDefences = 0,
  enemyBuildingsKnown = null,
  onScout,
  initialHidden = false,
  refineryRoom = null,
  lastAttackLost = 0,
  wipedPushMax = 0,
  lastAttackLostReason = null,
  attackUnderway = null,
  oreLow = false,
  onRecall,
  units = [],
  factoryUnits = [],
  onBuild,
  onTrain,
  onToggleRepeat,
  onAttack,
  onDeployMcv,
  onShowHarvester,
  onSell,
  onNextStructure,
  onPointerUp,
}: {
  structures: readonly HudStructureButton[];
  /** HudSnapshot.refineryRoom: false when no refinery fits in reach of ore (the expand goal then says how to get there). */
  refineryRoom?: boolean | null;
  /** HudSnapshot.lastAttackLost: a big force wiped out turns the rebuild lesson to the enemy defences. */
  lastAttackLost?: number;
  /** HudSnapshot.wipedPushMax: the biggest push wiped this match (the next strong push asks for more). */
  wipedPushMax?: number;
  /** HudSnapshot.lastAttackLostReason: what killed that force and its counter (the rebuild order repeats it). */
  lastAttackLostReason?: string | null;
  /** HudSnapshot.attackUnderway: the one-tap ATTACK is marching or fighting (the order says so, no second ATTACK). */
  attackUnderway?: { live: number; sent: number } | null;
  /** Pull the one-tap ATTACK's survivors back to base (offered once it is losing, see RECALL_AT_SHARE). */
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
  /** One-tap Build for the current step's structure (starts placement). */
  onBuild?: (structureId: string) => void;
  /**
   * One-tap Train for the army step (`count` units: what the step still needs, up to 5). The play page
   * spreads the batch over every producer of the type (polish loop 61), so `producerId` is only a hint.
   */
  onTrain?: (unitTypeId: string, producerId: EntityId | null, count: number) => void;
  /** Repeat on / off for a unit type (the Sidebar's repeat): the surplus row's 'Keep training' (polish loop 61). */
  onToggleRepeat?: (unitTypeId: string) => void;
  /** One-tap ATTACK for the final order: the whole army attack-moves to the enemy it names. */
  onAttack?: () => void;
  /** One-tap Deploy for the no-yard order while an MCV is on the field (it stops first if moving). */
  onDeployMcv?: () => void;
  /** The structure the current order asks for while it can be built now (the sidebar highlights it), else null. */
  onNextStructure?: (structureId: string | null) => void;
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
  touch: boolean;
  /** Phones: the minimap lives in the Build & Command drawer, not on the battlefield. */
  minimapInDrawer?: boolean;
  /** Simple controls (desktop): a left-click on the ground already sends the selected units. */
  simple?: boolean;
  /** The nation's MCV: on the field, queued in a factory, or none (for the no-yard advice). */
  mcv?: 'field' | 'queued' | 'none';
  /** HudSnapshot.mcvDeploying: DEPLOY MCV was pressed and the MCV is on its way (the spare-MCV row goes). */
  mcvDeploying?: boolean;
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
  const state: OrdersState = { owned, armyCount, radar, harvesters, refineryRoom };
  const done = STEPS.map((s) => {
    if (s.done(state)) ticked.add(s.key);
    return ticked.has(s.key);
  });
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
  // The second harvester comes from the War Factory: until one stands, the orders move past it.
  const blocked = STEPS.map((s) => s.key === 'harvester2' && owned('war_factory') === 0);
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
  const rebuild = next === -1 && force === 0;
  // Polish loop 37: ATTACK launched with any army (even one unit) though the wipe lesson says 10+.
  // Below attackReadyUnits it stays clickable but amber, offers Train, and asks for a second tap.
  // Playtest 10 (phone): through the whole assault the order still said 'press ATTACK' with a live
  // 'ATTACK (8/10)' button, as if the attack had never started. While it runs, the order follows it.
  const attackRunning = next === -1 && !rebuild && !!attackUnderway && attackUnderway.live > 0;
  // Polish loop 51 (playtest 9: 28 units died in ~70 s with no way out offered): a losing push can be pulled back.
  const recallShown = attackRunning && !!attackUnderway && !!onRecall && attackUnderway.live <= Math.ceil(attackUnderway.sent * RECALL_AT_SHARE);
  const runningWhy = recallShown ? RECALL_WHY : ATTACK_UNDERWAY_WHY;
  // Playtest 11: sized by the enemy defences seen so far (an 18-unit push died to 7 Gun Turrets).
  const readyAt = attackReadyUnits(enemyDefences, wipedPushMax);
  const strength = attackArmyStrength ?? force;
  const smallForce = next === -1 && !rebuild && !attackRunning && strength < readyAt;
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
    setExpanded(null);
  }
  const expanded = expandedPref ?? false;
  // No Construction Yard (sold or lost): nothing can be built until the MCV deploys.
  const noYard = structures.length > 0 && structures.every((s) => s.reason === 'Requires Construction Yard');
  /** A structure the player can start placing right now (not already going up). */
  const buildable = (id: string | undefined) => {
    const b = id ? structures.find((x) => x.id === id) : undefined;
    return b && b.available && b.permitted && !building(b.id) ? b.id : null;
  };
  /**
   * A structure that cannot be built yet ('Requires Radar Dome'): the first of its missing
   * prerequisites the player can start placing now, else null.
   */
  const prereqOf = (id: string | undefined): HudStructureButton | null => {
    const b = id ? structures.find((x) => x.id === id) : undefined;
    if (!b || b.available || !b.reason?.startsWith('Requires ') || b.reason === 'Requires Construction Yard') return null;
    for (const name of b.reason.replace(/^Requires /, '').split(/,\s*/)) {
      const pre = structures.find((x) => x.name === name);
      if (pre && buildable(pre.id)) return pre;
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
  const stepBuild = (i: number) => (noYard ? null : (powerFirst(stepStructure(i)) ?? buildable(stepStructure(i))));
  // After the checklist: the next build goal (Tech Center, Superweapon Site, a second Refinery).
  // Polish loop 51: the base field running out (a forecast, before income falls) puts expanding first,
  // and once the opening is past the War Factory it shows as an extra row before the checklist is done.
  const oreLowNow = oreLow && owned('refinery') > 0;
  const incomeLow = (incomePerMin !== null && incomePerMin < LOW_INCOME_PER_MIN && owned('refinery') > 0) || oreLowNow;
  const oreEarly = oreLowNow && next > STEPS.findIndex((x) => x.key === 'war_factory');
  const exists = (id: string) => structures.some((x) => x.id === id);
  const goalRaw = next === -1 || oreEarly ? nextLateGoal(owned, exists, incomeLow, oreLowNow) : null;
  const goalPick = heldLateGoal(heldGoal, goalRaw, elapsedSeconds, owned, exists, oreLowNow, building);
  if ((goalPick?.key ?? null) !== (heldGoal?.key ?? null)) setHeldGoal(goalPick ? { key: goalPick.key, since: elapsedSeconds } : null);
  const lateGoal = next === -1 ? goalPick : goalPick?.key === 'expand' ? goalPick : null;
  /** Phones in the opening: the one line is the expand order while the base ore runs out. */
  const orePhone = next !== -1 && !!lateGoal;
  // Playtest 8: the starting spare MCV sat idle all match. Once the opening is done, suggest it.
  // Playtest 12: the row stayed while the MCV was already driving to deploy.
  const spareMcv = next === -1 && !noYard && mcv === 'field' && !mcvDeploying && !!onDeployMcv;
  const latePowerFirst = lateGoal ? !building(lateGoal.structure) && overloads(lateGoal.structure) : false;
  // Playtest 9: the Radar Dome was razed after its step was ticked, and the Tech Center goal showed
  // '(Requires Radar Dome)' with no button. Its missing prerequisite gets the BUILD instead.
  const latePrereq = lateGoal && !latePowerFirst && !building(lateGoal.structure) ? prereqOf(lateGoal.structure) : null;
  const lateBuild = lateGoal ? (latePowerFirst ? buildable('power_plant') : (buildable(lateGoal.structure) ?? latePrereq?.id ?? null)) : null;
  const lateButton = lateGoal ? structures.find((x) => x.id === lateGoal.structure) : undefined;
  const lateReason = lateButton && !lateButton.available ? (lateButton.reason ?? null) : null;
  const latePrereqText = latePrereq && lateButton ? `Build a ${latePrereq.name} first: the ${lateButton.name} needs one.` : null;
  const expandNoRoom = lateGoal?.key === 'expand' && refineryRoom === false && !latePowerFirst && !latePrereq;
  const lateWhy = lateGoal ? (latePrereqText ?? (expandNoRoom ? expandNoRoomWhy(mcv === 'field') : lateGoal.why)) : null;
  // The order on screen: on low power the Power Plant comes first (the phone line says so too).
  const shownBuild = hidden || noYard ? null : lowPower ? buildable('power_plant') : next === -1 ? (expandNoRoom ? null : lateBuild) : stepBuild(next);
  // Army step: a combat unit that can be queued now.
  // Playtest 5: always the cheapest meant five riflemen even with a War Factory up (they lost to a few
  // tanks). Polish loop 26: the War Factory's cheapest armed unit is the Recon Buggy, a scout that small
  // arms make weak against armour, so its cheapest main-line unit (cannon warhead: a battle tank, or a
  // country's unique tank) comes first ("Tanks win battles"), then its cheapest armed unit, then any.
  const cheapest = (list: readonly HudUnitButton[]) =>
    list.filter((u) => u.available && u.permitted && u.matchup !== null).reduce<HudUnitButton | null>((best, u) => (!best || u.cost < best.cost ? u : best), null);
  const lineUnit = (list: readonly HudUnitButton[]) => cheapest(list.filter((u) => u.warhead === 'cannon'));
  // Polish loop 38: while the War Factory is still going up its units are not available yet, and the
  // Barracks fallback offered 'TRAIN 5 RIFLEMEN' (an infantry army that ticked the step off and lost to
  // tanks). Wait for the factory instead; the Barracks fallback stays for a nation with no factory at all.
  const factoryPick = lineUnit(factoryUnits) ?? cheapest(factoryUnits);
  // Playtest 11: with money piling up, the surplus and rebuild Train still offered Light Tanks after
  // Heavy Tanks were unlocked. A big bank buys the factory's strongest main-line unit.
  const priciest = (list: readonly HudUnitButton[]) =>
    list.filter((u) => u.available && u.permitted && u.matchup !== null).reduce<HudUnitButton | null>((best, u) => (!best || u.cost > best.cost ? u : best), null);
  const richPick = credits >= SURPLUS_CREDITS ? (priciest(factoryUnits.filter((u) => u.warhead === 'cannon')) ?? factoryPick) : factoryPick;
  const awaitFactory = !factoryPick && building('war_factory');
  // A refinery with no harvester earns nothing (its free harvester comes once): say so and offer one.
  const noHarvester = owned('refinery') > 0 && harvesters === 0;
  // Playtest 10: with no harvester the army TRAIN buttons spent the last funds below the harvester's
  // price and income stayed at $0. The harvester comes first: no army Train until one is back.
  const trainUnit =
    !noHarvester && ((next >= 0 && STEPS[next].key === 'army') || rebuild || smallForce)
      ? ((rebuild || smallForce ? richPick : factoryPick) ?? (awaitFactory ? null : cheapest(units)))
      : null;
  // The army step's Train queues what the step still needs (counting combat units already queued),
  // up to 5 per tap (the sim's MAX_BUILD_COUNT; the controller trims it to the queue room).
  const queuedArmy = units.reduce((n, u) => (u.matchup !== null && !u.harvester ? n + u.queued : n), 0);
  // 0 once the queue covers the step: the button turns into a disabled "Training… n queued".
  const queuedStrength = units.reduce((n, u) => (u.matchup !== null && !u.harvester ? n + u.queued * (u.strength ?? 1) : n), 0);
  const trainCount =
    smallForce || rebuild
      ? strengthTrainCount(readyAt, strength, queuedStrength, trainUnit?.strength ?? 1)
      : armyTrainCount(ARMY_GOAL, armyCount, queuedArmy);
  const harvesterButton = noHarvester ? (units.find((u) => u.harvester) ?? null) : null;
  // The second-harvester step's one-tap Train (polish loop 62), the same button as the replacement's.
  const harvesterStep = next >= 0 && STEPS[next].key === 'harvester2' && !noYard ? (units.find((u) => u.harvester && u.permitted) ?? null) : null;
  const harvesterUnit = harvesterButton && harvesterButton.available && harvesterButton.permitted ? harvesterButton : null;
  // Playtest 8: with the Barracks lost too, the War Factory is locked: name what to rebuild first.
  const factoryBtn = structures.find((x) => x.id === 'war_factory');
  const factoryPrereq =
    factoryBtn && !factoryBtn.available && factoryBtn.reason?.startsWith('Requires ') && factoryBtn.reason !== 'Requires Construction Yard'
      ? factoryBtn.reason.replace(/^Requires /, '')
      : null;
  // Playtest 10: the harvester cost more than the bank and income was $0: the only way out is selling.
  const harvesterBroke = !!harvesterButton && harvesterButton.permitted && !harvesterButton.available && harvesterButton.reason === 'Insufficient funds' && owned('war_factory') > 0;
  const harvesterText = harvesterBroke && harvesterButton
    ? noHarvesterBrokeText(harvesterButton.cost, credits)
    : harvesterButton && owned('war_factory') > 0 ? NO_HARVESTER_TRAIN : factoryPrereq ? `No harvester: build a ${factoryPrereq}, then a War Factory to replace it` : NO_HARVESTER_FACTORY;
  // No harvester to train: BUILD the War Factory, or what it waits for, in one tap.
  const harvesterBuild = noHarvester && !harvesterButton?.available && owned('war_factory') === 0
    ? (buildable('war_factory') ?? (factoryPrereq ? buildable(structures.find((x) => x.name === factoryPrereq)?.id) : null))
    : null;
  const stalled = !noHarvester && harvestersStalled > 0;
  // Playtest 9 (phone): the refinery step stays ticked, so a razed refinery (income $0) left the order
  // on 'Build a second Power Plant'. Rebuilding it comes first, with its own BUILD.
  const noRefinery = !noYard && ticked.has('refinery') && owned('refinery') === 0 && !building('refinery');
  const refineryBuild = noRefinery ? (buildable('refinery') ?? prereqOf('refinery')?.id ?? null) : null;
  const refineryPre = noRefinery && !buildable('refinery') ? prereqOf('refinery') : null;
  const refineryHint = refineryPre
    ? `Your funds stop without one. Build a ${refineryPre.name} first, then the Ore Refinery.`
    : 'Your funds stop without one. Press BUILD: the green outline is a good spot next to ore.';
  // Playtest 9: funds piled up to $23,000 while one War Factory trained. A large bank once the army is
  // under way gets a way to spend it: a second War Factory, else a batch of tanks.
  const armyStep = STEPS.findIndex((x) => x.key === 'army');
  // Playtest 10: 'Funds piling up: spend them' showed while saving for the $5,000 Superweapon Site the
  // Next goal asked for. Money the shown goal still needs is not surplus.
  const goalSaving = lateGoal && lateButton && lateButton.permitted && !building(lateGoal.structure) ? lateButton.cost : 0;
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
    attackRunning && !noYard && !noRefinery && !noHarvester && !lowPower && owned('war_factory') > 0 && richPick && uncommittedCredits(credits, units) - goalSaving >= richPick.cost
      ? richPick
      : null;
  // Polish loop 61: the cap was 5 for the whole nation, so a second War Factory never got a batch.
  const factories = owned('war_factory');
  const keepTrainCount = surplusTrainCount(queuedArmy, factories);
  const surplusUnit = surplus && !surplusBuild && !smallForce && !rebuild && !keepTrainUnit && owned('war_factory') > 0 && STEPS[next]?.key !== 'army' ? richPick : null;
  const surplusCount = surplusTrainCount(queuedArmy, factories);
  const surplusText = `Funds piling up ($${Math.floor(credits).toLocaleString('en-US')}): spend them`;
  const factoryGain = repeatOverflow ? 'A third War Factory trains tanks half as fast again' : 'A second War Factory trains tanks twice as fast';
  const surplusWhy = surplusBuild
    ? surplusFactoryPower
      ? `${factoryGain}, but it uses ${factoryPowerUse} power and you have ${Math.max(0, powerSpare ?? 0)} spare. Build a Power Plant first: press BUILD.`
      : `${factoryGain}. Press BUILD.`
    : surplusUnit
      ? `Unspent money does not fight. Queue more ${pluralUnit(surplusUnit.name, 2)}.`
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
        className={`pointer-events-auto w-fit rounded-none border bg-black/75 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] min-h-[24px] pointer-coarse:min-h-10 ${
          urgent ? 'border-[#f2b544]/70 text-[#f2b544] motion-safe:animate-pulse' : 'border-slate-700/70 text-[#2dd4bf] hover:text-[#e6edf3]'
        }`}
      >
        Orders ›
      </button>
    );
  }
  const attack = rebuild
    ? REBUILD_ARMY_TEXT
    : attackRunning && attackUnderway
      ? attackUnderwayText(attackUnderway.live, attackUnderway.sent, enemyDirection, enemyBuildingsKnown, enemyRemnantsOnly)
      : attackOrderText(enemyDirection, touch, simple, enemyRemnantsOnly, !!onAttack, armyKey);
  const yardOrder = noYardOrder(mcv, owned('war_factory') > 0 && owned('tech_center') > 0, touch);
  const deploy = yardOrder.long;
  const hint = (i: number) => {
    const s = STEPS[i];
    if (s.structure && noYard) return deploy;
    if (s.structure && building(s.structure)) return 'Under construction…';
    // Shared nation: another seat holds the building role, so this seat cannot pick it.
    const btn = s.structure ? structures.find((x) => x.id === s.structure) : undefined;
    if (btn && !btn.permitted) return `${btn.heldBy ?? 'Another seat builds this'}: it ticks off when they build it.`;
    // Its prerequisite is still going up (the order moved on while it builds): say what it waits for.
    if (btn && !btn.available && btn.reason?.startsWith('Requires ') && !noYard) return `${s.why} ${btn.reason}: it unlocks once that is built.`;
    const want = stepStructure(i);
    const wantBtn = want ? structures.find((x) => x.id === want) : undefined;
    if (wantBtn && want && !building(want) && overloads(want) && buildable('power_plant'))
      return `Build a Power Plant first: a ${wantBtn.name} uses ${-wantBtn.power} power and you have ${Math.max(0, powerSpare ?? 0)} spare. Press BUILD.`;
    // The step's own BUILD button arms placement directly (playtest 5: the text sent players to the sidebar).
    const pick = stepBuild(i) && onBuild ? 'Press BUILD' : 'Pick it in the sidebar';
    // Playtest 9: BUILD starts every structure's ghost on a valid suggested spot (the turret's faces the enemy).
    if (s.structure === 'gun_turret')
      return stepBuild(i) && onBuild
        ? `${s.why} Press BUILD: the green outline faces the enemy. ${touch ? 'Tap' : 'Click'} it to build.`
        : `${s.why} ${pick}, then ${touch ? 'tap' : 'click'} on the side facing the enemy.`;
    // Playtest 5: a refinery placed on the far side of the base sent its harvester on a long detour.
    // Polish loop 43: BUILD starts the ghost on the best ore-ward spot and the ghost shows the trip.
    if (s.structure === 'refinery')
      return stepBuild(i) && onBuild
        ? `${s.why} Press BUILD: the green outline is a good spot next to ore. ${touch ? 'Tap' : 'Click'} it to build (a short trip means faster income).`
        : `${s.why} ${pick}, then ${touch ? 'tap' : 'click'} between your base and the nearest ore field (short harvester trips).`;
    if (s.structure)
      return stepBuild(i) && onBuild
        ? `${s.why} Press BUILD: the green outline is a free spot. ${touch ? 'Tap' : 'Click'} it to build.`
        : `${s.why} ${pick}, then ${touch ? 'tap' : 'click'} near your base.`;
    // Playtest 8: '4/5 ready' beside a tanks-only line read as if the infantry did not count. They do.
    // Playtest 10: 'Infantry from the Barracks count too' beside a locked AFTER WAR FACTORY read as an
    // order with no button. Units already on the field count (infantry included); new ones are tanks.
    if (s.key === 'army' && awaitFactory) return `${FACTORY_WAIT_HINT} Every unit you train counts, infantry included (not your starting squad): ${Math.min(armyCount, ARMY_GOAL)}/${ARMY_GOAL} ready.`;
    if (s.key === 'army') return `${s.why} ${Math.min(armyCount, ARMY_GOAL)}/${ARMY_GOAL} ready.`;
    if (s.key === 'radar' && radar === 'low_power') return 'Radar is built but unpowered: build a Power Plant.';
    // Playtest 6 phone: the minimap is only in the drawer, so 'switch on the minimap' found nothing on screen.
    if (s.key === 'radar' && minimapInDrawer) return `${s.why} Open BUILD & COMMAND to see it.`;
    return s.why;
  };
  const actionClass =
    'shrink-0 rounded-sm border border-[#2dd4bf]/60 bg-[#2dd4bf]/15 px-2 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#2dd4bf] hover:bg-[#2dd4bf]/25 min-h-[24px] pointer-coarse:min-h-10';
  const harvesterStepAction =
    harvesterStep && onTrain ? (
      harvesterStep.queued > 0 ? (
        <button type="button" disabled className={`${actionClass} cursor-not-allowed opacity-60`} title="Your harvester is in the War Factory queue">
          Training… 1 queued
        </button>
      ) : (
        <button
          type="button"
          disabled={!harvesterStep.available}
          onClick={() => onTrain(harvesterStep.id, harvesterStep.producerId, 1)}
          className={`${actionClass} ${harvesterStep.available ? '' : 'cursor-not-allowed opacity-60'}`}
          title={harvesterStep.available ? `Train a ${harvesterStep.name} ($${harvesterStep.cost})` : (harvesterStep.reason ?? `Train a ${harvesterStep.name}`)}
        >
          Train<span className="sr-only"> {harvesterStep.name}</span>
        </button>
      )
    ) : null;
  const attackClass =
    'shrink-0 rounded-sm border border-[#f87171]/70 bg-[#f87171]/15 px-2 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#f87171] hover:bg-[#f87171]/25 min-h-[24px] pointer-coarse:min-h-10';
  const actionButton = (build: string | null, label: string, allowTrain: boolean) =>
    build && onBuild ? (
      <button type="button" onClick={() => onBuild(build)} className={actionClass}>
        Build<span className="sr-only"> {label}</span>
      </button>
    ) : trainUnit && onTrain && allowTrain && trainCount === 0 ? (
      <button type="button" disabled className={`${actionClass} cursor-not-allowed opacity-60`} title="Enough units are queued for this step">
        Training… {queuedArmy} queued
      </button>
    ) : trainUnit && onTrain && allowTrain ? (
      <button
        type="button"
        onClick={() => onTrain(trainUnit.id, trainUnit.producerId, trainCount)}
        className={actionClass}
        title={trainCount > 1 ? `Train ${trainCount} ${pluralUnit(trainUnit.name, trainCount)} ($${trainUnit.cost} each)` : `Train ${withArticle(trainUnit.name)} ($${trainUnit.cost})`}
      >
        {/* The unit is on the button (playtest 6: 'TRAIN ×5' did not say what it trains). Playtest 12: after
            'Train 5 Light Tanks' the button read 'Train 1 Light Tank', as if the tap had queued one: with
            some already queued it asks for 'more'. */}
        Train {trainCount} {queuedArmy > 0 ? 'more ' : ''}{pluralUnit(trainUnit.name, trainCount)}
      </button>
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
      <button type="button" disabled className={`${actionClass} cursor-not-allowed opacity-60`} title={`Unlocks once your ${w} is built`}>
        After {w}
      </button>
    ) : null;
  };
  const deployAction =
    noYard && mcv === 'field' && onDeployMcv ? (
      <button type="button" onClick={onDeployMcv} className={actionClass} title="Your MCV stops and unpacks into a Construction Yard (F)">
        Deploy MCV
      </button>
    ) : null;
  const stalledActions =
    stalled && (onShowHarvester || onSell) ? (
      <span className="flex gap-1.5">
        {onShowHarvester && (
          <button type="button" onClick={onShowHarvester} className={actionClass} title="Centre the view on the idle harvester">
            Show
          </button>
        )}
        {onSell && (
          <button type="button" onClick={onSell} className={actionClass} title={`Sell mode: ${touch ? 'tap' : 'click'} a building that walls the harvester in`}>
            Sell<span className="sr-only"> a building in the way</span>
          </button>
        )}
      </span>
    ) : null;
  const stalledHint = `Funds stop until it reaches ore. If your buildings wall it in, press SELL and ${touch ? 'tap' : 'click'} one in the way; if the ore nearby is used up, build a Refinery by fresh ore.`;
  const harvesterAction =
    harvesterUnit && onTrain ? (
      <button
        type="button"
        onClick={() => onTrain(harvesterUnit.id, harvesterUnit.producerId, 1)}
        className={actionClass}
        title={`Train a ${harvesterUnit.name} ($${harvesterUnit.cost})`}
      >
        Train<span className="sr-only"> {harvesterUnit.name}</span>
      </button>
    ) : harvesterBroke && onSell ? (
      <button type="button" onClick={onSell} className={actionClass} title={`Sell mode: ${touch ? 'tap' : 'click'} a building you can spare`}>
        Sell<span className="sr-only"> a building for cash</span>
      </button>
    ) : harvesterBuild && onBuild && !noYard ? (
      <button type="button" onClick={() => onBuild(harvesterBuild)} className={actionClass}>
        Build<span className="sr-only"> {structures.find((x) => x.id === harvesterBuild)?.name}</span>
      </button>
    ) : null;
  const refineryAction =
    refineryBuild && onBuild ? (
      <button type="button" onClick={() => onBuild(refineryBuild)} className={actionClass}>
        Build<span className="sr-only"> {structures.find((x) => x.id === refineryBuild)?.name}</span>
      </button>
    ) : null;
  const amberClass =
    'shrink-0 rounded-sm border border-[#f2b544]/70 bg-[#f2b544]/15 px-2 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#f2b544] hover:bg-[#f2b544]/25 min-h-[24px] pointer-coarse:min-h-10';
  // Polish loop 61: with every queue full, or two War Factories or more, a capped Train batch left
  // money piling up beside a greyed-out button. Repeat keeps every factory building instead.
  const repeatAction = (u: HudUnitButton, count: number) =>
    !onToggleRepeat ? null : u.repeat ? (
      <button type="button" disabled className={`${amberClass} cursor-not-allowed opacity-60`} title={`${REPEAT_WHY} Turn it off on the unit in the sidebar.`}>
        Repeat on<span className="sr-only">: {pluralUnit(u.name, 2)} training</span>
      </button>
    ) : count === 0 || factories >= 2 ? (
      <button type="button" onClick={() => onToggleRepeat(u.id)} className={amberClass} title={REPEAT_WHY}>
        Keep training {pluralUnit(u.name, 2)}
      </button>
    ) : null;
  const surplusRepeat = surplusUnit ? repeatAction(surplusUnit, surplusCount) : null;
  const surplusAction = surplusBuild ? (
    actionButton(surplusBuild, surplusFactoryPower ? 'Power Plant' : 'War Factory', false)
  ) : surplusRepeat ? (
    surplusRepeat
  ) : surplusUnit && onTrain ? (
    // Playtest 11: the label counted the top-up (5 -> 1 -> 3 -> 4 -> 2) and turned into 'Training...'
    // as the queue moved, so the rows below jumped and clicks hit ATTACK. One steady label; the count
    // is in the title, and a full queue only dims it.
    <button
      type="button"
      disabled={surplusCount === 0}
      onClick={() => onTrain(surplusUnit.id, surplusUnit.producerId, surplusCount)}
      className={`${actionClass} ${surplusCount === 0 ? 'cursor-not-allowed opacity-60' : ''}`}
      title={
        surplusCount === 0
          ? `${queuedArmy} queued: each starts when the one before it finishes`
          : `Train ${surplusCount} ${pluralUnit(surplusUnit.name, surplusCount)} ($${surplusUnit.cost} each)`
      }
    >
      Train {pluralUnit(surplusUnit.name, 2)}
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
        className={`${actionClass} ${keepTrainCount === 0 ? 'cursor-not-allowed opacity-60' : ''}`}
        title={
          keepTrainCount === 0
            ? `${queuedArmy} queued: they join the next ATTACK`
            : `Train ${keepTrainCount} ${pluralUnit(keepTrainUnit.name, keepTrainCount)} ($${keepTrainUnit.cost} each): they join the next ATTACK`
        }
      >
        Train {pluralUnit(keepTrainUnit.name, 2)}
      </button>
    ) : null;
  // The final order's one tap (polish loop 28): newcomers finished the checklist and stalled at a
  // paragraph that asked for Q, G and a click somewhere off-screen.
  const smallForceHint = smallForceText(force, strength, readyAt, enemyDefences);
  // Playtest 12: a big infantry army has the numbers but not the strength: the confirm says which.
  const manyWeak = force >= readyAt;
  const attackAction = rebuild ? (
    actionButton(null, REBUILD_ARMY_TEXT, true)
  ) : attackRunning ? (
    recallShown && attackUnderway ? (
      <button type="button" onClick={onRecall} className={amberClass} title={`${RECALL_WHY}${touch ? '' : ' (Shift+E)'}`}>
        Pull back ({attackUnderway.live}/{attackUnderway.sent})
      </button>
    ) : null
  ) : next === -1 && onAttack ? (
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
          className={amberClass}
          title={smallForceHint}
        >
          {confirmAttack
            ? manyWeak
              ? touch
                ? 'Mostly infantry? Tap again'
                : 'Attack with mostly infantry? Click again'
              : touch
                ? `Only ${force}? Tap again`
                : `Attack with only ${force}? Click again`
            : `Attack (${shownStrength(strength)}/${readyAt})`}
        </button>
      ) : force > 0 ? (
        <button type="button" onClick={onAttack} className={attackClass} title="Send your whole army: it attack-moves there and fights on the way">
          Attack
        </button>
      ) : (
        <button type="button" disabled className={`${attackClass} cursor-not-allowed opacity-50`} title="Train units first">
          Train units first
        </button>
      )
    ) : null;
  // Polish loop 58: before the enemy base has been seen, one tap sends a scout so its turrets show.
  const scoutAction =
    enemyDefences === null && next === -1 && !rebuild && !attackRunning && force > 0 && onScout ? (
      <button type="button" onClick={onScout} className={amberClass} title="Send one fast unit to see the enemy base and its defences">
        Scout
      </button>
    ) : null;
  // The low-power alert's own one-tap BUILD (playtest 7: it was the only urgent alert without one).
  const powerBuild = lowPower && !noYard ? buildable('power_plant') : null;
  const shownText = noYard
    ? yardOrder.short
    : noRefinery
      ? NO_REFINERY
      : noHarvester
      ? harvesterText
      : stalled
        ? HARVESTER_STALLED
        : lowPower
          ? POWER_LOW
          : next === -1
            ? attack
            : orePhone && lateGoal
              ? lateGoal.text
              : allUnderway && underwayNames.length > 0
              ? `${UNDERWAY_PREFIX} ${[...new Set(underwayNames)].join(' and ')}…`
              : STEPS[next].text;
  // Phones, collapsed: the one-tap attack order in a form that fits two lines with its win rule.
  const oneTapOrder = next === -1 && !rebuild && !attackRunning && !enemyRemnantsOnly && !!onAttack;
  const phoneText = !expanded && shownText === attack && oneTapOrder ? ATTACK_ORDER_SHORT_TEXT : shownText;
  // Phones: the army step carries its count on the line itself, and tapping the line shows the step's
  // 'why' (the desktop list's hint). Playtest 5: phone players never saw progress or guidance.
  const phoneProgress = !noYard && !noRefinery && !noHarvester && !stalled && !lowPower && !orePhone && next >= 0 && STEPS[next].key === 'army' ? ` · ${Math.min(armyCount, ARMY_GOAL)}/${ARMY_GOAL}` : '';
  const phoneHint = noYard ? deploy : noRefinery ? refineryHint : stalled ? stalledHint : noHarvester || lowPower ? null : rebuild ? rebuildArmyWhy(lastAttackLost, lastAttackLostReason) : attackRunning ? runningWhy : smallForce ? `${smallForceHint}.` : next === -1 ? ([spareMcv ? `${SPARE_MCV_TEXT}: ${SPARE_MCV_WHY}` : null, lateGoal ? `Next goal: ${lateGoal.text}. ${latePowerFirst ? 'Build a Power Plant first: it needs more power than you have spare.' : lateWhy}` : null, surplus ? `${surplusText}. ${surplusWhy}` : null].filter(Boolean).join(' ') || null) : orePhone && lateWhy ? `Ore near your base is running out. ${lateWhy}` : hint(next);
  // Phones, small force (playtest 8): the Train shortcut sits beside the amber ATTACK on a row of its
  // own; on one line the confirm label squeezed the order text to 12 px.
  const phoneArmyRow = !noYard && !noRefinery && !noHarvester && !stalled && !lowPower && smallForce && !!attackAction;
  // Playtest 10: with ATTACK, SURPLUS, SPARE MCV and NEXT GOAL all up the panel grew to ~480 px over
  // the west third of the battlefield. Only the first of these extra rows keeps its explanation; the
  // others are one line with their button (the explanation moves to the hover title).
  const surplusShown = surplus && (!!surplusAction || (next === -1 && !rebuild && !smallForce));
  const goalShown = !!lateGoal && !noYard;
  const extras = [surplusShown ? 'surplus' : null, spareMcv ? 'mcv' : null, goalShown ? 'goal' : null].filter((x): x is string => x !== null);
  const fullRow = (k: string) => extras[0] === k;
  /** The goal's state when it changes what BUILD does (else null), and its plain explanation. */
  const goalState = !lateGoal
    ? null
    : building(lateGoal.structure)
      ? 'Under construction…'
      : latePowerFirst && lateButton
        ? `Build a Power Plant first: a ${lateButton.name} uses ${-lateButton.power} power and you have ${Math.max(0, powerSpare ?? 0)} spare.`
        : expandNoRoom
          ? lateWhy
          : latePrereqText;
  const goalWhy = lateGoal ? `${lateGoal.why}${lateReason ? ` (${lateReason})` : ''}` : '';
  const extraClass = (k: string) =>
    `mt-1 border-t border-[#1f2a36] pt-1.5 text-[12px] leading-snug text-[#e6edf3] ${fullRow(k) ? '' : 'flex flex-wrap items-center justify-between gap-x-2 gap-y-1'}`;
  const hideButton = (
    <button
      type="button"
      onClick={() => setHidden(true)}
      className="-mr-1 min-h-[28px] shrink-0 px-1 pointer-coarse:min-h-10 pointer-coarse:min-w-10 font-mono text-[10px] uppercase tracking-[0.14em] text-[#7b8a99] hover:text-[#e6edf3]"
    >
      Hide<span className="sr-only"> field orders</span>
    </button>
  );
  return (
    <>
      {/* Phones (narrow or short, as GameCanvas's `narrow`): the current step only, one line. */}
      <section
        aria-label="Field orders"
        onPointerUp={onPointerUp}
        className={`pointer-events-auto flex ${phoneArmyRow ? 'flex-wrap' : ''} max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-sm border border-[#1f2a36] border-l-2 border-l-[#2dd4bf] bg-[#0d131a]/90 px-2 py-1 text-[11px] leading-snug text-slate-200 sm:hidden short:flex`}
      >
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#2dd4bf]">Orders</span>
        {/* Tap the line to read it whole with its hint (the final attack order does not fit one phone line).
            Collapsed it may wrap to two lines (playtest 7: 'Train 5 combat unit…' beside TRAIN 5 RIFLEMEN). */}
        {/* The clamp sits on an inner span (playtest 8: on the 40 px touch button a clamped 2-line text
            showed the top half of a third line below the ellipsis). */}
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="flex min-w-0 flex-1 flex-col justify-center text-left pointer-coarse:min-h-10"
        >
          <span className={expanded ? 'whitespace-normal' : 'line-clamp-2 break-words'}>
            {phoneText}
            {phoneProgress && <span className="font-mono text-[#2dd4bf]">{phoneProgress}</span>}
          </span>
          {expanded && phoneHint && <span className="block text-[11px] text-[#7b8a99]">{phoneHint}</span>}
        </button>
        {phoneArmyRow ? (
          <>
            {hideButton}
            <span className="flex w-full justify-end gap-1.5">
              {actionButton(null, 'combat units', true)}
              {attackAction}
              {scoutAction}
            </span>
          </>
        ) : noYard
          ? deployAction
          : noRefinery
            ? refineryAction
            : noHarvester
            ? harvesterAction
            : stalled
              ? stalledActions
              : next === -1 && !lowPower && attackAction
              ? attackAction
              : next === -1 && attackRunning
              ? // Playtest 11 (phone): the line says the attack is under way, so a bare BUILD beside it read
                // as the attack's button. The goal's BUILD names what it builds.
                (lateBuild && onBuild && !expandNoRoom && !lowPower ? (
                  <button type="button" onClick={() => onBuild(lateBuild)} className={actionClass} title={lateGoal?.text}>
                    Build {structures.find((x) => x.id === lateBuild)?.name ?? ''}
                  </button>
                ) : keepTrainAction)
              : orePhone && !lowPower && lateGoal
              ? (expandNoRoom ? null : actionButton(lateBuild, lateGoal.text, false))
              : ((!lowPower ? harvesterStepAction : null) ?? actionButton(shownBuild, shownText, !lowPower) ?? (!lowPower && next >= 0 ? waitChip(next) : null))}
        {!phoneArmyRow && hideButton}
      </section>
      <section
        aria-labelledby="orders-title"
        onPointerUp={onPointerUp}
        className="pointer-events-auto hidden w-[17rem] max-w-[calc(100vw-1.5rem)] shrink-0 rounded-sm border border-[#1f2a36] border-l-2 border-l-[#2dd4bf] bg-[#0d131a]/90 px-3 py-2.5 text-slate-200 sm:block short:hidden"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="orders-title" className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-[#2dd4bf]">
            Field orders
          </h2>
          {hideButton}
        </div>
        {noRefinery && (
          <p role="status" className="mt-1.5 border-l-2 border-[#f87171] pl-2 text-[12px] font-semibold leading-snug text-[#f87171]">
            {NO_REFINERY}
            <span className="block text-[11px] font-normal text-[#7b8a99]">{refineryHint}</span>
            {refineryAction && <span className="mt-1 block">{refineryAction}</span>}
          </p>
        )}
        {noHarvester && (
          <p role="status" className="mt-1.5 border-l-2 border-[#f87171] pl-2 text-[12px] font-semibold leading-snug text-[#f87171]">
            {harvesterText}
            <span className="block text-[11px] font-normal text-[#7b8a99]">
              {harvesterBroke
                ? `Income is stopped. Press SELL and ${touch ? 'tap' : 'click'} a building you can spare (a Gun Turret or a Barracks), then train the harvester.`
                : 'Your refinery earns nothing without one: funds stay frozen until a harvester is back.'}
            </span>
            {harvesterAction && <span className="mt-1 block">{harvesterAction}</span>}
          </p>
        )}
        {stalled && (
          <p role="status" className="mt-1.5 border-l-2 border-[#f87171] pl-2 text-[12px] font-semibold leading-snug text-[#f87171]">
            {HARVESTER_STALLED}
            <span className="block text-[11px] font-normal text-[#7b8a99]">{stalledHint}</span>
            {stalledActions && <span className="mt-1 block">{stalledActions}</span>}
          </p>
        )}
        {noYard && (
          <p role="status" className="mt-1.5 border-l-2 border-[#f2b544] pl-2 text-[12px] font-semibold leading-snug text-[#f2b544]">
            {yardOrder.short}
            <span className="block text-[11px] font-normal text-[#7b8a99]">{deploy}</span>
            {deployAction && <span className="mt-1 block">{deployAction}</span>}
          </p>
        )}
        {lowPower && !noYard && (
          <p role="status" className="mt-1.5 border-l-2 border-[#f2b544] pl-2 text-[12px] font-semibold leading-snug text-[#f2b544]">
            {POWER_LOW}
            <span className="block text-[11px] font-normal text-[#7b8a99]">Production and repairs run at half speed, turrets and emplacements fire at half rate, and the radar is off until power is back.</span>
            {powerBuild && onBuild && <span className="mt-1 block">{actionButton(powerBuild, 'Power Plant', false)}</span>}
          </p>
        )}
        <ol className="mt-1.5 flex flex-col gap-1">
          {/* Playtest 9: once the opening is done its eight ticked lines kept the panel ~600 px tall over
              the west of the base. They fold into one line. */}
          {next === -1 && done.every(Boolean) && (
            <li className="flex gap-2 text-[12px] leading-snug text-[#7b8a99]">
              <span aria-hidden className="mt-[3px] flex h-3 w-3 shrink-0 items-center justify-center border border-[#2dd4bf] text-[9px] text-[#2dd4bf]">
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
              <li key={s.key} className={`flex gap-2 text-[12px] leading-snug ${current && !ok ? 'text-[#e6edf3]' : 'text-[#7b8a99]'}`}>
                <span
                  aria-hidden
                  className={`mt-[3px] flex h-3 w-3 shrink-0 items-center justify-center border text-[9px] ${ok ? 'border-[#2dd4bf] text-[#2dd4bf]' : current ? 'border-[#f2b544]' : going ? 'border-[#2dd4bf]/60 text-[#2dd4bf]' : 'border-[#2a3846]'}`}
                >
                  {ok ? '✓' : going ? <span className="motion-safe:animate-pulse">…</span> : ''}
                </span>
                <span>
                  <span className={ok ? 'line-through decoration-[#2a3846]' : current ? 'font-semibold' : going ? 'text-[#b8c4cf]' : ''}>{s.text}</span>
                  <span className="sr-only">{ok ? ' (done)' : current ? ' (next)' : going ? ' (under construction)' : ''}</span>
                  {going && <span className="block text-[11px] text-[#7b8a99]">Under construction…</span>}
                  {current && <span className="block text-[11px] text-[#7b8a99]">{hint(i)}</span>}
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
            <li className="text-[12px] font-semibold text-[#e6edf3]">
              {attack}
              {rebuild && <span className="block text-[11px] font-normal text-[#7b8a99]">{rebuildArmyWhy(lastAttackLost, lastAttackLostReason)}</span>}
              {attackRunning && <span className={`block text-[11px] font-normal ${recallShown ? 'text-[#f2b544]' : 'text-[#7b8a99]'}`}>{runningWhy}</span>}
              {smallForce && <span className="block text-[11px] font-normal text-[#f2b544]">{smallForceHint}.</span>}
              {(attackAction || keepTrainAction) && (
                <span className="mt-1 flex flex-wrap gap-1.5">
                  {smallForce && actionButton(null, 'combat units', true)}
                  {keepTrainAction}
                  {attackAction}
                  {scoutAction}
                </span>
              )}
            </li>
          )}
          {surplusShown && (
            <li className={extraClass('surplus')} title={fullRow('surplus') ? undefined : surplusWhy}>
              <span className="min-w-0">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#f2b544]">Surplus</span>
                <span className="block font-semibold">{surplusText}</span>
              </span>
              {fullRow('surplus') && <span className="block text-[11px] text-[#7b8a99]">{surplusWhy}</span>}
              {surplusAction && <span className={fullRow('surplus') ? 'mt-1 block' : 'shrink-0'}>{surplusAction}</span>}
            </li>
          )}
          {spareMcv && (
            <li className={extraClass('mcv')} title={fullRow('mcv') ? undefined : SPARE_MCV_WHY}>
              <span className="min-w-0">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#2dd4bf]">Spare MCV</span>
                <span className="block font-semibold">{SPARE_MCV_TEXT}</span>
              </span>
              {fullRow('mcv') && <span className="block text-[11px] text-[#7b8a99]">{SPARE_MCV_WHY}</span>}
              <span className={fullRow('mcv') ? 'mt-1 block' : 'shrink-0'}>
                <button type="button" onClick={onDeployMcv} className={actionClass} title="Drives your MCV to open ground by fresh ore and unpacks it there">
                  Deploy MCV
                </button>
              </span>
            </li>
          )}
          {goalShown && lateGoal && (
            <li className={extraClass('goal')} title={fullRow('goal') || goalState ? undefined : goalWhy}>
              <span className="min-w-0">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#2dd4bf]">Next goal</span>
                <span className="block font-semibold">{lateGoal.text}</span>
              </span>
              {fullRow('goal') && <span className="block text-[11px] text-[#7b8a99]">{goalState ?? goalWhy}</span>}
              {lateBuild && onBuild && !expandNoRoom && <span className={fullRow('goal') ? 'mt-1 block' : 'shrink-0'}>{actionButton(lateBuild, latePowerFirst ? 'Power Plant' : latePrereq ? latePrereq.name : lateGoal.text, false)}</span>}
              {/* Compact, the goal's state still shows (under construction, power or a prerequisite first): it changes what BUILD does. */}
              {!fullRow('goal') && goalState && <span className="block w-full text-[11px] text-[#7b8a99]">{goalState}</span>}
            </li>
          )}
        </ol>
      </section>
    </>
  );
}
