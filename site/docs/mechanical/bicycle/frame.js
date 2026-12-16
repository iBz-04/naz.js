// The frame: why bars joined into triangles are stiff, why a tube resists bending far better than
// a rod of the same weight, and what stresses the tubes of a bicycle frame carry under a rider.
import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, Group, Matrix4, Mesh, Quaternion, ShaderMaterial, Shape, Vector3 } from 'naz.js';
import { LineSegments2 } from 'naz.js/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'naz.js/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'naz.js/addons/lines/LineMaterial.js';
import { mergeGeometries } from 'naz.js/addons/utils/BufferGeometryUtils.js';
import {
	Figure, Handle, HeadlightMaterial, getStage, parts, palette, withAlpha, shade, label, labelSize, font, line, circle, arrowPath, drawHandle,
	silhouette, tint, smoothstep, clamp, lerp
} from 'naz.js/explain';
import { stage, part } from '../../common.js';

const DEG = Math.PI / 180, TAU = Math.PI * 2;
const STEEL_E = 200e9, STEEL_G = 80e9, STEEL_DENSITY = 7850; // Pa, Pa, kg/m³
const GRAVITY = 9.81;
const GHOST = '#D4D4D4', GHOST_DARK = '#B4B4B4', INK = '#5A5A5A', NEUTRAL = '#D8D8D8';

// --- a plane frame solved by the direct stiffness method ------------------------------------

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
class FrameSolver {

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

// --- colour for stress ----------------------------------------------------------------------

const LUT_SIZE = 255; // odd, so that zero stress has an entry of its own

/** One channel of a display colour as the linear value a shader works in. */
const toLinear = ( v ) => v <= 0.04045 ? v / 12.92 : Math.pow( ( v + 0.055 ) / 1.055, 2.4 );

/**
 * A display colour as linear red, green and blue.
 *
 * @param {string} hex - '#RRGGBB'.
 * @param {Array<number>|Float32Array} [out]
 * @param {number} [offset=0]
 * @return {Array<number>|Float32Array} `out`.
 */
function linear( hex, out = [ 0, 0, 0 ], offset = 0 ) {

	const n = parseInt( hex.slice( 1 ), 16 );
	out[ offset ] = toLinear( ( ( n >> 16 ) & 255 ) / 255 );
	out[ offset + 1 ] = toLinear( ( ( n >> 8 ) & 255 ) / 255 );
	out[ offset + 2 ] = toLinear( ( n & 255 ) / 255 );
	return out;

}

/** Mixes two '#RRGGBB' colours in display space. */
function mix( a, b, t ) {

	const p = parseInt( a.slice( 1 ), 16 ), q = parseInt( b.slice( 1 ), 16 );
	const c = ( s ) => Math.round( lerp( ( p >> s ) & 255, ( q >> s ) & 255, t ) ).toString( 16 ).padStart( 2, '0' );
	return '#' + c( 16 ) + c( 8 ) + c( 0 );

}

/**
 * The colour that stands for a stress: grey where there is none, towards one colour as the
 * metal is squeezed and towards another as it is stretched.
 *
 * @param {number} v - Stress as a fraction of the scale, - 1 (compression) to 1 (tension).
 * @return {string} '#RRGGBB'.
 */
function stressColor( v ) {

	const P = palette(), t = Math.pow( Math.min( 1, Math.abs( v ) ), 0.75 );
	return mix( NEUTRAL, v < 0 ? P.c3 : P.c1, t );

}

let _lut = null;

/** The stress colours as a table of linear values for the tubes' vertex colours. */
function stressLut() {

	if ( _lut ) return _lut;
	_lut = new Float32Array( LUT_SIZE * 3 );
	for ( let i = 0; i < LUT_SIZE; i ++ ) linear( stressColor( i / ( LUT_SIZE - 1 ) * 2 - 1 ), _lut, i * 3 );
	return _lut;

}

// --- members drawn as solids that can bend ------------------------------------------------------

let _tubeMaterial = null;

/** Flat shading lit from the viewer, like the rest of the parts, with a colour of its own at every vertex. */
function tubeMaterial() {

	if ( _tubeMaterial ) return _tubeMaterial;
	_tubeMaterial = new ShaderMaterial( {
		uniforms: { strength: { value: 0.3 } },
		vertexShader: /* glsl */`
			attribute vec3 tint;
			varying vec3 vTint;
			varying vec3 vNormalV;
			void main() {
				vTint = tint;
				vNormalV = normalize( normalMatrix * normal );
				gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
			}`,
		fragmentShader: /* glsl */`
			uniform float strength;
			varying vec3 vTint;
			varying vec3 vNormalV;
			void main() {
				float nz = abs( normalize( vNormalV ).z );
				float shade = 1.0 - strength * ( 1.0 - nz );
				gl_FragColor = vec4( vTint * pow( shade, 2.2 ), 1.0 );
				#include <colorspace_fragment>
			}`
	} );
	return _tubeMaterial;

}

/**
 * The outline of a cross-section as points on a closed loop, with the direction the wall faces at each.
 *
 * @typedef {Object} Section
 * @property {number} count
 * @property {Float32Array} u - Across the bending axis, - 1 to 1.
 * @property {Float32Array} v - Along the bending axis, - 1 to 1.
 * @property {Float32Array} nu - Normal.
 * @property {Float32Array} nv
 * @property {Array<number>} corners - Points where the wall turns a hard corner.
 */

/**
 * @param {number} [count=24]
 * @return {Section} A circle.
 */
function roundSection( count = 24 ) {

	const u = new Float32Array( count ), v = new Float32Array( count );
	for ( let k = 0; k < count; k ++ ) {

		u[ k ] = Math.cos( k / count * TAU );
		v[ k ] = Math.sin( k / count * TAU );

	}

	return { count, u, v, nu: u, nv: v, corners: [] };

}

/** @return {Section} A rectangle, with two points at each corner so that its faces shade flat. */
function boxSection() {

	return {
		count: 8,
		u: new Float32Array( [ 1, 1, 1, - 1, - 1, - 1, - 1, 1 ] ),
		v: new Float32Array( [ - 1, 1, 1, 1, 1, - 1, - 1, - 1 ] ),
		nu: new Float32Array( [ 1, 1, 0, 0, - 1, - 1, 0, 0 ] ),
		nv: new Float32Array( [ 0, 0, 1, 1, 0, 0, - 1, - 1 ] ),
		corners: [ 0, 2, 4, 6 ]
	};

}

const ROUND = /*@__PURE__*/ roundSection( 24 ), ROUND_FINE = /*@__PURE__*/ roundSection( 40 ), BOX = /*@__PURE__*/ boxSection();

/**
 * A solid or hollow member swept along a line of rings, rebuilt in place whenever the line
 * bends: a tube of a frame, a rod, a slab. Fill the per-ring arrays (centre `px py pz`, the two
 * axes of the section `nx ny nz` and `bx by bz`, its half sizes `a` and `b` along them, and the
 * stress `s0 + s1 u` across it as a fraction of the colour scale), then call `update`.
 */
class Sweep {

	/**
	 * @param {number} rings
	 * @param {Section} section
	 * @param {Object} [o]
	 * @param {boolean} [o.hollow=false] - Give it a bore, sized by `bore` as a fraction of the outside.
	 * @param {boolean} [o.ink=true] - Draw the rims of its ends and its hard corners.
	 * @param {string} [o.line] - Outline colour.
	 */
	constructor( rings, section, { hollow = false, ink = true, line: lineColor = INK } = {} ) {

		const K = section.count, wall = rings * K, cap = hollow ? 2 * K : K + 1, count = wall * ( hollow ? 2 : 1 ) + 2 * cap;
		this.rings = rings;
		this.section = section;
		this.hollow = hollow;
		this.bore = 0.8;
		this.stripe = 0; // paint a line along the member every so many points round its section, to show twist
		this.stripeColor = [ 0, 0, 0 ];
		for ( const key of [ 'px', 'py', 'pz', 'nx', 'ny', 'nz', 'bx', 'by', 'bz', 'a', 'b', 's0', 's1' ] ) this[ key ] = new Float32Array( rings );
		this.nx.fill( 1 );
		this.bz.fill( 1 );

		const index = [];
		for ( let i = 0; i < rings - 1; i ++ ) for ( let k = 0; k < K; k ++ ) {

			const k1 = ( k + 1 ) % K, p = i * K + k, q = i * K + k1, r = p + K, s = q + K;
			index.push( p, q, r, q, s, r );
			if ( hollow ) index.push( wall + p, wall + r, wall + q, wall + q, wall + r, wall + s );

		}

		this._cap0 = wall * ( hollow ? 2 : 1 );
		this._cap1 = this._cap0 + cap;
		for ( let k = 0; k < K; k ++ ) {

			const k1 = ( k + 1 ) % K, c0 = this._cap0, c1 = this._cap1;
			if ( hollow ) index.push( c0 + k, c0 + K + k, c0 + k1, c0 + k1, c0 + K + k, c0 + K + k1, c1 + k, c1 + k1, c1 + K + k, c1 + k1, c1 + K + k1, c1 + K + k );
			else index.push( c0 + K, c0 + k1, c0 + k, c1 + K, c1 + k, c1 + k1 );

		}

		const g = this.geometry = new BufferGeometry();
		this.position = new Float32Array( count * 3 );
		this.normal = new Float32Array( count * 3 );
		this.tint = new Float32Array( count * 3 );
		g.setAttribute( 'position', new BufferAttribute( this.position, 3 ) );
		g.setAttribute( 'normal', new BufferAttribute( this.normal, 3 ) );
		g.setAttribute( 'tint', new BufferAttribute( this.tint, 3 ) );
		g.setIndex( index );
		g.userData.creased = true; // the outline is pushed out along these normals as they are

		this.mesh = new Mesh( g, tubeMaterial() );
		this.mesh.frustumCulled = false;
		const hull = silhouette( g, { color: tint( lineColor, 1 ) } );
		hull.frustumCulled = false;
		this.mesh.add( hull );

		this._ink = null;
		if ( ink ) {

			const segments = 2 * K * ( hollow ? 2 : 1 ) + section.corners.length * ( rings - 1 );
			this._ink = new Float32Array( segments * 6 );
			const lg = new LineSegmentsGeometry();
			lg.setPositions( this._ink );
			const lines = new LineSegments2( lg, new LineMaterial( {
				color: tint( lineColor, 1 ), linewidth: 1.2 * getStage().pixelRatio, worldUnits: false, polygonOffset: true, polygonOffsetFactor: - 1, polygonOffsetUnits: - 2
			} ) );
			lines.frustumCulled = false;
			lines.renderOrder = 1;
			this._inkBuffer = lg.attributes.instanceStart.data;
			this.mesh.add( lines );

		}

	}

	/**
	 * Rebuilds the solid from the per-ring arrays.
	 *
	 * @param {Float32Array|Array<number>} color - A stress table from `stressLut`, or one linear colour for the whole member.
	 */
	update( color ) {

		const { rings, section, hollow, position: P, normal: N, tint: C, bore } = this, K = section.count, plain = color.length === 3;
		const wall = rings * K;
		for ( let i = 0; i < rings; i ++ ) {

			const px = this.px[ i ], py = this.py[ i ], pz = this.pz[ i ], nx = this.nx[ i ], ny = this.ny[ i ], nz = this.nz[ i ];
			const bx = this.bx[ i ], by = this.by[ i ], bz = this.bz[ i ], a = this.a[ i ], b = this.b[ i ], s0 = this.s0[ i ], s1 = this.s1[ i ];
			const end = i === 0 ? this._cap0 : i === rings - 1 ? this._cap1 : - 1, sign = i === 0 ? - 1 : 1;
			const tx = ( ny * bz - nz * by ) * sign, ty = ( nz * bx - nx * bz ) * sign, tz = ( nx * by - ny * bx ) * sign; // out of the end
			for ( let k = 0; k < K; k ++ ) {

				const u = section.u[ k ], v = section.v[ k ], nu = section.nu[ k ], nv = section.nv[ k ];
				const ox = a * u * nx + b * v * bx, oy = a * u * ny + b * v * by, oz = a * u * nz + b * v * bz;
				const mx = nu * nx + nv * bx, my = nu * ny + nv * by, mz = nu * nz + nv * bz;
				const striped = this.stripe > 0 && k % this.stripe < this.stripe * 0.3, dark = 1;
				let o = ( i * K + k ) * 3;
				P[ o ] = px + ox;
				P[ o + 1 ] = py + oy;
				P[ o + 2 ] = pz + oz;
				N[ o ] = mx;
				N[ o + 1 ] = my;
				N[ o + 2 ] = mz;
				paint( C, o, striped ? this.stripeColor : color, plain, s0 + s1 * u, dark );
				if ( hollow ) {

					o += wall * 3;
					P[ o ] = px + ox * bore;
					P[ o + 1 ] = py + oy * bore;
					P[ o + 2 ] = pz + oz * bore;
					N[ o ] = - mx;
					N[ o + 1 ] = - my;
					N[ o + 2 ] = - mz;
					paint( C, o, color, plain, s0 + s1 * u * bore, 0.8 );

				}

				if ( end < 0 ) continue;
				o = ( end + k ) * 3;
				P[ o ] = px + ox;
				P[ o + 1 ] = py + oy;
				P[ o + 2 ] = pz + oz;
				N[ o ] = tx;
				N[ o + 1 ] = ty;
				N[ o + 2 ] = tz;
				paint( C, o, color, plain, s0 + s1 * u, 1 );
				if ( hollow ) {

					o += K * 3;
					P[ o ] = px + ox * bore;
					P[ o + 1 ] = py + oy * bore;
					P[ o + 2 ] = pz + oz * bore;
					N[ o ] = tx;
					N[ o + 1 ] = ty;
					N[ o + 2 ] = tz;
					paint( C, o, color, plain, s0 + s1 * u * bore, 1 );

				}

			}

			if ( end >= 0 && ! hollow ) {

				const o = ( end + K ) * 3;
				P[ o ] = px;
				P[ o + 1 ] = py;
				P[ o + 2 ] = pz;
				N[ o ] = tx;
				N[ o + 1 ] = ty;
				N[ o + 2 ] = tz;
				paint( C, o, color, plain, s0, 1 );

			}

		}

		const g = this.geometry;
		g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = g.attributes.tint.needsUpdate = true;
		if ( this._ink ) this._drawInk();

	}

