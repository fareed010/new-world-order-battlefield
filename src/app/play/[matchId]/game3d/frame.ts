/**
 * Turns the 2D renderer's input into the Frame that render modules read. The fog rule lives here once:
 * modules receive only the entities, zones and powers the local nation may see.
 */

import type { PerspectiveCamera } from 'three';
import { MUZZLE_REVEAL_ID, SUBTILES_PER_TILE, Visibility, type Entity, type PowerEvent, type PowerZone, type Simulation } from '@/engine';
import type { EntityId, PlayerId } from '@/shared/types';
import { relationOf, seesAsOwn } from '../game/relations';
import { isEntityVisibleTo, type RenderInput, type ShotFx } from '../game/renderer';
import { CrisisLists, type CrisisFrame } from './crisis';
import type { DriveState, Frame, FxEvents, OverlayState, Quality, RememberedStructure, ViewState } from './contract';

/** Everything the 2D renderer gets, minus its canvas context. */
export type WorldInput = Omit<RenderInput, 'ctx'>;

/** Where each input field lives on the Frame. A field added to RenderInput fails to compile until it has a home. */
export const RENDER_INPUT_HOMES: Readonly<Record<keyof WorldInput, string>> = {
  dpr: 'dpr',
  cam: 'cam',
  sim: 'sim, state, units, structures',
  localNationId: 'localNationId',
  vis: 'vis',
  memory: 'memory, remembered',
  alpha: 'alpha',
  selection: 'selection',
  groupOf: 'groupOf',
  lockedOf: 'lockedOf',
  colorOf: 'colorOf',
  relationColors: 'relationColors',
  placement: 'overlay.placement',
  toolHover: 'overlay.toolHover',
  orderHover: 'overlay.orderHover',
  cursor: 'overlay.cursor',
  powerGhost: 'overlay.powerGhost',
  landing: 'the 2D overlay: the green ground while the Airlift is aimed',
  dragRect: 'overlay.dragRect',
  markers: 'overlay.markers',
  deathFx: 'fx.deaths',
  hitFlash: 'fx.hits',
  completeFx: 'fx.completes',
  promoteFx: 'fx.promotes',
  shotFx: 'fx.shots',
  droneFx: 'fx.drones',
  incomeFx: 'fx.incomes',
  strikeFx: 'fx.strikes',
  reducedMotion: 'reducedMotion',
  nowMs: 'nowMs',
};

const NONE: readonly never[] = [];
const NO_TIMES: ReadonlyMap<EntityId, number> = new Map();
/** Ticks a fired power stays in fx.powers (the 2D renderer's window). */
const POWER_EVENT_TICKS = 20;
const MAX_DT = 0.1;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

export class FrameBuilder implements Frame {
  sim!: Simulation;
  state!: Simulation['state'];
  alpha = 0;
  nowMs = 0;
  dt = 0;
  localNationId: PlayerId = '';
  vis!: Uint8Array;
  memory!: RenderInput['memory'];
  readonly units: Entity[] = [];
  readonly structures: Entity[] = [];
  readonly remembered: RememberedStructure[] = [];
  theatre: CrisisFrame | null = null;
  selection!: ReadonlySet<EntityId>;
  relationColors = false;
  cam!: RenderInput['cam'];
  drive: DriveState | null = null;
  viewW = 1;
  viewH = 1;
  dpr = 1;
  reducedMotion = false;

  private readonly zones: PowerZone[] = [];
  private readonly powers: PowerEvent[] = [];
  readonly fx: Mutable<FxEvents> = {
    shots: NONE,
    deaths: NONE,
    strikes: NONE,
    completes: NONE,
    drones: NONE,
    incomes: NONE,
    hits: NO_TIMES,
    promotes: NO_TIMES,
    zones: this.zones,
    powers: this.powers,
  };
  readonly overlay: OverlayState = { placement: null, toolHover: null, orderHover: null, cursor: null, powerGhost: null, dragRect: null, markers: NONE };

  private input!: WorldInput;
  private lastMs = -1;
  private listedTick = -2;
  private listedVis: Uint8Array | null = null;
  private readonly crisis = new CrisisLists();
  private readonly liveIds = new Set<EntityId>();

  constructor(
    readonly camera: PerspectiveCamera,
    readonly view: ViewState,
    public quality: Quality,
  ) {}

