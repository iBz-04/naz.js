/**
 * Mass–spring chains and an exact modal string, for sound and vibration figures.
 *
 * @module explain/sim/springs
 */

/**
 * A 1D chain of equal masses joined by springs, moving along one axis (longitudinal,
 * like air in a tube) or across it (transverse, like a string). Velocity Verlet,
 * optional damping, ends fixed, free or driven.
 */
export class Chain {

	/**
	 * @param {Object} options
	 * @param {number} options.count - Number of masses.
	 * @param {number} [options.stiffness=1] - Spring constant / mass (ω0²).
	 * @param {number} [options.damping=0] - Velocity damping rate (1/s).
	 * @param {string} [options.left='fixed'] - 'fixed' | 'free' | 'driven'.
	 * @param {string} [options.right='fixed'] - 'fixed' | 'free' | 'driven'.
	 */
	constructor( { count, stiffness = 1, damping = 0, left = 'fixed', right = 'fixed' } ) {

		this.count = count;
		this.stiffness = stiffness;
		this.damping = damping;
		this.left = left;
		this.right = right;
		/** Displacement of each mass from rest. */
		this.displacement = new Float64Array( count );
		this.velocity = new Float64Array( count );
		/** Displacements of driven ends, set by the caller each step. */
		this.leftDrive = 0;
		this.rightDrive = 0;
		this.time = 0;
		this._acc = new Float64Array( count );
		this._accValid = false;

	}

	reset() {

		this.displacement.fill( 0 );
		this.velocity.fill( 0 );
		this.time = 0;
		this._accValid = false;

	}

	_end( side ) {

		// Displacement of the virtual neighbour beyond an end.
		const mode = side === 0 ? this.left : this.right;
		const n = this.count;
		if ( mode === 'driven' ) return side === 0 ? this.leftDrive : this.rightDrive;
		if ( mode === 'free' ) return side === 0 ? this.displacement[ 0 ] : this.displacement[ n - 1 ];
		return 0;

	}

	_accelerations( out ) {

		const u = this.displacement, v = this.velocity, n = this.count, k = this.stiffness, c = this.damping;
		const l = this._end( 0 ), r = this._end( 1 );
		for ( let i = 0; i < n; i ++ ) {

			const a = i > 0 ? u[ i - 1 ] : l;
			const b = i < n - 1 ? u[ i + 1 ] : r;
			out[ i ] = k * ( a - 2 * u[ i ] + b ) - c * v[ i ];

		}

	}

	/**
	 * One velocity Verlet step (damping treated explicitly; fine for light damping).
	 *
	 * @param {number} h
	 */
	step( h ) {

		const u = this.displacement, v = this.velocity, a = this._acc, n = this.count;
		if ( ! this._accValid ) this._accelerations( a );
		for ( let i = 0; i < n; i ++ ) {

			v[ i ] += 0.5 * h * a[ i ];
			u[ i ] += h * v[ i ];

		}

		this._accelerations( a );
		for ( let i = 0; i < n; i ++ ) v[ i ] += 0.5 * h * a[ i ];
		this._accValid = true;
		this.time += h;

	}

	/** Largest stable step for this stiffness: 2 / ω_max, with margin. */
	maxStep() {

		return 0.9 / Math.sqrt( this.stiffness );

	}

	/** Total mechanical energy (unit masses), useful for auto-sleeping a settled figure. */
	energy() {

		const u = this.displacement, v = this.velocity, n = this.count, k = this.stiffness;
		let e = 0;
		for ( let i = 0; i < n; i ++ ) e += 0.5 * v[ i ] * v[ i ];
		e += 0.5 * k * ( u[ 0 ] - this._end( 0 ) ) ** 2;
		for ( let i = 1; i < n; i ++ ) e += 0.5 * k * ( u[ i ] - u[ i - 1 ] ) ** 2;
		e += 0.5 * k * ( this._end( 1 ) - u[ n - 1 ] ) ** 2;
		return e;

	}

}

/**
 * An ideal string fixed at both ends, solved exactly as a sum of standing-wave
 * modes. Pluck it at any point; each harmonic then vibrates and decays on its own.
 * The same modes drive audio (`samples()`), so what you see is what you hear.
 */
export class ModalString {

	/**
	 * @param {Object} options
	 * @param {number} [options.modes=32]
	 * @param {number} [options.frequency=1] - Fundamental (Hz) for display; audio may use another.
	 * @param {number} [options.decay=1] - Fundamental's amplitude decay rate (1/s).
	 * @param {number} [options.decayGrowth=1] - Harmonic n decays at decay * n^decayGrowth.
	 * @param {number} [options.stiffness=0] - Inharmonicity B: f_n = n f sqrt(1 + B n²).
	 */
	constructor( { modes = 32, frequency = 1, decay = 1, decayGrowth = 1, stiffness = 0 } = {} ) {

		this.modes = modes;
		this.frequency = frequency;
		this.decay = decay;
		this.decayGrowth = decayGrowth;
		this.stiffness = stiffness;
		this.amplitude = new Float64Array( modes + 1 ); // index n = harmonic n (1-based)
		this.phase = new Float64Array( modes + 1 );
		this.time = 0;
		this.length = 1;

	}

