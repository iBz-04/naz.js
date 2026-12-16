/**
 * A whole road bicycle as one object, with an optional rider: a lugged diamond frame of mitred
 * round tubes, a raked fork, drop handlebar with brake levers, saddle, cranks, chain and
 * sprocket, tangent-spoked wheels and side-pull brakes, all in millimetres. One `pose` call
 * rolls the wheels, turns the cranks, steers, leans and pitches the machine on the ground and
 * sets the rider on it by inverse kinematics, and afterwards the model reports where its tyres
 * touch the ground, where its wheels and its centre of mass are and where the steering axis
 * meets the road.
 *
 * Axes: the bicycle travels along +X, +Y is up and +Z is the rider's right, which is the side
 * the chain is on. With no lean, steer or pitch the rear tyre touches the ground on the origin
 * and the front one on ( wheelbase, 0, 0 ).
 *
 * @module explain/bicycle
 */

import { BufferGeometry, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, Path, Quaternion, Shape, Vector3 } from 'naz.js';
import { HeadlightMaterial, inkedMesh, silhouette, tint } from './materials.js';
import { getStage } from './Stage.js';
import { palette } from './overlay.js';
import { clamp, smoothstep } from './math.js';
import { finish, revolve, extrude, assemble, circlePath } from './parts.js';

const DEG = Math.PI / 180, TAU = Math.PI * 2;

/**
 * Dimensions of the bicycle and its rider, in millimetres, radians and kilograms. `chainstay`,
 * `seatTube` and `gear` are worked out from the others when the module loads.
 */
export const BICYCLE = {
	wheelbase: 990, wheelRadius: 336, tyreRadius: 12.5, rimRadius: 311,
	headAngle: 73 * DEG, forkOffset: 45, forkLength: 372, headTube: 140,
	seatAngle: 73.5 * DEG, saddleHeight: 700, bottomBracketDrop: 68,
	crank: 170, chainring: 48, sprocket: 18, chainPitch: 12.7, chainLinks: 98, chainline: 43.5,
	pedalOffset: 115, spokes: 32, crosses: 3, frontHub: 100, rearHub: 130,
	stem: 100, barWidth: 410,
	riderMass: 75, bikeMass: 10,
	chainstay: 0, seatTube: 0, gear: 0
};

const B = BICYCLE;
const HEADSET_LOW = 14, HEADSET_HIGH = 24, QUILL = 42; // stack under and over the head tube, and the stem's rise above it
const BRAKE_TRACK = 305, HOOD = [ 94, - 12 ]; // radius the brake pads close on; where a lever body sits on the bar's bend
const THIGH = 435, SHIN = 435, UPPER_ARM = 300, FOREARM = 270;

// --- geometry of the drive --------------------------------------------------------

/** Radius a chain wraps a sprocket at, counted so that one pitch of chain covers one tooth. */
const wrapRadius = ( teeth ) => teeth * B.chainPitch / TAU;

/** The straight run, wrap angle and whole length of a chain around two sprockets `c` apart. */
function chainLoop( c, r1, r2 ) {

	const beta = Math.asin( ( r1 - r2 ) / c ), run = c * Math.cos( beta );
	return { beta, run, length: 2 * run + r1 * ( Math.PI + 2 * beta ) + r2 * ( Math.PI - 2 * beta ) };

}

B.gear = B.chainring / B.sprocket;
B.chainstay = ( () => {

	// the chainstay length at which a whole number of links closes the loop exactly
	let lo = 300, hi = 520;
	for ( let i = 0; i < 60; i ++ ) {

		const mid = ( lo + hi ) / 2;
		if ( chainLoop( mid, wrapRadius( B.chainring ), wrapRadius( B.sprocket ) ).length < B.chainLinks * B.chainPitch ) lo = mid;
		else hi = mid;

	}

	return ( lo + hi ) / 2;

} )();

/**
 * How far behind the point where the steering axis meets the ground the front tyre touches it.
 *
 * @param {number} [headAngle=BICYCLE.headAngle] - Angle of the steering axis above the ground, radians.
 * @param {number} [forkOffset=BICYCLE.forkOffset] - Distance of the front axle ahead of the steering axis.
 * @param {number} [radius=BICYCLE.wheelRadius]
 * @return {number}
 */
export function trail( headAngle = B.headAngle, forkOffset = B.forkOffset, radius = B.wheelRadius ) {

	return ( radius * Math.cos( headAngle ) - forkOffset ) / Math.sin( headAngle );

}

/**
 * Where the joints of the frame are, in the plane of the bicycle, for a head angle and a fork
 * offset. The wheels, the bottom bracket and the seat tube stay where they are; the head tube
 * follows the fork.
 *
 * @param {number} [headAngle=BICYCLE.headAngle]
 * @param {number} [forkOffset=BICYCLE.forkOffset]
 * @return {Object} Points as [ x, y ]: `rear` and `front` axles, `bb`, `crown` (the fork's crown race,
 *     on the steering axis), `headLow`, `headHigh`, `seatTop`, `topSeat`, `topHead`, `downHead`,
 *     `saddle` (top of the saddle over the seat tube), `cluster` (where the seat stays end), `bar`
 *     (the handlebar clamp); unit vectors `axis` (up the steering axis), `normal` (forward of it)
 *     and `seatDir`; and numbers `along` (crown to the axle, measured down the axis), `trail`,
 *     `ground` (x where the axis meets the ground), `headAngle` and `forkOffset`.
 */
export function bicycleLayout( headAngle = B.headAngle, forkOffset = B.forkOffset ) {

	const R = B.wheelRadius, c = Math.cos( headAngle ), s = Math.sin( headAngle );
	const rear = [ 0, R ], front = [ B.wheelbase, R ];
	const bb = [ Math.sqrt( B.chainstay * B.chainstay - B.bottomBracketDrop * B.bottomBracketDrop ), R - B.bottomBracketDrop ];
	const axis = [ - c, s ], normal = [ s, c ], along = Math.sqrt( B.forkLength * B.forkLength - forkOffset * forkOffset );
	const up = ( p, d ) => [ p[ 0 ] + axis[ 0 ] * d, p[ 1 ] + axis[ 1 ] * d ];
	const crown = up( [ front[ 0 ] - forkOffset * s, front[ 1 ] - forkOffset * c ], along );
	const headLow = up( crown, HEADSET_LOW ), headHigh = up( headLow, B.headTube );
	const seatDir = [ - Math.cos( B.seatAngle ), Math.sin( B.seatAngle ) ];
	const onSeat = ( d ) => [ bb[ 0 ] + seatDir[ 0 ] * d, bb[ 1 ] + seatDir[ 1 ] * d ];
	const top = up( headHigh, HEADSET_HIGH + QUILL );
	return {
		headAngle, forkOffset, rear, front, bb, axis, normal, along, crown, headLow, headHigh, seatDir,
		seatTop: onSeat( B.seatTube ), topSeat: onSeat( B.seatTube - 24 ), cluster: onSeat( B.seatTube - 30 ),
		topHead: up( headHigh, - 26 ), downHead: up( headLow, 30 ), saddle: onSeat( B.saddleHeight ),
		bar: [ top[ 0 ] + B.stem, top[ 1 ] ],
		trail: trail( headAngle, forkOffset ), ground: B.wheelbase + trail( headAngle, forkOffset )
	};

}

// the seat tube is as long as it takes for the top tube to lie level on the standard frame
B.seatTube = ( bicycleLayout().topHead[ 1 ] - bicycleLayout().bb[ 1 ] ) / Math.sin( B.seatAngle ) + 24;

// --- construction helpers (points are [ x, y, z ] arrays; build time only) ---------------

const add = ( a, b, k = 1 ) => [ a[ 0 ] + b[ 0 ] * k, a[ 1 ] + b[ 1 ] * k, a[ 2 ] + b[ 2 ] * k ];
const sub = ( a, b ) => [ a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ], a[ 2 ] - b[ 2 ] ];
const dot = ( a, b ) => a[ 0 ] * b[ 0 ] + a[ 1 ] * b[ 1 ] + a[ 2 ] * b[ 2 ];
const cross = ( a, b ) => [ a[ 1 ] * b[ 2 ] - a[ 2 ] * b[ 1 ], a[ 2 ] * b[ 0 ] - a[ 0 ] * b[ 2 ], a[ 0 ] * b[ 1 ] - a[ 1 ] * b[ 0 ] ];
const len = ( a ) => Math.hypot( a[ 0 ], a[ 1 ], a[ 2 ] );
const unit = ( a ) => {

	const l = len( a ) || 1;
	return [ a[ 0 ] / l, a[ 1 ] / l, a[ 2 ] / l ];

};

const p3 = ( p, z = 0 ) => [ p[ 0 ], p[ 1 ], z ];
const _m = /*@__PURE__*/ new Matrix4();

/**
 * Moves a part built along +Y so that its origin lies on `origin` and its Y axis along `y`,
 * keeping its Z axis as near to `hint` as it can.
 *
 * @param {BufferGeometry} g
 * @param {Array<number>} origin
 * @param {Array<number>} y
 * @param {Array<number>} [hint]
 * @return {BufferGeometry}
 */
function orient( g, origin, y, hint = [ 0, 0, 1 ] ) {

	const Y = unit( y );
	if ( Math.abs( dot( Y, unit( hint ) ) ) > 0.99 ) hint = [ 1, 0, 0 ];
	const Z = unit( add( hint, Y, - dot( hint, Y ) ) ), X = cross( Y, Z );
	return g.applyMatrix4( _m.set( X[ 0 ], Y[ 0 ], Z[ 0 ], origin[ 0 ], X[ 1 ], Y[ 1 ], Z[ 1 ], origin[ 1 ], X[ 2 ], Y[ 2 ], Z[ 2 ], origin[ 2 ], 0, 0, 0, 1 ) );

}

/** A solid round bar from `a` to `b`. */
function rod( a, b, r, segments = 12, hint ) {

	const l = len( sub( b, a ) );
	return orient( revolve( [[ 0, 0 ], [ r, 0 ], [ r, l ], [ 0, l ]], segments ), a, sub( b, a ), hint );

}

/** A smooth curve through points, `per` samples to each span. */
function smooth( pts, per = 8 ) {

	const out = [], n = pts.length;
	for ( let i = 0; i < n - 1; i ++ ) {

		const p0 = pts[ Math.max( i - 1, 0 ) ], p1 = pts[ i ], p2 = pts[ i + 1 ], p3 = pts[ Math.min( i + 2, n - 1 ) ];
		for ( let k = 0; k < per; k ++ ) {

			const t = k / per;
			out.push( p1.map( ( v, c ) => 0.5 * ( 2 * v + ( p2[ c ] - p0[ c ] ) * t + ( 2 * p0[ c ] - 5 * v + 4 * p2[ c ] - p3[ c ] ) * t * t + ( 3 * v - p0[ c ] - 3 * p2[ c ] + p3[ c ] ) * t * t * t ) ) );

		}

	}

	out.push( pts[ n - 1 ] );
	return out;

}

/** Samples of a cubic Bézier curve. */
function bezier( p0, p1, p2, p3, n = 20 ) {

	const out = [];
	for ( let i = 0; i <= n; i ++ ) {

		const t = i / n, u = 1 - t;
		out.push( p0.map( ( v, c ) => u * u * u * v + 3 * u * u * t * p1[ c ] + 3 * u * t * t * p2[ c ] + t * t * t * p3[ c ] ) );

	}

	return out;

}

/**
 * A polyline with its corners rounded to circular arcs, the way a tube is bent.
 *
 * @param {Array<Array<number>>} pts
 * @param {number|Array<number>} radius - One bend radius, or one for each inner corner.
 * @param {number} [step=0.2] - Angle between samples around a bend, radians.
 * @return {Array<Array<number>>}
 */
function filletPath( pts, radius, step = 0.2 ) {

	const out = [ pts[ 0 ] ];
	for ( let i = 1; i < pts.length - 1; i ++ ) {

		const r = Array.isArray( radius ) ? radius[ i - 1 ] : radius, P = pts[ i ];
		const u = unit( sub( pts[ i - 1 ], P ) ), v = unit( sub( pts[ i + 1 ], P ) ), phi = Math.acos( clamp( dot( u, v ), - 1, 1 ) );
		if ( r <= 0 || phi > Math.PI - 1e-3 ) {

			out.push( P );
			continue;

		}

		const tangent = r / Math.tan( phi / 2 ), c = add( P, unit( add( u, v ) ), r / Math.sin( phi / 2 ) );
		const a = sub( add( P, u, tangent ), c ), b = sub( add( P, v, tangent ), c ), turn = Math.PI - phi, n = Math.max( 2, Math.ceil( turn / step ) );
		for ( let k = 0; k <= n; k ++ ) {

			const t = k / n, wa = Math.sin( ( 1 - t ) * turn ) / Math.sin( turn ), wb = Math.sin( t * turn ) / Math.sin( turn );
			out.push( [ c[ 0 ] + a[ 0 ] * wa + b[ 0 ] * wb, c[ 1 ] + a[ 1 ] * wa + b[ 1 ] * wb, c[ 2 ] + a[ 2 ] * wa + b[ 2 ] * wb ] );

		}

	}

	out.push( pts[ pts.length - 1 ] );
	return out;

}

