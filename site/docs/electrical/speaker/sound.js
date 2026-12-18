// Making sound: the cone of the VISATON W 100 S as a piston pushing air and the waves it sends out, how loud they are at
// each pitch, the beam they narrow into at high pitch, the closed box whose air stiffens the cone, and the same speaker
// run backwards as a microphone. Every number comes from the maker's published values or is worked out from them.
import { BoxGeometry, Color, Group, Mesh, MeshBasicMaterial, Path, Shape, Vector3 } from 'naz.js';
import { Figure, Section, circle, dimension, faded, labelSize, line, palette, parts, reading, smoothstep, tablet, tone, write } from 'naz.js/explain';
import { colorBar, colormapBytes } from 'naz.js/explain/sim';
import { stage, part, STEEL, DARK } from '../../common.js';

const TAU = Math.PI * 2, RHO = 1.204, C = 343, SOLID = [], DASH = [ 5, 4 ];

// --- the driver's published values, and what follows from them --------------------------------------------------

/** Exact: coil resistance (ohm), force factor (T m), moving mass with its air (kg), resonance (Hz), mechanical Q, piston area (m²). */
const RE = 6.7, BL = 4.29, MMS = 0.0047, FS = 63, QMS = 2.74, SD = 0.0053;
/** Derived: the lossy coil fitted to the published impedance, Re + K (jω)^n. */
const KE = 0.00527, NE = 0.72, COS_N = Math.cos( NE * Math.PI / 2 ), SIN_N = Math.sin( NE * Math.PI / 2 );
/** Derived: suspension stiffness (N/m), suspension loss (N s/m), piston radius (m). */
const KMS = MMS * ( TAU * FS ) ** 2, RMS = TAU * FS * MMS / QMS, RADIUS = Math.sqrt( SD / Math.PI );
/** The drive used for every published curve: 2.83 V, one watt into eight ohms. */
const VOLTS = 2.83;
/** Exact: the recommended closed box, 4 litres, and its published resonance and Q. Derived: the stiffness of its air. */
const VB = 0.004, FC_PUBLISHED = 96, QTC_PUBLISHED = 0.82, KBOX = RHO * C * C * SD * SD / VB;
const FC = FS * Math.sqrt( 1 + KBOX / KMS ), QTC = Math.sqrt( ( KMS + KBOX ) * MMS ) / ( RMS + BL * BL / RE );
/** Where the cone stops being small next to the wavelength, ka = 1. */
const KA1 = C / ( TAU * RADIUS );

/** The published response at 2.83 V and 1 m, read off the maker's chart, [ Hz, dB ]. */
const PUBLISHED = [
	[ 20, 59.3 ], [ 30, 63.3 ], [ 40, 67.8 ], [ 45, 70.0 ], [ 50, 71.5 ], [ 55, 73.0 ], [ 60, 74.1 ], [ 63, 74.4 ], [ 70, 75.6 ], [ 80, 76.3 ],
	[ 90, 77.4 ], [ 100, 78.5 ], [ 120, 79.3 ], [ 150, 78.5 ], [ 200, 79.3 ], [ 300, 78.9 ], [ 400, 81.5 ], [ 500, 82.6 ], [ 700, 83.7 ],
	[ 1000, 83.7 ], [ 1500, 85.2 ], [ 2000, 80.0 ], [ 3000, 86.3 ], [ 4000, 87.4 ], [ 5000, 89.3 ], [ 6000, 77.6 ], [ 7000, 86.5 ],
	[ 8000, 90.7 ], [ 10000, 77.4 ], [ 12000, 73.3 ], [ 15000, 76.7 ]
];

/** The published opening angle: half the sound pressure (−6 dB) at 43 degrees either side of the axis, at 4 kHz. */
const OPENING = { frequency: 4000, angle: 43 };

/**
 * The driver on a 2.83 V tone, from its two equations: the coil, v = Ze i + Bl u, and the cone, Bl i = Zm u, where the
 * cone's impedance Zm = Rms + j( ωM − k / ω ) and k is the suspension's stiffness plus whatever a box adds.
 *
 * @param {number} f - Hz.
 * @param {number} kBox - Stiffness the air of a box adds, N/m; 0 in free air.
 * @param {Object} out - Receives `impedance` (ohm), `current` (A), `velocity` (m/s, rms), `excursion` (mm, peak),
 *     `acceleration` (m/s², rms), `spl` (dB at 1 m in free space) and `pressure` (Pa, peak, inside a box).
 * @return {Object} `out`.
 */
function drive( f, kBox, out ) {

	const w = TAU * f, wn = KE * Math.pow( w, NE );
	const zr = RE + wn * COS_N, zi = wn * SIN_N;
	const mr = RMS, mi = w * MMS - ( KMS + kBox ) / w, m2 = mr * mr + mi * mi;
	const er = zr + BL * BL * mr / m2, ei = zi - BL * BL * mi / m2, e2 = er * er + ei * ei;
	const ir = VOLTS * er / e2, ii = - VOLTS * ei / e2;
	const ur = BL * ( ir * mr + ii * mi ) / m2, ui = BL * ( ii * mr - ir * mi ) / m2;
	out.impedance = Math.sqrt( e2 );
	out.current = Math.hypot( ir, ii );
	out.velocity = Math.hypot( ur, ui );
	out.excursion = out.velocity / w * Math.SQRT2 * 1000;
	out.acceleration = out.velocity * w;
	out.spl = 20 * Math.log10( RHO * SD * out.acceleration / ( 2 * TAU ) / 2e-5 );
	out.pressure = kBox / SD * out.excursion / 1000;
	return out;

}

/**
 * The voltage the coil makes when a sound wave of 1 Pa presses on the front of a cone held by a spring, with no load on
 * the coil: the cone moves at u = p Sd / |Zm| and the coil makes e = Bl u.
 *
 * @param {number} f - Hz.
 * @param {number} m - Moving mass, kg.
 * @param {number} k - Stiffness, N/m.
 * @param {number} r - Loss, N s/m.
 * @return {number} Millivolts per pascal.
 */
function microphone( f, m, k, r ) {

	const w = TAU * f;
	return BL * SD / Math.hypot( r, w * m - k / w ) * 1000;

}

/** An imagined diaphragm for the same coil and area: a twentieth of the mass, held so stiffly that it rings at 1 kHz, and well damped. */
const LIGHT = { m: MMS / 20, f: 1000, q: 0.5 };
LIGHT.k = LIGHT.m * ( TAU * LIGHT.f ) ** 2;
LIGHT.r = TAU * LIGHT.f * LIGHT.m / LIGHT.q;

/** The Bessel function of the first kind and order one, from its series, which is exact enough up to x = 12. */
function besselJ1( x ) {

	let sum = 0, term = x / 2;
	for ( let m = 0; m < 40; m ++ ) {

		sum += term;
		term *= - ( x * x / 4 ) / ( ( m + 1 ) * ( m + 2 ) );

	}

	return sum;

}

/**
 * How strong the sound of a flat piston in a wall is at an angle from its axis, far away, as a fraction of the sound on the axis.
 *
 * @param {number} ka - Wavenumber times piston radius.
 * @param {number} angle - Radians from the axis.
 * @return {number}
 */
function directivity( ka, angle ) {

	const x = ka * Math.sin( Math.abs( angle ) );
	return x < 1e-6 ? 1 : Math.abs( 2 * besselJ1( x ) / x );

}

/** The angle at which a piston's sound has fallen to half its pressure on the axis, or NaN if it never does. */
function halfAngle( ka ) {

	if ( directivity( ka, Math.PI / 2 ) >= 0.5 ) return NaN;
	let a = 0, b = Math.PI / 2;
	for ( let i = 0; i < 40; i ++ ) {

		const m = ( a + b ) / 2;
		if ( directivity( ka, m ) < 0.5 ) b = m;
		else a = m;

	}

	return a * 180 / Math.PI;

}

/** A frequency from a slider's position, spread evenly over the octaves between `f0` and `f1`. */
const logMap = ( f0, f1 ) => ( t ) => f0 * Math.pow( f1 / f0, t );
const logUnmap = ( f0, f1 ) => ( f ) => Math.log( f / f0 ) / Math.log( f1 / f0 );

