/**
 * Results and defeat overlay checks (backlog M3.6), run by `npm run test:relay`. Pure: a real
 * Simulation in 'blocs' diplomacy (four nations, two blocs: A+B and C+D) next to a legacy
 * free-for-all one. Nations are defeated by destroying every entity they own (the sim's own defeat
 * rule then fires in updateVictory).
 *
 * Acceptance ("a skirmish blocs win shows both allies as winners"):
 * - While the match runs, a destroyed ally sees "Your nation has fallen. Your alliance fights on."
 * - When the other bloc falls, winnerMask holds both allies; each ally's card reads
 *   "Allied victory: <A>, <B>", the destroyed one marked eliminated; the losers' card names both.
 * - MatchStats: one row per nation with its commanders, grouped by final alliance, winners first.
 * - Legacy free-for-all: Victory / Defeat / Draw copy and the flat scoreboard are unchanged.
 */
import { ABANDON_GRACE, Simulation } from '@/engine';
import { RELAY_SEAT_ID, type GameCommand, type MatchConfig } from '@/shared/types';
import { CatchUpFeed, FeedReporter } from '../feedReporter';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { aiDisplayName, splitAiName } from '@/shared/aiNames';
import { FINALE_MS, Finale } from '../finale';
import { emblemPlace } from '../victoryBanner';
import { battleAwards, drivenKills, driverRank, emptyCareer, emptyTally, medalProgress, validCareer, withBattle, type BattleTally } from '@/lib/career';
import type { HistoryEntry } from '@/lib/history';
import { HighlightLog, defeatTip, highlightCards, personalChallenge } from '../highlights';
import { allianceFightsOn, bestColumnValues, defeatCopy, finishedCopy, groupMatchStats, lossReason, matchStatsRows, rowStatus, shownCommanders, winnerNames } from '../results';

let failures = 0;
let passed = 0;
function check(cond: unknown, msg: string) {
  if (cond) passed++;
  else {
    failures++;
    console.error(`  FAIL ${msg}`);
  }
}

// The winner's emblem is whole in the picture or not there at all: a country in the middle, over an edge, and outside.
for (const [land, shown] of [
  [{ x0: 500, y0: 300, x1: 800, y1: 500 }, true],
  [{ x0: -400, y0: -300, x1: 1900, y1: 1200 }, true],
  [{ x0: 920, y0: 200, x1: 1900, y1: 980 }, false],
  [{ x0: 100, y0: 610, x1: 700, y1: 1300 }, false],
  [{ x0: 1500, y0: 300, x1: 1800, y1: 500 }, false],
] as const) check((emblemPlace(land, 1440, 810) !== null) === shown, `the winner's emblem over a country at ${land.x0}, ${land.y0} is ${shown ? 'missing' : 'cut off'}`);

const [A, B, C, D] = ['n-a', 'n-b', 'n-c', 'n-d'];
const NATIONS = [
  { id: A, name: 'Alpha', slot: 0, countryId: 'usa', blocId: 'x' },
  { id: B, name: 'Bravo', slot: 1, countryId: 'united_kingdom', blocId: 'x' },
  { id: C, name: 'Charlie', slot: 2, countryId: 'china', blocId: 'y' },
  { id: D, name: 'Delta', slot: 3, countryId: 'russia', blocId: 'y' },
];
const config = (blocs: boolean): MatchConfig => ({
  matchId: blocs ? 'RESULTS-BLOCS' : 'RESULTS-FFA',
  matchSeed: 777,
  tickRateHz: 20,
  inputDelayTicks: 3,
  mapId: 'random',
  players: blocs ? NATIONS : NATIONS.map(({ id, name, slot, countryId }) => ({ id, name, slot, countryId })),
  ...(blocs ? { diplomacy: 'blocs' as const } : {}),
});

function makeSim(blocs: boolean) {
  const sim = new Simulation(config(blocs));
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) sim.step([]);
  };
  step(5);
  /** Destroy every entity of `nation`; the next step's victory check defeats it. */
  const destroy = (nation: string) => {
    for (const e of sim.state.entities) if (e.ownerId === nation) e.hp = 0;
    step(2);
  };
  return { sim, step, destroy };
}

