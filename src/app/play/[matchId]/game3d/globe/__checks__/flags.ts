/** In seeded wars every flag stands near its troops and on no other flag, on a desktop and on both ways of a phone. */
import { CHAIR_AIR, getTheatre, matchConfigFor } from '@/config/theatre';
import { SUBTILES_PER_TILE, Simulation } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import { muster, type Army } from '../armies';
import { FlagPlaces, STAFF_MOST, type Box } from '../flags';

let failed = 0;
const check = (ok: boolean, what: string) => {
  if (ok) return;
  failed++;
  if (failed < 12) console.error(`  FAIL ${what}`);
};
const lap = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

const def = getTheatre('gulf');
/** px the map has, and where: with the panels of a phone around it. */
const SCREENS = [
  { w: 1280, h: 720, free: [0, 72, 1280, 486] },
  { w: 390, h: 844, free: [0, 56, 390, 470] },
  { w: 844, h: 390, free: [262, 56, 776, 334] },
] as const;
const TOUCH = 2;
const MOMENTS = [20, 2_000, 5_000, 9_000, 14_000, 20_000];
let flags = 0;
let onMarks = 0;
for (const seed of [3, 7, 324]) {
  const sim = new Simulation(matchConfigFor({ def, matchId: 'FLAGS', matchSeed: seed, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[0].countryId, chairs: CHAIR_AIR }] }));
  const bots = LocalAIDriver.forSim(sim)!;
  const worth = (e: (typeof sim.state.entities)[number]) => {
    const unit = sim.getUnitDef(e);
    return unit?.weapon ? { arm: e.naval ? ('fleet' as const) : ('foot' as const), strength: unit.cost } : null;
  };
  const memory = SCREENS.map(() => ({ places: new FlagPlaces<Army>(), armies: [] as Army[] }));
  for (const until of MOMENTS) {
    while (sim.state.tick < until && sim.state.phase === 'running') {
      const tick = sim.state.tick + 1;
      sim.step(bots.merge(tick, []));
      bots.afterStep(tick);
    }
    SCREENS.forEach(({ w, h, free: [x0, y0, x1, y1] }, i) => {
      const { places } = memory[i];
      const scale = Math.min((x1 - x0) / sim.state.width, (y1 - y0) / sim.state.height);
      const px = (x: number, y: number) => [(x0 + x1) / 2 + (x - sim.state.width / 2) * scale, (y0 + y1) / 2 + (y - sim.state.height / 2) * scale] as const;
      const armies = (memory[i].armies = muster(sim.state.entities.filter((e) => e.kind === 'unit' && e.hp > 0), 44 / scale, worth, memory[i].armies));
      const marks = sim.state.entities.filter((e) => e.kind === 'structure' && e.hp > 0).flatMap((e) => {
        const [x, y] = px(e.x / SUBTILES_PER_TILE + e.tileW / 2, e.y / SUBTILES_PER_TILE + e.tileH / 2);
        return [x - 9, y - 9, x + 9, y + 9];
      });
      const ground = { viewW: w, viewH: h, hud: [0, 0, w, y0, 0, y1, w, h], marks, flags: [] as number[] };
      const stand: Box[] = [];
      for (const a of armies.sort((p, q) => q.strength - p.strength)) {
        const [x, y] = px(a.x, a.y);
        const b = places.put(a, x, y, a.units > 1 ? 40 : 24, 26, ground, until * 50);
        const at = `seed ${seed}, tick ${until}, ${w}x${h}: ${a.units} units of ${a.ownerId}`;
        const away = Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3]));
        check(away <= STAFF_MOST + 1, `${at}: the flag stands ${Math.round(away)} px from its troops`);
        // Where six stand together two corners may touch.
        check(!stand.some((o) => lap(o, [b[0] + TOUCH, b[1] + TOUCH, b[2] - TOUCH, b[3] - TOUCH])), `${at}: the flag covers another`);
        check(b[0] >= 0 && b[1] >= 0 && b[2] <= w && b[3] <= h, `${at}: the flag leaves the screen`);
        if (marks.some((_, n) => n % 4 === 0 && lap([marks[n], marks[n + 1], marks[n + 2], marks[n + 3]], b))) onMarks++;
        // A moment later it is where it was.
        check(places.put(a, x + 1, y, a.units > 1 ? 40 : 24, 26, ground, until * 50 + 100)[1] === b[1], `${at}: the flag jumps`);
        stand.push(b);
        ground.flags.push(...b);
        flags++;
      }
    });
  }
}
check(flags > 150, `only ${flags} flags were set`);
check(onMarks < flags / 3, `${onMarks} of ${flags} flags stand on the mark of a base`);
console.log(`flags: ${flags} set, ${onMarks} of them over the mark of a base, ${failed} faults`);
process.exit(failed ? 1 : 0);
