/**
 * Illustrative (non-photoreal) rendering for technical figures:
 * flat "headlight" shading, hatched cut faces, constant-width ink edges and silhouettes.
 *
 * @module explain/materials
 */

import { BackSide, Color, DoubleSide, FrontSide, EdgesGeometry, InstancedMesh, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3, Vector4, Mesh, MeshBasicMaterial } from 'naz.js';
import { LineSegments2 } from 'naz.js/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'naz.js/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'naz.js/addons/lines/LineMaterial.js';
import { mergeVertices } from 'naz.js/addons/utils/BufferGeometryUtils.js';
import { getStage } from './Stage.js';
import { smoothstep } from './math.js';

const headlightVertex = /* glsl */`
#include <common>
#include <clipping_planes_pars_vertex>
varying vec3 vNormalV;
void main() {
	vec3 transformed = position;
	vec3 objectNormal = normal;
	#ifdef USE_INSTANCING
		transformed = ( instanceMatrix * vec4( transformed, 1.0 ) ).xyz;
		objectNormal = mat3( instanceMatrix ) * objectNormal;
	#endif
	vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
	vNormalV = normalize( normalMatrix * objectNormal );
	gl_Position = projectionMatrix * mvPosition;
	#include <clipping_planes_vertex>
}`;

const headlightFragment = /* glsl */`
uniform vec3 color;
uniform float opacity;
uniform float strength;
uniform int capStyle;      // 0 none, 1 flat, 2 hatch
uniform vec3 capColor;
uniform vec3 hatchColor;
uniform float hatchSpacing; // device px
varying vec3 vNormalV;
#include <common>
#include <clipping_planes_pars_fragment>
void main() {
	#include <clipping_planes_fragment>
	vec3 rgb;
	if ( gl_FrontFacing ) {
		// Light comes from the eye: surfaces facing the viewer are brightest, grazing ones darken.
		// The falloff is applied to the displayed (gamma-encoded) value, which keeps colours
		// saturated and the gradient across a curved part gentle.
		float nz = abs( normalize( vNormalV ).z );
		float shade = 1.0 - strength * ( 1.0 - nz );
		rgb = color * pow( shade, 2.2 );
	} else {
		// A back face is only visible through a clipping cut: draw it as the cut surface.
		if ( capStyle == 0 ) discard;
		rgb = capColor;
		if ( capStyle == 2 ) {
			float d = ( gl_FragCoord.x + gl_FragCoord.y ) / hatchSpacing;
			float f = abs( fract( d ) - 0.5 ) * hatchSpacing;     // distance to stripe centre, px
			float w = 0.18 * hatchSpacing;
			float s = 1.0 - smoothstep( w - 0.75, w + 0.75, f ); // ~1.5 px analytic AA
			rgb = mix( capColor, hatchColor, s );
		}
	}
	gl_FragColor = vec4( rgb, 1.0 );
	#include <colorspace_fragment>
	gl_FragColor.rgb *= opacity; // premultiplied
	gl_FragColor.a = opacity;
}`;

/**
 * Flat, illustration-style shading lit from the viewer, with optional cut-face rendering.
 * Pair with renderer clipping planes for cutaways: closed meshes show a flat or hatched
 * cap where the plane cuts them.
 */
export class HeadlightMaterial extends ShaderMaterial {

	/**
	 * @param {Object} [o]
	 * @param {Color|number|string} [o.color=0xcccccc]
	 * @param {number} [o.opacity=1]
	 * @param {number} [o.strength=0.25] - 0 = unlit flat colour, 1 = full n·v falloff.
	 * @param {'none'|'flat'|'hatch'} [o.cap='hatch']
	 * @param {Color|number|string} [o.capColor] - Defaults to a lightened `color`.
	 * @param {Color|number|string} [o.hatchColor] - Defaults to a darkened `color`.
	 * @param {number} [o.hatchSpacing=8] - CSS px.
	 * @param {Array<Plane>} [o.clippingPlanes]
	 */
	constructor( { color = 0xcccccc, opacity = 1, strength = 0.25, cap = 'hatch', capColor, hatchColor, hatchSpacing = 8, clippingPlanes = null } = {} ) {

		const c = new Color( color );
		super( {
			uniforms: {
				color: { value: c },
				opacity: { value: opacity },
				strength: { value: strength },
				capStyle: { value: { none: 0, flat: 1, hatch: 2 }[ cap ] },
				capColor: { value: capColor !== undefined ? new Color( capColor ) : c.clone().lerp( new Color( 1, 1, 1 ), 0.55 ) },
				hatchColor: { value: hatchColor !== undefined ? new Color( hatchColor ) : c.clone().multiplyScalar( 0.6 ) },
				hatchSpacing: { value: hatchSpacing * getStage().pixelRatio }
			},
			vertexShader: headlightVertex,
			fragmentShader: headlightFragment,
			side: cap === 'none' ? FrontSide : DoubleSide,
			transparent: opacity < 1,
			premultipliedAlpha: true
		} );

		this.isHeadlightMaterial = true;
		this.clipping = true; // honour renderer-level and per-material clipping planes
		if ( clippingPlanes ) this.clippingPlanes = clippingPlanes;

	}

