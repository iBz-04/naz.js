/**
 * Hard-sphere gas in a box, in 2D or 3D: equal-mass elastic collisions found with
 * a uniform grid rebuilt every step by counting sort (no per-cell capacity, so no
 * particle is ever silently skipped).
 *
 * Each box face is either periodic or a wall. Walls may move (pistons): particles
 * reflect in the wall's frame, and the impulse delivered to every wall is
 * accumulated, so pressure and wall momentum are measurable.
 *
 * Coordinates: the box spans [min, max] per axis.
 */
export class ParticleGas {

	/**
	 * @param {Object} options
	 * @param {number} options.count
	 * @param {number} [options.dimensions=3]
	 * @param {number} options.radius
	 * @param {Array<number>} [options.min] - Box minimum per axis (default -1).
	 * @param {Array<number>} [options.max] - Box maximum per axis (default +1).
	 * @param {Array<string>} [options.boundary] - Per axis: 'wall' or 'periodic' (default 'wall').
	 * @param {number} [options.speed=1] - Initial RMS speed.
	 * @param {function():number} [options.random=Math.random]
	 * @param {function(number, number):number} [options.ground] - Height y of a solid, uneven ground at ( x, z ), or at x in
	 *     two dimensions, which particles bounce off along its slope. Put the box's floor below its lowest point.
	 */
	constructor( { count, dimensions = 3, radius, min, max, boundary, speed = 1, random = Math.random, ground = null } ) {

		const d = dimensions;
		this.count = count;
		this.dimensions = d;
		this.radius = radius;
		this.min = Float64Array.from( min || new Array( d ).fill( - 1 ) );
		this.max = Float64Array.from( max || new Array( d ).fill( 1 ) );
		this.boundary = boundary || new Array( d ).fill( 'wall' );
		this.random = random;
		this.ground = ground;
		/** Called with the index of every particle that strikes the ground. */
		this.onGroundHit = null;

		this.position = new Float32Array( count * d );
		this.velocity = new Float32Array( count * d );
		/** Seconds since each particle last collided with another (for highlights). */
		this.lastHit = new Float32Array( count ).fill( Infinity );

		/** Velocity of each wall along its normal: [axis * 2 + side], side 0 = min face, 1 = max face. */
		this.wallVelocity = new Float64Array( 2 * d );
		/** Impulse delivered to each wall since `resetImpulses()`, along the outward normal. */
		this.wallImpulse = new Float64Array( 2 * d );
		/** Wall hits since `resetImpulses()`: flat [axis*2+side, particle, position...] records via onWallHit. */
		this.onWallHit = null;
		this.onCollision = null;

		this.collisions = 0;
		this._cellStart = null;
		this._sorted = new Uint32Array( count );
		this._cellOf = new Uint32Array( count );
		this._layoutGrid();
		this.randomize( speed );

	}

	/**
	 * Places particles uniformly without overlap (best effort) with random velocities of RMS `speed`, zero total momentum.
	 *
	 * @param {number} [speed=1]
	 */
	randomize( speed = 1 ) {

		const { count, dimensions: d, position: x, velocity: v, radius: r } = this;
		const rand = this.random;

		for ( let i = 0; i < count; i ++ ) {

			for ( let tries = 0; tries < 20; tries ++ ) {

				for ( let k = 0; k < d; k ++ ) x[ i * d + k ] = this.min[ k ] + r + rand() * ( this.max[ k ] - this.min[ k ] - 2 * r );
				if ( count > 4000 || ! this._overlapsAny( i ) ) break; // large gases: overlaps resolve in the first steps

			}

			if ( this.ground !== null ) {

				// lifted out of the ground by squeezing its column of air, so that none is crowded along the surface
				const floor = this.min[ 1 ] + r, under = this._groundUnder( i ) + r, top = this.max[ 1 ] - r;
				if ( x[ i * d + 1 ] < under ) x[ i * d + 1 ] = under + ( top - under ) * ( x[ i * d + 1 ] - floor ) / ( under - floor );

			}

			// Gaussian components give a Maxwell–Boltzmann speed distribution from the start.
			for ( let k = 0; k < d; k ++ ) v[ i * d + k ] = gaussian( rand );

		}

		this.setTemperature( speed );
		this.lastHit.fill( Infinity );

	}

	/**
	 * Removes net momentum and rescales velocities to RMS speed `speed`.
	 *
	 * @param {number} speed
	 */
	setTemperature( speed ) {

		const { count, dimensions: d, velocity: v } = this;
		const mean = new Float64Array( d );
		for ( let i = 0; i < count; i ++ ) for ( let k = 0; k < d; k ++ ) mean[ k ] += v[ i * d + k ] / count;
		let sum = 0;
		for ( let i = 0; i < count; i ++ ) for ( let k = 0; k < d; k ++ ) {

			v[ i * d + k ] -= mean[ k ];
			sum += v[ i * d + k ] ** 2;

		}

		const s = sum > 0 ? speed / Math.sqrt( sum / count ) : 0;
		for ( let i = 0; i < v.length; i ++ ) v[ i ] *= s;

	}

