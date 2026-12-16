import { BarnesHut } from './BarnesHut.js';

/**
 * Self-gravitating 2D smoothed-particle hydrodynamics, for planet-formation and
 * giant-impact figures.
 *
 * - Cubic-spline (M4) kernel with support 2h.
 * - Density by summation; stiff Tait-style equation of state p = K ((ρ/ρ0)^γ − 1),
 *   negative pressures optionally clipped (no cohesion), so impacts throw debris.
 * - Monaghan artificial viscosity for shocks.
 * - Gravity by Barnes–Hut with softening h.
 * - Neighbours from a spatial hash rebuilt every step (unbounded domain).
 * - Kick–drift–kick leapfrog.
 *
 * Each particle has a material index; materials set rest density (and so mass).
 */
export class SPH {

	/**
	 * @param {Object} options
	 * @param {number} options.capacity - Maximum particles.
	 * @param {number} [options.h=1] - Smoothing length (≈ particle spacing).
	 * @param {Array<Object>} [options.materials] - [{ density }] per material; default one material of density 1.
	 * @param {number} [options.K=20] - EOS stiffness.
	 * @param {number} [options.gamma=4]
	 * @param {boolean} [options.cohesion=false] - Keep negative pressures (tension).
	 * @param {number} [options.G=1]
	 * @param {number} [options.alpha=0.5] - Artificial viscosity, linear term.
	 * @param {number} [options.beta=1] - Artificial viscosity, quadratic term.
	 * @param {number} [options.theta=0.5] - Barnes–Hut opening angle.
	 */
	constructor( { capacity, h = 1, materials = [ { density: 1 } ], K = 20, gamma = 4, cohesion = false, G = 1, alpha = 0.5, beta = 1, theta = 0.5 } ) {

		this.capacity = capacity;
		this.count = 0;
		this.h = h;
		this.materials = materials;
		this.K = K;
		this.gamma = gamma;
		this.cohesion = cohesion;
		this.G = G;
		this.alpha = alpha;
		this.beta = beta;
		this.theta = theta;
		this.time = 0;

		this.position = new Float64Array( capacity * 2 );
		this.velocity = new Float64Array( capacity * 2 );
		this.mass = new Float64Array( capacity );
		this.density = new Float64Array( capacity );
		this.pressure = new Float64Array( capacity );
		this.material = new Uint8Array( capacity );
		this._acc = new Float64Array( capacity * 2 );
		this._accValid = false;
		this._tree = new BarnesHut( capacity );
		this._next = new Int32Array( capacity );
		this._tableSize = 1 << Math.ceil( Math.log2( capacity * 2 + 1 ) );
		this._head = new Int32Array( this._tableSize );
		this._sigma = 10 / ( 7 * Math.PI * h * h );

	}

	clear() {

		this.count = 0;
		this.time = 0;
		this._accValid = false;

	}

	/**
	 * Adds a particle. Its mass is material density × h² (one particle per h × h area).
	 *
	 * @param {number} x
	 * @param {number} y
	 * @param {number} [vx=0]
	 * @param {number} [vy=0]
	 * @return {number} Index, or -1 if full.
	 */
	add( x, y, vx = 0, vy = 0, material = 0 ) {

		if ( this.count >= this.capacity ) return - 1;
		const i = this.count ++;
		this.position[ 2 * i ] = x;
		this.position[ 2 * i + 1 ] = y;
		this.velocity[ 2 * i ] = vx;
		this.velocity[ 2 * i + 1 ] = vy;
		this.material[ i ] = material;
		this.mass[ i ] = this.materials[ material ].density * this.h * this.h;
		this._accValid = false;
		return i;

	}

	/** Subtracts the mass-weighted mean velocity. */
	zeroMomentum() {

		let px = 0, py = 0, m = 0;
		for ( let i = 0; i < this.count; i ++ ) {

			px += this.mass[ i ] * this.velocity[ 2 * i ];
			py += this.mass[ i ] * this.velocity[ 2 * i + 1 ];
			m += this.mass[ i ];

		}

		for ( let i = 0; i < this.count; i ++ ) {

			this.velocity[ 2 * i ] -= px / m;
			this.velocity[ 2 * i + 1 ] -= py / m;

		}

	}

