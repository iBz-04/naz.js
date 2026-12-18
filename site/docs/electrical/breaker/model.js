// The Siemens SENTRON 5SL6116-6, a one-pole miniature circuit breaker of characteristic B for 16 amps, as one object that every
// chapter of the breaker article starts from, together with its published ratings, its tripping rules and bands, and the
// models of its slow and fast trips.
//
// The outside is built from the maker's dimension drawing and front photographs. Inside, the maker names the parts and their
// order and shows them in one cutaway rendering, so their places and sizes are measured from that rendering (about 2 mm near
// the front and 3 mm further back) and every such value below says so; the few that no source gives, such as wall thickness,
// spring geometry and the contact gap, are assumed and say so.
//
// Millimetres. The breaker lies on its back on the rail: X runs along its 90 mm length from the end of terminal 2, the coil's
// side, which is the lower end when it hangs in a consumer unit, to the end of terminal 1; Z is up from the face that rests
// on the rail towards the handle; Y is across its 17.5 mm width with the case halves meeting at y = 0. Seen from the front,
// with terminal 1 at the top, +Y is on the left.
import {
	BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, MeshBasicMaterial,
	ShapeUtils, Vector2, Vector3
} from 'naz.js';
import { HeadlightMaterial, electronics, getStage, inkedMesh, lettering, parts, recolor, sculpt, smoothstep } from 'naz.js/explain';

const DEG = Math.PI / 180, TAU = Math.PI * 2;

// --- facts ---------------------------------------------------------------------------------------------------------------

/**
 * The published ratings of the 5SL6116-6, all printed by the maker (data sheet and configuration manual).
 */
export const RATINGS = {
	order: '5SL6116-6',
	poles: 1,
	characteristic: 'B',
	rated: 16, // A at the 30 °C reference
	ratedAt40: 15.23, // A at 40 °C
	breaking: 6000, // A, Icn to IEC 60898-1 and Icu to IEC 60947-2
	energyClass: 3,
	volts: 230, // V AC, line to neutral; 400 V between lines
	voltsMax: 440,
	frequency: 50,
	resistance: 7.6e-3, // Ω per pole, hot
	loss: 1.9, // W per pole at 16 A
	weight: 115, // g
	life: 20000, // operations
	length: 90, width: 17.5, pitch: 18, depth: 76, mounting: 70, shoulder: 44, front: 45, clip: 6 // mm, drawing
};

/**
 * Sizes of the breaker in millimetres with where each comes from: "drawing" is printed on the maker's dimension drawing,
 * "measured" is read off the drawing where it has no dimension, off the maker's front photographs, or off the maker's
 * cutaway rendering, with the error given; "assumed" has no published value.
 */
export const MCB = {
	length: 90, width: 17.5, // drawing
	shoulder: 44, // rail face to the front of the terminal blocks, drawing
	face: 64, // rail face to the front of the raised cover, measured on the drawing, ±1 (its 70 is taken to the handle's tip)
	cover: [ 22.5, 67.5 ], // the raised front, 45 tall and centred, drawing
	clip: 6, // drawing
	back: [ 17.7, 25.5, 63.2, 70.1 ], // where the back steps and slants along X, measured on the drawing, ±0.5
	hook: [ 60.6, - 3.3 ], // tip of the fixed rail hook, measured on the drawing, ±0.5
	rail: { centre: 45, width: 35 }, // centre measured on the drawing, ±1; the width is the standard top-hat rail's
	pivot: [ 33.4, 62.9 ], // handle pivot, the centre of the round cheeks on the drawing, ±0.5 (the cutaway gives 35, 64, ±3)
	cheek: 6.6, // radius of the cheeks either side of the handle, measured on the drawing, ±0.3
	slot: 8.3, // width of the handle slot, measured on the front photograph and drawing, ±0.3
	grip: { width: 14.9, length: 5.9, swing: 51.6 }, // measured on the photograph and drawing; swing each side of upright, degrees, measured for off, assumed mirrored for on
	screws: [ 8.4, 82.4 ], // terminal screws 2 and 1 from the drawing's front view, ±0.5
	screwHole: 3.1, // radius of the opening over each screw, measured on the photograph, ±0.3
	wall: 1.5, side: 1.5, // assumed wall thicknesses
	entry: [ 12, 22 ], // wire entry in the end faces, Z, assumed around the measured cage
	coil: { from: 30.1, to: 44.9, axis: 39, outer: 11, turns: 7, wire: [ 1.6, 1.7 ] }, // measured from the cutaway, ±2; turns counted; wire section assumed
	plunger: { from: 23, to: 37, radius: 3.0, stroke: 2.0 }, // visible end and radius measured from the cutaway, ±2; length and stroke assumed
	chute: { from: 25, to: 48, plates: 13, first: 5.5, pitch: 1.9, thickness: 1.0, half: 6.0 }, // count, length and pitch measured from the cutaway; thickness and width assumed
	contact: [ 51.0, 28.7 ], // where the contacts touch, measured from the cutaway, ±3
	bimetal: { x: 68.4, foot: 8, clamp: 13, tip: 43, width: 5, thickness: 0.8 }, // place measured from the cutaway, ±3; section is the stand-in strip, assumed
	cage: { from: 4.4, to: 15, z: [ 8, 26 ], half: 4.5 }, // terminal 2 cage measured from the cutaway, ±2; its width assumed
	opening: 20, // degrees the contact carrier turns to open, assumed for a gap of about 5 mm
	carrier: [ 58.5, 41.5 ], // pivot of the contact carrier, assumed inside the measured latch plate
	latch: [ 62.5, 49.5 ] // pivot of the latch, assumed
};

/** The rivets that hold the case halves together, [ x, z ], measured from the cutaway rendering, ±3. */
export const RIVETS = [[ 17.6, 40.8 ], [ 27.7, 52.1 ], [ 12.6, 1.1 ], [ 78.1, 4.9 ], [ 74.3, 40.8 ], [ 65.5, 61.0 ]];

/**
 * The tripping rules of IEC 60898-1 as the maker prints them, in multiples of the rated current, and the instantaneous
 * (magnetic) range of each characteristic: below the first multiple it must hold for at least 0.1 s, at the second it must
 * trip within 0.1 s.
 */
export const RULES = {
	reference: 30, // °C
	noTrip: 1.13, // must not trip within an hour
	trip: 1.45, // must trip within an hour
	window: { multiple: 2.55, from: 1, to: 60 }, // must trip between 1 s and 60 s
	magnetic: { A: [ 2, 3 ], B: [ 3, 5 ], C: [ 5, 10 ], D: [ 10, 20 ] },
	ambient: [[ 30, 1 ], [ 40, 0.952 ]] // rated current factor at the ambient temperature, °C
};

/**
 * The B, C and D tripping bands read by computer off the maker's vector curves (about 5 % in time and 2 % in current): for
 * each multiple of the rated current, the shortest and the longest time to trip in seconds. A longest time of 3,600 means
 * "at least an hour", and a shortest time of 0 means "under 0.01 s".
 */
export const BANDS = {
	multiples: [ 1.13, 1.2, 1.3, 1.45, 1.6, 1.8, 2, 2.55, 2.9, 3.2, 4, 4.9, 5.5, 8, 9.8, 11, 16, 19.5, 22 ],
	B: [[ 816, 3600 ], [ 343, 3600 ], [ 152, 3600 ], [ 70, 946 ], [ 40, 340 ], [ 23, 162 ], [ 15, 93 ], [ 7.0, 42 ], [ 4.0, 29 ], [ 0.011, 21 ], [ 0.010, 12 ], [ 0.010, 8.3 ], [ 0.010, 0.012 ], [ 0, 0.01 ], [ 0, 0.01 ], [ 0, 0.01 ], [ 0, 0.01 ], [ 0, 0.01 ], [ 0, 0.01 ]],
	C: [[ 1690, 3600 ], [ 490, 3600 ], [ 195, 3600 ], [ 81, 1650 ], [ 44, 490 ], [ 25, 182 ], [ 16, 95 ], [ 8.0, 46 ], [ 5.7, 33 ], [ 4.5, 25 ], [ 2.6, 14 ], [ 1.5, 9.5 ], [ 0.011, 7.4 ], [ 0.010, 3.7 ], [ 0.010, 2.4 ], [ 0.010, 0.012 ], [ 0, 0.01 ], [ 0, 0.01 ], [ 0, 0.01 ]],
	D: [[ 1390, 3600 ], [ 450, 3600 ], [ 186, 3600 ], [ 82, 1540 ], [ 48, 445 ], [ 29, 187 ], [ 20, 116 ], [ 10.8, 61 ], [ 8.1, 44 ], [ 6.5, 35 ], [ 4.0, 20 ], [ 2.6, 13 ], [ 2.0, 10 ], [ 1.0, 5.1 ], [ 0.016, 3.4 ], [ 0.011, 2.7 ], [ 0.010, 1.3 ], [ 0.010, 0.97 ], [ 0.010, 0.012 ]]
};

/**
 * The model of the slow trip, fitted to the B band and not a maker's value: the bimetal warms as a first-order system whose
 * steady rise grows as the square of the current, and it trips when it reaches the rise that `limit` times the rated current
 * would just reach; `tau` is fitted to the middle of the band at 2.55 times the rated current (the geometric mean of 7 and
 * 42 s).
 */
export const THERMAL = { limit: 1.3, tau: 57 };

/**
 * The model of the fast trip. The coil has 7 turns (counted); the current at which it pulls the plunger in is fixed for the
 * model at the middle of each characteristic's band, which is assumed, and the trip then takes `time`, the lower edge of the
 * maker's bands.
 */
export const MAGNETIC = { turns: 7, pickup: { A: 2.5, B: 4, C: 7.5, D: 15 }, time: 0.01 };

/**
 * A stand-in for the unpublished bimetal: a strip of a common thermostatic bimetal (36 % nickel against a nickel-manganese
 * steel) whose maker publishes its specific deflection `a` (per kelvin), curvature `k`, resistivity `rho` (Ω mm²/m) and
 * modulus, cut to an assumed 30 × 5 × 0.8 mm so that its resistance is most of the breaker's 7.6 mΩ. `tripRise` is the
 * temperature rise in kelvin at which it trips, assumed so that it warms by a few tens of kelvin at the rated current.
 */
export const BIMETAL = { a: 15.6e-6, k: 28.5e-6, rho: 0.78, modulus: 170e9, length: 30, width: 5, thickness: 0.8, tripRise: 60 };

/**
 * Let-through of the 5SL6 B16 in a short circuit, read off the maker's curves: [ prospective current A, peak A ] and
 * [ prospective current A, I²t in A²s ].
 */
export const LET_THROUGH = {
	peak: [[ 1000, 1200 ], [ 3000, 2750 ], [ 5000, 3750 ], [ 6000, 4200 ]],
	energy: [[ 200, 395 ], [ 500, 1200 ], [ 1000, 2840 ], [ 1500, 4680 ], [ 2000, 6630 ], [ 3000, 10400 ], [ 4000, 14400 ], [ 5000, 18500 ], [ 6000, 22300 ]]
};

