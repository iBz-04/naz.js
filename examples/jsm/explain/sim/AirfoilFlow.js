/**
 * Viscous incompressible flow around an airfoil, on a grid that wraps the wing.
 *
 * The wing is the image of a circle under a Kármán–Trefftz conformal map, whose
 * parameters set its thickness, camber and trailing-edge angle. Composing that map with
 * ζ = μ + R e^(s + iθ) carries a rectangle in (s, θ) onto the whole region around the
 * wing, with θ running round it and s running outward. Because the map is conformal the
 * grid is orthogonal everywhere, its cells shrink smoothly towards the surface where the
 * boundary layer lives, and the Navier–Stokes equations keep a simple form:
 *
 *   ψ_ss + ψ_θθ = −h² ω
 *   ω_t = ( ψ_s ω_θ − ψ_θ ω_s + ν ( ω_ss + ω_θθ ) ) / h²
 *
 * where h is the map's scale factor. The streamfunction is solved exactly at every step
 * by a Fourier transform round the wing and a tridiagonal solve outward. The wall value
 * of ψ is chosen each step so that pressure is single-valued round the wing, the wall
 * vorticity comes from the no-slip condition, and the circulation carried in the far
 * field equals the total vorticity in the domain, so lift develops on its own as the
 * starting vortex is shed.
 *
 * Lengths are in chords and the free stream has unit speed, so time is in chord transits.
 */
export class AirfoilFlow {

	/**
	 * @param {Object} [o]
	 * @param {number} [o.thickness=0.1] - Offset of the circle's centre that sets thickness (0.05 to 0.2 is wing-like).
	 * @param {number} [o.camber=0.04] - Offset that sets camber.
	 * @param {number} [o.trailingEdgeAngle=0.15] - Radians.
	 * @param {number} [o.angle=0.1] - Angle of attack, radians.
	 * @param {number} [o.reynolds=1000] - Chord Reynolds number.
	 * @param {number} [o.radial=96] - Grid points outward.
	 * @param {number} [o.around=256] - Grid points round the wing (a power of two).
	 * @param {number} [o.farField=18] - Distance of the outer boundary, in chords.
	 * @param {number} [o.rounding=0.02] - Rounds the trailing edge slightly so the grid has no singular point.
	 */
	constructor( { thickness = 0.1, camber = 0.04, trailingEdgeAngle = 0.15, angle = 0.1, reynolds = 1000, radial = 96, around = 256, farField = 18, rounding = 0.02 } = {} ) {

		if ( around & ( around - 1 ) ) throw new Error( 'AirfoilFlow: `around` must be a power of two' );
		this.ns = radial;
		this.nt = around;
		this.reynolds = reynolds;
		this.nu = 1 / reynolds;
		this.angle = angle;
		this.time = 0;
		this.params = { thickness, camber, trailingEdgeAngle, farField, rounding };

		const N = radial * around;
		this.x = new Float64Array( N );
		this.y = new Float64Array( N );
		this.xs = new Float64Array( N ); // ∂x/∂s, ∂y/∂s: the outward direction scaled by h
		this.ys = new Float64Array( N );
		this.h2 = new Float64Array( N );
		this.psi = new Float64Array( N );
		this.omega = new Float64Array( N );
		this.pressure = new Float64Array( N );
		this.u = new Float64Array( N );
		this.v = new Float64Array( N );
		this._omegaNew = new Float64Array( N );
		this._rhs = new Float64Array( N );
		this.psiWall = 0;
		this.circulation = 0;

		this._buildGrid();
		this._fftInit();
		this.maxStep = 0.01;
		this.dt = this.maxStep;
		this._solveStream();

	}

	// --- grid ------------------------------------------------------------------------------------

	_buildGrid() {

		const { thickness, camber, trailingEdgeAngle, farField, rounding } = this.params;
		const n = 2 - trailingEdgeAngle / Math.PI, b = 1;
		const mu = [ - thickness * b, camber * b ];
		const R = Math.hypot( b - mu[ 0 ], mu[ 1 ] ) * ( 1 + rounding );
		this._map = { n, b, mu, R };

		// scale so the chord is 1 and the wing runs from x = 0 to 1
		let xmin = Infinity, xmax = - Infinity;
		const wall = [];
		for ( let i = 0; i < this.nt; i ++ ) {

			const z = this._mapPoint( 0, i * 2 * Math.PI / this.nt );
			wall.push( z );
			xmin = Math.min( xmin, z.x );
			xmax = Math.max( xmax, z.x );

		}

		this._scale = 1 / ( xmax - xmin );
		this._shift = - xmin;
		this.smax = Math.log( farField / ( R * this._scale ) );
		this.ds = this.smax / ( this.ns - 1 );
		this.dth = 2 * Math.PI / this.nt;

		for ( let j = 0; j < this.ns; j ++ ) for ( let i = 0; i < this.nt; i ++ ) {

			const k = j * this.nt + i;
			const p = this._mapPoint( j * this.ds, i * this.dth );
			this.x[ k ] = p.x;
			this.y[ k ] = p.y;
			this.xs[ k ] = p.xs;
			this.ys[ k ] = p.ys;
			this.h2[ k ] = p.xs * p.xs + p.ys * p.ys;

		}

	}

