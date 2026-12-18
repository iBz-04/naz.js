// Drawing shared by the brain chapters: traces that scroll as a model runs, and a neuron drawn as a tree of branches.
import { palette, withAlpha } from 'naz.js/explain';

/**
 * A fixed number of recent samples of several quantities, oldest first when read.
 */
export class Trace {

	/**
	 * @param {number} length - Samples kept.
	 * @param {number} count - Quantities recorded together.
	 */
	constructor( length, count = 1 ) {

		this.length = length;
		this.data = Array.from( { length: count }, () => new Float32Array( length ) );
		this.head = 0;
		this.filled = 0;

	}

	push( ...values ) {

		for ( let k = 0; k < this.data.length; k ++ ) this.data[ k ][ this.head ] = values[ k ];
		this.head = ( this.head + 1 ) % this.length;
		this.filled = Math.min( this.length, this.filled + 1 );

	}

	fill( ...values ) {

		for ( let k = 0; k < this.data.length; k ++ ) this.data[ k ].fill( values[ k ] );
		this.filled = this.length;

	}

	/** Sample i of quantity k, counted from the oldest kept. */
	at( k, i ) {

		return this.data[ k ][ ( this.head - this.filled + i + this.length ) % this.length ];

	}

	/**
	 * Draws quantity k across a graph, the newest at the right.
	 *
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {Graph} graph - Whose axis across runs over the samples, 0 to `length`.
	 * @param {number} k
	 * @param {string} color
	 * @param {number} [width=2.5]
	 */
	draw( ctx, graph, k, color, width = 2.5 ) {

		const b = graph.box, start = this.length - this.filled;
		ctx.save();
		ctx.beginPath();
		ctx.rect( b.x - 2, b.y - 4, b.w + 4, b.h + 8 );
		ctx.clip();
		ctx.beginPath();
		for ( let i = 0; i < this.filled; i ++ ) {

			const x = graph.px( start + i ), y = graph.py( this.at( k, i ) );
			i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

		}

		ctx.lineWidth = width;
		ctx.lineJoin = 'round';
		ctx.strokeStyle = color;
		ctx.stroke();
		ctx.restore();

	}

}

/** A small generator of the same numbers every time. */
export function seeded( seed ) {

	return () => {

		seed = ( seed * 16807 ) % 2147483647;
		return seed / 2147483647;

	};

}

/**
 * A neuron as a tree of tapering branches in a box one unit high: dendrites spreading from the cell body on the left and an axon
 * running to the right, where it splits into the terminals that reach the next neurons.
 *
 * @param {number} [seed=5]
 * @param {number} [length=2.4] - From the tips of the dendrites to the end of the axon, in units of the box's height.
 * @return {{branches: Array<Object>, soma: Object, axon: Array<Array<number>>, terminals: Array<Array<Array<number>>>}}
 *     Each branch is { points, width }, from its root outwards.
 */
export function neuronShape( seed = 5, length = 2.4 ) {

	const random = seeded( seed ), branches = [], soma = { x: 0.42, y: 0.5, r: 0.055 };
	const grow = ( x, y, angle, width, reach, depth ) => {

		const points = [[ x, y ]], steps = 6;
		for ( let i = 0; i < steps; i ++ ) {

			angle += ( random() - 0.5 ) * 0.5;
			x += Math.cos( angle ) * reach / steps;
			y += Math.sin( angle ) * reach / steps;
			points.push( [ x, y ] );

		}

		branches.push( { points, width } );
		if ( depth > 0 ) for ( const turn of [ - 0.45, 0.45 ] ) grow( x, y, angle + turn + ( random() - 0.5 ) * 0.3, width * 0.68, reach * ( 0.62 + random() * 0.2 ), depth - 1 );

	};

	for ( const a of [ 2.3, 2.85, 3.4, 3.95, 1.75, 4.5 ] ) grow( soma.x + Math.cos( a ) * soma.r * 0.8, soma.y + Math.sin( a ) * soma.r * 0.8, a, 0.026, 0.16 + random() * 0.05, 3 );
	const axon = [], end = length - 0.32;
	for ( let i = 0; i <= 40; i ++ ) {

		const x = soma.x + soma.r + ( end - soma.x - soma.r ) * i / 40;
		axon.push( [ x, soma.y + Math.sin( i / 40 * Math.PI * 2.2 ) * 0.025 ] );

	}

	const terminals = [];
	const last = axon[ axon.length - 1 ];
	for ( const a of [ - 0.7, - 0.25, 0.2, 0.65 ] ) {

		const pts = [ last ];
		let x = last[ 0 ], y = last[ 1 ], ang = a;
		for ( let i = 0; i < 5; i ++ ) {

			ang += ( random() - 0.5 ) * 0.4;
			x += Math.cos( ang ) * 0.045;
			y += Math.sin( ang ) * 0.045;
			pts.push( [ x, y ] );

		}

		terminals.push( pts );

	}

	return { branches, soma, axon, terminals };

}