	get color() {

		return this.uniforms.color.value;

	}

}

/**
 * A darker or lighter version of a colour, scaled in display space so the hue holds.
 * Outlines drawn in a darker tint of their part read as ink without turning the figure black.
 *
 * @param {Color|number|string} color
 * @param {number} [k=0.6] - Scale of the displayed value; below 1 darkens.
 * @return {Color}
 */
export function tint( color, k = 0.6 ) {

	const c = new Color( color ).convertLinearToSRGB();
	c.r = Math.min( 1, c.r * k );
	c.g = Math.min( 1, c.g * k );
	c.b = Math.min( 1, c.b * k );
	return c.convertSRGBToLinear();

}

/**
 * Constant-width ink lines along a geometry's hard edges (creases above `threshold` degrees).
 * Width is in CSS px and stays exact at any zoom or pixel ratio.
 *
 * @param {BufferGeometry} geometry
 * @param {Object} [o]
 * @param {number} [o.threshold=30] - Crease angle in degrees above which an edge is inked.
 * @param {number} [o.width=1.2] - CSS px.
 * @param {Color|number|string} [o.color=0x333333]
 * @param {number} [o.opacity=1]
 * @return {LineSegments2} Add it as a child of the mesh it outlines.
 */
export function inkEdges( geometry, { threshold = 30, width = 1.2, color = 0x333333, opacity = 1 } = {} ) {

	const g = new LineSegmentsGeometry();
	const extra = geometry.userData.ink; // segments a part adds where two of its surfaces meet without a crease
	let a;
	if ( geometry.userData.seams ) a = jointedEdges( geometry, threshold );
	else {

		const edges = new EdgesGeometry( geometry, threshold );
		a = edges.attributes.position.array;
		edges.dispose();

	}

	if ( extra && extra.length > 0 ) {

		const all = new Float32Array( a.length + extra.length );
		all.set( a );
		all.set( extra, a.length );
		a = all;

	}

	g.setPositions( a.length > 0 ? a : new Float32Array( 6 ) );

	const m = new LineMaterial( {
		color,
		linewidth: width * getStage().pixelRatio, // LineMaterial widths are in render-target pixels
		transparent: opacity < 1,
		opacity,
		worldUnits: false,
		polygonOffset: true, // lines sit a hair in front of the surface they lie on
		polygonOffsetFactor: - 1,
		polygonOffsetUnits: - 2
	} );

	const lines = new LineSegments2( g, m );
	lines.renderOrder = 1;
	return lines;

}

/**
 * Hard edges of a part built from solids laid face to face. Where two pieces meet, their
 * touching faces cancel, and an edge is inked only if the faces left around it still turn a
 * corner: so a joint inside one piece of metal leaves no line.
 *
 * @param {BufferGeometry} geometry - A triangle soup whose pieces share corners along their joints.
 * @param {number} threshold - Degrees.
 * @return {Float32Array} Segment endpoints.
 */