/** Internal resistance (mΩ) and power loss (W) per pole of the 5SL3 and 5SL6 at each rated current, as the maker prints them. */
export const RESISTANCE = {
	rated: [ 6, 10, 13, 16, 20, 25, 32, 40, 50, 63 ],
	B: [[ 23.3, 0.8 ], [ 14.9, 1.5 ], [ 11.0, 1.9 ], [ 7.6, 1.9 ], [ 5.2, 2.1 ], [ 4.0, 2.5 ], [ 2.3, 2.4 ], [ 2.1, 3.4 ], [ 1.5, 3.8 ], [ 1.4, 5.4 ]],
	C: [[ 17.1, 0.6 ], [ 12.1, 1.2 ], [ 10.6, 1.8 ], [ 6.6, 1.7 ], [ 5.1, 2.0 ], [ 3.7, 2.3 ], [ 2.4, 2.5 ], [ 2.1, 3.3 ], [ 1.4, 3.5 ], [ 1.1, 4.4 ]]
};

/**
 * Time the fitted thermal model takes to trip from cold, t = tau ln( x / ( x − 1 ) ) with x = ( I / ( limit In ) )².
 *
 * @param {number} multiple - Current as a multiple of the rated current.
 * @param {number} [from=0] - Where the bimetal starts, as a share of its trip rise (0 cold).
 * @return {number} Seconds, or Infinity if it never trips.
 */
export function thermalTime( multiple, from = 0 ) {

	const x = ( multiple / THERMAL.limit ) ** 2;
	if ( from >= 1 ) return 0;
	if ( x <= 1 ) return Infinity;
	return THERMAL.tau * Math.log( ( x - from ) / ( x - 1 ) );

}

/**
 * Time the model breaker takes to trip: the magnetic trip at or above the pick-up of its characteristic, the thermal trip
 * below.
 *
 * @param {number} multiple - Current as a multiple of the rated current.
 * @param {'A'|'B'|'C'|'D'} [kind='B']
 * @param {{time: number, by: string}} [out]
 * @return {{time: number, by: string}} Seconds, and 'coil', 'bimetal' or 'none'.
 */
export function tripTime( multiple, kind = 'B', out = { time: 0, by: 'none' } ) {

	if ( multiple >= MAGNETIC.pickup[ kind ] ) {

		out.time = MAGNETIC.time;
		out.by = 'coil';
		return out;

	}

	out.time = thermalTime( multiple );
	out.by = out.time === Infinity ? 'none' : 'bimetal';
	return out;

}

/**
 * The shortest and longest trip time of a characteristic's band at a current, interpolated on logarithmic axes between the
 * rows of `BANDS`. Below the first row the band is "at least an hour", beyond the last "under 0.01 s".
 *
 * @param {number} multiple
 * @param {'B'|'C'|'D'} [kind='B']
 * @param {{lo: number, hi: number}} [out]
 * @return {{lo: number, hi: number}} Seconds; a `lo` of 0 means under 0.01 s.
 */
export function tripBand( multiple, kind = 'B', out = { lo: 0, hi: 0 } ) {

	const m = BANDS.multiples, rows = BANDS[ kind ];
	if ( multiple <= m[ 0 ] ) {

		out.lo = multiple < 1.13 ? Infinity : rows[ 0 ][ 0 ];
		out.hi = Infinity;
		return out;

	}

	let i = 0;
	while ( i < m.length - 2 && m[ i + 1 ] < multiple ) i ++;
	const t = Math.min( 1, Math.log( multiple / m[ i ] ) / Math.log( m[ i + 1 ] / m[ i ] ) );
	const lerp = ( a, b ) => a <= 0 || b <= 0 ? ( t < 0.5 ? a : b ) : Math.exp( Math.log( a ) + ( Math.log( b ) - Math.log( a ) ) * t );
	out.lo = lerp( rows[ i ][ 0 ], rows[ i + 1 ][ 0 ] );
	out.hi = lerp( rows[ i ][ 1 ], rows[ i + 1 ][ 1 ] );
	return out;

}

/**
 * Advances the fitted thermal model by one step: the bimetal's rise, as a share of its trip rise, relaxes towards
 * ( I / ( limit In ) )² with time constant tau. Call it from a figure's fixed step; it trips when `rise` reaches 1.
 *
 * @param {{rise: number}} state - Changed in place.
 * @param {number} multiple - Current as a multiple of the rated current (0 while the contacts are open).
 * @param {number} dt - Seconds of the breaker's time.
 * @return {boolean} True once the bimetal has bent far enough to trip.
 */
export function heat( state, multiple, dt ) {

	const x = ( multiple / THERMAL.limit ) ** 2;
	state.rise += ( x - state.rise ) * ( 1 - Math.exp( - dt / THERMAL.tau ) );
	return state.rise >= 1;

}

/**
 * Tip deflection of the stand-in bimetal for a temperature rise, A = a ΔT L² / s.
 *
 * @param {number} rise - Kelvin.
 * @return {number} Millimetres.
 */
export function deflection( rise ) {

	return BIMETAL.a * rise * BIMETAL.length ** 2 / BIMETAL.thickness;

}

/** Resistance of the stand-in bimetal strip, Ω: 0.78 Ω mm²/m × 30 mm / ( 5 × 0.8 mm² ) = 5.9 mΩ. */
export const BIMETAL_RESISTANCE = BIMETAL.rho * 1e-3 * BIMETAL.length / ( BIMETAL.width * BIMETAL.thickness );

/** Ampere-turns of the coil at a current in amps. */
export const ampereTurns = ( amps ) => MAGNETIC.turns * amps;

/**
 * Pull on the plunger, F = ( N I )² μ0 A / ( 2 g² ), for the plunger's measured face and an air gap that no source gives.
 *
 * @param {number} amps
 * @param {number} [gap=2] - Millimetres, assumed.
 * @return {number} Newtons.
 */
export function plungerForce( amps, gap = 2 ) {

	const area = Math.PI * ( MCB.plunger.radius * 1e-3 ) ** 2, g = gap * 1e-3;
	return ( MAGNETIC.turns * amps ) ** 2 * 4e-7 * Math.PI * area / ( 2 * g * g );

}

/** The spring force that holds the plunger until the pick-up current of a characteristic, N, calibrated with `plungerForce`. */
export const plungerSpring = ( kind = 'B', gap = 2 ) => plungerForce( MAGNETIC.pickup[ kind ] * RATINGS.rated, gap );

// --- construction helpers ----------------------------------------------------------------------------------------------------

/** Signed area of an outline of [ u, v ] points; positive when it runs anticlockwise. */
function area( pts ) {

	let a = 0;
	for ( let i = 0; i < pts.length; i ++ ) {

		const p = pts[ i ], q = pts[ ( i + 1 ) % pts.length ];
		a += p[ 0 ] * q[ 1 ] - q[ 0 ] * p[ 1 ];

	}

	return a / 2;

}

/**
 * Turns a triangle soup inside out if its faces look inwards, so that every solid made here faces outwards whatever order its
 * outlines were listed in.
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

/** Leaves out points that repeat the one before, which would give a triangulation zero-length edges. */
function distinct( pts ) {

	const out = [];
	for ( const p of pts ) {

		const q = out[ out.length - 1 ];
		if ( ! q || Math.hypot( p[ 0 ] - q[ 0 ], p[ 1 ] - q[ 1 ] ) > 1e-4 ) out.push( p );

	}

	const a = out[ 0 ], b = out[ out.length - 1 ];
	if ( out.length > 1 && Math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] ) < 1e-4 ) out.pop();
	return out;

}

/**
 * A closed solid along the native X axis through outlines of [ y, z ] points that all have the same count, with straight
 * holes through it. A chamfer is made by giving the first or last outline smaller than its neighbour.
 *
 * @param {Array<{x: number, pts: Array<Array<number>>}>} sections
 * @param {Array<Array<Array<number>>>} [holes]
 * @param {number} [crease=40]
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
			if ( Math.abs( facing ) < 1e-7 ) continue;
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
		const n1x = - uy * sign, n1y = ux * sign, n2x = - vy * sign, n2y = vx * sign;
		let mx = n1x + n2x, my = n1y + n2y;
		const lm = Math.hypot( mx, my ) || 1;
		mx /= lm;
		my /= lm;
		const k = d / Math.max( 0.3, mx * n1x + my * n1y );
		return [ p[ 0 ] + mx * k, p[ 1 ] + my * k ];

	} );

}

/** How each axis of a slab maps the native frame of `solid`: X along the axis, the outline in the other two. */
const AXES = {
	x: new Matrix4(), // outline ( y, z )
	y: new Matrix4().set( 0, 1, 0, 0, - 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1 ), // outline ( x, z ), native X is −y
	z: new Matrix4().set( 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1 ) // outline ( x, y )
};

/**
 * A straight solid between two planes square to an axis, with straight holes, and chamfered on either face.
 *
 * @param {'x'|'y'|'z'} axis
 * @param {Array<Array<number>>} pts - Outline in the other two axes, in the order ( y, z ) for X, ( x, z ) for Y and ( x, y ) for Z.
 * @param {number} a0
 * @param {number} a1
 * @param {Object} [o]
 * @param {Array<Array<Array<number>>>} [o.holes]
 * @param {number} [o.bevel0=0] - Chamfer at a0.
 * @param {number} [o.bevel1=0] - Chamfer at a1.
 * @param {number} [o.crease=40]
 * @return {BufferGeometry}
 */
function slab( axis, pts, a0, a1, { holes = [], bevel0 = 0, bevel1 = 0, crease = 40, steps = 1 } = {} ) {

	if ( a0 > a1 ) {

		[ a0, a1 ] = [ a1, a0 ];
		[ bevel0, bevel1 ] = [ bevel1, bevel0 ];

	}

	pts = distinct( pts );
	const at = ( a ) => axis === 'y' ? - a : a, sec = [];
	if ( bevel0 > 0 ) sec.push( { x: at( a0 ), pts: inset( pts, bevel0 ) }, { x: at( a0 + bevel0 ), pts } );
	else sec.push( { x: at( a0 ), pts } );
	for ( let i = 1; i < steps; i ++ ) sec.push( { x: at( a0 + bevel0 + ( a1 - bevel1 - a0 - bevel0 ) * i / steps ), pts } );
	if ( bevel1 > 0 ) sec.push( { x: at( a1 - bevel1 ), pts }, { x: at( a1 ), pts: inset( pts, bevel1 ) } );
	else sec.push( { x: at( a1 ), pts } );
	return solid( sec, holes, crease ).applyMatrix4( AXES[ axis ] );

}

/**
 * Rounds the corners of a closed outline. Each corner is [ u, v, radius ]; a radius of 0 or none leaves it sharp.
 *
 * @param {Array<Array<number>>} corners
 * @param {number} [steps=5]
 * @return {Array<Array<number>>}
 */
