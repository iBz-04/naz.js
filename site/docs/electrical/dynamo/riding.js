// Lighting the way: the lamp joined to the hub and the circuit that stands for the hub, why the current levels off as the
// coil's reactance grows with speed, where the rider's power goes with the light on and off, and how much more a load
// matched to the hub, or the maker's charging electronics, can take out of it.
import { Vector3 } from 'naz.js';
import { Figure, circle, circuit, faded, forceArrow, labelSize, line, palette, place, reading, smoothstep, tone, vectorArrow, write } from 'naz.js/explain';
import { Circuit, WHEEL } from 'naz.js/explain/sim';
import { stage, callout, STEEL } from '../../common.js';
import { keeper } from '../../computers/microcontrollers/shared.js';
import { ALIGNED, DRAG, DynamoModel, GENERATOR, KLASSIK as LAB, LEGAL, OUTPUT, SON28, bearingLoss, idleLoss, linkage } from './model.js';

const TAU = Math.PI * 2, KMH = 1 / 3.6;

// --- the hub as a circuit ---------------------------------------------------------------------------------

// the equivalent circuit's values, shared with the other chapters: the pole count is reported, k, L and R are derived from
// the laboratory test of the older SON 28 klassik, and the wheel is the 702 mm test wheel, assumed for the maker's curves too
const SON = { pairs: GENERATOR.pairs, wheel: GENERATOR.circumference, k: GENERATOR.k, L: GENERATOR.inductance, R: GENERATOR.resistance, lamp: LAB.load };

/** Angular frequency of the voltage at a riding speed, rad / s. */
const omega = ( kmh ) => TAU * SON.pairs * kmh * KMH / SON.wheel;
/** Frequency of the voltage, Hz. */
const hertz = ( kmh ) => SON.pairs * kmh * KMH / SON.wheel;
/** Open-circuit EMF, V rms. */
const emf = ( kmh ) => SON.k * omega( kmh );
/** The coil's reactance, Ω. */
const reactance = ( kmh ) => omega( kmh ) * SON.L;
/** Current into a resistor load in the steady state, A rms. */
const amps = ( kmh, load ) => emf( kmh ) / Math.hypot( SON.R + load, reactance( kmh ) );
/** The current the hub tends to at high speed whatever the load, A. */
const LIMIT = SON.k / SON.L;

// the maker's curves for the current hub: mechanical power in with the lights on and off, and electrical power out with
// its LED headlamp and with the best charging electronics, whose readable part runs from 5 to 36 km/h
const IN_V = DRAG.speeds, LIGHTS_ON = DRAG.on, LIGHTS_OFF = DRAG.off;
const OUT_V = OUTPUT.speeds.slice( 1, 21 ), CHARGER = OUTPUT.charger.slice( 1, 21 );
const HEADLAMP_V = OUTPUT.speeds.slice( 1 ), HEADLAMP = OUTPUT.lamp.slice( 1 );
// the laboratory's lamp voltages for the klassik across 12.1 Ω, and across 24 Ω at 30 km/h, and the legal test with 12 Ω
const KLASSIK = LAB.speeds.map( ( v, i ) => [ v, LAB.volts[ i ] ] ), KLASSIK_24 = [ 30, 12.2 ];
const LEGAL_LOW = LEGAL.least, LEGAL_HIGH = LEGAL.most;

/**
 * A value from a table by straight lines between its points, held at the ends.
 *
 * @param {Array<number>} xs - Rising.
 * @param {Array<number>} ys
 * @param {number} x
 * @return {number}
 */
function lookup( xs, ys, x ) {

	if ( x <= xs[ 0 ] ) return ys[ 0 ];
	for ( let i = 1; i < xs.length; i ++ ) if ( x <= xs[ i ] ) return ys[ i - 1 ] + ( ys[ i ] - ys[ i - 1 ] ) * ( x - xs[ i - 1 ] ) / ( xs[ i ] - xs[ i - 1 ] );
	return ys[ ys.length - 1 ];

}

/** Iron loss and bearing friction together, the maker's lights-off curve, W. */
const idle = idleLoss;
/** Bearing and seal friction alone, from the maker's hub without a generator, W. */
const bearings = bearingLoss;
/** The hub's flanges as the wheel drawing needs them, mm. */
const FLANGE = { pitch: SON28.flanges.pitch / 2, radius: SON28.flanges.diameter / 2 };

/**
 * The equivalent circuit run step by step in `Circuit`: an EMF source whose size and frequency follow the speed, the coil's
 * inductance and resistance, and a resistor for the lamp, with meters that average over whole cycles of the voltage.
 */
class HubCircuit {

	constructor() {

		const c = this.circuit = new Circuit( { nodes: 5, elements: 5 } ), a = c.node(), b = c.node(), d = c.node(), e = c.node();
		this.terminal = d;
		this.emf = 0; // V, the source's value at this instant
		this.phase = 0;
		this.turned = 0; // the phase unwrapped over one turn of the wheel, so the shell's turn can follow it
		this.omega = 0;
		this.amplitude = 0;
		this.speed = 0;
		this.ohms = SON.lamp;
		this.source = c.voltageSource( a, 0, () => this.emf );
		this.coil = c.inductor( a, b, SON.L );
		this.winding = c.resistor( b, d, SON.R );
		this.load = c.resistor( d, e, SON.lamp );
		// opened when the lamp is taken away; open, it stands for a meter of 10 kΩ, which keeps the inductor's step from ringing
		this.switch = c.switch( e, 0, true, { off: 1e4 } );
		this._sum = new Float64Array( 4 ); // ∫ i², ∫ u², ∫ e², time
		/** Read over the last half cycle: current A rms, voltage across the terminals V rms, EMF V rms, lamp power W and copper loss W. */
		this.current = this.lamp = this.open = this.power = this.copper = 0;
		/** Half cycles read since the speed or the load last changed. */
		this.cycles = 0;

	}

	/** @param {number} kmh */
	setSpeed( kmh ) {

		this.speed = kmh;
		this.omega = omega( kmh );
		this.amplitude = Math.SQRT2 * SON.k * this.omega;
		this.cycles = 0;

	}

	/** @param {number} ohms - Infinity for an open circuit. */
	setLoad( ohms ) {

		const closed = Number.isFinite( ohms );
		this.ohms = ohms;
		if ( closed ) this.circuit.setValue( this.load, ohms );
		this.circuit.setSwitch( this.switch, closed );
		this.cycles = 0;

	}

	/**
	 * Runs the circuit on, in steps of at most a sixty-fourth of a cycle.
	 *
	 * @param {number} duration - s of the circuit's own time.
	 */
	advance( duration ) {

		const c = this.circuit, s = this._sum, longest = this.omega > 0 ? Math.min( 0.002, TAU / this.omega / 64 ) : 0.002;
		const n = Math.max( 1, Math.ceil( duration / longest ) ), h = duration / n;
		for ( let i = 0; i < n; i ++ ) {

			const before = this.phase;
			this.phase += this.omega * h;
			this.turned = ( this.turned + this.omega * h ) % ( TAU * SON.pairs );
			// read every half cycle, over which the mean of a sine's square is already exact
			if ( ( before < Math.PI && this.phase >= Math.PI ) || this.phase >= TAU || s[ 3 ] > 0.5 ) {

				this.phase %= TAU;
				this._read();

			}

			this.emf = this.amplitude * Math.sin( this.phase );
			c.step( h );
			const I = c.current[ this.load ], U = c.voltage[ this.terminal ];
			s[ 0 ] += I * I * h;
			s[ 1 ] += U * U * h;
			s[ 2 ] += this.emf * this.emf * h;
			s[ 3 ] += h;

		}

	}

