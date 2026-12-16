import { Group, OrthographicCamera, PerspectiveCamera, Vector3 } from 'naz.js';
import { withAlpha, shade, place, project, feather } from '../../../../examples/jsm/explain/overlay.js';

export default QUnit.module( 'Explain overlay', () => {

	QUnit.test( 'colours may be written with three or six digits', ( assert ) => {

		assert.strictEqual( withAlpha( '#1af', 0.5 ), withAlpha( '#11aaff', 0.5 ) );
		assert.strictEqual( withAlpha( '#fff', 1 ), 'rgba(255,255,255,1)' );
		assert.strictEqual( shade( '#f80', 0.5 ), shade( '#ff8800', 0.5 ) );
		assert.strictEqual( shade( '#fff', 1 ), '#ffffff' );

	} );

	QUnit.test( 'project and place write into the object they are given', ( assert ) => {

		const camera = new PerspectiveCamera( 40, 4 / 3, 0.1, 100 );
		camera.position.z = 5;
		camera.updateMatrixWorld();
		const out = { x: 0, y: 0, z: 0, visible: false };
		assert.strictEqual( project( new Vector3(), camera, 400, 300, out ), out );
		assert.deepEqual( [ out.x, out.y, out.visible ], [ 200, 150, true ], 'the origin is in the middle' );
		project( new Vector3( 0, 0, 10 ), camera, 400, 300, out );
		assert.notOk( out.visible, 'a point behind the camera is not visible' );

		const parent = new Group(), child = new Group();
		parent.add( child );
		parent.position.set( 0.3, 0.2, 0 );
		child.rotation.z = Math.PI / 2;
		const p = place( { width: 400, height: 300 }, child, camera, 1, 0, 0 ), q = project( new Vector3( 0.3, 1.2, 0 ), camera, 400, 300 );
		assert.ok( Math.hypot( p.x - q.x, p.y - q.y ) < 1e-9, 'place follows the whole chain of parents' );

	} );

	QUnit.test( 'place adds where a part of the figure starts', ( assert ) => {

		const camera = new OrthographicCamera( - 1, 1, 1, - 1, 0, 10 ), object = new Group();
		camera.position.z = 5;
		camera.updateMatrixWorld();
		const p = place( { left: 100, top: 40, width: 200, height: 200 }, object, camera, 0.5, 0.5 );
		assert.deepEqual( [ p.x, p.y ], [ 250, 90 ] );

	} );

	QUnit.test( 'feather fades only the edges of the rectangle it is given', ( assert ) => {

		const canvas = document.createElement( 'canvas' );
		canvas.width = canvas.height = 100;
		const ctx = canvas.getContext( '2d', { willReadFrequently: true } ), alpha = ( x, y ) => ctx.getImageData( x, y, 1, 1 ).data[ 3 ];
		const fill = () => {

			ctx.clearRect( 0, 0, 100, 100 );
			ctx.fillRect( 0, 0, 100, 100 );

		};

		fill();
		feather( ctx, 100, 100, { left: 20, bottom: 20 } );
		assert.ok( alpha( 0, 50 ) < 8 && alpha( 50, 99 ) < 8, 'gone at the two edges' );
		assert.ok( Math.abs( alpha( 10, 50 ) - 128 ) < 16 && Math.abs( alpha( 50, 89 ) - 128 ) < 16, 'half way along the fade' );
		assert.ok( alpha( 25, 50 ) === 255 && alpha( 99, 50 ) === 255 && alpha( 50, 0 ) === 255, 'whole everywhere else' );

		fill();
		feather( ctx, 40, 40, { x: 30, y: 30, left: 10, right: 10, top: 10, bottom: 10 } );
		assert.ok( alpha( 31, 50 ) < 16 && alpha( 68, 50 ) < 16 && alpha( 50, 31 ) < 16 && alpha( 50, 68 ) < 16 );
		assert.ok( alpha( 50, 50 ) === 255 && alpha( 20, 50 ) === 255 && alpha( 80, 50 ) === 255 );
		assert.strictEqual( ctx.globalCompositeOperation, 'source-over' );

	} );

} );
