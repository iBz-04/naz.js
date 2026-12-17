/**
 * Electric and magnetic fields for figures: the potential and field of charges in a plane, the
 * magnetic field of wires, loops, coils and permanent magnets in space, the force and torque
 * that a field puts on a wire carrying a current, and field lines traced through any of them.
 * Units are SI throughout: metres, coulombs, amperes, volts, newtons and teslas. Nothing here
 * creates objects once it is built, so a figure can sample a field on every frame.
 *
 * @module explain/sim/fields
 */

/** The magnetic constant, H/m. */
export const MU0 = 1.25663706212e-6;
/** The electric constant, F/m. */
export const EPSILON0 = 8.8541878128e-12;

const COULOMB = 1 / ( 4 * Math.PI * EPSILON0 );
const SEGMENT = 0, LOOP = 1, SOLENOID = 2, BLOCK = 3;
const STRIDE = 16;

/**
 * Charges in a plane: point charges, whose field falls as 1 / r², and long straight line charges
 * that cross the plane at right angles, whose field falls as 1 / r. The potential of a line
 * charge is counted from zero at one metre from it.
 */
export class Charges {

	/**
	 * @param {number} [max=64] - The most charges.
	 */
	constructor( max = 64 ) {

		this.x = new Float64Array( max );
		this.y = new Float64Array( max );
		/** Charge, C, or charge per metre of a line, C/m. */
		this.q = new Float64Array( max );
		/** 1 for a line charge. */
		this.line = new Uint8Array( max );
		this.count = 0;

	}

	/**
	 * @param {number} x
	 * @param {number} y
	 * @param {number} q - C, or C/m for a line.
	 * @param {boolean} [line=false]
	 * @return {number} The charge's index.
	 */
	add( x, y, q, line = false ) {

		const i = this.count ++;
		this.x[ i ] = x;
		this.y[ i ] = y;
		this.q[ i ] = q;
		this.line[ i ] = line ? 1 : 0;
		return i;

	}

	/** Removes every charge. */
	clear() {

		this.count = 0;

	}

	/**
	 * The electric field at a point of the plane.
	 *
	 * @param {number} x
	 * @param {number} y
	 * @param {ArrayLike<number>} out - Receives Ex and Ey, V/m, and a zero for the third component.
	 * @return {number} The potential there, V.
	 */
	field( x, y, out ) {

		let ex = 0, ey = 0, phi = 0;
		for ( let i = 0; i < this.count; i ++ ) {

			const dx = x - this.x[ i ], dy = y - this.y[ i ], r2 = dx * dx + dy * dy;
			if ( r2 < 1e-30 ) continue;
			if ( this.line[ i ] === 1 ) {

				const s = this.q[ i ] / ( 2 * Math.PI * EPSILON0 );
				ex += s * dx / r2;
				ey += s * dy / r2;
				phi -= s * 0.5 * Math.log( r2 );

			} else {

				const r = Math.sqrt( r2 ), s = COULOMB * this.q[ i ] / r;
				ex += s * dx / r2;
				ey += s * dy / r2;
				phi += s;

			}

		}

		out[ 0 ] = ex;
		out[ 1 ] = ey;
		out[ 2 ] = 0;
		return phi;

	}

	/**
	 * The potential at a point of the plane.
	 *
	 * @param {number} x
	 * @param {number} y
	 * @return {number} V.
	 */
	potential( x, y ) {

		return this.field( x, y, _s );

	}

	/**
	 * The field as a tracer reads it; `z` is ignored.
	 *
	 * @param {number} x
	 * @param {number} y
	 * @param {number} z
	 * @param {ArrayLike<number>} out - Receives the field.
	 * @return {ArrayLike<number>} out
	 */
	vector( x, y, z, out ) {

		this.field( x, y, out );
		return out;

	}

	/**
	 * The first charge within a distance of a point.
	 *
	 * @param {number} x
	 * @param {number} y
	 * @param {number} z - Ignored.
	 * @param {number} r
	 * @return {number} Its index, or -1.
	 */
	near( x, y, z, r ) {

		for ( let i = 0; i < this.count; i ++ ) if ( ( x - this.x[ i ] ) ** 2 + ( y - this.y[ i ] ) ** 2 < r * r ) return i;
		return - 1;

	}

