import { ShaderMaterial, Vector3 } from 'naz.js';

/**
 * Shading for the Moon and other dusty airless bodies.
 *
 * The 'hapke' model follows the reflectance of a particulate surface: brightness depends
 * on the angles of incidence and of view together rather than on incidence alone, so the
 * full Moon looks almost evenly bright to its limb, and a surge near zero phase angle
 * (the opposition effect) makes it brighter still. The 'lambert' model is an ideal matte
 * surface for comparison, which darkens smoothly towards the terminator like a chalk ball.
 *
 * A procedural albedo adds darker plains and small bright craters so the surface does not
 * read as plastic; it is not a map of the real Moon.
 *
 * @module explain/sky/moon
 */

const vertex = /* glsl */`
varying vec3 vNormalW;
varying vec3 vPositionW;
varying vec3 vObject;
void main() {
	vObject = position;
	vec4 world = modelMatrix * vec4( position, 1.0 );
	vPositionW = world.xyz;
	vNormalW = normalize( mat3( modelMatrix ) * normal );
	gl_Position = projectionMatrix * viewMatrix * world;
}`;

const fragment = /* glsl */`
uniform vec3 sunDirection;
uniform int model;          // 0 hapke, 1 lambert
uniform float albedo;
uniform float exposure;
uniform float surfaceDetail;
varying vec3 vNormalW;
varying vec3 vPositionW;
varying vec3 vObject;

float hash( vec3 p ) {
	p = fract( p * 0.3183099 + 0.1 );
	p *= 17.0;
	return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}
float noise( vec3 x ) {
	vec3 i = floor( x ), f = fract( x );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( hash( i ), hash( i + vec3( 1, 0, 0 ) ), f.x ), mix( hash( i + vec3( 0, 1, 0 ) ), hash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
		mix( mix( hash( i + vec3( 0, 0, 1 ) ), hash( i + vec3( 1, 0, 1 ) ), f.x ), mix( hash( i + vec3( 0, 1, 1 ) ), hash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
float fbm( vec3 p ) {
	float s = 0.0, a = 0.5;
	for ( int i = 0; i < 5; i ++ ) { s += a * noise( p ); p *= 2.03; a *= 0.5; }
	return s;
}

// Hapke's H-function, in its common rational approximation.
float H( float x, float w ) {
	float g = sqrt( 1.0 - w );
	return ( 1.0 + 2.0 * x ) / ( 1.0 + 2.0 * g * x );
}

void main() {
	vec3 n = normalize( vNormalW );
	vec3 v = normalize( cameraPosition - vPositionW );
	vec3 l = normalize( sunDirection );
	float mu0 = max( dot( n, l ), 0.0 );
	float mu = max( dot( n, v ), 1e-4 );

	vec3 q = normalize( vObject ) * 3.0;
	float maria = smoothstep( 0.42, 0.62, fbm( q * 0.9 + 7.0 ) );
	float speckle = smoothstep( 0.65, 0.95, noise( q * 9.0 ) ) * 0.5 + smoothstep( 0.75, 0.95, noise( q * 23.0 ) ) * 0.3;
	float w = albedo * mix( 1.0, ( 0.92 + 0.35 * speckle ) * ( 1.0 - 0.38 * maria ), surfaceDetail );

	float radiance;
	if ( model == 1 ) {
		radiance = w * mu0 / 3.14159265;
	} else {
		float cg = clamp( dot( l, v ), - 1.0, 1.0 );
		float g = acos( cg ); // phase angle
		// two-lobed Henyey–Greenstein phase function, mostly back-scattering like lunar regolith
		float b = 0.23, c = 0.6;
		float hgB = ( 1.0 - b * b ) / pow( 1.0 + 2.0 * b * cg + b * b, 1.5 );
		float hgF = ( 1.0 - b * b ) / pow( 1.0 - 2.0 * b * cg + b * b, 1.5 );
		float P = ( 1.0 + c ) * 0.5 * hgB + ( 1.0 - c ) * 0.5 * hgF;
		// shadow-hiding opposition surge
		float Bs = 1.0 / ( 1.0 + tan( g * 0.5 ) / 0.06 );
		float ss = w / ( 4.0 * 3.14159265 ) * mu0 / ( mu0 + mu );
		radiance = ss * ( ( 1.0 + 1.8 * Bs ) * P + H( mu0, w ) * H( mu, w ) - 1.0 );
		radiance *= 2.6; // scales the full Moon to a little above the matte model, as the opposition surge makes the real one
	}

	vec3 tint = vec3( 1.0, 0.97, 0.92 );
	gl_FragColor = vec4( tint * ( 1.0 - exp( - radiance * exposure ) ), 1.0 );
	#include <colorspace_fragment>
}`;

/**
 * @param {Object} [o]
 * @param {Vector3} [o.sunDirection] - World direction towards the Sun; shared, so change it in place.
 * @param {string} [o.model='hapke'] - 'hapke' or 'lambert'.
 * @param {number} [o.albedo=0.12] - Single-scattering albedo (Hapke) or reflectance (Lambert).
 * @param {number} [o.exposure=18]
 * @param {number} [o.surfaceDetail=1] - 0 for a uniform surface.
 */
export class MoonMaterial extends ShaderMaterial {

	constructor( { sunDirection = new Vector3( 1, 0, 0 ), model = 'hapke', albedo = 0.12, exposure = 18, surfaceDetail = 1 } = {} ) {

		super( {
			uniforms: {
				sunDirection: { value: sunDirection },
				model: { value: model === 'lambert' ? 1 : 0 },
				albedo: { value: albedo },
				exposure: { value: exposure },
				surfaceDetail: { value: surfaceDetail }
			},
			vertexShader: vertex,
			fragmentShader: fragment
		} );
		this.isMoonMaterial = true;

	}

	/**
	 * Switches between 'hapke' and 'lambert'.
	 *
	 * @param {string} model
	 */
	setModel( model ) {

		this.uniforms.model.value = model === 'lambert' ? 1 : 0;

	}

}
