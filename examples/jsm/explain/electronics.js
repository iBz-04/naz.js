/**
 * Electronic components modelled from their package drawings, in millimetres: chips with their
 * leads, resistors and capacitors, connectors, crystals and buttons.
 *
 * Every component stands on the circuit board at z = 0 with +Z pointing away from it, and is
 * returned as one geometry per material (`plastic`, `metal`, `mark` and so on), so that a board
 * can merge what it does not need to move and colour each material once.
 *
 * @module explain/electronics
 */

import { BufferGeometry, CylinderGeometry, Float32BufferAttribute, Matrix4, Shape, ShapeUtils, Vector2, Vector3 } from 'naz.js';
import { mergeGeometries } from 'naz.js/addons/utils/BufferGeometryUtils.js';
import { circlePath, extrude, finish, polygon, revolve } from './parts.js';
import { ribbon, strokes } from './lettering.js';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

// --- construction helpers ----------------------------------------------------

/**
 * Merges geometries of one material, carrying their extra ink lines along. The outline of the
 * result skips the joints where its pieces are laid face to face.
 *
 * @param {Array<BufferGeometry>} pieces
 * @return {BufferGeometry}
 */
export function fuse( pieces ) {

	const ink = [];
	for ( const p of pieces ) if ( p.userData.ink ) for ( const v of p.userData.ink ) ink.push( v );
	const flatten = pieces.map( ( p ) => p.index ? p.toNonIndexed() : p );
	const g = flatten.length === 1 ? flatten[ 0 ] : mergeGeometries( flatten );
	g.userData.creased = true;
	g.userData.seams = true;
	if ( ink.length > 0 ) g.userData.ink = new Float32Array( ink );
	return g;

}

/**
 * Moves a geometry and the ink lines attached to it.
 *
 * @param {BufferGeometry} g
 * @param {Matrix4} matrix
 * @return {BufferGeometry} The same geometry.
 */
export function shift( g, matrix ) {

	g.applyMatrix4( matrix );
	if ( g.userData.ink ) {

		const v = new Vector3(), ink = g.userData.ink.slice();
		for ( let i = 0; i < ink.length; i += 3 ) v.fromArray( ink, i ).applyMatrix4( matrix ).toArray( ink, i );
		g.userData.ink = ink;

	}

	return g;

}

/**
 * A closed solid through a stack of outlines, each with the same number of points, listed from
 * the bottom up and running anticlockwise seen from above. Round recesses can be sunk in its top.
 *
 * @param {Array<Array<Array<number>>>} rings - Outlines of [ x, y, z ] points.
 * @param {Object} [o]
 * @param {Array<Array<number>>} [o.recesses] - [ x, y, radius, depth ] of each recess in the flat top.
 * @param {number} [o.crease=30] - Degrees.
 * @return {BufferGeometry}
 */
export function loft( rings, { recesses = [], crease = 30 } = {} ) {

	const pos = [], n = rings[ 0 ].length;
	for ( let k = 0; k + 1 < rings.length; k ++ ) {

		const a = rings[ k ], b = rings[ k + 1 ];
		for ( let i = 0; i < n; i ++ ) {

			const j = ( i + 1 ) % n;
			pos.push( ...a[ i ], ...a[ j ], ...b[ j ], ...a[ i ], ...b[ j ], ...b[ i ] );

		}

	}

	const cap = ( ring, up, holes = [] ) => {

		const contour = ring.map( ( p ) => new Vector2( p[ 0 ], p[ 1 ] ) ), z = ring[ 0 ][ 2 ], all = contour.concat( ...holes );
		for ( const [ a, b, c ] of ShapeUtils.triangulateShape( contour, holes ) ) {

			for ( const i of up ? [ a, b, c ] : [ a, c, b ] ) pos.push( all[ i ].x, all[ i ].y, z );

		}

	};

	const top = rings[ rings.length - 1 ], z = top[ 0 ][ 2 ], holes = [];
	for ( const [ x, y, r, depth ] of recesses ) {

		const m = 28, hole = [];
		for ( let i = 0; i < m; i ++ ) hole.push( new Vector2( x + r * Math.cos( i / m * TAU ), y - r * Math.sin( i / m * TAU ) ) );
		holes.push( hole );
		for ( let i = 0; i < m; i ++ ) {

			const a = hole[ i ], b = hole[ ( i + 1 ) % m ];
			pos.push( a.x, a.y, z, b.x, b.y, z - depth, b.x, b.y, z, a.x, a.y, z, a.x, a.y, z - depth, b.x, b.y, z - depth );
			pos.push( x, y, z - depth, b.x, b.y, z - depth, a.x, a.y, z - depth );

		}

	}

	cap( rings[ 0 ], false );
	cap( top, true, holes );
	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	return finish( g, crease );

}

/**
 * Outline of a rectangle with cut or rounded corners, anticlockwise from its lower right side.
 *
 * @param {number} w
 * @param {number} h
 * @param {number} z
 * @param {number} [corner=0]
 * @param {number} [steps=1] - 1 cuts the corners straight, more rounds them.
 * @return {Array<Array<number>>}
 */
export function rectangle( w, h, z, corner = 0, steps = 1 ) {

	const out = [], x = w / 2, y = h / 2;
	if ( corner <= 0 ) return [[ x, - y, z ], [ x, y, z ], [ - x, y, z ], [ - x, - y, z ]];
	for ( const [ sx, sy, a0 ] of [[ 1, - 1, - 90 ], [ 1, 1, 0 ], [ - 1, 1, 90 ], [ - 1, - 1, 180 ]] ) {

		for ( let i = 0; i <= steps; i ++ ) {

			const a = ( a0 + 90 * i / steps ) * DEG;
			out.push( [ sx * ( x - corner ) + corner * Math.cos( a ), sy * ( y - corner ) + corner * Math.sin( a ), z ] );

		}

	}

	return out;

}

/**
 * A block from z0 to z1 with bevelled top and bottom rims.
 *
 * @param {number} w
 * @param {number} h
 * @param {number} z0
 * @param {number} z1
 * @param {Object} [o]
 * @param {number} [o.bevel=0]
 * @param {number} [o.corner=0]
 * @param {number} [o.steps=1]
 * @param {number} [o.x=0]
 * @param {number} [o.y=0]
 * @param {Array<Array<number>>} [o.recesses]
 * @return {BufferGeometry}
 */
export function block( w, h, z0, z1, { bevel = 0, corner = 0, steps = 1, x = 0, y = 0, recesses } = {} ) {

	const inner = Math.max( 0, corner - bevel * 0.4 ), ring = ( inset, z, c ) => rectangle( w - 2 * inset, h - 2 * inset, z, corner > 0 ? Math.max( 0.01, c ) : 0, steps );
	const rings = bevel > 0 ? [ ring( bevel, z0, inner ), ring( 0, z0 + bevel, corner ), ring( 0, z1 - bevel, corner ), ring( bevel, z1, inner ) ] : [ ring( 0, z0, corner ), ring( 0, z1, corner ) ];
	return loft( rings, { recesses } ).translate( x, y, 0 );

}

/** Extrudes a profile drawn in the YZ plane along X, centred on x. */
function along( points, width, x = 0 ) {

	// the shape's own axes become y and z
	return extrude( polygon( points ), width, {} ).applyMatrix4( new Matrix4().set( 0, 0, 1, x, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1 ) );

}

/** Points of a strip of sheet metal of thickness t along a centre line with rounded bends. */
function strip( path, t ) {

	const left = [], right = [], n = path.length;
	for ( let i = 0; i < n; i ++ ) {

		const a = path[ Math.max( 0, i - 1 ) ], b = path[ i ], c = path[ Math.min( n - 1, i + 1 ) ];
		let ux = b[ 0 ] - a[ 0 ], uy = b[ 1 ] - a[ 1 ], vx = c[ 0 ] - b[ 0 ], vy = c[ 1 ] - b[ 1 ];
		const lu = Math.hypot( ux, uy ) || 1, lv = Math.hypot( vx, vy ) || 1;
		if ( i === 0 ) {

			ux = vx / lv;
			uy = vy / lv;

		} else {

			ux /= lu;
			uy /= lu;

		}

		vx = i === n - 1 ? ux : vx / lv;
		vy = i === n - 1 ? uy : vy / lv;
		const mx = ux + vx, my = uy + vy, l = Math.hypot( mx, my ), k = t / 2 / Math.max( 0.3, ( mx * ux + my * uy ) / l );
		left.push( [ b[ 0 ] - my / l * k, b[ 1 ] + mx / l * k ] );
		right.push( [ b[ 0 ] + my / l * k, b[ 1 ] - mx / l * k ] );

	}

	return right.concat( left.reverse() );

}

/** Rounds the corners of a path of [ x, y ] points with arcs of about radius r. */
function bends( path, r, n = 4 ) {

	const out = [ path[ 0 ] ];
	for ( let i = 1; i + 1 < path.length; i ++ ) {

		const [ a, b, c ] = [ path[ i - 1 ], path[ i ], path[ i + 1 ] ];
		const la = Math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] ), lc = Math.hypot( c[ 0 ] - b[ 0 ], c[ 1 ] - b[ 1 ] ), k = Math.min( r, la * 0.49, lc * 0.49 );
		const p = [ b[ 0 ] + ( a[ 0 ] - b[ 0 ] ) / la * k, b[ 1 ] + ( a[ 1 ] - b[ 1 ] ) / la * k ], q = [ b[ 0 ] + ( c[ 0 ] - b[ 0 ] ) / lc * k, b[ 1 ] + ( c[ 1 ] - b[ 1 ] ) / lc * k ];
		for ( let j = 0; j <= n; j ++ ) {

			const t = j / n, u = 1 - t;
			out.push( [ u * u * p[ 0 ] + 2 * u * t * b[ 0 ] + t * t * q[ 0 ], u * u * p[ 1 ] + 2 * u * t * b[ 1 ] + t * t * q[ 1 ] ] );

		}

	}

	out.push( path[ path.length - 1 ] );
	return out;

}

const turnZ = ( g, degrees ) => shift( g, new Matrix4().makeRotationZ( degrees * DEG ) );
const flatMark = ( lines, width, z ) => ribbon( lines, width, { z, round: 6 } );

/**
 * A gull-wing lead that leaves a body along +Y at height `exit`, bends down and lies on its pad.
 *
 * @param {Object} o
 * @param {number} o.x
 * @param {number} o.from - Where it leaves the body.
 * @param {number} o.to - Where its toe ends.
 * @param {number} o.foot - Length of the part that lies on the pad.
 * @param {number} o.width
 * @param {number} o.exit - Height at which it leaves the body.
 * @param {number} [o.thickness=0.15]
 * @return {BufferGeometry}
 */