	/**
	 * Samples the potential, and the field if arrays are given for it, on a grid of points from
	 * ( x0, y0 ) to ( x1, y1 ) stored row by row.
	 *
	 * @param {number} x0
	 * @param {number} y0
	 * @param {number} x1
	 * @param {number} y1
	 * @param {number} columns
	 * @param {number} rows
	 * @param {ArrayLike<number>} potential - columns × rows values, V.
	 * @param {ArrayLike<number>} [ex] - V/m.
	 * @param {ArrayLike<number>} [ey]
	 */
	grid( x0, y0, x1, y1, columns, rows, potential, ex, ey ) {

		for ( let j = 0; j < rows; j ++ ) {

			const y = rows > 1 ? y0 + ( y1 - y0 ) * j / ( rows - 1 ) : y0;
			for ( let i = 0; i < columns; i ++ ) {

				const x = columns > 1 ? x0 + ( x1 - x0 ) * i / ( columns - 1 ) : x0, k = j * columns + i;
				potential[ k ] = this.field( x, y, _s );
				if ( ex ) ex[ k ] = _s[ 0 ];
				if ( ey ) ey[ k ] = _s[ 1 ];

			}

		}

	}

}

/**
 * Steady currents in space and the magnetic field they make, by the Biot–Savart law: straight
 * wires, circular loops and coils solved exactly, and permanent magnets as the current that
 * flows round the sides of a uniformly magnetised block. A uniform field can be added to them
 * all. Change `current[ i ]` at any time; geometry is set when an item is added.
 */
export class Currents {

	/**
	 * @param {number} [max=64] - The most items.
	 */
	constructor( max = 64 ) {

		/** Current of every item, A; for a magnet, its magnetisation, A/m. */
		this.current = new Float64Array( max );
		/** A field added everywhere, T. */
		this.uniform = new Float64Array( 3 );
		this.count = 0;
		this._kind = new Uint8Array( max );
		this._g = new Float64Array( max * STRIDE );

	}

	/**
	 * A straight wire from a to b.
	 *
	 * @param {ArrayLike<number>} a
	 * @param {ArrayLike<number>} b
	 * @param {number} current - A, from a to b.
	 * @return {number} The item's index.
	 */
	segment( a, b, current ) {

		const i = this._add( SEGMENT, current ), g = this._g, o = i * STRIDE;
		for ( let k = 0; k < 3; k ++ ) {

			g[ o + k ] = a[ k ];
			g[ o + 3 + k ] = b[ k ];

		}

		return i;

	}

	/**
	 * A circular loop, with its current anticlockwise seen from the side its normal points to, so
	 * that its field at the centre points along the normal.
	 *
	 * @param {ArrayLike<number>} center
	 * @param {ArrayLike<number>} normal
	 * @param {number} radius - m.
	 * @param {number} current - A.
	 * @return {number} The item's index.
	 */
	loop( center, normal, radius, current ) {

		const i = this._add( LOOP, current );
		this._frame( i, center, normal );
		this._g[ i * STRIDE + 6 ] = radius;
		return i;

	}

	/**
	 * A coil wound evenly as a cylinder, with its field inside pointing along its axis.
	 *
	 * @param {ArrayLike<number>} center
	 * @param {ArrayLike<number>} axis
	 * @param {number} radius - m.
	 * @param {number} length - m.
	 * @param {number} turns
	 * @param {number} current - A in each turn.
	 * @return {number} The item's index.
	 */
	solenoid( center, axis, radius, length, turns, current ) {

		const i = this._add( SOLENOID, current ), g = this._g, o = i * STRIDE;
		this._frame( i, center, axis );
		g[ o + 6 ] = radius;
		g[ o + 7 ] = length / 2;
		g[ o + 8 ] = turns / length;
		return i;

	}

	/**
	 * A permanent magnet: a block magnetised evenly along `axis`. Its field is that of the current
	 * M per metre of height that flows round its four sides, taken as `layers` rectangular loops,
	 * which is exact outside the block at distances greater than the spacing of the layers.
	 *
	 * @param {ArrayLike<number>} center
	 * @param {ArrayLike<number>} axis - The direction of magnetisation, from its south pole to its north.
	 * @param {ArrayLike<number>} across - The direction of its width, at right angles to the axis.
	 * @param {ArrayLike<number>} size - Width, depth and height (along the axis), m.
	 * @param {number} remanence - Br, T; the magnetisation is Br / μ0.
	 * @param {number} [layers=32]
	 * @return {number} The item's index.
	 */
	magnet( center, axis, across, size, remanence, layers = 32 ) {

		const i = this._add( BLOCK, remanence / MU0 ), g = this._g, o = i * STRIDE;
		this._frame( i, center, axis );
		// the width direction, made square to the axis, and the depth direction that completes the frame
		const ux = g[ o + 3 ], uy = g[ o + 4 ], uz = g[ o + 5 ], d = across[ 0 ] * ux + across[ 1 ] * uy + across[ 2 ] * uz;
		let vx = across[ 0 ] - d * ux, vy = across[ 1 ] - d * uy, vz = across[ 2 ] - d * uz;
		const l = Math.hypot( vx, vy, vz );
		vx /= l;
		vy /= l;
		vz /= l;
		g[ o + 6 ] = vx;
		g[ o + 7 ] = vy;
		g[ o + 8 ] = vz;
		g[ o + 9 ] = uy * vz - uz * vy;
		g[ o + 10 ] = uz * vx - ux * vz;
		g[ o + 11 ] = ux * vy - uy * vx;
		g[ o + 12 ] = size[ 0 ] / 2;
		g[ o + 13 ] = size[ 1 ] / 2;
		g[ o + 14 ] = size[ 2 ] / 2;
		g[ o + 15 ] = layers;
		return i;

	}

