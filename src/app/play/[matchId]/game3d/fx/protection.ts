/** Active protection (UnitDefinition.guards): a launcher with a lamp on either side of the turret, lit while its charge is there, and the shot that meets a rocket. */

import { BoxGeometry, Color, DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { chargesLeft, type Entity } from '@/engine';
import type { Frame, ModuleContext, UnitPose } from '../contract';
import { pointOnUnit } from '../unitPoint';
import { explode } from './blasts';
import { SPARK } from './particles';
import { between, spread } from './random';
import type { Stage } from './stage';

const MOST = 48;
/** From the pivot of the turret: back and out as shares of half the hull, up in tiles. */
const SEAT = { back: 0.34, out: 0.66, up: 0.115 } as const;
const LIT = new Color(0.35, 2.9, 0.7);
const SPENT = new Color(0.09, 0.015, 0.012);
/** How far before the middle of what it guards a rocket ends, in tiles. */
export const STOPPED_AT = 0.95;
/** Splinters thrown at it, and their speed in tiles a second. */
const FAN = { count: 22, speed: 17 } as const;

export class ProtectionFx {
  readonly object = new Group();
  private readonly boxes: InstancedMesh;
  private readonly lamps: InstancedMesh;
  private readonly pose: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  private readonly at = new Vector3();
  private readonly seat = new Vector3();
  private readonly turn = new Quaternion();
  private readonly lean = new Euler(0, 0, 0, 'YZX');
  private readonly size = new Vector3();
  private readonly matrix = new Matrix4();

  constructor(
    private readonly st: Stage,
    private readonly ctx: ModuleContext,
  ) {
    this.boxes = new InstancedMesh(new BoxGeometry(0.075, 0.05, 0.05), new MeshStandardMaterial({ color: 0x5b5a4c, roughness: 0.85, metalness: 0.1 }), MOST);
    this.lamps = new InstancedMesh(new BoxGeometry(0.042, 0.016, 0.034), new MeshBasicMaterial({ toneMapped: false }), MOST);
    this.lamps.setColorAt(0, SPENT);
    this.boxes.castShadow = true;
    for (const m of [this.boxes, this.lamps]) {
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      m.visible = false;
      this.object.add(m);
    }
  }

  /** `frame.units` is what the player may see: nobody learns of a charge on a tank in the fog. */
  update(frame: Frame): void {
    let n = 0;
    for (const e of frame.units) {
      const guards = frame.sim.getUnitDef(e)?.guards;
      if (!guards || n + guards.charges > MOST) continue;
      if (frame.view.mode === 'first' && frame.view.followId === e.id) continue;
      if (!this.seats(e)) continue;
      const left = chargesLeft(e, guards, frame.state.tick);
      const { pose: p, seat } = this;
      const side = seat.z;
      this.turn.setFromEuler(this.lean.set(p.roll, -p.yaw - p.turretYaw, p.pitch));
      const grown = p.scale ?? 1;
      for (let i = 0; i < guards.charges; i++) {
        this.point(i, side, 0);
        this.boxes.setMatrixAt(n, this.matrix.compose(this.at, this.turn, this.size.setScalar(grown)));
        // From a height the lamp is all there is to read, so it grows more than the tank does.
        this.point(i, side, 0.03);
        this.lamps.setMatrixAt(n, this.matrix.compose(this.at, this.turn, this.size.setScalar(grown * (1 + 1.6 * this.st.aloft))));
        this.lamps.setColorAt(n, i < left ? LIT : SPENT);
        n++;
      }
    }
    for (const m of [this.boxes, this.lamps]) {
      m.count = n;
      m.visible = n > 0;
      m.instanceMatrix.needsUpdate = true;
    }
    this.lamps.instanceColor!.needsUpdate = true;
  }

  /** Where its launchers sit, for the pose of this frame; false when it is not drawn. */
  private seats(e: Entity): boolean {
    const { units } = this.ctx.modules;
    const a = units?.anchors(e);
    const body = units?.bodyOf?.(e);
    if (!a || !body || !units!.pose(e.id, this.pose)) return false;
    this.seat.set(a.turretPivot.x - SEAT.back * body.long, a.turretPivot.y + SEAT.up, SEAT.out * body.wide);
    this.pivot = a.turretPivot;
    return true;
  }
  private pivot: Readonly<Vector3> = new Vector3();

  /** The place of launcher `i`, `up` over its middle, into `at`. */
  private point(i: number, side: number, up: number): void {
    const { seat, pose, at } = this;
    pointOnUnit(at.set(seat.x, seat.y + up, i % 2 ? -side : side), this.pivot, pose.turretYaw, 0, pose, at);
  }

  /**
   * A rocket on its way to `e` met at `x, y, z`: a flash on the turret, a fan of splinters and the rocket bursting in the air.
   * (dx, dz) is the way it flew. The burst and the ring on the ground stay in reduced motion, where nothing flashes.
   */
  stop(e: Entity, x: number, y: number, z: number, dx: number, dz: number): void {
    const { st } = this;
    if (this.seats(e)) {
      // The launcher on the side it comes from.
      const a = this.pose.yaw + this.pose.turretYaw;
      this.point(dx * Math.sin(a) - dz * Math.cos(a) > 0 ? 0 : 1, this.seat.z, 0.03);
      const { x: ax, y: ay, z: az } = this.at;
      st.glow(ax, ay, az, 0.5, 0.09, 12, 11, 8);
      const reach = Math.hypot(x - ax, y - ay, z - az) || 1;
      for (let i = 0; i < (st.calm ? 0 : FAN.count); i++) st.tracer(ax, ay, az, x + spread() * 0.35, y + spread() * 0.25, z + spread() * 0.35, FAN.speed, 0.22, 0.011, 12, 10, 6, between(0, 0.03) * reach);
    }
    explode(st, x, y, z, 0.36, { debris: 5, scorch: 0, smoke: 0.9, air: true });
    st.glow(x, y, z, 1.5, 0.1, 13, 12, 10);
    st.light(x, y + 0.3, z, 7, 26, 0.16, 1, 0.92, 0.75);
    st.shake(x, y, z, 0.22);
    // What is left of it goes on past the tank.
    for (let i = 0; i < st.many(16); i++) {
      const s = st.seed(SPARK, x, y, z, between(0.35, 0.9), between(0.008, 0.014), 0.003);
      s.vx = dx * between(1, 5) + spread() * 3;
      s.vy = between(-0.5, 2.6);
      s.vz = dz * between(1, 5) + spread() * 3;
      s.drag = 1.4;
      s.lift = -8;
      s.stretch = st.calm ? 0 : 0.04;
      s.r = 12;
      s.g = 7;
      s.b = 2.6;
      s.ground = st.ground(x, z);
      st.emit();
    }
  }

  dispose(): void {
    for (const m of [this.boxes, this.lamps]) {
      m.geometry.dispose();
      (m.material as MeshStandardMaterial | MeshBasicMaterial).dispose();
      m.dispose();
    }
  }
}
