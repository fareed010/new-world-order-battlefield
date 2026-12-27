/**
 * The one shader every unit is drawn with: a standard PBR material whose vertices are moved by the machine's
 * parts and whose paint (camouflage, panel lines, dust, chipped edges, scorching) is computed from the position
 * on the model, in metres.
 *
 * Vertex attributes (kit.ts): aColor rgb + bevelled edge; aSurf roughness, metalness, camouflage, occlusion; aInfo part,
 * finish, torn-off stage, torso share; aRig pivot + parameter, or bone, bone, weight.
 * Instance attributes (batch.ts):
 *   iA  turret yaw, barrel pitch, recoil in metres, rotor and radar angle   (soldiers: twist, aim pitch, how the ground rises ahead, and to the right)
 *   iB  distance rolled left, right, steering angle, load 0..1            (soldiers: clip row, clip row, mix, -)
 *   iC  hull sway: pitch, roll, heave in metres; damage 0..1, or for a wreck WRECK.* plus how solid it still is
 *   iD  packed team colour, camouflage index (+ FOE, + FADED), seed 0..1, marking light 0..1 (wreck: glowing heat, -1 = not burnt)
 */

import { DoubleSide, MeshBasicMaterial, MeshDepthMaterial, MeshStandardMaterial, Vector3, type DataTexture, type IUniform, type WebGLProgramParametersWithUniforms } from 'three';
import { SUN_EDGE } from '../sunShade';
import { CAMO_COUNT, camoUniforms } from './camo';
import { instrumentUniforms, INSTRUMENT_GLSL } from './instruments';
import { FINISH, HELM_TILT, PART } from './kit';

/** What of a dead machine an instance shows; its opacity (0..1) is added to it. */
export const WRECK = { whole: 2, hull: 4, turret: 6 } as const;
/** Added to the camouflage index of an enemy. */
export const FOE = 32;
/** Added to it for every sixteenth that has faded out of the player's way. */
export const FADED = { each: 64, steps: 16 } as const;

