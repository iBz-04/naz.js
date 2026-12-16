/**
 * A whole piston engine as one object: every part built, placed and named, moved together
 * by a single crank angle, with its castings ready to be shown, hidden or cut open. A figure
 * about any part of an engine starts from an `EngineModel` and switches on what it needs.
 * The module also carries the engine's physics: piston motion, cylinder pressure from a
 * burn model, torque and the speed fluctuation a flywheel smooths out.
 *
 * @module explain/engine
 */

import { Color, Group, Vector3 } from 'naz.js';
import { inkedMesh } from './materials.js';
import { Section } from './section.js';
import { GasVolume, Spray } from './volume.js';
import { getStage } from './Stage.js';
import { palette } from './overlay.js';
import { smoothstep } from './math.js';
import * as parts from './parts.js';

const DEG = Math.PI / 180, TAU = Math.PI * 2;

/** Dimensions of the engine every part builder defaults to, in millimetres and radians. */
export const ENGINE = {
	bore: 86, throw: 43, rod: 142, crown: 36, deck: 221, pitch: 104,
	tilt: 20 * DEG, valveX: 17.5, valveLength: 104, spring: 44, seat: 48, tappet: 106.5, camBase: 15, lift: 9,
	intakePeak: 108 * DEG, exhaustPeak: 612 * DEG, // where in the 720 degree cycle each valve is fully open
	ignition: TAU - 0.4 // the spark, about 23 degrees before the piston tops out on compression
};

/** Names of the four strokes, in the order the cycle angle runs through them. */
export const STROKES = [ 'intake', 'compression', 'power', 'exhaust' ];

const AIR = /*@__PURE__*/ new Color( '#3C8BE0' ), MIXTURE = /*@__PURE__*/ new Color( '#C9A227' ), EMBER = /*@__PURE__*/ new Color( '#E0701F' ), SMOKE = /*@__PURE__*/ new Color( '#4A4A4A' );

/**
 * An inline engine with `cylinders` cylinders. Everything hangs from `root`; call `pose`
 * with the crank angle each frame, then `update` once the root's world matrix is current.
 *
 * The cycle angle of cylinder 0 equals the crank angle: 0 is the top of the intake stroke,
 * 2π the top of compression where it fires, 4π the end of exhaust.
 *
 * @example
 * const engine = new EngineModel( { cylinders: 1 } );
 * scene.add( engine.root );
 * engine.cut( 'across' );
 * // in draw
 * engine.pose( angle, fig.time );
 * engine.root.updateMatrixWorld( true );
 * engine.update();
 */
export class EngineModel {

