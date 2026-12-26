/**
 * World Crisis outside the match, run by `npm run test:relay`: one press starts a match in the chosen chair with the bot in all
 * others, the choice survives a visit and a broken store, and every chair has its words.
 */
import { CHAIR_ORDER, CHAIR_AIR, CHAIR_NAVY } from '@/config/theatre';
import { Simulation } from '@/engine';
import { nationOfSeat } from '@/shared/types';
import { CHAIR_LINES, CHAIR_SHORT, CRISES, crisisChoice, crisisCountry, crisisOf, crisisSession, type CrisisChoice } from '../crisis';
import { HUMAN_PLAYER_ID } from '../skirmish';

let failures = 0;
let passed = 0;
function check(cond: unknown, what: string): void {
  if (cond) return void passed++;
  failures++;
  console.error(`  FAIL ${what}`);
}

check(CRISES.length > 0 && CRISES.every((d) => d.id !== 'proving'), 'a crisis is on offer, and the test field is not');
const kept = new Map<string, string>([['rts.crisis', '{"theatre":"gulf","side":7,"chair":3}']]);
Object.assign(globalThis, { window: { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }, addEventListener: () => {} } });
const first = crisisChoice.get();
check(first.side === 0 && first.chair === CHAIR_AIR, 'a newcomer, and whoever has a broken choice stored, sits in the air chair');
for (const def of CRISES)
  for (const side of [0, 1] as const)
    for (const chair of CHAIR_ORDER) {
      const choice: CrisisChoice = { theatre: def.id, side, chair };
      const { config, playerId, bots } = crisisSession(choice, 'Ada');
      const sim = new Simulation(config);
      const me = sim.findSeat(playerId);
      const chairs = sim.theatreView(nationOfSeat(config, playerId) ?? '')?.chairs ?? [];
      const at = `${def.id}, side ${side}, chair ${chair}`;
      check(me?.roles === chair && me.name === 'Ada' && config.theatre === def.id, `${at}: the person holds this chair and no other`);
      check(chairs.length === 8 && chairs.filter((c) => !c.bot).length === 1, `${at}: the bot holds the other seven`);
      check(config.players.length === 2 && config.players[side].countryId === crisisCountry(choice), `${at}: the chosen country`);
      check(bots.length === 0, `${at}: no nation-wide bot beside the cabinet's`);
    }
check(crisisSession(first, 'Ada').config.matchId !== crisisSession(first, 'Ada').config.matchId, 'each start is a new match');
crisisChoice.set({ theatre: CRISES[0].id, side: 1, chair: CHAIR_NAVY });
check(crisisChoice.get().side === 1 && JSON.parse(kept.get('rts.crisis') ?? '{}').chair === CHAIR_NAVY, 'side and chair are remembered');
check(crisisOf({ theatre: 'proving' }) === CRISES[0], 'a crisis that is not on offer gives way to one that is');
for (const chair of CHAIR_ORDER) {
  const { does, first: job } = CHAIR_LINES[chair] ?? {};
  check(!!does && !!job && !!CHAIR_SHORT[chair], `chair ${chair} has its words`);
  check((job ?? '').length <= 70 && (does ?? '').length <= 62, `chair ${chair}: each line can be read at a glance`);
}
check(HUMAN_PLAYER_ID === crisisSession(first, 'Ada').playerId, 'the person sits where every solo match has them');

console.log(`crisis outside the match: ${passed} passed, ${failures} failed`);
if (failures) process.exit(1);
