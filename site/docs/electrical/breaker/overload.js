// Too much current: the circuit the breaker guards and the current its appliances add up to, the heat that current makes
// in the cable, the strip of two metals that bends with the same heat inside the breaker until it trips the latch, and
// the maker's curve of how long that takes.
import { Figure, circle, circuit, clamp, faded, font, labelSize, line, mix, palette, reading, shade, smoothstep, tablet, withAlpha, write } from 'naz.js/explain';
import { Circuit } from 'naz.js/explain/sim';
import { shape } from '../../computers/microcontrollers/shared.js';
import { BANDS as MAKER_BANDS, BIMETAL, MAGNETIC, RATINGS, THERMAL } from './model.js';

// --- the numbers ---------------------------------------------------------------------------------------------------

// The breaker, as its maker rates it: 16 A, and 7.6 milliohms from terminal to terminal.
const RATED = RATINGS.rated, BREAKER_OHMS = RATINGS.resistance;

// The circuit: 230 V at the board and an assumed 20 m of a typical 1.5 mm² copper cable, whose conductors have
// 11.5 milliohms in every metre at 20 °C, worked out from copper's resistivity, rising by 0.393 % for every kelvin.
const MAINS = RATINGS.volts, RUN = 20, CONDUCTOR = 0.0115, COPPER_RISE = 0.00393;

// What the cable may carry clipped to a wall, 19.5 A, which brings its conductors to the 70 °C its PVC may reach in a
// 30 °C room; from that rating its thermal resistance to the room is 3.8 K m / W, and its heat capacity is that of the
// copper, 10.4 J / ( K m ), with the PVC assumed to double it.
const CABLE_RATING = 19.5, PVC_LIMIT = 70, ROOM = 30, CABLE_RTH = 3.8, CABLE_HEAT = 20;

// The slow trip, shared with the other chapters and fitted to the maker's B band, not the maker's own numbers: the
// warmth of the bimetal follows the heat I²R with one time constant of 57 s, and it trips at the warmth a steady 1.3
// times the rated current would reach.
const HOLD = THERMAL.limit, TAU = THERMAL.tau;

// The fast trip, for the trip curve: the coil is assumed to throw the breaker open in about 10 ms at a current midway
// between the two the standard sets for each characteristic (B 3 and 5, C 5 and 10, D 10 and 20 times the rating).
const MAGNET = [ MAGNETIC.pickup.B, MAGNETIC.pickup.C, MAGNETIC.pickup.D ], FAST = MAGNETIC.time;

// The bimetal: a stand-in strip of a 36 % nickel iron rolled onto a nickel-manganese steel, whose tip moves
// 15.6 millionths of L² / s for every kelvin; the strip's size, 30 by 5 by 0.8 mm, is assumed, chosen so that its
// resistance is most of the breaker's, and so is the rise of 60 K at which it reaches the latch, which makes it warm by
// about 35 K at the rated current.
const STRIP = { length: BIMETAL.length, thickness: BIMETAL.thickness, width: BIMETAL.width, deflection: BIMETAL.a };
const TRIP_WARMING = BIMETAL.tripRise; // K
const RATED_WARMING = TRIP_WARMING / ( HOLD * HOLD ); // K, the steady rise at the rated current
const TIP_PER_KELVIN = STRIP.deflection * STRIP.length * STRIP.length / STRIP.thickness; // mm / K
const TRIP_TIP = TRIP_WARMING * TIP_PER_KELVIN; // mm

// Appliances: a 2 kW heater and an assumed 3 kW kettle, each a resistance that draws its power at 230 V.
const APPLIANCES = [
	{ name: 'heater', power: 2000, kind: 0 },
	{ name: 'kettle', power: 3000, kind: 1 },
	{ name: 'heater', power: 2000, kind: 0 }
];

// The maker's B, C and D bands, read from its printed curves: for each multiple of the rated current, the shortest and
// the longest time to trip, s, for B, C and D in turn; Infinity is over an hour, and 0 below the 10 ms the curves reach.
// The bands are drawn to an hour at the top, so their 3,600 s is turned into Infinity here.
const BANDS = MAKER_BANDS.multiples.map( ( m, i ) => {

	const row = [ m ];
	for ( const kind of [ 'B', 'C', 'D' ] ) row.push( MAKER_BANDS[ kind ][ i ][ 0 ], MAKER_BANDS[ kind ][ i ][ 1 ] >= 3600 ? Infinity : MAKER_BANDS[ kind ][ i ][ 1 ] );
	return row;

} );

// colours of the real things drawn
const CASE = '#DCDCD7', COVER = '#E8E8E4', HANDLE = '#55585B', PRINT = '#3B3E41', COPPER = '#C47A45';
const LINE_CORE = '#8A5A35', NEUTRAL_CORE = '#4F78B0', EARTH_GREEN = '#3E9B4F', EARTH_YELLOW = '#E2CB3A', SHEATH = '#E9E9E5';
const ACTIVE = '#B8B2A6', PASSIVE = '#8E959C';

// --- the models ------------------------------------------------------------------------------------------------------

/**
 * How long the fitted bimetal takes to trip from cold at a steady current.
 *
 * @param {number} multiple - The current as a multiple of the rated current.
 * @return {number} Seconds, or Infinity if it never trips.
 */
function slowTrip( multiple ) {

	const x = ( multiple / HOLD ) * ( multiple / HOLD );
	return x <= 1 ? Infinity : TAU * Math.log( x / ( x - 1 ) );

}

/**
 * How much longer the fitted bimetal takes to trip from a warmth it already has.
 *
 * @param {number} multiple - The current as a multiple of the rated current.
 * @param {number} warmth - The bimetal's warmth as a fraction of the warmth at which it trips.
 * @return {number} Seconds, or Infinity if it never trips.
 */
function warmTrip( multiple, warmth ) {

	const x = ( multiple / HOLD ) * ( multiple / HOLD );
	if ( warmth >= 1 ) return 0;
	return x <= 1 ? Infinity : TAU * Math.log( ( x - warmth ) / ( x - 1 ) );

}

/**
 * Moves the bimetal's warmth on by a step, exactly for a current held through the step.
 *
 * @param {number} warmth - As a fraction of the warmth at which it trips.
 * @param {number} amps
 * @param {number} h - s.
 * @return {number}
 */
function warm( warmth, amps, h ) {

	const x = ( amps / ( HOLD * RATED ) ) * ( amps / ( HOLD * RATED ) );
	return x + ( warmth - x ) * Math.exp( - h / TAU );

}

/**
 * The heat in a metre of the cable, both loaded conductors.
 *
 * @param {number} amps
 * @param {number} T - Temperature of the conductors, °C.
 * @return {number} W / m.
 */
function cableHeat( amps, T ) {

	return 2 * amps * amps * CONDUCTOR * ( 1 + COPPER_RISE * ( T - 20 ) );

}

/**
 * The temperature the cable's conductors settle at for a steady current, from C dT/dt = P( T ) - ( T - room ) / Rth.
 *
 * @param {number} amps
 * @return {number} °C, or Infinity if no balance is reached.
 */
function cableSteady( amps ) {

	const a = CABLE_RTH * 2 * amps * amps * CONDUCTOR, d = 1 - COPPER_RISE * a;
	return d <= 0 ? Infinity : ( ROOM + a * ( 1 - COPPER_RISE * 20 ) ) / d;

}

/**
 * Where a log scale puts a value.
 *
 * @param {number} v
 * @param {number} lo - The value at `a`.
 * @param {number} hi - The value at `b`.
 * @param {number} a
 * @param {number} b
 * @return {number}
 */
function logScale( v, lo, hi, a, b ) {

	return a + ( b - a ) * Math.log( v / lo ) / Math.log( hi / lo );

}

/**
 * The maker's band at any current, between the rows it was read at, on log scales.
 *
 * @param {number} m - Multiple of the rated current.
 * @param {number} kind - 0 for B, 1 for C, 2 for D.
 * @param {{low: number, high: number}} out - Seconds; 0 for below 10 ms, Infinity for over an hour, NaN outside the rows.
 * @return {{low: number, high: number}}
 */
function bandAt( m, kind, out ) {

	out.low = out.high = NaN;
	if ( m < BANDS[ 0 ][ 0 ] ) return out;
	const last = BANDS[ BANDS.length - 1 ];
	if ( m >= last[ 0 ] ) {

		out.low = 0;
		out.high = last[ 2 + 2 * kind ] > FAST * 1.5 ? last[ 2 + 2 * kind ] : FAST;
		return out;

	}

	for ( let i = 0; i < BANDS.length - 1; i ++ ) {

		const p = BANDS[ i ], q = BANDS[ i + 1 ];
		if ( m < p[ 0 ] || m >= q[ 0 ] ) continue;
		const t = Math.log( m / p[ 0 ] ) / Math.log( q[ 0 ] / p[ 0 ] );
		out.low = between( p[ 1 + 2 * kind ], q[ 1 + 2 * kind ], t );
		out.high = between( p[ 2 + 2 * kind ], q[ 2 + 2 * kind ], t );
		return out;

	}

	return out;

}

/** Interpolates two band times on a log scale, keeping 0 and Infinity as they are. */
function between( a, b, t ) {

	if ( a === Infinity && b === Infinity ) return Infinity;
	if ( a === 0 && b === 0 ) return 0;
	if ( a === Infinity || b === Infinity ) return t < 0.5 ? a : b;
	if ( a === 0 || b === 0 ) return t < 0.5 ? a : b;
	return Math.exp( Math.log( a ) + ( Math.log( b ) - Math.log( a ) ) * t );

}

/**
 * A time as a reader would say it.
 *
 * @param {number} s
 * @return {string}
 */
