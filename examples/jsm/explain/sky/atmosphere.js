import { BackSide, BufferGeometry, CustomBlending, Float32BufferAttribute, HalfFloatType, LinearFilter, Mesh, OneFactor, ShaderMaterial, SphereGeometry, Vector3, ZeroFactor } from 'naz.js';
import { ComputePass, createTarget, floatTargetType } from '../sim/GPUCompute.js';
import { cloudNoise } from './noise.js';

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
 * millisecond; a second one does the same for moonlight. A sky mesh then reads them for
 * every pixel and adds clouds, the land, the Sun, the Moon and the glare of the eye.
 *
 * Lengths are in kilometres and the Sun's illuminance above the atmosphere is 1, about
 * 120 000 lux, so a radiance of 1 is about 120 000 cd/m².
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
		this.haze = haze;
		this.groundAlbedo = groundAlbedo;
		this.sunElevation = 0.5;
		this.moonElevation = - 1;
		this.supported = floatTargetType( renderer ) !== null;
		this._materials = new Set();
		if ( ! this.supported ) return;

		const type = floatTargetType( renderer );
		this.transmittance = createTarget( 256, 64, { type } );
		this.multiScatter = createTarget( 32, 32, { type } );
		this.skyView = createTarget( 192, 108, { type: HalfFloatType } );
		this.skyView.texture.minFilter = this.skyView.texture.magFilter = LinearFilter;
		this.skyViewMoon = createTarget( 192, 108, { type: HalfFloatType } );
		this.skyViewMoon.texture.minFilter = this.skyViewMoon.texture.magFilter = LinearFilter;

		this.uniforms = {
			uTransmittance: { value: this.transmittance.texture },
			uMultiScatter: { value: this.multiScatter.texture },
			uSunElevation: { value: this.sunElevation },
			uCameraHeight: { value: cameraHeight },
			uHaze: { value: haze },
			uGroundAlbedo: { value: groundAlbedo },
			uScale: { value: 1 }
		};

		new ComputePass( COMMON + TRANSMITTANCE, this.uniforms ).run( renderer, this.transmittance );
		new ComputePass( COMMON + MULTISCATTER, this.uniforms ).run( renderer, this.multiScatter );
		this._skyPass = new ComputePass( COMMON + SKYVIEW, this.uniforms );
		this._moonUniforms = Object.assign( {}, this.uniforms, { uSunElevation: { value: this.moonElevation }, uScale: { value: tableScale( this.moonElevation ) } } );
		this._moonPass = new ComputePass( COMMON + SKYVIEW, this._moonUniforms );
		this.update();
		this._moonPass.run( renderer, this.skyViewMoon );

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

	/**
	 * Sets the Moon's elevation (radians) and recomputes the moonlit sky. A sky mesh with a
	 * `moonDirection` calls this itself.
	 *
	 * @param {number} elevation
	 */
	setMoonElevation( elevation ) {

		if ( elevation === this.moonElevation || ! this.supported ) return;
		this.moonElevation = elevation;
		this._moonUniforms.uSunElevation.value = elevation;
		this._moonUniforms.uScale.value = tableScale( elevation );
		this._moonPass.run( this.renderer, this.skyViewMoon );

	}

	update() {

		if ( ! this.supported ) return;
		this.uniforms.uSunElevation.value = this.sunElevation;
		this.uniforms.uScale.value = tableScale( this.sunElevation );
		this._skyPass.run( this.renderer, this.skyView );

	}

	/**
	 * A sky dome that follows the camera and draws behind everything else.
	 *
	 * Besides the clear sky it draws, when asked, a layer of cumulus clouds marched through
	 * as a volume and lit by sunlight that has crossed the atmosphere, thin cirrus higher up,
	 * rolling land in layers that fade into the haze with distance, the Sun and the Moon with
	 * the Moon's phase, and the glare that bright lights spread inside the eye. With
	 * `exposure: 'auto'` it adapts to the brightness of the sky as an eye does, and in the dark
	 * it shifts towards the colourless blue of night vision.
	 *
	 * Stars from `createStarField` drawn in the same scene are dimmed by the air, hidden by
	 * clouds and the land, and shown only where the sky is dark enough.
	 *
	 * @param {Object} [opts]
	 * @param {Vector3} [opts.sunDirection] - World direction towards the Sun, y up; shared, so change it in place.
	 * @param {?Vector3} [opts.moonDirection=null] - World direction towards the Moon; null for no Moon.
	 * @param {number|string} [opts.exposure=12] - A fixed exposure, or 'auto' to adapt like an eye.
	 * @param {number} [opts.sunSize=1] - Multiplies the Sun's true angular size.
	 * @param {number} [opts.clouds=0] - Cumulus cover, 0 for a clear sky to 1 for overcast.
	 * @param {number} [opts.cirrus=0] - Optical depth of high ice cloud, about 0.3 for a thin veil.
	 * @param {boolean|Object} [opts.terrain=false] - Draws land: true, or `{ relief }` to scale the hills' heights.
	 * @param {number} [opts.glare=1] - Scales the glare of the eye; 1 is the CIE value for a young observer.
	 * @return {Mesh} with `material.uniforms.sunDirection`, `.exposure`, `.uCoverage` and `.uWind` (km of drift).
	 */
	createSky( { sunDirection = new Vector3( 0, 0.5, - 1 ).normalize(), moonDirection = null, exposure = 12, sunSize = 1, clouds = 0, cirrus = 0, terrain = false, glare = 1 } = {} ) {

		const auto = exposure === 'auto';
		const relief = typeof terrain === 'object' ? ( terrain.relief ?? 1 ) : 1;
		const supported = this.supported;
		const noise = supported && ( clouds > 0 || cirrus > 0 || terrain ) ? cloudNoise() : null;

		const shared = {
			uTransmittance: { value: supported ? this.transmittance.texture : null },
			uMultiScatter: { value: supported ? this.multiScatter.texture : null },
			uSkyView: { value: supported ? this.skyView.texture : null },
			uSkyViewMoon: { value: supported ? this.skyViewMoon.texture : null },
			uNoise: { value: noise },
			sunDirection: { value: sunDirection },
			moonDirection: { value: moonDirection || new Vector3( 0, - 1, 0 ) },
			uMoon: { value: moonDirection ? 1 : 0 },
			uSkyScale: { value: 1 },
			uMoonScale: { value: 1 },
			uCameraHeight: { value: this.cameraHeight },
			uHaze: { value: this.haze },
			uGroundAlbedo: { value: this.groundAlbedo },
			uCoverage: { value: clouds },
			uCirrus: { value: cirrus },
			uWind: { value: new Vector3() },
			uTerrain: { value: terrain ? 1 : 0 },
			uRelief: { value: relief }
		};

		const state = supported ? createTarget( 4, 1, { type: floatTargetType( this.renderer ) } ) : null;
		const statePass = supported ? new ComputePass( 'precision highp sampler3D;\n' + SCENE + STATE, shared ) : null;

		const material = new ShaderMaterial( {
			uniforms: Object.assign( {}, shared, {
				uState: { value: state ? state.texture : null },
				exposure: { value: auto ? 1 : exposure },
				uAuto: { value: auto ? 1 : 0 },
				sunCos: { value: Math.cos( 0.00465 * sunSize ) },
				uGlare: { value: glare }
			} ),
			vertexShader: SKY_VERTEX,
			fragmentShader: supported ? BILERP + SCENE + SKY_FRAGMENT : FALLBACK_FRAGMENT,
			side: BackSide,
			depthTest: false,
			depthWrite: false
		} );
		this._materials.add( material );

		const mesh = new Mesh( new SphereGeometry( 1, 32, 16 ), material );
		mesh.frustumCulled = false;
		mesh.renderOrder = - 1000;

		// The sky leaves in alpha how much of the sky is blocked (by air, cloud and land) so stars can be
		// dimmed by it; this pass afterwards makes the picture opaque again.
		const seal = new Mesh( screenTriangle(), new ShaderMaterial( {
			vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
			fragmentShader: 'void main() { gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 ); }',
			transparent: true,
			blending: CustomBlending,
			blendSrc: ZeroFactor,
			blendDst: OneFactor,
			blendSrcAlpha: OneFactor,
			blendDstAlpha: ZeroFactor,
			depthTest: false,
			depthWrite: false
		} ) );
		seal.frustumCulled = false;
		seal.renderOrder = - 800;
		mesh.add( seal );
		this._materials.add( seal.material );

		mesh.userData.state = state; // sun and moon visibility, adaptation and ambient light, for probes
		let key = '';
		mesh.onBeforeRender = ( renderer, scene, camera ) => {

			mesh.position.setFromMatrixPosition( camera.matrixWorld );
			mesh.updateMatrixWorld();
			if ( ! supported ) return;

			const s = shared.sunDirection.value, m = shared.moonDirection.value;
			this.setSunElevation( Math.asin( Math.max( - 1, Math.min( 1, s.y / s.length() ) ) ) );
			if ( moonDirection ) this.setMoonElevation( Math.asin( Math.max( - 1, Math.min( 1, m.y / m.length() ) ) ) );
			shared.uSkyScale.value = this.uniforms.uScale.value;
			shared.uMoonScale.value = this._moonUniforms.uScale.value;

			const w = shared.uWind.value;
			const k = [ s.x, s.y, s.z, m.x, m.y, m.z, w.x, w.y, w.z, shared.uCoverage.value, shared.uCirrus.value, shared.uTerrain.value, shared.uRelief.value ].join( ',' );
			if ( k !== key ) {

				key = k;
				statePass.run( renderer, state );

			}

		};

		mesh.dispose = () => {

			material.dispose();
			seal.material.dispose();
			if ( state ) state.dispose();
			if ( statePass ) statePass.dispose();

		};

		return mesh;

	}

	dispose() {

		if ( ! this.supported ) return;
		this.transmittance.dispose();
		this.multiScatter.dispose();
		this.skyView.dispose();
		this.skyViewMoon.dispose();
		for ( const m of this._materials ) m.dispose();

	}

}

