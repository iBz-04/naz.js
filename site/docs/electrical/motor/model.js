// The Mabuchi FA-130RA, the small flat-sided motor of toy cars and school kits, as one object that every chapter of the motor
// article starts from, together with the straight-line model of its three published windings.
//
// The outside is built from the maker's outline drawing. The maker publishes nothing about the inside, so the sizes of the
// core, the magnets, the commutator and the brushes are measured from photographs of an opened motor of the same size and
// layout, and every such value below says so; the few that have no source at all are marked as assumed.
//
// Millimetres. The shaft runs along X with its output end towards +X, the terminals are on top (+Y), and the origin is on the
// axis in the plane of the can's front face. Seen from the rear, +Z is on the right, which is the side of the (+) terminal.
import { BufferGeometry, Color, Float32BufferAttribute, Group, Matrix4, ShapeUtils, Vector2, Vector3 } from 'naz.js';
import { Section, electronics, getStage, inkedMesh, palette, parts, recolor, sculpt } from 'naz.js/explain';

const DEG = Math.PI / 180, TAU = Math.PI * 2, THIRD = TAU / 3;

// --- facts ---------------------------------------------------------------------------------------------------------------

/**
 * Sizes of the motor in millimetres, each with where it comes from. "Drawing" values are printed on the maker's outline
 * drawing; "measured" ones are read off the drawing where it has no dimension, or off photographs of an opened motor of the
 * same size, with the error given; "assumed" ones have no published value.
 */
export const FA130 = {
	length: 38.0, // front shaft tip to rear shaft tip, drawing
	front: 9.4, // shaft sticking out in front of the can face, drawing
	body: 25.0, // can face to the rear face of the end cap, drawing
	can: 19.9, // metal can from its front face to the joint, measured on the drawing, ±0.2
	diameter: 20.1, // round sides, drawing
	flats: 15.1, // across the two flats, centred on the axis, drawing
	corner: 1.1, // radius of the can's front edge, measured on the drawing, ±0.3
	wall: 0.5, // can wall, assumed (a typical drawn can)
	shaft: 2.0, // drawing
	frontBoss: { diameter: 6.15, height: 1.7, bearing: 4.75 }, // drawing; the bearing's face, 4.75, measured on the drawing's front view, ±0.2
	rearBoss: { diameter: 10.0, length: 2.3, flat: 4.0, notch: 0.8, chamfer: 0.3 }, // drawing; notch and chamfer measured on it
	hole: { diameter: 1.5, below: 5.0 }, // hole in the front face, measured on the drawing, ±0.2
	terminals: { width: 2.0, height: 1.4, apart: 8.5, fromRear: 3.4, length: 4.1, tilt: 15 }, // drawing; length and tilt measured on it
	slot: { width: 5.9, height: 0.9, above: 2.4 }, // slot in the rear boss, measured on the drawing, ±0.2
	tab: { height: 2.0 }, // can tabs folded over the end cap, measured on the drawing, ±0.2
	core: { diameter: 12, length: 12, laminations: 18, tooth: 3 }, // measured from a photograph, ±1.5; 17 to 19 laminations counted
	gap: 0.35, // air gap between the core and the magnets, assumed
	magnet: { arc: 115, length: 13 }, // arc measured from a photograph, 100 to 130 degrees; length assumed
	clip: { width: 8, thickness: 0.3 }, // assumed; the clip itself is seen in a photograph
	commutator: { diameter: 3.5, length: 3.5, gap: 0.3 }, // measured from a photograph, ±0.7; the gap between segments assumed
	brush: { width: 1.8, thickness: 0.1 }, // assumed; the forked leaf form is seen in photographs
	washer: { diameter: 4.3, thickness: 0.5 } // measured from a photograph, ±0.5
};

const R_CAN = FA130.diameter / 2, H_CAN = FA130.flats / 2, CAN_BACK = - FA130.can, CAP_BACK = - FA130.body;
const R_CORE = FA130.core.diameter / 2, HALF_CORE = FA130.core.length / 2;
const R_MAGNET = R_CORE + FA130.gap, R_COMM = FA130.commutator.diameter / 2;

/** Places along the shaft, millimetres from the can's front face. */
export const STATIONS = {
	core: - 9.0, // middle of the core and the magnets
	commutator: [ - 21.1, - 17.6 ], // copper segments, from the rear
	flange: [ - 17.6, - 16.8 ], // the plastic flange that carries the tangs
	brush: - 19.8, // middle of the brushes' contact
	plug: - 18.4, // front of the end cap's plug inside the can
	terminal: CAP_BACK + FA130.terminals.fromRear, // middle of the terminal tabs
	shaft: [ FA130.front - FA130.length, FA130.front ]
};

/**
 * How the commutator switches the current, in radians. The gaps between segments line up with the teeth, the (+) brush
 * touches the side towards +Z and the (−) brush the side towards −Z, and a brush that covers a gap touches both segments
 * for `bridge` of the turn, which is assumed because the brushes' width is not published.
 */
export const COMMUTATION = { segments: 3, brushes: [ Math.PI / 2, - Math.PI / 2 ], gap: FA130.commutator.gap / R_COMM, bridge: 8 * DEG };

/**
 * The three windings the maker publishes for the same iron, with their performance at nominal voltage (SI units: volts,
 * amps, newton metres, revolutions a minute, watts) and the constants of the straight-line model that follow from it:
 * `resistance` = V / I_stall, `ke` = ( V − I0 R ) / ω0 in V s/rad, `kt` = T_stall / ( I_stall − I0 ) in N m/A, `friction` =
 * kt I0, and `coil`, the resistance of one of the three delta-connected coils, 1.5 R.
 */
export const WINDINGS = [
	winding( 'FA-130RA-2270', 0.22, 70, 1.5, [ 1.5, 3.0 ], [ 9100, 0.20 ], [ 6990, 0.66, 0.59e-3, 0.43 ], [ 2.55e-3, 2.20 ] ),
	winding( 'FA-130RA-18100', 0.18, 100, 3.0, [ 1.5, 3.0 ], [ 12300, 0.15 ], [ 9710, 0.56, 0.74e-3, 0.76 ], [ 3.53e-3, 2.10 ] ),
	winding( 'FA-130RA-14150', 0.14, 150, 3.0, [ 1.5, 4.5 ], [ 8300, 0.11 ], [ 6150, 0.31, 0.55e-3, 0.35 ], [ 2.11e-3, 0.90 ] )
];

/** The main winding of the article, 100 turns of 0.18 mm wire for 3 V. */
export const MOTOR = WINDINGS[ 1 ];

/** Moment of inertia of the armature, kg m², assumed from a 12 mm core of laminations and its copper; not published. */
export const INERTIA = 1.2e-7;

function winding( name, wire, turns, volts, range, [ rpm, amps ], [ rpmBest, ampsBest, torqueBest, wattsBest ], [ torqueStall, ampsStall ] ) {

	const resistance = volts / ampsStall, omega = rpm * Math.PI / 30, ke = ( volts - amps * resistance ) / omega, kt = torqueStall / ( ampsStall - amps );
	return {
		name, wire, turns, volts, range,
		noLoad: { rpm, amps }, maxEfficiency: { rpm: rpmBest, amps: ampsBest, torque: torqueBest, watts: wattsBest }, stall: { torque: torqueStall, amps: ampsStall },
		resistance, ke, kt, friction: kt * amps, coil: 1.5 * resistance
	};

}

