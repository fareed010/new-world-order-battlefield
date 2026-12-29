/**
 * What is drawn on the battlefield for FPV drones, over the 3D view and the 2D one alike: how far a team reaches, the
 * hostile circles in which a signal is lost, and a mark on every drone that is seen, as it is a few pixels from command height.
 */

import type { Box } from '../game3d/hudBoxes';
import { SUBTILES_PER_TILE, lerpPosition, type Entity, type Simulation } from '@/engine';
import type { PlayerId } from '@/shared/types';
import { shareInView, strokeDashed } from './dashedRoute';
import { RING, fallsInside, reachOf } from './droneDesk';
import { HOSTILE, INK, READY, SHADOW } from './hudInk';
import { gridToScreen, type Camera, type Point } from './iso';
import { mapWord } from './keepOut';
import { seenEntities } from './known';
import { isEntityVisibleTo, unitOnScreen } from './renderer';

const TAU = Math.PI * 2;
/** Corners of a circle on the ground. */
const CORNERS = 72;
/** A drone is jammed half a tile further out than the figure of its jammer says. */
const SPARE = 0.5;
/** Room round a drone for its mark, in px at least. */
const MARK = 11;

/** How a flight ended, written where it ended: in a battle the line of notices has worse to tell. */
export interface DroneWord {
  x: number;
  y: number;
  text: string;
  bornMs: number;
}
export const DRONE_WORD_MS = 3000;

export interface DroneMarksInput {
  words: readonly DroneWord[];
  ctx: CanvasRenderingContext2D;
  dpr: number;
  cam: Camera;
  sim: Simulation;
  nationId: PlayerId;
  vis: Uint8Array;
  alpha: number;
  /** The teams about to be sent: those selected, or all that are ready while the button aims. */
  teams: readonly Entity[];
  /** Where nothing may be written; every drone's mark is added, or an event's label hides it. */
  taken: Box[];
}

/** The parts of a circle on the ground that are in view. */
function ring(cam: Camera, x: number, y: number, r: number): [Point, Point][] {
  const at = (i: number) => gridToScreen(cam, x + Math.cos((i / CORNERS) * TAU) * r, y + Math.sin((i / CORNERS) * TAU) * r);
  const out: [Point, Point][] = [];
  let from = at(0);
  for (let i = 1; i <= CORNERS; i++) {
    const to = at(i);
    if (shareInView(from, to, cam)) out.push([from, to]);
    from = to;
  }
  return out;
}

function stroke(ctx: CanvasRenderingContext2D, lines: readonly (readonly [Point, Point])[], color: string, width: number): void {
  for (const [w, c] of [[width + 2.5, SHADOW], [width, color]] as const) {
    ctx.lineWidth = w;
    ctx.strokeStyle = c;
    ctx.beginPath();
    let end: Point | null = null;
    for (const [a, b] of lines) {
      if (end !== a) ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      end = b;
    }
    ctx.stroke();
  }
}

export function drawDroneMarks(inp: DroneMarksInput): void {
  const { ctx, dpr, cam, sim, nationId, vis, teams, taken } = inp;
  if (!sim.config.drones) return;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineJoin = ctx.lineCap = 'round';
  // The drones first, so that every word keeps clear of them.
  for (const d of seenEntities(sim, vis, nationId)) if (d.flight && !d.flight.end && d.hp > 0) drawDrone(inp, d);
  if (teams.length) {
    drawJammers(inp);
    for (const t of teams) stroke(ctx, ring(cam, t.x / SUBTILES_PER_TILE, t.y / SUBTILES_PER_TILE, reachOf(sim, t)), RING.reach, 2);
  }
  for (const w of inp.words) {
    const at = gridToScreen(cam, w.x / SUBTILES_PER_TILE, w.y / SUBTILES_PER_TILE);
    if (shareInView(at, { x: at.x + 1, y: at.y }, cam)) mapWord(ctx, cam, w.text, at.x, at.y - 34, INK, taken);
  }
  ctx.restore();
}