	/** Physical position and ∂(x, y)/∂s of grid coordinate (s, θ). */
	_mapPoint( s, th ) {

		const { n, b, mu, R } = this._map;
		const e = R * Math.exp( s );
		const zr = mu[ 0 ] + e * Math.cos( th ), zi = mu[ 1 ] + e * Math.sin( th ); // ζ
		// q = ((ζ − b)/(ζ + b))^n on the principal branch, continuous outside the circle
		const ar = zr - b, ai = zi, br = zr + b, bi = zi;
		const d = br * br + bi * bi;
		const rr = ( ar * br + ai * bi ) / d, ri = ( ai * br - ar * bi ) / d;
		const mod = Math.pow( Math.hypot( rr, ri ), n ), arg = n * Math.atan2( ri, rr );
		const qr = mod * Math.cos( arg ), qi = mod * Math.sin( arg );
		// z = n b (1 + q) / (1 − q)
		const nr = 1 + qr, ni = qi, dr = 1 - qr, di = - qi, dd = dr * dr + di * di;
		const wr = ( nr * dr + ni * di ) / dd, wi = ( ni * dr - nr * di ) / dd;
		let x = n * b * wr, y = n * b * wi;
		// dz/dζ = 4 n² b² q / ((1 − q)² (ζ² − b²)), then times dζ/ds = ζ − μ
		const omr = dr * dr - di * di, omi = 2 * dr * di; // (1 − q)²
		const z2r = zr * zr - zi * zi - b * b, z2i = 2 * zr * zi; // ζ² − b²
		const denr = omr * z2r - omi * z2i, deni = omr * z2i + omi * z2r;
		const dn = denr * denr + deni * deni;
		const k = 4 * n * n * b * b;
		let gr = k * ( qr * denr + qi * deni ) / dn, gi = k * ( qi * denr - qr * deni ) / dn;
		const er = e * Math.cos( th ), ei = e * Math.sin( th );
		const xs = gr * er - gi * ei, ys = gr * ei + gi * er;
		if ( this._scale !== undefined ) {

			x = ( x + this._shift ) * this._scale;
			y = y * this._scale;
			gr = xs * this._scale;
			gi = ys * this._scale;
			return { x, y, xs: gr, ys: gi };

		}

		return { x, y, xs, ys };

	}

	// --- Poisson solver: FFT round the wing, tridiagonal outward ---------------------------------

	_fftInit() {

		const N = this.nt;
		this._re = new Float64Array( N );
		this._im = new Float64Array( N );
		this._cos = new Float64Array( N / 2 );
		this._sin = new Float64Array( N / 2 );
		for ( let i = 0; i < N / 2; i ++ ) {

			this._cos[ i ] = Math.cos( 2 * Math.PI * i / N );
			this._sin[ i ] = Math.sin( 2 * Math.PI * i / N );

		}

		this._rev = new Uint32Array( N );
		const bits = Math.log2( N );
		for ( let i = 0; i < N; i ++ ) {

			let r = 0;
			for ( let b = 0; b < bits; b ++ ) r |= ( ( i >> b ) & 1 ) << ( bits - 1 - b );
			this._rev[ i ] = r;

		}

		// eigenvalues of the periodic second difference in θ
		this._lambda = new Float64Array( N );
		for ( let k = 0; k < N; k ++ ) this._lambda[ k ] = - ( 2 - 2 * Math.cos( 2 * Math.PI * k / N ) ) / ( this.dth * this.dth );
		this._specRe = new Float64Array( this.ns * N );
		this._specIm = new Float64Array( this.ns * N );
		this._ca = new Float64Array( this.ns );
		this._cb = new Float64Array( this.ns );
		this._cc = new Float64Array( this.ns );
		this._dr = new Float64Array( this.ns );
		this._di = new Float64Array( this.ns );

	}

