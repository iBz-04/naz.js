import { ShaderMaterial, Vector2, Vector4, DoubleSide } from 'naz.js';
import { ComputePass, PingPong, createTarget, floatTargetType, readTarget } from './GPUCompute.js';
import { glslColormap, glslPressureMap, ROCKET } from './colormaps.js';
import { FixedStepper } from '../math.js';

/**
 * Incompressible 2D Navier–Stokes on the GPU, for flow figures.
 *
 * Discretisation: staggered (MAC) grid in one RGBA float texture per state. Texel
 * (i, j) holds u on the cell's left face, v on its bottom face, pressure at its centre
 * and a passive dye at its centre. Momentum is explicit: third-order upwind-biased
 * convection plus central diffusion. The pressure Poisson equation is solved by
 * red–black SOR, warm-started from the previous step, followed by an exact
 * projection on the staggered faces, so the discrete divergence goes to zero as
 * the iterations converge. Dye is advected semi-Lagrangian.
 *
 * Boundaries: x is a channel (inflow left, outflow right), periodic or closed;
 * y is free-slip walls, no-slip walls or periodic. Obstacles come from a GLSL
 * function and may move.
 *
 * GLSL hooks (all optional), with `uTime` and your own uniforms in scope:
 *   vec4 init( vec2 p )                 -> ( u, v, p, dye ) at point p
 *   float solid( vec2 p )               -> > 0.5 inside obstacles
 *   vec2 obstacleVelocity( vec2 p, float t )
 *   vec2 inflow( float y, float t )     -> ( u, dye ) entering on the left (channel only)
 *   vec2 force( vec2 p, float t )       -> body force per unit mass
 *
 * Positions are in simulation units: the domain is [0, nx * h] x [0, ny * h].
 */
export class FluidGrid {

	/**
	 * @param {Object} options
	 * @param {WebGLRenderer} options.renderer
	 * @param {number} [options.nx=256]
	 * @param {number} [options.ny=128]
	 * @param {number} [options.h] - Cell size; defaults to 1 / ny (domain height 1).
	 * @param {string} [options.boundaryX='channel'] - 'channel' | 'periodic' | 'closed'.
	 * @param {string} [options.boundaryY='slip'] - 'slip' | 'wall' | 'periodic'.
	 * @param {number} [options.viscosity=1e-3] - Kinematic viscosity.
	 * @param {number} [options.dt] - Fixed step; defaults to a CFL-safe value for `maxSpeed`.
	 * @param {number} [options.maxSpeed=3] - Velocities are clamped to this; sets the default step.
	 * @param {number} [options.maxStepsPerFrame=30]
	 * @param {number} [options.pressureIterations=12] - Red–black SOR sweeps per step.
	 * @param {number} [options.omega] - SOR relaxation; defaults to the optimum for the grid.
	 * @param {number} [options.dyeDecay=0] - Fraction of dye lost per unit time.
	 * @param {boolean} [options.dynamicObstacles=false] - Re-evaluate `solid` every step.
	 * @param {Object} [options.glsl] - Hooks (see above) plus `uniforms`: GLSL declarations.
	 * @param {Object} [options.uniforms] - Values for the declared uniforms, `{ name: { value } }`.
	 */
	constructor( options ) {

		const {
			renderer, nx = 256, ny = 128, h = 1 / ny,
			boundaryX = 'channel', boundaryY = 'slip',
			viscosity = 1e-3, maxSpeed = 3, maxStepsPerFrame = 30,
			pressureIterations = 12, dyeDecay = 0, dynamicObstacles = false,
			glsl = {}, uniforms = {}
		} = options;

		this.renderer = renderer;
		this.nx = nx;
		this.ny = ny;
		this.h = h;
		this.width = nx * h;
		this.height = ny * h;
		this.viscosity = viscosity;
		this.maxSpeed = maxSpeed;
		this.pressureIterations = pressureIterations;
		this.omega = options.omega ?? 1.8; // a few warm-started sweeps per step: below the asymptotic optimum, which overshoots early
		this.dyeDecay = dyeDecay;
		this.dynamicObstacles = dynamicObstacles;
		this.time = 0;
		this.dt = options.dt ?? Math.min( 0.3 * h / maxSpeed, // explicit upwind convection: keep the CFL number at 0.3 for the fastest allowed speed
			viscosity > 0 ? 0.2 * h * h / viscosity : Infinity );
		this.stepper = new FixedStepper( this.dt, maxStepsPerFrame );

		this.type = floatTargetType( renderer );
		this.supported = this.type !== null;
		this._materials = new Set();
		if ( ! this.supported ) return;

		this.state = new PingPong( nx, ny, { type: this.type } );
		this.mask = createTarget( nx, ny, { type: this.type } );

		this.uniforms = Object.assign( {
			uState: { value: null },
			uMask: { value: this.mask.texture },
			uDt: { value: this.dt },
			uNu: { value: viscosity },
			uTime: { value: 0 },
			uMaxSpeed: { value: maxSpeed },
			uDyeDecay: { value: dyeDecay },
			uParity: { value: 0 },
			uOmega: { value: this.omega },
			uSplat: { value: new Vector4( 0, 0, 0, 0 ) }, // x, y, radius, dye
			uSplatVelocity: { value: new Vector2() },
			uSplatOn: { value: 0 }
		}, uniforms );

		const defines = {
			NX: nx,
			NY: ny,
			H: h.toPrecision( 9 ),
			BC_X: { channel: 0, periodic: 1, closed: 2 }[ boundaryX ],
			BC_Y: { slip: 0, wall: 1, periodic: 2 }[ boundaryY ]
		};
		if ( defines.BC_X === undefined || defines.BC_Y === undefined ) throw new Error( 'FluidGrid: unknown boundary mode' );

		const prelude = fluidPrelude( glsl );
		this._init = new ComputePass( prelude + INIT, this.uniforms, defines );
		this._maskPass = new ComputePass( prelude + MASK, this.uniforms, defines );
		this._momentum = new ComputePass( prelude + MOMENTUM, this.uniforms, defines );
		this._pressure = new ComputePass( prelude + PRESSURE, this.uniforms, defines );
		this._project = new ComputePass( prelude + PROJECT, this.uniforms, defines );
		this._defines = defines;

		this.reset();

	}