/** A frame at every point of a path that turns as little as the path allows: tangent `t` and normals `n1`, `n2`. */
function frames( pts, up = [ 0, 0, 1 ] ) {

	const out = [], n = pts.length;
	let n1 = up, s = 0;
	for ( let i = 0; i < n; i ++ ) {

		const t = unit( sub( pts[ Math.min( i + 1, n - 1 ) ], pts[ Math.max( i - 1, 0 ) ] ) );
		n1 = unit( add( n1, t, - dot( n1, t ) ) );
		if ( i > 0 ) s += len( sub( pts[ i ], pts[ i - 1 ] ) );
		out.push( { p: pts[ i ], t, n1, n2: cross( t, n1 ), s } );

	}

	for ( const f of out ) f.s = s > 0 ? f.s / s : 0;
	return out;

}

/** Rings of points around a path: `radius` is a number, [ across, along the second normal ] or a function of the distance along, 0 to 1. */
function tubeRings( pts, radius, { around = 16, up } = {} ) {

	return frames( pts, up ).map( ( f ) => {

		const r = typeof radius === 'function' ? radius( f.s ) : radius, ra = Array.isArray( r ) ? r[ 0 ] : r, rb = Array.isArray( r ) ? r[ 1 ] : r, ring = [];
		for ( let j = 0; j < around; j ++ ) {

			const a = j / around * TAU;
			ring.push( add( add( f.p, f.n1, ra * Math.cos( a ) ), f.n2, rb * Math.sin( a ) ) );

		}

		ring.frame = f;
		return ring;

	} );

}

/**
 * Slides the points of a tube's end ring along the tube until they lie on a cylinder, which
 * mitres the tube to fit against another one.
 *
 * @param {Array<Array<number>>} ring
 * @param {Array<number>} d - Direction of the tube, pointing along its body.
 * @param {{point: Array<number>, axis: Array<number>, radius: number}} cut - The cylinder.
 * @param {boolean} far - True when the tube's body lies ahead of the ring, so the ring takes the far crossing.
 */
function mitre( ring, d, cut, far ) {

	const a = unit( cut.axis ), dp = add( d, a, - dot( d, a ) ), A = dot( dp, dp );
	if ( A < 1e-9 ) return;
	for ( let j = 0; j < ring.length; j ++ ) {

		const w = sub( ring[ j ], cut.point ), wp = add( w, a, - dot( w, a ) );
		const Bq = 2 * dot( wp, dp ), C = dot( wp, wp ) - cut.radius * cut.radius, disc = Bq * Bq - 4 * A * C;
		ring[ j ] = add( ring[ j ], d, disc > 0 ? ( - Bq + ( far ? 1 : - 1 ) * Math.sqrt( disc ) ) / ( 2 * A ) : - Bq / ( 2 * A ) );

	}

}

/**
 * A closed skin over rings of points. Every ring has the same count and runs counter-clockwise
 * seen from ahead of the direction the rings advance in.
 *
 * @param {Array<Array<Array<number>>>} rings
 * @param {Object} [o]
 * @param {Array<number>} [o.startApex] - Point the first ring closes to; its middle by default.
 * @param {Array<number>} [o.endApex]
 * @param {boolean} [o.loop=false] - Join the last ring back to the first instead of capping.
 * @param {number} [o.crease=40]
 * @return {BufferGeometry}
 */
function loft( rings, { startApex = null, endApex = null, loop = false, crease = 40 } = {} ) {

	const m = rings[ 0 ].length, n = rings.length, pos = [], idx = [], at = ( i, j ) => i * m + j % m;
	for ( const ring of rings ) for ( const p of ring ) pos.push( p[ 0 ], p[ 1 ], p[ 2 ] );
	for ( let i = 0; i < ( loop ? n : n - 1 ); i ++ ) for ( let j = 0; j < m; j ++ ) {

		const k = ( i + 1 ) % n;
		idx.push( at( i, j ), at( i, j + 1 ), at( k, j ), at( i, j + 1 ), at( k, j + 1 ), at( k, j ) );

	}

	if ( ! loop ) {

		const middle = ( ring ) => ring.reduce( ( c, p ) => add( c, p, 1 / m ), [ 0, 0, 0 ] );
		pos.push( ...( startApex || middle( rings[ 0 ] ) ), ...( endApex || middle( rings[ n - 1 ] ) ) );
		for ( let j = 0; j < m; j ++ ) idx.push( n * m, at( 0, j + 1 ), at( 0, j ), n * m + 1, at( n - 1, j ), at( n - 1, j + 1 ) );

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	g.setIndex( idx );
	return finish( g, crease );

}

/** Rings that close a tube's end in a dome, and the dome's tip. `sign` is 1 for the far end, -1 for the near one. */
function dome( ring, sign, steps = 3 ) {

	const f = ring.frame, m = ring.length, r = ring.reduce( ( s, p ) => s + len( sub( p, f.p ) ) / m, 0 ), rings = [];
	for ( let k = 1; k <= steps; k ++ ) {

		const a = k / ( steps + 1 ) * Math.PI / 2;
		rings.push( ring.map( ( p ) => add( add( f.p, sub( p, f.p ), Math.cos( a ) ), f.t, sign * r * Math.sin( a ) ) ) );

	}

	return { rings, apex: add( f.p, f.t, sign * r ) };

}

/**
 * A tube swept along a path, with ends that are flat, domed or mitred against a cylinder.
 *
 * @param {Array<Array<number>>} pts - The centre line.
 * @param {number|Array<number>|function(number):(number|Array<number>)} radius - See `tubeRings`.
 * @param {Object} [o]
 * @param {number} [o.around=16] - Sides.
 * @param {Array<number>} [o.up] - Direction the first normal starts near; +Z by default.
 * @param {Object} [o.startCut] - Cylinder `{ point, axis, radius }` the first end is fitted against.
 * @param {Object} [o.endCut]
 * @param {boolean} [o.startRound=false]
 * @param {boolean} [o.endRound=false]
 * @param {number} [o.crease=40]
 * @return {BufferGeometry}
 */
export function sweep( pts, radius, { around = 16, up, startCut, endCut, startRound = false, endRound = false, crease = 40 } = {} ) {

	let rings = tubeRings( pts, radius, { around, up } );
	const first = rings[ 0 ], last = rings[ rings.length - 1 ], o = { crease };
	if ( startCut ) mitre( first, first.frame.t, startCut, true );
	if ( endCut ) mitre( last, last.frame.t, endCut, false );
	if ( startRound ) {

		const d = dome( first, - 1 );
		rings = [ ...d.rings.reverse(), ...rings ];
		o.startApex = d.apex;

	}

	if ( endRound ) {

		const d = dome( last, 1 );
		rings = [ ...rings, ...d.rings ];
		o.endApex = d.apex;

	}

	return loft( rings, o );

}

/**
 * The socket of a lug: a thin sleeve around a tube where it leaves a joint, fitted against the
 * tube it joins and ending in points above and below.
 *
 * @param {Array<number>} joint - Where the tube's centre line meets the axis of the one it joins.
 * @param {Array<number>} dir - Direction the tube leaves in.
 * @param {number} r - Outer radius of the sleeve.
 * @param {number} length - Length of sleeve showing beyond the joint.
 * @param {Object} [cut] - Cylinder the sleeve is fitted against.
 * @param {Object} [o]
 * @param {number} [o.amp=0] - How far the points reach beyond the sides.
 * @param {number} [o.inner] - Radius of the sleeve's inner wall, just under the tube's surface.
 * @param {number} [o.around=24]
 * @return {BufferGeometry}
 */
function sleeve( joint, dir, r, length, cut = null, { amp = 0, inner = r - 2, around = 24 } = {} ) {

	const d = unit( dir ), f = frames( [ joint, add( joint, d ) ] )[ 0 ];
	const base = cut ? cut.radius / Math.max( 0.3, Math.sqrt( 1 - Math.pow( dot( d, unit( cut.axis ) ), 2 ) ) ) : 0;
	const ring = ( rad, edge ) => {

		const out = [];
		for ( let j = 0; j < around; j ++ ) {

			const a = j / around * TAU;
			out.push( add( add( add( joint, f.n1, rad * Math.cos( a ) ), f.n2, rad * Math.sin( a ) ), d, edge ? base + length - amp * Math.cos( 2 * a ) : 0 ) );

		}

		return out;

	};

	const outer = ring( r, false ), within = ring( inner, false );
	if ( cut ) {

		mitre( outer, d, cut, true );
		mitre( within, d, cut, true );

	}

	return loft( [ outer, ring( r, true ), ring( inner, true ), within ], { loop: true } );

}

/** The outline that wraps a set of circles [ x, y, r ], as a shape. */
function hullShape( circles, n = 24 ) {

	const pts = [];
	for ( const [ x, y, r ] of circles ) for ( let k = 0; k < n; k ++ ) pts.push( [ x + r * Math.cos( k / n * TAU ), y + r * Math.sin( k / n * TAU ) ] );
	pts.sort( ( a, b ) => a[ 0 ] - b[ 0 ] || a[ 1 ] - b[ 1 ] );
	const turn = ( o, a, b ) => ( a[ 0 ] - o[ 0 ] ) * ( b[ 1 ] - o[ 1 ] ) - ( a[ 1 ] - o[ 1 ] ) * ( b[ 0 ] - o[ 0 ] ), half = ( list ) => {

		const h = [];
		for ( const p of list ) {

			while ( h.length >= 2 && turn( h[ h.length - 2 ], h[ h.length - 1 ], p ) <= 0 ) h.pop();
			h.push( p );

		}

		h.pop();
		return h;

	};

	return polygonShape( [ ...half( pts ), ...half( pts.slice().reverse() ) ] );

}

function polygonShape( pts ) {

	const s = new Shape();
	pts.forEach( ( p, i ) => i === 0 ? s.moveTo( p[ 0 ], p[ 1 ] ) : s.lineTo( p[ 0 ], p[ 1 ] ) );
	s.closePath();
	return s;

}

/** A band of changing width along a flat centre line, with round ends, as a shape. */
function stripShape( pts, w0, w1 = w0 ) {

	const n = pts.length, left = [], right = [], cap = ( p, tx, ty, w, flip ) => {

		const out = [];
		for ( let k = 1; k < 6; k ++ ) {

			const g = ( flip ? 1 : - 1 ) * ( Math.PI / 2 - k * Math.PI / 6 ), c = Math.cos( g ) * ( flip ? - 1 : 1 ), s = Math.sin( g );
			out.push( [ p[ 0 ] + w * ( tx * c - ty * s ), p[ 1 ] + w * ( ty * c + tx * s ) ] );

		}

		return out;

	};

	let tx = 1, ty = 0;
	for ( let i = 0; i < n; i ++ ) {

		const a = pts[ Math.max( i - 1, 0 ) ], b = pts[ Math.min( i + 1, n - 1 ) ], l = Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ), w = ( w0 + ( w1 - w0 ) * i / ( n - 1 ) ) / 2;
		tx = ( b[ 0 ] - a[ 0 ] ) / l;
		ty = ( b[ 1 ] - a[ 1 ] ) / l;
		left.push( [ pts[ i ][ 0 ] - ty * w, pts[ i ][ 1 ] + tx * w ] );
		right.push( [ pts[ i ][ 0 ] + ty * w, pts[ i ][ 1 ] - tx * w ] );
		if ( i === 0 ) left.start = cap( pts[ 0 ], tx, ty, w, true );

	}

	return polygonShape( [ ...right, ...cap( pts[ n - 1 ], tx, ty, w1 / 2, false ), ...left.reverse(), ...left.start ] );

}

/** A rectangle with rounded corners between two corners, as a shape or a hole. */
function roundedRect( x0, y0, x1, y1, r, hole = false ) {

	const s = hole ? new Path() : new Shape();
	s.moveTo( x0 + r, y0 );
	s.lineTo( x1 - r, y0 );
	s.absarc( x1 - r, y0 + r, r, - Math.PI / 2, 0, false );
	s.lineTo( x1, y1 - r );
	s.absarc( x1 - r, y1 - r, r, 0, Math.PI / 2, false );
	s.lineTo( x0 + r, y1 );
	s.absarc( x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false );
	s.lineTo( x0, y0 + r );
	s.absarc( x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false );
	return s;

}

/** A regular polygon as a hole, for small bores that do not need a smooth circle. */
function smallHole( x, y, r, n = 8 ) {

	const p = new Path();
	for ( let k = 0; k < n; k ++ ) {

		const a = - k / n * TAU;
		k === 0 ? p.moveTo( x + r, y ) : p.lineTo( x + r * Math.cos( a ), y + r * Math.sin( a ) );

	}

	p.closePath();
	return p;

}

const alongZ = ( g ) => g.rotateX( Math.PI / 2 ); // a part revolved about Y, laid along Z
const move = ( g, p ) => g.translate( p[ 0 ], p[ 1 ], p[ 2 ] || 0 );

// --- wheels ------------------------------------------------------------------------

/**
 * The parts of a wire-spoked wheel about the Z axis, centred on the origin: a tyre in tread
 * and sidewall, a box-section rim, a hub with two drilled flanges, and spokes laced tangentially
 * with their nipples.
 *
 * @param {Object} [o]
 * @param {number} [o.flange=19] - Radius of the circle of spoke holes in each flange.
 * @param {number} [o.left=35] - Distance of the left flange from the middle of the hub.
 * @param {number} [o.right=35]
 * @param {number} [o.width=100] - Over the locknuts.
 * @param {number} [o.spokes=32]
 * @param {number} [o.crosses=3] - How many other spokes each one crosses; 0 laces the wheel radially.
 * @return {{tread: BufferGeometry, wall: BufferGeometry, rim: BufferGeometry, hub: BufferGeometry, spokes: BufferGeometry, nipples: BufferGeometry}}
 *     `spokes.userData.ends` lists, for every spoke, its hub end and its rim end as six numbers.
 */