/**
 * The motor running steadily against a load, from V = I R + ke ω and a shaft torque of kt ( I − I0 ). Below the voltage that
 * overcomes friction, or against a load beyond its stall torque, it stands still and the current is V / R.
 *
 * @param {number} volts - At the terminals, 0 or more.
 * @param {number} [load=0] - Torque the shaft drives, N m.
 * @param {Object} [w=MOTOR] - One of `WINDINGS`.
 * @param {Object} [out]
 * @return {{speed: number, rpm: number, current: number, emf: number, torque: number, output: number, input: number, efficiency: number, loss: number, stalled: boolean}}
 *     Speed in rad/s, the back voltage ke ω, the torque at the shaft, power out and in, and `loss`, the torque ke I that the
 *     coils make minus what reaches the shaft.
 */
export function steady( volts, load = 0, w = MOTOR, out = {} ) {

	let current = w.noLoad.amps + load / w.kt, emf = volts - current * w.resistance, speed = emf / w.ke;
	out.stalled = speed <= 0;
	if ( out.stalled ) {

		speed = emf = 0;
		current = volts / w.resistance;

	}

	out.speed = speed;
	out.rpm = speed * 30 / Math.PI;
	out.current = current;
	out.emf = emf;
	out.torque = out.stalled ? Math.max( 0, w.kt * ( current - w.noLoad.amps ) ) : load;
	out.output = out.torque * speed;
	out.input = volts * current;
	out.efficiency = out.input > 0 ? out.output / out.input : 0;
	out.loss = w.ke * current - out.torque;
	return out;

}

/**
 * Advances the motor by one time step, with the armature's inertia, so that it speeds up and slows down instead of jumping
 * to its steady speed. Call it from a figure's fixed step.
 *
 * @param {{speed: number, current: number, angle: number}} state - Speed in rad/s, current in A and angle in radians; changed in place.
 * @param {number} volts
 * @param {number} load - N m.
 * @param {number} dt - Seconds; keep it under a hundredth of a second.
 * @param {Object} [w=MOTOR]
 * @return {Object} The same state.
 */
export function spin( state, volts, load, dt, w = MOTOR ) {

	const current = ( volts - w.ke * state.speed ) / w.resistance, torque = w.kt * ( current - w.noLoad.amps ) - load;
	if ( state.speed <= 0 && torque <= 0 ) {

		state.speed = 0; // friction holds it until the coils can overcome it
		state.current = volts / w.resistance;
		return state;

	}

	state.speed = Math.max( 0, state.speed + torque / INERTIA * dt );
	state.current = current;
	state.angle = ( state.angle + state.speed * dt ) % TAU;
	return state;

}

/**
 * The currents in the three coils for an armature angle, given the current through the terminals. Coil k is wound on tooth
 * k and joins segment k to segment k + 1; its current counts from the first to the second, and a positive current makes its
 * tooth a north pole. With the brushes on two segments one coil takes two thirds of the current and the other two one third
 * in series; while a brush covers a gap it shorts one coil, which then carries none, and the other two take half each.
 *
 * @param {number} angle - Of the armature, as given to `MotorModel.pose`.
 * @param {number} current - Through the terminals, A.
 * @param {Object} [out]
 * @return {{coils: Array<number>, plus: number, minus: number, shorted: number, resistance: number}} The coil currents,
 *     the segment each brush is on (−1 while it covers a gap), the coil that is shorted (−1 if none), and the resistance
 *     between the brushes as a share of one coil's.
 */
export function commutate( angle, current, out = { coils: [ 0, 0, 0 ], plus: 0, minus: 0, shorted: - 1, resistance: 0 } ) {

	const plus = contact( COMMUTATION.brushes[ 0 ], angle ), minus = contact( COMMUTATION.brushes[ 1 ], angle ), c = out.coils;
	out.plus = plus >= 0 ? plus : - 1;
	out.minus = minus >= 0 ? minus : - 1;
	out.shorted = - 1;
	if ( plus < 0 || minus < 0 ) {

		// one brush bridges gap k, between segments k and k + 1, and shorts coil k
		const k = plus < 0 ? - plus - 1 : - minus - 1, sign = plus < 0 ? 1 : - 1;
		c[ k ] = 0;
		c[ ( k + 1 ) % 3 ] = sign * current / 2;
		c[ ( k + 2 ) % 3 ] = - sign * current / 2;
		out.shorted = k;
		out.resistance = 0.5;
		return out;

	}

	const p = plus;
	if ( minus === ( p + 1 ) % 3 ) {

		c[ p ] = 2 * current / 3;
		c[ ( p + 1 ) % 3 ] = c[ ( p + 2 ) % 3 ] = - current / 3;

	} else {

		c[ ( p + 2 ) % 3 ] = - 2 * current / 3;
		c[ p ] = c[ ( p + 1 ) % 3 ] = current / 3;

	}

	out.resistance = 2 / 3;
	return out;

}

/** The segment a brush at `at` radians touches, or −( k + 1 ) while it covers gap k. */
function contact( at, angle ) {

	const rel = ( ( at - angle ) % TAU + TAU ) % TAU, k = Math.round( rel / THIRD ) % 3;
	if ( Math.abs( rel - Math.round( rel / THIRD ) * THIRD ) < COMMUTATION.bridge / 2 ) return - k - 1;
	return ( Math.floor( rel / THIRD ) + 1 ) % 3;

}

// --- construction helpers ----------------------------------------------------------------------------------------------------

/** Signed area of an outline of [ y, z ] points; positive when it runs anticlockwise seen from +X. */
function area( pts ) {

	let a = 0;
	for ( let i = 0; i < pts.length; i ++ ) {

		const p = pts[ i ], q = pts[ ( i + 1 ) % pts.length ];
		a += p[ 0 ] * q[ 1 ] - q[ 0 ] * p[ 1 ];

	}

	return a / 2;

}

/**
 * Turns a triangle soup inside out if its faces look inwards, so that every solid made here faces outwards whatever order
 * its outlines were listed in.
 *
 * @param {BufferGeometry} g - Not indexed.
 * @return {BufferGeometry}
 */
function outward( g ) {

	const p = g.attributes.position.array;
	let volume = 0;
	for ( let i = 0; i < p.length; i += 9 ) {

		volume += p[ i ] * ( p[ i + 4 ] * p[ i + 8 ] - p[ i + 5 ] * p[ i + 7 ] ) - p[ i + 1 ] * ( p[ i + 3 ] * p[ i + 8 ] - p[ i + 5 ] * p[ i + 6 ] ) + p[ i + 2 ] * ( p[ i + 3 ] * p[ i + 7 ] - p[ i + 4 ] * p[ i + 6 ] );

	}

	if ( volume >= 0 ) return g;
	const n = g.attributes.normal ? g.attributes.normal.array : null;
	for ( const a of n ? [ p, n ] : [ p ] ) {

		for ( let i = 0; i < a.length; i += 9 ) for ( let c = 0; c < 3; c ++ ) {

			const t = a[ i + 3 + c ];
			a[ i + 3 + c ] = a[ i + 6 + c ];
			a[ i + 6 + c ] = t;

		}

	}

	if ( n ) for ( let i = 0; i < n.length; i ++ ) n[ i ] = - n[ i ];
	return g;

}