	/** Texture holding the current state: ( u, v, p, dye ) per cell. */
	get texture() {

		return this.state.texture;

	}

	/** Re-runs `init` and rebuilds the obstacle mask. */
	reset() {

		if ( ! this.supported ) return;
		this.time = 0;
		this.stepper.reset();
		this.uniforms.uTime.value = 0;
		this._maskPass.run( this.renderer, this.mask );
		this._init.run( this.renderer, this.state.read );
		this._init.run( this.renderer, this.state.write );
		this._sync();

	}

	/** Re-evaluates the `solid` hook (call after changing obstacle uniforms). */
	updateObstacles() {

		if ( this.supported ) this._maskPass.run( this.renderer, this.mask );

	}

	/**
	 * Pushes fluid near (x, y) toward velocity (vx, vy) and adds dye, until `clearSplat`.
	 * Use for pointer stirring.
	 *
	 * @param {number} x
	 * @param {number} y
	 * @param {number} vx
	 * @param {number} vy
	 * @param {number} [radius=0.05]
	 * @param {number} [dye=0]
	 */
	splat( x, y, vx, vy, radius = 0.05, dye = 0 ) {

		this.uniforms.uSplat.value.set( x, y, radius, dye );
		this.uniforms.uSplatVelocity.value.set( vx, vy );
		this.uniforms.uSplatOn.value = 1;

	}

	clearSplat() {

		this.uniforms.uSplatOn.value = 0;

	}

	/**
	 * Advances by `dt` seconds of display time in fixed steps (capped per frame).
	 *
	 * @param {number} dt
	 * @param {number} [timeScale=1] - Simulated seconds per displayed second.
	 * @param {function(number):void} [onStep] - Called after every step with its size (advance markers here).
	 * @return {number} Steps taken.
	 */
	advance( dt, timeScale = 1, onStep = null ) {

		let n = 0;
		this.stepper.advance( dt * timeScale, ( h ) => {

			this.step( h );
			if ( onStep ) onStep( h );
			n ++;

		} );
		return n;

	}

