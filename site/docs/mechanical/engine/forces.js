// Pressure, force and torque: what the burning gas does to the crankshaft, and what a flywheel is for.
import { Euler, Quaternion, Vector3 } from 'naz.js';
import {
	Figure, EngineModel, ENGINE, STROKES, parts, palette, withAlpha, shade, label, labelSize, font, line, arrow, arrowPath, plot, project, feather,
	smoothstep, pistonMotion, pressureCycle, atCycle, cylinderTorque, engineCycle
} from 'naz.js/explain';
import { stage, cycleSlider, STEEL } from '../../common.js';

const DEG = Math.PI / 180, TAU = Math.PI * 2, CYCLE = Math.PI * 4;
const RPM = 2000, SPIN = RPM * TAU / 60; // the engine speed the plots are drawn for, in rpm and rad/s
const AREA = Math.PI * ENGINE.bore * ENGINE.bore / 4 * 1e-6; // piston area, m²
const BASE_INERTIA = 0.05, WHEEL_INERTIA = 0.04; // kg m²: everything that turns without a flywheel, and the flywheel as modelled

// --- tables, one sample per degree of the cycle, worked out once ---------------

/**
 * Fills a per-degree table of the 720 degree cycle from a function of the cycle angle.
 *
 * @param {function(number):number} fn - Receives the cycle angle in radians.
 * @param {Float32Array} [out]
 * @return {Float32Array} 721 samples.
 */
function tabulate( fn, out = new Float32Array( 721 ) ) {

	for ( let d = 0; d <= 720; d ++ ) out[ d ] = fn( d * DEG );
	return out;

}

/**
 * The range a plot needs to hold some tables, with a margin above and below.
 *
 * @param {Array<ArrayLike<number>>} tables
 * @param {boolean} [zero=true] - Keep zero inside the range.
 * @return {{min: number, max: number, low: number, high: number}} Padded range, and the extreme samples.
 */
function span( tables, zero = true ) {

	let low = Infinity, high = - Infinity;
	for ( const t of tables ) for ( let i = 0; i < t.length; i ++ ) {

		if ( t[ i ] < low ) low = t[ i ];
		if ( t[ i ] > high ) high = t[ i ];

	}

	const a = zero ? Math.min( 0, low ) : low, b = zero ? Math.max( 0, high ) : high, pad = ( b - a ) * 0.1;
	return { min: a < 0 || ! zero ? a - pad : 0, max: b + pad, low, high };

}

const _m = {};
const PRESSURE = pressureCycle();
const GAS_TORQUE = tabulate( ( a ) => cylinderTorque( a, PRESSURE ) );
const VELOCITY = tabulate( ( a ) => pistonMotion( a, ENGINE.throw / 1000, ENGINE.rod / 1000, _m ).v * SPIN ); // m/s, upwards positive
const ACCELERATION = tabulate( ( a ) => pistonMotion( a, ENGINE.throw / 1000, ENGINE.rod / 1000, _m ).a * SPIN * SPIN ); // m/s²
const INERTIA_TORQUE = tabulate( ( a ) => cylinderTorque( a, PRESSURE, { speed: SPIN, gas: false } ) );
const ONE = engineCycle( PRESSURE, { cylinders: 1, rpm: RPM, inertia: BASE_INERTIA } );
const TWO = engineCycle( PRESSURE, { cylinders: 2, rpm: RPM, inertia: BASE_INERTIA } );
const FOUR = engineCycle( PRESSURE, { cylinders: 4, rpm: RPM, inertia: BASE_INERTIA } );
const EACH = [ 0, 1, 2, 3 ].map( ( c ) => tabulate( ( a ) => cylinderTorque( a + c * Math.PI, PRESSURE, { speed: SPIN } ) ) ); // the four fire half a turn apart

let PEAK = 0; // degree at which the pressure is highest
for ( let d = 0; d <= 720; d ++ ) if ( PRESSURE[ d ] > PRESSURE[ PEAK ] ) PEAK = d;

// --- the engines the figures look at, each built once and shared between them ------

/** Colours that leave the valve train grey, so that only piston, rod and crank carry colour. */
const quiet = () => ( { cam: STEEL, pulley: STEEL, intake: STEEL, exhaust: STEEL, flywheel: palette().c5 } );

let _single = null;

/**
 * One cylinder cut open across its centre line, on its own stage.
 *
 * @return {{engine: EngineModel, scene: Scene, root: Group, camera: OrthographicCamera, frame: Function}}
 */