/**
 * A closed solid along X through outlines of [ y, z ] points that all have the same count, with straight holes through it.
 * A chamfer is made by giving the first or last outline smaller than its neighbour.
 *
 * @param {Array<{x: number, pts: Array<Array<number>>}>} sections - In order along X.
 * @param {Array<Array<Array<number>>>} [holes] - Outlines of [ y, z ] points cut from the first section to the last.
 * @param {number} [crease=40] - Degrees.
 * @return {BufferGeometry}
 */
function solid( sections, holes = [], crease = 40 ) {

	if ( sections[ 0 ].x > sections[ sections.length - 1 ].x ) sections = sections.slice().reverse();
	if ( area( sections[ 0 ].pts ) < 0 ) sections = sections.map( ( s ) => ( { x: s.x, pts: s.pts.slice().reverse() } ) );
	holes = holes.map( ( h ) => area( h ) > 0 ? h.slice().reverse() : h );
	const pos = [], first = sections[ 0 ], last = sections[ sections.length - 1 ];
	const wall = ( x0, a, x1, b ) => {

		for ( let i = 0; i < a.length; i ++ ) {

			const j = ( i + 1 ) % a.length;
			pos.push( x0, a[ i ][ 0 ], a[ i ][ 1 ], x0, a[ j ][ 0 ], a[ j ][ 1 ], x1, b[ j ][ 0 ], b[ j ][ 1 ] );
			pos.push( x0, a[ i ][ 0 ], a[ i ][ 1 ], x1, b[ j ][ 0 ], b[ j ][ 1 ], x1, b[ i ][ 0 ], b[ i ][ 1 ] );

		}

	};

	for ( let k = 0; k + 1 < sections.length; k ++ ) wall( sections[ k ].x, sections[ k ].pts, sections[ k + 1 ].x, sections[ k + 1 ].pts );
	for ( const h of holes ) wall( first.x, h, last.x, h );
	const cap = ( s, sign ) => {

		const contour = s.pts.map( ( p ) => new Vector2( p[ 0 ], p[ 1 ] ) ), inner = holes.map( ( h ) => h.map( ( p ) => new Vector2( p[ 0 ], p[ 1 ] ) ) );
		const all = contour.concat( ...inner );
		for ( const [ a, b, c ] of ShapeUtils.triangulateShape( contour, inner ) ) {

			const A = all[ a ], B = all[ b ], C = all[ c ], facing = ( B.x - A.x ) * ( C.y - A.y ) - ( B.y - A.y ) * ( C.x - A.x );
			if ( Math.abs( facing ) < 1e-7 ) continue; // a sliver along a straight run of the outline would ink a false edge
			const [ q, r ] = facing * sign > 0 ? [ B, C ] : [ C, B ];
			pos.push( s.x, A.x, A.y, s.x, q.x, q.y, s.x, r.x, r.y );

		}

	};

	cap( first, - 1 );
	cap( last, 1 );
	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	return outward( parts.finish( g, crease ) );

}

/** An outline moved inwards by `d`, corner by corner. */
function inset( pts, d ) {

	const n = pts.length, sign = area( pts ) > 0 ? 1 : - 1;
	return pts.map( ( p, i ) => {

		const a = pts[ ( i + n - 1 ) % n ], b = pts[ ( i + 1 ) % n ];
		let ux = p[ 0 ] - a[ 0 ], uy = p[ 1 ] - a[ 1 ], vx = b[ 0 ] - p[ 0 ], vy = b[ 1 ] - p[ 1 ];
		const lu = Math.hypot( ux, uy ) || 1, lv = Math.hypot( vx, vy ) || 1;
		ux /= lu;
		uy /= lu;
		vx /= lv;
		vy /= lv;
		// inward normals of the two edges, for an anticlockwise outline
		const n1x = - uy * sign, n1y = ux * sign, n2x = - vy * sign, n2y = vx * sign;
		let mx = n1x + n2x, my = n1y + n2y;
		const lm = Math.hypot( mx, my ) || 1;
		mx /= lm;
		my /= lm;
		const k = d / Math.max( 0.3, mx * n1x + my * n1y );
		return [ p[ 0 ] + mx * k, p[ 1 ] + my * k ];

	} );

}

/** A circle of [ y, z ] points. */
function ring( r, n = 32, y = 0, z = 0 ) {

	const out = [];
	for ( let i = 0; i < n; i ++ ) out.push( [ y + r * Math.cos( i / n * TAU ), z + r * Math.sin( i / n * TAU ) ] );
	return out;

}

/** A rectangle with rounded corners as [ y, z ] points. */
function rounded( y0, y1, z0, z1, r, steps = 4 ) {

	const out = [];
	for ( const [ cy, cz, a0 ] of [[ y1 - r, z1 - r, 0 ], [ y0 + r, z1 - r, 90 ], [ y0 + r, z0 + r, 180 ], [ y1 - r, z0 + r, 270 ]] ) {

		for ( let i = 0; i <= steps; i ++ ) {

			const a = ( a0 + 90 * i / steps ) * DEG;
			out.push( [ cy + r * Math.cos( a ), cz + r * Math.sin( a ) ] );

		}

	}

	return out;

}

/** Points of an arc of [ y, z ] around ( cy, cz ), angles from +Y towards +Z. */
function arc( out, r, a0, a1, n, cy = 0, cz = 0, last = false ) {

	for ( let i = 0; i < ( last ? n + 1 : n ); i ++ ) {

		const a = a0 + ( a1 - a0 ) * i / n;
		out.push( [ cy + r * Math.cos( a ), cz + r * Math.sin( a ) ] );

	}

	return out;

}

/**
 * The cross-section of the can: a circle cut by two flats, moved in by `d`, always with the same number of points so that
 * outlines at different depths can be joined. With `slots`, the end cap's two slots at axis height are cut into the round sides.
 *
 * @param {number} [d=0]
 * @param {boolean} [slots=false]
 * @return {Array<Array<number>>} [ y, z ] points, anticlockwise from +X.
 */
