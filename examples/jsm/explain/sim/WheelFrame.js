// Lengths are millimetres and forces newtons throughout, so stiffness is N/mm.

const TAU = Math.PI * 2;

/**
 * Closes the right half of a symmetric outline, listed from its lowest point on the centre line
 * to its highest, into a whole loop that runs counter-clockwise.
 *
 * @param {Array<Array<number>>} half - [ z, radius ] pairs with z >= 0; the first and last lie on z = 0.
 * @return {Array<Array<number>>}
 */
function mirrored( half ) {

	const loop = half.map( ( p ) => [ p[ 0 ], p[ 1 ] ] );
	for ( let i = half.length - 2; i > 0; i -- ) loop.push( [ - half[ i ][ 0 ], half[ i ][ 1 ] ] );
	return loop;

}

// A double-walled rim for a 622 mm tyre, 24 mm wide outside and 19 mm between its hooks: the wall
// the spokes pull on is lowest, the tyre's beads sit on the shelves under the hooks, and the two
// walls are joined into a closed box by the bridge that the rim tape lies on.
const RIM_OUTLINE = /*@__PURE__*/ mirrored( [
	[ 0, 298.6 ], [ 3.5, 298.8 ], [ 7, 300 ], [ 10, 302.2 ], [ 11.6, 304.2 ], [ 12, 306 ], [ 12, 315.9 ], [ 11.5, 316.5 ], [ 10.2, 316.5 ], [ 9, 316.1 ], [ 8.6, 315.4 ],
	[ 9.5, 314.5 ], [ 9.5, 311.6 ], [ 9, 311 ], [ 5.2, 311 ], [ 4, 309.6 ], [ 0, 309.4 ]
] );

const RIM_CELL = /*@__PURE__*/ mirrored( [
	[ 0, 300.4 ], [ 3.3, 300.6 ], [ 6.4, 301.6 ], [ 9, 303.5 ], [ 10.4, 305.2 ], [ 10.5, 306.5 ], [ 10.5, 308.8 ], [ 9.8, 309.6 ], [ 5.6, 309.6 ], [ 4.6, 308.2 ], [ 0, 308 ]
] ).reverse();

const TAPE_OUTLINE = /*@__PURE__*/ mirrored( [[ 0, 309.45 ], [ 3.95, 309.65 ], [ 5.15, 311.05 ], [ 5.9, 311.05 ], [ 5.9, 311.45 ], [ 4.95, 311.45 ], [ 3.75, 310.05 ], [ 0, 309.85 ]] );

const SEAT = 299.4; // radius at which a nipple bears on the rim

const FLANGE = 19, FLANGE_THICKNESS = 3.2; // radius of the circle of spoke holes in a hub flange, and the flange's thickness

const E_STEEL = 193000, E_ALLOY = 69000, G_ALLOY = 26000; // N/mm²: stainless spoke wire and the rim's aluminium alloy

/**
 * The measures of the wheel these functions describe: the outlines of the rim, of the hollow in
 * it and of its tape as [ z, radius ] pairs, the radius the nipples seat at, the radius and
 * thickness of a hub flange, and the stiffness of steel and of the rim's alloy in N/mm².
 */
export const WHEEL = { rim: RIM_OUTLINE, cell: RIM_CELL, tape: TAPE_OUTLINE, seat: SEAT, flange: FLANGE, flangeThickness: FLANGE_THICKNESS, steel: E_STEEL, alloy: E_ALLOY };

/**
 * Area, centroid and second moments of area of a polygon about the axes through its centroid.
 *
 * @param {Array<Array<number>>} points - [ z, r ] pairs.
 * @return {{area: number, z: number, r: number, about: number, across: number, length: number}} `about` is the
 *     integral of ( r - centroid )², `across` that of z², and `length` the perimeter; the area is signed.
 */