function spoken( s ) {

	if ( s === Infinity ) return 'never';
	if ( s < 0.0105 ) return 'about 10 ms';
	if ( s < 1 ) return `${ Math.round( s * 1000 ) } ms`;
	if ( s < 10 ) return `${ s.toFixed( 1 ) } s`;
	if ( s < 90 ) return `${ Math.round( s ) } s`;
	if ( s < 3600 ) {

		const m = Math.floor( s / 60 ), r = Math.round( s - m * 60 );
		return r === 0 || m >= 10 ? `${ Math.round( s / 60 ) } min` : `${ m } min ${ r } s`;

	}

	return `${ ( s / 3600 ).toFixed( 1 ) } h`;

}

/**
 * Text from a number that is worked out again only when the number, rounded as given, changes.
 *
 * @param {function(number):string} text
 * @param {number} [step=1] - What the number is rounded to first.
 * @return {function(number):string}
 */
function remembered( text, step = 1 ) {

	let last = NaN, out = '';
	return ( v ) => {

		const r = v === Infinity ? Infinity : Math.round( v / step ) * step;
		if ( r !== last ) {

			last = r;
			out = text( r );

		}

		return out;

	};

}

/** A record of a value over time, for a plot that scrolls: a ring of samples that creates nothing once made. */
class Trace {

	/**
	 * @param {number} size - The most samples kept.
	 */
	constructor( size ) {

		this.t = new Float64Array( size );
		this.v = new Float64Array( size );
		this.size = size;
		this.count = 0;
		this.head = 0;

	}

	clear() {

		this.count = this.head = 0;

	}

	/**
	 * @param {number} t
	 * @param {number} v
	 */
	push( t, v ) {

		this.t[ this.head ] = t;
		this.v[ this.head ] = v;
		this.head = ( this.head + 1 ) % this.size;
		if ( this.count < this.size ) this.count ++;

	}

	/**
	 * Strokes the samples inside a box, from time `t0` at its left to `t1` at its right and value `v0` at its foot to
	 * `v1` at its head, cut off at the box.
	 *
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {{x: number, y: number, w: number, h: number}} box
	 * @param {number} t0
	 * @param {number} t1
	 * @param {number} v0
	 * @param {number} v1
	 * @param {string} color
	 * @param {number} [width=2.5]
	 */
	draw( ctx, box, t0, t1, v0, v1, color, width = 2.5 ) {

		if ( this.count < 2 ) return;
		ctx.save();
		ctx.beginPath();
		ctx.rect( box.x, box.y - 2, box.w + 2, box.h + 4 );
		ctx.clip();
		ctx.beginPath();
		let started = false;
		for ( let i = 0; i < this.count; i ++ ) {

			const k = ( this.head - this.count + i + this.size ) % this.size, t = this.t[ k ];
			if ( t < t0 ) continue;
			const x = box.x + box.w * ( t - t0 ) / ( t1 - t0 ), y = box.y + box.h - box.h * ( Math.min( this.v[ k ], v1 + ( v1 - v0 ) ) - v0 ) / ( v1 - v0 );
			if ( started ) ctx.lineTo( x, y );
			else ctx.moveTo( x, y );
			started = true;

		}

		ctx.lineJoin = 'round';
		ctx.lineWidth = width;
		ctx.strokeStyle = color;
		ctx.stroke();
		ctx.restore();

	}

}

// --- drawing the real things ---------------------------------------------------------------------------------------

/** A terminal screw seen from the front, a Pozidriv head in its cage. */
function screw( ctx, x, y, r ) {

	circle( ctx, x, y, r * 1.25, '#9EA3A7' );
	circle( ctx, x, y, r, '#C9CDD0', '#7D8286', 1 );
	line( ctx, x - r * 0.62, y, x + r * 0.62, y, '#5D6266', Math.max( 1, r * 0.28 ) );
	line( ctx, x, y - r * 0.62, x, y + r * 0.62, '#5D6266', Math.max( 1, r * 0.28 ) );

}

/**
 * The front of the breaker, to its true proportions: 17.5 mm wide and 90 mm tall, a raised front of 45 mm round the
 * handle, the window that is red when it is on and green when it is off, the dark band with its print, and a terminal
 * screw at each end.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Left edge.
 * @param {number} y - Top edge.
 * @param {number} k - Pixels per millimetre.
 * @param {number} down - 0 with the handle up and on, 1 with it down and off.
 * @param {boolean} marked - Picks it out.
 */
function breakerFront( ctx, x, y, k, down, marked ) {

	const w = 17.5 * k, cx = x + w / 2;
	ctx.beginPath();
	ctx.roundRect( x, y, w, 90 * k, 1.6 * k );
	ctx.fillStyle = CASE;
	ctx.fill();
	ctx.lineWidth = 1;
	ctx.strokeStyle = shade( CASE, 0.62 );
	ctx.stroke();
	screw( ctx, cx, y + 9 * k, 3.1 * k );
	screw( ctx, cx, y + 81 * k, 3.1 * k );
	ctx.beginPath();
	ctx.roundRect( x + 1.3 * k, y + 22.5 * k, w - 2.6 * k, 45 * k, 1.3 * k );
	ctx.fillStyle = COVER;
	ctx.fill();
	ctx.strokeStyle = shade( COVER, 0.72 );
	ctx.stroke();
	// the window, red for on and green for off
	ctx.fillStyle = down < 0.5 ? '#C8343A' : '#3E9A4A';
	ctx.fillRect( cx - 3.4 * k, y + 25.5 * k, 6.8 * k, 4.2 * k );
	// the slot the handle moves in, and the handle
	ctx.fillStyle = '#B9B9B4';
	ctx.fillRect( cx - 4.3 * k, y + 32 * k, 8.6 * k, 25 * k );
	const hy = y + ( 33 + 11 * down ) * k;
	ctx.beginPath();
	ctx.roundRect( cx - 3.7 * k, hy, 7.4 * k, 12 * k, 0.8 * k );
	ctx.fillStyle = HANDLE;
	ctx.fill();
	line( ctx, cx - 2.8 * k, hy + ( down < 0.5 ? 1.2 : 10.8 ) * k, cx + 2.8 * k, hy + ( down < 0.5 ? 1.2 : 10.8 ) * k, '#7E8285', Math.max( 1, 0.7 * k ) );
	// the dark band with the print under the handle
	ctx.fillStyle = PRINT;
	ctx.fillRect( x + 1.3 * k, y + 58.5 * k, w - 2.6 * k, 8 * k );
	if ( 4.2 * k >= 7 ) {

		ctx.font = font( Math.round( 4.2 * k ), 600 );
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillStyle = '#FFFFFF';
		ctx.fillText( 'B16', cx, y + 62.7 * k );

	}

	if ( marked ) {

		ctx.beginPath();
		ctx.roundRect( x - 2.5, y - 2.5, w + 5, 90 * k + 5, 2.4 * k );
		ctx.lineWidth = 2;
		ctx.strokeStyle = palette().c1;
		ctx.stroke();

	}

}

/**
 * An oil-filled radiator standing on the floor, warm when it is on.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cx - Middle.
 * @param {number} floor
 * @param {number} w
 * @param {number} h
 * @param {number} glow - 0 to 1.
 * @param {number} time - s, for the warm air rising.
 */
function heater( ctx, cx, floor, w, h, glow, time ) {

	const P = palette(), n = 7, fin = w / ( n + 1.2 ), gap = ( w - n * fin ) / ( n - 1 ), top = floor - h, foot = h * 0.08;
	const body = mix( '#ECECE8', '#F2B48C', 0.55 * glow ), edge = shade( '#ECECE8', 0.62 );
	ctx.fillStyle = mix( '#D6D6D1', '#E59D72', 0.5 * glow );
	ctx.fillRect( cx - w / 2 + fin * 0.4, top + h * 0.12, w - fin * 0.8, h * 0.08 );
	ctx.fillRect( cx - w / 2 + fin * 0.4, floor - foot - h * 0.16, w - fin * 0.8, h * 0.07 );
	for ( let i = 0; i < n; i ++ ) {

		const x = cx - w / 2 + i * ( fin + gap );
		ctx.beginPath();
		ctx.roundRect( x, top, fin, h - foot, fin * 0.45 );
		ctx.fillStyle = body;
		ctx.fill();
		ctx.lineWidth = 1;
		ctx.strokeStyle = edge;
		ctx.stroke();
		line( ctx, x + fin * 0.3, top + fin * 0.6, x + fin * 0.3, floor - foot - fin * 0.6, withAlpha( '#FFFFFF', 0.8 ), 1 );

	}

	// the dial box on the end, and the feet
	ctx.beginPath();
	ctx.roundRect( cx + w / 2 - fin * 0.2, top + h * 0.18, fin * 0.9, h * 0.22, 2 );
	ctx.fillStyle = '#D9D9D4';
	ctx.fill();
	ctx.stroke();
	circle( ctx, cx + w / 2 + fin * 0.25, top + h * 0.26, fin * 0.22, '#8A8E92' );
	circle( ctx, cx + w / 2 + fin * 0.25, top + h * 0.35, fin * 0.12, glow > 0.05 ? P.c1 : '#B5B5B0' );
	for ( let s = - 1; s <= 1; s += 2 ) {

		line( ctx, cx + s * w * 0.3, floor - foot, cx + s * w * 0.38, floor - 2, '#8F9396', 2 );
		circle( ctx, cx + s * w * 0.38, floor - 2.5, 2.5, '#55585B' );

	}

	// warm air rising off the top
	if ( glow > 0.02 ) for ( let i = 0; i < 3; i ++ ) {

		const x = cx - w * 0.25 + i * w * 0.25;
		ctx.beginPath();
		for ( let j = 0; j <= 10; j ++ ) {

			const yy = top - 4 - j * h * 0.028, xx = x + Math.sin( j * 0.9 - time * 3 + i ) * 3;
			if ( j === 0 ) ctx.moveTo( xx, yy );
			else ctx.lineTo( xx, yy );

		}

		ctx.lineWidth = 1.5;
		ctx.strokeStyle = faded( P.c1, Math.round( glow * 5 ) / 10 );
		ctx.stroke();

	}

}