const VERTEX_PARS = /* glsl */ `
attribute vec4 aColor;
attribute vec4 aSurf;
attribute vec4 aInfo;
attribute vec4 aRig;
attribute vec4 iA;
attribute vec4 iB;
attribute vec4 iC;
attribute vec4 iD;
uniform vec3 uTurret;
uniform vec3 uTrunnion;
uniform float uSwayY;
uniform float uHelm;
uniform vec3 uEdge;
#ifdef UNIT_BONES
uniform highp sampler2D uBones;
#endif

// Turn b towards c by angle a.
void turn(inout float b, inout float c, float a) {
  float s = sin(a), k = cos(a);
  float t = b * k - c * s;
  c = b * s + c * k;
  b = t;
}
void turnAbout(inout float b, inout float c, float b0, float c0, float a) {
  b -= b0; c -= c0;
  turn(b, c, a);
  b += b0; c += c0;
}

#ifdef UNIT_BONES
mat4 bone(int row, int i) {
  vec4 a = texelFetch(uBones, ivec2(i * 3, row), 0);
  vec4 b = texelFetch(uBones, ivec2(i * 3 + 1, row), 0);
  vec4 c = texelFetch(uBones, ivec2(i * 3 + 2, row), 0);
  return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
}
mat4 pose(int i) {
  return bone(int(iB.x), i) * (1.0 - iB.z) + bone(int(iB.y), i) * iB.z;
}
#endif

#ifdef UNIT_FOOT
// Whoever stands on a slope has one leg longer than the other, and whoever lies on it lies along it.
float onSlope(vec3 p) {
  return iC.w > 1.5 ? 0.0 : dot(iA.zw, p.xz) * (1.0 - smoothstep(0.45, 1.0, p.y));
}
#endif

void moveParts(inout vec3 p, inout vec3 n) {
#if defined(UNIT_SHADOW) && defined(UNIT_DISSOLVES)
  if (iD.w < 0.4) {
    p = vec3(0.0);
    return;
  }
#endif
  int part = int(aInfo.x + 0.5);
  float harm = iC.w;
  if (iC.w > 1.5) {
    harm = iD.w < 0.0 ? 0.0 : 1.0;
    int shows = int(iC.w * 0.5) * 2;
    bool ofTurret = part >= ${PART.turret} && part <= ${PART.barrel};
    bool gone = (shows == ${WRECK.hull} && ofTurret) || (shows == ${WRECK.turret} && !ofTurret) || int(aInfo.y + 0.5) == ${FINISH.blur};
#ifdef UNIT_SHADOW
    gone = gone || fract(iC.w * 0.5) * 2.0 < 0.4;
#endif
    if (gone) {
      p = vec3(0.0, uSwayY, 0.0);
      return;
    }
  }
#ifdef UNIT_SHADOW
  // The blur of a spinning rotor throws no shadow.
  if (int(aInfo.y + 0.5) == ${FINISH.blur}) {
    p = vec3(0.0, uSwayY, 0.0);
    return;
  }
#endif
  float torn = aInfo.z;
  if ((torn > 0.5 && torn < 1.5 && harm > 0.5) || (torn > 1.5 && harm > 0.75)) {
    p = vec3(0.0, uSwayY, 0.0);
    return;
  }
#ifdef UNIT_BONES
  if (part == ${PART.bone}) {
    mat4 m = pose(int(aRig.x + 0.5));
    if (aRig.z > 0.003) m = m * (1.0 - aRig.z) + pose(int(aRig.y + 0.5)) * aRig.z;
    p = (m * vec4(p, 1.0)).xyz;
    n = mat3(m) * n;
    float upper = aInfo.w / 255.0;
    turnAbout(p.x, p.y, uTrunnion.x, uTrunnion.y, iA.y * upper);
    turn(n.x, n.y, iA.y * upper);
    turnAbout(p.x, p.z, uTurret.x, uTurret.z, iA.x * upper);
    turn(n.x, n.z, iA.x * upper);
#ifdef UNIT_FOOT
    p.y += onSlope(p);
#endif
  }
#endif
  if (part == ${PART.barrel}) p.x -= iA.z;
  if (part == ${PART.mount} || part == ${PART.barrel}) {
    turnAbout(p.x, p.y, uTrunnion.x, uTrunnion.y, iA.y);
    turn(n.x, n.y, iA.y);
  }
  if (part >= ${PART.turret} && part <= ${PART.barrel}) {
    turnAbout(p.x, p.z, uTurret.x, uTurret.z, iA.x);
    turn(n.x, n.z, iA.x);
  }
  float rolled = aRig.z < 0.0 ? iB.x : iB.y;
  if (part == ${PART.wheel} || part == ${PART.steer}) {
    float a = -rolled / max(aRig.w, 0.05);
    turnAbout(p.x, p.y, aRig.x, aRig.y, a);
    turn(n.x, n.y, a);
    if (part == ${PART.steer}) {
      turnAbout(p.x, p.z, aRig.x, aRig.z, iB.z);
      turn(n.x, n.z, iB.z);
    }
  }
  if (part == ${PART.helm}) {
    vec3 column = vec3(${(-Math.sin(HELM_TILT)).toFixed(4)}, ${Math.cos(HELM_TILT).toFixed(4)}, 0.0);
    float a = -uHelm * aRig.w, s = sin(a), k = cos(a);
    vec3 d = p - aRig.xyz;
    p = aRig.xyz + d * k + cross(column, d) * s + column * dot(column, d) * (1.0 - k);
    n = n * k + cross(column, n) * s + column * dot(column, n) * (1.0 - k);
  }
  if (part == ${PART.track}) p += aRig.xyz * fract((p.z < 0.0 ? iB.x : iB.y) / aRig.w);
  // From high above, a rotor at speed is a haze with one thin pair of blades in it: whole ones lie over the base like black beams.
  if (part == ${PART.rotorMain} && uEdge.y < 0.5 && iB.z < 0.5) {
    vec2 blade = p.xz - aRig.xz;
    if (max(abs(blade.x), abs(blade.y)) > 0.9 && int(aInfo.y + 0.5) != ${FINISH.blur}) p.xz = aRig.xz + (abs(blade.x) > abs(blade.y) ? blade * vec2(0.98, 0.34) : vec2(0.0));
  }
  if (part == ${PART.rotorMain} || part == ${PART.radar}) {
    float a = iA.w * aRig.w;
    turnAbout(p.x, p.z, aRig.x, aRig.z, a);
    turn(n.x, n.z, a);
  }
  if (part == ${PART.rotorTail}) {
    float a = iA.w * aRig.w;
    turnAbout(p.x, p.y, aRig.x, aRig.y, a);
    turn(n.x, n.y, a);
  }
  if (part == ${PART.cargo}) p.y = aRig.y + (p.y - aRig.y) * iB.w - (1.0 - iB.w) * aRig.w;
  if (part != ${PART.wheel} && part != ${PART.steer} && part != ${PART.track} && part != ${PART.chassis}) {
    turnAbout(p.x, p.y, 0.0, uSwayY, iC.x);
    turn(n.x, n.y, iC.x);
    turnAbout(p.z, p.y, 0.0, uSwayY, -iC.y);
    turn(n.z, n.y, -iC.y);
    p.y += iC.z;
  }
}
`;

