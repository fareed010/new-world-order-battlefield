/**
 * The last pass: tone mapping, and the way up from a picture drawn at less than the canvas's own resolution. Edges stay
 * crisp and smooth (Catmull-Rom over sixteen pixels, held to what the nearest four show, so nothing rings), where the
 * browser's own stretching would show the stairs of every pixel.
 */

import { Vector2 } from 'three';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const PLAIN = 'gl_FragColor = texture2D( tDiffuse, vUv );';

const SHARP = /* glsl */ `
uniform vec2 drawn; // size of the picture in pixels
uniform float enlarged;
// Bright light weighs less, or one spark would light the whole neighbourhood.
vec3 held( vec2 uv ) { vec3 c = max( texture2D( tDiffuse, uv ).rgb, 0.0 ); return c / ( 1.0 + max( c.r, max( c.g, c.b ) ) ); }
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
  sum = clamp( sum, min( min( p, q ), min( r, s ) ), max( max( p, q ), max( r, s ) ) );
  return sum / max( 1.0 - max( sum.r, max( sum.g, sum.b ) ), 1e-3 );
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
      .replace(PLAIN, () => 'gl_FragColor = enlarged > 0.5 ? vec4( larger( vUv ), 1.0 ) : texture2D( tDiffuse, vUv );');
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
