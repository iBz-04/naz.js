import { clamp, smoothstep } from '../math.js';

const GRAVITY = 9.81;
const TYRE = { B: 12, C: 1.6, D: 0.9, E: 0.6 };

/**
 * How hard a tyre grips for a given slip, as a fraction of the load that presses it on the
 * road: nearly straight through nothing, a peak at about one part in eight, then a slow fall
 * as more and more of the patch slides.
 *
 * @param {number} slip - ( wheel's rim speed - road speed ) / road speed.
 * @return {number} Positive when the road pushes the tyre forwards.
 */
export function tyreGrip( slip ) {

	const b = TYRE.B * slip;
	return TYRE.D * Math.sin( TYRE.C * Math.atan( b - TYRE.E * ( b - Math.atan( b ) ) ) );

}

const DAMP = 2600; // N s/m, the damping of a tyre under its axle
const WHEEL_INERTIA = 0.12, PITCH_INERTIA = 12; // kg m²: one wheel about its axle; bicycle and rider about their centre of mass
const RELAX = 0.12; // m a tyre rolls before its slip catches up with its speeds
const BRAKE = 260; // N m, the most a brake can hold its wheel with
const LEG = 712, SPIN = 13.6; // N a leg pushes with at full effort on a still pedal, and the cadence in rad/s at which it can push no more

/**
 * A bicycle and rider riding in a straight line: one rigid body free to move along the
 * road, bounce on its tyres and pitch, two wheels that spin on their own, and tyres whose
 * grip follows their slip. The loads on the wheels come out of the motion, so braking hard
 * shifts them forwards and at last lifts the rear wheel.
 *
 * Set `effort`, `brakeFront`, `brakeRear`, `slope`, `air` and `rolling`, then call `step`.
 */
export class Ride {

	/**
	 * @param {Object} o
	 * @param {number} o.ahead - How far the centre of mass is ahead of the rear axle, m.
	 * @param {number} o.height - How far it is above the road, m.
	 * @param {number} o.mass - Of bicycle and rider, kg.
	 * @param {number} [o.wheelbase=1] - m.
	 * @param {number} [o.radius=0.34] - Of a wheel with its tyre, m.
	 * @param {number} [o.crank=0.17] - Length of a crank arm, m.
	 * @param {number} [o.gear=2.5] - Turns of the rear wheel for each turn of the cranks.
	 * @param {number} [o.stiffness=240000] - Of a tyre under its axle, N/m.
	 */
	constructor( { ahead, height, mass, wheelbase = 1, radius = 0.34, crank = 0.17, gear = 2.5, stiffness = 240000 } ) {

		this.xc = ahead;
		this.hc = height;
		this.mass = mass;
		this.wheelbase = wheelbase;
		this.radius = radius;
		this.crankLength = crank;
		this.gear = gear;
		this.stiffness = stiffness;
		/** Slope of the road, radians, positive uphill. */
		this.slope = 0;
		/** How hard the rider pedals, 0 to 1. */
		this.effort = 0;
		/** How hard each brake is pulled, 0 to 1. */
		this.brakeFront = 0;
		this.brakeRear = 0;
		/** Drag of the air, N per (m/s)², and rolling resistance as a fraction of the weight. */
		this.air = 0;
		this.rolling = 0;
		/** When set, a rider who can no longer climb stops and holds the bicycle. */
		this.stall = false;
		this.reset( 0 );

	}

	/**
	 * Puts the bicycle on the road at rest on its tyres, rolling at `speed`.
	 *
	 * @param {number} speed - m/s.
	 * @param {number} [crank=0.6] - Crank angle, radians.
	 */
	reset( speed, crank = 0.6 ) {

		const w = this.mass * GRAVITY, c = Math.cos( this.slope ), s = Math.sin( this.slope ), up = this.radius - this.hc;
		this.nf = w * ( c * this.xc - s * this.hc ) / this.wheelbase;
		this.nr = w * c - this.nf;
		/** Angle of the frame, radians anticlockwise seen from the right: negative with the nose down. */
		this.a = ( this.nr - this.nf ) / this.stiffness / this.wheelbase;
		this.x = 0;
		this.y = this.radius - this.nr / this.stiffness - ( - this.xc * Math.sin( this.a ) + up * Math.cos( this.a ) );
		this.vx = speed;
		this.vy = this.va = 0;
		/** Each wheel's rate of turning and the angle it has turned through, forwards positive. */
		this.wr = this.wf = speed / this.radius;
		this.ar = this.af = 0;
		/** Each tyre's slip. */
		this.kr = this.kf = 0;
		/** What the road does to each tyre, N: `n` out of the road, `f` along it. */
		this.fr = this.ff = 0;
		this.crank = crank;
		this.crankRate = 0;
		this.engage = 0;
		/** Push of the leg on the pedal going down, N. */
		this.pedal = 0;
		/** Acceleration along the road, m/s², smoothed. */
		this.accel = 0;
		this.lockedRear = this.lockedFront = this.stopped = this.over = false;
		this.time = 0;

	}

	/**
	 * Advances by `h` seconds in sixteen short steps.
	 *
	 * @param {number} h
	 */
	step( h ) {

		for ( let i = 0; i < 16; i ++ ) this.advance( h / 16 );

	}

