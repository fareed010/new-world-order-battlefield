/**
 * One surface shader for every structure: layered photo textures, owner colours, moving parts, the rising
 * build line, damage, contact shade and night lighting. Each type gets its own copy for its part and lamp
 * tables; all copies share one GPU program.
 */

import { DoubleSide, MeshDepthMaterial, MeshStandardMaterial, Vector2, Vector4, type DataArrayTexture, type IUniform, type WebGLProgramParametersWithUniforms } from 'three';
import { MAX_LAMPS, MAX_PARTS, MOTION, type Kit } from './kit';
import { SHADE_TOP, TEXTURE_MEAN } from './textures';

export interface SharedUniforms {
  [name: string]: IUniform;
  uColor: IUniform<DataArrayTexture>;
  uSurface: IUniform<DataArrayTexture>;
  uShade: IUniform<DataArrayTexture | null>;
  /** 0 = day, 1 = night. */
  uNight: IUniform<number>;
  /** Seconds, for blinking lights. */
  uTime: IUniform<number>;
}

const VERTEX_HEAD = /* glsl */ `
attribute vec4 aTint;
attribute vec4 aMat;
attribute vec3 iTeam;
attribute vec4 iState; // build line, damage, light, dim
attribute vec4 iAnim;  // yaw, pitch, recoil, door
attribute vec4 iClock; // machinery seconds, wind seconds, seed, contact shade layer
uniform vec4 uPartA[${MAX_PARTS}];
uniform vec4 uPartB[${MAX_PARTS}];
varying vec2 vTexUv;
varying vec3 vLocal;
flat varying vec4 vMat;
flat varying vec4 vState;

vec2 stTurn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }

void stMove(inout vec3 p, inout vec3 n) {
  int id = int(aMat.z + 0.5);
  if (id == 0) return;
  vec4 A = uPartA[id];
  vec4 B = uPartB[id];
  int kind = int(A.w + 0.5);
  vec3 q = p - A.xyz;
  if (kind == ${MOTION.yaw}) {
    q.xz = stTurn(q.xz, iAnim.x);
    n.xz = stTurn(n.xz, iAnim.x);
  } else if (kind == ${MOTION.gun}) {
    q.x -= iAnim.z * B.x;
    q.xy = stTurn(q.xy, iAnim.y);
    n.xy = stTurn(n.xy, iAnim.y);
    q.xz += A.xz - B.yz;
    q.xz = stTurn(q.xz, iAnim.x) - A.xz + B.yz;
    n.xz = stTurn(n.xz, iAnim.x);
  } else if (kind == ${MOTION.spin}) {
    float a = iClock.x * B.y;
    if (B.x < 0.5) { q.yz = stTurn(q.yz, a); n.yz = stTurn(n.yz, a); }
    else if (B.x < 1.5) { q.xz = stTurn(q.xz, a); n.xz = stTurn(n.xz, a); }
    else { q.xy = stTurn(q.xy, a); n.xy = stTurn(n.xy, a); }
  } else if (kind == ${MOTION.roll}) {
    q.y *= 1.0 - iAnim.w * B.x;
  } else if (kind == ${MOTION.rock}) {
    float a = B.x * sin(iClock.x * B.y + B.z);
    q.xy = stTurn(q.xy, a);
    n.xy = stTurn(n.xy, a);
  } else if (kind == ${MOTION.bob}) {
    q.y += B.x * sin(iClock.x * B.y + B.z);
  } else if (kind == ${MOTION.flag}) {
    float d = max(q.x, 0.0);
    float w = iClock.y * 5.0 + iClock.z * 7.0 - d * 16.0;
    q.z += sin(w) * d * 0.16 + sin(w * 0.6 + q.y * 6.0) * d * 0.06;
    q.y -= d * d * 0.25;
    n = normalize(n + vec3(cos(w) * 0.55, 0.0, 0.0) * sign(n.z));
  } else if (kind == ${MOTION.slide}) {
    // B.w > 0: starts that far into the opening; B.w < 0: is done by then.
    float open = B.w > 0.0 ? (iAnim.w - B.w) / (1.0 - B.w) : B.w < 0.0 ? iAnim.w / -B.w : iAnim.w;
    q += B.xyz * smoothstep(0.0, 1.0, open);
  } else if (kind == ${MOTION.slew}) {
    float a = B.x * sin(iClock.x * B.y + B.z) + B.w;
    q.xz = stTurn(q.xz, a);
    n.xz = stTurn(n.xz, a);
  }
  p = A.xyz + q;
}
`;

