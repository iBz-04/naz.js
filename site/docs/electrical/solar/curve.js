// The most power: the Canadian Solar CS6K-300MS worked out cell by cell on the circuit model, swept from a short circuit to
// an open one, under more or less light and heat, and with a cell in shade and the bypass diodes that save the rest.
import { Figure, circle, circuit, faded, font, labelSize, line, mix, palette, reading, smoothstep, withAlpha, write } from 'naz.js/explain';
import { Circuit } from 'naz.js/explain/sim';
import { BYPASS, COEFFICIENTS, CS6K, FIT, RATINGS, cellAt, cellTemperature, conditions } from './model.js';

// --- the panel's numbers --------------------------------------------------------------------------------------------

// The panel's facts and its fitted single-diode model come from the shared model of the CS6K-300MS: `FIT`, the set fitted by
// least squares to the maker's curve at 1000 W/m² and 25 °C (derived), `conditions`, which scales it to other light and
// temperatures, and `BYPASS`, the stand-in 15SQ045 diode through its published 0.48 V at 15 A with an assumed slope.
const CELLS = RATINGS.cells, BLOCK = 20, BLOCKS = 3;
const VMAX = 45, IMAX = 11, PMAX = 350; // the plots' ranges, as on the maker's sheet

/**
 * The maker's seven curves, read from the vector paths of its datasheet as current every half volt from 0 V (measured, about
 * 0.02 A and 0.05 V), with each curve's open-circuit voltage and maximum power point as read from the same paths.
 */
const MAKER = [
	{ light: 1000, temperature: 25, voc: 39.68, pmax: 299.7, vmp: 32.2, imp: 9.3, amps: [ 9.831, 9.831, 9.83, 9.83, 9.829, 9.829, 9.828, 9.828, 9.827, 9.827, 9.826, 9.826, 9.825, 9.825, 9.824, 9.824, 9.823, 9.823, 9.822, 9.822, 9.821, 9.821, 9.82, 9.82, 9.819, 9.818, 9.818, 9.818, 9.817, 9.817, 9.816, 9.816, 9.815, 9.815, 9.814, 9.814, 9.813, 9.813, 9.812, 9.811, 9.811, 9.81, 9.81, 9.809, 9.808, 9.808, 9.807, 9.806, 9.804, 9.803, 9.801, 9.798, 9.795, 9.79, 9.785, 9.777, 9.766, 9.752, 9.733, 9.707, 9.672, 9.624, 9.56, 9.475, 9.362, 9.214, 9.022, 8.778, 8.475, 8.103, 7.657, 7.131, 6.531, 5.85, 5.097, 4.273, 3.382, 2.438, 1.426, 0.374 ] },
	{ light: 800, temperature: 25, voc: 39.33, pmax: 241.1, vmp: 32.4, imp: 7.44, amps: [ 7.862, 7.861, 7.861, 7.86, 7.86, 7.859, 7.859, 7.859, 7.858, 7.857, 7.857, 7.857, 7.856, 7.855, 7.855, 7.855, 7.854, 7.854, 7.853, 7.853, 7.852, 7.852, 7.851, 7.85, 7.85, 7.85, 7.849, 7.848, 7.848, 7.848, 7.847, 7.846, 7.846, 7.845, 7.845, 7.844, 7.844, 7.843, 7.843, 7.842, 7.842, 7.841, 7.841, 7.84, 7.84, 7.839, 7.838, 7.837, 7.836, 7.835, 7.833, 7.831, 7.829, 7.826, 7.822, 7.816, 7.809, 7.799, 7.786, 7.767, 7.743, 7.709, 7.665, 7.604, 7.523, 7.416, 7.275, 7.093, 6.86, 6.569, 6.21, 5.778, 5.27, 4.681, 4.017, 3.279, 2.468, 1.589, 0.641 ] },
	{ light: 600, temperature: 25, voc: 38.88, pmax: 181.2, vmp: 32.4, imp: 5.59, amps: [ 5.899, 5.898, 5.898, 5.897, 5.897, 5.896, 5.896, 5.895, 5.895, 5.894, 5.894, 5.893, 5.893, 5.892, 5.892, 5.891, 5.891, 5.89, 5.89, 5.889, 5.889, 5.888, 5.888, 5.887, 5.887, 5.886, 5.886, 5.885, 5.885, 5.884, 5.884, 5.883, 5.883, 5.882, 5.882, 5.881, 5.881, 5.88, 5.88, 5.879, 5.879, 5.878, 5.878, 5.877, 5.876, 5.876, 5.875, 5.874, 5.873, 5.872, 5.871, 5.87, 5.868, 5.866, 5.863, 5.859, 5.853, 5.847, 5.837, 5.824, 5.807, 5.784, 5.752, 5.71, 5.653, 5.576, 5.474, 5.34, 5.166, 4.944, 4.664, 4.318, 3.901, 3.406, 2.832, 2.183, 1.457, 0.649 ] },
	{ light: 400, temperature: 25, voc: 38.23, pmax: 120.1, vmp: 32.4, imp: 3.71, amps: [ 3.93, 3.929, 3.929, 3.928, 3.928, 3.927, 3.927, 3.926, 3.926, 3.925, 3.924, 3.924, 3.924, 3.923, 3.923, 3.922, 3.921, 3.921, 3.921, 3.92, 3.92, 3.919, 3.919, 3.918, 3.918, 3.917, 3.917, 3.916, 3.916, 3.915, 3.915, 3.914, 3.914, 3.913, 3.913, 3.912, 3.912, 3.911, 3.911, 3.91, 3.909, 3.909, 3.908, 3.908, 3.907, 3.907, 3.906, 3.905, 3.905, 3.904, 3.903, 3.902, 3.9, 3.899, 3.896, 3.893, 3.89, 3.884, 3.878, 3.869, 3.857, 3.841, 3.818, 3.788, 3.748, 3.693, 3.62, 3.523, 3.394, 3.227, 3.012, 2.741, 2.407, 1.999, 1.518, 0.956, 0.308 ] },
	{ light: 1000, temperature: 5, voc: 42.14, pmax: 316.9, vmp: 34.4, imp: 9.22, amps: [ 9.733, 9.732, 9.732, 9.731, 9.731, 9.73, 9.73, 9.73, 9.729, 9.728, 9.728, 9.728, 9.727, 9.726, 9.726, 9.726, 9.725, 9.725, 9.724, 9.723, 9.723, 9.722, 9.722, 9.721, 9.721, 9.72, 9.72, 9.719, 9.719, 9.718, 9.718, 9.718, 9.717, 9.717, 9.716, 9.715, 9.715, 9.715, 9.714, 9.713, 9.713, 9.712, 9.712, 9.711, 9.711, 9.71, 9.71, 9.709, 9.708, 9.707, 9.706, 9.705, 9.704, 9.702, 9.7, 9.697, 9.694, 9.689, 9.683, 9.675, 9.665, 9.652, 9.634, 9.61, 9.578, 9.536, 9.48, 9.406, 9.31, 9.185, 9.024, 8.82, 8.566, 8.253, 7.875, 7.427, 6.906, 6.312, 5.643, 4.903, 4.101, 3.233, 2.307, 1.319, 0.293 ] },
	{ light: 1000, temperature: 45, voc: 37.23, pmax: 282.0, vmp: 30.1, imp: 9.38, amps: [ 9.925, 9.924, 9.924, 9.923, 9.923, 9.922, 9.922, 9.921, 9.921, 9.92, 9.92, 9.919, 9.919, 9.918, 9.918, 9.917, 9.917, 9.916, 9.916, 9.915, 9.915, 9.914, 9.914, 9.913, 9.913, 9.912, 9.912, 9.911, 9.911, 9.91, 9.91, 9.909, 9.909, 9.908, 9.908, 9.907, 9.907, 9.906, 9.905, 9.905, 9.904, 9.903, 9.903, 9.902, 9.9, 9.899, 9.897, 9.895, 9.892, 9.887, 9.882, 9.874, 9.863, 9.848, 9.828, 9.799, 9.76, 9.707, 9.633, 9.534, 9.4, 9.224, 8.995, 8.704, 8.341, 7.901, 7.377, 6.77, 6.08, 5.316, 4.475, 3.567, 2.601, 1.568, 0.49 ] },
	{ light: 1000, temperature: 65, voc: 34.75, pmax: 263.9, vmp: 27.9, imp: 9.48, amps: [ 10.024, 10.023, 10.023, 10.022, 10.022, 10.021, 10.021, 10.02, 10.02, 10.019, 10.019, 10.018, 10.017, 10.017, 10.017, 10.016, 10.016, 10.015, 10.015, 10.014, 10.014, 10.013, 10.013, 10.012, 10.012, 10.011, 10.011, 10.01, 10.01, 10.009, 10.009, 10.008, 10.008, 10.007, 10.006, 10.006, 10.005, 10.004, 10.004, 10.003, 10.002, 10, 9.998, 9.996, 9.993, 9.989, 9.984, 9.976, 9.965, 9.949, 9.927, 9.895, 9.851, 9.789, 9.702, 9.583, 9.423, 9.208, 8.928, 8.574, 8.136, 7.61, 6.994, 6.291, 5.507, 4.643, 3.712, 2.718, 1.662, 0.555 ] }
].map( ( m ) => {

	const n = m.amps.length + 1, volts = new Float32Array( n ), amps = new Float32Array( n );
	for ( let i = 0; i < n - 1; i ++ ) {

		volts[ i ] = i * 0.5;
		amps[ i ] = m.amps[ i ];

	}

	volts[ n - 1 ] = m.voc;
	return Object.assign( m, { volts, amps, n, name: m.temperature === 25 ? `${ m.light } W/m²` : `${ m.temperature } °C` } );

} );

const SNAP_LIGHT = [ 400, 600, 800, 1000 ], SNAP_TEMPERATURE = [ 5, 25, 45, 65 ];