/** Outer line: here the signal goes. Inner line: a drone gets no further than this. Between them it still hits. */
function drawJammers({ ctx, cam, sim, nationId, taken }: DroneMarksInput): void {
  const inside = fallsInside(sim, nationId);
  if (inside === null || inside === Infinity) return;
  for (const j of sim.knownJammers(nationId)) {
    const [x, y] = [j.x / SUBTILES_PER_TILE, j.y / SUBTILES_PER_TILE];
    const outer = j.tiles + SPARE;
    const inner = Math.max(0, outer - inside);
    const hatch: [Point, Point][] = [];
    for (let i = 0; i < CORNERS; i++) {
      const [a, b] = [(i / CORNERS) * TAU, ((i + 1.6) / CORNERS) * TAU];
      const from = gridToScreen(cam, x + Math.cos(a) * outer, y + Math.sin(a) * outer);
      const to = gridToScreen(cam, x + Math.cos(b) * inner, y + Math.sin(b) * inner);
      if (shareInView(from, to, cam)) hatch.push([from, to]);
    }
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = RING.jam;
    ctx.beginPath();
    for (const [a, b] of hatch) {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    stroke(ctx, ring(cam, x, y, outer), RING.jam, 2);
    if (inner > 0) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = RING.jam;
      strokeDashed(ctx, cam, ring(cam, x, y, inner), [6, 5]);
      ctx.setLineDash([]);
    }
    const mid = gridToScreen(cam, x, y);
    if (shareInView(mid, { x: mid.x + 1, y: mid.y }, cam)) mapWord(ctx, cam, 'Jams drones', mid.x, mid.y, RING.jam, taken);
  }
}

/** Four corners round the drone; a hostile one stands on its point. Its line goes to what it hunts, if that is known. */
function drawDrone({ ctx, cam, sim, nationId, vis, alpha, taken }: DroneMarksInput, d: Entity): void {
  const mine = d.ownerId === nationId;
  const ally = mine || sim.isAllied(d.ownerId, nationId);
  const color = ally ? READY : HOSTILE;
  const p = lerpPosition(d, alpha);
  const { body } = unitOnScreen(cam, d, p.x / SUBTILES_PER_TILE, p.y / SUBTILES_PER_TILE);
  const target = d.targetId === null ? undefined : sim.getEntity(d.targetId);
  // Whom a hostile drone hunts is known to the hunted alone, and only once they see it coming.
  const told = target && target.hp > 0 && (mine ? isEntityVisibleTo(sim, vis, nationId, target) : target.ownerId === nationId && d.flight!.lit);
  if (told) {
    const half = target.kind === 'structure' ? 0.5 : 0;
    const to = gridToScreen(cam, target.x / SUBTILES_PER_TILE + target.tileW * half, target.y / SUBTILES_PER_TILE + target.tileH * half);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = color;
    strokeDashed(ctx, cam, [[body, to]], [5, 6]);
    ctx.setLineDash([]);
  }
  // A drone on a thread of glass: the thread, for those who hold its end.
  const team = mine && sim.getUnitDef(d)?.flight?.linkTicks === null ? sim.getEntity(d.flight!.teamId) : undefined;
  if (team && team.hp > 0) stroke(ctx, [[gridToScreen(cam, team.x / SUBTILES_PER_TILE, team.y / SUBTILES_PER_TILE), body]], INK, 1);
  const r = Math.max(MARK, 13 * cam.zoom);
  taken.push({ x0: body.x - r, y0: body.y - r, x1: body.x + r, y1: body.y + r });
  const turn = ally ? Math.PI / 4 : 0;
  const lines: [Point, Point][] = [];
  for (let i = 0; i < 4; i++) {
    const at = (a: number, far: number): Point => ({ x: body.x + Math.cos(a) * far, y: body.y + Math.sin(a) * far });
    const corner = turn + (i * Math.PI) / 2;
    const tip = at(corner, r);
    lines.push([at(corner - 0.42, r * 0.78), tip], [tip, at(corner + 0.42, r * 0.78)]);
  }
  stroke(ctx, lines, color, 2);
}
