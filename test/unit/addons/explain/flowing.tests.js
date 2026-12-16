import { ROCKET, colormap, colormapBytes } from '../../../../examples/jsm/explain/sim/colormaps.js';
import { createLeaves, windAt } from '../../../../examples/jsm/explain/sim/meadow.js';
import { Streaks } from '../../../../examples/jsm/explain/sim/Streaks.js';
import { wingView } from '../../../../examples/jsm/explain/sim/wingView.js';
import { gridField } from '../../../../examples/jsm/explain/sim/gridField.js';
import { AirfoilFlow } from '../../../../examples/jsm/explain/sim/AirfoilFlow.js';

const close = ( assert, a, b, eps, msg ) => assert.ok( Math.abs( a - b ) <= eps, `${ msg }: ${ a } ≈ ${ b } (±${ eps })` );

export default QUnit.module( 'Explain flow made visible', () => {

	QUnit.test( 'a colour map as bytes agrees with its lookup', ( assert ) => {

		const bytes = colormapBytes( ROCKET ), at = colormap( ROCKET );
		assert.strictEqual( colormapBytes( ROCKET ), bytes, 'made once' );
		for ( const i of [ 0, 77, 200, 255 ] ) {

			const hex = '#' + [ 0, 1, 2 ].map( ( c ) => bytes[ 3 * i + c ].toString( 16 ).padStart( 2, '0' ) ).join( '' );
			assert.strictEqual( hex, at( i / 255 ) );

		}

	} );

	QUnit.test( 'the wind blows between nothing and one, and its steady kind never changes', ( assert ) => {

		const a = [ 0, 0 ], b = [ 0, 0 ];
		let fastest = 0, slowest = 1, worst = 0;
		for ( let i = 0; i < 400; i ++ ) {

			const x = ( i % 20 ) / 10 - 1, y = Math.floor( i / 20 ) / 10 - 1, s = windAt( x, y, i * 0.1, 0, 0.35, a );
			fastest = Math.max( fastest, s );
			slowest = Math.min( slowest, s );
			worst = Math.max( worst, Math.abs( Math.hypot( a[ 0 ], a[ 1 ] ) - s ) );

		}

		assert.ok( slowest >= 0 && fastest <= 1 && fastest - slowest > 0.5, `${ slowest } to ${ fastest }` );
		assert.ok( worst < 1e-9, 'the speed returned is that of the components' );
		windAt( 0.3, 0.2, 0, 1, 0.35, a );
		windAt( 0.3, 0.2, 50, 1, 0.35, b );
		assert.deepEqual( a, b );

	} );

	QUnit.test( 'leaves start alike for one seed, drift downwind and come back', ( assert ) => {

		const a = createLeaves( 12, { seed: 4 } ), b = createLeaves( 12, { seed: 4 } ), x0 = Float32Array.from( a.x );
		assert.deepEqual( a.x, b.x );
		let moved = 0;
		a.step( 1 / 60, 0, 1, 0 );
		for ( let i = 0; i < 12; i ++ ) moved += a.x[ i ] - x0[ i ];
		assert.ok( moved > 0, 'with the wind along +x they move that way' );
		for ( let i = 0; i < 3600; i ++ ) a.step( 1 / 60, i / 60, 1, 0 );
		assert.ok( a.x.every( ( x ) => Math.abs( x ) < 1.4 ) && a.y.every( ( y ) => Math.abs( y ) < 1.4 ), 'a minute later none has got away' );

	} );

	QUnit.test( 'a view of a wing maps there and back at an angle of attack', ( assert ) => {

		const v = wingView();
		v.frame( 20, 400, 300, 2, 0.5, 0.1, 0.2 );
		v.put( 0.83, - 0.07 );
		v.lift( v.X, v.Y );
		close( assert, v.x, 0.83, 1e-12, 'x' );
		close( assert, v.y, - 0.07, 1e-12, 'y' );
		v.put( 1, 0 );
		const tail = v.Y;
		v.put( 0, 0 );
		assert.ok( tail > v.Y, 'a positive angle lowers the trailing edge' );

	} );

	QUnit.test( 'a streak remembers its last places and fades in and out', ( assert ) => {

		const s = new Streaks( 2, 4 );
		assert.strictEqual( s.fade( 0 ), 0, 'not in use' );
		s.start( 0, 0, 0, 3 );
		for ( let i = 0; i < 6; i ++ ) {

			s.x[ 0 ] = i;
			s.record( 0 );

		}

		assert.strictEqual( s.length[ 0 ], 4 );
		assert.deepEqual( Array.from( s.tx.subarray( 0, 4 ) ).sort(), [ 2, 3, 4, 5 ], 'only the newest are kept' );
		s.age[ 0 ] = 1.5;
		assert.strictEqual( s.fade( 0 ), 1 );
		s.age[ 0 ] = 3;
		assert.strictEqual( s.fade( 0 ), 0 );

	} );

	QUnit.test( 'a grid field covers the grid of its flow, and lines of the grid can be looked up', ( assert ) => {

		const flow = new AirfoilFlow( { radial: 24, around: 32, wallSpacing: 0.5 } ), field = gridField( flow, '#cc0000', '#0000cc' ), mesh = field.group.children[ 0 ];
		assert.strictEqual( field.values.length, flow.ns * flow.nt );
		close( assert, mesh.geometry.attributes.position.array[ 3 * 70 ], flow.x[ 70 ], 1e-6, 'node position' );
		close( assert, flow.lineIndex( flow.s[ 9 ] ), 9, 1e-9, 'on a line' );
		close( assert, flow.lineIndex( ( flow.s[ 9 ] + flow.s[ 10 ] ) / 2 ), 9.5, 1e-9, 'between two' );
		assert.strictEqual( flow.lineIndex( 1e9 ), flow.ns - 1, 'never past the last' );

	} );

} );