	/** Lines round the rims of both ends and along the hard corners, taken from the wall just built. */
	_drawInk() {

		const { rings, section, hollow, position: P, _ink: L } = this, K = section.count, wall = rings * K;
		let n = 0;
		const segment = ( p, q ) => {

			L[ n ++ ] = P[ p * 3 ];
			L[ n ++ ] = P[ p * 3 + 1 ];
			L[ n ++ ] = P[ p * 3 + 2 ];
			L[ n ++ ] = P[ q * 3 ];
			L[ n ++ ] = P[ q * 3 + 1 ];
			L[ n ++ ] = P[ q * 3 + 2 ];

		};

		for ( let side = 0; side < ( hollow ? 2 : 1 ); side ++ ) for ( let k = 0; k < K; k ++ ) {

			const k1 = ( k + 1 ) % K, base = side * wall;
			segment( base + k, base + k1 );
			segment( base + ( rings - 1 ) * K + k, base + ( rings - 1 ) * K + k1 );

		}

		for ( const c of section.corners ) for ( let i = 0; i < rings - 1; i ++ ) segment( i * K + c, ( i + 1 ) * K + c );
		this._inkBuffer.needsUpdate = true;

	}

}

/** Writes the colour of one vertex: the member's own, or the one its stress looks up. */
function paint( C, o, color, plain, stress, dark ) {

	const i = plain ? 0 : Math.round( ( clamp( stress, - 1, 1 ) + 1 ) * 0.5 * ( LUT_SIZE - 1 ) ) * 3;
	C[ o ] = color[ i ] * dark;
	C[ o + 1 ] = color[ i + 1 ] * dark;
	C[ o + 2 ] = color[ i + 2 ] * dark;

}

/**
 * Lays the rings of a sweep along a straight or gently curved line from the centres already in
 * `px py pz`: each ring is squared to the line, with its first axis in the plane of the drawing.
 *
 * @param {Sweep} sweep
 */
function squareRings( sweep ) {

	const n = sweep.rings;
	for ( let i = 0; i < n; i ++ ) {

		const p = Math.max( 0, i - 1 ), q = Math.min( n - 1, i + 1 );
		let tx = sweep.px[ q ] - sweep.px[ p ], ty = sweep.py[ q ] - sweep.py[ p ], tz = sweep.pz[ q ] - sweep.pz[ p ];
		const l = Math.hypot( tx, ty, tz ) || 1;
		tx /= l;
		ty /= l;
		tz /= l;
		const h = Math.hypot( tx, ty ) || 1;
		sweep.nx[ i ] = - ty / h;
		sweep.ny[ i ] = tx / h;
		sweep.nz[ i ] = 0;
		sweep.bx[ i ] = - tz * tx / h;
		sweep.by[ i ] = - tz * ty / h;
		sweep.bz[ i ] = h;

	}

}

// --- shapes for the parts that do not bend ---------------------------------------------------------

/**
 * The outline of two discs and the straight sides that join them: a link, a crank arm, a tab.
 *
 * @param {number} x0
 * @param {number} y0
 * @param {number} r0
 * @param {number} x1
 * @param {number} y1
 * @param {number} r1
 * @return {Shape}
 */
function linkShape( x0, y0, r0, x1, y1, r1 ) {

	const d = Math.hypot( x1 - x0, y1 - y0 ), phi = Math.atan2( y1 - y0, x1 - x0 ), beta = Math.asin( clamp( ( r0 - r1 ) / d, - 1, 1 ) );
	const s = new Shape();
	s.absarc( x0, y0, r0, phi + Math.PI / 2 - beta, phi + Math.PI * 1.5 + beta, false );
	s.absarc( x1, y1, r1, phi - Math.PI / 2 + beta, phi + Math.PI / 2 - beta, false );
	s.closePath();
	return s;

}

/**
 * A round tube or rod along a fixed curve in space, as a solid for `part`.
 *
 * @param {function(number, Vector3):Vector3} at - The centre line, for 0 to 1.
 * @param {number} radius
 * @param {number} [rings=48]
 * @param {number} [sides=16]
 * @return {BufferGeometry}
 */
function curveTube( at, radius, rings = 48, sides = 16 ) {

	const p = new Vector3(), q = new Vector3(), t = new Vector3(), n = new Vector3( 0, 1, 0 ), b = new Vector3();
	const position = [], index = [];
	for ( let i = 0; i < rings; i ++ ) {

		const s = i / ( rings - 1 );
		at( Math.max( 0, s - 1e-3 ), p );
		at( Math.min( 1, s + 1e-3 ), q );
		t.subVectors( q, p ).normalize();
		at( s, p );
		// carry the last ring's axis along, so that the tube does not twist on its way
		n.addScaledVector( t, - n.dot( t ) );
		if ( n.lengthSq() < 1e-6 ) n.set( 1, 0, 0 ).addScaledVector( t, - t.x );
		n.normalize();
		b.crossVectors( t, n );
		for ( let k = 0; k < sides; k ++ ) {

			const c = Math.cos( k / sides * TAU ) * radius, d = Math.sin( k / sides * TAU ) * radius;
			position.push( p.x + n.x * c + b.x * d, p.y + n.y * c + b.y * d, p.z + n.z * c + b.z * d );

		}

		if ( i > 0 ) for ( let k = 0; k < sides; k ++ ) {

			const k1 = ( k + 1 ) % sides, a0 = ( i - 1 ) * sides + k, a1 = ( i - 1 ) * sides + k1, b0 = a0 + sides, b1 = a1 + sides;
			index.push( a0, a1, b0, a1, b1, b0 );

		}

	}

	// closed with a flat disc at each end
	const first = position.length / 3;
	at( 0, p );
	position.push( p.x, p.y, p.z );
	at( 1, p );
	position.push( p.x, p.y, p.z );
	for ( let k = 0; k < sides; k ++ ) {

		const k1 = ( k + 1 ) % sides, o = ( rings - 1 ) * sides;
		index.push( first, k1, k, first + 1, o + k, o + k1 );

	}

	const g = new BufferGeometry();
	g.setAttribute( 'position', new BufferAttribute( new Float32Array( position ), 3 ) );
	g.setIndex( index );
	return parts.finish( g );

}

/**
 * Sets the colour of a part made with `part`, and of its outline.
 *
 * @param {Mesh} mesh
 * @param {string} color - '#RRGGBB'.
 */
function recolor( mesh, color ) {

	if ( mesh.userData.shown === color ) return;
	mesh.userData.shown = color;
	mesh.material.color.set( color );
	_ink.set( color ).convertLinearToSRGB().multiplyScalar( 0.6 ).convertSRGBToLinear();
	for ( const child of mesh.children ) {

		if ( child.material.isLineMaterial ) child.material.color.copy( _ink );
		else if ( child.material.uniforms && child.material.uniforms.color ) child.material.uniforms.color.value.copy( _ink );

	}

}

const _ink = /*@__PURE__*/ new Color();
const _v = /*@__PURE__*/ new Vector3();

/**
 * Where a point of an object lands on a figure, in CSS pixels, without making anything new.
 *
 * @param {{width: number, height: number}} f
 * @param {Object3D} object
 * @param {Camera} camera
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {{x: number, y: number}} out
 * @return {Object} `out`.
 */
function toScreen( f, object, camera, x, y, z, out ) {

	object.localToWorld( _v.set( x, y, z ) ).project( camera );
	out.x = ( _v.x * 0.5 + 0.5 ) * f.width;
	out.y = ( - _v.y * 0.5 + 0.5 ) * f.height;
	return out;

}

// --- the bicycle, in millimetres: x forwards, y up, with the bottom bracket at the origin ---------------

const HEAD_ANGLE = 73 * DEG, SEAT_ANGLE = 73.5 * DEG, WHEEL_RADIUS = 340, AXLE_HEIGHT = 70, RAKE = 45;
const AX = /*@__PURE__*/ Math.cos( HEAD_ANGLE ), AY = /*@__PURE__*/ - Math.sin( HEAD_ANGLE ); // the steering axis, pointing down and forwards
const REAR_HALF = 67.5, FRONT_HALF = 52.5; // from the middle of the bicycle to the middle of each dropout

/**
 * The joints of a classic steel road frame: rear axle R, bottom bracket B, seat cluster S, saddle
 * clamp P, the top and down tubes' ends on the head tube T and D, the head tube's own ends U and
 * C (where the fork crown sits), the handlebar clamp H and the front axle F, with two points K1
 * and K2 along the curve of the fork.
 *
 * @return {Object<string, Array<number>>}
 */
function frameNodes() {

	const S = [ - 540 * Math.cos( SEAT_ANGLE ), 540 * Math.sin( SEAT_ANGLE ) ];
	const T = [ S[ 0 ] + 550, S[ 1 ] ], D = [ T[ 0 ] + 100 * AX, T[ 1 ] + 100 * AY ], C = [ D[ 0 ] + 25 * AX, D[ 1 ] + 25 * AY ], U = [ T[ 0 ] - 25 * AX, T[ 1 ] - 25 * AY ];
	const nodes = {
		R: [ - Math.sqrt( 410 * 410 - AXLE_HEIGHT * AXLE_HEIGHT ), AXLE_HEIGHT ],
		B: [ 0, 0 ],
		S,
		P: [ S[ 0 ] - 170 * Math.cos( SEAT_ANGLE ), S[ 1 ] + 170 * Math.sin( SEAT_ANGLE ) ],
		T, D, U, C,
		H: [ U[ 0 ] - 45 * AX, U[ 1 ] - 45 * AY ]
	};
	const p = [ 0, 0 ];
	for ( const [ name, s ] of [[ 'K1', FORK_KNOTS[ 1 ] ], [ 'K2', FORK_KNOTS[ 2 ] ], [ 'F', 1 ]] ) nodes[ name ] = forkCurve( nodes, s, p ).slice();
	return nodes;

}

const FORK_KNOTS = [ 0, 0.45, 0.72, 1 ];

/**
 * The centre line of a fork blade: straight down the steering axis from the crown, then curving
 * forwards to the axle by the fork's rake.
 *
 * @param {Object<string, Array<number>>} nodes
 * @param {number} s - 0 at the crown, 1 at the axle.
 * @param {Array<number>} out
 * @return {Array<number>} `out`.
 */
function forkCurve( nodes, s, out ) {

	const C = nodes.C, d = ( C[ 1 ] + AX * RAKE - AXLE_HEIGHT ) / - AY, fx = C[ 0 ] + AX * d - AY * RAKE;
	if ( s <= 0.45 ) {

		out[ 0 ] = C[ 0 ] + AX * d * 0.5 * s / 0.45;
		out[ 1 ] = C[ 1 ] + AY * d * 0.5 * s / 0.45;

	} else {

		const q = ( s - 0.45 ) / 0.55, a = ( 1 - q ) * ( 1 - q ), b = 2 * q * ( 1 - q ), c = q * q;
		out[ 0 ] = a * ( C[ 0 ] + AX * d * 0.5 ) + b * ( C[ 0 ] + AX * d * 0.9 ) + c * fx;
		out[ 1 ] = a * ( C[ 1 ] + AY * d * 0.5 ) + b * ( C[ 1 ] + AY * d * 0.9 ) + c * AXLE_HEIGHT;

	}

	return out;

}

/**
 * One tube of a frame, or a pair of them side by side.
 *
 * @typedef {Object} Tube
 * @property {string} id
 * @property {Array<string>} path - The joints it runs through; it is one beam between each two.
 * @property {Array<number>} r - Outside radius at its start and end, mm.
 * @property {number} wall - Wall thickness, mm.
 * @property {Array<number>} [z] - Distance from the middle plane at its start and end, for a pair.
 * @property {boolean} [pair] - Two tubes, one each side of the wheel.
 * @property {Array<number>} [ext] - How far it runs on past its first and last joint, mm; negative stops it short.
 * @property {Array<boolean>} [dome] - Close an end with a rounded tip.
 * @property {boolean} [ghost] - Not part of the frame itself: drawn grey and left out of its mass.
 * @property {boolean} [fork] - Part of the fork: coloured with the frame but left out of its mass.
 * @property {Function} [curve] - Centre line, where it is not straight.
 * @property {Array<number>} [knots] - Where its joints lie along that curve.
 */

/** @return {Array<Tube>} The tubes of the fork, the seat post and the steerer, which every frame here shares. */
const forkTubes = () => [
	{ id: 'head', path: [ 'U', 'T', 'D', 'C' ], r: [ 17, 17 ], wall: 2.6, lightWall: 1.1 },
	{ id: 'fork', path: [ 'C', 'K1', 'K2', 'F' ], r: [ 14, 8 ], wall: 1.3, z: [ FRONT_HALF, FRONT_HALF ], pair: true, ext: [ 0, - 18 ], dome: [ false, true ], fork: true, curve: forkCurve, knots: FORK_KNOTS },
	{ id: 'post', path: [ 'S', 'P' ], r: [ 13.2, 13.2 ], wall: 2.2, ghost: true },
	{ id: 'steerer', path: [ 'H', 'U' ], r: [ 13, 13 ], wall: 2, ghost: true }
];

/** @return {Array<Tube>} The classic diamond: two triangles that share the seat tube. */
const diamondTubes = () => [
	{ id: 'seat', path: [ 'B', 'S' ], r: [ 14.3, 14.3 ], wall: 0.9, ext: [ 0, 22 ] },
	{ id: 'top', path: [ 'T', 'S' ], r: [ 12.7, 12.7 ], wall: 0.9 },
	{ id: 'down', path: [ 'D', 'B' ], r: [ 14.3, 14.3 ], wall: 0.9 },
	{ id: 'seatstay', path: [ 'S', 'R' ], r: [ 7.5, 6 ], wall: 0.8, z: [ 15, REAR_HALF ], pair: true, ext: [ 8, - 26 ], dome: [ true, true ] },
	{ id: 'chainstay', path: [ 'B', 'R' ], r: [ 11, 7 ], wall: 0.9, z: [ 27, REAR_HALF ], pair: true, ext: [ 0, - 26 ], dome: [ false, true ] },
	...forkTubes()
];

const _cache = {};

/** Makes a shared geometry the first time it is asked for. */
const once = ( key, make ) => _cache[ key ] || ( _cache[ key ] = make() );

/**
 * A Catmull-Rom curve through points in space.
 *
 * @param {Array<Array<number>>} points
 * @param {number} s - 0 to 1.
 * @param {Vector3} out
 * @return {Vector3} `out`.
 */
function spline( points, s, out ) {

	const n = points.length - 1, f = clamp( s, 0, 1 ) * n, i = Math.min( n - 1, Math.floor( f ) ), t = f - i;
	const p0 = points[ Math.max( 0, i - 1 ) ], p1 = points[ i ], p2 = points[ i + 1 ], p3 = points[ Math.min( n, i + 2 ) ];
	const c = ( k ) => 0.5 * ( 2 * p1[ k ] + ( p2[ k ] - p0[ k ] ) * t + ( 2 * p0[ k ] - 5 * p1[ k ] + 4 * p2[ k ] - p3[ k ] ) * t * t + ( 3 * p1[ k ] - p0[ k ] - 3 * p2[ k ] + p3[ k ] ) * t * t * t );
	return out.set( c( 0 ), c( 1 ), c( 2 ) );

}

/** A solid of revolution about the z axis, from a profile of [ radius, z ] pairs. */
const turned = ( profile, segments = 72 ) => parts.revolve( profile, segments ).rotateX( Math.PI / 2 );

/**
 * A wheel with its tyre, rim, hub and thirty-two spokes laced three across.
 *
 * @param {number} half - Half the width of the hub over its locknuts, mm.
 * @return {Group}
 */
function wheel( half ) {

	const group = new Group(), flange = half - 24;
	const tyre = once( 'tyre', () => {

		const profile = [];
		for ( let i = 0; i <= 20; i ++ ) profile.push( [ WHEEL_RADIUS - 13 + 13 * Math.cos( ( i / 20 * 290 - 145 ) * DEG ), 13 * Math.sin( ( i / 20 * 290 - 145 ) * DEG ) ] );
		profile.push( profile[ 0 ] );
		return turned( profile, 96 );

	} );
	const rim = once( 'rim', () => turned( [[ 314, - 10 ], [ 314, 10 ], [ 307, 10 ], [ 300, 6.5 ], [ 300, - 6.5 ], [ 307, - 10 ], [ 314, - 10 ]], 96 ) );
	const hub = once( 'hub' + half, () => turned( [
		[ 0, - half ], [ 8, - half ], [ 8, - flange - 5 ], [ 21, - flange - 2 ], [ 21, - flange + 2 ], [ 12, - flange + 8 ],
		[ 12, flange - 8 ], [ 21, flange - 2 ], [ 21, flange + 2 ], [ 8, flange + 5 ], [ 8, half ], [ 0, half ]
	], 40 ) );
	const spokes = once( 'spokes' + half, () => {

		const all = [], y = new Vector3( 0, 1, 0 ), a = new Vector3(), b = new Vector3(), m = new Matrix4(), q = new Quaternion(), one = new Vector3( 1, 1, 1 );
		for ( let side = 0; side < 2; side ++ ) for ( let h = 0; h < 16; h ++ ) {

			const at = ( h + side * 0.5 ) * TAU / 16, to = at + ( h % 2 === 0 ? 3 : - 3 ) * TAU / 16;
			a.set( 19 * Math.cos( at ), 19 * Math.sin( at ), ( side ? 1 : - 1 ) * ( flange + ( h % 2 ? 2.5 : - 2.5 ) ) );
			b.set( 301 * Math.cos( to ), 301 * Math.sin( to ), 0 );
			const g = new CylinderGeometry( 1, 1, a.distanceTo( b ), 5, 1, true );
			q.setFromUnitVectors( y, _v.subVectors( b, a ).normalize() );
			g.applyMatrix4( m.compose( _v.addVectors( a, b ).multiplyScalar( 0.5 ), q, one ) );
			all.push( g );

		}

		return mergeGeometries( all );

	} );
	group.add( part( tyre, GHOST_DARK ), part( rim, GHOST ), part( hub, GHOST ), new Mesh( spokes, once( 'spokeMaterial', () => new HeadlightMaterial( { color: '#A8A8A8', cap: 'none' } ) ) ) );
	return group;

}

/** @return {Group} A saddle, with the clamp point of the seat post at its origin. */
function saddle() {

	const g = once( 'saddle', () => {

		const s = new Shape();
		s.moveTo( 150, - 14 );
		s.quadraticCurveTo( 162, 0, 150, 14 );
		s.bezierCurveTo( 60, 24, - 20, 70, - 90, 72 );
		s.bezierCurveTo( - 125, 72, - 132, 40, - 132, 0 );
		s.bezierCurveTo( - 132, - 40, - 125, - 72, - 90, - 72 );
		s.bezierCurveTo( - 20, - 70, 60, - 24, 150, - 14 );
		return parts.extrude( s, 30, { chamfer: 9 } ).rotateX( Math.PI / 2 ).translate( - 12, 22, 0 );

	} );
	const clamp_ = once( 'saddleClamp', () => turned( [[ 0, - 20 ], [ 9, - 20 ], [ 9, 20 ], [ 0, 20 ]], 24 ) );
	const group = new Group();
	group.add( part( g, GHOST_DARK ), part( clamp_, GHOST ) );
	return group;

}

const BAR_POINTS = /*@__PURE__*/ ( () => {

	const half = [[ 0, 0, 150 ], [ 12, 0, 185 ], [ 45, - 2, 200 ], [ 78, - 12, 200 ], [ 95, - 45, 200 ], [ 82, - 90, 200 ], [ 45, - 120, 200 ], [ 0, - 128, 200 ], [ - 45, - 128, 200 ]];
	return [ ...half.slice().reverse().map( ( [ x, y, z ] ) => [ x, y, - z ] ), [ 0, 0, - 75 ], [ 0, 0, 0 ], [ 0, 0, 75 ], ...half ];

} )();

/** @return {Group} Drop handlebars on their stem, with the top of the steerer at the origin. */
function handlebars() {

	const reach = 95, rise = 18;
	const bar = once( 'bar', () => curveTube( ( s, out ) => spline( BAR_POINTS, s, out ), 12, 140, 14 ).translate( reach, rise, 0 ) );
	const stem = once( 'stem', () => mergeGeometries( [
		curveTube( ( s, out ) => out.set( reach * s, rise * s, 0 ), 13, 2, 20 ),
		turned( [[ 0, - 21 ], [ 17, - 21 ], [ 17, 21 ], [ 0, 21 ]], 28 ).translate( reach, rise, 0 ),
		parts.revolve( [[ 0, - 22 ], [ 17.5, - 22 ], [ 17.5, 22 ], [ 0, 22 ]], 28 ).rotateZ( Math.atan2( AY, AX ) + Math.PI / 2 )
	] ) );
	const group = new Group();
	group.add( part( bar, GHOST_DARK ), part( stem, GHOST ) );
	return group;

}

/** @return {Group} Cranks, chainring and pedals, level, with the bottom bracket axle at the origin. */
function cranks() {

	const ring = once( 'chainring', () => {

		const s = new Shape(), teeth = 46;
		for ( let i = 0; i < teeth; i ++ ) for ( const [ f, r ] of [[ 0.1, 89.5 ], [ 0.36, 96 ], [ 0.64, 96 ], [ 0.9, 89.5 ]] ) {

			const a = ( i + f ) / teeth * TAU;
			i === 0 && f === 0.1 ? s.moveTo( r * Math.cos( a ), r * Math.sin( a ) ) : s.lineTo( r * Math.cos( a ), r * Math.sin( a ) );

		}

		s.closePath();
		s.holes.push( parts.circlePath( 0, 0, 72 ) );
		const pieces = [ parts.extrude( s, 2.4 ).translate( 0, 0, 46 ) ];
		for ( let i = 0; i < 5; i ++ ) pieces.push( parts.extrude( linkShape( 0, 0, 19, 76, 0, 8 ), 5, { chamfer: 1 } ).rotateZ( ( i + 0.5 ) / 5 * TAU ).translate( 0, 0, 49.5 ) );
		return mergeGeometries( pieces );

	} );
	const arms = once( 'crankArms', () => mergeGeometries( [
		parts.extrude( linkShape( 0, 0, 18, 170, 0, 12 ), 13, { chamfer: 2.5 } ).translate( 0, 0, 59 ),
		parts.extrude( linkShape( 0, 0, 18, - 170, 0, 12 ), 13, { chamfer: 2.5 } ).translate( 0, 0, - 59 ),
		turned( [[ 0, - 62 ], [ 9, - 62 ], [ 9, 62 ], [ 0, 62 ]], 24 )
	] ) );
	const pedals = once( 'pedals', () => {

		const s = new Shape(), w = 46, h = 11, r = 6;
		s.moveTo( - w + r, - h );
		s.lineTo( w - r, - h );
		s.absarc( w - r, - h + r, r, - Math.PI / 2, 0, false );
		s.absarc( w - r, h - r, r, 0, Math.PI / 2, false );
		s.absarc( - w + r, h - r, r, Math.PI / 2, Math.PI, false );
		s.absarc( - w + r, - h + r, r, Math.PI, Math.PI * 1.5, false );
		return mergeGeometries( [
			parts.extrude( s, 78, { chamfer: 2 } ).translate( 170, 0, 112 ),
			parts.extrude( s, 78, { chamfer: 2 } ).translate( - 170, 0, - 112 ),
			turned( [[ 0, 60 ], [ 5, 60 ], [ 5, 80 ], [ 0, 80 ]], 16 ).translate( 170, 0, 0 ),
			turned( [[ 0, - 80 ], [ 5, - 80 ], [ 5, - 60 ], [ 0, - 60 ]], 16 ).translate( - 170, 0, 0 )
		] );

	} );
	const group = new Group();
	group.add( part( ring, GHOST ), part( arms, GHOST ), part( pedals, GHOST_DARK ) );
	return group;

}

/**
 * A flat plate round an axle with a tab that reaches along +x into the end of a stay or blade.
 *
 * @param {number} length - From the axle to the middle of the tab's tip.
 * @param {number} r - Radius of the tip.
 * @return {BufferGeometry}
 */
function dropout( length, r ) {

	const s = linkShape( 0, 0, 13, length, 0, r );
	s.holes.push( parts.circlePath( 0, 0, 5 ) );
	return parts.extrude( s, 5, { chamfer: 0.8 } );

}

const _d = { x: 0, y: 0, turn: 0 }, _p = [ 0, 0 ], _a = { x: 0, y: 0 }, _b = { x: 0, y: 0 };

/**
 * A bicycle frame as a structure and as a model: the tubes are beams in a `FrameSolver`, and
 * each is drawn as a tube that takes up the solved shape, coloured by its stress.
 */
class Bike {

