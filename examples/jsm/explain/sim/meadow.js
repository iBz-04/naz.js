import {
	BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial
} from 'naz.js';
import { clamp, seededRandom, smoothstep } from '../math.js';

/**
 * Wind made visible: a field of grass bent by it and leaves carried along in it, with the same
 * wind as GLSL and as JS so that everything drawn agrees.
 *
 * @module explain/sim/meadow
 */

export const WIND_TURN = 0.35; // the mean direction of the gusty wind, radians from +x

/**
 * The wind over the ground as GLSL, `vec2 wind( vec2 p, float t )`, reading the uniforms
 * `uKind` (0 gusty, 1 steady) and `uTurn` (mean direction). `windAt` is the same in JS.
 */
export const WIND_GLSL = /* glsl */`
uniform float uKind, uTurn;
vec2 wind( vec2 p, float t ) {
	vec2 d0 = vec2( cos( uTurn ), sin( uTurn ) );
	float a = dot( p, d0 ), c = dot( p, vec2( - d0.y, d0.x ) );
	float ang, s;
	if ( uKind > 0.5 ) {
		ang = uTurn + 0.55 * sin( 1.25 * c + 0.6 ) * cos( 0.8 * a );
		s = 0.3 + 0.7 * ( 0.5 + 0.5 * cos( 1.7 * c + 0.9 * sin( 1.1 * a ) ) );
	} else {
		ang = uTurn + 0.8 * sin( 1.1 * p.x + 0.31 * t ) * cos( 0.9 * p.y - 0.23 * t ) + 0.45 * sin( 1.7 * p.y + 0.4 * t + 1.3 );
		float g1 = 0.5 + 0.5 * sin( 3.4 * a - 2.5 * t + 1.3 * sin( 1.9 * c + 0.5 * t ) );
		float g2 = 0.5 + 0.5 * sin( 6.1 * a - 4.3 * t + 1.6 * sin( 2.7 * c - 0.3 * t ) + 2.0 );
		s = 0.08 + 0.92 * smoothstep( 0.12, 0.92, 0.64 * g1 + 0.36 * g2 );
	}
	return s * vec2( cos( ang ), sin( ang ) );
}
`;

/**
 * The wind over the ground at a place and time, with a speed between 0 and 1. The gusty
 * kind turns from place to place and carries fronts of faster air downwind; the steady kind
 * is bands of faster and slower air that never change.
 *
 * @param {number} x
 * @param {number} y
 * @param {number} t - Time, seconds.
 * @param {number} kind - 0 gusty, 1 steady.
 * @param {number} turn - Mean direction, radians from +x.
 * @param {Array<number>|Float32Array} out - Receives the two components.
 * @return {number} The speed.
 */
export function windAt( x, y, t, kind, turn, out ) {

	const dx = Math.cos( turn ), dy = Math.sin( turn );
	const a = x * dx + y * dy, c = - x * dy + y * dx;
	let ang, s;
	if ( kind > 0.5 ) {

		ang = turn + 0.55 * Math.sin( 1.25 * c + 0.6 ) * Math.cos( 0.8 * a );
		s = 0.3 + 0.7 * ( 0.5 + 0.5 * Math.cos( 1.7 * c + 0.9 * Math.sin( 1.1 * a ) ) );

	} else {

		ang = turn + 0.8 * Math.sin( 1.1 * x + 0.31 * t ) * Math.cos( 0.9 * y - 0.23 * t ) + 0.45 * Math.sin( 1.7 * y + 0.4 * t + 1.3 );
		const g1 = 0.5 + 0.5 * Math.sin( 3.4 * a - 2.5 * t + 1.3 * Math.sin( 1.9 * c + 0.5 * t ) );
		const g2 = 0.5 + 0.5 * Math.sin( 6.1 * a - 4.3 * t + 1.6 * Math.sin( 2.7 * c - 0.3 * t ) + 2.0 );
		s = 0.08 + 0.92 * smoothstep( 0.12, 0.92, 0.64 * g1 + 0.36 * g2 );

	}

	out[ 0 ] = s * Math.cos( ang );
	out[ 1 ] = s * Math.sin( ang );
	return s;

}

