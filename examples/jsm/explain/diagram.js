/**
 * Drawing for diagrams that are painted every frame: forces and moments as inked arrows, the
 * mark of a centre of mass, dimensions, readings and text, and a projection that takes many
 * points of a 3D model to the figure. Nothing here creates objects once it is warm, so a
 * figure can call all of it while it is playing.
 *
 * Coordinates are CSS pixels on a context scaled by `Figure`.
 *
 * @module explain/diagram
 */

import { arrowPath, font, label, labelSize, line, palette, place, shade, withAlpha } from './overlay.js';
import { sharpstep } from './math.js';

const TAU = Math.PI * 2;

// --- colours ---------------------------------------------------------------------

const _tones = new Map();

/**
 * A colour as the three shades a diagram needs. The same object is returned every time.
 *
 * @param {string} hex - '#RGB' or '#RRGGBB'.
 * @return {{fill: string, ink: string, soft: string}} The colour itself, a darker outline and a faint wash.
 */
export function tone( hex ) {

	let t = _tones.get( hex );
	if ( t === undefined ) _tones.set( hex, t = { fill: hex, ink: shade( hex, 0.6 ), soft: withAlpha( hex, 0.22 ) } );
	return t;

}

const _faded = new Map();

/**
 * `withAlpha` that remembers its answers, for the few fixed opacities a figure uses every frame.
 * An opacity that changes continuously belongs on `ctx.globalAlpha`.
 *
 * @param {string} hex
 * @param {number} a
 * @return {string}
 */
export function faded( hex, a ) {

	let shades = _faded.get( hex );
	if ( shades === undefined ) _faded.set( hex, shades = new Map() );
	let s = shades.get( a );
	if ( s === undefined ) shades.set( a, s = withAlpha( hex, a ) );
	return s;

}

// --- text --------------------------------------------------------------------------

const _fonts = new Map();

/**
 * Writes a label with a halo in the paper colour. It does what `label` does with its usual
 * settings, without an options object or a saved context.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @param {string} color
 * @param {number} [size] - px.
 * @param {string} [align='center']
 * @param {number} [alpha=1]
 */
export function write( ctx, text, x, y, color, size = labelSize( 16 ), align = 'center', alpha = 1 ) {

	if ( alpha <= 0.004 ) return;
	let f = _fonts.get( size );
	if ( f === undefined ) _fonts.set( size, f = font( size ) );
	const before = ctx.globalAlpha;
	ctx.globalAlpha = before * alpha;
	ctx.font = f;
	ctx.textAlign = align;
	ctx.textBaseline = 'middle';
	ctx.lineJoin = 'round';
	ctx.lineWidth = 4;
	ctx.strokeStyle = faded( palette().paper, 0.82 );
	ctx.strokeText( text, x, y );
	ctx.fillStyle = color;
	ctx.fillText( text, x, y );
	ctx.globalAlpha = before;

}

/**
 * A number as text with a true minus sign, and without one when it rounds to zero.
 *
 * @param {number} value
 * @param {number} [digits=0] - Decimal places.
 * @return {string}
 */
export function numeral( value, digits = 0 ) {

	const text = Math.abs( value ).toFixed( digits );
	return value < 0 && Number( text ) !== 0 ? '−' + text : text;

}

/**
 * Text with numbers in it that is put together again only when one of them changes at the
 * precision it is shown with.
 *
 * @example
 * const moment = reading( '{0} N × {1} m', 0, 2 );
 * write( ctx, moment( force, arm ), x, y, color );
 *
 * @param {string} template - `{0}`, `{1}` and so on stand for the numbers.
 * @param {...number} digits - Decimal places of each number; 0 where it is left out.
 * @return {function(...number):string} Receives up to four numbers.
 */
