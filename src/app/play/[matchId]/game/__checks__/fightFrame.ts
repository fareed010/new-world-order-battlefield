/** Space flies over the whole fight, and the seat knows who aims at it and where cover is. Run by test:relay. */
import assert from 'node:assert/strict';
import { SUBTILES_PER_TILE as S, Simulation, Terrain, type Entity } from '@/engine';
import { PX_PER_TILE, clearRect, commandPitch, type Camera } from '../iso';
import { fightAt, fightNear, frameOf, largestFight, type Fighter } from '../fightFrame';
import { SeatWatch, nearestCover } from '../seatWatch';

const cam = (viewW: number, viewH: number, zoom = 1.65): Camera => ({ x: 0, y: 0, zoom, viewW, viewH, insets: { left: 12, right: 12, top: 70, bottom: 110 } });
const limits = { min: 1.02, max: 1.9 };
const onPhone = { min: 0.74, max: 1.38 };

// Those near the call and those near them; not another fight on the far side of the map.
{
  const chain = Array.from({ length: 6 }, (_, i) => ({ x: 20 + i * 5, y: 20 }));
  const other = { x: 90, y: 20 };
  assert.deepEqual(fightAt([...chain, other], { x: 20, y: 20 }), chain, 'a line of units in touch with one another is one fight');
  assert.equal(fightAt([other], { x: 20, y: 20 }).length, 0);
}

// Two lines that shoot at each other from ten tiles are one fight; an alert whose fight is over leads to one that goes on.
{
  const foes: Fighter[] = [0, 1, 2].map((i) => ({ x: 40, y: 20 + i * 2, firing: true }));
  const mine: Fighter[] = [0, 1, 2].map((i) => ({ x: 28, y: 20 + i * 2, firing: true, foe: foes[i] }));
  const skirmish: Fighter[] = [{ x: 90, y: 60, firing: true }, { x: 92, y: 60 }];
  const parked: Fighter[] = [{ x: 60, y: 90 }, { x: 61, y: 90 }];
  const all = [...skirmish, ...parked, ...mine, ...foes];
  assert.deepEqual(new Set(fightAt(all, { x: 26, y: 20 })), new Set([...mine, ...foes]), 'both lines are in the fight');
  assert.equal(fightNear(all, { x: 90, y: 60 }).length, 2, 'a fight at the place of the alert comes first');
  assert.equal(fightNear(all, { x: 60, y: 90 }).length, 6, 'nobody shoots there: the largest fight instead');
  assert.equal(fightNear(all, null).length, 6);
  assert.equal(fightNear(parked, { x: 60, y: 90 }).length, 0, 'units that stand about are no fight');
}

// All of a fight is in the picture, whichever way it lies and whatever the screen.
for (const [w, h] of [[1440, 810], [1920, 1080], [390, 844]] as const)
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]] as const) {
    const wide = w < 500 ? 3 : 6;
    const points = [-1, -0.4, 0.3, 1].map((t) => ({ x: 40 + dx * t * wide, y: 50 + dy * t * wide }));
    const c = cam(w, h);
    const f = frameOf(points, c, w < 500 ? onPhone : limits);
    assert(Math.hypot(f.x - 40, f.y - 50) < 1e-6, 'the middle of the fight is the middle of the view');
    const r = clearRect(c);
    for (const p of points) {
      const across = Math.abs((p.x - f.x - (p.y - f.y)) * Math.SQRT1_2) * PX_PER_TILE * f.zoom;
      const deep = Math.abs((p.x - f.x + p.y - f.y) * Math.SQRT1_2) * PX_PER_TILE * f.zoom * Math.sin(commandPitch(f.zoom));
      assert(across < (r.x1 - r.x0) / 2 && deep < (r.y1 - r.y0) / 2, `${w}x${h}: a unit of the fight is off the picture`);
    }
  }
assert.equal(frameOf([{ x: 5, y: 5 }, { x: 6, y: 5 }], cam(1440, 810), limits).zoom, limits.max, 'a small fight is not looked at from nearer than the limit');
assert.equal(frameOf([{ x: 5, y: 5 }, { x: 90, y: 5 }], cam(1440, 810), limits).zoom, limits.min);