function fillet( corners, steps = 5 ) {

	const out = [], n = corners.length;
	for ( let i = 0; i < n; i ++ ) out.push( ...corner( corners[ ( i + n - 1 ) % n ], corners[ i ], corners[ ( i + 1 ) % n ], steps ).pts );
	return out;

}

/**
 * The arc that rounds one corner, between its neighbours `a` and `b`.
 *
 * @param {Array<number>} a
 * @param {Array<number>} p - [ u, v, radius ].
 * @param {Array<number>} b
 * @param {number} steps
 * @return {{pts: Array<Array<number>>, centre: ?Array<number>, radius: number}}
 */
function corner( a, p, b, steps ) {

	const [ px, pz, r = 0 ] = p;
	if ( r <= 0 ) return { pts: [[ px, pz ]], centre: null, radius: 0 };
	let ux = a[ 0 ] - px, uz = a[ 1 ] - pz, vx = b[ 0 ] - px, vz = b[ 1 ] - pz;
	const lu = Math.hypot( ux, uz ), lv = Math.hypot( vx, vz );
	ux /= lu;
	uz /= lu;
	vx /= lv;
	vz /= lv;
	const phi = Math.acos( Math.max( - 1, Math.min( 1, ux * vx + uz * vz ) ) );
	if ( phi > Math.PI - 1e-3 ) return { pts: [[ px, pz ]], centre: null, radius: 0 };
	const t = Math.min( r / Math.tan( phi / 2 ), lu * 0.5, lv * 0.5 ), rr = t * Math.tan( phi / 2 );
	const bx = ux + vx, bz = uz + vz, lb = Math.hypot( bx, bz ), d = rr / Math.sin( phi / 2 );
	const cx = px + bx / lb * d, cz = pz + bz / lb * d;
	const a0 = Math.atan2( pz + uz * t - cz, px + ux * t - cx );
	let da = Math.atan2( pz + vz * t - cz, px + vx * t - cx ) - a0;
	while ( da > Math.PI ) da -= TAU;
	while ( da < - Math.PI ) da += TAU;
	const pts = [];
	for ( let k = 0; k <= steps; k ++ ) pts.push( [ cx + rr * Math.cos( a0 + da * k / steps ), cz + rr * Math.sin( a0 + da * k / steps ) ] );
	return { pts, centre: [ cx, cz ], radius: rr };

}

/** A circle of [ u, v ] points. */
function ring( r, n = 24, u = 0, v = 0 ) {

	const out = [];
	for ( let i = 0; i < n; i ++ ) out.push( [ u + r * Math.cos( i / n * TAU ), v + r * Math.sin( i / n * TAU ) ] );
	return out;

}

/** A rectangle with rounded corners as [ u, v ] points. */
const box = ( u0, u1, v0, v1, r = 0, steps = 3 ) => fillet( [[ u0, v0, r ], [ u1, v0, r ], [ u1, v1, r ], [ u0, v1, r ]], steps );

/**
 * A strip of rectangular section bent along a path, such as a copper connection, an arc runner or the contact arm.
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

/** A solid of revolution about the Y axis from [ radius, y ] pairs, moved to ( x, z ). */
function aboutY( profile, x, z, segments = 32 ) {

	if ( profile[ 0 ][ 0 ] > 0 ) profile = [ ...profile, profile[ 0 ] ];
	return outward( parts.revolve( profile, segments ).translate( x, 0, z ) );

}

/** A solid of revolution about the Z axis from [ radius, z ] pairs, moved to ( x, y ). */
function aboutZ( profile, x, y = 0, segments = 32 ) {

	if ( profile[ 0 ][ 0 ] > 0 ) profile = [ ...profile, profile[ 0 ] ];
	return outward( parts.revolve( profile, segments ).rotateX( Math.PI / 2 ).translate( x, y, 0 ) );

}

/** A solid of revolution about the X axis from [ radius, x ] pairs, on the line y = 0, z = `z`. */
function aboutX( profile, z, segments = 32 ) {

	if ( profile[ 0 ][ 0 ] > 0 ) profile = [ ...profile, profile[ 0 ] ];
	return outward( parts.revolve( profile, segments ).rotateZ( - Math.PI / 2 ).translate( 0, 0, z ) );

}

/**
 * Splits lines of flat [ u, v ] pairs where they cross u = 0, keeping the parts on the side of `sign`, so that printing that
 * runs across both case halves can go with each half.
 *
 * @param {Array<Array<number>>} lines
 * @param {number} sign
 * @return {Array<Array<number>>}
 */
function clipLines( lines, sign ) {

	const out = [];
	for ( const line of lines ) {

		let run = [];
		for ( let i = 0; i < line.length; i += 2 ) {

			const u = line[ i ], v = line[ i + 1 ], inside = u * sign >= 0;
			if ( i > 0 ) {

				const pu = line[ i - 2 ], pv = line[ i - 1 ], was = pu * sign >= 0;
				if ( inside !== was ) {

					const t = pu / ( pu - u );
					run.push( 0, pv + ( v - pv ) * t );
					if ( ! inside ) {

						if ( run.length >= 4 ) out.push( run );
						run = [];

					}

				}

			}

			if ( inside ) run.push( u, v );

		}

		if ( run.length >= 4 ) out.push( run );

	}

	return out;

}

// --- the case outline ----------------------------------------------------------------------------------------------------------

const [ PX, PZ ] = MCB.pivot, FACE = MCB.face, SHOULDER = MCB.shoulder, HALF = MCB.width / 2, WALL = MCB.wall;
const SLOT = MCB.slot / 2, SIDE_IN = HALF - MCB.side; // the side wall's inner face
const CHEEK_A = Math.asin( ( FACE - PZ ) / MCB.cheek ); // where the cheeks meet the cover's face, from +X
const CHEEK_X = [ PX + MCB.cheek * Math.cos( CHEEK_A ), PX - MCB.cheek * Math.cos( CHEEK_A ) ];
const INNER_A = Math.asin( ( FACE - WALL - PZ ) / ( MCB.cheek - WALL ) );

/**
 * The side outline of the case as corners [ x, z, fillet ] and the inner edge of its wall, running anticlockwise from the
 * lower end's back corner, with `gap` set on each corner whose edge to the next corner is an opening.
 *
 * @param {boolean} cheeks - Round over the handle as the cheeks are, or straight across where the handle's slot is.
 * @return {{outer: Array<Array<number>>, inner: Array<Array<number>>, gap: Array<boolean>}}
 */
function caseOutline( cheeks ) {

	const [ b0, b1, b2, b3 ] = MCB.back, [ s2, s1 ] = MCB.screws, h = MCB.screwHole, [ e0, e1 ] = MCB.entry, c0 = MCB.cover[ 0 ], c1 = MCB.cover[ 1 ];
	const open = ! cheeks; // only the layer next to the parting line is broken by the openings
	const C = [ // [ x, z, fillet, gap after, explicit inner ]
		[ 0, - MCB.clip, 1.0 ], [ b0, - MCB.clip, 0 ], [ b1, - 4.6, 0 ], [ b1, 0, 0 ], [ b2, 0, 0 ], [ b2, - MCB.clip, 0 ], [ b3, - MCB.clip, 0 ],
		[ MCB.length, - 3.0, 0.8 ],
		[ MCB.length, e0, 0, open ], [ MCB.length, e1, 0 ],
		[ MCB.length, SHOULDER, 1.0 ],
		[ s1 + h, SHOULDER, 0, open ], [ s1 - h, SHOULDER, 0 ],
		[ c1, SHOULDER, 0.4 ], [ c1, FACE, 1.0 ]
	];
	if ( cheeks ) {

		C.push( [ CHEEK_X[ 0 ], FACE, 0, false, [ PX + ( MCB.cheek - WALL ) * Math.cos( INNER_A ), FACE - WALL ]] );
		const n = 18;
		for ( let i = 1; i < n; i ++ ) {

			const a = CHEEK_A + ( Math.PI - 2 * CHEEK_A ) * i / n, ai = INNER_A + ( Math.PI - 2 * INNER_A ) * i / n;
			C.push( [ PX + MCB.cheek * Math.cos( a ), PZ + MCB.cheek * Math.sin( a ), 0, false, [ PX + ( MCB.cheek - WALL ) * Math.cos( ai ), PZ + ( MCB.cheek - WALL ) * Math.sin( ai ) ]] );

		}

		C.push( [ CHEEK_X[ 1 ], FACE, 0, false, [ PX - ( MCB.cheek - WALL ) * Math.cos( INNER_A ), FACE - WALL ]] );

	} else {

		C.push( [ CHEEK_X[ 0 ], FACE, 0, true ], [ CHEEK_X[ 1 ], FACE, 0 ] );

	}

	C.push( [ c0, FACE, 4.0 ], [ c0, SHOULDER, 0.4 ], [ s2 + h, SHOULDER, 0, open ], [ s2 - h, SHOULDER, 0 ], [ 0, SHOULDER, 1.0 ], [ 0, e1, 0, open ], [ 0, e0, 0 ] );

	// the inner edge: each sharp corner moved in by the wall, each rounded one along a smaller arc where it is big enough
	const sharp = inset( C.map( ( c ) => [ c[ 0 ], c[ 1 ] ] ), WALL ), outer = [], inner = [], gap = [], n = C.length;
	for ( let i = 0; i < n; i ++ ) {

		const [ x, z, r, opening, explicit ] = C[ i ];
		if ( r > 0 ) {

			const round = corner( C[ ( i + n - 1 ) % n ], C[ i ], C[ ( i + 1 ) % n ], 5 ), c = round.centre;
			for ( const p of round.pts ) {

				outer.push( p );
				gap.push( false );
				const k = ( round.radius - WALL ) / round.radius;
				inner.push( c && k > 0.05 ? [ c[ 0 ] + ( p[ 0 ] - c[ 0 ] ) * k, c[ 1 ] + ( p[ 1 ] - c[ 1 ] ) * k ] : sharp[ i ] );

			}

			gap[ gap.length - 1 ] = !! opening;

		} else {

			outer.push( [ x, z ] );
			inner.push( explicit || sharp[ i ] );
			gap.push( !! opening );

		}

	}

	return { outer, inner, gap };

}

/**
 * The wall that runs round a case outline, broken at its openings, as solids between y0 and y1.
 *
 * @return {Array<BufferGeometry>}
 */
function caseWall( { outer, inner, gap }, y0, y1 ) {

	const n = outer.length, out = [];
	if ( ! gap.includes( true ) ) return [ slab( 'y', outer, y0, y1, { holes: [ distinct( inner ) ] } ) ];
	// runs of solid edges, each closed by its outer points forward and its inner points back
	const start = gap.indexOf( true ) + 1;
	for ( let k = 0; k < n; k ++ ) {

		const i = ( start + k ) % n;
		if ( gap[ ( i + n - 1 ) % n ] && ! gap[ i ] ) {

			const run = [ i ];
			let j = i;
			while ( ! gap[ j ] ) {

				j = ( j + 1 ) % n;
				run.push( j );

			}

			out.push( slab( 'y', [ ...run.map( ( m ) => outer[ m ] ), ...run.slice().reverse().map( ( m ) => inner[ m ] ) ], y0, y1 ) );

		}

	}

	return out;

}