	/**
	 * One time step of size `h` (keep h at or below `this.dt` for stability).
	 *
	 * @param {number} [h=this.dt]
	 */
	step( h = this.dt ) {

		if ( ! this.supported ) return;
		const r = this.renderer, u = this.uniforms, s = this.state;

		u.uDt.value = h;
		u.uNu.value = this.viscosity;
		u.uMaxSpeed.value = this.maxSpeed;
		u.uDyeDecay.value = this.dyeDecay;
		u.uOmega.value = this.omega;
		u.uTime.value = this.time;

		if ( this.dynamicObstacles ) this._maskPass.run( r, this.mask );

		u.uState.value = s.read.texture;
		this._momentum.run( r, s.write );
		s.swap();

		for ( let k = 0; k < this.pressureIterations; k ++ ) {

			for ( let parity = 0; parity < 2; parity ++ ) {

				u.uParity.value = parity;
				u.uState.value = s.read.texture;
				this._pressure.run( r, s.write );
				s.swap();

			}

		}

		u.uState.value = s.read.texture;
		this._project.run( r, s.write );
		s.swap();

		this.time += h;
		this._sync();

	}

	/**
	 * A material that draws the field on a plane spanning the domain. Put it on a
	 * `PlaneGeometry( fluid.width, fluid.height )` translated by half the domain.
	 *
	 * @param {Object} [opts]
	 * @param {string} [opts.mode='speed'] - 'speed' | 'vorticity' | 'pressure' | 'dye'.
	 * @param {number} [opts.range=1] - Value mapped to the end of the colour map.
	 * @param {Array<string>} [opts.colormap=ROCKET] - Stops for 'speed' and 'dye'.
	 * @param {number} [opts.isolines=0.1] - Pressure/vorticity isoline spacing (in units of `range`).
	 * @param {number} [opts.isolineStrength=0.6]
	 * @param {number} [opts.solidOpacity=0] - Obstacles are transparent by default: draw them in 2D on top.
	 * @param {Color|number|string} [opts.solidColor=0xffffff]
	 * @return {ShaderMaterial & {setMode: function(string):void}}
	 */
	displayMaterial( { mode = 'speed', range = 1, colormap = ROCKET, isolines = 0.1, isolineStrength = 0.6, solidOpacity = 0, solidColor = 0xffffff } = {} ) {

		const modes = { speed: 0, vorticity: 1, pressure: 2, dye: 3 };
		const material = new ShaderMaterial( {
			uniforms: {
				uState: { value: this.supported ? this.texture : null },
				uMask: { value: this.supported ? this.mask.texture : null },
				uMode: { value: modes[ mode ] },
				uRange: { value: range },
				uIsolines: { value: new Vector2( isolines, isolineStrength ) },
				uPixelScale: { value: 1 },
				uSolid: { value: new Vector4( 1, 1, 1, solidOpacity ) }
			},
			vertexShader: DISPLAY_VERTEX,
			fragmentShader: displayFragment( this._defines || { NX: this.nx, NY: this.ny, H: this.h.toPrecision( 9 ) }, colormap ),
			transparent: true,
			premultipliedAlpha: true,
			depthWrite: false,
			side: DoubleSide
		} );
		material.uniforms.uSolid.value.set( ...hexToLinear( solidColor ), solidOpacity );
		material.setMode = ( m ) => {

			material.uniforms.uMode.value = modes[ m ];

		};

		this._materials.add( material );
		return material;

	}

	/**
	 * Reads the state of cell (i, j) back to the CPU: { u, v, p, dye }. Slow; for tests.
	 *
	 * @param {number} i
	 * @param {number} j
	 */
	readCell( i, j ) {

		const d = readTarget( this.renderer, this.state.read, i, j, 1, 1 );
		return { u: d[ 0 ], v: d[ 1 ], p: d[ 2 ], dye: d[ 3 ] };

	}

