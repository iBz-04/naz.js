// The LED torch: the white LED that stands in for the unnamed one in the maker's LED torch, opened to its die and
// phosphor; why it cannot be run straight from two cells and what a driver does about it, worked out on the circuit
// model; how its light grows with current; and the two torches side by side with their published figures.
import { Vector3 } from 'naz.js';
import { Figure, circle, circuit, faded, labelSize, line, mix, palette, place, reading, recolor, smoothstep, withAlpha, write } from 'naz.js/explain';
import { Circuit } from 'naz.js/explain/sim';
import { stage } from '../../common.js';
import { columns, keeper, shape } from '../../computers/microcontrollers/shared.js';
import { DISCHARGE, emf, resistance } from './battery.js';
import { LED, ledEmitter } from './bulb.js';
import { TORCH, TorchModel } from './model.js';

// --- the LED, from its datasheet ----------------------------------------------------------------------

/** The LED's forward current against its voltage at a junction temperature of 85 °C, read from its datasheet's curve. */
const IV = { amps: [ 0.1, 0.25, 0.35, 0.5, 0.7, 1, 1.5, 2 ], volts: [ 2.6, 2.66, 2.7, 2.745, 2.8, 2.87, 2.97, 3.06 ] };

/**
 * Its light against current at 85 °C, as a percentage of the light at 350 mA, read from the datasheet's curve. Below the
 * lowest point the light is assumed to fall in proportion to the current, to nothing at none.
 */
const FLUX = { amps: [ 0, 0.1, 0.35, 0.5, 0.7, 1, 1.5, 2 ], percent: [ 0, 31, 100, 140, 185, 248, 343, 427 ] };

/** The range of the maker's brightness grades at 350 mA and 85 °C, lumens. */
const LUMENS = [ 130, 180 ];

/**
 * The LED as the circuit model's diode, I = Is ( exp( V / n Vt ) − 1 ) behind a series resistance, with the three numbers
 * fitted by least squares to the eight points of the datasheet's curve, which it meets within 0.009 V.
 */
const DIODE = { saturation: 1.835e-22, emission: 2.089, series: 0.162 };
const NVT = DIODE.emission * 0.025852; // V

/**
 * The voltage across the fitted LED at a current, which is the same equation the circuit model solves.
 *
 * @param {number} amps
 * @return {number} V.
 */
const ledVolts = ( amps ) => amps <= 0 ? 0 : NVT * Math.log1p( amps / DIODE.saturation ) + DIODE.series * amps;

/**
 * A smooth curve through points that never overshoots them, as a monotone cubic.
 *
 * @param {Array<number>} xs - Rising.
 * @param {Array<number>} ys
 * @return {function(number):number} Holds the end values beyond the points.
 */
function monotone( xs, ys ) {

	const n = xs.length, d = new Float64Array( n - 1 ), m = new Float64Array( n );
	for ( let i = 0; i < n - 1; i ++ ) d[ i ] = ( ys[ i + 1 ] - ys[ i ] ) / ( xs[ i + 1 ] - xs[ i ] );
	m[ 0 ] = d[ 0 ];
	m[ n - 1 ] = d[ n - 2 ];
	for ( let i = 1; i < n - 1; i ++ ) m[ i ] = d[ i - 1 ] * d[ i ] <= 0 ? 0 : ( d[ i - 1 ] + d[ i ] ) / 2;
	for ( let i = 0; i < n - 1; i ++ ) {

		if ( d[ i ] === 0 ) {

			m[ i ] = m[ i + 1 ] = 0;
			continue;

		}

		const a = m[ i ] / d[ i ], b = m[ i + 1 ] / d[ i ], s = a * a + b * b;
		if ( s > 9 ) {

			m[ i ] = 3 / Math.sqrt( s ) * a * d[ i ];
			m[ i + 1 ] = 3 / Math.sqrt( s ) * b * d[ i ];

		}

	}

	return ( x ) => {

		if ( x <= xs[ 0 ] ) return ys[ 0 ];
		if ( x >= xs[ n - 1 ] ) return ys[ n - 1 ];
		let i = 0;
		while ( x > xs[ i + 1 ] ) i ++;
		const h = xs[ i + 1 ] - xs[ i ], t = ( x - xs[ i ] ) / h, t2 = t * t, t3 = t2 * t;
		return ( 2 * t3 - 3 * t2 + 1 ) * ys[ i ] + ( t3 - 2 * t2 + t ) * h * m[ i ] + ( - 2 * t3 + 3 * t2 ) * ys[ i + 1 ] + ( t3 - t2 ) * h * m[ i + 1 ];

	};

}

/** The LED's light at a current, percent of the light at 350 mA. */
const light = monotone( FLUX.amps, FLUX.percent );

// --- two cells running down, straight onto the LED or through a driver ---------------------------------

const END = DISCHARGE.charge[ DISCHARGE.charge.length - 1 ]; // A h at the end of the cell model's table
const HOURS = 30, SAMPLES = 301, DT = HOURS / ( SAMPLES - 1 ), SUB = 6; // a sample every six minutes, each in six steps
const SPENT = 0.8; // V a cell, the end point of the maker's discharge tests
const MAKER_HIGH = 16; // hours, the maker's run time for its LED torch on its brighter setting

/**
 * Two cells in series on a circuit model, each a battery whose voltage follows the charge it has given behind a
 * resistor that is set to the cell's resistance at that charge, as in the chapter on running down.
 *
 * @param {Circuit} c
 * @return {{top: number, battery: number, inner: Array<number>}} The positive terminal of the pair, the first battery and
 *     the two resistors.
 */
function cellPair( c ) {

	let below = 0, battery = - 1;
	const inner = [];
	for ( let i = 0; i < 2; i ++ ) {

		const plus = c.node(), terminal = c.node(), b = c.battery( plus, below, { voltage: ( soc ) => emf( ( 1 - soc ) * END ), resistance: 0, capacity: END } );
		if ( i === 0 ) battery = b;
		inner.push( c.resistor( plus, terminal, resistance( 0 ) ) );
		below = terminal;

	}

	return { top: below, battery, inner };

}

/** Arrays for one run, every `DT` hours. */
const run = () => ( {
	volts: new Float32Array( SAMPLES ), // across the pair of cells
	cells: new Float32Array( SAMPLES ), // current out of the cells
	led: new Float32Array( SAMPLES ), // current through the LED
	ledVolts: new Float32Array( SAMPLES ),
	emf: new Float32Array( SAMPLES ), // of the pair
	ohms: new Float32Array( SAMPLES ), // inside the pair
	end: Infinity // hours until the driver can no longer hold its current
} );

/**
 * The LED wired straight across the two cells: the circuit model finds the one current at which the cells' falling
 * voltage and the LED's curve agree, step after step as the cells give up their charge.
 *
 * @param {Object} out - From `run()`.
 */
function direct( out ) {

	const c = new Circuit( { nodes: 8, elements: 8 } ), pair = cellPair( c ), led = c.diode( pair.top, 0, DIODE ), h = DT * 3600 / SUB;
	for ( let k = 0; k < SAMPLES; k ++ ) {

		for ( let s = 0; s < ( k === 0 ? 1 : SUB ); s ++ ) {

			const ah = ( 1 - c.soc[ pair.battery ] ) * END;
			for ( const r of pair.inner ) c.setValue( r, resistance( ah ) );
			c.step( k === 0 ? 1e-3 : h );

		}

		const ah = ( 1 - c.soc[ pair.battery ] ) * END;
		out.volts[ k ] = out.ledVolts[ k ] = c.voltage[ pair.top ];
		out.cells[ k ] = out.led[ k ] = c.current[ led ];
		out.emf[ k ] = 2 * emf( ah );
		out.ohms[ k ] = 2 * resistance( ah );

	}

}

