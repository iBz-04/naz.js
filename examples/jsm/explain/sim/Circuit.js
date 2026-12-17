const RESISTOR = 0, CAPACITOR = 1, INDUCTOR = 2, VOLTAGE = 3, CURRENT = 4, SWITCH = 5, DIODE = 6, MOSFET = 7, TRANSFORMER = 8, BATTERY = 9;
const CONSTANT = 0, SINE = 1, FUNCTION = 2;
const THERMAL = 0.025852; // V, k T / q at 300 K
const GMIN = 1e-12; // S, from every node to ground and across every junction, so that nothing floats
const STRIDE = 8; // numbers kept for each element

/**
 * An electric circuit stepped through time by modified nodal analysis. The unknowns are the
 * voltage of every node but ground and the current through every element whose voltage is
 * fixed by its own equation (sources, inductors, batteries and transformers); capacitors and
 * inductors are integrated by the trapezoidal rule, or by backward Euler when `method` is
 * `'euler'`, and diodes and transistors are solved at every step by damped Newton iteration.
 * The matrix is assembled again only when the circuit, the step or a switch changes, and a
 * circuit without diodes or transistors is factorised once and then only back-substituted, so
 * a step creates no objects.
 *
 * Node 0 is ground. Every element has a first and a second terminal, its current is counted
 * through it from the first to the second, and its power is what it takes in, so a source or
 * battery that delivers energy shows a negative current and a negative power. A source given
 * as `( plus, minus )` that drives a load therefore reads, for example, - 0.3 A and - 0.9 W.
 *
 * Check by hand, five volts charging one microfarad through a kilohm:
 *
 *     const c = new Circuit(), a = c.node(), b = c.node();
 *     c.voltageSource( a, 0, 5 ); c.resistor( a, b, 1000 ); c.capacitor( b, 0, 1e-6 );
 *     c.run( 1e-3, 100 );
 *
 * leaves c.voltage[ b ] at 5 ( 1 - 1 / e ) = 3.161 V after one time constant.
 */
export class Circuit {

	/**
	 * @param {Object} [o]
	 * @param {number} [o.nodes=64] - The most nodes, ground and the inner node of every diode with a series resistance included.
	 * @param {number} [o.elements=128] - The most elements, the body diode of a transistor and the magnetising inductance of a transformer included.
	 * @param {'trapezoidal'|'euler'} [o.method='trapezoidal'] - How capacitors and inductors are integrated.
	 * @param {number} [o.iterations=60] - Most Newton iterations in a step.
	 * @param {number} [o.tolerance=1e-6] - Change in a voltage, V, or a current, A, below which Newton iteration stops.
	 */
	constructor( { nodes = 64, elements = 128, method = 'trapezoidal', iterations = 60, tolerance = 1e-6 } = {} ) {

		/** Voltage of every node, V; `voltage[ 0 ]` is ground and stays at zero. */
		this.voltage = new Float64Array( nodes );
		/** Current through every element from its first terminal to its second, A. */
		this.current = new Float64Array( elements );
		/** Voltage of every element's first terminal over its second, V (the primary for a transformer). */
		this.across = new Float64Array( elements );
		/** Power every element takes in, W; negative for one that delivers energy. */
		this.power = new Float64Array( elements );
		/** State of charge of every battery, 0 to 1. */
		this.soc = new Float64Array( elements );
		/** The inner element that another one made: the body diode of a transistor, the magnetising inductance of a transformer, or -1. */
		this.inner = new Int32Array( elements ).fill( - 1 );
		this.method = method;
		this.maxIterations = iterations;
		this.tolerance = tolerance;
		/** Simulated time, s. */
		this.time = 0;
		/** Newton iterations the last step took, and whether they settled. */
		this.iterations = 0;
		this.converged = true;
		/** True when the last step met a circuit with no unique answer, such as two sources in parallel. */
		this.singular = false;
		this.nodes = 1;
		this.elements = 0;
		this.couplings = 0;
		this._kind = new Uint8Array( elements );
		this._t = new Int32Array( elements * 4 ); // terminals: first, second, then the gate, the inner node or the secondary
		this._p = new Float64Array( elements * STRIDE );
		this._fn = new Array( elements ).fill( null ); // a source's function of time, or a battery's voltage curve
		this._branch = new Int32Array( elements ).fill( - 1 );
		this._hv = new Float64Array( elements ); // the voltage and current at the end of the last step
		this._hi = new Float64Array( elements );
		this._vj = new Float64Array( elements ); // the junction voltage Newton iteration is working from
		this._c1 = new Int32Array( elements );
		this._c2 = new Int32Array( elements );
		this._cm = new Float64Array( elements );
		this._dim = 0;
		this._A = this._W = this._z = this._y = this._x = this._xo = null;
		this._perm = null;
		this._laid = false; // the unknowns are numbered
		this._stamped = false; // the linear part of the matrix is assembled for `_h` and `_euler`
		this._factored = false; // a linear circuit's matrix is factorised
		this._h = 0;
		this._euler = false;
		this._nonlinear = false;
		this._kick = true; // the next step is taken by backward Euler, after a jump

	}

