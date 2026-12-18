// The Schmidt SON 28 hub dynamo, polished, 32 holes, as one object that every chapter of the dynamo article starts from,
// together with the electrical model of its generator that the chapters share.
//
// The outside follows the maker's published sizes and the profile traced from the maker's half-section drawing, which carries no
// dimensions and was scaled from the published flange spacing; the inside follows the same drawing. Every value below says
// whether it is printed by the maker (exact), read off the drawing or a photograph (measured, with its error), worked out from
// other values (derived), or has no published value (assumed, with the reason the number was chosen).
//
// Millimetres. The axle runs along Z, the origin is the middle of the hub, the connector and its two terminals are on the +Z
// side with the terminals standing up along +Y, and the left flange (−Z) has its spoke holes at angles k · 22.5 degrees from
// +X while the right flange's are half a pitch round, as `wheelGeometry` laces a wheel. The shell, the magnets and the flanges
// turn about the axle; the axle, the stator, the bearings' inner rings, the connector and the end caps stand still.
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Matrix4, Mesh, Path, Shape, ShapeUtils, Vector2, Vector3 } from 'naz.js';
import { HeadlightMaterial, Section, getStage, inkedMesh, lettering, palette, parts, recolor, sculpt, smoothstep, wheelGeometry } from 'naz.js/explain';

const DEG = Math.PI / 180, TAU = Math.PI * 2;

// --- facts -----------------------------------------------------------------------------------------------------------------

/**
 * Sizes of the hub in millimetres and grams, each with its source and kind.
 */
export const SON28 = {
	weight: 440, // g, exact
	fork: 100, // over the end caps' outer faces, exact
	axle: { diameter: 9, length: 107.3, bore: 5.2 }, // diameter exact; length measured on the drawing, ±0.5; bore assumed, to pass the 5 mm skewer
	flanges: { spacing: 62, pitch: 54, holes: 16, diameter: 63.5 }, // spacing, pitch circle and 32 holes exact; diameter measured, ±1
	flange: { inner: 29.2, tip: 3.4, atPitch: 3.8, root: 4.6, hole: 2.4, sink: 0.5 }, // thickness measured on the drawing, ±0.4; hole and countersink assumed for 2 mm spokes
	body: { diameter: 62.0, waist: 40.8 }, // measured on the drawing, ±1
	band: 5, // half width of the engraved band, taken as the cylindrical middle of the traced profile, ±1
	wall: 1.4, // shell wall plus steel ring over the magnets, measured, ±0.4; used as the wall everywhere, assumed
	joint: 5, // where the two shell halves meet, at one edge of the band; assumed, the joint is not published
	endWall: [ 26.4, 27.7 ], // inner face of the shell's end wall and the bearing's shoulder, measured on the drawing, ±0.5
	shellEnd: { z: 36.0, r: 15.0, bore: 13.0, hole: 7.4 }, // end of the shell round the bearing, measured on the drawing, ±0.7
	cap: { across: 18, outer: 50, inner: 38, connectorSide: 45, teeth: 48 }, // across, outer and inner face measured, ±1; on the connector side the inner face is assumed at 45 to clear the terminals; teeth assumed
	connector: { from: 36.4, to: 45.0, radius: 10.0 }, // black sleeve; its length measured on the drawing, ±1; its radius assumed
	terminals: { width: 4.8, thickness: 0.8, z: 43, top: 16.3, apart: 6.2, hole: 1.4 }, // 4.8 × 0.8 exact; z and top measured, ±1; spacing and dimple hole assumed
	bearing: { bore: 9, outside: 26, width: 8, centre: 31.7, balls: 7, ball: 4.76 }, // 629-2RS measured by others; centre measured, ±0.5; ball count and size assumed (usual for this size)
	magnets: { inner: 53.8, outer: 59.4, length: 16.0, poles: 26, gap: 0.3 }, // measured on the drawing, ±0.5; 26 poles reported; equal blocks and the gap between them assumed
	ring: { outer: 60.2 }, // copper-plated steel ring under the shell; its thickness assumed, the split of the 1.4 mm wall is not visible
	claws: { outer: 52.8, inner: 46.8, band: 22.7, sheet: 1.4, root: 18, tip: 6, gap: 2.0, slit: 1.6 }, // band measured, ±0.5; sheet (which puts the plates' outer faces 28.3 apart, as drawn), bend, widths in degrees, tip gap and slit assumed
	coil: { inner: 15.2, outer: 32.0, length: 22.3, cheek: 0.6 }, // winding envelope measured, ±0.5; cheek thickness assumed
	core: { inner: 9.6, outer: 14.0 }, // laminated sleeve, measured, ±0.5
	tube: { turns: 7, diameter: 2.7, radius: 17.35 } // pressure tube, measured, ±0.3
};

const S = SON28, POLE = TAU / S.magnets.poles, CLAW_PITCH = TAU / 13;
const R_AXLE = S.axle.diameter / 2, R_BORE = S.axle.bore / 2, AXLE_END = S.axle.length / 2;
const R_MAG_IN = S.magnets.inner / 2, R_MAG_OUT = S.magnets.outer / 2, R_RING = S.ring.outer / 2;
const CLAW_OUT = S.claws.outer / 2, CLAW_MID = CLAW_OUT - S.claws.sheet, BEND = CLAW_OUT - 2 * S.claws.sheet; // centre of each claw's bend, radially
const BAND = S.claws.band / 2, PLATE_IN = BAND + S.claws.sheet, PLATE_OUT = BAND + 2 * S.claws.sheet; // the plates' inner and outer faces
const COIL_HALF = S.coil.length / 2, R_CORE_IN = S.core.inner / 2, R_CORE = S.core.outer / 2;
const FLANGE_R = S.flanges.diameter / 2, PITCH_R = S.flanges.pitch / 2, FLANGE_Z = S.flanges.spacing / 2;

/** The outer profile of the body traced on the drawing every 2 mm: [ distance from the middle, radius ], measured, ±0.5. */
export const PROFILE = [[ 0, 31.0 ], [ 4, 31.0 ], [ 6, 30.9 ], [ 8, 30.4 ], [ 10, 29.7 ], [ 12, 28.9 ], [ 14, 28.0 ], [ 16, 26.7 ], [ 18, 25.3 ], [ 20, 23.7 ], [ 22, 21.8 ], [ 24, 20.5 ], [ 26, 20.4 ], [ 28, 21.6 ]];

/** Angle of the right plate's slit, through which the coil's leads leave; the terminals stand at the same angle. */
export const SLIT = Math.PI / 2;

/**
 * The shell's turn at which the north magnets stand over the claws of the right plate, so that the flux through the coil is
 * greatest one way. The right plate's claws stand half a claw pitch either side of its slit and the north magnets are the
 * even blocks, block k at k · 360/26 degrees.
 */
export const ALIGNED = SLIT + CLAW_PITCH / 2;

// --- the generator ---------------------------------------------------------------------------------------------------------

/**
 * The electrical model of the generator, in SI units. The pole count is reported by two independent sources; the constant
 * `k`, the inductance and the resistance were fitted to an independent laboratory test of the cylindrical predecessor (the
 * SON 28 klassik) and are checked against the maker's curves for the current hub; the wheel's circumference is assumed to
 * be that of the test wheel, 702 mm across, for both of the maker's diagrams, which do not state it.
 */
export const GENERATOR = {
	poles: 26, // reported
	pairs: 13, // derived: one electrical cycle every two poles
	k: 0.095, // V s, E_rms = k ω_e; derived, klassik
	inductance: 0.16, // H, derived, klassik (0.14 to 0.18)
	resistance: 5, // Ω, derived, klassik (3 to 7); includes load-dependent iron loss
	linkage: 0.134, // Wb-turns, peak flux linkage √2 k, derived
	circumference: 2.205, // m, assumed: the 702 mm test wheel
	shortCircuit: 0.59, // A, k / L, derived
	rated: { volts: 6, watts: 3, kmh: 15 } // exact
};

/** The maker's mechanical power input against speed, read off its diagram to ±0.05 W: km/h, and W with the lights on, off, and for a hub without a generator. */
export const DRAG = {
	speeds: [ 0, 2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5, 25, 27.5, 30 ],
	on: [ 0, 0.39, 0.82, 1.43, 2.22, 3.13, 4.01, 4.72, 5.21, 5.66, 6.02, 6.30, 6.47 ],
	off: [ 0, 0.07, 0.13, 0.22, 0.32, 0.45, 0.64, 0.77, 0.91, 1.07, 1.23, 1.36, 1.50 ],
	bare: [ 0, NaN, NaN, NaN, NaN, 0.27, 0.33, 0.36, 0.42, 0.48, 0.52, 0.56, 0.62 ] // the diagram starts at 12.5 km/h
};

/**
 * The maker's electrical power out against speed, read off its diagram to ±0.03 W: with its LED headlamp as the only load,
 * and the most a charger can draw. Below 5 km/h the curves cannot be read apart; the zero at standstill is the obvious end
 * and the straight line from it to 5 km/h is assumed.
 */
