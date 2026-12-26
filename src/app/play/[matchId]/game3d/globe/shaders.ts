/** GLSL of the Earth. Lengths are in tiles; directions named `geo` are in the geographic frame (place.ts). */

import { MAX_NATIONS } from './nations';
import { EDGE } from './project';

/** Places a map may draw larger than life. */
export const MAX_LENSES = 2;

/**
 * Puts a direction from the Earth's centre into the world. At bend 0 the ground is the map's own flat
 * Mercator sheet, at 1 the sphere; between, the sheet lies on a sphere of radius / bend.
 */
export const PLACE = /* glsl */ `
uniform mat3 toGeo;       // local direction -> geographic
uniform vec2 centre;      // longitude, Mercator latitude of the map centre
uniform vec2 halfMap;     // half the map, tiles
uniform float radius;
uniform float tilesPerRadian;
uniform float bend;
const float PI = 3.141592653589793;

float mercator( float sinLat ) { return 0.5 * log( ( 1.0 + sinLat ) / ( 1.0 - sinLat ) ); }

/**
 * Tiles east and south of the map centre. The sheet is cut along the meridian opposite: side says from which
 * end of it a point on the cut is seen (-1 west, 1 east, 0 whichever is nearer).
 */
vec2 onSheet( vec3 geo, float side ) {
  float turn = atan( -geo.z, geo.x ) - centre.x;
  turn -= 2.0 * PI * floor( turn / ( 2.0 * PI ) + 0.5 );
  if ( side * turn < 0.0 ) turn += side * 2.0 * PI;
  return tilesPerRadian * vec2( turn, centre.y - mercator( clamp( geo.y, -0.9945, 0.9945 ) ) );
}

vec3 place( vec3 local, float height, float side, out vec3 up ) {
  float across = length( local.xz );
  vec2 way = across > 1e-6 ? local.xz / across : vec2( 1.0, 0.0 );
  float angle = atan( across, local.y );
  vec2 even = way * angle * radius;
  vec2 at = even;
  if ( bend < 1.0 ) at = mix( onSheet( toGeo * local, side ), even, bend );
  float flatness = max( bend, 1e-4 );
  float r = radius / flatness;
  float reach = length( at );
  float a = min( reach / r, PI );
  vec2 dir = reach > 1e-6 ? at / reach : vec2( 0.0 );
  float s = sin( a * 0.5 );
  up = vec3( dir.x * sin( a ), cos( a ), dir.y * sin( a ) );
  return vec3( up.x * ( r + height ), -2.0 * r * s * s + height * up.y, up.z * ( r + height ) );
}
`;

export const EARTH_VERTEX = /* glsl */ `
${PLACE}
uniform float lift;       // height of this layer
attribute float side;
varying vec3 vGeo;
varying vec3 vUp;
varying vec3 vLocal;
varying vec3 vWorld;
void main() {
  vLocal = position;
  vGeo = toGeo * position;
  vec4 world = modelMatrix * vec4( place( position, lift, side, vUp ), 1.0 );
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  // The two ends of the cut have met: one of them is enough.
  if ( bend >= 1.0 && side < 0.0 ) gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );
}
`;

/** The open edges of the flat sheet fade into the sea until they have met on the far side. */
const EDGES = /* glsl */ `
const float EDGE = ${EDGE};
float wholeness( vec3 geo, float towards ) {
  if ( bend >= 1.0 ) return 1.0;
  float turn = abs( onSheet( geo, 0.0 ).x / tilesPerRadian );
  float inside = ( 1.0 - smoothstep( PI - EDGE, PI, turn ) ) * ( 1.0 - smoothstep( 0.95, 0.994, geo.y ) );
  // Of a country's surroundings only this side of the Earth is wanted; the world map shows every continent.
  if ( halfMap.x < PI * 0.95 * tilesPerRadian ) inside *= smoothstep( -0.4, -0.1, towards );
  return mix( inside, 1.0, smoothstep( 0.9, 1.0, bend ) );
}
`;

