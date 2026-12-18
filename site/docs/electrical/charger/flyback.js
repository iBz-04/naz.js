// Switching: the flyback converter at the heart of the charger, run as a live circuit of its real parts and slowed down a
// million times, so that one cycle of the transistor closing, the core filling with energy and the energy pouring out
// into the secondary can be watched, and then the controller choosing how often and how hard to switch as the load grows.
import { Figure, circle, circuit, label, labelSize, line, palette, reading, shade, smoothstep, withAlpha, write } from 'naz.js/explain';
import { Circuit } from 'naz.js/explain/sim';

// <model>
// --- the converter, from the board's published values ------------------------------------------------------------

/**
 * Every value the converter model uses, in SI units. Exact values are printed by the maker of the part; the comments say
 * where a value is derived, measured from a plotted curve or assumed.
 */
export const FLY = {
	// transformer T1
	lp: 560e-6, // primary (magnetising) inductance
	leak: 9e-6, // leakage inductance, typical
	damp: 2.2e3, // assumed: high-frequency loss in the windings, as a resistance across the leakage, set so that the ring after turn-off dies within about a microsecond as on the board's trace
	n: 13.66, // primary to secondary turns
	nAux: 3.9, // primary to bias turns
	rPri: 1.0, // primary winding resistance
	rSec: 0.025, // secondary winding resistance, the maximum the maker allows
	cDrain: 64e-12, // drain node capacitance, derived from the measured 844 kHz ring with 560 µH
	ring: 1.185e-6, // period of that ring, measured
	// switch Q1 and its sensing
	rds: 0.8, vth: 3, // on-resistance at 10 V and threshold, typical
	body: { forward: 1.3, at: 5 }, // body diode, the maximum forward voltage
	gate: 14, // the controller clamps its gate drive here
	rcs: 0.935, // R10 and R11 in parallel
	vcstMax: 0.773, vcstMin: 0.194, // current-sense thresholds
	blank: 235e-9, // leading-edge blanking
	delay: 76e-9, // about 50 ns inside the controller (its maker's approximation) and 26 ns turn-off delay of Q1
	lineComp: 1.27e3 / ( 3.9 * 105e3 * 25 ), // V added at the sense pin per volt of bulk: RLC / ( NPA RS1 KLC )
	// leakage clamp: R12, D4 and the D3 suppressor, whose breakdown is the middle of 133 to 153 V and whose slope is derived
	// from its clamping voltage of 193 V at 3.1 A
	r12: 49.9, vbr: 143, rz: ( 193 - 143 ) / 3.1, d4: { forward: 1.7, at: 1 },
	// input filter after the bridge
	c4: 6.8e-6, l1: 220e-6, rl1: 0.96,
	// secondary: two rectifiers in parallel, 0.42 V each at 10 A, with an ideal-diode slope assumed below that
	diode: { forward: 0.42, at: 20 },
	c8: 270e-6, esr: 0.012, l2: 1e-6, rl2: 0.01325, cer: 2e-6,
	// controller
	fMax: 100e3, fMin: 170, dmag: 0.425,
	vdd: 19, // the bias winding's rating
	run: 2e-3, wait: 95e-6, qg: 14e-9, // supply current running and waiting, and the gate charge of Q1
	// regulation: the TL431's reference and its divider (R21 and R19 above, R20 below)
	vref: 2.495, top: 42.2e3 + 49.9, bottom: 42.2e3
};

/** The output voltage the reference and its divider hold, 4.99 V. */
export const VREG = FLY.vref * ( 1 + FLY.top / FLY.bottom );

// the controller's law in constant-voltage regulation: its internal control voltage against the switching frequency and
// the sense threshold, with the feedback current that gives each control voltage, all nominal breakpoints
const LAW_V = [ 0.75, 1.3, 2.2, 3.55, 4.9, 5 ];
const LAW_F = [ 170, 3e3, 32e3, 32e3, 100e3, 100e3 ];
const LAW_I = [ 26e-6, 22.1e-6, 19.3e-6, 14.6e-6, 7.55e-6, 0.5e-6 ];

/**
 * Interpolates a table that rises or falls along `xs`, holding its end values beyond it.
 *
 * @param {Array<number>} xs
 * @param {Array<number>} ys
 * @param {number} x
 * @return {number}
 */
function table( xs, ys, x ) {

	const rising = xs[ xs.length - 1 ] > xs[ 0 ];
	if ( rising ? x <= xs[ 0 ] : x >= xs[ 0 ] ) return ys[ 0 ];
	for ( let i = 1; i < xs.length; i ++ ) {

		if ( rising ? x <= xs[ i ] : x >= xs[ i ] ) return ys[ i - 1 ] + ( ys[ i ] - ys[ i - 1 ] ) * ( x - xs[ i - 1 ] ) / ( xs[ i ] - xs[ i - 1 ] );

	}

	return ys[ ys.length - 1 ];

}

/**
 * The switching frequency the controller asks for at a control voltage.
 *
 * @param {number} vcl - V, 0.75 to 5.
 * @return {number} Hz.
 */
export const lawFrequency = ( vcl ) => table( LAW_V, LAW_F, vcl );

/**
 * The current-sense threshold at a control voltage: a quarter of the full value at light load, rising through the
 * amplitude-modulation range to the full value.
 *
 * @param {number} vcl - V.
 * @return {number} V.
 */
export const lawThreshold = ( vcl ) => vcl <= 2.2 ? FLY.vcstMin : vcl >= 3.55 ? FLY.vcstMax : FLY.vcstMin + ( FLY.vcstMax - FLY.vcstMin ) * ( vcl - 2.2 ) / 1.35;

/**
 * The control voltage that a feedback current makes inside the controller.
 *
 * @param {number} ifb - A into the FB pin.
 * @return {number} V.
 */
export const controlVoltage = ( ifb ) => table( LAW_I, LAW_V, ifb );

/**
 * The feedback current that gives a control voltage, the inverse of `controlVoltage`.
 *
 * @param {number} vcl
 * @return {number} A.
 */
export const feedbackCurrent = ( vcl ) => table( LAW_V, LAW_I, vcl );

/**
 * The peak primary current that a sense threshold gives at a bulk voltage: the threshold less the line compensation, over
 * the sense resistance, plus the rise during the delay before the switch opens, which the compensation is designed to
 * cancel.
 *
 * @param {number} vcst - V.
 * @param {number} vb - Bulk voltage, V.
 * @return {number} A.
 */
export const peakCurrent = ( vcst, vb ) => ( vcst - FLY.lineComp * vb ) / FLY.rcs + vb * FLY.delay / ( FLY.lp + FLY.leak );

/**
 * The controller's own power, drawn through the bias winding: its running current, which it is assumed to need in full from
 * 32 kHz up and in proportion below that, since it waits between widely spaced pulses, and the charge that drives the gate.
 *
 * @param {number} f - Hz.
 * @return {number} W.
 */
export const controllerPower = ( f ) => FLY.vdd * ( FLY.wait + ( FLY.run - FLY.wait ) * Math.min( 1, f / 32e3 ) + FLY.qg * f );

/** Power taken from the output by the reference, the LED's resistors and the divider at regulation, W (derived for 4.99 V). */
export const FEEDBACK_POWER = VREG * ( 1.25e-3 + VREG / ( FLY.top + FLY.bottom ) );

const _vf = FLY.diode.forward, _sat = FLY.diode.at / Math.expm1( _vf / 0.025852 );

/**
 * One switching cycle of the converter, worked out stroke by stroke: the on-time, the energy stored in the magnetising and
 * leakage inductance, the share the clamp takes while the leakage empties, and the secondary current falling to zero
 * through the rectifiers and the winding into the first output capacitor.
 *
 * @param {number} ipp - Peak primary current, A.
 * @param {number} vb - Bulk voltage, V.
 * @param {number} vo - Output voltage, V.
 * @param {number} drawn - Energy taken from the core in the cycle by the bias winding and by core loss, J.
 * @param {Object} out - Receives ton, tdm (s), is (peak secondary A), q (C), and energies stored, clamp, diode, copper, delivered (J).
 * @return {Object} `out`.
 */
export function stroke( ipp, vb, vo, drawn, out ) {

	const F = FLY, r = F.rPri + F.rds + F.rcs;
	out.ton = - ( F.lp + F.leak ) / r * Math.log( Math.max( 1e-6, 1 - ipp * r / vb ) );
	out.stored = 0.5 * F.lp * ipp * ipp;
	out.conduction = ipp * ipp * r * out.ton / 3;
	const vr = F.n * ( vo + _vf ), vc = F.vbr + F.d4.forward + 0.5 * ipp * ( F.r12 + F.rz );
	out.clamp = 0.5 * F.leak * ipp * ipp * vc / Math.max( 1, vc - vr );
	const into = Math.max( 0, out.stored - ( out.clamp - 0.5 * F.leak * ipp * ipp ) - drawn );
	// the secondary current falls from its peak as the output, the rectifiers and the winding oppose it
	const ls = F.lp / ( F.n * F.n );
	let i = F.n * Math.sqrt( 2 * into / F.lp ), t = 0, q = 0, ed = 0, ec = 0;
	out.is = i;
	const h = i * ls / ( vo + 0.6 ) / 40;
	while ( i > 0 && t < 1e-3 ) {

		const vd = 0.025852 * Math.log1p( i / _sat ), di = h * ( vo + vd + i * F.rSec ) / ls;
		const last = di >= i, step = last ? h * i / di : h, im = last ? 0.5 * i : i - 0.5 * di;
		q += im * step;
		ed += im * vd * step;
		ec += im * im * F.rSec * step;
		t += step;
		i = last ? 0 : i - di;

	}

	out.tdm = t;
	out.q = q;
	out.diode = ed;
	out.copper = ec;
	out.delivered = into - ed - ec;
	return out;

}

