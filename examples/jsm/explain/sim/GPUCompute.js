import {
	BufferGeometry,
	Camera,
	ClampToEdgeWrapping,
	Float32BufferAttribute,
	FloatType,
	GLSL3,
	HalfFloatType,
	Mesh,
	NearestFilter,
	RawShaderMaterial,
	RGBAFormat,
	Scene,
	WebGLRenderTarget
} from 'naz.js';

/**
 * Minimal GPGPU on the shared WebGL2 renderer: float render targets, ping-pong pairs
 * and full-screen fragment passes that may be restricted to a rectangle.
 *
 * All sampling in pass shaders is done with `texelFetch`, so nothing depends on
 * float linear filtering (missing on most phones). Use `bilerp()` from `GLSL_COMMON`
 * when a pass needs values between texels.
 *
 * @module explain/sim/GPUCompute
 */

const VERTEX = /* glsl */`
in vec3 position;
void main() {
	gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;

/** Prepended to every pass fragment shader. */
export const GLSL_COMMON = /* glsl */`
precision highp float;
precision highp int;
precision highp sampler2D;
out vec4 fragColor;

// Manual bilinear filtering at continuous texel coordinates p (texel centres at i + 0.5).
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

let triangle = null;

function fullScreenTriangle() {

	if ( triangle === null ) {

		triangle = new BufferGeometry();
		triangle.setAttribute( 'position', new Float32BufferAttribute( [ - 1, - 1, 0, 3, - 1, 0, - 1, 3, 0 ], 3 ) );

	}

	return triangle;

}

/**
 * Picks the best renderable float type: 32-bit if the device can render to it,
 * otherwise 16-bit, otherwise null (no GPU simulation possible).
 *
 * @param {WebGLRenderer} renderer
 * @return {?number} FloatType, HalfFloatType or null.
 */
export function floatTargetType( renderer ) {

	const ext = renderer.extensions;
	if ( ext.has( 'EXT_color_buffer_float' ) ) return FloatType;
	if ( ext.has( 'EXT_color_buffer_half_float' ) ) return HalfFloatType;
	return null;

}

/**
 * Creates an RGBA float render target with nearest filtering.
 *
 * @param {number} width
 * @param {number} height
 * @param {Object} [options]
 * @return {WebGLRenderTarget}
 */
export function createTarget( width, height, { type = FloatType, wrapS = ClampToEdgeWrapping, wrapT = ClampToEdgeWrapping } = {} ) {

	return new WebGLRenderTarget( width, height, {
		type,
		format: RGBAFormat,
		minFilter: NearestFilter,
		magFilter: NearestFilter,
		wrapS,
		wrapT,
		depthBuffer: false,
		stencilBuffer: false,
		generateMipmaps: false
	} );

}

/** Two render targets that swap roles after every write. */
export class PingPong {

	/**
	 * @param {number} width
	 * @param {number} height
	 * @param {Object} [options]
	 */
	constructor( width, height, options ) {

		this.width = width;
		this.height = height;
		this.read = createTarget( width, height, options );
		this.write = createTarget( width, height, options );

	}

	/** The texture holding the latest state. */
	get texture() {

		return this.read.texture;

	}

	swap() {

		const t = this.read;
		this.read = this.write;
		this.write = t;

	}

	dispose() {

		this.read.dispose();
		this.write.dispose();

	}

}

/**
 * A full-screen fragment program. `fragment` is GLSL ES 3.00 without a version line;
 * `GLSL_COMMON` is prepended, so it writes `fragColor` and may call `bilerp()`.
 */
export class ComputePass {

	/**
	 * @param {string} fragment
	 * @param {Object} [uniforms] - Uniforms as `{ name: { value } }`.
	 * @param {Object} [defines]
	 */
	constructor( fragment, uniforms = {}, defines = {} ) {

		this.material = new RawShaderMaterial( {
			glslVersion: GLSL3,
			vertexShader: VERTEX,
			fragmentShader: GLSL_COMMON + fragment,
			uniforms,
			defines,
			depthTest: false,
			depthWrite: false
		} );
		this.uniforms = this.material.uniforms;

		this._mesh = new Mesh( fullScreenTriangle(), this.material );
		this._mesh.frustumCulled = false;
		this._scene = new Scene();
		this._scene.add( this._mesh );

	}

	/**
	 * Runs the pass into `target`, optionally only inside the pixel rectangle `rect`
	 * ({ x, y, width, height }, origin bottom-left). Pixels outside keep their values.
	 *
	 * @param {WebGLRenderer} renderer
	 * @param {WebGLRenderTarget} target
	 * @param {?Object} [rect=null]
	 */
	run( renderer, target, rect = null ) {

		const prevTarget = renderer.getRenderTarget();
		const prevAutoClear = renderer.autoClear;
		renderer.autoClear = false;

		if ( rect ) {

			target.viewport.set( 0, 0, target.width, target.height );
			target.scissor.set( rect.x, rect.y, rect.width, rect.height );
			target.scissorTest = true;

		} else {

			target.viewport.set( 0, 0, target.width, target.height );
			target.scissorTest = false;

		}

		renderer.setRenderTarget( target );
		renderer.render( this._scene, CAMERA );
		renderer.setRenderTarget( prevTarget );
		renderer.autoClear = prevAutoClear;

	}

	dispose() {

		this.material.dispose();

	}

}

const CAMERA = new Camera();

/**
 * Reads a render target back to the CPU (slow; for tests and probes only).
 *
 * @param {WebGLRenderer} renderer
 * @param {WebGLRenderTarget} target
 * @param {number} [x=0]
 * @param {number} [y=0]
 * @param {number} [width=target.width]
 * @param {number} [height]
 * @return {Float32Array} RGBA values, row-major from the bottom row.
 */
export function readTarget( renderer, target, x = 0, y = 0, width = target.width, height = target.height ) {

	const out = new Float32Array( width * height * 4 );

	if ( target.texture.type === HalfFloatType ) {

		const half = new Uint16Array( width * height * 4 );
		renderer.readRenderTargetPixels( target, x, y, width, height, half );
		for ( let i = 0; i < half.length; i ++ ) out[ i ] = halfToFloat( half[ i ] );

	} else renderer.readRenderTargetPixels( target, x, y, width, height, out );

	return out;

}

function halfToFloat( h ) {

	const s = ( h & 0x8000 ) ? - 1 : 1;
	const e = ( h >> 10 ) & 0x1f;
	const f = h & 0x3ff;
	if ( e === 0 ) return s * Math.pow( 2, - 14 ) * ( f / 1024 );
	if ( e === 31 ) return f ? NaN : s * Infinity;
	return s * Math.pow( 2, e - 15 ) * ( 1 + f / 1024 );

}
