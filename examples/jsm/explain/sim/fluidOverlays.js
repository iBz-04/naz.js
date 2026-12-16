import {
	BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector2, Vector4
} from 'naz.js';

/**
 * Pieces drawn over a `FluidGrid` by the GPU straight from the fluid's own texture, so that
 * nothing is read back however many of them there are.
 *
 * @module explain/sim/fluidOverlays
 */

const STATE_GLSL = /* glsl */`
precision highp sampler2D;
uniform sampler2D uState;
uniform float uH;
vec4 stateAt( ivec2 i ) { return texelFetch( uState, clamp( i, ivec2( 0 ), textureSize( uState, 0 ) - 1 ), 0 ); }
vec4 stateLerp( vec2 p ) {
	vec2 q = p - 0.5, f = fract( q );
	ivec2 i = ivec2( floor( q ) );
	return mix( mix( stateAt( i ), stateAt( i + ivec2( 1, 0 ) ), f.x ), mix( stateAt( i + ivec2( 0, 1 ) ), stateAt( i + 1 ), f.x ), f.y );
}
// velocity at a point in simulation units, from the staggered faces
vec2 velocityAt( vec2 p ) {
	vec2 q = p / uH;
	return vec2( stateLerp( vec2( q.x + 0.5, q.y ) ).r, stateLerp( vec2( q.x, q.y + 0.5 ) ).g );
}
`;

/**
 * A lattice of velocity arrows over a fluid, each as long as the air there is fast. The arrows are
 * laid out and drawn by the GPU from the fluid's own texture, so nothing is read back.
 *
 * @param {FluidGrid} fluid
 * @param {Object} [o]
 * @param {number} [o.columns=40]
 * @param {number} [o.rows=20]
 * @param {number|string} [o.color=0xffffff]
 * @param {number} [o.opacity=0.8]
 * @param {number} [o.limit=Infinity] - Speed beyond which an arrow grows no longer.
 * @return {Mesh & {sync: (reach: number, pixelRatio?: number, weight?: number) => void, layout: (columns: number, rows: number) => void}} With `sync( reach, pixelRatio, weight )`, to call before every render with the length in CSS pixels of the
 *     arrow for unit speed and, for a small figure, a `weight` below 1 for lighter lines, and `layout( columns, rows )`,
 *     which changes the lattice to one no larger than the first.
 */
export function fluidArrows( fluid, { columns = 40, rows = 20, color = 0xffffff, opacity = 0.8, limit = Infinity } = {} ) {

	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute( 'position', new Float32BufferAttribute( [ 0, - 1, 0, 1, - 1, 0, 1, 1, 0, 0, - 1, 0, 1, 1, 0, 0, 1, 0 ], 3 ) );
	const anchor = new InstancedBufferAttribute( new Float32Array( columns * rows * 2 ), 2 );
	geometry.setAttribute( 'anchor', anchor );
	let across = 0, down = 0;
	function layout( nx, ny ) {

		if ( nx === across && ny === down ) return;
		across = nx;
		down = ny;
		for ( let j = 0, k = 0; j < ny; j ++ ) for ( let i = 0; i < nx; i ++, k += 2 ) {

			anchor.array[ k ] = ( i + 0.5 ) / nx * fluid.width;
			anchor.array[ k + 1 ] = ( j + 0.5 ) / ny * fluid.height;

		}

		anchor.needsUpdate = true;
		geometry.instanceCount = nx * ny;

	}

	layout( columns, rows );
	const c = new Color( color );
	const material = new ShaderMaterial( {
		uniforms: {
			uState: { value: fluid.supported ? fluid.texture : null },
			uH: { value: fluid.h },
			uReach: { value: 12 },
			uColor: { value: new Vector4( c.r, c.g, c.b, opacity ) },
			uPixel: { value: 1 },
			uLimit: { value: Math.min( limit, 1e6 ) },
			resolution: { value: new Vector2( 1, 1 ) }
		},
		vertexShader: STATE_GLSL + /* glsl */`
			attribute vec2 anchor;
			uniform float uReach, uPixel, uLimit;
			uniform vec2 resolution;
			varying vec2 vAt;
			varying float vLength;
			void main() {
				vec2 vel = velocityAt( anchor );
				float speed = length( vel );
				vec2 dir = speed > 1e-5 ? vel / speed : vec2( 1.0, 0.0 );
				float len = min( speed, uLimit ) * uReach, pad = 2.0 * uPixel, across = 4.0 * uPixel + pad;
				vec2 at = vec2( mix( - pad, len + pad, position.x ), position.y * across );
				vec2 px = dir * ( at.x - 0.5 * len ) + vec2( - dir.y, dir.x ) * at.y;
				vec4 clip = projectionMatrix * modelViewMatrix * vec4( anchor, 0.0, 1.0 );
				clip.xy += px * 2.0 / resolution * clip.w;
				gl_Position = clip;
				vAt = at;
				vLength = len;
			}
		`,
		fragmentShader: /* glsl */`
			uniform vec4 uColor;
			uniform float uPixel;
			varying vec2 vAt;
			varying float vLength;
			float toSegment( vec2 p, vec2 a, vec2 b ) {
				vec2 pa = p - a, ba = b - a;
				return length( pa - ba * clamp( dot( pa, ba ) / dot( ba, ba ), 0.0, 1.0 ) );
			}
			void main() {
				vec2 p = vec2( vAt.x, abs( vAt.y ) );
				float head = min( 0.45 * vLength, 3.6 * uPixel );
				float d = min( toSegment( p, vec2( 0.0 ), vec2( max( vLength, 1e-3 ), 0.0 ) ), toSegment( p, vec2( vLength, 0.0 ), vec2( vLength - head, 0.8 * head ) ) );
				float a = uColor.a * ( 1.0 - smoothstep( 0.55 * uPixel - 0.5, 0.55 * uPixel + 0.5, d ) ) * smoothstep( 0.6 * uPixel, 3.0 * uPixel, vLength );
				gl_FragColor = vec4( uColor.rgb, 1.0 );
				#include <colorspace_fragment>
				gl_FragColor = vec4( gl_FragColor.rgb * a, a );
			}
		`,
		transparent: true,
		premultipliedAlpha: true,
		depthTest: false,
		depthWrite: false,
		side: DoubleSide
	} );
	material.userData.nazResolution = true;
	const mesh = new Mesh( geometry, material );
	mesh.frustumCulled = false;
	mesh.renderOrder = 3;
	mesh.layout = layout;
	mesh.sync = ( reach, pixelRatio = 1, weight = 1 ) => {

		material.uniforms.uState.value = fluid.texture;
		material.uniforms.uReach.value = reach * pixelRatio;
		material.uniforms.uPixel.value = pixelRatio * weight;

	};

	return mesh;

}

