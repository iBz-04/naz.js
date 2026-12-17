// A two-cell D torch, the Maglite S2D016, with its two Energizer E95 cells, built part by part in millimetres from its
// fact sheet: the outside from the maker's published sizes and measured photographs, the inside in the order and shape
// of the maker's patent drawing, and every size that nobody publishes marked as assumed where it is set. The torch's
// axis is X, its face at x = -127 and its tail at x = 127, and the switch button is on top, towards +Y.
import {
	BufferGeometry, Color, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group, LatheGeometry, Matrix4, Mesh, PlaneGeometry,
	ShaderMaterial, Shape, Vector2, Vector3
} from 'naz.js';
import { Section, inkedMesh, parts, recolor, smoothstep } from 'naz.js/explain';

const TAU = Math.PI * 2;

/**
 * Sizes of the torch in millimetres, measured along the axis from the face of the head (`d`). The comments say where each
 * comes from: exact (published), measured (from a photograph, with its error) or assumed (no source; the proportions of
 * the patent drawing).
 */
export const TORCH = {
	length: 254, // exact
	head: 28.5, // radius; 57 mm across, exact
	barrel: 19.835, // radius; 39.67 mm across, exact
	bore: 17.5, // radius; assumed, a 35 mm bore that leaves a 2.3 mm wall
	faceCap: 22, // rear of the smooth face cap; assumed split of the measured 36 mm ring
	knurlRing: 36, // rear of the knurled ring of the head; measured, 8 mm
	headRear: 67, // where the head meets the barrel; measured, 8 mm
	button: 82, // centre of the switch button; measured, 8 mm
	grip: [ 121, 194 ], // the knurled grip; measured, 8 mm
	tailSeam: 229, // measured, 8 mm
	knurlPitch: 1, // half the distance between the grip's diamonds, which are 2 mm apart; measured from a photograph, 0.5 mm
	focal: 5.24, // focal length of the reflector; assumed, from the patent drawing's depth of 27 mm and a 49.6 mm mouth
	vertex: 33.54, // where the reflector's vertex is when the beam is a spot
	travel: 2.5, // how far the head moves out from spot to flood; assumed
	filament: 28.3, // where the filament is, at the reflector's focus for a spot
	housing: [ 47.5, 96 ], // the switch housing; assumed from the patent drawing's proportions
	press: 1, // travel of the switch disc; assumed
	cell: { radius: 16.6, height: 60.5, pip: 4.75, pipHeight: 1.5, flat: 9 }, // nominal E95 sizes from its datasheet
	cells: [ 96.4, 156.9 ], // where the positive pip of each cell is
	spring: { front: 217.4, seat: 225, free: 35, turns: 10, small: 8.6, large: 15, wire: 0.5 } // free length and turns measured, 5 mm and 1 turn
};

const T = TORCH, R = T.barrel, RI = T.bore, MID = T.length / 2;
const X = ( d ) => d - MID;

/** The colours of the S2D016 in black and of its parts; those the sheet does not give are assumed. */
export const TORCH_COLORS = {
	anodised: '#3A3D43', rubber: '#1C1D20', lens: '#C9DCE8', reflector: '#E4E6E9', aluminium: '#BFC3C9', brass: '#CDA85C', copper: '#C77E4E',
	plastic: '#D9D2C2', indexer: '#ECE8DE', glass: '#DCEAF0', filament: '#5B5F66', solder: '#C8CCD0', nickel: '#CBCED2', label: '#2F3236', band: '#8E949B',
	foam: '#55595E', lit: '#FFF2C4', beam: '#FFD86B'
};

// --- construction helpers ------------------------------------------------------------------

// turns a solid built about Y, as LatheGeometry builds it, onto the torch's axis: ( X, Y, Z ) goes to ( Y - 127, Z, X ), so
// that an angle of 0 about the axis is the top of the torch
const AXIAL = /*@__PURE__*/ new Matrix4().set( 0, 1, 0, - MID, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1 );

// the largest solids are built once and shared by every torch on the page
const built = {};
const once = ( key, make ) => built[ key ] || ( built[ key ] = make() );

const area = ( profile ) => {

	let a = 0;
	for ( let i = 0; i < profile.length; i ++ ) {

		const [ x0, y0 ] = profile[ i ], [ x1, y1 ] = profile[ ( i + 1 ) % profile.length ];
		a += x0 * y1 - x1 * y0;

	}

	return a / 2;

};

/**
 * A solid of revolution about the torch's axis from a closed outline of [ radius, d ] pairs, in either direction.
 *
 * @param {Array<Array<number>>} profile
 * @param {number} [segments=96]
 * @return {BufferGeometry}
 */
function lathe( profile, segments = 96 ) {

	const pts = area( profile ) < 0 ? profile.slice().reverse() : profile.slice();
	pts.push( pts[ 0 ] );
	return parts.finish( new LatheGeometry( pts.map( ( [ r, d ] ) => new Vector2( r, d ) ), segments ) ).applyMatrix4( AXIAL );

}

/** The same about the vertical axis of the switch, x = X( 82 ), z = 0, from [ radius, y ] pairs. */
function upright( profile, segments = 48 ) {

	const pts = area( profile ) < 0 ? profile.slice().reverse() : profile.slice();
	pts.push( pts[ 0 ] );
	return parts.finish( new LatheGeometry( pts.map( ( [ r, y ] ) => new Vector2( r, y ) ), segments ) ).translate( X( T.button ), 0, 0 );

}

/**
 * A closed solid from a grid of points that wraps both ways, the columns going round and the rows round a closed outline.
 * Each square of the grid is split along the diagonal nearer the torch's axis, so that a knurl's diamonds come out as
 * four-sided points, and the faces are turned outwards whichever way the grid runs.
 *
 * @param {number} columns
 * @param {number} rows
 * @param {function(number, number, Array<number>):void} at - Writes the point of column i and row j.
 * @param {number} [crease=30]
 * @return {BufferGeometry}
 */
function gridSolid( columns, rows, at, crease = 30 ) {

	const pos = new Float32Array( columns * rows * 3 ), p = [ 0, 0, 0 ], index = [];
	for ( let i = 0; i < columns; i ++ ) for ( let j = 0; j < rows; j ++ ) {

		at( i, j, p );
		pos.set( p, ( i * rows + j ) * 3 );

	}

	const r2 = ( k ) => pos[ k * 3 + 1 ] * pos[ k * 3 + 1 ] + pos[ k * 3 + 2 ] * pos[ k * 3 + 2 ];
	for ( let i = 0; i < columns; i ++ ) for ( let j = 0; j < rows; j ++ ) {

		const i1 = ( i + 1 ) % columns, j1 = ( j + 1 ) % rows;
		const a = i * rows + j, b = i1 * rows + j, c = i1 * rows + j1, d = i * rows + j1;
		if ( r2( a ) + r2( c ) <= r2( b ) + r2( d ) ) index.push( a, b, c, a, c, d );
		else index.push( a, b, d, b, c, d );

	}

	// the signed volume says whether the faces look out
	let volume = 0;
	for ( let k = 0; k < index.length; k += 3 ) {

		const a = index[ k ] * 3, b = index[ k + 1 ] * 3, c = index[ k + 2 ] * 3;
		volume += pos[ a ] * ( pos[ b + 1 ] * pos[ c + 2 ] - pos[ b + 2 ] * pos[ c + 1 ] ) - pos[ a + 1 ] * ( pos[ b ] * pos[ c + 2 ] - pos[ b + 2 ] * pos[ c ] ) + pos[ a + 2 ] * ( pos[ b ] * pos[ c + 1 ] - pos[ b + 1 ] * pos[ c ] );

	}

	if ( volume < 0 ) for ( let k = 0; k < index.length; k += 3 ) [ index[ k + 1 ], index[ k + 2 ] ] = [ index[ k + 2 ], index[ k + 1 ] ];
	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	g.setIndex( index );
	return parts.finish( g, crease );

}

