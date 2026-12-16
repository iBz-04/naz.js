/**
 * Small CPU field solvers: 1D diffusion and a 2D boundary layer.
 *
 * @module explain/sim/fields1d
 */

/**
 * 1D diffusion u_t = D u_xx on n cells, Crank–Nicolson (second order, unconditionally
 * stable: any step size is safe). Ends are Neumann (sealed) or Dirichlet (held).
 */
export class Diffusion1D {

	/**
	 * @param {Object} options
	 * @param {number} options.cells
	 * @param {number} [options.length=1]
	 * @param {number} [options.diffusivity=1]
	 * @param {string} [options.left='sealed'] - 'sealed' | 'held'.
	 * @param {string} [options.right='sealed']
	 */
	constructor( { cells, length = 1, diffusivity = 1, left = 'sealed', right = 'sealed' } ) {

		this.cells = cells;
		this.dx = length / cells;
		this.diffusivity = diffusivity;
		this.left = left;
		this.right = right;
		this.value = new Float64Array( cells );
		this.leftValue = 0;
		this.rightValue = 0;
		this._a = new Float64Array( cells );
		this._b = new Float64Array( cells );
		this._c = new Float64Array( cells );
		this._d = new Float64Array( cells );

	}

	/** Total amount (conserved when both ends are sealed). */
	total() {

		let s = 0;
		for ( let i = 0; i < this.cells; i ++ ) s += this.value[ i ];
		return s * this.dx;

	}

	/**
	 * @param {number} dt
	 */
	step( dt ) {

		const n = this.cells, u = this.value, r = this.diffusivity * dt / ( this.dx * this.dx );
		const a = this._a, b = this._b, c = this._c, d = this._d;

		for ( let i = 0; i < n; i ++ ) {

			// neighbours with boundary conditions: sealed mirrors the cell, held uses a ghost at 2*value - u
			const lHeld = i === 0 && this.left === 'held', rHeld = i === n - 1 && this.right === 'held';
			const ul = i > 0 ? u[ i - 1 ] : ( lHeld ? 2 * this.leftValue - u[ 0 ] : u[ 0 ] );
			const ur = i < n - 1 ? u[ i + 1 ] : ( rHeld ? 2 * this.rightValue - u[ n - 1 ] : u[ n - 1 ] );
			d[ i ] = u[ i ] + 0.5 * r * ( ul - 2 * u[ i ] + ur );
			a[ i ] = i > 0 ? - 0.5 * r : 0;
			c[ i ] = i < n - 1 ? - 0.5 * r : 0;
			b[ i ] = 1 + r;
			if ( i === 0 ) {

				if ( lHeld ) {

					b[ i ] += 0.5 * r;
					d[ i ] += r * this.leftValue;

				} else b[ i ] -= 0.5 * r;

			}

			if ( i === n - 1 ) {

				if ( rHeld ) {

					b[ i ] += 0.5 * r;
					d[ i ] += r * this.rightValue;

				} else b[ i ] -= 0.5 * r;

			}

		}

		thomas( a, b, c, d, u, n );

	}

}

/**
 * Solves a tridiagonal system in place (Thomas algorithm). Overwrites c and d.
 *
 * @param {Float64Array} a
 * @param {Float64Array} b
 * @param {Float64Array} c
 * @param {Float64Array} d
 * @param {Float64Array} out
 * @param {number} [n=b.length]
 * @return {Float64Array}
 */
export function thomas( a, b, c, d, out, n = b.length ) {

	c[ 0 ] /= b[ 0 ];
	d[ 0 ] /= b[ 0 ];
	for ( let i = 1; i < n; i ++ ) {

		const m = 1 / ( b[ i ] - a[ i ] * c[ i - 1 ] );
		c[ i ] *= m;
		d[ i ] = ( d[ i ] - a[ i ] * d[ i - 1 ] ) * m;

	}

	out[ n - 1 ] = d[ n - 1 ];
	for ( let i = n - 2; i >= 0; i -- ) out[ i ] = d[ i ] - c[ i ] * out[ i + 1 ];
	return out;

}

/**
 * Laminar boundary layer over a flat wall, by marching the unsteady boundary-layer
 * equations to steady state:
 *
 *   u_t + u u_x + v u_y = U U'(x) + ν u_yy,   u_x + v_y = 0
 *
 * u is upwinded (second order) in x and centred in y; v comes from continuity
 * integrated up from the wall.
 * The outer flow U(x) sets the pressure gradient, so a decelerating outer flow
 * (adverse gradient) thickens the layer and can drive it to separation.
 *
 * Where the layer leaves the wall these equations have a spike in the upward velocity that
 * grows without bound, so that velocity is limited to `maxLift`. Past `separation()` the result
 * shows a pocket of stalled air and not its true shape, and a figure that goes that far should
 * also stop the outer flow from slowing down further there, as the real one does.
 */