const VARYINGS = /* glsl */ `
varying vec3 vObj;
varying vec3 vObjN;
varying vec4 vPaint;
varying vec4 vSurf;
flat varying vec4 vUnit;
varying vec4 vDial;
flat varying vec4 vTeam;
`;

const FRAGMENT_PARS = /* glsl */ `
${VARYINGS}
uniform sampler2D uNoise;
uniform vec3 uTones[${CAMO_COUNT * 4}];
uniform vec3 uShapes[${CAMO_COUNT}];
/** Metres per camouflage blotch, panel size in metres, panel line strength, dust height in metres. */
uniform vec4 uLook;
uniform float uTime;
/** How strongly outlines carry a colour, and whether it is the enemy's red (1, at eye level) or the nation's (0). */
uniform vec3 uEdge;
float unitRough, unitMetal, unitOpen, unitHeight;
vec3 unitGlow;
${INSTRUMENT_GLSL}

// The same blotches from every side: three planar reads summed, stretched back to 0..1.
vec4 blotches(vec3 p) {
  vec4 t = texture2D(uNoise, p.xz) + texture2D(uNoise, p.xy + 0.37) + texture2D(uNoise, p.zy + 0.71);
  return clamp((t / 3.0 - 0.5) * 1.75 + 0.5, 0.0, 1.0);
}

vec3 camouflage(vec3 p, int nation, float seed) {
  vec3 shape = uShapes[nation];
  vec3 q = p / (uLook.x * 6.0) + seed * vec3(0.7, 0.3, 0.9);
  float soft = fwidth(q.x) + fwidth(q.y) + fwidth(q.z);
  if (shape.z > 1.5) q = vec3(q.x * 0.75 + q.y * 0.6, q.y * 1.7 + q.x * 0.35, q.z * 1.1);
  if (shape.z > 0.5 && shape.z < 1.5) {
    float cell = 96.0;
    vec3 snapped = (floor(q * cell) + 0.5) / cell;
    q = mix(snapped, q, smoothstep(0.004, 0.012, soft));
  }
  vec4 b = shape.z > 0.5 && shape.z < 1.5
    ? clamp((textureLod(uNoise, q.xz, 0.0) + textureLod(uNoise, q.xy + 0.37, 0.0) + textureLod(uNoise, q.zy + 0.71, 0.0) - 1.5) * 0.583 + 0.5, 0.0, 1.0)
    : blotches(q);
  float w = 0.012 + soft * 1.5;
  vec3 c = uTones[nation * 4];
  c = mix(c, uTones[nation * 4 + 1], smoothstep(-w, w, b.r - (0.71 - shape.x * 0.55)));
  c = mix(c, uTones[nation * 4 + 2], smoothstep(-w, w, b.g - (0.76 - shape.y * 0.55)));
  return c;
}

void shadeUnit(inout vec3 c) {
  int finish = int(vUnit.x + 0.5);
#ifdef UNIT_DISSOLVES
  if (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > vTeam.a) discard;
#endif
  float damage = vUnit.y;
  int nation = int(vUnit.z + 0.5);
  int faded = nation / ${FADED.each};
  nation -= faded * ${FADED.each};
  if (faded > 0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < float(faded) / ${FADED.steps.toFixed(1)}) discard;
  bool foe = nation >= ${FOE};
  if (foe) nation -= ${FOE};
  bool wreck = damage > 1.5;
  float heat = 0.0;
  if (wreck) {
    float solid = fract(damage * 0.5) * 2.0;
    if (solid < 0.985 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > solid) discard;
    heat = max(vTeam.a, 0.0);
    damage = vTeam.a < 0.0 ? 0.0 : 1.0;
  }
  float seed = vUnit.w;
  vec3 n = normalize(vObjN);
  vec3 a = abs(n);
  float px = length(fwidth(vObj));
  bool painted = finish == ${FINISH.paint};
  bool fabric = finish == ${FINISH.cloth};
  c = pow(vPaint.rgb, vec3(2.2));
  unitRough = vSurf.r;
  unitMetal = vSurf.g;
  unitOpen = vSurf.a;
  unitGlow = vec3(0.0);
  unitHeight = 0.0;

  if (vSurf.b > 0.01) {
    vec3 camo = camouflage(vObj, nation, seed);
    c = mix(c * mix(vec3(1.0), uTones[nation * 4] / 0.13, 0.35), camo, vSurf.b);
  }
  if (finish == ${FINISH.team}) c = pow(vTeam.rgb, vec3(1.45)) * 0.62;

  // Which plane this surface mostly lies in.
  vec2 uv = a.y > max(a.x, a.z) ? vObj.xz : a.x > a.z ? vObj.zy : vObj.xy;
  // How far off decides how fine it is read, not the reading's own slope, which leaps where one plane gives way to the next.
  float far = log2(max(px, 1e-6) * 180.0);
  vec4 grime = textureLod(uNoise, uv * 0.31 + seed, far - 1.69);
  vec4 grain = textureLod(uNoise, uv * 1.7 + seed * 3.0, far + 0.77);
  float lit = unitOpen;

  if (finish <= ${FINISH.teamLight} || (finish >= ${FINISH.plain} && finish != ${FINISH.instrument})) {
    // Sun-bleached and grubby patches.
    c *= 0.86 + 0.28 * mix(grime.a, grain.a, 0.35);
    unitRough = clamp(unitRough + (grain.b - 0.5) * 0.22, 0.05, 1.0);
  }
  if (painted && uLook.z > 0.0) {
    vec2 cell = uv / uLook.y;
    cell.x += 0.37 * floor(cell.y);
    vec2 f = abs(fract(cell) - 0.5);
    vec2 d = (0.5 - f) * uLook.y;
    float gap = uLook.y * 0.011;
    float line = 1.0 - smoothstep(gap * 0.5, gap * 0.5 + max(px, gap * 0.6), min(d.x, d.y));
    float near = 1.0 - smoothstep(gap * 1.2, gap * 5.0, px);
    vec2 bolt = fract(uv / (uLook.y * 0.125)) - 0.5;
    float rivet = (1.0 - smoothstep(0.1, 0.16, length(bolt))) * step(min(d.x, d.y), uLook.y * 0.07) * step(gap * 2.0, min(d.x, d.y));
    c *= 1.0 - (line * 0.55 + rivet * 0.18) * near * uLook.z;
    unitHeight -= line * near * uLook.z * gap * 0.9;
    unitHeight += rivet * near * uLook.z * gap * 0.4;
    // Rain draws dirt down the sides.
    float streak = texture2D(uNoise, vec2(uv.x * 0.9, uv.y * 0.07) + seed).a;
    c *= 1.0 - 0.3 * smoothstep(0.55, 0.9, streak) * (1.0 - a.y);
  }
  if (painted) {
    // Beside it: rough cast steel, sanded where crews walk, scratched, and mud thrown up and dried.
    float close = 1.0 - smoothstep(0.007, 0.024, px);
    if (close > 0.0) {
      vec4 iron = texture2D(uNoise, uv * 3.7 + seed * 5.0);
      float tread = smoothstep(0.7, 0.95, n.y);
      // What never sees mud is smooth rolled plate under its paint.
      float raw = uLook.w > 0.0 ? 1.0 : 0.2;
      unitHeight += (iron.b * 0.7 + grain.b * 0.3 - 0.5) * mix(0.006, 0.011, tread) * close * raw;
      c *= 1.0 + (iron.b - 0.5) * mix(0.16, 0.34, tread) * close;
      float scratch = smoothstep(0.7, 0.82, texture2D(uNoise, vec2(uv.x * 0.45 + uv.y * 0.12, uv.y * 5.3) + seed).b) * smoothstep(0.48, 0.66, grime.a);
      c = mix(c, vec3(0.3, 0.28, 0.25), 0.4 * scratch * close);
      unitMetal = mix(unitMetal, 0.5, 0.4 * scratch * close);
      float mud = smoothstep(0.6, 0.72, grime.r * 0.45 + iron.a * 0.4 + grain.a * 0.15) * (1.0 - smoothstep(0.8, 1.9, vObj.y));
      c = mix(c, uTones[nation * 4 + 3] * 0.42, 0.7 * mud * close);
      unitRough = mix(unitRough, 0.96, mud * close);
      unitHeight += mud * 0.004 * close;
    }
  }
  if (painted || finish == ${FINISH.team}) {
    // Paint chipped off the edges, down to primer and bright steel.
    float chip = vPaint.a * smoothstep(0.5, 0.66, grain.b * 0.5 + grain.a * 0.25 + grime.r * 0.3 - 0.02);
    vec3 bare = mix(vec3(0.05, 0.042, 0.036), vec3(0.24, 0.23, 0.21), smoothstep(0.55, 0.7, grain.a));
    c = mix(c, bare, chip * 0.75);
    unitMetal = mix(unitMetal, 0.6, chip * 0.6);
    unitRough = mix(unitRough, 0.42, chip * 0.6);
  }
  if (fabric) {
    float weave = sin(uv.x * 900.0) * sin(uv.y * 900.0);
    float near = 1.0 - smoothstep(0.0008, 0.0025, px);
    c *= 1.0 + weave * 0.12 * near;
    // Read from all three sides: a seam between two readings would crease the cloth along a dotted line.
    vec3 share = n * n;
    vec4 fold = texture2D(uNoise, vObj.zy * vec2(1.6, 0.9) + seed) * share.x + texture2D(uNoise, vObj.xy * vec2(1.6, 0.9) + seed) * share.z + texture2D(uNoise, vObj.xz * vec2(1.6, 0.9) + seed) * share.y;
    unitHeight += (fold.r * 0.022 + fold.a * 0.008) * (1.0 - smoothstep(0.004, 0.02, px));
    c *= 0.82 + 0.36 * fold.r;
  }
  // Road dust: thick near the ground, a film on what faces up.
  if (finish != ${FINISH.teamLight} && finish != ${FINISH.headLamp} && uLook.w > 0.0) {
    float low = 1.0 - smoothstep(0.0, uLook.w, vObj.y + (grime.a - 0.5) * uLook.w);
    float film = 0.26 * smoothstep(0.35, 1.0, n.y) * smoothstep(0.3, 0.8, grime.r);
    float dust = clamp(low * (0.3 + 0.5 * grime.a) + film, 0.0, 0.8);
    if (finish == ${FINISH.glass}) dust *= 0.35;
    if (finish == ${FINISH.plain}) dust *= 0.65;
    c = mix(c, uTones[nation * 4 + 3] * (0.75 + 0.4 * grain.a), dust);
    unitRough = mix(unitRough, 0.95, dust);
    unitMetal *= 1.0 - dust;
  }
  if (damage > 0.5) {
    float worse = smoothstep(0.72, 0.8, damage);
    vec4 s = blotches(vObj / (uLook.x * 5.0) + seed * 1.7);
    float burnt = smoothstep(0.0, 0.12, s.r - mix(0.6, 0.36, worse));
    c = mix(c, vec3(0.012, 0.011, 0.01) + grain.a * 0.012, burnt * 0.93);
    unitRough = mix(unitRough, 0.96, burnt);
    unitMetal *= 1.0 - burnt * 0.8;
    // Shell strikes: craters with a bright rim.
    vec2 hole = uv / (uLook.x * 0.62) + seed * 7.0;
    vec2 id = floor(hole);
    float pick = fract(sin(dot(id, vec2(12.99, 78.23)) + seed * 40.0) * 43758.5);
    if (pick > mix(0.86, 0.66, worse) && !fabric) {
      vec2 off = fract(vec2(pick * 91.7, pick * 57.3)) * 0.5 - 0.25;
      float r = (length(fract(hole) - 0.5 + off) + (grain.b - 0.5) * 0.07) * (1.0 + fract(pick * 33.0) * 1.4);
      c = mix(c, vec3(0.02), 0.75 * smoothstep(0.3, 0.12, r));
      c = mix(c, vec3(0.2, 0.19, 0.175), 0.7 * (smoothstep(0.145, 0.125, r) - smoothstep(0.11, 0.09, r)));
      c *= 1.0 - 0.95 * smoothstep(0.11, 0.09, r);
    }
    float ember = worse * burnt * smoothstep(0.68, 0.9, s.g) * smoothstep(0.42, 0.75, grain.a * 0.6 + grain.b * 0.4);
    unitGlow += vec3(2.6, 0.5, 0.05) * ember * (0.65 + 0.35 * sin(uTime * 5.0 + s.a * 30.0 + seed * 50.0));
  }
  if (wreck && damage > 0.5) {
    // Burnt out: soot, bare scaled steel and rust, glowing where the fire still sits.
    float scale = smoothstep(0.35, 0.65, grime.r * 0.55 + grain.a * 0.45);
    vec3 ash = mix(vec3(0.018, 0.016, 0.015), vec3(0.085, 0.072, 0.062), scale);
    ash = mix(ash, vec3(0.12, 0.05, 0.022), smoothstep(0.5, 0.72, grain.b * 0.6 + grime.a * 0.4) * 0.75);
    c = mix(ash, c * 0.35, 0.22 * smoothstep(0.45, 0.7, grime.a));
    unitRough = 0.93;
    unitMetal = 0.12;
    float hot = smoothstep(0.74 - heat * 0.14, 0.92 - heat * 0.1, grime.b * 0.8 + grain.a * 0.2);
    unitGlow += vec3(1.5, 0.24, 0.02) * hot * heat * heat * (0.7 + 0.3 * sin(uTime * 6.0 + grime.a * 40.0 + seed * 50.0));
  } else if (wreck) c *= finish == ${FINISH.team} ? 0.3 : 0.72;
#ifdef UNIT_DISSOLVES
  // Fire went over it: smoked paint, rust where the steel came through.
  float sooty = smoothstep(0.3, 0.62, grime.r * 0.6 + grain.a * 0.4);
  c = mix(c * 0.72, mix(vec3(0.03, 0.026, 0.023), vec3(0.105, 0.045, 0.02), smoothstep(0.45, 0.7, grain.b)), sooty * 0.6);
  unitRough = mix(unitRough, 0.9, sooty);
#endif
  if (finish == ${FINISH.glass}) {
    // Coated glass: a dark pane that catches the sky at a slant.
    float slant = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.0);
    c = mix(c, vec3(0.16, 0.21, 0.25), slant * 0.8);
  }
  if (finish == ${FINISH.instrument}) {
    unitGlow = instrument(vDial.xy, int(vDial.z + 0.5), vDial.w, uTime);
    c = vec3(0.004);
    unitRough = 0.3;
    unitMetal = 0.0;
  }
  if (finish == ${FINISH.teamLight} && !wreck) unitGlow += vTeam.rgb * vTeam.a * 5.0;
  if (finish == ${FINISH.heat} && !wreck) unitGlow += vec3(1.6, 0.42, 0.1) * vTeam.a * 0.7 * (0.6 + 0.4 * grime.a);
  c *= mix(0.55, 1.0, lit);
#ifndef UNIT_DISSOLVES
  if (!wreck) {
    // Outlines catch the colour of their side; the marking panels are retroreflective cloth.
    float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), mix(2.6, 4.0, uEdge.y)) * mix(0.14, 1.0, smoothstep(0.02, 0.14, px));
    vec3 side = mix(foe ? mix(vTeam.rgb, vec3(1.0, 0.1, 0.05), 0.5) : vTeam.rgb, foe ? vec3(1.0, 0.07, 0.03) : vTeam.rgb * 0.25, uEdge.y);
    unitGlow += side * rim * uEdge.x;
    if (finish == ${FINISH.team}) unitGlow += vTeam.rgb * mix(0.42, 0.09, uEdge.y);
    unitGlow += (c + 0.03) * uEdge.z;
  }
#endif
}

// Bend the normal by a height in metres, from its slope across the screen.
vec3 bumpUnit(vec3 n, vec3 viewPos, float h, float facing, float metres) {
  vec3 dx = dFdx(viewPos), dy = dFdy(viewPos);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1) * facing;
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2) * metres;
  return normalize(abs(det) * n - g);
}
`;