function canOutline( d = 0, slots = false ) {

	const r = R_CAN - d, h = H_CAN - d, flat = Math.acos( h / r ), out = [], zc = Math.sqrt( r * r - h * h ), nf = 10, na = 18;
	const side = ( from, s ) => {

		const to = from + Math.PI - 2 * flat;
		if ( ! slots ) return arc( out, r, from, to, na );
		// the slot is 3 mm tall at axis height, open at the rim and round at its inner end, 2.6 mm in from the rim
		const open = Math.asin( 1.5 / r ), mid = from + Math.PI / 2 - flat, rim = Math.sqrt( r * r - 2.25 ), inner = R_CAN - 1.6;
		arc( out, r, from, mid - open, na / 2 );
		out.push( [ s * 1.5, s * rim ], [ s * 1.5, s * inner ] );
		for ( let i = 1; i < 6; i ++ ) {

			const a = ( s > 0 ? 0 : Math.PI ) - Math.PI * i / 6;
			out.push( [ 1.5 * Math.cos( a ), s * inner + 1.5 * Math.sin( a ) ] );

		}

		out.push( [ - s * 1.5, s * inner ], [ - s * 1.5, s * rim ] );
		return arc( out, r, mid + open, to, na / 2 );

	};

	// the flats bow out by a fraction of a micrometre, so that triangulating a face across them keeps every point and the
	// faces of pieces laid against each other still meet corner to corner
	const bow = ( i ) => 2e-4 * ( 1 - ( 2 * i / nf - 1 ) ** 2 );
	for ( let i = 0; i < nf; i ++ ) out.push( [ h + bow( i ), - zc + 2 * zc * i / nf ] ); // the top flat, towards +Z
	side( flat, 1 );
	for ( let i = 0; i < nf; i ++ ) out.push( [ - h - bow( i ), zc - 2 * zc * i / nf ] ); // the bottom flat
	side( Math.PI + flat, - 1 );
	return out;

}

/**
 * A strip of rectangular section bent along a path, such as a brush, a terminal or a tang.
 *
 * @param {Array<Array<number>>} pts - Centre line, [ x, y, z ].
 * @param {Array<number>} across - Direction of the strip's width, square to the path.
 * @param {number} width
 * @param {number} thickness
 * @return {BufferGeometry}
 */
function band( pts, across, width, thickness ) {

	const W = sculpt.unit( across ), rings = [];
	for ( let i = 0; i < pts.length; i ++ ) {

		const t = sculpt.unit( sculpt.sub( pts[ Math.min( i + 1, pts.length - 1 ) ], pts[ Math.max( i - 1, 0 ) ] ) ), N = sculpt.unit( sculpt.cross( W, t ) ), p = pts[ i ];
		const a = width / 2, b = thickness / 2;
		rings.push( [ sculpt.add( sculpt.add( p, W, a ), N, b ), sculpt.add( sculpt.add( p, W, - a ), N, b ), sculpt.add( sculpt.add( p, W, - a ), N, - b ), sculpt.add( sculpt.add( p, W, a ), N, - b ) ] );

	}

	return outward( sculpt.loft( rings, { crease: 50 } ) );

}

/** A solid of revolution about X from [ radius, x ] pairs, listed anticlockwise as for `parts.revolve`. */
function turned( profile, segments = 48 ) {

	if ( profile[ 0 ][ 0 ] > 0 ) profile = [ ...profile, profile[ 0 ] ];
	return outward( parts.revolve( profile, segments ).rotateZ( - Math.PI / 2 ) );

}

// --- parts -----------------------------------------------------------------------------------------------------------------

/**
 * One lamination of the core: three T-shaped teeth on a hub, tooth 0 pointing along +Y, as [ y, z ] points.
 *
 * @return {Array<Array<number>>}
 */
function laminationOutline() {

	const R = R_CORE, shoe = 5.0, tip = 5.3, w = FA130.core.tooth / 2, hub = 2.3, open = 1.2 / R / 2, beta = THIRD / 2 - open;
	const gamma = Math.asin( w / shoe ), out = [], at = ( r, a ) => [ r * Math.cos( a ), r * Math.sin( a ) ];
	const stem = ( phi, side, s ) => [ s * Math.cos( phi ) - side * w * Math.sin( phi ), s * Math.sin( phi ) + side * w * Math.cos( phi ) ];
	for ( let k = 0; k < 3; k ++ ) {

		const phi = k * THIRD, next = phi + THIRD;
		out.push( at( tip, phi - beta ) );
		arc( out, R, phi - beta, phi + beta, 14, 0, 0, true );
		for ( let i = 0; i < 6; i ++ ) out.push( at( tip + ( shoe - tip ) * i / 6, phi + beta - ( beta - gamma ) * i / 6 ) ); // under the shoe
		const sShoe = Math.sqrt( shoe * shoe - w * w ), sHub = Math.sqrt( hub * hub - w * w ), hubAngle = Math.asin( w / hub );
		out.push( stem( phi, 1, sShoe ) );
		arc( out, hub, phi + hubAngle, next - hubAngle, 4, 0, 0, false );
		out.push( stem( next, - 1, sHub ), stem( next, - 1, sShoe ) );
		for ( let i = 1; i < 6; i ++ ) out.push( at( shoe + ( tip - shoe ) * i / 6, next - gamma - ( beta - gamma ) * i / 6 ) );

	}

	return out;

}

/**
 * One coil around the stem of a tooth, in the tooth's own frame: the tooth along +Y, the stack along X and +Z across the
 * stem. Its section is wedge-shaped, because the turns fill the slot from the hub up to the underside of the shoe, and lines
 * on its faces follow the turns.
 *
 * @return {BufferGeometry}
 */
function coilGeometry() {

	const w = FA130.core.tooth / 2, c = 0.1, t = 1.6, s0 = 2.4, shoe = 4.9, U = w + c, A = HALF_CORE + c;
	const top = ( d ) => Math.sqrt( shoe * shoe - ( U + d ) * ( U + d ) );
	const section = [[ 0, s0 ], [ t, s0 ]];
	for ( let i = 0; i <= 5; i ++ ) section.push( [ t * ( 1 - i / 5 ), top( t * ( 1 - i / 5 ) ) ] );
	// around the stem: each corner of the rectangle u = ±U, a = ±A is rounded by the distance out from it
	const loop = [];
	for ( const [ u, a, from ] of [[ U, A, 0 ], [ - U, A, 90 ], [ - U, - A, 180 ], [ U, - A, 270 ]] ) {

		for ( let i = 0; i <= 6; i ++ ) loop.push( [ u, a, ( from + 15 * i ) * DEG ] );

	}

	const point = ( [ u, a, n ], d, s ) => [ a + d * Math.sin( n ), s, u + d * Math.cos( n ) ];
	const rings = loop.map( ( l ) => section.map( ( [ d, s ] ) => point( l, d, s ) ) );
	const g = outward( sculpt.loft( rings, { loop: true, crease: 50 } ) );
	// the turns: lines round the outer face and across the top
	const ink = [], line = ( d, s ) => {

		for ( let i = 0; i < loop.length; i ++ ) ink.push( ...point( loop[ i ], d, s ), ...point( loop[ ( i + 1 ) % loop.length ], d, s ) );

	};

	for ( let s = s0 + 0.28; s < top( t ) - 0.12; s += 0.28 ) line( t + 0.004, s );
	for ( let d = 0.25; d < t - 0.1; d += 0.3 ) line( d, top( d ) + 0.004 );
	g.userData.ink = new Float32Array( ink );
	return g;

}

