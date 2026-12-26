/** Smoke and vapour behind everything that flies, in one draw: ribbons along the way flown, turned to the eye, bright where the engine burns. */

import { BufferAttribute, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, UniformsLib, UniformsUtils } from 'three';

export const STEPS = 18;

export class Trails {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly from: InstancedBufferAttribute;
  private readonly to: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;
  private readonly heat: InstancedBufferAttribute;
  private n = 0;

  constructor(private readonly most: number) {
    const g = new InstancedBufferGeometry();
    const place = new Float32Array((STEPS + 1) * 2 * 3);
    const index: number[] = [];
    for (let i = 0; i <= STEPS; i++) {
      place.set([i / STEPS, -1, 0, i / STEPS, 1, 0], i * 6);
      if (i < STEPS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    g.setIndex(index);
    g.setAttribute('position', new BufferAttribute(place, 3));
    const row = (name: string) => {
      const a = new InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.from = row('iFrom');
    this.to = row('iTo');
    this.look = row('iLook');
    this.heat = row('iHeat');
    this.mesh = new Mesh(
      g,
      new ShaderMaterial({
        name: 'flight-trails',
        uniforms: { ...UniformsUtils.clone(UniformsLib.fog), day: { value: 1 } },
        vertexShader: /* glsl */ `
        #include <fog_pars_vertex>
        attribute vec4 iFrom; // start of the leg, height of its arc
        attribute vec4 iTo;   // its end, width
        attribute vec4 iLook; // share of the leg at tail and head, thickness of the smoke, its grey
        attribute vec4 iHeat; // colour of the fire at the head, how far it reaches back
        varying vec2 vAt;
        varying vec2 vLook;
        varying vec4 vHeat;
        varying float vNear;
        varying float vTiles;
        vec3 way(float k) { return mix(iFrom.xyz, iTo.xyz, k) + vec3(0.0, iFrom.w * 4.0 * k * (1.0 - k), 0.0); }
        void main() {
          float t = position.x;
          float k = mix(iLook.x, iLook.y, t);
          vec4 mvPosition = viewMatrix * vec4(way(k), 1.0);
          vec3 on = mat3(viewMatrix) * (way(k + 0.004) - way(k - 0.004));
          vec2 across = normalize(vec2(-on.y, on.x) + vec2(1e-6, 0.0));
          // Old smoke has spread; from far off it stays wide enough to be seen.
          float wide = iTo.w * mix(2.4, 0.55, t);
          wide = max(wide, -mvPosition.z * 0.0011);
          mvPosition.xy += across * position.y * wide;
          // Smoke right before the eye would lie across the picture like a pole.
          vNear = smoothstep(4.0, 17.0, -mvPosition.z);
          vTiles = k * distance(iFrom.xyz, iTo.xyz) + iFrom.x;
          vAt = vec2(t, position.y);
          vLook = iLook.zw;
          vHeat = iHeat;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
        fragmentShader: /* glsl */ `
        #include <fog_pars_fragment>
        uniform float day;
        varying vec2 vAt;
        varying vec2 vLook;
        varying vec4 vHeat;
        varying float vNear;
        varying float vTiles;
        float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
        float lumps(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hash(i), hash(i + 1.0), f); }
        void main() {
          float soft = 1.0 - vAt.y * vAt.y;
          float age = 1.0 - vAt.x;
          float body = soft * soft * vLook.x * smoothstep(0.0, 0.5, vAt.x) * (0.55 + 0.45 * vAt.x) * vNear;
          // Puffs, more of them torn apart the older it is.
          float puff = lumps(vTiles * 2.3 + vAt.y * 0.8) * 0.6 + lumps(vTiles * 6.1 - vAt.y * 1.7) * 0.4;
          body *= mix(1.0, smoothstep(0.15, 0.75, puff), 0.35 + 0.55 * age);
          float fire = vHeat.w > 0.0 ? exp(-age / vHeat.w) * soft : 0.0;
          vec3 smoke = vec3(vLook.y) * mix(0.16, 1.0, day);
          float cover = min(1.0, body + fire * 0.4);
          if (cover < 0.004) discard;
          gl_FragColor = vec4((smoke * body + vHeat.rgb * fire) / max(cover, 0.001), cover);
          #include <fog_fragment>
        }`,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        fog: true,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
  }

  begin(day: number): void {
    this.n = 0;
    this.mesh.material.uniforms.day.value = day;
  }

  /**
   * From tail `k0` to head `k1` along the leg from a to b, which rises `arc` tiles in its middle. `fire`: how much of it,
   * counted from the head, still burns; its colour is light.
   */
  add(ax: number, ay: number, az: number, bx: number, by: number, bz: number, arc: number, k0: number, k1: number, width: number, thick: number, grey: number, r = 0, g = 0, b = 0, fire = 0): void {
    if (this.n === this.most || k1 <= k0) return;
    const i = this.n++;
    this.from.setXYZW(i, ax, ay, az, arc);
    this.to.setXYZW(i, bx, by, bz, width);
    this.look.setXYZW(i, k0, k1, thick, grey);
    this.heat.setXYZW(i, r, g, b, fire);
  }

  end(): void {
    this.mesh.visible = this.n > 0;
    this.mesh.geometry.instanceCount = this.n;
    if (!this.n) return;
    for (const a of [this.from, this.to, this.look, this.heat]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * 4);
      a.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
