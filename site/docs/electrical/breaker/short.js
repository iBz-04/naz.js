// A short circuit: the coil that snaps the breaker open, the arc that forms between the parting contacts and the stack of
// plates that splits and quenches it, what the breaker lets through against what the cable can take, and the residual
// current device that notices a leak to earth far too small for the breaker.
//
// The parts are built here to the sizes of the breaker's fact sheet, in millimetres, with x along the 90 mm length from
// the terminal on the coil's side, y up from the face that sits on the rail and z across the 17.5 mm width from its middle.
// Sizes the maker does not publish (the plunger, its gap and spring, the latch, the contact arm, the plate thickness and
// depth, the runners' width and the residual current device's core) are drawn in the proportions of the maker's cutaway and
// marked as assumed where they are named.
import { Group, Vector3 } from 'naz.js';
import { Figure, Projection, Section, circle, forceArrow, hash, labelSize, line, numeral, palette, parts, sculpt, smoothstep, tone, turnArrow3, withAlpha, write, reading } from 'naz.js/explain';
import { Circuit, Currents, traceFieldLine } from 'naz.js/explain/sim';
import { stage, part, STEEL, DARK } from '../../common.js';
import { keeper, shape } from '../../computers/microcontrollers/shared.js';
import { areas, narrow, panes, wide } from '../../computers/panes.js';

const TAU = Math.PI * 2, DEG = Math.PI / 180, NO_DASH = [], LEAK_DASH = [ 4, 4 ];

// --- the breaker's numbers ---------------------------------------------------------------------------------------------------

/** Rated current, A, and the resistance of the breaker from terminal to terminal, Ω (both exact). */
const IN = 16, RI = 0.0076;
/** The mains: 230 V rms at 50 Hz (exact). */
const VPK = 230 * Math.SQRT2, OMEGA = TAU * 50;

/** The trip coil: 7 turns (measured), x 30 to 45 mm, 11 mm across, axis 39 mm above the rail face (measured); strip section assumed. */
const COIL_AXIS = 39, COIL = { x0: 30, x1: 45, axis: COIL_AXIS, outer: 5.5, turns: 7, width: 1.6, thick: 1.0 };
/**
 * The plunger and its fixed core, assumed except that the plunger shows from x 24 mm (measured): a steel plunger 6 mm across,
 * a gap of 3.4 mm to the core at rest, a stroke of 3 mm and a mass of 3 g (steel of that size, derived from the assumed size).
 */
const PLUNGER = { r: 3.0, x0: 24, x1: 36.6, gap: 3.4e-3, stroke: 3.0e-3, mass: 3.0e-3, core: 40, coreEnd: 45.4 };
/** Where the striker pin's tip is at rest, and the latch and the contact arm it meets (assumed, in the rendering's proportions). */
const PIN_TIP = 50.6, LATCH = { x0: 51.0, x1: 51.7, pivot: [ 51.35, 47.5 ], length: 10.3, gap: 0.4 };
/** The contacts meet at about x 52 mm, 28 mm up (measured). */
const CONTACT = { x: 52.6, y: 28 };
/** The left edge of the contact arm, from its pivot boss down to its foot, in the arm's own frame about its pivot. */
const ARM_LEFT = [[ - 1.93, - 0.52 ], [ CONTACT.x - 55.5 - 0.1, CONTACT.y - 49.5 + 1.6 ]];
const ARM = { pivot: [ 55.5, 49.5 ], lever: 49.5 - COIL_AXIS, length: Math.hypot( CONTACT.x - 55.5, CONTACT.y - 49.5 ), open: 14 * DEG, reach: 0 };
// how far the latch's foot must swing before it meets the arm, at the height of the pin
ARM.reach = 55.5 + ARM_LEFT[ 0 ][ 0 ] + ( ARM_LEFT[ 1 ][ 0 ] - ARM_LEFT[ 0 ][ 0 ] ) * ( 49.5 - COIL_AXIS + ARM_LEFT[ 0 ][ 1 ] ) / ( ARM_LEFT[ 0 ][ 1 ] - ARM_LEFT[ 1 ][ 1 ] ) - LATCH.x1;
/** The arc chute: 13 steel plates from x 25 to 48 mm, a stack 25 mm tall from 5 mm up at a pitch of 1.9 mm (measured); thickness and depth assumed. */
const CHUTE = { x0: 25, x1: 48, y0: 5, plates: 13, pitch: 1.9, thick: 1.0, depth: 12 };
/** The runner above the stack and the one below it (measured in shape only). */
const UPPER = 31.6, LOWER = 3.6;

/** Pull of the coil on the plunger, F = C (N I)² / g², for the assumed 6 mm plunger. */
const PULL = 1.25663706e-6 * Math.PI * PLUNGER.r * PLUNGER.r * 1e-6 / 2;
/** The spring's preload, set so that the plunger lifts at 4 In, inside the 3 to 5 In band of a B breaker, and its rate (both assumed). */
const PRELOAD = PULL * ( COIL.turns * 4 * IN ) ** 2 / PLUNGER.gap ** 2, RATE = PRELOAD / 3e-3;

/** The plunger's travel at which the pin reaches the latch and, through it, the contact arm, m. */
const HIT = ( LATCH.gap + ARM.reach ) * 1e-3;

/** Speed of the contact tip once the mechanism throws it open, m/s (assumed). */
const OPEN_SPEED = 3;

/**
 * The arc, all assumed or fitted: 15 V for each pair of electrode drops (the middle of the 10 to 20 V of the sheet), 0.6 V per
 * millimetre of free column, an arc that runs 8 mm along the runners at 5 m/s at 1 kA (faster as the square root of the current)
 * and enters the stack over 1.5 mm, and 330 V of column voltage once it is cut into 14 arcs; the speed and the column voltage are
 * fitted so that the peak and I²t let through at 1, 3, 5 and 6 kA come within 4 % of the maker's curves.
 */
const ARC = { pair: 15, free: 0.6, run: 8, speed: 5, depth: 1.5, column: 330, leave: 1.5 };
/** The fault's power factor and the angle of the supply voltage when it starts (assumed; the angle puts the supply's crest near the current's). */
const POWER_FACTOR = 0.7, CLOSING = 50.4 * DEG;

/** The maker's let-through peak current of the B16 against the prospective current, kA (measured from the printed curve). */
const PEAK_CURVE = [[ 1, 1.2 ], [ 3, 2.75 ], [ 5, 3.75 ], [ 6, 4.2 ]];
/** The maker's let-through I²t of the B10, B13 and B16, A²s, against the prospective current, kA (measured from the printed curve). */
const ENERGY_CURVE = [[ 0.2, 395 ], [ 0.5, 1200 ], [ 1, 2840 ], [ 1.5, 4680 ], [ 2, 6630 ], [ 3, 10400 ], [ 4, 14400 ], [ 5, 18500 ], [ 6, 22300 ]];
/** k for PVC-insulated copper, A s^0.5 / mm² (exact). */
const K_COPPER = 115;

const COPPER = '#C98551', ENAMEL = '#94503F', PLATE = '#9FA4AA', SILVER = '#E2E1DC', SPACER = '#E6E1D3', GUIDE = '#ECE9E1', CORE_GREY = '#7E8288';

/**
 * Reads a curve given as [ x, y ] points, joining them straight on logarithmic axes and holding the end values outside them.
 *
 * @param {Array<Array<number>>} curve
 * @param {number} x
 * @return {number}
 */
function onCurve( curve, x ) {

	if ( x <= curve[ 0 ][ 0 ] ) return curve[ 0 ][ 1 ] * x / curve[ 0 ][ 0 ];
	for ( let i = 1; i < curve.length; i ++ ) {

		if ( x <= curve[ i ][ 0 ] ) {

			const [ x0, y0 ] = curve[ i - 1 ], [ x1, y1 ] = curve[ i ], t = Math.log( x / x0 ) / Math.log( x1 / x0 );
			return y0 * Math.pow( y1 / y0, t );

		}

	}

	return curve[ curve.length - 1 ][ 1 ];

}

/** A number with thin spaces between its thousands, as text. */
function thousands( v ) {

	return Math.round( v ).toString().replace( /\B(?=(\d{3})+(?!\d))/g, ',' );

}

/**
 * Writes a reading in the top-left corner of an area, one row under another.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} row
 * @param {string} text
 * @param {string} color
 * @param {number} [alpha=1]
 */
function note( ctx, x, y, row, text, color, alpha = 1 ) {

	const size = labelSize( 15 );
	write( ctx, text, x + 12, y + 18 + row * size * 1.45, color, size, 'left', alpha );

}

// --- geometry ---------------------------------------------------------------------------------------------------------------

/**
 * Points round a rectangle with rounded corners, counter-clockwise, as [ a, b ].
 *
 * @param {number} ha - Half its size along a.
 * @param {number} hb - Half its size along b.
 * @param {number} r - Corner radius.
 * @param {number} [steps=3] - Points on each corner.
 * @return {Array<Array<number>>}
 */
function roundedSection( ha, hb, r, steps = 3 ) {

	const out = [];
	for ( const [ ca, cb, from ] of [[ ha - r, hb - r, 0 ], [ - ha + r, hb - r, 0.5 * Math.PI ], [ - ha + r, - hb + r, Math.PI ], [ ha - r, - hb + r, 1.5 * Math.PI ]] ) {

		for ( let k = 0; k <= steps; k ++ ) {

			const a = from + k / steps * Math.PI / 2;
			out.push( [ ca + r * Math.cos( a ), cb + r * Math.sin( a ) ] );

		}

	}

	return out;

}

/**
 * A solid of a given section carried along a list of frames, closed flat at both ends.
 *
 * @param {Array<{p: Array<number>, n1: Array<number>, n2: Array<number>}>} frames - n1 × n2 points along the path.
 * @param {Array<Array<number>>} section - [ a, b ] along n1 and n2, counter-clockwise.
 * @param {number} [crease=50]
 * @return {BufferGeometry}
 */
function skin( frames, section, crease = 50 ) {

	const rings = frames.map( ( f ) => section.map( ( [ a, b ] ) => sculpt.add( sculpt.add( f.p, f.n1, a ), f.n2, b ) ) );
	return sculpt.loft( rings, { crease } );

}

/**
 * A flat strip of copper bent along a path that lies in the plane z = 0, its width across z.
 *
 * @param {Array<Array<number>>} pts - Corners of the path; they are rounded with the bend radius.
 * @param {number} width - Across z, mm.
 * @param {number} thick - In the plane of the path, mm.
 * @param {number} [bend=1.2]
 * @return {BufferGeometry}
 */
