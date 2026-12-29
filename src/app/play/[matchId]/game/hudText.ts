/** Small pure HUD wording helpers (no React), shared by HUD components and their checks. */
import { nationOfSeat, type AIDifficultyId, type MatchConfig, type PlayerId, type RemovedBy } from '@/shared/types';
import type { SuperweaponDefinition } from '@/config/countries';
import type { LeadUnit } from '@/config/leadUnits';
import type { DamageClass, UnitDefinition } from '@/config/units';
import { actsLike } from '@/config/weaponWords';
import { COUNTER_HINT } from './matchup';
import { pluralUnit } from './plural';

export { withArticle } from '@/lib/article';
export { pluralUnit, pluralsOf } from './plural';

const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'] as const;

/** The compass name of a way across the map (x east, y south): the same bearing a ridden unit's compass shows. */
export function compassName(dx: number, dy: number): string {
  return COMPASS[(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8];
}

/** Said once, when FINAL_RULES.longWar begins. */
export const LONG_WAR_TEXT = 'A long war: from now on buildings break faster, more so every minute';

/** The one-tap ATTACK on its way or in the fight. `losing`: see losingFight. */
export interface AttackUnderway {
  live: number;
  sent: number;
  losing: boolean;
  /** Still drawing together: the leaders stand and wait. */
  gathering?: boolean;
  /** ...on the way: the next line is not yet the one before the enemy. */
  onTheWay?: boolean;
  /** ...and so many stand in the line already. */
  inLine?: number;
  /** ...and it is being shot at. */
  struck?: boolean;
}

/** An attack may be called lost once this share or less of the force is left. At 0.6 a newcomer's 34 units were 18 before the way back was offered. */
export const RECALL_AT_SHARE = 0.75;
/** ...or this share of its strength, wrecks counted for what is left of them: hulls burn before they are lost. */
const RECALL_AT_STRENGTH = 0.7;
/** Once called lost, a fight must turn this far before the word is taken back... */
const LOSING_HOLD = 1.3;
/** ...and with this share of the force or less left it is not: the few who are left see too little of the enemy to judge by. */
const LOSING_FINAL_SHARE = 0.25;
/** While his buildings fall, an attack with more than this share of its units alive is being won. */
const WINNING_SHARE = 0.5;

/**
 * Whether the one-tap ATTACK is losing: much of it is gone and what stands against it is stronger than what is
 * left (unitStrength by hull). Losses alone are no defeat: an army that took the base for them is winning, and so is one
 * under whose fire buildings fall (`razing`). `against` null: shot at by something nobody sees, which says nothing of its
 * strength; only units lost count then, not burning hulls.
 */
export function losingFight(live: number, sent: number, own: number, against: number | null, was = false, before = 0, razing = false): boolean {
  const mostAlive = live > Math.ceil(sent * RECALL_AT_SHARE);
  if (mostAlive && own > before * RECALL_AT_STRENGTH) return false;
  if (razing && live > sent * WINNING_SHARE) return false;
  if (was && live <= sent * LOSING_FINAL_SHARE) return true;
  if (against === null) return was || !mostAlive;
  return against * (was ? LOSING_HOLD : 1) > own;
}

/**
 * Who holds a duty, from a "Held by Ben (Premier)" lock text (roleGate.heldBy): "Ben (Premier)". Seats
 * that left ("vacant (Premier)") are dropped while someone else holds the duty too.
 */
export function dutyHolder(heldBy: string | null): string {
  if (!heldBy) return 'another commander';
  const who = heldBy.replace(/^Held by /, '').replace(/^Needs /, 'your ');
  return who.replace(/^vacant \([^)]*\) or /, '').replace(/ or vacant \([^)]*\)$/, '');
}

/** Field orders for a job another seat of the nation holds: 'Waiting for Ben (Premier) to build a Power Plant'. */
export function waitingForText(heldBy: string | null, job: string): string {
  const who = dutyHolder(heldBy);
  const vacant = /^vacant \(([^)]*)\)/.exec(who);
  return vacant ? `${vacant[1]} is vacant: claim it to ${job}` : `Waiting for ${who} to ${job}`;
}

/** What a seat that cannot do the current order can do meanwhile, from the duties it does hold. */
export function seatAdvice(can: { army: boolean; mining: boolean; base: boolean; superweapon: boolean }): string {
  const out: string[] = [];
  if (can.army) out.push('You command the army: train units, scout and defend the base.');
  if (can.mining) out.push('You run the mining: train harvesters and keep them on ore.');
  if (can.base) out.push('You run the base: place buildings, and repair or sell them.');
  else if (can.superweapon) out.push('You are President: fire support powers when they are ready.');
  if (!out.length) out.push('Watch the map and warn your team.');
  return out.join(' ');
}

/** How a match is won (polish loop 41: no line in the HUD said so once the one-tap ATTACK existed). */
export const WIN_CONDITION_TEXT = 'Destroy every enemy building to win.';
/** The Controls card's Win row: the condition, and that a nation with no buildings left gives up soon. */
export const WIN_ROW_TEXT = 'Destroy every enemy building, and the truck that can set up a new base (the MCV). A nation left with neither surrenders soon after.';
/** The modifier key a shortcut names: ⌘ on Apple devices (Ctrl + click is a secondary click there), else Ctrl. */
export function modKey(mac: boolean): string {
  return mac ? '⌘' : 'Ctrl';
}

/**
 * The gestures line of a unit's build card. Each ' · ' part is "<gesture>: <action>"; the Controls card
 * must list every gesture (playtest check).
 */
export function unitCardGestures(touch: boolean, mac: boolean): string {
  return touch
    ? 'Tap again: one more · tap ↻: keep training · tap −: cancel one'
    : `Shift + click: queue 5 · ${modKey(mac)} + click or ↻: keep training · right-click: cancel one`;
}

/** The match-start mission line shows for this many seconds of match time. */
export const MISSION_SECONDS = 10;

/**
 * The one-time mission line at match start (HUD chip column). `all`: every enemy HQ's direction,
 * nearest first; with more than one it lists them (playtest 9: a 3-nation match said 'Enemy HQ: south').
 * `ownGoal`: an operation shows a goal of its own, which may be to survive, so this line is not said.
 */
export function missionText(ownGoal: boolean, enemyDirection: string | null, all: readonly string[] = []): string | null {
  if (ownGoal) return null;
  if (all.length > 1) return `Objective: destroy every enemy building. Enemy HQs: ${all.join(', ')}.`;
  return `Objective: destroy every enemy building.${enemyDirection && enemyDirection !== 'near your base' ? ` Enemy HQ: ${enemyDirection}.` : ''}`;
}

/**
 * The phone briefing's short objective line (polish loop 48): the full mission line plus the touch tip
 * stacked to ~27% of a 390x844 screen.
 */
export function missionShortText(ownGoal: boolean, enemyDirection: string | null, all: readonly string[] = []): string | null {
  if (ownGoal) return null;
  if (all.length > 1) return `Destroy every enemy building · HQs ${all.join(', ')}`;
  return `Destroy every enemy building${enemyDirection && enemyDirection !== 'near your base' ? ` · HQ ${enemyDirection}` : ''}`;
}

/**
 * Another nation's no-base chip. With an MCV it may have packed up (sold) its own yard, so it says
 * nothing was destroyed (playtest 9: a sold yard was announced as 'base destroyed').
 */