	/** Mean kinetic energy per particle (mass 1). */
	kineticEnergy() {

		let e = 0;
		for ( let i = 0; i < this.velocity.length; i ++ ) e += this.velocity[ i ] ** 2;
		return 0.5 * e / this.count;

	}

	resetImpulses() {

		this.wallImpulse.fill( 0 );
		this.collisions = 0;

	}

	/**
	 * Moves a wall to `value` (simulation units) over the next step: the wall velocity
	 * is derived from the motion so particles feel the piston.
	 *
	 * @param {number} axis
	 * @param {number} side
	 * @param {number} value
	 * @param {number} dt
	 */
	moveWall( axis, side, value, dt ) {

		const cur = side === 0 ? this.min[ axis ] : this.max[ axis ];
		this.wallVelocity[ axis * 2 + side ] = dt > 0 ? ( value - cur ) / dt : 0;
		if ( side === 0 ) this.min[ axis ] = value;
		else this.max[ axis ] = value;
		this._layoutGrid();

	}

	/**
	 * Advances by `dt`: ballistic motion, wall reflections, then pairwise collisions.
	 *
	 * @param {number} dt
	 */
	step( dt ) {

		const { count, dimensions: d, position: x, velocity: v, radius: r } = this;

		for ( let i = 0; i < count; i ++ ) this.lastHit[ i ] += dt;

		for ( let i = 0; i < count; i ++ ) {

			for ( let k = 0; k < d; k ++ ) {

				const idx = i * d + k;
				x[ idx ] += v[ idx ] * dt;
				const lo = this.min[ k ], hi = this.max[ k ];

				if ( this.boundary[ k ] === 'periodic' ) {

					const span = hi - lo;
					if ( x[ idx ] < lo ) x[ idx ] += span;
					else if ( x[ idx ] >= hi ) x[ idx ] -= span;

				} else {

					if ( x[ idx ] < lo + r ) this._reflect( i, k, 0, lo + r );
					else if ( x[ idx ] > hi - r ) this._reflect( i, k, 1, hi - r );

				}

			}

		}

		this._collide();
		if ( this.ground !== null ) this._strikeGround();
		this.wallVelocity.fill( 0 ); // wall motion is per step; moveWall sets it again

	}

	_groundUnder( i ) {

		const o = i * this.dimensions;
		return this.ground( this.position[ o ], this.dimensions === 3 ? this.position[ o + 2 ] : 0 );

	}

	/** Bounces particles off the slope under them, like a ball off a hard hillside. */
	_strikeGround() {

		const { count, dimensions: d, position: x, velocity: v, radius: r, ground } = this, e = 1e-3;
		for ( let i = 0; i < count; i ++ ) {

			const o = i * d, under = this._groundUnder( i );
			if ( x[ o + 1 ] >= under + r ) continue;
			const px = x[ o ], pz = d === 3 ? x[ o + 2 ] : 0;
			let nx = - ( ground( px + e, pz ) - ground( px - e, pz ) ) / ( 2 * e ), nz = d === 3 ? - ( ground( px, pz + e ) - ground( px, pz - e ) ) / ( 2 * e ) : 0;
			const ny = 1 / Math.hypot( nx, 1, nz );
			nx *= ny;
			nz *= ny;
			const into = v[ o ] * nx + v[ o + 1 ] * ny + ( d === 3 ? v[ o + 2 ] * nz : 0 );
			x[ o + 1 ] = under + r;
			if ( into >= 0 ) continue;
			v[ o ] -= 2 * into * nx;
			v[ o + 1 ] -= 2 * into * ny;
			if ( d === 3 ) v[ o + 2 ] -= 2 * into * nz;
			if ( this.onGroundHit ) this.onGroundHit( i );

		}

	}

	_reflect( i, k, side, limit ) {

		const d = this.dimensions;
		const idx = i * d + k;
		const w = this.wallVelocity[ k * 2 + side ];
		const rel = this.velocity[ idx ] - w;
		const towards = side === 0 ? rel < 0 : rel > 0;
		this.position[ idx ] = 2 * limit - this.position[ idx ];
		if ( ! towards ) return;
		const vNew = w - rel;
		const impulse = Math.abs( vNew - this.velocity[ idx ] ); // mass 1
		this.velocity[ idx ] = vNew;
		this.wallImpulse[ k * 2 + side ] += impulse;
		if ( this.onWallHit ) this.onWallHit( i, k, side, impulse );

	}