/**
 * A tube of revolution round the torch's axis whose outline may be knurled: each row is [ radius, d, knurl ], where knurl
 * is 0 for a plain row, 1 for a straight knurl whose ridges run along the axis and 2 for a diamond knurl.
 *
 * @param {Array<Array<number>>} rows - A closed outline.
 * @param {number} columns - Even, so that ridges and diamonds meet round the back.
 * @param {number} [depth=0.4] - Of the knurl.
 * @return {BufferGeometry}
 */
function knurledTube( rows, columns, depth = 0.4 ) {

	return gridSolid( columns, rows.length, ( i, j, p ) => {

		const [ r, d, kind ] = rows[ j ], phi = - Math.PI + TAU * i / columns;
		let rr = r;
		if ( kind === 1 && i % 2 === 1 ) rr -= depth;
		if ( kind === 2 && ( i + j ) % 2 === 0 ) rr -= depth;
		p[ 0 ] = X( d );
		p[ 1 ] = rr * Math.cos( phi );
		p[ 2 ] = rr * Math.sin( phi );

	} );

}

/** Rows of a screw thread, as rings of saw teeth, from d0 to d1 between two radii. */
function thread( d0, d1, root, tip, pitch = 1 ) {

	const out = [], n = Math.round( ( d1 - d0 ) / pitch );
	for ( let k = 0; k <= 2 * n; k ++ ) out.push( [ k % 2 === 0 ? root : tip, d0 + k * pitch / 2 ] );
	return out;

}

/**
 * A coil spring along +X from x = 0 to its length, whose radius may change from end to end, with a closed and flat turn
 * at each end. Its length can be changed every frame without creating anything; give its mesh an ink threshold above
 * 90 degrees, since its lines are not traced again.
 */
export class Coil {

	/**
	 * @param {Object} o
	 * @param {number} o.small - Radius of the coil, to the middle of the wire, at x = 0.
	 * @param {number} [o.large] - At the far end; defaults to `small`.
	 * @param {number} o.wire - Radius of the wire.
	 * @param {number} o.turns
	 * @param {number} o.length
	 * @param {number} [o.sides=8]
	 * @param {number} [o.per=24] - Rings per turn.
	 */
	constructor( { small, large = small, wire, turns, length, sides = 8, per = 24 } ) {

		this.small = small;
		this.large = large;
		this.wire = wire;
		this.turns = turns;
		this.sides = sides;
		this.rings = Math.ceil( turns * per ) + 1;
		const n = this.rings * sides + 2, index = [];
		for ( let i = 0; i < this.rings - 1; i ++ ) for ( let j = 0; j < sides; j ++ ) {

			const a = i * sides + j, b = i * sides + ( j + 1 ) % sides, c = b + sides, d = a + sides;
			index.push( a, b, c, a, c, d );

		}

		const first = n - 2, last = n - 1, end = ( this.rings - 1 ) * sides;
		for ( let j = 0; j < sides; j ++ ) index.push( first, ( j + 1 ) % sides, j, last, end + j, end + ( j + 1 ) % sides );
		this.geometry = new BufferGeometry();
		this.geometry.setAttribute( 'position', new Float32BufferAttribute( new Float32Array( n * 3 ), 3 ) );
		this.geometry.setAttribute( 'normal', new Float32BufferAttribute( new Float32Array( n * 3 ), 3 ) );
		this.geometry.setIndex( index );
		this.geometry.userData.creased = true; // the outline follows these normals, so it follows the coil as it moves
		this.length = - 1;
		this.setLength( length );
		this.geometry.computeBoundingSphere();

	}

	/**
	 * @param {number} length
	 */
	setLength( length ) {

		if ( length === this.length ) return;
		this.length = length;
		const p = this.geometry.attributes.position.array, q = this.geometry.attributes.normal.array, { rings, sides, wire, turns } = this;
		const flat = Math.min( 0.45, 0.9 / turns ), span = Math.max( 0, length - 2 * wire );
		const along = ( t ) => wire + span * Math.min( 1, Math.max( 0, ( t - flat ) / ( 1 - 2 * flat ) ) );
		for ( let i = 0; i < rings; i ++ ) {

			const t = i / ( rings - 1 ), a = t * turns * TAU, r = this.small + ( this.large - this.small ) * t;
			const c = Math.cos( a ), s = Math.sin( a ), x = along( t );
			// tangent by a small step along the coil, then a frame from it and the outward direction
			const h = 1e-3, x1 = along( t + h ), a1 = a + h * turns * TAU, r1 = r + ( this.large - this.small ) * h;
			let tx = x1 - x, ty = r1 * Math.cos( a1 ) - r * c, tz = r1 * Math.sin( a1 ) - r * s;
			const tl = Math.hypot( tx, ty, tz );
			tx /= tl;
			ty /= tl;
			tz /= tl;
			const k = c * ty + s * tz;
			let nx = - k * tx, ny = c - k * ty, nz = s - k * tz;
			const nl = Math.hypot( nx, ny, nz );
			nx /= nl;
			ny /= nl;
			nz /= nl;
			const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
			for ( let j = 0; j < sides; j ++ ) {

				const b = j / sides * TAU, cb = Math.cos( b ), sb = Math.sin( b ), o = ( i * sides + j ) * 3;
				const ox = cb * nx + sb * bx, oy = cb * ny + sb * by, oz = cb * nz + sb * bz;
				p[ o ] = x + wire * ox;
				p[ o + 1 ] = r * c + wire * oy;
				p[ o + 2 ] = r * s + wire * oz;
				q[ o ] = ox;
				q[ o + 1 ] = oy;
				q[ o + 2 ] = oz;

			}

			if ( i === 0 || i === rings - 1 ) {

				const o = ( rings * sides + ( i === 0 ? 0 : 1 ) ) * 3, sign = i === 0 ? - 1 : 1;
				p[ o ] = x;
				p[ o + 1 ] = r * c;
				p[ o + 2 ] = r * s;
				q[ o ] = sign * tx;
				q[ o + 1 ] = sign * ty;
				q[ o + 2 ] = sign * tz;

			}

		}

		this.geometry.attributes.position.needsUpdate = true;
		this.geometry.attributes.normal.needsUpdate = true;

	}

}

/** A box from corner to corner, finished as a part. */
function box( x0, y0, z0, x1, y1, z1 ) {

	return parts.extrude( parts.polygon( [[ x0, y0 ], [ x1, y0 ], [ x1, y1 ], [ x0, y1 ]] ), z1 - z0 ).translate( 0, 0, ( z0 + z1 ) / 2 );

}

/**
 * A shape in the plane of the axis and the width of the torch, ( d, z ), raised from y0 to the top of a cylinder of radius
 * `top` round a line y0 above the axis, as the parts of the switch housing between its bore and its sides are.
 *
 * @param {Array<Array<number>>} outline - [ d, z ] pairs, dense enough along straight sides to follow the curved top.
 * @param {number} y0
 * @param {number} top
 * @return {BufferGeometry}
 */
function raised( outline, y0, top ) {

	const g = new ExtrudeGeometry( parts.polygon( outline.map( ( [ d, z ] ) => [ X( d ), - z ] ) ), { depth: 1, bevelEnabled: false, curveSegments: 16 } );
	g.rotateX( - Math.PI / 2 ); // the shape's second coordinate becomes z and the depth becomes y
	const p = g.attributes.position;
	for ( let i = 0; i < p.count; i ++ ) {

		const z = p.getZ( i );
		p.setY( i, p.getY( i ) > 0.5 ? y0 + Math.sqrt( Math.max( 0, top * top - z * z ) ) : y0 );

	}

	return parts.finish( g );

}