function strip( pts, width, thick, bend = 1.2 ) {

	const path = sculpt.filletPath( pts, bend, 0.25 ), frames = sculpt.pathFrames( path, [ 0, 0, 1 ] );
	return skin( frames, roundedSection( width / 2, thick / 2, Math.min( 0.25, thick / 2.2 ) ) );

}

/**
 * The trip coil: a strip of copper wound flat in a helix of seven turns about the x axis, both ends at its underside.
 *
 * @return {BufferGeometry}
 */
function coilGeometry() {

	const { x0, x1, axis, outer, turns, width, thick } = COIL, r = outer - thick / 2, xs = x0 + width / 2, xe = x1 - width / 2, n = turns * 64, frames = [];
	const pitch = ( xe - xs ) / turns;
	for ( let i = 0; i <= n; i ++ ) {

		const a = i / n * turns * TAU, x = xs + ( xe - xs ) * i / n, c = Math.cos( a ), s = Math.sin( a );
		const radial = [ 0, - c, s ], t = sculpt.unit( [ pitch / TAU, r * s, r * c ] );
		frames.push( { p: [ x, axis - r * c, r * s ], n1: radial, n2: sculpt.unit( sculpt.cross( t, radial ) ) } );

	}

	return skin( frames, roundedSection( thick / 2, width / 2, 0.3 ), 60 );

}

/**
 * A round part along the x axis, from a profile of [ radius, x ] pairs listed up its outside and back down its bore.
 *
 * @param {Array<Array<number>>} profile
 * @param {number} axis - Height of the axis, mm.
 * @return {BufferGeometry}
 */
function turned( profile, axis ) {

	const g = parts.revolve( profile.map( ( [ r, x ] ) => [ r, - x ] ), 48 );
	g.rotateZ( Math.PI / 2 );
	g.translate( 0, axis, 0 );
	return g;

}

/**
 * The moving parts of the magnetic trip and the contacts, posed by the plunger's travel and the contact arm's angle.
 *
 * @param {boolean} [withChute=false] - Add the plates and runners of the arc chute.
 * @return {{root: Group, cut: Array<Mesh>, pose: function(number, number): void}}
 */
function tripModel( withChute = false ) {

	const root = new Group(), cut = [], axis = COIL.axis;
	const coil = part( coilGeometry(), ENAMEL, { threshold: 70 } );
	// the guide tube the plunger slides in, an insulating sleeve inside the coil (assumed)
	const guide = part( turned( [[ 3.15, 28.5 ], [ 3.85, 28.5 ], [ 3.85, 46.2 ], [ 3.15, 46.2 ]], axis ), GUIDE );
	// the fixed core at the coil's far end with a flange and a bore for the pin (assumed)
	const core = part( turned( [[ 0.8, PLUNGER.core ], [ 3.0, PLUNGER.core ], [ 3.0, 45.6 ], [ 3.9, 45.6 ], [ 3.9, 46.4 ], [ 0.8, 46.4 ]], axis ), STEEL );
	// the plunger with a chamfered end, and the striker pin through the core
	const moving = new Group();
	const plunger = part( turned( [[ 0.01, PLUNGER.x0 ], [ 2.6, PLUNGER.x0 ], [ 3.0, PLUNGER.x0 + 0.4 ], [ 3.0, PLUNGER.x1 - 0.3 ], [ 2.7, PLUNGER.x1 ], [ 0.01, PLUNGER.x1 ]], axis ), STEEL );
	const pin = part( turned( [[ 0.01, PLUNGER.x1 - 0.5 ], [ 0.65, PLUNGER.x1 - 0.5 ], [ 0.65, PIN_TIP - 0.4 ], [ 0.45, PIN_TIP - 0.1 ], [ 0.01, PIN_TIP ]], axis ), '#B9BDC3' );
	moving.add( plunger, pin );
	// the return spring between plunger and core, squeezed as the gap closes
	const springGeo = parts.springGeometry( { radius: 1.45, wire: 0.22, length: 3.4, turns: 4 } );
	springGeo.rotateZ( - Math.PI / 2 );
	const spring = part( springGeo, '#9FA6AE', { threshold: 80, width: 0.8 } );
	spring.position.set( PLUNGER.x1, axis, 0 );

	// the latch: a steel lever hanging from a pivot above the pin, its foot in front of the pin's tip
	const latch = new Group();
	latch.position.set( LATCH.pivot[ 0 ], LATCH.pivot[ 1 ], 0 );
	const lx = ( LATCH.x1 - LATCH.x0 ) / 2, top = parts.polygon( [
		[ - lx, - LATCH.length ], [ lx, - LATCH.length ], [ lx, - 1.2 ], [ 1.4, - 0.2 ], [ 1.4, 1.0 ], [ - 1.4, 1.0 ], [ - 1.4, - 0.2 ], [ - lx, - 1.2 ]
	] );
	top.holes.push( parts.circlePath( 0, 0, 0.45 ) );
	latch.add( part( parts.extrude( top, 3.2, { chamfer: 0.12 } ), '#B4B8BE' ) );

	// the moving contact: a copper arm swinging from a pivot above, with a silver pad at its foot
	const arm = new Group();
	arm.position.set( ARM.pivot[ 0 ], ARM.pivot[ 1 ], 0 );
	const tip = [ CONTACT.x - ARM.pivot[ 0 ], CONTACT.y - ARM.pivot[ 1 ] ], boss = [];
	for ( let k = 0; k <= 14; k ++ ) {

		const a = ( - 15 + 210 * k / 14 ) * DEG;
		boss.push( [ 2.0 * Math.cos( a ), 2.0 * Math.sin( a ) ] );

	}

	const armShape = parts.polygon( [ ...boss, ARM_LEFT[ 1 ], [ tip[ 0 ] - 0.1, tip[ 1 ] - 1.2 ], [ tip[ 0 ] + 2.3, tip[ 1 ] - 1.2 ], [ tip[ 0 ] + 2.3, tip[ 1 ] + 2.4 ]] );
	armShape.holes.push( parts.circlePath( 0, 0, 0.7 ) );
	const pad = parts.extrude( sculpt.roundedRectShape( tip[ 0 ] - 0.8, tip[ 1 ] - 1.1, tip[ 0 ] + 0.1, tip[ 1 ] + 1.5, 0.3 ), 3.0, { chamfer: 0.12 } );
	arm.add( part( parts.extrude( armShape, 2.4, { chamfer: 0.15 } ), COPPER ), part( pad, SILVER ) );

	// the coil's leads: one leaves towards the terminal, the other comes down to carry the fixed contact and runs on above the stack
	const lead = part( parts.assemble( [
		strip( [[ 44.2, 34.0, 0 ], [ 44.6, 32.2, 0 ], [ 50.6, 32.2, 0 ], [ 50.6, 25.4, 0 ]], 4.2, 1.0 ),
		strip( [[ 50.2, UPPER, 0 ], [ CHUTE.x0 + 0.4, UPPER, 0 ]], 5.0, 0.9 )
	] ), COPPER );
	const feed = part( strip( [[ 30.8, 34.0, 0 ], [ 30.4, 32.4, 0 ], [ 22, 32.4, 0 ]], 4.2, 1.0 ), COPPER );
	const fixed = part( parts.extrude( sculpt.roundedRectShape( 50.9, CONTACT.y - 1.3, CONTACT.x - 0.8, CONTACT.y + 1.5, 0.3 ), 3.0, { chamfer: 0.12 } ), SILVER );

	root.add( coil, guide, core, moving, spring, latch, arm, lead, feed, fixed );
	cut.push( coil, guide, core, plunger, pin );

	if ( withChute ) {

		// thirteen plates on a light insulating spacer strip at each face, and the runner under the stack
		const pieces = [];
		for ( let k = 0; k < CHUTE.plates; k ++ ) {

			const g = parts.extrude( sculpt.roundedRectShape( CHUTE.x0, - CHUTE.depth / 2, CHUTE.x1, CHUTE.depth / 2, 0.8 ), CHUTE.thick, { chamfer: 0.12 } );
			g.rotateX( - Math.PI / 2 );
			g.translate( 0, CHUTE.y0 + CHUTE.pitch * ( k + 0.5 ), 0 );
			pieces.push( g );

		}

		const plates = part( parts.assemble( pieces ), PLATE, { threshold: 50 } );
		const spacers = part( parts.assemble( [ - 1, 1 ].map( ( side ) => {

			const g = parts.extrude( sculpt.roundedRectShape( 34.5, CHUTE.y0 - 0.4, 38.5, CHUTE.y0 + CHUTE.plates * CHUTE.pitch + 0.4, 0.4 ), 0.8, { chamfer: 0.1 } );
			g.translate( 0, 0, side * ( CHUTE.depth / 2 + 0.4 ) );
			return g;

		} ) ), SPACER );
		const lower = part( strip( [[ 56.2, 26.2, 0 ], [ 49.6, LOWER, 0 ], [ CHUTE.x0 + 0.4, LOWER, 0 ]], 5.0, 0.9, 1.6 ), COPPER );
		root.add( plates, spacers, lower );
		cut.push( plates, spacers );

	}

	/**
	 * @param {number} p - The plunger's travel, mm.
	 * @param {number} opened - How far the mechanism has thrown the arm open, radians.
	 */
	function pose( p, opened ) {

		moving.position.x = p;
		spring.position.x = PLUNGER.x1 + p;
		spring.scale.x = ( PLUNGER.gap * 1e3 - p ) / ( PLUNGER.gap * 1e3 );
		const push = Math.max( 0, p - LATCH.gap );
		latch.rotation.z = push / LATCH.length;
		arm.rotation.z = Math.max( opened, Math.max( 0, push - ARM.reach ) / ARM.lever );

	}

	pose( 0, 0 );
	return { root, cut, pose, arm };

}

/** Slices the given parts at z = 0, keeping the half behind it, with hatching that suits each. */
function cutOpen( root, meshes ) {

	const section = new Section( root );
	meshes.forEach( ( m, i ) => section.add( m, { angle: i % 2 ? - 45 : 45, spacing: 0.7, outline: true } ) );
	return section;

}

// --- the coil's field ---------------------------------------------------------------------------------------------------------

/**
 * Traces the field lines of the trip coil, with a current of one ampere, in the plane of its axis, as millimetre points.
 *
 * @return {{points: Float32Array, starts: Int32Array, counts: Int32Array, lines: number}}
 */