	_layoutGrid() {

		const d = this.dimensions;
		const cell = 2 * this.radius * 1.0001;
		this._dims = new Int32Array( d );
		let total = 1;
		for ( let k = 0; k < d; k ++ ) {

			this._dims[ k ] = Math.max( 1, Math.floor( ( this.max[ k ] - this.min[ k ] ) / cell ) );
			total *= this._dims[ k ];

		}

		// Very large grids waste memory on empty cells; coarsen so there are at most ~4 cells per particle.
		while ( total > 4 * this.count + 64 ) {

			total = 1;
			for ( let k = 0; k < d; k ++ ) {

				this._dims[ k ] = Math.max( 1, this._dims[ k ] >> 1 );
				total *= this._dims[ k ];

			}

		}

		this._cellSize = new Float64Array( d );
		for ( let k = 0; k < d; k ++ ) this._cellSize[ k ] = ( this.max[ k ] - this.min[ k ] ) / this._dims[ k ];
		if ( this._cellStart === null || this._cellStart.length < total + 1 ) this._cellStart = new Uint32Array( total + 1 );
		this._cells = total;

	}

	_cellIndex( i ) {

		const d = this.dimensions, x = this.position;
		let c = 0;
		for ( let k = d - 1; k >= 0; k -- ) {

			let q = Math.floor( ( x[ i * d + k ] - this.min[ k ] ) / this._cellSize[ k ] );
			q = q < 0 ? 0 : ( q >= this._dims[ k ] ? this._dims[ k ] - 1 : q );
			c = c * this._dims[ k ] + q;

		}

		return c;

	}

	_collide() {

		const { count, dimensions: d } = this;
		const start = this._cellStart, sorted = this._sorted, cellOf = this._cellOf;
		const cells = this._cells;

		// Counting sort of particles by cell.
		start.fill( 0, 0, cells + 1 );
		for ( let i = 0; i < count; i ++ ) {

			const c = this._cellIndex( i );
			cellOf[ i ] = c;
			start[ c + 1 ] ++;

		}

		for ( let c = 0; c < cells; c ++ ) start[ c + 1 ] += start[ c ];
		const fill = this._fill && this._fill.length >= cells ? this._fill : ( this._fill = new Uint32Array( cells ) );
		fill.set( start.subarray( 0, cells ) );
		for ( let i = 0; i < count; i ++ ) sorted[ fill[ cellOf[ i ] ] ++ ] = i;

		// Visit each pair of neighbouring cells once: the cell itself plus half of its neighbours.
		const offsets = halfNeighbourhood( d );
		const dims = this._dims;
		const q = new Int32Array( d );

		for ( let c = 0; c < cells; c ++ ) {

			if ( start[ c ] === start[ c + 1 ] ) continue;

			let rem = c;
			for ( let k = 0; k < d; k ++ ) {

				q[ k ] = rem % dims[ k ];
				rem = ( rem / dims[ k ] ) | 0;

			}

			for ( let o = 0; o < offsets.length; o ++ ) {

				const off = offsets[ o ];
				let n = 0, mul = 1, ok = true;
				const shift = this._shift || ( this._shift = new Float64Array( d ) );
				for ( let k = 0; k < d; k ++ ) {

					let qq = q[ k ] + off[ k ];
					shift[ k ] = 0;
					if ( qq < 0 || qq >= dims[ k ] ) {

						if ( this.boundary[ k ] !== 'periodic' || dims[ k ] < 3 ) {

							ok = false;
							break;

						}

						const span = this.max[ k ] - this.min[ k ];
						shift[ k ] = qq < 0 ? - span : span; // neighbour seen across the periodic seam
						qq = ( qq + dims[ k ] ) % dims[ k ];

					}

					n += qq * mul;
					mul *= dims[ k ];

				}

				if ( ! ok ) continue;
				const same = n === c;
				for ( let a = start[ c ]; a < start[ c + 1 ]; a ++ ) {

					const b0 = same ? a + 1 : start[ n ];
					for ( let b = b0; b < start[ n + 1 ]; b ++ ) this._pair( sorted[ a ], sorted[ b ], shift );

				}

			}

		}

	}

