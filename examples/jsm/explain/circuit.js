/**
 * Circuit diagrams drawn on a figure: wires with charge moving along them, transistors that open and close, logic gates,
 * resistors, coils and lights. Coordinates are CSS pixels on a context scaled by `Figure`, and nothing here creates
 * objects, so a figure can call all of it on every frame.
 *
 * @module explain/circuit
 */

import { circle, palette, shade } from './overlay.js';
import { faded, write } from './diagram.js';

const TAU = Math.PI * 2;

/**
 * A wire through some points.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {ArrayLike<number>} points - Flat list of x, y pairs.
 * @param {string} [color]
 * @param {number} [width=2.5]
 */
export function wire( ctx, points, color = palette().ink, width = 2.5 ) {

	ctx.beginPath();
	ctx.moveTo( points[ 0 ], points[ 1 ] );
	for ( let i = 2; i < points.length; i += 2 ) ctx.lineTo( points[ i ], points[ i + 1 ] );
	ctx.lineJoin = 'round';
	ctx.lineCap = 'round';
	ctx.lineWidth = width;
	ctx.strokeStyle = color;
	ctx.stroke();

}

/**
 * Charge moving along a wire, as evenly spaced dots.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {ArrayLike<number>} points - Flat list of x, y pairs, in the direction of the flow.
 * @param {number} phase - Distance the charge has moved, px; let it grow with time and current.
 * @param {string} color
 * @param {Object} [o]
 * @param {number} [o.gap=18] - Distance between dots, px.
 * @param {number} [o.radius=3]
 * @param {number} [o.alpha=1]
 */
export function charge( ctx, points, phase, color, { gap = 18, radius = 3, alpha = 1 } = {} ) {

	if ( alpha <= 0.01 ) return;
	const before = ctx.globalAlpha;
	ctx.globalAlpha = before * alpha;
	ctx.fillStyle = color;
	let next = ( ( phase % gap ) + gap ) % gap;
	for ( let i = 0; i + 3 < points.length; i += 2 ) {

		const x = points[ i ], y = points[ i + 1 ], dx = points[ i + 2 ] - x, dy = points[ i + 3 ] - y, l = Math.hypot( dx, dy );
		while ( next <= l ) {

			ctx.beginPath();
			ctx.arc( x + dx * next / l, y + dy * next / l, radius, 0, TAU );
			ctx.fill();
			next += gap;

		}

		next -= l;

	}

	ctx.globalAlpha = before;

}

/**
 * A transistor as the switch it is: a channel from top to bottom that fills as it opens, and the plate beside it that opens it. A
 * ring on the gate marks the kind that opens when its gate is low.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Middle of the channel.
 * @param {number} y
 * @param {number} size - Half the height, px.
 * @param {number} open - 0 to 1.
 * @param {Object} [o]
 * @param {boolean} [o.low=false] - It opens when its gate is low.
 * @param {string} [o.color]
 * @param {string} [o.gate] - Colour of the gate.
 * @param {number} [o.side=-1] - The gate is on the left, or on the right for 1.
 */
export function transistor( ctx, x, y, size, open, { low = false, color = palette().c3, gate = palette().ink, side = - 1 } = {} ) {

	const P = palette(), w = size * 0.34, h = size * 0.62, g = x + side * ( w + size * 0.2 );
	wire( ctx, _points( x, y - size, x, y - h ), P.ink );
	wire( ctx, _points( x, y + h, x, y + size ), P.ink );
	ctx.beginPath();
	ctx.roundRect( x - w / 2, y - h, w, 2 * h, w * 0.3 );
	ctx.fillStyle = P.paper;
	ctx.fill();
	ctx.fillStyle = faded( color, 0.16 );
	ctx.fill();
	// the channel closes in the middle first
	ctx.save();
	ctx.clip();
	ctx.fillStyle = color;
	const gap = h * 0.62 * ( 1 - open );
	ctx.globalAlpha *= 0.35 + 0.65 * open;
	ctx.fillRect( x - w / 2, y - h, w, h - gap );
	ctx.fillRect( x - w / 2, y + gap, w, h - gap );
	ctx.restore();
	ctx.beginPath();
	ctx.roundRect( x - w / 2, y - h, w, 2 * h, w * 0.3 );
	ctx.lineWidth = 1.5;
	ctx.strokeStyle = shade( color, 0.6 );
	ctx.stroke();
	wire( ctx, _points( g, y - h * 0.75, g, y + h * 0.75 ), gate, 4 );
	const r = low ? size * 0.11 : 0, from = g + side * ( 2 + 2 * r );
	if ( low ) circle( ctx, g + side * ( 2 + r ), y, r, P.paper, gate, 1.8 );
	wire( ctx, _points( from, y, x + side * size, y ), gate );

}

const _p = new Float64Array( 4 );

/** Two points as the flat list that `wire` takes. The same list is returned every time. */
function _points( a, b, c, d ) {

	_p[ 0 ] = a;
	_p[ 1 ] = b;
	_p[ 2 ] = c;
	_p[ 3 ] = d;
	return _p;

}

/**
 * A logic gate with its inputs on the left and its output on the right.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {'and'|'or'|'xor'|'not'|'nand'} kind
 * @param {number} x - Middle of the gate.
 * @param {number} y
 * @param {number} size - Its height, px.
 * @param {string} fill
 * @param {string} [line]
 */