/** The magnet towards +Z (`side` 1) or −Z (−1): an arc of ferrite between the core and the can, as [ y, z ] points. */
function magnetOutline( side ) {

	const half = FA130.magnet.arc / 2 * DEG, mid = side > 0 ? Math.PI / 2 : - Math.PI / 2, rIn = R_CAN - FA130.wall - 0.02, hIn = H_CAN - FA130.wall - 0.02;
	const corner = Math.acos( hIn / rIn ), out = [], outer = ( a ) => Math.min( rIn, hIn / Math.abs( Math.cos( a ) ) );
	// the outer face lies against the can, round on its side and flat under the flats
	const marks = [ mid - half, mid - Math.PI / 2 + corner, mid + Math.PI / 2 - corner, mid + half ];
	const steps = [ 4, 20, 4 ];
	for ( let k = 0; k < 3; k ++ ) for ( let i = 0; i < steps[ k ]; i ++ ) {

		const a = marks[ k ] + ( marks[ k + 1 ] - marks[ k ] ) * i / steps[ k ], r = outer( a );
		out.push( [ r * Math.cos( a ), r * Math.sin( a ) ] );

	}

	const end = outer( mid + half );
	out.push( [ end * Math.cos( mid + half ), end * Math.sin( mid + half ) ] );
	arc( out, R_MAGNET, mid + half, mid - half, 24, 0, 0, true );
	return out;

}

/** The spring clip that holds the two magnets apart along the bottom flat, as [ y, z ] points. */
function clipOutline() {

	const lo = - ( H_CAN - FA130.wall ) + FA130.clip.thickness / 2 + 0.02, end = 147.5 * DEG, face = [ Math.cos( end ), Math.sin( end ) ];
	const normal = [ - face[ 1 ], face[ 0 ] ]; // square to the magnet's end face, towards the middle
	const along = ( r, k ) => [ r * face[ 0 ] + normal[ 0 ] * k, r * face[ 1 ] + normal[ 1 ] * k ];
	const upper = along( 7.0, 0.17 ), lower = along( 7.9, 0.17 );
	const half = [ upper, lower, [ lo, lower[ 1 ] - 0.5 ], [ lo + 0.28, 0 ]];
	const pts = sculpt.filletPath( [ ...half, ...half.slice( 0, 3 ).reverse().map( ( p ) => [ p[ 0 ], - p[ 1 ] ] ) ].map( ( p ) => [ p[ 0 ], p[ 1 ], 0 ] ), 0.35 );
	const out = sculpt.stripShape( pts.map( ( p ) => [ p[ 0 ], p[ 1 ] ] ), FA130.clip.thickness ).extractPoints( 6 ).shape.map( ( v ) => [ v.x, v.y ] );
	const a = out[ 0 ], b = out[ out.length - 1 ];
	if ( Math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] ) < 1e-6 ) out.pop();
	return out;

}

/** An L-shaped tang: a strip from the segment out across the flange's back and forward round its rim, at angle `psi`. */
function tangGeometry( psi ) {

	const [ x0, x1 ] = STATIONS.flange, r = 2.95, dir = ( rr, x ) => [ x, rr * Math.cos( psi ), rr * Math.sin( psi ) ];
	const pts = sculpt.filletPath( [ dir( 1.55, x0 - 0.12 ), dir( r, x0 - 0.12 ), dir( r, x1 + 0.2 ) ], 0.25, 0.3 );
	return band( pts, [ 0, - Math.sin( psi ), Math.cos( psi ) ], 0.7, 0.2 );

}

/**
 * The model. Everything hangs from `root`; groups move apart along the shaft with `explode`, the armature turns with `pose`,
 * the coils take the colour of their currents with `paint`, and `cut` opens the motor lengthwise or across.
 *
 * @example
 * const motor = new MotorModel();
 * scene.add( motor.root );
 * motor.cut( 'along' );
 * // in draw, after the root's world matrix is current
 * motor.pose( angle ).paint( commutate( angle, amps ).coils );
 * motor.update();
 */
export class MotorModel {

