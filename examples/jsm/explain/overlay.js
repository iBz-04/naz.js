/**
 * Canvas 2D drawing kit for figure overlays: arrows, labels, edge feathering,
 * projection of 3D points so labels sit exactly on GL-rendered geometry,
 * and a palette shared with the article's CSS so prose and figures match.
 *
 * All functions take CSS-pixel coordinates on a context pre-scaled by Figure.
 *
 * @module explain/overlay
 */

import { Vector3 } from 'naz.js';
import { smootherstep } from './math.js';

// --- palette ---------------------------------------------------------------

const DEFAULT_PALETTE = {
	c0: '#E8B931', c1: '#E8743B', c2: '#2BB3A3', c3: '#4A90D6', c4: '#D97AA5', c5: '#CC3F55',
	ink: '#333333', text: '#444444', muted: '#999999', paper: '#F8F8F8'
};

let _palette = null;

/**
 * Colours for figures, read from CSS custom properties (--naz-c0 … --naz-c5,
 * --naz-ink, --naz-text, --naz-muted, --naz-paper) so the same tokens colour
 * prose spans and canvas strokes. Falls back to the defaults above.
 * @return {{c0: string, c1: string, c2: string, c3: string, c4: string, c5: string, ink: string, text: string, muted: string, paper: string}}
 */
export function palette( refresh = false ) {

	if ( _palette && ! refresh ) return _palette;
	const out = Object.assign( {}, DEFAULT_PALETTE );
	if ( typeof getComputedStyle === 'function' ) {

		const cs = getComputedStyle( document.documentElement );
		for ( const k of Object.keys( out ) ) {

			const v = cs.getPropertyValue( '--naz-' + k ).trim();
			if ( v ) out[ k ] = v;

		}

	}

	_palette = out;
	return out;

}

/**
 * The number a hex colour stands for, 0xRRGGBB.
 *
 * @param {string} hex - '#RGB' or '#RRGGBB'.
 * @return {number}
 */
function hexNumber( hex ) {

	const n = parseInt( hex.slice( 1 ), 16 );
	if ( hex.length !== 4 ) return n;
	return ( ( n >> 8 ) & 15 ) * 0x110000 + ( ( n >> 4 ) & 15 ) * 0x1100 + ( n & 15 ) * 0x11;

}

/**
 * A hex colour with an opacity.
 *
 * @param {string} hex - '#RGB' or '#RRGGBB'.
 * @param {number} a
 * @return {string} 'rgba(r,g,b,a)'.
 */
export function withAlpha( hex, a ) {

	const n = hexNumber( hex );
	return `rgba(${ ( n >> 16 ) & 255 },${ ( n >> 8 ) & 255 },${ n & 255 },${ a })`;

}

/**
 * A darker or lighter version of a hex colour, scaled in display space: the 2D counterpart of the tint
 * used for the outlines of 3D parts, so strokes around a fill can match them.
 *
 * @param {string} hex - '#RGB' or '#RRGGBB'.
 * @param {number} [k=0.6]
 * @return {string} '#RRGGBB'.
 */
export function shade( hex, k = 0.6 ) {

	const n = hexNumber( hex );
	const c = ( v ) => Math.max( 0, Math.min( 255, Math.round( v * k ) ) ).toString( 16 ).padStart( 2, '0' );
	return '#' + c( ( n >> 16 ) & 255 ) + c( ( n >> 8 ) & 255 ) + c( n & 255 );

}

/**
 * Mixes two hex colours in display space.
 *
 * @param {string} a - '#RGB' or '#RRGGBB'.
 * @param {string} b
 * @param {number} t - 0 gives `a` and 1 gives `b`.
 * @return {string} '#RRGGBB'.
 */
export function mix( a, b, t ) {

	const p = hexNumber( a ), q = hexNumber( b );
	const c = ( s ) => Math.round( ( ( p >> s ) & 255 ) * ( 1 - t ) + ( ( q >> s ) & 255 ) * t ).toString( 16 ).padStart( 2, '0' );
	return '#' + c( 16 ) + c( 8 ) + c( 0 );

}

// --- typography ------------------------------------------------------------

export const FONT_FAMILY = '"IBM Plex Sans", "Helvetica Neue", Arial, sans-serif';

/** Label size stepped by viewport width, so labels stay legible on phones. */
export function labelSize( base = 20 ) {

	const w = typeof window !== 'undefined' ? window.innerWidth : 1024;
	const k = w < 350 ? 0.7 : w < 400 ? 0.75 : w < 500 ? 0.9 : 1;
	return Math.round( base * k );

}

