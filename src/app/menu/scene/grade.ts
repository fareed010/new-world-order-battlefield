/** The look of a film poster over the battle's own light: deeper shadows, one cool and one warm end, and darkness where the menu stands. */

import { Color, ShaderMaterial, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { shapeFor } from './poster';

export interface Look {
  /** Brightness of the whole picture; 1 = as in a battle. */
  exposure: number;
  /** Above 1, light and dark move apart. */
  contrast: number;
  saturation: number;
  /** Tints of the dark and of the bright parts. */
  shadows: string;
  lights: string;
}

const FRAGMENT = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float exposure, contrast, saturation, tall;
uniform vec3 shadows, lights;
varying vec2 vUv;
void main() {
  vec3 c = max( texture2D( tDiffuse, vUv ).rgb, 0.0 ) * exposure;
  float y = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  float bright = smoothstep( 0.03, 0.75, y );
  c *= pow( max( y, 1e-4 ) / 0.18, contrast - 1.0 );
  c = max( mix( vec3( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ), c, saturation ), 0.0 );
  c *= mix( shadows, lights, bright );
  // The menu: the left on a wide screen, the lower part on a tall one.
  float open = mix( smoothstep( 0.14, 0.58, vUv.x ), smoothstep( 0.2, 0.64, vUv.y ), tall );
  // Bright sky and snow sink further than the dark ground, which keeps its shapes.
  float lum = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  float shade = mix( 0.2, 1.0, open ) / ( 1.0 + lum * 2.6 * ( 1.0 - open ) );
  vec2 q = ( vUv - 0.5 ) * vec2( 1.0, 0.92 );
  float corners = 1.0 - 0.9 * smoothstep( 0.3, 0.95, length( q ) );
  c *= shade * corners;
  gl_FragColor = vec4( c, 1.0 );
}`;

/** Mean 1, so a tint does not change how bright things are. */
function tint(css: string): Color {
  const c = new Color(css);
  return c.multiplyScalar(3 / (c.r + c.g + c.b));
}

export class GradePass extends Pass {
  private readonly quad: FullScreenQuad;
  private readonly material: ShaderMaterial;

  constructor(look: Look) {
    super();
    this.material = new ShaderMaterial({
      name: 'MenuGrade',
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        exposure: { value: look.exposure },
        contrast: { value: look.contrast },
        saturation: { value: look.saturation },
        shadows: { value: tint(look.shadows) },
        lights: { value: tint(look.lights) },
        tall: { value: 0 },
      },
      vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
      fragmentShader: FRAGMENT,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  override setSize(width: number, height: number): void {
    this.material.uniforms.tall.value = shapeFor(width / Math.max(1, height)) === 'tall' ? 1 : 0;
  }

  override render(renderer: WebGLRenderer, write: WebGLRenderTarget, read: WebGLRenderTarget): void {
    this.material.uniforms.tDiffuse.value = read.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : write);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.material.dispose();
    this.quad.dispose();
  }
}