	_fft( re, im, inverse ) {

		const N = this.nt, rev = this._rev;
		for ( let i = 0; i < N; i ++ ) {

			const r = rev[ i ];
			if ( r > i ) {

				let t = re[ i ]; re[ i ] = re[ r ]; re[ r ] = t;
				t = im[ i ]; im[ i ] = im[ r ]; im[ r ] = t;

			}

		}

		const sign = inverse ? 1 : - 1;
		for ( let size = 2; size <= N; size <<= 1 ) {

			const half = size >> 1, step = N / size;
			for ( let start = 0; start < N; start += size ) for ( let k = 0; k < half; k ++ ) {

				const c = this._cos[ k * step ], s = sign * this._sin[ k * step ];
				const a = start + k, b = a + half;
				const tr = re[ b ] * c - im[ b ] * s, ti = re[ b ] * s + im[ b ] * c;
				re[ b ] = re[ a ] - tr;
				im[ b ] = im[ a ] - ti;
				re[ a ] += tr;
				im[ a ] += ti;

			}

		}

		if ( inverse ) for ( let i = 0; i < N; i ++ ) {

			re[ i ] /= N;
			im[ i ] /= N;

		}

	}

	/**
	 * Solves f_ss + f_θθ = rhs on the grid. Row 0 is Dirichlet with values `wall`, or Neumann
	 * with ∂f/∂s = `wall` when `neumann` is true; the last row is Dirichlet with values `far`.
	 */
	_poisson( out, rhs, wall, far, neumann = false ) {

		const ns = this.ns, nt = this.nt, ds2 = this.ds * this.ds;
		const SR = this._specRe, SI = this._specIm, re = this._re, im = this._im;

		for ( let j = 0; j < ns; j ++ ) {

			for ( let i = 0; i < nt; i ++ ) {

				re[ i ] = j === 0 ? ( neumann ? rhs[ i ] : wall[ i ] ) : ( j === ns - 1 ? far[ i ] : rhs[ j * nt + i ] );
				im[ i ] = 0;

			}

			this._fft( re, im, false );
			SR.set( re, j * nt );
			SI.set( im, j * nt );

		}

		let wallRe = null, wallIm = null;
		if ( neumann ) {

			for ( let i = 0; i < nt; i ++ ) {

				re[ i ] = wall[ i ];
				im[ i ] = 0;

			}

			this._fft( re, im, false );
			wallRe = re.slice();
			wallIm = im.slice();

		}

		const a = this._ca, b = this._cb, c = this._cc, dr = this._dr, di = this._di;
		for ( let k = 0; k < nt; k ++ ) {

			const lam = this._lambda[ k ];
			// unknowns j = j0 .. ns-2
			const j0 = neumann ? 0 : 1;
			for ( let j = j0; j < ns - 1; j ++ ) {

				a[ j ] = 1 / ds2;
				b[ j ] = - 2 / ds2 + lam;
				c[ j ] = 1 / ds2;
				dr[ j ] = SR[ j * nt + k ];
				di[ j ] = SI[ j * nt + k ];

			}

			if ( neumann ) {

				// ghost f(-1) = f(1) − 2 ds g
				c[ 0 ] = 2 / ds2;
				dr[ 0 ] += 2 * wallRe[ k ] / this.ds;
				di[ 0 ] += 2 * wallIm[ k ] / this.ds;

			} else {

				dr[ 1 ] -= SR[ k ] / ds2;
				di[ 1 ] -= SI[ k ] / ds2;

			}

			dr[ ns - 2 ] -= SR[ ( ns - 1 ) * nt + k ] / ds2;
			di[ ns - 2 ] -= SI[ ( ns - 1 ) * nt + k ] / ds2;

			// Thomas algorithm on real and imaginary parts at once
			for ( let j = j0 + 1; j < ns - 1; j ++ ) {

				const m = a[ j ] / b[ j - 1 ];
				b[ j ] -= m * c[ j - 1 ];
				dr[ j ] -= m * dr[ j - 1 ];
				di[ j ] -= m * di[ j - 1 ];

			}

			SR[ ( ns - 2 ) * nt + k ] = dr[ ns - 2 ] / b[ ns - 2 ];
			SI[ ( ns - 2 ) * nt + k ] = di[ ns - 2 ] / b[ ns - 2 ];
			for ( let j = ns - 3; j >= j0; j -- ) {

				SR[ j * nt + k ] = ( dr[ j ] - c[ j ] * SR[ ( j + 1 ) * nt + k ] ) / b[ j ];
				SI[ j * nt + k ] = ( di[ j ] - c[ j ] * SI[ ( j + 1 ) * nt + k ] ) / b[ j ];

			}

		}

		for ( let j = 0; j < ns; j ++ ) {

			if ( ! neumann && j === 0 ) {

				for ( let i = 0; i < nt; i ++ ) out[ i ] = wall[ i ];
				continue;

			}

			if ( j === ns - 1 ) {

				for ( let i = 0; i < nt; i ++ ) out[ j * nt + i ] = far[ i ];
				continue;

			}

			for ( let i = 0; i < nt; i ++ ) {

				re[ i ] = SR[ j * nt + i ];
				im[ i ] = SI[ j * nt + i ];

			}

			this._fft( re, im, true );
			for ( let i = 0; i < nt; i ++ ) out[ j * nt + i ] = re[ i ];

		}

	}

