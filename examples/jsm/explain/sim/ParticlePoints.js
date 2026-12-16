import { BufferGeometry, BufferAttribute, Points, ShaderMaterial, Color, Vector2, DynamicDrawUsage } from 'naz.js';

/**
 * Many small spheres drawn as shaded point sprites with real perspective size,
 * depth-tested so no sorting is needed. Each point has a 0..1 `highlight` that
 * blends toward a second colour (e.g. a particle that just collided).
 *
 * @param {number} count
 * @param {Object} [opts]
 * @param {number} [opts.radius=0.02] - World-space radius.
 * @param {number|string} [opts.color]
 * @param {number|string} [opts.highlightColor]
 * @param {number} [opts.dimensions=3] - Layout of the positions array passed to `update`.
 * @return {Points & {update: (positions: ArrayLike<number>, highlight?: ArrayLike<number>) => void}} With `update(positions, highlight?)`.
 */
export function createParticlePoints( count, { radius = 0.02, color = 0x2f6fb6, highlightColor = 0xe8743b, dimensions = 3 } = {} ) {

	const geometry = new BufferGeometry();
	const pos = new BufferAttribute( new Float32Array( count * 3 ), 3 ).setUsage( DynamicDrawUsage );
	const hl = new BufferAttribute( new Float32Array( count ), 1 ).setUsage( DynamicDrawUsage );
	geometry.setAttribute( 'position', pos );
	geometry.setAttribute( 'highlight', hl );

	const material = new ShaderMaterial( {
		uniforms: {
			uRadius: { value: radius },
			uColor: { value: new Color( color ) },
			uHighlight: { value: new Color( highlightColor ) },
			resolution: { value: new Vector2( 1, 1 ) }
		},
		vertexShader: /* glsl */`
			attribute float highlight;
			uniform float uRadius;
			uniform vec2 resolution;
			varying float vHighlight;
			void main() {
				vec4 mv = modelViewMatrix * vec4( position, 1.0 );
				gl_Position = projectionMatrix * mv;
				// diameter in device pixels: world size times the projection's pixels-per-unit at this depth
				float pxPerUnit = projectionMatrix[ 1 ][ 1 ] * 0.5 * resolution.y / gl_Position.w;
				gl_PointSize = max( 2.0, 2.0 * uRadius * pxPerUnit );
				vHighlight = highlight;
			}
		`,
		fragmentShader: /* glsl */`
			uniform vec3 uColor;
			uniform vec3 uHighlight;
			varying float vHighlight;
			void main() {
				vec2 p = gl_PointCoord * 2.0 - 1.0;
				float r2 = dot( p, p );
				float w = fwidth( r2 );
				float a = 1.0 - smoothstep( 1.0 - w, 1.0, r2 );
				if ( a <= 0.0 ) discard;
				vec3 c = mix( uColor, uHighlight, vHighlight );
				c *= 1.0 - 0.35 * r2; // darker rim reads as a sphere
				gl_FragColor = vec4( c, 1.0 );
				#include <colorspace_fragment>
				gl_FragColor.rgb *= a;
				gl_FragColor.a = a;
			}
		`,
		transparent: false,
		premultipliedAlpha: true
	} );
	material.userData.nazResolution = true;

	const points = new Points( geometry, material );
	points.frustumCulled = false;

	/**
	 * @param {ArrayLike<number>} positions - `dimensions` values per point (2D points get z = 0).
	 * @param {ArrayLike<number>} [highlight] - 0..1 per point.
	 */
	points.update = ( positions, highlight = null ) => {

		const a = pos.array;
		for ( let i = 0; i < count; i ++ ) {

			a[ 3 * i ] = positions[ i * dimensions ];
			a[ 3 * i + 1 ] = positions[ i * dimensions + 1 ];
			a[ 3 * i + 2 ] = dimensions > 2 ? positions[ i * dimensions + 2 ] : 0;

		}

		pos.needsUpdate = true;
		if ( highlight ) {

			hl.array.set( highlight );
			hl.needsUpdate = true;

		}

	};

	return points;

}