export function gullLead( { x, from, to, foot, width, exit, thickness = 0.15 } ) {

	const t = thickness, knee = from + Math.max( t * 1.2, ( to - foot - from ) * 0.45 );
	return along( strip( bends( [[ from - 0.1, exit ], [ knee, exit ], [ to - foot + t, t / 2 ], [ to, t / 2 ]], t * 2.2 ), t ), width, x );

}

/** A wedge of solder climbing the end of a chip from its pad, for the +X end. */
function fillet( x, reach, width, height ) {

	const n = 4, p = [[ x - 0.02, 0 ], [ x + reach, 0 ]];
	for ( let i = 1; i <= n; i ++ ) {

		const t = i / n;
		p.push( [ x + reach * ( 1 - t ) ** 2, height * t * t ] );

	}

	p.push( [ x - 0.02, height ] );
	return extrude( polygon( p ), width ).applyMatrix4( new Matrix4().set( 1, 0, 0, 0, 0, 0, - 1, 0, 0, 1, 0, 0, 0, 0, 0, 1 ) );

}

const mirrorX = ( g ) => turnZ( g, 180 );

// --- moulded packages ----------------------------------------------------------

/**
 * A moulded plastic body: two halves that taper away from the plane in which the leads leave it,
 * with an optional notch at its -X end and round recesses in its top.
 *
 * @param {Object} o
 * @param {number} o.length - Along X.
 * @param {number} o.width - Along Y.
 * @param {number} o.z0 - Underside.
 * @param {number} o.z1 - Top.
 * @param {number} [o.parting] - Height of the plane of the leads; defaults to the middle.
 * @param {number} [o.draft=0.12] - How far each half tapers in, per unit of height.
 * @param {number} [o.notch=0] - Radius of the half-round notch that marks the end with pin 1.
 * @param {number} [o.corner=0]
 * @param {Array<Array<number>>} [o.recesses]
 * @return {BufferGeometry}
 */
export function mouldedBody( { length, width, z0, z1, parting = ( z0 + z1 ) / 2, draft = 0.12, notch = 0, corner = 0, recesses } ) {

	const up = ( z1 - parting ) * draft, down = ( parting - z0 ) * draft;
	if ( notch === 0 ) {

		const ring = ( inset, z ) => rectangle( length - 2 * inset, width - 2 * inset, z, corner );
		return loft( [ ring( down, z0 ), ring( 0, parting ), ring( up, z1 ) ], { recesses } );

	}

	const ring = ( inset, z ) => {

		const out = rectangle( length - 2 * inset, width - 2 * inset, z ), m = 12, r = notch - inset * 0.3, x = - length / 2 + inset;
		// the notch opens in the left side, between the third corner and the fourth
		const bite = [];
		for ( let i = 0; i <= m; i ++ ) {

			const a = Math.PI / 2 - i / m * Math.PI;
			bite.push( [ x + r * Math.cos( a ), r * Math.sin( a ), z ] );

		}

		return [ out[ 0 ], out[ 1 ], out[ 2 ], ...bite, out[ 3 ] ];

	};

	const floor = z1 - ( z1 - parting ) * 0.82, f = ( floor - parting ) * draft, plain = ( inset, z ) => rectangle( length - 2 * inset, width - 2 * inset, z );
	return fuse( [ loft( [ plain( down, z0 ), plain( 0, parting ), plain( f, floor ) ] ), loft( [ ring( f, floor ), ring( up, z1 ) ], { recesses } ) ] );

}

/**
 * One lead of a dual in-line package on the +Y side: a wide shoulder that leaves the body, bends
 * down and narrows to the pin that goes through the board.
 *
 * @param {Object} o
 * @param {number} o.x
 * @param {number} o.from - Where it leaves the body.
 * @param {number} o.row - Distance of the row from the middle of the package.
 * @param {number} o.exit - Height at which it leaves the body.
 * @param {number} o.seat - Height at which the wide part ends.
 * @param {number} o.tip
 * @param {number} [o.upper=1.27] - Width of the shoulder.
 * @param {number} [o.lower=0.46] - Width of the pin.
 * @param {number} [o.thickness=0.254]
 * @param {number} [o.side=0] - Cuts the shoulder away on one side: -1 or 1 for the leads at the ends.
 * @return {BufferGeometry}
 */
export function dipLead( { x, from, row, exit, seat, tip, upper = 1.27, lower = 0.46, thickness = 0.254, side = 0 } ) {

	const t = thickness, r = 0.5, b = lower / 2, l = side < 0 ? - b : - upper / 2, R = side > 0 ? b : upper / 2, low = exit - r;
	const arm = along( strip( bends( [[ from - 0.1, exit ], [ row, exit ], [ row, low ]], r, 6 ), t ), R - l, x + ( l + R ) / 2 );
	const s = polygon( [[ l, low ], [ l, seat + 0.35 ], [ Math.max( l, - b - 0.12 ), seat ], [ - b, seat - 0.12 ], [ - b, tip + 0.4 ], [ - b * 0.45, tip ], [ b * 0.45, tip ], [ b, tip + 0.4 ], [ b, seat - 0.12 ], [ Math.min( R, b + 0.12 ), seat ], [ R, seat + 0.35 ], [ R, low ]] );
	const blade = extrude( s, t ).applyMatrix4( new Matrix4().set( 1, 0, 0, x, 0, 0, - 1, row, 0, 1, 0, 0, 0, 0, 0, 1 ) );
	return fuse( [ arm, blade ] );

}

/**
 * A dual in-line package with its length along X, pin 1 at the -X, -Y corner.
 *
 * @param {Object} [o]
 * @param {number} [o.pins=28]
 * @param {number} [o.length=34.67]
 * @param {number} [o.width=7.24]
 * @param {number} [o.height=3.43] - Thickness of the plastic.
 * @param {number} [o.row=3.81] - Half the distance between the rows.
 * @param {number} [o.base=0.5] - Height of the underside.
 * @param {number} [o.tip=-3.3] - Where the pins end.
 * @param {Array<string>} [o.text] - Lines engraved on top.
 * @return {{plastic: BufferGeometry, metal: BufferGeometry, engraving: BufferGeometry}}
 */
export function dip( { pins = 28, length = 34.67, width = 7.24, height = 3.43, row = 3.81, base = 0.5, tip = - 3.3, text = [] } = {} ) {

	const n = pins / 2, top = base + height, exit = base + height * 0.46, leads = [];
	const body = mouldedBody( { length, width, z0: base, z1: top, parting: exit, draft: 0.16, notch: 0.95, recesses: pins >= 20 ? [[ - length / 2 + 4.6, 0, 1.15, 0.12 ], [ length / 2 - 4.6, 0, 1.15, 0.12 ], [ - length / 2 + 1.75, - width / 2 + 1.7, 0.5, 0.15 ]] : [[ - length / 2 + 1.3, - width / 2 + 1.5, 0.45, 0.12 ]] } );
	for ( let i = 0; i < n; i ++ ) {

		const x = ( i - ( n - 1 ) / 2 ) * 2.54, side = i === 0 ? - 1 : i === n - 1 ? 1 : 0;
		leads.push( dipLead( { x, from: width / 2, row, exit, seat: base - 0.5, tip, side, upper: 1.5 } ), mirrorX( dipLead( { x: - x, from: width / 2, row, exit, seat: base - 0.5, tip, side: - side, upper: 1.5 } ) ) );

	}

	const lines = [];
	text.forEach( ( t, i ) => lines.push( ...strokes( t, { y: ( ( text.length - 1 ) / 2 - i ) * 1.75, size: 1.1, spacing: 1.6 } ) ) );
	return { plastic: body, metal: fuse( leads ), engraving: flatMark( lines, 0.12, top + 0.01 ) };

}

/**
 * The socket a dual in-line chip is pressed into: an open frame with two rows of spring contacts.
 *
 * @param {Object} [o]
 * @param {number} [o.pins=28]
 * @param {number} [o.row=3.81]
 * @param {number} [o.height=4.2]
 * @return {{plastic: BufferGeometry, metal: BufferGeometry, hole: BufferGeometry}}
 */
export function dipSocket( { pins = 28, row = 3.81, height = 4.2 } = {} ) {

	const n = pins / 2, L = n * 2.54, rail = 2.6, pieces = [], metal = [], slots = [];
	for ( const s of [ - 1, 1 ] ) pieces.push( block( L, rail, 0.5, height, { bevel: 0.15, y: s * row } ) );
	for ( const x of [ - L / 2 + 0.9, - L / 6, L / 6, L / 2 - 0.9 ] ) pieces.push( block( 1.8, 2 * row - rail, 0.5, height - 0.7, { x } ) );
	for ( let i = 0; i < n; i ++ ) {

		const x = ( i - ( n - 1 ) / 2 ) * 2.54;
		for ( const s of [ - 1, 1 ] ) {

			slots.push( [ x - 0.62, s * row, x + 0.62, s * row ] );
			metal.push( block( 0.42, 0.2, - 2.9, 0.6, { x, y: s * row } ) );

		}

	}

	return { plastic: fuse( pieces ), metal: fuse( metal ), hole: ribbon( slots, 0.75, { z: height + 0.01, round: 4 } ) };

}

/**
 * A small chip with gull-wing leads, such as an SO-8, a SOT-23 or a quad flat pack.
 *
 * @param {Object} o
 * @param {number} o.width - Body along X.
 * @param {number} o.depth - Body along Y.
 * @param {number} o.height - Top of the body.
 * @param {Array<Array<number>>} o.leads - [ side, x, width ] of each lead; side 0 is +Y, then every 90 degrees anticlockwise.
 * @param {number} o.span - Toe to toe across the leads on the Y sides.
 * @param {number} [o.spanX] - The same across the X sides.
 * @param {number} [o.foot=0.5]
 * @param {number} [o.thickness=0.15]
 * @param {number} [o.dot=0] - Radius of the pin 1 recess.
 * @param {Array<number>} [o.dotAt] - Where it is.
 * @param {Array<string>} [o.text]
 * @param {number} [o.size=0.6]
 * @param {number} [o.turn=0] - Turns the text.
 * @param {number} [o.corner=0]
 * @return {{plastic: BufferGeometry, metal: BufferGeometry, engraving: (BufferGeometry|undefined)}}
 */