function single() {

	if ( _single ) return _single;
	const s = stage( { drag: false } ), engine = new EngineModel( { cylinders: 1, colors: quiet() } );
	engine.cut( 'across' );
	s.root.add( engine.root );
	return ( _single = Object.assign( s, { engine } ) );

}

const _bare = {};

/**
 * A running engine without its castings, with one, two or four cylinders.
 *
 * @param {number} n - Cylinder count.
 * @return {{engine: EngineModel, scene: Scene, root: Group, camera: OrthographicCamera, frame: Function}}
 */
function bare( n ) {

	if ( _bare[ n ] ) return _bare[ n ];
	const s = stage( { drag: false } ), engine = new EngineModel( { cylinders: n, castings: false, gas: false, injectors: false, flywheel: n === 4, colors: quiet() } );
	s.root.add( engine.root );
	return ( _bare[ n ] = Object.assign( s, { engine } ) );

}

const DASH = [ 5, 6 ], DASH_LEVEL = [ 6, 5 ]; // the dashes of a line of action and of a mean
const _pane = { width: 0, height: 0 }; // stands in for a figure when a camera is framed to part of one
const SECTION_VIEW = /*@__PURE__*/ new Quaternion().setFromEuler( new Euler( 0.12, - 0.38, 0 ) );
const FRONT_VIEW = /*@__PURE__*/ new Quaternion().setFromEuler( new Euler( 0.06, - 0.2, 0 ) );
const BARE_VIEW = /*@__PURE__*/ new Quaternion().setFromEuler( new Euler( 0.3, 0.45, 0 ) );
const WHEEL_VIEW = /*@__PURE__*/ new Quaternion().setFromEuler( new Euler( 0.3, 2.5, 0 ) );

/**
 * Poses an engine and renders it into a rectangle of a figure.
 *
 * @param {Figure} f
 * @param {Object} s - What `single` or `bare` returned.
 * @param {number} angle - Crank angle, radians.
 * @param {number} x - Left of the rectangle, px.
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {Quaternion} quaternion - Orientation of the engine.
 * @param {number} tall - Model units from the middle to the top edge when height is what limits the view.
 * @param {number} wide - Model units from the middle to the side edge when width is what limits it.
 * @param {Vector3} [centre] - Point held in the middle; defaults to the engine's.
 */
function render( f, s, angle, x, y, w, h, quaternion, tall, wide, centre = s.engine.centre ) {

	s.engine.pose( angle );
	_pane.width = w;
	_pane.height = h;
	s.frame( _pane, Math.max( tall, wide * h / w ), centre, quaternion );
	s.engine.update();
	f.renderScene( s.scene, s.camera, x, y, w, h );

}

/** The left view most plots use: the single cylinder cut open. */
function sectionView( f, angle, x, y, w, h ) {

	const s = single();
	s.engine.show( { timing: true } );
	render( f, s, angle, x, y, w, h, SECTION_VIEW, 280, 150 );

}

/**
 * The left view of the figures about whole engines: one without its castings.
 *
 * @param {Figure} f
 * @param {number} n - Cylinder count: 1, 2 or 4.
 * @param {number} wheel - Scale of the flywheel in its plane, or 0 to leave it off; only the four has one.
 * @param {number} angle - Crank angle, radians.
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 */
function bareView( f, n, wheel, angle, x, y, w, h ) {

	const s = bare( n );
	if ( s.engine.flywheel ) {

		s.engine.show( { flywheel: wheel > 0 } );
		s.engine.flywheel.scale.set( wheel || 1, wheel || 1, 1 );

	}

	render( f, s, angle, x, y, w, h, wheel > 0 ? WHEEL_VIEW : BARE_VIEW, n === 1 ? 285 : 330, wheel > 0 ? 350 : n === 1 ? 150 : n === 2 ? 200 : 250 );

}

// --- the layout most figures share -------------------------------------------------

/**
 * A figure with an engine on the left third and a plot over the 720 degree cycle on the right,
 * both following one crank angle slider.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} angleEl - Element for the crank angle slider.
 * @param {Object} o
 * @param {string} o.label - Accessible description.
 * @param {function(Figure, CanvasRenderingContext2D, {x: number, y: number, w: number, h: number, right: number}, number):void} o.draw -
 *     Draws the plot into the given box, whose `right` is where the title line ends; the last argument is the cursor
 *     position, 0 to 1 across the cycle.
 * @param {function(Figure, number, number, number, number, number):void} [o.view] - Renders the left view; defaults to the cut cylinder.
 * @param {number} [o.angle=380] - Starting crank angle in degrees.
 * @param {boolean} [o.gutter=false] - Keep a margin to the right of the plot for the name of a `level`.
 * @param {Object} [o.params] - Further parameters.
 * @param {function(Figure, string, number):void} [o.onParam] - Called when a parameter changes, to rebuild tables outside draw.
 * @return {Figure}
 */