// --- parts -------------------------------------------------------------------------------------------------------------------

/**
 * One case half: the side wall with its rounded edge, the wall round its rim in two layers (the inner one broken by the
 * screw openings, the wire entries and the handle slot), the rings over the screws, the walls inside, the rivet bosses and the
 * rail hook.
 *
 * @param {number} s - 1 for the half towards +Y, −1 for the other.
 * @return {BufferGeometry}
 */
function caseHalf( s ) {

	const plain = caseOutline( false ), round = caseOutline( true ), pieces = [];
	const holes = RIVETS.map( ( [ x, z ] ) => ring( 1.25, 16, x, z ) );
	pieces.push( slab( 'y', round.outer, s * SIDE_IN, s * HALF, { holes, bevel1: 0.5 } ) );
	pieces.push( ...caseWall( round, s * SLOT, s * SIDE_IN ) );
	pieces.push( ...caseWall( plain, 0, s * SLOT ) );
	// the rings over the two screws: the top of each terminal block with a half-round notch on the parting line
	for ( const x of MCB.screws ) {

		const h = MCB.screwHole, pts = [[ x - h, s * SLOT ], [ x - h, 0 ]];
		for ( let i = 1; i < 16; i ++ ) pts.push( [ x - h * Math.cos( i / 16 * Math.PI ), s * h * Math.sin( i / 16 * Math.PI ) ] );
		pts.push( [ x + h, 0 ], [ x + h, s * SLOT ] );
		pieces.push( slab( 'z', pts, SHOULDER - WALL, SHOULDER ) );

	}

	// walls inside: between the terminals and the middle, the blocks the terminal cages stand on, and the bosses
	const y0 = 0, y1 = s * SIDE_IN;
	pieces.push( slab( 'y', box( 19.0, 20.5, - 0.2 + WALL, 29 ), y0, y1 ) );
	pieces.push( slab( 'y', box( 71.8, 73.0, 10, 40 ), y0, y1 ) );
	pieces.push( slab( 'y', box( 1.0, 16.0, - MCB.clip + 1, 7.9 ), y0, y1 ) );
	pieces.push( slab( 'y', box( 74.6, 89.0, - MCB.clip + 1, 7.9 ), y0, y1 ) );
	for ( const [ x, z ] of RIVETS ) pieces.push( slab( 'y', ring( 2.4, 20, x, z ), y0, y1, { holes: [ ring( 1.25, 16, x, z ) ] } ) );
	// the bearings of the handle, the contact carrier and the latch, outside the parts that turn in them
	pieces.push( slab( 'y', ring( 2.6, 24, PX, PZ ), s * 4.2, y1 ) );
	for ( const [ x, z ] of [ MCB.carrier, MCB.latch ] ) pieces.push( slab( 'y', ring( 1.8, 16, x, z ), s * 3.8, y1 ) );
	// the fixed hook that catches the upper edge of the rail
	const [ hx, hz ] = MCB.hook, b2 = MCB.back[ 2 ];
	pieces.push( slab( 'y', [[ b2, 0 ], [ hx, hz ], [ hx + 1.7, - MCB.clip ], [ b2, - MCB.clip ]], y0, s * ( HALF - 0.5 ) ) );
	return electronics.fuse( pieces );

}

/**
 * The slider of the rail clip, which is pulled down to take the breaker off the rail; its tip hooks under the rail's lower
 * edge. Its width is measured on the front photograph, ±0.5; its thickness is assumed.
 */
function sliderGeometry() {

	const [ b0, b1 ] = MCB.back;
	const pts = [[ - 0.8, - MCB.clip - 0.1 ], [ b0, - MCB.clip - 0.1 ], [ b1, - 4.7 ], [ 29.5, - 2.2 ], [ 29.5, - 1.05 ], [ 27.4, - 1.05 ], [ 26.9, - 3.0 ], [ - 0.8, - 3.0 ]];
	return slab( 'y', fillet( pts.map( ( p, i ) => [ ...p, i === 0 || i === 7 ? 0.5 : 0.2 ] ), 3 ), - 4.75, 4.75, { bevel0: 0.3, bevel1: 0.3 } );

}

/**
 * The handle, in its own frame: the pivot at the origin, the grip along +Z, X towards where the grip swings to switch on. A
 * drum about the pivot fills the slot between the cheeks, an arm carries the grip out to where a finger finds it, and two
 * bands on the drum carry the green "O-OFF" and the red "I-ON" that show in the slot.
 *
 * @return {{body: BufferGeometry, bands: Array<BufferGeometry>, print: BufferGeometry}}
 */
function handleGeometry() {

	const r = MCB.cheek - 0.3, w = SLOT - 0.15, span = 98 * DEG, pts = [[ 0, - 2.6 ]];
	for ( let i = 0; i <= 28; i ++ ) {

		const a = Math.PI / 2 - span + 2 * span * i / 28; // angle from +X in the handle's ( x, z ) plane
		pts.push( [ r * Math.cos( a ), r * Math.sin( a ) ] );

	}

	const drum = slab( 'y', pts, - w, w, { holes: [ ring( 1.3, 16 ) ], crease: 30 } );
	const arm = slab( 'y', fillet( [[ - 2.0, r - 1.5, 0 ], [ 2.0, r - 1.5, 0 ], [ 1.8, 8.3, 0.3 ], [ - 1.8, 8.3, 0.3 ]], 3 ), - w, w );
	// the grip: rounded in side view like the dark knob on the drawing, wider than the slot
	const g = MCB.grip, knob = fillet( [[ - g.length / 2, 8.0, 1.4 ], [ g.length / 2, 8.0, 1.4 ], [ g.length / 2 - 0.3, 11.0, 1.6 ], [ - g.length / 2 + 0.3, 11.0, 1.6 ]], 4 );
	const grip = slab( 'y', knob, - g.width / 2, g.width / 2, { bevel0: 0.5, bevel1: 0.5 } );
	// ribs across the grip's face, as on the photographs
	const ink = [];
	for ( const dy of [ - 4.5, - 1.5, 1.5, 4.5 ] ) ink.push( - 1.8, dy, 11.01, 1.8, dy, 11.01 );
	const body = parts.assemble( [ drum, arm, grip ] );
	body.userData.ink = new Float32Array( ink );
	// the bands lie on the drum where the slot shows them: at 81 degrees either side of the grip, 2.6 mm wide
	const bands = [ 1, - 1 ].map( ( side ) => {

		const c = side * 81 * DEG, half = 1.3 / r, ps = [];
		for ( let i = 0; i <= 8; i ++ ) {

			const a = Math.PI / 2 - c - half + 2 * half * i / 8;
			ps.push( [ ( r + 0.06 ) * Math.cos( a ), ( r + 0.06 ) * Math.sin( a ) ] );

		}

		for ( let i = 8; i >= 0; i -- ) {

			const a = Math.PI / 2 - c - half + 2 * half * i / 8;
			ps.push( [ ( r - 0.3 ) * Math.cos( a ), ( r - 0.3 ) * Math.sin( a ) ] );

		}

		return slab( 'y', ps, - w + 0.4, w - 0.4 );

	} );
	// the words on the bands, flat on the tangent plane at each band's middle
	const words = [ 'O-OFF', 'I-ON' ].map( ( text, k ) => {

		const c = ( k === 0 ? 1 : - 1 ) * 81 * DEG, lines = lettering.strokes( text, { size: 1.15, align: 'center' } );
		const g2 = lettering.ribbon( lines, 0.2, { z: 0, round: 6 } );
		// letters run across the slot (towards −Y seen from the front) and stand along the drum's turn
		const m = new Matrix4().makeBasis( new Vector3( 0, - 1, 0 ), new Vector3( Math.cos( Math.PI / 2 - c + Math.PI / 2 ), 0, Math.sin( Math.PI / 2 - c + Math.PI / 2 ) ).negate(), new Vector3( Math.cos( Math.PI / 2 - c ), 0, Math.sin( Math.PI / 2 - c ) ) );
		m.setPosition( ( r + 0.09 ) * Math.cos( Math.PI / 2 - c ), 0, ( r + 0.09 ) * Math.sin( Math.PI / 2 - c ) );
		return g2.applyMatrix4( m );

	} );
	return { body, bands, print: parts.assemble( words ) };

}

/**
 * The coil of the magnetic trip: 7 turns of flat copper wound round the X axis, with a lead off each end along the bottom,
 * and lines along the wire's faces.
 *
 * @return {BufferGeometry}
 */
function coilGeometry() {

	const c = MCB.coil, [ w, t ] = c.wire, rc = c.outer / 2 - t / 2, x0 = c.from + w / 2, pitch = ( c.to - c.from - w ) / c.turns;
	const per = 28, n = c.turns * per, rings = [];
	for ( let i = 0; i <= n; i ++ ) {

		// theta from the bottom of the coil, turning from −Z towards +Y; each ring is square to the wire, its width along X
		// and its height towards the axis
		const theta = i / per * TAU, a = - Math.PI / 2 + theta, x = x0 + pitch * theta / TAU, ca = Math.cos( a ), sa = Math.sin( a );
		rings.push( [[ - w / 2, - t / 2 ], [ w / 2, - t / 2 ], [ w / 2, t / 2 ], [ - w / 2, t / 2 ]].map( ( [ du, dr ] ) => [ x + du, ( rc + dr ) * ca, c.axis + ( rc + dr ) * sa ] ) );

	}

	// the leads run straight along the bottom, in from the terminal's strip and out to the fixed contact
	const bottom = c.axis - rc, end = x0 + pitch * c.turns;
	const lead = ( a, b ) => band( [[ a, 0, bottom ], [ b, 0, bottom ]], [ 0, 1, 0 ], w, t );
	return parts.assemble( [ outward( sculpt.loft( rings, { crease: 35 } ) ), lead( 18.2, x0 + 0.4 ), lead( end - 0.4, 49.0 ) ] );

}

/** The copper former the coil is wound on, a tube round the plunger. Its size is assumed inside the measured coil. */
const formerGeometry = () => aboutX( [[ 3.2, MCB.coil.from - 0.8 ], [ 3.75, MCB.coil.from - 0.8 ], [ 3.75, MCB.coil.to + 0.8 ], [ 3.2, MCB.coil.to + 0.8 ]], MCB.coil.axis, 40 );