	/**
	 * Adds a node.
	 *
	 * @return {number} Its index; ground is 0.
	 */
	node() {

		if ( this.nodes >= this.voltage.length ) throw new Error( 'Circuit: too many nodes' );
		this._laid = false;
		return this.nodes ++;

	}

	/**
	 * @param {number} a
	 * @param {number} b
	 * @param {number} ohms
	 * @return {number} The element's index.
	 */
	resistor( a, b, ohms ) {

		const e = this._add( RESISTOR, a, b );
		this._p[ e * STRIDE ] = ohms;
		return e;

	}

	/**
	 * @param {number} a
	 * @param {number} b
	 * @param {number} farads
	 * @param {number} [volts=0] - Its voltage at the start.
	 * @return {number} The element's index.
	 */
	capacitor( a, b, farads, volts = 0 ) {

		const e = this._add( CAPACITOR, a, b );
		this._p[ e * STRIDE ] = farads;
		this._p[ e * STRIDE + 1 ] = volts;
		this._hv[ e ] = volts;
		return e;

	}

	/**
	 * @param {number} a
	 * @param {number} b
	 * @param {number} henries
	 * @param {number} [amps=0] - Its current at the start, from `a` to `b`.
	 * @return {number} The element's index.
	 */
	inductor( a, b, henries, amps = 0 ) {

		const e = this._add( INDUCTOR, a, b );
		this._p[ e * STRIDE ] = henries;
		this._p[ e * STRIDE + 1 ] = amps;
		this._hi[ e ] = amps;
		return e;

	}

	/**
	 * Couples two inductors magnetically, with a mutual inductance of k √( L1 L2 ). Both are
	 * wound the same way, so a current into the first terminal of either drives flux the same way.
	 *
	 * @param {number} first - An inductor.
	 * @param {number} second - Another inductor.
	 * @param {number} k - Coupling, below 1.
	 * @return {number} The coupling's index.
	 */
	couple( first, second, k ) {

		const c = this.couplings ++, p = this._p;
		this._c1[ c ] = first;
		this._c2[ c ] = second;
		this._cm[ c ] = k * Math.sqrt( p[ first * STRIDE ] * p[ second * STRIDE ] );
		this._stamped = this._factored = false;
		return c;

	}

	/**
	 * A voltage source that holds `plus` at `value` volts over `minus`.
	 *
	 * @param {number} plus
	 * @param {number} minus
	 * @param {number|{amplitude:number,frequency:number,phase?:number,offset?:number}|function(number):number} value - Volts, a sine wave, or a function of time in seconds.
	 * @return {number} The element's index.
	 */
	voltageSource( plus, minus, value ) {

		const e = this._add( VOLTAGE, plus, minus );
		this.setValue( e, value );
		return e;

	}

	/**
	 * A current source that drives `value` amperes through itself from `a` to `b`, and so into node `b`.
	 *
	 * @param {number} a
	 * @param {number} b
	 * @param {number|{amplitude:number,frequency:number,phase?:number,offset?:number}|function(number):number} value - Amperes, a sine wave, or a function of time in seconds.
	 * @return {number} The element's index.
	 */
	currentSource( a, b, value ) {

		const e = this._add( CURRENT, a, b );
		this.setValue( e, value );
		return e;

	}

	/**
	 * A switch, a small resistance when closed and a very large one when open.
	 *
	 * @param {number} a
	 * @param {number} b
	 * @param {boolean} [closed=false]
	 * @param {Object} [o]
	 * @param {number} [o.on=0.001] - Resistance when closed, Ω.
	 * @param {number} [o.off=1e9] - Resistance when open, Ω.
	 * @return {number} The element's index.
	 */
	switch( a, b, closed = false, { on = 0.001, off = 1e9 } = {} ) {

		const e = this._add( SWITCH, a, b ), p = this._p;
		p[ e * STRIDE ] = closed ? 1 : 0;
		p[ e * STRIDE + 1 ] = 1 / on;
		p[ e * STRIDE + 2 ] = 1 / off;
		return e;

	}