	/** Removes every item and the uniform field. */
	clear() {

		this.count = 0;
		this.uniform.fill( 0 );

	}

	/**
	 * The magnetic field at a point.
	 *
	 * @param {number} x
	 * @param {number} y
	 * @param {number} z
	 * @param {ArrayLike<number>} out - Receives Bx, By and Bz, T.
	 * @return {ArrayLike<number>} out
	 */
	field( x, y, z, out ) {

		const B = _b, g = this._g;
		B[ 0 ] = this.uniform[ 0 ];
		B[ 1 ] = this.uniform[ 1 ];
		B[ 2 ] = this.uniform[ 2 ];
		for ( let i = 0; i < this.count; i ++ ) {

			const o = i * STRIDE, I = this.current[ i ];
			if ( I === 0 ) continue;
			switch ( this._kind[ i ] ) {

				case SEGMENT: segmentField( g[ o ], g[ o + 1 ], g[ o + 2 ], g[ o + 3 ], g[ o + 4 ], g[ o + 5 ], I, x, y, z, B ); break;
				case LOOP: loopField( g, o, I, x, y, z, B ); break;
				case SOLENOID: solenoidField( g, o, I, x, y, z, B ); break;
				case BLOCK: blockField( g, o, I, x, y, z, B ); break;

			}

		}

		out[ 0 ] = B[ 0 ];
		out[ 1 ] = B[ 1 ];
		out[ 2 ] = B[ 2 ];
		return out;

	}

	/**
	 * The field as a tracer reads it.
	 *
	 * @param {number} x
	 * @param {number} y
	 * @param {number} z
	 * @param {ArrayLike<number>} out
	 * @return {ArrayLike<number>} out
	 */
	vector( x, y, z, out ) {

		return this.field( x, y, z, out );

	}

	/**
	 * The first item whose current flows within a distance of a point: near a wire, a loop, the
	 * winding of a coil or the sides of a magnet.
	 *
	 * @param {number} x
	 * @param {number} y
	 * @param {number} z
	 * @param {number} r
	 * @return {number} Its index, or -1.
	 */
	near( x, y, z, r ) {

		const g = this._g;
		for ( let i = 0; i < this.count; i ++ ) {

			const o = i * STRIDE;
			let d = Infinity;
			if ( this._kind[ i ] === SEGMENT ) {

				const ax = g[ o ], ay = g[ o + 1 ], az = g[ o + 2 ], dx = g[ o + 3 ] - ax, dy = g[ o + 4 ] - ay, dz = g[ o + 5 ] - az;
				const t = Math.min( 1, Math.max( 0, ( ( x - ax ) * dx + ( y - ay ) * dy + ( z - az ) * dz ) / ( dx * dx + dy * dy + dz * dz ) ) );
				d = Math.hypot( x - ax - t * dx, y - ay - t * dy, z - az - t * dz );

			} else {

				local( g, o, x, y, z );
				const along = _l[ 0 ], rho = _l[ 1 ];
				if ( this._kind[ i ] === LOOP ) d = Math.hypot( rho - g[ o + 6 ], along );
				else if ( this._kind[ i ] === SOLENOID ) d = Math.hypot( rho - g[ o + 6 ], Math.max( 0, Math.abs( along ) - g[ o + 7 ] ) );
				else {

					const px = x - g[ o ], py = y - g[ o + 1 ], pz = z - g[ o + 2 ];
					const v = Math.abs( px * g[ o + 6 ] + py * g[ o + 7 ] + pz * g[ o + 8 ] ), w = Math.abs( px * g[ o + 9 ] + py * g[ o + 10 ] + pz * g[ o + 11 ] );
					const hw = g[ o + 12 ], hd = g[ o + 13 ];
					const side = v <= hw && w <= hd ? Math.min( hw - v, hd - w ) : Math.hypot( Math.max( 0, v - hw ), Math.max( 0, w - hd ) );
					d = Math.hypot( side, Math.max( 0, Math.abs( along ) - g[ o + 14 ] ) );

				}

			}

			if ( d < r ) return i;

		}

		return - 1;

	}

