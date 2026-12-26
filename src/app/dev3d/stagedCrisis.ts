/**
 * A war in the air for the workbench (`/dev3d?theatre=gulf&staged=1`): flights of every kind with the speeds of the rules, on
 * a timetable that repeats, laid over what `sim.theatreView` answers. Pictures and budgets then need no match that happens to
 * have them all at once.
 */
import type { FlightKind } from '@/config/theatre';
import { SUBTILES_PER_TILE, type Entity, type Simulation } from '@/engine';
import type { CrisisFlight, Intercept } from '../play/[matchId]/game3d/crisis';

const SPEED: Readonly<Record<FlightKind, number>> = { drone: 34, cruise: 72, ballistic: 128, hypersonic: 200, recon_drone: 44, strike_jet: 88, fighter: 104, raid_helo: 52 };
const BATTERY_REACH: Readonly<Record<string, number>> = { sam_point: 5, sam_medium: 12, sam_long: 22, fleet_anchorage: 22, carrier: 22, destroyer: 12 };
const READY = 80;
const PATROL = 600;

/** [kind, side, count, from, to, ticks after the start, ticks to the next] */
type Entry = readonly [FlightKind, 0 | 1, number, readonly [number, number], readonly [number, number], number, number];
const TIMETABLE: readonly Entry[] = [
  ['ballistic', 1, 6, [67, 58], [85, 146], 0, 520],
  ['ballistic', 1, 4, [118, 85], [176, 157], 140, 620],
  ['drone', 1, 20, [120, 86], [192, 166], 0, 900],
  ['drone', 1, 12, [69, 59], [81, 132], 40, 760],
  ['cruise', 0, 12, [172, 155], [139, 121], 30, 420],
  ['cruise', 0, 8, [90, 127], [86, 25], 60, 640],
  ['cruise', 1, 6, [158, 113], [176, 157], 120, 480],
  ['strike_jet', 0, 8, [176, 157], [136, 121], 0, 900],
  ['fighter', 0, 4, [176, 157], [150, 140], 0, 1400],
  ['fighter', 1, 4, [136, 121], [128, 116], 60, 1400],
  ['recon_drone', 0, 1, [176, 157], [140, 125], 0, 1500],
  ['raid_helo', 0, 3, [176, 157], [152, 141], 80, 700],
  ['hypersonic', 0, 1, [191, 165], [89, 59], 220, 900],
];

function flightOf(e: Entry, index: number, tick: number, crowd: number): CrisisFlight | null {
  const [kind, side, count, [ax, ay], [bx, by], at, every] = e;
  if (tick < at) return null;
  const cycle = Math.floor((tick - at) / every);
  const start = at + cycle * every;
  const way = Math.ceil((Math.hypot(bx - ax, by - ay) * SUBTILES_PER_TILE) / SPEED[kind]);
  const t = tick - start;
  const spent = kind === 'drone' || kind === 'cruise' || kind === 'ballistic' || kind === 'hypersonic';
  const stays = kind === 'fighter' || kind === 'recon_drone' ? PATROL : 0;
  const [x0, y0, x1, y1] = [ax + 0.5, ay + 0.5, bx + 0.5, by + 0.5].map((n) => Math.round(n * SUBTILES_PER_TILE));
  const base = { id: index * 1000 + cycle + crowd * 100_000, kind, side, count, target: { x: bx, y: by } };
  const out = { ...base, x0, y0, x1, y1, legStart: start + READY, legEnd: start + READY + way };
  if (t < READY) return { ...out, phase: 'ready' };
  if (t < READY + way) return { ...out, phase: 'out' };
  if (spent) return null;
  if (t < READY + way + stays) return { ...out, phase: 'loiter' };
  const home = start + READY + way + stays;
  return tick < home + way ? { ...base, x0: x1, y0: y1, x1: x0, y1: y0, legStart: home, legEnd: home + way, phase: 'back' } : null;
}