/**
 * The LED behind a driver, taken as an ideal current regulator: on its output a current source holds the LED's current,
 * and on its input it draws from the cells exactly the power the LED takes, wasting none, so that the current it draws
 * is the smaller root of E I − r I² = P. It gives up when that has no root or when the cells fall below the maker's
 * end point of 0.8 V each, and then the cells rest.
 *
 * @param {number} amps - The current it holds.
 * @param {Object} out - From `run()`.
 */
function driven( amps, out ) {

	const c = new Circuit( { nodes: 8, elements: 8 } ), pair = cellPair( c ), draw = c.currentSource( pair.top, 0, 0 );
	const anode = c.node(), source = c.currentSource( 0, anode, amps ), led = c.diode( anode, 0, DIODE ), h = DT * 3600 / SUB;
	let on = true;
	out.end = Infinity;
	for ( let k = 0; k < SAMPLES; k ++ ) {

		for ( let s = 0; s < ( k === 0 ? 1 : SUB ); s ++ ) {

			const ah = ( 1 - c.soc[ pair.battery ] ) * END, E = 2 * emf( ah ), r = 2 * resistance( ah );
			for ( const e of pair.inner ) c.setValue( e, resistance( ah ) );
			let I = 0;
			if ( on ) {

				const P = ledVolts( amps ) * amps, root = E * E - 4 * r * P;
				I = root > 0 ? ( E - Math.sqrt( root ) ) / ( 2 * r ) : 0;
				if ( root <= 0 || E - I * r < 2 * SPENT ) {

					on = false;
					I = 0;
					out.end = ( k - 1 + s / SUB ) * DT;
					c.setValue( source, 0 );

				}

			}

			c.setValue( draw, I );
			c.step( k === 0 ? 1e-3 : h );

		}

		const ah = ( 1 - c.soc[ pair.battery ] ) * END;
		out.volts[ k ] = c.voltage[ pair.top ];
		out.cells[ k ] = c.current[ draw ];
		out.led[ k ] = on ? c.current[ led ] : 0;
		out.ledVolts[ k ] = on ? c.voltage[ anode ] : 0;
		out.emf[ k ] = 2 * emf( ah );
		out.ohms[ k ] = 2 * resistance( ah );

	}

}

/**
 * Value of a run's array at a time, joining its samples with straight lines.
 *
 * @param {Float32Array} values
 * @param {number} hours
 * @return {number}
 */
function at( values, hours ) {

	const u = Math.min( SAMPLES - 1, Math.max( 0, hours / DT ) ), i = Math.min( SAMPLES - 2, Math.floor( u ) );
	return values[ i ] + ( values[ i + 1 ] - values[ i ] ) * ( u - i );

}

// --- drawing ------------------------------------------------------------------------------------------

const SOLID = [], DASH = [ 6, 5 ];
const GOLD = '#B8901A'; // the light's yellow, darkened so that it reads on the paper

/**
 * A box for a plot with its axes: lines along the left and the bottom, a tick and a number at each division, and the name of
 * each axis.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} b
 * @param {Object} o - Made once, when the figure is built.
 * @param {Array<Array>} o.across - [ position from 0 to 1, text ] of each division along the bottom.
 * @param {Array<Array>} o.up - [ position from 0 to 1, text ] of each division up the side.
 * @param {string} o.xName
 * @param {string} o.yName
 * @param {number} size - Of the numbers, px.
 */
function axes( ctx, b, o, size ) {

	const P = palette(), ink = faded( P.ink, 0.45 ), faint = faded( P.ink, 0.08 );
	for ( let i = 0; i < o.across.length; i ++ ) {

		const u = o.across[ i ][ 0 ], text = o.across[ i ][ 1 ], x = b.x + b.w * u;
		if ( u > 0 ) line( ctx, x, b.y, x, b.y + b.h, faint, 1 );
		line( ctx, x, b.y + b.h, x, b.y + b.h + 4, ink, 1 );
		write( ctx, text, x, b.y + b.h + size * 0.95, P.muted, size );

	}

	for ( let i = 0; i < o.up.length; i ++ ) {

		const u = o.up[ i ][ 0 ], text = o.up[ i ][ 1 ], y = b.y + b.h * ( 1 - u );
		if ( u > 0 ) line( ctx, b.x, y, b.x + b.w, y, faint, 1 );
		line( ctx, b.x - 4, y, b.x, y, ink, 1 );
		write( ctx, text, b.x - 7, y, P.muted, size, 'right' );

	}

	line( ctx, b.x, b.y, b.x, b.y + b.h, ink, 1 );
	line( ctx, b.x, b.y + b.h, b.x + b.w, b.y + b.h, ink, 1 );
	write( ctx, o.xName, b.x + b.w, b.y + b.h + size * 2.2, P.muted, size, 'right' );
	write( ctx, o.yName, b.x, b.y - size * 0.95, P.muted, size, 'left' );

}

/**
 * Divisions of an axis as [ position from 0 to 1, text ] pairs.
 *
 * @param {Array<number>} values
 * @param {number} low
 * @param {number} high
 * @param {function(number):string} [text]
 * @param {boolean} [log=false] - Spaced by their logarithms.
 * @return {Array<Array>}
 */
function ticks( values, low, high, text = String, log = false ) {

	return values.map( ( v ) => [ log ? Math.log( v / low ) / Math.log( high / low ) : ( v - low ) / ( high - low ), text( v ) ] );

}

/**
 * A soft round glow in one colour, drawn once on a canvas of its own so that a figure can lay it down every frame with
 * `drawImage` and create nothing.
 *
 * @param {string} color
 * @return {HTMLCanvasElement}
 */
function glowSprite( color ) {

	const c = document.createElement( 'canvas' ), g = c.getContext( '2d' );
	c.width = c.height = 128;
	const grad = g.createRadialGradient( 64, 64, 0, 64, 64, 64 );
	grad.addColorStop( 0, withAlpha( color, 0.95 ) );
	grad.addColorStop( 0.25, withAlpha( color, 0.5 ) );
	grad.addColorStop( 0.6, withAlpha( color, 0.14 ) );
	grad.addColorStop( 1, withAlpha( color, 0 ) );
	g.fillStyle = grad;
	g.fillRect( 0, 0, 128, 128 );
	return c;

}

/**
 * Lays a glow sprite down centred on a point.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {HTMLCanvasElement} sprite
 * @param {number} x
 * @param {number} y
 * @param {number} r - Radius, px.
 * @param {number} alpha
 */
function glow( ctx, sprite, x, y, r, alpha ) {

	if ( alpha <= 0.01 || r <= 0 ) return;
	const before = ctx.globalAlpha;
	ctx.globalAlpha = before * Math.min( 1, alpha );
	ctx.drawImage( sprite, x - r, y - r, 2 * r, 2 * r );
	ctx.globalAlpha = before;

}