/**
 * @param {number} [size]
 * @param {number} [weight=500]
 */
export function font( size = labelSize(), weight = 500, family = FONT_FAMILY, style = 'normal' ) {

	return `${ style } ${ weight } ${ size }px ${ family }`;

}

/**
 * Draws text with an optional halo in the paper colour so it reads over lines and shading.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @param {Object} [o]
 */
export function label( ctx, text, x, y, { color = palette().text, size = labelSize(), weight = 500, family = FONT_FAMILY, style = 'normal', align = 'center', baseline = 'middle', halo = 3, haloColor = palette().paper, alpha = 1 } = {} ) {

	if ( alpha <= 0 ) return;
	ctx.save();
	ctx.globalAlpha *= alpha;
	ctx.font = font( size, weight, family, style );
	ctx.textAlign = align;
	ctx.textBaseline = baseline;

	if ( halo > 0 ) {

		ctx.lineJoin = 'round';
		ctx.lineWidth = halo * 2;
		ctx.strokeStyle = haloColor;
		ctx.strokeText( text, x, y );

	}

	ctx.fillStyle = color;
	ctx.fillText( text, x, y );
	ctx.restore();

}

// --- shapes ----------------------------------------------------------------

/**
 * Builds a filled arrow path (shaft and head as one closed polygon, so it fills without seams).
 * Call ctx.fill() afterwards.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {Object} [o]
 * @param {number} [o.width=3] - Of the shaft, px.
 * @param {number} [o.headWidth=12]
 * @param {number} [o.headLength=12]
 */
export function arrowPath( ctx, x0, y0, x1, y1, { width = 3, headWidth = 12, headLength = 12 } = {} ) {

	let dx = x1 - x0, dy = y1 - y0;
	const len = Math.hypot( dx, dy );
	if ( len < 1e-6 ) return;
	dx /= len;
	dy /= len;
	const hl = Math.min( headLength, len );
	const px = - dy, py = dx; // left normal
	const bx = x1 - dx * hl, by = y1 - dy * hl;

	ctx.beginPath();
	ctx.moveTo( x0 + px * width / 2, y0 + py * width / 2 );
	ctx.lineTo( bx + px * width / 2, by + py * width / 2 );
	ctx.lineTo( bx + px * headWidth / 2, by + py * headWidth / 2 );
	ctx.lineTo( x1, y1 );
	ctx.lineTo( bx - px * headWidth / 2, by - py * headWidth / 2 );
	ctx.lineTo( bx - px * width / 2, by - py * width / 2 );
	ctx.lineTo( x0 - px * width / 2, y0 - py * width / 2 );
	ctx.closePath();

}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {string} color
 * @param {Object} [opts]
 */
export function arrow( ctx, x0, y0, x1, y1, color, opts ) {

	arrowPath( ctx, x0, y0, x1, y1, opts );
	ctx.fillStyle = color;
	ctx.fill();

}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {?string} [fill=null]
 * @param {?string} [stroke=null]
 * @param {number} [lineWidth=1.5]
 */
export function circle( ctx, x, y, r, fill = null, stroke = null, lineWidth = 1.5 ) {

	ctx.beginPath();
	ctx.arc( x, y, r, 0, Math.PI * 2 );
	if ( fill ) {

		ctx.fillStyle = fill;
		ctx.fill();

	}

	if ( stroke ) {

		ctx.strokeStyle = stroke;
		ctx.lineWidth = lineWidth;
		ctx.stroke();

	}

}

const SOLID = [];

/**
 * Strokes a straight line, dashed if a pattern is given.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {string} color
 * @param {number} [width=1.5]
 * @param {?Array<number>} [dash=null]
 */
export function line( ctx, x0, y0, x1, y1, color, width = 1.5, dash = null ) {

	ctx.beginPath();
	ctx.moveTo( x0, y0 );
	ctx.lineTo( x1, y1 );
	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.setLineDash( dash || SOLID );
	ctx.stroke();
	ctx.setLineDash( SOLID );

}

/**
 * Strokes a polyline given as a flat [x0, y0, x1, y1, ...] array.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {ArrayLike<number>} pts
 * @param {string} color
 * @param {number} [width=1.5]
 * @param {boolean} [closed=false]
 */
