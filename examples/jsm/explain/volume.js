/**
 * Gas you can see into: a turbulent, ray-marched volume inside a cylinder, with a flame front
 * that grows through it, and a cone of spray droplets for fuel injection.
 *
 * @module explain/volume
 */

import { BackSide, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Matrix4, Mesh, Plane, Points, ShaderMaterial, Vector3, Vector4 } from 'naz.js';
import { getStage } from './Stage.js';

const noise = /* glsl */`
float hash( vec3 p ) {
	return fract( sin( dot( p, vec3( 13.54, 83.90, 342.88 ) ) ) * 43758.5453 );
}
float noise( vec3 p ) {
	vec3 i = floor( p ), f = fract( p );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix(
		mix( mix( hash( i ), hash( i + vec3( 1, 0, 0 ) ), f.x ), mix( hash( i + vec3( 0, 1, 0 ) ), hash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
		mix( mix( hash( i + vec3( 0, 0, 1 ) ), hash( i + vec3( 1, 0, 1 ) ), f.x ), mix( hash( i + vec3( 0, 1, 1 ) ), hash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ),
		f.z );
}`;

const gasVertex = /* glsl */`
varying vec3 vLocal;
void main() {
	vLocal = position;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const gasFragment = /* glsl */`
precision highp float;
uniform mat4 viewToLocal;
uniform float radius;
uniform float height;     // the proxy is one unit tall; this is its real height
uniform vec4 cut;         // keep n.p + w > 0, in the volume's own metric space
uniform vec3 charge;      // colour of the unburnt gas
uniform vec3 burnt;       // colour of what the flame leaves behind
uniform float density;
uniform vec3 flameCentre; // metric space
uniform float flameRadius;
uniform float heat;       // 0 = no glow
uniform float time;
varying vec3 vLocal;
${ noise }
const int STEPS = 10;
void main() {
	// this fragment is on the far wall; walk from it towards the eye until the gas ends
	vec3 exit = vec3( vLocal.x, vLocal.y * height, vLocal.z );
	vec3 eye = isOrthographic ? ( viewToLocal * vec4( 0.0, 0.0, 1.0, 0.0 ) ).xyz : ( viewToLocal * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz - vLocal;
	eye.y *= height;
	vec3 dir = normalize( eye );

	float reach = 1e6;
	float a = dot( dir.xz, dir.xz ), b = dot( exit.xz, dir.xz ), c = dot( exit.xz, exit.xz ) - radius * radius;
	if ( a > 1e-8 ) reach = min( reach, ( - b + sqrt( max( 0.0, b * b - a * c ) ) ) / a );
	if ( dir.y > 1e-6 ) reach = min( reach, ( height - exit.y ) / dir.y );
	if ( dir.y < - 1e-6 ) reach = min( reach, - exit.y / dir.y );
	float away = dot( cut.xyz, dir );
	if ( away < - 1e-6 ) reach = min( reach, - ( dot( cut.xyz, exit ) + cut.w ) / away );
	if ( reach <= 0.0 ) discard;

	float stride = reach / float( STEPS );
	vec3 light = vec3( 0.0 );
	float alpha = 0.0;
	// front to back, so nearer gas hides what is behind it
	for ( int i = 0; i < STEPS; i ++ ) {
		vec3 p = exit + dir * ( reach - ( float( i ) + 0.5 ) * stride );
		// one noise lookup per step, its domain bent by a slow wave so the gas curls instead of sliding
		vec3 bend = 1.4 * sin( p.yzx * 0.055 + vec3( time * 0.7, - time * 0.5, time * 0.3 ) );
		float cloud = noise( p * 0.05 + bend + vec3( 0.0, - time * 0.35, 0.0 ) );
		float front = length( p - flameCentre ) - flameRadius * ( 0.78 + 0.3 * cloud );
		float inside = 1.0 - smoothstep( - 4.0, 4.0, front );
		float shell = exp( - front * front / 90.0 ) * step( 0.5, flameRadius );
		vec3 colour = mix( charge, burnt, inside );
		float thick = density * ( 0.35 + 0.95 * cloud );
		// the flame: an orange shell on the front, white-hot just behind it
		vec3 glow = heat * ( shell * vec3( 1.0, 0.36, 0.06 ) * 2.4 + inside * shell * vec3( 1.0, 0.9, 0.7 ) * 1.6 + inside * vec3( 1.0, 0.42, 0.08 ) * 0.5 );
		thick += heat * ( shell * 0.09 + inside * 0.02 );
		float opacity = 1.0 - exp( - thick * stride );
		light += ( 1.0 - alpha ) * opacity * ( colour + glow );
		alpha += ( 1.0 - alpha ) * opacity;
	}

	gl_FragColor = vec4( alpha > 0.0 ? light / alpha : vec3( 0.0 ), 1.0 );
	#include <colorspace_fragment>
	gl_FragColor.rgb = min( gl_FragColor.rgb, vec3( 1.0 ) ) * alpha;
	gl_FragColor.a = alpha;
}`;

const _inverse = /*@__PURE__*/ new Matrix4();
const _plane = /*@__PURE__*/ new Plane();

/**
 * A column of gas in a cylinder standing on the mesh's origin along +Y. Set `height` to
 * stretch it, and drive `charge`, `burnt`, `density`, `flameRadius` and `heat` to take it
 * through intake, compression, combustion and exhaust.
 *
 * @augments Mesh
 */
export class GasVolume extends Mesh {

	/**
	 * @param {Object} [o]
	 * @param {number} [o.radius=43]
	 * @param {Plane} [o.cut] - A world-space plane (such as a Section's) that slices the gas open.
	 */
	constructor( { radius = 43, cut = null } = {} ) {

		const material = new ShaderMaterial( {
			uniforms: {
				viewToLocal: { value: new Matrix4() },
				radius: { value: radius },
				height: { value: 1 },
				cut: { value: new Vector4( 0, 0, 0, 1 ) },
				charge: { value: new Color( 0x4a90d6 ) },
				burnt: { value: new Color( 0x555555 ) },
				density: { value: 0.01 },
				flameCentre: { value: new Vector3() },
				flameRadius: { value: 0 },
				heat: { value: 0 },
				time: { value: 0 }
			},
			vertexShader: gasVertex,
			fragmentShader: gasFragment,
			side: BackSide,
			transparent: true,
			premultipliedAlpha: true,
			depthWrite: false
		} );
		super( new CylinderGeometry( radius, radius, 1, 48 ).translate( 0, 0.5, 0 ), material );

		this.cut = cut;
		this.frustumCulled = false;
		this.renderOrder = 2;

	}

	/** Height of the column; the proxy is stretched to it. */
	get height() {

		return this.scale.y;

	}

	set height( h ) {

		this.scale.y = Math.max( h, 1e-3 );

	}

	/** Colour of the unburnt gas. */
	get charge() {

		return this.material.uniforms.charge.value;

	}

	/** Colour of the burnt gas behind the flame front. */
	get burnt() {

		return this.material.uniforms.burnt.value;

	}

	/** Where the flame starts, in the column's own coordinates. */
	get flameCentre() {

		return this.material.uniforms.flameCentre.value;

	}

	/**
	 * Sets the state of the gas for this frame.
	 *
	 * @param {number} density - Opacity gained per unit of depth; around 0.004 is thin air, 0.03 is thick.
	 * @param {number} [flameRadius=-100] - Radius the flame front has reached; negative means no flame yet, and a
	 *     radius larger than the column means everything has burnt.
	 * @param {number} [heat=0] - Brightness of the flame's glow, 0 to 1.
	 * @param {number} [time=0] - Seconds, to keep the turbulence moving.
	 */
	set( density, flameRadius = - 100, heat = 0, time = 0 ) {

		const u = this.material.uniforms;
		u.density.value = density;
		u.flameRadius.value = flameRadius;
		u.heat.value = heat;
		u.time.value = time;

	}

	/**
	 * @param {WebGLRenderer} renderer
	 * @param {Scene} scene
	 * @param {Camera} camera
	 */
	onBeforeRender( renderer, scene, camera ) {

		const u = this.material.uniforms;
		u.height.value = this.scale.y;
		u.viewToLocal.value.multiplyMatrices( camera.matrixWorldInverse, this.matrixWorld ).invert();
		if ( this.cut && this.cut.constant < 1e8 ) {

			// the plane in the column's unit-tall frame, then stretched to its real height
			_plane.copy( this.cut ).applyMatrix4( _inverse.copy( this.matrixWorld ).invert() );
			u.cut.value.set( _plane.normal.x, _plane.normal.y / u.height.value, _plane.normal.z, _plane.constant );

		} else u.cut.value.set( 0, 0, 0, 1 );

	}

}

const sprayVertex = /* glsl */`
uniform float progress; // 0 = nothing injected yet, 1.5 = the last droplets have faded
uniform float size;
uniform float reach;
uniform float spread;
attribute float seed;
varying float vFade;
void main() {
	// droplets leave one after another and fan out into a cone along -Y
	float age = clamp( 2.0 * ( seed - 1.0 + progress ), 0.0, 1.0 );
	float h = fract( sin( seed * 91.7 ) * 43758.5 );
	float around = h * 30.0;
	float r = age * spread * ( 0.2 + h );
	vec3 p = vec3( r * cos( around ), - age * reach * ( 0.75 + 0.25 * h ), r * sin( around ) );
	vFade = age > 0.0 ? 1.0 - age : 0.0;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
	gl_PointSize = size * ( 0.5 + 1.6 * age );
}`;

const sprayFragment = /* glsl */`
uniform vec3 color;
varying float vFade;
void main() {
	vec2 d = gl_PointCoord - 0.5;
	float disc = 1.0 - smoothstep( 0.05, 0.25, dot( d, d ) );
	float alpha = disc * vFade * 0.85;
	if ( alpha <= 0.0 ) discard;
	gl_FragColor = vec4( color, 1.0 );
	#include <colorspace_fragment>
	gl_FragColor.rgb *= alpha;
	gl_FragColor.a = alpha;
}`;

/**
 * A cone of fuel droplets leaving the origin along -Y. Drive `progress` from 0 to 1.5 over
 * one injection; at 0 nothing shows.
 *
 * @augments Points
 */
export class Spray extends Points {

	/**
	 * @param {Object} [o]
	 * @param {number} [o.count=500]
	 * @param {number} [o.reach=42] - How far the droplets travel.
	 * @param {number} [o.spread=9] - Radius of the cone at full reach.
	 * @param {Color|number|string} [o.color=0xeca330]
	 * @param {number} [o.size=5] - Droplet size, CSS px.
	 */
	constructor( { count = 500, reach = 42, spread = 9, color = 0xeca330, size = 5 } = {} ) {

		const seeds = new Float32Array( count ), positions = new Float32Array( count * 3 );
		for ( let i = 0; i < count; i ++ ) seeds[ i ] = i / ( count - 1 );
		const g = new BufferGeometry();
		g.setAttribute( 'position', new Float32BufferAttribute( positions, 3 ) );
		g.setAttribute( 'seed', new Float32BufferAttribute( seeds, 1 ) );
		super( g, new ShaderMaterial( {
			uniforms: {
				progress: { value: 0 },
				size: { value: size * getStage().pixelRatio },
				reach: { value: reach },
				spread: { value: spread },
				color: { value: new Color( color ) }
			},
			vertexShader: sprayVertex,
			fragmentShader: sprayFragment,
			transparent: true,
			premultipliedAlpha: true,
			depthWrite: false
		} ) );
		this.frustumCulled = false;
		this.renderOrder = 3;

	}

	get progress() {

		return this.material.uniforms.progress.value;

	}

	set progress( v ) {

		this.material.uniforms.progress.value = v;
		this.visible = v > 0 && v < 1.5;

	}

}
