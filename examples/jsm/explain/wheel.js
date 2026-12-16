/**
 * A spoked bicycle wheel in full detail: a double-walled rim, a tyre and tube that flatten where
 * they meet the ground, laced spokes with their nipples, and a hub on its cones and balls.
 *
 * The wheel lies in the XY plane with its axle along Z, in millimetres, and a point of a ring's
 * cross-section is [ z, radius ].
 *
 * @module explain/wheel
 */

import { Group, Matrix4, Mesh, Shape, Vector3 } from 'naz.js';
import * as parts from './parts.js';
import { HeadlightMaterial, inkedMesh, silhouette, tint } from './materials.js';
import { SweptRing } from './SweptRing.js';
import { palette } from './overlay.js';
import { smoothstep } from './math.js';
import { CLINCHER, casingAt } from './sim/Tyre.js';
import { WHEEL, lacing } from './sim/WheelFrame.js';

const TAU = Math.PI * 2;
const { rim: RIM_OUTLINE, cell: RIM_CELL, tape: TAPE_OUTLINE, flange: FLANGE, flangeThickness: FLANGE_THICKNESS } = WHEEL;
const { casing: CASING, centre: CASING_CENTRE, half: CASING_HALF, bead: BEAD, tread: TREAD, sidewall: SIDEWALL, liner: LINER } = CLINCHER;
const STEEL = '#D2D2D2', DARK = '#6A6A6A';
const _from = [ 0, 0, 0 ], _to = [ 0, 0, 0 ];
const part = ( geometry, color, options ) => inkedMesh( geometry, Object.assign( { color, cap: 'none' }, options ) );

// The points of the tyre's outline, each given by where it lies along the casing and how far off it:
// kind 0 is on the arc ( at a length from the crown ), 1 on the tail that runs down inside the hook
// ( at a fraction of the way to the bead ) and 2 on the round end that wraps the bead ( at an angle ).
const TAIL_OUT = 1.6, BEAD_RADIUS = 1.6;

const treadAt = ( l ) => SIDEWALL + ( TREAD - SIDEWALL ) * ( 1 - smoothstep( 9, 17, l ) );

/** @return {Array<Array<number>>} Rows of [ side, kind, parameter, offset ] round the whole outline. */
export function tyreSpec() {

	const half = [], grooves = [ 4.2, 8.8 ], depth = 0.9;
	// outer surface from the crown down one side
	const stops = [ 0 ];
	for ( const g of grooves ) stops.push( g - 0.7, g - 0.45, g + 0.45, g + 0.7 );
	for ( let l = 0.9; l < CASING_HALF - 0.4; l += 0.9 ) if ( ! grooves.some( ( g ) => Math.abs( l - g ) < 1.1 ) ) stops.push( l );
	stops.push( CASING_HALF );
	stops.sort( ( a, b ) => a - b );
	for ( const l of stops ) half.push( [ 0, l, treadAt( l ) - ( grooves.some( ( g ) => Math.abs( l - g ) < 0.5 ) ? depth : 0 ) ] );
	for ( const u of [ 0.25, 0.5, 0.75, 1 ] ) half.push( [ 1, u, SIDEWALL + ( BEAD_RADIUS - SIDEWALL ) * u ] );
	for ( const a of [ - 30, - 60, - 90, - 120, - 150 ] ) half.push( [ 2, a * Math.PI / 180, BEAD_RADIUS ] );
	for ( const u of [ 1, 0.75, 0.5, 0.25 ] ) half.push( [ 1, u, - LINER - ( BEAD_RADIUS - LINER ) * u ] );
	for ( let i = 24; i >= 0; i -- ) half.push( [ 0, CASING_HALF * i / 24, - LINER ] );
	// the right side runs from the inside of the crown round the bead to the outside of the crown, the left side back again
	const right = half.slice().reverse(), spec = [];
	for ( let i = 0; i < right.length - 1; i ++ ) spec.push( [ 1, ...right[ i ] ] );
	for ( let i = 0; i < half.length - 1; i ++ ) spec.push( [ - 1, ...half[ i ] ] );
	return spec;

}

const _casing = { flat: 0, radius: CASING }, _at = { z: 0, y: 0, nz: 0, ny: 1 };

/**
 * A point of the right half of a casing and the outward normal there.
 *
 * @param {{flat: number, radius: number}} c - The casing's shape, from `casingAt`.
 * @param {number} squash - What the shape was worked out for, mm.
 * @param {number} kind - 0 on the arc, 1 on the tail, 2 round the bead.
 * @param {number} t - Length from the crown, fraction along the tail, or angle round the bead.
 * @param {{z: number, y: number, nz: number, ny: number}} out - y is measured outwards from the centre of the unloaded arc.
 * @return {Object}
 */