export function polyline( ctx, pts, color, width = 1.5, closed = false ) {

	if ( pts.length < 4 ) return;
	ctx.beginPath();
	ctx.moveTo( pts[ 0 ], pts[ 1 ] );
	for ( let i = 2; i < pts.length; i += 2 ) ctx.lineTo( pts[ i ], pts[ i + 1 ] );
	if ( closed ) ctx.closePath();
	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.stroke();

}

/**
 * Draws a draggable handle: a soft disc that brightens on hover and grows while dragged.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Handle} handle
 * @param {Figure} figure
 * @param {string} [color]
 */
export function drawHandle( ctx, handle, figure, color = palette().c3 ) {

	const p = handle.px( figure );
	const r = handle.active ? 11 : ( handle.hover ? 10 : 9 );
	circle( ctx, p.x, p.y, r + 7, withAlpha( color, handle.active ? 0.25 : ( handle.hover ? 0.2 : 0.12 ) ) );
	circle( ctx, p.x, p.y, r, color, palette().paper, 2 );

}

let _ramp = null;

/** Erases along a ramp from the point ( x, y ), where nothing is left, over ( dx, dy ) to where all is kept, in a band `across` wide. */
function erase( ctx, x, y, dx, dy, across ) {

	ctx.save();
	ctx.transform( dx, dy, dx === 0 ? across : 0, dx === 0 ? 0 : across, x, y );
	ctx.fillRect( - 1 / ( Math.abs( dx + dy ) ), 0, 1 + 1 / Math.abs( dx + dy ), 1 ); // a pixel more on the outside, for edges that fall between pixels
	ctx.restore();

}

/**
 * Fades the edges of the figure, or of a rectangle of it, to transparent with a smootherstep
 * ramp, so content that bleeds off dissolves instead of being cut.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width - Of the rectangle, CSS px.
 * @param {number} height
 * @param {Object} [o]
 * @param {number} [o.left=0] - Width of the fade at each edge, CSS px; 0 skips an edge.
 * @param {number} [o.right=0]
 * @param {number} [o.top=0]
 * @param {number} [o.bottom=0]
 * @param {number} [o.x=0] - Where the rectangle starts on the figure.
 * @param {number} [o.y=0]
 */
export function feather( ctx, width, height, { left = 0, right = 0, top = 0, bottom = 0, x = 0, y = 0 } = {} ) {

	if ( _ramp === null ) {

		// one ramp, a unit long, is stretched over every edge of every figure
		_ramp = ctx.createLinearGradient( 0, 0, 1, 0 );
		for ( let i = 0; i <= 12; i ++ ) _ramp.addColorStop( i / 12, `rgba(0,0,0,${ 1 - smootherstep( 0, 1, i / 12 ) })` );

	}

	ctx.save();
	ctx.globalAlpha = 1;
	ctx.globalCompositeOperation = 'destination-out';
	ctx.fillStyle = _ramp;
	if ( top ) erase( ctx, x, y, 0, top, width );
	if ( bottom ) erase( ctx, x, y + height, 0, - bottom, width );
	if ( left ) erase( ctx, x, y, left, 0, height );
	if ( right ) erase( ctx, x + width, y, - right, 0, height );
	ctx.restore();

}

// --- projection --------------------------------------------------------------

const _v = /*@__PURE__*/ new Vector3();

function toPixels( camera, width, height, out ) {

	_v.project( camera );
	out.x = ( _v.x * 0.5 + 0.5 ) * width;
	out.y = ( - _v.y * 0.5 + 0.5 ) * height;
	out.z = _v.z;
	out.visible = _v.z >= - 1 && _v.z <= 1;
	return out;

}

/**
 * Projects a world-space point to figure CSS pixels with the same camera used for
 * the GL render, so 2D labels and arrows line up with 3D geometry exactly.
 *
 * @param {Vector3} point
 * @param {Camera} camera
 * @param {number} width
 * @param {number} height
 * @param {Object} [out] - Receives the result; give one to create nothing per call.
 * @return {{x: number, y: number, z: number, visible: boolean}} z is NDC depth.
 */
export function project( point, camera, width, height, out = { x: 0, y: 0, z: 0, visible: false } ) {

	_v.copy( point );
	return toPixels( camera, width, height, out );

}