	/**
	 * @param {Object} [o]
	 * @param {Object} [o.colors] - Overrides for can, cap, magnet, clip, core, coil, copper, hub, brush, terminal, shaft, bearing and washer.
	 */
	constructor( o = {} ) {

		const C = this.colors = Object.assign( {
			can: '#C9CED4', cap: '#ECE6D7', magnet: '#5B5E63', clip: '#B9BEC5', core: '#AEB3BA', coil: '#B5703F', copper: '#CB8752',
			hub: '#E4DCC8', brush: '#CDA565', terminal: '#D9DBDD', shaft: '#C3C7CC', bearing: '#B39468', washer: '#CBAE5E'
		}, o.colors );
		const small = getStage().coarsePointer ? { silhouettes: false } : {};
		const part = ( g, color, opts ) => inkedMesh( g, Object.assign( { color, cap: 'none' }, opts ) );
		const root = this.root = new Group();
		/** Every mesh by name. */
		this.meshes = {};
		/** The groups that move apart along the shaft, in the order the motor is put together. */
		this.groups = {};
		for ( const key of [ 'frontBearing', 'can', 'magnets', 'washer', 'armature', 'brushes', 'endCap', 'rearBearing' ] ) root.add( this.groups[ key ] = new Group() );
		const G = this.groups, M = this.meshes, add = ( group, name, mesh ) => {

			G[ group ].add( mesh );
			M[ name ] = mesh;
			return mesh;

		};

		// --- the can: wall, rounded front edge, front face with its hole and the boss, and the two tabs over the end cap
		const rFill = FA130.corner, rIn = FA130.corner - FA130.wall, rings = [], at = ( d, x ) => canOutline( d ).map( ( [ y, z ] ) => [ x, y, z ] );
		rings.push( at( 0, CAN_BACK ), at( 0, - rFill ) );
		for ( let i = 1; i <= 6; i ++ ) {

			const a = i / 6 * Math.PI / 2;
			rings.push( at( rFill * ( 1 - Math.cos( a ) ), - rFill + rFill * Math.sin( a ) ) );

		}

		rings.push( at( rFill + 0.5, 0 ), at( rFill + 0.5, - FA130.wall ) );
		for ( let i = 0; i <= 6; i ++ ) {

			const a = i / 6 * Math.PI / 2;
			rings.push( at( rFill - rIn * Math.sin( a ), - FA130.wall - rIn + rIn * Math.cos( a ) ) );

		}

		rings.push( at( FA130.wall, CAN_BACK ) );
		const boss = FA130.frontBoss, rb = boss.diameter / 2, rBearing = boss.bearing / 2;
		const can = [
			outward( sculpt.loft( rings, { loop: true, crease: 35 } ) ),
			solid( [ { x: - FA130.wall, pts: canOutline( rFill + 0.5 ) }, { x: 0, pts: canOutline( rFill + 0.5 ) } ], [ ring( rb, 48 ), ring( FA130.hole.diameter / 2, 16, - FA130.hole.below ) ] ),
			turned( [[ rBearing, - FA130.wall ], [ rb, - FA130.wall ], [ rb, boss.height - 0.35 ], [ rb - 0.1, boss.height - 0.1 ], [ rb - 0.35, boss.height ], [ rBearing, boss.height ]], 48 )
		];
		for ( const side of [ 1, - 1 ] ) {

			const tab = sculpt.filletPath( [[ CAN_BACK, 0, side * ( R_CAN - 0.125 ) ], [ CAP_BACK - 0.125, 0, side * ( R_CAN - 0.125 ) ], [ CAP_BACK - 0.125, 0, side * ( R_CAN - 1.6 ) ]], 0.3, 0.3 );
			can.push( band( tab, [ 0, 1, 0 ], FA130.tab.height, 0.25 ) );

		}

		add( 'can', 'can', part( electronics.fuse( can ), C.can ) );
		add( 'frontBearing', 'frontBearing', part( turned( [[ 1.0, - FA130.wall ], [ rBearing - 0.02, - FA130.wall ], [ rBearing - 0.02, boss.height ], [ 1.18, boss.height ], [ 1.0, boss.height - 0.18 ]], 40 ), C.bearing, small ) );

		// --- the magnets and their clip
		const [ m0, m1 ] = [ STATIONS.core - FA130.magnet.length / 2, STATIONS.core + FA130.magnet.length / 2 ];
		const magnet = ( side ) => {

			const pts = magnetOutline( side ), bevel = inset( pts, 0.2 );
			return solid( [ { x: m0, pts: bevel }, { x: m0 + 0.2, pts }, { x: m1 - 0.2, pts }, { x: m1, pts: bevel } ] );

		};

		add( 'magnets', 'magnets', part( parts.assemble( [ magnet( 1 ), magnet( - 1 ) ] ), C.magnet ) );
		const clip = clipOutline();
		add( 'magnets', 'clip', part( solid( [ { x: STATIONS.core - FA130.clip.width / 2, pts: clip }, { x: STATIONS.core + FA130.clip.width / 2, pts: clip } ] ), C.clip, small ) );

		// --- the armature: shaft, laminations, coils and their leads, commutator, flange and tangs
		const [ s0, s1 ] = STATIONS.shaft;
		add( 'armature', 'shaft', part( turned( [[ 0, s0 ], [ 0.85, s0 ], [ 1.0, s0 + 0.15 ], [ 1.0, s1 - 0.15 ], [ 0.85, s1 ], [ 0, s1 ]], 24 ), C.shaft ) );
		const lamination = laminationOutline(), bevel = inset( lamination, 0.06 ), pitch = FA130.core.length / FA130.core.laminations, stack = [];
		for ( let i = 0; i < FA130.core.laminations; i ++ ) {

			const x = STATIONS.core - HALF_CORE + i * pitch;
			stack.push( solid( [ { x, pts: bevel }, { x: x + 0.06, pts: lamination }, { x: x + pitch - 0.06, pts: lamination }, { x: x + pitch, pts: bevel } ], [ ring( 1.0, 20 ) ], 35 ) );

		}

		add( 'armature', 'core', part( parts.assemble( stack ), C.core ) );
		const coil = coilGeometry(), turn = new Matrix4(), shift = new Matrix4().makeTranslation( STATIONS.core, 0, 0 ), v = new Vector3();
		this.coils = [];
		for ( let k = 0; k < 3; k ++ ) {

			turn.makeRotationX( k * THIRD ).premultiply( shift );
			const g = coil.clone().applyMatrix4( turn ), leads = [], inkLines = Float32Array.from( coil.userData.ink );
			for ( let i = 0; i < inkLines.length; i += 3 ) v.fromArray( inkLines, i ).applyMatrix4( turn ).toArray( inkLines, i );
			// each end of the coil runs back to the tang of the segment on that side of its tooth
			for ( const side of [ - 1, 1 ] ) {

				const phi = k * THIRD, psi = phi + side * THIRD / 2, local = ( s, u, x ) => [ x, s * Math.cos( phi ) - u * Math.sin( phi ), s * Math.sin( phi ) + u * Math.cos( phi ) ];
				const start = local( 2.9, side * 2.4, STATIONS.core - HALF_CORE - 0.6 ), tip = [ STATIONS.flange[ 1 ] + 0.12, 2.95 * Math.cos( psi ), 2.95 * Math.sin( psi ) ];
				const middle = [ ( start[ 0 ] + tip[ 0 ] ) / 2 - 0.5, 3.4 * Math.cos( ( phi + psi ) / 2 ), 3.4 * Math.sin( ( phi + psi ) / 2 ) ];
				leads.push( outward( sculpt.sweep( sculpt.smoothPath( [ start, middle, tip ], 6 ), 0.09, { around: 6 } ) ) );

			}

			const merged = parts.assemble( [ g, ...leads ] );
			merged.userData.ink = inkLines;
			this.coils.push( add( 'armature', `coil${ k }`, part( merged, C.coil, { threshold: 55 } ) ) );

		}

		const [ c0, c1 ] = STATIONS.commutator, segs = [], gap = COMMUTATION.gap / 2;
		for ( let j = 0; j < 3; j ++ ) {

			// segment j lies between teeth j − 1 and j; its gaps line up with the teeth
			const a0 = ( j - 1 ) * THIRD + gap, a1 = j * THIRD - gap, pts = arc( [], R_COMM, a0, a1, 12, 0, 0, true );
			arc( pts, R_COMM - 0.5, a1, a0, 12, 0, 0, true );
			segs.push( solid( [ { x: c0, pts: inset( pts, 0.08 ) }, { x: c0 + 0.08, pts }, { x: c1, pts } ] ) );

		}

		add( 'armature', 'commutator', part( parts.assemble( segs ), C.copper, small ) );
		const [ f0, f1 ] = STATIONS.flange;
		add( 'armature', 'hub', part( turned( [[ 1.0, c0 - 0.2 ], [ R_COMM - 0.5, c0 - 0.2 ], [ R_COMM - 0.5, f0 ], [ 2.3, f0 ], [ 2.3, f1 - 0.15 ], [ 2.15, f1 ], [ 1.0, f1 ]], 36 ), C.hub, small ) );
		add( 'armature', 'tangs', part( parts.assemble( [ 0, 1, 2 ].map( ( j ) => tangGeometry( j * THIRD - THIRD / 2 ) ) ), C.copper, small ) );
		const washer = FA130.washer;
		add( 'washer', 'washer', part( turned( [[ 1.0, - FA130.wall - washer.thickness ], [ washer.diameter / 2, - FA130.wall - washer.thickness ], [ washer.diameter / 2, - FA130.wall - 0.02 ], [ 1.0, - FA130.wall - 0.02 ]], 36 ), C.washer, small ) );

		// --- the end cap: plug inside the can, body with the slots for the can tabs, rear wall, rear boss and terminal tower
		const cavity = rounded( - 3.0, 6.0, - 3.4, 3.4, 1.0 ), bore = ring( 1.6, 24 ), back = CAP_BACK, rear = FA130.rearBoss;
		const tower = [], towerAt = ( x, top ) => {

			const rc = Math.min( 0.5, ( top - 7.0 ) / 2 - 0.01 );
			return { x, pts: rounded( 7.0, top, - FA130.terminals.apart / 2, FA130.terminals.apart / 2, rc, 3 ) };

		};

		tower.push( towerAt( CAN_BACK + 0.27, H_CAN + FA130.terminals.height ), towerAt( back + 1.4, H_CAN + FA130.terminals.height ) );
		for ( let i = 1; i <= 8; i ++ ) {

			const a = i / 8 * Math.PI / 2;
			tower.push( towerAt( back + 1.4 - 1.4 * Math.sin( a ), H_CAN + 1.4 * Math.cos( a ) + ( i === 8 ? 0.02 : 0 ) ) );

		}

		const bossOutline = [], rr = rear.diameter / 2, notch = rear.notch / 2, flat = Math.acos( - rear.flat / rr ), top = Math.asin( notch / rr );
		arc( bossOutline, rr, top, flat, 20, 0, 0, true );
		arc( bossOutline, rr, TAU - flat, TAU - top, 20, 0, 0, true );
		arc( bossOutline, notch, - Math.PI / 2, - 3 * Math.PI / 2, 6, rr - 0.7, 0 );
		bossOutline.push( [ rr - 0.7, notch ] );
		const slot = rounded( FA130.slot.above - FA130.slot.height / 2, FA130.slot.above + FA130.slot.height / 2, - FA130.slot.width / 2, FA130.slot.width / 2, FA130.slot.height / 2 - 0.01, 3 );
		const plug = canOutline( FA130.wall + 0.05 ), body = canOutline( 0.02, true );
		add( 'endCap', 'endCap', part( electronics.fuse( [
			solid( [ { x: STATIONS.plug, pts: plug }, { x: CAN_BACK, pts: plug } ], [ cavity ] ),
			solid( [ { x: CAN_BACK, pts: body }, { x: back + 1, pts: body } ], [ cavity ] ),
			solid( [ { x: back + 1, pts: body }, { x: back, pts: body } ], [ bore ] ),
			solid( [ { x: back, pts: bossOutline }, { x: back - rear.length + 0.6, pts: bossOutline } ], [ bore ] ),
			solid( [ { x: back - rear.length + 0.6, pts: bossOutline }, { x: back - rear.length + rear.chamfer, pts: bossOutline }, { x: back - rear.length, pts: inset( bossOutline, rear.chamfer ) } ], [ bore, slot ] ),
			solid( tower )
		] ), C.cap ) );
		add( 'rearBearing', 'rearBearing', part( turned( [[ 1.0, back - rear.length ], [ 1.58, back - rear.length ], [ 1.58, back + 1.6 ], [ 1.0, back + 1.6 ]], 32 ), C.bearing, small ) );

		// --- brushes and terminals: each leaf hangs from its terminal piece, presses on one side of the commutator and is
		// forked at its tip; the terminal climbs inside the tower and leaves it as the tab outside
		const t = FA130.terminals, b = FA130.brush, xb = STATIONS.brush, contactZ = R_COMM + b.thickness / 2;
		this.brushes = [];
		this.terminals = [];
		for ( const side of [ 1, - 1 ] ) {

			const at3 = ( y, z, x = xb ) => [ x, y, side * z ];
			const leaf = sculpt.smoothPath( [ at3( 5.2, 2.5 ), at3( 2.6, 2.25 ), at3( 0.9, 1.95 ) ], 6 );
			const pieces = [ band( leaf, [ 1, 0, 0 ], b.width, b.thickness ) ];
			for ( const dx of [ - 0.5, 0.5 ] ) pieces.push( band( sculpt.smoothPath( [ at3( 0.95, 1.96, xb + dx ), at3( 0, contactZ, xb + dx ), at3( - 1.5, contactZ + 0.25, xb + dx ) ], 6 ), [ 1, 0, 0 ], 0.72, b.thickness ) );
			this.brushes.push( add( 'brushes', side > 0 ? 'brushPlus' : 'brushMinus', part( parts.assemble( pieces ), C.brush, { threshold: 60 } ) ) );
			// the terminal piece: up through the cap, out at the foot of the tower and up at the drawn tilt
			const tilt = t.tilt * DEG, foot = [ H_CAN + 0.15, t.apart / 2 ], xt = STATIONS.terminal;
			const inside = sculpt.filletPath( [ at3( 4.9, 2.62, xt + 0.9 ), at3( 6.9, 2.62, xt + 0.9 ), at3( foot[ 0 ], foot[ 1 ] - 0.4, xt + 0.9 ), at3( foot[ 0 ], foot[ 1 ] + 0.1, xt + 0.9 ) ], 0.4, 0.3 );
			const tab = [ ...rounded( 0, t.length, - t.width / 2, t.width / 2, 0.5, 3 ) ], hole = rounded( t.length - 1.7, t.length - 0.7, - 0.45, 0.45, 0.44, 3 );
			const flatTab = solid( [ { x: - 0.15, pts: tab }, { x: 0.15, pts: tab } ], [ hole ] );
			// lay the tab: its length along the tilted outward direction, its width along the shaft, its thickness square to both
			const D = [ 0, Math.sin( tilt ), side * Math.cos( tilt ) ], N = sculpt.cross( D, [ 1, 0, 0 ] ), place = new Matrix4().makeBasis( new Vector3( ...N ), new Vector3( ...D ), new Vector3( 1, 0, 0 ) );
			place.setPosition( xt, foot[ 0 ], side * ( foot[ 1 ] + 0.1 ) );
			this.terminals.push( add( 'brushes', side > 0 ? 'terminalPlus' : 'terminalMinus', part( parts.assemble( [ outward( flatTab.applyMatrix4( place ) ), band( inside, [ 1, 0, 0 ], 3.8, 0.3 ) ] ), C.terminal, small ) ) );

		}

		/** Where each brush touches the commutator, (+) first, in model coordinates. */
		this.contacts = [ new Vector3( xb, 0, R_COMM ), new Vector3( xb, 0, - R_COMM ) ];
		/** The middle of each magnet's inner face, its direction into the gap and its pole: the +Z magnet's face is north. */
		this.magnetFaces = [
			{ centre: new Vector3( STATIONS.core, 0, R_MAGNET ), normal: new Vector3( 0, 0, - 1 ), pole: 'N' },
			{ centre: new Vector3( STATIONS.core, 0, - R_MAGNET ), normal: new Vector3( 0, 0, 1 ), pole: 'S' }
		];
		/** The middle of the motor between its shaft tips, and the radius of the ball around it from there, for framing. */
		this.centre = new Vector3( FA130.front - FA130.length / 2, 0, 0 );
		this.extent = radius( root, this.centre );
		this.angle = 0;
		this.exploded = 0;
		this.mode = 'none';

		/** The cut, made on the first call to `cut`; it adds large cap planes to `root`, so measure the model before that. */
		this.section = null;
		this._base = { coil: new Color( C.coil ), brush: new Color( C.brush ) };
		this._hot = { plus: new Color(), minus: new Color(), brush: new Color() };
		this._shown = new Color();

	}