  /** Load the next frame. `dpr` and the view size are the ones the world renders at, not the 2D canvas's. */
  fill(input: WorldInput, viewW: number, viewH: number, dpr: number, drive: DriveState | null): this {
    this.input = input;
    this.sim = input.sim;
    this.state = input.sim.state;
    this.alpha = input.alpha;
    this.nowMs = input.nowMs;
    this.dt = this.lastMs < 0 ? 0 : Math.min(MAX_DT, Math.max(0, (input.nowMs - this.lastMs) / 1000));
    this.lastMs = input.nowMs;
    this.localNationId = input.localNationId;
    this.vis = input.vis;
    this.memory = input.memory;
    this.selection = input.selection;
    this.relationColors = !!input.relationColors;
    this.cam = input.cam;
    this.drive = drive;
    this.viewW = viewW;
    this.viewH = viewH;
    this.dpr = dpr;
    this.reducedMotion = !!input.reducedMotion;

    const fx = this.fx;
    fx.shots = input.shotFx ?? NONE;
    fx.deaths = input.deathFx ?? NONE;
    fx.strikes = input.strikeFx ?? NONE;
    fx.completes = input.completeFx ?? NONE;
    fx.drones = input.droneFx ?? NONE;
    fx.incomes = input.incomeFx ?? NONE;
    fx.hits = input.hitFlash ?? NO_TIMES;
    fx.promotes = input.promoteFx ?? NO_TIMES;

    const o = this.overlay;
    o.placement = input.placement;
    o.toolHover = input.toolHover ?? null;
    o.orderHover = input.orderHover ?? null;
    o.cursor = input.cursor ?? null;
    o.powerGhost = input.powerGhost ?? null;
    o.dragRect = input.dragRect;
    o.markers = input.markers;

    if (this.state.tick !== this.listedTick || input.vis !== this.listedVis) this.list();
    return this;
  }

  /** What is visible changes only with a tick or another visibility array. */
  private list(): void {
    const { sim, state, vis, localNationId, liveIds } = this;
    this.listedTick = state.tick;
    this.listedVis = vis;
    this.units.length = this.structures.length = this.remembered.length = this.zones.length = this.powers.length = 0;
    liveIds.clear();
    for (const e of state.entities) {
      if (e.hp <= 0 || !this.sees(e)) continue;
      if (e.kind === 'structure') {
        this.structures.push(e);
        liveIds.add(e.id);
      } else this.units.push(e);
    }
    this.theatre = this.crisis.read(sim, localNationId, this.units);
    for (const m of this.memory.values()) if (!liveIds.has(m.id)) this.remembered.push(m);

    // The same rules as drawPowerZones in the 2D renderer.
    const seesTile = (x: number, y: number) => vis[y * state.width + x] === Visibility.Visible;
    for (const z of sim.getPowerZones()) {
      if (z.kind === 'reveal' && z.ownerId !== localNationId) continue;
      if (z.kind === 'damage_over_time' && z.powerId !== MUZZLE_REVEAL_ID && !seesAsOwn(sim, localNationId, z.ownerId) && !seesTile(z.x, z.y)) continue;
      this.zones.push(z);
    }
    for (const ev of sim.getPowerEvents(state.tick - POWER_EVENT_TICKS)) {
      if (ev.kind === 'strike' && sim.findPlayer(ev.ownerId)?.techTree.superweapon.id === ev.powerId) continue;
      if (ev.ownerId !== localNationId && (ev.kind === 'reveal' || !seesTile(ev.x, ev.y))) continue;
      this.powers.push(ev);
    }
  }

  sees(e: Readonly<Entity>): boolean {
    return isEntityVisibleTo(this.sim, this.vis, this.localNationId, e);
  }

  seesPoint(x: number, z: number): boolean {
    const { width, height } = this.state;
    const tx = Math.floor(x);
    const ty = Math.floor(z);
    return tx >= 0 && ty >= 0 && tx < width && ty < height && this.vis[ty * width + tx] === Visibility.Visible;
  }

  shotSight(shot: ShotFx): number {
    return (this.seesEnd(shot.shooterId, shot.fromX, shot.fromY) ? 1 : 0) | (this.seesEnd(shot.targetId, shot.toX, shot.toY) ? 2 : 0);
  }

  private seesEnd(id: EntityId, subX: number, subY: number): boolean {
    const e = this.sim.getEntity(id);
    return e && e.hp > 0 ? this.sees(e) : this.seesPoint(subX / SUBTILES_PER_TILE, subY / SUBTILES_PER_TILE);
  }

  groupOf(id: EntityId): number | undefined {
    return this.input.groupOf?.(id);
  }

  lockedOf(e: Entity): boolean {
    return this.input.lockedOf?.(e) ?? false;
  }

  colorOf(ownerId: PlayerId): string {
    return this.input.colorOf(ownerId);
  }

  relationOf(ownerId: PlayerId): ReturnType<typeof relationOf> {
    return relationOf(this.sim, this.localNationId, ownerId);
  }
}