	/**
	 * @param {Object<string, Array<number>>} nodes - Joints by name, mm.
	 * @param {Array<Tube>} tubes
	 * @param {Object} [o]
	 * @param {string} [o.color] - Colour of the frame where it is not coloured by stress.
	 * @param {boolean} [o.stress=false] - Colour the tubes by the stress they carry.
	 * @param {boolean} [o.riding=true] - Add the wheels, saddle, handlebars and cranks in grey.
	 * @param {Array<string>} [o.rear] - The joints from which a tube runs to the rear axle.
	 */
	constructor( nodes, tubes, { color = palette().c3, stress = false, riding = true, rear = [ 'B', 'S' ] } = {} ) {

		this.nodes = nodes;
		this.names = Object.keys( nodes );
		this.tubes = tubes;
		this.stress = stress;
		this.color = linear( color );
		this.group = new Group();
		this.peak = 0; // largest stress in the frame at the last pose, MPa
		this.solved = false;
		let members = 0;
		for ( const tube of tubes ) members += tube.path.length - 1;
		this.solver = new FrameSolver( this.names.length, members );

		const ghost = linear( GHOST );
		for ( const tube of tubes ) {

			tube.members = [];
			tube.color = tube.ghost ? ghost : this.color;
			tube.sweeps = ( tube.pair ? [ 1, - 1 ] : [ 0 ] ).map( ( side ) => {

				const sweep = new Sweep( ( tube.path.length - 1 ) * 9 + 4 + ( tube.dome ? 8 : 0 ), ROUND, { ink: false } );
				sweep.side = side;
				this.group.add( sweep.mesh );
				return sweep;

			} );

		}

		// the parts that ride on a joint and move with it
		this.riders = [];
		const body = stress ? NEUTRAL : color;
		this._ride( 'B', part( once( 'shell', () => turned( [[ 20, - 34 ], [ 20, 34 ], [ 16.5, 34 ], [ 16.5, - 34 ], [ 20, - 34 ]], 40 ) ), body ) );
		const crown = part( once( 'crown', () => parts.extrude( linkShape( - FRONT_HALF, 0, 16, FRONT_HALF, 0, 16 ), 22, { chamfer: 3 } ).rotateY( Math.PI / 2 ).rotateZ( Math.atan2( AY, AX ) ) ), body );
		this._ride( 'C', crown, 8 * AX, 8 * AY );
		for ( const side of [ 1, - 1 ] ) {

			for ( const to of rear ) this._ride( 'R', part( once( 'rearTab', () => dropout( 34, 6 ) ), body ), 0, 0, side * REAR_HALF, to );
			this._ride( 'F', part( once( 'frontTab', () => dropout( 26, 6.5 ) ), body ), 0, 0, side * FRONT_HALF, 'K2' );

		}

		if ( riding ) {

			this._ride( 'R', wheel( REAR_HALF - 2.5 ) );
			this._ride( 'F', wheel( FRONT_HALF - 2.5 ) );
			this._ride( 'P', saddle() );
			this._ride( 'H', handlebars() );
			this._ride( 'B', cranks() );

		}

		this.rebuild();

	}

	_ride( node, object, dx = 0, dy = 0, dz = 0, aim = null ) {

		this.riders.push( { node: this.names.indexOf( node ), object, dx, dy, dz, aim } );
		this.group.add( object );

	}

	/**
	 * Moves a joint; call `rebuild` once the joints are where they should be.
	 *
	 * @param {string} name
	 * @param {number} x
	 * @param {number} y
	 */
	move( name, x, y ) {

		this.nodes[ name ][ 0 ] = x;
		this.nodes[ name ][ 1 ] = y;

	}

	/** Sets up the solver again from the joints and the tubes' sizes, with no supports and no loads. */
	rebuild() {

		const s = this.solver;
		s.clear();
		for ( const name of this.names ) s.node( this.nodes[ name ][ 0 ] / 1000, this.nodes[ name ][ 1 ] / 1000 );
		for ( const tube of this.tubes ) {

			const r = ( tube.r[ 0 ] + tube.r[ 1 ] ) / 2, ri = r - tube.wall, count = tube.pair ? 2 : 1;
			const A = Math.PI * ( r * r - ri * ri ) * 1e-6 * count, I = Math.PI * ( r ** 4 - ri ** 4 ) / 4 * 1e-12 * count;
			for ( let i = 0; i < tube.path.length - 1; i ++ ) tube.members[ i ] = s.member( this.names.indexOf( tube.path[ i ] ), this.names.indexOf( tube.path[ i + 1 ] ), STEEL_E * A, STEEL_E * I );

		}

		this.solved = false;

	}

	/** Holds a joint: `freedom` is 0 for x, 1 for y, 2 for rotation. */
	fix( name, freedom ) {

		this.solver.fix( this.names.indexOf( name ), freedom );

	}

	/** Adds a load in newtons, and a moment in newton metres, to a joint. */
	load( name, fx, fy, m = 0 ) {

		this.solver.load( this.names.indexOf( name ), fx, fy, m );

	}

	solve() {

		this.solved = this.solver.solve();

	}

	/**
	 * The force a support puts on a joint, in newtons.
	 *
	 * @param {string} name
	 * @param {{x: number, y: number}} out
	 * @return {Object} `out`.
	 */
	reaction( name, out ) {

		return this.solver.reaction( this.names.indexOf( name ), out );

	}

	/** @return {number} The mass of the frame's own tubes, in kilograms. */
	mass() {

		let m = 0;
		for ( const tube of this.tubes ) {

			if ( tube.ghost || tube.fork ) continue;
			const r = ( tube.r[ 0 ] + tube.r[ 1 ] ) / 2, ri = r - ( tube.lightWall || tube.wall );
			m += Math.PI * ( r * r - ri * ri ) * 1e-6 * this._length( tube ) / 1000 * STEEL_DENSITY * ( tube.pair ? 2 : 1 );

		}

		return m;

	}

	_length( tube ) {

		let L = 0;
		for ( let i = 0; i < tube.path.length - 1; i ++ ) {

			const a = this.nodes[ tube.path[ i ] ], b = this.nodes[ tube.path[ i + 1 ] ];
			L += Math.hypot( b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ] );

		}

		return L;

	}

	/**
	 * Where a joint is drawn, in mm, with its movement magnified.
	 *
	 * @param {string} name
	 * @param {number} scale - How many times larger than life the movement is drawn.
	 * @param {{x: number, y: number}} out
	 * @return {Object} `out`.
	 */
	at( name, scale, out ) {

		const i = this.names.indexOf( name ), u = this.solver.u;
		const k = this.solved ? 1000 * scale : 0;
		out.x = this.nodes[ name ][ 0 ] + u[ i * 3 ] * k;
		out.y = this.nodes[ name ][ 1 ] + u[ i * 3 + 1 ] * k;
		return out;

	}

	/**
	 * Bends every tube into the solved shape and colours it.
	 *
	 * @param {number} scale - How many times larger than life the movement is drawn.
	 * @param {number} [range=100] - The stress, in MPa, at which the colours are full.
	 */
	pose( scale, range = 100 ) {

		const s = this.solver, k = this.solved ? scale * 1000 : 0, lut = stressLut();
		this.peak = 0;
		for ( const tube of this.tubes ) {

			const L = this._length( tube ), count = tube.path.length - 1, ext = tube.ext || NONE, dome = tube.dome || NONE, z = tube.z || NONE, pairs = tube.pair ? 2 : 1;
			const q0 = - ext[ 0 ], q1 = L + ext[ 1 ];
			for ( const sweep of tube.sweeps ) {

				const n = sweep.rings, lead = dome[ 0 ] ? 4 : 0, tail = dome[ 1 ] ? 4 : 0, tip0 = lead ? tube.r[ 0 ] * 1.5 : 0, tip1 = tail ? tube.r[ 1 ] * 1.5 : 0;
				for ( let i = 0; i < n; i ++ ) {

					// along the tube, with four close rings to round off a domed end
					let q, swell = 1;
					if ( i < lead ) {

						q = q0 + tip0 * ( 1 - Math.cos( i * Math.PI / 8 ) );
						swell = Math.sin( i * Math.PI / 8 );

					} else if ( i >= n - tail ) {

						q = q1 - tip1 * ( 1 - Math.cos( ( n - 1 - i ) * Math.PI / 8 ) );
						swell = Math.sin( ( n - 1 - i ) * Math.PI / 8 );

					} else q = lerp( q0 + tip0, q1 - tip1, ( i - lead ) / ( n - 1 - lead - tail ) );

					// which beam of the tube that is on, and how far along it
					const f = clamp( q / L, 0, 1 );
					let j = 0, t = 0, ax, ay, bx, by, x, y;
					if ( tube.curve ) {

						while ( j < count - 1 && f > tube.knots[ j + 1 ] ) j ++;
						t = ( f - tube.knots[ j ] ) / ( tube.knots[ j + 1 ] - tube.knots[ j ] );
						tube.curve( this.nodes, f, _p );
						x = _p[ 0 ];
						y = _p[ 1 ];

					} else {

						let walked = 0, span = 0;
						for ( ; j < count; j ++ ) {

							ax = this.nodes[ tube.path[ j ] ][ 0 ];
							ay = this.nodes[ tube.path[ j ] ][ 1 ];
							bx = this.nodes[ tube.path[ j + 1 ] ][ 0 ];
							by = this.nodes[ tube.path[ j + 1 ] ][ 1 ];
							span = Math.hypot( bx - ax, by - ay );
							if ( f * L <= walked + span || j === count - 1 ) break;
							walked += span;

						}

						t = clamp( ( f * L - walked ) / span, 0, 1 );
						x = ax + ( bx - ax ) * t;
						y = ay + ( by - ay ) * t;

					}

					const e = tube.members[ j ];
					if ( this.solved ) s.displacement( e, t, _d );
					else _d.x = _d.y = _d.turn = 0;
					x += _d.x * k;
					y += _d.y * k;
					const over = q - f * L; // past the end of the tube's line: carried on straight, turning with the end
					if ( over !== 0 && ! tube.curve ) {

						const turn = Math.atan2( by - ay, bx - ax ) + _d.turn * ( this.solved ? scale : 0 );
						x += Math.cos( turn ) * over;
						y += Math.sin( turn ) * over;

					}

					sweep.px[ i ] = x;
					sweep.py[ i ] = y;
					sweep.pz[ i ] = sweep.side * lerp( z[ 0 ], z[ 1 ], f );
					const r = lerp( tube.r[ 0 ], tube.r[ 1 ], f ), ri = r - tube.wall;
					sweep.a[ i ] = sweep.b[ i ] = Math.max( 0.01, r * swell );
					if ( this.solved && ! tube.ghost ) {

						const axial = s.tension( e ) / ( Math.PI * ( r * r - ri * ri ) * pairs ); // MPa
						const bending = - s.moment( e, t ) * 1000 * r / ( Math.PI * ( r ** 4 - ri ** 4 ) / 4 * pairs );
						sweep.s0[ i ] = axial / range;
						sweep.s1[ i ] = bending / range;
						this.peak = Math.max( this.peak, Math.abs( axial ) + Math.abs( bending ) );

					} else sweep.s0[ i ] = sweep.s1[ i ] = 0;

				}

				squareRings( sweep );
				sweep.update( this.stress && ! tube.ghost ? lut : tube.color );

			}

		}

		for ( const rider of this.riders ) {

			const i = rider.node, u = s.u, name = this.names[ i ];
			rider.object.position.set( this.nodes[ name ][ 0 ] + rider.dx + u[ i * 3 ] * k, this.nodes[ name ][ 1 ] + rider.dy + u[ i * 3 + 1 ] * k, rider.dz );
			rider.object.rotation.z = this.solved ? u[ i * 3 + 2 ] * scale : 0;
			if ( rider.aim ) {

				const a = this.at( name, scale, _a ), b = this.at( rider.aim, scale, _b );
				rider.object.rotation.z = Math.atan2( b.y - a.y, b.x - a.x );

			}

		}

	}

}

const NONE = [ 0, 0 ];

// --- drawing over the figures ----------------------------------------------------------------------

const _shape = { width: 0, headWidth: 0, headLength: 0 };

/**
 * A force drawn as a filled arrow with a darker rim, whose head shrinks away as the arrow gets short.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1 - The tip.
 * @param {number} y1
 * @param {string} color
 * @param {number} [size=1] - Scale of the shaft and head.
 */
