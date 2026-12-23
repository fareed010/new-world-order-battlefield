/**
 * One surface shader for every structure: layered photo textures, owner colours, moving parts, the rising
 * build line, damage, contact shade and night lighting. Each type gets its own copy for its part and lamp
 * tables; all copies share one GPU program.
 */

import { DoubleSide, MeshDepthMaterial, MeshStandardMaterial, Vector4, type Vector2, type DataArrayTexture, type DataTexture, type IUniform, type WebGLProgramParametersWithUniforms } from 'three';
import { MAX_WOUNDS } from './damage';
import { EDGE_REACH, KIND, LAYER, LAYER_COUNT, MAX_LAMPS, MAX_PARTS, MOTION, REPEAT, ROLE, type Kit, type LayerName } from './kit';
import { AWAY, BARREL_UP, FLIGHT_S, HOP, KICK, MECHANISMS, THRUST } from './silo';
import { SHADE_TOP, TEXTURE_MEAN } from './textures';

export interface SharedUniforms {
  [name: string]: IUniform;
  uColor: IUniform<DataArrayTexture>;
  uSurface: IUniform<DataArrayTexture>;
  uShade: IUniform<DataArrayTexture | null>;
  /** Holes per building (damage.ts). */
  uScars: IUniform<DataTexture>;
  /** Finishes per nation (nations.ts). */
  uStyles: IUniform<DataTexture>;
  /** 0 = day, 1 = night. */
  uNight: IUniform<number>;
  /** Seconds, for blinking lights. */
  uTime: IUniform<number>;
  /** What a rider needs clear (sight.ts, Parting). */
  uSightEnd: IUniform<Vector4>;
  uSightRoom: IUniform<Vector2>;
}

/** Contact shade layers and styles share one number per instance: shade + style * STYLE_STEP. */
export const STYLE_STEP = 128;
const repeats = Object.keys(LAYER).map((n) => REPEAT[n as LayerName].toFixed(3));

