import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Vector3 } from 'naz.js';
import { inkedMesh, tint } from '../../../../examples/jsm/explain/materials.js';
import { shade } from '../../../../examples/jsm/explain/overlay.js';
import { Section } from '../../../../examples/jsm/explain/section.js';
import { GasVolume, Spray } from '../../../../examples/jsm/explain/volume.js';
import * as parts from '../../../../examples/jsm/explain/parts.js';

const close = ( assert, a, b, eps, msg ) => assert.ok( Math.abs( a - b ) <= eps, `${ msg }: ${ a } ≈ ${ b }` );

// A solid is closed when every edge is shared by an even number of triangles.
function openEdges( geometry ) {

	const p = geometry.attributes.position.array, index = geometry.index ? geometry.index.array : null;
	const n = index ? index.length : p.length / 3, edges = new Map();
	const key = ( i ) => `${ Math.round( p[ i * 3 ] * 500 ) },${ Math.round( p[ i * 3 + 1 ] * 500 ) },${ Math.round( p[ i * 3 + 2 ] * 500 ) }`;
	for ( let i = 0; i < n; i += 3 ) {

		const k = [ 0, 1, 2 ].map( ( j ) => key( index ? index[ i + j ] : i + j ) );
		if ( k[ 0 ] === k[ 1 ] || k[ 1 ] === k[ 2 ] || k[ 2 ] === k[ 0 ] ) continue; // collapsed on the axis of a turned part
		for ( let j = 0; j < 3; j ++ ) {

			const a = k[ j ], b = k[ ( j + 1 ) % 3 ], e = a < b ? a + '|' + b : b + '|' + a;
			edges.set( e, ( edges.get( e ) || 0 ) + 1 );

		}

	}

	let open = 0;
	for ( const count of edges.values() ) if ( count % 2 ) open ++;
	return open;

}

