/**
 * Sockets for cables: displays, power and fans. They follow the same convention as `electronics`: each stands on its
 * board at z = 0 with Z pointing away from it, and returns one geometry per material, in millimetres.
 *
 * @module explain/sockets
 */

import { Matrix4, Path, Shape } from 'naz.js';
import { extrude, polygon } from './parts.js';
import { block, fuse, rectangle, rod, shift, sheetLead } from './electronics.js';

/** Turns a piece drawn in X and Z, with its depth along Z, so that the depth runs along Y. */
const upright = /*@__PURE__*/ new Matrix4().makeRotationX( Math.PI / 2 );

/** Turns a piece that opens towards -Y so that it opens towards -X. */
const sideways = /*@__PURE__*/ new Matrix4().makeRotationZ( - Math.PI / 2 );

/** An outline in X and Z carried along Y from `y0` to `y1`. */
const prism = ( shape, y0, y1 ) => shift( extrude( shape, y1 - y0, { curveSegments: 8 } ), upright ).translate( 0, ( y0 + y1 ) / 2, 0 );

const hole = ( points ) => {

	const p = new Path();
	points.forEach( ( [ x, y ], i ) => i === 0 ? p.moveTo( x, y ) : p.lineTo( x, y ) );
	p.closePath();
	return p;

};

const lifted = ( points, z ) => points.map( ( [ x, y ] ) => [ x, y + z ] );

/**
 * A folded shell that is open at the front, a tongue inside it, and a row of leads behind.
 *
 * @param {Array<Array<number>>} mouth - Outline of the opening in X and Z, anticlockwise.
 */
function shelled( { mouth, width, depth, height, tongue, contacts, pitch, leads } ) {

	const t = 0.35, ring = new Shape(), reach = 2.6, steel = [], dark = [], metal = [], gold = [];
	rectangle( width, height, 0, 0.5, 3 ).forEach( ( [ x, z ], i ) => i === 0 ? ring.moveTo( x, z + height / 2 ) : ring.lineTo( x, z + height / 2 ) );
	ring.closePath();
	ring.holes.push( hole( mouth ) );
	steel.push( prism( ring, 0, depth - 3 ) );
	dark.push( block( width - 2 * t, 0.4, t, height - t, { y: depth - 3.2 } ), block( width * 0.98, 3, 0.1, height * 0.92, { y: depth - 1.5 } ) );
	const [ tw, tz, th ] = tongue;
	dark.push( block( tw, depth - 4.5, tz - th / 2, tz + th / 2, { y: 1.2 + ( depth - 4.5 ) / 2 } ) );
	for ( let i = 0; i < contacts; i ++ ) gold.push( block( pitch * 0.5, depth - 5.5, tz + th / 2 - 0.02, tz + th / 2 + 0.06, { x: ( i - ( contacts - 1 ) / 2 ) * pitch, y: 1.5 + ( depth - 5.5 ) / 2 } ) );
	for ( let i = 0; i < leads; i ++ ) metal.push( block( 0.26, reach, 0, 0.18, { x: ( i - ( leads - 1 ) / 2 ) * 0.5, y: depth + reach / 2 - 0.3 } ) );
	// the spring tongues cut into the top of the shell
	for ( const x of [ - 1, 1 ] ) for ( const d of [ - 0.8, 0.8 ] ) dark.push( block( 0.3, depth * 0.36, height - 0.01, height + 0.02, { x: x * width * 0.17 + d, y: depth * 0.34 } ) );
	const out = { steel: fuse( steel ), plastic: fuse( dark ), gold: fuse( gold ), metal: fuse( metal ) };
	for ( const key in out ) shift( out[ key ], sideways );
	return out;

}

/**
 * A DisplayPort socket that opens towards -X, with its front edge at x = 0.
 *
 * @param {Object} [o]
 * @param {number} [o.width=17] - Along the board's edge.
 * @param {number} [o.depth=14] - From its mouth to the back of its moulding.
 * @param {number} [o.height=6.2]
 * @return {{steel: BufferGeometry, plastic: BufferGeometry, gold: BufferGeometry, metal: BufferGeometry}}
 */
export function displayPort( { width = 17, depth = 14, height = 6.2 } = {} ) {

	// the plug fits one way round, because one corner of the mouth is cut off
	const w = 8.05, h = 2.4, mouth = lifted( [[ - w + 2, - h ], [ w, - h ], [ w, h ], [ - w, h ], [ - w, - h + 2 ]], height / 2 );
	return shelled( { mouth, width, depth, height, tongue: [ 12, height * 0.34, 1.2 ], contacts: 10, pitch: 1, leads: 20 } );

}

/**
 * An HDMI socket that opens towards -X, with its front edge at x = 0.
 *
 * @param {Object} [o]
 * @param {number} [o.width=15]
 * @param {number} [o.depth=11.8]
 * @param {number} [o.height=6.2]
 * @return {{steel: BufferGeometry, plastic: BufferGeometry, gold: BufferGeometry, metal: BufferGeometry}}
 */