function coilLines() {

	const field = new Currents( 1 ), mid = ( COIL.x0 + COIL.x1 ) / 2;
	field.solenoid( [ mid * 1e-3, COIL.axis * 1e-3, 0 ], [ 1, 0, 0 ], ( COIL.outer - COIL.thick / 2 ) * 1e-3, ( COIL.x1 - COIL.x0 - COIL.width ) * 1e-3, COIL.turns, 1 );
	const offsets = [ 0.7, - 0.7, 1.8, - 1.8, 2.9, - 2.9, 3.8, - 3.8 ], buffer = new Float32Array( 3 * 3000 ), back = new Float32Array( 3 * 3000 );
	const points = new Float32Array( 2 * 6000 * offsets.length ), starts = new Int32Array( offsets.length ), counts = new Int32Array( offsets.length );
	const bounds = [ 0.014, 0.016, - 0.01, 0.062, 0.062, 0.01 ];
	let used = 0;
	offsets.forEach( ( dy, k ) => {

		const o = { step: 2e-4, maxStep: 1e-3, tolerance: 2e-7, sink: 0, close: 3e-4, bounds };
		const n = traceFieldLine( field, mid * 1e-3, ( COIL.axis + dy ) * 1e-3, 0, buffer, o );
		let m = 0;
		if ( o.stopped !== 'closed' ) m = traceFieldLine( field, mid * 1e-3, ( COIL.axis + dy ) * 1e-3, 0, back, Object.assign( o, { direction: - 1 } ) );
		starts[ k ] = used;
		// the backward half reversed, then the forward half, so that the line runs along the field
		for ( let i = m - 1; i > 0; i -- ) {

			points[ used * 2 ] = back[ i * 3 ] * 1e3;
			points[ used * 2 + 1 ] = back[ i * 3 + 1 ] * 1e3;
			used ++;

		}

		for ( let i = 0; i < n; i ++ ) {

			points[ used * 2 ] = buffer[ i * 3 ] * 1e3;
			points[ used * 2 + 1 ] = buffer[ i * 3 + 1 ] * 1e3;
			used ++;

		}

		counts[ k ] = used - starts[ k ];

	} );

	return { points, starts, counts, lines: offsets.length };

}

/**
 * Draws field lines lying in the plane z = 0 of a model, with dashes that creep along them.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Projection} view
 * @param {{points: Float32Array, starts: Int32Array, counts: Int32Array, lines: number}} lines
 * @param {string|CanvasGradient} color
 * @param {number} alpha
 * @param {number} phase - How far the dashes have moved, px.
 * @param {Array<number>} dash
 */
function drawLines( ctx, view, lines, color, alpha, phase, dash ) {

	if ( alpha <= 0.01 ) return;
	const { points, starts, counts } = lines;
	ctx.save();
	ctx.globalAlpha = alpha;
	ctx.strokeStyle = color;
	ctx.lineWidth = 1.4;
	ctx.lineJoin = 'round';
	ctx.setLineDash( dash );
	ctx.lineDashOffset = - phase;
	for ( let k = 0; k < lines.lines; k ++ ) {

		ctx.beginPath();
		for ( let i = 0; i < counts[ k ]; i ++ ) {

			const o = ( starts[ k ] + i ) * 2, x = view.x( points[ o ], points[ o + 1 ], 0 ), y = view.y( points[ o ], points[ o + 1 ], 0 );
			i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

		}

		ctx.stroke();

	}

	ctx.restore();

}

// --- charts -------------------------------------------------------------------------------------------------------------------

/** Axes of a chart, linear or logarithmic on either side, fitted into an area of a figure. */
class Chart {

	/**
	 * @param {Object} o
	 * @param {Array<number>} o.x - Least and greatest value across.
	 * @param {Array<number>} o.y
	 * @param {boolean} [o.logY=false]
	 * @param {Array<number>} [o.xs] - Values marked across.
	 * @param {Array<number>} [o.ys]
	 * @param {function(number):string} [o.xText]
	 * @param {function(number):string} [o.yText]
	 * @param {string} [o.across]
	 * @param {string} [o.up]
	 */
	constructor( { x, y, logY = false, xs = [], ys = [], xText = String, yText = String, across = '', up = '' } ) {

		Object.assign( this, { x, y, logY, xs, ys, across, up } );
		this.xMarks = xs.map( xText );
		this.yMarks = ys.map( yText );
		this.box = { x: 0, y: 0, w: 0, h: 0 };

	}

	/** Changes the values marked up the side. */
	levels( ys, yText = String ) {

		this.ys = ys;
		this.yMarks = ys.map( yText );

	}

	px( v ) {

		return this.box.x + this.box.w * ( v - this.x[ 0 ] ) / ( this.x[ 1 ] - this.x[ 0 ] );

	}

	py( v ) {

		const [ a, b ] = this.y, t = this.logY ? Math.log( Math.max( v, a * 1e-3 ) / a ) / Math.log( b / a ) : ( v - a ) / ( b - a );
		return this.box.y + this.box.h * ( 1 - t );

	}

	/**
	 * Draws the axes into an area.
	 *
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {{x: number, y: number, w: number, h: number}} area
	 * @param {Object} [o]
	 * @param {number} [o.top=0] - Room left above, px.
	 * @param {boolean} [o.bottomText=true] - Write the values and name across.
	 * @param {number} [o.gutter=0] - The least room for the values up the side, px, so that charts stacked one over another line up.
	 */
	frame( ctx, area, { top = 0, bottomText = true, gutter = 0 } = {} ) {

		const P = palette(), size = labelSize( 13 ), b = this.box;
		ctx.font = `400 ${ size }px "IBM Plex Sans", "Helvetica Neue", Arial, sans-serif`;
		let left = gutter;
		for ( const m of this.yMarks ) left = Math.max( left, ctx.measureText( m ).width );
		b.x = area.x + left + size * 1.2;
		b.y = area.y + top + size * 1.9;
		b.w = area.w - ( b.x - area.x ) - size * 1.2;
		b.h = area.h - top - size * 1.9 - ( bottomText ? size * 3.3 : size * 0.8 );
		line( ctx, b.x, b.y + b.h, b.x + b.w, b.y + b.h, withAlpha( P.ink, 0.4 ), 1.2 );
		line( ctx, b.x, b.y, b.x, b.y + b.h, withAlpha( P.ink, 0.4 ), 1.2 );
		for ( let i = 0; i < this.ys.length; i ++ ) {

			const y = this.py( this.ys[ i ] );
			line( ctx, b.x, y, b.x + b.w, y, withAlpha( P.ink, 0.08 ), 1 );
			write( ctx, this.yMarks[ i ], b.x - size * 0.45, y, P.muted, size, 'right' );

		}

		if ( bottomText ) {

			for ( let i = 0; i < this.xs.length; i ++ ) write( ctx, this.xMarks[ i ], this.px( this.xs[ i ] ), b.y + b.h + size * 0.95, P.muted, size );
			if ( this.across ) write( ctx, this.across, b.x + b.w / 2, b.y + b.h + size * 2.35, P.text, size );

		}

		if ( this.up ) write( ctx, this.up, area.x + 4, b.y - size * 1.0, P.text, size, 'left' );

	}

	/**
	 * Draws a curve through values stored in turn, x and y, kept inside the axes.
	 *
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {function(number):number} fn - y of x.
	 * @param {string} color
	 * @param {Object} [o]
	 */
	curve( ctx, fn, color, { width = 2.2, dash = null, from = this.x[ 0 ], to = this.x[ 1 ], steps = 120, alpha = 1 } = {} ) {

		this._clip( ctx );
		ctx.beginPath();
		for ( let i = 0; i <= steps; i ++ ) {

			const v = from + ( to - from ) * i / steps, x = this.px( v ), y = this.py( fn( v ) );
			i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

		}

		this._stroke( ctx, color, width, dash, alpha );

	}

	/**
	 * Draws a trace of samples, x and y stored in turn.
	 *
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {Float32Array} data
	 * @param {number} stride - Numbers kept for each sample.
	 * @param {number} column - Which of them is y; the first is x.
	 * @param {number} count
	 * @param {string} color
	 * @param {number} [scale=1] - Multiplies y.
	 * @param {number} [width=2.2]
	 */
	trace( ctx, data, stride, column, count, color, scale = 1, width = 2.2 ) {

		if ( count < 2 ) return;
		this._clip( ctx );
		ctx.beginPath();
		for ( let i = 0; i < count; i ++ ) {

			const x = this.px( data[ i * stride ] ), y = this.py( data[ i * stride + column ] * scale );
			i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

		}

		this._stroke( ctx, color, width, null, 1 );

	}

	_clip( ctx ) {

		ctx.save();
		ctx.beginPath();
		ctx.rect( this.box.x - 1, this.box.y - 4, this.box.w + 5, this.box.h + 6 );
		ctx.clip();

	}

	_stroke( ctx, color, width, dash, alpha ) {

		ctx.lineWidth = width;
		ctx.strokeStyle = color;
		ctx.lineJoin = 'round';
		ctx.globalAlpha *= alpha;
		if ( dash ) ctx.setLineDash( dash );
		ctx.stroke();
		ctx.restore();

	}

}

// --- the plunger's motion ----------------------------------------------------------------------------------------------------

/**
 * Moves the plunger on for a step under the coil's pull and its spring, and returns whether it is moving.
 *
 * @param {{p: number, v: number}} s - Travel, m, and speed, m/s.
 * @param {number} current - Through the coil, A.
 * @param {number} h - s.
 */
function plungerStep( s, current, h ) {

	const g = PLUNGER.gap - s.p, pull = PULL * ( COIL.turns * current ) ** 2 / ( g * g ), push = PRELOAD + RATE * s.p;
	if ( s.p <= 0 && pull <= push ) {

		s.p = 0;
		s.v = 0;
		return;

	}

	s.v += ( pull - push ) / PLUNGER.mass * h;
	s.p += s.v * h;
	if ( s.p >= PLUNGER.stroke ) {

		s.p = PLUNGER.stroke;
		s.v = Math.min( 0, s.v );

	}

	if ( s.p <= 0 ) {

		s.p = 0;
		s.v = Math.max( 0, s.v );

	}

}

// --- figures ------------------------------------------------------------------------------------------------------------------

