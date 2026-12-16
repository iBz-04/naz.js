// Speeding up and slowing down: the weight a bicycle carries and how the road holds it up, how a
// push on a pedal becomes a push on the road, what grip is and where it ends, and what the two
// brakes do to the load on each wheel.
import { Vector3 } from 'naz.js';
import { BICYCLE, BicycleModel, Figure, palette, shade, withAlpha, font, labelSize, clamp, sharpstep, smoothstep, hash } from 'naz.js/explain';
import { stage } from '../../common.js';

const TAU = Math.PI * 2, DEG = Math.PI / 180;
const GRAVITY = 9.81;
const WHEELBASE = BICYCLE.wheelbase / 1000, RADIUS = BICYCLE.wheelRadius / 1000, CRANK = BICYCLE.crank / 1000; // m
const RING = BICYCLE.chainring * BICYCLE.chainPitch / TAU, COG = BICYCLE.sprocket * BICYCLE.chainPitch / TAU; // mm, the radius the chain runs at on each sprocket
const GREY = { frame: '#C9CDD2', fork: '#C9CDD2' };
const VIEW = [ 0.1, 0, 0 ];
const NEWTON = 0.42; // mm of arrow for a newton of force
const STEP = 1 / 120;
const DASH = [ 5, 5 ], SOLID = [];
const ASPHALT = '#B5B7BB', ASPHALT_SIDE = '#8F9298', PAINT = '#EFEBDD';

// --- colours and text ----------------------------------------------------------

/** '#abc' or '#aabbcc' as '#aabbcc', which is the only form the colour helpers read. */
const hex6 = ( hex ) => hex.length === 4 ? '#' + hex[ 1 ] + hex[ 1 ] + hex[ 2 ] + hex[ 2 ] + hex[ 3 ] + hex[ 3 ] : hex;

let _inks = null;

/**
 * The colours of the chapter, each as a fill, a darker outline and a faint wash: red for
 * weight, blue for the road holding a tyre up, teal for the road pushing a tyre along, orange
 * for what the rider's muscles do, yellow for the chain and pink for the air.
 *
 * @return {Object<string, {fill: string, ink: string, soft: string}>} The tones, plus plain strings paper, halo, text, muted and line.
 */
