import * as explain from '../../../../examples/jsm/explain/index.js';
import * as sim from '../../../../examples/jsm/explain/sim/index.js';

const { BICYCLE, BicycleModel, SweptMember, SweptRing, bicycleBodies, bicycleLayout, boxSection, chainRun, createWheel, divergingScale, inkedInstances, inkedMesh, linearColor, parts, recolor, roundSection, sculpt, trail, tubeOutline, TUBE_POINTS } = explain;
const close = ( assert, a, b, eps, msg ) => assert.ok( Math.abs( a - b ) <= eps, `${ msg }: ${ a } ≈ ${ b } (±${ eps })` );

/** Volume a closed mesh encloses, positive when its faces look outwards. */
function volume( geometry ) {

	const p = geometry.attributes.position.array, index = geometry.index ? geometry.index.array : null, n = index ? index.length : p.length / 3;
	let v = 0;
	for ( let i = 0; i < n; i += 3 ) {

		const [ a, b, c ] = [ 0, 1, 2 ].map( ( k ) => ( index ? index[ i + k ] : i + k ) * 3 );
		v += ( p[ a ] * ( p[ b + 1 ] * p[ c + 2 ] - p[ b + 2 ] * p[ c + 1 ] ) + p[ a + 1 ] * ( p[ b + 2 ] * p[ c ] - p[ b ] * p[ c + 2 ] ) + p[ a + 2 ] * ( p[ b ] * p[ c + 1 ] - p[ b + 1 ] * p[ c ] ) ) / 6;

	}

	return v;

}

