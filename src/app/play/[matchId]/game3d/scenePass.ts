/**
 * Draws the scene into its own multisampled target and hands the finished picture to the post chain. Only this
 * one target carries samples and depth; the chain's two buffers are plain, which keeps their memory small.
 */

import { DepthTexture, NoBlending, RGBFormat, ShaderMaterial, UnsignedInt101111Type, UnsignedIntType, WebGLRenderTarget, type Camera, type Scene, type Texture, type WebGLRenderer } from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

/** Light far brighter than white in four bytes a pixel; half floats take eight and say no more to the eye. No alpha. */
export const LIGHT = { format: RGBFormat, type: UnsignedInt101111Type } as const;

export class ScenePass extends Pass {
  readonly target: WebGLRenderTarget;
  private readonly quad: FullScreenQuad;

  constructor(
    private readonly scene: Scene,
    private readonly camera: Camera,
    samples: number,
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

  setSamples(samples: number): void {
    if (this.target.samples === samples) return;
    this.target.samples = samples;
    // Rebuilt with the new count on its next use.
    this.target.dispose();
  }

  override setSize(width: number, height: number): void {
    this.target.setSize(width, height);
  }

  override render(renderer: WebGLRenderer, _write: WebGLRenderTarget, read: WebGLRenderTarget): void {
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(read);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    (this.quad.material as ShaderMaterial).dispose();
    this.quad.dispose();
  }
}