/** '#RRGGBB' as a GLSL vec3 of display values. */
function glslColor( hex ) {

	const n = parseInt( hex.slice( 1 ), 16 );
	return `vec3( ${ ( ( ( n >> 16 ) & 255 ) / 255 ).toFixed( 4 ) }, ${ ( ( ( n >> 8 ) & 255 ) / 255 ).toFixed( 4 ) }, ${ ( ( n & 255 ) / 255 ).toFixed( 4 ) } )`;

}

// --- grass ---------------------------------------------------------------------------------------

const BLADE_ROWS = 9, GRASS_SIDE = 92;
let grassGeometry = null;

/**
 * The geometry of a square field of grass from −1 to 1: one tapered strip per blade, drawn
 * once for every blade with its own root, facing, height, width, colour and lean.
 *
 * @return {InstancedBufferGeometry} Shared by every figure.
 */
function fieldOfGrass() {

	if ( grassGeometry ) return grassGeometry;
	const g = new InstancedBufferGeometry();
	const strip = new Float32Array( BLADE_ROWS * 2 * 3 ), index = [];
	for ( let i = 0; i < BLADE_ROWS; i ++ ) {

		const t = i / ( BLADE_ROWS - 1 );
		strip.set( [ - 1, t, 0, 1, t, 0 ], i * 6 );
		if ( i < BLADE_ROWS - 1 ) index.push( 2 * i, 2 * i + 1, 2 * i + 3, 2 * i, 2 * i + 3, 2 * i + 2 );

	}

	g.setAttribute( 'position', new BufferAttribute( strip, 3 ) );
	g.setIndex( index );

	const count = GRASS_SIDE * GRASS_SIDE, rnd = seededRandom( 7 );
	const root = new Float32Array( count * 4 ), look = new Float32Array( count * 4 );
	const cell = 2 / GRASS_SIDE;
	for ( let j = 0, k = 0; j < GRASS_SIDE; j ++ ) for ( let i = 0; i < GRASS_SIDE; i ++, k ++ ) {

		const x = - 1 + ( i + 0.1 + 0.8 * rnd() ) * cell, y = - 1 + ( j + 0.1 + 0.8 * rnd() ) * cell;
		// tufts: height and colour drift together over the field, so it is not a uniform carpet
		const tuft = 0.5 + 0.25 * Math.sin( 5.1 * x + 1.7 * Math.sin( 4.3 * y ) ) + 0.25 * Math.sin( 6.7 * y + 2.1 * Math.sin( 3.9 * x + 1 ) );
		root.set( [ x, y, rnd() * Math.PI * 2, 0.33 + 0.11 * tuft + 0.16 * rnd() * rnd() ], k * 4 );
		look.set( [ 0.016 + 0.011 * rnd(), clamp( 0.55 * tuft + 0.45 * rnd(), 0, 1 ), rnd(), 0.06 + 0.3 * rnd() * rnd() ], k * 4 );

	}

	g.setAttribute( 'aRoot', new InstancedBufferAttribute( root, 4 ) );
	g.setAttribute( 'aLook', new InstancedBufferAttribute( look, 4 ) );
	g.instanceCount = count;
	grassGeometry = g;
	return g;

}

