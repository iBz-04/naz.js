// From the wall: the mains as a voltage that swings to and fro, the Europlug that brings it in, and the diodes and
// capacitors at the charger's input that turn it into a steady high voltage, each run on a live circuit model. Every
// length is in millimetres and every value comes from the charger's published parts unless the text says it is assumed.
import { Color, Group, Mesh, Shape, Vector3 } from 'naz.js';
import { Figure, HeadlightMaterial, circle, circuit, electronics, faded, font, label, labelSize, lettering, line, palette, parts, place, reading, recolor, shade, smoothstep, write } from 'naz.js/explain';
import { Circuit } from 'naz.js/explain/sim';
import { stage, part, STEEL } from '../../common.js';
import { columns, keeper, shape } from '../../computers/microcontrollers/shared.js';

const TAU = Math.PI * 2;

// --- the published values this chapter runs on ------------------------------------------------------------------------

/** The input of the board, from its maker's bill of materials and the parts' own datasheets. */
export const INPUT = {
	bulk: 6.8e-6, // C3 and C4, F each, exact
	choke: 220e-6, // L1, H, exact
	chokeResistance: 0.96, // L1, ohms typical, exact
	fuse: 0.029, // F1 cold resistance, ohms, exact
	thermistor: 2, // RT1 is 10 ohms cold and 2 ohms when carrying 0.5 A steadily; its resistance at the running current is not published, so 2 ohms is assumed
	forward: 1.0, at: 0.4, // HD06, the most forward voltage of each diode at 0.4 A, exact
	emission: 2, // how sharply the diode turns on, assumed for a silicon rectifier
	efficiency: 0.81, // the specified average efficiency, exact
	volts: 5 // the output, exact
};

/** The diode of the bridge as the circuit model takes it. */
const DIODE = { forward: INPUT.forward, at: INPUT.at, emission: INPUT.emission };

/** A lamp of fixed resistance, about that of a 60 watt mains lamp when hot, 230² / 60 ohms, used only to show where current flows. */
const LAMP = 880;

/** The mains the figures offer, rms volts and hertz. */
const MAINS = [[ 120, 60 ], [ 230, 50 ]];

// --- drawing helpers, shared with the transformer chapter ----------------------------------------------------------------

/**
 * A box for a plot with its axes: lines along the left and the bottom, faint lines at each division, numbers and names.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} b
 * @param {Object} o
 * @param {Array<Array>} o.across - [ value, text ] of each division along the bottom.
 * @param {Array<Array>} o.up - [ value, text ] of each division up the side.
 * @param {Array<number>} o.x - The range along the bottom, [ from, to ].
 * @param {Array<number>} o.y - The range up the side.
 * @param {string} o.xName
 * @param {string} o.yName
 * @param {number} [o.zero] - A value up the side where a darker line is drawn across.
 */
export function axes( ctx, b, { across, up, x, y, xName, yName, zero } ) {

	const P = palette(), size = labelSize( 13 ), ink = faded( P.ink, 0.45 ), faint = faded( P.ink, 0.08 );
	for ( const [ v, text ] of across ) {

		const px = b.x + b.w * ( v - x[ 0 ] ) / ( x[ 1 ] - x[ 0 ] );
		if ( v !== x[ 0 ] ) line( ctx, px, b.y, px, b.y + b.h, faint, 1 );
		line( ctx, px, b.y + b.h, px, b.y + b.h + 4, ink, 1 );
		label( ctx, text, px, b.y + b.h + size * 0.95, { color: P.muted, size, weight: 400, halo: 0 } );

	}

	for ( const [ v, text ] of up ) {

		const py = b.y + b.h - b.h * ( v - y[ 0 ] ) / ( y[ 1 ] - y[ 0 ] );
		if ( v !== y[ 0 ] ) line( ctx, b.x, py, b.x + b.w, py, faint, 1 );
		line( ctx, b.x - 4, py, b.x, py, ink, 1 );
		label( ctx, text, b.x - 7, py, { color: P.muted, size, weight: 400, halo: 0, align: 'right' } );

	}

	if ( zero !== undefined ) {

		const py = b.y + b.h - b.h * ( zero - y[ 0 ] ) / ( y[ 1 ] - y[ 0 ] );
		line( ctx, b.x, py, b.x + b.w, py, faded( P.ink, 0.3 ), 1 );

	}

	line( ctx, b.x, b.y, b.x, b.y + b.h, ink, 1 );
	line( ctx, b.x, b.y + b.h, b.x + b.w, b.y + b.h, ink, 1 );
	if ( xName ) label( ctx, xName, b.x + b.w, b.y + b.h + size * 2.25, { color: P.muted, size, weight: 400, halo: 0, align: 'right' } );
	if ( yName ) label( ctx, yName, b.x, b.y - size * 0.9, { color: P.muted, size, weight: 400, halo: 0, align: 'left' } );

}

/**
 * The memory of an oscilloscope: samples of a few quantities written one after another across a window of time, so that
 * the trace is drawn again from the left like a sweeping beam, the newest sweep overwriting the one before.
 */
export class Scope {

	/**
	 * @param {number} channels
	 * @param {number} slots - Samples across the window.
	 * @param {number} span - The window, in seconds of simulated time.
	 */
	constructor( channels, slots, span ) {

		/** One list of samples for each channel. */
		this.values = [];
		for ( let i = 0; i < channels; i ++ ) this.values.push( new Float32Array( slots ) );
		this.slots = slots;
		this.span = span;
		this.reset();

	}

	/** Starts again from an empty screen. */
	reset() {

		this.t = 0;
		this.written = 0; // slots written in this sweep
		this.full = false; // a whole sweep has been written, so the old one shows ahead of the beam
		for ( const v of this.values ) v.fill( 0 );

	}

	/**
	 * Moves the beam on and writes the quantities where it now is.
	 *
	 * @param {number} dt - Simulated time since the last write, s.
	 * @param {number} [a=0] - Channel 0.
	 * @param {number} [b=0] - Channel 1.
	 * @param {number} [c=0] - Channel 2.
	 * @param {number} [d=0] - Channel 3.
	 */
	write( dt, a = 0, b = 0, c = 0, d = 0 ) {

		this.t += dt;
		const target = Math.floor( this.t / this.span * this.slots ), v = this.values, n = v.length;
		while ( this.written <= target ) {

			const k = this.written % this.slots;
			if ( n > 0 ) v[ 0 ][ k ] = a;
			if ( n > 1 ) v[ 1 ][ k ] = b;
			if ( n > 2 ) v[ 2 ][ k ] = c;
			if ( n > 3 ) v[ 3 ][ k ] = d;
			this.written ++;

		}

		if ( this.t >= this.span ) {

			this.t -= this.span;
			this.written -= this.slots;
			this.full = true;

		}

	}

	/** Where the beam is, 0 to 1 across the window. */
	get beam() {

		return this.t / this.span;

	}

}

/**
 * Draws one channel of a scope in a plot box: the new sweep up to the beam, and the old one ahead of it after a gap.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Scope} scope
 * @param {number} channel
 * @param {{x: number, y: number, w: number, h: number}} b
 * @param {number} min - Value at the bottom of the box.
 * @param {number} max - Value at the top.
 * @param {string} color
 * @param {number} [width=2.5]
 * @param {?Array<number>} [dash=null]
 */
export function scopeTrace( ctx, scope, channel, b, min, max, color, width = 2.5, dash = null ) {

	const v = scope.values[ channel ], n = scope.slots, w = Math.min( scope.written, n ), gap = Math.ceil( n * 0.025 );
	ctx.lineWidth = width;
	ctx.strokeStyle = color;
	ctx.lineJoin = 'round';
	if ( dash ) ctx.setLineDash( dash );
	traceRun( ctx, v, 0, w, n, b, min, max );
	if ( scope.full ) traceRun( ctx, v, Math.min( n, w + gap ), n, n, b, min, max );
	if ( dash ) ctx.setLineDash( SOLID );

}