/**
 * The panel on the circuit model: sixty cells in one series string, each a current source made by the light beside a diode and
 * its shunt resistance, folded into three blocks of twenty, each block with its cells' series resistances (twenty in a row,
 * carrying one current, so joined into one resistor) and, if wanted, a bypass diode across it, and the panel's two terminals
 * across either a voltage source, which is how a curve tracer holds a panel at one voltage after another, or a load resistor.
 */
class Panel {

	/**
	 * @param {Object} [o]
	 * @param {boolean} [o.bypass=true] - With the three bypass diodes.
	 * @param {'source'|'resistor'} [o.load='source']
	 */
	constructor( { bypass = true, load = 'source' } = {} ) {

		this.circuit = new Circuit( { nodes: 72, elements: 200 } );
		this.bypass = bypass;
		this.kind = load;
		this.irradiance = 1000;
		this.temperature = 25;
		/** The fraction of the sunlight each cell gets, in the order of the string. */
		this.light = new Float64Array( CELLS ).fill( 1 );
		this.source = new Int32Array( CELLS );
		this.diode = new Int32Array( CELLS );
		this.shunt = new Int32Array( CELLS );
		this.low = new Int32Array( CELLS );
		this.high = new Int32Array( CELLS );
		this.series = new Int32Array( BLOCKS );
		this.bypassDiode = new Int32Array( BLOCKS ).fill( - 1 );
		this.load = - 1;
		this.plus = 0;
		this.value = load === 'source' ? 0 : 1;
		/** One cell's single-diode values under the present light and temperature, from `conditions`. */
		this.cell = { IL: 0, I0: 0, Rs: 0, Rsh: 0, a: 0 };
		this._shade = { IL: 0, I0: 0, Rs: 0, Rsh: 0, a: 0 };
		this.wire();

	}

	/** Builds the circuit again, as it must be when the temperature changes the diodes. */
	wire() {

		const c = this.circuit, m = conditions( this.irradiance, this.temperature, FIT, CELLS, this.cell );
		c.clear();
		let bottom = 0;
		for ( let b = 0; b < BLOCKS; b ++ ) {

			let n = bottom;
			for ( let k = 0; k < BLOCK; k ++ ) {

				const i = b * BLOCK + k, top = c.node();
				this.low[ i ] = n;
				this.high[ i ] = top;
				this.source[ i ] = c.currentSource( n, top, m.IL * this.light[ i ] );
				this.diode[ i ] = c.diode( top, n, { saturation: m.I0, thermal: m.a } );
				this.shunt[ i ] = c.resistor( top, n, this._shunt( i ) );
				n = top;

			}

			const end = c.node();
			this.series[ b ] = c.resistor( n, end, BLOCK * m.Rs );
			this.bypassDiode[ b ] = this.bypass ? c.diode( bottom, end, { saturation: BYPASS.Is, thermal: BYPASS.nVt } ) : - 1;
			bottom = end;

		}

		this.plus = bottom;
		this.load = this.kind === 'source' ? c.voltageSource( bottom, 0, this.value ) : c.resistor( bottom, 0, this.value );

	}

	/** A cell's shunt resistance, which grows as its own light falls (up to that at 1 W/m², so that a dark cell's stays finite). */
	_shunt( i ) {

		return conditions( this.irradiance * this.light[ i ], this.temperature, FIT, CELLS, this._shade ).Rsh;

	}

	/**
	 * Sets the sunlight and the cells' temperature.
	 *
	 * @param {number} irradiance - W/m².
	 * @param {number} temperature - °C.
	 */
	weather( irradiance, temperature ) {

		const rewire = temperature !== this.temperature;
		this.irradiance = irradiance;
		this.temperature = temperature;
		if ( rewire ) {

			this.wire();
			return;

		}

		conditions( irradiance, temperature, FIT, CELLS, this.cell );
		for ( let i = 0; i < CELLS; i ++ ) this._relight( i );

	}

	/**
	 * Sets the fraction of the sunlight one cell gets.
	 *
	 * @param {number} i - The cell's place in the string.
	 * @param {number} fraction
	 */
	shade( i, fraction ) {

		this.light[ i ] = fraction;
		this._relight( i );

	}

	_relight( i ) {

		this.circuit.setValue( this.source[ i ], this.cell.IL * this.light[ i ] );
		this.circuit.setValue( this.shunt[ i ], this._shunt( i ) );

	}

	/**
	 * Holds the terminals at a voltage, or puts a resistance across them, and solves the circuit.
	 *
	 * @param {number} value - V for a source, Ω for a resistor.
	 * @return {number} The current the panel gives, A.
	 */
	solve( value ) {

		this.value = value;
		this.circuit.setValue( this.load, value );
		this.circuit.step( 1e-3 ); // no capacitors or coils, so each step is the steady answer
		return this.circuit.current[ this.load ];

	}

	/** @return {number} The voltage across the terminals, V. */
	get volts() {

		return this.circuit.voltage[ this.plus ];

	}

	/**
	 * The voltage across one cell's terminals, its share of the block's series resistance taken off.
	 *
	 * @param {number} i
	 * @return {number} V.
	 */
	cellVolts( i ) {

		const c = this.circuit;
		return c.voltage[ this.high[ i ] ] - c.voltage[ this.low[ i ] ] - c.current[ this.series[ Math.floor( i / BLOCK ) ] ] * this.cell.Rs;

	}

	/**
	 * The current through a block's cells, A.
	 *
	 * @param {number} b
	 * @return {number}
	 */
	blockAmps( b ) {

		return this.circuit.current[ this.series[ b ] ];

	}

	/**
	 * The current through a block's bypass diode, A, or 0 without diodes.
	 *
	 * @param {number} b
	 * @return {number}
	 */
	bypassAmps( b ) {

		return this.bypass ? this.circuit.current[ this.bypassDiode[ b ] ] : 0;

	}

}

/**
 * A curve tracer: holds the panel at one voltage after another, 0.2 V apart from a short circuit until the current turns
 * back, a few dozen points a frame, and keeps the last whole curve to draw while the next is being traced, with its peaks of
 * power found by fitting a parabola through each highest point and its neighbours.
 */
class Trace {

	/**
	 * @param {Panel} panel - With a voltage source across it.
	 * @param {number} [step=0.2] - V.
	 */
	constructor( panel, step = 0.2 ) {

		const max = Math.ceil( 60 / step );
		this.panel = panel;
		this.step = step;
		this._v = new Float32Array( max );
		this._i = new Float32Array( max );
		this._n = 0;
		this.volts = new Float32Array( max );
		this.amps = new Float32Array( max );
		this.count = 0;
		this.done = false;
		/** The peaks of power, highest first: W, V and A. */
		this.peakPower = new Float32Array( 4 );
		this.peakVolts = new Float32Array( 4 );
		this.peakAmps = new Float32Array( 4 );
		this.peaks = 0;
		this.voc = 0;
		this.isc = 0;
		/** Counts the curves finished, so that a figure can see a new one. */
		this.version = 0;

	}

	/** Starts the curve again, after the panel has changed. */
	restart() {

		this._n = 0;
		this.done = false;

	}

	/**
	 * Traces up to `budget` more points.
	 *
	 * @param {number} budget
	 * @return {boolean} Whether the curve is finished.
	 */
	advance( budget ) {

		const v = this._v, a = this._i, max = v.length;
		while ( ! this.done && budget -- > 0 ) {

			const volts = this._n * this.step, amps = this.panel.solve( volts ), n = this._n;
			if ( amps <= 0 || n === max - 1 ) {

				// the open-circuit voltage, between the last point with current and this one
				v[ n ] = n > 0 ? v[ n - 1 ] + this.step * a[ n - 1 ] / ( a[ n - 1 ] - amps ) : 0;
				a[ n ] = 0;
				this._n = n + 1;
				this._finish();

			} else {

				v[ n ] = volts;
				a[ n ] = amps;
				this._n = n + 1;

			}

		}

		return this.done;

	}

	/**
	 * Traces the whole curve at once.
	 *
	 * @return {this}
	 */
	run() {

		this.restart();
		this.advance( Infinity );
		return this;

	}

	_finish() {

		const n = this._n, v = this._v, a = this._i;
		this.volts.set( v.subarray( 0, n ) );
		this.amps.set( a.subarray( 0, n ) );
		this.count = n;
		this.voc = v[ n - 1 ];
		this.isc = a[ 0 ];
		this.done = true;
		this.version ++;
		// the peaks: points higher than three neighbours on each side, each then found exactly on the circuit by a golden-section
		// search between its neighbours
		let best = 0;
		for ( let k = 0; k < n; k ++ ) best = Math.max( best, v[ k ] * a[ k ] );
		this.peaks = 0;
		for ( let k = 1; k < n - 1; k ++ ) {

			const p = v[ k ] * a[ k ];
			if ( p < best * 0.03 ) continue;
			let top = true;
			for ( let j = Math.max( 0, k - 3 ); j <= Math.min( n - 1, k + 3 ); j ++ ) if ( j !== k && v[ j ] * a[ j ] > p ) top = false;
			if ( ! top ) continue;
			let lo = v[ k - 1 ], hi = v[ k + 1 ];
			for ( let it = 0; it < 24; it ++ ) {

				const m1 = hi - ( hi - lo ) * 0.618034, m2 = lo + ( hi - lo ) * 0.618034;
				if ( m1 * this.panel.solve( m1 ) < m2 * this.panel.solve( m2 ) ) lo = m1;
				else hi = m2;

			}

			const volts = ( lo + hi ) / 2, power = volts * this.panel.solve( volts );
			// keep them in order, highest first
			let at = this.peaks;
			while ( at > 0 && this.peakPower[ at - 1 ] < power ) {

				if ( at < 4 ) {

					this.peakPower[ at ] = this.peakPower[ at - 1 ];
					this.peakVolts[ at ] = this.peakVolts[ at - 1 ];
					this.peakAmps[ at ] = this.peakAmps[ at - 1 ];

				}

				at --;

			}

			if ( at < 4 ) {

				this.peakPower[ at ] = power;
				this.peakVolts[ at ] = volts;
				this.peakAmps[ at ] = power / volts;
				this.peaks = Math.min( 4, this.peaks + 1 );

			}

		}

	}