const color = (p: { slot: number }) => `#slot${p.slot}`;
const country = (sim: Simulation, id: string) => sim.state.players.find((p) => p.id === id)!.techTree.country.name;

// --- Blocs: allied victory ------------------------------------------------------------------------
{
  const { sim, destroy } = makeSim(true);
  const nameA = country(sim, A);
  const nameB = country(sim, B);
  check(sim.isAllied(A, B) && sim.isAllied(C, D) && !sim.isAllied(A, C), 'blocs: starting alliances A+B and C+D');
  check(!allianceFightsOn(sim, B) && defeatCopy(sim, B).title === 'Defeat', 'blocs: nobody has fallen yet');

  destroy(B);
  check(sim.state.phase === 'running', 'blocs: losing one ally does not end the match');
  check(sim.state.players[1].defeated, 'blocs: B defeated');
  check(allianceFightsOn(sim, B), 'blocs: B sees its alliance fight on');
  const fallen = defeatCopy(sim, B);
  check(fallen.body.startsWith('Your nation has fallen. Your alliance fights on.'), `blocs: fights-on copy (${fallen.body})`);
  check(fallen.body.includes(nameA) && fallen.tone === 'neutral', 'blocs: fights-on copy names the living ally, neutral tone');
  check(!allianceFightsOn(sim, A), 'blocs: a living nation is not "fallen"');

  // Mid-match scoreboard (the defeat card shows it): B defeated, nobody a winner yet.
  const mid = matchStatsRows(sim, B, color, 1000);
  check(mid[1].defeated && !mid[1].isWinner && !mid[1].eliminated, 'blocs: mid-match B is defeated, not yet a winner');

  destroy(C);
  check(sim.state.phase === 'running', 'blocs: one enemy left, match runs');
  destroy(D);
  check(sim.state.phase === 'finished', 'blocs: the match ends when the other bloc falls');
  check(sim.state.winnerMask === 0b0011, `blocs: winnerMask holds both allies (${sim.state.winnerMask})`);
  check(sim.state.winnerId === A, 'blocs: winnerId is the lowest-index winner');
  check(winnerNames(sim).join('|') === `${nameA}|${nameB}`, 'blocs: winner names in index order');
  check(!allianceFightsOn(sim, B), 'blocs: no fights-on overlay once finished');

  const a = finishedCopy(sim, A, 'Alpha & Bravo');
  check(a.title === 'Allied victory' && a.tone === 'win' && !a.eliminated, 'blocs: A sees an allied victory');
  check(a.body.startsWith(`Allied victory: ${nameA}, ${nameB}`), `blocs: A copy names both allies (${a.body})`);
  const b = finishedCopy(sim, B, 'Alpha & Bravo');
  check(b.title === 'Allied victory' && b.tone === 'win' && b.eliminated, 'blocs: B wins too, marked eliminated');
  check(b.body.startsWith(`Allied victory: ${nameA}, ${nameB}`), 'blocs: B copy names both allies');
  const c = finishedCopy(sim, C, 'Alpha & Bravo');
  check(c.title === 'Defeat' && c.tone === 'loss' && c.body.includes(`Allied victory: ${nameA}, ${nameB}`), 'blocs: C sees a defeat naming both winners');

  const rows = matchStatsRows(sim, A, color, 1000);
  check(rows.length === 4, 'blocs: one row per nation');
  check(rows[0].isWinner && rows[1].isWinner && !rows[2].isWinner && !rows[3].isWinner, 'blocs: both allies are winners in the scoreboard');
  check(!rows[0].eliminated && rows[1].eliminated, 'blocs: only the destroyed ally is marked eliminated');
  check(rowStatus(rows[0]) === 'winner' && rowStatus(rows[1]) === 'eliminated' && rowStatus(rows[2]) === 'defeated', 'blocs: one status per row; a fallen winner reads eliminated, not winner too (playtest 11)');
  check(rows[0].isLocal && !rows[1].isLocal, 'blocs: local row');
  check(rows.every((r, i) => r.commanders.length >= 1 && r.color === `#slot${i}`), 'blocs: every nation lists its commanders');

  const groups = groupMatchStats(rows, true);
  check(groups.length === 2, `blocs: two final alliances (${groups.length})`);
  check(groups[0].isWinner && groups[0].rows.map((r) => r.id).join() === `${A},${B}`, 'blocs: the winning alliance comes first');
  check(!groups[1].isWinner && groups[1].rows.map((r) => r.id).join() === `${C},${D}`, 'blocs: the losing alliance second');
  check(groups[0].label === `Alliance: ${nameA}, ${nameB}`, `blocs: alliance header (${groups[0].label})`);
}

