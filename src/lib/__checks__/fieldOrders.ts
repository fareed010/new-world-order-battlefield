/**
 * Field Orders across the newcomer matches (polish loop 62): `npm run test:relay`.
 *
 * The panel was not rendered at all once NEWCOMER_MATCHES finished operations were on record, on the
 * same match whose default difficulty first became Seasoned (lib/history defaultVsAiDifficulty), with
 * no way back in the match. Replays the play page's sequence: a newcomer who used the panel keeps it;
 * a veteran who never chose gets the folded chip; only an explicit Settings 'off' removes it.
 */
import { NEWCOMER_MATCHES, defaultVsAiDifficulty, finishedCount, type HistoryEntry } from '../history';
import { fieldOrdersMount, usedOrdersChoice } from '../fieldOrders';

function fail(msg: string): never {
  console.error(`FAIL: fieldOrders: ${msg}`);
  process.exit(1);
}

const entry = (i: number): HistoryEntry =>
  ({ id: `skirmish-${i}`, result: 'win', opponents: [{ ai: true, difficulty: 'medium' }] }) as unknown as HistoryEntry;

/** One match: how the panel mounts, and the stored choice after the player taps one of its actions. */
function playMatch(choice: boolean | null, history: HistoryEntry[], tapsAction: boolean) {
  const newcomer = finishedCount(history) < NEWCOMER_MATCHES;
  const mount = fieldOrdersMount(choice, newcomer);
  const pin = tapsAction && mount !== 'off' ? usedOrdersChoice(choice) : null;
  return { mount, choice: pin ?? choice };
}

// A newcomer who uses the panel keeps it shown through the 6th match and later.
let choice: boolean | null = null;
const history: HistoryEntry[] = [];
for (let m = 0; m < NEWCOMER_MATCHES + 3; m++) {
  const r = playMatch(choice, history, true);
  if (r.mount !== 'shown') fail(`match ${m + 1} (${history.length} finished before it) mounted Field Orders as '${r.mount}'`);
  choice = r.choice;
  history.unshift(entry(m));
}
if (choice !== true) fail(`using the panel stored ${String(choice)}, expected true`);

// The exact cliff: the first match whose default is one level up still has the orders (folded at worst).
const five = Array.from({ length: NEWCOMER_MATCHES }, (_, i) => entry(i));
const veteran = fieldOrdersMount(null, finishedCount(five) < NEWCOMER_MATCHES);
if (veteran === 'off') fail('a veteran who never chose lost Field Orders entirely (no Orders chip)');
if (veteran !== 'hidden') fail(`a veteran who never chose should start folded, got '${veteran}'`);
// That is the match whose default AI first becomes Seasoned ('normal').
if (defaultVsAiDifficulty(five.slice(1)) !== 'medium' || defaultVsAiDifficulty(five) !== 'normal')
  fail(`expected the default to step from medium to normal at ${NEWCOMER_MATCHES} finished matches`);

// Explicit choices are kept: off is off, on is on, and using the panel never overwrites them.
if (fieldOrdersMount(false, true) !== 'off' || fieldOrdersMount(false, false) !== 'off') fail('an explicit off was not respected');
if (fieldOrdersMount(true, false) !== 'shown') fail('an explicit on was not respected for a veteran');
if (usedOrdersChoice(false) !== null || usedOrdersChoice(true) !== null) fail('an explicit choice would be overwritten');

console.log('fieldOrders: a newcomer who used the panel keeps it after 5 matches; a veteran who never chose gets the folded chip; explicit choices are kept');