const NOISE = /* glsl */ `
float stHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1130, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float stNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(stHash(i), stHash(i + vec3(1, 0, 0)), f.x), mix(stHash(i + vec3(0, 1, 0)), stHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(stHash(i + vec3(0, 0, 1)), stHash(i + vec3(1, 0, 1)), f.x), mix(stHash(i + vec3(0, 1, 1)), stHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
`;

/** Shared by the visible and the shadow pass: what is not there at all. */
const CUTS = /* glsl */ `
  int stLayer = int(vMat.x + 0.5);
  int stKind = int(vMat.y + 0.5);
  if (vLocal.y > vState.x) discard;
  if (stKind == 5) {
    // Chain link: open up close, a thin veil once the wires are finer than a pixel.
    vec2 w = abs(fract(vec2(vTexUv.x + vTexUv.y, vTexUv.x - vTexUv.y) * 44.0) - 0.5);
    float veil = clamp(fwidth(vTexUv.x + vTexUv.y) * 44.0, 0.0, 1.0);
    float wire = max(w.x, w.y);
    if (wire < mix(0.44, 0.0, step(0.6, veil))) discard;
    if (veil > 0.6 && fract(dot(floor(gl_FragCoord.xy), vec2(0.5, 0.25))) > 0.3) discard;
  }
  if (stKind == 4 && texture(uColor, vec3(vTexUv, vMat.x)).a < 0.5) discard;
`;

const FRAGMENT_HEAD = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uColor;
varying vec2 vTexUv;
varying vec3 vLocal;
flat varying vec4 vMat;
flat varying vec4 vState;
`;

const SURFACE_HEAD = /* glsl */ `
uniform sampler2DArray uSurface;
uniform sampler2DArray uShade;
uniform float uNight;
uniform float uTime;
uniform vec4 uLamps[${MAX_LAMPS}];
uniform vec2 uSpan;
varying vec3 vLocalNormal;
varying vec4 vPaint;
flat varying vec4 vSeed;
${NOISE}
`;

/** Replaces map_fragment: colour, wear, damage. */
const COLOUR = /* glsl */ `
  ${CUTS}
  float stLit = vState.z;
  float stDamage = vState.y;
  vec3 stN = normalize(vLocalNormal);
  if (!gl_FrontFacing) stN = -stN;
  vec4 stTex = texture(uColor, vec3(vTexUv, vMat.x));
  vec3 stBump = texture(uSurface, vec3(vTexUv, vMat.x)).xyz;
  vec3 stBase = stTex.rgb * (vPaint.rgb * ${(1 / TEXTURE_MEAN).toFixed(4)});
  float stRough = clamp(stBump.b * 0.75 + 0.3, 0.1, 1.0);
  float stMetal = stLayer == 5 || stLayer == 7 || stKind == 7 ? 0.45 : 0.0;
  bool stGlass = stKind == 1;
  bool stLamp = stKind == 2 || stKind == 3;
  bool stWall = abs(stN.y) < 0.5;
  vec3 stPos = vLocal + vSeed.x * vec3(3.1, 0.0, 5.7);

  // Weather: broad patches, rain streaks down walls, dirt near the ground, stains on hard standing.
  float stPatch = stNoise(stPos * 2.3) * 0.6 + stNoise(stPos * 7.0) * 0.4;
  float stGrain = stNoise(stPos * 31.0);
  if (!stLamp && !stGlass) {
    stBase *= 0.8 + 0.34 * stPatch;
    if (stWall) {
      float along = abs(stN.x) > abs(stN.z) ? stPos.z : stPos.x;
      float streak = stNoise(vec3(along * 26.0, stPos.y * 1.6, 3.0)) * stNoise(vec3(along * 7.0, stPos.y * 0.9, 9.0));
      stBase *= 1.0 - 0.55 * smoothstep(0.28, 0.75, streak);
      float splash = 1.0 - smoothstep(0.03, 0.2 + 0.12 * stPatch, vLocal.y);
      stBase = mix(stBase, vec3(0.17, 0.13, 0.09) * (0.7 + stGrain * 0.5), splash * (vLocal.y < -0.02 ? 0.25 : 0.5));
    } else if (stKind == 6) {
      float oil = smoothstep(0.62, 0.8, stNoise(stPos * 4.6 + 11.0)) * 0.55;
      float dust = smoothstep(0.35, 0.8, stNoise(stPos * 1.7 + 4.0)) * 0.35;
      stBase = mix(stBase, vec3(0.2, 0.16, 0.115), dust);
      stBase *= 1.0 - oil;
      stRough = mix(stRough, 0.35, oil);
    } else if (vLocal.y > 0.3) {
      stBase = mix(stBase, vec3(0.19, 0.165, 0.13), 0.22 * stPatch);
    }
  }

  // Contact shade from the type's height map.
  float stAround = texture(uShade, vec3(vLocal.xz / uSpan + 0.5, vSeed.y)).r * ${SHADE_TOP.toFixed(1)};
  float stShade = 1.0 - 0.62 * clamp((stAround - max(vLocal.y, 0.0)) * 1.3, 0.0, 1.0) * (stN.y < -0.5 ? 1.0 : 0.95);

  // Damage: soot first, then holes blown through walls and roofs.
  if (stDamage > 0.01) {
    float burn = stNoise(stPos * 3.1 + 17.0) * 0.65 + stNoise(stPos * 11.0) * 0.35;
    float soot = smoothstep(1.0 - stDamage * 0.52, 1.14 - stDamage * 0.5, burn + 0.12);
    float hole = stNoise(stPos * 5.2 + 29.0) * 0.75 + stNoise(stPos * 19.0) * 0.25;
    float open = 1.12 - stDamage * 0.48;
    if (stKind != 6 && stKind != 4 && vLocal.y > 0.12 && vLocal.y < stAround * 1.5 + 0.25 && stDamage > 0.45) {
      if (hole > open) discard;
      soot = max(soot, smoothstep(open - 0.12, open - 0.01, hole));
    }
    stBase = mix(stBase, vec3(0.018, 0.016, 0.014) * (0.7 + stGrain), soot * 0.93);
    stRough = mix(stRough, 0.95, soot);
    stMetal *= 1.0 - soot;
    stLit *= 1.0 - soot;
  }

  // Fresh work under the build line is bare concrete and primer.
  float stFresh = smoothstep(0.34, 0.06, vState.x - vLocal.y);
  if (stFresh > 0.0 && stKind != 8) {
    stBase = mix(stBase, vec3(0.26, 0.25, 0.235) * (0.75 + 0.5 * stGrain), stFresh * 0.85);
    stLit *= 1.0 - stFresh;
  }
  if (!gl_FrontFacing && stKind != 5 && stKind != 8) {
    stBase = vec3(0.07, 0.066, 0.06) * (0.6 + 0.8 * stPatch);
    stRough = 1.0;
    stMetal = 0.0;
    stLit = 0.0;
  }
  if (stGlass && gl_FrontFacing) {
    // Coated glass: mostly mirror, a little uneven.
    stRough = 0.06 + 0.1 * stPatch;
    stMetal = 0.72;
    stBase = mix(vec3(0.16, 0.21, 0.25), vec3(0.3, 0.37, 0.42), stPatch);
  }
  diffuseColor.rgb = stBase * mix(1.0, stShade, 0.55);