// --- Feed report: an alliance victory names every winning nation (backlog M5.1) ----------------------
{
  const { sim, destroy } = makeSim(true);
  const reporter = new FeedReporter();
  reporter.observe(sim.state);
  for (const n of [D, B, C]) destroy(n);
  const over = reporter.observe(sim.state).find((e) => e.kind === 'match_over');
  check(
    over?.kind === 'match_over' && over.winnerId === A && JSON.stringify(over.winnerIds) === JSON.stringify([A, B].sort()),
    `feed: match_over names both allies, sorted (${JSON.stringify(over)})`,
  );
  const ffa = makeSim(false);
  const r2 = new FeedReporter();
  r2.observe(ffa.sim.state);
  for (const n of [B, C, D]) ffa.destroy(n);
  const over2 = r2.observe(ffa.sim.state).find((e) => e.kind === 'match_over');
  check(over2?.kind === 'match_over' && JSON.stringify(over2.winnerIds) === JSON.stringify([A]), 'feed: a free-for-all win names one nation');
}

// --- Reload rejoin: the replay's match_over / player_defeated are sent once caught up (polish 37) ----
{
  const { sim, destroy } = makeSim(false);
  const reporter = new FeedReporter();
  const feed = new CatchUpFeed();
  feed.replayed(reporter.observe(sim.state));
  for (const n of [B, C, D]) destroy(n);
  const seen = reporter.observe(sim.state);
  feed.replayed(seen);
  const kept = feed.drain();
  check(kept.some((e) => e.kind === 'match_over'), `catch-up: the replayed match_over is kept (${JSON.stringify(kept)})`);
  check(kept.filter((e) => e.kind === 'player_defeated').length === seen.filter((e) => e.kind === 'player_defeated').length, 'catch-up: every replayed player_defeated is kept');
  check(kept.every((e) => e.kind === 'match_over' || e.kind === 'player_defeated'), 'catch-up: in-match moments (structures, superweapons) are dropped');
  check(feed.drain().length === 0, 'catch-up: drained once');
}

// --- Blocs: a solo winner among alliances is labelled unaligned --------------------------------------
{
  const rows = [
    { id: 'x', allianceId: 2, isWinner: false, countryName: 'X' },
    { id: 'y', allianceId: 0, isWinner: true, countryName: 'Y' },
    { id: 'z', allianceId: 2, isWinner: false, countryName: 'Z' },
  ] as unknown as Parameters<typeof groupMatchStats>[0];
  const g = groupMatchStats(rows, true);
  check(g[0].label === 'Unaligned: Y' && g[0].isWinner, 'grouping: solo winner first, labelled unaligned');
  check(g[1].label === 'Alliance: X, Z', 'grouping: rows keep index order inside a group');
  // Playtest 11: a lone nation from a starting bloc is labelled with its bloc, not 'Unaligned'.
  const blocRows = [
    { id: 'p', allianceId: 0, isWinner: false, countryName: 'Iran', blocName: 'Eurasian Partnership' },
    { id: 'q', allianceId: 0, isWinner: false, countryName: 'Brazil', blocName: null },
    { id: 'u', allianceId: 2, isWinner: true, countryName: 'United Kingdom', blocName: 'Atlantic–Pacific Partnership' },
  ] as unknown as Parameters<typeof groupMatchStats>[0];
  check(groupMatchStats(blocRows, true)[0].label === 'Atlantic–Pacific Partnership: United Kingdom', 'grouping: a lone bloc nation is labelled with its starting bloc');
}