const _s = {};

/**
 * The converter settled at a load: the control voltage at which energy per cycle times frequency meets what the output
 * needs, or, past the current limit, the lower output voltage at which the controller's demagnetising limit holds.
 *
 * @param {Object} o
 * @param {number} o.vb - Bulk voltage, V.
 * @param {number} o.r - Load resistance, Ω; Infinity for no load.
 * @param {number} [o.kc=0] - Core loss per cycle at 1 A peak, J; scaled by the peak current to the power 2.5.
 * @param {Object} [out]
 * @return {{vo: number, io: number, f: number, vcl: number, vcst: number, ipp: number, ton: number, tdm: number, is: number, cc: boolean, off: boolean, cycle: Object}}
 */
export function settle( { vb, r, kc = 0 }, out = { cycle: {} } ) {

	const F = FLY;
	// what the cycle at a control voltage delivers, less what the output side needs
	const surplus = ( vcl, vo ) => {

		const f = lawFrequency( vcl ), ipp = peakCurrent( lawThreshold( vcl ), vb );
		stroke( ipp, vb, vo, kc * Math.pow( ipp, 2.5 ) + controllerPower( f ) / f, _s );
		const io = vo / r, ripple = Math.max( 0, _s.is * _s.is * _s.tdm * f / 3 - io * io );
		return f * _s.delivered - ( vo * io + FEEDBACK_POWER + io * io * F.rl2 + ripple * F.esr );

	};

	let lo = 0.75, hi = 4.9;
	out.cc = out.off = false;
	if ( surplus( hi, VREG ) >= 0 ) {

		for ( let k = 0; k < 32; k ++ ) {

			const m = ( lo + hi ) / 2;
			if ( surplus( m, VREG ) > 0 ) hi = m;
			else lo = m;

		}

		out.vcl = ( lo + hi ) / 2;
		out.vo = VREG;
		out.f = lawFrequency( out.vcl );

	} else out.vcl = 4.9;

	out.vcst = lawThreshold( out.vcl );
	out.ipp = peakCurrent( out.vcst, vb );
	if ( out.vcl >= 4.9 || out.f * stroke( out.ipp, vb, VREG, 0, _s ).tdm > F.dmag ) {

		// constant current: the period stretches so that the secondary conducts for 0.425 of it, and the voltage falls
		out.cc = true;
		const cc = ( vo ) => {

			stroke( out.ipp, vb, vo, 0, _s );
			let f = Math.min( F.fMax, F.dmag / _s.tdm );
			for ( let k = 0; k < 3; k ++ ) {

				stroke( out.ipp, vb, vo, kc * Math.pow( out.ipp, 2.5 ) + controllerPower( f ) / f, _s );
				f = Math.min( F.fMax, F.dmag / _s.tdm );

			}

			const io = vo / r;
			return { f, s: f * _s.delivered - ( vo * io + FEEDBACK_POWER * vo / VREG + io * io * F.rl2 ) };

		};

		let a = 0.05, b = VREG;
		for ( let k = 0; k < 32; k ++ ) {

			const m = ( a + b ) / 2;
			if ( cc( m ).s > 0 ) a = m;
			else b = m;

		}

		out.vo = ( a + b ) / 2;
		out.f = cc( out.vo ).f;
		out.vcl = 5;
		// the bias winding can no longer hold the controller's supply above its 7.75 V turn-off, so the board stops and retries
		out.off = ( out.vo + 0.35 ) * F.n / F.nAux - 0.7 < 7.75;

	}

	out.io = out.vo / r;
	stroke( out.ipp, vb, out.vo, kc * Math.pow( out.ipp, 2.5 ) + controllerPower( out.f ) / out.f, out.cycle );
	out.ton = out.cycle.ton;
	out.tdm = out.cycle.tdm;
	out.is = out.cycle.is;
	return out;

}

/**
 * The flyback converter as a circuit of its parts, with the controller that drives it: the bulk capacitor fed through the
 * filter inductor, the primary with its resistance and leakage, the transformer with its magnetising inductance and turns
 * ratio, the drain capacitance, the switch with its on-resistance and body diode over the sense resistor, the leakage
 * clamp, the secondary winding and rectifiers, the two output capacitors with their resistance and the inductor between
 * them, and the load. The controller closes the switch at a valley of the drain's ring once the period it wants has
 * passed and opens it when the sense voltage reaches its threshold.
 */
export class Flyback {

	/**
	 * @param {Object} [o]
	 * @param {number} [o.vb=155] - Bulk voltage, V.
	 * @param {number} [o.load=1.8] - Load current at 4.99 V, A.
	 */
	constructor( { vb = 155, load = 1.8 } = {} ) {

		this.state = { on: false, offAt: - 1, tOn: - 1, tOff: - 1, demag: false, seen: false, ringing: false, prev: vb, slope: 0, debt: 0 };
		/** The last complete cycle: period, on-time, demagnetising time, peak primary and secondary current, drain voltage at turn-on. */
		this.last = { period: 0, ton: 0, tdm: 0, ipk: 0, ispk: 0, valley: 0, spike: 0, plateau: 0 };
		this._run = { ipk: 0, ispk: 0, spike: 0, ton: 0, tdm: 0, plateau: 0 };
		this.set( vb, load );

	}

	/**
	 * Sets the operating point and starts the circuit from it, with its capacitors charged and its output inductor carrying
	 * the load: the bulk voltage, the load, and the period and threshold the controller settles at for them.
	 *
	 * @param {number} vb - V.
	 * @param {number} load - A at 4.99 V.
	 * @param {number} [kc=0] - Core loss coefficient, as for `settle`.
	 */
	set( vb, load, kc = 0 ) {

		const op = settle( { vb, r: VREG / load, kc } ), F = FLY;
		this.vb = vb;
		this.load = load;
		this.op = op;
		this.period = 1 / op.f;
		this.vcst = op.vcst;
		const c = this.circuit = new Circuit( { nodes: 32, elements: 48 } );
		const n = this.nodes = {};
		for ( const k of [ 'line', 'l1', 'bulk', 'p', 'x', 'd', 'cs', 'gs', 'g', 'k1', 'k2', 'k3', 's', 'a', 'o1', 'e1', 'm', 'out', 'e2' ] ) n[ k ] = c.node();
		const e = this.elements = {};
		e.line = c.voltageSource( n.line, 0, vb );
		e.rl1 = c.resistor( n.line, n.l1, F.rl1 );
		e.l1 = c.inductor( n.l1, n.bulk, F.l1, VREG * load / 0.8 / vb );
		e.bulk = c.capacitor( n.bulk, 0, F.c4, vb );
		e.rPri = c.resistor( n.bulk, n.p, F.rPri );
		e.leak = c.inductor( n.p, n.x, F.leak );
		e.damp = c.resistor( n.p, n.x, F.damp );
		e.xfmr = c.transformer( n.x, n.d, 0, n.s, { ratio: F.n, magnetising: F.lp } );
		e.lm = c.inner[ e.xfmr ];
		e.cd = c.capacitor( n.d, 0, F.cDrain, vb );
		e.q = c.mosfet( n.d, n.cs, n.g, { threshold: F.vth, on: F.rds, sharpness: 0.1, body: F.body } );
		e.rcs = c.resistor( n.cs, 0, F.rcs );
		// the gate is switched to the drive voltage and pulled down when released
		e.drive = c.voltageSource( n.gs, 0, F.gate );
		e.sw = c.switch( n.gs, n.g, false, { on: 1 } );
		e.pull = c.resistor( n.g, 0, 1e4 );
		e.r12 = c.resistor( n.d, n.k1, F.r12 );
		e.d4 = c.diode( n.k1, n.k2, F.d4 );
		e.tvs = c.diode( n.k2, n.k3, { forward: 0.7, at: 1e-3, series: F.rz } );
		e.vbr = c.voltageSource( n.k3, n.bulk, F.vbr - 0.7 );
		e.rs = c.resistor( n.s, n.a, F.rSec );
		e.dio = c.diode( n.a, n.o1, F.diode );
		e.esr8 = c.resistor( n.o1, n.e1, F.esr );
		e.c8 = c.capacitor( n.e1, 0, F.c8, VREG );
		e.rl2 = c.resistor( n.o1, n.m, F.rl2 );
		e.l2 = c.inductor( n.m, n.out, F.l2, load );
		e.esr10 = c.resistor( n.out, n.e2, F.esr );
		e.c10 = c.capacitor( n.e2, 0, F.c8, VREG );
		e.cer = c.capacitor( n.out, 0, F.cer, VREG );
		e.load = c.resistor( n.out, 0, VREG / load );
		const s = this.state, L = this.last;
		L.period = L.ton = L.tdm = L.ipk = L.ispk = L.valley = L.spike = L.plateau = 0;
		s.on = false;
		s.tOn = s.tOff = s.offAt = - 1;
		s.demag = s.ringing = false;
		s.debt = 0;
		s.prev = vb;
		this.turnOn();

	}

