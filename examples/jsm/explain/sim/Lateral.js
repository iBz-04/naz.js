import { clamp } from '../math.js';

const G = 9.81;

/**
 * The linearised equations of a bicycle that leans and steers, for small angles about riding
 * straight and upright. The bicycle is four rigid bodies, namely the rear wheel, the frame with
 * whatever sits on it, the front assembly of fork, stem and bar, and the front wheel, which roll
 * on knife-edge wheels without slipping. With the lean and the steering angle as unknowns the
 * equations read `M q'' + v C1 q' + ( g K0 + v² K2 ) q = torques`, and this works out the four
 * matrices from the bodies' masses and shapes.
 *
 * Lengths are metres and the axes are x forwards and z down from the rear contact point, so
 * heights are negative z.
 *
 * @param {Object} p
 * @param {number} p.w - Wheelbase.
 * @param {number} p.c - Trail.
 * @param {number} p.lam - Tilt of the steering axis back from upright, radians.
 * @param {number} p.rR - Rear wheel: radius, then mass `mR` and moments of inertia `IRxx` about a diameter and `IRyy` about the axle.
 * @param {number} p.xB - Frame and rider: centre of mass `xB`, `zB`, mass `mB` and inertia `IBxx`, `IBzz`, `IBxz`.
 * @param {number} p.xH - Front assembly: centre of mass `xH`, `zH`, mass `mH` and inertia `IHxx`, `IHzz`, `IHxz`.
 * @param {number} p.rF - Front wheel: radius, then `mF`, `IFxx` and `IFyy`.
 * @return {{w: number, c: number, lam: number, mass: number, x: number, h: number, mA: number, xA: number, hA: number, uA: number, M: Array<number>, C1: Array<number>, K0: Array<number>, K2: Array<number>}}
 *     Each matrix as [ lean-lean, lean-steer, steer-lean, steer-steer ]; `mass`, `x` and `h` are the whole
 *     bicycle's mass and where its centre is; `mA`, `xA`, `hA` the same for everything that turns with the
 *     bar, and `uA` how far that centre lies ahead of the steering axis.
 */
export function bicycleMatrices( p ) {

	const { w, c, lam, rR, mR, IRxx, IRyy, xB, zB, mB, IBxx, IBzz, IBxz, xH, zH, mH, IHxx, IHzz, IHxz, rF, mF, IFxx, IFyy } = p;
	const mT = mR + mB + mH + mF, xT = ( xB * mB + xH * mH + w * mF ) / mT, zT = ( - rR * mR + zB * mB + zH * mH - rF * mF ) / mT;
	const ITxx = IRxx + IBxx + IHxx + IFxx + mR * rR * rR + mB * zB * zB + mH * zH * zH + mF * rF * rF;
	const ITxz = IBxz + IHxz - mB * xB * zB - mH * xH * zH + mF * w * rF;
	const ITzz = IRxx + IBzz + IHzz + IFxx + mB * xB * xB + mH * xH * xH + mF * w * w;

	// everything that turns with the bar, about its own centre and then about the steering axis
	const mA = mH + mF, xA = ( xH * mH + w * mF ) / mA, zA = ( zH * mH - rF * mF ) / mA;
	const IAxx = IHxx + IFxx + mH * ( zH - zA ) ** 2 + mF * ( rF + zA ) ** 2;
	const IAxz = IHxz - mH * ( xH - xA ) * ( zH - zA ) + mF * ( w - xA ) * ( rF + zA );
	const IAzz = IHzz + IFxx + mH * ( xH - xA ) ** 2 + mF * ( w - xA ) ** 2;
	const s = Math.sin( lam ), co = Math.cos( lam ), uA = ( xA - w - c ) * co - zA * s;
	const IAll = mA * uA * uA + IAxx * s * s + 2 * IAxz * s * co + IAzz * co * co;
	const IAlx = - mA * uA * zA + IAxx * s + IAxz * co, IAlz = mA * uA * xA + IAxz * s + IAzz * co;

	// the spin of the wheels per metre rolled, and the static moment that turns the steering when the frame leans
	const mu = c / w * co, SR = IRyy / rR, SF = IFyy / rF, ST = SR + SF, SA = mA * uA + mu * mT * xT;
	return {
		w, c, lam, mass: mT, x: xT, h: - zT, mA, xA, hA: - zA, uA,
		M: [ ITxx, IAlx + mu * ITxz, IAlx + mu * ITxz, IAll + 2 * mu * IAlz + mu * mu * ITzz ],
		K0: [ mT * zT, - SA, - SA, - SA * s ],
		K2: [ 0, ( ST - mT * zT ) / w * co, 0, ( SA + SF * s ) / w * co ],
		C1: [ 0, mu * ST + SF * co + ITxz / w * co - mu * mT * zT, - ( mu * ST + SF * co ), IAlz / w * co + mu * ( SA + ITzz / w * co ) ]
	};

}