export function polygonMoments( points ) {

	let a = 0, cz = 0, cr = 0, izz = 0, irr = 0, length = 0;
	for ( let i = 0; i < points.length; i ++ ) {

		const [ z0, r0 ] = points[ i ], [ z1, r1 ] = points[ ( i + 1 ) % points.length ], c = z0 * r1 - z1 * r0;
		a += c / 2;
		cz += ( z0 + z1 ) * c / 6;
		cr += ( r0 + r1 ) * c / 6;
		irr += ( r0 * r0 + r0 * r1 + r1 * r1 ) * c / 12;
		izz += ( z0 * z0 + z0 * z1 + z1 * z1 ) * c / 12;
		length += Math.hypot( z1 - z0, r1 - r0 );

	}

	cz /= a;
	cr /= a;
	return { area: a, z: cz, r: cr, about: irr - a * cr * cr, across: izz - a * cz * cz, length };

}

/**
 * What the rim's cross-section amounts to as a beam: the box with its hollow taken out.
 *
 * @return {{area: number, radius: number, radial: number, lateral: number, torsion: number}} Area in mm², the radius of
 *     the centroid, the second moments that resist bending in the plane of the wheel and out of it, and the torsion
 *     constant of the closed cell, in mm⁴.
 */
export function rimSection() {

	const o = polygonMoments( RIM_OUTLINE ), c = polygonMoments( RIM_CELL ), area = o.area + c.area, radius = ( o.area * o.r + c.area * c.r ) / area;
	const radial = o.about + o.area * ( o.r - radius ) ** 2 + c.about + c.area * ( c.r - radius ) ** 2;
	const wall = 1.6, enclosed = - c.area + c.length * wall / 2; // the area inside the middle line of the cell's walls
	return { area, radius, radial, lateral: o.across + c.across, torsion: 4 * enclosed * enclosed * wall / ( c.length + 4 * wall ) };

}

/**
 * Where every spoke of a wheel runs. Rim holes alternate between the two flanges; with `cross`
 * above zero the spokes of a flange leave it alternately forwards and backwards, each one reaching
 * `cross` hole spacings round the hub from the rim hole it serves, and alternately from the outer
 * and the inner face of the flange.
 *
 * @param {Object} [o]
 * @param {number} [o.count=32]
 * @param {number} [o.cross=3] - Zero laces the wheel radially.
 * @param {number} [o.left=35] - Distance of the left flange from the middle of the rim.
 * @param {number} [o.right=35]
 * @param {Array<Object>} [out] - A list from an earlier call, to be updated in place.
 * @return {Array<{j: number, side: number, lead: number, outside: boolean, angle: number, hub: Array<number>, rim: Array<number>,
 *     dir: Array<number>, length: number}>} Per spoke: the flange it belongs to ( -1 left, 1 right ), which way it
 *     leans, the angle of its rim hole, the point where its elbow turns into the flange, the nipple seat, the
 *     unit vector from the one to the other and the distance between them.
 */
export function lacing( { count = 32, cross = 3, left = 35, right = 35 } = {}, out = [] ) {

	const pitch = TAU / ( count / 2 );
	for ( let j = 0; j < count; j ++ ) {

		const s = out[ j ] || ( out[ j ] = { j, hub: [ 0, 0, 0 ], rim: [ 0, 0, 0 ], dir: [ 0, 0, 0 ] } );
		const side = j % 2 === 0 ? - 1 : 1, m = ( j - ( side > 0 ? 1 : 0 ) ) / 2, angle = j * TAU / count;
		const lead = cross === 0 ? 0 : ( ( m - cross ) % 2 === 0 ? 1 : - 1 ), k = m - lead * cross; // the hub hole, counted round its flange
		const outside = cross === 0 ? true : ( ( k % 2 ) + 2 ) % 2 === 1, at = angle - lead * cross * pitch;
		const flange = side < 0 ? - left : right, offset = ( outside ? side : - side ) * ( FLANGE_THICKNESS / 2 + 1.1 );
		s.side = side;
		s.lead = lead;
		s.outside = outside;
		s.angle = angle;
		s.at = at;
		s.hub[ 0 ] = FLANGE * Math.cos( at );
		s.hub[ 1 ] = FLANGE * Math.sin( at );
		s.hub[ 2 ] = flange + offset;
		s.rim[ 0 ] = SEAT * Math.cos( angle );
		s.rim[ 1 ] = SEAT * Math.sin( angle );
		s.rim[ 2 ] = 0;
		const dx = s.rim[ 0 ] - s.hub[ 0 ], dy = s.rim[ 1 ] - s.hub[ 1 ], dz = s.rim[ 2 ] - s.hub[ 2 ], l = Math.hypot( dx, dy, dz );
		s.length = l;
		s.dir[ 0 ] = dx / l;
		s.dir[ 1 ] = dy / l;
		s.dir[ 2 ] = dz / l;

	}

	return out;

}

