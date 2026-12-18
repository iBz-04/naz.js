// The models behind the network and thought chapters, written without any drawing: Izhikevich's two-equation neuron and his network
// of a thousand of them, the spectrum of a signal, and the two populations that race to a decision in the model of Wong and Wang.

// --- one neuron in two equations ------------------------------------------------------------

/**
 * The four numbers of Izhikevich's model (2003) for the kinds of cortical neuron he fitted, which set how fast the recovery acts (a),
 * how strongly it follows the voltage (b), where the voltage is reset after a spike (c, millivolts) and how much the recovery jumps
 * then (d).
 */
export const KINDS = {
	regular: { a: 0.02, b: 0.2, c: - 65, d: 8, name: 'regular spiking', excitatory: true },
	bursting: { a: 0.02, b: 0.2, c: - 55, d: 4, name: 'intrinsically bursting', excitatory: true },
	chattering: { a: 0.02, b: 0.2, c: - 50, d: 2, name: 'chattering', excitatory: true },
	fast: { a: 0.1, b: 0.2, c: - 65, d: 2, name: 'fast spiking', excitatory: false }
};

/**
 * One neuron in Izhikevich's model: a voltage v in millivolts and a recovery u that pulls it back down, with a spike whenever v reaches
 * +30, after which v is reset and u jumps.
 */
export class Spiker {

	constructor( kind = KINDS.regular ) {

		this.kind = kind;
		this.reset();

	}

	reset() {

		this.v = - 65;
		this.u = this.kind.b * this.v;
		return this;

	}

	/**
	 * @param {number} dt - Milliseconds, 0.5 or less.
	 * @param {number} input - Current in the model's units.
	 * @return {boolean} Whether it fired.
	 */
	step( dt, input ) {

		const { a, b, c, d } = this.kind;
		if ( this.v >= 30 ) {

			this.v = c;
			this.u += d;

		}

		this.v += dt * ( 0.04 * this.v * this.v + 5 * this.v + 140 - this.u + input );
		this.u += dt * a * ( b * this.v - this.u );
		if ( this.v >= 30 ) {

			this.v = 30;
			return true;

		}

		return false;

	}

}

// --- a thousand neurons ----------------------------------------------------------------------

/** A small generator of the same numbers every time, with normal numbers too. */
export function random( seed = 1 ) {

	let spare = null;
	const next = () => {

		seed = ( seed * 16807 ) % 2147483647;
		return ( seed - 1 ) / 2147483646;

	};

	next.normal = () => {

		if ( spare !== null ) {

			const s = spare;
			spare = null;
			return s;

		}

		const u = Math.max( 1e-12, next() ), w = next(), r = Math.sqrt( - 2 * Math.log( u ) );
		spare = r * Math.sin( 2 * Math.PI * w );
		return r * Math.cos( 2 * Math.PI * w );

	};

	return next;

}

/**
 * Izhikevich's network of 800 excitatory and 200 inhibitory neurons (2003), each connected to every other with a random strength,
 * driven by random input standing for what arrives from the thalamus, which settles into rhythms like those of a waking brain.
 */
export class Network {