/** A frequency as text, in hertz below a thousand and kilohertz above. */
function hertz( f ) {

	if ( f < 1000 ) return `${ f < 100 ? Math.round( f ) : Math.round( f / 5 ) * 5 } Hz`;
	return `${ ( f / 1000 ).toFixed( f < 10000 ? 1 : 0 ) } kHz`;

}

/** Text for a value that is made again only when the value changes at the precision shown. */
function remembered( format, step ) {

	let shown = NaN, text = '';
	return ( v ) => {

		const r = Math.round( v / step );
		if ( r !== shown ) {

			shown = r;
			text = format( v );

		}

		return text;

	};

}

// --- the speaker, to the maker's sizes ---------------------------------------------------------------------------

/** Puts a closed profile of [ radius, y ] pairs in counter-clockwise order, so that its solid of revolution faces out. */
function outward( profile ) {

	let area = 0;
	for ( let i = 0; i < profile.length; i ++ ) {

		const [ x0, y0 ] = profile[ i ], [ x1, y1 ] = profile[ ( i + 1 ) % profile.length ];
		area += x0 * y1 - x1 * y0;

	}

	return area < 0 ? profile.reverse() : profile;

}

/**
 * A thin sheet of revolution, such as a cone or a dome: the closed profile of an open path given a thickness.
 *
 * @param {Array<Array<number>>} path - [ radius, y ] pairs.
 * @param {number} t - Thickness, laid on the side to the left of the path.
 * @return {Array<Array<number>>}
 */
function sheet( path, t ) {

	const back = [];
	for ( let i = 0; i < path.length; i ++ ) {

		const a = path[ Math.max( 0, i - 1 ) ], b = path[ Math.min( path.length - 1, i + 1 ) ];
		const dx = b[ 0 ] - a[ 0 ], dy = b[ 1 ] - a[ 1 ], l = Math.hypot( dx, dy ) || 1;
		back.push( [ Math.max( 0, path[ i ][ 0 ] - dy / l * t ), path[ i ][ 1 ] + dx / l * t ] );

	}

	return outward( path.concat( back.reverse() ) );

}

/** A closed rectangle of revolution from radius `r0` to `r1` and height `y0` to `y1`, with its corners broken by `c`. */
function ring( r0, r1, y0, y1, c = 0.3 ) {

	return outward( [[ r0, y0 + c ], [ r0 + c, y0 ], [ r1 - c, y0 ], [ r1, y0 + c ], [ r1, y1 - c ], [ r1 - c, y1 ], [ r0 + c, y1 ], [ r0, y1 - c ]] );

}

/**
 * Lets a part made with `inkedMesh` bend: each point is moved along the axis by a share of a displacement that falls from
 * all of it at radius `r0` to none at `r1`, in the part and in its outlines, so that a surround or a spider stays fixed at
 * its outer edge while its inner edge follows the cone. Nothing is created when it is called.
 *
 * @param {Mesh} mesh - Built about the Y axis.
 * @param {number} r0
 * @param {number} r1
 * @return {function(number):void} Bends the part by a displacement along Y.
 */
function bender( mesh, r0, r1 ) {

	const buffers = [], bases = [], seen = new Set();
	mesh.traverse( ( o ) => {

		const g = o.geometry;
		if ( ! g ) return;
		o.frustumCulled = false;
		const a = g.attributes.instanceStart ? g.attributes.instanceStart.data : g.attributes.position;
		if ( ! a || seen.has( a ) ) return;
		seen.add( a );
		buffers.push( a );
		bases.push( Float32Array.from( a.array ) );

	} );
	return ( dy ) => {

		for ( let k = 0; k < buffers.length; k ++ ) {

			const p = buffers[ k ].array, base = bases[ k ];
			for ( let i = 0; i < p.length; i += 3 ) {

				const share = ( r1 - Math.hypot( base[ i ], base[ i + 2 ] ) ) / ( r1 - r0 );
				p[ i + 1 ] = base[ i + 1 ] + dy * ( share < 0 ? 0 : share > 1 ? 1 : share );

			}

			buffers[ k ].needsUpdate = true;

		}

	};

}

/** The mounting flange: a steel ring of Ø122 mm with five Ø3.7 mm holes on a Ø111 mm circle, one at the top. */
function flangeGeometry() {

	const s = new Shape();
	s.absarc( 0, 0, 61, 0, TAU, false );
	s.holes.push( parts.circlePath( 0, 0, 46.5 ) );
	// the holes sit at 90, 18, 162, −54 and −126 degrees seen from the front, which is 90 degrees on in this drawing's own angles
	for ( const a of [ 180, 108, 252, 36, - 36 ] ) {

		const h = new Path();
		h.absarc( 55.5 * Math.cos( a * Math.PI / 180 ), 55.5 * Math.sin( a * Math.PI / 180 ), 1.85, 0, TAU, true );
		s.holes.push( h );

	}

	return parts.extrude( s, 1, { curveSegments: 72 } ).rotateX( - Math.PI / 2 ).translate( 0, - 0.5, 0 );

}

/**
 * The W 100 S, built about the Y axis in millimetres with the front of its flange at y = 0, from the maker's drawing and
 * data (flange, cut-out, magnet diameter, depth, plate height, coil diameter and winding height), sizes measured from the
 * maker's photographs (cone, surround, dust cap, basket, magnet thickness, plates) and the sheet's assumptions where nothing
 * is published (the bore of the magnet, the pole and gap, the cone's depth, the spider and the thickness of thin parts).
 * The whole is turned to face +X and set back so that the back of the flange, which rests on a baffle, is at x = 0.
 *
 * @param {Object} P - The palette.
 * @return {{root: Group, moving: Group, move: function(number):void, solids: Array<Array>}} `move( mm )` pushes the
 *     cone forward and bends the surround and spider with it; `solids` lists [ mesh, hatch angle, bends ] for a section.
 */
function speakerModel( P ) {

	const root = new Group(), body = new Group(), moving = new Group(), solids = [];
	body.rotation.z = - Math.PI / 2;
	body.position.x = 6;
	root.add( body );
	body.add( moving );
	const add = ( geometry, color, angle, into = body, options ) => {

		const mesh = part( geometry, color, options );
		into.add( mesh );
		solids.push( [ mesh, angle, false ] );
		return mesh;

	};

	// the basket: flange, gasket ring and rim lip, a pressed wall with four windows, and the seat the motor is held to
	add( parts.assemble( [ flangeGeometry(), parts.revolve( ring( 59.8, 61, - 6, - 0.9 ), 96 ) ] ), DARK, 45 );
	add( parts.revolve( ring( 48.5, 50.5, - 0.2, 1.2 ), 96 ), '#4A4A4A', - 45 );
	const wall = [[ 47, - 0.6 ], [ 45.6, - 6 ], [ 45.2, - 9 ]], rear = [[ 45, - 26 ], [ 44.8, - 28 ], [ 42.6, - 31 ], [ 38.6, - 33.6 ], [ 36.5, - 34.6 ], [ 12, - 34.6 ]];
	const windowed = [ parts.revolve( sheet( wall, 0.9 ), 96 ), parts.revolve( sheet( rear, 0.9 ), 96 ) ];
	for ( let i = 0; i < 4; i ++ ) {

		const mid = Math.PI / 4 + i * Math.PI / 2;
		windowed.push( parts.revolveArc( sheet( [[ 45.2, - 8.6 ], [ 45, - 26.4 ]], 0.9 ), mid - 0.33, mid + 0.33, 12 ) );

	}

	add( parts.assemble( windowed ), DARK, - 45 );

	// the motor: front plate, ferrite ring, and the back plate with the pole rising through the ring to the gap
	add( parts.revolve( ring( 10.5, 32.25, - 39.6, - 35.6 ), 96 ), STEEL, 45 );
	add( parts.revolve( ring( 16, 35, - 50.2, - 39.6, 0.5 ), 96 ), '#5B5E63', - 45 );
	add( parts.revolve( outward( [[ 0, - 54 ], [ 31.9, - 54 ], [ 32.25, - 53.6 ], [ 32.25, - 50.2 ], [ 9.5, - 50.2 ], [ 9.5, - 35.9 ], [ 9.2, - 35.6 ], [ 0, - 35.6 ]] ), 96 ), STEEL, 45 );

	// the moving parts: cone, dust cap, coil former and the 8 mm winding centred on the 4 mm plate
	add( parts.revolve( sheet( [[ 10.0, - 21 ], [ 36, 0.3 ]], 0.6 ), 96 ), P.c2, 45, moving );
	const cap = [];
	for ( let i = 0; i <= 12; i ++ ) {

		const a = Math.asin( 20 / 36.3 ) * ( 1 - i / 12 );
		cap.push( [ 36.3 * Math.sin( a ), - 13.1 - 30.3 + 36.3 * Math.cos( a ) ] );

	}

	add( parts.revolve( sheet( cap, 0.6 ), 96 ), P.c2, - 45, moving );
	add( parts.revolve( ring( 9.6, 9.8, - 41.6, - 20.4, 0.05 ), 96 ), '#D9C27A', 45, moving );
	add( parts.revolve( ring( 9.8, 10.35, - 41.6, - 33.6, 0.1 ), 96 ), P.c1, - 45, moving );

	// the rubber surround, a half roll from the cone's edge to the rim, and the corrugated spider; both bend as the cone moves
	const roll = [];
	for ( let i = 0; i <= 16; i ++ ) roll.push( [ 42.25 - 6.25 * Math.cos( i / 16 * Math.PI ), 0.3 + 5.2 * Math.sin( i / 16 * Math.PI ) ] );
	roll.push( [ 50.2, 0.3 ] );
	const surround = add( parts.revolve( sheet( roll, 0.7 ), 96 ), '#3C3C3C', 45 );
	const spiderPath = [];
	for ( let i = 0; i <= 40; i ++ ) spiderPath.push( [ 9.8 + 31.6 * i / 40, - 30.6 + 0.9 * Math.sin( i / 40 * 4.5 * TAU ) ] );
	const spider = add( parts.revolve( sheet( spiderPath, 0.5 ), 96 ), '#C2AE84', 45 );
	solids[ solids.length - 1 ][ 2 ] = solids[ solids.length - 2 ][ 2 ] = true;
	const bendSurround = bender( surround, 36, 48.5 ), bendSpider = bender( spider, 10.4, 41.4 );

	function move( mm ) {

		moving.position.y = mm;
		bendSurround( mm );
		bendSpider( mm );

	}

	return { root, moving, move, solids };

}

