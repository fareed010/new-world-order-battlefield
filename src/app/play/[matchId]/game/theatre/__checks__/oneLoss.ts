/** One loss is told once: one row with what was lost, what it cost and where, no banner over the map and no bot who says it again; and none goes untold. */
import { CHAIR_GROUND, CHAIR_NAVY, WILL_CAUSES, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation, type Entity } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import type { TilePos } from '@/shared/types';
import { CrisisDesk } from '../desk';
import { WORDS_MOST, withoutLosses, wordsOf } from '../toll';
import { distance, middleOf } from '../view';

let passed = 0;
let failed = 0;
function check(ok: unknown, what: string): void {
  if (ok) passed++;
  else {
    failed++;
    if (failed <= 20) console.error(`  FAIL ${what}`);
  }
}

const def = getTheatre('gulf');
interface Row {
  text: string;
  tone: string;
  at: TilePos | null;
}
function table(side: 0 | 1, chair: number, seed: number) {
  const sim = new Simulation(matchConfigFor({ def, matchId: 'LOSS', matchSeed: seed, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[side].countryId, chairs: chair }] }));
  const bots = LocalAIDriver.forSim(sim)!;
  const desk = new CrisisDesk({ sim, seatId: 'me', issue: () => false, notice: () => {}, refuse: () => {}, place: () => {}, look: () => ({ x: 100, y: 100 }), goTo: () => {}, remove: () => {}, cue: () => {} });
  const lines: string[] = [];
  const tell = desk.tell.bind(desk);
  desk.tell = (l) => {
    lines.push(l.text);
    tell(l);
  };
  const nation = sim.nationOfSeat('me')!.id;
  const run = (n: number, each?: () => void) => {
    for (let k = 0; k < n && sim.state.phase === 'running'; k++) {
      const tick = sim.state.tick + 1;
      sim.step(bots.merge(tick, tick % 1_000 ? [] : [{ type: 'PRESENT', playerId: 'me', tick, seq: tick } as never]));
      bots.afterStep(tick);
      desk.afterStep(false, 20);
      each?.();
    }
  };
  return { sim, desk, lines, run, nation };
}
const LOST = /our will -\d/i;

// The dearest thing there is goes down: one row says so, and nothing else does.
for (const typeId of ['carrier', 'destroyer'] as const) {
  const t = table(0, CHAIR_NAVY, 60);
  t.run(60);
  const entities = t.sim.state.entities as Entity[];
  const i = entities.findIndex((e) => e.typeId === typeId && e.ownerId === t.nation);
  const at = middleOf(entities[i]);
  entities.splice(i, 1);
  (t.sim as unknown as { theatre: { s: { sides: { willLost: number[] }[] } } }).theatre.s.sides[0].willLost[WILL_CAUSES.indexOf('forces')] += typeId === 'carrier' ? 180 : 30;
  const from = t.lines.length;
  const rows = new Map<number, Row>();
  let banner = false;
  t.run(100, () => {
    const h = t.desk.hud()!;
    for (const r of h.reports) if (LOST.test(r.text)) rows.set(r.id, r);
    banner ||= !!h.banner;
  });
  const [row] = rows.values();
  check(rows.size === 1 && /lost/.test(row.text) && row.at, `${typeId}: ${rows.size} rows: ${[...rows.values()].map((r) => r.text).join(' | ')}`);
  check(row?.at && distance(row.at, at) <= 3, `${typeId}: the row leads nowhere`);
  check(!banner, `${typeId}: a banner over the map says it once more`);
  check(!t.lines.slice(from).some((l) => /we lost|carrier is hit|out of action/i.test(l)), `${typeId}: a bot says it once more: ${t.lines.slice(from).join(' | ')}`);
}

// The alerts of the battle: a base that is lost is under attack no more, and every other warning stays.
{
  const alert = (kind: string, x: number, atMs: number) => ({ kind, tileX: x, tileY: 50, atMs });
  const [hit, lost, other, later, sent] = [alert('base_attack', 50, 1_000), alert('structure_lost', 51, 3_000), alert('base_attack', 90, 2_000), alert('units_attack', 52, 9_000), alert('enemy_sighted', 50, 2_000)];
  const left = withoutLosses([hit, lost, other, later, sent]);
  check(left.length === 3 && [other, later, sent].every((a) => left.includes(a)), `beside the row stay: ${left.map((a) => `${a.kind} at ${a.tileX}`).join(', ')}`);
}

// Two names where they fit; two long ones would push the buttons off a phone.
{
  const loss = (name: string, fate: string, n: number, points: number) => ({ name, fate, n, points, at: null });
  const short = wordsOf([loss('strike jet', 'lost', 2, 10), loss('Destroyer', 'lost', 1, 40), loss('Light Tank', 'lost', 4, 2)]);
  check(short === 'Destroyer lost, 2 × Strike jet lost and 4 more', `short names: ${short}`);
  const long = wordsOf([loss('Turkmenistan air defence', 'sabotaged', 1, 40), loss('Bandar Abbas naval base', 'sabotaged', 1, 30), loss('Light Tank', 'lost', 12, 9)]);
  check(long === 'Turkmenistan air defence sabotaged and 13 more', `long names: ${long}`);
  check(long.length <= WORDS_MOST, `a row of ${long.length} letters`);
}

// Seeded wars: everything that is gone is in a row before a minute is over, whatever it is worth.
let losses = 0;
let rows = 0;
let minutes = 0;
let again = 0;
for (const side of [0, 1] as const)
  for (const seed of [322, 323, 324]) {
    const who = `${def.sides[side].countryId}, seed ${seed}`;
    const t = table(side, CHAIR_GROUND, seed);
    let told = 0;
    let price = 0;
    const report = t.desk as unknown as { report(r: Row & { about?: string }): void };
    const was = report.report.bind(t.desk);
    /** By row, the last price it said, in percent. */
    const said = new Map<string, number>();
    const seen = new Set<string>();
    report.report = (r) => {
      if (LOST.test(r.text) && !/side with them|drags on/.test(r.text)) {
        const key = r.about ?? `row ${seen.size}`;
        if (!seen.has(key)) rows++;
        seen.add(key);
        said.set(key, Number(/-(\d+)%/.exec(r.text)![1]));
      }
      was(r);
    };
    const lost = () => {
      const v = t.sim.theatreView(t.nation)!.willLost[side];
      return ['forces', 'bases', 'crews'].reduce((n, w) => n + v[WILL_CAUSES.indexOf(w as never)], 0);
    };
    t.run(9_600, () => {
      told = [...said.values()].reduce((a, b) => a + b, 0);
      price = lost();
    });
    again += t.lines.filter((l) => /^we lost|carrier is hit|out of action/i.test(l)).length;
    losses += price;
    minutes += t.sim.state.tick / 1_200;
    // Each row rounds to a whole percent.
    check(Math.abs(told - price / 10) <= seen.size * 0.5 + 5, `${who}: the rows say ${told}% in all, and ${Math.round(price / 10)}% were lost`);
  }
check(losses > 300, `only ${losses} points of the will were lost`);
check(again === 0, `bots told ${again} losses once more`);
console.log(`one loss: ${passed} passed, ${failed} failed (${rows} rows in ${Math.round(minutes)} minutes, ${Math.round((rows * 10) / minutes) / 10} a minute)`);
process.exit(failed ? 1 : 0);