/**
 * Where a point given in an object's own coordinates lands on the figure, in CSS pixels.
 *
 * @param {{width: number, height: number}} view - The figure, or the part of it the scene is drawn in. A part may also
 *     give its `left` and `top`, in which case the result is relative to the whole figure.
 * @param {Object3D} object
 * @param {Camera} camera
 * @param {number} x
 * @param {number} y
 * @param {number} [z=0]
 * @param {Object} [out] - Receives the result; give one to create nothing per call.
 * @return {{x: number, y: number, z: number, visible: boolean}} z is NDC depth.
 */
export function place( view, object, camera, x, y, z = 0, out = { x: 0, y: 0, z: 0, visible: false } ) {

	object.localToWorld( _v.set( x, y, z ) );
	toPixels( camera, view.width, view.height, out );
	out.x += view.left || 0;
	out.y += view.top || 0;
	return out;

}

/**
 * Draws a coil spring between two points as a helix seen slightly from one side: the far
 * half of every turn is drawn first and darker, the near half over it, both outlined.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {Object} [o]
 * @param {number} [o.turns=10]
 * @param {number} [o.radius=14] - Coil radius, px.
 * @param {number} [o.wire=4] - Wire thickness, px.
 * @param {number} [o.lead=10] - Straight length at each end, px.
 * @param {string} [o.color='#D2D2D2']
 * @param {number} [o.lineWidth=1.2] - Outline width, px.
 */
export function coil( ctx, x0, y0, x1, y1, { turns = 10, radius = 14, wire = 4, lead = 10, color = '#D2D2D2', lineWidth = 1.2 } = {} ) {

	const dx = x1 - x0, dy = y1 - y0, L = Math.hypot( dx, dy ) || 1, ux = dx / L, uy = dy / L;
	const span = Math.max( 1, L - 2 * lead ), skew = Math.min( radius * 0.42, span / turns * 0.45 );
	const ink = shade( color, 0.6 ), far = shade( color, 0.8 ), total = ( turns - 1 ) * Math.PI * 2 + Math.PI;
	// the wire is nearest the viewer at phase 0 of each turn; nearer points are shifted along
	// the axis, which is what turns the side view of a helix into overlapping loops
	const first = - Math.PI / 2;
	const at = ( p ) => {

		const s = lead + skew + ( span - 2 * skew ) * ( p - first ) / total + skew * Math.cos( p ), n = radius * Math.sin( p );
		return [ x0 + ux * s - uy * n, y0 + uy * s + ux * n ];

	};

	const strand = ( a, b, fill ) => {

		ctx.beginPath();
		for ( let i = 0; i <= 14; i ++ ) {

			const [ x, y ] = at( a + ( b - a ) * i / 14 );
			i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

		}

		ctx.lineWidth = wire + 2 * lineWidth;
		ctx.strokeStyle = ink;
		ctx.stroke();
		ctx.lineWidth = wire;
		ctx.strokeStyle = fill;
		ctx.stroke();

	};

	ctx.save();
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	// far halves of every turn first
	for ( let t = 0; t < turns - 1; t ++ ) strand( t * Math.PI * 2 + Math.PI / 2, t * Math.PI * 2 + Math.PI * 1.5, far );
	// end leads join the first and last half turn to the anchors
	const lead0 = at( first ), lead1 = at( first + total );
	for ( const [ ax, ay, bx, by ] of [[ x0, y0, lead0[ 0 ], lead0[ 1 ] ], [ lead1[ 0 ], lead1[ 1 ], x1, y1 ]] ) {

		ctx.beginPath();
		ctx.moveTo( ax, ay );
		ctx.lineTo( bx, by );
		ctx.lineWidth = wire + 2 * lineWidth;
		ctx.strokeStyle = ink;
		ctx.stroke();
		ctx.lineWidth = wire;
		ctx.strokeStyle = color;
		ctx.stroke();

	}

	for ( let t = 0; t < turns; t ++ ) strand( t * Math.PI * 2 - Math.PI / 2, t * Math.PI * 2 + Math.PI / 2, color );
	ctx.restore();

}

