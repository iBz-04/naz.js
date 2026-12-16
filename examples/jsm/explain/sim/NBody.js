import { BarnesHut } from './BarnesHut.js';

/**
 * Gravitating bodies in 2D or 3D for orbit figures: kick–drift–kick leapfrog
 * (symplectic, time-reversible, second order), optional softening, optional
 * Barnes–Hut in 2D for large counts, and contact handling that makes touching
 * bodies stick (perfectly inelastic along the contact normal, tangential motion kept).
 *
 * `predict()` integrates a copy forward, for drawing a body's future path while the
 * reader drags its starting position or velocity.
 */
export class NBody {

	/**
	 * @param {Object} options
	 * @param {number} options.count
	 * @param {number} [options.dimensions=2]
	 * @param {number} [options.G=1]
	 * @param {number} [options.softening=0]
	 * @param {string} [options.contact='stick'] - 'stick' | 'none'.
	 * @param {number} [options.theta=0] - Barnes–Hut opening angle (2D only); 0 = exact pairwise sum.
	 */
	constructor( { count, dimensions = 2, G = 1, softening = 0, contact = 'stick', theta = 0 } ) {

		this.count = count;
		this.dimensions = dimensions;
		this.G = G;
		this.softening = softening;
		this.contact = contact;
		this.theta = theta;
		this.position = new Float64Array( count * dimensions );
		this.velocity = new Float64Array( count * dimensions );
		this.mass = new Float64Array( count ).fill( 1 );
		this.radius = new Float64Array( count );
		this.time = 0;
		this._acc = new Float64Array( count * dimensions );
		this._accValid = false;
		this._tree = theta > 0 && dimensions === 2 ? new BarnesHut( count ) : null;

	}

	/**
	 * Sets body i. Arrays or numbers per axis.
	 *
	 * @param {number} i
	 */
	set( i, { position, velocity, mass, radius } ) {

		const d = this.dimensions;
		if ( position ) for ( let k = 0; k < d; k ++ ) this.position[ i * d + k ] = position[ k ];
		if ( velocity ) for ( let k = 0; k < d; k ++ ) this.velocity[ i * d + k ] = velocity[ k ];
		if ( mass !== undefined ) this.mass[ i ] = mass;
		if ( radius !== undefined ) this.radius[ i ] = radius;
		this._accValid = false;

	}

	/** Shifts velocities so total momentum is zero (keeps the system centred on screen). */
	zeroMomentum() {

		const d = this.dimensions, p = new Float64Array( d );
		let m = 0;
		for ( let i = 0; i < this.count; i ++ ) {

			m += this.mass[ i ];
			for ( let k = 0; k < d; k ++ ) p[ k ] += this.mass[ i ] * this.velocity[ i * d + k ];

		}

		for ( let i = 0; i < this.count; i ++ ) for ( let k = 0; k < d; k ++ ) this.velocity[ i * d + k ] -= p[ k ] / m;
		this._accValid = false;

	}

	centerOfMass( out = new Float64Array( this.dimensions ) ) {

		const d = this.dimensions;
		let m = 0;
		out.fill( 0 );
		for ( let i = 0; i < this.count; i ++ ) {

			m += this.mass[ i ];
			for ( let k = 0; k < d; k ++ ) out[ k ] += this.mass[ i ] * this.position[ i * d + k ];

		}

		for ( let k = 0; k < d; k ++ ) out[ k ] /= m;
		return out;

	}

	/** Total energy (kinetic + softened potential). */
	energy() {

		const d = this.dimensions, x = this.position, v = this.velocity, e2 = this.softening ** 2;
		let ke = 0, pe = 0;
		for ( let i = 0; i < this.count; i ++ ) {

			let v2 = 0;
			for ( let k = 0; k < d; k ++ ) v2 += v[ i * d + k ] ** 2;
			ke += 0.5 * this.mass[ i ] * v2;
			for ( let j = i + 1; j < this.count; j ++ ) {

				let r2 = e2;
				for ( let k = 0; k < d; k ++ ) r2 += ( x[ i * d + k ] - x[ j * d + k ] ) ** 2;
				pe -= this.G * this.mass[ i ] * this.mass[ j ] / Math.sqrt( r2 );

			}

		}

		return ke + pe;

	}