export function wheelGeometry( { flange = 19, left = 35, right = 35, width = 100, spokes = B.spokes, crosses = B.crosses } = {} ) {

	const R = B.wheelRadius, rho = B.tyreRadius, centre = R - rho - 1.2, bed = B.rimRadius - 12;
	const arc = ( r, from, to, n ) => {

		const out = [];
		for ( let i = 0; i <= n; i ++ ) {

			const a = ( from + ( to - from ) * i / n ) * DEG;
			out.push( [ centre + r * Math.cos( a ), r * Math.sin( a ) ] );

		}

		return out;

	};

	const wallProfile = [ ...arc( rho, - 126, 126, 28 ), [ B.rimRadius + 1, 7.5 ], [ B.rimRadius + 1, - 7.5 ]];
	wallProfile.push( wallProfile[ 0 ] );
	const treadProfile = [ ...arc( rho + 1.2, - 54, 54, 16 ), ...arc( rho - 0.6, 54, - 54, 16 ) ];
	treadProfile.push( treadProfile[ 0 ] );
	const r0 = B.rimRadius, rimProfile = [[ bed, - 5 ], [ bed + 4, - 10 ], [ r0 + 6, - 10 ], [ r0 + 6, - 8.4 ], [ r0, - 7.8 ], [ r0 - 2, - 7 ], [ r0 - 2, 7 ], [ r0, 7.8 ], [ r0 + 6, 8.4 ], [ r0 + 6, 10 ], [ bed + 4, 10 ], [ bed, 5 ], [ bed, - 5 ]];

	// the hub: an axle with locknuts, a waisted shell and a drilled flange at each end of it
	const o = width / 2, shell = alongZ( revolve( [
		[ 0, - o ], [ 8.5, - o ], [ 8.5, - o + 7 ], [ 6.5, - o + 7 ], [ 6.5, - left - 9 ], [ 13, - left - 7 ], [ 13, - left + 2 ], [ 11, - left + 9 ],
		[ 10, 0 ], [ 11, right - 9 ], [ 13, right - 2 ], [ 13, right + 7 ], [ 6.5, right + 9 ], [ 6.5, o - 7 ], [ 8.5, o - 7 ], [ 8.5, o ], [ 0, o ]
	], 32 ) );
	const half = spokes / 2, pitch = TAU / half, plate = ( phase ) => {

		const s = new Shape();
		s.absarc( 0, 0, flange + 4.5, 0, TAU, false );
		s.holes.push( circlePath( 0, 0, 12 ) );
		for ( let k = 0; k < half; k ++ ) s.holes.push( smallHole( flange * Math.cos( phase + k * pitch ), flange * Math.sin( phase + k * pitch ), 1.3 ) );
		return extrude( s, 3, { chamfer: 0.5, curveSegments: 40 } );

	};

	const hub = assemble( [ shell, plate( 0 ).translate( 0, 0, - left ), plate( pitch / 2 ).translate( 0, 0, right ) ] );

	// lacing: rim holes alternate between the flanges, and on each flange the spokes leave
	// alternately ahead of and behind the hole they came from, by `crosses` hole pitches
	const wires = [], nips = [], ends = [], centreLines = [];
	for ( let j = 0; j < spokes; j ++ ) {

		const side = j % 2 === 0 ? - 1 : 1, leading = Math.floor( j / 2 ) % 2 === 0;
		const rimAngle = j * TAU / spokes, hubAngle = rimAngle + ( leading ? - 1 : 1 ) * crosses * pitch;
		const z = side < 0 ? - left : right, out = side * ( leading ? 1 : - 1 ) * 2.6; // leading spokes have their heads inside the flange
		const h = [ flange * Math.cos( hubAngle ), flange * Math.sin( hubAngle ), z + out ];
		const n = [ ( bed - 2 ) * Math.cos( rimAngle ), ( bed - 2 ) * Math.sin( rimAngle ), 0 ], d = unit( sub( n, h ) );
		wires.push( rod( h, n, 1, 6 ), rod( [ h[ 0 ], h[ 1 ], z + out * 1.15 ], [ h[ 0 ], h[ 1 ], z - out * 0.9 ], 1, 6 ), rod( [ h[ 0 ], h[ 1 ], z - out * 0.8 ], [ h[ 0 ], h[ 1 ], z - out * 1.2 ], 2, 8 ) );
		nips.push( orient( revolve( [[ 0, 0 ], [ 1.9, 0 ], [ 1.9, 7 ], [ 2.5, 7.6 ], [ 2.5, 13 ], [ 0, 13 ]], 8 ), add( n, d, - 9 ), d ) );
		ends.push( ...h, ...n );
		centreLines.push( ...h, ...add( n, d, - 9 ) );

	}

	// the valve stands between two spokes
	const va = TAU / spokes / 2, vd = [ Math.cos( va ), Math.sin( va ), 0 ];
	nips.push( rod( add( [ 0, 0, 0 ], vd, bed + 2 ), add( [ 0, 0, 0 ], vd, bed - 30 ), 2.8, 10 ), rod( add( [ 0, 0, 0 ], vd, bed - 28 ), add( [ 0, 0, 0 ], vd, bed - 38 ), 3.6, 10 ) );
	const wire = assemble( wires, centreLines ); // a line down each spoke keeps it visible when it is thinner than a pixel
	wire.userData.ends = ends;
	return {
		tread: alongZ( revolve( treadProfile, 96 ) ), wall: alongZ( revolve( wallProfile, 96 ) ), rim: alongZ( revolve( rimProfile, 96 ) ),
		hub, spokes: wire, nipples: assemble( nips )
	};

}

/** A quick-release skewer's two ends, outside dropouts `half` either side of the wheel's middle: a nut on the right and a cam lever on the left, lying along `lever`. */
function skewerGeometry( half, lever ) {

	const z = half + 5, l = unit( lever );
	return assemble( [
		alongZ( revolve( [[ 0, z ], [ 8, z ], [ 8, z + 7 ], [ 5.5, z + 11 ], [ 0, z + 11 ]], 20 ) ),
		alongZ( revolve( [[ 0, - z - 9 ], [ 6, - z - 9 ], [ 8, - z - 7 ], [ 8, - z ], [ 0, - z ]], 20 ) ),
		sweep( filletPath( [[ 0, 0, - z - 5 ], [ 0, 0, - z - 13 ], [ l[ 0 ] * 52, l[ 1 ] * 52, - z - 9 ]], 6 ), ( s ) => [ 3.2, 4.5 + 2 * s ], { around: 10, up: [ 1, 0, 0 ], endRound: true } )
	] );

}

// --- frame -------------------------------------------------------------------------

/** The part of the frame that never changes: seat tube, bottom bracket shell, stays, dropouts and the lug at the seat. */
function frameRearGeometry( L ) {

	const bb = p3( L.bb ), rear = p3( L.rear ), seatTop = p3( L.seatTop ), sd = p3( L.seatDir ), back = [ - sd[ 1 ], sd[ 0 ], 0 ];
	const shell = { point: bb, axis: [ 0, 0, 1 ], radius: 20 }, lug = { point: seatTop, axis: sd, radius: 16 };
	const toBB = unit( sub( bb, rear ) ), toSeat = unit( sub( p3( L.cluster ), rear ) ), stay = len( sub( p3( L.cluster ), rear ) );
	const pieces = [
		sweep( [ bb, seatTop ], 14.3, { startCut: shell, around: 24 } ),
		move( alongZ( revolve( [[ 0, - 34 ], [ 18.5, - 34 ], [ 20, - 32.5 ], [ 20, 32.5 ], [ 18.5, 34 ], [ 0, 34 ]], 40 ) ), bb ),
		sleeve( bb, sd, 16.2, 24, shell, { amp: 7, inner: 13.8 } ),
		sleeve( add( seatTop, sd, 2 ), [ - sd[ 0 ], - sd[ 1 ], 0 ], 16, 50, null, { amp: 7, inner: 13.8 } ),
		rod( add( add( add( seatTop, sd, - 8 ), back, 18 ), [ 0, 0, - 1 ], 11 ), add( add( add( seatTop, sd, - 8 ), back, 18 ), [ 0, 0, 1 ], 11 ), 4.6, 14 ),
		rod( add( seatTop, sd, - 8 ), add( add( seatTop, sd, - 8 ), back, 17 ), 6.5, 12 )
	];
	for ( const side of [ 1, - 1 ] ) {

		const p0 = add( add( bb, toBB, - 4 ), [ 0, 0, side ], 23 ), p1 = add( add( bb, toBB, - 120 ), [ 0, 0, side ], 26 ), p2 = add( add( rear, toBB, 20 ), [ 0, 0, side ], 67.5 );
		pieces.push( sweep( filletPath( [ p0, p1, p2 ], 220 ), ( s ) => 10 - 3.5 * s, { startCut: shell, endRound: true } ) );
		pieces.push( sleeve( p0, sub( p1, p0 ), 11.6, 14, shell, { amp: 4, inner: 9.2, around: 16 } ) );
		const s0 = add( add( rear, toSeat, 22 ), [ 0, 0, side ], 67.5 ), s1 = add( p3( L.cluster ), [ 0, 0, side ], 21 );
		pieces.push( sweep( [ s0, s1 ], ( s ) => 6 + 1.2 * s, { endCut: lug, startRound: true } ) );
		const plate = hullShape( [[ 0, 0, 15 ], [ toBB[ 0 ] * 26, toBB[ 1 ] * 26, 7.5 ], [ toSeat[ 0 ] * 28, toSeat[ 1 ] * 28, 7 ]] );
		plate.holes.push( circlePath( 0, 0, 5 ) );
		pieces.push( extrude( plate, 5, { chamfer: 1 } ).translate( rear[ 0 ], rear[ 1 ], side * 67.5 ) );

	}

	// the bridge the rear brake hangs from
	const reach = BRAKE_TRACK + 46, bz = 67.5 + ( 21 - 67.5 ) * ( reach - 22 ) / ( stay - 22 ), bridge = add( rear, toSeat, reach );
	pieces.push( rod( add( bridge, [ 0, 0, - 1 ], bz ), add( bridge, [ 0, 0, 1 ], bz ), 5.5, 14 ) );
	return assemble( pieces );

}

/** The part of the frame that follows the fork: head tube, top tube and down tube with the sockets of their lugs. */
function frameFrontGeometry( L ) {

	const bb = p3( L.bb ), ax = p3( L.axis ), headLow = p3( L.headLow ), sd = p3( L.seatDir ), H = B.headTube;
	const shell = { point: bb, axis: [ 0, 0, 1 ], radius: 20 }, head = { point: headLow, axis: ax, radius: 15.9 }, headLug = { point: headLow, axis: ax, radius: 17.6 };
	const seat = { point: bb, axis: sd, radius: 14.3 }, seatLug = { point: bb, axis: sd, radius: 16 };
	const topSeat = p3( L.topSeat ), topHead = p3( L.topHead ), downHead = p3( L.downHead );
	return assemble( [
		orient( revolve( [[ 0, 0 ], [ 17.6, 0 ], [ 17.6, 52 ], [ 15.9, 53.5 ], [ 15.9, H - 47.5 ], [ 17.6, H - 46 ], [ 17.6, H ], [ 0, H ]], 40 ), headLow, ax ),
		sweep( [ topSeat, topHead ], 12.7, { startCut: seat, endCut: head, around: 24 } ),
		sleeve( topHead, sub( topSeat, topHead ), 14.3, 30, headLug, { amp: 8, inner: 12.2 } ),
		sleeve( topSeat, sub( topHead, topSeat ), 14.3, 30, seatLug, { amp: 8, inner: 12.2 } ),
		sweep( [ bb, downHead ], 14.3, { startCut: shell, endCut: head, around: 24 } ),
		sleeve( downHead, sub( bb, downHead ), 16.2, 32, headLug, { amp: 9, inner: 13.8 } ),
		sleeve( bb, sub( downHead, bb ), 16.2, 24, shell, { amp: 7, inner: 13.8 } )
	] );

}

// --- fork, headset and stem (in the steering assembly's own axes) --------------------

/** How a fork blade runs from the crown down to the fork end: straight, then swept forward on a 250 mm bend. */
function bladePath( L, side ) {

	const bend = 250, turn = Math.acos( 1 - L.forkOffset / bend ), y0 = - L.along + bend * Math.sin( turn ), stop = turn - 14 / bend, pts = [[ 0, - 8, side * 47 ]];
	if ( stop < 0.02 ) return [ pts[ 0 ], [ L.forkOffset, - L.along + 14, side * 52.5 ]];
	const n = Math.ceil( stop / 0.06 );
	for ( let k = 0; k <= n; k ++ ) {

		const a = stop * k / n;
		pts.push( [ bend * ( 1 - Math.cos( a ) ), y0 - bend * Math.sin( a ), side * ( 49.5 + 3 * k / n ) ] );

	}

	return pts;

}

/**
 * The fork, with the steering axis along +Y through the origin, which is the crown race, and
 * +X ahead of the axis: crown, two raked blades and the fork ends at ( offset, -along ).
 */