	/**
	 * Settles the particles into hydrostatic balance by stepping with strong velocity
	 * damping, so a figure starts from a body at rest instead of one that pulsates.
	 * Velocities are zeroed afterwards.
	 *
	 * @param {number} [steps=150]
	 * @param {number} [damping=0.1] - Fraction of velocity removed per step.
	 */
	relax( steps = 150, damping = 0.1 ) {

		for ( let s = 0; s < steps; s ++ ) {

			this.step( this.maxStep() );
			for ( let i = 0; i < 2 * this.count; i ++ ) this.velocity[ i ] *= 1 - damping;

		}

		this.velocity.fill( 0, 0, 2 * this.count );
		this.time = 0;
		this._accValid = false;

	}

	/** Recommended stable step: CFL on sound speed plus free-fall limit. */
	maxStep() {

		const rho0 = Math.max( ...this.materials.map( ( m ) => m.density ) );
		const c = Math.sqrt( this.K * this.gamma / rho0 );
		let vmax = 0;
		for ( let i = 0; i < 2 * this.count; i ++ ) vmax = Math.max( vmax, Math.abs( this.velocity[ i ] ) );
		return 0.25 * this.h / ( c + vmax );

	}

	/**
	 * @param {number} dt
	 */
	step( dt ) {

		const n = this.count * 2, x = this.position, v = this.velocity, a = this._acc;
		if ( ! this._accValid ) this._accelerations();
		for ( let i = 0; i < n; i ++ ) {

			v[ i ] += 0.5 * dt * a[ i ];
			x[ i ] += dt * v[ i ];

		}

		this._accelerations();
		for ( let i = 0; i < n; i ++ ) v[ i ] += 0.5 * dt * a[ i ];
		this._accValid = true;
		this.time += dt;

	}

	/**
	 * Calls fn(j, dx, dy, r2) for every particle within 2h of particle i (excluding i).
	 *
	 * @param {number} i
	 * @param {function(number, number, number, number):void} fn
	 */
	forEachNeighbour( i, fn ) {

		const x = this.position, cell = 2 * this.h;
		const xi = x[ 2 * i ], yi = x[ 2 * i + 1 ];
		const cx = Math.floor( xi / cell ), cy = Math.floor( yi / cell );
		const R2 = cell * cell;
		for ( let oy = - 1; oy <= 1; oy ++ ) for ( let ox = - 1; ox <= 1; ox ++ ) {

			const qx = cx + ox, qy = cy + oy;
			for ( let j = this._head[ this._hash( qx, qy ) ]; j !== - 1; j = this._next[ j ] ) {

				if ( j === i ) continue;
				// hash buckets are shared by distant cells: skip particles that are not in this cell
				if ( Math.floor( x[ 2 * j ] / cell ) !== qx || Math.floor( x[ 2 * j + 1 ] / cell ) !== qy ) continue;
				const dx = xi - x[ 2 * j ], dy = yi - x[ 2 * j + 1 ];
				const r2 = dx * dx + dy * dy;
				if ( r2 < R2 ) fn( j, dx, dy, r2 );

			}

		}

	}

	_hash( cx, cy ) {

		return ( Math.imul( cx, 73856093 ) ^ Math.imul( cy, 19349663 ) ) & ( this._tableSize - 1 );

	}

	_buildHash() {

		const x = this.position, cell = 2 * this.h;
		this._head.fill( - 1 );
		for ( let i = 0; i < this.count; i ++ ) {

			const k = this._hash( Math.floor( x[ 2 * i ] / cell ), Math.floor( x[ 2 * i + 1 ] / cell ) );
			this._next[ i ] = this._head[ k ];
			this._head[ k ] = i;

		}

	}