/** Points of a straight run from a to b, b included and a left out, every `step`. */
function run( a, b, step = 0.6 ) {

	const n = Math.max( 1, Math.ceil( Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) / step ) ), out = [];
	for ( let k = 1; k <= n; k ++ ) out.push( [ a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * k / n, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * k / n ] );
	return out;

}

// --- the parts -------------------------------------------------------------------------------

/** The barrel, one piece of aluminium: the thread for the head, the switch's spot face and hole, the knurled grip, and the seat of the tail cap. */
function barrelGeometry() {

	const C = 124, H = 18.2, HOLE = 6.5, SPOT = 14.5, D0 = 64, D1 = 100;
	const front = knurledTube( [
		[ RI, 34.5 ], [ 19.0, 34.5 ], ...thread( 35, 53, 19.4, 19.8 ), [ 19.4, 53.3 ], [ R, 53.7 ], [ R, 55.8 ], [ 18.9, 55.8 ], [ 18.9, 58.2 ], [ R, 58.2 ], [ R, D0 ], [ RI, D0 ]
	], C );
	const [ g0, g1 ] = T.grip, rows = [[ R, D1 ], [ R, g0 - 0.6 ]];
	for ( let d = g0; d <= g1; d += T.knurlPitch ) rows.push( [ R, d, 2 ] );
	rows.push( [ R, g1 + 0.6 ], [ R, T.tailSeam - 0.5 ], [ R - 0.4, T.tailSeam ], [ 17.6, T.tailSeam ], [ 17.6, 219 ], [ RI, 218.6 ], [ RI, D1 ] );
	const rear = knurledTube( rows, C, 0.5 );

	// The switch's stretch of barrel is a grid laid round the button's hole: the angle round the axis is mapped to a length
	// s along the surface that equals the width z over the top, so that the round hole and the round spot face are round.
	const S = Math.PI * R, s0 = 16, phi0 = Math.asin( s0 / R );
	const phiOf = ( s ) => Math.abs( s ) <= s0 ? Math.asin( s / R ) : Math.sign( s ) * ( phi0 + ( Math.PI - phi0 ) * ( Math.abs( s ) - s0 ) / ( S - s0 ) );
	const sOf = ( phi ) => Math.abs( phi ) <= phi0 ? R * Math.sin( phi ) : Math.sign( phi ) * ( s0 + ( Math.abs( phi ) - phi0 ) * ( S - s0 ) / ( Math.PI - phi0 ) );
	const edge = [];
	for ( let i = 0; i <= C; i ++ ) edge.push( [ sOf( - Math.PI + TAU * i / C ), D0 ] );
	for ( let k = 1; k < 24; k ++ ) edge.push( [ S, D0 + ( D1 - D0 ) * k / 24 ] );
	for ( let i = C; i >= 0; i -- ) edge.push( [ sOf( - Math.PI + TAU * i / C ), D1 ] );
	for ( let k = 23; k > 0; k -- ) edge.push( [ - S, D0 + ( D1 - D0 ) * k / 24 ] );
	// the rows of the outside, from the hole outwards: [ distance from the hole's centre, or a fraction of the way from the
	// spot face to the edge, and whether the row lies on the flat floor ]; the inside has the same rows in reverse
	const out = [[ HOLE, 1 ], [ 8.5, 1 ], [ 10.5, 1 ], [ 12.5, 1 ], [ SPOT, 1 ], [ SPOT, 0 ]];
	for ( let k = 1; k <= 30; k ++ ) out.push( [ Math.pow( k / 30, 1.3 ) ] ); // close rows near the hole, where the rays are close too
	const n = out.length;
	const switchPart = gridSolid( edge.length, 2 * n, ( i, j, p ) => {

		const [ bs, bd ] = edge[ i ], reach = Math.hypot( bs, bd - T.button ), us = bs / reach, ud = ( bd - T.button ) / reach;
		const outer = j >= n, [ step, floor ] = out[ outer ? j - n : n - 1 - j ];
		const rho = step <= 1 ? SPOT + ( reach - SPOT ) * step : step;
		const s = rho * us, d = T.button + rho * ud, phi = phiOf( s );
		p[ 0 ] = X( d );
		if ( outer ) {

			p[ 1 ] = R * Math.cos( phi );
			p[ 2 ] = R * Math.sin( phi );
			if ( floor ) p[ 1 ] = Math.min( p[ 1 ], H ); // the flat floor

		} else {

			// round the hole the inside follows the outside straight down, further off it is round the axis
			const w = smoothstep( HOLE, HOLE + 5, rho ), z = R * Math.sin( phi );
			const near = Math.asin( Math.max( - 1, Math.min( 1, z / RI ) ) ), a = near + ( phi - near ) * w;
			p[ 1 ] = RI * Math.cos( a );
			p[ 2 ] = RI * Math.sin( a );

		}

	} );

	return parts.assemble( [ front, switchPart, rear ], [], true );

}

/** The head: the spigot the face cap screws onto, the knurled ring, the bowl, and the bore that screws onto the barrel. */
function headGeometry() {

	const rows = [[ 25.8, 4.2 ], [ 26.3, 4.2 ], ...thread( 4.6, 21.6, 26.3, 26.75 ), [ 26.3, 22 ], [ 27.9, 22 ], [ 28.1, 22.4 ]];
	for ( let d = 22.8; d <= 35.4; d += 0.6 ) rows.push( [ T.head, d, 1 ] );
	rows.push( [ 28.1, 35.8 ], [ 28.0, 36.2 ], [ 28.4, 36.6 ] );
	// the bowl is a quarter ellipse down to the barrel
	for ( let k = 1; k <= 18; k ++ ) {

		const a = k / 18 * Math.PI / 2;
		rows.push( [ 21.0 + 7.4 * Math.cos( a ), 36.6 + ( T.headRear - 36.6 ) * Math.sin( a ) ] );

	}

	rows.push( [ 20.0, T.headRear ], [ 20.0, 20 ], [ 21.5, 14 ], [ 24.0, 9 ], [ 25.6, 5 ] );
	return knurledTube( rows, 360, 0.15 );

}

/** The tail cap: a threaded spigot, the knurled ring at its end, the shoulder the spring sits on and the hollow for the spare lamp. */
function tailCapGeometry() {

	const rows = [[ 15.8, 219 ], [ 17.0, 219 ], ...thread( 219.4, 226, 17.0, 17.45 ), [ 16.6, 226.4 ], [ 16.6, 228.2 ], [ 17.45, 228.2 ], [ 17.45, 228.8 ], [ 19.4, 229 ], [ R, 229.4 ], [ R, 243.4 ]];
	for ( let d = 244; d <= 252.4; d += 0.6 ) rows.push( [ R, d, 1 ] );
	rows.push( [ R, 252.9 ], [ 19.3, 253.7 ], [ 18.5, 254 ], [ 0.01, 254 ], [ 0.01, 251.5 ], [ 12.6, 251.5 ], [ 12.6, 225 ], [ 15.8, 225 ] );
	return knurledTube( rows, 248, 0.15 );

}

/** The reflector: a paraboloid that is a spot when the filament is at its focus, with a hole for the lamp and a rim for the face cap to clamp. */
function reflectorGeometry() {

	const f = T.focal, v = T.vertex, inner = [], outer = [];
	for ( let k = 0; k <= 40; k ++ ) {

		const r = 7 + ( 24.8 - 7 ) * k / 40, d = v - r * r / ( 4 * f ), nx = r / ( 2 * f ), l = Math.hypot( nx, 1 );
		inner.push( [ r, d ] );
		if ( r < 24.4 ) outer.push( [ r + 0.6 * nx / l, d + 0.6 / l ] );

	}

	return lathe( [ ...inner, [ 24.8, 3.4 ], [ 26.0, 3.4 ], [ 26.0, 4.4 ], ...outer.reverse(), [ 7, v - 49 / ( 4 * f ) + 0.6 ]], 128 );

}