	/**
	 * Shows or hides groups of parts: frontBearing, can, magnets, washer, armature, brushes, endCap, rearBearing, or any mesh
	 * by its name in `meshes` (can, magnets, clip, shaft, core, coil0, coil1, coil2, commutator, hub, tangs, washer, endCap,
	 * frontBearing, rearBearing, brushPlus, brushMinus, terminalPlus, terminalMinus).
	 *
	 * @param {Object<string, boolean>} flags
	 * @return {MotorModel}
	 */
	show( flags ) {

		for ( const key of Object.keys( flags ) ) {

			const target = this.groups[ key ] || this.meshes[ key ];
			if ( target ) target.visible = flags[ key ];

		}

		return this;

	}

	/**
	 * Takes the motor apart along the shaft, in the order it is put together: the front bearing, the can, the magnets with
	 * their clip, the washer, the armature (which stays where it is), the brushes with the terminals, the end cap and the rear
	 * bearing.
	 *
	 * @param {number} t - 0 assembled, 1 fully apart.
	 * @return {MotorModel}
	 */
	explode( t ) {

		this.exploded = t;
		for ( const key of Object.keys( APART ) ) this.groups[ key ].position.x = APART[ key ] * t;
		return this;

	}

	/**
	 * Opens the motor with a section through the axis.
	 *
	 * @param {boolean|'none'|'along'|'side'|'across'} [mode='along'] - 'along' is the plane through the axis and the brushes,
	 *     keeping the half with the terminals; 'side' the upright plane through the axis, keeping the −Z half; 'across' a plane
	 *     square to the shaft, keeping the rear part; true means 'along' and false 'none'.
	 * @param {number} [at] - For 'across', where along the shaft; the middle of the core by default.
	 * @return {MotorModel}
	 */
	cut( mode = 'along', at = STATIONS.core ) {

		if ( mode === true ) mode = 'along';
		if ( mode === false ) mode = 'none';
		this.mode = mode;
		if ( this.section === null ) {

			if ( mode === 'none' ) return this;
			this.section = new Section( this.root );
			for ( const [ name, angle, spacing ] of HATCH ) this.section.add( this.meshes[ name ], { angle, spacing } );

		}

		const plane = this.section.local;
		this.section.enabled = mode !== 'none';
		if ( mode === 'along' ) plane.set( _n.set( 0, 1, 0 ), 0 );
		else if ( mode === 'side' ) plane.set( _n.set( 0, 0, - 1 ), 0 );
		else plane.set( _n.set( - 1, 0, 0 ), at );
		return this;

	}