function forkGeometry( L ) {

	const crown = polygonShape( [[ - 59, - 27 ], [ - 56, - 31 ], [ - 30, - 31 ], [ - 18, - 26 ], [ 18, - 26 ], [ 30, - 31 ], [ 56, - 31 ], [ 59, - 27 ], [ 59, - 11 ], [ 54, - 7 ], [ 22, - 1 ], [ - 22, - 1 ], [ - 54, - 7 ], [ - 59, - 11 ]] );
	const pieces = [ extrude( crown, 30, { chamfer: 3 } ).rotateY( Math.PI / 2 ), revolve( [[ 0, - 2 ], [ 15.5, - 2 ], [ 15.5, 0.5 ], [ 12.7, 2 ], [ 12.7, HEADSET_LOW + 2 ], [ 0, HEADSET_LOW + 2 ]], 32 ) ];
	const axle = [ L.forkOffset, - L.along ];
	for ( const side of [ 1, - 1 ] ) {

		const path = bladePath( L, side ), end = path[ path.length - 1 ];
		pieces.push( sweep( path, ( s ) => 12.5 - 6 * smoothstep( 0.25, 1, s ), { endRound: true } ) );
		pieces.push( extrude( hullShape( [[ axle[ 0 ], axle[ 1 ], 11 ], [ end[ 0 ], end[ 1 ], 6.5 ]] ), 5, { chamfer: 1 } ).translate( 0, 0, side * 52.5 ) );

	}

	return assemble( pieces );

}

/** Headset cups, locknut and a quill stem, in the steering axes; the stem ends in the clamp around the handlebar. */
function stemGeometry( L ) {

	const y0 = HEADSET_LOW + B.headTube, yq = y0 + HEADSET_HIGH + QUILL, s = Math.sin( L.headAngle ), c = Math.cos( L.headAngle );
	const bar = [ B.stem * s, yq - B.stem * c, 0 ], clamp = { point: bar, axis: [ 0, 0, 1 ], radius: 15 }, under = [ bar[ 0 ] - 14 * c - 6 * s, bar[ 1 ] - 14 * s + 6 * c ];
	return assemble( [
		revolve( [[ 0, 0.5 ], [ 16.5, 0.5 ], [ 17.2, 4 ], [ 18.6, 5 ], [ 18.6, 11 ], [ 17.8, HEADSET_LOW ], [ 0, HEADSET_LOW ]], 36 ),
		revolve( [[ 0, y0 ], [ 17.8, y0 ], [ 18.6, y0 + 3 ], [ 18.6, y0 + 9 ], [ 17, y0 + 11 ], [ 17, y0 + 14 ], [ 0, y0 + 14 ]], 36 ),
		revolve( [[ 0, y0 + 14 ], [ 18, y0 + 14 ], [ 18, y0 + HEADSET_HIGH - 1.5 ], [ 16.5, y0 + HEADSET_HIGH ], [ 0, y0 + HEADSET_HIGH ]], 6 ),
		sweep( filletPath( [[ 0, y0 + HEADSET_HIGH - 4, 0 ], [ 0, yq, 0 ], bar ], 20 ), ( t ) => 11.1 + 1.4 * smoothstep( 0.45, 1, t ), { endCut: clamp, around: 20 } ),
		move( alongZ( revolve( [[ 0, - 17 ], [ 14, - 17 ], [ 15, - 16 ], [ 15, 16 ], [ 14, 17 ], [ 0, 17 ]], 32 ) ), bar ),
		rod( [ under[ 0 ], under[ 1 ], - 12 ], [ under[ 0 ], under[ 1 ], 12 ], 5, 12 ),
		rod( [ 0, yq - 8, 0 ], [ 0, yq + 2, 0 ], 5.5, 12, [ 1, 0, 0 ] )
	] );

}

// --- handlebar and levers (X forward, Y up, origin in the stem's clamp) --------------

/** Centre line of half a drop handlebar, from the clamp out to the end of the drop. */
function barPath( side, from = 0 ) {

	const w = B.barWidth / 2;
	return filletPath( [[ 0, 0, side * from ], [ 0, 0, side * w ], [ 94, - 10, side * w ], [ 90, - 128, side * w ], [ - 28, - 137, side * w ]], [ 40, 43, 52 ], 0.16 );

}

/** The bare handlebar with its thicker middle. */
function barGeometry() {

	const path = [ ...barPath( - 1 ).reverse(), ...barPath( 1 ).slice( 1 ) ];
	return assemble( [ sweep( path, 11.9, { around: 14 } ), alongZ( revolve( [[ 0, - 46 ], [ 11.9, - 46 ], [ 13, - 40 ], [ 13, 40 ], [ 11.9, 46 ], [ 0, 46 ]], 24 ) ) ] );

}

/** The tape wound around one half of the handlebar, with the line of its wrap, and a plug in the end. */
function tapeGeometry( side ) {

	const path = barPath( side, 54 ), g = sweep( path, 13.6, { up: [ 1, 0, 0 ], around: 14, startRound: false, endRound: false } );
	// the edge of the tape runs around the bar as a helix
	const dense = [];
	for ( let i = 0; i < path.length - 1; i ++ ) {

		const n = Math.max( 1, Math.round( len( sub( path[ i + 1 ], path[ i ] ) ) / 3 ) );
		for ( let k = 0; k < n; k ++ ) dense.push( add( path[ i ], sub( path[ i + 1 ], path[ i ] ), k / n ) );

	}

	const f = frames( dense, [ 1, 0, 0 ] ), ink = [];
	let total = 0, previous = null;
	for ( let i = 0; i < f.length; i ++ ) {

		if ( i > 0 ) total += len( sub( dense[ i ], dense[ i - 1 ] ) );
		const a = side * total / 26 * TAU, p = add( add( f[ i ].p, f[ i ].n1, 13.75 * Math.cos( a ) ), f[ i ].n2, 13.75 * Math.sin( a ) );
		if ( previous ) ink.push( ...previous, ...p );
		previous = p;

	}

	const end = path[ path.length - 1 ], out = unit( sub( end, path[ path.length - 2 ] ) );
	return assemble( [ g, rod( add( end, out, - 2 ), add( end, out, 4 ), 12.6, 14, [ 1, 0, 0 ] ) ], ink );

}

/** The body of a brake lever, clamped to the bend of the bar; drawn at z = 0. */
function hoodGeometry() {

	const [ x, y ] = HOOD;
	return sweep( smooth( [[ x - 20, y - 12, 0 ], [ x + 6, y + 7, 0 ], [ x + 36, y + 16, 0 ], [ x + 58, y + 22, 0 ], [ x + 70, y + 36, 0 ]], 6 ), ( s ) => [ 15 - 4.5 * s, 20 - 11 * smoothstep( 0.15, 1, s ) ], { around: 16, startRound: true, endRound: true } );

}

/** A brake lever's blade, hanging from its pivot on the origin. */
function leverGeometry() {

	return sweep( smooth( [[ - 3, 4, 0 ], [ 9, - 6, 0 ], [ 17, - 38, 0 ], [ 15, - 76, 0 ], [ 5, - 108, 0 ]], 6 ), ( s ) => [ 7.5 - 1.5 * s, 4.6 - 1.2 * s ], { around: 12, startRound: true, endRound: true } );

}

// --- saddle ------------------------------------------------------------------------

/** A saddle's shell with its top over the origin, nose towards +X. */
function saddleGeometry() {

	const width = smooth( [[ 0, 34 ], [ 0.035, 56 ], [ 0.11, 69 ], [ 0.24, 71 ], [ 0.42, 50 ], [ 0.58, 31 ], [ 0.78, 23 ], [ 0.95, 19 ], [ 1, 10 ]], 6 );
	const rings = [], around = 20;
	for ( const [ u, w ] of width ) {

		const lift = 9 * Math.pow( Math.max( 0, 1 - u / 0.3 ), 2 ) + 3 * Math.pow( Math.max( 0, ( u - 0.75 ) / 0.25 ), 2 ) - 2; // the tail kicks up and the nose lifts a little
		const thin = 0.55 + 0.45 * smoothstep( 0, 0.06, u ) * ( 1 - smoothstep( 0.94, 1, u ) ), ring = [];
		for ( let j = 0; j < around; j ++ ) {

			// counter-clockwise seen from the nose, so the top of the ring is where the sine is negative
			const a = j / around * TAU, cs = Math.cos( a ), sn = Math.sin( a );
			ring.push( [ - 132 + 268 * u, lift - 9 * thin - ( sn < 0 ? 9 : 15 - 5 * u ) * thin * Math.sign( sn ) * Math.pow( Math.abs( sn ), 0.8 ), w * Math.sign( cs ) * Math.pow( Math.abs( cs ), 0.75 ) ] );

		}

		rings.push( ring );

	}

	return loft( rings, { crease: 50 } );

}

/** Seat post, clamp and saddle rails; the origin is the top of the saddle and the post runs down `dir`. */
function seatPostGeometry( dir, length ) {

	const d = unit( dir ), at = ( y ) => [ d[ 0 ] * y / d[ 1 ], y, 0 ], pieces = [
		rod( add( at( - 48 ), d, - length ), at( - 48 ), 13.6, 24 ),
		rod( at( - 52 ), at( - 40 ), 11, 16 ),
		rod( add( at( - 37 ), [ 0, 0, - 1 ], 27 ), add( at( - 37 ), [ 0, 0, 1 ], 27 ), 8.5, 16 )
	];
	for ( const side of [ 1, - 1 ] ) pieces.push( sweep( filletPath( [[ - 100, - 20, side * 30 ], [ - 62, - 37, side * 22 ], [ 52, - 37, side * 22 ], [ 100, - 18, side * 8 ]], 14 ), 3.5, { around: 8 } ) );
	return assemble( pieces );

}

// --- cranks, sprockets and chain -------------------------------------------------------

/** The outline of a chain sprocket, a tooth space on the +X axis. */
function sprocketShape( teeth ) {

	const rp = B.chainPitch / ( 2 * Math.sin( Math.PI / teeth ) ), pts = [];
	const flank = [[ - 0.45, 3.5 ], [ - 0.38, 2.6 ], [ - 0.3, 0.2 ], [ - 0.2, - 2 ], [ - 0.1, - 3.5 ], [ 0, - 3.95 ], [ 0.1, - 3.5 ], [ 0.2, - 2 ], [ 0.3, 0.2 ], [ 0.38, 2.6 ], [ 0.45, 3.5 ]];
	for ( let i = 0; i < teeth; i ++ ) for ( const [ f, dr ] of flank ) pts.push( [ ( rp + dr ) * Math.cos( ( i + f ) * TAU / teeth ), ( rp + dr ) * Math.sin( ( i + f ) * TAU / teeth ) ] );
	return polygonShape( pts );

}

/** Chainring, spider, both crank arms and the axle between them, about Z with the right arm up +Y. */
function crankGeometry() {

	const z = B.chainline, ring = sprocketShape( B.chainring ), pieces = [];
	ring.holes.push( circlePath( 0, 0, 59 ) );
	const outline = [];
	for ( let k = 0; k < 360; k ++ ) {

		// five arms out to the bolt circle, about a round boss
		const a = k * DEG, off = Math.abs( ( ( a - Math.PI / 2 + Math.PI / 5 ) % ( TAU / 5 ) + TAU / 5 ) % ( TAU / 5 ) - Math.PI / 5 );
		const r = Math.max( 27, Math.min( 9 / Math.max( 1e-3, Math.sin( off ) ), 71 / Math.cos( off ) ) );
		outline.push( [ r * Math.cos( a ), r * Math.sin( a ) ] );

	}

	const arm = ( sign ) => {

		const ra = 17, rb = 11.5, a = Math.asin( ( ra - rb ) / B.crank ), s = new Shape();
		s.absarc( 0, 0, ra, Math.PI - a, TAU + a, false );
		s.absarc( 0, B.crank, rb, a, Math.PI - a, false );
		s.closePath();
		const g = extrude( s, 13, { chamfer: 2.5, curveSegments: 24 } ).translate( 0, 0, 62 );
		return sign > 0 ? g : g.rotateY( Math.PI ).rotateZ( Math.PI ); // the left arm points the other way

	};

	const chainring = extrude( ring, 2.4, { chamfer: 0.5, curveSegments: 48 } ).translate( 0, 0, z );
	pieces.push( extrude( polygonShape( outline ), 5, { chamfer: 1 } ).translate( 0, 0, z + 3.8 ), arm( 1 ), arm( - 1 ) );
	pieces.push( alongZ( revolve( [[ 0, - 56 ], [ 8.5, - 56 ], [ 8.5, z + 6 ], [ 16, z + 6 ], [ 16, 56 ], [ 0, 56 ]], 24 ) ) );
	for ( let k = 0; k < 5; k ++ ) {

		const a = Math.PI / 2 + k * TAU / 5;
		pieces.push( alongZ( revolve( [[ 0, z - 2.6 ], [ 4.6, z - 2.6 ], [ 4.6, z + 7.6 ], [ 0, z + 7.6 ]], 12 ) ).translate( 65 * Math.cos( a ), 65 * Math.sin( a ), 0 ) );

	}

	for ( const side of [ 1, - 1 ] ) pieces.push( alongZ( revolve( [[ 0, 67 ], [ 10, 67 ], [ 10, 69.5 ], [ 8, 70.5 ], [ 0, 70.5 ]], 16 ) ).rotateX( side > 0 ? 0 : Math.PI ) );
	return { chainring, arms: assemble( pieces ) };

}

/** A platform pedal on its spindle along Z, the crank's face on the origin; `side` is 1 on the right. */
function pedalGeometry( side ) {

	const plate = roundedRect( - 32, 10, 32, 82, 8 );
	plate.holes.push( roundedRect( - 25, 17, - 10, 75, 4, true ), roundedRect( 10, 17, 25, 75, 4, true ) );
	const cage = extrude( plate, 13, { chamfer: 1.5, curveSegments: 6 } ).rotateX( Math.PI / 2 ); // the plate's long side now runs along Z
	const g = assemble( [ cage, alongZ( revolve( [[ 0, 0 ], [ 5, 0 ], [ 5, 8 ], [ 8.5, 10 ], [ 8.5, 85 ], [ 6, 88 ], [ 0, 88 ]], 16 ) ) ] );
	return side > 0 ? g : g.rotateY( Math.PI );

}