export function flatPack( { width, depth, height, leads, span, spanX = span, foot = 0.5, thickness = 0.15, dot = 0, dotAt = [ 0, 0 ], text = [], size = 0.6, turn = 0, corner = 0 } ) {

	const base = 0.1, exit = base + ( height - base ) * 0.5, metal = [];
	for ( const [ side, x, w ] of leads ) {

		const y = ( side % 2 === 0 ? depth : width ) / 2, reach = ( side % 2 === 0 ? span : spanX ) / 2;
		metal.push( turnZ( gullLead( { x: side % 2 === 0 ? ( side === 0 ? x : - x ) : ( side === 1 ? x : - x ), from: y, to: reach, foot, width: w, exit, thickness } ), side * 90 ) );

	}

	const out = {
		plastic: mouldedBody( { length: width, width: depth, z0: base, z1: height, parting: exit, draft: 0.2, corner, recesses: dot > 0 ? [[ dotAt[ 0 ], dotAt[ 1 ], dot, 0.06 ]] : [] } ),
		metal: fuse( metal )
	};
	const lines = [], c = Math.cos( turn * DEG ), s = Math.sin( turn * DEG );
	text.forEach( ( t, i ) => {

		const v = ( ( text.length - 1 ) / 2 - i ) * size * 1.6;
		lines.push( ...strokes( t, { x: - v * s, y: v * c, size, angle: turn } ) );

	} );
	if ( lines.length > 0 ) out.engraving = flatMark( lines, size * 0.11, height + 0.008 );
	return out;

}

/**
 * Lead list for a quad flat pack or a leadless one: `count` leads at `pitch` on each side.
 *
 * @param {number} count - Leads on one side.
 * @param {number} pitch
 * @param {number} width
 * @param {Array<number>} [sides=[0, 1, 2, 3]]
 * @return {Array<Array<number>>}
 */
export function leadRow( count, pitch, width, sides = [ 0, 1, 2, 3 ] ) {

	const out = [];
	for ( const side of sides ) for ( let i = 0; i < count; i ++ ) out.push( [ side, ( i - ( count - 1 ) / 2 ) * pitch, width ] );
	return out;

}

/**
 * A leadless square chip: a flat moulded slab whose contacts show as small pads at its foot.
 *
 * @param {Object} o
 * @param {number} o.size
 * @param {number} [o.height=0.85]
 * @param {number} o.count - Contacts on one side.
 * @param {number} o.pitch
 * @param {number} [o.contact=0.23] - Width of a contact.
 * @param {Array<string>} [o.text]
 * @param {number} [o.letters=0.6] - Height of the text.
 * @param {number} [o.turn=0]
 * @param {Array<number>} [o.dotAt] - Where the pin 1 dot is; the corner on the upper left unless given.
 * @return {{plastic: BufferGeometry, metal: BufferGeometry, engraving: BufferGeometry}}
 */
export function flatNoLead( { size, height = 0.85, count, pitch, contact = 0.23, text = [], letters = 0.6, turn = 0, dotAt = [ - size * 0.39, size * 0.39 ] } ) {

	const metal = [];
	for ( const [ side, x, w ] of leadRow( count, pitch, contact ) ) metal.push( turnZ( block( w, 0.34, 0, 0.2, { x, y: size / 2 - 0.1 } ), side * 90 ) );
	const lines = [], c = Math.cos( turn * DEG ), s = Math.sin( turn * DEG );
	text.forEach( ( t, i ) => {

		const v = ( ( text.length - 1 ) / 2 - i ) * letters * 1.6;
		lines.push( ...strokes( t, { x: - v * s, y: v * c, size: letters, angle: turn } ) );

	} );
	return { plastic: block( size, size, 0.02, height, { recesses: [[ dotAt[ 0 ], dotAt[ 1 ], size * 0.045, 0.06 ]] } ), metal: fuse( metal ), engraving: flatMark( lines, letters * 0.11, height + 0.008 ) };

}

// --- two-ended chips -------------------------------------------------------------

/**
 * A chip resistor along X: a ceramic slab with a black film on top and tinned ends in their solder.
 *
 * @param {Object} [o]
 * @param {number} [o.length=1.6]
 * @param {number} [o.width=0.8]
 * @param {number} [o.height=0.45]
 * @param {string} [o.text]
 * @return {{ceramic: BufferGeometry, film: BufferGeometry, metal: BufferGeometry, mark: (BufferGeometry|undefined)}}
 */
export function chipResistor( { length = 1.6, width = 0.8, height = 0.45, text } = {} ) {

	const end = length * 0.19, cap = block( end, width, 0, height, { bevel: 0.03, x: length / 2 - end / 2 } ), out = {
		ceramic: block( length - end, width * 0.97, 0.03, height * 0.93 ),
		film: block( length - 2 * end, width * 0.9, height * 0.9, height ),
		metal: fuse( [ cap, mirrorX( cap.clone() ), fillet( length / 2, 0.28, width * 0.9, height * 0.75 ), mirrorX( fillet( length / 2, 0.28, width * 0.9, height * 0.75 ) ) ] )
	};
	if ( text ) out.mark = flatMark( strokes( text, { size: width * 0.5, stretch: 0.8 } ), width * 0.06, height + 0.01 );
	return out;

}

/**
 * A ceramic chip capacitor along X: a fired block with tinned ends.
 *
 * @param {Object} [o]
 * @param {number} [o.length=1.6]
 * @param {number} [o.width=0.8]
 * @param {number} [o.height=0.8]
 * @param {string} [o.body='dielectric'] - Material of the middle.
 * @return {Object<string, BufferGeometry>}
 */
export function chipCapacitor( { length = 1.6, width = 0.8, height = 0.8, body = 'dielectric' } = {} ) {

	const end = length * 0.22, bevel = Math.min( 0.06, height * 0.08 ), cap = block( end, width, 0, height, { bevel, x: length / 2 - end / 2 } );
	return {
		[ body ]: block( length - end, width * 0.95, 0.03, height * 0.96, { bevel: bevel * 0.5 } ),
		metal: fuse( [ cap, mirrorX( cap.clone() ), fillet( length / 2, 0.3, width * 0.9, height * 0.6 ), mirrorX( fillet( length / 2, 0.3, width * 0.9, height * 0.6 ) ) ] )
	};

}

/**
 * Four resistors in one slab, its eight contacts along the Y sides.
 *
 * @param {Object} [o]
 * @param {string} [o.text]
 * @return {{ceramic: BufferGeometry, film: BufferGeometry, metal: BufferGeometry, mark: BufferGeometry}}
 */
export function resistorArray( { text = '102' } = {} ) {

	const metal = [];
	for ( const x of [ - 1.2, - 0.4, 0.4, 1.2 ] ) for ( const s of [ - 1, 1 ] ) metal.push( block( 0.42, 0.34, 0, 0.5, { x, y: s * 0.66 } ) );
	return {
		ceramic: block( 3.2, 1.5, 0.03, 0.46 ),
		film: block( 3.0, 1.06, 0.44, 0.5 ),
		metal: fuse( metal ),
		mark: flatMark( strokes( text, { size: 0.62 } ), 0.08, 0.51 )
	};

}

/**
 * A light-emitting diode in a chip package along Y, its cathode at +Y: a white base with two
 * tinned ends and a clear lens over the crystal.
 *
 * @param {Object} [o]
 * @param {number} [o.length=2]
 * @param {number} [o.width=1.25]
 * @param {number} [o.height=0.8]
 * @return {{ceramic: BufferGeometry, metal: BufferGeometry, lens: BufferGeometry, cathode: BufferGeometry}}
 */
export function chipLed( { length = 2, width = 1.25, height = 0.8 } = {} ) {

	const k = length / 2, end = block( width, length * 0.17, 0, 0.32, { y: k - length * 0.085 } );
	const wide = rectangle( width, length * 0.62, 0.3, 0.1, 3 ), narrow = rectangle( width * 0.8, length * 0.5, height, 0.12, 3 );
	const turned = ( g ) => turnZ( g, 90 );
	return {
		ceramic: block( width, length * 0.7, 0.02, 0.3 ),
		metal: fuse( [ end, mirrorX( end.clone() ), turned( fillet( k, 0.35, width * 0.9, 0.28 ) ), turnZ( fillet( k, 0.35, width * 0.9, 0.28 ), - 90 ) ] ),
		lens: loft( [ wide, wide.map( ( [ x, y ] ) => [ x, y, 0.42 ] ), narrow ] ),
		cathode: block( width, 0.13, 0.3, 0.34, { y: length * 0.33 } )
	};

}

/**
 * A diode in a moulded block along X with its leads folded under it, a band marking the cathode at -X.
 *
 * @param {Object} [o]
 * @param {number} [o.length=4.3]
 * @param {number} [o.width=3.6]
 * @param {number} [o.height=2.3]
 * @param {number} [o.lead=2]
 * @param {string} [o.text]
 * @return {{plastic: BufferGeometry, metal: BufferGeometry, engraving: BufferGeometry}}
 */
export function blockDiode( { length = 4.3, width = 3.6, height = 2.3, lead = 2, text = 'M7' } = {} ) {

	const x = length / 2, t = 0.2, exit = height * 0.52;
	const leg = along( strip( bends( [[ x - 0.2, exit ], [ x + 0.42, exit ], [ x + 0.42, t / 2 ], [ x - 0.7, t / 2 ]], 0.3 ), t ), lead );
	const right = turnZ( leg, - 90 );
	return {
		plastic: mouldedBody( { length, width, z0: 0.15, z1: height, parting: exit, draft: 0.14 } ),
		metal: fuse( [ right, mirrorX( right.clone() ) ] ),
		engraving: fuse( [ flatMark( strokes( text, { x: 0.35, size: width * 0.28 } ), width * 0.045, height + 0.01 ), ribbon( [[ - x + 0.72, - width * 0.36, - x + 0.72, width * 0.36 ]], 0.42, { z: height + 0.01, round: 4 } ) ] )
	};

}

/**
 * A resettable fuse along X: a flat polymer slab with gilded ends notched at their middles.
 *
 * @param {Object} [o]
 * @param {number} [o.length=4.5]
 * @param {number} [o.width=3.2]
 * @param {number} [o.height=0.75]
 * @param {string} [o.text]
 * @return {{film: BufferGeometry, gold: BufferGeometry, metal: BufferGeometry, gilt: BufferGeometry}}
 */