/** Equirectangular lookups without a seam at the antimeridian. */
const LOOKUP = /* glsl */ `
struct Spot { vec2 uv; vec2 dx; vec2 dy; };
Spot spotOf( vec3 geo ) {
  Spot s;
  s.uv = vec2( atan( -geo.z, geo.x ) / ( 2.0 * PI ) + 0.5, 0.5 - asin( clamp( geo.y, -1.0, 1.0 ) ) / PI );
  s.dx = dFdx( s.uv );
  s.dy = dFdy( s.uv );
  s.dx.x -= floor( s.dx.x + 0.5 );
  s.dy.x -= floor( s.dy.x + 0.5 );
  return s;
}
vec4 look( sampler2D map, Spot s ) { return textureGrad( map, s.uv, s.dx, s.dy ); }
`;

const NOISE = /* glsl */ `
vec3 hash3( vec3 p ) {
  p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) );
  p += dot( p, p.yxz + 33.33 );
  return fract( ( p.xxy + p.yxx ) * p.zyx );
}
float noise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  vec2 e = vec2( 0.0, 1.0 );
  return mix(
    mix( mix( hash3( i ).x, hash3( i + e.yxx ).x, f.x ), mix( hash3( i + e.xyx ).x, hash3( i + e.yyx ).x, f.x ), f.y ),
    mix( mix( hash3( i + e.xxy ).x, hash3( i + e.yxy ).x, f.x ), mix( hash3( i + e.xyy ).x, hash3( i + e.yyy ).x, f.x ), f.y ), f.z );
}
`;

const LIGHT = /* glsl */ `
uniform vec3 sun;
uniform float sunPower;
/** Sunlight that reaches ground from which the sun stands \`high\` (sine) above the horizon. */
vec3 sunlight( float high ) {
  float path = 1.0 / ( max( high, 0.0 ) + 0.06 );
  return sunPower * exp( -vec3( 0.035, 0.085, 0.19 ) * path ) * smoothstep( -0.02, 0.06, high );
}
vec3 skylight( float high ) { return vec3( 0.16, 0.24, 0.40 ) * smoothstep( -0.16, 0.45, high ) * sunPower * 0.22; }
`;

const CLOUDS = /* glsl */ `
uniform sampler2D clouds;
uniform float drift;
uniform float cloudAmount;
float cloudAt( vec3 geo, float blur ) {
  float c = cos( drift ), s = sin( drift );
  vec3 g = vec3( c * geo.x + s * geo.z, geo.y, c * geo.z - s * geo.x );
  Spot spot = spotOf( g );
  spot.dx *= blur; spot.dy *= blur;
  return look( clouds, spot ).r;
}
`;