export const figures = [
	{
		id: 'short-coil',
		title: 'The magnetic trip',
		text: 'The current that heats the bimetal also runs through a <span class="naz-c1">coil</span> of seven flat copper turns, whose <span class="naz-c3">field</span> pulls the steel plunger in with a <span class="naz-c5">force</span> that grows with the square of the current, while a spring holds it back until the current passes a threshold that a B breaker must put between three and five times its rated 16 amperes, set here at four times by a spring and plunger whose sizes are assumed, and past it the plunger snaps in, shown two hundred times slower, and its pin knocks the latch and the moving contact so that the contacts fly apart and stay open.',
		controls: [ 'slider' ],
		build( container, currentEl ) {

			const P = palette(), s = stage( { euler: [ 0.12, - 0.42, 0 ] } ), model = tripModel( false ), centre = new Vector3( 40.5, 39.5, 0 );
			s.root.add( model.root );
			const keep = keeper( model.root, centre ), section = cutOpen( s.root, model.cut );
			const lines = coilLines(), view = new Projection(), dash = [ 7, 6 ], sub = { width: 0, height: 0 };
			// the lines fade out away from the coil, where the tracing stops
			const fade = { x: NaN, y: NaN, r: NaN, gradient: null }, solid = withAlpha( P.c3, 1 ), clear = withAlpha( P.c3, 0 );
			const pull = tone( P.c5 ), hold = tone( P.muted );
			const sim = { p: 0, v: 0, opened: 0, open: false, still: 0, phase: 0 };
			const currentText = reading( 'current  {0} A, {1} × In', 0, 1 ), turnsText = reading( 'ampere-turns  {0}', 0 ), forceText = reading( 'pull  {0} N, spring  {1} N', 2, 2 );
			const close = ( f ) => {

				sim.p = sim.v = sim.opened = 0;
				sim.open = false;
				sim.still = 0;
				if ( f ) f.wake();

			};

			const fig = new Figure( container, {
				aspect: shape( 1.45 ),
				control: s.control,
				simulated: true,
				resettable: true,
				fixedStep: 1 / 240,
				settled: () => sim.still > 0.6,
				reset: () => close(),
				onParam: ( f ) => close( f ),
				label: 'The trip coil cut open with its plunger, pin, latch and moving contact, the field lines of the coil and a scale of current with the band in which a B breaker must trip',
				params: { current: 40 },
				step( f, h ) {

					// slowed two hundred times; the current stops once the contacts are open
					const dt = h / 200 / 4, I = sim.opened >= ARM.open ? 0 : f.params.current;
					const before = sim.p + sim.opened;
					for ( let k = 0; k < 4; k ++ ) {

						plungerStep( sim, I, dt );
						if ( sim.p * 1e3 >= LATCH.gap + 0.3 ) sim.open = true; // the latch has let go: the mechanism throws the contacts open
						if ( sim.open ) sim.opened = Math.min( ARM.open, sim.opened + OPEN_SPEED / ( ARM.length * 1e-3 ) * dt );

					}

					sim.phase += h * 26 * Math.min( 1, I / 80 );
					sim.still = Math.abs( sim.p + sim.opened - before ) < 1e-9 && ( I === 0 || I < 4 * IN ) ? sim.still + h : 0;

				},
				draw( f, ctx ) {

					const I = sim.opened >= ARM.open ? 0 : f.params.current, NI = COIL.turns * I, strip = narrow() ? 64 : 70;
					model.pose( sim.p * 1e3, sim.opened );
					sub.width = f.width;
					sub.height = f.height - strip;
					s.frame( sub, keep( sub, 20 ), centre );
					section.update();
					f.renderScene( s.scene, s.camera, 0, 0, sub.width, sub.height );
					view.set( sub, s.root, s.camera );

					// the coil's field, fainter for a smaller current, its dashes creeping along the field, kept above the scale
					ctx.save();
					ctx.beginPath();
					ctx.rect( 0, 0, sub.width, sub.height );
					ctx.clip();
					const cx = view.x( 37.5, COIL.axis, 0 ), cy = view.y( 37.5, COIL.axis, 0 ), cr = view.scale * 22;
					if ( fade.gradient === null || Math.abs( cx - fade.x ) + Math.abs( cy - fade.y ) + Math.abs( cr - fade.r ) > 0.5 ) {

						Object.assign( fade, { x: cx, y: cy, r: cr, gradient: ctx.createRadialGradient( cx, cy, cr * 0.5, cx, cy, cr ) } );
						fade.gradient.addColorStop( 0, solid );
						fade.gradient.addColorStop( 1, clear );

					}

					drawLines( ctx, view, lines, fade.gradient, 0.85 * smoothstep( 0, 420, NI ), sim.phase, dash );

					// the pull on the plunger and the spring's push, drawn at its back end
					const g = PLUNGER.gap - sim.p, F = PULL * NI * NI / ( g * g ), S = PRELOAD + RATE * sim.p, k = 60 / ( PRELOAD * 2 );
					const bx = view.x( PLUNGER.x0 + sim.p * 1e3, COIL.axis, 0 ), by = view.y( PLUNGER.x0 + sim.p * 1e3, COIL.axis, 0 );
					const ux = view.x( 1, COIL.axis, 0 ) - view.x( 0, COIL.axis, 0 ), uy = view.y( 1, COIL.axis, 0 ) - view.y( 0, COIL.axis, 0 ), ul = Math.hypot( ux, uy ) || 1;
					const lf = Math.min( 90, F * k ), ls = Math.min( 90, S * k );
					forceArrow( ctx, bx - ux / ul * ( 10 + lf ), by - uy / ul * ( 10 + lf ) - 7, bx - ux / ul * 10, by - uy / ul * 10 - 7, pull, 0.8 );
					forceArrow( ctx, bx - ux / ul * 10, by - uy / ul * 10 + 7, bx - ux / ul * ( 10 + ls ), by - uy / ul * ( 10 + ls ) + 7, hold, 0.8 );
					const small = labelSize( 13 );
					write( ctx, 'pull', Math.max( 20, bx - ux / ul * ( 10 + lf / 2 ) ), by - uy / ul * ( 10 + lf / 2 ) - 7 - small * 0.9, P.c5, small, 'center', smoothstep( 2, 8, lf ) );
					write( ctx, 'spring', Math.max( 26, bx - ux / ul * ( 10 + ls / 2 ) ), by - uy / ul * ( 10 + ls / 2 ) + 7 + small * 0.9, P.muted, small );
					ctx.restore();

					const size = labelSize( 15 );
					note( ctx, 0, 0, 0, currentText( I, I / IN ), P.c1 );
					note( ctx, 0, 0, 1, turnsText( NI ), P.c1 );
					note( ctx, 0, 0, 2, forceText( F, S ), P.c5 );
					const state = sim.open ? ( sim.opened >= ARM.open - 1e-3 ? 'tripped: the contacts are open' : 'tripping' ) : ( F > S ? 'tripping' : 'holding' );
					write( ctx, state, f.width - 12, 18, sim.open ? P.c5 : P.muted, size, 'right' );

					// the scale of current, with the band of a B breaker and this model's threshold
					const x0 = 22, x1 = f.width - 66, y = f.height - strip + 24, px = ( A ) => x0 + ( x1 - x0 ) * A / 160;
					ctx.fillStyle = withAlpha( P.c5, 0.12 );
					ctx.fillRect( px( 3 * IN ), y - 7, px( 5 * IN ) - px( 3 * IN ), 14 );
					line( ctx, x0, y, x1, y, withAlpha( P.ink, 0.45 ), 1.2 );
					for ( const A of [ 0, 3 * IN, 5 * IN, 160 ] ) {

						line( ctx, px( A ), y - 5, px( A ), y + 5, withAlpha( P.ink, 0.45 ), 1 );
						write( ctx, A === 0 ? '0' : `${ A } A`, px( A ), y + 15, P.muted, small, A === 0 ? 'left' : A === 160 ? 'right' : 'center' );

					}

					write( ctx, 'must hold', ( px( 0 ) + px( 3 * IN ) ) / 2, y - 14, P.muted, small );
					write( ctx, 'may trip', ( px( 3 * IN ) + px( 5 * IN ) ) / 2, y - 14, P.c5, small );
					write( ctx, 'must trip', ( px( 5 * IN ) + px( 160 ) ) / 2, y - 14, P.muted, small );
					line( ctx, px( 4 * IN ), y - 8, px( 4 * IN ), y + 8, P.c5, 2 );
					const at = px( Math.min( 160, f.params.current ) );
					circle( ctx, at, y, 5.5, P.c1, P.paper, 1.5 );

				}
			} );
			fig.slider( currentEl, 'current', { label: 'Current through the coil', map: ( v ) => 160 * v, unmap: ( A ) => A / 160, color: P.c1, format: ( v ) => `${ Math.round( 160 * v ) } amperes` } );
			return fig;

		}
	},
	{
		id: 'short-break',
		title: 'The break, a thousand times slower',
		text: 'In a short circuit the <span class="naz-c1">current</span> climbs towards thousands of amperes, the plunger strikes within about a millisecond and the contacts part, but an <span class="naz-c3">arc</span> of glowing gas keeps the current flowing until its own field drives it along the runners into the stack of thirteen steel plates, which cut it into fourteen short arcs whose voltages add up to more than the <span class="naz-c2">supply</span> can push against, so the current is forced to zero within a few milliseconds instead of waiting for its natural zero near ten, where the timing and voltages of the arc are assumed and fitted so that the peak and the I²t let through match the maker\'s curves.',
		controls: [ 'slider' ],
		build( container, currentEl ) {

			const P = palette(), s = stage( { euler: [ 0.1, - 0.38, 0 ] } ), model = tripModel( true ), centre = new Vector3( 40.5, 27.5, 0 );
			s.root.add( model.root );
			const keep = keeper( model.root, centre ), section = cutOpen( s.root, model.cut );

			// the fault: the supply behind the resistance and inductance of the line, the breaker's own resistance, and the arc as a
			// voltage that opposes the current, in series with a switch that opens once the current has come to zero
			const circuit = new Circuit( { nodes: 8, elements: 8 } ), a = circuit.node(), b = circuit.node(), c = circuit.node(), d = circuit.node();
			const arc = { volts: 0, sign: 1 };
			circuit.voltageSource( a, 0, ( t ) => VPK * Math.sin( OMEGA * t + CLOSING ) );
			const eR = circuit.resistor( a, b, 0.05 ), eL = circuit.inductor( b, c, 1e-4 ), eS = circuit.switch( c, d, true );
			circuit.voltageSource( d, 0, () => arc.volts * arc.sign );

			const MAX = 2600, data = new Float32Array( MAX * 4 ); // time ms, current kA, supply V, breaker V
			const sim = { count: 0, p: 0, v: 0, part: - 1, opened: 0, run: 0, into: 0, zero: - 1, peak: 0, energy: 0, fault: { R: 0, L: 0, tau: 0, pk: 0, phi: 0 } };
			const plunger = { p: 0, v: 0 };

			function start( f ) {

				const Ip = f ? f.params.prospective : 6000, Z = 230 / Ip, R = Z * POWER_FACTOR, X = Z * Math.sqrt( 1 - POWER_FACTOR * POWER_FACTOR );
				circuit.setValue( eR, R + RI );
				circuit.setValue( eL, X / OMEGA );
				circuit.setSwitch( eS, true );
				circuit.reset();
				Object.assign( sim, { count: 0, part: - 1, opened: 0, run: 0, into: 0, zero: - 1, peak: 0, energy: 0 } );
				Object.assign( sim.fault, { R, L: X / OMEGA, tau: X / OMEGA / R, pk: Math.SQRT2 * Ip, phi: Math.atan2( X, R ) } );
				plunger.p = plunger.v = 0;
				arc.volts = 0;
				if ( f ) f.wake();

			}

			/** The current the fault would drive with the breaker replaced by a link, A. */
			const prospective = ( t ) => sim.fault.pk * ( Math.sin( OMEGA * t + CLOSING - sim.fault.phi ) - Math.sin( CLOSING - sim.fault.phi ) * Math.exp( - t / sim.fault.tau ) );

			/** One step of the circuit, the plunger, the contacts and the arc. */
			function advance( h ) {

				circuit.step( h );
				const t = circuit.time, i = circuit.current[ eL ];
				if ( sim.zero < 0 ) {

					sim.energy += i * i * h;
					sim.peak = Math.max( sim.peak, Math.abs( i ) );
					plungerStep( plunger, i, h );
					if ( sim.part < 0 && plunger.p >= HIT ) sim.part = t;
					if ( sim.part >= 0 ) {

						sim.opened = Math.min( ARM.open, OPEN_SPEED / ( ARM.length * 1e-3 ) * ( t - sim.part ) );
						const gap = sim.opened * ARM.length;
						if ( gap > ARC.leave ) sim.run += ARC.speed * Math.sqrt( Math.abs( i ) / 1000 ) * h * 1e3;
						sim.into = Math.min( 1, Math.max( 0, ( sim.run - ARC.run ) / ARC.depth ) );
						const n = 1 + Math.round( 13 * sim.into ), length = gap + ( 27 - gap ) * Math.min( 1, sim.run / ARC.run );
						arc.volts = n * ARC.pair + ( 1 - sim.into ) * ARC.free * length + sim.into * ARC.column;
						arc.sign = i >= 0 ? 1 : - 1;
						if ( i <= 0 ) {

							// the current has come to zero and the arc goes out; the plates hold off the supply from now on
							sim.zero = t;
							circuit.setSwitch( eS, false );
							arc.volts = 0;

						}

					}

				} else plungerStep( plunger, 0, h );

			}

			const view = new Projection(), out = areas(), sub = { width: 0, height: 0 };
			const amps = new Chart( { x: [ 0, 10 ], y: [ - 1, 9 ], xs: [ 0, 2, 4, 6, 8 ], ys: [ 0, 4, 8 ], up: 'current, kA' } );
			const volts = new Chart( { x: [ 0, 10 ], y: [ - 400, 600 ], xs: [ 0, 2, 4, 6, 8 ], ys: [ - 300, 0, 300, 600 ], yText: ( v ) => numeral( v ), up: 'voltage, V', across: 'time from the fault, ms' } );
			const graphA = { x: 0, y: 0, w: 0, h: 0 }, graphV = { x: 0, y: 0, w: 0, h: 0 };
			const peakText = reading( 'peak  {0} kA,  maker  {1} kA', 2, 2 ), arcsText = reading( '{0} arcs in series', 0 );
			const dashed = [ 5, 5 ];
			let energyShown = - 1, energyText = '';
			const steps = [
				[ ( ) => sim.part < 0, 'the current climbs and the plunger strikes' ],
				[ ( ) => sim.part >= 0 && sim.into <= 0 && sim.zero < 0, 'the contacts part and an arc runs along the runners' ],
				[ ( ) => sim.into > 0 && sim.zero < 0, 'the plates cut the arc into fourteen' ],
				[ ( ) => sim.zero >= 0, 'the current is forced to zero' ]
			];
			const fades = new Float32Array( steps.length );

			const fig = new Figure( container, {
				aspect: wide( 1.75, 0.62 ),
				control: s.control,
				simulated: true,
				resettable: true,
				fixedStep: 1 / 240,
				settled: () => circuit.time >= 10e-3,
				reset: ( f ) => start( f ),
				onParam: ( f ) => start( f ),
				label: 'The trip coil, contacts and arc chute cut open with the arc running into the plates, beside traces of the current and of the supply and arc voltages during a short circuit',
				params: { prospective: 6000 },
				setup: ( f ) => start( f ),
				step( f, h ) {

					// each step of the figure is two steps of the fault, a thousand times slower than it happens
					if ( circuit.time >= 10e-3 ) return;
					for ( let k = 0; k < 2; k ++ ) advance( h / 1000 / 2 );
					if ( sim.count < MAX ) {

						const o = sim.count * 4, t = circuit.time;
						data[ o ] = t * 1e3;
						data[ o + 1 ] = circuit.current[ eL ] / 1000;
						data[ o + 2 ] = VPK * Math.sin( OMEGA * t + CLOSING );
						data[ o + 3 ] = sim.zero >= 0 ? data[ o + 2 ] : arc.volts * arc.sign;
						sim.count ++;

					}

				},
				draw( f, ctx ) {

					const [ left, right ] = panes( out, f, 0.5, 0.5 );
					model.pose( plunger.p * 1e3, sim.opened );
					sub.width = left.w;
					sub.height = left.h;
					s.frame( sub, keep( sub, 27 ), centre );
					section.update();
					f.renderScene( s.scene, s.camera, left.x, left.y, left.w, left.h );
					view.set( sub, s.root, s.camera );
					ctx.save();
					ctx.translate( left.x, left.y );
					drawArc( ctx, view, sim, circuit.current[ eL ], circuit.time, P );
					const size = labelSize( 14 );
					let others = 0;
					for ( let k = 0; k < steps.length; k ++ ) if ( ! steps[ k ][ 0 ]() ) others = Math.max( others, fades[ k ] );
					for ( let k = 0; k < steps.length; k ++ ) {

						fades[ k ] = Math.max( 0, Math.min( 1, fades[ k ] + ( steps[ k ][ 0 ]() && others < 0.05 ? 0.2 : - 0.2 ) ) );
						if ( fades[ k ] < 0.98 && fades[ k ] > 0.02 ) f.invalidate();
						write( ctx, steps[ k ][ 1 ], left.w / 2, left.h - size * 1.2, P.text, size, 'center', fades[ k ] );

					}

					if ( sim.into > 0 && sim.zero < 0 ) write( ctx, arcsText( 1 + Math.round( 13 * sim.into ) ), left.w / 2, left.h - size * 2.7, P.c3, size );
					ctx.restore();

					// the traces: the current with the current that would have flowed, and the supply with the voltage across the breaker
					const Ip = f.params.prospective, top = Math.max( 2, Math.ceil( sim.fault.pk * 1.05 / 1000 ) ), tick = top > 6 ? 2 : 1;
					amps.y[ 1 ] = top;
					amps.y[ 0 ] = - top * 0.12;
					if ( amps.ys[ 1 ] !== tick || amps.ys.length !== Math.floor( top / tick ) + 1 ) amps.levels( Array.from( { length: Math.floor( top / tick ) + 1 }, ( _, k ) => k * tick ) );
					graphA.x = graphV.x = right.x;
					graphA.w = graphV.w = right.w - 4;
					graphA.y = right.y + size * 2.9;
					graphA.h = ( right.h - size * 2.9 ) * 0.45;
					graphV.y = graphA.y + graphA.h;
					graphV.h = right.h - size * 2.9 - graphA.h;
					const small = labelSize( 13 );
					amps.frame( ctx, graphA, { bottomText: false, gutter: small * 2.4 } );
					volts.frame( ctx, graphV, { gutter: small * 2.4 } );
					for ( const ch of [ amps, volts ] ) line( ctx, ch.px( 0 ), ch.py( 0 ), ch.px( 10 ), ch.py( 0 ), withAlpha( P.ink, 0.25 ), 1 );
					amps.curve( ctx, ( t ) => prospective( t * 1e-3 ) / 1000, P.muted, { width: 1.4, dash: dashed } );
					amps.trace( ctx, data, 4, 1, sim.count, P.c1 );
					volts.curve( ctx, ( t ) => VPK * Math.sin( OMEGA * t * 1e-3 + CLOSING ), P.c2, { width: 1.4, dash: dashed, alpha: 0.9 } );
					volts.trace( ctx, data, 4, 3, sim.count, P.c3 );
					write( ctx, 'without the breaker', amps.px( 6.2 ), amps.py( prospective( 6.2e-3 ) / 1000 ) - small, P.muted, small );
					write( ctx, 'supply', volts.px( 1.1 ), volts.py( VPK * Math.sin( OMEGA * 1.1e-3 + CLOSING ) ) - small * 0.9, P.c2, small, 'left' );
					if ( sim.count > 0 ) write( ctx, 'across the breaker', volts.px( 9.9 ), volts.py( 560 ), P.c3, small, 'right' );

					// the readings against the maker's curves
					const shown = Math.round( sim.energy / 10 ) * 10;
					if ( shown !== energyShown ) {

						energyShown = shown;
						energyText = `I²t  ${ thousands( shown ) } A²s,  maker  ${ thousands( Math.round( onCurve( ENERGY_CURVE, Ip / 1000 ) / 10 ) * 10 ) }`;

					}

					write( ctx, peakText( sim.peak / 1000, onCurve( PEAK_CURVE, Ip / 1000 ) ), right.x + 8, right.y + size * 0.9, P.c1, size, 'left' );
					write( ctx, energyText, right.x + 8, right.y + size * 2.2, P.c1, size, 'left' );

				}
			} );
			fig.slider( currentEl, 'prospective', { label: 'Prospective short-circuit current', map: ( v ) => 1000 + 5000 * v, unmap: ( A ) => ( A - 1000 ) / 5000, color: P.c1, format: ( v ) => `${ ( 1 + 5 * v ).toFixed( 1 ) } kiloamperes` } );
			return fig;

		}
	},
	{
		id: 'short-letthrough',
		title: 'What gets through',
		text: 'Because the breaker opens before the first crest of the fault current, it lets through a far smaller <span class="naz-c1">peak</span> than the fault would reach and an energy I²t, the heat the fault leaves in every ohm of the circuit, many times smaller than a whole half-cycle would carry, and the cable survives as long as that energy stays below k² S², what its <span class="naz-c2">copper</span> can absorb before the insulation is harmed, which the maker\'s curves keep true for the usual cable of one and a half square millimetres even at the full 6 kA, but not for a cable of one square millimetre once the fault passes nearly four kiloamperes.',
		controls: [ 'slider', 'segmented' ],
		build( container, currentEl, cableEl ) {

			const P = palette(), out = areas(), sizes = [ 1, 1.5, 2.5 ];
			const peak = new Chart( { x: [ 0, 6 ], y: [ 0, 18 ], xs: [ 0, 1, 2, 3, 4, 5, 6 ], ys: [ 0, 4, 8, 12, 16 ], up: 'peak current, kA', across: 'prospective current, kA' } );
			const energy = new Chart( { x: [ 0, 6 ], y: [ 100, 1e6 ], logY: true, xs: [ 0, 1, 2, 3, 4, 5, 6 ], ys: [ 100, 1e3, 1e4, 1e5, 1e6 ], yText: ( v ) => v >= 1e6 ? '1,000,000' : thousands( v ), up: 'I²t, A²s', across: 'prospective current, kA' } );
			const dashed = [ 5, 5 ], area = { x: 0, y: 0, w: 0, h: 0 };
			const peakText = reading( 'breaker  {0} kA', 2 ), freeText = reading( 'without it  {0} to {1} kA', 1, 1 );
			let shownI = NaN, letText = '', halfText = '', cableText = '', verdict = '', verdictColor = P.text;
			const fig = new Figure( container, {
				aspect: wide( 1.9, 0.78 ),
				label: 'Two graphs against the prospective short-circuit current: the peak current the breaker lets through against the peak without it, and the I²t it lets through against a whole half-cycle and against what the chosen cable can take',
				params: { prospective: 6000, cable: 1 },
				draw( f, ctx ) {

					const [ a, b ] = panes( out, f, 0.5, 0.5 ), Ip = f.params.prospective / 1000, S = sizes[ f.params.cable ], limit = K_COPPER * K_COPPER * S * S;
					const size = labelSize( 14 ), small = labelSize( 13 ), head = size * 5.2;
					for ( const [ chart, pane ] of [[ peak, a ], [ energy, b ]] ) {

						// stacked on a phone, the peak's two readings need less room than the energy's four
						const room = narrow() && chart === peak ? size * 2.6 : head;
						area.x = pane.x + 4;
						area.y = pane.y + room;
						area.w = pane.w - 10;
						area.h = pane.h - room;
						chart.frame( ctx, area );

					}

					// peak: the highest a fault can reach, the crest of a steady one, and what the breaker lets through
					peak.curve( ctx, ( I ) => 2 * Math.SQRT2 * I, P.muted, { width: 1.4, dash: dashed } );
					peak.curve( ctx, ( I ) => Math.SQRT2 * I, P.muted, { width: 1.4 } );
					peak.curve( ctx, ( I ) => onCurve( PEAK_CURVE, I ), P.c1, { from: 1, to: 6, width: 2.6 } );
					write( ctx, 'highest without it', peak.px( 4.3 ), peak.py( 2 * Math.SQRT2 * 4.3 ) - small * 0.3, P.muted, small, 'right' );
					write( ctx, 'steady crest', peak.px( 5.95 ), peak.py( Math.SQRT2 * 5.95 ) - small * 0.9, P.muted, small, 'right' );
					write( ctx, 'breaker', peak.px( 5.95 ), peak.py( onCurve( PEAK_CURVE, 5.95 ) ) + small * 1.1, P.c1, small, 'right' );

					// energy: what the cable can take, a whole half-cycle, and what the breaker lets through
					for ( let k = 0; k < sizes.length; k ++ ) {

						const L = K_COPPER * K_COPPER * sizes[ k ] * sizes[ k ], on = k === f.params.cable, y = energy.py( L );
						line( ctx, energy.box.x, y, energy.box.x + energy.box.w, y, on ? P.c2 : withAlpha( P.c2, 0.3 ), on ? 2.2 : 1.2 );
						write( ctx, `${ sizes[ k ] } mm²`, energy.box.x + 6, y + small * ( k === 0 ? 0.75 : - 0.75 ), on ? P.c2 : withAlpha( P.c2, 0.75 ), small, 'left' );

					}

					energy.curve( ctx, ( I ) => I * I * 1e6 * 0.01, P.muted, { width: 1.4, dash: dashed, from: 0.1 } );
					energy.curve( ctx, ( I ) => onCurve( ENERGY_CURVE, I ), P.c1, { from: 0.2, to: 6, width: 2.6 } );
					write( ctx, 'a whole half-cycle', energy.px( 5.97 ), energy.py( 3.6e5 ) - small * 1.1, P.muted, small, 'right' );
					write( ctx, 'breaker', energy.px( 4.3 ), energy.py( onCurve( ENERGY_CURVE, 4.3 ) ) + small * 1.2, P.c1, small, 'left' );

					// where the slider is
					const pk = Ip >= 1 ? onCurve( PEAK_CURVE, Ip ) : NaN, it = onCurve( ENERGY_CURVE, Ip );
					line( ctx, peak.px( Ip ), peak.box.y, peak.px( Ip ), peak.box.y + peak.box.h, withAlpha( P.ink, 0.25 ), 1 );
					line( ctx, energy.px( Ip ), energy.box.y, energy.px( Ip ), energy.box.y + energy.box.h, withAlpha( P.ink, 0.25 ), 1 );
					if ( Ip >= 1 ) circle( ctx, peak.px( Ip ), peak.py( pk ), 5, P.c1, P.paper, 1.5 );
					circle( ctx, energy.px( Ip ), energy.py( it ), 5, it <= limit ? P.c1 : P.c5, P.paper, 1.5 );
					if ( shownI !== f.params.prospective || verdict === '' || f.state.cable !== f.params.cable ) {

						shownI = f.params.prospective;
						f.state.cable = f.params.cable;
						letText = `breaker lets through  ${ thousands( Math.round( it / 10 ) * 10 ) } A²s`;
						halfText = `a whole half-cycle  ${ thousands( Ip * Ip * 1e4 ) } A²s`;
						cableText = `cable of ${ S } mm² takes  ${ thousands( limit ) } A²s`;
						verdict = it <= limit ? 'the cable survives' : 'the cable is harmed';
						verdictColor = it <= limit ? P.c2 : P.c5;

					}

					const row = size * 1.35;
					write( ctx, Ip >= 1 ? peakText( pk ) : 'the maker prints no peak below 1 kA', a.x + 8, a.y + size * 0.9, P.c1, size, 'left' );
					write( ctx, freeText( Math.SQRT2 * Ip, 2 * Math.SQRT2 * Ip ), a.x + 8, a.y + size * 0.9 + row, P.muted, size, 'left' );
					write( ctx, letText, b.x + 8, b.y + size * 0.9, P.c1, size, 'left' );
					write( ctx, halfText, b.x + 8, b.y + size * 0.9 + row, P.muted, size, 'left' );
					write( ctx, cableText, b.x + 8, b.y + size * 0.9 + row * 2, P.c2, size, 'left' );
					write( ctx, verdict, b.x + 8, b.y + size * 0.9 + row * 3, verdictColor, size, 'left' );

				}
			} );
			fig.slider( currentEl, 'prospective', { label: 'Prospective short-circuit current', map: ( v ) => 200 + 5800 * v, unmap: ( A ) => ( A - 200 ) / 5800, color: P.c1, format: ( v ) => `${ ( 0.2 + 5.8 * v ).toFixed( 1 ) } kiloamperes` } );
			fig.segmented( cableEl, 'cable', [ '1 mm²', '1.5 mm²', '2.5 mm²' ], { label: 'Cross-section of the copper in the cable' } );
			return fig;

		}
	},
	{
		id: 'short-rcd',
		title: 'The leak to earth',
		text: 'A residual current device passes the <span class="naz-c1">live</span> and the <span class="naz-c2">neutral</span> conductor together through one ring core, where in a healthy circuit their equal and opposite currents make fields that cancel, but a <span class="naz-c5">leak</span> to earth through a person, about a thousand ohms, takes some of the current home another way, the <span class="naz-c3">field</span> left over in the core drives a current in the small winding that frees a holding magnet, and at the 30 milliamperes of this device, about a five-hundredth of the breaker\'s rated 16 amperes, it must open within 300 milliseconds and within 40 at five times as much, all shown twenty times slower and with the core and winding drawn to assumed sizes.',
		controls: [ 'slider' ],
		build( container, leakEl ) {

			const P = palette(), s = stage( { euler: [ 0.42, 0.62, 0 ] } ), root = new Group(), centre = new Vector3( 0, - 3.5, 0 );
			s.root.add( root );
			// the ring core, 16 to 26 mm across and 7 mm deep (assumed), its axis along z
			const r0 = 8, r1 = 13, hz = 3.5, rc = 0.9, LX = 2.6, NX = - 2.6; // the live conductor nearer the reader
			const ring = [];
			for ( const [ cr, cy, from ] of [[ r1 - rc, - hz + rc, - 0.5 * Math.PI ], [ r1 - rc, hz - rc, 0 ], [ r0 + rc, hz - rc, 0.5 * Math.PI ], [ r0 + rc, - hz + rc, Math.PI ]] ) {

				for ( let k = 0; k <= 4; k ++ ) ring.push( [ cr + rc * Math.cos( from + k / 4 * Math.PI / 2 ), cy + rc * Math.sin( from + k / 4 * Math.PI / 2 ) ] );

			}

			const coreGeo = parts.revolve( ring, 96 );
			coreGeo.rotateX( Math.PI / 2 );
			const core = part( coreGeo, CORE_GREY, { threshold: 50 } );
			// the live and the neutral conductor through the ring, insulated, with their copper showing at the cut ends
			const wires = [ LX, NX ].map( ( x ) => {

				const g = new Group(), ins = part( sculpt.sweep( [[ x, 0, - 24 ], [ x, 0, 24 ]], 1.45, { around: 24 } ), '#DCD8CF', { threshold: 60 } );
				g.add( ins, part( sculpt.rod( [ x, 0, - 25.4 ], [ x, 0, 25.4 ], 0.69, 16 ), COPPER ) );
				return g;

			} );
			// the secondary winding: twelve turns of thin enamelled wire on the underside of the core, and its leads to the release
			const turns = 12, from = 235 * DEG, to = 305 * DEG, path = [], ra = ( r1 - r0 ) / 2 + 0.35, rh = hz + 0.35, rm = ( r0 + r1 ) / 2;
			for ( let i = 0; i <= turns * 40; i ++ ) {

				const u = i / ( turns * 40 ), phi = from + ( to - from ) * u, beta = u * turns * TAU, cb = Math.cos( beta ), sb = Math.sin( beta );
				const sq = ( v ) => Math.sign( v ) * Math.pow( Math.abs( v ), 0.45 ), rr = rm + ra * sq( cb );
				path.push( [ rr * Math.cos( phi ), rr * Math.sin( phi ), rh * sq( sb ) ] );

			}

			const startP = path[ 0 ], endP = path[ path.length - 1 ], relTop = - 19;
			const winding = part( parts.assemble( [
				sculpt.sweep( path, 0.26, { around: 8 } ),
				sculpt.sweep( sculpt.filletPath( [ startP, [ startP[ 0 ], startP[ 1 ] - 2, startP[ 2 ] ], [ - 2.2, relTop + 0.5, startP[ 2 ] ], [ - 2.2, relTop - 0.5, startP[ 2 ] ]], 1.2, 0.3 ), 0.26, { around: 8 } ),
				sculpt.sweep( sculpt.filletPath( [ endP, [ endP[ 0 ], endP[ 1 ] - 2, endP[ 2 ] ], [ 2.2, relTop + 0.5, endP[ 2 ] ], [ 2.2, relTop - 0.5, endP[ 2 ] ]], 1.2, 0.3 ), 0.26, { around: 8 } )
			] ), ENAMEL, { threshold: 80, width: 0.8 } );
			// the holding-magnet release: a body with its armature on top, which lifts when it lets go (sizes assumed)
			const body = parts.extrude( sculpt.roundedRectShape( - 5.5, relTop - 7, 5.5, relTop - 0.5, 0.8 ), 7, { chamfer: 0.4 } );
			const release = part( body, DARK );
			const armature = new Group();
			armature.position.set( - 4.6, relTop - 0.2, 0 );
			armature.add( part( parts.extrude( sculpt.roundedRectShape( 0, 0, 9.2, 1.0, 0.3 ), 5.4, { chamfer: 0.15 } ), STEEL ) );
			root.add( core, ...wires, winding, release, armature );
			const keep = keeper( root, centre );

			const sim = { t: 0, tripped: false, leakSince: - 1, flowL: 0, flowN: 0, flowE: 0, lift: 0, count: 0, head: 0 };
			const SLOW = 20, LOAD = 230 / 26.5, MAX = 1000, trace = new Float32Array( MAX * 2 );
			const limit = ( mA ) => 0.3 * Math.pow( Math.min( mA, 150 ) / 30, Math.log( 40 / 300 ) / Math.log( 5 ) ); // the limits printed for 30 mA, s
			const close = ( f ) => {

				sim.tripped = false;
				sim.leakSince = - 1;
				sim.lift = 0;
				if ( f ) f.wake();

			};

			const view = new Projection(), out = areas(), sub = { width: 0, height: 0 }, live = tone( P.c1 ), back = tone( P.c2 ), net = tone( P.c3 );
			const O = new Vector3(), UP = new Vector3( 0, 0, hz + 0.1 ), U = new Vector3( 1, 0, 0 ), V = new Vector3( 0, 1, 0 );
			const chart = new Chart( { x: [ - 0.2, 0 ], y: [ - 400, 400 ], xs: [ - 0.2, - 0.1 ], xText: ( v ) => `${ numeral( v * 1000 ) } ms`, ys: [ - 300, 0, 300 ], yText: ( v ) => numeral( v ), up: 'leak current, mA', across: 'the last 200 ms' } );
			const graph = { x: 0, y: 0, w: 0, h: 0 }, pts = new Float32Array( 8 );
			const outText = reading( 'out on live  {0} A', 3 ), backText = reading( 'back on neutral  {0} A', 3 ), leakText = reading( 'difference  {0} mA', 0 ), limitText = reading( 'must open within  {0} ms', 0 );
			const fig = new Figure( container, {
				aspect: wide( 1.8, 0.66 ),
				control: s.control,
				animated: true,
				resettable: true,
				fixedStep: 1 / 240,
				reset: () => close(),
				onParam: ( f ) => close( f ),
				label: 'The ring core of a residual current device with the live and neutral conductors through it, its winding and release, a leak to earth through a person, and a trace of the leak current',
				params: { leak: 0 },
				step( f, h ) {

					const dt = h / SLOW, mA = f.params.leak;
					sim.t += dt;
					const w = Math.sin( OMEGA * sim.t ), on = sim.tripped ? 0 : 1;
					const iL = on * Math.SQRT2 * ( LOAD + mA / 1000 ) * w, iN = on * Math.SQRT2 * LOAD * w, iE = iL - iN;
					sim.flowL += iL * h * 18;
					sim.flowN += iN * h * 18;
					sim.flowE += iE * h * 4000;
					if ( ! sim.tripped && mA >= 30 ) {

						if ( sim.leakSince < 0 ) sim.leakSince = sim.t;
						if ( sim.t - sim.leakSince >= limit( mA ) ) sim.tripped = true;

					}

					if ( sim.tripped ) sim.lift = Math.min( 1, sim.lift + h * 4 );
					const i = sim.head;
					trace[ i * 2 ] = sim.t;
					trace[ i * 2 + 1 ] = iE * 1000;
					sim.head = ( i + 1 ) % MAX;
					sim.count = Math.min( MAX, sim.count + 1 );

				},
				draw( f, ctx ) {

					const [ a, b ] = panes( out, f, 0.56, 0.56 ), mA = f.params.leak, w = Math.sin( OMEGA * sim.t ), on = sim.tripped ? 0 : 1;
					armature.rotation.z = sim.lift * 9 * DEG;
					sub.width = a.w;
					sub.height = a.h;
					s.frame( sub, keep( sub, 26 ), centre );
					f.renderScene( s.scene, s.camera, a.x, a.y, a.w, a.h );
					view.set( sub, s.root, s.camera );
					ctx.save();
					ctx.translate( a.x, a.y );

					// the charge going out on the live and back on the neutral, and the leak to earth
					const vx = ( x, y, z ) => view.x( x, y, z ), vy = ( x, y, z ) => view.y( x, y, z );
					const size = labelSize( 14 ), small = labelSize( 13 );
					pts[ 0 ] = vx( LX, 0, - 23 );
					pts[ 1 ] = vy( LX, 0, - 23 );
					pts[ 2 ] = vx( LX, 0, 23 );
					pts[ 3 ] = vy( LX, 0, 23 );
					drawCharge( ctx, pts, sim.flowL, P.c1, on );
					pts[ 0 ] = vx( NX, 0, 23 );
					pts[ 1 ] = vy( NX, 0, 23 );
					pts[ 2 ] = vx( NX, 0, - 23 );
					pts[ 3 ] = vy( NX, 0, - 23 );
					drawCharge( ctx, pts, sim.flowN, P.c2, on );
					write( ctx, 'live', vx( LX, 0, - 25 ), vy( LX, 0, - 25 ) - size, P.c1, size );
					write( ctx, 'neutral', vx( NX, 0, - 25 ), vy( NX, 0, - 25 ) + size, P.c2, size );
					const dx = vx( 0, 0, 25 ) - vx( 0, 0, - 25 ), dy = vy( 0, 0, 25 ) - vy( 0, 0, - 25 ), dl = Math.hypot( dx, dy ) || 1;
					write( ctx, 'to the appliance', vx( 0, 0, 25 ) + dx / dl * 14, vy( 0, 0, 25 ) + dy / dl * 14, P.muted, small, dx > 0 ? 'left' : 'right' );

					// each conductor's field round the core, and what is left of them
					const amp = on * w, fieldL = amp * ( LOAD + mA / 1000 ), resid = amp * mA / 1000;
					span( ctx, view, O, U, V, 15.4, 100, 170, fieldL / LOAD, live );
					span( ctx, view, O, U, V, 15.4, 10, 80, - amp, back );
					span( ctx, view, UP, U, V, 10.5, 150, 330, resid / LOAD * 100, net );
					note( ctx, 0, 0, 0, 'what is left in the core, ×100', P.c3, smoothstep( 0, 2, mA ) * ( 1 - sim.lift ) );

					// the leak: from the live conductor on the appliance's side through a person to earth
					const ex = vx( LX, 0, 18 ), ey = vy( LX, 0, 18 ), gx = Math.max( ex, Math.min( a.w - 108, ex + 70 ) ), gy = Math.min( a.h - 34, ey + 100 );
					const leakAlpha = smoothstep( 0, 4, mA );
					ctx.save();
					ctx.globalAlpha = 0.35 + 0.65 * leakAlpha;
					pts[ 0 ] = ex;
					pts[ 1 ] = ey;
					pts[ 2 ] = gx;
					pts[ 3 ] = ey;
					pts[ 4 ] = gx;
					pts[ 5 ] = gy - 30;
					ctx.strokeStyle = P.c5;
					ctx.lineWidth = 1.6;
					ctx.setLineDash( mA > 0 ? NO_DASH : LEAK_DASH );
					ctx.beginPath();
					ctx.moveTo( ex, ey );
					ctx.lineTo( gx, ey );
					ctx.lineTo( gx, gy - 30 );
					ctx.stroke();
					ctx.setLineDash( NO_DASH );
					zigzag( ctx, gx, gy - 30, gy, P.c5 );
					earth( ctx, gx, gy + 2, P.c5 );
					ctx.restore();
					if ( mA > 0 ) drawCharge( ctx, pts, sim.flowE, P.c5, 1, 6 );
					circle( ctx, ex, ey, 3, P.c5 );
					write( ctx, 'a person,', gx + 12, gy - 22, P.c5, small, 'left' );
					write( ctx, 'about 1000 Ω', gx + 12, gy - 22 + small * 1.2, P.c5, small, 'left' );
					write( ctx, 'earth', gx + 12, gy + 10, P.c5, small, 'left' );
					write( ctx, sim.tripped ? 'tripped' : 'closed', a.w - 10, 16, sim.tripped ? P.c5 : P.muted, size, 'right' );
					ctx.restore();

					// the trace of the leak current, the part that the two conductors do not share, with the rated 30 mA marked
					graph.x = b.x;
					graph.y = b.y + labelSize( 15 ) * 1.45 * 4;
					graph.w = b.w - 6;
					graph.h = b.h - labelSize( 15 ) * 1.45 * 4;
					chart.frame( ctx, graph, { bottomText: true, gutter: narrow() ? 58 : 0 } );
					const pk = 30 * Math.SQRT2;
					for ( const y of [ pk, - pk ] ) line( ctx, chart.box.x, chart.py( y ), chart.box.x + chart.box.w, chart.py( y ), withAlpha( P.c3, 0.6 ), 1.2, LEAK_DASH );
					write( ctx, 'crest of 30 mA', chart.box.x + 4, chart.py( pk ) - small * 0.8, P.c3, small, 'left' );
					drawTrace( ctx, chart, trace, sim.head, sim.count, MAX, sim.t, P.c5 );
					note( ctx, b.x - 4, b.y - 6, 0, outText( on * ( LOAD + mA / 1000 ) ), P.c1 );
					note( ctx, b.x - 4, b.y - 6, 1, backText( on * LOAD ), P.c2 );
					note( ctx, b.x - 4, b.y - 6, 2, leakText( on * mA ), P.c5 );
					if ( mA >= 30 && ! sim.tripped ) note( ctx, b.x - 4, b.y - 6, 3, limitText( limit( mA ) * 1000 ), P.c3 );
					else if ( mA > 0 && mA < 30 && ! sim.tripped ) note( ctx, b.x - 4, b.y - 6, 3, 'below the rated 30 mA', P.muted );

				}
			} );
			fig.slider( leakEl, 'leak', { label: 'Current leaking to earth', map: ( v ) => Math.round( 250 * v ), unmap: ( mA ) => mA / 250, color: P.c5, format: ( v ) => `${ Math.round( 250 * v ) } milliamperes` } );
			return fig;

		}
	}
];

