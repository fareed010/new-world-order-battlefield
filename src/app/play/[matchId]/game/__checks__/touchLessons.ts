/** A phone's first words, one gesture at a time. Run: npx tsx 'src/app/play/[matchId]/game/__checks__/touchLessons.ts' */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOUCH_LESSON_TEXT, TouchLessons } from '../touchLessons';

let failed = 0;
const check = (ok: boolean, what: string) => {
  if (ok) return;
  failed++;
  console.error(`FAIL: ${what}`);
};
const is = (got: unknown, want: unknown, what: string) => check(got === want, `${what}: ${String(got)}, not ${String(want)}`);

const l = new TouchLessons();
is(l.now(1, 0), 'pick', 'the first line is how to send a unit');
is(l.now(2, 1), 'send', 'with a unit in hand it asks for the ground');
is(l.now(3, 0), 'pick', 'let go of, the unit is asked for again');
l.did('send');
is(l.now(4, 1), 'drag', 'a unit sent, the next gesture');
l.did('pinch');
is(l.now(5, 1), 'drag', 'a gesture done early does not take the turn of another');
l.did('drag');
is(l.now(6, 0), 'goal', 'with no unit in hand there is nothing to let go');
is(l.now(7, 1), 'hold', 'letting go is told when a unit is held');
l.did('hold');
is(l.now(8, 0), 'goal', 'all done, what wins the battle');
is(l.now(17, 0), 'goal', 'it stands ten seconds');
is(l.now(18, 0), null, 'and goes');

const slow = new TouchLessons();
is(slow.now(0, 0), 'pick', 'nobody follows');
is(slow.now(39, 0), 'pick', 'it waits');
is(slow.now(40, 0), 'drag', 'and makes room for the next');
slow.close();
is(slow.now(41, 1), null, 'closed, nothing more is told');

for (const [name, text] of Object.entries(TOUCH_LESSON_TEXT)) check(text.length <= 52 && !/·|:/.test(text) && text !== text.toUpperCase(), `${name} is one short sentence: "${text}"`);

// The order keeps its place: nothing about the lessons hides Field orders.
const canvas = readFileSync(join(__dirname, '..', '..', 'GameCanvas.tsx'), 'utf8');
const from = canvas.indexOf('{narrow && fieldOrdersPanel && (');
const orders = canvas.slice(from, canvas.indexOf('{fieldOrdersPanel}', from));
check(orders.includes("'hidden'") && !/briefing|[lL]esson/.test(orders), 'a lesson takes the place of the first order');

if (failed) process.exit(1);
console.log('touch lessons: fine');