export function remnantText(name: string, r: { units: number; surrenderInS: number; hasMcv: boolean }): string {
  const units = `${r.units} ${r.units === 1 ? 'unit' : 'units'} on map`;
  return r.hasMcv
    ? `${name}: base packed up (MCV) · surrenders in ${r.surrenderInS}s unless it deploys (${units})`
    : `${name}: base destroyed · surrenders in ${r.surrenderInS}s (${units})`;
}

/**
 * The live (screen reader) sentence of a remnant chip (polish loop 63): no per-second countdown, so it is
 * read once, not every second. `self`: the player's own nation.
 */
export function remnantLiveText(name: string | null, r: { hasMcv: boolean }): string {
  if (name === null) return r.hasMcv ? 'Your base is lost: deploy your MCV or surrender' : 'Your base is lost: you will surrender soon';
  return r.hasMcv ? `${name}: base packed up (MCV), surrenders unless it deploys` : `${name}: base destroyed, surrenders soon`;
}

/**
 * Field orders' final step: how to send the army at the enemy HQ. Touch taps, Simple controls
 * (desktop) clicks the ground, classic controls arm attack-move (G) first. `remnants`: every enemy
 * left has lost its base (it surrenders soon), so the order points at its last units instead.
 */
export function attackOrderText(
  enemyDirection: string | null,
  touch: boolean,
  simple: boolean,
  remnants = false,
  oneTap = false,
  /** The printed label of the select-army key (AZERTY: 'A'; polish loop 39). */
  armyKey = 'Q',
  winText = WIN_CONDITION_TEXT,
): string {
  // Playtest 7 (phone): next to the ATTACK button the manual steps read as a contradiction and took 7 lines.
  // Polish loop 41: the win condition stays (the one-tap branch is the one every newcomer sees).
  // Playtest 10 (phone): the win rule comes before the gather note, so the two-line collapsed strip keeps it.
  if (oneTap && !remnants)
    return `${enemyDirection ? `Enemy HQ is to the ${enemyDirection}` : 'Find the enemy'}: press Attack. ${winText} Your army gathers first, then goes in together.`;
  const select = touch ? 'tap Army to select your army' : `select your army (${armyKey})`;
  const send = touch ? 'then tap there' : simple ? 'then click there (they fight on the way)' : 'press G, then click there (attack-move: they fight on the way)';
  if (remnants) {
    const where = enemyDirection === null ? '' : enemyDirection === 'near your base' ? ' are near your base' : ` are to the ${enemyDirection}`;
    return `Enemy base destroyed. Their last units${where || ' are marked in red'}: ${select}, ${send}, or defend until they surrender.`;
  }
  // Playtest 4 batch 2: a 14-unit push sent across the map arrived tanks-first and was beaten piecemeal.
  return `${
    enemyDirection ? `Enemy HQ is to the ${enemyDirection}: ${select}, ${send}.` : `Find the enemy: ${select}, ${send}.`
  } Gather first and go in together. Destroy every enemy building to win.`;
}

/**
 * The one-tap attack order on the phone's collapsed two-line Orders strip (about 31 characters a line
 * at 390 px). Playtest 10: the long form ended in an ellipsis before the win rule; tapping the strip
 * still shows the long form with the HQ direction.
 */
export const ATTACK_ORDER_SHORT_TEXT = 'Destroy every enemy building to win';
/**
 * Enough to go, but no more: from Seasoned up half of such attacks lose most of the army (`npm run standin`), so the line says
 * so, and what to do about it: units trained while the army gathers follow it (Assault.join).
 */
export const EVEN_FIGHT_TEXT = 'An even fight: attack, and train more behind it';
const CLEAR_EDGE = 1.35;
export function evenFight(strength: number, readyAt: number, level: AIDifficultyId | null, worn = 0): boolean {
  return (level === 'normal' || level === 'hard') && worn === 0 && strength < readyAt * CLEAR_EDGE;
}

/**
 * Trained combat units for a strong push (polish loop 37): the one-tap ATTACK stays amber and asks
 * for a second tap below this, so the guided path teaches the wipe lesson before the wipe.
 */
export const ATTACK_READY_UNITS = 10;

/**
 * The strength (unitStrength summed) a strong push needs against a base with up to two known defences.
 * Playtest 13: 10 Light Tanks and 6 Riflemen (strength 14.6) read as ready and were wiped by a Recruit
 * base (one Gun Turret and its 6-8 defenders). In headless replays of Recruit bases at 11:00 (China map,
 * 4-7 seeds each) 10 Light Tanks + 6 Riflemen won 2 of 4 and 12 Light Tanks 2 of 3, while 14 Light Tanks,
 * 13 + 6 Riflemen and 10 + 4 Artillery (strength 17-20) won every time: 16 splits them.
 */
export const ATTACK_READY_STRENGTH = 20;

/**
 * The same against each level (review 1): 20 was found against Recruit, and against Regular it cost the whole army in 58 of 60
 * battles that followed the orders. An army sent to a Regular base at minute 7 dies to the last unit at 20, loses or wins at 30
 * and keeps two thirds at 40 (`sendArmy`, two maps). Review 2: at 46 the first attack at Regular came after ten minutes, and
 * some armies never got there; EASE_FROM_MINUTE lowers it with time. An army that moves up line by line (assault.ts) needs less: at
 * 34 and 44 the stand-in wins as often against Seasoned as before at 42 and 54, and attacks a minute sooner. `null`: people, and whoever's level is not known.
 */
export const READY_STRENGTH: Readonly<Record<AIDifficultyId, number>> = { easy: ATTACK_READY_STRENGTH, medium: 34, normal: 44, hard: 52 };
const READY_UNKNOWN = 30;
export function readyStrength(level: AIDifficultyId | null): number {
  return level ? READY_STRENGTH[level] : READY_UNKNOWN;
}

/** Extra units asked for while no enemy building has been seen (polish loop 58): its turrets are unknown, not zero. */
export const UNSCOUTED_EXTRA_UNITS = 4;

/**
 * Units a strong push needs against `enemyDefences` known defence structures (playtest 11: a guided
 * 18-unit push died to 7 Gun Turrets on the easiest AI, and the lesson only came after the wipe).
 * Two more per defence past the first two, at most DEFENCES_MOST. `null`: the enemy base is unscouted, so a
 * cautious readyStrength + UNSCOUTED_EXTRA_UNITS (polish loop 58: 'Attack (10/10)' went green
 * against a base nobody had seen). Playtest 12: measured in strength (unitStrength), not head count;
 * `wipedPushMax` is the strength of the biggest wiped push.
 */
export function attackReadyUnits(enemyDefences: number | null, wipedPushMax = 0, enemyArmySeen = 0, level: AIDifficultyId | null = 'easy', worn = 0): number {
  const least = Math.max(ATTACK_READY_STRENGTH, readyStrength(level) - Math.floor(worn));
  const defences = least + (enemyDefences === null ? UNSCOUTED_EXTRA_UNITS : Math.min(DEFENCES_MOST, 2 * Math.max(0, enemyDefences - 2)));
  // Playtest 12: after an 18-unit push was wiped, the orders asked for 'Attack (8/10)' again. A push
  // that size already failed: ask for more than the biggest one lost (capped).
  const base = wipedPushMax > 0 ? Math.max(defences, Math.min(least + ABOVE_LEVEL_MOST, wipedPushMax + WIPED_PUSH_EXTRA)) : defences;
  // Polish loop 67: 12 Light Tanks read 'Attack (16/16)' with 30+ enemy units on screen. Outnumber
  // the enemy army seen recently (capped like a wiped push).
  return enemyArmySeen > 0 ? Math.max(base, seenReadyAt(enemyDefences, enemyArmySeen, level)) : base;
}