	/**
	 * The force the field puts on a straight wire, F = I ∫ dl × B, summed over short pieces of it.
	 * Leave the wire itself out of this set of currents.
	 *
	 * @param {ArrayLike<number>} a
	 * @param {ArrayLike<number>} b
	 * @param {number} current - A, from a to b.
	 * @param {ArrayLike<number>} out - Receives the force, N.
	 * @param {number} [pieces=8]
	 * @return {ArrayLike<number>} out
	 */
	force( a, b, current, out, pieces = 8 ) {

		this._wire( a[ 0 ], a[ 1 ], a[ 2 ], b[ 0 ], b[ 1 ], b[ 2 ], current, pieces, 0, 0, 0, _f, null );
		out[ 0 ] = _f[ 0 ];
		out[ 1 ] = _f[ 1 ];
		out[ 2 ] = _f[ 2 ];
		return out;

	}

	/**
	 * The torque the field puts on a closed loop of straight wires about a point, and the net force
	 * on it. Leave the loop itself out of this set of currents.
	 *
	 * @param {ArrayLike<number>} points - Its corners as x, y, z in turn; the last joins the first.
	 * @param {number} current - A, in the order of the corners.
	 * @param {ArrayLike<number>} about - The point the torque is taken about.
	 * @param {ArrayLike<number>} out - Receives the torque, N m.
	 * @param {number} [pieces=8] - Pieces each side is cut into.
	 * @param {ArrayLike<number>} [force] - Receives the net force, N.
	 * @return {ArrayLike<number>} out
	 */
	torque( points, current, about, out, pieces = 8, force ) {

		const n = Math.floor( points.length / 3 );
		let fx = 0, fy = 0, fz = 0;
		_t[ 0 ] = _t[ 1 ] = _t[ 2 ] = 0;
		for ( let k = 0; k < n; k ++ ) {

			const a = k * 3, b = ( ( k + 1 ) % n ) * 3;
			this._wire( points[ a ], points[ a + 1 ], points[ a + 2 ], points[ b ], points[ b + 1 ], points[ b + 2 ], current, pieces, about[ 0 ], about[ 1 ], about[ 2 ], _f, _t );
			fx += _f[ 0 ];
			fy += _f[ 1 ];
			fz += _f[ 2 ];

		}

		out[ 0 ] = _t[ 0 ];
		out[ 1 ] = _t[ 1 ];
		out[ 2 ] = _t[ 2 ];
		if ( force ) {

			force[ 0 ] = fx;
			force[ 1 ] = fy;
			force[ 2 ] = fz;

		}

		return out;

	}

	_wire( ax, ay, az, bx, by, bz, I, pieces, ox, oy, oz, f, torque ) {

		const dx = ( bx - ax ) / pieces, dy = ( by - ay ) / pieces, dz = ( bz - az ) / pieces;
		f[ 0 ] = f[ 1 ] = f[ 2 ] = 0;
		for ( let k = 0; k < pieces; k ++ ) {

			const s = k + 0.5, x = ax + dx * s, y = ay + dy * s, z = az + dz * s;
			this.field( x, y, z, _s );
			const Fx = I * ( dy * _s[ 2 ] - dz * _s[ 1 ] ), Fy = I * ( dz * _s[ 0 ] - dx * _s[ 2 ] ), Fz = I * ( dx * _s[ 1 ] - dy * _s[ 0 ] );
			f[ 0 ] += Fx;
			f[ 1 ] += Fy;
			f[ 2 ] += Fz;
			if ( torque !== null ) {

				const rx = x - ox, ry = y - oy, rz = z - oz;
				torque[ 0 ] += ry * Fz - rz * Fy;
				torque[ 1 ] += rz * Fx - rx * Fz;
				torque[ 2 ] += rx * Fy - ry * Fx;

			}

		}

	}

	_add( kind, current ) {

		if ( this.count >= this.current.length ) throw new Error( 'Currents: too many items' );
		const i = this.count ++;
		this._kind[ i ] = kind;
		this.current[ i ] = current;
		this._g.fill( 0, i * STRIDE, i * STRIDE + STRIDE );
		return i;

	}

	/** Stores a centre and a unit axis. */
	_frame( i, center, axis ) {

		const g = this._g, o = i * STRIDE, l = Math.hypot( axis[ 0 ], axis[ 1 ], axis[ 2 ] );
		for ( let k = 0; k < 3; k ++ ) {

			g[ o + k ] = center[ k ];
			g[ o + 3 + k ] = axis[ k ] / l;

		}

	}

}

