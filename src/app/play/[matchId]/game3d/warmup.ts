/**
 * Everything the first pictures need on the graphics card, put there in small pieces while the loading screen
 * is up: shader programs, compiled side by side by the driver, and textures.
 */

import { BackSide, BufferGeometry, DoubleSide, FrontSide, Material, Mesh, MeshDepthMaterial, PointLight, Scene, ShaderMaterial, Texture, type Camera, type Object3D, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { breathe, inSlices } from './offthread';

export interface Warmth {
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly camera: Camera;
  /** What the scene is drawn into: programs differ between it and the screen. */
  readonly target: WebGLRenderTarget;
  readonly passes: readonly Pass[];
  /** Drawn by themselves over the picture (ModuleContext.veils), some of them long after the first one. */
  readonly veils: readonly Object3D[];
  /** True once there is nobody left to warm up for. */
  readonly over: () => boolean;
}

/** Longest wait for the driver's compiler; what is not ready by then is waited for when it is drawn. */
const COMPILE_MS = 8000;

type Compiler = Omit<Warmth, 'passes' | 'veils'>;

/** Programs of what is drawn alone, away from the lights and the haze of the scene: into a shadow map, a probe or a post pass. */
async function compileApart({ renderer, camera, target, over }: Compiler, meshes: readonly (readonly [Mesh, Material])[]): Promise<unknown> {
  const nowhere = new Scene();
  const compiled: Promise<unknown>[] = [];
  await inSlices(meshes, ([mesh, material]) => {
    if (over()) return;
    const own = mesh.material;
    mesh.material = material;
    renderer.setRenderTarget(target);
    compiled.push(renderer.compileAsync(mesh, camera, nowhere));
    renderer.setRenderTarget(null);
    mesh.material = own;
  });
  return Promise.all(compiled);
}

const orTooLong = (work: Promise<unknown>) => Promise.race([work, new Promise((r) => setTimeout(r, COMPILE_MS))]);

/** For a module whose first update already draws, as the sky bakes its light. */
export async function compileModule(to: Compiler, object: Object3D): Promise<void> {
  const meshes: [Mesh, Material][] = [];
  object.traverse((o) => {
    const { material } = o as Mesh;
    if (material && !Array.isArray(material)) meshes.push([o as Mesh, material]);
  });
  await orTooLong(compileApart(to, meshes));
}

/** Which faces throw the shadow, as WebGLShadowMap chooses them. */
const SHADOW_SIDE = { [FrontSide]: BackSide, [BackSide]: FrontSide, [DoubleSide]: DoubleSide } as const;

export async function warmUp(to: Warmth): Promise<void> {
  const { renderer, scene, camera, target, passes, veils, over } = to;
  const seen = new Set<Material>();
  const drawn: Mesh[] = [];
  const apart: [Mesh, Material][] = [];
  const flashes: Object3D[] = [];
  scene.traverseVisible((o) => {
    if (o instanceof PointLight) flashes.push(o);
  });
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.material || Array.isArray(mesh.material)) return;
    const { material, customDepthMaterial } = mesh;
    if (mesh.castShadow && customDepthMaterial && !seen.has(customDepthMaterial)) {
      seen.add(customDepthMaterial);
      apart.push([mesh, customDepthMaterial]);
    }
    if (seen.has(material)) return;
    seen.add(material);
    drawn.push(mesh);
    if (mesh.castShadow && !customDepthMaterial) apart.push([mesh, new MeshDepthMaterial({ side: material.shadowSide ?? SHADOW_SIDE[material.side] })]);
  });
  for (const v of veils) if (v instanceof Mesh && v.material instanceof Material) apart.push([v, v.material]);
  const triangle = new BufferGeometry();
  for (const m of passes.flatMap(materialsOf)) apart.push([new Mesh(triangle), m]);
  const compiled: Promise<unknown>[] = [];
  await inSlices(drawn, (mesh) => {
    if (over()) return;
    renderer.setRenderTarget(target);
    compiled.push(renderer.compileAsync(mesh, camera, scene));
    // From orbit the battlefield is hidden and its flashes with it, and a program is made for a number of lights:
    // what draws the sky and the Earth is needed for both.
    if (mesh.material instanceof ShaderMaterial) {
      for (const l of flashes) l.visible = !l.visible;
      compiled.push(renderer.compileAsync(mesh, camera, scene));
      for (const l of flashes) l.visible = !l.visible;
    }
    renderer.setRenderTarget(null);
  });
  compiled.push(compileApart(to, apart));
  await orTooLong(Promise.all(compiled));

  const textures = new Set<Texture>();
  for (const m of seen) {
    // Materials with patched shaders keep their own uniforms beside the standard ones.
    const { uniforms } = renderer.properties.get(m) as { uniforms?: Record<string, { value: unknown }> };
    for (const v of [...Object.values(m), ...Object.values(uniforms ?? {}).map((u) => u?.value)]) if (v instanceof Texture && isPicture(v)) textures.add(v);
  }
  for (const t of textures) {
    if (over()) return;
    renderer.initTexture(t);
    await breathe();
  }
  await caughtUp(renderer);
  // What each program wants to be told is asked now: between two draws the answer waits for the first of them.
  await inSlices([...(renderer.info.programs ?? [])], (program) => {
    if (over()) return;
    program.getUniforms();
    program.getAttributes();
  });
}

/** Until the graphics card has done everything asked of it so far: the first question put to it before then would wait for all of it at once. */
async function caughtUp(renderer: WebGLRenderer): Promise<void> {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return;
  gl.flush();
  const since = performance.now();
  while (gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED && performance.now() - since < COMPILE_MS) await new Promise((r) => setTimeout(r, 8));
  gl.deleteSync(fence);
}

/** Has its own pixels, already loaded; what is drawn by the renderer itself has none. */
function isPicture(t: Texture): boolean {
  const { isRenderTargetTexture, isDepthTexture } = t as Texture & { isDepthTexture?: boolean };
  return t.version > 0 && !isRenderTargetTexture && !isDepthTexture;
}

/** The materials a post pass draws with, its own or those of its full-screen quads. */
function materialsOf(pass: Pass): Material[] {
  return Object.values(pass).flatMap((v: unknown) => (Array.isArray(v) ? v : [v, (v as { material?: unknown } | null)?.material])).filter((v): v is Material => v instanceof Material);
}