	_pair( i, j, shift ) {

		const d = this.dimensions, x = this.position, v = this.velocity;
		const r2 = 4 * this.radius * this.radius;
		let dist2 = 0, dot = 0;
		const dx = this._dx || ( this._dx = new Float64Array( 3 ) );

		for ( let k = 0; k < d; k ++ ) {

			// j's image across a periodic seam sits at x_j + shift
			dx[ k ] = x[ i * d + k ] - ( x[ j * d + k ] + shift[ k ] );
			dist2 += dx[ k ] * dx[ k ];

		}

		if ( dist2 >= r2 || dist2 === 0 ) return;
		for ( let k = 0; k < d; k ++ ) dot += ( v[ i * d + k ] - v[ j * d + k ] ) * dx[ k ];
		const dist = Math.sqrt( dist2 );

		if ( dot < 0 ) {

			// Equal masses: exchange the velocity components along the line of centres.
			const s = dot / dist2;
			for ( let k = 0; k < d; k ++ ) {

				v[ i * d + k ] -= s * dx[ k ];
				v[ j * d + k ] += s * dx[ k ];

			}

			this.collisions ++;
			this.lastHit[ i ] = 0;
			this.lastHit[ j ] = 0;
			if ( this.onCollision ) this.onCollision( i, j );

		}

		// Separate overlapping spheres symmetrically so they never stick together.
		const push = 0.5 * ( 2 * this.radius - dist ) / dist;
		for ( let k = 0; k < d; k ++ ) {

			x[ i * d + k ] += push * dx[ k ];
			x[ j * d + k ] -= push * dx[ k ];

		}

	}

	_overlapsAny( i ) {

		const d = this.dimensions, x = this.position, r2 = 4 * this.radius * this.radius;
		for ( let j = 0; j < i; j ++ ) {

			let s = 0;
			for ( let k = 0; k < d; k ++ ) s += ( x[ i * d + k ] - x[ j * d + k ] ) ** 2;
			if ( s < r2 ) return true;

		}

		return false;

	}

}

const neighbourhoods = {};

/** Offsets covering each unordered pair of adjacent cells exactly once (including the cell itself). */
function halfNeighbourhood( d ) {

	if ( neighbourhoods[ d ] ) return neighbourhoods[ d ];
	const all = [];
	const rec = ( prefix ) => {

		if ( prefix.length === d ) {

			all.push( prefix );
			return;

		}

		for ( const o of [ - 1, 0, 1 ] ) rec( [ ...prefix, o ] );

	};

	rec( [] );
	// keep the zero offset and offsets whose first non-zero component is positive
	const half = all.filter( ( o ) => {

		for ( let k = d - 1; k >= 0; k -- ) if ( o[ k ] !== 0 ) return o[ k ] > 0;
		return true;

	} );
	neighbourhoods[ d ] = half;
	return half;

}

function gaussian( rand ) {

	let u = 0;
	while ( u === 0 ) u = rand();
	return Math.sqrt( - 2 * Math.log( u ) ) * Math.cos( 2 * Math.PI * rand() );

}

/**
 * Sorts indices back to front by a depth key with a two-pass, 8-bit LSD radix sort on
 * 16-bit keys: linear time, stable, allocation-free after the first call. Use it to
 * order translucent particle sprites for blending.
 *
 * @param {Float32Array} depth - Larger = farther. One value per item.
 * @param {Uint32Array} out - Receives item indices, farthest first.
 * @param {number} [count=depth.length]
 * @param {Object} [scratch] - Reused buffers; pass the same object every frame.
 * @return {Uint32Array} out
 */
export function sortByDepth( depth, out, count = depth.length, scratch = {} ) {

	if ( ! scratch.keys || scratch.keys.length < count ) {

		scratch.keys = new Uint16Array( count );
		scratch.tmp = new Uint32Array( count );
		scratch.hist = new Uint32Array( 256 );

	}

	let lo = Infinity, hi = - Infinity;
	for ( let i = 0; i < count; i ++ ) {

		const z = depth[ i ];
		if ( z < lo ) lo = z;
		if ( z > hi ) hi = z;

	}

	const scale = hi > lo ? 65535 / ( hi - lo ) : 0;
	const keys = scratch.keys, tmp = scratch.tmp, hist = scratch.hist;
	for ( let i = 0; i < count; i ++ ) keys[ i ] = 65535 - Math.round( ( depth[ i ] - lo ) * scale ); // farthest -> smallest key

	// pass 1: low byte, identity -> tmp
	hist.fill( 0 );
	for ( let i = 0; i < count; i ++ ) hist[ keys[ i ] & 255 ] ++;
	for ( let b = 0, sum = 0; b < 256; b ++ ) {

		const c = hist[ b ];
		hist[ b ] = sum;
		sum += c;

	}

	for ( let i = 0; i < count; i ++ ) tmp[ hist[ keys[ i ] & 255 ] ++ ] = i;

	// pass 2: high byte, tmp -> out
	hist.fill( 0 );
	for ( let i = 0; i < count; i ++ ) hist[ keys[ i ] >> 8 ] ++;
	for ( let b = 0, sum = 0; b < 256; b ++ ) {

		const c = hist[ b ];
		hist[ b ] = sum;
		sum += c;

	}

	for ( let n = 0; n < count; n ++ ) {

		const i = tmp[ n ];
		out[ hist[ keys[ i ] >> 8 ] ++ ] = i;

	}

	return out;

}
