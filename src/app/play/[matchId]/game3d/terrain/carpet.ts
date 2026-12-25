/**
 * A square of small things that slides along under the camera, one to a slot; the shader finds each one's place from its
 * slot. Of all the slots only those within reach and before the eye go to the graphics card.
 */

import { DynamicDrawUsage, Frustum, InstancedBufferAttribute, Matrix4, Vector3, type InstancedBufferGeometry, type PerspectiveCamera } from 'three';

/** How far the ground within reach may rise or fall from that below the camera, in tiles. */
const HILLS = 5;
/** How far a thing strays from its slot and reaches out of its place, and how far the camera goes before they are picked anew. */
const MARGIN = 0.6;
const MOVED = 0.1;
const TURNED = 0.9998;

export class Carpet {
  private share = 1;
  private readonly picked: InstancedBufferAttribute;
  private readonly frustum = new Frustum();
  private readonly matrix = new Matrix4();
  private readonly from = new Vector3(Infinity, 0, 0);
  private readonly facing = new Vector3();
  private readonly along = new Vector3();
  private readonly lean = new Float64Array(4);

  /** `slots`: x and z of each, 0 to `side` - 1, in the order in which they are left out when it is thinned (the last first). */
  constructor(
    private readonly geometry: InstancedBufferGeometry,
    private readonly slots: Float32Array,
    private readonly side: number,
    private readonly spacing: number,
  ) {
    this.picked = new InstancedBufferAttribute(slots.slice(), 2).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    geometry.setAttribute('slot', this.picked);
    geometry.instanceCount = 0;
  }

  /** Draw only this share of them. */
  thin(share: number): void {
    if (share === this.share) return;
    this.share = share;
    this.from.x = Infinity;
  }

  pick(camera: PerspectiveCamera, ground: number): void {
    const eye = camera.position;
    camera.getWorldDirection(this.along);
    if (this.from.distanceToSquared(eye) < MOVED * MOVED && this.along.dot(this.facing) > TURNED) return;
    this.from.copy(eye);
    this.facing.copy(this.along);
    const { planes } = this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const { slots, side, spacing, lean } = this;
    // The four sides of the view, each judged at whichever of the lowest and highest ground hereabouts lies further inside.
    for (let p = 0; p < 4; p++) lean[p] = Math.abs(planes[p].normal.y) * HILLS + planes[p].normal.y * ground + planes[p].constant + MARGIN;
    const out = this.picked.array;
    const [cx, cz] = [eye.x / spacing, eye.z / spacing];
    const reach = (side * spacing) / 2 + MARGIN;
    const last = Math.round((slots.length / 2) * this.share) * 2;
    let n = 0;
    for (let i = 0; i < last; i += 2) {
      const x = (slots[i] + side * Math.floor((cx - slots[i]) / side + 0.5)) * spacing;
      const z = (slots[i + 1] + side * Math.floor((cz - slots[i + 1]) / side + 0.5)) * spacing;
      const dx = x - eye.x;
      const dz = z - eye.z;
      if (dx * dx + dz * dz > reach * reach) continue;
      let seen = true;
      for (let p = 0; p < 4 && seen; p++) seen = planes[p].normal.x * x + planes[p].normal.z * z + lean[p] >= 0;
      if (!seen) continue;
      out[n++] = slots[i];
      out[n++] = slots[i + 1];
    }
    this.geometry.instanceCount = n / 2;
    if (!n) return;
    this.picked.clearUpdateRanges();
    this.picked.addUpdateRange(0, n);
    this.picked.needsUpdate = true;
  }
}