	/** Closes the switch and starts a cycle. */
	turnOn() {

		const c = this.circuit, s = this.state, r = this._run, L = this.last;
		if ( s.tOn >= 0 ) {

			L.period = c.time - s.tOn;
			L.ton = r.ton;
			L.tdm = r.tdm;
			L.ipk = r.ipk;
			L.ispk = r.ispk;
			L.spike = r.spike;
			L.plateau = r.plateau;
			L.valley = c.voltage[ this.nodes.d ];
			s.debt += L.period - this.period;

		}

		c.setSwitch( this.elements.sw, true );
		s.on = true;
		s.tOn = c.time;
		s.offAt = - 1;
		s.ringing = false;
		r.ipk = r.ispk = r.spike = r.plateau = 0;

	}

	/**
	 * Advances the circuit and its controller.
	 *
	 * @param {number} h - s; 5 ns resolves the ring and the clamp.
	 */
	step( h ) {

		const c = this.circuit, F = FLY, e = this.elements, n = this.nodes, s = this.state, r = this._run, t = c.time, vd = c.voltage[ n.d ];
		if ( s.on ) {

			const vcs = c.voltage[ n.cs ] + F.lineComp * c.voltage[ n.bulk ];
			if ( s.offAt < 0 && t - s.tOn > F.blank && vcs >= this.vcst ) s.offAt = t + F.delay;
			if ( s.offAt >= 0 && t >= s.offAt ) {

				c.setSwitch( e.sw, false );
				s.on = false;
				s.tOff = t;
				r.ton = t - s.tOn;
				s.demag = true;
				s.seen = false;

			}

		} else if ( s.tOff >= 0 ) {

			const is = c.current[ e.dio ];
			if ( s.demag ) {

				if ( is > 0.05 ) s.seen = true;
				if ( t - s.tOff > 2e-6 && t - s.tOff < 2.25e-6 ) r.plateau = vd;
				if ( s.seen && is < 1e-3 ) {

					s.demag = false;
					s.ringing = true;
					r.tdm = t - s.tOff;
					s.slope = 0;

				}

			} else if ( s.ringing ) {

				// a valley is where the falling drain turns to rise; the controller takes the first one after the period it
				// wants, or the one before when it has been running long, so that on average it keeps that period
				const dv = vd - s.prev, since = t - s.tOn;
				if ( s.slope < 0 && dv >= 0 && since + s.debt >= this.period - F.ring / 2 ) this.turnOn();
				else if ( since >= this.period + 2 * F.ring ) this.turnOn();
				s.slope = dv;

			}

		}

		s.prev = vd;
		c.step( h );
		r.ipk = Math.max( r.ipk, c.current[ e.leak ] + c.current[ e.damp ] );
		r.ispk = Math.max( r.ispk, c.current[ e.dio ] );
		r.spike = Math.max( r.spike, c.voltage[ n.d ] );

	}

	/** @return {number} Drain voltage, V. */
	get drain() {

		return this.circuit.voltage[ this.nodes.d ];

	}

	/** @return {number} Primary current, A. */
	get primary() {

		return this.circuit.current[ this.elements.leak ] + this.circuit.current[ this.elements.damp ];

	}

	/** @return {number} Secondary current through the rectifiers, A. */
	get secondary() {

		return this.circuit.current[ this.elements.dio ];

	}

	/** @return {number} Energy in the core's magnetising inductance, J. */
	get energy() {

		const i = this.circuit.current[ this.elements.lm ];
		return 0.5 * FLY.lp * i * i;

	}

	/** @return {number} Output voltage, V. */
	get output() {

		return this.circuit.voltage[ this.nodes.out ];

	}

	/** @return {boolean} Whether the switch is closed. */
	get closed() {

		return this.state.on;

	}

}

// --- the mains side and the losses ----------------------------------------------------------------------------------------

/**
 * The bulk capacitors charged from the bridge: C3 and C4 together, filled near each peak of the mains through the
 * thermistor, the fuse and two of the bridge's diodes, and drawn down between peaks by the converter's constant power. The
 * thermistor's resistance at its running current is assumed to fall as one over the current through its published 2 Ω at
 * 0.5 A and 1 Ω at 1 A, held below its cold 10 Ω.
 *
 * @param {number} vrms - Mains voltage, V.
 * @param {number} p - Power the converter draws, W.
 * @return {{avg: number, min: number, max: number, rms: number, mean: number, ntc: number}} Bulk voltages, the rms and mean of the mains current and the thermistor's resistance.
 */
export function bulk( vrms, p ) {

	const hz = vrms < 160 ? 60 : 50, w = 2 * Math.PI * hz, peak = vrms * Math.SQRT2, C = 2 * FLY.c4, h = 2e-5, drop = 1.8;
	let ntc = 10, out = null;
	for ( let pass = 0; pass < 2; pass ++ ) {

		const R = ntc + 0.029;
		let v = peak - drop, sum = 0, sum2 = 0, sv = 0, lo = Infinity, hi = 0, count = 0;
		const cycles = 4, steps = Math.round( cycles / hz / h );
		for ( let k = 0; k < steps; k ++ ) {

			const line = Math.abs( peak * Math.sin( w * k * h ) ), i = Math.max( 0, ( line - drop - v ) / R );
			v += h * ( i - p / Math.max( 10, v ) ) / C;
			if ( k * h >= ( cycles - 2 ) / hz ) {

				sum += i;
				sum2 += i * i;
				sv += v;
				lo = Math.min( lo, v );
				hi = Math.max( hi, v );
				count ++;

			}

		}

		out = { avg: sv / count, min: lo, max: hi, rms: Math.sqrt( sum2 / count ), mean: sum / count, ntc };
		ntc = Math.min( 10, 1 / Math.max( 0.1, out.rms ) );

	}

	return out;

}

/** The names of the losses in the order they are stacked, from the mains to the output. */
export const LOSSES = [ 'input', 'primary winding', 'sense resistor', 'transistor', 'clamp', 'controller', 'secondary winding', 'rectifiers', 'output filter', 'core and the rest' ];

/**
 * Every loss in the charger at a load and a mains voltage, from the settled converter and the bulk capacitors.
 *
 * @param {number} vrms - Mains voltage, V.
 * @param {number} io - Load current, A; held at 4.99 V.
 * @param {number} kc - Core loss coefficient, J at 1 A peak.
 * @param {Array<number>} [out] - Receives the losses in watts, in the order of `LOSSES`.
 * @param {Object} [given] - The bulk capacitors' state from `bulk`, when it is already known.
 * @return {{losses: Array<number>, pout: number, pin: number, efficiency: number, op: Object, bulk: Object}}
 */
export function losses( vrms, io, kc, out = new Array( LOSSES.length ).fill( 0 ), given = null ) {

	const F = FLY;
	let b = given || bulk( vrms, io * VREG / 0.8 + 0.02 ), op = null, pin = 0;
	for ( let pass = given ? 1 : 0; pass < 2; pass ++ ) {

		op = settle( { vb: b.avg, r: io > 0 ? VREG / io : Infinity, kc } );
		const c = op.cycle, f = op.f, valley = Math.max( 0, b.avg - F.n * ( op.vo + 0.35 ) );
		pin = f * ( c.stored + 0.5 * F.leak * op.ipp * op.ipp + c.conduction + 0.5 * F.cDrain * valley * valley );
		if ( pass === 0 ) b = bulk( vrms, pin );

	}

	const c = op.cycle, f = op.f, rms2 = op.ipp * op.ipp * c.ton * f / 3, valley = Math.max( 0, b.avg - F.n * ( op.vo + 0.35 ) );
	const sec2 = op.is * op.is * c.tdm * f / 3;
	out[ 0 ] = 2 * 0.9 * b.mean + b.rms * b.rms * ( b.ntc + 0.029 ) + ( pin / b.avg ) ** 2 * F.rl1;
	out[ 1 ] = rms2 * F.rPri;
	out[ 2 ] = rms2 * F.rcs;
	out[ 3 ] = rms2 * F.rds + 0.5 * F.cDrain * valley * valley * f;
	out[ 4 ] = c.clamp * f;
	out[ 5 ] = controllerPower( f ) + FEEDBACK_POWER;
	out[ 6 ] = c.copper * f;
	out[ 7 ] = c.diode * f;
	out[ 8 ] = op.io * op.io * F.rl2 + Math.max( 0, sec2 - op.io * op.io ) * F.esr;
	out[ 9 ] = kc * Math.pow( op.ipp, 2.5 ) * f;
	const pout = op.vo * op.io;
	let total = pout;
	for ( const l of out ) total += l;
	return { losses: out, pout, pin: total, efficiency: total > 0 ? pout / total : 0, op, bulk: b };

}

