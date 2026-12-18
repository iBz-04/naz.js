// Holding five volts: the reference and its divider that watch the output, the light inside the optocoupler that carries
// their verdict across the isolation to the controller, the dip and recovery when a full load is switched on, the change
// to constant current past the rated load, and where the watts that do not reach the phone are lost.
import { Figure, circle, circuit, label, labelSize, line, palette, reading, shade, smoothstep, withAlpha, write } from 'naz.js/explain';
import { Circuit } from 'naz.js/explain/sim';
import { FLY, LOSSES, MEASURED_EFFICIENCY, VREG, axes, block, bulk, controlVoltage, coreAt, diode, feedbackCurrent, lawFrequency, lawThreshold, losses, peakCurrent, settle, stroke, trace, wrap } from './flyback.js';

// <model>
/**
 * The feedback path's values. Exact unless the comment says otherwise.
 */
export const LOOP = {
	r15: 1.5e3, r16: 1e3, // the LED's series resistor and the resistor across it
	led: { forward: 1.2, at: 20e-3, emission: 1.8 }, // typical forward voltage; the emission coefficient is assumed
	ctr: 0.5, // assumed: the rank's 80 to 160 % holds at 5 mA, and an optocoupler passes much less at the tenth of a milliampere used here
	lag: 3e-6, // the phototransistor's response, the typical 3 to 4 µs rise and fall
	c11: 1e-6, c13: 2.7e-9, // on the reference's cathode, and from it to the reference input
	gain: 2, // assumed: the reference's transconductance, A/V, high enough that its input stays within a millivolt
	r4: 22e3, r7: 196e3, c5: 47e-9, // the FB network
	vfb: 0.88 - 14e3 * 25e-6, rfb: 14e3, // the FB input as a voltage behind a resistance, from 0.88 V at 25 µA and 14 kΩ
	vb: 155, // bulk voltage at 115 V mains
	h: 0.25e-6 // time step, s
};

/**
 * The output side of the charger and its feedback, stepped through time: each switching cycle is a packet of secondary
 * current worked out stroke by stroke from the peak primary current, poured into a circuit of the output capacitors with
 * their resistance, the inductor between them and the load, and of the reference, the LED, the optocoupler and the
 * controller's FB network, from whose current the controller chooses the next cycle by its law.
 */
export class Loop {

	/**
	 * @param {number} [load=0] - Load current at 4.99 V, A.
	 */
	constructor( load = 0 ) {

		this._s = {};
		this.trace = { cycles: 0 };
		this.start( load );

	}

	/**
	 * Builds the circuit settled at a load.
	 *
	 * @param {number} load - A.
	 */
	start( load ) {

		const F = FLY, L = LOOP, kc = coreAt( 115 ), op = settle( { vb: L.vb, r: load > 0 ? VREG / load : Infinity, kc } );
		this.kc = kc;
		// the feedback current that holds this operating point, and everything that follows from it back to the output
		const ifb = feedbackCurrent( op.vcl ), vf = L.vfb + L.rfb * ifb, ice = ifb + vf / L.r4, iled = ice / L.ctr;
		const sat = L.led.at / Math.expm1( L.led.forward / ( L.led.emission * 0.025852 ) ), vled = L.led.emission * 0.025852 * Math.log1p( iled / sat );
		const ik = iled + vled / L.r16, vref = F.vref + ik / L.gain, vo = vref * ( 1 + F.top / F.bottom );
		const vk = vo - ( iled + vled / L.r16 ) * L.r15 - vled;
		const c = this.circuit = new Circuit( { nodes: 24, elements: 32 } ), n = this.nodes = {}, e = this.elements = {};
		for ( const k of [ 'o1', 'e1', 'm', 'out', 'e2', 'sw', 'a', 'k', 'ref', 'em', 'fb', 'pin' ] ) n[ k ] = c.node();
		e.sec = c.currentSource( 0, n.o1, 0 );
		e.esr8 = c.resistor( n.o1, n.e1, F.esr );
		e.c8 = c.capacitor( n.e1, 0, F.c8, vo );
		e.rl2 = c.resistor( n.o1, n.m, F.rl2 );
		e.l2 = c.inductor( n.m, n.out, F.l2, load );
		e.esr10 = c.resistor( n.out, n.e2, F.esr );
		e.c10 = c.capacitor( n.e2, 0, F.c8, vo );
		e.cer = c.capacitor( n.out, 0, F.cer, vo );
		e.load = c.resistor( n.out, n.sw, VREG / 2.1 );
		e.step = c.switch( n.sw, 0, load > 0, { on: 1e-3 } );
		e.r15 = c.resistor( n.out, n.a, L.r15 );
		e.led = c.diode( n.a, n.k, { forward: L.led.forward, at: L.led.at, emission: L.led.emission } );
		e.r16 = c.resistor( n.a, n.k, L.r16 );
		e.c11 = c.capacitor( n.k, 0, L.c11, vk );
		e.tl = c.currentSource( n.k, 0, ik );
		e.top = c.resistor( n.out, n.ref, F.top );
		e.bottom = c.resistor( n.ref, 0, F.bottom );
		e.c13 = c.capacitor( n.k, n.ref, L.c13, vk - vref );
		e.opto = c.currentSource( 0, n.em, ice );
		e.r7 = c.resistor( n.em, n.fb, L.r7 );
		e.c5 = c.capacitor( n.em, n.fb, L.c5, ice * L.r7 );
		e.r4 = c.resistor( n.fb, 0, L.r4 );
		e.rfb = c.resistor( n.fb, n.pin, L.rfb );
		e.vfb = c.voltageSource( n.pin, 0, L.vfb );
		this.ice = ice;
		this.is = 0; // secondary current of the packet now flowing, A
		this.pending = - 1; // when the next packet starts, once the switch has opened
		this.last = - 1; // when the last cycle started
		this.tdm = op.tdm;
		this.ipp = op.ipp;
		this.f = op.f;
		this.vcl = op.vcl;
		this.cc = false;
		// start part way through a no-load period, so that a pulse is not due at once
		this.last = - 0.5 / op.f;

	}