	/** Reads the whole state back to the CPU (RGBA per cell, bottom row first). Slow; for tests. */
	readAll() {

		return readTarget( this.renderer, this.state.read );

	}

	dispose() {

		if ( ! this.supported ) return;
		this.state.dispose();
		this.mask.dispose();
		for ( const p of [ this._init, this._maskPass, this._momentum, this._pressure, this._project ] ) p.dispose();
		for ( const m of this._materials ) m.dispose();

	}

	_sync() {

		for ( const m of this._materials ) m.uniforms.uState.value = this.texture;

	}

}

function hexToLinear( hex ) {

	const s = [ ( hex >> 16 ) & 255, ( hex >> 8 ) & 255, hex & 255 ].map( ( c ) => c / 255 );
	return s.map( ( c ) => c <= 0.04045 ? c / 12.92 : Math.pow( ( c + 0.055 ) / 1.055, 2.4 ) );

}

// --- GLSL

function fluidPrelude( glsl ) {

	return /* glsl */`
uniform sampler2D uState;
uniform sampler2D uMask;
uniform float uDt, uNu, uTime, uMaxSpeed, uDyeDecay, uOmega;
uniform int uParity;
uniform vec4 uSplat;
uniform vec2 uSplatVelocity;
uniform float uSplatOn;
${ glsl.uniforms || '' }

${ glsl.init || 'vec4 init( vec2 p ) { return vec4( 0.0 ); }' }
${ glsl.solid || 'float solid( vec2 p ) { return 0.0; }' }
${ glsl.obstacleVelocity || 'vec2 obstacleVelocity( vec2 p, float t ) { return vec2( 0.0 ); }' }
${ glsl.inflow || 'vec2 inflow( float y, float t ) { return vec2( 1.0, 0.0 ); }' }
${ glsl.force || 'vec2 force( vec2 p, float t ) { return vec2( 0.0 ); }' }
${ FLUID_COMMON }
`;

}