	/** The current through the lamp at this instant, A. */
	get instant() {

		return this.circuit.current[ this.load ];

	}

	/** The voltage across the terminals, and so across the lamp when it is there, at this instant, V. */
	get across() {

		return this.circuit.voltage[ this.terminal ];

	}

	_read() {

		const s = this._sum, t = s[ 3 ];
		if ( t > 0 ) {

			this.current = Math.sqrt( s[ 0 ] / t );
			this.lamp = Math.sqrt( s[ 1 ] / t );
			this.open = Math.sqrt( s[ 2 ] / t );
			this.power = Number.isFinite( this.ohms ) ? this.current * this.current * this.ohms : 0;
			this.copper = this.current * this.current * SON.R;
			this.cycles ++;

		}

		s.fill( 0 );

	}

}

// --- drawing ----------------------------------------------------------------------------------------------------

const _pane = { left: 0, top: 0, width: 0, height: 0 };
const _at = { x: 0, y: 0, z: 0, visible: false };

/** Where a value lands across or up a plot box. */
const px = ( b, o, x ) => b.x + b.w * ( x - o.x[ 0 ] ) / ( o.x[ 1 ] - o.x[ 0 ] );
const py = ( b, o, y ) => b.y + b.h - b.h * ( y - o.y[ 0 ] ) / ( o.y[ 1 ] - o.y[ 0 ] );

/**
 * A plot box with its axes: a tick, a number and a faint grid line at each division, and the name of each axis.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} b
 * @param {Object} o - Made once: `across` and `up` as [ value, text ] lists, the ranges `x` and `y`, and `xName` and `yName`.
 */
function axes( ctx, b, o ) {

	const P = palette(), size = labelSize( 13 ), ink = faded( P.ink, 0.45 ), faint = faded( P.ink, 0.08 );
	for ( const [ v, text ] of o.across ) {

		const x = px( b, o, v );
		if ( v !== o.x[ 0 ] ) line( ctx, x, b.y, x, b.y + b.h, faint, 1 );
		line( ctx, x, b.y + b.h, x, b.y + b.h + 4, ink, 1 );
		write( ctx, text, x, b.y + b.h + size * 0.95, P.muted, size );

	}

	for ( const [ v, text ] of o.up ) {

		const y = py( b, o, v );
		if ( v !== o.y[ 0 ] ) line( ctx, b.x, y, b.x + b.w, y, faint, 1 );
		line( ctx, b.x - 4, y, b.x, y, ink, 1 );
		write( ctx, text, b.x - 7, y, P.muted, size, 'right' );

	}

	line( ctx, b.x, b.y, b.x, b.y + b.h, ink, 1 );
	line( ctx, b.x, b.y + b.h, b.x + b.w, b.y + b.h, ink, 1 );
	write( ctx, o.xName, b.x + b.w, b.y + b.h + size * 2.25, P.muted, size, 'right' );
	write( ctx, o.yName, b.x, b.y - size * 0.9, P.muted, size, 'left' );

}

/**
 * Samples spread evenly over a plot's range across, as a line.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} b
 * @param {Object} o
 * @param {ArrayLike<number>} values
 * @param {string} color
 * @param {number} [width=2.5]
 * @param {?Array<number>} [dash=null]
 */
function curve( ctx, b, o, values, color, width = 2.5, dash = null ) {

	const n = values.length;
	ctx.beginPath();
	for ( let i = 0; i < n; i ++ ) {

		const x = b.x + b.w * i / ( n - 1 ), y = py( b, o, Math.min( o.y[ 1 ], values[ i ] ) );
		i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

	}

	ctx.lineWidth = width;
	ctx.strokeStyle = color;
	if ( dash ) ctx.setLineDash( dash );
	ctx.stroke();
	if ( dash ) ctx.setLineDash( NONE );

}

const NONE = [], DASH = [ 6, 5 ];

/**
 * Published points as rings joined by a thin dashed line, so a reference reads differently from the model's curves.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} b
 * @param {Object} o
 * @param {Array<number>} xs
 * @param {Array<number>} ys
 * @param {string} color
 * @param {number} [alpha=1]
 */
function published( ctx, b, o, xs, ys, color, alpha = 1 ) {

	if ( alpha <= 0.01 ) return;
	const before = ctx.globalAlpha;
	ctx.globalAlpha = before * alpha;
	ctx.beginPath();
	let first = true;
	for ( let i = 0; i < xs.length; i ++ ) {

		if ( xs[ i ] < o.x[ 0 ] || xs[ i ] > o.x[ 1 ] ) continue;
		const x = px( b, o, xs[ i ] ), y = py( b, o, ys[ i ] );
		first ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );
		first = false;

	}

	ctx.lineWidth = 1.3;
	ctx.strokeStyle = color;
	ctx.setLineDash( DASH );
	ctx.stroke();
	ctx.setLineDash( NONE );
	for ( let i = 0; i < xs.length; i ++ ) if ( xs[ i ] >= o.x[ 0 ] && xs[ i ] <= o.x[ 1 ] ) circle( ctx, px( b, o, xs[ i ] ), py( b, o, ys[ i ] ), 3, palette().paper, color, 1.4 );
	ctx.globalAlpha = before;

}

/**
 * A lamp as it is drawn in a circuit, a circle with a cross, glowing by its brightness.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {string} color
 * @param {number} glow - 0 to 1.
 */
function lampSymbol( ctx, x, y, r, color, glow ) {

	const P = palette(), before = ctx.globalAlpha;
	for ( let i = 7; i >= 1; i -- ) {

		ctx.globalAlpha = before * glow * 0.08;
		circle( ctx, x, y, r * ( 1 + i * 0.2 ), color );

	}

	ctx.globalAlpha = before;
	circle( ctx, x, y, r, P.paper );
	ctx.globalAlpha = before * glow;
	circle( ctx, x, y, r, color );
	ctx.globalAlpha = before;
	const d = r * 0.7071;
	line( ctx, x - d, y - d, x + d, y + d, P.ink, 2 );
	line( ctx, x - d, y + d, x + d, y - d, P.ink, 2 );
	circle( ctx, x, y, r, null, P.ink, 2.5 );

}

/**
 * An alternating source as it is drawn in a circuit, a circle with one cycle of a sine wave in it.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {string} color
 */
function sourceSymbol( ctx, x, y, r, color ) {

	circle( ctx, x, y, r, palette().paper, color, 2.5 );
	ctx.beginPath();
	for ( let i = 0; i <= 24; i ++ ) {

		const u = i / 24, sx = x - r * 0.6 + r * 1.2 * u, sy = y - r * 0.38 * Math.sin( u * TAU );
		i === 0 ? ctx.moveTo( sx, sy ) : ctx.lineTo( sx, sy );

	}

	ctx.lineWidth = 2;
	ctx.strokeStyle = color;
	ctx.stroke();

}