function cycleFigure( container, angleEl, o ) {

	const box = { x: 0, y: 0, w: 0, h: 0, right: 0 }, view = o.view || sectionView;
	if ( ! o.view ) single(); // built now, so that the first draw has nothing to make
	const fig = new Figure( container, {
		aspect: typeof window !== 'undefined' && window.innerWidth < 500 ? 1.45 : 1.8,
		label: o.label,
		params: Object.assign( { angle: ( o.angle ?? 380 ) * DEG }, o.params ),
		onParam: o.onParam,
		draw( f, ctx ) {

			const split = Math.round( f.width * 0.32 ), size = labelSize( 16 );
			view( f, f.params.angle, 0, 0, split, f.height );
			box.x = split + size;
			box.y = size * 2.2;
			box.right = f.width - size;
			box.w = box.right - box.x - ( o.gutter && f.width >= 520 ? size * 4.6 : 0 ); // a narrow figure gives the plot all of its width
			box.h = f.height - box.y - size * 2.4;
			o.draw( f, ctx, box, f.params.angle / CYCLE );

		}
	} );
	cycleSlider( fig, angleEl, palette().c2 );
	return fig;

}

/** Height in px of a value in a plot box drawn over the range `g`. */
const rise = ( b, g, v ) => b.y + b.h * ( g.max - v ) / ( g.max - g.min );

/**
 * A dashed level across a plot, for a mean, named in the gutter to its right where there is one.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number, right: number}} b - The plot box.
 * @param {{min: number, max: number}} g - The plot's range.
 * @param {number} value
 * @param {string} text - The value with its unit.
 * @param {string} color
 */
function level( ctx, b, g, value, text, color ) {

	const y = rise( b, g, value ), size = labelSize( 14 ), x = b.x + b.w + size * 0.5;
	line( ctx, b.x, y, b.x + b.w, y, color, 1.5, DASH_LEVEL );
	if ( b.right - x < size * 3 ) return;
	label( ctx, 'mean', x, y - size * 0.62, { color: palette().muted, size, weight: 400, align: 'left', halo: 0 } );
	label( ctx, text, x, y + size * 0.62, { color, size, align: 'left', halo: 0 } );

}

/**
 * A second reading at the right end of a plot's title line; it fades away where the line is too short for both.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number, right: number}} b - The plot box.
 * @param {string} text
 * @param {string} color
 * @param {number} [shift=0] - Distance to stop short of the right end, px.
 */
function aside( ctx, b, text, color, shift = 0 ) {

	const size = labelSize( 16 );
	label( ctx, text, b.right - shift, b.y - size * 0.2, { color, size, align: 'right', baseline: 'bottom', halo: 0, alpha: smoothstep( 380, 430, b.right - b.x ) } );

}

/**
 * The name of a plot above its top left corner, for plots whose first curve is not the main one.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} b - The plot box.
 * @param {string} text
 * @param {string} color
 */
function heading( ctx, b, text, color ) {

	const size = labelSize( 16 );
	label( ctx, text, b.x, b.y - size * 0.2, { color, size, align: 'left', baseline: 'bottom', halo: 0 } );

}

/** A number as text with a true minus sign. */
const numeral = ( v, digits = 0 ) => v.toFixed( digits ).replace( '-', '−' ).replace( /^−(0(\.0+)?)$/, '$1' );
const bar = ( v ) => `${ numeral( v, 1 ) } bar`, newtonMetres = ( v ) => `${ numeral( v ) } N m`, perMinute = ( v ) => `${ numeral( v ) } rpm`;
const metresPerSecond = ( v ) => `${ numeral( v, 1 ) } m/s`;

// --- forces on the cut cylinder -----------------------------------------------------

/**
 * The cut cylinder seen from the front through the power stroke, with the gas pressing on the
 * crown and the force the rod carries drawn over it, and optionally the lever arm that force
 * has about the crank axis.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} angleEl - Element for the crank angle slider.
 * @param {boolean} lever - Draw the rod's line of action, the lever arm and the torque.
 * @return {Figure}
 */