/**
 * Charge moving along a path of up to four points, as dots, faded out when nothing flows.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Float32Array} pts - x, y pairs; the first two are used when the third pair is zero.
 * @param {number} phase - Distance moved, px.
 * @param {string} color
 * @param {number} alpha
 * @param {number} [count] - Numbers of pts to read.
 */
function drawCharge( ctx, pts, phase, color, alpha, count = 4 ) {

	if ( alpha <= 0.01 ) return;
	const gap = 16;
	let along = 0;
	ctx.fillStyle = color;
	ctx.globalAlpha = alpha * 0.9;
	for ( let k = 0; k + 3 < count; k += 2 ) {

		const x0 = pts[ k ], y0 = pts[ k + 1 ], x1 = pts[ k + 2 ], y1 = pts[ k + 3 ], l = Math.hypot( x1 - x0, y1 - y0 );
		if ( l < 1e-3 ) continue;
		const first = ( ( phase - along ) % gap + gap ) % gap;
		for ( let d = first; d < l; d += gap ) {

			ctx.beginPath();
			ctx.arc( x0 + ( x1 - x0 ) * d / l, y0 + ( y1 - y0 ) * d / l, 2.6, 0, TAU );
			ctx.fill();

		}

		along += l;

	}

	ctx.globalAlpha = 1;

}