function casingPoint( c, squash, kind, t, out ) {

	const top = CASING - Math.max( 0, squash );
	if ( kind === 0 && t <= c.flat ) {

		out.z = t;
		out.y = top;
		out.nz = 0;
		out.ny = 1;
		return out;

	}

	const a = ( ( kind === 0 ? t : CASING_HALF ) - c.flat ) / c.radius, sin = Math.sin( a ), cos = Math.cos( a );
	const z = c.flat + c.radius * sin, y = top - c.radius + c.radius * cos;
	if ( kind === 0 ) {

		out.z = z;
		out.y = y;
		out.nz = sin;
		out.ny = cos;
		return out;

	}

	const bz = BEAD[ 0 ], by = BEAD[ 1 ] - CASING_CENTRE;
	if ( kind === 2 ) {

		out.nz = Math.cos( t );
		out.ny = Math.sin( t );
		out.z = bz;
		out.y = by;
		return out;

	}

	// the tail: a curve that leaves the arc along its tangent and arrives at the bead heading for the axle
	const z1 = z + TAIL_OUT * cos, y1 = y - TAIL_OUT * sin, z2 = bz, y2 = by + 2, u = t, v = 1 - t;
	out.z = v * v * v * z + 3 * v * v * u * z1 + 3 * v * u * u * z2 + u * u * u * bz;
	out.y = v * v * v * y + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * by;
	const tz = v * v * ( z1 - z ) + 2 * v * u * ( z2 - z1 ) + u * u * ( bz - z2 ), ty = v * v * ( y1 - y ) + 2 * v * u * ( y2 - y1 ) + u * u * ( by - y2 ), tl = Math.hypot( tz, ty );
	out.nz = - ty / tl;
	out.ny = tz / tl;
	return out;

}

/**
 * Writes one cross-section of the tyre.
 *
 * @param {Array<Array<number>>} spec - From `tyreSpec`.
 * @param {number} squash - How far the ground has pressed in at this station, mm; zero or less leaves the tyre round.
 * @param {Float32Array} pts - Receives z, radius pairs.
 */
export function tyreOutline( spec, squash, pts ) {

	casingAt( Math.max( 0, squash ), _casing );
	for ( let i = 0; i < spec.length; i ++ ) {

		const s = spec[ i ], p = casingPoint( _casing, squash, s[ 1 ], s[ 2 ], _at );
		pts[ i * 2 ] = s[ 0 ] * ( p.z + p.nz * s[ 3 ] );
		pts[ i * 2 + 1 ] = CASING_CENTRE + p.y + p.ny * s[ 3 ];

	}

}

// The inner tube lies against the tyre's liner and, between the beads, on the rim tape.
const TUBE_BED = [[ 6.7, 317.5 ], [ 5.8, 316.2 ], [ 5.5, 314 ], [ 5.3, 312.5 ], [ 4.8, 311.8 ], [ 3.7, 310.45 ], [ 2.5, 310.2 ], [ 0, 310.15 ]], TUBE_ARC = 20, TUBE_WALL = 0.9;

export const TUBE_POINTS = 2 * TUBE_ARC + 1 + 2 * TUBE_BED.length - 1;

/**
 * Writes one cross-section of the inner tube: its outside, then its inside as the outline of a hollow.
 *
 * @param {number} squash - As for `tyreOutline`.
 * @param {Float32Array} pts - Receives z, radius pairs for both outlines.
 */
