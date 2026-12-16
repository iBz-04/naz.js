import {
	InstancedBufferGeometry,
	InstancedBufferAttribute,
	Float32BufferAttribute,
	Mesh,
	ShaderMaterial,
	Vector2,
	Vector4,
	Color,
	DoubleSide,
	RepeatWrapping
} from 'naz.js';
import { ComputePass, PingPong, createTarget } from './GPUCompute.js';

/**
 * Streak markers carried by a FluidGrid, entirely on the GPU: positions advance by
 * midpoint (RK2) integration through the staggered velocity field, and each marker's
 * recent path is kept in a ring-buffer texture that a mesh draws as fading ribbons
 * of constant pixel width.
 *
 * Markers are released from `sources` (points in simulation units) on a fixed
 * cadence and respawn when they leave the domain, enter an obstacle or exceed
 * `lifetime`.
 */
export class FlowMarkers {

	/**
	 * @param {FluidGrid} fluid
	 * @param {Object} [options]
	 * @param {Array<Array<number>>} [options.sources] - Release points [x, y]; default: a rake along the inlet.
	 * @param {number} [options.perSource=48] - Markers cycling through each source.
	 * @param {number} [options.history=48] - Trail samples kept per marker.
	 * @param {number} [options.sampleInterval=0.02] - Simulated seconds between trail samples.
	 * @param {number} [options.lifetime] - Seconds before respawn; default perSource * releaseInterval.
	 * @param {number} [options.releaseInterval=0.05] - Seconds between releases from one source.
	 */
	constructor( fluid, options = {} ) {

		this.fluid = fluid;
		const sources = options.sources || Array.from( { length: 9 }, ( _, k ) => [ 0.01 * fluid.width, ( k + 0.5 ) / 9 * fluid.height ] );
		this.sources = sources;
		this.perSource = options.perSource ?? 48;
		this.count = sources.length * this.perSource;
		this.history = options.history ?? 48;
		this.sampleInterval = options.sampleInterval ?? 0.02;
		this.releaseInterval = options.releaseInterval ?? 0.05;
		this.lifetime = options.lifetime ?? this.perSource * this.releaseInterval;
		this.time = 0;
		this._sampleClock = 0;
		this._row = 0;
		this.supported = fluid.supported;
		if ( ! this.supported ) return;

		const type = fluid.type;
		// marker state: x, y, birth time, source index
		this.state = new PingPong( this.count, 1, { type } );
		this.trail = createTarget( this.count, this.history, { type, wrapT: RepeatWrapping } );

		const srcData = new Float32Array( sources.length * 2 );
		sources.forEach( ( s, i ) => {

			srcData[ 2 * i ] = s[ 0 ];
			srcData[ 2 * i + 1 ] = s[ 1 ];

		} );

		this.uniforms = {
			uFluid: { value: fluid.texture },
			uMask: { value: fluid.mask.texture },
			uMarkers: { value: null },
			uTime: { value: 0 },
			uDt: { value: 0 },
			uLifetime: { value: this.lifetime },
			uRelease: { value: this.releaseInterval },
			uPerSource: { value: this.perSource },
			uSources: { value: Array.from( sources, ( s ) => new Vector2( s[ 0 ], s[ 1 ] ) ) },
			uDomain: { value: new Vector2( fluid.width, fluid.height ) }
		};

		const defines = Object.assign( {}, fluid._defines, { NSOURCES: sources.length } );
		this._advect = new ComputePass( ADVECT, this.uniforms, defines );
		this._write = new ComputePass( WRITE, this.uniforms, defines );
		this._material = null;
		this.reset();

	}

	reset() {

		if ( ! this.supported ) return;
		this.time = 0;
		this._sampleClock = 0;
		this._row = 0;
		const r = this.fluid.renderer;
		// Fill both states and the whole trail with "not yet born" (birth = +inf).
		this.uniforms.uTime.value = - 1;
		this.uniforms.uDt.value = 0;
		for ( let k = 0; k < 2; k ++ ) {

			this.uniforms.uMarkers.value = this.state.read.texture; // never sample the target being written
			this._advect.run( r, this.state.write );
			this.state.swap();

		}

		for ( let k = 0; k < this.history; k ++ ) this._writeRow( k );

	}

	/**
	 * Advances markers by `h` simulated seconds through the fluid's current field.
	 *
	 * @param {number} h
	 */
	step( h ) {

		if ( ! this.supported ) return;
		const u = this.uniforms, r = this.fluid.renderer;
		u.uFluid.value = this.fluid.texture;
		u.uMarkers.value = this.state.read.texture;
		u.uTime.value = this.time;
		u.uDt.value = h;
		this._advect.run( r, this.state.write );
		this.state.swap();
		this.time += h;

		this._sampleClock += h;
		if ( this._sampleClock >= this.sampleInterval ) {

			this._sampleClock %= this.sampleInterval;
			this._row = ( this._row + 1 ) % this.history;
			this._writeRow( this._row );

		}

		if ( this._material ) {

			this._material.uniforms.uMarkers.value = this.state.read.texture;
			this._material.uniforms.uHead.value = this._row;
			this._material.uniforms.uTime.value = this.time;

		}

	}

