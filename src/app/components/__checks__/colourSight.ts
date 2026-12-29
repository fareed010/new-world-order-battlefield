/**
 * The sides in own / ally / enemy colours stay apart for eyes that see no green or no red, run by test:relay. Newcomers
 * play in these colours, and one man in twelve sees green and red as much the same.
 */
import { RELATION_COLORS, RELATION_MARKS, type RelationColour } from '../slotColors';

type Three = readonly [number, number, number];

/** What is left of linear red, green and blue (Machado, Oliveira and Fernandes 2009, full strength). */
const SIGHT: Readonly<Record<string, readonly [Three, Three, Three]>> = {
  'full colour': [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
};
/** Smallest distance in CIELAB that is told apart at a glance in a dot of a few pixels. */
const APART = 30;

const linear = (hex: string): Three => {
  const part = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [part(1), part(3), part(5)];
};
const seen = (c: Three, m: readonly [Three, Three, Three]) => m.map((row) => Math.min(1, Math.max(0, row[0] * c[0] + row[1] * c[1] + row[2] * c[2]))) as unknown as Three;
function lab([r, g, b]: Three): Three {
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function apart(a: string, b: string, sight: string): number {
  const [p, q] = [a, b].map((c) => lab(seen(linear(c), SIGHT[sight])));
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

let failures = 0;
const check = (ok: boolean, what: string) => {
  if (ok) return;
  failures++;
  console.error(`FAIL: ${what}`);
};

// The green and red that newcomers had until loop 177: the measure must tell that they are alike.
check(apart('#22c55e', '#ef4444', 'deuteranopia') < APART, 'the old green and red pass, so this check sees nothing');

const SIDES: readonly (readonly [RelationColour, RelationColour])[] = [['self', 'enemy'], ['ally', 'enemy'], ['self', 'ally']];
for (const [name, colours] of [['units and buildings', RELATION_COLORS], ['marks', RELATION_MARKS]] as const)
  for (const sight of Object.keys(SIGHT))
    for (const [a, b] of SIDES) {
      const d = apart(colours[a], colours[b], sight);
      check(d >= APART, `${name}, ${sight}: ${a} ${colours[a]} and ${b} ${colours[b]} are ${d.toFixed(0)} apart, not ${APART}: change RELATION_COLORS or RELATION_MARKS`);
    }

if (failures) process.exit(1);
console.log(`colour sight check passed (own, allied and enemy colours at least ${APART} apart in full colour, deuteranopia and protanopia)`);