const SOLID = [];

/** Strokes samples `from` to `to` of `n` spread across a plot box. */
function traceRun( ctx, v, from, to, n, b, min, max ) {

	if ( to - from < 2 ) return;
	ctx.beginPath();
	for ( let i = from; i < to; i ++ ) {

		const x = b.x + b.w * i / ( n - 1 ), y = b.y + b.h - b.h * ( Math.min( max, Math.max( min, v[ i ] ) ) - min ) / ( max - min );
		i === from ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

	}

	ctx.stroke();

}

/** The value of a scope's channel at the beam, the last one written. */
export const atBeam = ( scope, channel ) => scope.values[ channel ][ Math.max( 0, Math.min( scope.slots - 1, scope.written - 1 ) ) ];

/**
 * Maps points given as fractions of a box to pixels.
 *
 * @param {ArrayLike<number>} unit - x, y pairs from 0 to 1.
 * @param {{x: number, y: number, w: number, h: number}} box
 * @param {Float32Array} out - As long as `unit`.
 * @return {Float32Array} out
 */
export function mapPoints( unit, box, out ) {

	for ( let i = 0; i < unit.length; i += 2 ) {

		out[ i ] = box.x + unit[ i ] * box.w;
		out[ i + 1 ] = box.y + unit[ i + 1 ] * box.h;

	}

	return out;

}

/**
 * A wire of a circuit diagram given in fractions of the diagram's box, with the charge moving along it.
 *
 * @param {Array<number>} unit - x, y pairs from 0 to 1, in the direction its current is counted.
 * @return {{unit: Float32Array, px: Float32Array, phase: number}}
 */
export const diagramWire = ( unit ) => ( { unit: new Float32Array( unit ), px: new Float32Array( unit.length ), phase: 0 } );

/**
 * A source of alternating voltage as a circuit diagram draws it: a circle with one cycle of a sine wave in it.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {string} color
 */
export function sourceSymbol( ctx, x, y, r, color ) {

	const P = palette();
	circle( ctx, x, y, r, P.paper, P.ink, 2.5 );
	ctx.beginPath();
	for ( let i = 0; i <= 24; i ++ ) {

		const u = i / 24, px = x - r * 0.55 + r * 1.1 * u, py = y - r * 0.32 * Math.sin( u * TAU );
		i === 0 ? ctx.moveTo( px, py ) : ctx.lineTo( px, py );

	}

	ctx.lineWidth = 2.2;
	ctx.strokeStyle = color;
	ctx.stroke();

}

/**
 * A diode as a circuit diagram draws it between two points, a triangle pointing the way current may pass and a bar
 * across its tip, filled while it conducts.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0 - The anode end.
 * @param {number} y0
 * @param {number} x1 - The cathode end.
 * @param {number} y1
 * @param {number} size - Half the width of the triangle, px.
 * @param {number} on - How strongly it conducts, 0 to 1.
 * @param {string} color - Of the filling.
 */
export function diodeSymbol( ctx, x0, y0, x1, y1, size, on, color ) {

	const P = palette(), dx = x1 - x0, dy = y1 - y0, l = Math.hypot( dx, dy ), ux = dx / l, uy = dy / l, mx = ( x0 + x1 ) / 2, my = ( y0 + y1 ) / 2;
	const bx = mx - ux * size * 0.85, by = my - uy * size * 0.85, tx = mx + ux * size * 0.85, ty = my + uy * size * 0.85;
	line( ctx, x0, y0, bx, by, P.ink, 2.5 );
	line( ctx, tx, ty, x1, y1, P.ink, 2.5 );
	ctx.beginPath();
	ctx.moveTo( bx - uy * size, by + ux * size );
	ctx.lineTo( tx, ty );
	ctx.lineTo( bx + uy * size, by - ux * size );
	ctx.closePath();
	ctx.fillStyle = P.paper;
	ctx.fill();
	const before = ctx.globalAlpha;
	ctx.globalAlpha = before * ( 0.12 + 0.88 * Math.min( 1, on ) );
	ctx.fillStyle = color;
	ctx.fill();
	ctx.globalAlpha = before;
	ctx.lineJoin = 'round';
	ctx.lineWidth = 2;
	ctx.strokeStyle = P.ink;
	ctx.stroke();
	line( ctx, tx - uy * size, ty + ux * size, tx + uy * size, ty - ux * size, P.ink, 2.8 );

}

/**
 * A lamp as a circuit diagram draws it, a circle with a cross, lit by how strongly it glows.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {string} color - Of its light.
 * @param {number} strength - 0 to 1.
 */
export function lampSymbol( ctx, x, y, r, color, strength ) {

	const P = palette(), before = ctx.globalAlpha;
	for ( let i = 4; i >= 1; i -- ) {

		ctx.globalAlpha = before * strength * 0.13;
		circle( ctx, x, y, r * ( 1 + i * 0.38 ), color );

	}

	ctx.globalAlpha = before;
	circle( ctx, x, y, r, P.paper );
	ctx.globalAlpha = before * strength;
	circle( ctx, x, y, r, color );
	ctx.globalAlpha = before;
	const d = r * 0.7071;
	line( ctx, x - d, y - d, x + d, y + d, P.ink, 2 );
	line( ctx, x - d, y + d, x + d, y - d, P.ink, 2 );
	circle( ctx, x, y, r, null, P.ink, 2.5 );

}

/**
 * A capacitor drawn standing between two points one above the other, as two plates, with a column between them that
 * fills in proportion to the voltage it holds.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y0 - The top wire.
 * @param {number} y1 - The bottom wire.
 * @param {number} size - Half the width of its plates, px.
 * @param {number} fill - 0 to 1.
 * @param {string} color
 */
export function tankSymbol( ctx, x, y0, y1, size, fill, color ) {

	const P = palette(), m = ( y0 + y1 ) / 2, g = size * 0.55;
	line( ctx, x, y0, x, m - g, P.ink, 2.5 );
	line( ctx, x, m + g, x, y1, P.ink, 2.5 );
	ctx.fillStyle = faded( color, 0.14 );
	ctx.fillRect( x - size * 0.8, m - g, size * 1.6, 2 * g );
	const h = 2 * g * Math.max( 0, Math.min( 1, fill ) );
	ctx.fillStyle = faded( color, 0.75 );
	ctx.fillRect( x - size * 0.8, m + g - h, size * 1.6, h );
	line( ctx, x - size, m - g, x + size, m - g, P.ink, 3 );
	line( ctx, x - size, m + g, x + size, m + g, P.ink, 3 );

}

const _legendFonts = new Map();

/**
 * Names two traces on one line, the second to the left of the first, each in its trace's colour.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Where the line ends on the right.
 * @param {number} y
 * @param {number} size
 * @param {string} a
 * @param {string} colorA
 * @param {string} b
 * @param {string} colorB
 */
export function legend( ctx, x, y, size, a, colorA, b, colorB ) {

	write( ctx, a, x, y, colorA, size, 'right' );
	let f = _legendFonts.get( size );
	if ( f === undefined ) _legendFonts.set( size, f = font( size ) );
	ctx.font = f;
	write( ctx, b, x - ctx.measureText( a ).width - size * 1.2, y, colorB, size, 'right' );

}

/** Stands in for a figure when a 3D scene is drawn into part of one. */
export const pane = () => ( { width: 0, height: 0 } );

// --- parts, built from their datasheets ------------------------------------------------------------------------------------

/**
 * A rounded polygon in the XY plane.
 *
 * @param {Array<Array<number>>} points - Corners, anticlockwise.
 * @param {number} r - Radius at every corner.
 * @return {Shape}
 */
