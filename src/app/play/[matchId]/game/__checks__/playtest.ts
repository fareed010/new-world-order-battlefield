/**
 * Regression checks for playtest fixes, run by `npm run test:relay`. Pure: no DOM.
 * - clampCamera keeps the view centre over the map diamond (not its bounding box's empty corners).
 * - deriveStats: a skirmish abandoned early never counts as a match, a loss or a streak break; one
 *   abandoned after SKIRMISH_FORFEIT_AFTER_S and an abandoned online match do (forfeits).
 */
import { clampCamera, worldToGrid, gridToWorld, homeCameraY, type Camera } from '../iso';
import { deriveStats, historyResultLabel, withoutAbandoned, type HistoryEntry } from '@/lib/history';
import { restrictCallSign } from '@/lib/callSign';
import { strikeReportText } from '../matchAudio';
import { createSkirmish, holdSkirmishMounted, loadSkirmish, markSkirmishFinished, showsSkirmishResult, skirmishEndedCard } from '@/lib/skirmish';
import { buildHistoryEntry } from '../matchRecord';
import { STALL_BANNER_HOLD_MS, STALL_BANNER_SHOW_MS, nextStallBanner, parkedNotice, parkedSeatForfeits, tellsSlowLine, waitingNotice, type StallBanner } from '../waitingNotice';
import { followFocus, goInBands } from '../armyMarch';
import { assaultText } from '../assault';
import { voidRegroupLeader } from '@/lib/quickPlay';
import { attackEffect } from '../matchup';
import { KEYS, TOUCH, flatRows, mouseRows } from '../../ControlsCard';
import { unitCardGestures, powerLineText } from '../hudText';
import { orderHoverLabel, shotFxLifetime } from '../renderer';
import robots from '../../../../robots';
import sitemap from '../../../../sitemap';
import { readFileSync, readdirSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { proxy, config as proxyConfig } from '@/proxy';
import path, { join } from 'node:path';
import { raisable, toSell, wayOut } from '../wayOut';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CAMPAIGN, type OperationGoal } from '@/config/campaign';
import { TICK_RATE_HZ } from '@/shared/types';
import { campaignSetup, matchObjective } from '@/lib/campaign';
import { PAD } from '../gamepad';
import { goalOrder, goalWinText, starLeft } from '../operationGoal';
import FieldOrders, { ARMY_WAIT_TEXT, BASE_FIGHT_TEXT, HARVESTER_FIGHT_TEXT, engagedText, savingText, POWER_LOW_UNDERWAY, FACTORY_WAIT_HINT, HARVESTER2_TEXT, HARVESTER_IN_PRODUCTION, REFINERY2_TEXT, RECALL_WHY, REPEAT_WHY, UNDERWAY_PREFIX, attackUnderwayShortText, attackUnderwayText } from '../../FieldOrders';
import type { HudStructureButton, HudUnitButton } from '../controller';
import { BuildCard, CARD_HEIGHT_CLASS } from '../../hud/BuildDeck';
import type { DeckCard } from '../buildDeck';
import { FLING_STOP_PX_S, anchoredCamera, decayFling, flingVelocity } from '../touchCamera';
import { DERRICK_ENROUTE_TEXT, DERRICK_ORDER_TEXT, derrickIncomePerMin, derrickOrder as derrickOrderFor, homeDerrick, isDerrick, nearestDerrickByWalk } from '../derrick';
import { Simulation as DerrickSim } from '@/engine';
import { NEUTRAL_OWNER_ID as DERRICK_NEUTRAL } from '@/engine/constants';
import { enemySuperweaponReadyText } from '../hudText';
import { ALERT_VISIBLE_MS, holdAlertsForPause, alertShown, alertVisibleMs, collapseAlerts, tellBothSides, showTouchRallyHint, ATTACK_ORDER_SHORT_TEXT, ORE_LOW_SECONDS, REBUILD_ARMY_TEXT, attackCounterText, attackLostReason, shownStrength, strengthTrainCount, unitStrength, oreLeftText, type AttackKiller, rebuildArmyWhy, attackWipedText, missionShortText, missionText, regroupOfferCopy, remnantLiveText, remnantText, trackFunds, mergeCombatAlerts, armyTrainCount, attackOrderText, attackReadyUnits, enemyWornBy, GOAL_HOLD_SECONDS, heldLateGoal, nextLateGoal, DEFEND_TURRETS, noArmyText, noYardOrder, byBuildOrder, hasSquadmates, connectionLostCopy, desyncCopy, pluralUnit, requiresTileLabel, spaceAlertTarget, stackAlerts, surplusTrainCount, spreadQueue, pingEdgeArrow, queuedToastText, uncommittedCredits, compassName, losingFight, withArticle } from '../hudText';
import { bearingOf } from '../driveHud';
import { battleTitle } from '../tabTitle';
import ViewSwitch from '../../hud/ViewSwitch';

let failures = 0;
let passed = 0;
function check(cond: unknown, msg: string) {
  if (cond) passed++;
  else {
    failures++;
    console.error(`  FAIL ${msg}`);
  }
}

// --- Camera clamp ---------------------------------------------------------------------------------
{
  const W = 64;
  const H = 64;
  const cam = (x: number, y: number): Camera => ({ x, y, zoom: 1, viewW: 1140, viewH: 813 });
  const inDiamond = (c: Camera) => {
    const g = worldToGrid(c.x, c.y);
    const eps = 1e-6;
    return g.x >= -eps && g.y >= -eps && g.x <= W + eps && g.y <= H + eps;
  };
  // The bounding box's top-left corner (the old clamp's resting point at match start) is off the map.
  const corner = cam(-W * 32, 0);
  clampCamera(corner, W, H);
  check(inDiamond(corner), 'clamp: the bounding-box corner is pulled onto the map diamond');
  // Far below the map (holding Down): back onto the diamond's edge.
  const south = cam(0, 99_999);
  clampCamera(south, W, H);
  check(inDiamond(south), 'clamp: panning far south stops at the map');
  // A centre already over the map is untouched.
  const mid = gridToWorld(20, 30);
  const inside = cam(mid.x, mid.y);
  clampCamera(inside, W, H);
  check(Math.abs(inside.x - mid.x) < 1e-9 && Math.abs(inside.y - mid.y) < 1e-9, 'clamp: a centre over the map does not move');
  // Playtest 9: held ArrowDown from mid-map ended centred on the south tip, the view ~3/4 void. The
  // centre stops short of the tip, with the tip itself still on screen.
  const tip = gridToWorld(W, H);
  const deep = cam(tip.x, tip.y + 5000);
  clampCamera(deep, W, H);
  const below = (tip.y - deep.y) * deep.zoom;
  check(below > 0.25 * (deep.viewH / 2) && below < deep.viewH / 2, `clamp: the south tip sits low on screen, not at the centre (${below.toFixed(0)} px below it)`);
}

// --- Service record stats --------------------------------------------------------------------------
{
  const entry = (id: string, mode: HistoryEntry['mode'], result: HistoryEntry['result']): HistoryEntry => ({
    id,
    at: 0,
    mode,
    mapId: 'random',
    countryId: 'australia',
    result,
    durationS: 60,
    opponents: [],
    squad: [],
  });
  // Newest first: a 13 s abandoned rematch, a win, an abandoned skirmish.
  const s = deriveStats([entry('a', 'skirmish', 'abandoned'), entry('b', 'skirmish', 'win'), entry('c', 'skirmish', 'abandoned')]);
  check(s.matches === 1 && s.wins === 1 && s.losses === 0, 'stats: abandoned skirmishes are not matches or losses');
  check(s.winRate === 1 && s.currentStreak === 1 && s.bestStreak === 1, 'stats: an abandoned skirmish does not break the streak');
  const o = deriveStats([entry('d', 'online', 'abandoned'), entry('e', 'online', 'win')]);
  check(o.matches === 2 && o.losses === 1 && o.currentStreak === 0, 'stats: an abandoned online match is still a forfeit');
  // Playtest 9: a skirmish quit at 14:31 is a forfeit (a loss that breaks the streak), not practice.
  const q = deriveStats([{ ...entry('k', 'skirmish', 'abandoned'), durationS: 871 }, entry('l', 'skirmish', 'win')]);
  check(q.matches === 2 && q.losses === 1 && q.currentStreak === 0 && q.winRate === 0.5, 'stats: a long abandoned skirmish counts as a forfeit');
  // Playtest 5 batch 4: win rate equals Wins / Matches (a draw is a match, not silently excluded).
  const d = deriveStats([entry('f', 'skirmish', 'win'), entry('g', 'online', 'loss'), entry('h', 'skirmish', 'win'), entry('i', 'online', 'draw'), entry('j', 'skirmish', 'abandoned')]);
  check(d.matches === 4 && d.wins === 2 && d.winRate === 0.5, 'stats: win rate is wins / matches, draws included');
  // Playtest 4 batch 2: a partner AI ally is recorded as an ally, not an opponent.
  const rec = buildHistoryEntry(
    {
      matchId: 'skirmish-x',
      matchSeed: 1,
      tickRateHz: 20,
      inputDelayTicks: 1,
      mapId: 'random',
      diplomacy: 'blocs',
      players: [
        { id: 'human', name: 'Me', slot: 0, countryId: 'iran' },
        { id: 'ai-1', name: 'AI 1 (easy)', slot: 1, countryId: 'united_kingdom' },
        { id: 'ai-2', name: 'Partner AI 2 (easy)', slot: 2, countryId: 'australia' },
      ],
    },
    'human',
    { skirmish: true, result: 'win', durationS: 600, allyIds: ['ai-2'] },
  );
  check(rec?.opponents.map((x) => x.countryId).join() === 'united_kingdom', `record: opponents exclude the ally (${rec?.opponents.map((x) => x.countryId).join()})`);
  check(rec?.allies?.map((x) => x.countryId).join() === 'australia', 'record: the partner ally is recorded');
}

// --- Call signs: markup and look-alike Unicode are dropped (polish loop 10) -------------------------
{
  const odd = restrictCallSign('<b>Ünïcødé Gёneral');
  check(odd.removed && /^[A-Z0-9 _.-]*$/.test(odd.value), `call sign: restricted to A-Z 0-9 space - _ . (${odd.value})`);
  check(odd.value.startsWith('BUNIC'), `call sign: accents fold to the base letter (${odd.value})`);
  const plain = restrictCallSign('warden-72');
  check(!plain.removed && plain.value === 'WARDEN-72', `call sign: a plain one is only upper-cased (${plain.value})`);
}

// --- Waiting banner hysteresis (polish loop 47): short hiccups stay hidden, a shown banner never blinks ---
{
  const off: StallBanner = { visible: false, holdUntilMs: 0 };
  // A peer's hidden tab: 700 ms stalls between bursts of ticks. The old 600 ms rule blinked the banner.
  let b = off;
  let shownCount = 0;
  for (let t = 0; t < 10_000; t += 50) {
    const phase = t % 1000;
    const stalledFor = phase < 700 ? phase : null;
    const next = nextStallBanner(b, stalledFor, false, t);
    if (next.visible && !b.visible) shownCount++;
    b = next;
  }
  check(shownCount === 0, `700 ms catch-up hiccups never show the banner (shown ${shownCount}x)`);
  b = nextStallBanner(off, STALL_BANNER_SHOW_MS + 1, false, 5000);
  check(b.visible, 'a stall past STALL_BANNER_SHOW_MS shows the banner');
  check(nextStallBanner(b, null, false, 5000 + STALL_BANNER_HOLD_MS - 1).visible, 'ticks flowing again: the banner holds for STALL_BANNER_HOLD_MS');
  check(!nextStallBanner(b, null, false, 5000 + STALL_BANNER_HOLD_MS).visible, 'then it goes');
  check(nextStallBanner(off, 100, true, 0).visible, 'the relay naming a waited-on seat shows it at once');
}

// --- Lockstep stall banner (playtest 3): elapsed time, stall drop countdown, then grace countdown -------
{
  // Loop 359: a page that was building its battlefield was told that its connection is slow.
  check(!tellsSlowLine(null, 60), 'a line is called slow while the battlefield is still loading');
  check(!tellsSlowLine(1000, 60), 'a line is called slow right after a slow page came up');
  check(!tellsSlowLine(9000, 9), 'a line is called slow while the other pages may still be loading');
  check(tellsSlowLine(5000, 15), 'a line that is really slow is never named');
  const silent = waitingNotice({ names: ['JAVELIN-09'], elapsedS: 12, stallS: 18, graceS: null });
  check(silent.title === 'Waiting for JAVELIN-09… · 12s', `stall: title shows how long (${silent.title})`);
  // Playtest 8: one countdown to when the battle goes on (stall timeout + the grace after the drop).
  check(silent.detail === "Not responding · the battle goes on in 33s if they don't return", `stall: one countdown to when the battle goes on (${silent.detail})`);
  const grace = waitingNotice({ names: ['JAVELIN-09'], elapsedS: 33, stallS: null, graceS: 12 });
  check(grace.detail === "Connection lost · the battle goes on in 12s if they don't return", `stall: grace countdown after the drop (${grace.detail})`);
  check(waitingNotice({ names: ['A'], elapsedS: 0, stallS: 0, graceS: null }).detail === "Not responding · the battle goes on in 15s if they don't return", 'stall: at 0 s the grace still counts on');
  check(waitingNotice({ names: [], elapsedS: 2, stallS: null, graceS: null }).title === 'Waiting for commanders… · 2s', 'stall: unnamed wait blames no one (playtest 9)');
  check(!/server/i.test(waitingNotice({ names: [], elapsedS: 0, stallS: null, graceS: null }).title), 'stall: an unnamed wait never says server (playtest 9)');
  {
    // Playtest 10: the reconnected player replaying its own gap is told it is catching up.
    const self = waitingNotice({ names: [], elapsedS: 4, stallS: null, graceS: null, selfCatchingUp: true });
    check(self.title === 'Catching up…' && !/waiting for/i.test(self.title) && /while you were away/.test(self.detail ?? ''), `stall: self catching up (${self.title})`);
    check(/Waiting for B/.test(waitingNotice({ names: ['B'], elapsedS: 4, stallS: 10, graceS: null, selfCatchingUp: true }).title), 'stall: a named other seat still leads');
  }
  check(waitingNotice({ names: ['A'], elapsedS: 0.5, stallS: null, graceS: null }).title === 'Waiting for A…', 'stall: no 0s counter');
  // Playtest 6: a reconnected player replaying the match is "catching up", never "Not responding".
  const catching = waitingNotice({ names: ['PALADIN-59'], elapsedS: 2, stallS: null, graceS: null, catchingUp: true });
  check(catching.title === 'PALADIN-59 is catching up… · 2s', `stall: catching-up title (${catching.title})`);
  check(catching.detail !== null && !/Not responding|dropped/.test(catching.detail), `stall: catching-up detail is no threat (${catching.detail})`);
}

// --- HUD wording (playtest 3, batch 3) ------------------------------------------------------------
{
  check(withArticle('Airfield') === 'an Airfield', 'article: an Airfield');
  check(withArticle('Radar Dome') === 'a Radar Dome', 'article: a Radar Dome');
  check(withArticle('Ore Refinery') === 'an Ore Refinery', 'article: an Ore Refinery');
  for (const [name, article] of [['Artillery', 'an'], ['MCV', 'an'], ['M1 Abrams', 'an'], ['S-400', 'an'], ['F-35', 'an'], ['SAM Site', 'a'], ['MiG', 'a'], ['UAV', 'a'], ['Unit', 'a'], ['T-90', 'a'], ['Light Tank', 'a'], ['Heavy Tank', 'a']])
    check(withArticle(name) === `${article} ${name}`, `article: ${withArticle(name)}`);
  // 'a Ore Refinery', 'a Artillery': a name put into a text behind a fixed 'a' is wrong for some name, sooner or later.
  const root = path.resolve('src/app/play');
  for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(file) || file.includes('__checks__')) continue;
    readFileSync(path.join(root, file), 'utf8').split('\n').forEach((line, i) => {
      if (/\b[Aa] (?:\$\{(?!withArticle)|\{[a-z])/.test(line) && !/^\s*(?:\*|\/\/|\/\*)/.test(line)) check(false, `article: ${file}:${i + 1} writes a fixed 'a' before a name: use withArticle(name)`);
    });
  }
  // The tab of a battle that was left went on saying 'Paused · Battle', and no such title named the game.
  const calm = { phase: 'running', isWinner: false, winnerName: null, localDefeated: false, waitingFor: [], paused: false } as unknown as Parameters<typeof battleTitle>[0];
  for (const [hud, about, says] of [
    [{}, {}, 'Battle'],
    [{ paused: true }, {}, 'Paused'],
    [{ paused: true }, { left: { counted: false } }, 'Battle left'],
    [{ paused: true }, { left: { counted: true }, alert: 'Base under attack' }, 'Defeat'],
    [{ waitingFor: ['EAGLE-11'] }, {}, 'Waiting for EAGLE-11'],
    [{}, { alert: 'Base under attack' }, '(!) Base under attack'],
    [{ phase: 'finished', isWinner: true }, {}, 'Victory'],
  ] as const) {
    const title = battleTitle({ ...calm, ...hud } as typeof calm, { left: null, alert: null, ...about });
    check(title === `${says} · New World Order Battlefield`, `tab title: ${title}, not ${says}`);
  }
  // With the pointer caught by a unit's view only keys work: whichever view is one key away shows that key.
  for (const pad of [false, true])
    for (const [kind, label] of [['command', 'Third person'], ['third', 'First person'], ['first', 'Third person']] as const) {
      const html = renderToStaticMarkup(createElement(ViewSwitch, { view: { kind, pad } as unknown as ComponentProps<typeof ViewSwitch>['view'], views: {} as ComponentProps<typeof ViewSwitch>['views'], onDone: () => {} }));
      const shown = html.split('<button').filter((b) => new RegExp(`<kbd[^>]*>${pad ? 'Y' : 'V'}<`).test(b));
      check(shown.length === 1 && shown[0].includes(`>${label}<`), `view buttons (${kind}, ${pad ? 'gamepad' : 'keyboard'}): the key is not on ${label}`);
    }
  // On a unit nothing said how to pause: the button of the command view is folded away there.
  for (const [can, pad, key] of [[true, false, 'P'], [true, true, PAD.menu.name], [false, false, 'P']] as const) {
    const html = renderToStaticMarkup(createElement(ViewSwitch, { view: { kind: 'third', pad } as unknown as ComponentProps<typeof ViewSwitch>['view'], views: {} as ComponentProps<typeof ViewSwitch>['views'], onPause: can ? () => {} : undefined, onDone: () => {} }));
    check(new RegExp(`>Pause<[\\s\\S]*<kbd[^>]*>${key}<`).test(html) === can, `view buttons on a unit, ${can ? 'a battle that can pause' : 'an online battle'}: Pause (${key}) is ${can ? 'missing' : 'shown'}`);
  }
  // Directions are the map's: what the compass of a ridden unit shows (bearingOf), not the tilted screen's.
  const points = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  for (let k = 0; k < 64; k++) {
    const yaw = (k / 64) * Math.PI * 2 + 0.01;
    const said = compassName(Math.cos(yaw), Math.sin(yaw));
    check(said === points[Math.round(bearingOf(yaw) / 45) % 8], `compass: ${said} in words is ${bearingOf(yaw).toFixed(0)} degrees on the compass`);
  }
  const simple = attackOrderText('south', false, true);
  check(simple.startsWith('Enemy HQ is to the south: select your army (Q), then click there (they fight on the way).'), `field orders: Simple controls just click (${simple})`);
  check(!simple.includes('press G'), 'field orders: no G with Simple controls');
  check(attackOrderText('south', false, false).includes('press G, then click there'), 'field orders: classic controls keep G');
  // Playtest 5: once every enemy base is gone the final order points at the stragglers, not the old HQ.
  const rem = attackOrderText('north-west', true, false, true);
  check(!rem.includes('HQ') && rem.includes('last units are to the north-west') && rem.includes('tap Army'), `field orders: remnants (${rem})`);
  check(attackOrderText('near your base', false, true, true).includes('near your base'), 'field orders: remnants at home');
  const ids = [
    { id: 'airfield', cost: 1500, name: 'Airfield' },
    { id: 'barracks', cost: 500, name: 'Barracks' },
    { id: 'naval_yard', cost: 1200, name: 'Naval Yard' },
    { id: 'power_plant', cost: 800, name: 'Power Plant' },
    { id: 'refinery', cost: 2000, name: 'Ore Refinery' },
  ]
    .sort(byBuildOrder)
    .map((x) => x.id);
  check(ids.join() === 'power_plant,refinery,barracks,naval_yard,airfield', `build list: opening order first (${ids.join()})`);
  check(attackOrderText(null, true, false).startsWith('Find the enemy: tap Army to select your army, then tap there.'), 'field orders: touch');
  // Playtest 4 batch 2: tell the newcomer to group up; no-yard advice matches whether an MCV exists.
  check(attackOrderText('south', false, false).includes('Gather first'), 'field orders: group up before the push');
  check(noYardOrder('field', false, false).short === 'Deploy your MCV to build again', 'no yard: MCV on the field');
  check(!noYardOrder('none', false, true).long.includes('Deploy your MCV') && !noYardOrder('none', false, true).short.includes('Deploy'), 'no yard, no MCV: no deploy advice');
  check(noYardOrder('none', true, false).long.includes('build an MCV at your War Factory'), 'no yard, no MCV, factory + tech: build one');
  check(noYardOrder('queued', true, false).short.startsWith('MCV in production'), 'no yard: MCV queued');
  // Playtest 6: the touch advice points at the one-tap DEPLOY MCV, not the drawer.
  check(noYardOrder('field', false, true).long.includes('DEPLOY MCV'), 'no yard, touch: one-tap deploy');
  // Playtest 6: the army step's Train never re-offers units once the queue covers the goal.
  check(armyTrainCount(5, 0, 0) === 5 && armyTrainCount(5, 1, 2) === 2, 'train count: what the step still needs');
  check(armyTrainCount(5, 0, 5) === 0 && armyTrainCount(5, 3, 4) === 0 && armyTrainCount(5, 6, 0) === 0, 'train count: 0 once ready + queued cover the goal');
  // Playtest 6: after the checklist, the next build goals.
  const counts = (m: Record<string, number>) => (id: string) => m[id] ?? 0;
  const all = () => true;
  check(nextLateGoal(counts({}), all)?.key === 'tech_center', 'late goal: Tech Center first');
  // Polish loop 51: expanding (a $2,000 refinery that pays for the rest) comes before the $5,000 site.
  check(nextLateGoal(counts({ tech_center: 1, refinery: 1 }), all)?.key === 'expand', 'late goal: then expand');
  check(nextLateGoal(counts({ tech_center: 1, refinery: 2 }), all)?.key === 'superweapon', 'late goal: then the Superweapon Site');
  check(nextLateGoal(counts({ tech_center: 1, superweapon_site: 1, refinery: 2 }), all) === null, 'late goal: none left');
  check(nextLateGoal(counts({ refinery: 2 }), (id) => id !== 'tech_center')?.key === 'superweapon', 'late goal: skips a structure the nation lacks');
  // Globe loop 113: a stronger enemy army seen asks for defences first, and only then.
  check(nextLateGoal(counts({ gun_turret: 1 }), all, true, true, true)?.key === 'defend', 'late goal: outmatched, Gun Turrets first');
  check(nextLateGoal(counts({ gun_turret: DEFEND_TURRETS }), all, false, false, true)?.key === 'tech_center', 'late goal: outmatched with turrets up goes on');
  // Playtest 9: with the base ore gone (income collapsed) expanding comes before the Tech Center too.
  check(nextLateGoal(counts({ refinery: 1 }), all, true)?.key === 'expand', 'late goal: low income puts expanding first');
  check(nextLateGoal(counts({ tech_center: 1, refinery: 2 }), all, true)?.key === 'superweapon', 'late goal: low income with two refineries falls through');
  // Polish loop 51: two refineries on one drying field are not expanded: the goal comes back.
  check(nextLateGoal(counts({ refinery: 2 }), all, false, true)?.key === 'expand', 'late goal: base ore low reopens expand despite two refineries');
  check(nextLateGoal(counts({ tech_center: 1, superweapon_site: 1, refinery: 3 }), all, false, true)?.key === 'expand', 'late goal: base ore low keeps expand open after every other goal');
  // Playtest 11: a shown goal holds its place for GOAL_HOLD_SECONDS (or while it is being built).
  {
    const c = counts({ tech_center: 1, refinery: 1 });
    const sw = nextLateGoal(counts({ tech_center: 1, refinery: 2 }), all);
    const exp = nextLateGoal(c, all, true);
    const idle = () => false;
    check(heldLateGoal({ key: 'superweapon', since: 100 }, exp, 105, c, all, false, idle)?.key === 'superweapon', 'late goal: a goal shown 5 s ago is not replaced by a wobble');
    check(heldLateGoal({ key: 'superweapon', since: 100 }, exp, 100 + GOAL_HOLD_SECONDS, c, all, false, idle)?.key === 'expand', 'late goal: after the hold a new pick takes over');
    check(heldLateGoal({ key: 'superweapon', since: 0 }, exp, 500, c, all, false, (id) => id === 'superweapon_site')?.key === 'superweapon', 'late goal: a goal under construction keeps its place');
    check(heldLateGoal({ key: 'tech_center', since: 100 }, sw, 101, counts({ tech_center: 1, refinery: 2 }), all, false, idle)?.key === 'superweapon', 'late goal: a finished goal gives way at once');
  }
}