	/**
	 * Opens or closes a switch. The next step is taken by backward Euler, which lets the jump
	 * settle without the ringing the trapezoidal rule would give it.
	 *
	 * @param {number} e - A switch.
	 * @param {boolean} closed
	 */
	setSwitch( e, closed ) {

		const i = e * STRIDE, v = closed ? 1 : 0;
		if ( this._p[ i ] === v ) return;
		this._p[ i ] = v;
		this._stamped = this._factored = false;
		this._kick = true;

	}

	/**
	 * Whether a switch is closed.
	 *
	 * @param {number} e
	 * @return {boolean}
	 */
	closed( e ) {

		return this._p[ e * STRIDE ] === 1;

	}

	/**
	 * A diode from anode to cathode that follows the Shockley equation, I = Is ( exp( V / n Vt ) - 1 ),
	 * behind a series resistance. It can be given its saturation current directly, or the forward
	 * voltage it shows at one current, which is how a datasheet describes a light-emitting diode.
	 *
	 * @param {number} anode
	 * @param {number} cathode
	 * @param {Object} [o]
	 * @param {number} [o.saturation=1e-14] - Is, A.
	 * @param {number} [o.emission=1] - n; about 2 for a light-emitting diode.
	 * @param {number} [o.series=0] - Series resistance, Ω.
	 * @param {number} [o.forward] - Forward voltage at the current `at`, V; sets the saturation current.
	 * @param {number} [o.at] - The current at which `forward` is measured, A.
	 * @param {number} [o.thermal=0.025852] - Vt, V.
	 * @return {number} The element's index.
	 */
	diode( anode, cathode, { saturation = 1e-14, emission = 1, series = 0, forward, at, thermal = THERMAL } = {} ) {

		const nvt = emission * thermal;
		if ( forward !== undefined && at !== undefined ) saturation = at / Math.expm1( ( forward - at * series ) / nvt );
		const inner = series > 0 ? this.node() : anode;
		const e = this._add( DIODE, anode, cathode ), p = this._p;
		this._t[ e * 4 + 2 ] = inner;
		p[ e * STRIDE ] = saturation;
		p[ e * STRIDE + 1 ] = nvt;
		p[ e * STRIDE + 2 ] = series;
		p[ e * STRIDE + 3 ] = nvt * Math.log( nvt / ( Math.SQRT2 * saturation ) ); // above this, Newton steps are damped
		return e;

	}

	/**
	 * A field-effect transistor as the switch it is used as: its channel from drain to source has a
	 * small resistance once the gate is past the threshold over the source and a very large one
	 * below it, with a smooth step between them, and a body diode lies across it the other way. The
	 * body diode is the element in `inner[ e ]`.
	 *
	 * @param {number} drain
	 * @param {number} source
	 * @param {number} gate
	 * @param {Object} [o]
	 * @param {number} [o.threshold=2] - Gate voltage over the source at which the channel is half open, V.
	 * @param {number} [o.on=0.01] - Resistance of the open channel, Ω.
	 * @param {number} [o.off=1e9] - Resistance of the closed channel, Ω.
	 * @param {number} [o.sharpness=0.05] - Width of the step from closed to open, V.
	 * @param {'n'|'p'} [o.channel='n'] - A p-channel transistor opens when its gate is below its source.
	 * @param {Object|boolean} [o.body=true] - Options for the body diode, as for `diode`, or false for none.
	 * @return {number} The element's index.
	 */
	mosfet( drain, source, gate, { threshold = 2, on = 0.01, off = 1e9, sharpness = 0.05, channel = 'n', body = true } = {} ) {

		const e = this._add( MOSFET, drain, source ), p = this._p;
		this._t[ e * 4 + 2 ] = gate;
		p[ e * STRIDE ] = threshold;
		p[ e * STRIDE + 1 ] = 1 / on;
		p[ e * STRIDE + 2 ] = 1 / off;
		p[ e * STRIDE + 3 ] = sharpness;
		p[ e * STRIDE + 4 ] = channel === 'p' ? - 1 : 1;
		if ( body ) {

			const d = body === true ? { forward: 0.8, at: 1 } : body;
			this.inner[ e ] = channel === 'p' ? this.diode( drain, source, d ) : this.diode( source, drain, d );

		}

		return e;

	}

