/**
 * The instruments in a cab, cockpit or bridge. They show the unit the player sits in, and only what the player may
 * see: the radar's marks are the units of the frame, which the fog has already been taken out of. One set of values
 * serves every material, because one unit at a time is looked out of.
 */

import { MathUtils, Vector4, type IUniform } from 'three';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import { TICK_RATE_HZ } from '@/shared/types';
import type { Frame } from '../contract';
import { INSTRUMENT } from './kit';
import type { UnitRig } from './rig';

/** Tiles from the middle of the radar to its rim, and how many marks it can show. */
const RADAR_TILES = 10;
const MARKS = 16;
/** Tiles above the ground at which the altimeter reaches its end. */
const TOP_ALTITUDE = 3;
/** Radians per second of turning that put the steering hard over. */
const HARD_OVER = 1.5;

const values = new Vector4();
const attitude = new Vector4();
const marks = Array.from({ length: MARKS }, () => new Vector4());
const helm: IUniform<number> = { value: 0 };

export const instrumentUniforms: Record<string, IUniform> = { uCab: { value: values }, uAttitude: { value: attitude }, uMarks: { value: marks }, uHelm: helm };

const { clamp, damp } = MathUtils;

/** Read the instruments of the unit the camera looks out of. */
export function readInstruments(frame: Frame, e: Entity, rig: UnitRig, ground: number, turnsWithTurret: boolean): void {
  const def = frame.sim.getUnitDef(e);
  const { pose } = rig;
  const top = ((def?.speed ?? 20) * TICK_RATE_HZ) / SUBTILES_PER_TILE;
  const ready = def?.weapon ? 1 - clamp(e.cooldown / Math.max(1, def.weapon.cooldownTicks), 0, 1) : 1;
  values.x = damp(values.x, clamp(Math.abs(rig.speed) / top, 0, 1), 6, frame.dt);
  values.y = ready;
  values.z = damp(values.z, clamp(e.hp / Math.max(1, e.maxHp), 0, 1), 5, frame.dt);
  values.w = damp(values.w, e.cargoCapacity > 0 ? clamp(e.cargo / e.cargoCapacity, 0, 1) : 0, 5, frame.dt);
  const yaw = pose.yaw + (turnsWithTurret ? pose.turretYaw : 0);
  attitude.set(yaw + Math.PI / 2, pose.pitch + rig.swayPitch, pose.roll + rig.swayRoll, clamp((pose.y - ground) / TOP_ALTITUDE, 0, 1));
  helm.value = damp(helm.value, clamp(rig.turning / HARD_OVER, -1, 1), 7, frame.dt);

  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  let n = 0;
  for (let i = 0; i < frame.units.length && n < MARKS; i++) {
    const u = frame.units[i];
    if (u.id === e.id) continue;
    const [dx, dz] = [u.x / SUBTILES_PER_TILE - pose.x, u.y / SUBTILES_PER_TILE - pose.z];
    if (dx * dx + dz * dz > RADAR_TILES * RADAR_TILES) continue;
    marks[n++].set((dz * c - dx * s) / RADAR_TILES, (dx * c + dz * s) / RADAR_TILES, frame.relationOf(u.ownerId) === 'enemy' ? 2 : 1, 0);
  }
  while (n < MARKS) marks[n++].z = 0;
}