const FLUID_COMMON = /* glsl */`
int wrapi( int i, int n ) { return ( i + 4 * n ) % n; }

vec4 raw( int i, int j ) { return texelFetch( uState, ivec2( i, j ), 0 ); }

// Obstacle mask for a cell in index space; cells outside the domain are fluid (boundaries are handled separately).
vec4 maskAt( int i, int j ) {
#if BC_X == 1
	i = wrapi( i, NX );
#endif
#if BC_Y == 2
	j = wrapi( j, NY );
#endif
	if ( i < 0 || i >= NX || j < 0 || j >= NY ) return vec4( 0.0 );
	return texelFetch( uMask, ivec2( i, j ), 0 );
}

bool solidAt( int i, int j ) { return maskAt( i, j ).r > 0.5; }

// Velocity imposed on a face between two cells when either is solid.
vec2 faceObstacleVelocity( vec4 a, vec4 b ) {
	float wa = step( 0.5, a.r ), wb = step( 0.5, b.r );
	return ( a.gb * wa + b.gb * wb ) / max( wa + wb, 1.0 );
}

// u on face i (x = i h) of row j, with boundary conditions applied.
float U( int i, int j ) {
	float sgn = 1.0;
#if BC_Y == 2
	j = wrapi( j, NY );
#else
	if ( j < 0 ) { j = - 1 - j; sgn = BC_Y == 1 ? - 1.0 : 1.0; }
	else if ( j >= NY ) { j = 2 * NY - 1 - j; sgn = BC_Y == 1 ? - 1.0 : 1.0; }
#endif
#if BC_X == 1
	i = wrapi( i, NX );
#elif BC_X == 0
	if ( i <= 0 ) return sgn * inflow( ( float( j ) + 0.5 ) * H, uTime ).x;
	if ( i >= NX ) i = NX - 1;
#else
	if ( i <= 0 || i >= NX ) return 0.0;
#endif
	vec4 ma = maskAt( i - 1, j ), mb = maskAt( i, j );
	if ( ma.r > 0.5 || mb.r > 0.5 ) return sgn * faceObstacleVelocity( ma, mb ).x;
	return sgn * raw( i, j ).r;
}

// v on face j (y = j h) of column i, with boundary conditions applied.
float V( int i, int j ) {
	float sgn = 1.0;
#if BC_X == 1
	i = wrapi( i, NX );
#elif BC_X == 0
	if ( i < 0 ) return 0.0;
	if ( i >= NX ) i = NX - 1;
#else
	if ( i < 0 ) { i = - 1 - i; sgn = - 1.0; }
	else if ( i >= NX ) { i = 2 * NX - 1 - i; sgn = - 1.0; }
#endif
#if BC_Y == 2
	j = wrapi( j, NY );
#else
	if ( j == 0 || j == NY ) return 0.0;
	if ( j < 0 ) { j = - j; sgn = - sgn; }
	else if ( j > NY ) { j = 2 * NY - j; sgn = - sgn; }
#endif
	vec4 ma = maskAt( i, j - 1 ), mb = maskAt( i, j );
	if ( ma.r > 0.5 || mb.r > 0.5 ) return sgn * faceObstacleVelocity( ma, mb ).y;
	return sgn * raw( i, j ).g;
}

bool uFixed( int i, int j ) {
#if BC_X != 1
	if ( i == 0 ) return true;
#endif
	return solidAt( i - 1, j ) || solidAt( i, j );
}

bool vFixed( int i, int j ) {
#if BC_Y != 2
	if ( j == 0 ) return true;
#endif
	return solidAt( i, j - 1 ) || solidAt( i, j );
}

float P( int i, int j ) {
	i = clamp( i, 0, NX - 1 );
	j = clamp( j, 0, NY - 1 );
	return raw( i, j ).b;
}

float Pw( int i, int j ) {
#if BC_X == 1
	i = wrapi( i, NX );
#endif
#if BC_Y == 2
	j = wrapi( j, NY );
#endif
	return P( i, j );
}

// Third-order upwind-biased first derivative along one axis, for advecting speed a.
float d3( float a, float m2, float m1, float c, float p1, float p2 ) {
	return a > 0.0
		? ( 2.0 * p1 + 3.0 * c - 6.0 * m1 + m2 ) / ( 6.0 * H )
		: ( - p2 + 6.0 * p1 - 3.0 * c - 2.0 * m1 ) / ( 6.0 * H );
}

vec2 splatForce( vec2 p, vec2 vel ) {
	if ( uSplatOn < 0.5 ) return vec2( 0.0 );
	vec2 d = p - uSplat.xy;
	float w = exp( - dot( d, d ) / ( uSplat.z * uSplat.z ) );
	return ( uSplatVelocity - vel ) * w * 20.0; // relaxes toward the pointer velocity in ~1/20 s
}
`;

const INIT = /* glsl */`
void main() {
	ivec2 c = ivec2( gl_FragCoord.xy );
	float x = float( c.x ) * H, y = float( c.y ) * H;
	float u = init( vec2( x, y + 0.5 * H ) ).x;
	float v = init( vec2( x + 0.5 * H, y ) ).y;
	vec4 centre = init( vec2( x + 0.5 * H, y + 0.5 * H ) );
	fragColor = vec4( u, v, centre.z, centre.w );
}
`;

const MASK = /* glsl */`
void main() {
	vec2 p = ( gl_FragCoord.xy ) * H; // gl_FragCoord is at the texel centre
	float s = solid( p ) > 0.5 ? 1.0 : 0.0;
	fragColor = vec4( s, s * obstacleVelocity( p, uTime ), 0.0 );
}
`;