	/**
	 * Frequency of harmonic n relative to the fundamental.
	 *
	 * @param {number} n
	 */
	ratio( n ) {

		return n * Math.sqrt( 1 + this.stiffness * n * n );

	}

	/**
	 * Plucks: the string is pulled to height `height` at position `at` (0..1 along the
	 * effective length) and released from rest. Replaces the current motion.
	 *
	 * @param {number} at
	 * @param {number} [height=1]
	 */
	pluck( at, height = 1 ) {

		at = Math.min( Math.max( at, 1e-3 ), 1 - 1e-3 );
		// Fourier sine coefficients of a triangle with apex (at, height).
		for ( let n = 1; n <= this.modes; n ++ ) {

			this.amplitude[ n ] = 2 * height * Math.sin( n * Math.PI * at ) / ( n * n * Math.PI * Math.PI * at * ( 1 - at ) );
			this.phase[ n ] = 0;

		}

		this.time = 0;

	}

	/**
	 * Pulled shape before release, for drawing the string while it is held.
	 *
	 * @param {number} x
	 * @param {number} at
	 * @param {number} height
	 */
	static heldShape( x, at, height ) {

		return x < at ? height * x / at : height * ( 1 - x ) / ( 1 - at );

	}

	/**
	 * @param {number} dt
	 */
	advance( dt ) {

		this.time += dt;

	}

	/**
	 * Displacement at x in [0, 1] (of the vibrating length) at the current time.
	 *
	 * @param {number} x
	 * @param {number} [t=this.time]
	 */
	displacement( x, t = this.time ) {

		let y = 0;
		for ( let n = 1; n <= this.modes; n ++ ) {

			const a = this.amplitude[ n ];
			if ( a === 0 ) continue;
			const env = Math.exp( - this.decay * Math.pow( n, this.decayGrowth ) * t );
			y += a * env * Math.sin( n * Math.PI * x ) * Math.cos( 2 * Math.PI * this.frequency * this.ratio( n ) * t + this.phase[ n ] );

		}

		return y;

	}

	/**
	 * Remaining amplitude of harmonic n now (for spectra).
	 *
	 * @param {number} n
	 * @param {number} [t=this.time]
	 */
	modeAmplitude( n, t = this.time ) {

		return Math.abs( this.amplitude[ n ] ) * Math.exp( - this.decay * Math.pow( n, this.decayGrowth ) * t );

	}

	/**
	 * Largest current amplitude, to auto-sleep a figure when the string falls silent.
	 *
	 * @param {number} [t=this.time]
	 */
	energy( t = this.time ) {

		let e = 0;
		for ( let n = 1; n <= this.modes; n ++ ) e += ( this.modeAmplitude( n, t ) * n ) ** 2;
		return e;

	}

	/**
	 * Audio samples of the sound radiated at the bridge (string slope at x = 0) for
	 * `duration` seconds at `sampleRate`, with fundamental `frequency` Hz. Harmonic n
	 * decays at `decay * n^decayGrowth` per second. Only modes below Nyquist are rendered.
	 *
	 * @param {number} frequency
	 * @param {number} duration
	 * @param {number} sampleRate
	 * @param {number} [decay=2]
	 * @return {Float32Array} Normalised to a peak of 1.
	 */
	samples( frequency, duration, sampleRate, decay = 2 ) {

		const n = Math.floor( duration * sampleRate );
		const out = new Float32Array( n );
		for ( let m = 1; m <= this.modes; m ++ ) {

			const a = this.amplitude[ m ] * m; // slope at the end scales with n
			const f = frequency * this.ratio( m );
			if ( a === 0 || f >= sampleRate / 2 ) continue;
			const w = 2 * Math.PI * f / sampleRate;
			const k = Math.exp( - decay * Math.pow( m, this.decayGrowth ) / sampleRate );
			let env = 1;
			for ( let i = 0; i < n; i ++ ) {

				out[ i ] += a * env * Math.cos( w * i + this.phase[ m ] );
				env *= k;

			}

		}

		let peak = 0;
		for ( let i = 0; i < n; i ++ ) peak = Math.max( peak, Math.abs( out[ i ] ) );
		if ( peak > 0 ) for ( let i = 0; i < n; i ++ ) out[ i ] /= peak;
		// short fade-in removes the click of an instantaneous start
		const fade = Math.min( n, Math.floor( sampleRate * 0.002 ) );
		for ( let i = 0; i < fade; i ++ ) out[ i ] *= i / fade;
		return out;

	}

}

/**
 * Lennard-Jones force magnitude between two atoms at distance r (positive = repulsive),
 * for well depth `epsilon` and zero-crossing distance `sigma`.
 *
 * @param {number} r
 * @param {number} [epsilon=1]
 * @param {number} [sigma=1]
 */
export function lennardJones( r, epsilon = 1, sigma = 1 ) {

	const s6 = Math.pow( sigma / r, 6 );
	return 24 * epsilon * ( 2 * s6 * s6 - s6 ) / r;

}

/**
 * Lennard-Jones potential energy at distance r.
 *
 * @param {number} r
 * @param {number} [epsilon=1]
 * @param {number} [sigma=1]
 */
export function lennardJonesPotential( r, epsilon = 1, sigma = 1 ) {

	const s6 = Math.pow( sigma / r, 6 );
	return 4 * epsilon * ( s6 * s6 - s6 );

}