function forceArrow( ctx, x0, y0, x1, y1, color, size = 1 ) {

	const length = Math.hypot( x1 - x0, y1 - y0 ), k = size * Math.min( 1, length / 24 );
	if ( length < 1.5 ) return;
	_shape.width = 6.5 * k;
	_shape.headWidth = 17 * k;
	_shape.headLength = 15 * k;
	arrowPath( ctx, x0, y0, x1, y1, _shape );
	ctx.fillStyle = color;
	ctx.fill();
	ctx.lineWidth = 1.3;
	ctx.strokeStyle = shade( color, 0.62 );
	ctx.stroke();

}

/**
 * A moment drawn as an arrow bent round a point.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r - Radius of the arc, px.
 * @param {number} from - Angle the arrow starts at, radians, measured clockwise on screen from +x.
 * @param {number} sweep - Angle it turns through; negative runs the other way.
 * @param {string} color
 * @param {number} [size=1]
 */
function turnArrow( ctx, x, y, r, from, sweep, color, size = 1 ) {

	const k = size * smoothstep( 0.05, 0.9, Math.abs( sweep ) ), w = 6.5 * k, head = 15 * k / r * Math.sign( sweep ), to = from + sweep;
	if ( Math.abs( sweep ) < 0.05 ) return;
	const body = to - head, ccw = sweep < 0;
	ctx.beginPath();
	ctx.arc( x, y, r + w / 2, from, body, ccw );
	ctx.lineTo( x + ( r + 8.5 * k ) * Math.cos( body ), y + ( r + 8.5 * k ) * Math.sin( body ) );
	ctx.lineTo( x + r * Math.cos( to ), y + r * Math.sin( to ) );
	ctx.lineTo( x + ( r - 8.5 * k ) * Math.cos( body ), y + ( r - 8.5 * k ) * Math.sin( body ) );
	ctx.arc( x, y, r - w / 2, body, from, ! ccw );
	ctx.closePath();
	ctx.fillStyle = color;
	ctx.fill();
	ctx.lineWidth = 1.3;
	ctx.strokeStyle = shade( color, 0.62 );
	ctx.stroke();

}

/**
 * A reading in a soft rounded box.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} x - Centre.
 * @param {number} y
 * @param {string} [color]
 * @return {number} Its width, px.
 */
function pill( ctx, text, x, y, color = palette().text ) {

	const size = labelSize( 16 );
	ctx.font = font( size );
	const w = ctx.measureText( text ).width + size * 1.1, h = size * 1.7;
	ctx.beginPath();
	ctx.roundRect( x - w / 2, y - h / 2, w, h, 6 );
	ctx.fillStyle = withAlpha( palette().ink, 0.07 );
	ctx.fill();
	label( ctx, text, x, y + 0.5, { color, size, halo: 0 } );
	return w;

}

/**
 * The cross-section of a tube or rod, drawn to scale as a small ring.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Centre.
 * @param {number} y
 * @param {number} r - Outside radius, px.
 * @param {number} bore - Inside radius as a fraction of the outside.
 * @param {string} color
 */
function sectionGlyph( ctx, x, y, r, bore, color ) {

	ctx.beginPath();
	ctx.arc( x, y, r, 0, TAU );
	if ( bore > 0 ) ctx.arc( x, y, r * bore, 0, TAU, true );
	ctx.fillStyle = color;
	ctx.fill( 'evenodd' );
	ctx.lineWidth = 1;
	ctx.strokeStyle = shade( color, 0.62 );
	ctx.stroke();

}

/**
 * The key to the stress colours: a bar from squeezed to stretched with the stress at its ends.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Left.
 * @param {number} y - Top.
 * @param {number} w
 * @param {number} range - Stress at the ends of the bar, MPa.
 */
function stressKey( ctx, x, y, w, range ) {

	const P = palette(), size = labelSize( 13 ), h = 9, g = ctx.createLinearGradient( x, 0, x + w, 0 );
	for ( let i = 0; i <= 10; i ++ ) g.addColorStop( i / 10, STRESS_HEX[ Math.round( i / 10 * ( LUT_SIZE - 1 ) ) ] );
	ctx.beginPath();
	ctx.roundRect( x, y, w, h, 3 );
	ctx.fillStyle = g;
	ctx.fill();
	ctx.lineWidth = 1;
	ctx.strokeStyle = withAlpha( P.ink, 0.35 );
	ctx.stroke();
	label( ctx, 'squeezed', x, y - size * 0.75, { color: shade( P.c3, 0.9 ), size, align: 'left', halo: 0 } );
	label( ctx, 'stretched', x + w, y - size * 0.75, { color: shade( P.c1, 0.9 ), size, align: 'right', halo: 0 } );
	label( ctx, `−${ range }`, x, y + h + size * 0.8, { color: P.muted, size, weight: 400, align: 'left', halo: 0 } );
	label( ctx, 'MPa', x + w / 2, y + h + size * 0.8, { color: P.muted, size, weight: 400, halo: 0 } );
	label( ctx, `+${ range }`, x + w, y + h + size * 0.8, { color: P.muted, size, weight: 400, align: 'right', halo: 0 } );

}

let STRESS_HEX = null;

/** The stress colours as text, one for each entry of the table. */
function stressHex() {

	if ( ! STRESS_HEX ) STRESS_HEX = Array.from( { length: LUT_SIZE }, ( _, i ) => stressColor( i / ( LUT_SIZE - 1 ) * 2 - 1 ) );
	return STRESS_HEX;

}

/** A number as text with a true minus sign. */
const numeral = ( v, digits = 0 ) => v.toFixed( digits ).replace( '-', '−' ).replace( /^−(0(\.0+)?)$/, '$1' );

// --- figures of the whole frame ---------------------------------------------------------------------

const _s0 = { x: 0, y: 0 }, _s1 = { x: 0, y: 0 }, _n = { x: 0, y: 0 }, _r = { x: 0, y: 0 };

/**
 * A figure of a bicycle whose frame is solved as a structure: it can be turned by dragging, and
 * is solved again only when one of its parameters changes.
 *
 * @param {HTMLElement} container
 * @param {Object} o
 * @param {string} o.label - Accessible description.
 * @param {Object<string, Array<number>>} o.nodes
 * @param {Array<Tube>} o.tubes
 * @param {boolean} [o.stress=false] - Colour the tubes by stress and draw the key.
 * @param {number} [o.range=100] - Stress at the ends of the key, MPa.
 * @param {Array<string>} [o.rear] - Joints from which a tube runs to the rear axle.
 * @param {Array<number>} [o.euler] - Starting view.
 * @param {Object} [o.params]
 * @param {function(Bike, Object):number} [o.solve] - Shapes the frame, supports and loads it for the
 *     parameters, and returns how many times larger than life its movement is to be drawn.
 * @param {function(Figure, CanvasRenderingContext2D, Object):void} [o.draw] - Draws over the bicycle; the last argument
 *     has `bike`, `scale`, `point( name, dx, dy, dz, out )` to find a joint on the figure and
 *     `force( name, fx, fy, color, dx, dy, dz )` to draw a load on one.
 * @return {Figure}
 */
function bikeFigure( container, o ) {

	const P = palette(), s = stage( { euler: o.euler || [ 0.1, - 0.42, 0 ] } ), centre = new Vector3( 88, 190, 0 );
	const bike = new Bike( o.nodes, o.tubes, { color: P.c3, stress: o.stress, rear: o.rear } );
	s.root.add( bike.group );
	stressLut();
	stressHex();
	const kit = {
		bike, scale: 0, fig: null, root: s.root, camera: s.camera,
		point( name, dx, dy, dz, out ) {

			bike.at( name, kit.scale, _n );
			return toScreen( kit.fig, s.root, s.camera, _n.x + dx, _n.y + dy, dz, out );

		},
		// a load of `fx`, `fy` newtons on a joint, drawn with its tip on the joint (or off it by dx, dy, dz)
		force( name, fx, fy, color, dx = 0, dy = 0, dz = 0, reach = 0.22 ) {

			kit.point( name, dx, dy, dz, _s1 );
			kit.point( name, dx - fx * reach, dy - fy * reach, dz, _s0 );
			forceArrow( kit.fig.ctx, _s0.x, _s0.y, _s1.x, _s1.y, color, Math.min( 1, kit.fig.width / 560 ) );
			return _s0;

		}
	};
	const fig = kit.fig = new Figure( container, {
		aspect: 1.4,
		control: s.control,
		label: o.label,
		params: o.params,
		onParam( f ) {

			f.state.fresh = false;

		},
		draw( f, ctx ) {

			if ( ! f.state.fresh ) {

				kit.scale = o.solve ? o.solve( bike, f.params ) : 0;
				bike.pose( kit.scale, o.range );
				f.state.fresh = true;

			}

			s.frame( f, 700, centre );
			f.renderScene( s.scene, s.camera );
			if ( o.stress ) {

				const size = labelSize( 13 ), w = Math.min( 150, f.width * 0.3 );
				stressKey( ctx, size, f.height - size * 2.6 - 9, w, o.range || 100 );

			}

			if ( o.draw ) o.draw( f, ctx, kit );

		}
	} );
	fig.bike = bike;
	return fig;

}

/** Stands a frame on its wheels: the rear axle cannot move, and the front one is free to roll. */
function onWheels( bike ) {

	bike.fix( 'R', 0 );
	bike.fix( 'R', 1 );
	bike.fix( 'F', 1 );

}

/** The readings every solved frame shows along its lower edge: mass, and what the deflection is magnified by. */
function frameReadings( f, ctx, kit, extra = '' ) {

	const P = palette(), size = labelSize( 16 );
	const text = `frame ${ kit.bike.mass().toFixed( 2 ) } kg${ extra }`;
	pill( ctx, text, f.width / 2, f.height - size * 1.4 );
	if ( kit.scale > 1 ) label( ctx, `movement drawn ×${ kit.scale }`, f.width - size * 0.8, size * 1.1, { color: P.muted, size: labelSize( 13 ), weight: 400, align: 'right', halo: 0 } );

}

/**
 * The simplest frame that joins the saddle, the pedals, the handlebars and both wheels: one
 * long tube from the head tube to the rear axle, crossed by the seat tube.
 *
 * @return {{nodes: Object, tubes: Array<Tube>}}
 */
function crossFrame() {

	const n = frameNodes();
	n.T = [ ( n.T[ 0 ] + n.D[ 0 ] ) / 2, ( n.T[ 1 ] + n.D[ 1 ] ) / 2 ];
	delete n.D;
	// where the line from the head tube to the rear axle crosses the seat tube
	const dx = n.R[ 0 ] - n.T[ 0 ], dy = n.R[ 1 ] - n.T[ 1 ], t = ( n.T[ 0 ] * n.S[ 1 ] - n.T[ 1 ] * n.S[ 0 ] ) / ( dy * n.S[ 0 ] - dx * n.S[ 1 ] );
	n.M = [ n.T[ 0 ] + dx * t, n.T[ 1 ] + dy * t ];
	const tubes = [
		{ id: 'seat', path: [ 'B', 'M', 'S' ], r: [ 14, 14 ], wall: 1, ext: [ 0, 22 ] },
		{ id: 'long', path: [ 'T', 'M' ], r: [ 14, 14 ], wall: 1 },
		{ id: 'rear', path: [ 'M', 'R' ], r: [ 10, 10 ], wall: 1, z: [ 14, REAR_HALF ], pair: true, ext: [ 0, - 26 ], dome: [ false, true ] },
		...forkTubes()
	];
	tubes[ 3 ].path = [ 'U', 'T', 'C' ];
	return { nodes: n, tubes };

}

/** Sets the radius of the cross frame's tubes; the pair to the rear axle is slimmer, as stays are. */
function crossRadius( bike, r ) {

	for ( const tube of bike.tubes ) {

		if ( tube.id === 'seat' || tube.id === 'long' ) tube.r[ 0 ] = tube.r[ 1 ] = r;
		if ( tube.id === 'rear' ) tube.r[ 0 ] = tube.r[ 1 ] = r * 0.72;

	}

}

/**
 * The cross frame under a weight on its saddle, plain or coloured by stress.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} loadEl - Element for the slider of the weight.
 * @param {HTMLElement} radiusEl - Element for the slider of the tube radius.
 * @param {boolean} stress
 * @return {Figure}
 */
function crossFigure( container, loadEl, radiusEl, stress ) {

	const P = palette(), frame = crossFrame();
	let sag = 0;
	const fig = bikeFigure( container, {
		label: stress ? 'A bicycle with a frame of two crossed tubes, coloured by the stress a weight on the saddle puts in them' : 'A bicycle with a frame of two crossed tubes that sags under a weight on the saddle',
		nodes: frame.nodes,
		tubes: frame.tubes,
		rear: [ 'M' ],
		stress,
		range: 300,
		params: { load: 800, radius: 14 },
		solve( bike, p ) {

			crossRadius( bike, p.radius );
			bike.rebuild();
			onWheels( bike );
			bike.load( 'P', 0, - p.load );
			bike.solve();
			sag = - bike.solver.u[ bike.names.indexOf( 'P' ) * 3 + 1 ] * 1000;
			return 3;

		},
		draw( f, ctx, kit ) {

			const size = labelSize( 16 ), p = fig.params;
			kit.force( 'P', 0, - p.load, P.c5, 0, 62 );
			frameReadings( f, ctx, kit, f.width > 480 ? `, saddle sinks ${ sag.toFixed( 1 ) } mm` : '' );
			if ( f.width <= 480 ) label( ctx, `saddle sinks ${ sag.toFixed( 1 ) } mm`, size * 0.8, size * 1.1, { color: P.text, size: labelSize( 14 ), align: 'left', halo: 0 } );
			if ( stress ) label( ctx, `up to ${ Math.round( kit.bike.peak ) } MPa`, size * 0.8, f.height - size * 5.4, { color: P.text, size: labelSize( 14 ), align: 'left' } );
			sectionGlyph( ctx, f.width - size * 2.2, f.height - size * 2.2, p.radius * 1.15, 1 - 1 / p.radius, shade( P.c3, 0.75 ) );

		}
	} );
	fig.slider( loadEl, 'load', { label: 'Weight on the saddle', map: ( t ) => Math.round( t * 120 ) * 10, unmap: ( v ) => v / 1200, format: ( t ) => `${ Math.round( t * 120 ) * 10 } newtons`, color: P.c5 } );
	fig.slider( radiusEl, 'radius', { label: 'Radius of the tubes', map: ( t ) => 9 + Math.round( t * 22 ) * 0.5, unmap: ( v ) => ( v - 9 ) / 11, format: ( t ) => `${ ( 9 + t * 11 ).toFixed( 1 ) } millimetres`, color: P.c3 } );
	return fig;

}

/** The names of the frame's tubes, each with the point it is named at and where its name is written, in mm. */
const TUBE_NAMES = [
	[ 'top tube', 130, 518, 110, 640 ],
	[ 'head tube', 410, 474, 300, 430 ],
	[ 'down tube', 205, 204, 140, 140 ],
	[ 'seat tube', - 88, 300, 0, 320 ],
	[ 'seat stays', - 300, 270, - 480, 520 ],
	[ 'chain stays', - 220, 38, - 260, - 110 ],
	[ 'fork', 520, 200, 650, 300 ]
];

const RIDER = 75 * GRAVITY; // weight of the rider in the figures that do not ask for it, N
const GROUND = AXLE_HEIGHT - WHEEL_RADIUS; // height of the road
const CHAIN = 170 / 95; // pull of the chain for each newton on a level pedal: crank length over chainring radius
const BRAKING = 0.5; // hard braking on the front wheel, as a fraction of the acceleration of gravity

/**
 * The diamond with one more joint, J, part of the way up the seat tube, where the top tube
 * and the seat stays arrive.
 *
 * @return {{nodes: Object, tubes: Array<Tube>}}
 */
function jointFrame() {

	const nodes = frameNodes(), tubes = diamondTubes();
	nodes.J = [ nodes.S[ 0 ] * 0.5, nodes.S[ 1 ] * 0.5 ];
	tubes[ 0 ].path = [ 'B', 'J', 'S' ];
	tubes[ 1 ].path = [ 'T', 'J' ];
	tubes[ 3 ].path = [ 'J', 'R' ];
	return { nodes, tubes };

}

/**
 * Loads the diamond frame as a rider does.
 *
 * @param {Bike} bike
 * @param {number} mode - 0 sitting on the saddle, 1 standing on the forward pedal, 2 braking hard on the front wheel.
 * @param {number} W - Weight of the rider, N.
 */
function ride( bike, mode, W ) {

	bike.rebuild();
	if ( mode === 2 ) {

		// the front tyre grips the road, the brake holds the rim at the fork crown and the rider is thrown forwards
		bike.fix( 'F', 0 );
		bike.fix( 'F', 1 );
		bike.fix( 'R', 1 );
		bike.load( 'P', 0.7 * BRAKING * W, - 0.7 * W );
		bike.load( 'H', 0.3 * BRAKING * W, - 0.3 * W );
		bike.load( 'C', BRAKING * W * WHEEL_RADIUS / 307, 0 );

	} else {

		onWheels( bike );
		if ( mode === 0 ) bike.load( 'P', 0, - W );
		else bike.load( 'B', - CHAIN * W, - W ); // the chain pulls the bottom bracket towards the rear axle

	}

	bike.solve();

}

/** Draws the push of the road on a wheel: `name` is the axle above the point of contact. */
function roadForce( kit, name, fx, fy, color ) {

	kit.force( name, fx, fy, color, 0, GROUND - kit.bike.nodes[ name ][ 1 ] );

}

