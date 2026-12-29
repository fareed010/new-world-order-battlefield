/** Boxes, tubes and wings, painted and put together: what the bodies of the effects are made of. */

import { BoxGeometry, BufferAttribute, Color, CylinderGeometry, Euler, Matrix4, Quaternion, Vector3, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const paint = (g: BufferGeometry, hex: number): BufferGeometry => {
  const flat = g.index ? g.toNonIndexed() : g;
  if (flat !== g) g.dispose();
  const c = new Color(hex);
  const n = flat.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  flat.setAttribute('color', new BufferAttribute(colors, 3));
  flat.deleteAttribute('uv');
  return flat;
};
export const box = (hex: number, l: number, h: number, w: number, x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0) => {
  const g = new BoxGeometry(l, h, w);
  g.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(roll, yaw, pitch, 'YZX')), new Vector3(1, 1, 1)));
  return paint(g, hex);
};
/** A tube along +X. */
export const tube = (hex: number, r0: number, r1: number, l: number, x: number, y = 0, z = 0, sides = 10) => {
  const g = new CylinderGeometry(r1, r0, l, sides);
  g.rotateZ(-Math.PI / 2);
  g.translate(x, y, z);
  return paint(g, hex);
};
export const merge = (parts: BufferGeometry[]): BufferGeometry => {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
};
/** A flat swept wing pair. */
export const wings = (hex: number, root: number, tip: number, span: number, sweep: number, x: number, y: number, thick = 0.02): BufferGeometry[] =>
  [1, -1].map((side) => {
    const g = new BoxGeometry(1, thick, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const out = p.getZ(i) + 0.5;
      const chord = root + (tip - root) * out;
      p.setXYZ(i, x + p.getX(i) * chord - sweep * out, y + p.getY(i) * (1 - out * 0.5), side * out * span);
    }
    if (side < 0) {
      // Mirrored: turn the faces outwards again.
      const index = g.index!;
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i);
        index.setX(i, index.getX(i + 2));
        index.setX(i + 2, a);
      }
    }
    g.computeVertexNormals();
    return paint(g, hex);
  });