const VERTEX_HEAD = /* glsl */ `
attribute vec4 aTint;
attribute vec4 aMat;
attribute vec4 aEdge;  // place on its face 0..1, half the face's size (kit.ts)
attribute vec4 iTeam;  // owner colour, row of its holes
attribute vec4 iState; // build line, damage, light, dim
attribute vec4 iAnim;  // yaw, pitch, recoil, door
attribute vec4 iClock; // machinery seconds, wind seconds, seed, contact shade layer and nation
attribute vec4 iFit;   // place on the building; its footprint, w * 8 + d
attribute vec4 iSize;  // stretch; 1 = turned a quarter first
uniform highp sampler2D uStyles;
const float ST_REPEAT[${LAYER_COUNT}] = float[${LAYER_COUNT}](${repeats.join(', ')});
uniform vec4 uPartA[${MAX_PARTS}];
uniform vec4 uPartB[${MAX_PARTS}];
varying vec4 vTexUv; // texture, then the place on the face from its middle, in tiles
varying vec3 vLocal;
flat varying vec4 vMat;
flat varying vec4 vState;
flat varying float vScar;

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
  } else if (kind >= ${MOTION.leave} && kind <= ${MOTION.rotor}) {
    // The works of a superweapon (silo.ts): lifted by B.y once the door is B.w open, B.x seconds after the order.
    float s = iAnim.z - B.x;
    if (kind == ${MOTION.rotor}) {
      q.xz = stTurn(q.xz, iAnim.y * B.x);
      n.xz = stTurn(n.xz, iAnim.y * B.x);
    } else if (kind == ${MOTION.hop}) {
      if (iAnim.z >= 0.0 && s > 0.0) {
        float lit = max(0.0, s - float(${HOP.light}));
        float lean = -float(${HOP.lean}) * smoothstep(0.35, 1.0, s);
        q.xz = stTurn(q.xz, -iAnim.x);
        n.xz = stTurn(n.xz, -iAnim.x);
        q.xy = stTurn(q.xy, lean);
        n.xy = stTurn(n.xy, lean);
        q.x += 0.5 * float(${HOP.along}) * lit * lit;
        q.y += float(${HOP.high}) * (1.0 - exp(-float(${HOP.quick}) * s)) + 0.5 * float(${HOP.up}) * lit * lit;
        q.xz = stTurn(q.xz, iAnim.x);
        n.xz = stTurn(n.xz, iAnim.x);
        if (s > float(${FLIGHT_S})) q.y = float(${AWAY});
      }
    } else {
      if (iAnim.z >= 0.0 && s > 0.0) {
        if (kind == ${MOTION.leave}) {
          q.xy += vec2(cos(B.z), sin(B.z)) * 0.5 * float(${THRUST}) * s * s;
          if (s > float(${FLIGHT_S})) q.y = float(${AWAY});
        } else if (B.z > 0.0 && iAnim.z < float(${MECHANISMS.hammerfall_barrage.fires})) {
          q.xy -= vec2(cos(float(${BARREL_UP})), sin(float(${BARREL_UP}))) * float(${KICK}) * exp(-6.0 * mod(s, B.z));
        }
      }
      // Racks and batteries turn towards the target.
      q.xz = stTurn(q.xz, iAnim.x);
      n.xz = stTurn(n.xz, iAnim.x);
    }
    q.y += B.y * smoothstep(0.0, 1.0, (iAnim.w - B.w) / (1.0 - B.w));
  } else if (kind == ${MOTION.slew}) {
    float a = B.x * sin(iClock.x * B.y + B.z) + B.w;
    q.xz = stTurn(q.xz, a);
    n.xz = stTurn(n.xz, a);
  }
  p = A.xyz + q;
}

/** Moves the vertex, puts it on its building, and gives it the nation's finish. */
void stPlace(inout vec3 p, inout vec3 n, out vec3 tint, out float layer, out vec2 st) {
  stMove(p, n);
  st = uv;
  if (iSize.w > 0.5) { p.xz = vec2(-p.z, p.x); n.xz = vec2(-n.z, n.x); }
  if (iSize.xyz != vec3(1.0)) {
    if (int(aMat.y + 0.5) != ${KIND.window}) st *= vec2(abs(n.x) > abs(n.z) ? iSize.z : iSize.x, abs(n.y) > 0.95 ? iSize.z : max(iSize.y, abs(n.y) * (abs(n.x) > abs(n.z) ? iSize.x : iSize.z)));
    p = p * iSize.xyz;
    n = normalize(n / iSize.xyz);
  }
  p += iFit.xyz;
  tint = aTint.rgb * aTint.rgb;
  layer = aMat.x;
  int role = int(aTint.a * 255.0 + 0.5);
  int nation = int(iClock.w / ${STYLE_STEP}.0);
  if (role == 0 || role > ${ROLE.loft} || nation == 0) return;
  if (role == ${ROLE.loft}) {
    // Plant on a roof that has another roof over it.
    p = iFit.xyz;
    return;
  }
  vec4 finish = texelFetch(uStyles, ivec2(role, nation), 0);
  // The model's own light and dark parts stay lighter and darker.
  tint = finish.rgb * clamp(sqrt(dot(tint, vec3(0.3, 0.59, 0.11)) / 0.35), 0.72, 1.18);
  if (finish.a < 0.0) return;
  st *= ST_REPEAT[int(aMat.x + 0.5)] / ST_REPEAT[int(finish.a + 0.5)];
  layer = finish.a;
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
  // Distance to the nearest hole in radii (1 = its torn edge), the same with flames licking upwards, and the fire inside.
  float stNear = 99.0, stLick = 99.0, stFire = 0.0, stRuin = 0.0;
  if (vScar > 0.5) {
    int row = int(vScar + 0.5);
    vec4 box = texelFetch(uScars, ivec2(${MAX_WOUNDS}, row), 0);
    vec4 more = texelFetch(uScars, ivec2(${MAX_WOUNDS + 1}, row), 0);
    float rag = stNoise(vLocal * 9.0 + 5.0) * 0.65 + stNoise(vLocal * 27.0) * 0.35 - 0.5;
    vec3 cut = vLocal + rag * vec3(0.3, 0.3, -0.3);
    stRuin = more.w;
    // Of a ruin only the floor is broken away along the edge of the yard: a wall that stands there is whole.
    if ((stRuin <= 0.0 || vLocal.y < 0.07) && (cut.x < box.x || cut.z < box.y || cut.x >= box.z || cut.z >= box.w)) discard;
    if (vLocal.y < more.x) discard;
    float top = more.y;
    if (stRuin > 0.0) {
      // Walls broken off low, here and there higher, most often at the corners.
      vec2 out2 = abs(vLocal.xz) / box.zw;
      float stands = stNoise(vec3(vLocal.xz * 1.7 + stRuin * 57.0, 3.0)) + 0.55 * (stNoise(vec3(vLocal.xz * 6.5, stRuin * 31.0)) - 0.5) + 0.26 * smoothstep(0.45, 0.8, min(out2.x, out2.y));
      top = mix(min(0.1, top), top, smoothstep(0.42, 0.86, stands));
      stNear = 0.78 + max(0.0, top - cut.y) / 0.11;
    }
    if (cut.y > top) discard;
    stFire = more.z;
    for (int i = 0; i < ${MAX_WOUNDS}; i++) {
      vec4 W = texelFetch(uScars, ivec2(i, row), 0);
      if (W.w < 0.004) continue;
      vec3 q = vLocal - W.xyz;
      stNear = min(stNear, length(q) / W.w);
      q.y *= q.y > 0.0 ? 0.42 : 1.2;
      if (stRuin == 0.0) stLick = min(stLick, length(q) / W.w);
    }
    stNear += rag * 0.8;
    if (stKind != 6 && vLocal.y > 0.06 && stNear < 0.78) discard;
  }
  if (stKind == 5) {
    // Chain link: open up close, a thin veil once the wires are finer than a pixel.
    vec2 w = abs(fract(vec2(vTexUv.x + vTexUv.y, vTexUv.x - vTexUv.y) * 44.0) - 0.5);
    float veil = clamp(fwidth(vTexUv.x + vTexUv.y) * 44.0, 0.0, 1.0);
    float wire = max(w.x, w.y);
    if (wire < mix(0.44, 0.0, step(0.6, veil))) discard;
    if (veil > 0.6 && fract(dot(floor(gl_FragCoord.xy), vec2(0.5, 0.25))) > 0.3) discard;
  }
  if (stKind == 4 && texture(uColor, vec3(vTexUv.xy, vMat.x)).a < 0.5) discard;
`;