// --- pin-jointed bars -----------------------------------------------------------------------------

const BAR_Z = 9.5; // bars that share a pin lie in layers this far apart

/** A flat bar with an eye at each end, lying along +x from its first pin. */
const eyebar = ( length ) => once( 'bar' + Math.round( length ), () => {

	const s = linkShape( 0, 0, 17, length, 0, 17 );
	s.holes.push( parts.circlePath( 0, 0, 6.5 ), parts.circlePath( length, 0, 6.5 ) );
	return parts.extrude( s, 8, { chamfer: 1.4 } );

} );

/** A pin with a head on each side, long enough to hold three layers of bars and a support round them. */
const pinGeometry = () => once( 'pin', () => turned( [[ 0, - 33 ], [ 9, - 33 ], [ 10, - 32 ], [ 10, - 29.5 ], [ 6.2, - 29.5 ], [ 6.2, 29.5 ], [ 10, 29.5 ], [ 10, 32 ], [ 9, 33 ], [ 0, 33 ]], 28 ) );

/**
 * A support for a pin: two cheeks on a foot, which is bolted down or stands on rollers.
 *
 * @param {boolean} rolling
 * @return {Group} With the pin's axis at its origin and the ground 102 mm below.
 */
function pinSupport( rolling ) {

	const cheeks = once( 'cheeks', () => {

		const s = new Shape();
		s.moveTo( - 36, - 70 );
		s.lineTo( 36, - 70 );
		s.lineTo( 36, - 56 );
		s.absarc( 0, 0, 17, - 0.3, Math.PI + 0.3, false );
		s.lineTo( - 36, - 56 );
		s.closePath();
		s.holes.push( parts.circlePath( 0, 0, 6.5 ) );
		const foot = new Shape();
		foot.moveTo( - 48, - 84 );
		foot.lineTo( 48, - 84 );
		foot.lineTo( 48, - 70 );
		foot.lineTo( - 48, - 70 );
		foot.closePath();
		return mergeGeometries( [ parts.extrude( s, 6, { chamfer: 1 } ).translate( 0, 0, 23 ), parts.extrude( s, 6, { chamfer: 1 } ).translate( 0, 0, - 23 ), parts.extrude( foot, 70, { chamfer: 1.5 } ) ] );

	} );
	const under = rolling ?
		once( 'rollers', () => mergeGeometries( [ - 26, 26 ].map( ( x ) => turned( [[ 0, - 33 ], [ 8, - 33 ], [ 9, - 32 ], [ 9, 32 ], [ 8, 33 ], [ 0, 33 ]], 28 ).translate( x, - 93, 0 ) ) ) ) :
		once( 'sole', () => {

			const s = new Shape();
			s.moveTo( - 62, - 102 );
			s.lineTo( 62, - 102 );
			s.lineTo( 62, - 84 );
			s.lineTo( - 62, - 84 );
			s.closePath();
			return parts.extrude( s, 78, { chamfer: 1.5 } );

		} );
	const group = new Group();
	group.add( part( cheeks, GHOST ), part( under, rolling ? '#9C9C9C' : GHOST_DARK ) );
	return group;

}

/** The plate everything stands on, with its top 102 mm below the pins. */
const groundPlate = ( width ) => once( 'ground' + width, () => {

	const s = new Shape();
	s.moveTo( - width / 2, - 114 );
	s.lineTo( width / 2, - 114 );
	s.lineTo( width / 2, - 102 );
	s.lineTo( - width / 2, - 102 );
	s.closePath();
	return parts.extrude( s, 120, { chamfer: 2 } );

} );

/**
 * A fixed, slightly turned view of a frame of bars that lies in the plane z = 0, which also
 * turns a point of the figure back into a point of that plane so that a handle can be dragged in it.
 *
 * @param {number} half - Model units from the middle of the view to its top.
 * @param {Array<number>} centre - The point held in the middle.
 * @return {Object} The stage, with `aim( f )` to call at the top of draw, and `toModel` and `toFigure`.
 */
function barStage( half, centre ) {

	const s = stage( { euler: [ 0.14, - 0.26, 0 ], drag: false } ), c = new Vector3( ...centre ), o = { x: 0, y: 0 }, ex = { x: 0, y: 0 }, ey = { x: 0, y: 0 };
	s.aim = ( f ) => {

		s.frame( f, half, c );
		toScreen( f, s.root, s.camera, 0, 0, 0, o );
		toScreen( f, s.root, s.camera, 1, 0, 0, ex );
		toScreen( f, s.root, s.camera, 0, 1, 0, ey );
		ex.x -= o.x;
		ex.y -= o.y;
		ey.x -= o.x;
		ey.y -= o.y;

	};

	/** Figure pixels to millimetres in the plane of the bars. */
	s.toModel = ( px, py, out ) => {

		const det = ex.x * ey.y - ex.y * ey.x || 1, dx = px - o.x, dy = py - o.y;
		out.x = ( dx * ey.y - dy * ey.x ) / det;
		out.y = ( ex.x * dy - ex.y * dx ) / det;
		return out;

	};

	/** Millimetres in the plane of the bars to figure pixels. */
	s.toFigure = ( x, y, out ) => {

		out.x = o.x + x * ex.x + y * ey.x;
		out.y = o.y + x * ex.y + y * ey.y;
		return out;

	};

	return s;

}

const FORCE_PER_MM = 2; // newtons of load for each millimetre a load handle is pulled away from its joint
const BAR_RANGE = 400; // force at which a bar is drawn in full colour, N

/** Lays a bar from one joint towards another. */
function layBar( mesh, ax, ay, bx, by, layer ) {

	mesh.position.set( ax, ay, layer * BAR_Z );
	mesh.rotation.z = Math.atan2( by - ay, bx - ax );

}

/** Colours a bar by the tension it carries and writes the force beside it, on the side given by `side`. */
function barForce( ctx, s, mesh, tension, ax, ay, bx, by, side, show ) {

	const P = palette(), hex = stressHex(), v = clamp( tension / BAR_RANGE, - 1, 1 );
	recolor( mesh, hex[ Math.round( ( v + 1 ) / 2 * ( LUT_SIZE - 1 ) ) ] );
	if ( ! show ) return;
	const l = Math.hypot( bx - ax, by - ay ), nx = - ( by - ay ) / l * side, ny = ( bx - ax ) / l * side;
	s.toFigure( ( ax + bx ) / 2 + nx * 44, ( ay + by ) / 2 + ny * 44, _s0 );
	const size = labelSize( 15 ), n = Math.round( Math.abs( tension ) );
	label( ctx, n === 0 ? '0 N' : `${ n } N`, _s0.x, _s0.y, { color: n === 0 ? P.muted : shade( tension > 0 ? P.c1 : P.c3, 0.88 ), size } );

}

/** The key to the colours of the bars. */
function barKey( f, ctx ) {

	const P = palette(), size = labelSize( 14 ), x = size * 0.9, y = f.height - size * 1.2;
	circle( ctx, x + 5, y - size * 1.4, 5, P.c1 );
	label( ctx, 'stretched', x + 15, y - size * 1.4, { color: shade( P.c1, 0.88 ), size, align: 'left', halo: 0 } );
	circle( ctx, x + 5, y, 5, P.c3 );
	label( ctx, 'squeezed', x + 15, y, { color: shade( P.c3, 0.88 ), size, align: 'left', halo: 0 } );

}

/**
 * The push or pull of a support, drawn on the far side of a point from the frame.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} s - A bar stage.
 * @param {number} x - The point, mm.
 * @param {number} y
 * @param {number} dx - Unit direction away from the frame.
 * @param {number} dy
 * @param {number} force - Along that direction, N; a support that pushes on the frame has a negative one.
 * @param {string} color
 */
function supportForce( ctx, s, x, y, dx, dy, force, color ) {

	const length = Math.abs( force ) / FORCE_PER_MM;
	if ( length < 4 ) return;
	s.toFigure( x, y, _s0 );
	s.toFigure( x + dx * length, y + dy * length, _s1 );
	if ( force < 0 ) forceArrow( ctx, _s1.x, _s1.y, _s0.x, _s0.y, color, 0.85 );
	else forceArrow( ctx, _s0.x, _s0.y, _s1.x, _s1.y, color, 0.85 );

}

/**
 * Four bars pinned into a square, which folds flat at a touch, and the same square with a
 * fifth bar across it, which does not move at all.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} modeEl - Element for the choice between them.
 * @return {Figure}
 */
function squareFigure( container, modeEl ) {

	const P = palette(), s = barStage( 345, [ 0, 105, 0 ] ), L = 300, LIMIT = 1.3, DIAGONAL = Math.SQRT2 * L;
	const solver = new FrameSolver( 4, 5 ), m = { x: 0, y: 0 }, r = { x: 0, y: 0 };
	const state = { theta: 0.04, omega: 0, rest: false, hx: 90, hy: - 50 };
	const bars = [ L, L, L, L, DIAGONAL ].map( ( length ) => part( eyebar( length ), NEUTRAL ) ); // bottom, left, right, top, diagonal
	const pins = [ 0, 1, 2, 3 ].map( () => part( pinGeometry(), '#8E8E8E' ) );
	const fixed = pinSupport( false ), rolling = pinSupport( true );
	fixed.position.set( - L / 2, 0, 0 );
	rolling.position.set( L / 2, 0, 0 );
	s.root.add( ...bars, ...pins, fixed, rolling, part( groundPlate( 560 ), GHOST ) );
	stressHex();

	const handle = new Handle( {
		x: 0.5, y: 0.2,
		limit( p, f ) {

			s.toModel( p.x * f.width, p.y * f.width, m );
			if ( f.params.braced ) {

				// the handle is the far end of a load on the top left joint
				let hx = m.x + L / 2, hy = m.y - L;
				const k = Math.min( 1, 170 / ( Math.hypot( hx, hy ) || 1 ) );
				hx *= k;
				hy *= k;
				if ( Math.hypot( hx, hy ) < 12 ) hx = hy = 0;
				state.hx = hx;
				state.hy = hy;
				s.toFigure( - L / 2 + hx, L + hy, m );

			} else {

				// the handle is the joint itself, which can only swing about the pin below it
				state.theta = clamp( Math.atan2( m.x + L / 2, Math.max( 1, m.y ) ), - LIMIT, LIMIT );
				state.omega = 0;
				state.rest = false;
				s.toFigure( - L / 2 + L * Math.sin( state.theta ), L * Math.cos( state.theta ), m );

			}

			p.x = m.x / f.width;
			p.y = m.y / f.width;
			return p;

		}
	} );

	const fig = new Figure( container, {
		aspect: 1.5,
		simulated: true,
		resettable: true,
		fixedStep: 1 / 240,
		label: 'A square of four pinned bars that folds over, and the same square held rigid by a diagonal bar',
		params: { braced: 0 },
		settled: () => state.rest,
		onParam( f, key, value ) {

			state.rest = false;
			state.omega = 0;
			if ( ! value && state.theta === 0 ) state.theta = 0.04;

		},
		reset( f ) {

			state.theta = f.params.braced ? 0 : 0.04;
			state.omega = 0;
			state.rest = false;
			state.hx = 90;
			state.hy = - 50;

		},
		step( f, h ) {

			if ( f.params.braced ) {

				// stood back up before the diagonal goes in
				state.theta *= Math.exp( - h * 14 );
				if ( Math.abs( state.theta ) < 2e-3 ) {

					state.theta = 0;
					state.rest = ! handle.active;

				}

				return;

			}

			if ( handle.active ) return;
			// its own weight tips the square further the further it leans, until its bars lie on the supports
			state.omega += ( 55 * Math.sin( state.theta ) - 1.6 * state.omega ) * h;
			state.theta += state.omega * h;
			if ( Math.abs( state.theta ) > LIMIT ) {

				state.theta = Math.sign( state.theta ) * LIMIT;
				state.omega = Math.abs( state.omega ) > 0.6 ? - 0.3 * state.omega : 0;
				state.rest = state.omega === 0;

			}

		},
		draw( f, ctx ) {

			const braced = f.params.braced === 1, th = state.theta, sx = L * Math.sin( th ), sy = L * Math.cos( th ), a = - L / 2, d = L / 2;
			const rigid = braced && th === 0;
			layBar( bars[ 0 ], a, 0, d, 0, 0 );
			layBar( bars[ 1 ], a, 0, a + sx, sy, 1 );
			layBar( bars[ 2 ], d, 0, d + sx, sy, 1 );
			layBar( bars[ 3 ], a + sx, sy, d + sx, sy, 0 );
			layBar( bars[ 4 ], a, 0, d, L, - 1 );
			bars[ 4 ].visible = rigid;
			pins[ 0 ].position.set( a, 0, 0 );
			pins[ 1 ].position.set( d, 0, 0 );
			pins[ 2 ].position.set( a + sx, sy, 0 );
			pins[ 3 ].position.set( d + sx, sy, 0 );

			let solved = false;
			if ( rigid ) {

				solver.clear();
				solver.node( a / 1000, 0 );
				solver.node( d / 1000, 0 );
				solver.node( a / 1000, L / 1000 );
				solver.node( d / 1000, L / 1000 );
				for ( const [ p, q ] of SQUARE_BARS ) solver.member( p, q, 1e7, 0 );
				solver.fix( 0, 0 );
				solver.fix( 0, 1 );
				solver.fix( 1, 1 );
				solver.load( 2, state.hx * FORCE_PER_MM, state.hy * FORCE_PER_MM );
				solved = solver.solve();

			}

			s.aim( f );
			f.renderScene( s.scene, s.camera );

			const size = labelSize( 16 );
			if ( rigid && solved ) {

				barForce( ctx, s, bars[ 0 ], solver.tension( 0 ), a, 0, d, 0, - 1, true );
				barForce( ctx, s, bars[ 1 ], solver.tension( 1 ), a, 0, a, L, 1, true );
				barForce( ctx, s, bars[ 2 ], solver.tension( 2 ), d, 0, d, L, - 1, true );
				barForce( ctx, s, bars[ 3 ], solver.tension( 3 ), a, L, d, L, 1, true );
				barForce( ctx, s, bars[ 4 ], solver.tension( 4 ), a, 0, d, L, - 1, true );
				solver.reaction( 0, r );
				supportForce( ctx, s, a, - 122, 0, - 1, - r.y, P.c2 );
				supportForce( ctx, s, a - 70, - 93, - 1, 0, r.x, P.c2 );
				solver.reaction( 1, r );
				supportForce( ctx, s, d, - 122, 0, - 1, - r.y, P.c2 );
				s.toFigure( a, L, _s0 );
				s.toFigure( a + state.hx, L + state.hy, _s1 );
				forceArrow( ctx, _s0.x, _s0.y, _s1.x, _s1.y, P.c5 );
				if ( ! handle.active ) {

					handle.x = _s1.x / f.width;
					handle.y = _s1.y / f.width;

				}

				const pull = Math.round( Math.hypot( state.hx, state.hy ) * FORCE_PER_MM );
				label( ctx, pull > 0 ? `pull of ${ pull } N` : 'drag the handle to pull on the corner', f.width - size * 0.9, size * 1.2, { color: shade( P.c5, 0.9 ), size, align: 'right', halo: 0 } );
				barKey( f, ctx );

			} else {

				for ( const bar of bars ) recolor( bar, NEUTRAL );
				s.toFigure( a + sx, sy, _s0 );
				if ( ! handle.active ) {

					handle.x = _s0.x / f.width;
					handle.y = _s0.y / f.width;

				}

				label( ctx, braced ? '' : 'no bar resists: the pins let the square fold', f.width - size * 0.9, size * 1.2, { color: P.text, size, align: 'right', halo: 0, alpha: smoothstep( 420, 470, f.width ) } );

			}

			drawHandle( ctx, handle, f, P.c5 );

		}
	} );
	fig.addHandle( handle );
	fig.segmented( modeEl, 'braced', [ 'Four bars', 'With a diagonal' ], { label: 'Bars in the square' } );
	return fig;

}

const SQUARE_BARS = [[ 0, 1 ], [ 0, 2 ], [ 1, 3 ], [ 2, 3 ], [ 0, 3 ]];

/**
 * Three bars pinned into a triangle on two supports, with a load on its top joint that can be
 * dragged to any size and direction.
 *
 * @param {HTMLElement} container
 * @return {Figure}
 */