const _b = new Float64Array( 3 );
const _s = new Float64Array( 3 );
const _f = new Float64Array( 3 );
const _t = new Float64Array( 3 );
const _l = new Float64Array( 5 ); // along the axis, out from it, and the unit vector out from it
const _k = new Float64Array( 2 );

/** A point in the frame of an item with a centre and an axis, into `_l`. */
function local( g, o, x, y, z ) {

	const px = x - g[ o ], py = y - g[ o + 1 ], pz = z - g[ o + 2 ], nx = g[ o + 3 ], ny = g[ o + 4 ], nz = g[ o + 5 ];
	const along = px * nx + py * ny + pz * nz, rx = px - along * nx, ry = py - along * ny, rz = pz - along * nz, rho = Math.hypot( rx, ry, rz );
	_l[ 0 ] = along;
	_l[ 1 ] = rho;
	if ( rho > 0 ) {

		_l[ 2 ] = rx / rho;
		_l[ 3 ] = ry / rho;
		_l[ 4 ] = rz / rho;

	} else {

		_l[ 2 ] = _l[ 3 ] = _l[ 4 ] = 0;

	}

}

/** Adds the exact field of a straight wire from a to b to `B`. */
function segmentField( ax, ay, az, bx, by, bz, I, x, y, z, B ) {

	const r1x = x - ax, r1y = y - ay, r1z = z - az, r2x = x - bx, r2y = y - by, r2z = z - bz;
	const l1 = Math.hypot( r1x, r1y, r1z ), l2 = Math.hypot( r2x, r2y, r2z ), dot = r1x * r2x + r1y * r2y + r1z * r2z;
	const den = l1 * l2 * ( l1 * l2 + dot );
	if ( ! ( den > 1e-30 * l1 * l2 * l1 * l2 ) || l1 === 0 || l2 === 0 ) return;
	const s = MU0 * I / ( 4 * Math.PI ) * ( l1 + l2 ) / den;
	B[ 0 ] += s * ( r1y * r2z - r1z * r2y );
	B[ 1 ] += s * ( r1z * r2x - r1x * r2z );
	B[ 2 ] += s * ( r1x * r2y - r1y * r2x );

}

/** The complete elliptic integrals K( m ) and E( m ), m = k², by the arithmetic-geometric mean, into `_k`. */
function elliptic( m ) {

	let a = 1, b = Math.sqrt( 1 - m ), sum = 0.5 * m, w = 0.5;
	for ( let i = 0; i < 40; i ++ ) {

		const c = ( a - b ) / 2, an = ( a + b ) / 2;
		b = Math.sqrt( a * b );
		a = an;
		w *= 2;
		sum += w * c * c;
		if ( Math.abs( c ) < 1e-16 ) break;

	}

	_k[ 0 ] = Math.PI / ( 2 * a );
	_k[ 1 ] = _k[ 0 ] * ( 1 - sum );

}

/** Adds the exact field of a circular loop to `B`. */
function loopField( g, o, I, x, y, z, B ) {

	local( g, o, x, y, z );
	const a = g[ o + 6 ], zz = _l[ 0 ], rho = _l[ 1 ], z2 = zz * zz;
	const near = ( a - rho ) * ( a - rho ) + z2, far = ( a + rho ) * ( a + rho ) + z2;
	if ( near < 1e-24 * a * a ) return; // on the wire
	elliptic( 4 * a * rho / far );
	const K = _k[ 0 ], E = _k[ 1 ], s = MU0 * I / ( 2 * Math.PI * Math.sqrt( far ) );
	const bz = s * ( K + ( a * a - rho * rho - z2 ) / near * E );
	const br = rho > 1e-9 * a ? s * zz / rho * ( - K + ( a * a + rho * rho + z2 ) / near * E ) : 0;
	B[ 0 ] += bz * g[ o + 3 ] + br * _l[ 2 ];
	B[ 1 ] += bz * g[ o + 4 ] + br * _l[ 3 ];
	B[ 2 ] += bz * g[ o + 5 ] + br * _l[ 4 ];

}