	// --- time stepping ---------------------------------------------------------------------------

	_farStream( out ) {

		const nt = this.nt, j = this.ns - 1, ca = Math.cos( this.angle ), sa = Math.sin( this.angle );
		for ( let i = 0; i < nt; i ++ ) {

			const k = j * nt + i;
			const r = Math.hypot( this.x[ k ] - 0.25, this.y[ k ] );
			out[ i ] = this.y[ k ] * ca - this.x[ k ] * sa - this.circulation / ( 2 * Math.PI ) * Math.log( r );

		}

		return out;

	}

	_solveStream() {

		const ns = this.ns, nt = this.nt, ds = this.ds, ds2 = ds * ds;
		const rhs = this._rhs, h2 = this.h2, omega = this.omega, psi = this.psi;

		// circulation in the far field equals the total vorticity (the wall carries none)
		let gamma = 0;
		for ( let j = 1; j < ns - 1; j ++ ) for ( let i = 0; i < nt; i ++ ) gamma += omega[ j * nt + i ] * h2[ j * nt + i ];
		this.circulation = gamma * ds * this.dth;

		for ( let k = 0; k < ns * nt; k ++ ) rhs[ k ] = - h2[ k ] * omega[ k ];
		const zero = this._zero || ( this._zero = new Float64Array( nt ) );
		const far = this._far || ( this._far = new Float64Array( nt ) );
		this._farStream( far );
		this._poisson( psi, rhs, zero, far ); // with ψ = 0 on the wall

		// add ψ_w (1 − s/smax), choosing ψ_w so that ∮ ∂ω/∂s dθ = 0 at the wall (single-valued pressure)
		let num = 0, den = 0;
		const frac = ds / this.smax;
		for ( let i = 0; i < nt; i ++ ) {

			const w = 2 / ( h2[ i ] * ds2 );
			num += omega[ nt + i ] + w * psi[ nt + i ];
			den += w * frac;

		}

		this.psiWall = num / den;
		for ( let j = 0; j < ns; j ++ ) {

			const add = this.psiWall * ( 1 - j * ds / this.smax );
			for ( let i = 0; i < nt; i ++ ) psi[ j * nt + i ] += add;

		}

		// no-slip wall vorticity (Thom)
		for ( let i = 0; i < nt; i ++ ) omega[ i ] = - 2 * ( psi[ nt + i ] - psi[ i ] ) / ( h2[ i ] * ds2 );

	}