/** The enemy army seen and its defences past the first two fight side by side, so both count. */
function seenReadyAt(enemyDefences: number | null, enemyArmySeen: number, level: AIDifficultyId | null): number {
  return Math.min(readyStrength(level) + ABOVE_LEVEL_MOST, armySeenReadyAt(enemyArmySeen) + 2 * Math.max(0, (enemyDefences ?? 0) - 2));
}

/** The strength asked for against `enemyArmySeen` (polish loop 67): a quarter more than the enemy army seen. */
export function armySeenReadyAt(enemyArmySeen: number): number {
  return Math.ceil(enemyArmySeen * ENEMY_ARMY_MARGIN - 1e-9);
}

/** A strong push brings this much more strength than the enemy army seen (polish loop 67). */
export const ENEMY_ARMY_MARGIN = 1.25;

/** Enemy units seen within this many seconds count towards the ATTACK's ready bar (polish loop 67). */
export const ENEMY_ARMY_SEEN_SECONDS = 90;

/**
 * How much one combat unit adds to the one-tap ATTACK's strength, which attackReadyUnits is measured in
 * (playtest 12): a vehicle or aircraft counts its cost in $500s (a Light Tank 1.4), infantry half that
 * (a Rifleman 0.1). Field orders counted units, so 29 Riflemen and 4 Light Tanks read as ready against
 * a Recruit base and died to one repaired Gun Turret (small arms barely scratch it, and it shreds
 * infantry). In a headless replay of that base 10 Light Tanks, or 8 with 10 Riflemen, won; 29 + 4,
 * 8 + 6 and 4 + 6 lost: strength 10 splits them.
 */
export function unitStrength(cost: number, infantry: boolean): number {
  return infantry ? cost / 1000 : cost / 500;
}
/** Soldiers with a cannon stand up to armour like a tank does, so they count in full. What only shoots at aircraft takes no base and holds none, and a Drone Team waits behind the lines. */
export function strengthOf(def: Pick<UnitDefinition, 'cost' | 'category' | 'weapon'>): number {
  if (def.weapon && (def.weapon.sends || !def.weapon.targets.includes('ground'))) return 0;
  return unitStrength(def.cost, def.category === 'infantry' && (!def.weapon || actsLike(def.weapon) !== 'cannon'));
}

/** Known defences alone ask for at most this much more than the level does. */
const DEFENCES_MOST = 12;

/** More than two thirds of the force is infantry (the not-ready line blames infantry only then). The mix Field orders train is just over half of it by heads. */
export function mostlyInfantry(units: number, infantry: number): boolean {
  return infantry * 3 > units * 2;
}

/** The shown strength (whole points, rounded down so 9.8 never reads as a ready 10). */
export function shownStrength(strength: number): number {
  return Math.floor(strength + 1e-9);
}

/**
 * The small-force Train (playtest 12): how many `perUnit`-strength units one tap queues to reach
 * `readyAt`, counting the strength already queued; at most 5 per tap (the sim's MAX_BUILD_COUNT).
 */
export function strengthTrainCount(readyAt: number, strength: number, queuedStrength: number, perUnit: number): number {
  const missing = readyAt - strength - queuedStrength;
  if (missing <= 1e-9 || perUnit <= 0) return 0;
  return Math.min(5, Math.ceil(missing / perUnit - 1e-9));
}

/**
 * The small force's line (playtest 12): a big but infantry-heavy army is told why it is not ready (it
 * has the numbers, not the strength); a small one is told to train.
 */
export function smallForceText(units: number, readyAt: number, enemyDefences: number | null, infantry = units, enemyArmySeen = 0, level: AIDifficultyId | null = 'easy'): string {
  // Polish loop 67: the enemy army seen sets the bar, so say so (not 'small force' against defences).
  const armySets = enemyArmySeen > 0 && readyAt === seenReadyAt(enemyDefences, enemyArmySeen, level) && readyAt > attackReadyUnits(enemyDefences, 0, 0, level);
  if (armySets)
    return 'You have seen a large enemy army: bring more than it has';
  if (units >= readyAt && mostlyInfantry(units, infantry))
    return 'Mostly infantry: turrets cut infantry down and shrug off rifle fire. Add tanks';
  // Playtest 13: 8 Light Tanks and 6 Riflemen were told 'Mostly infantry'.
  if (units >= readyAt) return 'Too light: light vehicles and infantry melt under turret fire. Add heavier tanks or artillery';
  if (enemyDefences === null) return `${UNSCOUTED_TEXT}. Scout it: with few defences you need fewer units`;
  if (enemyDefences > 2) return `The enemy base has ${enemyDefences} defences: your heaviest tanks or artillery do best against them`;
  return 'A smaller army would be shot down one by one at his base: tanks count most, riflemen hardly at all';
}

/**
 * How much less a push needs after what the enemy has lost: what fell where the player saw it in the last WORN_SECONDS, and
 * the buildings razed. Its attack broken, an enemy is weakest at home.
 */
export const WORN_SECONDS = 90;
const WORN_FROM = 10;
const WORN_PER_STRENGTH = 2;
const WORN_PER_BUILDING = 3;
/** From this minute on a push may be a little smaller every minute: an army that stands at home is worn down there, and the enemy's grows. */
const EASE_FROM_MINUTE = 9;
const EASE_PER_MINUTE = 4;
const EASE_MOST = 16;
export function enemyWornBy(fallen: number, razed: number, minute = 0): number {
  const waited = Math.min(EASE_MOST, Math.max(0, minute - EASE_FROM_MINUTE) * EASE_PER_MINUTE);
  return waited + Math.max(0, fallen - WORN_FROM) * WORN_PER_STRENGTH + razed * WORN_PER_BUILDING;
}

/** After a wiped one-tap push, the next strong push is this many units bigger (playtest 12)... */
export const WIPED_PUSH_EXTRA = 5;
/** ...but nothing asks for more than this above what the level does. */
const ABOVE_LEVEL_MOST = 20;

/** The Field Orders line while the enemy base is unscouted (polish loop 58). */
export const UNSCOUTED_TEXT = 'Enemy base unscouted: expect turrets';

/** What shot a one-tap ATTACK's units (counted client side from the shots the local nation saw). */
export interface AttackKiller {
  /** Display name: a unit or structure name, or 'unseen' for shots from the fog. */
  name: string;
  /** Lost units whose last hit came from this kind of shooter. */
  count: number;
  kind: 'structure' | 'unit' | 'unseen';
  /** The shooter's armour class (what beats it, COUNTER_HINT); null for 'unseen'. */
  cls: DamageClass | null;
}

/** The one or two main killers as words: 'Heavy Tanks (14) and Gun Turrets (9)'. */
export function killersText(killers: readonly AttackKiller[]): string {
  return killers
    .slice(0, 2)
    // Playtest 11: 'Gun Turrets (7)' read as seven turrets; the number is the units lost to them.
    .map((k) => (k.kind === 'unseen' ? `guns in the fog (${k.count} lost)` : `${k.name} fire (${k.count} lost)`))
    .join(' and ');
}

/**
 * The counter to the top killer (polish loop 51: the wipe always blamed 'enemy defences' and offered a
 * superweapon the player might not have). `readyPower`: an own support power that is online (its
 * name), else null; `superweapon`: the own superweapon's name when its site stands, else null.
 */