/** The general complete elliptic integral of parameters kc, p, c and s, by a mean iteration. */
function cel( kc, p, c, s ) {

	if ( kc === 0 ) return NaN;
	let k = Math.abs( kc ), pp = p, cc = c, ss = s, em = 1, f, g, q;
	if ( p > 0 ) {

		pp = Math.sqrt( p );
		ss = s / pp;

	} else {

		f = kc * kc;
		q = 1 - f;
		g = 1 - pp;
		f = f - pp;
		q = q * ( ss - c * pp );
		pp = Math.sqrt( f / g );
		cc = ( c - ss ) / g;
		ss = - q / ( g * g * pp ) + cc * pp;

	}

	f = cc;
	cc = cc + ss / pp;
	g = k / pp;
	ss = 2 * ( ss + f * g );
	pp = g + pp;
	g = em;
	em = k + em;
	let kk = k;
	for ( let i = 0; i < 40 && Math.abs( g - k ) > g * 1e-10; i ++ ) {

		k = 2 * Math.sqrt( kk );
		kk = k * em;
		f = cc;
		cc = cc + ss / pp;
		g = kk / pp;
		ss = 2 * ( ss + f * g );
		pp = g + pp;
		g = em;
		em = k + em;

	}

	return ( Math.PI / 2 ) * ( ss + cc * em ) / ( em * ( em + pp ) );

}

/** Adds the exact field of an evenly wound cylindrical coil to `B`. */
function solenoidField( g, o, I, x, y, z, B ) {

	local( g, o, x, y, z );
	const a = g[ o + 6 ], b = g[ o + 7 ], zz = _l[ 0 ], rho = _l[ 1 ];
	const zp = zz + b, zm = zz - b, ap = ( a + rho ) * ( a + rho ), am = ( a - rho ) * ( a - rho );
	const dp = Math.sqrt( zp * zp + ap ), dm = Math.sqrt( zm * zm + ap );
	const kp = Math.sqrt( ( zp * zp + am ) / ( zp * zp + ap ) ), km = Math.sqrt( ( zm * zm + am ) / ( zm * zm + ap ) );
	if ( kp < 1e-12 || km < 1e-12 ) return; // on an end of the winding
	const gamma = ( a - rho ) / ( a + rho ), B0 = MU0 * g[ o + 8 ] * I / Math.PI;
	const br = rho > 1e-12 * a ? B0 * ( a / dp * cel( kp, 1, 1, - 1 ) - a / dm * cel( km, 1, 1, - 1 ) ) : 0;
	const bz = B0 * a / ( a + rho ) * ( zp / dp * cel( kp, gamma * gamma, 1, gamma ) - zm / dm * cel( km, gamma * gamma, 1, gamma ) );
	B[ 0 ] += bz * g[ o + 3 ] + br * _l[ 2 ];
	B[ 1 ] += bz * g[ o + 4 ] + br * _l[ 3 ];
	B[ 2 ] += bz * g[ o + 5 ] + br * _l[ 4 ];

}

/** Adds the field of a magnetised block, as rectangular loops of current round its sides, to `B`. */
function blockField( g, o, M, x, y, z, B ) {

	const cx = g[ o ], cy = g[ o + 1 ], cz = g[ o + 2 ], ux = g[ o + 3 ], uy = g[ o + 4 ], uz = g[ o + 5 ];
	const hw = g[ o + 12 ], hd = g[ o + 13 ], hh = g[ o + 14 ], n = g[ o + 15 ], I = M * 2 * hh / n;
	const vx = g[ o + 6 ] * hw, vy = g[ o + 7 ] * hw, vz = g[ o + 8 ] * hw, wx = g[ o + 9 ] * hd, wy = g[ o + 10 ] * hd, wz = g[ o + 11 ] * hd;
	for ( let l = 0; l < n; l ++ ) {

		const h = - hh + 2 * hh * ( l + 0.5 ) / n, px = cx + ux * h, py = cy + uy * h, pz = cz + uz * h;
		// round the sides anticlockwise about the axis: + v side going + w, then + w side going - v, and so on
		const x0 = px + vx - wx, y0 = py + vy - wy, z0 = pz + vz - wz, x1 = px + vx + wx, y1 = py + vy + wy, z1 = pz + vz + wz;
		const x2 = px - vx + wx, y2 = py - vy + wy, z2 = pz - vz + wz, x3 = px - vx - wx, y3 = py - vy - wy, z3 = pz - vz - wz;
		segmentField( x0, y0, z0, x1, y1, z1, I, x, y, z, B );
		segmentField( x1, y1, z1, x2, y2, z2, I, x, y, z, B );
		segmentField( x2, y2, z2, x3, y3, z3, I, x, y, z, B );
		segmentField( x3, y3, z3, x0, y0, z0, I, x, y, z, B );

	}

}

const _a = new Float64Array( 3 );
const _c = new Float64Array( 3 );
const _d = new Float64Array( 3 );
const _q = new Float64Array( 3 );
const _r = new Float64Array( 12 );