	/**
	 * @param {Object} [o]
	 * @param {number} [o.cylinders=4]
	 * @param {number} [o.valves] - Valves per cylinder, 2 or 4; defaults to 2 for one cylinder and 4 otherwise.
	 * @param {boolean} [o.castings=true] - Build the crankcase, block and head.
	 * @param {boolean} [o.valveTrain=true] - Build valves, springs, tappets and camshafts.
	 * @param {boolean} [o.timing=true] - Build the pulleys and belt (needs the valve train).
	 * @param {boolean} [o.flywheel] - Defaults to true for more than one cylinder.
	 * @param {boolean} [o.gas=true] - Build the gas volume in each cylinder.
	 * @param {boolean} [o.plugs=true]
	 * @param {boolean} [o.injectors] - Port injectors; defaults to true for one cylinder.
	 * @param {Object} [o.colors] - Overrides for crank, piston, rod, intake, exhaust, cam, pulley, flywheel, belt, steel, dark and iron.
	 */
	constructor( o = {} ) {

		const P = palette(), n = o.cylinders ?? 4, single = n === 1;
		const perCylinder = o.valves ?? ( single ? 2 : 4 );
		const C = Object.assign( { crank: P.c2, piston: P.c0, rod: P.c3, intake: P.c3, exhaust: P.c5, cam: P.c1, pulley: P.c4, flywheel: P.c5, belt: '#59626E', steel: '#D2D2D2', dark: '#6A6A6A', iron: '#C9CDD2' }, o.colors );
		const E = ENGINE, part = ( g, color, opts ) => inkedMesh( g, Object.assign( { color, cap: 'none' }, opts ) );
		const small = getStage().coarsePointer ? { silhouettes: false } : {}; // phones skip the outline pass on the smallest parts
		const want = ( key, fallback = true ) => o[ key ] ?? fallback;

		this.cylinderCount = n;
		this.colors = C;
		this.root = new Group();
		/** Lists of objects by role, for `show`. */
		this.groups = { crank: [], pistons: [], rods: [], valveTrain: [], cams: [], timing: [], flywheel: [], gas: [], plugs: [], injectors: [], castings: [] };
		this.section = new Section( this.root );
		const add = ( group, ...objects ) => {

			for ( const obj of objects ) this.groups[ group ].push( obj );
			return objects[ 0 ];

		};

		// --- castings
		const headG = parts.cylinderHeadGeometry( { cylinders: n, valves: perCylinder, bore: E.bore } );
		this.castings = new Group();
		if ( want( 'castings' ) ) {

			this.crankcase = part( parts.crankcaseGeometry( { cylinders: n } ), C.iron );
			this.block = part( single ? parts.cylinderBarrelGeometry( { bore: E.bore, deck: E.deck } ) : parts.cylinderBlockGeometry( { cylinders: n, bore: E.bore, deck: E.deck } ), C.iron );
			this.head = part( headG, C.iron );
			this.head.position.y = E.deck;
			this.castings.add( this.crankcase, this.block, this.head );
			this.section.add( this.crankcase, { angle: 45, spacing: 9 } ).add( this.block, { angle: - 45, spacing: 9 } ).add( this.head, { angle: 45, spacing: 9 } );
			add( 'castings', this.castings );

		}

		this.root.add( this.castings );

		// --- crankshaft; a single keeps its timing drive behind the cut, so its nose points back
		const shaft = parts.crankshaftGeometry( { cylinders: n, throw: E.throw, flange: ! single } );
		const back = single, end = ( n / 2 ) * E.pitch + 17; // where the last main journal stops
		this.crank = new Group();
		this.crankParts = {};
		for ( const key of [ 'webs', 'mains', 'pins', 'ends' ] ) this.crank.add( this.crankParts[ key ] = part( back ? shaft[ key ].rotateY( Math.PI ) : shaft[ key ], C.crank ) );
		this.root.add( add( 'crank', this.crank ) );
		this.centres = shaft.centres;
		this.timingZ = back ? - 100 : end + 34;

		// --- pistons and rods
		const pistonG = parts.pistonGeometry( { bore: E.bore } ), rodG = parts.connectingRodGeometry( { length: E.rod } );
		const pinG = parts.wristPinGeometry( pistonG.userData.pin ), clipG = parts.circlipGeometry();
		const ringG = pistonG.userData.rings.map( ( r ) => parts.pistonRingGeometry( { bore: E.bore, height: r.height - 0.15 } ) );
		const plugG = want( 'plugs' ) ? parts.sparkPlugGeometry() : null;
		const injectorG = want( 'injectors', single ) ? parts.injectorGeometry() : null;
		// where each cylinder is in the cycle relative to the first: the firing order 1-3-4-2 for a four
		const cycleOf = ( i ) => n === 4 ? [ 0, - 540, - 180, - 360 ][ i ] * DEG : - i * 720 / n * DEG;

		this.cylinders = shaft.centres.map( ( z, i ) => {

			const piston = new Group();
			piston.add( part( pistonG, C.piston ), part( pinG, C.steel ) );
			pistonG.userData.rings.forEach( ( r, k ) => {

				const ring = part( ringG[ k ], C.dark, { silhouettes: false } );
				ring.position.y = r.y;
				ring.rotation.y = 1 + k * 2.1;
				piston.add( ring );

			} );
			for ( const side of [ 1, - 1 ] ) {

				const clip = part( clipG, '#4D4D4D', { silhouettes: false } );
				clip.position.z = side * ( pistonG.userData.pin.half + 0.6 );
				piston.add( clip );

			}

			const rod = new Group();
			rod.add( part( rodG.rod, C.rod ), part( rodG.cap, C.rod ), part( rodG.bolts, C.dark ) );
			piston.position.z = rod.position.z = z;
			this.root.add( add( 'pistons', piston ), add( 'rods', rod ) );
			const cylinder = { piston, rod, z, phase: shaft.phases[ i ], cycle: cycleOf( i ), gas: null, plug: null, injector: null, spray: null };

			if ( plugG ) {

				cylinder.plug = new Group();
				cylinder.plug.add( part( plugG.shell, C.steel ), part( plugG.insulator, '#F4F4F4' ), part( plugG.electrode, C.dark ) );
				cylinder.plug.position.set( 0, E.deck + 14, z );
				this.root.add( add( 'plugs', cylinder.plug ) );

			}

			if ( want( 'gas' ) ) {

				cylinder.gas = new GasVolume( { radius: E.bore / 2 - 0.3, cut: this.section.plane } );
				cylinder.gas.position.z = z;
				this.root.add( add( 'gas', cylinder.gas ) );

			}

			if ( injectorG ) {

				// a port injector aimed at the back of the intake valve
				cylinder.injector = new Group();
				cylinder.injector.add( part( injectorG.body, C.steel ), part( injectorG.coil, '#3B4048' ) );
				cylinder.injector.position.set( 58, E.deck + 40, z + ( perCylinder === 4 ? 18 : 0 ) );
				cylinder.injector.rotation.z = - 62 * DEG;
				cylinder.spray = new Spray( { reach: 40, spread: 8 } );
				cylinder.injector.add( cylinder.spray );
				this.root.add( add( 'injectors', cylinder.injector ) );

			}

			return cylinder;

		} );

		// --- valve train
		const vx = headG.userData.valve.x, vy = headG.userData.valve.y;
		this.camX = headG.userData.cam.x;
		this.camY = E.deck + headG.userData.cam.y;
		this.valves = [];
		this.cams = [];
		this.belts = [];
		if ( want( 'valveTrain' ) ) {

			const valveG = [ parts.valveGeometry( { head: 16.5, length: E.valveLength } ), parts.valveGeometry( { head: 14.5, length: E.valveLength } ) ];
			const springG = parts.springGeometry( { length: E.spring } ), retainerG = parts.retainerGeometry(), tappetG = parts.tappetGeometry();
			const offsets = perCylinder === 4 ? [ - 18, 18 ] : [ 0 ];
			this.cylinders.forEach( ( c, i ) => {

				for ( const dz of offsets ) for ( const side of [ 1, - 1 ] ) {

					const exhaust = side < 0, color = exhaust ? C.exhaust : C.intake;
					const axis = new Group();
					axis.position.set( side * vx, E.deck + vy, c.z + dz );
					axis.rotation.z = - side * E.tilt; // stems lean outwards, intake to +X
					const valve = part( valveG[ exhaust ? 1 : 0 ], color );
					const spring = part( springG, C.steel, { threshold: 80 } );
					const retainer = part( retainerG, color, small );
					const tappet = part( tappetG, C.steel, small );
					spring.position.y = E.seat;
					axis.add( valve, spring, retainer, tappet );
					this.root.add( add( 'valveTrain', axis ) );
					this.valves.push( { axis, valve, spring, retainer, tappet, cylinder: i, exhaust, peak: exhaust ? E.exhaustPeak : E.intakePeak } );

				}

			} );

			// camshafts: each lobe's nose is set so that it meets its tappet at that valve's peak
			const timing = want( 'timing' );
			const span = back ? [ this.timingZ - 12, 62 ] : [ shaft.centres[ 0 ] - 62, this.timingZ + 6 ];
			for ( const side of [ 1, - 1 ] ) {

				const centres = [], noses = [];
				this.cylinders.forEach( ( c ) => {

					for ( const dz of offsets ) {

						centres.push( c.z + dz );
						noses.push( ( side > 0 ? 160 : 200 ) * DEG - ( ( side > 0 ? E.intakePeak : E.exhaustPeak ) - c.cycle ) / 2 );

					}

				} );
				const g = parts.camshaftGeometry( { centres, noses, base: E.camBase, span } );
				const cam = new Group();
				cam.add( part( g.shaft, C.cam ), part( g.lobes, C.cam ) );
				if ( timing ) {

					const pulley = part( parts.timingPulleyGeometry( { teeth: 40 } ), C.pulley );
					pulley.position.z = this.timingZ;
					cam.add( pulley );
					add( 'timing', pulley );

				}

				cam.position.set( side * this.camX, this.camY, 0 );
				this.root.add( add( 'cams', cam ) );
				this.cams.push( cam );

			}

			if ( timing ) {

				const pulley = part( parts.timingPulleyGeometry( { teeth: 20, bore: 12 } ), C.pulley );
				pulley.position.z = this.timingZ;
				this.crank.add( add( 'timing', pulley ) );
				// the belt's teeth repeat every pitch, so a few prebuilt phases of one pitch animate it
				const path = parts.beltPath( [ { x: 0, y: 0, r: 20 }, { x: this.camX, y: this.camY, r: 40 }, { x: - this.camX, y: this.camY, r: 40 } ] );
				this.beltPitch = path.length / Math.round( path.length / TAU );
				for ( let i = 0; i < 8; i ++ ) {

					const belt = part( parts.beltGeometry( path, { shift: i / 8 * this.beltPitch } ), C.belt, { threshold: 50 } );
					belt.position.z = this.timingZ;
					belt.visible = false;
					this.root.add( belt );
					this.belts.push( belt );

				}

			}

		}

		if ( want( 'flywheel', ! single ) ) {

			this.flywheel = part( parts.flywheelGeometry(), C.flywheel );
			this.flywheel.position.z = - ( end + 13 + 11 );
			this.crank.add( add( 'flywheel', this.flywheel ) );

		}

		this.beltShown = true;
		this.angle = 0;
		/** Middle of the engine and half its height, for framing a camera. */
		this.centre = new Vector3( 0, single ? 143 : 150, single ? - 20 : 12 );
		this.extent = single ? 272 : 330;
		this._k = {};

	}