	/**
	 * Switches the full load on or off.
	 *
	 * @param {boolean} on
	 */
	setLoad( on ) {

		this.circuit.setSwitch( this.elements.step, on );

	}

	/** @return {number} Output voltage, V. */
	get output() {

		return this.circuit.voltage[ this.nodes.out ];

	}

	/** @return {number} Load current, A. */
	get loadCurrent() {

		return this.circuit.current[ this.elements.load ];

	}

	/** @return {number} LED current, A. */
	get led() {

		return Math.max( 0, this.circuit.current[ this.elements.led ] );

	}

	/** @return {number} Current into the controller's FB pin, A. */
	get feedback() {

		return this.circuit.current[ this.elements.rfb ];

	}

	/**
	 * Advances the loop by one step.
	 *
	 * @param {number} [h]
	 */
	step( h = LOOP.h ) {

		const c = this.circuit, e = this.elements, n = this.nodes, F = FLY, L = LOOP, t = c.time;
		// the controller reads its FB current continuously and starts a cycle once the period its law asks for has passed,
		// and never before the secondary has had 1 / 0.425 of its emptying time
		if ( t > 0 ) {

			this.vcl = controlVoltage( Math.max( 0, this.feedback ) );
			this.f = lawFrequency( this.vcl );

		}

		if ( this.is <= 0 && this.pending < 0 && t - this.last >= Math.max( 1 / this.f, this.tdm / F.dmag ) ) {

			this.last = t;
			this.ipp = peakCurrent( lawThreshold( this.vcl ), L.vb );
			stroke( this.ipp, L.vb, c.voltage[ n.o1 ], this.kc * Math.pow( this.ipp, 2.5 ), this._s );
			this.cc = this.tdm / F.dmag > 1 / this.f;
			this.pending = t + this._s.ton;
			this.trace.cycles ++;

		}

		if ( this.pending >= 0 && t >= this.pending ) {

			this.is = this._s.is;
			this.tdm = this._s.tdm;
			this.pending = - 1;

		}

		// the packet empties as the output, the rectifiers and the winding oppose it
		if ( this.is > 0 ) {

			const vd = 0.025852 * Math.log1p( this.is / ( F.diode.at / Math.expm1( F.diode.forward / 0.025852 ) ) );
			this.is = Math.max( 0, this.is - h * ( c.voltage[ n.o1 ] + vd + this.is * F.rSec ) * F.n * F.n / F.lp );

		}

		c.setValue( e.sec, this.is );
		// the reference sinks current as its input rises above 2.495 V, but it cannot pull its cathode much below 2 V, and the
		// phototransistor follows the LED
		const vk = c.voltage[ n.k ];
		c.setValue( e.tl, Math.min( 0.05, Math.max( 0, L.gain * ( c.voltage[ n.ref ] - F.vref ) ), Math.max( 0, ( vk - 2 ) * 0.2 ) ) );
		this.ice += ( L.ctr * this.led - this.ice ) * ( 1 - Math.exp( - h / L.lag ) );
		c.setValue( e.opto, this.ice );
		c.step( h );

	}

}
// </model>

// --- drawing ---------------------------------------------------------------------------------------------------------------

/**
 * A phototransistor as drawn in a circuit diagram, its collector above and its emitter below, glowing with the current it
 * passes.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Centre.
 * @param {number} y
 * @param {number} r - Radius of its ring, px.
 * @param {number} glow - 0 to 1.
 * @param {string} color
 */
function phototransistor( ctx, x, y, r, glow, color ) {

	const P = palette(), b = x - r * 0.35;
	circle( ctx, x, y, r, P.paper );
	ctx.globalAlpha *= 0.12 + 0.6 * glow;
	circle( ctx, x, y, r, color );
	ctx.globalAlpha /= 0.12 + 0.6 * glow;
	circle( ctx, x, y, r, null, P.ink, 1.6 );
	line( ctx, b, y - r * 0.55, b, y + r * 0.55, P.ink, 3 );
	line( ctx, b, y - r * 0.25, x + r * 0.35, y - r * 0.75, P.ink, 2 );
	line( ctx, x + r * 0.35, y - r * 0.75, x + r * 0.35, y - r * 1.4, P.ink, 2.5 );
	line( ctx, b, y + r * 0.25, x + r * 0.35, y + r * 0.75, P.ink, 2 );
	line( ctx, x + r * 0.35, y + r * 0.75, x + r * 0.35, y + r * 1.4, P.ink, 2.5 );
	// the arrow on the emitter
	const ax = x + r * 0.3, ay = y + r * 0.72, dx = r * 0.65, dy = r * 0.47, l = Math.hypot( dx, dy ), ux = dx / l, uy = dy / l, s = r * 0.3;
	ctx.beginPath();
	ctx.moveTo( ax, ay );
	ctx.lineTo( ax - ux * s - uy * s * 0.6, ay - uy * s + ux * s * 0.6 );
	ctx.lineTo( ax - ux * s + uy * s * 0.6, ay - uy * s - ux * s * 0.6 );
	ctx.closePath();
	ctx.fillStyle = P.ink;
	ctx.fill();

}

