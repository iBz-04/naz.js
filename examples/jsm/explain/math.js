/**
 * Scalar helpers, easing and fixed-step integration used by explanation figures.
 *
 * @module explain/math
 */

/**
 * @param {number} x
 * @param {number} a
 * @param {number} b
 * @return {number}
 */
export const clamp = ( x, a, b ) => x < a ? a : ( x > b ? b : x );

/**
 * @param {number} x
 * @return {number}
 */
export const saturate = ( x ) => clamp( x, 0, 1 );

/**
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @return {number}
 */
export const lerp = ( a, b, t ) => a + ( b - a ) * t;

/**
 * @param {number} a
 * @param {number} b
 * @param {number} x
 * @return {number}
 */
export const invLerp = ( a, b, x ) => ( x - a ) / ( b - a );

/**
 * @param {number} x
 * @param {number} a0
 * @param {number} a1
 * @param {number} b0
 * @param {number} b1
 * @return {number}
 */
export const remap = ( x, a0, a1, b0, b1 ) => lerp( b0, b1, invLerp( a0, a1, x ) );

/**
 * Linear ramp from 0 at `e0` to 1 at `e1`, clamped.
 *
 * @param {number} e0
 * @param {number} e1
 * @param {number} x
 * @return {number}
 */
export const sharpstep = ( e0, e1, x ) => saturate( ( x - e0 ) / ( e1 - e0 ) );

/**
 * Hermite step, C1 continuous.
 *
 * @param {number} e0
 * @param {number} e1
 * @param {number} x
 * @return {number}
 */
export const smoothstep = ( e0, e1, x ) => {

	const t = sharpstep( e0, e1, x );
	return t * t * ( 3 - 2 * t );

};

/**
 * Quintic step, C2 continuous.
 *
 * @param {number} e0
 * @param {number} e1
 * @param {number} x
 * @return {number}
 */
export const smootherstep = ( e0, e1, x ) => {

	const t = sharpstep( e0, e1, x );
	return t * t * t * ( t * ( t * 6 - 15 ) + 10 );

};

/**
 * Interpolates in log space, for zooms and scales that span orders of magnitude.
 *
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @return {number}
 */
export const logLerp = ( a, b, t ) => Math.exp( lerp( Math.log( a ), Math.log( b ), t ) );

/**
 * Opacity window: 0 outside [a, b], 1 inside, with smooth ramps of width `w` at both ends.
 * Use it to fade labels in and out as a parameter sweeps, so nothing ever pops.
 *
 * @param {number} x
 * @param {number} a
 * @param {number} b
 * @param {number} w
 * @return {number}
 */
export const fadeWindow = ( x, a, b, w ) => smoothstep( a, a + w, x ) - smoothstep( b - w, b, x );

/**
 * Deterministic hash in [0, 1).
 *
 * @param {number} x
 * @return {number}
 */
export const hash = ( x ) => {

	const s = Math.sin( x * 12.9898 ) * 43758.5453;
	return s - Math.floor( s );

};

/**
 * A repeatable random number generator, so that an arrangement is the same on every visit.
 *
 * @param {number} seed
 * @return {function():number} Returns numbers from 0 up to 1.
 */
export function seededRandom( seed ) {

	let a = seed >>> 0;
	return () => {

		a = ( a + 0x6D2B79F5 ) >>> 0;
		let t = Math.imul( a ^ ( a >>> 15 ), a | 1 );
		t ^= t + Math.imul( t ^ ( t >>> 7 ), t | 61 );
		return ( ( t ^ ( t >>> 14 ) ) >>> 0 ) / 4294967296;

	};

}

/**
 * Exponential decay factor for elapsed time `dt` (ms) and time constant `tau` (ms).
 * Frame-rate independent replacement for "multiply velocity by k every frame".
 *
 * @param {number} dt
 * @param {number} tau
 * @return {number}
 */
export const decay = ( dt, tau ) => Math.exp( - dt / tau );

/**
 * Runs a simulation in fixed steps regardless of display refresh rate.
 * Leftover time is carried to the next frame, and work per frame is capped
 * so a stalled tab cannot trigger a spiral of catch-up steps.
 */
export class FixedStepper {

	/**
	 * @param {number} step - Simulation step in seconds.
	 * @param {number} [maxSteps=8] - Most steps run per call.
	 */
	constructor( step, maxSteps = 8 ) {

		this.step = step;
		this.maxSteps = maxSteps;
		this.accumulator = 0;

	}

	/**
	 * @param {number} dt - Elapsed seconds.
	 * @param {function(number):void} stepFn - Called once per fixed step with the step size.
	 * @return {number} Interpolation factor in [0, 1) between the last two states.
	 */
	advance( dt, stepFn ) {

		this.accumulator += dt;
		let n = 0;

		while ( this.accumulator >= this.step && n < this.maxSteps ) {

			stepFn( this.step );
			this.accumulator -= this.step;
			n ++;

		}

		if ( n === this.maxSteps ) this.accumulator = Math.min( this.accumulator, this.step );

		return this.accumulator / this.step;

	}

	reset() {

		this.accumulator = 0;

	}

}

/**
 * One classic Runge-Kutta 4 step for y' = f(t, y), where y is a Float64Array.
 *
 * @param {function(number, Float64Array, Float64Array):void} f - Writes dy/dt into its third argument.
 * @param {number} t
 * @param {Float64Array} y - Updated in place.
 * @param {number} h
 */
export function rk4( f, t, y, h ) {

	const n = y.length;
	const k1 = new Float64Array( n ), k2 = new Float64Array( n ), k3 = new Float64Array( n ), k4 = new Float64Array( n );
	const tmp = new Float64Array( n );

	f( t, y, k1 );
	for ( let i = 0; i < n; i ++ ) tmp[ i ] = y[ i ] + 0.5 * h * k1[ i ];
	f( t + 0.5 * h, tmp, k2 );
	for ( let i = 0; i < n; i ++ ) tmp[ i ] = y[ i ] + 0.5 * h * k2[ i ];
	f( t + 0.5 * h, tmp, k3 );
	for ( let i = 0; i < n; i ++ ) tmp[ i ] = y[ i ] + h * k3[ i ];
	f( t + h, tmp, k4 );
	for ( let i = 0; i < n; i ++ ) y[ i ] += h / 6 * ( k1[ i ] + 2 * k2[ i ] + 2 * k3[ i ] + k4[ i ] );

}

/**
 * One semi-implicit (symplectic) Euler step: velocity first, then position.
 * Energy-stable for orbits and springs at modest step sizes.
 *
 * @param {Float64Array} x - Positions, updated in place.
 * @param {Float64Array} v - Velocities, updated in place.
 * @param {function(Float64Array, Float64Array):void} accel - Writes accelerations for positions `x`.
 * @param {number} h
 * @param {Float64Array} [a] - Scratch buffer of the same length.
 */
export function symplecticEuler( x, v, accel, h, a = new Float64Array( x.length ) ) {

	accel( x, a );
	for ( let i = 0; i < x.length; i ++ ) {

		v[ i ] += a[ i ] * h;
		x[ i ] += v[ i ] * h;

	}

}