	/**
	 * An ideal transformer with `ratio` turns on the primary for every turn on the secondary, so
	 * that the secondary's voltage is the primary's divided by the ratio, with a magnetising
	 * inductance across the primary that draws the current which magnetises the core. Current
	 * into `p1` comes out of `s1` multiplied by the ratio. The element's current is the primary
	 * current that is passed on, and the magnetising inductance is the element in `inner[ e ]`.
	 *
	 * @param {number} p1
	 * @param {number} p2
	 * @param {number} s1
	 * @param {number} s2
	 * @param {Object} [o]
	 * @param {number} [o.ratio=1] - Primary turns over secondary turns.
	 * @param {number} [o.magnetising=0] - H, seen from the primary; 0 for none.
	 * @return {number} The element's index.
	 */
	transformer( p1, p2, s1, s2, { ratio = 1, magnetising = 0 } = {} ) {

		const e = this._add( TRANSFORMER, p1, p2 );
		this._t[ e * 4 + 2 ] = s1;
		this._t[ e * 4 + 3 ] = s2;
		this._p[ e * STRIDE ] = ratio;
		if ( magnetising > 0 ) this.inner[ e ] = this.inductor( p1, p2, magnetising );
		return e;

	}

	/**
	 * A battery: an open-circuit voltage that falls as it discharges, behind an internal
	 * resistance. Its state of charge follows the charge that leaves it and is kept in `soc[ e ]`.
	 *
	 * @param {number} plus
	 * @param {number} minus
	 * @param {Object} [o]
	 * @param {number|ArrayLike<number>|function(number):number} [o.voltage=3.7] - Open-circuit voltage: constant, a flat list of state-of-charge and voltage pairs in rising order, or a function of the state of charge.
	 * @param {number} [o.resistance=0.05] - Internal resistance, Ω.
	 * @param {number} [o.capacity=1] - A h.
	 * @param {number} [o.charge=1] - State of charge at the start, 0 to 1.
	 * @return {number} The element's index.
	 */
	battery( plus, minus, { voltage = 3.7, resistance = 0.05, capacity = 1, charge = 1 } = {} ) {

		const e = this._add( BATTERY, plus, minus ), p = this._p;
		p[ e * STRIDE ] = typeof voltage === 'number' ? voltage : 0;
		p[ e * STRIDE + 1 ] = resistance;
		p[ e * STRIDE + 2 ] = capacity * 3600;
		p[ e * STRIDE + 3 ] = charge;
		this._fn[ e ] = typeof voltage === 'number' ? null : voltage;
		this.soc[ e ] = charge;
		return e;

	}

	/**
	 * The open-circuit voltage of a battery at a state of charge.
	 *
	 * @param {number} e - A battery.
	 * @param {number} [soc] - Defaults to its present state of charge.
	 * @return {number} V.
	 */
	openVoltage( e, soc = this.soc[ e ] ) {

		const curve = this._fn[ e ];
		if ( curve === null ) return this._p[ e * STRIDE ];
		if ( typeof curve === 'function' ) return curve( soc );
		const n = curve.length;
		if ( soc <= curve[ 0 ] ) return curve[ 1 ];
		for ( let i = 2; i < n; i += 2 ) {

			if ( soc <= curve[ i ] ) {

				const s0 = curve[ i - 2 ], v0 = curve[ i - 1 ];
				return v0 + ( curve[ i + 1 ] - v0 ) * ( soc - s0 ) / ( curve[ i ] - s0 );

			}

		}

		return curve[ n - 1 ];

	}

	/**
	 * Changes an element's value: the resistance of a resistor, the capacitance of a capacitor,
	 * the inductance of an inductor or what a source gives.
	 *
	 * @param {number} e
	 * @param {number|{amplitude:number,frequency:number,phase?:number,offset?:number}|function(number):number} value
	 */
	setValue( e, value ) {

		const kind = this._kind[ e ], p = this._p, i = e * STRIDE;
		if ( kind === VOLTAGE || kind === CURRENT ) {

			this._fn[ e ] = null;
			if ( typeof value === 'number' ) {

				p[ i + 4 ] = CONSTANT;
				p[ i ] = value;

			} else if ( typeof value === 'function' ) {

				p[ i + 4 ] = FUNCTION;
				this._fn[ e ] = value;

			} else {

				p[ i + 4 ] = SINE;
				p[ i ] = value.amplitude;
				p[ i + 1 ] = value.frequency;
				p[ i + 2 ] = value.phase || 0;
				p[ i + 3 ] = value.offset || 0;

			}

			return;

		}

		if ( p[ i ] === value ) return;
		p[ i ] = value;
		this._stamped = this._factored = false;

	}