const MOMENTUM = /* glsl */`
void main() {
	ivec2 c = ivec2( gl_FragCoord.xy );
	int i = c.x, j = c.y;
	vec4 s = raw( i, j );
	float x = float( i ) * H, y = float( j ) * H;

	// u on the left face
	float u;
	if ( uFixed( i, j ) ) u = U( i, j );
	else {
		float uc = U( i, j );
		float ue = U( i + 1, j ), uw = U( i - 1, j ), uee = U( i + 2, j ), uww = U( i - 2, j );
		float un = U( i, j + 1 ), us = U( i, j - 1 ), unn = U( i, j + 2 ), uss = U( i, j - 2 );
		float va = 0.25 * ( V( i - 1, j ) + V( i, j ) + V( i - 1, j + 1 ) + V( i, j + 1 ) );
		float conv = uc * d3( uc, uww, uw, uc, ue, uee ) + va * d3( va, uss, us, uc, un, unn );
		float lap = ( ue + uw + un + us - 4.0 * uc ) / ( H * H );
		vec2 p = vec2( x, y + 0.5 * H );
		float f = force( p, uTime ).x + splatForce( p, vec2( uc, va ) ).x;
		u = clamp( uc + uDt * ( - conv + uNu * lap + f ), - uMaxSpeed, uMaxSpeed );
	}

	// v on the bottom face
	float v;
	if ( vFixed( i, j ) ) v = V( i, j );
	else {
		float vc = V( i, j );
		float ve = V( i + 1, j ), vw = V( i - 1, j ), vee = V( i + 2, j ), vww = V( i - 2, j );
		float vn = V( i, j + 1 ), vs = V( i, j - 1 ), vnn = V( i, j + 2 ), vss = V( i, j - 2 );
		float ua = 0.25 * ( U( i, j - 1 ) + U( i + 1, j - 1 ) + U( i, j ) + U( i + 1, j ) );
		float conv = ua * d3( ua, vww, vw, vc, ve, vee ) + vc * d3( vc, vss, vs, vc, vn, vnn );
		float lap = ( ve + vw + vn + vs - 4.0 * vc ) / ( H * H );
		vec2 p = vec2( x + 0.5 * H, y );
		float f = force( p, uTime ).y + splatForce( p, vec2( ua, vc ) ).y;
		v = clamp( vc + uDt * ( - conv + uNu * lap + f ), - uMaxSpeed, uMaxSpeed );
	}

	// dye: semi-Lagrangian from the cell centre
	vec2 vel = vec2( 0.5 * ( U( i, j ) + U( i + 1, j ) ), 0.5 * ( V( i, j ) + V( i, j + 1 ) ) );
	vec2 back = vec2( c ) + 0.5 - uDt * vel / H;
	float dye;
#if BC_X == 0
	if ( back.x < 0.5 ) dye = mix( inflow( back.y * H, uTime ).y, bilerp( uState, vec2( 0.5, back.y ) ).a, clamp( back.x + 0.5, 0.0, 1.0 ) );
	else
#endif
	dye = bilerp( uState, back ).a;
	dye *= max( 0.0, 1.0 - uDyeDecay * uDt );
	if ( uSplatOn > 0.5 ) {
		vec2 d = ( vec2( c ) + 0.5 ) * H - uSplat.xy;
		dye = max( dye, uSplat.w * exp( - dot( d, d ) / ( uSplat.z * uSplat.z ) ) );
	}
	if ( solidAt( i, j ) ) dye = 0.0;

	fragColor = vec4( u, v, s.b, dye );
}
`;

const PRESSURE = /* glsl */`
// Accumulates one neighbour of the Poisson stencil. Walls and obstacles are Neumann
// (no contribution); the channel outlet is Dirichlet p = 0 on the face.
void neighbour( int i, int j, inout float sumW, inout float sumP ) {
#if BC_X == 1
	i = wrapi( i, NX );
#else
	if ( i < 0 ) return;
	if ( i >= NX ) {
	#if BC_X == 0
		sumW += 2.0;
	#endif
		return;
	}
#endif
#if BC_Y == 2
	j = wrapi( j, NY );
#else
	if ( j < 0 || j >= NY ) return;
#endif
	if ( solidAt( i, j ) ) return;
	sumW += 1.0;
	sumP += raw( i, j ).b;
}

void main() {
	ivec2 c = ivec2( gl_FragCoord.xy );
	int i = c.x, j = c.y;
	vec4 s = raw( i, j );
	if ( ( ( i + j ) & 1 ) != uParity ) { fragColor = s; return; }
	if ( solidAt( i, j ) ) { fragColor = vec4( s.rg, 0.0, s.a ); return; }

	float sumW = 0.0, sumP = 0.0;
	neighbour( i - 1, j, sumW, sumP );
	neighbour( i + 1, j, sumW, sumP );
	neighbour( i, j - 1, sumW, sumP );
	neighbour( i, j + 1, sumW, sumP );

	float div = ( U( i + 1, j ) - U( i, j ) + V( i, j + 1 ) - V( i, j ) ) / H;
	float rhs = div * H * H / uDt;
	float p = sumW > 0.0 ? ( sumP - rhs ) / sumW : 0.0;
	fragColor = vec4( s.rg, mix( s.b, p, uOmega ), s.a );
}
`;