	/**
	 * The current on the finished curve at a voltage.
	 *
	 * @param {number} volts
	 * @return {number} A.
	 */
	at( volts ) {

		return curveAt( this.volts, this.amps, this.count, volts );

	}

}

/**
 * Reads a curve given as points in rising voltage at a voltage, by a straight line between the points either side.
 *
 * @param {ArrayLike<number>} volts
 * @param {ArrayLike<number>} amps
 * @param {number} n - Points in use.
 * @param {number} v
 * @return {number} A; 0 beyond the end.
 */
function curveAt( volts, amps, n, v ) {

	if ( n < 2 || v >= volts[ n - 1 ] ) return 0;
	if ( v <= volts[ 0 ] ) return amps[ 0 ];
	let lo = 0, hi = n - 1;
	while ( hi - lo > 1 ) {

		const mid = ( lo + hi ) >> 1;
		if ( volts[ mid ] <= v ) lo = mid;
		else hi = mid;

	}

	return amps[ lo ] + ( amps[ hi ] - amps[ lo ] ) * ( v - volts[ lo ] ) / ( volts[ hi ] - volts[ lo ] );

}

/**
 * The largest gap in current between two curves, over the voltages where the first has points.
 *
 * @param {Object} maker - One of `MAKER`.
 * @param {Trace} trace
 * @return {number} A.
 */
function largestGap( maker, trace ) {

	let gap = 0;
	for ( let i = 0; i < maker.n - 1; i ++ ) gap = Math.max( gap, Math.abs( trace.at( maker.volts[ i ] ) - maker.amps[ i ] ) );
	return gap;

}

// --- drawing ------------------------------------------------------------------------------------------------------------

const DASH = [ 5, 4 ], SOLID = [];
const GOLD = '#B8901A'; // the light's yellow, darkened so that it reads on the paper
const LIT = '#2E3C4E', SHADOW = '#0C0F13', FRAME = '#C9CDD2', BACKSHEET = '#F2F2EF', BUSBAR = '#AEB4BD';
/** The colour of a shaded cell, from fully dark to fully lit, in sixteen steps made once. */
const SHADES = Array.from( { length: 16 }, ( _, i ) => mix( SHADOW, LIT, i / 15 ) );

/** A plotting box, and the ranges along its sides. */
const box = ( xmax, ymax ) => ( { x: 0, y: 0, w: 0, h: 0, xmax, ymax } );
const bx = ( b, v ) => b.x + b.w * v / b.xmax;
const by = ( b, y ) => b.y + b.h * ( 1 - y / b.ymax );

/**
 * The axes of a plotting box: lines along the left and the bottom, a tick, a number and a faint line at each division, and the
 * name of each axis.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x: number, y: number, w: number, h: number, xmax: number, ymax: number}} b
 * @param {Array<number>} across - Divisions along the bottom.
 * @param {Array<number>} up - Divisions up the side.
 * @param {string} xName
 * @param {string} yName
 * @param {number} size - Of the numbers, px.
 */
function axes( ctx, b, across, up, xName, yName, size ) {

	const P = palette(), ink = faded( P.ink, 0.45 ), faint = faded( P.ink, 0.07 );
	for ( let i = 0; i < across.length; i ++ ) {

		const x = bx( b, across[ i ] );
		if ( across[ i ] > 0 ) line( ctx, x, b.y, x, b.y + b.h, faint, 1 );
		line( ctx, x, b.y + b.h, x, b.y + b.h + 4, ink, 1 );
		write( ctx, NUMBERS[ across[ i ] ], x, b.y + b.h + size * 0.95, P.muted, size );

	}

	for ( let i = 0; i < up.length; i ++ ) {

		const y = by( b, up[ i ] );
		if ( up[ i ] > 0 ) line( ctx, b.x, y, b.x + b.w, y, faint, 1 );
		line( ctx, b.x - 4, y, b.x, y, ink, 1 );
		write( ctx, NUMBERS[ up[ i ] ], b.x - 7, y, P.muted, size, 'right' );

	}

	line( ctx, b.x, b.y, b.x, b.y + b.h, ink, 1 );
	line( ctx, b.x, b.y + b.h, b.x + b.w, b.y + b.h, ink, 1 );
	write( ctx, xName, b.x + b.w, b.y + b.h + size * 2.15, P.muted, size, 'right' );
	write( ctx, yName, b.x, b.y - size * 0.95, P.muted, size, 'left' );

}

const NUMBERS = [];
for ( let i = 0; i <= 400; i ++ ) NUMBERS[ i ] = String( i );
const VOLT_TICKS = [ 0, 10, 20, 30, 40 ], AMP_TICKS = [ 0, 2, 4, 6, 8, 10 ], WATT_TICKS = [ 0, 100, 200, 300 ];

/**
 * Strokes a curve of current, or of power when `power` is set, against voltage in a box, between two voltages.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} b - A plotting box.
 * @param {ArrayLike<number>} volts
 * @param {ArrayLike<number>} amps
 * @param {number} n
 * @param {boolean} power
 * @param {string} color
 * @param {number} width
 * @param {number} [from=0] - V.
 * @param {number} [to=Infinity] - V.
 * @param {?Array<number>} [dash=null]
 */
function stroke( ctx, b, volts, amps, n, power, color, width, from = 0, to = Infinity, dash = null ) {

	if ( n < 2 || to <= from ) return;
	ctx.beginPath();
	const lo = Math.max( from, volts[ 0 ] ), hi = Math.min( to, volts[ n - 1 ] );
	const first = curveAt( volts, amps, n, lo );
	ctx.moveTo( bx( b, lo ), by( b, power ? first * lo : first ) );
	for ( let i = 0; i < n; i ++ ) {

		const v = volts[ i ];
		if ( v <= lo || v >= hi ) continue;
		ctx.lineTo( bx( b, v ), by( b, power ? v * amps[ i ] : amps[ i ] ) );

	}

	const last = hi >= volts[ n - 1 ] ? amps[ n - 1 ] : curveAt( volts, amps, n, hi );
	ctx.lineTo( bx( b, hi ), by( b, power ? last * hi : last ) );
	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.setLineDash( dash || SOLID );
	ctx.stroke();
	ctx.setLineDash( SOLID );

}

/**
 * A current source: a circle with an arrow inside pointing the way it drives current.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {string} color
 */
function currentSymbol( ctx, x, y, r, color ) {

	circle( ctx, x, y, r, palette().paper, color, 2.2 );
	line( ctx, x, y + r * 0.55, x, y - r * 0.3, color, 2 );
	ctx.beginPath();
	ctx.moveTo( x, y - r * 0.62 );
	ctx.lineTo( x - r * 0.3, y - r * 0.18 );
	ctx.lineTo( x + r * 0.3, y - r * 0.18 );
	ctx.closePath();
	ctx.fillStyle = color;
	ctx.fill();

}

/**
 * A diode: a triangle pointing the way it lets current through, against a bar.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Middle of the triangle.
 * @param {number} y
 * @param {number} s - Half its width, px.
 * @param {string} color
 * @param {number} [alpha=1]
 */
function diodeSymbol( ctx, x, y, s, color, alpha = 1 ) {

	if ( alpha <= 0.01 ) return;
	const before = ctx.globalAlpha;
	ctx.globalAlpha = before * alpha;
	ctx.beginPath();
	ctx.moveTo( x - s, y - s * 0.8 );
	ctx.lineTo( x + s, y - s * 0.8 );
	ctx.lineTo( x, y + s * 0.8 );
	ctx.closePath();
	ctx.fillStyle = mix( palette().paper, color, 0.25 );
	ctx.fill();
	ctx.strokeStyle = color;
	ctx.lineWidth = 2;
	ctx.stroke();
	line( ctx, x - s, y + s * 0.8, x + s, y + s * 0.8, color, 2.4 );
	ctx.globalAlpha = before;

}

/**
 * Light falling on a part: short arrows slanting down onto it.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Where they point.
 * @param {number} y
 * @param {number} u - Size, px.
 * @param {number} strength - 0 to 1.
 */
function rays( ctx, x, y, u, strength ) {

	if ( strength <= 0.01 ) return;
	const before = ctx.globalAlpha;
	ctx.globalAlpha = before * ( 0.35 + 0.65 * strength );
	for ( let k = 0; k < 2; k ++ ) {

		const ox = x - u * ( 1.45 - k * 0.15 ), oy = y - u * ( 1.25 - k * 0.75 ), tx = x - u * ( 0.85 - k * 0.1 ), ty = y - u * ( 0.62 - k * 0.6 );
		line( ctx, ox, oy, tx, ty, GOLD, 1.8 );
		const dx = tx - ox, dy = ty - oy, l = Math.hypot( dx, dy ), ux = dx / l, uy = dy / l, h = u * 0.22;
		ctx.beginPath();
		ctx.moveTo( tx + ux * h * 0.4, ty + uy * h * 0.4 );
		ctx.lineTo( tx - ux * h - uy * h * 0.5, ty - uy * h + ux * h * 0.5 );
		ctx.lineTo( tx - ux * h + uy * h * 0.5, ty - uy * h - ux * h * 0.5 );
		ctx.closePath();
		ctx.fillStyle = GOLD;
		ctx.fill();

	}

	ctx.globalAlpha = before;

}

/**
 * The marker of a peak of power: a ring.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {string} color
 */
function ring( ctx, x, y, color ) {

	circle( ctx, x, y, 6.5, null, palette().paper, 4 );
	circle( ctx, x, y, 6.5, null, color, 2.2 );

}

/**
 * The working point: a filled dot with a paper edge.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {string} color
 */
