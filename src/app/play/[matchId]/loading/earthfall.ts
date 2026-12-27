/**
 * The loading screen's picture: falling towards the battlefield from space. One WebGL triangle and a ray per
 * pixel, no scene, so that it is on screen at once. It ends where the match's own descent begins.
 */

import { Vector3 } from 'three';
import { localToGeo, sunAtHour } from '../game3d/globe/place';
import { hourAt } from '../game3d/sky/sun';
import { startHour } from '../game3d/sky/weather';

export interface FallJob {
  readonly canvas: OffscreenCanvas;
  readonly width: number;
  readonly height: number;
  /** Degrees. */
  readonly lon: number;
  readonly lat: number;
  /** Seconds the match has run, and its seed: the same sun shines on it. */
  readonly seconds: number;
  readonly seed: number;
  /** The Earth hangs still at its end position. */
  readonly still: boolean;
  /** The Earth's pictures at a quarter of their width: 115 KB in place of 1.5 MB, for a phone or a slow line that is loading the battlefield as well. */
  readonly small: boolean;
}

const RAD = Math.PI / 180;
/** Distances from the Earth's centre in radii: where the fall starts, and where the match takes over (BattleView.globeZoom). */
const FAR = 8;
const NEAR = 3.05;
/** The fall slows down as it nears its end, which it reaches after a few times this many seconds. */
const FALL_S = 1.2;
/** Degrees the Earth still has to turn at the start. */
const TURN = 65;
const VIEW_ANGLE = 45;
const PICTURES = { day: ['/geo/earth/day-4k.webp', 2048], clouds: ['/geo/earth/clouds.webp', 1024], night: ['/geo/earth/night.webp', 1024] } as const;
const SMALL_PICTURES = { day: ['/geo/earth/day-1k.webp', 1024], clouds: ['/geo/earth/clouds-1k.webp', 1024], night: ['/geo/earth/night-1k.webp', 1024] } as const;
const FADE_S = 0.5;

