// The VISATON W 100 S 8 ohm, a ten-centimetre bass-midrange driver of the kind found in small hi-fi boxes, as one object that
// every chapter of the loudspeaker article starts from, together with the two equations of a moving-coil driver run on its
// published small-signal values, so that all the chapters share one speaker and one set of numbers.
//
// The outside comes from the maker's outline drawing and the inside of the magnet from the gap values on its datasheet; the
// rest is measured from the maker's photographs and from a photograph of an opened unit, with the error given, and the few
// sizes that no source shows are marked as assumed where they are set.
//
// Millimetres. The axis runs along Z with the front of the speaker, where the sound comes out, towards +Z; the origin is on
// the axis in the mounting plane, the back face of the flange that lies on the baffle. The terminals are at the bottom (−Y)
// and, seen from the front, the (+) tab is on the left (−X) and the (−) tab on the right (+X).
import { BufferGeometry, Color, Float32BufferAttribute, Group, LatheGeometry, Matrix4, ShapeUtils, Vector2, Vector3 } from 'naz.js';
import { Section, getStage, inkedMesh, palette, parts, recolor, sculpt } from 'naz.js/explain';

const TAU = Math.PI * 2, DEG = Math.PI / 180;

// --- facts -------------------------------------------------------------------------------------------------------------------

/**
 * Sizes of the W 100 S in millimetres, each with where it comes from: "exact" is printed by the maker, "measured" is read off
 * the maker's photographs or a photograph of an opened unit with the error given, and "assumed" has no published value.
 */
export const W100S = {
	flange: { diameter: 122, rim: 6, holes: 5, holeCircle: 111, hole: 3.7 }, // all exact; hole angles measured, ±2°
	depth: 48, // from the mounting plane to the rear face of the back plate, exact
	cutout: 94, // baffle cut-out, exact
	sheet: 0.8, // the basket's sheet steel, assumed
	gasket: { inner: 48.5, outer: 50.5, thickness: 1.5 }, // radii measured, ±0.5; thickness assumed
	surround: { inner: 36, outer: 48.5, height: 3.8, thickness: 0.5 }, // radii measured, ±1; height of the roll and thickness assumed
	cone: { neck: 10.1, outer: 36, depth: 18.6, thickness: 0.5 }, // outer radius measured, ±1; neck, depth and thickness assumed
	dustCap: { radius: 20, height: 6, thickness: 0.4 }, // radius measured, ±1.5; height and thickness assumed
	spider: { z: - 22.6, rolls: 5, height: 1.0, thickness: 0.4 }, // presence measured; position, rolls and size assumed
	coil: { diameter: 20, height: 8, inner: 9.72, outer: 10.28, turns: 130, wire: 0.17 }, // diameter and height exact; build assumed
	former: { inner: 9.62, outer: 9.72, collar: 9.85 }, // assumed; a metal tube with a light paper collar, measured in form only
	basket: { front: 46.0, seat: 38.0 }, // outer radii, measured, ±1
	windows: { count: 5, width: 44, front: - 6.5, back: - 20.7 }, // measured from the maker's side photographs, ±1 mm and ±4°
	seatHoles: { count: 8, diameter: 5.5, circle: 53, opening: 39 }, // measured from a photograph of an opened unit, ±1 (holes) and ±3
	frontPlate: { diameter: 64.5, thickness: 4, hole: 21 }, // thickness exact; diameter measured, ±0.5; hole assumed
	magnet: { diameter: 70, thickness: 10.6, bore: 32 }, // diameter exact; thickness measured, ±0.5; bore assumed
	backPlate: { diameter: 64.5, thickness: 3.8 }, // measured, ±0.5
	pole: 19, // diameter, assumed from the flux check (mean gap diameter 19.9 mm) and a gap of 1 mm
	terminals: { plus: 4.8, minus: 2.8, thickness: 0.8, apart: 12 } // tab sizes exact; spacing measured, ±1
};

const S = W100S;

/** Places along the axis, millimetres from the mounting plane, front positive. */
export const STATIONS = {
	front: S.flange.rim, // front face of the flange
	rear: - S.depth, // rear face of the back plate
	backPlate: [ - S.depth, - S.depth + S.backPlate.thickness ],
	magnet: [ - S.depth + S.backPlate.thickness, - S.depth + S.backPlate.thickness + S.magnet.thickness ],
	frontPlate: [ - 33.6, - 29.6 ],
	seat: [ - 29.6, - 29.6 + S.sheet ],
	spider: S.spider.z,
	neck: - 17.6, // where the cone leaves the former
	surround: 1.45 // middle of the surround's lands
};

/**
 * The magnetic gap: the ring between the pole and the hole of the front plate, as high as the plate, in model coordinates.
 * The field crosses it radially at 1 tesla (exact) and its mean diameter is 20 mm.
 */
export const GAP = { front: STATIONS.frontPlate[ 1 ], back: STATIONS.frontPlate[ 0 ], inner: S.pole / 2, outer: S.frontPlate.hole / 2, field: 1, flux: 250e-6 };

/** The winding of the voice coil at rest, centred on the gap and 8 mm high (exact), in model coordinates. */
export const WINDING = { front: - 27.6, back: - 35.6, inner: S.coil.inner, outer: S.coil.outer };

/**
 * The published small-signal values in SI units (exact unless marked) and those derived from them: compliance `Cms` and
 * mechanical resistance `Rms` from fs, Mms and Qms; the lossy coil `K`, `n` (a semi-inductor fitted to the published
 * impedance curve from 300 Hz to 15 kHz); the linear and the mechanical excursion limits, m; air density and speed of sound.
 */
export const DRIVER = ( () => {

	const fs = 63, Mms = 4.7e-3, Qms = 2.74;
	return {
		Re: 6.7, Le: 0.9e-3, fs, Qms, Qes: 0.67, Qts: 0.54, Vas: 5.41e-3, Sd: 53e-4, Mms, Bl: 4.29,
		Cms: 1 / ( ( TAU * fs ) ** 2 * Mms ), Rms: TAU * fs * Mms / Qms,
		K: 0.00527, n: 0.72, xmax: 2.0e-3, xmech: 4.0e-3,
		rho: 1.204, c: 343, power: 30, peak: 50, sensitivity: 86
	};

} )();

/** The maker's recommended closed box, with its published system values: 4 litres, fc 96 Hz and Qtc 0.82 (exact). */
export const BOX = { volume: 4e-3, fc: 96, Qtc: 0.82 };