export function reading( template, ...digits ) {

	const pieces = template.split( /\{(\d)\}/ ), shown = [ NaN, NaN, NaN, NaN ], scale = [ 0, 1, 2, 3 ].map( ( i ) => Math.pow( 10, digits[ i ] || 0 ) );
	let text = '';
	return ( a = 0, b = 0, c = 0, d = 0 ) => {

		const ra = Math.round( a * scale[ 0 ] ), rb = Math.round( b * scale[ 1 ] ), rc = Math.round( c * scale[ 2 ] ), rd = Math.round( d * scale[ 3 ] );
		if ( ra !== shown[ 0 ] || rb !== shown[ 1 ] || rc !== shown[ 2 ] || rd !== shown[ 3 ] ) {

			shown[ 0 ] = ra;
			shown[ 1 ] = rb;
			shown[ 2 ] = rc;
			shown[ 3 ] = rd;
			text = '';
			for ( let i = 0; i < pieces.length; i ++ ) {

				const n = Number( pieces[ i ] );
				text += i % 2 === 0 ? pieces[ i ] : numeral( shown[ n ] / scale[ n ], digits[ n ] || 0 );

			}

		}

		return text;

	};

}

/**
 * Text on a rounded tablet in the paper colour, centred on a point.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @param {string} [color]
 * @param {number} [alpha=1]
 * @return {number} Width of the tablet, px.
 */
export function tablet( ctx, text, x, y, color = palette().text, alpha = 1 ) {

	if ( alpha <= 0 ) return 0;
	const P = palette(), size = labelSize( 16 ), before = ctx.globalAlpha;
	ctx.font = font( size );
	const w = ctx.measureText( text ).width + size * 1.2, h = size * 1.7;
	ctx.beginPath();
	ctx.roundRect( x - w / 2, y - h / 2, w, h, h * 0.3 );
	ctx.globalAlpha = before * alpha * 0.86;
	ctx.fillStyle = P.paper;
	ctx.fill();
	ctx.globalAlpha *= 0.3;
	ctx.strokeStyle = color;
	ctx.lineWidth = 1;
	ctx.stroke();
	ctx.globalAlpha = before;
	label( ctx, text, x, y + 0.5, { color, size, halo: 0, alpha } );
	return w;

}

// --- arrows ----------------------------------------------------------------------------

const _head = { width: 0, headWidth: 0, headLength: 0 };

/**
 * A force: an arrow filled in its colour with a darker outline. A short one has a smaller
 * head and a thinner shaft, so that a force fading to nothing shrinks away smoothly.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0 - Tail.
 * @param {number} y0
 * @param {number} x1 - Tip.
 * @param {number} y1
 * @param {{fill: string, ink: string}} t - From `tone`.
 * @param {number} [size=1] - Makes the whole arrow lighter or heavier.
 */
export function forceArrow( ctx, x0, y0, x1, y1, t, size = 1 ) {

	const length = Math.hypot( x1 - x0, y1 - y0 );
	if ( length < 0.6 || size <= 0 ) return;
	const k = sharpstep( 0, 26 * size, length ), before = ctx.globalAlpha;
	_head.width = ( 2.8 + 4.8 * k ) * size;
	_head.headWidth = ( 5.6 + 13 * k ) * size;
	_head.headLength = ( 4.8 + 11.2 * k ) * size;
	ctx.globalAlpha = before * sharpstep( 0.6, 3, length );
	arrowPath( ctx, x0, y0, x1, y1, _head );
	ctx.fillStyle = t.fill;
	ctx.fill();
	ctx.lineJoin = 'miter';
	ctx.lineWidth = 1.25;
	ctx.strokeStyle = t.ink;
	ctx.stroke();
	ctx.lineJoin = 'round';
	ctx.globalAlpha = before;

}