/** `crowd`: the timetable so many times over, shifted, to see what the most the rules allow costs. */
export function stageCrisis(sim: Simulation, crowd: number): void {
  const plain = sim.theatreView.bind(sim);
  const losses = new Map<number, number>();
  const intercepts: Intercept[] = [];
  let made = -1;
  let flights: CrisisFlight[] = [];
  let batteries: Entity[] = [];
  const advance = () => {
    const { tick, entities, players } = sim.state;
    if (tick === made) return;
    made = tick;
    if (tick % 20 === 0 || !batteries.length) batteries = entities.filter((e) => e.hp > 0 && BATTERY_REACH[e.typeId] !== undefined);
    flights = [];
    for (let c = 0; c < crowd; c++)
      TIMETABLE.forEach((e, i) => {
        const moved: Entry = c === 0 ? e : [e[0], e[1], Math.min(24, e[2] * 2), [e[3][0] + ((c * 7) % 13) - 6, e[3][1] + ((c * 5) % 11) - 5], [e[4][0] + ((c * 3) % 9) - 4, e[4][1] + ((c * 4) % 9) - 4], e[5] + c * 37, e[6]];
        const f = flightOf(moved, i, tick, c);
        if (!f) return;
        const count = f.count - (losses.get(f.id) ?? 0);
        if (count > 0) flights.push({ ...f, count });
      });
    if (tick % 9 !== 0) return;
    for (const b of batteries) {
      const side = players.findIndex((p) => p.id === b.ownerId);
      const reach = BATTERY_REACH[b.typeId];
      const f = flights.find((o) => {
        if (side < 0 || o.side === side || o.phase === 'ready' || (reach < 22 && (o.kind === 'ballistic' || o.kind === 'hypersonic'))) return false;
        const k = (tick - o.legStart) / (o.legEnd - o.legStart);
        return Math.hypot(o.x0 + (o.x1 - o.x0) * k - b.x, o.y0 + (o.y1 - o.y0) * k - b.y) < reach * SUBTILES_PER_TILE;
      });
      if (!f || (tick / 9 + b.id) % 3 >= 1) continue;
      const k = Math.min(1, (tick - f.legStart) / (f.legEnd - f.legStart));
      const hit = (tick * 7 + b.id * 13) % 10 < 5;
      intercepts.push({ tick, batteryId: b.id, flightId: f.id, x: Math.round(f.x0 + (f.x1 - f.x0) * k), y: Math.round(f.y0 + (f.y1 - f.y0) * k), hit });
      if (hit) losses.set(f.id, (losses.get(f.id) ?? 0) + 1);
    }
    if (intercepts.length > 128) intercepts.splice(0, intercepts.length - 128);
  };
  const staged = {
    theatreView: (nationId: string) => {
      const view = plain(nationId);
      if (!view) return null;
      advance();
      const { tick } = sim.state;
      return {
        ...view,
        states: view.states.map((s) => (s.id === 'are' || s.id === 'sau' ? { ...s, grant: [2, 0] as const } : s.id === 'irq' ? { ...s, grant: [0, 2] as const } : s)),
        lanes: view.lanes.map((l) => (l.id === 'hormuz' ? { ...l, closed: [false, true] as const } : l)),
        flights,
        contacts: [
          { id: 1, x: 120, y: 90, tick: tick - 200 },
          { id: 2, x: 158, y: 118, tick: tick - 900 },
        ],
        crews: [{ id: 1, x: 148, y: 116, untilTick: tick + 900 }],
        minefields: [
          { id: 1, side: 1, x: 139, y: 133, left: 6 },
          { id: 2, side: 1, x: 143, y: 134, left: 4 },
          { id: 3, side: 0, x: 134, y: 136, left: 6 },
        ],
      };
    },
    getIntercepts: (since: number) => {
      advance();
      return intercepts.filter((i) => i.tick >= since);
    },
  };
  Object.assign(sim, staged);
}