/** The rear sprocket on its freewheel body, about Z, a tooth space on +X. */
function sprocketGeometry() {

	const ring = sprocketShape( B.sprocket );
	ring.holes.push( circlePath( 0, 0, 17 ) );
	return assemble( [
		extrude( ring, 2.4, { chamfer: 0.5, curveSegments: 32 } ).translate( 0, 0, B.chainline ),
		alongZ( revolve( [[ 13.5, 30 ], [ 21, 30 ], [ 21, 38 ], [ 19, 39.5 ], [ 19, 54 ], [ 13.5, 54 ], [ 13.5, 30 ]], 32 ) )
	] );

}

/** One link of roller chain along X, its pins half a pitch either side of the origin: the outer plates with their pin ends, or the inner plates with their rollers. */
function chainLinkGeometry( outer ) {

	const p = B.chainPitch / 2, pts = [];
	for ( const sign of [ 1, - 1 ] ) {

		// a round end about each pin and a waist between them
		for ( let k = 0; k <= 8; k ++ ) pts.push( [ sign * ( p + 4.1 * Math.sin( k * Math.PI / 8 ) ), - sign * 4.1 * Math.cos( k * Math.PI / 8 ) ] );
		for ( let k = 1; k < 8; k ++ ) pts.push( [ sign * p * ( 1 - k / 4 ), sign * ( 4.1 - 1.3 * Math.pow( Math.sin( k * Math.PI / 8 ), 2 ) ) ] );

	}

	const plate = ( z ) => extrude( polygonShape( pts ), 1, {} ).translate( 0, 0, z ), pieces = outer ? [ plate( 3.7 ), plate( - 3.7 ) ] : [ plate( 2.6 ), plate( - 2.6 ) ];
	for ( const x of [ - p, p ] ) pieces.push( outer ? alongZ( revolve( [[ 0, - 4.9 ], [ 1.9, - 4.9 ], [ 1.9, 4.9 ], [ 0, 4.9 ]], 8 ) ).translate( x, 0, 0 ) : alongZ( revolve( [[ 0, - 2.1 ], [ 3.9, - 2.1 ], [ 3.9, 2.1 ], [ 0, 2.1 ]], 10 ) ).translate( x, 0, 0 ) );
	return assemble( pieces );

}

// --- brakes ------------------------------------------------------------------------

/**
 * A side-pull brake caliper. Its bolt lies along X through the origin, the wheel's axle is down
 * -Y and the pads close along Z. `first` is the arm that reaches over the top to the cable's
 * anchor, `second` the one that carries the cable's adjuster; each pad comes apart from its arm.
 *
 * @param {number} reach - From the bolt down to the middle of the pads.
 * @return {{bolt: BufferGeometry, first: BufferGeometry, second: BufferGeometry, pads: Array<BufferGeometry>, entry: Array<number>}}
 *     `entry` is where the cable's housing ends on the adjuster.
 */
function caliperGeometry( reach ) {

	const k = reach / 45, flat = ( z, y ) => [ - z, y * k ], arc = ( cz, from, to, n = 12 ) => {

		const out = [];
		for ( let i = 0; i <= n; i ++ ) {

			const a = ( from + ( to - from ) * i / n ) * DEG;
			out.push( flat( cz + 26 * Math.cos( a ), - 24 + 26 * Math.sin( a ) ) );

		}

		return out;

	};

	// outlines are drawn looking along the bolt and stood up into the caliper's plane
	const stand = ( shape, depth, x ) => extrude( shape, depth, { chamfer: 0.8, curveSegments: 8 } ).rotateY( Math.PI / 2 ).translate( x, 0, 0 );
	const holder = ( z ) => extrude( roundedRect( - 22, - reach - 5.5, 22, - reach + 5.5, 2 ), 7, { chamfer: 1 } ).translate( 6, 0, z );
	const pad = ( z ) => extrude( roundedRect( - 20, - reach - 4.5, 20, - reach + 4.5, 1.5 ), 5, { chamfer: 0.6 } ).translate( 6, 0, z );
	return {
		bolt: assemble( [ rod( [ - 16, 0, 0 ], [ 15, 0, 0 ], 3.6, 12 ), rod( [ 13, 0, 0 ], [ 17.5, 0, 0 ], 6.5, 6 ) ] ),
		first: assemble( [
			stand( stripShape( [ ...arc( - 4, 232, 84 ), ...smooth( [ flat( 0.5, 1.6 ), flat( 15, 5 ), flat( 29, 3 ) ], 5 ).slice( 1 ) ], 11, 9.5 ), 6, 3.2 ),
			holder( - 17.5 ), rod( [ 6.5, 3 * k, 29 ], [ 11.5, 3 * k, 29 ], 4.2, 6 )
		] ),
		second: assemble( [
			stand( stripShape( [ flat( 0, 0 ), ...arc( 4, 68, - 52 ) ], 11, 10.5 ), 6, 9.6 ),
			stand( stripShape( smooth( [ flat( 12, - 2 ), flat( 16, 13 ), flat( 29, 25 ) ], 5 ), 10, 9 ), 5, 9.2 ),
			holder( 17.5 ), rod( [ 9.5, 22 * k, 29 ], [ 9.5, 35 * k, 29 ], 3.6, 10 ), rod( [ 9.5, 3 * k, 29 ], [ 9.5, 22 * k, 29 ], 0.9, 6 )
		] ),
		pads: [ pad( - 14.5 ), pad( 14.5 ) ],
		entry: [ 9.5, 35 * k, 29 ]
	};

}

// --- the rider -----------------------------------------------------------------------

/** A limb along +Y from one joint to the next: round at both joints, with a swell of muscle between them. */
function limbGeometry( length, r0, r1, swell = 0, where = 0.35 ) {

	const pts = [];
	for ( let i = 0; i <= 10; i ++ ) pts.push( [ 0, length * i / 10, 0 ] );
	return sweep( pts, ( s ) => r0 + ( r1 - r0 ) * s + swell * Math.exp( - Math.pow( ( s - where ) / 0.24, 2 ) ), { around: 14, startRound: true, endRound: true } );

}

/** A body of oval sections stacked up +Y: `stations` are [ y, half width along Z, half depth along X, shift along X ]. */
function bodyGeometry( stations, power = 0.9, around = 24, tip = 0.45 ) {

	const fine = smooth( stations, 4 ), rings = fine.map( ( [ y, w, d, c ] ) => {

		const ring = [];
		for ( let j = 0; j < around; j ++ ) {

			const a = j / around * TAU, cs = Math.cos( a ), sn = Math.sin( a );
			ring.push( [ c + d * Math.sign( sn ) * Math.pow( Math.abs( sn ), power ), y, w * Math.sign( cs ) * Math.pow( Math.abs( cs ), power ) ] );

		}

		return ring;

	} );
	const first = fine[ 0 ], last = fine[ fine.length - 1 ];
	return loft( rings, { startApex: [ first[ 3 ], first[ 0 ] - first[ 2 ] * tip, 0 ], endApex: [ last[ 3 ], last[ 0 ] + last[ 2 ] * tip, 0 ], crease: 70 } );

}

const torsoGeometry = () => bodyGeometry( [[ - 90, 84, 54, 0 ], [ - 62, 136, 84, - 2 ], [ 0, 160, 94, 0 ], [ 110, 146, 88, 4 ], [ 215, 134, 80, 8 ], [ 330, 152, 94, 18 ], [ 440, 172, 92, 20 ], [ 500, 180, 80, 16 ], [ 545, 142, 66, 12 ], [ 574, 62, 54, 12 ]] );

/** A plain head, its middle on the origin and its face towards +X: an egg that narrows to the chin. */
function headGeometry() {

	const stations = [];
	for ( let k = 0; k <= 14; k ++ ) {

		const a = ( - 84 + k * 12 ) * DEG, up = Math.sin( a ), out = Math.cos( a ), jaw = up < 0 ? 1 + 0.24 * up : 1;
		stations.push( [ 104 * up, 70 * out * jaw, 88 * Math.pow( out, 0.9 ) * ( up < 0 ? 1 + 0.14 * up : 1 ), up < 0 ? - 14 * up : - 6 * up ] );

	}

	return bodyGeometry( stations, 1, 24, 0.1 );

}

const handGeometry = () => bodyGeometry( [[ - 6, 26, 15, 0 ], [ 22, 34, 16, 0 ], [ 56, 37, 15, 0 ], [ 84, 30, 13, 0 ], [ 100, 18, 9, 0 ]], 0.8, 16 );

/** A shoe with the ankle on the origin, toe towards +X and its sole 97 below. */
function footGeometry() {

	// stations along the shoe: x, height of its top, half width
	const rings = smooth( [[ - 68, - 60, 12 ], [ - 62, - 42, 23 ], [ - 45, - 16, 32 ], [ 0, - 8, 37 ], [ 50, - 30, 41 ], [ 110, - 54, 46 ], [ 165, - 66, 40 ], [ 198, - 76, 25 ], [ 205, - 83, 13 ]], 4 ).map( ( [ x, top, w ] ) => {

		const sole = - 97 + 5 * Math.pow( Math.max( 0, ( x - 120 ) / 85 ), 2 ), middle = ( top + sole ) / 2, h = ( top - sole ) / 2, ring = [];
		for ( let j = 0; j < 16; j ++ ) {

			// flat under the sole, round over the top; counter-clockwise seen from the toe
			const a = j / 16 * TAU, cs = Math.cos( a ), sn = Math.sin( a );
			ring.push( [ x, middle - h * Math.sign( sn ) * Math.pow( Math.abs( sn ), sn > 0 ? 0.45 : 0.9 ), w * Math.sign( cs ) * Math.pow( Math.abs( cs ), 0.8 ) ] );

		}

		return ring;

	} );
	return loft( rings, { crease: 70 } );

}

// --- the model -------------------------------------------------------------------------

const GEOMETRY = /*@__PURE__*/ new Map(), PROTOTYPE = /*@__PURE__*/ new Map();
const X_AXIS = /*@__PURE__*/ new Vector3( 1, 0, 0 ), Z_AXIS = /*@__PURE__*/ new Vector3( 0, 0, 1 );
const _a = /*@__PURE__*/ new Vector3(), _b = /*@__PURE__*/ new Vector3(), _c = /*@__PURE__*/ new Vector3(), _d = /*@__PURE__*/ new Vector3(), _e = /*@__PURE__*/ new Vector3(), _f = /*@__PURE__*/ new Vector3();
const _x = /*@__PURE__*/ new Vector3(), _y = /*@__PURE__*/ new Vector3(), _z = /*@__PURE__*/ new Vector3(), _pole = /*@__PURE__*/ new Vector3(), _sum = /*@__PURE__*/ new Vector3();
const _q = /*@__PURE__*/ new Quaternion(), _qx = /*@__PURE__*/ new Quaternion(), _qp = /*@__PURE__*/ new Quaternion(), _qt = /*@__PURE__*/ new Quaternion(), _ql = /*@__PURE__*/ new Quaternion();
const _basis = /*@__PURE__*/ new Matrix4(), REST = {};

/** Builds a geometry once and hands the same one to every model that asks for it by `key`. */
function shared( key, build ) {

	let g = GEOMETRY.get( key );
	if ( g === undefined ) GEOMETRY.set( key, g = build() );
	return g;

}

/**
 * A part in the standard look. With a `key`, the geometry, its outlines and its materials are
 * made once and every model gets a clone that shares them; without one the part is the caller's own.
 */
function part( key, build, color, options ) {

	const make = ( g ) => inkedMesh( g, Object.assign( { color, cap: 'none' }, options ) );
	if ( key === null ) {

		const mesh = make( build() );
		mesh.userData.own = true;
		return mesh;

	}

	const id = `${ key }|${ color }|${ options ? JSON.stringify( options ) : '' }`;
	let proto = PROTOTYPE.get( id );
	if ( proto === undefined ) PROTOTYPE.set( id, proto = make( shared( key, build ) ) );
	return proto.clone();

}

/** A smooth part with an outline around it but no crease lines: the rider's limbs, cables. */
function smoothPart( key, build, color, outlined = true ) {

	const id = `${ key }|${ color }|smooth`;
	let proto = key === null ? undefined : PROTOTYPE.get( id );
	if ( proto === undefined ) {

		const g = key === null ? build() : shared( key, build );
		proto = new Mesh( g, new HeadlightMaterial( { color, cap: 'none' } ) );
		if ( outlined ) proto.add( silhouette( g, { color: tint( color, 0.7 ) } ) );
		if ( key === null ) {

			proto.userData.own = true;
			return proto;

		}

		PROTOTYPE.set( id, proto );

	}

	return proto.clone();

}

/** A copy of a part that an outline can be pushed out from on screen, for parts too small to carry crease lines. */
function softened( g ) {

	const copy = g.clone();
	copy.userData = {};
	return copy;

}

/** Frees a part that was built for one model only. */
function discard( object ) {

	object.removeFromParent();
	if ( ! object.userData.own ) return;
	object.traverse( ( o ) => {

		if ( o.geometry ) o.geometry.dispose();
		if ( o.material ) o.material.dispose();

	} );

}

/** Points `object`'s +Y from `from` towards `to`, with its +Z as near to `side` as that allows. */
function aim( object, from, to, side = Z_AXIS ) {

	_y.subVectors( to, from ).normalize();
	_z.copy( side ).addScaledVector( _y, - side.dot( _y ) ).normalize();
	_x.crossVectors( _y, _z );
	object.position.copy( from );
	object.quaternion.setFromRotationMatrix( _basis.makeBasis( _x, _y, _z ) );

}

