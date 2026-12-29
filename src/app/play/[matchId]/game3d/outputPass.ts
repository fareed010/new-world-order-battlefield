/**
 * The last pass: tone mapping, and the way up from a picture drawn at less than the canvas's own resolution. Edges stay
 * crisp and smooth (Catmull-Rom over sixteen pixels, held to what the nearest four show, so nothing rings), where the
 * browser's own stretching would show the stairs of every pixel. Slanting edges are smoothed as well: at the lowest
 * resolution the scene itself is drawn with one sample a pixel. Fine detail is brought out a little and the corners darken
 * as in a real lens.
 */

import { Vector2 } from 'three';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const PLAIN = 'gl_FragColor = texture2D( tDiffuse, vUv );';

const SHARP = /* glsl */ `
uniform vec2 drawn; // size of the picture in pixels
uniform float enlarged;
// Bright light weighs less, or one spark would light the whole neighbourhood.
vec3 held( vec2 uv ) { vec3 c = max( texture2D( tDiffuse, uv ).rgb, 0.0 ); return c / ( 1.0 + max( c.r, max( c.g, c.b ) ) ); }
float grey( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
const float EDGE = 0.12; // smallest step that counts as an edge, as a share of its bright side
const float REACH = 3.0; // pixels of the picture it is drawn out over
const float SOFTEN = 0.75;
vec3 larger( vec2 uv ) {
  vec2 at = uv * drawn, middle = floor( at - 0.5 ) + 0.5, f = at - middle;
  vec2 w0 = f * ( -0.5 + f * ( 1.0 - 0.5 * f ) );
  vec2 w1 = 1.0 + f * f * ( -2.5 + 1.5 * f );
  vec2 w2 = f * ( 0.5 + f * ( 2.0 - 1.5 * f ) );
  vec2 w3 = f * f * ( -0.5 + 0.5 * f );
  vec2 w12 = w1 + w2;
  vec2 a = ( middle - 1.0 ) / drawn, b = ( middle + w2 / w12 ) / drawn, c = ( middle + 2.0 ) / drawn;
  vec3 sum = held( vec2( b.x, a.y ) ) * w12.x * w0.y + held( vec2( a.x, b.y ) ) * w0.x * w12.y + held( b ) * w12.x * w12.y
    + held( vec2( c.x, b.y ) ) * w3.x * w12.y + held( vec2( b.x, c.y ) ) * w12.x * w3.y;
  sum /= w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  vec3 p = held( middle / drawn ), q = held( ( middle + vec2( 1.0, 0.0 ) ) / drawn ), r = held( ( middle + vec2( 0.0, 1.0 ) ) / drawn ), s = held( ( middle + 1.0 ) / drawn );
  vec3 low = min( min( p, q ), min( r, s ) ), high = max( max( p, q ), max( r, s ) );
  sum = clamp( sum, low, high );
  // Where light meets dark the picture is drawn out along the edge, so that a slanting one is a line and not a stair.
  float rise = grey( high - low );
  if ( rise > EDGE * grey( high ) + 0.01 ) {
    vec4 g = sqrt( vec4( grey( p ), grey( q ), grey( r ), grey( s ) ) );
    vec2 way = vec2( g.z + g.w - g.x - g.y, g.x + g.z - g.y - g.w );
    way = clamp( way / ( min( abs( way.x ), abs( way.y ) ) + 0.02 ), -REACH, REACH ) / drawn;
    vec3 along = ( held( uv - way * 0.17 ) + held( uv + way * 0.17 ) + held( uv - way * 0.5 ) + held( uv + way * 0.5 ) ) * 0.25;
    sum = mix( sum, along, SOFTEN );
  }
  return sum;
}
const float CRISP = 0.42; // how much finer detail is brought out
const float SLACK = 0.12; // and how far past its neighbours a pixel may go for it
const float CORNER = 0.16; // light lost in the corners of the picture
const float GRAIN = 0.022; // as film has; it also breaks up the bands of a smooth sky
vec3 finished( vec2 uv ) {
  vec3 c = enlarged > 0.5 ? larger( uv ) : held( uv );
  vec2 px = 1.0 / drawn;
  vec3 a = held( uv + vec2( px.x, 0.0 ) ), b = held( uv - vec2( px.x, 0.0 ) ), d = held( uv + vec2( 0.0, px.y ) ), e = held( uv - vec2( 0.0, px.y ) );
  vec3 low = min( c, min( min( a, b ), min( d, e ) ) ), high = max( c, max( max( a, b ), max( d, e ) ) );
  // Hard edges have all they need: there it would draw a rim.
  float edge = smoothstep( 0.1, 0.5, grey( high - low ) / max( grey( high ), 0.02 ) );
  c = clamp( c + ( c - ( a + b + d + e ) * 0.25 ) * CRISP * ( 1.0 - 0.7 * edge ), low * ( 1.0 - SLACK ), high * ( 1.0 + SLACK ) );
  c = min( c, vec3( 0.999 ) );
  c /= 1.0 - max( c.r, max( c.g, c.b ) );
  vec2 m = uv - 0.5;
  float noise = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) - 0.5;
  return c * ( 1.0 - CORNER * smoothstep( 0.12, 0.5, dot( m, m ) ) ) * ( 1.0 + noise * GRAIN );
}`;

export class SharpOutputPass extends OutputPass {
  private readonly drawn = new Vector2(1, 1);
  private readonly enlarged = { value: 0 };

  constructor() {
    super();
    const { material } = this;
    if (!material.fragmentShader.includes(PLAIN)) throw new Error("three's output shader no longer reads its picture where it did");
    material.fragmentShader = material.fragmentShader
      .replace('varying vec2 vUv;', () => `varying vec2 vUv;\n${SHARP}`)
      .replace(PLAIN, () => 'gl_FragColor = vec4( finished( vUv ), 1.0 );');
    // As three sets them for World3D's renderer at the first draw. Known from the start, its program is ready by then (warmup.ts).
    material.defines = { SRGB_TRANSFER: '', AGX_TONE_MAPPING: '' };
    material.uniforms.drawn = { value: this.drawn };
    material.uniforms.enlarged = this.enlarged;
  }

  /** `scale` = canvas pixels per pixel of the picture. */
  enlarge(scale: number): void {
    this.enlarged.value = scale > 1.01 ? 1 : 0;
  }

  /** Size of the picture this pass receives. */
  override setSize(width: number, height: number): void {
    this.drawn.set(width, height);
  }
}
