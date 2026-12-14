/**
 * Regression checks for playtest fixes, run by `npm run test:relay`. Pure: no DOM.
 * - clampCamera keeps the view centre over the map diamond (not its bounding box's empty corners).
 * - deriveStats: an abandoned skirmish never counts as a match, a loss or a streak break; an abandoned
 *   online match still does.
 */
import { clampCamera, worldToGrid, gridToWorld, type Camera } from '../iso';
import { deriveStats, type HistoryEntry } from '@/lib/history';
import { restrictCallSign } from '@/lib/callSign';

let failures = 0;
let passed = 0;
function check(cond: unknown, msg: string) {
  if (cond) passed++;
  else {
    failures++;
    console.error(`  FAIL ${msg}`);
  }
}

// --- Camera clamp ---------------------------------------------------------------------------------
{
  const W = 64;
  const H = 64;
  const cam = (x: number, y: number): Camera => ({ x, y, zoom: 1, viewW: 1140, viewH: 813 });
  const inDiamond = (c: Camera) => {
    const g = worldToGrid(c.x, c.y);
    const eps = 1e-6;
    return g.x >= -eps && g.y >= -eps && g.x <= W + eps && g.y <= H + eps;
  };
  // The bounding box's top-left corner (the old clamp's resting point at match start) is off the map.
  const corner = cam(-W * 32, 0);
  clampCamera(corner, W, H);
  check(inDiamond(corner), 'clamp: the bounding-box corner is pulled onto the map diamond');
  // Far below the map (holding Down): back onto the diamond's edge.
  const south = cam(0, 99_999);
  clampCamera(south, W, H);
  check(inDiamond(south), 'clamp: panning far south stops at the map');
  // A centre already over the map is untouched.
  const mid = gridToWorld(20, 30);
  const inside = cam(mid.x, mid.y);
  clampCamera(inside, W, H);
  check(Math.abs(inside.x - mid.x) < 1e-9 && Math.abs(inside.y - mid.y) < 1e-9, 'clamp: a centre over the map does not move');
}

// --- Service record stats --------------------------------------------------------------------------
{
  const entry = (id: string, mode: HistoryEntry['mode'], result: HistoryEntry['result']): HistoryEntry => ({
    id,
    at: 0,
    mode,
    mapId: 'random',
    countryId: 'australia',
    result,
    durationS: 60,
    opponents: [],
    squad: [],
  });
  // Newest first: a 13 s abandoned rematch, a win, an abandoned skirmish.
  const s = deriveStats([entry('a', 'skirmish', 'abandoned'), entry('b', 'skirmish', 'win'), entry('c', 'skirmish', 'abandoned')]);
  check(s.matches === 1 && s.wins === 1 && s.losses === 0, 'stats: abandoned skirmishes are not matches or losses');
  check(s.winRate === 1 && s.currentStreak === 1 && s.bestStreak === 1, 'stats: an abandoned skirmish does not break the streak');
  const o = deriveStats([entry('d', 'online', 'abandoned'), entry('e', 'online', 'win')]);
  check(o.matches === 2 && o.losses === 1 && o.currentStreak === 0, 'stats: an abandoned online match is still a forfeit');
}

// --- Call signs: markup and look-alike Unicode are dropped (polish loop 10) -------------------------
{
  const odd = restrictCallSign('<b>Ünïcødé Gёneral');
  check(odd.removed && /^[A-Z0-9 _.-]*$/.test(odd.value), `call sign: restricted to A-Z 0-9 space - _ . (${odd.value})`);
  check(odd.value.startsWith('BUNIC'), `call sign: accents fold to the base letter (${odd.value})`);
  const plain = restrictCallSign('warden-72');
  check(!plain.removed && plain.value === 'WARDEN-72', `call sign: a plain one is only upper-cased (${plain.value})`);
}

console.log(`playtest: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