/**
 * The middle joint of a two-bone chain from `root` to `target`: an elbow or a knee, bent
 * towards `pole`. When the target is out of reach the chain lies straight towards it.
 *
 * @param {Vector3} root
 * @param {Vector3} target
 * @param {number} l1 - Length of the bone at the root.
 * @param {number} l2
 * @param {Vector3} pole - Direction the joint bends towards.
 * @param {Vector3} out
 * @return {Vector3} `out`.
 */
export function twoBone( root, target, l1, l2, pole, out ) {

	_y.subVectors( target, root );
	const d = Math.min( _y.length(), ( l1 + l2 ) * 0.9995 ), along = ( l1 * l1 - l2 * l2 + d * d ) / ( 2 * d ), across = Math.sqrt( Math.max( 0, l1 * l1 - along * along ) );
	_y.normalize();
	_z.copy( pole ).addScaledVector( _y, - pole.dot( _y ) ).normalize();
	return out.copy( root ).addScaledVector( _y, along ).addScaledVector( _z, across );

}

/** A thin tube whose path is rewritten in place: the brake cable that flexes as the bar turns. */
class Cable {

	constructor( color, radius = 2.4, rings = 26, around = 6 ) {

		this.rings = rings;
		this.around = around;
		this.radius = radius;
		const g = new BufferGeometry(), idx = [];
		g.setAttribute( 'position', new Float32BufferAttribute( new Float32Array( rings * around * 3 ), 3 ) );
		g.setAttribute( 'normal', new Float32BufferAttribute( new Float32Array( rings * around * 3 ), 3 ) );
		for ( let i = 0; i < rings - 1; i ++ ) for ( let j = 0; j < around; j ++ ) {

			const a = i * around + j, b = i * around + ( j + 1 ) % around;
			idx.push( a, b, a + around, b, b + around, a + around );

		}

		g.setIndex( idx );
		this.mesh = new Mesh( g, new HeadlightMaterial( { color, cap: 'none' } ) );
		this.mesh.frustumCulled = false;
		this.mesh.userData.own = true;

	}

	/** Lays the tube along the Bézier curve through four control points. */
	set( p0, p1, p2, p3 ) {

		const g = this.mesh.geometry, pos = g.attributes.position.array, nor = g.attributes.normal.array, n = this.rings, m = this.around;
		_x.set( 0, 1, 0 );
		for ( let i = 0; i < n; i ++ ) {

			const t = i / ( n - 1 ), u = 1 - t;
			_e.set( 0, 0, 0 ).addScaledVector( p0, u * u * u ).addScaledVector( p1, 3 * u * u * t ).addScaledVector( p2, 3 * u * t * t ).addScaledVector( p3, t * t * t );
			_y.set( 0, 0, 0 ).addScaledVector( p0, - u * u ).addScaledVector( p1, u * u - 2 * u * t ).addScaledVector( p2, 2 * u * t - t * t ).addScaledVector( p3, t * t ).normalize();
			_x.addScaledVector( _y, - _x.dot( _y ) ).normalize();
			_z.crossVectors( _y, _x );
			for ( let j = 0; j < m; j ++ ) {

				const a = j / m * TAU, cs = Math.cos( a ), sn = Math.sin( a ), o = ( i * m + j ) * 3;
				nor[ o ] = _x.x * cs + _z.x * sn;
				nor[ o + 1 ] = _x.y * cs + _z.y * sn;
				nor[ o + 2 ] = _x.z * cs + _z.z * sn;
				pos[ o ] = _e.x + nor[ o ] * this.radius;
				pos[ o + 1 ] = _e.y + nor[ o + 1 ] * this.radius;
				pos[ o + 2 ] = _e.z + nor[ o + 2 ] * this.radius;

			}

		}

		g.attributes.position.needsUpdate = true;
		g.attributes.normal.needsUpdate = true;

	}

}

/**
 * A road bicycle, with a rider unless told otherwise. Everything hangs from `root`. Call
 * `pose` each frame with one object describing how the bicycle stands; it sets every moving
 * part and then fills in the points listed below, all in `root`'s own coordinates, so that
 * `root.localToWorld` (or the docs' `place`) takes them to the figure.
 *
 * Points kept up to date by `pose`: `contactRear`, `contactFront` (lowest point of each tyre,
 * which is on the ground unless the wheel has been lifted), `rearCentre`, `frontCentre`,
 * `com` (bicycle and rider together, or the bicycle alone when the rider is hidden),
 * `comBike`, `comRider`, `steerGround` (where the steering axis meets the ground), `steerAxis`
 * (unit vector up the axis), `bottomBracket`, `saddleTop`, `pedalRight`, `pedalLeft`,
 * `gripRight`, `gripLeft`.
 *
 * Models built with the same colours share their geometry and materials.
 *
 * @example
 * const bike = new BicycleModel();
 * scene.add( bike.root );
 * const state = { distance: 0, steer: 0, lean: 0 };
 * // in draw
 * state.distance = 2000 * fig.time;
 * bike.pose( state );
 */
export class BicycleModel {

	/**
	 * @param {Object} [o]
	 * @param {boolean} [o.rider=true] - Build the rider.
	 * @param {number} [o.headAngle=BICYCLE.headAngle] - Radians above the ground.
	 * @param {number} [o.forkOffset=BICYCLE.forkOffset]
	 * @param {Object} [o.colors] - Overrides for frame, fork, rider, tyre, wall, rim, hub, spoke, nipple, metal, dark, tape, saddle, chain, pad and cable.
	 */
	constructor( o = {} ) {

		const P = palette(), L = this.layout = bicycleLayout( o.headAngle, o.forkOffset );
		const C = this.colors = Object.assign( { frame: P.c3, fork: P.c3, rider: P.c0, tyre: '#3D4046', wall: '#CDAA7A', rim: '#C9CDD2', hub: '#D2D2D2', spoke: '#9A9FA6', nipple: '#B4B8BD', metal: '#D2D2D2', dark: '#6A6F78', tape: '#44484F', saddle: '#3D4046', chain: '#868C94', pad: '#4A4A4A', cable: '#4C5058' }, o.colors );
		const small = this._small = getStage().coarsePointer ? { silhouettes: false } : undefined; // phones skip the outline pass on the smallest parts
		const R = B.wheelRadius;

		this.root = new Group();
		/** The group the ground solver moves: everything in it is in the bicycle's own axes. */
		this.chassis = new Group();
		this.root.add( this.chassis );
		/** Lists of objects by role, for `show`. */
		this.groups = { frame: [], fork: [], cockpit: [], saddle: [], drivetrain: [], frontWheel: [], rearWheel: [], brakes: [], rider: [] };
		const put = ( group, object, parent = this.chassis ) => {

			this.groups[ group ].push( object );
			parent.add( object );
			return object;

		};

		// --- frame, saddle
		this.frame = put( 'frame', new Group() );
		this.frame.add( part( 'frameRear', () => frameRearGeometry( bicycleLayout() ), C.frame ) );
		this.saddle = put( 'saddle', new Group() );
		this.saddle.position.set( L.saddle[ 0 ], L.saddle[ 1 ], 0 );
		this.saddle.add( part( 'saddle', saddleGeometry, C.saddle ), part( 'seatPost', () => seatPostGeometry( p3( L.seatDir ), 175 ), C.metal ) );

		// --- drive
		this.crank = put( 'drivetrain', new Group() );
		this.crank.position.set( L.bb[ 0 ], L.bb[ 1 ], 0 );
		this.crank.add( part( 'crankArms', () => crankGeometry().arms, C.metal ), part( 'chainring', () => crankGeometry().chainring, C.dark ) );
		this.pedals = [ 1, - 1 ].map( ( side ) => {

			const pedal = part( 'pedal' + side, () => pedalGeometry( side ), C.dark );
			pedal.position.set( 0, side * B.crank, side * 68.5 );
			this.crank.add( pedal );
			return pedal;

		} );
		this.sprocket = put( 'drivetrain', part( 'sprocket', sprocketGeometry, C.dark ) );
		this.sprocket.position.set( 0, R, 0 );
		const r1 = wrapRadius( B.chainring ), r2 = wrapRadius( B.sprocket ), loop = chainLoop( B.chainstay, r1, r2 );
		const ex = L.bb[ 0 ] / B.chainstay, ey = ( L.bb[ 1 ] - R ) / B.chainstay, sb = Math.sin( loop.beta ), cb = Math.cos( loop.beta );
		const top = [ - sb * ex - cb * ey, - sb * ey + cb * ex ], bottom = [ - sb * ex + cb * ey, - sb * ey - cb * ex ];
		const angTop = Math.atan2( top[ 1 ], top[ 0 ] ), angBottom = Math.atan2( bottom[ 1 ], bottom[ 0 ] ), wrap1 = r1 * ( Math.PI + 2 * loop.beta );
		const start = loop.run + r1 * angTop;
		this._chain = {
			r1, r2, run: loop.run, wrap1, total: loop.length, start, angTop, angBottom, top, bottom,
			ax: L.bb[ 0 ], ay: L.bb[ 1 ], bx: 0, by: R,
			phase: angBottom - ( start - 2 * loop.run - wrap1 ) / r2, links: []
		};
		// direction of the two straight runs
		const runDir = ( d, sign ) => {

			const x = ( L.bb[ 0 ] + r1 * d[ 0 ] ) - r2 * d[ 0 ], y = ( L.bb[ 1 ] + r1 * d[ 1 ] ) - ( R + r2 * d[ 1 ] ), l = Math.hypot( x, y );
			return [ sign * x / l, sign * y / l ];

		};

		this._chain.forward = runDir( top, 1 );
		this._chain.backward = runDir( bottom, - 1 );
		for ( const outer of [ true, false ] ) {

			const g = shared( outer ? 'linkOuter' : 'linkInner', () => chainLinkGeometry( outer ) );
			const fill = put( 'drivetrain', new InstancedMesh( g, new HeadlightMaterial( { color: outer ? C.chain : tint( C.chain, 0.82 ), cap: 'none' } ), B.chainLinks / 2 ) );
			fill.frustumCulled = false;
			if ( ! small ) {

				const edge = silhouette( shared( outer ? 'linkOuterHull' : 'linkInnerHull', () => softened( g ) ), { color: tint( C.chain, 0.55 ) } ), hull = put( 'drivetrain', new InstancedMesh( edge.geometry, edge.material, B.chainLinks / 2 ) );
				hull.instanceMatrix = fill.instanceMatrix;
				hull.renderOrder = - 1;
				hull.frustumCulled = false;

			}

			this._chain.links.push( fill );

		}

		// --- wheels
		const wheel = ( name, options ) => {

			const g = shared( name, () => wheelGeometry( options ) ), group = new Group();
			const tread = shared( 'tread', () => g.tread ), wall = shared( 'wall', () => g.wall ), rim = shared( 'rim', () => g.rim );
			group.add( part( 'tread', () => tread, C.tyre ), part( 'wall', () => wall, C.wall ), part( 'rim', () => rim, C.rim ), part( name + 'Hub', () => g.hub, C.hub ) );
			group.add( part( name + 'Spokes', () => g.spokes, C.spoke, { silhouettes: false, threshold: 180, line: C.spoke, width: 1 } ), part( name + 'Nipples', () => g.nipples, C.nipple, small ) );
			return group;

		};

		this.rearWheel = put( 'rearWheel', wheel( 'rearWheel', { flange: 22, left: 34, right: 24, width: B.rearHub } ) );
		this.rearWheel.position.set( 0, R, 0 );
		const toSeat = unit( sub( p3( L.cluster ), p3( L.rear ) ) );
		const rearSkewer = put( 'rearWheel', part( 'rearSkewer', () => skewerGeometry( B.rearHub / 2, [ - 0.75, 0.66, 0 ] ), C.metal ) );
		rearSkewer.position.copy( this.rearWheel.position );
		this.frontWheel = wheel( 'frontWheel', { width: B.frontHub } );

		// --- steering assembly: `head` carries the tilt of the steering axis, `steering` turns about it
		this.head = new Group();
		this.steering = new Group();
		this.cockpit = new Group();
		this.chassis.add( this.head );
		this.head.add( this.steering );
		this.groups.frontWheel.push( this.frontWheel );
		this.groups.cockpit.push( this.cockpit );
		this.steering.add( this.frontWheel, this.cockpit );
		const half = B.barWidth / 2;
		this.cockpit.add( part( 'bar', barGeometry, C.metal ) );
		/** The two brake levers' blades: the right one works the rear brake, the left one the front. */
		this.levers = [ 1, - 1 ].map( ( side ) => {

			const hood = part( 'hood', hoodGeometry, C.tape ), blade = part( 'lever', leverGeometry, C.metal );
			hood.position.z = side * half;
			blade.position.set( HOOD[ 0 ] + 50, HOOD[ 1 ] + 13, side * half );
			this.cockpit.add( part( 'tape' + side, () => tapeGeometry( side ), C.tape, { threshold: 80 } ), hood, blade );
			return blade;

		} );

		// --- brakes
		const rearReach = 46, bridge = add( p3( L.rear ), toSeat, BRAKE_TRACK + rearReach );
		this.rearBrake = this._caliper( rearReach );
		put( 'brakes', this.rearBrake.group );
		// its bolt points back along the bridge's normal, and its pads hang towards the axle
		_y.set( toSeat[ 0 ], toSeat[ 1 ], 0 );
		_x.set( - toSeat[ 1 ], toSeat[ 0 ], 0 );
		_z.crossVectors( _x, _y );
		this.rearBrake.group.quaternion.setFromRotationMatrix( _basis.makeBasis( _x, _y, _z ) );
		this.rearBrake.group.position.set( bridge[ 0 ] - toSeat[ 1 ] * 8, bridge[ 1 ] + toSeat[ 0 ] * 8, 0 );
		this.rearBrake.group.updateMatrix();
		this._rearEntry = new Vector3( ...this.rearBrake.entry ).applyMatrix4( this.rearBrake.group.matrix ).toArray();
		this._cable = new Cable( C.cable );
		put( 'brakes', this._cable.mesh );
		this._stop = new Vector3();
		this._stopDir = new Vector3();

		this._front = [];
		this._buildFront();

		// --- rider
		this.rider = null;
		if ( o.rider ?? true ) {

			const body = ( key, build ) => smoothPart( key, build, C.rider ), pair = ( key, build ) => [ body( key, build ), body( key, build ) ];
			this.rider = put( 'rider', new Group() );
			this._rider = {
				torso: body( 'torso', torsoGeometry ), head: body( 'head', headGeometry ), neck: body( 'neck', () => limbGeometry( 120, 41, 37 ) ),
				upperArm: pair( 'upperArm', () => limbGeometry( UPPER_ARM, 49, 36, 7, 0.22 ) ), forearm: pair( 'forearm', () => limbGeometry( FOREARM, 36, 25, 5, 0.25 ) ), hand: pair( 'hand', handGeometry ),
				thigh: pair( 'thigh', () => limbGeometry( THIGH, 76, 47, 8, 0.3 ) ), shin: pair( 'shin', () => limbGeometry( SHIN, 47, 30, 11, 0.25 ) ), foot: pair( 'foot', footGeometry )
			};
			for ( const value of Object.values( this._rider ) ) this.rider.add( ...( Array.isArray( value ) ? value : [ value ] ) );

		}

		this.riderMass = this.rider ? B.riderMass : 0;
		this.bikeMass = B.bikeMass;
		for ( const name of [ 'contactRear', 'contactFront', 'rearCentre', 'frontCentre', 'com', 'comBike', 'comRider', 'steerGround', 'steerAxis', 'bottomBracket', 'saddleTop', 'pedalRight', 'pedalLeft', 'gripRight', 'gripLeft' ] ) this[ name ] = new Vector3();
		/** Middle of the bicycle (and rider) standing upright, and half its length with a margin, for framing a camera. */
		this.centre = new Vector3( B.wheelbase / 2, this.rider ? 810 : 510, 0 );
		this.extent = this.rider ? 900 : 860;
		/** The lean of the rider's back from upright at which the hands rest on the brake hoods with the elbows a little bent. */
		this.torsoRest = this._restTorso();
		this._reported = [ this.com, this.comBike, this.comRider, this.bottomBracket, this.saddleTop, this.pedalRight, this.pedalLeft, this.gripRight, this.gripLeft ];
		this._steer = NaN;
		this.pose();

	}