/**
 * Stiffness of a butted spoke: 2 mm wire at both ends and 1.8 mm between them, as springs in series.
 *
 * @param {number} length - mm.
 * @return {number} N/mm.
 */
export function spokeStiffness( length ) {

	const thick = 85, a0 = Math.PI, a1 = Math.PI * 0.81;
	return E_STEEL / ( thick / a0 + ( length - thick ) / a1 );

}

/**
 * The tensions that hold a rim in the middle: each flange pulls the rim towards itself, so the
 * spokes of the flange that stands closer to the rim's plane must be the tighter ones.
 *
 * @param {Array<Object>} spokes - From `lacing`.
 * @param {number} tightest - Tension of the tighter side, N.
 * @param {Float64Array} out - Tension per spoke.
 * @return {Float64Array}
 */
export function balancedTensions( spokes, tightest, out ) {

	let l = 0, r = 0;
	for ( const s of spokes ) s.side < 0 ? l += Math.abs( s.dir[ 2 ] ) : r += Math.abs( s.dir[ 2 ] );
	for ( const s of spokes ) out[ s.j ] = tightest * Math.min( 1, s.side < 0 ? r / l : l / r );
	return out;

}

/**
 * A spoked wheel as a structure: the rim is a ring of beam elements that can bend both ways,
 * stretch and twist, one node at every nipple, and each spoke is a pretensioned bar from its
 * node to a hub that is held still. Loads are put on the rim where the tyre touches the ground
 * and the displacement of every node is found by solving the stiffness equations exactly.
 */
export class WheelFrame {

	/**
	 * @param {Array<Object>} spokes - From `lacing`.
	 * @param {number} tension - Tension of the tighter flange's spokes before any load, N.
	 */
	constructor( spokes, tension = 1000 ) {

		const n = spokes.length, dof = n * 6;
		this.spokes = spokes;
		this.count = n;
		this.section = rimSection();
		this.radius = SEAT; // the ring is taken to run through the nipple seats, so that spokes and rim pull on the same points
		this.pretension = tension;
		this.rest = new Float64Array( n ); // tension before loading
		this.tension = new Float64Array( n ); // tension under the present load
		this.stiffness = new Float64Array( n );
		this.K = new Float64Array( dof * dof );
		this.f = new Float64Array( dof );
		this.u = new Float64Array( dof );
		this.build();

	}