	/**
	 * Shows or hides groups of parts by name: crank, pistons, rods, valveTrain, cams, timing,
	 * flywheel, gas, plugs, injectors, castings.
	 *
	 * @param {Object<string, boolean>} flags
	 * @return {EngineModel}
	 */
	show( flags ) {

		for ( const key of Object.keys( flags ) ) {

			if ( key === 'timing' ) this.beltShown = flags[ key ];
			for ( const obj of this.groups[ key ] ) obj.visible = flags[ key ];

		}

		return this;

	}

	/**
	 * Cuts the castings and the gas open.
	 *
	 * @param {'none'|'across'|'along'} mode - Across one cylinder's centre line, or along the crankshaft.
	 * @param {number} [cylinder] - For 'across': which cylinder; defaults to the last.
	 * @return {EngineModel}
	 */
	cut( mode, cylinder = this.cylinderCount - 1 ) {

		this.section.enabled = mode !== 'none';
		if ( mode === 'along' ) {

			this.section.local.normal.set( 1, 0, 0 );
			this.section.local.constant = 0;

		} else {

			this.section.local.normal.set( 0, 0, - 1 );
			this.section.local.constant = this.centres[ cylinder ];

		}

		return this;

	}

	/** The cycle angle of a cylinder, 0 to 4π, for the current crank angle. */
	cycle( cylinder = 0 ) {

		const full = TAU * 2;
		return ( ( this.angle + this.cylinders[ cylinder ].cycle ) % full + full ) % full;

	}