/**
 * A velocity or a direction: a plain filled arrow whose head shrinks with it, so that a short
 * arrow stays an arrow, with an optional rim that keeps it readable over a busy background.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0 - Tail.
 * @param {number} y0
 * @param {number} x1 - Tip.
 * @param {number} y1
 * @param {string} color
 * @param {number} [width=3] - Shaft width, px.
 * @param {?string} [rim=null] - Colour of the rim.
 * @param {number} [alpha=1]
 */
export function vectorArrow( ctx, x0, y0, x1, y1, color, width = 3, rim = null, alpha = 1 ) {

	const length = Math.hypot( x1 - x0, y1 - y0 );
	if ( length < 0.6 || alpha <= 0 ) return;
	const k = Math.min( 1, length / ( width * 6.5 ) ), before = ctx.globalAlpha;
	_head.width = width * ( 0.45 + 0.55 * k );
	_head.headWidth = width * 3.6 * ( 0.35 + 0.65 * k );
	_head.headLength = width * 4 * k;
	ctx.globalAlpha = before * alpha;
	arrowPath( ctx, x0, y0, x1, y1, _head );
	if ( rim !== null ) {

		ctx.lineWidth = 2.5;
		ctx.strokeStyle = rim;
		ctx.stroke();

	}

	ctx.fillStyle = color;
	ctx.fill();
	ctx.globalAlpha = before;

}

const ARC = 40, _arc = new Float64Array( 2 * ( ARC + 1 ) );

/** The arrow along the points in `_arc`, whose sweep in radians decides how large it is. */
function bentArrow( ctx, sweep, t, size ) {

	const mag = Math.abs( sweep ), k = sharpstep( 0, 0.6, mag ), before = ctx.globalAlpha;
	let length = 0;
	for ( let i = 1; i <= ARC; i ++ ) length += Math.hypot( _arc[ 2 * i ] - _arc[ 2 * i - 2 ], _arc[ 2 * i + 1 ] - _arc[ 2 * i - 1 ] );
	if ( length < 0.6 ) return;

	// the head takes the last part of the sweep, and the band stops a little way into it
	const hl = Math.min( length * 0.7, ( 4.5 + 10.5 * k ) * size ), hw = ( 2.75 + 6 * k ) * size, width = ( 2.6 + 4 * k ) * size;
	let stop = ARC, left = hl, bx = 0, by = 0;
	while ( stop > 0 ) {

		const dx = _arc[ 2 * stop - 2 ] - _arc[ 2 * stop ], dy = _arc[ 2 * stop - 1 ] - _arc[ 2 * stop + 1 ], step = Math.hypot( dx, dy );
		stop --;
		if ( step >= left || stop === 0 ) {

			const u = step > 0 ? Math.min( 1, left / step ) : 0;
			bx = _arc[ 2 * stop + 2 ] + dx * u;
			by = _arc[ 2 * stop + 3 ] + dy * u;
			break;

		}

		left -= step;

	}

	const ex = _arc[ 2 * ARC ], ey = _arc[ 2 * ARC + 1 ], l = Math.hypot( ex - bx, ey - by ) || 1, tx = ( ex - bx ) / l, ty = ( ey - by ) / l;
	ctx.globalAlpha = before * sharpstep( 0.015, 0.12, mag );
	ctx.lineCap = 'butt';
	for ( let pass = 0; pass < 2; pass ++ ) {

		// the outline first, wider and darker, then the arrow over it
		ctx.beginPath();
		ctx.moveTo( _arc[ 0 ], _arc[ 1 ] );
		for ( let i = 1; i <= stop; i ++ ) ctx.lineTo( _arc[ 2 * i ], _arc[ 2 * i + 1 ] );
		ctx.lineTo( bx + tx, by + ty );
		ctx.lineWidth = pass === 0 ? width + 2.5 : width;
		ctx.strokeStyle = pass === 0 ? t.ink : t.fill;
		ctx.stroke();
		ctx.beginPath();
		ctx.moveTo( bx + tx * hl, by + ty * hl );
		ctx.lineTo( bx - ty * hw, by + tx * hw );
		ctx.lineTo( bx + ty * hw, by - tx * hw );
		ctx.closePath();
		if ( pass === 0 ) {

			ctx.lineWidth = 2.5;
			ctx.lineJoin = 'miter';
			ctx.stroke();
			ctx.lineJoin = 'round';

		} else {

			ctx.fillStyle = t.fill;
			ctx.fill();

		}

	}

	ctx.lineCap = 'round';
	ctx.globalAlpha = before;

}

