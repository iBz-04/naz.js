/**
 * Illustrative (non-photoreal) rendering for technical figures:
 * flat "headlight" shading, hatched cut faces, constant-width ink edges and silhouettes.
 *
 * @module explain/materials
 */

import { BackSide, Color, DoubleSide, FrontSide, EdgesGeometry, Float32BufferAttribute, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Mesh } from 'naz.js';
import { LineSegments2 } from 'naz.js/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'naz.js/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'naz.js/addons/lines/LineMaterial.js';
import { mergeVertices } from 'naz.js/addons/utils/BufferGeometryUtils.js';
import { getStage } from './Stage.js';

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
 * @return {LineSegments2} Add it as a child of the mesh it outlines.
 */
export function inkEdges( geometry, { threshold = 30, width = 1.2, color = 0x333333, opacity = 1 } = {} ) {

	const edges = new EdgesGeometry( geometry, threshold );
	const g = new LineSegmentsGeometry();
	const extra = geometry.userData.ink; // segments a part adds where two of its surfaces meet without a crease
	if ( geometry.userData.seams ) dropSeams( edges );
	if ( extra && extra.length > 0 ) {

		const a = edges.attributes.position.array;
		const all = new Float32Array( a.length + extra.length );
		all.set( a );
		all.set( extra, a.length );
		g.setPositions( all );

	} else {

		g.fromEdgesGeometry( edges );

	}

	edges.dispose();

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
 * A part built from solids laid face to face has an edge on both sides of every joint.
 * Those doubled edges are seams inside one piece of metal, so they are removed.
 */
function dropSeams( edges ) {

	const a = edges.attributes.position.array, seen = new Map(), q = ( v ) => Math.round( v * 100 );
	const keyOf = ( i ) => {

		const p = `${ q( a[ i ] ) },${ q( a[ i + 1 ] ) },${ q( a[ i + 2 ] ) }`, r = `${ q( a[ i + 3 ] ) },${ q( a[ i + 4 ] ) },${ q( a[ i + 5 ] ) }`;
		return p < r ? p + '|' + r : r + '|' + p;

	};

	for ( let i = 0; i < a.length; i += 6 ) {

		const k = keyOf( i );
		seen.set( k, ( seen.get( k ) || 0 ) + 1 );

	}

	const kept = [];
	for ( let i = 0; i < a.length; i += 6 ) if ( seen.get( keyOf( i ) ) === 1 ) for ( let j = 0; j < 6; j ++ ) kept.push( a[ i + j ] );
	edges.setAttribute( 'position', new Float32BufferAttribute( kept, 3 ) );

}

const silhouetteVertex = /* glsl */`
#include <common>
#include <clipping_planes_pars_vertex>
uniform float width;      // device px
uniform vec2 resolution;  // device px
void main() {
	vec3 transformed = position;
	vec3 objectNormal = normal;
	#ifdef USE_INSTANCING
		transformed = ( instanceMatrix * vec4( transformed, 1.0 ) ).xyz;
		objectNormal = mat3( instanceMatrix ) * objectNormal;
	#endif
	vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
	vec4 clip = projectionMatrix * mvPosition;
	vec3 nView = normalize( normalMatrix * objectNormal );
	vec2 dir = ( projectionMatrix * vec4( nView, 0.0 ) ).xy;
	float len = length( dir );
	if ( len > 1e-6 ) clip.xy += dir / len * width * 2.0 / resolution * clip.w; // push the back hull out by a fixed pixel width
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
			resolution: { value: new Vector2( 1, 1 ) }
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
 * @return {Mesh}
 */
export function inkedMesh( geometry, { color = 0xcccccc, line, lineTint = 0.6, width = 1.2, threshold = 30, strength, cap, clippingPlanes = null, silhouettes = true } = {} ) {

	if ( line === undefined ) line = tint( color, lineTint );
	const mesh = new Mesh( geometry, new HeadlightMaterial( { color, strength, cap, clippingPlanes } ) );
	if ( silhouettes ) mesh.add( silhouette( geometry, { width, color: line, clippingPlanes } ) );
	const edges = inkEdges( geometry, { threshold, width, color: line } );
	if ( clippingPlanes ) {

		edges.material.clippingPlanes = clippingPlanes;
		edges.material.clipping = true;

	}

	mesh.add( edges );
	mesh.userData.ink = line;
	return mesh;

}