// The sky view tables are half floats, which lose their precision below about 6e-5, while the sky
// after sunset is a million times fainter than by day; the tables are stored multiplied by this.
function tableScale( elevation ) {

	return Math.pow( 10, Math.min( Math.max( - elevation * 180 / Math.PI * 0.45, 0 ), 7 ) );

}

let triangle = null;

function screenTriangle() {

	if ( triangle === null ) {

		triangle = new BufferGeometry();
		triangle.setAttribute( 'position', new Float32BufferAttribute( [ - 1, - 1, 0, 3, - 1, 0, - 1, 3, 0 ], 3 ) );

	}

	return triangle;

}

const COMMON = /* glsl */`
uniform sampler2D uTransmittance;
uniform sampler2D uMultiScatter;
uniform float uSunElevation, uCameraHeight, uHaze, uGroundAlbedo, uScale;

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
	fragColor = vec4( L * uScale, 1.0 );
}
`;

const BILERP = /* glsl */`
vec4 bilerp( sampler2D s, vec2 p ) {
	ivec2 size = textureSize( s, 0 );
	vec2 q = p - 0.5;
	vec2 f = fract( q );
	ivec2 i = ivec2( floor( q ) );
	ivec2 hi = size - 1;
	ivec2 i00 = clamp( i, ivec2( 0 ), hi );
	ivec2 i11 = clamp( i + 1, ivec2( 0 ), hi );
	vec4 a = texelFetch( s, i00, 0 );
	vec4 b = texelFetch( s, ivec2( i11.x, i00.y ), 0 );
	vec4 c = texelFetch( s, ivec2( i00.x, i11.y ), 0 );
	vec4 d = texelFetch( s, i11, 0 );
	return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
}
`;

