// A mass on a spring: the moving parts of the VISATON W 100 S lumped into one mass on the suspension's spring and its losses,
// rung by a pluck and driven by a steady push, then the coil that makes a voltage as it moves, the amplifier that the back
// voltage works against, the damping that this gives, and the impedance curve that comes out of the same two equations.
//
// Every value comes from the driver's published small-signal parameters; the stiffness, the losses and the electrical
// equivalents are worked out from them here, and the sizes inside the motor that the maker does not publish are the fact
// sheet's assumptions, said as such in the figures' text. The whole chapter stands on its own: it does not need the model
// of the whole speaker.
import { Figure, Handle, circle, circuit, coil, faded, forceArrow, label, labelSize, line, numeral, palette, reading, shade, tone, write } from 'naz.js/explain';
import { Circuit } from 'naz.js/explain/sim';
import { STEEL, callout } from '../../common.js';

const TAU = Math.PI * 2, SOLID = [], DASH = [ 5, 4 ], DOTS = [ 2, 4 ];

// --- the driver's numbers --------------------------------------------------------------------------------------------------

/** The published small-signal parameters of the W 100 S - 8 Ohm, SI units. */
const D = {
	Re: 6.7, // Ω, DC resistance of the coil
	Le: 0.9e-3, // H, coil inductance (its test frequency is not stated)
	Bl: 4.29, // T m, force factor
	M: 4.7e-3, // kg, moving mass with its air load
	fs: 63, // Hz, resonance in free air
	Qms: 2.74, // mechanical Q
	Qes: 0.67, // electrical Q
	Qts: 0.54, // total Q
	air: 0.45e-3, // kg of air moving with the cone, worked out for a large baffle
	K: 0.00527, // the lossy coil, Ze = Re + K (jω)^n, fitted to the published curve from 300 Hz to 15 kHz
	n: 0.72,
	xmax: 2e-3, // m, linear excursion, (8 − 4) / 2
	stop: 4e-3, // m, excursion limit
	volts: 2.83 // V rms, one watt into eight ohms
};

const W0 = TAU * D.fs;
/** Stiffness of the suspension, N/m, and its compliance, m/N: the spring that rings with the moving mass at fs. */
const STIFF = W0 * W0 * D.M, CMS = 1 / STIFF;
/** Losses of the suspension, N s/m. */
const RMS = W0 * D.M / D.Qms;
/** The mechanical side as the coil sees it: the mass as a capacitance, the spring as an inductance, the losses as a resistance. */
const CMES = D.M / ( D.Bl * D.Bl ), LCES = CMS * D.Bl * D.Bl, RES = D.Bl * D.Bl / RMS;
/** The electrical Q that these values give, 0.677 against the printed 0.67, which rounds Bl. */
const QES = W0 * D.M * D.Re / ( D.Bl * D.Bl );

/** How many times slower than life the plucked and dragged figures run. */
const SLOW = 50;
/** The display step of every simulation, s; the simulated step is this divided by how much the figure is slowed. */
const STEP = 1 / 400;
/** Room left under a chart at the foot of a figure, px, so that its numbers clear the play and reset buttons. */
const BELOW = 64;

/**
 * The impedance at the terminals, Ω, as a complex number.
 *
 * @param {number} f - Hz.
 * @param {number} coilModel - 0 for a plain 0.9 mH inductor, 1 for the lossy coil, 2 for no coil inductance at all.
 * @param {boolean} motion - Whether the cone's motion is included.
 * @param {{re: number, im: number}} out
 * @return {{re: number, im: number}} out
 */
function impedance( f, coilModel, motion, out ) {

	const w = TAU * f;
	out.re = D.Re;
	out.im = 0;
	if ( coilModel === 0 ) out.im += w * D.Le;
	else if ( coilModel === 1 ) {

		const m = D.K * Math.pow( w, D.n );
		out.re += m * Math.cos( D.n * Math.PI / 2 );
		out.im += m * Math.sin( D.n * Math.PI / 2 );

	}

	if ( motion ) {

		const a = RMS, b = w * D.M - 1 / ( w * CMS ), d = a * a + b * b, bl2 = D.Bl * D.Bl;
		out.re += bl2 * a / d;
		out.im -= bl2 * b / d;

	}

	return out;

}

/** The size of the motional impedance alone, Ω: the back voltage over the current. */
function motional( f ) {

	const w = TAU * f, b = w * D.M - 1 / ( w * CMS );
	return D.Bl * D.Bl / Math.hypot( RMS, b );

}

/**
 * One fourth-order Runge-Kutta step of the mass on its spring and losses, pushed by a force held steady over the step,
 * written out without arrays so that it creates nothing.
 *
 * @param {Float64Array} s - [ x, u ], m and m/s, updated in place.
 * @param {number} force - N.
 * @param {number} h - s.
 * @param {number} [damping=RMS] - N s/m.
 */
function oscillate( s, force, h, damping = RMS ) {

	const a = ( x, u ) => ( force - STIFF * x - damping * u ) / D.M;
	const x = s[ 0 ], u = s[ 1 ];
	const k1x = u, k1u = a( x, u );
	const k2x = u + 0.5 * h * k1u, k2u = a( x + 0.5 * h * k1x, k2x );
	const k3x = u + 0.5 * h * k2u, k3u = a( x + 0.5 * h * k2x, k3x );
	const k4x = u + h * k3u, k4u = a( x + h * k3x, k4x );
	s[ 0 ] = x + h / 6 * ( k1x + 2 * k2x + 2 * k3x + k4x );
	s[ 1 ] = u + h / 6 * ( k1u + 2 * k2u + 2 * k3u + k4u );

}

// --- charts ---------------------------------------------------------------------------------------------------------------

/**
 * The axes of a chart and how values map into its box, on a straight or a logarithmic scale across.
 *
 * @param {Object} o
 * @param {number} o.x0 - Value at the left.
 * @param {number} o.x1 - Value at the right.
 * @param {number} o.y0 - Value at the bottom.
 * @param {number} o.y1 - Value at the top.
 * @param {Array<number>} o.xs - Ticks along the bottom.
 * @param {Array<number>} o.ys - Ticks up the side.
 * @param {boolean} [o.log=false] - Logarithmic across.
 * @param {function(number):string} [o.xText]
 * @param {function(number):string} [o.yText]
 * @param {string} o.xName
 * @param {string} o.yName
 * @return {Object} With a `box` the figure places and `X`, `Y` that map values to pixels.
 */
function axes( o ) {

	const a = Object.assign( { xText: String, yText: String, log: false }, o );
	a.xLabels = a.xs.map( a.xText );
	a.yLabels = a.ys.map( a.yText );
	a.box = { x: 0, y: 0, w: 1, h: 1 };
	const l0 = Math.log( a.x0 ), span = Math.log( a.x1 ) - l0;
	a.X = a.log ? ( v ) => a.box.x + a.box.w * ( Math.log( v ) - l0 ) / span : ( v ) => a.box.x + a.box.w * ( v - a.x0 ) / ( a.x1 - a.x0 );
	a.at = a.log ? ( t ) => Math.exp( l0 + span * t ) : ( t ) => a.x0 + ( a.x1 - a.x0 ) * t; // the value a fraction t across
	a.Y = ( v ) => a.box.y + a.box.h * ( 1 - ( Math.max( a.y0, Math.min( a.y1, v ) ) - a.y0 ) / ( a.y1 - a.y0 ) );
	a.free = ( v ) => a.box.y + a.box.h * ( 1 - ( Math.max( 2 * a.y0 - a.y1, Math.min( 2 * a.y1 - a.y0, v ) ) - a.y0 ) / ( a.y1 - a.y0 ) ); // not held to the box, for a line clipped to it
	return a;

}

/**
 * Draws the frame of a chart: a light grid, the ticks with their numbers and the names of the axes.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} a - From `axes`, with its box placed.
 * @param {number} size - Of the text, px.
 * @param {string} [color] - Of the name up the side.
 * @param {boolean} [right=false] - Number the side on the right and draw no grid, for a second scale on the same box.
 */
function chart( ctx, a, size, color, right = false ) {

	const P = palette(), b = a.box, grid = faded( P.ink, 0.09 ), ink = faded( P.ink, 0.45 ), small = Math.round( size * 0.86 );
	if ( right ) {

		for ( let i = 0; i < a.ys.length; i ++ ) write( ctx, a.yLabels[ i ], b.x + b.w + 5, a.Y( a.ys[ i ] ), color, small, 'left' );
		line( ctx, b.x + b.w, b.y, b.x + b.w, b.y + b.h, ink, 1.2 );
		write( ctx, a.yName, b.x + b.w + 2, b.y - size * 0.8, color, size, 'right' );
		return;

	}

	for ( let i = 0; i < a.xs.length; i ++ ) {

		const x = a.X( a.xs[ i ] );
		line( ctx, x, b.y, x, b.y + b.h, grid, 1 );
		write( ctx, a.xLabels[ i ], x, b.y + b.h + small * 0.95, P.muted, small );

	}

	for ( let i = 0; i < a.ys.length; i ++ ) {

		const y = a.Y( a.ys[ i ] );
		line( ctx, b.x, y, b.x + b.w, y, grid, 1 );
		write( ctx, a.yLabels[ i ], b.x - 5, y, color || P.muted, small, 'right' );

	}

	const zero = a.y0 < 0 && a.y1 > 0 ? a.Y( 0 ) : b.y + b.h;
	line( ctx, b.x, zero, b.x + b.w, zero, ink, 1.2 );
	line( ctx, b.x, b.y, b.x, b.y + b.h, ink, 1.2 );
	write( ctx, a.xName, b.x + b.w, b.y + b.h + small * 2.2, P.text, small, 'right' );
	write( ctx, a.yName, b.x - 2, b.y - size * 0.8, color || P.text, size, 'left' );

}