/**
 * The lamp as the patent and the photographed spare show it, a flanged base with a centre contact, in its own frame: the
 * front of the flange on the origin and the glass towards -X. Its sizes are those of the documented PR2 lamp: 11 mm glass,
 * 31.75 mm long, the filament 6.35 mm in front of the flange; the flange and sleeve were measured from a photograph, 1 mm.
 *
 * @param {Object} C - Colours.
 * @return {{root: Group, glass: Mesh, filament: Mesh, base: Mesh, contact: Mesh, wires: Mesh, bead: Mesh}}
 */
function lampModel( C ) {

	const root = new Group(), f = 34.65, local = ( d ) => d - f;
	const flat = ( profile ) => lathe( profile.map( ( [ r, d ] ) => [ r, d ] ), 48 ).translate( - X( f ), 0, 0 );
	// the bulb is a shell of glass about half a millimetre thick (assumed), open into the base
	const bulb = [[ 0, 16.5 ], [ 0.7, 16.6 ], [ 1.5, 17.3 ], [ 3.4, 19.0 ], [ 4.9, 21.5 ], [ 5.5, 24.5 ], [ 5.4, 27.5 ], [ 5.0, 30.5 ], [ 4.3, 33.0 ], [ 4.0, 33.9 ]];
	const inside = [[ 3.55, 33.9 ], [ 3.85, 33.0 ], [ 4.55, 30.5 ], [ 4.95, 27.5 ], [ 5.05, 24.5 ], [ 4.45, 21.6 ], [ 3.0, 19.3 ], [ 1.2, 17.8 ], [ 0, 17.1 ]];
	const glass = inkedMesh( flat( [ ...bulb, ...inside ] ), { color: C.glass, ghost: 0.28, threshold: 60, cap: 'none' } );
	const base = inkedMesh( parts.assemble( [
		flat( [[ 3.9, 33.6 ], [ 4.4, 33.6 ], [ 4.4, 34.65 ], [ 7.5, 34.65 ], [ 7.5, 35.25 ], [ 4.25, 35.25 ], [ 4.25, 46.7 ], [ 3.7, 47.0 ], [ 0, 47.0 ], [ 0, 34.2 ], [ 3.9, 34.2 ]] )
	] ), { color: C.brass, cap: 'none' } );
	const contact = inkedMesh( flat( [[ 0, 47.0 ], [ 3.0, 47.0 ], [ 3.0, 47.2 ], [ 1.6, 47.3 ], [ 1.3, 47.95 ], [ 0.7, 48.25 ], [ 0, 48.25 ]] ), { color: C.solder, cap: 'none' } );
	const bead = inkedMesh( flat( [[ 0, 30.4 ], [ 1.2, 30.5 ], [ 2.0, 31.2 ], [ 1.2, 31.9 ], [ 0, 32.0 ]] ), { color: '#E6EDF0', cap: 'none', threshold: 60 } );
	// the filament stands across the axis, with a lead-in wire to each end
	const coil = new Coil( { small: 0.32, wire: 0.07, turns: 9, length: 1.6, sides: 6, per: 12 } );
	const filament = inkedMesh( coil.geometry, { color: C.filament, cap: 'none', threshold: 100, width: 0.8 } );
	filament.rotation.z = Math.PI / 2;
	filament.position.set( local( T.filament ), - 0.8, 0 );
	const leads = [];
	for ( const side of [ 1, - 1 ] ) {

		leads.push( rodGeometry( [[ local( 34.0 ), side * 1.4 ], [ local( 28.9 ), side * 1.4 ], [ local( T.filament ), side * 0.85 ]], 0.16 ) );

	}

	const wires = inkedMesh( parts.assemble( leads ), { color: '#8D939A', cap: 'none', width: 0.8 } );
	root.add( base, contact, bead, wires, filament, glass );
	return { root, glass, filament, base, contact, wires, bead };

}

/** A round wire through points in the plane z = 0, [ x, y ] pairs, with flat ends. */
function rodGeometry( points, radius ) {

	const pieces = [];
	for ( let i = 0; i + 1 < points.length; i ++ ) {

		const [ x0, y0 ] = points[ i ], [ x1, y1 ] = points[ i + 1 ], l = Math.hypot( x1 - x0, y1 - y0 );
		const g = parts.revolve( [[ 0, 0 ], [ radius, 0 ], [ radius, l ], [ 0, l ]], 8 );
		g.rotateZ( - Math.atan2( x1 - x0, y1 - y0 ) ).translate( x0, y0, 0 );
		pieces.push( g );

	}

	return parts.assemble( pieces );

}

/**
 * An Energizer E95 D cell in its own frame, the tip of the positive pip on the origin and the cell along +X: nominal
 * diameter 33.2 mm and height 60.5 mm, a pip 9.5 mm across and 1.5 mm high, and a negative flat 18 mm across, from its
 * datasheet. The label is drawn in two plain bands; its artwork and colours are not taken from the cell.
 *
 * @param {Object} C - Colours.
 * @return {{root: Group, can: Mesh, label: Mesh, band: Mesh}}
 */
function cellModel( C ) {

	const root = new Group(), at = ( profile ) => lathe( profile, 96 ).translate( MID, 0, 0 );
	const can = inkedMesh( at( [[ 0, 0 ], [ 4.35, 0 ], [ 4.75, 0.4 ], [ 4.75, 1.5 ], [ 6.5, 1.55 ], [ 13.5, 1.9 ], [ 15.6, 2.3 ], [ 16.2, 3.0 ], [ 16.2, 58.3 ], [ 15.6, 59.6 ], [ 10.5, 60.05 ], [ 9.0, 60.05 ], [ 9.0, 60.5 ], [ 0, 60.5 ]] ), { color: C.nickel } );
	const band = inkedMesh( at( [[ 15.3, 1.9 ], [ 16.25, 2.1 ], [ 16.6, 2.7 ], [ 16.6, 12 ], [ 16.25, 12 ], [ 16.25, 2.9 ], [ 15.95, 2.35 ], [ 15.3, 2.2 ]] ), { color: C.band } );
	const label = inkedMesh( at( [[ 16.25, 12 ], [ 16.6, 12 ], [ 16.6, 58.9 ], [ 16.2, 59.7 ], [ 13.4, 60.15 ], [ 13.4, 59.85 ], [ 15.9, 59.4 ], [ 16.25, 58.8 ]] ), { color: C.label } );
	root.add( can, band, label );
	return { root, can, label, band };

}

// --- the light -------------------------------------------------------------------------------

const beamVertex = /* glsl */`
attribute vec2 along;
uniform float spread;
uniform float reach;
uniform float mouth;
varying float vU;
varying float vFacing;
void main() {
	float u = along.x, c = cos( along.y ), s = sin( along.y ), r = mouth + u * reach * spread;
	vec3 p = vec3( - u * reach, r * c, r * s );
	vFacing = abs( normalize( normalMatrix * vec3( spread, c, s ) ).z );
	vU = u;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
}`;

const beamFragment = /* glsl */`
uniform vec3 color;
uniform float strength;
varying float vU;
varying float vFacing;
void main() {
	// each wall of the cone adds light in proportion to the depth of beam behind it, which is greatest across its middle
	float a = strength * pow( vFacing, 1.3 ) * pow( 1.0 - vU, 1.8 ) * smoothstep( 0.0, 0.04, vU + 0.02 );
	gl_FragColor = vec4( color, 1.0 );
	#include <colorspace_fragment>
	gl_FragColor.rgb *= a;
	gl_FragColor.a = a;
}`;

