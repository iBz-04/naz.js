// Turning and balance: why a bicycle falls over when it stands still, how it is leaned into a
// turn and held there, and why one that is rolling fast enough stays up with nobody on it.
import { Group, Quaternion, Vector3 } from 'naz.js';
import { BICYCLE, BicycleModel, Figure, Orbit, wheelGeometry, parts, palette, withAlpha, shade, label, labelSize, line, circle, arrowPath, feather, smoothstep, smootherstep, fadeWindow, clamp, hash } from 'naz.js/explain';
import { stage, place, part, callout, STEEL, DARK } from '../../common.js';

const DEG = Math.PI / 180, TAU = Math.PI * 2, G = 9.81;
const W = BICYCLE.wheelbase, LAMBDA = Math.PI / 2 - BICYCLE.headAngle;
const GREY = { frame: '#C9CDD2', fork: '#C9CDD2', rider: '#DDD9D1' };
const DASH = [ 6, 5 ], DOTS = [ 2, 5 ];

// --- the lateral dynamics of a bicycle ----------------------------------------------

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
function bicycleMatrices( p ) {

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
function standsAlone( m, v ) {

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
function steadyBand( m ) {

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
class Lateral {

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

	/** @return {number} The sideways push of the road on both tyres together, N, positive to the right. */
	sideForce( v ) {

		return this.m.mass * ( v * this.yawRate + this.m.x * this.yawAcc + this.m.h * this.leanAcc );

	}

}

/** The bodies of the bicycle of this article, with nobody on it or with its rider sitting still. */
const bodies = ( rider, change ) => Object.assign( {
	w: W / 1000, c: BICYCLE.wheelRadius * Math.sin( LAMBDA ) / Math.cos( LAMBDA ) / 1000 - BICYCLE.forkOffset / Math.cos( LAMBDA ) / 1000, lam: LAMBDA,
	rR: BICYCLE.wheelRadius / 1000, mR: 1.7, IRxx: 0.05, IRyy: 0.1,
	xB: 0.33, zB: - 0.53, mB: 5.3, IBxx: 0.32, IBzz: 0.3, IBxz: 0.05,
	xH: 0.89, zH: - 0.72, mH: 1.7, IHxx: 0.035, IHzz: 0.006, IHxz: - 0.005,
	rF: BICYCLE.wheelRadius / 1000, mF: 1.3, IFxx: 0.0425, IFyy: 0.085
}, rider ? { xB: 0.45, zB: - 1.0255, mB: BICYCLE.riderMass + 5.3, IBxx: 8.5, IBzz: 2.6, IBxz: 2.0 } : null, change );

const BARE = /*@__PURE__*/ bicycleMatrices( bodies( false ) );
const RIDDEN = /*@__PURE__*/ bicycleMatrices( bodies( true ) );

// --- recorded rides, for the figures whose slider is time ------------------------------

const RATE = 120, SUBSTEPS = 4;

/**
 * Runs a ride and keeps it, so that a figure can show any moment of it.
 *
 * @param {Lateral} sim
 * @param {number} duration - Seconds.
 * @param {number} v - Speed, m/s.
 * @param {function(number, number):void} advance - Called with the time and the step to move `sim` on.
 * @return {Object} Samples `RATE` times a second of `lean`, `steer`, `heading`, `x`, `z`, `distance` and
 *     `force`, of the front tyre's contact point `fx`, `fz` and of the point under the centre of mass `cx`, `cz`.
 */
function record( sim, duration, v, advance ) {

	const n = Math.round( duration * RATE ) + 1, m = sim.m, h = 1 / ( RATE * SUBSTEPS );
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
		for ( let s = 0; s < SUBSTEPS; s ++ ) advance( ( i + s / SUBSTEPS ) / RATE, h );

	}

	return out;

}

/** Reads a recorded ride at a time, between its samples, into `out`. */
function sample( ride, t, out ) {

	const u = clamp( t * RATE, 0, ride.n - 1 ), i = Math.min( ride.n - 2, Math.floor( u ) ), k = u - i;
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

let _turn = null, _shove = null;

/**
 * A rider going straight, into a turn to the right and out of it again. The rider only ever
 * wants a lean and steers towards the side the bicycle should fall less to, which is all that
 * balancing is, and the turn of the bar away from the bend at the start comes out of that rule.
 */
function turnRide() {

	if ( _turn ) return _turn;
	const sim = new Lateral( RIDDEN ), v = 5, wanted = ( t ) => 0.29 * ( smoothstep( 1, 1.55, t ) - smoothstep( 5.3, 6.05, t ) );
	return _turn = record( sim, 8.6, v, ( t, h ) => sim.stepGuided( h, v, 1.8 * ( sim.lean - wanted( t ) ) + 0.35 * sim.leanRate ) );

}

/** A bicycle rolling along with nobody on it that is shoved over to the right and left to sort itself out. */
function shovedRide() {

	if ( _shove ) return _shove;
	const sim = new Lateral( BARE ), v = 4.2;
	return _shove = record( sim, 5.4, v, ( t, h ) => sim.stepFree( h, v, 10 * fadeWindow( t, 0.55, 0.75, 0.05 ) ) );

}

// --- drawing helpers -----------------------------------------------------------------

/**
 * The mapping from an object's own coordinates to the figure's pixels, worked out once a frame
 * from four points so that any number of points can then be placed without allocating. It holds
 * for the orthographic cameras these figures use.
 */
class Projection {

	constructor() {

		this.ox = this.oy = this.xx = this.xy = this.yx = this.yy = this.zx = this.zy = 0;

	}

	/**
	 * @param {{width: number, height: number}} view - The figure, or the part of it the scene is drawn in.
	 * @param {Object3D} object
	 * @param {Camera} camera
	 * @return {Projection}
	 */
	set( view, object, camera ) {

		const o = place( view, object, camera, 0, 0, 0 ), x = place( view, object, camera, 1, 0, 0 ), y = place( view, object, camera, 0, 1, 0 ), z = place( view, object, camera, 0, 0, 1 );
		this.ox = o.x;
		this.oy = o.y;
		this.xx = x.x - o.x;
		this.xy = x.y - o.y;
		this.yx = y.x - o.x;
		this.yy = y.y - o.y;
		this.zx = z.x - o.x;
		this.zy = z.y - o.y;
		return this;

	}

	x( X, Y, Z ) {

		return this.ox + this.xx * X + this.yx * Y + this.zx * Z;

	}

	y( X, Y, Z ) {

		return this.oy + this.xy * X + this.yy * Y + this.zy * Z;

	}

	/** @return {number} Pixels per unit of length for lengths that lie square to the line of sight. */
	get scale() {

		return Math.sqrt( ( this.xx * this.xx + this.xy * this.xy + this.yx * this.yx + this.yy * this.yy + this.zx * this.zx + this.zy * this.zy ) / 2 );

	}

}

const _up = /*@__PURE__*/ new Vector3( 0, 1, 0 );

/**
 * A stage whose view is turned like a turntable and never dips under the ground. `aim` points
 * the camera for a frame and leaves in `ground` the projection of the stage's own coordinates,
 * which are those of the road: x along the first heading, y up and z to the right.
 *
 * @param {Object} [o]
 * @param {number} [o.yaw=PI/2] - PI/2 looks along the direction of travel, from behind.
 * @param {number} [o.pitch=0.5] - 0 looks along the ground and PI/2 straight down on it.
 * @param {boolean} [o.drag=true]
 * @return {{scene: Scene, root: Group, camera: OrthographicCamera, orbit: Orbit, control: Orbit, ground: Projection, aim: Function}}
 *     `aim( view, half, centre, heading )` holds `centre` in the middle with `half` units from there to the
 *     top, turned so that a bicycle on `heading` keeps the same direction on the figure.
 */
function rig( { yaw = Math.PI / 2, pitch = 0.5, drag = true } = {} ) {

	const s = stage( { drag: false } ), orbit = new Orbit( { yaw, pitch, pitchLimits: [ 0.05, Math.PI / 2 ] } );
	const q = new Quaternion(), turn = new Quaternion(), ground = new Projection();
	function aim( view, half, centre, heading = 0 ) {

		q.copy( orbit.quaternion ).multiply( turn.setFromAxisAngle( _up, heading ) );
		s.frame( view, half, centre, q );
		ground.set( view, s.root, s.camera );

	}

	return { scene: s.scene, root: s.root, camera: s.camera, orbit, control: drag ? orbit : null, ground, aim };

}

let _mask = null;

/**
 * Starts drawing the ground in a part of the figure; `groundEnd` fades what was drawn into the
 * paper towards the edges. Draw the scene afterwards so that it lies over the ground.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 */
function groundBegin( ctx, x, y, w, h ) {

	ctx.save();
	ctx.beginPath();
	ctx.rect( x, y, w, h );
	ctx.clip();

}

/** Ends what `groundBegin` started. */
function groundEnd( ctx, x, y, w, h ) {

	if ( _mask === null ) {

		_mask = ctx.createRadialGradient( 0, 0, 0, 0, 0, 1 );
		for ( let i = 0; i <= 12; i ++ ) _mask.addColorStop( 0.5 + 0.5 * i / 12, `rgba(0,0,0,${ 1 - smootherstep( 0, 1, i / 12 ) })` );

	}

	ctx.globalCompositeOperation = 'destination-in';
	ctx.translate( x + w / 2, y + h / 2 );
	ctx.scale( w / 2, h / 2 );
	ctx.fillStyle = _mask;
	ctx.fillRect( - 1, - 1, 2, 2 );
	ctx.restore();

}

/**
 * A chequered floor around a point of the ground, which shows how the bicycle moves over it.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Projection} g - Of the ground.
 * @param {number} cx - The point the squares are laid around, mm.
 * @param {number} cz
 * @param {string} color
 * @param {number} [reach=8] - How many squares to lay each way.
 * @param {number} [size=500]
 */
function chequers( ctx, g, cx, cz, color, reach = 8, size = 500 ) {

	const i0 = Math.round( cx / size ), j0 = Math.round( cz / size );
	ctx.beginPath();
	for ( let i = i0 - reach; i < i0 + reach; i ++ ) for ( let j = j0 - reach; j < j0 + reach; j ++ ) {

		if ( ( i + j ) & 1 ) continue;
		const x = i * size, z = j * size;
		ctx.moveTo( g.x( x, 0, z ), g.y( x, 0, z ) );
		ctx.lineTo( g.x( x + size, 0, z ), g.y( x + size, 0, z ) );
		ctx.lineTo( g.x( x + size, 0, z + size ), g.y( x + size, 0, z + size ) );
		ctx.lineTo( g.x( x, 0, z + size ), g.y( x, 0, z + size ) );
		ctx.closePath();

	}

	ctx.fillStyle = color;
	ctx.fill();

}

/** The line a tyre has left on the road: the last few hundred places it touched. */
class Track {

	/**
	 * @param {number} [n=420] - How many points to keep.
	 * @param {number} [gap=40] - A point is kept once the tyre has moved this far, mm.
	 */
	constructor( n = 420, gap = 40 ) {

		this.xs = new Float32Array( n );
		this.zs = new Float32Array( n );
		this.gap = gap;
		this.clear();

	}

	clear() {

		this.count = 0;
		this.head = 0;
		this.lastX = this.lastZ = 0;

	}

	/** Notes where the tyre now is, in the ground's millimetres. */
	add( x, z ) {

		this.lastX = x;
		this.lastZ = z;
		const n = this.xs.length, p = ( this.head + n - 1 ) % n;
		if ( this.count > 0 && Math.hypot( x - this.xs[ p ], z - this.zs[ p ] ) < this.gap ) return;
		this.xs[ this.head ] = x;
		this.zs[ this.head ] = z;
		this.head = ( this.head + 1 ) % n;
		if ( this.count < n ) this.count ++;

	}

	/** Strokes the line, up to the place the tyre is at now. */
	draw( ctx, g, color, width ) {

		if ( this.count === 0 ) return;
		const n = this.xs.length;
		ctx.beginPath();
		for ( let k = 0; k < this.count; k ++ ) {

			const i = ( this.head + n - this.count + k ) % n, x = g.x( this.xs[ i ], 0, this.zs[ i ] ), y = g.y( this.xs[ i ], 0, this.zs[ i ] );
			if ( k === 0 ) ctx.moveTo( x, y );
			else ctx.lineTo( x, y );

		}

		ctx.lineTo( g.x( this.lastX, 0, this.lastZ ), g.y( this.lastX, 0, this.lastZ ) );
		ctx.strokeStyle = color;
		ctx.lineWidth = width;
		ctx.stroke();

	}

}

/** Strokes part of a recorded line on the ground, given in metres, and ends it on the pixel ( ex, ey ). */
function strokeRecorded( ctx, g, xs, zs, from, to, ex, ey, color, width, dash = null ) {

	const a = Math.max( 0, Math.floor( from ) ), b = Math.min( xs.length - 1, Math.floor( to ) );
	ctx.beginPath();
	for ( let i = a; i <= b; i ++ ) {

		const x = g.x( xs[ i ] * 1000, 0, zs[ i ] * 1000 ), y = g.y( xs[ i ] * 1000, 0, zs[ i ] * 1000 );
		if ( i === a ) ctx.moveTo( x, y );
		else ctx.lineTo( x, y );

	}

	ctx.lineTo( ex, ey );
	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	if ( dash ) ctx.setLineDash( dash );
	ctx.stroke();
	if ( dash ) ctx.setLineDash( SOLID );

}

const SOLID = [];

/** The fill and outline colours of the arrows of each kind of force, and of the lines of each angle. */
const tones = ( P ) => ( {
	weight: [ P.c5, shade( P.c5, 0.62 ) ], road: [ P.c3, shade( P.c3, 0.62 ) ], side: [ P.c2, shade( P.c2, 0.62 ) ],
	steer: [ P.c0, shade( P.c0, 0.62 ) ], lean: [ P.c4, shade( P.c4, 0.62 ) ], push: [ P.c1, shade( P.c1, 0.62 ) ],
	floor: withAlpha( P.muted, 0.13 ), faint: withAlpha( P.ink, 0.5 ), plumb: withAlpha( P.ink, 0.58 ), hair: withAlpha( P.ink, 0.35 ),
	rear: withAlpha( P.c1, 0.75 ), front: withAlpha( P.c0, 0.85 ), guide: withAlpha( P.c0, 0.8 ),
	grain: withAlpha( P.muted, 0.3 ), glass: withAlpha( P.ink, 0.1 ), press: withAlpha( P.ink, 0.12 ), travel: [ withAlpha( P.muted, 0.9 ), P.ink ], wall: withAlpha( '#CDAA7A', 0.55 )
} );

const _head = { width: 7, headWidth: 17, headLength: 15 };

/**
 * A force arrow, filled in its colour and outlined in a darker one, whose head shrinks with it
 * as it gets short so that a force can fade to nothing.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x0 - Tail.
 * @param {number} y0
 * @param {number} x1 - Tip.
 * @param {number} y1
 * @param {Array<string>} tone - [ fill, outline ].
 * @param {number} [size=1]
 */
function force( ctx, x0, y0, x1, y1, tone, size = 1 ) {

	const len = Math.hypot( x1 - x0, y1 - y0 ), k = size * clamp( len / 30, 0, 1 );
	if ( len < 1.5 || size <= 0 ) return;
	_head.width = 7 * k;
	_head.headWidth = 17 * k;
	_head.headLength = 15 * k;
	arrowPath( ctx, x0, y0, x1, y1, _head );
	ctx.fillStyle = tone[ 0 ];
	ctx.fill();
	ctx.strokeStyle = tone[ 1 ];
	ctx.lineWidth = 1.2;
	ctx.stroke();

}

/**
 * The mark of a centre of mass: a disc in quarters, two of them filled.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 * @param {string} color
 * @param {string} paper
 */
function massMark( ctx, x, y, r, color, paper ) {

	circle( ctx, x, y, r, paper );
	ctx.fillStyle = color;
	for ( let i = 0; i < 2; i ++ ) {

		ctx.beginPath();
		ctx.moveTo( x, y );
		ctx.arc( x, y, r, i * Math.PI - Math.PI / 2, i * Math.PI );
		ctx.closePath();
		ctx.fill();

	}

	circle( ctx, x, y, r, null, color, 1.5 );

}


/**
 * A curved arrow around an axis in space, for a turning effect or a rotation, drawn through a
 * projection. It runs from angle `a0` to `a1` about `c`, counted from `u` towards `v`.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Projection} g
 * @param {Vector3} c - Centre of the circle.
 * @param {Vector3} u - Unit vector in its plane.
 * @param {Vector3} v - The unit vector square to `u` in its plane.
 * @param {number} radius
 * @param {number} a0
 * @param {number} a1
 * @param {Array<string>} tone - [ fill, outline ].
 * @param {number} [width=5]
 */
function turnArrow( ctx, g, c, u, v, radius, a0, a1, tone, width = 5 ) {

	const sweep = a1 - a0, size = clamp( Math.abs( sweep ) / 0.5, 0, 1 );
	if ( size < 0.1 ) return;
	const head = 0.26 * Math.sign( sweep ) * Math.min( 1, Math.abs( sweep ) / 0.5 ), n = Math.max( 4, Math.ceil( Math.abs( sweep ) * 10 ) ), w = width * size;
	const px = ( a, r ) => g.x( c.x + r * ( Math.cos( a ) * u.x + Math.sin( a ) * v.x ), c.y + r * ( Math.cos( a ) * u.y + Math.sin( a ) * v.y ), c.z + r * ( Math.cos( a ) * u.z + Math.sin( a ) * v.z ) );
	const py = ( a, r ) => g.y( c.x + r * ( Math.cos( a ) * u.x + Math.sin( a ) * v.x ), c.y + r * ( Math.cos( a ) * u.y + Math.sin( a ) * v.y ), c.z + r * ( Math.cos( a ) * u.z + Math.sin( a ) * v.z ) );
	for ( let pass = 0; pass < 2; pass ++ ) {

		// the outline first, wider and darker, then the arrow itself over it
		ctx.beginPath();
		for ( let i = 0; i <= n; i ++ ) {

			const a = a0 + ( sweep - head ) * i / n;
			if ( i === 0 ) ctx.moveTo( px( a, radius ), py( a, radius ) );
			else ctx.lineTo( px( a, radius ), py( a, radius ) );

		}

		ctx.strokeStyle = tone[ 1 - pass ];
		ctx.lineWidth = w + ( pass === 0 ? 2.4 : 0 );
		ctx.lineCap = 'butt';
		ctx.stroke();
		ctx.lineCap = 'round';
		// the head is laid out on the figure, so that it keeps its shape however the circle is seen
		const b = a1 - head, ex = px( a1, radius ), ey = py( a1, radius ), bx = px( b, radius ), by = py( b, radius ), l = Math.hypot( ex - bx, ey - by ) || 1, reach = Math.max( l, 2.2 * w );
		const dx = ( ex - bx ) / l, dy = ( ey - by ) / l, tx = bx + dx * reach, ty = by + dy * reach;
		ctx.beginPath();
		ctx.moveTo( tx, ty );
		ctx.lineTo( bx - dy * 1.7 * w, by + dx * 1.7 * w );
		ctx.lineTo( bx + dy * 1.7 * w, by - dx * 1.7 * w );
		ctx.closePath();
		ctx.fillStyle = tone[ 1 - pass ];
		ctx.fill();
		if ( pass === 0 ) {

			ctx.lineWidth = 2.4;
			ctx.stroke();

		}

	}

}

/** A straight line between two points given in an object's own coordinates. */
function line3( ctx, g, a, b, color, width = 1.5, dash = null ) {

	line( ctx, g.x( a.x, a.y, a.z ), g.y( a.x, a.y, a.z ), g.x( b.x, b.y, b.z ), g.y( b.x, b.y, b.z ), color, width, dash );

}

/** A force arrow between two points given in an object's own coordinates. */
function force3( ctx, g, ax, ay, az, bx, by, bz, tone, size = 1 ) {

	force( ctx, g.x( ax, ay, az ), g.y( ax, ay, az ), g.x( bx, by, bz ), g.y( bx, by, bz ), tone, size );

}

const side = ( angle ) => Math.abs( angle ) < 0.5 * DEG ? '' : ( angle > 0 ? ' right' : ' left' );
const degrees = ( angle ) => `${ Math.abs( angle / DEG ).toFixed( 0 ) }°${ side( angle ) }`;

/**
 * Draws two curves over a stretch of time in a strip of the figure, with a cursor on the
 * present moment, to go with a view of the bicycle at that moment.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x - Left of the strip's plotting box.
 * @param {number} y - Top.
 * @param {number} w
 * @param {number} h
 * @param {ArrayLike<number>} lean - Samples of the lean, radians.
 * @param {ArrayLike<number>} steer - Samples of the steering angle.
 * @param {number} from - First sample to draw.
 * @param {number} to - Last sample.
 * @param {number} now - The sample under the cursor.
 * @param {number} range - The angle at the top of the box.
 * @param {Object} P - The palette.
 * @param {string} hair - Colour of the zero line and the cursor.
 */
function angleStrip( ctx, x, y, w, h, lean, steer, from, to, now, range, P, hair ) {

	const mid = y + h / 2, span = Math.max( 1, to - from ), stride = Math.max( 1, Math.floor( span / 260 ) ), size = labelSize( 15 );
	line( ctx, x, mid, x + w, mid, hair, 1 );
	for ( let pass = 0; pass < 2; pass ++ ) {

		const values = pass === 0 ? steer : lean;
		ctx.beginPath();
		for ( let i = Math.floor( from ); i <= to; i += stride ) {

			const px = x + w * ( i - from ) / span, py = mid - h / 2 * clamp( values[ i ] / range, - 1, 1 );
			if ( i === Math.floor( from ) ) ctx.moveTo( px, py );
			else ctx.lineTo( px, py );

		}

		ctx.strokeStyle = pass === 0 ? P.c0 : P.c4;
		ctx.lineWidth = 2.2;
		ctx.stroke();

	}

	const i = clamp( Math.floor( now ), 0, lean.length - 2 ), k = clamp( now - i, 0, 1 ), cx = x + w * clamp( ( now - from ) / span, 0, 1 );
	const leanNow = lean[ i ] + ( lean[ i + 1 ] - lean[ i ] ) * k, steerNow = steer[ i ] + ( steer[ i + 1 ] - steer[ i ] ) * k;
	line( ctx, cx, y, cx, y + h, hair, 1 );
	circle( ctx, cx, mid - h / 2 * clamp( steerNow / range, - 1, 1 ), 4.5, P.c0, P.paper, 1.5 );
	circle( ctx, cx, mid - h / 2 * clamp( leanNow / range, - 1, 1 ), 4.5, P.c4, P.paper, 1.5 );
	label( ctx, `lean ${ degrees( leanNow ) }`, x, y - size * 0.75, { color: P.c4, size, align: 'left' } );
	label( ctx, `bar ${ degrees( steerNow ) }`, x + w, y - size * 0.75, { color: P.c0, size, align: 'right' } );

}

/** The largest lean or steering angle in a stretch of a recorded ride, for the scale of its strip. */
function widest( ride, from, to ) {

	let most = 0.01;
	for ( let i = Math.floor( from ); i <= to; i ++ ) most = Math.max( most, Math.abs( ride.lean[ i ] ), Math.abs( ride.steer[ i ] ) );
	return most * 1.12;

}

/**
 * A figure that shows a recorded ride: the bicycle at the moment the slider picks, the tracks
 * its tyres have left, the line its centre of mass has moved along, and the lean and the
 * steering angle over the whole stretch in a strip underneath.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} timeEl - Where the slider goes.
 * @param {Object} o
 * @param {function():Object} o.ride - The recording.
 * @param {boolean} o.ridden - Whether a rider is on the bicycle.
 * @param {number} o.from - The stretch shown, s.
 * @param {number} o.to
 * @param {number} [o.pace=0.5] - Speed of playing.
 * @param {Object} o.view - Options of `rig`, with `half`, `height` and `ahead` (where the camera looks, relative to the rear tyre) and `follow` to turn with the bicycle.
 * @param {Array<Array>} o.captions - [ from, to, text ] for the lines that say what is happening.
 * @param {number} [o.forces=1.5] - Length of the arrows of the road's sideways push, mm per newton.
 * @param {Array<number>} [o.shove] - [ from, to ] of a push on the saddle to draw.
 * @param {string} o.label
 * @return {Figure}
 */
function rideFigure( container, timeEl, o ) {

	const P = palette(), T = tones( P ), ride = o.ride(), m = o.ridden ? RIDDEN : BARE, span = o.to - o.from, pace = o.pace || 0.5, forces = o.forces ?? 1.5;
	const { scene, root, camera, control, ground, aim } = rig( o.view );
	const bike = new BicycleModel( { rider: o.ridden, colors: GREY } ), state = { distance: 0, lean: 0, steer: 0 }, now = {}, body = new Projection(), centre = new Vector3(), view = { width: 1, height: 1 };
	if ( ! o.ridden ) state.crank = 1.02;
	root.add( bike.root );
	const first = o.from * RATE, last = o.to * RATE, range = widest( ride, first, last );
	let clock = 0, slider = null;
	const fig = new Figure( container, {
		aspect: o.aspect || 0.95,
		animated: true,
		control,
		label: o.label,
		params: { t: 0 },
		onParam( f, key, value ) {

			clock = value;

		},
		update( f, dt ) {

			if ( slider.dragging ) return;
			clock += dt * pace;
			if ( clock > span + 0.6 * pace ) clock = 0;
			f.params.t = Math.min( clock, span );
			slider.set( f.params.t / span, true );

		},
		draw( f, ctx ) {

			const t = o.from + f.params.t, strip = Math.round( clamp( f.height * 0.25, 84, 150 ) ), size = labelSize( 16 );
			sample( ride, t, now );
			bike.root.position.set( now.x * 1000, 0, now.z * 1000 );
			bike.root.rotation.y = - now.heading;
			state.lean = now.lean;
			state.steer = now.steer;
			state.distance = now.distance * 1000;
			bike.pose( state );
			view.width = f.width;
			view.height = f.height - strip;
			const ch = Math.cos( now.heading ), sh = Math.sin( now.heading );
			centre.set( now.x * 1000 + ch * o.view.ahead, o.view.height, now.z * 1000 + sh * o.view.ahead );
			aim( view, o.view.half, centre, o.view.follow ? now.heading : 0 );
			body.set( view, bike.root, camera );

			// the ground, with what the bicycle has drawn on it so far
			const rear = bike.contactRear, front = bike.contactFront, com = bike.com, wide = Math.max( 2.5, 16 * body.scale );
			groundBegin( ctx, 0, 0, view.width, view.height );
			chequers( ctx, ground, centre.x, centre.z, T.floor, o.view.reach || 9 );
			strokeRecorded( ctx, ground, ride.x, ride.z, 0, now.index, body.x( rear.x, 0, rear.z ), body.y( rear.x, 0, rear.z ), T.rear, wide );
			strokeRecorded( ctx, ground, ride.fx, ride.fz, 0, now.index, body.x( front.x, 0, front.z ), body.y( front.x, 0, front.z ), T.front, wide );
			strokeRecorded( ctx, ground, ride.cx, ride.cz, 0, now.index, body.x( com.x, 0, com.z ), body.y( com.x, 0, com.z ), P.c4, 2, DASH );
			groundEnd( ctx, 0, 0, view.width, view.height );
			f.renderScene( scene, camera, 0, 0, view.width, view.height );

			// the centre of mass over the point of the ground under it, and the road's sideways push on each tyre
			const share = m.x / m.w, cx = body.x( com.x, com.y, com.z ), cy = body.y( com.x, com.y, com.z );
			line( ctx, cx, cy, body.x( com.x, 0, com.z ), body.y( com.x, 0, com.z ), P.c4, 1.5, DOTS );
			circle( ctx, body.x( com.x, 0, com.z ), body.y( com.x, 0, com.z ), 3.5, P.c4, P.paper, 1.5 );
			massMark( ctx, cx, cy, 8, P.ink, P.paper );
			if ( forces > 0 ) {

				force3( ctx, body, rear.x, 0, rear.z - now.force * ( 1 - share ) * forces, rear.x, 0, rear.z, T.side );
				force3( ctx, body, front.x, 0, front.z - now.force * share * forces, front.x, 0, front.z, T.side );

			}

			if ( o.shove ) {

				const k = fadeWindow( t, o.shove[ 0 ], o.shove[ 1 ], 0.05 ), s = bike.saddleTop;
				if ( k > 0 ) {

					ctx.globalAlpha = k;
					force3( ctx, body, s.x, s.y + 40, s.z - 420, s.x, s.y + 40, s.z - 60, T.push, 1.2 );
					ctx.globalAlpha = 1;

				}

			}

			for ( let i = 0; i < o.captions.length; i ++ ) label( ctx, o.captions[ i ][ 2 ], f.width / 2, 10 + size / 2, { color: P.text, size, alpha: fadeWindow( t, o.captions[ i ][ 0 ], o.captions[ i ][ 1 ], 0.3 * pace ) } );
			angleStrip( ctx, 62, view.height + size * 1.6, f.width - 76, strip - size * 1.6 - 12, ride.lean, ride.steer, first, last, now.index, range, P, T.hair );

		}
	} );
	slider = fig.slider( timeEl, 't', { label: 'Time', map: ( k ) => k * span, unmap: ( t ) => t / span, format: ( k ) => `${ ( k * span ).toFixed( 1 ) } seconds`, color: P.c4 } );
	return fig;

}

// --- the front of the bicycle, for the two figures about what turns the bar ---------------

const _a = /*@__PURE__*/ new Vector3(), _b = /*@__PURE__*/ new Vector3(), _u = /*@__PURE__*/ new Vector3(), _v = /*@__PURE__*/ new Vector3(), _z = /*@__PURE__*/ new Vector3( 0, 0, 1 );

/**
 * A figure of a leaned bicycle's front end with the bar let go, the front wheel held straight
 * by nothing but a light spring: it shows one of the two forces that turn the wheel towards the
 * side the bicycle leans to, and how far the wheel turns under it.
 *
 * @param {HTMLElement} container
 * @param {HTMLElement} leanEl
 * @param {?HTMLElement} offsetEl - Where the slider of the fork's offset goes, for the figure about trail.
 * @return {Figure}
 */
function frontFigure( container, leanEl, offsetEl ) {

	const P = palette(), T = tones( P ), byTrail = offsetEl !== null, SPRING = 3.2;
	const { scene, root, camera, control, ground, aim } = rig( { yaw: - 0.62, pitch: 0.24 } );
	const bike = new BicycleModel( { rider: false, colors: byTrail ? GREY : { frame: GREY.frame, fork: P.c3 } } ), state = { distance: 0, crank: 1.02, lean: 0, steer: 0 };
	const body = new Projection(), centre = new Vector3( W - 130, 500, 0 ), turned = new Vector3(), tone = [ P.c4, shade( P.c4, 0.62 ) ];
	root.add( bike.root );
	const load = BARE.mass * G * BARE.x / BARE.w, weight = BARE.mA * G;
	let steer = 0, torque = 0;
	const fig = new Figure( container, {
		aspect: 1.05,
		simulated: true,
		control,
		label: byTrail ? 'The front of a leaned bicycle, with the road pushing up on the tyre behind the steering axis' : 'The front of a leaned bicycle, with the weight of its fork, bar and wheel ahead of the steering axis',
		params: { lean: 14 * DEG, offset: BICYCLE.forkOffset },
		settled: () => Math.abs( steer - clamp( torque / SPRING, - 0.7, 0.7 ) ) < 2e-4,
		update( f, dt ) {

			steer += ( clamp( torque / SPRING, - 0.7, 0.7 ) - steer ) * ( 1 - Math.exp( - dt * 7 ) );

		},
		draw( f, ctx ) {

			if ( byTrail ) bike.setGeometry( BICYCLE.headAngle, f.params.offset );
			state.lean = f.params.lean;
			state.steer = steer;
			bike.pose( state );
			aim( f, 720, centre );
			body.set( f, bike.root, camera );
			const L = bike.layout, at = bike.contactFront, low = bike.steerGround, axis = bike.steerAxis, size = labelSize( 16 );
			groundBegin( ctx, 0, 0, f.width, f.height );
			chequers( ctx, ground, centre.x, centre.z, T.floor, 7, 250 );
			groundEnd( ctx, 0, 0, f.width, f.height );
			f.renderScene( scene, camera );
			feather( ctx, f.width, f.height, { left: f.width * 0.12 } );

			// the steering axis, from above the stem down to the road
			_a.copy( low ).addScaledVector( axis, 1200 );
			line3( ctx, body, _a, low, P.ink, 1.5, DASH );
			circle( ctx, body.x( low.x, 0, low.z ), body.y( low.x, 0, low.z ), 3.5, P.ink );

			if ( byTrail ) {

				// the road pushes straight up on the tyre, behind the point the axis aims at
				torque = load * ( ( at.x - low.x ) * axis.z - ( at.z - low.z ) * axis.x ) / - 1000;
				line( ctx, body.x( at.x, 0, at.z ), body.y( at.x, 0, at.z ), body.x( low.x, 0, low.z ), body.y( low.x, 0, low.z ), P.c5, 5 );
				force3( ctx, body, at.x, - 200, at.z, at.x, 0, at.z, T.road, 1.15 );
				label( ctx, `trail ${ Math.round( L.trail ) } mm`, body.x( low.x, 0, low.z ) + 12, body.y( low.x, 0, low.z ) + size * 0.9, { color: P.c5, size, align: 'left' } );

			} else {

				// the centre of mass of all that turns with the bar, carried round the axis with it
				_b.set( L.crown[ 0 ], L.crown[ 1 ], 0 );
				_u.set( L.axis[ 0 ], L.axis[ 1 ], 0 );
				turned.set( BARE.xA * 1000, BARE.hA * 1000, 0 ).sub( _b ).applyAxisAngle( _u, - steer ).add( _b ).applyQuaternion( bike.chassis.quaternion ).add( bike.chassis.position );
				torque = weight * ( ( turned.x - low.x ) * axis.z - ( turned.z - low.z ) * axis.x ) / 1000;
				_a.copy( turned ).sub( low );
				_b.copy( low ).addScaledVector( axis, _a.dot( axis ) );
				line3( ctx, body, _b, turned, P.c0, 4 );
				force3( ctx, body, turned.x, turned.y, turned.z, turned.x, turned.y - 300, turned.z, T.weight, 1.15 );
				massMark( ctx, body.x( turned.x, turned.y, turned.z ), body.y( turned.x, turned.y, turned.z ), 8, P.c5, P.paper );
				label( ctx, `${ Math.round( _b.distanceTo( turned ) ) } mm ahead`, body.x( turned.x, turned.y, turned.z ) + 14, body.y( turned.x, turned.y, turned.z ) - size * 0.2, { color: P.c0, size, align: 'left' } );

			}

			// the turning effect about the axis, drawn around it above the stem
			_a.copy( low ).addScaledVector( axis, 1075 );
			_u.crossVectors( axis, _z ).normalize();
			_v.crossVectors( axis, _u );
			turnArrow( ctx, body, _a, _u, _v, 95, 0.4, 0.4 - clamp( torque * 4.2, - 4.6, 4.6 ), tone, 6 );
			label( ctx, `${ Math.abs( torque ).toFixed( 2 ) } N m`, body.x( _a.x, _a.y, _a.z ), body.y( _a.x, _a.y, _a.z ) - 95 * body.scale - size * 1.2, { color: P.c4, size } );

		}
	} );
	fig.slider( leanEl, 'lean', { label: 'Lean', map: ( t ) => ( t * 50 - 25 ) * DEG, unmap: ( a ) => ( a / DEG + 25 ) / 50, format: ( t ) => `${ Math.round( Math.abs( t * 50 - 25 ) ) } degrees to the ${ t < 0.5 ? 'left' : 'right' }`, color: P.c4 } );
	if ( byTrail ) fig.slider( offsetEl, 'offset', { label: 'Fork offset', map: ( t ) => 98 * t, unmap: ( o ) => o / 98, format: ( t ) => `${ Math.round( 98 * t ) } mm`, color: P.c5 } );
	return fig;

}

// --- a tyre's grip, by the brush model -------------------------------------------------

const PATCH = 45, GRIP = 380, SLIDING = Math.tan( 10 * DEG ); // half the contact patch's length, mm; the most the tyre can push sideways, N; the slip at which all of the patch slides

/** The sideways force of a tyre rolling at a slip angle, as a fraction of the most it can give. */
function gripFraction( slip ) {

	const k = Math.min( 1, Math.tan( slip ) / SLIDING );
	return 3 * k - 3 * k * k + k * k * k;

}

export const figures = [
	{
		id: 'turn-fall',
		title: 'A bicycle standing still',
		text: 'A bicycle touches the road along one thin line, so seen from behind it is a pole balanced on its end, and as soon as the centre of mass is not exactly above that line <span class="naz-c5">the weight</span> pulling down on it and <span class="naz-c3">the push of the road</span> under the tyres no longer meet and together they tip the bicycle further over, faster and faster, as you can see by setting the lean with the slider and letting go.',
		controls: [ 'slider' ],
		build( container, leanEl ) {

			const P = palette(), T = tones( P ), LIMIT = 0.42, START = 0.006, RANGE = 0.45;
			const { scene, root, camera, ground, aim } = rig( { yaw: Math.PI / 2, pitch: 0.2, drag: false } );
			const bike = new BicycleModel( { colors: GREY } ), state = { distance: 0, crank: 1.02, lean: 0 }, body = new Projection(), centre = new Vector3( W / 2, 640, 0 );
			root.add( bike.root );
			const quick = - G * RIDDEN.K0[ 0 ] / RIDDEN.M[ 0 ], unmap = ( a ) => ( a / RANGE + 1 ) / 2;
			let rate = 0, slider = null;
			const fig = new Figure( container, {
				aspect: 1.2,
				simulated: true,
				resettable: true,
				fixedStep: 1 / 240,
				label: 'A rider on a bicycle that is standing still, seen from behind as it falls over to one side',
				params: { lean: START },
				onParam() {

					rate = 0;

				},
				settled: ( f ) => ! slider.dragging && Math.abs( f.params.lean ) >= LIMIT,
				reset( f ) {

					rate = 0;
					f.params.lean = START;
					slider.set( unmap( START ), true );

				},
				step( f, h ) {

					let a = f.params.lean;
					if ( slider.dragging || Math.abs( a ) >= LIMIT ) {

						rate = 0;
						return;

					}

					// a pole on its end: the further over it is, the harder its weight turns it
					rate += quick * Math.sin( a ) * h;
					a += rate * h;
					if ( Math.abs( a ) >= LIMIT ) a = Math.sign( a ) * LIMIT;
					f.params.lean = a;
					slider.set( unmap( a ), true );

				},
				draw( f, ctx ) {

					state.lean = f.params.lean;
					bike.pose( state );
					aim( f, 1160, centre );
					body.set( f, bike.root, camera );
					groundBegin( ctx, 0, 0, f.width, f.height );
					chequers( ctx, ground, centre.x, 0, T.floor, 12 );
					groundEnd( ctx, 0, 0, f.width, f.height );
					f.renderScene( scene, camera );

					const c = bike.com, z0 = ( bike.contactRear.z + bike.contactFront.z ) / 2, long = bike.mass * G * 0.55, size = labelSize( 16 );
					const cx = body.x( c.x, c.y, c.z ), cy = body.y( c.x, c.y, c.z ), gx = body.x( c.x, 0, z0 ), gy = body.y( c.x, 0, z0 ), ux = body.x( c.x, 0, c.z );

					// how far to the side of the line of contact the weight pulls
					line( ctx, cx, cy, ux, gy, T.plumb, 1.5, DASH );
					line( ctx, gx, cy - 150 * body.scale, gx, gy, T.plumb, 1.5, DASH );
					ctx.globalAlpha = smoothstep( 1, 8, Math.abs( ux - gx ) );
					line( ctx, gx, gy + 14, ux, gy + 14, P.c0, 4 );
					ctx.globalAlpha = 1;
					force3( ctx, body, c.x, - long, z0, c.x, 0, z0, T.road, 1.15 );
					force3( ctx, body, c.x, c.y, c.z, c.x, c.y - long, c.z, T.weight, 1.15 );
					massMark( ctx, cx, cy, 9, P.ink, P.paper );
					label( ctx, `lean ${ degrees( f.params.lean ) }`, 14, 12 + size / 2, { color: P.c4, size, align: 'left' } );

				}
			} );
			slider = fig.slider( leanEl, 'lean', { label: 'Lean', map: ( t ) => ( 2 * t - 1 ) * RANGE, unmap, format: ( t ) => `${ Math.round( Math.abs( 2 * t - 1 ) * RANGE / DEG ) } degrees to the ${ t < 0.5 ? 'left' : 'right' }`, color: P.c4 } );
			return fig;

		}
	},
	{
		id: 'turn-rider-lean',
		title: 'Leaning without anything to push on',
		text: 'A rider who wants to lean cannot simply do it, because with nothing to push against sideways <span class="naz-c0">the rider</span> can only push against <span class="naz-c3">the bicycle</span>, which then tips the other way and leaves the centre of mass of the two together exactly where it was, above the line the tyres stand on, as the slider shows.',
		controls: [ 'slider' ],
		build( container, shiftEl ) {

			const P = palette(), T = tones( P );
			const { scene, root, camera, ground, aim } = rig( { yaw: Math.PI / 2, pitch: 0.2, drag: false } );
			const bike = new BicycleModel(), state = { distance: 0, crank: 1.02, lean: 0, riderLean: 0 }, body = new Projection(), centre = new Vector3( W / 2, 700, 0 );
			root.add( bike.root );
			const fig = new Figure( container, {
				aspect: 1.2,
				label: 'A rider seen from behind who leans the upper body to one side while the bicycle tips to the other',
				params: { shift: 0.3 },
				draw( f, ctx ) {

					// tip the bicycle until the centre of mass of both stands over the tyres again
					state.riderLean = f.params.shift;
					for ( let i = 0; i < 4; i ++ ) {

						bike.pose( state );
						state.lean -= ( bike.com.z - ( bike.contactRear.z + bike.contactFront.z ) / 2 ) / bike.com.y;

					}

					bike.pose( state );
					aim( f, 1160, centre );
					body.set( f, bike.root, camera );
					groundBegin( ctx, 0, 0, f.width, f.height );
					chequers( ctx, ground, centre.x, 0, T.floor, 12 );
					groundEnd( ctx, 0, 0, f.width, f.height );
					f.renderScene( scene, camera );

					const c = bike.com, r = bike.comRider, b = bike.comBike, z0 = ( bike.contactRear.z + bike.contactFront.z ) / 2;
					const gx = body.x( c.x, 0, z0 ), gy = body.y( c.x, 0, z0 ), right = f.width - Math.max( 86, f.width * 0.2 ), left = Math.max( 86, f.width * 0.2 );
					line( ctx, gx, body.y( c.x, 1750, z0 ), gx, gy, T.plumb, 1.5, DASH );
					const rx = body.x( c.x, r.y, r.z ), ry = body.y( c.x, r.y, r.z ), bx = body.x( c.x, b.y, b.z ), by = body.y( c.x, b.y, b.z ), cx = body.x( c.x, c.y, c.z ), cy = body.y( c.x, c.y, c.z );
					callout( ctx, 'rider', rx, ry, right, ry - 34, P.c0 );
					callout( ctx, 'bicycle', bx, by, right, by + 30, P.c3 );
					callout( ctx, 'both', cx, cy, left, cy - 30, P.text );
					massMark( ctx, rx, ry, 8, P.c0, P.paper );
					massMark( ctx, bx, by, 8, P.c3, P.paper );
					massMark( ctx, cx, cy, 10, P.ink, P.paper );

				}
			} );
			fig.slider( shiftEl, 'shift', { label: 'Lean of the rider\'s body', map: ( t ) => ( 2 * t - 1 ) * 0.42, unmap: ( a ) => ( a / 0.42 + 1 ) / 2, format: ( t ) => `${ Math.round( Math.abs( 2 * t - 1 ) * 0.42 / DEG ) } degrees to the ${ t < 0.5 ? 'left' : 'right' }`, color: P.c0 } );
			return fig;

		}
	},
	{
		id: 'turn-bars',
		title: 'Steering the wheels out from under the rider',
		text: 'What a rider can do is move the line the tyres stand on, and to lean to the right the bar is first turned a little to the left, which is called countersteering, so that <span class="naz-c0">the front tyre</span> and after it <span class="naz-c1">the rear one</span> roll out to the left while <span class="naz-c4">the centre of mass</span> carries straight on and so finds itself to the right of them, and only once the bicycle has tipped far enough does the bar swing round to the right to catch it, all of which the slider takes you through at a third of its true speed.',
		controls: [ 'slider' ],
		build( container, timeEl ) {

			return rideFigure( container, timeEl, {
				ride: turnRide, ridden: true, from: 0.8, to: 2.9, pace: 0.33,
				view: { yaw: Math.PI / 2, pitch: 0.95, half: 1250, height: 520, ahead: 560, reach: 8 },
				forces: 0,
				captions: [[ - 1, 1.05, 'riding straight ahead' ], [ 1.05, 1.32, 'the bar turns to the left' ], [ 1.32, 1.64, 'the tyres roll out from under the rider' ], [ 1.64, 4, 'the bar swings right to hold the lean' ]],
				label: 'A rider seen from behind and above who starts a turn to the right by steering briefly to the left, with the tracks of both tyres on the road'
			} );

		}
	},
	{
		id: 'turn-slip',
		title: 'How a tyre pushes sideways',
		text: 'The sideways push comes from the rubber, shown here from above as if the tyre were glass, because a wheel that <span class="naz-c0">points</span> a little to one side of the way it is travelling sets each piece of tread down on the road and then carries on over it at an angle, so that every piece is dragged further to the side the longer it stays down and <span class="naz-c2">pulls the wheel</span> towards the side it points to, until near the back of the patch the load is too light to hold it and <span class="naz-c5">it slides</span>, which is why the force grows with the slip angle at first and then levels off at the limit of grip.',
		controls: [ 'slider' ],
		build( container, slipEl ) {

			const P = palette(), T = tones( P ), N = 34, PITCH = 6, curve = new Float32Array( 49 );
			const stones = new Float32Array( 240 );
			for ( let i = 0; i < 120; i ++ ) {

				stones[ i * 2 ] = hash( i * 3.1 + 0.7 ) * 260 - 130;
				stones[ i * 2 + 1 ] = hash( i * 7.3 + 1.9 ) * 300;

			}

			for ( let i = 0; i < curve.length; i ++ ) curve[ i ] = gripFraction( i / ( curve.length - 1 ) * 14 * DEG );
			let rolled = 0;
			const fig = new Figure( container, {
				aspect: 1.45,
				animated: true,
				label: 'The patch of a tyre on the road seen from above, with the pieces of tread in it dragged sideways, beside a curve of the sideways force against the slip angle',
				params: { slip: 4 * DEG },
				update( f, dt ) {

					rolled += dt * 55;

				},
				draw( f, ctx ) {

					const slip = f.params.slip, size = labelSize( 16 ), small = labelSize( 14 ), left = f.width * 0.5, s = Math.min( left / 118, f.height / 236 );
					const cx = left * 0.5, cy = f.height * 0.5, sa = Math.sin( slip ), ca = Math.cos( slip ), tx = sa, ty = - ca, nx = ca, ny = sa;

					// the road, sliding straight back under the wheel
					ctx.save();
					ctx.beginPath();
					ctx.rect( 0, 0, left, f.height );
					ctx.clip();
					ctx.fillStyle = T.grain;
					ctx.beginPath();
					for ( let i = 0; i < 120; i ++ ) {

						const x = cx + stones[ i * 2 ] * s, y = cy + ( ( stones[ i * 2 + 1 ] + rolled ) % 300 - 150 ) * s, r = 1 + 1.6 * hash( i * 1.7 );
						ctx.moveTo( x + r, y );
						ctx.arc( x, y, r, 0, TAU );

					}

					ctx.fill();

					// the tyre, and the part of it that is pressed on the road
					const far = 260 * s, half = BICYCLE.tyreRadius * s;
					ctx.beginPath();
					ctx.moveTo( cx + tx * far - nx * half, cy + ty * far - ny * half );
					ctx.lineTo( cx + tx * far + nx * half, cy + ty * far + ny * half );
					ctx.lineTo( cx - tx * far + nx * half, cy - ty * far + ny * half );
					ctx.lineTo( cx - tx * far - nx * half, cy - ty * far - ny * half );
					ctx.closePath();
					ctx.fillStyle = T.glass;
					ctx.fill();
					ctx.strokeStyle = T.plumb;
					ctx.lineWidth = 1.5;
					ctx.stroke();

					// its two sidewalls, and the cuts of the tread going by
					const wall = 0.76 * half, cut = ( rolled * ca ) % 12;
					ctx.strokeStyle = T.wall;
					ctx.lineWidth = 0.36 * half;
					ctx.beginPath();
					for ( let e = - 1; e <= 1; e += 2 ) {

						ctx.moveTo( cx + tx * far + nx * wall * e, cy + ty * far + ny * wall * e );
						ctx.lineTo( cx - tx * far + nx * wall * e, cy - ty * far + ny * wall * e );

					}

					ctx.stroke();
					ctx.strokeStyle = T.hair;
					ctx.lineWidth = 1.2;
					ctx.beginPath();
					for ( let i = - 22; i <= 22; i ++ ) for ( let e = - 1; e <= 1; e += 2 ) {

						const u = ( i * 12 - cut ) * s, in0 = 0.28 * half * e, in1 = 0.56 * half * e;
						ctx.moveTo( cx + tx * u + nx * in0, cy + ty * u + ny * in0 );
						ctx.lineTo( cx + tx * ( u - 4 * s ) + nx * in1, cy + ty * ( u - 4 * s ) + ny * in1 );

					}

					ctx.stroke();
					ctx.beginPath();
					ctx.ellipse( cx, cy, PATCH * s, 8.5 * s, Math.atan2( ty, tx ), 0, TAU );
					ctx.fillStyle = T.press;
					ctx.fill();
					ctx.strokeStyle = T.faint;
					ctx.setLineDash( DASH );
					ctx.stroke();
					ctx.setLineDash( SOLID );

					// pieces of tread: each lands on the centre line and stays where it landed until it lets go
					const D = PATCH * SLIDING / 2, tan = Math.tan( slip ), shift = ( rolled * ca ) % PITCH;
					let sum = 0, moment = 0;
					for ( let i = 0; i < N; i ++ ) {

						const u = ( i - N / 2 ) * PITCH + PITCH - shift, into = PATCH - u, down = Math.abs( u ) < PATCH;
						const hold = down ? D * into * ( 2 * PATCH - into ) / ( PATCH * PATCH ) : 0, drag = down ? Math.min( into * tan, hold ) : 0, slides = down && into * tan > hold && drag > 0.2;
						const x0 = cx + tx * u * s, y0 = cy + ty * u * s, x1 = x0 + nx * drag * s, y1 = y0 + ny * drag * s;
						sum += drag;
						moment += drag * u;
						if ( drag > 0.05 ) line( ctx, x0, y0, x1, y1, slides ? P.c5 : P.c2, 2.5 );
						circle( ctx, x0, y0, 1.5, T.faint );
						circle( ctx, x1, y1, down ? 3.2 : 2.4, down ? ( slides ? P.c5 : P.ink ) : T.hair );

					}

					ctx.restore();

					// which way the wheel travels, which way it points and the push that comes of the difference
					const fraction = gripFraction( slip ), newtons = fraction * GRIP, at = sum > 0 ? moment / sum : 0, reach = 24 + 50 * fraction;
					const px = cx + ( tx * at + nx * 17 ) * s, py = cy + ( ty * at + ny * 17 ) * s;
					force( ctx, px, py, px + nx * reach * s * 0.9, py + ny * reach * s * 0.9, T.side, 1.1 * smoothstep( 0, 0.1, fraction ) );
					force( ctx, cx, cy + 92 * s, cx, cy + 56 * s, T.travel );
					force( ctx, cx + tx * 56 * s, cy + ty * 56 * s, cx + tx * 92 * s, cy + ty * 92 * s, T.steer );
					line( ctx, cx, cy - 56 * s, cx, cy - 92 * s, T.faint, 1.5, DASH );
					label( ctx, 'travel', cx + 10, cy + 84 * s, { color: P.muted, size: small, align: 'left' } );
					label( ctx, `${ ( slip / DEG ).toFixed( 1 ) }°`, cx + tx * 92 * s + 12, cy - 84 * s, { color: P.c0, size, align: 'left' } );
					label( ctx, `${ Math.round( newtons / 10 ) * 10 } N`, Math.min( left - 4, px + nx * reach * s * 0.9 + 6 ), py + ny * reach * s * 0.9 + small * 1.1, { color: P.c2, size, align: 'right', alpha: smoothstep( 0.02, 0.12, fraction ) } );

					// the force against the slip angle
					const x0 = left + Math.max( 34, f.width * 0.08 ), x1 = f.width - 14, y0 = f.height - 14 - small * 2.5, y1 = 16 + small * 1.5, top = y0 - ( y0 - y1 ) / 1.08;
					line( ctx, x0, y0, x1, y0, T.faint, 1.5 );
					line( ctx, x0, y0, x0, y1, T.faint, 1.5 );
					line( ctx, x0, top, x1, top, P.c5, 1.5, DASH );
					label( ctx, 'limit of grip', x1, top - small * 0.8, { color: P.c5, size: small, align: 'right' } );
					ctx.beginPath();
					for ( let i = 0; i < curve.length; i ++ ) {

						const x = x0 + ( x1 - x0 ) * i / ( curve.length - 1 ), y = y0 - ( y0 - top ) * curve[ i ];
						if ( i === 0 ) ctx.moveTo( x, y );
						else ctx.lineTo( x, y );

					}

					ctx.strokeStyle = P.c2;
					ctx.lineWidth = 2.5;
					ctx.stroke();
					const mx = x0 + ( x1 - x0 ) * slip / ( 14 * DEG ), my = y0 - ( y0 - top ) * fraction;
					line( ctx, mx, y0, mx, my, T.guide, 1.5, DASH );
					circle( ctx, mx, my, 5.5, P.c2, P.paper, 2 );
					for ( let a = 0; a <= 10; a += 5 ) label( ctx, `${ a }°`, x0 + ( x1 - x0 ) * a / 14, y0 + small * 0.95, { color: P.muted, size: small, weight: 400 } );
					label( ctx, 'slip angle', ( x0 + x1 ) / 2, y0 + small * 2.1, { color: P.c0, size: small } );
					ctx.save();
					ctx.translate( x0 - small * 0.9, ( y0 + y1 ) / 2 );
					ctx.rotate( - Math.PI / 2 );
					label( ctx, 'sideways force', 0, 0, { color: P.c2, size: small } );
					ctx.restore();

				}
			} );
			fig.slider( slipEl, 'slip', { label: 'Slip angle', map: ( t ) => t * 14 * DEG, unmap: ( a ) => a / ( 14 * DEG ), format: ( t ) => `${ ( t * 14 ).toFixed( 1 ) } degrees`, color: P.c0 } );
			return fig;

		}
	},
	{
		id: 'turn-corner',
		title: 'Leaning into a turn',
		text: 'To go round a bend the bicycle has to be pushed towards the middle of it all the time, by a force that grows with the square of the speed and with the tightness of the bend, and since <span class="naz-c2">that push</span> comes from the road at the bottom of the tyres it would roll an upright bicycle over outwards, so the rider leans in exactly far enough that it and <span class="naz-c3">the road\'s push upwards</span> together aim along the dashed line through the centre of mass, where <span class="naz-c5">the weight</span> pulls down, and nothing is left over to tip the bicycle either way.',
		controls: [ 'slider', 'slider', 'segmented' ],
		build( container, speedEl, radiusEl, viewEl ) {

			const P = palette(), T = tones( P ), VIEWS = [[ Math.PI / 2 - 0.62, 0.36 ], [ Math.PI / 2, 0.16 ], [ Math.PI / 2, Math.PI / 2 ]];
			const { scene, root, camera, orbit, control, ground, aim } = rig( { yaw: VIEWS[ 0 ][ 0 ], pitch: VIEWS[ 0 ][ 1 ] } );
			const bike = new BicycleModel( { colors: GREY } ), state = { distance: 0, lean: 0, steer: 0 }, body = new Projection(), centre = new Vector3();
			const rear = new Track(), front = new Track(), go = { x: 0, z: 0, heading: 0, yawRate: 0 };
			root.add( bike.root );
			let easing = false;
			const fig = new Figure( container, {
				aspect: 1,
				animated: true,
				fixedStep: 1 / 120,
				control,
				label: 'A rider leaning into a steady turn to the right, with the forces of the road on the tyres and the weight',
				params: { speed: 5, radius: 9, view: 0 },
				onParam( f, key ) {

					if ( key === 'view' ) easing = true;

				},
				step( f, h ) {

					// the lean a steady turn of this radius needs at this speed, and the bar turned to match
					const v = f.params.speed, R = f.params.radius, lean = Math.atan( v * v / ( G * R ) ), k = 1 - Math.exp( - h * 3.5 );
					state.lean += ( lean - state.lean ) * k;
					state.steer += ( Math.atan( Math.tan( Math.atan( W / 1000 / R ) ) * Math.cos( state.lean ) / Math.cos( LAMBDA ) ) - state.steer ) * k;
					go.yawRate = v * Math.tan( state.steer ) * Math.cos( LAMBDA ) / Math.cos( state.lean ) / ( W / 1000 );
					go.heading += go.yawRate * h;
					go.x += v * Math.cos( go.heading ) * h * 1000;
					go.z += v * Math.sin( go.heading ) * h * 1000;
					state.distance += v * h * 1000;

				},
				update( f, dt ) {

					if ( orbit.dragging ) easing = false;
					if ( ! easing ) return;
					const to = VIEWS[ f.params.view ], k = 1 - Math.exp( - dt * 6 ), yaw = to[ 0 ] + TAU * Math.round( ( orbit.yaw - to[ 0 ] ) / TAU );
					orbit.setAngles( orbit.yaw + ( yaw - orbit.yaw ) * k, orbit.pitch + ( to[ 1 ] - orbit.pitch ) * k );
					if ( Math.abs( yaw - orbit.yaw ) + Math.abs( to[ 1 ] - orbit.pitch ) < 0.002 ) easing = false;

				},
				draw( f, ctx ) {

					const ch = Math.cos( go.heading ), sh = Math.sin( go.heading ), size = labelSize( 16 );
					bike.root.position.set( go.x, 0, go.z );
					bike.root.rotation.y = - go.heading;
					bike.pose( state );
					const a = bike.contactRear, b = bike.contactFront, c = bike.com;
					rear.add( go.x + a.x * ch - a.z * sh, go.z + a.x * sh + a.z * ch );
					front.add( go.x + b.x * ch - b.z * sh, go.z + b.x * sh + b.z * ch );
					centre.set( go.x + ch * W / 2, 620, go.z + sh * W / 2 );
					aim( f, 1180, centre, go.heading );
					body.set( f, bike.root, camera );
					const wide = Math.max( 2.5, 16 * body.scale );
					groundBegin( ctx, 0, 0, f.width, f.height );
					chequers( ctx, ground, centre.x, centre.z, T.floor, 12 );
					rear.draw( ctx, ground, T.rear, wide );
					front.draw( ctx, ground, T.front, wide );
					groundEnd( ctx, 0, 0, f.width, f.height );
					f.renderScene( scene, camera );

					// the road's push on each tyre, upwards and towards the middle of the bend, and the weight
					const mm = 0.8, share = clamp( c.x / ( b.x - a.x ), 0, 1 ), up = bike.mass * G * mm, sideways = bike.mass * f.params.speed * go.yawRate * mm;
					const zc = a.z + ( b.z - a.z ) * share, lx = c.x, ly = c.y * 1.42, lz = zc + ( c.z - zc ) * 1.42;
					line( ctx, body.x( lx, 0, zc ), body.y( lx, 0, zc ), body.x( lx, ly, lz ), body.y( lx, ly, lz ), T.plumb, 1.5, DASH );
					force3( ctx, body, a.x, - up * ( 1 - share ), a.z, a.x, 0, a.z, T.road );
					force3( ctx, body, b.x, - up * share, b.z, b.x, 0, b.z, T.road );
					force3( ctx, body, a.x, 0, a.z - sideways * ( 1 - share ), a.x, 0, a.z, T.side );
					force3( ctx, body, b.x, 0, b.z - sideways * share, b.x, 0, b.z, T.side );
					force3( ctx, body, c.x, c.y, c.z, c.x, c.y - up, c.z, T.weight );
					massMark( ctx, body.x( c.x, c.y, c.z ), body.y( c.x, c.y, c.z ), 9, P.ink, P.paper );
					label( ctx, `${ Math.round( f.params.speed * 3.6 ) } km/h   radius ${ f.params.radius.toFixed( 0 ) } m   lean ${ Math.round( state.lean / DEG ) }°`, f.width / 2, 12 + size / 2, { color: P.text, size } );

				}
			} );
			fig.slider( speedEl, 'speed', { label: 'Speed', map: ( t ) => 2 + 4 * t, unmap: ( v ) => ( v - 2 ) / 4, format: ( t ) => `${ Math.round( ( 2 + 4 * t ) * 3.6 ) } km/h`, color: P.c2 } );
			fig.slider( radiusEl, 'radius', { label: 'Radius of the bend', map: ( t ) => 4.5 + 15.5 * t, unmap: ( r ) => ( r - 4.5 ) / 15.5, format: ( t ) => `${ ( 4.5 + 15.5 * t ).toFixed( 0 ) } metres`, color: P.c0 } );
			fig.segmented( viewEl, 'view', [ 'From the side', 'From behind', 'From above' ], { label: 'View' } );
			return fig;

		}
	},
	{
		id: 'turn-circle',
		title: 'The circle a turned wheel makes',
		text: 'How tight the bend is follows from the bar alone, because a wheel can only roll the way it points, so each wheel must travel square to the line of its own axle, and the only way both can do so at once is for the bicycle to go round the point where those two lines cross, which the slider moves by turning <span class="naz-c0">the front wheel</span>, and you can see that <span class="naz-c1">the rear wheel</span> always takes the tighter circle of the two.',
		controls: [ 'slider' ],
		build( container, angleEl ) {

			const P = palette(), T = tones( P ), HALF = 1500, SPEED = 1.3;
			const { scene, root, camera, ground, aim } = rig( { yaw: Math.PI / 2, pitch: Math.PI / 2, drag: false } );
			const bike = new BicycleModel( { colors: GREY } ), state = { distance: 0, lean: 0, steer: 0 }, body = new Projection(), centre = new Vector3();
			root.add( bike.root );
			let heading = 0, radius = 2;
			const fig = new Figure( container, {
				aspect: 1.5,
				animated: true,
				label: 'A bicycle seen from above going round a circle, with the lines of its two axles meeting at the centre of the turn',
				params: { angle: 20 * DEG },
				update( f, dt ) {

					heading += SPEED * 1000 / radius * dt;
					state.distance += SPEED * 1000 * dt;

				},
				draw( f, ctx ) {

					const angle = f.params.angle, size = labelSize( 16 ), across = 2 * HALF * f.width / f.height;
					state.steer = Math.atan( Math.tan( angle ) / Math.cos( LAMBDA ) );
					state.lean = Math.atan( SPEED * SPEED * 1000 / ( G * radius ) );
					bike.pose( state );
					const b = bike.contactFront;
					radius = b.z + b.x / Math.tan( angle );

					// the bicycle goes round the centre, and the view goes round with it
					const ch = Math.cos( heading ), sh = Math.sin( heading ), px = radius * sh, pz = radius * ( 1 - ch ), ox = W / 2 + 60, oz = across * 0.29;
					bike.root.position.set( px, 0, pz );
					bike.root.rotation.y = - heading;
					centre.set( px + ox * ch - oz * sh, 0, pz + ox * sh + oz * ch );
					aim( f, HALF, centre, heading );
					body.set( f, bike.root, camera );
					const s = body.scale, x0 = body.x( 0, 0, 0 ), y0 = body.y( 0, 0, 0 ), x1 = body.x( b.x, 0, b.z ), y1 = body.y( b.x, 0, b.z ), cx = body.x( 0, 0, radius ), cy = y0, wide = Math.max( 2.5, 16 * s );
					groundBegin( ctx, 0, 0, f.width, f.height );
					chequers( ctx, ground, centre.x, centre.z, T.floor, 9 );
					circle( ctx, cx, cy, radius * s, null, T.rear, wide );
					circle( ctx, cx, cy, Math.hypot( b.x, radius - b.z ) * s, null, T.front, wide );
					groundEnd( ctx, 0, 0, f.width, f.height );

					// the lines of the two axles, as far as the point they meet at
					const edge = f.width + 40, far = Math.min( cx, edge ), k = ( far - x1 ) / ( cx - x1 );
					line( ctx, x0, y0, far, y0, P.c1, 2, DASH );
					line( ctx, x1, y1, far, y1 + ( cy - y1 ) * k, P.c0, 2, DASH );
					f.renderScene( scene, camera );

					// the angle of the front wheel, which is also the angle between the two lines
					const r = 0.62 * W * s;
					line( ctx, x1, y1, x1, y1 - r * 1.25, T.faint, 1.5, DASH );
					line( ctx, x1, y1, x1 + Math.sin( angle ) * r * 1.25, y1 - Math.cos( angle ) * r * 1.25, P.c0, 2 );
					ctx.beginPath();
					ctx.arc( x1, y1, r, - Math.PI / 2, - Math.PI / 2 + angle );
					ctx.strokeStyle = P.c0;
					ctx.lineWidth = 3;
					ctx.stroke();
					label( ctx, `${ Math.round( angle / DEG ) }°`, x1 + Math.sin( angle / 2 ) * ( r + size * 1.3 ), y1 - Math.cos( angle / 2 ) * ( r + size * 1.3 ) + size * 0.3, { color: P.c0, size } );
					if ( cx < f.width - 10 ) {

						ctx.beginPath();
						ctx.arc( cx, cy, Math.min( r * 0.75, ( cx - x1 ) * 0.5 ), Math.PI - angle, Math.PI );
						ctx.stroke();
						circle( ctx, cx, cy, 5, P.ink, P.paper, 2 );

					}

					const lx = clamp( ( x0 + Math.min( cx, f.width ) ) / 2 + size, x0 + size * 6.5, f.width - size * 4 );
					label( ctx, `radius ${ ( radius / 1000 ).toFixed( 1 ) } m`, lx, y0 + size * 1.1, { color: P.c1, size } );

				}
			} );
			fig.slider( angleEl, 'angle', { label: 'Angle of the front wheel', map: ( t ) => ( 6 + 34 * t ) * DEG, unmap: ( a ) => ( a / DEG - 6 ) / 34, format: ( t ) => `${ Math.round( 6 + 34 * t ) } degrees`, color: P.c0 } );
			return fig;

		}
	},
	{
		id: 'turn-entry',
		title: 'Into a bend and out of it',
		text: 'Put together, a whole bend goes like this, with <span class="naz-c0">the angle of the bar</span> and <span class="naz-c4">the lean</span> drawn underneath, and the bar is turned away from the bend for a moment to tip the bicycle in, then towards it to hold a steady lean, and at the end a little further into the bend than the lean needs, so that the tyres run back under the centre of mass and stand the bicycle up, with <span class="naz-c2">the sideways push of the road</span> on each tyre following the lean all the way, which makes the bar the only control the rider ever uses and the lean its consequence.',
		controls: [ 'slider' ],
		build( container, timeEl ) {

			return rideFigure( container, timeEl, {
				ride: turnRide, ridden: true, from: 0.4, to: 8.2, pace: 0.8,
				view: { yaw: Math.PI / 2 - 0.5, pitch: 0.62, half: 1330, height: 560, ahead: 520, reach: 11, follow: true },
				forces: 1.6,
				captions: [[ - 1, 1.05, 'straight ahead' ], [ 1.05, 1.9, 'tipping into the bend' ], [ 1.9, 5.4, 'a steady turn' ], [ 5.4, 6.6, 'steering further in to stand up' ], [ 6.6, 9, 'straight again' ]],
				label: 'A rider going into a bend to the right and out of it again, with the lean and the steering angle plotted against time'
			} );

		}
	},
	{
		id: 'turn-self',
		title: 'A bicycle that steers itself',
		text: 'Nothing in that needs a rider, because a bicycle rolling along with nobody on it does the same by itself, and when it is shoved over to one side <span class="naz-c0">its front wheel turns</span> towards the side it is <span class="naz-c4">falling to</span>, the tyres run back underneath the centre of mass and the bicycle stands up again on a slightly different heading, after a wobble or two that dies away.',
		controls: [ 'slider' ],
		build( container, timeEl ) {

			return rideFigure( container, timeEl, {
				ride: shovedRide, ridden: false, from: 0.2, to: 5, pace: 0.6,
				view: { yaw: Math.PI / 2 - 0.42, pitch: 0.6, half: 1020, height: 420, ahead: 560, reach: 9 },
				forces: 0, shove: [ 0.5, 0.82 ],
				captions: [[ - 1, 0.5, 'rolling along with nobody on it' ], [ 0.5, 0.85, 'a shove to the right' ], [ 0.85, 1.3, 'the front wheel turns into the fall' ], [ 1.3, 2.6, 'the tyres run back under it' ], [ 2.6, 6, 'upright again' ]],
				label: 'A bicycle with no rider that is pushed over to the right while rolling, steers to the right by itself and stands up again'
			} );

		}
	},
	{
		id: 'turn-gyro',
		title: 'The spinning wheel',
		text: 'One of the things that turn the wheel is its own spin, which you can try on a wheel held by its axle and free to swing any way, because while a wheel at rest simply tips over about <span class="naz-c2">the axis it is twisted about</span>, one that is <span class="naz-c5">spinning</span> answers the same twist by turning about <span class="naz-c3">the third axis</span>, square to both, so that tipping the top of a rolling front wheel to the right swings its front to the right as well.',
		controls: [ 'slider', 'segmented' ],
		build( container, twistEl, spinEl ) {

			const P = palette(), SPIN = 15, INERTIA = 0.12, DRAG = 0.08, MOMENT = 0.085;
			const { scene, root, camera, control, frame } = stage( { euler: [ 0.34, - 0.95, 0 ] } );
			const yaw = new Group(), roll = new Group(), wheel = new Group(), g = wheelGeometry();
			const C = { tyre: '#3D4046', wall: '#CDAA7A', rim: '#C9CDD2', hub: '#D2D2D2', spoke: '#9A9FA6', nipple: '#B4B8BD' };
			wheel.add( part( g.tread, C.tyre ), part( g.wall, C.wall ), part( g.rim, C.rim ), part( g.hub, C.hub ), part( g.spokes, C.spoke ), part( g.nipples, C.nipple ) );
			const rod = ( length, r ) => parts.revolve( [[ 0, - length ], [ r, - length ], [ r, length ], [ 0, length ]], 16 );
			const grip = parts.revolve( [[ 0, 0 ], [ 12, 0 ], [ 15, 3 ], [ 15, 92 ], [ 17, 96 ], [ 17, 102 ], [ 12, 106 ], [ 0, 106 ]], 28 );
			const axle = part( rod( 255, 4.5 ).rotateX( Math.PI / 2 ), STEEL ), red = part( rod( 420, 3.2 ).rotateX( Math.PI / 2 ), P.c5 );
			const right = part( grip.clone().rotateX( Math.PI / 2 ).translate( 0, 0, 150 ), DARK ), left = part( grip.clone().rotateX( - Math.PI / 2 ).translate( 0, 0, - 150 ), DARK );
			const green = part( rod( 460, 3.2 ).rotateZ( Math.PI / 2 ), P.c2 ), blue = part( rod( 460, 3.2 ), P.c3 );
			roll.add( wheel, axle, red, right, left );
			yaw.add( roll, green );
			root.add( yaw, blue );
			const body = new Projection(), turning = new Projection(), c = new Vector3(), ex = new Vector3( 1, 0, 0 ), ey = new Vector3( 0, 1, 0 ), ez = new Vector3( 0, 0, 1 );
			const tones3 = { twist: [ P.c2, shade( P.c2, 0.62 ) ], spin: [ P.c5, shade( P.c5, 0.62 ) ], answer: [ P.c3, shade( P.c3, 0.62 ) ] };
			const s = { roll: 0, rollRate: 0, heading: 0, headingRate: 0, spin: 0, angle: 0, homing: 0 };
			let slider = null;
			const fig = new Figure( container, {
				aspect: 1.1,
				animated: true,
				resettable: true,
				fixedStep: 1 / 240,
				control,
				label: 'A bicycle wheel held by its axle, with the axis it spins about, the axis it is twisted about and the axis it turns about in answer',
				params: { twist: 0, spinning: 1 },
				onParam( f, key ) {

					if ( key === 'spinning' ) s.homing = 1;

				},
				reset() {

					s.roll = s.rollRate = s.heading = s.headingRate = 0;

				},
				step( f, h ) {

					// the spin comes up to speed or dies away, and the twist acts on what spin there is
					s.spin += ( f.params.spinning * SPIN - s.spin ) * ( 1 - Math.exp( - h * 2.2 ) );
					s.angle += s.spin * h;
					if ( s.homing > 0 ) {

						// after a change the wheel is brought back upright before it is let go again
						const k = 1 - Math.exp( - h * 7 );
						s.homing -= h * 1.4;
						s.roll -= ( s.roll - TAU * Math.round( s.roll / TAU ) ) * k;
						s.heading -= ( s.heading - TAU * Math.round( s.heading / TAU ) ) * k;
						s.rollRate = s.headingRate = 0;
						return;

					}

					const H = MOMENT * s.spin, twist = f.params.twist;
					s.rollRate += ( twist - H * s.headingRate - DRAG * s.rollRate ) / INERTIA * h;
					s.headingRate += ( H * s.rollRate - DRAG * s.headingRate ) / INERTIA * h;
					s.roll += s.rollRate * h;
					s.heading += s.headingRate * h;

				},
				update( f, dt ) {

					// the twist is a push that lasts only as long as the slider is held
					if ( ! slider.dragging && f.params.twist !== 0 ) {

						const next = f.params.twist * Math.exp( - dt * 14 );
						slider.set( Math.abs( next ) < 0.004 ? 0.5 : 0.5 + next / 2.4 );

					}

				},
				draw( f, ctx ) {

					yaw.rotation.y = - s.heading;
					roll.rotation.x = s.roll;
					wheel.rotation.z = - s.angle;
					frame( f, 580 );
					f.renderScene( scene, camera );
					body.set( f, root, camera );
					turning.set( f, yaw, camera );
					const twist = f.params.twist, size = labelSize( 16 );

					// the twist about the green axis, the spin about the axle and the turning about the upright axis
					turnArrow( ctx, turning, c.set( 420, 0, 0 ), ey, ez, 62, - 0.6, - 0.6 + twist * 2.6, tones3.twist, 6 );
					label( ctx, 'front', clamp( turning.x( 500, 0, 0 ), 30, f.width - 30 ), clamp( turning.y( 500, 0, 0 ), 44, f.height - 16 ), { color: P.muted, size: labelSize( 14 ) } );
					turnArrow( ctx, body, c.set( 0, 430, 0 ), ez, ex, 62, 0.6, 0.6 + clamp( s.headingRate * 3.2, - 4.4, 4.4 ), tones3.answer, 6 );
					turning.set( f, roll, camera );
					turnArrow( ctx, turning, c.set( 0, 0, 345 ), ey, ex, 46, 2.2, 2.2 + s.spin / SPIN * 3.6, tones3.spin, 5 );
					const held = smoothstep( 0.02, 0.3, Math.abs( twist ) );
					label( ctx, 'hold the slider to one side to twist the wheel', f.width / 2, 12 + size / 2, { color: P.c2, size, alpha: 1 - held } );
					label( ctx, twist > 0 ? 'twisted so that its top tips to the right' : 'twisted so that its top tips to the left', f.width / 2, 12 + size / 2, { color: P.c2, size, alpha: held } );

				}
			} );
			slider = fig.slider( twistEl, 'twist', { label: 'Twist on the wheel', map: ( t ) => ( t - 0.5 ) * 2.4, unmap: ( x ) => 0.5 + x / 2.4, format: ( t ) => `${ Math.abs( ( t - 0.5 ) * 2.4 ).toFixed( 1 ) } newton metres to the ${ t < 0.5 ? 'left' : 'right' }`, color: P.c2 } );
			fig.segmented( spinEl, 'spinning', [ 'Wheel at rest', 'Wheel spinning' ], { label: 'Spin' } );
			return fig;

		}
	},
	{
		id: 'turn-trail',
		title: 'What trail does',
		text: 'The second thing is <span class="naz-c5">the trail</span>, the distance by which the front tyre touches the road behind the point its steering axis aims at, because when the bicycle leans <span class="naz-c3">the road still pushes straight up</span> on the tyre, and a push straight up that acts behind a tilted axis has <span class="naz-c4">a turning effect</span> about it that swings the wheel, which only a weak spring holds straight here, towards the side of the lean, more strongly the longer the trail and not at all when the slider for the fork\'s offset brings the trail to nothing.',
		controls: [ 'slider', 'slider' ],
		build( container, leanEl, offsetEl ) {

			return frontFigure( container, leanEl, offsetEl );

		}
	},
	{
		id: 'turn-weight',
		title: 'The weight ahead of the axis',
		text: 'The third is the weight of everything that turns with the bar, which is <span class="naz-c3">the fork</span>, the stem, the bar and the front wheel, because the centre of mass of those parts lies <span class="naz-c0">a little ahead of the steering axis</span>, so that when the bicycle leans <span class="naz-c5">their weight</span> hangs to one side of the axis and <span class="naz-c4">turns them</span> towards the lean against the same weak spring, like a gate swinging shut on a leaning post.',
		controls: [ 'slider' ],
		build( container, leanEl ) {

			return frontFigure( container, leanEl, null );

		}
	},
	{
		id: 'turn-speed',
		title: 'Fast enough to stay up',
		text: 'Whether these three are enough depends on the speed, as you can find out by sending the bicycle off alone and letting it be shoved every few seconds, because below about 12 km/h <span class="naz-c0">the wheel steers</span> too late and too far and each swing of <span class="naz-c4">the lean</span> is larger than the last until it falls, from there to about 20 km/h it stands up again by itself, as the band on the scale shows, and above that it no longer wobbles but drifts very slowly into a curve, while the buttons take away the effect of the spin, which this bicycle cannot do without at any speed, or the trail, which leaves it only a sliver of speeds to stand in.',
		controls: [ 'slider', 'segmented' ],
		build( container, speedEl, kindEl ) {

			const P = palette(), T = tones( P ), KEEP = 420, DOWN = 1.24, STOP = 0.85;
			const models = [ BARE, bicycleMatrices( bodies( false, { IRyy: 0, IFyy: 0 } ) ), bicycleMatrices( bodies( false, { c: 0, xH: 0.84 } ) ) ], bands = models.map( steadyBand );
			const { scene, root, camera, control, ground, aim } = rig( { yaw: Math.PI / 2 - 0.5, pitch: 0.5 } );
			const bike = new BicycleModel( { rider: false, colors: GREY } ), state = { distance: 0, crank: 1.02, lean: 0, steer: 0 }, body = new Projection(), centre = new Vector3(), view = { width: 1, height: 1 };
			const sim = new Lateral( BARE ), rear = new Track(), front = new Track(), leans = new Float32Array( KEEP ), steers = new Float32Array( KEEP );
			root.add( bike.root );
			const run = { clock: 0, next: 0.9, shove: 0, sign: 1, down: 0, speed: 0, gaze: 0, shown: 1, sampled: 0 };
			function start() {

				sim.reset();
				rear.clear();
				front.clear();
				leans.fill( 0 );
				steers.fill( 0 );
				run.clock = run.shove = run.down = run.gaze = 0;
				run.next = 0.9;
				run.shown = 0;

			}

			const fig = new Figure( container, {
				aspect: 0.95,
				animated: true,
				resettable: true,
				fixedStep: 1 / 240,
				control,
				label: 'A bicycle with no rider rolling along, shoved sideways now and then, which stands up again or falls depending on its speed',
				params: { speed: 16 / 3.6, kind: 0 },
				onParam( f, key, value ) {

					if ( key !== 'kind' ) return;
					sim.m = models[ value ];
					bike.setGeometry( BICYCLE.headAngle, value === 2 ? BICYCLE.wheelRadius * Math.cos( BICYCLE.headAngle ) : BICYCLE.forkOffset );
					start();

				},
				reset: start,
				step( f, h ) {

					run.clock += h;
					if ( run.down > 0 ) {

						// lying on the road: it slides to a stop and is then set going again
						run.down += h;
						run.speed *= Math.exp( - h * 5 );
						sim._travel( h, run.speed );
						if ( run.down > 1.7 ) start();
						return;

					}

					run.speed = f.params.speed;
					if ( run.clock > run.next ) {

						// a shove on the saddle, to one side and then the other
						run.shove = 0.16;
						run.sign = - run.sign;
						run.next = run.clock + 4.5;

					}

					run.shove = Math.max( 0, run.shove - h );
					sim.stepFree( h, run.speed, run.shove > 0 ? 12 * run.sign : 0 );
					if ( Math.abs( sim.steer ) > STOP ) {

						// the bar comes up against the frame
						sim.steer = Math.sign( sim.steer ) * STOP;
						sim.steerRate = 0;

					}

					if ( Math.abs( sim.lean ) > DOWN ) {

						sim.lean = Math.sign( sim.lean ) * DOWN;
						sim.leanRate = sim.steerRate = 0;
						run.down = h;

					}

					run.sampled += h;
					if ( run.sampled >= 1 / 60 ) {

						run.sampled -= 1 / 60;
						leans.copyWithin( 0, 1 );
						steers.copyWithin( 0, 1 );
						leans[ KEEP - 1 ] = sim.lean;
						steers[ KEEP - 1 ] = sim.steer;

					}

				},
				update( f, dt ) {

					// the view turns after the bicycle slowly, so that its swerves can be seen
					run.gaze += ( sim.heading - run.gaze ) * ( 1 - Math.exp( - dt * 0.9 ) );
					const want = run.down > 1.35 ? 0 : 1;
					run.shown += clamp( want - run.shown, - dt * 3.2, dt * 3.2 );

				},
				draw( f, ctx ) {

					const strip = Math.round( clamp( f.height * 0.24, 84, 140 ) ), size = labelSize( 16 ), small = labelSize( 14 ), ch = Math.cos( sim.heading ), sh = Math.sin( sim.heading );
					bike.root.position.set( sim.x * 1000, 0, sim.z * 1000 );
					bike.root.rotation.y = - sim.heading;
					state.lean = sim.lean;
					state.steer = sim.steer;
					state.distance = sim.distance * 1000;
					bike.pose( state );
					view.width = f.width;
					view.height = f.height - strip;
					const a = bike.contactRear, b = bike.contactFront;
					rear.add( sim.x * 1000 + a.x * ch - a.z * sh, sim.z * 1000 + a.x * sh + a.z * ch );
					front.add( sim.x * 1000 + b.x * ch - b.z * sh, sim.z * 1000 + b.x * sh + b.z * ch );
					centre.set( sim.x * 1000 + ch * 520, 400, sim.z * 1000 + sh * 520 );
					aim( view, 1080, centre, run.gaze );
					body.set( view, bike.root, camera );
					const wide = Math.max( 2.5, 16 * body.scale ), shown = smoothstep( 0, 1, run.shown );
					groundBegin( ctx, 0, 0, view.width, view.height );
					chequers( ctx, ground, centre.x, centre.z, T.floor, 10 );
					ctx.globalAlpha = shown;
					rear.draw( ctx, ground, T.rear, wide );
					front.draw( ctx, ground, T.front, wide );
					ctx.globalAlpha = 1;
					groundEnd( ctx, 0, 0, view.width, view.height );
					ctx.globalAlpha = shown;
					f.renderScene( scene, camera, 0, 0, view.width, view.height );
					if ( run.shove > 0 ) {

						const s = bike.saddleTop, k = run.sign;
						force3( ctx, body, s.x, s.y + 40, s.z - k * 420, s.x, s.y + 40, s.z - k * 60, T.push, 1.2 );

					}

					ctx.globalAlpha = 1;

					// the scale of speeds, with the band in which this bicycle stands up by itself
					const x0 = 14, x1 = f.width - 14, y = 20 + small, band = bands[ f.params.kind ], px = ( v ) => x0 + ( x1 - x0 ) * ( v * 3.6 - 4 ) / 26;
					line( ctx, x0, y, x1, y, T.hair, 3 );
					if ( band[ 1 ] > band[ 0 ] ) line( ctx, px( band[ 0 ] ), y, px( band[ 1 ] ), y, P.c2, 7 );
					for ( let k = 5; k <= 30; k += 5 ) label( ctx, `${ k }`, px( k / 3.6 ), y + small * 1.05, { color: P.muted, size: small, weight: 400 } );
					circle( ctx, px( f.params.speed ), y, 6.5, P.ink, P.paper, 2 );
					label( ctx, band[ 1 ] > band[ 0 ] ? 'stands up by itself' : 'no speed at which it stands up by itself', band[ 1 ] > band[ 0 ] ? clamp( px( ( band[ 0 ] + band[ 1 ] ) / 2 ), x0 + small * 5, x1 - small * 5 ) : f.width / 2, y - small * 0.95, { color: P.c2, size: small } );
					label( ctx, 'km/h', x1, y + small * 2.15, { color: P.muted, size: small, weight: 400, align: 'right' } );
					angleStrip( ctx, 62, view.height + size * 1.6, f.width - 124, strip - size * 1.6 - 12, leans, steers, 0, KEEP - 1, KEEP - 1, 0.4, P, T.hair );

				}
			} );
			fig.slider( speedEl, 'speed', { label: 'Speed', map: ( t ) => ( 4 + 26 * t ) / 3.6, unmap: ( v ) => ( v * 3.6 - 4 ) / 26, format: ( t ) => `${ Math.round( 4 + 26 * t ) } km/h`, color: P.c2 } );
			fig.segmented( kindEl, 'kind', [ 'As it is', 'No spin effect', 'No trail' ], { label: 'Bicycle' } );
			return fig;

		}
	}
];