export const SURFACE_FRAGMENT = /* glsl */ `
${PLACE}
${EDGES}
${LOOKUP}
${LIGHT}
${CLOUDS}
${NOISE}
uniform sampler2D day;
uniform sampler2D night;
uniform sampler2D normals;
uniform sampler2D ocean;
uniform sampler2D patchMap;
uniform sampler2D borderDistance;
uniform sampler2D borderOwner;
uniform vec2 turned;      // tiles from the map centre to the point the sheet is centred on
uniform float hasPatch;
uniform float matchTone;  // 1: the map's own picture takes the globe's colours
uniform float cover;      // how much of the battlefield the picture hides
uniform float borders;    // strength of the national borders
uniform vec4 glow[ ${MAX_NATIONS + 1} ]; // colour, strength
uniform float reachKm;
varying vec3 vGeo;
varying vec3 vUp;
varying vec3 vLocal;
varying vec3 vWorld;

const float EARTH_KM = 6371.0;

uniform sampler2D claims; // territory code per tile
uniform vec3 claimTints[ 9 ];
uniform float claimed;
uniform float enlarged;   // 1: small countries are still drawn larger than life
uniform vec4 lenses[ ${MAX_LENSES} ]; // middle, radius, zoom

/** The tile whose ground is shown at a point of the plain sheet (the inverse of unmagnify in georef.ts). */
vec2 tileOf( vec2 sheet ) {
  vec2 p = sheet + halfMap;
  for ( int i = 0; i < ${MAX_LENSES}; i++ ) {
    vec2 off = p - lenses[ i ].xy;
    float to = length( off ), rim = lenses[ i ].z;
    if ( to >= rim || to < 1e-4 ) continue;
    float a = 1.0 / lenses[ i ].w;
    float r = min( rim, to * lenses[ i ].w );
    for ( int k = 0; k < 6; k++ ) {
      float q = ( 1.0 - a ) * r * r / ( rim * rim );
      r -= ( r * ( a + q ) - to ) / ( a + 3.0 * q );
    }
    return mix( lenses[ i ].xy + off * r / to, p, enlarged );
  }
  return p;
}

/** Whose ground this is, with the steps between tiles rounded off. x: code; y: how far it leads the next code. */
vec3 claimAt( vec2 p ) {
  float share[ 10 ];
  for ( int i = 0; i < 10; i++ ) share[ i ] = 0.0;
  vec2 home = floor( p ), f = p - home - 0.5;
  vec2 w[ 3 ];
  w[ 0 ] = 0.5 * ( 0.5 - f ) * ( 0.5 - f );
  w[ 1 ] = 0.75 - f * f;
  w[ 2 ] = 0.5 * ( 0.5 + f ) * ( 0.5 + f );
  ivec2 size = ivec2( halfMap * 2.0 + 0.5 );
  for ( int y = 0; y < 3; y++ ) for ( int x = 0; x < 3; x++ ) {
    ivec2 at = ivec2( home ) + ivec2( x - 1, y - 1 );
    int code = 9;
    if ( at.x >= 0 && at.y >= 0 && at.x < size.x && at.y < size.y ) code = min( 9, int( texelFetch( claims, at, 0 ).r * 255.0 + 0.5 ) );
    share[ code ] += w[ x ].x * w[ y ].y;
  }
  int best = 0, next = -1;
  for ( int i = 1; i < 10; i++ ) if ( share[ i ] > share[ best ] ) best = i;
  float second = 0.0;
  for ( int i = 0; i < 10; i++ ) if ( i != best && share[ i ] > second ) { second = share[ i ]; next = i; }
  return vec3( float( best ), share[ best ] - second, float( next ) );
}

/** Share of wave faces tilted to mirror the sun (Beckmann). */
float waves( float c2, float spread ) { return exp( ( c2 - 1.0 ) / ( c2 * spread ) ) / ( PI * spread * c2 * c2 ); }

void main() {
  vec3 geo = normalize( vGeo );
  float whole = wholeness( geo, normalize( vLocal ).y );
  if ( whole <= 0.0 ) discard;
  vec3 up = normalize( vUp );
  vec3 toEye = normalize( cameraPosition - vWorld );
  Spot spot = spotOf( geo );
  vec2 sheet = onSheet( geo, 0.0 );
  sheet += turned;
  // Round the whole Earth, the map goes on where it began.
  if ( halfMap.x > PI * 0.95 * tilesPerRadian ) sheet.x -= 2.0 * halfMap.x * floor( sheet.x / ( 2.0 * halfMap.x ) + 0.5 );
  vec2 inset = halfMap - abs( sheet );
  float edge = min( inset.x, inset.y );

  float water = look( ocean, spot ).r;
  vec3 ground = look( day, spot ).rgb;

  if ( hasPatch > 0.0 ) {
    vec2 uv = sheet / ( 2.0 * halfMap ) + 0.5;
    vec2 dx = dFdx( uv ), dy = dFdy( uv );
    // No smear along the line where it begins again.
    dx -= floor( dx + 0.5 );
    dy -= floor( dy + 0.5 );
    float blend = smoothstep( 0.0, 12.0, edge ) * hasPatch;
    if ( blend > 0.0 ) {
      vec3 near = textureGrad( patchMap, uv, dx, dy ).rgb;
      vec3 nearTone = textureLod( patchMap, clamp( uv, 0.03, 0.97 ), 6.0 ).rgb;
      vec3 farTone = textureLod( day, spot.uv, 3.5 ).rgb;
      vec3 toned = near * clamp( ( farTone + 0.004 ) / ( nearTone + 0.004 ), 0.25, 2.5 );
      ground = mix( ground, mix( near, toned, max( matchTone, 1.0 - smoothstep( 0.0, 0.35 * halfMap.x, edge ) ) ), blend );
    }
  }
  // Satellite mosaics store the sea nearly black and the land dull; this is how both look through clear air.
  vec3 land = pow( ground, vec3( 0.95 ) ) * 1.3;
  float shallow = clamp( ground.b * 1.6 - ground.r, 0.0, 1.0 );
  vec3 sea = mix( vec3( 0.004, 0.018, 0.045 ), ground * 0.8 + vec3( 0.0, 0.012, 0.018 ), 0.25 + 0.55 * shallow );
  vec3 albedo = mix( land, mix( ground, sea, bend ), water );

  // Relief, turned with the ground from the sheet to the sphere.
  vec3 north = transpose( toGeo ) * vec3( 0.0, 1.0, 0.0 );
  vec3 east = mix( vec3( 1.0, 0.0, 0.0 ), normalize( cross( north, vLocal ) + vec3( 1e-5, 0.0, 0.0 ) ), bend );
  east = normalize( east - up * dot( east, up ) );
  vec3 bump = look( normals, spot ).xyz * 2.0 - 1.0;
  bump.xy *= 1.0 - water;
  vec3 n = normalize( east * bump.x + cross( up, east ) * bump.y + up * max( bump.z, 0.2 ) );

  float high = dot( up, sun );
  vec3 light = sunlight( high );
  float facing = max( dot( n, sun ), 0.0 );

  // Cloud shadows fall away from the sun.
  float shade = 0.0;
  if ( cloudAmount > 0.0 && high > -0.05 ) {
    vec3 sunGeo = toGeo * sun;
    vec3 aside = sunGeo - geo * dot( sunGeo, geo );
    shade = smoothstep( 0.12, 0.8, cloudAt( normalize( geo + aside * 0.006 / max( high, 0.18 ) ), 2.0 ) ) * cloudAmount;
  }
  vec3 color = albedo * ( light * facing * ( 1.0 - 0.62 * shade ) + skylight( high ) ) / PI;

  // The sun in the sea: a broad glitter whose waves average out with distance.
  float fresnel = 0.02 + 0.98 * pow( 1.0 - max( dot( up, toEye ), 0.0 ), 5.0 );
  vec3 halfway = normalize( sun + toEye );
  float c2 = pow( max( dot( up, halfway ), 1e-3 ), 2.0 );
  // Calm and rough water lie in streaks, so the patch of light has no clean outline.
  float wind = high > -0.05 ? noise( geo * vec3( 30.0, 75.0, 30.0 ) ) * 0.6 + noise( geo * vec3( 110.0, 240.0, 110.0 ) ) * 0.4 : 0.5;
  float slopes = waves( c2, 0.007 + 0.008 * wind ) * 0.55 + waves( c2, 0.05 ) * 0.45 * ( 0.5 + wind );
  float glint = slopes * ( 0.02 + 0.98 * pow( 1.0 - max( dot( toEye, halfway ), 0.0 ), 5.0 ) ) / max( 4.0 * max( dot( up, toEye ), 0.12 ), 0.1 );
  color += water * bend * ( 1.0 - 0.85 * shade ) * ( light * glint * 2.2 + skylight( high ) * fresnel * 0.5 );

  // City lights come on as the ground falls dark.
  float dark = 1.0 - smoothstep( -0.13, 0.06, high );
  if ( dark > 0.0 ) {
    vec3 lamp = look( night, spot ).rgb;
    float shine = dot( lamp, vec3( 0.55, 0.45, -0.25 ) );
    float lit = smoothstep( 0.012, 0.5, shine );
    vec3 city = vec3( 1.0, 0.62, 0.27 ) * lit * ( 0.7 + 1.5 * lit );
    vec3 unlit = albedo * vec3( 0.016, 0.022, 0.042 );
    // On the map of a war towns are points to find one's way by: only their hearts are lit, fainter than any gunfire, and the sea is a
    // dark blue against which every coast can be read.
    float heart = smoothstep( 0.2, 0.75, shine );
    city = mix( city, vec3( 1.0, 0.7, 0.4 ) * ( 0.035 * lit + 0.3 * heart * heart ), claimed );
    unlit = mix( unlit, mix( albedo * vec3( 0.045, 0.055, 0.08 ), vec3( 0.0035, 0.0125, 0.03 ), water ), claimed );
    color += dark * ( city * ( 1.0 - 0.75 * shade ) + unlit );
  }

  // Borders of the playable nations: a crisp line with a glow falling off into the country.
  if ( borders > 0.0 ) {
    float km = ( textureLod( borderDistance, spot.uv, 0.0 ).r - 0.5 ) * 2.0 * reachKm;
    int owner = int( textureLod( borderOwner, spot.uv, 0.0 ).r * 255.0 + 0.5 ) - 1;
    if ( owner >= 0 && km > -reachKm * 0.98 ) {
      vec4 g = glow[ owner ];
      float px = max( length( spot.dy ), length( spot.dx * vec2( 2.0, 1.0 ) * vec2( sqrt( max( 1.0 - geo.y * geo.y, 0.0 ) ), 1.0 ) ) ) * PI * EARTH_KM;
      float line = 1.0 - smoothstep( px * 0.5, px * 1.7, abs( km ) );
      float soft = km > 0.0 ? exp( -km / max( 26.0, px * 7.0 ) ) : exp( km / max( 9.0, px * 3.0 ) );
      float fill = km > 0.0 ? 0.08 : 0.0;
      color = mix( color, g.rgb * mix( 0.6, 1.35, smoothstep( -0.1, 0.35, high ) ), clamp( line * ( 0.35 + 0.5 * g.a ) * smoothstep( 0.0, 0.2, g.a ), 0.0, 1.0 ) * borders );
      // By day it competes with sunlit ground; in the dark a fraction of it glows as strongly.
      float glare = mix( 0.16, 1.0, smoothstep( -0.1, 0.35, high ) );
      color += g.rgb * g.a * borders * glare * ( 0.42 * soft + fill * g.a );
    }
  }

  // The frontiers of the war: each nation's ground in its colour, a firm line where it ends.
  if ( claimed > 0.0 && edge > 0.0 ) {
    float tiles = max( length( dFdx( vGeo ) ), length( dFdy( vGeo ) ) ) * tilesPerRadian / sqrt( max( 1.0 - geo.y * geo.y, 0.05 ) );
    vec3 claim = claimAt( tileOf( sheet ) );
    int holder = int( claim.x + 0.5 );
    int beside = int( claim.z );
    bool known = holder != 9 && beside != 9;
    float line = known && beside >= 0 ? 1.0 - smoothstep( tiles * 0.9, tiles * 2.6, claim.y ) : 0.0;
    int whose = holder > 0 && holder < 9 ? holder : beside;
    if ( whose > 0 && whose < 9 ) {
      vec3 tint = claimTints[ whose ];
      float glare = mix( 0.3, 1.0, smoothstep( -0.1, 0.35, high ) );
      // Its wash thins out towards the edge of the map, where the war ends and the country does not.
      float ragged = ( noise( geo * 90.0 ) - 0.5 ) * 14.0 + ( noise( geo * 260.0 ) - 0.5 ) * 6.0;
      float within = whose == holder ? smoothstep( 3.0, 30.0, edge + ragged ) * smoothstep( 0.0, 6.0, edge ) : 0.0;
      color = mix( color, tint * glare * 0.8, within * ( 0.2 + 0.16 * exp( -claim.y * 2.5 ) ) );
      color = mix( color, ( tint * 1.5 + 0.1 ) * glare, line * 0.9 * smoothstep( 0.0, 10.0, edge ) );
    }
  }

  // It closes in on the battlefield from far around it, with no edge to see.
  float beyond = smoothstep( 0.3, 2.4, length( sheet / halfMap ) );
  gl_FragColor = vec4( color, smoothstep( 0.0, 1.0, clamp( cover * 1.8 - 0.8 + 0.8 * beyond, 0.0, 1.0 ) ) * whole );
}
`;