export function attackCounterText(top: AttackKiller | undefined, readyPower: string | null, superweapon: string | null, lost = 0): string {
  if (!top) return `Add heavier tanks and gather ${ATTACK_READY_UNITS}+ units before the next push.`;
  if (top.kind === 'unseen') return 'They were hit from the fog: scout the target first, then push with the whole army.';
  if (top.kind === 'structure') {
    const strike = [readyPower, superweapon].filter((x): x is string => !!x);
    const first = strike.length ? `Hit the defences first with your ${strike.join(' or your ')}, then bring artillery. ` : 'Bring artillery to outrange the defences. ';
    return `${first}${capitalize(COUNTER_HINT.structure)}.`;
  }
  // Playtest 12: 'gather 10+ before you push' after a 13-unit push. A push that size already failed:
  // the next one needs the strength the ATTACK button asks for.
  if (lost >= ATTACK_READY_UNITS) return `${capitalize(COUNTER_HINT[top.cls ?? 'none'])}: bring more of those, and push again once Field orders say to attack.`;
  return `${capitalize(COUNTER_HINT[top.cls ?? 'none'])}: bring more of those, and gather ${ATTACK_READY_UNITS}+ before you push.`;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * The one-tap ATTACK's whole force died (playtest 7: a big wipe with no word and no lesson). `lost`:
 * how many it sent. `killers`: what shot them, most first (polish loop 51: playtest 9's 28-unit wipe
 * was blamed on 'the enemy defences' whatever killed it); `counter`: attackCounterText for them.
 */
export function attackWipedText(lost = 0, killers: readonly AttackKiller[] = [], counter: string | null = null): string {
  if (killers.length) return `Your ${lost}-unit attack was destroyed, mostly by ${killersText(killers)}. ${counter ?? attackCounterText(killers[0], null, null)}`;
  if (lost >= ATTACK_READY_UNITS) return `Your ${lost}-unit attack was destroyed: add heavier tanks, scout the target, then attack again`;
  return `Your attack force was destroyed: rebuild with more tanks and gather ${ATTACK_READY_UNITS}+ units before the next push`;
}

/** Field orders once the army is gone after the opening: rebuild before the next push. */
export const REBUILD_ARMY_TEXT = 'Army lost: train a new force';
export const REBUILD_ARMY_WHY = `Mix tanks with infantry and gather ${ATTACK_READY_UNITS}+ units before you attack again.`;

/**
 * The rebuild order's why. `reason` (HudSnapshot.lastAttackLostReason): what killed the last push and
 * its counter, the same words as the wipe notice; without one, a big force gets a neutral lesson.
 */
export function rebuildArmyWhy(lastLost: number, reason: string | null = null): string {
  if (reason) return `Your last push (${lastLost} units) fell ${reason}`;
  return lastLost >= ATTACK_READY_UNITS
    ? `Your last push (${lastLost} units) was destroyed. Rebuild with heavier tanks and scout the target before you go in.`
    : REBUILD_ARMY_WHY;
}

/**
 * The enemy superweapon chip's warning once it is charged (playtest 13: a bare READY from 9:24, then a
 * strike at 12:02 razed 7 structures). `holdUntilSeconds`: an AI's hold (superweaponFromTick) still
 * ahead, as a match second; null: it can fire now.
 */
export function enemySuperweaponReadyText(holdUntilSeconds: number | null): string {
  if (holdUntilSeconds === null) return 'Can strike at any moment';
  const m = Math.floor(holdUntilSeconds / 60);
  const sec = holdUntilSeconds % 60;
  return `Expect a strike from ${m}:${String(sec).padStart(2, '0')}`;
}

/** What a hostile superweapon will do, for whoever has never seen it. */
export function superweaponDoes({ kind, radiusTiles }: Pick<SuperweaponDefinition, 'kind' | 'radiusTiles'>): string {
  if (kind === 'spawn') return 'Lands infantry where they see';
  if (kind === 'damage_over_time') return 'Wears down all in a wide area';
  return radiusTiles >= WIDE_STRIKE_TILES ? 'Heavy blows on a wide area' : 'Heavy blows on a small area';
}
const WIDE_STRIKE_TILES = 3;

/** HudSnapshot.lastAttackLostReason: 'mostly to Heavy Tank fire (14 lost) and Gun Turret fire (9 lost). <counter>'. */
export function attackLostReason(killers: readonly AttackKiller[], counter: string): string | null {
  return killers.length ? `mostly to ${killersText(killers)}. ${counter}` : null;
}

/**
 * Field orders without a Construction Yard: the next real step (playtest 4 batch 2: "Deploy your MCV"
 * was shown with no MCV anywhere). `mcv`: an own MCV on the field, one in a production queue, or
 * none; `canBuildMcv`: a War Factory and a Tech Center stand. Returns the long and the short line.
 */
export function noYardOrder(mcv: 'field' | 'queued' | 'none', canBuildMcv: boolean, touch: boolean, army = true, factory = false): { long: string; short: string } {
  if (mcv === 'field')
    return {
      long: touch ? 'No Construction Yard: tap DEPLOY MCV here to set up a new base.' : 'No Construction Yard: press DEPLOY MCV here (or select your MCV and press F).',
      short: 'Deploy your MCV to build again',
    };
  if (mcv === 'queued') return { long: 'No Construction Yard: your MCV is in production. Deploy it when it rolls out.', short: 'MCV in production: deploy it to build again' };
  if (canBuildMcv)
    return { long: 'No Construction Yard: build an MCV at your War Factory, then deploy it.', short: 'Build an MCV at your War Factory' };
  return {
    long: `No Construction Yard and no MCV: nothing new can be built, so waiting does not help. ${factory ? 'An MCV would need a Tech Center. ' : ''}${army ? 'Attack with everything you have.' : 'Train what you still can and attack with it.'}`,
    short: army ? 'No yard or MCV: attack with all you have' : 'No yard or MCV: train what you still can',
  };
}

/**
 * Build deck order of the structure cards: the opening a newcomer follows (Field orders), then the rest
 * by cost. Fixed, so tiles never jump around as funds or prerequisites change.
 */
const BUILD_ORDER: readonly string[] = ['power_plant', 'refinery', 'barracks', 'gun_turret', 'war_factory', 'radar'];
export function byBuildOrder(a: { id: string; cost: number; name: string }, b: { id: string; cost: number; name: string }): number {
  const rank = (id: string) => {
    const i = BUILD_ORDER.indexOf(id);
    return i < 0 ? BUILD_ORDER.length : i;
  };
  return rank(a.id) - rank(b.id) || a.cost - b.cost || a.name.localeCompare(b.name);
}

/**
 * Build deck order of the unit groups (polish loop 31): the producers in BUILD_ORDER (Barracks, then
 * War Factory, as Field orders asks for them), then the rest by the producer's cost. `id` is the
 * producer structure type, `cost` / `name` its blueprint's.
 */
export const byProducerOrder = byBuildOrder;

/** Unit tiles inside a group: cheapest first (Rifleman, Light Tank), then by name; the MCV ends up last. */
export function byUnitCost(a: { cost: number; name: string }, b: { cost: number; name: string }): number {
  return a.cost - b.cost || a.name.localeCompare(b.name);
}

/**
 * True when another human seat shares this seat's nation (co-op). Without one, a 'nation' message
 * would reach nobody but the sender, so plain Enter goes to everyone instead.
 */
export function hasSquadmates(match: Pick<MatchConfig, 'seats'> | null, me: PlayerId | null): boolean {
  if (!match?.seats || !me) return false;
  const nation = nationOfSeat(match, me);
  return match.seats.some((s) => s.id !== me && s.nationId === nation && s.kind === 'human');
}

/**
 * The after-match regroup toast (playtest 9: a winner was told its opponent was 'regrouping · Same
 * squad'). A squadmate (same nation) regroups the squad; anyone else offers a rematch.
 */
export function regroupOfferCopy(match: Pick<MatchConfig, 'seats'> | null, me: PlayerId | null, name: string): { title: string; body: string } {
  const from = match?.seats?.find((s) => s.name === name && s.id !== me);
  const squad = !!from && !!me && !!match && from.nationId === nationOfSeat(match, me);
  return squad ? { title: `${name} is regrouping`, body: 'Same squad, new room.' } : { title: `${name} wants a rematch`, body: 'Same commanders, new room.' };
}

/** Why somebody was taken out of a running World Crisis, told to him. */
export function removedWhy(by: RemovedBy | null | undefined): string {
  if (by === 'host') return 'The host of this war removed you.';
  if (by === 'side') return 'The host and another member of your cabinet asked that you leave.';
  if (by === 'others') return 'Most of the others in this war asked that you leave.';
  if (by === 'line') return 'Your connection or page held the others up too often, so you were removed.';
  if (by === 'wait') return 'The others were ready and went on without you.';
  return 'You were taken out of this war.';
}

/**
 * The connection-lost card's title, line and main action, in player words (playtest 3: no "relay",
 * "grace period" or "roles"). `code` is the relay's last error code, if any; `endedAway`: the seat was
 * released while away and the match has since ended; `dropped`: released while away and the battle is
 * still running. `action`: 'regroup' offers Regroup, 'reload' when
 * only a page reload helps (a new version: Play again would fail the same way), 'none' when the
 * battle goes on in another tab (Play again would start a second match here), 'play' otherwise.
 */
export function connectionLostCopy(
  code: string | null,
  endedAway = false,
  canReconnect = false,
  dropped = false,
  endedOutcome: 'win' | 'loss' | 'draw' | null = null,
  gone = false,
  /** endedAway after a reload of a battle this tab saw end (playtest 12): no 'while you were away'. */
  seen = false,
  /** Other humans were in the battle (voidRegroupLeader): a void battle offers Regroup ('reopen'). */
  squad = false,
  /** KICKED: who asked for it. */
  removedBy: RemovedBy | null = null,
): { title: string; body: string; action: 'play' | 'reload' | 'none' | 'regroup' | 'reconnect' | 'reopen' } {
  // Released while away, and the battle then ended (playtest 5: "went on without you" was wrong, and
  // the player had no way back to the squad): 'regroup' offers Regroup next to Play again. Playtest 11:
  // the card gave no result; the relay now says how it ended for this nation.
  if (endedAway) {
    const regroupLine = 'Regroup to rejoin your squad in a new room.';
    if (seen) {
      if (endedOutcome === 'loss') return { title: 'Defeat', body: `Your side lost this battle. ${regroupLine}`, action: 'regroup' };
      if (endedOutcome === 'win') return { title: 'Victory', body: `Your side won this battle. ${regroupLine}`, action: 'regroup' };
      if (endedOutcome === 'draw') return { title: 'Draw', body: `This battle ended in a draw. ${regroupLine}`, action: 'regroup' };
      return { title: 'Battle over', body: `This battle is over. ${regroupLine}`, action: 'regroup' };
    }
    if (endedOutcome === 'loss')
      return { title: 'Defeat', body: `You were away too long: your seat was released and the battle ended without you. It counts as a defeat. ${regroupLine}`, action: 'regroup' };
    if (endedOutcome === 'win') return { title: 'Victory', body: `Your side won the battle while you were away. ${regroupLine}`, action: 'regroup' };
    if (endedOutcome === 'draw') return { title: 'Draw', body: `The battle ended in a draw while you were away. ${regroupLine}`, action: 'regroup' };
    return { title: 'Battle over', body: `The battle ended while you were away. ${regroupLine}`, action: 'regroup' };
  }
  switch (code) {
    case 'REJOIN_FAILED':
      // Playtest 10: the relay says the seat was released and the battle is still running (docs/player-flows.md 7.6).
      if (dropped) {
        return {
          title: 'Dropped from the battle',
          body: 'You were dropped from the battle: you were away too long, and it went on without you.',
          action: 'play',
        };
      }
      // Polish loop 56: the relay has no such match (it restarted or was redeployed): no one's fault.
      // Playtest 12: say the battle is void, so nobody fears a loss on their record.
      if (gone && squad) {
        // Playtest 13: friends from a private room had only PLAY AGAIN (a random quick match).
        return {
          title: 'Battle called off',
          body: 'The game server restarted, so this battle is no longer running. It is void: no win or loss on your record. Regroup to reopen the room with the same commanders, or go back to the main menu.',
          action: 'reopen',
        };
      }
      if (gone) {
        return {
          title: 'Battle called off',
          body: 'The game server restarted, so this battle is no longer running. It is void: no win or loss on your record. Start a new one, or go back to the main menu.',
          action: 'play',
        };
      }
      // Playtest 8: after a server restart the match is gone too; the refusal cannot say which, so
      // the copy does not blame the player.
      return {
        title: 'Battle no longer running',
        body: 'This battle could not be resumed: the server may have restarted, or it went on without you while you were away.',
        action: 'play',
      };
    case 'SEAT_IN_USE':
      return { title: 'Playing in another tab', body: 'This battle is open in another tab or window. Carry on there.', action: 'none' };
    case 'KICKED':
      return { title: 'You were removed', body: `${removedWhy(removedBy)} A bot took your chair.`, action: 'play' };
    case 'PROTOCOL_MISMATCH':
    case 'VERSION_MISMATCH':
      return { title: 'Game updated', body: 'A new version of the game is out. Reload the page to keep playing.', action: 'reload' };
    default:
      // Polish loop 36: the automatic retries ran out but nothing said the battle is lost (no
      // REJOIN_FAILED) and this tab still holds its way back in: offer Reconnect, not "went on without you".
      if (code === null && canReconnect) {
        return {
          title: 'Connection lost',
          body: 'Your link to the battle dropped and has not come back yet. Check your connection, then reconnect to carry on.',
          action: 'reconnect',
        };
      }
      return {
        title: 'Connection lost',
        body: 'Your link to the battle dropped and could not be restored in time. The battle went on without you.',
        action: 'play',
      };
  }
}

/**
 * The out-of-sync banner, in player words (no "tick" or "simulations"; the tick goes in a tooltip
 * for bug reports only).
 */
export function desyncCopy(): { title: string; detail: string } {
  return {
    title: 'Out of sync',
    detail: 'Your game no longer matches the other commanders’. What you see may be wrong. Leave and start a new battle.',
  };
}

/**
 * Field orders' army step: how many combat units one Train tap queues (the sim takes at most 5 per
 * order). 0 once the units ready plus the units queued cover the goal (playtest 6: the button fell
 * back to "Train" one unit and stayed clickable, so newcomers queued 12 tanks for a 5-unit step).
 */
export function armyTrainCount(goal: number, ready: number, queued: number): number {
  return Math.max(0, Math.min(5, goal - ready - queued));
}

/** A goal that puts back what the army is trained in. */
export const isRebuildGoal = (key: string) => key === 'factory' || key === 'barracks';

/** Gun Turrets asked for while the enemy army seen is stronger than the player's. */
export const DEFEND_TURRETS = 4;

/**
 * After the opening checklist (playtest 6: the panel only offered ATTACK while funds piled up): the
 * next build goals, in order. `owned(id)` counts completed own structures of a base structure id;
 * `oreLow`: the ore near the own refineries is running out (HudSnapshot.baseOre). Polish loop 51: expand
 * comes before the $5,000 Superweapon Site (a second refinery costs less and pays for it), and two
 * refineries on one drying field do not count as expanded.
 */
export const LATE_GOALS: ReadonlyArray<{ key: string; structure: string; text: string; why: string; done: (owned: (id: string) => number, oreLow: boolean) => boolean }> = [
  {
    key: 'factory',
    structure: 'war_factory',
    text: 'Rebuild your War Factory',
    why: 'Tanks and harvesters come from it, and the Tech Center needs one.',
    done: (owned) => owned('war_factory') > 0,
  },
  {
    key: 'barracks',
    structure: 'barracks',
    text: 'Rebuild your Barracks',
    why: 'Infantry comes from it, and other buildings need one.',
    done: (owned) => owned('barracks') > 0,
  },
  {
    key: 'defend',
    structure: 'gun_turret',
    text: 'Their army is stronger: build Gun Turrets',
    why: 'Let them come. Turrets and your army together stop an attack, and right after it their base is open.',
    done: (owned) => owned('gun_turret') >= DEFEND_TURRETS,
  },
  {
    key: 'lead',
    structure: 'airfield',
    text: 'Build an Airfield',
    why: '',
    done: (owned) => owned('airfield') > 0,
  },
  {
    key: 'tech_center',
    structure: 'tech_center',
    text: 'Build a Tech Center',
    why: 'It unlocks your strongest units and the Superweapon Site.',
    done: (owned) => owned('tech_center') > 0,
  },
  {
    key: 'expand',
    structure: 'refinery',
    text: 'Expand: build a second Refinery near fresh ore',
    why: 'The ore near your base runs out. A refinery by another field keeps funds coming.',
    done: (owned, oreLow) => owned('refinery') >= 2 && !oreLow,
  },
  {
    key: 'superweapon',
    structure: 'superweapon_site',
    text: 'Build a Superweapon Site',
    why: 'It charges a strike that can wreck an enemy base. Build puts it at the back of your base; keep your army near it, enemies go for it first.',
    done: (owned) => owned('superweapon_site') > 0,
  },
];

/**
 * The first late goal not yet done whose structure this nation can build at all (null when none is
 * left). `incomeLow` (playtest 9: the base ore ran dry, income fell to $550/min, and the goal still
 * pushed a $5,000 superweapon): expanding comes first. `oreLow`: the base field is running out
 * (before income falls): expanding comes first and is not done until fresh ore is in reach.
 * `producerLost`: a War Factory or Barracks that stood is gone: it comes back before all else.
 * `armyFirst`: the army is in a fight or still too small, so the superweapon's price goes into units. `outmatched`: the enemy army seen lately is stronger than the player's: defences come before anything else.
 */
export function nextLateGoal(owned: (id: string) => number, exists: (id: string) => boolean, incomeLow = false, oreLow = false, outmatched = false, lead: LeadUnit | null = null, armyFirst = false, producerLost = false): (typeof LATE_GOALS)[number] | null {
  const open = LATE_GOALS.filter((g) => exists(g.structure) && !g.done(owned, oreLow) && (producerLost || !isRebuildGoal(g.key)) && (outmatched || g.key !== 'defend') && (g.key !== 'lead' || g.structure === lead?.structureId) && !(armyFirst && g.key === 'superweapon'));
  if (open[0] && (open[0].key === 'defend' || isRebuildGoal(open[0].key))) return open[0];
  return (incomeLow || oreLow ? open.find((g) => g.key === 'expand') : undefined) ?? open[0] ?? null;
}

/** Game seconds a shown late goal keeps its place before a different pick may replace it. */
export const GOAL_HOLD_SECONDS = 20;

/**
 * The late goal Field orders show, kept steady (playtest 11: the NEXT GOAL row flipped Tech Center ->
 * Superweapon -> Expand and back as income and the ore forecast wobbled around their thresholds, and
 * a click meant for one button landed on another). `held`: the goal shown and the game second it
 * appeared. It stays while it is open and either under construction or younger than
 * GOAL_HOLD_SECONDS; a finished goal gives way at once.
 */
export function heldLateGoal(
  held: { key: string; since: number } | null,
  pick: (typeof LATE_GOALS)[number] | null,
  nowS: number,
  owned: (id: string) => number,
  exists: (id: string) => boolean,
  oreLow: boolean,
  underway: (id: string) => boolean,
): (typeof LATE_GOALS)[number] | null {
  if (!held || !pick || pick.key === held.key || isRebuildGoal(pick.key)) return pick;
  const g = LATE_GOALS.find((x) => x.key === held.key);
  if (!g || !exists(g.structure) || g.done(owned, oreLow)) return pick;
  return underway(g.structure) || nowS - held.since < GOAL_HOLD_SECONDS ? g : pick;
}

/**
 * Seconds of base ore left (HudSnapshot.baseOre.secondsLeft) below which the expand goal comes first
 * and the 'ore running low' alert fires: time to build or drive out to a refinery by fresh ore.
 */
export const ORE_LOW_SECONDS = 240;

/**
 * The line under the income: '~4 min of ore left near your base'. Polish loop 52: with the
 * base field empty (`credits` 0) while harvesters still earn further out, it read '~1 min' for good;
 * it now says the ore is used up, and under a minute reads '<1 min'.
 */
export function oreLeftText(secondsLeft: number, credits?: number): string {
  if (credits === 0 || secondsLeft <= 0) return 'Ore near your base is used up';
  if (secondsLeft < 60) return '<1 min of ore left near your base';
  return `~${Math.round(secondsLeft / 60)} min of ore left near your base`;
}

/**
 * The expand goal when no refinery fits in reach of ore (playtest 9 re-run: every field near the base
 * was mined out and BUILD armed a ghost with nowhere to go). `mcvOnField`: the nation has an MCV out.
 */
/**
 * Polish loop 69: the expand goal's headline by situation. 'Build a second Refinery' was shown to a
 * player who already had two or three on a drying field, and with no room for one it still said build
 * while its own why (and the stalled-harvester notice) said train or drive an MCV.
 */
export function expandGoalText(noRoom: boolean, mcvOnField: boolean, refineries: number): string {
  if (noRoom) return mcvOnField ? 'Expand: deploy your MCV by fresh ore' : 'Expand: train an MCV for fresh ore';
  return refineries >= 2 ? 'Expand: build a Refinery by fresh ore' : 'Expand: build a second Refinery near fresh ore';
}

export function expandNoRoomWhy(mcvOnField: boolean): string {
  return mcvOnField
    ? 'No fresh ore in reach of your base. Drive your MCV to a field with ore, deploy it there, then build the refinery beside it.'
    : 'No fresh ore in reach of your base. Train an MCV at the War Factory, drive it to a field with ore and deploy it there.';
}

/**
 * Income per minute below which Field orders put expanding first. A fresh base earns $4,000+; playtest 10
 * saw it halve to $2,200 by 7:30 as the base field thinned and the expand goal only came at $550 (11:14),
 * with no funds left to expand. Below half of a fresh base, expanding comes first.
 */
export const LOW_INCOME_PER_MIN = 2000;
/** Banked funds above which Field orders suggest spending them (a second War Factory, more tanks). */
export const SURPLUS_CREDITS = 3000;

/**
 * Polish loop 46: the Surplus row's Train tops the combat queue up to 5 (the army step's cap) instead
 * of adding 5 per tap. A queued unit is paid only when it starts, so the bank never dropped and four
 * taps queued 20 tanks. 0: the button becomes a disabled "Training… n queued". Polish loop 61: 5 per
 * War Factory (`factories`), so every factory gets a batch (the controller spreads it, spreadQueue).
 */
export function surplusTrainCount(queuedCombat: number, factories = 1): number {
  return Math.max(0, 5 * Math.max(1, factories) - queuedCombat);
}

/**
 * How many of a batch each producer gets (polish loop 61): one unit at a time to the shortest queue
 * (its length plus what it already got), never past its `room` or `perCommand` (MAX_BUILD_COUNT).
 * Ties go to the earlier producer. The total may fall short of `count` when every queue is full.
 */
export function spreadQueue(producers: ReadonlyArray<{ queued: number; room: number }>, count: number, perCommand: number): number[] {
  const add = producers.map(() => 0);
  for (let n = 0; n < count; n++) {
    let best = -1;
    producers.forEach((p, i) => {
      if (add[i] >= p.room || add[i] >= perCommand) return;
      if (best < 0 || p.queued + add[i] < producers[best].queued + add[best]) best = i;
    });
    if (best < 0) break;
    add[best]++;
  }
  return add;
}

/** Credits not yet spoken for by queued units (each is paid when it starts building). */
export function uncommittedCredits(credits: number, units: ReadonlyArray<{ queued: number; cost: number }>): number {
  return credits - units.reduce((n, u) => n + u.queued * u.cost, 0);
}

/**
 * Q / ARMY / Field orders' ATTACK with no combat units. `armySeen`: the seat has had an army before
 * (playtest 6: 'No combat units yet' read wrong 9 minutes in, after the whole army was wiped out).
 */
export function noArmyText(where: string, armySeen: boolean): string {
  if (armySeen) return where ? `Your army is gone: train more at your ${where}` : 'Your army is gone';
  return where ? `No combat units yet: build some at your ${where}` : 'No combat units yet';
}

/**
 * Order of the on-screen alert chips: the tappable ones (a place to jump to, not plain info) on top,
 * each group keeping its order (newest first). Playtest 6: a 'units lost · tap: go there' chip sat
 * under a 'Light Tank ready' toast and jumped up when that expired, so a tap on it hit the battlefield
 * and moved the selection. Info toasts coming and going now never move a chip meant to be tapped.
 */
export function stackAlerts<T extends { tone: string; placed: boolean }>(alerts: readonly T[]): T[] {
  const tappable = (a: T) => a.placed && a.tone !== 'info';
  return [...alerts.filter(tappable), ...alerts.filter((a) => !tappable(a))];
}

/**
 * The alert Space jumps to (polish loop 36): the HUD's first chip that reads 'Go there', so none whose
 * place is in view already. It used to be the newest placed alert in the whole log, which could be
 * one mergeCombatAlerts had hidden (Space went to the units' fight under a 'Base under attack' chip).
 */
export function spaceAlertTarget<T extends { tone: string; placed: boolean; here?: boolean }>(chips: readonly T[]): T | null {
  return chips.find((a) => a.placed && !a.here && a.tone !== 'info') ?? null;
}

/** Combat alerts, most urgent first: one chip stands for all of them (see mergeCombatAlerts). */
const COMBAT_ALERT_KINDS: readonly string[] = ['base_attack', 'major_attack', 'harvester_attack', 'units_attack', 'enemy_sighted'];

/**
 * Playtest 7 (phone): 'Units under attack', 'Base under attack' and 'Enemy forces approaching' stacked
 * at once over a quarter of the screen for one probe. Keeps only the most urgent combat alert among
 * those shown (it still jumps to its own spot); every other alert passes through in order.
 */
export function mergeCombatAlerts<T extends { kind: string }>(alerts: readonly T[]): T[] {
  let best: T | null = null;
  for (const a of alerts) {
    const r = COMBAT_ALERT_KINDS.indexOf(a.kind);
    if (r >= 0 && (best === null || r < COMBAT_ALERT_KINDS.indexOf(best.kind))) best = a;
  }
  // The first losses to a major attack must not hide the word that it is coming.
  const told = (a: T) => COMBAT_ALERT_KINDS.includes(a.kind) || (best?.kind === 'major_attack' && a.kind === 'unit_lost');
  return alerts.filter((a) => a === best || !told(a));
}

/** A building brought down is worth this many units lost. */
const BUILDING_WEIGHS = 2;

/**
 * One line for both sides of a fight: a winning attack told only of '8 units lost', as its danger line stood before the news of
 * every building it brought down. `razed`: enemy buildings destroyed in the time the losses are counted over. It is an alarm only
 * while the losses weigh more.
 */
export function tellBothSides<T extends { kind: string; count: number; text: string; tone: string }>(alerts: readonly T[], razed: number): (T | (T & { tone: 'good' }))[] {
  if (razed <= 0 || !alerts.some((a) => a.kind === 'unit_lost')) return [...alerts];
  const text = (lost: number) => `${razed} ${razed === 1 ? 'building' : 'buildings'} down, ${lost} ${lost === 1 ? 'unit' : 'units'} lost`;
  return alerts
    .filter((a) => a.kind !== 'enemy_structure_destroyed')
    .map((a) => (a.kind !== 'unit_lost' ? a : razed * BUILDING_WEIGHS < a.count ? { ...a, text: text(a.count) } : { ...a, text: text(a.count), tone: 'good' as const }));
}

/** Short building names that fit a 56 px support-power tile (the full name is in its tooltip / label). */
const TILE_SHORT_NAMES: Readonly<Record<string, string>> = { 'Superweapon Site': 'SW', 'Construction Yard': 'Yard' };
/** A support-power tile's 'needs ...' line: a short name, else the building's first word ("Radar", "Airfield"). */
export function requiresTileLabel(structureName: string): string {
  return TILE_SHORT_NAMES[structureName] ?? structureName.split(' ')[0];
}

/** The selection's condition word: 'building 12%' for a structure under construction (playtest 9: it read 'healthy'). */
export function conditionText(sel: { condition: 'healthy' | 'damaged' | 'critical' | 'building' | null; buildPct: number | null }): string {
  if (sel.condition === 'building') return `building ${sel.buildPct ?? 0}%`;
  return sel.condition ?? '';
}

/**
 * The sidebar's power readout in plain words (playtest 12: '100 / 0 (+100) (-30 building)' was cryptic
 * and wrapped mid-term on a phone): the grid line and, while something that changes power is being
 * built, a second line saying what it will do.
 */
export function powerLineText(produced: number, consumed: number, pending: number, pendingName: string | null = null): { grid: string; pending: string | null } {
  const spare = produced - consumed;
  const grid = `${produced} · used ${consumed} · ${spare >= 0 ? `+${spare} spare` : `${-spare} short`}`;
  if (pending === 0) return { grid, pending: null };
  return { grid, pending: `${pending > 0 ? '+' : ''}${pending} when ${pendingName ?? 'construction'} finishes` };
}

/** The sidebar funds figure's change chip: the running delta and a key that restarts its animation. */
export interface FundsChip {
  delta: number;
  n: number;
}
/** What the funds figure remembers between renders: the last credits, whether they were quiet, the chip. */
export interface FundsTrack {
  prev: number;
  quiet: boolean;
  chip: FundsChip | null;
}

/**
 * The funds figure's next state for `credits`. Changes of one sign within the chip's life add up.
 * `quiet` (a reload's catch-up replay): the figure follows the credits but shows no chip, and nor
 * does the first change after it, which is the rest of the replay landing (playtest 9: a red
 * '-$3,300' for the whole replayed spend appeared right after the catch-up).
 */
export function trackFunds(t: FundsTrack, credits: number, quiet: boolean): FundsTrack {
  if (credits === t.prev && quiet === t.quiet) return t;
  const d = credits - t.prev;
  const show = d !== 0 && !quiet && !t.quiet;
  const c = t.chip;
  return {
    prev: credits,
    quiet,
    chip: show ? { delta: c && Math.sign(c.delta) === Math.sign(d) ? c.delta + d : d, n: (c?.n ?? 0) + 1 } : quiet ? null : c,
  };
}

/**
 * Where to draw the edge arrow for a map ping at screen point (x, y) in a viewW x viewH view: null
 * when the ping is on screen, else a point `margin` inside the edge on the line from the view's centre
 * toward it, and the arrow's angle (radians, pointing at the ping). `clear`: the part of the view no
 * HUD panel covers; the arrow stays inside it. Playtest 10: an ally's ping off
 * screen (no radar, so no minimap) left only a chat line.
 */
export function pingEdgeArrow(
  x: number,
  y: number,
  viewW: number,
  viewH: number,
  margin = 28,
  clear: { x0: number; y0: number; x1: number; y1: number } = { x0: 0, y0: 0, x1: viewW, y1: viewH },
): { x: number; y: number; angle: number } | null {
  if (x >= clear.x0 && y >= clear.y0 && x <= clear.x1 && y <= clear.y1) return null;
  const cx = (clear.x0 + clear.x1) / 2;
  const cy = (clear.y0 + clear.y1) / 2;
  const dx = x - cx;
  const dy = y - cy;
  const hw = Math.max(1, (clear.x1 - clear.x0) / 2 - margin);
  const hh = Math.max(1, (clear.y1 - clear.y0) / 2 - margin);
  const t = Math.min(dx === 0 ? Infinity : hw / Math.abs(dx), dy === 0 ? Infinity : hh / Math.abs(dy));
  return { x: cx + dx * t, y: cy + dy * t, angle: Math.atan2(dy, dx) };
}

/**
 * The toast after a multi-unit Train: how many were added and, when some of the type were already
 * queued, how many are queued in all (playtest 10: 'Queued 4 Light Tanks' beside 'Training… 6 queued'
 * read as a wrong count).
 */
export function queuedToastText(added: number, unitName: string, alreadyQueued: number): string {
  const base = `Queued ${added} ${pluralUnit(unitName, added)}`;
  return alreadyQueued > 0 ? `${base} (${alreadyQueued + added} in the queue)` : base;
}

/**
 * Whether the touch battlefield shows 'Tap open ground to set a rally point' (playtest 5: the hint
 * lived only in the closed drawer). Playtest 11: it stayed after the flag was planted, and showed
 * beside the placement hint while a structure was being placed. Only for one rally-able factory with
 * no rally yet, and only while no other tap mode (placing, aiming, an armed order or tool) owns taps.
 */
export function showTouchRallyHint(h: {
  selection: { count: number; canRally: boolean; rallySet: boolean };
  placing: string | null;
  powerTargeting: unknown;
  cursorMode: string;
  attackMoveArmed: boolean;
  moveArmed: boolean;
  pingArmed: boolean;
}): boolean {
  return (
    h.selection.count === 1 &&
    h.selection.canRally &&
    !h.selection.rallySet &&
    !h.placing &&
    !h.powerTargeting &&
    h.cursorMode === 'normal' &&
    !h.attackMoveArmed &&
    !h.moveArmed &&
    !h.pingArmed
  );
}

/** How long an ordinary alert chip stays up. */
export const ALERT_VISIBLE_MS = 6_000;
/** A tappable danger chip ('Base under attack · Tap: go there') on a desktop... */
export const DANGER_ALERT_VISIBLE_MS = 12_000;
/** ...and on a phone, where it is easy to miss while looking elsewhere (playtest 11: gone in 5-8 s). */
export const DANGER_ALERT_TOUCH_VISIBLE_MS = 20_000;

/**
 * How long an alert chip stays on screen. Danger alerts with a place to go hold longer (until tapped:
 * the controller drops a chip once it is used), above all on touch screens.
 */
export function alertVisibleMs(a: { tone: string; placed: boolean }, touch: boolean): number {
  if (a.tone !== 'danger' || !a.placed) return ALERT_VISIBLE_MS;
  return touch ? DANGER_ALERT_TOUCH_VISIBLE_MS : DANGER_ALERT_VISIBLE_MS;
}

/**
 * An info chip ('7 units ready') stays up this long at most from its first occurrence, however often
 * it merges (playtest 12: with Repeat on, 'N UNITS READY' counted up to 50 and never left the screen).
 */
export const INFO_ALERT_MAX_MS = 10_000;

/**
 * Alert chips time out on match time, not wall time (playtest 13, phone: a 'Base under attack · Tap: go
 * there' chip vanished while the skirmish was paused, so the tap hit the refinery behind it). On resume
 * the time spent paused is added to each chip's clock; a chip raised during the pause starts at resume.
 */
export function holdAlertsForPause(alerts: Iterable<{ atMs: number; firstAtMs: number }>, pausedAtMs: number, resumedAtMs: number): void {
  for (const a of alerts) {
    a.atMs += Math.max(0, resumedAtMs - Math.max(pausedAtMs, a.atMs));
    a.firstAtMs += Math.max(0, resumedAtMs - Math.max(pausedAtMs, a.firstAtMs));
  }
}

/** Whether an alert chip is on screen now: alertVisibleMs from its latest occurrence, info at most INFO_ALERT_MAX_MS. */
export function alertShown(a: { tone: string; placed: boolean; atMs: number; firstAtMs: number }, nowMs: number, touch: boolean): boolean {
  if (nowMs - a.atMs > alertVisibleMs(a, touch)) return false;
  return a.tone !== 'info' || nowMs - a.firstAtMs <= INFO_ALERT_MAX_MS;
}

/**
 * Shown alerts of a kind that counts ('unit lost' -> '3 units lost') as one chip (playtest 12, phone:
 * '2 UNITS LOST' and 'UNIT LOST' stacked as separate red chips): the newest stands for them all, with
 * their counts summed. `plural(kind, n)`: the merged text, null for a kind that does not count.
 * `key` stays while a chip only counts on, so that it does not come in anew with every unit lost.
 */
export function collapseAlerts<T extends { id: number; kind: string; count: number; atMs: number; text: string }>(alerts: readonly T[], plural: (kind: string, n: number) => string | null): (T & { key: string })[] {
  const out: (T & { key: string })[] = [];
  const head = new Map<string, T>();
  for (const a of [...alerts].sort((x, y) => y.atMs - x.atMs)) {
    const first = head.get(a.kind);
    if (!first) {
      const counts = plural(a.kind, 2) !== null;
      const copy = { ...a, key: counts ? a.kind : `${a.kind} ${a.id}` };
      if (counts) head.set(a.kind, copy);
      out.push(copy);
      continue;
    }
    first.count += a.count;
    first.text = plural(a.kind, first.count) ?? first.text;
  }
  return out;
}