export default QUnit.module( 'Explain', () => {

	QUnit.module( 'parts', () => {

		QUnit.test( 'crank and slider keep the rod length', ( assert ) => {

			const k = {};
			parts.crankSlider( 0, 43, 142, k );
			close( assert, k.pin, 185, 1e-9, 'top dead centre is throw plus rod' );
			parts.crankSlider( Math.PI, 43, 142, k );
			close( assert, k.pin, 99, 1e-9, 'bottom dead centre is rod minus throw' );
			for ( const a of [ 0.3, 1.2, 2.5, 4.1, 5.9 ] ) {

				parts.crankSlider( a, 43, 142, k );
				close( assert, Math.hypot( k.x, k.pin - k.y ), 142, 1e-9, 'pin to pin distance' );
				close( assert, - Math.sin( k.lean ) * 142, - k.x, 1e-9, 'the rod leans towards the wrist pin' );

			}

		} );

		QUnit.test( 'a flat tappet lifts only while the lobe passes', ( assert ) => {

			close( assert, parts.camLift( 0 ), 9, 1e-9, 'full lift on the nose' );
			assert.strictEqual( parts.camLift( Math.PI ), 0, 'no lift on the base circle' );
			let previous = parts.camLift( 0 );
			for ( let a = 0.05; a < 2; a += 0.05 ) {

				const lift = parts.camLift( a );
				assert.ok( lift <= previous + 1e-9 && lift >= 0, 'lift falls steadily away from the nose' );
				previous = lift;

			}

			close( assert, parts.camLift( 0.4 ), parts.camLift( - 0.4 ), 1e-9, 'the lobe is symmetric' );

		} );

		QUnit.test( 'a belt around two equal pulleys has the textbook length', ( assert ) => {

			const path = parts.beltPath( [ { x: 0, y: 0, r: 30 }, { x: 200, y: 0, r: 30 } ], 0.5 );
			close( assert, path.length, 2 * 200 + 2 * Math.PI * 30, 0.05, 'two straight runs and one full turn' );

		} );

		QUnit.test( 'parts are closed solids', ( assert ) => {

			assert.strictEqual( openEdges( parts.pistonRingGeometry() ), 0, 'piston ring' );
			assert.strictEqual( openEdges( parts.wristPinGeometry() ), 0, 'wrist pin' );
			assert.strictEqual( openEdges( parts.crankWebGeometry() ), 0, 'crank web' );
			assert.strictEqual( openEdges( parts.valveGeometry() ), 0, 'valve' );
			assert.strictEqual( openEdges( parts.cylinderBarrelGeometry() ), 0, 'cylinder barrel' );
			assert.strictEqual( openEdges( parts.crankcaseGeometry() ), 0, 'crankcase' );
			assert.strictEqual( openEdges( parts.cylinderHeadGeometry() ), 0, 'cylinder head' );
			assert.strictEqual( openEdges( parts.cylinderHeadGeometry( { cylinders: 4, valves: 4 } ) ), 0, 'sixteen-valve head' );
			assert.strictEqual( openEdges( parts.crankcaseGeometry( { cylinders: 4 } ) ), 0, 'four-cylinder crankcase' );
			assert.strictEqual( openEdges( parts.cylinderBlockGeometry() ), 0, 'cylinder block with its coolant jacket' );
			assert.strictEqual( openEdges( parts.boltGeometry() ), 0, 'bolt' );
			assert.strictEqual( openEdges( parts.headBoltGeometry() ), 0, 'head bolt' );
			assert.strictEqual( openEdges( parts.bearingShellGeometry().back ), 0, 'bearing shell back' );
			assert.strictEqual( openEdges( parts.bearingShellGeometry( { grooved: false } ).lining ), 0, 'bearing shell lining' );
			assert.strictEqual( openEdges( parts.mainSaddleGeometry() ), 0, 'main bearing saddle' );
			assert.strictEqual( openEdges( parts.mainCapGeometry() ), 0, 'main bearing cap' );
			assert.strictEqual( openEdges( parts.starterMotorGeometry().body ), 0, 'starter motor' );
			assert.strictEqual( openEdges( parts.colletGeometry() ), 0, 'collet' );
			assert.strictEqual( openEdges( parts.colletRetainerGeometry() ), 0, 'collet retainer' );
			assert.strictEqual( openEdges( parts.valveGuideGeometry() ), 0, 'valve guide' );
			assert.strictEqual( openEdges( parts.valveSeatGeometry() ), 0, 'valve seat' );
			assert.strictEqual( openEdges( parts.valveSeatPocketGeometry() ), 0, 'valve seat pocket' );
			assert.strictEqual( openEdges( parts.headGasketGeometry() ), 0, 'head gasket' );
			assert.strictEqual( openEdges( parts.sparkPlugCoreGeometry().core ), 0, 'spark plug core' );
			assert.strictEqual( openEdges( parts.injectorPartsGeometry().body ), 0, 'injector body' );
			assert.strictEqual( openEdges( parts.pedestalGeometry() ), 0, 'pedestal' );
			assert.strictEqual( openEdges( parts.spokedWheelGeometry() ), 0, 'spoked wheel' );
			assert.strictEqual( openEdges( parts.crankArmGeometry() ), 0, 'crank arm' );
			assert.strictEqual( openEdges( parts.handleGeometry() ), 0, 'handle' );
			for ( const kind of [ 'top', 'second', 'oil' ] ) assert.strictEqual( openEdges( parts.ringSectionGeometry( kind ) ), 0, kind + ' ring section' );
			const injector = parts.injectorGeometry();
			assert.strictEqual( openEdges( injector.body ) + openEdges( injector.coil ), 0, 'injector' );
			assert.strictEqual( openEdges( parts.spurGearGeometry( { teeth: 20 } ) ) + openEdges( parts.spurGearGeometry( { teeth: 12 } ) ), 0, 'spur gears with and without a web' );
			const rod = parts.connectingRodGeometry();
			assert.strictEqual( openEdges( rod.rod ) + openEdges( rod.cap ), 0, 'connecting rod and cap' );

		} );

		QUnit.test( 'flat faces shade flat and curved walls shade round', ( assert ) => {

			const g = parts.wristPinGeometry( { radius: 10, half: 20 } ), p = g.attributes.position.array, n = g.attributes.normal.array;
			let wall = 0, end = 0;
			for ( let i = 0; i < p.length; i += 3 ) {

				const r = Math.hypot( p[ i ], p[ i + 1 ] );
				if ( Math.abs( r - 10 ) < 1e-3 && Math.abs( p[ i + 2 ] ) < 19.5 && Math.abs( n[ i + 2 ] ) < 1e-3 ) {

					wall ++;
					close( assert, ( n[ i ] * p[ i ] + n[ i + 1 ] * p[ i + 1 ] ) / r, 1, 1e-3, 'wall normal is radial' );

				}

				if ( Math.abs( Math.abs( n[ i + 2 ] ) - 1 ) < 1e-6 ) end ++;

			}

			assert.ok( wall > 0 && end > 0, 'the pin has both a round wall and flat end faces' );

		} );

		QUnit.test( 'the piston reports where its rings and pin go', ( assert ) => {

			const g = parts.pistonGeometry( { bore: 86 } );
			assert.strictEqual( g.userData.rings.length, 3 );
			g.computeBoundingBox();
			close( assert, g.boundingBox.max.y, 36, 1e-3, 'crown height above the pin' );
			close( assert, g.boundingBox.max.x, 42.8, 1e-3, 'runs with clearance in the bore' );

		} );

	} );

	QUnit.module( 'volume', () => {

		QUnit.test( 'gas column and spray take their state', ( assert ) => {

			const gas = new GasVolume( { radius: 40 } );
			gas.height = 55;
			assert.strictEqual( gas.scale.y, 55, 'the column stretches to its height' );
			gas.height = 0;
			assert.ok( gas.scale.y > 0, 'and never collapses to nothing' );
			gas.set( 0.01, 30, 0.5, 2 );
			assert.strictEqual( gas.material.uniforms.flameRadius.value, 30 );

			const spray = new Spray();
			spray.progress = 0;
			assert.notOk( spray.visible, 'nothing shows before injection' );
			spray.progress = 0.7;
			assert.ok( spray.visible, 'droplets show while fuel is going in' );
			spray.progress = 2;
			assert.notOk( spray.visible, 'and are gone afterwards' );

		} );

	} );

	QUnit.module( 'section', () => {

		QUnit.test( 'tint scales the displayed colour', ( assert ) => {

			const c = tint( '#808080', 0.5 ).convertLinearToSRGB();
			close( assert, c.r, 0.5 * 128 / 255, 1e-3, 'half the displayed grey' );
			assert.strictEqual( shade( '#804020', 0.5 ), '#402010', 'the 2D counterpart agrees' );

		} );

		QUnit.test( 'a cut through a box traces its four walls', ( assert ) => {

			const root = new Group();
			const box = inkedMesh( new BoxGeometry( 2, 2, 2 ), { cap: 'none' } );
			root.add( box );
			root.updateMatrixWorld( true );
			const section = new Section( root, { normal: new Vector3( 0, 0, - 1 ), constant: 0.5 } );
			section.add( box );
			section.update();
			const contour = section.entries[ 0 ].contour;
			assert.strictEqual( contour.geometry.instanceCount, 8, 'two triangles per wall, one segment each' );
			const a = contour.geometry.attributes.instanceStart.data.array;
			for ( let i = 0; i < 8 * 6; i += 3 ) close( assert, a[ i + 2 ], 0.5, 1e-6, 'the contour lies in the plane' );

			// two blocks laid face to face cut as one: the joint between them leaves no contour
			const pair = new BoxGeometry( 2, 2, 2 ).toNonIndexed().translate( - 1, 0, 0 );
			const other = new BoxGeometry( 2, 2, 2 ).toNonIndexed().translate( 1, 0, 0 );
			const p = new Float32Array( pair.attributes.position.array.length * 2 );
			p.set( pair.attributes.position.array );
			p.set( other.attributes.position.array, pair.attributes.position.array.length );
			const n = new Float32Array( p.length );
			n.set( pair.attributes.normal.array );
			n.set( other.attributes.normal.array, pair.attributes.normal.array.length );
			const joined = new BufferGeometry();
			joined.setAttribute( 'position', new Float32BufferAttribute( p, 3 ) );
			joined.setAttribute( 'normal', new Float32BufferAttribute( n, 3 ) );
			joined.userData.seams = true;
			const slab = inkedMesh( joined, { cap: 'none' } );
			root.add( slab );
			root.updateMatrixWorld( true );
			const through = new Section( root, { normal: new Vector3( 0, 0, - 1 ), constant: 0.5 } );
			through.add( slab );
			through.update();
			const outline = through.entries[ 0 ].contour, o = outline.geometry.attributes.instanceStart.data.array;
			assert.strictEqual( outline.geometry.instanceCount, 12, 'the outer rectangle only, not the two walls at the joint' );
			for ( let i = 0; i < 12 * 6; i += 6 ) assert.notOk( Math.abs( o[ i ] ) < 1e-6 && Math.abs( o[ i + 3 ] ) < 1e-6, 'no segment lies on the joint' );
			assert.strictEqual( slab.children.find( ( c ) => c.isLineSegments2 && c !== outline ).geometry.instanceCount, 16, 'and the joined blocks are inked as one box: its twelve edges, four of them in two halves' );

			section.enabled = false;
			section.update();
			assert.notOk( section.entries[ 0 ].cap.visible, 'switching the cut off hides its face' );
			assert.ok( section.plane.distanceToPoint( new Vector3( 0, 0, 5 ) ) > 0, 'and clips nothing' );

		} );

	} );

} );