export function roundedPolygon( points, r ) {

	const s = new Shape(), n = points.length;
	for ( let i = 0; i < n; i ++ ) {

		const a = points[ ( i + n - 1 ) % n ], b = points[ i ], c = points[ ( i + 1 ) % n ];
		const la = Math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] ), lc = Math.hypot( c[ 0 ] - b[ 0 ], c[ 1 ] - b[ 1 ] ), k = Math.min( r, la / 2, lc / 2 );
		const p = [ b[ 0 ] + ( a[ 0 ] - b[ 0 ] ) / la * k, b[ 1 ] + ( a[ 1 ] - b[ 1 ] ) / la * k ], q = [ b[ 0 ] + ( c[ 0 ] - b[ 0 ] ) / lc * k, b[ 1 ] + ( c[ 1 ] - b[ 1 ] ) / lc * k ];
		i === 0 ? s.moveTo( p[ 0 ], p[ 1 ] ) : s.lineTo( p[ 0 ], p[ 1 ] );
		s.quadraticCurveTo( b[ 0 ], b[ 1 ], q[ 0 ], q[ 1 ] );

	}

	s.closePath();
	return s;

}

/** Printing laid on a surface facing +Y at height `y`, from the single-stroke letters. */
function printing( text, { size, y, width = size * 0.13, x = 0, z = 0, angle = 0 } ) {

	return lettering.ribbon( lettering.strokes( text, { size, angle } ), width, { z: 0 } ).rotateX( - Math.PI / 2 ).translate( x, y, z );

}

/** Flat colour for printing, without outlines. */
const ink = ( geometry, color ) => new Mesh( geometry, new HeadlightMaterial( { color, strength: 0, cap: 'none' } ) );

/**
 * The Europlug at the end of the charger's lead, standing with its pins up along +Y and its face at y = 0. The pins'
 * lengths, diameters and spacing are those of its standard; the outline of the body is the largest the standard allows,
 * while the size of its bevelled corners, its depth and the cord are assumed.
 *
 * @return {{root: Group, pins: Array<Mesh>, tips: Array<Vector3>, centre: Vector3}}
 */
export function europlug() {

	const root = new Group(), W = 35.3, T = 13.7, depth = 18, bevel = 4.2;
	// the face, an octagon with 45 degree corners, extruded back into the body
	const x = W / 2, y = T / 2;
	const face = roundedPolygon( [[ - x + bevel, - y ], [ x - bevel, - y ], [ x, - y + bevel ], [ x, y - bevel ], [ x - bevel, y ], [ - x + bevel, y ], [ - x, y - bevel ], [ - x, - y + bevel ]], 1.2 );
	const body = parts.extrude( face, depth, { chamfer: 1.1, curveSegments: 6 } ).rotateX( - Math.PI / 2 ).translate( 0, - depth / 2, 0 );
	// the moulding narrows to the cord
	const tail = parts.revolve( [[ 0, - depth + 0.2 ], [ 6.4, - depth + 0.2 ], [ 6.1, - depth - 2.5 ], [ 4.4, - depth - 7.5 ], [ 3.6, - depth - 11 ], [ 3.4, - depth - 11.4 ], [ 0, - depth - 11.4 ]], 48 );
	const cord = parts.revolve( [[ 0, - depth - 11 ], [ 2.6, - depth - 11 ], [ 2.6, - depth - 20 ], [ 0, - depth - 20 ]], 32 );
	const plastic = '#E6E4DF';
	root.add( part( parts.assemble( [ body ] ), plastic ), part( tail, plastic ), part( cord, '#D8D6D0' ) );

	// pins 19 mm long, insulated for their first 10 mm, 18.5 mm apart at the face and 17.5 mm at the tips
	const lean = Math.asin( 0.5 / 19 ), pins = [], tips = [];
	for ( const side of [ - 1, 1 ] ) {

		const sleeve = parts.revolve( [[ 0, - 0.5 ], [ 1.9, - 0.5 ], [ 1.9, 9.85 ], [ 1.75, 10 ], [ 0, 10 ]], 40 );
		const tip = parts.revolve( [[ 0, 9.9 ], [ 2, 9.9 ], [ 2, 17.4 ], [ 1.85, 18.2 ], [ 1.45, 18.7 ], [ 0.8, 18.95 ], [ 0, 19 ]], 40 );
		const s = part( sleeve, plastic ), m = part( tip, STEEL );
		for ( const mesh of [ s, m ] ) {

			mesh.rotation.z = - side * lean;
			mesh.position.x = side * 9.25;
			root.add( mesh );

		}

		pins.push( m );
		tips.push( new Vector3( side * 9.25 - side * Math.sin( lean ) * 15, Math.cos( lean ) * 15, 0 ) );

	}

	return { root, pins, tips, centre: new Vector3( 0, - 9, 0 ) };

}

/**
 * The HD06 bridge rectifier in its MiniDIP package, standing on the board at y = 0 with its leads along X: a moulded body
 * 4.7 by 3.8 by 2.5 mm, the middle of each range its datasheet gives, and four gull-wing leads 2.5 mm apart.
 *
 * @return {Group}
 */
export function bridgeRectifier() {

	const g = new Group(), body = electronics.mouldedBody( { length: 4.7, width: 3.8, z0: 0.1, z1: 2.5, parting: 1.15, draft: 0.1, corner: 0.15 } ), leads = [];
	for ( const x of [ - 1.25, 1.25 ] ) for ( const side of [ - 1, 1 ] ) {

		const lead = electronics.gullLead( { x: 0, from: 1.9, to: 3.4, foot: 0.9, width: 0.65, exit: 1.15, thickness: 0.25 } );
		lead.rotateZ( side > 0 ? 0 : Math.PI ).translate( x, 0, 0 );
		leads.push( lead );

	}

	// the package is drawn with +Z up; the scene has +Y up
	const upright = ( geometry ) => geometry.rotateX( - Math.PI / 2 );
	g.add( part( upright( body ), '#2E2E30' ), part( upright( electronics.fuse( leads ) ), '#D9DADB' ) );
	return g;

}

/**
 * One of the two bulk capacitors, a 6.8 microfarad 400 volt electrolytic in an aluminium can 10 mm across and 16 mm
 * high under a brown sleeve, its two leads 5 mm apart; the shape of the vent stamped in its top is assumed.
 *
 * @return {Group}
 */
export function bulkCapacitor() {

	const g = new Group(), r = 5, h = 16;
	const sleeve = parts.revolve( [[ 0, 0.5 ], [ r - 0.55, 0.5 ], [ r - 0.1, 0.62 ], [ r, 0.95 ], [ r, 1.7 ], [ r - 0.32, 1.95 ], [ r - 0.32, 2.25 ], [ r, 2.5 ], [ r, h - 0.45 ], [ r - 0.12, h - 0.15 ], [ r - 0.45, h ], [ r - 0.75, h ], [ r - 0.75, h - 0.1 ], [ 0, h - 0.1 ]], 72 );
	const seal = parts.revolve( [[ 0, 0.05 ], [ r - 0.75, 0.05 ], [ r - 0.6, 0.55 ], [ 0, 0.55 ]], 48 );
	const top = parts.revolve( [[ 0, h - 0.12 ], [ r - 0.72, h - 0.12 ], [ r - 0.72, h - 0.04 ], [ 0, h - 0.04 ]], 64 );
	const vent = lettering.ribbon( [[ 0, 0, 0, 2.6 ], [ 0, 0, 2.25, - 1.3 ], [ 0, 0, - 2.25, - 1.3 ]], 0.28, { z: 0 } ).rotateX( - Math.PI / 2 ).translate( 0, h - 0.02, 0 );
	const leads = [];
	for ( const x of [ - 2.5, 2.5 ] ) leads.push( parts.revolve( [[ 0, - 4 ], [ 0.3, - 4 ], [ 0.3, 0.2 ], [ 0, 0.2 ]], 12 ).translate( x, 0, 0 ) );
	g.add( part( sleeve, '#5A3A2C' ), part( seal, '#2B2B2B' ), part( top, '#C6C8CA' ), ink( vent, '#8E9093' ), part( electronics.fuse( leads ), '#D0D0D0' ) );
	return g;

}