/** `instrument(place on the face -1..1, which, width by height, seconds)` gives the light of one point of a face. */
export const INSTRUMENT_GLSL = /* glsl */ `
/** Speed, gun ready, hull, load: 0..1. */
uniform vec4 uCab;
/** Heading (0 = north), pitch and roll in radians, height 0..1. */
uniform vec4 uAttitude;
/** Right, ahead (1 = rim of the radar), 1 friend or 2 foe. */
uniform vec4 uMarks[${MARKS}];

float ink(float d, float w) {
  float s = max(fwidth(d), 0.0001);
  return 1.0 - smoothstep(w - s * 0.5, w + s, d);
}
vec2 swing(vec2 p, float a) {
  float s = sin(a), k = cos(a);
  return vec2(p.x * k - p.y * s, p.x * s + p.y * k);
}

vec3 dialFace(vec2 p, int kind) {
  const vec3 CHALK = vec3(0.62, 0.6, 0.5);
  float r = length(p), rim = ink(abs(r - 0.95), 0.03);
  if (r > 0.98) return vec3(0.012);
  vec3 c = vec3(0.022, 0.024, 0.024) + CHALK * rim * 0.3;
  float a = atan(p.x, p.y);
  if (kind == ${INSTRUMENT.compass}) {
    float card = a + uAttitude.x;
    float step12 = abs(fract(card / 0.5236 + 0.5) - 0.5) * 0.5236 * r;
    float step4 = abs(fract(card / 1.5708 + 0.5) - 0.5) * 1.5708 * r;
    c += CHALK * ink(step12, 0.02) * step(0.7, r) * step(r, 0.88);
    c += CHALK * ink(step4, 0.035) * step(0.56, r) * step(r, 0.88);
    vec2 q = swing(p, uAttitude.x);
    float arrow = max(abs(q.x) * 4.0 + (q.y - 0.55), -q.y - 0.3);
    c = mix(c, vec3(0.9, 0.13, 0.05), ink(arrow, 0.0));
    return mix(c, vec3(0.95, 0.62, 0.12), ink(abs(p.x), 0.02) * step(0.5, p.y));
  }
  float v = kind == ${INSTRUMENT.speed} ? uCab.x : kind == ${INSTRUMENT.ready} ? uCab.y : kind == ${INSTRUMENT.hull} ? uCab.z : kind == ${INSTRUMENT.load} ? uCab.w : uAttitude.w;
  float t = (a / 2.3562 + 1.0) * 0.5;
  float inside = step(-0.01, t) * step(t, 1.01);
  float major = abs(fract(t * 5.0 + 0.5) - 0.5) / 5.0 * 4.7124 * r;
  float minor = abs(fract(t * 25.0 + 0.5) - 0.5) / 25.0 * 4.7124 * r;
  c += CHALK * inside * max(ink(major, 0.026) * step(0.62, r), ink(minor, 0.012) * step(0.76, r) * 0.8) * step(r, 0.87);
  bool low = kind == ${INSTRUMENT.hull};
  float bad = low ? step(t, 0.25) : kind == ${INSTRUMENT.speed} ? step(0.88, t) : 0.0;
  c += vec3(0.75, 0.07, 0.03) * bad * inside * ink(abs(r - 0.91), 0.035);
  if (kind == ${INSTRUMENT.ready}) c += (v > 0.99 ? vec3(0.1, 0.85, 0.25) : vec3(0.8, 0.35, 0.04)) * ink(length(p + vec2(0.0, 0.5)), 0.12);
  vec2 q = swing(p, (v * 2.0 - 1.0) * 2.3562);
  float needle = max(abs(q.x) - 0.045 * (1.0 - q.y), max(-q.y - 0.2, q.y - 0.8));
  c = mix(c, vec3(1.0, 0.42, 0.08), ink(needle, 0.0));
  return mix(c, vec3(0.05), ink(r, 0.12));
}

vec3 screenFace(vec2 p, int kind, float wide, float time) {
  vec2 q = vec2(p.x * wide, p.y);
  float px = max(fwidth(q.y), 0.0001);
  vec3 c = vec3(0.004, 0.02, 0.014);
  if (kind == ${INSTRUMENT.horizon}) {
    vec2 h = swing(q, -uAttitude.z);
    float up = h.y + uAttitude.y * 2.2;
    c = mix(vec3(0.16, 0.085, 0.035), vec3(0.05, 0.17, 0.36), smoothstep(-px, px, up));
    c += vec3(0.7) * ink(abs(up), 0.014);
    float rung = abs(fract(up / 0.3 + 0.5) - 0.5) * 0.3;
    c += vec3(0.5) * ink(rung, 0.01) * step(abs(h.x), 0.24) * step(0.1, abs(up));
    float wings = min(max(abs(q.y), 0.22 - abs(q.x)), length(q));
    c = mix(c, vec3(1.0, 0.65, 0.05), ink(wings, 0.03) * step(abs(q.x), 0.6));
    // Speed on the left, height on the right.
    c = mix(c, vec3(0.1, 0.8, 0.35), step(abs(p.x + 0.93), 0.05) * step((p.y + 1.0) * 0.5, uCab.x));
    return mix(c, vec3(0.1, 0.8, 0.35), step(abs(p.x - 0.93), 0.05) * step((p.y + 1.0) * 0.5, uAttitude.w));
  }
  const vec3 GREEN = vec3(0.09, 0.62, 0.26);
  if (kind == ${INSTRUMENT.radar}) {
    vec2 s = q * 1.06;
    float r = length(s), a = atan(s.x, s.y);
    float on = step(r, 1.02);
    c += GREEN * 0.4 * on * (ink(abs(r - 1.0), 0.012) + ink(abs(r - 0.66), 0.006) + ink(abs(r - 0.33), 0.006));
    c += GREEN * 0.22 * on * ink(min(abs(s.x), abs(s.y)), 0.005);
    float behind = fract((time * 2.2 - a) / 6.28318);
    c += GREEN * on * 0.45 * exp(-behind * 7.0);
    for (int i = 0; i < ${MARKS}; i++) {
      if (uMarks[i].z < 0.5) break;
      vec2 d = s - uMarks[i].xy;
      if (uMarks[i].z > 1.5) c = mix(c, vec3(1.0, 0.16, 0.06), ink(abs(d.x) + abs(d.y), 0.075));
      else c = mix(c, vec3(0.25, 0.75, 1.0), ink(length(d), 0.045));
    }
    c = mix(c, vec3(0.8, 0.95, 0.85), ink(max(abs(s.x) * 1.8 + s.y - 0.07, -s.y - 0.05), 0.0));
    return c;
  }
  // Status: bars for hull, gun and speed, with a key block before each.
  for (int i = 0; i < 3; i++) {
    float y = 0.55 - float(i) * 0.55, v = i == 0 ? uCab.z : i == 1 ? uCab.y : uCab.x;
    float row = step(abs(p.y - y), 0.15);
    vec3 tone = i == 0 ? (v > 0.6 ? GREEN : v > 0.3 ? vec3(0.9, 0.5, 0.05) : vec3(1.0, 0.12, 0.05)) : i == 1 ? (v > 0.99 ? GREEN : vec3(0.9, 0.5, 0.05)) : vec3(0.12, 0.45, 0.75);
    float t = (p.x + 0.62) / 1.5;
    float cell = step(0.12, fract(t * 16.0));
    c += row * step(0.0, t) * step(t, 1.0) * cell * tone * (t < v ? 1.0 : 0.09);
    c += row * step(abs(p.x + 0.8), 0.09) * tone * 0.8;
  }
  return c;
}

vec3 instrument(vec2 p, int kind, float wide, float time) {
  if (kind < ${INSTRUMENT.radar}) return dialFace(p, kind) * 0.8;
  vec3 c = screenFace(p, kind, wide, time);
  float edge = max(abs(p.x), abs(p.y));
  return c * (1.0 - smoothstep(0.965, 0.985, edge)) * 0.95;
}
`;