/**
 * Strokes a function across a chart, from one value of x to another.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} a
 * @param {function(number):number} fn
 * @param {string} color
 * @param {number} [width=2.5]
 * @param {Array<number>} [dash]
 * @param {number} [n=200]
 * @param {number} [from=0] - Fraction across where the line starts.
 * @param {number} [to=1]
 */
function trace( ctx, a, fn, color, width = 2.5, dash = SOLID, n = 200, from = 0, to = 1 ) {

	ctx.save();
	ctx.beginPath();
	ctx.rect( a.box.x - 2, a.box.y - 3, a.box.w + 4, a.box.h + 6 );
	ctx.clip();
	ctx.beginPath();
	for ( let i = 0; i <= n; i ++ ) {

		const x = a.at( from + ( to - from ) * i / n ), X = a.X( x ), Y = a.free( fn( x ) );
		i === 0 ? ctx.moveTo( X, Y ) : ctx.lineTo( X, Y );

	}

	ctx.lineJoin = 'round';
	ctx.setLineDash( dash );
	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.stroke();
	ctx.restore();

}

/**
 * Strokes recorded samples across a chart, sample i at x0 + i·dx.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} a
 * @param {Float32Array} values
 * @param {number} count - How many to draw.
 * @param {number} dx - Spacing in the chart's x units.
 * @param {number} scale - Multiplies each value.
 * @param {string} color
 * @param {number} [width=2.4]
 * @param {number} [start=0] - The first sample's index in a ring of `values.length`.
 * @param {number} [x0=a.x0]
 */
function samples( ctx, a, values, count, dx, scale, color, width = 2.4, start = 0, x0 = a.x0 ) {

	if ( count < 2 ) return;
	const n = values.length;
	ctx.beginPath();
	for ( let i = 0; i < count; i ++ ) {

		const X = a.X( x0 + i * dx ), Y = a.Y( values[ ( start + i ) % n ] * scale );
		i === 0 ? ctx.moveTo( X, Y ) : ctx.lineTo( X, Y );

	}

	ctx.lineJoin = 'round';
	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.stroke();

}

/** Readings in a column: [ text, colour ] pairs. */
function readings( ctx, x, y, rows, size, align = 'left' ) {

	for ( let i = 0; i < rows.length; i += 2 ) write( ctx, rows[ i ], x, y + size * 1.35 * i / 2, rows[ i + 1 ], size, align );

}

/** Ticks of a frequency axis and their text. */
const HZ = ( f ) => f >= 1000 ? `${ f / 1000 }k` : String( f );

// --- the lumped mass, spring and losses, drawn ------------------------------------------------------------------------------

/**
 * Where the lumped model sits in a figure: the fixed frame on the left, the block's middle at rest, the height of its
 * middle, how many pixels a millimetre of excursion is drawn, and the block's size. The excursion is drawn larger than the
 * block, whose size means nothing.
 *
 * @param {number} left - Where the frame's face is, px.
 * @param {number} right - Where the drawing may reach, px.
 * @param {number} y - Middle height, px.
 * @param {number} height - The block's height, px.
 * @return {{wall: number, zero: number, y: number, scale: number, bw: number, bh: number}}
 */
function layout( left, right, y, height, out = {} ) {

	out.bw = Math.min( height * 1.15, ( right - left ) * 0.22 );
	out.bh = height;
	out.wall = left;
	out.zero = right - out.bw * 0.5 - ( right - left ) * 0.2;
	const gap = out.zero - out.bw / 2 - left;
	out.scale = gap * 0.075; // ±4 mm moves the block by three tenths of the spring's length either way
	out.y = y;
	return out;

}

/**
 * The fixed frame, hatched as a cut part, that the spring and the losses hang from.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Its face.
 * @param {number} y0
 * @param {number} y1
 */
function frame( ctx, x, y0, y1 ) {

	const w = 14, iron = '#C9CDD2', edge = shade( iron );
	ctx.save();
	ctx.beginPath();
	ctx.rect( x - w, y0, w, y1 - y0 );
	ctx.fillStyle = shade( iron, 0.92 );
	ctx.fill();
	ctx.clip();
	ctx.lineCap = 'butt';
	for ( let d = - ( y1 - y0 ); d < w + ( y1 - y0 ); d += 7 ) line( ctx, x - w + d, y1, x - w + d + ( y1 - y0 ), y0, shade( iron, 1.07 ), 2.5 );
	ctx.restore();
	ctx.strokeStyle = edge;
	ctx.lineWidth = 1.2;
	ctx.strokeRect( x - w, y0, w, y1 - y0 );

}

/**
 * A dashpot: a cylinder of oil fixed to the frame and a piston on a rod from the moving block, which drags in it.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0 - The frame's face.
 * @param {number} x1 - The block's face.
 * @param {number} gap - The length between them at rest, px.
 * @param {number} y
 * @param {number} h - Half the cylinder's height, px.
 */
function dashpot( ctx, x0, x1, gap, y, h ) {

	const P = palette(), ink = shade( STEEL, 0.55 ), c0 = x0 + gap * 0.1, c1 = x0 + gap * 0.88, piston = x1 - gap * 0.45;
	line( ctx, x0, y, c0, y, ink, 2.4 );
	ctx.fillStyle = faded( P.c3, 0.13 );
	ctx.fillRect( c0, y - h, c1 - c0, 2 * h );
	ctx.beginPath();
	ctx.moveTo( c1, y - h );
	ctx.lineTo( c0, y - h );
	ctx.lineTo( c0, y + h );
	ctx.lineTo( c1, y + h );
	ctx.lineWidth = 2.4;
	ctx.strokeStyle = ink;
	ctx.stroke();
	line( ctx, piston, y, x1, y, ink, 2.4 );
	ctx.fillStyle = STEEL;
	ctx.fillRect( piston - 3, y - h + 3, 6, 2 * h - 6 );
	ctx.strokeStyle = ink;
	ctx.lineWidth = 1.2;
	ctx.strokeRect( piston - 3, y - h + 3, 6, 2 * h - 6 );

}

/**
 * The moving parts as one block on the suspension's spring and losses, with a millimetre scale under it marked with the
 * linear range and the end stops.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} L - From `layout`.
 * @param {number} x - Excursion, m.
 * @param {number} size - Of the text, px.
 * @param {Object} [o]
 * @param {string} [o.mass='4.7 g'] - Written on the block.
 * @param {boolean} [o.names=true] - Name the spring and the losses.
 * @param {boolean} [o.scale=true] - Draw the millimetre scale.
 * @return {number} The block's middle across, px.
 */
function lumped( ctx, L, x, size, { mass = '4.7 g', names = true, scale = true } = {} ) {

	const P = palette(), X = L.zero + Math.max( - 4.6, Math.min( 4.6, x * 1000 ) ) * L.scale, left = X - L.bw / 2, gap = L.zero - L.bw / 2 - L.wall;
	const ys = L.y - L.bh * 0.24, yd = L.y + L.bh * 0.24, small = Math.round( size * 0.85 );
	frame( ctx, L.wall, L.y - L.bh * 0.62, L.y + L.bh * 0.62 );
	coil( ctx, L.wall, ys, left, ys, { turns: 9, radius: L.bh * 0.15, wire: Math.max( 2.4, L.bh * 0.045 ), lead: 6, color: STEEL } );
	dashpot( ctx, L.wall, left, gap, yd, L.bh * 0.13 );
	// the block
	ctx.beginPath();
	ctx.roundRect( left, L.y - L.bh / 2, L.bw, L.bh, 6 );
	ctx.fillStyle = P.c1;
	ctx.fill();
	ctx.strokeStyle = shade( P.c1 );
	ctx.lineWidth = 1.2;
	ctx.stroke();
	ctx.beginPath();
	ctx.roundRect( left + 5, L.y - L.bh / 2 + 5, L.bw - 10, L.bh - 10, 3 );
	ctx.strokeStyle = shade( P.c1, 0.82 );
	ctx.stroke();
	label( ctx, mass, X, L.y, { color: '#3A2410', size, halo: 0, weight: 600 } );
	if ( names ) {

		write( ctx, `spring, ${ Math.round( STIFF ) } N/m`, L.wall + gap * 0.42, ys - L.bh * 0.15 - small * 0.9, P.text, small );
		write( ctx, `losses, ${ numeral( RMS, 2 ) } N s/m`, L.wall + gap * 0.42, yd + L.bh * 0.13 + small * 1.05, P.text, small );

	}

	if ( scale ) {

		// millimetres of excursion, the linear range shaded and the end stops dark
		const y = L.y + L.bh / 2 + small * 1.1, s = L.scale;
		ctx.fillStyle = faded( P.c1, 0.16 );
		ctx.fillRect( L.zero - 2 * s, y - 4, 4 * s, 8 );
		line( ctx, L.zero - 4 * s, y, L.zero + 4 * s, y, faded( P.ink, 0.5 ), 1.2 );
		for ( let mm = - 4; mm <= 4; mm ++ ) line( ctx, L.zero + mm * s, y - ( mm % 2 === 0 ? 5 : 3 ), L.zero + mm * s, y + ( mm % 2 === 0 ? 5 : 3 ), faded( P.ink, 0.5 ), 1.2 );
		for ( const side of [ - 1, 1 ] ) {

			ctx.fillStyle = P.ink;
			ctx.fillRect( L.zero + side * 4 * s - 1.5, y - 8, 3, 16 );

		}

		for ( let mm = - 4; mm <= 4; mm += 2 ) write( ctx, numeral( mm ), L.zero + mm * s, y + small * 1.25, P.muted, small );
		write( ctx, 'mm', L.zero + 4 * s + small * 0.7, y + small * 1.25, P.muted, small, 'left' );
		ctx.beginPath();
		ctx.moveTo( X, y - 2 );
		ctx.lineTo( X - 5, y - 10 );
		ctx.lineTo( X + 5, y - 10 );
		ctx.closePath();
		ctx.fillStyle = shade( P.c1, 0.8 );
		ctx.fill();

	}

	return X;

}

