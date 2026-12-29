/** The war aims at the top of the screen: each says whose it is, what it is and how far, and fits its place there. */
import { getTheatre, type AimId } from '@/config/theatre';
import { foeAimLine, ownAimLine, type AimLine } from '../aimNow';
import { aimLine } from '../decks';
import { aimWords } from '../words';

let passed = 0;
let failed = 0;
function check(ok: unknown, what: string): void {
  if (ok) passed++;
  else {
    failed++;
    console.error(`  FAIL ${what}`);
  }
}

const { sides } = getTheatre('gulf');
const said = (l: AimLine) => `${l.what}${l.state}`;
const own = (side: 0 | 1, aim: AimId, share: number, met: boolean, short: string) => said(ownAimLine({ short: aimWords(sides[side], aim).short, share, counted: aim === 'disarm', now: { met, short } }));
const foe = (side: 0 | 1, aim: AimId, share: number) => said(foeAimLine({ short: aimWords(sides[side], aim).short, share }));
const is = (got: string, want: string) => check(got === want, `"${got}" instead of "${want}"`);

is(own(0, 'coalition', 0, false, '2 of 5'), 'Our aim: coalition, 2 of 5');
is(own(0, 'coalition', 0.45, false, '4 of 5'), 'Our aim: coalition, 4 of 5');
is(own(0, 'strait', 0.45, true, 'in our hands'), 'Our aim: open strait, 45%');
is(own(1, 'strait', 0, false, 'still open'), 'Our aim: close strait, still open');
is(own(0, 'disarm', 0.4, true, '12% of 30%'), 'Our aim: disarm, 12% of 30%');
is(foe(1, 'blockade', 0.64), 'Their aim: blockade, 64%');
is(foe(0, 'strait', 0.64), 'Their aim: open strait, 64%');

/** The longest each can say (aimNow.ts); of the strait it is the side's own word. The bar of CrisisTop.tsx is measured for these. */
const LONGEST: Partial<Record<AimId, string>> = { disarm: '29% of 30%', blockade: 'trade flows', coalition: 'in 2:59', foothold: 'no post yet', expel: '10 host them' };
for (const side of [0, 1] as const)
  for (const aim of sides[side].aims) {
    const longest = own(side, aim, 0.45, false, LONGEST[aim] ?? sides[side].aimWords?.strait?.not ?? 'still open');
    check(longest.length <= 34, `too long for the own place: ${longest}`);
    // The President's card, a third of a phone wide.
    const card = aimLine({ id: aim, progress: 100 }, { short: aim === 'disarm' ? '35% of 36%' : (LONGEST[aim] ?? sides[side].aimWords?.strait?.not ?? 'still open') });
    check(card.length <= 18, `too long for the card of a phone: ${card}`);
    check(foe(side, aim, 1).length <= 29, `too long for the enemy's place: ${foe(side, aim, 1)}`);
  }

console.log(`aim lines: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
