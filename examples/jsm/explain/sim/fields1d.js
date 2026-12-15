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

/** Solves a tridiagonal system in place (Thomas algorithm). Overwrites c and d. */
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
	 */
	constructor( { nx = 200, ny = 50, length = 3, height = 0.75, viscosity = 0.002, outer = () => 1 } = {} ) {

		this.nx = nx;
		this.ny = ny;
		this.dx = length / nx;
		this.dy = height / ( ny - 1 );
		this.viscosity = viscosity;
		this.outer = outer;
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

	/** Advances by dt, split into as many stable sub-steps as needed. */
	step( dt ) {

		const n = Math.ceil( dt / this.maxStep() - 1e-9 );
		for ( let k = 0; k < n; k ++ ) this._substep( dt / n );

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
		for ( let i = 1; i < nx; i ++ ) {

			v[ i ] = 0;
			for ( let j = 1; j < ny; j ++ ) {

				const k = j * nx + i;
				const dudx = 0.5 * ( ( u[ k ] - u[ k - 1 ] ) + ( u[ k - nx ] - u[ k - nx - 1 ] ) ) / dx;
				v[ k ] = v[ k - nx ] - dudx * dy;

			}

		}

	}

	/** Velocity at (column i, row j). */
	at( i, j ) {

		return this.u[ j * this.nx + i ];

	}

	/** Height where u first reaches 99 % of the outer velocity at column i (linear interpolation). */
	thickness( i, fraction = 0.99 ) {

		const { nx, ny, dy } = this;
		const U = this.outer( i * this.dx ) * fraction;
		for ( let j = 1; j < ny; j ++ ) {

			const a = this.u[ ( j - 1 ) * nx + i ], b = this.u[ j * nx + i ];
			if ( b >= U ) return ( j - 1 + ( U - a ) / ( b - a || 1 ) ) * dy;

		}

		return ( ny - 1 ) * dy;

	}

	/** Wall shear rate du/dy at the wall for column i (negative = reversed flow, separated). */
	wallShear( i ) {

		const nx = this.nx;
		// second-order one-sided difference
		return ( - 3 * this.u[ i ] + 4 * this.u[ nx + i ] - this.u[ 2 * nx + i ] ) / ( 2 * this.dy );

	}

}