// A fight too large for the screen: its fullest part, never the empty middle between two halves.
for (const [w, h, limit] of [[1440, 810, limits], [390, 844, onPhone], [844, 390, limits]] as const) {
  const crowd = Array.from({ length: 24 }, (_, i) => ({ x: 30 + (i % 6), y: 30 + Math.floor(i / 6) }));
  const stragglers = Array.from({ length: 8 }, (_, i) => ({ x: 40 + i * 6, y: 40 + i * 6 }));
  const c = { ...cam(w, h), insets: { left: 0, right: 0, top: 56, bottom: 116 } };
  const f = frameOf([...crowd, ...stragglers], c, limit);
  const r = clearRect(c);
  const seen = [...crowd, ...stragglers].filter((p) => Math.abs((p.x - f.x - (p.y - f.y)) * Math.SQRT1_2) * PX_PER_TILE * f.zoom < (r.x1 - r.x0) / 2 && Math.abs((p.x - f.x + p.y - f.y) * Math.SQRT1_2) * PX_PER_TILE * f.zoom * Math.sin(commandPitch(f.zoom)) < (r.y1 - r.y0) / 2);
  assert(seen.length >= 0.7 * 32, `${w}x${h}: ${seen.length} of 32 units of a stretched fight are in the picture`);
}

// Space goes to the largest fight of the player's own, not to a larger one of others, nor to a small one where the last alert was.
{
  const line = (x: number, n: number, mine: boolean): Fighter[] => Array.from({ length: n }, (_, i) => ({ x, y: 20 + i, firing: true, mine }));
  const [small, large, others] = [[...line(10, 1, true), ...line(12, 1, false)], [...line(50, 4, true), ...line(54, 4, false)], line(90, 12, false)];
  assert.deepEqual(new Set(largestFight([...small, ...others, ...large])), new Set(large));
  assert.deepEqual(new Set(largestFight([...small, ...others])), new Set(small));
}

const sim = new Simulation({
  matchId: 'SEAT', matchSeed: 3, tickRateHz: 20, inputDelayTicks: 1, mapId: 'random', bigFights: true, finalRules: true,
  players: ['usa', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
});
const { state } = sim;
state.tiles.fill(Terrain.Grass);
state.structureGrid.fill(0);
const [me, foe] = ['n-0', 'n-1'].map((id) => state.entities.find((e) => e.ownerId === id && !!sim.getUnitDef(e)?.weapon) as Entity);
assert(me && foe, 'both start with a unit that can shoot');
const put = (e: Entity, x: number, y: number) => Object.assign(e, { x: x * S + S / 2, y: y * S + S / 2 });
put(me, 30, 30);
put(foe, 33, 30);

// Cover: the near side of a rock, not a place the same gun sees.
assert.equal(nearestCover(sim, me, [foe]), null, 'open ground has no cover');
state.tiles[31 * state.width + 31] = Terrain.Rock;
state.tiles[32 * state.width + 31] = Terrain.Rock;
const at = nearestCover(sim, me, [foe]);
assert(at && at.away < 4 && at.y > 30, 'cover is behind the rock');
put(me, Math.floor(at.x), Math.floor(at.y));
assert.equal(nearestCover(sim, me, [foe]), null, 'whoever stands in cover is not sent to any');

// Who aims, and only of those in sight.
put(me, 30, 30);
Object.assign(foe, { order: 'attack', targetId: me.id });
const seat = new SeatWatch();
seat.update(sim, me, () => true, () => true);
assert.deepEqual([...seat.aiming], [foe.id]);
const blind = new SeatWatch();
blind.update(sim, me, () => false, () => false);
assert(blind.aimers.length === 0 && blind.aiming.size === 0 && blind.shells.length === 0, 'the seat must not tell of what fog hides');

console.log('fightFrame: a fight fits the picture on three screens; the seat names aimers in sight only, and cover that covers');
