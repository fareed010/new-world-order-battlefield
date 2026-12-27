/** Sea and rivers: one flat sheet at the water level, seen through where it is shallow. */

import { BufferGeometry, DataTexture, LinearFilter, Mesh, MeshStandardMaterial, RedFormat, Vector2, type Texture } from 'three';
import { Terrain as Tile } from '@/engine';
import type { Climate } from './climate';
import { WATER_LEVEL, type Heightfield, type TileGrid } from './heightfield';
import { smoothstep } from './noise';
import { NODE_UV_GLSL, NOISE_GLSL, TILE_GLSL, floats, patchMaterial, patchShader, rgb, rippleTexture, type SharedUniforms } from './shading';

/** Tiles of open sea drawn beyond the map, enough to reach the haze. */
const REACH = 1600;

/**
 * A flat grid, fine over the map and coarse towards the horizon. One huge quad would interpolate positions too
 * roughly up close and show as bands across the screen.
 */
function sheet(width: number, height: number): BufferGeometry {
  const lines = (size: number) => {
    const inner = Array.from({ length: Math.ceil(size / 8) + 1 }, (_, i) => Math.min(size, i * 8));
    const outer = [8, 24, 60, 150, 400, REACH];
    return [...outer.map((d) => -d).reverse(), ...inner, ...outer.map((d) => size + d)];
  };
  const xs = lines(width);
  const zs = lines(height);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', floats(zs.flatMap((z) => xs.flatMap((x) => [x, WATER_LEVEL, z])), 3));
  geometry.setAttribute('normal', floats(zs.flatMap(() => xs.flatMap(() => [0, 1, 0])), 3));
  const index: number[] = [];
  for (let j = 0; j + 1 < zs.length; j++) {
    for (let i = 0; i + 1 < xs.length; i++) {
      const a = j * xs.length + i;
      const c = a + xs.length;
      index.push(a, c, a + 1, a + 1, c, c + 1);
    }
  }
  geometry.setIndex(index);
  return geometry;
}

/** Water of this many tiles is a pond without any surf, and from the larger number on it has all the surf of a sea. */
const POND = 12;
const SEA = 60;

/** How much surf breaks on each tile, 0..255, by the size of the water it lies in or beside. What reaches the edge of the map goes on as open sea. */
export function surfOf({ width, height, tiles }: Pick<TileGrid, 'width' | 'height' | 'tiles'>): Uint8Array {
  const out = new Uint8Array(tiles.length);
  const done = new Uint8Array(tiles.length);
  for (let i = 0; i < tiles.length; i++) {
    const x = i % width;
    // Off the map lies the sea, which reads the tile at the edge.
    if (tiles[i] !== Tile.Water && (x === 0 || x === width - 1 || i < width || i >= tiles.length - width)) out[i] = 255;
    if (tiles[i] !== Tile.Water || done[i]) continue;
    const body = [i];
    const shore: number[] = [];
    let open = false;
    done[i] = 1;
    for (let k = 0; k < body.length; k++) {
      const [x, z] = [body[k] % width, Math.floor(body[k] / width)];
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          const j = body[k] + dx + dz * width;
          if (x + dx < 0 || z + dz < 0 || x + dx >= width || z + dz >= height) open = true;
          else if (tiles[j] !== Tile.Water) shore.push(j);
          else if (!done[j]) {
            done[j] = 1;
            body.push(j);
          }
        }
    }
    const surf = open ? 255 : Math.round(255 * smoothstep(POND, SEA, body.length));
    for (const j of body) out[j] = surf;
    for (const j of shore) out[j] = Math.max(out[j], surf);
  }
  return out;
}

/** How much of the sun's glitter is left on the water when the weather keeps back `shut` of the sun: a closed sky has no sun in it to be mirrored. */
export const glitter = (shut: number): number => 1 - smoothstep(0.25, 0.8, shut);

