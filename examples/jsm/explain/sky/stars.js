import { BufferAttribute, CustomBlending, OneFactor, OneMinusDstAlphaFactor, ZeroFactor, BufferGeometry, Points, ShaderMaterial, Vector2 } from 'naz.js';

/**
 * A field of stars on the celestial sphere: brightness follows the real distribution of
 * star counts with magnitude (about three times as many stars per magnitude fainter),
 * colours range from blue-white to orange, and positions are random but repeatable.
 * It is not a catalogue, so constellations are not real.
 *
 * Rotate the returned object about the celestial pole by the sidereal time to make the
 * sky turn, and fade it with `setVisibility` as the atmosphere brightens. Drawn over a sky
 * from `Atmosphere.createSky`, each star is dimmed by the air and hidden by clouds and land.
 *
 * @param {Object} [o]
 * @param {number} [o.count=4000]
 * @param {number} [o.faintest=6] - Faintest magnitude drawn.
 * @param {number} [o.radius=1] - Sphere radius; keep it inside the camera's far plane.
 * @param {number} [o.seed=1]
 * @return {Points} with `setVisibility(v)` for v in [0, 1].
 */
export function createStarField( { count = 4000, faintest = 6, radius = 1, seed = 1 } = {} ) {

	let s = seed >>> 0;
	const random = () => {

		s = ( s + 0x6D2B79F5 ) | 0;
		let t = Math.imul( s ^ ( s >>> 15 ), 1 | s );
		t = ( t + Math.imul( t ^ ( t >>> 7 ), 61 | t ) ) ^ t;
		return ( ( t ^ ( t >>> 14 ) ) >>> 0 ) / 4294967296;

	};

	const position = new Float32Array( count * 3 );
	const magnitude = new Float32Array( count );
	const temperature = new Float32Array( count );
	for ( let i = 0; i < count; i ++ ) {

		const z = random() * 2 - 1, a = random() * Math.PI * 2, r = Math.sqrt( 1 - z * z );
		position.set( [ r * Math.cos( a ) * radius, z * radius, r * Math.sin( a ) * radius ], i * 3 );
		// N(<m) grows as 10^(0.48 m): invert a uniform variate to get magnitudes from -1 to the faint limit
		const u = random();
		const lo = Math.pow( 10, 0.48 * - 1 ), hi = Math.pow( 10, 0.48 * faintest );
		magnitude[ i ] = Math.log10( lo + u * ( hi - lo ) ) / 0.48;
		temperature[ i ] = random();

	}

	const geometry = new BufferGeometry();
	geometry.setAttribute( 'position', new BufferAttribute( position, 3 ) );
	geometry.setAttribute( 'magnitude', new BufferAttribute( magnitude, 1 ) );
	geometry.setAttribute( 'temperature', new BufferAttribute( temperature, 1 ) );

	const material = new ShaderMaterial( {
		uniforms: { visibility: { value: 1 }, resolution: { value: new Vector2( 1, 1 ) }, faintest: { value: faintest } },
		vertexShader: /* glsl */`
			attribute float magnitude;
			attribute float temperature;
			uniform float visibility;
			uniform float faintest;
			uniform vec2 resolution;
			varying float vBrightness;
			varying vec3 vColor;
			void main() {
				gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
				// each magnitude is a factor of 2.512 in brightness; bright stars also look larger
				float b = pow( 2.512, 3.0 - magnitude ); // stars of magnitude 3 and brighter at full strength
				float px = resolution.y / 900.0;
				gl_PointSize = clamp( ( 1.2 + 1.6 * sqrt( b ) ) * px * 2.0, 1.0, 10.0 * px );
				// stars below the horizon are hidden by the ground, measured in world space so the field can turn freely
				vec3 up = normalize( ( modelMatrix * vec4( position, 1.0 ) ).xyz - ( modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz );
				float horizon = smoothstep( - 0.005, 0.03, up.y );
				vBrightness = clamp( b, 0.0, 1.0 ) * visibility * horizon * smoothstep( faintest + 0.5, faintest - 1.0, magnitude );
				vColor = mix( vec3( 0.75, 0.85, 1.0 ), vec3( 1.0, 0.82, 0.6 ), temperature );
			}`,
		fragmentShader: /* glsl */`
			varying float vBrightness;
			varying vec3 vColor;
			void main() {
				vec2 p = gl_PointCoord * 2.0 - 1.0;
				float a = exp( - dot( p, p ) * 3.5 ) * vBrightness;
				if ( a < 0.004 ) discard;
				gl_FragColor = vec4( vColor * a * a, a );
				#include <colorspace_fragment>
			}`,
		transparent: true,
		depthWrite: false,
		// added to the picture, scaled by how open the sky is there, which a sky leaves in alpha
		blending: CustomBlending,
		blendSrc: OneMinusDstAlphaFactor,
		blendDst: OneFactor,
		blendSrcAlpha: ZeroFactor,
		blendDstAlpha: OneFactor
	} );
	material.userData.nazResolution = true;

	const points = new Points( geometry, material );
	points.frustumCulled = false;
	points.renderOrder = - 900; // over the sky dome, under everything else
	points.setVisibility = ( v ) => {

		material.uniforms.visibility.value = Math.max( 0, Math.min( 1, v ) );
		points.visible = v > 0.001;

	};

	return points;

}