	/** Puts the circuit back at time zero, with every capacitor, inductor and battery as it was made. */
	reset() {

		const p = this._p;
		this.time = 0;
		this.voltage.fill( 0 );
		this.current.fill( 0 );
		this.across.fill( 0 );
		this.power.fill( 0 );
		this._hv.fill( 0 );
		this._hi.fill( 0 );
		this._vj.fill( 0 );
		if ( this._x !== null ) this._x.fill( 0 );
		for ( let e = 0; e < this.elements; e ++ ) {

			const k = this._kind[ e ];
			if ( k === CAPACITOR ) this._hv[ e ] = p[ e * STRIDE + 1 ];
			if ( k === INDUCTOR ) this._hi[ e ] = p[ e * STRIDE + 1 ];
			if ( k === BATTERY ) this.soc[ e ] = p[ e * STRIDE + 3 ];

		}

		this._kick = true;

	}

	/** Removes every node and element. */
	clear() {

		this.nodes = 1;
		this.elements = this.couplings = 0;
		this.inner.fill( - 1 );
		this._fn.fill( null );
		this._laid = this._stamped = this._factored = false;
		this.reset();

	}

	/**
	 * Advances the circuit by one step.
	 *
	 * @param {number} h - s.
	 * @return {this}
	 */
	step( h ) {

		if ( ! ( h > 0 ) || this.elements === 0 ) return this;
		if ( ! this._laid ) this._layout();
		const euler = this.method === 'euler' || this._kick;
		if ( ! this._stamped || h !== this._h || euler !== this._euler ) this._stamp( h, euler );
		const t = this.time + h;
		this._rhs( t, h, euler );
		const ok = this._nonlinear ? this._newton() : this._linear();
		if ( ok ) this._update( h, euler );
		this.time = t;
		this._kick = false;
		return this;

	}

	/**
	 * Advances the circuit by `duration` in equal steps.
	 *
	 * @param {number} duration - s.
	 * @param {number} [substeps=1]
	 * @return {this}
	 */
	run( duration, substeps = 1 ) {

		const h = duration / substeps;
		for ( let i = 0; i < substeps; i ++ ) this.step( h );
		return this;

	}

	_add( kind, a, b ) {

		if ( this.elements >= this.current.length ) throw new Error( 'Circuit: too many elements' );
		const e = this.elements ++;
		this._kind[ e ] = kind;
		this._t[ e * 4 ] = a;
		this._t[ e * 4 + 1 ] = b;
		this._t[ e * 4 + 2 ] = this._t[ e * 4 + 3 ] = 0;
		this._p.fill( 0, e * STRIDE, e * STRIDE + STRIDE );
		this._fn[ e ] = null;
		this._hv[ e ] = this._hi[ e ] = this._vj[ e ] = 0;
		this.inner[ e ] = - 1;
		this._laid = false;
		return e;

	}

	/** Numbers the unknowns and sizes the matrix; only after the circuit changes. */
	_layout() {

		let n = this.nodes - 1;
		this._nonlinear = false;
		for ( let e = 0; e < this.elements; e ++ ) {

			const k = this._kind[ e ];
			this._branch[ e ] = k === INDUCTOR || k === VOLTAGE || k === TRANSFORMER || k === BATTERY ? n ++ : - 1;
			if ( k === DIODE || k === MOSFET ) this._nonlinear = true;

		}

		if ( n !== this._dim || this._A === null ) {

			this._A = new Float64Array( n * n );
			this._W = new Float64Array( n * n );
			this._z = new Float64Array( n );
			this._y = new Float64Array( n );
			this._x = new Float64Array( n );
			this._xo = new Float64Array( n );
			this._perm = new Int32Array( n );

		}

		this._dim = n;
		this._laid = true;
		this._stamped = this._factored = false;

	}

