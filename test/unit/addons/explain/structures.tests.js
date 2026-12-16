import { FrameSolver } from '../../../../examples/jsm/explain/sim/FrameSolver.js';
import { WheelFrame, balancedTensions, hubTwist, lacing, polygonMoments } from '../../../../examples/jsm/explain/sim/WheelFrame.js';
import { CLINCHER, casingAt, squashedCasing, tyrePatchArea, tyreSink } from '../../../../examples/jsm/explain/sim/Tyre.js';
import { elastica } from '../../../../examples/jsm/explain/sim/elastica.js';
import { Ride, tyreGrip } from '../../../../examples/jsm/explain/sim/Ride.js';
import { Lateral, bicycleMatrices, recordRide, sampleRide, standsAlone, steadyBand } from '../../../../examples/jsm/explain/sim/Lateral.js';
import { BoundaryLayer, laminarProfile, lawOfTheWall, turbulentProfile } from '../../../../examples/jsm/explain/sim/fields1d.js';
import { AirfoilFlow } from '../../../../examples/jsm/explain/sim/AirfoilFlow.js';

const close = ( assert, a, b, eps, msg ) => assert.ok( Math.abs( a - b ) <= eps, `${ msg }: ${ a } ≈ ${ b } (±${ eps })` );

// a bicycle whose matrices and stable speeds have been worked out independently many times
const REFERENCE = {
	w: 1.02, c: 0.08, lam: Math.PI / 10, rR: 0.3, mR: 2, IRxx: 0.0603, IRyy: 0.12, xB: 0.3, zB: - 0.9, mB: 85, IBxx: 9.2, IBzz: 2.8, IBxz: 2.4,
	xH: 0.9, zH: - 0.7, mH: 4, IHxx: 0.05892, IHzz: 0.00708, IHxz: - 0.00756, rF: 0.35, mF: 3, IFxx: 0.1405, IFyy: 0.28
};

