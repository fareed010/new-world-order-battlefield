/** What stands on the screen while a battle loads: both sides, with the names of people where there are others; what wins; a tip that fits. */
import assert from 'node:assert/strict';
import { CAMPAIGN } from '@/config/campaign';
import { CHAIR_ORDER, CHAIR_TITLES } from '@/config/theatre/chairs';
import type { MatchConfig } from '@/shared/types';
import { loadingShare } from '@/app/play/[matchId]/loading/share';
import { battleBrief, matchup } from '../battleBrief';
import { CRISES, crisisSession } from '../crisis';

const nation = (id: string, countryId: string, slot: number, blocId?: string) => ({ id, name: countryId, slot, countryId, blocId }) as MatchConfig['players'][number];
const seat = (id: string, name: string, nationId: string, kind: 'human' | 'ai' = 'human') => ({ id, name, nationId, roles: 15, order: 0, kind }) as NonNullable<MatchConfig['seats']>[number];
const config = (players: MatchConfig['players'], more: Partial<MatchConfig> = {}) => ({ matchId: 'm', matchSeed: 0, mapId: 'deu', players, ...more }) as MatchConfig;
const [china, usa, iran, russia] = [nation('c', 'china', 0, 'e'), nation('u', 'usa', 1, 'w'), nation('i', 'iran', 2, 'e'), nation('r', 'russia', 3, 'w')];

assert.equal(matchup(config([china, usa]), 'c'), 'China vs United States');
assert.equal(matchup(config([china, usa], { seats: [seat('a', 'RAPTOR-75', 'c'), seat('b', 'VECTOR-02', 'u')] }), 'a'), 'China RAPTOR-75 vs United States VECTOR-02', 'online both sides have their names');
assert.equal(matchup(config([china, usa], { seats: [seat('a', 'RAPTOR-75', 'c'), seat('x', 'AI', 'u', 'ai')] }), 'a'), 'China vs United States', 'alone nobody needs his own name');
assert.equal(matchup(config([china, usa], { seats: [seat('a', 'A', 'c'), seat('b', 'B', 'c'), seat('d', 'D', 'c'), seat('e', 'E', 'u')] }), 'b'), 'China A, B +1 vs United States E', 'a full nation stays short');
assert.equal(matchup(config([china, usa, iran, russia], { diplomacy: 'locked' }), 'c'), 'China & Iran vs United States, Russia', 'two against two');
assert.equal(matchup(config([china, usa, iran]), 'u'), 'United States vs China, Iran');

for (const op of CAMPAIGN) assert.equal(battleBrief(config([china, usa]), 'c', { operation: op.id, hands: 'keys' }).wins, op.objective);
const tips = (hands: 'keys' | 'touch' | 'flat') => Array.from({ length: 40 }, (_, matchSeed) => battleBrief(config([china, usa], { matchSeed }), 'c', { hands }).tip);
assert(tips('keys').some((t) => /^Press V/.test(t)) && !tips('touch').some((t) => /Press|Zoom/.test(t)), 'no keys on a phone');
assert(!tips('flat').some((t) => /drive|Earth/.test(t)), 'the flat map has nothing to drive');
for (const hands of ['keys', 'touch', 'flat'] as const) for (const t of tips(hands)) assert(t.length <= 90, `too long to read while loading: ${t}`);

for (const chair of CHAIR_ORDER) {
  const { config: war, playerId } = crisisSession({ theatre: CRISES[0].id, side: 0, chair }, 'Ada');
  const { who, wins, tip } = battleBrief(war, playerId, { hands: 'keys' });
  assert(who === 'United States vs Iran' && /will to fight/.test(wins) && tip.startsWith(`${CHAIR_TITLES[chair]}: `), `chair ${chair}: ${who} / ${wins} / ${tip}`);
}

// The bar.
const seen: number[] = [];
loadingShare.subscribe(() => seen.push(loadingShare.get()));
loadingShare.reach('one', 'pressed');
assert.equal(loadingShare.coming(), 'one');
loadingShare.parts('one', 0.5);
loadingShare.reach('one', 'code');
loadingShare.parts('one', 0.2);
loadingShare.reach('one', 'open');
assert(seen.length === 3 && seen.every((s, i) => i === 0 || s > seen[i - 1]) && seen.at(-1) === 1, `it only rises: ${seen.join(' ')}`);
assert.equal(loadingShare.coming(), null, 'nothing is on its way once a battle is open');
loadingShare.reach('two', 'pressed');
assert(loadingShare.get() < 0.1, 'the next battle begins anew');
console.log('battle brief: ok');