const VERTEX = `#version 300 es
in vec2 p;
out vec2 at;
void main() { at = p; gl_Position = vec4( p, 0.0, 1.0 ); }`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 at;
out vec4 color;
uniform vec2 span;      // half the picture's width and height, one unit in front of the eye
uniform float dist;     // from the Earth's centre, in radii
uniform mat3 toGeo;     // east, up, south under the eye to the geographic frame
uniform vec3 sun;       // geographic
uniform vec3 goal;      // geographic direction of the battlefield
uniform float time;
uniform float loaded;
uniform float pixel;
uniform sampler2D day, night, clouds;
const float PI = 3.14159265;
float hash( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yzx + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
vec3 look( sampler2D map, vec3 g, float drift ) {
  vec2 uv = vec2( atan( -g.z, g.x ) / ( 2.0 * PI ) + 0.5 + drift, 0.5 - asin( clamp( g.y, -1.0, 1.0 ) ) / PI );
  vec2 dx = dFdx( uv ), dy = dFdy( uv );
  dx.x -= floor( dx.x + 0.5 );
  dy.x -= floor( dy.x + 0.5 );
  return textureGrad( map, uv, dx, dy ).rgb;
}
vec3 sky( vec3 ray ) {
  vec3 cell = ray * 170.0, id = floor( cell );
  float seed = hash( id );
  float star = seed > 0.988 ? smoothstep( 0.30, 0.0, length( fract( cell ) - 0.5 ) ) * pow( ( seed - 0.988 ) / 0.012, 4.0 ) : 0.0;
  return star * mix( vec3( 1.0, 0.82, 0.66 ), vec3( 0.7, 0.82, 1.0 ), hash( id + 7.0 ) ) * 1.3;
}
void main() {
  vec3 ray = normalize( vec3( at * span, -1.0 ) );
  float b = dist * ray.z;                    // eye at ( 0, 0, dist )
  float miss = dist * dist - b * b;          // squared distance of the ray from the centre
  vec3 c = sky( toGeo * vec3( ray.x, ray.z, -ray.y ) );
  float reach = sqrt( max( miss, 0.0 ) );
  vec3 sunHere = transpose( toGeo ) * sun;
  sunHere = vec3( sunHere.x, -sunHere.z, sunHere.y ); // to the picture's axes: right, up, towards the eye
  float edge = smoothstep( 0.0, 1.0, ( 1.0 - reach ) / max( fwidth( reach ), 1e-5 ) );
  if ( edge > 0.0 ) {
    vec3 n = normalize( vec3( ray.xy * ( -b - sqrt( max( 1.0 - miss, 0.0 ) ) ), dist + ray.z * ( -b - sqrt( max( 1.0 - miss, 0.0 ) ) ) ) );
    vec3 g = toGeo * vec3( n.x, n.z, -n.y );
    float high = dot( n, sunHere );
    float lit = max( high, 0.0 );
    vec3 light = mix( vec3( 1.0, 0.50, 0.24 ), vec3( 1.0, 0.96, 0.90 ), smoothstep( 0.0, 0.32, high ) );
    vec3 ground = pow( look( day, g, 0.0 ), vec3( 2.2 ) );
    float water = smoothstep( 0.0, 0.03, ground.b - ground.r );
    vec3 up = n, half_ = normalize( sunHere - ray );
    vec3 surface = pow( ground, vec3( 0.95 ) ) * mix( 1.35, 1.0, water ) + water * vec3( 0.002, 0.010, 0.022 );
    vec3 earth = surface * ( light * lit * 2.3 + vec3( 0.05, 0.07, 0.11 ) * smoothstep( -0.25, 0.15, high ) );
    earth += water * light * lit * ( 0.55 * pow( max( dot( up, half_ ), 0.0 ), 120.0 ) + 0.10 * pow( max( dot( up, half_ ), 0.0 ), 14.0 ) );
    float cloud = smoothstep( 0.06, 0.80, look( clouds, g, time * 0.0004 ).r );
    vec3 aside = normalize( sun - g * dot( sun, g ) + 1e-4 ) * 0.008;
    float shade = smoothstep( 0.06, 0.80, look( clouds, normalize( g + aside ), time * 0.0004 ).r );
    earth *= 1.0 - 0.5 * shade * smoothstep( 0.0, 0.2, high );
    earth = mix( earth, light * ( lit * 1.25 + 0.008 ), cloud * 0.9 );
    vec3 lamps = pow( look( night, g, 0.0 ), vec3( 2.2 ) );
    earth += smoothstep( 0.05, -0.14, high ) * ( 1.0 - 0.7 * cloud ) * ( lamps * vec3( 1.6, 1.1, 0.6 ) * 1.6 + surface * vec3( 0.02, 0.03, 0.06 ) );
    // Air: thicker towards the rim, blue by day and copper along the edge of night.
    float rim = pow( 1.0 - max( dot( n, -ray ), 0.0 ), 3.2 );
    vec3 air = mix( vec3( 0.42, 0.22, 0.14 ), vec3( 0.20, 0.46, 1.0 ), smoothstep( -0.05, 0.28, high ) ) * smoothstep( -0.16, 0.25, high );
    earth = mix( earth, air * 0.85, rim * 0.75 ) + air * 0.035;
    // The battlefield: a mark, and rings running out from it.
    float off = acos( clamp( dot( g, goal ), -1.0, 1.0 ) ), line = pixel * dist * 1.3;
    float wave = fract( time * 0.45 );
    float ring = smoothstep( line * 1.6, 0.0, abs( off - wave * 0.17 ) ) * ( 1.0 - wave ) * ( 1.0 - wave );
    float mark = smoothstep( line * 1.3, 0.0, abs( off - 0.030 ) ) + smoothstep( line * 1.5, line * 0.5, off - 0.007 );
    earth += vec3( 1.0, 0.42, 0.16 ) * ( ring * 0.9 + mark );
    c = mix( c, earth, edge * loaded );
  }
  // The air beyond the edge of the disc.
  float over = max( reach - 1.0, 0.0 );
  if ( b < 0.0 ) {
    vec3 n = normalize( vec3( ray.xy, 1e-3 ) );
    float day_ = smoothstep( -0.35, 0.45, dot( n, sunHere ) );
    c += ( 1.0 - edge ) * loaded * vec3( 0.16, 0.40, 1.0 ) * day_ * ( exp( -over * 70.0 ) * 0.9 + exp( -over * 15.0 ) * 0.10 );
  }
  c = c * ( 1.0 + c * 0.12 ) / ( 1.0 + c * 0.62 );
  c = pow( max( c, 0.0 ), vec3( 1.0 / 2.2 ) );
  color = vec4( c + ( hash( vec3( gl_FragCoord.xy, 1.0 ) ) - 0.5 ) / 255.0, 1.0 );
}`;

/** Starts the fall; the function it returns ends it and frees the graphics card. */
export async function fall({ canvas, width, height, lon, lat, seconds, seed, still, small }: FallJob): Promise<() => void> {
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('no WebGL2 for the loading screen');
  const program = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  // Asking for the result before it is there would hold up the graphics card for the page as well.
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  while (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 8));
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`loading screen: ${gl.getProgramInfoLog(program)}`);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(gl.getAttribLocation(program, 'p'));
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0);
  gl.viewport(0, 0, width, height);
  const u = (name: string) => gl.getUniformLocation(program, name);
  const [dist, toGeo, time, loaded] = ['dist', 'toGeo', 'time', 'loaded'].map(u);
  const half = Math.tan((VIEW_ANGLE / 2) * RAD);
  gl.uniform2f(u('span'), (half * width) / height, half);
  gl.uniform1f(u('pixel'), (2 * half) / height);
  const place = localToGeo(lon * RAD, lat * RAD);
  const sun = sunAtHour(hourAt(seconds, startHour(seed)), new Vector3()).normalize().applyMatrix3(place);
  gl.uniform3f(u('sun'), sun.x, sun.y, sun.z);
  const goal = new Vector3(0, 1, 0).applyMatrix3(place);
  gl.uniform3f(u('goal'), goal.x, goal.y, goal.z);

  let over = false;
  let readyMs = 0;
  void Promise.all(
    Object.entries(small ? SMALL_PICTURES : PICTURES).map(async ([name, [url, size]], unit) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      const picture = await createImageBitmap(await response.blob(), { resizeWidth: size, resizeQuality: 'high', colorSpaceConversion: 'none' });
      if (!over) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, picture);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.uniform1i(u(name), unit);
      }
      picture.close();
    }),
  )
    // Without its pictures the Earth stays dark: the stars and the words are left.
    .then(() => (readyMs = performance.now()), console.error);

  let frame = 0;
  const draw = () => {
    if (over) return;
    frame = requestAnimationFrame(draw);
    const now = performance.now();
    const age = readyMs ? (now - readyMs) / 1000 : 0;
    const left = still ? 0 : Math.exp(-age / FALL_S);
    gl.uniform1f(dist, NEAR + (FAR - NEAR) * left);
    gl.uniformMatrix3fv(toGeo, false, localToGeo((lon - TURN * left) * RAD, lat * RAD * (1 - 0.6 * left)).elements);
    gl.uniform1f(time, still ? 0.4 : now / 1000);
    gl.uniform1f(loaded, still ? Math.min(1, age * 1e3) : Math.min(1, age / FADE_S));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  draw();
  return () => {
    over = true;
    cancelAnimationFrame(frame);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
}