/**
 * Cuts every part of a speaker in half along its axis.
 *
 * @param {Section} section
 * @param {Array<Array>} solids - From `speakerModel`.
 */
function cutSpeaker( section, solids ) {

	for ( const [ mesh, angle, bends ] of solids ) section.add( mesh, { angle, spacing: 2.2, outline: ! bends } );

}

/** A wall the speaker is set into, 19 mm thick (assumed) and much larger than the picture, with the maker's Ø94 mm cut-out. */
function wallGeometry() {

	const s = new Shape();
	s.moveTo( - 1500, - 1500 );
	s.lineTo( 1500, - 1500 );
	s.lineTo( 1500, 1500 );
	s.lineTo( - 1500, 1500 );
	s.closePath();
	s.holes.push( parts.circlePath( 0, 0, 47 ) );
	return parts.extrude( s, 19, { curveSegments: 72 } ).rotateY( Math.PI / 2 ).translate( - 9.5, 0, 0 );

}

// --- the sound field of a piston -----------------------------------------------------------------------------------

/** Pressure colours: stretched air blue, still air the paper, squeezed air red. */
const PRESSURE = [ '#2C6CB0', '#9EC4EA', '#F7F7F5', '#EDA7B2', '#C23A52' ];

/** The colour map as whole pixels, opaque. */
function pixelMap() {

	const bytes = colormapBytes( PRESSURE ), out = new Uint32Array( 256 );
	for ( let i = 0; i < 256; i ++ ) out[ i ] = ( 255 << 24 ) | ( bytes[ 3 * i + 2 ] << 16 ) | ( bytes[ 3 * i + 1 ] << 8 ) | bytes[ 3 * i ];
	return out;

}

/**
 * The sound in front of a flat piston set in a wall, on the plane through its axis: the sum of the waves from points spread
 * evenly over the piston (a sunflower spiral of 64), each falling off as one over the distance, which is the exact solution
 * for a rigid piston in a wall once the points are dense enough (here closer than half a wavelength up to 10 kHz). The
 * field is worked out once for each frequency and drawn at any moment of the cycle by mixing two stored parts.
 */
class PistonField {

	/**
	 * @param {number} width - Metres in front of the wall.
	 * @param {number} height - Metres across, centred on the axis.
	 * @param {number} [nx=240] - Cells along the axis.
	 * @param {number} [points=64] - Points spread over the piston; they must lie closer than half the shortest wavelength.
	 */
	constructor( width, height, nx = 240, points = 64 ) {

		this.width = width;
		this.height = height;
		this.nx = nx;
		this.ny = 2 * Math.max( 8, Math.round( nx * height / width / 2 ) );
		this.re = new Float32Array( this.nx * this.ny );
		this.im = new Float32Array( this.nx * this.ny );
		this.backRe = new Float32Array( this.nx * this.ny );
		this.backIm = new Float32Array( this.nx * this.ny );
		this.target = 0;
		this.row = - 1;
		this.norm = 1;
		this.canvas = document.createElement( 'canvas' );
		this.canvas.width = this.nx;
		this.canvas.height = this.ny;
		this.pen = this.canvas.getContext( '2d' );
		this.image = this.pen.createImageData( this.nx, this.ny );
		this.pixels = new Uint32Array( this.image.data.buffer );
		this.map = pixelMap();
		this.frequency = 0;
		const n = points;
		this.sy = new Float32Array( n );
		this.sz = new Float32Array( n );
		for ( let i = 0; i < n; i ++ ) {

			const r = RADIUS * Math.sqrt( ( i + 0.5 ) / n ), a = i * 2.399963;
			this.sy[ i ] = r * Math.cos( a );
			this.sz[ i ] = r * Math.sin( a );

		}

	}

	/**
	 * Asks for the field at a frequency. The first is worked out at once; after that the work is spread over the frames
	 * by `work`, and the field drawn stays the last one finished until the new one is ready.
	 *
	 * @param {number} f - Hz.
	 */
	tune( f ) {

		const tol = 2e-3 * f;
		if ( Math.abs( f - ( this.target || this.frequency ) ) < tol ) return;
		this.target = f;
		this.row = this.ny / 2 - 1;
		if ( this.frequency === 0 ) this.work( Infinity );

	}

	/**
	 * Carries on with the field asked for, for at most `ms` milliseconds.
	 *
	 * @param {number} ms
	 * @return {boolean} Whether work is left for later frames.
	 */
	work( ms ) {

		if ( ! this.target ) return false;
		const start = performance.now(), k = TAU * this.target / C, nx = this.nx, ny = this.ny, dx = this.width / nx, dy = this.height / ny;
		const sy = this.sy, sz = this.sz, n = sy.length, re = this.backRe, im = this.backIm;
		while ( this.row >= 0 ) {

			const j = this.row, y = ( ny / 2 - j - 0.5 ) * dy;
			for ( let i = 0; i < nx; i ++ ) {

				const x = ( i + 0.5 ) * dx, x2 = x * x;
				let a = 0, b = 0;
				for ( let s = 0; s < n; s ++ ) {

					const ey = y - sy[ s ], R = Math.sqrt( x2 + ey * ey + sz[ s ] * sz[ s ] ), kr = k * R;
					a += Math.cos( kr ) / R;
					b -= Math.sin( kr ) / R;

				}

				// the waves weaken as they spread; the colour is made stronger with distance so that the far ones still show
				const gain = ( Math.hypot( x, y ) + RADIUS ) / n;
				if ( j === ny / 2 - 1 && i === Math.floor( nx * 0.8 ) ) this.norm = Math.hypot( a, b ) * gain;
				re[ j * nx + i ] = re[ ( ny - 1 - j ) * nx + i ] = a * gain;
				im[ j * nx + i ] = im[ ( ny - 1 - j ) * nx + i ] = b * gain;

			}

			this.row --;
			if ( performance.now() - start > ms ) break;

		}

		if ( this.row >= 0 ) return true;
		for ( let i = 0; i < re.length; i ++ ) {

			re[ i ] /= this.norm;
			im[ i ] /= this.norm;

		}

		this.backRe = this.re;
		this.backIm = this.im;
		this.re = re;
		this.im = im;
		this.frequency = this.target;
		this.target = 0;
		return false;

	}