export class BoundaryLayer {

	/**
	 * @param {Object} options
	 * @param {number} [options.nx=200]
	 * @param {number} [options.ny=50]
	 * @param {number} [options.length=3] - Streamwise extent.
	 * @param {number} [options.height=0.75] - Wall-normal extent.
	 * @param {number} [options.viscosity=0.002]
	 * @param {function(number):number} [options.outer] - Outer velocity U(x); default 1.
	 * @param {number} [options.maxLift=1] - The fastest the air may move away from the wall.
	 */
	constructor( { nx = 200, ny = 50, length = 3, height = 0.75, viscosity = 0.002, outer = () => 1, maxLift = 1 } = {} ) {

		this.nx = nx;
		this.ny = ny;
		this.dx = length / nx;
		this.dy = height / ( ny - 1 );
		this.viscosity = viscosity;
		this.outer = outer;
		this.maxLift = maxLift;
		this.u = new Float64Array( nx * ny );
		this.v = new Float64Array( nx * ny );
		this._un = new Float64Array( nx * ny );
		this.reset();

	}

	reset() {

		const { nx, ny } = this;
		for ( let i = 0; i < nx; i ++ ) {

			const U = this.outer( i * this.dx );
			for ( let j = 0; j < ny; j ++ ) this.u[ j * nx + i ] = j === 0 ? 0 : U;

		}

		this.v.fill( 0 );

	}

	/** Explicit stability limit for the current state (advection in x and y plus diffusion). */
	maxStep() {

		let umax = 0, vmax = 0;
		for ( let i = 0; i < this.u.length; i ++ ) {

			umax = Math.max( umax, Math.abs( this.u[ i ] ) );
			vmax = Math.max( vmax, Math.abs( this.v[ i ] ) );

		}

		return 0.45 / ( umax / this.dx + vmax / this.dy + 2 * this.viscosity / ( this.dy * this.dy ) );

	}

	/**
	 * Advances by dt, split into as many stable sub-steps as needed.
	 *
	 * @param {number} dt
	 * @param {number} [maxSteps=1000] - Gives up the rest of `dt` after this many sub-steps.
	 */
	step( dt, maxSteps = 1000 ) {

		let left = dt;
		for ( let k = 0; left > 1e-12 && k < maxSteps; k ++ ) {

			// the limit moves with the flow, so it is asked for again before every sub-step
			const h = left / Math.ceil( left / this.maxStep() - 1e-9 );
			this._substep( h );
			left -= h;

		}

	}

	/**
	 * Marches forward until the layer has stopped changing.
	 *
	 * @param {number} [time=8] - Time to march through; the outer flow should cross the wall at least twice.
	 * @return {BoundaryLayer} This layer.
	 */
	settle( time = 8 ) {

		for ( let t = 0; t < time; t += 0.1 ) this.step( 0.1 );
		return this;

	}

	/**
	 * Where the layer leaves the wall, which is where the air next to it stops moving forwards.
	 *
	 * @return {number} Distance along the wall, or its whole length when the layer stays attached.
	 */
	separation() {

		for ( let i = Math.min( 6, this.nx - 1 ); i < this.nx; i ++ ) if ( this.wallShear( i ) <= 0 ) return i * this.dx;
		return this.nx * this.dx;

	}

	_substep( dt ) {

		const { nx, ny, dx, dy, viscosity: nu } = this;
		const u = this.u, v = this.v, un = this._un;
		un.set( u );

		for ( let i = 1; i < nx; i ++ ) {

			const x = i * dx;
			const U = this.outer( x ), Up = ( this.outer( x + 0.5 * dx ) - this.outer( x - 0.5 * dx ) ) / dx;
			for ( let j = 1; j < ny - 1; j ++ ) {

				const k = j * nx + i;
				const uc = u[ k ], vc = v[ k ];
				// x: second-order upwind (first order next to the inlet); y: central, the wall-normal
				// cell Péclet number v dy / ν is small in a boundary layer, so upwinding would only add diffusion.
				let ux;
				if ( uc >= 0 ) ux = i > 1 ? ( 3 * uc - 4 * u[ k - 1 ] + u[ k - 2 ] ) / ( 2 * dx ) : ( uc - u[ k - 1 ] ) / dx;
				else ux = i < nx - 1 ? ( u[ k + 1 ] - uc ) / dx : 0;
				const uy = ( u[ k + nx ] - u[ k - nx ] ) / ( 2 * dy );
				const uyy = ( u[ k + nx ] - 2 * uc + u[ k - nx ] ) / ( dy * dy );
				un[ k ] = uc + dt * ( - uc * ux - vc * uy + U * Up + nu * uyy );

			}

			un[ i ] = 0; // wall: no slip
			un[ ( ny - 1 ) * nx + i ] = U; // edge: outer flow

		}

		u.set( un );

		// continuity, marching up from the wall where v = 0
		const limit = this.maxLift;
		for ( let i = 1; i < nx; i ++ ) {

			v[ i ] = 0;
			for ( let j = 1; j < ny; j ++ ) {

				const k = j * nx + i;
				const dudx = 0.5 * ( ( u[ k ] - u[ k - 1 ] ) + ( u[ k - nx ] - u[ k - nx - 1 ] ) ) / dx;
				v[ k ] = Math.min( limit, Math.max( - limit, v[ k - nx ] - dudx * dy ) );

			}

		}

	}