function jointedEdges( geometry, threshold ) {

	const p = geometry.attributes.position.array, count = p.length / 9, cos = Math.cos( threshold * Math.PI / 180 );
	const normal = new Float32Array( count * 3 ), edges = new Map(), q = ( v ) => Math.round( v * 1000 );
	for ( let f = 0; f < count; f ++ ) {

		const o = f * 9;
		const ax = p[ o + 3 ] - p[ o ], ay = p[ o + 4 ] - p[ o + 1 ], az = p[ o + 5 ] - p[ o + 2 ];
		const bx = p[ o + 6 ] - p[ o ], by = p[ o + 7 ] - p[ o + 1 ], bz = p[ o + 8 ] - p[ o + 2 ];
		const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = Math.hypot( nx, ny, nz );
		if ( l < 1e-10 ) continue;
		normal[ f * 3 ] = nx / l;
		normal[ f * 3 + 1 ] = ny / l;
		normal[ f * 3 + 2 ] = nz / l;
		const keys = [ 0, 3, 6 ].map( ( c ) => `${ q( p[ o + c ] ) },${ q( p[ o + c + 1 ] ) },${ q( p[ o + c + 2 ] ) }` );
		for ( let c = 0; c < 3; c ++ ) {

			const k0 = keys[ c ], k1 = keys[ ( c + 1 ) % 3 ];
			if ( k0 === k1 ) continue;
			const key = k0 < k1 ? k0 + '|' + k1 : k1 + '|' + k0;
			let entry = edges.get( key );
			if ( entry === undefined ) edges.set( key, entry = { a: o + c * 3, b: o + ( ( c + 1 ) % 3 ) * 3, faces: [] } );
			entry.faces.push( f );

		}

	}

	const out = [], dot = ( f, g ) => normal[ f * 3 ] * normal[ g * 3 ] + normal[ f * 3 + 1 ] * normal[ g * 3 + 1 ] + normal[ f * 3 + 2 ] * normal[ g * 3 + 2 ];
	for ( const { a, b, faces } of edges.values() ) {

		// faces pressed against each other belong to a joint and drop out in pairs
		const left = faces.slice();
		for ( let i = 0; i < left.length; i ++ ) {

			for ( let j = i + 1; j < left.length; j ++ ) {

				if ( dot( left[ i ], left[ j ] ) > - 0.9999 ) continue;
				left.splice( j, 1 );
				left.splice( i, 1 );
				i --;
				break;

			}

		}

		if ( left.length === 0 ) continue;
		let hard = left.length % 2 === 1;
		for ( let i = 1; i < left.length && ! hard; i ++ ) if ( dot( left[ 0 ], left[ i ] ) < cos ) hard = true;
		if ( hard ) out.push( p[ a ], p[ a + 1 ], p[ a + 2 ], p[ b ], p[ b + 1 ], p[ b + 2 ] );

	}

	return new Float32Array( out );

}

const silhouetteVertex = /* glsl */`
#include <common>
#include <clipping_planes_pars_vertex>
uniform float width;      // device px
uniform vec2 resolution;  // device px
uniform float spatial;    // 1 = offset in space along crease normals, 0 = offset on screen
void main() {
	vec3 transformed = position;
	vec3 objectNormal = normal;
	#ifdef USE_INSTANCING
		transformed = ( instanceMatrix * vec4( transformed, 1.0 ) ).xyz;
		objectNormal = mat3( instanceMatrix ) * objectNormal;
	#endif
	vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
	vec3 nView = normalize( normalMatrix * objectNormal );
	vec4 clip;
	if ( spatial > 0.5 ) {

		// Move the surface out along its own normal by the distance one line width covers at
		// this depth. Faces hidden inside a jointed part then stay inside it, where a shift on
		// screen alone would slide their rims out in front of the part's surface.
		float pixel = ( isOrthographic ? 2.0 : - 2.0 * mvPosition.z ) / ( projectionMatrix[ 1 ][ 1 ] * resolution.y );
		mvPosition.xyz += nView * width * pixel;
		clip = projectionMatrix * mvPosition;

	} else {

		clip = projectionMatrix * mvPosition;
		vec2 dir = ( projectionMatrix * vec4( nView, 0.0 ) ).xy;
		float len = length( dir );
		if ( len > 1e-6 ) clip.xy += dir / len * width * 2.0 / resolution * clip.w; // push the back hull out by a fixed pixel width

	}

	gl_Position = clip;
	#include <clipping_planes_vertex>
}`;

const silhouetteFragment = /* glsl */`
uniform vec3 color;
uniform float opacity;
#include <common>
#include <clipping_planes_pars_fragment>
void main() {
	#include <clipping_planes_fragment>
	gl_FragColor = vec4( color, 1.0 );
	#include <colorspace_fragment>
	gl_FragColor.rgb *= opacity;
	gl_FragColor.a = opacity;
}`;

/**
 * Outline around a mesh's silhouette (where its surface turns away from the viewer),
 * drawn as an inverted hull extruded by a constant pixel width. Complements `inkEdges`,
 * which only catches hard creases.
 *
 * @param {BufferGeometry} geometry
 * @param {Object} [o]
 * @param {number} [o.width=1.2] - CSS px.
 * @param {Color|number|string} [o.color=0x333333]
 * @param {number} [o.opacity=1]
 * @param {?Array<Plane>} [o.clippingPlanes=null]
 * @return {Mesh} Add it as a child of the mesh it outlines.
 */