const _a = { x: 0, y: 0, z: 0, visible: false }, _b = { x: 0, y: 0, z: 0, visible: false }, _c = { x: 0, y: 0, z: 0, visible: false };
const GOLDEN = Math.PI * ( 3 - Math.sqrt( 5 ) );

/**
 * Light leaving the die: rays spread over the LED's 125° beam, each carrying a few short streaks that move out from the die.
 * Below the phosphor every streak is the die's blue; above it some have been turned yellow, so that together they look white.
 * Drawn on the 2D overlay from points of the LED's own frame, so the rays turn with the model.
 */
class Rays {

	/**
	 * @param {number} [count=14]
	 */
	constructor( count = 14 ) {

		this.count = count;
		this.dir = new Float32Array( 3 * count );
		this.from = new Float32Array( 3 * count );
		this.phase = new Float32Array( count );
		const half = 62.5 * Math.PI / 180; // half the viewing angle, exact
		for ( let k = 0; k < count; k ++ ) {

			const theta = half * Math.sqrt( ( k + 0.5 ) / count ), phi = k * GOLDEN;
			this.dir[ 3 * k ] = Math.sin( theta ) * Math.cos( phi );
			this.dir[ 3 * k + 1 ] = Math.cos( theta );
			this.dir[ 3 * k + 2 ] = Math.sin( theta ) * Math.sin( phi );
			// each ray starts somewhere over the die's top
			const u = Math.sin( k * 12.9898 ) * 43758.5453, v = Math.sin( k * 78.233 ) * 12543.1234;
			this.from[ 3 * k ] = ( u - Math.floor( u ) - 0.5 ) * LED.die.side * 0.8;
			this.from[ 3 * k + 2 ] = ( v - Math.floor( v ) - 0.5 ) * LED.die.side * 0.8;
			this.phase[ k ] = ( u * 7 ) - Math.floor( u * 7 );

		}

	}

	/**
	 * @param {CanvasRenderingContext2D} ctx
	 * @param {Object} view - The figure or the part of it the scene is drawn in.
	 * @param {Object3D} object - The LED's root.
	 * @param {Camera} camera
	 * @param {number} time - s.
	 * @param {number} phosphor - Height of the top of the phosphor in the LED's frame, mm.
	 * @param {number} strength - 0 to 1, how much light.
	 * @param {number} [reach=2.6] - Length of each ray, mm.
	 */
	draw( ctx, view, object, camera, time, phosphor, strength, reach = 2.6 ) {

		if ( strength <= 0.01 ) return;
		const P = palette(), y0 = LED.top - LED.layer + LED.die.thickness, before = ctx.globalAlpha;
		ctx.lineCap = 'round';
		for ( let k = 0; k < this.count; k ++ ) {

			const dx = this.dir[ 3 * k ], dy = this.dir[ 3 * k + 1 ], dz = this.dir[ 3 * k + 2 ], x0 = this.from[ 3 * k ], z0 = this.from[ 3 * k + 2 ];
			const d1 = Math.max( 0.02, ( phosphor - y0 ) / dy ), d2 = reach;
			place( view, object, camera, x0, y0, z0, _a );
			place( view, object, camera, x0 + dx * d1, y0 + dy * d1, z0 + dz * d1, _b );
			place( view, object, camera, x0 + dx * ( d1 + d2 ), y0 + dy * ( d1 + d2 ), z0 + dz * ( d1 + d2 ), _c );
			for ( let j = 0; j < 3; j ++ ) {

				const s = ( time * 0.45 + j / 3 + this.phase[ k ] ) % 1, along = s * ( d1 + d2 ), streak = 0.32;
				const fade = smoothstep( 0, 0.08, s ) * ( 1 - smoothstep( 0.75, 1, s ) );
				let x, y, tx, ty, color;
				if ( along < d1 ) {

					const u = along / d1, w = Math.max( 0, along - streak ) / d1;
					x = _a.x + ( _b.x - _a.x ) * u;
					y = _a.y + ( _b.y - _a.y ) * u;
					tx = _a.x + ( _b.x - _a.x ) * w;
					ty = _a.y + ( _b.y - _a.y ) * w;
					color = P.c3;

				} else {

					const u = ( along - d1 ) / d2, w = Math.max( 0, along - d1 - streak ) / d2;
					x = _b.x + ( _c.x - _b.x ) * u;
					y = _b.y + ( _c.y - _b.y ) * u;
					tx = _b.x + ( _c.x - _b.x ) * w;
					ty = _b.y + ( _c.y - _b.y ) * w;
					color = ( j + k ) % 5 < 3 ? P.c0 : P.c3; // about three in five are turned yellow by the phosphor

				}

				ctx.globalAlpha = before * strength * fade;
				line( ctx, tx, ty, x, y, color, 2.4 );

			}

		}

		ctx.globalAlpha = before;

	}

}

/**
 * Sixteen steps of a colour towards another, made once so that a figure can recolour a part every frame and create nothing.
 *
 * @param {string} from
 * @param {string} to
 * @return {Array<string>}
 */
const steps = ( from, to ) => Array.from( { length: 16 }, ( _, i ) => mix( from, to, i / 15 ) );

/**
 * The LED emitter on a stage, with what its light needs: the die and phosphor coloured by how brightly they glow, glows on
 * the overlay and the rays leaving the die.
 *
 * @param {Object} [view] - For `stage`.
 * @return {Object}
 */
function emitterStage( view ) {

	const P = palette(), s = stage( view ), led = ledEmitter();
	s.root.add( led.root );
	const dieTones = steps( '#5A6470', '#7FB2EC' ), layerTones = steps( '#E6C04A', '#FFE58A' );
	return {
		s, led, rays: new Rays(), blue: glowSprite( P.c3 ), warm: glowSprite( '#FFD54A' ),
		/** Shows how brightly the LED shines, 0 to 1. */
		shine( level ) {

			const i = Math.round( 15 * Math.min( 1, Math.max( 0, level ) ) );
			recolor( led.die, dieTones[ i ] );
			recolor( led.phosphor, layerTones[ i ] );

		}
	};

}

const ROW = { x: 0, y: 0, w: 0, h: 0 };

// --- figures --------------------------------------------------------------------------------------------