/**
 * The shunt reference as drawn in a circuit diagram: a diode standing with its cathode up and a bent bar, and its
 * reference input coming from the side.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y0 - Cathode.
 * @param {number} y1 - Anode.
 * @param {number} size
 * @param {string} color
 * @param {number} lit - 0 to 1.
 * @param {number} rx - Where the reference input ends, to the right.
 */
function reference( ctx, x, y0, y1, size, color, lit, rx ) {

	const P = palette(), m = ( y0 + y1 ) / 2;
	line( ctx, x + size * 0.3, m, rx, m, P.ink, 2.5 );
	diode( ctx, x, y1, x, y0, size, color, lit );
	const top = m - size * 0.85;
	line( ctx, x - size, top, x - size - size * 0.35, top + size * 0.35, P.ink, 2.5 );

}

const _photons = new Float32Array( 18 );
for ( let i = 0; i < _photons.length; i ++ ) _photons[ i ] = ( i * 0.618034 ) % 1;
const _wire = new Float32Array( 12 );

/**
 * Draws a run of wire given in a diagram's units.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, s: number}} m
 * @param {...number} points - u, v pairs, at most six.
 */
function run( ctx, m, ...points ) {

	for ( let i = 0; i < points.length; i += 2 ) {

		_wire[ i ] = m.x + points[ i ] * m.s;
		_wire[ i + 1 ] = m.y + points[ i + 1 ] * m.s;

	}

	circuit.wire( ctx, points.length === 12 ? _wire : _wire.subarray( 0, points.length ), palette().ink, 2.5 );

}

// the feedback path as a diagram, in its own units: 300 across and 232 down, the primary on the left of the isolation
const PATH = { w: 306, h: 232, barrier: 128 };

/**
 * The feedback path as a circuit diagram, lit by the loop: the output rail, the divider and the reference, the LED glowing
 * with its current and its light crossing the isolation to the phototransistor, the current into the controller's FB pin,
 * and the switch that puts the full load on.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} box
 * @param {Loop} loop
 * @param {number} time - Seconds, for the light.
 * @param {Object} texts - Readings.
 * @param {boolean} on - The full load is switched on.
 */
function drawPath( ctx, box, loop, time, texts, on ) {

	const P = palette(), S = PATH, s = Math.min( box.w / S.w, box.h / S.h ), m = { x: box.x + ( box.w - S.w * s ) / 2, y: box.y + ( box.h - S.h * s ) / 2, s };
	const X = ( u ) => m.x + u * s, Y = ( v ) => m.y + v * s, size = labelSize( 13 ), c = loop.circuit, e = loop.elements;
	const led = loop.led, bright = smoothstep( 0, 0.25e-3, led ), ik = c.current[ e.tl ];

	// the isolation, and the optocoupler's package across it
	line( ctx, X( S.barrier ), Y( 16 ), X( S.barrier ), Y( 226 ), withAlpha( P.c5, 0.55 ), 1.5, [ 6, 5 ] );
	write( ctx, 'isolation', X( S.barrier ), Y( 6 ), P.c5, size );
	ctx.beginPath();
	ctx.roundRect( X( 94 ), Y( 92 ), 68 * s, 56 * s, 6 * s );
	ctx.fillStyle = withAlpha( P.ink, 0.04 );
	ctx.fill();
	ctx.lineWidth = 1.2;
	ctx.strokeStyle = withAlpha( P.ink, 0.35 );
	ctx.stroke();
	write( ctx, 'optocoupler', X( 117 ), Y( 157 ), P.muted, size, 'left' );

	// the power path, drawn plain: controller, transformer, output rail and the switched load
	run( ctx, m, 42, 143, 42, 40, 93, 40 );
	run( ctx, m, 163, 40, 296, 40, 296, 60 );
	run( ctx, m, 296, 108, 296, 126 );
	run( ctx, m, 296, 154, 296, 205, 210, 205, 210, 184 );
	circuit.resistor( ctx, X( 296 ), Y( 60 ), X( 296 ), Y( 108 ), 6 * s );
	circle( ctx, X( 296 ), Y( 126 ), 2.6, P.ink );
	circle( ctx, X( 296 ), Y( 154 ), 2.6, P.ink );
	const lift = on ? 0 : 14 * s;
	line( ctx, X( 296 ), Y( 154 ), X( 296 ) - lift, Y( 126 ) + lift * 0.3, P.ink, 2.5 );
	write( ctx, 'phone', X( 289 ), Y( 84 ), P.muted, size, 'right' );
	block( ctx, 'transformer', X( S.barrier ), Y( 40 ), 70 * s, 22 * s, P.ink, Math.min( size, 10.5 * s ) );
	write( ctx, texts.out, X( 226 ), Y( 24 ), P.c2, size );

	// the divider and the reference
	run( ctx, m, 244, 40, 244, 56 );
	run( ctx, m, 244, 104, 244, 150 );
	run( ctx, m, 244, 194, 244, 205 );
	circuit.resistor( ctx, X( 244 ), Y( 56 ), X( 244 ), Y( 104 ), 5 * s );
	circuit.resistor( ctx, X( 244 ), Y( 150 ), X( 244 ), Y( 194 ), 5 * s );
	run( ctx, m, 230, 162, 230, 127, 244, 127 );
	reference( ctx, X( 210 ), Y( 140 ), Y( 184 ), 8 * s, P.c4, smoothstep( 0, 2e-3, ik ), X( 230 ) );
	circle( ctx, X( 244 ), Y( 127 ), 3, P.c4 );
	write( ctx, texts.ref, X( 224 ), Y( 120 ), P.c4, size, 'right' );
	circuit.ground( ctx, X( 250 ), Y( 211 ), 9 * s );
	run( ctx, m, 250, 205, 250, 211 );
	write( ctx, 'reference', X( 200 ), Y( 175 ), P.muted, size, 'right' );

	// the LED and its resistor, then its light crossing to the phototransistor
	run( ctx, m, 178, 40, 178, 52 );
	run( ctx, m, 178, 84, 178, 98, 148, 98, 148, 104 );
	run( ctx, m, 148, 136, 148, 140, 210, 140 );
	circuit.resistor( ctx, X( 178 ), Y( 52 ), X( 178 ), Y( 84 ), 5 * s );
	for ( let i = 4; i >= 1; i -- ) {

		ctx.globalAlpha = bright * 0.12;
		circle( ctx, X( 148 ), Y( 120 ), ( 8 + i * 4.5 ) * s, P.c0 );

	}

	ctx.globalAlpha = 1;
	diode( ctx, X( 148 ), Y( 104 ), X( 148 ), Y( 136 ), 7 * s, P.c0, bright );
	for ( let i = 0; i < _photons.length; i ++ ) {

		const u = ( _photons[ i ] + time * 0.9 ) % 1, lane = ( i * 7 % _photons.length ) / _photons.length, py = Y( 110 + 20 * lane ), px = X( 139 ) - u * 18 * s;
		ctx.globalAlpha = bright * smoothstep( 0, 0.15, u ) * ( 1 - smoothstep( 0.8, 1, u ) ) * ( lane < bright + 0.1 ? 1 : 0.15 );
		circle( ctx, px, py, 2.2, shade( P.c0, 0.85 ) );

	}

	ctx.globalAlpha = 1;
	write( ctx, texts.led, X( 184 ), Y( 104 ), shade( P.c0, 0.7 ), size, 'left' );
	phototransistor( ctx, X( 108 ), Y( 120 ), 11 * s, smoothstep( 0, 80e-6, loop.ice ), P.c3 );
	run( ctx, m, 112, 105, 112, 66 );
	line( ctx, X( 104 ), Y( 66 ), X( 120 ), Y( 66 ), P.ink, 3 );
	write( ctx, 'supply', X( 100 ), Y( 66 ), P.muted, size, 'right' );
	run( ctx, m, 112, 135, 112, 165, 76, 165 );

	// the controller
	block( ctx, 'controller', X( 42 ), Y( 165 ), 68 * s, 44 * s, P.ink, Math.min( size, 12 * s ) );
	write( ctx, texts.fb, X( 42 ), Y( 200 ), P.c3, size );
	write( ctx, texts.f, X( 42 ), Y( 218 ), P.c1, size );

}

