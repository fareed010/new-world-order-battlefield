/** The frontiers of World Crisis on the ground: a line, and on each side of it the colour of whoever that country sides with. */

import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Mesh, ShaderMaterial, UniformsLib, UniformsUtils } from 'three';
import { ZONE_HOME, zonesOf } from '@/config/theatre/zones';
import { Terrain } from '@/engine';
import type { Frame, ModuleContext } from '../contract';
import type { CrisisFrame } from '../crisis';
import { leaning, zoneLines, type ZoneLine } from '../zoneLines';

/** Tiles from the line to where its colour has faded away. */
const FADE = 1.15;
/** Rows of vertices across: the outer edge, close to the line, and the same on the other side. */
const ACROSS = [-1, -0.42, 0, 0, 0.42, 1] as const;
const LIFT = 0.045;
const NOBODY = new Color(0.62, 0.6, 0.55);

export class Frontiers {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly lines: ZoneLine[] = [];
  private sides = '';
  private readonly tint = new Color();

  constructor(private readonly ctx: ModuleContext) {
    this.mesh = new Mesh(
      new BufferGeometry(),
      new ShaderMaterial({
        name: 'frontiers',
        uniforms: { ...UniformsUtils.clone(UniformsLib.fog), day: { value: 1 } },
        vertexShader: /* glsl */ `
        #include <fog_pars_vertex>
        attribute vec2 aAt; // place across -1..1, tiles along
        attribute vec3 aTint;
        varying vec2 vAt;
        varying vec3 vTint;
        varying float vFar;
        void main() {
          vAt = aAt;
          vTint = aTint;
          vec4 mvPosition = viewMatrix * vec4(position, 1.0);
          vFar = -mvPosition.z;
          mvPosition.xyz *= 1.0 - min(vFar * 0.006, 0.14) / max(vFar, 0.1);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
        fragmentShader: /* glsl */ `
        #include <fog_pars_fragment>
        uniform float day;
        varying vec2 vAt;
        varying vec3 vTint;
        varying float vFar;
        void main() {
          float off = abs(vAt.x) * ${FADE.toFixed(2)};
          float wide = max(0.045, fwidth(off) * 1.1);
          float line = smoothstep(wide * 1.6, wide * 0.6, off);
          float dash = smoothstep(0.1, 0.16, abs(fract(vAt.y * 0.55) - 0.5));
          float wash = (1.0 - abs(vAt.x)) * (1.0 - abs(vAt.x)) * 0.3;
          float a = max(line * (0.35 + 0.6 * dash), wash);
          // Whoever stands beside it sees no paint on the ground.
          a *= smoothstep(3.0, 11.0, vFar);
          if (a < 0.01) discard;
          gl_FragColor = vec4(mix(vTint, vec3(0.94, 0.92, 0.84), line * 0.55) * mix(0.3, 0.9, day), a);
          #include <fog_fragment>
        }`,
        transparent: true,
        depthWrite: false,
        fog: true,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
  }

  update(frame: Frame): void {
    const { theatre } = frame;
    this.mesh.visible = !!theatre;
    if (!theatre) return;
    if (!this.lines.length) this.lay(theatre);
    this.colour(frame, theatre);
    this.mesh.material.uniforms.day.value = this.ctx.env.daylight;
  }

  private lay(theatre: CrisisFrame): void {
    const { state, width, height, terrain } = this.ctx;
    const wet = (x: number, y: number) => {
      const t = state.tiles[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))];
      return t === Terrain.Water;
    };
    this.lines.push(...zoneLines(zonesOf(theatre.def.id), (x, y) => !wet(x, y)));
    const place: number[] = [];
    const at: number[] = [];
    const index: number[] = [];
    for (const { points: p } of this.lines) {
      let run = 0;
      for (let i = 0; i < p.length; i += 2) {
        const [bx, bz] = [p[Math.max(0, i - 2)], p[Math.max(1, i - 1)]];
        const [ax, az] = [p[Math.min(p.length - 2, i + 2)], p[Math.min(p.length - 1, i + 3)]];
        const d = Math.hypot(ax - bx, az - bz) || 1;
        const [nx, nz] = [-(az - bz) / d, (ax - bx) / d];
        if (i) run += Math.hypot(p[i] - bx, p[i + 1] - bz);
        const row = place.length / 3;
        for (const a of ACROSS) {
          const [x, z] = [p[i] + nx * a * FADE, p[i + 1] + nz * a * FADE];
          place.push(x, Math.max(terrain.heightAt(x, z), terrain.waterLevel) + LIFT, z);
          at.push(a, run);
        }
        if (i) for (const c of [0, 1, 3, 4]) index.push(row + c - 6, row + c - 5, row + c, row + c - 5, row + c + 1, row + c);
      }
    }
    const g = this.mesh.geometry;
    g.setIndex(index);
    g.setAttribute('position', new BufferAttribute(new Float32Array(place), 3));
    g.setAttribute('aAt', new BufferAttribute(new Float32Array(at), 2));
    g.setAttribute('aTint', new BufferAttribute(new Float32Array(place.length), 3).setUsage(DynamicDrawUsage));
  }

  /** Only when a country changes sides, or the players their colours. */
  private colour(frame: Frame, theatre: CrisisFrame): void {
    const { players } = frame.state;
    const key = `${theatre.states.map((s) => s.grant.join('')).join()}${frame.colorOf(players[0].id)}${frame.colorOf(players[1].id)}`;
    if (key === this.sides) return;
    this.sides = key;
    const tints = this.mesh.geometry.attributes.aTint as BufferAttribute;
    const of = (zone: string): Color => {
      const side = leaning(zone, ZONE_HOME, theatre.def.states, theatre.states);
      return side < 0 ? this.tint.copy(NOBODY) : this.tint.set(frame.colorOf(players[side].id));
    };
    let v = 0;
    for (const l of this.lines) {
      const rows = l.points.length / 2;
      for (const [zone, cols] of [[l.right, [3, 4, 5]], [l.left, [0, 1, 2]]] as const) {
        const c = of(zone);
        for (let r = 0; r < rows; r++) for (const col of cols) tints.setXYZ(v + r * 6 + col, c.r, c.g, c.b);
      }
      v += rows * 6;
    }
    tints.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