// Shared by the sky and by the pass that works out what the Sun and Moon are hidden by.
// World axes: x east, y up, z south; the observer stands at ( 0, RG + height, 0 ).
const SCENE = /* glsl */`
uniform sampler2D uTransmittance;
uniform sampler2D uMultiScatter;
uniform sampler2D uSkyView;
uniform sampler2D uSkyViewMoon;
uniform sampler3D uNoise;
uniform vec3 sunDirection;
uniform vec3 moonDirection;
uniform float uMoon, uSkyScale, uMoonScale;
uniform float uCameraHeight, uHaze, uGroundAlbedo;
uniform float uCoverage, uCirrus, uTerrain, uRelief;
uniform vec3 uWind;

#define PI 3.14159265359
#define RG 6360.0
#define RT 6460.0
const vec3 RAYLEIGH = vec3( 5.802, 13.558, 33.1 ) * 1e-3;
const float MIE_SCATTER = 3.996e-3, MIE_EXTINCTION = 8.396e-3;
const float SUN_RADIUS = 0.00465;  // radians
const float MOON_RADIUS = 0.00452;
const float CLOUD_BASE = 1.5, CLOUD_TOP = 3.6, CIRRUS = 9.0; // km
const float CLOUD_EXTINCTION = 40.0; // per km in the densest cloud, about 0.04 per metre as in cumulus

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

vec3 observer() { return vec3( 0.0, RG + uCameraHeight, 0.0 ); }

vec3 multiScatter( float h, float mu ) {
	vec2 uv = vec2( mu * 0.5 + 0.5, clamp( h / ( RT - RG ), 0.0, 1.0 ) );
	return bilerp( uMultiScatter, uv * 32.0 ).rgb;
}

// Sunlight left after crossing the air from height h towards a light at cosine mu from the zenith; zero behind the Earth.
vec3 transmit( float h, float mu ) {
	vec2 uv = vec2( mu * 0.5 + 0.5, sqrt( clamp( h / ( RT - RG ), 0.0, 1.0 ) ) );
	return bilerp( uTransmittance, uv * vec2( 256.0, 64.0 ) ).rgb;
}

// The sky view table for the light in direction l, seen in direction d.
vec3 skyTable( sampler2D table, vec3 d, vec3 l ) {
	float el = asin( clamp( d.y, - 1.0, 1.0 ) );
	vec2 dh = normalize( d.xz + vec2( 1e-6, 0.0 ) ), lh = normalize( l.xz + vec2( 1e-6, 0.0 ) );
	float az = atan( dh.x * lh.y - dh.y * lh.x, dot( dh, lh ) );
	if ( az < 0.0 ) az += 2.0 * PI;
	float x = sqrt( abs( el ) / ( PI * 0.5 ) ) * sign( el );
	return texture( table, vec2( az / ( 2.0 * PI ), x * 0.5 + 0.5 ) ).rgb;
}

// Illuminance from the Moon above the atmosphere, relative to the Sun's, from its phase angle:
// the full Moon gives about 0.3 lux, and the phase law is the one in Allen's Astrophysical Quantities.
float moonIlluminance() {
	if ( uMoon < 0.5 ) return 0.0;
	float alpha = degrees( acos( clamp( dot( normalize( sunDirection ), - normalize( moonDirection ) ), - 1.0, 1.0 ) ) );
	return 2.3e-6 * pow( 10.0, - 0.4 * ( 0.026 * alpha + 4e-9 * pow( alpha, 4.0 ) ) );
}

// Light of the night sky itself (airglow, zodiacal light and faint stars), about 2e-4 cd/m² at the
// zenith and brighter towards the horizon, where the glowing layer 90 km up is seen edge-on.
vec3 nightGlow( float y ) {
	float c = RG / ( RG + 90.0 );
	float vanRhijn = inversesqrt( max( 1.0 - c * c * ( 1.0 - y * y ), 1e-4 ) );
	return vec3( 0.85, 0.95, 1.0 ) * 1.6e-9 * vanRhijn;
}

// Everything the clear air sends towards the eye from direction d.
vec3 airLight( vec3 d, float moonE ) {
	vec3 L = skyTable( uSkyView, d, sunDirection ) / uSkyScale + nightGlow( max( d.y, 0.0 ) );
	if ( moonE > 0.0 ) L += moonE / uMoonScale * skyTable( uSkyViewMoon, d, moonDirection );
	return L;
}

// Light scattered towards the eye by the first dist km of air along d, and the fraction T of light from
// behind that survives the same air: the sunlit (or moonlit) air glows, and air in the Earth's shadow
// only glows with light scattered more than once, which the multiple-scattering table holds.
vec3 aerial( vec3 d, float dist, float moonE, out vec3 T ) {
	vec3 o = observer(), s = normalize( sunDirection ), m = normalize( moonDirection );
	float cs = dot( d, s ), cm = dot( d, m );
	const float g = 0.8;
	float pRs = 3.0 / ( 16.0 * PI ) * ( 1.0 + cs * cs ), pMs = ( 1.0 - g * g ) / ( 4.0 * PI * pow( 1.0 + g * g - 2.0 * g * cs, 1.5 ) );
	float pRm = 3.0 / ( 16.0 * PI ) * ( 1.0 + cm * cm ), pMm = ( 1.0 - g * g ) / ( 4.0 * PI * pow( 1.0 + g * g - 2.0 * g * cm, 1.5 ) );
	const int N = 8;
	float dt = dist / float( N );
	vec3 L = vec3( 0.0 );
	T = vec3( 1.0 );
	for ( int i = 0; i < N; i ++ ) {
		vec3 p = o + d * ( ( float( i ) + 0.5 ) * dt );
		float h = max( length( p ) - RG, 0.0 );
		vec3 up = normalize( p );
		vec3 sr = RAYLEIGH * exp( - h / 8.0 );
		float hm = exp( - h / 1.2 ) * uHaze, sm = MIE_SCATTER * hm;
		vec3 ext = sr + MIE_EXTINCTION * hm;
		float mus = dot( up, s );
		vec3 S = ( sr * pRs + sm * pMs ) * transmit( h, mus ) + ( sr + sm ) * multiScatter( h, mus );
		if ( moonE > 0.0 ) {
			float mum = dot( up, m );
			S += moonE * ( ( sr * pRm + sm * pMm ) * transmit( h, mum ) + ( sr + sm ) * multiScatter( h, mum ) );
		}
		vec3 stepT = exp( - ext * dt );
		L += T * S * ( 1.0 - stepT ) / ext;
		T *= stepT;
	}
	return L;
}

// ---- clouds

float cloudDensity( vec3 p, bool detail ) {
	float h = length( p ) - RG;
	float hf = ( h - CLOUD_BASE ) / ( CLOUD_TOP - CLOUD_BASE );
	if ( hf <= 0.0 || hf >= 1.0 || uCoverage <= 0.0 ) return 0.0;
	vec3 q = vec3( p.x, h, p.z ) + uWind;
	// cover changes over tens of kilometres, as weather does
	float weather = texture( uNoise, vec3( q.xz * 0.011, 0.37 ) ).r;
	float cover = clamp( uCoverage * ( 0.55 + 0.9 * weather ), 0.0, 1.0 );
	// flat bases where the rising air reaches its dew point, rounded tops; bigger cover builds taller clouds
	float top = mix( 0.7, 1.0, cover );
	float profile = smoothstep( 0.0, 0.07, hf ) * smoothstep( top, top * 0.45, hf );
	// big lumps from a coarse octave, with smaller turrets built on them by a finer one
	float shape = 0.7 * texture( uNoise, q * vec3( 0.07, 0.1, 0.07 ) ).r + 0.3 * texture( uNoise, q * 0.23 + 0.31 ).r;
	float base = shape * profile - ( 1.0 - cover );
	if ( base <= 0.0 ) return 0.0;
	// water content rises gradually from the edge of a cloud inwards, so the edges are thin, not walls
	float d = clamp( base / 0.35, 0.0, 1.0 );
	if ( detail ) {
		// fine cells eat away the edges: round billows on the tops, ragged wisps under the base
		float e = 0.65 * texture( uNoise, q * 0.6 ).g + 0.35 * texture( uNoise, q * 1.1 + 0.5 ).g;
		e = mix( 1.0 - e, e, smoothstep( 0.1, 0.4, hf ) );
		d = clamp( ( d - 0.4 * e ) / ( 1.0 - 0.4 * e ), 0.0, 1.0 );
	}
	else d = clamp( ( d - 0.18 ) / 0.82, 0.0, 1.0 ); // the same erosion on average, where the detail cannot be seen
	return d;
}

// Fraction of light passing straight through the cumulus layer from p in direction l.
float cloudTransmittance( vec3 p, vec3 l, int steps ) {
	if ( uCoverage <= 0.0 ) return 1.0;
	float a = sphereFar( p, l, RG + CLOUD_BASE ), b = sphereFar( p, l, RG + CLOUD_TOP );
	if ( length( p ) > RG + CLOUD_BASE ) a = 0.0;
	if ( b <= 0.0 ) return 1.0;
	b = min( b, a + 40.0 );
	float dt = ( b - a ) / float( steps ), tau = 0.0;
	for ( int i = 0; i < steps; i ++ ) tau += cloudDensity( p + l * ( a + ( float( i ) + 0.5 ) * dt ), false );
	return exp( - tau * dt * CLOUD_EXTINCTION );
}

// ---- land

float hash1( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }


const float LAYER_DIST[ 4 ] = float[ 4 ]( 2.5, 7.0, 18.0, 42.0 );

// Height of a range of hills at distance LAYER_DIST[ i ] above the eye, km, at azimuth az.
float layerHeight( int i, float az, bool trees ) {
	vec2 c = vec2( cos( az ), sin( az ) );
	float fi = float( i );
	float r = 0.8 + 0.7 * fi;
	float n = 0.0, a = 0.5, f = 1.0;
	for ( int k = 0; k < 3; k ++ ) {
		float v = texture( uNoise, vec3( c * r * f, 0.11 + 0.23 * fi + 0.05 * float( k ) ) ).r;
		if ( i == 3 ) v = 1.0 - abs( 2.0 * v - 1.0 ); // the farthest range has sharper crests
		n += a * v;
		f *= 2.07;
		a *= 0.5;
	}
	n /= 0.875;
	float base = i == 0 ? 0.0 : i == 1 ? - 0.02 : i == 2 ? - 0.05 : - 0.08;
	float amp = i == 0 ? 0.09 : i == 1 ? 0.22 : i == 2 ? 0.45 : 0.9;
	float H = base + amp * uRelief * n;
	if ( trees && i < 2 ) {
		// woods along the nearer ridges: rounded crowns some 15 to 25 m tall and 12 m apart
		float wood = smoothstep( 0.45, 0.6, texture( uNoise, vec3( c * 2.3, 0.71 + 0.1 * fi ) ).r );
		if ( wood > 0.0 ) {
			float x = az / ( 2.0 * PI ) * floor( 2.0 * PI * LAYER_DIST[ i ] / 0.012 );
			float top = 0.0;
			for ( int k = - 1; k <= 1; k ++ ) {
				float cell = floor( x ) + float( k );
				float r = 0.7 + 0.8 * hash1( cell + 17.0 * fi );
				float u = ( x - cell - 0.5 ) / r;
				top = max( top, ( 0.6 + 0.4 * hash1( cell * 1.37 + 5.0 ) ) * sqrt( max( 0.0, 1.0 - u * u ) ) );
			}
			H += wood * 0.025 * top;
		}
	}
	return H;
}

// Elevation of the hilltops at azimuth az, radians, with the Earth's curve taken off.
float layerAngle( int i, float az, bool trees ) {
	float D = LAYER_DIST[ i ];
	return ( layerHeight( i, az, trees ) - D * D / ( 2.0 * RG ) ) / D;
}

float azimuthOf( vec3 d ) { return atan( d.x, - d.z ); }

// How much of a disc of angular radius r in direction l the land leaves in view.
float landVisibility( vec3 l, float r ) {
	float el = asin( clamp( l.y, - 1.0, 1.0 ) );
	float ridge = - 0.0045; // the sea-level horizon, lowered by the eye's height
	if ( uTerrain > 0.5 ) {
		float az = azimuthOf( l );
		for ( int i = 0; i < 4; i ++ ) ridge = max( ridge, layerAngle( i, az, true ) );
	}
	return smoothstep( - r, r, el - ridge );
}
`;