/** The measured average efficiency over a quarter, half, three quarters and all of the 2.1 A load, against mains voltage. */
export const MEASURED_EFFICIENCY = [[ 85, 0.794 ], [ 115, 0.809 ], [ 230, 0.812 ], [ 265, 0.809 ]];

/**
 * The core loss coefficient at which the model's average efficiency over the four loads matches the measured one at a
 * mains voltage. Nothing else in the model is fitted, so this coefficient carries everything the model leaves out.
 *
 * @param {number} vrms
 * @param {number} target - The measured average efficiency.
 * @return {number} J at 1 A peak.
 */
export function fitCore( vrms, target ) {

	// the bulk capacitors hardly notice the small change in input power that the fit makes, so they are worked out once
	const loads = [ 0.25, 0.5, 0.75, 1 ].map( ( k ) => 2.1 * k ), states = loads.map( ( io ) => losses( vrms, io, 4e-6 ).bulk ), out = new Array( LOSSES.length );
	const average = ( kc ) => {

		let sum = 0;
		for ( let i = 0; i < 4; i ++ ) sum += losses( vrms, loads[ i ], kc, out, states[ i ] ).efficiency;
		return sum / 4;

	};

	let lo = 0, hi = 40e-6;
	for ( let k = 0; k < 22; k ++ ) {

		const m = ( lo + hi ) / 2;
		if ( average( m ) > target ) lo = m;
		else hi = m;

	}

	return ( lo + hi ) / 2;

}

let _cores = null;

/**
 * The fitted core loss coefficient at a mains voltage, interpolated between the four measured voltages.
 *
 * @param {number} vrms
 * @return {number}
 */
export function coreAt( vrms ) {

	if ( _cores === null ) _cores = MEASURED_EFFICIENCY.map( ( [ v, eta ] ) => fitCore( v, eta ) );
	return table( MEASURED_EFFICIENCY.map( ( m ) => m[ 0 ] ), _cores, vrms );

}
// </model>

// --- drawing ---------------------------------------------------------------------------------------------------------------

/**
 * A box for a plot with its axes: lines along the left and the bottom, a faint line, a tick and a number at each division,
 * and the name of each axis.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} b
 * @param {Object} o
 * @param {Array<Array>} o.across - [ value, text ] of each division along the bottom.
 * @param {Array<Array>} o.up - [ value, text ] of each division up the side.
 * @param {Array<number>} o.x - The range along the bottom, [ from, to ].
 * @param {Array<number>} o.y - The range up the side.
 * @param {string} [o.xName]
 * @param {string} [o.yName]
 * @param {string} [o.yColor] - Colour of the name up the side.
 * @param {boolean} [o.numbers=true] - Write the numbers along the bottom.
 */
export function axes( ctx, b, { across, up, x, y, xName = '', yName = '', yColor, numbers = true } ) {

	const P = palette(), size = labelSize( 13 ), ink = withAlpha( P.ink, 0.45 ), faint = withAlpha( P.ink, 0.08 );
	for ( const [ v, text ] of across ) {

		const px = b.x + b.w * ( v - x[ 0 ] ) / ( x[ 1 ] - x[ 0 ] );
		if ( v !== x[ 0 ] ) line( ctx, px, b.y, px, b.y + b.h, faint, 1 );
		line( ctx, px, b.y + b.h, px, b.y + b.h + 4, ink, 1 );
		if ( numbers ) label( ctx, text, px, b.y + b.h + size * 0.95, { color: P.muted, size, weight: 400, halo: 0 } );

	}

	for ( const [ v, text ] of up ) {

		const py = b.y + b.h - b.h * ( v - y[ 0 ] ) / ( y[ 1 ] - y[ 0 ] );
		if ( v !== y[ 0 ] ) line( ctx, b.x, py, b.x + b.w, py, faint, 1 );
		line( ctx, b.x - 4, py, b.x, py, ink, 1 );
		label( ctx, text, b.x - 7, py, { color: P.muted, size, weight: 400, halo: 0, align: 'right' } );

	}

	line( ctx, b.x, b.y, b.x, b.y + b.h, ink, 1 );
	line( ctx, b.x, b.y + b.h, b.x + b.w, b.y + b.h, ink, 1 );
	if ( xName ) label( ctx, xName, b.x + b.w, b.y + b.h + size * ( numbers ? 2.25 : 1.1 ), { color: P.muted, size, weight: 400, halo: 0, align: 'right' } );
	if ( yName ) label( ctx, yName, b.x, b.y - size * 0.9, { color: yColor || P.muted, size, weight: yColor ? 500 : 400, halo: 0, align: 'left' } );

}

/**
 * Samples laid evenly across a plot box, as a line; values outside the range are held at its edges.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {ArrayLike<number>} values
 * @param {number} from - First sample drawn.
 * @param {number} to - One past the last.
 * @param {number} slots - Samples across the whole box.
 * @param {{x: number, y: number, w: number, h: number}} b
 * @param {number} min
 * @param {number} max
 * @param {string} color
 * @param {number} [width=2]
 */
export function trace( ctx, values, from, to, slots, b, min, max, color, width = 2 ) {

	if ( to - from < 2 ) return;
	ctx.beginPath();
	for ( let i = from; i < to; i ++ ) {

		const v = Math.max( min, Math.min( max, values[ i ] ) ), x = b.x + b.w * i / ( slots - 1 ), y = b.y + b.h - b.h * ( v - min ) / ( max - min );
		i === from ? ctx.moveTo( x, y ) : ctx.lineTo( x, y );

	}

	ctx.lineJoin = 'round';
	ctx.lineWidth = width;
	ctx.strokeStyle = color;
	ctx.stroke();

}

/**
 * A diode as drawn in a circuit diagram, a triangle pointing the way current passes and a bar across its tip, between two
 * points, lit from inside while it conducts.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0 - Anode end.
 * @param {number} y0
 * @param {number} x1 - Cathode end.
 * @param {number} y1
 * @param {number} size - Half the width of the triangle, px.
 * @param {string} color - Its colour while it conducts.
 * @param {number} [lit=0] - 0 to 1.
 */
export function diode( ctx, x0, y0, x1, y1, size, color, lit = 0 ) {

	const P = palette(), dx = x1 - x0, dy = y1 - y0, l = Math.hypot( dx, dy ), ux = dx / l, uy = dy / l, mx = ( x0 + x1 ) / 2, my = ( y0 + y1 ) / 2;
	const bx = mx - ux * size * 0.85, by = my - uy * size * 0.85, tx = mx + ux * size * 0.85, ty = my + uy * size * 0.85;
	line( ctx, x0, y0, bx, by, P.ink, 2.5 );
	line( ctx, tx, ty, x1, y1, P.ink, 2.5 );
	ctx.beginPath();
	ctx.moveTo( bx - uy * size, by + ux * size );
	ctx.lineTo( bx + uy * size, by - ux * size );
	ctx.lineTo( tx, ty );
	ctx.closePath();
	ctx.fillStyle = P.paper;
	ctx.fill();
	if ( lit > 0.01 ) {

		ctx.globalAlpha *= lit;
		ctx.fillStyle = color;
		ctx.fill();
		ctx.globalAlpha /= lit;

	}

	ctx.lineJoin = 'round';
	ctx.lineWidth = 2;
	ctx.strokeStyle = P.ink;
	ctx.stroke();
	line( ctx, tx - uy * size, ty + ux * size, tx + uy * size, ty - ux * size, P.ink, 2.5 );

}

/**
 * A winding drawn as a row of half loops standing upright, bulging towards one side.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y0 - Top.
 * @param {number} y1 - Bottom.
 * @param {number} loops
 * @param {number} side - 1 bulges to the right, -1 to the left.
 * @param {string} [color]
 */
export function winding( ctx, x, y0, y1, loops, side, color = palette().ink ) {

	const r = ( y1 - y0 ) / loops / 2;
	ctx.beginPath();
	ctx.moveTo( x, y0 );
	for ( let i = 0; i < loops; i ++ ) ctx.arc( x, y0 + r * ( 2 * i + 1 ), r, - Math.PI / 2, Math.PI / 2, side < 0 );
	ctx.lineJoin = 'round';
	ctx.lineWidth = 2.6;
	ctx.strokeStyle = color;
	ctx.stroke();

}

/**
 * A rounded box with a name in it, standing for a part drawn as a block.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x - Centre.
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {string} [color]
 * @param {number} [size]
 */
export function block( ctx, text, x, y, w, h, color = palette().ink, size = labelSize( 13 ) ) {

	const P = palette();
	ctx.beginPath();
	ctx.roundRect( x - w / 2, y - h / 2, w, h, Math.min( 6, h * 0.25 ) );
	ctx.fillStyle = P.paper;
	ctx.fill();
	ctx.lineWidth = 1.6;
	ctx.strokeStyle = color;
	ctx.stroke();
	write( ctx, text, x, y + 0.5, color, size );

}