	/** Assembles the part of the matrix that stays the same from step to step. */
	_stamp( h, euler ) {

		const A = this._A, n = this._dim, p = this._p, t = this._t, f = euler ? 1 : 2;
		A.fill( 0 );
		for ( let i = 0; i < this.nodes - 1; i ++ ) A[ i * n + i ] = GMIN;
		for ( let e = 0; e < this.elements; e ++ ) {

			const a = t[ e * 4 ] - 1, b = t[ e * 4 + 1 ] - 1, k = this._branch[ e ], i = e * STRIDE;
			switch ( this._kind[ e ] ) {

				case RESISTOR: conductance( A, n, a, b, 1 / p[ i ] ); break;
				case SWITCH: conductance( A, n, a, b, p[ i ] === 1 ? p[ i + 1 ] : p[ i + 2 ] ); break;
				case CAPACITOR: conductance( A, n, a, b, f * p[ i ] / h ); break;
				case DIODE: if ( p[ i + 2 ] > 0 ) conductance( A, n, a, t[ e * 4 + 2 ] - 1, 1 / p[ i + 2 ] ); break;
				case INDUCTOR:
					branch( A, n, a, b, k, 1 );
					A[ k * n + k ] -= f * p[ i ] / h;
					break;
				case VOLTAGE:
					branch( A, n, a, b, k, 1 );
					break;
				case BATTERY:
					branch( A, n, a, b, k, 1 );
					A[ k * n + k ] -= p[ i + 1 ];
					break;
				case TRANSFORMER:
					branch( A, n, a, b, k, 1 );
					branch( A, n, t[ e * 4 + 2 ] - 1, t[ e * 4 + 3 ] - 1, k, - p[ i ] );
					break;

			}

		}

		for ( let c = 0; c < this.couplings; c ++ ) {

			const k1 = this._branch[ this._c1[ c ] ], k2 = this._branch[ this._c2[ c ] ], m = f * this._cm[ c ] / h;
			A[ k1 * n + k2 ] -= m;
			A[ k2 * n + k1 ] -= m;

		}

		this._h = h;
		this._euler = euler;
		this._stamped = true;
		this._factored = false;

	}

	/** The value of a source at time `t`. */
	_source( e, t ) {

		const p = this._p, i = e * STRIDE, mode = p[ i + 4 ];
		if ( mode === CONSTANT ) return p[ i ];
		if ( mode === SINE ) return p[ i + 3 ] + p[ i ] * Math.sin( 2 * Math.PI * p[ i + 1 ] * t + p[ i + 2 ] );
		return this._fn[ e ]( t );

	}

	/** Assembles the right-hand side for the step that ends at `t`. */
	_rhs( t, h, euler ) {

		const z = this._z, p = this._p, T = this._t, f = euler ? 1 : 2;
		z.fill( 0 );
		for ( let e = 0; e < this.elements; e ++ ) {

			const a = T[ e * 4 ] - 1, b = T[ e * 4 + 1 ] - 1, k = this._branch[ e ], i = e * STRIDE;
			switch ( this._kind[ e ] ) {

				case CAPACITOR: {

					// i = G v + q, where q carries the state of the last step
					const g = f * p[ i ] / h, q = euler ? - g * this._hv[ e ] : - g * this._hv[ e ] - this._hi[ e ];
					if ( a >= 0 ) z[ a ] -= q;
					if ( b >= 0 ) z[ b ] += q;
					break;

				}

				case INDUCTOR:
					z[ k ] = - f * p[ i ] / h * this._hi[ e ] - ( euler ? 0 : this._hv[ e ] );
					break;
				case VOLTAGE:
					z[ k ] = this._source( e, t );
					break;
				case CURRENT: {

					const s = this._source( e, t );
					this.current[ e ] = s;
					if ( a >= 0 ) z[ a ] -= s;
					if ( b >= 0 ) z[ b ] += s;
					break;

				}

				case BATTERY:
					z[ k ] = this.openVoltage( e );
					break;

			}

		}

		for ( let c = 0; c < this.couplings; c ++ ) {

			const e1 = this._c1[ c ], e2 = this._c2[ c ], m = f * this._cm[ c ] / h;
			z[ this._branch[ e1 ] ] -= m * this._hi[ e2 ];
			z[ this._branch[ e2 ] ] -= m * this._hi[ e1 ];

		}

	}

	/** Solves a circuit with no diodes or transistors, factorising its matrix only when it has changed. */
	_linear() {

		const n = this._dim, W = this._W, x = this._x;
		if ( ! this._factored ) {

			W.set( this._A );
			this.singular = ! factor( W, this._perm, n );
			this._factored = ! this.singular;
			if ( this.singular ) return false;

		}

		x.set( this._z );
		solve( W, this._perm, n, x );
		this.iterations = 1;
		this.converged = true;
		return true;

	}

