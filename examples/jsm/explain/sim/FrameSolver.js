/**
 * A frame of straight members in a plane, solved exactly by the direct stiffness method. Every
 * node has three freedoms (x, y and rotation); a member is a beam that carries tension, shear
 * and bending, or, when its bending stiffness is zero, a bar pinned at both ends that carries
 * tension alone. Units are SI throughout: metres, newtons, newton metres and radians.
 *
 * Check by hand, a cantilever one metre long with EI = 1000 N m² built in at its left end and
 * loaded with 10 N downwards at its tip:
 *
 *     const s = new FrameSolver( 2, 1 );
 *     s.node( 0, 0 ); s.node( 1, 0 ); s.member( 0, 1, 1e6, 1000 );
 *     s.fix( 0, 0 ); s.fix( 0, 1 ); s.fix( 0, 2 ); s.load( 1, 0, - 10, 0 ); s.solve();
 *
 * gives s.u[ 4 ] = - P L³ / 3 E I = - 3.3333 mm and s.u[ 5 ] = - P L² / 2 E I = - 0.005 rad, and
 * s.moment( 0, 0 ) = - 10 N m, hogging at the wall. And two bars from pinned feet at ( ∓1, 0 ) to
 * an apex at ( 0, 1 ) loaded with 100 N downwards each carry - 100 / √2 = - 70.71 N.
 */
export class FrameSolver {

	/**
	 * @param {number} maxNodes
	 * @param {number} maxMembers
	 */
	constructor( maxNodes, maxMembers ) {

		const n = maxNodes * 3;
		this.x = new Float64Array( maxNodes );
		this.y = new Float64Array( maxNodes );
		this.a = new Int32Array( maxMembers );
		this.b = new Int32Array( maxMembers );
		this.EA = new Float64Array( maxMembers );
		this.EI = new Float64Array( maxMembers );
		this.length = new Float64Array( maxMembers );
		this.cos = new Float64Array( maxMembers );
		this.sin = new Float64Array( maxMembers );
		this.end = new Float64Array( maxMembers * 6 ); // forces the nodes put on each member, in its own axes
		this.f = new Float64Array( n );
		this.u = new Float64Array( n );
		this.fixed = new Uint8Array( n );
		this.nodes = 0;
		this.members = 0;
		this.singular = false; // true when the frame is a mechanism and has no unique answer
		this._K = new Float64Array( n * n );
		this._r = new Float64Array( n );
		this._k = new Float64Array( 36 );
		this._g = new Float64Array( 36 );
		this._d = new Float64Array( 6 );

	}

	/** Removes every node, member, support and load. */
	clear() {

		this.nodes = this.members = 0;
		this.fixed.fill( 0 );
		this.f.fill( 0 );

	}

	/**
	 * @param {number} x
	 * @param {number} y
	 * @return {number} The node's index.
	 */
	node( x, y ) {

		this.x[ this.nodes ] = x;
		this.y[ this.nodes ] = y;
		return this.nodes ++;

	}

	/**
	 * @param {number} a - Node at the start.
	 * @param {number} b - Node at the end.
	 * @param {number} EA - Axial stiffness, N.
	 * @param {number} EI - Bending stiffness, N m²; zero makes a bar pinned at both ends.
	 * @return {number} The member's index.
	 */
	member( a, b, EA, EI ) {

		const e = this.members ++;
		this.a[ e ] = a;
		this.b[ e ] = b;
		this.EA[ e ] = EA;
		this.EI[ e ] = EI;
		return e;

	}

	/**
	 * Holds one freedom of a node still.
	 *
	 * @param {number} node
	 * @param {number} freedom - 0 for x, 1 for y, 2 for rotation.
	 */
	fix( node, freedom ) {

		this.fixed[ node * 3 + freedom ] = 1;

	}

	/** Lets every node go again. */
	release() {

		this.fixed.fill( 0 );

	}

	/**
	 * Adds a load to a node.
	 *
	 * @param {number} node
	 * @param {number} fx
	 * @param {number} fy
	 * @param {number} [m=0] - Moment, counter-clockwise positive.
	 */
	load( node, fx, fy, m = 0 ) {

		this.f[ node * 3 ] += fx;
		this.f[ node * 3 + 1 ] += fy;
		this.f[ node * 3 + 2 ] += m;

	}

	/** Takes every load off. */
	unload() {

		this.f.fill( 0 );

	}

