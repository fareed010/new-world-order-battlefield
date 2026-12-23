/** A window as GLSL, for any surface shader that draws openings on flat walls. Pure strings: every module may use it. */

/**
 * Needs `hash12(vec2)`. The ray is followed into the wall to the sides of the opening, the frame, and the room behind the
 * panes with whatever hangs in front of it. Lengths in tiles.
 */
export const GLAZING_GLSL = /* glsl */ `
struct Glazing {
  vec3 color;
  vec3 glow;  // light of the room, when somebody is in
  float pane; // 1 on glass
  float rough;
};
// p = place from the middle of the opening, reach = half its size, ray = the way of the eye along the wall, up and into it (z > 0),
// own = random value of this window, soft = half a pixel, deep = how far the frame stands back.
Glazing glazing(vec2 p, vec2 reach, vec3 ray, float own, float soft, float deep, vec3 wood, vec3 reveal, bool broken) {
  Glazing g = Glazing(reveal, vec3(0.0), 0.0, 0.9);
  vec2 size = reach * 2.0;
  vec2 q = p + reach + ray.xy / ray.z * deep;
  vec2 past = max(-q, q - size);
  if (max(past.x, past.y) > 0.0) {
    bool upright = past.x / max(abs(ray.x), 1e-4) > past.y / max(abs(ray.y), 1e-4);
    g.color *= upright ? 0.62 : ray.y > 0.0 ? 0.3 : 0.95;
    return g;
  }
  float use = fract(own * 17.31);
  vec2 rim = min(q, size - q);
  // Two casements with a light above, a sash, or small panes.
  float kind = fract(own * 3.7);
  float mid = abs(q.x - reach.x);
  float frame = 1.0 - smoothstep(0.0065 - soft, 0.0065 + soft, min(rim.x, rim.y));
  frame = max(frame, 1.0 - smoothstep(0.0038 - soft, 0.0038 + soft, mid));
  frame = max(frame, 1.0 - smoothstep(0.0028 - soft, 0.0028 + soft, abs(q.y - size.y * 0.66)));
  if (kind > 0.5) frame = max(frame, 1.0 - smoothstep(0.002 - soft, 0.002 + soft, abs(q.y - size.y * 0.33)));

  vec3 low = vec3(-0.07, -0.09, 0.0);
  vec3 high = vec3(size + vec2(0.07, 0.05), 0.3);
  vec3 way = ray + vec3(0.00001);
  vec3 far = (mix(low, high, step(0.0, way)) - vec3(q, 0.0)) / way;
  float run = min(far.x, min(far.y, far.z));
  vec3 at = vec3(q, 0.0) + way * run;
  vec3 room = mix(vec3(0.42, 0.36, 0.26), vec3(0.27, 0.33, 0.3), step(0.6, fract(own * 5.7)));
  if (run == far.y) room = way.y > 0.0 ? vec3(0.55) : vec3(0.15, 0.09, 0.05);
  else if (run == far.z) {
    // A dresser, and a picture above it.
    float cell = floor((at.x + own) * 16.0);
    if (at.y < low.y + 0.07 + 0.09 * hash12(vec2(cell, own * 40.0))) room *= 0.2 + 0.4 * hash12(vec2(cell, own * 71.0));
    else if (abs(at.x - size.x * fract(own * 7.0)) < 0.016 && abs(at.y - size.y * 0.7) < 0.013) room *= 0.4;
  }
  g.glow = room * (0.5 + 0.7 * smoothstep(low.y, high.y, at.y));
  room *= 0.05 + 0.62 * exp(-at.z * 9.0);
  // Curtains, net or a roller blind.
  float hung = 0.0;
  vec3 cloth = vec3(0.0);
  float fold = 0.72 + 0.28 * sin(q.x * 620.0 + sin(q.y * 40.0)) * (1.0 - clamp(soft * 420.0, 0.0, 1.0));
  if (use < 0.5) {
    float open = reach.x * (0.42 + 0.4 * fract(use * 41.0)) + 0.004 * sin(q.y * 70.0) - 0.012 * smoothstep(size.y * 0.55, 0.0, q.y);
    hung = smoothstep(open - soft, open + soft, mid);
    cloth = (fract(own * 9.1) < 0.4 ? vec3(0.5, 0.46, 0.38) : fract(own * 9.1) < 0.7 ? vec3(0.34, 0.12, 0.08) : vec3(0.14, 0.21, 0.24)) * fold;
  } else if (use < 0.66) {
    hung = 0.75 * smoothstep(-soft, soft, size.y * 0.62 - q.y);
    cloth = vec3(0.58, 0.57, 0.52) * fold;
  } else if (use < 0.8) {
    hung = smoothstep(-soft, soft, q.y - size.y * (0.25 + 0.5 * fract(use * 29.0)));
    cloth = vec3(0.46, 0.41, 0.3);
  }
  if (broken) hung *= step(0.5, fract(own * 23.0));
  room = mix(room, cloth * 0.55, hung);
  g.glow = mix(g.glow, cloth * 1.1, hung);
  // Dust in the corners of the panes.
  float dust = smoothstep(0.022, 0.0, min(min(rim.x, rim.y), min(mid, abs(q.y - size.y * 0.66)) + 0.006));
  room = mix(room, vec3(0.2, 0.18, 0.15), dust * 0.35);
  g.pane = 1.0 - frame;
  if (broken) {
    // Blown out, but for the shards still in the frame.
    float shard = smoothstep(0.62, 0.55, hash12(floor(q * 130.0 + own * 50.0)) * 0.35 + min(rim.x, rim.y) * 22.0 + 0.25 * sin(q.x * 210.0 + own * 30.0) * sin(q.y * 170.0));
    g.pane *= shard;
    room *= mix(0.3, 1.0, shard);
    g.glow = vec3(0.0);
  }
  g.color = mix(room, wood * (0.7 + 0.3 * smoothstep(0.0, 0.004, min(rim.x, rim.y))), frame);
  // The head of the opening throws its shadow on what stands back.
  g.color *= mix(0.4, 1.0, smoothstep(0.0, 0.026, size.y - q.y));
  g.rough = mix(broken ? 0.95 : 0.6, 0.07 + 0.2 * dust, g.pane);
  return g;
}
`;