/**
 * A jug kettle on its base, with steam when it is on.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cx - Middle.
 * @param {number} floor
 * @param {number} w
 * @param {number} h
 * @param {number} glow - 0 to 1.
 * @param {number} time - s.
 */
function kettle( ctx, cx, floor, w, h, glow, time ) {

	const P = palette(), base = h * 0.09, bottom = floor - base, top = floor - h * 0.86, half = w * 0.3, edge = '#7E8286';
	// the power base
	ctx.beginPath();
	ctx.roundRect( cx - w * 0.38, floor - base, w * 0.76, base, base * 0.4 );
	ctx.fillStyle = '#4A4D50';
	ctx.fill();
	// the handle, behind the body
	ctx.beginPath();
	ctx.moveTo( cx + half * 0.8, top + h * 0.08 );
	ctx.bezierCurveTo( cx + half * 1.85, top + h * 0.02, cx + half * 1.85, bottom - h * 0.22, cx + half * 0.95, bottom - h * 0.12 );
	ctx.lineWidth = Math.max( 3, w * 0.07 );
	ctx.strokeStyle = '#595C60';
	ctx.stroke();
	// the spout
	ctx.beginPath();
	ctx.moveTo( cx - half * 0.86, top + h * 0.06 );
	ctx.lineTo( cx - half * 1.32, top - h * 0.03 );
	ctx.lineTo( cx - half * 1.2, top + h * 0.12 );
	ctx.closePath();
	ctx.fillStyle = '#D4D6D8';
	ctx.fill();
	ctx.lineWidth = 1;
	ctx.strokeStyle = edge;
	ctx.stroke();
	// the body, wider at the foot
	ctx.beginPath();
	ctx.moveTo( cx - half * 0.86, top );
	ctx.lineTo( cx + half * 0.86, top );
	ctx.lineTo( cx + half * 1.05, bottom );
	ctx.lineTo( cx - half * 1.05, bottom );
	ctx.closePath();
	ctx.fillStyle = '#D9DCDE';
	ctx.fill();
	ctx.stroke();
	// a highlight down the rounded front
	line( ctx, cx - half * 0.42, top + h * 0.06, cx - half * 0.5, bottom - h * 0.06, withAlpha( '#FFFFFF', 0.85 ), Math.max( 2, w * 0.05 ) );
	// the lid and its knob
	ctx.beginPath();
	ctx.ellipse( cx, top, half * 0.86, h * 0.05, 0, Math.PI, 0 );
	ctx.fillStyle = '#9DA2A6';
	ctx.fill();
	ctx.stroke();
	ctx.fillStyle = '#595C60';
	ctx.fillRect( cx - half * 0.18, top - h * 0.08, half * 0.36, h * 0.04 );
	// the water window and the switch light
	ctx.beginPath();
	ctx.roundRect( cx - half * 0.12, top + h * 0.2, half * 0.24, h * 0.42, half * 0.1 );
	ctx.fillStyle = mix( '#BFD6E6', '#D7E8F2', glow );
	ctx.fill();
	ctx.stroke();
	circle( ctx, cx + half * 0.62, bottom - h * 0.08, Math.max( 2, w * 0.025 ), glow > 0.05 ? P.c1 : '#9A9A96' );
	// steam from the spout
	if ( glow > 0.02 ) for ( let i = 0; i < 3; i ++ ) {

		const x = cx - half * 1.32 - i * 3, rise = ( ( time * 0.6 + i / 3 ) % 1 );
		ctx.beginPath();
		for ( let j = 0; j <= 8; j ++ ) {

			const yy = top - h * 0.05 - j * h * 0.03 - rise * h * 0.1, xx = x + Math.sin( j * 0.8 + time * 2 + i * 2 ) * 2.5 - j * 0.6;
			if ( j === 0 ) ctx.moveTo( xx, yy );
			else ctx.lineTo( xx, yy );

		}

		ctx.lineWidth = 2;
		ctx.strokeStyle = faded( '#9AA4AC', Math.round( glow * ( 1 - rise ) * 6 ) / 10 );
		ctx.stroke();

	}

}

/**
 * An outlet in a wall plate, with a plug in it.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 */
function outlet( ctx, x, y, r ) {

	circle( ctx, x, y, r, '#E2E2DE', '#A6A6A1', 1 );
	circle( ctx, x, y, r * 0.74, '#F6F6F4', '#9A9A96', 1 );
	// the plug's grip and its cord leaving downwards
	ctx.fillStyle = '#E9E9E6';
	ctx.beginPath();
	ctx.roundRect( x - r * 0.3, y + r * 0.2, r * 0.6, r * 0.75, r * 0.15 );
	ctx.fill();
	ctx.lineWidth = 1;
	ctx.strokeStyle = '#9A9A96';
	ctx.stroke();

}

const _feed = new Float32Array( 6 );

/** Three points as the flat list that `circuit.wire` takes; the same list is returned every time. */
function feed( x0, y0, x1, y1, x2, y2 ) {

	_feed[ 0 ] = x0;
	_feed[ 1 ] = y0;
	_feed[ 2 ] = x1;
	_feed[ 3 ] = y1;
	_feed[ 4 ] = x2;
	_feed[ 5 ] = y2;
	return _feed;

}

/** Fills a flat list with points along a cubic curve, and returns how many numbers it wrote. */
function bezier( out, x0, y0, x1, y1, x2, y2, x3, y3, n ) {

	for ( let i = 0; i <= n; i ++ ) {

		const t = i / n, u = 1 - t;
		out[ 2 * i ] = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
		out[ 2 * i + 1 ] = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;

	}

	return 2 * n + 2;

}

const _fonts = new Map();

/**
 * The font for a size, made once.
 *
 * @param {number} size - px.
 * @return {string}
 */
function fontOf( size ) {

	let f = _fonts.get( size );
	if ( f === undefined ) _fonts.set( size, f = font( size ) );
	return f;

}

/**
 * Writes a label that stays inside the figure.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @param {string} color
 * @param {number} size
 * @param {string} align
 * @param {number} left - The left edge it may not cross.
 * @param {number} right - The right edge.
 * @param {number} [alpha=1]
 */
function inside( ctx, text, x, y, color, size, align, left, right, alpha = 1 ) {

	ctx.font = fontOf( size );
	const w = ctx.measureText( text ).width + 4;
	let x0 = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
	x0 = clamp( x0, left, right - w );
	write( ctx, text, x0 + w / 2, y, color, size, 'center', alpha );

}

/**
 * One layer of a bent strip, as a band between two offsets from its centre line, which is an arc of the strip's
 * curvature rising from its clamped foot and bending to the right for a positive curvature.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, length: number, kappa: number}} bend - The foot, the length, px, and the curvature, 1 / px.
 * @param {number} from - Offset of one face from the centre line, px, positive to the right.
 * @param {number} to - Offset of the other face.
 * @param {number} extra - How much longer this layer is, px.
 * @param {string} color
 */
function layer( ctx, bend, from, to, extra, color ) {

	const N = 40, kappa = bend.kappa, flat = Math.abs( kappa ) < 1e-9;
	ctx.beginPath();
	for ( let pass = 0; pass < 2; pass ++ ) for ( let i = 0; i <= N; i ++ ) {

		const j = pass === 0 ? i : N - i, sl = ( bend.length + extra ) * j / N, th = kappa * sl, o = pass === 0 ? from : to;
		const cx = flat ? 0 : ( 1 - Math.cos( th ) ) / kappa, cy = flat ? sl : Math.sin( th ) / kappa;
		const x = bend.x + cx + o * Math.cos( th ), y = bend.y - cy + o * Math.sin( th );
		if ( pass === 0 && i === 0 ) ctx.moveTo( x, y );
		else ctx.lineTo( x, y );

	}

	ctx.closePath();
	ctx.fillStyle = color;
	ctx.fill();
	ctx.lineWidth = 1;
	ctx.strokeStyle = shade( color, 0.62 );
	ctx.stroke();

}

/**
 * A reading on a tablet whose left edge is at a point.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x - Left edge.
 * @param {number} y - Middle.
 * @param {string} color
 * @return {number} Width of the tablet, px.
 */
function tabletAt( ctx, text, x, y, color ) {

	const size = labelSize( 16 );
	ctx.font = fontOf( size );
	const w = ctx.measureText( text ).width + size * 1.2;
	return tablet( ctx, text, x + w / 2, y, color );

}

const _band = { low: 0, high: 0 };

// --- the figures -------------------------------------------------------------------------------------------------------

