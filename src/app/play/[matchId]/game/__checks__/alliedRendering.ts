/**
 * Allied rendering checks (backlog M3.3), run by `npm run test:relay`. Pure: a real Simulation in
 * 'blocs' diplomacy (four nations, two blocs: A+B and C+D) next to a legacy free-for-all one.
 *
 * Acceptance ("a skirmish in blocs mode shows ally vision and borders correctly"):
 * - Ally vision: every tile an ally's unit stands on is Visible to the local nation, and allied units
 *   and structures count as seen (isEntityVisibleTo) wherever they are; enemies far away do not.
 * - FogMemory never remembers an allied structure (they are drawn live on the map and minimap).
 * - Borders: no line between two allies' territories; lines against enemies and unowned ground.
 * - Right-clicking an ally orders MOVE (and the sim would drop an ATTACK on it); enemies get ATTACK.
 * - A leaving ally: relation 'leaving', a countdown from LEAVE_NOTICE, vision dropped, the remaining
 *   member may attack it while the leaver may not attack back; afterwards plain 'enemy'.
 * - Legacy free-for-all: every other nation is an enemy and every border is drawn (unchanged look).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { LEAVE_NOTICE, MIN_MEMBERSHIP, NEUTRAL_OWNER_ID, Simulation, Visibility, type Entity, type LocalCommand } from '@/engine';
import { SUBTILES_PER_TILE } from '@/config/units';
import { compareCommands, type GameCommand, type MatchConfig } from '@/shared/types';
import { FogMemory } from '../fogMemory';
import { RALLY_FLAG_COLOR, drawRallyPoints, drawUnitOverlay, isEntityVisibleTo, renderMinimap, shotParts, type RenderInput } from '../renderer';
import { TacMap, type TacMapInput } from '../tacMap';
import type { Camera } from '../iso';
import { hpColor, hpCondition } from '../colors';
import {
  LEAVING_RING_COLOR,
  RELATION_COLORS,
  RELATION_MARKS,
  drawsBorder,
  leavingFraction,
  leavingSecondsLeft,
  leavingTicksLeft,
  relationOf,
  rightClickOrder,
  seesAsOwn,
  structurePip,
  territoryFriendship,
  type Relation,
} from '../relations';

let failures = 0;
let passed = 0;
function check(cond: unknown, msg: string) {
  if (cond) passed++;
  else {
    failures++;
    console.error(`  FAIL ${msg}`);
  }
}

const [A, B, C, D] = ['n-a', 'n-b', 'n-c', 'n-d'];
const NATIONS = [
  { id: A, name: 'A', slot: 0, countryId: 'usa', blocId: 'x' },
  { id: B, name: 'B', slot: 1, countryId: 'germany', blocId: 'x' },
  { id: C, name: 'C', slot: 2, countryId: 'china', blocId: 'y' },
  { id: D, name: 'D', slot: 3, countryId: 'australia', blocId: 'y' },
];
const config = (blocs: boolean): MatchConfig => ({
  matchId: blocs ? 'ALLY' : 'FFA',
  matchSeed: 4242,
  tickRateHz: 20,
  inputDelayTicks: 3,
  mapId: 'random',
  players: blocs ? NATIONS : NATIONS.map(({ id, name, slot, countryId }) => ({ id, name, slot, countryId })),
  ...(blocs ? { diplomacy: 'blocs' as const } : {}),
});

function makeSim(blocs: boolean) {
  const sim = new Simulation(config(blocs));
  const seqs = new Map<string, number>();
  const step = (list: [string, LocalCommand][] = []) => {
    const tick = sim.tick + 1;
    const cmds = list.map(([sender, body]) => {
      const seq = seqs.get(sender) ?? 0;
      seqs.set(sender, seq + 1);
      return { ...body, playerId: sender, tick, seq } as unknown as GameCommand;
    });
    sim.step(cmds.sort(compareCommands));
  };
  for (let i = 0; i < 5; i++) step();
  return { sim, step };
}

const live = (sim: Simulation, nation: string, kind: Entity['kind']) =>
  sim.state.entities.filter((e) => e.ownerId === nation && e.kind === kind && e.hp > 0 && e.transportId === null);
const tileOf = (sim: Simulation, e: Entity) => Math.floor(e.y / SUBTILES_PER_TILE) * sim.state.width + Math.floor(e.x / SUBTILES_PER_TILE);
const code = (sim: Simulation, id: string) => sim.state.players.findIndex((p) => p.id === id) + 1;

// --- Relations and colours ------------------------------------------------------------------------
{
  const { sim } = makeSim(true);
  check(relationOf(sim, A, A) === 'self', 'own nation is self');
  check(relationOf(sim, A, B) === 'ally' && relationOf(sim, B, A) === 'ally', 'bloc mates are allies');
  check(relationOf(sim, A, C) === 'enemy' && relationOf(sim, A, D) === 'enemy', 'the other bloc is hostile');
  check(relationOf(sim, A, NEUTRAL_OWNER_ID) === 'enemy', 'the neutral owner is never an ally');
  check(new Set(Object.values(RELATION_COLORS)).size === 4, 'relation colours are distinct');
  const warn = /--warn: (#[0-9a-f]{6});/.exec(readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8'))?.[1];
  check(RELATION_COLORS.leaving === warn && LEAVING_RING_COLOR === warn, `a leaving ally has one colour everywhere: the --warn token (${warn})`);
  check(leavingTicksLeft(sim, A, B) === null && leavingSecondsLeft(sim, A, B) === null, 'no countdown without a leave notice');
}

// --- Structure pips (polish loop 58: enemy buildings had no marker, only allied ones) ---------------
{
  const { sim } = makeSim(true);
  check(structurePip(sim, A, B) === 'ally', 'an allied structure gets the ally pip');
  check(structurePip(sim, A, C) === 'enemy' && structurePip(sim, A, D) === 'enemy', 'an enemy structure gets the enemy marker');
  check(structurePip(sim, A, A) === null, 'own structures get no pip');
  check(structurePip(sim, A, NEUTRAL_OWNER_ID) === null, 'neutral structures get no pip');
  const ffa = makeSim(false).sim;
  check(structurePip(ffa, A, B) === 'enemy', 'free-for-all: every other nation\'s structure is marked as an enemy');
}

// --- Ally vision ----------------------------------------------------------------------------------
{
  const { sim } = makeSim(true);
  const vis = sim.getVisibility(A);
  const allyUnits = live(sim, B, 'unit');
  const allyStructures = live(sim, B, 'structure');
  check(allyUnits.length > 0, 'the ally has starting units');
  check(
    allyUnits.every((u) => vis[tileOf(sim, u)] === Visibility.Visible),
    'every tile an ally unit stands on is visible to the local nation (merged fog)',
  );
  check(
    [...allyUnits, ...allyStructures].every((e) => isEntityVisibleTo(sim, vis, A, e)),
    'allied units and structures are seen like own ones',
  );
  const enemyHidden = live(sim, C, 'unit').filter((u) => vis[tileOf(sim, u)] !== Visibility.Visible);
  check(enemyHidden.length > 0, 'some enemy units start outside the merged vision');
  check(enemyHidden.every((u) => !isEntityVisibleTo(sim, vis, A, u)), 'enemy units outside vision stay hidden');
  // FogMemory: never remembers allied structures, still remembers visible enemy ones.
  const mem = new FogMemory(A);
  mem.update(sim, vis);
  check(mem.values().every((m) => m.ownerId !== B && m.ownerId !== A), 'FogMemory holds no own or allied structure');
  const ffa = makeSim(false).sim;
  check(!seesAsOwn(ffa, A, B) && relationOf(ffa, A, B) === 'enemy', 'free-for-all: the former bloc mate is an enemy');
  check(
    live(ffa, B, 'unit').some((u) => !isEntityVisibleTo(ffa, ffa.getVisibility(A), A, u)),
    'free-for-all: no shared vision',
  );
}

// --- Hostile-only borders -------------------------------------------------------------------------
{
  const { sim } = makeSim(true);
  const f = territoryFriendship(sim);
  const [a, b, c, d] = [A, B, C, D].map((id) => code(sim, id));
  check(!drawsBorder(f, a, b) && !drawsBorder(f, b, a), 'no border line between allies');
  check(!drawsBorder(f, c, d), 'no border line inside the other bloc either');
  check(drawsBorder(f, a, c) && drawsBorder(f, d, b), 'border lines between hostile nations');
  check(drawsBorder(f, a, 0) && !drawsBorder(f, a, a), 'outer edge drawn, no line inside one territory');
  const ffa = makeSim(false).sim;
  const g = territoryFriendship(ffa);
  let all = true;
  for (let k = 1; k <= 4; k++) for (let j = 0; j <= 4; j++) if (drawsBorder(g, k, j) !== (j !== k)) all = false;
  check(all, 'free-for-all: every edge between different owners is drawn, as before');
}

// --- Right-click on an ally issues MOVE -----------------------------------------------------------
{
  const { sim, step } = makeSim(true);
  check(rightClickOrder(sim, A, B) === 'MOVE', 'right-click on an ally orders MOVE');
  check(rightClickOrder(sim, A, C) === 'ATTACK' && rightClickOrder(sim, A, NEUTRAL_OWNER_ID) === 'ATTACK', 'enemies and neutrals are attacked');
  check(rightClickOrder(sim, A, A) === 'MOVE', 'own entities are never attacked');
  // The sim agrees: an ATTACK on an ally is dropped, the MOVE onto it is taken.
  const mine = live(sim, A, 'unit').find((u) => sim.getUnitDef(u)?.weapon);
  const ally = live(sim, B, 'unit')[0];
  if (mine && ally) {
    step([[A, { type: 'ATTACK', unitIds: [mine.id], targetId: ally.id }]]);
    step();
    check(sim.getEntity(mine.id)?.targetId !== ally.id, 'the sim refuses to target an ally');
    const target = { x: Math.floor(ally.x / SUBTILES_PER_TILE), y: Math.floor(ally.y / SUBTILES_PER_TILE) };
    step([[A, { type: 'MOVE', unitIds: [mine.id], target }]]);
    check(sim.getEntity(mine.id)?.order === 'move', 'the MOVE onto the ally is taken');
  } else check(false, 'armed own unit and an ally unit exist');
}

// --- A leaving ally: countdown ring, vision dropped, asymmetric fire --------------------------------
{
  const { sim, step } = makeSim(true);
  while (sim.tick < MIN_MEMBERSHIP + 2) step();
  step([[B, { type: 'LEAVE_ALLIANCE' }]]);
  check(relationOf(sim, A, B) === 'leaving' && relationOf(sim, B, A) === 'leaving', 'both sides see the notice');
  const left = leavingTicksLeft(sim, A, B);
  check(left !== null && left > 0 && left <= LEAVE_NOTICE, `countdown starts at the notice (${left})`);
  check(leavingTicksLeft(sim, B, A) === left, 'the leaver sees the same countdown');
  check(leavingFraction(left ?? 0) > 0.9, 'the ring starts (nearly) full');
  check(leavingSecondsLeft(sim, A, B) === Math.ceil((left ?? 0) / 20), 'countdown in whole seconds');
  check(!seesAsOwn(sim, A, B), 'vision drops the moment the notice starts');
  check(rightClickOrder(sim, A, B) === 'ATTACK', 'the remaining member may fire on the leaver');
  check(rightClickOrder(sim, B, A) === 'MOVE', 'the leaver may not fire back during the notice');
  const vis = sim.getVisibility(A);
  const mem = new FogMemory(A);
  mem.update(sim, vis);
  const before = leavingTicksLeft(sim, A, B) ?? 0;
  for (let i = 0; i < 40; i++) step();
  check((leavingTicksLeft(sim, A, B) ?? 0) === before - 40, 'the countdown runs down with the sim tick');
  while (sim.tick < sim.findPlayer(B)!.leaveAtTick + 2 && sim.findPlayer(B)!.leaveAtTick >= 0) step();
  check(relationOf(sim, A, B) === 'enemy' && leavingTicksLeft(sim, A, B) === null, 'after the notice the leaver is a plain enemy');
  const f = territoryFriendship(sim);
  check(drawsBorder(f, code(sim, A), code(sim, B)), 'and a border line appears between them');
}

// --- Shot tracers respect fog at both ends (polish loop 20) ------------------------------------------
{
  const both = shotParts(true, true);
  check(both.tracer && both.muzzle && both.impact, 'both ends visible: tracer, flash and impact');
  const fogTarget = shotParts(true, false);
  check(!fogTarget.tracer && fogTarget.muzzle && !fogTarget.impact, 'a visible shooter at a fogged target draws only its flash (no line to the target)');
  const fogShooter = shotParts(false, true);
  check(!fogShooter.tracer && !fogShooter.muzzle && fogShooter.impact, 'a fogged shooter shows only the impact');
  const none = shotParts(false, false);
  check(!none.tracer && !none.muzzle && !none.impact, 'nothing when both ends are fogged');
}

// --- Polish loop 59: enemy units carry the structures' red chevron (a shape, not only a colour) ---
{
  const { sim } = makeSim(true);
  /** A canvas stand-in that records each fill with the fillStyle in effect and the path ops before it. */
  const recorder = () => {
    const fills: { color: string; path: string[] }[] = [];
    let path: string[] = [];
    const t: Record<string, unknown> = { fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '', globalAlpha: 1 };
    const ctx = new Proxy(t, {
      get(target, k) {
        if (k in target) return target[k as string];
        return () => {
          if (k === 'beginPath') path = [];
          else if (k === 'fill') fills.push({ color: String(target.fillStyle), path: [...path] });
          else path.push(String(k));
          return { width: 10 };
        };
      },
      set(target, k, v) {
        target[k as string] = v;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, fills };
  };
  const overlay = (unit: Entity) => overlayFills(unit).filter((f) => f.color === '#ef4444' && f.path.join() === 'moveTo,lineTo,lineTo,closePath');
  const overlayFills = (unit: Entity) => {
    const r = recorder();
    const inp = { ctx: r.ctx, cam: { zoom: 1 }, sim, localNationId: A, selection: new Set(), nowMs: 0 } as unknown as RenderInput;
    drawUnitOverlay(inp, unit, { x: 100, y: 100, w: 30, h: 20 }, 115, false);
    return r.fills;
  };
  const enemyUnit = live(sim, C, 'unit')[0];
  const ownUnit = live(sim, A, 'unit')[0];
  const allyUnit = live(sim, B, 'unit')[0];
  check(!!enemyUnit && !!ownUnit && !!allyUnit, 'setup: own, allied and enemy units exist');
  if (enemyUnit && ownUnit && allyUnit) {
    check(enemyUnit.hp === enemyUnit.maxHp && overlay(enemyUnit).length === 1, 'a full-health enemy unit gets the red chevron (no HP bar needed)');
    check(overlay(ownUnit).length === 0 && overlay(allyUnit).length === 0, 'own and allied units get no enemy chevron');
    // Playtest 12: a damaged enemy's chevron sits in the HP bar's row (left of it), not above it,
    // where it landed on the bar of the unit behind in a bunched group.
    const hp = enemyUnit.hp;
    enemyUnit.hp = Math.max(1, Math.floor(enemyUnit.maxHp / 2));
    const chev = overlay(enemyUnit);
    enemyUnit.hp = hp;
    // Recorded with box y 100, zoom 1: the bar spans y 94..98 and starts at x 100.
    const tip = (() => {
      const r = recorder();
      const inp = { ctx: r.ctx, cam: { zoom: 1 }, sim, localNationId: A, selection: new Set(), nowMs: 0 } as unknown as RenderInput;
      const pts: number[][] = [];
      const ctx = new Proxy(r.ctx as unknown as Record<string, unknown>, {
        get(target, k) {
          if (k === 'moveTo' || k === 'lineTo') return (x: number, y: number) => pts.push([x, y]);
          return target[k as string];
        },
        set(target, k, v) {
          target[k as string] = v;
          return true;
        },
      }) as unknown as CanvasRenderingContext2D;
      enemyUnit.hp = Math.max(1, Math.floor(enemyUnit.maxHp / 2));
      drawUnitOverlay({ ...inp, ctx }, enemyUnit, { x: 100, y: 100, w: 30, h: 20 }, 115, false);
      enemyUnit.hp = hp;
      return pts;
    })();
    const ys = tip.map((p) => p[1]);
    const xs = tip.map((p) => p[0]);
    check(chev.length === 1 && ys.length > 0 && Math.min(...ys) >= 90 && Math.max(...xs) <= 100, `a damaged enemy's chevron sits left of its HP bar, in its row (${JSON.stringify(tip)})`);
  }
}

// --- On both maps an enemy unit has a shape of its own, for eyes that do not tell the colours apart ---
{
  const { sim } = makeSim(true);
  const shapes = (draw: (ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => void) => {
    const seen = new Map<string, Set<string>>();
    let path: string[] = [];
    const t: Record<string, unknown> = { fillStyle: '' };
    const ctx = new Proxy(t, {
      get: (target, k) => {
        if (k in target) return target[k as string];
        if (k === 'createImageData') return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
        return () => {
          if (k === 'beginPath') path = [];
          else if (k === 'fill') seen.set(String(target.fillStyle), (seen.get(String(target.fillStyle)) ?? new Set()).add(path.join()));
          else if (k !== 'stroke') path.push(String(k));
          return { width: 10, addColorStop() {} };
        };
      },
      set: (target, k, v) => {
        target[k as string] = v;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    const canvas = { clientWidth: 256, width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
    const had = globalThis.document;
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => canvas } });
    draw(ctx, canvas);
    Object.defineProperty(globalThis, 'document', { configurable: true, value: had });
    return seen;
  };
  const vis = new Uint8Array(sim.state.width * sim.state.height).fill(2);
  const colorOf = (id: string) => RELATION_MARKS[relationOf(sim, A, id)];
  const home = live(sim, A, 'unit')[0];
  const spot = { x: home.x / SUBTILES_PER_TILE, z: home.y / SUBTILES_PER_TILE };
  for (const nation of [B, C]) for (const e of live(sim, nation, 'unit')) [e.x, e.y, e.prevX, e.prevY] = [home.x, home.y, home.x, home.y];
  const maps = {
    minimap: shapes((_, canvas) => renderMinimap(canvas, sim, vis, A, new FogMemory(A), colorOf, { x: 0, y: 0, zoom: 1, viewW: 800, viewH: 600 } as Camera, 1)),
    'round map': shapes((ctx) =>
      new TacMap().draw({ ctx, w: 1280, h: 720, touch: false, sim, nationId: A, alpha: 1, nowMs: 0, visibility: vis, remembered: [], landmarks: [], squad: new Set(), sees: () => true, pilot: { drive: { ...spot, yaw: 0 }, lookYaw: 0, unitId: -1, unit: null } } as unknown as TacMapInput),
    ),
  };
  for (const [name, seen] of Object.entries(maps)) {
    const round = (rel: Relation) => [...(seen.get(RELATION_MARKS[rel]) ?? [])].some((p) => p === 'arc');
    check(round('self') && round('ally'), `${name}: own and allied units are dots`);
    check(seen.has(RELATION_MARKS.enemy) && !round('enemy'), `${name}: an enemy unit is not the same dot as a friend`);
  }
}

// --- Rally flags: the producer's rally and Mining Command's (a mining rally drew no flag) ---
{
  const { sim } = makeSim(true);
  const yard = live(sim, A, 'structure')[0];
  /** The pennant outlines and labels drawn for these rally points, by colour. */
  const drawn = (main: { x: number; y: number } | null, mining: { x: number; y: number } | null) => {
    const producer = { ...yard, rallyPoint: main, miningRally: mining };
    const poles: string[] = [];
    const labels: string[] = [];
    const t: Record<string, unknown> = { fillStyle: '', strokeStyle: '' };
    const ctx = new Proxy(t, {
      get: (target, k) => (k in target ? target[k as string] : (...args: unknown[]) => void (k === 'ellipse' ? poles.push(String(target.strokeStyle)) : k === 'fillText' && labels.push(String(args[0])))),
      set: (target, k, v) => {
        target[k as string] = v;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    const cam = { x: 0, y: 0, zoom: 1, viewW: 800, viewH: 600 };
    drawRallyPoints({ ctx, cam, sim: { getEntity: () => producer }, localNationId: A, selection: new Set([yard.id]), colorOf: () => '#ffffff' } as unknown as RenderInput);
    return { flags: poles.join(), labelled: labels.includes('Mining') };
  };
  const [p, q] = [{ x: 5, y: 5 }, { x: 9, y: 7 }];
  const { main, mining } = RALLY_FLAG_COLOR;
  const is = (got: ReturnType<typeof drawn>, flags: string, labelled: boolean, msg: string) => check(got.flags === flags && got.labelled === labelled, `rally flags: ${msg} (${JSON.stringify(got)})`);
  is(drawn(p, null), main, false, 'the producer rally alone');
  is(drawn(null, q), mining, true, 'a mining rally alone shows its own labelled flag');
  is(drawn(p, q), `${main},${mining}`, true, 'both, told apart by colour and label');
  is(drawn(p, { ...p }), main, false, 'one flag when both are the same tile');
  is(drawn(null, null), '', false, 'none without a rally');
}

// --- Polish loop 59: the HP bar colour and the condition word share one threshold ---
{
  const word: Record<string, string> = { healthy: '#4ade80', damaged: '#facc15', critical: '#ef4444' };
  const fracs = [1, 0.61, 0.55, 0.51, 0.5, 0.31, 0.28, 0.26, 0.25, 0.1, 0];
  check(fracs.every((f) => hpColor(f) === word[hpCondition(f)]), 'every HP fraction: bar colour matches the condition word');
  check(hpCondition(0.76) === 'healthy' && hpCondition(0.6) === 'damaged' && hpCondition(0.28) === 'damaged' && hpCondition(0.25) === 'critical', 'thresholds are 75% and 25%');
}

console.log(`alliedRendering: ${passed} passed, ${failures} failed`);
if (failures) process.exit(1);