export const OUTPUT = {
	speeds: [ 0, 5, 6, 7, 8, 9, 10, 12, 14, 15, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40 ],
	lamp: [ 0, 0.70, 0.99, 1.28, 1.57, 1.85, 2.10, 2.49, 2.87, 3.00, 3.09, 3.25, 3.35, 3.42, 3.49, 3.55, 3.61, 3.65, 3.67, 3.70, 3.72, 3.74, 3.75 ],
	charger: [ 0, 1.20, 1.59, 1.98, 2.38, 2.78, 3.20, 4.10, 5.03, 5.50, 5.97, 6.95, 7.90, 8.87, 9.86, 10.85, 11.84, 12.80, 13.66, 14.53, 15.38, 16, NaN ]
};

/** The independent laboratory test of the SON 28 klassik into 12.1 Ω in a 702 mm wheel: km/h, V, efficiency and idle loss in W. Reported; sister model. */
export const KLASSIK = { load: 12.1, speeds: [ 10, 20, 30, 50 ], volts: [ 5.0, 6.3, 6.7, 7.1 ], efficiency: [ 0.67, 0.59, 0.53, 0.40 ], idle: [ 0.2, 0.8, 1.6, 4.8 ] };

/** The German legal test with a 12 Ω load: at least 3 V at 5 km/h and 5.7 V at 15 km/h, at most 7.5 V up to 30 km/h. Reported. */
export const LEGAL = { load: 12, least: [[ 5, 3.0 ], [ 15, 5.7 ]], most: 7.5, upTo: 30 };

/** Linear interpolation in a table, holding the ends, and skipping gaps marked NaN. */
function lookup( xs, ys, x ) {

	if ( x <= xs[ 0 ] ) return ys[ 0 ];
	for ( let i = 1; i < xs.length; i ++ ) {

		if ( x > xs[ i ] && i < xs.length - 1 ) continue;
		const a = ys[ i - 1 ], b = ys[ i ];
		if ( Number.isNaN( b ) ) return a;
		if ( Number.isNaN( a ) ) return b;
		return a + ( b - a ) * Math.min( 1, ( x - xs[ i - 1 ] ) / ( xs[ i ] - xs[ i - 1 ] ) );

	}

	return ys[ ys.length - 1 ];

}

/**
 * Turns of the wheel a second at a riding speed, in the assumed 2.205 m wheel.
 *
 * @param {number} kmh
 * @return {number}
 */
export const wheelTurns = ( kmh ) => kmh / 3.6 / GENERATOR.circumference;

/**
 * Frequency of the voltage, 13 cycles a turn of the wheel, about 1.64 Hz for each km/h.
 *
 * @param {number} kmh
 * @return {number} Hz.
 */
export const frequency = ( kmh ) => GENERATOR.pairs * wheelTurns( kmh );

/**
 * Open-circuit voltage, rms: E = k ω_e, about 0.98 V for each km/h.
 *
 * @param {number} kmh
 * @return {number} V.
 */
export const emf = ( kmh ) => GENERATOR.k * TAU * frequency( kmh );

/**
 * Losses with the lights off from the maker's curve: iron loss in the claws and core, and the bearings and seals.
 *
 * @param {number} kmh
 * @return {number} W.
 */
export const idleLoss = ( kmh ) => lookup( DRAG.speeds, DRAG.off, kmh );

/**
 * The bearings and seals alone, from the maker's hub without a generator, scaled down in proportion below 12.5 km/h where
 * the curve stops (assumed).
 *
 * @param {number} kmh
 * @return {number} W.
 */
export const bearingLoss = ( kmh ) => kmh >= 12.5 ? lookup( DRAG.speeds, DRAG.bare, kmh ) : DRAG.bare[ 5 ] * kmh / 12.5;

/**
 * Power into the maker's LED headlamp, read off its curve.
 *
 * @param {number} kmh
 * @return {number} W.
 */
export const lampPower = ( kmh ) => lookup( OUTPUT.speeds, OUTPUT.lamp, kmh );

/**
 * The most a charger can draw, from the maker's curve, which ends at 16 W near 37.6 km/h.
 *
 * @param {number} kmh
 * @return {number} W.
 */
export const chargerPower = ( kmh ) => lookup( OUTPUT.speeds, OUTPUT.charger, kmh );

/**
 * The maker's mechanical input with the lights on.
 *
 * @param {number} kmh
 * @return {number} W.
 */
export const dragOn = ( kmh ) => lookup( DRAG.speeds, DRAG.on, kmh );

/**
 * The generator driving a resistive load: a source E = k ω_e in series with L and R. With `load` Infinity the circuit is
 * open. Creates nothing when `out` is given.
 *
 * @param {number} kmh
 * @param {number} [load=12.1] - Ω.
 * @param {Object} [out]
 * @return {{kmh: number, turns: number, frequency: number, omega: number, emf: number, reactance: number, current: number, volts: number,
 *     output: number, copper: number, idle: number, bearings: number, input: number, efficiency: number, drag: number, phase: number}}
 *     Turns of the wheel a second, Hz, rad/s, V rms, Ω, A rms, V rms at the load, W out, W lost in R, W idle (iron and
 *     bearings, from the maker's curve), W of that in the bearings alone, W in, efficiency, the drag at the tyre in N, and
 *     the angle by which the current lags the voltage source.
 */
export function generator( kmh, load = 12.1, out = {} ) {

	const G = GENERATOR, v = Math.max( 0, kmh );
	out.kmh = v;
	out.turns = wheelTurns( v );
	out.frequency = frequency( v );
	out.omega = TAU * out.frequency;
	out.emf = G.k * out.omega;
	out.reactance = out.omega * G.inductance;
	const open = ! Number.isFinite( load ), series = G.resistance + ( open ? 0 : load );
	out.current = open || v === 0 ? 0 : out.emf / Math.hypot( series, out.reactance );
	out.volts = open ? out.emf : out.current * load;
	out.output = open ? 0 : out.current * out.current * load;
	out.copper = out.current * out.current * G.resistance;
	out.idle = idleLoss( v );
	out.bearings = bearingLoss( v );
	out.input = out.output + out.copper + out.idle;
	out.efficiency = out.input > 0 ? out.output / out.input : 0;
	out.drag = v > 0 ? out.input / ( v / 3.6 ) : 0;
	out.phase = Math.atan2( out.reactance, series );
	return out;

}

/**
 * The flux through the coil for a turn of the shell, as a share of its peak: 1 when the north magnets stand over the right
 * plate's claws, −1 one pole later. Its shape is assumed sinusoidal; no waveform of this hub is published.
 *
 * @param {number} angle - The shell's turn, radians, as given to `DynamoModel.turn`.
 * @return {number}
 */
export const linkage = ( angle ) => Math.cos( GENERATOR.pairs * ( angle - ALIGNED ) );

// --- construction helpers --------------------------------------------------------------------------------------------------

/** Signed area of an outline of [ x, y ] points; positive when it runs anticlockwise seen from +Z. */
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
 * @param {BufferGeometry} g
 * @return {BufferGeometry}
 */