export default QUnit.module( 'Explain structures', () => {

	QUnit.module( 'FrameSolver', () => {

		QUnit.test( 'a cantilever bends as beam theory says', ( assert ) => {

			const s = new FrameSolver( 2, 1 ), out = {};
			s.node( 0, 0 );
			s.node( 1, 0 );
			s.member( 0, 1, 1e6, 1000 );
			for ( let i = 0; i < 3; i ++ ) s.fix( 0, i );
			s.load( 1, 0, - 10 );
			assert.ok( s.solve() );
			close( assert, s.u[ 4 ], - 10 / 3000, 1e-9, 'tip deflection P L³ / 3 E I' );
			close( assert, s.u[ 5 ], - 10 / 2000, 1e-9, 'tip rotation P L² / 2 E I' );
			close( assert, s.moment( 0, 0 ), - 10, 1e-6, 'moment at the wall' );
			close( assert, s.moment( 0, 1 ), 0, 1e-6, 'moment at the tip' );
			close( assert, s.displacement( 0, 0.5, out ).y, - 10 * 0.25 * 2.5 / 6000, 1e-9, 'deflection half way along' );
			close( assert, s.reaction( 0, out ).y, 10, 1e-6, 'the wall carries the load' );

		} );

		QUnit.test( 'two bars share a load at their apex, at any orientation', ( assert ) => {

			for ( const turn of [ 0, 0.7 ] ) {

				const s = new FrameSolver( 3, 2 ), c = Math.cos( turn ), n = Math.sin( turn ), at = ( x, y ) => s.node( x * c - y * n, x * n + y * c );
				at( - 1, 0 );
				at( 1, 0 );
				at( 0, 1 );
				s.member( 0, 2, 1e6, 0 );
				s.member( 1, 2, 1e6, 0 );
				for ( const i of [ 0, 1 ] ) for ( const k of [ 0, 1 ] ) s.fix( i, k );
				s.load( 2, 100 * n, - 100 * c );
				s.solve();
				close( assert, s.tension( 0 ), - 100 / Math.SQRT2, 1e-6, 'left bar' );
				close( assert, s.tension( 1 ), - 100 / Math.SQRT2, 1e-6, 'right bar' );

			}

		} );

		QUnit.test( 'a square of pinned bars is reported as a mechanism', ( assert ) => {

			const s = new FrameSolver( 4, 4 );
			s.node( 0, 0 );
			s.node( 1, 0 );
			s.node( 1, 1 );
			s.node( 0, 1 );
			for ( let i = 0; i < 4; i ++ ) s.member( i, ( i + 1 ) % 4, 1e6, 0 );
			for ( const i of [ 0, 1 ] ) for ( const k of [ 0, 1 ] ) s.fix( i, k );
			s.load( 2, 1, 0 );
			assert.notOk( s.solve() );
			assert.ok( s.singular );

		} );

	} );

	QUnit.module( 'WheelFrame', () => {

		QUnit.test( 'polygonMoments gives the second moments of a rectangle', ( assert ) => {

			const m = polygonMoments( [[ - 2, 10 ], [ 2, 10 ], [ 2, 16 ], [ - 2, 16 ]] );
			close( assert, m.area, 24, 1e-9, 'area' );
			close( assert, m.r, 13, 1e-9, 'centroid' );
			close( assert, m.about, 4 * 216 / 12, 1e-9, 'b h³ / 12' );
			close( assert, m.across, 6 * 64 / 12, 1e-9, 'h b³ / 12' );
			close( assert, m.length, 20, 1e-9, 'perimeter' );

		} );

		QUnit.test( 'the tensions of a dished wheel hold its rim in the middle', ( assert ) => {

			const spokes = lacing( { left: 38, right: 20 } ), t = balancedTensions( spokes, 1000, new Float64Array( spokes.length ) );
			let sideways = 0;
			for ( const s of spokes ) sideways += t[ s.j ] * s.dir[ 2 ];
			close( assert, sideways, 0, 1e-6, 'no sideways pull' );
			close( assert, Math.max( ...t ), 1000, 1e-9, 'the tighter side has the tension asked for' );
			assert.ok( Math.min( ...t ) < 700, 'the flatter side is much slacker' );

		} );

		QUnit.test( 'a load on the ground slackens the lowest spokes and the spokes carry it all', ( assert ) => {

			const frame = new WheelFrame( lacing() ), down = - Math.PI / 2, load = 500;
			frame.load( down, load ).solve();
			let slackest = 0, vertical = 0;
			for ( const s of frame.spokes ) {

				const change = frame.tension[ s.j ] - frame.rest[ s.j ];
				vertical += change * s.dir[ 1 ];
				if ( change < frame.tension[ slackest ] - frame.rest[ slackest ] ) slackest = s.j;

			}

			assert.ok( Math.sin( frame.spokes[ slackest ].angle ) < - 0.97, 'the spoke that loses most points at the ground' );
			close( assert, vertical, load, load * 0.05, 'what the spokes pass to the hub is the load' );
			const at = [];
			frame.at( down, at );
			assert.ok( at[ 1 ] > 0.02 && at[ 1 ] < 1, `the rim gives a fraction of a millimetre (${ at[ 1 ].toFixed( 3 ) })` );
			frame.clear();
			assert.strictEqual( frame.tension[ slackest ], frame.rest[ slackest ] );

		} );

		QUnit.test( 'crossed spokes hold a hub against torque far better than radial ones', ( assert ) => {

			const twist = ( cross ) => {

				const spokes = lacing( { cross } ), rest = balancedTensions( spokes, 1000, new Float64Array( 32 ) );
				return hubTwist( spokes, rest, 40000, new Float64Array( 32 ) );

			};

			assert.ok( twist( 3 ) > 0 && twist( 0 ) > twist( 3 ) * 5, `${ twist( 0 ) } against ${ twist( 3 ) } radians` );

		} );

	} );

	QUnit.module( 'tyre and rod', () => {

		QUnit.test( 'a squashed casing keeps the length of its cords', ( assert ) => {

			const c = squashedCasing( 6, {} ), t = {};
			assert.ok( c.flat > 0 && c.radius < CLINCHER.casing, 'flat on the ground and tighter at the sides' );
			// the free arc leaves the ground at the edge of the flat and turns until it reaches the hook
			const H = CLINCHER.casing * ( 1 + Math.cos( CLINCHER.beta ) ) - 6, turn = Math.atan2( ( CLINCHER.anchor - c.flat ) / c.radius, 1 - H / c.radius );
			close( assert, c.flat + c.radius * turn, CLINCHER.half, 0.02, 'length from crown to hook' );
			close( assert, casingAt( 6, t ).flat, c.flat, 0.02, 'the table agrees' );

		} );

		QUnit.test( 'a tyre sinks until the air on its patch carries the load', ( assert ) => {

			for ( const [ load, bar ] of [[ 300, 6 ], [ 500, 3 ]] ) close( assert, tyrePatchArea( tyreSink( load, bar ) ) * bar * 0.1, load, 1, `${ load } N at ${ bar } bar` );

		} );

		QUnit.test( 'an elastica matches the exact solution at sixty degrees', ( assert ) => {

			const shape = new Float32Array( 2 * 101 ), force = elastica( 0.2591, shape );
			close( assert, force, 1.152, 0.002, 'force over the buckling force' );
			close( assert, shape[ 200 ], 0.7409, 0.002, 'distance between the ends' );
			close( assert, shape[ 201 ], 0, 0.003, 'ends level' );
			close( assert, shape[ 101 ], 0.2967, 0.002, 'height in the middle' );

		} );

	} );

	QUnit.module( 'Ride', () => {

		const make = () => new Ride( { ahead: 0.45, height: 1, mass: 80 } );

		QUnit.test( 'grip rises to a peak, falls off beyond it and acts both ways', ( assert ) => {

			assert.ok( tyreGrip( 0.12 ) > tyreGrip( 0.03 ) && tyreGrip( 0.12 ) > tyreGrip( 0.8 ) );
			close( assert, tyreGrip( - 0.1 ), - tyreGrip( 0.1 ), 1e-12, 'braking mirrors driving' );

		} );

		QUnit.test( 'rolling freely keeps the speed and shares the weight by the centre of mass', ( assert ) => {

			const r = make();
			r.reset( 6 );
			for ( let i = 0; i < 240; i ++ ) r.step( 1 / 120 );
			close( assert, r.vx, 6, 0.02, 'speed after two seconds' );
			close( assert, r.nf / ( r.nf + r.nr ), 0.45, 0.005, 'share of the front wheel' );
			close( assert, r.nf + r.nr, 80 * 9.81, 2, 'weight' );

		} );

		QUnit.test( 'braking moves the load forwards by the height of the centre of mass', ( assert ) => {

			const r = make();
			r.reset( 10 );
			r.brakeFront = 0.3;
			for ( let i = 0; i < 60; i ++ ) r.step( 1 / 120 );
			const slowing = - r.accel / 9.81;
			assert.ok( slowing > 0.1, `slowing at ${ slowing.toFixed( 2 ) } g` );
			close( assert, r.nf / ( r.nf + r.nr ), 0.45 + slowing, 0.03, 'h / w is 1 here' );

		} );

		QUnit.test( 'a fully locked front brake throws the rider over and the rear brake does not', ( assert ) => {

			for ( const front of [ true, false ] ) {

				const r = make();
				r.reset( 10 );
				r[ front ? 'brakeFront' : 'brakeRear' ] = 1;
				for ( let i = 0; i < 600 && ! r.over; i ++ ) r.step( 1 / 120 );
				assert.strictEqual( r.over, front );

			}

		} );

	} );

	QUnit.module( 'Lateral', () => {

		QUnit.test( 'the matrices of the reference bicycle', ( assert ) => {

			const m = bicycleMatrices( REFERENCE ), all = ( a, b, name ) => b.forEach( ( v, i ) => close( assert, a[ i ], v, 1e-6, `${ name }[ ${ i } ]` ) );
			all( m.M, [ 80.81722, 2.31941332208709, 2.31941332208709, 0.29784188199686 ], 'M' );
			all( m.K0, [ - 80.95, - 2.59951685249872, - 2.59951685249872, - 0.80329488458618 ], 'K0' );
			all( m.K2, [ 0, 76.59734589573222, 0, 2.65431523794604 ], 'K2' );
			all( m.C1, [ 0, 33.86641391492494, - 0.85035641456978, 1.6854039739756 ], 'C1' );

		} );

		QUnit.test( 'it stands by itself between its two critical speeds', ( assert ) => {

			const m = bicycleMatrices( REFERENCE ), [ slow, fast ] = steadyBand( m );
			close( assert, slow, 4.292, 0.03, 'weave speed' );
			close( assert, fast, 6.024, 0.03, 'capsize speed' );
			assert.ok( ! standsAlone( m, 3 ) && standsAlone( m, 5 ) && ! standsAlone( m, 8 ) );

		} );

		QUnit.test( 'a shove dies away inside the band and grows below it', ( assert ) => {

			const after = ( v ) => {

				const s = new Lateral( bicycleMatrices( REFERENCE ) );
				s.leanRate = 0.1;
				let late = 0;
				for ( let i = 0; i < 2400; i ++ ) {

					s.stepFree( 1 / 400, v );
					if ( i > 2000 ) late = Math.max( late, Math.abs( s.lean ) );

				}

				return late;

			};

			assert.ok( after( 5 ) < 0.02, 'comes back upright' );
			assert.ok( after( 3 ) > 0.1, 'falls over' );

		} );

		QUnit.test( 'a recorded ride can be read between its samples', ( assert ) => {

			const s = new Lateral( bicycleMatrices( REFERENCE ) ), ride = recordRide( s, 1, 5, ( t, h ) => s.stepFree( h, 5 ) ), out = sampleRide( ride, 0.5, {} );
			close( assert, out.x, 2.5, 1e-3, 'half a second at 5 m/s' );
			close( assert, out.lean, 0, 1e-9, 'undisturbed' );
			assert.strictEqual( ride.n, 121 );

		} );

	} );

	QUnit.module( 'layers', () => {

		QUnit.test( 'velocity profiles meet their known values', ( assert ) => {

			const laminar = laminarProfile( 101, 1.5 ), turbulent = turbulentProfile( 101, 1, 1000 );
			close( assert, laminar[ 67 ], 0.99, 0.002, 'laminar, at its thickness' );
			close( assert, laminar[ 1 ] / 0.015, 0.33206 * 4.91, 0.01, 'laminar slope at the wall' );
			close( assert, lawOfTheWall( 0.001, 1000 ), 1, 0.07, 'one wall unit up, the speed is one friction velocity' );
			close( assert, lawOfTheWall( 0.1, 1000 ), Math.log( 100 ) / 0.41 + 5.6, 0.3, 'logarithmic layer' );
			close( assert, turbulent[ 100 ], 1, 1e-6, 'outer speed at the edge' );
			assert.ok( turbulent[ 10 ] > laminar[ 10 ] * 2, 'a turbulent layer is fuller near the wall' );

		} );

		QUnit.test( 'a boundary layer driven past separation stays bounded', ( assert ) => {

			const steep = new BoundaryLayer( { outer: ( x ) => Math.sqrt( Math.max( 0.05, 1 - 0.4 * x ) ) } ).settle( 6 ), flat = new BoundaryLayer().settle( 4 );
			assert.ok( steep.u.every( ( v ) => Math.abs( v ) < 1.2 ), 'no runaway speeds' );
			assert.ok( steep.separation() > 0.2 && steep.separation() < 1, `it lets go at ${ steep.separation() }` );
			close( assert, flat.separation(), 3, 1e-9, 'a flat plate keeps its layer' );

		} );

		QUnit.test( 'AirfoilFlow.sample agrees with position and gridVelocity', ( assert ) => {

			const f = new AirfoilFlow( { radial: 48, around: 128, reynolds: 500 } );
			for ( let i = 0; i < 20; i ++ ) f.step();
			f.computeVelocity();
			const j = 14, i = 20, s = f.s[ j ], t = i * f.dth, g = f.gridVelocity( s, t ), p = f.position( s, t ), out = {};
			assert.strictEqual( f.sample( s, t, out ), out );
			close( assert, Math.hypot( out.x - p.x, out.y - p.y ), 0, 1e-6, 'position at a node' );
			close( assert, Math.hypot( out.ds - g[ 0 ], out.dt - g[ 1 ] ), 0, 0.02 * Math.hypot( g[ 0 ], g[ 1 ] ), 'velocity in grid coordinates' );
			close( assert, f.sample( s, t + 2 * Math.PI ).x, out.x, 1e-9, 'angles wrap round' );

		} );

	} );

} );