/**
 * Points read off the maker's published curves at 2.83 volts, [ frequency in Hz, value ]: the impedance in ohms and the
 * sound pressure level in decibels, ±0.4 dB, ±0.4 Ω and ±1.5 % in frequency. The pressure curve was taken in a set-up that
 * the maker does not state; the full-space model matches it below 1 kHz.
 */
export const PUBLISHED = {
	impedance: [[ 20, 7.8 ], [ 30, 9.3 ], [ 40, 12.2 ], [ 45, 14.4 ], [ 50, 18.7 ], [ 55, 24.6 ], [ 60, 31.7 ], [ 63, 33.3 ], [ 64, 34.1 ], [ 70, 28.9 ], [ 75, 24.3 ],
		[ 80, 20.2 ], [ 90, 15.2 ], [ 100, 12.6 ], [ 120, 10.0 ], [ 150, 8.5 ], [ 200, 7.4 ], [ 230, 7.0 ], [ 300, 7.0 ], [ 500, 7.0 ], [ 700, 7.4 ], [ 1000, 8.1 ],
		[ 2000, 9.3 ], [ 3000, 11.1 ], [ 4000, 12.2 ], [ 5000, 14.1 ], [ 6000, 14.8 ], [ 7000, 16.3 ], [ 8000, 17.0 ], [ 10000, 18.9 ], [ 12000, 20.4 ], [ 15000, 22.2 ]],
	spl: [[ 20, 59.3 ], [ 30, 63.3 ], [ 40, 67.8 ], [ 45, 70.0 ], [ 50, 71.5 ], [ 55, 73.0 ], [ 60, 74.1 ], [ 63, 74.4 ], [ 70, 75.6 ], [ 80, 76.3 ], [ 90, 77.4 ],
		[ 100, 78.5 ], [ 120, 79.3 ], [ 150, 78.5 ], [ 200, 79.3 ], [ 300, 78.9 ], [ 400, 81.5 ], [ 500, 82.6 ], [ 700, 83.7 ], [ 1000, 83.7 ], [ 1500, 85.2 ],
		[ 2000, 80.0 ], [ 3000, 86.3 ], [ 4000, 87.4 ], [ 5000, 89.3 ], [ 6000, 77.6 ], [ 7000, 86.5 ], [ 8000, 90.7 ], [ 10000, 77.4 ], [ 12000, 73.3 ], [ 15000, 76.7 ]]
};

/**
 * The driver playing a steady tone, from the two equations v = Re i + Ze′ i + Bl u and Bl i = Zm u in the frequency domain,
 * with Zm = Rms + jωMms + 1 / ( jωCms ). The coil is lossy, Ze = Re + K ( jω )^n, unless `coil` is 'plain', which uses the
 * published 0.9 mH as a plain inductor; in a box the air adds its stiffness, ρc²Sd² / Vb. Voltages, currents, velocities and
 * pressures are RMS; the excursion is the peak. The pressure is that of a small piston in full space at `distance` (in half
 * space, as in a large wall, it is twice as much, 6 dB more), valid while the cone is small against the wavelength, below
 * about 1.3 kHz. Creates nothing when `out` is given.
 *
 * @param {number} f - Frequency, Hz.
 * @param {number} volts - RMS at the terminals.
 * @param {Object} [o]
 * @param {number} [o.box=0] - Volume of a closed box, m³; 0 for the driver on its own in free air.
 * @param {'lossy'|'plain'} [o.coil='lossy']
 * @param {number} [o.distance=1] - m.
 * @param {boolean} [o.half=false] - Half space instead of full.
 * @param {Object} [out]
 * @return {{f: number, omega: number, impedance: number, phase: number, re: number, im: number, current: number, currentPhase: number,
 *     velocity: number, excursion: number, excursionPhase: number, force: number, emf: number, pressure: number, spl: number}}
 *     `impedance` in ohms with its `phase` and parts `re`, `im`; `current` in A and its phase against the voltage; the cone's
 *     velocity in m/s; its peak `excursion` in m and the phase of its position; the force Bl i in N; the back voltage Bl u;
 *     the pressure in Pa and its level in dB against 20 µPa.
 */
export function respond( f, volts, { box = 0, coil = 'lossy', distance = 1, half = false } = {}, out = {} ) {

	const D = DRIVER, w = TAU * f;
	const k = 1 / D.Cms + ( box > 0 ? D.rho * D.c * D.c * D.Sd * D.Sd / box : 0 );
	let zr = D.Re, zi;
	if ( coil === 'plain' ) zi = w * D.Le;
	else {

		const m = D.K * Math.pow( w, D.n ), a = D.n * Math.PI / 2;
		zr += m * Math.cos( a );
		zi = m * Math.sin( a );

	}

	// the moving parts seen from the electrical side: Bl² / Zm
	const mr = D.Rms, mi = w * D.Mms - k / w, mm = mr * mr + mi * mi, bl2 = D.Bl * D.Bl;
	const Zr = zr + bl2 * mr / mm, Zi = zi - bl2 * mi / mm, Z = Math.hypot( Zr, Zi ), phase = Math.atan2( Zi, Zr );
	const current = volts / Z, currentPhase = - phase;
	// u = Bl i / Zm, and its phase is the current's less Zm's
	const velocity = D.Bl * current / Math.sqrt( mm ), velocityPhase = currentPhase - Math.atan2( mi, mr );
	const pressure = D.rho * D.Sd * w * velocity / ( 4 * Math.PI * distance ) * ( half ? 2 : 1 );
	out.f = f;
	out.omega = w;
	out.impedance = Z;
	out.phase = phase;
	out.re = Zr;
	out.im = Zi;
	out.current = current;
	out.currentPhase = currentPhase;
	out.velocity = velocity;
	out.excursion = velocity / w * Math.SQRT2;
	out.excursionPhase = velocityPhase - Math.PI / 2;
	out.force = D.Bl * current;
	out.emf = D.Bl * velocity;
	out.pressure = pressure;
	out.spl = 20 * Math.log10( Math.max( pressure, 1e-12 ) / 20e-6 );
	return out;

}

/**
 * The resonance and Q of the driver in a closed box, from the box's air acting as a second spring.
 *
 * @param {number} volume - m³.
 * @return {{fc: number, Qtc: number}}
 */
export function closedBox( volume ) {

	const a = Math.sqrt( 1 + DRIVER.Vas / volume );
	return { fc: DRIVER.fs * a, Qtc: DRIVER.Qts * a };

}

/**
 * The force factor with the cone moved by `x`: by the overhang rule, Bl stays at its published value while the 4 mm gap
 * stays full of winding, up to ±2 mm (Xmax), and then falls with the share of the gap the winding still fills.
 *
 * @param {number} x - mm, forward positive.
 * @return {number} T m.
 */