const FRAGMENT_HEAD = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uColor;
varying vec4 vTexUv;
varying vec3 vLocal;
flat varying vec4 vMat;
flat varying vec4 vState;
flat varying float vScar;
uniform highp sampler2D uScars;
${NOISE}
`;

const PART_HEAD = /* glsl */ `
uniform float uParts;
uniform vec4 uSightEnd;
uniform vec2 uSightRoom;
/** How much of something at \`at\` in view space, \`wide\` to each side, is there: 0 or less = nothing, 1 or more = all. */
float stKeep(vec3 at, float wide) {
  if (uSightRoom.x <= 0.0) return 1.0;
  float keep = (length(at) - wide) / uSightRoom.x;
  if (uSightEnd.w > 0.0) {
    float along = clamp(dot(at, uSightEnd.xyz) / max(dot(uSightEnd.xyz, uSightEnd.xyz), 1e-5), 0.0, 1.0);
    keep = min(keep, (distance(at, uSightEnd.xyz * along) - wide) / mix(uSightRoom.y, uSightEnd.w, along));
  }
  return (keep - 1.0) * 3.0;
}
`;

const SURFACE_HEAD = /* glsl */ `
uniform sampler2DArray uSurface;
uniform sampler2DArray uShade;
uniform float uNight;
uniform float uTime;
${PART_HEAD}
uniform vec4 uLamps[${MAX_LAMPS}];
flat varying vec4 vSpan; // footprint, half the size of the face
varying vec3 vLocalNormal;
varying vec4 vPaint;
flat varying vec4 vSeed;
`;

/**
 * A window drawn on one rectangle: the ray is followed into the wall to the reveal, the frame, and the room behind
 * the panes, with whatever hangs in front of it. vPaint holds half the opening's size and its panes / 16 (props.ts).
 */
const WINDOW = /* glsl */ `
  if (stWindow) {
    const float SET_BACK = 0.018;
    vec2 size = vPaint.xy * 2.0;
    float panes = max(1.0, floor(vPaint.z * 16.0 + 0.5));
    vec3 right = vec3(stN.z, 0.0, -stN.x);
    vec3 eye = inverseTransformDirection(-normalize(vViewPosition), viewMatrix);
    vec3 ray = vec3(dot(eye, right), eye.y, max(-dot(eye, stN), 0.03));
    vec2 p = vTexUv.xy * size;
    vec2 q = p + ray.xy / ray.z * SET_BACK;
    float own = stHash(vec3(vMat.w, vSeed.x * 91.0, floor(vMat.w * 0.37)));
    float use = fract(own * 17.31);
    stMetal = 0.0;
    vec2 past = max(-q, q - size);
    if (max(past.x, past.y) > 0.0) {
      // The sides of the opening.
      bool upright = past.x / abs(ray.x) > past.y / abs(ray.y);
      stSide = upright ? right * -sign(ray.x) : vec3(0.0, -sign(ray.y), 0.0);
      stBase = vec3(0.34, 0.32, 0.29) * (0.75 + 0.4 * stPatch) * (upright ? 0.7 : ray.y > 0.0 ? 0.4 : 0.85);
      stRough = 0.9;
    } else {
      float soft = stPixel * 0.7 + 0.0004;
      vec2 rim = min(q, size - q);
      float wide = size.x / panes;
      float bar = abs(fract(q.x / wide + 0.5) - 0.5) * wide;
      float frame = 1.0 - smoothstep(0.0075 - soft, 0.0075 + soft, min(rim.x, rim.y));
      frame = max(frame, 1.0 - smoothstep(0.0035 - soft, 0.0035 + soft, bar));
      if (size.y > 0.11) frame = max(frame, 1.0 - smoothstep(0.0035 - soft, 0.0035 + soft, abs(q.y - size.y * 0.7)));

      vec3 low = vec3(-0.07, -0.1, 0.0);
      vec3 high = vec3(size + vec2(0.07, 0.05), 0.26);
      vec3 way = ray + vec3(0.00001);
      vec3 far = (mix(low, high, step(0.0, way)) - vec3(q, 0.0)) / way;
      float run = min(far.x, min(far.y, far.z));
      vec3 at = vec3(q, 0.0) + way * run;
      vec3 room = mix(vec3(0.34, 0.33, 0.29), vec3(0.24, 0.3, 0.3), step(0.6, fract(own * 5.7)));
      if (run == far.y) room = way.y > 0.0 ? vec3(0.5) + 2.0 * step(abs(fract(at.z * 9.0) - 0.5), 0.12) * step(abs(at.x - size.x * 0.5), 0.04) : vec3(0.12, 0.09, 0.07);
      else if (run == far.z) {
        // Lockers, shelves and boards along the back wall.
        float cell = floor((at.x + own) * 22.0);
        float tall = low.y + 0.06 + 0.12 * stHash(vec3(cell, own * 40.0, 1.0));
        if (at.y < tall) room *= 0.25 + 0.5 * stHash(vec3(cell, own * 40.0, 2.0));
      }
      vec3 glow = room * (0.55 + 0.6 * smoothstep(low.y, high.y, at.y));
      room *= 0.09 + 0.7 * exp(-at.z * 8.0);

      // Blinds and curtains hang just behind the glass.
      vec3 cloth = vec3(0.0);
      float hung = 0.0;
      if (use < 0.42) {
        float drop = size.y * (0.18 + 0.6 * fract(use * 29.0));
        hung = smoothstep(-soft, soft, q.y - (size.y - drop));
        float slat = fract(q.y * 105.0);
        cloth = vec3(0.4, 0.385, 0.34) * mix(0.55 + 0.6 * slat, 0.85, clamp(stPixel * 160.0, 0.0, 1.0));
      } else if (use < 0.68) {
        float open = size.x * (0.26 + 0.12 * fract(use * 41.0));
        hung = smoothstep(open - soft, open + soft, abs(q.x - size.x * 0.5) + 0.004 * sin(q.y * 60.0));
        cloth = mix(vec3(0.33, 0.3, 0.24), vec3(0.16, 0.2, 0.17), step(0.5, fract(own * 9.1))) * (0.75 + 0.3 * sin(q.x * 520.0) * (1.0 - clamp(stPixel * 170.0, 0.0, 1.0)));
      }
      room = mix(room, cloth * 0.7, hung);
      glow = mix(glow, cloth * 1.1, hung);
      // Dust in the corners of the panes.
      float dust = smoothstep(0.03, 0.0, min(rim.x, rim.y)) * stPatch * 0.5 + 0.06 * stGrain;
      room = mix(room, vec3(0.2, 0.18, 0.15), dust * 0.6);

      stPane = 1.0 - frame;
      if (stDamage > 0.3 && stHash(vec3(vMat.w, floor(q.x / wide), 7.0)) < stDamage) {
        // Blown out, but for the shards still in the frame.
        float shard = smoothstep(0.35, 0.3, stNoise(vec3(q * 90.0, own * 9.0)) + min(rim.x, rim.y) * 14.0 - 0.15);
        stPane *= shard;
        room = mix(room * 0.35, room, shard);
      }
      // By night what is not lit inside is black behind the glass.
      stBase = mix(room * (1.0 - 0.8 * uNight), vec3(0.05, 0.056, 0.06), frame);
      stRough = mix(0.5, 0.06 + 0.12 * dust, stPane);
      stRoom = own > 0.42 ? glow * mix(vec3(1.0, 0.66, 0.32), vec3(0.75, 0.88, 1.0), step(0.86, own)) * (0.55 + 0.5 * own) : vec3(0.02);
      #if NUM_DIR_LIGHTS > 0
        // The wall's own shadow on the glass.
        vec3 sun = inverseTransformDirection(directionalLights[0].direction, viewMatrix);
        float into = dot(sun, stN);
        if (into > 0.02) {
          vec2 from = q + vec2(dot(sun, right), sun.y) / into * SET_BACK;
          vec2 off = max(-from, from - size);
          stBase *= 1.0 - 0.6 * smoothstep(-soft, soft, max(off.x, off.y));
        }
      #endif
      stBase *= 0.55 + 0.45 * smoothstep(0.0, 0.03, size.y - q.y);
    }
  }