export function chipFuse( { length = 4.5, width = 3.2, height = 0.75, text = '508F' } = {} ) {

	const x = length / 2, w = width / 2, r = 0.5, end = new Shape();
	end.moveTo( x - 1.25, - w );
	end.lineTo( x, - w );
	end.lineTo( x, - r );
	end.absarc( x, 0, r, - Math.PI / 2, Math.PI / 2, true );
	end.lineTo( x, w );
	end.lineTo( x - 1.25, w );
	end.closePath();
	const gold = extrude( end, height, { curveSegments: 8 } ).translate( 0, 0, height / 2 );
	return {
		film: block( length - 2.5, width * 0.985, 0.04, height * 0.97 ),
		gold: fuse( [ gold, mirrorX( gold.clone() ) ] ),
		metal: fuse( [ fillet( x, 0.35, width * 0.96, height * 0.5 ), mirrorX( fillet( x, 0.35, width * 0.96, height * 0.5 ) ) ] ),
		gilt: flatMark( strokes( text, { size: 0.78, angle: 90 } ), 0.12, height + 0.01 )
	};

}

// --- power and timing --------------------------------------------------------------

/**
 * An aluminium electrolytic capacitor on its moulded base, its negative side at -X.
 *
 * @param {Object} [o]
 * @param {number} [o.diameter=6.3]
 * @param {number} [o.height=5.8]
 * @param {Array<string>} [o.text]
 * @return {{plastic: BufferGeometry, aluminium: BufferGeometry, metal: BufferGeometry, ink: BufferGeometry}}
 */
export function canCapacitor( { diameter = 6.3, height = 5.8, text = [ '47', '25V', 'VT' ] } = {} ) {

	const r = diameter / 2, b = diameter + 0.3, c = 1.3, z = 0.85;
	const foot = ( y0, zz ) => [[ b / 2 - c, - b / 2 + y0, zz ], [ b / 2 - y0, - b / 2 + c, zz ], [ b / 2 - y0, b / 2 - c, zz ], [ b / 2 - c, b / 2 - y0, zz ], [ - b / 2 + y0, b / 2 - y0, zz ], [ - b / 2 + y0, - b / 2 + y0, zz ]];
	const can = revolve( [[ 0, z - 0.2 ], [ r - 0.15, z - 0.2 ], [ r, z ], [ r, z + 0.5 ], [ r - 0.28, z + 0.75 ], [ r - 0.28, z + 0.95 ], [ r, z + 1.2 ], [ r, height - 0.35 ], [ r - 0.1, height - 0.1 ], [ r - 0.35, height ], [ 0, height ]], 64 ).rotateX( Math.PI / 2 );
	const bite = [], cut = - r * 0.28, rim = r - 0.36, a0 = Math.acos( cut / rim );
	const segment = new Shape();
	segment.absarc( 0, 0, rim, a0, TAU - a0, false );
	segment.closePath();
	bite.push( extrude( segment, 0.02, { curveSegments: 30 } ).translate( 0, 0, height + 0.01 ) );
	const lead = block( 1.5, 0.65, 0, 0.2, { x: b / 2 + 0.25 } ), lines = [];
	text.forEach( ( t, i ) => lines.push( ...strokes( t, { x: 1.95 - i * 0.02, y: 0, size: 1.15, angle: 0 } ).map( ( l ) => l.map( ( v, k ) => k % 2 === 1 ? v + ( 1 - i ) * 1.5 : v - 0.95 ) ) ) );
	return {
		plastic: loft( [ foot( 0, 0.05 ), foot( 0, z - 0.1 ), foot( 0.12, z ) ] ),
		aluminium: can,
		metal: fuse( [ lead, mirrorX( lead.clone() ) ] ),
		ink: fuse( [ ...bite, flatMark( lines, 0.16, height + 0.02 ) ] )
	};

}

/**
 * A quartz crystal in a low welded can, with its length along X.
 *
 * @param {Object} [o]
 * @param {number} [o.length=11.05]
 * @param {number} [o.width=4.65]
 * @param {number} [o.height=3.6]
 * @param {number} [o.pitch=4.88] - Distance between its two wires.
 * @param {string} [o.text]
 * @param {number} [o.turn=0] - Turns the text, in degrees.
 * @return {{steel: BufferGeometry, metal: BufferGeometry, engraving: BufferGeometry}}
 */
export function crystalCan( { length = 11.05, width = 4.65, height = 3.6, pitch = 4.88, text = '16.000', turn = 0 } = {} ) {

	const ring = ( inset, z ) => rectangle( length - 2 * inset, width - 2 * inset, z, width / 2 - inset - 0.01, 14 );
	const wire = block( 0.43, 0.43, - 3, 0.3, { x: pitch / 2, corner: 0.2, steps: 3 } );
	return {
		steel: loft( [ ring( 0.1, 0.2 ), ring( 0, 0.3 ), ring( 0, 0.6 ), ring( 0.1, 0.7 ), ring( 0.48, 0.74 ), ring( 0.52, 0.85 ), ring( 0.52, height - 0.45 ), ring( 0.62, height - 0.15 ), ring( 0.85, height ) ], { crease: 35 } ),
		metal: fuse( [ wire, mirrorX( wire.clone() ) ] ),
		engraving: flatMark( strokes( text, { size: 1.25, angle: turn } ), 0.1, height + 0.01 )
	};

}

/**
 * A ceramic resonator along X: a low block under a silver lid, with three contacts.
 *
 * @return {{ceramic: BufferGeometry, steel: BufferGeometry, metal: BufferGeometry}}
 */
export function resonator() {

	const metal = [];
	for ( const x of [ - 1.2, 0, 1.2 ] ) for ( const s of [ - 1, 1 ] ) metal.push( block( 0.42, 0.12, 0, 0.5, { x, y: s * 0.66 } ), block( 0.5, 0.35, 0, 0.1, { x, y: s * 0.82 } ) );
	return { ceramic: block( 3.2, 1.3, 0.03, 0.55 ), steel: block( 3.0, 1.1, 0.55, 1, { bevel: 0.08, corner: 0.2, steps: 3 } ), metal: fuse( metal ) };

}

// --- buttons and connectors ----------------------------------------------------------

/**
 * A push button in a square metal-topped case, its contacts along the X sides.
 *
 * @param {Object} [o]
 * @param {number} [o.size=6.2] - Side of the case.
 * @param {number} [o.height=3.4] - Top of the case.
 * @param {number} [o.travel=1.5] - How far the plunger stands above the case.
 * @param {number} [o.plunger=1.75] - Its radius.
 * @param {Array<Array<number>>} [o.contacts] - [ side, y ] of each contact.
 * @return {{plastic: BufferGeometry, steel: BufferGeometry, metal: BufferGeometry, plunger: BufferGeometry}}
 */
export function pushButton( { size = 6.2, height = 3.4, travel = 1.5, plunger = 1.75, contacts = [[ - 1, 2.25 ], [ 1, 2.25 ], [ - 1, - 2.25 ], [ 1, - 2.25 ], [ - 1, 0 ]] } = {} ) {

	const lid = new Shape(), h = size / 2, lip = 0.3;
	lid.moveTo( - h, - h );
	lid.lineTo( h, - h );
	lid.lineTo( h, h );
	lid.lineTo( - h, h );
	lid.closePath();
	lid.holes.push( circlePath( 0, 0, plunger + 0.2 ) );
	const pieces = [ extrude( lid, lip, { chamfer: 0.06 } ).translate( 0, 0, height - lip / 2 ) ], metal = [];
	// the lid's four corners are folded down and clipped to the case
	for ( const a of [ 0, 90, 180, 270 ] ) pieces.push( turnZ( block( 2.2, 0.2, height * 0.35, height - lip, { y: h - 0.1 } ), a ) );
	for ( const [ side, y ] of contacts ) metal.push( turnZ( gullLead( { x: side > 0 ? - y : y, from: h - 0.1, to: h + 1.7, foot: 1, width: 0.75, exit: 0.75, thickness: 0.25 } ), side > 0 ? - 90 : 90 ) );
	const r = plunger;
	return {
		plastic: block( size * 0.97, size * 0.97, 0.05, height - lip, { corner: 0.4 } ),
		steel: fuse( pieces ),
		metal: fuse( metal ),
		plunger: revolve( [[ 0, height - 0.6 ], [ r, height - 0.6 ], [ r, height + travel - 0.2 ], [ r - 0.06, height + travel - 0.06 ], [ r - 0.2, height + travel ], [ 0, height + travel ]], 40 ).rotateX( Math.PI / 2 )
	};

}

/**
 * A strip of sockets along X for jumper wires, as deep as it is tall, with a funnel at each mouth.
 *
 * @param {Object} [o]
 * @param {number} [o.count=8]
 * @param {number} [o.height=8.5]
 * @param {number} [o.pitch=2.54]
 * @param {number} [o.tail=3]
 * @return {{plastic: BufferGeometry, metal: BufferGeometry, hole: BufferGeometry}}
 */
export function socketStrip( { count = 8, height = 8.5, pitch = 2.54, tail = 3 } = {} ) {

	const L = count * pitch, w = 2.5, m = 0.78, b = 0.5, deep = 3, s = new Shape();
	s.moveTo( - L / 2, - w / 2 );
	s.lineTo( L / 2, - w / 2 );
	s.lineTo( L / 2, w / 2 );
	s.lineTo( - L / 2, w / 2 );
	s.closePath();
	const pos = [], metal = [], floor = [];
	for ( let i = 0; i < count; i ++ ) {

		const x = ( i - ( count - 1 ) / 2 ) * pitch, z = height, zf = height - 0.45, zb = height - deep;
		const outer = [[ x - m, - m ], [ x + m, - m ], [ x + m, m ], [ x - m, m ]], inner = [[ x - b, - b ], [ x + b, - b ], [ x + b, b ], [ x - b, b ]];
		s.holes.push( polygon( outer.slice().reverse() ) );
		for ( let k = 0; k < 4; k ++ ) {

			const [ ax, ay ] = outer[ k ], [ bx, by ] = outer[ ( k + 1 ) % 4 ], [ cx, cy ] = inner[ ( k + 1 ) % 4 ], [ dx, dy ] = inner[ k ];
			pos.push( ax, ay, z, cx, cy, zf, bx, by, z, ax, ay, z, dx, dy, zf, cx, cy, zf );
			pos.push( dx, dy, zf, cx, cy, zb, cx, cy, zf, dx, dy, zf, dx, dy, zb, cx, cy, zb );

		}

		floor.push( [ x - b / 2, 0, x + b / 2, 0 ] );
		metal.push( block( 0.6, 0.18, zb, zf - 0.5, { x, y: b - 0.1 } ), block( 0.6, 0.18, zb, zf - 0.5, { x, y: 0.1 - b } ), block( 0.6, 0.3, - tail, 0.2, { x } ) );

	}

	const walls = new BufferGeometry();
	walls.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	return {
		plastic: fuse( [ extrude( s, deep ).translate( 0, 0, height - deep / 2 ), block( L, w, 0.1, height - deep ), finish( walls ) ] ),
		metal: fuse( metal ),
		hole: ribbon( floor, 1, { z: height - deep + 0.01, round: 4 } )
	};

}

