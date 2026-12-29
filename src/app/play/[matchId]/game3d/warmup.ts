/**
 * Everything the first pictures need on the graphics card, put there in small pieces while the loading screen
 * is up: shader programs, compiled side by side by the driver, and textures.
 */

import { BackSide, DoubleSide, FrontSide, Light, Material, Mesh, MeshDepthMaterial, PlaneGeometry, Scene, Texture, type Camera, type InstancedMesh, type MeshStandardMaterial, type Object3D, type WebGLRenderer, type WebGLRenderTarget } from 'three';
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

/** Programs of what is drawn alone, away from the haze of the scene: into a probe or a post pass (`nowhere`), or by its lights into a shadow map. */
async function compileApart({ renderer, camera, target, over }: Compiler, meshes: readonly (readonly [Mesh, Material])[], nowhere = new Scene()): Promise<unknown> {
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

/** three makes another program of the same material for a mesh that differs in one of these. */
function build(mesh: Mesh): string {
  const { isInstancedMesh, instanceColor } = mesh as Partial<InstancedMesh>;
  const { normal, color } = mesh.geometry.attributes;
  return [isInstancedMesh, !!instanceColor, !!normal, color?.itemSize].join();
}

/** What throws a mesh's shadow, made ready as WebGLShadowMap does it before each draw. */
function shadowOf({ material, customDepthMaterial }: Mesh): Material {
  const { side, shadowSide, map, alphaMap, alphaTest } = material as MeshStandardMaterial;
  return Object.assign(customDepthMaterial ?? new MeshDepthMaterial(), { side: shadowSide ?? SHADOW_SIDE[side], map, alphaMap, alphaTest });
}

/** The lights of a scene without its haze: a shadow map is drawn with these, and a program is made for a number of lights. */
function lightsOf(scene: Scene): Scene {
  const lights: Object3D[] = [];
  scene.traverseVisible((o) => {
    if (o instanceof Light) lights.push(o);
  });
  const lit = new Scene();
  lit.traverseVisible = (each) => lights.forEach(each);
  return lit;
}

export async function warmUp(to: Warmth): Promise<void> {
  const { renderer, scene, camera, target, passes, veils, over } = to;
  const seen = new Set<Material>();
  const met = new Set<string>();
  const drawn: Mesh[] = [];
  const apart: [Mesh, Material][] = [];
  const shadows: [Mesh, Material][] = [];
  const first = (...what: unknown[]) => met.size < met.add(what.join()).size;
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.material || Array.isArray(mesh.material)) return;
    const { material, customDepthMaterial } = mesh;
    const kind = build(mesh);
    seen.add(material);
    if (first(material.id, kind)) drawn.push(mesh);
    // With a material of its own for it, it may throw one later: some do only while the camera is near.
    if (!mesh.castShadow && !customDepthMaterial) return;
    if (customDepthMaterial) seen.add(customDepthMaterial);
    if (first('shadow', customDepthMaterial?.id ?? material.id, kind)) shadows.push([mesh, shadowOf(mesh)]);
  });
  for (const v of veils) if (v instanceof Mesh && v.material instanceof Material) apart.push([v, v.material]);
  // As the full-screen triangle of a pass: corners and places on the picture, nothing else.
  const sheet = new PlaneGeometry().deleteAttribute('normal');
  for (const m of passes.flatMap(materialsOf)) apart.push([new Mesh(sheet), m]);
  const compiled: Promise<unknown>[] = [];
  await inSlices(drawn, (mesh) => {
    if (over()) return;
    renderer.setRenderTarget(target);
    compiled.push(renderer.compileAsync(mesh, camera, scene));
    renderer.setRenderTarget(null);
  });
  compiled.push(compileApart(to, apart), compileApart(to, shadows, lightsOf(scene)));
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