export function hdmi( { width = 15, depth = 11.8, height = 6.2 } = {} ) {

	const w = 7, h = 2.28, mouth = lifted( [[ - w + 2, - h ], [ w - 2, - h ], [ w - 1.5, - h + 0.8 ], [ w, - h + 1.5 ], [ w, h ], [ - w, h ], [ - w, - h + 1.5 ], [ - w + 1.5, - h + 0.8 ]], height / 2 );
	return shelled( { mouth, width, depth, height, tongue: [ 11, height / 2 + 0.2, 1.1 ], contacts: 10, pitch: 1, leads: 19 } );

}

/**
 * A socket for a supplementary power cable that opens towards +Y, with its front at y = 0: two rows of square chambers,
 * some with cut corners so that the plug fits one way round, and square pins that bend down into the board behind it.
 *
 * @param {Object} [o]
 * @param {number} [o.columns=3] - Chambers in a row: 3 for six contacts, 4 for eight.
 * @param {number} [o.pitch=4.2]
 * @param {number} [o.width] - Of the moulding.
 * @param {number} [o.depth=12.8]
 * @param {number} [o.height=9.6]
 * @param {Array<number>} [o.rows=[ - 14.6, - 18.8 ]] - Where the two rows of pins enter the board, as y.
 * @param {number} [o.lift=0.6] - Gap between the moulding and the board.
 * @return {{plastic: BufferGeometry, metal: BufferGeometry}}
 */
export function powerSocket( { columns = 3, pitch = 4.2, width = columns * pitch + 2.2, depth = 12.8, height = 9.6, rows = [ - 14.6, - 18.8 ], lift = 0.6 } = {} ) {

	const front = new Shape(), metal = [], middle = lift + height / 2;
	rectangle( width, height, 0 ).forEach( ( [ x, z ], i ) => i === 0 ? front.moveTo( x, z + middle ) : front.lineTo( x, z + middle ) );
	front.closePath();
	for ( let row = 0; row < 2; row ++ ) for ( let i = 0; i < columns; i ++ ) {

		const x = ( i - ( columns - 1 ) / 2 ) * pitch, z = middle + ( row - 0.5 ) * pitch, s = 1.85, c = ( i + row ) % 2 === 0 ? 0.9 : 0.01, k = row === 0 ? - 1 : 1;
		const points = [[ - s, - s * k ], [ s, - s * k ], [ s, ( s - c ) * k ], [ s - c, s * k ], [ - s + c, s * k ], [ - s, ( s - c ) * k ]].map( ( [ a, b ] ) => [ x + a, z + b ] );
		front.holes.push( hole( k > 0 ? points : points.reverse() ) );
		// the lower row of contacts bends into the near row of holes
		const path = [[ - 3, z ], [ rows[ row ], z ], [ rows[ row ], - 1.9 ]];
		metal.push( shift( sheetLead( path, 1.1, 1.1, 0.9 ), new Matrix4().makeBasis( { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 0 } ) ).translate( x, 0, 0 ) );

	}

	const latch = block( pitch * 0.82, 2.4, middle + height / 2, middle + height / 2 + 1.5, { y: - 1.2 } );
	return { plastic: fuse( [ prism( front, - depth + 2.4, 0 ), block( width, 2.4, lift, lift + height, { y: - depth + 1.2 } ), latch ] ), metal: fuse( metal ) };

}

/**
 * An upright socket for a small cable, such as that of a fan: a tub with a slot in one long wall, and a row of pins.
 *
 * @param {Object} [o]
 * @param {number} [o.count=4]
 * @param {number} [o.pitch=2]
 * @param {number} [o.width] - Along X, the way its pins are in line.
 * @param {number} [o.depth=4.9]
 * @param {number} [o.height=6]
 * @return {{plastic: BufferGeometry, metal: BufferGeometry}}
 */
export function wireSocket( { count = 4, pitch = 2, width = count * pitch + 2.4, depth = 4.9, height = 6 } = {} ) {

	const t = 0.7, w = width / 2, d = depth / 2, slot = Math.max( 1.2, w * 0.5 ), metal = [];
	const wall = polygon( [[ - w, - d ], [ w, - d ], [ w, d ], [ slot, d ], [ slot, d - t ], [ w - t, d - t ], [ w - t, - d + t ], [ - w + t, - d + t ], [ - w + t, d - t ], [ - slot, d - t ], [ - slot, d ], [ - w, d ]] );
	for ( let i = 0; i < count; i ++ ) metal.push( rod( 0.32, - 1.6, height - 1.4, ( i - ( count - 1 ) / 2 ) * pitch, - d * 0.1 ) );
	return { plastic: fuse( [ extrude( wall, height - 0.9 ).translate( 0, 0, 0.9 + ( height - 0.9 ) / 2 ), block( width, depth, 0.05, 0.95 ) ] ), metal: fuse( metal ) };

}
