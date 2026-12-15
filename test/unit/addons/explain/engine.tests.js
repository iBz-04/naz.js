import { Vector3 } from 'naz.js';
import { EngineModel, ENGINE, STROKES, pistonMotion, pressureCycle, atCycle, cylinderTorque, engineCycle } from '../../../../examples/jsm/explain/engine.js';
import { plot } from '../../../../examples/jsm/explain/overlay.js';

const close = ( assert, a, b, eps, msg ) => assert.ok( Math.abs( a - b ) <= eps, `${ msg }: ${ a } ≈ ${ b }` );
const DEG = Math.PI / 180;

export default QUnit.module( 'Explain', () => {

	QUnit.module( 'engine physics', () => {

		QUnit.test( 'piston motion and its derivatives agree', ( assert ) => {

			close( assert, pistonMotion( 0 ).x, ENGINE.throw + ENGINE.rod, 1e-9, 'top dead centre' );
			close( assert, pistonMotion( 0 ).v, 0, 1e-9, 'the piston stands still at the top' );
			const h = 1e-5;
			for ( const a of [ 0.4, 1.3, 2.2, 3.9, 5.5 ] ) {

				const m = pistonMotion( a, undefined, undefined, {} ), before = pistonMotion( a - h, undefined, undefined, {} ), after = pistonMotion( a + h, undefined, undefined, {} );
				close( assert, m.v, ( after.x - before.x ) / ( 2 * h ), 1e-5, 'velocity is the slope of position' );
				close( assert, m.a, ( after.v - before.v ) / ( 2 * h ), 1e-5, 'acceleration is the slope of velocity' );

			}

		} );

		QUnit.test( 'cylinder pressure follows the four strokes', ( assert ) => {

			const p = pressureCycle();
			assert.strictEqual( p.length, 721 );
			assert.strictEqual( p[ 720 ], p[ 0 ], 'the cycle closes' );
			let peak = 0, at = 0;
			for ( let d = 0; d <= 720; d ++ ) if ( p[ d ] > peak ) {

				peak = p[ d ];
				at = d;

			}

			assert.ok( peak > 40 && peak < 65, `peak pressure is that of a petrol engine: ${ peak.toFixed( 1 ) } bar` );
			assert.ok( at > 365 && at < 385, `and comes just after top dead centre: ${ at } degrees` );
			assert.ok( p[ 90 ] < 1, 'the charge is drawn in below the pressure outside' );
			assert.ok( p[ 330 ] > 8 && p[ 330 ] < p[ 360 ], 'compression raises it before the spark' );
			assert.ok( p[ 640 ] > 1 && p[ 640 ] < 1.3, 'the burnt gas is pushed out just above the pressure outside' );
			close( assert, atCycle( p, 370.5 * DEG ), ( p[ 370 ] + p[ 371 ] ) / 2, 1e-4, 'lookup interpolates between degrees' );

			const squeezed = pressureCycle( { heat: 0 } );
			close( assert, squeezed[ 360 ] / squeezed[ 215 ], Math.pow( 9.21, 1.3 ), 0.6, 'without burning, compression follows the gas law for the volume ratio from intake closing' );

		} );

		QUnit.test( 'torque comes from force times the piston\'s travel per radian', ( assert ) => {

			const p = pressureCycle();
			close( assert, cylinderTorque( 360 * DEG, p ), 0, 1e-6, 'no torque at top dead centre, whatever the pressure' );
			assert.ok( cylinderTorque( 390 * DEG, p ) > 200, 'the power stroke drives the crank' );
			assert.ok( cylinderTorque( 330 * DEG, p ) < 0, 'compression takes work from it' );
			let work = 0;
			for ( let d = 0; d < 360; d ++ ) work += cylinderTorque( d * DEG, p, { speed: 300, gas: false } ) * DEG;
			close( assert, work, 0, 0.05, 'the reciprocating mass gives back all the work it takes over a turn' );

		} );

		QUnit.test( 'more cylinders and a heavier flywheel smooth the speed', ( assert ) => {

			const p = pressureCycle(), one = engineCycle( p, { cylinders: 1 } ), four = engineCycle( p, { cylinders: 4 } ), heavy = engineCycle( p, { cylinders: 4, inertia: 0.2 } );
			close( assert, four.mean, 4 * one.mean, 1e-3, 'four cylinders make four times the mean torque' );
			const swing = ( c ) => Math.max( ...c.speed ) - Math.min( ...c.speed );
			assert.ok( swing( four ) < swing( one ), 'four cylinders waver less than one' );
			assert.ok( swing( heavy ) < swing( four ) / 3, 'four times the inertia cuts the swing to about a quarter' );
			let mean = 0;
			for ( let d = 0; d < 720; d ++ ) mean += four.speed[ d ] / 720;
			close( assert, mean, 2000, 0.5, 'the speed wavers about the mean it was given' );

		} );

	} );

	QUnit.module( 'engine model', () => {

		QUnit.test( 'a single cylinder poses, cuts and hides its parts', ( assert ) => {

			const engine = new EngineModel( { cylinders: 1 } );
			assert.strictEqual( engine.cylinders.length, 1 );
			assert.strictEqual( engine.valves.length, 2, 'one intake and one exhaust valve' );
			assert.ok( engine.cylinders[ 0 ].injector, 'with a port injector' );

			engine.pose( 0 );
			close( assert, engine.cylinders[ 0 ].piston.position.y, ENGINE.throw + ENGINE.rod, 1e-9, 'top dead centre at angle zero' );
			assert.strictEqual( STROKES[ engine.stroke() ], 'intake' );
			engine.pose( ENGINE.intakePeak );
			const intake = engine.valves.find( ( v ) => ! v.exhaust ), exhaust = engine.valves.find( ( v ) => v.exhaust );
			close( assert, intake.lift, ENGINE.lift, 1e-6, 'the intake valve is fully open at its peak' );
			assert.strictEqual( exhaust.lift, 0, 'while the exhaust valve is shut' );
			engine.pose( Math.PI * 2.5 );
			assert.strictEqual( STROKES[ engine.stroke() ], 'power' );
			assert.strictEqual( intake.lift + exhaust.lift, 0, 'both valves are shut on the power stroke' );

			engine.cut( 'across' );
			engine.root.updateMatrixWorld( true );
			engine.update();
			assert.ok( engine.section.plane.distanceToPoint( new Vector3( 0, 100, - 10 ) ) > 0, 'the half behind the centre line is kept' );
			assert.ok( engine.section.plane.distanceToPoint( new Vector3( 0, 100, 10 ) ) < 0, 'and the half in front is cut away' );
			engine.cut( 'none' );
			engine.update();
			assert.ok( engine.section.plane.distanceToPoint( new Vector3( 0, 100, 10 ) ) > 0, 'switching the cut off keeps everything' );

			engine.show( { castings: false, gas: false } );
			assert.notOk( engine.castings.visible );
			assert.notOk( engine.cylinders[ 0 ].gas.visible );

		} );

		QUnit.test( 'a four fires 1-3-4-2', ( assert ) => {

			const engine = new EngineModel( { cylinders: 4, castings: false, timing: false, gas: false } );
			assert.strictEqual( engine.valves.length, 16 );
			const order = [];
			for ( let turn = 0; turn < 4; turn ++ ) {

				engine.pose( turn * Math.PI + Math.PI * 2.4 ); // early in a power stroke for whichever cylinder is firing
				order.push( engine.cylinders.findIndex( ( c, i ) => STROKES[ engine.stroke( i ) ] === 'power' ) + 1 );

			}

			assert.deepEqual( order, [ 1, 3, 4, 2 ] );

		} );

	} );

	QUnit.module( 'plot', () => {

		QUnit.test( 'the cursor reads the curve', ( assert ) => {

			const ctx = document.createElement( 'canvas' ).getContext( '2d' );
			const at = plot( ctx, 10, 10, 100, 50, { values: [ 0, 10, 20 ], min: 0, max: 20, cursor: 0.75 } );
			close( assert, at.value, 15, 1e-9, 'three quarters along a straight line from 0 to 20' );
			close( assert, at.x, 85, 1e-9, 'drawn three quarters across the box' );
			close( assert, at.y, 22.5, 1e-9, 'and three quarters of the way up it' );

		} );

	} );

} );