export function tubeOutline( squash, pts ) {

	casingAt( Math.max( 0, squash ), _casing );
	const n = TUBE_POINTS, reach = CASING_HALF - 1.6;
	let m = 0;
	for ( let i = - TUBE_ARC; i <= TUBE_ARC; i ++ ) {

		const p = casingPoint( _casing, squash, 0, Math.abs( i ) / TUBE_ARC * reach, _at ), side = i < 0 ? 1 : - 1; // from the right round the crown to the left
		pts[ m ++ ] = side * ( p.z - p.nz * ( LINER + 0.12 ) );
		pts[ m ++ ] = CASING_CENTRE + p.y - p.ny * ( LINER + 0.12 );

	}

	for ( let i = 0; i < TUBE_BED.length; i ++ ) {

		pts[ m ++ ] = - TUBE_BED[ i ][ 0 ];
		pts[ m ++ ] = TUBE_BED[ i ][ 1 ];

	}

	for ( let i = TUBE_BED.length - 2; i >= 0; i -- ) {

		pts[ m ++ ] = TUBE_BED[ i ][ 0 ];
		pts[ m ++ ] = TUBE_BED[ i ][ 1 ];

	}

	// the inside: every corner moved in along the bisector of its two edges
	for ( let i = 0; i < n; i ++ ) {

		const o = ( i + n - 1 ) % n, q = ( i + 1 ) % n, x = pts[ i * 2 ], y = pts[ i * 2 + 1 ];
		let ax = x - pts[ o * 2 ], ay = y - pts[ o * 2 + 1 ], bx = pts[ q * 2 ] - x, by = pts[ q * 2 + 1 ] - y;
		const al = Math.hypot( ax, ay ), bl = Math.hypot( bx, by );
		ax /= al;
		ay /= al;
		bx /= bl;
		by /= bl;
		const k = TUBE_WALL / ( 1 + ax * bx + ay * by ), j = n + ( n - 1 - i ); // listed the other way round, as a hollow
		pts[ j * 2 ] = x - ( ay + by ) * k;
		pts[ j * 2 + 1 ] = y + ( ax + bx ) * k;

	}

}

/**
 * A rounded square in the XY plane, centred on the origin.
 *
 * @param {number} size - Across the flats.
 * @param {number} r - Corner radius.
 * @return {Shape}
 */
function roundedSquare( size, r ) {

	const s = new Shape(), h = size / 2;
	s.moveTo( - h + r, - h );
	s.absarc( h - r, - h + r, r, - Math.PI / 2, 0, false );
	s.absarc( h - r, h - r, r, 0, Math.PI / 2, false );
	s.absarc( - h + r, h - r, r, Math.PI / 2, Math.PI, false );
	s.absarc( - h + r, - h + r, r, Math.PI, Math.PI * 1.5, false );
	return s;

}

export const SPOKE_THREAD = 0.4536; // a spoke thread has 56 turns to the inch

const BEND = 2.4, SPOKE_END = 1.2; // radius of a spoke's elbow, and how far its thread runs on past the nipple's seat

/**
 * A butted spoke with its elbow and head. The spoke runs along +Y from the origin, where its elbow
 * starts to turn; the elbow turns towards +Z, passes through the flange and ends in the head.
 *
 * @param {number} length - From the origin to the nipple's seat.
 * @param {number} [segments=10]
 * @param {boolean} [threaded=false] - Model the rolled thread at the rim end, for a close view.
 * @return {BufferGeometry}
 */
export function spokeGeometry( length, segments = 10, threaded = false ) {

	const reach = FLANGE_THICKNESS + 1.1, circle = [], ink = [], end = length + SPOKE_END;
	if ( threaded ) {

		// the thread stands a little proud of the wire it was rolled from, and is drawn as one helix
		const turns = Math.floor( 9.2 / SPOKE_THREAD ), r = 1.12;
		for ( let i = 0; i < turns * segments; i ++ ) {

			const a0 = i / segments * TAU, a1 = ( i + 1 ) / segments * TAU, y0 = end - 0.3 - turns * SPOKE_THREAD + i / segments * SPOKE_THREAD;
			ink.push( r * Math.sin( a0 ), y0, r * Math.cos( a0 ), r * Math.sin( a1 ), y0 + SPOKE_THREAD / segments, r * Math.cos( a1 ) );

		}

	}

	const tip = threaded ? [[ 1, end - 10 ], [ 1.1, end - 9.6 ], [ 1.1, end - 0.25 ], [ 0.85, end ]] : [[ 1, end ]];
	for ( let i = 0; i < 8; i ++ ) circle.push( [ BEND + Math.cos( i / 8 * TAU ), Math.sin( i / 8 * TAU ) ] );
	const elbow = parts.revolveArc( circle, 0, Math.PI / 2, 6 ).applyMatrix4( new Matrix4().makeBasis( new Vector3( 0, 0, - 1 ), new Vector3( - 1, 0, 0 ), new Vector3( 0, 1, 0 ) ) ).translate( 0, BEND, BEND );
	return parts.assemble( [
		parts.revolve( [[ 0, BEND ], [ 1, BEND ], [ 1, 40 ], [ 0.9, 48 ], [ 0.9, length - 52 ], [ 1, length - 44 ], ...tip, [ 0, end ]], segments ),
		elbow,
		parts.revolve( [[ 0, BEND ], [ 1, BEND ], [ 1, reach ], [ 1.9, reach ], [ 1.9, reach + 0.4 ], [ 1.2, reach + 1 ], [ 0, reach + 1 ]], segments ).rotateX( Math.PI / 2 )
	], ink );

}