	/** Assembles and factorises the stiffness matrix; call again after the spokes have been moved. */
	build() {

		const { spokes, count: n, K, section: sec } = this, dof = n * 6, R = this.radius;
		balancedTensions( spokes, this.pretension, this.rest );
		K.fill( 0 );

		// the rim: straight beam elements from node to node
		const kl = new Float64Array( 144 ), rot = [[ 0, 0, 0 ], [ 0, 0, 0 ], [ 0, 0, 1 ]];
		const L = 2 * R * Math.sin( Math.PI / n ), EA = E_ALLOY * sec.area, GJ = G_ALLOY * sec.torsion, EIz = E_ALLOY * sec.radial, EIy = E_ALLOY * sec.lateral;
		const put = ( a, b, v ) => {

			kl[ a * 12 + b ] = v;
			kl[ b * 12 + a ] = v;

		};

		put( 0, 0, EA / L );
		put( 0, 6, - EA / L );
		put( 6, 6, EA / L );
		put( 3, 3, GJ / L );
		put( 3, 9, - GJ / L );
		put( 9, 9, GJ / L );
		let a = 12 * EIz / L ** 3, b = 6 * EIz / L ** 2, c = 4 * EIz / L, d = 2 * EIz / L; // bending in the plane of the wheel
		put( 1, 1, a );
		put( 1, 5, b );
		put( 1, 7, - a );
		put( 1, 11, b );
		put( 5, 5, c );
		put( 5, 7, - b );
		put( 5, 11, d );
		put( 7, 7, a );
		put( 7, 11, - b );
		put( 11, 11, c );
		a = 12 * EIy / L ** 3; // bending out of it
		b = 6 * EIy / L ** 2;
		c = 4 * EIy / L;
		d = 2 * EIy / L;
		put( 2, 2, a );
		put( 2, 4, - b );
		put( 2, 8, - a );
		put( 2, 10, - b );
		put( 4, 4, c );
		put( 4, 8, b );
		put( 4, 10, d );
		put( 8, 8, a );
		put( 8, 10, b );
		put( 10, 10, c );

		// The spokes squeeze the rim, and a squeezed beam is easier to bend: without this the ring
		// would also resist being turned as a whole, which only the spokes can do.
		let squeeze = 0;
		for ( let i = 0; i < n; i ++ ) squeeze += this.rest[ i ] * ( spokes[ i ].dir[ 0 ] * Math.cos( spokes[ i ].angle ) + spokes[ i ].dir[ 1 ] * Math.sin( spokes[ i ].angle ) );
		const P = - squeeze / TAU / L, add = ( a, b, v ) => {

			kl[ a * 12 + b ] += v;
			if ( a !== b ) kl[ b * 12 + a ] += v;

		};

		for ( const [ v0, t0, v1, t1, sign ] of [[ 1, 5, 7, 11, 1 ], [ 2, 4, 8, 10, - 1 ]] ) {

			add( v0, v0, P * 1.2 );
			add( v0, t0, sign * P * L / 10 );
			add( v0, v1, - P * 1.2 );
			add( v0, t1, sign * P * L / 10 );
			add( t0, t0, P * L * L * 2 / 15 );
			add( t0, v1, - sign * P * L / 10 );
			add( t0, t1, - P * L * L / 30 );
			add( v1, v1, P * 1.2 );
			add( v1, t1, - sign * P * L / 10 );
			add( t1, t1, P * L * L * 2 / 15 );

		}

		for ( let i = 0; i < n; i ++ ) {

			const j = ( i + 1 ) % n, a0 = i * TAU / n, a1 = ( i + 1 ) * TAU / n;
			const x = ( Math.cos( a1 ) - Math.cos( a0 ) ) * R / L, y = ( Math.sin( a1 ) - Math.sin( a0 ) ) * R / L;
			rot[ 0 ][ 0 ] = x; // along the element
			rot[ 0 ][ 1 ] = y;
			rot[ 1 ][ 0 ] = - y; // across it, in the plane of the wheel
			rot[ 1 ][ 1 ] = x;
			for ( let p = 0; p < 4; p ++ ) for ( let q = 0; q < 4; q ++ ) {

				const row = ( p < 2 ? i : j ) * 6 + ( p % 2 ) * 3, col = ( q < 2 ? i : j ) * 6 + ( q % 2 ) * 3;
				for ( let g = 0; g < 3; g ++ ) for ( let h = 0; h < 3; h ++ ) {

					let v = 0;
					for ( let s = 0; s < 3; s ++ ) for ( let t = 0; t < 3; t ++ ) v += rot[ s ][ g ] * kl[ ( p * 3 + s ) * 12 + q * 3 + t ] * rot[ t ][ h ];
					K[ ( row + g ) * dof + col + h ] += v;

				}

			}

		}

		// the spokes: stiff along their length, and across it only as stiff as their tension makes them
		for ( let i = 0; i < n; i ++ ) {

			const s = spokes[ i ], k = this.stiffness[ i ] = spokeStiffness( s.length ), across = this.rest[ i ] / s.length;
			for ( let g = 0; g < 3; g ++ ) for ( let h = 0; h < 3; h ++ ) K[ ( i * 6 + g ) * dof + i * 6 + h ] += ( k - across ) * s.dir[ g ] * s.dir[ h ] + ( g === h ? across : 0 );

		}

		// Cholesky factor, kept in the lower triangle
		for ( let j = 0; j < dof; j ++ ) {

			let s = K[ j * dof + j ];
			for ( let k = 0; k < j; k ++ ) s -= K[ j * dof + k ] ** 2;
			const diagonal = K[ j * dof + j ] = Math.sqrt( s );
			for ( let i = j + 1; i < dof; i ++ ) {

				let t = K[ i * dof + j ];
				for ( let k = 0; k < j; k ++ ) t -= K[ i * dof + k ] * K[ j * dof + k ];
				K[ i * dof + j ] = t / diagonal;

			}

		}

		this.clear();
		return this;

	}