	/**
	 * @param {Object} [o]
	 * @param {number} [o.excitatory=800]
	 * @param {number} [o.inhibitory=200]
	 * @param {number} [o.seed=4]
	 */
	constructor( { excitatory = 800, inhibitory = 200, seed = 4 } = {} ) {

		const n = excitatory + inhibitory, rnd = random( seed );
		Object.assign( this, { n, excitatory, inhibitory, rnd } );
		this.a = new Float32Array( n );
		this.b = new Float32Array( n );
		this.c = new Float32Array( n );
		this.d = new Float32Array( n );
		for ( let i = 0; i < n; i ++ ) {

			const r = rnd();
			if ( i < excitatory ) {

				// from regular spiking towards chattering as r grows, as in the paper
				this.a[ i ] = 0.02;
				this.b[ i ] = 0.2;
				this.c[ i ] = - 65 + 15 * r * r;
				this.d[ i ] = 8 - 6 * r * r;

			} else {

				this.a[ i ] = 0.02 + 0.08 * r;
				this.b[ i ] = 0.25 - 0.05 * r;
				this.c[ i ] = - 65;
				this.d[ i ] = 2;

			}

		}

		// the strength of each connection, kept by the neuron it comes from: 0 to 0.5 from excitatory neurons, 0 to -1 from inhibitory
		this.w = new Float32Array( n * n );
		for ( let j = 0; j < n; j ++ ) for ( let i = 0; i < n; i ++ ) this.w[ j * n + i ] = j < excitatory ? 0.5 * rnd() : - rnd();
		this.v = new Float32Array( n ).fill( - 65 );
		this.u = new Float32Array( n );
		for ( let i = 0; i < n; i ++ ) this.u[ i ] = this.b[ i ] * this.v[ i ];
		this.input = new Float32Array( n );
		this.fired = new Uint8Array( n );
		this.last = new Float32Array( n ).fill( - 1e9 ); // when each last fired, ms
		this.t = 0;
		this.drive = 1; // the thalamic input, 1 as in the paper (5 and 2 units of noise)
		this.inhibition = 1; // the strength of the inhibitory connections, 1 as in the paper
		this.excitation = 1;
		this.field = 0; // the summed input through connections to the excitatory neurons, which stands for the brain's electric field

	}

	/** One millisecond, in two half steps as in the paper. Returns how many neurons fired. */
	step() {

		const { n, excitatory, v, u, a, b, c, d, w, input, fired } = this;
		let count = 0;
		for ( let i = 0; i < n; i ++ ) {

			input[ i ] = this.drive * ( i < excitatory ? 5 : 2 ) * this.rnd.normal();
			fired[ i ] = 0;
			if ( v[ i ] >= 30 ) {

				fired[ i ] = 1;
				v[ i ] = c[ i ];
				u[ i ] += d[ i ];
				this.last[ i ] = this.t;
				count ++;

			}

		}

		const noise = this.noise || ( this.noise = new Float32Array( n ) );
		noise.set( input );
		for ( let j = 0; j < n; j ++ ) {

			if ( ! fired[ j ] ) continue;
			const k = j < excitatory ? this.excitation : this.inhibition, row = j * n;
			for ( let i = 0; i < n; i ++ ) input[ i ] += k * w[ row + i ];

		}

		// the field counts the currents through the connections onto the excitatory neurons, both kinds, by their size
		let field = 0;
		for ( let i = 0; i < excitatory; i ++ ) field += Math.abs( input[ i ] - noise[ i ] );
		this.field = field / excitatory;
		for ( let i = 0; i < n; i ++ ) {

			for ( let h = 0; h < 2; h ++ ) v[ i ] += 0.5 * ( 0.04 * v[ i ] * v[ i ] + 5 * v[ i ] + 140 - u[ i ] + input[ i ] );
			if ( v[ i ] > 30 ) v[ i ] = 30;
			u[ i ] += a[ i ] * ( b[ i ] * v[ i ] - u[ i ] );

		}

		this.t += 1;
		return count;

	}

}

// --- the spectrum of a signal ----------------------------------------------------------------

/**
 * How much of each frequency there is in a signal sampled once a millisecond, from a fast Fourier transform with a Hann window.
 *
 * @param {Float32Array} signal - A power of two long.
 * @param {Float32Array} out - Power at 0, 1/T, 2/T ... hertz, half the signal's length.
 * @return {Float32Array} out
 */