/** The unit direction of the field, times `sign`, into `out`; false where there is no field. */
function direction( source, x, y, z, sign, out ) {

	source.vector( x, y, z, out );
	const m = Math.hypot( out[ 0 ], out[ 1 ], out[ 2 ] );
	if ( ! ( m > 1e-300 ) || ! isFinite( m ) ) return false;
	out[ 0 ] *= sign / m;
	out[ 1 ] *= sign / m;
	out[ 2 ] *= sign / m;
	return true;

}

/** One classical Runge–Kutta step of length h along the field from ( x, y, z ), into `out`. */
function rk4( source, sign, h, x, y, z, out ) {

	const k = _r;
	for ( let s = 0; s < 4; s ++ ) {

		// each slope is taken at the point the one before leads to
		const f = s === 0 ? 0 : ( s === 3 ? h : h / 2 ), o = s === 0 ? 0 : ( s - 1 ) * 3;
		if ( ! direction( source, x + f * k[ o ], y + f * k[ o + 1 ], z + f * k[ o + 2 ], sign, _q ) ) return false;
		k[ s * 3 ] = _q[ 0 ];
		k[ s * 3 + 1 ] = _q[ 1 ];
		k[ s * 3 + 2 ] = _q[ 2 ];

	}

	out[ 0 ] = x + h / 6 * ( k[ 0 ] + 2 * k[ 3 ] + 2 * k[ 6 ] + k[ 9 ] );
	out[ 1 ] = y + h / 6 * ( k[ 1 ] + 2 * k[ 4 ] + 2 * k[ 7 ] + k[ 10 ] );
	out[ 2 ] = z + h / 6 * ( k[ 2 ] + 2 * k[ 5 ] + 2 * k[ 8 ] + k[ 11 ] );
	return true;

}

/**
 * Traces a field line from a point through `Charges`, `Currents` or anything else with a
 * `vector( x, y, z, out )` method, by Runge–Kutta steps along the direction of the field whose
 * length adapts to how sharply the line bends. It stops when it comes within `sink` of a charge
 * or a conductor, when it leaves `bounds`, when it comes back round to where it started, where
 * the field vanishes, or when `out` is full. Seed further from a charge than `sink`.
 *
 * @param {{vector:function(number,number,number,ArrayLike<number>):ArrayLike<number>,near?:function(number,number,number,number):number}} source
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {ArrayLike<number>} out - Receives the points as x, y, z in turn, the first being the seed.
 * @param {Object} [o]
 * @param {number} [o.direction=1] - 1 to follow the field, -1 to go against it.
 * @param {number} [o.step=0.01] - First step, m.
 * @param {number} [o.minStep] - Defaults to step / 100.
 * @param {number} [o.maxStep] - Defaults to step × 8.
 * @param {number} [o.tolerance] - Error allowed in a step, m; defaults to step / 1000.
 * @param {number} [o.sink] - Defaults to step.
 * @param {number} [o.close] - How near to its start a line must come back to be closed; defaults to step.
 * @param {ArrayLike<number>} [o.bounds] - xmin, ymin, zmin, xmax, ymax, zmax.
 * @param {number} [o.maxPoints] - Defaults to as many as `out` holds.
 * @return {number} The number of points written. `o.stopped` is set to 'sink', 'bounds', 'closed', 'null' or 'full'.
 */