/**
 * A block of header pins, `columns` along X and `rows` along Y: a moulded base nicked between
 * the pins, and square pins with pointed ends.
 *
 * @param {Object} [o]
 * @param {number} [o.columns=3]
 * @param {number} [o.rows=2]
 * @param {number} [o.pitch=2.54]
 * @param {number} [o.base=2.5] - Height of the moulding.
 * @param {number} [o.top=8.5] - Where the pins end.
 * @param {number} [o.tail=3]
 * @param {string} [o.material='plastic'] - Material of the moulding.
 * @return {Object<string, BufferGeometry>}
 */
export function pinHeader( { columns = 3, rows = 2, pitch = 2.54, base = 2.5, top = 8.5, tail = 3, material = 'plastic' } = {} ) {

	const c = 0.55, p = pitch / 2, W = rows * p, outline = [], metal = [];
	for ( let i = 0; i < columns; i ++ ) {

		const x = ( i - ( columns - 1 ) / 2 ) * pitch;
		outline.push( [ x - p, - W + c ], [ x - p + c, - W ], [ x + p - c, - W ], [ x + p, - W + c ] );

	}

	const full = outline.concat( outline.map( ( [ x, y ] ) => [ - x, - y ] ) ).filter( ( q, i, all ) => i === 0 || Math.hypot( q[ 0 ] - all[ i - 1 ][ 0 ], q[ 1 ] - all[ i - 1 ][ 1 ] ) > 1e-6 );
	for ( let i = 0; i < columns; i ++ ) for ( let j = 0; j < rows; j ++ ) {

		const x = ( i - ( columns - 1 ) / 2 ) * pitch, y = ( j - ( rows - 1 ) / 2 ) * pitch, q = 0.64, n = 0.3, at = ( w, z ) => rectangle( w, w, z ).map( ( [ a, b, h ] ) => [ a + x, b + y, h ] );
		metal.push( loft( [ at( n, - tail ), at( q, - tail + 0.5 ), at( q, top - 0.5 ), at( n, top ) ] ) );

	}

	return { [ material ]: extrude( polygon( full ), base, { chamfer: 0.12 } ).translate( 0, 0, base / 2 + 0.05 ), metal: fuse( metal ) };

}

/**
 * The square USB socket that takes a printer cable, its mouth towards -Y: a folded steel shell
 * around a plastic core with a tongue that carries four contacts.
 *
 * @param {Object} [o]
 * @param {number} [o.width=12]
 * @param {number} [o.height=10.9]
 * @param {number} [o.front=-10.4] - Where the mouth is.
 * @param {number} [o.back=5.75]
 * @return {{steel: BufferGeometry, pale: BufferGeometry, gold: BufferGeometry, metal: BufferGeometry}}
 */
export function usbB( { width = 12, height = 10.9, front = - 10.4, back = 5.75 } = {} ) {

	const t = 0.35, w = width / 2, h = height, r = 0.6, depth = back - front;
	const tube = ( x, z0, z1, c, e = 0 ) => [[ x - c, z0 ], [ x, z0 + c ], [ x, z1 - c ], [ x - c, z1 ], [ - x + c, z1 ], [ - x, z1 - c ], [ - x, z0 + c ], [ - x + c, z0 ]].map( ( [ a, b ] ) => [ a + e, b ] );
	const lay = ( shape, d, y, chamfer = 0 ) => extrude( shape, d, { chamfer } ).applyMatrix4( new Matrix4().set( 1, 0, 0, 0, 0, 0, - 1, y, 0, 1, 0, 0, 0, 0, 0, 1 ) );
	const shell = polygon( tube( w, 0.1, h, r ) );
	shell.holes.push( polygon( tube( w - t, 0.1 + t, h - t, r * 0.6 ).reverse() ) );
	const split = back - depth * 0.3, rear = polygon( tube( w - 0.06, 0.16, h - 0.06, r ) );
	const steel = [ lay( shell, split - front, ( split + front ) / 2 ), lay( rear, back - split, ( back + split ) / 2, 0.15 ) ];
	// springs pressed out of the top and sides hold the plug
	for ( const x of [ - 2.6, 2.6 ] ) steel.push( block( 1.7, 5.2, h - 0.02, h + 0.1, { x, y: front + 4.8, bevel: 0.04 } ) );
	// the core fills the back, and its tongue stands in the middle of the mouth
	const core = lay( polygon( tube( w - t, 0.1 + t, h - t, 0.4 ) ), 1.5, split - 0.75 ), zm = h * 0.5;
	const tongue = lay( polygon( [[ 2.85, zm - 1.6 ], [ 2.85, zm + 1.6 ], [ - 2.85, zm + 1.6 ], [ - 2.85, zm - 1.6 ]] ), split - 1.4 - front - 2, ( split - 1.4 + front + 2 ) / 2, 0.15 );
	const gold = [], legs = [];
	for ( const x of [ - 1.25, 1.25 ] ) for ( const s of [ - 1, 1 ] ) gold.push( block( 1.1, split - front - 5, zm + s * 1.6 - 0.04, zm + s * 1.6 + 0.04, { x, y: ( split + front ) / 2 } ) );
	for ( const x of [ - 1.25, 1.25 ] ) for ( const y of [ 2.71, 4.71 ] ) legs.push( block( 0.6, 0.6, - 3, 0.3, { x, y } ) );
	for ( const s of [ - 1, 1 ] ) legs.push( block( 0.35, 1.7, - 3, 4, { x: s * ( w + 0.12 ), bevel: 0.1 } ) );
	return { steel: fuse( steel ), pale: fuse( [ core, tongue ] ), gold: fuse( gold ), metal: fuse( legs ) };

}

/**
 * The barrel socket for a mains adapter, its mouth towards +Y.
 *
 * @param {Object} [o]
 * @param {number} [o.width=9]
 * @param {number} [o.height=10.9]
 * @param {number} [o.front=7.25]
 * @param {number} [o.back=-6.4]
 * @return {{plastic: BufferGeometry, metal: BufferGeometry}}
 */
export function barrelJack( { width = 9, height = 10.9, front = 7.25, back = - 6.4 } = {} ) {

	const w = width / 2, axis = 6.4, bore = 3.15, collar = 3.4;
	const lay = ( shape, d, y, chamfer = 0 ) => extrude( shape, d, { chamfer, curveSegments: 36 } ).applyMatrix4( new Matrix4().set( 1, 0, 0, 0, 0, 0, - 1, y, 0, 1, 0, 0, 0, 0, 0, 1 ) );
	const face = polygon( [[ w, 0.1 ], [ w, height ], [ - w, height ], [ - w, 0.1 ]] );
	face.holes.push( circlePath( 0, axis, bore ) );
	// behind the collar the body is a barrel on a narrower foot
	const r = 4.1, foot = 3.9, barrel = new Shape(), a = Math.asin( ( 3.4 - axis ) / r );
	barrel.moveTo( foot, 0.1 );
	barrel.lineTo( foot, 3.4 );
	barrel.absarc( 0, axis, r, a, Math.PI - a, false );
	barrel.lineTo( - foot, 3.4 );
	barrel.lineTo( - foot, 0.1 );
	barrel.closePath();
	const hollow = new Shape();
	hollow.copy( barrel );
	hollow.holes.push( circlePath( 0, axis, bore ) );
	const y1 = front - collar, y2 = back + 1.6;
	const pin = revolve( [[ 0, y2 - 0.2 ], [ 1.02, y2 - 0.2 ], [ 1.02, front - 1.2 ], [ 0.75, front - 0.8 ], [ 0, front - 0.6 ]], 28 ).translate( 0, 0, axis );
	const tab = along( strip( bends( [[ back + 0.4, axis - 1.2 ], [ back - 0.35, axis - 1.2 ], [ back - 0.35, - 3 ]], 0.5 ), 0.35 ), 2.4, - 0.08 );
	const clip = block( 0.3, 2.4, - 3, 3.6, { x: - 5.08 + 0.35, y: - 3.35, bevel: 0.08 } ), leg = block( 2.4, 0.35, - 3, 0.4, { x: - 0.08, y: - 0.36 } );
	const rivet = revolve( [[ 0, back - 0.75 ], [ 1.1, back - 0.7 ], [ 1.45, back - 0.3 ], [ 1.45, back + 0.1 ], [ 0, back + 0.1 ]], 28 ).translate( 0, 0, axis );
	return {
		plastic: fuse( [ lay( face, collar, front - collar / 2, 0.15 ), lay( hollow, y1 - y2, ( y1 + y2 ) / 2 ), lay( barrel, y2 - back, ( y2 + back ) / 2, 0.3 ) ] ),
		metal: fuse( [ pin, tab, clip, leg, rivet ] )
	};

}

/**
 * The flat micro-USB socket, its mouth towards -Y.
 *
 * @param {Object} [o]
 * @param {number} [o.width=7.5]
 * @param {number} [o.height=2.45]
 * @param {number} [o.depth=5]
 * @param {number} [o.front=-2.9]
 * @return {{steel: BufferGeometry, plastic: BufferGeometry, gold: BufferGeometry, metal: BufferGeometry, hole: BufferGeometry}}
 */