`;

/** An open door drawn on one rectangle: the ray is followed to the floor, walls and roof of the hall behind it, under rows of strip lights. */
const HALL = /* glsl */ `
  if (stHall) {
    vec3 right = vec3(stN.z, 0.0, -stN.x);
    vec3 eye = inverseTransformDirection(-normalize(vViewPosition), viewMatrix);
    vec3 ray = vec3(dot(eye, right), eye.y, max(-dot(eye, stN), 0.03)) + 0.00001;
    vec3 high = vec3(vSpan.zw + vec2(0.16, 0.05), 0.8);
    vec3 low = vec3(-high.x, -vSpan.w, 0.0);
    vec3 far = (mix(low, high, step(0.0, ray)) - vec3(vTexUv.zw, 0.0)) / ray;
    float run = min(far.x, min(far.y, far.z));
    vec3 at = vec3(vTexUv.zw, 0.0) + ray * run;
    float tall = (at.y - low.y) / (high.y - low.y);
    vec3 room = vec3(0.3, 0.3, 0.28);
    float lamp = 0.0;
    if (run == far.y) {
      room = ray.y > 0.0 ? vec3(0.1) : vec3(0.2, 0.19, 0.17);
      // Two rows of tubes under the roof, a painted lane on the floor.
      vec2 tube = vec2(abs(abs(at.x) - high.x * 0.5), abs(fract(at.z * 3.75) - 0.5));
      if (ray.y > 0.0) lamp = step(tube.x, 0.02) * step(tube.y, 0.33);
      else if (abs(abs(at.x) - high.x * 0.62) < 0.012) room = vec3(0.42, 0.3, 0.05);
    } else {
      float along = run == far.x ? at.z : at.x;
      // Racks along the walls, stocked anyhow, below a painted dado and the ribs of the cladding.
      room *= 0.82 + 0.18 * step(0.12, fract(along * 9.0));
      float cell = floor(along * 13.0);
      float shelf = floor(tall * 9.0);
      if (tall < 0.45) room = fract(tall * 9.0) < 0.13 || fract(along * 3.25) < 0.05 ? vec3(0.05, 0.08, 0.13) : vec3(0.26, 0.2, 0.13) * (0.12 + stHash(vec3(cell, shelf, vMat.w)));
    }
    room *= 0.8 + 0.3 * stPatch;
    stRoom = room * vec3(1.0, 0.74, 0.42) * (0.45 + 0.55 * tall) + lamp * vec3(2.6, 2.2, 1.6);
    stInside = 1.0;
    // Daylight falls in at the door.
    stBase = room * (0.05 + 0.8 * exp(-at.z * 5.0));
    stRough = 0.95;
    stMetal = 0.0;
  }