const GRASS_VERTEX = /* glsl */`
attribute vec4 aRoot; // x, y, facing, height
attribute vec4 aLook; // half width, colour, phase, own lean
uniform float uTime, uBend;
varying vec3 vNormal;
varying vec3 vBlade; // across, along, colour
${ WIND_GLSL }
void main() {
	float side = position.x, t = position.y;
	vec2 w = wind( aRoot.xy, uTime );
	float speed = length( w );
	vec2 across = vec2( - w.y, w.x ) / max( speed, 1e-4 );
	float phase = aLook.z * 6.2831853;
	// every blade leans a little its own way, nods in the gusts and flutters across the wind
	vec2 own = aLook.w * vec2( cos( phase * 5.0 ), sin( phase * 5.0 ) );
	float nod = sin( uTime * ( 3.1 + 2.0 * fract( aLook.z * 7.0 ) ) + phase );
	float flutter = sin( uTime * ( 6.0 + 5.0 * aLook.z ) + phase * 3.0 );
	vec2 tilt = w * uBend * ( 1.0 + 0.16 * nod ) + own + 0.15 * speed * flutter * across;
	float m = length( tilt );
	vec2 d = tilt / max( m, 1e-4 );
	// the blade bends into an arc of a circle, which keeps its length whatever the wind
	float phi = max( 1.5 * ( 1.0 - exp( - 1.25 * m ) ), 1e-3 );
	float ang = phi * t, h = aRoot.w;
	vec3 along = vec3( d * sin( ang ), cos( ang ) );
	vec3 face = vec3( cos( aRoot.z ), sin( aRoot.z ), 0.0 );
	vec3 wide = normalize( face - along * dot( face, along ) );
	float width = aLook.x * ( 1.0 - t * t * t ) * ( 0.65 + 0.35 * smoothstep( 0.0, 0.3, t ) );
	vec3 p = vec3( aRoot.xy + d * h * ( 1.0 - cos( ang ) ) / phi, h * sin( ang ) / phi ) + wide * side * width;
	vNormal = cross( along, wide ) + wide * side * 0.5; // folded along the midrib
	vBlade = vec3( side, t, aLook.y );
	gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
}
`;

const GRASS_FRAGMENT = /* glsl */`
varying vec3 vNormal;
varying vec3 vBlade;
void main() {
	float t = vBlade.y;
	vec3 base = mix( vec3( 0.27, 0.42, 0.12 ), vec3( 0.47, 0.58, 0.17 ), vBlade.z );
	base = mix( base, vec3( 0.69, 0.72, 0.31 ), 0.4 * smoothstep( 0.7, 1.0, t ) );
	// lit from high above, so blades laid flat by a gust catch the light and the waves show
	float lit = abs( dot( normalize( vNormal ), normalize( vec3( 0.36, 0.28, 0.89 ) ) ) );
	float deep = mix( 0.26, 1.0, smoothstep( 0.0, 0.8, t ) ); // little light reaches the roots
	vec3 c = base * deep * ( 0.46 + 0.6 * lit ) + vec3( 0.2, 0.22, 0.07 ) * deep * pow( lit, 5.0 ); // and a sheen off the flat of the blade
	c *= 1.0 - 0.16 * ( 1.0 - smoothstep( 0.0, 0.3, abs( vBlade.x ) ) );
	gl_FragColor = vec4( c, 1.0 );
}
`;

const SOIL_HALF = 1.035, SOIL_DEPTH = 0.13;

/**
 * The slab of earth the grass grows from: a square with rounded corners whose sides lean
 * in a little towards the bottom, with its top at z = 0.
 *
 * @return {BufferGeometry} With `position` and `normal`.
 */