function triangleFigure( container ) {

	const P = palette(), s = barStage( 350, [ 0, 100, 0 ] ), W = 190, H = 300, SIDE = Math.hypot( W, H );
	const solver = new FrameSolver( 3, 3 ), m = { x: 0, y: 0 }, r = { x: 0, y: 0 }, state = { hx: 60, hy: - 120 };
	const bars = [ 2 * W, SIDE, SIDE ].map( ( length ) => part( eyebar( length ), NEUTRAL ) );
	const pins = [[ - W, 0 ], [ W, 0 ], [ 0, H ]].map( ( [ x, y ] ) => {

		const pin = part( pinGeometry(), '#8E8E8E' );
		pin.position.set( x, y, 0 );
		return pin;

	} );
	const fixed = pinSupport( false ), rolling = pinSupport( true );
	fixed.position.set( - W, 0, 0 );
	rolling.position.set( W, 0, 0 );
	layBar( bars[ 0 ], - W, 0, W, 0, 0 );
	layBar( bars[ 1 ], - W, 0, 0, H, 1 );
	layBar( bars[ 2 ], W, 0, 0, H, - 1 );
	s.root.add( ...bars, ...pins, fixed, rolling, part( groundPlate( 620 ), GHOST ) );
	stressHex();

	const handle = new Handle( {
		x: 0.5, y: 0.3,
		limit( p, f ) {

			s.toModel( p.x * f.width, p.y * f.width, m );
			let hx = m.x, hy = m.y - H;
			const k = Math.min( 1, 170 / ( Math.hypot( hx, hy ) || 1 ) );
			hx *= k;
			hy *= k;
			if ( Math.hypot( hx, hy ) < 12 ) hx = hy = 0;
			state.hx = hx;
			state.hy = hy;
			s.toFigure( hx, H + hy, m );
			p.x = m.x / f.width;
			p.y = m.y / f.width;
			return p;

		}
	} );

	const fig = new Figure( container, {
		aspect: 1.5,
		label: 'A triangle of three pinned bars on two supports, coloured by the tension or compression a draggable load puts in each bar',
		draw( f, ctx ) {

			solver.clear();
			solver.node( - W / 1000, 0 );
			solver.node( W / 1000, 0 );
			solver.node( 0, H / 1000 );
			solver.member( 0, 1, 1e7, 0 );
			solver.member( 0, 2, 1e7, 0 );
			solver.member( 1, 2, 1e7, 0 );
			solver.fix( 0, 0 );
			solver.fix( 0, 1 );
			solver.fix( 1, 1 );
			solver.load( 2, state.hx * FORCE_PER_MM, state.hy * FORCE_PER_MM );
			solver.solve();
			recolorAll( bars, solver );

			s.aim( f );
			f.renderScene( s.scene, s.camera );
			barForce( ctx, s, bars[ 0 ], solver.tension( 0 ), - W, 0, W, 0, 1, true );
			barForce( ctx, s, bars[ 1 ], solver.tension( 1 ), - W, 0, 0, H, 1, true );
			barForce( ctx, s, bars[ 2 ], solver.tension( 2 ), W, 0, 0, H, - 1, true );
			solver.reaction( 0, r );
			supportForce( ctx, s, - W, - 122, 0, - 1, - r.y, P.c2 );
			supportForce( ctx, s, - W - 70, - 93, - 1, 0, r.x, P.c2 );
			solver.reaction( 1, r );
			supportForce( ctx, s, W, - 122, 0, - 1, - r.y, P.c2 );

			s.toFigure( 0, H, _s0 );
			s.toFigure( state.hx, H + state.hy, _s1 );
			forceArrow( ctx, _s0.x, _s0.y, _s1.x, _s1.y, P.c5 );
			if ( ! handle.active ) {

				handle.x = _s1.x / f.width;
				handle.y = _s1.y / f.width;

			}

			drawHandle( ctx, handle, f, P.c5 );
			const size = labelSize( 16 ), pull = Math.round( Math.hypot( state.hx, state.hy ) * FORCE_PER_MM );
			label( ctx, `load of ${ pull } N`, f.width - size * 0.9, size * 1.2, { color: shade( P.c5, 0.9 ), size, align: 'right', halo: 0 } );
			barKey( f, ctx );

		}
	} );
	fig.addHandle( handle );
	return fig;

}

/** Colours every bar by its tension before the scene is rendered. */
function recolorAll( bars, solver ) {

	const hex = stressHex();
	for ( let i = 0; i < bars.length; i ++ ) recolor( bars[ i ], hex[ Math.round( ( clamp( solver.tension( i ) / BAR_RANGE, - 1, 1 ) + 1 ) / 2 * ( LUT_SIZE - 1 ) ) ] );

}

// --- a beam on two supports -------------------------------------------------------------------------

const SPAN = 940, BEAM = 1000; // distance between the supports and length of the beam, mm

/** The trestles a beam lies on: a knife edge at one end and a roller at the other, on a base. */
function trestles() {

	const knife = once( 'knife', () => {

		const s = new Shape();
		s.moveTo( - 30, - 60 );
		s.lineTo( 30, - 60 );
		s.absarc( 0, - 4, 4, - 0.4, Math.PI + 0.4, false );
		s.closePath();
		return parts.extrude( s, 84, { chamfer: 1 } );

	} );
	const block = once( 'rollerBlock', () => {

		const s = new Shape();
		s.moveTo( - 30, - 60 );
		s.lineTo( 30, - 60 );
		s.lineTo( 30, - 22 );
		s.lineTo( - 30, - 22 );
		s.closePath();
		return parts.extrude( s, 84, { chamfer: 1.5 } );

	} );
	const roller = once( 'roller', () => turned( [[ 0, - 42 ], [ 10, - 42 ], [ 11, - 41 ], [ 11, 41 ], [ 10, 42 ], [ 0, 42 ]], 32 ).translate( 0, - 11, 0 ) );
	const base = once( 'trestleBase', () => {

		const s = new Shape();
		s.moveTo( - 540, - 74 );
		s.lineTo( 540, - 74 );
		s.lineTo( 540, - 60 );
		s.lineTo( - 540, - 60 );
		s.closePath();
		return parts.extrude( s, 124, { chamfer: 2 } );

	} );
	const group = new Group(), a = part( knife, GHOST_DARK ), b = part( block, GHOST_DARK ), c = part( roller, '#9C9C9C' );
	a.position.x = - SPAN / 2;
	b.position.x = c.position.x = SPAN / 2;
	group.add( a, b, c, part( base, GHOST ) );
	return group;

}

/**
 * What a beam figure works out for its section.
 *
 * @typedef {Object} BeamSection
 * @property {number} a - Half its height, mm.
 * @property {number} b - Half its width, mm.
 * @property {number} bore - Inside radius as a fraction of the outside, for a tube.
 * @property {number} area - mm².
 * @property {number} inertia - Second moment of area about the bending axis, mm⁴.
 * @property {number} modulus - Young's modulus, Pa.
 * @property {number} load - N.
 * @property {number} at - Where the load sits, mm from the middle.
 * @property {string} color
 */

/**
 * A beam lying on two supports with a load on it, bent to its true shape by the solver.
 *
 * @param {HTMLElement} container
 * @param {Object} o
 * @param {string} o.label
 * @param {Section} o.section - Shape of the cross-section.
 * @param {boolean} [o.hollow=false]
 * @param {number} [o.range] - Colour the beam by stress, with this many MPa at the ends of the key.
 * @param {Object} o.params
 * @param {function(Object, BeamSection):void} o.shape - Fills in the section for the parameters.
 * @param {function(Figure, CanvasRenderingContext2D, Object):void} o.read - Writes the readings; the last argument has
 *     `sag` in mm, `stress` in MPa, `mass` in kg and the section.
 * @return {Figure}
 */
function beamFigure( container, o ) {

	const P = palette(), s = stage( { euler: [ 0.2, - 0.46, 0 ] } ), centre = new Vector3( 0, - 5, 0 );
	const solver = new FrameSolver( 5, 4 ), X = [ - BEAM / 2, - SPAN / 2, 0, SPAN / 2, BEAM / 2 ];
	const hollow = new Sweep( 81, o.section, { hollow: !! o.hollow } ), solid = o.hollow ? new Sweep( 81, o.section ) : hollow, plain = [ 0, 0, 0 ];
	let sweep = hollow;
	const sec = { a: 5, b: 5, bore: 0, area: 1, inertia: 1, modulus: STEEL_E, load: 100, at: 0, color: '#C9CDD2' };
	const info = { sag: 0, stress: 0, mass: 0, sec, tipX: 0, tipY: 0 };
	s.root.add( hollow.mesh, trestles() );
	if ( solid !== hollow ) s.root.add( solid.mesh );
	stressLut();
	stressHex();

	function bend( p ) {

		o.shape( p, sec );
		sweep = sec.bore < 0.03 ? solid : hollow; // a tube with no bore is drawn as the rod it is
		solid.mesh.visible = sweep === solid;
		hollow.mesh.visible = sweep === hollow;
		X[ 2 ] = sec.at;
		solver.clear();
		for ( const x of X ) solver.node( x / 1000, 0 );
		for ( let e = 0; e < 4; e ++ ) solver.member( e, e + 1, sec.modulus * sec.area * 1e-6, sec.modulus * sec.inertia * 1e-12 );
		solver.fix( 1, 0 );
		solver.fix( 1, 1 );
		solver.fix( 3, 1 );
		solver.load( 2, 0, - sec.load );
		solver.solve();
		let e = 0;
		info.stress = 0;
		for ( let i = 0; i < sweep.rings; i ++ ) {

			const x = lerp( X[ 0 ], X[ 4 ], i / ( sweep.rings - 1 ) );
			while ( e < 3 && x > X[ e + 1 ] ) e ++;
			const t = ( x - X[ e ] ) / ( X[ e + 1 ] - X[ e ] ), bending = - solver.moment( e, t ) * 1000 * sec.a / sec.inertia;
			solver.displacement( e, t, _d );
			sweep.px[ i ] = x + _d.x * 1000;
			sweep.py[ i ] = sec.a + _d.y * 1000;
			sweep.a[ i ] = sec.a;
			sweep.b[ i ] = sec.b;
			sweep.s1[ i ] = o.range ? bending / o.range : 0;
			info.stress = Math.max( info.stress, Math.abs( bending ) );

		}

		squareRings( sweep );
		sweep.bore = sec.bore;
		sweep.update( o.range ? stressLut() : linear( sec.color, plain ) );
		info.sag = - solver.u[ 7 ] * 1000;
		info.mass = sec.area * 1e-6 * BEAM / 1000 * STEEL_DENSITY * ( sec.density || 1 );
		info.tipX = sec.at + solver.u[ 6 ] * 1000;
		info.tipY = 2 * sec.a + solver.u[ 7 ] * 1000;

	}

	const fig = new Figure( container, {
		aspect: 1.9,
		control: s.control,
		label: o.label,
		params: o.params,
		onParam( f ) {

			f.state.fresh = false;

		},
		draw( f, ctx ) {

			if ( ! f.state.fresh ) {

				bend( f.params );
				f.state.fresh = true;

			}

			s.frame( f, 290, centre );
			f.renderScene( s.scene, s.camera );
			toScreen( f, s.root, s.camera, info.tipX, info.tipY + 3, 0, _s1 );
			toScreen( f, s.root, s.camera, info.tipX, info.tipY + 3 + 40 + sec.load * 0.45, 0, _s0 );
			forceArrow( ctx, _s0.x, _s0.y, _s1.x, _s1.y, P.c5, Math.min( 1, f.width / 560 ) );
			label( ctx, `${ Math.round( sec.load ) } N`, _s0.x, _s0.y - labelSize( 15 ) * 0.8, { color: shade( P.c5, 0.9 ), size: labelSize( 15 ) } );
			if ( o.range ) stressKey( ctx, labelSize( 13 ), f.height - labelSize( 13 ) * 2.6 - 9, Math.min( 150, f.width * 0.3 ), o.range );
			o.read( f, ctx, info );

		}
	} );
	return fig;

}

/** Writes readings one under another in the top left corner of a figure. */
function readings( f, ctx, lines ) {

	const P = palette(), size = labelSize( 16 );
	for ( let i = 0; i < lines.length; i ++ ) label( ctx, lines[ i ], size * 0.9, size * ( 1.2 + i * 1.45 ), { color: i === 0 ? P.text : P.muted, size, weight: i === 0 ? 500 : 400, align: 'left', halo: 0 } );

}

/** A length in millimetres as text, with a decimal only where it is short. */
const millimetres = ( v ) => `${ v < 9.95 ? v.toFixed( 1 ) : Math.round( v ) } mm`;

/** A mass as text. */
const kilograms = ( v ) => `${ v.toFixed( 2 ) } kg`;

const METALS = [
	{ name: 'steel', modulus: 200e9, density: 1, color: '#C6CACF' },
	{ name: 'titanium', modulus: 114e9, density: 4500 / STEEL_DENSITY, color: '#B9B5AB' },
	{ name: 'aluminium', modulus: 70e9, density: 2700 / STEEL_DENSITY, color: '#DFE2E6' }
];

// --- drawings of what goes on inside a beam -----------------------------------------------------------

/**
 * A short length of beam bent between two moments, with lines drawn along it that show its
 * top being squeezed and its underside stretched, and those lines laid out straight below.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} bendEl - Element for the slider of the bend.
 * @return {Figure}
 */
function fibreFigure( container, bendEl ) {

	const P = palette(), FIBRES = 9;
	stressHex();
	const fig = new Figure( container, {
		aspect: 1.7,
		label: 'A length of beam bent by a moment at each end: lines along its top get shorter and lines along its underside get longer',
		params: { bend: 0.5 },
		draw( f, ctx ) {

			const hex = stressHex(), w = f.width, h = f.height, size = labelSize( 15 ), wide = w >= 520;
			const L = w * 0.5, depth = L * 0.26, cx = w * 0.5, cy = h * 0.3, angle = f.params.bend * 0.9; // the angle the piece is bent through
			const R = angle > 1e-4 ? L / angle : 1e9, strain = depth / 2 / R; // of the outermost lines
			// a point of the piece: `along` from - 0.5 to 0.5, `up` from - 0.5 (underside) to 0.5 (top)
			const at = ( along, up, out ) => {

				const phi = along * angle, r = R - up * depth;
				out.x = cx + r * Math.sin( phi );
				out.y = cy - depth * 0.1 - ( R - r * Math.cos( phi ) ) + depth * 0.35 * f.params.bend;
				return out;

			};

			const trace = ( up, from, to, first ) => {

				for ( let i = 0; i <= 32; i ++ ) {

					at( lerp( from, to, i / 32 ), up, _s0 );
					i === 0 && first ? ctx.moveTo( _s0.x, _s0.y ) : ctx.lineTo( _s0.x, _s0.y );

				}

			};

			ctx.beginPath();
			trace( 0.5, - 0.5, 0.5, true );
			trace( - 0.5, 0.5, - 0.5, false );
			ctx.closePath();
			ctx.fillStyle = '#DDDDDD';
			ctx.fill();
			for ( let i = 0; i < FIBRES; i ++ ) {

				const up = ( i / ( FIBRES - 1 ) - 0.5 ) * 0.86, v = - up / 0.5 * f.params.bend;
				if ( i === ( FIBRES - 1 ) / 2 ) continue;
				ctx.beginPath();
				trace( up, - 0.5, 0.5, true );
				ctx.lineWidth = 2;
				ctx.strokeStyle = mix( '#A8A8A8', hex[ Math.round( ( clamp( v * 1.25, - 1, 1 ) + 1 ) / 2 * ( LUT_SIZE - 1 ) ) ], smoothstep( 0, 0.15, f.params.bend ) );
				ctx.stroke();

			}

			ctx.beginPath();
			trace( 0, - 0.5, 0.5, true );
			ctx.setLineDash( [ 7, 5 ] );
			ctx.lineWidth = 1.6;
			ctx.strokeStyle = P.ink;
			ctx.stroke();
			ctx.setLineDash( [] );
			ctx.beginPath();
			trace( 0.5, - 0.5, 0.5, true );
			trace( - 0.5, 0.5, - 0.5, false );
			ctx.closePath();
			ctx.lineWidth = 1.5;
			ctx.strokeStyle = '#777777';
			ctx.stroke();

			// the moments that bend it, one at each end
			const turn = 0.5 + 3.4 * f.params.bend, k = Math.min( 1, w / 620 );
			at( - 0.5, 0, _s0 );
			turnArrow( ctx, _s0.x - depth * 0.62, _s0.y, depth * 0.3, Math.PI * 0.5 - 0.2, turn, P.c5, k );
			at( 0.5, 0, _s0 );
			turnArrow( ctx, _s0.x + depth * 0.62, _s0.y, depth * 0.3, Math.PI * 0.5 + 0.2, - turn, P.c5, k );

			// the top, middle and bottom lines laid out straight, against their length before bending
			const y0 = h * 0.7, gap = size * 1.75, x0 = cx - L / 2, names = [ 'top', 'middle', 'underside' ];
			line( ctx, x0, y0 - gap * 0.7, x0, y0 + gap * 2.7, withAlpha( P.ink, 0.3 ), 1 );
			line( ctx, x0 + L, y0 - gap * 0.7, x0 + L, y0 + gap * 2.7, withAlpha( P.ink, 0.3 ), 1, [ 4, 4 ] );
			for ( let i = 0; i < 3; i ++ ) {

				const e = ( i - 1 ) * strain * 0.86, y = y0 + i * gap, color = i === 1 ? P.ink : shade( i === 0 ? P.c3 : P.c1, 0.92 );
				line( ctx, x0, y, x0 + L * ( 1 + e ), y, color, i === 1 ? 1.6 : 3, i === 1 ? [ 7, 5 ] : null );
				if ( wide ) label( ctx, names[ i ], x0 - size * 0.6, y, { color, size, align: 'right', halo: 0 } );
				const percent = e * 100, text = i === 1 ? 'same length' : `${ Math.abs( percent ).toFixed( 1 ) } % ${ i === 0 ? 'shorter' : 'longer' }`;
				label( ctx, text, x0 + L * ( 1 + Math.max( e, 0 ) ) + size * 0.6, y, { color, size, align: 'left', halo: 0 } );

			}

		}
	} );
	fig.slider( bendEl, 'bend', { label: 'How far the beam is bent', format: ( t ) => `${ Math.round( t * 100 ) } percent`, color: P.c5 } );
	return fig;

}

