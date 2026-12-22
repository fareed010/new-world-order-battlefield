/**
 * The order in which solid things are drawn. The ground has by far the dearest shader and lies behind nearly everything
 * else, so whatever stands on it goes first and hides it: the card then works out no ground that nobody sees. Repeated
 * things (instanced: vehicles, soldiers, buildings, trees) stand all over the map in one draw and have no depth to sort
 * by; single meshes, the ground among them, follow. Within each kind the order is three's own.
 */

import type { InstancedMesh, Object3D, WebGLRenderer } from 'three';

/** What three hands to a sort function, as far as it is needed here. */
export interface Drawn {
  readonly id: number;
  readonly object: Object3D;
  readonly material: { readonly id: number };
  readonly groupOrder: number;
  readonly renderOrder: number;
  readonly z: number;
}

const single = (d: Drawn): number => ((d.object as InstancedMesh).isInstancedMesh ? 0 : 1);

export function groundLast(a: Drawn, b: Drawn): number {
  return a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || single(a) - single(b) || a.material.id - b.material.id || a.z - b.z || a.id - b.id;
}

export function hideGroundFirst(renderer: WebGLRenderer): void {
  renderer.setOpaqueSort(groundLast as unknown as Parameters<WebGLRenderer['setOpaqueSort']>[0]);
}
