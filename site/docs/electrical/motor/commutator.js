// Keeping it turning: a single coil whose current a split ring turns round every half turn, then the motor's own three
// copper segments, two brushes and three coils joined in a triangle, and the torque that comes out of them as the
// armature goes round.
import { Color, Vector3 } from 'naz.js';
import { Figure, Projection, circle, circuit, faded, forceArrow, inkedMesh, labelSize, line, palette, parts, reading, recolor, sculpt, tone, turnArrow, write } from 'naz.js/explain';
import { stage } from '../../common.js';
import { COMMUTATION, FA130, MOTOR, MotorModel, STATIONS, commutate } from './model.js';

const TAU = Math.PI * 2, THIRD = TAU / 3, DEG = Math.PI / 180;
const SOLID = [], DASH = [ 5, 4 ];

// --- the field in the gap and the torque it gives ---------------------------------------------------------------------------

/** Half the arc of each magnet and half the arc of a tooth's face, radians; the magnet's arc is measured from a photograph. */
const MAGNET_HALF = FA130.magnet.arc / 2 * DEG, SHOE_HALF = THIRD / 2 - 1.2 / ( FA130.core.diameter / 2 ) / 2;

/**
 * The field across the gap at an angle round the armature, as a share of the field under the magnets and counted outwards
 * from the axis. It is taken as even under each magnet (inwards under the north magnet at +Z, outwards under the south one)
 * and as changing in a straight line across the two gaps between the magnets, which is an assumption, since the field of
 * this motor has not been measured.
 *
 * @param {number} phi - Radians from +Y towards +Z.
 * @return {number} −1 to 1.
 */
export function gapField( phi ) {

	let d = ( ( phi - Math.PI / 2 ) % TAU + TAU ) % TAU;
	if ( d > Math.PI ) d = TAU - d;
	if ( d <= MAGNET_HALF ) return - 1;
	if ( d >= Math.PI - MAGNET_HALF ) return 1;
	return - 1 + 2 * ( d - MAGNET_HALF ) / ( Math.PI - 2 * MAGNET_HALF );

}

const _flow = { coils: [ 0, 0, 0 ], plus: 0, minus: 0, shorted: - 1, resistance: 0 };

/**
 * The turning push of the three coils for one amp through the brushes, in units of N B L r (turns, field under the magnets,
 * length and radius of the core): each coil pushes by its current times the change of the magnet's flux through its
 * tooth as the armature turns, which is the field at the leading edge of the tooth's face less the field at its trailing edge.
 *
 * @param {number} angle - Of the armature, radians.
 * @return {number}
 */
function threePole( angle ) {

	commutate( angle, 1, _flow );
	let t = 0;
	for ( let k = 0; k < 3; k ++ ) {

		const a = angle + k * THIRD;
		t += _flow.coils[ k ] * ( gapField( a + SHOE_HALF ) - gapField( a - SHOE_HALF ) );

	}

	return t;

}

/** Samples of `threePole` round one turn, and their mean, so that the torque can be scaled to the motor's measured constant. */
const SAMPLES = 720, SHAPE = new Float32Array( SAMPLES + 1 );
let mean = 0;
for ( let i = 0; i <= SAMPLES; i ++ ) {

	SHAPE[ i ] = threePole( i / SAMPLES * TAU );
	if ( i < SAMPLES ) mean += SHAPE[ i ] / SAMPLES;

}

/** The mean of the torque shape, in units of N B L r per amp. */
export const SHAPE_MEAN = mean;

/**
 * The torque of the real armature at an angle, scaled so that its average over a turn is `average`.
 *
 * @param {number} angle - Radians.
 * @param {number} average - N m.
 * @return {number} N m.
 */
export function rippleTorque( angle, average ) {

	const u = ( ( angle % TAU + TAU ) % TAU ) / TAU * SAMPLES, i = Math.min( SAMPLES - 1, Math.floor( u ) );
	return average * ( SHAPE[ i ] + ( SHAPE[ i + 1 ] - SHAPE[ i ] ) * ( u - i ) ) / SHAPE_MEAN;

}

/** Angles of the armature at which a brush starts to cross a gap: six a turn. */
export const SWITCHES = [ 30, 90, 150, 210, 270, 330 ].map( ( a ) => a * DEG );

// --- charts -------------------------------------------------------------------------------------------------------------------

/**
 * The axes of a chart and how values map into its box. Ticks and their text are made once.
 *
 * @param {Object} o
 * @param {number} o.x0 - Value at the left.
 * @param {number} o.x1 - Value at the right.
 * @param {number} o.y0 - Value at the bottom.
 * @param {number} o.y1 - Value at the top.
 * @param {Array<number>} o.xs - Ticks along the bottom, as values.
 * @param {Array<number>} o.ys - Ticks up the side.
 * @param {function(number):string} [o.xText]
 * @param {function(number):string} [o.yText]
 * @param {string} o.xName
 * @param {string} o.yName
 * @return {Object} The axes, with a `box` that the figure places and `X`, `Y` that map values to pixels.
 */
export function axes( o ) {

	const a = Object.assign( { xText: String, yText: String }, o );
	a.xLabels = a.xs.map( a.xText );
	a.yLabels = a.ys.map( a.yText );
	a.box = { x: 0, y: 0, w: 1, h: 1 };
	a.X = ( v ) => a.box.x + a.box.w * ( v - a.x0 ) / ( a.x1 - a.x0 );
	a.Y = ( v ) => a.box.y + a.box.h * ( 1 - ( Math.max( a.y0, Math.min( a.y1, v ) ) - a.y0 ) / ( a.y1 - a.y0 ) );
	return a;

}

/**
 * Draws the frame of a chart: a light grid, the ticks with their numbers, and the names of the axes.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} a - From `axes`, with its box placed.
 * @param {number} size - Of the text, px.
 * @param {string} [color] - Of the name up the side.
 */