export function spectrum( signal, out ) {

	const n = signal.length, re = new Float64Array( n ), im = new Float64Array( n );
	let mean = 0;
	for ( let i = 0; i < n; i ++ ) mean += signal[ i ] / n;
	for ( let i = 0; i < n; i ++ ) re[ i ] = ( signal[ i ] - mean ) * ( 0.5 - 0.5 * Math.cos( 2 * Math.PI * i / ( n - 1 ) ) );
	for ( let i = 1, j = 0; i < n; i ++ ) {

		let bit = n >> 1;
		for ( ; j & bit; bit >>= 1 ) j ^= bit;
		j ^= bit;
		if ( i < j ) {

			[ re[ i ], re[ j ] ] = [ re[ j ], re[ i ] ];
			[ im[ i ], im[ j ] ] = [ im[ j ], im[ i ] ];

		}

	}

	for ( let len = 2; len <= n; len <<= 1 ) {

		const ang = - 2 * Math.PI / len, wr = Math.cos( ang ), wi = Math.sin( ang );
		for ( let i = 0; i < n; i += len ) {

			let cr = 1, ci = 0;
			for ( let j = 0; j < len / 2; j ++ ) {

				const ar = re[ i + j ], ai = im[ i + j ], br = re[ i + j + len / 2 ] * cr - im[ i + j + len / 2 ] * ci, bi = re[ i + j + len / 2 ] * ci + im[ i + j + len / 2 ] * cr;
				re[ i + j ] = ar + br;
				im[ i + j ] = ai + bi;
				re[ i + j + len / 2 ] = ar - br;
				im[ i + j + len / 2 ] = ai - bi;
				const t = cr * wr - ci * wi;
				ci = cr * wi + ci * wr;
				cr = t;

			}

		}

	}

	for ( let k = 0; k < out.length; k ++ ) out[ k ] = ( re[ k ] * re[ k ] + im[ k ] * im[ k ] ) / n;
	return out;

}

// --- deciding --------------------------------------------------------------------------------

/**
 * Two populations of neurons in the parietal cortex, each gathering the evidence for one choice and holding the other back, reduced
 * by Wong and Wang (2006) from Wang's network of spiking neurons (2002) to two equations, with their published constants.
 */
export const WW = { a: 270, b: 108, d: 0.154, gamma: 0.641, tauS: 100, tauN: 2, J11: 0.2609, J12: 0.0497, I0: 0.3255, Jext: 5.2e-4, mu0: 30, sigma: 0.02, threshold: 15 };

/** The firing rate, spikes per second, of a population given its input in nanoamperes. */
export const rateOf = ( x ) => {

	const y = WW.a * x - WW.b;
	return Math.abs( y ) < 1e-9 ? 1 / WW.d : y / ( 1 - Math.exp( - WW.d * y ) );

};

export class Decision {

	constructor( seed = 3 ) {

		this.rnd = random( seed );
		this.reset();

	}

	reset() {

		this.s = [ 0.1, 0.1 ]; // the share of each population's NMDA receptors open, which carries its memory
		this.noise = [ 0, 0 ];
		this.r = [ rateOf( WW.I0 ), rateOf( WW.I0 ) ];
		this.t = 0;
		this.chosen = - 1;
		this.rt = 0;
		return this;

	}

	/**
	 * @param {number} dt - Milliseconds, 0.5 works.
	 * @param {number} coherence - Share of the dots moving the same way, 0 to 1, towards choice 0.
	 * @param {boolean} on - Whether the dots are showing.
	 */
	step( dt, coherence, on ) {

		const s = this.s, input = [ 0, 0 ];
		for ( let i = 0; i < 2; i ++ ) {

			const ext = on ? WW.Jext * WW.mu0 * ( 1 + ( i === 0 ? 1 : - 1 ) * coherence ) : 0;
			this.noise[ i ] += dt / WW.tauN * ( - this.noise[ i ] ) + Math.sqrt( dt / WW.tauN ) * WW.sigma * this.rnd.normal();
			input[ i ] = WW.J11 * s[ i ] - WW.J12 * s[ 1 - i ] + WW.I0 + ext + this.noise[ i ];

		}

		for ( let i = 0; i < 2; i ++ ) {

			this.r[ i ] = rateOf( input[ i ] );
			s[ i ] += dt * ( - s[ i ] / WW.tauS + ( 1 - s[ i ] ) * WW.gamma * this.r[ i ] / 1000 );
			s[ i ] = Math.min( 1, Math.max( 0, s[ i ] ) );

		}

		this.t += dt;
		if ( on && this.chosen < 0 ) for ( let i = 0; i < 2; i ++ ) if ( this.r[ i ] >= WW.threshold ) {

			this.chosen = i;
			this.rt = this.t;
			break;

		}

	}

}
