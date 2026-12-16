import { Vector3 } from 'naz.js';
import { clamp, smoothstep, smootherstep, fadeWindow, logLerp, decay, seededRandom, FixedStepper, rk4, symplecticEuler } from '../../../../examples/jsm/explain/math.js';
import { ArcBall, Orbit, Handle } from '../../../../examples/jsm/explain/interaction.js';

const close = ( assert, a, b, eps, msg ) => assert.ok( Math.abs( a - b ) <= eps, `${ msg }: ${ a } ≈ ${ b }` );

export default QUnit.module( 'Explain', () => {

	QUnit.module( 'math', () => {

		QUnit.test( 'steps and windows', ( assert ) => {

			assert.strictEqual( clamp( 5, 0, 1 ), 1 );
			assert.strictEqual( smoothstep( 0, 1, 0.5 ), 0.5 );
			assert.strictEqual( smootherstep( 0, 1, 0 ), 0 );
			assert.strictEqual( smootherstep( 0, 1, 1 ), 1 );
			assert.strictEqual( fadeWindow( 0.5, 0, 1, 0.1 ), 1, 'inside the window is fully opaque' );
			assert.strictEqual( fadeWindow( 2, 0, 1, 0.1 ), 0, 'outside the window is transparent' );
			close( assert, logLerp( 1, 100, 0.5 ), 10, 1e-9, 'logLerp midpoint is the geometric mean' );

		} );

		QUnit.test( 'decay is frame-rate independent', ( assert ) => {

			let a = 1, b = 1;
			for ( let i = 0; i < 60; i ++ ) a *= decay( 1000 / 60, 200 );
			for ( let i = 0; i < 120; i ++ ) b *= decay( 1000 / 120, 200 );
			close( assert, a, b, 1e-12, 'one second at 60 Hz equals one second at 120 Hz' );

		} );

		QUnit.test( 'seededRandom repeats itself and fills the unit interval evenly', ( assert ) => {

			const a = seededRandom( 7 ), b = seededRandom( 7 ), c = seededRandom( 8 );
			let sum = 0, same = true, inside = true, differs = false;
			for ( let i = 0; i < 4000; i ++ ) {

				const v = a();
				sum += v;
				same = same && v === b();
				inside = inside && v >= 0 && v < 1;
				differs = differs || v !== c();

			}

			assert.ok( same && inside && differs );
			close( assert, sum / 4000, 0.5, 0.02, 'mean' );

		} );

		QUnit.test( 'FixedStepper runs whole steps and carries the remainder', ( assert ) => {

			const s = new FixedStepper( 0.01, 100 );
			let n = 0;
			s.advance( 0.035, () => n ++ );
			assert.strictEqual( n, 3 );
			s.advance( 0.006, () => n ++ );
			assert.strictEqual( n, 4, 'leftover 0.005 + 0.006 makes one more step' );

		} );

		QUnit.test( 'FixedStepper caps catch-up work', ( assert ) => {

			const s = new FixedStepper( 0.001, 8 );
			let n = 0;
			s.advance( 10, () => n ++ );
			assert.strictEqual( n, 8, 'never more than maxSteps per call' );
			assert.ok( s.accumulator <= s.step, 'backlog is dropped, not deferred' );

		} );

		QUnit.test( 'rk4 integrates a harmonic oscillator accurately', ( assert ) => {

			const y = new Float64Array( [ 1, 0 ] ); // x, v ; x'' = -x
			const f = ( t, s, d ) => {

				d[ 0 ] = s[ 1 ];
				d[ 1 ] = - s[ 0 ];

			};

			const h = 0.01;
			for ( let i = 0; i < Math.round( 2 * Math.PI / h ); i ++ ) rk4( f, i * h, y, h );
			close( assert, y[ 0 ], 1, 1e-4, 'returns to x = 1 after one period' );

		} );

		QUnit.test( 'symplectic Euler keeps orbit energy bounded', ( assert ) => {

			const x = new Float64Array( [ 1, 0 ] ), v = new Float64Array( [ 0, 1 ] );
			const accel = ( p, a ) => {

				const r3 = Math.pow( p[ 0 ] * p[ 0 ] + p[ 1 ] * p[ 1 ], 1.5 );
				a[ 0 ] = - p[ 0 ] / r3;
				a[ 1 ] = - p[ 1 ] / r3;

			};

			const energy = () => 0.5 * ( v[ 0 ] ** 2 + v[ 1 ] ** 2 ) - 1 / Math.hypot( x[ 0 ], x[ 1 ] );
			const e0 = energy();
			for ( let i = 0; i < 20000; i ++ ) symplecticEuler( x, v, accel, 0.005 );
			close( assert, energy(), e0, 1e-3, 'energy drift stays tiny over ~16 orbits' );

		} );

	} );

	QUnit.module( 'interaction', () => {

		QUnit.test( 'ArcBall: dragging right rotates about +Y', ( assert ) => {

			const ab = new ArcBall( { tau: 0 } );
			ab.begin( 200, 150, 0, 400, 300 );
			ab.drag( 260, 150, 16 );
			const axis = new Vector3( 1, 0, 0 ).applyQuaternion( ab.quaternion );
			assert.ok( axis.z < 0, 'the +X axis swings away from the viewer (towards -Z)' );
			assert.ok( Math.abs( axis.y ) < 1e-6, 'no tilt for a horizontal drag' );

		} );

		QUnit.test( 'ArcBall inertia ends at the same orientation at 60 Hz and 120 Hz', ( assert ) => {

			const run = ( hz ) => {

				const ab = new ArcBall( { tau: 200 } );
				ab.begin( 200, 150, 0, 400, 300 );
				ab.drag( 210, 150, 10 );
				ab.drag( 220, 150, 20 );
				ab.end( 20 );
				for ( let t = 0; t < 2000; t += 1000 / hz ) ab.update( 1000 / hz );
				return ab.quaternion;

			};

			const a = run( 60 ), b = run( 120 );
			close( assert, a.angleTo( b ), 0, 1e-3, 'orientations agree' );

		} );

		QUnit.test( 'ArcBall: no throw when the pointer rested before release', ( assert ) => {

			const ab = new ArcBall();
			ab.begin( 200, 150, 0, 400, 300 );
			ab.drag( 260, 150, 16 );
			ab.end( 500 );
			assert.notOk( ab.moving );

		} );

		QUnit.test( 'Orbit clamps pitch and stops inertia at the limit', ( assert ) => {

			const o = new Orbit( { pitchLimits: [ - 0.5, 0.5 ] } );
			o.begin( 0, 0, 0, 100, 100 );
			o.drag( 0, 200, 10 );
			assert.strictEqual( o.pitch, 0.5 );
			o.end( 10 );
			o.update( 16 );
			assert.strictEqual( o.pitch, 0.5 );

		} );

		QUnit.test( 'Handle: hit radius, default bounds and custom limit', ( assert ) => {

			const fig = { width: 400, height: 300 };
			const h = new Handle( { x: 0.5, y: 0.25 } );
			assert.ok( h.hit( 205, 100, fig ) );
			assert.notOk( h.hit( 260, 100, fig ) );
			h.moveTo( - 50, - 50, fig );
			assert.ok( h.x > 0 && h.y > 0, 'stays inside the figure' );

			const onLine = new Handle( { x: 0.5, y: 0.25, limit: ( p ) => ( { x: p.x, y: 0.25 } ) } );
			onLine.moveTo( 100, 10, fig );
			assert.strictEqual( onLine.y, 0.25, 'limit constrains motion to a line' );

		} );

	} );

} );
