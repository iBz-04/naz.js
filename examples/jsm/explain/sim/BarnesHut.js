/**
 * Barnes–Hut quadtree for 2D gravity in O(n log n). Built from flat arrays every
 * step; nodes live in typed arrays, so a rebuild allocates nothing once warm.
 *
 * Each internal node stores total mass and centre of mass. A node of size s whose
 * centre of mass is at distance d is treated as a point mass when d > s / theta + δ,
 * where δ is the offset of the centre of mass from the node's centre (Barnes 1994):
 * lopsided nodes are opened sooner, which bounds the worst-case error.
 */
export class BarnesHut {

	constructor( capacity = 1024 ) {

		this._alloc( capacity * 4 + 16 );

	}

	_alloc( nodes ) {

		this.maxNodes = nodes;
		this.child = new Int32Array( nodes * 4 ); // -1 empty, >= 0 node index, <= -2 particle (-2 - i)
		this.mass = new Float64Array( nodes );
		this.cx = new Float64Array( nodes );
		this.cy = new Float64Array( nodes );
		this.size = new Float64Array( nodes );
		this.ox = new Float64Array( nodes ); // node centre
		this.oy = new Float64Array( nodes );
		this.delta = new Float64Array( nodes ); // distance from centre of mass to node centre
		this.stack = new Int32Array( 256 );

	}

	/**
	 * @param {Float64Array|Float32Array} x - Interleaved positions [x0, y0, x1, y1, ...].
	 * @param {Float64Array|Float32Array} m - Masses.
	 * @param {number} n - Particle count.
	 */
	build( x, m, n ) {

		if ( this.maxNodes < n * 4 + 16 ) this._alloc( n * 4 + 16 );

		let minX = Infinity, minY = Infinity, maxX = - Infinity, maxY = - Infinity;
		for ( let i = 0; i < n; i ++ ) {

			const px = x[ 2 * i ], py = x[ 2 * i + 1 ];
			if ( ! Number.isFinite( px ) || ! Number.isFinite( py ) ) continue;
			if ( px < minX ) minX = px;
			if ( px > maxX ) maxX = px;
			if ( py < minY ) minY = py;
			if ( py > maxY ) maxY = py;

		}

		const size = Math.max( maxX - minX, maxY - minY, 1e-9 ) * 1.0001;
		this.count = 1;
		this._reset( 0, ( minX + maxX ) / 2, ( minY + maxY ) / 2, size );
		this.x = x;
		this.m = m;

		for ( let i = 0; i < n; i ++ ) if ( Number.isFinite( x[ 2 * i ] ) && Number.isFinite( x[ 2 * i + 1 ] ) ) this._insert( i );
		this._summarise( 0 );

	}

	_reset( node, ox, oy, size ) {

		this.ox[ node ] = ox;
		this.oy[ node ] = oy;
		this.size[ node ] = size;
		this.mass[ node ] = 0;
		this.child.fill( - 1, node * 4, node * 4 + 4 );

	}

	_quadrant( node, px, py ) {

		return ( px >= this.ox[ node ] ? 1 : 0 ) + ( py >= this.oy[ node ] ? 2 : 0 );

	}

	_insert( i ) {

		const x = this.x;
		const px = x[ 2 * i ], py = x[ 2 * i + 1 ];
		let node = 0;

		for ( let depth = 0; ; depth ++ ) {

			const q = this._quadrant( node, px, py );
			const slot = node * 4 + q;
			const c = this.child[ slot ];

			if ( c === - 1 ) {

				this.child[ slot ] = - 2 - i;
				return;

			}

			if ( c >= 0 ) {

				node = c;
				continue;

			}

			// Occupied by a particle: split, unless coincident points would recurse forever.
			const j = - 2 - c;
			if ( depth > 48 ) {

				x[ 2 * i ] += 1e-9 * this.size[ 0 ]; // nudge exact duplicates
				return this._insert( i );

			}

			const s = this.size[ node ] / 2;
			const nx = this.ox[ node ] + ( q & 1 ? s / 2 : - s / 2 );
			const ny = this.oy[ node ] + ( q & 2 ? s / 2 : - s / 2 );
			const k = this.count ++;
			if ( k >= this.maxNodes ) throw new Error( 'BarnesHut: node capacity exceeded' );
			this._reset( k, nx, ny, s );
			this.child[ slot ] = k;
			this.child[ k * 4 + this._quadrant( k, x[ 2 * j ], x[ 2 * j + 1 ] ) ] = - 2 - j;
			node = k;

		}

	}

	_summarise( node ) {

		let m = 0, sx = 0, sy = 0;
		for ( let q = 0; q < 4; q ++ ) {

			const c = this.child[ node * 4 + q ];
			if ( c === - 1 ) continue;
			if ( c >= 0 ) {

				this._summarise( c );
				m += this.mass[ c ];
				sx += this.mass[ c ] * this.cx[ c ];
				sy += this.mass[ c ] * this.cy[ c ];

			} else {

				const j = - 2 - c;
				const mj = this.m[ j ];
				m += mj;
				sx += mj * this.x[ 2 * j ];
				sy += mj * this.x[ 2 * j + 1 ];

			}

		}

		this.mass[ node ] = m;
		this.cx[ node ] = m > 0 ? sx / m : this.ox[ node ];
		this.cy[ node ] = m > 0 ? sy / m : this.oy[ node ];
		this.delta[ node ] = Math.hypot( this.cx[ node ] - this.ox[ node ], this.cy[ node ] - this.oy[ node ] );

	}

	/**
	 * Gravitational acceleration on particle i (G = 1), with Plummer softening eps.
	 *
	 * @param {number} i
	 * @param {number} theta - Opening angle; 0.5 is a good default.
	 * @param {number} eps - Softening length.
	 * @param {Float64Array} out - Receives [ax, ay] at out[0], out[1].
	 */
	accel( i, theta, eps, out ) {

		const x = this.x;
		const px = x[ 2 * i ], py = x[ 2 * i + 1 ];
		const eps2 = eps * eps, invTheta = theta > 0 ? 1 / theta : Infinity;
		let ax = 0, ay = 0;
		let sp = 0;
		this.stack[ sp ++ ] = 0;

		while ( sp > 0 ) {

			const node = this.stack[ -- sp ];
			for ( let q = 0; q < 4; q ++ ) {

				const c = this.child[ node * 4 + q ];
				if ( c === - 1 ) continue;
				let mx, my, mm;

				if ( c < 0 ) {

					const j = - 2 - c;
					if ( j === i ) continue;
					mx = x[ 2 * j ];
					my = x[ 2 * j + 1 ];
					mm = this.m[ j ];

				} else {

					const dx = this.cx[ c ] - px, dy = this.cy[ c ] - py;
					const d = Math.sqrt( dx * dx + dy * dy );
					if ( d <= this.size[ c ] * invTheta + this.delta[ c ] ) {

						if ( sp + 1 >= this.stack.length ) this._grow();
						this.stack[ sp ++ ] = c;
						continue;

					}

					mx = this.cx[ c ];
					my = this.cy[ c ];
					mm = this.mass[ c ];

				}

				const dx = mx - px, dy = my - py;
				const r2 = dx * dx + dy * dy + eps2;
				const f = mm / ( r2 * Math.sqrt( r2 ) );
				ax += f * dx;
				ay += f * dy;

			}

		}

		out[ 0 ] = ax;
		out[ 1 ] = ay;

	}

	_grow() {

		const s = new Int32Array( this.stack.length * 2 );
		s.set( this.stack );
		this.stack = s;

	}

}