/**
 * The choke L1, a 220 microhenry drum-core inductor no more than 6 mm across and 8.5 mm high in a black sleeve, marked
 * 221 on top, with leads 2.5 mm apart.
 *
 * @return {Group}
 */
export function choke() {

	const g = new Group(), r = 2.95, h = 8.4;
	const sleeve = parts.revolve( [[ 0, 0.4 ], [ r - 0.4, 0.4 ], [ r, 0.8 ], [ r, h - 0.5 ], [ r - 0.25, h - 0.12 ], [ r - 0.6, h ], [ 0, h ]], 56 );
	const leads = [];
	for ( const x of [ - 1.25, 1.25 ] ) leads.push( parts.revolve( [[ 0, - 4 ], [ 0.25, - 4 ], [ 0.25, 0.5 ], [ 0, 0.5 ]], 12 ).translate( x, 0, 0 ) );
	g.add( part( sleeve, '#2F2F31' ), ink( printing( '221', { size: 1.5, y: h + 0.01 } ), '#E8E8E8' ), part( electronics.fuse( leads ), '#D0D0D0' ) );
	return g;

}

// --- figures -------------------------------------------------------------------------------------------------------------------

const _at = { x: 0, y: 0, z: 0, visible: false };
const _glow = new Color(), _steel = new Color( STEEL ), _hot = new Color();

