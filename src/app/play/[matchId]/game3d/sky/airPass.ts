/**
 * Post pass over the finished scene: drifting cloud shadows, haze that gathers in low ground and glows towards the
 * sun, wet and snowed-on ground, the light of lamps in the dark, and at high quality ambient occlusion.
 */

import {
  Color,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  NoBlending,
  RedFormat,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { LAMP_SLOTS, type Lamps } from './lamps';
import { STORM } from './weather';

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

const VIEW_POSITION = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDepth;
uniform mat4 unproject;
vec3 viewAt( vec2 uv ) {
  // Of the very pixel whose depth is read: at half the size a point lies on the corner of four, and the row it fell to by
  // rounding would lift or sink it, in bands over all that is flat.
  ivec2 full = textureSize( tDepth, 0 );
  ivec2 at = clamp( ivec2( uv * vec2( full ) ), ivec2( 0 ), full - 1 );
  vec4 p = unproject * vec4( vec3( ( vec2( at ) + 0.5 ) / vec2( full ), texelFetch( tDepth, at, 0 ).r ) * 2.0 - 1.0, 1.0 );
  return p.xyz / p.w;
}`;

const OCCLUSION = /* glsl */ `
${VIEW_POSITION}
uniform vec2 texel;
uniform float focal;
uniform float radius;
const int TAPS = 14;
void main() {
  vec3 p = viewAt( vUv );
  gl_FragColor = vec4( 1.0 );
  if ( p.z < -260.0 ) return;
  vec3 r = viewAt( vUv + vec2( texel.x, 0.0 ) ) - p, l = p - viewAt( vUv - vec2( texel.x, 0.0 ) );
  vec3 u = viewAt( vUv + vec2( 0.0, texel.y ) ) - p, d = p - viewAt( vUv - vec2( 0.0, texel.y ) );
  vec3 n = normalize( cross( abs( r.z ) < abs( l.z ) ? r : l, abs( u.z ) < abs( d.z ) ? u : d ) );
  float reach = min( focal * radius / -p.z, 0.14 );
  if ( reach < texel.y * 1.5 ) return;
  float turn = 6.2831 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
  float sum = 0.0;
  for ( int i = 0; i < TAPS; i ++ ) {
    float k = ( float( i ) + 0.5 ) / float( TAPS );
    float a = turn + float( i ) * 2.39996;
    vec3 v = viewAt( vUv + vec2( cos( a ) * texel.x / texel.y, sin( a ) ) * reach * k ) - p;
    float d2 = dot( v, v );
    float near = max( 0.0, 1.0 - d2 / ( radius * radius ) );
    sum += near * near * max( 0.0, dot( v, n ) - 0.004 * -p.z ) / ( sqrt( d2 ) + 0.01 );
  }
  gl_FragColor.r = clamp( 1.0 - 2.6 * sum / float( TAPS ), 0.0, 1.0 );
}`;

const COMPOSITE = /* glsl */ `
${VIEW_POSITION}
uniform sampler2D tDiffuse;
uniform sampler2D tNoise;
uniform sampler2D tCover;
uniform mat4 cameraWorld;
uniform vec4 clouds; // drift x, drift z, strength, cover
uniform vec2 slant;
uniform sampler2D seen;
uniform vec2 size;
uniform vec3 sun;
uniform vec3 glow;
uniform vec3 haze;
uniform vec4 layer; // floor, depth, density, how far the view is at eye level
uniform sampler2D ground;
uniform mat4 projection;
uniform vec2 pixel;
uniform float time;
uniform vec4 weather; // water on the ground, snow on the ground, rain, sand in the air
uniform vec3 lit; // what a white sheet lying in the open looks like now
uniform vec3 zenith;
uniform float night; // 0 = day, 1 = night
uniform vec3 unseen; // light on the picture of unexplored country
uniform int lamps;
uniform vec4 lampAt[ LAMPS ];
uniform vec4 lampWay[ LAMPS ];
uniform vec4 lampGlow[ LAMPS ];
#ifdef OCCLUSION
uniform sampler2D tOcclusion;
uniform vec2 texel;
float occlusion( float z ) {
  float sum = 0.0, weight = 0.0;
  for ( int y = -2; y <= 2; y ++ ) for ( int x = -2; x <= 2; x ++ ) {
    vec2 uv = vUv + vec2( x, y ) * texel;
    float w = 1.0 / ( 0.02 + abs( viewAt( uv ).z - z ) / -z * 12.0 );
    sum += w * textureLod( tOcclusion, uv, 0.0 ).r;
    weight += w;
  }
  return sum / weight;
}
#endif
// Air that thins with height: how much of it lies on the way to a point.
float airTo( float rise, float far ) {
  float k = rise / layer.y;
  float mean = abs( k ) < 1e-3 ? 1.0 : ( 1.0 - exp( -k ) ) / k;
  return 1.0 - exp( -layer.z * far * exp( -max( cameraWorld[ 3 ].y - layer.x, 0.0 ) / layer.y ) * mean );
}
float grey( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
// The eye sees little colour by moonlight: greens and browns go, sides keep their red and blue, and whatever shines by itself stays.
vec3 moonlit( vec3 c ) {
  float most = max( c.r, max( c.g, c.b ) ), own = grey( c );
  float vivid = smoothstep( 0.45, 0.7, ( max( c.r, c.b ) - c.g ) / max( most, 1e-4 ) );
  float shines = smoothstep( 0.9, 1.8, own / max( grey( lit ), 1e-4 ) );
  return mix( c, own * vec3( 0.62, 0.95, 1.6 ), 0.6 * night * ( 1.0 - vivid ) * ( 1.0 - shines ) );
}
float cell( vec2 p ) { vec3 q = fract( p.xyx * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
// The surface at this pixel, from the nearer neighbour on each side.
vec3 facing( vec3 p ) {
  vec3 r = viewAt( vUv + vec2( pixel.x, 0.0 ) ) - p, l = p - viewAt( vUv - vec2( pixel.x, 0.0 ) );
  vec3 u = viewAt( vUv + vec2( 0.0, pixel.y ) ) - p, d = p - viewAt( vUv - vec2( 0.0, pixel.y ) );
  return normalize( mat3( cameraWorld ) * cross( abs( r.z ) < abs( l.z ) ? r : l, abs( u.z ) < abs( d.z ) ? u : d ) );
}
// Rings where drops fall into standing water.
vec2 ripples( vec2 p, float near ) {
  vec2 sum = vec2( 0.0 );
  for ( int k = 0; k < 2; k ++ ) {
    vec2 q = p * ( 5.0 + float( k ) * 2.3 ) + float( k ) * 17.3, id = floor( q );
    float beat = time * 1.7 + cell( id ) * 9.0;
    vec2 at = fract( q ) - 0.5 - 0.3 * ( vec2( cell( id + floor( beat ) * 3.1 ), cell( id + floor( beat ) * 5.7 + 9.0 ) ) - 0.5 );
    float age = fract( beat ), r = length( at );
    sum += at / max( r, 0.01 ) * sin( ( r - age * 0.42 ) * 46.0 ) * smoothstep( 0.09, 0.0, abs( r - age * 0.42 ) ) * ( 1.0 - age );
  }
  return sum * near;
}
// What a puddle shows: the picture itself where the way back up meets it, or else the sky.
vec3 mirrored( vec3 p, vec3 r ) {
  vec3 sky = mix( haze, zenith, smoothstep( 0.0, 0.7, r.y ) );
  #ifdef OCCLUSION
  vec3 v = transpose( mat3( cameraWorld ) ) * r;
  float step = 0.12;
  vec3 q = p;
  for ( int i = 0; i < 14; i ++ ) {
    q += v * step;
    step *= 1.38;
    vec4 c = projection * vec4( q, 1.0 );
    vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if ( c.w <= 0.0 || uv.x < 0.0 || uv.x > 1.0 || uv.y > 1.0 || uv.y < 0.0 ) break;
    float d = textureLod( tDepth, uv, 0.0 ).r;
    if ( d > 0.999999 ) continue;
    float behind = viewAt( uv ).z - q.z;
    if ( behind > 0.0 && behind < step * 1.6 + 0.1 ) {
      vec2 rim = smoothstep( vec2( 0.0 ), vec2( 0.12 ), uv ) * smoothstep( vec2( 0.0 ), vec2( 0.12 ), 1.0 - uv );
      return mix( sky, min( textureLod( tDiffuse, uv, 0.0 ).rgb, vec3( 4.0 ) ), rim.x * rim.y );
    }
  }
  #endif
  return sky;
}
void main() {
  // The sun and its glint on water are held down, or their bloom would blind half the picture.
  vec4 color = min( texture2D( tDiffuse, vUv ), vec4( 9.0 ) );
  float depth = textureLod( tDepth, vUv, 0.0 ).r;
  vec3 p = viewAt( vUv );
  // Where smoke stands before the ground, that part of the picture is no matter of the ground's.
  vec3 drawn = color.rgb;
  if ( depth < 0.999999 ) {
    vec3 w = ( cameraWorld * vec4( p, 1.0 ) ).xyz;
    // Fire and glints shine through.
    float dim = 1.0 - smoothstep( 1.2, 3.0, max( color.r, max( color.g, color.b ) ) );
    // Nothing of the shape of hidden country may show through the mist on it.
    // Off the map there is nothing to hide.
    // From above, the country round the map is part of the same picture as what nobody has explored.
    float outside = length( max( max( -w.xz, w.xz - size ), 0.0 ) );
    float sight = textureLod( seen, w.xz / size, 0.0 ).r * ( 1.0 - smoothstep( 0.0, 8.0, outside ) * ( 1.0 - layer.w ) );
    float open = max( smoothstep( 0.08, 0.46, sight ), smoothstep( 5.0, 12.0, outside ) * layer.w );
    // Seen from above, country out of sight stands back: 0 = in sight or at eye level.
    float hidden = ( 1.0 - smoothstep( 0.55, 0.95, sight ) ) * ( 1.0 - layer.w );
    float known = mix( 1.0, open, layer.w );
    dim *= known;
    vec2 q = ( w.xz + slant * w.y - clouds.xy ) / 150.0;
    float c = texture2D( tNoise, q ).r * 0.8 + texture2D( tNoise, q * 3.1 + 0.37 ).r * 0.2;
    float shade = smoothstep( clouds.w, clouds.w + 0.16, c ) * clouds.z * dim;
    color.rgb *= mix( vec3( 1.0 ), vec3( 0.42, 0.48, 0.58 ), shade );
    #ifdef OCCLUSION
    float o = mix( 1.0, occlusion( p.z ), dim * smoothstep( 260.0, 120.0, -p.z ) );
    color.rgb *= mix( vec3( o ), vec3( 1.0 ), 0.12 * ( 1.0 - o ) );
    #endif
    // Weather and lamps touch nothing the player has not seen, whichever the view.
    vec3 toEye = cameraWorld[ 3 ].xyz - w;
    float away = length( toEye );
    // Nor what the player holds in his hands.
    open *= smoothstep( 0.35, 0.7, away );
    vec3 shone = vec3( 0.0 );
    if ( open > 0.0 && ( weather.x + weather.y + weather.w > 0.01 || lamps > 0 ) ) {
      toEye /= away;
      vec3 n = facing( p );
      float up = w.y - textureLod( ground, w.xz / size, 0.0 ).r;
      float land = smoothstep( layer.x + 0.01, layer.x + 0.06, w.y );
      // Grass, soil and roads; units stand higher and keep their colours.
      float low = smoothstep( 0.3, 0.12, up );
      float clear = exp( -away * 0.012 ) * open;
      float spots = texture2D( tNoise, w.xz / 19.0 ).r * 0.65 + texture2D( tNoise, w.xz / 4.3 + 0.21 ).r * 0.35;
      float pool = 0.0;
      vec3 mirror = reflect( -toEye, n );
      if ( weather.x > 0.01 ) {
        // Water gathers where the land is level over a whole stride, not on single facets of it.
        vec2 rise = vec2( textureLod( ground, ( w.xz + vec2( 0.7, 0.0 ) ) / size, 0.0 ).r - textureLod( ground, ( w.xz - vec2( 0.7, 0.0 ) ) / size, 0.0 ).r,
          textureLod( ground, ( w.xz + vec2( 0.0, 0.7 ) ) / size, 0.0 ).r - textureLod( ground, ( w.xz - vec2( 0.0, 0.7 ) ) / size, 0.0 ).r );
        float level = smoothstep( 0.4, 0.08, length( rise ) ) * smoothstep( 0.7, 0.93, n.y );
        float hollow = texture2D( tNoise, w.xz / 13.0 + 0.13 ).r * 0.45 + texture2D( tNoise, w.xz / 3.1 + 0.57 ).r * 0.55;
        pool = weather.x * level * low * land * smoothstep( 0.68 - 0.09 * weather.x, 0.72 - 0.08 * weather.x, hollow );
        float soaked = weather.x * land * smoothstep( -0.1, 0.6, n.y ) * mix( 0.45, 1.0, low );
        color.rgb = mix( color.rgb, pow( max( color.rgb, 0.0 ), vec3( 1.06 ) ) * mix( 0.9, 0.7, smoothstep( 0.05, 0.4, grey( lit ) ) ), soaked * clear );
        vec2 ring = weather.z > 0.05 ? ripples( w.xz, weather.z * smoothstep( 14.0, 3.0, away ) ) : vec2( 0.0 );
        vec3 still = normalize( vec3( ring.x * 0.16, 1.0, ring.y * 0.16 ) );
        // Soaked soil shines by the lie of the land: single facets would flash like glass.
        vec3 lie = pool > 0.001 ? still : normalize( vec3( -rise.x / 1.4, 1.0, -rise.y / 1.4 ) );
        mirror = mix( mirror, reflect( -toEye, lie ), max( low, step( 0.001, pool ) ) );
        // Blades of grass hold the water between them: no mirror lies on a meadow, only a sheen.
        float turf = smoothstep( 0.02, 0.16, ( color.g - max( color.r, color.b ) ) / max( color.g, 1e-3 ) ) * low;
        pool *= 1.0 - 0.85 * turf;
        float shine = 0.05 + 0.95 * pow( 1.0 - max( dot( toEye, still ), 0.0 ), 4.0 );
        if ( pool > 0.004 ) {
          vec3 way = normalize( vec3( mirror.x, max( mirror.y, 0.02 ), mirror.z ) );
          color.rgb = mix( color.rgb, mix( color.rgb * 0.5, mirrored( p, way ), clamp( shine + 0.06, 0.0, 0.85 ) ), pool * clear );
        }
        // Everything wet has a sheen against the light.
        float gloss = pow( 1.0 - max( dot( toEye, n ), 0.0 ), 5.0 ) * soaked * ( 1.0 - pool ) * mix( 0.3, 0.12, turf );
        color.rgb = mix( color.rgb, mix( haze, zenith, 0.4 ), gloss * clear );
        // Drops burst on whatever they meet.
        if ( weather.z > 0.05 && away < 9.0 && n.y > 0.75 ) {
          vec2 q = w.xz * 16.0;
          float beat = time * 5.0 + cell( floor( q ) ) * 31.0;
          vec2 at = fract( q ) - vec2( cell( floor( q ) + floor( beat ) ), cell( floor( q ) + floor( beat ) * 2.0 + 5.0 ) );
          color.rgb += lit * 0.2 * step( cell( floor( q ) + floor( beat ) * 0.7 ), weather.z * 0.3 ) * smoothstep( 0.13, 0.02, length( at ) ) * ( 1.0 - fract( beat ) ) * smoothstep( 9.0, 4.0, away ) * smoothstep( 0.5, 1.5, away ) * smoothstep( 0.1, 0.04, up ) * clear;
        }
      }
      if ( weather.y > 0.01 ) {
        // It lies where it can rest: first in hollows, on roofs and crowns, hardly on what moves.
        float rest = smoothstep( 0.35, 0.85, n.y );
        float body = smoothstep( 0.14, 0.2, up ) * smoothstep( 0.75, 0.55, up );
        float cover = smoothstep( 1.06 - weather.y * 0.46, 1.2 - weather.y * 0.46, spots + 0.35 * rest - 0.05 ) * rest * land * mix( 1.0, 0.2, body );
        float shade = clamp( grey( color.rgb ) / ( grey( lit ) * 0.15 + 1e-4 ), 0.38, 1.0 );
        vec3 snow = lit * mix( vec3( 0.4, 0.5, 0.68 ), vec3( 0.68, 0.71, 0.76 ), shade ) * shade * ( 0.86 + 0.2 * spots ) * mix( 1.0, 0.5, night );
        color.rgb = mix( color.rgb, snow * mix( 1.0, 0.5, hidden ), cover * 0.92 * clear );
      }
      if ( weather.w > 0.01 ) {
        // Sand runs over the ground in streamers.
        vec2 q = vec2( dot( w.xz, vec2( 0.81, 0.586 ) ), dot( w.xz, vec2( -0.586, 0.81 ) ) );
        float stream = texture2D( tNoise, vec2( q.x / 34.0 - time * 0.13, q.y / 5.0 ) ).r * texture2D( tNoise, vec2( q.x / 13.0 - time * 0.3, q.y / 2.6 + 0.4 ) ).r;
        // From above, whole sheets of it cross the field under what stands there.
        float sheet = texture2D( tNoise, vec2( q.x - time * 5.0, q.y ) / vec2( 61.0, 23.0 ) ).r * 0.62 + texture2D( tNoise, vec2( q.x - time * 7.0, q.y ) / vec2( 17.0, 7.0 ) + 0.3 ).r * 0.38;
        // Over the sea it thins to soft sheets as broad as they are long: streaks would smear the water.
        float soft = texture2D( tNoise, ( w.xz - vec2( time * 2.4, time * 1.7 ) ) / 47.0 ).r * 0.65 + texture2D( tNoise, ( w.xz - vec2( time * 3.1, time * 2.2 ) ) / 19.0 + 0.6 ).r * 0.35;
        float blown = max( 0.45 * smoothstep( 0.24, 0.48, stream ), 0.5 * smoothstep( 0.44, 0.68, sheet ) * ( 1.0 - layer.w ) );
        blown = mix( mix( 0.2 * smoothstep( 0.35, 0.75, soft ), blown, layer.w ), blown, land );
        color.rgb = mix( color.rgb, haze * mix( vec3( 0.8, 0.68, 0.52 ), vec3( 1.0 ), layer.w ), blown * weather.w * mix( 0.3, 1.0, smoothstep( 0.16, 0.05, up ) ) * mix( 1.0, land, layer.w ) * smoothstep( 1.0, 5.0, away ) * open * ( 1.0 - 0.7 * hidden ) );
      }
      if ( lamps > 0 ) {
        float own = grey( color.rgb );
        // Dark paint stays darker than pale paint in a beam, or a lit hull would lose its shape.
        vec3 skin = color.rgb / ( own + grey( lit ) * 0.4 ) * 0.3;
        vec3 sum = vec3( 0.0 ), spark = vec3( 0.0 );
        for ( int i = 0; i < LAMPS; i ++ ) {
          if ( i >= lamps ) break;
          vec3 l = lampAt[ i ].xyz - w;
          float d2 = dot( l, l ), reach = lampAt[ i ].w;
          if ( d2 > reach * reach ) continue;
          float d = sqrt( d2 );
          l /= d;
          float fall = 1.0 - d2 / ( reach * reach );
          fall *= fall / ( 0.35 + d2 * ( reach > 12.0 ? 0.16 : 0.55 ) );
          if ( lampWay[ i ].w > -1.0 ) fall *= smoothstep( lampWay[ i ].w, mix( lampWay[ i ].w, 1.0, 0.65 ), dot( -l, lampWay[ i ].xyz ) );
          sum += lampGlow[ i ].rgb * fall * ( 0.18 + 0.82 * max( dot( n, l ), 0.0 ) );
          spark += lampGlow[ i ].rgb * fall * pow( max( dot( mirror, l ), 0.0 ), 90.0 );
        }
        // However many shine on one spot, it is lit and not bleached.
        sum /= 1.0 + grey( sum ) * 0.55;
        spark /= 1.0 + grey( spark ) * 0.5;
        shone = ( skin * sum + spark * ( 0.25 * weather.x + 2.2 * pool ) ) * open;
      }
    }
    color.rgb = moonlit( color.rgb ) + shone;
    if ( layer.w > 0.0 ) {
      vec3 way = w - cameraWorld[ 3 ].xyz;
      float far = length( way );
      float a = min( airTo( way.y, far ) * ( 0.75 + 0.5 * texture2D( tNoise, ( w.xz - clouds.xy * 0.3 ) / 37.0 ).r ), 0.5 ) * dim * layer.w;
      float s = max( dot( way / far, sun ), 0.0 );
      color.rgb = mix( color.rgb, haze + glow * ( 0.25 * pow( s, 4.0 ) + 0.6 * pow( s, 32.0 ) ), a );
    }
    color.rgb = mix( color.rgb, drawn, min( texture2D( tCover, vUv ).a, 1.0 ) );
    // Grass and leaves in sight keep a natural green, so what stands on them is what catches the eye.
    float leaf = max( color.g - max( color.r, color.b ), 0.0 );
    color.rgb += leaf * vec3( 0.16, -0.3, 0.1 ) * ( 1.0 - layer.w );
    // In the orange light of a storm the two colours of the war, and the sea, are brought out again.
    float sandy = weather.w * ( 1.0 - layer.w );
    if ( sandy > 0.01 ) {
      float most = max( color.r, max( color.g, color.b ) ) + 1e-4;
      float side = max( smoothstep( 0.45, 0.7, ( color.r - max( color.g * 1.35, color.b ) ) / most ), smoothstep( 0.12, 0.35, ( color.g - max( color.r, color.b ) ) / most ) );
      color.rgb = max( mix( vec3( grey( color.rgb ) ), color.rgb, 1.0 + 0.5 * side * sandy ), 0.0 ) * ( 1.0 + 0.3 * side * sandy );
      float sea = ( 1.0 - smoothstep( layer.x + 0.01, layer.x + 0.06, w.y ) ) * sandy;
      color.rgb *= mix( vec3( 1.0 ), vec3( 0.86, 1.06, 1.42 ), sea );
    }
    if ( hidden > 0.0 ) {
      // What was explored once shows no darker than the picture under it: in low light it needs the same grade.
      vec3 known = max( mix( vec3( grey( color.rgb ) ), color.rgb, 1.45 ), 0.0 ) * min( 1.0, grey( unseen ) * 1.3 );
      color.rgb = mix( color.rgb, mix( color.rgb * unseen, known, smoothstep( 0.08, 0.46, sight ) ), hidden );
    }
  }
  // A dust storm: gusts that run past near the ground, and behind them a wall of dust.
  if ( weather.w * layer.w > 0.01 ) {
    vec3 eye = cameraWorld[ 3 ].xyz, way = ( cameraWorld * vec4( p, 1.0 ) ).xyz - eye;
    float far = length( way );
    way /= far;
    float clear = 1.0, bulk = 0.5, d = 1.6;
    for ( int i = 0; i < 7; i ++ ) {
      if ( d > far ) break;
      vec3 at = eye + way * d;
      float up = max( at.y - textureLod( ground, at.xz / size, 0.0 ).r, 0.0 );
      vec2 q = vec2( dot( at.xz, vec2( 0.81, 0.586 ) ) - time * 4.6, dot( at.xz, vec2( -0.586, 0.81 ) ) ) + up * vec2( 0.9, 1.3 );
      float puff = textureLod( tNoise, q / vec2( 29.0, 17.0 ), 0.0 ).r * 0.6 + textureLod( tNoise, ( q - vec2( time * 1.7, 0.0 ) ) / vec2( 8.3, 4.9 ) + 0.37, 0.0 ).r * 0.4;
      float thick = smoothstep( 0.4, 0.68, puff ) * exp( -up * 0.3 ) * smoothstep( 0.0, 0.4 * d, far - d );
      clear *= 1.0 - thick * ( d < 9.0 ? GUST : 0.42 );
      bulk = mix( bulk, puff, thick );
      d *= 1.68;
    }
    float wall = far / WALL;
    wall *= wall;
    // The sky brings its own.
    float hides = 1.0 - clear * ( depth < 0.999999 ? exp( -wall * wall ) : 1.0 );
    float s = max( dot( way, sun ), 0.0 );
    color.rgb = mix( color.rgb, haze * ( 0.45 + 1.1 * bulk ) + glow * 0.3 * pow( s, 6.0 ), hides * weather.w * layer.w );
  }
  // Beams in the air, denser in rain, snow and dust.
  if ( lamps > 0 ) {
    vec3 eye = cameraWorld[ 3 ].xyz, way = ( cameraWorld * vec4( p, 1.0 ) ).xyz - eye;
    float far = length( way );
    way /= far;
    vec3 air = vec3( 0.0 ), core = vec3( 0.0 );
    for ( int i = 0; i < LAMPS; i ++ ) {
      if ( i >= lamps ) break;
      vec3 off = eye - lampAt[ i ].xyz;
      if ( lampGlow[ i ].a <= 0.0 ) continue;
      float t = clamp( -dot( off, way ), 0.0, far );
      vec3 miss = off + way * t;
      // The lamp itself.
      core += lampGlow[ i ].rgb * lampGlow[ i ].a * ( 0.0008 / ( dot( miss, miss ) * ( 1.0 + dot( miss, miss ) * 40.0 ) + 0.0008 ) * ( lampWay[ i ].w > -1.0 ? smoothstep( -0.1, 0.9, -dot( way, lampWay[ i ].xyz ) ) * 1.2 : 0.4 ) );
      if ( lampWay[ i ].w <= -1.0 ) continue;
      vec3 dir = lampWay[ i ].xyz;
      float b = dot( way, dir ), e = dot( dir, off ), f = dot( way, off );
      float s = clamp( ( e - b * f ) / max( 1.0 - b * b, 0.02 ), 0.05, lampAt[ i ].w );
      t = clamp( dot( lampAt[ i ].xyz + dir * s - eye, way ), 0.0, far );
      s = clamp( dot( eye + way * t - lampAt[ i ].xyz, dir ), 0.05, lampAt[ i ].w );
      float wide = 0.05 + s * 0.3, gap = length( eye + way * t - lampAt[ i ].xyz - dir * s ) / wide;
      float left = 1.0 - s / lampAt[ i ].w;
      // A beam that reaches the eye thins out before it: nobody is blinded.
      air += lampGlow[ i ].rgb * smoothstep( 0.4, 3.0, t ) * exp( -2.2 * gap * gap ) * left * left / ( 0.5 + s ) * wide * 0.075 / max( sqrt( 1.0 - b * b ), 0.35 );
    }
    air *= 1.0 + 1.5 * max( weather.z, weather.w );
    color.rgb += air / ( 1.0 + grey( air ) * 9.0 ) + core / ( 1.0 + grey( core ) * 0.4 );
  }
  // Grade: contrast about mid grey and richer colour, ahead of the soft film curve; by day the shade is cool and the light warm.
  color.rgb = 0.18 * pow( max( color.rgb, 0.0 ) / 0.18, vec3( mix( 1.17, 1.13, night ) ) );
  float tone = dot( color.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  color.rgb = max( vec3( 0.0 ), mix( vec3( tone ), color.rgb, mix( 1.24, 1.14, night ) ) );
  color.rgb *= mix( vec3( 1.0 ), mix( vec3( 0.93, 1.0, 1.1 ), vec3( 1.05, 1.0, 0.93 ), smoothstep( 0.02, 0.5, tone ) ), 1.0 - night );
  gl_FragColor = vec4( color.rgb, 1.0 );
}`;

const NO_FILTER = { depthTest: false, depthWrite: false, blending: NoBlending } as const;

export class AirPass extends Pass {
  /** Cloud drift x, z in tiles; shadow strength 0..1; noise level above which there is cloud. */
  readonly clouds = new Vector4(0, 0, 0.6, 0.55);
  /** Colour of the haze, and what the sun adds to it. */
  readonly haze = new Color();
  readonly glow = new Color();
  /** Low haze: height of its floor, how fast it thins (tiles), density per tile, how far the view is at eye level. */
  readonly layer = new Vector4(0, 1.6, 0.011, 0);
  /** Water on the ground, snow on the ground, rain in the air, sand in the air, each 0..1. */
  readonly weather = new Vector4();
  /** What a white sheet in the open looks like now, and the sky overhead. */
  readonly lit = new Color();
  readonly zenith = new Color();
  /** What the picture of unexplored country is multiplied by. */
  readonly unseen = new Color(1, 1, 1);
  readonly time = { value: 0 };
  /** 0 by day, 1 by night. */
  readonly night = { value: 0 };
  private readonly pixel = new Vector2();
  private readonly sun = new Vector3(0, 1, 0);
  private occluding = true;
  private readonly slant = new Vector2();
  private readonly inverse = new Matrix4();
  private readonly texel = new Vector2();
  private readonly target: WebGLRenderTarget | null;
  private readonly occlusion: ShaderMaterial | null;
  private readonly composite: ShaderMaterial;
  private readonly quad: FullScreenQuad;

  constructor(
    private readonly camera: PerspectiveCamera,
    sceneDepth: Texture,
    cover: Texture,
    noise: Texture,
    seen: Texture,
    ground: Texture,
    size: Vector2,
    lamps: Lamps,
    withOcclusion: boolean,
  ) {
    super();
    const depth = { tDepth: { value: sceneDepth }, unproject: { value: this.inverse } };
    this.target = withOcclusion ? new WebGLRenderTarget(1, 1, { type: HalfFloatType, format: RedFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }) : null;
    this.occlusion = withOcclusion
      ? new ShaderMaterial({ ...NO_FILTER, vertexShader: VERTEX, fragmentShader: OCCLUSION, uniforms: { ...depth, texel: { value: this.texel }, focal: { value: 1 }, radius: { value: 0.55 } } })
      : null;
    this.composite = new ShaderMaterial({
      ...NO_FILTER,
      defines: { LAMPS: LAMP_SLOTS, WALL: STORM.wall.toFixed(1), GUST: STORM.gust.toFixed(3), ...(withOcclusion ? { OCCLUSION: '' } : {}) },
      vertexShader: VERTEX,
      fragmentShader: COMPOSITE,
      uniforms: {
        tDepth: { value: sceneDepth },
        unproject: { value: this.inverse },
        tDiffuse: { value: null },
        tNoise: { value: noise },
        tCover: { value: cover },
        cameraWorld: { value: camera.matrixWorld },
        clouds: { value: this.clouds },
        slant: { value: this.slant },
        seen: { value: seen },
        size: { value: size },
        sun: { value: this.sun },
        glow: { value: this.glow },
        haze: { value: this.haze },
        layer: { value: this.layer },
        ground: { value: ground },
        projection: { value: camera.projectionMatrix },
        pixel: { value: this.pixel },
        time: this.time,
        night: this.night,
        weather: { value: this.weather },
        lit: { value: this.lit },
        zenith: { value: this.zenith },
        unseen: { value: this.unseen },
        lamps: lamps.count,
        lampAt: { value: lamps.at },
        lampWay: { value: lamps.way },
        lampGlow: { value: lamps.glow },
        tOcclusion: { value: this.target?.texture ?? null },
        texel: { value: this.texel },
      },
    });
    this.quad = new FullScreenQuad(this.composite);
  }

  /** Drop or bring back the ambient occlusion, if it was built. */
  occlude(on: boolean): void {
    if (!this.occlusion || on === this.occluding) return;
    this.occluding = on;
    if (on) this.composite.defines.OCCLUSION = '';
    else delete this.composite.defines.OCCLUSION;
    this.composite.needsUpdate = true;
  }

  /** Clouds stand high along the sun's direction, so shadows shift with height on the ground. */
  setSun(sun: Readonly<Vector3>): void {
    this.sun.copy(sun);
    const up = Math.max(0.2, sun.y);
    this.slant.set(-sun.x / up, -sun.z / up);
  }

  override setSize(width: number, height: number): void {
    const w = Math.max(1, Math.ceil(width / 2));
    const h = Math.max(1, Math.ceil(height / 2));
    this.target?.setSize(w, h);
    this.texel.set(1 / w, 1 / h);
    this.pixel.set(1 / width, 1 / height);
  }

  override render(renderer: WebGLRenderer, writeBuffer: WebGLRenderTarget, readBuffer: WebGLRenderTarget): void {
    this.inverse.copy(this.camera.projectionMatrixInverse);
    if (this.occlusion && this.target && this.occluding) {
      const u = this.occlusion.uniforms;
      u.focal.value = this.camera.projectionMatrix.elements[5] / 2;
      this.quad.material = this.occlusion;
      renderer.setRenderTarget(this.target);
      this.quad.render(renderer);
    }
    const u = this.composite.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    this.quad.material = this.composite;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.target?.dispose();
    this.occlusion?.dispose();
    this.composite.dispose();
    this.quad.dispose();
  }
}