const SLOW = 1000, WINDOW = 5e-3, SAMPLES = 500;

/**
 * The measured average efficiency at a mains voltage, interpolated between the four voltages it was measured at.
 *
 * @param {number} vrms
 * @return {number}
 */
function measuredAt( vrms ) {

	const M = MEASURED_EFFICIENCY;
	if ( vrms <= M[ 0 ][ 0 ] ) return M[ 0 ][ 1 ];
	for ( let i = 1; i < M.length; i ++ ) if ( vrms <= M[ i ][ 0 ] ) return M[ i - 1 ][ 1 ] + ( M[ i ][ 1 ] - M[ i - 1 ][ 1 ] ) * ( vrms - M[ i - 1 ][ 0 ] ) / ( M[ i ][ 0 ] - M[ i - 1 ][ 0 ] );
	return M[ M.length - 1 ][ 1 ];

}

export const figures = [
	{
		id: 'fb-loop',
		title: 'Light across the gap',
		text: 'The divider halves the <span class="naz-c2">output</span> and the <span class="naz-c4">reference</span> compares the half with its own 2.495 volts, sinking more current the higher the output strays, so that the <span class="naz-c0">LED</span> in the optocoupler, fed from the output through its resistor, glows brighter or dimmer and its light crosses the isolation to a phototransistor that passes a share of that current into the controller\'s <span class="naz-c3">FB pin</span>, where more current means less power, and when the full load is switched on here the output sags, the LED goes dark almost at once, the controller jumps to full power and the output comes back, all slowed a thousand times in a model that steps the output capacitors, the reference and the optocoupler through time and feeds them the controller\'s cycles packet by packet, and that stays well above the 4.3 volts the board\'s maker requires and recovers well within the 20 milliseconds allowed, with the optocoupler\'s share of its LED current at these small currents taken as an assumed one half.',
		controls: [ 'segmented' ],
		build( container, segEl ) {

			const P = palette(), loop = new Loop( 0 ), steps = 16, h = 1 / 240 / SLOW / steps;
			const vout = new Float32Array( SAMPLES ), iload = new Float32Array( SAMPLES ), freq = new Float32Array( SAMPLES ), order = new Float32Array( SAMPLES );
			const plots = [ 0, 1, 2 ].map( () => ( { x: 0, y: 0, w: 0, h: 0 } ) ), box = { x: 0, y: 0, w: 0, h: 0 };
			const texts = {
				out: reading( 'output {0} V', 3 ), ref: reading( '{0} V', 3 ), led: reading( '{0} mA', 2 ), fb: reading( '{0} µA into FB', 1 ), f: reading( '{0} kHz', 1 ),
				dip: reading( 'lowest {0} V', 2 ), cursor: reading( '{0} V', 2 )
			};
			const labels = { out: '', ref: '', led: '', fb: '', f: '' };
			const state = { head: 0, filled: 0, next: 0, on: false, low: 9, stepped: false, time: 0 };
			const TRACES = [[ vout, 0, 4, 5.4, 'c2' ], [ iload, 1, 0, 2.5, 'ink' ], [ freq, 2, 0, 110, 'c1' ]];
			const across = [[ 0, '−5' ], [ 1e-3, '−4' ], [ 2e-3, '−3' ], [ 3e-3, '−2' ], [ 4e-3, '−1' ], [ 5e-3, '0' ]];

			/** Advances the loop and keeps a sample every ten microseconds. */
			function advance() {

				loop.step( h );
				const c = loop.circuit;
				if ( state.stepped ) state.low = Math.min( state.low, loop.output );
				if ( c.time >= state.next ) {

					state.next += WINDOW / SAMPLES;
					vout[ state.head ] = loop.output;
					iload[ state.head ] = loop.loadCurrent;
					freq[ state.head ] = loop.f / 1e3;
					state.head = ( state.head + 1 ) % SAMPLES;
					state.filled = Math.min( SAMPLES, state.filled + 1 );

				}

			}

			// a full window of history before the reader arrives
			while ( state.filled < SAMPLES ) advance();
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.6 : 1.75,
				animated: true,
				fixedStep: 1 / 240,
				label: 'The feedback path from the output through the reference and the optocoupler\'s light to the controller, beside the output voltage, the load current and the switching frequency over the last five milliseconds',
				params: { load: 0 },
				onParam( f, key, value ) {

					state.on = value === 1;
					loop.setLoad( state.on );
					state.stepped = state.on;
					state.low = 9;

				},
				step( f, dt ) {

					for ( let i = 0; i < steps; i ++ ) advance();
					state.time += dt;

				},
				draw( f, ctx ) {

					const wide = f.width >= 560, size = labelSize( 13 ), c = loop.circuit;
					labels.out = texts.out( loop.output );
					labels.ref = texts.ref( c.voltage[ loop.nodes.ref ] );
					labels.led = texts.led( loop.led * 1e3 );
					labels.fb = texts.fb( Math.max( 0, loop.feedback ) * 1e6 );
					labels.f = texts.f( loop.f / 1e3 );
					box.x = 0;
					box.y = 0;
					box.w = wide ? f.width * 0.5 : f.width;
					box.h = wide ? f.height - 50 : f.height * 0.42;
					drawPath( ctx, box, loop, state.time, labels, state.on );

					// the last five milliseconds
					const left = wide ? box.w + size * 3.6 : size * 3.6, top = wide ? size * 2.2 : box.h + size * 2.4, right = f.width - size * 1.2;
					const room = f.height - top - size * 3.6, gap = size * 2.6, ph = ( room - 2 * gap ) / 3;
					for ( let i = 0; i < 3; i ++ ) {

						const b = plots[ i ];
						b.x = left;
						b.w = right - left;
						b.h = ph;
						b.y = top + i * ( ph + gap );

					}

					axes( ctx, plots[ 0 ], { across, up: [[ 4, '4' ], [ 4.5, '4.5' ], [ 5, '5' ]], x: [ 0, WINDOW ], y: [ 4, 5.4 ], yName: 'output, volts', yColor: P.c2, numbers: false } );
					axes( ctx, plots[ 1 ], { across, up: [[ 0, '0' ], [ 1, '1' ], [ 2, '2' ]], x: [ 0, WINDOW ], y: [ 0, 2.5 ], yName: 'load, amperes', numbers: false } );
					axes( ctx, plots[ 2 ], { across, up: [[ 0, '0' ], [ 50, '50' ], [ 100, '100' ]], x: [ 0, WINDOW ], y: [ 0, 110 ], xName: 'milliseconds, slowed a thousand times', yName: 'switching frequency, kHz', yColor: P.c1 } );
					const b0 = plots[ 0 ], limit = b0.y + b0.h * ( 1 - 0.3 / 1.4 );
					line( ctx, b0.x, limit, b0.x + b0.w, limit, withAlpha( P.c5, 0.7 ), 1.5, [ 6, 5 ] );
					label( ctx, 'lowest allowed, 4.3 V', b0.x + 6, limit + size * 0.8, { color: P.c5, size: size * 0.9, weight: 400, align: 'left' } );
					for ( const [ values, i, lo, hi, color ] of TRACES ) {

						for ( let i = 0; i < SAMPLES; i ++ ) order[ i ] = values[ ( state.head + i ) % SAMPLES ];
						trace( ctx, order, 0, SAMPLES, SAMPLES, plots[ i ], lo, hi, P[ color ], 2 );

					}

					if ( state.stepped && state.low < 5 ) write( ctx, texts.dip( state.low ), b0.x + b0.w, b0.y - size * 0.9, P.c2, size, 'right' );

				}
			} );
			fig.segmented( segEl, 'load', [ 'No load', 'Full load, 2.1 A' ], { label: 'Load' } );
			return fig;

		}
	},
	{
		id: 'fb-limit',
		title: 'Past the rated current',
		text: 'Lower the <span class="naz-c4">load\'s resistance</span> and the current it draws rises at a steady 4.99 volts until the secondary is conducting for 0.425 of every cycle, which is the limit the controller holds by timing on its bias winding how long the core takes to empty, and from there on it lengthens the cycle instead, so that the <span class="naz-c2">output</span> keeps the same current while its voltage falls in proportion to the resistance, until near two volts the bias winding can no longer keep the controller\'s own supply above its 7.75 volt cut-off and the board stops and starts again, which the model shows against the flat line, the small bump and the knee the board\'s maker measured at each mains voltage.',
		controls: [ 'slider', 'segmented' ],
		build( container, sliderEl, segEl ) {

			const P = palette(), MAINS = [ 85, 115, 230, 265 ], KNEE = [ 2.26, 2.29, 2.35, 2.36 ], COUNT = 90, curves = [];
			const plot = { x: 0, y: 0, w: 0, h: 0 }, gauge = { x: 0, y: 0, w: 0, h: 0 }, op = { cycle: {} };
			const R_HIGH = 40, R_LOW = 0.7, resistance = ( t ) => R_HIGH * Math.pow( R_LOW / R_HIGH, t );
			const texts = { vi: reading( '{0} V, {1} A', 2, 2 ), r: reading( 'load {0} Ω', 2 ), ratio: reading( 'the secondary conducts for {0} of each cycle', 3 ) };
			let shown = - 1, input = - 1;

			/** The model's curve of output voltage against current at each mains voltage, worked out once. */
			function prepare() {

				if ( curves.length ) return;
				for ( const v of MAINS ) {

					const vb = bulk( v, 11 ).avg, kc = coreAt( v ), io = new Float32Array( COUNT ), vo = new Float32Array( COUNT );
					let n = 0;
					for ( let i = 0; i < COUNT; i ++ ) {

						settle( { vb, r: resistance( i / ( COUNT - 1 ) ), kc }, op );
						io[ i ] = op.io;
						vo[ i ] = op.vo;
						n = i + 1;
						if ( op.off ) break;

					}

					curves.push( { io, vo, n, vb, kc } );

				}

			}

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.62 : 1.75,
				label: 'Output voltage against load current, flat at five volts and then falling at a constant current, from the model and as the board\'s maker measured it',
				params: { r: 0.5, mains: 1 },
				draw( f, ctx ) {

					prepare();
					const wide = f.width >= 560, size = labelSize( 13 ), k = f.params.mains, C = curves[ k ], R = resistance( f.params.r );
					if ( shown !== f.params.r || input !== k ) {

						shown = f.params.r;
						input = k;
						settle( { vb: C.vb, r: R, kc: C.kc }, op );

					}

					plot.x = size * 3.4;
					plot.y = size * 2;
					plot.w = ( wide ? f.width * 0.64 : f.width ) - plot.x - size * 1.2;
					plot.h = f.height - plot.y - size * ( wide ? 3.6 : 14 );
					axes( ctx, plot, {
						across: [[ 0, '0' ], [ 0.5, '0.5' ], [ 1, '1' ], [ 1.5, '1.5' ], [ 2, '2' ], [ 2.5, '2.5' ]], up: [[ 0, '0' ], [ 1, '1' ], [ 2, '2' ], [ 3, '3' ], [ 4, '4' ], [ 5, '5' ], [ 6, '6' ]],
						x: [ 0, 2.6 ], y: [ 0, 6 ], xName: 'load current, amperes', yName: 'output, volts', yColor: P.c2
					} );
					const px = ( a ) => plot.x + plot.w * a / 2.6, py = ( v ) => plot.y + plot.h * ( 1 - v / 6 );

					// what the board's maker measured: flat at 5.03 V, a bump to 5.12 V near 2.2 A, and down to 1.8 V at the knee
					ctx.beginPath();
					ctx.moveTo( px( 0 ), py( 5.03 ) );
					ctx.lineTo( px( 2.1 ), py( 5.03 ) );
					ctx.lineTo( px( 2.2 ), py( 5.12 ) );
					ctx.lineTo( px( KNEE[ k ] ), py( 1.8 ) );
					ctx.setLineDash( [ 5, 5 ] );
					ctx.lineWidth = 1.5;
					ctx.strokeStyle = withAlpha( P.ink, 0.5 );
					ctx.stroke();
					ctx.setLineDash( [] );
					for ( const [ a, v ] of [[ 0, 5.03 ], [ 2.1, 5.03 ], [ 2.2, 5.12 ], [ KNEE[ k ], 1.8 ]] ) circle( ctx, px( a ), py( v ), 4, P.paper, P.ink, 1.5 );
					label( ctx, 'measured on the board', px( 0.15 ), py( 5.03 ) - size * 1.1, { color: P.muted, size, weight: 400, align: 'left' } );

					// the model
					ctx.beginPath();
					for ( let i = 0; i < C.n; i ++ ) i === 0 ? ctx.moveTo( px( C.io[ i ] ), py( C.vo[ i ] ) ) : ctx.lineTo( px( C.io[ i ] ), py( C.vo[ i ] ) );
					ctx.lineWidth = 2.5;
					ctx.strokeStyle = P.c2;
					ctx.stroke();
					const ox = px( op.io ), oy = py( op.vo );
					line( ctx, ox, oy, ox, plot.y + plot.h, withAlpha( P.c4, 0.5 ), 1.5 );
					circle( ctx, ox, oy, 6.5, op.off ? P.paper : P.c2, P.ink, 1.5 );
					const toRight = ox < plot.x + plot.w * 0.6;
					write( ctx, texts.vi( op.vo, op.io ), ox + ( toRight ? 11 : - 11 ), oy + ( oy < plot.y + plot.h * 0.3 ? size * 1.4 : - size * 1.2 ), P.c2, size, toRight ? 'left' : 'right' );

					// how long the secondary conducts in each cycle, against the controller's limit
					gauge.x = wide ? f.width * 0.64 + size * 1.5 : size * 1.2;
					gauge.w = f.width - gauge.x - size * 1.2;
					gauge.y = wide ? plot.y + size * 2 : plot.y + plot.h + size * 4.6;
					gauge.h = size * 1.3;
					const ratio = Math.min( 0.6, op.tdm * op.f );
					ctx.fillStyle = withAlpha( P.ink, 0.06 );
					ctx.fillRect( gauge.x, gauge.y, gauge.w, gauge.h );
					ctx.fillStyle = op.cc ? P.c5 : P.c2;
					ctx.fillRect( gauge.x, gauge.y, gauge.w * ratio / 0.6, gauge.h );
					const lx = gauge.x + gauge.w * FLY.dmag / 0.6;
					line( ctx, lx, gauge.y - 5, lx, gauge.y + gauge.h + 5, P.ink, 2 );
					label( ctx, 'limit 0.425', lx, gauge.y + gauge.h + size * 1.2, { color: P.text, size, weight: 400 } );
					const lines = wrap( ctx, texts.ratio( ratio ), gauge.w, size );
					for ( let i = 0; i < lines.length; i ++ ) label( ctx, lines[ i ], gauge.x, gauge.y - size * ( 0.9 + 1.3 * ( lines.length - 1 - i ) ), { color: P.muted, size, weight: 400, align: 'left', halo: 0 } );
					const state = op.off ? 'stopped: its supply is below 7.75 V, so it restarts' : op.cc ? 'holding the current' : 'holding the voltage';
					const by = gauge.y + gauge.h + size * 3.4;
					write( ctx, texts.r( R ), gauge.x, by, P.c4, size, 'left' );
					const sl = wrap( ctx, state, gauge.w, size );
					for ( let i = 0; i < sl.length; i ++ ) write( ctx, sl[ i ], gauge.x, by + size * 1.4 * ( i + 1 ), op.off ? P.c5 : P.text, size, 'left' );

				}
			} );
			fig.slider( sliderEl, 'r', {
				label: 'Load resistance',
				format: ( t ) => `${ resistance( t ).toFixed( 2 ) } ohms`,
				color: P.c4
			} );
			fig.segmented( segEl, 'mains', MAINS.map( ( v ) => `${ v } V` ), { label: 'Mains voltage' } );
			return fig;

		}
	},
	{
		id: 'fb-losses',
		title: 'Where the watts go',
		text: 'Of the power drawn from the mains the phone gets the <span class="naz-c2">output</span> at the bottom of the bar, and the rest is lost as heat part by part, most of it in the <span class="naz-c1">rectifiers</span>, whose 0.4 volts or so is large beside a five-volt output, then in the <span class="naz-c4">secondary winding</span>, the <span class="naz-c5">clamp</span> that soaks up the leakage spike, the <span class="naz-c3">input</span>\'s thermistor, bridge and filter and the output filter\'s capacitors, each worked out from the model\'s currents and the parts\' published resistances and voltages, while the board\'s maker publishes no core loss, so what the model cannot account for is shown as a <span class="naz-c0">remainder</span> sized at each mains voltage to make the average efficiency over a quarter, a half, three quarters and all of the rated load match the measured one, and assumed to grow with the peak current like a ferrite core\'s loss, which is an estimate and not a measurement.',
		controls: [ 'slider', 'slider' ],
		build( container, loadEl, mainsEl ) {

			const P = palette(), out = new Array( LOSSES.length ).fill( 0 ), bar = { x: 0, y: 0, w: 0, h: 0 }, eff = { x: 0, y: 0, w: 0, h: 0 };
			const COLORS = [ 'c3', '#8C8C8C', '#A8A8A8', '#6E6E6E', 'c5', '#BDBDBD', 'c4', 'c1', '#9A9A9A', 'c0' ];
			const labels = new Array( LOSSES.length ).fill( '' ), ys = new Float32Array( LOSSES.length ), mids = new Float32Array( LOSSES.length );
			const watts = reading( '{0} mW', 0 ), texts = { pin: reading( 'from the mains {0} W', 2 ), out: reading( 'to the phone {0} W', 2 ), eta: reading( 'efficiency {0} %', 1 ), avg: reading( 'measured average at this mains voltage {0} %', 1 ) };
			const curve = new Float32Array( 41 );
			let result = null, key = '', curveKey = - 1;

			/** Works out every loss at the chosen load and mains voltage, and the efficiency across the load. */
			function solve( f ) {

				const k = `${ f.params.load } ${ f.params.mains }`;
				if ( k === key ) return;
				key = k;
				const kc = coreAt( f.params.mains );
				result = losses( f.params.mains, f.params.load, kc, out );
				if ( curveKey !== f.params.mains ) {

					curveKey = f.params.mains;
					for ( let i = 0; i < curve.length; i ++ ) curve[ i ] = losses( f.params.mains, 0.05 + 2.05 * i / ( curve.length - 1 ), kc ).efficiency * 100;

				}

			}

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.62 : 1.75,
				label: 'A stacked bar of the power drawn from the mains, split into the power that reaches the phone and each loss, beside the efficiency against load',
				params: { load: 1.8, mains: 115 },
				draw( f, ctx ) {

					solve( f );
					const wide = f.width >= 560, size = labelSize( 13 ), top = 3, total = result.pin;
					bar.w = Math.min( 90, f.width * 0.14 );
					bar.x = size * 3.4;
					bar.y = size * 2.2;
					bar.h = ( wide ? f.height : f.height * 0.58 ) - bar.y - size * 2.6;
					const scale = bar.h / top, measured = measuredAt( f.params.mains );
					axes( ctx, { x: bar.x, y: bar.y, w: bar.w, h: bar.h }, { across: [], up: [[ 0, '0' ], [ 1, '1' ], [ 2, '2' ], [ 3, '3' ]], x: [ 0, 1 ], y: [ 0, top ], yName: 'watts lost as heat' } );

					// the bar, from the output at the bottom up through the losses
					let y = bar.y + bar.h;
					const seg = ( value, color, i, text, hatch ) => {

						const h = value * scale;
						ctx.fillStyle = color;
						ctx.fillRect( bar.x + 6, y - h, bar.w - 12, h );
						if ( hatch && h > 2 ) {

							ctx.save();
							ctx.beginPath();
							ctx.rect( bar.x + 6, y - h, bar.w - 12, h );
							ctx.clip();
							for ( let d = - bar.w; d < h + bar.w; d += 7 ) line( ctx, bar.x + 6, y - d, bar.x + bar.w - 6, y - d - ( bar.w - 12 ), withAlpha( P.ink, 0.25 ), 1 );
							ctx.restore();

						}

						ctx.lineWidth = 1;
						ctx.strokeStyle = P.paper;
						ctx.strokeRect( bar.x + 6, y - h, bar.w - 12, h );
						mids[ i ] = y - h / 2;
						labels[ i ] = text;
						y -= h;

					};

					for ( let i = 0; i < LOSSES.length; i ++ ) seg( out[ i ], COLORS[ i ].startsWith( 'c' ) ? withAlpha( P[ COLORS[ i ] ], i === 9 ? 0.55 : 0.85 ) : COLORS[ i ], i, `${ LOSSES[ i ] } ${ watts( out[ i ] * 1e3 ) }`, i === 9 );

					// the loss the measured average efficiency would leave at this output
					const implied = result.pout / Math.max( 0.5, measured ) - result.pout, iy = bar.y + bar.h - implied * scale;
					line( ctx, bar.x, iy, bar.x + bar.w, iy, P.ink, 2, [ 4, 3 ] );

					// names beside the bar, spread so that they never overlap, in the order of the bar
					const gap = size * 1.25, n = LOSSES.length, lx = bar.x + bar.w + size * 2.2;
					for ( let i = 0; i < n; i ++ ) ys[ i ] = Math.min( mids[ i ], i > 0 ? ys[ i - 1 ] - gap : bar.y + bar.h );
					for ( let i = n - 1; i >= 0; i -- ) ys[ i ] = Math.max( ys[ i ], i < n - 1 ? ys[ i + 1 ] + gap : bar.y - size * 0.6 );
					for ( let i = 0; i < n; i ++ ) {

						const c = COLORS[ i ].startsWith( 'c' ) ? shade( P[ COLORS[ i ] ], i === 9 ? 0.7 : 0.9 ) : P.text;
						line( ctx, bar.x + bar.w - 4, mids[ i ], lx - 4, ys[ i ], withAlpha( P.ink, 0.35 ), 1 );
						write( ctx, labels[ i ], lx, ys[ i ], c, size, 'left' );

					}

					// the efficiency
					const ex = wide ? f.width * 0.6 : f.width - size, align = wide ? 'left' : 'right';
					write( ctx, texts.out( result.pout ), ex, bar.y - size * 0.4, P.c2, size, align );
					write( ctx, texts.pin( total ), ex, bar.y + size * 1.1, P.text, size, align );
					write( ctx, texts.eta( result.efficiency * 100 ), ex, bar.y + size * 2.9, P.c2, labelSize( 18 ), align );
					const note = wrap( ctx, 'the dashed mark on the bar is the loss the measured average efficiency would leave', wide ? f.width - ex - size : f.width * 0.5, size );
					for ( let i = 0; i < note.length; i ++ ) write( ctx, note[ i ], ex, bar.y + size * ( 4.6 + 1.25 * i ), P.muted, size, align );
					eff.x = wide ? ex + size * 2.4 : size * 3.4;
					eff.y = bar.y + size * 9.4;
					eff.w = f.width - eff.x - size * 1.2;
					eff.h = ( wide ? f.height : f.height ) - eff.y - size * 3.6;
					if ( ! wide ) {

						eff.y = f.height * 0.58 + size * 4.6;
						eff.h = f.height - eff.y - size * 3.4;

					}

					axes( ctx, eff, { across: [[ 0, '0' ], [ 0.5, '0.5' ], [ 1, '1' ], [ 1.5, '1.5' ], [ 2, '2' ]], up: [[ 70, '70' ], [ 80, '80' ], [ 90, '90' ]], x: [ 0, 2.1 ], y: [ 65, 90 ], xName: 'load, amperes', yName: 'efficiency, %', yColor: P.c2 } );
					const my = eff.y + eff.h * ( 1 - ( measured * 100 - 65 ) / 25 );
					line( ctx, eff.x, my, eff.x + eff.w, my, withAlpha( P.ink, 0.5 ), 1.5, [ 5, 5 ] );
					const ml = wrap( ctx, texts.avg( measured * 100 ), eff.w, size );
					for ( let i = 0; i < ml.length; i ++ ) label( ctx, ml[ i ], eff.x + eff.w, my + size * ( 1 + 1.25 * i ), { color: P.muted, size, weight: 400, align: 'right' } );
					trace( ctx, curve, 0, curve.length, curve.length, { x: eff.x + eff.w * 0.05 / 2.1, y: eff.y, w: eff.w * 2.05 / 2.1, h: eff.h }, 65, 90, P.c2, 2.4 );
					const px = eff.x + eff.w * f.params.load / 2.1, py = eff.y + eff.h * ( 1 - ( result.efficiency * 100 - 65 ) / 25 );
					circle( ctx, px, py, 6, P.c2, P.ink, 1.5 );

				}
			} );
			fig.slider( loadEl, 'load', {
				label: 'Load',
				map: ( t ) => 0.1 + 2 * t,
				unmap: ( a ) => ( a - 0.1 ) / 2,
				format: ( t ) => `${ ( 0.1 + 2 * t ).toFixed( 2 ) } amperes`,
				color: P.c2
			} );
			fig.slider( mainsEl, 'mains', {
				label: 'Mains voltage',
				map: ( t ) => 85 + 180 * t,
				unmap: ( v ) => ( v - 85 ) / 180,
				format: ( t ) => `${ Math.round( 85 + 180 * t ) } volts`,
				color: P.c3
			} );
			return fig;

		}
	}
];