	/** Solves a circuit with diodes or transistors by Newton iteration, limiting how far a junction's voltage moves in one go. */
	_newton() {

		const n = this._dim, W = this._W, y = this._y, x = this._x, xo = this._xo, p = this._p, T = this._t, tol = this.tolerance;
		this.converged = false;
		this.singular = false;
		let it = 0;
		while ( it < this.maxIterations && ! this.converged ) {

			it ++;
			W.set( this._A );
			y.set( this._z );
			for ( let e = 0; e < this.elements; e ++ ) {

				const kind = this._kind[ e ], i = e * STRIDE;
				if ( kind === DIODE ) {

					const a = T[ e * 4 + 2 ] - 1, b = T[ e * 4 + 1 ] - 1, v = this._vj[ e ];
					const is = p[ i ], nvt = p[ i + 1 ], ex = expLimited( v / nvt );
					const g = is * ex.slope / nvt + GMIN, q = is * ( ex.value - 1 ) - is * ex.slope / nvt * v;
					conductance( W, n, a, b, g );
					if ( a >= 0 ) y[ a ] -= q;
					if ( b >= 0 ) y[ b ] += q;

				} else if ( kind === MOSFET ) {

					const d = T[ e * 4 ] - 1, s = T[ e * 4 + 1 ] - 1, gt = T[ e * 4 + 2 ] - 1;
					const vd = d >= 0 ? x[ d ] : 0, vs = s >= 0 ? x[ s ] : 0, vg = gt >= 0 ? x[ gt ] : 0;
					const vgs = vg - vs, vds = vd - vs;
					channel( p, i, vgs );
					const g = _ch[ 0 ], gm = _ch[ 1 ] * vds;
					// i = G vds + gm ( vgs - vgs0 ), the channel linearised about the last iterate
					conductance( W, n, d, s, g );
					if ( d >= 0 ) {

						if ( gt >= 0 ) W[ d * n + gt ] += gm;
						if ( s >= 0 ) W[ d * n + s ] -= gm;
						y[ d ] += gm * vgs;

					}

					if ( s >= 0 ) {

						if ( gt >= 0 ) W[ s * n + gt ] -= gm;
						W[ s * n + s ] += gm;
						y[ s ] -= gm * vgs;

					}

				}

			}

			if ( ! factor( W, this._perm, n ) ) {

				this.singular = true;
				break;

			}

			xo.set( x );
			x.set( y );
			solve( W, this._perm, n, x );
			let settled = true;
			for ( let k = 0; k < n; k ++ ) if ( Math.abs( x[ k ] - xo[ k ] ) > tol * ( 1 + Math.abs( x[ k ] ) ) ) settled = false;
			for ( let e = 0; e < this.elements; e ++ ) {

				if ( this._kind[ e ] !== DIODE ) continue;
				const a = T[ e * 4 + 2 ] - 1, b = T[ e * 4 + 1 ] - 1, i = e * STRIDE;
				const v = ( a >= 0 ? x[ a ] : 0 ) - ( b >= 0 ? x[ b ] : 0 ), old = this._vj[ e ];
				const lim = limitJunction( v, old, p[ i + 1 ], p[ i + 3 ] );
				if ( lim !== v || Math.abs( v - old ) > tol * ( 1 + Math.abs( v ) ) ) settled = false;
				this._vj[ e ] = lim;

			}

			this.converged = settled;

		}

		this.iterations = it;
		return ! this.singular;

	}

	/** Reads the solution into the arrays a figure draws from, and keeps what the next step needs. */
	_update( h, euler ) {

		const x = this._x, p = this._p, T = this._t, V = this.voltage, f = euler ? 1 : 2;
		for ( let k = 1; k < this.nodes; k ++ ) V[ k ] = x[ k - 1 ];
		for ( let e = 0; e < this.elements; e ++ ) {

			const i = e * STRIDE, k = this._branch[ e ], v = V[ T[ e * 4 ] ] - V[ T[ e * 4 + 1 ] ];
			let c = 0;
			switch ( this._kind[ e ] ) {

				case RESISTOR: c = v / p[ i ]; break;
				case SWITCH: c = v * ( p[ i ] === 1 ? p[ i + 1 ] : p[ i + 2 ] ); break;
				case CAPACITOR: {

					const g = f * p[ i ] / h;
					c = euler ? g * ( v - this._hv[ e ] ) : g * ( v - this._hv[ e ] ) - this._hi[ e ];
					this._hv[ e ] = v;
					this._hi[ e ] = c;
					break;

				}

				case INDUCTOR:
					c = x[ k ];
					this._hv[ e ] = v;
					this._hi[ e ] = c;
					break;
				case VOLTAGE:
				case TRANSFORMER:
					c = x[ k ];
					break;
				case BATTERY:
					c = x[ k ];
					this.soc[ e ] = Math.min( 1, Math.max( 0, this.soc[ e ] + c * h / p[ i + 2 ] ) );
					break;
				case CURRENT: c = this.current[ e ]; break;
				case DIODE: {

					const vj = V[ T[ e * 4 + 2 ] ] - V[ T[ e * 4 + 1 ] ];
					c = p[ i ] * expLimited( vj / p[ i + 1 ] ).value - p[ i ] + GMIN * vj;
					break;

				}

				case MOSFET:
					channel( p, i, V[ T[ e * 4 + 2 ] ] - V[ T[ e * 4 + 1 ] ] );
					c = _ch[ 0 ] * v;
					break;

			}

			this.current[ e ] = c;
			this.across[ e ] = v;
			this.power[ e ] = v * c;

		}

	}

}

