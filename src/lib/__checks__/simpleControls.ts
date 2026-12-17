/**
 * Desktop control scheme (polish loop 49): `npm run test:relay`.
 *
 * The newcomer default (Simple controls) ends after NEWCOMER_MATCHES finished operations. A player who
 * gave orders with it had the store left at null, so on their 6th match left-click silently switched
 * to Classic. Replays the play page's sequence: the first order pins the scheme in effect.
 */
import { NEWCOMER_MATCHES, finishedCount, type HistoryEntry } from '../history';
import { learnedChoice, simpleControlsOn } from '../simpleControls';

function fail(msg: string): never {
  console.error(`FAIL: simpleControls: ${msg}`);
  process.exit(1);
}

const entry = (i: number): HistoryEntry => ({ id: `skirmish-${i}`, result: 'win' }) as HistoryEntry;

/** One match on a desktop: the scheme in effect, and the stored choice after the first order. */
function playMatch(choice: boolean | null, history: HistoryEntry[]): { simple: boolean; choice: boolean | null } {
  const newcomer = finishedCount(history) < NEWCOMER_MATCHES;
  const simple = simpleControlsOn(choice, newcomer);
  const pin = learnedChoice(choice, simple);
  return { simple, choice: pin ?? choice };
}

// A new player: Simple controls on for every match, including the 6th and later.
let choice: boolean | null = null;
const history: HistoryEntry[] = [];
for (let m = 0; m < NEWCOMER_MATCHES + 3; m++) {
  const r = playMatch(choice, history);
  if (!r.simple) fail(`match ${m + 1} (${history.length} finished before it) switched a Simple-controls player to Classic`);
  choice = r.choice;
  history.unshift(entry(m));
}
if (choice !== true) fail(`the learned scheme was stored as ${String(choice)}, expected true`);

// The exact case: 5 finished entries, choice pinned by the earlier matches: still Simple.
const five = Array.from({ length: NEWCOMER_MATCHES }, (_, i) => entry(i));
if (!simpleControlsOn(true, finishedCount(five) < NEWCOMER_MATCHES)) fail('5 finished matches with Simple pinned gave Classic');

// A veteran with no choice is pinned to Classic the same way; an explicit choice is never overwritten.
if (learnedChoice(null, false) !== false) fail('a veteran with no choice was not pinned to Classic');
if (learnedChoice(false, true) !== null || learnedChoice(true, false) !== null) fail('an explicit choice would be overwritten');

console.log('simpleControls: the first order pins the scheme; a Simple player stays Simple after 5 matches; choices are kept');