export function chart( ctx, a, size, color ) {

	const P = palette(), b = a.box, grid = faded( P.ink, 0.09 ), ink = faded( P.ink, 0.45 ), small = Math.round( size * 0.86 );
	for ( let i = 0; i < a.xs.length; i ++ ) {

		const x = a.X( a.xs[ i ] );
		line( ctx, x, b.y, x, b.y + b.h, grid, 1 );
		write( ctx, a.xLabels[ i ], x, b.y + b.h + small * 0.95, P.muted, small );

	}

	for ( let i = 0; i < a.ys.length; i ++ ) {

		const y = a.Y( a.ys[ i ] );
		line( ctx, b.x, y, b.x + b.w, y, grid, 1 );
		write( ctx, a.yLabels[ i ], b.x - 5, y, P.muted, small, 'right' );

	}

	const zero = a.y0 < 0 && a.y1 > 0 ? a.Y( 0 ) : b.y + b.h;
	line( ctx, b.x, zero, b.x + b.w, zero, ink, 1.2 );
	line( ctx, b.x, b.y, b.x, b.y + b.h, ink, 1.2 );
	write( ctx, a.xName, b.x + b.w, b.y + b.h + small * 2.2, P.text, small, 'right' );
	write( ctx, a.yName, b.x - 2, b.y - size * 0.8, color || P.text, size, 'left' );

}

/**
 * Strokes a function across a chart.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} a - From `axes`.
 * @param {function(number):number} fn
 * @param {string} color
 * @param {number} [width=2.5]
 * @param {Array<number>} [dash]
 * @param {number} [n=180] - Pieces.
 * @param {number} [from] - Values of x to draw between; the whole chart by default.
 * @param {number} [to]
 */
export function trace( ctx, a, fn, color, width = 2.5, dash = SOLID, n = 180, from = a.x0, to = a.x1 ) {

	ctx.beginPath();
	for ( let i = 0; i <= n; i ++ ) {

		const x = from + ( to - from ) * i / n, X = a.X( x ), Y = a.Y( fn( x ) );
		i === 0 ? ctx.moveTo( X, Y ) : ctx.lineTo( X, Y );

	}

	ctx.lineJoin = 'round';
	ctx.setLineDash( dash );
	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.stroke();
	ctx.setLineDash( SOLID );

}

/**
 * Fills the band between two functions across a chart.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} a
 * @param {function(number):number} low
 * @param {function(number):number} high
 * @param {string} color
 * @param {number} [n=120]
 * @param {number} [from]
 * @param {number} [to]
 */
export function band( ctx, a, low, high, color, n = 120, from = a.x0, to = a.x1 ) {

	ctx.beginPath();
	for ( let i = 0; i <= n; i ++ ) {

		const x = from + ( to - from ) * i / n;
		i === 0 ? ctx.moveTo( a.X( x ), a.Y( high( x ) ) ) : ctx.lineTo( a.X( x ), a.Y( high( x ) ) );

	}

	for ( let i = n; i >= 0; i -- ) {

		const x = from + ( to - from ) * i / n;
		ctx.lineTo( a.X( x ), a.Y( low( x ) ) );

	}

	ctx.closePath();
	ctx.fillStyle = color;
	ctx.fill();

}

/**
 * The radius of the ball around the parts of a model that are shown, from a point, and from it the height to frame so that
 * the model keeps one size and stays whole however it is turned.
 *
 * @param {Object3D} object
 * @param {Vector3} centre
 * @return {function({width: number, height: number}):number}
 */
export function visibleBall( object, centre ) {

	const p = new Vector3();
	let r = 0;
	object.updateMatrixWorld( true );
	object.traverseVisible( ( o ) => {

		if ( ! o.isMesh || o.isLineSegments2 || o.isInstancedMesh || ! o.geometry.attributes.position ) return;
		const pos = o.geometry.attributes.position;
		for ( let i = 0; i < pos.count; i ++ ) r = Math.max( r, p.fromBufferAttribute( pos, i ).applyMatrix4( o.matrixWorld ).distanceTo( centre ) );

	} );
	return ( view ) => r * 1.04 / Math.min( 1, view.width / view.height );

}

/** Readings in a column at a point: [ text, colour ] pairs. */
export function readings( ctx, x, y, rows, size = labelSize( 15 ), align = 'left' ) {

	for ( let i = 0; i < rows.length; i += 2 ) write( ctx, rows[ i ], x, y + size * 1.35 * i / 2, rows[ i + 1 ], size, align );

}

// --- the cross-section of the armature, drawn ------------------------------------------------------------------------------

/** The outline of one lamination, the same as the model's, as [ y, z ] pairs in millimetres with tooth 0 along +Y. */
function laminationOutline() {

	const R = FA130.core.diameter / 2, shoe = 5.0, tip = 5.3, w = FA130.core.tooth / 2, hub = 2.3, beta = SHOE_HALF;
	const gamma = Math.asin( w / shoe ), out = [], at = ( r, a ) => out.push( r * Math.cos( a ), r * Math.sin( a ) );
	const stem = ( phi, side, s ) => out.push( s * Math.cos( phi ) - side * w * Math.sin( phi ), s * Math.sin( phi ) + side * w * Math.cos( phi ) );
	for ( let k = 0; k < 3; k ++ ) {

		const phi = k * THIRD, next = phi + THIRD, sShoe = Math.sqrt( shoe * shoe - w * w ), sHub = Math.sqrt( hub * hub - w * w ), hubAngle = Math.asin( w / hub );
		at( tip, phi - beta );
		for ( let i = 0; i <= 14; i ++ ) at( R, phi - beta + 2 * beta * i / 14 );
		for ( let i = 0; i < 6; i ++ ) at( tip + ( shoe - tip ) * i / 6, phi + beta - ( beta - gamma ) * i / 6 );
		stem( phi, 1, sShoe );
		for ( let i = 0; i < 4; i ++ ) at( hub, phi + hubAngle + ( next - hubAngle - phi - hubAngle ) * i / 4 );
		stem( next, - 1, sHub );
		stem( next, - 1, sShoe );
		for ( let i = 1; i < 6; i ++ ) at( shoe + ( tip - shoe ) * i / 6, next - gamma - ( beta - gamma ) * i / 6 );

	}

	return new Float32Array( out );

}

