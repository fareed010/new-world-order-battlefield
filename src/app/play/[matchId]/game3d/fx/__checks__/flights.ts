/** The war in the air as it is drawn, run with atmosphere.ts: heights, formations, what a full sky costs, frontiers, sea lanes. */

import assert from 'node:assert/strict';
import { FLIGHT_KINDS, getTheatre, type FlightKind } from '@/config/theatre';
import { ZONE_NONE, zonesOf } from '@/config/theatre/zones';
import { getMapDefinition } from '@/config/maps';
import { Terrain } from '@/engine';
import { loadMapDefinition } from '@/engine/map';
import type { CrisisFlight } from '../../crisis';
import { arcs, flightAt, newPoint, struck } from '../../flightPath';
import { zoneLines } from '../../zoneLines';
import { MOST_BODIES, MOST_FAR, MOST_NEAR, MOST_TRAILS, slotOf } from '../flights';
import { flyer, rotor } from '../flyers';
import { laneRoute } from '../sea';
import { STEPS } from '../trails';

const flight = (kind: FlightKind, phase: CrisisFlight['phase'] = 'out'): CrisisFlight => ({ id: 1, kind, side: 0, count: 8, phase, x0: 0, y0: 0, x1: 60 * 256, y1: 0, legStart: 0, legEnd: 400, target: { x: 60, y: 0 } });

for (const kind of FLIGHT_KINDS) {
  const p = newPoint();
  let [top, jump, last] = [0, 0, NaN];
  for (let t = 0; t <= 400; t += 2) {
    flightAt(flight(kind), t, (60 * t) / 400, p);
    assert.ok(p.high >= 0 && Number.isFinite(p.high), `${kind}: under the ground at tick ${t}`);
    if (!Number.isNaN(last)) jump = Math.max(jump, Math.abs(p.high - last));
    last = p.high;
    top = Math.max(top, p.high);
  }
  const wanted = arcs(kind) ? [8, 26] : kind === 'drone' || kind === 'cruise' ? [1.5, 1.5] : kind === 'strike_jet' || kind === 'fighter' ? [6, 6] : [2, 6];
  assert.ok(top >= wanted[0] - 0.01 && top <= wanted[1] + 0.01, `${kind} flies ${top.toFixed(1)} tiles high`);
  assert.ok(jump < 0.7, `${kind} jumps ${jump.toFixed(2)} tiles between two ticks`);
  const strikes = kind === 'drone' || kind === 'cruise' || arcs(kind);
  assert.equal(struck(flight(kind), 401), strikes, `${kind}: gone at the end of its way`);
  assert.equal(struck(flight(kind), 200), false, `${kind}: lost from sight half way must not explode on its target`);
  // No two bodies of a formation in one place.
  const slots = Array.from({ length: MOST_BODIES }, (_, i) => [...slotOf(kind, i, [0, 0, 0])]);
  slots.forEach((a, i) => slots.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.3, `${kind}: two bodies of a formation touch`)));
}

// The budget of section 18, with 96 flights of 24 and the full models drawn three times: once seen and twice for shadows.
const triangles = (kind: FlightKind, near: boolean): number => {
  const g = flyer(kind, near);
  return (g.index ? g.index.count : g.attributes.position.count) / 3;
};
const near = Math.max(...FLIGHT_KINDS.map((k) => triangles(k, true)));
const far = FLIGHT_KINDS.reduce((sum, k) => sum + triangles(k, false), 0) / FLIGHT_KINDS.length;
const blades = rotor();
const cost = MOST_NEAR.all * near * 3 + Math.min(96 * MOST_BODIES, MOST_FAR * FLIGHT_KINDS.length) * far + 96 * 3 * ((blades.index ? blades.index.count : blades.attributes.position.count) / 3) + MOST_TRAILS * STEPS * 2;
assert.ok(cost < 250_000, `a full sky costs ${Math.round(cost)} triangles`);

const GULF = getTheatre('gulf');
const map = getMapDefinition('gulf');
const { tiles } = loadMapDefinition(map);
const rows = zonesOf(GULF.id);
const wet = (x: number, y: number) => tiles[y * map.width + x] === Terrain.Water;
const lines = zoneLines(rows, (x, y) => !wet(x, y));
assert.ok(lines.length >= 5 && lines.every((l) => l.left !== l.right && l.left !== ZONE_NONE && l.right !== ZONE_NONE), 'frontiers part two countries');

const route = laneRoute(tiles, map.width, map.height, GULF.lanes);
assert.ok(route.length > 100, 'merchant ships have a way through the lanes');
route.forEach((p, i) => {
  assert.ok(wet(Math.floor(p.x), Math.floor(p.z)), `merchant ships run aground at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
  if (i) assert.ok(Math.hypot(p.x - route[i - 1].x, p.z - route[i - 1].z) < 1.8, 'their way has no gaps');
});
for (const l of GULF.lanes) assert.ok(route.some((p) => Math.hypot(p.x - l.x, p.z - l.y) < l.radius), `they pass ${l.name}`);

console.log(`flights OK: full sky ${Math.round(cost / 1000)}k triangles, ${lines.length} frontiers, sea lane of ${route.length} steps`);