/**
 * Whether a bicycle left to itself at a speed comes back upright after a small disturbance,
 * by the Routh-Hurwitz conditions on the quartic its two equations share.
 *
 * @param {Object} m - From `bicycleMatrices`.
 * @param {number} v - Speed, m/s.
 * @return {boolean}
 */
export function standsAlone( m, v ) {

	const M = m.M, c0 = v * m.C1[ 0 ], c1 = v * m.C1[ 1 ], c2 = v * m.C1[ 2 ], c3 = v * m.C1[ 3 ];
	const k0 = G * m.K0[ 0 ] + v * v * m.K2[ 0 ], k1 = G * m.K0[ 1 ] + v * v * m.K2[ 1 ], k2 = G * m.K0[ 2 ] + v * v * m.K2[ 2 ], k3 = G * m.K0[ 3 ] + v * v * m.K2[ 3 ];
	const a4 = M[ 0 ] * M[ 3 ] - M[ 1 ] * M[ 2 ], a3 = M[ 0 ] * c3 + c0 * M[ 3 ] - M[ 1 ] * c2 - c1 * M[ 2 ];
	const a2 = M[ 0 ] * k3 + c0 * c3 + k0 * M[ 3 ] - M[ 1 ] * k2 - c1 * c2 - k1 * M[ 2 ], a1 = c0 * k3 + k0 * c3 - c1 * k2 - k1 * c2, a0 = k0 * k3 - k1 * k2;
	return a3 > 0 && a2 > 0 && a1 > 0 && a0 > 0 && a3 * a2 > a4 * a1 && a3 * a2 * a1 > a4 * a1 * a1 + a3 * a3 * a0;

}

/**
 * The range of speeds over which `standsAlone` holds.
 *
 * @param {Object} m - From `bicycleMatrices`.
 * @return {Array<number>} [ slowest, fastest ] in m/s, or [ 0, 0 ] when there is none.
 */
export function steadyBand( m ) {

	let from = 0, to = 0;
	for ( let v = 0.5; v <= 12; v += 0.02 ) {

		if ( ! standsAlone( m, v ) ) continue;
		if ( from === 0 ) from = v;
		to = v;

	}

	return [ from, to ];

}

/**
 * A bicycle moving over the ground under the linearised equations. Angles are positive to the
 * rider's right; the path is that of the rear tyre's contact point, in metres, with x along the
 * first heading and z to its right.
 */
export class Lateral {

	/** @param {Object} m - From `bicycleMatrices`. */
	constructor( m ) {

		this.m = m;
		this._y = new Float64Array( 4 );
		this._k = new Float64Array( 16 );
		this._a = new Float64Array( 2 );
		this.reset();

	}

	/** @return {Lateral} Upright, straight and at the origin again. */
	reset() {

		this.lean = this.leanRate = this.leanAcc = this.steer = this.steerRate = 0;
		this.heading = this.yawRate = this.yawAcc = this.x = this.z = this.distance = 0;
		return this;

	}