export default QUnit.module( 'Explain geometry', () => {

	QUnit.test( 'every export of both entry points is defined', ( assert ) => {

		for ( const [ name, module ] of [[ 'explain', explain ], [ 'sim', sim ]] ) assert.deepEqual( Object.keys( module ).filter( ( k ) => module[ k ] === undefined ), [], name );

	} );

	QUnit.test( 'sculpted solids are closed and the right size', ( assert ) => {

		const rod = sculpt.rod( [ 0, 0, 0 ], [ 3, 4, 0 ], 1, 64 );
		close( assert, volume( rod ), Math.PI * 5, 0.06, 'a rod five long' );
		const tube = sculpt.sweep( [[ 0, 0, 0 ], [ 0, 0, 10 ]], 2, { around: 64 } );
		close( assert, volume( tube ), Math.PI * 40, 0.3, 'a straight sweep' );
		const bent = sculpt.sweep( sculpt.filletPath( [[ 0, 0, 0 ], [ 40, 0, 0 ], [ 40, 40, 0 ]], 10, 0.05 ), 1, { around: 48 } );
		close( assert, volume( bent ), Math.PI * ( 60 + 5 * Math.PI ), 1.5, 'a bent tube keeps the volume of its centre line' );

	} );

	QUnit.test( 'a mitred tube ends on the cylinder it is cut against', ( assert ) => {

		const g = sculpt.sweep( [[ 0, 0, 0 ], [ 30, 0, 0 ]], 2, { startCut: { point: [ 0, 0, 0 ], axis: [ 0, 1, 0 ], radius: 5 } } ), p = g.attributes.position.array;
		let nearest = Infinity;
		for ( let i = 0; i < p.length; i += 3 ) if ( p[ i ] < 10 && Math.hypot( p[ i + 1 ], p[ i + 2 ] ) > 1.9 ) nearest = Math.min( nearest, Math.abs( Math.hypot( p[ i ], p[ i + 2 ] ) - 5 ) );
		close( assert, nearest, 0, 1e-4, 'rim on the cylinder' );

	} );

	QUnit.test( 'hullShape wraps two circles in their straight sides', ( assert ) => {

		const points = sculpt.hullShape( [[ 0, 0, 3 ], [ 10, 0, 3 ]], 64 ).getPoints();
		close( assert, Math.max( ...points.map( ( p ) => p.x ) ), 13, 0.02, 'right end' );
		close( assert, Math.max( ...points.map( ( p ) => p.y ) ), 3, 0.02, 'side' );
		assert.ok( points.every( ( p ) => Math.abs( p.y ) < 3.001 ) );

	} );

	QUnit.test( 'a swept ring is a closed solid that keeps its volume when laid down again', ( assert ) => {

		const ring = new SweptRing( [ { points: [[ - 1, 9 ], [ 1, 9 ], [ 1, 11 ], [ - 1, 11 ]] } ], { stations: 180 } );
		close( assert, volume( ring.geometry ), 2 * Math.PI * 10 * 4, 1, 'area times the path of its centroid' );
		ring.update( ( i, angle, out, base ) => {

			for ( let k = 0; k < base.length; k += 2 ) {

				out[ k ] = base[ k ] + 3;
				out[ k + 1 ] = base[ k + 1 ];

			}

		} );
		close( assert, volume( ring.geometry ), 2 * Math.PI * 10 * 4, 1, 'moved along its axle' );
		ring.geometry.computeBoundingBox();
		close( assert, ring.geometry.boundingBox.max.z, 4, 1e-5, 'by three' );

	} );

	QUnit.test( 'a swept member follows its line and takes its colour from its stress', ( assert ) => {

		for ( const [ section, area ] of [[ roundSection( 64 ), Math.PI * 4 ], [ boxSection(), 16 ]] ) {

			const m = new SweptMember( 11, section );
			for ( let i = 0; i < 11; i ++ ) {

				m.px[ i ] = i * 2;
				m.a[ i ] = m.b[ i ] = 2;
				m.s1[ i ] = 1; // squeezed on one side and stretched on the other

			}

			const scale = divergingScale( '#0000ff', '#808080', '#ff0000' );
			m.square().update( scale.linear );
			close( assert, Math.abs( volume( m.geometry ) ), area * 20, area * 0.05, 'section times length' );
			const p = m.position, c = m.tint;
			let top = 0, bottom = 0;
			for ( let i = 0; i < p.length; i += 3 ) {

				if ( p[ i + 1 ] > p[ top + 1 ] ) top = i;
				if ( p[ i + 1 ] < p[ bottom + 1 ] ) bottom = i;

			}

			assert.ok( c[ top ] > 0.9 && c[ top + 2 ] < 0.1, 'red on top' );
			assert.ok( c[ bottom + 2 ] > 0.9 && c[ bottom ] < 0.1, 'blue underneath' );

		}

	} );

	QUnit.test( 'a diverging scale meets its three colours and clamps beyond its ends', ( assert ) => {

		const s = divergingScale( '#00f', '#808080', '#f00' );
		assert.deepEqual( [ s.at( - 1 ), s.at( 0 ), s.at( 1 ), s.at( 7 ) ], [ '#0000ff', '#808080', '#ff0000', '#ff0000' ] );
		assert.deepEqual( linearColor( '#fff' ), [ 1, 1, 1 ] );

	} );

	QUnit.test( 'recolor changes a part and its outline', ( assert ) => {

		const m = inkedMesh( parts.revolve( [[ 0, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ]], 12 ), { color: '#ff0000', cap: 'none' } );
		recolor( m, '#0000ff' );
		assert.ok( m.material.color.b > 0.99 && m.material.color.r < 0.01 );
		for ( const child of m.children ) {

			const c = child.material.isLineMaterial ? child.material.color : child.material.uniforms.color.value;
			assert.ok( c.b > 0.1 && c.b < 0.6 && c.r < 0.01, 'a darker blue' );

		}

	} );

	QUnit.test( 'the creases of inked instances follow each copy', ( assert ) => {

		const g = parts.extrude( parts.polygon( [[ 0, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ]] ), 1 ), many = inkedInstances( g, 3 ), m = many.instanceMatrix.array;
		for ( let i = 0; i < 3; i ++ ) m.set( [ 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, i * 10, 0, 0, 1 ], i * 16 );
		many.updateInk();
		const lines = many.children.find( ( c ) => c.material.isLineMaterial ).geometry.attributes.instanceStart.data.array, per = lines.length / 3;
		assert.ok( per >= 12 * 6, 'at least the twelve edges of a cube' );
		for ( let i = 0; i < 3; i ++ ) {

			let lo = Infinity, hi = - Infinity;
			for ( let k = i * per; k < ( i + 1 ) * per; k += 3 ) {

				lo = Math.min( lo, lines[ k ] );
				hi = Math.max( hi, lines[ k ] );

			}

			close( assert, lo, i * 10, 1e-5, `copy ${ i } starts` );
			close( assert, hi, i * 10 + 1, 1e-5, `copy ${ i } ends` );

		}

	} );

	QUnit.test( 'a wheel squashes where it meets the ground and nowhere else', ( assert ) => {

		const wheel = createWheel( { stations: 48 } ), round = new Float32Array( TUBE_POINTS * 4 ), flat = new Float32Array( TUBE_POINTS * 4 );
		assert.strictEqual( wheel.spokes.length, 32 );
		tubeOutline( 0, round );
		tubeOutline( 5, flat );
		close( assert, Math.max( ...round.filter( ( v, i ) => i % 2 === 1 ) ) - Math.max( ...flat.filter( ( v, i ) => i % 2 === 1 ) ), 5, 1e-3, 'the crown comes in by the squash' );
		assert.ok( Math.max( ...flat.filter( ( v, i ) => i % 2 === 0 ) ) > Math.max( ...round.filter( ( v, i ) => i % 2 === 0 ) ), 'and the sides bulge' );

	} );

	QUnit.module( 'BicycleModel', () => {

		QUnit.test( 'it stands on its wheels with its weight between them', ( assert ) => {

			const bike = new BicycleModel();
			bike.pose( { distance: 0 } );
			close( assert, bike.contactRear.x, 0, 1e-6, 'rear tyre on the origin' );
			close( assert, bike.contactFront.x, BICYCLE.wheelbase, 0.01, 'front tyre a wheelbase ahead' );
			close( assert, bike.contactRear.y, 0, 1e-6, 'on the ground' );
			close( assert, bike.contactFront.y, 0, 1e-3, 'on the ground' );
			assert.ok( bike.com.x > 300 && bike.com.x < 600 && bike.com.y > 800 && bike.com.y < 1200, 'centre of mass of bicycle and rider' );
			close( assert, bike.mass, BICYCLE.riderMass + BICYCLE.bikeMass, 1e-9, 'mass' );

		} );

		QUnit.test( 'leaning moves its centre of mass to that side and keeps its tyres down', ( assert ) => {

			const bike = new BicycleModel();
			bike.pose( { lean: 0 } );
			const upright = bike.com.clone();
			bike.pose( { lean: 0.3 } );
			close( assert, bike.com.z, upright.y * Math.sin( 0.3 ), 40, 'to the right by the sine of the lean' );
			assert.ok( bike.com.y < upright.y, 'and lower' );
			assert.ok( Math.abs( bike.contactRear.y ) < 0.5 && Math.abs( bike.contactFront.y ) < 3, 'still on the ground' );

		} );

		QUnit.test( 'its steering bodies agree with its geometry', ( assert ) => {

			const b = bicycleBodies();
			close( assert, b.c * 1000, trail(), 1e-6, 'trail' );
			assert.strictEqual( b.mB, BICYCLE.riderMass + 5.3 );
			assert.strictEqual( bicycleBodies( { rider: false, change: { IRyy: 0 } } ).IRyy, 0 );
			const [ slow, fast ] = sim.steadyBand( sim.bicycleMatrices( bicycleBodies( { rider: false } ) ) );
			assert.ok( slow > 2 && fast > slow && fast < 9, `stands by itself from ${ slow.toFixed( 1 ) } to ${ fast.toFixed( 1 ) } m/s` );

		} );

		QUnit.test( 'the chain runs tangent to both sprockets', ( assert ) => {

			const L = bicycleLayout(), r = chainRun( L ), TAU = Math.PI * 2, R = BICYCLE.chainring * BICYCLE.chainPitch / TAU, C = BICYCLE.sprocket * BICYCLE.chainPitch / TAU;
			const dx = L.bb[ 0 ] + R * r.nx - L.rear[ 0 ] - C * r.nx, dy = L.bb[ 1 ] + R * r.ny - L.rear[ 1 ] - C * r.ny;
			close( assert, dx * r.nx + dy * r.ny, 0, 1e-6, 'the run is square to both radii' );
			assert.ok( dx * r.dx + dy * r.dy > 0 && r.ny > 0, 'forward, along the top' );

		} );

	} );

} );