export function traceFieldLine( source, x, y, z, out, o = {} ) {

	const sign = o.direction === undefined ? 1 : o.direction, step = o.step || 0.01;
	const minStep = o.minStep || step / 100, maxStep = o.maxStep || step * 8, tol = o.tolerance || step / 1000;
	const sink = o.sink === undefined ? step : o.sink, close = o.close === undefined ? step : o.close, bounds = o.bounds;
	const most = Math.min( o.maxPoints || Infinity, Math.floor( out.length / 3 ) ), near = typeof source.near === 'function';
	const x0 = x, y0 = y, z0 = z;
	let n = 0, h = step, left = false, stopped = 'full';
	out[ 0 ] = x;
	out[ 1 ] = y;
	out[ 2 ] = z;
	n = 1;
	while ( n < most ) {

		if ( ! rk4( source, sign, h, x, y, z, _a ) || ! rk4( source, sign, h / 2, x, y, z, _c ) || ! rk4( source, sign, h / 2, _c[ 0 ], _c[ 1 ], _c[ 2 ], _d ) ) {

			stopped = 'null';
			break;

		}

		const err = Math.hypot( _d[ 0 ] - _a[ 0 ], _d[ 1 ] - _a[ 1 ], _d[ 2 ] - _a[ 2 ] );
		if ( err > tol && h > minStep ) {

			h = Math.max( minStep, h * Math.max( 0.2, 0.9 * Math.pow( tol / err, 0.2 ) ) );
			continue;

		}

		const px = x, py = y, pz = z;
		// the two half steps, corrected by the difference from the whole step
		x = _d[ 0 ] + ( _d[ 0 ] - _a[ 0 ] ) / 15;
		y = _d[ 1 ] + ( _d[ 1 ] - _a[ 1 ] ) / 15;
		z = _d[ 2 ] + ( _d[ 2 ] - _a[ 2 ] ) / 15;
		out[ n * 3 ] = x;
		out[ n * 3 + 1 ] = y;
		out[ n * 3 + 2 ] = z;
		n ++;
		if ( bounds && ( x < bounds[ 0 ] || y < bounds[ 1 ] || z < bounds[ 2 ] || x > bounds[ 3 ] || y > bounds[ 4 ] || z > bounds[ 5 ] ) ) {

			stopped = 'bounds';
			break;

		}

		if ( near && sink > 0 && source.near( x, y, z, sink ) >= 0 ) {

			stopped = 'sink';
			break;

		}

		// a line has come round once it passes its start again after getting well away from it
		if ( close > 0 && left && distanceToSegment( x0, y0, z0, px, py, pz, x, y, z ) < close ) {

			if ( n < most ) {

				out[ n * 3 ] = x0;
				out[ n * 3 + 1 ] = y0;
				out[ n * 3 + 2 ] = z0;
				n ++;

			}

			stopped = 'closed';
			break;

		}

		if ( ! left && Math.hypot( x - x0, y - y0, z - z0 ) > 2 * close ) left = true;
		h = Math.min( maxStep, h * Math.min( 4, 0.9 * Math.pow( tol / Math.max( err, 1e-30 ), 0.2 ) ) );

	}

	o.stopped = stopped;
	return n;

}

/** Distance from point p to the segment from a to b. */
function distanceToSegment( px, py, pz, ax, ay, az, bx, by, bz ) {

	const dx = bx - ax, dy = by - ay, dz = bz - az, l2 = dx * dx + dy * dy + dz * dz;
	const t = l2 > 0 ? Math.min( 1, Math.max( 0, ( ( px - ax ) * dx + ( py - ay ) * dy + ( pz - az ) * dz ) / l2 ) ) : 0;
	return Math.hypot( px - ax - t * dx, py - ay - t * dy, pz - az - t * dz );

}

/**
 * Seeds evenly round a circle: round a charge (with the normal along z), or inside a loop or a coil.
 *
 * @param {ArrayLike<number>} center
 * @param {ArrayLike<number>} normal
 * @param {number} radius
 * @param {number} count
 * @param {ArrayLike<number>} out - Receives the points as x, y, z in turn.
 * @param {number} [phase=0] - Angle of the first seed, radians.
 * @return {number} count
 */
export function seedRing( center, normal, radius, count, out, phase = 0 ) {

	const l = Math.hypot( normal[ 0 ], normal[ 1 ], normal[ 2 ] ), nx = normal[ 0 ] / l, ny = normal[ 1 ] / l, nz = normal[ 2 ] / l;
	// a unit vector square to the normal, and a second square to both
	let ux = Math.abs( nx ) < 0.9 ? 1 : 0, uy = ux === 1 ? 0 : 1, uz = 0;
	const d = ux * nx + uy * ny;
	ux -= d * nx;
	uy -= d * ny;
	uz -= d * nz;
	const m = Math.hypot( ux, uy, uz );
	ux /= m;
	uy /= m;
	uz /= m;
	const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
	for ( let i = 0; i < count; i ++ ) {

		const a = phase + 2 * Math.PI * i / count, c = Math.cos( a ) * radius, s = Math.sin( a ) * radius;
		out[ i * 3 ] = center[ 0 ] + c * ux + s * vx;
		out[ i * 3 + 1 ] = center[ 1 ] + c * uy + s * vy;
		out[ i * 3 + 2 ] = center[ 2 ] + c * uz + s * vz;

	}

	return count;

}

/**
 * Seeds evenly along a line, such as across the inside of a loop, leaving its ends out.
 *
 * @param {ArrayLike<number>} a
 * @param {ArrayLike<number>} b
 * @param {number} count
 * @param {ArrayLike<number>} out - Receives the points as x, y, z in turn.
 * @return {number} count
 */
export function seedLine( a, b, count, out ) {

	for ( let i = 0; i < count; i ++ ) {

		const t = ( i + 0.5 ) / count;
		for ( let k = 0; k < 3; k ++ ) out[ i * 3 + k ] = a[ k ] + ( b[ k ] - a[ k ] ) * t;

	}

	return count;

}