function forceFigure( container, angleEl, lever ) {

	const P = palette(), E = ENGINE, s = single(), k = {}, v = new Vector3(), centre = new Vector3( 46, 92, 0 );
	const at = ( f, x, y ) => project( s.root.localToWorld( v.set( x, y, 0 ) ), s.camera, f.width, f.height );
	const peakPush = ( PRESSURE[ PEAK ] - 1 ) * 1e5 * AREA, deep = shade( P.c3, 0.62 ), hot = shade( P.c1, 0.92 );
	const thin = { width: 3, headWidth: 9, headLength: 9 }, thick = { width: 6, headWidth: 16, headLength: 16 }; // resized with the figure in draw

	// an arrow with a rim of paper round it, so that it reads over parts of its own colour
	const inked = ( ctx, a, b, color, shape ) => {

		arrowPath( ctx, a.x, a.y, b.x, b.y, shape );
		ctx.lineWidth = 3;
		ctx.strokeStyle = P.paper;
		ctx.stroke();
		arrow( ctx, a.x, a.y, b.x, b.y, color, shape );

	};

	// a line with paper under it, for the same reason
	const ruled = ( ctx, a, b, color, width, dash ) => {

		line( ctx, a.x, a.y, b.x, b.y, withAlpha( P.paper, 0.85 ), width + 3 );
		line( ctx, a.x, a.y, b.x, b.y, color, width, dash );

	};

	const fig = new Figure( container, {
		aspect: 1.05,
		label: lever ? 'The cut cylinder on its power stroke with the force in the rod, the line it acts along and its lever arm about the crank axis' : 'The cut cylinder on its power stroke with the gas pressing on the piston and the force the rod carries',
		params: { angle: ( lever ? 410 : 385 ) * DEG },
		draw( f, ctx ) {

			const a = f.params.angle, size = labelSize( 18 ), wide = f.width >= 520; // a narrow figure has room for the numbers alone
			s.engine.show( { timing: false } ); // the belt runs behind the cut, where the readings go
			render( f, s, a, 0, 0, f.width, f.height, FRONT_VIEW, 190, 190, centre );
			feather( ctx, f.width, f.height, { top: f.height * 0.09 } );

			const scale = Math.min( 1, f.width / 640 );
			thin.width = 3 * scale;
			thin.headWidth = thin.headLength = 9 * scale;
			thick.width = 6 * scale;
			thick.headWidth = thick.headLength = 16 * scale;

			parts.crankSlider( a, E.throw, E.rod, k );
			const push = ( atCycle( PRESSURE, a ) - 1 ) * 1e5 * AREA; // the gas presses down and the air under the piston presses back, newtons
			const ux = k.x / E.rod, uy = ( k.y - k.pin ) / E.rod; // unit vector down the rod, from wrist pin to crank pin
			const carried = push / - uy; // the rod leans, so it carries a little more than the push it passes on
			const present = smoothstep( 0.004, 0.03, push / peakPush ); // arrows fade out with the force they stand for

			if ( lever ) {

				// where the rod's line comes nearest the crank axis: the lever arm ends there
				const along = - k.pin * uy, qx = ux * along, qy = k.pin + uy * along, arm = Math.hypot( qx, qy );
				const end = Math.max( along, E.rod ) + 34, o = at( f, 0, 0 ), q = at( f, qx, qy ), reach = at( f, E.throw, 0 );
				ctx.beginPath();
				ctx.ellipse( o.x, o.y, Math.abs( reach.x - o.x ), E.throw * ( o.y - at( f, 0, 1 ).y ), 0, 0, TAU );
				ctx.strokeStyle = withAlpha( P.ink, 0.3 );
				ctx.lineWidth = 1.2;
				ctx.stroke();
				ruled( ctx, at( f, 0, k.pin ), at( f, ux * end, k.pin + uy * end ), deep, 1.8, DASH );
				ruled( ctx, o, q, P.ink, 2.5, null );

				// a small square in the corner where the arm meets the line at a right angle
				const fade = smoothstep( 9, 16, arm ), c = 6, nx = - qx / ( arm || 1 ), ny = - qy / ( arm || 1 );
				const c0 = at( f, qx + nx * c, qy + ny * c ), c1 = at( f, qx + nx * c - ux * c, qy + ny * c - uy * c ), c2 = at( f, qx - ux * c, qy - uy * c );
				ctx.globalAlpha = fade;
				line( ctx, c0.x, c0.y, c1.x, c1.y, P.ink, 1.5 );
				line( ctx, c1.x, c1.y, c2.x, c2.y, P.ink, 1.5 );
				ctx.globalAlpha = 1;
				ctx.fillStyle = P.ink;
				ctx.beginPath();
				ctx.arc( o.x, o.y, 4, 0, TAU );
				ctx.arc( q.x, q.y, 3, 0, TAU );
				ctx.fill();

				const p = at( f, E.bore / 2 + 42, 196 );
				label( ctx, `${ ( carried / 1000 ).toFixed( 1 ) } kN${ wide ? ' in the rod' : '' }`, p.x, p.y, { color: deep, size, align: 'left' } );
				label( ctx, `× ${ arm.toFixed( 1 ) } mm${ wide ? ' of lever arm' : '' }`, p.x, p.y + size * 1.5, { color: P.ink, size, align: 'left' } );
				const m = at( f, nx * 8 + ux * 13, ny * 8 + uy * 13 ); // under the axis end of the arm, clear of the dashed line
				label( ctx, `${ arm.toFixed( 1 ) } mm`, m.x, m.y, { color: P.ink, size: size * 0.9, alpha: fade } );
				label( ctx, `= ${ newtonMetres( cylinderTorque( a, PRESSURE ) ) }${ wide ? ' of torque' : '' }`, p.x, p.y + size * 3, { color: P.c2, size, align: 'left' } );

			} else {

				// the gas on the crown
				const crown = k.pin + E.crown, reach = 5 + 22 * push / peakPush;
				ctx.globalAlpha = present;
				for ( let i = - 2; i <= 2; i ++ ) inked( ctx, at( f, i * 16, crown + reach ), at( f, i * 16, crown + 0.5 ), hot, thin );
				ctx.globalAlpha = 1;

				const p = at( f, E.bore / 2 + 42, 196 );
				label( ctx, `${ bar( atCycle( PRESSURE, a ) ) }${ wide ? ' of pressure' : '' }`, p.x, p.y, { color: hot, size, align: 'left' } );
				label( ctx, `${ ( push / 1000 ).toFixed( 1 ) } kN${ wide ? ' on the piston' : '' }`, p.x, p.y + size * 1.5, { color: hot, size, align: 'left' } );
				label( ctx, `${ ( carried / 1000 ).toFixed( 1 ) } kN${ wide ? ' in the rod' : '' }`, p.x, p.y + size * 3, { color: deep, size, align: 'left' } );

			}

			// the force in the rod
			const from = 18, length = 10 + 96 * carried / peakPush;
			ctx.globalAlpha = present;
			inked( ctx, at( f, ux * from, k.pin + uy * from ), at( f, ux * ( from + length ), k.pin + uy * ( from + length ) ), deep, thick );
			ctx.globalAlpha = 1;

		}
	} );

	fig.slider( angleEl, 'angle', {
		label: 'Crank angle in the power stroke',
		map: ( t ) => TAU + t * Math.PI,
		unmap: ( a ) => ( a - TAU ) / Math.PI,
		format: ( t ) => `${ Math.round( t * 180 ) } degrees after top dead centre`,
		color: P.c2
	} );
	return fig;

}