	/** The stiffness of member `e` in its own axes, into the 6 × 6 scratch matrix. */
	_local( e ) {

		const k = this._k, L = this.length[ e ], ea = this.EA[ e ] / L, ei = this.EI[ e ];
		const b12 = 12 * ei / ( L * L * L ), b6 = 6 * ei / ( L * L ), b4 = 4 * ei / L, b2 = 2 * ei / L;
		k.fill( 0 );
		k[ 0 ] = k[ 21 ] = ea;
		k[ 3 ] = k[ 18 ] = - ea;
		k[ 7 ] = k[ 28 ] = b12;
		k[ 10 ] = k[ 25 ] = - b12;
		k[ 8 ] = k[ 13 ] = k[ 11 ] = k[ 31 ] = b6;
		k[ 26 ] = k[ 29 ] = k[ 16 ] = k[ 34 ] = - b6;
		k[ 14 ] = k[ 35 ] = b4;
		k[ 17 ] = k[ 32 ] = b2;

	}

	/**
	 * Assembles the stiffness matrix, applies the supports and solves for the displacements by
	 * Gaussian elimination with partial pivoting, then works out the forces at the ends of every member.
	 *
	 * @return {boolean} False when the frame is a mechanism.
	 */
	solve() {

		const n = this.nodes * 3, K = this._K, k = this._k, g = this._g, r = this._r, u = this.u;
		K.fill( 0, 0, n * n );
		for ( let e = 0; e < this.members; e ++ ) {

			const a = this.a[ e ], b = this.b[ e ], dx = this.x[ b ] - this.x[ a ], dy = this.y[ b ] - this.y[ a ], L = Math.hypot( dx, dy );
			const c = dx / L, s = dy / L;
			this.length[ e ] = L;
			this.cos[ e ] = c;
			this.sin[ e ] = s;
			this._local( e );

			// g = k T, where T turns global displacements into the member's axes
			for ( let i = 0; i < 6; i ++ ) for ( let h = 0; h < 6; h += 3 ) {

				const kx = k[ i * 6 + h ], ky = k[ i * 6 + h + 1 ];
				g[ i * 6 + h ] = kx * c - ky * s;
				g[ i * 6 + h + 1 ] = kx * s + ky * c;
				g[ i * 6 + h + 2 ] = k[ i * 6 + h + 2 ];

			}

			// K += Tᵀ g
			for ( let j = 0; j < 6; j ++ ) {

				const col = ( j < 3 ? a * 3 : b * 3 - 3 ) + j;
				for ( let h = 0; h < 6; h += 3 ) {

					const row = ( h < 3 ? a : b ) * 3, gx = g[ h * 6 + j ], gy = g[ ( h + 1 ) * 6 + j ];
					K[ row * n + col ] += gx * c - gy * s;
					K[ ( row + 1 ) * n + col ] += gx * s + gy * c;
					K[ ( row + 2 ) * n + col ] += g[ ( h + 2 ) * 6 + j ];

				}

			}

		}

		// a held freedom, or one that nothing stiffens (the rotation of a joint of bars), stays at zero
		let largest = 0;
		for ( let i = 0; i < n; i ++ ) largest = Math.max( largest, K[ i * n + i ] );
		for ( let i = 0; i < n; i ++ ) {

			r[ i ] = this.f[ i ];
			if ( ! this.fixed[ i ] && K[ i * n + i ] > largest * 1e-14 ) continue;
			for ( let j = 0; j < n; j ++ ) K[ i * n + j ] = K[ j * n + i ] = 0;
			K[ i * n + i ] = 1;
			r[ i ] = 0;

		}

		// each row is scaled by its diagonal first, so that one threshold tells a mechanism from a stiff frame
		this.singular = false;
		for ( let i = 0; i < n; i ++ ) {

			const d = K[ i * n + i ];
			if ( d <= 0 ) continue;
			for ( let j = 0; j < n; j ++ ) K[ i * n + j ] /= d;
			r[ i ] /= d;

		}

		for ( let p = 0; p < n; p ++ ) {

			let best = p, size = Math.abs( K[ p * n + p ] );
			for ( let i = p + 1; i < n; i ++ ) if ( Math.abs( K[ i * n + p ] ) > size ) {

				size = Math.abs( K[ i * n + p ] );
				best = i;

			}

			if ( size < 1e-9 ) {

				this.singular = true;
				u.fill( 0, 0, n );
				this.end.fill( 0 );
				return false;

			}

			if ( best !== p ) {

				for ( let j = p; j < n; j ++ ) {

					const t = K[ p * n + j ];
					K[ p * n + j ] = K[ best * n + j ];
					K[ best * n + j ] = t;

				}

				const t = r[ p ];
				r[ p ] = r[ best ];
				r[ best ] = t;

			}

			const pivot = K[ p * n + p ];
			for ( let i = p + 1; i < n; i ++ ) {

				const m = K[ i * n + p ] / pivot;
				if ( m === 0 ) continue;
				for ( let j = p; j < n; j ++ ) K[ i * n + j ] -= m * K[ p * n + j ];
				r[ i ] -= m * r[ p ];

			}

		}

		for ( let i = n - 1; i >= 0; i -- ) {

			let sum = r[ i ];
			for ( let j = i + 1; j < n; j ++ ) sum -= K[ i * n + j ] * u[ j ];
			u[ i ] = sum / K[ i * n + i ];

		}

		// end forces of each member: its own stiffness times its end displacements, in its own axes
		const d = this._d;
		for ( let e = 0; e < this.members; e ++ ) {

			this._ends( e, d );
			this._local( e );
			for ( let i = 0; i < 6; i ++ ) {

				let sum = 0;
				for ( let j = 0; j < 6; j ++ ) sum += k[ i * 6 + j ] * d[ j ];
				this.end[ e * 6 + i ] = sum;

			}

		}

		return true;

	}

