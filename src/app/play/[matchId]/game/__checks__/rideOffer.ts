/** The offer to drive: three times a battle at most, each for a short while, never in a fight; and its sign finds a free side. */
import { TICK_RATE_HZ } from '@/shared/types';
import type { Box } from '../../game3d/hudBoxes';
import { rideMarkerPlace } from '../driveHud';
import { meets } from '../keepOut';
import { RIDE_OFFERS, RIDE_OFFER_S, RideOffer } from '../rideOffer';

let failures = 0;
const check = (ok: unknown, what: string) => {
  if (ok) return;
  failures++;
  console.error(`FAIL: ${what}`);
};

/** A battle second by second: when the offer comes up and for how long. `at` says what is going on. */
function battle(seconds: number, at: (s: number) => { tank: boolean; quiet: boolean }): { from: number; for: number }[] {
  const offer = new RideOffer();
  const seen: { from: number; for: number }[] = [];
  let was = false;
  for (let tick = 0; tick < seconds * TICK_RATE_HZ; tick++) {
    const s = Math.floor(tick / TICK_RATE_HZ);
    const { tank, quiet } = at(s);
    const up = offer.up(tick, tank, quiet);
    if (up !== offer.up(tick, tank, quiet)) check(false, `asked twice at ${s} s it answers differently`);
    if (up && !quiet) check(false, `it is up in the fight at ${s} s`);
    if (up && !was) seen.push({ from: s, for: 0 });
    if (up) seen.at(-1)!.for += 1 / TICK_RATE_HZ;
    was = up;
  }
  return seen;
}
const told = (o: { from: number; for: number }[]) => o.map((x) => `${x.from} s for ${x.for.toFixed(0)}`).join(', ');

// Twelve minutes of a commander who stays above: a buggy, the first tank at 2:00, raids at 4:00 and 7:00.
const long = battle(720, (s) => ({ tank: s >= 120, quiet: !(s >= 240 && s < 270) && !(s >= 420 && s < 480) }));
check(long.length === RIDE_OFFERS, `${long.length} offers in twelve minutes: ${told(long)}`);
check(long.every((o) => o.for <= RIDE_OFFER_S + 0.1), `an offer stays too long: ${told(long)}`);
check(long[0]?.from === 0 && long[1]?.from === 120, `the first buggy and the first tank are not offered: ${told(long)}`);
check(battle(300, () => ({ tank: true, quiet: true })).length === 2, 'a tank from the start is offered once, and once more later');
check(battle(60, (s) => ({ tank: true, quiet: s >= 30 }))[0]?.from === 30, 'an offer does not wait for the end of the fight');
const broken = battle(60, (s) => ({ tank: false, quiet: s < 5 || s > 10 }));
check(broken.length === 1 && broken[0].for <= 5.1, `an offer that a fight ended comes back at once: ${told(broken)}`);

// The sign: over the unit; beside it on an upright phone whose column of view buttons stands there; never on a button.
const phone = { w: 390, h: 844 };
const column: Box = { x0: 306, y0: 331, x1: 382, y1: 513 };
const place = (x: number, y: number, taken: Box[]) => rideMarkerPlace(x, y, 1, 40, phone, taken);
check(place(150, 600, [column])?.side === 'over', 'on free ground the sign does not stand over the unit');
const beside = place(280, 430, [column]);
check(beside?.side === 'left' && !meets(beside.box, column), `beside the view buttons the sign is ${beside ? beside.side : 'not shown'}`);
check(place(60, 100, [{ x0: 0, y0: 0, x1: 200, y1: 70 }])?.side === 'right', 'at the left edge the sign does not go to the right');
check(place(200, 400, [{ x0: 0, y0: 0, x1: 390, y1: 844 }]) === null, 'the sign covers a panel');

if (failures) process.exit(1);
console.log('rideOffer: three offers at most, none in a fight, and the sign keeps off the buttons');