export function forceFactor( x ) {

	const fill = Math.min( GAP.front, WINDING.front + x ) - Math.max( GAP.back, WINDING.back + x );
	return DRIVER.Bl * Math.max( 0, fill ) / ( GAP.front - GAP.back );

}

/**
 * Advances the driver through time by `dt` from the two equations with a plain inductor (the lossy coil has no simple form
 * in time), for pushes, plucks and tones that start and stop. Use a step of 20 µs or less from a figure's fixed step.
 *
 * @param {{x: number, u: number, i: number}} state - Excursion in m, velocity in m/s, current in A; changed in place.
 * @param {number} volts - At the terminals now.
 * @param {number} dt - s.
 * @param {Object} [o]
 * @param {number} [o.box=0] - m³.
 * @param {boolean} [o.open=false] - The terminals are open, so no current flows.
 * @param {number} [o.push=0] - An outside force on the cone, N.
 * @return {Object} The same state.
 */
export function advance( state, volts, dt, { box = 0, open = false, push = 0 } = {} ) {

	const D = DRIVER, k = 1 / D.Cms + ( box > 0 ? D.rho * D.c * D.c * D.Sd * D.Sd / box : 0 ), bl = forceFactor( state.x * 1000 );
	if ( open ) state.i = 0;
	else {

		// the coil's time constant is a tenth of a millisecond, so its current is stepped exactly
		const target = ( volts - bl * state.u ) / D.Re, decay = Math.exp( - dt * D.Re / D.Le );
		state.i = target + ( state.i - target ) * decay;

	}

	state.u += ( bl * state.i + push - D.Rms * state.u - k * state.x ) / D.Mms * dt;
	state.x += state.u * dt;
	return state;

}

// --- construction helpers ------------------------------------------------------------------------------------------------------

/** Turns a triangle soup inside out if its faces look inwards. */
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

/** Signed area of an outline of [ x, y ] points, positive anticlockwise. */
function area( pts ) {

	let a = 0;
	for ( let i = 0; i < pts.length; i ++ ) {

		const p = pts[ i ], q = pts[ ( i + 1 ) % pts.length ];
		a += p[ 0 ] * q[ 1 ] - q[ 0 ] * p[ 1 ];

	}

	return a / 2;

}

/** A circle of [ x, y ] points. */
function circle( r, n = 32, cx = 0, cy = 0 ) {

	const out = [];
	for ( let i = 0; i < n; i ++ ) out.push( [ cx + r * Math.cos( i / n * TAU ), cy + r * Math.sin( i / n * TAU ) ] );
	return out;

}

/**
 * A closed solid of revolution about the axis from a closed outline of [ radius, z ] points, in either order.
 *
 * @param {Array<Array<number>>} profile
 * @param {number} [segments=96]
 * @param {number} [crease=40] - Degrees.
 * @return {BufferGeometry}
 */
function turned( profile, segments = 96, crease = 40 ) {

	const pts = profile.map( ( [ r, z ] ) => new Vector2( Math.max( 0, r ), z ) );
	pts.push( pts[ 0 ].clone() );
	const g = parts.finish( new LatheGeometry( pts, segments ), crease );
	g.rotateX( Math.PI / 2 );
	return outward( g );

}

/** A polyline of [ r, z ] points cut so that no piece is longer than `step`. */
function resample( pts, step ) {

	const out = [ pts[ 0 ] ];
	for ( let i = 1; i < pts.length; i ++ ) {

		const a = pts[ i - 1 ], b = pts[ i ], n = Math.max( 1, Math.ceil( Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] ) / step ) );
		for ( let k = 1; k <= n; k ++ ) out.push( [ a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * k / n, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * k / n ] );

	}

	return out;

}

/** A [ r, z ] polyline with its corners rounded, from `sculpt.filletPath`. */
function rounded( pts, radius ) {

	return sculpt.filletPath( pts.map( ( p ) => [ p[ 0 ], p[ 1 ], 0 ] ), radius, 0.25 ).map( ( p ) => [ p[ 0 ], p[ 1 ] ] );

}

/** The two faces of a sheet of thickness `t` whose middle is the [ r, z ] polyline `curve`, and the unit normals and tangents there. */
function sides( curve, t ) {

	const a = [], b = [], normals = [], tangents = [];
	for ( let i = 0; i < curve.length; i ++ ) {

		const p = curve[ Math.max( 0, i - 1 ) ], q = curve[ Math.min( curve.length - 1, i + 1 ) ];
		let tr = q[ 0 ] - p[ 0 ], tz = q[ 1 ] - p[ 1 ];
		const l = Math.hypot( tr, tz ) || 1;
		tr /= l;
		tz /= l;
		const nr = - tz, nz = tr;
		a.push( [ curve[ i ][ 0 ] + nr * t / 2, curve[ i ][ 1 ] + nz * t / 2 ] );
		b.push( [ curve[ i ][ 0 ] - nr * t / 2, curve[ i ][ 1 ] - nz * t / 2 ] );
		normals.push( [ nr, nz ] );
		tangents.push( [ tr, tz ] );

	}

	return { a, b, normals, tangents };

}

/** The closed outline of a sheet of thickness `t` along the [ r, z ] polyline `curve`. */
function sheet( curve, t ) {

	const { a, b } = sides( curve, t );
	return a.concat( b.reverse() );

}

/**
 * A closed solid between two planes square to the axis, from an outline of [ x, y ] points with holes through it.
 *
 * @param {number} z0
 * @param {number} z1
 * @param {Array<Array<number>>} outline
 * @param {Array<Array<Array<number>>>} [holes]
 * @param {number} [crease=40]
 * @return {BufferGeometry}
 */