	/**
	 * Colours the field at a moment of the cycle in which the piston's velocity is cos( phase ).
	 *
	 * @param {number} phase
	 */
	paint( phase ) {

		// the pressure is j ω ρ times the sum, so it leads the velocity by a quarter cycle
		const c = Math.cos( phase ), s = Math.sin( phase ), re = this.re, im = this.im, px = this.pixels, map = this.map;
		for ( let i = 0; i < px.length; i ++ ) {

			const v = 128 + 92 * ( - im[ i ] * c - re[ i ] * s );
			px[ i ] = map[ v < 0 ? 0 : v > 255 ? 255 : v | 0 ];

		}

		this.pen.putImageData( this.image, 0, 0 );

	}

}

/**
 * A speaker cut in half and set into a wall, seen exactly from the side, with the field in front of it drawn under the
 * model. Lengths are in millimetres; the view keeps `left` millimetres behind the wall's face and `height` across.
 *
 * @param {Object} P
 * @param {number} height - mm shown from top to bottom.
 * @param {number} left - mm shown behind the wall's face.
 * @return {Object}
 */
function sideView( P, height, left ) {

	const s = stage( { euler: [ 0, 0, 0 ], drag: false } ), section = new Section( s.root ), speaker = speakerModel( P ), centre = new Vector3();
	s.root.add( speaker.root );
	cutSpeaker( section, speaker.solids );
	const wall = part( wallGeometry(), '#DCDCDC' );
	s.root.add( wall );
	section.add( wall, { angle: - 45, spacing: 6 } );
	const view = {
		s, speaker, section, k: 1, left: 0, top: 0, width: 0, height: 0,
		/** Frames a rectangle of the figure; afterwards `x( mm )` and `y( mm )` give where model points land, in figure pixels. */
		frame( f, x0, y0, w, h ) {

			view.left = x0;
			view.top = y0;
			view.width = w;
			view.height = h;
			view.k = h / height;
			centre.set( - left + w / 2 / view.k, 0, 0 );
			s.frame( view, height / 2, centre );
			section.update();

		},
		x: ( mm ) => view.left + ( mm + left ) * view.k,
		y: ( mm ) => view.top + view.height / 2 - mm * view.k,
		render( f ) {

			f.renderScene( s.scene, s.camera, view.left, view.top, view.width, view.height );

		}
	};
	return view;

}

/** Draws a field's picture into the part of a view in front of the wall, from x = 0 to `right` pixels. */
function drawField( ctx, view, field, right ) {

	const x0 = view.x( 0 );
	ctx.save();
	ctx.beginPath();
	ctx.rect( x0, view.top, right - x0, view.height );
	ctx.clip();
	ctx.imageSmoothingEnabled = true;
	ctx.drawImage( field.canvas, x0, view.top, field.width * 1000 * view.k, view.height );
	ctx.restore();

}

// --- plots ------------------------------------------------------------------------------------------------------------

/** Frequencies spread evenly over the octaves from 20 Hz to 20 kHz, for every curve. */
const SAMPLES = 240, FREQS = new Float32Array( SAMPLES );
for ( let i = 0; i < SAMPLES; i ++ ) FREQS[ i ] = 20 * Math.pow( 1000, i / ( SAMPLES - 1 ) );

/** A chart with frequency across on a scale of octaves and a value up, on a straight or a logarithmic scale. */
class Chart {

	constructor( f0, f1, v0, v1, log = false ) {

		this.f0 = f0;
		this.f1 = f1;
		this.v0 = v0;
		this.v1 = v1;
		this.log = log;
		this.left = this.top = this.w = this.h = 0;

	}

	place( x, y, w, h ) {

		this.left = x;
		this.top = y;
		this.w = w;
		this.h = h;
		return this;

	}

	x( f ) {

		return this.left + this.w * Math.log( f / this.f0 ) / Math.log( this.f1 / this.f0 );

	}

	y( v ) {

		const t = this.log ? Math.log( v / this.v0 ) / Math.log( this.v1 / this.v0 ) : ( v - this.v0 ) / ( this.v1 - this.v0 );
		return this.top + this.h * ( 1 - t );

	}

	/**
	 * The frame: grid lines with their values, the frequency under each, and a title above.
	 *
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {Array<Array>} across - [ Hz, text ].
	 * @param {Array<Array>} up - [ value, text ].
	 * @param {string} title
	 */
	frame( ctx, across, up, title ) {

		const P = palette(), size = labelSize( 13 ), grid = faded( P.ink, 0.1 );
		const final = across[ across.length - 1 ], stop = this.x( final[ 0 ] ) - final[ 1 ].length * size * 0.58;
		let end = - Infinity;
		for ( const [ f, text ] of across ) {

			const x = this.x( f ), last = text === final[ 1 ], half = text.length * size * 0.29;
			line( ctx, x, this.top, x, this.top + this.h, grid, 1 );
			// a label that would run into its neighbours is left out, except the last
			if ( ! last && ( x - half < end + 4 || x + half > stop - 4 ) ) continue;
			write( ctx, text, x, this.top + this.h + size * 0.95, P.muted, size, last ? 'right' : 'center' );
			end = last ? x : x + half;

		}

		for ( const [ v, text ] of up ) {

			const y = this.y( v );
			line( ctx, this.left, y, this.left + this.w, y, grid, 1 );
			write( ctx, text, this.left - 5, y, P.muted, size, 'right' );

		}

		line( ctx, this.left, this.top + this.h, this.left + this.w, this.top + this.h, faded( P.ink, 0.35 ), 1 );
		write( ctx, title, this.left, this.top - labelSize( 15 ) * 0.85, P.text, labelSize( 15 ), 'left' );

	}

	/**
	 * A curve through samples at `FREQS`, kept inside the chart, from frequency `from` to `to`.
	 *
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {Float32Array} values
	 * @param {string} color
	 * @param {number} [width=2.2]
	 * @param {?Array<number>} [dash=null]
	 * @param {number} [from]
	 * @param {number} [to]
	 */
	curve( ctx, values, color, width = 2.2, dash = null, from = this.f0, to = this.f1 ) {

		ctx.save();
		ctx.beginPath();
		ctx.rect( this.left, this.top - 2, this.w, this.h + 4 );
		ctx.clip();
		ctx.beginPath();
		let started = false;
		for ( let i = 0; i < SAMPLES; i ++ ) {

			const f = FREQS[ i ];
			if ( f < from || f > to ) continue;
			const x = this.x( f ), y = this.y( values[ i ] );
			started ? ctx.lineTo( x, y ) : ctx.moveTo( x, y );
			started = true;

		}

		ctx.setLineDash( dash || SOLID );
		ctx.strokeStyle = color;
		ctx.lineWidth = width;
		ctx.stroke();
		ctx.setLineDash( SOLID );
		ctx.restore();

	}

	/** The value of a sampled curve at a frequency, read between the samples. */
	static at( values, f ) {

		const t = Math.log( f / 20 ) / Math.log( 1000 ) * ( SAMPLES - 1 ), i = Math.max( 0, Math.min( SAMPLES - 2, Math.floor( t ) ) );
		return values[ i ] + ( values[ i + 1 ] - values[ i ] ) * ( t - i );

	}

}

/** Samples of something about the driver at every frequency of `FREQS`. */
function sampled( value ) {

	const out = new Float32Array( SAMPLES );
	for ( let i = 0; i < SAMPLES; i ++ ) out[ i ] = value( FREQS[ i ] );
	return out;

}

const HZ_TICKS = [[ 20, '20' ], [ 50, '50' ], [ 100, '100' ], [ 200, '200' ], [ 500, '500' ], [ 1000, '1k' ], [ 2000, '2k' ], [ 5000, '5k' ], [ 10000, '10k' ], [ 20000, '20k Hz' ]];

/** The phase of the cycle drawn: every tone is slowed down until it takes this many seconds. */
const PERIOD = 1.6;

/** The two pitches at which the speaker's voltage as a microphone is quoted: its resonance and 1 kHz. */
const MARKED = [ FS, 1000 ];

// --- figures -------------------------------------------------------------------------------------------------------------