export const figures = [
	{
		id: 'over-circuit',
		title: 'A circuit in a house',
		text: 'The breaker sits in a row in the consumer unit at the start of one circuit, whose <span class="naz-c3">current</span> runs out along one conductor of the cable to the socket and back along the other, and as you switch on a 2 kW heater, an assumed 3 kW kettle and then a second heater, the currents add up in the breaker, worked out live from 230 V, the breaker’s own 7.6 milliohms and an assumed 20 m of a typical 1.5 mm² cable, until the total passes the breaker’s <span class="naz-c1">rating of 16 A</span> and the <span class="naz-c5">19.5 A the cable may carry</span>, when the breaker starts counting down to a trip by a time fitted to its maker’s curve, which runs here four times faster than life.',
		controls: [ 'segmented' ],
		build( container, segEl ) {

			const P = palette(), SPEED = 4;
			const c = new Circuit( { nodes: 10, elements: 12 } ), bus = c.node(), out = c.node(), socket = c.node(), back = c.node();
			c.voltageSource( bus, 0, MAINS );
			const breaker = c.switch( bus, out, true, { on: BREAKER_OHMS } );
			c.resistor( out, socket, RUN * CONDUCTOR );
			c.resistor( back, 0, RUN * CONDUCTOR );
			const loads = APPLIANCES.map( ( a ) => {

				const k = c.node();
				return { toggle: c.switch( socket, k, false, { on: 1e-4 } ), load: c.resistor( k, back, MAINS * MAINS / a.power ) };

			} );

			const amps = reading( '{0} A', 1 ), each = reading( '{0} A', 1 ), drop = reading( 'socket at {0} V, the cable loses {1} V', 0, 1 );
			const countdown = remembered( ( s ) => `over the rating: trips in about ${ spoken( s ) }` );
			const after = remembered( ( s ) => `tripped after ${ spoken( s ) }, the circuit is off` );
			const lineFlat = new Float32Array( 12 ), backFlat = new Float32Array( 12 ), cords = APPLIANCES.map( () => new Float32Array( 26 ) );
			const ticks = [ 0, 8, 16, 24, 32 ], tickText = [ '0', '8', '16', '24', '32 A' ], titles = APPLIANCES.map( ( a ) => `${ a.name }, ${ a.power / 1000 } kW` );

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.82 : 1.55,
				animated: true,
				fixedStep: 1 / 120,
				label: 'A consumer unit with a row of breakers, a cable from one breaker to a wall socket, and appliances plugged into it, with the current in the breaker against its rating and the cable\'s',
				params: { on: 1 },
				setup( f ) {

					f.state.warmth = 0;
					f.state.tripped = false;
					f.state.clock = 0;
					f.state.trippedAt = 0;
					f.state.handle = 0;
					f.state.phase = 0;
					f.state.glow = new Float64Array( APPLIANCES.length );

				},
				onParam( f ) {

					// switching appliances on or off puts the breaker back on, with its strip as warm as it was
					f.state.tripped = false;
					f.state.clock = 0;

				},
				step( f, h ) {

					const s = f.state;
					for ( let i = 0; i < loads.length; i ++ ) c.setSwitch( loads[ i ].toggle, i < f.params.on );
					c.setSwitch( breaker, ! s.tripped );
					c.step( h );
					const I = Math.abs( c.current[ breaker ] );
					s.warmth = warm( s.warmth, I, h * SPEED );
					if ( ! s.tripped ) s.clock += h * SPEED;
					if ( ! s.tripped && s.warmth >= 1 ) {

						s.tripped = true;
						s.trippedAt = s.clock;

					}

					s.handle += Math.sign( ( s.tripped ? 1 : 0 ) - s.handle ) * Math.min( Math.abs( ( s.tripped ? 1 : 0 ) - s.handle ), h / 0.08 );
					s.phase += I * h * 3;
					for ( let i = 0; i < loads.length; i ++ ) {

						const goal = Math.abs( c.current[ loads[ i ].load ] ) > 0.5 ? 1 : 0;
						s.glow[ i ] += ( goal - s.glow[ i ] ) * Math.min( 1, h / 0.6 );

					}

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, s = f.state, wide = W >= 560, m = 12, small = labelSize( 13 ), size = labelSize( 16 );
					const I = Math.abs( c.current[ breaker ] );

					// the consumer unit: a neutral bar, then a row of four breakers on their rail, ours the first
					const k = wide ? Math.min( H * 0.0034, W * 0.0024 ) : Math.min( H * 0.0029, W * 0.0029 );
					const title = small * 0.8, bx = m + 12 + 12 * k, by = m + title + 6, pitch = 18 * k;
					const boxW = bx - m + 4 * pitch + 10, boxH = title + 6 + 90 * k + small * ( wide ? 1.8 : 2.8 ) + 10 * k, boxBottom = m + boxH;
					ctx.beginPath();
					ctx.roundRect( m, m, boxW, boxH, 6 );
					ctx.fillStyle = '#F0F0ED';
					ctx.fill();
					ctx.lineWidth = 1.2;
					ctx.strokeStyle = '#B4B4AF';
					ctx.stroke();
					if ( wide ) write( ctx, 'consumer unit', m + boxW - 8, boxBottom - small * 0.9, P.text, small, 'right' );
					else {

						write( ctx, 'consumer', m + boxW - 6, boxBottom - small * 1.9, P.text, small, 'right' );
						write( ctx, 'unit', m + boxW - 6, boxBottom - small * 0.8, P.text, small, 'right' );

					}

					ctx.fillStyle = '#C3C7CA';
					ctx.fillRect( bx - 4, by + 27.5 * k, 4 * pitch + 6, 35 * k );
					for ( let i = 0; i < 4; i ++ ) breakerFront( ctx, bx + i * pitch, by, k, i === 0 ? s.handle : 0, i === 0 );
					const xl = bx + 8.75 * k, xn = m + 6 + 6 * k, nb = by + 70 * k;
					// the supply comes in at the top to the pin busbar across the upper terminals, and to the neutral bar
					line( ctx, xl, by + 9 * k, bx + 3 * pitch + 8.75 * k, by + 9 * k, COPPER, Math.max( 2.5, 1.5 * k ) );
					circuit.wire( ctx, feed( xl - 4 * k, m, xl - 4 * k, by + 9 * k, xl, by + 9 * k ), LINE_CORE, 2.2 );
					circuit.wire( ctx, feed( xn, m, xn, by + 20 * k, xn, by + 20 * k ), NEUTRAL_CORE, 2.2 );
					// the neutral bar
					ctx.beginPath();
					ctx.roundRect( xn - 4 * k, by + 20 * k, 8 * k, 50 * k, 2 );
					ctx.fillStyle = '#9FB1C8';
					ctx.fill();
					for ( let i = 0; i < 4; i ++ ) screw( ctx, xn, by + ( 27 + 12 * i ) * k, 2.4 * k );

					// the cable: line from the breaker's lower terminal, neutral from the bar, one sheath to the socket
					const cableY = wide ? Math.max( boxBottom + 24, H * 0.52 ) : H * 0.5, sheathX = xl - 2.6, plateW = wide ? Math.min( 170, W * 0.24 ) : W * 0.42;
					const sx = wide ? W * 0.62 : W * 0.6, plateL = sx - plateW / 2, r = plateW / 7.4;
					const rowY = boxBottom - 10 * k - 4;
					ctx.lineCap = 'round';
					ctx.lineJoin = 'round';
					ctx.beginPath();
					ctx.moveTo( sheathX, boxBottom - 2 );
					ctx.lineTo( sheathX, cableY );
					ctx.lineTo( plateL + 4, cableY );
					ctx.lineWidth = 13;
					ctx.strokeStyle = '#A8A8A3';
					ctx.stroke();
					ctx.lineWidth = 11;
					ctx.strokeStyle = SHEATH;
					ctx.stroke();
					lineFlat[ 0 ] = xl;
					lineFlat[ 1 ] = by + 84 * k;
					lineFlat[ 2 ] = xl;
					lineFlat[ 3 ] = cableY - 2.6;
					lineFlat[ 4 ] = plateL + r;
					lineFlat[ 5 ] = cableY - 2.6;
					backFlat[ 0 ] = plateL + r;
					backFlat[ 1 ] = cableY + 2.6;
					backFlat[ 2 ] = xl - 5.2;
					backFlat[ 3 ] = cableY + 2.6;
					backFlat[ 4 ] = xl - 5.2;
					backFlat[ 5 ] = rowY;
					backFlat[ 6 ] = xn;
					backFlat[ 7 ] = rowY;
					backFlat[ 8 ] = xn;
					backFlat[ 9 ] = nb;
					circuit.wire( ctx, lineFlat.subarray( 0, 6 ), LINE_CORE, 2.2 );
					circuit.wire( ctx, backFlat.subarray( 0, 10 ), NEUTRAL_CORE, 2.2 );
					const alive = smoothstep( 0.05, 0.5, I );
					circuit.charge( ctx, lineFlat.subarray( 0, 6 ), s.phase, P.c3, { gap: 15, radius: 2.3, alpha: alive } );
					circuit.charge( ctx, backFlat.subarray( 0, 10 ), s.phase, P.c3, { gap: 15, radius: 2.3, alpha: alive } );
					write( ctx, 'line', ( xl + plateL ) / 2, cableY - 13, LINE_CORE, small );
					write( ctx, 'neutral', ( xl + plateL ) / 2, cableY + 14, NEUTRAL_CORE, small );

					// the wall plate with three outlets, and the appliances on the floor below, each on its own cord
					ctx.beginPath();
					ctx.roundRect( plateL, cableY - r * 1.5, plateW, r * 3, r * 0.5 );
					ctx.fillStyle = '#FBFBFA';
					ctx.fill();
					ctx.lineWidth = 1.2;
					ctx.strokeStyle = '#A6A6A1';
					ctx.stroke();
					const floor = H - small * 2.9 - 4, slot = wide ? ( W - m - ( boxW + m + 30 ) ) / 3 : ( W - 40 - m ) / 3;
					const left = wide ? boxW + m + 30 : 40, aw = Math.min( slot * 0.7, wide ? W * 0.13 : W * 0.24 ), ah = Math.min( floor - cableY - r * 3.2, aw * 1.15 );
					line( ctx, 0, floor, W, floor, withAlpha( P.ink, 0.25 ), 1 );
					for ( let i = 0; i < APPLIANCES.length; i ++ ) {

						const a = APPLIANCES[ i ], ox = plateL + plateW * ( i + 0.5 ) / 3, ax = left + slot * ( i + 0.5 ), at = floor - ah;
						outlet( ctx, ox, cableY, r );
						const n = bezier( cords[ i ], ox, cableY + r * 0.95, ox, cableY + r * 3, ax + aw * 0.42, at - r * 2, ax + aw * 0.42, floor - ah * ( a.kind === 0 ? 0.55 : 0.2 ), 12 );
						circuit.wire( ctx, cords[ i ].subarray( 0, n ), '#55585B', 2 );
						const Ii = Math.abs( c.current[ loads[ i ].load ] );
						circuit.charge( ctx, cords[ i ].subarray( 0, n ), s.phase * Ii / Math.max( I, 1e-3 ), P.c3, { gap: 13, radius: 2, alpha: smoothstep( 0.05, 0.5, Ii ) } );
						if ( a.kind === 0 ) heater( ctx, ax, floor, aw, ah, s.glow[ i ], f.time );
						else kettle( ctx, ax, floor, aw * 0.9, ah, s.glow[ i ], f.time );
						const on = i < f.params.on;
						write( ctx, titles[ i ], ax, floor + small * 1.05, on ? P.text : P.muted, small );
						write( ctx, on ? each( Ii ) : 'off', ax, floor + small * 2.2, on ? P.c3 : P.muted, small );

					}

					// the current in the breaker against the breaker's rating and the cable's
					const rx = boxW + m + ( wide ? 30 : 14 ), rw = W - m - rx - 16, ry = m + size * 0.8;
					write( ctx, 'current in the breaker', rx, ry, P.text, small, 'left' );
					const tw = tabletAt( ctx, amps( I ), rx, ry + size * 1.75, P.c3 );
					const dropText = drop( c.voltage[ socket ] - c.voltage[ back ], ( c.voltage[ out ] - c.voltage[ socket ] ) + c.voltage[ back ] );
					if ( wide ) write( ctx, dropText, rx + tw + 10, ry + size * 1.75, P.muted, small, 'left' );
					else write( ctx, dropText, rx, ry + size * 3.1, P.muted, labelSize( 12 ), 'left' );
					const barY = ry + size * ( wide ? 4.1 : 5.8 ), full = 32;
					ctx.fillStyle = withAlpha( P.ink, 0.08 );
					ctx.fillRect( rx, barY - 5, rw, 10 );
					ctx.fillStyle = P.c3;
					ctx.fillRect( rx, barY - 5, rw * Math.min( 1, I / full ), 10 );
					for ( let i = 0; i < ticks.length; i ++ ) {

						const x = rx + rw * ticks[ i ] / full;
						line( ctx, x, barY + 5, x, barY + 9, withAlpha( P.ink, 0.5 ), 1 );
						write( ctx, tickText[ i ], x, barY + 9 + small * 0.7, P.muted, labelSize( 12 ), 'center' );

					}

					const x16 = rx + rw * RATED / full, xz = rx + rw * CABLE_RATING / full;
					line( ctx, x16, barY - 12, x16, barY + 5, P.c1, 2 );
					line( ctx, xz, barY - 12, xz, barY + 5, P.c5, 2 );
					inside( ctx, 'breaker 16 A', x16 - 3, barY - 12 - small * 0.7, P.c1, small, 'right', rx, W - m );
					inside( ctx, 'cable 19.5 A', xz + 3, barY - 12 - small * 0.7, P.c5, small, 'left', rx, W - m );
					const stateY = barY + small * 3;
					if ( s.tripped ) write( ctx, after( s.trippedAt ), rx, stateY, P.c1, small, 'left' );
					else if ( I > RATED * HOLD ) write( ctx, countdown( warmTrip( I / RATED, s.warmth ) ), rx, stateY, P.c1, small, 'left' );
					else write( ctx, I > RATED ? 'over the rating, but not enough ever to trip' : 'within the rating, the breaker holds', rx, stateY, P.text, small, 'left' );
					write( ctx, 'time runs four times faster', rx, stateY + small * 1.3, P.muted, labelSize( 12 ), 'left' );

				}
			} );
			fig.segmented( segEl, 'on', [ 'None', 'Heater', '+ Kettle', '+ Heater' ], { label: 'Appliances switched on' } );
			return fig;

		}
	},
	{
		id: 'over-heat',
		title: 'Heat in the cable',
		text: 'Every metre of the two conductors that carry the <span class="naz-c3">current</span> turns some of it into heat, I²R, which grows with the square of the current, and the cable warms until it loses to the room as much heat as it makes, so that in a thermal model built from the cable’s rating of 19.5 A for 70 °C in a 30 °C room, with a heat capacity that assumes the PVC holds as much heat as the copper, the conductors settle at about 81 °C for a kettle and a heater together, above what the PVC may reach, unless the <span class="naz-c1">breaker</span> trips first, and the <span class="naz-c5">temperature</span> is plotted here with time running ten times faster than life.',
		controls: [ 'slider', 'segmented' ],
		build( container, sliderEl, segEl ) {

			const P = palette(), SPEED = 10, WINDOW = 600, MAX_AMPS = 3 * RATED, TOP = 200;
			const trace = new Trace( 1300 ), box = { x: 0, y: 0, w: 0, h: 0 }, vy = ( v ) => box.y + box.h - box.h * ( v - 20 ) / ( TOP - 20 );
			const amps = reading( '{0} A', 1 ), heat = reading( '{0} W in every metre', 1 ), temp = reading( '{0} °C now', 0 ), goal = reading( 'heading for {0} °C', 0 );
			const countdown = remembered( ( s ) => `breaker trips in ${ spoken( s ) }` ), minutes = [];
			for ( let i = 0; i <= 200; i ++ ) minutes.push( `${ i }` );
			const yTicks = [ 30, 70, 100, 150, 200 ], yText = yTicks.map( ( v ) => `${ v }` );

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.9 : 1.6,
				animated: true,
				resettable: true,
				fixedStep: 1 / 120,
				label: 'A cut through a three-core cable whose two loaded conductors warm with the current, beside a plot of their temperature over time against the 70 degree limit of the insulation',
				params: { amps: 21.7, guard: 0 },
				setup( f ) {

					f.state.T = ROOM;
					f.state.t = 0;
					f.state.warmth = 0;
					f.state.tripped = false;
					f.state.trippedAt = - 1;
					f.state.sampled = - 1;

				},
				reset( f ) {

					f.options.setup( f );
					trace.clear();

				},
				onParam( f ) {

					f.state.tripped = false;

				},
				step( f, h ) {

					const s = f.state, dt = h * SPEED, I = s.tripped ? 0 : f.params.amps;
					s.T += ( cableHeat( I, s.T ) - ( s.T - ROOM ) / CABLE_RTH ) / CABLE_HEAT * dt;
					s.warmth = warm( s.warmth, I, dt );
					s.t += dt;
					if ( f.params.guard === 0 && ! s.tripped && s.warmth >= 1 ) {

						s.tripped = true;
						s.trippedAt = s.t;

					}

					if ( s.t - s.sampled >= 0.5 ) {

						trace.push( s.t, s.T );
						s.sampled = s.t;

					}

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, s = f.state, wide = W >= 560, m = 12, small = labelSize( 13 ), size = labelSize( 16 );
					const I = s.tripped ? 0 : f.params.amps, hot = clamp( ( s.T - ROOM ) / ( PVC_LIMIT - ROOM ), 0, 1.6 );

					// the cut through the cable: line, neutral and earth in a round sheath, the two loaded ones warming
					const R = wide ? Math.min( H * 0.2, W * 0.12 ) : Math.min( W * 0.17, H * 0.15 ), cx = m + R * 1.4, cy = wide ? H * 0.56 : m + R * 1.4;
					if ( hot > 0.02 ) {

						// warmth spreading off the cable, in rings that fade outwards
						const before = ctx.globalAlpha;
						for ( let i = 6; i >= 1; i -- ) {

							ctx.globalAlpha = before * Math.min( 1, hot ) * 0.09;
							circle( ctx, cx, cy, R * ( 1 + i * 0.065 ), P.c5 );

						}

						ctx.globalAlpha = before;

					}

					circle( ctx, cx, cy, R, mix( SHEATH, '#F0C3B8', Math.min( 1, hot ) * 0.5 ), '#9C9C97', 1.2 );
					circle( ctx, cx, cy, R * 0.86, mix( '#DADAD5', '#E8B4A8', Math.min( 1, hot ) * 0.5 ), null );
					const rc = R * 0.37, d = rc * 1.12;
					for ( let i = 0; i < 3; i ++ ) {

						const a = - Math.PI / 2 + i * Math.PI * 2 / 3 + Math.PI / 3, x = cx + d * Math.cos( a ), y = cy + d * Math.sin( a );
						if ( i === 2 ) {

							// the earth: green and yellow, carrying nothing
							circle( ctx, x, y, rc, EARTH_GREEN );
							ctx.save();
							ctx.beginPath();
							ctx.arc( x, y, rc, 0, Math.PI * 2 );
							ctx.clip();
							ctx.fillStyle = EARTH_YELLOW;
							for ( let j = - 3; j <= 3; j += 2 ) {

								ctx.beginPath();
								ctx.moveTo( x + j * rc * 0.5 - rc, y - rc );
								ctx.lineTo( x + j * rc * 0.5 - rc * 0.5, y - rc );
								ctx.lineTo( x + j * rc * 0.5 + rc * 0.5, y + rc );
								ctx.lineTo( x + j * rc * 0.5, y + rc );
								ctx.fill();

							}

							ctx.restore();
							circle( ctx, x, y, rc, null, shade( EARTH_GREEN, 0.6 ), 1 );
							circle( ctx, x, y, rc * 0.54, COPPER, shade( COPPER, 0.6 ), 1 );

						} else {

							const core = i === 0 ? LINE_CORE : NEUTRAL_CORE;
							circle( ctx, x, y, rc, mix( core, P.c5, Math.min( 1, hot ) * 0.35 ), shade( core, 0.6 ), 1 );
							circle( ctx, x, y, rc * 0.54, mix( COPPER, '#FF8A3D', Math.min( 1, hot / 1.6 ) ), shade( COPPER, 0.6 ), 1 );
							if ( hot > 0.02 ) circle( ctx, x, y, rc * 0.54, null, faded( P.c5, Math.round( Math.min( 1, hot ) * 10 ) / 10 ), 2.5 );

						}

					}

					// the cores named, the earth below the others
					const ny = cy + R + small * 1.2;
					write( ctx, 'line, neutral, earth', cx, ny, P.text, small );
					write( ctx, 'a typical 3 × 1.5 mm² cable', cx, ny + small * 1.25, P.muted, labelSize( 12 ) );

					// the readings
					const rx = wide ? m + 4 : cx + R + 16, ry = wide ? m + size * 0.9 : m + size * 0.7;
					const tw = tabletAt( ctx, amps( I ), rx, ry + size * 0.3, P.c3 );
					write( ctx, heat( cableHeat( I, s.T ) ), rx + tw + 10, ry + size * 0.3, P.c5, small, 'left' );
					write( ctx, temp( s.T ), rx, ry + size * 1.75, P.c5, size, 'left' );
					const settle = cableSteady( I );
					if ( wide ) write( ctx, settle > TOP ? 'heading off the scale' : goal( settle ), rx + size * 5.6, ry + size * 1.75, P.muted, small, 'left' );
					const msgY = ry + size * ( wide ? 3.0 : 2.95 );
					if ( f.params.guard === 1 ) write( ctx, 'no breaker', rx, msgY, P.muted, small, 'left' );
					else if ( s.tripped ) write( ctx, 'breaker tripped, current off', rx, msgY, P.c1, small, 'left' );
					else if ( f.params.amps > RATED * HOLD ) write( ctx, countdown( warmTrip( f.params.amps / RATED, s.warmth ) ), rx, msgY, P.c1, small, 'left' );
					else write( ctx, 'breaker holds', rx, msgY, P.text, small, 'left' );
					if ( ! wide ) write( ctx, settle > TOP ? 'heading off the scale' : goal( settle ), rx, msgY + small * 1.3, P.muted, small, 'left' );

					// the plot of the temperature over the last ten minutes
					box.x = wide ? W * 0.4 : 56;
					box.y = wide ? m + size * 0.6 : ny + small * 2.4;
					box.w = W - box.x - 52;
					box.h = H - box.y - ( wide ? small * 2.6 + 6 : 54 );
					const t1 = Math.max( WINDOW, s.t ), t0 = t1 - WINDOW;
					ctx.fillStyle = faded( P.c5, 0.06 );
					ctx.fillRect( box.x, box.y, box.w, vy( PVC_LIMIT ) - box.y );
					for ( let i = 0; i < yTicks.length; i ++ ) {

						const y = vy( yTicks[ i ] );
						line( ctx, box.x, y, box.x + box.w, y, faded( P.ink, 0.1 ), 1 );
						write( ctx, yText[ i ], box.x - 5, y, P.muted, labelSize( 12 ), 'right' );

					}

					write( ctx, '°C', box.x + 4, box.y + small * 0.7, P.muted, labelSize( 12 ), 'left' );
					line( ctx, box.x, vy( PVC_LIMIT ), box.x + box.w, vy( PVC_LIMIT ), P.c5, 1.5, [ 6, 4 ] );
					write( ctx, 'the most the PVC may reach, 70 °C', box.x + box.w - 4, vy( PVC_LIMIT ) - small * 0.75, P.c5, small, 'right' );
					write( ctx, 'room, 30 °C', box.x + box.w - 4, vy( ROOM ) + ( wide ? small * 0.75 : - small * 0.75 ), P.muted, labelSize( 12 ), 'right' );
					line( ctx, box.x, box.y + box.h, box.x + box.w, box.y + box.h, faded( P.ink, 0.4 ), 1 );
					for ( let min = Math.ceil( t0 / 60 ); min <= t1 / 60; min ++ ) {

						if ( min % 2 !== 0 ) continue;
						const x = box.x + box.w * ( min * 60 - t0 ) / WINDOW;
						line( ctx, x, box.y + box.h, x, box.y + box.h + 4, faded( P.ink, 0.5 ), 1 );
						write( ctx, minutes[ Math.min( min, 200 ) ], x, box.y + box.h + small * 1.0, P.muted, labelSize( 12 ) );

					}

					write( ctx, 'minutes', box.x + box.w, box.y + box.h + small * 2.1, P.muted, labelSize( 12 ), 'right' );
					if ( s.trippedAt >= t0 ) {

						const x = box.x + box.w * ( s.trippedAt - t0 ) / WINDOW;
						line( ctx, x, box.y, x, box.y + box.h, P.c1, 1.5, [ 3, 3 ] );
						inside( ctx, 'breaker trips', x + 4, box.y + small * 0.7, P.c1, small, 'left', box.x, box.x + box.w );

					}

					trace.draw( ctx, box, t0, t1, 20, TOP, P.c5, 2.5 );
					const nowX = box.x + box.w * ( s.t - t0 ) / WINDOW;
					if ( s.T <= TOP ) circle( ctx, nowX, vy( s.T ), 3.5, P.c5 );
					else write( ctx, 'over 200 °C', nowX - 4, box.y + small * 1.9, P.c5, small, 'right' );

				}
			} );
			fig.slider( sliderEl, 'amps', {
				label: 'Current in the cable',
				map: ( t ) => t * MAX_AMPS,
				unmap: ( a ) => a / MAX_AMPS,
				format: ( t ) => `${ ( t * MAX_AMPS ).toFixed( 1 ) } amperes`,
				color: P.c3
			} );
			fig.segmented( segEl, 'guard', [ 'With the breaker', 'Without it' ], { label: 'Whether the breaker guards the cable' } );
			return fig;

		}
	},
	{
		id: 'over-bimetal',
		title: 'The strip that bends',
		text: 'The slow trip is a strip of two metals rolled together, a nickel-manganese steel that <span class="naz-c1">expands more</span> as it warms and a 36 % nickel iron that <span class="naz-c2">expands very little</span>, so that when the <span class="naz-c3">current</span> through the strip heats it the strip must bend towards the iron, until its tip pushes the latch and the breaker opens, worked out here for a stand-in strip of that alloy, since the maker does not say what its own is, of an assumed 30 by 5 by 0.8 mm that is assumed to reach the latch once it has warmed by 60 K, with one time constant of 57 s fitted to the maker’s curve, the bend drawn five times larger than it is and time running three times faster.',
		controls: [ 'slider', 'segmented' ],
		build( container, sliderEl, segEl ) {

			const P = palette(), SPEED = 3, WINDOW = 240, EXAG = 5, MAX = 4 * RATED, N = 40;
			const trace = new Trace( 1200 ), box = { x: 0, y: 0, w: 0, h: 0 }, bend = { x: 0, y: 0, length: 1, kappa: 0 };
			const vMax = 1.3, vy = ( v ) => box.y + box.h - box.h * v / vMax;
			const pts = new Float32Array( ( N + 1 ) * 2 ), flow = new Float32Array( ( N + 1 ) * 2 + 8 );
			const amps = reading( '{0} A, {1} × the rating', 1, 2 ), strip = reading( 'strip at {0} °C', 0 ), tip = reading( 'tip moved {0} mm', 2 );
			const clock = remembered( ( s ) => `${ Math.round( s ) } s at this current` );
			const countdown = remembered( ( s ) => `reaches the latch in ${ spoken( s ) }` ), after = remembered( ( s ) => `pushed the latch after ${ spoken( s ) }` );
			const tTicks = [ 0, 60, 120, 180, 240 ], vTicks = [ 0, 0.5, 1 ], vText = vTicks.map( ( v ) => v.toFixed( 1 ) );
			const secText = [];
			for ( let i = 0; i <= 100; i ++ ) secText.push( `${ i * 60 }` );

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.7 : 1.6,
				animated: true,
				resettable: true,
				fixedStep: 1 / 120,
				label: 'A bimetal strip clamped at its foot, bending as the current through it heats it until its tip pushes a latch, beside a plot of how far its tip has moved over time',
				params: { amps: 2.55 * RATED, bonded: 0 },
				setup( f ) {

					f.state.rise = 0;
					f.state.t = 0;
					f.state.tripped = false;
					f.state.trippedAt = 0;
					f.state.latch = 0;
					f.state.phase = 0;
					f.state.apart = 0;
					f.state.sampled = - 1;

				},
				reset( f ) {

					f.options.setup( f );
					trace.clear();

				},
				onParam( f, key ) {

					if ( key !== 'amps' ) return;
					f.state.tripped = false;
					f.state.t = 0;
					f.state.sampled = - 1;
					trace.clear();

				},
				step( f, h ) {

					const s = f.state, dt = h * SPEED, I = s.tripped ? 0 : f.params.amps;
					const goal = RATED_WARMING * ( I / RATED ) * ( I / RATED );
					s.rise = goal + ( s.rise - goal ) * Math.exp( - dt / TAU );
					s.t += dt;
					if ( ! s.tripped && s.rise >= TRIP_WARMING ) {

						s.tripped = true;
						s.trippedAt = s.t;

					}

					s.latch += Math.sign( ( s.tripped ? 1 : 0 ) - s.latch ) * Math.min( Math.abs( ( s.tripped ? 1 : 0 ) - s.latch ), h / ( s.tripped ? 0.12 : 0.5 ) );
					s.apart += Math.sign( f.params.bonded - s.apart ) * Math.min( Math.abs( f.params.bonded - s.apart ), h / 0.6 );
					s.phase += I * h * 1.2;
					if ( s.t - s.sampled >= 0.25 ) {

						trace.push( s.t, s.rise * TIP_PER_KELVIN );
						s.sampled = s.t;

					}

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, s = f.state, wide = W >= 560, m = 12, small = labelSize( 13 ), size = labelSize( 16 );
					const I = s.tripped ? 0 : f.params.amps, apart = smoothstep( 0, 1, s.apart ), deflection = s.rise * TIP_PER_KELVIN;

					// the strip, standing in its clamp, seen along its width with the width receding a little
					const k = wide ? H * 0.0165 : Math.min( H * 0.0105, W * 0.016 ), L = STRIP.length * k, half = Math.max( 2, STRIP.thickness * k * 0.5 );
					const baseX = wide ? W * 0.21 : W * 0.36, baseY = wide ? H * 0.78 : H * 0.44;
					const grow = apart * Math.min( 1, s.rise / TRIP_WARMING ) * L * 0.2, gap = apart * half * 3;
					bend.kappa = ( 1 - apart ) * EXAG * 2 * deflection / ( STRIP.length * STRIP.length ) / k; // per pixel
					bend.x = baseX;
					bend.y = baseY;
					bend.length = L;
					const kappa = bend.kappa;

					// the broad face of the strip behind its edge, then the two layers
					const warmTint = Math.min( 1, s.rise / 110 ) * 0.45;
					layer( ctx, bend, - half - gap / 2, - gap / 2, grow, mix( ACTIVE, P.c1, 0.35 + warmTint ) );
					layer( ctx, bend, gap / 2, half + gap / 2, 0, mix( PASSIVE, P.c2, 0.35 + warmTint * 0.5 ) );

					// the centre line, for the current along it and the tip
					for ( let i = 0; i <= N; i ++ ) {

						const sl = L * i / N, th = kappa * sl;
						pts[ 2 * i ] = baseX + ( Math.abs( kappa ) < 1e-9 ? 0 : ( 1 - Math.cos( th ) ) / kappa );
						pts[ 2 * i + 1 ] = baseY - ( Math.abs( kappa ) < 1e-9 ? sl : Math.sin( th ) / kappa );

					}

					const tipX = pts[ 2 * N ] + half * Math.cos( kappa * L ), tipY = pts[ 2 * N + 1 ];

					// the clamp at the foot, which also carries the current on to the terminal
					ctx.beginPath();
					ctx.roundRect( baseX - half * 4.2, baseY - 1, half * 8.4, k * 4.5, 2 );
					ctx.fillStyle = '#A9AEB2';
					ctx.fill();
					ctx.strokeStyle = '#6F7377';
					ctx.lineWidth = 1;
					ctx.stroke();
					ctx.save();
					ctx.beginPath();
					ctx.rect( baseX - half * 4.2, baseY - 1, half * 8.4, k * 4.5 );
					ctx.clip();
					for ( let i = - 6; i < 12; i ++ ) line( ctx, baseX - half * 4.2 + i * 6, baseY + k * 4.5, baseX - half * 4.2 + i * 6 + k * 4.5, baseY - 1, faded( '#6F7377', 0.5 ), 1 );
					ctx.restore();

					// the latch, a sketch: a lever hanging from a pivot, whose foot the tip reaches once it has moved far enough
					const restX = baseX + half + EXAG * TRIP_TIP * k + 1.5, armL = k * 7, pivotX = restX, pivotY = baseY - L - armL;
					const push = Math.asin( Math.min( 0.2, Math.max( 0, tipX - restX ) / armL ) ) + s.latch * 0.5;
					const footX = pivotX + Math.sin( push ) * armL, footY = pivotY + Math.cos( push ) * armL;
					const catchX = pivotX + Math.cos( push ) * k * 6, catchY = pivotY - Math.sin( push ) * k * 6;
					line( ctx, pivotX, pivotY, footX, footY, '#6C7074', Math.max( 3, k * 0.8 ) );
					line( ctx, pivotX, pivotY, catchX, catchY, '#6C7074', Math.max( 3, k * 0.8 ) );
					circle( ctx, pivotX, pivotY, Math.max( 3, k * 0.6 ), '#E2E2DE', '#55585B', 1.5 );
					inside( ctx, s.tripped ? 'latch pushed, contacts open' : 'latch, sketched', pivotX + k * 1.5, pivotY - k * 2, s.tripped ? P.c1 : P.muted, small, 'left', m, wide ? W * 0.44 : W - m );

					// the current: in at the foot from the terminal, up the strip, out at the tip along a braid to the contacts
					let n = 0;
					flow[ n ++ ] = baseX + half * 4.6;
					flow[ n ++ ] = baseY + k * 2.2;
					flow[ n ++ ] = baseX;
					flow[ n ++ ] = baseY + k * 2.2;
					for ( let i = 0; i <= N; i ++ ) {

						flow[ n ++ ] = pts[ 2 * i ];
						flow[ n ++ ] = pts[ 2 * i + 1 ];

					}

					flow[ n ++ ] = pts[ 2 * N ] - k * 2;
					flow[ n ++ ] = tipY - k * 2.5;
					flow[ n ++ ] = pts[ 2 * N ] - k * 8;
					flow[ n ++ ] = tipY - k * 2.5;
					circuit.wire( ctx, flow.subarray( n - 6, n ), COPPER, Math.max( 3, k * 0.7 ) );
					circuit.wire( ctx, flow.subarray( n - 6, n ), faded( '#FFFFFF', 0.5 ), 1 );
					circuit.charge( ctx, flow.subarray( 0, n ), s.phase, P.c3, { gap: 12, radius: 2.2, alpha: smoothstep( 0.05, 0.5, I ) * ( 1 - apart ) } );
					inside( ctx, 'braid to the contacts', pts[ 2 * N ] - k * 8.5, tipY - k * 2.5, P.muted, labelSize( 12 ), 'right', m, W - m );
					inside( ctx, 'to the terminal', baseX + half * 4.6, baseY + k * 4.5 + small * 0.9, P.muted, labelSize( 12 ), 'center', m, W - m );

					// the two metals named
					const nameY = baseY - L * 0.45;
					inside( ctx, 'nickel-manganese steel', baseX - half * 2 - 6 - gap / 2, nameY, P.c1, small, 'right', m, W - m );
					inside( ctx, 'expands more', baseX - half * 2 - 6 - gap / 2, nameY + small * 1.2, P.c1, labelSize( 12 ), 'right', m, W - m );
					const ironX = baseX + half * 2 + 6 + gap / 2 + deflection * EXAG * k * 0.3;
					inside( ctx, '36 % nickel iron', ironX, nameY + L * 0.22, P.c2, small, 'left', m, wide ? W * 0.44 : W - m );
					inside( ctx, 'expands little', ironX, nameY + L * 0.22 + small * 1.2, P.c2, labelSize( 12 ), 'left', m, wide ? W * 0.44 : W - m );
					const note = apart > 0.5 ? 'apart, each simply grows, the difference drawn far larger' : 'bonded, the bend drawn 5 times larger';
					if ( wide ) write( ctx, note, m, m + small * 0.6, P.muted, labelSize( 12 ), 'left' );
					else write( ctx, note, W / 2, baseY + k * 4.5 + small * 2.2, P.muted, labelSize( 12 ) );

					// the readings and the plot of the tip's travel
					const rx = wide ? W * 0.5 : m, ry = wide ? m + size * 0.8 : baseY + k * 4.5 + small * 4;
					const tw = tabletAt( ctx, amps( I, I / RATED ), rx, ry + size * 0.2, P.c3 );
					write( ctx, strip( ROOM + s.rise ), rx + tw + 10, ry + size * 0.2, P.c1, small, 'left' );
					write( ctx, tip( deflection ), rx, ry + size * 1.5, P.text, small, 'left' );
					write( ctx, clock( s.tripped ? s.trippedAt : s.t ), rx + size * 7.5, ry + size * 1.5, P.muted, small, 'left' );
					const msgY = ry + size * 2.7;
					if ( s.tripped ) write( ctx, after( s.trippedAt ), rx, msgY, P.c1, small, 'left' );
					else if ( f.params.amps > RATED * HOLD ) write( ctx, countdown( warmTrip( f.params.amps / RATED, s.rise / TRIP_WARMING ) ), rx, msgY, P.c1, small, 'left' );
					else write( ctx, 'it never bends far enough to trip', rx, msgY, P.text, small, 'left' );
					box.x = wide ? rx + labelSize( 12 ) * 2.4 : 56;
					box.y = msgY + small * 2;
					box.w = W - box.x - 52;
					box.h = H - box.y - ( wide ? small * 2.8 : 54 );
					const t1 = Math.max( WINDOW, s.t ), t0 = t1 - WINDOW;
					for ( let i = 0; i < vTicks.length; i ++ ) {

						line( ctx, box.x, vy( vTicks[ i ] ), box.x + box.w, vy( vTicks[ i ] ), faded( P.ink, 0.1 ), 1 );
						write( ctx, vText[ i ], box.x - 5, vy( vTicks[ i ] ), P.muted, labelSize( 12 ), 'right' );

					}

					write( ctx, 'mm', box.x - 5, box.y - small * 0.6, P.muted, labelSize( 12 ), 'right' );
					line( ctx, box.x, vy( TRIP_TIP ), box.x + box.w, vy( TRIP_TIP ), P.c1, 1.5, [ 6, 4 ] );
					write( ctx, 'the latch', box.x + box.w - 4, vy( TRIP_TIP ) - small * 0.75, P.c1, small, 'right' );
					line( ctx, box.x, box.y + box.h, box.x + box.w, box.y + box.h, faded( P.ink, 0.4 ), 1 );
					for ( let i = 0; i < tTicks.length; i ++ ) {

						const sec = Math.ceil( t0 / 60 ) * 60 + tTicks[ i ];
						if ( sec > t1 + 1e-6 ) continue;
						const x = box.x + box.w * ( sec - t0 ) / WINDOW;
						line( ctx, x, box.y + box.h, x, box.y + box.h + 4, faded( P.ink, 0.5 ), 1 );
						write( ctx, secText[ Math.min( 100, sec / 60 ) ], x, box.y + box.h + small, P.muted, labelSize( 12 ) );

					}

					write( ctx, 'seconds', box.x + box.w, box.y + box.h + small * 2.1, P.muted, labelSize( 12 ), 'right' );
					trace.draw( ctx, box, t0, t1, 0, vMax, P.c1, 2.5 );
					circle( ctx, box.x + box.w * ( s.t - t0 ) / WINDOW, vy( Math.min( vMax, deflection ) ), 3.5, P.c1 );

				}
			} );
			fig.slider( sliderEl, 'amps', {
				label: 'Current through the strip',
				map: ( t ) => t * MAX,
				unmap: ( a ) => a / MAX,
				format: ( t ) => `${ ( t * MAX ).toFixed( 1 ) } amperes`,
				color: P.c3
			} );
			fig.segmented( segEl, 'bonded', [ 'Bonded', 'Apart' ], { label: 'The two metals bonded or apart' } );
			return fig;

		}
	},
	{
		id: 'over-curve',
		title: 'How fast it trips',
		text: 'The maker draws how long a breaker may take to trip at each <span class="naz-c3">current</span> as a band between the quickest and the slowest breaker of the kind, on scales that grow ten times at every step because the times run from an hour to a hundredth of a second, and the dark line is this article’s model, one bimetal time constant fitted to the B band and a coil assumed to snap the breaker open midway between the two currents the standard sets for <span class="naz-c1">B</span>, <span class="naz-c2">C</span> or <span class="naz-c4">D</span>, which stays inside the maker’s band at every current the band was read at.',
		controls: [ 'slider', 'segmented' ],
		build( container, sliderEl, segEl ) {

			const P = palette(), X0 = 1, X1 = 30, Y0 = 0.006, Y1 = 7200, HOUR = 3600, colors = [ P.c1, P.c2, P.c4 ], names = [ 'B', 'C', 'D' ];
			const xTicks = [ 1, 2, 3, 5, 10, 20, 30 ], xText = xTicks.map( ( v ) => `${ v }` ), minor = [ 1.5, 4, 6, 7, 8, 9, 15, 25 ];
			const yTicks = [ 0.01, 0.1, 1, 10, 60, 600, 3600 ], yText = [ '0.01 s', '0.1 s', '1 s', '10 s', '1 min', '10 min', '1 h' ];
			const tests = [ 1.13, 1.45, 2.55 ], testText = [ '1.13', '1.45', '2.55' ];
			const amps = reading( '{0} × 16 A = {1} A', 2, 1 ), model = remembered( ( v ) => v === Infinity ? 'model: never trips' : `model: trips in ${ spoken( v ) }`, 1e-4 );
			const band = remembered( ( key ) => {

				const kind = Math.round( key % 10 ), low = _band.low, high = _band.high;
				if ( Number.isNaN( low ) ) return 'below the band: never trips';
				const lowText = low === 0 ? 'under 10 ms' : spoken( low ), highText = high === Infinity ? 'over an hour' : spoken( high );
				return `${ names[ kind ] } band: ${ lowText } to ${ highText }`;

			}, 1 );
			const box = { x: 0, y: 0, w: 0, h: 0 }, NAMED = [ 4.1, 7.4, 14.5 ];
			const X = ( v ) => logScale( v, X0, X1, box.x, box.x + box.w ), Y = ( v ) => logScale( Math.max( Y0, Math.min( Y1, v ) ), Y0, Y1, box.y + box.h, box.y );

			const fig = new Figure( container, {
				aspect: shape( 1.45 ),
				label: 'The time to trip against the current as a multiple of the rating, on log scales, with the maker\'s B, C and D bands and the model\'s curve, and a marker at the chosen current',
				params: { multiple: 2.55, kind: 0 },
				draw( f, ctx ) {

					const W = f.width, H = f.height, m = 12, small = labelSize( 13 ), tiny = labelSize( 12 ), size = labelSize( 16 ), kind = f.params.kind, mult = f.params.multiple;
					box.x = m + tiny * 3.6;
					box.y = m + small * 2.2;
					box.w = W - box.x - m - 6;
					box.h = H - box.y - small * 3.2;

					// the grid
					for ( let i = 0; i < minor.length; i ++ ) line( ctx, X( minor[ i ] ), box.y, X( minor[ i ] ), box.y + box.h, faded( P.ink, 0.05 ), 1 );
					for ( let i = 0; i < xTicks.length; i ++ ) {

						const x = X( xTicks[ i ] );
						line( ctx, x, box.y, x, box.y + box.h, faded( P.ink, 0.12 ), 1 );
						write( ctx, xText[ i ], x, box.y + box.h + small * 0.9, P.muted, tiny );

					}

					write( ctx, 'current, times the rating', box.x + box.w, box.y + box.h + small * 2.1, P.muted, tiny, 'right' );
					for ( let i = 0; i < yTicks.length; i ++ ) {

						const y = Y( yTicks[ i ] );
						line( ctx, box.x, y, box.x + box.w, y, faded( P.ink, 0.12 ), 1 );
						write( ctx, yText[ i ], box.x - 5, y, P.muted, tiny, 'right' );

					}

					write( ctx, 'time to trip', box.x, box.y - small * 1.3, P.muted, tiny, 'left' );

					// the bands, the chosen one strong and the others faint; over an hour fades towards the top
					for ( let pass = 0; pass < 2; pass ++ ) for ( let j = 0; j < 3; j ++ ) {

						if ( ( j === kind ) !== ( pass === 1 ) ) continue;
						ctx.beginPath();
						for ( let i = 0; i < BANDS.length; i ++ ) {

							const v = BANDS[ i ][ 2 + 2 * j ], x = X( BANDS[ i ][ 0 ] ), y = v === Infinity ? box.y : Y( Math.max( FAST, v ) );
							if ( i === 0 ) ctx.moveTo( x, y );
							else ctx.lineTo( x, y );

						}

						// where the maker's band is below its curves' 10 ms floor it ends on that floor
						ctx.lineTo( X( X1 ), Y( FAST ) );
						for ( let i = BANDS.length - 1; i >= 0; i -- ) {

							const v = BANDS[ i ][ 1 + 2 * j ];
							ctx.lineTo( X( BANDS[ i ][ 0 ] ), Y( v === 0 ? FAST : v ) );

						}

						ctx.closePath();
						const strong = j === kind;
						ctx.save();
						ctx.clip();
						ctx.fillStyle = faded( colors[ j ], strong ? 0.32 : 0.1 );
						ctx.fillRect( box.x, Y( HOUR ), box.w, box.h );
						// over an hour the band only says "at least", so it fades out upwards
						const top = Y( HOUR ), steps = 10, before = ctx.globalAlpha;
						for ( let i = 0; i < steps; i ++ ) {

							ctx.globalAlpha = before * ( 1 - ( i + 0.5 ) / steps );
							ctx.fillRect( box.x, top - ( top - box.y ) * ( i + 1 ) / steps, box.w, ( top - box.y ) / steps + 0.5 );

						}

						ctx.globalAlpha = before;
						ctx.restore();
						ctx.lineWidth = strong ? 1.5 : 1;
						ctx.strokeStyle = faded( colors[ j ], strong ? 0.9 : 0.35 );
						ctx.stroke();

					}

					line( ctx, box.x, Y( HOUR ), box.x + box.w, Y( HOUR ), faded( P.ink, 0.25 ), 1, [ 2, 3 ] );
					write( ctx, 'over an hour', X( 1.5 ), Y( HOUR ) - ( Y( HOUR ) - box.y ) * 0.5, P.muted, tiny, 'left' );

					// the names of the bands at their foot
					for ( let j = 0; j < 3; j ++ ) write( ctx, names[ j ], X( NAMED[ j ] ), Y( 0.05 ), shade( colors[ j ], 0.8 ), size, 'center', j === kind ? 1 : 0.55 );

					// the model: the bimetal's curve down to the coil's current, then the coil's 10 ms
					ctx.beginPath();
					const mag = MAGNET[ kind ];
					let started = false;
					for ( let i = 0; i <= 120; i ++ ) {

						const v = HOLD * 1.0005 * Math.pow( mag / ( HOLD * 1.0005 ), i / 120 ), t = slowTrip( v );
						if ( t > Y1 ) continue;
						if ( ! started ) ctx.moveTo( X( v ), box.y ); // the curve rises without end towards 1.3 times the rating
						started = true;
						ctx.lineTo( X( v ), Y( t ) );

					}

					ctx.lineTo( X( mag ), Y( FAST ) );
					ctx.lineTo( X( X1 ), Y( FAST ) );
					ctx.lineWidth = 2.2;
					ctx.strokeStyle = P.ink;
					ctx.stroke();

					// the test currents of the standard
					for ( let i = 0; i < tests.length; i ++ ) {

						const x = X( tests[ i ] );
						line( ctx, x, box.y + box.h - 7, x, box.y + box.h, P.ink, 1.5 );
						write( ctx, testText[ i ], x, box.y + box.h - 12 - ( i === 1 ? tiny * 1.1 : 0 ), P.text, tiny );

					}

					// the marker at the chosen current, the band's span there and the model's time
					const x = X( mult ), t = mult >= mag ? FAST : slowTrip( mult );
					bandAt( mult, kind, _band );
					line( ctx, x, box.y, x, box.y + box.h, faded( P.c3, 0.7 ), 1.5 );
					if ( ! Number.isNaN( _band.low ) ) line( ctx, x, Y( Math.max( FAST, _band.low ) ), x, _band.high === Infinity ? box.y : Y( Math.max( FAST, _band.high ) ), P.c3, 5 );
					if ( t !== Infinity ) circle( ctx, x, Y( t ), 5, P.paper, P.ink, 2.2 );
					const rx = box.x + box.w - 6, ry = box.y + size * 0.4;
					write( ctx, amps( mult, mult * RATED ), rx, ry, P.c3, size, 'right' );
					write( ctx, model( t ), rx, ry + size * 1.3, P.ink, small, 'right' );
					write( ctx, band( Math.round( mult * 1000 ) * 10 + kind ), rx, ry + size * 2.4, colors[ kind ], small, 'right' );
					write( ctx, t === Infinity ? '' : mult >= mag ? 'the coil trips it' : 'the bimetal trips it', rx, ry + size * 3.5, P.muted, small, 'right' );

				}
			} );
			fig.slider( sliderEl, 'multiple', {
				label: 'Current as a multiple of the rating',
				map: ( t ) => Math.round( Math.pow( X1, t ) * 100 ) / 100,
				unmap: ( v ) => Math.log( v ) / Math.log( X1 ),
				format: ( t ) => `${ Math.pow( X1, t ).toFixed( 2 ) } times the rating`,
				color: P.c3
			} );
			fig.segmented( segEl, 'kind', [ 'B', 'C', 'D' ], { label: 'Tripping characteristic' } );
			return fig;

		}
	}
];