const glowVertex = /* glsl */`
uniform float size;
varying vec2 vUv;
void main() {
	vUv = position.xy;
	vec4 mv = modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
	mv.xy += position.xy * size;
	gl_Position = projectionMatrix * mv;
}`;

const glowFragment = /* glsl */`
uniform vec3 color;
uniform float strength;
varying vec2 vUv;
void main() {
	float d = dot( vUv, vUv ), a = strength * ( exp( - d * 7.0 ) * 0.85 + exp( - d * 60.0 ) * 0.6 );
	gl_FragColor = vec4( color, 1.0 );
	#include <colorspace_fragment>
	gl_FragColor.rgb *= min( a, 1.0 );
	gl_FragColor.a = min( a, 1.0 );
}`;

/**
 * Half the angle of the beam that leaves a parabolic reflector, in radians, when a filament of half-length `size` sits
 * on its axis `behind` millimetres nearer the vertex than the focus: every point of the mirror is followed, its reflected
 * ray traced exactly, and the widest one taken, with the spread the filament's own size gives at the mouth added.
 *
 * @param {number} behind
 * @param {number} [size=0.8] - Half the filament's length; assumed.
 * @return {number}
 */
export function beamSpread( behind, size = 0.8 ) {

	const f = T.focal, s = f - behind;
	let widest = 0;
	for ( let k = 0; k <= 60; k ++ ) {

		const r = 7 + ( 24.8 - 7 ) * k / 60, a = r * r / ( 4 * f ); // a point of the mirror, from its vertex
		const vx = a - s, vy = r, nl = Math.hypot( 1, r / ( 2 * f ) ), nx = 1 / nl, ny = - r / ( 2 * f ) / nl;
		const dot = vx * nx + vy * ny, ox = vx - 2 * dot * nx, oy = vy - 2 * dot * ny;
		widest = Math.max( widest, Math.abs( Math.atan2( oy, ox ) ) );

	}

	return widest + size / 24.8;

}

// --- the model -------------------------------------------------------------------------------

/**
 * The torch as one object: every part built, placed and named, with the moves a figure needs. Hang `root` in a scene; every
 * position this model gives is in root's own frame, millimetres, the axis along X with the face of the head at x = -127, the
 * tail at x = 127 and the switch button on top (+Y).
 *
 * @example
 * const torch = new TorchModel();
 * scene.add( torch.root );
 * // in draw
 * torch.press( 1 ).focus( 0.3 ).light( 1 ).explode( 0 );
 * torch.root.updateMatrixWorld( true );
 * torch.update();
 */
export class TorchModel {

