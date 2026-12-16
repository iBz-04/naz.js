// Forces and moments: wooden crates pushed about on a sheet of ice, seen from above, and one dropped on the ground.
import { Figure, Handle, palette, shade, withAlpha, font, labelSize, clamp, lerp, hash, sharpstep, smoothstep, smootherstep } from 'naz.js/explain';

const TAU = Math.PI * 2;
const SIDE = 1; // m, the side of a crate
const MASS = 50; // kg
const PUSH = 100; // N, the hardest push a slider gives
const INERTIA = MASS * SIDE * SIDE / 6; // kg m², a square slab about its centre
const TOP_SPEED = 10; // m/s, where the dial ends and a crate is held so that the ice does not strobe
const TOP_SPIN = 7; // rad/s, the same limit for turning
const GRAVITY = 9.8;
const STEP = 1 / 120;
const DASH = [ 5, 5 ], FINE_DASH = [ 2, 4 ], SOLID = [];
const PLANKS = [ '#C6A077', '#CCA77F', '#C19B71', '#C9A47B', '#C39E75', '#CDAA83' ];

// --- colours and text ----------------------------------------------------------

/** '#abc' or '#aabbcc' as '#aabbcc', which is the only form the colour helpers read. */
const hex6 = ( hex ) => hex.length === 4 ? '#' + hex[ 1 ] + hex[ 1 ] + hex[ 2 ] + hex[ 2 ] + hex[ 3 ] + hex[ 3 ] : hex;

let _inks = null;

/**
 * The colours of the chapter, each as a fill, a darker outline and a faint glow.
 *
 * @return {Object<string, {fill: string, ink: string, soft: string}>} red, blue, orange, teal and yellow, plus plain strings paper, text, muted and line.
 */
function inks() {

	if ( _inks ) return _inks;
	const P = palette(), tone = ( hex ) => ( { fill: hex6( hex ), ink: shade( hex6( hex ), 0.58 ), soft: withAlpha( hex6( hex ), 0.2 ) } );
	_inks = {
		red: tone( P.c5 ), blue: tone( P.c3 ), orange: tone( P.c1 ), teal: tone( P.c2 ), yellow: tone( P.c0 ),
		paper: hex6( P.paper ), halo: withAlpha( hex6( P.paper ), 0.8 ), text: hex6( P.text ), muted: hex6( P.muted ), line: withAlpha( hex6( P.ink ), 0.42 )
	};
	return _inks;

}

const _fonts = new Map();

/**
 * Writes a label with a thin halo in the paper colour, without creating anything per call.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} str
 * @param {number} x
 * @param {number} y
 * @param {string} color
 * @param {number} size - px.
 * @param {string} [align='center']
 * @param {number} [alpha=1]
 */
function write( ctx, str, x, y, color, size, align = 'center', alpha = 1 ) {

	if ( alpha <= 0.004 ) return;
	let f = _fonts.get( size );
	if ( f === undefined ) _fonts.set( size, f = font( size, 500 ) );
	const before = ctx.globalAlpha;
	ctx.globalAlpha = before * alpha;
	ctx.font = f;
	ctx.textAlign = align;
	ctx.textBaseline = 'middle';
	ctx.lineJoin = 'round';
	ctx.lineWidth = 4;
	ctx.strokeStyle = inks().halo;
	ctx.strokeText( str, x, y );
	ctx.fillStyle = color;
	ctx.fillText( str, x, y );
	ctx.globalAlpha = before;

}

/**
 * A number with a unit as text that is only rebuilt when the rounded number changes.
 *
 * @param {string} unit - Written after the number, with its own leading space.
 * @param {number} [digits=0] - Decimal places.
 * @param {string} [lead=''] - Written before the number.
 * @return {function(number):string}
 */
function reading( unit, digits = 0, lead = '' ) {

	const scale = Math.pow( 10, digits );
	let last = NaN, str = '';
	return ( value ) => {

		const r = Math.round( value * scale );
		if ( r !== last ) {

			last = r;
			str = lead + ( r / scale ).toFixed( digits ) + unit;

		}

		return str;

	};

}

/**
 * A force times a length as text, such as '52 N × 1.22 m', rebuilt only when either rounded number changes.
 *
 * @return {function(number, number):string} Receives newtons and metres.
 */
function product() {

	let lastF = NaN, lastL = NaN, str = '';
	return ( newtons, metres ) => {

		const F = Math.round( newtons ), L = Math.round( metres * 100 );
		if ( F !== lastF || L !== lastL ) {

			lastF = F;
			lastL = L;
			str = `${ F } N × ${ ( L / 100 ).toFixed( 2 ) } m`;

		}

		return str;

	};

}

// --- pictures painted once and reused ---------------------------------------

/**
 * A picture that is painted into its own canvas the first time it is needed at a size, and
 * copied from there afterwards, so that gradients, grain and soft shadows cost nothing per frame.
 *
 * @param {function(CanvasRenderingContext2D, number, number, number):void} paint - Receives a context scaled to CSS pixels, the width, the height and the pixel ratio.
 * @return {function(CanvasRenderingContext2D, number, number, number, number, number):void} Draws the picture: context, left, top, width, height, pixel ratio.
 */