export const CLOUD_FRAGMENT = /* glsl */ `
${PLACE}
${EDGES}
${LOOKUP}
${LIGHT}
${CLOUDS}
${NOISE}
varying vec3 vGeo;
varying vec3 vUp;
varying vec3 vLocal;
varying vec3 vWorld;
void main() {
  vec3 geo = normalize( vGeo );
  float whole = wholeness( geo, normalize( vLocal ).y );
  if ( whole <= 0.0 ) discard;
  vec3 up = normalize( vUp );
  float cover = cloudAt( geo, 1.0 );
  // Close up, the edges break into puffs finer than the picture holds; from afar they would only flicker.
  float grain = max( length( dFdx( geo ) ), length( dFdy( geo ) ) );
  float puffs = 1.0 - smoothstep( 0.0004, 0.0016, grain );
  if ( puffs > 0.0 && cover > 0.03 ) {
    float fluff = noise( geo * 420.0 ) * 0.5 + noise( geo * 1050.0 ) * 0.32 + noise( geo * 2500.0 ) * 0.18 * ( 1.0 - smoothstep( 0.0001, 0.0004, grain ) );
    cover = clamp( cover + ( fluff - 0.5 ) * 1.1 * puffs * smoothstep( 0.03, 0.3, cover ) * ( 1.15 - cover ), 0.0, 1.0 );
  }
  float amount = smoothstep( 0.10, 0.95, cover );
  // Thickness facing the sun lights up, the far side of a bank falls into shade.
  vec3 sunGeo = toGeo * sun;
  float high = dot( up, sun );
  vec3 aside = sunGeo - geo * dot( sunGeo, geo );
  float ahead = cloudAt( normalize( geo + aside * 0.0045 ), 1.5 );
  float relief = clamp( 1.0 + ( cover - ahead ) * 1.5, 0.45, 1.3 );
  vec3 light = sunlight( high ) * ( 0.25 + 0.75 * max( high, 0.0 ) ) * relief + skylight( high ) * 1.6;
  vec3 color = vec3( 1.4 ) * light / PI + vec3( 0.0010, 0.0014, 0.0024 );
  // City lights shine through all but the thickest cloud.
  gl_FragColor = vec4( color, amount * mix( 0.5, 0.94, smoothstep( -0.15, 0.05, high ) ) * cloudAmount * whole );
}
`;