/** The section of one side of a coil in its tooth's frame, [ across, along ] pairs: the turns fill the slot from the hub up to the shoe. */
function coilSide() {

	const U = FA130.core.tooth / 2 + 0.1, t = 1.6, s0 = 2.4, shoe = 4.9, out = [ U, s0, U + t, s0 ];
	for ( let i = 0; i <= 6; i ++ ) {

		const d = t * ( 1 - i / 6 );
		out.push( U + d, Math.sqrt( shoe * shoe - ( U + d ) * ( U + d ) ) );

	}

	return new Float32Array( out );

}

/** The can's section, a circle cut by two flats, as [ y, z ] pairs, moved in by `d`. */
function canSection( d ) {

	const r = FA130.diameter / 2 - d, h = FA130.flats / 2 - d, out = [];
	for ( let i = 0; i < 96; i ++ ) {

		const a = i / 96 * TAU, c = Math.cos( a ), s = Math.sin( a ), k = Math.min( r, h / Math.max( 1e-6, Math.abs( c ) ) );
		out.push( k * c, k * s );

	}

	return new Float32Array( out );

}

/** A magnet's section, as [ y, z ] pairs: towards +Z for `side` 1. */
function magnetSection( side ) {

	const rIn = FA130.diameter / 2 - FA130.wall - 0.02, hIn = FA130.flats / 2 - FA130.wall - 0.02, inner = FA130.core.diameter / 2 + FA130.gap, mid = side * Math.PI / 2, out = [];
	for ( let i = 0; i <= 30; i ++ ) {

		const a = mid - MAGNET_HALF + 2 * MAGNET_HALF * i / 30, k = Math.min( rIn, hIn / Math.max( 1e-6, Math.abs( Math.cos( a ) ) ) );
		out.push( k * Math.cos( a ), k * Math.sin( a ) );

	}

	for ( let i = 30; i >= 0; i -- ) {

		const a = mid - MAGNET_HALF + 2 * MAGNET_HALF * i / 30;
		out.push( inner * Math.cos( a ), inner * Math.sin( a ) );

	}

	return new Float32Array( out );

}

const LAMINATION = laminationOutline(), COIL_SIDE = coilSide(), CAN_OUT = canSection( 0 ), CAN_IN = canSection( FA130.wall ), MAGNETS = [ magnetSection( 1 ), magnetSection( - 1 ) ];

/**
 * Traces a polygon of [ y, z ] pairs turned by an angle about the shaft, seen from the rear (the end with the brushes),
 * where +Z is to the right and the armature turns clockwise.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Float32Array} pts
 * @param {number} cx
 * @param {number} cy
 * @param {number} s - Pixels per millimetre.
 * @param {number} angle
 * @param {boolean} [begin=true]
 */
function tracePolygon( ctx, pts, cx, cy, s, angle, begin = true ) {

	const c = Math.cos( angle ), n = Math.sin( angle );
	if ( begin ) ctx.beginPath();
	for ( let i = 0; i < pts.length; i += 2 ) {

		const y = pts[ i ] * c - pts[ i + 1 ] * n, z = pts[ i ] * n + pts[ i + 1 ] * c;
		i === 0 ? ctx.moveTo( cx + z * s, cy - y * s ) : ctx.lineTo( cx + z * s, cy - y * s );

	}

	ctx.closePath();

}

/** Traces a coil side, given in its tooth's frame, for tooth angle `theta` and side `u` (1 or −1). */
function traceSide( ctx, cx, cy, s, theta, u ) {

	const c = Math.cos( theta ), n = Math.sin( theta );
	ctx.beginPath();
	for ( let i = 0; i < COIL_SIDE.length; i += 2 ) {

		const across = u * COIL_SIDE[ i ], along = COIL_SIDE[ i + 1 ], y = along * c - across * n, z = along * n + across * c;
		i === 0 ? ctx.moveTo( cx + z * s, cy - y * s ) : ctx.lineTo( cx + z * s, cy - y * s );

	}

	ctx.closePath();

}



/**
 * The colour of a coil carrying a current: one way red and the other blue, deeper as it grows, as on the model.
 *
 * @param {number} i - A.
 * @param {number} scale - The current that shows at full colour.
 * @return {string}
 */
function coilColor( i, scale ) {

	const P = palette();
	const level = Math.round( 8 * Math.pow( Math.min( 1, Math.abs( i ) / scale ), 0.6 ) );
	return SHADES.get( i >= 0 ? P.c5 : P.c3 )[ level ];

}

/** Nine steps from the copper of the wire to each current colour, made once per colour. */
const SHADES = { cache: new Map(), get( hex ) {

	let s = this.cache.get( hex );
	if ( s === undefined ) {

		s = [];
		const a = new Color( '#B5703F' ), b = new Color( hex ), c = new Color();
		for ( let i = 0; i <= 8; i ++ ) s.push( '#' + c.copy( a ).lerp( b, 0.9 * i / 8 ).getHexString() );
		this.cache.set( hex, s );

	}

	return s;

} };