	/**
	 * One leapfrog step of size h.
	 *
	 * @param {number} h
	 */
	step( h ) {

		const n = this.count * this.dimensions, x = this.position, v = this.velocity, a = this._acc;
		if ( ! this._accValid ) this._accelerations( x, a );
		for ( let i = 0; i < n; i ++ ) {

			v[ i ] += 0.5 * h * a[ i ];
			x[ i ] += h * v[ i ];

		}

		this._accelerations( x, a );
		for ( let i = 0; i < n; i ++ ) v[ i ] += 0.5 * h * a[ i ];
		this._accValid = true;
		if ( this.contact === 'stick' ) this._contacts();
		this.time += h;

	}

	/**
	 * Integrates a copy of the current state and returns sampled future positions.
	 *
	 * @param {number} samples - Positions recorded per body.
	 * @param {number} stepsPerSample
	 * @param {number} h - Step size.
	 * @return {Float64Array} [sample][body][axis], sample 0 = now.
	 */
	predict( samples, stepsPerSample, h ) {

		const copy = new NBody( { count: this.count, dimensions: this.dimensions, G: this.G, softening: this.softening, contact: this.contact, theta: this.theta } );
		copy.position.set( this.position );
		copy.velocity.set( this.velocity );
		copy.mass.set( this.mass );
		copy.radius.set( this.radius );
		const n = this.count * this.dimensions;
		const out = new Float64Array( samples * n );
		for ( let s = 0; s < samples; s ++ ) {

			out.set( copy.position, s * n );
			for ( let k = 0; k < stepsPerSample; k ++ ) copy.step( h );

		}

		return out;

	}

	_accelerations( x, a ) {

		const d = this.dimensions, N = this.count, m = this.mass, G = this.G, e2 = this.softening ** 2;
		a.fill( 0 );

		if ( this._tree ) {

			const out = new Float64Array( 2 );
			this._tree.build( x, m, N );
			for ( let i = 0; i < N; i ++ ) {

				this._tree.accel( i, this.theta, this.softening, out );
				a[ 2 * i ] = G * out[ 0 ];
				a[ 2 * i + 1 ] = G * out[ 1 ];

			}

			return;

		}

		const dx = new Float64Array( d );
		for ( let i = 0; i < N; i ++ ) for ( let j = i + 1; j < N; j ++ ) {

			let r2 = e2;
			for ( let k = 0; k < d; k ++ ) {

				dx[ k ] = x[ j * d + k ] - x[ i * d + k ];
				r2 += dx[ k ] * dx[ k ];

			}

			if ( r2 === 0 ) continue;
			const inv = G / ( r2 * Math.sqrt( r2 ) );
			for ( let k = 0; k < d; k ++ ) {

				a[ i * d + k ] += inv * m[ j ] * dx[ k ];
				a[ j * d + k ] -= inv * m[ i ] * dx[ k ];

			}

		}

	}

	_contacts() {

		const d = this.dimensions, N = this.count, x = this.position, v = this.velocity, m = this.mass;
		const n = new Float64Array( d );
		for ( let i = 0; i < N; i ++ ) for ( let j = i + 1; j < N; j ++ ) {

			const R = this.radius[ i ] + this.radius[ j ];
			if ( R <= 0 ) continue;
			let r2 = 0;
			for ( let k = 0; k < d; k ++ ) {

				n[ k ] = x[ j * d + k ] - x[ i * d + k ];
				r2 += n[ k ] * n[ k ];

			}

			if ( r2 >= R * R || r2 === 0 ) continue;
			const r = Math.sqrt( r2 );
			let vn = 0;
			for ( let k = 0; k < d; k ++ ) {

				n[ k ] /= r;
				vn += ( v[ j * d + k ] - v[ i * d + k ] ) * n[ k ];

			}

			const mi = m[ i ], mj = m[ j ], M = mi + mj;
			if ( vn < 0 ) {

				// Perfectly inelastic along the normal: both share the mass-weighted normal velocity.
				for ( let k = 0; k < d; k ++ ) {

					v[ i * d + k ] += ( mj / M ) * vn * n[ k ];
					v[ j * d + k ] -= ( mi / M ) * vn * n[ k ];

				}

			}

			// Resolve overlap, heavier body moves less.
			const depth = R - r;
			for ( let k = 0; k < d; k ++ ) {

				x[ i * d + k ] -= depth * ( mj / M ) * n[ k ];
				x[ j * d + k ] += depth * ( mi / M ) * n[ k ];

			}

			this._accValid = false;

		}

	}

}