/**
 * Fills the band between two curves sampled evenly across a plot.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} b
 * @param {Object} o
 * @param {ArrayLike<number>} low
 * @param {ArrayLike<number>} high
 * @param {string} color
 */
function band( ctx, b, o, low, high, color ) {

	const n = low.length;
	ctx.beginPath();
	for ( let i = 0; i < n; i ++ ) {

		const x = b.x + b.w * i / ( n - 1 ), y = py( b, o, high[ i ] );
		i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

	}

	for ( let i = n - 1; i >= 0; i -- ) ctx.lineTo( b.x + b.w * i / ( n - 1 ), py( b, o, low[ i ] ) );
	ctx.closePath();
	ctx.fillStyle = color;
	ctx.fill();

}

/** A speed slider over a range, in km/h. */
function speedSlider( fig, element, from, to, color ) {

	return fig.slider( element, 'speed', {
		label: 'Riding speed',
		map: ( t ) => from + ( to - from ) * t,
		unmap: ( v ) => ( v - from ) / ( to - from ),
		format: ( t ) => `${ ( from + ( to - from ) * t ).toFixed( 1 ) } km/h`,
		color
	} );

}

const LOADS = [ 6, SON.lamp, 24, Infinity ], LOAD_NAMES = [ '6 Ω', '12.1 Ω', '24 Ω', 'open' ];
const SLOW = 20; // the first figure's circuit runs this many times slower than real time

// --- figures ------------------------------------------------------------------------------------------------------