`;

/** Replaces normal_fragment_maps: tangent-space detail from the array, framed by screen derivatives. */
const NORMALS = /* glsl */ `
  if (!stGlass && !stLamp && stKind != 5) {
    vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
    vec2 st0 = dFdx(vTexUv), st1 = dFdy(vTexUv);
    vec3 q1perp = cross(q1, normal), q0perp = cross(normal, q0);
    vec3 T = q1perp * st0.x + q0perp * st1.x;
    vec3 B = q1perp * st0.y + q0perp * st1.y;
    float det = max(dot(T, T), dot(B, B));
    float k = det == 0.0 ? 0.0 : inversesqrt(det);
    vec2 m = (stBump.xy * 2.0 - 1.0) * (1.0 - stFresh * 0.7) * (stLayer == 12 ? 0.22 : stLayer == 6 ? 0.45 : 1.0);
    normal = normalize(T * (m.x * k) + B * (m.y * k) + normal * sqrt(max(0.05, 1.0 - dot(m, m))));
  }
`;

/** After the scene's lights: contact shade, lamps on site, lit windows and beacons. */
const LIGHTS = /* glsl */ `
  reflectedLight.indirectDiffuse *= stShade;
  reflectedLight.indirectSpecular *= stShade;
  float stGlow = uNight * stLit;
  if (stGlow > 0.01) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < ${MAX_LAMPS}; i++) {
      vec4 L = uLamps[i];
      if (L.w <= 0.0) break;
      vec3 d = L.xyz - vLocal;
      float r2 = dot(d, d);
      float face = clamp(dot(stN, d * inversesqrt(r2)) * 0.8 + 0.2, 0.0, 1.0);
      sum += L.w * face / (0.05 + r2 * 2.2) * smoothstep(1.5, 0.2, sqrt(r2));
    }
    reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.82, 0.58) * sum * stGlow * 0.55 * stShade;
  }
  if (stGlass) {
    float pick = stHash(vec3(vMat.w, vSeed.x * 91.0, floor(vMat.w * 0.37)));
    totalEmissiveRadiance += (pick > 0.42 ? mix(vec3(1.0, 0.66, 0.32), vec3(0.75, 0.88, 1.0), step(0.86, pick)) * (0.5 + pick * 0.7) : vec3(0.02)) * stGlow;
    #ifndef USE_ENVMAP
      vec3 r = inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix);
      float fres = 0.12 + 0.88 * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0);
      vec3 sky = mix(vec3(0.26, 0.23, 0.19), mix(vec3(0.62, 0.7, 0.78), vec3(0.2, 0.36, 0.62), smoothstep(0.0, 0.7, r.y)), smoothstep(-0.06, 0.08, r.y));
      reflectedLight.indirectSpecular += sky * fres * (1.0 - 0.96 * uNight);
    #endif
  }
  // Workshops burn their lights by day too, and the welder's arc jumps on the walls while something is being built.
  float arc = step(0.35, stHash(vec3(floor(uTime * 23.0), vSeed.x * 53.0, 1.0))) * step(0.42, fract(uTime * 0.31 + vSeed.x)) * vSeed.z * step(0.001, uTime);
  if (stKind == 9) {
    float up = stLayer == 14 ? 2.2 : 0.6;
    totalEmissiveRadiance += diffuseColor.rgb * (vec3(1.0, 0.86, 0.64) * up * stLit + vec3(0.5, 0.75, 1.0) * arc * 0.35);
  }
  if (stKind == 10) totalEmissiveRadiance += vPaint.rgb * arc * 14.0;
  if (stKind == 2) totalEmissiveRadiance += vPaint.rgb * (0.05 + 3.5 * stGlow);
  if (stKind == 3) totalEmissiveRadiance += vPaint.rgb * stLit * (0.25 + 5.0 * smoothstep(0.75, 0.95, sin(uTime * 3.6 + vMat.w + vSeed.x * 6.28)));
