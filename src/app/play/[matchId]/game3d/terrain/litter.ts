/** Small stones on bare ground: a square of them that slides along under the camera, like the grass. */

import { IcosahedronGeometry, InstancedBufferGeometry, Mesh, MeshStandardMaterial, Vector2, type Texture } from 'three';
import type { Frame, Quality } from '../contract';
import { Carpet } from './carpet';
import type { Climate } from './climate';
import type { Heightfield } from './heightfield';
import { randomFrom } from './noise';
import { GROUND_GLSL, MATT_GLSL, NODE_UV_GLSL, NOISE_GLSL, TILE_GLSL, patchMaterial, patchShader, rgb, type SharedUniforms } from './shading';

const SIDE: Readonly<Record<Quality, number>> = { low: 0, medium: 44, high: 60 };
const SPACING = 0.13;
/** Camera height above the ground up to which they are drawn. */
const CEILING = 4;

export class Litter {
  readonly object: Mesh<InstancedBufferGeometry, MeshStandardMaterial> | null = null;
  private readonly carpet: Carpet | null = null;

  constructor(private readonly field: Heightfield, climate: Climate, shared: SharedUniforms, splat: Texture, quality: Quality) {
    const side = SIDE[quality];
    if (!side) return;
    const model = new IcosahedronGeometry(1, 0);
    const rnd = randomFrom(83);
    const p = model.attributes.position;
    // Corners at one place move together.
    const moved = new Map<string, [number, number, number]>();
    for (let i = 0; i < p.count; i++) {
      const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join();
      const to = moved.get(key) ?? [p.getX(i) * (0.75 + rnd() * 0.5), p.getY(i) * (0.4 + rnd() * 0.35), p.getZ(i) * (0.6 + rnd() * 0.4)];
      moved.set(key, to);
      p.setXYZ(i, ...to);
    }
    model.computeVertexNormals();
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', p);
    geometry.setAttribute('normal', model.attributes.normal);
    const slots = new Float32Array(side * side * 2);
    for (let i = 0; i < side * side; i++) slots.set([i % side, Math.floor(i / side)], i * 2);
    this.carpet = new Carpet(geometry, slots, side, SPACING);
    const material = new MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
    const uniforms = { ...shared, uSplat: { value: splat }, uNodes: { value: new Vector2(field.nx, field.nz) }, uRock: { value: rgb(climate.rock) }, uArid: { value: rgb(climate.arid) } };
    const half = (side * SPACING) / 2;
    patchMaterial(material, `litter-${side}`, (shader) =>
      patchShader(shader, uniforms, {
        vertexHead: `attribute vec2 slot;\nvarying vec4 vStone;\nvarying vec2 vAt;\nuniform sampler2D uSplat;\nuniform sampler2D uScars;\nuniform vec2 uNodes;\n${TILE_GLSL}\n${NODE_UV_GLSL}\n${NOISE_GLSL}\n${GROUND_GLSL}`,
        vertex: {
          beginnormal_vertex: /* glsl */ `
            vec2 cell = slot + ${side.toFixed(1)} * floor((cameraPosition.xz / ${SPACING.toFixed(4)} - slot) / ${side.toFixed(1)} + 0.5);
            float r1 = hash12(cell + 3.1);
            float r2 = hash12(cell + 47.7);
            float r3 = hash12(cell + 91.9);
            float turn = r1 * 6.2832;
            mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
            vec3 objectNormal = normal;
            objectNormal.xz = spin * objectNormal.xz;
          `,
          begin_vertex: /* glsl */ `
            vec2 at = (cell + vec2(r2, r3)) * ${SPACING.toFixed(4)};
            vec4 cover = texture2D(uSplat, nodeUv(at, uNodes));
            vec4 info = tileData(at);
            float scar = texture2D(uScars, nodeUv(at, uNodes)).r;
            float bare = max(smoothstep(0.35, 0.8, cover.a) * 0.42, max(cover.g * 0.75, smoothstep(0.02, 0.2, info.g) * 0.85));
            bare = max(max(bare, smoothstep(0.15, 0.6, scar)), smoothstep(0.1, 0.4, info.a) * 0.3);
            // They lie in drifts.
            bare *= smoothstep(0.25, 0.7, vnoise(at * 1.3 + 17.0) * 0.7 + vnoise(at * 4.7) * 0.3) * (1.0 - smoothstep(0.1, 0.5, info.b)) * (1.0 - cover.b) * (1.0 - cover.r * 0.8);
            bare *= step(0.0, at.x) * step(0.0, at.y) * step(at.x, uSize.x) * step(at.y, uSize.y) * step(0.08, info.r);
            float y = ground(at);
            float away = length(vec3(at.x, y, at.y) - cameraPosition);
            float size = mix(0.007, 0.034, r1 * r1 * r1) * step(r2, bare) * (1.0 - smoothstep(${(half - 1).toFixed(2)}, ${(half - 0.1).toFixed(2)}, away));
            vec3 transformed = position * size;
            transformed.xz = spin * transformed.xz;
            transformed += vec3(at.x, y + size * 0.12, at.y);
            vStone = vec4(position.y, r3, info.r, max(scar, smoothstep(0.2, 0.4, info.g) * 0.5));
            vAt = at;
          `,
        },
        fragmentHead: `varying vec4 vStone;\nvarying vec2 vAt;\nuniform vec3 uRock;\nuniform vec3 uArid;\n${TILE_GLSL}`,
        fragment: {
          map_fragment: 'diffuseColor.rgb = mix(uRock, uArid, 0.5 * vStone.y) * mix(0.75, 1.5, fract(vStone.y * 7.3)) * mix(0.45, 1.0, smoothstep(-0.2, 0.3, vStone.x)) * (1.0 - 0.6 * vStone.w);',
          lights_physical_fragment: MATT_GLSL,
          opaque_fragment: 'outgoingLight = fogOfWar(outgoingLight, vStone.z, vAt);\n@',
        },
      }),
    );
    this.object = new Mesh(geometry, material);
    this.object.frustumCulled = false;
    this.object.receiveShadow = true;
    this.object.matrixAutoUpdate = false;
  }

  update({ camera }: Frame): void {
    if (!this.object) return;
    const ground = this.field.heightAt(camera.position.x, camera.position.z);
    this.object.visible = camera.position.y - ground < CEILING;
    if (this.object.visible) this.carpet?.pick(camera, ground);
  }

  dispose(): void {
    this.object?.geometry.dispose();
    this.object?.material.dispose();
  }
}