	/**
	 * Turns the armature and the commutator with it.
	 *
	 * @param {number} angle - Radians about +X, anticlockwise seen from the shaft's output end; at 0 tooth 0 points up.
	 * @return {MotorModel}
	 */
	pose( angle ) {

		this.angle = angle;
		this.groups.armature.rotation.x = angle;
		return this;

	}

	/**
	 * Colours each coil by the current in it, one way red and the other blue, deeper as it grows, and the brushes orange by
	 * the current through them. Creates nothing.
	 *
	 * @param {ArrayLike<number>} currents - Of coils 0, 1 and 2, A, as `commutate` gives them.
	 * @param {Object} [o]
	 * @param {number} [o.scale=1.4] - The current that shows at full colour.
	 * @param {number} [o.brush=0] - The current through the brushes, A.
	 * @return {MotorModel}
	 */
	paint( currents, { scale = 1.4, brush = 0 } = {} ) {

		const P = palette(), H = this._hot, shown = this._shown;
		H.plus.set( P.c5 );
		H.minus.set( P.c3 );
		H.brush.set( P.c1 );
		for ( let k = 0; k < 3; k ++ ) {

			const i = currents[ k ], level = Math.sqrt( Math.min( 1, Math.abs( i ) / scale ) );
			shown.copy( this._base.coil ).lerp( i >= 0 ? H.plus : H.minus, level );
			recolor( this.coils[ k ], shown );

		}

		const level = Math.pow( Math.min( 1, Math.abs( brush ) / scale ), 0.6 );
		shown.copy( this._base.brush ).lerp( H.brush, level * 0.9 );
		for ( const b of this.brushes ) recolor( b, shown );
		return this;

	}

	/**
	 * The middle of segment j's copper face at the armature's present angle, in model coordinates.
	 *
	 * @param {number} j
	 * @param {Vector3} [out]
	 * @return {Vector3}
	 */
	segment( j, out = new Vector3() ) {

		const a = this.angle + j * THIRD - THIRD / 2;
		return out.set( ( STATIONS.commutator[ 0 ] + STATIONS.commutator[ 1 ] ) / 2, R_COMM * Math.cos( a ), R_COMM * Math.sin( a ) );

	}

	/**
	 * The middle of tooth k's face, under coil k, at the armature's present angle, in model coordinates.
	 *
	 * @param {number} k
	 * @param {Vector3} [out]
	 * @return {Vector3}
	 */
	tooth( k, out = new Vector3() ) {

		const a = this.angle + k * THIRD;
		return out.set( STATIONS.core, R_CORE * Math.cos( a ), R_CORE * Math.sin( a ) );

	}

	/** Moves the cut with the model. Call after the root's world matrix is up to date. */
	update() {

		if ( this.section ) this.section.update();
		return this;

	}

}

/** Each part that the cut opens, with the angle and spacing of its hatching, alternated between parts that touch. */
const HATCH = [[ 'can', 45, 0.7 ], [ 'endCap', - 45, 0.9 ], [ 'magnets', - 45, 0.9 ], [ 'clip', 45, 0.4 ], [ 'shaft', - 45, 0.5 ], [ 'core', 45, 0.6 ],
	[ 'coil0', - 45, 0.45 ], [ 'coil1', - 45, 0.45 ], [ 'coil2', - 45, 0.45 ], [ 'commutator', 45, 0.4 ], [ 'hub', - 45, 0.4 ], [ 'tangs', 45, 0.3 ],
	[ 'frontBearing', 45, 0.4 ], [ 'rearBearing', - 45, 0.4 ], [ 'washer', 45, 0.3 ], [ 'brushPlus', 45, 0.3 ], [ 'brushMinus', 45, 0.3 ], [ 'terminalPlus', - 45, 0.3 ], [ 'terminalMinus', - 45, 0.3 ]];

/** How far each group moves along the shaft when the motor is fully taken apart, mm. */
export const APART = { frontBearing: 45, can: 40, magnets: 20, washer: 2.5, armature: 0, brushes: - 11, endCap: - 16.5, rearBearing: - 21.5 };

const _n = /*@__PURE__*/ new Vector3(), _p = /*@__PURE__*/ new Vector3();

/** Radius of the ball around everything under `object` from `centre`, in the object's own coordinates. */
function radius( object, centre ) {

	let r = 0;
	object.updateMatrixWorld( true );
	object.traverse( ( o ) => {

		if ( ! o.isMesh || o.isLineSegments2 || ! o.geometry.attributes.position ) return;
		const p = o.geometry.attributes.position;
		for ( let i = 0; i < p.count; i ++ ) r = Math.max( r, _p.fromBufferAttribute( p, i ).applyMatrix4( o.matrixWorld ).distanceTo( centre ) );

	} );
	return r;

}