/**
 * A moment or a rotation: an arrow bent round a point of the figure.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Centre.
 * @param {number} y
 * @param {number} r - Radius, px.
 * @param {number} from - Where the arrow starts, radians, clockwise on the page from +x.
 * @param {number} sweep - How far it turns; negative runs anticlockwise.
 * @param {{fill: string, ink: string}} t - From `tone`.
 * @param {number} [size=1]
 */
export function turnArrow( ctx, x, y, r, from, sweep, t, size = 1 ) {

	if ( Math.abs( sweep ) < 0.015 || size <= 0 ) return;
	for ( let i = 0; i <= ARC; i ++ ) {

		const a = from + sweep * i / ARC;
		_arc[ 2 * i ] = x + r * Math.cos( a );
		_arc[ 2 * i + 1 ] = y + r * Math.sin( a );

	}

	bentArrow( ctx, sweep, t, size );

}

/**
 * The same arrow round an axis in space, seen through a projection, so that it turns with the
 * model. Angles are counted from `u` towards `v`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Projection} view
 * @param {Vector3} c - Centre of the circle.
 * @param {Vector3} u - Unit vector in its plane.
 * @param {Vector3} v - The unit vector square to `u` in its plane.
 * @param {number} r
 * @param {number} from
 * @param {number} sweep
 * @param {{fill: string, ink: string}} t - From `tone`.
 * @param {number} [size=1]
 */
export function turnArrow3( ctx, view, c, u, v, r, from, sweep, t, size = 1 ) {

	if ( Math.abs( sweep ) < 0.015 || size <= 0 ) return;
	for ( let i = 0; i <= ARC; i ++ ) {

		const a = from + sweep * i / ARC, p = r * Math.cos( a ), q = r * Math.sin( a );
		const x = c.x + p * u.x + q * v.x, y = c.y + p * u.y + q * v.y, z = c.z + p * u.z + q * v.z;
		_arc[ 2 * i ] = view.x( x, y, z );
		_arc[ 2 * i + 1 ] = view.y( x, y, z );

	}

	bentArrow( ctx, sweep, t, size );

}

// --- marks --------------------------------------------------------------------------------

/**
 * The mark of a centre of mass: a ringed disc in quarters, which turns with its body.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {string} [color='#16181A']
 * @param {number} [angle=0] - Radians, clockwise on the page.
 */
export function massMark( ctx, x, y, r, color = '#16181A', angle = 0 ) {

	ctx.beginPath();
	ctx.arc( x, y, r, 0, TAU );
	ctx.fillStyle = '#FFFFFF';
	ctx.fill();
	ctx.fillStyle = color;
	for ( let i = 0; i < 2; i ++ ) {

		ctx.beginPath();
		ctx.moveTo( x, y );
		ctx.arc( x, y, r, angle + i * Math.PI, angle + i * Math.PI + Math.PI / 2 );
		ctx.closePath();
		ctx.fill();

	}

	ctx.beginPath();
	ctx.arc( x, y, r, 0, TAU );
	ctx.lineWidth = 1.5;
	ctx.strokeStyle = color;
	ctx.stroke();

}

/**
 * A dimension line between two points, with a tick across each end.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {string} color
 * @param {number} [width=1.5]
 */