/**
 * Lays a list of [ u, v ] points of a drawing designed in its own units onto the figure.
 *
 * @param {Array<number>} design - Flat u, v pairs.
 * @param {Float32Array} out - Receives x, y pairs.
 * @param {{x: number, y: number, s: number}} m - Where the drawing's origin goes and pixels per unit.
 * @return {Float32Array} `out`.
 */
function lay( design, out, m ) {

	for ( let i = 0; i < design.length; i += 2 ) {

		out[ i ] = m.x + design[ i ] * m.s;
		out[ i + 1 ] = m.y + design[ i + 1 ] * m.s;

	}

	return out;

}

// the power stage as a diagram, in its own units: 340 across and 250 down
const STAGE = { w: 340, h: 250, top: 40, bottom: 214, bulk: 60, clamp: 112, primary: 156, core: 169, secondary: 182, diode: 225, cap: 262, load: 312 };
const PATHS = {
	primary: [ 60, 118, 60, 40, 156, 40, 156, 214, 60, 214, 60, 136 ],
	clamp: [ 156, 130, 112, 130, 112, 40, 156, 40 ],
	secondary: [ 182, 58, 182, 40, 312, 40, 312, 214, 182, 214, 182, 112 ]
};
const _paths = { primary: new Float32Array( 12 ), clamp: new Float32Array( 8 ), secondary: new Float32Array( 12 ) };
const _wire = new Float32Array( 12 );

/**
 * Draws a run of wire given in the diagram's units.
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

/**
 * The flyback's power stage as a circuit diagram, lit by what the circuit is doing: charge moving in the primary, the clamp
 * and the secondary at speeds that follow their currents, the switch open or closed, the core glowing with the energy it
 * holds and the rectifiers and clamp lit while they conduct.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number}} box - Where the diagram goes.
 * @param {Object} o
 * @param {Flyback} o.model
 * @param {{primary: number, clamp: number, secondary: number}} o.phase - How far the charge has moved in each loop, px.
 * @param {string} o.bulkText
 * @param {string} o.energyText
 * @param {string} o.outText
 * @param {string} o.loadText
 */
function drawStage( ctx, box, { model, phase, bulkText, energyText, outText, loadText } ) {

	const P = palette(), S = STAGE, s = Math.min( box.w / S.w, box.h / S.h ), m = { x: box.x + ( box.w - S.w * s ) / 2, y: box.y + ( box.h - S.h * s ) / 2, s };
	const X = ( u ) => m.x + u * s, Y = ( v ) => m.y + v * s, size = labelSize( 13 ), c = model.circuit, e = model.elements;
	const ip = model.primary, is = model.secondary, ic = c.current[ e.d4 ], fill = Math.min( 1, model.energy / ( 0.5 * FLY.lp * 0.83 * 0.83 ) );

	// the core, glowing with the energy it holds
	ctx.beginPath();
	ctx.roundRect( X( S.core - 9 ), Y( 48 ), 18 * s, 76 * s, 4 * s );
	ctx.fillStyle = withAlpha( P.c0, 0.08 + 0.62 * fill );
	ctx.fill();
	line( ctx, X( S.core - 3 ), Y( 52 ), X( S.core - 3 ), Y( 120 ), P.ink, 2 );
	line( ctx, X( S.core + 3 ), Y( 52 ), X( S.core + 3 ), Y( 120 ), P.ink, 2 );
	write( ctx, energyText, X( S.core ), Y( 22 ), shade( P.c0, 0.75 ), size );

	// the wires, then the parts over them
	run( ctx, m, S.bulk, 118, S.bulk, S.top, S.primary, S.top, S.primary, 55 );
	run( ctx, m, S.primary, 115, S.primary, 132 );
	run( ctx, m, S.primary, 180, S.primary, 184 );
	run( ctx, m, S.primary, 210, S.primary, S.bottom, S.bulk, S.bottom, S.bulk, 136 );
	run( ctx, m, S.primary, 130, S.clamp, 130, S.clamp, 98 );
	run( ctx, m, S.clamp, 72, S.clamp, S.top );
	run( ctx, m, S.secondary, 55, S.secondary, S.top, S.diode - 14, S.top );
	run( ctx, m, S.diode + 14, S.top, S.load, S.top, S.load, 104 );
	run( ctx, m, S.load, 150, S.load, S.bottom, S.secondary, S.bottom, S.secondary, 115 );
	run( ctx, m, S.cap, S.top, S.cap, 120 );
	run( ctx, m, S.cap, 134, S.cap, S.bottom );
	circuit.capacitor( ctx, X( S.bulk ), Y( 118 ), Y( 136 ), 13 * s );
	circuit.capacitor( ctx, X( S.cap ), Y( 120 ), Y( 134 ), 13 * s );
	winding( ctx, X( S.primary ), Y( 55 ), Y( 115 ), 5, 1 );
	winding( ctx, X( S.secondary ), Y( 55 ), Y( 115 ), 5, - 1 );
	circle( ctx, X( S.primary - 7 ), Y( 58 ), 2.6, P.ink );
	circle( ctx, X( S.secondary + 7 ), Y( 112 ), 2.6, P.ink );
	circuit.resistor( ctx, X( S.load ), Y( 104 ), X( S.load ), Y( 150 ), 6 * s );
	circuit.resistor( ctx, X( S.primary ), Y( 184 ), X( S.primary ), Y( 210 ), 5 * s );
	diode( ctx, X( S.clamp ), Y( 98 ), X( S.clamp ), Y( 72 ), 7 * s, P.c5, smoothstep( 0.01, 0.1, ic ) );
	diode( ctx, X( S.diode - 14 ), Y( S.top ), X( S.diode + 14 ), Y( S.top ), 8 * s, P.c2, smoothstep( 0.05, 1, is ) );
	circuit.transistor( ctx, X( S.primary ), Y( 156 ), 24 * s, model.closed ? 1 : 0, { color: P.c3 } );
	run( ctx, m, 121, 156, S.primary - 24, 156 );
	block( ctx, 'controller', X( 96 ), Y( 156 ), 50 * s, 22 * s, P.ink, Math.min( size, 11 * s ) );

	// charge, moving with the current in each loop
	circuit.charge( ctx, lay( PATHS.primary, _paths.primary, m ), phase.primary, P.c3, { gap: 16, radius: 2.8, alpha: smoothstep( 0.005, 0.05, ip ) } );
	circuit.charge( ctx, lay( PATHS.clamp, _paths.clamp, m ), phase.clamp, P.c5, { gap: 12, radius: 2.8, alpha: smoothstep( 0.005, 0.05, ic ) } );
	circuit.charge( ctx, lay( PATHS.secondary, _paths.secondary, m ), phase.secondary, P.c2, { gap: 16, radius: 2.8, alpha: smoothstep( 0.02, 0.5, is ) } );
	circle( ctx, X( S.primary ), Y( 130 ), 3.5, P.c1, P.paper, 1.2 );

	// names
	write( ctx, 'bulk', X( S.bulk - 18 ), Y( 120 ), P.muted, size, 'right' );
	write( ctx, bulkText, X( S.bulk - 18 ), Y( 135 ), P.text, size, 'right' );
	write( ctx, 'clamp', X( S.clamp - 11 ), Y( 85 ), P.muted, size, 'right' );
	write( ctx, 'sense', X( S.primary - 9 ), Y( 197 ), P.muted, size, 'right' );
	write( ctx, 'drain', X( S.primary + 8 ), Y( 136 ), P.c1, size, 'left' );
	write( ctx, outText, X( S.cap - 16 ), Y( 127 ), P.c2, size, 'right' );
	write( ctx, loadText, X( ( S.cap + S.load ) / 2 + 6 ), Y( 232 ), P.muted, size );

}

const _values = new Float32Array( 3 );
// the board's measured drain voltages at 115 volts and 1.8 amperes: the bottom and top of the ring, the plateau and the spike
const BOARD = [[ 90, '90' ], [ 220, '' ], [ 230, '230' ], [ 350, '350' ]];
const _wrapped = new Map();

/**
 * Breaks a text into lines no wider than a width, remembering the answer for each text, width and size.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} width - px.
 * @param {number} size - Of the text, px.
 * @return {Array<string>}
 */
export function wrap( ctx, text, width, size ) {

	const key = `${ Math.round( width ) } ${ size } ${ text }`;
	let lines = _wrapped.get( key );
	if ( lines !== undefined ) return lines;
	ctx.font = `400 ${ size }px "IBM Plex Sans", "Helvetica Neue", Arial, sans-serif`;
	lines = [];
	let current = '';
	for ( const word of text.split( ' ' ) ) {

		const next = current ? current + ' ' + word : word;
		if ( ctx.measureText( next ).width > width && current ) {

			lines.push( current );
			current = word;

		} else current = next;

	}

	lines.push( current );
	_wrapped.set( key, lines );
	return lines;

}