	/**
	 * @param {Object} [o]
	 * @param {Object} [o.colors] - Overrides for `TORCH_COLORS`.
	 * @param {number} [o.beam=110] - Length of the drawn beam, mm.
	 */
	constructor( o = {} ) {

		const C = this.colors = Object.assign( {}, TORCH_COLORS, o.colors );
		const ink = ( g, color, opts ) => inkedMesh( g, Object.assign( { color, cap: 'none' }, opts ) );
		this.root = new Group();
		/** Every part, without the cut's own planes: measure this one, for example with `keeper`. */
		this.body = new Group();
		this.root.add( this.body );
		this.section = new Section( this.root, { normal: new Vector3( 0, 0, - 1 ), constant: 0 } );
		/** Lists of objects by role, for `show`. */
		this.groups = { head: [], lamp: [], holder: [], contact: [], housing: [], switch: [], barrel: [], cells: [], tail: [], spare: [], beam: [], glow: [] };
		const put = ( group, ...objects ) => {

			for ( const obj of objects ) {

				this.groups[ group ].push( obj );
				this.body.add( obj );

			}

			return objects[ 0 ];

		};

		const unit = ( ...objects ) => {

			const g = new Group();
			g.add( ...objects );
			return g;

		};

		// --- the head end: face cap, lens and its seal, reflector and head, which move together when the head is turned
		this.faceCap = ink( lathe( [[ 24.8, 0.6 ], [ 25.4, 0 ], [ 27.9, 0 ], [ T.head, 0.6 ], [ T.head, 21.4 ], [ 28.0, T.faceCap ], [ 27.3, T.faceCap ], [ 27.3, 3.6 ], [ 26.3, 3.6 ], [ 26.3, 1.2 ], [ 24.8, 1.2 ]], 144 ), C.anodised, { strength: 0.45 } );
		this.seal = ink( lathe( [[ 25.3, 1.2 ], [ 26.3, 1.2 ], [ 26.3, 3.4 ], [ 25.3, 3.4 ], [ 25.3, 3.0 ], [ 25.8, 3.0 ], [ 25.8, 1.6 ], [ 25.3, 1.6 ]], 96 ), C.rubber );
		this.lens = ink( lathe( [[ 0, 1.6 ], [ 25.8, 1.6 ], [ 25.8, 3.0 ], [ 0, 3.0 ]], 96 ), C.lens, { ghost: 0.22, threshold: 60 } );
		this.reflector = ink( once( 'reflector', reflectorGeometry ), C.reflector, { strength: 0.55 } );
		this.head = ink( once( 'head', headGeometry ), C.anodised, { strength: 0.45, threshold: 45 } );
		this.headRing = ink( parts.finish( torus( 19.45, 0.75 ) ).applyMatrix4( AXIAL ).translate( 57, 0, 0 ), C.rubber, { silhouettes: false } );
		this.frontCap = put( 'head', unit( this.faceCap ) );
		this.lensUnit = put( 'head', unit( this.lens, this.seal ) );
		this.reflectorUnit = put( 'head', unit( this.reflector ) );
		this.headUnit = put( 'head', unit( this.head ) );

		// --- the lamp, its holder and the contact behind it, fixed to the barrel
		this.lamp = lampModel( C );
		this.lamp.root.position.x = X( 34.65 );
		put( 'lamp', this.lamp.root );
		this.holder = ink( lathe( [[ 4.45, 37.25 ], [ 6.2, 37.25 ], [ 6.2, 35.25 ], [ 17.0, 35.25 ], [ 17.45, 35.7 ], [ 17.45, 37 ], ...thread( 37.5, 46.5, 17.45, 17.0 ), [ 17.0, 47.5 ], [ 4.45, 47.5 ]], 96 ), C.aluminium );
		this.holderSpringCoil = new Coil( { small: 5.2, wire: 0.35, turns: 3, length: 2.0 } );
		this.holderSpring = ink( this.holderSpringCoil.geometry, C.nickel, { threshold: 100, width: 0.9 } );
		this.holderSpring.position.x = X( 35.25 );
		this.holderUnit = put( 'holder', unit( this.holder, this.holderSpring ) );
		this.contactPlunger = ink( lathe( [[ 0, 48.25 ], [ 1.9, 48.25 ], [ 1.9, 49.0 ], [ 0.9, 49.0 ], [ 0.9, 53.0 ], [ 0, 53.0 ]], 32 ), C.brass );
		this.contactCoil = new Coil( { small: 1.5, wire: 0.22, turns: 6, length: 7.6 } );
		this.contactSpring = ink( this.contactCoil.geometry, C.nickel, { threshold: 100, width: 0.9 } );
		this.contactSpring.position.x = X( 49.0 );
		this.contactUnit = put( 'contact', unit( this.contactPlunger, this.contactSpring ) );

		// --- the switch housing, its two halves of plastic, and the copper strips clamped between them
		const [ h0, h1 ] = T.housing, top = 17.2, BORE = 6.5, b0 = T.button - BORE, b1 = T.button + BORE;
		const half = ( from, to, profile ) => parts.revolveArc( area( profile ) < 0 ? profile.slice().reverse() : profile, from, to, 48 ).applyMatrix4( AXIAL );
		const lower = half( 0, Math.PI, [[ 2.2, h0 ], [ top, h0 ], [ top, h1 ], [ 0, h1 ], [ 0, 57 ], [ 2.2, 57 ]] ).translate( 0, - 0.2, 0 );
		const cheek = ( side ) => raised( [[ b0, side * BORE ], ...run( [ b0, side * BORE ], [ b0, side * top ] ), ...run( [ b0, side * top ], [ b1, side * top ] ), ...run( [ b1, side * top ], [ b1, side * BORE ] ), ...run( [ b1, side * BORE ], [ b0, side * BORE ] ).slice( 0, - 1 ) ], 0.2, top );
		// the four corners between the round bore and the square the cheeks leave
		const corner = ( sd, sz ) => {

			const c = T.button + sd * BORE, pts = [[ c, 0 ], ...run( [ c, 0 ], [ c, sz * BORE ] ), ...run( [ c, sz * BORE ], [ T.button, sz * BORE ] ) ];
			for ( let k = 1; k < 16; k ++ ) {

				const a = Math.PI / 2 * k / 16;
				pts.push( [ T.button + sd * BORE * Math.sin( a ), sz * BORE * Math.cos( a ) ] );

			}

			return raised( pts, 0.2, top );

		};

		const upper = parts.assemble( [
			half( Math.PI, TAU, [[ 2.2, h0 ], [ top, h0 ], [ top, b0 ], [ 0, b0 ], [ 0, 57 ], [ 2.2, 57 ]] ).translate( 0, 0.2, 0 ),
			half( Math.PI, TAU, [[ 0, b1 ], [ top, b1 ], [ top, h1 ], [ 0, h1 ]] ).translate( 0, 0.2, 0 ),
			cheek( 1 ), cheek( - 1 ), corner( - 1, 1 ), corner( - 1, - 1 ), corner( 1, 1 ), corner( 1, - 1 )
		], [], true );
		this.housingUpper = ink( upper, C.plastic );
		this.housingLower = ink( lower, C.plastic );
		const W = 1.25, t = 0.2;
		this.stripRear = ink( parts.assemble( [ box( X( 83 ), - t, - W, X( 96 ), t, W ), box( X( 96 ), - 2.5, - 2.5, X( 96.4 ), 2.5, 2.5 ) ], [], true ), C.copper );
		this.stripFront = ink( parts.assemble( [ box( X( 57 ), - t, - W, X( 81 ), t, W ), lathe( [[ 0, 56.6 ], [ 2.0, 56.6 ], [ 2.0, 57 ], [ 0, 57 ]], 32 ) ], [], true ), C.copper );
		this.housingUnit = put( 'housing', unit( this.housingUpper, this.housingLower, this.stripRear, this.stripFront ) );

		// --- the switch: rubber button, plunger with its return spring in the switch body, indexing member and brass disc
		this.button = ink( upright( [[ 0, 0 ], [ 7.6, 0 ], [ 7.6, 0.5 ], [ 7.0, 1.4 ], [ 5.6, 2.3 ], [ 3.4, 2.85 ], [ 0, 3.1 ]] ), C.rubber, { strength: 0.5 } );
		this.button.position.y = 18.2;
		this.switchBody = ink( upright( [[ 3.6, 11.5 ], [ 6.5, 11.5 ], [ 6.5, 17.2 ], [ 5.3, 17.2 ], [ 5.3, 12.3 ], [ 3.6, 12.3 ]] ), C.plastic );
		this.plunger = ink( upright( [[ 0, 6.1 ], [ 3.2, 6.1 ], [ 3.2, 15.0 ], [ 5.0, 15.0 ], [ 5.0, 16.0 ], [ 3.2, 16.0 ], [ 3.2, 18.2 ], [ 0, 18.2 ]] ), '#3E4147' );
		this.returnCoil = new Coil( { small: 4.2, wire: 0.25, turns: 3, length: 2.7 } );
		this.returnSpring = ink( this.returnCoil.geometry, C.nickel, { threshold: 100, width: 0.9 } );
		this.returnSpring.rotation.z = Math.PI / 2;
		this.returnSpring.position.set( X( T.button ), 12.3, 0 );
		const ribs = [];
		for ( let k = 0; k < 4; k ++ ) ribs.push( box( - 0.5, 1.7, 2.6, 0.5, 6.1, 3.6 ).rotateY( k * Math.PI / 2 ).translate( X( T.button ), 0, 0 ) );
		this.indexer = ink( parts.assemble( [ upright( [[ 0, 1.7 ], [ 3.0, 1.7 ], [ 3.0, 6.1 ], [ 0, 6.1 ]] ), ...ribs ] ), C.indexer );
		const disc = new Shape();
		disc.absarc( 0, 0, 4.8, 0, TAU, false );
		disc.holes.push( parts.circlePath( 0, 0, 1.2 ) );
		this.disc = ink( parts.extrude( disc, 0.5 ).rotateX( Math.PI / 2 ).translate( X( T.button ), 1.45, 0 ), C.brass );
		this.switchParts = [ this.disc, this.indexer, this.switchBody, this.returnSpring, this.plunger, this.button ];
		for ( const p of this.switchParts ) put( 'switch', p );
		this._switchHome = this.switchParts.map( ( p ) => p.position.y );

		// --- the barrel and the O-ring the head seals on
		this.barrel = ink( once( 'barrel', barrelGeometry ), C.anodised, { strength: 0.55, threshold: 60 } );
		this.barrelUnit = put( 'barrel', unit( this.barrel, this.headRing ) );

		// --- the cells
		this.cells = T.cells.map( ( d ) => {

			const cell = cellModel( C );
			cell.root.position.x = X( d );
			put( 'cells', cell.root );
			return cell;

		} );

		// --- the tail: spring, spare lamp in its foam, and the cap
		const S = T.spring;
		this.tailCoil = new Coil( { small: S.small, large: S.large, wire: S.wire, turns: S.turns, length: S.seat - S.front, sides: 8, per: 28 } );
		this.tailSpring = ink( this.tailCoil.geometry, C.brass, { threshold: 100 } );
		this.tailSpring.position.x = X( S.front );
		put( 'tail', this.tailSpring );
		this.foam = ink( lathe( [[ 7.7, 225.2 ], [ 11.9, 225.2 ], [ 12.4, 225.8 ], [ 12.4, 250.9 ], [ 11.9, 251.4 ], [ 0, 251.4 ], [ 0, 249.5 ], [ 5.7, 249.5 ], [ 5.7, 234 ], [ 7.7, 234 ]], 64 ), C.foam, { strength: 0.2 } );
		this.spare = lampModel( C );
		this.spare.root.rotation.y = Math.PI;
		this.spare.root.position.x = X( 233.2 );
		this.spareUnit = put( 'spare', unit( this.foam, this.spare.root ) );
		this.tailCap = ink( once( 'tailCap', tailCapGeometry ), C.anodised, { strength: 0.45, threshold: 45 } );
		this.tailRing = ink( parts.finish( torus( 17.0, 0.7 ) ).applyMatrix4( AXIAL ).translate( 227.3, 0, 0 ), C.rubber, { silhouettes: false } );
		this.tailUnit = put( 'tail', unit( this.tailCap, this.tailRing ) );

		// --- the cut that opens the torch along its length, keeping the half behind z = 0
		const solids = [ this.faceCap, this.seal, this.lens, this.lamp.glass, this.spare.glass, this.lamp.bead, this.spare.bead, this.reflector, this.head, this.headRing, this.holder, this.contactPlunger, this.housingUpper, this.housingLower, this.stripRear, this.stripFront,
			this.button, this.switchBody, this.plunger, this.indexer, this.disc, this.barrel, this.foam, this.tailCap, this.tailRing, this.lamp.base, this.lamp.contact, this.spare.base, this.spare.contact ];
		for ( const c of this.cells ) solids.push( c.can, c.label, c.band );
		solids.forEach( ( m, i ) => this.section.add( m, { angle: i % 2 ? 45 : - 45, spacing: 3 } ) );
		for ( const m of [ this.lamp.wires, this.lamp.filament, this.spare.wires, this.spare.filament, this.holderSpring, this.contactSpring, this.returnSpring, this.tailSpring ] ) {

			m.traverse( ( o ) => {

				if ( ! o.material ) return;
				o.material.clippingPlanes = [ this.section.plane ];
				o.material.clipping = true;

			} );

		}

		this.section.enabled = false;
		this.section.update();

		// --- the light: a glow round the filament and a beam out of the face
		const reach = o.beam ?? 110, wide = beamSpread( T.travel ), along = [], pos = [], index = [], ROWS = 24, AROUND = 48;
		for ( let i = 0; i <= ROWS; i ++ ) for ( let j = 0; j <= AROUND; j ++ ) {

			const u = i / ROWS, a = j / AROUND * TAU, r = 24.8 + u * reach * Math.tan( wide );
			along.push( u, a );
			pos.push( - u * reach, r * Math.cos( a ), r * Math.sin( a ) ); // the widest beam, for whoever measures the model

		}

		for ( let i = 0; i < ROWS; i ++ ) for ( let j = 0; j < AROUND; j ++ ) {

			const a = i * ( AROUND + 1 ) + j, b = a + AROUND + 1;
			index.push( a, b, a + 1, a + 1, b, b + 1 );

		}

		const beamG = new BufferGeometry();
		beamG.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
		beamG.setAttribute( 'along', new Float32BufferAttribute( along, 2 ) );
		beamG.setIndex( index );
		this.beamMaterial = new ShaderMaterial( {
			uniforms: { spread: { value: 0 }, reach: { value: reach }, mouth: { value: 24.8 }, color: { value: new Color( C.beam ) }, strength: { value: 0 } },
			vertexShader: beamVertex, fragmentShader: beamFragment, transparent: true, premultipliedAlpha: true, depthWrite: false, side: DoubleSide
		} );
		this.beam = new Mesh( beamG, this.beamMaterial );
		this.beam.renderOrder = 8;
		this.beam.frustumCulled = false;
		this.beamUnit = put( 'beam', unit( this.beam ) );
		this.beam.position.x = X( 1.2 );
		this.glowMaterial = new ShaderMaterial( {
			uniforms: { size: { value: 13 }, color: { value: new Color( C.lit ) }, strength: { value: 0 } },
			vertexShader: glowVertex, fragmentShader: glowFragment, transparent: true, premultipliedAlpha: true, depthWrite: false
		} );
		this.glow = new Mesh( new PlaneGeometry( 2, 2 ), this.glowMaterial );
		this.glow.renderOrder = 3;
		this.glow.frustumCulled = false;
		this.glow.position.set( X( T.filament ), 0, 0 );
		put( 'glow', this.glow );
		/** Length of the drawn beam, mm, from the face. */
		this.beamLength = reach;
		/** Half the angle of the beam for the present focus, radians. */
		this.beamAngle = beamSpread( 0 );

		/** Middle of the assembled torch, and half its length, for framing a camera. */
		this.centre = new Vector3();
		this.extent = MID;

		// --- the order the parts come apart in, with names and materials for labels
		this.units = this._layout();
		/** Points along the path of the current, in the direction of conventional current, through the real parts. */
		this.path = PATH.map( ( [ , d, y ] ) => new Vector3( X( d ), y, 0 ) );
		/** Where along `path` each part begins: [ name, index ]. */
		this.stops = [];
		PATH.forEach( ( [ name ], i ) => {

			if ( name ) this.stops.push( { name, index: i } );

		} );
		this._discPoints = PATH.map( ( p, i ) => p[ 3 ] ? i : - 1 ).filter( ( i ) => i >= 0 );
		this._explode = 0;
		this._press = 0;
		this._focus = 0;
		this._level = 0;
		this._lit = new Color();
		this._pose();

	}