	/** Accelerations of the lean and the steering angle for a state and a pair of torques. */
	_acc( v, lean, steer, leanRate, steerRate, tLean, tSteer, out ) {

		const m = this.m, M = m.M, C = m.C1, K0 = m.K0, K2 = m.K2, vv = v * v;
		const r0 = tLean - v * ( C[ 0 ] * leanRate + C[ 1 ] * steerRate ) - ( G * K0[ 0 ] + vv * K2[ 0 ] ) * lean - ( G * K0[ 1 ] + vv * K2[ 1 ] ) * steer;
		const r1 = tSteer - v * ( C[ 2 ] * leanRate + C[ 3 ] * steerRate ) - ( G * K0[ 2 ] + vv * K2[ 2 ] ) * lean - ( G * K0[ 3 ] + vv * K2[ 3 ] ) * steer;
		const det = M[ 0 ] * M[ 3 ] - M[ 1 ] * M[ 2 ];
		out[ 0 ] = ( M[ 3 ] * r0 - M[ 1 ] * r1 ) / det;
		out[ 1 ] = ( M[ 0 ] * r1 - M[ 2 ] * r0 ) / det;

	}

	/** Turns and moves the bicycle for a step: the rear wheel follows the heading and the front one the bar. */
	_travel( h, v ) {

		const m = this.m, yawRate = ( v * this.steer + m.c * this.steerRate ) * Math.cos( m.lam ) / m.w;
		this.yawAcc = ( yawRate - this.yawRate ) / h;
		this.yawRate = yawRate;
		this.heading += this.yawRate * h;
		this.x += v * Math.cos( this.heading ) * h;
		this.z += v * Math.sin( this.heading ) * h;
		this.distance += v * h;

	}

	/**
	 * One step with nobody holding the bar: both the lean and the steering are free.
	 *
	 * @param {number} h - Step, s.
	 * @param {number} v - Speed, m/s.
	 * @param {number} [tLean=0] - A torque tipping the frame over, N m.
	 * @param {number} [tSteer=0] - A torque on the steering.
	 */
	stepFree( h, v, tLean = 0, tSteer = 0 ) {

		const y = this._y, k = this._k, a = this._a;
		y[ 0 ] = this.lean;
		y[ 1 ] = this.steer;
		y[ 2 ] = this.leanRate;
		y[ 3 ] = this.steerRate;
		for ( let s = 0; s < 4; s ++ ) {

			// classical Runge-Kutta: each slope is taken at the state the one before leads to
			const f = s === 0 ? 0 : ( s === 3 ? h : h / 2 ), o = s === 0 ? 0 : ( s - 1 ) * 4, on = s === 0 ? 0 : 1;
			const lean = y[ 0 ] + on * f * k[ o ], steer = y[ 1 ] + on * f * k[ o + 1 ], leanRate = y[ 2 ] + on * f * k[ o + 2 ], steerRate = y[ 3 ] + on * f * k[ o + 3 ];
			this._acc( v, lean, steer, leanRate, steerRate, tLean, tSteer, a );
			k[ s * 4 ] = leanRate;
			k[ s * 4 + 1 ] = steerRate;
			k[ s * 4 + 2 ] = a[ 0 ];
			k[ s * 4 + 3 ] = a[ 1 ];

		}

		for ( let i = 0; i < 4; i ++ ) y[ i ] += h / 6 * ( k[ i ] + 2 * k[ 4 + i ] + 2 * k[ 8 + i ] + k[ 12 + i ] );
		this.leanAcc = k[ 2 ];
		this.lean = y[ 0 ];
		this.steer = y[ 1 ];
		this.leanRate = y[ 2 ];
		this.steerRate = y[ 3 ];
		this._travel( h, v );

	}

	/**
	 * One step with a rider's hands on the bar: the steering angle is brought to `command` as
	 * quickly as arms can move it, and only the lean is left to the equations.
	 *
	 * @param {number} h - Step, s.
	 * @param {number} v - Speed, m/s.
	 * @param {number} command - The steering angle asked for, radians.
	 * @param {number} [rate=14] - How briskly the bar follows, 1/s.
	 */
	stepGuided( h, v, command, rate = 14 ) {

		const m = this.m, steerAcc = rate * rate * ( command - this.steer ) - 2 * rate * this.steerRate;
		this.steerRate += steerAcc * h;
		this.steer += this.steerRate * h;
		this.leanAcc = ( - m.M[ 1 ] * steerAcc - v * m.C1[ 1 ] * this.steerRate - G * m.K0[ 0 ] * this.lean - ( G * m.K0[ 1 ] + v * v * m.K2[ 1 ] ) * this.steer ) / m.M[ 0 ];
		this.leanRate += this.leanAcc * h;
		this.lean += this.leanRate * h;
		this._travel( h, v );

	}