const MAINS = [ { name: '115 volt mains', vrms: 115, vb: 155 }, { name: '230 volt mains', vrms: 230, vb: 325 } ];
const SLOTS = 1200, WINDOW = 20e-6, SLOW = 1e6, LOAD = 1.8;

/** Where a cycle's phases are, for the caption under the diagram. */
const PHASES = [
	'The switch is closed and current builds up in the primary',
	'The switch has opened, and the core pours its energy into the secondary',
	'The core is empty, and the drain rings about the bulk voltage',
	'The controller closes the switch at a valley of the ring'
];

export const figures = [
	{
		id: 'fly-cycle',
		title: 'One cycle, a million times slower',
		text: 'With the <span class="naz-c3">switch</span> closed the bulk voltage stands across the primary and the current in it climbs in a straight line, storing energy in the core, until the controller sees enough voltage on the sense resistor and opens the switch, at which point the core drives the stored energy out through the <span class="naz-c2">secondary</span> and its rectifiers into the output while the <span class="naz-c1">drain</span> leaps to the bulk voltage plus the output reflected through the turns ratio, the little energy left in the leakage inductance spikes it higher into the <span class="naz-c5">clamp</span>, and once the core is empty the drain rings about the bulk voltage until the controller closes the switch again at the bottom of a swing, all worked out here by a circuit model of the board\'s own parts at a load of 1.8 amperes, where the board\'s maker measured an on-time of 3.1 microseconds, a plateau of 230 volts, a spike near 350 volts and a ring between about 90 and 220 volts, which the readings below can be set against.',
		controls: [ 'segmented' ],
		build( container, segEl ) {

			const P = palette(), model = new Flyback( { vb: 155, load: LOAD } );
			const now = { drain: new Float32Array( SLOTS ), primary: new Float32Array( SLOTS ), secondary: new Float32Array( SLOTS ), count: 0 };
			const before = { drain: new Float32Array( SLOTS ), primary: new Float32Array( SLOTS ), secondary: new Float32Array( SLOTS ), count: 0 };
			const phase = { primary: 0, clamp: 0, secondary: 0 }, plots = [ 0, 1, 2 ].map( () => ( { x: 0, y: 0, w: 0, h: 0 } ) ), box = { x: 0, y: 0, w: 0, h: 0 };
			const across = [[ 0, '0' ], [ 5e-6, '5' ], [ 10e-6, '10' ], [ 15e-6, '15' ], [ 20e-6, '20' ]];
			const RANGES = [[ 0, 400, [[ 0, '0' ], [ 200, '200' ], [ 400, '400' ]]], [ 0, 650, [[ 0, '0' ], [ 300, '300' ], [ 600, '600' ]]]];
			const TRACKS = RANGES.map( ( r ) => [[ 'drain', r[ 0 ], r[ 1 ], 'c1' ], [ 'primary', 0, 1.1, 'c3' ], [ 'secondary', 0, 15, 'c2' ]] );
			const upP = [[ 0, '0' ], [ 0.5, '0.5' ], [ 1, '1' ]], upS = [[ 0, '0' ], [ 7, '7' ], [ 14, '14' ]];
			const texts = {
				bulk: reading( '{0} V', 0 ), energy: reading( 'energy in the core {0} µJ', 0 ), out: reading( '{0} V', 2 ),
				0: [ reading( 'on-time {0} µs, board 3.1', 2 ), reading( 'emptying {0} µs, board 6.5', 2 ), reading( 'plateau {0} V, board 230', 0 ), reading( '{0} kHz, board 52.6 to 58.8', 1 ) ],
				1: [ reading( 'on-time {0} µs', 2 ), reading( 'emptying {0} µs', 2 ), reading( 'plateau {0} V', 0 ), reading( '{0} kHz', 1 ) ]
			};
			const cursorTexts = [ reading( '{0} V', 0 ), reading( '{0} A', 2 ), reading( '{0} A', 1 ) ];
			const shown = { model, phase, bulkText: '', energyText: '', outText: '', loadText: `to the phone, ${ LOAD } A` };
			const fades = new Float32Array( PHASES.length );
			fades[ 0 ] = 1;
			let mains = 0;

			/** Keeps the cycle just finished as the faint trace behind the new one. */
			function roll() {

				for ( const k of [ 'drain', 'primary', 'secondary' ] ) before[ k ].set( now[ k ] );
				before.count = now.count;
				now.count = 0;

			}

			/** Advances the circuit by one step and writes what it shows into the trace of this cycle. */
			function advance( h ) {

				const tOn = model.state.tOn;
				model.step( h );
				if ( model.state.tOn !== tOn ) roll();
				const slot = Math.min( SLOTS - 1, Math.floor( ( model.circuit.time - model.state.tOn ) / WINDOW * SLOTS ) );
				for ( let i = now.count; i <= slot; i ++ ) {

					now.drain[ i ] = model.drain;
					now.primary[ i ] = model.primary;
					now.secondary[ i ] = model.secondary;

				}

				now.count = Math.max( now.count, slot + 1 );

			}

			/** Starts the circuit at a mains voltage and runs it through one whole cycle, so that a full trace is there from the start. */
			function start() {

				const M = MAINS[ mains ];
				model.set( M.vb, LOAD, coreAt( M.vrms ) );
				now.count = before.count = 0;
				const h = 1 / 240 / SLOW;
				let guard = 0;
				while ( model.last.period === 0 && guard ++ < 20000 ) advance( h );

			}

			start();
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.56 : 1.75,
				animated: true,
				fixedStep: 1 / 240,
				label: 'The flyback converter\'s power stage as a live circuit diagram beside the drain voltage, the primary current and the secondary current through one switching cycle',
				params: { mains: 0 },
				onParam( f, key, value ) {

					mains = value;
					start();

				},
				step( f, h ) {

					advance( h / SLOW );
					const st = model.state, which = st.on ? ( model.circuit.time - st.tOn < 0.4e-6 && before.count > 0 ? 3 : 0 ) : st.demag ? 1 : 2;
					for ( let k = 0; k < PHASES.length; k ++ ) fades[ k ] = Math.max( 0, Math.min( 1, fades[ k ] + ( k === which ? 4 : - 4 ) * h ) );
					const ip = model.primary, is = model.secondary, ic = model.circuit.current[ model.elements.d4 ];
					phase.primary += h * 90 * ip;
					phase.clamp += h * 60 * Math.max( 0, ic );
					phase.secondary += h * 8 * is;

				},
				draw( f, ctx ) {

					const wide = f.width >= 560, size = labelSize( 13 ), R = RANGES[ mains ], line1 = labelSize( 14 );

					// which stroke the cycle is in, written over the diagram, each caption fading into the next
					const cw = wide ? f.width * 0.46 : f.width;
					for ( let k = 0; k < PHASES.length; k ++ ) {

						if ( fades[ k ] < 0.01 ) continue;
						const lines = wrap( ctx, PHASES[ k ], cw - size, line1 );
						for ( let i = 0; i < lines.length; i ++ ) label( ctx, lines[ i ], cw / 2, line1 * ( 1 + 1.3 * i ), { color: P.text, size: line1, weight: 400, alpha: smoothstep( 0, 1, fades[ k ] ) } );

					}

					box.x = 0;
					box.y = line1 * 3;
					box.w = cw;
					box.h = wide ? f.height - box.y - 52 : f.height * 0.34;
					shown.bulkText = texts.bulk( model.circuit.voltage[ model.nodes.bulk ] );
					shown.energyText = texts.energy( model.energy * 1e6 );
					shown.outText = texts.out( model.output );
					drawStage( ctx, box, shown );

					// the three traces against time
					const left = wide ? cw + size * 4.2 : size * 4.2, top = wide ? size * 2.2 : box.y + box.h + size * 6.2, right = f.width - size * 3.2;
					const room = f.height - top - size * ( wide ? 6.6 : 3.6 ), gap = size * 2.6, ph = ( room - 2 * gap ) / 3;
					for ( let i = 0; i < 3; i ++ ) {

						const b = plots[ i ];
						b.x = left;
						b.w = right - left;
						b.h = ph;
						b.y = top + i * ( ph + gap );

					}

					axes( ctx, plots[ 0 ], { across, up: R[ 2 ], x: [ 0, WINDOW ], y: [ R[ 0 ], R[ 1 ] ], yName: 'drain voltage, volts', yColor: P.c1, numbers: false } );
					axes( ctx, plots[ 1 ], { across, up: upP, x: [ 0, WINDOW ], y: [ 0, 1.1 ], yName: 'primary current, amperes', yColor: P.c3, numbers: false } );
					axes( ctx, plots[ 2 ], { across, up: upS, x: [ 0, WINDOW ], y: [ 0, 15 ], xName: wide ? 'microseconds into the cycle, each slowed to a second' : 'microseconds, each slowed to a second', yName: 'secondary current, amperes', yColor: P.c2 } );
					const tracks = TRACKS[ mains ];
					for ( let i = 0; i < 3; i ++ ) {

						const [ k, lo, hi, c ] = tracks[ i ], color = P[ c ];
						trace( ctx, before[ k ], now.count, before.count, SLOTS, plots[ i ], lo, hi, withAlpha( color, 0.28 ), 1.6 );
						trace( ctx, now[ k ], 0, now.count, SLOTS, plots[ i ], lo, hi, color, 2 );

					}

					// the board's measured drain voltages, as marks on the right edge of the drain plot
					if ( mains === 0 ) {

						const b = plots[ 0 ], x = b.x + b.w;
						for ( const [ v, text ] of BOARD ) {

							const y = b.y + b.h * ( 1 - v / R[ 1 ] );
							line( ctx, x, y, x + 6, y, P.ink, 1.5 );
							if ( text ) label( ctx, text, x + 9, y, { color: P.muted, size: size * 0.85, weight: 400, halo: 0, align: 'left' } );

						}

						label( ctx, 'board', x + 4, b.y - size * 0.9, { color: P.muted, size: size * 0.9, weight: 400, halo: 0 } );

					}

					// the cursor, and the values under it
					const t = Math.max( 0, now.count - 1 ), cx = left + ( right - left ) * t / ( SLOTS - 1 );
					_values[ 0 ] = now.drain[ t ];
					_values[ 1 ] = now.primary[ t ];
					_values[ 2 ] = now.secondary[ t ];
					for ( let i = 0; i < 3; i ++ ) {

						const [ , lo, hi, c ] = tracks[ i ], b = plots[ i ], v = Math.max( lo, Math.min( hi, _values[ i ] ) ), y = b.y + b.h * ( 1 - ( v - lo ) / ( hi - lo ) );
						line( ctx, cx, b.y, cx, b.y + b.h, withAlpha( P.ink, 0.25 ), 1 );
						circle( ctx, cx, y, 4, P[ c ] );
						const toRight = cx < b.x + b.w * 0.72;
						write( ctx, cursorTexts[ i ]( _values[ i ] ), cx + ( toRight ? 9 : - 9 ), Math.max( b.y + size * 0.4, y - size ), P[ c ], size, toRight ? 'left' : 'right' );

					}

					// readings of the last whole cycle, set against the board's
					const L = model.last, from = wide ? cw + size * 0.5 : size * 0.5, half = ( f.width - from ) / 2, y0 = wide ? f.height - size * 3.1 : box.y + box.h + size * 1.6, T = texts[ mains ], small = labelSize( 12 );
					write( ctx, T[ 0 ]( L.ton * 1e6 ), from, y0, P.text, small, 'left' );
					write( ctx, T[ 1 ]( L.tdm * 1e6 ), from + half, y0, P.text, small, 'left' );
					write( ctx, T[ 2 ]( L.plateau ), from, y0 + size * 1.5, P.text, small, 'left' );
					write( ctx, T[ 3 ]( L.period > 0 ? 1e-3 / L.period : 0 ), from + half, y0 + size * 1.5, P.text, small, 'left' );

				}
			} );
			fig.segmented( segEl, 'mains', MAINS.map( ( m ) => m.name ), { label: 'Mains voltage' } );
			return fig;

		}
	},
	{
		id: 'fly-law',
		title: 'The controller deciding',
		text: 'The controller has two ways to send more power, how often it switches and how high it lets the primary current climb, and it uses them in turn as the <span class="naz-c4">load</span> grows, first raising the <span class="naz-c3">frequency</span> with the current held at a quarter of its full value, then holding 32 kilohertz while the <span class="naz-c1">peak current</span> rises to full, and then raising the frequency again, so that each pulse below carries a packet of energy into the core that the secondary then empties, and the operating point found by balancing those packets against the load falls on the frequencies the board\'s maker measured with the mains replaced by a steady voltage at light and middle loads, while at full load the board switched five to thirteen per cent faster than the model, most at the lowest voltage, a gap that a model built only from typical values does not explain.',
		controls: [ 'slider', 'segmented' ],
		build( container, sliderEl, segEl ) {

			const P = palette(), LINES = [ 120, 163, 325, 375 ], POINTS = 85, curves = [];
			// the board maker's measurements of frequency against load with a steady input, at the two voltages they were read for
			const MEASURED = { 0: [[ 0, 2 ], [ 0.1, 30 ], [ 0.6, 34 ], [ 1.05, 35 ], [ 1.2, 41 ], [ 1.5, 53 ], [ 1.8, 64 ], [ 2.05, 72.5 ]], 3: [[ 0.1, 34 ], [ 1.2, 38 ], [ 1.5, 47 ], [ 1.8, 58 ], [ 2.05, 66 ]] };
			const main = { x: 0, y: 0, w: 0, h: 0 }, lawF = { x: 0, y: 0, w: 0, h: 0 }, lawI = { x: 0, y: 0, w: 0, h: 0 }, strip = { x: 0, y: 0, w: 0, h: 0 };
			const lawCurveF = new Float32Array( 120 ), lawCurveI = new Float32Array( 120 );
			for ( let i = 0; i < 120; i ++ ) {

				const v = 0.75 + 4.25 * i / 119;
				lawCurveF[ i ] = lawFrequency( v ) / 1e3;
				lawCurveI[ i ] = peakCurrent( lawThreshold( v ), 155 );

			}

			const op = { cycle: {} }, texts = {
				f: reading( '{0} kHz', 1 ), ipp: reading( 'peak {0} A', 2 ), pulse: reading( 'on for {0} µs, {1} µJ a pulse', 2, 0 ),
				vcl: reading( '{0} V', 2 ), wait: reading( 'next pulse in {0} µs', 0 ), load: reading( '{0} A', 2 )
			};
			const across = [[ 1, '1' ], [ 2, '2' ], [ 3, '3' ], [ 4, '4' ], [ 5, '5' ]], FM = [[ 0.75, 2.2 ], [ 3.55, 4.9 ]];
			const REGIONS = [[ 0.75, 2.2, 'frequency', 'c3' ], [ 2.2, 3.55, 'amplitude', 'c1' ], [ 3.55, 4.9, 'frequency', 'c3' ]];
			const MODES = [ 'light load: a quarter of the current, the frequency rising', 'amplitude: 32 kHz, the peak current rising', 'full peak current, the frequency rising', 'at its current limit' ];
			const DITHER = [ 808 / 780, 808 / 780, 1, 1, 752 / 780, 752 / 780 ];
			let input = 0, load = - 1, scroll = 0;

			/** Works out the four curves of frequency against load, once. */
			function prepare() {

				if ( curves.length ) return;
				for ( const v of LINES ) {

					const values = new Float32Array( POINTS ), kc = coreAt( v / Math.SQRT2 );
					for ( let i = 0; i < POINTS; i ++ ) values[ i ] = settle( { vb: v, r: VREG / Math.max( 1e-3, 2.1 * i / ( POINTS - 1 ) ), kc }, op ).f / 1e3;
					curves.push( values );

				}

				load = - 1;

			}

			/** Settles the converter at the chosen load and line voltage. */
			function solve( f ) {

				if ( f.params.load === load && f.params.line === input ) return;
				load = f.params.load;
				input = f.params.line;
				settle( { vb: LINES[ input ], r: VREG / Math.max( 1e-3, load ), kc: coreAt( LINES[ input ] / Math.SQRT2 ) }, op );

			}

			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.5 : 1.6,
				animated: true,
				label: 'Switching frequency against load at four input voltages with the board\'s measured points, the controller\'s law of frequency and peak current against its control voltage, and the train of current pulses at the chosen load',
				params: { load: 1.8, line: 0 },
				update( f, dt ) {

					scroll += dt;

				},
				draw( f, ctx ) {

					prepare();
					solve( f );
					const wide = f.width >= 560, size = labelSize( 13 ), vb = LINES[ input ], ipMax = peakCurrent( FLY.vcstMax, vb );

					// frequency against load
					main.x = size * 3.4;
					main.y = size * 2;
					main.w = ( wide ? f.width * 0.55 : f.width ) - main.x - size * 1.2;
					main.h = wide ? f.height * 0.56 : f.height * 0.34;
					axes( ctx, main, {
						across: [[ 0, '0' ], [ 0.5, '0.5' ], [ 1, '1' ], [ 1.5, '1.5' ], [ 2, '2' ]], up: [[ 0, '0' ], [ 25, '25' ], [ 50, '50' ], [ 75, '75' ], [ 100, '100' ]],
						x: [ 0, 2.1 ], y: [ 0, 100 ], xName: 'load, amperes', yName: 'switching frequency, kilohertz', yColor: P.c3
					} );
					for ( let k = 0; k < LINES.length; k ++ ) if ( k !== input ) trace( ctx, curves[ k ], 0, POINTS, POINTS, main, 0, 100, withAlpha( P.c3, 0.22 ), 1.4 );
					trace( ctx, curves[ input ], 0, POINTS, POINTS, main, 0, 100, P.c3, 2.4 );
					for ( const k of [ 0, 3 ] ) {

						for ( const [ a, khz ] of MEASURED[ k ] ) {

							const x = main.x + main.w * a / 2.1, y = main.y + main.h * ( 1 - khz / 100 );
							if ( k === 0 ) circle( ctx, x, y, 4, k === input ? P.paper : withAlpha( P.paper, 0.6 ), k === input ? P.ink : withAlpha( P.ink, 0.35 ), 1.5 );
							else {

								ctx.beginPath();
								ctx.moveTo( x, y - 5 );
								ctx.lineTo( x + 5, y );
								ctx.lineTo( x, y + 5 );
								ctx.lineTo( x - 5, y );
								ctx.closePath();
								ctx.fillStyle = P.paper;
								ctx.fill();
								ctx.lineWidth = 1.5;
								ctx.strokeStyle = k === input ? P.ink : withAlpha( P.ink, 0.35 );
								ctx.stroke();

							}

						}

					}

					const kx = main.x + size * 0.6;
					circle( ctx, kx, main.y + size * 0.9, 4, P.paper, P.ink, 1.5 );
					label( ctx, 'measured, 120 V', kx + 9, main.y + size * 0.9, { color: P.muted, size, weight: 400, align: 'left' } );
					ctx.beginPath();
					ctx.moveTo( kx, main.y + size * 2.2 - 5 );
					ctx.lineTo( kx + 5, main.y + size * 2.2 );
					ctx.lineTo( kx, main.y + size * 2.2 + 5 );
					ctx.lineTo( kx - 5, main.y + size * 2.2 );
					ctx.closePath();
					ctx.lineWidth = 1.5;
					ctx.strokeStyle = P.ink;
					ctx.stroke();
					label( ctx, 'measured, 375 V', kx + 9, main.y + size * 2.2, { color: P.muted, size, weight: 400, align: 'left' } );
					const ox = main.x + main.w * Math.min( 2.1, op.io ) / 2.1, oy = main.y + main.h * ( 1 - op.f / 1e5 );
					line( ctx, ox, main.y + main.h, ox, oy, withAlpha( P.c4, 0.5 ), 1.5 );
					circle( ctx, ox, oy, 6.5, P.c3, P.ink, 1.5 );
					write( ctx, texts.f( op.f / 1e3 ), ox + ( ox < main.x + main.w * 0.7 ? 11 : - 11 ), oy - size * 0.9, P.c3, size, ox < main.x + main.w * 0.7 ? 'left' : 'right' );

					// the law itself, against the control voltage inside the controller
					const lx = wide ? f.width * 0.55 + size * 3.4 : size * 3.4, lw = f.width - lx - size * 1.2;
					lawF.x = lawI.x = lx;
					lawF.w = lawI.w = lw;
					lawF.y = wide ? size * 2 : main.y + main.h + size * 5;
					lawF.h = lawI.h = wide ? ( main.h - size * 3.6 ) / 2 : f.height * 0.12;
					lawI.y = lawF.y + lawF.h + size * 3.6;
					for ( const [ a, b ] of FM ) {

						ctx.fillStyle = withAlpha( P.c3, 0.07 );
						ctx.fillRect( lawF.x + lawF.w * ( a - 0.75 ) / 4.25, lawF.y, lawF.w * ( b - a ) / 4.25, lawF.h );

					}

					ctx.fillStyle = withAlpha( P.c1, 0.08 );
					ctx.fillRect( lawI.x + lawI.w * ( 2.2 - 0.75 ) / 4.25, lawI.y, lawI.w * 1.35 / 4.25, lawI.h );
					axes( ctx, lawF, { across, up: [[ 0, '0' ], [ 50, '50' ], [ 100, '100' ]], x: [ 0.75, 5 ], y: [ 0, 100 ], yName: 'frequency asked for, kHz', yColor: P.c3, numbers: false } );
					axes( ctx, lawI, { across, up: [[ 0, '0' ], [ 0.4, '0.4' ], [ 0.8, '0.8' ]], x: [ 0.75, 5 ], y: [ 0, 0.9 ], xName: 'control voltage inside the controller', yName: 'peak primary current, A', yColor: P.c1 } );
					trace( ctx, lawCurveF, 0, 120, 120, lawF, 0, 100, P.c3, 2.2 );
					trace( ctx, lawCurveI, 0, 120, 120, lawI, 0, 0.9, P.c1, 2.2 );
					const vx = lx + lw * ( Math.min( 5, op.vcl ) - 0.75 ) / 4.25;
					line( ctx, vx, lawF.y, vx, lawI.y + lawI.h, withAlpha( P.ink, 0.3 ), 1 );
					circle( ctx, vx, lawF.y + lawF.h * ( 1 - op.f / 1e5 ), 5, P.c3, P.ink, 1.2 );
					circle( ctx, vx, lawI.y + lawI.h * ( 1 - op.ipp / 0.9 ), 5, P.c1, P.ink, 1.2 );
					const iy = lawI.y + lawI.h * ( 1 - op.ipp / 0.9 );
					write( ctx, texts.ipp( op.ipp ), vx + ( vx < lx + lw * 0.6 ? 9 : - 9 ), iy < lawI.y + lawI.h * 0.3 ? iy + size * 1.1 : iy - size, P.c1, size, vx < lx + lw * 0.6 ? 'left' : 'right' );
					for ( const [ a, b, text, color ] of REGIONS ) label( ctx, text, lx + lw * ( ( a + b ) / 2 - 0.75 ) / 4.25, lawF.y + size * 0.8, { color: P[ color ], size: size * 0.9, weight: 400, halo: 2 } );

					// the pulses, a hundred microseconds of them, drifting past slowed a hundred thousand times
					strip.x = size * 1.2;
					strip.w = f.width - size * 2.4;
					strip.y = wide ? main.y + main.h + size * 5.4 : lawI.y + lawI.h + size * 5.4;
					strip.h = f.height - strip.y - size * 4.4;
					line( ctx, strip.x, strip.y + strip.h, strip.x + strip.w, strip.y + strip.h, withAlpha( P.ink, 0.45 ), 1 );
					const caption = wrap( ctx, 'primary current climbing, then secondary current emptying the core, over 100 microseconds', strip.w, size );
					for ( let i = 0; i < caption.length; i ++ ) label( ctx, caption[ i ], strip.x, strip.y - size * ( 0.8 + 1.25 * ( caption.length - 1 - i ) ), { color: P.muted, size, weight: 400, halo: 0, align: 'left' } );
					const span = 100e-6, period = 1 / op.f, offset = ( scroll * 1e-5 ) % period, per = strip.w / span;
					const dither = op.vcl > 3.55 && ! op.cc, first = Math.floor( scroll * 1e-5 / period );
					ctx.save();
					ctx.beginPath();
					ctx.rect( strip.x, strip.y - 2, strip.w, strip.h + 4 );
					ctx.clip();
					for ( let k = - 1; k * period < span + period; k ++ ) {

						const t0 = k * period - offset, d = dither ? DITHER[ ( ( first + k ) % 6 + 6 ) % 6 ] : 1;
						const ipk = op.ipp * d, ton = op.ton * d, tdm = op.tdm * d, x0 = strip.x + t0 * per, x1 = x0 + ton * per, x2 = x1 + tdm * per;
						const hp = strip.h * ipk / ipMax, hs = strip.h * 0.85 * d * op.is / 11.3;
						if ( x2 < strip.x || x0 > strip.x + strip.w ) continue;
						ctx.beginPath();
						ctx.moveTo( x0, strip.y + strip.h );
						ctx.lineTo( x1, strip.y + strip.h - hp );
						ctx.lineTo( x1, strip.y + strip.h );
						ctx.closePath();
						ctx.fillStyle = withAlpha( P.c3, 0.35 );
						ctx.fill();
						ctx.lineWidth = 1.5;
						ctx.strokeStyle = P.c3;
						ctx.stroke();
						ctx.beginPath();
						ctx.moveTo( x1, strip.y + strip.h - hs );
						ctx.lineTo( x2, strip.y + strip.h );
						ctx.lineTo( x1, strip.y + strip.h );
						ctx.closePath();
						ctx.fillStyle = withAlpha( P.c2, 0.25 );
						ctx.fill();
						ctx.strokeStyle = P.c2;
						ctx.stroke();

					}

					ctx.restore();
					if ( period > span ) write( ctx, texts.wait( period * 1e6 ), strip.x + strip.w / 2, strip.y + strip.h / 2, P.muted, size );

					// readings
					const mode = op.cc ? 3 : op.vcl < 2.2 ? 0 : op.vcl < 3.55 ? 1 : 2, y0 = f.height - size * 2.6;
					write( ctx, MODES[ mode ], strip.x + strip.w, y0, P.text, size, 'right' );
					write( ctx, texts.pulse( op.ton * 1e6, 0.5 * FLY.lp * op.ipp * op.ipp * 1e6 ), strip.x + strip.w, y0 + size * 1.4, P.muted, size, 'right' );

				}
			} );
			fig.slider( sliderEl, 'load', {
				label: 'Load',
				map: ( t ) => 2.1 * t,
				unmap: ( a ) => a / 2.1,
				format: ( t ) => `${ ( 2.1 * t ).toFixed( 2 ) } amperes`,
				color: P.c4
			} );
			fig.segmented( segEl, 'line', LINES.map( ( v ) => `${ v } V` ), { label: 'Steady input voltage' } );
			return fig;

		}
	}
];