function soilGeometry() {

	const ring = [], R = 0.07, N = 7;
	for ( let c = 0; c < 4; c ++ ) for ( let i = 0; i <= N; i ++ ) {

		const a = ( c + i / N ) * Math.PI / 2;
		const cx = ( c === 0 || c === 3 ? 1 : - 1 ) * ( SOIL_HALF - R ), cy = ( c < 2 ? 1 : - 1 ) * ( SOIL_HALF - R );
		ring.push( [ cx + R * Math.cos( a ), cy + R * Math.sin( a ), Math.cos( a ), Math.sin( a ) ] );

	}

	const pos = [], nor = [], n = ring.length, inset = 0.03;
	for ( let i = 0; i < n; i ++ ) {

		const a = ring[ i ], b = ring[ ( i + 1 ) % n ];
		pos.push( 0, 0, 0, a[ 0 ], a[ 1 ], 0, b[ 0 ], b[ 1 ], 0 );
		nor.push( 0, 0, 1, 0, 0, 1, 0, 0, 1 );
		const ax = a[ 0 ] - a[ 2 ] * inset, ay = a[ 1 ] - a[ 3 ] * inset, bx = b[ 0 ] - b[ 2 ] * inset, by = b[ 1 ] - b[ 3 ] * inset;
		pos.push( a[ 0 ], a[ 1 ], 0, ax, ay, - SOIL_DEPTH, bx, by, - SOIL_DEPTH, a[ 0 ], a[ 1 ], 0, bx, by, - SOIL_DEPTH, b[ 0 ], b[ 1 ], 0 );
		nor.push( a[ 2 ], a[ 3 ], - 0.2, a[ 2 ], a[ 3 ], - 0.2, b[ 2 ], b[ 3 ], - 0.2, a[ 2 ], a[ 3 ], - 0.2, b[ 2 ], b[ 3 ], - 0.2, b[ 2 ], b[ 3 ], - 0.2 );

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new BufferAttribute( new Float32Array( pos ), 3 ) );
	g.setAttribute( 'normal', new BufferAttribute( new Float32Array( nor ), 3 ) );
	return g;

}

const SOIL_VERTEX = /* glsl */`
varying vec3 vNormal;
varying vec3 vPlace;
void main() {
	vNormal = normal;
	vPlace = position;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const SOIL_FRAGMENT = /* glsl */`