/**
 * A spoke nipple along Y: the cone under its head sits on the origin, the head is above it inside
 * the rim, and the barrel with its four wrench flats hangs below.
 *
 * @return {BufferGeometry}
 */
export function nippleGeometry() {

	return parts.assemble( [
		parts.revolve( [[ 0, - 5.6 ], [ 1.6, - 5.6 ], [ 2, - 5.2 ], [ 2, 0.2 ], [ 3.1, 1.2 ], [ 3.1, 2.6 ], [ 2.6, 3.1 ], [ 0, 3.1 ]], 20 ),
		parts.extrude( roundedSquare( 3.3, 0.5 ), 5.4, { chamfer: 0.3, curveSegments: 4 } ).rotateX( - Math.PI / 2 ).translate( 0, - 8.1, 0 )
	] );

}

/**
 * A slender valve along Y, its locking ring resting on the origin: the stem below runs through the
 * rim into the tube, and above are the threaded stem, the valve core and its cap.
 *
 * @return {BufferGeometry}
 */
export function valveGeometry() {

	return parts.revolve( [
		[ 0, - 10 ], [ 3, - 10 ], [ 3, 0 ], [ 4.6, 0 ], [ 4.9, 0.4 ], [ 4.9, 1.8 ], [ 4.6, 2.2 ], [ 3, 2.2 ], [ 3, 22 ], [ 2.4, 22.6 ], [ 2.4, 27 ], [ 1.6, 27.6 ], [ 1.6, 30.5 ],
		[ 2.3, 30.5 ], [ 2.3, 33.4 ], [ 1.9, 34 ], [ 0, 34 ]
	], 24 );

}

const BALL = 2.38, BALL_CIRCLE = 9.3, BALL_OUT = 6.4; // a 3/16 inch ball, the radius of the circle the balls run on and how far outboard of the flange it lies

/**
 * One end of a hub shell, about Z with the middle of its flange on the origin and the bearing
 * outboard of it on +Z: the flange with its spoke holes, and the cup the balls run in.
 *
 * @param {number} phase - Angle of the first spoke hole, radians.
 * @return {BufferGeometry}
 */
export function hubEndGeometry( phase ) {

	const cup = [];
	for ( const a of [ 0, - 30, - 60, - 90, - 110 ] ) cup.push( [ BALL_CIRCLE + ( BALL + 0.07 ) * Math.cos( a * Math.PI / 180 ), BALL_OUT + ( BALL + 0.07 ) * Math.sin( a * Math.PI / 180 ) ] );
	const shell = parts.revolve( [
		[ 6.8, - 6 ], [ 10.2, - 6 ], [ 10.2, - 4.6 ], [ 11.4, - 3.2 ], [ 13.5, - 1.6 ], [ 13.5, 1.6 ], [ 14.3, 2.4 ], [ 14.3, 9.2 ], [ 13.5, 10 ], [ 12.2, 10 ], [ 11.9, 8.2 ],
		...cup, [ 6.8, 3.3 ], [ 6.8, - 6 ]
	], 64 ).rotateX( Math.PI / 2 );
	const flange = new Shape();
	flange.absarc( 0, 0, 23.4, 0, TAU, false );
	flange.holes.push( parts.circlePath( 0, 0, 13.5 ) );
	for ( let k = 0; k < 16; k ++ ) flange.holes.push( parts.circlePath( FLANGE * Math.cos( phase + k * TAU / 16 ), FLANGE * Math.sin( phase + k * TAU / 16 ), 1.3 ) );
	return parts.assemble( [ shell, parts.extrude( flange, FLANGE_THICKNESS, { chamfer: 0.5, curveSegments: 48 } ) ], [], true );

}

/**
 * What is screwed onto one end of the axle, about Z and measured from the middle of the flange:
 * the cone the balls run on, a washer and the locknut that the fork end bears against.
 *
 * @return {{cone: BufferGeometry, nut: BufferGeometry}}
 */