const _ex = { value: 0, slope: 0 };
const _ch = new Float64Array( 2 );

/** exp( u ), carried on along its tangent above u = 80 so that it never overflows, with its slope. */
function expLimited( u ) {

	if ( u > 80 ) {

		const e = Math.exp( 80 );
		_ex.value = e * ( 1 + u - 80 );
		_ex.slope = e;

	} else {

		_ex.value = _ex.slope = Math.exp( u );

	}

	return _ex;

}

/** The conductance of a transistor's channel at a gate voltage, and its slope, into `_ch`. */
function channel( p, i, vgs ) {

	const on = p[ i + 1 ], off = p[ i + 2 ], w = p[ i + 3 ], sign = p[ i + 4 ];
	const s = 1 / ( 1 + Math.exp( - ( sign * vgs - p[ i ] ) / w ) );
	_ch[ 0 ] = off + ( on - off ) * s;
	_ch[ 1 ] = sign * ( on - off ) * s * ( 1 - s ) / w;

}

/** Keeps a junction's voltage from jumping so far up its exponential that Newton iteration overshoots. */
function limitJunction( v, old, nvt, critical ) {

	if ( v > critical && Math.abs( v - old ) > 2 * nvt ) {

		if ( old > 0 ) {

			const arg = 1 + ( v - old ) / nvt;
			return arg > 0 ? old + nvt * Math.log( arg ) : critical;

		}

		return nvt * Math.log( v / nvt );

	}

	return v;

}

/** Adds a conductance between two unknowns; -1 is ground. */
function conductance( A, n, a, b, g ) {

	if ( a >= 0 ) A[ a * n + a ] += g;
	if ( b >= 0 ) A[ b * n + b ] += g;
	if ( a >= 0 && b >= 0 ) {

		A[ a * n + b ] -= g;
		A[ b * n + a ] -= g;

	}

}

/** Adds a branch current `k` that leaves `a` and enters `b`, scaled by `s`, and the voltage of `a` over `b` to its own equation. */
function branch( A, n, a, b, k, s ) {

	if ( a >= 0 ) {

		A[ a * n + k ] += s;
		A[ k * n + a ] += s;

	}

	if ( b >= 0 ) {

		A[ b * n + k ] -= s;
		A[ k * n + b ] -= s;

	}

}

/** Factorises a dense n × n matrix in place into L U with partial pivoting; false when it is singular. */
function factor( M, perm, n ) {

	for ( let k = 0; k < n; k ++ ) {

		let p = k, big = Math.abs( M[ k * n + k ] );
		for ( let i = k + 1; i < n; i ++ ) {

			const v = Math.abs( M[ i * n + k ] );
			if ( v > big ) {

				big = v;
				p = i;

			}

		}

		if ( ! ( big > 1e-200 ) ) return false;
		perm[ k ] = p;
		if ( p !== k ) {

			for ( let j = 0; j < n; j ++ ) {

				const s = M[ k * n + j ];
				M[ k * n + j ] = M[ p * n + j ];
				M[ p * n + j ] = s;

			}

		}

		const d = M[ k * n + k ];
		for ( let i = k + 1; i < n; i ++ ) {

			const l = M[ i * n + k ] / d;
			M[ i * n + k ] = l;
			if ( l !== 0 ) for ( let j = k + 1; j < n; j ++ ) M[ i * n + j ] -= l * M[ k * n + j ];

		}

	}

	return true;

}

/** Solves L U x = b in place, with the matrix and row swaps from `factor`. */
function solve( M, perm, n, b ) {

	for ( let k = 0; k < n; k ++ ) {

		const p = perm[ k ];
		if ( p !== k ) {

			const s = b[ k ];
			b[ k ] = b[ p ];
			b[ p ] = s;

		}

	}

	for ( let i = 1; i < n; i ++ ) {

		let s = b[ i ];
		for ( let j = 0; j < i; j ++ ) s -= M[ i * n + j ] * b[ j ];
		b[ i ] = s;

	}

	for ( let i = n - 1; i >= 0; i -- ) {

		let s = b[ i ];
		for ( let j = i + 1; j < n; j ++ ) s -= M[ i * n + j ] * b[ j ];
		b[ i ] = s / M[ i * n + i ];

	}

}