varying vec3 vNormal;
varying vec3 vPlace;
float grain( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float soft( vec2 p ) {
	vec2 i = floor( p ), f = fract( p );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( grain( i ), grain( i + vec2( 1.0, 0.0 ) ), f.x ), mix( grain( i + vec2( 0.0, 1.0 ) ), grain( i + vec2( 1.0 ) ), f.x ), f.y );
}
void main() {
	vec3 n = normalize( vNormal );
	float run = vPlace.x * n.y - vPlace.y * n.x; // distance round the slab
	float depth = - vPlace.z / ${ SOIL_DEPTH.toFixed( 3 ) };
	// darker, damper earth lower down, in uneven layers with stones and crumbs
	float layers = soft( vec2( run * 5.0, depth * 5.0 + 0.6 * soft( vec2( run * 9.0, 0.0 ) ) ) );
	float crumbs = soft( vec2( run * 60.0, depth * 9.0 ) );
	vec3 c = mix( vec3( 0.36, 0.25, 0.16 ), vec3( 0.2, 0.13, 0.085 ), clamp( depth * 0.75 + 0.35 * layers, 0.0, 1.0 ) );
	c *= 0.82 + 0.3 * crumbs;
	c *= 0.62 + 0.38 * max( dot( n, normalize( vec3( 0.5, - 0.75, 0.3 ) ) ), 0.0 ) + 0.2 * max( - n.x, 0.0 );
	if ( n.z > 0.9 ) c = vec3( 0.115, 0.085, 0.05 ) * ( 0.8 + 0.4 * soft( vPlace.xy * 40.0 ) ); // the ground between the blades, in their shade
	gl_FragColor = vec4( c, 1.0 );
}
`;

/**
 * A field of grass on its slab of earth, bent by the wind in its vertex shader.
 *
 * @return {{group: Group, uniforms: Object}} Set `uniforms.uTime`, `uTurn` and `uKind` before drawing.
 */
export function createGrass() {

	const uniforms = { uTime: { value: 0 }, uBend: { value: 1.45 }, uKind: { value: 0 }, uTurn: { value: WIND_TURN } };
	const blades = new Mesh( fieldOfGrass(), new ShaderMaterial( { uniforms, vertexShader: GRASS_VERTEX, fragmentShader: GRASS_FRAGMENT, side: DoubleSide } ) );
	blades.frustumCulled = false;
	const soil = new Mesh( soilGeometry(), new ShaderMaterial( { vertexShader: SOIL_VERTEX, fragmentShader: SOIL_FRAGMENT } ) );
	const group = new Group();
	group.add( soil, blades );
	return { group, uniforms };

}

// --- leaves --------------------------------------------------------------------------------------

const LEAF = 0.15, TRAIL = 72, TRAIL_STEP = 0.045; // the length of a leaf, and how many places it remembers, how many seconds apart
let leafShape = null;

/**
 * One leaf lying in the xy plane with its tip towards +x: an oval blade that comes to a
 * point, cupped about its midrib and curled along its length, on a short stalk.
 *
 * @return {{position: BufferAttribute, uv: BufferAttribute, index: Array<number>}} Shared attributes; `uv` runs along from 0 to 1 and across from −1 to 1, and the stalk has negative u.
 */
function leafGeometry() {

	if ( leafShape ) return leafShape;
	const NU = 16, NV = 6, pos = [], uv = [], index = [];
	for ( let i = 0; i <= NU; i ++ ) for ( let j = 0; j <= NV; j ++ ) {

		const u = i / NU, v = j / NV * 2 - 1;
		const half = 0.62 * Math.pow( u, 0.55 ) * Math.pow( 1 - u, 0.95 );
		const y = v * half;
		pos.push( u - 0.5, y, 0.5 * Math.abs( y ) * Math.abs( y ) / 0.23 + 0.3 * ( u - 0.45 ) * ( u - 0.45 ) );
		uv.push( u, v );
		if ( i < NU && j < NV ) {

			const a = i * ( NV + 1 ) + j;
			index.push( a, a + NV + 1, a + NV + 2, a, a + NV + 2, a + 1 );

		}

	}

	const first = pos.length / 3; // the stalk, a thin strip that carries on the midrib
	for ( let i = 0; i <= 4; i ++ ) {

		const s = i / 4, x = - 0.5 - 0.22 * s, z = 0.3 * ( x + 0.05 ) * ( x + 0.05 ) + 0.03 * s * s, w = 0.012 - 0.004 * s;
		pos.push( x, - w, z, x, w, z );
		uv.push( - s - 0.01, - 1, - s - 0.01, 1 );
		if ( i < 4 ) index.push( first + 2 * i, first + 2 * i + 2, first + 2 * i + 3, first + 2 * i, first + 2 * i + 3, first + 2 * i + 1 );

	}

	leafShape = { position: new BufferAttribute( new Float32Array( pos ), 3 ), uv: new BufferAttribute( new Float32Array( uv ), 2 ), index };
	return leafShape;

}

const LEAF_VERTEX = /* glsl */`
attribute vec4 aPlace; // x, y, z, size
attribute vec4 aTurn; // quaternion
attribute float aFade;
varying vec3 vPlace;
varying vec2 vUv;
varying float vFade;
void main() {
	vec3 p = position * aPlace.w;
	p += 2.0 * cross( aTurn.xyz, cross( aTurn.xyz, p ) + aTurn.w * p );
	p += aPlace.xyz;
	vPlace = p;
	vUv = uv;
	vFade = aFade;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
}
`;

const leafFragment = ( color ) => /* glsl */`
varying vec3 vPlace;
varying vec2 vUv;
varying float vFade;
void main() {
	if ( vFade <= 0.003 ) discard;
	vec3 n = normalize( cross( dFdx( vPlace ), dFdy( vPlace ) ) );
	float lit = abs( dot( n, normalize( vec3( 0.36, 0.28, 0.89 ) ) ) );
	float u = vUv.x, v = abs( vUv.y );
	vec3 c = mix( ${ color }, vec3( 0.93, 0.66, 0.2 ), 0.55 * ( 1.0 - v ) * smoothstep( 0.0, 0.5, u ) );
	c = mix( c, vec3( 0.62, 0.27, 0.1 ), 0.5 * smoothstep( 0.55, 1.0, v ) ); // browner towards the edge
	// the midrib, and side veins that leave it at a slant
	float rib = 1.0 - smoothstep( 0.02, 0.09, v * ( 0.4 + u ) );
	float veins = abs( fract( ( u - 0.42 * v ) * 6.5 ) - 0.5 );
	rib = max( rib, 0.6 * ( 1.0 - smoothstep( 0.03, 0.09, veins ) ) * smoothstep( 0.05, 0.3, v ) );
	c *= 1.0 - 0.3 * rib;
	if ( u < 0.0 ) c = vec3( 0.5, 0.26, 0.1 );
	c *= 0.62 + 0.5 * lit;
	gl_FragColor = vec4( c * vFade, vFade );
}
`;

const _w = [ 0, 0 ];

/**
 * Leaves carried by the wind over a field from −bx to bx and −by to by. They drift at a
 * fraction of the wind's speed, sink slowly, rock and turn as they go, and come back
 * somewhere else once they have left the field. Each keeps a trail of where it has been.
 *
 * @param {number} count
 * @param {Object} [o]
 * @param {number} [o.bx=1]
 * @param {number} [o.by=1]
 * @param {number} [o.seed=1]
 * @param {string} [o.color] - The colour of the leaves' mesh.
 * @return {{mesh: Mesh, count: number, x: Float32Array, y: Float32Array, fade: Float32Array, trail: Float32Array, length: Int32Array, head: Int32Array, step: Function, reset: Function}}
 *     `step( h, t, kind, turn )` advances by `h` seconds at wind time `t`; `trail` holds
 *     `TRAIL` points per leaf as a ring that ends at `head` and has `length` valid points.
 */
export function createLeaves( count, { bx = 1, by = 1, seed = 1, color = '#E8743B' } = {} ) {

	const rnd = seededRandom( seed );
	const x = new Float32Array( count ), y = new Float32Array( count ), z = new Float32Array( count );
	const age = new Float32Array( count ), fade = new Float32Array( count ), yaw = new Float32Array( count ), phase = new Float32Array( count ), since = new Float32Array( count );
	const trail = new Float32Array( count * TRAIL * 2 ), length = new Int32Array( count ), head = new Int32Array( count );

	const shape = leafGeometry(), g = new InstancedBufferGeometry();
	g.setAttribute( 'position', shape.position );
	g.setAttribute( 'uv', shape.uv );
	g.setIndex( shape.index );
	const place = new InstancedBufferAttribute( new Float32Array( count * 4 ), 4 ).setUsage( DynamicDrawUsage );
	const turnAttr = new InstancedBufferAttribute( new Float32Array( count * 4 ), 4 ).setUsage( DynamicDrawUsage );
	const fadeAttr = new InstancedBufferAttribute( fade, 1 ).setUsage( DynamicDrawUsage );
	g.setAttribute( 'aPlace', place );
	g.setAttribute( 'aTurn', turnAttr );
	g.setAttribute( 'aFade', fadeAttr );
	g.instanceCount = count;
	const mesh = new Mesh( g, new ShaderMaterial( { vertexShader: LEAF_VERTEX, fragmentShader: leafFragment( glslColor( color ) ), side: DoubleSide, transparent: true, premultipliedAlpha: true } ) );
	mesh.frustumCulled = false;
	const sizes = new Float32Array( count );
	for ( let i = 0; i < count; i ++ ) sizes[ i ] = LEAF * ( 0.8 + 0.4 * rnd() );

	function spawn( i, fresh ) {

		x[ i ] = ( rnd() * 2 - 1 ) * bx * 0.95;
		y[ i ] = ( rnd() * 2 - 1 ) * by * 0.95;
		z[ i ] = 0.72 + 0.3 * rnd();
		age[ i ] = fresh ? 0 : 1; // the first leaves are already there when the figure appears
		yaw[ i ] = rnd() * Math.PI * 2;
		phase[ i ] = rnd() * Math.PI * 2;
		length[ i ] = 0;
		since[ i ] = TRAIL_STEP;

	}

	function write( i, t ) {

		const out = Math.max( Math.abs( x[ i ] ) - bx, Math.abs( y[ i ] ) - by );
		fade[ i ] = smoothstep( 0, 0.4, age[ i ] ) * ( 1 - smoothstep( 0.05, 0.22, out ) ) * smoothstep( 0.52, 0.6, z[ i ] );
		place.array[ 4 * i ] = x[ i ];
		place.array[ 4 * i + 1 ] = y[ i ];
		place.array[ 4 * i + 2 ] = z[ i ];
		place.array[ 4 * i + 3 ] = sizes[ i ] * ( 0.5 + 0.5 * fade[ i ] );
		// turned about the vertical, then rocked about its length and pitched nose up and down
		const hz = yaw[ i ] / 2, hx = 0.5 * 0.75 * Math.sin( 2.3 * t + phase[ i ] ), hy = 0.5 * ( 0.15 + 0.4 * Math.sin( 1.7 * t + 2 * phase[ i ] ) );
		const cz = Math.cos( hz ), sz = Math.sin( hz ), cx = Math.cos( hx ), sx = Math.sin( hx ), cy = Math.cos( hy ), sy = Math.sin( hy );
		const ax = cz * sx, ay = sz * sx, az = sz * cx, aw = cz * cx;
		turnAttr.array[ 4 * i ] = ax * cy - az * sy;
		turnAttr.array[ 4 * i + 1 ] = aw * sy + ay * cy;
		turnAttr.array[ 4 * i + 2 ] = ax * sy + az * cy;
		turnAttr.array[ 4 * i + 3 ] = aw * cy - ay * sy;

	}

	function step( h, t, kind, turn ) {

		for ( let i = 0; i < count; i ++ ) {

			const s = windAt( x[ i ], y[ i ], t, kind, turn, _w );
			// a falling leaf slips from side to side as it rocks
			const slip = 0.05 * s * Math.cos( 2.3 * t + phase[ i ] ), c = Math.cos( yaw[ i ] ), sn = Math.sin( yaw[ i ] );
			x[ i ] += h * ( 0.42 * _w[ 0 ] - slip * sn );
			y[ i ] += h * ( 0.42 * _w[ 1 ] + slip * c );
			z[ i ] -= h * 0.022 * ( 1.4 - s );
			yaw[ i ] += h * ( 0.5 + 0.9 * s ) * ( phase[ i ] > Math.PI ? 1 : - 1 );
			age[ i ] += h;
			since[ i ] += h;
			if ( since[ i ] >= TRAIL_STEP ) {

				since[ i ] -= TRAIL_STEP;
				head[ i ] = ( head[ i ] + 1 ) % TRAIL;
				const k = ( i * TRAIL + head[ i ] ) * 2;
				trail[ k ] = x[ i ];
				trail[ k + 1 ] = y[ i ];
				if ( length[ i ] < TRAIL ) length[ i ] ++;

			}

			write( i, t );
			if ( age[ i ] > 1 && fade[ i ] <= 0 ) {

				spawn( i, true );
				write( i, t );

			}

		}

		place.needsUpdate = turnAttr.needsUpdate = fadeAttr.needsUpdate = true;

	}

	function reset() {

		for ( let i = 0; i < count; i ++ ) {

			spawn( i, false );
			write( i, 0 );

		}

		place.needsUpdate = turnAttr.needsUpdate = fadeAttr.needsUpdate = true;

	}

	reset();
	return { mesh, count, x, y, fade, trail, length, head, step, reset };

}

// --- drawing in 2D -------------------------------------------------------------------------------

/**
 * A rectangle of the figure that a field from −bx to bx and −by to by is drawn in.
 *
 * @typedef {Object} Panel
 * @property {number} x - Left edge, CSS pixels.
 * @property {number} y - Top edge.
 * @property {number} w
 * @property {number} h
 * @property {number} bx - Half the field's width in its own units.
 * @property {number} by
 */

/**
 * Draws the wind as a lattice of arrows, each centred on the place it describes and as
 * long as the wind there is fast, in one path.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Panel} panel
 * @param {number} nx - Arrows across.
 * @param {number} ny - Arrows down.
 * @param {number} t - Wind time.
 * @param {number} kind
 * @param {number} turn
 * @param {string} color
 * @param {number} [width=1.6] - Line width in CSS pixels.
 * @param {number} [fit=1.2] - Length of the arrow for the fastest wind, in cells of the lattice.
 */
export function drawWind( ctx, panel, nx, ny, t, kind, turn, color, width = 1.6, fit = 1.2 ) {

	const cw = panel.w / nx, ch = panel.h / ny, reach = Math.min( cw, ch ) * fit;
	ctx.beginPath();
	for ( let j = 0; j < ny; j ++ ) for ( let i = 0; i < nx; i ++ ) {

		const X = panel.x + ( i + 0.5 ) * cw, Y = panel.y + ( j + 0.5 ) * ch;
		const s = windAt( ( ( i + 0.5 ) / nx * 2 - 1 ) * panel.bx, ( 1 - ( j + 0.5 ) / ny * 2 ) * panel.by, t, kind, turn, _w );
		if ( s < 1e-3 ) continue;
		const dx = _w[ 0 ] / s, dy = - _w[ 1 ] / s, len = s * reach;
		const x0 = X - dx * len / 2, y0 = Y - dy * len / 2, x1 = X + dx * len / 2, y1 = Y + dy * len / 2;
		const hl = Math.min( len * 0.42, Math.min( cw, ch ) * 0.3 ), hx = - dx * hl, hy = - dy * hl;
		ctx.moveTo( x0, y0 );
		ctx.lineTo( x1, y1 );
		ctx.moveTo( x1 + hx * 0.82 - hy * 0.57, y1 + hy * 0.82 + hx * 0.57 );
		ctx.lineTo( x1, y1 );
		ctx.lineTo( x1 + hx * 0.82 + hy * 0.57, y1 + hy * 0.82 - hx * 0.57 );

	}

	ctx.lineWidth = width;
	ctx.strokeStyle = color;
	ctx.stroke();

}

/**
 * Draws every leaf as a marker: a dot where it is and a line, fading towards its older
 * end, along the path it has taken.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Panel} panel
 * @param {Object} leaves - From `createLeaves`.
 * @param {string} color
 * @param {number} [dot=3.4] - Radius of the dot in CSS pixels.
 */
export function drawLeafTrails( ctx, panel, leaves, color, dot = 3.4 ) {

	const kx = panel.w / ( 2 * panel.bx ), ky = panel.h / ( 2 * panel.by ), ox = panel.x + panel.w / 2, oy = panel.y + panel.h / 2;
	const BANDS = 6;
	ctx.save();
	ctx.beginPath();
	ctx.rect( panel.x, panel.y, panel.w, panel.h );
	ctx.clip();
	ctx.strokeStyle = color;
	ctx.fillStyle = color;
	ctx.lineWidth = 1.8;
	for ( let i = 0; i < leaves.count; i ++ ) {

		const n = leaves.length[ i ], f = leaves.fade[ i ];
		if ( f <= 0 ) continue;
		// from the oldest point to the newest, in bands of rising opacity
		for ( let b = 0; b < BANDS; b ++ ) {

			const from = Math.floor( n * b / BANDS ), to = Math.min( n - 1, Math.floor( n * ( b + 1 ) / BANDS ) );
			if ( to <= from ) continue;
			ctx.beginPath();
			for ( let k = from; k <= to; k ++ ) {

				const at = ( i * TRAIL + ( leaves.head[ i ] - ( n - 1 - k ) + TRAIL * 2 ) % TRAIL ) * 2;
				const X = ox + leaves.trail[ at ] * kx, Y = oy - leaves.trail[ at + 1 ] * ky;
				k === from ? ctx.moveTo( X, Y ) : ctx.lineTo( X, Y );

			}

			if ( b === BANDS - 1 ) ctx.lineTo( ox + leaves.x[ i ] * kx, oy - leaves.y[ i ] * ky );
			ctx.globalAlpha = f * 0.75 * ( b + 1 ) / BANDS;
			ctx.stroke();

		}

		ctx.globalAlpha = f;
		ctx.beginPath();
		ctx.arc( ox + leaves.x[ i ] * kx, oy - leaves.y[ i ] * ky, dot, 0, Math.PI * 2 );
		ctx.fill();

	}

	ctx.restore();

}