/**
 * The armature, magnets and can cut across the middle of the core and seen from the rear, with each coil side coloured by
 * its current and marked with the way the current runs, into the page or out of it.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cx - Centre, px.
 * @param {number} cy
 * @param {number} s - Pixels per millimetre.
 * @param {number} angle - Of the armature.
 * @param {ArrayLike<number>} coils - Currents, A, as `commutate` gives them.
 * @param {number} scale - The current that shows at full colour.
 * @param {boolean} [drawCoils=true] - False leaves the slots empty, for a figure that draws the turns itself.
 */
export function crossSection( ctx, cx, cy, s, angle, coils, scale, drawCoils = true ) {

	const P = palette();
	ctx.lineJoin = 'round';
	// the can, its wall filled between the two outlines
	tracePolygon( ctx, CAN_OUT, cx, cy, s, 0 );
	tracePolygon( ctx, CAN_IN, cx, cy, s, 0, false );
	ctx.fillStyle = '#C9CED4';
	ctx.fill( 'evenodd' );
	ctx.strokeStyle = faded( P.ink, 0.55 );
	ctx.lineWidth = 1;
	ctx.stroke();
	for ( let m = 0; m < 2; m ++ ) {

		tracePolygon( ctx, MAGNETS[ m ], cx, cy, s, 0 );
		ctx.fillStyle = '#6E7277';
		ctx.fill();
		ctx.stroke();
		write( ctx, m === 0 ? 'N' : 'S', cx + ( m === 0 ? 1 : - 1 ) * 8.1 * s, cy, '#FFFFFF', labelSize( 15 ) );

	}

	tracePolygon( ctx, LAMINATION, cx, cy, s, angle );
	ctx.fillStyle = '#B9BEC5';
	ctx.fill();
	ctx.strokeStyle = faded( P.ink, 0.6 );
	ctx.stroke();
	for ( let k = 0; k < ( drawCoils ? 3 : 0 ); k ++ ) {

		const theta = angle + k * THIRD, i = coils[ k ], color = Math.abs( i ) < 1e-9 ? '#B5703F' : coilColor( i, scale );
		for ( const u of SIDES ) {

			traceSide( ctx, cx, cy, s, theta, u );
			ctx.fillStyle = color;
			ctx.fill();
			ctx.strokeStyle = faded( P.ink, 0.6 );
			ctx.stroke();
			if ( Math.abs( i ) < 1e-9 ) continue;
			// a current that makes the tooth a north pole runs towards the front on the +u side: into the page seen from the rear
			const along = 3.45, across = u * 2.4, y = along * Math.cos( theta ) - across * Math.sin( theta ), z = along * Math.sin( theta ) + across * Math.cos( theta );
			const x0 = cx + z * s, y0 = cy - y * s, r = Math.max( 3, 0.42 * s ), into = u * i > 0;
			circle( ctx, x0, y0, r, P.paper, P.ink, 1.2 );
			if ( into ) {

				const d = r * 0.6;
				line( ctx, x0 - d, y0 - d, x0 + d, y0 + d, P.ink, 1.2 );
				line( ctx, x0 - d, y0 + d, x0 + d, y0 - d, P.ink, 1.2 );

			} else circle( ctx, x0, y0, r * 0.32, P.ink );

		}

	}

	circle( ctx, cx, cy, s, '#C3C7CC', faded( P.ink, 0.6 ), 1 );

}

const SIDES = [ 1, - 1 ];

/**
 * The commutator seen from the rear and drawn large, with its three segments, the two brushes and the three coils joined
 * in a triangle between the segments' tangs, each coil coloured by its current with the charge moving along it.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cx
 * @param {number} cy
 * @param {number} S - Distance from the centre to a corner of the triangle, px.
 * @param {number} angle
 * @param {Object} flow - From `commutate`.
 * @param {number} current - Through the brushes, A.
 * @param {Array<number>} phases - How far the charge has moved along each coil, px.
 * @param {Float32Array} scratch - Four numbers.
 * @param {Array<Function>} texts - Readings of each coil's current.
 */
export function commutatorView( ctx, cx, cy, S, angle, flow, current, phases, scratch, texts ) {

	const P = palette(), r1 = 0.17 * S, r2 = 0.27 * S, size = labelSize( 14 ), gap = COMMUTATION.gap / 2;
	const X = ( r, phi ) => cx + r * Math.sin( phi ), Y = ( r, phi ) => cy - r * Math.cos( phi );
	// the coils, from the tang of segment k to the tang of segment k + 1, bulging outwards
	for ( let k = 0; k < 3; k ++ ) {

		const a = angle + k * THIRD - THIRD / 2, b = a + THIRD, i = flow.coils[ k ], idle = Math.abs( i ) < 1e-9;
		const x0 = X( S, a ), y0 = Y( S, a ), x1 = X( S, b ), y1 = Y( S, b ), color = idle ? faded( P.ink, 0.35 ) : coilColor( i, 0.4 );
		ctx.save();
		ctx.translate( x0, y0 );
		ctx.rotate( Math.atan2( y1 - y0, x1 - x0 ) );
		circuit.inductance( ctx, 0, 0, Math.hypot( x1 - x0, y1 - y0 ), 5, color );
		ctx.restore();
		scratch[ 0 ] = x0;
		scratch[ 1 ] = y0;
		scratch[ 2 ] = x1;
		scratch[ 3 ] = y1;
		if ( ! idle ) circuit.charge( ctx, scratch, phases[ k ], P.c0, { gap: 16, radius: 2.6 } );
		const mid = angle + k * THIRD, out = S * 0.5 + S * 0.36;
		write( ctx, idle ? 'shorted' : texts[ k ]( Math.abs( i ) ), X( out, mid ), Y( out, mid ), idle ? P.muted : i > 0 ? P.c5 : P.c3, size );

	}

	// the tangs and the segments
	ctx.lineJoin = 'round';
	for ( let j = 0; j < 3; j ++ ) {

		const mid = angle + j * THIRD - THIRD / 2, a0 = angle + ( j - 1 ) * THIRD + gap, a1 = angle + j * THIRD - gap;
		line( ctx, X( r2, mid ), Y( r2, mid ), X( S, mid ), Y( S, mid ), '#B06A35', 2.5 );
		circle( ctx, X( S, mid ), Y( S, mid ), 3.2, '#B06A35' );
		ctx.beginPath();
		ctx.arc( cx, cy, r2, a0 - Math.PI / 2, a1 - Math.PI / 2 );
		ctx.arc( cx, cy, r1, a1 - Math.PI / 2, a0 - Math.PI / 2, true );
		ctx.closePath();
		ctx.fillStyle = '#CB8752';
		ctx.fill();
		ctx.strokeStyle = faded( P.ink, 0.6 );
		ctx.lineWidth = 1;
		ctx.stroke();

	}

	circle( ctx, cx, cy, r1 * 0.6, '#C3C7CC', faded( P.ink, 0.6 ), 1 );
	// the brushes press on the right (+) and the left (−)
	const level = Math.min( 1, Math.abs( current ) / 0.6 ), bw = 0.11 * S, bh = 0.09 * S;
	for ( const side of SIDES ) {

		const x0 = side > 0 ? cx + r2 : cx - r2 - bw;
		ctx.beginPath();
		ctx.rect( x0, cy - bh, bw, 2 * bh );
		ctx.fillStyle = '#CDA565';
		ctx.fill();
		ctx.globalAlpha = level * 0.85;
		ctx.fillStyle = P.c1;
		ctx.fill();
		ctx.globalAlpha = 1;
		ctx.strokeStyle = faded( P.ink, 0.6 );
		ctx.stroke();
		write( ctx, side > 0 ? '+' : '−', x0 + bw / 2, cy - bh - size * 0.75, P.text, Math.round( size * 1.2 ) );

	}

}