/**
 * A beam on two supports cut through at a chosen place, with the shear force and the bending
 * moment that the missing part puts on the cut face, and the moment along the whole beam below.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} cutEl - Element for the slider of the cut.
 * @param {HTMLElement} loadEl - Element for the slider of where the load sits.
 * @return {Figure}
 */
function cutFigure( container, cutEl, loadEl ) {

	const P = palette(), LOAD = 400, LENGTH = 1; // N, m
	const fig = new Figure( container, {
		aspect: 1.45,
		label: 'A loaded beam on two supports, cut open to show the shear force and bending moment inside it, above a plot of the moment along the beam',
		params: { cut: 0.36, load: 0.6 },
		draw( f, ctx ) {

			const w = f.width, h = f.height, size = labelSize( 15 ), k = Math.min( 1, w / 620 );
			const x0 = w * 0.14, L = w * 0.72, depth = Math.max( 14, h * 0.058 ), y1 = h * 0.27, y2 = h * 0.56, y3 = h * 0.93;
			const a = f.params.load, c = f.params.cut, left = LOAD * ( 1 - a ), right = LOAD * a; // what each support carries
			const shear = c < a ? left : - right, moment = c < a ? left * c * LENGTH : right * ( 1 - c ) * LENGTH, peak = LOAD * a * ( 1 - a ) * LENGTH;
			const reach = h * 0.13 / LOAD, teal = P.c2, slab = ( x, y, width, alpha ) => {

				ctx.globalAlpha = alpha;
				const g = ctx.createLinearGradient( 0, y - depth / 2, 0, y + depth / 2 );
				g.addColorStop( 0, '#E6E6E6' );
				g.addColorStop( 0.35, '#DCDCDC' );
				g.addColorStop( 1, '#BEBEBE' );
				ctx.fillStyle = g;
				ctx.fillRect( x, y - depth / 2, width, depth );
				ctx.lineWidth = 1.3;
				ctx.strokeStyle = '#666666';
				ctx.strokeRect( x, y - depth / 2, width, depth );
				ctx.globalAlpha = 1;

			};

			// the whole beam, its load and the push of each support
			slab( x0, y1, L, 1 );
			forceArrow( ctx, x0 + L * a, y1 - depth / 2 - LOAD * reach, x0 + L * a, y1 - depth / 2 - 1, P.c5, k );
			forceArrow( ctx, x0, y1 + depth / 2 + left * reach, x0, y1 + depth / 2 + 1, teal, k );
			forceArrow( ctx, x0 + L, y1 + depth / 2 + right * reach, x0 + L, y1 + depth / 2 + 1, teal, k );
			label( ctx, `${ LOAD } N`, x0 + L * a, y1 - depth / 2 - LOAD * reach - size * 0.8, { color: shade( P.c5, 0.9 ), size } );
			label( ctx, `${ Math.round( left ) } N`, x0 - size * 0.7, y1 + depth / 2 + size * 1.1, { color: shade( teal, 0.85 ), size, align: 'right' } );
			label( ctx, `${ Math.round( right ) } N`, x0 + L + size * 0.7, y1 + depth / 2 + size * 1.1, { color: shade( teal, 0.85 ), size, align: 'left' } );
			line( ctx, x0 + L * c, y1 - depth * 1.4, x0 + L * c, y1 + depth * 1.4, P.ink, 1.3, [ 4, 4 ] );

			// the part to the left of the cut on its own, with what the rest of the beam does to its cut face
			slab( x0 + L * c, y2, L * ( 1 - c ), 0.22 );
			slab( x0, y2, L * c, 1 );
			forceArrow( ctx, x0, y2 + depth / 2 + left * reach, x0, y2 + depth / 2 + 1, teal, k );
			if ( a < c ) forceArrow( ctx, x0 + L * a, y2 - depth / 2 - LOAD * reach, x0 + L * a, y2 - depth / 2 - 1, P.c5, k );
			const xc = x0 + L * c, yellow = shade( P.c0, 0.95 ), pink = P.c4;
			if ( shear > 0 ) forceArrow( ctx, xc + 3, y2 - depth / 2, xc + 3, y2 - depth / 2 + shear * reach, yellow, k );
			else forceArrow( ctx, xc + 3, y2 + depth / 2, xc + 3, y2 + depth / 2 + shear * reach, yellow, k );
			const turn = 3.6 * moment / ( LOAD * LENGTH / 4 ), r = depth * 1.5 + 6;
			turnArrow( ctx, xc + r * 0.55, y2, r, Math.PI * 0.5, - Math.min( turn, 4.6 ), pink, k );
			const tx = Math.min( xc + r * 1.6 + size * 0.8, w - size * 10.5 ), ty = y2 + ( xc + r * 1.6 + size * 0.8 > w - size * 10.5 ? r + size * 1.2 : 0 );
			label( ctx, `shear ${ numeral( Math.abs( shear ) ) } N`, tx, ty - size * 0.75, { color: shade( P.c0, 0.75 ), size, align: 'left' } );
			label( ctx, `moment ${ numeral( moment ) } N m`, tx, ty + size * 0.75, { color: shade( pink, 0.85 ), size, align: 'left' } );

			// the bending moment along the beam: it grows from nothing at each support to its most under the load
			const top = h * 0.76, tall = y3 - top, py = ( v ) => y3 - tall * v / ( LOAD * LENGTH / 4 );
			ctx.beginPath();
			ctx.moveTo( x0, y3 );
			ctx.lineTo( x0 + L * a, py( peak ) );
			ctx.lineTo( x0 + L, y3 );
			ctx.closePath();
			ctx.fillStyle = withAlpha( pink, 0.16 );
			ctx.fill();
			ctx.lineWidth = 2.2;
			ctx.strokeStyle = pink;
			ctx.beginPath();
			ctx.moveTo( x0, y3 );
			ctx.lineTo( x0 + L * a, py( peak ) );
			ctx.lineTo( x0 + L, y3 );
			ctx.stroke();
			line( ctx, x0, y3, x0 + L, y3, withAlpha( P.ink, 0.35 ), 1 );
			line( ctx, xc, y3, xc, py( moment ), withAlpha( P.ink, 0.5 ), 1 );
			circle( ctx, xc, py( moment ), 4.5, pink );
			label( ctx, 'bending moment', x0, top - size * 0.3, { color: shade( pink, 0.85 ), size, align: 'left', baseline: 'bottom', halo: 0 } );

		}
	} );
	fig.slider( cutEl, 'cut', { label: 'Where the beam is cut', map: ( t ) => 0.06 + t * 0.88, unmap: ( v ) => ( v - 0.06 ) / 0.88, format: ( t ) => `${ Math.round( ( 0.06 + t * 0.88 ) * 100 ) } percent of the way along`, color: P.c4 } );
	fig.slider( loadEl, 'load', { label: 'Where the load sits', map: ( t ) => 0.15 + t * 0.7, unmap: ( v ) => ( v - 0.15 ) / 0.7, format: ( t ) => `${ Math.round( ( 0.15 + t * 0.7 ) * 100 ) } percent of the way along`, color: P.c5 } );
	return fig;

}

// --- twisting ------------------------------------------------------------------------------------------

/**
 * A rod held in a block at one end and twisted by a lever at the other, as a solid rod or as a
 * tube made from the same amount of steel.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} torqueEl - Element for the slider of the torque.
 * @param {HTMLElement} kindEl - Element for the choice between rod and tube.
 * @return {Figure}
 */
function twistFigure( container, torqueEl, kindEl ) {

	const P = palette(), s = stage( { euler: [ 0.3, - 0.62, 0 ] } ), centre = new Vector3( - 70, 5, 40 ), LENGTH = 420, ARM = 150, AREA = Math.PI * 16;
	const solid = new Sweep( 61, ROUND_FINE ), tube = new Sweep( 61, ROUND_FINE, { hollow: true } ), steel = linear( '#CBCFD4' );
	solid.stripe = tube.stripe = 10;
	solid.stripeColor = tube.stripeColor = linear( P.c3 );
	const block = part( once( 'twistBlock', () => {

		const shape = new Shape();
		shape.moveTo( - 40, - 55 );
		shape.lineTo( 40, - 55 );
		shape.lineTo( 40, 35 );
		shape.lineTo( - 40, 35 );
		shape.closePath();
		return parts.extrude( shape, 70, { chamfer: 3 } ).rotateY( Math.PI / 2 );

	} ), GHOST_DARK );
	block.position.x = - LENGTH / 2 - 35;
	const lever = part( once( 'twistLever', () => {

		const shape = linkShape( 0, 0, 20, ARM, 0, 10 );
		return parts.extrude( shape, 16, { chamfer: 2 } ).rotateY( - Math.PI / 2 );

	} ), GHOST );
	lever.position.x = LENGTH / 2 - 12;
	s.root.add( solid.mesh, tube.mesh, block, lever );
	let twist = 0, stress = 0, outer = 6;

	function wring( p ) {

		const hollow = p.kind === 1, bore = hollow ? 0.9 : 0, sweep = hollow ? tube : solid;
		outer = Math.sqrt( AREA / ( Math.PI * ( 1 - bore * bore ) ) );
		const J = Math.PI / 2 * outer ** 4 * ( 1 - bore ** 4 ); // polar second moment of area, mm⁴
		twist = p.torque * LENGTH / 1000 / ( STEEL_G * J * 1e-12 );
		stress = p.torque * 1000 * outer / J;
		solid.mesh.visible = ! hollow;
		tube.mesh.visible = hollow;
		sweep.bore = bore;
		for ( let i = 0; i < sweep.rings; i ++ ) {

			const t = i / ( sweep.rings - 1 ), phi = twist * t;
			sweep.px[ i ] = ( t - 0.5 ) * LENGTH;
			sweep.nx[ i ] = sweep.bx[ i ] = 0;
			sweep.ny[ i ] = sweep.bz[ i ] = Math.cos( phi );
			sweep.nz[ i ] = Math.sin( phi );
			sweep.by[ i ] = - Math.sin( phi );
			sweep.a[ i ] = sweep.b[ i ] = outer;

		}

		sweep.update( steel );
		lever.rotation.x = twist;

	}

	const fig = new Figure( container, {
		aspect: 1.7,
		control: s.control,
		label: 'A steel rod clamped at one end and twisted by a force on a lever at the other, with lines along it that wind into spirals',
		params: { torque: 12, kind: 0 },
		onParam( f ) {

			f.state.fresh = false;

		},
		draw( f, ctx ) {

			if ( ! f.state.fresh ) {

				wring( f.params );
				f.state.fresh = true;

			}

			s.frame( f, 170, centre );
			f.renderScene( s.scene, s.camera );
			const force = f.params.torque / ( ARM / 1000 ), x = LENGTH / 2 - 12, y = - ARM * Math.sin( twist ), z = ARM * Math.cos( twist );
			toScreen( f, s.root, s.camera, x, y + 14, z, _s1 );
			toScreen( f, s.root, s.camera, x, y + 14 + 24 + force * 0.3, z, _s0 );
			forceArrow( ctx, _s0.x, _s0.y, _s1.x, _s1.y, P.c5, Math.min( 1, f.width / 560 ) );
			label( ctx, `${ Math.round( force ) } N`, _s0.x, _s0.y - labelSize( 15 ) * 0.8, { color: shade( P.c5, 0.9 ), size: labelSize( 15 ) } );
			readings( f, ctx, [ `twists ${ ( twist / DEG ).toFixed( 1 ) }°`, `torque ${ f.params.torque } N m`, `up to ${ Math.round( stress ) } MPa` ] );
			const size = labelSize( 16 );
			sectionGlyph( ctx, f.width - size * 2.4, f.height - size * 2.4, outer * 2, f.params.kind ? 0.9 : 0, '#9AA0A6' );

		}
	} );
	fig.slider( torqueEl, 'torque', { label: 'Torque on the rod', map: ( t ) => Math.round( t * 20 ), unmap: ( v ) => v / 20, format: ( t ) => `${ Math.round( t * 20 ) } newton metres`, color: P.c5 } );
	fig.segmented( kindEl, 'kind', [ 'Solid rod', 'Tube of the same weight' ], { label: 'Section of the rod' } );
	return fig;

}


/** The section of a round rod or tube, for a beam figure. */
function roundBeam( sec, outer, bore ) {

	sec.a = sec.b = outer;
	sec.bore = bore;
	sec.area = Math.PI * outer * outer * ( 1 - bore * bore );
	sec.inertia = Math.PI / 4 * outer ** 4 * ( 1 - bore ** 4 );

}