	_writeRow( row ) {

		const t = this.trail;
		this.uniforms.uMarkers.value = this.state.read.texture;
		t.viewport.set( 0, 0, t.width, t.height );
		this._write.run( this.fluid.renderer, t, { x: 0, y: row, width: this.count, height: 1 } );

	}

	/**
	 * A mesh drawing every marker's trail as a ribbon in simulation units (place it in
	 * the same space as the fluid's display plane, origin at the domain's corner).
	 *
	 * @param {Object} [opts]
	 * @param {number} [opts.width=1.5] - Ribbon width in CSS pixels.
	 * @param {number|string} [opts.color=0x111111]
	 * @param {number} [opts.opacity=0.8]
	 * @param {number} [opts.pixelRatio=1]
	 * @return {Mesh}
	 */
	createMesh( { width = 1.5, color = 0x111111, opacity = 0.8, pixelRatio = 1 } = {} ) {

		const n = this.history - 1;
		const seg = new Float32Array( n * 6 * 3 ); // per vertex: segment index, end (0 newer, 1 older), side
		const corners = [[ 0, - 1 ], [ 1, - 1 ], [ 1, 1 ], [ 0, - 1 ], [ 1, 1 ], [ 0, 1 ]];
		for ( let s = 0; s < n; s ++ ) for ( let k = 0; k < 6; k ++ ) {

			seg.set( [ s, corners[ k ][ 0 ], corners[ k ][ 1 ] ], ( s * 6 + k ) * 3 );

		}

		const g = new InstancedBufferGeometry();
		g.setAttribute( 'position', new Float32BufferAttribute( new Float32Array( n * 6 * 3 ), 3 ) );
		g.setAttribute( 'segment', new Float32BufferAttribute( seg, 3 ) );
		const ids = new Float32Array( this.count );
		for ( let i = 0; i < this.count; i ++ ) ids[ i ] = i;
		g.setAttribute( 'marker', new InstancedBufferAttribute( ids, 1 ) );
		g.instanceCount = this.count;

		const c = new Color( color );
		const material = new ShaderMaterial( {
			uniforms: {
				uTrail: { value: this.supported ? this.trail.texture : null },
				uMarkers: { value: this.supported ? this.state.read.texture : null },
				uHead: { value: 0 },
				uHistory: { value: this.history },
				uTime: { value: 0 },
				uLifetime: { value: this.lifetime },
				uColor: { value: new Vector4( c.r, c.g, c.b, opacity ) },
				uWidth: { value: width * pixelRatio },
				resolution: { value: new Vector2( 1, 1 ) }
			},
			vertexShader: RIBBON_VERTEX,
			fragmentShader: RIBBON_FRAGMENT,
			transparent: true,
			premultipliedAlpha: true,
			depthTest: false,
			depthWrite: false,
			side: DoubleSide // ribbon winding follows the flow direction
		} );
		material.userData.nazResolution = true;
		this._material = material;

		const mesh = new Mesh( g, material );
		mesh.frustumCulled = false;
		mesh.renderOrder = 2;
		return mesh;

	}

	dispose() {

		if ( ! this.supported ) return;
		this.state.dispose();
		this.trail.dispose();
		this._advect.dispose();
		this._write.dispose();
		if ( this._material ) this._material.dispose();

	}

}

const COMMON = /* glsl */`
uniform sampler2D uFluid;
uniform sampler2D uMask;
uniform sampler2D uMarkers;
uniform float uTime, uDt, uLifetime, uRelease, uPerSource;
uniform vec2 uSources[ NSOURCES ];
uniform vec2 uDomain;

// Velocity at a point (simulation units), interpolated from the staggered faces.
vec2 velocityAt( vec2 p ) {
	vec2 q = p / H;
	// u lives at ( i, j + 0.5 ), v at ( i + 0.5, j ) in cell units; shift so bilerp's centre convention matches.
	float u = bilerp( uFluid, vec2( q.x + 0.5, q.y ) ).r;
	float v = bilerp( uFluid, vec2( q.x, q.y + 0.5 ) ).g;
	return vec2( u, v );
}

bool blocked( vec2 p ) {
	if ( p.x < 0.0 || p.y < 0.0 || p.x >= uDomain.x || p.y >= uDomain.y ) return true;
	return texelFetch( uMask, ivec2( p / H ), 0 ).r > 0.5;
}
`;