// --- one coil and a split ring, built -------------------------------------------------------------------------------------------

/**
 * The single coil of the first figure: 100 turns of the motor's 0.18 mm wire in a bundle about 2.1 mm thick, whose two long
 * sides run 11 mm along the shaft at 5 mm from it, just inside the magnets, and whose ends bend round the shaft; with its
 * two leads to a commutator of two halves the size of the motor's own.
 */
const ONE = { radius: 5, half: 5.5, bundle: 1.05 };

/** Points along a straight line, so that a smoothed path keeps it straight. */
function straight( out, a, b, n ) {

	for ( let i = 1; i < n; i ++ ) out.push( [ a[ 0 ] + ( b[ 0 ] - a[ 0 ] ) * i / n, a[ 1 ] + ( b[ 1 ] - a[ 1 ] ) * i / n, a[ 2 ] + ( b[ 2 ] - a[ 2 ] ) * i / n ] );

}

/** The end of the coil at `x`, bending out by `dir` along the shaft and round it on the side `zs`, from +Y to −Y if `down`. */
function bow( out, x, dir, zs, down ) {

	const r = ONE.radius, pts = [[ x + dir * 0.55, 4.35, zs * 0.85 ], [ x + dir * 0.9, 2.55, zs * 1.9 ], [ x + dir * 1.0, 0, zs * 2.3 ], [ x + dir * 0.9, - 2.55, zs * 1.9 ], [ x + dir * 0.55, - 4.35, zs * 0.85 ]];
	if ( ! down ) pts.reverse();
	out.push( [ x, down ? r : - r, 0 ], ...pts, [ x, down ? - r : r, 0 ] );

}

/**
 * The coil, its leads and the split commutator, as geometries in the motor's coordinates at armature angle 0, where the coil
 * lies in the plane of the shaft and +Y.
 *
 * @return {{coil: BufferGeometry, leads: BufferGeometry, halves: BufferGeometry}}
 */
function oneCoil() {

	const r = ONE.radius, x0 = STATIONS.core - ONE.half, x1 = STATIONS.core + ONE.half, c = STATIONS.core, ctrl = [[ c, r, 0 ]];
	straight( ctrl, [ c, r, 0 ], [ x1, r, 0 ], 4 );
	bow( ctrl, x1, 1, 1, true );
	straight( ctrl, [ x1, - r, 0 ], [ x0, - r, 0 ], 8 );
	bow( ctrl, x0, - 1, - 1, false );
	straight( ctrl, [ x0, r, 0 ], [ c, r, 0 ], 4 );
	ctrl.push( [ c, r, 0 ] );
	// drop points that repeat where the pieces meet
	const path = sculpt.smoothPath( ctrl.filter( ( p, i ) => i === 0 || Math.hypot( p[ 0 ] - ctrl[ i - 1 ][ 0 ], p[ 1 ] - ctrl[ i - 1 ][ 1 ], p[ 2 ] - ctrl[ i - 1 ][ 2 ] ) > 1e-6 ), 5 );
	const coil = sculpt.sweep( path, ONE.bundle, { around: 16, up: [ 0, 0, 1 ] } );
	const [ k0, k1 ] = STATIONS.commutator, leads = [];
	for ( const side of SIDES ) {

		const pts = [[ x0 - 0.45, side * 4.45, - 0.75 ], [ x0 - 1.4, side * 3.6, - 0.2 ], [ STATIONS.flange[ 1 ] + 0.3, side * 2.75, 0.2 ], [ STATIONS.flange[ 0 ] - 0.2, side * 2.6, 0.2 ], [ k1 - 0.7, side * 1.92, 0.2 ], [ k1 - 1.4, side * 1.84, 0.2 ]];
		leads.push( sculpt.sweep( sculpt.smoothPath( pts, 6 ), 0.11, { around: 8, endRound: true } ) );

	}

	// each half is centred on a side of the coil, so that its gaps pass under the brushes as the coil faces the magnets
	const g = COMMUTATION.gap / 2, halves = [];
	for ( const a of [ g, Math.PI + g ] ) {

		const half = parts.extrude( parts.sector( FA130.commutator.diameter / 2 - 0.5, FA130.commutator.diameter / 2, a, a + Math.PI - 2 * g ), k1 - k0, { chamfer: 0.06, curveSegments: 24 } );
		half.rotateY( Math.PI / 2 ).translate( ( k0 + k1 ) / 2, 0, 0 );
		halves.push( half );

	}

	return { coil, leads: parts.assemble( leads ), halves: parts.assemble( halves ) };

}