/**
 * An arrow bent round part of a circle in space, always over the same span, pointing one way or the other and growing with `k`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Projection} view
 * @param {Vector3} c
 * @param {Vector3} u
 * @param {Vector3} v
 * @param {number} r
 * @param {number} a0 - Degrees.
 * @param {number} a1
 * @param {number} k - Up to 1 in size; its sign is the direction.
 * @param {{fill: string, ink: string}} t
 */
function span( ctx, view, c, u, v, r, a0, a1, k, t ) {

	const m = Math.min( 1, Math.abs( k ) ), mid = ( a0 + a1 ) / 2, half = ( a1 - a0 ) / 2 * m;
	if ( k >= 0 ) turnArrow3( ctx, view, c, u, v, r, ( mid - half ) * DEG, 2 * half * DEG, t, 0.75 );
	else turnArrow3( ctx, view, c, u, v, r, ( mid + half ) * DEG, - 2 * half * DEG, t, 0.75 );

}

/** A resistor drawn as a zigzag from y0 down to y1. */
function zigzag( ctx, x, y0, y1, color ) {

	ctx.beginPath();
	ctx.moveTo( x, y0 );
	for ( let k = 1; k < 8; k ++ ) ctx.lineTo( x + ( k % 2 ? 6 : - 6 ), y0 + ( y1 - y0 ) * k / 8 );
	ctx.lineTo( x, y1 );
	ctx.strokeStyle = color;
	ctx.lineWidth = 1.6;
	ctx.stroke();

}