/** The steel plunger with the striker pin that runs on through the coil to the contact arm. */
function plungerGeometry() {

	const p = MCB.plunger, r = p.radius;
	return parts.assemble( [
		aboutX( [[ 0, p.from ], [ r - 0.4, p.from ], [ r, p.from + 0.4 ], [ r, p.to ], [ 0, p.to ]], MCB.coil.axis, 36 ),
		aboutX( [[ 0, p.to - 0.1 ], [ 0.8, p.to - 0.1 ], [ 0.8, 54.7 ], [ 0.6, 55.0 ], [ 0, 55.0 ]], MCB.coil.axis, 16 )
	] );

}

/**
 * A terminal: the cage of plated steel that the conductor is clamped in, and its screw. The cage's place is measured from
 * the cutaway; its width and wall are assumed.
 *
 * @param {number} x0 - Inner end of the cage nearest the end face.
 * @param {number} x1
 * @param {number} xs - The screw's axis.
 * @return {{cage: BufferGeometry, screw: BufferGeometry}}
 */
function terminalGeometry( x0, x1, xs ) {

	const c = MCB.cage, [ z0, z1 ] = c.z, h = c.half, t = 1.2;
	const cage = slab( 'x', box( - h, h, z0, z1, 1.2, 3 ), x0, x1, { holes: [ box( - h + t, h - t, z0 + t, z1 - t, 0.3, 2 ) ], bevel0: 0.2, bevel1: 0.2 } );
	// the screw: a domed head with a Pozidriv recess drawn in ink, and a threaded shank down to the strip
	const head = [[ 0, 39.5 ], [ 2.9, 39.5 ], [ 2.9, 41.0 ], [ 2.5, 41.6 ], [ 1.4, 41.9 ], [ 0, 41.9 ]];
	const shank = [[ 0, 22.6 ], [ 2.0, 22.6 ], [ 2.35, 23.0 ], [ 2.35, 39.6 ], [ 0, 39.6 ]];
	const screw = parts.assemble( [ aboutZ( head, xs, 0, 36 ), aboutZ( shank, xs, 0, 24 ) ] );
	const ink = [];
	for ( let z = 23.6; z < 39.3; z += 0.8 ) {

		for ( let i = 0; i < 24; i ++ ) {

			const a = i / 24 * TAU, b = ( i + 1 ) / 24 * TAU;
			ink.push( xs + 2.36 * Math.cos( a ), 2.36 * Math.sin( a ), z + 0.8 * i / 24, xs + 2.36 * Math.cos( b ), 2.36 * Math.sin( b ), z + 0.8 * ( i + 1 ) / 24 );

		}

	}

	for ( const a of [ 45, 135 ] ) {

		const ca = Math.cos( a * DEG ) * 1.5, sa = Math.sin( a * DEG ) * 1.5;
		ink.push( xs - ca, - sa, 41.92, xs + ca, sa, 41.92 );

	}

	for ( const a of [ 0, 90 ] ) {

		const ca = Math.cos( a * DEG ) * 0.8, sa = Math.sin( a * DEG ) * 0.8;
		ink.push( xs - ca, - sa, 41.92, xs + ca, sa, 41.92 );

	}

	screw.userData.ink = new Float32Array( ink );
	return { cage, screw };

}

/**
 * The flexible braid from the contact arm to the bimetal, a tube of copper with two counter-wound sets of lines on it.
 *
 * @param {Array<Array<number>>} pts - Its centre line.
 * @return {BufferGeometry}
 */
function braidGeometry( pts ) {

	const path = sculpt.smoothPath( pts, 10 ), g = sculpt.sweep( path, 0.85, { around: 12, up: [ 0, 1, 0 ] } );
	const frames = sculpt.pathFrames( path, [ 0, 1, 0 ] ), ink = [];
	for ( const sense of [ 1, - 1 ] ) for ( let k = 0; k < 6; k ++ ) {

		for ( let i = 0; i + 1 < path.length; i ++ ) {

			const point = ( j ) => {

				const f = frames[ j ], a = sense * j * 0.9 + k * TAU / 6;
				return sculpt.add( sculpt.add( path[ j ], f.n1, 0.87 * Math.cos( a ) ), f.n2, 0.87 * Math.sin( a ) );

			};

			ink.push( ...point( i ), ...point( i + 1 ) );

		}

	}

	g.userData.ink = new Float32Array( ink );
	return outward( g );

}

/**
 * A plain coiled spring of round wire from the origin along +X, with a hook at each end, to be stretched a little between
 * two points; its size is assumed.
 *
 * @param {number} length
 * @param {number} radius
 * @param {number} wire
 * @param {number} turns
 * @return {BufferGeometry}
 */
function springGeometry( length, radius, wire, turns ) {

	const n = turns * 20, pts = [[ 0, 0, 0 ], [ 1.0, 0, 0 ], [ 1.8, 0, radius ]];
	for ( let i = 0; i <= n; i ++ ) {

		const a = Math.PI / 2 + i / 20 * TAU, x = 2.0 + ( length - 4.0 ) * i / n;
		pts.push( [ x, - radius * Math.cos( a ), radius * Math.sin( a ) ] );

	}

	pts.push( [ length - 1.8, 0, radius ], [ length - 1.0, 0, 0 ], [ length, 0, 0 ] );
	return outward( sculpt.sweep( pts, wire, { around: 8 } ) );

}

/** Flat colour for printing, without outlines. */
const ink = ( geometry, color ) => new Mesh( geometry, new HeadlightMaterial( { color, strength: 0, cap: 'none' } ) );

// --- the model -------------------------------------------------------------------------------------------------------------------

/** Colours of the breaker's materials; the case and handle from the maker's photographs, the rest by their metals. */
export const COLORS = {
	case: '#D8D9D5', inside: '#CFD0CC', handle: '#55595E', slider: '#4D5155', green: '#2E9A4A', red: '#C8372F', white: '#F4F4F0',
	teal: '#13868A', print: '#4A4D52', copper: '#C98552', enamel: '#7C3026', steel: '#BCC1C7', plate: '#5C6066', fibre: '#ABA89E',
	silver: '#E4E5E2', cage: '#CDD1D4', brass: '#C9A452', spring: '#A2A8AF', layerHot: '#A7AEB6', layerCold: '#8A9199', bar: '#3F4246'
};

/**
 * How far each group moves when the breaker is taken apart, [ x, y, z ] in millimetres: the cover lifts off towards −Y and
 * up out of the way, and the parts come out of the base after it, spread a little in their own plane so that each can be seen and named.
 */
export const APART = {
	cover: [ 0, - 30, 0 ], slider: [ - 10, - 8, - 16 ], handle: [ - 4, - 26, 18 ], spring: [ 4, - 30, 14 ], latch: [ 12, - 34, 18 ], carrier: [ 10, - 26, 6 ],
	tripBar: [ 18, - 32, 12 ], braid: [ 16, - 22, 0 ], bimetal: [ 22, - 16, - 4 ], strip1: [ 26, - 10, - 10 ], terminal1: [ 34, - 6, - 4 ],
	strip2: [ - 24, - 10, - 8 ], terminal2: [ - 34, - 6, - 4 ], coil: [ - 8, - 22, 12 ], plunger: [ - 24, - 28, 12 ], fixed: [ 4, - 14, 4 ],
	lowerRunner: [ 4, - 12, - 18 ], chute: [ - 6, - 8, - 10 ], base: [ 0, 0, 0 ], arc: [ 0, 0, 0 ]
};

const _v = /*@__PURE__*/ new Vector3(), _w = /*@__PURE__*/ new Vector3(), _q = /*@__PURE__*/ new Vector3();
const _dir = /*@__PURE__*/ new Vector3(), _up = /*@__PURE__*/ new Vector3( 0, 1, 0 );

/**
 * The model. Everything hangs from `root`; the groups in `groups` move apart with `explode`, the cover comes off with `cut`,
 * the handle turns with `handle` and `trip`, the bimetal bends with `bend`, the plunger strikes with `plunge` and the arc
 * runs into the chute with `arc`.
 *
 * @example
 * const mcb = new BreakerModel();
 * scene.add( mcb.root );
 * mcb.cut( true ).handle( 1 );
 * // when a fault trips it
 * mcb.plunge( 1 ).trip( t ).arc( 1, t );
 */
export class BreakerModel {