	/** Index into `STROKES` of the stroke a cylinder is on. */
	stroke( cylinder = 0 ) {

		return Math.floor( this.cycle( cylinder ) / Math.PI ) % 4;

	}

	/**
	 * Moves every part to the crank angle `theta`.
	 *
	 * @param {number} theta - Radians; two turns make one four-stroke cycle.
	 * @param {number} [time=0] - Seconds, to keep the gas moving.
	 * @return {EngineModel}
	 */
	pose( theta, time = 0 ) {

		const E = ENGINE, k = this._k;
		this.angle = theta;
		this.crank.rotation.z = theta;
		this.cylinders.forEach( ( c, i ) => {

			parts.crankSlider( theta + c.phase, E.throw, E.rod, k );
			c.piston.position.y = k.pin;
			c.rod.position.x = k.x;
			c.rod.position.y = k.y;
			c.rod.rotation.z = k.lean;
			const cycle = this.cycle( i );
			if ( c.gas ) breathe( c.gas, cycle, k.pin + E.crown, time );
			if ( c.spray ) c.spray.progress = ( cycle / Math.PI - 0.2 ) / 0.5 * 1.5; // fuel goes in while the intake valve is open

		} );

		for ( const cam of this.cams ) cam.rotation.z = theta / 2;
		for ( const v of this.valves ) {

			const lift = parts.camLift( ( theta + this.cylinders[ v.cylinder ].cycle - v.peak ) / 2, E.camBase, E.lift );
			v.lift = lift;
			v.valve.position.y = - lift;
			v.retainer.position.y = E.seat + E.spring - lift;
			v.tappet.position.y = E.tappet - lift;
			v.spring.scale.y = ( E.spring - lift ) / E.spring;

		}

		if ( this.belts.length > 0 ) {

			// the belt moves at the crank pulley's rim speed
			const travel = ( ( theta * 20 / this.beltPitch ) % 1 + 1 ) % 1, shown = Math.floor( travel * this.belts.length ) % this.belts.length;
			for ( let i = 0; i < this.belts.length; i ++ ) this.belts[ i ].visible = this.beltShown && i === shown;

		}

		return this;

	}