	/**
	 * Advances by one time step. Convection is an explicit finite-volume update whose face
	 * fluxes come from the streamfunction at cell corners, so vorticity (and with it the
	 * total circulation) is conserved exactly, with a step set from the current flow
	 * (Courant number 0.4); diffusion is implicit, split into a tridiagonal solve
	 * outward and a periodic one round the wing, so the tiny cells at the wall and at the
	 * trailing edge do not limit the step.
	 */
	step() {

		const ns = this.ns, nt = this.nt, ds = this.ds, dth = this.dth;
		const psi = this.psi, w = this.omega, wn = this._omegaNew, h2 = this.h2;
		const at = ( j, i ) => j * nt + ( ( i + nt ) % nt );
		// streamfunction at cell corners (j + ½, i + ½); differences of it give face fluxes that cancel exactly between neighbours
		const pc = this._pc || ( this._pc = new Float64Array( ns * nt ) );
		for ( let j = 0; j < ns - 1; j ++ ) for ( let i = 0; i < nt; i ++ ) {

			pc[ j * nt + i ] = 0.25 * ( psi[ j * nt + i ] + psi[ ( j + 1 ) * nt + i ] + psi[ at( j, i + 1 ) ] + psi[ at( j + 1, i + 1 ) ] );

		}

		// outward flux through the face between nodes j and j + 1, and round-the-wing flux through the face between i and i + 1
		const fs = this._fs || ( this._fs = new Float64Array( ns * nt ) );
		const ft = this._ft || ( this._ft = new Float64Array( ns * nt ) );
		for ( let j = 0; j < ns - 1; j ++ ) for ( let i = 0; i < nt; i ++ ) {

			fs[ j * nt + i ] = j === 0 ? 0 : pc[ j * nt + i ] - pc[ at( j, i - 1 ) ]; // the wall is impermeable

		}

		for ( let j = 1; j < ns - 1; j ++ ) for ( let i = 0; i < nt; i ++ ) ft[ j * nt + i ] = - ( pc[ j * nt + i ] - pc[ ( j - 1 ) * nt + i ] );

		let courant = 1e-9;
		for ( let j = 1; j < ns - 1; j ++ ) for ( let i = 0; i < nt; i ++ ) {

			const k = j * nt + i;
			const out = Math.abs( fs[ k ] ) + Math.abs( fs[ k - nt ] ) + Math.abs( ft[ k ] ) + Math.abs( ft[ at( j, i - 1 ) ] );
			courant = Math.max( courant, out / ( 2 * h2[ k ] * ds * dth ) );

		}

		const dt = Math.min( 0.4 / courant, this.maxStep );
		this.dt = dt;

		// limited upwind value on a face, from the upstream node u, its upstream neighbour uu and the downstream node d
		const face = ( uu, u, d ) => {

			const r1 = u - uu, r2 = d - u;
			return r1 * r2 <= 0 ? u : u + r1 * r2 / ( r1 + r2 ); // van Leer

		};

		const sFlux = ( j, i ) => {

			// face between j and j + 1 at column i
			const F = fs[ j * nt + i ];
			if ( F === 0 ) return 0;
			if ( F > 0 ) return F * ( j >= 1 ? face( w[ ( j - 1 ) * nt + i ], w[ j * nt + i ], w[ ( j + 1 ) * nt + i ] ) : w[ j * nt + i ] );
			return F * ( j + 2 < ns ? face( w[ ( j + 2 ) * nt + i ], w[ ( j + 1 ) * nt + i ], w[ j * nt + i ] ) : w[ ( j + 1 ) * nt + i ] );

		};

		const tFlux = ( j, i ) => {

			const F = ft[ at( j, i ) ];
			if ( F > 0 ) return F * face( w[ at( j, i - 1 ) ], w[ at( j, i ) ], w[ at( j, i + 1 ) ] );
			return F * face( w[ at( j, i + 2 ) ], w[ at( j, i + 1 ) ], w[ at( j, i ) ] );

		};

		const fsw = this._fsw || ( this._fsw = new Float64Array( ns * nt ) );
		const ftw = this._ftw || ( this._ftw = new Float64Array( ns * nt ) );
		for ( let j = 0; j < ns - 1; j ++ ) for ( let i = 0; i < nt; i ++ ) fsw[ j * nt + i ] = sFlux( j, i );
		for ( let j = 1; j < ns - 1; j ++ ) for ( let i = 0; i < nt; i ++ ) ftw[ j * nt + i ] = tFlux( j, i );

		for ( let j = 1; j < ns - 1; j ++ ) for ( let i = 0; i < nt; i ++ ) {

			const k = j * nt + i;
			const net = fsw[ k ] - fsw[ k - nt ] + ftw[ k ] - ftw[ at( j, i - 1 ) ];
			wn[ k ] = w[ k ] - dt * net / ( h2[ k ] * ds * dth );

		}

		// far boundary: no vorticity flows in; outflow carries it out unchanged
		const jf = ns - 1;
		for ( let i = 0; i < nt; i ++ ) {

			const k = jf * nt + i;
			const pt = ( psi[ at( jf, i + 1 ) ] - psi[ at( jf, i - 1 ) ] ) / ( 2 * dth );
			wn[ k ] = pt > 0 ? wn[ k - nt ] : 0;

		}

		for ( let i = 0; i < nt; i ++ ) wn[ i ] = w[ i ];
		this._diffuse( wn, dt );
		for ( let k = nt; k < ns * nt; k ++ ) w[ k ] = wn[ k ];
		this._solveStream();
		this.time += dt;

	}