// --- Commander display ------------------------------------------------------------------------------
check(shownCommanders({ name: 'Alpha', commanders: ['Alpha'] }).length === 0, 'commanders: hidden when the only seat carries the nation name');
check(shownCommanders({ name: 'Alpha', commanders: ['Ana', 'Ben'] }).join() === 'Ana,Ben', 'commanders: shared nation lists every seat');

// --- Legacy free-for-all: unchanged copy and flat table ----------------------------------------------
{
  const { sim, destroy } = makeSim(false);
  check(!sim.isAllied(A, B), 'ffa: nobody allied');
  destroy(B);
  check(!allianceFightsOn(sim, B), 'ffa: no fights-on overlay');
  const d = defeatCopy(sim, B);
  check(d.title === 'Defeat' && d.tone === 'loss' && d.body === 'Your forces have been destroyed. Keep watching, or move on.', 'ffa: plain defeat card');
  destroy(C);
  destroy(D);
  check(sim.state.phase === 'finished' && sim.state.winnerMask === 0b0001, 'ffa: A wins alone');
  const a = finishedCopy(sim, A, 'Alpha');
  check(a.title === 'Victory' && a.body === 'All enemy forces have been eliminated.' && !a.eliminated, 'ffa: victory copy unchanged');
  const c = finishedCopy(sim, C, 'Alpha');
  // Playtest 6: the defeat card says why (the base fell and was not rebuilt), then who won.
  check(c.title === 'Defeat' && c.body === 'Your base fell and no new one was built. Alpha controls the battlefield.', `ffa: defeat copy says why (${c.body})`);
  check(lossReason({ defeated: true, abandonedAtTick: 40, baseLostAtTick: 10 }) === 'Your nation left the battle. ', 'loss reason: a nation that left says so');
  check(lossReason({ defeated: false, abandonedAtTick: -1, baseLostAtTick: 10 }) === '', 'loss reason: none while alive');
  const rows = matchStatsRows(sim, A, color, 1000);
  check(rows.every((r) => shownCommanders(r).length === 0), 'ffa: one seat per nation, no commander line');
  check(rows.every((r) => !r.eliminated), 'ffa: nobody eliminated-but-winning');
  const g = groupMatchStats(rows, false);
  check(g.length === 1 && g[0].label === null && g[0].rows.length === 4, 'ffa: flat headerless scoreboard');
}

// --- Draw -----------------------------------------------------------------------------------------
{
  const { sim, step } = makeSim(false);
  for (const e of sim.state.entities) e.hp = 0;
  step(2);
  check(sim.state.phase === 'finished' && sim.state.winnerMask === 0, 'draw: everyone destroyed');
  const d = finishedCopy(sim, A, null);
  check(d.title === 'Draw' && d.tone === 'neutral' && d.body === 'No commander survived.', 'draw: copy unchanged');
}

// --- Abandonment: the opponent's every commander left (playtest: 'eliminated' was wrong) ---------------
{
  const sim = new Simulation({ ...config(false), matchId: 'RESULTS-ABANDON', players: config(false).players.slice(0, 2) });
  sim.step([]);
  sim.step([{ type: 'SEAT_LEFT', playerId: RELAY_SEAT_ID, seat: B } as GameCommand]);
  for (let i = 0; i < ABANDON_GRACE + 5 && sim.state.phase === 'running'; i++) sim.step([]);
  check(sim.state.phase === 'finished' && sim.state.winnerMask === 0b01, 'abandon: A wins once B forfeits');
  const a = finishedCopy(sim, A, 'Alpha');
  check(a.title === 'Victory' && a.body === 'Your opponents abandoned the battle.', 'abandon: victory copy says the opponent left');
}