function sprite( paint ) {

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

/** Traces a rectangle with rounded corners. */
function rounded( c, x, y, w, h, r ) {

	c.beginPath();
	c.moveTo( x + r, y );
	c.arcTo( x + w, y, x + w, y + h, r );
	c.arcTo( x + w, y + h, x, y + h, r );
	c.arcTo( x, y + h, x, y, r );
	c.arcTo( x, y, x + w, y, r );
	c.closePath();

}

/** Fills a rectangle with a shade that is darkest on one edge and gone at the opposite one; (dx, dy) points across it. */
function cast( c, x, y, w, h, dx, dy, alpha ) {

	const g = c.createLinearGradient( dx < 0 ? x + w : x, dy < 0 ? y + h : y, dx > 0 ? x + w : ( dx < 0 ? x : x ), dy > 0 ? y + h : ( dy < 0 ? y : y ) );
	g.addColorStop( 0, `rgba(54,34,16,${ alpha })` );
	g.addColorStop( 1, 'rgba(54,34,16,0)' );
	c.fillStyle = g;
	c.fillRect( x, y, w, h );

}

/** Rubs the ends of a picture out along one axis so that it dissolves instead of stopping. */
function fadeEnds( c, w, h, vertical, start, end ) {

	c.save();
	c.globalCompositeOperation = 'destination-out';
	for ( let side = 0; side < 2; side ++ ) {

		const size = side === 0 ? start : end;
		if ( size <= 0 ) continue;
		const from = side === 0 ? 0 : ( vertical ? h : w ), to = side === 0 ? size : from - size;
		const g = vertical ? c.createLinearGradient( 0, from, 0, to ) : c.createLinearGradient( from, 0, to, 0 );
		for ( let i = 0; i <= 10; i ++ ) g.addColorStop( i / 10, `rgba(0,0,0,${ 1 - smootherstep( 0, 1, i / 10 ) })` );
		c.fillStyle = g;
		if ( vertical ) c.fillRect( 0, Math.min( from, to ), w, size );
		else c.fillRect( Math.min( from, to ), 0, size, h );

	}

	c.restore();

}

/** A nail head. */
function nail( c, x, y, r ) {

	c.fillStyle = 'rgba(58,40,26,0.9)';
	c.beginPath();
	c.arc( x, y, r, 0, TAU );
	c.fill();
	c.fillStyle = 'rgba(255,238,214,0.75)';
	c.beginPath();
	c.arc( x - r * 0.3, y - r * 0.3, r * 0.36, 0, TAU );
	c.fill();

}

/** One board of a crate's frame: shaded across its width, with grain along its length and an inked edge. */
function board( c, x, y, w, h, k, seed ) {

	const upright = h > w, g = upright ? c.createLinearGradient( x, 0, x + w, 0 ) : c.createLinearGradient( 0, y, 0, y + h );
	g.addColorStop( 0, '#E2C095' );
	g.addColorStop( 0.5, '#D8B287' );
	g.addColorStop( 1, '#C99F70' );
	c.fillStyle = g;
	c.fillRect( x, y, w, h );
	c.strokeStyle = 'rgba(120,84,50,0.28)';
	c.lineWidth = Math.max( 0.5, 0.5 * k );
	for ( let j = 0; j < 3; j ++ ) {

		const t = 0.22 + 0.28 * j + 0.1 * ( hash( seed + j * 3.7 ) - 0.5 ), bend = ( hash( seed * 1.9 + j ) - 0.5 ) * 0.22;
		c.beginPath();
		if ( upright ) {

			c.moveTo( x + w * t, y );
			c.quadraticCurveTo( x + w * ( t + bend ), y + h / 2, x + w * t, y + h );

		} else {

			c.moveTo( x, y + h * t );
			c.quadraticCurveTo( x + w / 2, y + h * ( t + bend ), x + w, y + h * t );

		}

		c.stroke();

	}

	c.strokeStyle = 'rgba(92,62,36,0.9)';
	c.lineWidth = Math.max( 0.8, 0.8 * k );
	c.strokeRect( x, y, w, h );

}

/**
 * Paints a crate seen square on: a back of upright planks, a frame of four boards nailed
 * over it and a brace from corner to corner, lit from the upper left.
 *
 * @param {CanvasRenderingContext2D} c
 * @param {number} w - Side, px.
 * @param {number} h
 * @param {number} ratio
 */
function paintCrate( c, w, h, ratio ) {

	const k = w / 100, e = 0.6, b = 13 * k, inner = w - 2 * b;
	rounded( c, e, e, w - 2 * e, w - 2 * e, 2.5 * k );
	c.fillStyle = '#A9835A';
	c.fill();
	c.save();
	c.clip();

	// the back planks
	const pw = inner / PLANKS.length;
	for ( let i = 0; i < PLANKS.length; i ++ ) {

		const x = b + i * pw;
		c.fillStyle = PLANKS[ i ];
		c.fillRect( x, b, pw + 0.5, inner );
		c.strokeStyle = 'rgba(96,66,38,0.2)';
		c.lineWidth = Math.max( 0.5, 0.5 * k );
		for ( let j = 0; j < 3; j ++ ) {

			const gx = x + pw * ( 0.22 + 0.28 * j + 0.12 * ( hash( i * 3.1 + j * 7.7 ) - 0.5 ) ), bend = ( hash( i * 5.3 + j ) - 0.5 ) * pw * 0.3;
			c.beginPath();
			c.moveTo( gx, b );
			c.quadraticCurveTo( gx + bend, w / 2, gx, w - b );
			c.stroke();

		}

		if ( i > 0 ) {

			c.strokeStyle = 'rgba(70,46,24,0.6)';
			c.lineWidth = Math.max( 0.8, 0.9 * k );
			c.beginPath();
			c.moveTo( x, b );
			c.lineTo( x, w - b );
			c.stroke();

		}

	}

	// the frame stands proud of the planks and shades them
	cast( c, b, b, inner, 9 * k, 0, 1, 0.42 );
	cast( c, b, b, 9 * k, inner, 1, 0, 0.36 );
	cast( c, b, w - b - 4 * k, inner, 4 * k, 0, - 1, 0.16 );
	cast( c, w - b - 4 * k, b, 4 * k, inner, - 1, 0, 0.16 );

	// the brace
	c.save();
	c.beginPath();
	c.rect( b, b, inner, inner );
	c.clip();
	const o = 6.2 * k * Math.SQRT1_2, p0 = b - 8 * k, p1 = w - b + 8 * k;
	c.beginPath();
	c.moveTo( p0 + o, p0 - o );
	c.lineTo( p1 + o, p1 - o );
	c.lineTo( p1 - o, p1 + o );
	c.lineTo( p0 - o, p0 + o );
	c.closePath();
	const g = c.createLinearGradient( w / 2 + o, w / 2 - o, w / 2 - o, w / 2 + o );
	g.addColorStop( 0, '#E3C198' );
	g.addColorStop( 1, '#D2AA7C' );
	c.shadowColor = 'rgba(46,28,12,0.5)';
	c.shadowBlur = 3.5 * k * ratio;
	c.shadowOffsetX = 1.2 * k * ratio;
	c.shadowOffsetY = 2.4 * k * ratio;
	c.fillStyle = g;
	c.fill();
	c.shadowColor = 'transparent';
	c.strokeStyle = 'rgba(120,84,50,0.28)';
	c.lineWidth = Math.max( 0.5, 0.5 * k );
	for ( let j = - 1; j <= 1; j ++ ) {

		c.beginPath();
		c.moveTo( p0 + j * o * 0.5, p0 - j * o * 0.5 );
		c.lineTo( p1 + j * o * 0.5, p1 - j * o * 0.5 );
		c.stroke();

	}

	c.strokeStyle = 'rgba(92,62,36,0.9)';
	c.lineWidth = Math.max( 0.8, 0.8 * k );
	c.beginPath();
	c.moveTo( p0 + o, p0 - o );
	c.lineTo( p1 + o, p1 - o );
	c.moveTo( p1 - o, p1 + o );
	c.lineTo( p0 - o, p0 + o );
	c.stroke();
	nail( c, b + 8 * k, b + 8 * k, 1.1 * k );
	nail( c, w - b - 8 * k, w - b - 8 * k, 1.1 * k );
	c.restore();

	// the frame: two uprights the full height, two rails between them
	board( c, b, e, inner, b - e, k, 1 );
	board( c, b, w - b, inner, b - e, k, 2 );
	board( c, e, e, b - e, w - 2 * e, k, 3 );
	board( c, w - b, e, b - e, w - 2 * e, k, 4 );
	for ( let i = 0; i < 2; i ++ ) for ( let j = 0; j < 2; j ++ ) {

		const sx = i === 0 ? 1 : - 1, sy = j === 0 ? 1 : - 1, ox = i === 0 ? 0 : w, oy = j === 0 ? 0 : w;
		nail( c, ox + sx * b * 0.32, oy + sy * b * 0.5, 1.05 * k );
		nail( c, ox + sx * b * 0.7, oy + sy * b * 0.5, 1.05 * k );
		nail( c, ox + sx * ( b + 4.5 * k ), oy + sy * b * 0.3, 1.05 * k );
		nail( c, ox + sx * ( b + 4.5 * k ), oy + sy * b * 0.72, 1.05 * k );

	}

	// light from the upper left
	const light = c.createLinearGradient( 0, 0, w, w );
	light.addColorStop( 0, 'rgba(255,250,240,0.16)' );
	light.addColorStop( 0.5, 'rgba(255,250,240,0)' );
	light.addColorStop( 1, 'rgba(48,26,6,0.13)' );
	c.fillStyle = light;
	c.fillRect( 0, 0, w, w );
	c.restore();
	rounded( c, e, e, w - 2 * e, w - 2 * e, 2.5 * k );
	c.strokeStyle = '#6A4729';
	c.lineWidth = 1.3;
	c.stroke();

}

/**
 * Paints a long plank seen from above, with grain along it and a bolt near each end.
 *
 * @param {CanvasRenderingContext2D} c
 * @param {number} w
 * @param {number} h
 */
function paintPlank( c, w, h ) {

	const e = 0.6, k = h / 34;
	rounded( c, e, e, w - 2 * e, h - 2 * e, 3 * k );
	const g = c.createLinearGradient( 0, 0, 0, h );
	g.addColorStop( 0, '#E4C39A' );
	g.addColorStop( 0.45, '#D8B287' );
	g.addColorStop( 1, '#C49A6B' );
	c.fillStyle = g;
	c.fill();
	c.save();
	c.clip();
	c.lineWidth = Math.max( 0.5, 0.6 * k );
	for ( let j = 0; j < 7; j ++ ) {

		const y = h * ( 0.1 + 0.8 * j / 6 ) + ( hash( j * 2.3 ) - 0.5 ) * 2 * k;
		c.strokeStyle = `rgba(120,84,50,${ 0.16 + 0.2 * hash( j * 4.1 ) })`;
		c.beginPath();
		c.moveTo( 0, y );
		for ( let i = 1; i <= 8; i ++ ) c.quadraticCurveTo( w * ( i - 0.5 ) / 8, y + ( hash( j * 9.7 + i ) - 0.5 ) * 3.4 * k, w * i / 8, y + ( hash( j * 5.9 + i * 1.3 ) - 0.5 ) * 1.6 * k );
		c.stroke();

	}

	// a knot
	for ( let i = 0; i < 2; i ++ ) {

		const kx = w * ( i === 0 ? 0.31 : 0.72 ), ky = h * ( i === 0 ? 0.62 : 0.36 );
		for ( let r = 1; r <= 3; r ++ ) {

			c.strokeStyle = `rgba(104,70,40,${ 0.5 - r * 0.11 })`;
			c.beginPath();
			c.ellipse( kx, ky, r * 2.2 * k, r * 1.1 * k, 0, 0, TAU );
			c.stroke();

		}

	}

	cast( c, 0, h - 7 * k, w, 7 * k, 0, - 1, 0.2 );
	c.restore();
	nail( c, 9 * k, h / 2, 2.4 * k );
	nail( c, w - 9 * k, h / 2, 2.4 * k );
	rounded( c, e, e, w - 2 * e, h - 2 * e, 3 * k );
	c.strokeStyle = '#6A4729';
	c.lineWidth = 1.3;
	c.stroke();

}

/**
 * Paints the soft shadow of a rounded slab that fills the picture except for a margin on
 * every side, which the blur spreads into.
 *
 * @param {number} margin - Fraction of the shorter side left free around the slab.
 * @param {number} [alpha=0.34]
 * @return {function(CanvasRenderingContext2D, number, number, number):void}
 */
function shadowPainter( margin, alpha = 0.34 ) {

	return ( c, w, h, ratio ) => {

		const m = Math.min( w, h ) * margin, far = 4000;
		c.shadowColor = `rgba(40,48,58,${ alpha })`;
		c.shadowBlur = m * 0.62 * ratio;
		c.shadowOffsetX = far * ratio;
		c.fillStyle = '#000';
		rounded( c, m - far, m, w - 2 * m, h - 2 * m, m * 0.2 );
		c.fill();

	};

}

/**
 * A crate with its shadow, ready to be drawn anywhere at any angle.
 *
 * @return {function(CanvasRenderingContext2D, number, number, number, number, number):void} Draws it: context, centre x, centre y, side, angle, pixel ratio.
 */
function crateKit() {

	const body = sprite( paintCrate ), shadow = sprite( shadowPainter( 0.2 ) );
	return ( ctx, x, y, s, angle, ratio ) => {

		const big = Math.round( s / 0.6 );
		ctx.save();
		ctx.translate( x + s * 0.025, y + s * 0.05 );
		ctx.rotate( angle );
		shadow( ctx, - big / 2, - big / 2, big, big, ratio );
		ctx.restore();
		ctx.save();
		ctx.translate( x, y );
		ctx.rotate( angle );
		body( ctx, - s / 2, - s / 2, s, s, ratio );
		ctx.restore();

	};

}

/** Paints one period of the ice: seven metres of pale sheet with scratches, specks and a rule of metre marks. */
function paintIce( c, w, h ) {

	const m = w / 7, g = c.createLinearGradient( 0, 0, 0, h );
	g.addColorStop( 0, '#F1F6F9' );
	g.addColorStop( 1, '#E6EEF3' );
	c.fillStyle = g;
	c.fillRect( 0, 0, w, h );
	for ( let i = 0; i < 64; i ++ ) {

		const x = hash( i * 1.7 + 0.3 ) * w, y = hash( i * 3.1 + 5 ) * h, len = m * ( 0.12 + 0.7 * hash( i * 5.3 ) ), tilt = ( hash( i * 7.7 ) - 0.5 ) * 0.7;
		c.strokeStyle = hash( i * 9.1 ) > 0.45 ? 'rgba(255,255,255,0.95)' : 'rgba(112,146,170,0.16)';
		c.lineWidth = 0.6 + hash( i * 11.3 ) * 0.9;
		for ( let dx = - w; dx <= w; dx += w ) {

			c.beginPath();
			c.moveTo( x + dx, y );
			c.quadraticCurveTo( x + dx + len * 0.5, y + len * tilt * 0.5 + ( hash( i * 2.9 ) - 0.5 ) * 6, x + dx + len * Math.cos( tilt ), y + len * Math.sin( tilt ) );
			c.stroke();

		}

	}

	for ( let i = 0; i < 160; i ++ ) {

		c.fillStyle = hash( i * 4.3 ) > 0.5 ? 'rgba(255,255,255,0.9)' : 'rgba(104,138,162,0.2)';
		c.beginPath();
		c.arc( hash( i * 6.1 + 2 ) * w, hash( i * 8.9 + 1 ) * h, 0.5 + hash( i * 3.3 ) * 1.1, 0, TAU );
		c.fill();

	}

	// the rule: a mark every metre and a shorter one every half
	c.strokeStyle = 'rgba(74,104,128,0.5)';
	for ( let i = 0; i < 14; i ++ ) {

		const x = ( i + 0.5 ) * m / 2, major = i % 2 === 0;
		c.lineWidth = major ? 1.4 : 1;
		c.beginPath();
		c.moveTo( x, h * 0.87 - ( major ? h * 0.035 : h * 0.018 ) );
		c.lineTo( x, h * 0.87 );
		c.stroke();

	}

	fadeEnds( c, w, h, true, h * 0.1, h * 0.1 );

}

/** Paints the mask that dissolves one side of the ice. */
function paintEdge( c, w, h ) {

	const g = c.createLinearGradient( 0, 0, w, 0 );
	for ( let i = 0; i <= 10; i ++ ) g.addColorStop( i / 10, `rgba(0,0,0,${ 1 - smootherstep( 0, 1, i / 10 ) })` );
	c.fillStyle = g;
	c.fillRect( 0, 0, w, h );

}

/**
 * The sheet of ice under a lane of crates, which slides past as the crates travel.
 *
 * @return {function(CanvasRenderingContext2D, Figure, number, number, number, number):void} Draws it: context, figure, top, height, pixels per metre, metres travelled.
 */
function iceLane() {

	const tile = sprite( paintIce ), edge = sprite( paintEdge );
	return ( ctx, f, y, h, s, travelled ) => {

		const W = f.width, r = f.pixelRatio, period = s * 7, ew = Math.round( W * 0.1 );
		let x = - ( ( travelled * s ) % period );
		if ( x > 0 ) x -= period;
		x = Math.round( x * r ) / r;
		for ( ; x < W; x += period ) tile( ctx, x, y, period, h, r );
		ctx.globalCompositeOperation = 'destination-out';
		edge( ctx, 0, y, ew, h, r );
		ctx.save();
		ctx.translate( W, 0 );
		ctx.scale( - 1, 1 );
		edge( ctx, 0, y, ew, h, r );
		ctx.restore();
		ctx.globalCompositeOperation = 'source-over';

	};

}

/** Fills the picture with cast concrete: a flat grey with fine pits and grit. */
function concrete( c, w, h ) {

	const g = c.createLinearGradient( 0, 0, w, h );
	g.addColorStop( 0, '#D3D5D7' );
	g.addColorStop( 1, '#C3C6C9' );
	c.fillStyle = g;
	c.fillRect( 0, 0, w, h );
	const n = Math.round( w * h / 55 );
	for ( let i = 0; i < n; i ++ ) {

		c.fillStyle = hash( i * 4.7 ) > 0.55 ? 'rgba(255,255,255,0.4)' : 'rgba(84,90,96,0.2)';
		c.beginPath();
		c.arc( hash( i * 1.3 + 7 ) * w, hash( i * 2.9 + 3 ) * h, 0.4 + hash( i * 6.7 ) * 0.9, 0, TAU );
		c.fill();

	}

}

/** Paints an upright wall seen from above, inked on both faces and dissolving at its far ends. */
function paintWall( c, w, h ) {

	concrete( c, w, h );
	cast( c, 0, 0, w * 0.3, h, 1, 0, 0.1 );
	c.fillStyle = '#565B60';
	c.fillRect( 0, 0, 1.5, h );
	c.fillStyle = '#7C8287';
	c.fillRect( w - 1.2, 0, 1.2, h );
	fadeEnds( c, w, h, true, h * 0.2, h * 0.2 );

}

/**
 * Draws a force as an arrow with a filled body and an inked outline. Short arrows get a
 * smaller head and a thinner shaft, so that a force fading to nothing shrinks away smoothly.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0 - Tail.
 * @param {number} y0
 * @param {number} x1 - Tip.
 * @param {number} y1
 * @param {{fill: string, ink: string}} tone
 * @param {number} u - Size of one design pixel.
 * @param {number} [scale=1] - Makes the whole arrow lighter or heavier.
 */
function force( ctx, x0, y0, x1, y1, tone, u, scale = 1 ) {

	const dx = x1 - x0, dy = y1 - y0, len = Math.hypot( dx, dy );
	if ( len < 0.6 ) return;
	const k = sharpstep( 0, 30 * u * scale, len ), ux = dx / len, uy = dy / len, px = - uy, py = ux;
	const hw = ( 3 + 8 * k ) * u * scale, sw = ( 1.6 + 2.9 * k ) * u * scale, hl = Math.min( len, ( 5 + 14 * k ) * u * scale );
	const bx = x1 - ux * hl, by = y1 - uy * hl, before = ctx.globalAlpha;
	ctx.globalAlpha = before * sharpstep( 0.6, 3, len );
	ctx.beginPath();
	ctx.moveTo( x0 + px * sw, y0 + py * sw );
	ctx.lineTo( bx + px * sw, by + py * sw );
	ctx.lineTo( bx + px * hw, by + py * hw );
	ctx.lineTo( x1, y1 );
	ctx.lineTo( bx - px * hw, by - py * hw );
	ctx.lineTo( bx - px * sw, by - py * sw );
	ctx.lineTo( x0 - px * sw, y0 - py * sw );
	ctx.closePath();
	ctx.fillStyle = tone.fill;
	ctx.fill();
	ctx.lineJoin = 'miter';
	ctx.lineWidth = 1.25;
	ctx.strokeStyle = tone.ink;
	ctx.stroke();
	ctx.lineJoin = 'round';
	ctx.globalAlpha = before;

}

/** Draws the grip of a draggable arrow: a white bead ringed in the arrow's colour, with a glow that answers the pointer. */
function grip( ctx, handle, tone, u ) {

	const x = handle.x * handle.span, y = handle.y * handle.span, r = ( handle.active ? 8 : handle.hover ? 7.4 : 6.4 ) * Math.max( 0.8, u );
	ctx.fillStyle = tone.soft;
	ctx.beginPath();
	ctx.arc( x, y, r + ( handle.active ? 9 : handle.hover ? 8 : 5 ), 0, TAU );
	ctx.fill();
	ctx.beginPath();
	ctx.arc( x, y, r, 0, TAU );
	ctx.fillStyle = '#fff';
	ctx.fill();
	ctx.lineWidth = 2.6;
	ctx.strokeStyle = tone.fill;
	ctx.stroke();
	ctx.lineWidth = 1;
	ctx.strokeStyle = tone.ink;
	ctx.beginPath();
	ctx.arc( x, y, r + 1.3, 0, TAU );
	ctx.stroke();

}

const GRIP = 0.016; // how far the grip stands off the tail of its arrow, as a fraction of the figure's width

/**
 * The grip on the tail of a straight push whose tip rests on a face: dragging it along the
 * arrow sets how hard the push is, from nothing to full.
 *
 * @param {number} reach - Length of a full push as a fraction of the figure's width.
 * @param {number} dir - 1 for a push to the right, with its tail on the left, and -1 for the opposite.
 * @param {function():number} get - The push now, 0 to 1.
 * @param {function(number):void} set
 * @return {Handle} With `place( f, tipX, y )`, to be called from draw, which returns where the arrow's tail is.
 */
function pushHandle( reach, dir, get, set ) {

	const handle = new Handle( { x: 0, y: 0, limit( p, f ) {

		const W = f.width, v = clamp( ( ( handle.tip - p.x * W ) * dir - GRIP * W ) / ( reach * W ), 0, 1 );
		set( v );
		p.x = ( handle.tip - dir * ( v * reach + GRIP ) * W ) / W;
		p.y = handle.y;
		return p;

	} } );
	handle.tip = 0;
	handle.span = 1;
	handle.place = ( f, tipX, y ) => {

		const W = f.width, tail = tipX - dir * get() * reach * W;
		handle.tip = tipX;
		handle.span = W;
		handle.x = ( tail - dir * GRIP * W ) / W;
		handle.y = y / W;
		return tail;

	};

	return handle;

}

/** Paints the face of a speed dial: a white disc with a soft shadow and a scale, from rest at the lower left or from rest at the top. */
function dialPainter( signed ) {

	return ( c, w, h, ratio ) => {

		const R = w / 2.7, cx = w / 2, cy = w / 2;
		c.shadowColor = 'rgba(30,40,50,0.32)';
		c.shadowBlur = R * 0.34 * ratio;
		c.shadowOffsetY = R * 0.1 * ratio;
		c.fillStyle = '#fff';
		c.beginPath();
		c.arc( cx, cy, R, 0, TAU );
		c.fill();
		c.shadowColor = 'transparent';
		const g = c.createRadialGradient( cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R );
		g.addColorStop( 0, '#FFFFFF' );
		g.addColorStop( 1, '#EEF0F2' );
		c.fillStyle = g;
		c.fill();
		c.strokeStyle = '#70767C';
		c.lineWidth = Math.max( 1, R * 0.045 );
		c.stroke();
		c.strokeStyle = '#3C4044';
		const n = signed ? 20 : 20;
		for ( let i = 0; i <= n; i ++ ) {

			const major = signed ? i % 5 === 0 : i % 2 === 0, a = signed ? - Math.PI / 2 + ( i / n * 2 - 1 ) * 0.7 * Math.PI : 0.8 * Math.PI + i / n * 1.4 * Math.PI;
			c.lineWidth = Math.max( 0.7, R * ( major ? 0.045 : 0.028 ) );
			c.beginPath();
			c.moveTo( cx + Math.cos( a ) * R * ( major ? 0.7 : 0.78 ), cy + Math.sin( a ) * R * ( major ? 0.7 : 0.78 ) );
			c.lineTo( cx + Math.cos( a ) * R * 0.88, cy + Math.sin( a ) * R * 0.88 );
			c.stroke();

		}

	};

}

/**
 * A speed dial with a needle and the speed written over it.
 *
 * @param {boolean} [signed=false] - Rest at the top, with the needle leaning the way the crate travels.
 * @return {function(CanvasRenderingContext2D, Figure, number, number, number, number):void} Draws it: context, figure, centre x, centre y, radius, speed in m/s.
 */
function dial( signed = false ) {

	const face = sprite( dialPainter( signed ) ), speed = reading( ' m/s', 1 );
	return ( ctx, f, x, y, r, v ) => {

		const I = inks(), d = Math.round( r * 2.7 ), left = Math.round( x - d / 2 ), top = Math.round( y - d / 2 ), cx = left + d / 2, cy = top + d / 2;
		face( ctx, left, top, d, d, f.pixelRatio );
		const t = clamp( v / TOP_SPEED, signed ? - 1 : 0, 1 ), a = signed ? - Math.PI / 2 + t * 0.7 * Math.PI : ( 0.8 + t * 1.4 ) * Math.PI;
		const ux = Math.cos( a ), uy = Math.sin( a ), hw = r * 0.075;
		ctx.beginPath();
		ctx.moveTo( cx + ux * r * 0.8, cy + uy * r * 0.8 );
		ctx.lineTo( cx - uy * hw - ux * r * 0.2, cy + ux * hw - uy * r * 0.2 );
		ctx.lineTo( cx + uy * hw - ux * r * 0.2, cy - ux * hw - uy * r * 0.2 );
		ctx.closePath();
		ctx.fillStyle = I.orange.fill;
		ctx.fill();
		ctx.lineWidth = 1;
		ctx.strokeStyle = I.orange.ink;
		ctx.stroke();
		ctx.fillStyle = '#33373B';
		ctx.beginPath();
		ctx.arc( cx, cy, r * 0.11, 0, TAU );
		ctx.fill();
		const size = labelSize( 15 );
		write( ctx, speed( Math.abs( v ) ), cx, cy - r - size * 0.9, I.muted, size );

	};

}

/** Draws the mark of a centre of mass: a ringed disc in black and white quarters, which turns with its body. */
function centreMark( ctx, x, y, r, angle ) {

	ctx.beginPath();
	ctx.arc( x, y, r, 0, TAU );
	ctx.fillStyle = '#fff';
	ctx.fill();
	ctx.fillStyle = '#16181A';
	for ( let q = 0; q < 2; q ++ ) {

		ctx.beginPath();
		ctx.moveTo( x, y );
		ctx.arc( x, y, r, angle + q * Math.PI, angle + q * Math.PI + Math.PI / 2 );
		ctx.closePath();
		ctx.fill();

	}

	ctx.beginPath();
	ctx.arc( x, y, r, 0, TAU );
	ctx.lineWidth = 1.5;
	ctx.strokeStyle = '#16181A';
	ctx.stroke();

}

/** Strokes a straight line, dashed if a pattern is given. */
function rule( ctx, x0, y0, x1, y1, color, width, dash = SOLID ) {

	ctx.beginPath();
	ctx.moveTo( x0, y0 );
	ctx.lineTo( x1, y1 );
	ctx.setLineDash( dash );
	ctx.lineWidth = width;
	ctx.strokeStyle = color;
	ctx.stroke();
	ctx.setLineDash( SOLID );

}

/**
 * Draws a torque as an arrow bent round a centre, starting at the top and sweeping further the larger it is.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {number} amount - -1 to 1; positive sweeps clockwise.
 * @param {{fill: string, ink: string}} tone
 * @param {number} u
 */
function turnArrow( ctx, x, y, r, amount, tone, u ) {

	const mag = Math.abs( amount );
	if ( mag < 0.004 ) return;
	const dir = amount > 0 ? 1 : - 1, k = sharpstep( 0, 0.16, mag ), a0 = - Math.PI / 2, a1 = a0 + dir * mag * Math.PI * 1.25;
	const hl = ( 4 + 12 * k ) * u, hw = ( 3 + 7 * k ) * u, sw = ( 3 + 5 * k ) * u, back = dir * hl / r, before = ctx.globalAlpha;
	const ex = x + Math.cos( a1 ) * r, ey = y + Math.sin( a1 ) * r, tx = - Math.sin( a1 ) * dir, ty = Math.cos( a1 ) * dir;
	ctx.globalAlpha = before * sharpstep( 0.004, 0.03, mag );
	ctx.lineCap = 'butt';
	for ( let pass = 0; pass < 2; pass ++ ) {

		ctx.beginPath();
		ctx.arc( x, y, r, a0, a1 - back * 0.7, dir < 0 );
		ctx.lineWidth = pass === 0 ? sw + 2.5 : sw;
		ctx.strokeStyle = pass === 0 ? tone.ink : tone.fill;
		if ( Math.abs( a1 - a0 ) > Math.abs( back ) * 0.7 ) ctx.stroke();
		ctx.beginPath();
		ctx.moveTo( ex, ey );
		ctx.lineTo( ex - tx * hl + Math.cos( a1 ) * hw, ey - ty * hl + Math.sin( a1 ) * hw );
		ctx.lineTo( ex - tx * hl - Math.cos( a1 ) * hw, ey - ty * hl - Math.sin( a1 ) * hw );
		ctx.closePath();
		if ( pass === 0 ) {

			ctx.lineWidth = 2.5;
			ctx.lineJoin = 'miter';
			ctx.strokeStyle = tone.ink;
			ctx.stroke();
			ctx.lineJoin = 'round';

		} else {

			ctx.fillStyle = tone.fill;
			ctx.fill();

		}

	}

	ctx.lineCap = 'round';
	ctx.globalAlpha = before;

}

/**
 * Where a level line first meets a unit square that has been turned about its centre.
 *
 * @param {number} d - Height of the line below the centre, in sides.
 * @param {number} angle - How far the square has turned, clockwise on screen.
 * @return {number} Distance of the meeting point to the right of the centre, in sides (negative: to the left).
 */
function enter( d, angle ) {

	const c = Math.cos( angle ), s = Math.sin( angle );
	let t0 = - Infinity;
	if ( Math.abs( c ) > 1e-9 ) t0 = Math.max( t0, Math.min( ( - 0.5 - d * s ) / c, ( 0.5 - d * s ) / c ) );
	if ( Math.abs( s ) > 1e-9 ) t0 = Math.max( t0, Math.min( ( d * c - 0.5 ) / s, ( d * c + 0.5 ) / s ) );
	return t0;

}

/** Snaps the centre of a square of side `s` so that its edges fall on whole pixels. */
const snap = ( x, s ) => Math.round( x - s / 2 ) + s / 2;

// --- the figures --------------------------------------------------------------

export const figures = [
	{
		id: 'force-push',
		title: 'A push on a crate',
		text: 'A wooden crate rests on a sheet of ice so smooth that nothing rubs against it, and when you drag the <span class="naz-c5">red arrow</span> or move the slider to push on it, the dial shows its speed climbing for as long as the push lasts and then holding steady once the push is taken away.',
		controls: [ 'slider' ],
		build( container, forceEl ) {

			const I = inks(), crate = crateKit(), ice = iceLane(), gauge = dial(), newtons = reading( ' N' );
			const body = { x: 0, v: 0 };
			let slider = null;
			const handle = pushHandle( 0.2, 1, () => fig.params.force, ( v ) => {

				fig.params.force = v;
				slider.set( v, true );

			} );
			const fig = new Figure( container, {
				aspect: 10 / 3,
				simulated: true,
				resettable: true,
				fixedStep: STEP,
				label: 'A crate on ice pushed by a force, with a dial showing its speed',
				params: { force: 0 },
				settled: ( f ) => f.params.force === 0 && body.v === 0,
				reset( f ) {

					body.x = body.v = 0;
					f.params.force = 0;
					slider.set( 0, true );

				},
				step( f, h ) {

					body.v = Math.min( TOP_SPEED, body.v + f.params.force * PUSH / MASS * h );
					body.x += body.v * h;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, s = Math.round( W * 0.15 ), cx = snap( W * 0.47, s ), cy = snap( H * 0.5, s ), F = f.params.force;
					ice( ctx, f, 0, H, s, body.x );
					crate( ctx, cx, cy, s, 0, f.pixelRatio );
					const tip = cx - s / 2, tail = handle.place( f, tip, cy );
					force( ctx, tail, cy, tip, cy, I.red, u );
					grip( ctx, handle, I.red, u );
					write( ctx, newtons( F * PUSH ), ( tail + tip ) / 2, cy - 24 * u, I.red.fill, labelSize( 16 ), 'center', smoothstep( 0.08, 0.22, F ) );
					gauge( ctx, f, W * 0.84, cy - W * 0.026, W * 0.052, body.v );

				}
			} );
			slider = fig.slider( forceEl, 'force', { label: 'Pushing force', color: I.red.fill, format: ( t ) => `${ Math.round( t * PUSH ) } newtons` } );
			fig.addHandle( handle );
			return fig;

		}
	},
	{
		id: 'force-mass',
		title: 'The same push on less mass',
		text: 'The same <span class="naz-c5">push</span> is given to a crate and to a smaller one with half its mass, and the lighter crate gains speed twice as quickly, because the change in speed that a force produces is shared out over all the mass it has to move.',
		controls: [ 'slider' ],
		build( container, forceEl ) {

			const I = inks(), big = crateKit(), small = crateKit(), iceA = iceLane(), iceB = iceLane(), gaugeA = dial(), gaugeB = dial(), newtons = reading( ' N' );
			const a = { x: 0, v: 0 }, b = { x: 0, v: 0 };
			let slider = null;
			const set = ( v ) => {

				fig.params.force = v;
				slider.set( v, true );

			};

			const get = () => fig.params.force, handleA = pushHandle( 0.2, 1, get, set ), handleB = pushHandle( 0.2, 1, get, set );
			const fig = new Figure( container, {
				aspect: 10 / 6,
				simulated: true,
				resettable: true,
				fixedStep: STEP,
				label: 'A crate and a smaller crate of half the mass pushed by the same force, each with a dial showing its speed',
				params: { force: 0 },
				settled: ( f ) => f.params.force === 0 && a.v === 0,
				reset( f ) {

					a.x = a.v = b.x = b.v = 0;
					f.params.force = 0;
					slider.set( 0, true );

				},
				step( f, h ) {

					const F = f.params.force * PUSH;
					a.v = Math.min( TOP_SPEED, a.v + F / MASS * h );
					a.x += a.v * h;
					b.v = Math.min( TOP_SPEED, b.v + F / ( MASS / 2 ) * h );
					b.x += b.v * h;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, s = Math.round( W * 0.15 ), s2 = Math.round( s * Math.SQRT1_2 ), half = Math.round( H / 2 ), F = f.params.force, size = labelSize( 16 );
					for ( let lane = 0; lane < 2; lane ++ ) {

						const side = lane === 0 ? s : s2, body = lane === 0 ? a : b, handle = lane === 0 ? handleA : handleB;
						const cx = snap( W * 0.47, side ), cy = snap( half * ( lane + 0.5 ), side );
						( lane === 0 ? iceA : iceB )( ctx, f, lane * half, half, s, body.x );
						( lane === 0 ? big : small )( ctx, cx, cy, side, 0, f.pixelRatio );
						const tip = cx - side / 2, tail = handle.place( f, tip, cy );
						force( ctx, tail, cy, tip, cy, I.red, u );
						grip( ctx, handle, I.red, u );
						write( ctx, newtons( F * PUSH ), ( tail + tip ) / 2, cy - 24 * u, I.red.fill, size, 'center', smoothstep( 0.08, 0.22, F ) );
						write( ctx, lane === 0 ? '50 kg' : '25 kg', cx + side / 2 + 12 * u, cy, I.muted, size, 'left' );
						( lane === 0 ? gaugeA : gaugeB )( ctx, f, W * 0.84, cy - W * 0.026, W * 0.052, body.v );

					}

					rule( ctx, W * 0.06, half, W * 0.94, half, I.line, 1, DASH );

				}
			} );
			slider = fig.slider( forceEl, 'force', { label: 'Pushing force', color: I.red.fill, format: ( t ) => `${ Math.round( t * PUSH ) } newtons` } );
			fig.addHandle( handleA );
			fig.addHandle( handleB );
			return fig;

		}
	},
	{
		id: 'force-opposed',
		title: 'Two forces against each other',
		text: 'Here a <span class="naz-c5">push from the left</span> meets a <span class="naz-c3">push from the right</span>, the slider shifts strength from one to the other before springing back to the middle, and only the <span class="naz-c0">difference between them</span> changes the speed of the crate, which keeps whatever speed it has while the two are equal.',
		controls: [ 'slider' ],
		build( container, balanceEl ) {

			const I = inks(), crate = crateKit(), ice = iceLane(), gauge = dial( true ), redN = reading( ' N' ), blueN = reading( ' N' ), netN = reading( ' N', 0, 'net ' );
			const body = { x: 0, v: 0 }, spring = { held: false, from: 0.5, since: 1, expected: 0.5 };
			let slider = null;
			const handleRed = pushHandle( 0.2, 1, () => fig.params.balance, ( v ) => slider.set( v ) );
			const handleBlue = pushHandle( 0.2, - 1, () => 1 - fig.params.balance, ( v ) => slider.set( 1 - v ) );
			const fig = new Figure( container, {
				aspect: 10 / 3,
				simulated: true,
				resettable: true,
				fixedStep: STEP,
				label: 'A crate on ice pushed from both sides, with the net force and a dial showing its speed',
				params: { balance: 0.5 },
				settled: ( f ) => f.params.balance === 0.5 && body.v === 0 && ! spring.held,
				reset() {

					body.x = body.v = 0;
					spring.from = 0.5;
					slider.set( 0.5 );

				},
				step( f, h ) {

					body.v = clamp( body.v + ( f.params.balance * 2 - 1 ) * PUSH / MASS * h, - TOP_SPEED, TOP_SPEED );
					body.x += body.v * h;

				},
				update( f, dt ) {

					// the slider is let go: it eases back to the middle, where the two pushes are equal
					if ( slider.dragging || handleRed.active || handleBlue.active ) {

						spring.held = true;
						return;

					}

					if ( spring.held || f.params.balance !== spring.expected ) {

						spring.held = false;
						spring.from = f.params.balance;
						spring.since = 0;

					}

					spring.since += dt;
					spring.expected = lerp( spring.from, 0.5, smoothstep( 0, 0.15, spring.since ) );
					slider.set( spring.expected );

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, s = Math.round( W * 0.15 ), cx = snap( W * 0.42, s ), cy = snap( H * 0.54, s ), b = f.params.balance, size = labelSize( 16 );
					ice( ctx, f, 0, H, s, body.x );
					crate( ctx, cx, cy, s, 0, f.pixelRatio );
					const tipR = cx - s / 2, tailR = handleRed.place( f, tipR, cy ), tipB = cx + s / 2, tailB = handleBlue.place( f, tipB, cy );
					force( ctx, tailR, cy, tipR, cy, I.red, u );
					force( ctx, tailB, cy, tipB, cy, I.blue, u );
					grip( ctx, handleRed, I.red, u );
					grip( ctx, handleBlue, I.blue, u );
					write( ctx, redN( b * PUSH ), ( tailR + tipR ) / 2, cy + 25 * u, I.red.fill, size, 'center', smoothstep( 0.08, 0.22, b ) );
					write( ctx, blueN( ( 1 - b ) * PUSH ), ( tailB + tipB ) / 2, cy + 25 * u, I.blue.fill, size, 'center', smoothstep( 0.08, 0.22, 1 - b ) );
					const net = b * 2 - 1, ny = cy - s / 2 - 17 * u, shown = smoothstep( 0.02, 0.1, Math.abs( net ) );
					force( ctx, cx - net * W * 0.1, ny, cx + net * W * 0.1, ny, I.yellow, u, 0.8 );
					write( ctx, netN( Math.abs( net ) * PUSH ), cx + ( net > 0 ? - 1 : 1 ) * ( Math.abs( net ) * W * 0.1 + 8 * u ), ny, I.yellow.ink, size, net > 0 ? 'right' : 'left', shown );
					gauge( ctx, f, W * 0.84, cy - W * 0.026, W * 0.052, body.v );

				}
			} );
			slider = fig.slider( balanceEl, 'balance', { label: 'Balance between the two pushes', color: I.red.fill, format: ( t ) => `${ Math.round( t * PUSH ) } newtons from the left, ${ Math.round( ( 1 - t ) * PUSH ) } from the right` } );
			fig.addHandle( handleRed );
			fig.addHandle( handleBlue );
			return fig;

		}
	},
	{
		id: 'force-wall',
		title: 'A wall in the way',
		text: 'A crate pushed against a wall stays where it is, which can only mean that the wall <span class="naz-c3">pushes back</span> on it exactly as hard as the <span class="naz-c5">push</span> you choose.',
		controls: [ 'slider' ],
		build( container, forceEl ) {

			const I = inks(), crate = crateKit(), ice = iceLane(), wall = sprite( paintWall ), redN = reading( ' N' );
			let slider = null;
			const handle = pushHandle( 0.2, 1, () => fig.params.force, ( v ) => {

				fig.params.force = v;
				slider.set( v, true );

			} );
			const fig = new Figure( container, {
				aspect: 10 / 3,
				label: 'A crate pushed against a wall, which pushes back equally',
				params: { force: 0 },
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, s = Math.round( W * 0.15 ), cx = snap( W * 0.44, s ), cy = snap( H * 0.5, s ), F = f.params.force, size = labelSize( 16 );
					ice( ctx, f, 0, H, s, 0 );
					wall( ctx, cx + s / 2, 0, Math.round( W * 0.075 ), H, f.pixelRatio );
					crate( ctx, cx, cy, s, 0, f.pixelRatio );
					const tip = cx - s / 2, tail = handle.place( f, tip, cy ), face = cx + s / 2, shown = smoothstep( 0.08, 0.22, F );
					force( ctx, tail, cy, tip, cy, I.red, u );
					force( ctx, face + F * W * 0.2, cy, face, cy, I.blue, u );
					grip( ctx, handle, I.red, u );
					write( ctx, redN( F * PUSH ), ( tail + tip ) / 2, cy - 24 * u, I.red.fill, size, 'center', shown );
					write( ctx, redN( F * PUSH ), face + F * W * 0.1, cy - 24 * u, I.blue.fill, size, 'center', shown );

				}
			} );
			slider = fig.slider( forceEl, 'force', { label: 'Pushing force', color: I.red.fill, format: ( t ) => `${ Math.round( t * PUSH ) } newtons` } );
			fig.addHandle( handle );
			return fig;

		}
	},
	{
		id: 'force-pair',
		title: 'Forces in pairs',
		text: 'Forces always come in pairs, so while the wall <span class="naz-c3">pushes on the crate</span>, the crate <span class="naz-c1">pushes on the wall</span> just as hard in the opposite direction, and each arrow is drawn over the body that does the pushing with its point on the body being pushed.',
		controls: [ 'slider' ],
		build( container, forceEl ) {

			const I = inks(), crate = crateKit(), ice = iceLane(), wall = sprite( paintWall );
			let slider = null;
			const handle = pushHandle( 0.2, 1, () => fig.params.force, ( v ) => {

				fig.params.force = v;
				slider.set( v, true );

			} );
			const fig = new Figure( container, {
				aspect: 10 / 3,
				label: 'A crate pushed against a wall, showing the force of the crate on the wall and of the wall on the crate',
				params: { force: 0 },
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, s = Math.round( W * 0.15 ), cx = snap( W * 0.44, s ), cy = snap( H * 0.5, s ), F = f.params.force, size = labelSize( 16 );
					ice( ctx, f, 0, H, s, 0 );
					wall( ctx, cx + s / 2, 0, Math.round( W * 0.075 ), H, f.pixelRatio );
					crate( ctx, cx, cy, s, 0, f.pixelRatio );
					const tip = cx - s / 2, tail = handle.place( f, tip, cy ), face = cx + s / 2, row = s * 0.27, shown = smoothstep( 0.2, 0.4, F );
					force( ctx, tail, cy, tip, cy, I.red, u );
					force( ctx, face - F * W * 0.13, cy - row, face, cy - row, I.orange, u );
					force( ctx, face + F * W * 0.13, cy + row, face, cy + row, I.blue, u );
					grip( ctx, handle, I.red, u );
					write( ctx, 'on the wall', face + 12 * u + W * 0.075, cy - row, I.orange.fill, size, 'left', shown );
					write( ctx, 'on the crate', face + F * W * 0.13 + 10 * u, cy + row, I.blue.fill, size, 'left', shown );

				}
			} );
			slider = fig.slider( forceEl, 'force', { label: 'Pushing force', color: I.red.fill, format: ( t ) => `${ Math.round( t * PUSH ) } newtons` } );
			fig.addHandle( handle );
			return fig;

		}
	},
	{
		id: 'force-anchor',
		title: 'What holds the wall',
		text: 'Pulling the two bodies apart shows what acts on each of them, the crate squeezed between the <span class="naz-c5">push</span> and the <span class="naz-c3">wall</span>, and the wall squeezed between the <span class="naz-c1">crate</span> and the <span class="naz-c2">ground it is anchored to</span>, with each pair cancelling so that neither body moves.',
		controls: [ 'slider' ],
		build( container, forceEl ) {

			const I = inks(), crate = crateKit(), ice = iceLane(), wall = sprite( paintWall );
			let slider = null;
			const handle = pushHandle( 0.12, 1, () => fig.params.force, ( v ) => {

				fig.params.force = v;
				slider.set( v, true );

			} );
			const fig = new Figure( container, {
				aspect: 10 / 3,
				label: 'The crate and the wall drawn apart, each with the two forces that act on it',
				params: { force: 0 },
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, s = Math.round( W * 0.15 ), cx = snap( W * 0.29, s ), cy = snap( H * 0.5, s ), F = f.params.force, size = labelSize( 16 );
					const len = F * W * 0.12, wx = Math.round( W * 0.635 ), ww = Math.round( W * 0.075 ), shown = smoothstep( 0.3, 0.55, F ), ly = cy + 26 * u;
					ice( ctx, f, 0, H, s, 0 );
					wall( ctx, wx, 0, ww, H, f.pixelRatio );
					crate( ctx, cx, cy, s, 0, f.pixelRatio );
					// the faces that touch, joined to show they belong together
					rule( ctx, cx + s / 2 + 4, cy - s * 0.36, wx - 4, cy - s * 0.36, I.line, 1, FINE_DASH );
					rule( ctx, cx + s / 2 + 4, cy + s * 0.36, wx - 4, cy + s * 0.36, I.line, 1, FINE_DASH );
					const tip = cx - s / 2, tail = handle.place( f, tip, cy ), face = cx + s / 2;
					force( ctx, tail, cy, tip, cy, I.red, u );
					force( ctx, face + len, cy, face, cy, I.blue, u );
					force( ctx, wx - len, cy, wx, cy, I.orange, u );
					force( ctx, wx + ww + len, cy, wx + ww, cy, I.teal, u );
					grip( ctx, handle, I.red, u );
					write( ctx, 'push', tip - len / 2, ly, I.red.fill, size, 'center', shown );
					write( ctx, 'wall', face + len / 2, ly, I.blue.fill, size, 'center', shown );
					write( ctx, 'crate', wx - len / 2, ly, I.orange.fill, size, 'center', shown );
					write( ctx, 'ground', wx + ww + len / 2, ly, I.teal.fill, size, 'center', shown );

				}
			} );
			slider = fig.slider( forceEl, 'force', { label: 'Pushing force', color: I.red.fill, format: ( t ) => `${ Math.round( t * PUSH ) } newtons` } );
			fig.addHandle( handle );
			return fig;

		}
	},
	{
		id: 'force-spring',
		title: 'How the wall knows',
		text: 'The wall finds the right strength by giving way, because the crate squeezes the rows of atoms in its surface together like tiny springs until they <span class="naz-c3">push back</span> as hard as the <span class="naz-c5">push</span>, a movement far too small to see without the magnified view on the right.',
		controls: [ 'slider' ],
		build( container, forceEl ) {

			const I = inks(), crate = crateKit(), ice = iceLane(), wall = sprite( paintWall );
			const OMEGA = 11, ZETA = 0.5, DRAG = 9; // rad/s and damping ratio of the crate on the wall's surface, and the drag that settles a crate that has bounced clear
			const COLS = 9, ROWS = 11, DEEP = 6; // atoms drawn, and how many columns share the squeeze
			const body = { x: 0, v: 0, n: 0 }; // sinking into the wall as a fraction of the sinking under a full push, its rate, and the wall's push as a fraction of a full push
			const squeezed = [];
			for ( let i = 0; i <= 8; i ++ ) {

				const t = i / 8, mix = ( a, b ) => Math.round( lerp( a, b, t ) ), blue = parseInt( I.blue.fill.slice( 1 ), 16 );
				squeezed.push( `rgb(${ mix( 150, ( blue >> 16 ) & 255 ) },${ mix( 156, ( blue >> 8 ) & 255 ) },${ mix( 162, blue & 255 ) })` );

			}

			let slider = null;
			const handle = pushHandle( 0.15, 1, () => fig.params.force, ( v ) => {

				fig.params.force = v;
				slider.set( v, true );

			} );
			const fig = new Figure( container, {
				aspect: 10 / 3,
				simulated: true,
				fixedStep: STEP,
				label: 'A crate pushed into a wall, with a magnified view of the wall being squeezed where they touch',
				params: { force: 0 },
				settled: ( f ) => Math.abs( body.v ) < 1e-4 && Math.abs( body.n - f.params.force ) < 1e-4,
				step( f, h ) {

					for ( let i = 0; i < 4; i ++ ) {

						const hh = h / 4;
						body.n = body.x > 0 ? Math.max( 0, body.x + 2 * ZETA / OMEGA * body.v ) : 0;
						body.v += ( OMEGA * OMEGA * ( f.params.force - body.n ) - ( body.x > 0 ? 0 : DRAG * body.v ) ) * hh;
						body.x += body.v * hh;

					}

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, s = Math.round( W * 0.15 ), cx = snap( W * 0.3, s ), cy = snap( H * 0.5, s ), F = f.params.force;
					const face = cx + s / 2, ix = W * 0.8, iy = H * 0.5, R = H * 0.42, r0 = 9 * u;
					ice( ctx, f, 0, H, s, 0 );
					wall( ctx, face, 0, Math.round( W * 0.075 ), H, f.pixelRatio );
					crate( ctx, cx, cy, s, 0, f.pixelRatio );
					const tip = cx - s / 2, tail = handle.place( f, tip, cy );
					force( ctx, tail, cy, tip, cy, I.red, u );
					force( ctx, face + body.n * W * 0.15, cy, face, cy, I.blue, u );
					grip( ctx, handle, I.red, u );

					// the lens: a small ring where the bodies touch, joined to the large one by the two lines that touch both
					const zy = cy + s * 0.3, dx = ix - face, dy = iy - zy, dist = Math.hypot( dx, dy ), base = Math.atan2( dy, dx ), open = Math.acos( ( r0 - R ) / dist );
					for ( let side = - 1; side <= 1; side += 2 ) {

						const a = base + side * open;
						rule( ctx, face + Math.cos( a ) * r0, zy + Math.sin( a ) * r0, ix + Math.cos( a ) * R, iy + Math.sin( a ) * R, I.line, 1, FINE_DASH );

					}

					ctx.beginPath();
					ctx.arc( face, zy, r0, 0, TAU );
					ctx.lineWidth = 1.2;
					ctx.strokeStyle = '#4A4F54';
					ctx.stroke();

					ctx.save();
					ctx.beginPath();
					ctx.arc( ix, iy, R, 0, TAU );
					ctx.fillStyle = '#E4E6E8';
					ctx.fill();
					ctx.clip();
					const pitch = R * 2 / ( ROWS - 1.5 ), rest = ix - R * 0.3, sink = body.x * pitch * 1.5, edge = rest + sink, strain = clamp( sink / ( DEEP * pitch ), 0, 1 );
					// the atoms of the wall, the nearest columns crowded together by the crate
					for ( let pass = 0; pass < 2; pass ++ ) for ( let j = 0; j < COLS; j ++ ) {

						const x = rest + ( j + 0.5 ) * pitch + Math.max( 0, sink ) * Math.max( 0, 1 - ( j + 0.5 ) / DEEP ), next = rest + ( j + 1.5 ) * pitch + Math.max( 0, sink ) * Math.max( 0, 1 - ( j + 1.5 ) / DEEP );
						const tone = squeezed[ j < DEEP ? Math.round( clamp( strain * 4.5, 0, 1 ) * 8 ) : 0 ];
						for ( let i = 0; i < ROWS; i ++ ) {

							const y = iy + ( i - ( ROWS - 1 ) / 2 ) * pitch;
							if ( pass === 0 ) {

								ctx.beginPath();
								ctx.moveTo( x, y );
								ctx.lineTo( next, y );
								ctx.moveTo( x, y );
								ctx.lineTo( x, y + pitch );
								ctx.lineWidth = Math.max( 1, pitch * 0.11 );
								ctx.strokeStyle = tone;
								ctx.stroke();

							} else {

								ctx.beginPath();
								ctx.arc( x, y, pitch * 0.27, 0, TAU );
								ctx.fillStyle = tone;
								ctx.fill();
								ctx.lineWidth = 1;
								ctx.strokeStyle = 'rgba(40,46,52,0.55)';
								ctx.stroke();
								ctx.beginPath();
								ctx.arc( x - pitch * 0.08, y - pitch * 0.08, pitch * 0.08, 0, TAU );
								ctx.fillStyle = 'rgba(255,255,255,0.6)';
								ctx.fill();

							}

						}

					}

					// the edge of the crate
					ctx.fillStyle = '#D6B085';
					ctx.fillRect( ix - R - 2, iy - R - 2, edge - ( ix - R - 2 ), R * 2 + 4 );
					ctx.lineWidth = 1;
					ctx.strokeStyle = 'rgba(120,84,50,0.3)';
					for ( let j = 0; j < 9; j ++ ) {

						const gx = edge - R * ( 0.07 + j * 0.085 + hash( j * 3.3 ) * 0.03 );
						ctx.beginPath();
						ctx.moveTo( gx, iy - R );
						ctx.quadraticCurveTo( gx + ( hash( j * 7.1 ) - 0.5 ) * R * 0.1, iy, gx, iy + R );
						ctx.stroke();

					}

					rule( ctx, edge, iy - R, edge, iy + R, '#6A4729', 2 );
					ctx.restore();
					ctx.beginPath();
					ctx.arc( ix, iy, R, 0, TAU );
					ctx.lineWidth = 1.6;
					ctx.strokeStyle = '#4A4F54';
					ctx.stroke();
					// the two forces again, on the magnified edge
					force( ctx, edge - R * 0.12 - F * R * 0.5, iy - R * 0.3, edge - R * 0.12, iy - R * 0.3, I.red, u, 0.8 );
					force( ctx, edge + R * 0.12 + body.n * R * 0.5, iy + R * 0.3, edge + R * 0.12, iy + R * 0.3, I.blue, u, 0.8 );

				}
			} );
			slider = fig.slider( forceEl, 'force', { label: 'Pushing force', color: I.red.fill, format: ( t ) => `${ Math.round( t * PUSH ) } newtons` } );
			fig.addHandle( handle );
			return fig;

		}
	},
	{
		id: 'force-corner',
		title: 'Forces that add to nothing',
		text: 'In a corner a <span class="naz-c5">slanted push</span>, which you can drag to any angle, is answered by <span class="naz-c3">one wall</span> and by <span class="naz-c2">the other</span>, and laying the three arrows tip to tail on the right leads back to the starting point, which is how forces in different directions add up to nothing.',
		controls: [ 'slider' ],
		build( container, forceEl ) {

			const I = inks(), crate = crateKit(), ice = iceLane(), redN = reading( ' N' ), blueN = reading( ' N' ), tealN = reading( ' N' );
			const REACH = 0.1, SUM = 0.2; // length of a full push beside the crate and in the sum, as fractions of the width
			const corner = sprite( ( c, w, h ) => {

				// an upright wall on the right and a level one along the bottom, cast as one piece
				const t = Math.round( h * 0.23 );
				c.save();
				c.beginPath();
				c.rect( w - t, 0, t, h );
				c.rect( 0, h - t, w, t );
				c.clip();
				concrete( c, w, h );
				c.restore();
				c.fillStyle = '#565B60';
				c.fillRect( w - t - 0.2, 0, 1.5, h - t );
				c.fillRect( 0, h - t - 0.2, w - t, 1.5 );
				c.fillStyle = '#7C8287';
				c.fillRect( w - 1.2, 0, 1.2, h );
				c.fillRect( 0, h - 1.2, w, 1.2 );
				fadeEnds( c, w, h, true, h * 0.22, 0 );
				fadeEnds( c, w, h, false, w * 0.22, 0 );

			} );
			let slider = null;
			const handle = new Handle( { x: 0, y: 0, limit( p, f ) {

				const W = f.width, s = handle.side, ex = Math.max( 1e-3, handle.cx - p.x * W ), ey = Math.max( 1e-3, handle.cy - p.y * W );
				const angle = Math.atan2( ey, ex ), edge = s / 2 / Math.max( Math.cos( angle ), Math.sin( angle ) );
				const v = clamp( ( Math.hypot( ex, ey ) - edge - GRIP * W ) / ( REACH * W ), 0, 1 );
				f.params.angle = angle;
				f.params.force = v;
				slider.set( v, true );
				return p;

			} } );
			const fig = new Figure( container, {
				aspect: 2.3,
				label: 'A crate pushed into a corner at an angle, and the three forces on it laid tip to tail into a closed triangle',
				params: { force: 0, angle: 0.6 },
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, s = Math.round( W * 0.15 ), cx = snap( W * 0.3, s ), cy = snap( H * 0.5, s ), F = f.params.force, size = labelSize( 16 );
					const c = Math.cos( f.params.angle ), sn = Math.sin( f.params.angle ), t = Math.round( W * 0.075 ), left = Math.round( W * 0.03 ), top = Math.round( H * 0.04 );
					ice( ctx, f, 0, H, s, 0 );
					corner( ctx, left, top, cx + s / 2 + t - left, cy + s / 2 + t - top, f.pixelRatio );
					crate( ctx, cx, cy, s, 0, f.pixelRatio );

					// the push points at the centre, so that it turns nothing, and each wall answers one part of it
					const edge = s / 2 / Math.max( c, sn ), tx = cx - c * edge, ty = cy - sn * edge, len = F * REACH * W;
					force( ctx, tx - c * len, ty - sn * len, tx, ty, I.red, u );
					force( ctx, cx + s / 2 + len * c, cy, cx + s / 2, cy, I.blue, u );
					force( ctx, cx, cy + s / 2 + len * sn, cx, cy + s / 2, I.teal, u );
					handle.cx = cx;
					handle.cy = cy;
					handle.side = s;
					handle.span = W;
					handle.x = ( tx - c * ( len + GRIP * W ) ) / W;
					handle.y = ( ty - sn * ( len + GRIP * W ) ) / W;
					grip( ctx, handle, I.red, u );

					// the same three arrows, each starting where the last one ends
					rule( ctx, W * 0.6, H * 0.08, W * 0.6, H * 0.92, I.line, 1, DASH );
					const k = F * SUM * W, ax = W * 0.8 - c * k / 2, ay = H * 0.5 - sn * k / 2, bx = ax + c * k, by = ay + sn * k, shown = smoothstep( 0.25, 0.5, F );
					force( ctx, bx, by, ax, by, I.blue, u );
					force( ctx, ax, by, ax, ay, I.teal, u );
					force( ctx, ax, ay, bx, by, I.red, u );
					ctx.beginPath();
					ctx.arc( ax, ay, 3.2, 0, TAU );
					ctx.fillStyle = '#fff';
					ctx.fill();
					ctx.lineWidth = 1.5;
					ctx.strokeStyle = '#33373B';
					ctx.stroke();
					write( ctx, redN( F * PUSH ), ( ax + bx ) / 2 + sn * 16 * u + 4 * u, ( ay + by ) / 2 - c * 16 * u, I.red.fill, size, 'left', shown );
					write( ctx, blueN( F * c * PUSH ), ( ax + bx ) / 2, by + 20 * u, I.blue.fill, size, 'center', shown * smoothstep( 0.2, 0.4, c ) );
					write( ctx, tealN( F * sn * PUSH ), ax - 14 * u, ( ay + by ) / 2, I.teal.fill, size, 'right', shown * smoothstep( 0.2, 0.4, sn ) );

				}
			} );
			slider = fig.slider( forceEl, 'force', { label: 'Pushing force', color: I.red.fill, format: ( t ) => `${ Math.round( t * PUSH ) } newtons` } );
			fig.addHandle( handle );
			return fig;

		}
	},
	{
		id: 'force-chain',
		title: 'A push passed along',
		text: 'A <span class="naz-c5">push</span> on the first of two crates is passed along from one body to the next, with a pair of equal and opposite forces wherever two of them touch, one <span class="naz-c1">forwards</span> on the body ahead and one <span class="naz-c3">backwards</span> on the body behind.',
		controls: [ 'slider' ],
		build( container, forceEl ) {

			const I = inks(), crate = crateKit(), ice = iceLane(), wall = sprite( paintWall );
			let slider = null;
			const handle = pushHandle( 0.13, 1, () => fig.params.force, ( v ) => {

				fig.params.force = v;
				slider.set( v, true );

			} );
			const fig = new Figure( container, {
				aspect: 10 / 3,
				label: 'Two crates in a row pushed against a wall, with the pair of forces at each place where two bodies touch',
				params: { force: 0 },
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, s = Math.round( W * 0.15 ), cx = snap( W * 0.36, s ), cy = snap( H * 0.5, s ), F = f.params.force;
					const len = F * W * 0.13, row = s * 0.27;
					ice( ctx, f, 0, H, s, 0 );
					wall( ctx, cx + s * 1.5, 0, Math.round( W * 0.075 ), H, f.pixelRatio );
					crate( ctx, cx, cy, s, 0, f.pixelRatio );
					crate( ctx, cx + s, cy, s, 0, f.pixelRatio );
					const tip = cx - s / 2, tail = handle.place( f, tip, cy );
					force( ctx, tail, cy, tip, cy, I.red, u );
					for ( let i = 0; i < 2; i ++ ) {

						const face = cx + s / 2 + i * s;
						force( ctx, face - len, cy - row, face, cy - row, I.orange, u );
						force( ctx, face + len, cy + row, face, cy + row, I.blue, u );

					}

					grip( ctx, handle, I.red, u );

				}
			} );
			slider = fig.slider( forceEl, 'force', { label: 'Pushing force', color: I.red.fill, format: ( t ) => `${ Math.round( t * PUSH ) } newtons` } );
			fig.addHandle( handle );
			return fig;

		}
	},
	{
		id: 'force-system',
		title: 'Forces inside and outside',
		text: 'Without the wall the two crates speed up together, and although each still pushes on the other, <span class="naz-c1">forwards</span> on the one ahead and <span class="naz-c3">backwards</span> on the one behind, those two forces act inside the pair and cancel, so the pair as a whole answers only to the <span class="naz-c5">push from outside</span>.',
		controls: [ 'slider' ],
		build( container, forceEl ) {

			const I = inks(), crate = crateKit(), ice = iceLane(), gauge = dial(), redN = reading( ' N' ), innerN = reading( ' N' );
			const body = { x: 0, v: 0 };
			let slider = null;
			const handle = pushHandle( 0.2, 1, () => fig.params.force, ( v ) => {

				fig.params.force = v;
				slider.set( v, true );

			} );
			const fig = new Figure( container, {
				aspect: 10 / 3,
				simulated: true,
				resettable: true,
				fixedStep: STEP,
				label: 'Two crates pushed along the ice as one, with the forces between them',
				params: { force: 0 },
				settled: ( f ) => f.params.force === 0 && body.v === 0,
				reset( f ) {

					body.x = body.v = 0;
					f.params.force = 0;
					slider.set( 0, true );

				},
				step( f, h ) {

					body.v = Math.min( TOP_SPEED, body.v + f.params.force * PUSH / ( 2 * MASS ) * h );
					body.x += body.v * h;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, s = Math.round( W * 0.15 ), cx = snap( W * 0.42, s ), cy = snap( H * 0.5, s ), F = f.params.force, size = labelSize( 16 );
					const row = s * 0.27, face = cx + s / 2, half = F * W * 0.1, shown = smoothstep( 0.2, 0.4, F );
					ice( ctx, f, 0, H, s, body.x );
					crate( ctx, cx, cy, s, 0, f.pixelRatio );
					crate( ctx, cx + s, cy, s, 0, f.pixelRatio );
					const tip = cx - s / 2, tail = handle.place( f, tip, cy );
					force( ctx, tail, cy, tip, cy, I.red, u );
					// each crate needs half of the push to keep up with the other, and that half is what passes between them
					force( ctx, face - half, cy - row, face, cy - row, I.orange, u );
					force( ctx, face + half, cy + row, face, cy + row, I.blue, u );
					grip( ctx, handle, I.red, u );
					write( ctx, redN( F * PUSH ), ( tail + tip ) / 2, cy - 24 * u, I.red.fill, size, 'center', shown );
					write( ctx, innerN( F * PUSH / 2 ), face, cy - s / 2 - 15 * u, I.orange.fill, size, 'center', shown );
					write( ctx, innerN( F * PUSH / 2 ), face, cy + s / 2 + 16 * u, I.blue.fill, size, 'center', shown );
					gauge( ctx, f, W * 0.84, cy - W * 0.026, W * 0.052, body.v );

				}
			} );
			slider = fig.slider( forceEl, 'force', { label: 'Pushing force', color: I.red.fill, format: ( t ) => `${ Math.round( t * PUSH ) } newtons` } );
			fig.addHandle( handle );
			return fig;

		}
	},
	{
		id: 'force-offcentre',
		title: 'A push off centre',
		text: 'A <span class="naz-c5">push</span> whose line, drawn dashed, passes to one side of the centre of mass still speeds the crate up as before, but it also sets it turning, and dragging the arrow up or down changes the <span class="naz-c0">distance from that line to the centre</span> and with it how quickly the turning builds.',
		controls: [ 'slider' ],
		build( container, forceEl ) {

			const I = inks(), crate = crateKit(), ice = iceLane(), gauge = dial(), redN = reading( ' N' ), armM = reading( ' cm', 0, 'r = ' );
			const REACH = 0.18, body = { x: 0, v: 0, a: 0, w: 0 };
			let slider = null;
			const handle = new Handle( { x: 0, y: 0, limit( p, f ) {

				const W = f.width, s = handle.side, d = clamp( ( p.y * W - handle.cy ) / s, - 0.45, 0.45 ), tip = handle.cx + s * enter( d, body.a );
				const v = clamp( ( tip - p.x * W - GRIP * W ) / ( REACH * W ), 0, 1 );
				f.params.arm = d;
				f.params.force = v;
				slider.set( v, true );
				return p;

			} } );
			const fig = new Figure( container, {
				aspect: 10 / 3,
				simulated: true,
				resettable: true,
				fixedStep: STEP,
				label: 'A crate pushed along a line that misses its centre of mass, so that it both travels and turns',
				params: { force: 0, arm: - 0.3 },
				settled: ( f ) => f.params.force === 0 && body.v === 0 && body.w === 0,
				reset( f ) {

					body.x = body.v = body.a = body.w = 0;
					f.params.force = 0;
					f.params.arm = - 0.3;
					slider.set( 0, true );

				},
				step( f, h ) {

					// the push points along the ice, so its moment about the centre is the force times the height of its line
					const F = f.params.force * PUSH;
					body.v = Math.min( TOP_SPEED, body.v + F / MASS * h );
					body.x += body.v * h;
					body.w = clamp( body.w - f.params.arm * SIDE * F / INERTIA * h, - TOP_SPIN, TOP_SPIN );
					body.a = ( body.a + body.w * h ) % TAU;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, s = Math.round( W * 0.15 ), cx = W * 0.47, cy = H * 0.5, F = f.params.force, d = f.params.arm, size = labelSize( 16 );
					const y = cy + d * s, tip = cx + s * enter( d, body.a ), tail = tip - F * REACH * W;
					ice( ctx, f, 0, H, s, body.x );
					crate( ctx, cx, cy, s, body.a, f.pixelRatio );
					rule( ctx, W * 0.05, y, W * 0.72, y, I.line, 1.2, DASH );
					rule( ctx, cx, cy, cx, y, I.yellow.ink, 4.4 * u );
					rule( ctx, cx, cy, cx, y, I.yellow.fill, 2.6 * u );
					centreMark( ctx, cx, cy, 7 * Math.max( 0.8, u ), body.a );
					force( ctx, tail, y, tip, y, I.red, u );
					handle.cx = cx;
					handle.cy = cy;
					handle.side = s;
					handle.span = W;
					handle.x = ( tail - GRIP * W ) / W;
					handle.y = y / W;
					grip( ctx, handle, I.red, u );
					write( ctx, redN( F * PUSH ), ( tail + tip ) / 2, y + ( d > 0 ? 24 : - 24 ) * u, I.red.fill, size, 'center', smoothstep( 0.08, 0.22, F ) );
					write( ctx, armM( Math.abs( d ) * SIDE * 100 ), W * 0.72 - 4 * u, y + ( d > 0 ? 14 : - 14 ) * u, I.yellow.ink, size, 'right' );
					gauge( ctx, f, W * 0.84, cy - W * 0.026, W * 0.052, body.v );

				}
			} );
			slider = fig.slider( forceEl, 'force', { label: 'Pushing force', color: I.red.fill, format: ( t ) => `${ Math.round( t * PUSH ) } newtons` } );
			fig.addHandle( handle );
			return fig;

		}
	},
	{
		id: 'force-arms',
		title: 'The moment of a force',
		text: 'Three crates take the same <span class="naz-c5">push</span> at three different <span class="naz-c0">distances</span> from their centres and keep pace with one another along the ice, while the turning effect, called the moment or torque and found by multiplying the force by that distance, grows from nothing on the first crate to its largest on the last.',
		controls: [ 'slider' ],
		build( container, forceEl ) {

			const I = inks(), crate = crateKit(), ice = iceLane(), redN = reading( ' N' );
			const ARMS = [ 0, - 0.22, - 0.45 ], NAMES = [ 'r = 0 cm', 'r = 22 cm', 'r = 45 cm' ], REACH = 0.18;
			const torques = ARMS.map( () => reading( ' N m', 0, 'F × r = ' ) ), angle = [ 0, 0, 0 ], spin = [ 0, 0, 0 ], body = { x: 0, v: 0 };
			let slider = null;
			const set = ( v ) => {

				fig.params.force = v;
				slider.set( v, true );

			};

			const handles = ARMS.map( () => pushHandle( REACH, 1, () => fig.params.force, set ) );
			const fig = new Figure( container, {
				aspect: 1.6,
				simulated: true,
				resettable: true,
				fixedStep: STEP,
				label: 'Three crates pushed equally hard along lines at different distances from their centres, turning at different rates',
				params: { force: 0 },
				settled: ( f ) => f.params.force === 0 && body.v === 0,
				reset( f ) {

					body.x = body.v = 0;
					angle.fill( 0 );
					spin.fill( 0 );
					f.params.force = 0;
					slider.set( 0, true );

				},
				step( f, h ) {

					const F = f.params.force * PUSH;
					body.v = Math.min( TOP_SPEED, body.v + F / MASS * h );
					body.x += body.v * h;
					for ( let i = 0; i < 3; i ++ ) {

						spin[ i ] = clamp( spin[ i ] - ARMS[ i ] * SIDE * F / INERTIA * h, - TOP_SPIN, TOP_SPIN );
						angle[ i ] = ( angle[ i ] + spin[ i ] * h ) % TAU;

					}

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, s = Math.round( W * 0.125 ), cx = W * 0.4, F = f.params.force, size = labelSize( 16 ), lane = H / 3;
					ice( ctx, f, 0, H, Math.round( W * 0.15 ), body.x );
					for ( let i = 0; i < 3; i ++ ) {

						const cy = lane * ( i + 0.5 ), d = ARMS[ i ], y = cy + d * s, tip = cx + s * enter( d, angle[ i ] );
						crate( ctx, cx, cy, s, angle[ i ], f.pixelRatio );
						rule( ctx, W * 0.05, y, W * 0.58, y, I.line, 1.2, DASH );
						rule( ctx, cx, cy, cx, y, I.yellow.ink, 4.4 * u );
						rule( ctx, cx, cy, cx, y, I.yellow.fill, 2.6 * u );
						centreMark( ctx, cx, cy, 6.4 * Math.max( 0.8, u ), angle[ i ] );
						const tail = handles[ i ].place( f, tip, y );
						force( ctx, tail, y, tip, y, I.red, u );
						grip( ctx, handles[ i ], I.red, u );
						if ( i === 0 ) write( ctx, redN( F * PUSH ), ( tail + tip ) / 2, y - 22 * u, I.red.fill, size, 'center', smoothstep( 0.08, 0.22, F ) );
						write( ctx, NAMES[ i ], W * 0.62, cy - size * 0.7, I.yellow.ink, size, 'left' );
						write( ctx, torques[ i ]( Math.abs( d ) * SIDE * F * PUSH ), W * 0.62, cy + size * 0.7, I.muted, size, 'left' );

					}

				}
			} );
			slider = fig.slider( forceEl, 'force', { label: 'Pushing force', color: I.red.fill, format: ( t ) => `${ Math.round( t * PUSH ) } newtons` } );
			for ( const h of handles ) fig.addHandle( h );
			return fig;

		}
	},
	{
		id: 'force-couple',
		title: 'A couple',
		text: 'Two equal pushes in opposite directions leave the centre of mass where it is, yet as soon as the slider moves their lines apart they form a couple, a pure <span class="naz-c0">torque</span> that spins the crate without sending it anywhere.',
		controls: [ 'slider' ],
		build( container, offsetEl ) {

			const I = inks(), crate = crateKit(), ice = iceLane(), torqueN = reading( ' N m', 0, 'torque ' );
			const F = 0.6, REACH = 0.2, body = { a: 0, w: 0 }; // each push, as a fraction of a full one
			let slider = null;
			const offsetOf = ( t ) => ( t - 0.5 ) * 0.9; // from the slider to the height of the red line above the centre, in sides
			const dragged = ( sign ) => new Handle( { x: 0, y: 0, limit( p, f ) {

				const t = clamp( 0.5 + sign * ( handleRed.cy - p.y * f.width ) / handleRed.side / 0.9, 0, 1 );
				f.params.offset = t;
				slider.set( t, true );
				return p;

			} } );
			const handleRed = dragged( 1 ), handleBlue = dragged( - 1 );
			const fig = new Figure( container, {
				aspect: 10 / 3,
				simulated: true,
				resettable: true,
				fixedStep: STEP,
				label: 'A crate pushed equally from both sides along lines that can be moved apart, so that it spins in place',
				params: { offset: 0.5 },
				settled: ( f ) => f.params.offset === 0.5 && body.w === 0,
				reset( f ) {

					body.a = body.w = 0;
					f.params.offset = 0.5;
					slider.set( 0.5, true );

				},
				step( f, h ) {

					// two forces F a distance 2e apart: a torque of 2 e F whatever point it is taken about
					const e = offsetOf( f.params.offset ) * SIDE;
					body.w = clamp( body.w + 2 * e * F * PUSH / INERTIA * h, - TOP_SPIN, TOP_SPIN );
					body.a = ( body.a + body.w * h ) % TAU;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, s = Math.round( W * 0.15 ), cx = W * 0.5, cy = H * 0.5, e = offsetOf( f.params.offset ), size = labelSize( 16 );
					const yr = cy - e * s, yb = cy + e * s, tipR = cx + s * enter( - e, body.a ), tipB = cx - s * enter( - e, body.a ), len = F * REACH * W;
					ice( ctx, f, 0, H, s, 0 );
					crate( ctx, cx, cy, s, body.a, f.pixelRatio );
					rule( ctx, W * 0.06, yr, W * 0.94, yr, I.line, 1.2, DASH );
					rule( ctx, W * 0.06, yb, W * 0.94, yb, I.line, 1.2, DASH );
					centreMark( ctx, cx, cy, 7 * Math.max( 0.8, u ), body.a );
					turnArrow( ctx, cx, cy, s * 0.26, e / 0.45 * 0.8, I.yellow, u );
					force( ctx, tipR - len, yr, tipR, yr, I.red, u );
					force( ctx, tipB + len, yb, tipB, yb, I.blue, u );
					handleRed.cy = cy;
					handleRed.side = s;
					handleRed.span = handleBlue.span = W;
					handleRed.x = ( tipR - len - GRIP * W ) / W;
					handleRed.y = yr / W;
					handleBlue.x = ( tipB + len + GRIP * W ) / W;
					handleBlue.y = yb / W;
					grip( ctx, handleRed, I.red, u );
					grip( ctx, handleBlue, I.blue, u );
					write( ctx, torqueN( Math.abs( 2 * e * SIDE * F * PUSH ) ), W * 0.94, H * 0.12, I.yellow.ink, size, 'right', smoothstep( 0.02, 0.1, Math.abs( e ) ) );

				}
			} );
			slider = fig.slider( offsetEl, 'offset', { label: 'Distance between the two lines of push', color: I.yellow.fill, format: ( t ) => `${ Math.round( Math.abs( offsetOf( t ) ) * 200 ) } centimetres apart` } );
			fig.addHandle( handleRed );
			fig.addHandle( handleBlue );
			return fig;

		}
	},
	{
		id: 'force-lever',
		title: 'Moments in balance',
		text: 'A plank stays still under three parallel forces only when they balance twice over, once as forces, with the <span class="naz-c5">two</span> <span class="naz-c3">end pushes</span> together equal to the <span class="naz-c2">middle one</span>, and once as moments about the point where the middle force acts, so that sliding that point along the plank makes the nearer end take the larger share.',
		controls: [ 'slider' ],
		build( container, placeEl ) {

			const I = inks(), ice = iceLane(), plank = sprite( paintPlank ), shadow = sprite( shadowPainter( 0.3, 0.3 ) );
			const LENGTH = 4, INSET = 0.25, SPAN = LENGTH - 2 * INSET, LOAD = 0.8, REACH = 0.1; // metres of plank, of its ends beyond the end pushes and between those, the middle push as a fraction of a full one, and the length of a full push
			const redN = reading( ' N' ), blueN = reading( ' N' ), tealN = reading( ' N' ), aM = reading( ' m', 2 ), bM = reading( ' m', 2 ), redM = product(), blueM = product();
			let slider = null;
			const whereOf = ( t ) => lerp( 0.2, 0.8, t ); // from the slider to the place of the middle push along the span
			const handle = new Handle( { x: 0, y: 0, limit( p, f ) {

				const t = clamp( ( ( p.x * f.width - handle.left ) / handle.reach - 0.2 ) / 0.6, 0, 1 );
				f.params.place = t;
				slider.set( t, true );
				return p;

			} } );
			const fig = new Figure( container, {
				aspect: 10 / 3.6,
				label: 'A plank held still by one force pushing one way and two pushing the other, sized so that their moments balance',
				params: { place: 0.3 },
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, m = W * 0.15, size = labelSize( 16 ), small = labelSize( 14 );
					const pw = Math.round( LENGTH * m ), ph = Math.round( W * 0.05 ), left = Math.round( ( W - pw ) / 2 ), top = Math.round( H * 0.5 - ph / 2 ), sm = Math.round( ph * 0.6 );
					const xa = left + INSET * m, span = SPAN * m, where = whereOf( f.params.place ), xp = xa + where * span, xb = xa + span;
					const a = where * SPAN, b = ( 1 - where ) * SPAN, load = LOAD * PUSH, red = load * b / SPAN, blue = load * a / SPAN;
					ice( ctx, f, 0, H, Math.round( m ), 0 );
					shadow( ctx, left - sm + 3 * u, top - sm + 6 * u, pw + 2 * sm, ph + 2 * sm, f.pixelRatio );
					plank( ctx, left, top, pw, ph, f.pixelRatio );

					// the two arms, measured from the middle push
					const dy = top - 14 * u;
					for ( let i = 0; i < 2; i ++ ) {

						const x0 = i === 0 ? xa : xp, x1 = i === 0 ? xp : xb, tone = i === 0 ? I.red : I.blue;
						rule( ctx, x0 + 3, dy, x1 - 3, dy, tone.fill, 1.6 );
						rule( ctx, x0 + 3, dy - 4, x0 + 3, dy + 4, tone.fill, 1.6 );
						rule( ctx, x1 - 3, dy - 4, x1 - 3, dy + 4, tone.fill, 1.6 );
						write( ctx, ( i === 0 ? aM : bM )( i === 0 ? a : b ), i === 0 ? xa + 10 * u : xb - 10 * u, dy - small * 0.85, tone.ink, small, i === 0 ? 'left' : 'right' );

					}

					force( ctx, xa, top - red / PUSH * REACH * W * 1.1, xa, top, I.red, u );
					force( ctx, xb, top - blue / PUSH * REACH * W * 1.1, xb, top, I.blue, u );
					const tail = top + ph + LOAD * REACH * W * 1.1;
					force( ctx, xp, tail, xp, top + ph, I.teal, u );
					handle.left = xa;
					handle.reach = span;
					handle.span = W;
					handle.x = xp / W;
					handle.y = ( tail + GRIP * W ) / W;
					grip( ctx, handle, I.teal, u );
					write( ctx, redN( red ), xa - 12 * u, top - 30 * u, I.red.fill, size, 'right' );
					write( ctx, blueN( blue ), xb + 12 * u, top - 30 * u, I.blue.fill, size, 'left' );
					write( ctx, tealN( load ), xp + 14 * u, top + ph + 34 * u, I.teal.fill, size, 'left' );
					// the two moments about the middle push, which come out equal
					write( ctx, redM( red, a ), W / 2 - size * 0.7, H * 0.1, I.red.fill, size, 'right' );
					write( ctx, '=', W / 2, H * 0.1, I.muted, size );
					write( ctx, blueM( blue, b ), W / 2 + size * 0.7, H * 0.1, I.blue.fill, size, 'left' );

				}
			} );
			slider = fig.slider( placeEl, 'place', { label: 'Where the middle force pushes', color: I.teal.fill, format: ( t ) => `${ ( whereOf( t ) * SPAN ).toFixed( 1 ) } metres from the left push` } );
			fig.addHandle( handle );
			return fig;

		}
	},
	{
		id: 'force-weight',
		title: 'Weight and the ground',
		text: 'Seen from the side and dropped onto the ground, a crate is <span class="naz-c5">pulled down</span> in every one of its parts and <span class="naz-c3">held up</span> along the whole of its base, as on the left, and all of those small forces can be replaced by a single weight at the centre of mass and a single push from the ground beneath it, as on the right.',
		controls: [],
		build( container ) {

			const I = inks(), crate = sprite( paintCrate ), redN = reading( ' N' ), blueN = reading( ' N' );
			const WEIGHT = MASS * GRAVITY, DROP = 0.5; // N, and the height the crate falls from, m
			const STIFF = WEIGHT / 0.002, SOFT = 0.12 * 2 * Math.sqrt( STIFF * MASS ), FIRM = 1.1 * 2 * Math.sqrt( STIFF * MASS ); // the ground as a spring that sinks 2 mm under the crate, damped lightly while it is being squeezed and heavily as it lets go, which takes the bounce out
			const body = { y: DROP, v: 0, n: 0 };
			const ground = sprite( ( c, w, h ) => {

				const g = c.createLinearGradient( 0, 0, 0, h );
				g.addColorStop( 0, '#D4D6D8' );
				g.addColorStop( 1, 'rgba(222,224,226,0)' );
				c.fillStyle = g;
				c.fillRect( 0, 0, w, h );
				for ( let i = 0; i < 420; i ++ ) {

					const y = hash( i * 2.9 + 3 ) * h * 0.8;
					c.fillStyle = hash( i * 4.7 ) > 0.55 ? `rgba(255,255,255,${ 0.5 * ( 1 - y / h ) })` : `rgba(84,90,96,${ 0.26 * ( 1 - y / h ) })`;
					c.beginPath();
					c.arc( hash( i * 1.3 + 7 ) * w, y + 2, 0.4 + hash( i * 6.7 ) * 1.1, 0, TAU );
					c.fill();

				}

				c.fillStyle = '#4A4F54';
				c.fillRect( 0, 0, w, 1.6 );
				fadeEnds( c, w, h, false, w * 0.07, w * 0.07 );

			} );
			/** Keeps the arrow of a blow many times the weight on the page: true up to the weight, then levelling off. */
			const shown = ( x ) => x <= 1 ? x : 1 + 0.5 * ( 1 - Math.exp( - ( x - 1 ) / 4 ) );
			const fig = new Figure( container, {
				aspect: 2.5,
				simulated: true,
				resettable: true,
				fixedStep: STEP,
				label: 'A crate dropped on the ground, with the weight of its parts and the pressure under it on the left and the two forces that replace them on the right',
				settled: () => Math.abs( body.v ) < 1e-4 && Math.abs( body.n - WEIGHT ) < 0.05,
				reset() {

					body.y = DROP;
					body.v = body.n = 0;

				},
				step( f, h ) {

					for ( let i = 0; i < 8; i ++ ) {

						const hh = h / 8, sunk = - body.y;
						body.n = sunk > 0 ? Math.max( 0, STIFF * sunk - ( body.v < 0 ? SOFT : FIRM ) * body.v ) : 0;
						body.v += ( body.n / MASS - GRAVITY ) * hh;
						body.y += body.v * hh;

					}

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, s = Math.round( W * 0.15 ), gy = Math.round( H * 0.7 ), size = labelSize( 16 );
					const rise = body.y * s / SIDE, push = shown( body.n / WEIGHT ), unit = W * 0.07, near = 1 - smoothstep( 0, DROP, body.y );
					ground( ctx, 0, gy, W, H - gy, f.pixelRatio );
					rule( ctx, W * 0.5, H * 0.04, W * 0.5, H * 0.96, I.line, 1, DASH );
					for ( let side = 0; side < 2; side ++ ) {

						const cx = Math.round( W * ( side === 0 ? 0.25 : 0.75 ) - s / 2 ) + s / 2, bottom = gy - rise, cy = bottom - s / 2;
						// the shadow gathers under the crate as it comes down
						ctx.globalAlpha = 0.1 + 0.22 * near;
						ctx.fillStyle = '#20262C';
						ctx.beginPath();
						ctx.ellipse( cx, gy + 2.5 * u, s * ( 0.66 - 0.12 * near ), ( 5 - 2 * near ) * u, 0, 0, TAU );
						ctx.fill();
						ctx.globalAlpha = 1;
						crate( ctx, cx - s / 2, bottom - s, s, s, f.pixelRatio );
						if ( side === 0 ) {

							// every part of the crate has its own small weight, and every part of the base its own share of the ground's push
							for ( let i = 0; i < 6; i ++ ) for ( let j = 0; j < 6; j ++ ) {

								const x = cx + ( i - 2.5 ) * s / 6.4, y = cy + ( j - 2.5 ) * s / 6.4;
								force( ctx, x, y - s * 0.055, x, y + s * 0.055, I.red, u, 0.42 );

							}

							for ( let i = 0; i < 8; i ++ ) {

								const x = cx + ( i - 3.5 ) * s / 8.2;
								force( ctx, x, bottom + 2 + push * unit * 0.42, x, bottom + 2, I.blue, u, 0.5 );

							}

							centreMark( ctx, cx, cy, 7 * Math.max( 0.8, u ), 0 );

						} else {

							force( ctx, cx, bottom + 2 + push * unit, cx, bottom + 2, I.blue, u );
							force( ctx, cx, cy, cx, cy + unit, I.red, u );
							centreMark( ctx, cx, cy, 7 * Math.max( 0.8, u ), 0 );
							write( ctx, redN( WEIGHT ), cx + s / 2 + 12 * u, cy + unit * 0.5, I.red.fill, size, 'left' );
							write( ctx, blueN( body.n ), cx - 14 * u, gy + 24 * u, I.blue.fill, size, 'right', smoothstep( 0, 0.3, body.n / WEIGHT ) );

						}

					}

				}
			} );
			return fig;

		}
	}
];