	/** Moves the cut with the model. Call after the root's world matrix is up to date. */
	update() {

		this.section.update();

	}

	/**
	 * Turns and centres the root for a camera looking down -Z at the origin.
	 *
	 * @param {Quaternion} quaternion - Usually an ArcBall's.
	 * @param {Vector3} [centre] - Point of the engine to hold on the origin; defaults to its middle.
	 * @return {EngineModel}
	 */
	place( quaternion, centre = this.centre ) {

		const root = this.root;
		root.quaternion.copy( quaternion );
		root.position.set( 0, 0, 0 );
		root.updateMatrixWorld( true );
		root.position.copy( root.localToWorld( _v.copy( centre ) ) ).negate();
		root.updateMatrixWorld( true );
		this.update();
		return this;

	}

}

const _v = /*@__PURE__*/ new Vector3();

/**
 * Sets a cylinder's gas for a point in its four-stroke cycle: air drawn in, mixture
 * thickening as it is squeezed, a flame front that spreads from the plug, and smoke pushed out.
 *
 * @param {GasVolume} gas
 * @param {number} cycle - Cycle angle, 0 to 4π.
 * @param {number} crown - Height of the piston crown above the crank axis.
 * @param {number} [time=0]
 */
export function breathe( gas, cycle, crown, time = 0 ) {

	const E = ENGINE, stroke = cycle / Math.PI, s = stroke % 1;
	gas.position.y = crown;
	gas.height = E.deck + E.bore / 2 * Math.tan( E.tilt ) - crown; // up to the ridge of the pent roof
	gas.flameCentre.set( 0, E.deck + 12 - crown, 0 );
	gas.burnt.copy( SMOKE );
	let density, flame = - 100, heat = 0;
	if ( stroke < 1 ) {

		gas.charge.copy( AIR ).lerp( MIXTURE, 0.55 * smoothstep( 0.25, 0.9, s ) );
		density = 0.006 + 0.008 * s;

	} else if ( stroke < 2 ) {

		gas.charge.copy( AIR ).lerp( MIXTURE, 0.55 + 0.45 * smoothstep( 0, 0.5, s ) );
		density = 0.014 + 0.03 * s * s;

	} else if ( stroke < 3 ) {

		gas.charge.copy( MIXTURE );
		gas.burnt.copy( EMBER ).lerp( SMOKE, smoothstep( 0.25, 0.95, s ) ); // the burnt gas cools as it expands
		density = 0.034 - 0.02 * smoothstep( 0, 0.9, s );

	} else {

		gas.charge.copy( SMOKE );
		density = 0.01 * ( 1 - smoothstep( 0.1, 0.95, s ) ) + 0.0015;

	}

	if ( cycle > E.ignition && stroke < 3 ) {

		const burn = ( cycle - E.ignition ) / 1.5;
		flame = 4 + 170 * burn * burn;
		heat = 1 - smoothstep( TAU + 0.9, Math.PI * 3, cycle );

	} else if ( stroke >= 3 ) flame = 1e4;

	gas.set( density, flame, heat, time );

}