/**
 * Draws a curve of evenly spaced samples in a box, with a zero line, an optional shaded
 * area under it, named divisions along the bottom and a cursor that reports the value under it.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Left of the plotting box, px.
 * @param {number} y - Top of the box.
 * @param {number} w
 * @param {number} h
 * @param {Object} o
 * @param {ArrayLike<number>} o.values - Samples spread evenly from the left edge to the right.
 * @param {number} [o.min] - Value at the bottom; defaults to the smallest sample (or 0 if all are positive).
 * @param {number} [o.max] - Value at the top; defaults to the largest sample.
 * @param {string} [o.color]
 * @param {number} [o.lineWidth=2]
 * @param {boolean} [o.fill=false] - Shade between the curve and zero.
 * @param {number} [o.cursor] - Position of the cursor, 0 to 1 across the box.
 * @param {function(number):string} [o.format] - Text for the value under the cursor.
 * @param {Array<string>} [o.divisions] - Names for equal spans along the bottom, such as the four strokes.
 * @param {string} [o.title] - Written at the top left.
 * @param {boolean} [o.frame=true] - Draw the zero line and division marks; pass false to add a second curve to a box already drawn.
 * @return {{value: number, x: number, y: number}} The sample under the cursor and where it was drawn.
 */
export function plot( ctx, x, y, w, h, { values, min, max, color = palette().c3, lineWidth = 2, fill = false, cursor, format, divisions, title, frame = true } = {} ) {

	const n = values.length, P = palette();
	if ( min === undefined || max === undefined ) {

		let lo = Infinity, hi = - Infinity;
		for ( let i = 0; i < n; i ++ ) {

			if ( values[ i ] < lo ) lo = values[ i ];
			if ( values[ i ] > hi ) hi = values[ i ];

		}

		if ( min === undefined ) min = Math.min( 0, lo );
		if ( max === undefined ) max = hi + ( hi - min ) * 0.08;

	}

	const px = ( i ) => x + w * i / ( n - 1 ), py = ( v ) => y + h - h * ( v - min ) / ( max - min ), zero = py( Math.max( min, Math.min( max, 0 ) ) );
	ctx.save();
	ctx.lineJoin = 'round';
	ctx.lineCap = 'round';

	if ( frame ) {

		if ( divisions ) {

			const size = labelSize( 14 );
			for ( let i = 0; i < divisions.length; i ++ ) {

				const x0 = x + w * i / divisions.length;
				if ( i > 0 ) line( ctx, x0, y, x0, y + h, withAlpha( P.ink, 0.12 ), 1 );
				label( ctx, divisions[ i ], x0 + w / divisions.length / 2, y + h + size, { color: P.muted, size, weight: 400, halo: 0 } );

			}

		}

		line( ctx, x, zero, x + w, zero, withAlpha( P.ink, 0.3 ), 1 );
		if ( title ) label( ctx, title, x, y - labelSize( 16 ) * 0.2, { color, size: labelSize( 16 ), align: 'left', baseline: 'bottom', halo: 0 } );

	}

	ctx.beginPath();
	for ( let i = 0; i < n; i ++ ) i === 0 ? ctx.moveTo( px( i ), py( values[ i ] ) ) : ctx.lineTo( px( i ), py( values[ i ] ) );
	if ( fill ) {

		ctx.save();
		ctx.lineTo( x + w, zero );
		ctx.lineTo( x, zero );
		ctx.closePath();
		ctx.fillStyle = withAlpha( color, 0.16 );
		ctx.fill();
		ctx.restore();
		ctx.beginPath();
		for ( let i = 0; i < n; i ++ ) i === 0 ? ctx.moveTo( px( i ), py( values[ i ] ) ) : ctx.lineTo( px( i ), py( values[ i ] ) );

	}

	ctx.lineWidth = lineWidth;
	ctx.strokeStyle = color;
	ctx.stroke();

	const out = { value: 0, x: 0, y: 0 };
	if ( cursor !== undefined ) {

		const t = Math.max( 0, Math.min( 1, cursor ) ) * ( n - 1 ), i = Math.min( n - 2, Math.floor( t ) );
		out.value = values[ i ] + ( values[ i + 1 ] - values[ i ] ) * ( t - i );
		out.x = x + w * t / ( n - 1 );
		out.y = py( out.value );
		line( ctx, out.x, y, out.x, y + h, withAlpha( P.ink, 0.35 ), 1 );
		ctx.fillStyle = color;
		ctx.beginPath();
		ctx.arc( out.x, out.y, 4.5, 0, Math.PI * 2 );
		ctx.fill();
		if ( format ) {

			const right = out.x < x + w * 0.75;
			label( ctx, format( out.value ), out.x + ( right ? 9 : - 9 ), Math.max( y + 10, out.y - 12 ), { color, size: labelSize( 16 ), align: right ? 'left' : 'right' } );

		}

	}

	ctx.restore();
	return out;

}