	/**
	 * Shows or hides groups of parts by name: head (face cap, lens, seal, reflector and head), lamp, holder, contact (the
	 * plunger and spring behind the lamp), housing (with the strips), switch, barrel, cells, tail (spring and cap), spare,
	 * beam and glow.
	 *
	 * @param {Object<string, boolean>} flags
	 * @return {TorchModel}
	 */
	show( flags ) {

		for ( const key of Object.keys( flags ) ) for ( const obj of this.groups[ key ] ) obj.visible = flags[ key ];
		return this;

	}

	/**
	 * Takes the torch apart along its axis: the switch first comes up out of the barrel, then everything else slides off the
	 * ends in the order it was put together, the head end forwards and the cells and tail backwards, while the barrel stays.
	 *
	 * @param {number} t - 0 assembled, 1 apart.
	 * @return {TorchModel}
	 */
	explode( t ) {

		this._explode = t;
		this._pose();
		return this;

	}

	/**
	 * Presses the switch button: the plunger, the indexing member and the disc go down until the disc lies across both strips.
	 *
	 * @param {number} t - 0 released, 1 pressed home.
	 * @return {TorchModel}
	 */
	press( t ) {

		this._press = t;
		this._pose();
		return this;

	}

	/**
	 * Turns the head from spot to flood: the head, reflector, lens and face cap move forward together while the lamp stays,
	 * so the filament falls behind the reflector's focus and the beam widens. Sets `beamAngle`.
	 *
	 * @param {number} t - 0 spot, 1 flood.
	 * @return {TorchModel}
	 */
	focus( t ) {

		this._focus = t;
		this.beamAngle = beamSpread( t * T.travel );
		if ( this._level !== undefined ) this._shine();
		this._pose();
		return this;

	}

	/**
	 * Lights the lamp: the filament and the reflector glow and the beam shows, fainter the wider it spreads.
	 *
	 * @param {number} level - 0 off to 1 full.
	 * @return {TorchModel}
	 */
	light( level ) {

		this._level = level;
		this._shine();
		return this;

	}

	_shine() {

		const C = this.colors, level = this._level, spot = beamSpread( 0 );
		this.glowMaterial.uniforms.strength.value = level;
		this.beamMaterial.uniforms.strength.value = 0.7 * level * Math.pow( Math.tan( spot ) / Math.tan( this.beamAngle ), 0.35 );
		this.beamMaterial.uniforms.spread.value = Math.tan( this.beamAngle );
		recolor( this.lamp.filament, this._lit.set( C.filament ).lerp( _white.set( C.lit ), Math.min( 1, level * 1.4 ) ) );
		recolor( this.reflector, this._lit.set( C.reflector ).lerp( _white.set( C.lit ), 0.6 * level ) );
		this.beam.visible = this.glow.visible = level > 0;

	}

	/**
	 * Opens the torch along its length, keeping the half on the far side of the plane z = 0, which holds the whole path of
	 * the current.
	 *
	 * @param {boolean} on
	 * @return {TorchModel}
	 */
	cut( on ) {

		this.section.enabled = on;
		return this;

	}

	/** Moves the cut with the model. Call after the root's world matrix is up to date. */
	update() {

		this.section.update();

	}

