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
 * A wing section of any other shape (a NACA section, a plate with round ends, a blunt body)
 * can be given as an outline instead. The map then gains one more analytic factor,
 * ζ → μ + R ζ exp( Σ cₖ ζ⁻ᵏ ), whose coefficients are found so that the unit circle lands on
 * the given outline, and everything else stays as it was.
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
	 * @param {number} [o.wallSpacing=1] - Height of the cells on the surface as a fraction of what even spacing would
	 *     give. Values below 1 crowd the grid lines towards the surface, which a thin boundary layer needs.
	 * @param {number} [o.courant=0.4] - Courant number of the convection step; up to about 0.8 stays stable and runs faster.
	 * @param {?Object} [o.shape=null] - A section outline from `AirfoilFlow.naca`, `AirfoilFlow.plate` or `AirfoilFlow.ellipse`
	 *     (or any `{ points, nose, tail, tailAngle }` of the same form); replaces `thickness`, `camber`, `trailingEdgeAngle` and `rounding`.
	 */
	constructor( { thickness = 0.1, camber = 0.04, trailingEdgeAngle = 0.15, angle = 0.1, reynolds = 1000, radial = 96, around = 256, farField = 18, rounding = 0.02, wallSpacing = 1, courant = 0.4, shape = null } = {} ) {

		if ( around & ( around - 1 ) ) throw new Error( 'AirfoilFlow: `around` must be a power of two' );
		this.ns = radial;
		this.nt = around;
		this.reynolds = reynolds;
		this.nu = 1 / reynolds;
		this.angle = angle;
		this.time = 0;
		this.params = { thickness, camber, trailingEdgeAngle, farField, rounding, wallSpacing };
		this.shape = shape;
		this.courant = courant;
		this._series = null;

		const N = radial * around;
		this.x = new Float64Array( N );
		this.y = new Float64Array( N );
		this.xs = new Float64Array( N ); // ∂x/∂s, ∂y/∂s: the outward direction scaled by h
		this.ys = new Float64Array( N );
		this.h2 = new Float64Array( N );
		this.s = new Float64Array( radial ); // outward coordinate of each grid line
		this._mh = new Float64Array( radial ); // spacing between lines j and j + 1, in units of ds
		this._ms = new Float64Array( radial ); // width of the cell round line j, in units of ds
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

		if ( this.shape ) return this._buildShapeGrid();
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
		// what the potential flow needs: the map's scale far away, and where on the circle the trailing edge is
		this._farScale = { re: R * this._scale, im: 0 };
		this._tailTheta = Math.atan2( - mu[ 1 ], b - mu[ 0 ] );
		this._spaceLines( Math.log( farField / ( R * this._scale ) ) );

		for ( let j = 0; j < this.ns; j ++ ) for ( let i = 0; i < this.nt; i ++ ) {

			const k = j * this.nt + i;
			const p = this._mapPoint( this.s[ j ], i * this.dth );
			this.x[ k ] = p.x;
			this.y[ k ] = p.y;
			this.xs[ k ] = p.xs;
			this.ys[ k ] = p.ys;
			this.h2[ k ] = p.xs * p.xs + p.ys * p.ys;

		}

	}

	/**
	 * Places the grid lines between the surface (s = 0) and the outer boundary (s = smax):
	 * evenly, or crowded towards the surface along a hyperbolic sine when `wallSpacing` is below 1.
	 */
	_spaceLines( smax ) {

		const ns = this.ns, ratio = Math.min( 1, this.params.wallSpacing );
		this.smax = smax;
		this.ds = smax / ( ns - 1 );
		this.dth = 2 * Math.PI / this.nt;
		// κ / sinh κ is the first cell's share of an even cell
		let lo = 0, hi = 40;
		for ( let it = 0; it < 80 && ratio < 1; it ++ ) {

			const mid = ( lo + hi ) / 2;
			if ( mid / Math.sinh( mid ) > ratio ) lo = mid; else hi = mid;

		}

		const kappa = ratio < 1 ? ( lo + hi ) / 2 : 0;
		for ( let j = 0; j < ns; j ++ ) this.s[ j ] = kappa > 0 ? smax * Math.sinh( kappa * j / ( ns - 1 ) ) / Math.sinh( kappa ) : j * this.ds;
		this.s[ ns - 1 ] = smax;
		for ( let j = 0; j < ns - 1; j ++ ) this._mh[ j ] = kappa > 0 ? ( this.s[ j + 1 ] - this.s[ j ] ) / this.ds : 1;
		this._mh[ ns - 1 ] = this._mh[ ns - 2 ];
		for ( let j = 1; j < ns; j ++ ) this._ms[ j ] = 0.5 * ( this._mh[ j - 1 ] + this._mh[ j ] );
		this._ms[ 0 ] = this._mh[ 0 ];

	}

	/** The fractional line index of outward coordinate s. */
	_line( s ) {

		const ns = this.ns, S = this.s;
		if ( this.params.wallSpacing >= 1 ) return s / this.ds;
		if ( s <= 0 ) return 0;
		if ( s >= this.smax ) return ns - 1;
		let lo = 0, hi = ns - 1;
		while ( hi - lo > 1 ) {

			const mid = ( lo + hi ) >> 1;
			if ( S[ mid ] > s ) hi = mid; else lo = mid;

		}

		return lo + ( s - S[ lo ] ) / ( S[ hi ] - S[ lo ] );

	}

	/**
	 * The line of the grid an outward coordinate falls on.
	 *
	 * @param {number} s
	 * @return {number} A fractional index between 0 and the number of lines less one.
	 */
	lineIndex( s ) {

		return Math.min( Math.max( this._line( s ), 0 ), this.ns - 1 );

	}

	/** Physical position and ∂(x, y)/∂s of grid coordinate (s, θ). */
	_mapPoint( s, th ) {

		if ( this._series ) return this._mapInto( s, th, { x: 0, y: 0, xs: 0, ys: 0 } );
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

	// --- sections given as an outline -------------------------------------------------------------

	/**
	 * Finds the map for `this.shape`. The outline is first carried through the inverse of a
	 * Kármán–Trefftz map whose two singular points sit just inside the nose and the tail,
	 * which turns it into a curve close to a circle; the series that takes the unit circle
	 * onto that curve then follows from the fact that the logarithm of its radius and the
	 * shift of its angle are a harmonic function and its conjugate on the circle, found by
	 * repeated Fourier transforms.
	 */
	_fitShape() {

		const { points, nose, tail, tailAngle = 0 } = this.shape;
		const m = points.length / 2, n = 2 - tailAngle / Math.PI;
		const cr = ( tail[ 0 ] + nose[ 0 ] ) / 2, ci = ( tail[ 1 ] + nose[ 1 ] ) / 2;
		const dr = ( tail[ 0 ] - nose[ 0 ] ) / ( 2 * n ), di = ( tail[ 1 ] - nose[ 1 ] ) / ( 2 * n ), dd = dr * dr + di * di;

		// the outline in the plane of the near-circle
		const wr = new Float64Array( m ), wi = new Float64Array( m );
		let area = 0;
		for ( let k = 0; k < m; k ++ ) {

			const ax = points[ 2 * k ] - cr, ay = points[ 2 * k + 1 ] - ci;
			const zr = ( ax * dr + ay * di ) / dd, zi = ( ay * dr - ax * di ) / dd;
			// q = ((z − n)/(z + n))^(1/n), then w = (1 + q)/(1 − q)
			const br = zr + n, den = br * br + zi * zi;
			const rr = ( ( zr - n ) * br + zi * zi ) / den, ri = ( zi * br - ( zr - n ) * zi ) / den;
			const mod = Math.pow( Math.hypot( rr, ri ), 1 / n ), arg = Math.atan2( ri, rr ) / n;
			const qr = mod * Math.cos( arg ), qi = mod * Math.sin( arg );
			const er = 1 - qr, ei = - qi, ee = er * er + ei * ei;
			wr[ k ] = ( ( 1 + qr ) * er + qi * ei ) / ee;
			wi[ k ] = ( qi * er - ( 1 + qr ) * ei ) / ee;
			const k1 = ( k + 1 ) % m;
			area += points[ 2 * k ] * points[ 2 * k1 + 1 ] - points[ 2 * k1 ] * points[ 2 * k + 1 ];

		}

		// centre of the near-circle: the mean of the curve weighted by its length
		let mr = 0, mi = 0, len = 0;
		for ( let k = 0; k < m; k ++ ) {

			const k1 = ( k + 1 ) % m, l = Math.hypot( wr[ k1 ] - wr[ k ], wi[ k1 ] - wi[ k ] );
			mr += ( wr[ k ] + wr[ k1 ] ) / 2 * l;
			mi += ( wi[ k ] + wi[ k1 ] ) / 2 * l;
			len += l;

		}

		mr /= len;
		mi /= len;

		// log radius against angle, with the angle increasing
		const phi = new Float64Array( m + 1 ), lr = new Float64Array( m + 1 );
		const dir = area > 0 ? 1 : - 1;
		let prev = 0;
		for ( let k = 0; k < m; k ++ ) {

			const kk = dir > 0 ? k : ( m - k ) % m;
			let a = Math.atan2( wi[ kk ] - mi, wr[ kk ] - mr );
			if ( k > 0 ) while ( a < prev - Math.PI ) a += 2 * Math.PI;
			phi[ k ] = a;
			lr[ k ] = Math.log( Math.hypot( wr[ kk ] - mr, wi[ kk ] - mi ) );
			prev = a;

		}

		phi[ m ] = phi[ 0 ] + 2 * Math.PI;
		lr[ m ] = lr[ 0 ];
		let cursor = 0;
		const radius = ( a ) => {

			a -= 2 * Math.PI * Math.floor( ( a - phi[ 0 ] ) / ( 2 * Math.PI ) );
			if ( a < phi[ cursor ] ) cursor = 0;
			while ( cursor < m - 1 && phi[ cursor + 1 ] < a ) cursor ++;
			const span = phi[ cursor + 1 ] - phi[ cursor ];
			const f = span > 0 ? ( a - phi[ cursor ] ) / span : 0;
			return lr[ cursor ] + ( lr[ cursor + 1 ] - lr[ cursor ] ) * f;

		};

		const M = 512, re = new Float64Array( M ), im = new Float64Array( M ), eps = new Float64Array( M ), psi = new Float64Array( M );
		for ( let it = 0; it < 60; it ++ ) {

			for ( let j = 0; j < M; j ++ ) {

				psi[ j ] = radius( 2 * Math.PI * j / M + eps[ j ] );
				re[ j ] = psi[ j ];
				im[ j ] = 0;

			}

			fft( re, im, false );
			// the conjugate function: multiply each mode by i sign( k )
			for ( let k = 0; k < M; k ++ ) {

				const sign = k === 0 || k === M / 2 ? 0 : ( k < M / 2 ? 1 : - 1 );
				const t = re[ k ];
				re[ k ] = - sign * im[ k ];
				im[ k ] = sign * t;

			}

			fft( re, im, true );
			let change = 0;
			for ( let j = 0; j < M; j ++ ) {

				const e = 0.5 * ( eps[ j ] + re[ j ] );
				change = Math.max( change, Math.abs( e - eps[ j ] ) );
				eps[ j ] = e;

			}

			if ( change < 1e-11 ) break;

		}

		for ( let j = 0; j < M; j ++ ) {

			re[ j ] = psi[ j ];
			im[ j ] = 0;

		}

		fft( re, im, false );
		const K = 96, a = new Float64Array( K + 1 ), b = new Float64Array( K + 1 );
		for ( let k = 1; k <= K; k ++ ) {

			// cₖ = 2 conj( Cₖ ), tapered so that the cut-off leaves no ripples on the surface
			const x = Math.PI * k / ( K + 1 ), taper = Math.sin( x ) / x;
			a[ k ] = 2 * re[ k ] / M * taper;
			b[ k ] = - 2 * im[ k ] / M * taper;

		}

		this._series = { n, cr, ci, dr, di, mr, mi, R: Math.exp( re[ 0 ] / M ), K, a, b };

	}

	_buildShapeGrid() {

		this._fitShape();
		const S = this._series, scale = Math.hypot( S.dr, S.di ) * S.R;
		this._farScale = { re: S.dr * S.R, im: S.di * S.R };
		this._spaceLines( Math.log( this.params.farField / scale ) );
		const p = { x: 0, y: 0, xs: 0, ys: 0 };
		for ( let j = 0; j < this.ns; j ++ ) for ( let i = 0; i < this.nt; i ++ ) {

			const k = j * this.nt + i;
			this._mapInto( this.s[ j ], i * this.dth, p );
			this.x[ k ] = p.x;
			this.y[ k ] = p.y;
			this.xs[ k ] = p.xs;
			this.ys[ k ] = p.ys;
			this.h2[ k ] = p.xs * p.xs + p.ys * p.ys;

		}

		// the trailing edge is the wall point furthest along the line from the nose to the tail
		const { nose, tail } = this.shape, ax = tail[ 0 ] - nose[ 0 ], ay = tail[ 1 ] - nose[ 1 ];
		let best = 0, far = - Infinity;
		for ( let i = 0; i < this.nt; i ++ ) {

			const d = this.x[ i ] * ax + this.y[ i ] * ay;
			if ( d > far ) {

				far = d;
				best = i;

			}

		}

		const at = ( i ) => {

			const k = ( i + this.nt ) % this.nt;
			return this.x[ k ] * ax + this.y[ k ] * ay;

		};

		const curve = at( best - 1 ) - 2 * at( best ) + at( best + 1 );
		this._tailTheta = ( best + ( curve < 0 ? 0.5 * ( at( best - 1 ) - at( best + 1 ) ) / curve : 0 ) ) * this.dth;

	}

	/**
	 * Position and ∂(x, y)/∂s of grid coordinate (s, θ) for a section given as an outline, written into `out`.
	 *
	 * @param {number} s
	 * @param {number} th
	 * @param {{x: number, y: number, xs: number, ys: number}} out
	 * @return {{x: number, y: number, xs: number, ys: number}} `out`.
	 */
	_mapInto( s, th, out ) {

		const { n, cr, ci, dr, di, mr, mi, R, a, b } = this._series;
		// S = Σ cₖ ζ⁻ᵏ and T = Σ k cₖ ζ⁻ᵏ by Horner's rule, skipping the terms too small to matter far from the wall
		const e = Math.exp( - s ), ur = e * Math.cos( th ), ui = - e * Math.sin( th );
		const K = s > 0.3 ? Math.min( this._series.K, Math.ceil( 30 / s ) ) : this._series.K;
		let sr = 0, si = 0, tr = 0, ti = 0;
		for ( let k = K; k >= 1; k -- ) {

			let x = sr + a[ k ], y = si + b[ k ];
			sr = x * ur - y * ui;
			si = x * ui + y * ur;
			x = tr + k * a[ k ];
			y = ti + k * b[ k ];
			tr = x * ur - y * ui;
			ti = x * ui + y * ur;

		}

		// w − μ = R ζ exp( S ), and dw/ds = ( w − μ )( 1 − T )
		const g = R / e * Math.exp( sr ), gr = g * Math.cos( th + si ), gi = g * Math.sin( th + si );
		const wr = mr + gr, wi = mi + gi;
		const wsr = gr * ( 1 - tr ) + gi * ti, wsi = gi * ( 1 - tr ) - gr * ti;
		// q = ((w − 1)/(w + 1))^n, z = n (1 + q)/(1 − q), dz/dw = 4 n² q / ((1 − q)² (w² − 1))
		const br = wr + 1, den = br * br + wi * wi;
		const rr = ( ( wr - 1 ) * br + wi * wi ) / den, ri = ( wi * br - ( wr - 1 ) * wi ) / den;
		const mod = Math.pow( Math.hypot( rr, ri ), n ), arg = n * Math.atan2( ri, rr );
		const qr = mod * Math.cos( arg ), qi = mod * Math.sin( arg );
		const er = 1 - qr, ei = - qi, ee = er * er + ei * ei;
		const zr = n * ( ( 1 + qr ) * er + qi * ei ) / ee, zi = n * ( qi * er - ( 1 + qr ) * ei ) / ee;
		const omr = er * er - ei * ei, omi = 2 * er * ei;
		const w2r = wr * wr - wi * wi - 1, w2i = 2 * wr * wi;
		const fr = omr * w2r - omi * w2i, fi = omr * w2i + omi * w2r, ff = fr * fr + fi * fi;
		const k4 = 4 * n * n;
		const pr = k4 * ( qr * fr + qi * fi ) / ff, pi = k4 * ( qi * fr - qr * fi ) / ff;
		const zsr = pr * wsr - pi * wsi, zsi = pr * wsi + pi * wsr;
		out.x = cr + dr * zr - di * zi;
		out.y = ci + dr * zi + di * zr;
		out.xs = dr * zsr - di * zsi;
		out.ys = dr * zsi + di * zsr;
		return out;

	}

	/**
	 * Replaces the section with another outline while the flow keeps running: the grid is
	 * rebuilt in place and the vorticity stays where it was in grid coordinates, so a small
	 * change of shape disturbs the flow only as much as the change itself.
	 *
	 * @param {Object} shape - As for the constructor.
	 */
	setShape( shape ) {

		this.shape = shape;
		this._buildShapeGrid();
		this._solveStream();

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
	 * Solves f_ss + f_θθ = rhs on the grid (with the s-derivatives taken on the lines as they are spaced). Row 0 is Dirichlet with values `wall`, or Neumann
	 * with ∂f/∂s = `wall` when `neumann` is true; the last row is Dirichlet with values `far`.
	 */
	_poisson( out, rhs, wall, far, neumann = false ) {

		const ns = this.ns, nt = this.nt, ds2 = this.ds * this.ds, mh = this._mh, ms = this._ms;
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

				a[ j ] = 1 / ( ds2 * ms[ j ] * mh[ j > 0 ? j - 1 : 0 ] );
				c[ j ] = 1 / ( ds2 * ms[ j ] * mh[ j ] );
				b[ j ] = - a[ j ] - c[ j ] + lam;
				dr[ j ] = SR[ j * nt + k ];
				di[ j ] = SI[ j * nt + k ];

			}

			if ( neumann ) {

				// ghost f(-1) = f(1) − 2 ds g
				c[ 0 ] *= 2;
				dr[ 0 ] += 2 * wallRe[ k ] / ( this.ds * mh[ 0 ] );
				di[ 0 ] += 2 * wallIm[ k ] / ( this.ds * mh[ 0 ] );

			} else {

				dr[ 1 ] -= SR[ k ] * a[ 1 ];
				di[ 1 ] -= SI[ k ] * a[ 1 ];

			}

			dr[ ns - 2 ] -= SR[ ( ns - 1 ) * nt + k ] * c[ ns - 2 ];
			di[ ns - 2 ] -= SI[ ( ns - 1 ) * nt + k ] * c[ ns - 2 ];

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

		const ns = this.ns, nt = this.nt, ds = this.ds, ms = this._ms;
		const first = this.s[ 1 ], ds2 = first * first; // the wall formulas use the height of the first cell
		const rhs = this._rhs, h2 = this.h2, omega = this.omega, psi = this.psi;

		// circulation in the far field equals the total vorticity (the wall carries none)
		let gamma = 0;
		for ( let j = 1; j < ns - 1; j ++ ) for ( let i = 0; i < nt; i ++ ) gamma += omega[ j * nt + i ] * h2[ j * nt + i ] * ms[ j ];
		this.circulation = gamma * ds * this.dth;

		for ( let k = 0; k < ns * nt; k ++ ) rhs[ k ] = - h2[ k ] * omega[ k ];
		const zero = this._zero || ( this._zero = new Float64Array( nt ) );
		const far = this._far || ( this._far = new Float64Array( nt ) );
		this._farStream( far );
		this._poisson( psi, rhs, zero, far ); // with ψ = 0 on the wall

		// add ψ_w (1 − s/smax), choosing ψ_w so that ∮ ∂ω/∂s dθ = 0 at the wall (single-valued pressure)
		let num = 0, den = 0;
		const frac = first / this.smax;
		for ( let i = 0; i < nt; i ++ ) {

			const w = 2 / ( h2[ i ] * ds2 );
			num += omega[ nt + i ] + w * psi[ nt + i ];
			den += w * frac;

		}

		this.psiWall = num / den;
		for ( let j = 0; j < ns; j ++ ) {

			const add = this.psiWall * ( 1 - this.s[ j ] / this.smax );
			for ( let i = 0; i < nt; i ++ ) psi[ j * nt + i ] += add;

		}

		// no-slip wall vorticity (Thom)
		for ( let i = 0; i < nt; i ++ ) omega[ i ] = - 2 * ( psi[ nt + i ] - psi[ i ] ) / ( h2[ i ] * ds2 );

	}

	/**
	 * Advances by one time step. Convection is an explicit finite-volume update whose face
	 * fluxes come from the streamfunction at cell corners, so vorticity (and with it the
	 * total circulation) is conserved exactly, with a step set from the current flow
	 * (Courant number `courant`); diffusion is implicit, split into a tridiagonal solve
	 * outward and a periodic one round the wing, so the tiny cells at the wall and at the
	 * trailing edge do not limit the step.
	 */
	step() {

		const ns = this.ns, nt = this.nt, ds = this.ds, dth = this.dth, ms = this._ms;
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
			courant = Math.max( courant, out / ( 2 * h2[ k ] * ms[ j ] * ds * dth ) );

		}

		const dt = Math.min( this.courant / courant, this.maxStep );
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
			wn[ k ] = w[ k ] - dt * net / ( h2[ k ] * ms[ j ] * ds * dth );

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

		const ns = this.ns, nt = this.nt, nu = this.nu, h2 = this.h2, mh = this._mh, ms = this._ms;
		const rs = dt * nu / ( this.ds * this.ds ), rt = dt * nu / ( this.dth * this.dth );
		const n = Math.max( ns, nt );
		const a = this._da || ( this._da = new Float64Array( n ) ), b = this._db || ( this._db = new Float64Array( n ) );
		const c = this._dc || ( this._dc = new Float64Array( n ) ), d = this._dd || ( this._dd = new Float64Array( n ) );

		// outward, j = 1 .. ns − 2, with the wall and far values held
		for ( let i = 0; i < nt; i ++ ) {

			for ( let j = 1; j < ns - 1; j ++ ) {

				const r = rs / ( h2[ j * nt + i ] * ms[ j ] );
				a[ j ] = - r / mh[ j - 1 ];
				c[ j ] = - r / mh[ j ];
				b[ j ] = 1 - a[ j ] - c[ j ];
				d[ j ] = f[ j * nt + i ];

			}

			d[ 1 ] -= a[ 1 ] * f[ i ];
			d[ ns - 2 ] -= c[ ns - 2 ] * f[ ( ns - 1 ) * nt + i ];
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
	 * @param {number} dt
	 * @param {number} [maxSteps=40]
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

	/**
	 * Restarts from rest (an impulsive start), optionally at a new angle of attack.
	 *
	 * @param {number} [angle=this.angle]
	 */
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

		const ns = this.ns, nt = this.nt, dth = this.dth, psi = this.psi, S = this.s;
		for ( let j = 0; j < ns; j ++ ) for ( let i = 0; i < nt; i ++ ) {

			const k = j * nt + i;
			const ip = j * nt + ( i + 1 ) % nt, im = j * nt + ( i - 1 + nt ) % nt;
			let ps;
			if ( j === 0 ) ps = ( - 3 * psi[ k ] + 4 * psi[ k + nt ] - psi[ k + 2 * nt ] ) / ( 4 * S[ 1 ] - S[ 2 ] );
			else if ( j === ns - 1 ) ps = ( psi[ k ] - psi[ k - nt ] ) / ( S[ j ] - S[ j - 1 ] );
			else ps = ( psi[ k + nt ] - psi[ k - nt ] ) / ( S[ j + 1 ] - S[ j - 1 ] );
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
		const ns = this.ns, nt = this.nt, dth = this.dth, S = this.s;
		const u = this.u, v = this.v, rhs = this._rhs;
		const d = ( f, j, i, dir ) => {

			if ( dir === 0 ) {

				const k = j * nt + i;
				if ( j === 0 ) return ( - 3 * f[ k ] + 4 * f[ k + nt ] - f[ k + 2 * nt ] ) / ( 4 * S[ 1 ] - S[ 2 ] );
				if ( j === ns - 1 ) return ( f[ k ] - f[ k - nt ] ) / ( S[ j ] - S[ j - 1 ] );
				return ( f[ k + nt ] - f[ k - nt ] ) / ( S[ j + 1 ] - S[ j - 1 ] );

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
	 *
	 * @param {boolean} [fresh=true] - Pass false to reuse the pressure of the last `computePressure` call.
	 * @param {Object} [out] - Filled and returned instead of a new object. Also receives `fx`, `fy`, the force in
	 *     the wing's own axes, and `px`, `py`, the part of it that pressure alone makes.
	 * @return {{lift: number, drag: number, cl: number, cd: number}}
	 */
	forces( fresh = true, out = {} ) {

		if ( fresh ) this.computePressure();
		const nt = this.nt, p = this.pressure, w = this.omega;
		let fx = 0, fy = 0, px = 0, py = 0;
		for ( let i = 0; i < nt; i ++ ) {

			const h = Math.sqrt( this.h2[ i ] );
			const nx = this.xs[ i ] / h, ny = this.ys[ i ] / h; // outward from the wing
			const dl = h * this.dth;
			px -= p[ i ] * nx * dl;
			py -= p[ i ] * ny * dl;
			fx += ( - p[ i ] * nx - this.nu * w[ i ] * ny ) * dl;
			fy += ( - p[ i ] * ny + this.nu * w[ i ] * nx ) * dl;

		}

		const ca = Math.cos( this.angle ), sa = Math.sin( this.angle );
		out.drag = fx * ca + fy * sa;
		out.lift = - fx * sa + fy * ca;
		out.cl = out.lift / 0.5;
		out.cd = out.drag / 0.5;
		out.fx = fx;
		out.fy = fy;
		out.px = px;
		out.py = py;
		return out;

	}

	/**
	 * Pressure of the ideal flow round the section: no viscosity, no wake, and just enough
	 * circulation for the air to leave the trailing edge smoothly. It is known in closed
	 * form on this grid, because the map turns the section into a circle.
	 *
	 * @param {number} [angle] - Angle of attack, radians; defaults to the current one.
	 * @param {Float64Array} [out] - One value per node; defaults to a new array.
	 * @return {Float64Array} Pressure relative to the free stream, density 1.
	 */
	potentialPressure( angle = this.angle, out = new Float64Array( this.ns * this.nt ) ) {

		const ns = this.ns, nt = this.nt, far = this._farScale;
		// far away z e^(−iα) = U e^(iβ) e^(s + iθ), so ψ = U ( e^s − e^(−s) ) sin( θ + β ) − Γ s / 2π
		const U = Math.hypot( far.re, far.im ), beta = Math.atan2( far.im, far.re ) - angle;
		const g = 2 * U * Math.sin( this._tailTheta + beta ); // Γ / 2π from the trailing-edge condition
		for ( let j = 0; j < ns; j ++ ) {

			const s = this.s[ j ], e = Math.exp( s ), ps = U * ( e + 1 / e ), pt = U * ( e - 1 / e );
			for ( let i = 0; i < nt; i ++ ) {

				const k = j * nt + i, th = i * this.dth + beta;
				const a = ps * Math.sin( th ) - g, b = pt * Math.cos( th );
				out[ k ] = 0.5 * ( 1 - ( a * a + b * b ) / this.h2[ k ] );

			}

		}

		return out;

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

	/**
	 * Vorticity, speed or pressure at every node, as a view of an internal array.
	 *
	 * @param {string} name
	 */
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
	 * @param {number} x
	 * @param {number} y
	 * @param {?{s: number, t: number}} [from=null] - A nearby point to start from (such as where a marker was
	 *     a moment ago); without it the search starts from the nearest grid node.
	 * @param {{s: number, t: number}} [out] - Filled and returned instead of a new object.
	 * @return {?{s: number, t: number}} null if the point is inside the wing or outside the grid.
	 */
	locate( x, y, from = null, out = { s: 0, t: 0 } ) {

		let s, t;
		if ( from ) {

			s = from.s;
			t = from.t;

		} else {

			// start from the nearest grid node
			let best = 0, bd = Infinity;
			for ( let k = 0; k < this.x.length; k += 3 ) {

				const d = ( this.x[ k ] - x ) ** 2 + ( this.y[ k ] - y ) ** 2;
				if ( d < bd ) {

					bd = d;
					best = k;

				}

			}

			s = this.s[ Math.floor( best / this.nt ) ];
			t = ( best % this.nt ) * this.dth;

		}

		const scratch = this._locateScratch || ( this._locateScratch = { x: 0, y: 0, xs: 0, ys: 0 } );
		for ( let it = 0; it < 20; it ++ ) {

			const p = this._series ? this._mapInto( Math.max( s, - 0.05 ), t, scratch ) : this._mapPoint( s, t );
			const ex = p.x - x, ey = p.y - y;
			const h2 = p.xs * p.xs + p.ys * p.ys;
			// inverse of [[x_s, x_θ], [y_s, y_θ]] = [[x_s, −y_s], [y_s, x_s]] is its transpose over h²
			s -= ( p.xs * ex + p.ys * ey ) / h2;
			t -= ( - p.ys * ex + p.xs * ey ) / h2;
			if ( ex * ex + ey * ey < 1e-16 ) break;

		}

		if ( ! ( s >= 0 && s <= this.smax ) ) return null;
		out.s = s;
		out.t = ( ( t % ( 2 * Math.PI ) ) + 2 * Math.PI ) % ( 2 * Math.PI );
		return out;

	}

	/** Adds the grid-space velocity at node (j, i), weighted by `w`, to `out`. */
	_nodeVelocity( j, i, w, out ) {

		const ns = this.ns, nt = this.nt, psi = this.psi, ii = ( ( i % nt ) + nt ) % nt, k = j * nt + ii;
		const jp = Math.min( j + 1, ns - 1 ), jm = Math.max( j - 1, 0 );
		const ps = ( psi[ jp * nt + ii ] - psi[ jm * nt + ii ] ) / ( this.s[ jp ] - this.s[ jm ] );
		const pt = ( psi[ j * nt + ( ii + 1 ) % nt ] - psi[ j * nt + ( ii - 1 + nt ) % nt ] ) / ( 2 * this.dth );
		out[ 0 ] += w * pt / this.h2[ k ];
		out[ 1 ] -= w * ps / this.h2[ k ];

	}

	/**
	 * Velocity in grid coordinates at a point given in them, interpolated between the nodes.
	 *
	 * @param {number} s - Outward coordinate.
	 * @param {number} t - Angle round the wing, radians.
	 * @param {Array<number>} [out] - Receives the result; give one to create nothing per call.
	 * @return {Array<number>} [ ds/dt, dθ/dt ].
	 */
	gridVelocity( s, t, out = [ 0, 0 ] ) {

		const fj = Math.min( Math.max( this._line( s ), 0 ), this.ns - 1.0001 ), fi = t / this.dth;
		const j = Math.floor( fj ), i = Math.floor( fi ), a = fj - j, b = fi - i;
		out[ 0 ] = out[ 1 ] = 0;
		this._nodeVelocity( j, i, ( 1 - a ) * ( 1 - b ), out );
		this._nodeVelocity( j + 1, i, a * ( 1 - b ), out );
		this._nodeVelocity( j, i + 1, ( 1 - a ) * b, out );
		this._nodeVelocity( j + 1, i + 1, a * b, out );
		return out;

	}

	/**
	 * Physical position of a point given in grid coordinates.
	 *
	 * @param {number} s
	 * @param {number} t
	 * @param {{x: number, y: number}} [out] - Receives the result.
	 * @return {{x: number, y: number}}
	 */
	position( s, t, out = { x: 0, y: 0 } ) {

		const p = this._mapPoint( s, t );
		out.x = p.x;
		out.y = p.y;
		return out;

	}

	/**
	 * Position, velocity and velocity in grid coordinates at once, interpolated between the nodes,
	 * which is all that carrying a marker along takes. `computeVelocity()` must have run since the last step.
	 *
	 * @param {number} s - Outward coordinate.
	 * @param {number} t - Angle round the wing, radians.
	 * @param {Object} [out] - Receives the result; give one to create nothing per call.
	 * @return {{x: number, y: number, u: number, v: number, ds: number, dt: number}}
	 */
	sample( s, t, out = { x: 0, y: 0, u: 0, v: 0, ds: 0, dt: 0 } ) {

		const { ns, nt } = this;
		const fj = Math.min( Math.max( this._line( s ), 0 ), ns - 1.0001 ), fi = ( ( t / this.dth ) % nt + nt ) % nt;
		const j = Math.floor( fj ), i = Math.floor( fi ), a = fj - j, b = fi - i, i1 = ( i + 1 ) % nt;
		const k00 = j * nt + i % nt, k01 = j * nt + i1, k10 = k00 + nt, k11 = k01 + nt;
		const w00 = ( 1 - a ) * ( 1 - b ), w01 = ( 1 - a ) * b, w10 = a * ( 1 - b ), w11 = a * b;
		out.x = this.x[ k00 ] * w00 + this.x[ k01 ] * w01 + this.x[ k10 ] * w10 + this.x[ k11 ] * w11;
		out.y = this.y[ k00 ] * w00 + this.y[ k01 ] * w01 + this.y[ k10 ] * w10 + this.y[ k11 ] * w11;
		out.u = this.u[ k00 ] * w00 + this.u[ k01 ] * w01 + this.u[ k10 ] * w10 + this.u[ k11 ] * w11;
		out.v = this.v[ k00 ] * w00 + this.v[ k01 ] * w01 + this.v[ k10 ] * w10 + this.v[ k11 ] * w11;
		const xs = this.xs[ k00 ] * w00 + this.xs[ k01 ] * w01 + this.xs[ k10 ] * w10 + this.xs[ k11 ] * w11;
		const ys = this.ys[ k00 ] * w00 + this.ys[ k01 ] * w01 + this.ys[ k10 ] * w10 + this.ys[ k11 ] * w11, h2 = xs * xs + ys * ys;
		out.ds = ( xs * out.u + ys * out.v ) / h2;
		out.dt = ( - ys * out.u + xs * out.v ) / h2;
		return out;

	}

	// --- section outlines -------------------------------------------------------------------------

	/**
	 * The outline of a NACA four-digit section, with the trailing edge closed by a small round cap.
	 *
	 * @param {Object} [o]
	 * @param {number} [o.thickness=0.15] - Greatest thickness as a fraction of the chord.
	 * @param {number} [o.camber=0] - Greatest height of the mean line as a fraction of the chord.
	 * @param {number} [o.camberPosition=0.4] - Where along the chord the mean line is highest.
	 * @param {number} [o.thickest=0.3] - Where along the chord the section is thickest; 0.3 is the classic
	 *     section, larger values move the thickest point back as in the modified four-digit series.
	 * @param {number} [o.upper=1] - Scales the thickness laid above the mean line.
	 * @param {number} [o.lower=1] - Scales the thickness laid below it.
	 * @param {number} [o.tailRadius=0.002] - Radius of the cap that closes the trailing edge.
	 * @param {number} [o.points=140] - Points along each side.
	 * @return {{points: Float64Array, nose: Array<number>, tail: Array<number>, tailAngle: number}}
	 */
	static naca( { thickness = 0.15, camber = 0, camberPosition = 0.4, thickest = 0.3, upper = 1, lower = 1, tailRadius = 0.002, points = 140 } = {} ) {

		const t = thickness, mc = camber, pc = camberPosition, m = thickest;
		let half, slopeEnd;
		if ( Math.abs( m - 0.3 ) < 1e-6 ) {

			half = ( x ) => 5 * t * ( 0.2969 * Math.sqrt( x ) - 0.1260 * x - 0.3516 * x * x + 0.2843 * x * x * x - 0.1015 * x * x * x * x );
			slopeEnd = - 1.16925 * t;

		} else {

			// modified series, for a section 0.2 thick: a square-root nose joined to a cubic tail where the section is thickest
			const d1t = [ 0.2, 0.2, 0.234, 0.315, 0.465, 0.7, 0.7 ], f = Math.min( Math.max( m * 10 - 1, 1 ), 5 ), fi = Math.floor( f );
			const d1 = d1t[ fi ] + ( d1t[ fi + 1 ] - d1t[ fi ] ) * ( f - fi ), r = 1 - m;
			const d0 = 0.002, d2 = ( 0.294 - 2 * r * d1 ) / ( r * r ), d3 = ( - 0.196 + r * d1 ) / ( r * r * r );
			const a0 = 0.296904, rho = 0.2 * r * r / ( 0.588 - 2 * d1 * r );
			const a1 = 0.3 / m - 15 / 8 * a0 / Math.sqrt( m ) - m / ( 10 * rho );
			const a2 = - 0.3 / ( m * m ) + 5 / 4 * a0 / Math.pow( m, 1.5 ) + 1 / ( 5 * rho );
			const a3 = 0.1 / ( m * m * m ) - 0.375 * a0 / Math.pow( m, 2.5 ) - 1 / ( 10 * rho * m );
			half = ( x ) => t / 0.2 * ( x < m ? a0 * Math.sqrt( x ) + a1 * x + a2 * x * x + a3 * x * x * x : d0 + d1 * ( 1 - x ) + d2 * ( 1 - x ) ** 2 + d3 * ( 1 - x ) ** 3 );
			slopeEnd = - d1 * t / 0.2;

		}

		const end = half( 1 ), mean = ( upper + lower ) / 2;
		const thick = ( x ) => half( x ) + ( tailRadius / mean - end ) * x; // a straight taper that brings the open end to the cap's radius
		const line = ( x ) => mc === 0 ? 0 : ( x < pc ? mc / ( pc * pc ) * ( 2 * pc * x - x * x ) : mc / ( ( 1 - pc ) ** 2 ) * ( 1 - 2 * pc + 2 * pc * x - x * x ) );
		const slope = ( x ) => mc === 0 ? 0 : ( x < pc ? 2 * mc / ( pc * pc ) * ( pc - x ) : 2 * mc / ( ( 1 - pc ) ** 2 ) * ( pc - x ) );
		const cap = 12, out = new Float64Array( ( 2 * points + cap - 1 ) * 2 );
		let o = 0;
		// over the top from the tail to the nose, back underneath, then round the cap
		for ( let side = 1; side >= - 1; side -= 2 ) for ( let i = 0; i < points; i ++ ) {

			const u = i / points, x = side > 0 ? 0.5 * ( 1 + Math.cos( Math.PI * u ) ) : 0.5 * ( 1 - Math.cos( Math.PI * u ) );
			const a = Math.atan( slope( x ) ), y = thick( x ) * ( side > 0 ? upper : lower );
			out[ o ++ ] = x - side * y * Math.sin( a );
			out[ o ++ ] = line( x ) + side * y * Math.cos( a );

		}

		const a1 = Math.atan( slope( 1 ) );
		out[ o ++ ] = 1 + lower * tailRadius / mean * Math.sin( a1 );
		out[ o ++ ] = - lower * tailRadius / mean * Math.cos( a1 );
		for ( let i = 1; i < cap - 1; i ++ ) {

			const b = a1 - Math.PI / 2 + Math.PI * i / ( cap - 1 ), r = tailRadius / mean * ( lower + ( upper - lower ) * i / ( cap - 1 ) );
			out[ o ++ ] = 1 + r * Math.cos( b );
			out[ o ++ ] = r * Math.sin( b );

		}

		const noseRadius = 1.1019 * t * t * mean * mean, a0n = Math.atan( slope( 0 ) );
		const wedge = 2 * Math.atan( Math.max( 0, - slopeEnd - ( tailRadius / mean - end ) ) * mean );
		return {
			points: out,
			nose: [ 0.5 * noseRadius * Math.cos( a0n ), 0.5 * noseRadius * Math.sin( a0n ) ],
			tail: [ 1 - 0.3 * tailRadius * Math.cos( a1 ), - 0.3 * tailRadius * Math.sin( a1 ) ],
			tailAngle: wedge
		};

	}

	/**
	 * The outline of a flat plate with round ends, one chord long.
	 *
	 * @param {Object} [o]
	 * @param {number} [o.thickness=0.05] - Thickness as a fraction of the chord.
	 * @param {number} [o.points=120] - Points along each side.
	 * @return {{points: Float64Array, nose: Array<number>, tail: Array<number>, tailAngle: number}}
	 */
	static plate( { thickness = 0.05, points = 120 } = {} ) {

		const r = thickness / 2, cap = 24, out = new Float64Array( ( 2 * points + 2 * cap ) * 2 );
		let o = 0;
		for ( let i = 0; i < points; i ++ ) {

			out[ o ++ ] = 1 - r - ( 1 - 2 * r ) * 0.5 * ( 1 - Math.cos( Math.PI * i / points ) );
			out[ o ++ ] = r;

		}

		for ( let i = 0; i < cap; i ++ ) {

			const a = Math.PI / 2 + Math.PI * i / cap;
			out[ o ++ ] = r + r * Math.cos( a );
			out[ o ++ ] = r * Math.sin( a );

		}

		for ( let i = 0; i < points; i ++ ) {

			out[ o ++ ] = r + ( 1 - 2 * r ) * 0.5 * ( 1 - Math.cos( Math.PI * i / points ) );
			out[ o ++ ] = - r;

		}

		for ( let i = 0; i < cap; i ++ ) {

			const a = - Math.PI / 2 + Math.PI * i / cap;
			out[ o ++ ] = 1 - r + r * Math.cos( a );
			out[ o ++ ] = r * Math.sin( a );

		}

		return { points: out, nose: [ 0.55 * r, 0 ], tail: [ 1 - 0.55 * r, 0 ], tailAngle: 0 };

	}

	/**
	 * The outline of an ellipse one chord long: a blunt body when thick, a thin blade when not.
	 *
	 * @param {Object} [o]
	 * @param {number} [o.thickness=0.5] - Thickness as a fraction of the chord.
	 * @param {number} [o.points=240] - Points round the outline.
	 * @return {{points: Float64Array, nose: Array<number>, tail: Array<number>, tailAngle: number}}
	 */
	static ellipse( { thickness = 0.5, points = 240 } = {} ) {

		const a = 0.5, b = thickness / 2, out = new Float64Array( points * 2 );
		for ( let i = 0; i < points; i ++ ) {

			out[ 2 * i ] = 0.5 + a * Math.cos( 2 * Math.PI * i / points );
			out[ 2 * i + 1 ] = b * Math.sin( 2 * Math.PI * i / points );

		}

		// the foci are the singular points that turn an ellipse into an exact circle
		const c = Math.sqrt( Math.max( a * a - b * b, 1e-6 ) );
		return { points: out, nose: [ 0.5 - c, 0 ], tail: [ 0.5 + c, 0 ], tailAngle: 0 };

	}

}

/** In-place radix-2 Fourier transform of any power-of-two length (the inverse divides by the length). */
function fft( re, im, inverse ) {

	const N = re.length;
	for ( let i = 1, j = 0; i < N; i ++ ) {

		let bit = N >> 1;
		for ( ; j & bit; bit >>= 1 ) j ^= bit;
		j ^= bit;
		if ( i < j ) {

			let t = re[ i ]; re[ i ] = re[ j ]; re[ j ] = t;
			t = im[ i ]; im[ i ] = im[ j ]; im[ j ] = t;

		}

	}

	for ( let size = 2; size <= N; size <<= 1 ) {

		const half = size >> 1, ang = ( inverse ? 2 : - 2 ) * Math.PI / size;
		for ( let k = 0; k < half; k ++ ) {

			const c = Math.cos( ang * k ), s = Math.sin( ang * k );
			for ( let a = k; a < N; a += size ) {

				const b = a + half;
				const tr = re[ b ] * c - im[ b ] * s, ti = re[ b ] * s + im[ b ] * c;
				re[ b ] = re[ a ] - tr;
				im[ b ] = im[ a ] - ti;
				re[ a ] += tr;
				im[ a ] += ti;

			}

		}

	}

	if ( inverse ) for ( let i = 0; i < N; i ++ ) {

		re[ i ] /= N;
		im[ i ] /= N;

	}

}