export const figures = [
	{
		id: 'frame-bare',
		title: 'The frame',
		text: 'The <span class="naz-c3">frame</span> is the part of a bicycle that holds everything else in place, and on almost every bicycle built in the last hundred and thirty years it is made of the same handful of thin tubes, which you can turn round by dragging to see how each pair of stays passes either side of the rear wheel.',
		controls: [],
		build( container ) {

			const P = palette();
			return bikeFigure( container, {
				label: 'A road bicycle with its frame picked out in colour and each tube named',
				nodes: frameNodes(),
				tubes: diamondTubes(),
				draw( f, ctx, kit ) {

					const size = labelSize( 15 );
					for ( const [ name, x, y, lx, ly ] of TUBE_NAMES ) {

						toScreen( f, kit.root, kit.camera, x, y, 0, _s0 );
						toScreen( f, kit.root, kit.camera, lx, ly, 0, _s1 );
						line( ctx, _s0.x, _s0.y, _s1.x, _s1.y, withAlpha( P.ink, 0.5 ), 1 );
						circle( ctx, _s0.x, _s0.y, 2.4, P.ink );
						label( ctx, name, _s1.x + ( lx < x ? - 5 : 5 ), _s1.y, { color: P.text, size, align: lx < x ? 'right' : 'left' } );

					}

				}
			} );

		}
	},
	{
		id: 'frame-loads',
		title: 'Where the loads come in',
		text: 'A rider leans on a bicycle in three places, the saddle, the handlebars and the pedals, and the road <span class="naz-c2">pushes back</span> through the two axles, so the whole job of the frame is to carry those <span class="naz-c5">loads</span> between five points, and the slider moves the rider from sitting to standing on the pedals to show how the loads shift while their sum stays the same.',
		controls: [ 'slider' ],
		build( container, standEl ) {

			const P = palette(), w = { saddle: 0, hands: 0, pedals: 0 };
			const fig = bikeFigure( container, {
				label: 'A bicycle with the weight of its rider on the saddle, handlebars and pedals, and the road pushing up on each wheel',
				nodes: frameNodes(),
				tubes: diamondTubes(),
				euler: [ 0.06, - 0.3, 0 ],
				params: { standing: 0.15 },
				solve( bike, p ) {

					w.pedals = RIDER * lerp( 0.1, 0.8, p.standing );
					w.hands = RIDER * lerp( 0.12, 0.2, p.standing );
					w.saddle = RIDER - w.pedals - w.hands;
					bike.rebuild();
					onWheels( bike );
					bike.load( 'P', 0, - w.saddle );
					bike.load( 'H', 0, - w.hands );
					bike.load( 'B', 0, - w.pedals );
					bike.solve();
					return 0;

				},
				draw( f, ctx, kit ) {

					const size = labelSize( 15 ), red = shade( P.c5, 0.9 ), teal = shade( P.c2, 0.85 ), up = size * 0.8;
					toScreen( f, kit.root, kit.camera, - 830, GROUND, 0, _s0 );
					toScreen( f, kit.root, kit.camera, 1010, GROUND, 0, _s1 );
					line( ctx, _s0.x, _s0.y, _s1.x, _s1.y, withAlpha( P.ink, 0.3 ), 1.2 );
					let p = kit.force( 'P', 0, - w.saddle, P.c5, - 12, 40 );
					label( ctx, `${ Math.round( w.saddle ) } N`, p.x, p.y - up, { color: red, size, alpha: smoothstep( 15, 40, w.saddle ) } );
					p = kit.force( 'H', 0, - w.hands, P.c5, 95, 34 );
					label( ctx, `${ Math.round( w.hands ) } N`, p.x, p.y - up, { color: red, size } );
					kit.force( 'B', 0, - w.pedals / 2, P.c5, - 170, 13, - 112 );
					p = kit.force( 'B', 0, - w.pedals / 2, P.c5, 170, 13, 112 );
					label( ctx, `${ Math.round( w.pedals ) } N on the pedals`, p.x + size * 0.6, p.y - up * 0.2, { color: red, size, align: 'left' } );
					kit.bike.reaction( 'R', _r );
					roadForce( kit, 'R', 0, _r.y, P.c2 );
					label( ctx, `${ Math.round( _r.y ) } N`, _s0.x + size * 0.8, _s0.y - up * 0.4, { color: teal, size, align: 'left' } );
					kit.bike.reaction( 'F', _r );
					roadForce( kit, 'F', 0, _r.y, P.c2 );
					label( ctx, `${ Math.round( _r.y ) } N`, _s0.x + size * 0.8, _s0.y - up * 0.4, { color: teal, size, align: 'left' } );

				}
			} );
			fig.slider( standEl, 'standing', { label: 'From sitting to standing on the pedals', format: ( t ) => `${ Math.round( lerp( 10, 80, t ) ) } percent of the weight on the pedals`, color: P.c5 } );
			return fig;

		}
	},
	{
		id: 'frame-square',
		title: 'Bars and pins',
		text: 'The easiest structure to understand is one of straight bars joined by pins that leave them free to turn, and four such bars made into a square show the trouble with it at once, because nothing stops the square from folding flat when you let go of its corner, whereas a fifth bar across the diagonal can only let it fold by getting longer or shorter, which steel does not do willingly.',
		controls: [ 'segmented' ],
		build: ( container, modeEl ) => squareFigure( container, modeEl )
	},
	{
		id: 'frame-triangle',
		title: 'The triangle',
		text: 'Three bars pinned into a triangle cannot change shape at all, so whichever way you drag the <span class="naz-c5">load</span> on its top corner each bar answers with a plain pull or push along its own length, being <span class="naz-c1">stretched</span> or <span class="naz-c3">squeezed</span> and never bent, which is the most sparing way there is for a thin piece of metal to carry a force.',
		controls: [],
		build: ( container ) => triangleFigure( container )
	},
	{
		id: 'frame-simple',
		title: 'The simplest frame',
		text: 'A bicycle offers no such luck, since its five points are best joined by one long <span class="naz-c3">tube</span> from the head tube to the rear axle with the seat tube standing across it, and a <span class="naz-c5">weight</span> on the saddle then pushes on the middle of that long tube and bends it like a plank laid between two trestles, so that only much fatter and heavier tubes keep the saddle from sinking.',
		controls: [ 'slider', 'slider' ],
		build: ( container, loadEl, radiusEl ) => crossFigure( container, loadEl, radiusEl, false )
	},
	{
		id: 'frame-bending',
		title: 'Bending a rod',
		text: 'To see why bending is so costly, lay a rod one metre long and as thick as a finger across two supports and press on its middle, and it <span class="naz-c5">sags</span> by centimetres under a load it could carry lengthwise without visibly moving, by an amount that depends on its metal, steel being nearly twice as stiff as titanium and nearly three times as stiff as aluminium.',
		controls: [ 'slider', 'segmented' ],
		build( container, loadEl, metalEl ) {

			const P = palette();
			const fig = beamFigure( container, {
				label: 'A thin metal rod on two supports sagging under a load on its middle',
				section: ROUND_FINE,
				params: { load: 60, metal: 0 },
				shape( p, sec ) {

					const metal = METALS[ p.metal ];
					roundBeam( sec, 5, 0 );
					sec.modulus = metal.modulus;
					sec.density = metal.density;
					sec.color = metal.color;
					sec.load = p.load;

				},
				read: ( f, ctx, info ) => readings( f, ctx, [ `sags ${ millimetres( info.sag ) }`, `${ METALS[ f.params.metal ].name } rod, 10 mm thick` ] )
			} );
			fig.slider( loadEl, 'load', { label: 'Load on the rod', map: ( t ) => Math.round( t * 20 ) * 5, unmap: ( v ) => v / 100, format: ( t ) => `${ Math.round( t * 20 ) * 5 } newtons`, color: P.c5 } );
			fig.segmented( metalEl, 'metal', [ 'Steel', 'Titanium', 'Aluminium' ], { label: 'Metal of the rod' } );
			return fig;

		}
	},
	{
		id: 'frame-fibres',
		title: 'Squeezed above, stretched below',
		text: 'Bending is hard on a beam because of what it does to the metal inside, which you can follow on lines drawn along a short length of it, since the <span class="naz-c5">moments</span> that bend it make the lines near the top <span class="naz-c3">shorter</span> and those near the underside <span class="naz-c1">longer</span> and leave the dashed line through the middle as long as it was, so that the metal works hardest at the two surfaces and hardly at all near that middle line.',
		controls: [ 'slider' ],
		build: ( container, bendEl ) => fibreFigure( container, bendEl )
	},
	{
		id: 'frame-internal',
		title: 'Shear and moment inside a beam',
		text: 'Cutting a loaded beam in two in the mind shows what its metal has to pass on, because the piece to the left of the cut stays still only if the rest of the beam puts on its cut face a <span class="naz-c0">shear force</span> to balance the push of the support and a <span class="naz-c4">bending moment</span> to stop it turning, and that moment grows with the distance from the support until it is greatest under the <span class="naz-c5">load</span>.',
		controls: [ 'slider', 'slider' ],
		build: ( container, cutEl, loadEl ) => cutFigure( container, cutEl, loadEl )
	},
	{
		id: 'frame-depth',
		title: 'The same steel, laid flat or on edge',
		text: 'Since the metal far from the middle line does nearly all the work, the shape of a beam matters much more than the amount of metal in it, and a flat steel strip that sags deeply under this <span class="naz-c5">load</span> becomes dozens of times stiffer when the slider stands the same strip on its edge, because its stiffness grows with the cube of its depth.',
		controls: [ 'slider' ],
		build( container, depthEl ) {

			const P = palette();
			const fig = beamFigure( container, {
				label: 'A steel strip of fixed cross-section area on two supports, laid flat or stood on edge under the same load',
				section: BOX,
				params: { depth: 6 },
				shape( p, sec ) {

					const width = 240 / p.depth;
					sec.a = p.depth / 2;
					sec.b = width / 2;
					sec.area = 240;
					sec.inertia = width * p.depth ** 3 / 12;
					sec.load = 300;

				},
				read( f, ctx, info ) {

					const size = labelSize( 16 ), k = 1.3, d = f.params.depth, w = 240 / d;
					readings( f, ctx, [ `sags ${ millimetres( info.sag ) }`, `${ d.toFixed( 0 ) } mm deep, ${ w.toFixed( 0 ) } mm wide`, `${ kilograms( info.mass ) } of steel` ] );
					ctx.fillStyle = '#9AA0A6';
					ctx.fillRect( f.width - size * 2.8 - w * k / 2, f.height - size * 2.6 - d * k / 2, w * k, d * k );

				}
			} );
			fig.slider( depthEl, 'depth', { label: 'Depth of the strip', map: ( t ) => Math.round( 6 + t * 34 ), unmap: ( v ) => ( v - 6 ) / 34, format: ( t ) => `${ Math.round( 6 + t * 34 ) } millimetres deep`, color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'frame-rod',
		title: 'A thicker rod',
		text: 'A round rod has no edge to stand on, and the only way to make it stiffer is to make it thicker, which works very well, since doubling its radius makes it sixteen times as stiff, and very wastefully, since the same doubling makes it four times as heavy while most of the added steel sits near the middle where it does little.',
		controls: [ 'slider' ],
		build( container, radiusEl ) {

			const P = palette();
			const fig = beamFigure( container, {
				label: 'A solid steel rod on two supports under a fixed load, with its radius set by a slider',
				section: ROUND_FINE,
				params: { radius: 5 },
				shape( p, sec ) {

					roundBeam( sec, p.radius, 0 );
					sec.load = 100;

				},
				read( f, ctx, info ) {

					const size = labelSize( 16 );
					readings( f, ctx, [ `sags ${ millimetres( info.sag ) }`, `solid rod, ${ ( f.params.radius * 2 ).toFixed( 0 ) } mm thick`, `${ kilograms( info.mass ) } of steel` ] );
					sectionGlyph( ctx, f.width - size * 2.4, f.height - size * 2.4, f.params.radius * 1.5, 0, '#9AA0A6' );

				}
			} );
			fig.slider( radiusEl, 'radius', { label: 'Radius of the rod', map: ( t ) => 4 + Math.round( t * 12 ) * 0.5, unmap: ( v ) => ( v - 4 ) / 6, format: ( t ) => `${ ( 4 + t * 6 ).toFixed( 1 ) } millimetres`, color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'frame-tube',
		title: 'From a rod to a tube',
		text: 'The way out is to take the idle steel from the middle of the rod and put it at the outside, and the slider does that without adding a gram, turning the solid rod into a wider and wider <span class="naz-c3">tube</span> with a thinner and thinner wall that sags a small fraction as much under the same <span class="naz-c5">load</span>, which is why bicycle frames are made of thin-walled tubes and not of rods.',
		controls: [ 'slider' ],
		build( container, boreEl ) {

			const P = palette();
			const fig = beamFigure( container, {
				label: 'A steel rod on two supports that a slider turns into a tube of the same weight, which sags far less under the same load',
				section: ROUND_FINE,
				hollow: true,
				params: { bore: 0 },
				shape( p, sec ) {

					roundBeam( sec, Math.sqrt( 25 / ( 1 - p.bore * p.bore ) ), p.bore );
					sec.load = 100;

				},
				read( f, ctx, info ) {

					const size = labelSize( 16 ), outer = info.sec.a, bore = f.params.bore;
					readings( f, ctx, [
						`sags ${ millimetres( info.sag ) }`,
						bore < 0.03 ? 'solid rod, 10 mm thick' : `tube ${ ( outer * 2 ).toFixed( 0 ) } mm across, wall ${ ( outer * ( 1 - bore ) ).toFixed( 1 ) } mm`,
						`${ kilograms( info.mass ) } of steel`
					] );
					sectionGlyph( ctx, f.width - size * 2.8, f.height - size * 2.8, outer * 1.5, bore, '#9AA0A6' );

				}
			} );
			fig.slider( boreEl, 'bore', { label: 'How far the steel is moved outwards', map: ( t ) => t * 0.92, unmap: ( v ) => v / 0.92, format: ( t ) => `bore ${ Math.round( t * 92 ) } percent of the outside`, color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'frame-three-point',
		title: 'Stress in a bent rod',
		text: 'The solver that bends these beams also gives the stress at every point of them, shown here from <span class="naz-c3">squeezed</span> through grey to <span class="naz-c1">stretched</span>, and on a rod it shows everything said so far at once, with the top in compression, the underside in tension, a grey middle line, nothing at all beyond the supports and the worst of it right under the <span class="naz-c5">load</span>, wherever you move it.',
		controls: [ 'slider', 'slider' ],
		build( container, loadEl, atEl ) {

			const P = palette();
			const fig = beamFigure( container, {
				label: 'A steel rod on two supports coloured by the stress a movable load puts in it',
				section: ROUND_FINE,
				range: 200,
				params: { load: 140, at: 0 },
				shape( p, sec ) {

					roundBeam( sec, 6, 0 );
					sec.load = p.load;
					sec.at = p.at;

				},
				read: ( f, ctx, info ) => readings( f, ctx, [ `up to ${ Math.round( info.stress ) } MPa`, `sags ${ millimetres( info.sag ) }` ] )
			} );
			fig.slider( loadEl, 'load', { label: 'Load on the rod', map: ( t ) => Math.round( t * 20 ) * 10, unmap: ( v ) => v / 200, format: ( t ) => `${ Math.round( t * 20 ) * 10 } newtons`, color: P.c5 } );
			fig.slider( atEl, 'at', { label: 'Where the load sits', map: ( t ) => Math.round( ( t - 0.5 ) * 76 ) * 10, unmap: ( v ) => v / 760 + 0.5, format: ( t ) => `${ Math.round( t * 100 ) } percent of the way along`, color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'frame-stress-simple',
		title: 'Stress in the simplest frame',
		text: 'Colouring the crossed frame in the same way shows why it is so poor, because the <span class="naz-c5">weight</span> on the saddle leaves the long tube <span class="naz-c1">stretched</span> hard along its underside and <span class="naz-c3">squeezed</span> along its top on both sides of the seat tube, and with slim tubes the stress passes the three hundred megapascals or so at which ordinary steel gives way.',
		controls: [ 'slider', 'slider' ],
		build: ( container, loadEl, radiusEl ) => crossFigure( container, loadEl, radiusEl, true )
	},
	{
		id: 'frame-stress-joint',
		title: 'Where the tubes meet',
		text: 'Adding a top tube and a pair of seat stays turns the frame into two shapes that share the seat tube, and the slider moves the joint where they reach it, which matters a great deal, for when they arrive part of the way up they push on the side of the seat tube and bend it, and the stress fades only as the joint climbs to the top, where the frame at last becomes two near triangles whose tubes are loaded along their length.',
		controls: [ 'slider' ],
		build( container, jointEl ) {

			const P = palette(), frame = jointFrame();
			const fig = bikeFigure( container, {
				label: 'A bicycle frame coloured by stress, with the joint of the top tube and seat stays movable up and down the seat tube',
				nodes: frame.nodes,
				tubes: frame.tubes,
				rear: [ 'B', 'J' ],
				stress: true,
				range: 150,
				params: { joint: 0.45 },
				solve( bike, p ) {

					bike.move( 'J', bike.nodes.S[ 0 ] * p.joint, bike.nodes.S[ 1 ] * p.joint );
					bike.rebuild();
					onWheels( bike );
					bike.load( 'P', 0, - RIDER );
					bike.solve();
					return 12;

				},
				draw( f, ctx, kit ) {

					const size = labelSize( 16 );
					kit.force( 'P', 0, - RIDER, P.c5, - 12, 40 );
					frameReadings( f, ctx, kit );
					label( ctx, `up to ${ Math.round( kit.bike.peak ) } MPa`, size * 0.8, f.height - size * 5.4, { color: P.text, size: labelSize( 14 ), align: 'left' } );

				}
			} );
			fig.slider( jointEl, 'joint', { label: 'Height of the joint on the seat tube', map: ( t ) => 0.3 + t * 0.67, unmap: ( v ) => ( v - 0.3 ) / 0.67, format: ( t ) => `${ Math.round( ( 0.3 + t * 0.67 ) * 100 ) } percent of the way up`, color: P.c3 } );
			return fig;

		}
	},
	{
		id: 'frame-stress-diamond',
		title: 'The diamond frame at work',
		text: 'This is the classic diamond frame with tubes of their real sizes, solved as a frame of beams with its movement drawn hundreds of times larger than life, and it carries a rider sitting, standing on one pedal while the chain hauls the bottom bracket towards the rear axle, with stresses so far below what steel can bear that almost the whole frame stays grey, and it is only hard braking on the front wheel, which bends the fork back like a lever, that brings real colour to the picture.',
		controls: [ 'segmented', 'slider' ],
		build( container, modeEl, massEl ) {

			const P = palette();
			const fig = bikeFigure( container, {
				label: 'A diamond bicycle frame coloured by the stress in its tubes while the rider sits, stands on a pedal or brakes',
				nodes: frameNodes(),
				tubes: diamondTubes(),
				stress: true,
				range: 80,
				params: { mode: 0, mass: 75 },
				solve( bike, p ) {

					ride( bike, p.mode, p.mass * GRAVITY );
					return p.mode === 2 ? 12 : 60;

				},
				draw( f, ctx, kit ) {

					const size = labelSize( 16 ), p = fig.params, W = p.mass * GRAVITY, grey = '#8C8C8C';
					if ( p.mode === 0 ) kit.force( 'P', 0, - W, P.c5, - 12, 40 );
					else if ( p.mode === 1 ) {

						kit.force( 'B', 0, - W, P.c5, 170, 13, 112 );
						kit.force( 'B', - CHAIN * W, 0, P.c0, - 60, 93, 46, 0.11 );

					} else {

						kit.force( 'P', 0, - 0.7 * W, P.c5, - 12, 40 );
						kit.force( 'P', 0.7 * BRAKING * W, 0, P.c5, - 140, 30 );
						kit.force( 'H', 0, - 0.3 * W, P.c5, 95, 34 );
						kit.force( 'H', 0.3 * BRAKING * W, 0, P.c5, 60, 20 );
						roadForce( kit, 'F', - BRAKING * W, 0, grey );

					}

					kit.bike.reaction( 'R', _r );
					roadForce( kit, 'R', 0, _r.y, grey );
					kit.bike.reaction( 'F', _r );
					roadForce( kit, 'F', 0, _r.y, grey );
					frameReadings( f, ctx, kit );
					label( ctx, `up to ${ Math.round( kit.bike.peak ) } MPa`, size * 0.8, f.height - size * 5.4, { color: P.text, size: labelSize( 14 ), align: 'left' } );

				}
			} );
			fig.segmented( modeEl, 'mode', [ 'Sitting', 'Standing on a pedal', 'Braking' ], { label: 'What the rider is doing' } );
			fig.slider( massEl, 'mass', { label: 'Mass of the rider', map: ( t ) => 50 + Math.round( t * 12 ) * 5, unmap: ( v ) => ( v - 50 ) / 60, format: ( t ) => `${ 50 + Math.round( t * 12 ) * 5 } kilograms`, color: P.c5 } );
			return fig;

		}
	},
	{
		id: 'frame-torsion',
		title: 'Twisting',
		text: 'Pedalling and steering also twist the tubes of a frame, and twisting rewards the same trick as bending, because a <span class="naz-c5">force</span> on the lever winds the lines drawn along this clamped rod into spirals, and metal far from the axis resists that winding much better than metal near it, so a tube made from the same steel as the rod twists only a small fraction as far.',
		controls: [ 'slider', 'segmented' ],
		build: ( container, torqueEl, kindEl ) => twistFigure( container, torqueEl, kindEl )
	}
];