	_W( r2 ) {

		const q = Math.sqrt( r2 ) / this.h;
		if ( q >= 2 ) return 0;
		if ( q < 1 ) return this._sigma * ( 1 - 1.5 * q * q + 0.75 * q * q * q );
		const t = 2 - q;
		return this._sigma * 0.25 * t * t * t;

	}

	/** dW/dr divided by r (so ∇W = dWr · Δx). */
	_dWr( r2 ) {

		const r = Math.sqrt( r2 ), h = this.h, q = r / h;
		if ( q >= 2 || r === 0 ) return 0;
		const d = q < 1 ? ( - 3 * q + 2.25 * q * q ) : ( - 0.75 * ( 2 - q ) * ( 2 - q ) );
		return this._sigma * d / ( h * r );

	}

	_accelerations() {

		const N = this.count, x = this.position, v = this.velocity, m = this.mass, rho = this.density, p = this.pressure, a = this._acc;
		this._buildHash();

		// density and pressure
		for ( let i = 0; i < N; i ++ ) {

			let s = m[ i ] * this._W( 0 );
			this.forEachNeighbour( i, ( j, dx, dy, r2 ) => {

				s += m[ j ] * this._W( r2 );

			} );
			rho[ i ] = s;
			const rho0 = this.materials[ this.material[ i ] ].density;
			let pi = this.K * ( Math.pow( s / rho0, this.gamma ) - 1 );
			if ( ! this.cohesion && pi < 0 ) pi = 0;
			p[ i ] = pi;

		}

		// gravity
		const g = new Float64Array( 2 );
		this._tree.build( x, m, N );
		for ( let i = 0; i < N; i ++ ) {

			this._tree.accel( i, this.theta, this.h, g );
			a[ 2 * i ] = this.G * g[ 0 ];
			a[ 2 * i + 1 ] = this.G * g[ 1 ];

		}

		// pressure and viscosity (each pair evaluated from both sides; symmetric formula conserves momentum)
		const h = this.h, alpha = this.alpha, beta = this.beta;
		const cs = this.materials.map( ( mat ) => Math.sqrt( this.K * this.gamma / mat.density ) );
		for ( let i = 0; i < N; i ++ ) {

			const pi = p[ i ] / ( rho[ i ] * rho[ i ] );
			const ci = cs[ this.material[ i ] ];
			let ax = 0, ay = 0;
			this.forEachNeighbour( i, ( j, dx, dy, r2 ) => {

				let term = pi + p[ j ] / ( rho[ j ] * rho[ j ] );
				const dvx = v[ 2 * i ] - v[ 2 * j ], dvy = v[ 2 * i + 1 ] - v[ 2 * j + 1 ];
				const vr = dvx * dx + dvy * dy;
				if ( vr < 0 ) {

					const mu = h * vr / ( r2 + 0.01 * h * h );
					const c = 0.5 * ( ci + cs[ this.material[ j ] ] );
					term += ( - alpha * c * mu + beta * mu * mu ) / ( 0.5 * ( rho[ i ] + rho[ j ] ) );

				}

				const f = - m[ j ] * term * this._dWr( r2 );
				ax += f * dx;
				ay += f * dy;

			} );
			a[ 2 * i ] += ax;
			a[ 2 * i + 1 ] += ay;

		}

	}

}

/**
 * Points of a sunflower (Vogel) spiral filling a disc of radius `radius`: even
 * density with no grid artefacts. `profile(t)` may remap radius for t in [0, 1].
 *
 * @param {number} count
 * @param {number} radius
 * @param {function(number):number} [profile=Math.sqrt]
 * @return {Float64Array} [x0, y0, x1, y1, ...]
 */
export function sunflower( count, radius, profile = Math.sqrt ) {

	const out = new Float64Array( count * 2 );
	const golden = Math.PI * ( 3 - Math.sqrt( 5 ) );
	for ( let i = 0; i < count; i ++ ) {

		const r = radius * profile( ( i + 0.5 ) / count );
		const a = i * golden;
		out[ 2 * i ] = r * Math.cos( a );
		out[ 2 * i + 1 ] = r * Math.sin( a );

	}

	return out;

}