export const figures = [
	{
		id: 'sound-piston',
		title: 'A piston in air',
		text: 'Seen cut in half and set into a wall, the <span class="naz-c2">cone</span> moves back and forth as one stiff piston, every forward push <span class="naz-c5">squeezing</span> the air in front of it and every pull back <span class="naz-c3">stretching</span> it, so that rings of pressure leave it at the speed of sound, one <span class="naz-c0">wavelength</span> apart, and at the low pitches a speaker of this size plays, each wavelength is many times the 82 mm width of the cone.',
		controls: [ 'slider' ],
		build( container, freqEl ) {

			const P = palette(), view = sideView( P, 520, 80 ), d = drive, info = {};
			const f0 = 40, f1 = 2000;
			let field = null, phase = 0;
			const waveText = remembered( ( l ) => `wavelength ${ l >= 1 ? l.toFixed( 2 ) + ' m' : Math.round( l * 100 ) + ' cm' }`, 0.005 );
			const infoText = remembered( ( f ) => `${ hertz( f ) }, ${ Math.round( C / f / 0.0822 ) } times the cone's width`, 0.5 ), narrow = window.innerWidth < 600;
			const longText = remembered( ( l ) => `wavelength ${ l.toFixed( 2 ) } m, longer than the picture`, 0.005 );
			const slowText = remembered( ( n ) => `slowed ${ n >= 1000 ? ( n / 1000 ).toFixed( 1 ) + ' thousand' : Math.round( n ) } times`, 5 );
			const fig = new Figure( container, {
				aspect: narrow ? 1.1 : 1.9,
				animated: true,
				label: 'A loudspeaker cut in half in a wall, its cone moving and rings of pressure leaving it',
				params: { f: 500 },
				update( f, dt ) {

					phase = ( phase + dt * TAU / PERIOD ) % TAU;

				},
				draw( f, ctx ) {

					const freq = f.params.f;
					view.frame( f, 0, 0, f.width, f.height );
					const width = ( f.width / view.k - 80 ) / 1000;
					if ( field === null || Math.abs( field.width - width ) > 1e-3 ) field = new PistonField( width, 0.52, f.width < 500 ? 180 : 240, 32 );
					field.tune( freq );
					if ( field.work( 6 ) ) f.invalidate();
					field.paint( phase );
					drawField( ctx, view, field, f.width );
					// the cone's motion drawn 10 times larger than one watt would move it at 200 Hz
					view.speaker.move( 3 * Math.sin( phase ) );
					view.render( f );

					// the wavelength, riding on a crest along the bottom
					const lambda = C / freq, size = labelSize( 15 ), yb = f.height - size * 1.6, color = P.c0;
					const lpx = lambda * 1000 * view.k, x0 = view.x( 0 ), span = f.width - x0;
					d( freq, 0, info );
					if ( lpx < span - 16 ) {

						// a squeezed crest stands where k r − phase is a quarter turn, so the bar starts on one and rides out with it
						let a = x0 + ( ( phase / TAU + 0.25 ) % 1 ) * lpx;
						while ( a + lpx > f.width - 6 ) a -= lpx;
						if ( a < x0 + 4 ) a = x0 + 4;
						dimension( ctx, a, yb, a + lpx, yb, tone( color ).ink, 1.6 );
						write( ctx, waveText( lambda ), a + lpx / 2, yb - size * 0.9, tone( color ).ink, size );

					} else {

						dimension( ctx, x0 + 8, yb, f.width - 8, yb, tone( color ).ink, 1.6 );
						write( ctx, longText( lambda ), ( x0 + f.width ) / 2, yb - size * 0.9, tone( color ).ink, size );

					}

					// the cone's width against it
					const cy = 41.1 * view.k, cx = view.x( 16 );
					dimension( ctx, cx, view.y( 0 ) - cy, cx, view.y( 0 ) + cy, P.ink, 1.2 );
					write( ctx, '82 mm', cx + 4, view.y( 0 ) + cy + size * 0.9, P.text, size, 'left' );

					if ( narrow ) write( ctx, infoText( freq ), f.width - 10, size * 2.9, P.text, size, 'right' );
					else tablet( ctx, infoText( freq ), f.width - 12 - f.width * 0.2, size * 1.6, P.text );
					write( ctx, slowText( freq * PERIOD ), f.width - 10, size * ( narrow ? 4.1 : 3.6 ), P.muted, labelSize( 13 ), 'right' );
					colorBar( ctx, PRESSURE, x0 + size * 5, size * 1.2, Math.min( 110, f.width * 0.16 ), 8, { low: 'stretched', high: 'squeezed', halo: 3 } );

				}
			} );
			fig.slider( freqEl, 'f', { label: 'Pitch', map: logMap( f0, f1 ), unmap: logUnmap( f0, f1 ), format: hertz, color: P.c0 } );
			return fig;

		}
	},
	{
		id: 'sound-response',
		title: 'How loud at each pitch',
		text: 'Since the pressure of the sound follows how hard the cone is <span class="naz-c2">accelerated</span>, and above its 63 Hz resonance the push of the coil only has the cone\'s mass to move, the <span class="naz-c3">model</span>, drawn in open space at one watt and one metre, stays flat above resonance and falls by 12 dB for each halving of pitch below it, which the <span class="naz-c1">maker\'s measured points</span> follow closely up to a few hundred hertz, while their peaks and dips above a few kilohertz come from the cone bending, which a stiff piston leaves out.',
		controls: [ 'slider' ],
		build( container, freqEl ) {

			const P = palette(), chart = new Chart( 20, 20000, 50, 95 ), info = {};
			const spl = sampled( ( f ) => drive( f, 0, info ).spl ), f0 = 20, f1 = 20000;
			const up = [[ 50, '50' ], [ 60, '60' ], [ 70, '70' ], [ 80, '80' ], [ 90, '90 dB' ]];
			const modelText = reading( 'model {0} dB', 1 ), cone = reading( 'cone moves {0} mm, accelerates {1} m/s²', 2, 0 ), hzText = remembered( hertz, 1 );
			const nearText = reading( 'measured {0} dB', 1 ), bothText = reading( 'model {0} dB, measured {1} dB', 1, 1 ), narrow = window.innerWidth < 600;
			const fig = new Figure( container, {
				aspect: narrow ? 1 : 1.9,
				label: 'The loudness of the speaker against pitch, from the model and the maker\'s measured points',
				params: { f: 200 },
				draw( f, ctx ) {

					const size = labelSize( 15 ), left = size * 3, top = size * ( narrow ? 4.8 : 3.4 ), bottom = size * 2.2;
					chart.place( left, top, f.width - left - 14, f.height - top - bottom );
					// above about 2 kHz the cone no longer moves as one piece
					const xb = chart.x( 2000 );
					ctx.fillStyle = faded( P.ink, 0.045 );
					ctx.fillRect( xb, chart.top, chart.left + chart.w - xb, chart.h );
					write( ctx, 'the cone bends here,', ( xb + chart.left + chart.w ) / 2, chart.top + chart.h - size * 2.4, P.muted, labelSize( 13 ) );
					write( ctx, 'which the model leaves out', ( xb + chart.left + chart.w ) / 2, chart.top + chart.h - size * 1.3, P.muted, labelSize( 13 ) );
					chart.frame( ctx, HZ_TICKS, up, 'Sound at 1 m from 2.83 V' );
					// resonance
					const xs = chart.x( FS );
					line( ctx, xs, chart.top, xs, chart.top + chart.h, faded( P.ink, 0.3 ), 1, DASH );
					write( ctx, 'resonance 63 Hz', xs + 5, chart.top + size * 0.7, P.muted, labelSize( 13 ), 'left' );
					chart.curve( ctx, spl, P.c3, 2.4, null, 20, KA1 );
					const lx = chart.x( 22 ), ly = chart.y( 55.5 ), small = labelSize( 13 );
					line( ctx, lx, ly, lx + 22, ly, P.c3, 2.4 );
					write( ctx, narrow ? 'model' : 'model, a stiff piston in open space', lx + 30, ly, P.c3, small, 'left' );
					circle( ctx, lx + 11, ly + small * 1.4, 3.4, P.c1, P.paper, 1.2 );
					write( ctx, narrow ? 'measured' : 'measured by the maker', lx + 30, ly + small * 1.4, P.c1, small, 'left' );
					chart.curve( ctx, spl, P.c3, 2.0, DASH, KA1, 2000 );
					for ( const [ fp, db ] of PUBLISHED ) circle( ctx, chart.x( fp ), chart.y( db ), 3.4, P.c1, P.paper, 1.2 );

					// the cursor
					const freq = f.params.f, x = chart.x( freq );
					line( ctx, x, chart.top, x, chart.top + chart.h, faded( P.ink, 0.4 ), 1 );
					if ( freq <= 2000 ) {

						drive( freq, 0, info );
						circle( ctx, x, chart.y( info.spl ), 5, P.c3, P.paper, 1.5 );

					}

					let near = PUBLISHED[ 0 ];
					for ( const p of PUBLISHED ) if ( Math.abs( Math.log( p[ 0 ] / freq ) ) < Math.abs( Math.log( near[ 0 ] / freq ) ) ) near = p;
					const close = Math.abs( Math.log( near[ 0 ] / freq ) ) < 0.06;
					if ( close ) circle( ctx, chart.x( near[ 0 ] ), chart.y( near[ 1 ] ), 6, null, P.c1, 2 );

					// readings
					drive( freq, 0, info );
					const line1 = size * 0.95, line2 = size * 2.15, right = f.width - 12;
					write( ctx, hzText( freq ), right, line1, P.text, size, 'right' );
					if ( freq <= 2000 ) write( ctx, close ? bothText( info.spl, near[ 1 ] ) : modelText( info.spl ), right, line2, P.c3, size, 'right' );
					else write( ctx, close ? nearText( near[ 1 ] ) : 'beyond the model', right, line2, close ? P.c1 : P.muted, size, 'right' );
					if ( freq <= 2000 && f.width > 520 ) write( ctx, cone( info.excursion, info.acceleration * Math.SQRT2 ), right, size * 3.35, P.c2, labelSize( 13 ), 'right' );

				}
			} );
			fig.slider( freqEl, 'f', { label: 'Pitch', map: logMap( f0, f1 ), unmap: logUnmap( f0, f1 ), format: hertz, color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'sound-beam',
		title: 'A beam at high pitch',
		text: 'Once the wavelength shrinks to about the width of the <span class="naz-c2">cone</span>, the waves from its rim and its middle reach a point off to the side at different times and partly cancel there, so that the sound gathers into a <span class="naz-c4">beam</span> along the axis that grows narrower as the pitch rises, and the model\'s beam at 4 kHz is half as strong as the axis at 47 degrees off it where the <span class="naz-c1">maker</span> measured 43.',
		controls: [ 'slider' ],
		build( container, freqEl ) {

			const P = palette(), view = sideView( P, 320, 70 ), f0 = 300, f1 = 10000, narrow = window.innerWidth < 600;
			const halfText = remembered( ( a ) => isNaN( a ) ? 'no beam yet' : `half pressure at ${ Math.round( a ) }°`, 0.5 );
			const infoText = remembered( ( f ) => `${ hertz( f ) }, ka = ${ ( TAU * f / C * RADIUS ).toFixed( 2 ) }`, 0.5 );
			let field = null, phase = 0;
			const fig = new Figure( container, {
				aspect: narrow ? 0.8 : 2,
				animated: true,
				label: 'The waves in front of a speaker narrowing into a beam as the pitch rises, with a chart of the sound against angle',
				params: { f: 4000 },
				update( f, dt ) {

					phase = ( phase + dt * TAU / PERIOD ) % TAU;

				},
				draw( f, ctx ) {

					const freq = f.params.f, size = labelSize( 15 );
					// on a phone the chart of angles goes above the waves
					const ph = narrow ? f.height * 0.42 : 0, fw = narrow ? f.width : f.width * 0.62, fh = f.height - ph;
					view.frame( f, 0, ph, fw, fh );
					const width = ( fw / view.k - 70 ) / 1000;
					if ( field === null || Math.abs( field.width - width ) > 1e-3 ) field = new PistonField( width, 0.32, narrow ? 170 : 210 );
					field.tune( freq );
					if ( field.work( 6 ) ) f.invalidate();
					field.paint( phase );
					drawField( ctx, view, field, fw );
					view.speaker.move( 0.6 * Math.sin( phase ) );
					view.render( f );

					// the chart of sound against angle: a half disc facing forward, with rings every 6 dB
					const ka = TAU * freq / C * RADIUS;
					const R = narrow ? Math.min( f.width * 0.3, ( ph - size * 3.4 ) / 2 ) : Math.min( f.height * 0.4, ( f.width - fw ) * 0.8 );
					const cx = narrow ? f.width * 0.36 : fw + ( f.width - fw ) * 0.12, cy = narrow ? ph / 2 + size * 0.2 : f.height * 0.52;
					const r = ( db ) => R * Math.max( 0, 1 + db / 24 );
					ctx.save();
					for ( const db of [ 0, - 6, - 12, - 18 ] ) {

						ctx.beginPath();
						ctx.arc( cx, cy, r( db ), - Math.PI / 2, Math.PI / 2 );
						ctx.strokeStyle = faded( P.ink, db === - 6 ? 0.35 : 0.14 );
						ctx.lineWidth = 1;
						ctx.stroke();

					}

					for ( const a of [ - 60, - 30, 0, 30, 60 ] ) {

						const t = a * Math.PI / 180;
						line( ctx, cx, cy, cx + R * Math.cos( t ), cy + R * Math.sin( t ), faded( P.ink, 0.1 ), 1 );

					}

					line( ctx, cx, cy - R, cx, cy + R, faded( P.ink, 0.25 ), 1 );
					ctx.beginPath();
					for ( let i = 0; i <= 90; i ++ ) {

						const t = ( i / 90 - 0.5 ) * Math.PI, db = 20 * Math.log10( Math.max( 1e-4, directivity( ka, t ) ) ), q = r( db );
						i === 0 ? ctx.moveTo( cx + q * Math.cos( t ), cy + q * Math.sin( t ) ) : ctx.lineTo( cx + q * Math.cos( t ), cy + q * Math.sin( t ) );

					}

					ctx.lineTo( cx, cy );
					ctx.closePath();
					ctx.fillStyle = faded( P.c4, 0.18 );
					ctx.fill();
					ctx.strokeStyle = P.c4;
					ctx.lineWidth = 2.2;
					ctx.stroke();
					ctx.restore();
					write( ctx, '0 dB', cx + r( 0 ) * 0.02, cy - r( 0 ) - size * 0.6, P.muted, labelSize( 12 ), 'left' );
					write( ctx, '−6', cx + 3, cy - r( - 6 ) + size * 0.55, P.muted, labelSize( 12 ), 'left' );

					// the maker's opening angle, strongest when the pitch is near the 4 kHz it was measured at
					const near = 0.35 + 0.65 * ( 1 - smoothstep( 0.05, 0.5, Math.abs( Math.log( freq / OPENING.frequency ) ) ) );
					ctx.save();
					ctx.globalAlpha = near;
					for ( const side of [ 1, - 1 ] ) {

						const t = side * OPENING.angle * Math.PI / 180, q = r( - 6 );
						circle( ctx, cx + q * Math.cos( t ), cy + q * Math.sin( t ), 4.5, P.c1, P.paper, 1.4 );

					}

					ctx.restore();
					write( ctx, 'maker: half pressure at 43° at 4 kHz', narrow ? 10 : cx, narrow ? ph - size * 0.6 : cy + R + size * 0.9, P.c1, labelSize( 13 ), 'left', near );

					// readings
					const half = halfAngle( ka );
					tablet( ctx, infoText( freq ), fw - 12 - size * 6, ph + size * 1.6, P.text );
					write( ctx, halfText( half ), narrow ? 10 : cx, narrow ? size : cy - R - size * 1.8, P.c4, size, 'left' );

				}
			} );
			fig.slider( freqEl, 'f', { label: 'Pitch', map: logMap( f0, f1 ), unmap: logUnmap( f0, f1 ), format: hertz, color: P.c4 } );
			return fig;

		}
	},
	{
		id: 'sound-box',
		title: 'A spring of air',
		text: 'Shut the back of the speaker into the 4 litre <span class="naz-c2">box</span> its maker recommends and the trapped air is squeezed each time the cone moves in and thinned each time it moves out, so that it pushes back like a <span class="naz-c2">second spring</span> of 995 N/m beside the suspension\'s 736, which raises the resonance from 63 to 96.6 Hz and its Q to 0.83, against the 96 Hz and 0.82 the maker publishes, and holds the cone\'s <span class="naz-c3">excursion</span> at 20 Hz to less than half of what it is in free air.',
		controls: [ 'segmented', 'slider' ],
		build( container, boxEl, freqEl ) {

			const P = palette(), narrow = window.innerWidth < 600, info = {};
			const s = stage( { euler: [ 0.32, - 0.78, 0 ], drag: false } ), section = new Section( s.root ), speaker = speakerModel( P ), centre = new Vector3( - 46, 16, 0 );
			s.root.add( speaker.root );
			cutSpeaker( section, speaker.solids );

			// the box: 200 by 160 by 125 mm inside, which is 4 litres; only the volume is published, the proportions and the 12 mm walls are assumed
			const H = 100, Wd = 80, D = 125, T = 12, wood = '#D9D3C7';
			const slab = ( w, h ) => {

				const r = new Shape();
				r.moveTo( - w / 2, - h / 2 );
				r.lineTo( w / 2, - h / 2 );
				r.lineTo( w / 2, h / 2 );
				r.lineTo( - w / 2, h / 2 );
				r.closePath();
				return r;

			};

			const baffle = slab( 2 * Wd + 2 * T, 2 * H + 2 * T );
			baffle.holes.push( parts.circlePath( 0, 0, 47 ) );
			const pieces = [
				parts.extrude( baffle, T, { chamfer: 0.8, curveSegments: 72 } ).rotateY( Math.PI / 2 ).translate( - T / 2, 0, 0 ),
				parts.extrude( slab( 2 * Wd + 2 * T, 2 * H + 2 * T ), T, { chamfer: 0.8 } ).rotateY( Math.PI / 2 ).translate( - T - D - T / 2, 0, 0 ),
				parts.extrude( slab( D, 2 * Wd + 2 * T ), T ).rotateX( Math.PI / 2 ).translate( - T - D / 2, H + T / 2, 0 ),
				parts.extrude( slab( D, 2 * Wd + 2 * T ), T ).rotateX( Math.PI / 2 ).translate( - T - D / 2, - H - T / 2, 0 ),
				parts.extrude( slab( D, 2 * H ), T ).translate( - T - D / 2, 0, - Wd - T / 2 ),
				parts.extrude( slab( D, 2 * H ), T ).translate( - T - D / 2, 0, Wd + T / 2 )
			];
			const box = part( parts.assemble( pieces ), wood );
			s.root.add( box );
			section.add( box, { angle: - 45, spacing: 7 } );

			// the trapped air, coloured by its pressure
			const air = new Mesh( new BoxGeometry( D - 0.5, 2 * H - 0.5, 2 * Wd - 0.5 ), new MeshBasicMaterial( { color: 0xffffff, transparent: true, opacity: 0.2, depthWrite: false, clippingPlanes: [ section.plane ] } ) );
			air.position.x = - T - D / 2;
			air.renderOrder = 30;
			s.root.add( air );
			const squeezed = new Color( P.c5 ), thinned = new Color( P.c3 );

			const free = sampled( ( f ) => drive( f, 0, info ).excursion ), boxed = sampled( ( f ) => drive( f, KBOX, info ).excursion );
			const freeSpl = sampled( ( f ) => drive( f, 0, info ).spl ), boxSpl = sampled( ( f ) => drive( f, KBOX, info ).spl );
			const reach = new Chart( 20, 500, 0, 3.5 ), loud = new Chart( 20, 500, 50, 85 );
			const across = [[ 20, '20' ], [ 50, '50' ], [ 100, '100' ], [ 200, '200' ], [ 500, '500 Hz' ]];
			const upReach = [[ 0, '0' ], [ 1, '1' ], [ 2, '2' ], [ 3, '3 mm' ]], upLoud = [[ 50, '50' ], [ 60, '60' ], [ 70, '70' ], [ 80, '80 dB' ]];
			const springText = reading( 'suspension pushes back {0} N', 2 ), airText = reading( 'the air pushes back {0} N', 2 ), xText = reading( '{0} mm', 2 ), pText = reading( 'air in the box ±{0} Pa', 0 ), hzText = remembered( hertz, 1 );
			const resText = [ 'resonance 63 Hz, Q 0.54', `resonance ${ FC.toFixed( 1 ) } Hz, Q ${ QTC.toFixed( 2 ) }` ], makerText = `maker's ${ FC_PUBLISHED } Hz, Q ${ QTC_PUBLISHED }`;
			const view = { width: 0, height: 0, left: 0, top: 0 };
			let phase = 0;
			const fig = new Figure( container, {
				aspect: narrow ? 0.62 : 1.75,
				animated: true,
				label: 'A speaker in a closed box cut open, its cone squeezing the air inside, with charts of excursion and loudness with and without the box',
				params: { box: 1, f: 30 },
				update( f, dt ) {

					phase = ( phase + dt * TAU / PERIOD ) % TAU;

				},
				draw( f, ctx ) {

					const freq = f.params.f, inBox = f.params.box === 1, kBox = inBox ? KBOX : 0, size = labelSize( 15 );
					drive( freq, kBox, info );
					box.visible = inBox;
					air.visible = inBox;
					const x = info.excursion * Math.sin( phase );
					// the motion is drawn four times larger than it is
					speaker.move( 4 * x );
					const p = inBox ? - info.pressure * Math.sin( phase ) : 0;
					air.material.color.copy( p > 0 ? squeezed : thinned );
					air.material.opacity = 0.06 + 0.4 * Math.min( 1, Math.abs( p ) / 300 );

					// on a phone the charts go above the box
					const band = narrow ? f.height * 0.5 : 0;
					view.width = narrow ? f.width : f.width * 0.44;
					view.top = band;
					view.height = f.height - band;
					s.frame( view, narrow ? 150 : 160, centre );
					section.update();
					f.renderScene( s.scene, s.camera, 0, view.top, view.width, view.height );

					const small = labelSize( 13 ), y0 = band + size;
					write( ctx, hzText( freq ), 10, y0, P.text, size, 'left' );
					write( ctx, resText[ inBox ? 1 : 0 ], 10, y0 + size * 1.2, inBox ? P.c2 : P.muted, small, 'left' );
					write( ctx, springText( KMS * info.excursion / 1000 ), 10, y0 + size * 2.3, P.text, small, 'left' );
					if ( inBox ) write( ctx, airText( KBOX * info.excursion / 1000 ), 10, y0 + size * 3.4, P.c2, small, 'left' );
					if ( inBox ) write( ctx, pText( info.pressure ), 10, y0 + size * 4.5, P.c5, small, 'left' );
					write( ctx, 'motion drawn four times larger', 56, f.height - size * 0.8, P.muted, labelSize( 12 ), 'left' );

					// the two charts
					const left = narrow ? size * 3.2 : view.width + size * 2.6, right = f.width - 12;
					const top0 = size * 2.2, room = ( narrow ? band : f.height ) - size * 2;
					const h = room / 2 - size * 2.6;
					reach.place( left, top0, right - left, h );
					loud.place( left, top0 + h + size * 3.3, right - left, h );
					reach.frame( ctx, across, upReach, 'Cone excursion, peak' );
					loud.frame( ctx, across, upLoud, 'Sound at 1 m' );
					reach.curve( ctx, free, P.c3, inBox ? 1.6 : 2.6, inBox ? DASH : null );
					reach.curve( ctx, boxed, P.c2, inBox ? 2.6 : 1.6, inBox ? null : DASH );
					loud.curve( ctx, freeSpl, P.c3, inBox ? 1.6 : 2.6, inBox ? DASH : null );
					loud.curve( ctx, boxSpl, P.c2, inBox ? 2.6 : 1.6, inBox ? null : DASH );
					const xr = reach.x( freq );
					line( ctx, xr, reach.top, xr, reach.top + reach.h, faded( P.ink, 0.4 ), 1 );
					line( ctx, xr, loud.top, xr, loud.top + loud.h, faded( P.ink, 0.4 ), 1 );
					const c = inBox ? P.c2 : P.c3;
					circle( ctx, xr, reach.y( info.excursion ), 4.5, c, P.paper, 1.4 );
					circle( ctx, xr, loud.y( info.spl ), 4.5, c, P.paper, 1.4 );
					write( ctx, xText( info.excursion ), xr + ( xr > reach.left + reach.w * 0.7 ? - 8 : 8 ), reach.y( info.excursion ) + ( reach.y( info.excursion ) < reach.top + size * 1.6 ? size * 0.9 : - size * 0.8 ), c, labelSize( 13 ), xr > reach.left + reach.w * 0.7 ? 'right' : 'left' );
					write( ctx, 'in free air', reach.x( 62 ), reach.y( Chart.at( free, 62 ) ) - size * 0.9, P.c3, labelSize( 13 ), 'left' );
					write( ctx, 'in the box', reach.x( 24 ), reach.y( Chart.at( boxed, 24 ) ) + size * 0.9, P.c2, labelSize( 13 ), 'left' );
					const fcx = loud.x( FC_PUBLISHED );
					circle( ctx, fcx, loud.y( Chart.at( boxSpl, FC_PUBLISHED ) ), 3.4, P.c1, P.paper, 1.2 );
					write( ctx, makerText, fcx + 7, loud.y( Chart.at( boxSpl, FC_PUBLISHED ) ) + size * 0.9, P.c1, labelSize( 12 ), 'left' );

				}
			} );
			fig.segmented( boxEl, 'box', [ 'In free air', 'In the box' ], { label: 'Whether the speaker is in its box' } );
			fig.slider( freqEl, 'f', { label: 'Pitch', map: logMap( 20, 500 ), unmap: logUnmap( 20, 500 ), format: hertz, color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'sound-mic',
		title: 'Run backwards',
		text: 'Let a <span class="naz-c5">sound wave</span> arrive instead of a signal and the same two equations run the other way, the pressure pushing the <span class="naz-c2">cone</span> and the moving coil making a <span class="naz-c1">voltage</span> of 33 mV for each pascal at the 63 Hz resonance but only 0.77 mV at 1 kHz, where the heavy cone hardly moves, which is why a real dynamic microphone has a <span class="naz-c4">light diaphragm</span> on a stiff, well-damped suspension, here imagined with the same coil, that follows the pressure evenly across the middle of the range.',
		controls: [ 'slider' ],
		build( container, freqEl ) {

			const P = palette(), narrow = window.innerWidth < 600, view = sideView( P, 260, 70 ), f0 = 20, f1 = 5000;
			const sens = sampled( ( f ) => microphone( f, MMS, KMS, RMS ) ), light = sampled( ( f ) => microphone( f, LIGHT.m, LIGHT.k, LIGHT.r ) );
			const chart = new Chart( 20, 5000, 0.01, 100, true );
			const across = [[ 20, '20' ], [ 50, '50' ], [ 100, '100' ], [ 200, '200' ], [ 500, '500' ], [ 1000, '1k' ], [ 2000, '2k' ], [ 5000, '5k Hz' ]];
			const up = [[ 0.01, '0.01' ], [ 0.1, '0.1' ], [ 1, '1' ], [ 10, '10' ], [ 100, '100 mV' ]];
			const mvText = remembered( ( v ) => `coil makes ${ v >= 10 ? v.toFixed( 1 ) : v >= 1 ? v.toFixed( 2 ) : v.toFixed( 3 ) } mV`, 0.0005 ), hzText = remembered( hertz, 1 );
			const field = { canvas: document.createElement( 'canvas' ), width: 0 };
			field.canvas.width = 256;
			field.canvas.height = 1;
			const pen = field.canvas.getContext( '2d' ), image = pen.createImageData( 256, 1 ), pixels = new Uint32Array( image.data.buffer ), map = pixelMap();
			const trace = new Float32Array( 120 );
			let phase = 0;
			const fig = new Figure( container, {
				aspect: narrow ? 0.8 : 1.9,
				animated: true,
				label: 'A sound wave arriving at a speaker, its cone moving and its coil making a voltage, with a chart of the voltage against pitch',
				params: { f: 63 },
				update( f, dt ) {

					phase = ( phase + dt * TAU / PERIOD ) % TAU;

				},
				draw( f, ctx ) {

					const freq = f.params.f, size = labelSize( 15 ), w = TAU * freq;
					// on a phone the chart and the trace go above the speaker
					const fy = narrow ? f.height * 0.56 : 0, fw = narrow ? f.width : f.width * 0.5, fh = f.height - fy;
					view.frame( f, 0, fy, fw, fh );
					// a plane wave of 1 Pa coming in from the right, its pressure on the cone cos( phase )
					field.width = ( fw / view.k - 70 ) / 1000;
					const k = w / C;
					for ( let i = 0; i < 256; i ++ ) {

						const v = 128 + 92 * Math.cos( phase + k * ( i + 0.5 ) / 256 * field.width );
						pixels[ i ] = map[ v < 0 ? 0 : v > 255 ? 255 : v | 0 ];

					}

					pen.putImageData( image, 0, 0 );
					drawField( ctx, view, field, fw );

					// the cone follows the force over its impedance, a quarter cycle on from its velocity
					const zr = RMS, zi = w * MMS - KMS / w, lag = Math.atan2( zi, zr ), u = SD / Math.hypot( zr, zi ), mv = BL * u * 1000;
					view.speaker.move( 100 * u / w * 1000 * Math.SQRT2 * Math.sin( phase - lag ) );
					view.render( f );
					write( ctx, 'motion drawn a hundred times larger', 56, f.height - size * 0.8, P.muted, labelSize( 12 ), 'left' );
					write( ctx, hzText( freq ), 10, fy + size, P.text, size, 'left' );
					write( ctx, '1 Pa arriving, 94 dB', 10, fy + size * 2.2, P.c5, labelSize( 13 ), 'left' );

					// the coil's voltage over the last two cycles
					const sx = narrow ? 12 : fw + size * 2.6, sw = f.width - 12 - sx;
					const sy = narrow ? fy - f.height * 0.13 - size * 0.6 : size * 1.8, sh = narrow ? f.height * 0.13 : f.height * 0.2;
					for ( let i = 0; i < trace.length; i ++ ) trace[ i ] = Math.cos( phase - lag - ( 1 - i / ( trace.length - 1 ) ) * 2 * TAU );
					ctx.beginPath();
					ctx.roundRect( sx, sy, sw, sh, 6 );
					ctx.fillStyle = faded( P.ink, 0.04 );
					ctx.fill();
					line( ctx, sx + 6, sy + sh / 2, sx + sw - 6, sy + sh / 2, faded( P.ink, 0.2 ), 1 );
					ctx.beginPath();
					for ( let i = 0; i < trace.length; i ++ ) {

						const x = sx + 6 + ( sw - 12 ) * i / ( trace.length - 1 ), y = sy + sh / 2 - trace[ i ] * sh * 0.36;
						i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

					}

					ctx.strokeStyle = P.c1;
					ctx.lineWidth = 2;
					ctx.stroke();
					write( ctx, mvText( mv ), sx + sw, sy - size * 0.2, P.c1, labelSize( 14 ), 'right' );

					// the voltage for each pascal against pitch
					const top = narrow ? size * 2 : sy + sh + size * 2.4, bottom = narrow ? sy - size * 2.8 : f.height - size * 1.8;
					chart.place( sx + ( narrow ? size * 2.8 : 0 ), top, sw - ( narrow ? size * 2.8 : 0 ), bottom - top );
					chart.frame( ctx, across, up, 'Voltage for 1 Pa' );
					chart.curve( ctx, light, P.c4, 1.8, DASH );
					chart.curve( ctx, sens, P.c1, 2.4 );
					for ( const fp of MARKED ) circle( ctx, chart.x( fp ), chart.y( microphone( fp, MMS, KMS, RMS ) ), 4, P.paper, P.c1, 1.6 );
					const xc = chart.x( freq );
					line( ctx, xc, chart.top, xc, chart.top + chart.h, faded( P.ink, 0.4 ), 1 );
					circle( ctx, xc, chart.y( mv ), 4.5, P.c1, P.paper, 1.4 );
					write( ctx, 'this speaker', chart.x( 120 ), chart.y( Chart.at( sens, 120 ) ) - size * 0.9, P.c1, labelSize( 13 ), 'left' );
					write( ctx, 'light diaphragm', chart.x( 3500 ), chart.y( Chart.at( light, 3500 ) ) - size * 1.1, P.c4, labelSize( 13 ), 'right' );

				}
			} );
			fig.slider( freqEl, 'f', { label: 'Pitch', map: logMap( f0, f1 ), unmap: logUnmap( f0, f1 ), format: hertz, color: P.c1 } );
			return fig;

		}
	}
];

export { drive, microphone, directivity, KBOX, FC, QTC };