// --- Home camera (playtest 3, batch 3): a base in the north corner does not show half a screen of void
{
  const phone: Camera = { x: 0, y: 0, zoom: 1, viewW: 390, viewH: 844 };
  const base = gridToWorld(7, 7).y; // base near the map's north tip
  const y = homeCameraY(base, phone, 64, 64);
  const voidFrac = Math.max(0, phone.viewH / 2 - y) / phone.viewH;
  check(voidFrac <= 0.21, `home camera: at most ~20% void above a north-corner base (${voidFrac.toFixed(2)})`);
  check(Math.abs(y - base) <= phone.viewH / 2 - 120 + 1e-6, 'home camera: the base stays well inside the view');
  const mid = gridToWorld(32, 32).y;
  check(homeCameraY(mid, phone, 64, 64) === mid, 'home camera: a base mid-map stays centred');
}

// --- Chat channel (playtest 3, batch 4): alone in a nation, plain Enter must reach the opponent -------
{
  const seat = (id: string, nationId: string, kind: 'human' | 'ai' = 'human') => ({ id, name: id, nationId, roles: 0, order: 0, kind });
  const duel = { seats: [seat('p1', 'n-usa'), seat('p2', 'n-russia')] };
  check(!hasSquadmates(duel, 'p1'), 'chat: 1v1 has no squadmates (Enter goes to all)');
  const coop = { seats: [seat('p1', 'n-usa'), seat('p3', 'n-usa'), seat('p2', 'n-russia')] };
  check(hasSquadmates(coop, 'p1'), 'chat: a co-op seat has a squadmate (Enter goes to nation)');
  const vsAi = { seats: [seat('p1', 'n-usa'), seat('ai-usa', 'n-usa', 'ai')] };
  check(!hasSquadmates(vsAi, 'p1'), 'chat: an AI seat is not a squadmate');
  check(!hasSquadmates(null, 'p1'), 'chat: no match, no squadmates');
}

// --- Connection-lost card (playtest 3, batch 4): plain words, no relay jargon --------------------------
for (const code of [null, 'REJOIN_FAILED', 'SEAT_IN_USE', 'VERSION_MISMATCH', 'SOMETHING_ELSE']) {
  const c = connectionLostCopy(code);
  check(!/relay|grace|roles|seat/i.test(`${c.title} ${c.body}`), `connection lost (${code}): no jargon in "${c.body}"`);
}
// Playtest 8: a relay restart also answers REJOIN_FAILED, so the copy names both causes and never blames the player.
check(/server may have restarted/.test(connectionLostCopy('REJOIN_FAILED').body) && !/away too long/.test(connectionLostCopy('REJOIN_FAILED').body), 'connection lost: REJOIN_FAILED names a server restart, not only the player');
// Playtest 12 (phone): the power readout said '100 / 0 (+100) (-30 building)' and wrapped mid-term.
{
  const p = powerLineText(100, 0, -30, 'Refinery');
  check(p.grid === '100 · used 0 · +100 spare' && p.pending === '-30 when Refinery finishes', `power line: plain words (${JSON.stringify(p)})`);
  check(powerLineText(100, 0, 0).pending === null, 'power line: nothing pending, no second line');
  check(powerLineText(100, 130, 0).grid === '100 · used 130 · 30 short', 'power line: a deficit says how short');
  check(powerLineText(100, 0, 60, null).pending === '+60 when construction finishes', 'power line: several sites under way are not named');
}
// Polish 16: the card's main action fits the cause.
{
  const g = connectionLostCopy('REJOIN_FAILED', false, false, false, null, true);
  check(/no longer running/.test(g.body) && !/away/.test(g.body) && g.action === 'play', `connection lost: a match the relay no longer has says so (${g.body})`);
  // Playtest 12: and that it does not count against the player (the history entry is voided).
  check(/void/i.test(`${g.title} ${g.body}`) && /no win or loss/.test(g.body), `connection lost: a match the relay lost says it is void (${g.body})`);
}
check(connectionLostCopy('VERSION_MISMATCH').action === 'reload' && connectionLostCopy('PROTOCOL_MISMATCH').action === 'reload', 'connection lost: a new version offers Reload');
check(connectionLostCopy('SEAT_IN_USE').action === 'none', 'connection lost: another tab offers no Play again');
check(/host/.test(connectionLostCopy('KICKED', false, false, false, null, false, false, false, 'host').body) && !/others/.test(connectionLostCopy('KICKED', false, false, false, null, false, false, false, 'host').body), 'connection lost: removed by the host alone, he reads that');
check(/removed/.test(connectionLostCopy('KICKED').title) && !/dropped/.test(connectionLostCopy('KICKED').body), 'connection lost: who was voted out reads that');
check(connectionLostCopy(null).action === 'play' && connectionLostCopy('REJOIN_FAILED').action === 'play', 'connection lost: otherwise Play again');
// Polish loop 36: the automatic retries ran out with the way back in still kept: offer Reconnect.
{
  const r = connectionLostCopy(null, false, true);
  check(r.action === 'reconnect' && !/went on without you/.test(r.body), 'connection lost: a resume that ran out of time offers Reconnect');
  check(!/relay|grace|roles|seat/i.test(`${r.title} ${r.body}`), 'connection lost (reconnect): no jargon');
  check(connectionLostCopy('REJOIN_FAILED', false, true).action === 'play', 'connection lost: REJOIN_FAILED never offers Reconnect');
}
// Playtest 5: released while away and the battle then ended: say so and offer Regroup.
{
  const e = connectionLostCopy('REJOIN_FAILED', true);
  check(e.action === 'regroup' && /ended while you were away/.test(e.body) && !/went on without you/.test(e.body), 'connection lost: a battle that ended while away offers Regroup');
  check(!/relay|grace|roles|seat/i.test(`${e.title} ${e.body}`), 'connection lost (ended away): no jargon');
}
{
  const d = desyncCopy();
  check(!/tick|simulation|desync|relay/i.test(`${d.title} ${d.detail}`), `desync banner: no jargon in "${d.title}: ${d.detail}"`);
  check(/leave/i.test(d.detail), 'desync banner: says what to do next');
}

// --- Playtest 6 ---------------------------------------------------------------------------------
{
  // A tappable alert chip sits above info toasts, so one expiring never moves it.
  const a = [
    { id: 3, tone: 'info', placed: false },
    { id: 2, tone: 'danger', placed: true },
    { id: 1, tone: 'info', placed: true },
    { id: 0, tone: 'warn', placed: true },
  ];
  check(stackAlerts(a).map((x) => x.id).join() === '2,0,3,1', 'alerts: tappable chips first, each group in order');
  // Playtest 7 batch 2: one combat chip for a probe, the most urgent one (phones stacked three).
  const combat = mergeCombatAlerts([
    { id: 1, kind: 'units_attack' },
    { id: 2, kind: 'enemy_sighted' },
    { id: 3, kind: 'unit_ready' },
    { id: 4, kind: 'base_attack' },
  ]);
  check(combat.map((x) => x.id).join() === '3,4', `alerts: combat alerts merge into the most urgent (${combat.map((x) => x.id).join()})`);
  // Polish loop 36: Space follows the chip that says 'Click or Space: go there', not the newest alert
  // in the log (base attacked at t=0, units hit at t=1: the chip is the base, so Space goes there too).
  {
    const log = [
      { id: 10, kind: 'base_attack', tone: 'danger', placed: true, atMs: 0 },
      { id: 11, kind: 'units_attack', tone: 'warn', placed: true, atMs: 1 },
      { id: 12, kind: 'unit_ready', tone: 'info', placed: true, atMs: 2 },
    ];
    const chips = stackAlerts(mergeCombatAlerts(log).sort((x, y) => y.atMs - x.atMs));
    check(spaceAlertTarget(chips)?.id === 10, `alerts: Space goes to the shown 'Base under attack' chip (got ${spaceAlertTarget(chips)?.id})`);
    check(spaceAlertTarget([{ id: 1, tone: 'info', placed: true }]) === null, 'alerts: no tappable chip, Space falls back');
    check(spaceAlertTarget([{ id: 1, tone: 'danger', placed: true, here: true }, { id: 2, tone: 'warn', placed: true, here: false }])?.id === 2, 'alerts: Space goes to a fight that is in view already, not to the one that reads Go there');
  }
  const withoutToast = stackAlerts(a.filter((x) => x.id !== 3));
  check(withoutToast.findIndex((x) => x.id === 2) === stackAlerts(a).findIndex((x) => x.id === 2), 'alerts: a toast expiring does not move the tappable chip');
  // No army: 'yet' only before there ever was one.
  check(noArmyText('Barracks', false) === 'No combat units yet: build some at your Barracks', 'no army: before the first unit says "yet"');
  check(/^Your army is gone: train more at your Barracks/.test(noArmyText('Barracks', true)) && !/yet/.test(noArmyText('Barracks', true)), 'no army: after losing it says it is gone');
  // Train button / toast name the unit, with a plural.
  check(pluralUnit('Light Tank', 5) === 'Light Tanks' && pluralUnit('Rifleman', 5) === 'Riflemen' && pluralUnit('Recon Buggy', 2) === 'Recon Buggies', 'plural unit names');
  check(pluralUnit('Light Tank', 1) === 'Light Tank' && pluralUnit('Artillery', 3) === 'Artillery', 'plural: one, and uncountable names');
  // Support-power tiles: the needed building fits the tile.
  check(requiresTileLabel('Superweapon Site') === 'SW' && requiresTileLabel('Radar Dome') === 'Radar' && requiresTileLabel('Airfield') === 'Airfield', 'power tile: short building names');
  check(requiresTileLabel('Construction Yard').length <= 8 && requiresTileLabel('Superweapon Site').length <= 8, 'power tile: no label over 8 characters');
}

// --- Polish 33: Field Orders follow parallel construction --------------------------------------
{
  const btn = (id: string, over: Partial<HudStructureButton> = {}): HudStructureButton => ({
    id, name: id, description: '', cost: 500, available: true, footprint: '2x2', power: 0, defence: null,
    constructing: null, constructingCount: 0, owned: 0, permitted: true, heldBy: null, ...over,
  });
  const render = (structures: HudStructureButton[]) =>
    renderToStaticMarkup(createElement(FieldOrders, { harvesters: 2, structures, armyCount: 0, radar: 'no_radar', enemyDirection: null, touch: false, onBuild: () => {} }));
  const html = render([
    btn('construction_yard', { owned: 1 }),
    btn('power_plant', { owned: 1 }),
    btn('refinery', { constructing: 0.3, constructingCount: 1 }),
    btn('barracks'),
    btn('gun_turret', { available: false, reason: 'Requires Barracks' }),
    btn('war_factory', { available: false, reason: 'Requires Ore Refinery, Barracks' }),
    btn('radar', { available: false, reason: 'Requires Ore Refinery' }),
  ]);
  check(/Build a Barracks<\/span><span class="sr-only"> \(next\)/.test(html), 'field orders: with the Refinery going up, the Barracks is the current order');
  check(/Build<span class="sr-only"> Build a Barracks<\/span>/.test(html), 'field orders: and it offers BUILD Barracks at once');
  check(/Build an Ore Refinery<\/span><span class="sr-only"> \(under construction\)/.test(html), 'field orders: the Refinery shows as under construction');
  // Every open structure step up to the army step going up: the army step is the order.
  const all = render([
    btn('construction_yard', { owned: 1 }),
    btn('power_plant', { owned: 2 }),
    btn('refinery', { owned: 2 }),
    btn('barracks', { owned: 1 }),
    btn('gun_turret', { constructingCount: 1, constructing: 0.5 }),
    btn('war_factory', { constructingCount: 1, constructing: 0.1 }),
  ]);
  check(/Train 5 combat units<\/span><span class="sr-only"> \(next\)/.test(all), 'field orders: with the turret and factory going up, training is the order');
  // The first plant going up is not the second-plant step too.
  const start = render([btn('construction_yard', { owned: 1 }), btn('power_plant', { constructingCount: 1, constructing: 0.2 }), btn('refinery', { available: false, reason: 'Requires Power Plant' })]);
  check(!/Build a second Power Plant<\/span><span class="sr-only"> \(under construction\)/.test(start), 'field orders: the first plant does not tick the second-plant step as under way');
}

// --- Polish 38: the army step waits for the War Factory (no Barracks fallback while it goes up) ---
{
  const btn = (id: string, over: Partial<HudStructureButton> = {}): HudStructureButton => ({
    id, name: id, description: '', cost: 500, available: true, footprint: '2x2', power: 0, defence: null,
    constructing: null, constructingCount: 0, owned: 0, permitted: true, heldBy: null, ...over,
  });
  const unit = (id: string, name: string, warhead: string, available: boolean, cost: number): HudUnitButton => ({
    id, name, description: '', matchup: 'x', warhead, harvester: false, cost, available, producerId: null, exclusive: false,
    queued: 0, progress: null, waitingForFunds: false, repeat: false, permitted: true, heldBy: null, cancellable: 0,
  });
  const rifle = unit('rifleman', 'Rifleman', 'small_arms', true, 100);
  const tank = (ok: boolean) => unit('light_tank', 'Light Tank', 'cannon', ok, 600);
  const base = [
    btn('construction_yard', { owned: 1 }),
    btn('power_plant', { owned: 2 }),
    btn('refinery', { owned: 2 }),
    btn('barracks', { owned: 1 }),
    btn('gun_turret', { owned: 1 }),
  ];
  const render = (wf: HudStructureButton, tankOk: boolean) =>
    renderToStaticMarkup(createElement(FieldOrders, { harvesters: 2, structures: [...base, wf], armyCount: 0, radar: 'no_radar', enemyDirection: null, touch: false, onBuild: () => {}, onTrain: () => {}, units: [rifle], factoryUnits: [tank(tankOk)] }));
  const going = render(btn('war_factory', { constructingCount: 1, constructing: 0.2 }), false);
  check(!/Riflemen/.test(going), 'field orders: no TRAIN RIFLEMEN while the War Factory goes up');
  check(/After War Factory/.test(going) && going.includes(FACTORY_WAIT_HINT), 'field orders: the army step waits for the War Factory and says why');
  const built = render(btn('war_factory', { owned: 1 }), true);
  check(/Train 5 Light Tanks/.test(built), 'field orders: tanks once the War Factory stands');
  const none = render(btn('war_factory'), false);
  check(/Train 5 Riflemen/.test(none) || !/After War Factory/.test(none), 'field orders: no factory going up keeps the Barracks fallback');
}

// --- Playtest 8 batch 3: Field Orders never step back; infantry count; rebuild guidance ----------
{
  const btn = (id: string, over: Partial<HudStructureButton> = {}): HudStructureButton => ({
    id, name: id, description: '', cost: 500, available: true, footprint: '2x2', power: 0, defence: null,
    constructing: null, constructingCount: 0, owned: 0, permitted: true, heldBy: null, ...over,
  });
  const render = (structures: HudStructureButton[], extra: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(FieldOrders, { harvesters: 2, structures, armyCount: 5, radar: 'no_radar', enemyDirection: null, touch: true, onBuild: () => {}, onTrain: () => {}, ...extra }));
  const opening = [
    btn('construction_yard', { owned: 1 }),
    btn('refinery', { owned: 2 }),
    btn('barracks', { owned: 1 }),
    btn('gun_turret', { owned: 1 }),
    btn('war_factory', { owned: 1 }),
  ];
  // Second plant and the Radar both going up: the phone line says so, not 'Build a second Power Plant'.
  const both = render([...opening, btn('power_plant', { name: 'Power Plant', owned: 1, constructingCount: 1, constructing: 0.5 }), btn('radar', { name: 'Radar Dome', constructingCount: 1, constructing: 0.1 })]);
  const phoneLine = both.split('Field orders</h2>')[0];
  check(phoneLine.includes(`${UNDERWAY_PREFIX} Power Plant and Radar Dome`), 'field orders: with every open step going up the phone line says what is building');
  check(!/<span class="line-clamp-2 break-words">Build a second Power Plant/.test(phoneLine), 'field orders: the phone line does not step back to the second plant');
  // Infantry count toward the army step while the War Factory goes up, and the hint says so.
  const rifle: HudUnitButton = {
    id: 'rifleman', name: 'Rifleman', description: '', matchup: 'x', warhead: 'small_arms', harvester: false, cost: 100, available: true, producerId: null,
    exclusive: false, queued: 0, progress: null, waitingForFunds: false, repeat: false, permitted: true, heldBy: null, cancellable: 0,
  };
  const wait = renderToStaticMarkup(createElement(FieldOrders, { harvesters: 2,
    structures: [btn('construction_yard', { owned: 1 }), btn('power_plant', { owned: 2 }), btn('refinery', { owned: 2 }), btn('barracks', { owned: 1 }), btn('gun_turret', { owned: 1 }), btn('war_factory', { constructingCount: 1, constructing: 0.3 })],
    armyCount: 4, radar: 'no_radar', enemyDirection: null, touch: false, onBuild: () => {}, onTrain: () => {}, units: [rifle], factoryUnits: [],
  }));
  check(/Every unit you train counts, infantry included \(not your starting squad\): 4\/5 ready/.test(wait) && !/already have/.test(wait) && !/Infantry from the Barracks count too/.test(wait), 'field orders: the factory wait counts trained infantry, says the starting squad does not count (playtest 11), and does not ask for a Barracks train it does not offer');
  // Barracks and War Factory lost, no harvester: name the Barracks first and offer BUILD.
  const lost = render(
    [
      btn('construction_yard', { owned: 1 }),
      btn('power_plant', { owned: 2 }),
      btn('refinery', { owned: 2 }),
      btn('barracks', { name: 'Barracks' }),
      btn('war_factory', { name: 'War Factory', available: false, reason: 'Requires Barracks' }),
    ],
    { harvesters: 0, touch: false, refineryRoom: false },
  );
  check(lost.includes('No harvester: build a Barracks, then a War Factory to replace it'), 'field orders: no harvester with the War Factory locked names the Barracks first');
  check(/Build<span class="sr-only"> Barracks<\/span>/.test(lost), 'field orders: no harvester offers BUILD for the Barracks');
  // Loop 100: broke. A line without a button is no order: stop spending, then sell, then go for broke.
  const poor = (over: Partial<ComponentProps<typeof FieldOrders>>, own: Partial<HudStructureButton> = {}) =>
    renderToStaticMarkup(
      createElement(FieldOrders, {
        harvesters: 2, armyCount: 5, radar: 'online', enemyDirection: 'east', touch: false, credits: 1004, attackArmyCount: 4,
        onBuild: () => {}, onTrain: () => {}, onSellSpare: () => {}, onAttack: () => {}, onCancelQueues: () => {},
        structures: [
          btn('construction_yard', { owned: 1 }), btn('power_plant', { owned: 2, cost: 800 }), btn('barracks', { owned: 1 }), btn('gun_turret', { owned: 1 }), btn('war_factory', { owned: 1, cost: 2000 }),
          btn('refinery', { name: 'Ore Refinery', cost: 1840, available: false, reason: 'Insufficient funds', ...own }),
        ],
        ...over,
      }),
    );
  const stuck = poor({ harvesters: 0, structures: [btn('construction_yard', { owned: 1 }), btn('power_plant', { owned: 2, cost: 800 }), btn('refinery', { owned: 1, name: 'Ore Refinery', cost: 2000, available: false, reason: 'Insufficient funds' }), btn('war_factory', { name: 'War Factory', cost: 2000, available: false, reason: 'Insufficient funds' })], credits: 620 });
  check(/No income and only \$620: an Ore Refinery costs \$2,000/.test(stuck) && />Sell power_plant</.test(stuck), 'field orders: broke without harvester or War Factory, no way out is offered');
  const hopeless = poor({ harvesters: 0, onGiveUp: () => {}, structures: [btn('construction_yard', { owned: 1 }), btn('refinery', { owned: 1, name: 'Ore Refinery', cost: 2000, available: false, reason: 'Insufficient funds' }), btn('war_factory', { name: 'War Factory', cost: 2000, available: false, reason: 'Insufficient funds' })], credits: 20 });
  check(/>Give up<\/button>/.test(hopeless) && !/>Give up</.test(stuck), 'field orders: a base that nothing can bring back does not offer to give up, or one that can does');
  const sellable = poor({ harvesters: 0, onGiveUp: () => {}, structures: [btn('construction_yard', { owned: 1 }), btn('power_plant', { owned: 2, cost: 800 }), btn('refinery', { owned: 1, name: 'Ore Refinery', cost: 2000, available: false, reason: 'Insufficient funds' }), btn('war_factory', { name: 'War Factory', cost: 2000, available: false, reason: 'Insufficient funds' })], credits: 620 });
  check(/>Sell power_plant</.test(sellable) && />Give up<\/button>/.test(sellable), 'field orders: whoever can only sell is not offered to give up as well');
  // Review 1: 25 units stood for 27 minutes beside an enemy without an army, told to sell a building.
  const tanks = { harvesters: 0, onGiveUp: () => {}, credits: 313, attackArmyCount: 25, attackArmyStrength: 21, enemyLevel: 'medium' as const, enemyWorn: 12, enemyDefences: 0, factoryUnits: [], structures: [btn('construction_yard', { owned: 1 }), btn('power_plant', { owned: 2, cost: 800 }), btn('refinery', { owned: 1, name: 'Ore Refinery' }), btn('war_factory', { owned: 1 })], units: [{ id: 'harvester', name: 'Harvester', harvester: true, cost: 1200, available: false, reason: 'Insufficient funds', permitted: true, queued: 0 } as unknown as HudUnitButton] };
  const idle = poor(tanks);
  check(/data-tone="go"[^>]*>\s*Attack\s*</.test(idle) && /data-tone="main"[^>]*>\s*Sell power_plant\s*</.test(idle) && />Give up</.test(idle), 'field orders: an army that can still win is left standing while a harvester cannot be paid');
  check(!/data-tone="go"[^>]*>\s*Attack\s*</.test(poor({ ...tanks, enemyArmySeen: 30 })) && !/data-tone="go"[^>]*>\s*Attack\s*</.test(poor({ ...tanks, attackArmyStrength: 8 })), 'field orders: broke, a weaker army is sent to its end');
  const fresh = poor({ harvesters: 0, structures: [btn('construction_yard', { owned: 1 }), btn('power_plant', { owned: 2 }), btn('refinery', { owned: 1, name: 'Ore Refinery' }), btn('war_factory', { name: 'War Factory' })], credits: 5000 });
  check(/build an Ore Refinery, it brings one/.test(fresh) && /Build<span class="sr-only"> Ore Refinery/.test(fresh), 'field orders: without a War Factory the refinery and its own harvester are not named');
  check(wayOut(1840, 1004, 17, 2000) === 'cancel' && wayOut(1840, 1004, 0, 2000) === 'sell' && wayOut(1840, 1004, 0, 500) === 'attack', 'broke: the ways out come in the wrong order');
  const forSale = (...list: [string, number, number][]) => list.map(([id, cost, owned]) => ({ id, name: id, cost, owned }));
  check(raisable(forSale(['construction_yard', 3000, 1], ['radar', 1000, 1], ['gun_turret', 600, 2])) === 1100, 'broke: what selling brings is reckoned wrongly');
  // Loop 170: a refinery whose harvester lives brings nothing, so it is no way out, and no promise counts it at half its price.
  const kept = { id: 'refinery', name: 'refinery', cost: 2000, owned: 2, refunds: [1000, 0] };
  check(raisable([kept]) === 1000 && raisable([{ ...kept, refunds: [0, 0] }]) === 0, 'broke: a refinery is counted at half its price while its harvester lives');
  check(toSell([kept], 500)?.id === 'refinery' && toSell([{ ...kept, refunds: [0, 0] }], 500) === null, 'broke: a building that brings nothing is for sale');
  // Review 2: an army of 60 was told to sell without a word of what, sold its producers and could not fight on with the money.
  const base = forSale(['construction_yard', 3000, 1], ['power_plant', 800, 1], ['barracks', 500, 1], ['war_factory', 2000, 1], ['radar', 1000, 1], ['gun_turret', 600, 2]);
  check(toSell(base, 250)?.id === 'gun_turret' && toSell(base, 400)?.id === 'radar' && toSell(base, 5000)?.id === 'radar', 'broke: not the cheapest building that pays for it is sold');
  check(toSell(forSale(['construction_yard', 3000, 1], ['barracks', 500, 1], ['war_factory', 2000, 1]), 5000)?.id === 'barracks', 'broke: with nothing else to sell the Barracks does not go first');
  for (const last of ['barracks', 'war_factory']) check(toSell(forSale(['construction_yard', 3000, 1], ['power_plant', 800, 1], [last, 2000, 1]), 5000) === null, `broke: the last building that trains an army is for sale (${last})`);
  check(toSell(forSale(['refinery', 2000, 1], ['war_factory', 2000, 1]), 100, ['refinery', 'war_factory']) === null, 'broke: a harvester is paid for with its refinery or its factory');
  // Enemy warships by the base: the orders answer them.
  const ready = [btn('construction_yard', { owned: 1 }), btn('power_plant', { owned: 2 }), btn('refinery', { owned: 2 }), btn('barracks', { owned: 1 }), btn('gun_turret', { owned: 1 }), btn('war_factory', { owned: 1 }), btn('radar', { owned: 1 })];
  const sea = poor({ warships: { theirs: 3, ours: 0 }, structures: [...ready, btn('naval_yard', { name: 'Naval Yard' })] });
  check(/Enemy warships off your base: build a Naval Yard/.test(sea) && /Build<span class="sr-only"> Naval Yard/.test(sea), 'field orders: warships off the base, no Naval Yard asked for');
  const destroyer = { ...rifle, id: 'destroyer', name: 'Destroyer', warhead: 'he_shell' as const, cost: 1600 };
  const answer = poor({ warships: { theirs: 3, ours: 0 }, structures: [...ready, btn('naval_yard', { owned: 1 })], yardUnits: [destroyer] });
  check(/train 4 Destroyers/.test(answer), 'field orders: with a Naval Yard warships are not answered with Destroyers');
  check(!/warships/.test(poor({ warships: { theirs: 1, ours: 2 }, structures: ready })), 'field orders: warships outnumbered by ours still take the orders over');
}

