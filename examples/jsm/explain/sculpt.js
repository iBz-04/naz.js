/**
 * Tools for shaping parts that are neither turned on a lathe nor cut from a plate: skins lofted
 * over rings of points, tubes bent along a path and mitred to fit one another, lugs, and
 * outlines for `parts.extrude`. Points are plain arrays, [ x, y, z ] or [ x, y ], and every
 * solid comes back closed and ready for `inkedMesh` and a `Section`.
 *
 * @module explain/sculpt
 */

import { BufferGeometry, Float32BufferAttribute, Matrix4, Path, Shape } from 'naz.js';
import { clamp } from './math.js';
import { finish, revolve } from './parts.js';

const TAU = Math.PI * 2;

// --- vectors as arrays ------------------------------------------------------------------

/**
 * @param {Array<number>} a
 * @param {Array<number>} b
 * @param {number} [k=1]
 * @return {Array<number>}
 */
export const add = ( a, b, k = 1 ) => [ a[ 0 ] + b[ 0 ] * k, a[ 1 ] + b[ 1 ] * k, a[ 2 ] + b[ 2 ] * k ];
/**
 * @param {Array<number>} a
 * @param {Array<number>} b
 * @return {Array<number>}
 */
export const sub = ( a, b ) => [ a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ], a[ 2 ] - b[ 2 ] ];
/**
 * @param {Array<number>} a
 * @param {Array<number>} b
 * @return {number}
 */
export const dot = ( a, b ) => a[ 0 ] * b[ 0 ] + a[ 1 ] * b[ 1 ] + a[ 2 ] * b[ 2 ];
/**
 * @param {Array<number>} a
 * @param {Array<number>} b
 * @return {Array<number>}
 */
export const cross = ( a, b ) => [ a[ 1 ] * b[ 2 ] - a[ 2 ] * b[ 1 ], a[ 2 ] * b[ 0 ] - a[ 0 ] * b[ 2 ], a[ 0 ] * b[ 1 ] - a[ 1 ] * b[ 0 ] ];
/**
 * @param {Array<number>} a
 * @return {number}
 */
export const len = ( a ) => Math.hypot( a[ 0 ], a[ 1 ], a[ 2 ] );
/**
 * @param {Array<number>} a
 * @return {Array<number>}
 */
export const unit = ( a ) => {

	const l = len( a ) || 1;
	return [ a[ 0 ] / l, a[ 1 ] / l, a[ 2 ] / l ];

};

const _m = /*@__PURE__*/ new Matrix4();

// --- solids and outlines ----------------------------------------------------------------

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
export function orient( g, origin, y, hint = [ 0, 0, 1 ] ) {

	const Y = unit( y );
	if ( Math.abs( dot( Y, unit( hint ) ) ) > 0.99 ) hint = [ 1, 0, 0 ];
	const Z = unit( add( hint, Y, - dot( hint, Y ) ) ), X = cross( Y, Z );
	return g.applyMatrix4( _m.set( X[ 0 ], Y[ 0 ], Z[ 0 ], origin[ 0 ], X[ 1 ], Y[ 1 ], Z[ 1 ], origin[ 1 ], X[ 2 ], Y[ 2 ], Z[ 2 ], origin[ 2 ], 0, 0, 0, 1 ) );

}

/**
 * A solid round bar from `a` to `b`.
 *
 * @param {Array<number>} a
 * @param {Array<number>} b
 * @param {number} r
 * @param {number} [segments=12]
 * @param {Array<number>} [hint]
 */
export function rod( a, b, r, segments = 12, hint ) {

	const l = len( sub( b, a ) );
	return orient( revolve( [[ 0, 0 ], [ r, 0 ], [ r, l ], [ 0, l ]], segments ), a, sub( b, a ), hint );

}

/**
 * A smooth curve through points, `per` samples to each span.
 *
 * @param {Array<Array<number>>} pts
 * @param {number} [per=8]
 * @return {Array<Array<number>>}
 */
