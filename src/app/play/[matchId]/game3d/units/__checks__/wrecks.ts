/** Every type has an end of its own that comes to rest on the ground, burns out and goes away. Run by units.ts. */

import assert from 'node:assert/strict';
import { Matrix4, Vector3 } from 'three';
import type { Frame, ModuleContext } from '../../contract';
import type { Drawn } from '../batch';
import type { UnitModel } from '../models/model';
import { UnitRig } from '../rig';
import { WRECK } from '../shader';
import { Wrecks } from '../wrecks';

const DT = 1 / 20;
const HOUR = 45;
const GROUND = 3;

export function checkWreck(id: string, model: UnitModel): void {
  const naval = model.motion === 'ship';
  const air = model.motion === 'helicopter' || model.motion === 'jet';
  const terrain = { heightAt: () => (naval ? -2 : GROUND), waterLevel: naval ? 0 : GROUND - 1 };
  const frame = { dt: DT, reducedMotion: false, units: [], structures: [], seesPoint: () => true } as unknown as Frame;
  // Chance decides how each one goes: try the ways often enough to meet them all.
  for (let round = 0; round < 4; round++) {
    const wrecks = new Wrecks({ terrain } as unknown as ModuleContext, () => {});
    const rig = new UnitRig(model, round + 1);
    const floor = naval ? 0 : GROUND;
    Object.assign(rig.pose, { x: 10, y: floor + (air ? 1.6 : 0), z: 10, yaw: round });
    const drawn: Drawn = { rig, team: 0, nation: 0, foe: false, damage: 1, load: 0, light: 0, inside: false, grow: 1, lift: 0, shown: 1 };
    wrecks.add(drawn, round % 2 ? { warhead: 'cannon', dx: 1, dz: 0 } : null, frame);
    let blasts = 0;
    const at = new Map<number, Vector3>();
    let moved = 0;
    let t = 0;
    for (; t < HOUR && wrecks.count > 0; t += DT) {
      wrecks.update(frame, (d) => {
        const { x, y, z, yaw, pitch, roll } = d.rig.pose;
        assert.ok([x, y, z, yaw, pitch, roll].every(Number.isFinite), `${id}: its wreck is nowhere`);
        assert.ok(Math.hypot(x - 10, z - 10) < 8, `${id}: its wreck flew ${Math.hypot(x - 10, z - 10).toFixed(1)} tiles`);
        const part = Math.floor(d.damage / 2) * 2;
        const now = new Vector3(x, y, z);
        const before = at.get(part);
        if (t > 9 && before && !naval) moved = Math.max(moved, before.distanceTo(now));
        at.set(part, now);
        if (naval || t < 9) return;
        // The middle of the piece, wherever its origin ended up, lies just above the ground.
        const c = part === WRECK.turret ? new Vector3(...model.turret!) : new Vector3(0, model.swayY, 0);
        const up = new Matrix4().makeRotationX(roll).premultiply(new Matrix4().makeRotationZ(pitch));
        const height = (y - GROUND) / model.scale + c.applyMatrix4(up).y;
        assert.ok(height > -0.6 && height < Math.max(3.4, model.swayY + 1), `${id}: its wreck lies ${height.toFixed(1)} m over the ground`);
      });
      for (const e of wrecks.events) {
        if (e.kind === 'blast' || e.kind === 'crash') blasts++;
        assert.ok([e.x, e.y, e.z, e.size].every(Number.isFinite) && e.size >= 0, `${id}: ${e.kind} out of place`);
      }
      wrecks.begin();
    }
    assert.equal(wrecks.count, 0, `${id}: its wreck never goes away`);
    assert.ok(moved < 0.004, `${id}: its wreck still moves after 9 s (${moved.toFixed(3)} tiles a frame)`);
    assert.ok(model.motion === 'foot' ? blasts === 0 : blasts > 0, `${id}: ${blasts} blasts`);
    if (naval) assert.ok(at.get(WRECK.whole)!.y < -0.2, `${id}: it did not sink`);
  }
}