// --- Playtest 7: Field Orders power, stalled harvester; the one-tap ATTACK marches together -----
{
  const btn = (id: string, over: Partial<HudStructureButton> = {}): HudStructureButton => ({
    id, name: id, description: '', cost: 500, available: true, footprint: '2x2', power: 0, defence: null,
    constructing: null, constructingCount: 0, owned: 0, permitted: true, heldBy: null, ...over,
  });
  const done = [
    btn('construction_yard', { owned: 1 }),
    btn('power_plant', { owned: 2, power: 100, name: 'Power Plant' }),
    btn('refinery', { owned: 2 }),
    btn('barracks', { owned: 1 }),
    btn('gun_turret', { owned: 1 }),
    btn('war_factory', { owned: 1 }),
    btn('radar', { owned: 1 }),
  ];
  const render = (structures: HudStructureButton[], over: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(FieldOrders, { harvesters: 2, structures, armyCount: 5, radar: 'online', enemyDirection: 'east', touch: false, onBuild: () => {}, ...over }));
  // Fix batch 2: a finished opening folds its ticked steps into one line (the panel covered the base).
  const complete = render(done);
  check(/Opening complete \(10 of 10 steps\)/.test(complete) && !/Build a Barracks/.test(complete), 'field orders: a finished opening folds into one line');
  check(/Build a Barracks/.test(render(done.filter((b) => b.id !== 'barracks'))), 'field orders: an open step keeps the full list');
  // The low-power alert carries its own BUILD (desktop list), like the yard and harvester alerts.
  const low = render(done, { lowPower: true, powerSpare: -5 });
  check(/Power low: build a Power Plant[\s\S]*Build<span class="sr-only"> Power Plant<\/span>/.test(low), 'field orders: Power low has a BUILD Power Plant button');
  // The next goal (Tech Center, -100) with too little spare power asks for a Power Plant first.
  const tech = btn('tech_center', { power: -100, name: 'Tech Center' });
  const short = render([...done, tech], { powerSpare: 30 });
  check(/Build a Power Plant first: a Tech Center uses 100 power and you have 30 spare/.test(short), 'field orders: the Tech Center goal asks for power first');
  check(/Build<span class="sr-only"> Power Plant<\/span>/.test(short), 'field orders: and its BUILD places a Power Plant');
  const enough = render([...done, tech], { powerSpare: 150 });
  check(!/Power Plant first/.test(enough) && /Build<span class="sr-only"> Build a Tech Center<\/span>/.test(enough), 'field orders: with spare power the Tech Center is built');
  // Playtest 9 re-run: income low, the expand goal comes first; with no refinery room near ore its BUILD
  // (which armed a ghost with nowhere to go) gives way to how to reach fresh ore.
  {
    const ref = btn('refinery', { owned: 1, power: -30, name: 'Ore Refinery' });
    const late = [...done.filter((b) => b.id !== 'refinery'), ref, tech];
    // Polish loop 62: one refinery with room by ore is the opening's own 'second Ore Refinery' step.
    const room = render(late, { powerSpare: 150, incomePerMin: 550, refineryRoom: true });
    check(/Build a second Ore Refinery<\/span><span class="sr-only"> \(next\)/.test(room) && /Build<span class="sr-only"> Build a second Ore Refinery/.test(room), 'field orders: one refinery with room by ore: the second-refinery step with BUILD');
    const none = render(late, { powerSpare: 150, incomePerMin: 550, refineryRoom: false, mcv: 'none' });
    check(/No fresh ore in reach of your base\. Train an MCV/.test(none) && !/Build<span class="sr-only"> Expand/.test(none), 'field orders: no refinery room: no BUILD, says to bring an MCV to fresh ore');
    const mcvOut = render(late, { powerSpare: 150, incomePerMin: 550, refineryRoom: false, mcv: 'field', onDeployMcv: () => {} });
    check(/Drive your MCV to a field with ore/.test(mcvOut) && />\s*Deploy MCV\s*</.test(mcvOut), 'field orders: no refinery room with an MCV out: drive it to ore, DEPLOY MCV offered');
  }
  // A stalled harvester keeps a warning up with Show / Sell.
  const stalled = render(done, { harvesters: 1, harvestersStalled: 1, onShowHarvester: () => {}, onSell: () => {} });
  check(/Harvester idle: no ore it can reach/.test(stalled) && />Show</.test(stalled) && /Sell<span class="sr-only"> a building in the way/.test(stalled), 'field orders: a stalled harvester warns with Show and Sell');
  check(!/Harvester idle/.test(render(done, { harvesters: 1, harvestersStalled: 0 })), 'field orders: no stall warning while harvesting');
  // Playtest 7 batch 2: next to the ATTACK button the order says what the button does.
  const oneTap = render(done, { onAttack: () => {}, attackArmyCount: 22 });
  check(/press Attack/.test(oneTap) && !/select your army \(Q\)/.test(oneTap), 'field orders: with ATTACK the text matches the one tap');
  check(/select your army \(Q\)/.test(render(done)), 'field orders: without ATTACK the manual steps stay');
  // Polish loop 41: the one-tap order (what every newcomer sees) still says how to win.
  check(/to win/.test(oneTap) && /to win/.test(render(done, { onAttack: () => {} })) && /to win/.test(attackOrderText('north', false, true, false, true)), 'field orders: the one-tap ATTACK order says how to win');
  {
    // Playtest 10 (phone): the collapsed strip clamps to two lines (~90 chars at 390 px); the win rule must fit in them.
    check(ATTACK_ORDER_SHORT_TEXT.length <= 40 && !/press/i.test(ATTACK_ORDER_SHORT_TEXT) && /to win/.test(ATTACK_ORDER_SHORT_TEXT), 'field orders: the one-tap order gives the win rule on one line and leaves its button to speak for itself');
    const t = attackOrderText('north-west', true, false, false, true);
    check(t.indexOf('to win') < t.indexOf('gathers first'), `field orders: the one-tap order gives the win rule before the gather note (${t})`);
    // The phone strip renders the short form while collapsed (render() is the desktop+phone markup).
    const line = (over: Record<string, unknown>) => render(done, { onAttack: () => {}, onTrain: () => {}, ...over }).split('aria-labelledby')[0];
    const ready = line({ attackArmyCount: 22 });
    check(ready.includes(ATTACK_ORDER_SHORT_TEXT) && (ready.match(/data-tone="go"/g) ?? []).length === 1 && />Attack</.test(ready), 'field orders: with an army ready the line gives the win rule and Attack alone is bright');
    // The sentence said 'Press Attack' while Train was the bright button.
    const early = line({ attackArmyCount: 5 });
    check(/Army 25% ready to attack/.test(early) && !early.includes(ATTACK_ORDER_SHORT_TEXT), 'field orders: with a small force the line says to build up first');
    // In a fight the orders do not talk of money and buildings.
    const base = line({ attackArmyCount: 22, fight: 'base', credits: 90000 });
    check(base.includes(BASE_FIGHT_TEXT) && !/>Build (?!gun_turret)/.test(base) && />Build gun_turret</.test(base), 'field orders: with the base under fire and nothing to train the line offers a turret, and no other building');
    const thin = line({ attackArmyCount: 22, fight: 'base', credits: 2000 });
    check(thin.includes(BASE_FIGHT_TEXT) && !/>Build /.test(thin), 'field orders: with the base under fire and no money to spare the line says so, with nothing to build');
    const ore = line({ attackArmyCount: 22, fight: 'harvester', defenders: 12, onDefend: () => {} });
    check(ore.includes(HARVESTER_FIGHT_TEXT) && />Defend \(12\)</.test(ore), 'field orders: a harvester under fire offers no defence');
    const lost = line({ attackArmyCount: 22, fight: 'army', engaged: 9, onRecall: () => {}, onPressOn: () => {} });
    check(lost.includes(engagedText(9)) && />Attack</.test(lost) && />Pull back</.test(lost), 'field orders: units in a fight that nobody leads are not asked for orders');
    const push = render(done.filter((b) => b.id !== 'radar'), { onAttack: () => {}, onTrain: () => {}, onRecall: () => {}, fight: 'army', attackUnderway: { live: 6, sent: 12, losing: true } }).split('aria-labelledby')[0];
    check(/Attacking east: 6 of 12 units in/.test(push) && />\s*Pull back\s*</.test(push) && !/Build a Radar/.test(push), 'field orders: a push that is being lost offers the way back even with a step still open');
  }
  check(missionText(false, 'north-east') === 'Objective: destroy every enemy building. Enemy HQ: north-east.', 'mission line: objective and enemy HQ direction');
  check(missionText(false, null) === 'Objective: destroy every enemy building.', 'mission line: no direction when unknown');
  check(missionText(false, 'south', ['south', 'east']) === 'Objective: destroy every enemy building. Enemy HQs: south, east.', 'mission line: several enemies list every HQ (playtest 9)');
  check(missionShortText(false, 'south') === 'Destroy every enemy building · HQ south', 'phone briefing: short objective with the HQ direction (polish loop 48)');
  check(missionText(true, 'south') === null && missionShortText(true, 'south', ['south', 'east']) === null, 'an operation whose goal is to survive is not told to destroy every building');
  check(missionShortText(false, 'near your base') === 'Destroy every enemy building', 'phone briefing: no direction when the HQ is near');
  check(missionShortText(false, 'south', ['south', 'east']) === 'Destroy every enemy building · HQs south, east', 'phone briefing: several HQs listed');
  {
    const seats = [
      { id: 'a', name: 'ALPHA-1', nationId: 'n-us', roles: 0, order: 0, kind: 'human' as const },
      { id: 'b', name: 'IRON-99', nationId: 'n-ir', roles: 0, order: 0, kind: 'human' as const },
      { id: 'c', name: 'WOLF-3', nationId: 'n-us', roles: 0, order: 1, kind: 'human' as const },
    ];
    check(regroupOfferCopy({ seats }, 'a', 'IRON-99').title === 'IRON-99 wants a rematch', 'regroup offer: an opponent offers a rematch (playtest 9)');
    check(!/squad/i.test(regroupOfferCopy({ seats }, 'a', 'IRON-99').body), 'regroup offer: an opponent is not "squad" (playtest 9)');
    check(regroupOfferCopy({ seats }, 'a', 'WOLF-3').body === 'Same squad, new room.', 'regroup offer: a squadmate regroups the squad');
  }
  check(!/destroyed/.test(remnantText('Iran', { units: 4, surrenderInS: 120, hasMcv: true })), 'remnant chip: a packed-up base (MCV) is not "destroyed" (playtest 9)');
  check(remnantText('Iran', { units: 1, surrenderInS: 30, hasMcv: false }) === 'Iran: base destroyed · surrenders in 30s (1 unit on map)', 'remnant chip: no MCV left');
  // Polish loop 63: the chips' live text carries no ticking number (it was announced every second).
  for (const name of [null, 'Iran'])
    for (const hasMcv of [true, false]) check(!/\d/.test(remnantLiveText(name, { hasMcv })), `remnant chip: live text has no countdown (${name}, MCV ${hasMcv})`);
  {
    // Playtest 9: after a reload's catch-up the chip showed the whole replayed spend as a fresh loss.
    let t = trackFunds({ prev: 10000, quiet: false, chip: null }, 10000, true);
    t = trackFunds(t, 8200, true);
    check(t.chip === null, 'funds chip: none during catch-up');
    t = trackFunds(t, 6700, false);
    check(t.chip === null && t.prev === 6700, 'funds chip: none for the replay landing after catch-up (playtest 9)');
    t = trackFunds(t, 6200, false);
    check(t.chip?.delta === -500, 'funds chip: a change after catch-up shows');
    t = trackFunds(t, 6100, false);
    check(t.chip?.delta === -600, 'funds chip: one-sign changes add up');
    check(trackFunds(t, 6100, false) === t, 'funds chip: no change keeps the state');
  }
  check(missionText(false, 'south', ['south']) === 'Objective: destroy every enemy building. Enemy HQ: south.', 'mission line: one direction stays singular');
  // The whole army gone after the opening (a ticked army step, so not testable in one static render):
  // FieldOrders shows REBUILD_ARMY_TEXT with a Train button; the controller says the force was lost.
  check(REBUILD_ARMY_TEXT.length > 0, 'field orders: a rebuild order exists');
  check(/destroyed/.test(attackWipedText()), 'attack force wiped: a notice says so');
  // Phones: the order starts as one line (the final order was 7 lines tall by default).
  const phone = render(done, { touch: true, onAttack: () => {} });
  check(/aria-expanded="false"/.test(phone) && !/Next goal:/.test(phone.split('aria-labelledby')[0]), 'field orders: phone order starts collapsed');
}
{
  // Polish loop 41: the go-in leg goes in speed bands, slowest first, so the army arrives together.
  const S = 256;
  const dist = 16 * S;
  const bands = goInBands([{ id: 3, speed: 45 }, { id: 1, speed: 15 }, { id: 2, speed: 29 }, { id: 4, speed: 15 }, { id: 5, speed: 29 }], dist);
  check(bands.length === 3 && bands[0].delayTicks === 0 && bands[0].ids.join() === '1,4', 'go-in: the slowest units go first');
  const arrive = (speed: number, delay: number) => delay + dist / speed;
  check(bands[1].ids.join() === '2,5' && Math.abs(arrive(29, bands[1].delayTicks) - arrive(15, 0)) <= 1, 'go-in: tanks wait so they arrive with the infantry');
  check(bands[2].ids.join() === '3' && Math.abs(arrive(45, bands[2].delayTicks) - arrive(15, 0)) <= 1, 'go-in: the buggy waits longest');
  check(goInBands([{ id: 1, speed: 29 }, { id: 2, speed: 30 }], dist).length === 1, 'go-in: near-equal speeds go together');
  check(goInBands([], dist).length === 0, 'go-in: no units, no bands');
  // The follow camera watches the front, not the empty middle.
  const f = followFocus([{ x: 60, y: 10, firing: false }, { x: 61, y: 11, firing: false }, { x: 20, y: 10, firing: false }, { x: 22, y: 10, firing: false }], { x: 70, y: 10 }, 8);
  check(!!f && f.x > 59 && f.x < 62, `follow: centres on the lead group (${JSON.stringify(f)})`);
  // Loop 100: two riflemen ahead of eleven tanks are not the army.
  const body = [...Array(11).keys()].map((i) => ({ x: 20 + (i % 4), y: 10 + Math.floor(i / 4), firing: false }));
  const mass = followFocus([{ x: 50, y: 10, firing: false }, { x: 51, y: 10, firing: false }, ...body], { x: 70, y: 10 }, 8);
  check(!!mass && mass.x < 26, `follow: two stragglers in front take the camera from the army (${JSON.stringify(mass)})`);
  const fire = followFocus([{ x: 60, y: 10, firing: false }, { x: 20, y: 10, firing: true }], { x: 70, y: 10 }, 8);
  check(!!fire && fire.x === 20, 'follow: a fight comes first');
}