/** The sign for earth under a point. */
function earth( ctx, x, y, color ) {

	ctx.strokeStyle = color;
	ctx.lineWidth = 1.6;
	ctx.beginPath();
	ctx.moveTo( x, y - 2 );
	ctx.lineTo( x, y + 4 );
	for ( let k = 0; k < 3; k ++ ) {

		ctx.moveTo( x - 9 + k * 3, y + 4 + k * 3.5 );
		ctx.lineTo( x + 9 - k * 3, y + 4 + k * 3.5 );

	}

	ctx.stroke();

}

/** A trace kept in a ring buffer of [ time, value ] pairs, oldest first, drawn against the time before `now`. */
function drawTrace( ctx, chart, data, head, count, max, now, color ) {

	if ( count < 2 ) return;
	chart._clip( ctx );
	ctx.beginPath();
	for ( let n = 0; n < count; n ++ ) {

		const i = ( head - count + n + max ) % max, x = chart.px( data[ i * 2 ] - now ), y = chart.py( data[ i * 2 + 1 ] );
		n === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

	}

	chart._stroke( ctx, color, 2, null, 1 );

}

/**
 * Draws the arc as it is at this moment of the break, in the plane z = 0 of the model: a short bright bridge between the parting
 * contacts, a bowed column whose feet run along the runners, or fourteen short arcs between the plates of the stack.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Projection} view
 * @param {Object} sim
 * @param {number} current - A.
 * @param {number} time - s.
 * @param {Object} P - The palette.
 */