/**
 * The profile of the streamwise speed across a fluid at one station, as a line that leans
 * downstream by the speed at each height. It is drawn by the GPU from the fluid's texture.
 *
 * @param {FluidGrid} fluid
 * @param {number} x - The station, in simulation units.
 * @param {Object} [o]
 * @param {number} [o.reach=0.2] - How far the line leans for unit speed, in simulation units.
 * @param {number} [o.width=2.5] - Line width in CSS pixels.
 * @param {number|string} [o.color=0xffffff]
 * @param {number} [o.pixelRatio=1]
 * @return {Mesh & {sync: function():void}} With `sync()`, to call after the fluid has stepped.
 */
export function fluidProfile( fluid, x, { reach = 0.2, width = 2.5, color = 0xffffff, pixelRatio = 1 } = {} ) {

	const n = fluid.ny, position = new Float32Array( n * 6 ), index = [];
	for ( let j = 0; j < n; j ++ ) {

		position.set( [ j, - 1, 0, j, 1, 0 ], j * 6 );
		if ( j < n - 1 ) index.push( 2 * j, 2 * j + 1, 2 * j + 3, 2 * j, 2 * j + 3, 2 * j + 2 );

	}

	const geometry = new BufferGeometry();
	geometry.setAttribute( 'position', new Float32BufferAttribute( position, 3 ) );
	geometry.setIndex( index );
	const c = new Color( color );
	const material = new ShaderMaterial( {
		uniforms: {
			uState: { value: fluid.supported ? fluid.texture : null },
			uH: { value: fluid.h },
			uStation: { value: Math.round( x / fluid.h ) },
			uReach: { value: reach },
			uWidth: { value: width * pixelRatio },
			uColor: { value: new Vector4( c.r, c.g, c.b, 1 ) },
			resolution: { value: new Vector2( 1, 1 ) }
		},
		vertexShader: STATE_GLSL + /* glsl */`
			uniform float uStation, uReach, uWidth;
			uniform vec2 resolution;
			varying float vAcross;
			vec4 point( float j ) {
				float u = stateAt( ivec2( int( uStation ), int( j ) ) ).r;
				return projectionMatrix * modelViewMatrix * vec4( uStation * uH + u * uReach, ( j + 0.5 ) * uH, 0.0, 1.0 );
			}
			void main() {
				float top = float( textureSize( uState, 0 ).y ) - 1.0;
				vec4 here = point( position.x ), below = point( max( position.x - 1.0, 0.0 ) ), above = point( min( position.x + 1.0, top ) );
				vec2 along = normalize( ( above.xy - below.xy ) * resolution );
				float side = 0.5 * uWidth + 1.0;
				here.xy += vec2( - along.y, along.x ) * position.y * side * 2.0 / resolution * here.w;
				gl_Position = here;
				vAcross = position.y * side;
			}
		`,
		fragmentShader: /* glsl */`
			uniform vec4 uColor;
			uniform float uWidth;
			varying float vAcross;
			void main() {
				float a = clamp( 0.5 * uWidth + 0.5 - abs( vAcross ), 0.0, 1.0 );
				gl_FragColor = vec4( uColor.rgb, 1.0 );
				#include <colorspace_fragment>
				gl_FragColor = vec4( gl_FragColor.rgb * a, a );
			}
		`,
		transparent: true,
		premultipliedAlpha: true,
		depthTest: false,
		depthWrite: false,
		side: DoubleSide
	} );
	material.userData.nazResolution = true;
	const mesh = new Mesh( geometry, material );
	mesh.frustumCulled = false;
	mesh.renderOrder = 4;
	mesh.sync = () => {

		material.uniforms.uState.value = fluid.texture;

	};

	return mesh;

}