/** The torque of the single coil: 2 N B I l r, with the coil's own sizes, 0.14 T and the 0.37 A that one coil takes at best efficiency. */
const ONE_PEAK = 2 * 100 * 0.14 * 0.37 * ( 2 * ONE.half / 1000 ) * ( ONE.radius / 1000 );

/** Whether a brush covers a gap of the split ring, which happens round the dead points, where the coil faces the magnets. */
const bridged = ( a ) => Math.abs( Math.sin( a ) ) < Math.sin( COMMUTATION.bridge / 2 );

/** The share of the full current in the single coil: reversed every half turn, and none while a brush shorts it. */
const splitCurrent = ( a ) => bridged( a ) ? 0 : Math.sign( Math.sin( a ) );

/** Hides the parts of the motor that the first two figures leave out: the can, the end cap, the bearings and the washer. */
function strip( motor ) {

	return motor.show( { can: false, endCap: false, frontBearing: false, rearBearing: false, washer: false } );

}

const ANGLE_TICKS = [ 0, 90, 180, 270, 360 ].map( ( d ) => d * DEG ), angleText = ( a ) => `${ Math.round( a / DEG ) }°`;

/** A slider that scrubs the armature through one turn and follows it while the figure plays. */
function angleSlider( fig, element, color ) {

	fig.angleSlider = fig.slider( element, 'angle', {
		label: 'Angle of the armature',
		map: ( t ) => t * TAU,
		unmap: ( a ) => a / TAU,
		format: ( t ) => `${ Math.round( t * 360 ) } degrees`,
		color
	} );
	return fig.angleSlider;

}

/** Advances a playing figure's armature, slowly, keeping its slider with it. */
function advance( f, dt, rate ) {

	f.params.angle = ( f.params.angle + dt * rate ) % TAU;
	if ( f.angleSlider ) f.angleSlider.set( f.params.angle / TAU, true );

}

// --- figures -----------------------------------------------------------------------------------------------------------------------