const SCREEN_VERTEX = /* glsl */ `
uniform mat4 unproject;
varying vec3 vRay;
void main() {
  vec4 far = unproject * vec4( position.xy, 0.5, 1.0 );
  vRay = far.xyz / far.w;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;

export const SPACE_VERTEX = SCREEN_VERTEX;
export const SPACE_FRAGMENT = /* glsl */ `
${LIGHT}
uniform mat3 toGeo;
uniform vec3 eye;         // camera from the centre of the (bent) sphere
uniform float overGround; // eye^2 - ground^2
uniform float ground;
uniform float cover;
uniform float amount;
uniform float pixel;      // radians per pixel
varying vec3 vRay;
${NOISE}
/** Stars in the cells of a grid on the cube around the eye, a few pixels wide at any zoom. */
vec3 stars( vec3 d, float cells, float share, float power ) {
  vec3 m = abs( d );
  float face;
  vec3 q;
  if ( m.x > m.y && m.x > m.z ) { face = d.x > 0.0 ? 1.0 : 2.0; q = vec3( d.yz, d.x ); }
  else if ( m.y > m.z ) { face = d.y > 0.0 ? 3.0 : 4.0; q = vec3( d.zx, d.y ); }
  else { face = d.z > 0.0 ? 5.0 : 6.0; q = d; }
  vec2 at = q.xy / abs( q.z ) * cells, id = floor( at );
  vec3 h = hash3( vec3( id, face * 57.0 ) );
  if ( h.x > share ) return vec3( 0.0 );
  vec2 star = id + 0.25 + 0.5 * hash3( vec3( id, face * 57.0 + 19.0 ) ).xy;
  vec2 off = ( at - star ) / cells;
  // A step on the face is a smaller angle towards its corners.
  float px = length( off ) * abs( q.z ) / pixel;
  float size = pow( h.y, 24.0 );
  vec3 tint = mix( vec3( 1.0, 0.78, 0.58 ), vec3( 0.66, 0.79, 1.0 ), h.z );
  return tint * exp( -px * px / ( 0.35 + 1.1 * size ) ) * power * ( 0.05 + 0.35 * h.y * h.y * h.y + 3.5 * size );
}
void main() {
  vec3 ray = normalize( vRay );
  // Open sea shows wherever the unrolled sheet does not reach.
  float b = dot( eye, ray );
  float hit = b * b - overGround;
  if ( b < 0.0 && hit > 0.0 ) {
    float high = dot( ( eye - ray * ( b + sqrt( hit ) ) ) / ground, sun );
    gl_FragColor = vec4( vec3( 0.004, 0.018, 0.045 ) * ( sunlight( high ) * max( high, 0.0 ) + skylight( high ) ) / 3.14159, cover );
    return;
  }
  vec3 d = toGeo * ray;
  vec3 color = stars( d, 26.0, 0.5, 1.0 ) + stars( d, 70.0, 0.4, 0.5 );
  // The Milky Way: a band of unresolved stars cut by dust.
  float off = dot( d, normalize( vec3( 0.48, 0.42, 0.77 ) ) );
  float band = exp( -off * off * 16.0 );
  if ( band > 0.02 ) {
    float cloud = noise( d * 5.0 ) * 0.55 + noise( d * 13.0 ) * 0.3 + noise( d * 31.0 ) * 0.15;
    float dust = smoothstep( 0.42, 0.72, noise( d * 8.0 + 4.0 ) * 0.6 + noise( d * 21.0 ) * 0.4 ) * exp( -off * off * 90.0 );
    color += band * cloud * cloud * ( 1.0 - 0.8 * dust ) * vec3( 0.030, 0.029, 0.034 );
  }
  float near = dot( ray, sun );
  float away = acos( clamp( near, -1.0, 1.0 ) );
  color += vec3( 1.0, 0.96, 0.88 ) * ( 60.0 * smoothstep( 0.0062, 0.0050, away ) + 1.6 * exp( -away * 34.0 ) + 0.10 * exp( -away * 7.0 ) );
  gl_FragColor = vec4( color, amount );
}
`;

export const AIR_VERTEX = SCREEN_VERTEX;
/** Single scattering along the view ray; the way to the sun uses Schueler's Chapman approximation. */
export const AIR_FRAGMENT = /* glsl */ `
uniform vec3 sun;
uniform float sunPower;
uniform vec3 eye;         // camera from the centre of the (bent) sphere
uniform vec2 clearance;   // eye^2 - ground^2, eye^2 - top^2
uniform float ground;     // sphere radius
uniform float scale;      // scale height of the air
uniform float amount;
varying vec3 vRay;
const float PI = 3.141592653589793;
// Optical depth straight up: Rayleigh with some ozone, and haze.
const vec3 RAYLEIGH = vec3( 0.050, 0.118, 0.285 );
const vec3 OZONE = vec3( 0.012, 0.022, 0.002 );
const float HAZE = 0.016;
const int STEPS = 10;

