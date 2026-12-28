/** "Reach" stands on its line, clear of names, marks and panels, keeps its place while that is free, and is left out where there is none. */
import { ReachLabel } from '../reachLabel';

let failed = 0;
const check = (ok: boolean, what: string) => {
  if (ok) return;
  failed++;
  console.error(`  FAIL ${what}`);
};
const view = { w: 390, h: 844 };
const line = Array.from({ length: 80 }, (_, i) => ({ x: 20 + i * 4.5, y: 300 + 60 * Math.sin(i / 13) }));
const lap = (p: { x: number; y: number }, [x0, y0, x1, y1]: number[]) => p.x - 25 < x1 && p.x + 25 > x0 && p.y - 11 < y1 && p.y + 11 > y0;
/** A country's name over the middle of the line, and a panel over its left part. */
const name = [150, 200, 260, 400];
const panel = [0, 0, 100, 844];

const label = new ReachLabel();
const bare = label.at(line, 50, view, [], 0)!;
check(Math.abs(bare.x - line[40].x) < 1, 'with nothing in the way it is not in the middle');
const at = label.at(line, 50, view, [...name, ...panel], 100)!;
check(!!at && !lap(at, name) && !lap(at, panel), `it stands on a name or a panel, at ${at?.x}, ${at?.y}`);
check(line.some((p) => p.x === at.x && p.y === at.y), 'it stands beside its line');
const later = label.at(line, 50, view, panel, 200)!;
check(later.x === at.x, 'it jumps back as soon as the name is gone');
check(label.at(line, 50, view, [0, 0, 390, 844], 300) === null, 'it is written though there is no room');
check(label.at([], 50, view, [], 400) === null, 'it is written without a line');
console.log(`reach label: ${failed} faults`);
process.exit(failed ? 1 : 0);
