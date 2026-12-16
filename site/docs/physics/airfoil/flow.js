// Seeing the flow: the air round a wing and a plate, then wind made visible by a field of
// grass, by leaves carried along, by arrows and by colour.
import {
	BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry,
	Mesh, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2
} from 'naz.js';
import { Figure, Orbit, getStage, palette, withAlpha, label, labelSize, smoothstep, clamp, logLerp } from 'naz.js/explain';
import { AirfoilFlow, FluidGrid, ROCKET, glslColormap, glslPressureMap, colormap } from 'naz.js/explain/sim';

// --- the wind ------------------------------------------------------------------------------------

const BASE_TURN = 0.35; // the mean direction of the gusty wind, radians from +x

/**
 * The wind over the ground as GLSL, `vec2 wind( vec2 p, float t )`, reading the uniforms
 * `uKind` (0 gusty, 1 steady) and `uTurn` (mean direction). `wind` below is the same in JS.
 */
const WIND_GLSL = /* glsl */`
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
function wind( x, y, t, kind, turn, out ) {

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

/**
 * A small repeatable random number generator.
 *
 * @param {number} seed
 * @return {function():number} Returns numbers from 0 up to 1.
 */
function random( seed ) {

	let a = seed >>> 0;
	return () => {

		a = ( a + 0x6D2B79F5 ) >>> 0;
		let t = a;
		t = Math.imul( t ^ ( t >>> 15 ), t | 1 );
		t ^= t + Math.imul( t ^ ( t >>> 7 ), t | 61 );
		return ( ( t ^ ( t >>> 14 ) ) >>> 0 ) / 4294967296;

	};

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

	const count = GRASS_SIDE * GRASS_SIDE, rnd = random( 7 );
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
function createGrass() {

	const uniforms = { uTime: { value: 0 }, uBend: { value: 1.45 }, uKind: { value: 0 }, uTurn: { value: BASE_TURN } };
	const blades = new Mesh( fieldOfGrass(), new ShaderMaterial( { uniforms, vertexShader: GRASS_VERTEX, fragmentShader: GRASS_FRAGMENT, side: DoubleSide } ) );
	blades.frustumCulled = false;
	const soil = new Mesh( soilGeometry(), new ShaderMaterial( { vertexShader: SOIL_VERTEX, fragmentShader: SOIL_FRAGMENT } ) );
	const group = new Group();
	group.add( soil, blades );
	return { group, uniforms };

}

// --- leaves --------------------------------------------------------------------------------------

const LEAF = 0.15, TRAIL = 72, TRAIL_STEP = 0.045;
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

const _w = [ 0, 0 ], DOTS = [ 1.5, 3 ], SPEED_COLOR = colormap( ROCKET );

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
function createLeaves( count, { bx = 1, by = 1, seed = 1, color = '#E8743B' } = {} ) {

	const rnd = random( seed );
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

			const s = wind( x[ i ], y[ i ], t, kind, turn, _w );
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
function drawArrows( ctx, panel, nx, ny, t, kind, turn, color, width = 1.6, fit = 1.2 ) {

	const cw = panel.w / nx, ch = panel.h / ny, reach = Math.min( cw, ch ) * fit;
	ctx.beginPath();
	for ( let j = 0; j < ny; j ++ ) for ( let i = 0; i < nx; i ++ ) {

		const X = panel.x + ( i + 0.5 ) * cw, Y = panel.y + ( j + 0.5 ) * ch;
		const s = wind( ( ( i + 0.5 ) / nx * 2 - 1 ) * panel.bx, ( 1 - ( j + 0.5 ) / ny * 2 ) * panel.by, t, kind, turn, _w );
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

/** Outlines, in dots where there is room for them, the small square of the field that each arrow of a lattice speaks for. */
function drawCells( ctx, panel, nx, ny, color ) {

	const cw = panel.w / nx, ch = panel.h / ny, m = Math.min( cw, ch ) * 0.1, roomy = cw > 14;
	ctx.save();
	if ( roomy ) ctx.setLineDash( DOTS );
	ctx.lineWidth = roomy ? 1 : 0.6;
	ctx.strokeStyle = color;
	ctx.beginPath();
	for ( let j = 0; j < ny; j ++ ) for ( let i = 0; i < nx; i ++ ) ctx.rect( panel.x + i * cw + m, panel.y + j * ch + m, cw - 2 * m, ch - 2 * m );
	ctx.stroke();
	ctx.restore();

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
function drawMarkers( ctx, panel, leaves, color, dot = 3.4 ) {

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

/**
 * Fades the edges of a rectangle of the figure to nothing, so that what runs off it
 * dissolves. The gradients are kept in `cache` and made again only when the size changes.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} cache - Any object kept between frames.
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {number} m - Width of the fade, CSS pixels.
 */
function fadeEdges( ctx, cache, x, y, w, h, m ) {

	if ( cache.x !== x || cache.y !== y || cache.w !== w || cache.h !== h || cache.m !== m ) {

		cache.x = x;
		cache.y = y;
		cache.w = w;
		cache.h = h;
		cache.m = m;
		const ramp = ( x0, y0, x1, y1 ) => {

			const g = ctx.createLinearGradient( x0, y0, x1, y1 );
			for ( let i = 0; i <= 10; i ++ ) g.addColorStop( i / 10, `rgba(0,0,0,${ 1 - smoothstep( 0, 1, i / 10 ) })` );
			return g;

		};

		cache.g = [ ramp( x, 0, x + m, 0 ), ramp( x + w, 0, x + w - m, 0 ), ramp( 0, y, 0, y + m ), ramp( 0, y + h, 0, y + h - m ) ];

	}

	ctx.save();
	ctx.globalCompositeOperation = 'destination-out';
	ctx.fillStyle = cache.g[ 0 ];
	ctx.fillRect( x - 1, y - 1, m + 1, h + 2 );
	ctx.fillStyle = cache.g[ 1 ];
	ctx.fillRect( x + w - m, y - 1, m + 1, h + 2 );
	ctx.fillStyle = cache.g[ 2 ];
	ctx.fillRect( x - 1, y - 1, w + 2, m + 1 );
	ctx.fillStyle = cache.g[ 3 ];
	ctx.fillRect( x - 1, y + h - m, w + 2, m + 1 );
	ctx.restore();

}

/**
 * Draws the scale of colours for speed, from slow to fast, as a rounded bar with a word at
 * each end. Its gradient is kept in `cache` and made again only when the bar moves.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} cache - Any object kept between frames.
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 */
function speedBar( ctx, cache, x, y, w, h ) {

	if ( cache.x !== x || cache.w !== w ) {

		cache.x = x;
		cache.w = w;
		cache.gradient = ctx.createLinearGradient( x, 0, x + w, 0 );
		for ( let i = 0; i <= 14; i ++ ) cache.gradient.addColorStop( i / 14, SPEED_COLOR( i / 14 ) );
		cache.slow = { size: 15, align: 'right', color: palette().muted, halo: 0 };
		cache.fast = { size: 15, align: 'left', color: palette().muted, halo: 0 };

	}

	ctx.fillStyle = cache.gradient;
	ctx.beginPath();
	ctx.roundRect( x, y, w, h, 3 );
	ctx.fill();
	cache.slow.size = cache.fast.size = labelSize( 15 );
	label( ctx, 'slow', x - 7, y + h / 2, cache.slow );
	label( ctx, 'fast', x + w + 7, y + h / 2, cache.fast );

}

/** The slider that slows the wind's clock down or speeds it up, the same in every grass figure. */
function timeSlider( fig, element ) {

	return fig.slider( element, 'speed', { label: 'Speed of time', format: ( t ) => `${ ( t * 2 ).toFixed( 1 ) } times`, color: palette().muted } );

}

// --- the figures ---------------------------------------------------------------------------------

/**
 * The flow round a wing section, shown as pressure with markers released in rows upstream.
 */
function wingFigure( container, angleEl ) {

	const P = palette();
	const flow = new AirfoilFlow( { reynolds: 1000, angle: 4 * Math.PI / 180, radial: 72, around: 128 } );
	const N = flow.ns * flow.nt;

	const geometry = new BufferGeometry(), pos = new Float32Array( N * 3 );
	for ( let k = 0; k < N; k ++ ) {

		pos[ 3 * k ] = flow.x[ k ];
		pos[ 3 * k + 1 ] = flow.y[ k ];

	}

	geometry.setAttribute( 'position', new BufferAttribute( pos, 3 ) );
	const pressure = new BufferAttribute( new Float32Array( N ), 1 ).setUsage( DynamicDrawUsage );
	geometry.setAttribute( 'pressure', pressure );
	geometry.setIndex( new BufferAttribute( flow.triangles(), 1 ) );
	const material = new ShaderMaterial( {
		vertexShader: /* glsl */`
			attribute float pressure;
			varying float vPressure;
			void main() {
				vPressure = pressure;
				gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
			}`,
		fragmentShader: /* glsl */`
			varying float vPressure;
			${ glslPressureMap( P.c5, P.c3 ) }
			void main() {
				gl_FragColor = pressureColor( vPressure * 1.7, 0.2, 0.4, 1.0 );
				#include <colorspace_fragment>
				gl_FragColor.rgb *= gl_FragColor.a;
			}`,
		transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false, side: DoubleSide
	} );
	const scene = new Scene(), group = new Group(), mesh = new Mesh( geometry, material );
	mesh.frustumCulled = false;
	mesh.position.set( - 0.25, 0, 0 );
	group.position.set( 0.25, 0, 0 ); // the wing pitches about its quarter chord, and the wind stays level
	group.add( mesh );
	scene.add( group );
	const camera = new OrthographicCamera( - 1, 1, 1, - 1, - 1, 1 );
	const wing = flow.surface();

	// markers: rows released together upstream, and a few that the reader drops
	const ROWS = 4, RAKE = 15, FREE = 24, COUNT = ROWS * RAKE + FREE, LIFE = 3.6, KEEP = 56, SAMPLE = 0.03;
	const ms = new Float64Array( COUNT ), mt = new Float64Array( COUNT ), mx = new Float32Array( COUNT ), my = new Float32Array( COUNT );
	const age = new Float32Array( COUNT ).fill( LIFE * 2 ), since = new Float32Array( COUNT );
	const trail = new Float32Array( COUNT * KEEP * 2 ), length = new Int32Array( COUNT ), head = new Int32Array( COUNT );
	const vel = [ 0, 0 ];
	let nextFree = 0;

	function release( m, x, y, at ) {

		const g = flow.locate( x, y );
		if ( ! g ) return false;
		ms[ m ] = g.s;
		mt[ m ] = g.t;
		mx[ m ] = x;
		my[ m ] = y;
		age[ m ] = at;
		length[ m ] = 0;
		since[ m ] = SAMPLE;
		return true;

	}

	function releaseRow( row, at ) {

		const ca = Math.cos( flow.angle ), sa = Math.sin( flow.angle );
		for ( let k = 0; k < RAKE; k ++ ) {

			// the rake stands across the wind, which meets the wing at the angle of attack
			const across = - 0.56 + 1.12 * k / ( RAKE - 1 ) + 0.013;
			release( row * RAKE + k, 0.25 - 1.02 * ca - across * sa, - 1.02 * sa + across * ca, at );

		}

	}

	function restart() {

		for ( let r = 0; r < ROWS; r ++ ) releaseRow( r, - r * LIFE / ROWS );
		for ( let m = ROWS * RAKE; m < COUNT; m ++ ) age[ m ] = LIFE * 2;

	}

	function move( dt ) {

		for ( let m = 0; m < COUNT; m ++ ) {

			if ( age[ m ] >= LIFE ) {

				if ( m < ROWS * RAKE && m % RAKE === 0 ) releaseRow( m / RAKE, age[ m ] - LIFE );
				continue;

			}

			age[ m ] += dt;
			if ( age[ m ] < 0 ) continue;
			flow.gridVelocity( ms[ m ], mt[ m ], vel ); // a midpoint step in the grid's own coordinates
			flow.gridVelocity( ms[ m ] + 0.5 * dt * vel[ 0 ], mt[ m ] + 0.5 * dt * vel[ 1 ], vel );
			ms[ m ] = Math.max( 0, ms[ m ] + dt * vel[ 0 ] );
			mt[ m ] += dt * vel[ 1 ];
			const p = flow.position( ms[ m ], mt[ m ] );
			mx[ m ] = p.x;
			my[ m ] = p.y;
			since[ m ] += dt;
			if ( since[ m ] >= SAMPLE ) {

				since[ m ] = 0;
				head[ m ] = ( head[ m ] + 1 ) % KEEP;
				const k = ( m * KEEP + head[ m ] ) * 2;
				trail[ k ] = p.x;
				trail[ k + 1 ] = p.y;
				if ( length[ m ] < KEEP ) length[ m ] ++;

			}

		}

	}

	// from the wing's coordinates to the figure, through the pitch about the quarter chord
	const view = { ca: 1, sa: 0, left: 0, span: 2.7, halfH: 1, W: 1, H: 1, X: 0, Y: 0 };
	function toScreen( x, y ) {

		const rx = 0.25 + ( x - 0.25 ) * view.ca - y * view.sa, ry = ( x - 0.25 ) * view.sa + y * view.ca;
		view.X = ( rx - view.left ) / view.span * view.W;
		view.Y = ( view.halfH - ry ) / ( 2 * view.halfH ) * view.H;

	}

	const edges = {};
	restart();

	const fig = new Figure( container, {
		aspect: 2,
		animated: true,
		exclusive: true,
		label: 'Air flowing round a wing section, coloured by pressure, with markers carried along by the flow',
		params: { angle: flow.angle },
		onParam( f, key, value ) {

			if ( key === 'angle' ) flow.angle = value; // the wind far away turns at once and the flow near the wing follows

		},
		pointer( f, type, x, y ) {

			if ( type !== 'down' ) return;
			// back from the figure to the wing's coordinates
			const rx = view.left + x / view.W * view.span - 0.25, ry = view.halfH - y / view.H * 2 * view.halfH;
			if ( release( ROWS * RAKE + nextFree, 0.25 + rx * view.ca + ry * view.sa, - rx * view.sa + ry * view.ca, 0 ) ) nextFree = ( nextFree + 1 ) % FREE;

		},
		update( f, dt ) {

			const before = flow.time;
			flow.advance( dt * 0.6, 10 );
			move( flow.time - before );

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height;
			view.W = W;
			view.H = H;
			view.halfH = view.span / 2 * H / W;
			view.left = 0.62 - view.span / 2;
			view.ca = Math.cos( - flow.angle );
			view.sa = Math.sin( - flow.angle );
			camera.left = view.left;
			camera.right = view.left + view.span;
			camera.top = view.halfH;
			camera.bottom = - view.halfH;
			camera.updateProjectionMatrix();
			group.rotation.z = - flow.angle;

			const p = flow.field( 'pressure' ), a = pressure.array;
			for ( let k = 0; k < N; k ++ ) a[ k ] = p[ k ];
			pressure.needsUpdate = true;
			f.renderScene( scene, camera );

			const fine = clamp( W / 700, 0.6, 1 );
			ctx.lineWidth = 1.3 * fine;
			ctx.strokeStyle = P.ink;
			ctx.fillStyle = P.ink;
			for ( let m = 0; m < COUNT; m ++ ) {

				if ( age[ m ] < 0 || age[ m ] >= LIFE ) continue;
				const alpha = smoothstep( 0, 0.15, age[ m ] ) * ( 1 - smoothstep( LIFE - 0.5, LIFE, age[ m ] ) ), n = length[ m ];
				if ( n > 1 ) {

					ctx.beginPath();
					for ( let k = 0; k < n; k ++ ) {

						const at = ( m * KEEP + ( head[ m ] - ( n - 1 - k ) + KEEP * 2 ) % KEEP ) * 2;
						toScreen( trail[ at ], trail[ at + 1 ] );
						k === 0 ? ctx.moveTo( view.X, view.Y ) : ctx.lineTo( view.X, view.Y );

					}

					toScreen( mx[ m ], my[ m ] );
					ctx.lineTo( view.X, view.Y );
					ctx.globalAlpha = 0.42 * alpha;
					ctx.stroke();

				}

				toScreen( mx[ m ], my[ m ] );
				ctx.globalAlpha = alpha;
				ctx.beginPath();
				ctx.arc( view.X, view.Y, 2.3 * fine, 0, Math.PI * 2 );
				ctx.fill();

			}

			ctx.globalAlpha = 1;
			ctx.beginPath();
			for ( let i = 0; i < wing.length; i += 2 ) {

				toScreen( wing[ i ], wing[ i + 1 ] );
				i === 0 ? ctx.moveTo( view.X, view.Y ) : ctx.lineTo( view.X, view.Y );

			}

			ctx.closePath();
			ctx.fillStyle = P.c0;
			ctx.fill();
			ctx.strokeStyle = P.ink;
			ctx.lineWidth = 1.6;
			ctx.stroke();
			fadeEdges( ctx, edges, 0, 0, W, H, W * 0.07 );

		}
	} );
	fig.slider( angleEl, 'angle', { label: 'Angle of attack', map: ( t ) => t * 10 * Math.PI / 180, unmap: ( a ) => a / ( 10 * Math.PI / 180 ), format: ( t ) => `${ ( t * 10 ).toFixed( 1 ) } degrees`, color: P.c0 } );
	return fig;

}

/**
 * The flow past a plate held square to the wind, coloured by speed, with an arrow for the
 * velocity at every point of a lattice.
 */
function plateFigure( container, viscosityEl ) {

	const P = palette(), stage = getStage();
	const fluid = new FluidGrid( {
		renderer: stage.renderer,
		nx: 384, ny: 128,
		boundaryX: 'channel', boundaryY: 'slip',
		viscosity: 1e-2, maxSpeed: 2.5, pressureIterations: 8, // made with the largest viscosity the slider reaches, so the step is safe for all of them
		glsl: {
			solid: 'float solid( vec2 p ) { return abs( p.x - 0.78 ) < 0.035 && abs( p.y - 0.5 ) < 0.095 ? 1.0 : 0.0; }',
			init: 'vec4 init( vec2 p ) { return vec4( 1.0, 0.0, 0.0, 0.0 ); }',
			// a breath of unevenness in the wind, without which a perfectly even wake would never start to swing
			inflow: 'vec2 inflow( float y, float t ) { return vec2( 1.0, 0.02 * sin( 1.3 * t ) ); }'
		}
	} );
	const viscosity = ( t ) => logLerp( 1.5e-4, 1e-2, t );
	fluid.viscosity = viscosity( 0.3 );

	const scene = new Scene();
	const plane = new Mesh( new PlaneGeometry( fluid.width, fluid.height ), fluid.displayMaterial( { mode: 'speed', range: 2.1 } ) );
	plane.position.set( fluid.width / 2, fluid.height / 2, 0 );
	scene.add( plane );

	// arrows that read the velocity straight from the simulation's texture
	const NX = 45, NY = 15, quad = new InstancedBufferGeometry(); // the finest lattice; a narrow figure draws fewer arrows
	quad.setAttribute( 'position', new BufferAttribute( new Float32Array( [ - 1, - 1, 0, 1, - 1, 0, 1, 1, 0, - 1, 1, 0 ] ), 3 ) );
	quad.setIndex( [ 0, 1, 2, 0, 2, 3 ] );
	const cells = new InstancedBufferAttribute( new Float32Array( NX * NY * 2 ), 2 );
	quad.setAttribute( 'aCell', cells );
	const arrowUniforms = { uState: { value: null }, uDomain: { value: new Vector2( fluid.width, fluid.height ) }, uReach: { value: 1 }, uPixel: { value: 1 } };
	let across = 0;
	function lattice( nx ) {

		if ( nx === across ) return;
		across = nx;
		const ny = nx / 3;
		for ( let j = 0, k = 0; j < ny; j ++ ) for ( let i = 0; i < nx; i ++, k ++ ) {

			cells.array[ 2 * k ] = ( i + 0.5 ) / nx * fluid.width;
			cells.array[ 2 * k + 1 ] = ( j + 0.5 ) / ny * fluid.height;

		}

		cells.needsUpdate = true;
		quad.instanceCount = nx * ny;
		arrowUniforms.uReach.value = fluid.width / nx * 0.62;

	}

	lattice( NX );
	const arrows = new Mesh( quad, new ShaderMaterial( {
		uniforms: arrowUniforms,
		vertexShader: /* glsl */`
			precision highp sampler2D;
			attribute vec2 aCell;
			uniform sampler2D uState;
			uniform vec2 uDomain;
			uniform float uReach, uPixel;
			varying vec2 vAt; // pixels along and across the arrow, from its middle
			varying float vHalf;
			void main() {
				vec2 v = texture2D( uState, aCell / uDomain ).rg;
				float speed = length( v );
				vec2 d = speed > 1e-4 ? v / speed : vec2( 1.0, 0.0 );
				float half_ = min( speed, 1.6 ) * uReach * 0.5;
				vec2 local = position.xy * vec2( half_ + 3.0 * uPixel, 5.0 * uPixel );
				vAt = local / uPixel;
				vHalf = half_ / uPixel;
				gl_Position = projectionMatrix * modelViewMatrix * vec4( aCell + d * local.x + vec2( - d.y, d.x ) * local.y, 0.0, 1.0 );
			}`,
		fragmentShader: /* glsl */`
			varying vec2 vAt;
			varying float vHalf;
			float toSegment( vec2 p, vec2 a, vec2 b ) {
				vec2 ab = b - a;
				return length( p - a - ab * clamp( dot( p - a, ab ) / max( dot( ab, ab ), 1e-6 ), 0.0, 1.0 ) );
			}
			void main() {
				vec2 p = vec2( vAt.x, abs( vAt.y ) );
				float head = min( 3.6, vHalf * 0.9 );
				float d = min( toSegment( p, vec2( - vHalf, 0.0 ), vec2( vHalf, 0.0 ) ), toSegment( p, vec2( vHalf, 0.0 ), vec2( vHalf - head, head * 0.75 ) ) );
				float a = 0.8 * ( 1.0 - smoothstep( 0.45, 1.35, d ) ) * smoothstep( 0.3, 1.6, vHalf );
				gl_FragColor = vec4( a );
			}`,
		transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false, side: DoubleSide
	} ) );
	arrows.frustumCulled = false;
	arrows.renderOrder = 2;
	scene.add( arrows );
	const camera = new OrthographicCamera( 0, fluid.width, fluid.height, 0, - 1, 1 );
	const edges = {}, bar = {}, unable = { color: P.c5 };

	const fig = new Figure( container, {
		aspect: 2.6,
		animated: true,
		resettable: true,
		exclusive: true,
		label: 'Air flowing past a plate held square to the wind, coloured by speed, with arrows showing its velocity',
		params: { viscosity: 0.3 },
		onParam( f, key, value ) {

			if ( key === 'viscosity' ) fluid.viscosity = viscosity( value );

		},
		update( f, dt ) {

			fluid.advance( dt, 0.55 );

		},
		reset() {

			fluid.reset();

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height;
			if ( ! fluid.supported ) {

				label( ctx, 'This device cannot run the simulation.', W / 2, H / 2, unable );
				return;

			}

			// the field keeps its own proportions, three to one, above a strip for the scale of colours
			const fw = W, fh = W / 3, k = fw / fluid.width;
			lattice( W < 420 ? 27 : W < 560 ? 36 : NX );
			arrowUniforms.uState.value = fluid.texture;
			arrowUniforms.uPixel.value = 1 / k;
			f.renderScene( scene, camera, 0, 0, fw, fh );
			ctx.fillStyle = '#8D8D8D';
			ctx.strokeStyle = P.ink;
			ctx.lineWidth = 1.5;
			ctx.beginPath();
			ctx.rect( ( 0.78 - 0.035 ) * k, fh - ( 0.5 + 0.095 ) * k, 0.07 * k, 0.19 * k );
			ctx.fill();
			ctx.stroke();
			fadeEdges( ctx, edges, 0, 0, fw, fh, W * 0.035 );

			const bw = Math.min( 240, W * 0.42 ), bh = 9;
			speedBar( ctx, bar, ( W - bw ) / 2, fh + ( H - fh - bh ) / 2, bw, bh );

		}
	} );
	fig.slider( viscosityEl, 'viscosity', { label: 'Viscosity', format: ( t ) => t < 0.34 ? 'thin' : t < 0.67 ? 'thicker' : 'thick', color: P.ink } );
	return fig;

}

/** The field of grass seen in perspective from any side, with leaves blowing over it. */
function grassFigure( container, timeEl ) {

	const P = palette();
	const grass = createGrass(), leaves = createLeaves( 30, { bx: 1.8, by: 1.8, seed: 3, color: P.c1 } ); // the leaves come and go beyond the field, where the figure fades
	const scene = new Scene(), root = new Group();
	root.add( grass.group, leaves.mesh );
	scene.add( root );
	const camera = new PerspectiveCamera( 19.5, 1, 1, 40 );
	camera.position.set( 0, 0, 9.4 );
	const control = new Orbit( { yaw: 0.55, pitch: - 1.02, pitchLimits: [ - 1.47, 0 ], up: 'z' } );
	const edges = {}, sky = { key: 0, gradient: null };

	const fig = new Figure( container, {
		aspect: 1.25,
		animated: true,
		control,
		fixedStep: 1 / 60,
		label: 'A field of grass bending in a gusty wind, with leaves carried over it; drag to look from another side',
		params: { speed: 0.5 },
		setup( f ) {

			f.state.t = 0;

		},
		step( f, h ) {

			const dt = h * f.params.speed * 2;
			f.state.t += dt;
			leaves.step( dt, f.state.t, 0, BASE_TURN );

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height;
			if ( sky.key !== H ) {

				sky.key = H;
				sky.gradient = ctx.createLinearGradient( 0, 0, 0, H );
				sky.gradient.addColorStop( 0, '#C9D6E6' );
				sky.gradient.addColorStop( 0.55, '#E4EAF1' );
				sky.gradient.addColorStop( 1, P.paper );

			}

			ctx.fillStyle = sky.gradient;
			ctx.fillRect( 0, 0, W, H );
			camera.aspect = W / H;
			camera.fov = W / H < 1.1 ? 19.5 * 1.1 * H / W : 19.5; // keep the whole field in a narrow figure
			camera.updateProjectionMatrix();
			root.quaternion.copy( control.quaternion );
			root.position.set( 0, - 0.22, 0 );
			grass.uniforms.uTime.value = f.state.t;
			f.renderScene( scene, camera );
			fadeEdges( ctx, edges, 0, 0, W, H, Math.min( W, H ) * 0.09 );

		}
	} );
	timeSlider( fig, timeEl );
	return fig;

}

/**
 * The grass seen from straight above beside a drawing of the same wind.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} timeEl
 * @param {string} kind - What the right half shows: 'arrows', 'cells', 'paths' or 'speed'.
 * @param {string} description - For screen readers.
 * @return {Figure}
 */
function fieldFigure( container, timeEl, kind, description ) {

	const P = palette();
	const HALF = 1.3; // the view reaches a little past the field, whose blades lean out over its edge
	const grass = createGrass(), leaves = createLeaves( kind === 'paths' ? 9 : 6, { seed: kind.length * 7 + 2, color: P.c1 } );
	const scene = new Scene();
	scene.add( grass.group, leaves.mesh );
	const camera = new OrthographicCamera( - HALF, HALF, HALF, - HALF, 0.1, 10 );
	camera.position.set( 0, 0, 5 );

	let mapScene = null, mapUniforms = null;
	if ( kind === 'speed' ) {

		mapUniforms = { uTime: { value: 0 }, uKind: { value: 0 }, uTurn: { value: BASE_TURN } };
		mapScene = new Scene();
		mapScene.add( new Mesh( new PlaneGeometry( 2, 2 ), new ShaderMaterial( {
			uniforms: mapUniforms,
			vertexShader: 'varying vec2 vPlace; void main() { vPlace = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
			fragmentShader: /* glsl */`
				uniform float uTime;
				varying vec2 vPlace;
				${ WIND_GLSL }
				${ glslColormap( 'speedColor', ROCKET ) }
				void main() {
					vec2 e = smoothstep( 1.0, 0.9, abs( vPlace ) );
					gl_FragColor = vec4( speedColor( length( wind( vPlace, uTime ) ) ), e.x * e.y );
					#include <colorspace_fragment>
					gl_FragColor.rgb *= gl_FragColor.a;
				}`,
			transparent: true, premultipliedAlpha: true, depthTest: false
		} ) ) );

	}

	const edges = {}, bar = {}, divider = withAlpha( P.ink, 0.28 ), cellColor = withAlpha( P.c4, 0.75 ), arrowColor = kind === 'paths' ? withAlpha( P.c2, 0.3 ) : P.c2;
	const panel = { x: 0, y: 0, w: 1, h: 1, bx: 1, by: 1 };
	const LATTICE = kind === 'cells' ? 14 : 20;

	const fig = new Figure( container, {
		aspect: 2,
		animated: true,
		fixedStep: 1 / 60,
		label: description,
		params: { speed: 0.5 },
		setup( f ) {

			f.state.t = 0;

		},
		step( f, h ) {

			const dt = h * f.params.speed * 2;
			f.state.t += dt;
			leaves.step( dt, f.state.t, 0, BASE_TURN );

		},
		draw( f, ctx ) {

			// the squares sit at the top, small enough for the field's corner to clear the button below it
			const W = f.width, H = f.height, s = Math.min( H * 0.95, W / 2, ( H - 46 ) * HALF / ( HALF + 1 ) * 2 ), t = f.state.t;
			const lx = W / 4 - s / 2, rx = W * 3 / 4 - s / 2, top = 0;
			grass.uniforms.uTime.value = t;
			f.renderScene( scene, camera, lx, top, s, s );
			fadeEdges( ctx, edges, lx, top, s, s, s * 0.07 );

			ctx.fillStyle = divider;
			ctx.fillRect( W / 2 - 0.5, s * 0.08, 1, s * 0.84 );

			// the field's own square inside the right half, on the same scale as the grass
			panel.w = panel.h = s / HALF;
			panel.x = rx + ( s - panel.w ) / 2;
			panel.y = top + ( s - panel.h ) / 2;
			const fine = s / 350;
			if ( kind === 'speed' ) {

				mapUniforms.uTime.value = t;
				f.renderScene( mapScene, camera, rx, top, s, s );
				const bw = panel.w * 0.7, bh = Math.max( 6, 9 * fine );
				speedBar( ctx, bar, panel.x + ( panel.w - bw ) / 2, panel.y + panel.h + ( top + s - panel.y - panel.h - bh ) / 2, bw, bh );
				return;

			}

			if ( kind === 'cells' ) drawCells( ctx, panel, LATTICE, LATTICE, cellColor );
			drawArrows( ctx, panel, LATTICE, LATTICE, t, 0, BASE_TURN, arrowColor, Math.max( 1.1, 1.7 * fine ), kind === 'cells' ? 0.74 : 1.2 );
			if ( kind === 'paths' ) drawMarkers( ctx, panel, leaves, P.c1, Math.max( 2.2, 3 * fine ) );

		}
	} );
	timeSlider( fig, timeEl );
	return fig;

}

/** A steady wind over a wide field, as arrows that stand still and markers that move through them. */
function steadyFigure( container, timeEl, turnEl ) {

	const P = palette();
	const leaves = createLeaves( 16, { bx: 2, by: 1, seed: 11 } );
	const panel = { x: 0, y: 0, w: 1, h: 1, bx: 2, by: 1 }, edges = {}, arrowColor = withAlpha( P.c2, 0.6 );
	const fig = new Figure( container, {
		aspect: 2,
		animated: true,
		fixedStep: 1 / 60,
		label: 'A steady wind drawn as arrows, with markers that follow it; a slider turns the wind round',
		params: { speed: 0.5, turn: 0 },
		setup( f ) {

			f.state.t = 0;

		},
		step( f, h ) {

			const dt = h * f.params.speed * 2;
			f.state.t += dt;
			leaves.step( dt, f.state.t, 1, f.params.turn );

		},
		draw( f, ctx ) {

			const W = f.width, H = f.height;
			panel.w = W;
			panel.h = H;
			drawArrows( ctx, panel, 32, 16, f.state.t, 1, f.params.turn, arrowColor, Math.max( 1.1, 1.6 * W / 700 ), 0.9 );
			drawMarkers( ctx, panel, leaves, P.c1, Math.max( 2.2, 3 * W / 700 ) );
			fadeEdges( ctx, edges, 0, 0, W, H, W * 0.05 );

		}
	} );
	timeSlider( fig, timeEl );
	fig.slider( turnEl, 'turn', { label: 'Direction of the wind', map: ( t ) => ( t - 0.5 ) * Math.PI, unmap: ( a ) => a / Math.PI + 0.5, format: ( t ) => `${ Math.round( ( t - 0.5 ) * 180 ) } degrees`, color: P.c2 } );
	return fig;

}

export const figures = [
	{
		id: 'flow-wing',
		title: 'The air round a wing',
		text: 'Air streams from the left past the section of a <span class="naz-c0">wing</span>, where the colour shows pressure, <span class="naz-c5">red</span> where the air is squeezed and <span class="naz-c3">blue</span> where it is thinned, and the dark markers are set free in rows upstream so that you can watch each one being steered round the wing, drop one of your own with a click, and change the angle at which the wing meets the air with the slider.',
		controls: [ 'slider' ],
		build: wingFigure
	},
	{
		id: 'flow-plate',
		title: 'The air behind a plate',
		text: 'A flat plate held square to the same stream leaves a restless wake behind it, drawn here with a colour for how fast the air moves at each place and a small arrow for which way it goes, and the slider makes the air thinner or thicker, which decides whether the wake swings from side to side or settles into two quiet eddies.',
		controls: [ 'slider' ],
		build: plateFigure
	},
	{
		id: 'flow-grass',
		title: 'Wind in the grass',
		text: 'Air cannot be seen, so the way to understand these pictures is to begin with something that shows it, and a field of grass does this well, because every blade bends the way the wind over it blows and bends further the harder it blows, while the <span class="naz-c1">leaves</span> drifting above are carried wherever the air takes them, and you can drag the field to look at it from another side and slow time down with the slider.',
		controls: [ 'slider' ],
		build: grassFigure
	},
	{
		id: 'flow-arrows',
		title: 'An arrow for every place',
		text: 'Seen from straight above, each blade becomes a pointer that tells which way the wind blows over it and, by how far it is laid over, how fast, and the right half draws exactly that as a lattice of arrows, each <span class="naz-c2">arrow</span> pointing along the wind at its place and growing longer where the wind is faster, which is called the velocity of the air there.',
		controls: [ 'slider' ],
		build: ( container, timeEl ) => fieldFigure( container, timeEl, 'arrows', 'Grass seen from above beside a lattice of arrows showing the direction and speed of the wind' )
	},
	{
		id: 'flow-samples',
		title: 'What one arrow stands for',
		text: 'The wind has a velocity at every single point and no drawing could hold them all, so each arrow speaks for the air inside its own <span class="naz-c4">small square</span> of the field, and a finer lattice of smaller squares would describe the same wind in more detail.',
		controls: [ 'slider' ],
		build: ( container, timeEl ) => fieldFigure( container, timeEl, 'cells', 'Grass seen from above beside arrows, each inside the small square of the field it describes' )
	},
	{
		id: 'flow-paths',
		title: 'Following the air',
		text: 'The arrows say what the air does at a fixed place, and to see instead where the air goes each <span class="naz-c1">leaf</span> is drawn on the right as a marker that leaves a line behind it, and because the wind keeps changing a marker does not simply follow the arrows as they stand at any one moment.',
		controls: [ 'slider' ],
		build: ( container, timeEl ) => fieldFigure( container, timeEl, 'paths', 'Grass and leaves seen from above beside markers that trace the paths of the leaves over faint arrows' )
	},
	{
		id: 'flow-speed',
		title: 'Speed as colour',
		text: 'When only the speed of the wind matters it can be painted as a colour at every point, dark where the air is nearly still and bright where it is fast, which shows the gusts crossing the field far more finely than a lattice of arrows could.',
		controls: [ 'slider' ],
		build: ( container, timeEl ) => fieldFigure( container, timeEl, 'speed', 'Grass seen from above beside a map of the wind speed in colour' )
	},
	{
		id: 'flow-steady',
		title: 'A steady wind',
		text: 'In this wider field the wind is steady, so the <span class="naz-c2">arrows</span> never change even though the air keeps streaming through them, and each <span class="naz-c1">marker</span> now follows the arrows exactly and takes the same path as the one before it, and the second slider turns the whole wind round.',
		controls: [ 'slider', 'slider' ],
		build: steadyFigure
	}
];