export function axleEndGeometry() {

	const race = [];
	for ( const a of [ 200, 180, 150, 120 ] ) race.push( [ BALL_CIRCLE + ( BALL + 0.07 ) * Math.cos( a * Math.PI / 180 ), BALL_OUT + ( BALL + 0.07 ) * Math.sin( a * Math.PI / 180 ) ] );
	const cone = parts.revolve( [[ 4.5, 3.6 ], [ 6.2, 3.6 ], ...race, [ 8.4, 9.3 ], [ 8.4, 11 ], [ 4.5, 11 ], [ 4.5, 3.6 ]], 40 ).rotateX( Math.PI / 2 );
	const hexagon = new Shape();
	for ( let i = 0; i < 6; i ++ ) i === 0 ? hexagon.moveTo( 8.6, 0 ) : hexagon.lineTo( 8.6 * Math.cos( i * TAU / 6 ), 8.6 * Math.sin( i * TAU / 6 ) );
	hexagon.closePath();
	hexagon.holes.push( parts.circlePath( 0, 0, 4.5 ) );
	const nut = parts.assemble( [
		parts.revolve( [[ 4.5, 11 ], [ 7.6, 11 ], [ 7.6, 12 ], [ 4.5, 12 ], [ 4.5, 11 ]], 40 ).rotateX( Math.PI / 2 ),
		parts.extrude( hexagon, 3, { chamfer: 0.5, curveSegments: 24 } ).translate( 0, 0, 13.5 )
	] );
	return { cone, nut };

}

export const LOCKNUT = 15; // from the middle of a flange to the outer face of its locknut

/** A ring of bearing balls about Z. */
export function ballsGeometry() {

	const profile = [], balls = [];
	for ( let i = 0; i <= 10; i ++ ) profile.push( [ BALL * Math.sin( i / 10 * Math.PI ), - BALL * Math.cos( i / 10 * Math.PI ) ] );
	for ( let i = 0; i < 10; i ++ ) balls.push( parts.revolve( profile, 16 ).translate( BALL_CIRCLE * Math.cos( i * TAU / 10 ), BALL_CIRCLE * Math.sin( i * TAU / 10 ), BALL_OUT ) );
	return parts.assemble( balls );

}

const _made = /*@__PURE__*/ new Map();

/**
 * Makes a geometry once and hands the same one out to every wheel that asks for it.
 *
 * @param {string} key
 * @param {function():BufferGeometry} make
 * @return {BufferGeometry}
 */
function once( key, make ) {

	if ( ! _made.has( key ) ) _made.set( key, make() );
	return _made.get( key );

}

const GREY = '#A4A4A4', RUBBER = '#5B5B5B', BUTYL = '#8A8A8A', CLOTH = '#C9C2B4', BALLS = '#ECECEC';

const _x = /*@__PURE__*/ new Vector3(), _y = /*@__PURE__*/ new Vector3(), _z = /*@__PURE__*/ new Vector3();

/**
 * Lays an object whose own Y axis runs along a spoke between two points.
 *
 * @param {Object3D} object - Its matrix is set directly.
 * @param {Array<number>|Vector3} from - Where the object's origin goes.
 * @param {number} dx - The direction of its Y axis; need not be of unit length.
 * @param {number} dy
 * @param {number} dz
 * @param {number} towards - Sign of the axle direction that its Z axis leans to.
 * @param {number} [stretch=1] - Scale along Y.
 */
export function layAlong( object, from, dx, dy, dz, towards, stretch = 1 ) {

	_y.set( dx, dy, dz ).normalize();
	_z.set( 0, 0, towards ).addScaledVector( _y, - towards * _y.z ).normalize();
	_x.crossVectors( _y, _z );
	object.matrix.makeBasis( _x, _y.multiplyScalar( stretch ), _z );
	object.matrix.setPosition( from[ 0 ], from[ 1 ], from[ 2 ] );
	object.matrixAutoUpdate = false;
	object.matrixWorldNeedsUpdate = true;

}

/**
 * A thin part in one colour with only its outline inked, for spokes that are a few pixels wide.
 *
 * @param {BufferGeometry} geometry
 * @param {string} color
 * @return {Mesh}
 */
function wire( geometry, color ) {

	const mesh = new Mesh( geometry, new HeadlightMaterial( { color, cap: 'none' } ) );
	mesh.add( silhouette( geometry, { width: 0.9, color: tint( color, 0.62 ) } ) );
	mesh.userData.ink = tint( color, 0.62 );
	return mesh;

}

