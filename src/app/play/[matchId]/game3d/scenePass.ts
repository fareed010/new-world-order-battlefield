/**
 * Draws the scene into its own multisampled target and hands the finished picture to the post chain. Only this
 * one target carries samples and depth; the chain's two buffers are plain, which keeps their memory small.
 */

import { DepthTexture, LinearFilter, NoBlending, RGBFormat, ShaderMaterial, UnsignedInt101111Type, UnsignedIntType, WebGLRenderTarget, type Camera, type Object3D, type Scene, type Texture, type WebGLRenderer } from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

/** Light far brighter than white in four bytes a pixel; half floats take eight and say no more to the eye. No alpha. */
export const LIGHT = { format: RGBFormat, type: UnsignedInt101111Type } as const;

/** Smoke is soft: its cover needs a fraction of the picture's width. */
const COVER_SCALE = 1 / 4;

export class ScenePass extends Pass {
  readonly target: WebGLRenderTarget;
  /** What stands between the eye and the scene without writing depth, and how much it hides (in alpha). */
  readonly veils: Object3D[] = [];
  readonly cover = new WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  private covered = false;
  private readonly quad: FullScreenQuad;

  constructor(
    private readonly scene: Scene,
    private readonly camera: Camera,
    private readonly samples: number,
  ) {
    super();
    this.needsSwap = false;
    this.target = new WebGLRenderTarget(1, 1, { ...LIGHT, samples, depthTexture: new DepthTexture(1, 1, UnsignedIntType) });
    this.quad = new FullScreenQuad(
      new ShaderMaterial({
        name: 'SceneCopy',
        depthTest: false,
        depthWrite: false,
        blending: NoBlending,
        uniforms: { picture: { value: this.target.texture } },
        vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
        fragmentShader: 'uniform sampler2D picture;\nvarying vec2 vUv;\nvoid main() { gl_FragColor = texture2D( picture, vUv ); }',
      }),
    );
  }

  /** Depth of the scene as last drawn. */
  get depth(): Texture {
    return this.target.depthTexture!;
  }

  /** Several samples a pixel, or one. */
  smooth(on: boolean): void {
    const samples = on ? this.samples : 0;
    if (samples === this.target.samples) return;
    this.target.samples = samples;
    // Made anew at the next frame.
    this.target.dispose();
  }

  override setSize(width: number, height: number): void {
    this.target.setSize(width, height);
    this.cover.setSize(Math.ceil(width * COVER_SCALE), Math.ceil(height * COVER_SCALE));
    this.covered = true;
  }

  override render(renderer: WebGLRenderer, _write: WebGLRenderTarget, read: WebGLRenderTarget): void {
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    this.veil(renderer);
    renderer.setRenderTarget(read);
    this.quad.render(renderer);
  }

  private veil(renderer: WebGLRenderer): void {
    let any = false;
    for (const v of this.veils) any ||= v.visible;
    // An empty one stays empty.
    if (!any && !this.covered) return;
    this.covered = any;
    const alpha = renderer.getClearAlpha();
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(this.cover);
    renderer.clear();
    const { autoClear } = renderer;
    renderer.autoClear = false;
    for (const v of this.veils) if (v.visible) renderer.render(v, this.camera);
    renderer.autoClear = autoClear;
    renderer.setClearAlpha(alpha);
  }

  override dispose(): void {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.cover.dispose();
    (this.quad.material as ShaderMaterial).dispose();
    this.quad.dispose();
  }
}