export function smoothPath( pts, per = 8 ) {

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

/**
 * Samples of a cubic Bézier curve.
 *
 * @param {Array<number>} p0
 * @param {Array<number>} p1
 * @param {Array<number>} p2
 * @param {Array<number>} p3
 * @param {number} [n=20]
 * @return {Array<Array<number>>}
 */
export function bezierPath( p0, p1, p2, p3, n = 20 ) {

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
export function filletPath( pts, radius, step = 0.2 ) {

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

/**
 * A frame at every point of a path that turns as little as the path allows: tangent `t` and normals `n1`, `n2`.
 *
 * @param {Array<Array<number>>} pts
 * @param {Array<number>} [up]
 */
export function pathFrames( pts, up = [ 0, 0, 1 ] ) {

	const out = [], n = pts.length;
	let n1 = up, s = 0;
	for ( let i = 0; i < n; i ++ ) {

		const t = unit( sub( pts[ Math.min( i + 1, n - 1 ) ], pts[ Math.max( i - 1, 0 ) ] ) );
		if ( Math.abs( dot( n1, t ) ) > 0.9999 ) n1 = Math.abs( t[ 0 ] ) < 0.9 ? [ 1, 0, 0 ] : [ 0, 1, 0 ]; // a path along the first normal needs another
		n1 = unit( add( n1, t, - dot( n1, t ) ) );
		if ( i > 0 ) s += len( sub( pts[ i ], pts[ i - 1 ] ) );
		out.push( { p: pts[ i ], t, n1, n2: cross( t, n1 ), s } );

	}

	for ( const f of out ) f.s = s > 0 ? f.s / s : 0;
	return out;

}

/** Rings of points around a path: `radius` is a number, [ across, along the second normal ] or a function of the distance along, 0 to 1. */
function tubeRings( pts, radius, { around = 16, up } = {} ) {

	return pathFrames( pts, up ).map( ( f ) => {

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
export function mitre( ring, d, cut, far ) {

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
export function loft( rings, { startApex = null, endApex = null, loop = false, crease = 40 } = {} ) {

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
export function sleeve( joint, dir, r, length, cut = null, { amp = 0, inner = r - 2, around = 24 } = {} ) {

	const d = unit( dir ), f = pathFrames( [ joint, add( joint, d ) ] )[ 0 ];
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

/**
 * The outline that wraps a set of circles [ x, y, r ], as a shape.
 *
 * @param {Array<Array<number>>} circles
 * @param {number} [n=24]
 */
export function hullShape( circles, n = 24 ) {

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

/**
 * A closed outline through points [ x, y ], as a shape.
 *
 * @param {Array<Array<number>>} pts
 */
export function polygonShape( pts ) {

	const s = new Shape();
	pts.forEach( ( p, i ) => i === 0 ? s.moveTo( p[ 0 ], p[ 1 ] ) : s.lineTo( p[ 0 ], p[ 1 ] ) );
	s.closePath();
	return s;

}

/**
 * A band of changing width along a flat centre line, with round ends, as a shape.
 *
 * @param {Array<Array<number>>} pts
 * @param {number} w0
 * @param {number} [w1=w0]
 */
export function stripShape( pts, w0, w1 = w0 ) {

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

/**
 * A rectangle with rounded corners between two corners, as a shape or a hole.
 *
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} r
 * @param {boolean} [hole=false]
 */
export function roundedRectShape( x0, y0, x1, y1, r, hole = false ) {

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

/**
 * A regular polygon as a hole, for small bores that do not need a smooth circle.
 *
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {number} [n=8]
 */
export function holePath( x, y, r, n = 8 ) {

	const p = new Path();
	for ( let k = 0; k < n; k ++ ) {

		const a = - k / n * TAU;
		k === 0 ? p.moveTo( x + r, y ) : p.lineTo( x + r * Math.cos( a ), y + r * Math.sin( a ) );

	}

	p.closePath();
	return p;

}