export const figures = [
	{
		id: 'led-emitter',
		title: 'The LED opened',
		text: 'The maker of the LED torch does not say which LED is inside it, so a documented white LED of the right kind, the Cree XLamp XP-G3, stands in for it here, drawn from its own maker’s drawing as a square 3.45 millimetres on a side under a clear dome 2.26 millimetres high, and taken apart it shows a tiny <span class="naz-c3">die</span> that gives out blue light when a current crosses it, beneath a layer of <span class="naz-c0">phosphor</span> that turns part of that blue into yellow so that the light leaving the dome looks white, while the voltage and the light follow the datasheet’s curves as the current is raised and the die’s size, which is not published, is assumed.',
		controls: [ 'slider', 'slider' ],
		build( container, openEl, ampsEl ) {

			const P = palette(), e = emitterStage( { euler: [ 0.45, - 0.55, 0 ] } ), { s, led } = e, DOME = 2.8, LAYER = 1.5;
			const middle = new Vector3( 0, LED.height / 2, 0 ), keep = keeper( led.root, middle );
			led.dome.position.y = DOME;
			led.phosphor.position.y = LAYER;
			const apart = keeper( led.root, new Vector3( 0, ( LED.height + DOME ) / 2, 0 ) );
			led.dome.position.y = led.phosphor.position.y = 0;
			const names = columns( [
				[ 'clear dome', led.dome, - 1.08, LED.top + 1.08, 0 ], [ 'phosphor', led.phosphor, 1.4, LED.top, 1.4, GOLD ],
				[ 'die, size assumed', led.die, 0.5, LED.top - LED.layer + LED.die.thickness, 0.5, P.c3 ], [ 'substrate', led.substrate, - 1.72, 0.3, 1.0 ],
				[ 'solder pads', led.pads, 1.55, 0.02, 1.6 ]
			] );
			const centre = new Vector3(), voltsText = reading( '{0} V', 2 ), ampsText = reading( '{0} mA', 0 ), lightText = reading( 'light {0} % of that at 350 mA', 0 );
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.72 : shape( 1.35 ),
				animated: true,
				control: s.control,
				label: 'A white LED taken apart, its dome and phosphor lifted off the die, with blue light leaving the die and turning partly yellow in the phosphor',
				params: { t: 0.7, amps: 0.7 },
				draw( f, ctx ) {

					const t = smoothstep( 0, 1, f.params.t ), amps = f.params.amps, percent = light( amps ), level = Math.min( 1, percent / 250 ), size = labelSize( 15 );
					led.dome.position.y = DOME * t;
					led.phosphor.position.y = LAYER * smoothstep( 0.15, 1, f.params.t );
					centre.set( 0, ( LED.height + DOME * t ) / 2, 0 );
					e.shine( level );
					s.frame( f, keep( f, 0, apart, t ) * 1.12, centre );
					f.renderScene( s.scene, s.camera );

					// the light: a blue glow on the die, a warm one on the phosphor, and the rays leaving
					const top = LED.top + led.phosphor.position.y;
					place( f, led.root, s.camera, 0, LED.top - LED.layer + LED.die.thickness, 0, _a );
					const mm = f.height / ( 2 * s.camera.top ); // px to a millimetre
					glow( ctx, e.blue, _a.x, _a.y, mm * ( 0.6 + 0.6 * level ), level * ( 0.4 + 0.6 * smoothstep( 0.1, 0.5, f.params.t ) ) );
					place( f, led.root, s.camera, 0, top, 0, _b );
					glow( ctx, e.warm, _b.x, _b.y, mm * ( 1 + 1.2 * level ), level * 0.8 );
					e.rays.draw( ctx, f, led.root, s.camera, f.time, top, Math.min( 1, 0.25 + level ) * smoothstep( 0.02, 0.1, amps ) );
					names( f, ctx, s.camera, smoothstep( 0.2, 0.6, f.params.t ) );

					// what it is, and the readings
					write( ctx, 'Cree XLamp XP-G3, a documented stand-in', f.width / 2, size * 1.1, P.text, size );
					write( ctx, 'the torch’s maker does not name its LED', f.width / 2, size * 2.4, P.muted, Math.round( size * 0.9 ) );
					const y = f.height - size * 1.2, wide = f.width >= 520;
					if ( wide ) {

						write( ctx, ampsText( amps * 1000 ), f.width * 0.2, y, P.c2, size );
						write( ctx, voltsText( ledVolts( amps ) ), f.width * 0.36, y, P.text, size );
						write( ctx, lightText( percent ), f.width * 0.66, y, GOLD, size );

					} else {

						write( ctx, ampsText( amps * 1000 ), f.width * 0.42, y - size * 1.4, P.c2, size );
						write( ctx, voltsText( ledVolts( amps ) ), f.width * 0.74, y - size * 1.4, P.text, size );
						write( ctx, lightText( percent ), f.width * 0.6, y, GOLD, size );

					}

				}
			} );
			fig.slider( openEl, 't', { label: 'How far the LED is taken apart', color: P.c3 } );
			fig.slider( ampsEl, 'amps', { label: 'Current through the LED', color: P.c2, map: ( v ) => 2 * v, unmap: ( a ) => a / 2, format: ( v ) => `${ Math.round( 2000 * v ) } milliamperes` } );
			return fig;

		}
	},
	{
		id: 'led-curve',
		title: 'Straight from the cells, or through a driver',
		text: 'An LED lets almost no current through until about 2.6 volts and then lets it climb steeply, as its datasheet’s <span class="naz-c2">curve</span> shows, so two cells wired straight to it, whose <span class="naz-c1">line</span> slides down and to the left as they run down, push about an ampere through it at first but only a third of that two hours later and the light collapses, whereas a <span class="naz-c3">driver</span>, taken here as an ideal regulator that holds the LED’s current and draws just the power the LED needs from the cells whatever their voltage, keeps the light flat until the cells can no longer give that power and then lets go all at once, all of it worked out on the circuit model with the LED as a diode fitted to the datasheet within a hundredth of a volt and the cells as in the chapter on running down, while the current the torch’s own driver holds is not published, so the slider sets it and a little over half an ampere matches the maker’s sixteen hours.',
		controls: [ 'segmented', 'slider', 'slider' ],
		build( container, modeEl, hoursEl, setEl ) {

			const P = palette(), straight = run(), through = run();
			direct( straight );
			const VLOW = 1.6, VHIGH = 3.3, IHIGH = 1.6, LHIGH = 300;
			const ivFrame = {
				across: ticks( [ 1.6, 2, 2.4, 2.8, 3.2 ], VLOW, VHIGH, ( v ) => v.toFixed( 1 ) ), up: ticks( [ 0, 0.4, 0.8, 1.2, 1.6 ], 0, IHIGH, ( v ) => v.toFixed( 1 ) ),
				xName: 'volts', yName: 'current, amperes'
			};
			const lightFrame = { across: ticks( [ 0, 5, 10, 15, 20, 25, 30 ], 0, HOURS ), up: ticks( [ 0, 100, 200, 300 ], 0, LHIGH ), xName: 'hours on', yName: 'light, % of that at 350 mA' };
			// the LED's curve, sampled once
			const CURVE = 160, curveV = new Float32Array( CURVE ), curveI = new Float32Array( CURVE );
			for ( let i = 0; i < CURVE; i ++ ) {

				curveI[ i ] = 0.002 * Math.pow( IHIGH / 0.002, i / ( CURVE - 1 ) );
				curveV[ i ] = ledVolts( curveI[ i ] );

			}

			const iv = { x: 0, y: 0, w: 0, h: 0 }, lt = { x: 0, y: 0, w: 0, h: 0 }, left = new Float32Array( 8 ), right = new Float32Array( 8 );
			const hoursText = reading( '{0} h on', 1 ), cellsText = reading( 'cells {0} V', 2 ), drawText = reading( 'cells give {0} A', 2 ), ledText = reading( 'LED {0} mA', 0 ), lightText = reading( 'light {0} %', 0 );
			const endText = reading( 'driver lets go at {0} h', 1 ), holdText = reading( 'holds {0} mA', 0 );
			const phase = [ 0, 0 ];
			let blend = 0, wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.58 : 1.45,
				animated: true,
				label: 'Two cells lighting an LED straight or through a driver, with the LED’s current against voltage and its light over the hours the torch is on',
				params: { mode: 0, hours: 0.5, set: 0.7 },
				setup( f ) {

					driven( f.params.set, through );

				},
				onParam( f, key ) {

					if ( key === 'set' ) driven( f.params.set, through );

				},
				resize( f ) {

					wide = f.width >= 600;

				},
				update( f, dt ) {

					blend += ( f.params.mode - blend ) * Math.min( 1, dt * 6 );
					const t = f.params.hours, flowL = at( f.params.mode ? through.cells : straight.cells, t ), flowR = at( f.params.mode ? through.led : straight.led, t );
					phase[ 0 ] += dt * 60 * Math.sqrt( flowL );
					phase[ 1 ] += dt * 60 * Math.sqrt( flowR );

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), small = Math.round( fs * 0.87 ), t = f.params.hours, mode = f.params.mode, set = f.params.set;
					const r = mode ? through : straight, V = at( r.volts, t ), Iin = at( r.cells, t ), I = at( r.led, t ), E = at( r.emf, t ), R = at( r.ohms, t );
					const percent = light( I ), lit = Math.min( 1, percent / 200 );

					// --- the circuit: the two cells on the left, the driver in the middle, the LED on the right
					const sh = wide ? H * 0.27 : H * 0.2, x0 = W * ( wide ? 0.3 : 0.3 ), x1 = W * ( wide ? 0.7 : 0.78 ), y0 = sh * 0.24, y1 = sh * 0.86, xm = ( x0 + x1 ) / 2, ym = ( y0 + y1 ) / 2, u = Math.min( sh * 0.1, 12 );
					left[ 0 ] = xm; left[ 1 ] = y1; left[ 2 ] = x0; left[ 3 ] = y1; left[ 4 ] = x0; left[ 5 ] = y0; left[ 6 ] = xm; left[ 7 ] = y0;
					right[ 0 ] = xm; right[ 1 ] = y0; right[ 2 ] = x1; right[ 3 ] = y0; right[ 4 ] = x1; right[ 5 ] = y1; right[ 6 ] = xm; right[ 7 ] = y1;
					circuit.wire( ctx, left, P.ink, 2 );
					circuit.wire( ctx, right, P.ink, 2 );
					// the cells, positive end up
					for ( let c = 0; c < 2; c ++ ) {

						const cy = y0 + ( y1 - y0 ) * ( c ? 0.7 : 0.32 );
						ctx.fillStyle = P.paper;
						ctx.fillRect( x0 - u * 1.4, cy - u * 0.6, u * 2.8, u * 1.2 );
						line( ctx, x0 - u * 1.2, cy - u * 0.35, x0 + u * 1.2, cy - u * 0.35, P.c1, 2.5 );
						line( ctx, x0 - u * 0.65, cy + u * 0.35, x0 + u * 0.65, cy + u * 0.35, P.c1, 5 );

					}

					write( ctx, 'two cells', x0 - u * 2, ym, P.c1, small, 'right' );
					// the LED, pointing down the way the current goes, glowing by its light
					ctx.fillStyle = P.paper;
					ctx.fillRect( x1 - u * 1.3, ym - u * 1.1, u * 2.6, u * 2.2 );
					const before = ctx.globalAlpha;
					for ( let i = 6; i >= 1; i -- ) {

						ctx.globalAlpha = before * lit * 0.09;
						circle( ctx, x1, ym, u * ( 1 + i * 0.45 ), P.c0 );

					}

					ctx.globalAlpha = before;
					ctx.beginPath();
					ctx.moveTo( x1 - u, ym - u * 0.8 );
					ctx.lineTo( x1 + u, ym - u * 0.8 );
					ctx.lineTo( x1, ym + u * 0.8 );
					ctx.closePath();
					ctx.fillStyle = faded( P.c2, 0.25 + 0.6 * lit );
					ctx.fill();
					ctx.strokeStyle = P.c2;
					ctx.lineWidth = 2;
					ctx.stroke();
					line( ctx, x1 - u, ym + u * 0.8, x1 + u, ym + u * 0.8, P.c2, 2.5 );
					for ( let c = 0; c < 2; c ++ ) line( ctx, x1 + u * 1.2, ym + u * ( c ? 0.45 : - 0.2 ), x1 + u * 2, ym + u * ( c ? - 0.15 : - 0.8 ), GOLD, 1.5 );
					write( ctx, 'LED', x1 + u * 2.4, ym + u * 0.6, P.c2, small, 'left' );
					// charge moving round each half, at the speed of its current
					circuit.charge( ctx, left, phase[ 0 ], P.c1, { gap: 20, radius: 2.4, alpha: 0.85 * smoothstep( 0, 0.02, Iin ) } );
					circuit.charge( ctx, right, phase[ 1 ], P.c2, { gap: 20, radius: 2.4, alpha: 0.85 * smoothstep( 0, 0.02, I ) } );
					// the driver, standing across the circuit when it is in
					if ( blend > 0.01 ) {

						const bw = u * 5.4, bh = y1 - y0 + u * 1.2;
						ctx.globalAlpha = before * blend;
						ctx.beginPath();
						ctx.roundRect( xm - bw / 2, ym - bh / 2, bw, bh, u * 0.6 );
						ctx.fillStyle = P.paper;
						ctx.fill();
						ctx.fillStyle = faded( P.c3, 0.12 );
						ctx.fill();
						ctx.strokeStyle = P.c3;
						ctx.lineWidth = 2;
						ctx.stroke();
						ctx.globalAlpha = before;
						write( ctx, 'driver', xm, ym - small * 0.6, P.c3, small, 'center', blend );
						write( ctx, holdText( set * 1000 ), xm, ym + small * 0.7, P.c3, Math.round( small * 0.9 ), 'center', blend );

					}

					// --- current against voltage
					iv.x = wide ? W * 0.07 : W * 0.13;
					iv.y = sh + fs * 2.2;
					iv.w = wide ? W * 0.38 : W * 0.8;
					iv.h = wide ? H * 0.45 : H * 0.24;
					lt.x = wide ? W * 0.57 : iv.x;
					lt.y = wide ? iv.y : iv.y + iv.h + fs * 5;
					lt.w = iv.w;
					lt.h = iv.h;
					axes( ctx, iv, ivFrame, small );
					const X = ( v ) => iv.x + iv.w * ( v - VLOW ) / ( VHIGH - VLOW ), Y = ( a ) => iv.y + iv.h * ( 1 - a / IHIGH );
					ctx.save();
					ctx.beginPath();
					ctx.rect( iv.x, iv.y - 2, iv.w + 2, iv.h + 2 );
					ctx.clip();
					// the LED's curve, and the datasheet's points it was fitted to
					ctx.beginPath();
					for ( let i = 0; i < CURVE; i ++ ) i === 0 ? ctx.moveTo( X( curveV[ i ] ), Y( curveI[ i ] ) ) : ctx.lineTo( X( curveV[ i ] ), Y( curveI[ i ] ) );
					ctx.strokeStyle = P.c2;
					ctx.lineWidth = 2.5;
					ctx.stroke();
					for ( let i = 0; i < IV.amps.length; i ++ ) circle( ctx, X( IV.volts[ i ] ), Y( IV.amps[ i ] ), 3.2, P.paper, P.ink, 1.3 );
					// the cells: their voltage falls by their resistance times the current they give
					line( ctx, X( E ), Y( 0 ), X( E - R * IHIGH ), Y( IHIGH ), P.c1, 2.5 );
					// the driver's input: the same power at any voltage
					const power = ledVolts( set ) * set;
					if ( blend > 0.01 ) {

						ctx.globalAlpha = before * blend;
						ctx.beginPath();
						for ( let i = 0; i <= 40; i ++ ) {

							const v = VLOW + ( VHIGH - VLOW ) * i / 40;
							i === 0 ? ctx.moveTo( X( v ), Y( power / v ) ) : ctx.lineTo( X( v ), Y( power / v ) );

						}

						ctx.setLineDash( DASH );
						ctx.strokeStyle = P.c3;
						ctx.lineWidth = 1.8;
						ctx.stroke();
						ctx.setLineDash( SOLID );
						ctx.globalAlpha = before;

					}

					ctx.restore();
					write( ctx, 'datasheet', X( 3.01 ) + 8, Y( 1.22 ), P.c2, small, 'left' );
					write( ctx, 'cells', Math.min( iv.x + iv.w - 4, X( E ) + 6 ), Y( 0.1 ), P.c1, small, X( E ) + 40 > iv.x + iv.w ? 'right' : 'left' );
					write( ctx, 'same power', X( 3.28 ), Y( power / 3.28 ) + small * 1.1, P.c3, small, 'right', blend );
					if ( mode === 0 || r.end > t ) circle( ctx, X( at( r.ledVolts, t ) ), Y( I ), 6, P.c2, P.paper, 2 );
					if ( mode === 1 && r.end > t ) circle( ctx, X( V ), Y( Iin ), 6, P.c1, P.paper, 2 );
					else if ( mode === 1 ) write( ctx, 'the cells cannot give the power', iv.x + iv.w * 0.04, Y( IHIGH * 0.94 ), P.c3, small, 'left' );

					// --- the light over the hours, both ways, the chosen one drawn strongly
					axes( ctx, lt, lightFrame, small );
					const LX = ( h ) => lt.x + lt.w * h / HOURS, LY = ( p ) => lt.y + lt.h * ( 1 - Math.min( LHIGH, p ) / LHIGH );
					for ( let which = 0; which < 2; which ++ ) {

						const run = which ? through : straight, chosen = which === mode;
						ctx.beginPath();
						for ( let k = 0; k < SAMPLES; k ++ ) k === 0 ? ctx.moveTo( LX( k * DT ), LY( light( run.led[ k ] ) ) ) : ctx.lineTo( LX( k * DT ), LY( light( run.led[ k ] ) ) );
						ctx.strokeStyle = chosen ? GOLD : faded( P.ink, 0.25 );
						ctx.lineWidth = chosen ? 2.8 : 1.6;
						ctx.stroke();

					}

					const tag = small;
					write( ctx, 'straight', LX( 3 ), LY( light( at( straight.led, 3 ) ) ) - tag * 0.9, mode ? P.muted : GOLD, tag, 'left' );
					const flat = light( set ), late = Math.min( through.end, HOURS );
					write( ctx, 'driver', LX( Math.min( 2, late * 0.3 ) ), LY( flat ) - tag * 0.9, mode ? GOLD : P.muted, tag, 'left' );
					const mx = LX( MAKER_HIGH );
					line( ctx, mx, lt.y, mx, lt.y + lt.h, faded( P.c5, 0.7 ), 1.5, DASH );
					write( ctx, 'maker, 16 h', mx + 5, lt.y + tag * 0.6, P.c5, tag, 'left' );
					if ( mode === 1 && through.end < HOURS ) {

						const ex = LX( through.end );
						circle( ctx, ex, LY( flat ), 4, P.c3 );
						write( ctx, endText( through.end ), ex + ( ex > lt.x + lt.w * 0.6 ? - 6 : 6 ), LY( flat ) + tag * 1.1, P.c3, tag, ex > lt.x + lt.w * 0.6 ? 'right' : 'left' );

					}

					const cx = LX( t );
					line( ctx, cx, lt.y, cx, lt.y + lt.h, faded( P.ink, 0.35 ), 1 );
					circle( ctx, cx, LY( percent ), 5, P.c0, P.paper, 2 );

					// --- the readings
					const row = wide ? H - fs * 1.1 : H - fs * 2.6;
					if ( wide ) {

						write( ctx, hoursText( t ), W * 0.16, row, P.text, fs );
						write( ctx, cellsText( V ), W * 0.32, row, P.c1, fs );
						write( ctx, drawText( Iin ), W * 0.5, row, P.c1, fs );
						write( ctx, ledText( I * 1000 ), W * 0.68, row, P.c2, fs );
						write( ctx, lightText( percent ), W * 0.85, row, GOLD, fs );

					} else {

						write( ctx, hoursText( t ), W * 0.27, row, P.text, fs );
						write( ctx, cellsText( V ), W * 0.53, row, P.c1, fs );
						write( ctx, drawText( Iin ), W * 0.82, row, P.c1, fs );
						write( ctx, ledText( I * 1000 ), W * 0.4, row + fs * 1.5, P.c2, fs );
						write( ctx, lightText( percent ), W * 0.72, row + fs * 1.5, GOLD, fs );

					}

				}
			} );
			fig.segmented( modeEl, 'mode', [ 'Straight from the cells', 'Through a driver' ], { label: 'How the LED is fed' } );
			fig.slider( hoursEl, 'hours', { label: 'Hours the torch has been on', color: P.c1, map: ( v ) => v * HOURS, unmap: ( h ) => h / HOURS, format: ( v ) => `${ ( v * HOURS ).toFixed( 1 ) } hours` } );
			fig.slider( setEl, 'set', { label: 'Current the driver holds, not published', color: P.c3, map: ( v ) => 0.35 + 0.65 * v, unmap: ( a ) => ( a - 0.35 ) / 0.65, format: ( v ) => `${ Math.round( 350 + 650 * v ) } milliamperes` } );
			return fig;

		}
	},
	{
		id: 'led-flux',
		title: 'Light against current',
		text: 'More current gives more <span class="naz-c0">light</span>, but less than in proportion, since the datasheet shows that twice the current, 700 milliamperes, gives only 1.85 times the light of 350, while the <span class="naz-c2">voltage</span> across the LED rises as well, so the <span class="naz-c4">light for every watt</span> put in falls steadily as the current grows, and the lumens read off here are the range of the maker’s brightness grades at 350 milliamperes scaled by the curve, all at a junction temperature of 85 degrees, with the light below the lowest current on the datasheet assumed to fall in proportion to the current.',
		controls: [ 'slider' ],
		build( container, ampsEl ) {

			const P = palette(), e = emitterStage( { euler: [ 0.62, - 0.5, 0 ], drag: false } ), { s, led } = e, centre = new Vector3( 0, 1.05, 0 ), pane = { width: 0, height: 0, left: 0, top: 0 };
			const AHIGH = 2, top = { x: 0, y: 0, w: 0, h: 0 }, low = { x: 0, y: 0, w: 0, h: 0 }, ref = 100 / ( ledVolts( 0.35 ) * 0.35 );
			const across = ticks( [ 0, 0.5, 1, 1.5, 2 ], 0, AHIGH, ( a ) => String( Math.round( a * 1000 ) ) );
			const fluxFrame = { across, up: ticks( [ 0, 100, 200, 300, 400 ], 0, 450 ), xName: '', yName: 'light, % of that at 350 mA' };
			const perFrame = { across, up: ticks( [ 0, 50, 100 ], 0, 125 ), xName: 'current, milliamperes', yName: 'light for each watt, % of that at 350 mA' };
			const CURVE = 120, flux = new Float32Array( CURVE ), perWatt = new Float32Array( CURVE );
			for ( let i = 0; i < CURVE; i ++ ) {

				const a = 0.02 + ( AHIGH - 0.02 ) * i / ( CURVE - 1 );
				flux[ i ] = light( a );
				perWatt[ i ] = light( a ) / ( ledVolts( a ) * a ) / ref * 100;

			}

			const names = [ 'current', 'voltage', 'power', 'light', 'light per watt', 'lumens' ];
			const values = [ reading( '{0} mA', 0 ), reading( '{0} V', 2 ), reading( '{0} W', 2 ), reading( '{0} %', 0 ), reading( '{0} %', 0 ), reading( '{0} to {1}', 0, 0 ) ];
			const colours = [ P.text, P.c2, P.text, GOLD, P.c4, GOLD ];
			let wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.68 : 1.6,
				animated: true,
				label: 'The LED glowing more brightly as its current is raised, beside its light against current and its light for each watt',
				params: { amps: 0.7 },
				resize( f ) {

					wide = f.width >= 600;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), small = Math.round( fs * 0.87 ), amps = f.params.amps;
					const V = ledVolts( amps ), percent = light( amps ), per = amps > 0.005 ? percent / ( V * amps ) / ref * 100 : 0, level = Math.min( 1, percent / 300 );

					// the LED, glowing
					pane.left = 0;
					pane.top = 0;
					pane.width = wide ? W * 0.36 : W;
					pane.height = wide ? H * 0.72 : H * 0.3;
					e.shine( level );
					s.frame( pane, Math.max( wide ? 2.3 : 2.75, 2.6 * pane.height / pane.width ), centre );
					f.renderScene( s.scene, s.camera, pane.left, pane.top, pane.width, pane.height );
					const mm = pane.height / ( 2 * s.camera.top );
					place( pane, led.root, s.camera, 0, LED.top, 0, _b );
					glow( ctx, e.warm, _b.x, _b.y, mm * ( 0.8 + 2.2 * level ), level );
					e.rays.draw( ctx, pane, led.root, s.camera, f.time, LED.top, Math.min( 1, 0.2 + level ) * smoothstep( 0.02, 0.1, amps ), 1.6 + 0.8 * level );

					// light, and light for each watt, against current
					top.x = wide ? W * 0.46 : W * 0.15;
					top.w = W * 0.95 - top.x;
					top.y = wide ? fs * 2 : pane.height + fs * 2;
					top.h = wide ? H * 0.38 : H * 0.2;
					low.x = top.x;
					low.w = top.w;
					low.y = top.y + top.h + fs * 3.2;
					low.h = wide ? H * 0.22 : H * 0.12;
					axes( ctx, top, fluxFrame, small );
					axes( ctx, low, perFrame, small );
					for ( let c = 0; c < 2; c ++ ) {

						const b = c ? low : top, values = c ? perWatt : flux, high = c ? 125 : 450, color = c ? P.c4 : GOLD;
						ctx.beginPath();
						for ( let i = 0; i < CURVE; i ++ ) {

							const x = b.x + b.w * ( 0.02 + ( AHIGH - 0.02 ) * i / ( CURVE - 1 ) ) / AHIGH, y = b.y + b.h * ( 1 - values[ i ] / high );
							i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

						}

						ctx.strokeStyle = color;
						ctx.lineWidth = 2.5;
						ctx.stroke();

					}

					for ( let i = 1; i < FLUX.amps.length; i ++ ) circle( ctx, top.x + top.w * FLUX.amps[ i ] / AHIGH, top.y + top.h * ( 1 - FLUX.percent[ i ] / 450 ), 3.2, P.paper, P.ink, 1.3 );
					const x = top.x + top.w * amps / AHIGH;
					line( ctx, x, top.y, x, low.y + low.h, faded( P.ink, 0.3 ), 1 );
					circle( ctx, x, top.y + top.h * ( 1 - percent / 450 ), 5.5, P.c0, P.paper, 2 );
					circle( ctx, x, low.y + low.h * ( 1 - Math.min( 125, per ) / 125 ), 5.5, P.c4, P.paper, 2 );
					// in proportion, for comparison
					line( ctx, top.x, top.y + top.h, top.x + top.w * ( 450 / 100 * 0.35 ) / AHIGH, top.y, faded( P.ink, 0.35 ), 1.2, DASH );
					write( ctx, 'in proportion', top.x + top.w * 1.05 / AHIGH, top.y + small * 0.5, P.muted, small, 'left' );

					// the readings
					const rows = wide ? 2 : 2, cols = 3, cw = wide ? pane.width / cols : W / cols, rx = 0, ry = wide ? pane.height + fs * 0.4 : low.y + low.h + fs * 3.4;
					ROW.x = percent * LUMENS[ 0 ] / 100;
					ROW.y = percent * LUMENS[ 1 ] / 100;
					for ( let i = 0; i < rows * cols; i ++ ) {

						const cx = rx + cw * ( i % cols + 0.5 ), cy = ry + Math.floor( i / cols ) * fs * 2.7;
						const v = i === 0 ? amps * 1000 : i === 1 ? V : i === 2 ? V * amps : i === 3 ? percent : i === 4 ? per : ROW.x;
						write( ctx, names[ i ], cx, cy, P.muted, small );
						write( ctx, i === 5 ? values[ i ]( ROW.x, ROW.y ) : values[ i ]( v ), cx, cy + fs * 1.15, colours[ i ], fs );

					}

				}
			} );
			fig.slider( ampsEl, 'amps', { label: 'Current through the LED', color: P.c2, map: ( v ) => AHIGH * v, unmap: ( a ) => a / AHIGH, format: ( v ) => `${ Math.round( AHIGH * 1000 * v ) } milliamperes` } );
			return fig;

		}
	},
	{
		id: 'led-both',
		title: 'The two torches side by side',
		text: 'Side by side the two torches share one body and the same two cells, but the <span class="naz-c3">LED</span> torch gives 213 lumens against the <span class="naz-c1">incandescent</span> torch’s 27 and lasts 16 hours on its brighter setting against 8 hours and 30 minutes, and since the light a beam puts on a surface falls as the square of the distance, their peak intensities of 53,796 and 10,627 candelas carry the beams out to 464 and 206 metres before they fade to the quarter of a lux at which a beam’s reach is measured, all of these the maker’s published figures, with the emitter inside the LED torch drawn as the documented stand-in.',
		controls: [ 'slider' ],
		build( container, distanceEl ) {

			const P = palette(), s = stage( { euler: [ 0.32, - 0.42, 0 ], drag: false } ), pane = { width: 0, height: 0, left: 0, top: 0 }, GAP = 48;
			const old = new TorchModel( { beam: 150 } ), led = new TorchModel( { beam: 150, colors: { beam: '#8DB7EA', lit: '#EEF5FF' } } );
			const emitter = ledEmitter(), half = TORCH.length / 2;
			emitter.root.rotation.z = Math.PI / 2; // its light, along +Y, turned to the face of the torch
			emitter.root.position.x = TORCH.filament - half + LED.top;
			led.root.add( emitter.root );
			led.show( { lamp: false, spare: false } );
			old.root.position.y = GAP;
			led.root.position.y = - GAP;
			s.root.add( old.root, led.root );
			for ( const [ torch, level ] of [[ old, 0.6 ], [ led, 1 ]] ) torch.press( 1 ).focus( 0 ).light( level ).explode( 0 );
			const centre = new Vector3( - 60, 0, 0 ), plot = { x: 0, y: 0, w: 0, h: 0 }, bars = { x: 0, y: 0, w: 0, h: 0 };
			const DLOW = 1, DHIGH = 1000, LXLOW = 0.01, LXHIGH = 1e5, REACH = 0.25;
			const TORCHES = [
				{ name: 'incandescent', cd: 10627, lm: 27, hours: 8.5, color: P.c1, reach: Math.sqrt( 10627 / REACH ) },
				{ name: 'LED', cd: 53796, lm: 213, hours: MAKER_HIGH, color: P.c3, reach: Math.sqrt( 53796 / REACH ) }
			];
			const frame = {
				across: ticks( [ 1, 10, 100, 1000 ], DLOW, DHIGH, String, true ),
				up: ticks( [ 0.01, 1, 100, 1e4 ], LXLOW, LXHIGH, ( v ) => v >= 1e4 ? '10 000' : String( v ), true ),
				xName: 'distance, metres', yName: 'light falling on a surface, lux'
			};
			/** A reading of lux with fewer decimals the larger it is, after a name. */
			const luxReading = ( name ) => {

				const r = [ 0, 1, 2, 3 ].map( ( k ) => reading( `${ name } {0} lx`, k ) );
				return ( v ) => r[ v >= 100 ? 0 : v >= 10 ? 1 : v >= 0.1 ? 2 : 3 ]( v );

			};

			const oldLux = luxReading( 'incandescent' ), ledLux = luxReading( 'LED' ), atText = reading( 'at {0} m', 0 ), reachText = [ reading( '{0} m', 0 ), reading( '{0} m', 0 ) ];
			const DX = ( d ) => plot.x + plot.w * Math.log( d / DLOW ) / Math.log( DHIGH / DLOW ), LY = ( l ) => plot.y + plot.h * ( 1 - Math.log( Math.max( LXLOW, Math.min( LXHIGH, l ) ) / LXLOW ) / Math.log( LXHIGH / LXLOW ) );
			let wide = true;
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.6 : 1.3,
				label: 'The incandescent torch and the LED torch side by side and lit, with the light each puts on a surface against distance and their published brightness and run times',
				params: { distance: 206 },
				resize( f ) {

					wide = f.width >= 600;

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), small = Math.round( fs * 0.87 ), d = f.params.distance;

					// the two torches, lit
					pane.width = W;
					pane.height = H * ( wide ? 0.44 : 0.3 );
					s.frame( pane, Math.max( 95, 205 * pane.height / pane.width ), centre );
					old.update();
					led.update();
					f.renderScene( s.scene, s.camera, 0, 0, pane.width, pane.height );
					for ( let i = 0; i < 2; i ++ ) {

						const T = TORCHES[ i ];
						place( pane, i ? led.root : old.root, s.camera, 60, TORCH.head + ( wide ? 6 : 18 ), 0, _a );
						write( ctx, i ? 'LED, 213 lm' : 'incandescent, 27 lm', Math.min( W - 4, _a.x ), _a.y - fs * 0.6, T.color, fs, _a.x > W - 90 ? 'right' : 'center' );

					}

					// light on a surface against distance, on scales of ten
					plot.x = wide ? W * 0.09 : W * 0.15;
					plot.y = pane.height + fs * 2.4;
					plot.w = wide ? W * 0.52 : W * 0.8;
					plot.h = wide ? H * 0.38 : H * 0.33;
					axes( ctx, plot, frame, small );
					const ty = LY( REACH );
					line( ctx, plot.x, ty, plot.x + plot.w, ty, faded( P.ink, 0.5 ), 1, DASH );
					write( ctx, 'quarter of a lux', plot.x + 6, ty + small * 0.9, P.muted, small, 'left' );
					for ( let i = 0; i < 2; i ++ ) {

						const T = TORCHES[ i ];
						line( ctx, DX( DLOW ), LY( T.cd ), DX( DHIGH ), LY( T.cd / ( DHIGH * DHIGH ) ), T.color, 2.5 );
						const rx = DX( T.reach );
						line( ctx, rx, ty, rx, plot.y + plot.h, faded( T.color, 0.6 ), 1.2, DASH );
						circle( ctx, rx, ty, 4, T.color );
						write( ctx, reachText[ i ]( T.reach ), rx + ( i ? 6 : - 6 ), ty + ( i ? - small : small ), T.color, small, i ? 'left' : 'right' ); // clear of each line

					}

					const x = DX( d );
					line( ctx, x, plot.y, x, plot.y + plot.h, faded( P.ink, 0.35 ), 1 );
					write( ctx, atText( d ), plot.x + plot.w - 4, plot.y + small * 0.9, P.text, small, 'right' );
					for ( let i = 0; i < 2; i ++ ) {

						const T = TORCHES[ i ], E = T.cd / ( d * d ), y = LY( E );
						circle( ctx, x, y, 5, T.color, P.paper, 2 );
						write( ctx, ( i ? ledLux : oldLux )( E ), plot.x + plot.w - 4, plot.y + small * ( i ? 2.1 : 3.3 ), T.color, small, 'right' );

					}

					// the published brightness and run times as bars
					bars.x = wide ? W * 0.7 : W * 0.06;
					bars.w = wide ? W * 0.27 : W * 0.88;
					bars.y = wide ? plot.y : plot.y + plot.h + fs * 3.6;
					bars.h = wide ? plot.h : H - bars.y - fs * 0.6;
					const groups = [[ 'light, lumens', 'lm', 213 ], [ 'run time, hours', 'hours', 16 ]], gh = bars.h / 2;
					for ( let g = 0; g < 2; g ++ ) {

						const [ title, , most ] = groups[ g ], gy = bars.y + g * gh;
						write( ctx, title, bars.x, gy + small * 0.4, P.muted, small, 'left' );
						for ( let i = 0; i < 2; i ++ ) {

							const T = TORCHES[ i ], value = g ? T.hours : T.lm, by = gy + small * 1.4 + i * gh * 0.34, bh = Math.min( gh * 0.24, fs * 1.2 ), bw = ( bars.w * 0.62 ) * value / most;
							ctx.fillStyle = faded( T.color, 0.35 );
							ctx.fillRect( bars.x, by, bw, bh );
							ctx.strokeStyle = T.color;
							ctx.lineWidth = 1.2;
							ctx.strokeRect( bars.x, by, bw, bh );
							const text = g ? ( i ? '16 h' : '8 h 30 min' ) : ( i ? '213' : '27' );
							write( ctx, text, bars.x + bw + 6, by + bh / 2, T.color, small, 'left' );

						}

					}

					write( ctx, 'and 127 h on its low setting', bars.x, bars.y + gh + small * 1.4 + gh * 0.34 + Math.min( gh * 0.24, fs * 1.2 ) + small * 1.1, P.c3, small, 'left' );

				}
			} );
			fig.slider( distanceEl, 'distance', { label: 'Distance from the torches', color: P.c3, map: ( v ) => DLOW * Math.pow( DHIGH / DLOW, v ), unmap: ( m ) => Math.log( m / DLOW ) / Math.log( DHIGH / DLOW ), format: ( v ) => `${ Math.round( DLOW * Math.pow( DHIGH / DLOW, v ) ) } metres` } );
			return fig;

		}
	}
];