/**
 * A whole bicycle wheel: rim, rim tape, tube and tyre as rings, a hub on its axle and bearings,
 * and spokes laced between them with a nipple each.
 *
 * @param {Object} [o]
 * @param {number} [o.cross=3] - Lacing pattern; zero is radial.
 * @param {number} [o.left=35] - Distance of each flange from the rim's plane.
 * @param {number} [o.right=35]
 * @param {boolean} [o.individual=false] - Give every spoke and nipple a mesh of its own, so that they can be coloured and moved one by one.
 * @param {boolean} [o.tyre=true]
 * @param {number|Array<number>} [o.stations=120] - Cross-sections round the rings.
 * @param {Object} [o.colors] - `rim`, `hub` and `nipple`.
 * @return {Object} `root` holds everything, `turning` what goes round with the hub's shell; `spokes` is the lacing,
 *     each with its `mesh` and `nipple` when they are individual; `rim`, `tyre`, `tube` and `tape` are the rings.
 */
export function createWheel( { cross = 3, left = 35, right = 35, individual = false, tyre: shod = true, stations = 120, colors } = {} ) {

	const P = palette(), C = Object.assign( { rim: P.c3, hub: P.c0, nipple: P.c5 }, colors );

	const root = new Group(), turning = new Group(), still = new Group(), cage = new Group();
	root.add( still, turning, cage );
	const wheel = { root, turning, still, cage, left, right, cross, spec: null, tyre: null, tube: null, tape: null };

	wheel.rim = new SweptRing( [ { points: RIM_OUTLINE }, { points: RIM_CELL, hole: true } ], { color: C.rim, stations } );
	still.add( wheel.rim.mesh );
	if ( shod ) {

		const spec = wheel.spec = tyreSpec(), round = new Float32Array( spec.length * 2 ), tube = new Float32Array( TUBE_POINTS * 4 ), pairs = ( a ) => Array.from( { length: a.length / 2 }, ( _, i ) => [ a[ i * 2 ], a[ i * 2 + 1 ] ] );
		tyreOutline( spec, 0, round );
		tubeOutline( 0, tube );
		wheel.tape = new SweptRing( [ { points: TAPE_OUTLINE } ], { color: CLOTH, stations } );
		wheel.tube = new SweptRing( [ { points: pairs( tube.subarray( 0, TUBE_POINTS * 2 ) ) }, { points: pairs( tube.subarray( TUBE_POINTS * 2 ) ), hole: true } ], { color: BUTYL, stations } );
		wheel.tyre = new SweptRing( [ { points: pairs( round ) } ], { color: RUBBER, stations } );
		still.add( wheel.tape.mesh, wheel.tube.mesh, wheel.tyre.mesh );

	}

	// the hub: two ends that carry the flanges and bearings, a barrel between them, and the axle with its cones
	const ends = wheel.ends = [ part( once( 'end-', () => hubEndGeometry( 0 ).rotateY( Math.PI ) ), C.hub ), part( once( 'end+', () => hubEndGeometry( Math.PI / 16 ) ), C.hub ) ];
	const barrel = wheel.barrel = part( once( 'barrel', () => parts.revolve( [[ 6.8, - 0.5 ], [ 10.2, - 0.5 ], [ 10.2, 0.5 ], [ 6.8, 0.5 ], [ 6.8, - 0.5 ]], 64 ).rotateX( Math.PI / 2 ) ), C.hub );
	const axle = wheel.axle = part( once( 'axle', () => parts.revolve( [[ 2.6, - 0.5 ], [ 4.5, - 0.5 ], [ 4.5, 0.5 ], [ 2.6, 0.5 ], [ 2.6, - 0.5 ]], 40 ).rotateX( Math.PI / 2 ) ), GREY );
	const fittings = once( 'fittings', axleEndGeometry ), ballsG = once( 'balls', ballsGeometry );
	wheel.cones = [ part( once( 'cone-', () => fittings.cone.clone().rotateY( Math.PI ) ), DARK ), part( fittings.cone, DARK ) ];
	wheel.nuts = [ part( once( 'nut-', () => fittings.nut.clone().rotateY( Math.PI ) ), STEEL ), part( fittings.nut, STEEL ) ];
	wheel.balls = [ part( once( 'balls-', () => ballsG.clone().rotateY( Math.PI ) ), BALLS ), part( ballsG, BALLS ) ];
	turning.add( ...ends, barrel );
	still.add( axle, ...wheel.cones, ...wheel.nuts );
	cage.add( ...wheel.balls );

	const valve = wheel.valve = part( once( 'valve', valveGeometry ), STEEL );
	const va = ( 16.5 ) * TAU / 32; // between two spokes, opposite the first
	valve.position.set( 298.7 * Math.cos( va ), 298.7 * Math.sin( va ), 0 );
	valve.rotation.z = va + Math.PI / 2;
	turning.add( valve );

	const spokes = wheel.spokes = lacing( { cross, left, right } ), nippleG = once( 'nipple', nippleGeometry );
	const spokeG = ( s ) => once( `spoke${ Math.round( s.length * 20 ) }`, () => spokeGeometry( s.length ) );

	if ( individual ) {

		for ( const s of spokes ) {

			s.made = s.length;
			s.mesh = wire( spokeG( s ), GREY );
			s.nipple = part( nippleG, C.nipple, { silhouettes: false } );
			turning.add( s.mesh, s.nipple );

		}

	} else {

		const wires = [], nipples = [], holder = new Group();
		for ( const s of spokes ) {

			layAlong( holder, s.hub, s.dir[ 0 ], s.dir[ 1 ], s.dir[ 2 ], s.outside ? - s.side : s.side );
			wires.push( spokeG( s ).clone().applyMatrix4( holder.matrix ) );
			layAlong( holder, s.rim, s.dir[ 0 ], s.dir[ 1 ], s.dir[ 2 ], 1 );
			nipples.push( nippleG.clone().applyMatrix4( holder.matrix ) );

		}

		wheel.wires = wire( parts.assemble( wires ), GREY );
		wheel.nipples = part( parts.assemble( nipples ), C.nipple );
		turning.add( wheel.wires, wheel.nipples );

	}

	/**
	 * Moves the flanges, and with them the bearings, the ends of the axle and the spokes.
	 *
	 * @param {number} l - Distance of the left flange from the rim's plane.
	 * @param {number} r
	 */
	wheel.setFlanges = ( l, r ) => {

		wheel.left = l;
		wheel.right = r;
		const z = [ - l, r ];
		for ( let e = 0; e < 2; e ++ ) for ( const m of [ ends[ e ], wheel.cones[ e ], wheel.nuts[ e ], wheel.balls[ e ] ] ) m.position.z = z[ e ];
		barrel.scale.z = l + r - 11.6;
		barrel.position.z = ( r - l ) / 2;
		axle.scale.z = l + r + 2 * LOCKNUT + 11;
		axle.position.z = ( r - l ) / 2;
		if ( individual ) {

			lacing( { cross, left: l, right: r }, spokes );
			wheel.pose();

		}

	};

	/**
	 * Lays the individual spokes and nipples between hub and rim.
	 *
	 * @param {WheelFrame} [frame] - Moves the rim ends by the displacements of this solved structure.
	 * @param {number} [gain=1] - Draws those displacements this many times larger.
	 * @param {number} [twist=0] - Turns the hub ends by this angle about the axle, radians.
	 */
	wheel.pose = ( frame = null, gain = 1, twist = 0 ) => {

		const co = Math.cos( twist ), si = Math.sin( twist );
		for ( const s of spokes ) {

			const u = frame ? frame.u : null, i = s.j * 6;
			_from[ 0 ] = s.hub[ 0 ] * co - s.hub[ 1 ] * si;
			_from[ 1 ] = s.hub[ 0 ] * si + s.hub[ 1 ] * co;
			_from[ 2 ] = s.hub[ 2 ];
			_to[ 0 ] = s.rim[ 0 ] + ( u ? u[ i ] * gain : 0 );
			_to[ 1 ] = s.rim[ 1 ] + ( u ? u[ i + 1 ] * gain : 0 );
			_to[ 2 ] = s.rim[ 2 ] + ( u ? u[ i + 2 ] * gain : 0 );
			const dx = _to[ 0 ] - _from[ 0 ], dy = _to[ 1 ] - _from[ 1 ], dz = _to[ 2 ] - _from[ 2 ];
			layAlong( s.mesh, _from, dx, dy, dz, s.outside ? - s.side : s.side, Math.hypot( dx, dy, dz ) / s.made );
			layAlong( s.nipple, _to, dx, dy, dz, 1 );

		}

	};

	/**
	 * Colours one individual spoke.
	 *
	 * @param {number} j
	 * @param {Color} color
	 */
	wheel.paint = ( j, color ) => {

		const mesh = spokes[ j ].mesh;
		mesh.material.color.copy( color );
		mesh.children[ 0 ].material.uniforms.color.value.copy( color ).multiplyScalar( 0.42 );

	};

	/**
	 * Cuts the wheel open with a section.
	 *
	 * @param {Section} section
	 * @param {Array<number>} [whole] - Spokes to leave alone, when every spoke has a mesh of its own.
	 * @return {Section}
	 */
	wheel.cut = ( section, whole = [] ) => {

		wheel.rim.cut( section, { angle: 45, spacing: 1.6 } );
		if ( wheel.tyre ) {

			wheel.tape.cut( section, { angle: - 45, spacing: 0.7 } );
			wheel.tube.cut( section, { angle: 45, spacing: 1 } );
			wheel.tyre.cut( section, { angle: - 45, spacing: 1.4 } );

		}

		section.add( axle, { angle: 45, spacing: 1.8 } );
		for ( let e = 0; e < 2; e ++ ) {

			section.add( ends[ e ], { angle: - 45, spacing: 2.4 } );
			section.add( wheel.cones[ e ], { angle: 45, spacing: 1.4 } );
			section.add( wheel.nuts[ e ], { angle: - 45, spacing: 1.4 } );
			section.add( wheel.balls[ e ], { angle: 45, spacing: 1 } );

		}

		section.add( barrel, { angle: - 45, spacing: 2.4 } );
		section.add( valve, { angle: 45, spacing: 1.2 } );
		// The spokes are too thin for a cut face to tell anything: they simply end at the cut.
		const planes = [ section.plane ], clip = ( o ) => {

			if ( ! o.material ) return;
			o.material.clippingPlanes = planes;
			o.material.clipping = true;

		};

		if ( individual ) for ( const s of spokes ) {

			if ( whole.includes( s.j ) ) continue;
			s.mesh.traverse( clip );
			s.nipple.traverse( clip );

		} else {

			section.add( wheel.nipples, { angle: - 45, spacing: 0.9 } );
			wheel.wires.traverse( clip );

		}

		return section;

	};

	/**
	 * Turns the wheel on its bearings.
	 *
	 * @param {number} angle - Radians.
	 */
	wheel.turn = ( angle ) => {

		turning.rotation.z = angle;
		cage.rotation.z = angle * ( 1 + BALL / BALL_CIRCLE * Math.SQRT1_2 ) / 2; // the balls roll between a cone that stands still and a cup that turns

	};

	wheel.setFlanges( left, right );
	return wheel;

}