function prism( z0, z1, outline, holes = [], crease = 40 ) {

	if ( area( outline ) < 0 ) outline = outline.slice().reverse();
	holes = holes.map( ( h ) => area( h ) > 0 ? h.slice().reverse() : h );
	const pos = [], wall = ( loop ) => {

		for ( let i = 0; i < loop.length; i ++ ) {

			const a = loop[ i ], b = loop[ ( i + 1 ) % loop.length ];
			pos.push( a[ 0 ], a[ 1 ], z0, b[ 0 ], b[ 1 ], z0, b[ 0 ], b[ 1 ], z1, a[ 0 ], a[ 1 ], z0, b[ 0 ], b[ 1 ], z1, a[ 0 ], a[ 1 ], z1 );

		}

	};

	wall( outline );
	for ( const h of holes ) wall( h );
	const contour = outline.map( ( p ) => new Vector2( p[ 0 ], p[ 1 ] ) ), inner = holes.map( ( h ) => h.map( ( p ) => new Vector2( p[ 0 ], p[ 1 ] ) ) );
	const all = contour.concat( ...inner );
	for ( const [ i, j, k ] of ShapeUtils.triangulateShape( contour, inner ) ) {

		const A = all[ i ], B = all[ j ], C = all[ k ], facing = ( B.x - A.x ) * ( C.y - A.y ) - ( B.y - A.y ) * ( C.x - A.x );
		if ( Math.abs( facing ) < 1e-9 ) continue;
		const [ P, Q ] = facing > 0 ? [ B, C ] : [ C, B ];
		pos.push( A.x, A.y, z1, P.x, P.y, z1, Q.x, Q.y, z1 ); // looking along +Z
		pos.push( A.x, A.y, z0, Q.x, Q.y, z0, P.x, P.y, z0 );

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	return outward( parts.finish( g, crease ) );

}

/**
 * A sheet of revolution with windows cut through it, such as the basket: the sheet follows the [ r, z ] polyline `curve`
 * round the axis in `around` steps, and each window is open between two angles (radians from +X towards +Y) and two
 * heights along the axis.
 *
 * @param {Array<Array<number>>} curve - Middle of the sheet, finely sampled.
 * @param {number} t - Thickness.
 * @param {Array<{from: number, to: number, front: number, back: number}>} windows
 * @param {number} [around=180]
 * @param {number} [crease=40]
 * @return {BufferGeometry}
 */
function perforated( curve, t, windows, around = 180, crease = 40 ) {

	const { a, b, normals, tangents } = sides( curve, t ), m = curve.length, pos = [];
	const cos = [], sin = [];
	for ( let j = 0; j <= around; j ++ ) {

		cos.push( Math.cos( j / around * TAU ) );
		sin.push( Math.sin( j / around * TAU ) );

	}

	const open = ( i, j ) => {

		if ( i < 0 || i >= m - 1 ) return true;
		const jj = ( j % around + around ) % around, angle = ( jj + 0.5 ) / around * TAU, z = ( curve[ i ][ 1 ] + curve[ i + 1 ][ 1 ] ) / 2;
		for ( const w of windows ) {

			const d = ( ( angle - w.from ) % TAU + TAU ) % TAU;
			if ( d <= ( ( w.to - w.from ) % TAU + TAU ) % TAU && z <= w.front && z >= w.back ) return true;

		}

		return false;

	};

	const at = ( side, i, j ) => {

		const p = side[ i ], k = ( j % around + around ) % around;
		return [ p[ 0 ] * cos[ k ], p[ 0 ] * sin[ k ], p[ 1 ] ];

	};

	// a quad p0 p1 p2 p3, turned so that it faces along d
	const quad = ( p0, p1, p2, p3, d ) => {

		const ux = p1[ 0 ] - p0[ 0 ], uy = p1[ 1 ] - p0[ 1 ], uz = p1[ 2 ] - p0[ 2 ], vx = p2[ 0 ] - p0[ 0 ], vy = p2[ 1 ] - p0[ 1 ], vz = p2[ 2 ] - p0[ 2 ];
		const flip = ( uy * vz - uz * vy ) * d[ 0 ] + ( uz * vx - ux * vz ) * d[ 1 ] + ( ux * vy - uy * vx ) * d[ 2 ] < 0;
		const [ q1, q3 ] = flip ? [ p3, p1 ] : [ p1, p3 ];
		pos.push( ...p0, ...q1, ...p2, ...p0, ...p2, ...q3 );

	};

	const radial = ( v, j ) => {

		const k = ( j % around + around ) % around, c = Math.cos( ( k + 0.5 ) / around * TAU ), s = Math.sin( ( k + 0.5 ) / around * TAU );
		return [ v[ 0 ] * c, v[ 0 ] * s, v[ 1 ] ];

	};

	for ( let i = 0; i < m - 1; i ++ ) for ( let j = 0; j < around; j ++ ) {

		if ( open( i, j ) ) continue;
		const n = radial( [ ( normals[ i ][ 0 ] + normals[ i + 1 ][ 0 ] ) / 2, ( normals[ i ][ 1 ] + normals[ i + 1 ][ 1 ] ) / 2 ], j );
		quad( at( a, i, j ), at( a, i + 1, j ), at( a, i + 1, j + 1 ), at( a, i, j + 1 ), n );
		quad( at( b, i, j ), at( b, i + 1, j ), at( b, i + 1, j + 1 ), at( b, i, j + 1 ), [ - n[ 0 ], - n[ 1 ], - n[ 2 ] ] );
		// the edges this cell shares with open space
		if ( open( i - 1, j ) ) {

			const d = radial( tangents[ i ], j );
			quad( at( a, i, j ), at( a, i, j + 1 ), at( b, i, j + 1 ), at( b, i, j ), [ - d[ 0 ], - d[ 1 ], - d[ 2 ] ] );

		}

		if ( open( i + 1, j ) ) quad( at( a, i + 1, j ), at( a, i + 1, j + 1 ), at( b, i + 1, j + 1 ), at( b, i + 1, j ), radial( tangents[ i + 1 ], j ) );
		for ( const [ dj, edge ] of [[ - 1, j ], [ 1, j + 1 ]] ) {

			if ( ! open( i, j + dj ) ) continue;
			const k = ( edge % around + around ) % around, d = [ - sin[ k ] * dj, cos[ k ] * dj, 0 ];
			quad( at( a, i, edge ), at( a, i + 1, edge ), at( b, i + 1, edge ), at( b, i, edge ), d );

		}

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new Float32BufferAttribute( pos, 3 ) );
	return outward( parts.finish( g, crease ) );

}

/**
 * A strip of rectangular section bent along a path, such as a terminal tab.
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

/** A value that rises smoothly from 0 at `a` to 1 at `b`, and its slope. */
function ease( v, a, b ) {

	const t = Math.min( 1, Math.max( 0, ( v - a ) / ( b - a ) ) );
	return [ 0.5 - 0.5 * Math.cos( Math.PI * t ), t > 0 && t < 1 ? 0.5 * Math.PI * Math.sin( Math.PI * t ) / ( b - a ) : 0 ];

}

/**
 * Bends a part made with `inkedMesh` by moving each point along the axis by a share of a distance that depends on its
 * radius, so that a surround or a spider held at its outer edge flexes when its inner edge moves with the cone. The share,
 * its slope and the rest positions are worked out once; `set` then rewrites the points, their normals and the ink lines in
 * place and creates nothing.
 */
class Flex {

	/**
	 * @param {Mesh} mesh
	 * @param {function(number):Array<number>} share - [ share, d share / d r ] at a radius.
	 */
	constructor( mesh, share ) {

		this.targets = [];
		const g = mesh.geometry, p = g.attributes.position.array, n = g.attributes.normal.array;
		const k = new Float32Array( p.length / 3 ), gx = new Float32Array( p.length / 3 ), gy = new Float32Array( p.length / 3 );
		for ( let i = 0; i < k.length; i ++ ) {

			const x = p[ i * 3 ], y = p[ i * 3 + 1 ], r = Math.hypot( x, y ) || 1, [ s, ds ] = share( r );
			k[ i ] = s;
			gx[ i ] = ds * x / r;
			gy[ i ] = ds * y / r;

		}

		this.mesh = { position: g.attributes.position, normal: g.attributes.normal, rest: Float32Array.from( p ), restNormal: Float32Array.from( n ), k, gx, gy };
		mesh.frustumCulled = false;
		for ( const child of mesh.children ) {

			child.frustumCulled = false;
			if ( ! child.isLineSegments2 ) continue;
			const data = child.geometry.attributes.instanceStart.data, a = data.array, share2 = new Float32Array( a.length / 3 );
			for ( let i = 0; i < share2.length; i ++ ) share2[ i ] = share( Math.hypot( a[ i * 3 ], a[ i * 3 + 1 ] ) )[ 0 ];
			this.targets.push( { data, rest: Float32Array.from( a ), k: share2 } );

		}

		this.shown = 0;

	}

	/**
	 * @param {number} d - How far the share of 1 moves along the axis, mm.
	 */
	set( d ) {

		if ( d === this.shown ) return;
		this.shown = d;
		const M = this.mesh, p = M.position.array, n = M.normal.array, rest = M.rest, rn = M.restNormal;
		for ( let i = 0, c = M.k.length; i < c; i ++ ) {

			const o = i * 3;
			p[ o + 2 ] = rest[ o + 2 ] + d * M.k[ i ];
			// the normal of a surface sheared along the axis by d·share(r): n − d ∇share n_z
			const nz = rn[ o + 2 ], nx = rn[ o ] - d * M.gx[ i ] * nz, ny = rn[ o + 1 ] - d * M.gy[ i ] * nz, l = Math.hypot( nx, ny, nz ) || 1;
			n[ o ] = nx / l;
			n[ o + 1 ] = ny / l;
			n[ o + 2 ] = nz / l;

		}

		M.position.needsUpdate = true;
		M.normal.needsUpdate = true;
		for ( const t of this.targets ) {

			const a = t.data.array;
			for ( let i = 0, c = t.k.length; i < c; i ++ ) a[ i * 3 + 2 ] = t.rest[ i * 3 + 2 ] + d * t.k[ i ];
			t.data.needsUpdate = true;

		}

	}

}

// --- the speaker's parts, built once and shared by every speaker on the page -----------------------------------------------------

const built = {};
const once = ( key, make ) => built[ key ] || ( built[ key ] = make() );

/** The middle of the basket's sheet as [ r, z ] points, from the flange's flat round to the seat on the front plate. */
const BASKET_CURVE = /*@__PURE__*/ ( () => resample( rounded( [[ 53.2, 5.6 ], [ 51.0, 5.6 ], [ 51.0, 0.8 ], [ 45.6, 0.8 ], [ 44.2, - 21.5 ], [ 38.0, - 29.2 ], [ 34.5, - 29.2 ]], [ 1.0, 0.8, 0.8, 3.0, 1.5 ] ), 1.2 ) )();

/** Radius of the middle of the basket's sheet at a height along the axis, on its way back from the drum to the seat. */
function basketAt( z ) {

	const c = BASKET_CURVE;
	for ( let i = c.length - 1; i > 0; i -- ) {

		const a = c[ i - 1 ], b = c[ i ];
		if ( ( a[ 1 ] - z ) * ( b[ 1 ] - z ) <= 0 && a[ 1 ] !== b[ 1 ] ) return a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * ( z - a[ 1 ] ) / ( b[ 1 ] - a[ 1 ] );

	}

	return c[ c.length - 1 ][ 0 ];

}

/** Angles of the mounting holes seen from the front, from +X towards +Y: one at the top and the rest 72° apart. */
export const HOLE_ANGLES = [ 90, 18, - 54, - 126, 162 ].map( ( a ) => a * DEG );

/** Angles of the middles of the basket's five windows, half-way between the holes; the one at the bottom holds the terminals. */
export const WINDOW_ANGLES = [ 54, - 18, - 90, - 162, 126 ].map( ( a ) => a * DEG );

/** Where the outside of the terminal strip lies under the basket, as a height y at a place z along the axis. */
const STRIP = { front: - 5, back: - 21, y0: - 45.9, y1: - 44.7, width: 19, thickness: 1.2 };
const stripY = ( z ) => STRIP.y0 + ( STRIP.y1 - STRIP.y0 ) * ( z - STRIP.front ) / ( STRIP.back - STRIP.front );

function basketGeometry() {

	const holes = HOLE_ANGLES.map( ( a ) => circle( S.flange.hole / 2, 24, S.flange.holeCircle / 2 * Math.cos( a ), S.flange.holeCircle / 2 * Math.sin( a ) ) );
	const ring = prism( S.flange.rim - S.sheet, S.flange.rim, circle( 59.6, 180 ), [ ...holes, circle( 53.2, 180 ) ] );
	const lip = turned( sheet( rounded( [[ 59.6, 5.6 ], [ 60.6, 5.6 ], [ 60.6, 0 ]], 1.0 ), S.sheet ), 180 );
	const bosses = HOLE_ANGLES.map( ( a ) => turned( [[ S.flange.hole / 2, 0 ], [ S.flange.hole / 2 + 0.8, 0 ], [ S.flange.hole / 2 + 0.8, S.flange.rim - S.sheet ], [ S.flange.hole / 2, S.flange.rim - S.sheet ]], 24 )
		.translate( S.flange.holeCircle / 2 * Math.cos( a ), S.flange.holeCircle / 2 * Math.sin( a ), 0 ) );
	const half = S.windows.width / 2 * DEG;
	const body = perforated( BASKET_CURVE, S.sheet, WINDOW_ANGLES.map( ( a ) => ( { from: a - half, to: a + half, front: S.windows.front, back: S.windows.back } ) ), 120 );
	const H = S.seatHoles, seatHoles = [];
	for ( let i = 0; i < H.count; i ++ ) {

		const a = ( i + 0.5 ) / H.count * TAU;
		seatHoles.push( circle( H.diameter / 2, 20, H.circle / 2 * Math.cos( a ), H.circle / 2 * Math.sin( a ) ) );

	}

	const seat = prism( STATIONS.seat[ 0 ], STATIONS.seat[ 1 ], circle( 34.5, 180 ), [ ...seatHoles, circle( H.opening / 2, 180 ) ] );
	return parts.assemble( [ ring, lip, ...bosses, body, seat ] );

}

function surroundCurve() {

	const U = S.surround, z = STATIONS.surround, a = ( U.outer - U.inner ) / 2, mid = ( U.outer + U.inner ) / 2, pts = [[ 34.6, z ]];
	for ( let i = 0; i <= 24; i ++ ) {

		const t = i / 24 * Math.PI;
		pts.push( [ mid - a * Math.cos( t ), z + U.height * Math.sin( t ) ] );

	}

	pts.push( [ 50.3, z ] );
	return resample( pts, 1.0 );

}

function spiderCurve() {

	const P = S.spider, z = P.z, inner = S.former.collar + P.thickness / 2, outer = basketAt( z ) - 0.55, from = 12.0, to = outer - 2.8, pts = [[ inner, z ], [ from, z ]];
	for ( let i = 1; i <= 50; i ++ ) {

		const r = from + ( to - from ) * i / 50;
		pts.push( [ r, z + P.height * Math.sin( P.rolls * TAU * i / 50 ) ] );

	}

	pts.push( [ outer, z ] );
	return resample( pts, 2.0 );

}

/** The cone's middle line: a short neck on the former, the straight flank and the flat rim the surround is glued to. */
const CONE_CURVE = [[ S.cone.neck, STATIONS.neck - 1.0 ], [ S.cone.neck, STATIONS.neck ], [ 34.2, 0.95 ], [ 36.3, 0.95 ]];

/** Height of the cone's front face at a radius on its flank. */
function coneFront( r ) {

	const [ , a, b ] = CONE_CURVE, slope = ( b[ 1 ] - a[ 1 ] ) / ( b[ 0 ] - a[ 0 ] );
	return a[ 1 ] + ( r - a[ 0 ] ) * slope + S.cone.thickness / 2 * Math.hypot( 1, slope );

}

function dustCapCurve() {

	const D = S.dustCap, rim = coneFront( D.radius ) + D.thickness / 2, R = ( D.radius ** 2 + D.height ** 2 ) / ( 2 * D.height ), top = rim + D.height, pts = [];
	const end = Math.asin( D.radius / R );
	for ( let i = 0; i <= 14; i ++ ) {

		const a = end * i / 14;
		pts.push( [ R * Math.sin( a ), top - R + R * Math.cos( a ) ] );

	}

	return pts;

}

/** The path of the tinsel lead from the back of the cone to the terminal on the (+) side (`side` −1) or the (−) side (1). */
function tinselPath( side ) {

	const a = ( - 90 + side * 25 ) * DEG, x = side * S.terminals.apart / 2, start = [ 22 * Math.cos( a ), 22 * Math.sin( a ), coneFront( 22 ) - S.cone.thickness - 0.6 ];
	return sculpt.smoothPath( [ start, [ 1.15 * x + side * 2, - 33, - 13.5 ], [ x, stripY( - 12 ) + 0.5, - 12 ]], 14 );

}

/** The terminal tab on the (+) side (`side` −1) or the (−) side (1), lying on the strip and bent out behind it. */
function tabGeometry( side ) {

	const T = S.terminals, x = side * T.apart / 2, off = STRIP.thickness + T.thickness / 2, y = ( z ) => stripY( z ) - off;
	const path = sculpt.filletPath( [[ x, y( - 10 ), - 10 ], [ x, y( - 21.5 ), - 21.5 ], [ x, - 48.6, - 30.5 ]], 1.6, 0.15 );
	// a short stub runs in through the strip, where the lead is soldered
	const stub = band( [[ x, stripY( - 10.5 ) + 0.6, - 10.5 ], [ x, stripY( - 10.5 ) - off, - 10.5 ]], [ 1, 0, 0 ], side < 0 ? T.plus : T.minus, T.thickness );
	return parts.assemble( [ band( path, [ 1, 0, 0 ], side < 0 ? T.plus : T.minus, T.thickness ), stub ] );

}

function stripGeometry() {

	const W = STRIP.width / 2, len = Math.hypot( STRIP.back - STRIP.front, STRIP.y1 - STRIP.y0 ), corner = 1.2, pts = [];
	for ( const [ cx, cy, a0 ] of [[ W - corner, len - corner, 0 ], [ - W + corner, len - corner, 90 ], [ - W + corner, corner, 180 ], [ W - corner, corner, 270 ]] ) {

		for ( let i = 0; i <= 4; i ++ ) pts.push( [ cx + corner * Math.cos( ( a0 + 22.5 * i ) * DEG ), cy + corner * Math.sin( ( a0 + 22.5 * i ) * DEG ) ] );

	}

	// built flat with its length along +Y and its thickness along −Z, then laid under the basket
	const g = prism( - STRIP.thickness, 0, pts );
	const along = new Vector3( 0, STRIP.y1 - STRIP.y0, STRIP.back - STRIP.front ).normalize(), out = new Vector3( 0, - along.z, along.y );
	if ( out.y > 0 ) out.negate();
	const m = new Matrix4().makeBasis( new Vector3( 1, 0, 0 ), along, out.clone().negate() ).setPosition( 0, STRIP.y0, STRIP.front );
	const rivet = turned( [[ 0, 0 ], [ 1.6, 0 ], [ 1.6, 0.35 ], [ 1.2, 0.7 ], [ 0, 0.7 ]], 24 ).translate( 0, len / 2, 0 );
	return parts.assemble( [ outward( g.applyMatrix4( m ) ), outward( rivet.applyMatrix4( m ) ) ] );

}

const GEOMETRY = () => once( 'all', () => {

	const C = S.coil, F = S.former, P = STATIONS;
	return {
		basket: basketGeometry(),
		strip: stripGeometry(),
		tabPlus: tabGeometry( - 1 ),
		tabMinus: tabGeometry( 1 ),
		gasket: turned( [[ S.gasket.inner, P.surround + S.surround.thickness / 2 ], [ S.gasket.outer, P.surround + S.surround.thickness / 2 ], [ S.gasket.outer, P.surround + S.surround.thickness / 2 + S.gasket.thickness ], [ S.gasket.inner, P.surround + S.surround.thickness / 2 + S.gasket.thickness ]], 120 ),
		surround: turned( sheet( surroundCurve(), S.surround.thickness ), 96, 50 ),
		cone: turned( sheet( resample( rounded( CONE_CURVE, [ 0.8, 1.0 ] ), 3.0 ), S.cone.thickness ), 96 ),
		dustCap: turned( sheet( dustCapCurve(), S.dustCap.thickness ), 96 ),
		spider: turned( sheet( spiderCurve(), S.spider.thickness ), 72, 60 ),
		former: turned( [[ F.inner, WINDING.back ], [ F.outer, WINDING.back ], [ F.outer, P.neck ], [ F.inner, P.neck ]], 72 ),
		collar: turned( [[ F.outer, WINDING.front + 0.2 ], [ F.collar, WINDING.front + 0.2 ], [ F.collar, P.neck ], [ F.outer, P.neck ]], 72 ),
		winding: turned( [[ C.inner, WINDING.back ], [ C.outer, WINDING.back + 0.1 ], [ C.outer, WINDING.front - 0.1 ], [ C.inner, WINDING.front ]], 72 ),
		frontPlate: turned( [[ GAP.outer, P.frontPlate[ 0 ] ], [ 31.85, P.frontPlate[ 0 ] ], [ 32.25, P.frontPlate[ 0 ] + 0.4 ], [ 32.25, P.frontPlate[ 1 ] - 0.4 ], [ 31.85, P.frontPlate[ 1 ] ], [ GAP.outer, P.frontPlate[ 1 ] ]], 120 ),
		magnet: turned( [[ S.magnet.bore / 2, P.magnet[ 0 ] ], [ 34.5, P.magnet[ 0 ] ], [ 35, P.magnet[ 0 ] + 0.5 ], [ 35, P.magnet[ 1 ] - 0.5 ], [ 34.5, P.magnet[ 1 ] ], [ S.magnet.bore / 2, P.magnet[ 1 ] ]], 120 ),
		adhesive: parts.assemble( [ P.magnet[ 0 ], P.magnet[ 1 ] ].map( ( z ) => turned( [[ 32.1, z - 0.14 ], [ 33.0, z - 0.14 ], [ 33.0, z + 0.14 ], [ 32.1, z + 0.14 ]], 120 ) ) ),
		pole: turned( [[ 0, P.backPlate[ 0 ] ], [ 31.85, P.backPlate[ 0 ] ], [ 32.25, P.backPlate[ 0 ] + 0.4 ], [ 32.25, P.backPlate[ 1 ] - 0.4 ], [ 31.85, P.backPlate[ 1 ] ],
			[ GAP.inner + 0.6, P.backPlate[ 1 ] ], [ GAP.inner, P.backPlate[ 1 ] + 0.6 ], [ GAP.inner, GAP.front - 0.3 ], [ GAP.inner - 0.3, GAP.front ], [ 0, GAP.front ]], 120 ),
		label: turned( [[ 0, P.rear - 0.2 ], [ 30.5, P.rear - 0.2 ], [ 30.5, P.rear ], [ 0, P.rear ]], 96 ),
		tinsel: [ - 1, 1 ].map( ( side ) => outward( sculpt.sweep( tinselPath( side ), 0.35, { around: 8 } ) ) )
	};

} );

// --- the model -------------------------------------------------------------------------------------------------------------------

/** The colours of the W 100 S as its photographs show them (measured, colour only), and of the parts nobody sees. */
export const SPEAKER_COLORS = {
	basket: '#3C3F44', gasket: '#34373B', surround: '#46494E', cone: '#3A3D42', dustCap: '#2F3236', spider: '#C9A36B', former: '#C9A54E', collar: '#D9CBA8',
	winding: '#B8733C', tinsel: '#8C5B3C', plate: '#C9CDD2', magnet: '#5A5D62', adhesive: '#A2453D', label: '#E6E8EA', strip: '#E2DFD6', tab: '#C3C8CD'
};

/** How far each group moves along the axis when the speaker is fully taken apart, mm, front parts forward. */
export const APART = { gasket: 106, surround: 92, dustCap: 80, cone: 62, coil: 34, spider: 14, basket: 0, frontPlate: - 26, magnet: - 44, pole: - 66 };

/** Each part that the cut opens, with the angle and spacing of its hatching in mm. */
const HATCH = [[ 'basket', 45, 0.45 ], [ 'gasket', - 45, 0.5 ], [ 'surround', 45, 0.4 ], [ 'cone', - 45, 0.35 ], [ 'dustCap', 45, 0.35 ], [ 'spider', 45, 0.3 ],
	[ 'former', 45, 0.15 ], [ 'collar', - 45, 0.15 ], [ 'winding', - 45, 0.18 ], [ 'frontPlate', 45, 0.9 ], [ 'magnet', - 45, 1.2 ], [ 'adhesive', 45, 0.2 ],
	[ 'pole', 45, 1.0 ], [ 'label', - 45, 0.2 ], [ 'strip', - 45, 0.4 ], [ 'tabPlus', 45, 0.3 ], [ 'tabMinus', 45, 0.3 ], [ 'tinsel', 45, 0.2 ]];

/**
 * The model. Everything hangs from `root`; groups move apart along the axis with `explode`, the cone moves with `move`,
 * bending the surround, the spider and the leads, the coil takes the colour of its current with `paint`, and `cut` opens
 * the speaker lengthwise.
 *
 * @example
 * const speaker = new SpeakerModel();
 * scene.add( speaker.root );
 * speaker.cut( true );
 * // in draw, after the root's world matrix is current
 * speaker.move( 1.2 ).paint( 0.3 ).update();
 */
export class SpeakerModel {

	/**
	 * @param {Object} [o]
	 * @param {Object} [o.colors] - Overrides for the entries of `SPEAKER_COLORS`.
	 */
	constructor( o = {} ) {

		const C = this.colors = Object.assign( {}, SPEAKER_COLORS, o.colors ), G0 = GEOMETRY();
		const small = getStage().coarsePointer ? { silhouettes: false } : {};
		const part = ( g, color, opts ) => inkedMesh( g, Object.assign( { color, cap: 'none' }, opts ) );
		const root = this.root = new Group();
		/** Every mesh by name. */
		this.meshes = {};
		/** The groups that move apart along the axis, front to back. */
		this.groups = {};
		for ( const key of Object.keys( APART ) ) root.add( this.groups[ key ] = new Group() );
		const add = ( group, name, mesh ) => {

			this.groups[ group ].add( mesh );
			this.meshes[ name ] = mesh;
			return mesh;

		};

		add( 'basket', 'basket', part( G0.basket, C.basket, { threshold: 40 } ) );
		add( 'basket', 'strip', part( G0.strip, C.strip, small ) );
		add( 'basket', 'tabPlus', part( G0.tabPlus, C.tab, small ) );
		add( 'basket', 'tabMinus', part( G0.tabMinus, C.tab, small ) );
		add( 'gasket', 'gasket', part( G0.gasket, C.gasket ) );
		// the surround, the spider and the leads bend, so each speaker has its own copy of them
		add( 'surround', 'surround', part( G0.surround.clone(), C.surround, { threshold: 70 } ) );
		add( 'spider', 'spider', part( G0.spider.clone(), C.spider, { threshold: 75 } ) );
		add( 'cone', 'cone', part( G0.cone, C.cone ) );
		add( 'dustCap', 'dustCap', part( G0.dustCap, C.dustCap ) );
		add( 'coil', 'former', part( G0.former, C.former, small ) );
		add( 'coil', 'collar', part( G0.collar, C.collar, small ) );
		add( 'coil', 'winding', part( G0.winding, C.winding ) );
		add( 'coil', 'tinsel', part( parts.assemble( G0.tinsel.map( ( g ) => g.clone() ) ), C.tinsel, Object.assign( { threshold: 80 }, small ) ) );
		add( 'frontPlate', 'frontPlate', part( G0.frontPlate, C.plate ) );
		add( 'magnet', 'magnet', part( G0.magnet, C.magnet ) );
		add( 'magnet', 'adhesive', part( G0.adhesive, C.adhesive, { silhouettes: false } ) );
		add( 'pole', 'pole', part( G0.pole, C.plate ) );
		add( 'pole', 'label', part( G0.label, C.label, small ) );

		const U = S.surround, rest = basketAt( S.spider.z ) - 0.55;
		this.flex = {
			surround: new Flex( this.meshes.surround, ( r ) => {

				const [ s, ds ] = ease( r, U.inner, U.outer );
				return [ 1 - s, - ds ];

			} ),
			spider: new Flex( this.meshes.spider, ( r ) => {

				const [ s, ds ] = ease( r, 12, rest - 2.8 );
				return [ 1 - s, - ds ];

			} ),
			// the leads ride with the coil, so their far ends are held back by the whole distance
			tinsel: new Flex( this.meshes.tinsel, ( r ) => {

				const [ s, ds ] = ease( r, 22, 44 );
				return [ - s, - ds ];

			} )
		};

		/** The gap and the winding at rest, in model coordinates; see `GAP` and `WINDING`. */
		this.gap = GAP;
		this.winding = WINDING;
		/** The middle of the speaker between its front and the label, and the radius of the ball around it from there. */
		this.centre = new Vector3( 0, - 3, ( STATIONS.front + STATIONS.rear ) / 2 );
		this.extent = radius( root, this.centre );
		this.x = 0;
		this.exploded = 0;
		this.section = null;
		this._base = new Color( C.winding );
		this._hot = new Color();
		this._shown = new Color();

	}

	/**
	 * Shows or hides groups (gasket, surround, dustCap, cone, coil, spider, basket, frontPlate, magnet, pole) or single meshes
	 * by their names in `meshes` (basket, strip, tabPlus, tabMinus, gasket, surround, spider, cone, dustCap, former, collar,
	 * winding, tinsel, frontPlate, magnet, adhesive, pole, label).
	 *
	 * @param {Object<string, boolean>} flags
	 * @return {SpeakerModel}
	 */
	show( flags ) {

		for ( const key of Object.keys( flags ) ) {

			const target = this.groups[ key ] || this.meshes[ key ];
			if ( target ) target.visible = flags[ key ];

		}

		return this;

	}

	/**
	 * Takes the speaker apart along its axis in the order it is put together: the motor's back plate with its pole, the
	 * ferrite ring and the front plate go back, and the spider, the coil with its leads, the cone, the dust cap, the surround
	 * and the gasket ring come forward out of the basket, which stays with its terminals.
	 *
	 * @param {number} t - 0 assembled, 1 fully apart.
	 * @return {SpeakerModel}
	 */
	explode( t ) {

		this.exploded = t;
		for ( const key of Object.keys( APART ) ) this.groups[ key ].position.z = APART[ key ] * t + ( MOVING.includes( key ) ? this.x : 0 );
		return this;

	}

	/**
	 * Moves the cone, the dust cap and the coil along the axis, and bends the surround and the spider, whose outer edges stay
	 * on the basket, and the leads, whose far ends stay on the terminals. Creates nothing.
	 *
	 * @param {number} x - mm, forward positive.
	 * @return {SpeakerModel}
	 */
	move( x ) {

		this.x = x;
		for ( const key of MOVING ) this.groups[ key ].position.z = APART[ key ] * this.exploded + x;
		this.flex.surround.set( x );
		this.flex.spider.set( x );
		this.flex.tinsel.set( x );
		return this;

	}

	/**
	 * Colours the winding by the current in it, red one way and blue the other, deeper as it grows. A positive current, into
	 * the (+) terminal, runs anticlockwise round the coil seen from the front and pushes the cone forward. Creates nothing.
	 *
	 * @param {number} current - A.
	 * @param {Object} [o]
	 * @param {number} [o.scale=0.5] - The current that shows at full colour.
	 * @return {SpeakerModel}
	 */
	paint( current, { scale = 0.5 } = {} ) {

		const P = palette(), level = Math.sqrt( Math.min( 1, Math.abs( current ) / scale ) );
		this._hot.set( current >= 0 ? P.c5 : P.c3 );
		this._shown.copy( this._base ).lerp( this._hot, level * 0.9 );
		recolor( this.meshes.winding, this._shown );
		return this;

	}

	/**
	 * Where the winding is now, in model coordinates.
	 *
	 * @param {{front: number, back: number}} [out]
	 * @return {{front: number, back: number}}
	 */
	windingNow( out = { front: 0, back: 0 } ) {

		out.front = WINDING.front + this.x;
		out.back = WINDING.back + this.x;
		return out;

	}

	/**
	 * Opens the speaker with a cut through its axis, keeping the half on the (+) side, x ≤ 0, with the cut face towards +X.
	 *
	 * @param {boolean} [on=true]
	 * @return {SpeakerModel}
	 */
	cut( on = true ) {

		if ( this.section === null ) {

			if ( ! on ) return this;
			this.section = new Section( this.root, { normal: new Vector3( - 1, 0, 0 ) } );
			for ( const [ name, angle, spacing ] of HATCH ) this.section.add( this.meshes[ name ], { angle, spacing } );

		}

		this.section.enabled = on;
		return this;

	}

	/** Moves the cut with the model. Call after the root's world matrix is up to date. */
	update() {

		if ( this.section ) this.section.update();
		return this;

	}

}

/** The groups that move with the cone. */
const MOVING = [ 'cone', 'dustCap', 'coil' ];

const _p = /*@__PURE__*/ new Vector3();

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