	/** One brake caliper as a group, with its two arms ready to be closed. */
	_caliper( reach ) {

		const C = this.colors, key = 'caliper' + reach.toFixed( 1 ), g = shared( key, () => caliperGeometry( reach ) ), group = new Group();
		const first = part( key + 'first', () => g.first, C.metal, this._small ), second = part( key + 'second', () => g.second, C.metal, this._small );
		first.add( part( key + 'pad0', () => g.pads[ 0 ], C.pad, this._small ) );
		second.add( part( key + 'pad1', () => g.pads[ 1 ], C.pad, this._small ) );
		group.add( part( key + 'bolt', () => g.bolt, C.metal, this._small ), first, second );
		return { group, first, second, reach, entry: g.entry };

	}

	/** Builds everything that depends on the head angle and the fork offset. */
	_buildFront() {

		const L = this.layout, C = this.colors, standard = L.headAngle === B.headAngle && L.forkOffset === B.forkOffset, key = ( name ) => standard ? name : null;
		const s = Math.sin( L.headAngle ), c = Math.cos( L.headAngle ), yq = HEADSET_LOW + B.headTube + HEADSET_HIGH + QUILL;
		for ( const object of this._front ) discard( object );
		const keep = ( object, parent, group ) => {

			this._front.push( object );
			parent.add( object );
			if ( group ) this.groups[ group ] = this.groups[ group ].filter( ( o ) => o.parent !== null ).concat( object );
			return object;

		};

		keep( part( key( 'frameFront' ), () => frameFrontGeometry( L ), C.frame ), this.frame );
		keep( part( key( 'fork' ), () => forkGeometry( L ), C.fork ), this.steering, 'fork' );
		keep( part( key( 'stem' ), () => stemGeometry( L ), C.metal ), this.steering, 'cockpit' );
		keep( part( key( 'frontSkewer' ), () => skewerGeometry( B.frontHub / 2, [ - 0.12, 0.99, 0 ] ).translate( L.forkOffset, - L.along, 0 ), C.metal ), this.steering, 'frontWheel' );
		this.head.position.set( L.crown[ 0 ], L.crown[ 1 ], 0 );
		this.head.rotation.z = Math.PI / 2 - L.headAngle;
		this.frontWheel.position.set( L.forkOffset, - L.along, 0 );
		this.cockpit.position.set( B.stem * s, yq - B.stem * c, 0 );
		this.cockpit.rotation.z = L.headAngle - Math.PI / 2;
		this.head.updateMatrix();
		this.cockpit.updateMatrix();

		// the front brake hangs from the crown, its pads towards the axle
		const pivot = [ 17.5, - 14 ], dx = pivot[ 0 ] - L.forkOffset, dy = pivot[ 1 ] + L.along, reach = Math.hypot( dx, dy ) - BRAKE_TRACK;
		const brake = this.frontBrake = this._caliper( Math.round( reach * 2 ) / 2 );
		keep( brake.group, this.steering, 'brakes' );
		brake.group.position.set( pivot[ 0 ], pivot[ 1 ], 0 );
		brake.group.rotation.z = Math.atan2( - dx, dy );
		brake.group.updateMatrix();

		// the front brake's cable, from under the bar tape on the left down to the caliper
		const turn = new Matrix4().copy( this.cockpit.matrix ), from = new Vector3( 4, - 6, - 57 ).applyMatrix4( turn ), lead = new Vector3( 95, - 40, - 62 ).applyMatrix4( turn );
		const entry = new Vector3( ...brake.entry ).applyMatrix4( brake.group.matrix ), above = new Vector3( brake.entry[ 0 ], brake.entry[ 1 ] + 85, brake.entry[ 2 ] ).applyMatrix4( brake.group.matrix );
		keep( smoothPart( key( 'frontCable' ), () => sweep( bezier( from.toArray(), lead.toArray(), above.toArray(), entry.toArray(), 22 ), 2.4, { around: 8, up: [ 0, 1, 0 ] } ), C.cable, false ), this.steering, 'brakes' );

		// the rear brake's cable: a stop on the top tube, then along the tube and down to the caliper
		const topHead = p3( L.topHead ), topSeat = p3( L.topSeat ), along = unit( sub( topSeat, topHead ) ), up = [ - along[ 1 ], along[ 0 ], 0 ];
		const stop = add( add( topHead, along, 75 ), up, - 15.4 ), turnDown = add( add( topSeat, along, - 55 ), up, - 15.4 ), e = this._rearEntry;
		const beside = [ L.seatTop[ 0 ] - 12, L.topSeat[ 1 ] + 14, e[ 2 ] * 0.8 ], toSeat = unit( sub( p3( L.cluster ), p3( L.rear ) ) );
		const path = filletPath( [ stop, turnDown, beside, add( e, toSeat, 55 ), e ], [ 50, 40, 40 ] );
		keep( smoothPart( key( 'rearCable' ), () => assemble( [ sweep( path, 2.4, { around: 8, up: [ 0, 1, 0 ] } ), rod( add( stop, along, - 9 ), add( stop, along, 3 ), 3.6, 10 ) ] ), C.cable, false ), this.chassis, 'brakes' );
		this._stop.set( stop[ 0 ] - along[ 0 ] * 9, stop[ 1 ] - along[ 1 ] * 9, 0 );
		this._stopDir.set( - along[ 0 ], - along[ 1 ], 0 );
		this._steer = NaN;

	}

	/**
	 * Rebuilds the front of the bicycle for another head angle and fork offset. The wheels stay
	 * where they are and the head tube follows the fork. This makes new geometry, so call it
	 * when a slider moves, not every frame.
	 *
	 * @param {number} headAngle - Radians above the ground.
	 * @param {number} forkOffset
	 * @return {BicycleModel}
	 */
	setGeometry( headAngle, forkOffset ) {

		if ( headAngle === this.layout.headAngle && forkOffset === this.layout.forkOffset ) return this;
		this.layout = bicycleLayout( headAngle, forkOffset );
		this._buildFront();
		this.torsoRest = this._restTorso();
		return this;

	}

	/** The geometric trail of the bicycle as built. */
	get trail() {

		return this.layout.trail;

	}

	/**
	 * Shows or hides groups of parts by name: frame, fork, cockpit, saddle, drivetrain,
	 * frontWheel, rearWheel, wheels (both), brakes, rider.
	 *
	 * @param {Object<string, boolean>} flags
	 * @return {BicycleModel}
	 */
	show( flags ) {

		for ( const key of Object.keys( flags ) ) {

			const names = key === 'wheels' ? [ 'frontWheel', 'rearWheel' ] : [ key ];
			for ( const name of names ) for ( const object of this.groups[ name ] ) object.visible = flags[ key ];

		}

		return this;

	}

	/** Takes a point in the handlebar's axes to the bicycle's. */
	_fromBar( v ) {

		return v.applyMatrix4( this.cockpit.matrix ).applyMatrix4( this.steering.matrix ).applyMatrix4( this.head.matrix );

	}

	/** Where a wrist is when its hand lies on a brake hood, in the handlebar's axes. */
	_wrist( side, out, reach = 46 ) {

		return out.set( HOOD[ 0 ] + 8 - 0.9 * reach, HOOD[ 1 ] + 31 - 0.44 * reach, side * ( B.barWidth / 2 + 2 ) );

	}

	_restTorso() {

		if ( ! this.rider ) return 0.8;
		const L = this.layout, want = ( UPPER_ARM + FOREARM ) * 0.955;
		this.steering.rotation.y = 0;
		this.steering.updateMatrix();
		this._fromBar( this._wrist( 1, _a ) );
		let lo = 0.1, hi = 1.4;
		for ( let i = 0; i < 30; i ++ ) {

			// leaning further forward brings the shoulder closer to the bar
			const mid = ( lo + hi ) / 2;
			_b.set( 16, 492, 172 ).applyAxisAngle( Z_AXIS, - mid ).add( _c.set( L.saddle[ 0 ] + 8, L.saddle[ 1 ] + 80, 0 ) );
			if ( _b.distanceTo( _a ) > want ) lo = mid;
			else hi = mid;

		}

		return ( lo + hi ) / 2;

	}

