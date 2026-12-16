/**
 * Engraving: ink line shading in the manner of a printed plate. Surfaces are white
 * paper; tone comes only from black hatch lines whose width grows with darkness,
 * a second crossing layer in the shadows, and a fine third layer in the deepest
 * shade. The first two layers follow the object (around an axis, or in parallel
 * planes), so lines wrap around forms the way an engraver's burin does.
 *
 * @module explain/engraving
 */

import { Color, DoubleSide, Group, Mesh, ShaderMaterial, UniformsLib, UniformsUtils, Vector3 } from 'naz.js';
import { inkEdges, silhouette } from './materials.js';

const vertex = /* glsl */`
#include <common>
#include <clipping_planes_pars_vertex>
varying vec3 vNormalV;
varying vec3 vObject;
void main() {
	vec3 transformed = position;
	vec3 objectNormal = normal;
	#ifdef USE_INSTANCING
		transformed = ( instanceMatrix * vec4( transformed, 1.0 ) ).xyz;
		objectNormal = mat3( instanceMatrix ) * objectNormal;
	#endif
	vObject = position;
	vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
	vNormalV = normalize( normalMatrix * objectNormal );
	gl_Position = projectionMatrix * mvPosition;
	#include <clipping_planes_vertex>
}`;

const fragment = /* glsl */`
uniform vec3 ink;
uniform vec3 paper;
uniform vec3 lightDir;     // view space, towards the light
uniform float ambient;
uniform float toneScale;
uniform int primaryType;   // 0 planes, 1 around an axis
uniform vec3 primaryAxis;  // object space
uniform float primaryDensity; // lines per unit (planes) or per turn (around)
uniform vec3 crossAxis;
uniform float crossDensity;
uniform float screenSpacing; // px, third layer and cut faces
uniform float lineSpacing;   // px, closest spacing of the object-following layers
uniform int capStyle;      // 0 none, 1 hatch
varying vec3 vNormalV;
varying vec3 vObject;
#include <common>
#include <clipping_planes_pars_fragment>

// Coverage of lines centred on the integers of s, width w (0..1 of a period), for a
// coordinate changing by k periods per pixel.
float lines( float s, float w, float k ) {
	if ( w <= 0.0 ) return 0.0;
	float d = abs( fract( s + 0.5 ) - 0.5 );
	float hw = 0.5 * w;
	float aa = max( 0.75 * k, 1e-3 ); // smoothstep with equal edges is undefined
	return 1.0 - smoothstep( hw - aa, hw + aa, d );
}

// Engraver's level of detail: the pattern is rescaled by powers of two so lines always lie
// between lineSpacing and twice that apart on screen. Every other line of a level is a line
// of the next, so blending between levels never shimmers.
float hatch( float s, float k, float w ) {
	if ( w <= 0.0 || k <= 0.0 ) return 0.0; // the coordinate is constant across this face: no lines
	float level = clamp( log2( k * lineSpacing ), - 10.0, 20.0 );
	float l0 = floor( level );
	float t = level - l0;
	float a = exp2( - l0 );
	float c0 = lines( s * a, w, k * a );
	float c1 = lines( s * a * 0.5, w, k * a * 0.5 );
	return mix( c0, c1, smoothstep( 0.0, 1.0, t ) );
}

vec3 basis( vec3 a ) {
	return abs( a.y ) < 0.99 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 );
}

void main() {
	#include <clipping_planes_fragment>
	float coverage = 0.0;

	if ( gl_FrontFacing ) {
		vec3 n = normalize( vNormalV );
		float diffuse = max( dot( n, normalize( lightDir ) ), 0.0 );
		float light = ambient + ( 1.0 - ambient ) * diffuse;
		// a little darkening at grazing angles keeps silhouettes legible
		light *= mix( 0.75, 1.0, abs( n.z ) );
		float tone = clamp( ( 1.0 - light ) * toneScale, 0.0, 1.0 );

		float s1, k1;
		if ( primaryType == 1 ) {
			vec3 a = normalize( primaryAxis );
			vec3 u = normalize( cross( a, basis( a ) ) );
			vec3 v = cross( a, u );
			vec2 q = vec2( dot( vObject, u ), dot( vObject, v ) );
			float ang = atan( q.y, q.x );
			float ang2 = atan( - q.y, - q.x ); // same angle shifted by half a turn: no jump where ang wraps
			s1 = ang / 6.28318530718 * primaryDensity;
			k1 = min( fwidth( ang ), fwidth( ang2 ) ) / 6.28318530718 * primaryDensity;
		} else {
			s1 = dot( vObject, normalize( primaryAxis ) ) * primaryDensity;
			k1 = fwidth( s1 );
		}
		float s2 = dot( vObject, normalize( crossAxis ) ) * crossDensity;
		float s3 = ( gl_FragCoord.x - gl_FragCoord.y ) / screenSpacing;

		coverage = hatch( s1, k1, 0.85 * smoothstep( 0.04, 0.95, tone ) );
		coverage = max( coverage, hatch( s2, fwidth( s2 ), 0.65 * smoothstep( 0.45, 1.0, tone ) ) );
		coverage = max( coverage, lines( s3, 0.55 * smoothstep( 0.8, 1.0, tone ), 1.0 / screenSpacing ) );
	} else {
		// A back face shows only through a clipping cut: the cut section, hatched at 45 degrees.
		if ( capStyle == 0 ) discard;
		float s = ( gl_FragCoord.x + gl_FragCoord.y ) / screenSpacing;
		coverage = lines( s, 0.32, 1.0 / screenSpacing );
	}

	gl_FragColor = vec4( mix( paper, ink, coverage ), 1.0 );
	#include <colorspace_fragment>
}`;