/**
 * A sprocket in the XY plane, for a chain of half-inch pitch.
 *
 * @param {number} teeth
 * @return {BufferGeometry}
 */
export function sprocketGeometry( teeth ) {

	const R = 12.7 / ( 2 * Math.sin( Math.PI / teeth ) ), seat = 4.1, tip = R + 3, s = new Shape(), half = Math.PI / teeth, w = 0.9 / tip;
	for ( let i = 0; i < teeth; i ++ ) {

		const a = i * TAU / teeth, cx = R * Math.cos( a ), cy = R * Math.sin( a );
		for ( let k = 0; k <= 6; k ++ ) {

			const g = a + Math.PI + ( 1 - k / 3 ) * 1.15, x = cx + seat * Math.cos( g ), y = cy + seat * Math.sin( g );
			i === 0 && k === 0 ? s.moveTo( x, y ) : s.lineTo( x, y );

		}

		s.lineTo( tip * Math.cos( a + half - w ), tip * Math.sin( a + half - w ) );
		s.lineTo( tip * Math.cos( a + half + w ), tip * Math.sin( a + half + w ) );

	}

	s.closePath();
	s.holes.push( parts.circlePath( 0, 0, 17.6 ) );
	return parts.extrude( s, 1.8, { chamfer: 0.3 } );

}

/**
 * The splined body that sprockets slide onto, about Z from z = 0 to z = 1, to be scaled to its length.
 *
 * @return {BufferGeometry}
 */
export function freehubGeometry() {

	const s = new Shape();
	for ( let i = 0; i < 72; i ++ ) {

		const r = Math.floor( i / 4 ) % 2 === 0 ? 17.5 : 16.5, a = i * TAU / 72;
		i === 0 ? s.moveTo( r, 0 ) : s.lineTo( r * Math.cos( a ), r * Math.sin( a ) );
		const next = Math.floor( ( i + 1 ) / 4 ) % 2 === 0 ? 17.5 : 16.5;
		if ( next !== r ) s.lineTo( next * Math.cos( a + TAU / 144 ), next * Math.sin( a + TAU / 144 ) );

	}

	s.closePath();
	s.holes.push( parts.circlePath( 0, 0, 9.6 ) );
	return parts.extrude( s, 1 ).translate( 0, 0, 0.5 );

}
