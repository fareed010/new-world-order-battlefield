/** The sun's cascaded shadows, fitted to the part of the view that has ground in it. */

import { PerspectiveCamera, type Camera } from 'three';
import { SunLightShadow } from 'three/examples/jsm/lights/SunLightShadow.js';
import type { SunLight } from 'three/examples/jsm/lights/SunLight.js';

export class FittedSunShadow extends SunLightShadow {
  /** Distances from the eye between which shadows are drawn. */
  from = 0.1;
  to = 100;
  private readonly slice = new PerspectiveCamera();

  override updateMatrices(light: SunLight, viewCamera?: Camera): void {
    const view = viewCamera as PerspectiveCamera | undefined;
    if (!view?.isPerspectiveCamera) return super.updateMatrices(light, viewCamera!);
    const slice = this.slice;
    // From high above, the first metres below the eye are empty air: spend no shadow texels there.
    slice.fov = view.fov;
    slice.aspect = view.aspect;
    slice.near = Math.max(view.near, this.from);
    slice.far = Math.min(view.far, this.to);
    slice.coordinateSystem = view.coordinateSystem;
    slice.updateProjectionMatrix();
    slice.matrixWorld.copy(view.matrixWorld);
    this.camera.far = slice.far;
    super.updateMatrices(light, slice);
  }
}