export function dimension( ctx, x0, y0, x1, y1, color, width = 1.5 ) {

	const l = Math.hypot( x1 - x0, y1 - y0 ) || 1, nx = - ( y1 - y0 ) / l * 5, ny = ( x1 - x0 ) / l * 5;
	line( ctx, x0, y0, x1, y1, color, width );
	line( ctx, x0 - nx, y0 - ny, x0 + nx, y0 + ny, color, width );
	line( ctx, x1 - nx, y1 - ny, x1 + nx, y1 + ny, color, width );

}

// --- pictures painted once ----------------------------------------------------------------

/**
 * A picture that is painted into a canvas of its own the first time it is needed at a size and
 * copied from there afterwards, so that gradients, grain and soft shadows cost nothing per frame.
 *
 * @param {function(CanvasRenderingContext2D, number, number, number):void} paint - Receives a context scaled to CSS pixels, the width, the height and the pixel ratio.
 * @return {function(CanvasRenderingContext2D, number, number, number, number, number):void} Draws the picture: context, left, top, width, height, pixel ratio.
 */
export function sprite( paint ) {

	const canvas = document.createElement( 'canvas' ), c = canvas.getContext( '2d' );
	let cw = 0, ch = 0;
	return ( ctx, x, y, w, h, ratio ) => {

		const pw = Math.max( 1, Math.round( w * ratio ) ), ph = Math.max( 1, Math.round( h * ratio ) );
		if ( pw !== cw || ph !== ch ) {

			canvas.width = cw = pw;
			canvas.height = ch = ph;
			c.setTransform( pw / w, 0, 0, ph / h, 0, 0 );
			c.lineCap = c.lineJoin = 'round';
			paint( c, w, h, pw / w );

		}

		ctx.drawImage( canvas, x, y, w, h );

	};

}

// --- projection of many points -----------------------------------------------------------------

const _o = { x: 0, y: 0, z: 0, visible: false }, _e = { x: 0, y: 0, z: 0, visible: false };

/**
 * The mapping from an object's own coordinates to the figure's pixels under an orthographic
 * camera, worked out once a frame so that any number of points can then be placed with a few
 * multiplications each. For a single point, or a perspective camera, use `place`.
 */
export class Projection {

	constructor() {

		this.ox = this.oy = this.xx = this.xy = this.yx = this.yy = this.zx = this.zy = 0;

	}

	/**
	 * @param {{width: number, height: number}} view - The figure, or the part of it the scene is drawn in, as for `place`.
	 * @param {Object3D} object
	 * @param {OrthographicCamera} camera
	 * @return {Projection} This projection.
	 */
	set( view, object, camera ) {

		place( view, object, camera, 0, 0, 0, _o );
		this.ox = _o.x;
		this.oy = _o.y;
		place( view, object, camera, 1, 0, 0, _e );
		this.xx = _e.x - _o.x;
		this.xy = _e.y - _o.y;
		place( view, object, camera, 0, 1, 0, _e );
		this.yx = _e.x - _o.x;
		this.yy = _e.y - _o.y;
		place( view, object, camera, 0, 0, 1, _e );
		this.zx = _e.x - _o.x;
		this.zy = _e.y - _o.y;
		return this;

	}

	/**
	 * @param {number} x
	 * @param {number} y
	 * @param {number} z
	 * @return {number} Distance from the figure's left edge, px.
	 */
	x( x, y, z ) {

		return this.ox + this.xx * x + this.yx * y + this.zx * z;

	}

	/**
	 * @param {number} x
	 * @param {number} y
	 * @param {number} z
	 * @return {number} Distance from the figure's top edge, px.
	 */
	y( x, y, z ) {

		return this.oy + this.xy * x + this.yy * y + this.zy * z;

	}

	/** @return {number} Pixels per unit of length, for lengths that lie square to the line of sight. */
	get scale() {

		return Math.sqrt( ( this.xx * this.xx + this.xy * this.xy + this.yx * this.yx + this.yy * this.yy + this.zx * this.zx + this.zy * this.zy ) / 2 );

	}

}