	/** Takes every load off the rim. */
	clear() {

		this.f.fill( 0 );
		this.u.fill( 0 );
		this.tension.set( this.rest );
		return this;

	}

	/**
	 * Adds the push of the ground on the rim, spread over the length of the tyre's contact patch.
	 *
	 * @param {number} angle - Where on the rim the wheel stands, radians from the first spoke's rim hole.
	 * @param {number} radial - Force towards the hub, N.
	 * @param {number} [tangential=0] - Force along the rim, positive towards larger angles.
	 * @param {number} [lateral=0] - Force along the axle.
	 * @param {number} [spread=45] - Half the length the force is spread over, mm.
	 * @return {WheelFrame}
	 */
	load( angle, radial, tangential = 0, lateral = 0, spread = 45 ) {

		const n = this.count, c = Math.cos( angle ), s = Math.sin( angle ), fx = - radial * c - tangential * s, fy = - radial * s + tangential * c;
		for ( let m = - 3; m <= 3; m ++ ) {

			const weight = Math.cos( m * Math.PI / 8 ) ** 2 / 4, at = ( ( angle + m / 3 * spread / this.radius ) / TAU % 1 + 1 ) % 1 * n;
			const i = Math.floor( at ) % n, j = ( i + 1 ) % n, w = at - Math.floor( at );
			this.f[ i * 6 ] += fx * weight * ( 1 - w );
			this.f[ i * 6 + 1 ] += fy * weight * ( 1 - w );
			this.f[ i * 6 + 2 ] += lateral * weight * ( 1 - w );
			this.f[ j * 6 ] += fx * weight * w;
			this.f[ j * 6 + 1 ] += fy * weight * w;
			this.f[ j * 6 + 2 ] += lateral * weight * w;

		}

		return this;

	}

