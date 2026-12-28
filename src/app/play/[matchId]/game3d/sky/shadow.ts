/** The sun's cascaded shadows, fitted to the part of the view that has ground in it. */

import { DepthFormat, DepthTexture, LessEqualCompare, LinearFilter, PerspectiveCamera, RedFormat, UnsignedIntType, WebGLRenderTarget, type Camera, type WebGLRenderer } from 'three';
import { SunLightShadow } from 'three/examples/jsm/lights/SunLightShadow.js';
import type { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import type { Spare } from '../contract';

/** From this height on (tiles) nothing on the ground moves far between two frames; below EYE_LEVEL somebody rides. */
const CALM_HEIGHT = 9;
const EYE_LEVEL = 4;

/** Every how many frames the shadows are drawn. They are a third of all that is sent to the graphics card, and most of it stands still. */
export function shadowTurns(height: number, lean: boolean, spare: Spare): number {
  if (height >= CALM_HEIGHT) return spare ? 3 : 2;
  if (spare === 2 && height >= EYE_LEVEL) return 3;
  return spare || lean ? 2 : 1;
}

export class FittedSunShadow extends SunLightShadow {
  /** Distances from the eye between which shadows are drawn. */
  from = 0.1;
  to = 100;
  private readonly slice = new PerspectiveCamera();

  /**
   * Shadow maps of this size, empty until they are drawn. Only their depth is read; three's own map would carry four
   * bytes of colour per texel as well.
   */
  resize(size: number, renderer: WebGLRenderer): void {
    if (this.map && this.mapSize.x === size) return;
    this.mapSize.setScalar(size);
    this.map?.depthTexture?.dispose();
    this.map?.dispose();
    const { x, y } = this.getFrameExtents();
    const depth = new DepthTexture(size * x, size * y, UnsignedIntType);
    depth.format = DepthFormat;
    depth.compareFunction = LessEqualCompare;
    depth.minFilter = depth.magFilter = LinearFilter;
    const map = new WebGLRenderTarget(size * x, size * y, { format: RedFormat, depthTexture: depth });
    // On the graphics card at once: from orbit no shadow is drawn, and the ground cannot be drawn with a map that is not there.
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(map);
    renderer.clear();
    renderer.setRenderTarget(before);
    this.map = map;
  }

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
