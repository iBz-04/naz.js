// The layouts that the working figures of the computer articles share: a scene beside a graph, side by side on a wide page and one
// over the other on a phone, and the axes of a graph that is not a curve over time.
import { label, labelSize, line, palette, withAlpha } from 'naz.js/explain';

/** Whether the page is as narrow as a phone. */
export const narrow = () => typeof window !== 'undefined' && window.innerWidth < 560;

/** The shape of a figure that has one thing in it, or two that stand side by side where there is room. */
export const wide = ( aspect, tall = 0.92 ) => narrow() ? tall : aspect;

/**
 * Two areas of a figure. The same objects are filled in again on every call.
 *
 * @param {Array<{x: number, y: number, w: number, h: number}>} out - Two areas to fill in.
 * @param {Figure} f
 * @param {number} [share=0.5] - Of the width for the first, or of the height where they are stacked.
 * @param {number} [stacked=share]
 * @return {Array<{x: number, y: number, w: number, h: number}>}
 */
export function panes( out, f, share = 0.5, stacked = share ) {

	const [ a, b ] = out;
	a.x = a.y = 0;
	if ( narrow() ) {

		a.w = b.w = f.width;
		a.h = Math.round( f.height * stacked );
		b.x = 0;
		b.y = a.h;
		b.h = f.height - a.h;

	} else {

		a.h = b.h = f.height;
		a.w = Math.round( f.width * share );
		b.x = a.w;
		b.y = 0;
		b.w = f.width - a.w;

	}

	return out;

}

export const areas = () => [ { x: 0, y: 0, w: 0, h: 0 }, { x: 0, y: 0, w: 0, h: 0 } ];

/**
 * The frame of a graph with named axes.
 *
 * @example
 * const g = new Graph( { x: [ 0, 5 ], y: [ 0, 40 ], across: 'volts', up: 'milliamperes' } );
 * g.frame( ctx, pane );
 * g.curve( ctx, ( v ) => current( v ), P.c3 );
 */
export class Graph {

	/**
	 * @param {Object} o
	 * @param {Array<number>} o.x - Least and greatest value across.
	 * @param {Array<number>} o.y
	 * @param {string} [o.across] - Name of the axis across, with its unit.
	 * @param {string} [o.up]
	 * @param {Array<number>} [o.xs] - Values marked on the axis across.
	 * @param {Array<number>} [o.ys]
	 * @param {function(number):string} [o.xText]
	 * @param {function(number):string} [o.yText]
	 * @param {boolean} [o.log=false] - The axis across counts in powers of ten.
	 */
	constructor( { x, y, across = '', up = '', xs = [], ys = [], xText = String, yText = String, log = false } ) {

		Object.assign( this, { x, y, across, up, xs, ys, log } );
		this.marks = xs.map( xText );
		this.levels = ys.map( yText );
		this.box = { x: 0, y: 0, w: 0, h: 0 };

	}

	px( v ) {

		const [ a, b ] = this.x, t = this.log ? Math.log( v / a ) / Math.log( b / a ) : ( v - a ) / ( b - a );
		return this.box.x + this.box.w * t;

	}

	py( v ) {

		return this.box.y + this.box.h * ( 1 - ( v - this.y[ 0 ] ) / ( this.y[ 1 ] - this.y[ 0 ] ) );

	}

	/** The value across at a position, the inverse of `px`. */
	at( px ) {

		const [ a, b ] = this.x, t = ( px - this.box.x ) / this.box.w;
		return this.log ? a * Math.pow( b / a, t ) : a + ( b - a ) * t;

	}

	/**
	 * Draws the axes and fits the graph into an area, leaving room for what is written beside them.
	 *
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {{x: number, y: number, w: number, h: number}} area
	 * @param {number} [head=0] - Lines of text to leave room for above the graph.
	 */
	frame( ctx, area, head = 0 ) {

		const P = palette(), size = labelSize( 14 ), b = this.box, left = Math.max( this.levels.length > 0 ? size * 2.6 : size, area.x === 0 && area.y > 0 ? 54 : 0 ); // clear of the play button in the corner
		b.x = area.x + left;
		b.y = area.y + size * ( 2 + head * 1.45 );
		b.w = area.w - left - size * 1.4;
		b.h = area.h - size * ( 2 + head * 1.45 ) - size * 3.4;
		line( ctx, b.x, b.y + b.h, b.x + b.w, b.y + b.h, withAlpha( P.ink, 0.4 ), 1.2 );
		line( ctx, b.x, b.y, b.x, b.y + b.h, withAlpha( P.ink, 0.4 ), 1.2 );
		for ( let i = 0; i < this.xs.length; i ++ ) label( ctx, this.marks[ i ], this.px( this.xs[ i ] ), b.y + b.h + size * 0.95, { color: P.muted, size, weight: 400, halo: 0 } );
		for ( let i = 0; i < this.ys.length; i ++ ) {

			const y = this.py( this.ys[ i ] );
			line( ctx, b.x, y, b.x + b.w, y, withAlpha( P.ink, 0.08 ), 1 );
			label( ctx, this.levels[ i ], b.x - size * 0.5, y, { color: P.muted, size, weight: 400, halo: 0, align: 'right' } );

		}

		if ( this.across ) label( ctx, this.across, b.x + b.w / 2, b.y + b.h + size * 2.35, { color: P.text, size, halo: 0 } );
		if ( this.up ) label( ctx, this.up, b.x - left + 2, b.y - size * 0.95, { color: P.text, size, align: 'left', halo: 0 } );

	}

	/**
	 * Draws a function across the graph.
	 *
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {function(number):number} fn
	 * @param {string} color
	 * @param {Object} [o]
	 * @param {number} [o.width=2.5]
	 * @param {Array<number>} [o.dash]
	 * @param {number} [o.from]
	 * @param {number} [o.to]
	 * @param {number} [o.steps=120]
	 */
	curve( ctx, fn, color, { width = 2.5, dash = null, from = this.x[ 0 ], to = this.x[ 1 ], steps = 120 } = {} ) {

		const a = this.px( from ), b = this.px( to ), low = this.box.y - 2;
		ctx.save();
		ctx.beginPath();
		ctx.rect( this.box.x - 3, low, this.box.w + 6, this.box.h + 5 );
		ctx.clip();
		ctx.beginPath();
		for ( let i = 0; i <= steps; i ++ ) {

			const px = a + ( b - a ) * i / steps, py = this.py( fn( this.at( px ) ) );
			i === 0 ? ctx.moveTo( px, py ) : ctx.lineTo( px, py );

		}

		ctx.lineWidth = width;
		ctx.strokeStyle = color;
		if ( dash ) ctx.setLineDash( dash );
		ctx.stroke();
		ctx.restore();

	}

	/** A point on the graph with thin lines to both axes. */
	point( ctx, x, y, color ) {

		const P = palette(), px = this.px( x ), py = Math.max( this.box.y, this.py( y ) );
		line( ctx, px, py, px, this.box.y + this.box.h, withAlpha( P.ink, 0.3 ), 1 );
		line( ctx, this.box.x, py, px, py, withAlpha( P.ink, 0.3 ), 1 );
		ctx.fillStyle = color;
		ctx.beginPath();
		ctx.arc( px, py, 5, 0, Math.PI * 2 );
		ctx.fill();

	}

}