const STATE = /* glsl */`
// pixel 0: how much of the Sun and the Moon is in view, and the eye's adaptation luminance
// pixel 1: mean radiance of the sunlit sky above; pixel 2: the same for moonlight, per unit of moonlight;
// pixel 3: mean radiance of the sky above with its clouds, which lights the land
void main() {
	int px = int( gl_FragCoord.x );
	vec3 s = normalize( sunDirection ), m = normalize( moonDirection );
	vec3 o = observer();
	if ( px == 0 ) {
		float sv = landVisibility( s, SUN_RADIUS ) * ( s.y > - 0.02 ? cloudTransmittance( o, s, 48 ) : 1.0 );
		float mv = landVisibility( m, MOON_RADIUS ) * ( m.y > - 0.02 ? cloudTransmittance( o, m, 48 ) : 1.0 );
		// log-average luminance of what the eye sees, sky, clouds and land, which sets how far it adapts
		float moonE = moonIlluminance();
		bool byMoon = s.y < - 0.1 && uMoon > 0.5;
		vec3 l = byMoon ? m : s;
		float lightL = dot( transmit( CLOUD_TOP, l.y ), vec3( 0.2126, 0.7152, 0.0722 ) ) * ( byMoon ? moonE : 1.0 ) * max( l.y, 0.0 );
		const vec3 Y = vec3( 0.2126, 0.7152, 0.0722 );
		float sum = 0.0, mean = 0.0;
		for ( int a = 0; a < 6; a ++ ) for ( int b = 0; b < 12; b ++ ) {
			float el = ( float( a ) + 0.5 ) / 6.0 * PI * 0.5;
			float az = ( float( b ) + 0.5 ) / 12.0 * 2.0 * PI;
			vec3 d = vec3( cos( el ) * cos( az ), sin( el ), cos( el ) * sin( az ) );
			float sky = dot( airLight( d, moonE ), Y );
			float T = uCoverage > 0.0 ? cloudTransmittance( o, d, 12 ) : 1.0;
			// a sunlit cumulus is a few times brighter than the blue sky beside it
			float L = sky * T + ( 1.0 - T ) * ( 0.15 * lightL + 0.5 * sky );
			sum += log( L + 1e-12 );
			mean += sky;
		}
		float landL = 0.09 / PI * ( lightL * ( 1.0 - 0.6 * uCoverage ) + PI * mean / 72.0 ) * uTerrain;
		sum = uTerrain > 0.5 ? 0.85 * sum / 72.0 + 0.15 * log( landL + 1e-12 ) : sum / 72.0;
		fragColor = vec4( sv, mv, exp( sum ), 1.0 );
		return;
	}
	vec3 acc = vec3( 0.0 );
	if ( px == 3 ) {
		// the light of the whole sky on the land, clouds included: where they cover the sky, their bases send
		// down the sunlight that has diffused through them (two-stream transmission) in place of blue sky
		float moonE = moonIlluminance();
		bool byMoon = s.y < - 0.1 && uMoon > 0.5;
		vec3 l = byMoon ? m : s;
		vec3 sunL = transmit( CLOUD_TOP, l.y ) * ( byMoon ? moonE : 1.0 );
		for ( int a = 0; a < 3; a ++ ) for ( int b = 0; b < 8; b ++ ) {
			float el = ( float( a ) + 0.5 ) / 3.0 * PI * 0.5;
			float az = ( float( b ) + 0.5 ) / 8.0 * 2.0 * PI;
			vec3 d = vec3( cos( el ) * cos( az ), sin( el ), cos( el ) * sin( az ) );
			float T = cloudTransmittance( o, d, 16 );
			float tauVertical = - log( max( T, 1e-6 ) ) * d.y;
			vec3 sky = airLight( d, moonE );
			vec3 base = sunL * max( l.y, 0.0 ) / PI / ( 1.0 + 0.75 * ( 1.0 - 0.85 ) * tauVertical ) + 0.3 * sky;
			acc += sky * T + base * ( 1.0 - T );
		}
		fragColor = vec4( acc / 24.0, 1.0 );
		return;
	}
	for ( int a = 0; a < 4; a ++ ) for ( int b = 0; b < 8; b ++ ) {
		float el = ( float( a ) + 0.5 ) / 4.0 * PI * 0.5;
		float az = ( float( b ) + 0.5 ) / 8.0 * 2.0 * PI;
		vec3 d = vec3( cos( el ) * cos( az ), sin( el ), cos( el ) * sin( az ) );
		acc += px == 1 ? skyTable( uSkyView, d, s ) / uSkyScale : skyTable( uSkyViewMoon, d, m ) / uMoonScale;
	}
	fragColor = vec4( acc / 32.0, 1.0 );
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
uniform sampler2D uState;
uniform float exposure, uAuto, sunCos, uGlare;
varying vec3 vDir;

float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }

float hg( float c, float g ) {
	float g2 = g * g;
	return ( 1.0 - g2 ) / ( 4.0 * PI * pow( max( 1.0 + g2 - 2.0 * g * c, 1e-4 ), 1.5 ) );
}

// Scattering by water droplets: a strong forward lobe and a weak backward one, each narrowing less
// for light that has been scattered several times (the octaves of Wrenninge's approximation).
vec3 cloudLight( vec3 sunL, float c, float tau ) {
	vec3 L = vec3( 0.0 );
	float a = 1.0, b = 1.0, k = 1.0;
	for ( int i = 0; i < 3; i ++ ) {
		float phase = mix( hg( c, 0.8 * k ), hg( c, - 0.25 * k ), 0.25 );
		L += b * phase * exp( - tau * a );
		a *= 0.5; b *= 0.5; k *= 0.5;
	}
	return sunL * L;
}

// Veiling glare: light scattered inside the eye around a bright source, per unit of its illuminance,
// at theta degrees from it. CIE 146:2002 general disability glare, observer aged 25, brown eyes.
float glareFunction( float theta ) {
	float t = max( theta, 0.25 );
	return 10.0 / ( t * t * t ) + ( 5.0 / ( t * t ) + 0.05 / t ) * 1.0256 + 0.00125;
}

// Radiance of land at P with normal n, lit by the light l and the sky, seen through dist km of air
// along d: aerial perspective dims it and lays the glow of the air in front over it.
vec3 landLight( vec3 d, vec3 P, vec3 n, vec3 albedo, float dist, vec3 l, vec3 lightG, vec3 ambient, float moonE, bool shadows ) {
	float shadow = shadows ? cloudTransmittance( P, l, 6 ) : 1.0;
	vec3 E = lightG * max( dot( n, l ), 0.0 ) * shadow + PI * ambient * ( 0.6 + 0.4 * n.y );
	vec3 T;
	vec3 air = aerial( d, dist, moonE, T );
	return albedo / PI * E * T + air;
}

vec3 aces( vec3 x ) {
	return clamp( x * ( 2.51 * x + 0.03 ) / ( x * ( 2.43 * x + 0.59 ) + 0.14 ), 0.0, 1.0 );
}

void main() {
	vec3 d = normalize( vDir );
	vec3 s = normalize( sunDirection ), m = normalize( moonDirection );
	vec3 o = observer();
	vec4 st0 = texelFetch( uState, ivec2( 0, 0 ), 0 );
	vec3 ambientSun = texelFetch( uState, ivec2( 1, 0 ), 0 ).rgb;
	vec3 ambientMoonUnit = texelFetch( uState, ivec2( 2, 0 ), 0 ).rgb;
	float moonE = moonIlluminance();
	vec3 ambient = ambientSun + moonE * ambientMoonUnit + nightGlow( 0.7 );
	vec3 skylight = uCoverage > 0.0 ? texelFetch( uState, ivec2( 3, 0 ), 0 ).rgb + nightGlow( 0.7 ) : ambient;
	float jitter = ign( gl_FragCoord.xy );
	float el = asin( clamp( d.y, - 1.0, 1.0 ) );
	float az = azimuthOf( d );
	float pix = max( fwidth( el ), 1e-5 );

	// the light that lights clouds and land: the Sun by day, the Moon by night
	bool byMoon = s.y < - 0.1 && uMoon > 0.5;
	vec3 l = byMoon ? m : s;
	float lightScale = byMoon ? moonE : 1.0;

	vec3 L = airLight( d, moonE );
	vec3 Tview = transmit( uCameraHeight, d.y );

	// the Sun's and Moon's discs, behind everything in the sky
	vec3 Lspace = vec3( 0.0 );
	float cs = dot( d, s );
	if ( cs > sunCos ) {
		float r = sqrt( max( 0.0, 1.0 - cs * cs ) ) / sqrt( max( 1e-9, 1.0 - sunCos * sunCos ) );
		float limb = ( 1.0 - 0.6 * ( 1.0 - sqrt( max( 0.0, 1.0 - r * r ) ) ) ) / 0.8; // limb darkening, mean 1
		Lspace += vec3( 1.0, 0.98, 0.95 ) * limb / ( PI * SUN_RADIUS * SUN_RADIUS );
	}
	float cm = dot( d, m );
	if ( uMoon > 0.5 && cm > cos( MOON_RADIUS ) ) {
		// a point on the Moon's near side, and its brightness by the Lommel–Seeliger law of dusty surfaces
		vec3 q = ( d - m * cm ) / MOON_RADIUS;
		vec3 n = normalize( q - m * sqrt( max( 0.0, 1.0 - dot( q, q ) ) ) );
		float mu0 = max( dot( n, s ), 0.0 ), mu = max( dot( n, - m ), 1e-3 );
		float alpha = acos( clamp( dot( s, - m ), - 1.0, 1.0 ) );
		float surge = 1.0 + 0.6 / ( 1.0 + tan( alpha * 0.5 ) / 0.06 );
		float earthshine = 1.2e-4 * alpha / PI;
		Lspace += vec3( 1.0, 0.96, 0.9 ) * 0.072 * ( mu0 / ( mu0 + mu ) * surge / 1.6 + earthshine );
	}
	L += Lspace * Tview;
	float open = d.y > - 0.02 ? dot( Tview, vec3( 0.2126, 0.7152, 0.0722 ) ) : 0.0; // how much of space shows through

	// ---- clouds, marched from the cloud base to the cloud top
	if ( d.y > 0.0 && ( uCoverage > 0.0 || uCirrus > 0.0 ) ) {
		vec3 Lc = vec3( 0.0 );
		float Tc = 1.0, depth = 0.0, weight = 0.0;
		float c = dot( d, l );
		if ( uCoverage > 0.0 ) {
			float t0 = sphereFar( o, d, RG + CLOUD_BASE ), t1 = min( sphereFar( o, d, RG + CLOUD_TOP ), t0 + 30.0 );
			if ( t0 < 55.0 ) {
				int steps = int( mix( 72.0, 48.0, clamp( d.y * 3.0, 0.0, 1.0 ) ) ); // more where the path through the layer is long
				float dt = ( t1 - t0 ) / float( steps );
				for ( int i = 0; i < steps; i ++ ) {
					float t = t0 + ( float( i ) + jitter ) * dt;
					vec3 p = o + d * t;
					float rho = cloudDensity( p, t < 25.0 );
					if ( rho < 0.003 ) continue;
					float h = length( p ) - RG;
					float hf = ( h - CLOUD_BASE ) / ( CLOUD_TOP - CLOUD_BASE );
					// optical depth towards the light, with steps that lengthen away from the sample
					float tau = 0.0, step = 0.04;
					vec3 lp = p;
					for ( int j = 0; j < 6; j ++ ) {
						lp += l * step;
						tau += cloudDensity( lp, j < 3 ) * step;
						step *= 1.8;
					}
					tau *= CLOUD_EXTINCTION;
					vec3 sunL = transmit( h, dot( normalize( p ), l ) ) * lightScale;
					// deep inside thick cloud, sunlight arrives diffused, as the two-stream theory of radiative transfer gives it
					vec3 diffused = sunL * max( l.y, 0.0 ) / PI / ( 1.0 + 0.75 * ( 1.0 - 0.85 ) * tau );
					// thin outer parts scatter less light back towards the Sun's side than the full depth does (the
					// "powder" effect), which darkens the creases between billows when the cloud is lit from the front
					float powder = mix( 1.0 - exp( - rho * CLOUD_EXTINCTION * 0.12 ), 1.0, smoothstep( - 0.2, 0.8, c ) );
					vec3 Ls = cloudLight( sunL, c, tau ) * powder + diffused + ambient * ( 0.3 + 0.7 * hf );
					float sigma = rho * CLOUD_EXTINCTION;
					float stepT = exp( - sigma * dt );
					Lc += Tc * Ls * ( 1.0 - stepT ); // single-scattering albedo of water is 1
					depth += t * Tc * ( 1.0 - stepT );
					weight += Tc * ( 1.0 - stepT );
					Tc *= stepT;
					if ( Tc < 0.01 ) break;
				}
				// fade the far edge of the layer into the haze, where the steps are too long to resolve it
				float far = smoothstep( 55.0, 25.0, t0 );
				Lc *= far;
				Tc = mix( 1.0, Tc, far );
			}
		}
		if ( uCirrus > 0.0 ) {
			// a thin sheet of ice cloud, drawn out in streaks by the wind at its height
			float tc = sphereFar( o, d, RG + CIRRUS );
			vec3 p = o + d * tc + uWind * 2.0;
			float streak = texture( uNoise, vec3( p.x * 0.012, p.z * 0.05, 0.55 ) ).r * texture( uNoise, vec3( p.x * 0.05 + 0.3, p.z * 0.11, 0.62 ) ).g;
			float tauC = uCirrus * smoothstep( 0.18, 0.6, streak ) * 2.5 * ( 0.5 / max( d.y, 0.06 ) ) * 0.5;
			tauC *= smoothstep( 0.0, 0.08, d.y );
			if ( tauC > 1e-4 ) {
				vec3 sunL = transmit( CIRRUS, dot( normalize( p ), l ) ) * lightScale;
				vec3 Lci = ( sunL * mix( hg( c, 0.75 ), hg( c, - 0.2 ), 0.3 ) + ambient * 0.5 ) * ( 1.0 - exp( - tauC ) );
				Lc += Tc * Lci;
				if ( weight < 1e-3 ) { depth = tc; weight = 1.0; }
				Tc *= exp( - tauC );
			}
		}
		if ( Tc < 0.999 ) {
			float dist = weight > 0.0 ? depth / weight : 10.0;
			// the air in front of the cloud veils it; the cloud hides the air and space behind it
			vec3 Tf;
			vec3 front = aerial( d, dist, moonE, Tf );
			L = front + Tf * Lc + Tc * max( L - front, vec3( 0.0 ) );
			open *= Tc;
		}
	}

	// ---- land: the plain the observer stands above, and ranges of hills, painted from the farthest in
	if ( uTerrain > 0.5 ) {
		vec3 lightG = transmit( 0.1, l.y ) * lightScale;
		vec2 hd = normalize( d.xz + vec2( 1e-6, 0.0 ) );
		vec3 toEye = - vec3( hd.x, 0.0, hd.y ), side = vec3( - hd.y, 0.0, hd.x );
		float ground = sphereNear( o, d, RG );
		bool plainDone = ground < 0.0;
		bool shadows = byMoon || s.y > 0.02;
		for ( int i = 3; i >= - 1; i -- ) {
			float D = i >= 0 ? LAYER_DIST[ i ] : 0.0;
			if ( ! plainDone && ground > D ) {
				// the plain, in patches of grass, crops and woods some hundreds of metres across
				plainDone = true;
				vec3 P = o + d * ground;
				float far = smoothstep( 0.02, 0.08, ground * pix / max( - d.y, 0.01 ) ); // where a pixel spans more than the patches, show their average
				float wood = mix( smoothstep( 0.6, 0.7, texture( uNoise, vec3( P.xz * 0.8, 0.77 ) ).r ), 0.25, far );
				float crop = mix( texture( uNoise, vec3( P.xz * 0.35, 0.52 ) ).g, 0.5, far );
				vec3 albedo = mix( mix( vec3( 0.07, 0.10, 0.04 ), vec3( 0.13, 0.12, 0.06 ), smoothstep( 0.4, 0.7, crop ) ), vec3( 0.03, 0.05, 0.025 ), wood );
				L = landLight( d, P, vec3( 0.0, 1.0, 0.0 ), albedo, ground, l, lightG, skylight, moonE, shadows );
				open = 0.0;
			}
			if ( i < 0 ) break;
			float ridge = layerAngle( i, az, true );
			float below = ridge - el;
			float cover = clamp( below / pix + 0.5, 0.0, 1.0 );
			if ( cover <= 0.0 ) continue;
			// a point on the hillside: the farther below the crest, the nearer the eye, on slopes of about 1 in 4
			float dist = max( D - below * D / 0.25, 0.3 );
			if ( ground > 0.0 ) dist = min( dist, ground );
			vec3 P = o + d * dist;
			// the slope faces the eye and turns with the line of the crest
			float slope = ( layerAngle( i, az + 0.01, false ) - layerAngle( i, az - 0.01, false ) ) / 0.02;
			float swell = texture( uNoise, vec3( P.xz * 0.6, 0.31 ) ).r - 0.5;
			vec3 n = normalize( vec3( 0.0, 1.0, 0.0 ) + toEye * ( 0.25 + 0.3 * swell ) - side * slope * 0.8 );
			float far = smoothstep( 0.02, 0.08, dist * pix / 0.25 );
			float wood = mix( smoothstep( 0.6, 0.7, texture( uNoise, vec3( P.xz * 0.8, 0.77 ) ).r ), 0.3, far );
			float crop = mix( texture( uNoise, vec3( P.xz * 0.35, 0.52 ) ).g, 0.5, far );
			vec3 albedo = mix( mix( vec3( 0.07, 0.10, 0.04 ), vec3( 0.13, 0.12, 0.06 ), smoothstep( 0.4, 0.7, crop ) ), vec3( 0.03, 0.05, 0.025 ), wood );
			float crowns = smoothstep( 0.0, 0.01, ridge - layerAngle( i, az, false ) ) * smoothstep( 0.004, 0.0, below );
			albedo = mix( albedo, vec3( 0.03, 0.045, 0.025 ), crowns );
			L = mix( L, landLight( d, P, n, albedo, dist, l, lightG, skylight, moonE, shadows ), cover );
			open *= 1.0 - cover;
		}
	}

	// ---- glare of the eye around the Sun and the Moon, from what of each is in view
	float gs = degrees( acos( clamp( cs, - 1.0, 1.0 ) ) );
	L += uGlare * glareFunction( gs ) * transmit( uCameraHeight, s.y ) * st0.r * smoothstep( 0.0, 0.5, gs ) * step( - 0.03, s.y );
	if ( uMoon > 0.5 ) {
		float gm = degrees( acos( clamp( cm, - 1.0, 1.0 ) ) );
		L += uGlare * glareFunction( gm ) * transmit( uCameraHeight, m.y ) * moonE * st0.g * smoothstep( 0.0, 0.5, gm ) * step( - 0.03, m.y );
	}

	// ---- the eye: adaptation, night vision, and a film-like response
	float adapt = max( st0.b, 1e-9 );
	// how far the eye adapts: much of the way by day and in twilight, nearly all the way in the dark, where
	// the eye's own sensitivity keeps a moonless night from looking wholly black
	float r = adapt / 0.05;
	float q = mix( 0.62, 0.8, smoothstep( log( 1e-5 ), log( 1e-8 ), log( r ) ) );
	float ex = uAuto > 0.5 ? exposure * 0.45 / ( 0.05 * pow( r, q ) ) : exposure;
	vec3 c = L * ex;
	// rods take over below a few cd/m² and see no colour; their light looks bluish (Jensen et al. 2000)
	float cd = adapt * 1.2e5;
	float photopic = uAuto > 0.5 ? clamp( ( log( cd ) - log( 0.01 ) ) / ( log( 3.0 ) - log( 0.01 ) ), 0.0, 1.0 ) : 1.0;
	if ( photopic < 1.0 ) {
		vec3 X = mat3( 0.4124, 0.2126, 0.0193, 0.3576, 0.7152, 0.1192, 0.1805, 0.0722, 0.9505 ) * c;
		float V = X.y * ( 1.33 * ( 1.0 + min( ( X.y + X.z ) / max( X.x, 1e-12 ), 6.0 ) ) - 1.68 );
		c = mix( max( V, 0.0 ) * vec3( 0.80, 0.98, 1.35 ) * 0.5, c, photopic );
	}
	c = aces( c );
	c += ( jitter - 0.5 ) / 255.0; // dither, so the dark sky does not band
	gl_FragColor = vec4( c, 1.0 - clamp( open, 0.0, 1.0 ) );
	#include <colorspace_fragment>
}
`;

// Without float render targets: a plain gradient, so the page still shows a sky.
const FALLBACK_FRAGMENT = /* glsl */`
uniform vec3 sunDirection;
varying vec3 vDir;
void main() {
	vec3 d = normalize( vDir );
	float day = smoothstep( - 0.1, 0.2, normalize( sunDirection ).y );
	vec3 c = mix( vec3( 0.01, 0.015, 0.04 ), mix( vec3( 0.55, 0.7, 0.9 ), vec3( 0.2, 0.4, 0.8 ), max( d.y, 0.0 ) ), day );
	gl_FragColor = vec4( d.y < 0.0 ? c * 0.3 : c, 1.0 );
	#include <colorspace_fragment>
}
`;