	/** Implicit diffusion ω ← (1 − dt ν Δ / h²)⁻¹ ω, split by direction. */
	_diffuse( f, dt ) {

		const ns = this.ns, nt = this.nt, nu = this.nu, h2 = this.h2;
		const rs = dt * nu / ( this.ds * this.ds ), rt = dt * nu / ( this.dth * this.dth );
		const n = Math.max( ns, nt );
		const a = this._da || ( this._da = new Float64Array( n ) ), b = this._db || ( this._db = new Float64Array( n ) );
		const c = this._dc || ( this._dc = new Float64Array( n ) ), d = this._dd || ( this._dd = new Float64Array( n ) );

		// outward, j = 1 .. ns − 2, with the wall and far values held
		for ( let i = 0; i < nt; i ++ ) {

			for ( let j = 1; j < ns - 1; j ++ ) {

				const r = rs / h2[ j * nt + i ];
				a[ j ] = - r;
				b[ j ] = 1 + 2 * r;
				c[ j ] = - r;
				d[ j ] = f[ j * nt + i ];

			}

			d[ 1 ] += rs / h2[ nt + i ] * f[ i ];
			d[ ns - 2 ] += rs / h2[ ( ns - 2 ) * nt + i ] * f[ ( ns - 1 ) * nt + i ];
			for ( let j = 2; j < ns - 1; j ++ ) {

				const m = a[ j ] / b[ j - 1 ];
				b[ j ] -= m * c[ j - 1 ];
				d[ j ] -= m * d[ j - 1 ];

			}

			f[ ( ns - 2 ) * nt + i ] = d[ ns - 2 ] / b[ ns - 2 ];
			for ( let j = ns - 3; j >= 1; j -- ) f[ j * nt + i ] = ( d[ j ] - c[ j ] * f[ ( j + 1 ) * nt + i ] ) / b[ j ];

		}

		// round the wing, periodic, by the Sherman–Morrison correction of an ordinary tridiagonal solve
		const x = this._dx || ( this._dx = new Float64Array( nt ) ), z = this._dz || ( this._dz = new Float64Array( nt ) );
		const bb = this._dbb || ( this._dbb = new Float64Array( nt ) );
		const solve = ( rhs, out, diag, lo, up ) => {

			bb.set( diag );
			out.set( rhs );
			for ( let i = 1; i < nt; i ++ ) {

				const m = lo / bb[ i - 1 ];
				bb[ i ] -= m * up;
				out[ i ] -= m * out[ i - 1 ];

			}

			out[ nt - 1 ] /= bb[ nt - 1 ];
			for ( let i = nt - 2; i >= 0; i -- ) out[ i ] = ( out[ i ] - up * out[ i + 1 ] ) / bb[ i ];

		};

		const diag = this._ddiag || ( this._ddiag = new Float64Array( nt ) ), u = this._du || ( this._du = new Float64Array( nt ) );
		const row = this._drow || ( this._drow = new Float64Array( nt ) );
		for ( let j = 1; j < ns - 1; j ++ ) {

			// the coefficient varies with h² along the row; scale each equation by h² / rt so the off-diagonals are −1
			for ( let i = 0; i < nt; i ++ ) {

				const k = j * nt + i;
				const q = h2[ k ] / rt;
				diag[ i ] = q + 2;
				row[ i ] = f[ k ] * q;

			}

			// corner terms −1 at (0, nt−1) and (nt−1, 0): A = T + u vᵀ with u = (γ, 0, …, 0, −1), v = (1, 0, …, 0, −1/γ)
			const gamma = - diag[ 0 ];
			diag[ 0 ] -= gamma;
			diag[ nt - 1 ] -= 1 / gamma;
			solve( row, x, diag, - 1, - 1 );
			u.fill( 0 );
			u[ 0 ] = gamma;
			u[ nt - 1 ] = - 1;
			solve( u, z, diag, - 1, - 1 );
			const fac = ( x[ 0 ] - x[ nt - 1 ] / gamma ) / ( 1 + z[ 0 ] - z[ nt - 1 ] / gamma );
			for ( let i = 0; i < nt; i ++ ) f[ j * nt + i ] = x[ i ] - fac * z[ i ];

		}

	}

	/**
	 * Advances by `dt` chord transits, taking at most `maxSteps` steps.
	 *
	 * @return {number} Steps taken.
	 */
	advance( dt, maxSteps = 40 ) {

		this._carry = ( this._carry || 0 ) + dt;
		let n = 0;
		while ( this._carry > 0 && n < maxSteps ) {

			this.step();
			this._carry -= this.dt;
			n ++;

		}

		if ( n === maxSteps ) this._carry = 0;
		return n;

	}

	/** Restarts from rest (an impulsive start), optionally at a new angle of attack. */
	reset( angle = this.angle ) {

		this.angle = angle;
		this.omega.fill( 0 );
		this.time = 0;
		this._carry = 0;
		this._solveStream();

	}

	// --- derived fields --------------------------------------------------------------------------

	/** Fills `u`, `v` with the physical velocity at every node. */
	computeVelocity() {

		const ns = this.ns, nt = this.nt, ds = this.ds, dth = this.dth, psi = this.psi;
		for ( let j = 0; j < ns; j ++ ) for ( let i = 0; i < nt; i ++ ) {

			const k = j * nt + i;
			const ip = j * nt + ( i + 1 ) % nt, im = j * nt + ( i - 1 + nt ) % nt;
			let ps;
			if ( j === 0 ) ps = ( - 3 * psi[ k ] + 4 * psi[ k + nt ] - psi[ k + 2 * nt ] ) / ( 2 * ds );
			else if ( j === ns - 1 ) ps = ( psi[ k ] - psi[ k - nt ] ) / ds;
			else ps = ( psi[ k + nt ] - psi[ k - nt ] ) / ( 2 * ds );
			const pt = ( psi[ ip ] - psi[ im ] ) / ( 2 * dth );
			const h2 = this.h2[ k ], xs = this.xs[ k ], ys = this.ys[ k ];
			// ds/dt = ψ_θ / h², dθ/dt = −ψ_s / h², and (x_θ, y_θ) = (−y_s, x_s)
			const sd = pt / h2, td = - ps / h2;
			this.u[ k ] = j === 0 ? 0 : xs * sd - ys * td;
			this.v[ k ] = j === 0 ? 0 : ys * sd + xs * td;

		}

	}