export const figures = [
	{
		id: 'comm-split',
		title: 'A ring split in two',
		text: 'Here a single coil of 100 turns of the motor’s wire turns between its two magnets with its ends joined to a copper ring cut in two, so that each time the coil faces the magnets the brushes slide from one half to the other and the current in it turns round, from <span class="naz-c5">one way</span> to <span class="naz-c3">the other</span>, which keeps the <span class="naz-c2">push</span> on its sides turning the same way and makes the torque rise and fall without ever reversing, as the faint curve beneath it would if the current never changed.',
		controls: [ 'slider' ],
		build( container, angleEl ) {

			const P = palette(), s = stage( { euler: [ 1.05, 2.6, 0.35 ] } ), motor = strip( new MotorModel() );
			motor.show( { core: false, coil0: false, coil1: false, coil2: false, commutator: false, tangs: false } );
			const built = oneCoil(), copper = motor.colors.copper, coilMesh = inkedMesh( built.coil, { color: motor.colors.coil, cap: 'none', threshold: 55 } );
			motor.groups.armature.add( coilMesh, inkedMesh( built.leads, { color: motor.colors.coil, cap: 'none' } ), inkedMesh( built.halves, { color: copper, cap: 'none' } ) );
			s.root.add( motor.root );
			const centre = new Vector3( - 12, 0, 0 ), half = visibleBall( motor.root, centre );
			const pane = { left: 0, top: 0, width: 1, height: 1 }, view = new Projection(), base = new Color( motor.colors.coil ), red = new Color(), blue = new Color(), shown = new Color();
			const a = axes( { x0: 0, x1: TAU, y0: - 0.7, y1: 0.7, xs: ANGLE_TICKS, ys: [ - 0.6, - 0.3, 0, 0.3, 0.6 ], xText: angleText, yText: ( v ) => v.toFixed( 1 ), xName: 'angle of the coil', yName: 'torque, mN m' } );
			const withRing = ( x ) => ONE_PEAK * 1000 * splitCurrent( x ) * Math.sin( x ), without = ( x ) => ONE_PEAK * 1000 * Math.sin( x );
			const torqueText = reading( 'torque {0} mN m', 2 ), angleTextNow = reading( '{0}°', 0 ), green = tone( P.c2 );
			let wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.72 : 1.3,
				animated: true,
				control: s.control,
				label: 'A single coil turning between the motor’s magnets, its ends joined to a copper ring cut in two, with its torque plotted against its angle',
				params: { angle: 0.6 },
				resize( f ) {

					wide = f.width >= 600;

				},
				update: ( f, dt ) => advance( f, dt, 0.5 ),
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( wide ? 15 : 13 ), angle = f.params.angle, share = splitCurrent( angle );
					red.set( P.c5 );
					blue.set( P.c3 );
					shown.copy( base ).lerp( share > 0 ? red : blue, Math.abs( share ) * 0.85 );
					recolor( coilMesh, shown );
					motor.pose( angle );
					pane.width = W;
					pane.height = H * ( wide ? 0.62 : 0.58 );
					s.frame( pane, half( pane ), centre );
					f.renderScene( s.scene, s.camera, 0, 0, pane.width, pane.height );
					// the push on each side of the coil: along +Y or −Y, so that together they turn it
					view.set( pane, motor.root, s.camera );
					const c = Math.cos( angle ), n = Math.sin( angle ), push = 8 * share;
					for ( const side of SIDES ) {

						const y = side * ONE.radius * c, z = side * ONE.radius * n, x = STATIONS.core + 1;
						forceArrow( ctx, view.x( x, y, z ), view.y( x, y, z ), view.x( x, y - side * push, z ), view.y( x, y - side * push, z ), green, 0.9 );

					}

					for ( const m of motor.magnetFaces ) {

						const x = STATIONS.core + 7.5, z = m.centre.z * 1.25;
						write( ctx, m.pole, view.x( x, 0, z ), view.y( x, 0, z ), P.text, size );

					}

					const T = withRing( angle );
					write( ctx, angleTextNow( angle / DEG % 360 ), 12, size * 1.1, P.text, size, 'left' );
					write( ctx, torqueText( T ), 12, size * 2.4, P.c2, size, 'left' );
					// torque against angle: dashed if the current never turned round, solid with the split ring
					const b = a.box;
					b.x = W * ( wide ? 0.09 : 0.13 );
					b.y = pane.height + size * 2.2;
					b.w = W * ( wide ? 0.86 : 0.82 );
					b.h = H - b.y - size * 3;
					chart( ctx, a, size, P.c2 );
					trace( ctx, a, without, faded( P.ink, 0.4 ), 1.6, DASH );
					trace( ctx, a, withRing, P.c2, 2.6, SOLID, 360 );
					for ( const d of [ 0, Math.PI, TAU ] ) circle( ctx, a.X( d ), a.Y( 0 ), 3.5, P.paper, P.ink, 1.2 );
					write( ctx, 'current turns round', a.X( Math.PI ) - 8, a.Y( 0 ) + size * 1.05, P.muted, Math.round( size * 0.85 ), 'right' );
					write( ctx, 'without the split', a.X( 1.5 * Math.PI ), a.Y( - 0.27 ), P.muted, Math.round( size * 0.85 ) );
					const x = a.X( angle );
					line( ctx, x, b.y, x, b.y + b.h, faded( P.ink, 0.35 ), 1 );
					circle( ctx, x, a.Y( T ), 5, P.c2, P.paper, 2 );

				}
			} );
			angleSlider( fig, angleEl, P.c2 );
			return fig;

		}
	},
	{
		id: 'comm-three',
		title: 'Three segments and a triangle of coils',
		text: 'The real commutator has three copper segments, each joined to the ends of two coils so that the three coils make a triangle, and as it turns, shown here running at its best efficiency and slowed far down, one coil takes <span class="naz-c5">two thirds</span> of the current while the other two share <span class="naz-c3">a third</span> in series, until a brush slides across a gap, touches two segments at once and shorts the coil between them, which happens six times a turn and makes the resistance between the brushes step between two thirds and one half of a coil’s, if the brush covers the gap for eight degrees, which is assumed.',
		controls: [ 'slider' ],
		build( container, angleEl ) {

			const P = palette(), s = stage( { euler: [ 0.5, 2.25, 0.1 ] } ), motor = strip( new MotorModel() ).show( { magnets: false } );
			s.root.add( motor.root );
			const centre = new Vector3( - 13.5, 0, 0 ), half = visibleBall( motor.root, centre ), current = MOTOR.maxEfficiency.amps;
			const pane = { left: 0, top: 0, width: 1, height: 1 }, flow = commutate( 0, 0 ), phases = [ 0, 0, 0 ], scratch = new Float32Array( 4 ), texts = [ 0, 1, 2 ].map( () => reading( '{0} A', 2 ) );
			const share = new Float32Array( SAMPLES + 1 ), probe = commutate( 0, 0 );
			for ( let i = 0; i <= SAMPLES; i ++ ) share[ i ] = commutate( i / SAMPLES * TAU, 1, probe ).resistance;
			const ohms = ( x ) => share[ Math.min( SAMPLES, Math.round( ( ( x % TAU ) + TAU ) % TAU / TAU * SAMPLES ) ) ] * MOTOR.coil;
			const a = axes( { x0: 0, x1: TAU, y0: 0.9, y1: 1.6, xs: ANGLE_TICKS, ys: [ 1.0, 1.2, 1.4 ], xText: angleText, yText: ( v ) => v.toFixed( 1 ), xName: 'angle of the armature', yName: 'resistance between the brushes, Ω' } );
			const ohmText = reading( '{0} Ω', 2 ), amps = reading( '{0} A through the brushes', 2 );
			let wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.5 : 1.3,
				animated: true,
				control: s.control,
				label: 'The armature turning slowly with each coil coloured by its current, beside a drawing of the commutator and the triangle of coils, and the resistance between the brushes against angle',
				params: { angle: 0.25 },
				resize( f ) {

					wide = f.width >= 600;

				},
				update( f, dt ) {

					advance( f, dt, 0.4 );
					for ( let k = 0; k < 3; k ++ ) phases[ k ] += dt * flow.coils[ k ] * 90;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( wide ? 15 : 13 ), angle = f.params.angle;
					commutate( angle, current, flow );
					motor.pose( angle ).paint( flow.coils, { scale: 0.4, brush: current } );
					pane.width = wide ? W * 0.5 : W;
					pane.height = wide ? H * 0.66 : H * 0.34;
					s.frame( pane, half( pane ), centre );
					f.renderScene( s.scene, s.camera, 0, 0, pane.width, pane.height );
					// the drawing of the commutator, beside the model or under it
					const cx = wide ? W * 0.75 : W / 2, cy = wide ? H * 0.34 : pane.height + H * 0.2, S = Math.min( wide ? W * 0.16 : W * 0.3, wide ? H * 0.24 : H * 0.15 );
					commutatorView( ctx, cx, cy, S, angle, flow, current, phases, scratch, texts );
					write( ctx, 'seen from the brushes’ end', cx, cy + S * 0.5 + S * 0.75, P.muted, Math.round( size * 0.85 ) );
					write( ctx, amps( current ), 12, size * 1.1, P.c1, size, 'left' );
					// the resistance between the brushes round one turn, with the six switchings numbered
					const b = a.box;
					b.x = W * ( wide ? 0.09 : 0.13 );
					b.y = wide ? H * 0.74 : H * 0.82;
					b.w = W * ( wide ? 0.86 : 0.82 );
					b.h = H - b.y - size * 3;
					chart( ctx, a, size );
					trace( ctx, a, ohms, P.text, 2.2, SOLID, SAMPLES );
					for ( let i = 0; i < 6; i ++ ) {

						const x = a.X( SWITCHES[ i ] + COMMUTATION.bridge / 2 );
						write( ctx, String( i + 1 ), x, a.Y( 1.53 ), P.muted, Math.round( size * 0.8 ) );

					}

					const x = a.X( angle ), r = ohms( angle );
					line( ctx, x, b.y, x, b.y + b.h, faded( P.ink, 0.35 ), 1 );
					circle( ctx, x, a.Y( r ), 5, P.text, P.paper, 2 );
					write( ctx, ohmText( r ), b.x + b.w, b.y - size * 0.8, P.text, size, 'right' );

				}
			} );
			angleSlider( fig, angleEl, P.c1 );
			return fig;

		}
	},
	{
		id: 'comm-ripple',
		title: 'Why three poles never stall',
		text: 'Stop the armature at any angle and switch on, and the three coils between them still give a <span class="naz-c2">torque</span> that never falls far below the maker’s 3.5 millinewton metres at stall, dipping six times a turn as a brush shorts a coil, while an armature of two poles, drawn faint with the same average, has two dead points a turn where its torque is nothing at all and it cannot start, and the shape of the dips rests on a field that is assumed to be even under each magnet.',
		controls: [ 'slider' ],
		build( container, angleEl ) {

			const P = palette(), flow = commutate( 0, 0 ), stall = MOTOR.stall.torque * 1000, amps = MOTOR.stall.amps;
			const a = axes( { x0: 0, x1: TAU, y0: 0, y1: 6, xs: ANGLE_TICKS, ys: [ 0, 2, 4, 6 ], xText: angleText, xName: 'angle the armature stopped at', yName: 'torque at standstill, mN m' } );
			const three = ( x ) => rippleTorque( x, stall ), two = ( x ) => stall * Math.PI / 2 * Math.abs( Math.sin( x ) );
			let least = Infinity;
			for ( let i = 0; i < SAMPLES; i ++ ) least = Math.min( least, three( i / SAMPLES * TAU ) );
			const threeText = reading( 'three poles {0} mN m', 2 ), twoText = reading( 'two poles {0} mN m', 2 ), leastText = reading( 'never below {0}', 1 ), green = tone( P.c2 );
			let wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.72 : 2.0,
				label: 'The armature cut across with its coils coloured by their currents at standstill, and the torque it starts with plotted against the angle it stopped at, beside that of a two-pole armature',
				params: { angle: 0.45 },
				resize( f ) {

					wide = f.width >= 600;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, size = labelSize( wide ? 15 : 13 ), angle = f.params.angle;
					commutate( angle, amps, flow );
					const cx = wide ? W * 0.2 : W / 2, cy = wide ? H * 0.45 : H * 0.26, px = ( wide ? Math.min( W * 0.17, H * 0.42 ) : Math.min( W * 0.36, H * 0.2 ) ) / ( FA130.diameter / 2 );
					crossSection( ctx, cx, cy, px, angle, flow.coils, amps * 0.67 );
					const T = three( angle );
					turnArrow( ctx, cx, cy, 11.3 * px, - Math.PI / 2 - 0.2, 1.4 * T / stall, green, 0.9 );
					write( ctx, threeText( T ), cx, cy + 10.05 * px + size * 1.3, P.c2, size );
					write( ctx, twoText( two( angle ) ), cx, cy + 10.05 * px + size * 2.7, P.muted, size );
					const b = a.box;
					b.x = wide ? W * 0.47 : W * 0.13;
					b.y = wide ? H * 0.14 : H * 0.66;
					b.w = wide ? W * 0.5 : W * 0.82;
					b.h = ( wide ? H * 0.72 : H - b.y - size * 3 );
					chart( ctx, a, size, P.c2 );
					trace( ctx, a, two, faded( P.ink, 0.4 ), 1.6, DASH );
					trace( ctx, a, three, P.c2, 2.6, SOLID, 360 );
					for ( const d of [ 0, Math.PI, TAU ] ) circle( ctx, a.X( d ), a.Y( 0 ), 3.5, P.paper, P.ink, 1.2 );
					write( ctx, 'two poles: dead points', a.X( Math.PI ), a.Y( 0 ) - size * 0.85, P.muted, Math.round( size * 0.85 ) );
					line( ctx, b.x, a.Y( least ), b.x + b.w, a.Y( least ), faded( P.c2, 0.6 ), 1, DASH );
					write( ctx, leastText( least ), b.x + b.w, a.Y( least ) + size * 0.85, P.c2, Math.round( size * 0.85 ), 'right' );
					const x = a.X( angle );
					line( ctx, x, b.y, x, b.y + b.h, faded( P.ink, 0.35 ), 1 );
					circle( ctx, x, a.Y( two( angle ) ), 4, P.paper, P.ink, 1.5 );
					circle( ctx, x, a.Y( T ), 5, P.c2, P.paper, 2 );

				}
			} );
			fig.slider( angleEl, 'angle', { label: 'Angle the armature stopped at', map: ( t ) => t * TAU, unmap: ( v ) => v / TAU, format: ( t ) => `${ Math.round( t * 360 ) } degrees`, color: P.c2 } );
			return fig;

		}
	}
];