// --- physics -------------------------------------------------------------------

/**
 * Height of the wrist pin above the crank axis and its first two derivatives with respect
 * to crank angle, exactly. Multiply the first by the crank speed for the piston's velocity
 * and the second by its square for the acceleration at steady speed.
 *
 * @param {number} theta - Crank angle from top dead centre, radians.
 * @param {number} [r=ENGINE.throw]
 * @param {number} [l=ENGINE.rod]
 * @param {Object} [out]
 * @return {{x: number, v: number, a: number}}
 */
export function pistonMotion( theta, r = ENGINE.throw, l = ENGINE.rod, out = {} ) {

	const s = Math.sin( theta ), c = Math.cos( theta ), q = Math.sqrt( l * l - r * r * s * s );
	out.x = r * c + q;
	out.v = - r * s - r * r * s * c / q;
	out.a = - r * c - r * r * ( c * c - s * s ) / q - r * r * r * r * s * s * c * c / ( q * q * q );
	return out;

}

/**
 * Pressure in one cylinder through the four strokes, in bar absolute, one sample per degree
 * of the 720 degree cycle. Compression and expansion follow the gas law for the changing
 * volume, and combustion releases its heat along a Wiebe curve from the spark onwards.
 *
 * @param {Object} [o]
 * @param {number} [o.compression=10] - Compression ratio.
 * @param {number} [o.heat=22] - Heat released, as a multiple of the charge's pressure times volume at intake closing.
 * @param {number} [o.burn=55] - Burn duration in degrees.
 * @param {number} [o.spark=337] - Cycle angle of the spark in degrees.
 * @return {Float32Array} 721 samples; the last repeats the first.
 */
export function pressureCycle( { compression = 10, heat = 22, burn = 55, spark = 337 } = {} ) {

	const r = ENGINE.throw, l = ENGINE.rod, area = Math.PI * ENGINE.bore * ENGINE.bore / 4;
	const swept = area * 2 * r, clearance = swept / ( compression - 1 ), k = {};
	const volume = ( deg ) => clearance + area * ( r + l - pistonMotion( deg * DEG, r, l, k ).x );
	const p = new Float32Array( 721 ), intakeCloses = 215, exhaustOpens = 500, gamma = 1.3;

	for ( let d = 0; d <= intakeCloses; d ++ ) p[ d ] = 0.97 - 0.09 * Math.sin( Math.PI * Math.min( d, 180 ) / 180 ); // drawn in slightly below the air outside
	const charge = p[ intakeCloses ] * volume( intakeCloses );
	const wiebe = ( d ) => d <= spark ? 0 : 1 - Math.exp( - 5 * Math.pow( Math.min( 1, ( d - spark ) / burn ), 3 ) );
	for ( let d = intakeCloses; d < exhaustOpens; d ++ ) {

		// first law for a closed charge over one degree: heat in, work out
		const v0 = volume( d ), v1 = volume( d + 1 ), vm = ( v0 + v1 ) / 2;
		const dq = heat * charge * ( wiebe( d + 1 ) - wiebe( d ) );
		p[ d + 1 ] = p[ d ] + ( ( gamma - 1 ) * dq - gamma * p[ d ] * ( v1 - v0 ) ) / vm;

	}

	for ( let d = exhaustOpens; d < 720; d ++ ) p[ d + 1 ] = 1.06 + ( p[ d ] - 1.06 ) * 0.93; // blowdown, then pushed out just above the air outside
	p[ 720 ] = p[ 0 ];
	for ( let d = 700; d < 720; d ++ ) p[ d ] += ( p[ 0 ] - p[ d ] ) * ( d - 700 ) / 20; // valve overlap blends exhaust into intake
	return p;

}