export function microUsb( { width = 7.5, height = 2.45, depth = 5, front = - 2.9 } = {} ) {

	const t = 0.25, w = width / 2, b = w - 1, z0 = 0.12, h = height + z0, back = front + depth;
	const lay = ( shape, d, y ) => extrude( shape, d ).applyMatrix4( new Matrix4().set( 1, 0, 0, 0, 0, 0, - 1, y, 0, 1, 0, 0, 0, 0, 0, 1 ) );
	// the mouth is a rectangle whose lower corners are cut away, so a plug goes in only one way up
	const mouth = ( e ) => [[ b - e * 0.4, z0 + e ], [ w - e, z0 + 0.95 + e * 0.4 ], [ w - e, h - 0.3 ], [ w - 0.3, h - e ], [ - w + 0.3, h - e ], [ - w + e, h - 0.3 ], [ - w + e, z0 + 0.95 + e * 0.4 ], [ - b + e * 0.4, z0 + e ]];
	const shell = polygon( mouth( 0 ) );
	shell.holes.push( polygon( mouth( t ).reverse() ) );
	const steel = [ lay( shell, depth - 0.3, ( front + back - 0.3 ) / 2 ), lay( polygon( mouth( 0 ) ), 0.3, back - 0.15 ) ];
	// flared lips at the mouth, and wings soldered to the board on each side
	const lip = ( g, m ) => g.applyMatrix4( m );
	steel.push( lip( block( width - 1.4, 0.7, 0, t ), new Matrix4().makeRotationX( - 0.5 ).setPosition( 0, front - 0.22, h - t + 0.06 ) ) );
	for ( const s of [ - 1, 1 ] ) steel.push( block( 1.35, 1.5, 0, 0.25, { x: s * ( w + 0.2 ), y: back - 1.3 } ), block( 0.25, 1.5, 0, 1.3, { x: s * ( w - 0.02 ), y: back - 1.3 } ) );
	const contacts = [], gold = [], slots = [];
	for ( let i = - 2; i <= 2; i ++ ) {

		contacts.push( gullLead( { x: i * 0.65, from: back - 0.1, to: back + 0.95, foot: 0.6, width: 0.3, exit: 0.55, thickness: 0.15 } ) );
		gold.push( block( 0.35, depth - 1.6, z0 + 1.02, z0 + 1.08, { x: i * 0.65, y: ( front + back ) / 2 + 0.2 } ) );

	}

	for ( const s of [ - 1, 1 ] ) slots.push( [ s * 1.9, front + 2, s * 1.9, front + 2.7 ], [ s * 1.65, front + 2.9, s * 2.15, front + 2.9 ] );
	return {
		steel: fuse( steel ),
		plastic: fuse( [ block( 3.9, depth - 1, z0 + 1.08, z0 + 1.65, { y: ( front + back ) / 2 + 0.2 } ), block( width - 0.8, 0.8, z0 + 0.3, h - 0.3, { y: back - 0.75 } ) ] ),
		gold: fuse( gold ),
		metal: fuse( contacts ),
		hole: ribbon( slots, 0.5, { z: h + 0.01, round: 8 } )
	};

}

/**
 * A voltage regulator in a SOT-223 package: three leads at -Y and a wide tab at +Y.
 *
 * @param {Object} [o]
 * @param {Array<string>} [o.text]
 * @return {{plastic: BufferGeometry, metal: BufferGeometry, engraving: (BufferGeometry|undefined)}}
 */
export function regulator( { text = [] } = {} ) {

	return flatPack( { width: 6.5, depth: 3.5, height: 1.65, span: 7, foot: 0.95, thickness: 0.3, leads: [[ 2, - 2.3, 0.75 ], [ 2, 0, 0.75 ], [ 2, 2.3, 0.75 ], [ 0, 0, 3.05 ]], text, size: 0.75 } );

}

/**
 * The mound of solder around a pin on the far side of the board, pointing along -Z from z = 0.
 *
 * @param {number} radius - Of the pad.
 * @param {number} [height=1.5]
 * @param {number} [pin=0.38]
 * @return {BufferGeometry}
 */
export function solderJoint( radius, height = 1.5, pin = 0.38 ) {

	const profile = [];
	for ( let i = 0; i <= 6; i ++ ) {

		const t = i / 6;
		profile.push( [ pin + ( radius - pin ) * ( 1 - t ) ** 2.2, height * t ] );

	}

	profile.push( [ pin * 0.9, height + 0.25 ], [ 0, height + 0.3 ] );
	return revolve( [[ 0, 0 ], ...profile ], 14 ).rotateX( - Math.PI / 2 );

}

/**
 * The plating that lines a half-round notch in the edge of a board, open towards -Y.
 *
 * @param {Object} [o]
 * @param {number} [o.radius=0.42]
 * @param {number} [o.thickness=1] - Of the board, whose top is at z = 0.
 * @return {{gold: BufferGeometry}}
 */
export function edgeContact( { radius = 0.42, thickness = 1 } = {} ) {

	const s = new Shape();
	s.absarc( 0, 0, radius, 0, Math.PI, false );
	s.absarc( 0, 0, radius - 0.06, Math.PI, 0, true );
	s.closePath();
	return { gold: extrude( s, thickness + 0.14, { curveSegments: 14 } ).translate( 0, 0, - thickness / 2 ) };

}

/**
 * A low square button with a round plunger in a pale moulding, its four feet along the X sides.
 *
 * @param {Object} [o]
 * @param {number} [o.width=4.2]
 * @param {number} [o.depth=3.2]
 * @param {number} [o.height=1.9]
 * @return {{film: BufferGeometry, steel: BufferGeometry, metal: BufferGeometry, pale: BufferGeometry}}
 */
export function lowButton( { width = 4.2, depth = 3.2, height = 1.9 } = {} ) {

	const metal = [], steel = [];
	for ( const s of [ - 1, 1 ] ) for ( const t of [ - 1, 1 ] ) {

		metal.push( block( 0.7, 0.55, 0, 0.16, { x: s * ( width / 2 + 0.2 ), y: t * ( depth / 2 - 0.45 ) } ) );
		steel.push( block( 0.9, 0.75, 0.2, height + 0.03, { x: s * ( width / 2 - 0.42 ), y: t * ( depth / 2 - 0.36 ), bevel: 0.05 } ) );

	}

	const top = ( inset, z ) => rectangle( width * 0.6 - 2 * inset, depth * 0.62 - 2 * inset, z, depth * 0.31 - inset - 0.01, 10 );
	return {
		film: block( width * 0.94, depth * 0.94, 0.05, height, { corner: 0.35 } ),
		steel: fuse( steel ),
		metal: fuse( metal ),
		pale: loft( [ top( 0, height - 0.1 ), top( 0, height + 0.45 ), top( 0.12, height + 0.6 ) ] )
	};

}

/**
 * A power inductor or another part moulded as a plain block between two tinned ends, along X.
 *
 * @param {Object} [o]
 * @param {number} [o.length=2.5]
 * @param {number} [o.width=2]
 * @param {number} [o.height=1.2]
 * @return {{film: BufferGeometry, metal: BufferGeometry}}
 */
export function inductor( { length = 2.5, width = 2, height = 1.2 } = {} ) {

	const end = block( 0.5, width * 0.9, 0, 0.14, { x: length / 2 - 0.12 } );
	return { film: block( length, width, 0.1, height, { bevel: 0.08, corner: 0.35, steps: 3 } ), metal: fuse( [ end, mirrorX( end.clone() ) ] ) };

}

/**
 * A crystal in a ceramic tray under a welded metal lid.
 *
 * @param {Object} [o]
 * @param {number} [o.length=3.2]
 * @param {number} [o.width=2.5]
 * @param {number} [o.height=0.75]
 * @param {Array<string>} [o.text]
 * @return {{ceramic: BufferGeometry, gold: BufferGeometry, steel: BufferGeometry, engraving: BufferGeometry}}
 */
export function crystalTray( { length = 3.2, width = 2.5, height = 0.75, text = [ '12.0' ] } = {} ) {

	const lines = [];
	text.forEach( ( t, i ) => lines.push( ...strokes( t, { y: ( ( text.length - 1 ) / 2 - i ) * 0.75, size: 0.5 } ) ) );
	return {
		ceramic: block( length, width, 0.02, height * 0.7, { corner: 0.2 } ),
		gold: block( length - 0.1, width - 0.1, height * 0.7, height * 0.82, { corner: 0.3, steps: 3 } ),
		steel: block( length - 0.45, width - 0.45, height * 0.82, height, { bevel: 0.04, corner: 0.3, steps: 3 } ),
		engraving: flatMark( lines, 0.06, height + 0.008 )
	};

}

/**
 * A row of header pins soldered to the far side of a board, so that the board can be pressed into a socket: the
 * moulding sits under the board and the pins end in small mounds of solder on top of it.
 *
 * @param {Object} [o]
 * @param {number} [o.count=20]
 * @param {number} [o.pitch=2.54]
 * @param {number} [o.thickness=1.6] - Of the board.
 * @param {number} [o.length=8.5] - How far the pins reach below the board.
 * @param {number} [o.pad=0.8] - Radius of the pads.
 * @return {{plastic: BufferGeometry, metal: BufferGeometry, solder: BufferGeometry}}
 */
export function pinRow( { count = 20, pitch = 2.54, thickness = 1.6, length = 8.5, pad = 0.8 } = {} ) {

	const flip = new Matrix4().makeRotationX( Math.PI ), { plastic, metal } = pinHeader( { columns: count, rows: 1, pitch, top: length, tail: thickness + 1.1 } ), mounds = [];
	for ( let i = 0; i < count; i ++ ) mounds.push( solderJoint( pad, 0.8, 0.4 ).rotateX( Math.PI ).translate( ( i - ( count - 1 ) / 2 ) * pitch, 0, 0.07 ) );
	for ( const g of [ plastic, metal ] ) shift( g, flip ).translate( 0, 0, - thickness );
	return { plastic, metal, solder: fuse( mounds ) };

}

/**
 * A row of header pins along X that are bent over to leave the edge of the board towards +Y.
 *
 * @param {Object} [o]
 * @param {number} [o.count=4]
 * @param {number} [o.pitch=2.54]
 * @param {number} [o.reach=10.5] - How far the pins reach from their holes.
 * @param {number} [o.tail=3]
 * @return {{plastic: BufferGeometry, metal: BufferGeometry}}
 */