/**
 * Draws a neuron made by `neuronShape` into an area, inked like the other figures.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} shape
 * @param {{x: number, y: number, w: number, h: number}} area - The neuron is fitted into it.
 * @param {Object} [o]
 * @param {string} [o.body] - Colour of the cell.
 * @return {function(number, number):Array<number>} Turns a point of the shape into the figure's pixels.
 */
export function drawNeuron( ctx, shape, area, { body = '#E9CFC6' } = {} ) {

	if ( ! shape.bounds ) {

		const all = [ ...shape.branches.flatMap( ( b ) => b.points ), ...shape.axon, ...shape.terminals.flat() ];
		shape.bounds = [ Math.min( ...all.map( ( p ) => p[ 0 ] ) ) - 0.03, Math.min( ...all.map( ( p ) => p[ 1 ] ) ) - 0.03, Math.max( ...all.map( ( p ) => p[ 0 ] ) ) + 0.03, Math.max( ...all.map( ( p ) => p[ 1 ] ) ) + 0.03 ];

	}

	const [ x0, y0, x1, y1 ] = shape.bounds, P = palette(), k = Math.min( area.w / ( x1 - x0 ), area.h / ( y1 - y0 ) );
	const ox = area.x + ( area.w - ( x1 - x0 ) * k ) / 2 - x0 * k, oy = area.y + ( area.h - ( y1 - y0 ) * k ) / 2 - y0 * k;
	const to = ( x, y ) => [ ox + x * k, oy + y * k ];
	const stroke = ( pts, w, color ) => {

		ctx.beginPath();
		pts.forEach( ( p, i ) => {

			const [ x, y ] = to( p[ 0 ], p[ 1 ] );
			i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

		} );
		ctx.lineWidth = w;
		ctx.strokeStyle = color;
		ctx.stroke();

	};

	ctx.save();
	ctx.lineCap = ctx.lineJoin = 'round';
	const ink = withAlpha( P.ink, 0.85 );
	for ( const pass of [ 0, 1 ] ) {

		const extra = pass === 0 ? 2.2 : 0, color = pass === 0 ? ink : body;
		for ( const b of shape.branches ) stroke( b.points, b.width * k + extra, color );
		stroke( shape.axon, 0.018 * k + extra, color );
		for ( const t of shape.terminals ) stroke( t, 0.011 * k + extra, color );
		for ( const t of shape.terminals ) {

			const [ x, y ] = to( ...t[ t.length - 1 ] );
			ctx.beginPath();
			ctx.arc( x, y, 0.016 * k + extra / 2, 0, Math.PI * 2 );
			ctx.fillStyle = color;
			ctx.fill();

		}

		const [ sx, sy ] = to( shape.soma.x, shape.soma.y );
		ctx.beginPath();
		ctx.ellipse( sx, sy, shape.soma.r * k * 1.15 + extra / 2, shape.soma.r * k + extra / 2, - 0.2, 0, Math.PI * 2 );
		ctx.fillStyle = color;
		ctx.fill();

	}

	ctx.restore();
	return to;

}

/** The point a share t of the way along a path of points, by length. */
export function along( points, t ) {

	let total = 0;
	for ( let i = 1; i < points.length; i ++ ) total += Math.hypot( points[ i ][ 0 ] - points[ i - 1 ][ 0 ], points[ i ][ 1 ] - points[ i - 1 ][ 1 ] );
	let goal = Math.max( 0, Math.min( 1, t ) ) * total;
	for ( let i = 1; i < points.length; i ++ ) {

		const d = Math.hypot( points[ i ][ 0 ] - points[ i - 1 ][ 0 ], points[ i ][ 1 ] - points[ i - 1 ][ 1 ] );
		if ( goal <= d || i === points.length - 1 ) {

			const u = d > 0 ? Math.min( 1, goal / d ) : 0;
			return [ points[ i - 1 ][ 0 ] + ( points[ i ][ 0 ] - points[ i - 1 ][ 0 ] ) * u, points[ i - 1 ][ 1 ] + ( points[ i ][ 1 ] - points[ i - 1 ][ 1 ] ) * u ];

		}

		goal -= d;

	}

	return points[ points.length - 1 ];

}