/**
 * Linear lookup in a per-degree table such as `pressureCycle` returns.
 *
 * @param {ArrayLike<number>} table
 * @param {number} cycle
 * @return {number}
 */
export function atCycle( table, cycle ) {

	const d = ( ( cycle / DEG ) % 720 + 720 ) % 720, i = Math.floor( d );
	return table[ i ] + ( table[ i + 1 ] - table[ i ] ) * ( d - i );

}

/**
 * Torque on the crankshaft from one cylinder, in newton metres, by the principle of virtual
 * work: the force down on the piston times the distance it moves per radian of crank.
 *
 * @param {number} cycle - Cycle angle, radians.
 * @param {Float32Array} pressure - Table from `pressureCycle`.
 * @param {Object} [o]
 * @param {number} [o.speed=0] - Crank speed in rad/s; above zero adds the inertia of the reciprocating mass.
 * @param {number} [o.mass=0.55] - Piston, pin and the rod's upper part, kg.
 * @param {boolean} [o.gas=true] - Include the gas force.
 * @return {number}
 */
export function cylinderTorque( cycle, pressure, { speed = 0, mass = 0.55, gas = true } = {} ) {

	const m = pistonMotion( cycle, ENGINE.throw / 1000, ENGINE.rod / 1000, _m ); // metres
	const area = Math.PI * ENGINE.bore * ENGINE.bore / 4 * 1e-6;
	const push = gas ? ( atCycle( pressure, cycle ) - 1 ) * 1e5 * area : 0; // against the air under the piston
	return - ( push + mass * speed * speed * m.a ) * m.v;

}

const _m = {};

/**
 * Torque of a whole engine and how its speed wavers through one cycle for a given flywheel.
 * With torque T(θ) and a steady load equal to its mean, ω² changes by twice the area under
 * T minus the mean, divided by the moment of inertia.
 *
 * @param {Float32Array} pressure - Table from `pressureCycle`.
 * @param {Object} [o]
 * @param {number} [o.cylinders=4] - Evenly spaced firings.
 * @param {number} [o.rpm=2000] - Mean speed.
 * @param {number} [o.inertia=0.05] - Moment of inertia of everything that turns, kg m².
 * @param {number} [o.mass=0.55]
 * @return {{torque: Float32Array, speed: Float32Array, mean: number}} Per-degree tables of torque (N m) and speed (rpm), and the mean torque.
 */
export function engineCycle( pressure, { cylinders = 4, rpm = 2000, inertia = 0.05, mass = 0.55 } = {} ) {

	const speed0 = rpm * TAU / 60, torque = new Float32Array( 721 ), speed = new Float32Array( 721 );
	let mean = 0;
	for ( let d = 0; d <= 720; d ++ ) {

		let sum = 0;
		for ( let c = 0; c < cylinders; c ++ ) sum += cylinderTorque( ( d + c * 720 / cylinders ) * DEG, pressure, { speed: speed0, mass } );
		torque[ d ] = sum;
		if ( d < 720 ) mean += sum / 720;

	}

	let energy = 0, average = 0;
	for ( let d = 0; d <= 720; d ++ ) {

		speed[ d ] = Math.sqrt( Math.max( 0, speed0 * speed0 + 2 * energy / inertia ) );
		if ( d < 720 ) {

			average += speed[ d ] / 720;
			energy += ( ( torque[ d ] + torque[ d + 1 ] ) / 2 - mean ) * DEG;

		}

	}

	for ( let d = 0; d <= 720; d ++ ) speed[ d ] = ( speed[ d ] + speed0 - average ) * 60 / TAU; // centred on the mean speed, in rpm
	return { torque, speed, mean };

}