export function bentHeader( { count = 4, pitch = 2.54, reach = 10.5, tail = 3 } = {} ) {

	const z = 1.35, metal = [], c = 0.5, p = pitch / 2, outline = [];
	for ( let i = 0; i < count; i ++ ) {

		const x = ( i - ( count - 1 ) / 2 ) * pitch;
		outline.push( [ x - p, c + 0.1 ], [ x - p + c, 0.1 ], [ x + p - c, 0.1 ], [ x + p, c + 0.1 ] );
		metal.push( along( strip( bends( [[ 0, - tail ], [ 0, z ], [ reach - 0.4, z ]], 0.9, 5 ), 0.64 ), 0.64, x ) );
		const at = ( w, y ) => [[ x + w / 2, y, z - w / 2 ], [ x + w / 2, y, z + w / 2 ], [ x - w / 2, y, z + w / 2 ], [ x - w / 2, y, z - w / 2 ]], a = at( 0.64, reach - 0.4 ), b = at( 0.3, reach ), tip = [];
		for ( let k = 0; k < 4; k ++ ) {

			const j = ( k + 1 ) % 4;
			tip.push( ...a[ k ], ...b[ j ], ...a[ j ], ...a[ k ], ...b[ k ], ...b[ j ] );

		}

		tip.push( ...b[ 0 ], ...b[ 2 ], ...b[ 1 ], ...b[ 0 ], ...b[ 3 ], ...b[ 2 ], ...a[ 0 ], ...a[ 1 ], ...a[ 2 ], ...a[ 0 ], ...a[ 2 ], ...a[ 3 ] );
		const g = new BufferGeometry();
		g.setAttribute( 'position', new Float32BufferAttribute( tip, 3 ) );
		metal.push( finish( g ) );

	}

	const full = outline.concat( outline.map( ( [ x, y ] ) => [ - x, 2.64 - y ] ) ).filter( ( q, i, all ) => i === 0 || Math.hypot( q[ 0 ] - all[ i - 1 ][ 0 ], q[ 1 ] - all[ i - 1 ][ 1 ] ) > 1e-6 );
	return { plastic: extrude( polygon( full ), 2.5, { chamfer: 0.12 } ).translate( 0, 1.75, 1.3 ), metal: fuse( metal ) };

}

/**
 * A cap that joins two neighbouring header pins along X, open at the top so that its spring can be seen.
 *
 * @param {Object} [o]
 * @param {number} [o.base=2.6] - Height of the header's moulding it sits on.
 * @param {number} [o.height=6]
 * @return {{yellow: BufferGeometry, metal: BufferGeometry}}
 */
export function jumperCap( { base = 2.6, height = 6 } = {} ) {

	const w = 5, d = 2.4, t = 0.5, top = base + height, frame = new Shape();
	rectangle( w, d, 0, 0.25 ).forEach( ( [ x, y ], i ) => i === 0 ? frame.moveTo( x, y ) : frame.lineTo( x, y ) );
	frame.closePath();
	frame.holes.push( polygon( rectangle( w - 2 * t, d - 2 * t, 0, 0.15 ).map( ( [ x, y ] ) => [ x, y ] ).reverse() ) );
	return {
		yellow: fuse( [ extrude( frame, 2.2 ).translate( 0, 0, top - 1.1 ), block( w, d, base, top - 2.2, { corner: 0.25 } ), block( 0.9, d * 0.98, top - 2.2, top - 0.5 ) ] ),
		metal: fuse( [ block( w - 1.3, 0.7, top - 2.2, top - 1.1 ) ] )
	};

}

/**
 * A slim push button along X with one lead at each end and an oblong plunger.
 *
 * @param {Object} [o]
 * @param {number} [o.length=4]
 * @param {number} [o.width=3]
 * @param {number} [o.height=1.6]
 * @param {number} [o.reach=1.2] - How far the leads stand out.
 * @return {{film: BufferGeometry, steel: BufferGeometry, metal: BufferGeometry, pale: BufferGeometry}}
 */
export function slimButton( { length = 4, width = 3, height = 1.6, reach = 1.2 } = {} ) {

	const lead = turnZ( gullLead( { x: 0, from: length / 2 - 0.1, to: length / 2 + reach, foot: reach * 0.6, width: 1, exit: 0.5, thickness: 0.18 } ), - 90 );
	const knob = ( inset, z ) => rectangle( length * 0.5 - 2 * inset, width * 0.5 - 2 * inset, z, width * 0.25 - inset - 0.01, 8 ), lip = rectangle( length * 0.62, width * 0.62, height, width * 0.31 - 0.01, 8 );
	return {
		film: block( length, width, 0.05, height - 0.2, { corner: 0.15 } ),
		steel: fuse( [ block( length * 0.98, width * 1.02, height * 0.45, height, { bevel: 0.08 } ) ] ),
		metal: fuse( [ lead, mirrorX( lead.clone() ) ] ),
		pale: loft( [ lip, lip.map( ( [ x, y ] ) => [ x, y, height + 0.05 ] ), knob( 0, height + 0.06 ), knob( 0, height + 0.6 ), knob( 0.1, height + 0.7 ) ] )
	};

}

/**
 * A radio module: a small board of its own with half-round contacts along three edges, a shield over its chips, and a
 * folded aerial printed on the end that the shield leaves free, towards +Y.
 *
 * @param {Object} [o]
 * @param {number} [o.width=18]
 * @param {number} [o.length=25.5]
 * @param {number} [o.side=14] - Contacts on each long edge.
 * @param {number} [o.end=10] - Contacts on the short edge.
 * @param {Array<string>} [o.text]
 * @return {{card: BufferGeometry, steel: BufferGeometry, gold: BufferGeometry, trace: BufferGeometry, engraving: BufferGeometry}}
 */
export function radioModule( { width = 18, length = 25.5, side = 14, end = 10, text = [ 'ESP32-WROOM-32' ] } = {} ) {

	const t = 0.8, w = width / 2, l = length / 2, gold = [], notch = 0.32, outline = [], pitch = 1.27;
	const first = - l + 1.27 + 0.4, bite = ( x, y, a0 ) => {

		for ( let i = 0; i <= 6; i ++ ) {

			const a = ( a0 - 180 * i / 6 ) * DEG;
			outline.push( [ x + notch * Math.cos( a ), y + notch * Math.sin( a ) ] );

		}

	};

	outline.push( [ - w, - l ] );
	for ( let i = 0; i < end; i ++ ) bite( ( i - ( end - 1 ) / 2 ) * pitch, - l, 180 );
	outline.push( [ w, - l ] );
	for ( let i = 0; i < side; i ++ ) bite( w, first + i * pitch, 270 );
	outline.push( [ w, l ], [ - w, l ] );
	for ( let i = side - 1; i >= 0; i -- ) bite( - w, first + i * pitch, 90 );
	const pad = ( x, y, turn ) => {

		const s = new Shape();
		s.moveTo( - 0.45, 0 );
		s.lineTo( - notch, 0 );
		s.absarc( 0, 0, notch, Math.PI, 0, true );
		s.lineTo( 0.45, 0 );
		s.lineTo( 0.45, 0.95 );
		s.lineTo( - 0.45, 0.95 );
		s.closePath();
		const lining = new Shape();
		lining.absarc( 0, 0, notch, 0, Math.PI, false );
		lining.absarc( 0, 0, notch - 0.06, Math.PI, 0, true );
		lining.closePath();
		const m = new Matrix4().makeRotationZ( turn * DEG ).setPosition( x, y, 0 );
		gold.push( extrude( s, 0.04, { curveSegments: 8 } ).translate( 0, 0, t + 0.02 ).applyMatrix4( m ), extrude( lining, t, { curveSegments: 8 } ).translate( 0, 0, t / 2 ).applyMatrix4( m ) );

	};

	for ( let i = 0; i < end; i ++ ) pad( ( i - ( end - 1 ) / 2 ) * pitch, - l, 0 );
	for ( let i = 0; i < side; i ++ ) {

		pad( w, first + i * pitch, 90 );
		pad( - w, first + i * pitch, - 90 );

	}

	// the aerial runs up from the shield and folds back and forth along the free end
	const top = l - 0.6, low = l - 4.4, foot = l - 6, aerial = [[ - w + 2.2, foot, - w + 2.2, top, - w + 4, top ], [ - w + 4, foot, - w + 4, top ]], fold = [ - w + 4, top ];
	for ( let i = 0, x = - w + 4; i < 5; i ++ ) {

		fold.push( x + 1.15, top, x + 1.15, low, x + 2.3, low, x + 2.3, top );
		x += 2.3;

	}

	fold.push( w - 0.7, top, w - 0.7, low + 0.6 );
	aerial.push( fold );
	const z = t + 2.3, can = 15.8, deep = 17.6, y0 = - l + 1.1 + deep / 2, ring = ( inset, h ) => rectangle( can - 2 * inset, deep - 2 * inset, h, 0.8 - inset * 0.5, 5 ).map( ( [ x, y, k ] ) => [ x, y + y0, k ] ), lines = [];
	text.forEach( ( s, i ) => lines.push( ...strokes( s, { y: y0 + 3.4 - i * 2.1, size: i === 0 ? 1.15 : 0.8, spacing: 1.6 } ) ) );
	return {
		card: extrude( polygon( outline ), t ).translate( 0, 0, t / 2 ),
		steel: loft( [ ring( 0, t ), ring( 0, z - 0.35 ), ring( 0.1, z - 0.1 ), ring( 0.35, z ) ], { recesses: [[ - can / 2 + 1.5, y0 - deep / 2 + 1.5, 0.45, 0.2 ]] } ),
		gold: fuse( gold ),
		trace: ribbon( aerial, 0.5, { z: t + 0.02, round: 4 } ),
		engraving: flatMark( lines, 0.13, z + 0.01 )
	};

}

/**
 * A flat metal lead cut from sheet, following a path of [ x, y ] points with rounded bends, centred on z = 0.
 *
 * @param {Array<Array<number>>} path
 * @param {number} width
 * @param {number} thickness
 * @param {number} [round=0.4] - Radius of the bends.
 * @return {BufferGeometry}
 */
export function sheetLead( path, width, thickness, round = 0.4 ) {

	return extrude( polygon( strip( bends( path, round, 5 ), width ) ), thickness );

}

/**
 * A wire that joins a pad on a chip to a lead: a flattened ball on the pad, a loop that rises from it and falls gently,
 * and a pressed end on the lead.
 *
 * @param {Array<number>} from - [ x, y, z ] of the pad.
 * @param {Array<number>} to - [ x, y, z ] of the lead.
 * @param {Object} [o]
 * @param {number} [o.radius=0.0125]
 * @param {number} [o.rise=0.3] - How far the loop stands above the pad.
 * @param {number} [o.sides=6]
 * @return {BufferGeometry}
 */