// --- Playtest 8: the final order reads the live army (dead units do not count; starting units do) ---
{
  const btn = (id: string, over: Partial<HudStructureButton> = {}): HudStructureButton => ({
    id, name: id, description: '', cost: 500, available: true, footprint: '2x2', power: 0, defence: null,
    constructing: null, constructingCount: 0, owned: 0, permitted: true, heldBy: null, ...over,
  });
  const tank: HudUnitButton = {
    id: 'light_tank', name: 'Light Tank', description: '', matchup: 'x', warhead: 'cannon', harvester: false, cost: 600, available: true, producerId: null, exclusive: false,
    queued: 0, progress: null, waitingForFunds: false, repeat: false, permitted: true, heldBy: null, cancellable: 0,
  };
  const done = [
    btn('construction_yard', { owned: 1 }),
    btn('power_plant', { owned: 2, power: 100 }),
    btn('refinery', { owned: 2 }),
    btn('barracks', { owned: 1 }),
    btn('gun_turret', { owned: 1 }),
    btn('war_factory', { owned: 1 }),
    btn('radar', { owned: 1 }),
  ];
  const render = (over: Record<string, unknown>) =>
    renderToStaticMarkup(
      createElement(FieldOrders, { harvesters: 2, structures: done, armyCount: 5, radar: 'online', enemyDirection: 'east', touch: false, onBuild: () => {}, onTrain: () => {}, onAttack: () => {}, units: [tank], factoryUnits: [tank], ...over }),
    );
  const wiped = render({ attackArmyCount: 0 });
  check(wiped.includes(REBUILD_ARMY_TEXT) && /Train 5 Light Tanks/.test(wiped) && !/>Attack</.test(wiped), 'field orders: no live army shows the rebuild order with Train');
  const seven = render({ attackArmyCount: 7 });
  check(/>Attack early</.test(seven) && /Army \d+% ready to attack: train more/.test(seven) && /Train 5 Light Tanks/.test(seven), 'field orders: 7 live units show the amber Attack early with Train 5 (at most 5 a tap), and how many more it takes');
  const twelve = render({ attackArmyCount: 22 });
  check(/>Attack</.test(twelve) && !/Attack early/.test(twelve), 'field orders: strength 20+ shows the plain Attack');
  // An operation's own goal takes the attack order's place.
  const status = (goal: OperationGoal, count: number) => ({ goal: matchObjective(goal, 'p1'), ticks: 0, count, met: false });
  const operation = (goal: OperationGoal, count: number) => render({ attackArmyCount: 22, goalOrder: goalOrder(status(goal, count)), winText: goalWinText(status(goal, count)) });
  const survive = operation({ kind: 'survive', minutes: 15 }, 0);
  check(/Keep your army home and hold out: 15:00 to go/.test(survive) && !/>Attack</.test(survive), 'field orders: a goal of surviving does not send the army away');
  const checkpoints: OperationGoal = { kind: 'hold', structureId: 'border_checkpoint', count: 2, minutes: 4 };
  check(/Take and hold 2 Border Checkpoints/.test(operation(checkpoints, 1)) && /Guard 2 Border Checkpoints: 4:00 to go/.test(operation(checkpoints, 2)), 'field orders: a goal of holding says take, then guard');
  const few = render({ attackArmyCount: 7, goalOrder: goalOrder(status(checkpoints, 0)) });
  check(/Army \d+% ready to take 2 Border Checkpoints: train more/.test(few) && /Train 5 Light Tanks/.test(few) && !/>Attack/.test(few), 'field orders: too few to take the goal train first');
  const fewGuards = render({ attackArmyCount: 7, goalOrder: goalOrder(status(checkpoints, 2)) });
  check(/Guard 2 Border Checkpoints/.test(fewGuards) && /Train 5 Light Tanks/.test(fewGuards), 'field orders: too few to guard the goal still train');
  const raided = (defenders: number) => render({ attackArmyCount: 22, fight: 'base', defenders, onDefend: () => {} }).split('aria-labelledby')[0];
  check(/Defend \(9\)/.test(raided(9)) && !/Defend/.test(raided(0)), 'field orders: a base under fire calls home the units that are away, and asks for nobody when all are there');
  const yards = operation({ kind: 'destroy', role: 'construction' }, 2);
  check(/>Attack</.test(yards) && /Destroy every rival Construction Yard to win/.test(yards) && !/enemy building/.test(yards), 'field orders: a goal of destroying Construction Yards says so');
  // Playtest 12: 29 Riflemen and 4 Light Tanks (33 units) read as ready and died to one repaired Gun
  // Turret on Recruit. The ready check measures strength (a Light Tank 1.4, a Rifleman 0.1).
  {
    const lt = { ...tank, cost: 700, strength: unitStrength(700, false) };
    const rifle = unitStrength(100, true);
    const strength = 29 * rifle + 4 * lt.strength;
    check(Math.abs(strength - 8.5) < 1e-9 && shownStrength(9.9999) === 9 && shownStrength(10) === 10, `strength: 29 Riflemen + 4 Light Tanks is 8.5 (${strength})`);
    const infantry = render({ attackArmyCount: 33, attackArmyStrength: strength, attackArmyInfantry: 29, enemyDefences: 1, units: [lt], factoryUnits: [lt] });
    check(/>Attack early</.test(infantry) && /Mostly infantry: turrets/.test(infantry) && /Army \d+% ready to attack: train more/.test(infantry) && /Train 5 Light Tanks/.test(infantry), 'field orders: 33 mostly-infantry units are not ready: amber Attack early, why, and Train 5 Light Tanks');
    // Loop 276: 'Train 5 Javelin and Stinger Troopers' filled a phone's line; the card says large what it is.
    const native = { ...lt, name: 'M2A4 Bradley', own: { role: 'Light armour' } as HudUnitButton['own'] };
    const own = render({ attackArmyCount: 33, attackArmyStrength: strength, attackArmyInfantry: 29, enemyDefences: 1, units: [native], factoryUnits: [native] });
    check(/Train 5 light armour/.test(own) && /title="Train 5 M2A4 Bradleys/.test(own), 'field orders: with weapons of its own an order says the kind, and the real name when pointed at');
    const armour = render({ attackArmyCount: 21, attackArmyStrength: 6 * rifle + 15 * lt.strength, attackArmyInfantry: 6, enemyDefences: 1, units: [lt], factoryUnits: [lt] });
    check(/>Attack</.test(armour) && !/Attack early/.test(armour), 'field orders: 15 Light Tanks and 6 Riflemen (strength 21.6) show the plain Attack');
    // Playtest 13: 10 Light Tanks + 6 Riflemen (strength 14.6) read as ready (14) and were wiped by
    // Recruit; with 16 units the not-ready line blamed infantry though most of the force was tanks.
    const light = render({ attackArmyCount: 21, attackArmyStrength: 10 * rifle + 11 * lt.strength, attackArmyInfantry: 10, enemyDefences: 1, units: [lt], factoryUnits: [lt] });
    check(/>Attack early</.test(light) && /Too light: light vehicles/.test(light) && /Army \d+% ready to attack: train more/.test(light) && !/Mostly infantry/.test(light), 'field orders: 11 Light Tanks + 10 Riflemen are not ready, and the line says too light, not mostly infantry');
    check(attackReadyUnits(null) > 10 * lt.strength + 6 * rifle && attackReadyUnits(1) > 10 * lt.strength + 6 * rifle, 'attack size: the wiped 10 Light Tanks + 6 Riflemen push is below the ready bar, scouted or not');
    check(strengthTrainCount(10, 8.5, 0, 1.4) === 2 && strengthTrainCount(10, 8.5, 1.4, 1.4) === 1 && strengthTrainCount(10, 8.5, 2.8, 1.4) === 0 && strengthTrainCount(30, 0, 0, 1.4) === 5, 'strength train count: what is missing, counting the queue, at most 5');
    // Playtest 12 (wording): 'gather 10+ before you push' right after a 13-unit push was wiped.
    const rockets: AttackKiller[] = [{ name: 'Rocket Trooper', count: 9, kind: 'unit', cls: 'none' }];
    const after13 = attackCounterText(rockets[0], null, null, 13);
    check(!/10\+/.test(after13) && /once Field orders say to attack/.test(after13) && /10\+/.test(attackCounterText(rockets[0], null, null, 4)), `wipe counter: a push bigger than 10 is not told to gather 10+ (${after13})`);
  }
  // Playtest 13: 'ATTACK (12/14)' then 'Attack with only 11? Click again': the confirm counts what is still missing, as the line does.
  {
    const lt = { ...tank, cost: 700, strength: unitStrength(700, false) };
    const short = render({ attackArmyCount: 11, attackArmyStrength: 12.3, units: [lt], factoryUnits: [lt] });
    check(/Army \d+% ready to attack: train more/.test(short) && !/strength|\d\/\d/i.test(short.replace(/<[^>]*>/g, ' ')), 'field orders: strength 12.3 of 20 reads as a share, and no figure of strength is shown');
  }
  // Phones: the small-force Train shortcut sits beside the amber ATTACK, on its own row.
  const phone = render({ attackArmyCount: 5, touch: true }).split('aria-labelledby')[0];
  check(/Train 5 Light Tanks/.test(phone) && !/Attack early/.test(phone) && (phone.match(/data-tone="go"/g) ?? []).length === 1, 'field orders: a phone with a small force shows one button, Train, until the line is opened');
  const dock = render({ attackArmyCount: 5, dock: true }).split('aria-labelledby')[0];
  check(/Train 5 Light Tanks/.test(dock) && /Attack early/.test(dock), 'field orders: the wide line has both Train and the amber Attack early');
  // Playtest 8: the spare starting MCV is suggested once the opening is done (not when there is none).
  const spare = render({ attackArmyCount: 20, mcv: 'field', onDeployMcv: () => {} });
  check(spare.includes('Deploy your spare MCV') && />Deploy MCV</.test(spare), 'field orders: a spare MCV on the field is suggested with Deploy MCV');
  check(!render({ attackArmyCount: 20, mcv: 'none', onDeployMcv: () => {} }).includes('spare MCV'), 'field orders: no spare-MCV line without an MCV');
  {
    const queuedTank = { ...tank, queued: 5 };
    const more = render({ attackArmyCount: 14, units: [queuedTank], factoryUnits: [queuedTank] });
    check(/>Train 1 more Light Tank</.test(more), `field orders: after Train 5 the rest reads 'Train 1 more' (playtest 12: 'Train 1 Light Tank' looked like the tap had queued one)`);
  }
  check(!render({ attackArmyCount: 20, mcv: 'field', mcvDeploying: true, onDeployMcv: () => {} }).includes('spare MCV'), 'field orders: the spare-MCV row goes once DEPLOY MCV sent it (playtest 12)');
  // Loop 276 (phone): the order's words are never clamped; the line asks for the room they need, so its buttons go below.
  const phoneLine = render({ attackArmyCount: 20, touch: true }).split('aria-labelledby')[0];
  check(!/line-clamp|truncate/.test(phoneLine) && /<button[^>]*style="min-width:min\(\d+px, calc\(100% - \d+px\)\)"/.test(phoneLine), 'field orders (phone): no word of the order is clamped, and the line asks for the room it needs');
}

// --- Polish 38: the play page's reconnect copy follows the resume window (grace + parked hold) ---
{
  const src = readFileSync(join(__dirname, '..', '..', 'PlayClient.tsx'), 'utf8');
  check(!/15[- ]second/.test(src), 'play page: no fixed 15-second reconnect window in the copy');
  check(/DISCONNECT_GRACE_MS \+ PARKED_HOLD_MS/.test(src), 'play page: the resume window comes from the shared constants');
}

// --- Playtest 8 (batch 4): source-level guards for UI fixes without a DOM harness ---------------------
{
  const app = join(__dirname, '..', '..', '..', '..');
  const read = (...p: string[]) => readFileSync(join(app, ...p), 'utf8');
  const comms = read('play', '[matchId]', 'CommsStrip.tsx');
  check(/relay\.chatRoom\(\) < 1\) return false/.test(comms) && /else setHeld\(true\)/.test(comms), 'match chat: a line over the chat limit is held in the input, not sent and dropped');
  const ctrlSrc = read('play', '[matchId]', 'game', 'controller.ts');
  check(/chatRoom\(\) < allies\.length\) return 'limited'/.test(ctrlSrc), 'ally chat: held back when the limit has no room for every ally copy');
  check(/artLoading: !this\.artReady/.test(ctrlSrc) && /lastFrameArtPending\(\)/.test(ctrlSrc), 'match: the HUD knows when the first frames still lack art');
  check(/hud\.artLoading && !hud\.catchUp/.test(read('play', '[matchId]', 'GameCanvas.tsx')), 'match: a cover stays up while the base and units art loads');
  check(/dismissToastKey\('sound-toggle'\)/.test(read('audio', 'AudioSettingsButton.tsx')), 'speaker: opening the mixer drops the Sound on hint toast');
  const ge = read('global-error.tsx');
  check(/handleMuteKey/.test(ge) && /toggleMasterMute/.test(ge) && !/rgba\(244,63,94/.test(ge), 'global-error: keeps M and a sound button, hub-card styling');
  check(/handleMuteKey\(e\)/.test(read('audio', 'AudioBinder.tsx')), 'AudioBinder and global-error share one M handler');
  const hub = read('playhub', 'PlayHub.tsx');
  check(/id="playhub-offline"/.test(hub) && (hub.match(/onUnavailable=\{showOfflineNotice\}/g) ?? []).length === 2, 'play hub: one offline notice; Join / Create room point at it');
  const sk = read('(hub)', 'skirmish', 'SkirmishClient.tsx');
  const guard = sk.indexOf('if (seedKey() !== seededFrom.current) return;');
  check(guard > 0 && guard < sk.indexOf('window.history.replaceState('), 'skirmish: a nation picked on Home is not overwritten by the old URL when the kept-alive page is shown again');
  const proxy = readFileSync(join(app, '..', 'proxy.ts'), 'utf8');
  check(/decodeURIComponent/.test(proxy) && /\/join\/broken-link/.test(proxy) && /matcher: '\/\(\(\?!_next/.test(proxy), 'invite: a malformed /join/ URL goes to the branded broken-link card');
}

// Polish loop 44: the Attack hover grades the matchup with the sim's own tables.
{
  check(attackEffect([{ warhead: 'small_arms' }], 'heavy', 25) === 'weak', 'matchup: rifles vs a 25-armour tank read weak');
  check(attackEffect([{ warhead: 'ap_rocket' }], 'heavy', 25) === 'strong', 'matchup: rockets vs a tank read strong');
  check(attackEffect([{ warhead: 'small_arms' }], 'none', 0) === 'strong', 'matchup: rifles vs infantry read strong');
  check(attackEffect([{ warhead: 'cannon' }], 'heavy', 25) === 'ok', 'matchup: a tank gun vs a tank reads plain Attack');
  check(attackEffect([{ warhead: 'small_arms' }, { warhead: 'ap_rocket' }], 'heavy', 25) === 'ok', 'matchup: a mixed group averages');
  check(attackEffect([], 'heavy', 0) === null, 'matchup: no armed unit, no grade');
  const weak = orderHoverLabel({ kind: 'attack', id: 1, tile: null, effect: 'weak' });
  const plain = orderHoverLabel({ kind: 'attack', id: 1, tile: null, effect: 'ok' });
  check(weak.text === 'Attack · weak' && weak.color !== plain.color && plain.text === 'Attack', `matchup: hover labels (${weak.text} / ${plain.text})`);
  check(orderHoverLabel({ kind: 'attack', id: 1, tile: null, effect: 'strong' }).text === 'Attack · strong', 'matchup: strong label');
  // Weapon fx outlive the 2-tick probe (33-50 ms at 150-200%): every warhead lasts 140+ ms of wall clock.
  for (const w of ['small_arms', 'ap_rocket', 'cannon', 'he_shell'] as const) check(shotFxLifetime({ warhead: w }) >= 140, `shot fx: ${w} lasts ${shotFxLifetime({ warhead: w })} ms`);
  check(shotFxLifetime({ warhead: 'he_shell' }, true) < shotFxLifetime({ warhead: 'he_shell' }), 'shot fx: reduced motion drops the shell flight');
  // Invite, briefing and match pages stay out of search results.
  const appDir = join(__dirname, '..', '..', '..', '..');
  const read = (...p: string[]) => readFileSync(join(appDir, ...p), 'utf8');
  const r = robots();
  const rule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
  const dis = ([] as string[]).concat(rule.disallow ?? []);
  check(['/play/', '/lobby'].every((d) => dis.includes(d)), `robots: disallows ${dis.join(', ')}`);
  // Chats read an invitation for its preview; that it is not listed is said by the page, which a crawler must be let in to read.
  check(!dis.includes('/join/') && /robots: \{ index: false/.test(read('join', '[code]', 'page.tsx')), 'robots: invitations can be previewed, and ask not to be listed');
  check(sitemap().every((e) => !/\/(join|lobby)|\/play\//.test(new URL(e.url).pathname)), 'sitemap: no room pages');
  for (const page of [['join', '[code]', 'page.tsx'], ['play', '[matchId]', 'page.tsx'], ['lobby', 'page.tsx']]) {
    check(/robots: \{ index: false, follow: false \}/.test(read(...page)), `noindex: ${page.join('/')}`);
  }
}

// --- Playtest 9: Field Orders: a lost prerequisite gets BUILD, surplus funds get spent, turret advice ---
{
  const btn = (id: string, over: Partial<HudStructureButton> = {}): HudStructureButton => ({
    id, name: id, description: '', cost: 500, available: true, footprint: '2x2', power: 0, defence: null,
    constructing: null, constructingCount: 0, owned: 0, permitted: true, heldBy: null, ...over,
  });
  const tank: HudUnitButton = {
    id: 'light_tank', name: 'Light Tank', description: '', matchup: 'x', warhead: 'cannon', harvester: false, cost: 600, available: true, producerId: 7,
    exclusive: false, queued: 0, progress: null, waitingForFunds: false, repeat: false, permitted: true, heldBy: null, cancellable: 0,
  };
  const done = [
    btn('construction_yard', { owned: 1 }),
    btn('power_plant', { owned: 2, power: 100, name: 'Power Plant' }),
    btn('refinery', { owned: 2, name: 'Ore Refinery' }),
    btn('barracks', { owned: 1 }),
    btn('gun_turret', { owned: 1 }),
    btn('war_factory', { owned: 1, name: 'War Factory' }),
  ];
  const render = (structures: HudStructureButton[], over: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(FieldOrders, { harvesters: 2, structures, armyCount: 5, radar: 'online', enemyDirection: 'east', touch: false, onBuild: () => {}, onTrain: () => {}, onAttack: () => {}, powerSpare: 200, ...over }));
  // The Radar Dome was razed after its step was ticked: the Tech Center goal offers BUILD Radar Dome.
  // (One static render has a fresh ticked set: radar 'online' stands in for the step ticked earlier.)
  const noRadar = render([...done, btn('radar', { name: 'Radar Dome' }), btn('tech_center', { name: 'Tech Center', available: false, reason: 'Requires Radar Dome' })]);
  check(/Build a Radar Dome first: the Tech Center needs one/.test(noRadar), 'field orders: a razed Radar Dome is named as the Tech Center goal\'s first build');
  check(/Build<span class="sr-only"> Radar Dome<\/span>/.test(noRadar), 'field orders: and it has a BUILD Radar Dome button');
  // A big bank once the army is under way: a second War Factory, then tanks.
  const withRadar = [...done, btn('radar', { owned: 1, name: 'Radar Dome' })];
  const rich = render(withRadar, { credits: 23000, factoryUnits: [tank], units: [tank] });
  check(/Funds piling up \(\$23,000\)/.test(rich) && /Build<span class="sr-only"> War Factory<\/span>/.test(rich), 'field orders: surplus funds suggest a second War Factory');
  // Playtest 11: with too little spare power the surplus row asks for the Power Plant first, not a War Factory that drives power LOW.
  const tight = render(withRadar.map((b) => (b.id === 'war_factory' ? { ...b, power: -30 } : b)), { credits: 23000, factoryUnits: [tank], units: [tank], powerSpare: 20 });
  check(/Funds piling up/.test(tight) && /Build<span class="sr-only"> Power Plant<\/span>/.test(tight) && !/Build<span class="sr-only"> War Factory<\/span>/.test(tight) && /uses 30 power and you have 20 spare/.test(tight), 'field orders: the surplus second War Factory waits for a Power Plant when power is short');
  const roomy = render(withRadar.map((b) => (b.id === 'war_factory' ? { ...b, power: -30 } : b)), { credits: 23000, factoryUnits: [tank], units: [tank], powerSpare: 40 });
  check(/Build<span class="sr-only"> War Factory<\/span>/.test(roomy), 'field orders: with power to spare the surplus still offers the second War Factory');
  const rich2 = render(withRadar.map((b) => (b.id === 'war_factory' ? { ...b, owned: 2 } : b)), { credits: 23000, factoryUnits: [tank], units: [tank] });
  check(/Train 5 Light Tanks/.test(rich2), 'field orders: with two factories the surplus trains tanks');
  check(!/Funds piling up/.test(render(withRadar, { credits: 1500, factoryUnits: [tank] })), 'field orders: no surplus nudge with a small bank');
  // Polish loop 46: the surplus Train tops the queue up to 5; it never piles 5 more per tap.
  const twoWf = withRadar.map((b) => (b.id === 'war_factory' ? { ...b, owned: 2 } : b));
  const big = (queued: number, over: Record<string, unknown> = {}) => {
    const t = { ...tank, queued };
    return render(twoWf, { credits: 23000, armyCount: 20, factoryUnits: [t], units: [t], ...over });
  };
  // Polish loop 61: 5 per War Factory (two factories: 10), so the second factory gets a batch too.
  check(/Train 10 Light Tanks/.test(big(0)), 'field orders: surplus trains 5 per War Factory with an empty queue (2 factories: 10)');
  check(/Train 7 Light Tanks/.test(big(3)) && !/Train 10/.test(big(3)), 'field orders: surplus tops the queues up to 5 each (3 queued -> Train 7)');
  check(/Train 5 Light Tanks/.test(big(5)) && !/disabled/.test(big(5)), 'polish loop 61: 5 queued with two War Factories leaves the surplus Train enabled');
  const full = big(10);
  check(/10 queued/.test(full) && /disabled/.test(full) && !/Train \d/.test(full), 'field orders: 5 queued per factory disables the surplus Train');
  const oneWf = (queued: number) => render(withRadar.map((b) => (b.id === 'war_factory' ? { ...b, constructingCount: 1 } : b)), { credits: 23000, armyCount: 20, factoryUnits: [{ ...tank, queued }], units: [{ ...tank, queued }] });
  check(/Train 2 Light Tanks/.test(oneWf(3)) && /5 queued/.test(oneWf(5)) && /disabled/.test(oneWf(5)), 'field orders: one War Factory still tops up to 5');
  // Playtest 11: the surplus button keeps one label while the queue moves (the rows below jumped).
  check([0, 3, 10].every((q) => />Train Light Tanks<\/button>/.test(big(q))), 'field orders: the surplus Train label stays the same as the queue fills');
  // Polish loop 61: 'Funds piling up ($21,000): spend them' beside a greyed-out Train was a dead end.
  // With Repeat available, two War Factories (or a full queue) get 'Keep training' (Repeat) instead.
  const keep = (queued: number, over: Record<string, unknown> = {}, wf = twoWf, repeat = false) => {
    const t = { ...tank, queued, repeat };
    return render(wf, { credits: 15000, armyCount: 20, factoryUnits: [t], units: [t], onToggleRepeat: () => {}, ...over });
  };
  const keep5 = keep(5);
  check(/Funds piling up \(\$15,000\)/.test(keep5) && />Keep training Light Tanks<\/button>/.test(keep5) && !/<button[^>]*disabled[^>]*>Keep training/.test(keep5), 'polish loop 61: two factories, $15k and 5 queued: an enabled Keep training (Repeat) button');
  check(keep5.includes(REPEAT_WHY), 'polish loop 61: Keep training says what Repeat does');
  const oneFull = keep(5, {}, withRadar.map((b) => (b.id === 'war_factory' ? { ...b, constructingCount: 1 } : b)));
  check(/>Keep training Light Tanks<\/button>/.test(oneFull) && !/>Train Light Tanks<\/button>/.test(oneFull), 'polish loop 61: one factory with a full queue offers Keep training, not a greyed-out Train');
  check(/>Train Light Tanks<\/button>/.test(keep(0, { credits: 5000 }, withRadar.map((b) => (b.id === 'war_factory' ? { ...b, constructingCount: 1 } : b)))), 'polish loop 61: one factory with room still offers the Train batch');
  const repeating = keep(10, { credits: 10000 }, twoWf, true);
  check(/Repeat on/.test(repeating) && !/>Keep training/.test(repeating), 'polish loop 61: with Repeat already on, the surplus row says so');
  const overflow = keep(10, { credits: 20000 }, twoWf, true);
  check(/Build<span class="sr-only"> War Factory<\/span>/.test(overflow) && /A third War Factory/.test(overflow), 'polish loop 61: Repeat on in two factories and still twice the surplus: a third War Factory');
  // During an ATTACK the keep-training row falls back to Repeat the same way.
  const attacking = keep(10, { attackUnderway: { live: 8, sent: 10, losing: false }, attackArmyCount: 8 });
  check(/>Keep training Light Tanks<\/button>/.test(attacking), 'polish loop 61: during an ATTACK with full queues, Keep training (Repeat) is offered');
  // The controller hands a batch out one unit at a time to the shortest queue (spreadQueue).
  check(JSON.stringify(spreadQueue([{ queued: 5, room: 0 }, { queued: 0, room: 5 }], 5, 5)) === '[0,5]', 'spread: a full factory gets none, the idle one gets the batch');
  check(JSON.stringify(spreadQueue([{ queued: 1, room: 4 }, { queued: 0, room: 5 }], 7, 5)) === '[3,4]', 'spread: shortest queue first, then evenly');
  check(JSON.stringify(spreadQueue([{ queued: 3, room: 2 }, { queued: 4, room: 1 }], 10, 5)) === '[2,1]', 'spread: never past a queue\'s room');
  // Playtest 11: a big bank buys the strongest main-line tank once it is unlocked, not Light Tanks.
  const heavy: HudUnitButton = { ...tank, id: 'heavy_tank', name: 'Heavy Tank', cost: 1200 };
  const richHeavy = render(twoWf, { credits: 23000, armyCount: 20, factoryUnits: [tank, heavy], units: [tank, heavy] });
  check(/>Train Heavy Tanks<\/button>/.test(richHeavy), 'field orders: the surplus trains Heavy Tanks once they are unlocked');
  // Playtest 11: ATTACK is sized by the enemy defences seen (7 Gun Turrets wiped an 18-unit push).
  check(attackReadyUnits(0) === 20 && attackReadyUnits(2) === 20 && attackReadyUnits(7) === 30 && attackReadyUnits(30) === 32, 'attack size: 2 more per known defence past two, at most 32');
  const walled = render(twoWf, { credits: 23000, armyCount: 12, attackArmyCount: 12, enemyDefences: 7, factoryUnits: [tank, heavy], units: [tank, heavy], onAttack: () => {} });
  check(/>Attack early</.test(walled) && /7 defences/.test(walled), 'field orders: 12 units against 7 known defences is a small force');
  // Playtest 13 (phone): a small force with the capped Train full ('Training… 5 queued') banked $96k:
  // the surplus row still offers a War Factory, or Keep training (Repeat) once there are two.
  {
    const qt = { ...tank, queued: 5, strength: 1.4 };
    const smallRich = (wf: HudStructureButton[], touch: boolean) =>
      render(wf, { credits: 34000, armyCount: 7, attackArmyCount: 7, attackArmyStrength: 7, factoryUnits: [qt], units: [qt], onToggleRepeat: () => {}, touch });
    const one = smallRich(withRadar, false);
    check(/>Attack early</.test(one) && /Funds piling up \(\$34,000\)/.test(one) && /Build<span class="sr-only"> War Factory<\/span>/.test(one), 'field orders: small force with $34k: the surplus row offers a second War Factory');
    const two = smallRich(twoWf, false).split('aria-labelledby')[1];
    check(/>Keep training Light Tanks<\/button>/.test(two) && (two.match(/>Train \d/g) ?? []).length <= 1, 'field orders: small force, two factories, $34k: Keep training (Repeat), no second Train');
    const phoneOne = smallRich(withRadar, true).split('aria-labelledby')[0];
    const phoneTwo = smallRich(twoWf, true).split('aria-labelledby')[0];
    check(/>Build War Factory<\/button>/.test(phoneOne) && />Keep training Light Tanks<\/button>/.test(phoneTwo), 'field orders: phone small-force row carries the surplus War Factory / Keep training');
  }
  // Polish loop 58: an unscouted base is not a base with no defences (Attack 10/10 went green unseen).
  check(attackReadyUnits(null) === 24, 'attack size: an unscouted enemy base asks for 24');
  // Review 1: 20 against a Regular base cost the whole army in 58 of 60 battles.
  check(attackReadyUnits(1, 0, 0, 'medium') >= 30 && attackReadyUnits(1, 0, 0, 'normal') > attackReadyUnits(1, 0, 0, 'medium') && attackReadyUnits(1, 0, 0, 'easy') === 20, 'attack size: it does not grow with the level of the enemy');
  // Review 2: an army that never reached the asked strength stood at home until its base fell.
  check(enemyWornBy(0, 0, 9) === 0 && enemyWornBy(0, 0, 11) > 0 && enemyWornBy(0, 0, 40) === enemyWornBy(0, 0, 13) && attackReadyUnits(1, 0, 0, 'medium', enemyWornBy(0, 0, 13)) <= 30, 'attack size: it does not fall with time, or falls without end');
  check(attackReadyUnits(1, 0, 0, 'medium', enemyWornBy(20, 0)) <= Math.max(20, attackReadyUnits(1, 0, 0, 'medium') - 20), 'attack size: a beaten wave of strength 20 opens no counter-attack');
  check(attackReadyUnits(1, 0, 0, 'medium', 12) < attackReadyUnits(1, 0, 0, 'medium') && attackReadyUnits(1, 0, 0, 'medium', 99) === 20, 'attack size: a beaten enemy asks for as much as a fresh one, or for less than Recruit');
  // Review 1: the American airfield was asked for only once the army was complete, and the money for it was spent on tanks before.
  {
    const heli = { unitId: 'attack_helicopter', structureId: 'airfield', plan: 'Build an Airfield early.', why: 'Lead with helicopters.' };
    const field = btn('airfield', { name: 'Airfield', cost: 2000, available: false, reason: 'Insufficient funds' });
    const at = (over: Partial<Parameters<typeof FieldOrders>[0]>, site = field) => render([...done, site], { units: [tank], factoryUnits: [tank], credits: 900, enemyLevel: 'medium', enemyDefences: 1, leadUnit: heli, attackArmyCount: 22, dock: true, onAttack: () => {}, onTrain: () => {}, ...over });
    check(at({}).includes(savingText('Airfield', 2000, 900)) && !/data-tone[^>]*>\s*Train /.test(at({})), 'field orders: the money for the airfield goes into the next tank');
    check(/data-tone="go"[^>]*>Build[^/]*Airfield/.test(at({ credits: 2400 }, { ...field, available: true, reason: undefined })), 'field orders: with the money there the airfield is not built');
    check(!/Save for/.test(at({ leadUnit: null })) && !/Save for/.test(at({ attackArmyCount: 6 })) && !/Save for/.test(at({ fight: 'army' })), 'field orders: money is saved for an airfield by whoever does not need one, or by an army too small or in a fight');
  }
  // Playtest 12: after an 18-unit push was wiped, the orders asked for 'Attack (8/10)' again.
  check(attackReadyUnits(0, 18) === 23 && attackReadyUnits(7, 13) === 30 && attackReadyUnits(0, 60) === 40, 'attack size: more than the biggest wiped push (capped at 40)');
  // Polish loop 67: 12 Light Tanks (strength 16.8) read 'Attack (16/20)' with a 30-strength enemy army on screen.
  check(attackReadyUnits(0, 0, 30) === 38 && attackReadyUnits(0, 0, 8) === 20 && attackReadyUnits(0, 0, 20) === 25 && attackReadyUnits(6, 0, 20) === 33 && attackReadyUnits(0, 0, 60) === 40, 'attack size: a quarter more than the enemy army seen, its defences on top (capped at 40)');
  check(attackReadyUnits(0, 0, 30) > 16, 'attack size: 16 strength against 30 seen enemy strength is not ready');
  {
    const armySeen = render(twoWf, { credits: 23000, armyCount: 12, attackArmyCount: 12, attackArmyStrength: 16.8, enemyDefences: 0, enemyArmySeen: 30, factoryUnits: [tank, heavy], units: [tank, heavy], onAttack: () => {} });
    check(/>Attack early</.test(armySeen) && /You have seen a large enemy army/.test(armySeen), 'field orders: 16 strength against a 30-strength enemy army seen stays amber and says why');
    const noArmy = render(twoWf, { credits: 23000, armyCount: 12, attackArmyCount: 12, attackArmyStrength: 21, enemyDefences: 0, factoryUnits: [tank, heavy], units: [tank, heavy], onAttack: () => {} });
    check(!/Attack early/.test(noArmy) && !/large enemy army/.test(noArmy), 'field orders: with no enemy army seen 21 strength is ready');
  }
  const unseen = render(twoWf, { credits: 23000, armyCount: 12, attackArmyCount: 12, enemyDefences: null, factoryUnits: [tank, heavy], units: [tank, heavy], onAttack: () => {}, onScout: () => {} });
  check(/>Attack early</.test(unseen) && /Enemy base unscouted: expect turrets/.test(unseen) && />Scout<\/button>/.test(unseen), 'field orders: an unscouted base keeps 12 units amber and offers Scout');
  const seen = render(twoWf, { credits: 23000, armyCount: 12, attackArmyCount: 12, enemyDefences: 0, factoryUnits: [tank, heavy], units: [tank, heavy], onAttack: () => {}, onScout: () => {} });
  check(!/unscouted/.test(seen) && !/>Scout<\/button>/.test(seen), 'field orders: no Scout once the enemy base has been seen');
  check(surplusTrainCount(0) === 5 && surplusTrainCount(4) === 1 && surplusTrainCount(20) === 0, 'surplus train count: capped by the combat queue');
  check(surplusTrainCount(5, 2) === 5 && surplusTrainCount(10, 2) === 0 && surplusTrainCount(0, 3) === 15, 'polish loop 61: surplus train count: 5 per War Factory');
  // Money already committed to the queue is not surplus.
  check(uncommittedCredits(5000, [{ queued: 5, cost: 600 }]) === 2000, 'uncommitted credits subtract queued cost');
  check(!/Funds piling up/.test(big(5, { credits: 5000 })), 'field orders: no surplus nudge once the queue spends the bank');
  // A small force: the ATTACK row's capped Train is the only Train button.
  const small = render(twoWf, { credits: 23000, armyCount: 6, factoryUnits: [tank], units: [tank] });
  // (The panel renders a desktop list and a phone row: count distinct Train labels.)
  check(new Set(small.match(/<button[^>]*>Train \d+[^<]*<\/button>/g) ?? []).size === 1, 'field orders: a small force shows one Train button, not two');
  // The Gun Turret step says it does not stop tanks.
  const turret = render([btn('construction_yard', { owned: 1 }), btn('power_plant', { owned: 1 }), btn('refinery', { owned: 2 }), btn('barracks', { owned: 1 }), btn('gun_turret')], { armyCount: 0 });
  check(/Tanks shrug it off/.test(turret), 'field orders: the Gun Turret step warns that tanks shrug it off');
  check(/Press Build: it goes up facing the enemy/.test(turret), 'field orders: the turret step says where Build puts it');
}


// --- Playtest 10: Field Orders: harvester first when broke, no double-counted pending power, attack under way ---
{
  const btn = (id: string, over: Partial<HudStructureButton> = {}): HudStructureButton => ({
    id, name: id, description: '', cost: 500, available: true, footprint: '2x2', power: 0, defence: null,
    constructing: null, constructingCount: 0, owned: 0, permitted: true, heldBy: null, ...over,
  });
  const unit = (over: Partial<HudUnitButton>): HudUnitButton => ({
    id: 'light_tank', name: 'Light Tank', description: '', matchup: 'x', warhead: 'cannon', harvester: false, cost: 600, available: true, producerId: 7,
    exclusive: false, queued: 0, progress: null, waitingForFunds: false, repeat: false, permitted: true, heldBy: null, cancellable: 0, ...over,
  });
  const tank = unit({});
  const harv = unit({ id: 'harvester', name: 'Harvester', matchup: null, warhead: null, harvester: true, cost: 1288, available: false, reason: 'Insufficient funds' });
  const done = [
    btn('construction_yard', { owned: 1 }),
    btn('power_plant', { owned: 3, power: 100, name: 'Power Plant' }),
    btn('refinery', { owned: 2, name: 'Ore Refinery' }),
    btn('barracks', { owned: 1 }),
    btn('gun_turret', { owned: 1 }),
    btn('war_factory', { owned: 1, name: 'War Factory' }),
    btn('radar', { owned: 1, name: 'Radar Dome' }),
  ];
  const render = (structures: HudStructureButton[], over: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(FieldOrders, { harvesters: 2, structures, armyCount: 5, radar: 'online', enemyDirection: 'west', touch: false, onBuild: () => {}, onTrain: () => {}, onAttack: () => {}, onSellSpare: () => {}, powerSpare: 200, ...over }));
  // Issue 2: no harvester, $1,130 against a $1,288 harvester: no army TRAIN, a SELL for cash instead.
  const broke = render(done, { harvesters: 0, credits: 1130, attackArmyCount: 3, units: [tank, harv], factoryUnits: [tank, harv] });
  check(/No harvester and only \$1,130: sell a gun_turret to afford one \(\$1,288\)/.test(broke), 'field orders: no harvester and too poor says to sell for one');
  check(/>Sell gun_turret</.test(broke) && !/Train \d+ Light Tank/.test(broke), 'field orders: broke with no harvester offers SELL, never an army TRAIN');
  check(!/Build<span class="sr-only"> War Factory/.test(broke), 'field orders: with a War Factory standing it never offers another one for the harvester');
  const canAfford = render(done, { harvesters: 0, credits: 3000, attackArmyCount: 3, units: [tank, { ...harv, available: true, reason: undefined }], factoryUnits: [tank] });
  check(/No harvester: train one at the War Factory/.test(canAfford) && /Train<span class="sr-only"> Harvester/.test(canAfford) && !/Train \d+ Light Tank/.test(canAfford), 'field orders: no harvester with funds: TRAIN harvester, no army TRAIN');
  // Issue 4: the Superweapon Site under construction: its draw is already in powerSpare, so no power-first prompt.
  const withTc = [...done.filter((b) => b.id !== 'refinery'), btn('refinery', { owned: 2, name: 'Ore Refinery' }), btn('tech_center', { owned: 1, name: 'Tech Center', power: -100 })];
  const sw = btn('superweapon_site', { name: 'Superweapon Site', power: -200, constructing: 0.2, constructingCount: 1 });
  const building = render([...withTc, sw], { powerSpare: 110, attackArmyCount: 12 });
  check(/Build a Superweapon Site/.test(building) && /Under construction…/.test(building) && !/Build<span class="sr-only"> Power Plant/.test(building), 'field orders: a site under construction asks for no Power Plant (pending power counted once)');
  const notYet = render([...withTc, { ...sw, constructing: null, constructingCount: 0 }], { powerSpare: 110, attackArmyCount: 22 });
  check(/Build a Power Plant first: a Superweapon Site uses 200 power and you have 110 spare/.test(notYet), 'field orders: before placing it, a short grid still asks for power first');
  check(!/Superweapon/.test(render([...withTc, { ...sw, constructing: null, constructingCount: 0 }], { powerSpare: 300, attackArmyCount: 12 })), 'field orders: the price of a superweapon goes into the army while that is too small');
  // Issue 11: while the one-tap ATTACK runs, the order follows it (no 'press ATTACK', no live Attack (8/10)).
  const running = render(done, { attackArmyCount: 8, attackUnderway: { live: 8, sent: 10, losing: false }, units: [tank], factoryUnits: [tank], credits: 500 });
  check(running.includes(attackUnderwayText(8, 10, 'west')) && !/press Attack/.test(running) && !/Attack \(8\/10\)/.test(running) && !/>Attack</.test(running), 'field orders: attack under way replaces the ATTACK order and button');
  // Playtest 12: a 3-minute mop-up said only '58 of 86 units pushing to the west'. What is left comes first.
  check(attackUnderwayText(58, 86, 'west', 3) === '3 enemy buildings spotted to the west: 58 of 86 units pushing in', `attack under way: buildings left first (${attackUnderwayText(58, 86, 'west', 3)})`);
  check(/^Enemy base destroyed: 58 of 86 units hunting their last units to the west$/.test(attackUnderwayText(58, 86, 'west', 0, true)), 'attack under way: base gone, the army hunts the last units');
  check(attackUnderwayText(8, 10, 'west', 0) === attackUnderwayText(8, 10, 'west'), 'attack under way: no known building left reads as before');
  const leftRun = render(done, { attackArmyCount: 8, attackUnderway: { live: 8, sent: 10, losing: false }, enemyBuildingsKnown: 2, units: [tank], factoryUnits: [tank], credits: 500 });
  check(leftRun.includes('2 enemy buildings spotted to the west: 8 of 10 units pushing in'), 'field orders: the running ATTACK says how many enemy buildings are spotted (polish loop 61: not "left", the count rises as the base is revealed)');
  check(/>Attack early</.test(render(done, { attackArmyCount: 8, attackUnderway: null, units: [tank], factoryUnits: [tank] })), 'field orders: once it is over, ATTACK is back');
  // Issue 8 / polish loop 51: a big force wiped: the lesson names what killed it (never a blind 'defences' guess).
  check(!/defences/.test(rebuildArmyWhy(28)) && !/gather 10\+/.test(rebuildArmyWhy(28)) && /gather 10\+/.test(rebuildArmyWhy(4)), 'rebuild lesson: a 28-unit wipe with no killer known guesses no cause');
  check(/28-unit attack was destroyed/.test(attackWipedText(28)) && !/defences/.test(attackWipedText(28)) && /gather 10\+/.test(attackWipedText(3)), 'wipe notice: names the force, no blind defences guess');
  const turrets: AttackKiller[] = [{ name: 'Gun Turret', count: 9, kind: 'structure', cls: 'structure' }];
  const turretText = attackWipedText(28, turrets, attackCounterText(turrets[0], 'Spy Plane', null));
  check(/mostly by Gun Turret fire \(9 lost\)/.test(turretText) && /Hit the defences first with your Spy Plane/.test(turretText) && !/superweapon/i.test(turretText), `wipe notice: a turret wipe names the turrets and the online power, no superweapon not owned (${turretText})`);
  check(/or your Nuke/.test(attackCounterText(turrets[0], 'Spy Plane', 'Nuke')), 'wipe counter: the superweapon only once its site stands');
  const tanks: AttackKiller[] = [{ name: 'Heavy Tank', count: 14, kind: 'unit', cls: 'heavy' }, { name: 'Gun Turret', count: 6, kind: 'structure', cls: 'structure' }];
  const tankText = attackWipedText(28, tanks, attackCounterText(tanks[0], 'Spy Plane', null));
  check(/mostly by Heavy Tank fire \(14 lost\) and Gun Turret fire \(6 lost\)/.test(tankText) && !/defences/.test(tankText) && /Rockets and tank guns beat armour/.test(tankText), `wipe notice: a tank wipe names the tanks and their counter, not the defences (${tankText})`);
  const fog: AttackKiller[] = [{ name: 'unseen', count: 20, kind: 'unseen', cls: null }];
  check(/guns in the fog \(20 lost\)/.test(attackWipedText(28, fog, attackCounterText(fog[0], null, null))) && /scout/.test(attackCounterText(fog[0], null, null)), 'wipe notice: fogged shooters are not named');
  const reason = attackLostReason(tanks, attackCounterText(tanks[0], null, null));
  const wiped = render(done, { attackArmyCount: 0, lastAttackLost: 28, lastAttackLostReason: reason, units: [tank], factoryUnits: [tank] });
  check(/fell mostly to Heavy Tank fire \(14 lost\)/.test(wiped) && /Rockets and tank guns beat armour/.test(wiped), 'field orders: the rebuild order repeats what killed the last push');
  // The way back is there during every attack, bright once it is being lost (review 1: it came with 5 of 42 units left).
  const losing = render(done, { attackArmyCount: 9, attackUnderway: { live: 9, sent: 28, losing: true }, onRecall: () => {}, units: [tank], factoryUnits: [tank], credits: 500 });
  check(/data-tone="go"[^>]*>Pull back \(9\/28\)</.test(losing) && losing.includes(RECALL_WHY), 'field orders: a losing attack offers Pull back with its reason');
  const holding = render(done, { attackArmyCount: 20, attackUnderway: { live: 20, sent: 28, losing: false }, onRecall: () => {}, units: [tank], factoryUnits: [tank], credits: 500 });
  check(/data-tone="main"[^>]*>Pull back \(20\/28\)</.test(holding) && !holding.includes(RECALL_WHY), 'field orders: Pull back is there, but not pressed on the player, while most of the force is alive');
  // Half the force spent on a base that is nearly gone is a victory, not 'Losing this fight'.
  const winning = render(done, { attackArmyCount: 9, attackUnderway: { live: 9, sent: 28, losing: false }, onRecall: () => {}, units: [tank], factoryUnits: [tank], credits: 500 });
  check(!/data-tone="go"[^>]*>Pull back/.test(winning) && !winning.includes(RECALL_WHY), 'field orders: an attack that is winning reads as lost');
  check(!losingFight(9, 28, 12, 0) && !losingFight(9, 28, 12, 6), 'losing: a force stronger than what is left against it is losing');
  check(losingFight(9, 28, 12, 20) && losingFight(9, 28, 12, null), 'losing: outgunned, or shot at from the fog, is not losing');
  // Loop 100: a newcomer's 34 units were 18 before the way back was offered.
  check(!losingFight(22, 28, 12, 20) && losingFight(25, 34, 12, 20), 'losing: most of the force is alive, or the way back comes too late');
  check(losingFight(26, 28, 12, 20, false, 20) && !losingFight(26, 28, 18, 20, false, 20), 'losing: burning hulls count only once they are lost');
  check(!losingFight(15, 30, 16, 1, false, 34) && !losingFight(15, 30, 16, 1, true, 34), 'losing: 15 of 30 left against a single unit are called back');
  check(losingFight(2, 42, 2, 0, true) && !losingFight(2, 42, 2, 0), 'losing: with two of 42 left the way back loses its colour because they see nobody');
  check(losingFight(9, 28, 12, 10, true) && !losingFight(9, 28, 12, 8, true), 'losing: the word flickers, or is never taken back');
  // Review 3: 'Pull back' lit up with 46 of 58 units alive, at 65% strength, because the shooter stood in the fog.
  check(!losingFight(46, 58, 65, null, false, 100), 'losing: 46 of 58 alive and a shooter nobody sees reads as lost');
  check(!losingFight(30, 58, 40, 60, false, 100, true) && losingFight(30, 58, 40, 60, false, 100) && losingFight(20, 58, 40, 60, false, 100, true), 'losing: an attack under whose fire buildings fall is called off, or one with most of it gone is not');
  // ... and Attack was bright four seconds after it.
  const homeward = render(done, { attackArmyCount: 46, attackArmyStrength: 22, comingHome: 46, units: [tank], factoryUnits: [tank], credits: 500, onAttack: () => {} });
  check(/46 units on the way home/.test(homeward) && !/data-tone="go"[^>]*>Attack/.test(homeward) && /data-tone="main"[^>]*>Attack/.test(homeward), 'field orders: an army called back is sent out again before it is home');
  // Polish loop 51: base ore running low puts expanding first, in the opening too (as an extra row).
  const opening = done.filter((b) => b.id !== 'radar');
  const early = render(opening, { radar: 'no_radar', attackArmyCount: 6, oreLow: true, units: [tank], factoryUnits: [tank] });
  check(/Build a Radar/.test(early) && /Next goal/.test(early) && /Expand: build a Refinery by fresh ore/.test(early), 'field orders: base ore low shows the expand goal during the opening, beside the open step');
  check(!/Expand: build a/.test(render(opening, { radar: 'no_radar', attackArmyCount: 6, units: [tank], factoryUnits: [tank] })), 'field orders: no expand row in the opening while the ore lasts');
  const earlyPhone = render(opening, { radar: 'no_radar', attackArmyCount: 6, oreLow: true, touch: true, units: [tank], factoryUnits: [tank] });
  check(/Expand: build a Refinery by fresh ore/.test(earlyPhone.split('aria-labelledby')[0]), 'field orders: the phone line is the expand order while the base ore runs out');
  const twoDry = [...done.filter((b) => b.id !== 'refinery'), btn('refinery', { owned: 2, name: 'Ore Refinery' }), btn('tech_center', { owned: 1, name: 'Tech Center' }), btn('superweapon_site', { name: 'Superweapon Site', cost: 5000 })];
  const twoDryHtml = render(twoDry, { attackArmyCount: 12, oreLow: true, units: [tank], factoryUnits: [tank] });
  check(/Expand: build a Refinery by fresh ore/.test(twoDryHtml), 'field orders: two refineries on a drying field still get the expand goal');
  // Polish loop 69: never 'a second' Refinery to a player who has two; no room: the MCV route, as the why says.
  for (const touchOn of [false, true]) {
    const html = render(twoDry, { attackArmyCount: 12, oreLow: true, touch: touchOn, units: [tank], factoryUnits: [tank] });
    check(!/second/i.test(html), `field orders: two refineries + ore low never says 'second' (${touchOn ? 'phone' : 'desktop'})`);
  }
  for (const mcvState of ['field', 'none'] as const) {
    const html = render(twoDry, { attackArmyCount: 12, oreLow: true, refineryRoom: false, mcv: mcvState, units: [tank], factoryUnits: [tank] });
    const want = mcvState === 'field' ? 'Expand: deploy your MCV by fresh ore' : 'Expand: train an MCV for fresh ore';
    check(html.includes(want) && !/build a (second )?Refinery/i.test(html), `field orders: no room for a refinery: the headline is the MCV route (${mcvState})`);
    // Integration run 67: mid-opening the line stood there without a button, and nothing followed it.
    const open = [...twoDry.filter((b) => b.id !== 'radar'), btn('radar', { name: 'Radar Dome' })];
    const mcvUnit = { ...tank, id: 'mcv', name: 'MCV' };
    const line = render(open, { radar: 'no_radar', armyCount: 5, attackArmyCount: 5, oreLow: true, refineryRoom: false, mcv: mcvState, onDeployMcv: () => undefined, units: [tank, mcvUnit], factoryUnits: [tank] }).split('aria-labelledby')[0];
    check(line.includes(want) && />(Deploy|Train) MCV</.test(line), `field orders: the MCV route has its button during the opening (${mcvState})`);
    if (mcvState === 'field') continue;
    const locked = render(open, { radar: 'no_radar', armyCount: 5, attackArmyCount: 5, oreLow: true, refineryRoom: false, mcv: 'none', units: [tank, { ...mcvUnit, available: false, reason: 'Requires Tech Center' }], factoryUnits: [tank] }).split('aria-labelledby')[0];
    check(/Build a Radar/.test(locked) && !/Expand/.test(locked), 'field orders: with no MCV to be had, the opening goes on instead of the expand order');
  }
  {
    const sk = readFileSync(join(__dirname, '..', '..', '..', '..', '(hub)', 'skirmish', 'SkirmishClient.tsx'), 'utf8');
    check(/data-hint-stack/.test(sk) && /\[false, true\]\.flatMap/.test(sk) && /col-start-1 row-start-1\$\{shown \? '' : ' invisible'\}/.test(sk), 'skirmish: every AI hint (enemy and ally) is stacked in one cell, so picking a level never moves the rows below');
  }
  check(oreLeftText(200) === '~3 min of ore left near your base' && ORE_LOW_SECONDS >= 180, 'ore forecast: the sidebar line in minutes');
  check(oreLeftText(0, 0) === 'Ore near your base is used up' && oreLeftText(0) === 'Ore near your base is used up', `ore forecast: an empty base field says used up (${oreLeftText(0, 0)})`);
  check(oreLeftText(30, 400) === '<1 min of ore left near your base', `ore forecast: under a minute reads <1 min (${oreLeftText(30, 400)})`);
}


// --- Playtest 10 batch 2: pings, dropped card, Field Orders surplus / rows, profile labels, chips ---
{
  // 1. An off-screen map ping gets an edge arrow pointing at it; on screen, none.
  check(pingEdgeArrow(500, 300, 1000, 600) === null, 'ping arrow: none while the ping is on screen');
  const left = pingEdgeArrow(-400, 300, 1000, 600);
  check(!!left && Math.abs(left.x - 28) < 1e-6 && Math.abs(left.y - 300) < 1e-6 && Math.abs(Math.abs(left.angle) - Math.PI) < 1e-6, 'ping arrow: off the left edge, on the left edge pointing left');
  const corner = pingEdgeArrow(5000, 5000, 1000, 600);
  check(!!corner && corner.x <= 1000 - 28 + 1e-6 && corner.y <= 600 - 28 + 1e-6 && corner.angle > 0 && corner.angle < Math.PI / 2, 'ping arrow: far down-right stays inside the view, pointing down-right');
  const ctl = readFileSync(join(__dirname, '..', 'controller.ts'), 'utf8');
  check(/const ping = this\.latestPing\(\);\s*if \(ping && \(!a \|\| ping\.receivedAt > a\.atMs\)\) this\.centerOnTile\(ping\.x/.test(ctl), 'Space: a map ping newer than the latest alert is where Space goes');
  const comms = readFileSync(join(__dirname, '..', '..', 'CommsStrip.tsx'), 'utf8');
  check(/l\.pingAt && onGoToPing \? \(\s*\/\/[^\n]*\n\s*<button/.test(comms), 'comms: a map ping line is a button that goes there');
  const relayClientSrc = readFileSync(join(__dirname, '..', '..', '..', '..', '..', 'lib', 'relayClient.ts'), 'utf8');
  check(/pingAt: \{ x: msg\.x, y: msg\.y \}/.test(relayClientSrc), 'relay client: a ping system line carries its tile');
  // 2. Dropped while the battle goes on: plain words, no server-restart guess.
  const dropped = connectionLostCopy('REJOIN_FAILED', false, false, true);
  check(dropped.title === 'Dropped from the battle' && /You were dropped from the battle/.test(dropped.body) && !/restart/.test(dropped.body), 'connection lost: a dropped seat is told plainly, no server restart');
  check(/restarted/.test(connectionLostCopy('REJOIN_FAILED').body), 'connection lost: an unexplained refusal keeps the cautious copy');
  // 10. Profile: a left battle says whether it counted.
  const left1: HistoryEntry = { id: 'skirmish-a', endedAt: 0, mode: 'skirmish', result: 'abandoned', durationS: 90, countryId: 'usa', mapId: 'm', opponents: [] } as unknown as HistoryEntry;
  check(historyResultLabel(left1).label === 'Left early' && historyResultLabel(left1).tone === 'dim', 'profile: a skirmish left early reads LEFT EARLY');
  check(historyResultLabel({ ...left1, durationS: 1200 }).label === 'Forfeit' && historyResultLabel({ ...left1, durationS: 1200 }).tone === 'loss', 'profile: a skirmish left late reads FORFEIT (a loss)');
  // 11. The multi-train toast names the queue total when some were queued already.
  check(queuedToastText(4, 'Light Tank', 0) === 'Queued 4 Light Tanks' && queuedToastText(4, 'Light Tank', 4) === 'Queued 4 Light Tanks (8 in the queue)', 'train toast: names the queue total');
  // 12. Phone selection chip: only the ✕ clears.
  const dockSrc = readFileSync(join(__dirname, '..', '..', 'hud', 'PhoneDock.tsx'), 'utf8');
  check((dockSrc.match(/onClick=\{a\.onClear\}/g) ?? []).length === 1 && /aria-label="Clear selection" className="flex h-11 w-11/.test(dockSrc), 'phone selection: the info is not a clear button; the ✕ is (44x44)');
  // 4 / 9. Field Orders: no surplus while saving for the shown goal; one Train; compact extra rows.
  const btn = (id: string, over: Partial<HudStructureButton> = {}): HudStructureButton => ({
    id, name: id, description: '', cost: 500, available: true, footprint: '2x2', power: 0, defence: null,
    constructing: null, constructingCount: 0, owned: 0, permitted: true, heldBy: null, ...over,
  });
  const tank: HudUnitButton = {
    id: 'light_tank', name: 'Light Tank', description: '', matchup: 'x', warhead: 'cannon', harvester: false, cost: 600, available: true, producerId: 7,
    exclusive: false, queued: 0, progress: null, waitingForFunds: false, repeat: false, permitted: true, heldBy: null, cancellable: 0,
  };
  const late = [
    btn('construction_yard', { owned: 1 }),
    btn('power_plant', { owned: 3, name: 'Power Plant' }),
    btn('refinery', { owned: 2, name: 'Ore Refinery' }),
    btn('barracks', { owned: 1 }),
    btn('gun_turret', { owned: 1 }),
    btn('war_factory', { owned: 2, name: 'War Factory' }),
    btn('radar', { owned: 1, name: 'Radar Dome' }),
    btn('tech_center', { owned: 1, name: 'Tech Center' }),
    btn('superweapon_site', { name: 'Superweapon Site', cost: 5000, available: false, reason: 'Insufficient funds' }),
  ];
  const render = (over: Record<string, unknown>) =>
    renderToStaticMarkup(createElement(FieldOrders, { harvesters: 2, structures: late, armyCount: 20, radar: 'online', enemyDirection: 'east', touch: false, onBuild: () => {}, onTrain: () => {}, onAttack: () => {}, onDeployMcv: () => {}, powerSpare: 300, units: [tank], factoryUnits: [tank], ...over }));
  const saving = render({ credits: 3500 });
  check(/Build a Superweapon Site/.test(saving) && !/Funds piling up/.test(saving), 'field orders: no surplus nag while saving for the $5,000 goal');
  check(/Funds piling up/.test(render({ credits: 9000 })), 'field orders: well past the goal\'s price, the surplus row is back');
  const lost = render({ credits: 9000, armyCount: 0, attackArmyCount: 0 });
  check(new Set(lost.match(/<button[^>]*>Train \d+[^<]*<\/button>/g) ?? []).size === 1 && !/Funds piling up/.test(lost), 'field orders: army lost + surplus shows one TRAIN and no second surplus row');
  const all = render({ credits: 9000, mcv: 'field' });
  check(/Spare MCV/.test(all) && /Next goal/.test(all) && /Surplus/.test(all), 'setup: attack, surplus, spare MCV and next goal all show');
  // Only the first extra row keeps its paragraph; the Spare MCV one moves to the hover title.
  check(!all.includes(`<span class="block text-[11px] text-[#7b8a99]">DEPLOY drives it`) && /title="DEPLOY drives it/.test(all), 'field orders: the later extra rows are one line (explanation in the title)');
}

// --- Playtest 10: source-level guards for phone HUD fixes without a DOM harness ---
{
  const gc = readFileSync(join(__dirname, '..', '..', 'GameCanvas.tsx'), 'utf8');
  check(!/toggleControls\(true/.test(gc), 'controls card: opens only when the player asks for it');
  const sheet = readFileSync(join(__dirname, '..', '..', 'hud', 'BuildSheet.tsx'), 'utf8');
  check(/role="status"\s*className=\{`h-7 shrink-0 truncate/.test(sheet), 'build sheet: the message line always holds a fixed one-line slot (the cards never jump)');
  check(gc.includes("(touch && (hud.placing || hud.powerTargeting || hud.drones?.aiming)) || (hud.fight") && /hud\.alerts\.slice\(0, 1\)/.test(gc), 'phone: aiming a power or a drone hides the orders; one alert chip at a time');
  const mini = readFileSync(join(__dirname, '..', '..', 'hud', 'MinimapPanel.tsx'), 'utf8');
  check(/onClick=\{\(\) => onPoint\(0, 0, 1, false\)\}/.test(mini), 'minimap: a click on it while offline says why it does not work');
}

// --- Playtest 10 (batch 4): hub pages ---
{
  const app = join(__dirname, '..', '..', '..', '..');
  const read = (...p: string[]) => readFileSync(join(app, ...p), 'utf8');
  const hub = read('playhub', 'PlayHub.tsx');
  const notice = hub.slice(hub.indexOf('id="playhub-offline"'), hub.indexOf('<OpenMatchesStrip />'));
  check(notice.length > 0 && !/<button/.test(notice), 'play hub: the offline notice has no second button into a battle against the AI (the one at the foot is it)');
  check(/<Screen title="Profile"/.test(read('(hub)', 'profile', 'page.tsx')), 'profile: a visible Profile title like Play / Matches / Settings');
  check(/<StorageNotice \/>/.test(read('(hub)', 'layout.tsx')) && /<StorageNotice \/>/.test(read('join', '[code]', 'JoinClient.tsx')), 'blocked storage: the hub and the invite landing say settings will not be kept');
  // Playtest 13: /join wore the lobby TopBar (its header jumped).
  check(/<HubFrame>/.test(read('join', '[code]', 'JoinClient.tsx')) && !/import TopBar/.test(read('join', '[code]', 'JoinClient.tsx')), '/join uses the menus\' frame, not the lobby TopBar');
  // Playtest 13: three offline PLAY labels (PLAY vs AI / Play offline / PLAY vs AI (offline)).
  for (const f of [['components', 'PlayButton.tsx'], ['matches', 'MatchesClient.tsx'], ['lobby', 'screens', 'RelayDownScreen.tsx']])
    check(!/Play offline|vs AI \(offline\)/i.test(read(...f).replace(/\/\*[\s\S]*?\*\//g, '')), `one offline PLAY label (QUICK_BATTLE) in ${f.join('/')}`);
  // Playtest 13: Play and Matches say you still hold a briefing (only Home did).
  check(/<ContinueCard rematch=\{false\} \/>/.test(hub) && /<ContinueCard rematch=\{false\} \/>/.test(read('matches', 'MatchesClient.tsx')), 'Play and Matches show the waiting-briefing card');
  // Playtest 13: Create briefing opens the room on the roster and Ready up, not under the invite sheet.
  check(/createPrivateBriefing\(settings, [^\n]*invite: false/.test(hub) && /invite: false/.test(read('matches', 'MatchesClient.tsx')), 'Create room does not auto-open the invite sheet');
  // Playtest 13: a lone host gets Add AI & deploy before Ready up, and no amber warning beside it.
  {
    const bar = read('lobby', 'room', 'CommandBar.tsx');
    check(/const soloFix = r\.total === 1/.test(bar) && /soloFix && firstOther\?\.id === 'nations'/.test(bar), 'lobby: a lone host has one step, Add AI & deploy, without a warning');
  }
  // Playtest 13: no invite / copy code / share while the uplink is down.
  check(/<RoomCodeChip code=\{room\.code\} offline=\{offline\} \/>/.test(read('lobby', 'shell', 'TopBar.tsx')) && /open=\{isOpen && linked\}/.test(read('lobby', 'room', 'InviteSheet.tsx')), 'lobby: invites are off while the uplink is down');
  // Playtest 13: the reloaded 'Battle over' card had Regroup and Play both filled yellow.
  check(/extraPrimary=\{copy\.action === 'regroup'\}/.test(read('play', '[matchId]', 'PlayClient.tsx')) && /extraPrimary \? errorBtn\.outline : errorBtn\.primary/.test(read('play', '[matchId]', 'PlayClient.tsx')), 'battle over: Regroup is the one primary, Play is an outline');
}

// --- Playtest 11 (batch 3) ---
{
  // Rally hint: gone once the flag is planted, and never beside a placement hint or another tap mode.
  const base = { selection: { count: 1, canRally: true, rallySet: false }, placing: null, powerTargeting: null, cursorMode: 'normal', attackMoveArmed: false, moveArmed: false, pingArmed: false };
  check(showTouchRallyHint(base), 'rally hint: a factory with no rally gets it');
  check(!showTouchRallyHint({ ...base, selection: { ...base.selection, rallySet: true } }), 'rally hint: gone once the rally is set');
  check(!showTouchRallyHint({ ...base, placing: 'power_plant' }), 'rally hint: not beside the placement hint');
  check(!showTouchRallyHint({ ...base, powerTargeting: 'recon' }) && !showTouchRallyHint({ ...base, cursorMode: 'sell' }), 'rally hint: not while aiming a power or a tool');

  // Alerts: a tappable danger chip outlives an ordinary one, longest on touch.
  const danger = { tone: 'danger', placed: true };
  check(alertVisibleMs({ tone: 'info', placed: false }, true) === ALERT_VISIBLE_MS, 'alerts: info chips keep the normal life');
  check(alertVisibleMs(danger, false) > ALERT_VISIBLE_MS && alertVisibleMs(danger, true) >= 15_000, `alerts: base under attack holds (desktop ${alertVisibleMs(danger, false)} ms, touch ${alertVisibleMs(danger, true)} ms)`);
  check(alertVisibleMs({ tone: 'danger', placed: false }, true) === ALERT_VISIBLE_MS, 'alerts: a danger alert with nowhere to go keeps the normal life');
  // Playtest 12 (phone): with Repeat on, 'N UNITS READY' merged every few seconds and never left; '2 UNITS
  // LOST' and 'UNIT LOST' stacked as two red chips.
  {
    const ready = { tone: 'info', placed: true, atMs: 60_000, firstAtMs: 0 };
    check(!alertShown(ready, 61_000, true) && alertShown({ ...ready, firstAtMs: 55_000 }, 61_000, true), 'alerts: an info chip merged for a minute is gone; a fresh one shows');
    check(alertShown({ tone: 'danger', placed: true, atMs: 60_000, firstAtMs: 0 }, 61_000, true), 'alerts: the cap is for info chips only (a long fight keeps its losses chip)');
    const plural = (k: string, n: number) => (k === 'unit_lost' ? `${n} units lost` : null);
    // A won attack told of its losses alone: 'Enemy building destroyed' is plain info and stood behind them.
    const fight = [{ kind: 'unit_lost', count: 8, text: '8 units lost', tone: 'danger' }, { kind: 'enemy_structure_destroyed', count: 1, text: 'Enemy Radar Dome destroyed', tone: 'info' }, { kind: 'unit_ready', count: 1, text: 'Unit ready', tone: 'info' }];
    check(tellBothSides(fight, 4).map((a) => a.text).join() === '4 buildings down, 8 units lost,Unit ready' && tellBothSides(fight.slice(1), 4).length === 2 && tellBothSides(fight.slice(0, 1), 0)[0].text === '8 units lost', `alerts: one line for both sides of a fight (${tellBothSides(fight, 4).map((a) => a.text).join()})`);
    // It is an alarm only while the losses weigh more: a won attack stood there as red as 'Base under attack'.
    const balance = (razed: number, lost: number) => tellBothSides([{ ...fight[0], count: lost }], razed)[0];
    check(balance(8, 1).tone === 'good' && balance(8, 1).text === '8 buildings down, 1 unit lost', `alerts: 8 buildings for 1 unit is good news (${balance(8, 1).tone}: ${balance(8, 1).text})`);
    check(balance(1, 8).tone === 'danger' && balance(1, 1).tone === 'good' && balance(0, 1).tone === 'danger', `alerts: 8 units for 1 building is an alarm, one for one is not (${balance(1, 8).tone}, ${balance(1, 1).tone})`);
    const merged = collapseAlerts(
      [
        { id: 1, kind: 'unit_lost', count: 2, atMs: 1000, text: '2 units lost' },
        { id: 2, kind: 'low_power', count: 1, atMs: 1500, text: 'Low power' },
        { id: 3, kind: 'unit_lost', count: 1, atMs: 9000, text: 'Unit lost' },
      ],
      plural,
    );
    const lost = merged.filter((a) => a.kind === 'unit_lost');
    const more = collapseAlerts([{ id: 3, kind: 'unit_lost', count: 1, atMs: 9000, text: 'Unit lost' }, { id: 4, kind: 'unit_lost', count: 1, atMs: 9900, text: 'Unit lost' }], plural);
    check(more[0].id === 4 && more[0].key === lost[0].key && merged[1].key !== lost[0].key, `alerts: one more unit lost brings the chip in anew (${lost[0].key}, then ${more[0].key})`);
    check(lost.length === 1 && lost[0].text === '3 units lost' && lost[0].id === 3 && merged.length === 2, `alerts: shown losses are one chip with the summed count (${JSON.stringify(merged)})`);
  }

  // Parked seats after 'Continue without them': a countdown, then the forfeit.
  check(parkedNotice([]) === null, 'parked: nothing when no seat is parked');
  const one = parkedNotice([{ name: 'ANVIL-23', secondsLeft: 32, forfeits: true }]) ?? '';
  check(/ANVIL-23/.test(one) && /32s/.test(one) && /forfeit/.test(one), `parked: names the seat, the seconds left and the forfeit (${one})`);
  check(/did not return/.test(parkedNotice([{ name: 'ANVIL-23', secondsLeft: 0, forfeits: true }]) ?? ''), 'parked: at 0 it says they did not return');
  check(!/forfeit/.test(parkedNotice([{ name: 'ANVIL-23', secondsLeft: 9, forfeits: false }]) ?? 'forfeit'), 'parked: a seat with squadmates fighting on does not forfeit the nation');
  check(parkedNotice([{ name: 'WOLF-11', secondsLeft: 41, forfeits: false, post: 'President of Iran', foe: true }]) === 'WOLF-11 (President of Iran) lost contact, a bot has the chair', 'parked: a crisis names the person and the chair, without the countdown of an enemy');
  check(/a bot has the chair · can come back for 41s$/.test(parkedNotice([{ name: 'WOLF-11', secondsLeft: 41, forfeits: false, post: 'Navy, United States' }]) ?? ''), 'parked: a friend can come back');
  // Polish 56: only seats still in play count as fighting on (a squadmate who left, or is parked too, does not).
  {
    const players = [{ id: 'n-a' }, { id: 'n-b' }];
    const seats = [
      { id: 's1', active: true, nationIndex: 0 },
      { id: 's2', active: false, nationIndex: 0 },
      { id: 's3', active: true, nationIndex: 1 },
    ];
    check(parkedSeatForfeits(seats, players, 'n-a', 's1', ['s1']), 'parked: the only other seat of the nation already left, so the nation forfeits');
    check(!parkedSeatForfeits([...seats.slice(0, 1), { ...seats[1], active: true }, seats[2]], players, 'n-a', 's1', ['s1']), 'parked: an active squadmate fights on');
    check(parkedSeatForfeits([...seats.slice(0, 1), { ...seats[1], active: true }, seats[2]], players, 'n-a', 's1', ['s1', 's2']), 'parked: a squadmate parked too does not fight on');
  }

  // Released while away: the card names the result.
  check(connectionLostCopy('REJOIN_FAILED', true, false, false, 'loss').title === 'Defeat' && /counts as a defeat/.test(connectionLostCopy('REJOIN_FAILED', true, false, false, 'loss').body), 'ended away: a loss is called a defeat');
  check(connectionLostCopy('REJOIN_FAILED', true, false, false, 'win').title === 'Victory', 'ended away: a win is called a victory');
  check(connectionLostCopy('REJOIN_FAILED', true).title === 'Battle over' && connectionLostCopy('REJOIN_FAILED', true).action === 'regroup', 'ended away: an older relay (no outcome) keeps the plain card');
  {
    // Playtest 12: reloading a battle this tab saw end said 'Could not reconnect'; now the relay's result shows, without 'away'.
    const won = connectionLostCopy('REJOIN_FAILED', true, false, false, 'win', false, true);
    const lost = connectionLostCopy('REJOIN_FAILED', true, false, false, 'loss', false, true);
    check(won.title === 'Victory' && lost.title === 'Defeat' && won.action === 'regroup' && !/away/.test(won.body + lost.body), 'reload after the end: the result and Regroup, no "while you were away"');
  }
}

// --- Playtest 11 (batch 4): hub pages ---
{
  const app = join(__dirname, '..', '..', '..', '..');
  const read = (...p: string[]) => readFileSync(join(app, ...p), 'utf8');
  const hub = read('playhub', 'PlayHub.tsx');
  // Polish loop 67: Set up a briefing did nothing while hosting one. The Continue line leads back to it instead.
  check(/\{!holding && \(\s*<section id="create"/.test(hub), 'play hub: no second room while seated in one');
  // Playtest 12: the create button said "Open briefing", next to "Open briefings" (joinable rooms) and "Open matches".
  const createCard = read('lobby', 'screens/CreateRoomCard.tsx');
  // Polish loop 62: no second 'create-title' heading inside the Create briefing tile.
  check(!/id="create-title"/.test(createCard) && /aria-labelledby="create-title"/.test(createCard), 'create card: labelled by the tile heading, no duplicate create-title id');
  check(/'Creating…' : 'Create room'\}/.test(createCard), 'create card: the button says Create room, never the ambiguous Open room');
  const joinForm = read('lobby', 'screens/JoinByCodeForm.tsx');
  const short = joinForm.slice(joinForm.indexOf('const tooShort'), joinForm.indexOf('const valid'));
  check(/setTried\(true\)/.test(short) && /inputRef\.current\?\.focus\(\)/.test(short) && !/: setTried\(true\)\)|return setTried\(true\)/.test(joinForm), 'join code: a too-short submit puts focus back in the code box');
  const speaker = read('audio', 'AudioSettingsButton.tsx');
  check(/pointer: coarse\)'\)\.matches \? 'Tap' : 'Click'/.test(speaker) && !/'Tap the speaker/.test(speaker), 'speaker: the Sound on toast says Click with a mouse, Tap on touch');
  check(/allMuted \? 'Sound is off\. Unmute Master to hear it' : 'Sound is on\. Mute Master/.test(speaker), 'speaker: the mixer footer fits the current state');
  // The real proxy: malformed paths anywhere reach a branded page; well-formed ones pass; assets skip it.
  const to = (path: string) => proxy(new NextRequest(`http://localhost${path}`)).headers.get('location');
  check(/\/broken-link$/.test(to('/play/%E0%A4%A') ?? '') && !/\/join\//.test(to('/play/%E0%A4%A') ?? ''), 'proxy: a malformed /play/ path goes to the branded Off the map page');
  check(/\/join\/broken-link$/.test(to('/join/%E0%A4%A') ?? ''), 'proxy: a malformed invite link still goes to the broken-link card');
  check(to('/play/ABCDE') === null && to('/join/ABCDE') === null, 'proxy: well-formed paths pass through');
  const matcher = new RegExp(`^${proxyConfig.matcher}$`);
  check(matcher.test('/play/%E0%A4%A') && matcher.test('/join/x') && matcher.test('/') && !matcher.test('/_next/static/chunks/a.js') && !matcher.test('/icon.svg'), 'proxy: matcher covers page paths, not build assets');
}

// --- Polish loop 58: the Controls card names every build-card gesture the tile's title names ---
{
  const gestures = (hint: string) =>
    hint.split(' · ').flatMap((part) => {
      const g = (part.includes(':') ? part.split(':')[0] : part.split(' to ')[0]).replace(/\s*\(.*\)/, '');
      return g.split(' or ').map((x) => x.trim().toLowerCase());
    });
  for (const mac of [false, true]) {
    const rows = mouseRows(false, mac).map(([k]) => k.toLowerCase());
    for (const g of gestures(unitCardGestures(false, mac)))
      check(rows.some((k) => k.includes(g) && (g === 'click' || k.includes('build card'))), `controls card (mouse, mac ${mac}) names the build-card gesture "${g}"`);
    check(!rows.some((k) => k.includes('ctrl / cmd')), `controls card shows one modifier key (mac ${mac})`);
  }
  check(mouseRows(false, true).some(([k]) => k.startsWith('⌘ + click a build card')) && mouseRows(false, false).some(([k]) => k.startsWith('Ctrl + click a build card')), 'repeat row names ⌘ on Apple, Ctrl elsewhere');
  const flat = [...flatRows(KEYS), ...flatRows(mouseRows(false)), ...flatRows(TOUCH)];
  const only3d = flat.filter(([k, v]) => /globe|riding|\bride\b|\bdrive\b|person|whole fight/i.test(`${k} ${v}`));
  check(flat.length > 30 && only3d.length === 0, `the flat map lists nothing it cannot do (${only3d.map(([k, v]) => `${k}: ${v}`).join(' | ')})`);
  const touchKeys = TOUCH.map(([k]) => k.toLowerCase());
  for (const g of gestures(unitCardGestures(true, false)))
    check(touchKeys.some((k) => k.includes(g.replace(/ again$/, '')) && k.includes('unit card')), `controls card (touch) names the build-card gesture "${g}"`);
}

// --- Polish loop 58: a battle the relay dropped (REJOIN_FAILED gone) is no forfeit ---
{
  const mk = (id: string, result: HistoryEntry['result']): HistoryEntry =>
    ({ id, at: 0, mode: 'online', result, durationS: 600, countryId: 'usa', mapId: 'chn', opponents: [], squad: [] }) as HistoryEntry;
  const before = [mk('GONE1', 'abandoned'), mk('WIN1', 'win')];
  check(deriveStats(before).losses === 1, 'setup: the pagehide abandoned entry counts as a loss');
  const after = withoutAbandoned(before, 'GONE1');
  check(after !== null && after.length === 1 && deriveStats(after).losses === 0 && deriveStats(after).currentStreak === 1, 'a gone REJOIN_FAILED leaves no counted loss (and keeps the streak)');
  check(withoutAbandoned([mk('W', 'win')], 'W') === null, 'a real result is never voided');
  const play = readFileSync(join(__dirname, '..', '..', 'PlayClient.tsx'), 'utf8');
  check(/gone && !outcome\) return void voidAbandoned\(matchId\)/.test(play), 'RejoinRefused voids the abandoned entry when the battle is gone');
  const canvas = readFileSync(join(__dirname, '..', '..', 'GameCanvas.tsx'), 'utf8');
  check(/desyncTick !== null \|\| hud\.connectionGone\)/.test(canvas) && /voidAbandoned\(config\.matchId\)/.test(canvas), 'GameCanvas: a gone battle writes no abandoned and voids an earlier one');
}

// --- Polish 62: Field Orders grow the economy (a second harvester, a second refinery) ----------
{
  const btn = (id: string, over: Partial<HudStructureButton> = {}): HudStructureButton => ({
    id, name: id, description: '', cost: 500, available: true, footprint: '2x2', power: 0, defence: null,
    constructing: null, constructingCount: 0, owned: 0, permitted: true, heldBy: null, ...over,
  });
  const unit = (over: Partial<HudUnitButton>): HudUnitButton => ({
    id: 'light_tank', name: 'Light Tank', description: '', matchup: 'x', warhead: 'cannon', harvester: false, cost: 600, available: true, producerId: 7,
    exclusive: false, queued: 0, progress: null, waitingForFunds: false, repeat: false, permitted: true, heldBy: null, cancellable: 0, ...over,
  });
  const tank = unit({});
  const harv = unit({ id: 'harvester', name: 'Harvester', matchup: null, warhead: null, harvester: true, cost: 1400 });
  const base = [
    btn('construction_yard', { owned: 1 }),
    btn('power_plant', { owned: 2, name: 'Power Plant' }),
    btn('refinery', { owned: 1, name: 'Ore Refinery' }),
    btn('barracks', { owned: 1 }),
    btn('gun_turret', { owned: 1 }),
  ];
  const trained: [string, number][] = [];
  const render = (wf: HudStructureButton, over: Record<string, unknown> = {}) =>
    renderToStaticMarkup(
      createElement(FieldOrders, {
        structures: [...base, wf], harvesters: 1, armyCount: 0, radar: 'no_radar', enemyDirection: null, touch: false,
        onBuild: () => {}, onTrain: (id: string, _p: unknown, n: number) => void trained.push([id, n]), units: [tank, harv], factoryUnits: [tank, harv], ...over,
      }),
    );
  const stands = render(btn('war_factory', { owned: 1, name: 'War Factory' }));
  check(new RegExp(`${HARVESTER2_TEXT}</span><span class="sr-only"> \\(next\\)`).test(stands), 'field orders: 1 refinery, 1 harvester, War Factory up: the second harvester is the order');
  check(/Train<span class="sr-only"> Harvester<\/span>/.test(stands), 'field orders: the harvester step has a one-tap Train');
  const queued = render(btn('war_factory', { owned: 1, name: 'War Factory' }), { units: [tank, { ...harv, queued: 1 }], factoryUnits: [tank, { ...harv, queued: 1 }] });
  check(/Training… 1 queued/.test(queued) && !/Train<span class="sr-only"> Harvester/.test(queued), 'field orders: a queued harvester shows as training, not a second Train');
  const going = render(btn('war_factory', { constructingCount: 1, constructing: 0.4, name: 'War Factory' }));
  check(!new RegExp(`${HARVESTER2_TEXT}</span><span class="sr-only"> \\(next\\)`).test(going), 'field orders: no harvester order before a War Factory stands');
  const two = render(btn('war_factory', { owned: 1, name: 'War Factory' }), { harvesters: 2, armyCount: 5 });
  check(new RegExp(`${REFINERY2_TEXT}</span><span class="sr-only"> \\(next\\)`).test(two) && /Build<span class="sr-only"> Build a second Ore Refinery/.test(two), 'field orders: then a second Ore Refinery with BUILD');
  const noRoom = render(btn('war_factory', { owned: 1, name: 'War Factory' }), { harvesters: 2, armyCount: 5, refineryRoom: false });
  check(!new RegExp(`${REFINERY2_TEXT}</span><span class="sr-only"> \\(next\\)`).test(noRoom), 'field orders: no refinery room by ore skips the second-refinery step');
  // Playtest 13: at 0:10 (income $0, no Power Plant) refineryRoom was false and the step ticked for good.
  {
    const start = renderToStaticMarkup(
      createElement(FieldOrders, { structures: [btn('construction_yard', { owned: 1 }), btn('power_plant', { name: 'Power Plant' }), btn('refinery', { name: 'Ore Refinery' })], harvesters: 0, armyCount: 0, radar: 'no_radar', enemyDirection: null, touch: false, refineryRoom: false, onBuild: () => {} }),
    );
    check(new RegExp(`${REFINERY2_TEXT}</span><span class="sr-only"></span>`).test(start) && !new RegExp(`${REFINERY2_TEXT}</span><span class="sr-only"> \\(done\\)`).test(start), 'field orders: at the start (no refinery, no room answer yet) the second-refinery step is not ticked');
  }
  // A veteran who never chose starts folded: the chip is there, and pulses on urgent advice.
  const folded = render(btn('war_factory', { owned: 1, name: 'War Factory' }), { initialHidden: true });
  check(/Orders ›/.test(folded) && !/Field orders<\/h2>/.test(folded) && /Show field orders"/.test(folded), 'field orders: initialHidden renders the Orders chip, not nothing');
  const urgent = render(btn('war_factory', { owned: 1, name: 'War Factory' }), { initialHidden: true, harvesters: 0 });
  check(/Show field orders \(urgent advice\)/.test(urgent) && /animate-pulse/.test(urgent), 'field orders: the folded chip pulses with no harvester');
}

// --- Playtest 13 (batch 1): rebuild Train follows the advice, queued harvester, phone attack line ---
{
  const btn = (id: string, over: Partial<HudStructureButton> = {}): HudStructureButton => ({
    id, name: id, description: '', cost: 500, available: true, footprint: '2x2', power: 0, defence: null,
    constructing: null, constructingCount: 0, owned: 0, permitted: true, heldBy: null, ...over,
  });
  const unit = (over: Partial<HudUnitButton>): HudUnitButton => ({
    id: 'light_tank', name: 'Light Tank', description: '', matchup: 'x', warhead: 'cannon', harvester: false, cost: 700, available: true, producerId: 7,
    exclusive: false, queued: 0, progress: null, waitingForFunds: false, repeat: false, permitted: true, heldBy: null, cancellable: 0, strength: 1.4, ...over,
  });
  const tank = unit({});
  const art = unit({ id: 'artillery', name: 'Artillery', warhead: 'he_shell', cost: 900, strength: 1.8 });
  const done = [
    btn('construction_yard', { owned: 1 }),
    btn('power_plant', { owned: 2, power: 100, name: 'Power Plant' }),
    btn('refinery', { owned: 2, name: 'Ore Refinery' }),
    btn('barracks', { owned: 1 }),
    btn('gun_turret', { owned: 1 }),
    btn('war_factory', { owned: 1, name: 'War Factory' }),
    btn('radar', { owned: 1, name: 'Radar Dome' }),
  ];
  const render = (over: Record<string, unknown>) =>
    renderToStaticMarkup(
      createElement(FieldOrders, { harvesters: 2, structures: done, armyCount: 5, radar: 'online', enemyDirection: 'west', touch: false, onBuild: () => {}, onTrain: () => {}, onAttack: () => {}, credits: 1000, ...over }),
    );
  const reason = 'mostly to Gun Turret fire (9 lost). Bring artillery to outrange the defences. Artillery and tank guns beat buildings.';
  // Issue 2: the wipe's counter says 'Bring artillery', so the rebuild Train offers Artillery once the first tanks are in.
  const tanks = { tank: 2800, rocket: 0, siege: 0, foot: 0 };
  const wiped = render({ armyMix: tanks, attackArmyCount: 0, lastAttackLost: 16, lastAttackLostReason: reason, lastAttackLostToDefences: true, units: [tank, art], factoryUnits: [tank, art] });
  check(/Train 5 Artillery/.test(wiped) && !/Train 5 Light Tanks/.test(wiped), 'field orders: a push wiped by turrets rebuilds with Artillery (the advice names it)');
  // Then a mix: with 5 Artillery queued the next tap adds tanks (no all-artillery army, weak up close).
  const mixed = render({ armyMix: { ...tanks, siege: 4500 }, attackArmyCount: 0, lastAttackLost: 16, lastAttackLostReason: reason, lastAttackLostToDefences: true, units: [tank, { ...art, queued: 5 }], factoryUnits: [tank, { ...art, queued: 5 }] });
  check(/Train \d+ more Light Tanks?/.test(mixed), 'field orders: with Artillery queued, the rebuild Train adds tanks');
  // Artillery locked: the line says what to bring until then (it matches the button).
  const lockedArt = { ...art, available: false, reason: 'Requires Radar Dome' };
  const locked = render({ attackArmyCount: 0, lastAttackLost: 16, lastAttackLostReason: reason, lastAttackLostToDefences: true, units: [tank, lockedArt], factoryUnits: [tank, lockedArt] });
  check(/Train 5 Light Tanks/.test(locked) && /Artillery needs a Radar Dome: until then, bring more Light Tanks than last time/.test(locked), 'field orders: with Artillery locked the rebuild line names the Light Tanks its Train gives');
  // The first money goes into tanks, whatever fell.
  check(/Train 5 Light Tanks/.test(render({ attackArmyCount: 0, lastAttackLost: 16, units: [tank, art], factoryUnits: [tank, art] })), 'field orders: a wipe by units still rebuilds with tanks');
  // Issue 7: a harvester in the queue is on its way: no 'sell a building' while it builds.
  const harv = unit({ id: 'harvester', name: 'Harvester', matchup: null, warhead: null, harvester: true, cost: 1288, available: false, reason: 'Insufficient funds', queued: 1 });
  const training = render({ harvesters: 0, credits: 85, attackArmyCount: 3, units: [tank, harv], factoryUnits: [tank, harv], onSell: () => {} });
  check(training.includes(HARVESTER_IN_PRODUCTION) && !/sell a building to afford/.test(training) && !/Sell<span class="sr-only"> a building for cash/.test(training) && /Training… 1 queued/.test(training), 'field orders: a queued harvester reads as in production, with no SELL');
  // Issue 11 (phone): the running attack's line leads with direction and progress, beside reinforcements.
  check(attackUnderwayShortText(11, 13, 'west') === 'Attacking west: 11 of 13 units in', `attack short line: ${attackUnderwayShortText(11, 13, 'west')}`);
  const tech = btn('tech_center', { name: 'Tech Center' });
  const marching = renderToStaticMarkup(
    createElement(FieldOrders, { harvesters: 2, structures: [...done, tech], armyCount: 13, radar: 'online', enemyDirection: 'west', touch: true, onBuild: () => {}, onTrain: () => {}, onAttack: () => {}, credits: 9000, attackArmyCount: 11, attackUnderway: { live: 11, sent: 13, losing: false }, enemyBuildingsKnown: 8, units: [tank], factoryUnits: [tank], powerSpare: 300 }),
  ).split('aria-labelledby')[0];
  check(marching.includes('Attacking west: 11 of 13 units in') && />Train Light Tanks<\/button>/.test(marching) && !/>Build [A-Z]/.test(marching), 'field orders (phone): attack line shows progress, its button reinforces (no unrelated BUILD)');
  // Issue 12 (phone): expanded, the text keeps most of the row and buttons wrap below.
  const src = readFileSync(join(__dirname, '..', '..', 'FieldOrders.tsx'), 'utf8');
  check(/pointer-events-auto flex flex-wrap max-w-/.test(src) && /expanded \? 'min-w-\[45%\]'/.test(src), 'field orders (phone): an expanded order wraps its buttons below the text');
  // Issue 9 (phone): the attack row wraps and the confirm labels stay short.
  check(/flex max-w-full flex-wrap justify-end gap-1\.5/.test(src) && !/'Mostly infantry\? Tap again'/.test(src), 'field orders (phone): the Train / confirm / Scout row wraps, short confirm labels');
  // Issue 5: the stalled harvester line and the Expand goal agree when no refinery fits by fresh ore.
  const stalled = render({ attackArmyCount: 20, harvestersStalled: 1, refineryRoom: false, mcv: 'field', units: [tank], factoryUnits: [tank] });
  check(/if the ore nearby is used up: drive your MCV to a field with ore/.test(stalled) && !/build a Refinery by fresh ore/.test(stalled), 'field orders: no refinery room: the stalled harvester line says to drive the MCV, as the Expand goal does');
  // Issue 6: a held AI superweapon says when it can strike; once free, that it can strike any moment.
  check(enemySuperweaponReadyText(720) === 'Expect a strike from 12:00' && /any moment/.test(enemySuperweaponReadyText(null)), 'enemy superweapon chip: ready says when it can fire');
  const timers = readFileSync(join(__dirname, '..', '..', 'hud', 'SuperweaponTimers.tsx'), 'utf8');
  check(/enemySuperweaponReadyText\(w\.holdUntilSeconds\)/.test(timers), 'enemy superweapon chip: renders the strike warning');
  // Issue 8 (phone): the emulated mousemove of a HUD chip tap never moves the placement outline.
  const ctrlSrc = readFileSync(join(__dirname, '..', 'controller.ts'), 'utf8');
  check(/onWin\('mousemove', \(ev\) => \{\s*if \(!ghost\(\)\) this\.onMouseMove\(ev\);/.test(ctrlSrc), 'controller: emulated (post-touch) mousemove is ignored, so a HUD chip tap keeps the placement outline');
}

// --- Playtest 13 (batch 2): source-level guards for UI fixes without a DOM harness ---
{
  const app = join(__dirname, '..', '..', '..', '..');
  const read = (...p: string[]) => readFileSync(join(app, ...p), 'utf8');
  const room = read('lobby', 'screens', 'RoomScreen.tsx');
  check(/const \[full, setFull\] = useState\(false\)/.test(room) && !/collapsible/.test(room), 'lobby: every room (invite guests too) starts on the simple roster');
  const top = read('lobby', 'shell', 'TopBar.tsx');
  check(/onLeave\?\.\('\/'\)/.test(top) && /room\?\.alone/.test(top), 'lobby: the way back goes to the main menu, and a solo host is told the room closes');
  check(/<LeaveForPlay to=\{leaveTo\} \/>/.test(read('lobby', 'LobbyClient.tsx')), 'lobby: the no-room redirect follows where Leave asked to go');
  const sk = read('(hub)', 'skirmish', 'SkirmishClient.tsx');
  check(/window\.history\.replaceState\(null, '', `\/skirmish\?\$\{stateQuery\}`\)/.test(sk), 'skirmish setup: the URL follows the choices on the page');
  check(/disabled=\{seatsFull \|\| !partnerFits\}/.test(sk) && sk.indexOf('{unevenSides && (') > sk.indexOf('</ul>'), "skirmish setup: no partner that would start as an enemy; the sides line sits below the AI rows");
}

// --- Playtest 13: strike report plurals ('2 Ore Refinerys') ---
{
  const t = strikeReportText({ friendly: false, by: 'United Kingdom Tempest Salvo', structures: new Map([['Ore Refinery', 2], ['Barracks', 2], ['Power Plant', 3], ['War Factory', 1]]), units: 1 });
  check(t === 'United Kingdom Tempest Salvo hit your base: lost 2 Ore Refineries, 2 Barracks, 3 Power Plants, War Factory, 1 unit', `strike report plurals (${t})`);
}

// --- Playtest 13: a finished skirmish reloaded shows its result (it restarted at 0:00) ---------------
{
  const store = new Map<string, string>();
  const g = globalThis as unknown as { sessionStorage?: unknown };
  const prev = g.sessionStorage;
  g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  const s = createSkirmish({ playerName: 'Test', countryId: 'china', mapId: 'chn', opponents: [{ countryId: 'united_kingdom', difficulty: 'easy' }] });
  check(!loadSkirmish(s.config.matchId)?.finished, 'skirmish: a fresh session is not finished');
  markSkirmishFinished(s.config.matchId, 'win', 1407.6);
  const after = loadSkirmish(s.config.matchId);
  check(after?.finished?.result === 'win' && after.finished.durationS === 1407 && after.config.matchSeed === s.config.matchSeed, 'skirmish: the end is stored on the session');
  // SkirmishEnded imports the hub shell's CSS (no render here): its title reads the stored result.
  const endedSrc = readFileSync(join(__dirname, '..', '..', 'SkirmishEnded.tsx'), 'utf8');
  check(/RESULT_TITLE\[finished\.result\]/.test(endedSrc) && /setupHref/.test(endedSrc), 'skirmish: the ended card names the result and links the same setup');
  const playSrc = readFileSync(join(__dirname, '..', '..', 'PlayClient.tsx'), 'utf8');
  check(/if \(s\.finished && showsSkirmishResult\(s\)\)/.test(playSrc), 'play page: a finished skirmish session renders the result card, not a new battle');
  // Polish loop 67: a finished session with a disposed controller (cached route shown again by Forward)
  // gives the same result card as a reload, not 'You left this skirmish'.
  const card = skirmishEndedCard(after);
  check(card.finished?.result === 'win' && card.setupHref.startsWith('/skirmish?'), 'skirmish: the ended card for a finished session carries the result and Same setup');
  check(skirmishEndedCard({ ...s, finished: undefined }).finished === undefined && skirmishEndedCard(null).finished === undefined && skirmishEndedCard(null).setupHref === '/skirmish', 'skirmish: no session or an unfinished one: no result, New skirmish');
  // During the battle the star's time stands under the goal until it has passed.
  for (const op of CAMPAIGN) {
    const end = op.starMinutes * 60 * TICK_RATE_HZ;
    check(!!starLeft(op, 0)?.endsWith(` within ${op.starMinutes}:00`) && !!starLeft(op, end - TICK_RATE_HZ)?.endsWith(' within 0:01') && starLeft(op, end) === null, `campaign: ${op.id} shows the star's time until it has passed (${starLeft(op, 0)})`);
  }
  // The report of a campaign battle, reloaded, goes on with the campaign: the same operation with its goal, or the next one.
  for (const result of ['win', 'loss'] as const) {
    const op = CAMPAIGN[2];
    const battle = createSkirmish(campaignSetup(op, 'china', 'Test'));
    markSkirmishFinished(battle.config.matchId, result, 900);
    const report = skirmishEndedCard(loadSkirmish(battle.config.matchId));
    check(report.setupHref === '/#campaign' && report.campaign !== undefined, `campaign: the reloaded report of a ${result} leads to the campaign, not to the setup screen (${report.setupHref})`);
    const again = report.campaign && createSkirmish(report.campaign.again);
    check(again?.setup?.operation?.campaignId === op.id && JSON.stringify(again.config.objective) === JSON.stringify(battle.config.objective), `campaign: fought again after a ${result}, it is the same operation with its goal`);
    check((report.campaign?.next !== null) === (result === 'win'), `campaign: the reloaded report offers the next operation after a win only (${result})`);
  }
  check(/<SkirmishEnded \{\.\.\.skirmishEndedCard\(s\)\} \/>/.test(playSrc), 'play page: the reload card comes from skirmishEndedCard');
  const endedCanvas = readFileSync(join(__dirname, '..', '..', 'GameCanvas.tsx'), 'utf8');
  check(/skirmishEndedCard\(isSkirmish \? loadSkirmish\(config\.matchId\) : null\)/.test(endedCanvas) && /left=\{!card\.finished\}/.test(endedCanvas) && !/<SkirmishEnded left \/>/.test(endedCanvas), 'game canvas: a disposed finished skirmish shows its result card (not You left)');
  check(after !== null && showsSkirmishResult(after), 'skirmish: a fresh open of a finished session shows the result card');
  // Polish loop 66: the battle that just finished in this page keeps its results overlay when a relay
  // snapshot change re-renders the page (it was swapped for the 'Skirmish over' card without a reload).
  const fresh = createSkirmish({ playerName: 'Test', countryId: 'china', mapId: 'chn', opponents: [{ countryId: 'united_kingdom', difficulty: 'easy' }] });
  const release = holdSkirmishMounted(fresh.config.matchId);
  const releaseStrict = holdSkirmishMounted(fresh.config.matchId);
  markSkirmishFinished(fresh.config.matchId, 'loss', 641);
  const rerender = loadSkirmish(fresh.config.matchId);
  check(rerender !== null && !!rerender.finished && !showsSkirmishResult(rerender), 'skirmish: a re-render after the finish keeps the mounted battlefield and its results');
  releaseStrict();
  check(!showsSkirmishResult(rerender!), 'skirmish: one release of two holds keeps the battlefield');
  release();
  check(showsSkirmishResult(rerender!), 'skirmish: after the battlefield unmounts (Back, reload) the result card shows');
  const canvasSrc = readFileSync(join(__dirname, '..', '..', 'GameCanvas.tsx'), 'utf8');
  check(/holdSkirmishMounted\(config\.matchId\)/.test(canvasSrc), 'game canvas: holds its skirmish as mounted');
  g.sessionStorage = prev;
}

// --- Playtest 13 fix batch 3 ------------------------------------------------------------------------
{
  const btn = (id: string, over: Partial<HudStructureButton> = {}): HudStructureButton => ({
    id, name: id, description: '', cost: 500, available: true, footprint: '2x2', power: 0, defence: null,
    constructing: null, constructingCount: 0, owned: 0, permitted: true, heldBy: null, ...over,
  });
  const unit = (over: Partial<HudUnitButton>): HudUnitButton => ({
    id: 'light_tank', name: 'Light Tank', description: '', matchup: 'x', warhead: 'cannon', harvester: false, cost: 600, available: true, producerId: 7,
    exclusive: false, queued: 0, progress: null, waitingForFunds: false, repeat: false, permitted: true, heldBy: null, cancellable: 0, ...over,
  });
  const render = (structures: HudStructureButton[], over: Record<string, unknown> = {}) =>
    renderToStaticMarkup(createElement(FieldOrders, { harvesters: 2, structures, armyCount: 0, radar: 'no_radar', enemyDirection: null, touch: false, onBuild: () => {}, onTrain: () => {}, ...over }));
  const phone = (html: string) => html.split('Field orders</h2>')[0];
  // Issue 2: the no-yard order with no MCV offers TRAIN MCV.
  const mcvUnit = unit({ id: 'mcv', name: 'Mobile Construction Vehicle', matchup: null, warhead: null, cost: 3000 });
  const noYard = [
    btn('power_plant', { owned: 2, available: false, reason: 'Requires Construction Yard' }),
    btn('war_factory', { owned: 1, available: false, reason: 'Requires Construction Yard' }),
    btn('tech_center', { owned: 1, available: false, reason: 'Requires Construction Yard' }),
  ];
  const yardLost = render(noYard, { mcv: 'none', units: [mcvUnit] });
  check(/Build an MCV at your War Factory/.test(yardLost) && />Train MCV<\/button>/.test(yardLost), 'playtest 13: no yard and no MCV: the order offers TRAIN MCV');
  const poorYard = render(noYard, { mcv: 'none', credits: 900, units: [{ ...mcvUnit, available: false, reason: 'Insufficient funds' }], onAttack: () => {}, attackArmyCount: 8 }).split('aria-labelledby')[0];
  check(/>MCV: \$900 \/ \$3,000</.test(poorYard) && !/>Train MCV/.test(poorYard) && />Attack</.test(poorYard), 'no yard and an MCV too dear: the line says what is saved for and lets the army attack');
  // Issue 4: the army step waiting for the War Factory says so plainly; the count reads 'trained'.
  const opening = [btn('construction_yard', { owned: 1 }), btn('power_plant', { owned: 2 }), btn('refinery', { owned: 2 }), btn('barracks', { owned: 1 }), btn('gun_turret', { owned: 1 })];
  const wfGoing = render([...opening, btn('war_factory', { constructingCount: 1, constructing: 0.3 })], { touch: true, units: [unit({ id: 'rifleman', name: 'Rifleman', warhead: 'small_arms', cost: 100 })], factoryUnits: [] });
  check(phone(wfGoing).includes(ARMY_WAIT_TEXT) && /0\/5 trained/.test(phone(wfGoing)), `playtest 13: the phone army line waits for the War Factory in plain words (${phone(wfGoing).replace(/<[^>]+>/g, ' ').slice(0, 160)})`);
  // Re-run (phone): the army step with 5 tanks queued and $30k banked showed only a disabled
  // 'Training… 5 queued'; the phone line now carries the surplus War Factory as the desktop list does.
  {
    const qt = unit({ id: 'light_tank', name: 'Light Tank', warhead: 'cannon', cost: 700, queued: 5 });
    const armyStepRich = render([...opening, btn('war_factory', { owned: 1, name: 'War Factory' })], { touch: true, credits: 30000, armyCount: 1, powerSpare: 200, units: [qt], factoryUnits: [qt] });
    check(/0?\d\/5 trained/.test(phone(armyStepRich)) && />Build War Factory<\/button>/.test(phone(armyStepRich)), `playtest 13 re-run: phone army step with $30k banked offers the surplus War Factory (${phone(armyStepRich).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 200)})`);
  }
  // Issue 5: the second Power Plant comes right after the War Factory, before the second Refinery.
  const afterWf = render([...opening.map((b) => (b.id === 'power_plant' ? { ...b, owned: 1 } : b.id === 'refinery' ? { ...b, owned: 1 } : b)), btn('war_factory', { owned: 1 })], { harvesters: 1 });
  check(/Build a second Power Plant<\/span><span class="sr-only"> \(next\)/.test(afterWf), 'playtest 13: the second Power Plant is the order once the War Factory stands');
  // ...and low power with a plant going up says it is under construction.
  const lowBuilding = render([...opening.map((b) => (b.id === 'power_plant' ? { ...b, owned: 1, constructingCount: 1, constructing: 0.2 } : b))], { lowPower: true, touch: true });
  check(lowBuilding.includes(POWER_LOW_UNDERWAY) && !/Power low: build a Power Plant/.test(lowBuilding), 'playtest 13: low power with a plant going up says it is under construction');
  // Issue 3: a big bank offers Keep training (Repeat) at once with one War Factory.
  const done = [btn('construction_yard', { owned: 1 }), btn('power_plant', { owned: 2 }), btn('refinery', { owned: 2 }), btn('barracks', { owned: 1 }), btn('gun_turret', { owned: 1 }), btn('war_factory', { owned: 1, constructingCount: 1 }), btn('radar', { owned: 1 })];
  const tank = unit({});
  const rich = render(done, { radar: 'online', enemyDirection: 'east', armyCount: 20, credits: 15000, units: [tank], factoryUnits: [tank], onToggleRepeat: () => {}, onAttack: () => {} });
  check(/>Keep training Light Tanks<\/button>/.test(rich), 'playtest 13: $15k banked with one War Factory: Keep training (Repeat) at once');
}
// Issue 6: the go-in notice claims no more than is so.
check(assaultText({ together: 14, of: 14, struck: false }) === 'Line formed: 14 units attacking together', 'march: a whole line attacks together');
check(/3 of 14 units attacking, the rest/.test(assaultText({ together: 3, of: 14, struck: true })) && !/together/.test(assaultText({ together: 3, of: 14, struck: false })) && !/together/.test(assaultText({ together: 1, of: 1, struck: false })), 'march: only units side by side attack together');
// Issue 8: alert chips hold while paused.
{
  const a = { tone: 'danger', placed: true, atMs: 1_000, firstAtMs: 1_000 };
  const during = { tone: 'danger', placed: true, atMs: 5_000, firstAtMs: 5_000 };
  holdAlertsForPause([a, during], 3_000, 60_000);
  check(a.atMs === 58_000 && alertShown(a, 60_000 + 10_000, false) && !alertShown(a, 60_000 + 12_000, false), `playtest 13: a chip raised before a 57 s pause keeps its remaining 10 s (${a.atMs})`);
  check(during.atMs === 60_000, `playtest 13: a chip raised during the pause starts at resume (${during.atMs})`);
}
// Issue 11: a void battle with friends offers Regroup; all clients agree who reopens the room.
{
  const seats = [{ id: 'ai-1', kind: 'ai' }, { id: 'p-a', kind: 'human' }, { id: 'p-b', kind: 'human' }];
  check(voidRegroupLeader(seats, 'p-a') === 'p-a' && voidRegroupLeader(seats, 'p-b') === 'p-a', 'playtest 13: both friends pick the same regroup leader');
  check(voidRegroupLeader([{ id: 'p-a', kind: 'human' }, { id: 'ai-1', kind: 'ai' }], 'p-a') === null, 'playtest 13: alone with AIs there is no squad to regroup');
  const g = connectionLostCopy('REJOIN_FAILED', false, false, false, null, true, false, true);
  check(g.action === 'reopen' && /Regroup/.test(g.body) && /void/i.test(g.body), `playtest 13: a void battle with friends offers Regroup (${g.action})`);
}

// --- Polish 68: the free Engineer and the Oil Derrick -------------------------------------------
{
  check(derrickIncomePerMin() === 450 && /\+\$450\/min/.test(DERRICK_ORDER_TEXT), `derrick: +$450/min from the config (${DERRICK_ORDER_TEXT})`);
  const sim = new DerrickSim({
    matchId: 'DERRICK',
    matchSeed: 4242,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'random',
    players: [
      { id: 'n-0', name: 'A', slot: 0, countryId: 'iran' },
      { id: 'n-1', name: 'B', slot: 1, countryId: 'usa' },
    ],
  });
  const canCap = (e: Parameters<typeof isDerrick>[0]) => !!sim.getUnitDef(e)?.canCapture;
  const spawnOf = (id: string) => sim.state.players.find((p) => p.id === id)!.spawn;
  // Full knowledge (this check sees everything): the live owner.
  const derrickOrder = (ents: typeof sim.state.entities, id: string, cap: typeof canCap) => derrickOrderFor(ents, id, cap, spawnOf(id), (e) => e.ownerId);
  check(derrickOrder(sim.state.entities, 'n-0', canCap) === 'open', 'derrick: open at the start (an Engineer and a neutral derrick)');
  const engineers = sim.state.entities.filter((e) => e.kind === 'unit' && e.ownerId === 'n-0' && canCap(e));
  const home0 = homeDerrick(sim.state.entities, spawnOf('n-0'));
  const derricks = home0 ? [home0] : [];
  check(!!home0 && home0.ownerId === DERRICK_NEUTRAL, 'derrick: the spawn has a neutral home derrick (the nearest one)');
  // Polish loop 69: an enemy holds the home derrick. Seen: no row (never a derrick by another base).
  // Unseen (fog): the row still reads as the player last saw it, so no capture leaks through the fog.
  if (home0) {
    const taken = sim.state.entities.map((e) => (e.id === home0.id ? { ...e, ownerId: 'n-1' } : e));
    check(derrickOrderFor(taken, 'n-0', canCap, spawnOf('n-0'), (e) => e.ownerId) === null, 'derrick: an enemy holds the home derrick: no row, though other derricks are neutral');
    check(derrickOrderFor(taken, 'n-0', canCap, spawnOf('n-0'), () => DERRICK_NEUTRAL) === 'open', 'derrick: a capture under fog does not change the row (judged by what was seen)');
  }
  const ctrlSrc = readFileSync(join(__dirname, '..', 'controller.ts'), 'utf8');
  const capture = ctrlSrc.slice(ctrlSrc.indexOf('  captureDerrick(): void {'), ctrlSrc.indexOf('  private derrickSeenOwner('));
  check(/homeDerrick\(st\.entities, me\.spawn\)/.test(capture) && /this\.derrickSeenOwner\(home\) !== NEUTRAL_OWNER_ID\) return this\.notice/.test(capture) && /nearestDerrickByWalk\([^)]*\[home\]\)/.test(capture), 'derrick: Capture only targets the home derrick as last seen, and sends no order otherwise');
  const pick = nearestDerrickByWalk(sim.state.tiles, sim.state.width, sim.state.height, engineers, derricks);
  check(engineers.length === 1 && !!pick, `derrick: the starting Engineer has a derrick in walking reach (${engineers.length} engineers, ${derricks.length} derricks)`);
  if (pick) {
    let seq = 0;
    sim.step([{ seq: seq++, tick: sim.tick + 1, playerId: 'n-0', type: 'ATTACK', unitIds: [pick.engineer.id], targetId: pick.derrick.id } as never]);
    check(derrickOrder(sim.state.entities, 'n-0', canCap) === 'enroute', 'derrick: the sent Engineer reads as on its way');
    for (let t = 0; t < 3000 && derrickOrder(sim.state.entities, 'n-0', canCap) !== 'captured'; t++) sim.step([]);
    check(derrickOrder(sim.state.entities, 'n-0', canCap) === 'captured', `derrick: the Engineer captures the nearest derrick (${pick.steps} steps away)`);
  }
  const noEngineer = sim.state.entities.filter((e) => !(e.kind === 'unit' && e.ownerId === 'n-1' && canCap(e)));
  check(derrickOrder(noEngineer, 'n-1', canCap) === null, 'derrick: no row once the Engineer is gone');
  const btn = (id: string, owned: number): HudStructureButton => ({
    id, name: id, description: '', cost: 500, available: true, footprint: '2x2', power: 0, defence: null,
    constructing: null, constructingCount: 0, owned, permitted: true, heldBy: null,
  });
  const orders = (plant: number, derrick: 'open' | 'enroute' | 'captured' | null) =>
    renderToStaticMarkup(createElement(FieldOrders, { harvesters: 1, structures: [btn('construction_yard', 1), btn('power_plant', plant)], armyCount: 0, radar: 'no_radar', enemyDirection: null, touch: false, onBuild: () => {}, derrick, onCaptureDerrick: () => {} }));
  const before = orders(0, 'open');
  const after = orders(1, 'open');
  check(!before.includes('Oil Derrick') && after.includes('Capture the Oil Derrick with your Engineer') && />Capture</.test(after), 'derrick: the optional row with Capture shows after the first Power Plant');
  check(orders(1, 'enroute').includes(DERRICK_ENROUTE_TEXT) && !/>Capture</.test(orders(1, 'enroute')), 'derrick: on its way, no second Capture');
  check(!orders(1, 'captured').includes('Oil Derrick') && !orders(1, null).includes('Oil Derrick'), 'derrick: the row goes once captured or with no Engineer');
  check(mouseRows(false).some(([k]) => /derrick/i.test(k)) && TOUCH.some(([k]) => /derrick/i.test(k)), 'derrick: the Controls card says how to capture');
}

// --- Polish 68: touch camera (two-finger pan, fling) ---------------------------------------------
{
  // Two fingers moved together 100 px right at zoom 1: the anchor follows, so the camera moves 100 left.
  const anchor = { x: 500, y: 300 };
  const start = anchoredCamera(anchor, { x: 200, y: 150 }, 1, 400, 300);
  const moved = anchoredCamera(anchor, { x: 300, y: 150 }, 1, 400, 300);
  check(start.x === 500 && moved.x === 400 && moved.y === start.y, `touch: a two-finger drag pans (${JSON.stringify({ start, moved })})`);
  const zoomed = anchoredCamera(anchor, { x: 300, y: 150 }, 2, 400, 300);
  check(zoomed.x === 450, 'touch: zoom keeps the anchor under the midpoint');
  // A 600 px/s flick, sampled every 16 ms.
  const samples = Array.from({ length: 10 }, (_, i) => ({ x: i * 9.6, y: 0, t: 1000 + i * 16 }));
  const v = flingVelocity(samples, 1144);
  check(!!v && Math.round(v.vx) === 600 && v.vy === 0, `touch: fling velocity from the last 80 ms (${JSON.stringify(v)})`);
  check(flingVelocity(samples, 1144 + 200) === null, 'touch: a finger held still before release does not fling');
  let f = v;
  let frames = 0;
  while (f && frames < 1000) {
    f = decayFling(f, 16);
    frames++;
  }
  check(f === null && frames > 10 && frames < 200, `touch: the fling slows to a stop under ${FLING_STOP_PX_S} px/s (${frames} frames)`);
  const ctrl = readFileSync(join(__dirname, '..', 'controller.ts'), 'utf8');
  check(/ev\.touches\.length === 1\) \{\s*this\.pinch = null;/.test(ctrl) && /moved: true \};/.test(ctrl), 'touch: the finger left after a pinch pans on');
  check(/this\.fling = null;/.test(ctrl) && /!reducedMotionNow\(\)\) this\.fling = flingVelocity/.test(ctrl), 'touch: a touch catches the fling, reduced motion skips it');
  // Polish loop 69: a programmatic jump (minimap, BASE / ARMY, alerts, H, finish camera) stops the fling.
  const body = (sig: RegExp) => {
    const m = sig.exec(ctrl);
    if (!m) return '';
    const from = m.index + m[0].length;
    return ctrl.slice(from, ctrl.indexOf('\n  }\n', from));
  };
  check(/^\s*this\.fling = null;/.test(body(/private jumpCamera\(x: number, y: number\): void \{/)), 'touch: jumpCamera stops a fling first');
  for (const [name, sig] of [
    ['centerOnTile', /\n  centerOnTile\(tx: number, ty: number\): void \{/],
    ['centerOnBase', /private centerOnBase\(tx: number, ty: number\): void \{/],
    ['minimapJump', /\n  minimapJump\(mx: number, my: number, cssW: number, shift = false\): boolean \{/],
  ] as const) {
    const b = body(sig);
    check(/this\.jumpCamera\(/.test(b) && !/this\.cam\.[xy] = /.test(b), `touch: ${name} moves the camera through jumpCamera (a fling never drifts it off the spot)`);
  }
  check(/this\.fling = null;\s*this\.finishMoment = \{/.test(ctrl), 'touch: the finish camera stops a fling (its drift read as the player taking over)');
  check(/private zoomAround\([^)]*\): void \{\s*this\.fling = null;/.test(ctrl), 'touch: zooming stops a fling');
  check((ctrl.match(/this\.cam\.x = /g) ?? []).length === 4, 'touch: only jumpCamera, the finish ease, zoomAround and the touch pan set the camera directly');
}

// --- Polish loop 69: build tiles keep one height in every state (rows below never move) ---
{
  const unit = (over: Partial<HudUnitButton>): HudUnitButton => ({
    id: 'artillery', name: 'Mobile Construction Vehicle', description: '', matchup: null, warhead: null, harvester: false, cost: 900,
    available: true, producerId: 7 as HudUnitButton['producerId'], exclusive: false, queued: 0, progress: null, waitingForFunds: false,
    repeat: false, permitted: true, heldBy: null, cancellable: 0, ...over,
  });
  const struct = (over: Partial<HudStructureButton>): HudStructureButton => ({
    id: 'radar', name: 'Missile Emplacement Long', description: '', cost: 1000, available: true, footprint: '2x2', power: -40,
    defence: null, constructing: null, constructingCount: 0, owned: 0, permitted: true, heldBy: null, ...over,
  });
  const noop = () => {};
  const unitStates: Record<string, HudUnitButton> = {
    idle: unit({}),
    queued: unit({ queued: 3, progress: 0.4, cancellable: 3 }),
    locked: unit({ available: false, producerId: null, reason: 'Requires Radar Dome and a very long prerequisite' }),
    short: unit({ available: false, reason: 'Insufficient funds' }),
    held: unit({ permitted: false, heldBy: 'Held by Someone (Quartermaster)' }),
  };
  const structStates: Record<string, HudStructureButton> = {
    idle: struct({}),
    constructing: struct({ constructing: 0.5, constructingCount: 1 }),
    locked: struct({ available: false, reason: 'Requires Radar Dome' }),
    short: struct({ available: false, reason: 'Insufficient funds' }),
    defence: struct({ defence: 'Range 7' }),
    held: struct({ permitted: false, heldBy: 'Held by Someone (Engineer)' }),
  };
  const shape = (card: DeckCard, poor: boolean) => {
    const html = renderToStaticMarkup(
      createElement(BuildCard, { card, n: 1, armed: false, active: false, next: false, needed: false, credits: poor ? 0 : 5000, lowPower: false, onPick: noop, onCancel: noop, onRepeat: noop, onDetail: noop }),
    );
    const cls = /<button[^>]*data-build-card=[^>]*>/.exec(html)?.[0] ?? '';
    return { fixed: cls.includes(CARD_HEIGHT_CLASS) && cls.includes('overflow-hidden') && !/\bmin-h-/.test(cls), clamps: html.split('line-clamp-2').length - 1 };
  };
  const cards: [string, DeckCard][] = [
    ...Object.entries(unitStates).map(([name, item]): [string, DeckCard] => [`unit, ${name}`, { kind: 'unit', item }]),
    ...Object.entries(structStates).map(([name, item]): [string, DeckCard] => [`structure, ${name}`, { kind: 'structure', item }]),
  ];
  for (const [name, card] of cards) {
    const t = shape(card, name.endsWith('short'));
    check(t.fixed && t.clamps === 2, `build card (${name}): fixed height, name and status each held to two lines (${JSON.stringify(t)})`);
  }
  // The fixed height covers the tallest content: padding, price row, picture, two name lines, two status lines and the space between.
  const height = Number(/^h-\[(\d+)px\]$/.exec(CARD_HEIGHT_CLASS)?.[1] ?? 0);
  check(height >= 10 + 18 + 32 + 2 * 14 + 2 + 2 * 13, `build card: the height fits the tallest state (${height})`);
  const touchCard = (over: Partial<HudUnitButton>) =>
    renderToStaticMarkup(createElement(BuildCard, { card: { kind: 'unit', item: unit(over) }, n: 1, armed: false, active: false, next: false, needed: false, credits: 5000, lowPower: false, onPick: noop, onCancel: over.queued ? noop : undefined, onRepeat: noop, onDetail: noop }));
  for (const [name, html] of [['idle', touchCard({})], ['queued', touchCard({ queued: 2, cancellable: 2 })]] as const)
    check(/aria-label="Keep training/.test(html) && /aria-label="Cancel one/.test(html) && /pointer-coarse:pr-9/.test(html), `build card (touch, ${name}): both corner buttons keep their place, so a second tap never lands on one that just appeared`);
}

console.log(`playtest: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