	/**
	 * @param {Object} [o]
	 * @param {Object} [o.colors] - Overrides for any key of `COLORS`.
	 * @param {string} [o.rating='B16'] - What the front says under the order number.
	 * @param {string} [o.order='5SL6116-6']
	 */
	constructor( o = {} ) {

		const C = this.colors = Object.assign( {}, COLORS, o.colors );
		const small = getStage().coarsePointer ? { silhouettes: false } : {};
		const part = ( g, color, opts ) => inkedMesh( g, Object.assign( { color, cap: 'none' }, opts ) );
		const root = this.root = new Group();
		/** Every mesh by name. */
		this.meshes = {};
		/** The groups that move apart, by name. */
		this.groups = {};
		for ( const key of Object.keys( APART ) ) root.add( this.groups[ key ] = new Group() );
		const G = this.groups, M = this.meshes, add = ( group, name, mesh ) => {

			G[ group ].add( mesh );
			M[ name ] = mesh;
			return mesh;

		};

		// --- the case halves, their rivets and the printing on the front
		add( 'base', 'caseBase', part( caseHalf( 1 ), C.case ) );
		add( 'cover', 'caseCover', part( caseHalf( - 1 ), C.case ) );
		const rivet = ( s ) => parts.assemble( RIVETS.map( ( [ x, z ] ) => aboutY( s > 0 ?
			[[ 0, 0 ], [ 1.2, 0 ], [ 1.2, HALF - 0.05 ], [ 1.8, HALF - 0.05 ], [ 1.8, HALF + 0.12 ], [ 1.5, HALF + 0.3 ], [ 0.6, HALF + 0.3 ], [ 0.6, HALF ], [ 0, HALF ]] :
			[[ 0, - HALF ], [ 0.6, - HALF ], [ 0.6, - HALF - 0.3 ], [ 1.5, - HALF - 0.3 ], [ 1.8, - HALF - 0.12 ], [ 1.8, - HALF + 0.05 ], [ 1.2, - HALF + 0.05 ], [ 1.2, 0 ], [ 0, 0 ]], x, z, 20 ) ) );
		add( 'base', 'rivetsBase', part( rivet( 1 ), C.steel, small ) );
		add( 'cover', 'rivetsCover', part( rivet( - 1 ), C.steel, small ) );
		this._print( C, o );
		add( 'slider', 'slider', part( sliderGeometry(), C.slider ) );

		// --- the handle on its pivot
		const handle = handleGeometry(), turn = this.handleGroup = new Group();
		turn.position.set( PX, 0, PZ );
		G.handle.add( turn );
		M.handle = part( handle.body, C.handle );
		M.bandOff = part( handle.bands[ 0 ], C.green, small );
		M.bandOn = part( handle.bands[ 1 ], C.red, small );
		M.handlePrint = ink( handle.print, C.white );
		turn.add( M.handle, M.bandOff, M.bandOn, M.handlePrint );
		add( 'handle', 'axle', part( aboutY( [[ 0, - SIDE_IN ], [ 1.25, - SIDE_IN ], [ 1.25, SIDE_IN ], [ 0, SIDE_IN ]], PX, PZ, 16 ), C.steel, small ) );

		// --- the terminals and the strips that join them to the coil and the bimetal
		const t2 = terminalGeometry( MCB.cage.from, MCB.cage.to, MCB.screws[ 0 ] ), t1 = terminalGeometry( MCB.length - MCB.cage.to, MCB.length - MCB.cage.from, MCB.screws[ 1 ] );
		add( 'terminal2', 'cage2', part( t2.cage, C.cage ) );
		add( 'terminal2', 'screw2', part( t2.screw, C.cage, small ) );
		add( 'terminal1', 'cage1', part( t1.cage, C.cage ) );
		add( 'terminal1', 'screw1', part( t1.screw, C.cage, small ) );
		const strip = ( pts, r = 0.8 ) => band( sculpt.filletPath( pts, r, 0.25 ), [ 0, 1, 0 ], 6.4, 1.2 );
		add( 'strip2', 'strip2', part( strip( [[ 5.0, 0, 21.9 ], [ 17.6, 0, 21.9 ], [ 17.6, 0, 33.8 ], [ 18.6, 0, 33.8 ]] ), C.copper ) );
		add( 'strip1', 'strip1', part( strip( [[ 70.6, 0, 7.6 ], [ 73.9, 0, 7.6 ], [ 73.9, 0, 21.9 ], [ 85.6, 0, 21.9 ]] ), C.copper ) );

		// --- the coil, its former and the plunger
		add( 'coil', 'coil', part( coilGeometry(), C.enamel, { threshold: 40 } ) );
		add( 'coil', 'former', part( formerGeometry(), C.copper, small ) );
		add( 'plunger', 'plunger', part( plungerGeometry(), C.steel ) );

		// --- the fixed contact on the strip from the coil's far end, with the upper runner along the top of the chute
		const [ cx, cz ] = MCB.contact;
		add( 'fixed', 'fixed', part( parts.assemble( [
			slab( 'x', box( - 2.5, 2.5, 27.5, 35.2, 0.3 ), 48.75, 50.25 ),
			slab( 'y', box( MCB.chute.from - 1, 50.25, 30.0, 31.0, 0.3 ), - 4.5, 4.5 )
		] ), C.copper ) );
		add( 'fixed', 'fixedPad', part( slab( 'x', box( - 1.8, 1.8, cz - 1.0, cz + 1.0, 0.4 ), 50.25, cx ), C.silver, small ) );
		add( 'lowerRunner', 'lowerRunner', part( band( sculpt.filletPath( [[ 57.6, 0, 22.5 ], [ 50.8, 0, 3.5 ], [ MCB.chute.from - 1.5, 0, 3.5 ], [ MCB.chute.from - 2.5, 0, 5.5 ]], 1.2, 0.25 ), [ 0, 1, 0 ], 9.0, 1.0 ), C.copper ) );

		// --- the arc chute: 13 steel plates and the fibre strips that hold them
		const ch = MCB.chute, plates = [];
		for ( let k = 0; k < ch.plates; k ++ ) {

			const z = ch.first + ch.pitch * k;
			plates.push( slab( 'z', box( ch.from, ch.to, - ch.half, ch.half, 0.6, 2 ), z - ch.thickness / 2, z + ch.thickness / 2 ) );

		}

		add( 'chute', 'plates', part( parts.assemble( plates ), C.plate, { threshold: 35 } ) );
		const top = ch.first + ch.pitch * ( ch.plates - 1 ) + 1.4;
		add( 'chute', 'spacers', part( parts.assemble( [ 1, - 1 ].map( ( s ) => slab( 'y', box( 31.0, 35.5, ch.first - 1.4, top, 0.3 ), s * ch.half, s * ( ch.half + 0.8 ) ) ) ), C.fibre ) );

		// --- the contact carrier, which turns on its pin to open the contacts, with the arm and the moving contact
		const [ qx, qz ] = MCB.carrier, carrier = this.carrierGroup = new Group();
		carrier.position.set( qx, 0, qz );
		G.carrier.add( carrier );
		const local = ( pts ) => pts.map( ( [ x, z, r ] ) => [ x - qx, z - qz, r ] );
		const plate = fillet( local( [[ 54.0, 35.0, 1 ], [ 57.5, 34.4, 1 ], [ 61.5, 37.5, 1 ], [ 62.5, 43.0, 1 ], [ 60.5, 47.0, 0.6 ], [ 56.0, 47.6, 1 ], [ 53.0, 44.0, 1 ]] ), 3 );
		const plateHoles = [ ring( 0.85, 12 ), ring( 0.6, 10, 57.0 - qx, 46.0 - qz ) ];
		M.carrier = part( parts.assemble( [ 1, - 1 ].map( ( s ) => slab( 'y', plate, s * 2.4, s * 3.4, { holes: plateHoles } ) ) ), C.brass );
		M.arm = part( band( sculpt.filletPath( local( [[ 60.0, 40.5 ], [ 53.6, 31.0 ], [ 52.4, 28.7 ]] ).map( ( [ x, z ] ) => [ x, 0, z ] ), 1.5, 0.25 ), [ 0, 1, 0 ], 4.0, 1.2 ), C.copper );
		M.movingPad = part( slab( 'x', box( - 1.8, 1.8, cz - 1.0 - qz, cz + 1.0 - qz, 0.4 ), cx - qx, cx + 0.9 - qx ), C.silver, small );
		M.carrierPin = part( aboutY( [[ 0, - 4.0 ], [ 0.8, - 4.0 ], [ 0.8, 4.0 ], [ 0, 4.0 ]], 0, 0, 12 ), C.steel, small );
		carrier.add( M.carrier, M.arm, M.movingPad, M.carrierPin );

		// --- the latch that holds the carrier closed against its spring, and the bar the bimetal pushes it with
		const [ lx, lz ] = MCB.latch, latch = this.latchGroup = new Group();
		latch.position.set( lx, 0, lz );
		G.latch.add( latch );
		// a hook over the carrier's corner, the eye of its pin, and a tail down to the trip bar
		const pawl = fillet( [[ 59.6, 47.7, 0.3 ], [ 62.4, 47.5, 0.3 ], [ 63.0, 42.4, 0.4 ], [ 64.0, 42.4, 0.4 ], [ 63.8, 49.8, 1.0 ], [ 62.4, 51.4, 1.2 ], [ 60.6, 50.4, 0.8 ]].map( ( [ x, z, r ] ) => [ x - lx, z - lz, r ] ), 3 );
		M.latch = part( slab( 'y', pawl, - 0.6, 0.6, { holes: [ ring( 0.6, 10 ) ] } ), C.steel );
		latch.add( M.latch );
		add( 'tripBar', 'tripBar', part( slab( 'y', box( 64.1, MCB.bimetal.x - 0.15, 42.0, 43.0, 0.3 ), - 1.2, 1.2 ), C.bar ) );

		// --- the spring between the handle's crank and the carrier, made as long as it is with the handle on, stretched in place
		this._springLength = Math.hypot( 57.0 - ( PX - 4 * Math.sin( MCB.grip.swing * DEG ) ), 46.0 - ( PZ - 4 * Math.cos( MCB.grip.swing * DEG ) ) );
		M.spring = part( springGeometry( this._springLength, 0.9, 0.2, 10 ), C.spring, { threshold: 70 } );
		G.spring.add( M.spring );

		// --- the braid and the bimetal on its copper foot
		add( 'braid', 'braid', part( braidGeometry( [[ 60.0, 0, 39.4 ], [ 63.6, 0, 35.6 ], [ 66.6, 0, 36.6 ], [ 68.15, 0, 39.5 ]] ), C.copper, { threshold: 80 } ) );
		const bm = MCB.bimetal, bx = bm.x, half = bm.thickness / 2;
		const layer = ( x0, x1 ) => slab( 'z', box( x0, x1, - bm.width / 2, bm.width / 2 ), bm.foot, bm.tip, { steps: 24 } );
		M.bimetalCold = add( 'bimetal', 'bimetalCold', part( layer( bx, bx + half ), C.layerCold ) );
		M.bimetalHot = add( 'bimetal', 'bimetalHot', part( layer( bx + half, bx + bm.thickness ), C.layerHot ) );
		add( 'bimetal', 'foot', part( slab( 'y', box( bx - 1.6, bx + bm.thickness + 1.6, 6.0, bm.clamp, 0.4 ), - 3.2, 3.2 ), C.copper ) );
		this._bend = [ M.bimetalCold, M.bimetalHot ].map( ( mesh ) => deformable( mesh ) );

		// --- the arc: fourteen pieces that line up into one column and split between the plates
		this._arc( C );

		// --- the current path through the real parts, closed
		this._path();

		/** The middle of the breaker, and the radius of the ball around it from there, for framing. */
		this.centre = new Vector3( MCB.length / 2, 0, 32 );
		this.extent = radius( root, this.centre );
		/** The state the parts are posed in: handle 0 off to 1 on, contacts 0 open to 1 closed, latch 0 free to 1 holding. */
		this.state = { handle: 1, contact: 1, latch: 1, plunger: 0, bend: 0 };
		this.exploded = 0;
		this.opened = false;
		this.heat( 0 );
		this._pose();

	}

