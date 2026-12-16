import { BackSide, HalfFloatType, LinearFilter, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'naz.js';
import { ComputePass, createTarget, floatTargetType } from '../sim/GPUCompute.js';

/**
 * Physically based sky: Rayleigh scattering by air, Mie scattering by haze and
 * absorption by ozone, computed on the GPU into lookup tables in the manner of
 * modern real-time sky renderers.
 *
 * Three tables are built. Transmittance (how much light survives a path to the top of
 * the atmosphere) and multiple scattering (an isotropic estimate of light scattered
 * more than once) depend only on the atmosphere and are computed once. The sky view
 * table holds the colour of the sky in every direction for the current height of the
 * Sun and is recomputed whenever the Sun moves, which takes a fraction of a
 * millisecond. A sky mesh then reads it for every pixel and adds the Sun's disc.
 *
 * Lengths are in kilometres and the Sun's illuminance is 1, so `exposure` sets brightness.
 */
export class Atmosphere {

	/**
	 * @param {Object} options
	 * @param {WebGLRenderer} options.renderer
	 * @param {number} [options.cameraHeight=0.2] - Observer height above the ground, km.
	 * @param {number} [options.haze=1] - Multiplies the Mie (haze) density.
	 * @param {number} [options.groundAlbedo=0.3]
	 */
	constructor( { renderer, cameraHeight = 0.2, haze = 1, groundAlbedo = 0.3 } ) {

		this.renderer = renderer;
		this.cameraHeight = cameraHeight;
		this.sunElevation = 0.5;
		this.supported = floatTargetType( renderer ) !== null;
		this._materials = new Set();
		if ( ! this.supported ) return;

		const type = floatTargetType( renderer );
		this.transmittance = createTarget( 256, 64, { type } );
		this.multiScatter = createTarget( 32, 32, { type } );
		this.skyView = createTarget( 192, 108, { type: HalfFloatType } );
		this.skyView.texture.minFilter = this.skyView.texture.magFilter = LinearFilter;

		this.uniforms = {
			uTransmittance: { value: this.transmittance.texture },
			uMultiScatter: { value: this.multiScatter.texture },
			uSunElevation: { value: this.sunElevation },
			uCameraHeight: { value: cameraHeight },
			uHaze: { value: haze },
			uGroundAlbedo: { value: groundAlbedo }
		};

		new ComputePass( COMMON + TRANSMITTANCE, this.uniforms ).run( renderer, this.transmittance );
		new ComputePass( COMMON + MULTISCATTER, this.uniforms ).run( renderer, this.multiScatter );
		this._skyPass = new ComputePass( COMMON + SKYVIEW, this.uniforms );
		this.update();

	}

	/**
	 * Sets the Sun's elevation above the horizon (radians) and recomputes the sky.
	 * Elevation alone sets the sky's colours; azimuth only turns it, which the sky mesh does.
	 *
	 * @param {number} elevation
	 */
	setSunElevation( elevation ) {

		if ( elevation === this.sunElevation ) return;
		this.sunElevation = elevation;
		this.update();

	}

	update() {

		if ( ! this.supported ) return;
		this.uniforms.uSunElevation.value = this.sunElevation;
		this._skyPass.run( this.renderer, this.skyView );

	}

	/**
	 * A sky dome that follows the camera and draws behind everything else.
	 *
	 * @param {Object} [opts]
	 * @param {Vector3} [opts.sunDirection] - World direction towards the Sun, y up; shared, so change it in place.
	 * @param {number} [opts.exposure=12]
	 * @param {number} [opts.sunSize=1] - Multiplies the Sun's true angular size.
	 * @return {Mesh} with `material.uniforms.sunDirection` and `.exposure`.
	 */
	createSky( { sunDirection = new Vector3( 0, 0.5, - 1 ).normalize(), exposure = 12, sunSize = 1 } = {} ) {

		const material = new ShaderMaterial( {
			uniforms: {
				uSkyView: { value: this.supported ? this.skyView.texture : null },
				uTransmittance: { value: this.supported ? this.transmittance.texture : null },
				sunDirection: { value: sunDirection },
				exposure: { value: exposure },
				sunCos: { value: Math.cos( 0.00465 * sunSize ) },
				uCameraHeight: { value: this.cameraHeight }
			},
			vertexShader: SKY_VERTEX,
			fragmentShader: SKY_FRAGMENT,
			side: BackSide,
			depthTest: false,
			depthWrite: false
		} );
		this._materials.add( material );

		const mesh = new Mesh( new SphereGeometry( 1, 32, 16 ), material );
		mesh.frustumCulled = false;
		mesh.renderOrder = - 1000;
		mesh.onBeforeRender = ( renderer, scene, camera ) => {

			mesh.position.setFromMatrixPosition( camera.matrixWorld );
			mesh.updateMatrixWorld();

		};

		return mesh;

	}

	dispose() {

		if ( ! this.supported ) return;
		this.transmittance.dispose();
		this.multiScatter.dispose();
		this.skyView.dispose();
		for ( const m of this._materials ) m.dispose();

	}

}

const COMMON = /* glsl */`
uniform sampler2D uTransmittance;
uniform sampler2D uMultiScatter;
uniform float uSunElevation, uCameraHeight, uHaze, uGroundAlbedo;

#define PI 3.14159265359
#define RG 6360.0
#define RT 6460.0
const vec3 RAYLEIGH = vec3( 5.802, 13.558, 33.1 ) * 1e-3;
const float MIE_SCATTER = 3.996e-3;
const float MIE_ABSORB = 4.40e-3;
const vec3 OZONE = vec3( 0.650, 1.881, 0.085 ) * 1e-3;
const float MIE_G = 0.8;

void medium( float h, out vec3 scatterR, out float scatterM, out vec3 extinction ) {
	float r = exp( - h / 8.0 );
	float m = exp( - h / 1.2 ) * uHaze;
	float o = max( 0.0, 1.0 - abs( h - 25.0 ) / 15.0 );
	scatterR = RAYLEIGH * r;
	scatterM = MIE_SCATTER * m;
	extinction = scatterR + vec3( ( MIE_SCATTER + MIE_ABSORB ) * m ) + OZONE * o;
}

// Distance along a ray from inside or above a sphere of radius R to where it leaves (far) or first meets (near) it; -1 if never.
float sphereFar( vec3 o, vec3 d, float R ) {
	float b = dot( o, d ), c = dot( o, o ) - R * R, disc = b * b - c;
	return disc < 0.0 ? - 1.0 : - b + sqrt( disc );
}
float sphereNear( vec3 o, vec3 d, float R ) {
	float b = dot( o, d ), c = dot( o, o ) - R * R, disc = b * b - c;
	if ( disc < 0.0 ) return - 1.0;
	float t = - b - sqrt( disc );
	return t > 0.0 ? t : - 1.0;
}

// Transmittance table: x is the cosine of the zenith angle, y is the square root of height.
vec3 transmittance( float h, float mu ) {
	vec2 uv = vec2( mu * 0.5 + 0.5, sqrt( clamp( h / ( RT - RG ), 0.0, 1.0 ) ) );
	return bilerp( uTransmittance, uv * vec2( 256.0, 64.0 ) ).rgb;
}

vec3 multiScatter( float h, float mu ) {
	vec2 uv = vec2( mu * 0.5 + 0.5, clamp( h / ( RT - RG ), 0.0, 1.0 ) );
	return bilerp( uMultiScatter, uv * 32.0 ).rgb;
}
`;

const TRANSMITTANCE = /* glsl */`
void main() {
	vec2 uv = gl_FragCoord.xy / vec2( 256.0, 64.0 );
	float mu = uv.x * 2.0 - 1.0;
	float h = uv.y * uv.y * ( RT - RG );
	vec3 o = vec3( 0.0, RG + h, 0.0 ), d = vec3( sqrt( max( 0.0, 1.0 - mu * mu ) ), mu, 0.0 );
	if ( sphereNear( o, d, RG ) > 0.0 ) { fragColor = vec4( 0.0, 0.0, 0.0, 1.0 ); return; }
	float len = sphereFar( o, d, RT );
	vec3 depth = vec3( 0.0 );
	const int N = 48;
	for ( int i = 0; i < N; i ++ ) {
		float t = ( float( i ) + 0.5 ) / float( N ) * len;
		vec3 sr, ext; float sm;
		medium( length( o + d * t ) - RG, sr, sm, ext );
		depth += ext * len / float( N );
	}
	fragColor = vec4( exp( - depth ), 1.0 );
}
`;

const MULTISCATTER = /* glsl */`
void main() {
	vec2 uv = gl_FragCoord.xy / 32.0;
	float muS = uv.x * 2.0 - 1.0;
	float h = max( uv.y * ( RT - RG ), 0.01 );
	vec3 o = vec3( 0.0, RG + h, 0.0 );
	vec3 sun = vec3( sqrt( max( 0.0, 1.0 - muS * muS ) ), muS, 0.0 );
	vec3 L2 = vec3( 0.0 ), fms = vec3( 0.0 );
	const int SQRT = 8;
	const int STEPS = 20;
	for ( int a = 0; a < SQRT; a ++ ) for ( int b = 0; b < SQRT; b ++ ) {
		// uniform directions on the sphere
		float z = 1.0 - 2.0 * ( float( a ) + 0.5 ) / float( SQRT );
		float phi = 2.0 * PI * ( float( b ) + 0.5 ) / float( SQRT );
		float s = sqrt( max( 0.0, 1.0 - z * z ) );
		vec3 d = vec3( s * cos( phi ), z, s * sin( phi ) );
		float ground = sphereNear( o, d, RG );
		float len = ground > 0.0 ? ground : sphereFar( o, d, RT );
		vec3 T = vec3( 1.0 ), L = vec3( 0.0 ), F = vec3( 0.0 );
		float dt = len / float( STEPS );
		for ( int i = 0; i < STEPS; i ++ ) {
			vec3 p = o + d * ( ( float( i ) + 0.5 ) * dt );
			float hp = length( p ) - RG;
			vec3 sr, ext; float sm;
			medium( hp, sr, sm, ext );
			vec3 scatter = sr + vec3( sm );
			vec3 Tsun = transmittance( hp, dot( normalize( p ), sun ) );
			vec3 stepT = exp( - ext * dt );
			vec3 integ = ( vec3( 1.0 ) - stepT ) / max( ext, vec3( 1e-6 ) );
			L += T * scatter * Tsun / ( 4.0 * PI ) * integ;
			F += T * scatter * integ;
			T *= stepT;
		}
		if ( ground > 0.0 ) {
			vec3 n = normalize( o + d * ground );
			L += T * transmittance( 0.0, dot( n, sun ) ) * max( dot( n, sun ), 0.0 ) * uGroundAlbedo / PI;
		}
		L2 += L;
		fms += F;
	}
	float count = float( SQRT * SQRT );
	L2 /= count;
	fms /= count;
	fragColor = vec4( L2 / max( vec3( 1.0 ) - fms, vec3( 1e-3 ) ), 1.0 );
}
`;

const SKYVIEW = /* glsl */`
float elevationOf( float v ) {
	float x = v * 2.0 - 1.0; // concentrate texels near the horizon, where the sky changes fastest
	return sign( x ) * x * x * PI * 0.5;
}
void main() {
	vec2 uv = gl_FragCoord.xy / vec2( 192.0, 108.0 );
	float az = uv.x * 2.0 * PI; // measured from the Sun's azimuth
	float el = elevationOf( uv.y );
	vec3 d = vec3( cos( el ) * cos( az ), sin( el ), cos( el ) * sin( az ) );
	vec3 sun = vec3( cos( uSunElevation ), sin( uSunElevation ), 0.0 );
	vec3 o = vec3( 0.0, RG + uCameraHeight, 0.0 );
	float ground = sphereNear( o, d, RG );
	float len = ground > 0.0 ? ground : sphereFar( o, d, RT );
	float c = dot( d, sun );
	float phaseR = 3.0 / ( 16.0 * PI ) * ( 1.0 + c * c );
	float g2 = MIE_G * MIE_G;
	float phaseM = ( 1.0 - g2 ) / ( 4.0 * PI * pow( 1.0 + g2 - 2.0 * MIE_G * c, 1.5 ) );
	const int STEPS = 32;
	vec3 T = vec3( 1.0 ), L = vec3( 0.0 );
	float t0 = 0.0;
	for ( int i = 0; i < STEPS; i ++ ) {
		// steps grow with distance, so the dense air near the observer gets most of them
		float t1 = len * pow( float( i + 1 ) / float( STEPS ), 2.0 );
		float dt = t1 - t0;
		vec3 p = o + d * ( 0.5 * ( t0 + t1 ) );
		t0 = t1;
		float hp = length( p ) - RG;
		vec3 sr, ext; float sm;
		medium( hp, sr, sm, ext );
		float muS = dot( normalize( p ), sun );
		vec3 Tsun = transmittance( hp, muS );
		vec3 S = ( sr * phaseR + vec3( sm * phaseM ) ) * Tsun + ( sr + vec3( sm ) ) * multiScatter( hp, muS );
		vec3 stepT = exp( - ext * dt );
		L += T * S * ( vec3( 1.0 ) - stepT ) / max( ext, vec3( 1e-6 ) );
		T *= stepT;
	}
	fragColor = vec4( L, 1.0 );
}
`;

const SKY_VERTEX = /* glsl */`
varying vec3 vDir;
void main() {
	vDir = position;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const SKY_FRAGMENT = /* glsl */`
#define PI 3.14159265359
#define RG 6360.0
#define RT 6460.0
uniform sampler2D uSkyView;
uniform sampler2D uTransmittance;
uniform vec3 sunDirection;
uniform float exposure;
uniform float sunCos;
uniform float uCameraHeight;
varying vec3 vDir;
void main() {
	vec3 d = normalize( vDir );
	vec3 s = normalize( sunDirection );
	float el = asin( clamp( d.y, - 1.0, 1.0 ) );
	vec2 dh = normalize( d.xz + vec2( 1e-6, 0.0 ) ), sh = normalize( s.xz + vec2( 1e-6, 0.0 ) );
	float az = atan( dh.x * sh.y - dh.y * sh.x, dot( dh, sh ) );
	if ( az < 0.0 ) az += 2.0 * PI;
	float x = sqrt( abs( el ) / ( PI * 0.5 ) ) * sign( el );
	vec3 L = texture2D( uSkyView, vec2( az / ( 2.0 * PI ), x * 0.5 + 0.5 ) ).rgb;
	float c = dot( d, s );
	if ( c > sunCos && d.y > 0.0 ) {
		// the Sun's disc, dimmed by the air in front of it and darker towards its limb
		float r = sqrt( max( 0.0, 1.0 - c * c ) ) / sqrt( max( 1e-9, 1.0 - sunCos * sunCos ) );
		float limb = 1.0 - 0.6 * ( 1.0 - sqrt( max( 0.0, 1.0 - r * r ) ) );
		vec2 tuv = vec2( d.y * 0.5 + 0.5, sqrt( uCameraHeight / ( RT - RG ) ) );
		L += texture2D( uTransmittance, tuv ).rgb * 25.0 * limb;
	}
	gl_FragColor = vec4( vec3( 1.0 ) - exp( - L * exposure ), 1.0 );
	#include <colorspace_fragment>
}
`;