`;

/** Remembered under fog: dim and drained of colour. */
const DIM = /* glsl */ `
  #include <opaque_fragment>
  if (vState.w > 0.0) {
    float grey = dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(vec3(grey), gl_FragColor.rgb, 0.4) * 0.42, vState.w);
  }
`;

const VARYINGS = /* glsl */ `
  vTexUv = uv;
  vMat = aMat;
  vState = iState;
`;

export interface TypeMaterials {
  surface: MeshStandardMaterial;
  shadow: MeshDepthMaterial;
}

export function typeMaterials(kit: Kit, spanW: number, spanD: number, shared: SharedUniforms): TypeMaterials {
  const partA = Array.from({ length: MAX_PARTS }, () => new Vector4());
  const partB = Array.from({ length: MAX_PARTS }, () => new Vector4());
  kit.parts.forEach((p, i) => {
    partA[i].set(p.pivot.x, p.pivot.y, p.pivot.z, MOTION[p.kind]);
    partB[i].set(...p.args);
  });
  const lamps = Array.from({ length: MAX_LAMPS }, () => new Vector4(0, 0, 0, 0));
  kit.lamps.forEach((l, i) => lamps[i].set(l.at.x, l.at.y, l.at.z, l.power));
  const own = { uPartA: { value: partA }, uPartB: { value: partB }, uLamps: { value: lamps }, uSpan: { value: new Vector2(spanW, spanD) } };

  const surface = new MeshStandardMaterial({ side: DoubleSide });
  surface.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
    Object.assign(s.uniforms, shared, own);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}\nvarying vec3 vLocalNormal;\nvarying vec4 vPaint;\nflat varying vec4 vSeed;`)
      .replace(
        '#include <beginnormal_vertex>',
        `vec3 stPosition = position;
        vec3 objectNormal = normal;
        stMove(stPosition, objectNormal);
        vLocal = stPosition;
        vLocalNormal = objectNormal;
        vPaint = vec4(mix(aTint.rgb * aTint.rgb, iTeam, aTint.a), aTint.a);
        vSeed = vec4(iClock.z, iClock.w, iAnim.z, 0.0);
        ${VARYINGS}`,
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = stPosition;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}\n${SURFACE_HEAD}`)
      .replace('#include <map_fragment>', COLOUR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = stRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = stMetal;')
      .replace('#include <normal_fragment_maps>', NORMALS)
      .replace('#include <aomap_fragment>', LIGHTS)
      .replace('#include <opaque_fragment>', DIM);
  };
  surface.customProgramCacheKey = () => 'structures-surface';

  const shadow = new MeshDepthMaterial();
  shadow.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
    Object.assign(s.uniforms, shared, own);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', `vec3 transformed = position;\nvec3 stNormal = normal;\nstMove(transformed, stNormal);\nvLocal = transformed;\n${VARYINGS}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
      .replace('#include <map_fragment>', CUTS);
  };
  shadow.customProgramCacheKey = () => 'structures-shadow';
  return { surface, shadow };
}