const ADVECT = COMMON + /* glsl */`
void main() {
	int id = int( gl_FragCoord.x );
	vec4 m = texelFetch( uMarkers, ivec2( id, 0 ), 0 );
	int src = id / int( uPerSource );
	float slot = float( id - src * int( uPerSource ) );

	// Each slot is (re)released on its own phase of the release cycle.
	float cycle = uPerSource * uRelease;
	float phase = slot * uRelease;

	if ( uTime < 0.0 ) { fragColor = vec4( 0.0, 0.0, 1e9, float( src ) ); return; }

	float age = uTime - m.z;
	bool dead = m.z > uTime || age > uLifetime || blocked( m.xy );
	// Release when the cycle passes this slot's phase.
	float tPrev = mod( uTime - phase, cycle );
	float tNext = mod( uTime + uDt - phase, cycle );
	bool releaseNow = tNext < tPrev || ( uTime == 0.0 && phase == 0.0 );

	if ( dead && releaseNow ) {
		fragColor = vec4( uSources[ src ], uTime + uDt, float( src ) );
		return;
	}
	if ( dead ) { fragColor = vec4( m.xy, m.z > uTime ? m.z : 1e9, m.w ); return; }

	vec2 k1 = velocityAt( m.xy );
	vec2 mid = m.xy + 0.5 * uDt * k1;
	vec2 k2 = velocityAt( mid );
	fragColor = vec4( m.xy + uDt * k2, m.z, m.w );
}
`;

const WRITE = COMMON + /* glsl */`
void main() {
	int id = int( gl_FragCoord.x );
	vec4 m = texelFetch( uMarkers, ivec2( id, 0 ), 0 );
	// Trail sample: position and the birth time it belongs to, so older lives are not joined to newer ones.
	fragColor = vec4( m.xy, m.z, 0.0 );
}
`;

const RIBBON_VERTEX = /* glsl */`
precision highp sampler2D;
attribute vec3 segment;
attribute float marker;
uniform sampler2D uTrail;
uniform sampler2D uMarkers;
uniform float uHead, uHistory, uTime, uLifetime, uWidth;
uniform vec2 resolution;
varying float vAlpha;
varying float vDist;

// Stored sample m (0 = newest) of this marker's path.
vec4 sampleAt( float m ) {
	float row = mod( uHead - m + uHistory, uHistory );
	return texelFetch( uTrail, ivec2( int( marker ), int( row ) ), 0 );
}

void main() {
	vec4 head = texelFetch( uMarkers, ivec2( int( marker ), 0 ), 0 );
	float s = segment.x;
	// Segment s joins point s - 1 (the live position when s = 0) to stored sample s.
	vec4 a = s < 0.5 ? head : sampleAt( s - 1.0 );
	vec4 b = sampleAt( s );
	bool valid = a.z == head.z && b.z == head.z && head.z <= uTime;

	vec4 ca = projectionMatrix * modelViewMatrix * vec4( a.xy, 0.0, 1.0 );
	vec4 cb = projectionMatrix * modelViewMatrix * vec4( b.xy, 0.0, 1.0 );
	vec2 dir = ( cb.xy / cb.w - ca.xy / ca.w ) * resolution;
	float len = length( dir );
	dir = len > 1e-6 ? dir / len : vec2( 1.0, 0.0 );
	vec2 normal = vec2( - dir.y, dir.x );

	float halfWidth = 0.5 * uWidth + 1.0; // one extra pixel for the anti-aliased edge
	vec4 c = segment.y < 0.5 ? ca : cb;
	c.xy += normal * segment.z * halfWidth * 2.0 / resolution * c.w;
	gl_Position = valid ? c : vec4( 2.0, 2.0, 2.0, 1.0 );

	float age = uTime - head.z;
	float fadeIn = smoothstep( 0.0, 0.1 * uLifetime, age );
	float fadeOut = 1.0 - smoothstep( 0.8 * uLifetime, uLifetime, age );
	vAlpha = ( 1.0 - ( s + segment.y ) / ( uHistory - 1.0 ) ) * fadeIn * fadeOut;
	vDist = segment.z * halfWidth;
}
`;

const RIBBON_FRAGMENT = /* glsl */`
uniform vec4 uColor;
uniform float uWidth;
varying float vAlpha;
varying float vDist;
void main() {
	float edge = clamp( 0.5 * uWidth + 0.5 - abs( vDist ), 0.0, 1.0 );
	float a = uColor.a * vAlpha * edge;
	gl_FragColor = vec4( uColor.rgb, 1.0 );
	#include <colorspace_fragment>
	gl_FragColor = vec4( gl_FragColor.rgb * a, a );
}
`;