export class Water {
  readonly object: Mesh<BufferGeometry, MeshStandardMaterial>;
  private readonly ripples = rippleTexture();
  private readonly surf: DataTexture;
  private readonly uGlitter = { value: 1 };

  constructor(field: Heightfield, climate: Climate, shared: SharedUniforms, shape: Texture) {
    const { width, height } = field.grid;
    const geometry = sheet(width, height);
    this.surf = new DataTexture(surfOf(field.grid), width, height, RedFormat);
    this.surf.magFilter = this.surf.minFilter = LinearFilter;
    this.surf.unpackAlignment = 1;
    this.surf.needsUpdate = true;
    const material = new MeshStandardMaterial({ roughness: 0.12, metalness: 0, transparent: true });
    const uniforms = {
      ...shared,
      uRipples: { value: this.ripples },
      uSurf: { value: this.surf },
      uGlitter: this.uGlitter,
      uShape: { value: shape },
      uNodes: { value: new Vector2(field.nx, field.nz) },
      uShallow: { value: rgb(climate.shallow) },
      uDeep: { value: rgb(climate.deep) },
    };
    patchMaterial(material, 'water', (shader) =>
      patchShader(shader, uniforms, {
        vertexHead: 'varying vec3 vGround;',
        vertex: { begin_vertex: '@\nvGround = position;' },
        fragmentHead: /* glsl */ `
          varying vec3 vGround;
          uniform sampler2D uRipples;
          uniform sampler2D uSurf;
          uniform float uGlitter;
          uniform sampler2D uHeights;
          uniform sampler2D uShape;
          uniform vec2 uNodes;
          uniform vec3 uShallow;
          uniform vec3 uDeep;
          uniform vec2 uWind;
          ${TILE_GLSL}
          ${NODE_UV_GLSL}
          ${NOISE_GLSL}
          vec2 ripple(vec2 p) { return texture2D(uRipples, p).xy * 2.0 - 1.0; }
        `,
        fragment: {
          map_fragment: /* glsl */ `
            vec2 P = vGround.xz;
            float eyeDist = length(vViewPosition);
            vec4 tileInfo = tileData(clamp(P, vec2(0.5), uSize - 0.5));
            vec2 nuv = nodeUv(P, uNodes);
            // Beyond the ground that is modelled there is open sea; the hinterland rises out of it.
            float offshore = smoothstep(2.0, 7.0, offMap(P));
            float depth = mix(max(0.0, -texture2D(uHeights, nuv).r), 1.6, offshore);
            float shoreDist = mix(-(texture2D(uShape, nuv).a * 255.0 - 128.0) / 32.0, 4.0, offshore);
            float river = smoothstep(0.08, 0.4, tileInfo.a) * (1.0 - offshore);
            float open = smoothstep(0.2, 2.5, shoreDist) * (1.0 - river);
            vec2 drift = uWind * uTime;
            vec2 slope = ripple(P * 0.42 + drift * 0.055) * 0.42
              + ripple(mat2(0.8, 0.6, -0.6, 0.8) * P * 0.17 - drift * 0.021) * 0.5 * (0.4 + 0.6 * open)
              + ripple(P * 1.45 + vec2(-drift.y, drift.x) * 0.09) * 0.42 * smoothstep(34.0, 5.0, eyeDist)
              + ripple(mat2(0.6, -0.8, 0.8, 0.6) * P * 3.9 + drift * 0.21) * 0.3 * smoothstep(9.0, 1.5, eyeDist);
            slope *= mix(0.21, 0.36, open) * mix(1.0, 0.55, smoothstep(20.0, 160.0, eyeDist)) * (1.0 - smoothstep(120.0, 700.0, eyeDist));
            vec3 waveNormal = normalize(vec3(slope.x, 1.0, slope.y));

            // The flatter the glance, the longer its way through the water to the bottom.
            float glance = clamp(normalize(cameraPosition - vGround).y, 0.22, 1.0);
            float murk = 1.0 - exp(-depth * mix(2.0, 4.5, river) / glance);
            vec3 body = mix(uShallow, uDeep, smoothstep(0.1, 1.45, depth + 0.12 * (vnoise(P * 0.35) - 0.5)));
            // Light falls through the backs of the waves, and long swells run under them.
            float back = texture2D(uRipples, P * 0.42 + drift * 0.055).b * 0.6 + texture2D(uRipples, mat2(0.8, 0.6, -0.6, 0.8) * P * 0.17 - drift * 0.021).b * 0.4;
            vec2 along = vec2(dot(P, vec2(0.81, 0.586)), dot(P, vec2(-0.586, 0.81)));
            float bent = (vnoise(P * 0.09) - 0.5) * 9.0;
            float roll = vnoise(vec2((along.x + bent) * 0.42 - uTime * 0.12, along.y * 0.11)) * 0.6 + vnoise(P * 0.06 + drift * 0.01) * 0.4;
            // From a height the pattern would show its repeats.
            body = mix(body, uShallow * 0.6 + body * 0.5, smoothstep(0.42, 0.85, back) * 0.42 * open * smoothstep(15.0, 5.0, eyeDist)) * (0.87 + 0.26 * roll);
            body = mix(body, mix(vec3(0.055, 0.085, 0.055), vec3(0.014, 0.046, 0.045), smoothstep(0.08, 0.4, depth)), river);

            // Surf: bands that run in and break on the shore, and a ragged edge.
            float froth = vnoise(P * 7.0 + drift * 0.4) * 0.5 + vnoise(P * 17.0 - drift * 0.7) * 0.3 + mix(0.5, vnoise(P * 58.0 + drift) * 0.6 + vnoise(P * 131.0 - drift) * 0.4, smoothstep(14.0, 3.0, eyeDist)) * 0.2;
            float swell = vnoise(P * 0.7 + 4.0) * 5.0;
            float bands = pow(0.5 + 0.5 * sin(shoreDist * 11.0 + uTime * 0.9 + swell), 7.0);
            float surf = bands * smoothstep(0.85, 0.12, shoreDist) * smoothstep(0.38, 0.62, froth + bands * 0.15);
            float edge = smoothstep(0.075, 0.0, depth) * smoothstep(0.3, 0.6, froth);
            // White horses: torn streaks across the wind on the steepest crests.
            float streak = vnoise(vec2(along.x * 8.0 - uTime * 0.5, along.y * 2.2)) * 0.5 + vnoise(vec2(along.x * 21.0 - uTime * 0.7, along.y * 6.5)) * 0.5;
            float caps = smoothstep(0.62, 0.9, texture2D(uRipples, P * 0.19 + drift * 0.03 + vec2(vnoise(P * 0.21), vnoise(P * 0.17 + 40.0)) * 1.3).b) * smoothstep(0.52, 0.78, streak) * smoothstep(0.42, 0.75, vnoise(P * 0.12 + drift * 0.02)) * open * 0.3 * smoothstep(75.0, 14.0, eyeDist);
            float foam = clamp(max(max(surf, edge * 0.8) * (1.0 - river) * texture2D(uSurf, P / uSize).r, caps), 0.0, 1.0);
            // Close by it is a lace of bubbles, thick only where it has just broken.
            float lace = smoothstep(11.0, 3.0, eyeDist);
            if (lace * foam > 0.0) {
              vec2 q = P * 27.0 + drift + (vnoise(P * 13.0) - 0.5) * 1.8;
              float net = min(abs(vnoise(q) - 0.5), abs(vnoise(q * 2.3 + 17.0) - 0.5) * 1.4) * 2.0;
              foam *= mix(1.0, smoothstep(0.62 - 0.55 * foam, 0.1, net), 0.85 * lace);
            }
            diffuseColor.rgb = mix(body, vec3(0.8, 0.84, 0.86), foam);
            diffuseColor.a = max(clamp(murk + 0.1, 0.0, 0.97), max(foam, smoothstep(0.8, 1.45, depth))) * smoothstep(0.0, 0.02, depth);
          `,
          roughnessmap_fragment: 'float roughnessFactor = mix(mix(0.2, roughness, open) + 0.3 * smoothstep(20.0, 300.0, eyeDist), 0.8, foam);',
          normal_fragment_begin: /* glsl */ `
            vec3 normal = normalize((viewMatrix * vec4(waveNormal, 0.0)).xyz);
            vec3 nonPerturbedNormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          `,
          normal_fragment_maps: '',
          lights_fragment_end: '@\nreflectedLight.directSpecular *= uGlitter;',
          opaque_fragment: /* glsl */ `
            {
              vec3 toEye = normalize(vViewPosition);
              float fresnel = 0.02 + 0.98 * pow(1.0 - clamp(dot(normal, toEye), 0.0, 1.0), 5.0);
              fresnel *= (1.0 - foam) * 0.85;
              #ifndef USE_ENVMAP
                // No sky map in the scene: reflect the haze at the horizon and blue overhead.
                vec3 bounce = inverseTransformDirection(reflect(-toEye, normal), viewMatrix);
                vec3 horizon = vec3(0.45, 0.55, 0.65) * uDaylight;
                #ifdef USE_FOG
                  horizon = fogColor;
                #endif
                vec3 sky = mix(horizon, vec3(0.09, 0.2, 0.42) * (0.05 + 0.95 * uDaylight), pow(clamp(bounce.y, 0.0, 1.0), 0.45));
                outgoingLight += sky * fresnel;
              #endif
              diffuseColor.a = max(diffuseColor.a, fresnel * smoothstep(0.0, 0.05, depth));
            }
            outgoingLight = foreign(outgoingLight, P);
            // The edge of what is seen drifts like mist instead of lying on the sea as a line.
            float veil = (vnoise(P * 0.55 + uTime * 0.02) - 0.5) * 0.34 + (vnoise(P * 1.9 - uTime * 0.03) - 0.5) * 0.16;
            float seenHere = clamp(tileInfo.r + veil * smoothstep(0.0, 0.2, tileInfo.r) * smoothstep(1.0, 0.8, tileInfo.r), 0.0, 1.0);
            if (uMapped > 0.5) {
              // Every sea of a theatre is on the map: out of sight it only lies in the shade, waves and glints and all.
              float far = tileInfo.r + veil * smoothstep(0.5, 0.62, tileInfo.r) * smoothstep(1.0, 0.88, tileInfo.r);
              vec3 dull = mix(vec3(dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722))), outgoingLight, 0.88) * mix(vec3(0.6, 0.64, 0.7), vec3(0.84, 0.87, 0.9), uAtEyeLevel);
              outgoingLight = mix(dull, outgoingLight, smoothstep(0.5, 1.0, far));
              seenHere = max(seenHere, 0.5);
            } else outgoingLight = fogOfWar(outgoingLight, seenHere, P);
            // Under the shroud nothing of the bottom shows through.
            diffuseColor.a = mix(max(diffuseColor.a, smoothstep(0.0, 0.03, depth)), diffuseColor.a, smoothstep(0.1, 0.5, seenHere));
            @
          `,
        },
      }),
    );
    this.object = new Mesh(geometry, material);
    this.object.receiveShadow = true;
    this.object.renderOrder = -10;
    this.object.matrixAutoUpdate = false;
  }

  /** `shut` = how much of the sun the weather keeps back. */
  update(shut: number): void {
    this.uGlitter.value = glitter(shut);
  }

  dispose(): void {
    this.surf.dispose();
    this.object.geometry.dispose();
    this.object.material.dispose();
    this.ripples.dispose();
  }
}