const PROJECT = /* glsl */`
void main() {
	ivec2 c = ivec2( gl_FragCoord.xy );
	int i = c.x, j = c.y;
	vec4 s = raw( i, j );
	float u = s.r, v = s.g;
	if ( ! uFixed( i, j ) ) u -= uDt * ( Pw( i, j ) - Pw( i - 1, j ) ) / H;
	if ( ! vFixed( i, j ) ) v -= uDt * ( Pw( i, j ) - Pw( i, j - 1 ) ) / H;
	fragColor = vec4( u, v, s.b, s.a );
}
`;

const DISPLAY_VERTEX = /* glsl */`
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

function displayFragment( defines, stops ) {

	return /* glsl */`
#define NX ${ defines.NX }
#define NY ${ defines.NY }
#define H ${ defines.H }
precision highp sampler2D;
uniform sampler2D uState;
uniform sampler2D uMask;
uniform int uMode;
uniform float uRange;
uniform vec2 uIsolines;
uniform float uPixelScale;
uniform vec4 uSolid;
varying vec2 vUv;

${ glslColormap( 'fieldColor', stops ) }
${ glslPressureMap() }

vec4 st( int i, int j ) { return texelFetch( uState, ivec2( clamp( i, 0, NX - 1 ), clamp( j, 0, NY - 1 ) ), 0 ); }
vec2 centreVelocity( int i, int j ) {
	vec4 a = st( i, j );
	return vec2( 0.5 * ( a.r + st( i + 1, j ).r ), 0.5 * ( a.g + st( i, j + 1 ).g ) );
}

float cellValue( int i, int j ) {
	if ( uMode == 0 ) return length( centreVelocity( i, j ) );
	if ( uMode == 1 ) {
		vec2 e = centreVelocity( i + 1, j ), w = centreVelocity( i - 1, j );
		vec2 n = centreVelocity( i, j + 1 ), s = centreVelocity( i, j - 1 );
		return ( ( e.y - w.y ) - ( n.x - s.x ) ) / ( 2.0 * H );
	}
	if ( uMode == 2 ) return st( i, j ).b;
	return st( i, j ).a;
}

void main() {
	vec2 q = vUv * vec2( NX, NY ) - 0.5;
	ivec2 b = ivec2( floor( q ) );
	vec2 f = fract( q );
	float v = mix( mix( cellValue( b.x, b.y ), cellValue( b.x + 1, b.y ), f.x ),
		mix( cellValue( b.x, b.y + 1 ), cellValue( b.x + 1, b.y + 1 ), f.x ), f.y ) / uRange;

	vec4 colour;
	if ( uMode == 1 || uMode == 2 ) colour = pressureColor( v, uIsolines.x, uIsolines.y, uPixelScale );
	else colour = vec4( fieldColor( v ), 1.0 );

	ivec2 cell = ivec2( vUv * vec2( NX, NY ) );
	if ( texelFetch( uMask, clamp( cell, ivec2( 0 ), ivec2( NX - 1, NY - 1 ) ), 0 ).r > 0.5 ) colour = uSolid;

	gl_FragColor = colour;
	#include <colorspace_fragment>
	gl_FragColor.rgb *= gl_FragColor.a; // premultiply after the transfer function
}
`;

}