`;

/** Edges of boxes: rounded, chipped through paint to primer and steel, knocked pale on masonry, dirty just behind. */
const WEAR = /* glsl */ `
    float slim = min(vSpan.z, vSpan.w);
    if (slim > 0.004 && stPixel < 0.02) {
      float close = 1.0 - smoothstep(0.006, 0.02, stPixel);
      vec2 in2 = vSpan.zw - abs(vTexUv.zw);
      // The foot of a wall stands in the ground.
      float edge = stWall && vTexUv.w < 0.0 ? in2.x : min(in2.x, in2.y);
      if (edge < min(0.03, slim * 1.3)) {
        float radius = min(0.005, slim * 0.35);
        float inside = max(0.0, radius - edge);
        stLift = -inside * inside / (2.0 * radius) * close;
        float knocks = stNoise(stPos * 24.0) * 0.55 + stGrain * 0.45;
        float worn = smoothstep(0.0, 0.1, knocks - 0.5 - edge / min(0.03, slim * 1.2)) * close;
        bool masonry = stLayer == 0 || stLayer == 4 || stLayer == 12;
        if (masonry) {
          stBase = mix(stBase, stBase * 1.25 + vec3(0.05, 0.047, 0.042), worn * 0.7);
          stLift -= worn * 0.0012;
        } else if (stLayer == 1 || stLayer == 2 || stLayer == 5 || stLayer == 6) {
          float halo = smoothstep(-0.12, 0.2, knocks - 0.48 - edge / min(0.045, slim * 2.0)) * close;
          stBase = mix(stBase, vec3(0.16, 0.07, 0.032) * (0.7 + 0.6 * stGrain), halo * 0.28);
          stBase = mix(stBase, vec3(0.3, 0.29, 0.275) * (0.7 + 0.5 * stGrain), worn * 0.7);
          stRough = mix(stRough, 0.5, worn);
          stMetal = mix(stMetal, 0.6, worn);
        }
      }
    }