export function silhouette( geometry, { width = 1.2, color = 0x333333, opacity = 1, clippingPlanes = null } = {} ) {

	let smooth = geometry;
	if ( ! geometry.userData.creased ) {

		// A raw primitive gets smooth, shared normals so the hull stays closed around it.
		const g = geometry.clone();
		for ( const name of Object.keys( g.attributes ) ) if ( name !== 'position' ) g.deleteAttribute( name );
		smooth = mergeVertices( g, 1e-4 );
		smooth.computeVertexNormals();
		g.dispose();

	}

	// A part with crease normals is pushed out along them instead: each flat face moves as one
	// piece, so its thin cap triangles cannot flip over and show through, and the hull opens
	// only along hard edges, which the crease lines already ink.

	const m = new ShaderMaterial( {
		uniforms: UniformsUtils.merge( [ UniformsLib.common, {
			color: { value: new Color( color ) },
			width: { value: width * getStage().pixelRatio },
			resolution: { value: new Vector2( 1, 1 ) },
			spatial: { value: geometry.userData.creased ? 1 : 0 }
		} ] ),
		vertexShader: silhouetteVertex,
		fragmentShader: silhouetteFragment,
		side: BackSide,
		transparent: opacity < 1,
		premultipliedAlpha: true
	} );

	m.uniforms.opacity.value = opacity;
	m.userData.nazResolution = true; // Stage keeps `resolution` in sync with the render size
	m.clipping = true;
	if ( clippingPlanes ) m.clippingPlanes = clippingPlanes;

	const mesh = new Mesh( smooth, m );
	mesh.renderOrder = - 1;
	return mesh;

}

/**
 * Convenience: a shaded mesh with silhouette and crease outlines, the standard look for parts.
 * The outline defaults to a darker tint of the fill.
 *
 * @param {BufferGeometry} geometry
 * @param {Object} [o]
 * @param {Color|number|string} [o.color=0xcccccc]
 * @param {Color|number|string} [o.line] - Outline colour; defaults to `tint( color, lineTint )`.
 * @param {number} [o.lineTint=0.6]
 * @param {number} [o.width=1.2] - Outline width, CSS px.
 * @param {number} [o.threshold=30] - Crease angle in degrees above which an edge is inked.
 * @param {number} [o.strength]
 * @param {'none'|'flat'|'hatch'} [o.cap]
 * @param {Array<Plane>} [o.clippingPlanes]
 * @param {boolean} [o.silhouettes=true]
 * @param {number} [o.ghost] - Opacity of a part drawn as a ghost, through which whatever is inside it can be seen; its
 *     nearest surfaces alone are drawn, as a thin wash, with the edges on them, and it has no silhouette.
 * @return {Mesh & {material: HeadlightMaterial}}
 */
export function inkedMesh( geometry, { color = 0xcccccc, line, lineTint = 0.6, width = 1.2, threshold = 30, strength, cap, clippingPlanes = null, silhouettes = true, ghost } = {} ) {

	if ( line === undefined ) line = tint( color, lineTint );
	const mesh = new Mesh( geometry, new HeadlightMaterial( { color, strength, cap, clippingPlanes } ) );
	if ( silhouettes && ghost === undefined ) mesh.add( silhouette( geometry, { width, color: line, clippingPlanes } ) );
	const edges = inkEdges( geometry, { threshold, width, color: line } );
	if ( clippingPlanes ) {

		edges.material.clippingPlanes = clippingPlanes;
		edges.material.clipping = true;

	}

	mesh.add( edges );
	mesh.userData.ink = line;
	if ( ghost !== undefined ) {

		// a first pass lays down the part's depth alone, then its nearest surfaces are washed over
		// whatever is inside, and its edges are inked last so that the hidden ones stay hidden
		const veil = new Mesh( geometry, new MeshBasicMaterial( { colorWrite: false, transparent: true, clippingPlanes } ) );
		veil.renderOrder = 4;
		mesh.add( veil );
		mesh.renderOrder = 5;
		mesh.material.transparent = true;
		mesh.material.uniforms.opacity.value = ghost;
		edges.renderOrder = 6;
		edges.material.transparent = true;

	}

	return mesh;

}

const _ink = /*@__PURE__*/ new Color(), _viewport = /*@__PURE__*/ new Vector4(), _position = /*@__PURE__*/ new Vector3(), _eye = /*@__PURE__*/ new Vector3();

/**
 * Changes the colour of a part made with `inkedMesh`, and its outline with it, without creating
 * anything, so that a part can show a value that changes every frame.
 *
 * @param {Mesh} mesh
 * @param {Color|number|string} color
 * @param {number} [lineTint=0.6]
 */
