/**
 * Illustrative (non-photoreal) rendering for technical figures:
 * flat "headlight" shading, hatched cut faces, constant-width ink edges and silhouettes.
 *
 * @module explain/materials
 */

import { BackSide, Color, DoubleSide, EdgesGeometry, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Mesh } from 'naz.js';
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
		// Computed in linear space; the sRGB encode below acts as the sqrt that keeps it soft.
		float nz = abs( normalize( vNormalV ).z );
		rgb = color * mix( 1.0, nz, strength );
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
	 * @param {number} [o.strength=0.5] - 0 = unlit flat colour, 1 = full n·v falloff.
	 * @param {'none'|'flat'|'hatch'} [o.cap='hatch']
	 * @param {Color|number|string} [o.capColor] - Defaults to a lightened `color`.
	 * @param {Color|number|string} [o.hatchColor] - Defaults to a darkened `color`.
	 * @param {number} [o.hatchSpacing=8] - CSS px.
	 * @param {Array<Plane>} [o.clippingPlanes]
	 */
	constructor( { color = 0xcccccc, opacity = 1, strength = 0.5, cap = 'hatch', capColor, hatchColor, hatchSpacing = 8, clippingPlanes = null } = {} ) {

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
			side: DoubleSide,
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
 * Constant-width ink lines along a geometry's hard edges (creases above `threshold` degrees).
 * Width is in CSS px and stays exact at any zoom or pixel ratio.
 *
 * @return {LineSegments2} Add it as a child of the mesh it outlines.
 */
export function inkEdges( geometry, { threshold = 30, width = 1.5, color = 0x333333, opacity = 1 } = {} ) {

	const edges = new EdgesGeometry( geometry, threshold );
	const g = new LineSegmentsGeometry().fromEdgesGeometry( edges );
	edges.dispose();

	const m = new LineMaterial( {
		color,
		linewidth: width * getStage().pixelRatio, // LineMaterial widths are in render-target pixels
		transparent: opacity < 1,
		opacity,
		worldUnits: false
	} );

	const lines = new LineSegments2( g, m );
	lines.renderOrder = 1;
	return lines;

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
export function silhouette( geometry, { width = 1.5, color = 0x333333, opacity = 1, clippingPlanes = null } = {} ) {

	// Hull needs smooth, shared normals or it splits open at hard edges.
	const g = geometry.clone();
	for ( const name of Object.keys( g.attributes ) ) if ( name !== 'position' ) g.deleteAttribute( name );
	const smooth = mergeVertices( g, 1e-4 );
	smooth.computeVertexNormals();
	g.dispose();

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
 *
 * @return {Mesh}
 */
export function inkedMesh( geometry, { color = 0xcccccc, line = 0x333333, width = 1.5, threshold = 30, strength, cap, clippingPlanes = null, silhouettes = true } = {} ) {

	const mesh = new Mesh( geometry, new HeadlightMaterial( { color, strength, cap, clippingPlanes } ) );
	if ( silhouettes ) mesh.add( silhouette( geometry, { width, color: line, clippingPlanes } ) );
	const edges = inkEdges( geometry, { threshold, width, color: line } );
	if ( clippingPlanes ) {

		edges.material.clippingPlanes = clippingPlanes;
		edges.material.clipping = true;

	}

	mesh.add( edges );
	return mesh;

}
