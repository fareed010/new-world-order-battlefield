/**
 * Homepage order and globe checks (backlog M5.3), run by `npm run test:relay`.
 *
 *   - HOME_NATION_ORDER lists every country exactly once, the five playable superpowers first
 *     (Iran included), then the partners.
 *   - public/geo/globe.json is exactly what scripts/buildGlobe.ts builds today (no hand edits, no
 *     stale file), and holds an outline and a capital pin for every nation, IRN included, with the
 *     pin inside the outline's bounding box and equal to COUNTRY_FACTS.
 *   - The daily operation: deterministic per UTC day, always a superpower against a different one
 *     from another starting bloc, every superpower played within five days; completion needs that
 *     day's win with that nation against that rival; the Campaign of five counts wins only.
 *   - blocTotals sums only the bloc's own superpowers.
 *   - The playable nations' colours sit at least 30 degrees of hue apart and away from the teal UI
 *     accent (playtest 5: US, UK, Russia and Iran were four shades of blue / teal).
 *   - Globe clipping (globeClip): no land fill over open sea when a landmass runs behind the horizon
 *     (playtest 7: an olive wedge over the Indian Ocean with Iran focused), nor when a ring encloses
 *     the far side of the globe (the Americas seen from over China filled the whole disc).
 *   - Clicking the globe selects the nation under the pointer: on land, on a small country's pin, never
 *     on open sea, and never one on the far side. The pick is what Play vs AI and Quick match use.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { COUNTRY_IDS, getCountry, isPlayableCountryId, PLAYABLE_COUNTRY_IDS } from '@/config/countries';
import { COUNTRY_FACTS, MAP_GLOBE_LOCATIONS, HOME_NATION_ORDER, PLAYABLE_NATION_ORDER, formatGdp } from '@/config/countryFacts';
import { BLOCS, blocOf } from '@/config/blocs';
import { buildGlobe } from '../../../../scripts/buildGlobe';
import { DAY_MS, SUPERPOWERS, campaignWins, dailyOperation, operationCompleted, utcDay } from '../operations';
import { blocTotals } from '../feedFormat';
import { clipRing, limbSweep, type ClipPoint } from '../globeClip';
import { pickNation, placeAt, placeOnDisc, type Disc } from '../globePick';
import { battlefieldFor, rivalsFor } from '@/lib/battlefieldChoice';
import { MAP_CLIMATE, homelandOf, ownerOf } from '@/config/maps/battlefields';
import { MAP_CATALOG } from '@/config/maps/catalog';
import { selectedNation } from '@/lib/nationChoice';
import { getServerProfile } from '@/lib/profile';
import { nationCandidates, playVsAiSetup } from '@/lib/quickPlay';
import type { HistoryEntry } from '@/lib/history';
import type { LobbyState } from '@/shared/types';

let failures = 0;
let passed = 0;
function check(name: string, body: () => void): void {
  try {
    body();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${err instanceof Error ? err.message : String(err)}`);
  }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
function eq<T>(got: T, want: T, msg: string): void {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${msg}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}

check('home order: every country once, the five superpowers first', () => {
  assert(new Set(HOME_NATION_ORDER).size === HOME_NATION_ORDER.length, 'duplicate id');
  assert(HOME_NATION_ORDER.length === COUNTRY_IDS.length, `${HOME_NATION_ORDER.length} listed, ${COUNTRY_IDS.length} countries`);
  for (const id of COUNTRY_IDS) assert((HOME_NATION_ORDER as readonly string[]).includes(id), `${id} missing`);
  const n = PLAYABLE_COUNTRY_IDS.length;
  assert(n === 5, `expected 5 playable superpowers, got ${n}`);
  HOME_NATION_ORDER.forEach((id, i) => assert(isPlayableCountryId(id) === i < n, `${id} at ${i}: playable ones must come first`));
  assert(HOME_NATION_ORDER.slice(0, n).includes('iran'), 'Iran among the first five');
  for (const b of BLOCS) for (const id of b.superpowers) assert(isPlayableCountryId(id), `bloc superpower ${id} playable`);
});

check('nation pickers share one order (playtest 5): PLAYABLE_NATION_ORDER = home order, playable only', () => {
  const home = HOME_NATION_ORDER.filter(isPlayableCountryId);
  assert(PLAYABLE_NATION_ORDER.length === PLAYABLE_COUNTRY_IDS.length, 'every playable nation once');
  assert(home.every((id, i) => PLAYABLE_NATION_ORDER[i] === id), `order ${PLAYABLE_NATION_ORDER.join(',')}`);
  const read = (f: string) => readFileSync(path.join(__dirname, '../../..', f), 'utf8');
  for (const f of ['app/(hub)/skirmish/SkirmishClient.tsx', 'app/profile/ProfileClient.tsx']) {
    assert(!/PLAYABLE_COUNTRY_IDS\.map/.test(read(f)), `${f} lists nations alphabetically`);
  }
});

check('nation cards: every card has a GDP cell, "N/A" (never "pending") while unsourced (playtests 5, 6, 9)', () => {
  assert(formatGdp(null) === 'N/A', `unsourced GDP reads "${formatGdp(null)}"; "pending" looked unfinished (playtest 9)`);
  assert(formatGdp('$1 T') === '$1 T', 'a sourced GDP shows as is');
  const page = readFileSync(path.join(__dirname, '../../(hub)/page.tsx'), 'utf8');
  assert(/<Fact label="GDP" value=\{formatGdp\(f\.gdp\)\} mono \/>/.test(page), 'the GDP cell must always render formatGdp()');
  assert(!/f\.gdp !== null \?/.test(page), 'the GDP cell must not be hidden for an unsourced figure');
  for (const id of PLAYABLE_COUNTRY_IDS) {
    assert(COUNTRY_FACTS[id].gdp !== null, `${id}: playable nation shows GDP "N/A" under the IMF heading (playtest 12)`);
  }
});

check('nation cards line up across a row: subgrid rows, the Play chip out of the title row (polish loop 67)', () => {
  const page = readFileSync(path.join(__dirname, '../../(hub)/page.tsx'), 'utf8');
  assert(/row-span-5 grid grid-rows-subgrid/.test(page), 'each nation card spans five subgrid rows');
  assert(!/mt-auto flex flex-col gap-1\.5 border-t/.test(page), 'the IN GAME block is not pushed down by mt-auto (it sits at its row top)');
  const header = page.slice(page.indexOf('<h3 id={`nation-${id}`}'), page.indexOf('<dl '));
  assert(!/href=\{`\/skirmish\?country=/.test(header), 'the Play chip is not in the title row (titles wrapped beside it)');
});

check('globe.json is the buildGlobe output', () => {
  const onDisk = readFileSync(path.join(process.cwd(), 'public/geo/globe.json'), 'utf8').trim();
  assert(onDisk === JSON.stringify(buildGlobe()), 'public/geo/globe.json is stale: run npm run globe:build');
});

check('globe.json: an outline and a capital pin for every nation, IRN included', () => {
  const g = JSON.parse(readFileSync(path.join(process.cwd(), 'public/geo/globe.json'), 'utf8')) as {
    countries: Record<string, Array<Array<[number, number]>>>;
    capitals: Record<string, [number, number]>;
  };
  assert(g.countries.IRN?.length > 0, 'IRN outline');
  assert(g.capitals.IRN, 'IRN capital');
  for (const id of COUNTRY_IDS) {
    const f = COUNTRY_FACTS[id];
    const rings = g.countries[f.iso3];
    assert(rings && rings.length > 0, `${f.iso3} outline`);
    const pin = g.capitals[f.iso3];
    assert(pin && pin[0] === f.capitalLonLat[0] && pin[1] === f.capitalLonLat[1], `${f.iso3} capital pin matches COUNTRY_FACTS`);
    // The capital sits inside one of the outline's rings' bounding boxes (catches a wrong country).
    const inside = rings.some((r) => {
      const xs = r.map((p) => p[0]);
      const ys = r.map((p) => p[1]);
      return pin[0] >= Math.min(...xs) && pin[0] <= Math.max(...xs) && pin[1] >= Math.min(...ys) && pin[1] <= Math.max(...ys);
    });
    assert(inside, `${f.iso3} capital inside its outline's bounds`);
  }
});

check('daily operation: deterministic, superpower vs another-bloc superpower', () => {
  const start = utcDay(Date.UTC(2026, 0, 1));
  const played = new Set<string>();
  for (let d = start; d < start + 60; d++) {
    const a = dailyOperation(d);
    const b = dailyOperation(d);
    assert(JSON.stringify(a) === JSON.stringify(b), 'same day, same operation');
    assert(SUPERPOWERS.includes(a.countryId) && SUPERPOWERS.includes(a.rivalId), 'superpowers only');
    assert(a.countryId !== a.rivalId, 'rival differs');
    assert(a.mapId !== 'random', `${a.countryId}: the daily op is fought on its own theatre, not the procedural map`);
    assert(blocOf(a.countryId) === null || blocOf(a.countryId) !== blocOf(a.rivalId), `${a.countryId} vs ${a.rivalId}: rival from another bloc`);
    if (d < start + 5) played.add(a.countryId);
  }
  assert(played.size === SUPERPOWERS.length, 'every superpower within five days');
  assert(dailyOperation(-3).countryId !== undefined, 'a clock before 1970 still yields an operation');
});

check('daily operation: completion and the Campaign of five', () => {
  const day = utcDay(Date.UTC(2026, 11, 15));
  const op = dailyOperation(day);
  const at = day * DAY_MS + 3_600_000;
  const win = { at, countryId: op.countryId, result: 'win', opponents: [{ countryId: op.rivalId }] };
  assert(operationCompleted(op, [win]), 'the matching win completes it');
  assert(!operationCompleted(op, [{ ...win, result: 'loss' }]), 'a loss does not');
  assert(!operationCompleted(op, [{ ...win, at: at - DAY_MS }]), 'yesterday does not');
  const other = SUPERPOWERS.find((id) => id !== op.rivalId && id !== op.countryId)!;
  assert(!operationCompleted(op, [{ ...win, opponents: [{ countryId: other }] }]), 'another rival does not');
  // Playtest 6: only the operation as briefed counts, not any same-day win that had the rival in it.
  assert(operationCompleted(op, [{ ...win, mapId: op.mapId, allies: [] }]), 'the briefed 1v1 on its map completes it');
  assert(!operationCompleted(op, [{ ...win, allies: [{ countryId: other }] }]), 'a win with a partner nation does not');
  assert(!operationCompleted(op, [{ ...win, opponents: [{ countryId: op.rivalId }, { countryId: other }] }]), 'a win over the rival and another nation does not');
  assert(!operationCompleted(op, [{ ...win, mapId: op.mapId === 'random' ? 'usa' : 'random' }]), 'a win on another map does not');
  const wins = campaignWins([win, { ...win, countryId: other, result: 'loss' }, { ...win }]);
  assert(wins.length === 1 && wins[0] === op.countryId, 'one nation won');
});

check('daily operation: difficulty capped by the service record (playtest 5)', () => {
  const start = utcDay(Date.UTC(2026, 0, 1));
  const entry = (result: 'win' | 'loss') =>
    ({ id: 'x', at: 0, mode: 'skirmish', mapId: 'm', countryId: 'usa', result, durationS: 60, opponents: [], squad: [] }) as never;
  // Polish loop 61: the curve opens Seasoned only after a win over a Regular AI or harder.
  const vet = Array.from({ length: 6 }, () => ({ ...(entry('win') as object), opponents: [{ name: 'AI', countryId: 'russia', ai: true, difficulty: 'normal' }] }) as never);
  let hardDays = 0;
  for (let d = start; d < start + 9; d++) {
    assert(dailyOperation(d, []).difficulty === 'easy', 'a first-ever player gets Easy');
    assert(['easy', 'medium'].includes(dailyOperation(d, [entry('win')]).difficulty), 'a newcomer gets at most Medium');
    const v = dailyOperation(d, vet);
    assert(v.difficulty === dailyOperation(d).difficulty, 'a veteran keeps the day rotation');
    if (v.difficulty === 'hard') hardDays++;
    assert(dailyOperation(d, []).codename === v.codename && dailyOperation(d, []).rivalId === v.rivalId, 'same op for everyone');
  }
  assert(hardDays > 0, 'veterans still meet Hard days');
  const recruitOnly = Array.from({ length: 6 }, () => entry('win'));
  for (let d = start; d < start + 9; d++)
    assert(['easy', 'medium'].includes(dailyOperation(d, recruitOnly).difficulty), 'polish loop 61: wins only over Recruit cap the day at Regular');
});

check('bloc totals: only the bloc superpowers count', () => {
  const t = blocTotals(
    [
      { countryId: 'usa', winsToday: 2, battlesToday: 3, activeCommanders: 4 },
      { countryId: 'united_kingdom', winsToday: 1, battlesToday: 1, activeCommanders: 0 },
      { countryId: 'russia', winsToday: 9, battlesToday: 9, activeCommanders: 9 },
    ],
    BLOCS[0].superpowers,
  );
  assert(t.wins === 3 && t.battles === 4 && t.commanders === 4, JSON.stringify(t));
  assert(blocTotals(undefined, BLOCS[1].superpowers).wins === 0, 'no data');
});

check('nation colours: playable nations distinct at a glance, none in the accent teal', () => {
  const hue = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    if (d === 0) return 0;
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  const gap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  const ACCENT_HUE = hue('#2dd4bf');
  for (const a of PLAYABLE_COUNTRY_IDS) {
    const ha = hue(getCountry(a).color);
    assert(gap(ha, ACCENT_HUE) >= 30, `${a} ${getCountry(a).color} is too close to the accent teal`);
    for (const b of PLAYABLE_COUNTRY_IDS) {
      if (a >= b) continue;
      const hb = hue(getCountry(b).color);
      assert(gap(ha, hb) >= 30, `${a} ${getCountry(a).color} and ${b} ${getCountry(b).color} are too alike`);
    }
  }
});

check('globe clipping: no land drawn over open sea at the horizon or around the far side', () => {
  const globe = JSON.parse(readFileSync(path.join(process.cwd(), 'public/geo/globe.json'), 'utf8')) as { land: Array<Array<[number, number]>> };
  const D = Math.PI / 180;
  // The clipped outline as a plain polygon on the unit disc (limb runs subdivided into short arcs).
  const outline = (c: ClipPoint[]) => {
    const o: Array<[number, number]> = [];
    for (let i = 0; i < c.length; i++) {
      const q = c[i];
      const prev = c[(i + c.length - 1) % c.length];
      if (prev.limb && q.limb) {
        const a = Math.atan2(prev.y, prev.x);
        const d = limbSweep(prev, q);
        const k = Math.ceil(Math.abs(d) / 0.02);
        for (let s = 1; s < k; s++) o.push([Math.cos(a + (d * s) / k), Math.sin(a + (d * s) / k)]);
      }
      o.push([q.x, q.y]);
    }
    return o;
  };
  const inside = (p: Array<[number, number]>, x: number, y: number) => {
    let c = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [xi, yi] = p[i];
      const [xj, yj] = p[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  // Samples the disc; counts samples drawn as land whose lon/lat lies inside an open-sea box.
  const landOverSea = (lon0: number, lat0: number, box: [number, number, number, number]) => {
    const l0 = lon0 * D;
    const p0 = lat0 * D;
    const rings = globe.land
      .map((r) => clipRing(r, l0, p0))
      .filter((c) => c.points.length)
      .map((c) => ({ p: outline(c.points), invert: c.invert }));
    let bad = 0;
    let seen = 0;
    for (let sx = -0.99; sx <= 0.99; sx += 0.015) {
      for (let sy = -0.99; sy <= 0.99; sy += 0.015) {
        const r2 = sx * sx + sy * sy;
        if (r2 >= 1) continue;
        const z = Math.sqrt(1 - r2);
        const lat = Math.asin(z * Math.sin(p0) + sy * Math.cos(p0)) / D;
        const lon = ((((l0 + Math.atan2(sx, z * Math.cos(p0) - sy * Math.sin(p0))) / D) % 360) + 540) % 360 - 180;
        if (lon < box[0] || lon > box[1] || lat < box[2] || lat > box[3]) continue;
        seen++;
        if (rings.some((r) => inside(r.p, sx, sy) !== r.invert)) bad++;
      }
    }
    assert(seen > 100, `the sea box is on screen (${seen} samples)`);
    return bad;
  };
  const indianOcean: [number, number, number, number] = [55, 95, -40, 0];
  const northPacific: [number, number, number, number] = [155, 179, 12, 40];
  // Iran away from the centre (the player dragged the globe on), then centred.
  eq(landOverSea(51.4 + 55, 35.7, indianOcean), 0, 'Iran focus: Indian Ocean stays sea');
  eq(landOverSea(51.4 + 20, 35.7, indianOcean), 0, 'Iran focus (20 deg shift): Indian Ocean stays sea');
  eq(landOverSea(51.4, 35.7, indianOcean), 0, 'Iran centred: Indian Ocean stays sea');
  // China centred (phones): the Americas enclose the point behind the globe.
  eq(landOverSea(116.4, 39.9, northPacific), 0, 'China centred: North Pacific stays sea');
});

check('globe picks: land, pins, sea, the far side', () => {
  const globe = buildGlobe();
  const nations = PLAYABLE_NATION_ORDER.map((id) => ({ id, capital: COUNTRY_FACTS[id].capitalLonLat, rings: globe.countries[COUNTRY_FACTS[id].iso3] ?? [] }));
  const disc: Disc = { cx: 300, cy: 300, r: 276 };
  for (const n of nations) {
    const rot = [-n.capital[0], -n.capital[1] * 0.7];
    const pin = placeOnDisc(n.capital[0], n.capital[1], rot, disc);
    assert(pin !== null, `${n.id}: capital in view when centred`);
    eq(pickNation(pin.x, pin.y, rot, disc, nations, 16), n.id, `${n.id}: a click on its capital`);
    const back = placeAt(pin.x, pin.y, rot, disc)!;
    assert(Math.abs(back[0] - n.capital[0]) < 0.01 && Math.abs(back[1] - n.capital[1]) < 0.01, `${n.id}: the inverse lands where the globe drew it`);
    // Seen from the other side of the world it cannot be clicked.
    eq(placeOnDisc(n.capital[0], n.capital[1], [180 - n.capital[0], n.capital[1]], disc), null, `${n.id}: hidden on the far side`);
  }
  // Siberia, far from Moscow's pin, is Russia; the mid Atlantic and a point off the disc are nobody's.
  const siberia = placeOnDisc(100, 62, [-100, -40], disc)!;
  eq(pickNation(siberia.x, siberia.y, [-100, -40], disc, nations, 16), 'russia', 'Siberia');
  eq(pickNation(300, 300, [35, -30], disc, nations, 16), null, 'the mid Atlantic');
  eq(pickNation(5, 5, [35, -30], disc, nations, 16), null, 'off the globe');
});

check('battlefields: a climate and a place for every map, a homeland for every nation, rivals that rotate', () => {
  for (const m of MAP_CATALOG) {
    assert(MAP_CLIMATE[m.id], `${m.id}: no climate`);
    if (m.id !== 'random') assert(MAP_GLOBE_LOCATIONS[m.id], `${m.id}: no place on the globe`);
  }
  for (const id of COUNTRY_IDS) {
    const home = homelandOf(id);
    assert(home && ownerOf(home) === id, `${id}: homeland ${home}`);
    eq(battlefieldFor(id, 'homeland'), home, `${id}: fights at home unless told otherwise`);
  }
  eq(battlefieldFor('iran', 'jpn'), 'jpn', 'a chosen battlefield stays');
  for (const id of PLAYABLE_COUNTRY_IDS) {
    const met = new Set([0, 1, 2, 3].map((n) => rivalsFor(id, 'irn', n).join()));
    assert(met.size === PLAYABLE_COUNTRY_IDS.length - 1 && !met.has(id), `${id}: four battles meet ${[...met].join(' ')}`);
    eq(rivalsFor(id, 'world', 2).length, PLAYABLE_COUNTRY_IDS.length - 1, `${id}: a World War is against everyone`);
  }
});

check('the selected nation is what every play button uses', () => {
  const base = { ...getServerProfile() };
  const won = (countryId: string) => [{ countryId, result: 'win' }] as unknown as HistoryEntry[];
  eq(selectedNation(base, []), PLAYABLE_NATION_ORDER[0], 'a first visit');
  eq(selectedNation(base, won('china')), 'china', 'the last one played');
  eq(selectedNation({ ...base, favouriteNation: 'iran' }, won('china')), 'iran', 'a pick wins over history');
  // Partner nations are not playable: a stored one falls through (backlog M4.1).
  eq(selectedNation({ ...base, favouriteNation: 'japan' }, won('russia')), 'russia', 'not playable');
  const setup = playVsAiSetup({ ...base, favouriteNation: 'iran' }, []);
  eq([setup.countryId, setup.opponents.length, setup.opponents[0].difficulty, setup.oneOff].join(), 'iran,1,easy,true', 'Play vs AI: your nation, one Recruit AI, last custom setup kept');
  const lobby = { players: [{ id: 'other', countryId: 'iran' }], settings: { aiNations: [] } } as unknown as LobbyState;
  const order = nationCandidates(lobby, 'me', { ...base, favouriteNation: 'iran' }, []);
  assert(!order.includes('iran') && order[0] === PLAYABLE_NATION_ORDER[0], 'a taken nation falls to the next free one');
});

console.log(`home globe checks: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