export const figures = [
	{
		id: 'mains-wave',
		title: 'The mains',
		text: 'The two holes of a wall socket do not hold a steady voltage but one that swings to and fro fifty or sixty times a second, so that the <span class="naz-c1">pin that is higher</span> changes every half cycle, and the <span class="naz-c3">voltage</span> peaks at the square root of two times its <span class="naz-c2">rms value</span>, the steady voltage that would heat a resistor just as much, which is 325 volts for 230-volt mains and 170 volts for 120-volt mains, while the Europlug drawn here, whose pins have the sizes of its standard and whose body is assumed, has no earth pin because the charger needs none, since nothing a hand can reach is joined to the mains and only reinforced insulation in the transformer, the optocoupler and a safety capacitor bridges the gap.',
		controls: [ 'segmented', 'segmented' ],
		build( container, voltsEl, hertzEl ) {

			const P = palette(), s = stage( { euler: [ 0.55, - 0.5, 0.18 ] } ), plug = europlug(), view = pane();
			s.root.add( plug.root );
			const keep = keeper( plug.root, plug.centre ), box = { x: 0, y: 0, w: 0, h: 0 }, SLOW = 40, SPAN = 0.04, N = 400;
			const curve = new Float32Array( N ), across = [[ 0, '0' ], [ 0.01, '10' ], [ 0.02, '20' ], [ 0.03, '30' ], [ 0.04, '40' ]];
			const up = [[ - 400, '−400' ], [ - 200, '−200' ], [ 0, '0' ], [ 200, '200' ], [ 400, '400' ]];
			const peakText = reading( 'peak {0} V', 0 ), rmsText = reading( 'rms {0} V', 0 ), nowText = reading( '{0} V', 0 ), cycleText = reading( 'one cycle lasts {0} ms', 1 );
			const state = { t: 0 }, py = ( v ) => box.y + box.h * ( 1 - ( v + 400 ) / 800 );
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.78 : 1.9,
				animated: true,
				control: s.control,
				label: 'A Europlug whose pins light in turn beside a trace of the mains voltage against time, with its peak and rms values marked',
				params: { volts: 1, hertz: 0 },
				update( f, dt ) {

					state.t = ( state.t + dt / SLOW ) % SPAN;

				},
				draw( f, ctx ) {

					const V = MAINS[ f.params.volts ][ 0 ], Hz = f.params.hertz === 0 ? 50 : 60, peak = V * Math.SQRT2, wide = f.width >= 560, size = labelSize( 15 );
					const now = peak * Math.sin( TAU * Hz * state.t );

					// the plug, its higher pin lit
					view.width = wide ? f.width * 0.34 : f.width;
					view.height = wide ? f.height : f.height * 0.4;
					for ( let i = 0; i < 2; i ++ ) {

						const g = Math.max( 0, ( i === 0 ? - now : now ) / ( 0.7 * peak ) );
						_glow.copy( _steel ).lerp( _hot.set( P.c1 ), Math.min( 1, g ) );
						recolor( plug.pins[ i ], _glow );

					}

					s.frame( view, keep( view, 0 ), plug.centre );
					f.renderScene( s.scene, s.camera, 0, 0, view.width, view.height );
					for ( let i = 0; i < 2; i ++ ) {

						const v = i === 0 ? - now : now, tip = plug.tips[ i ];
						place( view, plug.root, s.camera, tip.x, tip.y, tip.z, _at );
						const g = smoothstep( 20, 120, Math.abs( v ) );
						write( ctx, v > 0 ? '+' : '−', _at.x + ( i === 0 ? - 1 : 1 ) * size * 1.5, _at.y, v > 0 ? P.c1 : P.muted, size * 1.6, 'center', g );

					}

					// the trace
					box.x = ( wide ? view.width : 0 ) + size * 3.6;
					box.y = ( wide ? 0 : view.height ) + size * 2.4;
					box.w = f.width - box.x - size * 1.2;
					box.h = f.height - box.y - size * ( wide ? 3.4 : 5.2 );
					axes( ctx, box, { across, up, x: [ 0, SPAN ], y: [ - 400, 400 ], xName: 'milliseconds, slowed down forty times', yName: 'voltage between the pins, volts', zero: 0 } );
					line( ctx, box.x, py( peak ), box.x + box.w, py( peak ), faded( P.c3, 0.7 ), 1.5, [ 6, 5 ] );
					line( ctx, box.x, py( - peak ), box.x + box.w, py( - peak ), faded( P.c3, 0.7 ), 1.5, [ 6, 5 ] );
					line( ctx, box.x, py( V ), box.x + box.w, py( V ), P.c2, 2, [ 2, 4 ] );
					for ( let i = 0; i < N; i ++ ) curve[ i ] = peak * Math.sin( TAU * Hz * SPAN * i / ( N - 1 ) );
					ctx.beginPath();
					const beam = Math.floor( state.t / SPAN * ( N - 1 ) );
					for ( let i = 0; i < N; i ++ ) i === 0 ? ctx.moveTo( box.x, py( curve[ 0 ] ) ) : ctx.lineTo( box.x + box.w * i / ( N - 1 ), py( curve[ i ] ) );
					ctx.lineWidth = 2;
					ctx.strokeStyle = faded( P.c3, 0.3 );
					ctx.stroke();
					ctx.beginPath();
					for ( let i = 0; i <= beam; i ++ ) i === 0 ? ctx.moveTo( box.x, py( curve[ 0 ] ) ) : ctx.lineTo( box.x + box.w * i / ( N - 1 ), py( curve[ i ] ) );
					ctx.lineWidth = 2.6;
					ctx.strokeStyle = P.c3;
					ctx.stroke();
					const bx = box.x + box.w * state.t / SPAN;
					line( ctx, bx, box.y, bx, box.y + box.h, faded( P.ink, 0.25 ), 1 );
					circle( ctx, bx, py( now ), 5, P.c3, P.ink, 1.2 );
					const right = bx < box.x + box.w * 0.75;
					write( ctx, nowText( now ), bx + ( right ? 10 : - 10 ), py( now ) + ( now > 0 ? size : - size ), P.c3, size, right ? 'left' : 'right' );
					write( ctx, peakText( peak ), box.x + box.w - 4, py( peak ) - size * 0.75, P.c3, size * 0.92, 'right' );
					write( ctx, rmsText( V ), box.x + box.w - 4, py( V ) + size * 0.8, P.c2, size * 0.92, 'right' );
					write( ctx, cycleText( 1000 / Hz ), box.x + 6, py( - peak ) + size * 0.9, P.muted, size * 0.9, 'left' );

				}
			} );
			fig.segmented( voltsEl, 'volts', [ '120 volts', '230 volts' ], { label: 'Mains voltage' } );
			fig.segmented( hertzEl, 'hertz', [ '50 hertz', '60 hertz' ], { label: 'Mains frequency' } );
			return fig;

		}
	},
	{
		id: 'mains-diode',
		title: 'One diode',
		text: 'A diode lets current through one way only, so put one in the lead to a <span class="naz-c0">lamp</span> and the lamp is fed by only the half cycles in which the <span class="naz-c3">mains</span> pushes current through it the way the diode points, and its <span class="naz-c1">voltage</span> sits at zero for the other half, the model here being one of the four diodes of the charger\'s bridge, which drops at most a volt at 0.4 amperes, with an assumed sharpness of turn-on, and a lamp taken as a fixed 880 ohms, about what a 60 watt mains lamp is when hot.',
		controls: [ 'segmented' ],
		build( container, modeEl ) {

			const P = palette(), SLOW = 40, SPAN = 0.04, c = new Circuit( { nodes: 8, elements: 8 } ), scope = new Scope( 2, 400, SPAN );
			const el = { src: 0, path: 0, lamp: 0, a: 0, b: 0 };
			function rebuild( mode ) {

				c.clear();
				const a = c.node(), b = c.node();
				el.src = c.voltageSource( a, 0, { amplitude: 230 * Math.SQRT2, frequency: 50 } );
				el.path = mode === 0 ? c.resistor( a, b, 0.01 ) : mode === 1 ? c.diode( a, b, DIODE ) : c.diode( b, a, DIODE );
				el.lamp = c.resistor( b, 0, LAMP );
				el.a = a;
				el.b = b;
				scope.reset();

			}

			rebuild( 1 );
			const box = { x: 0, y: 0, w: 0, h: 0 }, dia = { x: 0, y: 0, w: 0, h: 0 };
			const loop = diagramWire( [ 0.18, 0.6, 0.18, 0.18, 0.82, 0.18, 0.82, 0.82, 0.18, 0.82, 0.18, 0.6 ] );
			const across = [[ 0, '0' ], [ 0.01, '10' ], [ 0.02, '20' ], [ 0.03, '30' ], [ 0.04, '40' ]], up = [[ - 400, '−400' ], [ - 200, '−200' ], [ 0, '0' ], [ 200, '200' ], [ 400, '400' ]];
			const ampsText = reading( '{0} mA', 0 );
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.8 : 1.9,
				animated: true,
				fixedStep: 1 / 480,
				label: 'The mains, a diode and a lamp, with the mains voltage and the lamp voltage traced against time',
				params: { mode: 1 },
				onParam( f, key, value ) {

					rebuild( value );

				},
				reset: () => rebuild( fig.params.mode ),
				step( f, h ) {

					const dt = h / SLOW;
					c.step( dt );
					scope.write( dt, c.voltage[ el.a ], c.voltage[ el.b ] );
					loop.phase += c.current[ el.lamp ] * h * 900;

				},
				draw( f, ctx ) {

					const wide = f.width >= 560, size = labelSize( 15 ), I = c.current[ el.lamp ], glow = Math.min( 1, I * I * LAMP / 120 );
					dia.x = 0;
					dia.y = wide ? f.height * 0.08 : size * 1.4;
					dia.w = wide ? f.width * 0.36 : f.width;
					dia.h = wide ? f.height * 0.8 : f.height * 0.4 - size * 1.4;
					mapPoints( loop.unit, dia, loop.px );
					circuit.wire( ctx, loop.px, P.ink, 2.5 );
					circuit.charge( ctx, loop.px, loop.phase, P.c1, { gap: 20, radius: 3, alpha: smoothstep( 0, 0.004, Math.abs( I ) ) } );
					const s = Math.min( dia.w, dia.h ) * 0.075, xs = loop.px[ 0 ], ys = dia.y + dia.h * 0.5, xm = dia.x + dia.w * 0.5, yt = loop.px[ 3 ], xr = loop.px[ 4 ];
					ctx.fillStyle = P.paper;
					ctx.fillRect( xm - s * 1.6, yt - s * 1.3, s * 3.2, s * 2.6 );
					sourceSymbol( ctx, xs, ys, s * 1.4, P.c3 );
					const mode = f.params.mode;
					if ( mode === 0 ) line( ctx, xm - s * 1.6, yt, xm + s * 1.6, yt, P.ink, 2.5 );
					else diodeSymbol( ctx, mode === 1 ? xm - s * 1.6 : xm + s * 1.6, yt, mode === 1 ? xm + s * 1.6 : xm - s * 1.6, yt, s * 0.9, Math.abs( I ) / 0.3, P.c3 );
					lampSymbol( ctx, xr, ys, s * 1.5, P.c0, glow );
					write( ctx, 'mains', xs + s * 2, ys, P.c3, size * 0.9, 'left' );
					write( ctx, mode === 0 ? 'a plain wire' : 'diode', xm, yt - s * 2.2, P.muted, size * 0.9 );
					write( ctx, 'lamp', xr - s * 2.1, ys - size * 0.6, shade( P.c0, 0.8 ), size * 0.9, 'right' );
					write( ctx, ampsText( I * 1000 ), xr - s * 2.1, ys + size * 0.7, P.muted, size * 0.85, 'right' );

					box.x = ( wide ? dia.w : 0 ) + size * 3.4;
					box.y = ( wide ? 0 : dia.y + dia.h ) + size * 2.4;
					box.w = f.width - box.x - size * 1.2;
					box.h = f.height - box.y - size * ( wide ? 3.4 : 5.2 );
					axes( ctx, box, { across, up, x: [ 0, SPAN ], y: [ - 400, 400 ], xName: 'milliseconds, slowed down forty times', yName: 'volts', zero: 0 } );
					scopeTrace( ctx, scope, 0, box, - 400, 400, faded( P.c3, 0.8 ), 1.8, [ 5, 4 ] );
					scopeTrace( ctx, scope, 1, box, - 400, 400, P.c1, 2.8 );
					const bx = box.x + box.w * scope.beam;
					circle( ctx, bx, box.y + box.h * ( 1 - ( atBeam( scope, 1 ) + 400 ) / 800 ), 4.5, P.c1 );
					legend( ctx, box.x + box.w - 4, box.y + size * 0.75, size * 0.9, 'across the lamp', P.c1, 'mains', P.c3 );

				}
			} );
			fig.segmented( modeEl, 'mode', [ 'A wire', 'A diode', 'Turned round' ], { label: 'What joins the mains to the lamp' } );
			return fig;

		}
	},
	{
		id: 'mains-bridge',
		title: 'Four diodes',
		text: 'Four diodes arranged as a bridge, as in the charger\'s HD06, send the current the same way through the <span class="naz-c0">lamp</span> in both halves of the cycle, through one <span class="naz-c3">pair</span> while the left lead is higher and through the <span class="naz-c4">other pair</span> while the right one is, so the <span class="naz-c1">voltage across the lamp</span> is the mains with its lower halves turned up, less two diode drops, which is why at a few volts the lamp gets nothing until the mains climbs past about two volts, a loss too small to see at 230 volts.',
		controls: [ 'slider' ],
		build( container, sliderEl ) {

			const P = palette(), SLOW = 40, SPAN = 0.04, c = new Circuit( { nodes: 8, elements: 12 } ), scope = new Scope( 2, 400, SPAN );
			const niceStep = ( v ) => {

				const p = Math.pow( 10, Math.floor( Math.log10( v ) ) ), m = v / p; return ( m >= 5 ? 2 : m >= 2 ? 1 : 0.5 ) * p;

			};

			const L = c.node(), N = c.node(), plus = c.node();
			const src = c.voltageSource( L, N, { amplitude: 230 * Math.SQRT2, frequency: 50 } );
			const d1 = c.diode( L, plus, DIODE ), d2 = c.diode( N, plus, DIODE ), d3 = c.diode( 0, L, DIODE ), d4 = c.diode( 0, N, DIODE );
			const lamp = c.resistor( plus, 0, LAMP );
			// the diagram as a ladder: the left column holds the first pair's diodes, the right the second's, the mains between them
			const A = 0.26, B = 0.6, R = 0.86, T = 0.14, M = 0.5, Bo = 0.86;
			const w = {
				up1: diagramWire( [ A, M, A, T ] ), up2: diagramWire( [ B, M, B, T ] ), up3: diagramWire( [ A, Bo, A, M ] ), up4: diagramWire( [ B, Bo, B, M ] ),
				top1: diagramWire( [ A, T, B, T ] ), top: diagramWire( [ B, T, R, T, R, M ] ), down: diagramWire( [ R, M, R, Bo, B, Bo ] ), bottom3: diagramWire( [ B, Bo, A, Bo ] ),
				left: diagramWire( [ A, M, ( A + B ) / 2, M ] ), right: diagramWire( [ ( A + B ) / 2, M, B, M ] )
			};
			const list = Object.values( w ), box = { x: 0, y: 0, w: 0, h: 0 }, dia = { x: 0, y: 0, w: 0, h: 0 };
			const across = [[ 0, '0' ], [ 0.01, '10' ], [ 0.02, '20' ], [ 0.03, '30' ], [ 0.04, '40' ]], up = [[ - 1, '' ], [ - 1, '' ], [ 0, '0' ], [ 1, '' ], [ 1, '' ]];
			const scaleText = reading( '{0}', 0 ), dots = { gap: 18, radius: 2.8, alpha: 1 };
			const pairs = [[ w.up1, P.c3, d1 ], [ w.up4, P.c3, d4 ], [ w.up2, P.c4, d2 ], [ w.up3, P.c4, d3 ], [ w.top1, P.c3, d1 ], [ w.bottom3, P.c4, d3 ]], shared = [ w.top, w.down, w.left, w.right ];
			const x = ( u ) => dia.x + u * dia.w, y = ( v ) => dia.y + v * dia.h, on = ( e ) => Math.max( 0, c.current[ e ] ) / 0.3;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.8 : 1.9,
				animated: true,
				fixedStep: 1 / 480,
				label: 'The mains feeding a lamp through a bridge of four diodes, with the mains and lamp voltages traced against time',
				params: { volts: 230 },
				onParam( f, key, value ) {

					c.setValue( src, { amplitude: value * Math.SQRT2, frequency: 50 } );
					scope.reset();

				},
				reset: () => {

					c.reset();
					scope.reset();

				},
				step( f, h ) {

					const dt = h / SLOW, k = h * 900;
					c.step( dt );
					scope.write( dt, c.voltage[ L ] - c.voltage[ N ], c.voltage[ plus ] );
					const i1 = c.current[ d1 ], i2 = c.current[ d2 ], i3 = c.current[ d3 ], i4 = c.current[ d4 ];
					w.up1.phase += i1 * k;
					w.up2.phase += i2 * k;
					w.up3.phase += i3 * k;
					w.up4.phase += i4 * k;
					w.top1.phase += i1 * k;
					w.top.phase += ( i1 + i2 ) * k;
					w.down.phase += ( i1 + i2 ) * k;
					w.bottom3.phase += i3 * k;
					w.left.phase += c.current[ src ] * k;
					w.right.phase += c.current[ src ] * k;

				},
				draw( f, ctx ) {

					const wide = f.width >= 560, size = labelSize( 15 ), I = c.current[ lamp ], vpk = f.params.volts * Math.SQRT2, top = Math.max( 10, vpk * 1.15 );
					dia.x = wide ? f.width * 0.02 : 0;
					dia.y = wide ? f.height * 0.06 : size;
					dia.w = wide ? f.width * 0.36 : f.width;
					dia.h = wide ? f.height * 0.84 : f.height * 0.42 - size;
					for ( const wire of list ) {

						mapPoints( wire.unit, dia, wire.px );
						circuit.wire( ctx, wire.px, P.ink, 2.5 );

					}

					const s = Math.min( dia.w, dia.h ) * 0.065, fade = smoothstep( 0, 0.002, Math.abs( I ) );
					const i1 = c.current[ d1 ], i2 = c.current[ d2 ];
					for ( const [ wire, colour, e ] of pairs ) {

						dots.alpha = smoothstep( 0, 0.002, Math.abs( c.current[ e ] ) );
						circuit.charge( ctx, wire.px, wire.phase, colour, dots );

					}

					dots.alpha = fade;
					for ( const wire of shared ) circuit.charge( ctx, wire.px, wire.phase, i1 > i2 ? P.c3 : P.c4, dots );
					diodeSymbol( ctx, x( A ), y( 0.42 ), x( A ), y( 0.22 ), s, on( d1 ), P.c3 );
					diodeSymbol( ctx, x( B ), y( 0.42 ), x( B ), y( 0.22 ), s, on( d2 ), P.c4 );
					diodeSymbol( ctx, x( A ), y( 0.78 ), x( A ), y( 0.58 ), s, on( d3 ), P.c4 );
					diodeSymbol( ctx, x( B ), y( 0.78 ), x( B ), y( 0.58 ), s, on( d4 ), P.c3 );
					sourceSymbol( ctx, x( ( A + B ) / 2 ), y( M ), s * 1.25, P.c3 );
					lampSymbol( ctx, x( R ), y( M ), s * 1.45, P.c0, Math.min( 1, I * I * LAMP / 120 ) );
					write( ctx, 'mains', x( ( A + B ) / 2 ), y( M ) - s * 2.1, P.c3, size * 0.85 );
					write( ctx, 'lamp', x( R ) + s * 1.8, y( M ), shade( P.c0, 0.8 ), size * 0.9, 'left' );
					write( ctx, '+', x( R ) + s * 1.2, y( T ) - size * 0.7, P.muted, size );
					write( ctx, '−', x( R ) + s * 1.2, y( Bo ) + size * 0.7, P.muted, size );

					box.x = ( wide ? dia.x + dia.w : 0 ) + size * 3.4;
					box.y = ( wide ? 0 : dia.y + dia.h ) + size * 2.4;
					box.w = f.width - box.x - size * 1.2;
					box.h = f.height - box.y - size * ( wide ? 3.4 : 5.2 );
					const tick = niceStep( vpk );
					up[ 0 ][ 0 ] = - 2 * tick;
					up[ 1 ][ 0 ] = - tick;
					up[ 3 ][ 0 ] = tick;
					up[ 4 ][ 0 ] = 2 * tick;
					up[ 0 ][ 1 ] = up[ 0 ][ 0 ] < - top ? '' : scaleText( - 2 * tick );
					up[ 1 ][ 1 ] = scaleText( - tick );
					up[ 3 ][ 1 ] = scaleText( tick );
					up[ 4 ][ 1 ] = up[ 4 ][ 0 ] > top ? '' : scaleText( 2 * tick );
					axes( ctx, box, { across, up, x: [ 0, SPAN ], y: [ - top, top ], xName: 'milliseconds, slowed down forty times', yName: 'volts', zero: 0 } );
					scopeTrace( ctx, scope, 0, box, - top, top, faded( P.c3, 0.8 ), 1.8, [ 5, 4 ] );
					scopeTrace( ctx, scope, 1, box, - top, top, P.c1, 2.8 );
					legend( ctx, box.x + box.w - 4, box.y + size * 0.75, size * 0.9, 'across the lamp', P.c1, 'mains', P.c3 );

				}
			} );
			fig.slider( sliderEl, 'volts', {
				label: 'Mains voltage',
				map: ( t ) => Math.max( 2, Math.round( 265 * t * t ) ),
				unmap: ( v ) => Math.sqrt( v / 265 ),
				format: ( t ) => `${ Math.max( 2, Math.round( 265 * t * t ) ) } volts rms`,
				color: P.c3
			} );
			return fig;

		}
	},
	{
		id: 'mains-parts',
		title: 'The parts at the input',
		text: 'On the board the bridge is a <span class="naz-c3">HD06</span>, four diodes moulded into a package under five millimetres long that is soldered to the underside, and after it stand two <span class="naz-c2">bulk capacitors</span> of 6.8 microfarads rated for 400 volts, each in a can 10 millimetres across and 16 high, with the 220 microhenry <span class="naz-c4">choke</span> between them that keeps the noise of the switching off the mains, all drawn here to the sizes in their makers\' datasheets.',
		controls: [],
		build( container ) {

			const P = palette(), s = stage( { euler: [ 0.42, - 0.55, 0 ] } ), group = new Group();
			const bridge = bridgeRectifier(), c3 = bulkCapacitor(), l1 = choke(), c4 = bulkCapacitor();
			bridge.position.set( - 15, 0, 1 );
			c3.position.set( - 5.5, 0, 0 );
			l1.position.set( 4.2, 0, 1.5 );
			c4.position.set( 13, 0, 0 );
			for ( const p of [ bridge, c3, l1, c4 ] ) group.add( p );
			s.root.add( group );
			const centre = new Vector3( - 0.5, 6, 0 ), keep = keeper( group, centre );
			const names = columns( [
				[ 'HD06 bridge', bridge, 0, 2.5, 0, P.c3 ], [ 'C3, 6.8 µF', c3, - 3, 14, 0, P.c2 ],
				[ 'L1, 220 µH', l1, 0, 8.4, 0, P.c4 ], [ 'C4, 6.8 µF', c4, 3, 14, 0, P.c2 ]
			] );
			const fig = new Figure( container, {
				aspect: shape( 1.6 ),
				control: s.control,
				label: 'The bridge rectifier, the two bulk capacitors and the choke between them, drawn to their datasheet sizes and named',
				draw( f, ctx ) {

					s.frame( f, keep( f, 0 ) * ( f.width < 560 ? 1.45 : 1 ), centre );
					f.renderScene( s.scene, s.camera );
					names( f, ctx, s.camera );

				}
			} );
			return fig;

		}
	},
	{
		id: 'mains-smooth',
		title: 'Filling the capacitors',
		text: 'With <span class="naz-c2">capacitors</span> after the bridge the bulk voltage no longer falls back to zero, because they fill near each peak and the rest of the charger drains them between peaks, so the <span class="naz-c3">bulk voltage</span> becomes a sawtooth that sinks deeper as the load on the USB socket grows, while the <span class="naz-c1">current from the mains</span> flows only in the moments when the rectified mains climbs above the capacitors, in pulses that grow taller and narrower with the load, all worked out here with the board\'s 6.8 microfarad capacitors, its 220 microhenry choke and its diodes, a thermistor taken at an assumed 2 ohms, and the rest of the charger drawing the power the load needs at the specified 81 percent efficiency, so that at 85 volts and full load the model\'s rms input current can be checked against the 0.265 amperes its makers give.',
		controls: [ 'slider', 'segmented' ],
		build( container, loadEl, mainsEl ) {

			const P = palette(), SLOW = 40, c = new Circuit( { nodes: 16, elements: 20 } ), LINES = [[ 85, 60 ], [ 120, 60 ], [ 230, 50 ]];
			const el = { src: 0, d: [ 0, 0, 0, 0 ], load: 0, plus: 0, out: 0, L: 0, N: 0 };
			const scope = new Scope( 3, 500, 2 / 50 ), state = { lo: Infinity, hi: - Infinity, peak: 0, sq: 0, tc: 0, ripple: 0, low: 0, top: 0, rms: 0, period: 0.02, power: 0 };
			function rebuild( line, amps ) {

				const [ V, Hz ] = LINES[ line ], start = V * Math.SQRT2 - 2;
				c.clear();
				const L = c.node(), Lf = c.node(), N = c.node(), Nt = c.node(), plus = c.node(), mid = c.node(), out = c.node();
				el.src = c.voltageSource( L, N, { amplitude: V * Math.SQRT2, frequency: Hz } );
				c.resistor( L, Lf, INPUT.fuse );
				c.resistor( N, Nt, INPUT.thermistor );
				el.d[ 0 ] = c.diode( Lf, plus, DIODE );
				el.d[ 1 ] = c.diode( Nt, plus, DIODE );
				el.d[ 2 ] = c.diode( 0, Lf, DIODE );
				el.d[ 3 ] = c.diode( 0, Nt, DIODE );
				c.capacitor( plus, 0, INPUT.bulk, start );
				c.resistor( plus, mid, INPUT.chokeResistance );
				c.inductor( mid, out, INPUT.choke );
				c.capacitor( out, 0, INPUT.bulk, start );
				el.load = c.currentSource( out, 0, 0 );
				Object.assign( el, { plus, out, L, N } );
				state.period = 1 / Hz;
				state.power = INPUT.volts * amps / INPUT.efficiency;
				scope.span = 2 / Hz;
				scope.reset();
				state.lo = Infinity;
				state.hi = - Infinity;
				state.peak = state.sq = state.tc = 0;

			}

			rebuild( 2, 1.5 );
			const dia = { x: 0, y: 0, w: 0, h: 0 }, bv = { x: 0, y: 0, w: 0, h: 0 }, bi = { x: 0, y: 0, w: 0, h: 0 };
			const A = 0.08, B = 0.27, T = 0.16, M = 0.5, Bo = 0.84, C3 = 0.42, Lx = 0.56, C4 = 0.7, X = 0.9;
			const w = {
				up1: diagramWire( [ A, M, A, T ] ), up2: diagramWire( [ B, M, B, T ] ), up3: diagramWire( [ A, Bo, A, M ] ), up4: diagramWire( [ B, Bo, B, M ] ),
				top: diagramWire( [ A, T, C3, T ] ), feed: diagramWire( [ C3, T, Lx - 0.06, T ] ), on: diagramWire( [ Lx + 0.06, T, X, T, X, Bo, A, Bo ] ),
				left: diagramWire( [ A, M, ( A + B ) / 2, M ] ), right: diagramWire( [ ( A + B ) / 2, M, B, M ] )
			};
			const list = Object.values( w ), dots = { gap: 16, radius: 2.6, alpha: 1 }, inward = [ w.up1, w.up2, w.up3, w.up4, w.top, w.left, w.right ], onward = [ w.feed, w.on ];
			const x = ( u ) => dia.x + u * dia.w, y = ( v ) => dia.y + v * dia.h, on = ( e ) => Math.max( 0, c.current[ e ] ) / 0.3;
			const voltsText = reading( 'ripple {0} V, lowest {1} V', 0, 0 ), ampsText = reading( 'peak {0} A, rms {1} A', 2, 3 ), powerText = reading( '{0} W in', 1 );
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.62 : 1.6,
				animated: true,
				fixedStep: 1 / 600,
				label: 'The mains, the bridge, two capacitors with a choke between them and the rest of the charger as a load, with the bulk voltage and the input current traced against time',
				params: { amps: 1.5, line: 2 },
				onParam( f ) {

					rebuild( f.params.line, f.params.amps );

				},
				reset: ( f ) => rebuild( f.params.line, f.params.amps ),
				step( f, h ) {

					const dt = h / SLOW, vo = c.voltage[ el.out ];
					c.setValue( el.load, state.power / Math.max( vo, 40 ) );
					c.step( dt );
					const vin = c.voltage[ el.L ] - c.voltage[ el.N ], iin = - c.current[ el.src ], vb = c.voltage[ el.out ];
					scope.write( dt, Math.max( 0, Math.abs( vin ) - 2 * INPUT.forward ), vb, Math.abs( iin ) );
					const k = h * 260;
					w.up1.phase += c.current[ el.d[ 0 ] ] * k;
					w.up2.phase += c.current[ el.d[ 1 ] ] * k;
					w.up3.phase += c.current[ el.d[ 2 ] ] * k;
					w.up4.phase += c.current[ el.d[ 3 ] ] * k;
					w.top.phase += ( c.current[ el.d[ 0 ] ] + c.current[ el.d[ 1 ] ] ) * k;
					w.feed.phase += c.current[ el.load ] * k;
					w.on.phase += c.current[ el.load ] * k;
					w.left.phase -= iin * k;
					w.right.phase -= iin * k;
					// what one whole cycle of the mains did
					state.lo = Math.min( state.lo, vb );
					state.hi = Math.max( state.hi, vb );
					state.peak = Math.max( state.peak, Math.abs( iin ) );
					state.sq += iin * iin * dt;
					state.tc += dt;
					if ( state.tc >= state.period ) {

						state.ripple = state.hi - state.lo;
						state.low = state.lo;
						state.top = state.peak;
						state.rms = Math.sqrt( state.sq / state.tc );
						state.lo = Infinity;
						state.hi = - Infinity;
						state.peak = state.sq = state.tc = 0;

					}

				},
				draw( f, ctx ) {

					const wide = f.width >= 560, size = labelSize( 15 ), V = LINES[ f.params.line ][ 0 ], vpk = V * Math.SQRT2, vmax = Math.ceil( vpk * 1.1 / 50 ) * 50;
					dia.x = 0;
					dia.y = wide ? f.height * 0.1 : size * 1.2;
					dia.w = wide ? f.width * 0.4 : f.width;
					dia.h = wide ? f.height * 0.7 : f.height * 0.34 - size * 1.2;
					for ( const wire of list ) {

						mapPoints( wire.unit, dia, wire.px );
						circuit.wire( ctx, wire.px, P.ink, 2.5 );

					}

					const s = Math.min( dia.w * 0.9, dia.h ) * 0.065;
					dots.alpha = smoothstep( 0.005, 0.05, Math.abs( c.current[ el.src ] ) );
					for ( const wire of inward ) circuit.charge( ctx, wire.px, wire.phase, P.c1, dots );
					dots.alpha = smoothstep( 0, 0.02, c.current[ el.load ] );
					for ( const wire of onward ) circuit.charge( ctx, wire.px, wire.phase, P.c3, dots );
					diodeSymbol( ctx, x( A ), y( 0.42 ), x( A ), y( 0.24 ), s, on( el.d[ 0 ] ), P.c1 );
					diodeSymbol( ctx, x( B ), y( 0.42 ), x( B ), y( 0.24 ), s, on( el.d[ 1 ] ), P.c1 );
					diodeSymbol( ctx, x( A ), y( 0.76 ), x( A ), y( 0.58 ), s, on( el.d[ 2 ] ), P.c1 );
					diodeSymbol( ctx, x( B ), y( 0.76 ), x( B ), y( 0.58 ), s, on( el.d[ 3 ] ), P.c1 );
					sourceSymbol( ctx, x( ( A + B ) / 2 ), y( M ), s * 1.1, P.c3 );
					tankSymbol( ctx, x( C3 ), y( T ), y( Bo ), s * 1.3, c.voltage[ el.plus ] / vmax, P.c2 );
					tankSymbol( ctx, x( C4 ), y( T ), y( Bo ), s * 1.3, c.voltage[ el.out ] / vmax, P.c2 );
					ctx.fillStyle = P.paper;
					ctx.fillRect( x( Lx ) - s * 1.6, y( T ) - s, s * 3.2, s * 2 );
					circuit.inductance( ctx, x( Lx ) - s * 1.6, y( T ), x( Lx ) + s * 1.6, 3, P.c4 );
					ctx.fillRect( x( X ) - s * 1.1, y( M ) - s * 1.7, s * 2.2, s * 3.4 );
					ctx.strokeStyle = P.ink;
					ctx.lineWidth = 2;
					ctx.strokeRect( x( X ) - s * 1.1, y( M ) - s * 1.7, s * 2.2, s * 3.4 );
					write( ctx, 'C3', x( C3 ), y( Bo ) + size * 1.1, P.c2, size * 0.85 );
					write( ctx, 'C4', x( C4 ), y( Bo ) + size * 1.1, P.c2, size * 0.85 );
					write( ctx, 'L1', x( Lx ), y( T ) - s * 1.5, P.c4, size * 0.85 );
					write( ctx, 'rest of the', x( X ), y( Bo ) + size * 1.1, P.muted, size * 0.8 );
					write( ctx, 'charger', x( X ), y( Bo ) + size * 2.1, P.muted, size * 0.8 );
					write( ctx, powerText( state.power ), x( X ), y( T ) - s * 1.5, P.c3, size * 0.8 );

					// the bulk voltage over the rectified mains, and the current the mains gives
					const left = ( wide ? dia.w : 0 ) + size * 3.6, topY = ( wide ? 0 : dia.y + dia.h + size * 1.6 ) + size * 2.2, room = f.height - topY - size * ( wide ? 3.2 : 5 );
					bv.x = bi.x = left;
					bv.w = bi.w = f.width - left - size * 1.2;
					bv.y = topY;
					bv.h = room * 0.56;
					bi.y = topY + room * 0.56 + size * 3;
					bi.h = room * 0.44 - size * 3;
					const ms = 2000 / ( 1 / state.period ), across = MARKS[ f.params.line === 2 ? 0 : 1 ];
					axes( ctx, bv, { across, up: VOLT_UP[ vmax ] || voltUp( vmax ), x: [ 0, ms ], y: [ 0, vmax ], xName: '', yName: 'bulk voltage, volts' } );
					scopeTrace( ctx, scope, 0, bv, 0, vmax, faded( P.ink, 0.45 ), 1.6, [ 5, 4 ] );
					scopeTrace( ctx, scope, 1, bv, 0, vmax, P.c3, 2.8 );
					axes( ctx, bi, { across, up: AMP_UP, x: [ 0, ms ], y: [ 0, 1.5 ], xName: 'milliseconds, slowed down forty times', yName: 'current from the mains, amperes' } );
					scopeTrace( ctx, scope, 2, bi, 0, 1.5, P.c1, 2.4 );
					write( ctx, voltsText( state.ripple, state.low ), bv.x + bv.w - 4, bv.y + bv.h - size * 0.8, P.c3, size * 0.9, 'right' );
					legend( ctx, bv.x + bv.w - 4, bv.y + size * 0.75, size * 0.9, 'bulk voltage on C4', P.c3, 'rectified mains', P.muted );
					write( ctx, ampsText( state.top, state.rms ), bi.x + bi.w - 4, bi.y + size * 0.2, P.c1, size * 0.9, 'right' );

				}
			} );
			fig.slider( loadEl, 'amps', {
				label: 'Load on the USB socket',
				map: ( t ) => t * 2.1,
				unmap: ( a ) => a / 2.1,
				format: ( t ) => `${ ( t * 2.1 ).toFixed( 2 ) } amperes at 5 volts`,
				color: P.c3
			} );
			fig.segmented( mainsEl, 'line', [ '85 V 60 Hz', '120 V 60 Hz', '230 V 50 Hz' ], { label: 'Mains' } );
			return fig;

		}
	}
];

// divisions of the plots of the smoothing figure, made once
const MARKS = [[[ 0, '0' ], [ 10, '10' ], [ 20, '20' ], [ 30, '30' ], [ 40, '40' ]], [[ 0, '0' ], [ 10, '10' ], [ 20, '20' ], [ 30, '30' ]]];
const AMP_UP = [[ 0, '0' ], [ 0.5, '0.5' ], [ 1, '1' ], [ 1.5, '1.5' ]];
const VOLT_UP = {};
function voltUp( top ) {

	const step = top > 250 ? 100 : 50, out = [];
	for ( let v = 0; v <= top; v += step ) out.push( [ v, String( v ) ] );
	VOLT_UP[ top ] = out;
	return out;

}
