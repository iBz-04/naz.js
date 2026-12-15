/**
 * Live section cuts: a plane slices closed parts open, each cut face is filled with hatching
 * in the part's own colour and outlined, and the plane can be moved or switched off at any time.
 *
 * @module explain/section
 */

import {
	AlwaysStencilFunc, BackSide, Color, DecrementWrapStencilOp, DoubleSide, DynamicDrawUsage, FrontSide, IncrementWrapStencilOp,
	Matrix4, Mesh, MeshBasicMaterial, NotEqualStencilFunc, Plane, PlaneGeometry, ShaderMaterial, Vector3, ZeroStencilOp
} from 'naz.js';
import { LineSegments2 } from 'naz.js/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'naz.js/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'naz.js/addons/lines/LineMaterial.js';
import { getStage } from './Stage.js';
import { tint } from './materials.js';

const capVertex = /* glsl */`
varying vec2 vPlane;
varying float vFacing;
void main() {
	vPlane = position.xy;
	vFacing = abs( normalize( normalMatrix * vec3( 0.0, 0.0, 1.0 ) ).z );
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const capFragment = /* glsl */`
uniform vec3 color;
uniform vec2 direction;
uniform float spacing;
uniform float strength;
uniform float contrast;
uniform float opacity;
varying vec2 vPlane;
varying float vFacing;
void main() {
	// stripes fixed to the part, so the hatching turns and zooms with it
	float t = dot( vPlane, direction ) / spacing;
	float d = abs( fract( t ) - 0.5 );
	float w = fwidth( t ) * 0.75;
	float stripe = smoothstep( 0.25 - w, 0.25 + w, d );
	float shade = 1.0 - strength * ( 1.0 - vFacing );
	float tone = mix( 1.0 - contrast, 1.0 + contrast * 0.2, stripe );
	gl_FragColor = vec4( color * pow( shade * tone, 2.2 ), 1.0 );
	#include <colorspace_fragment>
	gl_FragColor.rgb *= opacity;
	gl_FragColor.a = opacity;
}`;

const _inverse = /*@__PURE__*/ new Matrix4();
const _plane = /*@__PURE__*/ new Plane();
const _z = /*@__PURE__*/ new Vector3( 0, 0, 1 );
let _order = 10;

/**
 * A cutting plane attached to a frame of reference (usually the model's root group).
 * Add the parts it should slice, then call `update()` before each render.
 *
 * @example
 * const section = new Section( root, { normal: new Vector3( 0, 0, - 1 ) } ); // removes z > 0
 * section.add( block );
 * section.update();
 */
export class Section {

	/**
	 * @param {Object3D} frame - The plane is given in this object's coordinates and moves with it.
	 * @param {Object} [o]
	 * @param {Vector3} [o.normal] - Points into the half that is kept. Defaults to -Z.
	 * @param {number} [o.constant=0] - Offset of the plane along its normal.
	 */
	constructor( frame, { normal = new Vector3( 0, 0, - 1 ), constant = 0 } = {} ) {

		this.frame = frame;
		this.local = new Plane( normal.clone().normalize(), constant );
		this.plane = new Plane(); // the same plane in world space; the materials clip against this
		this.enabled = true;
		this.entries = [];

	}

	/**
	 * Slices a part made with `inkedMesh`. Its geometry must be closed.
	 *
	 * @param {Mesh} mesh
	 * @param {Object} [o]
	 * @param {number} [o.angle=45] - Hatch angle in degrees; alternate it between touching parts.
	 * @param {number} [o.spacing=5] - Hatch period in model units.
	 * @param {number} [o.contrast=0.16] - How far the stripes depart from the part's colour.
	 * @param {boolean} [o.outline=true] - Ink the contour of the cut.
	 * @return {Section}
	 */
	add( mesh, { angle = 45, spacing = 5, contrast = 0.16, outline = true } = {} ) {

		const planes = [ this.plane ];
		mesh.traverse( ( o ) => {

			if ( ! o.material ) return;
			o.material.clippingPlanes = planes;
			o.material.clipping = true;

		} );

		// count the part's surfaces along each view ray: wherever more back faces than front
		// faces survive the cut, the ray ends inside the solid and the cut face shows
		const writers = [ BackSide, FrontSide ].map( ( side ) => {

			const op = side === BackSide ? IncrementWrapStencilOp : DecrementWrapStencilOp;
			const m = new MeshBasicMaterial( {
				side, colorWrite: false, depthWrite: false, depthTest: false, clippingPlanes: planes,
				stencilWrite: true, stencilFunc: AlwaysStencilFunc, stencilFail: op, stencilZFail: op, stencilZPass: op
			} );
			const w = new Mesh( mesh.geometry, m );
			w.renderOrder = _order;
			mesh.add( w );
			return w;

		} );

		const color = mesh.material.color ? mesh.material.color : new Color( 0xcccccc );
		const a = angle * Math.PI / 180;
		const cap = new Mesh( new PlaneGeometry( 4000, 4000 ), new ShaderMaterial( {
			uniforms: {
				color: { value: color },
				direction: { value: [ Math.cos( a ), Math.sin( a ) ] },
				spacing: { value: spacing },
				strength: { value: 0.25 },
				contrast: { value: contrast },
				opacity: { value: 1 }
			},
			vertexShader: capVertex,
			fragmentShader: capFragment,
			side: DoubleSide,
			polygonOffset: true, // the contour's ink lies on this plane and must win
			polygonOffsetFactor: 1,
			polygonOffsetUnits: 2,
			stencilWrite: true,
			stencilRef: 0,
			stencilFunc: NotEqualStencilFunc,
			stencilFail: ZeroStencilOp,
			stencilZFail: ZeroStencilOp,
			stencilZPass: ZeroStencilOp
		} ) );
		cap.renderOrder = _order + 1;
		cap.frustumCulled = false;
		this.frame.add( cap );
		_order += 2;

		let contour = null;
		if ( outline ) {

			const g = new LineSegmentsGeometry();
			const capacity = Math.min( mesh.geometry.attributes.position.count / ( mesh.geometry.index ? 1 : 3 ), 60000 );
			g.setPositions( new Float32Array( Math.max( 1, Math.floor( capacity ) ) * 6 ) );
			g.attributes.instanceStart.data.setUsage( DynamicDrawUsage );
			g.instanceCount = 0;
			const ink = mesh.userData.ink !== undefined ? mesh.userData.ink : tint( color, 0.6 );
			contour = new LineSegments2( g, new LineMaterial( { color: ink, linewidth: 1.2 * getStage().pixelRatio, worldUnits: false } ) );
			contour.frustumCulled = false;
			contour.renderOrder = 1;
			mesh.add( contour );

		}

		// a part assembled from pieces laid face to face needs the joints taken out of its contour
		const scratch = contour && mesh.geometry.userData.seams ? new Float32Array( contour.geometry.attributes.instanceStart.data.array.length * 2 ) : null;
		this.entries.push( { mesh, writers, cap, contour, scratch, key: [ NaN, NaN, NaN, NaN ] } );
		return this;

	}

	/** Moves the cut to the frame's current pose. Call after updating the frame's world matrix. */
	update() {

		const on = this.enabled;
		this.plane.copy( this.local );
		if ( on ) this.plane.applyMatrix4( this.frame.matrixWorld );
		else this.plane.constant = 1e9; // nothing lies behind a plane this far away

		for ( const e of this.entries ) {

			e.writers[ 0 ].visible = e.writers[ 1 ].visible = e.cap.visible = on;
			if ( e.contour ) e.contour.visible = on;
			if ( ! on ) continue;

			e.cap.quaternion.setFromUnitVectors( _z, this.local.normal );
			e.cap.position.copy( this.local.normal ).multiplyScalar( - this.local.constant );
			e.cap.updateMatrixWorld( true );
			if ( e.contour ) this._trace( e );

		}

	}

	// Intersects the part's triangles with the plane; each crossing triangle yields one contour segment.
	_trace( e ) {

		_inverse.copy( e.mesh.matrixWorld ).invert();
		_plane.copy( this.plane ).applyMatrix4( _inverse );
		const nx = _plane.normal.x, ny = _plane.normal.y, nz = _plane.normal.z, c = _plane.constant, k = e.key;
		if ( Math.abs( k[ 0 ] - nx ) + Math.abs( k[ 1 ] - ny ) + Math.abs( k[ 2 ] - nz ) + Math.abs( k[ 3 ] - c ) < 1e-7 ) return;
		k[ 0 ] = nx;
		k[ 1 ] = ny;
		k[ 2 ] = nz;
		k[ 3 ] = c;

		const geometry = e.mesh.geometry, p = geometry.attributes.position.array, index = geometry.index ? geometry.index.array : null;
		const data = e.contour.geometry.attributes.instanceStart.data, out = data.array;
		const count = index ? index.length : p.length / 3, max = out.length - 6;
		let n = 0;

		for ( let i = 0; i < count && n <= max; i += 3 ) {

			const a = ( index ? index[ i ] : i ) * 3, b = ( index ? index[ i + 1 ] : i + 1 ) * 3, d = ( index ? index[ i + 2 ] : i + 2 ) * 3;
			const da = nx * p[ a ] + ny * p[ a + 1 ] + nz * p[ a + 2 ] + c;
			const db = nx * p[ b ] + ny * p[ b + 1 ] + nz * p[ b + 2 ] + c;
			const dd = nx * p[ d ] + ny * p[ d + 1 ] + nz * p[ d + 2 ] + c;
			const sa = da > 0, sb = db > 0, sd = dd > 0;
			if ( sa === sb && sb === sd ) continue;

			let m = n;
			if ( sa !== sb ) m = cross( out, m, p, a, b, da, db );
			if ( sb !== sd ) m = cross( out, m, p, b, d, db, dd );
			if ( sd !== sa ) m = cross( out, m, p, d, a, dd, da );

			if ( e.scratch ) {

				// remember which way is out of the solid here: the triangle's normal, laid into the plane
				const ux = p[ b ] - p[ a ], uy = p[ b + 1 ] - p[ a + 1 ], uz = p[ b + 2 ] - p[ a + 2 ];
				const vx = p[ d ] - p[ a ], vy = p[ d + 1 ] - p[ a + 1 ], vz = p[ d + 2 ] - p[ a + 2 ];
				let tx = uy * vz - uz * vy, ty = uz * vx - ux * vz, tz = ux * vy - uy * vx;
				const along = tx * nx + ty * ny + tz * nz;
				tx -= along * nx;
				ty -= along * ny;
				tz -= along * nz;
				const l = Math.hypot( tx, ty, tz ) || 1;
				e.scratch[ n ] = tx / l;
				e.scratch[ n + 1 ] = ty / l;
				e.scratch[ n + 2 ] = tz / l;

			}

			n += 6;

		}

		if ( e.scratch ) n = merge( out, e.scratch, n, nx, ny, nz );

		data.needsUpdate = true;
		e.contour.geometry.instanceCount = n / 6;

	}

}

function cross( out, m, p, a, b, da, db ) {

	const t = da / ( da - db );
	out[ m ] = p[ a ] + ( p[ b ] - p[ a ] ) * t;
	out[ m + 1 ] = p[ a + 1 ] + ( p[ b + 1 ] - p[ a + 1 ] ) * t;
	out[ m + 2 ] = p[ a + 2 ] + ( p[ b + 2 ] - p[ a + 2 ] ) * t;
	return m + 3;

}

/**
 * Removes the contour segments that lie inside the cut face: a segment is a joint between
 * two pieces when the point just outside its own piece is inside another, which shows as a
 * non-zero winding of the whole contour around that point.
 */
function merge( out, outward, n, nx, ny, nz ) {

	// two axes spanning the plane
	let ux = 0, uy = - nz, uz = ny;
	if ( Math.abs( nx ) >= 0.9 ) {

		ux = - ny;
		uy = nx;
		uz = 0;

	}

	const ul = Math.hypot( ux, uy, uz );
	ux /= ul;
	uy /= ul;
	uz /= ul;
	const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;

	// flatten every segment into the plane, turned so that the solid is on its left
	const flat = outward.subarray( outward.length / 2 ); // the lower half holds the normals, the upper half is free
	let extent = 0;
	for ( let i = 0, j = 0; i < n; i += 6, j += 4 ) {

		let ax = out[ i ] * ux + out[ i + 1 ] * uy + out[ i + 2 ] * uz, ay = out[ i ] * vx + out[ i + 1 ] * vy + out[ i + 2 ] * vz;
		let bx = out[ i + 3 ] * ux + out[ i + 4 ] * uy + out[ i + 5 ] * uz, by = out[ i + 3 ] * vx + out[ i + 4 ] * vy + out[ i + 5 ] * vz;
		const ox = outward[ i ] * ux + outward[ i + 1 ] * uy + outward[ i + 2 ] * uz, oy = outward[ i ] * vx + outward[ i + 1 ] * vy + outward[ i + 2 ] * vz;
		if ( ( bx - ax ) * oy - ( by - ay ) * ox > 0 ) {

			let t = ax;
			ax = bx;
			bx = t;
			t = ay;
			ay = by;
			by = t;

		}

		flat[ j ] = ax;
		flat[ j + 1 ] = ay;
		flat[ j + 2 ] = bx;
		flat[ j + 3 ] = by;
		extent = Math.max( extent, Math.abs( ax ), Math.abs( ay ) );

	}

	const count = n / 6, step = extent * 2e-4;
	let kept = 0;
	for ( let s = 0; s < count; s ++ ) {

		const i = s * 6, j = s * 4;
		const ox = outward[ i ] * ux + outward[ i + 1 ] * uy + outward[ i + 2 ] * uz, oy = outward[ i ] * vx + outward[ i + 1 ] * vy + outward[ i + 2 ] * vz;
		const qx = ( flat[ j ] + flat[ j + 2 ] ) / 2 + ox * step, qy = ( flat[ j + 1 ] + flat[ j + 3 ] ) / 2 + oy * step;
		let winding = 0;
		for ( let k = 0; k < count * 4; k += 4 ) {

			const ay = flat[ k + 1 ], by = flat[ k + 3 ];
			if ( ( ay > qy ) === ( by > qy ) ) continue;
			const x = flat[ k ] + ( flat[ k + 2 ] - flat[ k ] ) * ( qy - ay ) / ( by - ay );
			if ( x > qx ) winding += by > ay ? 1 : - 1;

		}

		if ( winding !== 0 ) continue; // inside another piece: a joint, not an edge of the cut
		if ( kept !== i ) for ( let c = 0; c < 6; c ++ ) out[ kept + c ] = out[ i + c ];
		kept += 6;

	}

	return kept;

}