/** A round grip that marks something the reader can drag. */
function grip( ctx, x, y, active ) {

	const P = palette();
	circle( ctx, x, y, active ? 17 : 15, faded( P.c3, active ? 0.28 : 0.16 ) );
	circle( ctx, x, y, active ? 9 : 8, P.c3, P.paper, 2 );

}

/** A held point for a Handle's `limit`, reused so that a drag creates nothing. */
function along( y ) {

	const held = { x: 0, y: 0 };
	return ( lo, hi ) => ( p ) => {

		held.x = Math.max( lo(), Math.min( hi(), p.x ) );
		held.y = y();
		return held;

	};

}

/**
 * A voltmeter: a dark case with a window that shows the reading and two sockets, red for (+) and black for (−).
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Left of the case, px.
 * @param {number} y - Top.
 * @param {number} w
 * @param {string} text
 * @param {Object} jacks - Receives `plus` and `minus`, each `{x, y}`.
 */
function voltmeter( ctx, x, y, w, text, jacks ) {

	const P = palette(), h = w * 1.25, size = Math.round( w * 0.19 );
	ctx.beginPath();
	ctx.roundRect( x, y, w, h, w * 0.1 );
	ctx.fillStyle = '#3B4047';
	ctx.fill();
	ctx.beginPath();
	ctx.roundRect( x + w * 0.1, y + w * 0.12, w * 0.8, w * 0.42, w * 0.04 );
	ctx.fillStyle = '#C9D3C2';
	ctx.fill();
	label( ctx, text, x + w * 0.5, y + w * 0.34, { color: '#1E2420', size, halo: 0 } );
	label( ctx, 'volts', x + w * 0.5, y + w * 0.72, { color: '#D9DBDD', size: Math.round( size * 0.75 ), halo: 0 } );
	jacks.plus.x = x + w * 0.27;
	jacks.minus.x = x + w * 0.73;
	jacks.plus.y = jacks.minus.y = y + h - w * 0.2;
	circle( ctx, jacks.plus.x, jacks.plus.y, w * 0.08, P.c5, '#1A1C1F', 1.5 );
	circle( ctx, jacks.minus.x, jacks.minus.y, w * 0.08, '#202326', '#8A8F96', 1.5 );

}

/** A test lead from a socket to a point, sagging between them. */
function lead( ctx, from, x, y, color ) {

	ctx.beginPath();
	ctx.moveTo( from.x, from.y );
	ctx.bezierCurveTo( from.x, from.y + 40, x, y + 50, x, y );
	ctx.lineCap = 'round';
	ctx.strokeStyle = color;
	ctx.lineWidth = 3;
	ctx.stroke();
	circle( ctx, x, y, 3.5, color );

}

// --- the circuit, drawn ----------------------------------------------------------------------------------------------------

/**
 * The driver as its circuit: an amplifier on the left, with a resistance added after it if asked, the coil's resistance and
 * inductance along the top, and the moving cone as the coil sees it on the right, its mass a capacitance, its spring an
 * inductance and its losses a resistance, all in parallel, with the back voltage across them.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} b - Where the loop runs, px.
 * @param {Object} o
 * @param {number} o.phase - How far the charge has moved, px.
 * @param {Float32Array} o.top - Six numbers, filled here: the wire the charge runs along from the amplifier to the cone.
 * @param {Float32Array} o.bottom - Six more, for the way back.
 * @param {string} o.source - Text by the amplifier.
 * @param {string} o.back - Text for the back voltage.
 * @param {?string} [o.added=null] - Text by a resistance added after the amplifier, or null for none.
 * @param {number} o.size - Of the text, px.
 */
function loop( ctx, b, o ) {

	const P = palette(), ink = P.ink, small = Math.round( o.size * 0.85 );
	const x0 = b.x, x1 = b.x + b.w, y0 = b.y, y1 = b.y + b.h, ym = ( y0 + y1 ) / 2 - ( o.added ? b.h * 0.1 : 0 );
	const c0 = x0 + b.w * 0.56, c2 = x1, c1 = ( c0 + c2 ) / 2, t0 = y0 + b.h * 0.34, t1 = y1 - b.h * 0.2, r = Math.min( 16, b.h * 0.13 );
	const top = o.top, bottom = o.bottom;
	top[ 0 ] = x0; top[ 1 ] = ym - r; top[ 2 ] = x0; top[ 3 ] = y0; top[ 4 ] = c0; top[ 5 ] = y0;
	bottom[ 0 ] = c0; bottom[ 1 ] = y1; bottom[ 2 ] = x0; bottom[ 3 ] = y1; bottom[ 4 ] = x0; bottom[ 5 ] = ym + r;
	circuit.wire( ctx, top, ink, 2.2 );
	circuit.wire( ctx, bottom, ink, 2.2 );
	line( ctx, c0, y0, c2, y0, ink, 2.2 );
	line( ctx, c0, y1, c2, y1, ink, 2.2 );
	circuit.charge( ctx, top, o.phase, P.c0, { gap: 18, radius: 2.8 } );
	circuit.charge( ctx, bottom, o.phase, P.c0, { gap: 18, radius: 2.8 } );
	// the amplifier
	circle( ctx, x0, ym, r, P.paper, P.c3, 2.2 );
	ctx.beginPath();
	for ( let i = 0; i <= 16; i ++ ) {

		const t = i / 16, x = x0 - r * 0.6 + r * 1.2 * t, y = ym - Math.sin( t * TAU ) * r * 0.4;
		i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

	}

	ctx.strokeStyle = P.c3;
	ctx.lineWidth = 2;
	ctx.stroke();
	write( ctx, o.source, x0 + r + 6, ym, P.c3, small, 'left' );
	if ( o.added ) {

		const a0 = ym + r + b.h * 0.08, a1 = y1 - b.h * 0.08;
		ctx.fillStyle = P.paper;
		ctx.fillRect( x0 - 4, a0, 8, a1 - a0 );
		circuit.resistor( ctx, x0, a0, x0, a1, 6 );
		write( ctx, o.added, x0 + 12, ( a0 + a1 ) / 2, P.text, small, 'left' );

	}

	// the coil: resistance and inductance
	const r0 = x0 + b.w * 0.12, r1 = x0 + b.w * 0.26, l0 = x0 + b.w * 0.3, l1 = x0 + b.w * 0.46;
	ctx.fillStyle = P.paper;
	ctx.fillRect( r0, y0 - 9, l1 - r0, 18 );
	circuit.resistor( ctx, r0, y0, r1, y0, 6 );
	line( ctx, r1, y0, l0, y0, ink, 2.2 );
	circuit.inductance( ctx, l0, y0, l1, 3 );
	ctx.setLineDash( DASH );
	ctx.strokeStyle = faded( ink, 0.35 );
	ctx.lineWidth = 1;
	ctx.strokeRect( r0 - 6, y0 - 16, l1 - r0 + 12, 30 );
	ctx.setLineDash( SOLID );
	write( ctx, 'the coil', ( r0 + l1 ) / 2, y0 - 16 - small * 0.8, P.muted, small );
	write( ctx, '6.7 Ω', ( r0 + r1 ) / 2, y0 + 14 + small * 0.75, P.text, small );
	write( ctx, '0.9 mH', ( l0 + l1 ) / 2, y0 + 14 + small * 0.75, P.text, small );
	// the moving cone as the coil sees it: three branches in parallel
	line( ctx, c0, y0, c0, t0, ink, 2.2 );
	line( ctx, c1, y0, c1, t0, ink, 2.2 );
	line( ctx, c2, y0, c2, t0, ink, 2.2 );
	line( ctx, c0, t1, c0, y1, ink, 2.2 );
	line( ctx, c1, t1, c1, y1, ink, 2.2 );
	line( ctx, c2, t1, c2, y1, ink, 2.2 );
	circuit.capacitor( ctx, c0, t0, t1, 10 );
	ctx.save();
	ctx.translate( c1, t0 );
	ctx.rotate( Math.PI / 2 );
	circuit.inductance( ctx, 0, 0, t1 - t0, 3 );
	ctx.restore();
	circuit.resistor( ctx, c2, t0, c2, t1, 6 );
	const mid = ( t0 + t1 ) / 2;
	write( ctx, 'mass', c0 + 13, mid, P.text, small, 'left' );
	write( ctx, 'spring', c1 + 11, mid, P.text, small, 'left' );
	write( ctx, 'losses', c2 + 10, mid, P.text, small, 'left' );
	const bx = c0 - 10, bw = c2 + small * 3.3 - bx, by = y0 + b.h * 0.12, bh = y1 - b.h * 0.08 - by;
	ctx.setLineDash( DASH );
	ctx.strokeStyle = faded( P.c2, 0.7 );
	ctx.lineWidth = 1.2;
	ctx.strokeRect( bx, by, bw, bh );
	ctx.setLineDash( SOLID );
	write( ctx, 'the moving cone, as the coil feels it', bx + bw / 2, y1 + small * 1.3, P.c2, small );
	// the back voltage across it
	write( ctx, o.back, bx + bw / 2, ( by + t0 ) / 2, P.c2, small );

}

// --- the motor around the coil, drawn in section -----------------------------------------------------------------------------

/**
 * The motor cut in half along its axis, the axis running across the figure with the front (the cone's side) to the right,
 * drawn to the fact sheet's sizes: the back plate and the pole, the ferrite ring, the front plate with the 4 mm gap, and the
 * 8 mm winding on its former, moved by the excursion. The bore of the ring, the pole and the plate's hole are the sheet's
 * assumptions, and so is the winding's thickness. Millimetres along the axis count from the back face of the back plate.
 */