/**
 * Engraved (hatch-line) shading. All colours default to black ink on white paper.
 *
 * @param {Object} [o]
 * @param {string|number} [o.ink='#111']
 * @param {string|number} [o.paper='#fff']
 * @param {Array<number>} [o.light=[-0.45,0.6,0.65]] - Direction towards the light, in view space.
 * @param {number} [o.ambient=0.18]
 * @param {number} [o.tone=1] - Scales darkness; above 1 darkens.
 * @param {string} [o.hatch='planes'] - 'planes' (lines are cuts by parallel planes) or 'around' (lines run along an axis, like the grain of a cylinder).
 * @param {Array<number>} [o.axis=[0,1,0]] - Object-space axis of the primary lines.
 * @param {number} [o.density=12] - Primary lines per unit ('planes') or per turn ('around').
 * @param {Array<number>} [o.crossAxis] - Axis of the crossing layer; defaults to the primary axis for 'around', else perpendicular.
 * @param {number} [o.crossDensity] - Defaults to `density`.
 * @param {number} [o.spacing=4] - Device px between lines of the deepest shade and of cut faces.
 * @param {number} [o.lineSpacing=5] - Closest device-px spacing of the surface-following lines; they adapt
 *     to scale and stay between this and twice this apart.
 * @param {boolean} [o.cap=false] - Draw hatched cut sections where clipping planes open the object.
 * @param {Array<Plane>} [o.clippingPlanes]
 */
export class EngravingMaterial extends ShaderMaterial {

	/**
	 * @param {number} [o]
	 */
	constructor( o = {} ) {

		const around = o.hatch === 'around';
		const axis = new Vector3( ...( o.axis || [ 0, 1, 0 ] ) ).normalize();
		const cross = o.crossAxis ? new Vector3( ...o.crossAxis ) : ( around ? axis.clone() : new Vector3( axis.y, axis.z, axis.x ) );

		super( {
			uniforms: UniformsUtils.merge( [ UniformsLib.common, {
				ink: { value: new Color( o.ink ?? '#111111' ) },
				paper: { value: new Color( o.paper ?? '#ffffff' ) },
				lightDir: { value: new Vector3( ...( o.light || [ - 0.45, 0.6, 0.65 ] ) ).normalize() },
				ambient: { value: o.ambient ?? 0.18 },
				toneScale: { value: o.tone ?? 1 },
				primaryType: { value: around ? 1 : 0 },
				primaryAxis: { value: axis },
				primaryDensity: { value: o.density ?? 12 },
				crossAxis: { value: cross.normalize() },
				crossDensity: { value: o.crossDensity ?? o.density ?? 12 },
				screenSpacing: { value: o.spacing ?? 4 },
				lineSpacing: { value: o.lineSpacing ?? 5 },
				capStyle: { value: o.cap ? 1 : 0 }
			} ] ),
			vertexShader: vertex,
			fragmentShader: fragment,
			side: DoubleSide,
			clipping: true,
			clippingPlanes: o.clippingPlanes || null
		} );

		this.isEngravingMaterial = true;

	}

}

/**
 * An engraved mesh with ink outlines: hatch shading, crease lines and a silhouette.
 *
 * @param {BufferGeometry} geometry
 * @param {Object} [o] - EngravingMaterial options plus `line` (outline width in CSS px, default 1.25),
 *     `threshold` (crease angle, default 35) and `silhouettes` (default true).
 * @return {Group} with `.mesh`.
 */
export function engraved( geometry, o = {} ) {

	const group = new Group();
	const mesh = new Mesh( geometry, new EngravingMaterial( o ) );
	group.add( mesh );
	const ink = o.ink ?? '#111111';
	const width = o.line ?? 1.25;
	group.add( inkEdges( geometry, { threshold: o.threshold ?? 35, width, color: ink } ) );
	if ( o.silhouettes !== false ) group.add( silhouette( geometry, { width: width * 1.3, color: ink, clippingPlanes: o.clippingPlanes } ) );
	if ( o.clippingPlanes ) for ( const c of group.children ) if ( c.material && c.material.isLineMaterial ) {

		c.material.clippingPlanes = o.clippingPlanes;

	}

	group.mesh = mesh;
	return group;

}