// --- Surrender (playtest 3): a deliberate leave ends a 1v1 at once, not after ABANDON_GRACE -------------
{
  const sim = new Simulation({ ...config(false), matchId: 'RESULTS-SURRENDER', players: config(false).players.slice(0, 2) });
  sim.step([]);
  sim.step([{ type: 'SEAT_LEFT', playerId: RELAY_SEAT_ID, seat: B, surrender: true } as GameCommand]);
  check(sim.state.phase === 'finished' && sim.state.winnerMask === 0b01, 'surrender: A wins on the same tick');
  const a = finishedCopy(sim, A, 'Alpha');
  check(a.title === 'Victory' && a.body === 'Your opponents abandoned the battle.', `surrender: victory copy says the opponent left (${a.body})`);
}

// --- Key entities (playtest 3): a lone unarmed unit does not keep a nation alive --------------------------
{
  const { sim, step } = makeSim(false);
  const own = sim.state.entities.filter((e) => e.ownerId === B);
  const straggler = own.find((e) => e.kind === 'unit' && e.typeId !== 'mcv')!;
  straggler.typeId = 'harvester';
  check(!sim.isKeyEntity(straggler), 'key entities: a harvester is not key');
  for (const e of own) if (e !== straggler) e.hp = 0;
  step(2);
  check(sim.state.players[1].defeated, 'key entities: B with only a harvester is defeated');
  check(!sim.state.entities.some((e) => e.ownerId === B && e.kind === 'unit' && e.hp > 0), 'key entities: the straggler is removed');
  // An MCV alone still keeps a nation alive (it can rebuild).
  const { sim: sim2, step: step2 } = makeSim(false);
  for (const e of sim2.state.entities) if (e.ownerId === C && e.typeId !== 'mcv') e.hp = 0;
  step2(2);
  check(!sim2.state.players[2].defeated, 'key entities: an MCV alone keeps the nation alive');
}

// --- Polish 25: a column tied across every nation highlights nothing ------------------------------------
{
  const row = (id: string, unitsKilled: number, unitsLost: number, harvested: number) =>
    ({ id, unitsKilled, unitsLost, harvested }) as unknown as Parameters<typeof bestColumnValues>[0][number];
  const rows = [row('a', 0, 3, 0), row('b', 0, 1, 0), row('c', 0, 1, 500)];
  const best = bestColumnValues(rows, ['unitsKilled', 'unitsLost', 'harvested'] as const, (k) => k === 'unitsLost');
  check(Number.isNaN(best.get('unitsKilled')), 'scoreboard: all-zero kills highlight nobody');
  check(best.get('unitsLost') === 1, 'scoreboard: fewest losses still highlighted');
  check(best.get('harvested') === 500, 'scoreboard: the top harvester highlighted');
  const tied = bestColumnValues([row('a', 2, 2, 0), row('b', 2, 2, 0)], ['unitsKilled', 'unitsLost'] as const, (k) => k === 'unitsLost');
  check(Number.isNaN(tied.get('unitsKilled')) && Number.isNaN(tied.get('unitsLost')), 'scoreboard: a full tie highlights nobody');
}