	/**
	 * @param {number} v
	 * @return {number} The sideways push of the road on both tyres together, N, positive to the right.
	 */
	sideForce( v ) {

		return this.m.mass * ( v * this.yawRate + this.m.x * this.yawAcc + this.m.h * this.leanAcc );

	}

}

/** Samples a second of a recorded ride, and steps of the simulation between two of them. */
export const RIDE_RATE = 120;
const SUBSTEPS = 4;

/**
 * Runs a ride and keeps it, so that a figure can show any moment of it.
 *
 * @param {Lateral} sim
 * @param {number} duration - Seconds.
 * @param {number} v - Speed, m/s.
 * @param {function(number, number):void} advance - Called with the time and the step to move `sim` on.
 * @return {Object} Samples 120 times a second of `lean`, `steer`, `heading`, `x`, `z`, `distance` and
 *     `force`, of the front tyre's contact point `fx`, `fz` and of the point under the centre of mass `cx`, `cz`.
 */
export function recordRide( sim, duration, v, advance ) {

	const n = Math.round( duration * RIDE_RATE ) + 1, m = sim.m, h = 1 / ( RIDE_RATE * SUBSTEPS );
	const out = { n, duration, speed: v };
	for ( const key of [ 'lean', 'steer', 'heading', 'x', 'z', 'distance', 'force', 'fx', 'fz', 'cx', 'cz' ] ) out[ key ] = new Float32Array( n );
	sim.reset();
	for ( let i = 0; i < n; i ++ ) {

		const ch = Math.cos( sim.heading ), sh = Math.sin( sim.heading ), turned = sim.steer * Math.cos( m.lam );
		const ahead = m.w + m.c * ( 1 - Math.cos( turned ) ), aside = - m.c * Math.sin( turned ), lean = m.h * Math.sin( sim.lean );
		out.lean[ i ] = sim.lean;
		out.steer[ i ] = sim.steer;
		out.heading[ i ] = sim.heading;
		out.x[ i ] = sim.x;
		out.z[ i ] = sim.z;
		out.distance[ i ] = sim.distance;
		out.force[ i ] = sim.sideForce( v );
		out.fx[ i ] = sim.x + ahead * ch - aside * sh;
		out.fz[ i ] = sim.z + ahead * sh + aside * ch;
		out.cx[ i ] = sim.x + m.x * ch - lean * sh;
		out.cz[ i ] = sim.z + m.x * sh + lean * ch;
		for ( let s = 0; s < SUBSTEPS; s ++ ) advance( ( i + s / SUBSTEPS ) / RIDE_RATE, h );

	}

	return out;

}

/**
 * Reads a recorded ride at a time, between its samples.
 *
 * @param {Object} ride - From `recordRide`.
 * @param {number} t - Seconds.
 * @param {Object} out - Receives `lean`, `steer`, `heading`, `x`, `z`, `distance`, `force` and the fractional `index` of the sample.
 * @return {Object} `out`.
 */
export function sampleRide( ride, t, out ) {

	const u = clamp( t * RIDE_RATE, 0, ride.n - 1 ), i = Math.min( ride.n - 2, Math.floor( u ) ), k = u - i;
	out.index = u;
	out.lean = ride.lean[ i ] + ( ride.lean[ i + 1 ] - ride.lean[ i ] ) * k;
	out.steer = ride.steer[ i ] + ( ride.steer[ i + 1 ] - ride.steer[ i ] ) * k;
	out.heading = ride.heading[ i ] + ( ride.heading[ i + 1 ] - ride.heading[ i ] ) * k;
	out.x = ride.x[ i ] + ( ride.x[ i + 1 ] - ride.x[ i ] ) * k;
	out.z = ride.z[ i ] + ( ride.z[ i + 1 ] - ride.z[ i ] ) * k;
	out.distance = ride.distance[ i ] + ( ride.distance[ i + 1 ] - ride.distance[ i ] ) * k;
	out.force = ride.force[ i ] + ( ride.force[ i + 1 ] - ride.force[ i ] ) * k;
	return out;

}