	/**
	 * The units the torch comes apart into, in order from the face to the tail, with what each is called and made of.
	 *
	 * @return {Array<{name: string, material: string, object: Object3D, anchor: Vector3}>}
	 */
	_layout() {

		const gap = 8, u = ( name, material, object, d0, d1, anchor ) => ( { name, material, object, d0, d1, shift: 0, anchor: new Vector3( ...anchor ) } );
		const front = [
			u( 'switch housing', 'plastic', this.housingUnit, 47.5, 96.4, [ X( 60 ), 17.3, 0 ] ),
			u( 'contact plunger', '', this.contactUnit, 48.25, 57, [ X( 51 ), 1.9, 0 ] ),
			u( 'lamp holder', 'aluminium', this.holderUnit, 35.25, 47.5, [ X( 41 ), 17.4, 0 ] ),
			u( 'lamp', 'flanged base', this.lamp.root, 16.5, 48.25, [ - 8, 5.4, 0 ] ),
			u( 'head', 'aluminium', this.headUnit, 4.2, T.headRear, [ X( 45 ), 27, 0 ] ),
			u( 'reflector', 'parabolic', this.reflectorUnit, 3.4, 31.75, [ X( 12 ), 22.2, 0 ] ),
			u( 'lens', 'clear plastic', this.lensUnit, 1.2, 3.4, [ X( 2.3 ), 25.8, 0 ] ),
			u( 'face cap', 'aluminium', this.frontCap, 0, T.faceCap, [ X( 11 ), T.head, 0 ] )
		];
		const rear = [
			u( 'cell', 'Energizer E95', this.cells[ 0 ].root, T.cells[ 0 ], T.cells[ 0 ] + T.cell.height, [ 30, 16.6, 0 ] ),
			u( 'cell', 'Energizer E95', this.cells[ 1 ].root, T.cells[ 1 ], T.cells[ 1 ] + T.cell.height, [ 30, 16.6, 0 ] ),
			u( 'tail spring', '', this.tailSpring, T.spring.front, T.spring.front + T.spring.free, [ 17, 12, 0 ] ),
			u( 'spare lamp', 'in foam', this.spareUnit, 219.6, 251.5, [ X( 238 ), 12.4, 0 ] ),
			u( 'tail cap', 'aluminium', this.tailUnit, 219, T.length, [ X( 240 ), R, 0 ] )
		];
		let edge = 34.5;
		for ( const p of front ) {

			p.shift = edge - gap - p.d1;
			edge = p.d0 + p.shift;

		}

		edge = T.tailSeam;
		for ( const p of rear ) {

			p.shift = edge + gap - p.d0;
			edge = p.d1 + p.shift;

		}

		// the switch rises out of its bore part by part, the lowest the least
		let y = R + 3;
		const spans = [[ 1.2, 1.7 ], [ 1.7, 6.1 ], [ 11.5, 17.2 ], [ 12.3, 15.0 ], [ 6.1, 18.2 ], [ 18.2, 21.3 ]];
		this._lift = spans.map( ( [ y0, y1 ] ) => {

			const lift = y - y0;
			y += y1 - y0 + 2.5;
			return lift;

		} );
		const sw = this.switchParts;
		const switchUnits = [
			u( 'brass disc', 'brass', sw[ 0 ], 0, 0, [ X( T.button ) + 4.8, 1.45, 0 ] ),
			u( 'indexing member', 'plastic', sw[ 1 ], 0, 0, [ X( T.button ) + 3.6, 4, 0 ] ),
			u( 'switch body', 'plastic', sw[ 2 ], 0, 0, [ X( T.button ) + 6.5, 14.5, 0 ] ),
			u( 'return spring', 'steel', sw[ 3 ], 0, 0, [ 1.3, 4.4, 0 ] ),
			u( 'plunger', 'plastic', sw[ 4 ], 0, 0, [ X( T.button ) + 3.2, 10, 0 ] ),
			u( 'button', 'rubber', sw[ 5 ], 0, 0, [ X( T.button ) + 6.5, 1.6, 0 ] )
		];
		/** How far the parts reach when the torch is fully apart: x0 and x1 along the axis and top, the height of the switch's parts. */
		this.apart = { x0: X( front[ front.length - 1 ].d0 + front[ front.length - 1 ].shift ), x1: X( rear[ rear.length - 1 ].d1 + rear[ rear.length - 1 ].shift ), top: y - 2.5 };
		const barrel = u( 'barrel', 'aluminium', this.barrelUnit, 34.5, T.tailSeam, [ X( 150 ), R, 0 ] );
		return [ ...front.reverse(), ...switchUnits, barrel, ...rear ];

	}

	_pose() {

		const e = this._explode, lift = smoothstep( 0, 0.4, e ), slide = smoothstep( 0.4, 1, e );
		const head = - this._focus * T.travel;
		for ( const p of this.units ) {

			if ( p.d1 === 0 ) continue;
			const moved = p.shift * slide;
			const ahead = p.object === this.frontCap || p.object === this.lensUnit || p.object === this.reflectorUnit || p.object === this.headUnit;
			p.object.position.x = ( p.object.userData.home ?? ( p.object.userData.home = p.object.position.x ) ) + moved + ( ahead ? head : 0 );

		}

		// the tail spring stretches to its free length as it comes off the cell
		const S = T.spring;
		this.tailCoil.setLength( S.seat - S.front + ( S.free - S.seat + S.front ) * slide );

		// the switch: pressed down, or lifted out
		const down = - this._press * T.press;
		this.switchParts.forEach( ( p, i ) => {

			p.position.y = this._switchHome[ i ] + ( PRESSED[ i ] ? down : 0 ) + this._lift[ i ] * lift;

		} );
		this.button.scale.y = 1 - 0.32 * this._press * ( 1 - lift );
		this.returnSpring.scale.x = 1 - this._press * T.press / 2.7;
		for ( const i of this._discPoints ) this.path[ i ].y = PATH[ i ][ 2 ] + down + T.press;
		this.beamUnit.position.x = head;

	}

}

const _white = /*@__PURE__*/ new Color();
const PRESSED = [ true, true, false, false, true, false ]; // which of the switch's parts the button pushes down

/** A ring of round section about Y, for O-rings. */
function torus( radius, tube ) {

	const profile = [];
	for ( let k = 0; k < 16; k ++ ) {

		const a = k / 16 * TAU;
		profile.push( new Vector2( radius + tube * Math.cos( a ), tube * Math.sin( a ) ) );

	}

	profile.push( profile[ 0 ] );
	return new LatheGeometry( profile, 64 );

}

// The path of the current through the real parts, from the front cell's positive pip round to it again: [ the part that
// begins here, d, y, whether the point moves with the disc ]. The disc's points are given with the switch pressed home.
const PATH = [
	[ 'cell', 96.4, 0 ], [ 'strip', 96.2, 0 ], [ null, 84.2, 0 ],
	[ 'disc', 83.3, 0.45, 1 ], [ null, 80.7, 0.45, 1 ],
	[ 'strip', 80.0, 0 ], [ null, 57.2, 0 ],
	[ 'spring', 56.6, 0 ], [ null, 49.2, 0 ],
	[ 'plunger', 48.8, 0 ], [ null, 47.6, 0 ], [ null, 35.0, 0 ], [ null, 33.5, 1.4 ], [ null, 28.9, 1.4 ],
	[ 'filament', T.filament, 0.8 ], [ null, T.filament, - 0.8 ],
	[ null, 28.9, - 1.4 ], [ null, 33.5, - 1.4 ], [ null, 34.4, - 4.3 ],
	[ 'holder', 35.6, - 7.2 ], [ null, 39.5, - 16.0 ],
	[ 'barrel', 41.5, - 18.6 ], [ null, 219.5, - 18.6 ], [ null, 223.0, - 17.2 ],
	[ 'tail spring', 225.0, - 15.0 ], [ null, T.spring.front + 0.3, - 8.6 ], [ null, T.spring.front, - 3.5 ],
	[ 'cell', T.spring.front, 0 ], [ null, T.cells[ 1 ], 0 ], [ null, T.cells[ 0 ], 0 ]
];