function drawArc( ctx, view, sim, current, time, P ) {

	if ( sim.part < 0 || sim.zero >= 0 && time - sim.zero > 2e-4 ) return;
	const fade = sim.zero >= 0 ? 1 - ( time - sim.zero ) / 2e-4 : 1, glow = fade * Math.min( 1, 0.35 + Math.abs( current ) / 2500 );
	const run = Math.min( 1, sim.run / ARC.run ), into = sim.into, flicker = Math.floor( time * 2e4 );
	// the feet: the upper one on the fixed contact, then along the upper runner; the lower one on the moving contact, then down the lower runner
	const angle = sim.opened, tx = ARM.pivot[ 0 ] + ( CONTACT.x - ARM.pivot[ 0 ] ) * Math.cos( angle ) - ( CONTACT.y - ARM.pivot[ 1 ] ) * Math.sin( angle ) - 0.9;
	const ty = ARM.pivot[ 1 ] + ( CONTACT.x - ARM.pivot[ 0 ] ) * Math.sin( angle ) + ( CONTACT.y - ARM.pivot[ 1 ] ) * Math.cos( angle );
	const ux = run < 0.4 ? 51.6 - 1.4 * run / 0.4 : 50.2 - 1.6 * ( run - 0.4 ) / 0.6, uy = run < 0.4 ? CONTACT.y + 3.0 * run / 0.4 : UPPER - 0.45;
	const lx = tx + ( 49.0 - tx ) * run, ly = ty + ( LOWER + 0.45 - ty ) * run;
	const bow = 2.5 + 4 * run;
	const back = - into * 2.5;
	ctx.save();
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	// the free column, fading as the plates take it over
	const free = glow * ( 1 - smoothstep( 0, 0.6, into ) );
	for ( const [ width, color, alpha ] of [[ 9, P.c3, 0.18 ], [ 4.5, P.c3, 0.55 ], [ 1.6, '#FFFFFF', 0.95 ]] ) {

		if ( free <= 0.01 ) break;
		ctx.globalAlpha = alpha * free;
		ctx.strokeStyle = color;
		ctx.lineWidth = width;
		ctx.beginPath();
		for ( let k = 0; k <= 24; k ++ ) {

			const t = k / 24, jitter = ( hash( flicker * 31 + k ) - 0.5 ) * 0.9 * Math.sin( Math.PI * t );
			const x = ux + ( lx - ux ) * t - bow * Math.sin( Math.PI * t ) * run + jitter + back, y = uy + ( ly - uy ) * t;
			const px = view.x( x, y, 0 ), py = view.y( x, y, 0 );
			k === 0 ? ctx.moveTo( px, py ) : ctx.lineTo( px, py );

		}

		ctx.stroke();

	}

	// the fourteen short arcs, one in each gap of the stack
	const split = glow * smoothstep( 0, 0.6, into );
	if ( split > 0.01 ) {

		const x = CHUTE.x1 - 0.6 - 2.2 * into;
		for ( const [ width, color, alpha ] of [[ 8, P.c3, 0.2 ], [ 4, P.c3, 0.6 ], [ 1.4, '#FFFFFF', 1 ]] ) {

			ctx.globalAlpha = alpha * split;
			ctx.strokeStyle = color;
			ctx.lineWidth = width;
			ctx.beginPath();
			for ( let g = 0; g <= CHUTE.plates; g ++ ) {

				const ya = g === 0 ? LOWER + 0.45 : CHUTE.y0 + CHUTE.pitch * ( g - 0.5 ) + CHUTE.thick / 2;
				const yb = g === CHUTE.plates ? UPPER - 0.45 : CHUTE.y0 + CHUTE.pitch * ( g + 0.5 ) - CHUTE.thick / 2;
				const xj = x + ( hash( flicker * 17 + g ) - 0.5 ) * 0.8;
				ctx.moveTo( view.x( xj, ya, 0 ), view.y( xj, ya, 0 ) );
				ctx.lineTo( view.x( xj + 0.3, yb, 0 ), view.y( xj + 0.3, yb, 0 ) );

			}

			ctx.stroke();

		}

	}

	ctx.restore();

}