export interface UnitLook {
  /** Metres across a camouflage blotch. */
  blotch: number;
  /** Metres between panel joints, and how strongly they show (0..1). */
  panel: number;
  panelStrength: number;
  /** Metres up the sides that road dust reaches. */
  dust: number;
}

const BLUR_COLOR = 0x20242a;
const BLUR_OPACITY = 0.12;

export interface UnitMaterials {
  surface: MeshStandardMaterial;
  shadow: MeshDepthMaterial;
  /** The blur of spinning rotors: see-through at any antialiasing. */
  blur: MeshBasicMaterial;
}

export interface UnitShaderInput {
  /** Tiles per metre of this model. */
  scale: number;
  turret: Readonly<Vector3>;
  trunnion: Readonly<Vector3>;
  swayY: number;
  look: UnitLook;
  bones: DataTexture | null;
  /** On foot: iA.zw is how the ground rises ahead and to the right, in metres per metre. */
  foot?: boolean;
  /** Marking light fades the whole thing out instead (debris). */
  dissolves?: boolean;
}

const { tones, shapes } = camoUniforms();

/** Uniforms every unit type shares. */
export interface SharedUniforms {
  noise: DataTexture;
  time: IUniform<number>;
  /** Strength of outlines, 1 = at eye level, and how much light paint gives off by itself. */
  edge: IUniform<Vector3>;
}

