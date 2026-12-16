import { Group, OrthographicCamera, Vector3 } from 'naz.js';
import { place } from '../../../../examples/jsm/explain/overlay.js';
import { Projection, forceArrow, massMark, numeral, reading, sprite, tone, turnArrow, turnArrow3 } from '../../../../examples/jsm/explain/diagram.js';

/** A canvas to draw on, with `box()` for the bounds of what has been drawn on it. */
function board( size = 120 ) {

	const canvas = document.createElement( 'canvas' );
	canvas.width = canvas.height = size;
	const ctx = canvas.getContext( '2d', { willReadFrequently: true } );
	const box = () => {

		const data = ctx.getImageData( 0, 0, size, size ).data;
		let x0 = size, x1 = - 1, y0 = size, y1 = - 1;
		for ( let y = 0; y < size; y ++ ) for ( let x = 0; x < size; x ++ ) if ( data[ 4 * ( y * size + x ) + 3 ] > 40 ) {

			x0 = Math.min( x0, x );
			x1 = Math.max( x1, x );
			y0 = Math.min( y0, y );
			y1 = Math.max( y1, y );

		}

		return { x0, x1, y0, y1 };

	};

	return { ctx, box, alpha: ( x, y ) => ctx.getImageData( x, y, 1, 1 ).data[ 3 ] };

}

const near = ( assert, a, b, eps, message ) => assert.ok( Math.abs( a - b ) <= eps, `${ message }: ${ a } ≈ ${ b }` );

export default QUnit.module( 'Explain diagram', () => {

	QUnit.test( 'numeral writes a true minus and no negative zero', ( assert ) => {

		assert.strictEqual( numeral( - 3.26, 1 ), '−3.3' );
		assert.strictEqual( numeral( - 0.04, 1 ), '0.0' );
		assert.strictEqual( numeral( 12.5 ), '13' );

	} );

	QUnit.test( 'reading fills its template and keeps the text until a number changes', ( assert ) => {

		const moment = reading( '{0} N × {1} m', 0, 2 );
		assert.strictEqual( moment( 52.4, 1.221 ), '52 N × 1.22 m' );
		assert.strictEqual( moment( 52.1, 1.219 ), '52 N × 1.22 m', 'the same once rounded' );
		assert.strictEqual( moment( - 53, 1.219 ), '−53 N × 1.22 m' );
		assert.strictEqual( reading( '{0} km/h' )( 0 ), '0 km/h', 'zero is written the first time' );

	} );

	QUnit.test( 'a tone is made once for each colour', ( assert ) => {

		assert.strictEqual( tone( '#CC3F55' ), tone( '#CC3F55' ) );
		assert.strictEqual( tone( '#fff' ).ink, '#999999' );

	} );

	QUnit.test( 'a force arrow runs from its tail to its tip and shrinks with its length', ( assert ) => {

		const long = board(), short = board();
		forceArrow( long.ctx, 20, 60, 100, 60, tone( '#CC3F55' ) );
		forceArrow( short.ctx, 20, 60, 26, 60, tone( '#CC3F55' ) );
		const a = long.box(), b = short.box();
		near( assert, a.x0, 20, 2, 'tail' );
		near( assert, a.x1, 100, 3, 'tip' );
		assert.ok( b.y1 - b.y0 < ( a.y1 - a.y0 ) * 0.7, 'the head of a short arrow is smaller' );
		assert.strictEqual( long.ctx.globalAlpha, 1, 'the context keeps its opacity' );

	} );

	QUnit.test( 'a turning arrow ends where its sweep does, either way round', ( assert ) => {

		for ( const sweep of [ Math.PI / 2, - Math.PI / 2 ] ) {

			const b = board();
			turnArrow( b.ctx, 60, 60, 40, 0, sweep, tone( '#4A90D6' ) );
			const { y0, y1 } = b.box();
			if ( sweep > 0 ) {

				near( assert, y1, 108, 3, 'clockwise goes down to the far edge of the head' );
				near( assert, y0, 60, 3, 'and never above the start' );

			} else {

				near( assert, y0, 11, 3, 'anticlockwise goes up' );
				near( assert, y1, 60, 3, 'and never below the start' );

			}

		}

	} );

	QUnit.test( 'a projection agrees with place for every point', ( assert ) => {

		const camera = new OrthographicCamera( - 4, 4, 3, - 3, 0.1, 100 ), root = new Group(), view = { left: 30, top: 12, width: 400, height: 300 };
		camera.position.z = 20;
		camera.updateMatrixWorld();
		root.rotation.set( 0.4, - 0.7, 0.2 );
		root.position.set( 0.3, - 0.5, 1 );
		const g = new Projection().set( view, root, camera );
		for ( const [ x, y, z ] of [[ 0, 0, 0 ], [ 1.5, - 0.4, 2 ], [ - 2, 1, 0.3 ]] ) {

			const p = place( view, root, camera, x, y, z );
			near( assert, g.x( x, y, z ), p.x, 1e-9, 'x' );
			near( assert, g.y( x, y, z ), p.y, 1e-9, 'y' );

		}

		near( assert, g.scale, 50, 1e-9, '300 px over 6 units' );

	} );

	QUnit.test( 'an arrow round an axis facing the reader matches the flat one', ( assert ) => {

		const camera = new OrthographicCamera( - 60, 60, 60, - 60, 0.1, 100 ), root = new Group(), a = board(), b = board();
		camera.position.z = 20;
		camera.updateMatrixWorld();
		const g = new Projection().set( { width: 120, height: 120 }, root, camera );
		turnArrow( a.ctx, 60, 60, 40, 0, - 2, tone( '#4A90D6' ) );
		turnArrow3( b.ctx, g, new Vector3(), new Vector3( 1, 0, 0 ), new Vector3( 0, 1, 0 ), 40, 0, 2, tone( '#4A90D6' ) );
		assert.deepEqual( a.box(), b.box(), 'up is the other way on the page' );

	} );

	QUnit.test( 'a mass mark turns with its body', ( assert ) => {

		const b = board();
		massMark( b.ctx, 60, 60, 30, '#000000' );
		const dark = ( x, y ) => b.ctx.getImageData( x, y, 1, 1 ).data[ 0 ] < 100;
		assert.ok( dark( 70, 70 ) && dark( 50, 50 ) && ! dark( 70, 50 ) && ! dark( 50, 70 ) );
		massMark( b.ctx, 60, 60, 30, '#000000', Math.PI / 2 );
		assert.ok( ! dark( 70, 70 ) && dark( 70, 50 ) );

	} );

	QUnit.test( 'a sprite is painted once for each size', ( assert ) => {

		let painted = 0;
		const b = board(), draw = sprite( ( c, w, h ) => {

			painted ++;
			c.fillRect( 0, 0, w, h );

		} );
		draw( b.ctx, 10, 10, 20, 20, 1 );
		draw( b.ctx, 50, 10, 20, 20, 1 );
		assert.strictEqual( painted, 1 );
		assert.ok( b.alpha( 60, 20 ) > 250 );
		draw( b.ctx, 10, 50, 20, 20, 2 );
		assert.strictEqual( painted, 2 );

	} );

} );