export function gate( ctx, kind, x, y, size, fill, line = palette().ink ) {

	const h = size / 2, l = x - h, r = x + h;
	ctx.beginPath();
	if ( kind === 'and' || kind === 'nand' ) {

		ctx.moveTo( l, y - h );
		ctx.lineTo( x, y - h );
		ctx.arc( x, y, h, - Math.PI / 2, Math.PI / 2 );
		ctx.lineTo( l, y + h );
		ctx.closePath();

	} else if ( kind === 'not' ) {

		ctx.moveTo( l, y - h * 0.9 );
		ctx.lineTo( r - size * 0.1, y );
		ctx.lineTo( l, y + h * 0.9 );
		ctx.closePath();

	} else {

		ctx.moveTo( l, y - h );
		ctx.quadraticCurveTo( x + h * 0.35, y - h, r, y );
		ctx.quadraticCurveTo( x + h * 0.35, y + h, l, y + h );
		ctx.quadraticCurveTo( l + h * 0.55, y, l, y - h );
		ctx.closePath();

	}

	ctx.lineJoin = 'round';
	ctx.fillStyle = fill;
	ctx.fill();
	ctx.lineWidth = 1.6;
	ctx.strokeStyle = line;
	ctx.stroke();
	if ( kind === 'xor' ) {

		ctx.beginPath();
		ctx.moveTo( l - size * 0.16, y - h );
		ctx.quadraticCurveTo( l - size * 0.16 + h * 0.55, y, l - size * 0.16, y + h );
		ctx.stroke();

	}

	if ( kind === 'not' || kind === 'nand' ) circle( ctx, r + size * 0.04, y, size * 0.1, palette().paper, line, 1.6 );

}

/**
 * A resistor between two points.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} [size=9] - Half its width, px.
 * @param {string} [color]
 */
export function resistor( ctx, x0, y0, x1, y1, size = 9, color = palette().ink ) {

	const dx = x1 - x0, dy = y1 - y0, l = Math.hypot( dx, dy ), ux = dx / l, uy = dy / l, n = 6, body = Math.min( l * 0.7, size * 6 ), from = ( l - body ) / 2;
	ctx.beginPath();
	ctx.moveTo( x0, y0 );
	ctx.lineTo( x0 + ux * from, y0 + uy * from );
	for ( let i = 0; i < n; i ++ ) {

		const s = from + body * ( i + 0.5 ) / n, w = i % 2 === 0 ? size : - size;
		ctx.lineTo( x0 + ux * s - uy * w, y0 + uy * s + ux * w );

	}

	ctx.lineTo( x0 + ux * ( from + body ), y0 + uy * ( from + body ) );
	ctx.lineTo( x1, y1 );
	ctx.lineJoin = 'round';
	ctx.lineWidth = 2.5;
	ctx.strokeStyle = color;
	ctx.stroke();

}

/**
 * A coil between two points, drawn as a row of loops.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1 - On the same height as the first point.
 * @param {number} [loops=4]
 * @param {string} [color]
 */
export function inductance( ctx, x0, y0, x1, loops = 4, color = palette().ink ) {

	const body = ( x1 - x0 ) * 0.72, from = x0 + ( x1 - x0 - body ) / 2, r = body / loops / 2;
	ctx.beginPath();
	ctx.moveTo( x0, y0 );
	ctx.lineTo( from, y0 );
	for ( let i = 0; i < loops; i ++ ) ctx.arc( from + r * ( 2 * i + 1 ), y0, r, Math.PI, TAU );
	ctx.lineTo( x1, y0 );
	ctx.lineJoin = 'round';
	ctx.lineWidth = 2.8;
	ctx.strokeStyle = color;
	ctx.stroke();

}

/**
 * A capacitor hanging from a wire, with its lower plate towards ground.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y0
 * @param {number} y1
 * @param {number} [size=14] - Half the width of its plates, px.
 * @param {string} [color]
 */
export function capacitor( ctx, x, y0, y1, size = 14, color = palette().ink ) {

	const m = ( y0 + y1 ) / 2, g = 4.5;
	wire( ctx, _points( x, y0, x, m - g ), color );
	wire( ctx, _points( x - size, m - g, x + size, m - g ), color, 3 );
	wire( ctx, _points( x - size, m + g, x + size, m + g ), color, 3 );
	wire( ctx, _points( x, m + g, x, y1 ), color );

}

/**
 * The mark for ground, the level that every voltage is counted from.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} [size=12]
 * @param {string} [color]
 */
export function ground( ctx, x, y, size = 12, color = palette().ink ) {

	for ( let i = 0; i < 3; i ++ ) wire( ctx, _points( x - size * ( 1 - i * 0.33 ), y + i * size * 0.42, x + size * ( 1 - i * 0.33 ), y + i * size * 0.42 ), color, 2.4 );

}

/**
 * A supply: a short bar with its voltage above it.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {string} text
 * @param {string} [color]
 * @param {number} [size] - Of the text, px.
 */
export function supply( ctx, x, y, text, color = palette().c5, size ) {

	wire( ctx, _points( x - 16, y, x + 16, y ), color, 3 );
	write( ctx, text, x, y - 13, color, size );

}

/**
 * A light-emitting diode as it is seen from the front, glowing by its brightness.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {number} glow - 0 to 1.
 * @param {string} color
 */
export function lamp( ctx, x, y, r, glow, color ) {

	const before = ctx.globalAlpha;
	for ( let i = 5; i >= 1; i -- ) {

		ctx.globalAlpha = before * glow * 0.1;
		circle( ctx, x, y, r * ( 1 + i * 0.32 ), color );

	}

	ctx.globalAlpha = before;
	circle( ctx, x, y, r, palette().paper );
	ctx.globalAlpha = before * ( 0.22 + 0.78 * glow );
	circle( ctx, x, y, r, color );
	ctx.globalAlpha = before;
	circle( ctx, x, y, r, null, shade( color, 0.55 ), 1.6 );
	ctx.globalAlpha = before * ( 0.5 + 0.5 * glow );
	circle( ctx, x - r * 0.32, y - r * 0.34, r * 0.2, '#FFFFFF' );
	ctx.globalAlpha = before;

}