export function recolor( mesh, color, lineTint = 0.6 ) {

	if ( mesh.userData.shown === color && typeof color !== 'object' ) return;
	mesh.userData.shown = color;
	mesh.material.color.set( color );
	_ink.set( color ).convertLinearToSRGB().multiplyScalar( lineTint ).convertSRGBToLinear();
	for ( const child of mesh.children ) {

		if ( child.material.isLineMaterial ) child.material.color.copy( _ink );
		else if ( child.material.uniforms && child.material.uniforms.color ) child.material.uniforms.color.value.copy( _ink );

	}

}

/**
 * Many copies of one part in the standard look, such as the links of a chain or the balls of a
 * bearing, drawn together. Fill `instanceMatrix`, then call `updateInk` to carry the crease
 * lines along with the copies.
 *
 * @param {BufferGeometry} geometry
 * @param {number} count
 * @param {Object} [o]
 * @param {Color|number|string} [o.color=0xcccccc]
 * @param {Color|number|string} [o.line] - Outline colour; defaults to `tint( color, lineTint )`.
 * @param {number} [o.lineTint=0.6]
 * @param {number} [o.width=1.2] - Outline width, CSS px.
 * @param {number} [o.threshold=30] - Crease angle in degrees above which an edge is inked.
 * @param {BufferGeometry} [o.hull] - Geometry for the silhouette, if not the part's own.
 * @param {number} [o.minSize=0] - Creases fade away when a copy is drawn smaller than about this many CSS px, where they would only fill it with ink.
 * @return {InstancedMesh & {updateInk: function():void}} With `updateInk()`.
 */
export function inkedInstances( geometry, count, { color = 0xcccccc, line, lineTint = 0.6, width = 1.2, threshold = 30, hull = geometry, minSize = 0 } = {} ) {

	if ( line === undefined ) line = tint( color, lineTint );
	const mesh = new InstancedMesh( geometry, new HeadlightMaterial( { color, cap: 'none' } ), count );
	const edge = silhouette( hull, { width, color: line } ), outline = new InstancedMesh( edge.geometry, edge.material, count );
	outline.instanceMatrix = mesh.instanceMatrix;
	outline.renderOrder = - 1;

	const lines = inkEdges( geometry, { threshold, width, color: line } ), one = lines.geometry.attributes.instanceStart.data.array, n = one.length / 3;
	const all = new Float32Array( one.length * count );
	lines.geometry.setPositions( all );
	const buffer = lines.geometry.attributes.instanceStart.data;
	mesh.add( outline, lines );
	for ( const o of [ mesh, outline, lines ] ) o.frustumCulled = false;

	mesh.updateInk = () => {

		const m = mesh.instanceMatrix.array, out = buffer.array;
		for ( let i = 0, k = 0; i < count; i ++ ) {

			const o = i * 16;
			for ( let j = 0; j < n; j ++, k += 3 ) {

				const x = one[ 3 * j ], y = one[ 3 * j + 1 ], z = one[ 3 * j + 2 ];
				out[ k ] = m[ o ] * x + m[ o + 4 ] * y + m[ o + 8 ] * z + m[ o + 12 ];
				out[ k + 1 ] = m[ o + 1 ] * x + m[ o + 5 ] * y + m[ o + 9 ] * z + m[ o + 13 ];
				out[ k + 2 ] = m[ o + 2 ] * x + m[ o + 6 ] * y + m[ o + 10 ] * z + m[ o + 14 ];

			}

		}

		buffer.needsUpdate = true;
		mesh.instanceMatrix.needsUpdate = true;

	};

	if ( minSize > 0 ) {

		geometry.computeBoundingSphere();
		const ratio = getStage().pixelRatio, size = 2 * geometry.boundingSphere.radius;
		mesh.onBeforeRender = ( renderer, scene, camera ) => {

			// how large one copy is on the figure: lines that would crowd it are thinned until they vanish
			renderer.getCurrentViewport( _viewport );
			const depth = camera.isPerspectiveCamera ? Math.max( 1e-6, mesh.getWorldPosition( _position ).distanceTo( camera.getWorldPosition( _eye ) ) ) : 1;
			const px = size * mesh.matrixWorld.getMaxScaleOnAxis() * camera.projectionMatrix.elements[ 5 ] * _viewport.w / 2 / depth / ratio;
			lines.material.linewidth = width * ratio * smoothstep( minSize * 0.75, minSize * 1.5, px );

		};

	}

	return mesh;

}