`;

/** Height of the middle of a worker or a forklift, and how far it reaches to each side. */
const [CREW_MIDDLE, CREW_WIDTH] = ['0.13', '0.06'];

/** What parts for a rider thins out over a third of the room it leaves; its shadow stays. */
const PART = /* glsl */ `
  if (uParts > 0.5) {
    float keep = uParts > 1.5 ? vSeed.w : stKeep(-vViewPosition, 0.0);
    if (keep < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
  }
`;

/** Replaces map_fragment: colour, wear, damage. */
const COLOUR = /* glsl */ `
  ${PART}
  ${CUTS}
  float stLit = vState.z;
  float stDamage = vState.y;
  vec3 stN = normalize(vLocalNormal);
  if (!gl_FrontFacing) stN = -stN;
  vec4 stTex = texture(uColor, vec3(vTexUv.xy, vMat.x));
  vec3 stBump = texture(uSurface, vec3(vTexUv.xy, vMat.x)).xyz;
  vec3 stBase = stTex.rgb * (vPaint.rgb * ${(1 / TEXTURE_MEAN).toFixed(4)});
  float stRough = clamp(stBump.b * 0.75 + 0.3, 0.1, 1.0);
  float stMetal = stLayer == 5 || stLayer == 7 || stKind == 7 ? 0.45 : 0.0;
  bool stGlass = stKind == 1;
  bool stLamp = stKind == 2 || stKind == 3;
  bool stWall = abs(stN.y) < 0.5;
  bool stWindow = stKind == ${KIND.window} && gl_FrontFacing;
  bool stHall = stKind == ${KIND.hall} && gl_FrontFacing;
  vec3 stPos = vLocal + vSeed.x * vec3(3.1, 0.0, 5.7);

  // Weather: broad patches, rain streaks down walls, dirt near the ground, stains on hard standing.
  float stPatch = stNoise(stPos * 2.3) * 0.6 + stNoise(stPos * 7.0) * 0.4;
  float stGrain = stNoise(stPos * 31.0);
  // How much of the pixel is a window pane, the light of the room behind it, and the side of the reveal it shows.
  float stPane = 0.0;
  vec3 stRoom = vec3(0.0);
  vec3 stSide = vec3(0.0);
  // The same for a hall behind an open door.
  float stInside = 0.0;
  // Relief the photos do not have: rounded edges, chips.
  float stLift = 0.0;
  float stPixel = max(length(dFdx(vLocal)), length(dFdy(vLocal)));
  ${WINDOW}
  ${HALL}
  if (!stLamp && !stGlass && !stWindow && !stHall) {
    stBase *= 0.8 + 0.34 * stPatch;
    // Each piece came from its own batch and weathered its own way.
    if (stKind != 6) stBase *= 0.92 + 0.16 * stHash(vec3(vMat.w, vMat.w * 0.37, 2.0));
    if (stWall) {
      float along = abs(stN.x) > abs(stN.z) ? stPos.z : stPos.x;
      float run = stNoise(vec3(along * 26.0, stPos.y * 1.6, 3.0));
      float streak = run * stPatch;
      stBase *= 1.0 - 0.5 * smoothstep(0.28, 0.75, streak);
      float down = vSpan.w - vTexUv.w;
      float reach = 0.02 + 0.32 * stPatch;
      if (vSpan.w > 0.05 && down < reach && stPixel < 0.02) {
        // Rain brings the dirt of the edge above down the face, most of it near the top.
        stBase = mix(stBase, stBase * vec3(0.42, 0.36, 0.3), smoothstep(0.42, 0.8, run) * smoothstep(reach, 0.0, down) * 0.75);
      }
      float splash = 1.0 - smoothstep(0.03, 0.2 + 0.12 * stPatch, vLocal.y);
      stBase = mix(stBase, vec3(0.17, 0.13, 0.09) * (0.7 + stGrain * 0.5), splash * (vLocal.y < -0.02 ? 0.25 : 0.5));
    } else if (stKind == 6) {
      // Grit gathers where the sweeper does not reach: along walls and round whatever stands there.
      float nook = smoothstep(0.05, 0.42, texture(uShade, vec3(vLocal.xz / vSpan.xy + 0.5, vSeed.y)).r * ${SHADE_TOP.toFixed(1)} - vLocal.y);
      stBase = mix(stBase, vec3(0.135, 0.108, 0.078) * (0.7 + 0.6 * stGrain), nook * (0.25 + 0.5 * stPatch));
      float oil = smoothstep(0.62, 0.8, stNoise(stPos * 4.6 + 11.0)) * 0.55;
      float dust = smoothstep(0.35, 0.8, stNoise(stPos * 1.7 + 4.0)) * 0.35;
      stBase = mix(stBase, vec3(0.2, 0.16, 0.115), dust);
      stBase *= 1.0 - oil;
      stRough = mix(stRough, 0.35, oil);
    } else if (vLocal.y > 0.3) {
      stBase = mix(stBase, vec3(0.19, 0.165, 0.13), 0.22 * stPatch);
    }
    ${WEAR}
  }

  // Contact shade from the type's height map.
  float stAround = texture(uShade, vec3(vLocal.xz / vSpan.xy + 0.5, vSeed.y)).r * ${SHADE_TOP.toFixed(1)};
  float stShade = 1.0 - 0.62 * clamp((stAround - max(vLocal.y, 0.0)) * 1.3, 0.0, 1.0) * (stN.y < -0.5 ? 1.0 : 0.95);

  // Damage: soot everywhere little by little, black round the holes and up the wall above them, bars left in the edge.
  if (stDamage > 0.01) {
    float burn = stNoise(stPos * 3.1 + 17.0) * 0.65 + stNoise(stPos * 11.0) * 0.35;
    float soot = smoothstep(1.02 - stDamage * 0.7, 1.3 - stDamage * 0.72, burn + 0.12) * 0.88;
    soot = max(soot, smoothstep(2.9, 1.1, stLick + (burn - 0.5) * 1.8));
    bool bars = false;
    if (stNear < 1.0 && stKind != 6 && vLocal.y > 0.06) {
      vec2 g = stWall ? vec2(vLocal.x + vLocal.z, vLocal.y) : vLocal.xz;
      vec2 cell = abs(fract(g * 19.0) - 0.5);
      bars = stKind == 0 && fwidth(g.x + g.y) < 0.012 && max(cell.x, cell.y) > 0.42;
      if (!bars) discard;
    }
    stBase = mix(stBase, vec3(0.018, 0.016, 0.014) * (0.7 + stGrain), soot * 0.93);
    // Freshly broken edges are pale.
    if (stNear < 1.13 && stKind == 0) stBase = mix(stBase, vec3(0.3, 0.28, 0.25) * (0.6 + 0.8 * stGrain), 0.55);
    if (bars) stBase = vec3(0.13, 0.06, 0.03);
    stRough = mix(stRough, 0.95, soot);
    stMetal *= 1.0 - soot;
    stLit *= 1.0 - soot;
    stPane *= 1.0 - soot;
    stInside *= 1.0 - soot;
    stRoom *= 1.0 - soot;
  }

  if (stRuin != 0.0) {
    // What was ground to powder has come down on everything that faces up.
    float lies = stN.y * 0.75 + 0.25 * (stPatch + stGrain) - (stWall ? 0.1 + vLocal.y * 0.5 : 0.0);
    stBase = mix(stBase, vec3(0.2, 0.178, 0.148) * (0.55 + 0.7 * stGrain), 0.66 * smoothstep(0.05, 0.75, lies));
    stRough = max(stRough, 0.9);
    stMetal *= 0.4;
  }

  // Fresh work under the build line is bare concrete and primer; a burnt-out floor is not fresh work.
  float stFresh = stDamage < 0.95 ? smoothstep(0.34, 0.06, vState.x - vLocal.y) : 0.0;
  if (stFresh > 0.0 && stKind != 8) {
    stBase = mix(stBase, vec3(0.26, 0.25, 0.235) * (0.75 + 0.5 * stGrain), stFresh * 0.85);
    stLit *= 1.0 - stFresh;
  }
  if (!gl_FrontFacing && stKind != 5 && stKind != 8) {
    // Seen through a hole: floors and columns in the gloom.
    stBase = vec3(0.07, 0.066, 0.06) * (0.6 + 0.8 * stPatch);
    if (vScar > 0.5 && stWall && (fract(vLocal.y / 0.27) < 0.16 || fract((vLocal.x + vLocal.z) / 0.34) < 0.1)) stBase *= 3.0;
    stRough = 1.0;
    stMetal = 0.0;
    stLit = 0.0;
  }
  if (stGlass && gl_FrontFacing) {
    // Coated glass: mostly mirror, a little uneven.
    stRough = 0.06 + 0.1 * stPatch;
    stMetal = 0.6;
    stBase = mix(vec3(0.09, 0.115, 0.13), vec3(0.24, 0.3, 0.33), stPatch * 0.6 + 0.4 * stHash(vec3(vMat.w, 3.0, vSeed.x)));
  }
  diffuseColor.rgb = stBase * mix(1.0, stShade, 0.55);
`;

/** Replaces normal_fragment_maps: tangent-space detail from the array, framed by screen derivatives. */
const NORMALS = /* glsl */ `
  if (stWindow) {
    if (stSide != vec3(0.0)) normal = normalize((viewMatrix * vec4(stSide, 0.0)).xyz);
  } else if (!stGlass && !stLamp && stKind != 5) {
    vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
    vec2 st0 = dFdx(vTexUv.xy), st1 = dFdy(vTexUv.xy);
    vec3 q1perp = cross(q1, normal), q0perp = cross(normal, q0);
    vec3 T = q1perp * st0.x + q0perp * st1.x;
    vec3 B = q1perp * st0.y + q0perp * st1.y;
    float det = max(dot(T, T), dot(B, B));
    float k = det == 0.0 ? 0.0 : inversesqrt(det);
    vec2 m = (stBump.xy * 2.0 - 1.0) * (1.0 - stFresh * 0.7) * (stLayer == 12 ? 0.22 : stLayer == 6 ? 0.45 : 1.0);
    normal = normalize(T * (m.x * k) + B * (m.y * k) + normal * sqrt(max(0.05, 1.0 - dot(m, m))));
    if (stLift != 0.0) {
      vec3 r0 = cross(q1, normal), r1 = cross(normal, q0);
      float area = dot(q0, r0);
      normal = normalize(abs(area) * normal - sign(area) * (dFdx(stLift) * r0 + dFdy(stLift) * r1));
    }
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
    // A camera that sees the yard does not burn out the wall under the lamp.
    sum /= 1.0 + 0.55 * sum;
    reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.76, 0.48) * sum * stGlow * 0.55 * stShade;
  }
  if (stPane > 0.0) {
    // Double glazing: two panes mirror more than the one the light model knows.
    reflectedLight.indirectSpecular *= 1.0 + 1.6 * stPane;
    totalEmissiveRadiance += stRoom * stPane * stGlow * 2.2;
  }
  if (stInside > 0.0) totalEmissiveRadiance += stRoom * stInside * stLit * (0.35 + 0.15 * uNight);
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
  if (stFire > 0.0) {
    // Fire inside: the room glows, and embers creep round the edge of the hole.
    float flicker = 0.7 + 0.3 * sin(uTime * 11.0 + vLocal.x * 5.0) * sin(uTime * 7.3 + vLocal.z * 6.0);
    float ember = smoothstep(1.16, 0.9, stNear) * smoothstep(0.55, 0.85, stNoise(vLocal * 34.0 + vec3(0.0, uTime * 0.35, 0.0)));
    float room = gl_FrontFacing ? 0.0 : exp(-max(stNear - 0.8, 0.0) * 1.1) * (0.1 + 0.45 * uNight) * (0.4 + stPatch);
    totalEmissiveRadiance += vec3(1.0, 0.27, 0.05) * (ember * (0.5 + 1.1 * uNight) + room) * flicker * stFire;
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
  vec2 stHalf = aEdge.zw * aEdge.zw * ${EDGE_REACH.toFixed(1)};
  vTexUv = vec4(stUv, (aEdge.xy * 2.0 - 1.0) * stHalf);
  vMat = vec4(stLayerIn, aMat.yzw);
  vState = iState;
  vScar = iTeam.w;
`;

export interface TypeMaterials {
  surface: MeshStandardMaterial;
  shadow: MeshDepthMaterial;
}

/** `parts`: how it stands aside for a rider's view, cut open where it is in the way or all of it at once. */
export function typeMaterials(kit: Kit, shared: SharedUniforms, parts?: 'cut' | 'whole'): TypeMaterials {
  const partA = Array.from({ length: MAX_PARTS }, () => new Vector4());
  const partB = Array.from({ length: MAX_PARTS }, () => new Vector4());
  kit.parts.forEach((p, i) => {
    partA[i].set(p.pivot.x, p.pivot.y, p.pivot.z, MOTION[p.kind]);
    partB[i].set(...p.args);
  });
  const lamps = Array.from({ length: MAX_LAMPS }, () => new Vector4(0, 0, 0, 0));
  kit.lamps.forEach((l, i) => lamps[i].set(l.at.x, l.at.y, l.at.z, l.power));
  const own = { uPartA: { value: partA }, uPartB: { value: partB }, uLamps: { value: lamps }, uParts: { value: parts === 'whole' ? 2 : parts ? 1 : 0 } };

  const surface = new MeshStandardMaterial({ side: DoubleSide });
  surface.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
    Object.assign(s.uniforms, shared, own);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}\n${PART_HEAD}\nvarying vec3 vLocalNormal;\nvarying vec4 vPaint;\nflat varying vec4 vSeed;\nflat varying vec4 vSpan;`)
      .replace(
        '#include <beginnormal_vertex>',
        `vec3 stPosition = position;
        vec3 objectNormal = normal;
        vec3 stTint;
        float stLayerIn;
        vec2 stUv;
        stPlace(stPosition, objectNormal, stTint, stLayerIn, stUv);
        vLocal = stPosition;
        vLocalNormal = objectNormal;
        vPaint = aTint.a > 0.99 ? vec4(iTeam.rgb, 1.0) : vec4(stTint, 0.0);
        vSeed = vec4(iClock.z, mod(iClock.w, ${STYLE_STEP}.0), iAnim.z, uParts > 1.5 ? stKeep((modelViewMatrix * (instanceMatrix * vec4(0.0, ${CREW_MIDDLE}, 0.0, 1.0))).xyz, ${CREW_WIDTH}) : 1.0);
        ${VARYINGS}
        vSpan = vec4(floor(iFit.w / 8.0), mod(iFit.w, 8.0), stHalf);`,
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
      .replace('#include <begin_vertex>', `vec3 transformed = position;\nvec3 stNormal = normal;\nvec3 stTint;\nfloat stLayerIn;\nvec2 stUv;\nstPlace(transformed, stNormal, stTint, stLayerIn, stUv);\nvLocal = transformed;\n${VARYINGS}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
      .replace('#include <map_fragment>', CUTS);
  };
  shadow.customProgramCacheKey = () => 'structures-shadow';
  return { surface, shadow };
}