// --- figures -----------------------------------------------------------------------

export const figures = [
	{
		id: 'pressure',
		title: 'Pressure in the cylinder',
		text: 'The <span class="naz-c1">pressure</span> of the gas in the cylinder stays close to that of the air outside while a valve is open, climbs as the piston squeezes the mixture and, once the spark has set it alight, leaps to about fifty times the pressure of the air just after the piston passes the top, before it falls away as the piston is pushed down and the exhaust valve opens.',
		controls: [ 'slider' ],
		build( container, angleEl ) {

			const P = palette(), g = { min: 0, max: 60 };
			return cycleFigure( container, angleEl, {
				label: 'Cylinder pressure through the four strokes, beside the cut cylinder',
				draw( f, ctx, b, t ) {

					plot( ctx, b.x, b.y, b.w, b.h, { values: PRESSURE, min: g.min, max: g.max, color: P.c1, fill: true, cursor: t, format: bar, divisions: STROKES, title: 'cylinder pressure' } );
					label( ctx, `peak ${ Math.round( PRESSURE[ PEAK ] ) } bar`, b.x + b.w * PEAK / 720 - 10, rise( b, g, PRESSURE[ PEAK ] ) + 2, { color: P.text, size: labelSize( 14 ), align: 'right' } );

				}
			} );

		}
	},
	{
		id: 'gas-force',
		title: 'The force of the gas',
		text: 'That <span class="naz-c1">pressure</span> bears on the whole crown of the <span class="naz-c0">piston</span>, which at the peak adds up to a force of about thirty kilonewtons, roughly the weight of two cars, and the <span class="naz-c3">connecting rod</span> has to carry all of it down to the crank, and a little more whenever it leans, because only part of the force along a leaning rod points straight down the cylinder.',
		controls: [ 'slider' ],
		build: ( container, angleEl ) => forceFigure( container, angleEl, false )
	},
	{
		id: 'lever-arm',
		title: 'The lever arm',
		text: 'What turns the <span class="naz-c2">crank</span> is the force in the <span class="naz-c3">rod</span> multiplied by its lever arm, the shortest distance from the axis of the crank to the dashed line along which the rod pushes, and since that line passes straight through the axis when the piston is at the top or the bottom of its travel, the torque is zero at both ends of the stroke however hard the gas presses.',
		controls: [ 'slider' ],
		build: ( container, angleEl ) => forceFigure( container, angleEl, true )
	},
	{
		id: 'gas-torque',
		title: 'Torque from the gas',
		text: 'Multiplying force by lever arm at every crank angle gives the torque that the <span class="naz-c1">gas</span> of one cylinder puts on the crankshaft, which is one strong push during the power stroke and a weaker pull the other way during compression, when the crank has to do work on the gas instead of the gas doing work on the crank.',
		controls: [ 'slider' ],
		build( container, angleEl ) {

			const P = palette(), g = span( [ GAS_TORQUE ] );
			return cycleFigure( container, angleEl, {
				label: 'Torque on the crankshaft from the gas pressure of one cylinder through the four strokes',
				angle: 395,
				draw( f, ctx, b, t ) {

					plot( ctx, b.x, b.y, b.w, b.h, { values: GAS_TORQUE, min: g.min, max: g.max, color: P.c1, fill: true, cursor: t, format: newtonMetres, divisions: STROKES, title: 'torque from gas pressure' } );

				}
			} );

		}
	},
	{
		id: 'piston-speed',
		title: 'The speed of the piston',
		text: 'The <span class="naz-c0">piston</span> stops and turns round twice in every revolution, and at two thousand revolutions per minute it reaches more than nine metres per second in between, so near each end of its travel it has to be slowed down and sped up again with an acceleration, drawn in grey, that is hundreds of times that of gravity.',
		controls: [ 'slider' ],
		build( container, angleEl ) {

			const P = palette(), g = { min: - 10.6, max: 10.6 }, yellow = shade( P.c0, 0.92 );
			return cycleFigure( container, angleEl, {
				label: 'Piston velocity and acceleration through the cycle at two thousand revolutions per minute',
				angle: 74,
				draw( f, ctx, b, t ) {

					plot( ctx, b.x, b.y, b.w, b.h, { values: ACCELERATION, min: - 2800, max: 2800, color: P.muted, lineWidth: 1.5, divisions: STROKES } );
					plot( ctx, b.x, b.y, b.w, b.h, { values: VELOCITY, min: g.min, max: g.max, color: yellow, lineWidth: 2.5, cursor: t, format: metresPerSecond, frame: false } );
					heading( ctx, b, `piston velocity at ${ RPM } rpm`, yellow );
					aside( ctx, b, `acceleration ${ numeral( atCycle( ACCELERATION, f.params.angle ) ) } m/s²`, P.muted );

				}
			} );

		}
	},
	{
		id: 'inertia-torque',
		title: 'Torque from inertia',
		text: 'Speeding the <span class="naz-c0">piston</span> up takes force from the crank and slowing it down gives that force back, which shows as a torque that swings to both sides and comes to nothing over a whole turn, and because it grows with the square of the engine speed, doubling the speed with the second slider makes it four times as large.',
		controls: [ 'slider', 'slider' ],
		build( container, angleEl, speedEl ) {

			const P = palette(), yellow = shade( P.c0, 0.92 ), table = new Float32Array( 721 );
			const fill = ( rpm ) => {

				const speed = rpm * TAU / 60;
				return span( [ tabulate( ( a ) => cylinderTorque( a, PRESSURE, { speed, gas: false } ), table ) ] ).high;

			};

			const g = { min: 0, max: fill( 6000 ) * 1.12 };
			g.min = - g.max;
			let peak = fill( RPM );
			const fig = cycleFigure( container, angleEl, {
				label: 'Torque on the crankshaft from the mass of the piston alone, at a speed set by a slider',
				angle: 35,
				params: { rpm: RPM },
				onParam( f, key, value ) {

					if ( key === 'rpm' ) peak = fill( value );

				},
				draw( f, ctx, b, t ) {

					plot( ctx, b.x, b.y, b.w, b.h, { values: table, min: g.min, max: g.max, color: yellow, lineWidth: 2.5, fill: true, cursor: t, format: newtonMetres, divisions: STROKES, title: `torque from inertia at ${ f.params.rpm } rpm` } );
					aside( ctx, b, `swings to ${ Math.round( peak ) } N m`, P.text );

				}
			} );
			fig.slider( speedEl, 'rpm', {
				label: 'Engine speed',
				map: ( t ) => 1000 + Math.round( t * 100 ) * 50,
				unmap: ( rpm ) => ( rpm - 1000 ) / 5000,
				format: ( t ) => `${ 1000 + Math.round( t * 100 ) * 50 } revolutions per minute`,
				color: P.c0
			} );
			return fig;

		}
	},
	{
		id: 'one-cylinder-torque',
		title: 'The torque of one cylinder',
		text: 'Adding the torque from the <span class="naz-c1">gas</span> to the torque from <span class="naz-c0">inertia</span> gives <span class="naz-c2">everything</span> that one cylinder does to the crankshaft at two thousand revolutions per minute, and its mean over the whole cycle, drawn as a dashed line, is less than a tenth of the peak because the cylinder does useful work during only one stroke out of four.',
		controls: [ 'slider' ],
		build( container, angleEl ) {

			const P = palette(), g = span( [ ONE.torque, GAS_TORQUE, INERTIA_TORQUE ] ), yellow = shade( P.c0, 0.92 ), gas = withAlpha( P.c1, 0.75 );
			return cycleFigure( container, angleEl, {
				label: 'The torque of one cylinder from gas and inertia together, with its mean over the cycle',
				gutter: true,
				angle: 395,
				draw( f, ctx, b, t ) {

					level( ctx, b, g, ONE.mean, newtonMetres( ONE.mean ), P.text );
					plot( ctx, b.x, b.y, b.w, b.h, { values: GAS_TORQUE, min: g.min, max: g.max, color: gas, lineWidth: 1.3, frame: false } );
					plot( ctx, b.x, b.y, b.w, b.h, { values: INERTIA_TORQUE, min: g.min, max: g.max, color: yellow, lineWidth: 1.3, frame: false } );
					plot( ctx, b.x, b.y, b.w, b.h, { values: ONE.torque, min: g.min, max: g.max, color: P.c2, lineWidth: 2.5, cursor: t, format: newtonMetres, divisions: STROKES, title: 'torque of one cylinder' } );
					aside( ctx, b, 'inertia', yellow );
					ctx.font = font( labelSize( 16 ) );
					aside( ctx, b, 'gas', P.c1, ctx.measureText( 'inertia' ).width + labelSize( 16 ) * 0.7 );

				}
			} );

		}
	},
	{
		id: 'four-cylinder-torque',
		title: 'The torque of four cylinders',
		text: 'A four-cylinder engine fires one cylinder every half turn, so the four torques, drawn faintly, overlap into a <span class="naz-c2">total</span> that repeats four times in a cycle and has four times the mean, although it still swings from far above that mean to below zero between one firing and the next.',
		controls: [ 'slider' ],
		build( container, angleEl ) {

			const P = palette(), g = span( [ ...EACH, FOUR.torque ] ), faint = withAlpha( P.c2, 0.4 );
			bare( 4 );
			return cycleFigure( container, angleEl, {
				label: 'The torque of each of four cylinders and their sum through one cycle, beside the running engine',
				gutter: true,
				angle: 395,
				view: ( f, angle, x, y, w, h ) => bareView( f, 4, 0, angle, x, y, w, h ),
				draw( f, ctx, b, t ) {

					level( ctx, b, g, FOUR.mean, newtonMetres( FOUR.mean ), P.text );
					for ( const each of EACH ) plot( ctx, b.x, b.y, b.w, b.h, { values: each, min: g.min, max: g.max, color: faint, lineWidth: 1.2, frame: false } );
					plot( ctx, b.x, b.y, b.w, b.h, { values: FOUR.torque, min: g.min, max: g.max, color: P.c2, lineWidth: 2.5, cursor: t, format: newtonMetres, divisions: STROKES, title: 'torque of four cylinders' } );

				}
			} );

		}
	},
	{
		id: 'speed-ripple',
		title: 'The ripple in speed',
		text: 'Because the load on an engine is steady while its torque is not, a <span class="naz-c2">crankshaft</span> without a flywheel speeds up during every power stroke and slows down until the next one, and choosing one, two or four cylinders shows how the swing in speed around two thousand revolutions per minute shrinks as the firings come closer together.',
		controls: [ 'slider', 'segmented' ],
		build( container, angleEl, countEl ) {

			const P = palette(), runs = [ ONE, TWO, FOUR ], counts = [ 1, 2, 4 ], names = [ 'one cylinder', 'two cylinders', 'four cylinders' ];
			const g = span( [ ONE.speed ], false ), swings = runs.map( ( r ) => Math.round( span( [ r.speed ], false ).high - span( [ r.speed ], false ).low ) );
			bare( 1 );
			bare( 4 );
			const fig = cycleFigure( container, angleEl, {
				label: 'Crankshaft speed through one cycle for an engine of one, two or four cylinders without a flywheel',
				gutter: true,
				angle: 430,
				params: { count: 0 },
				onParam( f, key, value ) {

					if ( key === 'count' ) bare( counts[ value ] ); // the twin is built when it is first asked for

				},
				view: ( f, angle, x, y, w, h ) => bareView( f, counts[ f.params.count ], 0, angle, x, y, w, h ),
				draw( f, ctx, b, t ) {

					const i = f.params.count;
					level( ctx, b, g, RPM, perMinute( RPM ), P.text );
					plot( ctx, b.x, b.y, b.w, b.h, { values: runs[ i ].speed, min: g.min, max: g.max, color: P.c2, lineWidth: 2.5, cursor: t, format: perMinute, divisions: STROKES, title: `crank speed with ${ names[ i ] }` } );
					aside( ctx, b, `swing ${ swings[ i ] } rpm`, P.text );

				}
			} );
			fig.segmented( countEl, 'count', [ 'One cylinder', 'Two', 'Four' ], { label: 'Number of cylinders' } );
			return fig;

		}
	},
	{
		id: 'flywheel-effect',
		title: 'The effect of the flywheel',
		text: 'A <span class="naz-c5">flywheel</span> bolted to the end of the crankshaft adds moment of inertia, so that the same swings of torque change the speed by less, and making the wheel larger or smaller with the second slider shows the ripple of the <span class="naz-c2">engine without it</span>, drawn faintly, being flattened towards a steady speed.',
		controls: [ 'slider', 'slider' ],
		build( container, angleEl, wheelEl ) {

			const P = palette(), g = { min: RPM - 125, max: RPM + 125 }, faint = withAlpha( P.c2, 0.5 );
			let run = null, swing = 0;
			const turnWith = ( inertia ) => {

				run = engineCycle( PRESSURE, { cylinders: 4, rpm: RPM, inertia: BASE_INERTIA + inertia } );
				const s = span( [ run.speed ], false );
				swing = s.high - s.low;

			};

			turnWith( WHEEL_INERTIA );
			bare( 4 );
			const fig = cycleFigure( container, angleEl, {
				label: 'Crankshaft speed of a four-cylinder engine through one cycle, with a flywheel whose size is set by a slider',
				gutter: true,
				angle: 430,
				params: { inertia: WHEEL_INERTIA },
				onParam( f, key, value ) {

					if ( key === 'inertia' ) turnWith( value );

				},
				// a wheel of the same thickness holds inertia in proportion to the fourth power of its radius
				view: ( f, angle, x, y, w, h ) => bareView( f, 4, Math.pow( f.params.inertia / WHEEL_INERTIA, 0.25 ), angle, x, y, w, h ),
				draw( f, ctx, b, t ) {

					level( ctx, b, g, RPM, perMinute( RPM ), P.text );
					plot( ctx, b.x, b.y, b.w, b.h, { values: FOUR.speed, min: g.min, max: g.max, color: faint, lineWidth: 1.5, divisions: STROKES } );
					plot( ctx, b.x, b.y, b.w, b.h, { values: run.speed, min: g.min, max: g.max, color: P.c5, lineWidth: 2.5, cursor: t, format: perMinute, frame: false } );
					heading( ctx, b, `speed with a ${ f.params.inertia.toFixed( 2 ) } kg m² flywheel`, P.c5 );
					aside( ctx, b, `swing ${ Math.round( swing ) } rpm`, P.text );

				}
			} );
			fig.slider( wheelEl, 'inertia', {
				label: 'Moment of inertia of the flywheel',
				map: ( t ) => 0.01 + Math.round( t * 100 ) * 0.0015,
				unmap: ( inertia ) => ( inertia - 0.01 ) / 0.15,
				format: ( t ) => `${ ( 0.01 + t * 0.15 ).toFixed( 2 ) } kilogram metres squared`,
				color: P.c5
			} );
			return fig;

		}
	}
];