	/**
	 * One short step of `dt` seconds.
	 *
	 * @param {number} dt
	 */
	advance( dt ) {

		if ( this.over ) return;
		const R = this.radius, WB = this.wheelbase, STIFF = this.stiffness, xc = this.xc, up = R - this.hc, ca = Math.cos( this.a ), sa = Math.sin( this.a );
		// the axles as seen from the centre of mass
		const rxr = - xc * ca - up * sa, ryr = - xc * sa + up * ca, rxf = ( WB - xc ) * ca - up * sa, ryf = ( WB - xc ) * sa + up * ca;

		// each tyre is a spring under its axle
		const dr = R - ( this.y + ryr ), df = R - ( this.y + ryf );
		const nr = dr > 0 ? Math.max( 0, STIFF * dr - DAMP * ( this.vy + this.va * rxr ) ) : 0, nf = df > 0 ? Math.max( 0, STIFF * df - DAMP * ( this.vy + this.va * rxf ) ) : 0;
		const vr = this.vx - this.va * ryr, vf = this.vx - this.va * ryf;

		// the legs turn the crank through a freewheel, pushing hardest half way down each stroke
		this.engage += ( ( this.effort > 0.001 ? 1 : 0 ) - this.engage ) * Math.min( 1, dt * 14 );
		const rate = Math.max( 0, this.wr ) / this.gear * this.engage, stroke = Math.abs( Math.sin( this.crank ) ), strength = LEG * this.effort * Math.max( 0, 1 - rate / SPIN ) * this.engage;
		this.pedal = strength * ( 0.3 + 0.7 * stroke );
		this.crankRate = rate;
		const drive = ( this.pedal * stroke + 0.12 * strength ) * this.crankLength / this.gear;

		// slip follows the two speeds over a short length of road, and grip follows slip
		this.kr = clamp( this.kr + ( ( R * this.wr - vr ) - Math.abs( vr ) * this.kr ) / RELAX * dt, - 2, 2 );
		this.kf = clamp( this.kf + ( ( R * this.wf - vf ) - Math.abs( vf ) * this.kf ) / RELAX * dt, - 2, 2 );
		const fr = nr * tyreGrip( this.kr + 0.3 * ( 1 - smoothstep( 0.4, 1.5, Math.abs( vr ) ) ) * ( R * this.wr - vr ) );
		const ff = nf * tyreGrip( this.kf + 0.3 * ( 1 - smoothstep( 0.4, 1.5, Math.abs( vf ) ) ) * ( R * this.wf - vf ) );

		// each wheel: the brake is dry friction between the wheel and the frame, so it can hold them together
		const wr0 = this.wr, wf0 = this.wf;
		for ( let i = 0; i < 2; i ++ ) {

			const hold = BRAKE * ( i === 0 ? this.brakeRear : this.brakeFront ) * dt / WHEEL_INERTIA;
			let w = ( i === 0 ? this.wr + ( drive - fr * R ) * dt / WHEEL_INERTIA : this.wf - ff * R * dt / WHEEL_INERTIA );
			const locked = Math.abs( w + this.va ) <= hold;
			if ( locked ) w = - this.va;
			else w -= Math.sign( w + this.va ) * hold;
			if ( i === 0 ) {

				this.wr = w;
				this.lockedRear = locked && hold > 0 && Math.abs( vr ) > 0.3;

			} else {

				this.wf = w;
				this.lockedFront = locked && hold > 0 && Math.abs( vf ) > 0.3;

			}

		}

		// the body
		const m = this.mass, weight = m * GRAVITY;
		const resist = - this.air * this.vx * Math.abs( this.vx ) - this.rolling * weight * Math.tanh( this.vx * 20 );
		const ax = ( fr + ff + resist ) / m - GRAVITY * Math.sin( this.slope ), ay = ( nr + nf ) / m - GRAVITY * Math.cos( this.slope );
		const torque = rxr * nr - ( ryr - R ) * fr + rxf * nf - ( ryf - R ) * ff + WHEEL_INERTIA * ( this.wr - wr0 + this.wf - wf0 ) / dt;
		this.vx += ax * dt;
		this.vy += ay * dt;
		this.va += torque / PITCH_INERTIA * dt;
		this.x += this.vx * dt;
		this.y += this.vy * dt;
		this.a += this.va * dt;
		this.crank += rate * dt;
		this.ar += this.wr * dt;
		this.af += this.wf * dt;
		this.time += dt;

		const held = this.brakeFront > 0.02 || this.brakeRear > 0.02 || ( this.stall && ax < 0 );
		this.stopped = held && Math.abs( this.vx ) < 0.03 && nr > 0 && nf > 0;
		if ( this.stopped ) this.vx = this.wr = this.wf = this.kr = this.kf = 0;
		if ( - this.a > 1.3 ) this.over = true;

		const blend = Math.min( 1, dt * 50 );
		this.nr += ( nr - this.nr ) * blend;
		this.nf += ( nf - this.nf ) * blend;
		this.fr += ( ( this.stopped ? 0 : fr ) - this.fr ) * blend;
		this.ff += ( ( this.stopped ? 0 : ff ) - this.ff ) * blend;
		this.accel += ( ( this.stopped ? 0 : ax ) - this.accel ) * Math.min( 1, dt * 25 );

	}

}
