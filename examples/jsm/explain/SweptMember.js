/**
 * Members of a structure as solids that bend: tubes, rods and slabs that are rebuilt in place
 * every frame and coloured, point by point, by the stress inside them.
 *
 * @module explain/SweptMember
 */

import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial } from 'naz.js';
import { LineSegments2 } from 'naz.js/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'naz.js/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'naz.js/addons/lines/LineMaterial.js';
import { silhouette, tint } from './materials.js';
import { getStage } from './Stage.js';
import { mix } from './overlay.js';
import { clamp } from './math.js';

const TAU = Math.PI * 2;

/** One channel of a display colour as the linear value a shader works in. */
const toLinear = ( v ) => v <= 0.04045 ? v / 12.92 : Math.pow( ( v + 0.055 ) / 1.055, 2.4 );

/**
 * A display colour as linear red, green and blue.
 *
 * @param {string} hex - '#RGB' or '#RRGGBB'.
 * @param {Array<number>|Float32Array} [out]
 * @param {number} [offset=0]
 * @return {Array<number>|Float32Array} `out`.
 */
export function linearColor( hex, out = [ 0, 0, 0 ], offset = 0 ) {

	const n = parseInt( mix( hex, hex, 0 ).slice( 1 ), 16 );
	out[ offset ] = toLinear( ( ( n >> 16 ) & 255 ) / 255 );
	out[ offset + 1 ] = toLinear( ( ( n >> 8 ) & 255 ) / 255 );
	out[ offset + 2 ] = toLinear( ( n & 255 ) / 255 );
	return out;

}

/**
 * A scale of colours for a value that may be negative or positive, such as the stress in a
 * member: one colour at each end and a neutral one in the middle.
 *
 * @param {string} low - At -1.
 * @param {string} middle - At 0.
 * @param {string} high - At 1.
 * @param {Object} [o]
 * @param {number} [o.size=255] - Entries; an odd number gives zero an entry of its own.
 * @param {number} [o.power=0.75] - Below 1, small values already show some colour.
 * @return {{size: number, hex: Array<string>, linear: Float32Array, at: function(number):string}} The colours as text and as linear
 *     triples for `SweptMember`, and `at( value )`, which clamps to the scale and looks one up.
 */
export function divergingScale( low, middle, high, { size = 255, power = 0.75 } = {} ) {

	const hex = [], linear = new Float32Array( size * 3 );
	for ( let i = 0; i < size; i ++ ) {

		const v = i / ( size - 1 ) * 2 - 1;
		hex.push( mix( middle, v < 0 ? low : high, Math.pow( Math.abs( v ), power ) ) );
		linearColor( hex[ i ], linear, i * 3 );

	}

	return { size, hex, linear, at: ( value ) => hex[ Math.round( ( clamp( value, - 1, 1 ) + 1 ) / 2 * ( size - 1 ) ) ] };

}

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
 * @typedef {Object} MemberSection
 * @property {number} count
 * @property {Float32Array} u - Across the bending axis, - 1 to 1.
 * @property {Float32Array} v - Along the bending axis, - 1 to 1.
 * @property {Float32Array} nu - Normal.
 * @property {Float32Array} nv
 * @property {Array<number>} corners - Points where the wall turns a hard corner.
 */

/**
 * A round cross-section.
 *
 * @param {number} [count=24]
 * @return {MemberSection} A circle.
 */
export function roundSection( count = 24 ) {

	const u = new Float32Array( count ), v = new Float32Array( count );
	for ( let k = 0; k < count; k ++ ) {

		u[ k ] = Math.cos( k / count * TAU );
		v[ k ] = Math.sin( k / count * TAU );

	}

	return { count, u, v, nu: u, nv: v, corners: [] };

}

/** @return {MemberSection} A rectangle, with two points at each corner so that its faces shade flat. */
export function boxSection() {

	return {
		count: 8,
		u: new Float32Array( [ 1, 1, 1, - 1, - 1, - 1, - 1, 1 ] ),
		v: new Float32Array( [ - 1, 1, 1, 1, 1, - 1, - 1, - 1 ] ),
		nu: new Float32Array( [ 1, 1, 0, 0, - 1, - 1, 0, 0 ] ),
		nv: new Float32Array( [ 0, 0, 1, 1, 0, 0, - 1, - 1 ] ),
		corners: [ 0, 2, 4, 6 ]
	};

}

/**
 * A solid or hollow member swept along a line of rings, rebuilt in place whenever the line
 * bends: a tube of a frame, a rod, a slab. Fill the per-ring arrays (centre `px py pz`, the two
 * axes of the section `nx ny nz` and `bx by bz`, its half sizes `a` and `b` along them, and the
 * stress `s0 + s1 u` across it as a fraction of the colour scale), then call `update`.
 */
export class SweptMember {

	/**
	 * @param {number} rings
	 * @param {MemberSection} section
	 * @param {Object} [o]
	 * @param {boolean} [o.hollow=false] - Give it a bore, sized by `bore` as a fraction of the outside.
	 * @param {boolean} [o.ink=true] - Draw the rims of its ends and its hard corners.
	 * @param {string} [o.line] - Outline colour.
	 */
	constructor( rings, section, { hollow = false, ink = true, line: lineColor = '#5A5A5A' } = {} ) {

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
	 * @param {Float32Array|Array<number>} color - A `divergingScale`'s `linear` table, or one linear colour for the whole member.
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

	/**
	 * Squares the rings to the line through the centres in `px py pz`, with the first axis of each in the XY plane.
	 *
	 * @return {SweptMember} This member.
	 */
	square() {

		const n = this.rings;
		for ( let i = 0; i < n; i ++ ) {

			const p = Math.max( 0, i - 1 ), q = Math.min( n - 1, i + 1 );
			let tx = this.px[ q ] - this.px[ p ], ty = this.py[ q ] - this.py[ p ], tz = this.pz[ q ] - this.pz[ p ];
			const l = Math.hypot( tx, ty, tz ) || 1;
			tx /= l;
			ty /= l;
			tz /= l;
			const h = Math.hypot( tx, ty ) || 1;
			this.nx[ i ] = - ty / h;
			this.ny[ i ] = tx / h;
			this.nz[ i ] = 0;
			this.bx[ i ] = - tz * tx / h;
			this.by[ i ] = - tz * ty / h;
			this.bz[ i ] = h;

		}

		return this;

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

	const i = plain ? 0 : Math.round( ( clamp( stress, - 1, 1 ) + 1 ) * 0.5 * ( color.length / 3 - 1 ) ) * 3;
	C[ o ] = color[ i ] * dark;
	C[ o + 1 ] = color[ i + 1 ] * dark;
	C[ o + 2 ] = color[ i + 2 ] * dark;

}