	/**
	 * Solves for the pressure field (relative to the free stream, density 1) from the
	 * current velocity, with the wall condition ∂p/∂s = −ν ∂ω/∂θ that the momentum equation
	 * gives at a no-slip surface, and Bernoulli's value at the outer boundary.
	 */
	computePressure() {

		this.computeVelocity();
		const ns = this.ns, nt = this.nt, ds = this.ds, dth = this.dth;
		const u = this.u, v = this.v, rhs = this._rhs;
		const d = ( f, j, i, dir ) => {

			if ( dir === 0 ) {

				const k = j * nt + i;
				if ( j === 0 ) return ( - 3 * f[ k ] + 4 * f[ k + nt ] - f[ k + 2 * nt ] ) / ( 2 * ds );
				if ( j === ns - 1 ) return ( f[ k ] - f[ k - nt ] ) / ds;
				return ( f[ k + nt ] - f[ k - nt ] ) / ( 2 * ds );

			}

			return ( f[ j * nt + ( i + 1 ) % nt ] - f[ j * nt + ( i - 1 + nt ) % nt ] ) / ( 2 * dth );

		};

		for ( let j = 1; j < ns - 1; j ++ ) for ( let i = 0; i < nt; i ++ ) {

			const k = j * nt + i, xs = this.xs[ k ], ys = this.ys[ k ];
			const us = d( u, j, i, 0 ), ut = d( u, j, i, 1 ), vs = d( v, j, i, 0 ), vt = d( v, j, i, 1 );
			// ∂/∂x = (x_s ∂_s + x_θ ∂_θ)/h² and ∂/∂y = (y_s ∂_s + y_θ ∂_θ)/h², with x_θ = −y_s, y_θ = x_s; the h² cancels with the right-hand side's h²
			const h2 = this.h2[ k ];
			const ux = ( xs * us - ys * ut ) / h2, uy = ( ys * us + xs * ut ) / h2;
			const vx = ( xs * vs - ys * vt ) / h2, vy = ( ys * vs + xs * vt ) / h2;
			rhs[ k ] = h2 * 2 * ( ux * vy - uy * vx );

		}

		const wallGrad = this._wallGrad || ( this._wallGrad = new Float64Array( nt ) );
		const far = this._pFar || ( this._pFar = new Float64Array( nt ) );
		for ( let i = 0; i < nt; i ++ ) {

			wallGrad[ i ] = - this.nu * d( this.omega, 0, i, 1 ); // ∇p = ν∇²u = −ν ∇×ω at a no-slip wall
			rhs[ i ] = 0; // the Neumann row's own source: velocity and its gradients' source vanish on the wall
			const k = ( ns - 1 ) * nt + i;
			far[ i ] = 0.5 * ( 1 - u[ k ] * u[ k ] - v[ k ] * v[ k ] );

		}

		this._poisson( this.pressure, rhs, wallGrad, far, true );
		return this.pressure;

	}

	/**
	 * Lift and drag per unit span, from surface pressure and skin friction, with their
	 * coefficients (on the chord and the free-stream dynamic pressure 1/2).
	 */
	forces() {

		this.computePressure();
		const nt = this.nt, p = this.pressure, w = this.omega;
		let fx = 0, fy = 0;
		for ( let i = 0; i < nt; i ++ ) {

			const h = Math.sqrt( this.h2[ i ] );
			const nx = this.xs[ i ] / h, ny = this.ys[ i ] / h; // outward from the wing
			const dl = h * this.dth;
			fx += ( - p[ i ] * nx - this.nu * w[ i ] * ny ) * dl;
			fy += ( - p[ i ] * ny + this.nu * w[ i ] * nx ) * dl;

		}

		const ca = Math.cos( this.angle ), sa = Math.sin( this.angle );
		const drag = fx * ca + fy * sa, lift = - fx * sa + fy * ca;
		return { lift, drag, cl: lift / 0.5, cd: drag / 0.5 };

	}