const MOTOR = {
	back: 3.8, // back plate, measured
	plateR: 32.25, // both plates' radius, measured
	magnet: [ 3.8, 14.4 ], // ferrite ring, measured thickness
	magnetR: [ 16, 35 ], // outside exact, bore assumed
	front: [ 14.4, 18.4 ], // front plate, exact 4 mm
	hole: 10.5, // front plate's hole radius, assumed
	pole: 9.5, // pole radius, assumed
	coil: [ 9.75, 10.35 ], // the winding across the gap, about 0.6 mm thick: about three layers of about 0.17 mm wire, an estimate
	former: 9.65, // inner face of the former, assumed
	height: 8, // winding, exact
	wire: 8 / 43 // mm along the coil for each turn of a layer, from the estimate of about 130 turns in three layers
};

/**
 * Fills a cut face and hatches it at 45 degrees, as a part cut through is drawn, then outlines it. The face is the path
 * already begun on the context.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} color
 * @param {string} hatch
 * @param {string} edge
 * @param {{x0: number, y0: number, x1: number, y1: number}} box - Bounds of the face, px.
 * @param {number} [pitch=7]
 */
function cutFace( ctx, color, hatch, edge, box, pitch = 7 ) {

	ctx.fillStyle = color;
	ctx.fill();
	ctx.strokeStyle = edge;
	ctx.lineWidth = 1.3;
	ctx.stroke();
	ctx.save();
	ctx.clip();
	ctx.beginPath();
	const h = box.y1 - box.y0;
	for ( let d = box.x0 - h; d < box.x1; d += pitch ) {

		ctx.moveTo( d, box.y1 );
		ctx.lineTo( d + h, box.y0 );

	}

	ctx.strokeStyle = hatch;
	ctx.lineWidth = 1;
	ctx.stroke();
	ctx.restore();

}

/**
 * Draws the motor's section and the coil in it.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} ox - Where the back face of the back plate is, px.
 * @param {number} oy - Where the axis is, px.
 * @param {number} s - px per mm.
 * @param {number} x - Excursion, mm.
 * @param {Object} out - Receives `lead`, `{x, y}`, where the coil's leads leave it, `tip`, where the former meets the cone,
 *     and `box`, a scratch rectangle.
 */
function motor( ctx, ox, oy, s, x, out ) {

	const P = palette(), X = ( mm ) => ox + mm * s, Y = ( r ) => oy - r * s, steel = '#D9DCE0', hatch = '#AEB3B9', edge = '#6E747B', box = out.box;
	const rect = ( x0, r0, x1, r1 ) => {

		ctx.beginPath();
		ctx.rect( X( x0 ), Y( r1 ), ( x1 - x0 ) * s, ( r1 - r0 ) * s );
		box.x0 = X( x0 );
		box.x1 = X( x1 );
		box.y0 = Y( r1 );
		box.y1 = Y( r0 );

	};

	// back plate and pole, one piece of steel
	ctx.beginPath();
	ctx.moveTo( X( 0 ), Y( 0 ) );
	ctx.lineTo( X( 0 ), Y( MOTOR.plateR ) );
	ctx.lineTo( X( MOTOR.back ), Y( MOTOR.plateR ) );
	ctx.lineTo( X( MOTOR.back ), Y( MOTOR.pole ) );
	ctx.lineTo( X( MOTOR.front[ 1 ] ), Y( MOTOR.pole ) );
	ctx.lineTo( X( MOTOR.front[ 1 ] ), Y( 0 ) );
	ctx.closePath();
	box.x0 = X( 0 );
	box.x1 = X( MOTOR.front[ 1 ] );
	box.y0 = Y( MOTOR.plateR );
	box.y1 = Y( 0 );
	cutFace( ctx, steel, hatch, edge, box );
	rect( MOTOR.magnet[ 0 ], MOTOR.magnetR[ 0 ], MOTOR.magnet[ 1 ], MOTOR.magnetR[ 1 ] );
	cutFace( ctx, '#5B5E63', '#73777D', '#33363A', box, 4 );
	rect( MOTOR.front[ 0 ], MOTOR.hole, MOTOR.front[ 1 ], MOTOR.plateR );
	cutFace( ctx, steel, hatch, edge, box );
	// the field across the gap
	ctx.fillStyle = faded( P.c3, 0.28 );
	ctx.fillRect( X( MOTOR.front[ 0 ] ), Y( MOTOR.hole ), 4 * s, ( MOTOR.hole - MOTOR.pole ) * s );
	// the former, and the winding on it with each turn of the outer layer, moved by the excursion
	const c0 = 16.4 - MOTOR.height / 2 + x, c1 = c0 + MOTOR.height, tip = MOTOR.front[ 1 ] + 9 + x;
	ctx.fillStyle = '#E3D3A8';
	ctx.fillRect( X( c0 - 0.6 ), Y( MOTOR.coil[ 0 ] ), ( tip - c0 + 0.6 ) * s, ( MOTOR.coil[ 0 ] - MOTOR.former ) * s + 1 );
	const turns = Math.round( MOTOR.height / MOTOR.wire ), g = MOTOR.wire * s, rw = Math.max( 0.6, g * 0.46 ), yc = Y( MOTOR.coil[ 1 ] ) + rw;
	ctx.fillStyle = '#8F5E3A';
	ctx.fillRect( X( c0 ), Y( MOTOR.coil[ 1 ] ), MOTOR.height * s, ( MOTOR.coil[ 1 ] - MOTOR.coil[ 0 ] ) * s );
	for ( let pass = 0; pass < 2; pass ++ ) {

		// the turns inside the front plate's 4 mm are in the field and drawn bright
		ctx.beginPath();
		for ( let i = 0; i < turns; i ++ ) {

			const a = c0 + ( i + 0.5 ) * MOTOR.wire, inside = a > MOTOR.front[ 0 ] && a < MOTOR.front[ 1 ];
			if ( inside !== ( pass === 1 ) ) continue;
			ctx.moveTo( X( a ) + rw, yc );
			ctx.arc( X( a ), yc, rw, 0, TAU );

		}

		ctx.fillStyle = pass === 1 ? '#E39A5E' : '#B27849';
		ctx.fill();

	}

	// the axis
	line( ctx, X( - 1.5 ), oy, X( tip + 4 ), oy, faded( P.ink, 0.45 ), 1, [ 10, 3, 2, 3 ] );
	out.lead.x = X( c1 );
	out.lead.y = Y( MOTOR.coil[ 1 ] );
	out.tip.x = X( tip );
	out.tip.y = Y( ( MOTOR.coil[ 0 ] + MOTOR.former ) / 2 );

}

// --- the figures -------------------------------------------------------------------------------------------------------------

const PLUCK = 1.5e-3; // m, where a pluck starts
/** Published impedance read off the maker's curve, Hz and Ω. */
const PUBLISHED = [[ 20, 7.8 ], [ 30, 9.3 ], [ 40, 12.2 ], [ 45, 14.4 ], [ 50, 18.7 ], [ 55, 24.6 ], [ 60, 31.7 ], [ 63, 33.3 ], [ 64, 34.1 ], [ 70, 28.9 ], [ 75, 24.3 ], [ 80, 20.2 ], [ 90, 15.2 ], [ 100, 12.6 ], [ 120, 10.0 ], [ 150, 8.5 ], [ 200, 7.4 ], [ 230, 7.0 ], [ 300, 7.0 ], [ 500, 7.0 ], [ 700, 7.4 ], [ 1000, 8.1 ], [ 2000, 9.3 ], [ 3000, 11.1 ], [ 4000, 12.2 ], [ 5000, 14.1 ], [ 6000, 14.8 ], [ 7000, 16.3 ], [ 8000, 17.0 ], [ 10000, 18.9 ], [ 12000, 20.4 ], [ 15000, 22.2 ]];