	/**
	 * Velocity at (column i, row j).
	 *
	 * @param {number} i
	 * @param {number} j
	 */
	at( i, j ) {

		return this.u[ j * this.nx + i ];

	}

	/**
	 * Height where u first reaches 99 % of the outer velocity at column i (linear interpolation).
	 *
	 * @param {number} i
	 * @param {number} [fraction=0.99]
	 */
	thickness( i, fraction = 0.99 ) {

		const { nx, ny, dy } = this;
		const U = this.outer( i * this.dx ) * fraction;
		for ( let j = 1; j < ny; j ++ ) {

			const a = this.u[ ( j - 1 ) * nx + i ], b = this.u[ j * nx + i ];
			if ( b >= U ) return ( j - 1 + ( U - a ) / ( b - a || 1 ) ) * dy;

		}

		return ( ny - 1 ) * dy;

	}

	/**
	 * Wall shear rate du/dy at the wall for column i (negative = reversed flow, separated).
	 *
	 * @param {number} i
	 */
	wallShear( i ) {

		const nx = this.nx;
		// second-order one-sided difference
		return ( - 3 * this.u[ i ] + 4 * this.u[ nx + i ] - this.u[ 2 * nx + i ] ) / ( 2 * this.dy );

	}

}

/**
 * The velocity profile of a laminar boundary layer on a flat plate, from the similarity equation
 * 2 f''' + f f'' = 0 with f(0) = f'(0) = 0 and f'(∞) = 1.
 *
 * @param {number} n - Samples.
 * @param {number} top - Height of the last sample, in thicknesses of the layer.
 * @return {Float32Array} Speed as a fraction of the outer speed at evenly spaced heights from the wall.
 */
export function laminarProfile( n, top ) {

	const out = new Float32Array( n ), EDGE = 4.91, sub = 40; // the similarity height at which the speed reaches 99 percent
	let f = 0, g = 0, k = 0.33206;
	const h = top * EDGE / ( n - 1 ) / sub;
	for ( let i = 0; i < n; i ++ ) {

		out[ i ] = Math.min( 1, g );
		for ( let s = 0; s < sub; s ++ ) {

			// midpoint rule on ( f, f', f'' )
			const f1 = f + 0.5 * h * g, g1 = g + 0.5 * h * k, k1 = k - 0.5 * h * 0.5 * f * k;
			f += h * g1;
			g += h * k1;
			k -= h * 0.5 * f1 * k1;

		}

	}

	return out;

}

/**
 * The mean speed in a turbulent boundary layer in wall units: the law of the wall, which is linear
 * in the thin sublayer and logarithmic above it, with the wake that completes it towards the edge.
 *
 * @param {number} eta - Height as a fraction of the thickness of the layer.
 * @param {number} reynolds - Thickness of the layer in wall units.
 * @return {number} Speed divided by the friction velocity.
 */
export function lawOfTheWall( eta, reynolds ) {

	const KAPPA = 0.41, WAKE = 0.45, y = eta * reynolds;
	return Math.log( 1 + KAPPA * y ) / KAPPA + 7.8 * ( 1 - Math.exp( - y / 11 ) - y / 11 * Math.exp( - y / 3 ) ) + 2 * WAKE / KAPPA * Math.sin( Math.PI / 2 * Math.min( eta, 1 ) ) ** 2;

}

/**
 * The mean velocity profile of a turbulent boundary layer.
 *
 * @param {number} n - Samples.
 * @param {number} top - Height of the last sample, in thicknesses of the layer.
 * @param {number} reynolds - Thickness of the layer in wall units.
 * @return {Float32Array} Speed as a fraction of the outer speed at evenly spaced heights from the wall.
 */
export function turbulentProfile( n, top, reynolds ) {

	const out = new Float32Array( n ), outer = lawOfTheWall( 1, reynolds );
	for ( let i = 0; i < n; i ++ ) out[ i ] = lawOfTheWall( Math.min( 1, i / ( n - 1 ) * top ), reynolds ) / outer;
	return out;

}