function outward( g ) {

	if ( g.index ) {

		const flat = g.toNonIndexed();
		flat.userData = g.userData;
		g = flat;

	}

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
 * A closed solid along Z through outlines of [ x, y ] points that all have the same count, with straight holes through it.
 * A chamfer is made by giving the first or last outline smaller than its neighbour.
 *
 * @param {Array<{z: number, pts: Array<Array<number>>}>} sections - In order along Z.
 * @param {Array<Array<Array<number>>>} [holes] - Outlines cut from the first section to the last.
 * @param {number} [crease=40] - Degrees.
 * @return {BufferGeometry}
 */
function prism( sections, holes = [], crease = 40 ) {

	if ( sections[ 0 ].z > sections[ sections.length - 1 ].z ) sections = sections.slice().reverse();
	if ( area( sections[ 0 ].pts ) < 0 ) sections = sections.map( ( s ) => ( { z: s.z, pts: s.pts.slice().reverse() } ) );
	holes = holes.map( ( h ) => area( h ) > 0 ? h.slice().reverse() : h );
	const pos = [], first = sections[ 0 ], last = sections[ sections.length - 1 ];
	const wall = ( z0, a, z1, b ) => {

		for ( let i = 0; i < a.length; i ++ ) {

			const j = ( i + 1 ) % a.length;
			pos.push( a[ i ][ 0 ], a[ i ][ 1 ], z0, b[ j ][ 0 ], b[ j ][ 1 ], z1, a[ j ][ 0 ], a[ j ][ 1 ], z0 );
			pos.push( a[ i ][ 0 ], a[ i ][ 1 ], z0, b[ i ][ 0 ], b[ i ][ 1 ], z1, b[ j ][ 0 ], b[ j ][ 1 ], z1 );

		}

	};

	for ( let k = 0; k + 1 < sections.length; k ++ ) wall( sections[ k ].z, sections[ k ].pts, sections[ k + 1 ].z, sections[ k + 1 ].pts );
	for ( const h of holes ) wall( first.z, h, last.z, h );
	const cap = ( s, sign ) => {

		const contour = s.pts.map( ( p ) => new Vector2( p[ 0 ], p[ 1 ] ) ), inner = holes.map( ( h ) => h.map( ( p ) => new Vector2( p[ 0 ], p[ 1 ] ) ) );
		const all = contour.concat( ...inner );
		for ( const [ a, b, c ] of ShapeUtils.triangulateShape( contour, inner ) ) {

			const A = all[ a ], B = all[ b ], C = all[ c ], facing = ( B.x - A.x ) * ( C.y - A.y ) - ( B.y - A.y ) * ( C.x - A.x );
			if ( Math.abs( facing ) < 1e-7 ) continue;
			const [ q, r ] = facing * sign > 0 ? [ B, C ] : [ C, B ];
			pos.push( A.x, A.y, s.z, q.x, q.y, s.z, r.x, r.y, s.z );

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

/** Points of an arc of [ x, y ] about the axle, angles from +X towards +Y, both ends included. */
function arc( r, a0, a1, n, out = [] ) {

	for ( let i = 0; i <= n; i ++ ) {

		const a = a0 + ( a1 - a0 ) * i / n;
		out.push( [ r * Math.cos( a ), r * Math.sin( a ) ] );

	}

	return out;

}

/** A circle of [ x, y ] points. */
function circle( r, n = 32, x = 0, y = 0 ) {

	const out = [];
	for ( let i = 0; i < n; i ++ ) out.push( [ x + r * Math.cos( i / n * TAU ), y + r * Math.sin( i / n * TAU ) ] );
	return out;

}

/** A solid of revolution about Z from [ radius, z ] pairs, listed anticlockwise as for `parts.revolve`. */
function turned( profile, segments = 64 ) {

	if ( profile[ 0 ][ 0 ] > 0 ) profile = [ ...profile, profile[ 0 ] ];
	return outward( parts.revolve( profile, segments ).rotateX( Math.PI / 2 ) );

}

/** The same solid mirrored to the other side of the middle of the hub, still facing outwards. */
function mirrored( g ) {

	const m = g.clone().scale( 1, 1, - 1 );
	if ( g.userData.ink ) {

		const ink = Float32Array.from( g.userData.ink );
		for ( let i = 2; i < ink.length; i += 3 ) ink[ i ] = - ink[ i ];
		m.userData.ink = ink;

	}

	return outward( m );

}

/** Ink circles on a surface of revolution, as line segments: one per [ radius, z ]. */
function inkRings( rings, n = 64, phase = 0 ) {

	const out = [];
	for ( const [ r, z ] of rings ) for ( let i = 0; i < n; i ++ ) {

		const a = phase + i / n * TAU, b = phase + ( i + 1 ) / n * TAU;
		out.push( r * Math.cos( a ), r * Math.sin( a ), z, r * Math.cos( b ), r * Math.sin( b ), z );

	}

	return out;

}

/** Smooth radius of the body at a distance from the middle, through the traced profile (a monotone cubic). */
function bodyRadius( z ) {

	const P = PROFILE, x = Math.min( Math.abs( z ), P[ P.length - 1 ][ 0 ] );
	let i = Math.min( P.length - 2, Math.floor( x / 2 ) );
	while ( i > 0 && P[ i ][ 0 ] > x ) i --;
	const slope = ( k ) => {

		if ( k === 0 ) return 0;
		if ( k === P.length - 1 ) return ( P[ k ][ 1 ] - P[ k - 1 ][ 1 ] ) / 2;
		const a = ( P[ k ][ 1 ] - P[ k - 1 ][ 1 ] ) / 2, b = ( P[ k + 1 ][ 1 ] - P[ k ][ 1 ] ) / 2;
		return a * b <= 0 ? 0 : 2 * a * b / ( a + b );

	};

	const t = ( x - P[ i ][ 0 ] ) / 2, h00 = 2 * t ** 3 - 3 * t * t + 1, h10 = t ** 3 - 2 * t * t + t, h01 = - 2 * t ** 3 + 3 * t * t, h11 = t ** 3 - t * t;
	return h00 * P[ i ][ 1 ] + h10 * 2 * slope( i ) + h01 * P[ i + 1 ][ 1 ] + h11 * 2 * slope( i + 1 );

}

/** Radius of the shell's inside at a distance from the middle: the body less the wall, measured across the wall. */
function innerRadius( z ) {

	const d = ( bodyRadius( Math.abs( z ) + 0.05 ) - bodyRadius( Math.max( 0, Math.abs( z ) - 0.05 ) ) ) / 0.1;
	return bodyRadius( z ) - S.wall * Math.sqrt( 1 + d * d );

}

/**
 * Thickness of a flange at a radius as modelled: flat through the ring of holes at the mean of the 3.4 mm measured at the tip
 * and the 3.8 mm at the pitch circle, both ±0.4, then thickening inside the holes to the 4.6 mm measured at 23 mm, the inner
 * face flat.
 */
function flangeThickness( r ) {

	const F = S.flange, flat = ( F.tip + F.atPitch ) / 2, from = PITCH_R - S.flange.hole / 2 - S.flange.sink - 0.4;
	return r >= from ? flat : flat + ( from - r ) * ( F.root - flat ) / ( from - 23 );

}

/**
 * The outside of the shell from end to end as [ radius, z ] with z rising: the end round the bearing, the outer face of the
 * flange's root, the body traced from the drawing with the band's edge grooved, and the same on the other side.
 */
function shellOutside() {

	const half = [], E = S.shellEnd, F = S.flange.inner, face = ( r ) => F + flangeThickness( r );
	// outer end, rounded onto the end face, then up the flange's outer face to where the flange's own wedge takes over, and
	// inside the flange back to its inner face and the root
	half.push( [ E.r, - E.z ], [ E.r + 0.6, - E.z + 0.4 ], [ 17.0, - 35.0 ], [ 19.0, - 34.6 ], [ 22.3, - face( 22.3 ) ], [ 23.5, - face( 23.5 ) + 0.3 ], [ 23.5, - F ], [ 23.4, - 29.0 ], [ 22.4, - 28.6 ] );
	for ( let z = - 28; z <= 0.001; z += 0.5 ) half.push( [ bodyRadius( z ), z ] );
	const all = [];
	for ( const p of half ) all.push( p );
	for ( let i = half.length - 2; i >= 0; i -- ) all.push( [ half[ i ][ 0 ], - half[ i ][ 1 ] ] );
	// a fine groove at the band's edge opposite the joint
	const out = [];
	for ( const p of all ) {

		if ( Math.abs( p[ 1 ] + S.band ) < 0.3 ) continue;
		out.push( p );
		if ( Math.abs( p[ 1 ] + S.band + 0.5 ) < 1e-6 ) {

			const r = bodyRadius( S.band );
			out.push( [ r, - S.band - 0.2 ], [ r - 0.2, - S.band - 0.1 ], [ r - 0.2, - S.band + 0.1 ], [ r, - S.band + 0.2 ] );

		}

	}

	return out;

}

/** The inside of the shell from end to end as [ radius, z ]: bearing seat, shoulder, end wall, the wall, and the seat of the magnets' ring. */
function shellInside() {

	const E = S.shellEnd, [ face, shoulder ] = S.endWall, seat = S.magnets.length / 2 + 0.05, half = [];
	half.push( [ E.bore, - E.z ], [ E.bore, - shoulder ], [ E.hole, - shoulder ], [ E.hole, - face ] );
	for ( let z = - face; z < - seat; z = Math.min( z + 0.5, - seat ) ) half.push( [ innerRadius( z ), z ] );
	half.push( [ innerRadius( seat ), - seat ], [ R_RING, - seat ] );
	const out = half.slice();
	for ( let i = half.length - 1; i >= 0; i -- ) out.push( [ half[ i ][ 0 ], - half[ i ][ 1 ] ] );
	return out;

}

/** The part of a run of [ radius, z ] points between two heights, cut exactly at them. */
function between( pts, z0, z1 ) {

	const out = [];
	for ( let i = 0; i < pts.length; i ++ ) {

		const p = pts[ i ];
		if ( p[ 1 ] >= z0 - 1e-9 && p[ 1 ] <= z1 + 1e-9 ) {

			if ( out.length === 0 && i > 0 && pts[ i - 1 ][ 1 ] < z0 && p[ 1 ] > z0 ) {

				const q = pts[ i - 1 ], t = ( z0 - q[ 1 ] ) / ( p[ 1 ] - q[ 1 ] );
				out.push( [ q[ 0 ] + ( p[ 0 ] - q[ 0 ] ) * t, z0 ] );

			}

			out.push( p );

		} else if ( p[ 1 ] > z1 && out.length > 0 ) {

			const q = pts[ i - 1 ];
			if ( q[ 1 ] < z1 ) {

				const t = ( z1 - q[ 1 ] ) / ( p[ 1 ] - q[ 1 ] );
				out.push( [ q[ 0 ] + ( p[ 0 ] - q[ 0 ] ) * t, z1 ] );

			}

			break;

		}

	}

	return out;

}

/** One half of the shell between two heights, as a closed profile: along the outside, back along the inside. */
function shellHalf( z0, z1 ) {

	const outside = between( shellOutside(), z0, z1 ), inside = between( shellInside(), z0, z1 ).reverse();
	return turned( [ ...outside, ...inside ], 128 );

}

/**
 * A flange: a disc with its spoke holes countersunk on both faces, its outer face sloping as measured and its rim rounded,
 * on the +Z side; `phase` turns the holes.
 *
 * @param {number} phase
 * @return {BufferGeometry}
 */
function flangeGeometry( phase ) {

	const n = S.flanges.holes, rHole = S.flange.hole / 2, shape = new Shape();
	shape.absarc( 0, 0, FLANGE_R, 0, TAU, false );
	shape.holes.push( new Path().absarc( 0, 0, 22.5, 0, TAU, true ) );
	for ( let k = 0; k < n; k ++ ) {

		const a = phase + k * TAU / n;
		shape.holes.push( new Path().absarc( PITCH_R * Math.cos( a ), PITCH_R * Math.sin( a ), rHole, 0, TAU, true ) );

	}

	// the chamfer that the extrusion gives every rim makes the countersinks of the holes and rounds the flange's tip; inside
	// the holes a turned wedge thickens it towards its root
	const depth = flangeThickness( FLANGE_R ), from = PITCH_R - S.flange.hole / 2 - S.flange.sink - 0.4, face = S.flange.inner + depth;
	const disc = parts.extrude( shape, depth, { chamfer: S.flange.sink, curveSegments: 20 } ).translate( 0, 0, S.flange.inner + depth / 2 );
	const wedge = turned( [[ 22.3, face - 0.1 ], [ from, face - 0.1 ], [ from, face ], [ 22.3, S.flange.inner + flangeThickness( 22.3 ) ]], 128 );
	return parts.assemble( [ outward( disc ), wedge ] );

}

/**
 * The claws of one plate and the plate itself, on the +Z side: a disc with a radial slit, from the core out to the bend, and
 * 13 tapered fingers bent over the coil towards −Z, the first claw half a claw pitch past the slit.
 *
 * @param {number} slit - Angle of the slit.
 * @return {BufferGeometry}
 */
function plateGeometry( slit ) {

	const C = S.claws, half = C.slit / 2, outline = [];
	arc( BEND, slit + half / BEND, slit + TAU - half / BEND, 156, outline );
	arc( R_CORE, slit + TAU - half / R_CORE, slit + half / R_CORE, 64, outline );
	const pieces = [ prism( [ { z: PLATE_IN, pts: outline }, { z: PLATE_OUT, pts: outline } ] ) ];
	const tip = - BAND + C.gap, length = BAND - tip, across = 8;
	for ( let k = 0; k < 13; k ++ ) {

		const centre = slit + ( k + 0.5 ) * CLAW_PITCH, rings = [];
		const ring = ( width, ri, zi, ro, zo ) => {

			const pts = [], w = width * DEG / 2;
			for ( let j = 0; j <= across; j ++ ) {

				const a = centre - w + 2 * w * j / across;
				pts.push( [ ro * Math.cos( a ), ro * Math.sin( a ), zo ] );

			}

			for ( let j = across; j >= 0; j -- ) {

				const a = centre - w + 2 * w * j / across;
				pts.push( [ ri * Math.cos( a ), ri * Math.sin( a ), zi ] );

			}

			return pts;

		};

		// the bend, a quarter turn about a circle at the plate's rim, then the finger tapering to its tip
		for ( let i = 0; i <= 6; i ++ ) {

			const b = i / 6 * Math.PI / 2;
			rings.push( ring( C.root, BEND + C.sheet * Math.sin( b ), BAND + C.sheet * Math.cos( b ), BEND + 2 * C.sheet * Math.sin( b ), BAND + 2 * C.sheet * Math.cos( b ) ) );

		}

		for ( let i = 1; i <= 8; i ++ ) {

			const z = BAND - length * i / 8, w = C.root + ( C.tip - C.root ) * i / 8;
			rings.push( ring( w, CLAW_MID, z, CLAW_OUT, z ) );

		}

		pieces.push( outward( sculpt.loft( rings, { crease: 35 } ) ) );

	}

	return parts.assemble( pieces );

}

/**
 * Flat text laid on a surface: `map( x, y )` takes a point of the text's plane to [ x, y, z ] on the surface.
 *
 * @param {Array<Array<number>>} lines - From `lettering.strokes`.
 * @param {number} width - Of the strokes.
 * @param {function(number, number):Array<number>} map
 * @param {function(number, number, number):Array<number>} normal
 * @return {BufferGeometry}
 */
function engraving( lines, width, map, normal ) {

	const g = lettering.ribbon( lines, width, { round: 6 } ), p = g.attributes.position, n = g.attributes.normal;
	for ( let i = 0; i < p.count; i ++ ) {

		const q = map( p.getX( i ), p.getY( i ) ), m = normal( q[ 0 ], q[ 1 ], q[ 2 ] );
		p.setXYZ( i, q[ 0 ], q[ 1 ], q[ 2 ] );
		n.setXYZ( i, m[ 0 ], m[ 1 ], m[ 2 ] );

	}

	return g;

}

/** A spade terminal 4.8 mm wide standing up along +Y, its faces square to the axle, with rounded top corners and a dimple hole. */
function terminalGeometry( x ) {

	const T = S.terminals, w = T.width / 2, top = T.top, base = S.connector.radius - 1.5, r = 0.7, pts = [[ x - w, base ], [ x + w, base ]];
	for ( let i = 0; i <= 4; i ++ ) pts.push( [ x + w - r + r * Math.cos( i / 4 * Math.PI / 2 ), top - r + r * Math.sin( i / 4 * Math.PI / 2 ) ] );
	for ( let i = 0; i <= 4; i ++ ) pts.push( [ x - w + r - r * Math.sin( i / 4 * Math.PI / 2 ), top - r + r * Math.cos( i / 4 * Math.PI / 2 ) ] );
	const z0 = T.z - T.thickness / 2, z1 = T.z + T.thickness / 2;
	return prism( [ { z: z0, pts }, { z: z1, pts } ], [ circle( T.hole / 2, 12, x, top - 2.6 ) ] );

}

// --- the model -------------------------------------------------------------------------------------------------------------

/**
 * How far each group moves along the axle when the hub is taken fully apart, mm, and the part of the slider over which it
 * moves: the outer parts first, in the order of the drawing from the outside in.
 */
export const APART = {
	capLeft: [ - 92, 0.0, 0.35 ], bearingLeft: [ - 92, 0.08, 0.45 ], shellLeft: [ - 80, 0.16, 0.55 ], magnets: [ - 64, 0.3, 0.7 ], plateLeft: [ - 38, 0.5, 0.95 ],
	stator: [ 0, 0, 1 ], axle: [ 0, 0, 1 ],
	plateRight: [ 38, 0.5, 0.95 ], shellRight: [ 52, 0.16, 0.55 ], bearingRight: [ 66, 0.08, 0.45 ], connector: [ 69, 0.04, 0.4 ], capRight: [ 72, 0.0, 0.35 ]
};

/** Each part that the cut opens, with the angle and spacing of its hatching, alternated between parts that touch. */
const HATCH = [
	[ 'shellLeft', 45, 0.9 ], [ 'shellRight', 45, 0.9 ], [ 'flangeLeft', 45, 0.9 ], [ 'flangeRight', 45, 0.9 ], [ 'ring', - 45, 0.4 ], [ 'north', 45, 0.6 ], [ 'south', 45, 0.6 ],
	[ 'plateLeft', - 45, 0.45 ], [ 'plateRight', - 45, 0.45 ], [ 'carrier', 45, 0.7 ], [ 'coil', 45, 0.35 ], [ 'bobbin', - 45, 0.4 ], [ 'tube', - 45, 0.3 ], [ 'leads', 45, 0.2 ],
	[ 'core', - 45, 0.35 ], [ 'axle', 45, 0.7 ], [ 'bearingLeft', - 45, 0.5 ], [ 'bearingRight', - 45, 0.5 ], [ 'ballsLeft', 45, 0.4 ], [ 'ballsRight', 45, 0.4 ],
	[ 'sealsLeft', 45, 0.3 ], [ 'sealsRight', 45, 0.3 ],
	[ 'capLeft', - 45, 0.6 ], [ 'capRight', - 45, 0.6 ], [ 'connector', 45, 0.7 ], [ 'terminals', - 45, 0.3 ]
];

/** The groups that turn with the wheel. */
const TURNING = [ 'shellLeft', 'shellRight', 'magnets' ];

/**
 * The hub. Everything hangs from `root`; groups move apart along the axle with `explode`, the shell and magnets turn about
 * the fixed axle and stator with `turn`, the coil takes the colour of its current with `paint`, and `cut` opens the hub
 * along its axle, as the maker's drawing does, or across it.
 *
 * @example
 * const hub = new DynamoModel();
 * scene.add( hub.root );
 * hub.cut( 'across' );
 * // in draw, after the root's world matrix is current
 * hub.turn( angle ).paint( current, { flux: linkage( angle ) } ).update();
 */
export class DynamoModel {

	/**
	 * @param {Object} [o]
	 * @param {Object} [o.colors] - Overrides for shell, marking, cap, connector, terminal, bearing, seal, ball, north, south,
	 *     ring, plate, carrier, coil, bobbin, tube, lead, core and axle.
	 * @param {boolean} [o.inside=true] - Build the parts inside the shell; a hub only seen from outside, such as one in a whole
	 *     bicycle, can leave them out.
	 */
	constructor( o = {} ) {

		const P = palette();
		const C = this.colors = Object.assign( {
			shell: '#D7DBE0', marking: '#5A5F66', cap: '#C4C8CD', connector: '#34373C', terminal: '#D3D6D9', bearing: '#B9BEC4', seal: '#3E4247', ball: '#CDD1D6',
			north: P.c5, south: P.c3, ring: '#C48A5E', plate: '#A6ACB3', carrier: '#ECEAE4', coil: '#B5703F', bobbin: '#3A3D42', tube: '#E4E0D6', lead: '#B0483C',
			core: '#9BA1A8', axle: '#C3C7CC'
		}, o.colors );
		const inside = o.inside ?? true, small = getStage().coarsePointer ? { silhouettes: false } : {};
		const part = ( g, color, opts ) => inkedMesh( g, Object.assign( { color, cap: 'none' }, opts ) );
		const root = this.root = new Group();
		/** Every mesh by name. */
		this.meshes = {};
		/** The groups that move apart along the axle, in the order of the drawing from left to right. */
		this.groups = {};
		for ( const key of Object.keys( APART ) ) root.add( this.groups[ key ] = new Group() );
		const G = this.groups, M = this.meshes, add = ( group, name, mesh ) => {

			G[ group ].add( mesh );
			M[ name ] = mesh;
			return mesh;

		};

		// --- the shell: two halves joined at the band's edge, each with its flange; the right flange carries the markings
		const pitch = TAU / S.flanges.holes, E = S.shellEnd;
		add( 'shellLeft', 'shellLeft', part( shellHalf( - E.z, S.joint ), C.shell, { threshold: 28 } ) );
		add( 'shellRight', 'shellRight', part( shellHalf( S.joint, E.z ), C.shell, { threshold: 28 } ) );
		add( 'shellLeft', 'flangeLeft', part( mirrored( flangeGeometry( 0 ) ), C.shell, { threshold: 35 } ) );
		add( 'shellRight', 'flangeRight', part( flangeGeometry( pitch / 2 ), C.shell, { threshold: 35 } ) );
		const [ flangeText, bandText ] = this._markings();
		M.markings = new Mesh( flangeText, new HeadlightMaterial( { color: C.marking, cap: 'none' } ) );
		M.band = new Mesh( bandText, new HeadlightMaterial( { color: C.marking, cap: 'none' } ) );
		M.markings.material.side = M.band.material.side = DoubleSide;
		G.shellRight.add( M.markings );
		G.shellLeft.add( M.band );

		// --- end caps: a sleeve on the axle and a serrated rim; on the connector side a short one outside the terminals
		const cap = ( inner, sign ) => {

			const A = S.cap, rim = A.across / 2, z0 = inner, z1 = A.outer, zr = z1 - 3.4, teeth = [];
			for ( let i = 0; i < A.teeth * 2; i ++ ) {

				const a = i / ( A.teeth * 2 ) * TAU;
				teeth.push( [ ( i % 2 ? rim : rim - 0.35 ) * Math.cos( a ), ( i % 2 ? rim : rim - 0.35 ) * Math.sin( a ) ] );

			}

			const body = turned( [[ R_AXLE + 0.05, z0 ], [ 7.3, z0 ], [ 7.6, z0 + 0.3 ], [ 7.6, zr - 0.6 ], [ rim - 0.6, zr ], [ rim - 0.6, z1 - 0.4 ], [ rim - 1.0, z1 ], [ R_AXLE + 0.05, z1 ]], 64 );
			const ring = prism( [ { z: zr, pts: inset( teeth, 0.2 ) }, { z: zr + 0.2, pts: teeth }, { z: z1 - 0.6, pts: teeth }, { z: z1 - 0.4, pts: inset( teeth, 0.2 ) } ], [ circle( rim - 0.9, 48 ) ], 50 );
			const g = parts.assemble( [ body, ring ] );
			return sign > 0 ? g : mirrored( g );

		};

		add( 'capLeft', 'capLeft', part( cap( S.cap.inner, - 1 ), C.cap, small ) );
		add( 'capRight', 'capRight', part( cap( S.cap.connectorSide, 1 ), C.cap, small ) );

		// --- the connector: a black sleeve with a boss on top, and the two spade terminals standing in it
		const K = S.connector, boss = [];
		for ( const [ x, y ] of [[ 6.2, 8.4 ], [ 6.2, 11.0 ], [ 5.6, 11.6 ], [ - 5.6, 11.6 ], [ - 6.2, 11.0 ], [ - 6.2, 8.4 ]] ) boss.push( [ x, y ] );
		add( 'connector', 'connector', part( parts.assemble( [
			turned( [[ R_AXLE + 0.05, K.from ], [ K.radius - 0.5, K.from ], [ K.radius, K.from + 0.5 ], [ K.radius, K.to - 0.5 ], [ K.radius - 0.5, K.to ], [ R_AXLE + 0.05, K.to ]], 64 ),
			prism( [ { z: S.terminals.z - 1.6, pts: inset( boss, 0.3 ) }, { z: S.terminals.z - 1.3, pts: boss }, { z: S.terminals.z + 1.3, pts: boss }, { z: S.terminals.z + 1.6, pts: inset( boss, 0.3 ) } ] )
		] ), C.connector ) );
		const apart = S.terminals.apart / 2, terminals = part( parts.assemble( [ terminalGeometry( - apart ), terminalGeometry( apart ) ] ), C.terminal, small );
		terminals.rotation.z = SLIT - Math.PI / 2;
		add( 'connector', 'terminals', terminals );
		G.connector.children[ 0 ].rotation.z = SLIT - Math.PI / 2;

		// --- bearings: 629-2RS, inner and outer rings with seals between them, and the balls
		const B = S.bearing, bearing = ( zc ) => {

			const w = B.width / 2, ri = B.bore / 2, ro = B.outside / 2, c = 0.3;
			const ring = ( a, b ) => turned( [[ a, zc - w + c ], [ a + c, zc - w ], [ b - c, zc - w ], [ b, zc - w + c ], [ b, zc + w - c ], [ b - c, zc + w ], [ a + c, zc + w ], [ a, zc + w - c ]], 64 );
			const seal = ( s ) => turned( [[ 6.4, zc + s * ( w - 0.35 ) ], [ 11.0, zc + s * ( w - 0.35 ) ], [ 11.0, zc + s * ( w - 0.95 ) ], [ 6.4, zc + s * ( w - 0.95 ) ]], 64 );
			return { rings: parts.assemble( [ ring( ri, 6.4 ), ring( 11.0, ro ) ] ), seals: parts.assemble( [ seal( 1 ), seal( - 1 ) ] ) };

		};

		const balls = ( zc ) => {

			const r = B.ball / 2, list = [], sphere = [];
			for ( let i = 0; i <= 10; i ++ ) sphere.push( [ r * Math.sin( i / 10 * Math.PI ), - r * Math.cos( i / 10 * Math.PI ) ] );
			for ( let k = 0; k < B.balls; k ++ ) {

				const a = k / B.balls * TAU + 0.3;
				list.push( turned( sphere, 16 ).translate( 8.7 * Math.cos( a ), 8.7 * Math.sin( a ), zc ) );

			}

			return parts.assemble( list );

		};

		for ( const [ key, sign ] of [[ 'Left', - 1 ], [ 'Right', 1 ]] ) {

			const b = bearing( sign * B.centre );
			add( 'bearing' + key, 'bearing' + key, part( b.rings, C.bearing, small ) );
			add( 'bearing' + key, 'seals' + key, part( b.seals, C.seal, small ) );
			if ( inside ) add( 'bearing' + key, 'balls' + key, part( balls( sign * B.centre ), C.ball, { silhouettes: false } ) );

		}

		// --- the axle: hollow for the skewer, with a flat along its top under the right bearing for the coil's leads
		const round = circle( R_AXLE, 48 ), flat = round.map( ( [ x, y ] ) => [ x, Math.min( y, R_AXLE - 1.4 ) ] ), chamfer = inset( round, 0.4 );
		add( 'axle', 'axle', part( prism( [
			{ z: - AXLE_END, pts: chamfer }, { z: - AXLE_END + 0.4, pts: round }, { z: 13.6, pts: round }, { z: 14.0, pts: flat },
			{ z: 45.6, pts: flat }, { z: 46.0, pts: round }, { z: AXLE_END - 0.4, pts: round }, { z: AXLE_END, pts: chamfer }
		].map( ( s ) => ( { z: s.z, pts: s.pts.map( ( [ x, y ] ) => [ x * Math.cos( SLIT - Math.PI / 2 ) - y * Math.sin( SLIT - Math.PI / 2 ), x * Math.sin( SLIT - Math.PI / 2 ) + y * Math.cos( SLIT - Math.PI / 2 ) ] ) } ) ), [ circle( R_BORE, 24 ) ], 30 ), C.axle ) );

		if ( inside ) {

			// --- the magnets: 26 equal blocks, north and south by turns, on the copper-plated steel ring
			const half = S.magnets.length / 2, gap = S.magnets.gap / R_MAG_OUT / 2, blocks = [[], []];
			for ( let k = 0; k < S.magnets.poles; k ++ ) {

				const a0 = k * POLE - POLE / 2 + gap, a1 = k * POLE + POLE / 2 - gap, pts = arc( R_MAG_OUT, a0, a1, 6 );
				arc( R_MAG_IN, a1, a0, 6, pts );
				const bevel = inset( pts, 0.15 );
				blocks[ k % 2 ].push( prism( [ { z: - half, pts: bevel }, { z: - half + 0.15, pts }, { z: half - 0.15, pts }, { z: half, pts: bevel } ] ) );

			}

			add( 'magnets', 'north', part( parts.assemble( blocks[ 0 ] ), C.north, { threshold: 40 } ) );
			add( 'magnets', 'south', part( parts.assemble( blocks[ 1 ] ), C.south, { threshold: 40 } ) );
			add( 'magnets', 'ring', part( turned( [[ R_MAG_OUT, - half ], [ R_RING, - half ], [ R_RING, half ], [ R_MAG_OUT, half ]], 128 ), C.ring, small ) );

			// --- the stator: two claw plates, the plastic that carries them, the coil on its bobbin, the pressure tube and the core
			const leftSlit = SLIT + Math.PI;
			add( 'plateRight', 'plateRight', part( plateGeometry( SLIT ), C.plate, { threshold: 40 } ) );
			add( 'plateLeft', 'plateLeft', part( mirrored( plateGeometry( leftSlit ) ), C.plate, { threshold: 40 } ) );
			add( 'plateRight', 'carrier', part( turned( [[ S.claws.inner / 2, - BAND ], [ CLAW_MID - 0.02, - BAND ], [ CLAW_MID - 0.02, BAND ], [ S.claws.inner / 2, BAND ]], 96 ), C.carrier, small ) );
			const coil = turned( [[ S.coil.inner / 2, - COIL_HALF + S.coil.cheek ], [ S.coil.outer / 2, - COIL_HALF + S.coil.cheek ], [ S.coil.outer / 2, COIL_HALF - S.coil.cheek ], [ S.coil.inner / 2, COIL_HALF - S.coil.cheek ]], 96 );
			const turns = [];
			for ( let z = - COIL_HALF + S.coil.cheek + 0.45; z < COIL_HALF - S.coil.cheek; z += 0.45 ) turns.push( [ S.coil.outer / 2 + 0.01, z ] );
			coil.userData.ink = new Float32Array( inkRings( turns, 72 ) );
			this.coil = add( 'stator', 'coil', part( coil, C.coil, { threshold: 50 } ) );
			const cheek = ( s ) => turned( [[ R_CORE + 0.02, s * ( COIL_HALF - S.coil.cheek ) ], [ S.coil.outer / 2 + 0.6, s * ( COIL_HALF - S.coil.cheek ) ], [ S.coil.outer / 2 + 0.6, s * COIL_HALF ], [ R_CORE + 0.02, s * COIL_HALF ]], 96 );
			add( 'stator', 'bobbin', part( parts.assemble( [ cheek( 1 ), cheek( - 1 ), turned( [[ R_CORE + 0.02, - COIL_HALF ], [ S.coil.inner / 2, - COIL_HALF ], [ S.coil.inner / 2, COIL_HALF ], [ R_CORE + 0.02, COIL_HALF ]], 64 ) ] ), C.bobbin, small ) );
			const core = turned( [[ R_CORE_IN, - PLATE_OUT ], [ R_CORE, - PLATE_OUT ], [ R_CORE, PLATE_OUT ], [ R_CORE_IN, PLATE_OUT ]], 64 ), sheets = [];
			for ( let i = 0; i < 24; i ++ ) {

				const a = i / 24 * TAU;
				sheets.push( ( R_CORE + 0.01 ) * Math.cos( a ), ( R_CORE + 0.01 ) * Math.sin( a ), - PLATE_OUT, ( R_CORE + 0.01 ) * Math.cos( a ), ( R_CORE + 0.01 ) * Math.sin( a ), PLATE_OUT );

			}

			core.userData.ink = new Float32Array( sheets );
			add( 'stator', 'core', part( core, C.core, small ) );
			// seven turns show in the drawing's section on one side, which a touching helix gives over six and a half turns; it
			// ends opposite the slit so that the leads leave the coil beside it
			const T = S.tube, helix = [], spin = T.turns - 0.5, steps = Math.round( spin * 48 ), span = spin * T.diameter;
			for ( let i = 0; i <= steps; i ++ ) {

				const a = SLIT + Math.PI - ( 1 - i / steps ) * spin * TAU;
				helix.push( [ T.radius * Math.cos( a ), T.radius * Math.sin( a ), - span / 2 + span * i / steps ] );

			}

			add( 'stator', 'tube', part( outward( sculpt.sweep( helix, T.diameter / 2 - 0.05, { around: 10, startRound: true, endRound: true } ) ), C.tube, Object.assign( { threshold: 60 }, small ) ) );
			// the two red leads: off the coil, through the right plate's slit, down to the flat on the axle, under the bearing and up into the terminals
			const leads = [], dir = [ Math.cos( SLIT ), Math.sin( SLIT ) ], side = [ - Math.sin( SLIT ), Math.cos( SLIT ) ];
			for ( const s of [ - 1, 1 ] ) {

				const at = ( radial, across, z ) => [ dir[ 0 ] * radial + side[ 0 ] * across, dir[ 1 ] * radial + side[ 1 ] * across, z ];
				const path = sculpt.smoothPath( [
					at( 16.35, s * 0.4, 9.6 ), at( 17.4, s * 0.4, 10.35 ), at( 19.2, s * 0.4, PLATE_IN - 0.65 ), at( 19.6, s * 0.4, ( PLATE_IN + PLATE_OUT ) / 2 ), at( 18.0, s * 0.4, PLATE_OUT + 1.4 ),
					at( 9.5, s * 0.4, PLATE_OUT + 2.6 ), at( 5.6, s * 0.4, PLATE_OUT + 3.4 ), at( 3.55, s * 0.4, PLATE_OUT + 6.0 ), at( 3.55, s * 0.8, 38 ), at( 4.6, s * 2.0, 41.5 ), at( 8.0, s * apart, 42.6 )
				], 8 );
				leads.push( outward( sculpt.sweep( path, 0.32, { around: 8 } ) ) );

			}

			add( 'stator', 'leads', part( parts.assemble( leads ), C.lead, { silhouettes: false, threshold: 70 } ) );

		}

		/** The middle of the hub, and the radius of the ball around it from there with every part in place, for framing. */
		this.centre = new Vector3();
		this.extent = radius( root, this.centre );
		this.angle = 0;
		this.exploded = 0;
		this.mode = 'none';
		/** The cut, made on the first call to `cut`; it adds large cap planes to `root`, so measure the model before that. */
		this.section = null;
		this._base = { coil: new Color( C.coil ), plate: new Color( C.plate ) };
		this._hot = { plus: new Color(), minus: new Color(), north: new Color(), south: new Color() };
		this._shown = new Color();

	}

	/** The engraving on the right flange, and the one round the band, which lies on the left half. */
	_markings() {

		const z = ( r ) => S.flange.inner + flangeThickness( r ) + 0.03, up = () => [ 0, 0, 1 ], R = 23.9, size = 1.5, width = 0.2;
		const top = ( text, centre ) => engraving( lettering.strokes( text, { size, x: 0, y: 0 } ), width, ( x, y ) => {

			const a = centre - x / R, r = R + y;
			return [ r * Math.cos( a ), r * Math.sin( a ), z( r ) ];

		}, up );
		const bottom = ( text, centre ) => engraving( lettering.strokes( text, { size, x: 0, y: 0 } ), width, ( x, y ) => {

			const a = centre + x / R, r = R - y;
			return [ r * Math.cos( a ), r * Math.sin( a ), z( r ) ];

		}, up );
		const rb = bodyRadius( 0 ) + 0.12, band = engraving( lettering.strokes( 'SON 28', { size: 6.4, stretch: 0.9 } ), 0.6, ( x, y ) => {

			const a = Math.PI - x / rb;
			return [ rb * Math.cos( a ), rb * Math.sin( a ), - y ];

		}, ( x, y ) => [ x / rb, y / rb, 0 ] );
		return [ parts.assemble( [ top( '6V-3W  ~K834  CE', Math.PI / 2 ), bottom( 'SON 28 -', - Math.PI / 2 - 0.62 ), bottom( '...-742 mm', - Math.PI / 2 + 0.62 ) ] ), band ];

	}

	/**
	 * Shows or hides groups of parts: capLeft, bearingLeft, shellLeft, magnets, plateLeft, stator, axle, plateRight, shellRight,
	 * bearingRight, connector, capRight; or any mesh by its name in `meshes` (shellLeft, shellRight, flangeLeft, flangeRight,
	 * markings, band, capLeft, capRight, connector, terminals, bearingLeft, bearingRight, sealsLeft, sealsRight, ballsLeft,
	 * ballsRight, axle, north, south, ring, plateLeft, plateRight, carrier, coil, bobbin, core, tube, leads). `shell` stands
	 * for both halves.
	 *
	 * @param {Object<string, boolean>} flags
	 * @return {DynamoModel}
	 */
	show( flags ) {

		for ( const key of Object.keys( flags ) ) {

			const names = key === 'shell' ? [ 'shellLeft', 'shellRight' ] : [ key ];
			for ( const name of names ) {

				const target = this.groups[ name ] || this.meshes[ name ];
				if ( target ) target.visible = flags[ key ];

			}

		}

		return this;

	}

	/**
	 * Takes the hub apart along the axle in the order of the maker's drawing, from the outside in: the end caps and the
	 * connector first, then the bearings, the two shell halves, the magnets on their ring, and last the two claw plates,
	 * which leave the coil, the core and the axle where they are. Each group moves over its own part of `t`, given in
	 * `APART`.
	 *
	 * @param {number} t - 0 together, 1 fully apart.
	 * @return {DynamoModel}
	 */
	explode( t ) {

		this.exploded = t;
		for ( const key of Object.keys( APART ) ) {

			const [ d, a, b ] = APART[ key ];
			this.groups[ key ].position.z = d * smoothstep( a, b, t );

		}

		return this;

	}

	/**
	 * Where a group stands along the axle when the hub is taken apart by `t`, mm.
	 *
	 * @param {string} key - A key of `APART`.
	 * @param {number} t
	 * @return {number}
	 */
	offset( key, t ) {

		const [ d, a, b ] = APART[ key ];
		return d * smoothstep( a, b, t );

	}

	/**
	 * Opens the hub with a cut.
	 *
	 * @param {boolean|'none'|'along'|'across'} [mode='along'] - 'along' is the plane through the axle and the terminals,
	 *     keeping the half at +X, which shows the hub as the maker's half-section does when seen from −X, the connector on
	 *     the right and the terminals up; 'across' is a
	 *     plane square to the axle, keeping the −Z side, which shows the ring of magnets round the claws when seen from +Z;
	 *     true means 'along' and false 'none'.
	 * @param {number} [at=0] - For 'across', where along the axle.
	 * @return {DynamoModel}
	 */
	cut( mode = 'along', at = 0 ) {

		if ( mode === true ) mode = 'along';
		if ( mode === false ) mode = 'none';
		this.mode = mode;
		if ( this.section === null ) {

			if ( mode === 'none' ) return this;
			this.section = new Section( this.root );
			for ( const [ name, angle, spacing ] of HATCH ) if ( this.meshes[ name ] ) this.section.add( this.meshes[ name ], { angle, spacing } );
			for ( const m of [ this.meshes.markings, this.meshes.band ] ) m.material.clipping = true;

		}

		this.section.enabled = mode !== 'none';
		for ( const m of [ this.meshes.markings, this.meshes.band ] ) m.material.clippingPlanes = mode === 'none' ? null : [ this.section.plane ];
		const plane = this.section.local;
		if ( mode === 'along' ) plane.set( _n.set( Math.sin( SLIT ), - Math.cos( SLIT ), 0 ), 0 );
		else plane.set( _n.set( 0, 0, - 1 ), at );
		return this;

	}

	/**
	 * Turns the shell, its flanges and the magnets about the axle; the axle, the stator, the connector and the end caps stay.
	 *
	 * @param {number} angle - Radians about +Z, anticlockwise seen from the connector's side; for a hub in a bicycle's front
	 *     wheel, the wheel's own `rotation.z`.
	 * @return {DynamoModel}
	 */
	turn( angle ) {

		this.angle = angle;
		for ( const key of TURNING ) this.groups[ key ].rotation.z = angle;
		return this;

	}

	/**
	 * Colours the coil by the current in it, one way red and the other blue, deeper as it grows, and, with `flux`, each claw
	 * plate towards the colour of the magnet poles standing over its claws. Creates nothing.
	 *
	 * @param {number} current - A, signed.
	 * @param {Object} [o]
	 * @param {number} [o.scale=0.6] - The current that shows at full colour; the hub cannot drive much more than 0.59 A.
	 * @param {number} [o.flux=0] - From −1 to 1, as `linkage` gives it: 1 when the north poles stand over the right plate.
	 * @return {DynamoModel}
	 */
	paint( current, { scale = 0.6, flux = 0 } = {} ) {

		const P = palette(), H = this._hot, shown = this._shown;
		if ( this.coil ) {

			H.plus.set( P.c5 );
			H.minus.set( P.c3 );
			const level = Math.sqrt( Math.min( 1, Math.abs( current ) / scale ) );
			shown.copy( this._base.coil ).lerp( current >= 0 ? H.plus : H.minus, level * 0.85 );
			recolor( this.coil, shown );

		}

		if ( this.meshes.plateRight ) {

			H.north.set( this.colors.north );
			H.south.set( this.colors.south );
			const level = Math.min( 1, Math.abs( flux ) * 1.4 ) * 0.6;
			shown.copy( this._base.plate ).lerp( flux >= 0 ? H.north : H.south, level );
			recolor( this.meshes.plateRight, shown );
			shown.copy( this._base.plate ).lerp( flux >= 0 ? H.south : H.north, level );
			recolor( this.meshes.plateLeft, shown );

		}

		return this;

	}

	/** Moves the cut with the model. Call after the root's world matrix is up to date. */
	update() {

		if ( this.section ) this.section.update();
		return this;

	}

}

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

// --- the hub in a bicycle ----------------------------------------------------------------------------------------------------

/** Sizes of the lamps, which the maker's sheet does not give: an ordinary round LED headlamp and a small round rear lamp, assumed. */
export const LAMPS = {
	head: { radius: 17, length: 54, lens: 14.5, at: [ 62, 4 ] }, // in the fork's axes: ahead of the steering axis and above the crown race
	rear: { radius: 13, length: 20, below: 70 }, // on the seat post, `below` the top of the saddle's clamp
	cable: 1.6
};

/**
 * Builds a SON 28 into a `BicycleModel`'s front wheel, with a headlamp on the fork crown, a rear lamp on the seat post and
 * the cables between them. The hub replaces the wheel's own hub and its spokes are re-laced to the hub's flanges.
 *
 * @param {BicycleModel} bike
 * @param {Object} [o]
 * @param {boolean} [o.inside=false] - Build the hub's inside as well.
 * @return {{hub: DynamoModel, headlamp: Group, rearLamp: Group, lenses: Array<Mesh>, beam: {origin: Vector3, direction: Vector3},
 *     rearOrigin: Vector3, light: function(number):void, update: function():void}} `light( level )` sets how bright the lamps
 *     glow, 0 to 1; `update()` turns the hub with the wheel, so call it after `bike.pose`. `beam` and `rearOrigin` are in the
 *     steering group's and the chassis's axes respectively.
 */
export function fitBicycle( bike, { inside = false } = {} ) {

	const L = bike.layout, hub = new DynamoModel( { inside } ), steering = bike.steering;
	hub.root.position.set( L.forkOffset, - L.along, 0 );
	steering.add( hub.root );
	// the wheel's own hub and spokes give way to the hub's flanges and a wheel laced to them
	const wheel = bike.frontWheel, laced = laceTo();
	for ( const child of wheel.children ) if ( child.geometry && ( child.geometry.userData.ends || child.geometry === wheel.children[ 3 ].geometry ) ) child.visible = false;
	wheel.add( inkedMesh( laced, { color: bike.colors.spoke, cap: 'none', silhouettes: false, threshold: 180, line: bike.colors.spoke, width: 1 } ) );

	const P = palette(), dark = '#2F3236', H = LAMPS.head, R = LAMPS.rear;
	// --- the headlamp: a round body pointing ahead and a little down, on a strap from the brake's bolt
	const head = new Group(), lamp = new Group();
	head.position.set( H.at[ 0 ], H.at[ 1 ], 0 );
	head.rotation.z = - ( Math.PI / 2 - L.headAngle ) - 2 * DEG;
	head.add( lamp );
	const alongX = ( profile, n = 48 ) => outward( parts.revolve( profile, n ).rotateZ( - Math.PI / 2 ) );
	const r = H.radius, l = H.length;
	lamp.add( inkedMesh( alongX( [[ 0, - l / 2 ], [ r * 0.55, - l / 2 + 0.6 ], [ r * 0.85, - l / 2 + 3 ], [ r, - l / 2 + 9 ], [ r, l / 2 - 6 ], [ r + 1.2, l / 2 - 4 ], [ r + 1.2, l / 2 - 0.8 ], [ r + 0.4, l / 2 ], [ H.lens + 0.4, l / 2 ], [ H.lens + 0.4, l / 2 - 1.4 ], [ 0, l / 2 - 1.4 ]] ), { color: dark, cap: 'none' } ) );
	const lens = inkedMesh( alongX( [[ 0, l / 2 - 1.5 ], [ H.lens, l / 2 - 1.5 ], [ H.lens, l / 2 - 0.4 ], [ H.lens * 0.6, l / 2 + 0.6 ], [ 0, l / 2 + 0.9 ]] ), { color: '#E9E6DA', cap: 'none' } );
	lamp.add( lens );
	steering.add( head );
	// a strap from the front of the brake's bolt up to the lamp's foot, in the steering axes
	const foot = new Vector3( 0, - r, 0 ).applyAxisAngle( _z, head.rotation.z ).add( head.position );
	const strap = sculpt.filletPath( [[ 26, - 14, 0 ], [ 34, - 14, 0 ], [ foot.x, foot.y - 6, 0 ], [ foot.x, foot.y + 1, 0 ]], 4, 1 );
	steering.add( inkedMesh( outward( sculpt.sweep( strap, 2.2, { around: 10 } ) ), { color: '#B9BDC2', cap: 'none' } ) );

	// --- the rear lamp: a round red lamp on a clamp round the seat post, facing back
	const sd = L.seatDir, back = new Group(), saddle = [ L.saddle[ 0 ], L.saddle[ 1 ] ], at = [ saddle[ 0 ] - sd[ 0 ] * R.below, saddle[ 1 ] - sd[ 1 ] * R.below ];
	back.position.set( at[ 0 ] - 30, at[ 1 ], 0 );
	back.add( inkedMesh( alongX( [[ 0, 0 ], [ R.radius, 0 ], [ R.radius, R.length - 3 ], [ R.radius - 1.5, R.length - 1 ], [ 0, R.length - 1 ]] ).rotateZ( Math.PI ), { color: dark, cap: 'none' } ) );
	const red = inkedMesh( alongX( [[ 0, R.length - 1.2 ], [ R.radius - 2, R.length - 1.2 ], [ R.radius * 0.55, R.length + 2.5 ], [ 0, R.length + 3.2 ]] ).rotateZ( Math.PI ), { color: '#8E3B35', cap: 'none' } );
	back.add( red );
	back.add( inkedMesh( outward( sculpt.sweep( [[ 0, 0, 0 ], [ 16, 0, 0 ]], 4, { around: 10 } ) ), { color: dark, cap: 'none' } ) );
	back.add( inkedMesh( outward( parts.revolve( [[ 14.6, - 6 ], [ 18.5, - 6 ], [ 18.5, 6 ], [ 14.6, 6 ]], 32 ).rotateZ( Math.atan2( sd[ 1 ], sd[ 0 ] ) - Math.PI / 2 ).translate( 30, 0, 0 ) ), { color: dark, cap: 'none' } ) );
	bike.chassis.add( back );

	// --- cables: from the terminals up the back of the right blade and over the crown to the lamp, then from the lamp along
	// the down tube and up the seat tube to the rear lamp
	const top = [ L.forkOffset, - L.along + S.terminals.top + 2, S.terminals.z ], blade = bladeLine( L ), cable = LAMPS.cable;
	const front = [ top, [ top[ 0 ] - 6, top[ 1 ] + 14, 45 ]];
	for ( let i = blade.length - 1; i >= 0; i -- ) if ( blade[ i ][ 1 ] < - 70 ) front.push( blade[ i ] );
	front.push( [ 14, - 52, 30 ], [ 34, - 36, 12 ], [ foot.x - 6, foot.y - 4, 0 ] );
	steering.add( inkedMesh( outward( sculpt.sweep( sculpt.smoothPath( front, 6 ), cable, { around: 8 } ) ), { color: dark, cap: 'none', silhouettes: false, threshold: 80 } ) );
	const toChassis = new Matrix4().copy( bike.head.matrix ).multiply( steering.matrix ), from = new Vector3( foot.x - 14, foot.y + 2, - 6 ).applyMatrix4( toChassis );
	const bb = L.bb, dh = L.downHead, dn = norm2( dh[ 0 ] - bb[ 0 ], dh[ 1 ] - bb[ 1 ] ), below = [ dn[ 1 ], - dn[ 0 ] ], tube = 14.3 + cable + 0.4;
	const sn = [ - sd[ 1 ], sd[ 0 ] ], seatBack = [ sn[ 0 ] < 0 ? sn[ 0 ] : - sn[ 0 ], sn[ 0 ] < 0 ? sn[ 1 ] : - sn[ 1 ] ];
	const run = [
		[ from.x, from.y, from.z ], [ dh[ 0 ] + 20, dh[ 1 ] - 70, - 14 ], [ dh[ 0 ] + below[ 0 ] * tube - dn[ 0 ] * 60, dh[ 1 ] + below[ 1 ] * tube - dn[ 1 ] * 60, 0 ],
		[ bb[ 0 ] + below[ 0 ] * tube + dn[ 0 ] * 70, bb[ 1 ] + below[ 1 ] * tube + dn[ 1 ] * 70, 0 ], [ bb[ 0 ] + seatBack[ 0 ] * 26 + sd[ 0 ] * 50, bb[ 1 ] + seatBack[ 1 ] * 26 + sd[ 1 ] * 50, 0 ],
		[ L.seatTop[ 0 ] + seatBack[ 0 ] * tube - sd[ 0 ] * 40, L.seatTop[ 1 ] + seatBack[ 1 ] * tube - sd[ 1 ] * 40, 0 ], [ at[ 0 ] - 14, at[ 1 ] - 8, 0 ]
	];
	bike.chassis.add( inkedMesh( outward( sculpt.sweep( sculpt.smoothPath( run, 6 ), cable, { around: 8 } ) ), { color: dark, cap: 'none', silhouettes: false, threshold: 80 } ) );

	const unlit = { head: new Color( '#E9E6DA' ), rear: new Color( '#8E3B35' ) }, lit = { head: new Color( '#FFF3C0' ), rear: new Color( P.c5 ) }, shown = new Color();
	const beam = { origin: new Vector3( l / 2 + 1, 0, 0 ).applyAxisAngle( _z, head.rotation.z ).add( head.position ), direction: new Vector3( 1, 0, 0 ).applyAxisAngle( _z, head.rotation.z ) };
	return {
		hub, headlamp: head, rearLamp: back, lenses: [ lens, red ], beam, rearOrigin: new Vector3( at[ 0 ] - 30 - R.length - 3, at[ 1 ], 0 ),
		light( level ) {

			shown.copy( unlit.head ).lerp( lit.head, level );
			recolor( lens, shown );
			shown.copy( unlit.rear ).lerp( lit.rear, level );
			recolor( red, shown );

		},
		update() {

			hub.turn( wheel.rotation.z );

		}
	};

}

const _z = /*@__PURE__*/ new Vector3( 0, 0, 1 );

/** A unit vector in the plane. */
function norm2( x, y ) {

	const l = Math.hypot( x, y );
	return [ x / l, y / l ];

}

/** The spokes of a front wheel laced to the SON 28's flanges, 32 spokes crossed three times, in the wheel's axes. */
function laceTo() {

	return wheelGeometry( { flange: PITCH_R, left: FLANGE_Z, right: FLANGE_Z, width: S.fork, spokes: 2 * S.flanges.holes, crosses: 3 } ).spokes;

}

/**
 * Where a cable runs down the back of the bicycle's right fork blade, in the steering axes, from the crown to the fork end:
 * the blade's centre line as the bicycle builds it, moved back by the blade's radius and the cable's.
 *
 * @param {Object} L - The bicycle's layout.
 * @return {Array<Array<number>>}
 */
function bladeLine( L ) {

	const bend = 250, turn = Math.acos( 1 - L.forkOffset / bend ), y0 = - L.along + bend * Math.sin( turn ), stop = turn - 14 / bend, pts = [[ 0, - 8, 47 ]];
	const n = Math.ceil( stop / 0.06 );
	for ( let k = 0; k <= n; k ++ ) {

		const a = stop * k / n;
		pts.push( [ bend * ( 1 - Math.cos( a ) ), y0 - bend * Math.sin( a ), 49.5 + 3 * k / n ] );

	}

	return pts.map( ( p, i ) => {

		const s = i / ( pts.length - 1 ), r = 12.5 - 6 * smoothstep( 0.25, 1, s ) + LAMPS.cable + 0.3;
		const q = pts[ Math.min( i + 1, pts.length - 1 ) ], o = pts[ Math.max( i - 1, 0 ) ], t = norm2( q[ 0 ] - o[ 0 ], q[ 1 ] - o[ 1 ] );
		return [ p[ 0 ] + t[ 1 ] * r, p[ 1 ] - t[ 0 ] * r, p[ 2 ] ];

	} );

}