export const figures = [
	{
		id: 'mass-pluck',
		title: 'One mass on one spring',
		text: 'The cone, the coil, the dust cap and the moving halves of the surround and the spider all move together, so for now they become one <span class="naz-c1">mass of 4.7 grams</span>, about half a gram of it air that moves with the cone, held by a spring of 736 newtons a metre and slowed by losses of 0.68 newton seconds a metre, both worked out from the published figures, and when it is plucked, here every few seconds or by dragging the block and letting go, it rings at 63 times a second and each swing keeps only about a third of the one before, as a mechanical Q of 2.74 says, so that it has stopped within three or four swings, all slowed fifty times.',
		controls: [],
		build( container ) {

			const P = palette(), s = new Float64Array( [ PLUCK, 0 ] ), L = {}, N = 500, DT = 0.2e-3, record = new Float32Array( N );
			const a = axes( { x0: 0, x1: N * DT * 1000, y0: - 2, y1: 2, xs: [ 0, 20, 40, 60, 80, 100 ], ys: [ - 2, - 1, 0, 1, 2 ], xName: 'milliseconds after letting go', yName: 'excursion, mm' } );
			const state = { count: 0, since: 0, idle: 0, from: PLUCK, held: false };
			const ratio = Math.exp( - TAU / ( 2 * D.Qms ) / Math.sqrt( 1 - 1 / ( 4 * D.Qms * D.Qms ) ) );
			const cycle = `one swing every ${ ( 1000 / D.fs ).toFixed( 1 ) } ms`, keep = `each swing ${ Math.round( ratio * 100 ) } % of the last`;
			const narrow = [ `rings at 63 Hz, ${ cycle }`, P.c1, `${ keep }, slowed 50 times`, P.text ], broad = [ 'rings at 63 Hz', P.c1, cycle, P.text, keep, P.text, 'mechanical Q 2.74', P.muted, 'slowed 50 times', P.muted ];
			const decay = W0 / ( 2 * D.Qms );
			const envelope = ( t ) => state.from * 1000 * Math.exp( - decay * t / 1000 ), under = ( t ) => - envelope( t );
			let wide = true;
			const limit = along( () => L.y / ( fig.width || 1 ) );
			const hold = new Handle( { x: 0.5, y: 0.2, radius: 30, limit: limit( () => ( L.zero - 4 * L.scale ) / fig.width, () => ( L.zero + 4 * L.scale ) / fig.width ) } );

			function pluck( x ) {

				s[ 0 ] = x;
				s[ 1 ] = 0;
				state.from = x;
				state.count = 0;
				state.since = 0;
				state.idle = 0;

			}

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.8 : 1.75,
				animated: true,
				resettable: true,
				fixedStep: STEP,
				label: 'The moving parts of the speaker drawn as one block on a spring and a dashpot, plucked and ringing, with its excursion plotted after it is let go',
				resize( f ) {

					wide = f.width >= 600;

				},
				step( f, h ) {

					const hs = h / SLOW;
					if ( hold.active ) {

						const target = ( hold.x * f.width - L.zero ) / L.scale * 1e-3;
						s[ 0 ] += ( target - s[ 0 ] ) * ( 1 - Math.exp( - h / 0.04 ) );
						s[ 1 ] = 0;
						state.held = true;
						return;

					}

					if ( state.held ) {

						state.held = false;
						pluck( s[ 0 ] );

					}

					oscillate( s, 0, hs );
					state.since += hs;
					while ( state.since >= DT && state.count < N ) {

						state.since -= DT;
						record[ state.count ++ ] = s[ 0 ] * 1000;

					}

					if ( state.count >= N ) {

						state.idle += h;
						if ( state.idle > 1.2 ) pluck( state.from >= 0 ? - PLUCK : PLUCK );

					}

				},
				reset() {

					pluck( PLUCK );

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( wide ? 15 : 13 ), small = Math.round( size * 0.85 );
					const top = wide ? H * 0.06 : H * 0.05, bh = wide ? Math.min( 70, H * 0.17 ) : Math.min( 56, H * 0.12 );
					layout( wide ? W * 0.1 : W * 0.1, wide ? W * 0.62 : W * 0.95, top + bh * 0.6 + size * 1.6, bh, L );
					const X = lumped( ctx, L, s[ 0 ], size );
					if ( ! hold.active ) {

						hold.x = X / W;
						hold.y = L.y / W;

					}

					grip( ctx, X, L.y - L.bh / 2 - 1, hold.active );
					write( ctx, 'drag the block and let go', X, L.y - L.bh / 2 - size * 1.5, P.c3, small );
					const rx = wide ? W * 0.7 : W * 0.1, ry = wide ? top + size * 0.6 : L.y + L.bh / 2 + size * 3.6;
					readings( ctx, rx, ry, wide ? broad : narrow, small );
					// the excursion since it was let go, and the envelope that the losses set
					const b = a.box;
					b.x = W * ( wide ? 0.08 : 0.14 );
					b.w = W - b.x - 60;
					b.y = wide ? H * 0.5 : ry + small * 4;
					b.h = H - b.y - BELOW;
					chart( ctx, a, size, P.c1 );
					ctx.fillStyle = faded( P.c1, 0.07 );
					ctx.fillRect( b.x, a.Y( 2 ), b.w, a.Y( - 2 ) - a.Y( 2 ) );
					trace( ctx, a, envelope, faded( P.ink, 0.5 ), 1.3, DASH );
					trace( ctx, a, under, faded( P.ink, 0.5 ), 1.3, DASH );
					samples( ctx, a, record, state.count, DT * 1000, 1, P.c1, 2.4 );
					write( ctx, 'dies away as the losses allow', a.X( 30 ), a.Y( envelope( 30 ) ) - small * 0.9, P.muted, small, 'left' );
					write( ctx, 'linear range ±2 mm', b.x + b.w - 4, a.Y( 2 ) + small * 0.9, faded( P.c1, 0.9 ), small, 'right' );

				}
			} );
			fig.addHandle( hold );
			return fig;

		}
	},
	{
		id: 'mass-push',
		title: 'A steady push',
		text: 'Push the same mass back and forth with a steady swing of 0.43 newtons, what a tenth of an amp in the coil gives, and slowly it simply follows the spring, about 0.6 millimetres either way, but near 63 times a second each push arrives just as the mass is already moving that way, so the <span class="naz-c1">swing</span> builds up to 1.6 millimetres, nearly the 2 millimetres the coil can move and stay linear, while above it the mass can no longer keep up and the swing falls by four times for each doubling of the frequency, and the motion is slowed so that the eye can follow, less at low frequencies than at high.',
		controls: [ 'slider' ],
		build( container, freqEl ) {

			const P = palette(), F0 = 0.1 * D.Bl, s = new Float64Array( 2 ), L = {}, BINS = 160, xs = new Float32Array( BINS ), fs = new Float32Array( BINS );
			const amp = axes( { x0: 20, x1: 500, y0: 0, y1: 2, log: true, xs: [ 20, 50, 100, 200, 500 ], ys: [ 0, 0.5, 1, 1.5, 2 ], xText: HZ, xName: 'frequency, Hz', yName: 'swing, mm' } );
			const scope = axes( { x0: 0, x1: 2, y0: - 1.2, y1: 1.2, xs: [ 0, 1, 2 ], ys: [], xText: ( v ) => v === 0 ? '' : `${ v } turn${ v > 1 ? 's' : '' }`, xName: 'swings of the push', yName: '' } );
			const swing = ( f ) => {

				const w = TAU * f;
				return F0 / Math.hypot( STIFF - D.M * w * w, RMS * w ) * 1000;

			};

			const spring = () => F0 / STIFF * 1000, mass = ( f ) => F0 / ( D.M * TAU * TAU * f * f ) * 1000;
			const state = { phase: 0, peak: 0, measured: 0, slow: 1 };
			const freqText = reading( '{0} Hz', 0 ), swingText = reading( 'swing ±{0} mm', 2 ), lagText = reading( 'lags the push by {0}°', 0 ), slowText = reading( 'slowed {0} times', 0 );
			let wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.7 : 2,
				animated: true,
				fixedStep: STEP,
				label: 'The lumped mass pushed back and forth by a steady force, with its swing plotted against the frequency of the push',
				params: { f: 40 },
				resize( f ) {

					wide = f.width >= 600;

				},
				step( f, h ) {

					const hz = f.params.f;
					state.slow = 40 * Math.sqrt( hz / D.fs );
					const hs = h / state.slow, before = state.phase;
					oscillate( s, F0 * Math.sin( state.phase + Math.PI * hz * hs ), hs ); // the push at the middle of the step
					state.phase += TAU * hz * hs;
					state.peak = Math.max( state.peak, Math.abs( s[ 0 ] ) );
					const turns = state.phase / TAU, bin = Math.floor( ( turns % 2 ) / 2 * BINS );
					xs[ bin ] = s[ 0 ] * 1000;
					fs[ bin ] = Math.sin( state.phase );
					if ( Math.floor( turns ) !== Math.floor( before / TAU ) ) {

						state.measured = state.peak * 1000;
						state.peak = 0;
						if ( state.phase > 1e6 ) state.phase -= TAU * 1e5;

					}

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( wide ? 15 : 13 ), small = Math.round( size * 0.85 ), hz = f.params.f;
					const bh = wide ? Math.min( 64, H * 0.15 ) : Math.min( 52, H * 0.09 );
					layout( W * 0.06, wide ? W * 0.46 : W * 0.94, ( wide ? H * 0.1 : H * 0.07 ) + bh * 0.6 + size, bh, L );
					const X = lumped( ctx, L, s[ 0 ], size, { names: wide } );
					const push = F0 * Math.sin( state.phase ), len = L.bw * 0.9 * push / F0, ay = L.y - L.bh / 2 - 12;
					if ( Math.abs( len ) > 2 ) forceArrow( ctx, X, ay, X + len, ay, tone( P.c4 ), 0.8 );
					write( ctx, 'push from the coil', X, ay - size * 1.0, P.c4, small );
					// the swing against the frequency: what the model gives, and what the running mass reached in its last swing
					const b = amp.box, w = TAU * hz;
					b.x = wide ? W * 0.58 : W * 0.14;
					b.y = wide ? H * 0.12 : L.y + L.bh / 2 + size * 4.4;
					b.w = wide ? W * 0.37 : W * 0.8;
					b.h = wide ? H * 0.62 : H * 0.3;
					chart( ctx, amp, size, P.c1 );
					trace( ctx, amp, spring, faded( P.ink, 0.4 ), 1.2, DASH );
					trace( ctx, amp, mass, faded( P.ink, 0.4 ), 1.2, DASH );
					write( ctx, 'the spring alone', amp.X( 24 ), amp.Y( spring( 0 ) ) + small * 1.0, P.muted, small, 'left' );
					write( ctx, 'the mass alone', amp.X( 150 ), amp.Y( mass( 150 ) ) - small * 0.9, P.muted, small, 'left' );
					trace( ctx, amp, swing, P.c1, 2.6 );
					const fx = amp.X( hz );
					line( ctx, fx, b.y, fx, b.y + b.h, faded( P.ink, 0.35 ), 1 );
					circle( ctx, fx, amp.Y( state.measured ), 5.5, P.c1, P.paper, 2 );
					// readings
					const lag = Math.atan2( RMS * w, STIFF - D.M * w * w ) * 180 / Math.PI;
					const rx = wide ? W * 0.06 : W * 0.06, ry = wide ? L.y + L.bh / 2 + size * 3.4 : b.y + b.h + size * 3.4;
					readings( ctx, rx, ry, [ freqText( hz ), P.text, swingText( state.measured ), P.c1, lagText( lag ), P.text, slowText( state.slow ), P.muted ], small );
					// the last two swings: the push and the excursion, each to its own height, to show how far one lags the other
					const c = scope.box;
					c.x = wide ? W * 0.27 : W * 0.52;
					c.w = wide ? W * 0.21 : W * 0.43;
					c.y = ry - small * 0.4;
					c.h = small * 4.6;
					chart( ctx, scope, size, P.text );
					const top = Math.max( 1e-4, swing( hz ) );
					samples( ctx, scope, fs, BINS, 2 / BINS, 1, P.c4, 2 );
					samples( ctx, scope, xs, BINS, 2 / BINS, 1 / top, P.c1, 2.4 );

				}
			} );
			fig.slider( freqEl, 'f', { label: 'Frequency of the push', map: ( t ) => 20 * Math.pow( 25, t ), unmap: ( v ) => Math.log( v / 20 ) / Math.log( 25 ), format: ( t ) => `${ Math.round( 20 * Math.pow( 25, t ) ) } hertz`, color: P.c4 } );
			return fig;

		}
	},
	{
		id: 'mass-dynamo',
		title: 'The coil makes a voltage',
		text: 'The coil sits in the magnet’s gap, so when the cone moves it carries the coil’s turns across the field and they make a voltage of their own, <span class="naz-c2">4.29 volts for every metre a second</span>, the same force factor that turns a current into a push, which a voltmeter on the terminals shows as you drag the cone, and when you let go the coil keeps making a voltage as the cone rings, with the figure running fifty times slower than life so that your hand counts as fifty times quicker, and the motor drawn to its published sizes except the bore of the ring, the pole and the plate’s hole, which are assumed.',
		controls: [],
		build( container ) {

			const P = palette(), s = new Float64Array( 2 ), N = 400, DT = 0.25e-3, volts = new Float32Array( N ), out = { lead: { x: 0, y: 0 }, tip: { x: 0, y: 0 }, box: { x0: 0, y0: 0, x1: 0, y1: 0 } };
			const jacks = { plus: { x: 0, y: 0 }, minus: { x: 0, y: 0 } }, geo = { ox: 0, oy: 0, s: 1, tip0: 0 };
			const a = axes( { x0: - N * DT * 1000, x1: 0, y0: - 6, y1: 6, xs: [ - 100, - 75, - 50, - 25, 0 ], ys: [ - 6, - 3, 0, 3, 6 ], xText: ( v ) => String( - v ), xName: 'milliseconds ago', yName: 'voltage, V' } );
			const state = { head: 0, since: 0, held: false, e: 0 };
			const show = reading( '{0}', 2 ), speed = reading( 'cone {0} m/s', 2 ), where = reading( 'excursion {0} mm', 2 );
			const limit = along( () => out.tip.y / ( fig.width || 1 ) );
			const hold = new Handle( { x: 0.3, y: 0.2, radius: 30, limit: limit( () => ( geo.tip0 - 4 * geo.s ) / fig.width, () => ( geo.tip0 + 4 * geo.s ) / fig.width ) } );
			let wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.75 : 1.65,
				animated: true,
				fixedStep: STEP,
				label: 'The motor cut in half with the coil in its gap, a voltmeter on the coil, and the voltage plotted as the cone is dragged and let go',
				resize( f ) {

					wide = f.width >= 600;

				},
				step( f, h ) {

					const hs = h / SLOW;
					if ( hold.active ) {

						// the hand moves the cone; the coil's voltage follows its speed
						const target = ( hold.x * f.width - geo.tip0 ) / geo.s * 1e-3, next = s[ 0 ] + ( target - s[ 0 ] ) * ( 1 - Math.exp( - h / 0.05 ) );
						const u = ( next - s[ 0 ] ) / hs;
						s[ 1 ] += ( u - s[ 1 ] ) * ( 1 - Math.exp( - h / 0.03 ) );
						s[ 0 ] = Math.max( - D.stop, Math.min( D.stop, next ) );

					} else oscillate( s, 0, hs ); // the voltmeter draws no current, so only the suspension's losses slow it

					state.e = D.Bl * s[ 1 ];
					state.since += hs;
					while ( state.since >= DT ) {

						state.since -= DT;
						volts[ state.head ] = state.e;
						state.head = ( state.head + 1 ) % N;

					}

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( wide ? 15 : 13 ), small = Math.round( size * 0.85 );
					geo.s = wide ? Math.min( W * 0.52 / 34, H * 0.88 / 38 ) : Math.min( W * 0.94 / 34, H * 0.44 / 38 );
					geo.ox = W * 0.03 + 1.5 * geo.s;
					geo.oy = H * 0.04 + 37 * geo.s;
					geo.tip0 = geo.ox + ( MOTOR.front[ 1 ] + 9 ) * geo.s;
					motor( ctx, geo.ox, geo.oy, geo.s, s[ 0 ] * 1000, out );
					const X = ( mm ) => geo.ox + mm * geo.s, Y = ( r ) => geo.oy - r * geo.s, x = s[ 0 ] * 1000;
					// names of the parts
					label( ctx, 'ferrite ring', X( 9.1 ), Y( 25.5 ), { color: '#ECEDEE', size: small, halo: 0 } );
					label( ctx, 'pole', X( 11 ), Y( 4.8 ), { color: '#4A5057', size: small, halo: 0 } );
					write( ctx, 'back plate', X( 0 ), Y( 36.4 ), P.text, small, 'left' );
					write( ctx, 'axis', X( MOTOR.front[ 1 ] + 13 ), geo.oy + small * 0.9, P.muted, small, 'right' );
					if ( wide ) {

						callout( ctx, 'front plate, 4 mm', X( 16.4 ), Y( 26 ), X( 22 ), Y( 29 ), P.text );
						callout( ctx, 'gap, 1 tesla', X( 15.2 ), Y( 10.1 ), X( 22 ), Y( 16 ), P.c3 );
						callout( ctx, 'coil, 8 mm', X( 14.4 - 0.8 + x ), Y( MOTOR.coil[ 1 ] ), X( 22 ), Y( 21.5 ), '#9A6A44' );

					} else write( ctx, 'front plate', X( 19.4 ), Y( 26 ), P.text, small, 'left' );

					if ( ! hold.active ) {

						hold.x = out.tip.x / W;
						hold.y = out.tip.y / W;

					}

					grip( ctx, out.tip.x, out.tip.y, hold.active );
					if ( wide ) write( ctx, 'drag the cone', out.tip.x + 22, out.tip.y - size * 0.9, P.c3, small, 'left' );
					else write( ctx, 'drag the cone', out.tip.x, out.tip.y + size * 1.7, P.c3, small );
					// the voltmeter on the coil's two leads, which both leave the winding at its front end
					const mw = wide ? Math.min( W * 0.12, H * 0.22 ) : Math.min( W * 0.21, H * 0.13 ), mx = wide ? W * 0.62 : W - mw - 8, my = wide ? H - mw * 1.25 - 12 : H * 0.03;
					voltmeter( ctx, mx, my, mw, show( state.e ), jacks );
					lead( ctx, jacks.minus, out.lead.x - 3, out.lead.y - 1, '#2A2E33' );
					lead( ctx, jacks.plus, out.lead.x + 1, out.lead.y - 1, P.c5 );
					const rx = wide ? mx + mw + 14 : W * 0.06, ry = wide ? my + small * 1.2 : geo.oy + size * 1.9;
					readings( ctx, rx, ry, [ speed( s[ 1 ] ), P.text, where( x ), P.c1, 'voltage = 4.29 × speed', P.c2 ], small );
					// the voltage over the last tenth of a second
					const b = a.box;
					b.x = wide ? W * 0.62 : W * 0.14;
					b.w = wide ? W * 0.32 : W * 0.8;
					b.y = wide ? size * 2 : ry + small * 5.2;
					b.h = wide ? my - size * 4.6 - b.y : H - b.y - BELOW;
					chart( ctx, a, size, P.c2 );
					samples( ctx, a, volts, N, DT * 1000, 1, P.c2, 2.4, state.head );

				}
			} );
			fig.addHandle( hold );
			return fig;

		}
	},
	{
		id: 'mass-amp',
		title: 'Against the amplifier',
		text: 'Now connect an amplifier giving 2.83 volts, a watt into eight ohms, and run the whole driver on a circuit simulation, with the moving cone standing in as the parts that the coil feels, its mass as 255 microfarads, its spring as 25 millihenries and its losses as 27.1 ohms, and you see the coil’s own <span class="naz-c2">back voltage</span> cancel most of the <span class="naz-c3">amplifier’s</span> near 63 hertz, 80 percent of it, so that only the <span class="naz-c5">difference</span> is left to drive current through the coil and the current dips to 84 milliamps there, against about 380 at 200 hertz, where the cone barely moves and the back voltage is small, with the coil’s inductance taken for now as a plain 0.9 millihenries.',
		controls: [ 'slider' ],
		build( container, freqEl ) {

			const P = palette(), BINS = 200, vs = new Float32Array( BINS ), es = new Float32Array( BINS ), ds = new Float32Array( BINS ), top = new Float32Array( 6 ), bottom = new Float32Array( 6 ), z = { re: 0, im: 0 };
			const c = new Circuit(), na = c.node(), nb = c.node(), nm = c.node(), drive = { v: 0 };
			c.voltageSource( na, 0, () => drive.v );
			const re = c.resistor( na, nb, D.Re );
			c.inductor( nb, nm, D.Le );
			c.capacitor( nm, 0, CMES );
			const spring = c.inductor( nm, 0, LCES );
			c.resistor( nm, 0, RES );
			const scope = axes( { x0: 0, x1: 2, y0: - 4.5, y1: 4.5, xs: [ 0, 1, 2 ], ys: [ - 4, 0, 4 ], xText: ( v ) => v === 0 ? '' : `${ v }`, xName: 'swings of the amplifier', yName: 'volts' } );
			const amps = axes( { x0: 20, x1: 1000, y0: 0, y1: 450, log: true, xs: [ 20, 50, 100, 200, 500, 1000 ], ys: [ 0, 100, 200, 300, 400 ], xText: HZ, xName: 'frequency, Hz', yName: 'current, mA' } );
			const backs = axes( { x0: 20, x1: 1000, y0: 0, y1: 4.5, log: true, xs: [], ys: [ 0, 1, 2, 3, 4 ], xName: '', yName: 'back voltage, V' } );
			const current = ( f ) => D.volts / Math.hypot( impedance( f, 0, true, z ).re, z.im ) * 1000;
			const back = ( f ) => current( f ) / 1000 * motional( f );
			const state = { phase: 0, slow: 1, sum: [ 0, 0, 0, 0 ], rms: [ 0, 0, 0 ], peak: 0, x: 0, time: 0, flow: 0, i: 0 };
			const freqText = reading( '{0} Hz, slowed {1} times', 0, 0 ), iText = reading( 'current {0} mA', 0 ), eText = reading( 'back {0} V', 2 ), dText = reading( 'left to drive current {0} V', 2 ), xText = reading( 'cone swings ±{0} mm', 2 );
			const amp = D.volts * Math.SQRT2, lb = { x: 0, y: 0, w: 1, h: 1 };
			let wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.55 : 1.55,
				animated: true,
				fixedStep: STEP,
				label: 'The speaker as its circuit, driven by an amplifier, with the amplifier’s voltage, the back voltage and their difference over two swings, and the current against frequency',
				params: { f: 63 },
				resize( f ) {

					wide = f.width >= 600;

				},
				step( f, h ) {

					const hz = f.params.f;
					state.slow = 40 * Math.sqrt( hz / D.fs );
					const hs = h / state.slow, before = state.phase;
					state.phase += TAU * hz * hs;
					drive.v = amp * Math.sin( state.phase );
					c.step( hs );
					const v = c.voltage[ na ], e = c.voltage[ nm ], i = c.current[ re ];
					state.i = i;
					const x = c.current[ spring ] * CMS * D.Bl;
					const turns = state.phase / TAU, bin = Math.floor( ( turns % 2 ) / 2 * BINS );
					vs[ bin ] = v;
					es[ bin ] = e;
					ds[ bin ] = v - e;
					const sum = state.sum;
					sum[ 0 ] += i * i * hs;
					sum[ 1 ] += e * e * hs;
					sum[ 2 ] += ( v - e ) * ( v - e ) * hs;
					state.time += hs;
					state.peak = Math.max( state.peak, Math.abs( x ) );
					if ( Math.floor( turns ) !== Math.floor( before / TAU ) ) {

						for ( let k = 0; k < 3; k ++ ) {

							state.rms[ k ] = Math.sqrt( sum[ k ] / state.time );
							sum[ k ] = 0;

						}

						state.x = state.peak;
						state.time = 0;
						state.peak = 0;
						if ( state.phase > 1e6 ) state.phase -= TAU * 1e5;

					}

				},
				update( f, dt ) {

					state.flow += state.i * dt * 600;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( wide ? 15 : 13 ), small = Math.round( size * 0.85 ), hz = f.params.f;
					// the circuit
					lb.x = wide ? W * 0.06 : W * 0.08;
					lb.y = wide ? H * 0.1 : H * 0.05;
					lb.w = wide ? W * 0.4 : W * 0.68;
					lb.h = wide ? H * 0.36 : H * 0.22;
					loop( ctx, lb, { phase: state.flow, top, bottom, source: '2.83 V', back: eText( state.rms[ 1 ] ), size } );
					// the voltages over the last two swings
					const sb = scope.box;
					sb.x = wide ? W * 0.58 : W * 0.14;
					sb.y = wide ? H * 0.1 : lb.y + lb.h + size * 3.4;
					sb.w = wide ? W * 0.37 : W * 0.8;
					sb.h = wide ? H * 0.3 : H * 0.16;
					chart( ctx, scope, size, P.text );
					samples( ctx, scope, vs, BINS, 2 / BINS, 1, P.c3, 2 );
					samples( ctx, scope, es, BINS, 2 / BINS, 1, P.c2, 2.4 );
					samples( ctx, scope, ds, BINS, 2 / BINS, 1, P.c5, 2.4 );
					// readings
					const rx = wide ? W * 0.06 : W * 0.08, ry = wide ? lb.y + lb.h + size * 3.2 : sb.y + sb.h + size * 3.2;
					readings( ctx, rx, ry, [ freqText( hz, state.slow ), P.text, iText( state.rms[ 0 ] * 1000 ), P.c5, dText( state.rms[ 2 ] ), P.c5, xText( state.x * 1000 ), P.c1 ], small );
					// the current and the back voltage against frequency, with the simulation's last swing as dots
					const ab = amps.box, bb = backs.box;
					ab.x = bb.x = wide ? W * 0.58 : W * 0.14;
					ab.y = bb.y = wide ? H * 0.56 : ry + small * 6.4;
					ab.w = bb.w = wide ? W * 0.34 : W * 0.72;
					ab.h = bb.h = H - ab.y - BELOW;
					chart( ctx, amps, size, P.c5 );
					chart( ctx, backs, size, P.c2, true );
					trace( ctx, backs, back, P.c2, 2.2 );
					trace( ctx, amps, current, P.c5, 2.6 );
					const fx = amps.X( hz );
					line( ctx, fx, ab.y, fx, ab.y + ab.h, faded( P.ink, 0.35 ), 1 );
					circle( ctx, fx, backs.Y( state.rms[ 1 ] ), 5, P.c2, P.paper, 2 );
					circle( ctx, fx, amps.Y( state.rms[ 0 ] * 1000 ), 5.5, P.c5, P.paper, 2 );
					if ( wide ) readings( ctx, W * 0.06, ry + small * 6.4, [ 'rms values, the dots from the simulation', P.muted, 'and the lines worked out in one go', P.muted ], small );

				}
			} );
			fig.slider( freqEl, 'f', { label: 'Frequency of the tone', map: ( t ) => 20 * Math.pow( 50, t ), unmap: ( v ) => Math.log( v / 20 ) / Math.log( 50 ), format: ( t ) => `${ Math.round( 20 * Math.pow( 50, t ) ) } hertz`, color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'mass-brake',
		title: 'The back voltage as a brake',
		text: 'Pluck the cone with its terminals open and only the suspension’s losses stop it, the mechanical Q of 2.74, but close the circuit through the amplifier and the voltage the ringing coil makes drives a current whose push opposes the motion, an electrical Q of 0.67 on its own, so that together, a total Q of 0.54, they stop the cone in about one swing, and a resistance added in series, as a long thin cable or a filter would add, weakens that brake and lets the cone ring again.',
		controls: [ 'slider' ],
		build( container, resEl ) {

			const P = palette(), N = 360, DT = 0.2e-3, open = new Float32Array( N ), shut = new Float32Array( N ), amps = new Float32Array( N ), top = new Float32Array( 6 ), bottom = new Float32Array( 6 ), L1 = {}, L2 = {};
			const i0 = PLUCK / ( CMS * D.Bl ), lb = { x: 0, y: 0, w: 1, h: 1 };
			// two drivers, one with its terminals open and one through the amplifier and the added resistance
			const a = new Circuit(), am = a.node();
			a.capacitor( am, 0, CMES );
			const aSpring = a.inductor( am, 0, LCES, i0 );
			a.resistor( am, 0, RES );
			const b = new Circuit(), bm = b.node(), bb = b.node();
			b.capacitor( bm, 0, CMES );
			const bSpring = b.inductor( bm, 0, LCES, i0 );
			b.resistor( bm, 0, RES );
			const coil = b.inductor( bm, bb, D.Le );
			const series = b.resistor( bb, 0, D.Re );
			a.reset();
			b.reset();
			const chartA = axes( { x0: 0, x1: N * DT * 1000, y0: - 1.6, y1: 1.6, xs: [ 0, 20, 40, 60 ], ys: [ - 1.5, 0, 1.5 ], xName: 'milliseconds after letting go', yName: 'excursion, mm' } );
			const state = { count: 0, since: 0, idle: 0, flow: 0 };
			const qText = reading( 'electrical Q {0}, total Q {1}', 2, 2 ), rText = reading( '{0} Ω added', 1 ), iText = reading( 'current {0} mA', 0 );
			let wide = true;

			function pluck() {

				a.reset();
				b.reset();
				state.count = 0;
				state.since = 0;
				state.idle = 0;

			}

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.55 : 1.45,
				animated: true,
				resettable: true,
				fixedStep: STEP,
				label: 'Two plucked cones, one with its terminals open and one connected to the amplifier, with their excursions plotted together',
				params: { r: 0 },
				onParam( f, key, value ) {

					b.setValue( series, D.Re + value );
					pluck();

				},
				resize( f ) {

					wide = f.width >= 600;

				},
				step( f, h ) {

					const hs = h / SLOW;
					if ( state.count >= N ) {

						state.idle += h;
						if ( state.idle > 1.2 ) pluck();
						return;

					}

					a.step( hs );
					b.step( hs );
					state.since += hs;
					while ( state.since >= DT && state.count < N ) {

						state.since -= DT;
						open[ state.count ] = a.current[ aSpring ] * CMS * D.Bl * 1000;
						shut[ state.count ] = b.current[ bSpring ] * CMS * D.Bl * 1000;
						amps[ state.count ] = b.current[ coil ];
						state.count ++;

					}

				},
				update( f, dt ) {

					state.flow += ( state.count > 0 ? amps[ state.count - 1 ] : 0 ) * dt * 1500;

				},
				reset() {

					pluck();

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( wide ? 15 : 13 ), small = Math.round( size * 0.85 ), r = f.params.r;
					const last = Math.max( 0, state.count - 1 ), xa = state.count > 0 ? open[ last ] / 1000 : PLUCK, xb = state.count > 0 ? shut[ last ] / 1000 : PLUCK;
					const bh = wide ? Math.min( 46, H * 0.1 ) : Math.min( 40, H * 0.06 );
					layout( W * 0.05, wide ? W * 0.44 : W * 0.6, ( wide ? H * 0.08 : H * 0.05 ) + bh * 0.6 + size, bh, L1 );
					layout( W * 0.05, wide ? W * 0.44 : W * 0.6, L1.y + bh * 1.7 + size * 3.2, bh, L2 );
					lumped( ctx, L1, xa, small, { names: false } );
					write( ctx, 'terminals open', L1.wall + 6, L1.y - bh * 0.62 - small * 0.9, P.text, small, 'left' );
					const X2 = lumped( ctx, L2, xb, small, { names: false } );
					write( ctx, 'connected to the amplifier', L2.wall + 6, L2.y - bh * 0.62 - small * 0.9, P.c1, small, 'left' );
					// the coil's push on the connected cone, Bl times the current, which always opposes its motion
					const push = state.count > 0 ? D.Bl * amps[ last ] : 0, len = Math.max( - 1, Math.min( 1, push / 1.2 ) ) * L2.bw * 0.9;
					if ( Math.abs( len ) > 2 ) {

						forceArrow( ctx, X2, L2.y - L2.bh / 2 - 9, X2 - len, L2.y - L2.bh / 2 - 9, tone( P.c4 ), 0.75 );
						write( ctx, 'brake from the coil', X2 + L2.bw * 0.6, L2.y - L2.bh / 2 - 9 - small * 1.1, P.c4, small, 'left' );

					}

					// the circuit of the connected one
					lb.x = wide ? W * 0.5 : W * 0.08;
					lb.y = wide ? H * 0.12 : L2.y + L2.bh / 2 + size * 5.8;
					lb.w = wide ? W * 0.38 : W * 0.7;
					lb.h = wide ? H * 0.3 : H * 0.17;
					loop( ctx, lb, { phase: state.flow, top, bottom, source: 'idle amplifier', back: '', added: rText( r ), size } );
					const qe = QES * ( D.Re + r ) / D.Re, qt = D.Qms * qe / ( D.Qms + qe );
					const ry = lb.y + lb.h + size * 3.0;
					readings( ctx, lb.x, ry, [ qText( qe, qt ), P.c1, iText( ( state.count > 0 ? amps[ last ] : 0 ) * 1000 ), P.c5, 'mechanical Q 2.74, slowed 50 times', P.muted ], small );
					// both excursions since they were let go
					const cb = chartA.box;
					cb.x = W * ( wide ? 0.08 : 0.14 );
					cb.w = W - cb.x - 60;
					cb.y = wide ? Math.max( L2.y + L2.bh / 2 + size * 4.4, ry + small * 3.6 ) : ry + small * 5.4;
					cb.h = H - cb.y - BELOW;
					chart( ctx, chartA, size, P.c1 );
					samples( ctx, chartA, open, state.count, DT * 1000, 1, faded( P.ink, 0.55 ), 2 );
					samples( ctx, chartA, shut, state.count, DT * 1000, 1, P.c1, 2.6 );
					write( ctx, 'open', chartA.X( 16 ), chartA.Y( 1.2 ), P.muted, small, 'left' );
					write( ctx, 'connected', chartA.X( 6 ), chartA.Y( - 0.9 ), P.c1, small, 'left' );

				}
			} );
			fig.slider( resEl, 'r', { label: 'Resistance added between amplifier and speaker', map: ( t ) => t * 40, unmap: ( v ) => v / 40, format: ( t ) => `${ ( t * 40 ).toFixed( 1 ) } ohms`, color: P.ink } );
			return fig;

		}
	},
	{
		id: 'mass-impedance',
		title: 'The impedance curve',
		text: 'Divide the voltage by the current at every frequency and you have the impedance that the maker publishes, here drawn from the same two equations as the slider sweeps, rising from the coil’s 6.7 ohms to a peak of 34 ohms at 63 hertz where the cone moves most freely, falling to about 7 ohms above it and climbing again as the coil’s inductance takes over, where a <span class="naz-c4">plain 0.9 millihenry inductor</span> overshoots the <span class="naz-c3">published points</span> badly above a kilohertz, while the <span class="naz-c5">lossy coil</span>, whose inductance fades at high frequency because currents swirl in the iron around it, stays within about an ohm of them on average and three ohms at worst.',
		controls: [ 'slider', 'segmented' ],
		build( container, freqEl, coilEl ) {

			const P = palette(), z = { re: 0, im: 0 };
			const a = axes( { x0: 20, x1: 20000, y0: 0, y1: 60, log: true, xs: [ 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000 ], ys: [ 0, 10, 20, 30, 40, 50, 60 ], xText: HZ, xName: 'frequency, Hz', yName: 'impedance, Ω' } );
			const plain = ( f ) => Math.hypot( impedance( f, 0, true, z ).re, z.im ), lossy = ( f ) => Math.hypot( impedance( f, 1, true, z ).re, z.im );
			const still = ( f ) => Math.hypot( impedance( f, coilModel, false, z ).re, z.im );
			const zText = reading( 'model {0} Ω, {1}°', 1, 0 ), fText = reading( '{0} Hz', 0 ), pubText = reading( 'published {0} Ω', 1 );
			let coilModel = 1, wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.8 : 1.9,
				label: 'The impedance of the speaker against frequency, drawn from the model with a plain or a lossy coil, with the maker’s published points as dots',
				params: { f: 63, coil: 0 },
				resize( f ) {

					wide = f.width >= 600;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( wide ? 15 : 13 ), small = Math.round( size * 0.85 ), hz = f.params.f;
					coilModel = f.params.coil === 0 ? 0 : 1;
					const fn = coilModel === 0 ? plain : lossy, other = coilModel === 0 ? lossy : plain, color = coilModel === 0 ? P.c4 : P.c5;
					const b = a.box;
					b.x = W * ( wide ? 0.07 : 0.13 );
					b.y = size * ( wide ? 4.2 : 7.6 );
					b.w = W * ( wide ? 0.88 : 0.82 );
					b.h = H - b.y - size * ( wide ? 2.8 : 4.4 );
					chart( ctx, a, size, P.text );
					// the coil's resistance, and the coil without the cone moving
					line( ctx, b.x, a.Y( D.Re ), b.x + b.w, a.Y( D.Re ), faded( P.ink, 0.35 ), 1, DASH );
					write( ctx, '6.7 Ω of copper', b.x + b.w - 4, a.Y( D.Re ) + small * 0.9, P.muted, small, 'right' );
					trace( ctx, a, still, faded( P.ink, 0.4 ), 1.3, DOTS, 160 );
					trace( ctx, a, other, faded( P.ink, 0.28 ), 1.4, DASH, 240 );
					// the chosen model, drawn up to the slider, and faint beyond it
					const t = Math.log( hz / 20 ) / Math.log( 1000 );
					trace( ctx, a, fn, faded( color, 0.3 ), 2, SOLID, 240, t, 1 );
					trace( ctx, a, fn, color, 2.8, SOLID, 240, 0, t );
					for ( let i = 0; i < PUBLISHED.length; i ++ ) circle( ctx, a.X( PUBLISHED[ i ][ 0 ] ), a.Y( PUBLISHED[ i ][ 1 ] ), 4, P.c3, P.paper, 1.4 );
					const fx = a.X( hz ), zz = impedance( hz, coilModel, true, z ), mag = Math.hypot( zz.re, zz.im ), phase = Math.atan2( zz.im, zz.re ) * 180 / Math.PI;
					line( ctx, fx, b.y, fx, b.y + b.h, faded( P.ink, 0.35 ), 1 );
					circle( ctx, fx, a.Y( mag ), 6, color, P.paper, 2 );
					// the nearest published point
					let near = PUBLISHED[ 0 ];
					for ( const p of PUBLISHED ) if ( Math.abs( Math.log( p[ 0 ] / hz ) ) < Math.abs( Math.log( near[ 0 ] / hz ) ) ) near = p;
					const close = Math.abs( Math.log( near[ 0 ] / hz ) ) < 0.04;
					if ( close ) circle( ctx, a.X( near[ 0 ] ), a.Y( near[ 1 ] ), 7, null, P.c3, 2 );
					const rows = [ fText( hz ), P.text, zText( mag, phase ), color, close ? pubText( near[ 1 ] ) : 'no published point here', P.c3 ];
					if ( wide ) {

						for ( let i = 0; i < 3; i ++ ) write( ctx, rows[ 2 * i ], b.x + 4 + i * W * 0.2, size * 1.1, rows[ 2 * i + 1 ], size, 'left' );
						write( ctx, coilModel === 0 ? 'plain inductor; dashed, the lossy coil' : 'lossy coil; dashed, the plain inductor', b.x + 4, size * 2.5, P.muted, small, 'left' );
						write( ctx, 'dotted, the coil with the cone held still', b.x + 4 + W * 0.4, size * 2.5, P.muted, small, 'left' );

					} else {

						readings( ctx, b.x - W * 0.08, size * 1.0, rows, small );
						write( ctx, coilModel === 0 ? 'dashed: the lossy coil' : 'dashed: the plain inductor', b.x - W * 0.08, size * 1.0 + small * 4.1, P.muted, small, 'left' );

					}

				}
			} );
			fig.slider( freqEl, 'f', { label: 'Frequency', map: ( t ) => 20 * Math.pow( 1000, t ), unmap: ( v ) => Math.log( v / 20 ) / Math.log( 1000 ), format: ( t ) => `${ Math.round( 20 * Math.pow( 1000, t ) ) } hertz`, color: P.c3 } );
			fig.segmented( coilEl, 'coil', [ 'A plain inductor', 'The lossy coil' ], { label: 'How the coil is modelled' } );
			return fig;

		}
	}
];