	/** Finds the rim's displacements under the loads added so far, and the tension of every spoke. */
	solve() {

		const { K, f, u, count: n } = this, dof = n * 6;
		for ( let i = 0; i < dof; i ++ ) {

			let s = f[ i ];
			for ( let k = 0; k < i; k ++ ) s -= K[ i * dof + k ] * u[ k ];
			u[ i ] = s / K[ i * dof + i ];

		}

		for ( let i = dof - 1; i >= 0; i -- ) {

			let s = u[ i ];
			for ( let k = i + 1; k < dof; k ++ ) s -= K[ k * dof + i ] * u[ k ];
			u[ i ] = s / K[ i * dof + i ];

		}

		// The true change of length of every spoke, with the turning of the rim as a whole taken as
		// a turning and not as a straight step, so that a spoke swung aside by a twisting hub is seen to stretch.
		const turn = this.windUp(), co = Math.cos( turn ), si = Math.sin( turn );
		for ( let i = 0; i < n; i ++ ) {

			const s = this.spokes[ i ], px = s.rim[ 0 ], py = s.rim[ 1 ];
			const x = px * co - py * si + u[ i * 6 ] + turn * py - s.hub[ 0 ], y = px * si + py * co + u[ i * 6 + 1 ] - turn * px - s.hub[ 1 ], z = s.rim[ 2 ] + u[ i * 6 + 2 ] - s.hub[ 2 ];
			this.tension[ i ] = this.rest[ i ] + this.stiffness[ i ] * ( Math.hypot( x, y, z ) - s.length );

		}

		return this;

	}

	/**
	 * Displacement of the rim at an angle, between the nodes on either side of it.
	 *
	 * @param {number} angle - Radians.
	 * @param {Array<number>} out - Receives the displacement along x, y and the axle, and the rim's twist about its own length.
	 * @return {Array<number>}
	 */
	at( angle, out ) {

		const n = this.count, t = ( angle / TAU % 1 + 1 ) % 1 * n, i = Math.floor( t ) % n, j = ( i + 1 ) % n, w = t - Math.floor( t ), u = this.u;
		for ( let c = 0; c < 3; c ++ ) out[ c ] = u[ i * 6 + c ] * ( 1 - w ) + u[ j * 6 + c ] * w;
		const rx = u[ i * 6 + 3 ] * ( 1 - w ) + u[ j * 6 + 3 ] * w, ry = u[ i * 6 + 4 ] * ( 1 - w ) + u[ j * 6 + 4 ] * w;
		out[ 3 ] = - rx * Math.sin( angle ) + ry * Math.cos( angle );
		return out;

	}

	/** How far the rim as a whole has turned about the axle relative to the hub, radians. */
	windUp() {

		let sum = 0;
		for ( let i = 0; i < this.count; i ++ ) sum += - Math.sin( this.spokes[ i ].angle ) * this.u[ i * 6 ] + Math.cos( this.spokes[ i ].angle ) * this.u[ i * 6 + 1 ];
		return sum / this.count / this.radius;

	}

}

/**
 * How far a hub turns inside a rim that is held still when a torque is put on it, found from the
 * true length and line of every spoke at each trial angle.
 *
 * @param {Array<Object>} spokes - From `lacing`.
 * @param {Float64Array} rest - Tension of each spoke before the torque, N.
 * @param {number} torque - N mm.
 * @param {Float64Array} tension - Receives the tension of each spoke.
 * @return {number} Radians.
 */
export function hubTwist( spokes, rest, torque, tension ) {

	let lo = 0, hi = 0.7;
	for ( let i = 0; i < 42; i ++ ) {

		const phi = i < 41 ? ( lo + hi ) / 2 : lo, co = Math.cos( phi ), si = Math.sin( phi );
		let back = 0;
		for ( const s of spokes ) {

			const hx = s.hub[ 0 ] * co - s.hub[ 1 ] * si, hy = s.hub[ 0 ] * si + s.hub[ 1 ] * co, vx = s.rim[ 0 ] - hx, vy = s.rim[ 1 ] - hy, l = Math.hypot( vx, vy, s.rim[ 2 ] - s.hub[ 2 ] );
			const t = tension[ s.j ] = Math.max( 0, rest[ s.j ] + spokeStiffness( s.length ) * ( l - s.length ) );
			back += t * ( hx * vy - hy * vx ) / l;

		}

		if ( torque + back > 0 ) lo = phi;
		else hi = phi;

	}

	return lo;

}