function dot( ctx, x, y, color ) {

	circle( ctx, x, y, 5.5, color, palette().paper, 2 );

}

const narrowPage = () => window.innerWidth < 600;

/**
 * The outline of a cell cut from a round ingot: a square with its four corners cut off, as the current path.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Left, px.
 * @param {number} y - Top, px.
 * @param {number} c - Side, px.
 * @param {number} k - Each corner cut, px.
 */
function cellOutline( ctx, x, y, c, k ) {

	ctx.beginPath();
	ctx.moveTo( x + k, y );
	ctx.lineTo( x + c - k, y );
	ctx.lineTo( x + c, y + k );
	ctx.lineTo( x + c, y + c - k );
	ctx.lineTo( x + c - k, y + c );
	ctx.lineTo( x + k, y + c );
	ctx.lineTo( x, y + c - k );
	ctx.lineTo( x, y + k );
	ctx.closePath();

}

const _fonts = new Map();

/**
 * Writes a label on a dark part with a dark halo, where the paper-coloured halo of `write` would show as a blot.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @param {string} color
 * @param {number} size - px.
 */
function onDark( ctx, text, x, y, color, size ) {

	let f = _fonts.get( size );
	if ( f === undefined ) _fonts.set( size, f = font( size, 600 ) );
	ctx.font = f;
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.lineJoin = 'round';
	ctx.lineWidth = 4;
	ctx.strokeStyle = SHADOW;
	ctx.strokeText( text, x, y );
	ctx.fillStyle = color;
	ctx.fillText( text, x, y );

}

// --- the panel's front, drawn to its true proportions --------------------------------------------------------------------

// mm: the frame's lip over the glass (exact), the cells' side (M2 size, assumed), their corner cut (derived), the gap between
// cells (assumed 2.5 within the 2 to 3 the sheet allows) and the margins that leaves inside the lips (derived)
const MODULE = { length: CS6K.length, width: CS6K.width, lip: CS6K.frame.lip, cell: CS6K.cell.side, corner: CS6K.cell.chamfer, gap: CS6K.cell.gap };
MODULE.pitch = MODULE.cell + MODULE.gap;
MODULE.endMargin = ( MODULE.length - 2 * MODULE.lip - 10 * MODULE.cell - 9 * MODULE.gap ) / 2;
MODULE.sideMargin = ( MODULE.width - 2 * MODULE.lip - 6 * MODULE.cell - 5 * MODULE.gap ) / 2;

/**
 * The place in the string of the cell in a row and a column of the panel drawn on its side, from the front with the junction
 * box's end on the left: the rows are the shared model's columns and the columns its rows, so each block runs out along one
 * row and back along the next.
 *
 * @param {number} row - 0 to 5, from the top.
 * @param {number} col - 0 to 9, from the left.
 * @return {number}
 */
const stringIndex = ( row, col ) => cellAt( row, col );

// --- figures ------------------------------------------------------------------------------------------------------------