/**
 * A soldier's leg is about as wide as one texel of the sun's map and is lost in its soft edge, and the ground asks that map from a little above
 * itself (SUN_EDGE): left alone, he hangs over the shadow of his chest. For the sun his legs are this much thicker
 * all round, in metres, and reach as far into the ground as the map is asked above it.
 */
export const LEG_SHADE = 0.07;
const legsForTheSun = (scale: number) => /* glsl */ `
#ifdef UNIT_FOOT
if (iC.w < 1.5) transformed += vec3(outward.x * ${LEG_SHADE.toFixed(3)}, ${(-SUN_EDGE.lift / scale).toFixed(3)}, outward.z * ${LEG_SHADE.toFixed(3)}) * (1.0 - smoothstep(0.6, 1.0, transformed.y));
#endif`;

export function unitMaterials(shared: SharedUniforms, input: UnitShaderInput): UnitMaterials {
  const uniforms: Record<string, IUniform> = {
    uTurret: { value: input.turret },
    uTrunnion: { value: input.trunnion },
    uSwayY: { value: input.swayY },
    uNoise: { value: shared.noise },
    uTones: { value: tones },
    uShapes: { value: shapes },
    uLook: { value: [input.look.blotch, input.look.panel, input.look.panelStrength, input.look.dust] },
    uTime: shared.time,
    uEdge: shared.edge,
    ...instrumentUniforms,
    uTilesPerMetre: { value: input.scale },
    ...(input.bones ? { uBones: { value: input.bones } } : {}),
  };
  const defines = { ...(input.bones ? { UNIT_BONES: '' } : {}), ...(input.foot ? { UNIT_FOOT: '' } : {}), ...(input.dissolves ? { UNIT_DISSOLVES: '' } : {}) };
  const key = `unit${input.bones ? '-bones' : ''}${input.foot ? '-foot' : ''}${input.dissolves ? '-dissolves' : ''}`;

  const surface = new MeshStandardMaterial();
  surface.defines = { ...surface.defines, ...defines };
  surface.customProgramCacheKey = () => key;
  surface.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${VARYINGS}\n${VERTEX_PARS}`)
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
        vec3 objectNormal = vec3(normal);
        vec3 moved = vec3(position);
        vObj = moved;
        vObjN = objectNormal;
        moveParts(moved, objectNormal);
        vPaint = aColor;
        vDial = aRig;
        vSurf = aSurf;
        vUnit = vec4(aInfo.y, iC.w, iD.y, iD.z);
        vec3 team = vec3(floor(iD.x / 65536.0), mod(floor(iD.x / 256.0), 256.0), mod(iD.x, 256.0)) / 255.0;
        vTeam = vec4(pow(team, vec3(2.2)), iD.w);`,
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = moved;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <normal_pars_fragment>', `#include <normal_pars_fragment>\nuniform float uTilesPerMetre;\n${FRAGMENT_PARS}`)
      .replace('#include <color_fragment>', 'shadeUnit(diffuseColor.rgb);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = unitRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = unitMetal;')
      .replace('#include <normal_fragment_maps>', 'normal = bumpUnit(normal, -vViewPosition, unitHeight, faceDirection, uTilesPerMetre);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += unitGlow;')
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `
        reflectedLight.indirectDiffuse *= unitOpen;
        reflectedLight.indirectSpecular *= unitOpen * unitOpen;
        reflectedLight.directSpecular *= mix(0.3, 1.0, unitOpen);`,
      );
  };

  const shadow = new MeshDepthMaterial();
  shadow.defines = { ...shadow.defines, ...defines, UNIT_SHADOW: '' };
  shadow.customProgramCacheKey = () => `${key}-shadow`;
  shadow.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `vec3 transformed = vec3(position);\nvec3 outward = vec3(normal);\nmoveParts(transformed, outward);\n${legsForTheSun(input.scale)}`);
  };

  const blur = new MeshBasicMaterial({ color: BLUR_COLOR, transparent: true, opacity: BLUR_OPACITY, depthWrite: false, side: DoubleSide });
  blur.defines = { ...blur.defines, ...defines };
  blur.customProgramCacheKey = () => `${key}-blur`;
  blur.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position);\nvec3 unusedNormal = vec3(0.0, 1.0, 0.0);\nmoveParts(transformed, unusedNormal);\n// Aircraft: iB.z is how far the rotors have stopped, and slow blades leave no blur.\ntransformed *= step(iB.z, 0.5);');
  };
  return { surface, shadow, blur };
}