function inks() {

	if ( _inks ) return _inks;
	const P = palette(), tone = ( hex ) => ( { fill: hex6( hex ), ink: shade( hex6( hex ), 0.58 ), soft: withAlpha( hex6( hex ), 0.24 ) } );
	_inks = {
		red: tone( P.c5 ), blue: tone( P.c3 ), orange: tone( P.c1 ), teal: tone( P.c2 ), yellow: tone( P.c0 ), pink: tone( P.c4 ),
		paper: hex6( P.paper ), halo: withAlpha( hex6( P.paper ), 0.85 ), text: hex6( P.text ), ink: hex6( P.ink ), muted: hex6( P.muted ), line: withAlpha( hex6( P.ink ), 0.42 )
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
 * A number with words around it as text that is only rebuilt when the rounded number changes.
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
 * Two products set equal as text, such as '400 N × 170 mm = 701 N × 97 mm', rebuilt only when a rounded number changes.
 *
 * @param {string} unit - The unit of the two lengths.
 * @param {number} [digits=0] - Decimal places of the lengths.
 * @return {function(number, number, number, number):string} Receives a force and its arm, then the other force and its arm.
 */
function balance( unit, digits = 0 ) {

	const scale = Math.pow( 10, digits );
	let key = '', str = '';
	return ( f0, l0, f1, l1 ) => {

		const a = Math.round( f0 ), b = Math.round( l0 * scale ), c = Math.round( f1 ), d = Math.round( l1 * scale ), k = a + '|' + b + '|' + c + '|' + d;
		if ( k !== key ) {

			key = k;
			str = `${ a } N × ${ ( b / scale ).toFixed( digits ) } ${ unit } = ${ c } N × ${ ( d / scale ).toFixed( digits ) } ${ unit }`;

		}

		return str;

	};

}

/**
 * One side of a balance of moments as text, such as 'holds it down: 834 N × 0.53 m', rebuilt only when a rounded number changes.
 *
 * @return {function(number, number, string):string} Receives newtons, metres and the words to lead with.
 */
function balanceSide() {

	let lastF = NaN, lastL = NaN, str = '';
	return ( newtons, metres, lead ) => {

		const F = Math.round( newtons ), L = Math.round( metres * 100 );
		if ( F !== lastF || L !== lastL ) {

			lastF = F;
			lastL = L;
			str = `${ lead }${ F } N × ${ ( L / 100 ).toFixed( 2 ) } m`;

		}

		return str;

	};

}

// --- drawing --------------------------------------------------------------------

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
	const hw = ( 3 + 7 * k ) * u * scale, sw = ( 1.5 + 2.6 * k ) * u * scale, hl = Math.min( len, ( 5 + 12 * k ) * u * scale );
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

/** Draws the mark of a centre of mass: a ringed disc in quarters of white and a colour. */
function centreMark( ctx, x, y, r, color = '#16181A' ) {

	ctx.beginPath();
	ctx.arc( x, y, r, 0, TAU );
	ctx.fillStyle = '#fff';
	ctx.fill();
	ctx.fillStyle = color;
	for ( let q = 0; q < 2; q ++ ) {

		ctx.beginPath();
		ctx.moveTo( x, y );
		ctx.arc( x, y, r, q * Math.PI, q * Math.PI + Math.PI / 2 );
		ctx.closePath();
		ctx.fill();

	}

	ctx.beginPath();
	ctx.arc( x, y, r, 0, TAU );
	ctx.lineWidth = 1.5;
	ctx.strokeStyle = color;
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

/** Fills the four-sided shape through four points. */
function quad( ctx, a, b, c, d, color ) {

	ctx.beginPath();
	ctx.moveTo( a.x, a.y );
	ctx.lineTo( b.x, b.y );
	ctx.lineTo( c.x, c.y );
	ctx.lineTo( d.x, d.y );
	ctx.closePath();
	ctx.fillStyle = color;
	ctx.fill();

}

/** Fills a disc and inks its edge. */
function disc( ctx, x, y, r, fill, ink ) {

	ctx.beginPath();
	ctx.arc( x, y, r, 0, TAU );
	ctx.fillStyle = fill;
	ctx.fill();
	ctx.lineWidth = 1.2;
	ctx.strokeStyle = ink;
	ctx.stroke();

}

/** A rounded rectangle as the current path. */
function rounded( ctx, x, y, w, h, r ) {

	ctx.beginPath();
	ctx.moveTo( x + r, y );
	ctx.arcTo( x + w, y, x + w, y + h, r );
	ctx.arcTo( x + w, y + h, x, y + h, r );
	ctx.arcTo( x, y + h, x, y, r );
	ctx.arcTo( x, y, x + w, y, r );
	ctx.closePath();

}

const SEGMENTS = [ 0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F ];

/** One bar of a seven-segment digit, from ( x0, y0 ) to ( x1, y1 ), with pointed ends. */
function bar( ctx, x0, y0, x1, y1, t ) {

	const dx = x1 - x0, dy = y1 - y0, l = Math.hypot( dx, dy ), ux = dx / l, uy = dy / l, px = - uy * t, py = ux * t;
	ctx.beginPath();
	ctx.moveTo( x0, y0 );
	ctx.lineTo( x0 + ux * t + px, y0 + uy * t + py );
	ctx.lineTo( x1 - ux * t + px, y1 - uy * t + py );
	ctx.lineTo( x1, y1 );
	ctx.lineTo( x1 - ux * t - px, y1 - uy * t - py );
	ctx.lineTo( x0 + ux * t - px, y0 + uy * t - py );
	ctx.closePath();
	ctx.fill();

}

/** A seven-segment digit `h` tall with its top left corner on ( x, y ); a digit of -1 leaves every bar unlit. */
function digit( ctx, x, y, h, value, lit, unlit ) {

	const w = h * 0.5, t = h * 0.07, g = h * 0.02, slant = h * 0.08, mask = value < 0 ? 0 : SEGMENTS[ value ];
	const at = ( i, top ) => x + ( i ? w : 0 ) + slant * ( top === 0 ? 1 : top === 1 ? 0.5 : 0 );
	for ( let s = 0; s < 7; s ++ ) {

		ctx.fillStyle = mask & ( 1 << s ) ? lit : unlit;
		if ( s === 0 ) bar( ctx, at( 0, 0 ) + g, y, at( 1, 0 ) - g, y, t );
		else if ( s === 1 ) bar( ctx, at( 1, 0 ), y + g, at( 1, 1 ), y + h / 2 - g, t );
		else if ( s === 2 ) bar( ctx, at( 1, 1 ), y + h / 2 + g, at( 1, 2 ), y + h - g, t );
		else if ( s === 3 ) bar( ctx, at( 0, 2 ) + g, y + h, at( 1, 2 ) - g, y + h, t );
		else if ( s === 4 ) bar( ctx, at( 0, 1 ), y + h / 2 + g, at( 0, 2 ), y + h - g, t );
		else if ( s === 5 ) bar( ctx, at( 0, 0 ), y + g, at( 0, 1 ), y + h / 2 - g, t );
		else bar( ctx, at( 0, 1 ) + g, y + h / 2, at( 1, 1 ) - g, y + h / 2, t );

	}

}

/**
 * Draws a handlebar computer showing a speed on a liquid-crystal display.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Left.
 * @param {number} y - Top.
 * @param {number} w - Width; the height is 0.62 of it.
 * @param {number} speed - m/s.
 */
function computer( ctx, x, y, w, speed ) {

	const h = w * 0.62, kmh = Math.min( 99.9, Math.abs( speed ) * 3.6 ), tenths = Math.round( kmh * 10 ), lit = '#22262B', unlit = 'rgba(34,38,43,0.07)';
	ctx.fillStyle = 'rgba(0,0,0,0.12)';
	rounded( ctx, x + w * 0.015, y + w * 0.035, w, h, w * 0.1 );
	ctx.fill();
	rounded( ctx, x, y, w, h, w * 0.1 );
	ctx.fillStyle = '#3A3E45';
	ctx.fill();
	ctx.lineWidth = 1.5;
	ctx.strokeStyle = '#1F2226';
	ctx.stroke();
	rounded( ctx, x + w * 0.07, y + w * 0.07, w * 0.86, h - w * 0.14, w * 0.045 );
	ctx.fillStyle = '#C3CDBF';
	ctx.fill();
	ctx.lineWidth = 1;
	ctx.strokeStyle = '#8D968A';
	ctx.stroke();
	const dh = h * 0.5, dw = dh * 0.5, top = y + h * 0.2, left = x + w * 0.15, gap = dw * 0.42;
	digit( ctx, left, top, dh, tenths >= 100 ? Math.floor( tenths / 100 ) : - 1, lit, unlit );
	digit( ctx, left + dw + gap, top, dh, Math.floor( tenths / 10 ) % 10, lit, unlit );
	ctx.fillStyle = lit;
	ctx.beginPath();
	ctx.arc( left + 2 * dw + gap * 1.55, top + dh, dh * 0.05, 0, TAU );
	ctx.fill();
	digit( ctx, left + 2 * dw + gap * 2.2, top, dh, tenths % 10, lit, unlit );
	let f = _fonts.get( - 1 );
	const size = Math.max( 7, Math.round( w * 0.085 ) );
	if ( f === undefined || f.size !== size ) {

		f = { size, font: font( size, 600 ) };
		_fonts.set( - 1, f );

	}

	ctx.font = f.font;
	ctx.textAlign = 'right';
	ctx.textBaseline = 'alphabetic';
	ctx.fillStyle = lit;
	ctx.fillText( 'km/h', x + w * 0.9, y + h - w * 0.1 );

}

// --- the bicycle on its road --------------------------------------------------------

const _v = /*@__PURE__*/ new Vector3();

/**
 * A bicycle on a stage with a fixed view from its right side, and the means to draw on it:
 * points of the bicycle are taken to the figure without creating anything, forces are drawn
 * from their size in newtons, and a strip of road slides under the wheels.
 *
 * @param {Object} [o]
 * @param {boolean} [o.rider=true]
 * @param {Array<number>} [o.euler] - The view; a little from the front and above by default.
 * @param {boolean} [o.drag=false] - Let the reader turn the view.
 * @param {Object} [o.colors] - Colours for the model; a grey frame by default, so that the forces carry the colour.
 * @return {Object} `bike`, `state` (the object to pose it with), `scene`, `camera`, `control`, and the functions described on each.
 */
function rig( o = {} ) {

	const s = stage( { euler: o.euler || VIEW, drag: !! o.drag } ), bike = new BicycleModel( { rider: o.rider !== false, colors: o.colors || GREY } );
	s.root.add( bike.root );
	const centre = new Vector3(), a = { x: 0, y: 0 }, b = { x: 0, y: 0 }, c = { x: 0, y: 0 }, d = { x: 0, y: 0 }, fade = { width: 0, left: null, right: null };
	const R = {
		bike, scene: s.scene, camera: s.camera, control: s.control, state: { distance: 0, crank: Math.PI / 2 },
		/** Pixels to a millimetre, set by `aim`. */
		k: 1,
		/** Left and top of the part of the figure the scene is drawn in, and its size. */
		x0: 0, y0: 0, width: 1, height: 1,

		/**
		 * Poses the bicycle, tilts its road by `slope` and points the camera so that `half`
		 * millimetres reach from the middle of the view to its top with ( cx, cy ) in the middle.
		 */
		aim( f, half, cx, cy, slope = 0, x0 = 0, y0 = 0, width = f.width, height = f.height ) {

			bike.root.rotation.z = slope;
			bike.pose( R.state );
			R.x0 = x0;
			R.y0 = y0;
			R.width = width;
			R.height = height;
			R.k = height / ( 2 * half );
			s.frame( R, half, centre.set( cx, cy, 0 ) );

		},

		/** Renders the scene into the part of the figure given to `aim`. */
		render( f ) {

			f.renderScene( s.scene, s.camera, R.x0, R.y0, R.width, R.height );

		},

		/** Where a point of the bicycle's own space lands on the figure. */
		at( x, y, z, out ) {

			_v.set( x, y, z ).applyMatrix4( bike.root.matrixWorld ).project( s.camera );
			out.x = R.x0 + ( _v.x * 0.5 + 0.5 ) * R.width;
			out.y = R.y0 + ( - _v.y * 0.5 + 0.5 ) * R.height;
			return out;

		},

		/** Where a point given in the axes of one of the bicycle's parts lands on the figure. */
		from( object, x, y, z, out ) {

			_v.set( x, y, z ).applyMatrix4( object.matrixWorld ).project( s.camera );
			out.x = R.x0 + ( _v.x * 0.5 + 0.5 ) * R.width;
			out.y = R.y0 + ( - _v.y * 0.5 + 0.5 ) * R.height;
			return out;

		},

		/**
		 * Draws a force of `newtons` along ( dx, dy ) in the bicycle's plane, with its tip on
		 * the point ( x, y, z ) or, when `fromTail` is set, with its tail there.
		 */
		push( ctx, x, y, z, dx, dy, newtons, tone, u, fromTail = false, scale = 1 ) {

			const l = newtons * NEWTON;
			if ( fromTail ) {

				R.at( x, y, z, a );
				R.at( x + dx * l, y + dy * l, z, b );

			} else {

				R.at( x - dx * l, y - dy * l, z, a );
				R.at( x, y, z, b );

			}

			force( ctx, a.x, a.y, b.x, b.y, tone, u, scale );
			return fromTail ? b : a;

		},

		/**
		 * Draws the road: a slab of asphalt under the wheels with a painted line that slides
		 * back as the bicycle travels `distance` millimetres, dissolving at both sides of the figure.
		 */
		road( ctx, f, distance ) {

			const x0 = - 5200, x1 = 6200, half = 560, depth = 95;
			R.at( x0, 0, - half, a );
			R.at( x1, 0, - half, b );
			R.at( x1, 0, half, c );
			R.at( x0, 0, half, d );
			quad( ctx, a, b, c, d, ASPHALT );
			R.at( x1, - depth, half, a );
			R.at( x0, - depth, half, b );
			quad( ctx, d, c, a, b, ASPHALT_SIDE );
			rule( ctx, d.x, d.y, c.x, c.y, 'rgba(60,64,70,0.55)', 1 );
			rule( ctx, a.x, a.y, b.x, b.y, 'rgba(60,64,70,0.55)', 1 );

			// seams down the cut face and a broken line of paint along the far side, both moving with the road
			const seam = 620, dash = 1500, wrap = ( m ) => ( ( distance % m ) + m ) % m, seamShift = wrap( seam ), dashShift = wrap( dash );
			ctx.lineWidth = 1;
			ctx.strokeStyle = 'rgba(60,64,70,0.22)';
			ctx.beginPath();
			for ( let i = - 9; i <= 11; i ++ ) {

				const x = i * seam - seamShift;
				R.at( x, 0, half, a );
				R.at( x, - depth, half, b );
				ctx.moveTo( a.x, a.y );
				ctx.lineTo( b.x, b.y );

			}

			ctx.stroke();
			for ( let i = - 4; i <= 5; i ++ ) {

				const x = i * dash - dashShift;
				R.at( x, 0, - 318, a );
				R.at( x + 720, 0, - 318, b );
				R.at( x + 720, 0, - 258, c );
				R.at( x, 0, - 258, d );
				quad( ctx, a, b, c, d, PAINT );

			}

			// a soft shadow where each tyre stands
			for ( let i = 0; i < 2; i ++ ) {

				const p = i === 0 ? bike.contactRear : bike.contactFront;
				if ( p.y > 30 ) continue;
				R.at( p.x, 0, p.z, a );
				ctx.beginPath();
				ctx.ellipse( a.x, a.y, 150 * R.k, 26 * R.k, 0, 0, TAU );
				ctx.fillStyle = 'rgba(30,32,36,0.16)';
				ctx.fill();

			}

			// dissolve both ends into the page
			if ( fade.width !== f.width ) {

				const w = f.width, m = w * 0.1;
				fade.width = w;
				fade.left = ctx.createLinearGradient( 0, 0, m, 0 );
				fade.right = ctx.createLinearGradient( w, 0, w - m, 0 );
				for ( let i = 0; i <= 8; i ++ ) {

					const t = i / 8, o1 = `rgba(0,0,0,${ 1 - t * t * ( 3 - 2 * t ) })`;
					fade.left.addColorStop( t, o1 );
					fade.right.addColorStop( t, o1 );

				}

			}

			const m = f.width * 0.1;
			ctx.globalCompositeOperation = 'destination-out';
			ctx.fillStyle = fade.left;
			ctx.fillRect( 0, 0, m, f.height );
			ctx.fillStyle = fade.right;
			ctx.fillRect( f.width - m, 0, m, f.height );
			ctx.globalCompositeOperation = 'source-over';

		}
	};
	return R;

}

/**
 * What holds the rider up: the loads on the saddle, on the two pedals together and on the two
 * hands together. The legs rest a fixed load on the pedals, the hands take what the balance
 * of moments on the rider asks of them once they are on the bar, and the saddle carries the
 * rest, under whichever part of it keeps the rider from tipping.
 *
 * @param {BicycleModel} bike - Posed.
 * @param {number} legs - Load on the two pedals together, N.
 * @param {number} hold - 1 with the hands on the bar, 0 with them off.
 * @param {{saddle: number, pedals: number, hands: number, seat: number}} out - `seat` is where along the bicycle the saddle's push acts, mm.
 * @return {Object} `out`.
 */
function supports( bike, legs, hold, out ) {

	const weight = bike.riderMass * GRAVITY, xs = bike.saddleTop.x, xp = ( bike.pedalRight.x + bike.pedalLeft.x ) / 2, xh = ( bike.gripRight.x + bike.gripLeft.x ) / 2, xr = bike.comRider.x;
	out.pedals = legs;
	out.hands = hold * Math.max( 0, ( weight * xr - legs * xp - ( weight - legs ) * xs ) / ( xh - xs ) );
	out.saddle = weight - out.hands - out.pedals;
	out.seat = clamp( ( weight * xr - legs * xp - out.hands * xh ) / out.saddle, xs - 60, xs + 115 );
	return out;

}

/**
 * How the road shares the weight between the wheels of a bicycle standing still on a slope,
 * held there by its front brake: the balance of moments about the rear tyre's patch.
 *
 * @param {BicycleModel} bike - Posed.
 * @param {number} slope - Radians, positive uphill.
 * @param {{rear: number, front: number, along: number, weight: number}} out - `along` is the pull of the weight down the road, which the braked tyre resists.
 * @return {Object} `out`.
 */
function loads( bike, slope, out ) {

	const weight = bike.mass * GRAVITY, span = bike.contactFront.x - bike.contactRear.x, x = bike.com.x - bike.contactRear.x, h = bike.com.y;
	out.weight = weight;
	out.front = weight * ( Math.cos( slope ) * x - Math.sin( slope ) * h ) / span;
	out.rear = weight * Math.cos( slope ) - out.front;
	out.along = weight * Math.sin( slope );
	return out;

}

/** Draws the two forces at a place where the rider rests on the bicycle: the rider's press down and the bicycle's press back up. */
function pressPair( ctx, R, v, newtons, I, u ) {

	R.push( ctx, v.x, v.y, v.z, 0, - 1, newtons, I.orange, u );
	R.push( ctx, v.x, v.y, v.z, 0, 1, newtons, I.pink, u );

}

// --- the tyre close up ------------------------------------------------------------------

const ROUGH = /*@__PURE__*/ ( () => {

	// the profile of the road's surface: stones of several sizes standing a little proud of the binder
	const out = new Float32Array( 97 );
	for ( let i = 0; i < out.length; i ++ ) out[ i ] = 0.9 * hash( i * 1.7 + 3 ) + 0.5 * hash( Math.floor( i / 3 ) * 5.1 + 11 ) + 0.35 * Math.sin( i * 0.9 );
	return out;

} )();
const TYRE_STIFFNESS = 240; // N for each millimetre a tyre at road pressure sinks

/**
 * Draws a round window on the place where a tyre meets the road, magnified: the tread
 * flattened against the stones of the asphalt for as far as the load has pressed it down.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cx - Middle of the window.
 * @param {number} cy
 * @param {number} r - Its radius, px.
 * @param {number} sink - How far the axle has come down, mm.
 * @param {number} span - Millimetres from the middle of the window to its edge.
 */
function lens( ctx, cx, cy, r, sink, span = 78 ) {

	const s = r / span, road = cy + r * 0.5, wheel = BICYCLE.wheelRadius, yc = road - ( wheel - sink ) * s;
	ctx.save();
	ctx.beginPath();
	ctx.arc( cx, cy, r, 0, TAU );
	ctx.clip();
	ctx.fillStyle = '#EEF0F2';
	ctx.fillRect( cx - r, cy - r, 2 * r, 2 * r );

	// the wheel above the road: tread, sidewall, rim
	ctx.save();
	ctx.beginPath();
	ctx.rect( cx - r, cy - r, 2 * r, road - 0.25 * s - ( cy - r ) );
	ctx.clip();
	disc( ctx, cx, yc, wheel * s, '#3D4046', '#24262A' );
	disc( ctx, cx, yc, ( wheel - 3.2 ) * s, '#CDAA7A', '#8B7350' );
	disc( ctx, cx, yc, ( wheel - 19 ) * s, '#C9CDD2', '#84888D' );
	disc( ctx, cx, yc, ( wheel - 31 ) * s, '#EEF0F2', '#84888D' );
	ctx.restore();

	// the asphalt, its stones standing into the rubber
	ctx.beginPath();
	ctx.moveTo( cx - r, cy + r );
	for ( let i = 0; i < ROUGH.length; i ++ ) ctx.lineTo( cx - r + 2 * r * i / ( ROUGH.length - 1 ), road + ( 0.55 - ROUGH[ i ] ) * 1.5 * s );
	ctx.lineTo( cx + r, cy + r );
	ctx.closePath();
	ctx.fillStyle = '#9A9DA3';
	ctx.fill();
	ctx.lineWidth = 1.2;
	ctx.strokeStyle = '#5E6167';
	ctx.stroke();
	for ( let i = 0; i < 60; i ++ ) {

		// stones in the binder
		const x = cx - r + 2 * r * hash( i * 7.3 + 1 ), y = road + ( 3.6 + 34 * hash( i * 3.1 + 5 ) ) * s, size = ( 1.6 + 3.2 * hash( i * 9.7 + 2 ) ) * s;
		ctx.beginPath();
		ctx.ellipse( x, y, size, size * ( 0.55 + 0.3 * hash( i + 40 ) ), hash( i * 2.3 ) * 3, 0, TAU );
		ctx.fillStyle = i % 3 === 0 ? '#B4B7BC' : i % 3 === 1 ? '#888B91' : '#A8ABB0';
		ctx.fill();

	}

	ctx.restore();
	ctx.beginPath();
	ctx.arc( cx, cy, r, 0, TAU );
	ctx.lineWidth = 1.6;
	ctx.strokeStyle = '#3D4046';
	ctx.stroke();

}

/** Strokes a circle. */
function circleStroke( ctx, x, y, r, color, width = 1.5 ) {

	ctx.beginPath();
	ctx.arc( x, y, r, 0, TAU );
	ctx.lineWidth = width;
	ctx.strokeStyle = color;
	ctx.stroke();

}

/** Joins a small circle to a large one with the two dashed lines that touch both, as a magnifier is drawn. */
function tangents( ctx, x0, y0, r0, x1, y1, r1, color ) {

	const d = Math.hypot( x1 - x0, y1 - y0 );
	if ( d <= Math.abs( r1 - r0 ) ) return;
	const base = Math.atan2( y1 - y0, x1 - x0 ), open = Math.acos( ( r0 - r1 ) / d );
	for ( let side = - 1; side <= 1; side += 2 ) {

		const a = base + side * open;
		rule( ctx, x0 + r0 * Math.cos( a ), y0 + r0 * Math.sin( a ), x1 + r1 * Math.cos( a ), y1 + r1 * Math.sin( a ), color, 1, DASH );

	}

}

// --- turning forces ---------------------------------------------------------------------

const ARC = /*@__PURE__*/ new Float32Array( 2 * 33 ), ARC_POINT = { x: 0, y: 0 };

/**
 * Draws a torque as an arrow bent round an axle of the bicycle, in the plane the bicycle
 * lies in, so that it turns with the view. It starts at the top and sweeps further the
 * larger the torque is.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} R - The rig.
 * @param {number} cx - The axle, mm.
 * @param {number} cy
 * @param {number} cz
 * @param {number} radius - mm.
 * @param {number} amount - -1 to 1; positive sweeps the way a wheel rolling forwards turns.
 * @param {{fill: string, ink: string}} tone
 * @param {number} u
 */
function turnArrow( ctx, R, cx, cy, cz, radius, amount, tone, u ) {

	const mag = Math.abs( amount );
	if ( mag < 0.004 ) return;
	const n = 32, k = sharpstep( 0, 0.16, mag ), sweep = - amount * Math.PI * 1.3, p = ARC_POINT;
	for ( let i = 0; i <= n; i ++ ) {

		const a = Math.PI / 2 + sweep * i / n;
		R.at( cx + radius * Math.cos( a ), cy + radius * Math.sin( a ), cz, p );
		ARC[ 2 * i ] = p.x;
		ARC[ 2 * i + 1 ] = p.y;

	}

	// the head takes the last part of the sweep; the band stops where the head begins
	let length = 0;
	for ( let i = 1; i <= n; i ++ ) length += Math.hypot( ARC[ 2 * i ] - ARC[ 2 * i - 2 ], ARC[ 2 * i + 1 ] - ARC[ 2 * i - 1 ] );
	const hl = Math.min( length * 0.6, ( 5 + 12 * k ) * u ), hw = ( 3 + 7 * k ) * u, sw = ( 3 + 4.5 * k ) * u, before = ctx.globalAlpha;
	let stop = n, back = 0;
	while ( stop > 1 && back < hl ) {

		back += Math.hypot( ARC[ 2 * stop ] - ARC[ 2 * stop - 2 ], ARC[ 2 * stop + 1 ] - ARC[ 2 * stop - 1 ] );
		stop --;

	}

	const ex = ARC[ 2 * n ], ey = ARC[ 2 * n + 1 ], bx = ARC[ 2 * stop ], by = ARC[ 2 * stop + 1 ], l = Math.hypot( ex - bx, ey - by ) || 1, tx = ( ex - bx ) / l, ty = ( ey - by ) / l;
	ctx.globalAlpha = before * sharpstep( 0.004, 0.03, mag );
	ctx.lineCap = 'butt';
	for ( let pass = 0; pass < 2; pass ++ ) {

		ctx.beginPath();
		ctx.moveTo( ARC[ 0 ], ARC[ 1 ] );
		for ( let i = 1; i <= stop; i ++ ) ctx.lineTo( ARC[ 2 * i ], ARC[ 2 * i + 1 ] );
		ctx.lineWidth = pass === 0 ? sw + 2.5 : sw;
		ctx.strokeStyle = pass === 0 ? tone.ink : tone.fill;
		ctx.stroke();
		ctx.beginPath();
		ctx.moveTo( ex, ey );
		ctx.lineTo( bx - ty * hw, by + tx * hw );
		ctx.lineTo( bx + ty * hw, by - tx * hw );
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
 * Where the upper run of the chain leaves a sprocket: the unit vector from the sprocket's
 * axle to that point, the same for both sprockets, and the direction the run travels in.
 *
 * @param {Object} layout - The bicycle's layout.
 * @param {{nx: number, ny: number, dx: number, dy: number}} out
 * @return {Object} `out`.
 */
function chainRun( layout, out ) {

	const ex = layout.bb[ 0 ] - layout.rear[ 0 ], ey = layout.bb[ 1 ] - layout.rear[ 1 ], c = Math.hypot( ex, ey ), sb = ( RING - COG ) / c, cb = Math.sqrt( 1 - sb * sb );
	out.nx = ( - sb * ex - cb * ey ) / c;
	out.ny = ( - sb * ey + cb * ex ) / c;
	out.dx = out.ny;
	out.dy = - out.nx;
	return out;

}

// --- riding in a straight line -------------------------------------------------------------

const TYRE = { B: 12, C: 1.6, D: 0.9, E: 0.6 };

/**
 * How hard a tyre grips for a given slip, as a fraction of the load that presses it on the
 * road: nearly straight through nothing, a peak at about one part in eight, then a slow fall
 * as more and more of the patch slides.
 *
 * @param {number} slip - ( wheel's rim speed - road speed ) / road speed.
 * @return {number} Positive when the road pushes the tyre forwards.
 */
function gripOf( slip ) {

	const b = TYRE.B * slip;
	return TYRE.D * Math.sin( TYRE.C * Math.atan( b - TYRE.E * ( b - Math.atan( b ) ) ) );

}

const STIFF = TYRE_STIFFNESS * 1000, DAMP = 2600; // N/m and N s/m of a tyre under its axle
const WHEEL_INERTIA = 0.12, PITCH_INERTIA = 12; // kg m²: one wheel about its axle; bicycle and rider about their centre of mass
const RELAX = 0.12; // m a tyre rolls before its slip catches up with its speeds
const BRAKE = 260; // N m, the most a brake can hold its wheel with
const LEG = 712, SPIN = 13.6; // N a leg pushes with at full effort on a still pedal, and the cadence in rad/s at which it can push no more
const AIR = 0.25; // drag of the air on a rider, N per (m/s)²

/**
 * A bicycle and rider riding in a straight line: one rigid body free to move along the
 * road, bounce on its tyres and pitch, two wheels that spin on their own, and tyres whose
 * grip follows their slip. The loads on the wheels come out of the motion, so braking hard
 * shifts them forwards and at last lifts the rear wheel.
 *
 * Set `effort`, `brakeFront`, `brakeRear`, `slope`, `air` and `rolling`, then call `step`.
 */
class Ride {

	/**
	 * @param {number} xc - The centre of mass ahead of the rear axle, m.
	 * @param {number} hc - And above the road, m.
	 * @param {number} mass - kg.
	 */
	constructor( xc, hc, mass ) {

		this.xc = xc;
		this.hc = hc;
		this.mass = mass;
		/** Slope of the road, radians, positive uphill. */
		this.slope = 0;
		/** How hard the rider pedals, 0 to 1. */
		this.effort = 0;
		/** How hard each brake is pulled, 0 to 1. */
		this.brakeFront = 0;
		this.brakeRear = 0;
		/** Drag of the air, N per (m/s)², and rolling resistance as a fraction of the weight. */
		this.air = 0;
		this.rolling = 0;
		/** When set, a rider who can no longer climb stops and holds the bicycle. */
		this.stall = false;
		this.reset( 0 );

	}

	/**
	 * Puts the bicycle on the road at rest on its tyres, rolling at `speed`.
	 *
	 * @param {number} speed - m/s.
	 * @param {number} [crank=0.6] - Crank angle, radians.
	 */
	reset( speed, crank = 0.6 ) {

		const w = this.mass * GRAVITY, c = Math.cos( this.slope ), s = Math.sin( this.slope ), up = RADIUS - this.hc;
		this.nf = w * ( c * this.xc - s * this.hc ) / WHEELBASE;
		this.nr = w * c - this.nf;
		/** Angle of the frame, radians anticlockwise seen from the right: negative with the nose down. */
		this.a = ( this.nr - this.nf ) / STIFF / WHEELBASE;
		this.x = 0;
		this.y = RADIUS - this.nr / STIFF - ( - this.xc * Math.sin( this.a ) + up * Math.cos( this.a ) );
		this.vx = speed;
		this.vy = this.va = 0;
		/** Each wheel's rate of turning and the angle it has turned through, forwards positive. */
		this.wr = this.wf = speed / RADIUS;
		this.ar = this.af = 0;
		/** Each tyre's slip. */
		this.kr = this.kf = 0;
		/** What the road does to each tyre, N: `n` out of the road, `f` along it. */
		this.fr = this.ff = 0;
		this.crank = crank;
		this.crankRate = 0;
		this.engage = 0;
		/** Push of the leg on the pedal going down, N. */
		this.pedal = 0;
		/** Acceleration along the road, m/s², smoothed. */
		this.accel = 0;
		this.lockedRear = this.lockedFront = this.stopped = this.over = false;
		this.time = 0;

	}

	/** Advances by `h` seconds in sixteen short steps. */
	step( h ) {

		for ( let i = 0; i < 16; i ++ ) this.advance( h / 16 );

	}

	/** One short step of `dt` seconds. */
	advance( dt ) {

		if ( this.over ) return;
		const R = RADIUS, xc = this.xc, up = R - this.hc, ca = Math.cos( this.a ), sa = Math.sin( this.a );
		// the axles as seen from the centre of mass
		const rxr = - xc * ca - up * sa, ryr = - xc * sa + up * ca, rxf = ( WHEELBASE - xc ) * ca - up * sa, ryf = ( WHEELBASE - xc ) * sa + up * ca;

		// each tyre is a spring under its axle
		const dr = R - ( this.y + ryr ), df = R - ( this.y + ryf );
		const nr = dr > 0 ? Math.max( 0, STIFF * dr - DAMP * ( this.vy + this.va * rxr ) ) : 0, nf = df > 0 ? Math.max( 0, STIFF * df - DAMP * ( this.vy + this.va * rxf ) ) : 0;
		const vr = this.vx - this.va * ryr, vf = this.vx - this.va * ryf;

		// the legs turn the crank through a freewheel, pushing hardest half way down each stroke
		this.engage += ( ( this.effort > 0.001 ? 1 : 0 ) - this.engage ) * Math.min( 1, dt * 14 );
		const rate = Math.max( 0, this.wr ) / BICYCLE.gear * this.engage, stroke = Math.abs( Math.sin( this.crank ) ), strength = LEG * this.effort * Math.max( 0, 1 - rate / SPIN ) * this.engage;
		this.pedal = strength * ( 0.3 + 0.7 * stroke );
		this.crankRate = rate;
		const drive = ( this.pedal * stroke + 0.12 * strength ) * CRANK / BICYCLE.gear;

		// slip follows the two speeds over a short length of road, and grip follows slip
		this.kr = clamp( this.kr + ( ( R * this.wr - vr ) - Math.abs( vr ) * this.kr ) / RELAX * dt, - 2, 2 );
		this.kf = clamp( this.kf + ( ( R * this.wf - vf ) - Math.abs( vf ) * this.kf ) / RELAX * dt, - 2, 2 );
		const fr = nr * gripOf( this.kr + 0.3 * ( 1 - smoothstep( 0.4, 1.5, Math.abs( vr ) ) ) * ( R * this.wr - vr ) );
		const ff = nf * gripOf( this.kf + 0.3 * ( 1 - smoothstep( 0.4, 1.5, Math.abs( vf ) ) ) * ( R * this.wf - vf ) );

		// each wheel: the brake is dry friction between the wheel and the frame, so it can hold them together
		const wr0 = this.wr, wf0 = this.wf;
		for ( let i = 0; i < 2; i ++ ) {

			const hold = BRAKE * ( i === 0 ? this.brakeRear : this.brakeFront ) * dt / WHEEL_INERTIA;
			let w = ( i === 0 ? this.wr + ( drive - fr * R ) * dt / WHEEL_INERTIA : this.wf - ff * R * dt / WHEEL_INERTIA );
			const locked = Math.abs( w + this.va ) <= hold;
			if ( locked ) w = - this.va;
			else w -= Math.sign( w + this.va ) * hold;
			if ( i === 0 ) {

				this.wr = w;
				this.lockedRear = locked && hold > 0 && Math.abs( vr ) > 0.3;

			} else {

				this.wf = w;
				this.lockedFront = locked && hold > 0 && Math.abs( vf ) > 0.3;

			}

		}

		// the body
		const m = this.mass, weight = m * GRAVITY;
		const resist = - this.air * this.vx * Math.abs( this.vx ) - this.rolling * weight * Math.tanh( this.vx * 20 );
		const ax = ( fr + ff + resist ) / m - GRAVITY * Math.sin( this.slope ), ay = ( nr + nf ) / m - GRAVITY * Math.cos( this.slope );
		const torque = rxr * nr - ( ryr - R ) * fr + rxf * nf - ( ryf - R ) * ff + WHEEL_INERTIA * ( this.wr - wr0 + this.wf - wf0 ) / dt;
		this.vx += ax * dt;
		this.vy += ay * dt;
		this.va += torque / PITCH_INERTIA * dt;
		this.x += this.vx * dt;
		this.y += this.vy * dt;
		this.a += this.va * dt;
		this.crank += rate * dt;
		this.ar += this.wr * dt;
		this.af += this.wf * dt;
		this.time += dt;

		const held = this.brakeFront > 0.02 || this.brakeRear > 0.02 || ( this.stall && ax < 0 );
		this.stopped = held && Math.abs( this.vx ) < 0.03 && nr > 0 && nf > 0;
		if ( this.stopped ) this.vx = this.wr = this.wf = this.kr = this.kf = 0;
		if ( - this.a > 1.3 ) this.over = true;

		const blend = Math.min( 1, dt * 50 );
		this.nr += ( nr - this.nr ) * blend;
		this.nf += ( nf - this.nf ) * blend;
		this.fr += ( ( this.stopped ? 0 : fr ) - this.fr ) * blend;
		this.ff += ( ( this.stopped ? 0 : ff ) - this.ff ) * blend;
		this.accel += ( ( this.stopped ? 0 : ax ) - this.accel ) * Math.min( 1, dt * 25 );

	}

}

/**
 * A rig whose bicycle follows a `Ride`: `R.ride` is the simulation and `R.follow()` poses the
 * model from it.
 *
 * @param {Object} [o] - As for `rig`.
 * @return {Object}
 */
function rideRig( o ) {

	const R = rig( o ), bike = R.bike, state = R.state;
	bike.pose( state );
	const ride = R.ride = new Ride( bike.com.x / 1000, bike.com.y / 1000, bike.mass );
	R.follow = () => {

		const pitch = Math.max( 0, - ride.a - 0.004 );
		state.pitch = pitch;
		state.crank = ride.crank;
		state.rearSpin = ride.ar - pitch;
		state.frontSpin = ride.af - pitch;
		state.brakeFront = ride.brakeFront;
		state.brakeRear = ride.brakeRear;
		state.distance = ride.x * 1000;

	};

	return R;

}

// --- the patch a tyre stands on -----------------------------------------------------------

const CROWN = BICYCLE.wheelRadius - BICYCLE.tyreRadius; // mm from the axle to the middle of the tyre's round section

/** Half the length of the patch at a distance `z` to the side of its middle, for a tyre sunk by `sink`, mm: where a ring-shaped tyre is cut by the plane of the road. */
function patchHalf( z, sink ) {

	const rho = BICYCLE.tyreRadius, d = CROWN + Math.sqrt( Math.max( 0, rho * rho - z * z ) ), r = BICYCLE.wheelRadius - sink;
	return d > r ? Math.sqrt( d * d - r * r ) : 0;

}

/** Half the width of that patch, mm. */
const patchSide = ( sink ) => Math.sqrt( Math.max( 0, 2 * BICYCLE.tyreRadius * sink - sink * sink ) );

/** The area of the patch, mm². */
function patchArea( sink ) {

	const b = patchSide( sink ), n = 24;
	let sum = 0;
	for ( let i = 0; i < n; i ++ ) sum += patchHalf( b * ( ( i + 0.5 ) / n * 2 - 1 ), sink );
	return sum * 2 * ( 2 * b / n );

}

/** How far a tyre sinks before its patch has a given area, mm. */
function sinkFor( area ) {

	let lo = 0, hi = 11;
	for ( let i = 0; i < 26; i ++ ) {

		const mid = ( lo + hi ) / 2;
		if ( patchArea( mid ) < area ) lo = mid;
		else hi = mid;

	}

	return ( lo + hi ) / 2;

}

/** Shows only the front wheel of a rig's bicycle. */
function wheelOnly( R ) {

	R.bike.show( { frame: false, fork: false, cockpit: false, saddle: false, drivetrain: false, rearWheel: false, brakes: false } );
	for ( const o of R.bike.groups.frontWheel ) if ( o !== R.bike.frontWheel ) o.visible = false; // the quick release goes with the fork
	return R;

}

const GRIP_CURVE = /*@__PURE__*/ ( () => {

	const out = new Float32Array( 201 );
	for ( let i = 0; i < out.length; i ++ ) out[ i ] = gripOf( ( i / ( out.length - 1 ) - 0.5 ) );
	return out;

} )();

/**
 * Marks left on the road by a locked tyre: a few stretches, each from where the wheel locked
 * to where it let go, kept as distances along the road.
 *
 * @return {{update: function(boolean, number):void, draw: Function, clear: function():void}}
 */
function skidMarks() {

	const from = new Float32Array( 8 ), to = new Float32Array( 8 ), a = { x: 0, y: 0 }, b = { x: 0, y: 0 }, c = { x: 0, y: 0 }, d = { x: 0, y: 0 };
	let count = 0, open = false;
	return {
		/** Call every step with whether the tyre is sliding and how far the bicycle has come, mm. */
		update( sliding, distance ) {

			if ( sliding && ! open ) {

				from[ count % 8 ] = distance;
				count ++;

			}

			if ( sliding ) to[ ( count - 1 ) % 8 ] = distance;
			open = sliding;

		},
		/** Draws the marks under a tyre that touches the road at `x` when the bicycle has come `distance`. */
		draw( ctx, R, x, distance ) {

			for ( let i = 0; i < Math.min( count, 8 ); i ++ ) {

				const x0 = Math.max( - 5200, x + from[ i ] - distance ), x1 = x + to[ i ] - distance;
				if ( x1 < - 5200 || x1 - x0 < 1 ) continue;
				R.at( x0, 0, - 11, a );
				R.at( x1, 0, - 11, b );
				R.at( x1, 0, 11, c );
				R.at( x0, 0, 11, d );
				quad( ctx, a, b, c, d, 'rgba(40,42,46,0.5)' );

			}

		},
		clear() {

			count = 0;
			open = false;

		}
	};

}

// --- the figures ----------------------------------------------------------------------

const HOLD_FROM = 0.7, HOLD_TO = 0.86; // the lean of the back between which the hands come to rest on the bar
const torsoOf = ( t ) => 0.18 + 0.92 * t, torsoBack = ( a ) => ( a - 0.18 ) / 0.92;
const leanText = ( t ) => t < 0.3 ? 'sitting up' : t < 0.7 ? 'leaning forward' : 'low over the bar';

export const figures = [
	{
		id: 'ride-weight',
		title: 'Pressing down and being held up',
		text: 'A rider coasting along <span class="naz-c1">presses down</span> on the saddle, the pedals and the handlebar, each of them <span class="naz-c4">presses back up</span> exactly as hard, and the bicycle passes the whole load on through its tyres, which <span class="naz-c5">press on the road</span> while the road <span class="naz-c3">holds them up</span>, and the slider leans the rider forward or sits them up to move the load from one place to another.',
		controls: [ 'slider' ],
		build( container, leanEl ) {

			const I = inks(), R = rig(), bike = R.bike, S = { saddle: 0, pedals: 0, hands: 0, seat: 0 }, seat = new Vector3(), N = { rear: 0, front: 0, along: 0, weight: 0 };
			const rearText = reading( ' N' ), frontText = reading( ' N' ), p = { x: 0, y: 0 };
			const fig = new Figure( container, {
				aspect: 1.25,
				animated: true,
				label: 'A rider coasting on a bicycle with the forces at the saddle, pedals, hands and tyres',
				params: { torso: bike.torsoRest },
				update( f, dt ) {

					R.state.distance += dt * 3200;

				},
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 );
					R.state.torso = f.params.torso;
					R.aim( f, 1190, 495, 715 );
					R.road( ctx, f, R.state.distance );
					R.render( f );
					supports( bike, 0.3 * bike.riderMass * GRAVITY, smoothstep( HOLD_FROM, HOLD_TO, f.params.torso ), S );
					loads( bike, 0, N );

					// each place the rider touches the bicycle: the rider's press and the press back
					pressPair( ctx, R, seat.copy( bike.saddleTop ).setX( S.seat ), S.saddle, I, u );
					pressPair( ctx, R, bike.pedalLeft, S.pedals / 2, I, u );
					pressPair( ctx, R, bike.pedalRight, S.pedals / 2, I, u );
					pressPair( ctx, R, bike.gripRight, S.hands, I, u );

					// each tyre on the road
					for ( let i = 0; i < 2; i ++ ) {

						const c = i === 0 ? bike.contactRear : bike.contactFront, n = i === 0 ? N.rear : N.front;
						R.push( ctx, c.x, 0, 0, 0, - 1, n, I.red, u );
						R.push( ctx, c.x, 0, 0, 0, 1, n, I.blue, u );
						R.at( c.x, - n * NEWTON, 0, p );
						write( ctx, i === 0 ? rearText( n ) : frontText( n ), p.x, p.y + size * 0.8, I.blue.ink, size );

					}

				}
			} );
			fig.slider( leanEl, 'torso', { label: 'How far the rider leans forward', map: torsoOf, unmap: torsoBack, format: leanText, color: I.yellow.fill } );
			return fig;

		}
	},
	{
		id: 'ride-balance',
		title: 'How the wheels share the weight',
		text: 'Everything the bicycle and its rider weigh can be treated as <span class="naz-c5">one force</span> pulling down at their common centre of mass, marked in black between the rider\'s own centre in yellow and the bicycle\'s in grey, and since nothing is turning, the <span class="naz-c3">two pushes of the road</span> must have equal moments about that point, so the wheel that stands nearer to it carries more, which you can see in the two shaded rectangles of equal area as the slider moves the rider.',
		controls: [ 'slider' ],
		build( container, leanEl ) {

			const I = inks(), R = rig(), bike = R.bike, N = { rear: 0, front: 0, along: 0, weight: 0 };
			const rearText = reading( ' m', 2 ), frontText = reading( ' m', 2 ), rearN = reading( ' N × ' ), frontN = reading( ' N × ' ), weightText = reading( ' N' ), p = { x: 0, y: 0 }, q = { x: 0, y: 0 }, r = { x: 0, y: 0 }, t = { x: 0, y: 0 };
			const fig = new Figure( container, {
				aspect: 1.25,
				label: 'A rider on a bicycle with the centre of mass, the weight and the two forces from the road',
				params: { torso: bike.torsoRest },
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 );
					R.state.torso = f.params.torso;
					R.aim( f, 1190, 495, 640 );
					R.road( ctx, f, 0 );
					R.render( f );
					loads( bike, 0, N );
					const com = bike.com, xr = bike.contactRear.x, xf = bike.contactFront.x, top = 0;

					// the two moments as rectangles: a force high and its arm wide
					for ( let i = 0; i < 2; i ++ ) {

						const n = i === 0 ? N.rear : N.front, x0 = i === 0 ? xr : com.x, x1 = i === 0 ? com.x : xf;
						R.at( x0, top, 0, p );
						R.at( x1, top, 0, q );
						R.at( x1, top - n * NEWTON, 0, r );
						R.at( x0, top - n * NEWTON, 0, t );
						quad( ctx, p, q, r, t, I.blue.soft );
						ctx.lineWidth = 1;
						ctx.strokeStyle = withAlpha( I.blue.fill, 0.6 );
						ctx.stroke();

					}

					R.at( com.x, com.y, 0, p );
					R.at( com.x, top - Math.max( N.rear, N.front ) * NEWTON - 70, 0, q );
					rule( ctx, p.x, p.y, q.x, q.y, I.line, 1.25, DASH );
					const row = q.y + size * 0.9;
					write( ctx, rearN( N.rear ) + rearText( ( com.x - xr ) / 1000 ), q.x - 8 * u, row, I.blue.ink, size, 'right' );
					write( ctx, frontN( N.front ) + frontText( ( xf - com.x ) / 1000 ), q.x + 8 * u, row, I.blue.ink, size, 'left' );

					// the road's two pushes, the weight and the three centres
					R.push( ctx, xr, 0, 0, 0, 1, N.rear, I.blue, u );
					R.push( ctx, xf, 0, 0, 0, 1, N.front, I.blue, u );
					const tip = R.push( ctx, com.x, com.y, 0, 0, - 1, N.weight, I.red, u, true );
					write( ctx, weightText( N.weight ), tip.x + 12 * u, tip.y - 26 * u, I.red.ink, size, 'left' );
					R.at( bike.comBike.x, bike.comBike.y, 0, q );
					centreMark( ctx, q.x, q.y, 6 * u, '#7E848C' );
					R.at( bike.comRider.x, bike.comRider.y, 0, q );
					centreMark( ctx, q.x, q.y, 6 * u, shade( I.yellow.fill, 0.62 ) );
					centreMark( ctx, p.x, p.y, 8.5 * u );

				}
			} );
			fig.slider( leanEl, 'torso', { label: 'How far the rider leans forward', map: torsoOf, unmap: torsoBack, format: leanText, color: I.yellow.fill } );
			return fig;

		}
	},
	{
		id: 'ride-slope',
		title: 'Standing on a slope',
		text: 'On a slope the <span class="naz-c5">weight</span> still pulls straight down, but the road can only <span class="naz-c3">push squarely out of its own surface</span>, so the line of the weight now meets the road nearer to the lower wheel and loads it more, while the part of the weight that points down the hill has to be held by <span class="naz-c2">the grip of a braked tyre</span>, which is drawn here on the front wheel.',
		controls: [ 'slider' ],
		build( container, slopeEl ) {

			const I = inks(), R = rig(), bike = R.bike, N = { rear: 0, front: 0, along: 0, weight: 0 };
			const rearN = reading( ' N' ), frontN = reading( ' N' ), gripN = reading( ' N' ), slopeText = reading( '°', 0 ), p = { x: 0, y: 0 }, q = { x: 0, y: 0 }, r = { x: 0, y: 0 }, t = { x: 0, y: 0 };
			const fig = new Figure( container, {
				aspect: 1.25,
				label: 'A bicycle and rider held on a slope, with the weight and the forces from the road',
				params: { slope: 7 * DEG },
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 ), slope = f.params.slope, cs = Math.cos( slope ), sn = Math.sin( slope );
					R.state.brakeFront = smoothstep( 0, 1.5 * DEG, Math.abs( slope ) );
					R.aim( f, 1190, 495, 640, slope );
					R.road( ctx, f, 0 );
					R.render( f );
					loads( bike, slope, N );
					const com = bike.com, xr = bike.contactRear.x, xf = bike.contactFront.x, top = 0, foot = com.x - com.y * sn / cs;

					for ( let i = 0; i < 2; i ++ ) {

						const n = i === 0 ? N.rear : N.front, x0 = i === 0 ? xr : foot, x1 = i === 0 ? foot : xf;
						R.at( x0, top, 0, p );
						R.at( x1, top, 0, q );
						R.at( x1, top - n * NEWTON, 0, r );
						R.at( x0, top - n * NEWTON, 0, t );
						quad( ctx, p, q, r, t, I.blue.soft );
						ctx.lineWidth = 1;
						ctx.strokeStyle = withAlpha( I.blue.fill, 0.6 );
						ctx.stroke();
						R.at( i === 0 ? xr : xf, top - n * NEWTON, 0, p );
						write( ctx, i === 0 ? rearN( n ) : frontN( n ), p.x, p.y + size * 0.9, I.blue.ink, size );

					}

					// a level line to measure the slope from
					R.at( xr - 520 * cs, 520 * sn, 0, p );
					R.at( xr + 1750 * cs, - 1750 * sn, 0, q );
					rule( ctx, p.x, p.y, q.x, q.y, I.line, 1, DASH );
					write( ctx, slopeText( Math.abs( slope ) / DEG ), q.x + 6 * u, q.y - Math.sign( slope ) * size * 0.75, I.text, size, 'left', smoothstep( 0.4 * DEG, 1.5 * DEG, Math.abs( slope ) ) );

					// the line of the weight down to the road
					R.at( com.x, com.y, 0, p );
					R.at( foot + 420 * sn, - 420 * cs, 0, q );
					rule( ctx, p.x, p.y, q.x, q.y, I.line, 1.25, DASH );

					R.push( ctx, xr, 0, 0, 0, 1, N.rear, I.blue, u );
					R.push( ctx, xf, 0, 0, 0, 1, N.front, I.blue, u );
					const tail = R.push( ctx, xf, 0, 0, Math.sign( N.along ), 0, Math.abs( N.along ) * 2, I.teal, u );
					write( ctx, gripN( Math.abs( N.along ) ), tail.x, tail.y - size * 0.95, I.teal.ink, size, 'center', smoothstep( 20, 50, Math.abs( N.along ) ) );
					R.push( ctx, com.x, com.y, 0, - sn, - cs, N.weight, I.red, u, true );
					centreMark( ctx, p.x, p.y, 8.5 * u );

				}
			} );
			fig.slider( slopeEl, 'slope', { label: 'Slope of the road', map: ( v ) => ( v * 2 - 1 ) * 12 * DEG, unmap: ( a ) => ( a / ( 12 * DEG ) + 1 ) / 2, format: ( v ) => `${ Math.abs( Math.round( ( v * 2 - 1 ) * 12 ) ) } degrees ${ v < 0.5 ? 'downhill' : 'uphill' }`, color: I.blue.fill } );
			return fig;

		}
	},
	{
		id: 'ride-tyre',
		title: 'How the road pushes back',
		text: 'The road pushes back because the tyre gives way, and the two round windows magnify the places where the tyres stand on the rough stones of the asphalt to show each tread pressed flat over a length that grows with the load on that wheel, until the air inside pushes down on the flattened patch as hard as <span class="naz-c3">the road pushes up</span>, which you can follow by moving the rider with the slider.',
		controls: [ 'slider' ],
		build( container, leanEl ) {

			const I = inks(), R = rig(), bike = R.bike, N = { rear: 0, front: 0, along: 0, weight: 0 };
			const rearText = reading( ' mm flat' ), frontText = reading( ' mm flat' ), rearN = reading( ' N' ), frontN = reading( ' N' ), p = { x: 0, y: 0 };
			const fig = new Figure( container, {
				aspect: 1.25,
				label: 'A rider on a bicycle with two magnified views of the tyres pressed flat against the road',
				params: { torso: bike.torsoRest },
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 ), W = f.width, H = f.height;
					R.state.torso = f.params.torso;
					R.aim( f, 1300, 495, 930 );
					R.road( ctx, f, 0 );
					R.render( f );
					loads( bike, 0, N );
					const r = W * 0.135;
					for ( let i = 0; i < 2; i ++ ) {

						const n = i === 0 ? N.rear : N.front, c = i === 0 ? bike.contactRear : bike.contactFront, sink = n / TYRE_STIFFNESS;
						const cx = i === 0 ? r + 10 * u : W - r - 10 * u, cy = r + H * 0.09, flat = 2 * Math.sqrt( 2 * BICYCLE.wheelRadius * sink - sink * sink );
						R.at( c.x, 0, 0, p );
						circleStroke( ctx, p.x, p.y, 7 * u, I.ink );
						tangents( ctx, p.x, p.y, 7 * u, cx, cy, r, I.line );
						lens( ctx, cx, cy, r, sink );
						const base = cy + r * 0.5;
						force( ctx, cx, base + n * 0.13 * u + 6 * u, cx, base + 2 * u, I.blue, u );
						write( ctx, i === 0 ? rearN( n ) : frontN( n ), cx + 14 * u, base + 0.28 * r, I.blue.ink, size, 'left' );
						write( ctx, i === 0 ? rearText( flat ) : frontText( flat ), cx, cy - r - size * 0.8, I.text, size );

					}

				}
			} );
			fig.slider( leanEl, 'torso', { label: 'How far the rider leans forward', map: torsoOf, unmap: torsoBack, format: leanText, color: I.yellow.fill } );
			return fig;

		}
	},
	{
		id: 'ride-pedalling',
		title: 'Weight on the pedals',
		text: 'Once the rider pedals, the loads keep changing, because a leg that <span class="naz-c1">pushes a pedal down</span> lifts that much weight off the saddle and the hands, yet the <span class="naz-c3">two pushes of the road</span> hardly notice, since they answer only to where the centre of mass is and not to which part of the bicycle the rider happens to be standing on.',
		build( container ) {

			const I = inks(), R = rig(), bike = R.bike, N = { rear: 0, front: 0, along: 0, weight: 0 };
			const rearText = reading( ' N' ), frontText = reading( ' N' ), pedalText = reading( ' N' ), saddleText = reading( ' N' ), p = { x: 0, y: 0 };
			let angle = 0.6;
			const fig = new Figure( container, {
				aspect: 1.25,
				animated: true,
				label: 'A rider pedalling slowly, with the changing forces on the pedals, saddle and hands',
				update( f, dt ) {

					angle += dt * 1.9;

				},
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 ), weight = bike.riderMass * GRAVITY;
					R.state.crank = angle;
					R.state.distance = angle * BICYCLE.gear * BICYCLE.wheelRadius;
					R.aim( f, 1190, 495, 715 );
					R.road( ctx, f, R.state.distance );
					R.render( f );
					loads( bike, 0, N );

					// the legs press hardest half way down each stroke; the saddle and the hands take the rest
					const right = weight * ( 0.1 + 0.5 * Math.pow( Math.max( 0, Math.sin( angle ) ), 1.2 ) ), left = weight * ( 0.1 + 0.5 * Math.pow( Math.max( 0, - Math.sin( angle ) ), 1.2 ) );
					const xs = bike.saddleTop.x, xh = bike.gripRight.x, rest = weight - right - left;
					const hands = Math.max( 0, ( weight * bike.comRider.x - right * bike.pedalRight.x - left * bike.pedalLeft.x - rest * xs ) / ( xh - xs ) ), saddle = rest - hands;
					pressPair( ctx, R, bike.pedalLeft, left, I, u );
					pressPair( ctx, R, bike.saddleTop, saddle, I, u );
					pressPair( ctx, R, bike.gripRight, hands, I, u );
					pressPair( ctx, R, bike.pedalRight, right, I, u );
					R.at( bike.saddleTop.x - 150, bike.saddleTop.y + 40, 0, p );
					write( ctx, saddleText( saddle ), p.x, p.y, I.orange.ink, size, 'right' );
					const strong = right > left ? bike.pedalRight : bike.pedalLeft;
					R.at( strong.x, strong.y + Math.max( right, left ) * NEWTON * 0.6, 0, p );
					write( ctx, pedalText( Math.max( right, left ) ), p.x + 14 * u, p.y, I.orange.ink, size, 'left', smoothstep( 0.25, 0.4, Math.max( right, left ) / weight ) );
					for ( let i = 0; i < 2; i ++ ) {

						const c = i === 0 ? bike.contactRear : bike.contactFront, n = i === 0 ? N.rear : N.front;
						R.push( ctx, c.x, 0, 0, 0, - 1, n, I.red, u );
						R.push( ctx, c.x, 0, 0, 0, 1, n, I.blue, u );
						R.at( c.x, - n * NEWTON, 0, p );
						write( ctx, i === 0 ? rearText( n ) : frontText( n ), p.x, p.y + size * 0.8, I.blue.ink, size );

					}

				}
			} );
			return fig;

		}
	},
	{
		id: 'ride-drive',
		title: 'From the pedal to the road',
		text: 'To move forwards the rider <span class="naz-c1">pushes a pedal down</span>, which turns the crank and the chainring bolted to it, the chainring <span class="naz-c0">pulls the top of the chain</span> forwards, the chain turns the small sprocket on the rear wheel, and the tyre pushes back against the road so that <span class="naz-c2">the road pushes the bicycle forwards</span>, and you can drag the view round and move the crank with the slider to see that the same push turns it hardest when the crank lies level.',
		controls: [ 'slider' ],
		build( container, crankEl ) {

			const I = inks(), R = rig( { rider: false, drag: true, euler: [ 0.22, - 0.42, 0 ] } ), bike = R.bike, run = chainRun( bike.layout, {} );
			const chainText = reading( ' N' ), roadText = reading( ' N' ), p = { x: 0, y: 0 }, push = 400;
			const fig = new Figure( container, {
				aspect: 1.5,
				control: R.control,
				label: 'The cranks, chain and rear wheel of a bicycle with the forces that drive it',
				params: { crank: Math.PI / 2 },
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 ), angle = f.params.crank, L = bike.layout;
					R.state.crank = angle;
					R.state.distance = angle * BICYCLE.gear * BICYCLE.wheelRadius;
					R.aim( f, 400, 250, 300 );
					R.at( - 900, 0, 0, p );
					const x0 = p.x, y0 = p.y;
					R.at( 1900, 0, 0, p );
					rule( ctx, x0, y0, p.x, p.y, I.line, 1.5 );
					R.render( f );
					const torque = push * CRANK * Math.sin( angle ), chain = torque / ( RING / 1000 ), road = torque / BICYCLE.gear / RADIUS, z = BICYCLE.chainline;

					turnArrow( ctx, R, L.bb[ 0 ], L.bb[ 1 ], z + 26, 62, torque / 70, I.orange, u );
					turnArrow( ctx, R, 0, L.rear[ 1 ], z + 14, 46, torque / BICYCLE.gear / 70 * 2, I.yellow, u );
					const pedal = bike.pedalRight;
					R.push( ctx, pedal.x, pedal.y + 14, pedal.z, 0, - 1, push, I.orange, u );
					R.at( pedal.x, pedal.y + 14 + push * NEWTON, pedal.z, p );
					write( ctx, '400 N', p.x, p.y - size * 0.8, I.orange.ink, size );

					// the pull in the upper run of the chain, drawn half way along it
					const mx = ( L.bb[ 0 ] + RING * run.nx + COG * run.nx ) / 2, my = ( L.bb[ 1 ] + RING * run.ny + L.rear[ 1 ] + COG * run.ny ) / 2, half = chain * NEWTON * 0.25;
					R.push( ctx, mx - run.dx * half, my - run.dy * half + 16, z, run.dx, run.dy, chain * 0.5, I.yellow, u, true );
					R.at( mx, my + 16, z, p );
					write( ctx, chainText( chain ), p.x, p.y - size * 1.25, shade( I.yellow.fill, 0.62 ), size, 'center', smoothstep( 40, 120, chain ) );

					const tail = R.push( ctx, 0, 0, 0, 1, 0, road * 3, I.teal, u );
					write( ctx, roadText( road ), tail.x - 8 * u, tail.y, I.teal.ink, size, 'right', smoothstep( 6, 16, road ) );

				}
			} );
			fig.slider( crankEl, 'crank', { label: 'Where the crank is in its stroke', map: ( t ) => ( 10 + 160 * t ) * DEG, unmap: ( a ) => ( a / DEG - 10 ) / 160, format: ( t ) => `${ Math.round( 10 + 160 * t ) } degrees past the top`, color: I.orange.fill } );
			return fig;

		}
	},
	{
		id: 'ride-crank',
		title: 'The crank as a lever',
		text: 'The crank and its chainring are a lever that turns about the axle between them, with <span class="naz-c1">the foot pushing</span> at the end of a long arm and <span class="naz-c0">the chain pulling back</span> on the short arm that is the radius of the chainring, so the two moments balance only when the chain pulls nearly twice as hard as the foot pushes, as the numbers under the figure show for any push you choose with the slider.',
		controls: [ 'slider' ],
		build( container, pushEl ) {

			const I = inks(), R = rig( { rider: false } ), bike = R.bike, run = chainRun( bike.layout, {} ), text = balance( 'mm' ), chainText = reading( ' N' ), pushText = reading( ' N' ), p = { x: 0, y: 0 }, q = { x: 0, y: 0 };
			const fig = new Figure( container, {
				aspect: 1.6,
				label: 'A crank and chainring from the side with the push on the pedal and the pull of the chain',
				params: { push: 400 },
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 ), L = bike.layout, push = f.params.push, z = 130, bx = L.bb[ 0 ], by = L.bb[ 1 ];
					R.state.crank = Math.PI / 2;
					R.aim( f, 200, bx + 10, by + 6 );
					R.render( f );
					const chain = push * BICYCLE.crank / RING, tx = bx + RING * run.nx, ty = by + RING * run.ny, k = 0.42;

					// the two arms of the lever
					R.at( bx, by, z, p );
					R.at( bx + BICYCLE.crank, by, z, q );
					rule( ctx, p.x, p.y, q.x, q.y, I.orange.fill, 3.5 * u );
					R.at( tx, ty, z, q );
					rule( ctx, p.x, p.y, q.x, q.y, I.yellow.fill, 3.5 * u );
					ctx.beginPath();
					ctx.arc( p.x, p.y, 4.5 * u, 0, TAU );
					ctx.fillStyle = I.ink;
					ctx.fill();

					const tail = R.push( ctx, bx + BICYCLE.crank, by, z, 0, - 1, push * k, I.orange, u ), pushX = tail.x, pushY = tail.y;
					const tip = R.push( ctx, tx, ty, z, - run.dx, - run.dy, chain * k, I.yellow, u, true );
					write( ctx, chainText( chain ), tip.x - 8 * u, tip.y, shade( I.yellow.fill, 0.62 ), size, 'right', smoothstep( 4, 30, push ) );
					write( ctx, pushText( push ), pushX, pushY - size * 0.8, I.orange.ink, size, 'center', smoothstep( 4, 30, push ) );
					write( ctx, text( push, BICYCLE.crank, chain, RING ), f.width / 2, f.height - size * 1.1, I.text, size, 'center', smoothstep( 4, 30, push ) );

				}
			} );
			fig.slider( pushEl, 'push', { label: 'Push on the pedal', map: ( t ) => 600 * t, unmap: ( v ) => v / 600, format: ( t ) => `${ Math.round( 600 * t ) } newtons`, color: I.orange.fill } );
			return fig;

		}
	},
	{
		id: 'ride-sprocket',
		title: 'The wheel as a lever',
		text: 'The rear wheel is a lever too, but one that gives force away, since <span class="naz-c0">the chain pulls</span> on the small radius of the sprocket while <span class="naz-c2">the road pushes</span> on the tyre nine times as far from the axle, which leaves only about a fifth of the push on the pedal to drive the bicycle forwards and in return moves the bicycle more than five times as far as the foot travels.',
		controls: [ 'slider' ],
		build( container, pushEl ) {

			const I = inks(), R = rig( { rider: false } ), bike = R.bike, run = chainRun( bike.layout, {} ), text = balance( 'mm' ), chainText = reading( ' N' ), roadText = reading( ' N' ), p = { x: 0, y: 0 }, q = { x: 0, y: 0 };
			const fig = new Figure( container, {
				aspect: 1.6,
				label: 'A rear wheel from the side with the pull of the chain on its sprocket and the push of the road on its tyre',
				params: { push: 400 },
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 ), L = bike.layout, push = f.params.push, z = 130, ay = L.rear[ 1 ];
					R.state.crank = Math.PI / 2;
					R.aim( f, 265, 150, 215 );
					R.at( - 900, 0, 0, p );
					R.at( 1900, 0, 0, q );
					rule( ctx, p.x, p.y, q.x, q.y, I.line, 1.5 );
					R.render( f );
					const chain = push * BICYCLE.crank / RING, road = chain * COG / BICYCLE.wheelRadius, tx = COG * run.nx, ty = ay + COG * run.ny, k = 0.42;

					R.at( 0, ay, z, p );
					R.at( 0, 0, z, q );
					rule( ctx, p.x, p.y, q.x, q.y, I.teal.fill, 3.5 * u );
					R.at( tx, ty, z, q );
					rule( ctx, p.x, p.y, q.x, q.y, I.yellow.fill, 3.5 * u );
					ctx.beginPath();
					ctx.arc( p.x, p.y, 4.5 * u, 0, TAU );
					ctx.fillStyle = I.ink;
					ctx.fill();

					const tip = R.push( ctx, tx, ty, z, run.dx, run.dy, chain * k, I.yellow, u, true );
					write( ctx, chainText( chain ), tip.x + 8 * u, tip.y, shade( I.yellow.fill, 0.62 ), size, 'left', smoothstep( 4, 30, push ) );
					const end = R.push( ctx, 0, 0, z, 1, 0, road * k, I.teal, u, true );
					write( ctx, roadText( road ), end.x + 8 * u, end.y - size * 0.75, I.teal.ink, size, 'left', smoothstep( 4, 30, push ) );
					write( ctx, text( chain, COG, road, BICYCLE.wheelRadius ), f.width * 0.985, size * 1.1, I.text, size, 'right', smoothstep( 4, 30, push ) );

				}
			} );
			fig.slider( pushEl, 'push', { label: 'Push on the pedal', map: ( t ) => 600 * t, unmap: ( v ) => v / 600, format: ( t ) => `${ Math.round( 600 * t ) } newtons`, color: I.orange.fill } );
			return fig;

		}
	},
	{
		id: 'ride-push',
		title: 'Setting off',
		text: 'Put together, each <span class="naz-c1">push of a leg</span> becomes a <span class="naz-c2">push of the road</span> on the rear tyre that comes and goes with the stroke, and because nothing here holds the bicycle back, every one of them adds a little speed, until the legs are turning so fast that they can no longer press on pedals that keep falling away beneath them.',
		controls: [ 'slider' ],
		build( container, effortEl ) {

			const I = inks(), R = rideRig(), bike = R.bike, ride = R.ride, roadText = reading( ' N' );
			const fig = new Figure( container, {
				aspect: 1.25,
				animated: true,
				resettable: true,
				fixedStep: STEP,
				label: 'A rider pedalling away from rest, with the push on the pedal, the push of the road and a speedometer',
				params: { effort: 0.6 },
				reset() {

					ride.reset( 0 );

				},
				step( f, h ) {

					ride.effort = f.params.effort;
					ride.step( h );

				},
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 );
					R.follow();
					R.aim( f, 1190, 495, 715 );
					R.road( ctx, f, R.state.distance );
					R.render( f );
					const pedal = Math.sin( ride.crank ) > 0 ? bike.pedalRight : bike.pedalLeft;
					R.push( ctx, pedal.x, pedal.y + 12, 0, 0, - 1, ride.pedal, I.orange, u );
					const tail = R.push( ctx, 0, 0, 0, 1, 0, Math.max( 0, ride.fr ) * 3, I.teal, u );
					write( ctx, roadText( Math.max( 0, ride.fr ) ), tail.x - 8 * u, tail.y, I.teal.ink, size, 'right', smoothstep( 4, 12, ride.fr ) );
					computer( ctx, 16 * u, 16 * u, 150 * u, ride.vx );

				}
			} );
			fig.slider( effortEl, 'effort', { label: 'How hard the rider pedals', format: ( t ) => `${ Math.round( t * 100 ) } percent`, color: I.orange.fill } );
			return fig;

		}
	},
	{
		id: 'ride-brake',
		title: 'A brake',
		text: 'To slow down, <span class="naz-c1">the hand squeezes a lever</span> on the handlebar, the lever pulls a steel cable through its housing, and the cable draws the two arms of the caliper together so that <span class="naz-c5">a pair of rubber pads pinch the rim</span> of the turning wheel and rub against it, which you can try with the slider while dragging the view round.',
		controls: [ 'slider' ],
		build( container, pullEl ) {

			const I = inks(), R = rig( { rider: false, drag: true, euler: [ 0.2, - 2.25, 0 ] } ), bike = R.bike, a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
			const fig = new Figure( container, {
				aspect: 1.5,
				control: R.control,
				label: 'The handlebar, brake lever and front brake caliper of a bicycle',
				params: { pull: 0 },
				draw( f, ctx ) {

					const u = f.width / 700, pull = f.params.pull, brake = bike.frontBrake, lever = bike.levers[ 1 ], reach = brake.reach;
					R.state.brakeFront = pull;
					R.aim( f, 285, 915, 735 );
					R.render( f );
					const long = 26 + 70 * pull, before = ctx.globalAlpha;
					ctx.globalAlpha = before * smoothstep( 0, 0.12, pull );
					R.from( lever, 22 + long, - 62, 0, a );
					R.from( lever, 22, - 62, 0, b );
					force( ctx, a.x, a.y, b.x, b.y, I.orange, u );
					for ( let side = - 1; side <= 1; side += 2 ) {

						const arm = side < 0 ? brake.first : brake.second;
						R.from( arm, 6, - reach, side * ( 21 + long * 0.8 ), a );
						R.from( arm, 6, - reach, side * 21, b );
						force( ctx, a.x, a.y, b.x, b.y, I.red, u );

					}

					ctx.globalAlpha = before;

				}
			} );
			fig.slider( pullEl, 'pull', { label: 'How hard the lever is squeezed', format: ( t ) => `${ Math.round( t * 100 ) } percent`, color: I.orange.fill } );
			return fig;

		}
	},
	{
		id: 'ride-braking',
		title: 'Slowing down',
		text: 'A brake only stops a wheel from turning, and it is the road that slows the bicycle, because a tyre held back by its brake drags on the surface and <span class="naz-c2">the road pushes it backwards</span>, at the one place where anything outside the bicycle can push on it at all, so squeeze the brakes with the slider and let them go again to have the rider pedal back up to speed.',
		controls: [ 'slider' ],
		build( container, brakeEl ) {

			const I = inks(), R = rideRig(), bike = R.bike, ride = R.ride, rearText = reading( ' N' ), frontText = reading( ' N' );
			ride.reset( 8.3 );
			const fig = new Figure( container, {
				aspect: 1.25,
				animated: true,
				fixedStep: STEP,
				label: 'A rider braking, with the road pushing back on both tyres and a speedometer',
				params: { brake: 0 },
				step( f, h ) {

					const b = f.params.brake;
					ride.brakeFront = 0.22 * b;
					ride.brakeRear = 0.08 * b;
					ride.effort = b === 0 && ride.vx < 8.3 ? 0.9 : 0;
					ride.step( h );

				},
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 );
					R.follow();
					R.aim( f, 1190, 495, 715 );
					R.road( ctx, f, R.state.distance );
					R.render( f );
					for ( let i = 0; i < 2; i ++ ) {

						const c = i === 0 ? bike.contactRear : bike.contactFront, n = Math.max( 0, i === 0 ? - ride.fr : - ride.ff );
						const tail = R.push( ctx, c.x, 0, 0, - 1, 0, n * 2, I.teal, u );
						write( ctx, i === 0 ? rearText( n ) : frontText( n ), tail.x + 8 * u, tail.y - size * 0.1, I.teal.ink, size, 'left', smoothstep( 6, 20, n ) );

					}

					computer( ctx, 16 * u, 16 * u, 150 * u, ride.vx );

				}
			} );
			fig.slider( brakeEl, 'brake', { label: 'How hard both brakes are squeezed', format: ( t ) => `${ Math.round( t * 100 ) } percent`, color: I.teal.fill } );
			return fig;

		}
	},
	{
		id: 'ride-patch',
		title: 'The patch that does all the work',
		text: 'Every push between the bicycle and the road passes through two patches of rubber, each about the size of a thumb, which you can see printed in the round window as <span class="naz-c5">the load on the wheel</span> grows, since the tyre goes on flattening until the air inside it, at six times the pressure of the atmosphere, presses on the patch as hard as <span class="naz-c3">the road pushes back</span>.',
		controls: [ 'slider' ],
		build( container, loadEl ) {

			const I = inks(), R = wheelOnly( rig( { rider: false, euler: [ 0.32, - 0.62, 0 ] } ) ), a = { x: 0, y: 0 }, b = { x: 0, y: 0 }, c = { x: 0, y: 0 }, d = { x: 0, y: 0 };
			const sizeText = reading( ' mm long, ' ), wideText = reading( ' mm wide' ), areaText = reading( ' cm² × 6 bar = ', 1 ), loadText = reading( ' N' ), pressure = 0.6; // N/mm²
			const fig = new Figure( container, {
				aspect: 1.6,
				label: 'A bicycle wheel standing on a slab, and the print its tyre leaves, which grows with the load',
				params: { load: 450 },
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, size = labelSize( 16 ), load = f.params.load, sink = sinkFor( load / pressure ), wide = patchSide( sink ), long = patchHalf( 0, sink );
					R.aim( f, 470, 990, 290, 0, 0, 0, W * 0.5, H );

					// the slab the wheel stands on: its sides, then its top
					const x0 = 730, x1 = 1250, z0 = - 240, z1 = 240, depth = 50;
					for ( let k = 0; k < 4; k ++ ) {

						const ax = k === 1 ? x1 : x0, az = k === 2 ? z1 : z0, bx = k === 3 ? x0 : x1, bz = k === 0 ? z0 : z1;
						R.at( ax, 0, az, a );
						R.at( bx, 0, bz, b );
						R.at( bx, - depth, bz, c );
						R.at( ax, - depth, az, d );
						quad( ctx, a, b, c, d, ASPHALT_SIDE );
						ctx.lineWidth = 1;
						ctx.strokeStyle = 'rgba(60,64,70,0.55)';
						ctx.stroke();

					}

					R.at( x0, 0, z0, a );
					R.at( x1, 0, z0, b );
					R.at( x1, 0, z1, c );
					R.at( x0, 0, z1, d );
					quad( ctx, a, b, c, d, ASPHALT );
					ctx.stroke();
					R.at( 990, 0, 0, a );
					ctx.beginPath();
					ctx.ellipse( a.x, a.y, 120 * R.k, 30 * R.k, 0, 0, TAU );
					ctx.fillStyle = 'rgba(30,32,36,0.16)';
					ctx.fill();
					R.render( f );
					R.push( ctx, 990, BICYCLE.wheelRadius, 0, 0, - 1, load, I.red, u );
					R.push( ctx, 990, 0, 0, 0, 1, load, I.blue, u );

					// the print, magnified in a round window
					const r = Math.min( H * 0.36, W * 0.2 ), cx = W * 0.76, cy = H * 0.44, s = r / 58;
					R.at( 990, 0, 0, a );
					circleStroke( ctx, a.x, a.y, 6 * u, I.ink );
					tangents( ctx, a.x, a.y, 6 * u, cx, cy, r, I.line );
					ctx.save();
					ctx.beginPath();
					ctx.arc( cx, cy, r, 0, TAU );
					ctx.fillStyle = ASPHALT;
					ctx.fill();
					ctx.clip();
					ctx.beginPath();
					const n = 28;
					for ( let i = 0; i <= n; i ++ ) {

						const z = wide * ( i / n * 2 - 1 );
						ctx.lineTo( cx + patchHalf( z, sink ) * s, cy + z * s );

					}

					for ( let i = n; i >= 0; i -- ) {

						const z = wide * ( i / n * 2 - 1 );
						ctx.lineTo( cx - patchHalf( z, sink ) * s, cy + z * s );

					}

					ctx.closePath();
					ctx.fillStyle = '#4A4D54';
					ctx.fill();
					ctx.lineWidth = 1.5;
					ctx.strokeStyle = '#24262A';
					ctx.stroke();
					ctx.clip();
					ctx.lineWidth = 1;
					ctx.strokeStyle = 'rgba(255,255,255,0.2)';
					ctx.beginPath();
					for ( let i = - 30; i <= 30; i ++ ) {

						// the fine ribs of the tread
						ctx.moveTo( cx + i * 4 * s - 14 * s, cy - 14 * s );
						ctx.lineTo( cx + i * 4 * s + 14 * s, cy + 14 * s );

					}

					ctx.stroke();
					ctx.restore();
					circleStroke( ctx, cx, cy, r, '#3D4046', 1.6 );
					write( ctx, sizeText( 2 * long ) + wideText( 2 * wide ), cx, cy + r + size * 1.1, I.text, size );
					write( ctx, areaText( load / pressure / 100 ) + loadText( load ), cx, cy + r + size * 2.5, I.blue.ink, size );

				}
			} );
			fig.slider( loadEl, 'load', { label: 'Load on the wheel', map: ( t ) => 60 + 840 * t, unmap: ( v ) => ( v - 60 ) / 840, format: ( t ) => `${ Math.round( 60 + 840 * t ) } newtons`, color: I.red.fill } );
			return fig;

		}
	},
	{
		id: 'ride-rolling',
		title: 'Rolling and slipping',
		text: 'A wheel that rolls freely lays its tyre on the road without any rubbing, so the white marks on the tyre meet the white marks on the road one for one, but the two sliders let you set <span class="naz-c0">the speed of the road</span> under the wheel and <span class="naz-c3">the speed of the tyre\'s tread</span> separately, and the difference between them as a fraction of the road\'s speed is what is called the slip.',
		controls: [ 'slider', 'slider' ],
		build( container, roadEl, rimEl ) {

			const I = inks(), R = wheelOnly( rig( { rider: false } ) ), p = { x: 0, y: 0 }, q = { x: 0, y: 0 }, slipText = reading( ' %', 0, 'slip ' ), slow = 0.11, pitch = TAU * BICYCLE.wheelRadius / 16;
			let road = 0, rim = 0;
			const fig = new Figure( container, {
				aspect: 1.5,
				animated: true,
				label: 'A wheel on a road, with marks on the tyre and on the road that keep in step only when the wheel rolls freely',
				params: { road: 4, rim: 4 },
				update( f, dt ) {

					road += f.params.road * 1000 * slow * dt;
					rim += f.params.rim * 1000 * slow * dt;

				},
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 ), cx = BICYCLE.wheelbase, cy = BICYCLE.wheelRadius, v = f.params.road, w = f.params.rim;
					R.state.frontSpin = rim / cy;
					R.aim( f, 560, cx, 215 );
					R.road( ctx, f, road );

					// marks painted on the road, one for every mark on the tyre
					const shift = ( ( road % pitch ) + pitch ) % pitch;
					ctx.lineWidth = 3 * u;
					ctx.strokeStyle = '#FFFFFF';
					ctx.beginPath();
					for ( let i = - 9; i <= 9; i ++ ) {

						const x = cx + i * pitch - shift;
						R.at( x, 0, 60, p );
						R.at( x, 0, 190, q );
						ctx.moveTo( p.x, p.y );
						ctx.lineTo( q.x, q.y );

					}

					ctx.stroke();
					R.render( f );
					ctx.beginPath();
					for ( let i = 0; i < 16; i ++ ) {

						const a = - Math.PI / 2 - rim / cy + i * TAU / 16;
						R.at( cx + 316 * Math.cos( a ), cy + 316 * Math.sin( a ), 14, p );
						R.at( cx + 337 * Math.cos( a ), cy + 337 * Math.sin( a ), 14, q );
						ctx.moveTo( p.x, p.y );
						ctx.lineTo( q.x, q.y );

					}

					ctx.stroke();

					// the two speeds: the axle over the road, and the tread round the axle
					R.push( ctx, cx, cy, 60, 1, 0, v * 45 / NEWTON, I.yellow, u, true );
					turnArrow( ctx, R, cx, cy, 60, 150, w / 8 * 0.85, I.blue, u );
					const slip = v > 0.05 ? ( w - v ) / v : 0, known = smoothstep( 0.05, 0.4, v );
					R.at( cx, - 225, 0, p );
					write( ctx, slipText( slip * 100 ), p.x, p.y, I.text, labelSize( 20 ), 'center', known );
					write( ctx, 'the tread scrubs backwards over the road', p.x, p.y + size * 1.5, I.text, size, 'center', known * smoothstep( 0.03, 0.08, slip ) );
					write( ctx, 'the tread is dragged forwards over the road', p.x, p.y + size * 1.5, I.text, size, 'center', known * smoothstep( 0.03, 0.08, - slip ) );
					write( ctx, 'rolling freely', p.x, p.y + size * 1.5, I.text, size, 'center', known * ( 1 - smoothstep( 0.01, 0.04, Math.abs( slip ) ) ) );

				}
			} );
			fig.slider( roadEl, 'road', { label: 'Speed of the road under the wheel', map: ( t ) => 8 * t, unmap: ( x ) => x / 8, format: ( t ) => `${ ( 8 * t * 3.6 ).toFixed( 0 ) } kilometres an hour`, color: I.yellow.fill } );
			fig.slider( rimEl, 'rim', { label: 'Speed of the tread', map: ( t ) => 8 * t, unmap: ( x ) => x / 8, format: ( t ) => `${ ( 8 * t * 3.6 ).toFixed( 0 ) } kilometres an hour`, color: I.blue.fill } );
			return fig;

		}
	},
	{
		id: 'ride-tread',
		title: 'How rubber grips',
		text: 'Here the tread is drawn as a row of soft rubber bristles, much longer than the truth, each of which <span class="naz-c2">sticks to the road</span> where it lands while its root on the tyre travels on at the tread\'s speed, so that when there is slip it is bent further and further along the patch, pulling on the road as it goes, until the road can no longer hold it and <span class="naz-c5">it slides</span>, and the slider sets the slip to show the row of bent bristles adding up to <span class="naz-c2">a push from the road</span>.',
		controls: [ 'slider' ],
		build( container, slipEl ) {

			const I = inks(), slipText = reading( ' %', 0, 'slip ' ), CARCASS = 300, LENGTH = 26, GROUND = 320, COUNT = 270, REACH = 5.2;
			const half = Math.sqrt( ( CARCASS + LENGTH ) * ( CARCASS + LENGTH ) - GROUND * GROUND );
			let base = 0, road = 0;
			const fig = new Figure( container, {
				aspect: 2.3,
				animated: true,
				label: 'The bottom of a tyre whose tread is drawn as bristles that bend where they touch the road',
				params: { slip: 0.08 },
				update( f, dt ) {

					base += 46 * dt;
					road += 46 / ( 1 + f.params.slip ) * dt;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, size = labelSize( 16 ), s = W / 330, gy = H * 0.74, cx = W * 0.5, cy = gy - GROUND * s;
					const slip = f.params.slip, sigma = slip / ( 1 + slip );

					// the road, with stones that show it moving
					ctx.fillStyle = ASPHALT_SIDE;
					ctx.fillRect( 0, gy, W, H - gy );
					for ( let i = 0; i < 30; i ++ ) {

						const x = ( ( ( i * 17.3 - road ) % 350 ) + 350 ) % 350 - 10, y = 5 + 11 * hash( i * 3.7 + 1 ), size0 = 1.5 + 2.2 * hash( i * 5.1 );
						ctx.beginPath();
						ctx.ellipse( x * s, gy + y * s, size0 * s, size0 * 0.6 * s, 0, 0, TAU );
						ctx.fillStyle = i % 2 ? '#A6A9AE' : '#7D8086';
						ctx.fill();

					}

					rule( ctx, 0, gy, W, gy, '#3D4046', 1.5 );

					// the wheel: rim, sidewall and the band the bristles grow from
					disc( ctx, cx, cy, ( CARCASS + 1 ) * s, '#3D4046', '#24262A' );
					disc( ctx, cx, cy, ( CARCASS - 6 ) * s, '#CDAA7A', '#8B7350' );
					disc( ctx, cx, cy, ( CARCASS - 27 ) * s, '#C9CDD2', '#84888D' );
					disc( ctx, cx, cy, ( CARCASS - 44 ) * s, I.paper, '#84888D' );

					let sum = 0, most = 0;
					const step = TAU / COUNT, phase = - ( base / CARCASS ) % step, hw = 2.3;
					for ( let pass = 0; pass < 2; pass ++ ) for ( let i = - 28; i <= 28; i ++ ) {

						const phi = phase + i * step, sn = Math.sin( phi ), cs = Math.cos( phi ), bx = CARCASS * sn, by = - CARCASS * cs;
						let tx = ( CARCASS + LENGTH ) * sn, ty = - ( CARCASS + LENGTH ) * cs, state = 0, wx = cs, wy = sn;
						if ( - ty > GROUND ) {

							// on the road: stuck where it landed unless the road can no longer hold it
							const x = GROUND * sn / cs, hold = REACH * ( 1 - x * x / ( half * half ) ), bend = ( half - x ) * sigma;
							state = Math.abs( bend ) > hold ? 2 : 1;
							tx = x + clamp( bend, - hold, hold );
							ty = - GROUND;
							wx = 1;
							wy = 0;
							if ( pass === 0 ) {

								sum += clamp( bend, - hold, hold );
								most += hold;

							}

						}

						const X0 = cx + bx * s, Y0 = cy - by * s, X1 = cx + tx * s, Y1 = cy - ty * s;
						if ( pass === 0 ) {

							ctx.beginPath();
							ctx.moveTo( X0 - cs * hw * s, Y0 + sn * hw * s );
							ctx.lineTo( X0 + cs * hw * s, Y0 - sn * hw * s );
							ctx.lineTo( X1 + wx * hw * s, Y1 - wy * hw * s );
							ctx.lineTo( X1 - wx * hw * s, Y1 + wy * hw * s );
							ctx.closePath();
							ctx.fillStyle = '#4A4D54';
							ctx.fill();
							ctx.lineWidth = 1;
							ctx.strokeStyle = '#24262A';
							ctx.stroke();

						} else {

							ctx.beginPath();
							ctx.arc( X0, Y0, 1.5 * s, 0, TAU );
							ctx.fillStyle = I.blue.fill;
							ctx.fill();
							ctx.beginPath();
							ctx.arc( X1, Y1, 1.5 * s, 0, TAU );
							ctx.fillStyle = state === 0 ? '#9A9DA3' : state === 1 ? I.teal.fill : I.red.fill;
							ctx.fill();

						}

					}

					// what all the bent bristles add up to
					const share = most > 0 ? sum / most : 0;
					force( ctx, cx - share * 55 * u, gy + 30 * u, cx + share * 55 * u, gy + 30 * u, I.teal, u );
					write( ctx, slipText( slip * 100 ), W - 12 * u, H - size * 0.9, I.text, size, 'right' );
					write( ctx, 'the road pushes the tyre forwards', cx, H - size * 0.9, I.teal.ink, size, 'center', smoothstep( 0.05, 0.2, share ) );
					write( ctx, 'the road pushes the tyre backwards', cx, H - size * 0.9, I.teal.ink, size, 'center', smoothstep( 0.05, 0.2, - share ) );

				}
			} );
			fig.slider( slipEl, 'slip', { label: 'Slip', map: ( t ) => ( t * 2 - 1 ) * 0.3, unmap: ( x ) => ( x / 0.3 + 1 ) / 2, format: ( t ) => `${ Math.round( ( t * 2 - 1 ) * 30 ) } percent`, color: I.teal.fill } );
			return fig;

		}
	},
	{
		id: 'ride-grip',
		title: 'Grip and its limit',
		text: 'Measured on a real tyre, <span class="naz-c2">the push of the road</span> climbs steeply with the first few hundredths of slip, peaks at a little under the load that presses the tyre down, and then falls away as more of the patch slides, which is why a wheel that has been locked by its brake or spun by its pedals grips worse than one that is still just rolling, and why no tyre can push harder than its load allows.',
		controls: [ 'slider' ],
		build( container, slipEl ) {

			const I = inks(), R = wheelOnly( rig( { rider: false } ) ), valueText = reading( ' of the load', 2 ), TICKS = [ '−0.4', '−0.2', '0', '0.2', '0.4' ];
			const box = { mx: 0, my: 0, w: 1, h: 1 }, px = ( k ) => box.mx + k * box.w, py = ( g ) => box.my - g * box.h;
			const fig = new Figure( container, {
				aspect: 1.6,
				label: 'A graph of the grip of a tyre against its slip, with a marker that follows the slider',
				params: { slip: 0.12 },
				draw( f, ctx ) {

					const W = f.width, H = f.height, u = W / 700, size = labelSize( 16 ), small = labelSize( 14 ), slip = f.params.slip, grip = gripOf( slip );
					const x0 = W * 0.07, x1 = W * 0.97, y0 = H * 0.1, y1 = H * 0.8, mx = ( x0 + x1 ) / 2, my = ( y0 + y1 ) / 2;
					box.mx = mx;
					box.my = my;
					box.w = x1 - x0;
					box.h = ( y1 - y0 ) / 2.2;

					for ( let i = - 5; i <= 5; i ++ ) rule( ctx, px( i / 10 ), y0, px( i / 10 ), y1, withAlpha( I.ink, 0.08 ), 1 );
					for ( let i = - 2; i <= 2; i ++ ) rule( ctx, x0, py( i / 2 ), x1, py( i / 2 ), withAlpha( I.ink, 0.08 ), 1 );
					rule( ctx, x0, my, x1, my, I.line, 1.25 );
					rule( ctx, mx, y0, mx, y1, I.line, 1.25 );
					for ( let i = 0; i < 5; i ++ ) if ( i !== 2 ) write( ctx, TICKS[ i ], px( ( i - 2 ) * 0.2 ), my + small * 0.9, I.muted, small );
					write( ctx, '1', mx - 8 * u, py( 1 ), I.muted, small, 'right' );
					write( ctx, '−1', mx - 8 * u, py( - 1 ), I.muted, small, 'right' );
					write( ctx, 'push of the road ÷ load', mx + 10 * u, y0 + small * 0.2, I.teal.ink, small, 'left' );
					write( ctx, 'slip', x1, my - small * 0.9, I.muted, small, 'right' );
					write( ctx, f.width < 480 ? '← tread slower' : '← tread slower than the road', x0, y1 + size * 1.1, I.text, small, 'left' );
					write( ctx, f.width < 480 ? 'tread faster →' : 'tread faster than the road →', x1, y1 + size * 1.1, I.text, small, 'right' );

					ctx.beginPath();
					for ( let i = 0; i < GRIP_CURVE.length; i ++ ) {

						const k = i / ( GRIP_CURVE.length - 1 ) - 0.5;
						if ( i === 0 ) ctx.moveTo( px( k ), py( GRIP_CURVE[ i ] ) );
						else ctx.lineTo( px( k ), py( GRIP_CURVE[ i ] ) );

					}

					ctx.lineWidth = 3 * u;
					ctx.strokeStyle = I.teal.fill;
					ctx.stroke();
					rule( ctx, px( slip ), my, px( slip ), py( grip ), withAlpha( I.teal.fill, 0.7 ), 1.5, DASH );
					ctx.beginPath();
					ctx.arc( px( slip ), py( grip ), 6 * u, 0, TAU );
					ctx.fillStyle = I.teal.fill;
					ctx.fill();
					ctx.lineWidth = 2;
					ctx.strokeStyle = I.paper;
					ctx.stroke();
					write( ctx, valueText( Math.abs( grip ) ), px( slip ) + ( slip > 0.2 ? - 12 : 12 ) * u, py( grip ) + Math.sign( grip || 1 ) * size * 1.1, I.teal.ink, size, slip > 0.2 ? 'right' : 'left' );

					// a wheel in the corner, with the push it gets
					const side = Math.min( H * 0.36, W * 0.22 ), wx = x0 + 4 * u, wy = y0 + 4 * u;
					R.aim( f, 400, BICYCLE.wheelbase, 300, 0, wx, wy, side, side );
					R.render( f );
					R.push( ctx, BICYCLE.wheelbase, - 30, 0, Math.sign( grip ), 0, Math.abs( grip ) * 600, I.teal, u, true );

				}
			} );
			fig.slider( slipEl, 'slip', { label: 'Slip', map: ( t ) => t - 0.5, unmap: ( x ) => x + 0.5, format: ( t ) => `${ Math.round( ( t - 0.5 ) * 100 ) } percent`, color: I.teal.fill } );
			return fig;

		}
	},
	{
		id: 'ride-rear-brake',
		title: 'The rear brake',
		text: 'Braking with the rear wheel alone is safe but weak, because the backward <span class="naz-c2">push of the road</span> acts down at the road while the mass it has to slow sits a metre higher, so the bicycle leans on its front wheel and <span class="naz-c3">the load on the rear tyre</span> shrinks just when grip is asked of it, and beyond a gentle squeeze the wheel simply locks and slides, leaving a dark mark and slowing the bicycle no faster however hard the lever is pulled.',
		controls: [ 'slider' ],
		build( container, brakeEl ) {

			const I = inks(), R = rideRig(), bike = R.bike, ride = R.ride, marks = skidMarks(), p = { x: 0, y: 0 };
			const rearText = reading( ' N' ), frontText = reading( ' N' ), gripText = reading( ' N' ), slowText = reading( ' g', 2, 'slowing at ' );
			let locked = 0;
			ride.reset( 8.3 );
			const fig = new Figure( container, {
				aspect: 1.25,
				animated: true,
				fixedStep: STEP,
				label: 'A rider braking with the rear brake, with the loads on both wheels and the push of the road',
				params: { brake: 0 },
				step( f, h ) {

					const b = f.params.brake;
					ride.brakeRear = b;
					ride.effort = b === 0 && ride.vx < 8.3 ? 0.9 : 0;
					ride.step( h );
					marks.update( ride.lockedRear, ride.x * 1000 );
					locked += ( ( ride.lockedRear ? 1 : 0 ) - locked ) * Math.min( 1, h * 12 );

				},
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 );
					R.follow();
					R.aim( f, 1190, 495, 715 );
					R.road( ctx, f, R.state.distance );
					marks.draw( ctx, R, 0, R.state.distance );
					R.render( f );
					for ( let i = 0; i < 2; i ++ ) {

						const c = i === 0 ? bike.contactRear : bike.contactFront, n = i === 0 ? ride.nr : ride.nf;
						R.push( ctx, c.x, 0, 0, 0, 1, n, I.blue, u );
						R.at( c.x, - n * NEWTON, 0, p );
						write( ctx, i === 0 ? rearText( n ) : frontText( n ), p.x, p.y + size * 0.8, I.blue.ink, size );

					}

					const grip = Math.max( 0, - ride.fr ), tail = R.push( ctx, 0, 0, 0, - 1, 0, grip, I.teal, u );
					write( ctx, gripText( grip ), tail.x + 8 * u, tail.y - size * 0.8, I.teal.ink, size, 'left', smoothstep( 6, 20, grip ) );
					R.at( - 365, BICYCLE.wheelRadius, 0, p );
					write( ctx, 'locked', p.x, p.y, I.red.ink, size, 'right', locked );
					computer( ctx, 16 * u, 16 * u, 150 * u, ride.vx );
					write( ctx, slowText( Math.max( 0, - ride.accel ) / GRAVITY ), f.width - 16 * u, 16 * u + size * 0.6, I.text, size, 'right', smoothstep( 0.2, 0.6, - ride.accel ) );

				}
			} );
			fig.slider( brakeEl, 'brake', { label: 'How hard the rear brake is squeezed', value: 0, map: ( t ) => 0.6 * t, unmap: ( x ) => x / 0.6, format: ( t ) => `${ Math.round( t * 100 ) } percent`, color: I.teal.fill } );
			return fig;

		}
	},
	{
		id: 'ride-front-brake',
		title: 'The front brake',
		text: 'The front brake does not have that weakness, since the harder it is used the more <span class="naz-c3">load moves onto the front tyre</span> and the harder that tyre can <span class="naz-c2">grip</span>, which is why it does most of the work of stopping, but the same shift of load has an end, because once the rear tyre carries nothing at all there is nothing left to stop the bicycle and its rider from turning over the front wheel, as a squeeze past about two thirds of the slider shows.',
		controls: [ 'slider' ],
		build( container, brakeEl ) {

			const I = inks(), R = rideRig(), bike = R.bike, ride = R.ride, p = { x: 0, y: 0 };
			const rearText = reading( ' N' ), frontText = reading( ' N' ), gripText = reading( ' N' ), slowText = reading( ' g', 2, 'slowing at ' );
			let slider = null, fallen = 0;
			ride.reset( 8.3 );
			const fig = new Figure( container, {
				aspect: 1.25,
				animated: true,
				resettable: true,
				fixedStep: STEP,
				label: 'A rider braking with the front brake, with the loads on both wheels and the push of the road',
				params: { brake: 0 },
				reset( f ) {

					ride.reset( 8.3 );
					fallen = 0;
					f.params.brake = 0;
					slider.set( 0, true );

				},
				step( f, h ) {

					const b = f.params.brake;
					if ( ride.over && b === 0 ) ride.reset( 8.3 );
					ride.brakeFront = 0.9 * b;
					ride.effort = b === 0 && ride.vx < 8.3 && ride.a > - 0.01 ? 0.9 : 0;
					ride.step( h );
					fallen += ( ( ride.over ? 1 : 0 ) - fallen ) * Math.min( 1, h * 6 );

				},
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 );
					R.follow();
					R.aim( f, 1250, 800, 640 );
					R.road( ctx, f, R.state.distance );
					R.render( f );
					for ( let i = 0; i < 2; i ++ ) {

						const x = i === 0 ? 0 : BICYCLE.wheelbase, n = ride.over ? 0 : i === 0 ? ride.nr : ride.nf;
						R.push( ctx, x, 0, 0, 0, 1, n, I.blue, u );
						R.at( x, - n * NEWTON, 0, p );
						write( ctx, i === 0 ? rearText( n ) : frontText( n ), p.x, p.y + size * 0.8, I.blue.ink, size, 'center', smoothstep( 4, 30, n ) );

					}

					const grip = ride.over ? 0 : Math.max( 0, - ride.ff ), tail = R.push( ctx, BICYCLE.wheelbase, 0, 0, - 1, 0, grip, I.teal, u );
					write( ctx, gripText( grip ), tail.x + 8 * u, tail.y - size * 0.8, I.teal.ink, size, 'left', smoothstep( 6, 20, grip ) );
					R.at( bike.com.x, bike.com.y, 0, p );
					centreMark( ctx, p.x, p.y, 8.5 * u );
					computer( ctx, 16 * u, 16 * u, 150 * u, ride.vx );
					write( ctx, slowText( Math.max( 0, - ride.accel ) / GRAVITY ), f.width - 16 * u, 16 * u + size * 0.6, I.text, size, 'right', smoothstep( 0.2, 0.6, - ride.accel ) * ( 1 - fallen ) );
					write( ctx, 'over the bars: let the brake go to try again', f.width - 16 * u, 16 * u + size * 0.6, I.red.ink, size, 'right', fallen );

				}
			} );
			slider = fig.slider( brakeEl, 'brake', { label: 'How hard the front brake is squeezed', value: 0, format: ( t ) => `${ Math.round( t * 100 ) } percent`, color: I.teal.fill } );
			return fig;

		}
	},
	{
		id: 'ride-nose-over',
		title: 'Going over the bars',
		text: 'The slider here is time, and it steps through three quarters of a second of a rider grabbing the front brake far too hard, so that you can watch the two moments about the front tyre\'s patch change places, with <span class="naz-c5">the weight</span> acting on a short and shrinking arm to hold the rear wheel down and <span class="naz-c2">the push of the road</span> acting on the tall arm up to the centre of mass to lift it, and once the rear wheel has left the ground the first arm only gets shorter.',
		controls: [ 'slider' ],
		build( container, timeEl ) {

			const I = inks(), R = rideRig(), bike = R.bike, ride = R.ride, p = { x: 0, y: 0 }, q = { x: 0, y: 0 };
			const rearText = reading( ' N' ), frontText = reading( ' N' ), holdText = balanceSide(), liftText = balanceSide(), timeText = reading( ' s', 2 );
			const fig = new Figure( container, {
				aspect: 1.25,
				label: 'A rider braking so hard with the front brake that the bicycle turns over its front wheel, step by step',
				params: { time: 0.3 },
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 ), dt = 1 / 2000, steps = Math.round( f.params.time / dt );
					ride.reset( 10 );
					for ( let i = 0; i < steps; i ++ ) {

						ride.brakeFront = 0.62 * smoothstep( 0.04, 0.12, ride.time );
						ride.advance( dt );

					}

					R.follow();
					R.aim( f, 1250, 800, 640 );
					R.road( ctx, f, R.state.distance );
					R.render( f );
					const com = bike.com, front = BICYCLE.wheelbase, grip = Math.max( 0, - ride.ff ), weight = ride.mass * GRAVITY;

					// the two arms about the front tyre's patch
					R.at( front, 0, 0, p );
					R.at( com.x, 0, 0, q );
					rule( ctx, p.x, p.y, q.x, q.y, I.red.fill, 3.5 * u );
					R.at( com.x, com.y, 0, p );
					rule( ctx, q.x, q.y, p.x, p.y, I.teal.fill, 3.5 * u );

					for ( let i = 0; i < 2; i ++ ) {

						const x = i === 0 ? bike.contactRear.x : front, n = i === 0 ? ride.nr : ride.nf;
						R.push( ctx, x, 0, 0, 0, 1, n, I.blue, u );
						R.at( x, - n * NEWTON, 0, q );
						write( ctx, i === 0 ? rearText( n ) : frontText( n ), q.x, q.y + size * 0.8, I.blue.ink, size, 'center', smoothstep( 4, 30, n ) );

					}

					R.push( ctx, front, 0, 0, - 1, 0, grip, I.teal, u );
					R.push( ctx, com.x, com.y, 0, 0, - 1, weight, I.red, u, true );
					centreMark( ctx, p.x, p.y, 8.5 * u );
					const left = 16 * u, top = 16 * u + size * 0.6;
					write( ctx, timeText( f.params.time ), left, top, I.text, size, 'left' );
					write( ctx, holdText( weight, Math.max( 0, front - com.x ) / 1000, 'holds it down: ' ), f.width - left, top, I.red.ink, size, 'right' );
					write( ctx, liftText( grip, com.y / 1000, 'tips it over: ' ), f.width - left, top + size * 1.4, I.teal.ink, size, 'right' );

				}
			} );
			fig.slider( timeEl, 'time', { label: 'Time since the brake was grabbed', map: ( t ) => 0.75 * t, unmap: ( x ) => x / 0.75, format: ( t ) => `${ ( 0.75 * t ).toFixed( 2 ) } seconds`, color: I.teal.fill } );
			return fig;

		}
	},
	{
		id: 'ride-drag',
		title: 'The push of the air',
		text: 'On a level road the rider never needs the brakes to stop gaining speed, because <span class="naz-c4">the air pushes back</span> harder and harder, with four times the force at twice the speed, until it equals the average <span class="naz-c2">push of the road</span> on the driving tyre and the speed settles, so that pedalling harder with the slider buys a higher speed but always less of it than the extra effort seems to deserve.',
		controls: [ 'slider' ],
		build( container, effortEl ) {

			const I = inks(), R = rideRig(), bike = R.bike, ride = R.ride, driveText = reading( ' N' ), airText = reading( ' N' );
			let drive = 0;
			ride.air = AIR;
			ride.reset( 4 );
			const fig = new Figure( container, {
				aspect: 1.25,
				animated: true,
				fixedStep: STEP,
				label: 'A rider pedalling against the drag of the air, with the two forces and a speedometer',
				params: { effort: 0.45 },
				step( f, h ) {

					ride.effort = f.params.effort;
					ride.step( h );
					drive += ( ride.fr - drive ) * Math.min( 1, h / 0.35 );

				},
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 ), air = AIR * ride.vx * ride.vx;
					R.follow();
					R.aim( f, 1190, 495, 715 );
					R.road( ctx, f, R.state.distance );
					R.render( f );
					let tail = R.push( ctx, 0, 0, 0, 1, 0, Math.max( 0, drive ) * 14, I.teal, u );
					write( ctx, driveText( Math.max( 0, drive ) ), tail.x - 8 * u, tail.y, I.teal.ink, size, 'right' );
					tail = R.push( ctx, bike.com.x + 250, bike.com.y + 240, 0, - 1, 0, air * 14, I.pink, u );
					write( ctx, airText( air ), tail.x + 8 * u, tail.y, shade( I.pink.fill, 0.62 ), size, 'left', smoothstep( 1, 4, air ) );
					computer( ctx, 16 * u, 16 * u, 150 * u, ride.vx );

				}
			} );
			fig.slider( effortEl, 'effort', { label: 'How hard the rider pedals', format: ( t ) => `${ Math.round( t * 100 ) } percent`, color: I.orange.fill } );
			return fig;

		}
	},
	{
		id: 'ride-hill',
		title: 'Up a hill',
		text: 'A hill adds a third force along the road, the part of <span class="naz-c5">the weight</span> that points down the slope, which does not care about speed at all, so the same effort that held thirty kilometres an hour on the flat settles at a crawl on a climb, where nearly all of <span class="naz-c2">the push of the road</span> goes into lifting the rider and hardly any is left over for <span class="naz-c4">the air</span>.',
		controls: [ 'slider', 'slider' ],
		build( container, slopeEl, effortEl ) {

			const I = inks(), R = rideRig(), bike = R.bike, ride = R.ride, driveText = reading( ' N' ), airText = reading( ' N' ), weightText = reading( ' N' ), p = { x: 0, y: 0 };
			let drive = 0, stalled = 0;
			ride.air = AIR;
			ride.stall = true;
			ride.reset( 4 );
			const fig = new Figure( container, {
				aspect: 1.25,
				animated: true,
				fixedStep: STEP,
				label: 'A rider climbing a hill, with the push of the road, the drag of the air and the pull of the weight down the slope',
				params: { slope: 0.05, effort: 0.7 },
				step( f, h ) {

					ride.slope = Math.atan( f.params.slope );
					ride.effort = f.params.effort;
					ride.step( h );
					drive += ( ride.fr - drive ) * Math.min( 1, h / 0.35 );
					stalled += ( ( ride.stopped ? 1 : 0 ) - stalled ) * Math.min( 1, h * 5 );

				},
				draw( f, ctx ) {

					const u = f.width / 700, size = labelSize( 16 ), air = AIR * ride.vx * ride.vx, pull = ride.mass * GRAVITY * Math.sin( ride.slope );
					R.follow();
					R.aim( f, 1190, 495, 715, ride.slope );
					R.road( ctx, f, R.state.distance );
					R.render( f );
					let tail = R.push( ctx, 0, 0, 0, 1, 0, Math.max( 0, drive ) * 8, I.teal, u );
					write( ctx, driveText( Math.max( 0, drive ) ), tail.x - 8 * u, tail.y, I.teal.ink, size, 'right' );
					const x = bike.com.x, y = bike.com.y;
					tail = R.push( ctx, x + 250, y + 240, 0, - 1, 0, air * 8, I.pink, u );
					write( ctx, airText( air ), tail.x + 8 * u, tail.y, shade( I.pink.fill, 0.62 ), size, 'left', smoothstep( 1, 4, air ) );
					const tip = R.push( ctx, x, y, 0, - 1, 0, pull * 8, I.red, u, true );
					R.at( x, y, 0, p );
					write( ctx, weightText( pull ), tip.x - 8 * u, tip.y, I.red.ink, size, 'right', smoothstep( 4, 12, pull ) );
					centreMark( ctx, p.x, p.y, 8.5 * u );
					computer( ctx, 16 * u, 16 * u, 150 * u, ride.vx );
					write( ctx, 'too steep for this effort', f.width - 16 * u, 16 * u + size * 0.6, I.red.ink, size, 'right', stalled );

				}
			} );
			fig.slider( slopeEl, 'slope', { label: 'Steepness of the hill', map: ( t ) => 0.08 * t, unmap: ( x ) => x / 0.08, format: ( t ) => `${ Math.round( t * 8 ) } metres up in a hundred`, color: I.red.fill } );
			fig.slider( effortEl, 'effort', { label: 'How hard the rider pedals', format: ( t ) => `${ Math.round( t * 100 ) } percent`, color: I.orange.fill } );
			return fig;

		}
	}
];