	/**
	 * Stands the bicycle on the ground and moves every part.
	 *
	 * The frame keeps heading along +X with its rear tyre touching the ground on the origin.
	 * `lean` rolls it about the line on the ground through that point, `steer` turns the fork,
	 * front wheel, stem and bar about the tilted steering axis, and the frame is then pitched
	 * by the small angle that puts the front tyre back on the ground, tyres being round in
	 * section. `pitch` finally tips the whole machine about one axle.
	 *
	 * @param {Object} [s] - Keep one object and change its fields, so that no frame allocates.
	 * @param {number} [s.distance=0] - Distance rolled, mm; both wheels turn by it.
	 * @param {number} [s.crank] - Crank angle, radians from the right crank pointing up, forwards positive. Defaults to the angle the gear ratio gives for `distance`; pass it to coast or to pedal on the spot.
	 * @param {number} [s.steer=0] - Radians; positive turns the bar to the rider's right.
	 * @param {number} [s.lean=0] - Radians; positive leans to the rider's right.
	 * @param {number} [s.pitch=0] - Radians; positive tips the bicycle forward about the front axle (a nose-over), negative lifts the front about the rear axle (a wheelie).
	 * @param {number} [s.frontSpin] - Angle of the front wheel in the fork, to lock or spin it; defaults to rolling.
	 * @param {number} [s.rearSpin]
	 * @param {number} [s.torso] - Lean of the rider's back from upright, radians; defaults to `torsoRest`. The hands leave the bar when it is out of reach.
	 * @param {number} [s.riderLean=0] - Sideways lean of the rider's upper body relative to the bicycle.
	 * @param {number} [s.brakeFront=0] - 0 to 1: how far the left lever is pulled and the front caliper closed.
	 * @param {number} [s.brakeRear=0]
	 * @return {BicycleModel}
	 */
	pose( s = REST ) {

		const L = this.layout, R = B.wheelRadius, rho = B.tyreRadius, rolling = R - rho;
		const distance = s.distance || 0, steer = s.steer || 0, lean = s.lean || 0, pitch = s.pitch || 0, crank = s.crank ?? distance / R / B.gear;
		const chassis = this.chassis;

		this.steering.rotation.y = - steer;
		this.steering.updateMatrix();
		this.crank.rotation.z = - crank;
		this.sprocket.rotation.z = this._chain.phase - crank * B.gear;
		this._moveChain( crank );
		const front = s.brakeFront || 0, rear = s.brakeRear || 0;
		this.levers[ 1 ].rotation.z = - 0.3 * front;
		this.levers[ 0 ].rotation.z = - 0.3 * rear;
		this.frontBrake.first.rotation.x = - 2.4 * front / this.frontBrake.reach;
		this.frontBrake.second.rotation.x = 2.4 * front / this.frontBrake.reach;
		this.rearBrake.first.rotation.x = - 2.4 * rear / this.rearBrake.reach;
		this.rearBrake.second.rotation.x = 2.4 * rear / this.rearBrake.reach;
		if ( steer !== this._steer ) {

			this._steer = steer;
			this._cable.set( this._fromBar( _a.set( 4, - 6, 57 ) ), this._fromBar( _b.set( 125, - 30, 66 ) ), _c.copy( this._stop ).addScaledVector( this._stopDir, - 105 ).add( _d.set( 0, 26, 52 ) ), this._stop );

		}

		// the front wheel's centre and axle in the bicycle's axes
		const sh = Math.sin( L.headAngle ), ch = Math.cos( L.headAngle ), cd = Math.cos( steer ), sd = Math.sin( steer );
		const fx = L.crown[ 0 ] + L.forkOffset * cd * sh + L.along * ch, fy = L.crown[ 1 ] + L.forkOffset * cd * ch - L.along * sh, fz = L.forkOffset * sd;
		const ax = - sd * sh, ay = - sd * ch, az = cd;

		// pitch the leaned frame until both tyres' lowest points are level
		_qx.setFromAxisAngle( X_AXIS, lean );
		let mu = 0;
		for ( let i = 0; i < 4; i ++ ) {

			_q.setFromAxisAngle( Z_AXIS, mu ).premultiply( _qx );
			const lowFront = _a.set( fx, fy, fz ).applyQuaternion( _q ).y - rolling * Math.sqrt( 1 - Math.pow( _b.set( ax, ay, az ).applyQuaternion( _q ).y, 2 ) );
			const lowRear = _a.set( 0, R, 0 ).applyQuaternion( _q ).y - rolling * Math.sqrt( 1 - Math.pow( _b.set( 0, 0, 1 ).applyQuaternion( _q ).y, 2 ) );
			mu -= ( lowFront - lowRear ) / B.wheelbase;

		}

		chassis.quaternion.setFromAxisAngle( Z_AXIS, mu ).premultiply( _qx );
		chassis.position.set( 0, 0, 0 );
		this._wheel( 0, R, 0, 0, 0, 1, this.rearCentre, this.contactRear );
		chassis.position.copy( this.contactRear ).negate();
		if ( pitch !== 0 ) {

			// tip about the axle of the wheel that stays down
			if ( pitch > 0 ) this._wheel( fx, fy, fz, ax, ay, az, _c, _d );
			else this._wheel( 0, R, 0, 0, 0, 1, _c, _d );
			_qp.setFromAxisAngle( _e, - pitch ); // `_wheel` leaves the axle's direction in `_e`
			chassis.quaternion.premultiply( _qp );
			chassis.position.sub( _c ).applyQuaternion( _qp ).add( _c );

		}

		this._wheel( 0, R, 0, 0, 0, 1, this.rearCentre, this.contactRear );
		this._wheel( fx, fy, fz, ax, ay, az, this.frontCentre, this.contactFront );
		const nose = mu - pitch; // how far the frame is tipped nose up; the wheels roll on the ground whatever it is
		this.rearWheel.rotation.z = - ( s.rearSpin ?? distance / R + nose );
		this.frontWheel.rotation.z = - ( s.frontSpin ?? distance / R + nose );

		// the rider, and the pedals under the feet
		const th = crank, bx = L.bb[ 0 ], by = L.bb[ 1 ];
		this.pedalRight.set( bx + B.crank * Math.sin( th ), by + B.crank * Math.cos( th ), B.pedalOffset );
		this.pedalLeft.set( bx - B.crank * Math.sin( th ), by - B.crank * Math.cos( th ), - B.pedalOffset );
		this._fromBar( this._wrist( 1, this.gripRight, 0 ) );
		this._fromBar( this._wrist( - 1, this.gripLeft, 0 ) );
		const riding = this.rider !== null && this.rider.visible;
		this.comBike.set( 0.46 * B.wheelbase, 1.5 * R, 0 );
		if ( riding ) this._poseRider( crank, s.torso ?? this.torsoRest, s.riderLean || 0 );
		else {

			this.pedals[ 0 ].rotation.z = this.pedals[ 1 ].rotation.z = crank;
			this.comRider.copy( this.comBike );

		}

		const total = this.bikeMass + ( riding ? this.riderMass : 0 );
		this.com.copy( this.comBike ).multiplyScalar( this.bikeMass / total );
		if ( riding ) this.com.addScaledVector( this.comRider, this.riderMass / total );
		/** Mass of what `com` is the centre of, kg. */
		this.mass = total;

		// everything reported is in the root's coordinates
		this.bottomBracket.set( bx, by, 0 );
		this.saddleTop.set( L.saddle[ 0 ], L.saddle[ 1 ], 0 );
		for ( const v of this._reported ) v.applyQuaternion( chassis.quaternion ).add( chassis.position );
		this.steerAxis.set( L.axis[ 0 ], L.axis[ 1 ], 0 ).applyQuaternion( chassis.quaternion );
		this.steerGround.set( L.crown[ 0 ], L.crown[ 1 ], 0 ).applyQuaternion( chassis.quaternion ).add( chassis.position );
		this.steerGround.addScaledVector( this.steerAxis, - this.steerGround.y / this.steerAxis.y );
		return this;

	}

	/** Centre and lowest tyre point of a wheel given in the bicycle's axes, as the chassis now stands; leaves the axle's direction in `_e`. */
	_wheel( cx, cy, cz, ax, ay, az, centre, contact ) {

		const chassis = this.chassis, rolling = B.wheelRadius - B.tyreRadius;
		centre.set( cx, cy, cz ).applyQuaternion( chassis.quaternion ).add( chassis.position );
		_e.set( ax, ay, az ).applyQuaternion( chassis.quaternion );
		const k = Math.sqrt( 1 - _e.y * _e.y );
		// straight down within the wheel's plane to the middle of the tyre, then straight down through it
		contact.copy( centre ).addScaledVector( _e, rolling * _e.y / k );
		contact.y -= rolling / k + B.tyreRadius;

	}

	/** Lays the chain's links around the sprockets for a crank angle. */
	_moveChain( crank ) {

		const c = this._chain, p = B.chainPitch, n = B.chainLinks, outer = c.links[ 0 ].instanceMatrix, inner = c.links[ 1 ].instanceMatrix;
		const travel = c.start + crank * c.r1;
		this._chainPoint( travel, _a );
		for ( let i = 0; i < n; i ++ ) {

			this._chainPoint( travel + ( i + 1 ) * p, _b );
			const a = Math.atan2( _b.y - _a.y, _b.x - _a.x ), cs = Math.cos( a ), sn = Math.sin( a ), m = ( i % 2 === 0 ? outer : inner ).array, o = ( i >> 1 ) * 16;
			m[ o ] = cs;
			m[ o + 1 ] = sn;
			m[ o + 2 ] = 0;
			m[ o + 3 ] = 0;
			m[ o + 4 ] = - sn;
			m[ o + 5 ] = cs;
			m[ o + 6 ] = 0;
			m[ o + 7 ] = 0;
			m[ o + 8 ] = 0;
			m[ o + 9 ] = 0;
			m[ o + 10 ] = 1;
			m[ o + 11 ] = 0;
			m[ o + 12 ] = ( _a.x + _b.x ) / 2;
			m[ o + 13 ] = ( _a.y + _b.y ) / 2;
			m[ o + 14 ] = B.chainline;
			m[ o + 15 ] = 1;
			_a.copy( _b );

		}

		outer.needsUpdate = true;
		inner.needsUpdate = true;

	}

	/** The point a distance `s` along the chain's loop: forward along the top, around the chainring, back along the bottom, around the sprocket. */
	_chainPoint( s, out ) {

		const c = this._chain;
		s = ( s % c.total + c.total ) % c.total;
		if ( s < c.run ) return out.set( c.bx + c.r2 * c.top[ 0 ] + c.forward[ 0 ] * s, c.by + c.r2 * c.top[ 1 ] + c.forward[ 1 ] * s, 0 );
		s -= c.run;
		if ( s < c.wrap1 ) return out.set( c.ax + c.r1 * Math.cos( c.angTop - s / c.r1 ), c.ay + c.r1 * Math.sin( c.angTop - s / c.r1 ), 0 );
		s -= c.wrap1;
		if ( s < c.run ) return out.set( c.ax + c.r1 * c.bottom[ 0 ] + c.backward[ 0 ] * s, c.ay + c.r1 * c.bottom[ 1 ] + c.backward[ 1 ] * s, 0 );
		s -= c.run;
		return out.set( c.bx + c.r2 * Math.cos( c.angBottom - s / c.r2 ), c.by + c.r2 * Math.sin( c.angBottom - s / c.r2 ), 0 );

	}

	/** Seats the rider: hips on the saddle, feet on the pedals, hands on the brake hoods, and adds up the centre of mass. */
	_poseRider( crank, torso, riderLean ) {

		const L = this.layout, r = this._rider, hip = _f.set( L.saddle[ 0 ] + 8, L.saddle[ 1 ] + 80, 0 );
		_ql.setFromAxisAngle( X_AXIS, riderLean );
		_qt.setFromAxisAngle( Z_AXIS, - torso ).premultiply( _ql );
		r.torso.position.copy( hip );
		r.torso.quaternion.copy( _qt );
		_sum.set( 0, 0, 0 ).addScaledVector( _a.set( 14, 250, 0 ).applyQuaternion( _qt ).add( hip ), 0.497 );

		// the neck straightens up so that the head looks ahead
		const nod = 0.4 * torso;
		_a.set( 14, 560, 0 ).applyQuaternion( _qt ).add( hip );
		_b.set( 160 * Math.sin( nod ), 160 * Math.cos( nod ), 0 ).applyQuaternion( _ql ).add( _a );
		aim( r.neck, _a, _b );
		r.head.position.copy( _b );
		r.head.quaternion.setFromAxisAngle( Z_AXIS, - 0.3 * torso ).premultiply( _ql );
		_sum.addScaledVector( _b, 0.081 );

		for ( let i = 0; i < 2; i ++ ) {

			const side = i === 0 ? 1 : - 1;

			// arm: shoulder to the wrist over the hood, elbow hanging down and a little out
			const shoulder = _a.set( 16, 492, side * 172 ).applyQuaternion( _qt ).add( hip ), wrist = this._fromBar( this._wrist( side, _b ) ), palm = this._fromBar( this._wrist( side, _c, 0 ) );
			const reach = shoulder.distanceTo( wrist ), most = UPPER_ARM + FOREARM, loose = smoothstep( most * 0.99, most * 1.12, reach );
			if ( loose > 0 ) wrist.lerp( _d.set( 190, - 455, side * 40 ).applyQuaternion( _ql ).add( shoulder ), loose ); // out of reach: the arm comes to rest on the thigh
			const elbow = twoBone( shoulder, wrist, UPPER_ARM, FOREARM, _pole.set( - 0.3, - 1, side * 0.55 ), _d );
			aim( r.upperArm[ i ], shoulder, elbow );
			_sum.addScaledVector( shoulder, 0.028 * 0.56 ).addScaledVector( elbow, 0.028 * 0.44 );
			wrist.sub( elbow ).setLength( FOREARM ).add( elbow );
			aim( r.forearm[ i ], elbow, wrist );
			_sum.addScaledVector( elbow, 0.016 * 0.57 ).addScaledVector( wrist, 0.016 * 0.43 ).addScaledVector( wrist, 0.006 );
			palm.sub( wrist ).normalize().lerp( _pole.subVectors( wrist, elbow ).normalize(), loose ).add( wrist );
			aim( r.hand[ i ], wrist, palm );

			// leg: the ball of the foot stays over the pedal's axle and the ankle works a little through each turn
			const th = crank + ( i === 0 ? 0 : Math.PI ), ankling = 0.27 - 0.17 * Math.cos( th - 0.35 ), ca = Math.cos( ankling ), sa = Math.sin( ankling );
			const joint = _a.set( 0, 0, side * 84 ).applyQuaternion( _qt ).add( hip );
			const ankle = _b.set( L.bb[ 0 ] + B.crank * Math.sin( th ) - 120 * ca + 105 * sa, L.bb[ 1 ] + B.crank * Math.cos( th ) + 120 * sa + 105 * ca, side * B.pedalOffset );
			const knee = twoBone( joint, ankle, THIGH, SHIN, _pole.set( 1, 0.25, side * 0.12 ), _d );
			aim( r.thigh[ i ], joint, knee );
			_sum.addScaledVector( joint, 0.1 * 0.567 ).addScaledVector( knee, 0.1 * 0.433 );
			ankle.sub( knee ).setLength( SHIN ).add( knee );
			aim( r.shin[ i ], knee, ankle );
			_sum.addScaledVector( knee, 0.0465 * 0.567 ).addScaledVector( ankle, 0.0465 * 0.433 ).addScaledVector( ankle, 0.0145 );
			r.foot[ i ].position.copy( ankle );
			r.foot[ i ].rotation.z = - ankling;
			this.pedals[ i ].rotation.z = crank - ankling;

		}

		this.comRider.copy( _sum ).multiplyScalar( 1 / ( 0.497 + 0.081 + 2 * ( 0.028 + 0.016 + 0.006 + 0.1 + 0.0465 + 0.0145 ) ) );

	}

}