export function bondWire( from, to, { radius = 0.0125, rise = 0.3, sides = 6 } = {} ) {

	const n = 18, dx = to[ 0 ] - from[ 0 ], dy = to[ 1 ] - from[ 1 ], l = Math.hypot( dx, dy ), ux = dx / l, uy = dy / l, rings = [], pos = [];
	const at = ( t ) => {

		// straight up from the ball, over, and down at a slant
		const u = 1 - t, along = 3 * u * t * t * 0.45 * l + t * t * t * l, z = u * u * u * from[ 2 ] + 3 * u * u * t * ( from[ 2 ] + rise * 1.7 ) + 3 * u * t * t * ( from[ 2 ] + rise * 0.9 ) + t * t * t * to[ 2 ];
		return [ along, z ];

	};

	for ( let i = 0; i <= n; i ++ ) {

		const [ s, z ] = at( i / n ), [ s0, z0 ] = at( Math.max( 0, i - 0.5 ) / n ), [ s1, z1 ] = at( Math.min( n, i + 0.5 ) / n ), d = Math.hypot( s1 - s0, z1 - z0 ), ts = ( s1 - s0 ) / d, tz = ( z1 - z0 ) / d, ring = [];
		const flat = i === n ? 0.35 : 1, wide = i === n ? 2 : 1;
		for ( let k = 0; k < sides; k ++ ) {

			const a = k / sides * TAU, c = Math.cos( a ) * radius * flat, w = Math.sin( a ) * radius * wide;
			ring.push( [ from[ 0 ] + ux * ( s - tz * c ) - uy * w, from[ 1 ] + uy * ( s - tz * c ) + ux * w, z + ts * c ] );

		}

		rings.push( ring );

	}

	for ( let i = 0; i < n; i ++ ) for ( let k = 0; k < sides; k ++ ) {

		const j = ( k + 1 ) % sides, a = rings[ i ], b = rings[ i + 1 ];
		pos.push( ...a[ k ], ...b[ j ], ...a[ j ], ...a[ k ], ...b[ k ], ...b[ j ] );

	}

	for ( let k = 1; k + 1 < sides; k ++ ) pos.push( ...rings[ 0 ][ 0 ], ...rings[ 0 ][ k ], ...rings[ 0 ][ k + 1 ], ...rings[ n ][ 0 ], ...rings[ n ][ k + 1 ], ...rings[ n ][ k ] );
	const wire = new BufferGeometry();
	wire.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	const r = radius * 2.7, ball = revolve( [[ 0, 0 ], [ r * 0.8, 0 ], [ r, r * 0.3 ], [ r * 0.85, r * 0.65 ], [ r * 0.45, r * 0.8 ], [ 0, r * 0.8 ]], 14 ).rotateX( Math.PI / 2 ).translate( ...from );
	return fuse( [ finish( wire, 70 ), ball ] );

}

/**
 * A round rod along Z with flat ends, for pins and posts.
 *
 * @param {number} radius
 * @param {number} z0
 * @param {number} z1
 * @param {number} [x=0]
 * @param {number} [y=0]
 * @return {BufferGeometry}
 */
export function rod( radius, z0, z1, x = 0, y = 0 ) {

	return finish( new CylinderGeometry( radius, radius, z1 - z0, 24 ).rotateX( Math.PI / 2 ).translate( x, y, ( z0 + z1 ) / 2 ) );

}

// --- parts of power supplies and memory ---------------------------------------

/**
 * A polymer capacitor in a moulded block along X, with a flat terminal folded up each end.
 *
 * @param {Object} [o]
 * @param {number} [o.length=7.3]
 * @param {number} [o.width=4.3]
 * @param {number} [o.height=1.9]
 * @param {Array<string>} [o.text]
 * @param {boolean} [o.band=false] - Prints the mark of the positive end on the left.
 * @return {{plastic: BufferGeometry, metal: BufferGeometry, mark: (BufferGeometry|undefined), engraving: (BufferGeometry|undefined)}}
 */
export function polymerCapacitor( { length = 7.3, width = 4.3, height = 1.9, text = [], band = false } = {} ) {

	const tab = fuse( [ block( 0.14, width * 0.56, 0.04, height * 0.55, { x: length / 2 + 0.07 } ), block( 1.3, width * 0.56, 0, 0.12, { x: length / 2 - 0.2 } ) ] ), lines = [], v = length / 2, w = width / 2;
	text.forEach( ( t, i ) => lines.push( ...strokes( t, { x: band ? length * 0.2 : 0, y: ( ( text.length - 1 ) / 2 - i ) * 1.25, size: 0.82 } ) ) );
	const out = { plastic: block( length, width, 0.1, height, { bevel: 0.08 } ), metal: fuse( [ tab, mirrorX( tab.clone() ) ] ) };
	if ( band ) {

		const x = - v + 1.45;
		out.mark = flatMark( [ ...lines, [ x - 0.45, 0, x + 0.45, 0 ], [ x, - 0.45, x, 0.45 ], ...[ - 1, 1 ].map( ( s ) => [ x - 0.65, s * ( w - 0.5 ), x + 0.65, s * ( w - 0.5 ) ] ) ], 0.17, height + 0.01 );

	} else if ( lines.length > 0 ) out.engraving = flatMark( lines, 0.1, height + 0.01 );
	return out;

}

/**
 * A choke pressed from metal powder around its coil: a low square slab with a terminal on two opposite sides.
 *
 * @param {Object} [o]
 * @param {number} [o.width=10.4] - Along X, the way its terminals face.
 * @param {number} [o.depth=10.4]
 * @param {number} [o.height=4]
 * @param {number} [o.lead=3.8] - Width of the terminals.
 * @param {string} [o.text]
 * @param {number} [o.turn=0] - Turns the text, in degrees.
 * @return {{grey: BufferGeometry, metal: BufferGeometry, ink: (BufferGeometry|undefined)}}
 */
export function powderChoke( { width = 10.4, depth = 10.4, height = 4, lead = 3.8, text, turn = 0 } = {} ) {

	const tab = fuse( [ block( 0.22, lead, 0.05, height * 0.6, { x: width / 2 + 0.1 } ), block( 1.6, lead, 0, 0.16, { x: width / 2 - 0.2 } ) ] );
	const out = { grey: block( width, depth, 0.12, height, { bevel: 0.18, corner: Math.min( width, depth ) * 0.1, steps: 5 } ), metal: fuse( [ tab, mirrorX( tab.clone() ) ] ) };
	if ( text ) out.ink = flatMark( strokes( text, { size: Math.min( width, depth ) * 0.23, angle: turn, spacing: 1.7 } ), Math.min( width, depth ) * 0.032, height + 0.01 );
	return out;

}

/**
 * A choke wound on a drum: a round body with two flats, standing on a square foot with tinned corners.
 *
 * @param {Object} [o]
 * @param {number} [o.size=7.3]
 * @param {number} [o.height=4.2]
 * @param {string} [o.text]
 * @param {number} [o.turn=0]
 * @return {{plastic: BufferGeometry, metal: BufferGeometry, mark: (BufferGeometry|undefined)}}
 */
export function drumChoke( { size = 7.3, height = 4.2, text, turn = 0 } = {} ) {

	const r = size / 2, n = 48, ring = ( inset, z ) => {

		const out = [];
		for ( let i = 0; i < n; i ++ ) {

			// the round is cut flat a little way in on four sides
			const a = i / n * TAU, x = Math.cos( a ) * ( r - inset ), y = Math.sin( a ) * ( r - inset ), k = r * 0.965 - inset;
			out.push( [ Math.max( - k, Math.min( k, x ) ), Math.max( - k, Math.min( k, y ) ), z ] );

		}

		return out;

	};

	const out = { plastic: loft( [ ring( 0.02, 0.5 ), ring( 0.02, height - 0.35 ), ring( 0.12, height - 0.1 ), ring( 0.4, height ) ] ), metal: block( size, size, 0, 0.5, { corner: 0.6, steps: 2 } ) };
	if ( text ) out.mark = flatMark( strokes( text, { size: size * 0.22, angle: turn, spacing: 1.7 } ), size * 0.028, height + 0.01 );
	return out;

}

/**
 * A flat moulded slab with a row of contacts showing at the foot of two opposite sides, the usual package of a power transistor.
 *
 * @param {Object} [o]
 * @param {number} [o.width=6] - Along X, the way its contacts face.
 * @param {number} [o.depth=5]
 * @param {number} [o.height=0.75]
 * @param {number} [o.count=4] - Contacts on each side.
 * @param {number} [o.pitch=1.27]
 * @param {number} [o.contact=0.5] - Width of a contact.
 * @return {{plastic: BufferGeometry, metal: BufferGeometry}}
 */
export function powerSlab( { width = 6, depth = 5, height = 0.75, count = 4, pitch = 1.27, contact = 0.5 } = {} ) {

	const metal = [];
	for ( let i = 0; i < count; i ++ ) for ( const s of [ - 1, 1 ] ) metal.push( block( 0.5, contact, 0, 0.22, { x: s * ( width / 2 + 0.05 ), y: ( i - ( count - 1 ) / 2 ) * pitch } ) );
	return { plastic: block( width, depth, 0.02, height, { recesses: [[ - width * 0.4, depth * 0.36, 0.2, 0.05 ]] } ), metal: fuse( metal ) };

}

/**
 * A chip that stands on a grid of solder balls, such as a memory chip.
 *
 * @param {Object} [o]
 * @param {number} [o.width=14]
 * @param {number} [o.depth=10]
 * @param {number} [o.height=1.1]
 * @param {number} [o.gap=0.3] - Height of the balls.
 * @param {Array<Array<number>>} [o.balls] - [ x, y ] of each.
 * @param {number} [o.ball=0.4] - Their diameter.
 * @param {Array<string>} [o.text]
 * @param {number} [o.size=1]
 * @param {Array<number>} [o.dotAt] - Where the round mark of the first contact is.
 * @return {{plastic: BufferGeometry, solder: (BufferGeometry|undefined), engraving: (BufferGeometry|undefined)}}
 */
export function gridPackage( { width = 14, depth = 10, height = 1.1, gap = 0.3, balls = [], ball = 0.4, text = [], size = 1, dotAt = [ - width / 2 + 0.9, - depth / 2 + 0.9 ] } = {} ) {

	const lines = [], out = { plastic: block( width, depth, gap, height, { recesses: [[ dotAt[ 0 ], dotAt[ 1 ], 0.45, 0.05 ]] } ) };
	text.forEach( ( t, i ) => lines.push( ...strokes( t, { y: ( ( text.length - 1 ) / 2 - i ) * size * 1.6, size } ) ) );
	if ( lines.length > 0 ) out.engraving = flatMark( lines, size * 0.11, height + 0.008 );
	if ( balls.length > 0 ) out.solder = fuse( balls.map( ( [ x, y ] ) => block( ball, ball, 0, gap, { corner: ball * 0.3, x, y } ) ) );
	return out;

}