export const figures = [
	{
		id: 'iv-load',
		title: 'Sweeping the load',
		text: 'Each of the sixty cells works as a <span class="naz-c0">current source</span> driven by the light, beside a <span class="naz-c4">diode</span> that lets more and more of that current leak back as the voltage rises, with a large shunt resistance across it and a small series resistance on its way out, and as the <span class="naz-c2">load</span> is swept from a short circuit to an open circuit the working point slides along the panel’s <span class="naz-c3">curve of current against voltage</span>, so that the <span class="naz-c1">power</span>, the area of the rectangle under that point, is nothing at either end and peaks at the <span class="naz-c5">most power</span> the panel can give, 299.6 watts at 32.2 volts into 3.5 ohms, on a model whose five values were fitted to the maker’s own curve drawn in grey beneath it and which stays within a hundredth of an ampere of it all the way.',
		controls: [ 'slider' ],
		build( container, loadEl ) {

			const P = palette(), maker = MAKER[ 0 ], loaded = new Panel( { load: 'resistor' } ), trace = new Trace( new Panel() ).run();
			const gap = largestGap( maker, trace ), best = { p: trace.peakPower[ 0 ], v: trace.peakVolts[ 0 ], i: trace.peakAmps[ 0 ] };
			const ohms = ( t ) => Math.min( 1e6, Math.max( 1e-4, RATINGS.stc.Voc / RATINGS.stc.Isc * Math.tan( t * Math.PI / 2 ) ) ); // the load line turns evenly from the current axis to the voltage axis
			const iv = box( VMAX, IMAX ), pv = box( VMAX, PMAX ), r = { x: 0, y: 0, w: 0, h: 0 };
			const loop = new Float32Array( 8 ), up = new Float32Array( 4 ), up2 = new Float32Array( 4 ), down1 = new Float32Array( 4 ), down2 = new Float32Array( 4 ), down3 = new Float32Array( 4 );
			const phase = new Float32Array( 4 ), seen = [ 0, 0 ];
			const loadText = reading( 'load {0} Ω', 2 ), voltsText = reading( '{0} V', 1 ), ampsText = reading( '{0} A', 2 ), wattsText = reading( '{0} W', 1 );
			const lightText = reading( 'light makes {0} A', 2 ), diodeText = reading( 'diode lets {0} A back', 2 ), shuntText = reading( 'shunt, 17.4 Ω, {0} A', 3 );
			const cellText = reading( 'each cell {0} V, sixty make {1} V', 3, 1 );
			const bestText = reading( 'most power {0} W at {1} V', 1, 1 ), gapText = reading( 'at most {0} A from it', 3 );
			let solved = - 1, wide = true, hold = 0;
			const fig = new Figure( container, {
				aspect: narrowPage() ? 0.55 : 1.5,
				animated: true,
				label: 'A solar panel drawn as one of its sixty cells and a load, with its current against voltage and its power against voltage as the load is swept from a short circuit to an open circuit',
				params: { load: 0 },
				resize( f ) {

					wide = f.width >= 600;

				},
				onParam( f, key ) {

					if ( key === 'load' && ! f.state.auto ) f.pause();

				},
				update( f, dt ) {

					// sweep the load slowly from a short circuit to an open one, rest, and start again
					const c = loaded.circuit;
					phase[ 0 ] += dt * 7 * Math.abs( c.current[ loaded.load ] );
					phase[ 1 ] += dt * 7 * Math.abs( c.current[ loaded.source[ 0 ] ] );
					phase[ 2 ] += dt * 7 * Math.abs( c.current[ loaded.diode[ 0 ] ] );
					phase[ 3 ] += dt * 7 * Math.abs( c.current[ loaded.shunt[ 0 ] ] ) * 20;
					let t = f.params.load;
					if ( t >= 1 ) {

						hold += dt;
						if ( hold > 1.6 ) {

							hold = 0;
							t = 0;
							seen[ 0 ] = seen[ 1 ] = 0;

						}

					} else t = Math.min( 1, t + dt / 9 );

					f.state.auto = true;
					f.set( 'load', t );
					f.state.auto = false;
					if ( f.loadSlider ) f.loadSlider.set( t, true );

				},
				draw( f, ctx ) {

					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), small = Math.round( fs * 0.87 ), R = ohms( f.params.load );
					if ( R !== solved ) {

						loaded.solve( R );
						solved = R;

					}

					const c = loaded.circuit, V = loaded.volts, I = c.current[ loaded.load ], P0 = V * I;
					seen[ 0 ] = Math.min( seen[ 0 ], V );
					seen[ 1 ] = Math.max( seen[ 1 ], V );

					// --- one cell and the load
					if ( wide ) {

						r.x = W * 0.02;
						r.y = fs * 1.2;
						r.w = W * 0.46;
						r.h = H * 0.7;

					} else {

						r.x = W * 0.03;
						r.y = fs * 0.4;
						r.w = W * 0.94;
						r.h = H * 0.33;

					}

					const u = Math.min( r.w / 10.6, wide ? H * 0.075 : H * 0.036 ), x0 = r.x + ( r.w - u * 10.6 ) / 2;
					const xa = x0 + u * 2, xb = xa + u * 2.1, xc = xb + u * 2.1, xr = xc + u * 2.6, xl = x0 + u * 10.1;
					const yt = r.y + u * 1.9, yb = yt + u * 3.6, ym = ( yt + yb ) / 2;
					// the cell's outline, and what it stands for
					ctx.setLineDash( DASH );
					ctx.strokeStyle = faded( P.ink, 0.35 );
					ctx.lineWidth = 1.2;
					ctx.beginPath();
					ctx.roundRect( xa - u * 1.75, yt - u * 0.8, xr - xa + u * 2.3, yb - yt + u * 1.6, u * 0.3 );
					ctx.stroke();
					ctx.setLineDash( SOLID );
					write( ctx, 'one of the sixty cells in series', xa - u * 1.75, yt - u * 1.25, P.muted, small, 'left' );
					// the wires
					loop[ 0 ] = xa; loop[ 1 ] = yt; loop[ 2 ] = xl; loop[ 3 ] = yt; loop[ 4 ] = xl; loop[ 5 ] = yb; loop[ 6 ] = xa; loop[ 7 ] = yb;
					circuit.wire( ctx, loop, P.ink, 2 );
					line( ctx, xa, yt, xa, yb, P.ink, 2 );
					line( ctx, xb, yt, xb, yb, P.ink, 2 );
					// the series resistance and the shunt
					ctx.fillStyle = P.paper;
					ctx.fillRect( xc + u * 0.3, yt - u * 0.4, xr - xc - u * 0.2, u * 0.8 );
					circuit.resistor( ctx, xc + u * 0.3, yt, xr + u * 0.1, yt, u * 0.26, faded( P.ink, 0.7 ) );
					write( ctx, 'series 5 mΩ', ( xc + xr ) / 2 + u * 0.2, yt - u * 0.55, P.muted, Math.round( small * 0.9 ) );
					circuit.resistor( ctx, xc, yt, xc, yb, u * 0.26, faded( P.ink, 0.7 ) );
					// the load, with an arrow through it because it can be changed
					circuit.resistor( ctx, xl, yt + u * 0.2, xl, yb - u * 0.2, u * 0.3, P.c2 );
					line( ctx, xl - u * 0.75, yb - u * 0.95, xl + u * 0.75, yt + u * 0.95, P.c2, 1.8 );
					ctx.beginPath();
					ctx.moveTo( xl + u * 0.85, yt + u * 0.8 );
					ctx.lineTo( xl + u * 0.38, yt + u * 0.95 );
					ctx.lineTo( xl + u * 0.72, yt + u * 1.3 );
					ctx.closePath();
					ctx.fillStyle = P.c2;
					ctx.fill();
					// the source and the diode
					const lit = Math.abs( c.current[ loaded.source[ 0 ] ] ), Id = c.current[ loaded.diode[ 0 ] ], Ish = c.current[ loaded.shunt[ 0 ] ];
					currentSymbol( ctx, xa, ym, u * 0.6, GOLD );
					rays( ctx, xa, ym - u * 0.2, u, 1 );
					diodeSymbol( ctx, xb, ym, u * 0.42, P.c4 );
					// charge moving: round the loop with the panel's current, and through each branch with its own
					// (each branch in two pieces, either side of its symbol, the second's dots carried on from the first's)
					const rs = u * 0.6, rd = u * 0.42 * 0.8;
					up[ 0 ] = xa; up[ 1 ] = yb; up[ 2 ] = xa; up[ 3 ] = ym + rs;
					up2[ 0 ] = xa; up2[ 1 ] = ym - rs; up2[ 2 ] = xa; up2[ 3 ] = yt;
					down1[ 0 ] = xb; down1[ 1 ] = yt; down1[ 2 ] = xb; down1[ 3 ] = ym - rd;
					down3[ 0 ] = xb; down3[ 1 ] = ym + rd; down3[ 2 ] = xb; down3[ 3 ] = yb;
					down2[ 0 ] = xc; down2[ 1 ] = yt; down2[ 2 ] = xc; down2[ 3 ] = yb;
					circuit.charge( ctx, loop, phase[ 0 ], P.c3, { gap: u * 0.8, radius: 2.3, alpha: 0.9 * smoothstep( 0.02, 0.3, I ) } );
					circuit.charge( ctx, up, phase[ 1 ], GOLD, { gap: u * 0.8, radius: 2.3, alpha: 0.9 * smoothstep( 0.02, 0.3, lit ) } );
					circuit.charge( ctx, up2, phase[ 1 ] - ( yb - yt ) / 2 - rs, GOLD, { gap: u * 0.8, radius: 2.3, alpha: 0.9 * smoothstep( 0.02, 0.3, lit ) } );
					circuit.charge( ctx, down1, phase[ 2 ], P.c4, { gap: u * 0.8, radius: 2.3, alpha: 0.9 * smoothstep( 0.02, 0.3, Id ) } );
					circuit.charge( ctx, down3, phase[ 2 ] - ( yb - yt ) / 2 - rd, P.c4, { gap: u * 0.8, radius: 2.3, alpha: 0.9 * smoothstep( 0.02, 0.3, Id ) } );
					circuit.charge( ctx, down2, phase[ 3 ], faded( P.ink, 0.6 ), { gap: u * 0.8, radius: 2, alpha: 0.7 * smoothstep( 0.002, 0.02, Ish ) } );
					// what each branch carries
					const ly = yb + u * 0.8 + small * 1.1, lx = xa - u * 1.75;
					write( ctx, lightText( lit ), lx, ly, GOLD, small, 'left' );
					write( ctx, diodeText( Id ), lx, ly + small * 1.4, P.c4, small, 'left' );
					write( ctx, shuntText( Ish ), lx, ly + small * 2.8, P.muted, small, 'left' );
					write( ctx, R < 1e-3 ? 'short circuit' : R > 1e4 ? 'open circuit' : loadText( R ), xl + u * 0.4, ly, P.c2, small, 'right' );
					// the sixty cells in their three blocks, each giving a sixtieth of the voltage
					const sw = xl + u * 0.4 - lx, cw = sw / ( CELLS + 2 * 1.5 ), sh = Math.min( cw * 2.2, u * 0.7 ), lift = Math.max( 0, V ) / 60, sy = ly + small * 3.6 + sh * 1.6 + 3;
					for ( let i = 0; i < CELLS; i ++ ) {

						const x = lx + cw * ( i + 1.5 * Math.floor( i / BLOCK ) );
						ctx.fillStyle = LIT;
						ctx.fillRect( x + 0.5, sy, cw - 1, sh );
						ctx.fillStyle = withAlpha( P.c3, 0.75 );
						const bar = sh * 1.6 * lift / 0.7;
						ctx.fillRect( x + 0.5, sy - 3 - bar, cw - 1, bar );

					}

					const stripEnd = sy + sh + small * 1.1;
					write( ctx, cellText( V / 60, V ), lx, stripEnd, P.c3, small, 'left' );

					// --- the plots
					if ( wide ) {

						iv.x = pv.x = W * 0.59;
						iv.w = pv.w = W * 0.38;
						iv.y = fs * 2;
						iv.h = H * 0.33;
						pv.y = iv.y + iv.h + fs * 4.2;
						pv.h = H - fs * 4.6 - pv.y;

					} else {

						iv.x = pv.x = W * 0.12;
						iv.w = pv.w = W * 0.82;
						iv.y = stripEnd + fs * 2.4;
						iv.h = pv.h = ( H - fs * 5.2 - iv.y - fs * 4.2 ) / 2;
						pv.y = iv.y + iv.h + fs * 4.2;

					}

					axes( ctx, iv, VOLT_TICKS, AMP_TICKS, 'volts', 'current, amperes', small );
					axes( ctx, pv, VOLT_TICKS, WATT_TICKS, 'volts', 'power, watts', small );
					// the power as the rectangle under the working point
					ctx.fillStyle = withAlpha( P.c1, 0.13 );
					ctx.fillRect( iv.x, by( iv, I ), bx( iv, V ) - iv.x, iv.y + iv.h - by( iv, I ) );
					// the maker's curve, broad and grey, under the model's
					stroke( ctx, iv, maker.volts, maker.amps, maker.n, false, faded( P.ink, 0.17 ), 6 );
					stroke( ctx, pv, maker.volts, maker.amps, maker.n, true, faded( P.ink, 0.17 ), 6 );
					stroke( ctx, iv, trace.volts, trace.amps, trace.count, false, withAlpha( P.c3, 0.3 ), 1.4 );
					stroke( ctx, pv, trace.volts, trace.amps, trace.count, true, withAlpha( P.c1, 0.3 ), 1.4 );
					stroke( ctx, iv, trace.volts, trace.amps, trace.count, false, P.c3, 2.6, seen[ 0 ], seen[ 1 ] );
					stroke( ctx, pv, trace.volts, trace.amps, trace.count, true, P.c1, 2.6, seen[ 0 ], seen[ 1 ] );
					write( ctx, 'maker’s curve', bx( iv, 13 ), by( iv, 9.83 ) - small * 1.05, P.muted, small, 'left' );
					write( ctx, 'model', bx( iv, 13 ), by( iv, 9.83 ) + small * 1.15, P.c3, small, 'left' );
					write( ctx, gapText( gap ), bx( iv, 13 ), by( iv, 9.83 ) + small * 2.5, P.muted, Math.round( small * 0.9 ), 'left' );
					// the load line, I = V / R, from the corner to the edge of the box
					const edgeV = Math.min( VMAX, IMAX * R );
					ctx.save();
					ctx.beginPath();
					ctx.rect( iv.x, iv.y, iv.w, iv.h );
					ctx.clip();
					line( ctx, iv.x, iv.y + iv.h, bx( iv, edgeV ), by( iv, edgeV / R ), P.c2, 1.6, DASH );
					ctx.restore();
					// the most power, and the working point on both plots
					const mx = bx( iv, best.v );
					ring( ctx, mx, by( iv, best.i ), P.c5 );
					ring( ctx, mx, by( pv, best.p ), P.c5 );
					write( ctx, bestText( best.p, best.v ), mx - 6, by( pv, best.p ) - small * 1.05, P.c5, small, 'right' );
					const ox = bx( iv, V );
					line( ctx, ox, by( iv, I ), ox, by( pv, P0 ), faded( P.ink, 0.25 ), 1, DASH );
					dot( ctx, ox, by( iv, I ), P.c3 );
					dot( ctx, ox, by( pv, P0 ), P.c1 );

					// --- the readings
					const row = H - fs * 1.1;
					if ( wide ) {

						write( ctx, voltsText( V ), W * 0.62, row, P.text, fs );
						write( ctx, ampsText( I ), W * 0.75, row, P.c3, fs );
						write( ctx, wattsText( P0 ), W * 0.89, row, P.c1, fs );

					} else {

						write( ctx, voltsText( V ), W * 0.25, row, P.text, fs );
						write( ctx, ampsText( I ), W * 0.5, row, P.c3, fs );
						write( ctx, wattsText( P0 ), W * 0.76, row, P.c1, fs );

					}

				}
			} );
			fig.loadSlider = fig.slider( loadEl, 'load', {
				label: 'Load, from a short circuit to an open circuit',
				color: P.c2,
				format: ( t ) => {

					const R = ohms( t );
					return R < 1e-3 ? 'short circuit' : R > 1e4 ? 'open circuit' : `${ R.toFixed( 2 ) } ohms`;

				}
			} );
			return fig;

		}
	},
	{
		id: 'iv-weather',
		title: 'More light, more heat',
		text: 'More <span class="naz-c0">light</span> raises the current in proportion but the voltage only a little, while <span class="naz-c5">heat</span> lowers the voltage by about a ninth of a volt for every degree and raises the current hardly at all, and the model, scaled from its fit at 25 degrees in the usual way, lands within a few hundredths of an ampere on the maker’s grey curves at 400, 600 and 800 watts on each square metre, whereas the maker’s drawn curves at 5, 45 and 65 degrees change far less with temperature than the maker’s own printed loss of 0.39 per cent of the power for every degree, which the model follows instead, so that at 65 degrees it gives about 14 watts less than the drawn curve and comes within 4 watts of the <span class="naz-c4">printed figure</span>.',
		controls: [ 'slider', 'slider' ],
		build( container, lightEl, heatEl ) {

			const P = palette(), trace = new Trace( new Panel() ), iv = box( VMAX, IMAX ), pv = box( VMAX, PMAX );
			const snap = ( v, marks, within ) => {

				for ( const m of marks ) if ( Math.abs( v - m ) <= within ) return m;
				return v;

			};

			const toLight = ( t ) => snap( Math.round( 100 + 900 * t ), SNAP_LIGHT, 14 ), toHeat = ( t ) => snap( Math.round( ( - 10 + 85 * t ) * 2 ) / 2, SNAP_TEMPERATURE, 1.3 );
			const bestText = reading( 'most power {0} W at {1} V', 1, 1 ), vocText = reading( 'open circuit {0} V', 2 ), iscText = reading( 'short circuit {0} A', 2 );
			const effText = reading( 'efficiency {0} %', 2 ), makerText = reading( 'maker’s curve {0} W', 1 ), coefText = reading( 'printed coefficient {0} W', 1 );
			const airText = reading( 'cells this warm in still air at {0} °C', 0 ), peakText = reading( '{0} W', 1 );
			let wide = true;
			const fig = new Figure( container, {
				aspect: narrowPage() ? 0.62 : 1.55,
				simulated: true,
				settled: () => trace.done,
				label: 'The panel’s current and power against voltage under a chosen light and cell temperature, over the maker’s curves at four light levels and four temperatures',
				params: { light: 1000, heat: 25 },
				setup() {

					trace.panel.weather( 1000, 25 );
					trace.run();

				},
				resize( f ) {

					wide = f.width >= 600;

				},
				onParam( f ) {

					trace.panel.weather( f.params.light, f.params.heat );
					trace.restart();

				},
				draw( f, ctx ) {

					if ( ! trace.done && ! trace.advance( 90 ) ) f.invalidate( false );
					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), small = Math.round( fs * 0.87 ), G = f.params.light, T = f.params.heat;
					if ( wide ) {

						iv.x = W * 0.07;
						pv.x = W * 0.56;
						iv.w = pv.w = W * 0.4;
						iv.y = pv.y = fs * 2;
						iv.h = pv.h = H - fs * 9.6;

					} else {

						iv.x = pv.x = W * 0.12;
						iv.w = pv.w = W * 0.82;
						iv.y = fs * 2;
						iv.h = pv.h = ( H - fs * 1.1 - fs * 1.45 * 4 - fs * 3.6 - iv.y - fs * 4.2 ) / 2;
						pv.y = iv.y + iv.h + fs * 4.2;

					}

					axes( ctx, iv, VOLT_TICKS, AMP_TICKS, 'volts', 'current, amperes', small );
					axes( ctx, pv, VOLT_TICKS, WATT_TICKS, 'volts', 'power, watts', small );
					// the maker's curves: those of the family nearest the sliders stronger, the one they match strongest
					const nearT = 1 - smoothstep( 0, 8, Math.abs( T - 25 ) ), nearG = 1 - smoothstep( 0, 150, Math.abs( G - 1000 ) );
					let match = null;
					for ( let j = 0; j < MAKER.length; j ++ ) {

						const m = MAKER[ j ], family = m.temperature === 25 ? ( m.light === 1000 ? Math.max( nearT, nearG ) : nearT ) : nearG, hit = m.light === G && m.temperature === T;
						if ( hit ) match = m;
						const color = faded( P.ink, hit ? 0.3 : 0.06 + 0.1 * family ), width = hit ? 6 : 3.5;
						stroke( ctx, iv, m.volts, m.amps, m.n, false, color, width );
						stroke( ctx, pv, m.volts, m.amps, m.n, true, color, width );
						if ( m.temperature === 25 && nearT > 0.01 ) write( ctx, m.name, bx( iv, 1 ), by( iv, m.amps[ 0 ] ) - small * 0.85, P.muted, small, 'left', nearT );

					}

					// the printed coefficient, at the full light only
					const coef = RATINGS.stc.P * ( 1 + COEFFICIENTS.power * ( T - 25 ) ), full = smoothstep( 950, 1000, G ) * smoothstep( 0, 2, Math.abs( T - 25 ) );
					if ( full > 0.01 ) {

						ctx.globalAlpha = full;
						line( ctx, pv.x, by( pv, coef ), pv.x + pv.w, by( pv, coef ), P.c4, 1.6, DASH );
						ctx.globalAlpha = 1;
						write( ctx, 'printed coefficient', pv.x + 6, by( pv, coef ) - small * 0.8, P.c4, small, 'left', full );

					}

					// the model
					stroke( ctx, iv, trace.volts, trace.amps, trace.count, false, P.c3, 2.6 );
					stroke( ctx, pv, trace.volts, trace.amps, trace.count, true, P.c1, 2.6 );
					const bp = trace.peakPower[ 0 ], bv = trace.peakVolts[ 0 ], bi = trace.peakAmps[ 0 ];
					ring( ctx, bx( iv, bv ), by( iv, bi ), P.c5 );
					ring( ctx, bx( pv, bv ), by( pv, bp ), P.c5 );
					write( ctx, peakText( bp ), bx( pv, bv ) - 10, by( pv, bp ) - small * 0.5, P.c5, small, 'right' );
					if ( match !== null && match.temperature !== 25 ) write( ctx, match.name, bx( iv, match.voc ) + 4, by( iv, 0.7 ), P.muted, small, 'left' );

					// the readings
					const lines = wide ? H - fs * 4.6 : pv.y + pv.h + fs * 3.6, gapRow = fs * 1.45, cols = wide ? [ 0.2, 0.5, 0.8 ] : [ 0.5, 0.5, 0.5 ];
					if ( wide ) {

						write( ctx, bestText( bp, bv ), W * cols[ 0 ], lines, P.c1, fs );
						write( ctx, vocText( trace.voc ), W * cols[ 1 ], lines, P.text, fs );
						write( ctx, iscText( trace.isc ), W * cols[ 2 ], lines, P.c3, fs );
						write( ctx, effText( 100 * bp / ( G * RATINGS.area ) ), W * cols[ 0 ], lines + gapRow, P.text, fs );
						if ( match !== null ) write( ctx, makerText( match.pmax ), W * cols[ 1 ], lines + gapRow, P.muted, fs );
						else write( ctx, 'no maker’s curve here', W * cols[ 1 ], lines + gapRow, P.muted, fs );
						if ( full > 0.01 ) write( ctx, coefText( coef ), W * cols[ 2 ], lines + gapRow, P.c4, fs, 'center', full );
						write( ctx, airText( T - cellTemperature( 0, G ) ), W * 0.5, lines + gapRow * 2, P.c5, fs );

					} else {

						write( ctx, bestText( bp, bv ), W * 0.5, lines, P.c1, fs );
						write( ctx, vocText( trace.voc ), W * 0.27, lines + gapRow, P.text, fs );
						write( ctx, iscText( trace.isc ), W * 0.73, lines + gapRow, P.c3, fs );
						write( ctx, effText( 100 * bp / ( G * RATINGS.area ) ), W * 0.27, lines + gapRow * 2, P.text, fs );
						if ( match !== null ) write( ctx, makerText( match.pmax ), W * 0.73, lines + gapRow * 2, P.muted, fs );
						else write( ctx, 'no maker’s curve here', W * 0.73, lines + gapRow * 2, P.muted, fs );
						if ( full > 0.01 ) write( ctx, coefText( coef ), W * 0.5, lines + gapRow * 3, P.c4, fs, 'center', full );
						write( ctx, airText( T - cellTemperature( 0, G ) ), W * 0.5, lines + gapRow * 4, P.c5, fs );

					}

				}
			} );
			fig.slider( lightEl, 'light', { label: 'Sunlight on the panel', color: GOLD, map: toLight, unmap: ( g ) => ( g - 100 ) / 900, format: ( t ) => `${ toLight( t ) } watts per square metre` } );
			fig.slider( heatEl, 'heat', { label: 'Temperature of the cells', color: P.c5, map: toHeat, unmap: ( c ) => ( c + 10 ) / 85, format: ( t ) => `${ toHeat( t ) } degrees Celsius` } );
			return fig;

		}
	},
	{
		id: 'iv-shade',
		title: 'One cell in shade',
		text: 'All sixty cells carry the same current, so one cell in shade, chosen by clicking any cell and darkened with the slider, holds back its whole block of twenty, and when the panel draws more current than that cell’s light can make it is driven to a <span class="naz-c5">reverse voltage</span> of about twelve volts and turns tens of watts into heat, until the <span class="naz-c2">bypass diode</span> across the block carries the rest of the current round it, which gives up that block’s third of the voltage but leaves the panel two <span class="naz-c1">peaks of power</span> where it had one, so that an inverter has to search the whole curve for the higher, whereas without the diodes the panel’s best falls with the shaded cell all the way to nothing, and dragging across the plots holds the panel at any voltage, while the breakdown that stops a real cell’s reverse voltage, which nothing published for this panel gives, is left out.',
		controls: [ 'slider', 'segmented' ],
		build( container, shadeEl, modeEl ) {

			const P = palette(), withDiodes = new Trace( new Panel() ), without = new Trace( new Panel( { bypass: false } ) ), clear = new Trace( new Panel() ).run();
			const traces = [ withDiodes, without ], shaded = new Uint8Array( CELLS ), heat = new Float32Array( CELLS ), volts = new Float32Array( CELLS );
			const blockAmps = new Float32Array( BLOCKS ), diodeAmps = new Float32Array( BLOCKS ), joints = new Float32Array( BLOCKS + 1 );
			const iv = box( VMAX, IMAX ), pv = box( VMAX, PMAX ), geo = { x: 0, y: 0, s: 1, w: 0, h: 0, strip: 0 };
			const paths = [ new Float32Array( 20 ), new Float32Array( 20 ), new Float32Array( 20 ) ], lengths = new Int32Array( BLOCKS );
			const bypassPath = new Float32Array( 4 ), leadIn = new Float32Array( 4 ), leadOut = new Float32Array( 4 );
			const phase = new Float32Array( BLOCKS + 1 ), diodePhase = new Float32Array( BLOCKS );
			let leadAmps = 0, opAmps = 0;
			const opText = reading( 'panel {0} W at {1} V', 1, 1 ), cellText = reading( 'shaded cell {0} V', 1 ), heatText = reading( 'turning {0} W into heat', 1 );
			const diodeText = reading( 'bypass diode {0} A', 2 ), peakText = reading( '{0} W', 1 ), tagText = reading( '{0} V', 1 ), clearText = reading( 'unshaded {0} W', 1 );
			shaded[ 24 ] = 1;
			let wide = true, solvedV = - 1, solvedMode = - 1, solvedVersion = - 1, hot = - 1, manual = - 1, dragging = false;

			function relight( f ) {

				for ( const t of traces ) {

					for ( let i = 0; i < CELLS; i ++ ) t.panel.shade( i, shaded[ i ] ? f.params.shade : 1 );
					t.restart();

				}

				manual = - 1;
				solvedVersion = - 1;

			}

			function cellAt( x, y ) {

				const s = geo.s, u = ( x - geo.x ) / s - MODULE.lip - MODULE.endMargin, v = ( y - geo.y ) / s - MODULE.lip - MODULE.sideMargin;
				const col = Math.floor( u / MODULE.pitch ), row = Math.floor( v / MODULE.pitch );
				if ( col < 0 || col > 9 || row < 0 || row > 5 ) return - 1;
				if ( u - col * MODULE.pitch > MODULE.cell + MODULE.gap * 0.5 || v - row * MODULE.pitch > MODULE.cell + MODULE.gap * 0.5 ) return - 1;
				return stringIndex( row, col );

			}

			function voltsAt( x ) {

				const t = traces[ fig.params.mode ];
				return Math.max( 0, Math.min( t.voc, ( x - iv.x ) / iv.w * VMAX ) );

			}

			const inside = ( b, x, y ) => x >= b.x - 8 && x <= b.x + b.w + 8 && y >= b.y - 8 && y <= b.y + b.h + 8;

			const fig = new Figure( container, {
				aspect: narrowPage() ? 0.5 : 1.12,
				animated: true,
				label: 'A solar panel’s sixty cells seen from the front with one or more of them shaded, the three bypass diodes in the junction box, and the panel’s current and power against voltage with and without the diodes',
				params: { shade: 0.5, mode: 0 },
				setup( f ) {

					relight( f );

				},
				resize( f ) {

					wide = f.width >= 600;

				},
				onParam( f, key ) {

					if ( key === 'shade' ) relight( f );
					else manual = - 1;

				},
				pointer( f, kind, x, y ) {

					if ( kind === 'down' ) {

						const i = cellAt( x, y );
						if ( i >= 0 ) {

							shaded[ i ] = 1 - shaded[ i ];
							relight( f );

						} else if ( inside( iv, x, y ) || inside( pv, x, y ) ) {

							dragging = true;
							manual = voltsAt( x );

						}

					} else if ( kind === 'move' && dragging ) manual = voltsAt( x );
					else if ( kind === 'up' ) dragging = false;
					f.invalidate();

				},
				update( f, dt ) {

					for ( let b = 0; b < BLOCKS; b ++ ) {

						phase[ b ] += dt * 6 * Math.abs( blockAmps[ b ] );
						diodePhase[ b ] += dt * 6 * Math.abs( diodeAmps[ b ] );

					}

					phase[ BLOCKS ] += dt * 6 * leadAmps;

				},
				draw( f, ctx ) {

					let busy = false;
					for ( let j = 0; j < traces.length; j ++ ) if ( ! traces[ j ].done && ! traces[ j ].advance( 60 ) ) busy = true;
					if ( busy ) f.invalidate( false );
					const W = f.width, H = f.height, fs = labelSize( wide ? 15 : 13 ), small = Math.round( fs * 0.87 ), mode = f.params.mode, active = traces[ mode ];

					// the working point: the highest peak, as a sweeping inverter would find it, or where the reader holds it
					const best = active.peaks > 0 ? active.peakVolts[ 0 ] : 0, Vop = manual >= 0 ? Math.min( manual, active.voc ) : best;
					if ( active.done && ( Vop !== solvedV || mode !== solvedMode || active.version !== solvedVersion ) ) {

						const panel = active.panel;
						opAmps = panel.solve( Vop );
						hot = - 1;
						let worst = 0;
						for ( let i = 0; i < CELLS; i ++ ) {

							const v = panel.cellVolts( i ), a = panel.blockAmps( Math.floor( i / BLOCK ) );
							volts[ i ] = v;
							heat[ i ] = v < 0 ? - v * a : 0;
							if ( shaded[ i ] && ( hot < 0 || v < worst ) ) {

								hot = i;
								worst = v;

							}

						}

						for ( let b = 0; b < BLOCKS; b ++ ) {

							blockAmps[ b ] = panel.blockAmps( b );
							diodeAmps[ b ] = panel.bypassAmps( b );

						}

						solvedV = Vop;
						solvedMode = mode;
						solvedVersion = active.version;

					}

					const Iop = active.done ? opAmps : active.at( Vop ), Pop = Vop * Iop;

					// --- the panel from the front, on its side, the junction box at its left end
					geo.w = wide ? W * 0.6 : W * 0.8;
					geo.s = geo.w / MODULE.length;
					geo.h = MODULE.width * geo.s;
					geo.x = wide ? W * 0.1 : W * 0.16;
					geo.y = wide ? fs * 1.6 : fs * 1.5;
					geo.strip = geo.x - ( wide ? W * 0.045 : W * 0.075 );
					const s = geo.s, gx = geo.x, gy = geo.y;
					ctx.fillStyle = FRAME;
					ctx.fillRect( gx, gy, geo.w, geo.h );
					ctx.strokeStyle = faded( P.ink, 0.55 );
					ctx.lineWidth = 1;
					ctx.strokeRect( gx, gy, geo.w, geo.h );
					ctx.fillStyle = BACKSHEET;
					ctx.fillRect( gx + MODULE.lip * s, gy + MODULE.lip * s, ( MODULE.length - 2 * MODULE.lip ) * s, ( MODULE.width - 2 * MODULE.lip ) * s );
					write( ctx, 'the panel from the front, click any cell to shade it', gx + geo.w / 2, gy - fs * 0.8, P.muted, small );
					const c = MODULE.cell * s, k = MODULE.corner * s, rowY = ( row ) => gy + ( MODULE.lip + MODULE.sideMargin + MODULE.cell / 2 + row * MODULE.pitch ) * s;
					for ( let row = 0; row < 6; row ++ ) {

						for ( let col = 0; col < 10; col ++ ) {

							const i = stringIndex( row, col ), x = gx + ( MODULE.lip + MODULE.endMargin + col * MODULE.pitch ) * s, y = gy + ( MODULE.lip + MODULE.sideMargin + row * MODULE.pitch ) * s;
							cellOutline( ctx, x, y, c, k );
							ctx.fillStyle = shaded[ i ] ? SHADES[ Math.round( 15 * f.params.shade ) ] : LIT;
							ctx.fill();
							// five busbars along the row, the way the ribbons run to the next cell
							for ( let bar = 0; bar < 5; bar ++ ) {

								const yy = y + ( MODULE.cell / 2 + ( bar - 2 ) * CS6K.cell.pitch ) * s;
								line( ctx, x + 1, yy, x + c - 1, yy, BUSBAR, 0.8 );

							}

							// the heat in a cell driven backwards
							cellOutline( ctx, x, y, c, k );
							if ( heat[ i ] > 0.2 ) {

								ctx.fillStyle = withAlpha( P.c5, Math.min( 0.6, 0.12 + heat[ i ] / 100 ) );
								ctx.fill();

							}

							if ( shaded[ i ] ) {

								ctx.strokeStyle = P.c0;
								ctx.lineWidth = 2;
								ctx.stroke();

							}

						}

					}

					// the ribbons' path through each block and back to the box, and charge moving along it
					const xL = gx + ( MODULE.lip + MODULE.endMargin * 0.5 ) * s, xR = gx + ( MODULE.length - MODULE.lip - MODULE.endMargin * 0.5 ) * s, xs = geo.strip;
					const firstX = gx + ( MODULE.lip + MODULE.endMargin + MODULE.cell / 2 ) * s;
					joints[ 0 ] = rowY( 0 );
					joints[ 1 ] = ( rowY( 1 ) + rowY( 2 ) ) / 2;
					joints[ 2 ] = ( rowY( 3 ) + rowY( 4 ) ) / 2;
					joints[ 3 ] = rowY( 5 );
					for ( let b = 0; b < BLOCKS; b ++ ) {

						const p = paths[ b ], yTop = rowY( 2 * b ), yBot = rowY( 2 * b + 1 );
						let n = 0;
						p[ n ++ ] = xs; p[ n ++ ] = joints[ b ];
						if ( joints[ b ] !== yTop ) {

							p[ n ++ ] = xL; p[ n ++ ] = joints[ b ];
							p[ n ++ ] = xL; p[ n ++ ] = yTop;

						}

						p[ n ++ ] = firstX; p[ n ++ ] = yTop;
						p[ n ++ ] = xR; p[ n ++ ] = yTop;
						p[ n ++ ] = xR; p[ n ++ ] = yBot;
						p[ n ++ ] = firstX; p[ n ++ ] = yBot;
						if ( joints[ b + 1 ] !== yBot ) {

							p[ n ++ ] = xL; p[ n ++ ] = yBot;
							p[ n ++ ] = xL; p[ n ++ ] = joints[ b + 1 ];

						}

						p[ n ++ ] = xs; p[ n ++ ] = joints[ b + 1 ];
						lengths[ b ] = n;
						ctx.beginPath();
						ctx.moveTo( p[ 0 ], p[ 1 ] );
						for ( let j = 2; j < n; j += 2 ) ctx.lineTo( p[ j ], p[ j + 1 ] );
						ctx.strokeStyle = faded( P.c3, 0.35 );
						ctx.lineWidth = 1.2;
						ctx.stroke();
						circuit.charge( ctx, p.subarray( 0, n ), phase[ b ], P.c3, { gap: 13, radius: 1.9, alpha: 0.9 * smoothstep( 0.03, 0.4, Math.abs( blockAmps[ b ] ) ) } );

					}

					// the junction box on the back, with a diode across each block
					const box2 = wide ? W * 0.032 : W * 0.06, diodeSize = Math.min( 9, ( joints[ 1 ] - joints[ 0 ] ) * 0.14 ), on = mode === 0 ? 1 : 0.18;
					ctx.setLineDash( DASH );
					ctx.strokeStyle = faded( P.ink, 0.35 );
					ctx.lineWidth = 1;
					ctx.beginPath();
					ctx.roundRect( xs - box2 * 0.6, joints[ 0 ] - box2 * 0.6, box2 * 1.2, joints[ 3 ] - joints[ 0 ] + box2 * 1.2, 4 );
					ctx.stroke();
					ctx.setLineDash( SOLID );
					for ( let b = 0; b < BLOCKS; b ++ ) {

						const ym = ( joints[ b ] + joints[ b + 1 ] ) / 2, conducting = smoothstep( 0.05, 0.5, diodeAmps[ b ] );
						ctx.globalAlpha = on;
						line( ctx, xs, joints[ b ], xs, joints[ b + 1 ], P.ink, 1.8 );
						ctx.globalAlpha = 1;
						if ( conducting > 0.01 ) circle( ctx, xs, ym, diodeSize * 2.6, withAlpha( P.c2, 0.22 * conducting ) );
						diodeSymbol( ctx, xs, ym, diodeSize, P.c2, on );
						bypassPath[ 0 ] = xs; bypassPath[ 1 ] = joints[ b ]; bypassPath[ 2 ] = xs; bypassPath[ 3 ] = joints[ b + 1 ];
						circuit.charge( ctx, bypassPath, diodePhase[ b ], P.c2, { gap: 13, radius: 1.9, alpha: 0.9 * conducting } );

					}

					for ( let j = 0; j <= BLOCKS; j ++ ) circle( ctx, xs, joints[ j ], 2.6, P.ink );
					// the cables, minus at the top and plus at the bottom
					const lead = xs - ( wide ? W * 0.03 : W * 0.05 );
					leadIn[ 0 ] = lead; leadIn[ 1 ] = joints[ 0 ]; leadIn[ 2 ] = xs; leadIn[ 3 ] = joints[ 0 ];
					leadOut[ 0 ] = xs; leadOut[ 1 ] = joints[ 3 ]; leadOut[ 2 ] = lead; leadOut[ 3 ] = joints[ 3 ];
					circuit.wire( ctx, leadIn, P.ink, 2 );
					circuit.wire( ctx, leadOut, P.ink, 2 );
					leadAmps = Math.abs( Iop );
					circuit.charge( ctx, leadIn, phase[ BLOCKS ], P.c3, { gap: 13, radius: 1.9, alpha: 0.9 * smoothstep( 0.03, 0.4, leadAmps ) } );
					circuit.charge( ctx, leadOut, phase[ BLOCKS ], P.c3, { gap: 13, radius: 1.9, alpha: 0.9 * smoothstep( 0.03, 0.4, leadAmps ) } );
					write( ctx, '−', lead - 2, joints[ 0 ], P.text, fs, 'right' );
					write( ctx, '+', lead - 2, joints[ 3 ], P.text, fs, 'right' );
					write( ctx, mode === 0 ? 'bypass diodes' : 'no bypass diodes', xs - box2 * 0.6, gy + geo.h + small * 1.1, P.c2, small, 'left' );
					// the voltage across the most shaded cell, on it
					if ( hot >= 0 && active.done ) {

						let row = 0, col = 0;
						for ( let rr = 0; rr < 6; rr ++ ) for ( let cc = 0; cc < 10; cc ++ ) if ( stringIndex( rr, cc ) === hot ) {

							row = rr;
							col = cc;

						}

						const cx = gx + ( MODULE.lip + MODULE.endMargin + MODULE.cell / 2 + col * MODULE.pitch ) * s, cy = rowY( row );
						onDark( ctx, tagText( volts[ hot ] ), cx, cy, volts[ hot ] < 0 ? '#FFD9DE' : '#E8EEF5', small );

					}

					// --- the plots
					if ( wide ) {

						iv.x = W * 0.08;
						pv.x = W * 0.56;
						iv.w = pv.w = W * 0.39;
						iv.y = pv.y = gy + geo.h + fs * 4.2;
						iv.h = pv.h = H - fs * 4.2 - iv.y;

					} else {

						iv.x = pv.x = W * 0.12;
						iv.w = pv.w = W * 0.82;
						iv.y = gy + geo.h + fs * 8.6;
						iv.h = pv.h = ( H - iv.y - fs * 4.2 - fs * 5 ) / 2;
						pv.y = iv.y + iv.h + fs * 4.2;

					}

					axes( ctx, iv, VOLT_TICKS, AMP_TICKS, 'volts', 'current, amperes', small );
					axes( ctx, pv, VOLT_TICKS, WATT_TICKS, 'volts', 'power, watts', small );
					const other = traces[ 1 - mode ];
					stroke( ctx, iv, clear.volts, clear.amps, clear.count, false, faded( P.ink, 0.14 ), 4 );
					stroke( ctx, pv, clear.volts, clear.amps, clear.count, true, faded( P.ink, 0.14 ), 4 );
					stroke( ctx, iv, other.volts, other.amps, other.count, false, faded( P.ink, 0.4 ), 1.5, 0, Infinity, DASH );
					stroke( ctx, pv, other.volts, other.amps, other.count, true, faded( P.ink, 0.4 ), 1.5, 0, Infinity, DASH );
					stroke( ctx, iv, active.volts, active.amps, active.count, false, P.c3, 2.6 );
					stroke( ctx, pv, active.volts, active.amps, active.count, true, P.c1, 2.6 );
					write( ctx, clearText( clear.peakPower[ 0 ] ), bx( pv, clear.peakVolts[ 0 ] ) - 8, by( pv, clear.peakPower[ 0 ] ) - small * 0.7, P.muted, small, 'right' );
					write( ctx, mode === 0 ? 'dashed: without diodes' : 'dashed: with diodes', iv.x + iv.w, iv.y - small * 0.95, P.muted, small, 'right' );
					for ( let j = 0; j < active.peaks; j ++ ) {

						const x = bx( pv, active.peakVolts[ j ] ), y = by( pv, active.peakPower[ j ] ), color = j === 0 ? P.c5 : P.muted;
						ring( ctx, x, y, color );
						write( ctx, peakText( active.peakPower[ j ] ), x, y - small * 1.25, color, small );

					}

					if ( pv.x === iv.x ) line( ctx, bx( iv, Vop ), by( iv, Iop ), bx( pv, Vop ), by( pv, Pop ), faded( P.ink, 0.25 ), 1, DASH );
					dot( ctx, bx( iv, Vop ), by( iv, Iop ), P.c3 );
					dot( ctx, bx( pv, Vop ), by( pv, Pop ), P.c1 );

					// --- the readings
					let worstDiode = 0;
					for ( let b = 0; b < BLOCKS; b ++ ) worstDiode = Math.max( worstDiode, diodeAmps[ b ] );
					const any = hot >= 0, tracking = manual < 0 ? 'held at its best point' : 'held where you put it';
					if ( wide ) {

						const rx = gx + geo.w + W * 0.03, ry = gy + fs * 0.6, step = fs * 1.5;
						write( ctx, opText( Pop, Vop ), rx, ry, P.c1, fs, 'left' );
						write( ctx, tracking, rx, ry + step, P.muted, small, 'left' );
						write( ctx, any ? cellText( volts[ hot ] ) : 'no cell shaded', rx, ry + step * 2.2, P.c5, fs, 'left' );
						if ( any ) write( ctx, heatText( heat[ hot ] ), rx, ry + step * 3.2, P.c5, fs, 'left' );
						if ( mode === 0 ) write( ctx, diodeText( worstDiode ), rx, ry + step * 4.4, P.c2, fs, 'left' );

					} else {

						const ry = gy + geo.h + fs * 2.9, step = fs * 1.4;
						write( ctx, opText( Pop, Vop ), W * 0.5, ry, P.c1, fs );
						write( ctx, any ? cellText( volts[ hot ] ) : 'no cell shaded', W * 0.27, ry + step, P.c5, fs );
						if ( any ) write( ctx, heatText( heat[ hot ] ), W * 0.73, ry + step, P.c5, small );
						if ( mode === 0 ) write( ctx, diodeText( worstDiode ), W * 0.27, ry + step * 2, P.c2, fs );
						write( ctx, tracking, W * ( mode === 0 ? 0.73 : 0.5 ), ry + step * 2, P.muted, small );

					}

				}
			} );
			fig.slider( shadeEl, 'shade', { label: 'Light reaching the shaded cells', color: GOLD, format: ( t ) => `${ Math.round( t * 100 ) } per cent of the sunlight` } );
			fig.segmented( modeEl, 'mode', [ 'With bypass diodes', 'Without' ], { label: 'Bypass diodes' } );
			return fig;

		}
	}
];