/** Air between a point \`h\` scale heights up and space, in vertical depths; \`up\` = cosine from the zenith. */
float airTo( float x, float h, float up ) {
  float c = sqrt( 1.5707963 * ( x + h ) );
  if ( up >= 0.0 ) return c / ( c * up + 1.0 ) * exp( -h );
  float x0 = sqrt( max( 1.0 - up * up, 0.0 ) ) * ( x + h );
  return min( 2.0 * sqrt( 1.5707963 * x0 ) * exp( min( x - x0, 20.0 ) ) - c / ( 1.0 - c * up ) * exp( -h ), 1e4 );
}

void main() {
  vec3 ray = normalize( vRay );
  float b = dot( eye, ray );
  float top = b * b - clearance.y;
  if ( top <= 0.0 || b >= 0.0 ) discard;
  float reach = sqrt( top );
  float from = max( -b - reach, 0.0 );
  float to = -b + reach;
  float hit = b * b - clearance.x;
  if ( hit > 0.0 ) to = -b - sqrt( hit );
  float x = ground / scale;
  float mu = dot( ray, sun );
  float rPhase = 3.0 / ( 16.0 * PI ) * ( 1.0 + mu * mu );
  const float g = 0.78;
  float mPhase = ( 1.0 - g * g ) / ( 4.0 * PI * pow( 1.0 + g * g - 2.0 * g * mu, 1.5 ) );
  vec3 total = RAYLEIGH + OZONE + HAZE;
  float stride = ( to - from ) / float( STEPS );
  float passed = 0.0;
  vec3 gained = vec3( 0.0 );
  for ( int i = 0; i < STEPS; i++ ) {
    vec3 p = eye + ray * ( from + stride * ( float( i ) + 0.5 ) );
    float r = length( p );
    float h = max( ( r - ground ) / scale, 0.0 );
    float here = exp( -h ) * stride / scale;
    passed += here * 0.5;
    vec3 through = exp( -total * ( passed + airTo( x, h, dot( p, sun ) / r ) ) );
    gained += here * through;
    passed += here * 0.5;
  }
  // Looking straight down the veil is held back, as in graded photographs; towards the limb it is full.
  float veil = mix( 0.58, 1.35, smoothstep( 1.5, 12.0, passed ) );
  vec3 color = sunPower * gained * ( RAYLEIGH * rPhase + HAZE * mPhase ) * veil;
  float through = dot( exp( -total * passed ), vec3( 0.3, 0.5, 0.2 ) );
  gl_FragColor = vec4( color * amount, mix( 1.0, through, amount ) );
}
`;

export const PIN_VERTEX = /* glsl */ `
${PLACE}
attribute vec3 geo;
attribute float nation;
uniform vec4 glow[ ${MAX_NATIONS + 1} ];
uniform vec2 viewport;    // drawing buffer, pixels
uniform float pinSize;
varying vec2 vAt;
varying vec4 vGlow;
varying float vShown;
void main() {
  vec3 up;
  vec4 world = modelMatrix * vec4( place( transpose( toGeo ) * geo, 0.0, 0.0, up ), 1.0 );
  vGlow = glow[ int( nation + 0.5 ) ];
  vAt = position.xy;
  vShown = smoothstep( 0.02, 0.2, dot( up, normalize( cameraPosition - world.xyz ) ) );
  gl_Position = projectionMatrix * viewMatrix * world;
  gl_Position.xy += position.xy * pinSize * ( 0.8 + 0.5 * vGlow.a ) / viewport * 2.0 * gl_Position.w;
}
`;
export const PIN_FRAGMENT = /* glsl */ `
uniform float time;
uniform float borders;
varying vec2 vAt;
varying vec4 vGlow;
varying float vShown;
void main() {
  float r = length( vAt );
  if ( r > 1.0 ) discard;
  float wave = fract( time * 0.45 );
  float core = 1.0 - smoothstep( 0.13, 0.19, r );
  float ring = ( 1.0 - smoothstep( 0.03, 0.07, abs( r - 0.32 ) ) ) * 0.8;
  float pulse = ( 1.0 - smoothstep( 0.0, 0.09, abs( r - 0.32 - 0.6 * wave ) ) ) * ( 1.0 - wave ) * vGlow.a * 0.7;
  float halo = exp( -r * 5.0 ) * 0.4 * smoothstep( 1.0, 0.7, r );
  vec3 color = mix( vGlow.rgb, vec3( 1.0 ), core * 0.75 ) * 1.5;
  gl_FragColor = vec4( color, clamp( core + ring + pulse + halo, 0.0, 1.0 ) * smoothstep( 0.0, 0.2, vGlow.a ) * vShown * borders );
}
`;
