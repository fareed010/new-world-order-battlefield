/**
 * Choosing a target with a finger in World Crisis (docs/theatre-design.md, section 17): Go is lit only where the order can be
 * given, a tap beside a base takes that base, and a second tap on the same spot sends.
 */
import { CHAIR_AIR, FLIGHT_KINDS, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation, type LocalCommand } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import type { TilePos } from '@/shared/types';
import { CrisisDesk } from '../desk';
import { distance, middleOf } from '../view';

let passed = 0;
let failed = 0;
function check(ok: unknown, what: string): void {
  if (ok) passed++;
  else {
    failed++;
    console.error(`  FAIL ${what}`);
  }
}

const def = getTheatre('gulf');
const sim = new Simulation(matchConfigFor({ def, matchId: 'AIMTAP', matchSeed: 129, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[0].countryId, chairs: CHAIR_AIR }] }));
const bots = LocalAIDriver.forSim(sim)!;
const sent: LocalCommand[] = [];
let look: TilePos = { x: 0, y: 0 };
const desk = new CrisisDesk({ sim, seatId: 'me', issue: (cmd) => sent.push(cmd) > 0, notice: () => {}, refuse: () => {}, place: () => {}, look: () => look, goTo: (at) => void (look = at), remove: () => {}, cue: () => {} });
look = desk.home() ?? look;
for (let i = 0; i < 200; i++) {
  const tick = sim.state.tick + 1;
  sim.step(bots.merge(tick, []));
  bots.afterStep(tick);
  desk.afterStep(false, 20);
}
for (const e of sim.state.entities) if (e.typeId.endsWith('_launcher')) (e as { load?: number[] }).load = FLIGHT_KINDS.map(() => 4);

const arm = () => {
  desk.disarm();
  desk.press('drones');
  return desk.hud()!.armed;
};
check(arm(), 'the drones are armed');

const foes = desk.now()!.foes;
const spots = Array.from({ length: sim.state.width * sim.state.height }, (_, i): TilePos => ({ x: i % sim.state.width, y: Math.floor(i / sim.state.width) }));
const shotAt = () => (sent.find((c) => c.type === 'LAUNCH') as { targetId?: number } | undefined)?.targetId;
const gap = (p: TilePos) => Math.min(...foes.map((f) => distance(middleOf(f), p)));

const empty = spots.reduce((a, b) => (gap(b) > gap(a) ? b : a));
desk.aimAt(empty, true);
const none = desk.hud()!.armed!;
check(!none.aimed && none.lines.some((l) => l.bad), `Go is lit ${Math.round(gap(empty))} tiles from every target, where it only says: ${none.lines.map((l) => l.text).join(', ')}`);

// Every base the drones reach, from a spot beside it that is no target by itself.
let taken = 0;
for (const base of foes.filter((f) => f.kind === 'structure')) {
  arm();
  desk.aimAt(middleOf(base), true);
  if (!desk.hud()!.armed!.aimed) continue;
  sent.length = 0;
  desk.confirm();
  /** The base, or what lies in it. */
  const meant = shotAt();
  const beside = spots.find((p) => gap(p) > 4 && gap(p) < 7 && foes.every((f) => f === base || distance(middleOf(f), p) > distance(middleOf(base), p)));
  if (!beside) continue;
  taken++;
  arm();
  sent.length = 0;
  desk.aimAt(beside, true);
  const armed = desk.hud()!.armed!;
  check(armed.aimed && !armed.lines.some((l) => l.text === 'Choose an enemy base') && !sent.length, `a tap beside base ${base.id} does not take it: ${armed.lines.map((l) => l.text).join(', ')}`);
  desk.aimAt(beside, true);
  check(meant !== undefined && shotAt() === meant, `the second tap beside base ${base.id} sends to ${shotAt() ?? 'nothing'}`);
}
check(taken > 0, 'no base could be tried');

// On the map of a small phone a finger covers more tiles, and still takes the nearest base.
const wide = spots.find((p) => gap(p) > 13 && gap(p) < 15 && (arm(), desk.aimAt(p, true, 16), desk.hud()!.armed!.aimed));
check(wide !== undefined, 'a finger that covers 16 tiles takes no base 14 tiles away');
if (wide) {
  arm();
  desk.aimAt(wide, true);
  check(!desk.hud()!.armed!.aimed, 'a tap 14 tiles from every base takes one where a tile is large');
}

console.log(`aimTap: ${passed} passed, ${failed} failed (${taken} bases on ${sim.state.width}x${sim.state.height} tiles)`);
process.exit(failed ? 1 : 0);