	/** Builds the printing on the front, split at the parting line so that each half carries its own share. */
	_print( C, o ) {

		const order = o.order || RATINGS.order, rating = o.rating || 'B16', z = FACE + 0.02, zt = SHOULDER + 0.02;
		// Front lettering placed from the photographs, ±0.5 mm. Strokes are drawn in ( u, v ) with u = −y, so that they read
		// from the left of the front (+Y) to its right, and v = x, so that their tops point to terminal 1.
		const text = ( t, x, size, y = HALF - 1.2, align = 'left' ) => lettering.strokes( t, { x: - y, y: x, size, align } );
		const flip = ( ls ) => ls.map( ( l ) => l.map( ( v, i ) => i % 2 === 0 ? - v : v ) ); // lines given in ( y, x )
		const teal = text( 'SIEMENS', 64.0, 1.7 );
		const dark = [ ...text( order, 59.6, 1.2 ), ...text( 'MCB', 57.4, 1.2 ), ...text( rating, 54.9, 1.7 ), ...text( '~230/400V', 52.0, 1.1 ) ];
		const rules = [[ HALF - 1.0, 49.9, - HALF + 1.0, 49.9 ], [ HALF - 1.0, 44.6, - HALF + 1.0, 44.6 ]];
		// the switching symbol at the right, a box with 6000 over 3 at the left, and the approval mark beside it
		const sym = [[ - 6.3, 58.6, - 6.3, 56.8 ], [ - 6.3, 55.0, - 5.2, 57.0 ], [ - 6.3, 55.3, - 6.3, 52.6 ], [ - 6.75, 58.1, - 5.85, 57.5 ], [ - 6.75, 57.5, - 5.85, 58.1 ]];
		const boxes = [[ 6.55, 40.1, 2.45, 40.1, 2.45, 43.5, 6.55, 43.5, 6.55, 40.1 ], [ 6.55, 41.7, 2.45, 41.7 ], [ 1.3, 40.4, - 0.9, 40.4, 0.2, 43.4, 1.3, 40.4 ], [ 0.75, 41.0, - 0.35, 41.0, 0.2, 42.2, 0.75, 41.0 ]];
		const numbers = [ ...text( '6000', 42.6, 0.9, 4.5, 'center' ), ...text( '3', 40.9, 0.8, 4.5, 'center' ) ];
		const lines = [ ...dark, ...flip( [ ...rules, ...sym, ...boxes ] ), ...numbers ];
		const marks = [ ...text( '1', 73.1, 1.6, 0, 'center' ), ...text( '2', 15.7, 1.6, 0, 'center' ) ];
		const lay = ( ls, width, zz ) => lettering.ribbon( ls, width, { z: zz, round: 6 } ).applyMatrix4( _flip );
		for ( const [ group, s ] of [[ 'base', 1 ], [ 'cover', - 1 ]] ) {

			const side = ( ls ) => clipLines( ls, - s );
			const g = new Group();
			g.add( ink( lay( side( teal ), 0.3, z ), C.teal ), ink( lay( side( lines ), 0.16, z ), C.print ), ink( lay( side( marks ), 0.22, zt ), C.print ) );
			this.groups[ group ].add( g );
			this.meshes[ s > 0 ? 'printBase' : 'printCover' ] = g;

		}

	}

	/** Builds the arc's pieces: a bright core and a soft glow for each of the 14 arcs the plates make. */
	_arc( C ) {

		const g = new CylinderGeometry( 1, 1, 1, 10, 1, true ).translate( 0, 0.5, 0 );
		// the arc burns between the plates, where they would hide it, so it is drawn over them as a cutaway drawing shows it
		const core = new MeshBasicMaterial( { color: '#FFF8E2', toneMapped: false, depthTest: false, transparent: true } );
		const glow = new MeshBasicMaterial( { color: '#FF8A1C', transparent: true, opacity: 0.5, depthTest: false, depthWrite: false, toneMapped: false } );
		this.arcPieces = [];
		for ( let i = 0; i < 14; i ++ ) {

			const a = new Mesh( g, core ), b = new Mesh( g, glow );
			a.renderOrder = 9;
			b.renderOrder = 8;
			this.groups.arc.add( a, b );
			this.arcPieces.push( [ a, b ] );

		}

		this.groups.arc.visible = false;
		this._arcColor = C;

	}

	/** Lays out the current's path through the parts, in order, and where each part begins along it. */
	_path() {

		const P = [], marks = {}, mark = ( name ) => {

			marks[ name ] = P.length;

		};

		const at = ( x, z, y = 0 ) => P.push( new Vector3( x, y, z ) );
		const c = MCB.coil, [ w ] = c.wire, rc = c.outer / 2 - c.wire[ 1 ] / 2, x0 = c.from + w / 2, pitch = ( c.to - c.from - w ) / c.turns, bottom = c.axis - rc;
		mark( 'terminal2' );
		at( 1.0, 16.0 );
		at( MCB.screws[ 0 ], 21.0 );
		mark( 'strip2' );
		at( 15.0, 21.9 );
		at( 17.6, 21.9 );
		at( 17.6, 33.8 );
		mark( 'coil' );
		at( 19.0, bottom );
		at( x0, bottom );
		for ( let i = 1; i <= c.turns * 16; i ++ ) {

			const theta = i / 16 * TAU, a = - Math.PI / 2 + theta;
			at( x0 + pitch * theta / TAU, c.axis + rc * Math.sin( a ), rc * Math.cos( a ) );

		}

		at( 47.0, bottom );
		mark( 'fixed' );
		at( 49.5, bottom );
		at( 49.5, MCB.contact[ 1 ] );
		mark( 'contacts' );
		at( MCB.contact[ 0 ], MCB.contact[ 1 ] );
		mark( 'arm' );
		at( 52.8, MCB.contact[ 1 ] + 0.6 );
		at( 59.0, 39.2 );
		mark( 'braid' );
		at( 60.0, 39.4 );
		at( 63.6, 35.6 );
		at( 66.6, 36.6 );
		mark( 'bimetal' );
		at( 68.8, 39.5 );
		at( 68.8, MCB.bimetal.clamp );
		at( 68.8, 7.6 );
		mark( 'strip1' );
		at( 73.9, 7.6 );
		at( 73.9, 21.9 );
		mark( 'terminal1' );
		at( MCB.screws[ 1 ], 21.0 );
		at( 89.0, 16.0 );
		/** Points of the current's path through the closed breaker, from terminal 2 to terminal 1, in model coordinates. */
		this.path = P;
		/** Distance along the path from its start to each point, mm. */
		this.pathDistance = [ 0 ];
		for ( let i = 1; i < P.length; i ++ ) this.pathDistance.push( this.pathDistance[ i - 1 ] + P[ i ].distanceTo( P[ i - 1 ] ) );
		/** Length of the path, mm. */
		this.pathLength = this.pathDistance[ P.length - 1 ];
		/** Distance along the path at which each part begins: terminal2, strip2, coil, fixed, contacts, arm, braid, bimetal, strip1, terminal1. */
		this.pathMarks = {};
		for ( const k of Object.keys( marks ) ) this.pathMarks[ k ] = this.pathDistance[ marks[ k ] ];

	}

	/**
	 * The point a distance along the current's path, in model coordinates.
	 *
	 * @param {number} s - Millimetres from terminal 2; wraps round.
	 * @param {Vector3} [out]
	 * @return {Vector3}
	 */
	pointAt( s, out = new Vector3() ) {

		const D = this.pathDistance, L = this.pathLength;
		s = ( ( s % L ) + L ) % L;
		let lo = 0, hi = D.length - 1;
		while ( hi - lo > 1 ) {

			const mid = ( lo + hi ) >> 1;
			if ( D[ mid ] <= s ) lo = mid;
			else hi = mid;

		}

		const t = ( s - D[ lo ] ) / Math.max( 1e-9, D[ hi ] - D[ lo ] );
		return out.lerpVectors( this.path[ lo ], this.path[ hi ], t );

	}

	/**
	 * Shows or hides groups of parts or single meshes by name. Groups: base, cover, slider, handle, terminal1, terminal2,
	 * strip1, strip2, coil, plunger, fixed, lowerRunner, chute, carrier, latch, tripBar, spring, braid, bimetal, arc. Meshes:
	 * caseBase, caseCover, rivetsBase, rivetsCover, printBase, printCover, slider, handle, bandOff, bandOn, handlePrint, axle,
	 * cage1, cage2, screw1, screw2, strip1, strip2, coil, former, plunger, fixed, fixedPad, lowerRunner, plates, spacers,
	 * carrier, arm, movingPad, carrierPin, latch, tripBar, spring, braid, bimetalCold, bimetalHot, foot.
	 *
	 * @param {Object<string, boolean>} flags
	 * @return {BreakerModel}
	 */
	show( flags ) {

		for ( const key of Object.keys( flags ) ) {

			const target = this.groups[ key ] || this.meshes[ key ];
			if ( target ) target.visible = flags[ key ];

		}

		return this;

	}

	/**
	 * Takes the breaker apart: the cover half lifts off and every part comes out of the base half after it, each by its own
	 * offset in `APART`.
	 *
	 * @param {number} t - 0 assembled, 1 fully apart.
	 * @return {BreakerModel}
	 */
	explode( t ) {

		this.exploded = t;
		for ( const key of Object.keys( APART ) ) {

			const [ x, y, z ] = APART[ key ], k = key === 'cover' ? smoothstep( 0, 0.4, t ) : smoothstep( 0.25, 1, t );
			this.groups[ key ].position.set( x * k, y * k, z * k );

		}

		// the cover fades as it lifts away, so that it never hides the parts that come out after it
		if ( ! this.opened ) this.fade( 'cover', 1 - smoothstep( 0.1, 0.4, t ) );
		return this.plunge( this.state.plunger );

	}

	/**
	 * Takes the cover half (towards −Y) away to show the inside lying in the base half, as a breaker is usually drawn: seen
	 * from −Y with the front up, terminal 2 and the coil are on the left.
	 *
	 * @param {boolean} [on=true]
	 * @return {BreakerModel}
	 */
	cut( on = true ) {

		this.opened = on;
		this.fade( 'cover', on ? 0 : 1 - smoothstep( 0.1, 0.4, this.exploded ) );
		return this;

	}

	/**
	 * Fades a group of parts, outlines and all, and hides it once it has gone. Creates nothing.
	 *
	 * @param {string} key - A name in `groups`.
	 * @param {number} a - 1 solid, 0 gone.
	 * @return {BreakerModel}
	 */
	fade( key, a ) {

		const group = this.groups[ key ];
		group.visible = a > 0.002;
		if ( group.userData.alpha === a ) return this;
		const blend = a < 0.999, was = group.userData.alpha === undefined ? 1 : group.userData.alpha;
		group.userData.alpha = a;
		group.traverse( ( o ) => {

			const m = o.material;
			if ( ! m ) return;
			if ( ( was < 0.999 ) !== blend || m.transparent !== blend ) {

				m.transparent = blend;
				m.needsUpdate = true;

			}

			if ( m.uniforms && m.uniforms.opacity ) m.uniforms.opacity.value = a;
			if ( m.isLineMaterial || m.isMeshBasicMaterial ) m.opacity = a;

		} );
		return this;

	}

	/**
	 * Moves the handle by hand: from off at 0 to on at 1, closing the contacts near the end of its travel. The latch holds.
	 *
	 * @param {number} t
	 * @return {BreakerModel}
	 */
	handle( t ) {

		const S = this.state;
		S.handle = t;
		S.contact = smoothstep( 0.72, 0.95, t );
		S.latch = 1;
		this._pose();
		return this;

	}

	/**
	 * Runs a trip from on: the latch lets go (0 to 0.15), the spring throws the contacts open (0.08 to 0.35) and the handle
	 * falls to off (0.25 to 1), where the latch catches again. The breaker trips free, so this happens even if the handle is held.
	 *
	 * @param {number} t - 0 on and latched, 1 off.
	 * @return {BreakerModel}
	 */
	trip( t ) {

		const S = this.state;
		S.latch = 1 - smoothstep( 0, 0.15, t ) + smoothstep( 0.85, 1, t );
		S.contact = 1 - smoothstep( 0.08, 0.35, t );
		const fall = smoothstep( 0.25, 1, t );
		S.handle = 1 - fall * fall * ( 1.6 - 0.6 * fall );
		this._pose();
		return this;

	}