export const figures = [
	{
		id: 'ride-lamp',
		title: 'Connecting the lamp',
		text: `Join a lamp across the hub's two terminals and the hub behaves like the circuit drawn beside it, an alternating <span class="naz-c0">EMF</span> of about one volt for every kilometre an hour that sits behind the <span class="naz-c4">coil</span>'s inductance of ${ SON.L } henries and a <span class="naz-c5">resistance</span> of ${ SON.R } ohms, so that the <span class="naz-c2">current</span> sloshes back and forth through the <span class="naz-c1">lamp</span> ${ SON.pairs } times for every turn of the wheel, slowed down ${ SLOW } times here, and if the lamp is taken away the full EMF, near 30 volts at 30 km/h, stands across the bare terminals, while in the hub, cut open along its axle, the coil turns red or blue with the current in it and the claw plates take the colour of the magnet poles over them, with the coil's values worked out from a laboratory test of the older SON 28 klassik and the waveform assumed to be a sine.`,
		controls: [ 'slider', 'segmented' ],
		build( container, speedEl, loadEl ) {

			const P = palette(), s = stage( { euler: [ 0.3, 0.55, 0 ] } ), hub = new DynamoModel();
			hub.root.rotation.y = - Math.PI / 2; // the axle across the view, and the cut face, square to +X, towards the viewer
			s.root.add( hub.root );
			const middle = new Vector3( 0, 0, 0 ), keep = keeper( s.root, middle ), model = new HubCircuit(); // measured before the cut adds its plane
			hub.cut( 'along' );
			const SAMPLES = 300, scopeE = new Float32Array( SAMPLES ), scopeU = new Float32Array( SAMPLES ), loop = new Float32Array( 10 );
			const state = { head: 0, flow: 0, scale: 10, glow: 0 }, scope = { x: 0, y: 0, w: 0, h: 0 };
			const emfText = reading( '{0} V', 1 ), hzText = reading( '{0} Hz', 1 ), ampsText = reading( '{0} A', 2 ), voltsText = reading( '{0} V', 2 ), scaleText = reading( '{0} V', 0 ), terminalText = reading( 'the whole {0} V across the terminals', 1 );
			model.setSpeed( 15 );
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.6 : 1.75,
				animated: true,
				control: s.control,
				fixedStep: 1 / 120,
				label: 'The hub dynamo turning, with a lamp joined to its terminals, beside its equivalent circuit of an alternating source, a coil and a resistance, and a trace of the voltages',
				params: { speed: 15, load: 1 },
				onParam( f, key, value ) {

					if ( key === 'speed' ) model.setSpeed( value );
					else model.setLoad( LOADS[ value ] );
					f.invalidate();

				},
				step( f, h ) {

					model.advance( h / SLOW );
					state.flow += model.instant * h;
					scopeE[ state.head ] = model.emf;
					scopeU[ state.head ] = model.across;
					state.head = ( state.head + 1 ) % SAMPLES;

				},
				update( f, dt ) {

					// the scope's scale and the lamp's glow ease to where they belong
					const top = Math.max( 2, 1.15 * Math.SQRT2 * Math.max( emf( model.speed ), model.lamp ) );
					state.scale += ( top - state.scale ) * Math.min( 1, dt * 3 );
					state.glow += ( Math.min( 1, model.power / 3 ) - state.glow ) * Math.min( 1, dt * 6 );

				},
				draw( f, ctx ) {

					const wide = f.width >= 600, size = labelSize( 15 ), W = f.width, H = f.height, open = ! Number.isFinite( model.ohms );

					// the hub, turned in its own part of the figure
					_pane.left = 0;
					_pane.top = 0;
					_pane.width = wide ? W * 0.36 : W;
					_pane.height = wide ? H * 0.62 : H * 0.32;
					// the shell turns with the EMF's phase, the coil shows the current in it and the claw plates the magnets over them
					const angle = ALIGNED + model.turned / SON.pairs;
					s.frame( _pane, keep( _pane ), middle );
					hub.turn( angle ).paint( model.instant, { flux: linkage( angle ) } ).update();
					f.renderScene( s.scene, s.camera, _pane.left, _pane.top, _pane.width, _pane.height );
					place( _pane, hub.root, s.camera, 0, SON28.terminals.top, SON28.terminals.z, _at );
					callout( ctx, 'terminals', _at.x, _at.y, Math.min( _pane.width - size * 5.5, _at.x + size * 2.5 ), size * 1.1, P.c0 );
					place( _pane, hub.root, s.camera, 0, - 12, - 4, _at );
					callout( ctx, 'coil', _at.x, _at.y, Math.max( size * 3, _at.x - size * 4 ), _pane.height - size * 1.1, P.c4 );

					// the equivalent circuit
					const x0 = wide ? W * 0.45 : W * 0.14, x1 = wide ? W * 0.84 : W * 0.76, y0 = wide ? H * 0.17 : H * 0.4, y1 = wide ? H * 0.53 : H * 0.62;
					const cw = x1 - x0, xT = x0 + cw * 0.7, ym = ( y0 + y1 ) / 2, r = Math.min( cw, y1 - y0 ) * 0.1;
					loop[ 0 ] = x0; loop[ 1 ] = y1; loop[ 2 ] = x0; loop[ 3 ] = y0; loop[ 4 ] = x1; loop[ 5 ] = y0;
					loop[ 6 ] = x1; loop[ 7 ] = y1; loop[ 8 ] = x0; loop[ 9 ] = y1;
					circuit.wire( ctx, loop, P.ink, 2.5 );
					if ( ! open ) circuit.charge( ctx, loop, state.flow * 260, P.c2, { gap: 20, radius: 3, alpha: smoothstep( 0, 0.05, model.current ) } );
					// the coil and the resistance along the top, the source up the left and the lamp down the right
					const iL0 = x0 + cw * 0.1, iL1 = x0 + cw * 0.36, iR0 = x0 + cw * 0.42, iR1 = x0 + cw * 0.62;
					ctx.fillStyle = P.paper;
					ctx.fillRect( iL0, y0 - r * 0.9, iL1 - iL0, r * 1.8 );
					ctx.fillRect( iR0, y0 - r * 0.9, iR1 - iR0, r * 1.8 );
					circuit.inductance( ctx, iL0, y0, iL1, 4, P.c4 );
					circuit.resistor( ctx, iR0, y0, iR1, y0, r * 0.45, P.c5 );
					sourceSymbol( ctx, x0, ym, r * 1.25, P.c0 );
					if ( open ) {

						// the lamp taken out: a gap in the wire beyond the terminals
						ctx.fillStyle = P.paper;
						ctx.fillRect( xT + cw * 0.06, y0 - 4, cw * 0.12, 8 );
						circle( ctx, xT + cw * 0.06, y0, 3.5, P.paper, P.ink, 2 );
						circle( ctx, xT + cw * 0.18, y0, 3.5, P.paper, P.ink, 2 );

					}

					lampSymbol( ctx, x1, ym, r * 1.25, P.c1, open ? 0 : state.glow );
					// the hub's side of the terminals, in a dashed box
					ctx.setLineDash( DASH );
					ctx.strokeStyle = faded( P.ink, 0.4 );
					ctx.lineWidth = 1.2;
					ctx.strokeRect( x0 - r * 2.2, y0 - r * 2.6, xT - x0 + r * 2.2, y1 - y0 + r * 4.2 );
					ctx.setLineDash( NONE );
					write( ctx, 'inside the hub', x0 - r * 2.2, y0 - r * 2.6 - size * 0.8, P.muted, size * 0.9, 'left' );
					circle( ctx, xT, y0, 5, P.c0, P.ink, 1.5 );
					circle( ctx, xT, y1, 5, P.c0, P.ink, 1.5 );

					// what each part reads
					write( ctx, emfText( emf( model.speed ) ), x0 + r * 1.25 + 8, ym - size * 0.7, P.c0, size, 'left' );
					write( ctx, hzText( hertz( model.speed ) ), x0 + r * 1.25 + 8, ym + size * 0.7, P.muted, size * 0.9, 'left' );
					write( ctx, `${ SON.L } H`, ( iL0 + iL1 ) / 2, y0 - r - size * 0.6, P.c4, size );
					write( ctx, `${ SON.R } Ω`, ( iR0 + iR1 ) / 2, y0 - r - size * 0.6, P.c5, size );
					write( ctx, open ? 'no lamp' : LOAD_NAMES[ f.params.load ], x1 + r * 1.25 + 6, ym - size * 0.7, open ? P.muted : P.c1, size * 0.9, 'left' );
					if ( ! open ) write( ctx, voltsText( model.lamp ), x1 + r * 1.25 + 6, ym + size * 0.7, P.c1, size, 'left' );
					write( ctx, ampsText( model.current ), ( x0 + xT ) / 2, y1 + size * 0.95, P.c2, size );
					if ( open ) write( ctx, terminalText( model.lamp ), xT, y1 + r * 1.6 + size * 1.6, P.c1, size * 0.9, wide ? 'center' : 'right' );

					// the voltages against time
					scope.x = size * 3.8;
					scope.w = W - scope.x - size;
					scope.y = wide ? H * 0.69 : H * 0.73;
					scope.h = H - scope.y - 52;
					const mid = scope.y + scope.h / 2, k = scope.h / 2 / state.scale;
					line( ctx, scope.x, mid, scope.x + scope.w, mid, faded( P.ink, 0.3 ), 1 );
					line( ctx, scope.x, scope.y, scope.x, scope.y + scope.h, faded( P.ink, 0.45 ), 1 );
					write( ctx, '+' + scaleText( state.scale ), scope.x - 6, scope.y, P.muted, labelSize( 13 ), 'right' );
					write( ctx, '−' + scaleText( state.scale ), scope.x - 6, scope.y + scope.h, P.muted, labelSize( 13 ), 'right' );
					write( ctx, `voltage against time, slowed down ${ SLOW } times`, scope.x, scope.y - size * 0.9, P.muted, labelSize( 13 ), 'left' );
					for ( let pass = 0; pass < 2; pass ++ ) {

						const data = pass === 0 ? scopeE : scopeU;
						ctx.beginPath();
						for ( let i = 0; i < SAMPLES; i ++ ) {

							const v = data[ ( state.head + i ) % SAMPLES ], x = scope.x + scope.w * i / ( SAMPLES - 1 ), y = mid - Math.max( - scope.h / 2, Math.min( scope.h / 2, v * k ) );
							i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

						}

						ctx.lineWidth = pass === 0 ? 1.8 : 2.5;
						ctx.strokeStyle = pass === 0 ? P.c0 : P.c1;
						ctx.stroke();

					}

					write( ctx, 'EMF', scope.x + scope.w, scope.y + size * 0.4, P.c0, size * 0.9, 'right' );
					write( ctx, open ? 'across the terminals' : 'across the lamp', scope.x + scope.w, scope.y + scope.h - size * 0.4, P.c1, size * 0.9, 'right' );

				}
			} );
			speedSlider( fig, speedEl, 1, 50, P.c0 );
			fig.segmented( loadEl, 'load', LOAD_NAMES, { label: 'Load across the terminals' } );
			return fig;

		}
	},
	{
		id: 'ride-phasor',
		title: 'Why the current levels off',
		text: `Both the <span class="naz-c0">EMF</span> and the <span class="naz-c4">coil's reactance</span> grow in step with speed, so in the phasor diagram the voltage lost across the coil, at right angles to the current, soon takes nearly all of the EMF while the <span class="naz-c1">lamp</span> and the <span class="naz-c5">resistance</span> keep only a little that hardly grows, which makes the <span class="naz-c2">current</span> level off at the EMF constant over the inductance, ${ LIMIT.toFixed( 2 ) } amperes, whatever the load, and that is why the lamp never burns out, the model's lamp voltage being checked against the laboratory's readings for the klassik, drawn as rings, and the legal limits for a 12 ohm lamp, drawn as bars.`,
		controls: [ 'slider', 'segmented' ],
		build( container, speedEl, loadEl ) {

			const P = palette(), N = 101, MAX = 50, model = new HubCircuit();
			const currents = LOADS.slice( 0, 3 ).map( ( R ) => Float32Array.from( { length: N }, ( _, i ) => amps( MAX * i / ( N - 1 ), R ) ) );
			const volts = LOADS.slice( 0, 3 ).map( ( R, j ) => currents[ j ].map( ( I ) => I * R ) );
			const across = [[ 0, '0' ], [ 10, '10' ], [ 20, '20' ], [ 30, '30' ], [ 40, '40' ], [ 50, '50' ]];
			const iFrame = { across, up: [[ 0, '0' ], [ 0.2, '0.2' ], [ 0.4, '0.4' ], [ 0.6, '0.6' ]], x: [ 0, MAX ], y: [ 0, 0.7 ], xName: '', yName: 'current, amperes' };
			const vFrame = { across, up: [[ 0, '0' ], [ 5, '5' ], [ 10, '10' ], [ 15, '15' ]], x: [ 0, MAX ], y: [ 0, 16 ], xName: 'speed, km/h', yName: 'lamp voltage, volts' };
			const top = { x: 0, y: 0, w: 0, h: 0 }, low = { x: 0, y: 0, w: 0, h: 0 }, red = tone( P.c5 );
			const lampV = reading( 'lamp {0} V', 1 ), copperV = reading( '{0} V', 1 ), coilV = reading( 'coil {0} V', 1 ), emfV = reading( 'EMF {0} V', 1 ), ohmsText = reading( 'reactance {0} Ω', 0 );
			const ampsText = reading( '{0} A', 3 ), voltsText = reading( '{0} V', 2 );
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.62 : 1.75,
				simulated: true,
				fixedStep: 1 / 120,
				label: 'A phasor diagram of the voltages in the hub and its lamp, beside plots of current and lamp voltage against speed',
				params: { speed: 20, load: 1 },
				setup() {

					model.setSpeed( 20 );

				},
				onParam( f, key, value ) {

					if ( key === 'speed' ) model.setSpeed( value );
					else model.setLoad( LOADS[ value ] );

				},
				step( f, h ) {

					model.advance( h );

				},
				settled: () => model.cycles >= 8,
				draw( f, ctx ) {

					const wide = f.width >= 600, size = labelSize( 15 ), W = f.width, H = f.height, v = f.params.speed, j = f.params.load, R = LOADS[ j ];
					const I = amps( v, R ), X = reactance( v ), E = emf( v );

					// the phasors: the current along, the voltages it makes, and the EMF that they add up to
					const bw = wide ? W * 0.34 : W - size * 2, bh = wide ? H - size * 7 : H * 0.34, ox = wide ? W * 0.1 : W * 0.25, oy = wide ? H - size * 4 : size * 2.6 + bh;
					const k = bh / 52, ux = ox + I * R * k, rx = ux + I * SON.R * k, ty = oy - I * X * k;
					line( ctx, ox, oy, ox + bw * 0.9, oy, faded( P.ink, 0.25 ), 1 );
					// where the tip of the EMF runs as the speed goes from nothing to 50 km/h, with a tick every 10 km/h
					ctx.beginPath();
					for ( let i = 0; i < N; i ++ ) {

						const sv = MAX * i / ( N - 1 ), si = amps( sv, R ), x = ox + si * ( R + SON.R ) * k, y = oy - si * reactance( sv ) * k;
						i === 0 ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

					}

					ctx.lineWidth = 1.2;
					ctx.strokeStyle = faded( P.c0, 0.6 );
					ctx.setLineDash( DASH );
					ctx.stroke();
					ctx.setLineDash( NONE );
					for ( let sv = 10; sv <= MAX; sv += 10 ) {

						const si = amps( sv, R ), x = ox + si * ( R + SON.R ) * k, y = oy - si * reactance( sv ) * k;
						circle( ctx, x, y, 2.5, P.c0 );
						if ( sv === MAX && Math.abs( sv - v ) > 4 ) write( ctx, 'tip at 50 km/h, a dot every 10', x + 7, y, P.muted, labelSize( 12 ), 'left' );

					}

					write( ctx, 'phasors at this speed', size * 0.4, size * 0.9, P.muted, labelSize( 13 ), 'left' );
					vectorArrow( ctx, ox, oy + size * 2.3, ox + I / 0.7 * bw * 0.5, oy + size * 2.3, P.c2, 3 );
					write( ctx, 'current ' + ampsText( I ), ox + I / 0.7 * bw * 0.5 + 8, oy + size * 2.3, P.c2, size * 0.9, 'left' );
					forceArrow( ctx, ox, oy, ux, oy, tone( P.c1 ), 0.7 );
					forceArrow( ctx, ux, oy, rx, oy, red, 0.7 );
					forceArrow( ctx, rx, oy, rx, ty, tone( P.c4 ), 0.7 );
					forceArrow( ctx, ox, oy, rx, ty, tone( P.c0 ), 0.7 );
					write( ctx, lampV( I * R ), ux - 2, oy + size * 1.0, P.c1, size * 0.9, 'right' );
					write( ctx, copperV( I * SON.R ), ux + 4, oy + size * 1.0, P.c5, size * 0.9, 'left' );
					write( ctx, coilV( I * X ), rx + 8, ( oy + ty ) / 2 - size * 0.6, P.c4, size * 0.9, 'left' );
					write( ctx, ohmsText( X ), rx + 8, ( oy + ty ) / 2 + size * 0.6, P.c4, size * 0.85, 'left' );
					write( ctx, emfV( E ), rx, ty - size * 1.1, P.c0, size * 0.9, 'center' );

					// current, then lamp voltage, against speed
					top.x = low.x = ( wide ? W * 0.44 : 0 ) + size * 2.6;
					top.w = low.w = W - top.x - size;
					const t0 = wide ? size * 1.8 : H * 0.47, room = H - t0 - size * 2.8;
					top.h = low.h = ( room - size * 3.2 ) / 2;
					top.y = t0;
					low.y = t0 + top.h + size * 3.2;
					axes( ctx, top, iFrame );
					axes( ctx, low, vFrame );
					line( ctx, top.x, py( top, iFrame, LIMIT ), top.x + top.w, py( top, iFrame, LIMIT ), faded( P.c2, 0.7 ), 1.5, DASH );
					write( ctx, `limit k / L = ${ LIMIT.toFixed( 2 ) } A`, top.x + top.w, py( top, iFrame, LIMIT ) - size * 0.7, P.c2, size * 0.85, 'right' );
					for ( let i = 0; i < 3; i ++ ) {

						if ( i === j ) continue;
						curve( ctx, top, iFrame, currents[ i ], faded( P.ink, 0.22 ), 1.5 );
						curve( ctx, low, vFrame, volts[ i ], faded( P.ink, 0.22 ), 1.5 );

					}

					curve( ctx, top, iFrame, currents[ j ], P.c2 );
					curve( ctx, low, vFrame, volts[ j ], P.c1 );
					// the checks: the laboratory's klassik and the legal test
					if ( j === 1 ) for ( const [ sv, u ] of KLASSIK ) circle( ctx, px( low, vFrame, sv ), py( low, vFrame, u ), 4.5, P.paper, P.ink, 1.6 );
					if ( j === 2 ) circle( ctx, px( low, vFrame, KLASSIK_24[ 0 ] ), py( low, vFrame, KLASSIK_24[ 1 ] ), 4.5, P.paper, P.ink, 1.6 );
					if ( j === 1 ) {

						for ( const [ sv, u ] of LEGAL_LOW ) {

							const x = px( low, vFrame, sv ), y = py( low, vFrame, u );
							line( ctx, x - 7, y, x + 7, y, P.c5, 2.5 );
							line( ctx, x, y, x, y - 7, P.c5, 1.5 );

						}

						const yh = py( low, vFrame, LEGAL_HIGH );
						line( ctx, px( low, vFrame, 0 ), yh, px( low, vFrame, 30 ), yh, P.c5, 1.5, DASH );
						write( ctx, 'legal limits', px( low, vFrame, 0.5 ), yh - size * 0.75, P.c5, size * 0.85, 'left' );
						write( ctx, 'laboratory, klassik', px( low, vFrame, 50 ), py( low, vFrame, 7.1 ) + size * 1.2, P.muted, size * 0.85, 'right' );

					}

					// where the speed is, read from the circuit running in time
					const xi = px( top, iFrame, v );
					line( ctx, xi, top.y, xi, top.y + top.h, faded( P.ink, 0.3 ), 1 );
					line( ctx, xi, low.y, xi, low.y + low.h, faded( P.ink, 0.3 ), 1 );
					const right = v < 36, ax = xi + ( right ? 9 : - 9 ), align = right ? 'left' : 'right';
					circle( ctx, xi, py( top, iFrame, model.current ), 5, P.c2, P.ink, 1.2 );
					write( ctx, ampsText( model.current ), ax, py( top, iFrame, model.current ) + size * 0.9, P.c2, size, align );
					circle( ctx, xi, py( low, vFrame, model.lamp ), 5, P.c1, P.ink, 1.2 );
					write( ctx, voltsText( model.lamp ), ax, py( low, vFrame, model.lamp ) + size * 0.9, P.c1, size, align );

				}
			} );
			speedSlider( fig, speedEl, 1, MAX, P.c0 );
			fig.segmented( loadEl, 'load', LOAD_NAMES.slice( 0, 3 ), { label: 'Lamp resistance' } );
			return fig;

		}
	},
	{
		id: 'ride-drag',
		title: 'What the rider pays',
		text: 'The power the rider puts into the hub is split here into what reaches the <span class="naz-c1">lamp</span>, the <span class="naz-c5">copper loss</span> in the circuit\'s resistance, the <span class="naz-c4">iron loss</span> in the claws and core and the friction of the <span class="naz-c3">bearings</span>, the last two read from the maker\'s curves for the hub with the light off and for a hub without a generator, which has no curve below 12.5 km/h and is taken there as growing in step with speed, and the dashed lines are the maker\'s own totals, which the model meets within a fifth from 15 to 30 km/h and within a tenth above 20 km/h but overshoots by about half at walking pace, probably because the maker\'s lamp is not a plain resistor, a gap that is shown rather than tuned away, while the <span class="naz-c5">arrow</span> at the tyre is that power as a drag force, the wheel being an assumed three-cross wheel turned five times slower than real.',
		controls: [ 'slider', 'segmented' ],
		build( container, speedEl, lightEl ) {

			const P = palette(), N = 121, MAX = 30, model = new HubCircuit();
			const at = ( i ) => MAX * i / ( N - 1 );
			const layers = { bearing: new Float32Array( N ), iron: new Float32Array( N ), copper: new Float32Array( N ), lamp: new Float32Array( N ) };
			const stack = [ new Float32Array( N ), new Float32Array( N ), new Float32Array( N ), new Float32Array( N ), new Float32Array( N ) ], shown = [ new Float32Array( N ), new Float32Array( N ) ];
			for ( let i = 0; i < N; i ++ ) {

				const v = at( i ), I = amps( v, SON.lamp );
				layers.bearing[ i ] = bearings( v );
				layers.iron[ i ] = Math.max( 0, idle( v ) - bearings( v ) );
				layers.copper[ i ] = I * I * SON.R;
				layers.lamp[ i ] = I * I * SON.lamp;

			}

			const across = [[ 0, '0' ], [ 5, '5' ], [ 10, '10' ], [ 15, '15' ], [ 20, '20' ], [ 25, '25' ], [ 30, '30' ]];
			const frame = { across, up: [[ 0, '0' ], [ 2, '2' ], [ 4, '4' ], [ 6, '6' ]], x: [ 0, MAX ], y: [ 0, 7.5 ], xName: 'speed, km/h', yName: 'power from the rider, watts' };
			const box = { x: 0, y: 0, w: 0, h: 0 }, names = [ 'bearings', 'iron loss', 'copper loss', 'lamp' ], colors = [ P.c3, P.c4, P.c5, P.c1 ];
			const inText = reading( 'in {0} W', 2 ), outText = reading( 'to the lamp {0} W', 2 ), effText = reading( 'efficiency {0} %', 0 ), dragText = reading( 'drag {0} N', 2 ), bareText = reading( 'bearings {0} %', 0 ), makerText = reading( 'maker {0} W', 2 );
			const state = { on: 1, angle: 0 };
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.66 : 1.75,
				animated: true,
				fixedStep: 1 / 120,
				label: 'A bicycle wheel with the drag of its hub dynamo drawn as an arrow at the tyre, beside the rider\'s power split into lamp power, copper loss, iron loss and bearing friction against speed',
				params: { speed: 15, light: 0 },
				setup() {

					model.setSpeed( 15 );

				},
				onParam( f, key, value ) {

					if ( key === 'speed' ) model.setSpeed( value );
					else model.setLoad( value === 0 ? SON.lamp : Infinity );
					f.invalidate();

				},
				step( f, h ) {

					model.advance( h );
					state.angle += f.params.speed * KMH / 0.351 * h / 5;

				},
				update( f, dt ) {

					state.on += ( ( f.params.light === 0 ? 1 : 0 ) - state.on ) * Math.min( 1, dt * 5 );

				},
				draw( f, ctx ) {

					const wide = f.width >= 600, size = labelSize( 15 ), W = f.width, H = f.height, v = f.params.speed, on = smoothstep( 0, 1, state.on );

					// the stack: bearings at the bottom, then iron, copper and the lamp, the last two fading with the light
					for ( let i = 0; i < N; i ++ ) {

						stack[ 0 ][ i ] = 0;
						stack[ 1 ][ i ] = layers.bearing[ i ];
						stack[ 2 ][ i ] = stack[ 1 ][ i ] + layers.iron[ i ];
						stack[ 3 ][ i ] = stack[ 2 ][ i ] + layers.copper[ i ] * on;
						stack[ 4 ][ i ] = stack[ 3 ][ i ] + layers.lamp[ i ] * on;

					}

					box.x = ( wide ? W * 0.42 : 0 ) + size * 2.6;
					box.w = W - box.x - size * 1.2;
					box.y = wide ? size * 2 : H * 0.53;
					box.h = H - box.y - size * 3 - ( wide ? 0 : 44 );
					axes( ctx, box, frame );
					for ( let k = 0; k < 4; k ++ ) band( ctx, box, frame, stack[ k ], stack[ k + 1 ], faded( colors[ k ], 0.42 ) );
					for ( let k = 1; k < 5; k ++ ) {

						ctx.globalAlpha = k > 2 ? on : 1;
						curve( ctx, box, frame, stack[ k ], colors[ k - 1 ], 1.6 );

					}

					ctx.globalAlpha = 1;
					// the gap at low speed where the model takes more than the maker's lights-on curve shows
					for ( let i = 0; i < N; i ++ ) {

						shown[ 0 ][ i ] = Math.min( stack[ 4 ][ i ], lookup( IN_V, LIGHTS_ON, at( i ) ) * on + idle( at( i ) ) * ( 1 - on ) );
						shown[ 1 ][ i ] = stack[ 4 ][ i ];

					}

					band( ctx, box, frame, shown[ 0 ], shown[ 1 ], faded( P.ink, 0.13 ) );
					published( ctx, box, frame, IN_V, LIGHTS_ON, P.ink, on );
					published( ctx, box, frame, IN_V, LIGHTS_OFF, P.ink, 1 );
					const lx = px( box, frame, 0.6 ), gy = py( box, frame, 6.2 );
					write( ctx, 'maker, light on', px( box, frame, 29.6 ), py( box, frame, 6.47 ) + size * 0.95, P.ink, size * 0.85, 'right', on );
					write( ctx, 'maker, light off', px( box, frame, 29.6 ), py( box, frame, 1.5 ) - size * 0.8, P.ink, size * 0.85, 'right' );
					ctx.globalAlpha = on;
					line( ctx, lx + size * 3, gy + size * 1.7, px( box, frame, 6 ), py( box, frame, ( stack[ 4 ][ 24 ] + lookup( IN_V, LIGHTS_ON, 6 ) ) / 2 ), faded( P.ink, 0.5 ), 1 );
					ctx.globalAlpha = 1;
					write( ctx, 'the gap between', lx, gy, P.muted, size * 0.85, 'left', on );
					write( ctx, 'model and maker', lx, gy + size * 1.15, P.muted, size * 0.85, 'left', on );
					// names of the layers, at their thickest, on the right
					write( ctx, names[ 0 ], box.x + box.w * 0.8, py( box, frame, stack[ 1 ][ 100 ] / 2 ), P.c3, size * 0.85 );
					write( ctx, names[ 1 ], box.x + box.w * 0.8, py( box, frame, ( stack[ 1 ][ 100 ] + stack[ 2 ][ 100 ] ) / 2 ), P.c4, size * 0.85 );
					write( ctx, names[ 2 ], box.x + box.w * 0.55, py( box, frame, ( stack[ 2 ][ 66 ] + stack[ 3 ][ 66 ] ) / 2 ), P.c5, size * 0.85, 'center', on );
					write( ctx, names[ 3 ], box.x + box.w * 0.8, py( box, frame, ( stack[ 3 ][ 100 ] + stack[ 4 ][ 100 ] ) / 2 ), P.c1, size * 0.85, 'center', on );

					// the readings at the chosen speed: the lamp and copper from the circuit, the rest from the maker's curves
					const lamp = model.power * on, copper = model.copper * on, rest = idle( v ), total = lamp + copper + rest, F = total / ( v * KMH );
					const xs = px( box, frame, v );
					line( ctx, xs, box.y, xs, box.y + box.h, faded( P.ink, 0.35 ), 1 );
					circle( ctx, xs, py( box, frame, total ), 5, P.ink, P.paper, 1.5 );
					const cx = wide ? W * 0.21 : W * 0.27, cx2 = wide ? cx : W * 0.73, ry = wide ? H * 0.76 : H * 0.375, ry2 = wide ? ry + size * 2.5 : ry;
					write( ctx, inText( total ), cx, ry, P.ink, size );
					write( ctx, makerText( on > 0.5 ? lookup( IN_V, LIGHTS_ON, v ) : rest ), cx, ry + size * 1.2, P.muted, size * 0.85 );
					write( ctx, outText( lamp ), cx2, ry2, P.c1, size * 0.9, 'center', on );
					write( ctx, effText( total > 0 ? 100 * lamp / total : 0 ), cx2, ry2 + size * 1.1, P.c1, size * 0.9, 'center', on );
					write( ctx, bareText( 100 * bearings( v ) / total ), wide ? cx : cx2, wide ? ry2 + size * ( on > 0.5 ? 2.2 : 0 ) : ry2 + size * ( on > 0.5 ? 2.2 : 0 ), P.c3, size * 0.9 );

					// the wheel, rolling to the right, with the drag at the tyre
					const pw = wide ? W * 0.4 : W, ph = wide ? H * 0.62 : H * 0.3, R = Math.min( pw * 0.4, ph * 0.46 ), k = R / 351;
					const wx = pw / 2, wy = ph * 0.5 + ( wide ? size * 0.4 : 0 ), ground = wy + R;
					line( ctx, wx - R * 1.25, ground, wx + R * 1.25, ground, faded( P.ink, 0.5 ), 1.5 );
					circle( ctx, wx, wy, 331 * k, null, '#3A3A3A', 40 * k );
					circle( ctx, wx, wy, 307.5 * k, null, '#B9BEC4', 18 * k );
					for ( let side = 1; side >= 0; side -- ) {

						ctx.strokeStyle = side === 1 ? faded( P.ink, 0.28 ) : faded( P.ink, 0.6 );
						ctx.lineWidth = 1;
						ctx.beginPath();
						for ( let i = 0; i < 16; i ++ ) {

							const a = state.angle + ( i + side * 0.5 ) * TAU / 16, b = a + ( i % 2 === 0 ? 1 : - 1 ) * 3 * TAU / 16;
							ctx.moveTo( wx + FLANGE.pitch * k * Math.cos( a ), wy + FLANGE.pitch * k * Math.sin( a ) );
							ctx.lineTo( wx + WHEEL.seat * k * Math.cos( b ), wy + WHEEL.seat * k * Math.sin( b ) );

						}

						ctx.stroke();
						if ( side === 1 ) circle( ctx, wx, wy, FLANGE.radius * k, STEEL, faded( P.ink, 0.6 ), 1 );

					}

					circle( ctx, wx, wy, 9 * k, '#E4E4E4', faded( P.ink, 0.6 ), 1 );
					write( ctx, 'SON 28', wx, wy - FLANGE.radius * k - size * 0.7, P.muted, size * 0.85 );
					const arrowScale = R * 0.6; // px per newton
					forceArrow( ctx, wx, ground - 3, wx - F * arrowScale, ground - 3, tone( P.c5 ), 0.9 );
					write( ctx, dragText( F ), wx - Math.max( F * arrowScale / 2, size * 2.5 ), ground + size * 1.1, P.c5, size );
					vectorArrow( ctx, wx + R * 0.7, ground + size * 1.1, wx + R * 1.15, ground + size * 1.1, P.muted, 2.5 );

				}
			} );
			speedSlider( fig, speedEl, 2.5, MAX, P.c0 );
			fig.segmented( lightEl, 'light', [ 'Light on', 'Light off' ], { label: 'The light switch' } );
			return fig;

		}
	},
	{
		id: 'ride-phone',
		title: 'More power for a phone',
		text: 'A resistor across the hub takes the most power when its resistance equals the size of the hub\'s own impedance, the <span class="naz-c5">resistance</span> and the <span class="naz-c4">reactance</span> together, which grows with speed, so the <span class="naz-c3">best resistor</span> changes with speed and a <span class="naz-c1">12.1 ohm lamp</span> is matched only near 7 km/h, yet even the best resistor at every speed stays well under the maker\'s curve for its charging electronics, drawn dashed with the maker\'s curve for its LED headlamp beside it, which means a good charger must do more than a resistor can, for instance by cancelling part of the coil\'s reactance, and that step is left out of the model rather than forced to fit.',
		controls: [ 'slider', 'slider' ],
		build( container, speedEl, ohmsEl ) {

			const P = palette(), N = 121, LO = 0, HI = 3, MAX = 40, model = new HubCircuit();
			const sweep = new Float32Array( N ), lamp = new Float32Array( N ), best = new Float32Array( N );
			const power = ( v, R ) => {

				const I = amps( v, R );
				return I * I * R;

			};

			for ( let i = 0; i < N; i ++ ) {

				const v = MAX * i / ( N - 1 );
				lamp[ i ] = power( v, SON.lamp );
				best[ i ] = power( v, Math.hypot( SON.R, reactance( v ) ) );

			}

			const left = { x: 0, y: 0, w: 0, h: 0 }, right = { x: 0, y: 0, w: 0, h: 0 };
			const rFrame = { across: [[ 0, '1' ], [ 1, '10' ], [ 2, '100' ], [ 3, '1000' ]], up: [[ 0, '0' ], [ 5, '5' ], [ 10, '10' ], [ 15, '15' ]], x: [ LO, HI ], y: [ 0, 17 ], xName: 'load, ohms', yName: 'power into the load, watts' };
			const vFrame = { across: [[ 0, '0' ], [ 10, '10' ], [ 20, '20' ], [ 30, '30' ], [ 40, '40' ]], up: [[ 0, '0' ], [ 5, '5' ], [ 10, '10' ], [ 15, '15' ]], x: [ 0, MAX ], y: [ 0, 17 ], xName: 'speed, km/h', yName: 'power out, watts' };
			const wText = reading( '{0} W', 2 ), bestText = reading( 'best {0} Ω, {1} W', 0, 2 ), chargerText = reading( 'charger {0} W', 2 ), lampText = reading( '12.1 Ω lamp {0} W', 2 ), headlampText = reading( 'maker\'s headlamp {0} W', 2 );
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.68 : 1.9,
				simulated: true,
				fixedStep: 1 / 120,
				label: 'Power into a resistor against its resistance at one speed, with its peak, beside power against speed for the lamp, the best resistor and the maker\'s charger and headlamp curves',
				params: { speed: 20, ohms: 20 },
				setup() {

					model.setSpeed( 20 );
					model.setLoad( 20 );

				},
				onParam( f, key, value ) {

					if ( key === 'speed' ) model.setSpeed( value );
					else model.setLoad( value );

				},
				step( f, h ) {

					model.advance( h );

				},
				settled: () => model.cycles >= 8,
				draw( f, ctx ) {

					const wide = f.width >= 600, size = labelSize( 15 ), W = f.width, H = f.height, v = f.params.speed, R = f.params.ohms;
					const Z = Math.hypot( SON.R, reactance( v ) ), peak = power( v, Z );
					for ( let i = 0; i < N; i ++ ) sweep[ i ] = power( v, Math.pow( 10, LO + ( HI - LO ) * i / ( N - 1 ) ) );
					left.x = size * 2.6;
					left.y = size * 2;
					left.w = ( wide ? W * 0.47 : W ) - left.x - size;
					left.h = wide ? H - left.y - size * 3 : H * 0.5 - left.y - size * 2.8;
					right.x = ( wide ? W * 0.53 : 0 ) + size * 2.6;
					right.y = wide ? left.y : H * 0.5 + size * 1.4;
					right.w = W - right.x - size;
					right.h = H - right.y - size * 3;

					// the sweep at one speed
					axes( ctx, left, rFrame );
					curve( ctx, left, rFrame, sweep, P.c3 );
					const bx = px( left, rFrame, Math.log10( Z ) ), byy = py( left, rFrame, peak );
					line( ctx, bx, byy, bx, left.y + left.h, faded( P.c3, 0.5 ), 1, DASH );
					circle( ctx, bx, byy, 4.5, P.paper, P.c3, 2 );
					write( ctx, bestText( Z, peak ), bx, byy - size * 1.2, P.c3, size * 0.9, bx > left.x + left.w * 0.6 ? 'right' : 'center' );
					const lx = px( left, rFrame, Math.log10( SON.lamp ) ), ly = py( left, rFrame, power( v, SON.lamp ) );
					circle( ctx, lx, ly, 4, P.c1, P.ink, 1 );
					write( ctx, 'lamp', lx - 6, ly + size * 0.8, P.c1, size * 0.85, 'right' );
					// the chosen resistor, read from the circuit running in time
					const cx = px( left, rFrame, Math.log10( R ) ), cy = py( left, rFrame, model.power );
					line( ctx, cx, left.y, cx, left.y + left.h, faded( P.ink, 0.3 ), 1 );
					circle( ctx, cx, cy, 5.5, P.c2, P.ink, 1.2 );
					write( ctx, wText( model.power ), cx + ( cx < left.x + left.w * 0.75 ? 9 : - 9 ), cy + size * ( cy + size * 1.6 > left.y + left.h ? - 0.95 : 0.95 ), P.c2, size, cx < left.x + left.w * 0.75 ? 'left' : 'right' );

					// power against speed: the model's lamp and best resistor, and the maker's two curves
					axes( ctx, right, vFrame );
					curve( ctx, right, vFrame, best, P.c3 );
					curve( ctx, right, vFrame, lamp, P.c1 );
					published( ctx, right, vFrame, OUT_V, CHARGER, P.ink );
					published( ctx, right, vFrame, HEADLAMP_V, HEADLAMP, P.c1 );
					write( ctx, 'maker\'s charger', px( right, vFrame, 26 ) - 6, py( right, vFrame, 10.85 ) - size * 0.4, P.ink, size * 0.85, 'right' );
					write( ctx, 'best resistor', px( right, vFrame, 40 ), py( right, vFrame, best[ N - 1 ] ) + size * 1.1, P.c3, size * 0.85, 'right' );
					const xs = px( right, vFrame, v );
					line( ctx, xs, right.y, xs, right.y + right.h, faded( P.ink, 0.3 ), 1 );
					circle( ctx, xs, py( right, vFrame, peak ), 4.5, P.c3, P.ink, 1 );
					if ( v >= OUT_V[ 0 ] && v <= OUT_V[ OUT_V.length - 1 ] ) {

						const c = lookup( OUT_V, CHARGER, v );
						circle( ctx, xs, py( right, vFrame, c ), 4.5, P.ink, P.paper, 1.2 );
						write( ctx, chargerText( c ), xs - 8, py( right, vFrame, c ) - size * 0.5, P.ink, size * 0.85, 'right' );

					}

					write( ctx, lampText( power( v, SON.lamp ) ), right.x + right.w, right.y + right.h - size * 1.9, P.c1, size * 0.85, 'right' );
					write( ctx, headlampText( lookup( HEADLAMP_V, HEADLAMP, v ) ), right.x + right.w, right.y + right.h - size * 0.7, P.c1, size * 0.85, 'right' );

				}
			} );
			speedSlider( fig, speedEl, 5, 36, P.c0 );
			fig.slider( ohmsEl, 'ohms', {
				label: 'Load resistance',
				map: ( t ) => Math.pow( 10, LO + ( HI - LO ) * t ),
				unmap: ( r ) => ( Math.log10( r ) - LO ) / ( HI - LO ),
				format: ( t ) => `${ Math.pow( 10, LO + ( HI - LO ) * t ).toFixed( 1 ) } ohms`,
				color: P.c2
			} );
			return fig;

		}
	}
];