	/**
	 * Triangle indices covering the grid (two per cell, wrapping round the wing), for a
	 * mesh whose vertices are the grid nodes `x`, `y` and whose colours show a field.
	 *
	 * @return {Uint32Array}
	 */
	triangles() {

		const ns = this.ns, nt = this.nt, out = new Uint32Array( ( ns - 1 ) * nt * 6 );
		let o = 0;
		for ( let j = 0; j < ns - 1; j ++ ) for ( let i = 0; i < nt; i ++ ) {

			const a = j * nt + i, b = j * nt + ( i + 1 ) % nt, c = a + nt, d = b + nt;
			out.set( [ a, b, d, a, d, c ], o );
			o += 6;

		}

		return out;

	}

	/** Vorticity, speed or pressure at every node, as a view of an internal array. */
	field( name ) {

		if ( name === 'vorticity' ) return this.omega;
		if ( name === 'pressure' ) return this.computePressure();
		this.computeVelocity();
		const sp = this._speed || ( this._speed = new Float64Array( this.ns * this.nt ) );
		for ( let k = 0; k < sp.length; k ++ ) sp[ k ] = Math.hypot( this.u[ k ], this.v[ k ] );
		return sp;

	}

	/** The wing's outline as [x0, y0, x1, y1, ...], closed implicitly. */
	surface() {

		const out = new Float64Array( this.nt * 2 );
		for ( let i = 0; i < this.nt; i ++ ) {

			out[ 2 * i ] = this.x[ i ];
			out[ 2 * i + 1 ] = this.y[ i ];

		}

		return out;

	}

	// --- markers ---------------------------------------------------------------------------------

	/**
	 * Grid coordinates (s, θ) of a physical point, found by Newton's method on the map.
	 *
	 * @return {?{s: number, t: number}} null if the point is inside the wing or outside the grid.
	 */
	locate( x, y ) {

		// start from the nearest grid node
		let best = 0, bd = Infinity;
		for ( let k = 0; k < this.x.length; k += 3 ) {

			const d = ( this.x[ k ] - x ) ** 2 + ( this.y[ k ] - y ) ** 2;
			if ( d < bd ) {

				bd = d;
				best = k;

			}

		}

		let s = Math.floor( best / this.nt ) * this.ds, t = ( best % this.nt ) * this.dth;
		for ( let it = 0; it < 20; it ++ ) {

			const p = this._mapPoint( s, t );
			const ex = p.x - x, ey = p.y - y;
			const h2 = p.xs * p.xs + p.ys * p.ys;
			// inverse of [[x_s, x_θ], [y_s, y_θ]] = [[x_s, −y_s], [y_s, x_s]] is its transpose over h²
			s -= ( p.xs * ex + p.ys * ey ) / h2;
			t -= ( - p.ys * ex + p.xs * ey ) / h2;
			if ( ex * ex + ey * ey < 1e-16 ) break;

		}

		if ( s < 0 || s > this.smax ) return null;
		return { s, t: ( ( t % ( 2 * Math.PI ) ) + 2 * Math.PI ) % ( 2 * Math.PI ) };

	}

	/** Grid-space velocity (ds/dt, dθ/dt) at grid coordinate (s, θ), bilinearly interpolated. */
	gridVelocity( s, t, out = [ 0, 0 ] ) {

		const ns = this.ns, nt = this.nt, psi = this.psi;
		const fj = Math.min( Math.max( s / this.ds, 0 ), ns - 1.0001 ), fi = t / this.dth;
		const j = Math.floor( fj ), i = Math.floor( fi ), a = fj - j, b = fi - i;
		const val = ( jj, ii ) => {

			ii = ( ( ii % nt ) + nt ) % nt;
			const k = jj * nt + ii;
			const jp = Math.min( jj + 1, ns - 1 ), jm = Math.max( jj - 1, 0 );
			const ps = ( psi[ jp * nt + ii ] - psi[ jm * nt + ii ] ) / ( ( jp - jm ) * this.ds );
			const pt = ( psi[ jj * nt + ( ii + 1 ) % nt ] - psi[ jj * nt + ( ii - 1 + nt ) % nt ] ) / ( 2 * this.dth );
			return [ pt / this.h2[ k ], - ps / this.h2[ k ] ];

		};

		const v00 = val( j, i ), v10 = val( j + 1, i ), v01 = val( j, i + 1 ), v11 = val( j + 1, i + 1 );
		out[ 0 ] = ( v00[ 0 ] * ( 1 - a ) + v10[ 0 ] * a ) * ( 1 - b ) + ( v01[ 0 ] * ( 1 - a ) + v11[ 0 ] * a ) * b;
		out[ 1 ] = ( v00[ 1 ] * ( 1 - a ) + v10[ 1 ] * a ) * ( 1 - b ) + ( v01[ 1 ] * ( 1 - a ) + v11[ 1 ] * a ) * b;
		return out;

	}

	/** Physical position of grid coordinate (s, θ). */
	position( s, t ) {

		const p = this._mapPoint( s, t );
		return { x: p.x, y: p.y };

	}

}
