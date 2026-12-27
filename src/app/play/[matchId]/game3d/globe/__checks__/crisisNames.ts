/** Every lane and every country of the war map has its name, whatever the HUD and the bases cover; only a phone may leave out the ones listed for it. */
import { CHAIR_AIR, getTheatre, matchConfigFor } from '@/config/theatre';
import { SUBTILES_PER_TILE, Simulation } from '@/engine';
import type { Frame } from '../../contract';
import { CrisisLists } from '../../crisis';
import { CrisisMap } from '../crisis';
import type { Projector, Spot } from '../project';

let passed = 0;
let failed = 0;
const check = (ok: boolean, what: string) => {
  if (ok) passed++;
  else {
    failed++;
    console.error(`  FAIL ${what}`);
  }
};
type Box = readonly [x0: number, y0: number, x1: number, y1: number];

const def = getTheatre('gulf');
const sim = new Simulation(matchConfigFor({ def, matchId: 'NAMES', matchSeed: 7, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[0].countryId, chairs: CHAIR_AIR }] }));
sim.step([]);
const { state } = sim;
const nation = state.players[0].id;
const frame = { state, nowMs: 0, colorOf: () => '#4aa3ff' } as unknown as Frame;
const own = def.lanes.map((l) => l.name);
const bases = state.entities.filter((e) => e.kind === 'structure').map((e) => [e.x / SUBTILES_PER_TILE + e.tileW / 2, e.y / SUBTILES_PER_TILE + e.tileH / 2] as const);

/** The HUD of a chair with an open list, talk and three strikes under way. */
const SCREENS: readonly { w: number; h: number; bottom: number; left?: number; right?: number; hud: readonly Box[]; hidden: readonly string[] }[] = [
  { w: 1440, h: 900, bottom: 234, hidden: [], hud: [[12, 12, 434, 68], [484, 12, 957, 56], [1130, 12, 1428, 56], [1008, 72, 1428, 240], [868, 690, 1428, 888], [12, 72, 392, 480], [12, 620, 460, 684], [12, 840, 492, 888]] },
  { w: 1280, h: 720, bottom: 234, hidden: [], hud: [[12, 12, 458, 68], [528, 12, 751, 56], [970, 12, 1268, 56], [848, 72, 1268, 240], [708, 510, 1268, 708], [12, 72, 392, 600], [12, 612, 400, 648], [12, 660, 452, 708]] },
  // A phone on its side, the cards at the left: it may leave out the small countries and the open seas, never the strait.
  ...([[844, 390], [740, 360], [667, 375]] as const).map(([w, h]) => ({ w, h, bottom: 56, left: 262, right: 68, hidden: ['The Gulf', 'Gulf of Oman', 'Bahrain', 'Qatar', 'Oman', 'United Arab Emirates'], hud: [[8, 8, 205, 52], [w - 130, 8, w - 8, 52], [w - 62, 72, w - 8, 254], [8, 56, 256, 116], [8, h - 243, 256, h - 58], [8, h - 52, w - 8, h - 4]] as Box[] })),
];
for (const { w, h, bottom, left: covered = 0, right = 0, hud, hidden } of SCREENS) {
  const map = new CrisisMap(state.width, state.height);
  const theatre = new CrisisLists().read(sim, nation, [])!;
  map.chart(frame, theatre, new Uint8Array(state.width * state.height));
  const above = covered ? 56 : 72;
  const scale = Math.min((h - above - bottom) / state.height, (w - covered - right) / state.width);
  const [left, top] = [(covered + w - right) / 2 - (state.width * scale) / 2, above];
  const at = { tile: (x: number, y: number, _: number, out: Spot) => Object.assign(out, { x: left + x * scale, y: top + y * scale, shown: 1 }) } as unknown as Projector;
  const boxes: Box[] = [...hud, ...bases.map(([x, y]): Box => [left + x * scale - 8, top + y * scale - 8, left + x * scale + 8, top + y * scale + 8])];
  const told: string[] = [];
  const where = new Map<string, string>();
  const write = (text: string, x: number, y: number, size: number) => {
    const half = (text.length * size * 0.5) / 2;
    const b: Box = [x - half, y - size / 2, x + half, y + size / 2];
    if (b[0] < 0 || b[1] < 0 || b[2] > w || b[3] > h || boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) return false;
    boxes.push(b);
    told.push(text);
    where.set(text, `${Math.round(x)},${Math.round(y)}`);
    return true;
  };
  const kept = boxes.length;
  map.names(frame, theatre, at, 1, scale, write);
  const names = [...own, ...def.states.map((s) => s.name), state.players[1].techTree.country.name];
  const missing = names.filter((n) => !hidden.includes(n) && !told.some((t) => t.startsWith(n) || n.endsWith(` ${t}`) || n === t));
  check(!missing.length, `${w}x${h}: no name for ${missing.join(', ')} (written: ${told.join(", ")})`);
  // A badge that comes and goes elsewhere moves nothing; the names stay where they were.
  const before = new Map(where);
  boxes.length = kept;
  where.clear();
  boxes.push([w - 6, h - 6, w, h]);
  map.names({ ...frame, nowMs: 500 } as Frame, theatre, at, 1, scale, write);
  check([...before].every(([n, p]) => where.get(n) === p), `${w}x${h}: names moved though their places are free`);
  // A ship east of every ring takes the nearest places: what is said of a lane goes further out, never west onto another sea or country.
  const again = new CrisisMap(state.width, state.height);
  again.chart(frame, theatre, new Uint8Array(state.width * state.height));
  boxes.length = 0;
  where.clear();
  for (const l of def.lanes) {
    const [x, y, off] = [left + (l.x + 0.5) * scale, top + (l.y + 0.5) * scale, Math.max(9, l.radius * scale) + 20];
    boxes.push([x + 30, y - off, x + 36, y + off]);
  }
  again.names(frame, theatre, at, 1, scale, write);
  const strayed = def.lanes.slice(1).filter((l) => [...where].some(([t, p]) => t.startsWith(l.name) && Math.abs(Number(p.split(',')[1]) - (top + (l.y + 0.5) * scale)) > Math.max(9, l.radius * scale) + 12));
  check(!strayed.length, `${w}x${h}: ${strayed.map((l) => l.name).join(', ')} written far from its water`);
  for (const l of def.lanes) {
    const west = [...where].find(([t, p]) => t.startsWith(`${l.name} `) || t.startsWith(`${l.name}:`) ? Number(p.split(',')[0]) < left + l.x * scale - 12 : false);
    check(!west, `${w}x${h}: "${west?.[0]}" stands west of its lane`);
  }
}
console.log(`crisis names: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