	/** The end displacements of member `e` in its own axes: along, across and rotation, at each end. */
	_ends( e, d ) {

		const u = this.u, a = this.a[ e ] * 3, b = this.b[ e ] * 3, c = this.cos[ e ], s = this.sin[ e ];
		d[ 0 ] = u[ a ] * c + u[ a + 1 ] * s;
		d[ 1 ] = - u[ a ] * s + u[ a + 1 ] * c;
		d[ 2 ] = u[ a + 2 ];
		d[ 3 ] = u[ b ] * c + u[ b + 1 ] * s;
		d[ 4 ] = - u[ b ] * s + u[ b + 1 ] * c;
		d[ 5 ] = u[ b + 2 ];

	}

	/**
	 * How far a point of a member has moved: a beam bends into the cubic that its end
	 * displacements and rotations fix, and a bar stays straight.
	 *
	 * @param {number} e - Member.
	 * @param {number} t - Position along it, 0 to 1.
	 * @param {{x: number, y: number, turn: number}} out - Displacement in metres and rotation in radians.
	 * @return {Object} `out`.
	 */
	displacement( e, t, out ) {

		const d = this._d, L = this.length[ e ], c = this.cos[ e ], s = this.sin[ e ];
		this._ends( e, d );
		const along = d[ 0 ] + ( d[ 3 ] - d[ 0 ] ) * t;
		let across;
		if ( this.EI[ e ] > 0 ) {

			const t2 = t * t, t3 = t2 * t;
			across = ( 1 - 3 * t2 + 2 * t3 ) * d[ 1 ] + ( t - 2 * t2 + t3 ) * L * d[ 2 ] + ( 3 * t2 - 2 * t3 ) * d[ 4 ] + ( t3 - t2 ) * L * d[ 5 ];
			out.turn = ( 6 * t2 - 6 * t ) * ( d[ 1 ] - d[ 4 ] ) / L + ( 1 - 4 * t + 3 * t2 ) * d[ 2 ] + ( 3 * t2 - 2 * t ) * d[ 5 ];

		} else {

			across = d[ 1 ] + ( d[ 4 ] - d[ 1 ] ) * t;
			out.turn = ( d[ 4 ] - d[ 1 ] ) / L;

		}

		out.x = along * c - across * s;
		out.y = along * s + across * c;
		return out;

	}

	/**
	 * The tension in a member, in newtons; compression is negative.
	 *
	 * @param {number} e
	 * @return {number}
	 */
	tension( e ) {

		return this.end[ e * 6 + 3 ];

	}

	/**
	 * The bending moment inside a member, in newton metres, positive when it bends the member
	 * towards its left side as seen walking from its start to its end.
	 *
	 * @param {number} e
	 * @param {number} t - Position along it, 0 to 1.
	 * @return {number}
	 */
	moment( e, t ) {

		return - this.end[ e * 6 + 2 ] * ( 1 - t ) + this.end[ e * 6 + 5 ] * t;

	}

	/**
	 * The force a support puts on a node, from the balance of the members that meet there.
	 *
	 * @param {number} node
	 * @param {{x: number, y: number}} out
	 * @return {Object} `out`.
	 */
	reaction( node, out ) {

		let x = - this.f[ node * 3 ], y = - this.f[ node * 3 + 1 ];
		for ( let e = 0; e < this.members; e ++ ) {

			const o = this.a[ e ] === node ? e * 6 : this.b[ e ] === node ? e * 6 + 3 : - 1;
			if ( o < 0 ) continue;
			x += this.end[ o ] * this.cos[ e ] - this.end[ o + 1 ] * this.sin[ e ];
			y += this.end[ o ] * this.sin[ e ] + this.end[ o + 1 ] * this.cos[ e ];

		}

		out.x = x;
		out.y = y;
		return out;

	}

}