	/**
	 * Drives the plunger along its stroke, from rest at 0 to the end of its stroke, where its pin strikes the contact arm, at 1.
	 *
	 * @param {number} t
	 * @return {BreakerModel}
	 */
	plunge( t ) {

		this.state.plunger = t;
		this.groups.plunger.position.x = APART.plunger[ 0 ] * smoothstep( 0.25, 1, this.exploded ) + MCB.plunger.stroke * t;
		return this;

	}

	/**
	 * Bends the bimetal: its tip moves towards the latch along a parabola of the strip's free length, pushing the trip bar.
	 *
	 * @param {number} t - Deflection as a share of the deflection that trips, 1.08 mm for the stand-in strip.
	 * @param {number} [scale=1] - Multiplies the deflection drawn, to make it easier to see.
	 * @return {BreakerModel}
	 */
	bend( t, scale = 1 ) {

		this.state.bend = t;
		const D = t * deflection( BIMETAL.tripRise ) * scale, z0 = MCB.bimetal.clamp, L = MCB.bimetal.tip - z0;
		for ( const d of this._bend ) d.apply( ( p ) => {

			if ( p.z > z0 ) {

				const u = ( p.z - z0 ) / L;
				p.x -= D * u * u;

			}

		} );
		this.meshes.tripBar.position.x = - D;
		return this;

	}

	/**
	 * Tints the bimetal from its own colour towards a red heat as it warms.
	 *
	 * @param {number} t - 0 cold, 1 at the rise that trips.
	 * @return {BreakerModel}
	 */
	heat( t ) {

		if ( this._heat === undefined ) this._heat = { cold: new Color( this.colors.layerCold ), hot: new Color( this.colors.layerHot ), red: new Color( '#D2492F' ), shown: new Color() };
		const H = this._heat, k = Math.min( 1, Math.max( 0, t ) ) * 0.85;
		recolor( this.meshes.bimetalCold, H.shown.copy( H.cold ).lerp( H.red, k ) );
		recolor( this.meshes.bimetalHot, H.shown.copy( H.hot ).lerp( H.red, k ) );
		return this;

	}

	/**
	 * Shows the arc. Below 0.25 it burns between the parting contacts; by 0.35 its roots have run onto the upper runner and
	 * down the lower one so that it stands across the mouth of the chute; by 0.55 it is entering the plates and from there to
	 * 1 it is driven in and split into 14 short arcs in series, one between each pair of plates and the runners.
	 *
	 * @param {number} level - 0 out, 1 at full brightness and thickness.
	 * @param {number} position - 0 at the contacts to 1 deep in the chute.
	 * @return {BreakerModel}
	 */
	arc( level, position ) {

		const A = this.groups.arc;
		A.visible = level > 0.001;
		if ( ! A.visible ) return this;
		const ch = MCB.chute, p = position, split = smoothstep( 0.5, 0.85, p ), top = 30.0, low = 4.0;
		// the roots: on the contacts, then the upper one along the fixed contact's runner and the lower one down the runner
		// under the moving contact, until the arc stands across the mouth of the chute; then it is driven in
		const fixed = this.contactPoint( 'fixed', _v ), moving = this.contactPoint( 'moving', _w );
		const run = smoothstep( 0.05, 0.35, p ), mouth = ch.to + 0.8, x = mouth - smoothstep( 0.35, 1, p ) * ( mouth - ch.to + 9 );
		const topX = fixed.x + ( mouth - fixed.x ) * run, topZ = fixed.z + ( top - fixed.z ) * run;
		let lowX, lowZ;
		if ( run < 0.3 ) {

			const k = run / 0.3;
			lowX = moving.x + ( 57.0 - moving.x ) * k;
			lowZ = moving.z + ( 21.6 - moving.z ) * k;

		} else if ( run < 0.9 ) {

			const k = ( run - 0.3 ) / 0.6;
			lowX = 57.0 + ( 50.6 - 57.0 ) * k;
			lowZ = 21.6 + ( low - 21.6 ) * k;

		} else {

			lowX = 50.6 + ( mouth - 50.6 ) * ( run - 0.9 ) / 0.1;
			lowZ = low;

		}

		const along = p >= 0.35, r = 0.2 + 0.4 * level, bow = 1.8 * smoothstep( 0.1, 0.4, p ) * ( 1 - split );
		for ( let i = 0; i < 14; i ++ ) {

			// as one column: equal pieces from the lower root to the upper one, bowed towards the plates
			const u0 = i / 14, u1 = ( i + 1 ) / 14;
			const ax = ( along ? x : lowX + ( topX - lowX ) * u0 ) - bow * Math.sin( Math.PI * u0 ), az = lowZ + ( topZ - lowZ ) * u0;
			const bx = ( along ? x : lowX + ( topX - lowX ) * u1 ) - bow * Math.sin( Math.PI * u1 ), bz = lowZ + ( topZ - lowZ ) * u1;
			// split: the gap below plate i, from the runner or the plate under it, up to the runner or the plate over it
			const g0 = i === 0 ? low : ch.first + ch.pitch * ( i - 1 ) + ch.thickness / 2, g1 = i === 13 ? top : ch.first + ch.pitch * i - ch.thickness / 2;
			_q.set( ax + ( x - ax ) * split, 0, az + ( g0 - az ) * split );
			const ex = bx + ( x - bx ) * split, ez = bz + ( g1 - bz ) * split, dx = ex - _q.x, dz = ez - _q.z, l = Math.hypot( dx, dz );
			_dir.set( dx / Math.max( l, 1e-6 ), 0, dz / Math.max( l, 1e-6 ) );
			for ( let k = 0; k < 2; k ++ ) {

				const m = this.arcPieces[ i ][ k ], rr = k === 0 ? r * 0.5 : r * 2.6;
				m.position.copy( _q );
				m.quaternion.setFromUnitVectors( _up, _dir );
				m.scale.set( rr, Math.max( 1e-3, l ), rr );

			}

		}

		this.arcPieces[ 0 ][ 1 ].material.opacity = 0.55 * level;
		this.arcPieces[ 0 ][ 0 ].material.opacity = Math.min( 1, 1.5 * level );
		return this;

	}

	/**
	 * How many arcs burn in series for a position of the arc, 1 until it reaches the plates and 14 once it has been split.
	 *
	 * @param {number} position
	 * @return {number}
	 */
	arcCount( position ) {

		return 1 + Math.round( 13 * smoothstep( 0.5, 0.85, position ) );

	}

	/**
	 * Where a contact's face is now, in model coordinates.
	 *
	 * @param {'fixed'|'moving'} which
	 * @param {Vector3} [out]
	 * @return {Vector3}
	 */
	contactPoint( which, out = new Vector3() ) {

		const [ cx, cz ] = MCB.contact;
		if ( which === 'fixed' ) return out.set( cx, 0, cz );
		const [ qx, qz ] = MCB.carrier, a = this.carrierGroup.rotation.y;
		const dx = cx - qx, dz = cz - qz;
		return out.set( qx + dx * Math.cos( a ) + dz * Math.sin( a ), 0, qz - dx * Math.sin( a ) + dz * Math.cos( a ) );

	}

	/** Places the handle, the carrier, the latch and the spring from `state`. */
	_pose() {

		const S = this.state, swing = MCB.grip.swing * DEG, h = - swing + 2 * swing * S.handle;
		this.handleGroup.rotation.y = h;
		this.carrierGroup.rotation.y = - MCB.opening * DEG * ( 1 - S.contact );
		this.latchGroup.rotation.y = 15 * DEG * ( 1 - S.latch );
		// the spring runs from a crank pin on the handle, opposite the grip, to the pin on the carrier
		const k = 4.0, kx = PX - k * Math.sin( h ), kz = PZ - k * Math.cos( h );
		const [ qx, qz ] = MCB.carrier, a = this.carrierGroup.rotation.y, dx = 57.0 - qx, dz = 46.0 - qz;
		const lx = qx + dx * Math.cos( a ) + dz * Math.sin( a ), lz = qz - dx * Math.sin( a ) + dz * Math.cos( a );
		const s = this.meshes.spring, L = Math.hypot( lx - kx, lz - kz );
		s.position.set( kx, 0, kz );
		s.rotation.set( 0, - Math.atan2( lz - kz, lx - kx ), 0 );
		s.scale.set( L / this._springLength, 1, 1 );
		return this;

	}

	/** The ball around everything under `root` from `centre`, recomputed in the present state. */
	measure() {

		return radius( this.root, this.centre );

	}

}

/** `_flip` lays strokes drawn in ( u, v ) onto the front: u runs towards −Y and v towards +X. */
const _flip = /*@__PURE__*/ new Matrix4().set( 0, 1, 0, 0, - 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1 );

/**
 * Lets a part bend in place: keeps its first shape, and `apply( fn )` writes a moved copy into the mesh and its outlines, where
 * `fn( p )` moves one point. Creates nothing after it is made.
 *
 * @param {Mesh} mesh - Made with `inkedMesh`.
 * @return {{apply: function(function(Vector3):void):void}}
 */
function deformable( mesh ) {

	const position = mesh.geometry.attributes.position, base = Float32Array.from( position.array ), p = new Vector3();
	const edges = mesh.children.find( ( c ) => c.isLineSegments2 ), buffer = edges ? edges.geometry.attributes.instanceStart.data : null;
	const edgeBase = buffer ? Float32Array.from( buffer.array ) : null;
	return {
		apply( fn ) {

			const a = position.array;
			for ( let i = 0; i < a.length; i += 3 ) {

				p.set( base[ i ], base[ i + 1 ], base[ i + 2 ] );
				fn( p );
				a[ i ] = p.x;
				a[ i + 1 ] = p.y;
				a[ i + 2 ] = p.z;

			}

			position.needsUpdate = true;
			if ( ! buffer ) return;
			const e = buffer.array;
			for ( let i = 0; i < e.length; i += 3 ) {

				p.set( edgeBase[ i ], edgeBase[ i + 1 ], edgeBase[ i + 2 ] );
				fn( p );
				e[ i ] = p.x;
				e[ i + 1 ] = p.y;
				e[ i + 2 ] = p.z;

			}

			buffer.needsUpdate = true;
			mesh.geometry.boundingSphere = null;

		}
	};

}

const _p = /*@__PURE__*/ new Vector3();

/** Radius of the ball around everything under `object` from `centre`, in the object's own coordinates. */
function radius( object, centre ) {

	let r = 0;
	object.updateMatrixWorld( true );
	object.traverse( ( o ) => {

		if ( ! o.isMesh || o.isLineSegments2 || ! o.geometry.attributes.position || o.material.isMeshBasicMaterial ) return;
		if ( ! o.parent.visible ) return;
		const p = o.geometry.attributes.position;
		for ( let i = 0; i < p.count; i ++ ) r = Math.max( r, _p.fromBufferAttribute( p, i ).applyMatrix4( o.matrixWorld ).distanceTo( centre ) );

	} );
	return r;

}