// Polish loop 68: AI names in the results table and the Players drawer show the call sign as the
// name (a long 'Sentinel · Recruit partner AI' wrapped to three lines under its colour dot, and two
// columns cut every name off); the level moves to the country line / title.
{
  const n = splitAiName(aiDisplayName(4, 'easy', true));
  check(n.callSign === 'Sentinel' && n.level === 'Recruit partner AI', `splitAiName: call sign and level (${JSON.stringify(n)})`);
  check(splitAiName('A · B').level === null && splitAiName('FROSTBITE').callSign === 'FROSTBITE', 'splitAiName: a human name stays whole');
  const dir = path.join(__dirname, '..', '..');
  const stats = readFileSync(path.join(dir, 'MatchStats.tsx'), 'utf8');
  const css = readFileSync(path.join(dir, 'hud', 'message.css'), 'utf8');
  check(/splitAiName\(r\.name\)/.test(stats) && /data-local=\{r\.isLocal/.test(stats) && /className="hud-score-name /.test(stats), 'MatchStats: the call sign is the name, and the own row says so to the style sheet');
  check(/\.hud-score-name \{[^}]*position: sticky;[^}]*var\(--mine, var\(--panel-solid\)\)/.test(css) && /\[data-local\] \{\s*--mine: var\(--lit\);/.test(css), 'MatchStats: the name stays while the figures pass under it, solid, in the own row tinted as the rest of it');
  const players = readFileSync(path.join(dir, 'hud', 'PlayersDrawer.tsx'), 'utf8');
  check(/<ul aria-label="Players"/.test(players) && /splitAiName\(/.test(players) && !/grid-cols-2/.test(players), 'Players drawer: one row per nation, AI call sign as the name');
}

// Loop 43: the results card names the best kill, the longest shot and the driven kills, from a real simulated shot.
{
  const { sim, step } = makeSim(false);
  const [me, foe] = sim.state.players;
  const log = new HighlightLog(sim, me.id, me.id);
  const S = 256;
  const gun = sim.state.entities.find((e) => e.ownerId === me.id && e.kind === 'unit' && sim.getUnitDef(e)?.weapon)!;
  const prey = sim.state.entities.find((e) => e.ownerId === foe.id && e.kind === 'unit')!;
  for (const e of sim.state.entities) if (e.kind === 'unit' && e !== gun && e !== prey) e.hp = 0;
  step();
  log.afterStep();
  prey.x = prey.prevX = gun.x + 3 * S;
  prey.y = prey.prevY = gun.y;
  prey.hp = 1;
  gun.order = 'attack';
  gun.targetId = prey.id;
  for (let i = 0; i < 200 && gun.kills === 0; i++) {
    step();
    log.afterStep();
  }
  const { best, longest, driven } = log.result;
  const name = sim.getUnitDef(prey)!.name;
  check(gun.kills === 1 && best?.victim === name && best.unit === sim.getUnitDef(gun)!.name, `highlights: the kill is named (${JSON.stringify(best)})`);
  check(!!longest && longest.tiles >= 1 && longest.tiles <= 8 && driven === 0, 'highlights: the shot has its length, and nobody drove');
  check(!highlightCards(log.result).some((c) => c.value === '0'), 'highlights: a nought is no highlight (the next challenge invites to drive)');
  const sea = highlightCards(log.result, { strike: { what: '6 drones', target: 'Kharg terminal', km: 410, fate: 'destroyed' }, chairs: 0 });
  check(sea[0].label === 'Best strike' && sea[0].detail === '6 drones from 410 km away: destroyed' && !sea.concat(highlightCards(log.result, { strike: null, chairs: 0 })).some((c) => c.label === 'Longest shot'), 'highlights: a World Crisis has its best strike, not the longest shot');
  const carrier = { unit: 'Submarine', victim: 'Carrier', cost: 9_000, tiles: 4, driven: false };
  const tank = { unit: 'Heavy Tank', victim: 'Rifleman', cost: 100, tiles: 4, driven: false };
  const cabinet = { best: carrier, longest: null, byDuty: new Map([[16, carrier], [8, tank]]), driven: 0, drove: false, tally: emptyTally() };
  const killed = (chairs: number) => highlightCards(cabinet, { strike: null, chairs }).find((c) => c.label === 'Best kill')?.value;
  check(killed(8) === 'Rifleman' && killed(16) === 'Carrier' && killed(24) === 'Carrier' && killed(1) === undefined, 'highlights: the best kill of a minister is by the units of his own chair');
  check(highlightCards({ best: null, longest: null, byDuty: new Map(), driven: 0, drove: false, tally: emptyTally() }).length === 0, 'highlights: a match without a kill shows none');
  check(personalChallenge({ ...log.result, driven: 5 }).includes('10 driven kills'), 'challenge: one step beyond what was reached');
  const tallied = log.result.tally.units[gun.typeId];
  check(tallied?.kills === 1 && tallied.driven === 0 && log.result.tally.tiles === 0, 'tally: a kill nobody drove goes to the army alone');
  const row = matchStatsRows(sim, me.id, color, 1000);
  check(defeatTip({ ...row[0], structuresBuilt: 0 }, row, log.result).includes('Field orders'), 'tip: no building at all');
  check(defeatTip({ ...row[0], structuresBuilt: 5 }, row, log.result, 4000).includes('$4,000 sat unspent'), 'tip: money that was never spent');
  check(defeatTip({ ...row[0], structuresBuilt: 5, structuresKilled: 0, unitsKilled: 2, unitsBuilt: 40 }, row, log.result).includes('press Attack'), 'tip: never attacked');
  check(defeatTip({ ...row[0], structuresBuilt: 5, structuresKilled: 1, harvested: 1000 }, [row[0], { ...row[1], harvested: 9000 }], log.result).includes('refinery'), 'tip: out-earned');
}

// Loop 60: a unit really driven to a kill counts its road and its kill; the same unit flown by Airlift adds no road.
for (const armed of [true, false]) {
  const { sim } = makeSim(false);
  const [me, foe] = sim.state.players;
  const log = new HighlightLog(sim, me.id, me.id);
  const S = 256;
  const gun = sim.state.entities.find((e) => e.ownerId === me.id && e.kind === 'unit' && sim.getUnitDef(e)?.category === 'vehicle' && sim.getUnitDef(e)?.weapon)!;
  const prey = sim.state.entities.find((e) => e.ownerId === foe.id && e.kind === 'unit' && e.typeId === 'mcv')!;
  for (const e of sim.state.entities) if (e.kind === 'unit' && e !== gun && e !== prey) e.hp = 0;
  const step = (command: object) => {
    sim.step([{ playerId: me.id, seq: 0, tick: sim.tick + 1, ...command } as unknown as GameCommand]);
    log.afterStep();
  };
  const from = { x: gun.x, y: gun.y };
  for (let i = 0; i < 40; i++) step({ type: 'DRIVE', unitId: gun.id, heading: 0, throttle: 1 });
  const road = log.result.tally.tiles;
  const crow = Math.hypot(gun.x - from.x, gun.y - from.y) / S;
  check(crow > 1 && road > crow - 1.5 && road < crow * 1.5 + 1, `tally: the road driven is the road moved (${road} for ${crow.toFixed(1)})`);
  prey.x = prey.prevX = gun.x + 3 * S;
  prey.y = prey.prevY = gun.y;
  prey.hp = 1;
  if (armed) prey.typeId = 'heavy_tank';
  for (let i = 0; i < 80 && gun.kills === 0; i++) step({ type: 'FIRE_AT', unitId: gun.id, aim: prey.id });
  const { tally } = log.result;
  check(gun.kills === 1 && tally.units[gun.typeId]?.driven === 1 && tally.longShot >= 2, `tally: the driven kill is counted (${JSON.stringify(tally)})`);
  const times = Math.floor(sim.getUnitDef(prey)!.cost / sim.getUnitDef(gun)!.cost);
  check(times >= 2 && tally.upset === (armed ? times : 0), `tally: only an armed victim is against the odds (${tally.upset} of ${times})`);
  gun.x = gun.prevX = from.x + 12 * S;
  step({ type: 'DRIVE', unitId: gun.id, heading: 0, throttle: 0 });
  check(tally.tiles <= road + 1, 'tally: a flight is not a drive');
}

// Loop 60: the driving record adds each battle once, however often it is reported, and names what is new.
{
  const entry = (id: string, result: HistoryEntry['result'], more: Partial<HistoryEntry> = {}): HistoryEntry => ({
    id, at: 1, mode: 'skirmish', mapId: id, countryId: 'usa', result, durationS: 600, opponents: [{ name: 'AI', countryId: 'china', ai: true, difficulty: 'easy' }], squad: [], ...more,
  });
  const tank = (driven: number, kills = driven): BattleTally => ({ units: { light_tank: { name: 'Light Tank', category: 'vehicle', kills, driven } }, tiles: driven * 10, longShot: 3, upset: 0 });
  const none = emptyCareer();
  const left = withBattle(none, { entry: entry('a', 'abandoned'), tally: tank(4, 6), base: { structuresBuilt: 9, structuresLost: 1 } }, 5);
  const done = withBattle(left, { entry: entry('a', 'win'), tally: tank(11, 14), base: { structuresBuilt: 9, structuresLost: 1 } }, 9);
  const again = withBattle(done, { entry: entry('a', 'win'), tally: tank(2, 3), base: { structuresBuilt: 9, structuresLost: 1 } }, 12);
  check(drivenKills(none) === 0 && drivenKills(left) === 4 && drivenKills(done) === 11 && drivenKills(again) === 11 && again.units.light_tank.kills === 14 && again.tiles === 110, 'career: a battle reported three times counts once, at its fullest');
  check(!left.medals.victory && !!done.medals.victory && !!done.medals.hot_seat && !done.medals.unbroken && done.medals.first_trigger?.at === 5 && again.medals.victory?.at === 9, 'career: medals come from the real result, once, and keep their day');
  const won = battleAwards(done, 'a')!;
  check(won.promoted && won.rank.name === 'Senior Driver' && won.units[0].level.name === 'Skilled' && won.units[0].raised && won.medals.length === 3, `career: the results card names the medals, the rank and the mastery (${JSON.stringify(won)})`);
  const next = withBattle(done, { entry: entry('b', 'win', { opponents: [{ name: 'AI', countryId: 'china', ai: true, difficulty: 'hard' }] }), tally: tank(1), base: { structuresBuilt: 5, structuresLost: 0 } }, 20);
  const b = battleAwards(next, 'b')!;
  check(!b.promoted && !b.units[0].raised && b.medals.join() === 'unbroken,ruthless', `career: only what is new is told (${b.medals.join()})`);
  check(battleAwards(withBattle(next, { entry: entry('c', 'loss'), tally: emptyTally(), base: { structuresBuilt: 4, structuresLost: 3 } }, 30), 'c') === null, 'career: a battle that earned nothing says nothing');
  check(medalProgress('five_fronts', next)?.have === 2 && medalProgress('hot_seat', next) === null, 'career: progress only where it adds up over battles');
  check(driverRank(0).name === 'Cadet' && driverRank(150).next === null, 'career: the first and the last rank');
  check(JSON.stringify(validCareer(JSON.parse(JSON.stringify(next)))) === JSON.stringify(next), 'career: survives a reload unchanged');
  const bad = validCareer({ units: { x: { name: 3 }, y: { name: 'Y', category: 'vehicle', kills: -4, driven: 1e99 } }, tiles: 'far', medals: { victory: true, fake: { at: 1, match: 'z' } }, battles: [null, 7] });
  check(!!bad && drivenKills(bad) === 0 && bad.tiles === 0 && !Object.keys(bad.medals).length && !bad.battles.length, 'career: damaged storage reads as nothing earned');
}

// Loop 43: the picture's clock slows for the last explosion, never runs back, and has caught up before the results show.
for (const skipAt of [Infinity, 1200]) {
  let climbs = 0;
  const finale = new Finale(1000, { x: 4, y: 4 }, 0, true, () => climbs++);
  const view = { globeBlend: 0 } as Parameters<Finale['step']>[1];
  let [last, back, slowest] = [1000, false, 0];
  for (let t = 1000; t <= 1000 + FINALE_MS; t += 16) {
    if (t - 1000 >= skipAt) finale.skip();
    const seen = finale.tell(t);
    back ||= seen < last;
    slowest = Math.max(slowest, t - seen);
    last = seen;
    finale.step(t, view);
  }
  check(!back && slowest > 700 && finale.at(5000) === 5000, `finale: slows by ${Math.round(slowest)} ms and catches up${skipAt < Infinity ? ' when skipped' : ''}`);
  check(climbs === 1 && view.orbit === null, 'finale: rises once, and lets go of the explosion');
}

console.log(`results: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
