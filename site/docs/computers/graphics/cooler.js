// The cooler: a frame that lies on the board, the plate that touches the processor, its fins, a fan that draws air in from
// above, the shell over all of it, the bracket that holds the card in its case, and the plate on the back. The corners of the shell were
// found from four photographs taken from different sides, which agree to about a millimetre.
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Matrix4, Mesh, Path, Shape, ShapeGeometry, Vector3 } from 'naz.js';
import { HeadlightMaterial, electronics, inkEdges, inkedMesh, lettering, parts } from 'naz.js/explain';
import { MEMORY, ORIGIN } from './layouts/board.js';

const { block, fuse, shift } = electronics, DEG = Math.PI / 180, TAU = Math.PI * 2;
const X = ( x ) => x - ORIGIN[ 0 ], Y = ( y ) => ORIGIN[ 1 ] - y, MIDDLE = 48.05;

const SILVER = '#CDD0D3', BLACK = '#45484E', DARK = '#33353A', STEEL = '#D8DADC', NICKEL = '#C9CBCA', FIN = '#D3D6D8', PAD = '#CFD8BE', BRACKET = '#6E6A72', GREEN = '#76B82A';

/** Middle of the fan, on the board, and the height of the ring around its opening. */
export const FAN = { x: X( 192.4 ), y: Y( MIDDLE ), top: 31.6, blades: 53, inner: 26.4, outer: 34.6, base: 8.6 };

/** Heights of the layers over the processor: the underside and top of the plate that touches it, and the top of the fins. */
export const STACK = { contact: 2.56, plate: 5.6, fins: 28.6 };

const ink = ( g, color, width = 1 ) => inkedMesh( g, { color, cap: 'none', width } );
const flatMesh = ( g, color ) => new Mesh( g, new HeadlightMaterial( { color, cap: 'none' } ) );

/** A thin wall that can be seen from both of its sides, in one colour on the outside and another on the inside. */
function wallMesh( g, color, inside = color ) {

	const mesh = new Mesh( g, new HeadlightMaterial( { color, cap: 'flat', capColor: inside, strength: 0.12 } ) );
	mesh.material.side = DoubleSide;
	return mesh;

}

/** A shape from x, y pairs measured from the corner of the board. */
function plan( points, holes = [] ) {

	const s = new Shape(), draw = ( p, list ) => {

		for ( let i = 0; i < list.length; i += 2 ) i === 0 ? p.moveTo( X( list[ 0 ] ), Y( list[ 1 ] ) ) : p.lineTo( X( list[ i ] ), Y( list[ i + 1 ] ) );
		p.closePath();
		return p;

	};

	draw( s, points );
	for ( const h of holes ) s.holes.push( draw( new Path(), h ) );
	return s;

}

const sheet = ( shape, z0, z1, segments = 24 ) => parts.extrude( shape, z1 - z0, { curveSegments: segments } ).translate( 0, 0, ( z0 + z1 ) / 2 );

// --- the faceted shell -------------------------------------------------------------

const LIGHT = new Vector3( - 0.42, 0.5, 0.76 ).normalize(), _a = new Vector3(), _b = new Vector3(), _n = new Vector3();

/** A colour made lighter or darker by the way a face is turned. */
function toned( color, normal ) {

	const n = parseInt( color.slice( 1 ), 16 ), k = 0.74 + 0.32 * Math.max( 0, normal.dot( LIGHT ) );
	return '#' + [ 16, 8, 0 ].map( ( s ) => Math.min( 255, Math.round( ( ( n >> s ) & 255 ) * k ) ).toString( 16 ).padStart( 2, '0' ) ).join( '' );

}

/** Collects flat faces, each in a tone of its own, under one set of outlines. */
class Facets {

	constructor() {

		this.group = new Group();
		this.all = [];
		this.byTone = {};

	}

	/**
	 * @param {string} color
	 * @param {Array<number>} toward - Roughly the way the face looks.
	 * @param {...Array<number>} points - Corners of a convex face in the model's coordinates.
	 */
	add( color, toward, ...points ) {

		const n = _n.set( 0, 0, 0 );
		for ( let i = 1; i + 1 < points.length; i ++ ) n.add( _a.fromArray( points[ i ] ).sub( _b.fromArray( points[ 0 ] ) ).cross( new Vector3().fromArray( points[ i + 1 ] ).sub( _b ) ) );
		n.normalize();
		const list = n.x * toward[ 0 ] + n.y * toward[ 1 ] + n.z * toward[ 2 ] < 0 ? points.slice().reverse() : points;
		if ( list !== points ) n.negate();
		const tone = toned( color, n ), out = this.byTone[ tone ] = this.byTone[ tone ] || [];
		for ( let i = 1; i + 1 < list.length; i ++ ) for ( const p of [ list[ 0 ], list[ i ], list[ i + 1 ] ] ) {

			out.push( ...p );
			this.all.push( ...p );

		}

	}

	finish( line, width = 0.9 ) {

		const solid = ( positions ) => {

			const g = new BufferGeometry();
			g.setAttribute( 'position', new Float32BufferAttribute( positions, 3 ) );
			g.computeVertexNormals();
			return g;

		};

		for ( const tone in this.byTone ) {

			this.group.add( wallMesh( solid( this.byTone[ tone ] ), tone, '#6B6E73' ) );

		}

		this.group.add( inkEdges( solid( this.all ), { threshold: 9, width, color: line } ) );
		return this.group;

	}

}

/** Text engraved along a line, flat at a height; the place is measured from the corner of the board. */
const letters = ( text, x, y, size, z, { angle = 0, down = false, width = 0.15, align = 'center', stretch = 1 } = {} ) => {

	const lines = lettering.strokes( text, { x: X( x ), y: down ? - Y( y ) : Y( y ), size, angle, align, stretch } );
	return lettering.ribbon( down ? lines.map( ( l ) => l.map( ( v, i ) => i % 2 ? - v : v ) ) : lines, size * width, { z, down, round: 6 } );

};

/** A countersunk screw with a hexagonal socket, its head at the given height. */
function screw( list, r ) {

	const heads = [], sockets = [];
	for ( const [ x, y, z ] of list ) {

		heads.push( parts.revolve( [[ 0, - 3 ], [ r * 0.5, - 3 ], [ r * 0.5, - 1 ], [ r, - 0.4 ], [ r, 0 ], [ r * 0.55, 0.12 ], [ 0, 0.12 ]], 24 ).rotateX( Math.PI / 2 ).translate( X( x ), Y( y ), z ) );
		sockets.push( electronics.rod( r * 0.36, z, z + 0.16, X( x ), Y( y ) ) );

	}

	const g = new Group();
	g.add( ink( fuse( heads ), STEEL, 0.7 ), flatMesh( fuse( sockets ), DARK ) );
	return g;

}

/** The shell: cast aluminium in facets around a window, with a black part that holds the fan's opening. */
function shellModel() {

	const root = new Group(), silver = new Facets(), black = new Facets(), glass = [];
	// a point given by its x, its distance from the middle line on one side of it, and its height
	for ( const s of [ - 1, 1 ] ) {

		const p = ( x, v, z ) => [ X( x ), Y( MIDDLE + s * v ), z ], up = [ 0, 0, 1 ], out = [ 0, - s, 0.2 ];
		const A = p( 0.9, 39.9, 32 ), W = p( 36.9, 29.5, 33.9 ), V = p( 32.9, 0, 34.4 ), start = p( 0.9, 0, 33 ), C = p( 52.5, 40.3, 29.6 ), E = p( 157.3, 42.6, 35.3 ), G = p( 94.1, 25.2, 32.8 ), H = p( 126.5, 33.6, 33.1 ), I = p( 139.3, 23.1, 31.8 ), J = p( 142, 25.3, 33.6 ), N = p( 48.9, 28.9, 32.6 );
		const K = p( 143.8, 48.3, 27.6 ), R = p( 226.3, 42.5, 35.5 ), U = p( 242.7, 25.6, 33.6 ), P = p( 257, 39.1, 33.9 ), Q = p( 265.4, 22.8, 33.5 ), D = p( 264.5, 48.1, 18.8 ), c = p( 266.3, 43.5, 21 ), n = p( 261.9, 37.2, 25 ), O = p( 192.2, 40.5, 36 ), L = p( 134.2, 0, 34 );
		const b = p( 54.6, 48.5, 18.3 ), a = s > 0 ? p( 12, 47.6, 27 ) : p( 0.9, 41.5, 30 ), t = p( 71.1, 49, 19.5 ), t2 = p( 208.2, 49, 18.9 );

		silver.add( SILVER, up, start, A, W );
		silver.add( SILVER, up, start, W, V );
		silver.add( SILVER, up, A, C, N );
		silver.add( SILVER, up, A, N, W );
		silver.add( SILVER, up, C, G, N );
		silver.add( SILVER, up, C, H, G );
		silver.add( SILVER, up, C, E, H );
		silver.add( SILVER, up, G, H, I );
		silver.add( SILVER, up, H, J, I );
		silver.add( SILVER, up, H, E, J );
		if ( s > 0 ) {

			// the corner over the slot's side carries a foot that reaches down to the edge of the board
			const l = p( 0.9, 48.6, 32.2 ), k = p( 12, 45, 33 ), m = p( 12, 41, 33.2 );
			silver.add( SILVER, up, A, m, k, l );
			silver.add( SILVER, out, m, C, b, a );
			silver.add( SILVER, [ 1, 0, 0.2 ], m, k, a );
			silver.add( SILVER, out, k, l, p( 0.9, 48.6, 27 ), a );
			const y = MIDDLE + 48.6, foot = [[ y, 27 ], [ 106.4, 15 ], [ 106.4, 0.4 ], [ y, 0.4 ]];
			for ( let i = 0; i < 4; i ++ ) {

				const [ y0, z0 ] = foot[ i ], [ y1, z1 ] = foot[ ( i + 1 ) % 4 ];
				black.add( BLACK, i === 0 ? [ 0, - 1, 1 ] : i === 1 ? [ 0, - 1, 0 ] : i === 2 ? [ 0, 0, - 1 ] : [ 0, 1, 0 ], [ X( 0.9 ), Y( y0 ), z0 ], [ X( 0.9 ), Y( y1 ), z1 ], [ X( 14.8 ), Y( y1 ), z1 ], [ X( 14.8 ), Y( y0 ), z0 ] );

			}

			for ( const x of [ 0.9, 14.8 ] ) black.add( BLACK, [ x - 7, 0, 0 ], ...foot.map( ( [ y0, z0 ] ) => [ X( x ), Y( y0 ), z0 ] ) );

		} else {

			silver.add( SILVER, out, A, C, b, a );
			black.add( BLACK, out, a, b, p( 0.9, 48.2, 15 ) );

		}

		// the long side, and the two lugs that its screws go through
		silver.add( SILVER, out, C, b, t );
		silver.add( SILVER, out, C, t, K );
		silver.add( SILVER, out, C, K, E );
		silver.add( SILVER, out, b, p( 69.6, 49.6, 7.7 ), p( 85, 49.6, 9.4 ), t );
		silver.add( SILVER, out, p( 176.9, 49.6, 9.4 ), p( 189.4, 49.6, 7.7 ), t2, p( 191.4, 49, 19.5 ) );
		silver.add( SILVER, out, p( 85, 49.5, 9.4 ), p( 85, 49.5, 11 ), p( 176.9, 49.5, 11 ), p( 176.9, 49.5, 9.4 ) );

		// the far end: a corner on each side and a plate between them that lies a little lower
		silver.add( SILVER, up, R, P, U );
		silver.add( SILVER, up, P, Q, U );
		silver.add( SILVER, out, R, D, P );
		silver.add( SILVER, out, R, t2, D );
		silver.add( SILVER, out, R, p( 191.4, 49, 19.5 ), t2 );
		silver.add( SILVER, [ 1, 0, 0 ], P, D, c );
		silver.add( SILVER, [ 1, 0, 0 ], P, c, n );
		silver.add( SILVER, [ 1, 0, 0 ], P, n, Q );
		silver.add( SILVER, [ 1, 0, 0 ], n, p( 261.5, 22, 30 ), Q );
		silver.add( SILVER, up, p( 242.7, 25.4, 32.8 ), p( 261.8, 20.7, 32.6 ), p( 264.4, 0, 34 ), p( 248.2, 0, 33.2 ) );
		silver.add( SILVER, [ 0, s, 0 ], U, Q, p( 261.8, 20.7, 32.6 ), p( 242.7, 25.4, 32.8 ) );
		silver.add( SILVER, [ 1, 0, 0 ], p( 261.8, 20.7, 32.6 ), p( 264.4, 0, 34 ), p( 265.4, 0, 26 ), p( 263.6, 21, 26 ) );

		// black: the facets over the long side, and the wall under everything
		black.add( BLACK, out, K, O, E );
		black.add( BLACK, out, K, p( 191.4, 49, 19.5 ), O );
		black.add( BLACK, out, O, p( 191.4, 49, 19.5 ), R );
		const wall = s > 0 ? [[ 14.8, 0.4 ], [ 264.5, 0.4 ], [ 264.5, 18.8 ], [ 208.2, 18.9 ], [ 191.4, 19.5 ]] : [[ 63, 0.4 ], [ 223, 0.4 ], [ 223, 11.4 ], [ 264.5, 11.4 ], [ 264.5, 18.8 ], [ 208.2, 18.9 ], [ 191.4, 19.5 ]];
		const side = new Shape();
		[ ...wall, [ 143.8, 27.6 ], [ 71.1, 19.5 ], [ 54.6, 18.3 ], ...( s > 0 ? [[ 14.8, 26.4 ]] : [[ 0.9, 15 ], [ 0.9, 4 ], [ 63, 4 ]] ) ].forEach( ( [ x, z ], i ) => i === 0 ? side.moveTo( X( x ), z ) : side.lineTo( X( x ), z ) );
		side.closePath();
		const q = new ShapeGeometry( side ).toNonIndexed().attributes.position.array, yy = Y( MIDDLE + s * 48.2 );
		for ( let i = 0; i < q.length; i += 9 ) black.add( BLACK, out, ...[ 0, 3, 6 ].map( ( k ) => [ q[ i + k ], yy, q[ i + k + 1 ] ] ) );

		for ( const points of [[ V, W, N, G, I, L ]] ) glass.push( points );
		black.add( DARK, [ 1, 0, 0 ], p( 264.6, 0, 1 ), p( 264.6, 47.8, 1 ), p( 264.6, 47.8, 18.6 ), p( 264.6, 37, 24.6 ), p( 264.6, 21, 25.6 ), p( 264.6, 0, 25.6 ) );

	}

	// the black face around the opening: an octagon cut by a circle and by four triangles with sunken middles
	const face = [[ 134.2, 0, 34 ], [ 139.3, - 23.1, 31.8 ], [ 142, - 25.3, 33.6 ], [ 157.3, - 42.6, 35.3 ], [ 192.2, - 40.5, 36 ], [ 226.3, - 42.5, 35.5 ], [ 242.7, - 25.6, 33.6 ], [ 248.2, 0, 34 ], [ 242.7, 25.6, 33.6 ], [ 226.3, 42.5, 35.5 ], [ 192.2, 40.5, 36 ], [ 157.3, 42.6, 35.3 ], [ 142, 25.3, 33.6 ], [ 139.3, 23.1, 31.8 ]];
	const corners = face.map( ( [ x, v, z ] ) => [ X( x ), Y( MIDDLE + v ), z ] );
	const lip = 34.9, known = corners.concat( Array.from( { length: 24 }, ( _, i ) => [ FAN.x + 38 * Math.cos( i / 24 * TAU ), FAN.y + 38 * Math.sin( i / 24 * TAU ), lip ] ) );
	const height = ( x, y ) => {

		// between the rim and the edge the face runs smoothly from one to the other
		let sum = 0, weight = 0;
		for ( const [ a, b, z ] of known ) {

			const w = 1 / Math.pow( 0.01 + ( a - x ) ** 2 + ( b - y ) ** 2, 2 );
			sum += w * z;
			weight += w;

		}

		return sum / weight;

	};

	const outline = new Shape();
	corners.forEach( ( [ x, y ], i ) => i === 0 ? outline.moveTo( x, y ) : outline.lineTo( x, y ) );
	outline.closePath();
	const opening = new Path();
	opening.absarc( FAN.x, FAN.y, 37.6, 0, TAU, true );
	outline.holes.push( opening );
	for ( const [ left, s ] of [[ true, - 1 ], [ true, 1 ], [ false, - 1 ], [ false, 1 ]] ) {

		const list = ( left ? [[ 143.5, 23.6 ], [ 159.5, 26.6 ], [ 149.4, 3.4 ]] : [[ 240.6, 23.8 ], [ 225.4, 26.6 ], [ 235.4, 3.4 ]] ).map( ( [ x, v ] ) => [ X( x ), Y( MIDDLE + s * v ) ] ), hollow = new Path();
		list.forEach( ( [ x, y ], i ) => i === 0 ? hollow.moveTo( x, y ) : hollow.lineTo( x, y ) );
		hollow.closePath();
		outline.holes.push( hollow );
		const deep = [ X( left ? 149.7 : 234.6 ), Y( MIDDLE + s * 17.1 ), 30.8 ], rim = list.map( ( [ x, y ] ) => [ x, y, height( x, y ) ] );
		for ( let i = 0; i < 3; i ++ ) black.add( BLACK, [ 0, 0, 1 ], rim[ i ], rim[ ( i + 1 ) % 3 ], deep );

	}

	const tri = new ShapeGeometry( outline, 24 ).toNonIndexed().attributes.position.array;
	const top = new BufferGeometry(), raised = [];
	for ( let i = 0; i < tri.length; i += 3 ) raised.push( tri[ i ], tri[ i + 1 ], height( tri[ i ], tri[ i + 1 ] ) );
	top.setAttribute( 'position', new Float32BufferAttribute( raised, 3 ) );
	top.computeVertexNormals();
	root.add( wallMesh( top, toned( BLACK, new Vector3( 0, 0, 1 ) ), '#33353A' ), inkEdges( top, { threshold: 40, width: 0.9, color: '#1C1D20' } ) );
	const throat = parts.revolve( [[ 35.9, 31 ], [ 37.6, 31 ], [ 37.6, lip ], [ 36.6, lip ], [ 35.9, 32.4 ]], 96 ).rotateX( Math.PI / 2 ).translate( FAN.x, FAN.y, 0 );
	const ring = parts.revolve( [[ 32.9, 30.6 ], [ 35.9, 30.6 ], [ 35.9, FAN.top + 0.6 ], [ 33.4, FAN.top ], [ 32.9, FAN.top - 0.4 ]], 96 ).rotateX( Math.PI / 2 ).translate( FAN.x, FAN.y, 0 );
	root.add( ink( throat, DARK ), ink( ring, '#E6E8E9' ) );
	root.add( silver.finish( '#6F7377' ), black.finish( '#1C1D20' ) );

	// the window: two halves that meet on the middle line
	const pane = [];
	for ( const points of glass ) {

		const lower = points.map( ( [ x, y, z ] ) => [ x, y, z - 1.4 ] );
		for ( let i = 1; i + 1 < lower.length; i ++ ) {

			const [ p0, p1, p2 ] = [ lower[ 0 ], lower[ i ], lower[ i + 1 ] ], turn = ( p1[ 0 ] - p0[ 0 ] ) * ( p2[ 1 ] - p0[ 1 ] ) - ( p1[ 1 ] - p0[ 1 ] ) * ( p2[ 0 ] - p0[ 0 ] );
			pane.push( ...p0, ...( turn > 0 ? p1 : p2 ), ...( turn > 0 ? p2 : p1 ) );

		}

	}

	const clear = new BufferGeometry();
	clear.setAttribute( 'position', new Float32BufferAttribute( pane, 3 ) );
	clear.computeVertexNormals();
	const window_ = flatMesh( clear, '#17181B' );
	window_.material.transparent = true;
	window_.material.side = DoubleSide;
	window_.material.depthWrite = false;
	window_.material.uniforms.opacity.value = 0.86;
	window_.renderOrder = 3;
	root.add( window_ );

	// the upper edges of the fins, which catch the light behind the dark window; each fin is hooked to the next in four places
	const edges = [];
	for ( let i = - 11; i <= 11; i ++ ) {

		const v = Math.abs( i * 2.21 ), from = 33.6 + 4 * v / 29.5, to = Math.min( 134 + 5 * v / 23, 138.8 ), stops = [ from, 51, 64.3, 118, 131.2, to ], y = Y( MIDDLE ) + i * 2.21;
		if ( v > 23.5 ) continue;
		for ( let k = 0; k < 5; k ++ ) edges.push( [ X( stops[ k ] + 0.35 ), y, X( stops[ k + 1 ] - 0.35 ), y ] );

	}

	const lines = flatMesh( lettering.ribbon( edges, 0.24, { z: 30.2, round: 4 } ), '#8E9296' );
	lines.renderOrder = 4;
	lines.material.transparent = true;
	root.add( lines );

	// the groove that lets air out in front of the window, two small openings beside it, the screws, and the name of the card
	const dark = [], poly = ( points ) => {

		for ( let i = 1; i + 1 < points.length; i ++ ) dark.push( ...points[ 0 ], ...points[ i ], ...points[ i + 1 ] );

	};

	for ( const s of [ - 1, 1 ] ) {

		const p = ( x, v, z ) => [ X( x ), Y( MIDDLE + s * v ), z ];
		poly( [ p( 31.4, 27.7, 33.75 ), p( 32.5, 27.7, 33.8 ), p( 28.2, 0, 34.2 ), p( 27.1, 0, 34.15 ) ] );
		// each opening lies a hair above the face that it is cut in
		const over = ( x, v ) => p( x, v, 42.13 - 0.0446 * x - 0.2491 * v );
		poly( [ over( 46.8, 39.4 ), over( 51.6, 39.4 ), over( 48.6, 30 ), over( 43.4, 31.2 ) ] );

	}

	const gaps = new BufferGeometry();
	gaps.setAttribute( 'position', new Float32BufferAttribute( dark, 3 ) );
	gaps.computeVertexNormals();
	root.add( wallMesh( gaps, '#1B1C1F' ), screw( [[ 59.7, 16, 32.2 ], [ 124.6, 18.9, 33.3 ], [ 59.7, 80.1, 32.2 ], [ 124.6, 77.2, 33.3 ]], 3 ), screw( [[ 154.1, 16.8, 35.4 ], [ 230.3, 16.8, 35.2 ], [ 154.1, 79.3, 35.4 ], [ 230.3, 79.3, 35.2 ]], 2.3 ) );
	const name = fuse( [ letters( 'GTX', 10.4, 62.6, 8, 33.65, { angle: 90, width: 0.2, stretch: 0.93 } ), letters( '1080', 10.4, 33.6, 8, 33.65, { angle: 90, width: 0.2, stretch: 0.82 } ), letters( 'Ti', 8.9, 16, 5.2, 32.9, { angle: 90, width: 0.22, stretch: 0.8 } ) ] );
	root.add( flatMesh( name, DARK ) );

	// on the long side away from the slot
	const maker = letters( 'GEFORCE GTX', 131, 0, 6.6, 0, { width: 0.17, stretch: 1.1 } ).applyMatrix4( new Matrix4().makeRotationX( Math.PI / 2 ) ), p = maker.attributes.position;
	for ( let i = 0; i < p.count; i ++ ) p.setXYZ( i, 2 * X( 131 ) - p.getX( i ), Y( - 0.25 ), p.getZ( i ) - Y( 0 ) + 14.6 );
	root.add( wallMesh( maker, GREEN ) );
	const lugs = [];
	for ( const s of [ - 1, 1 ] ) for ( const x of [ 68.3, 193.2 ] ) lugs.push( electronics.rod( 2.3, 0, 0.7 ).rotateX( s * Math.PI / 2 ).translate( X( x ), Y( MIDDLE + s * 49.4 ), 15 ) );
	root.add( ink( fuse( lugs ), STEEL, 0.7 ) );
	return root;

}

// --- what is inside ----------------------------------------------------------------

/** The frame that lies on the board, with the soft pads that carry heat to it from the memory and the power supply. */
function frameModel() {

	const root = new Group(), low = 2.4, high = 4.2;
	const chip = [ 75, 36, 77.5, 33.5, 117, 33.5, 119.5, 36, 119.5, 76, 117, 78.5, 77.5, 78.5, 75, 76 ];
	const scoop = [ 161.5, 12, 173.8, 12, 173.8, 92, 161.5, 92 ];
	const g = [ sheet( plan( [ 26, 9, 63.5, 9, 63.5, 1, 198.4, 1, 198.4, 95.6, 154, 95.6, 151, 94, 26, 94, 26, 74, 34, 74, 34, 62, 26, 62 ], [ chip, scoop ] ), low, high ) ];
	// behind the fan the frame is raised to clear the tall capacitors
	g.push( sheet( plan( [ 198.4, 1, 229, 1, 229, 95.6, 198.4, 95.6 ] ), low + 4.6, high + 4.2 ), sheet( plan( [ 198.4, 1, 200, 1, 200, 95.6, 198.4, 95.6 ] ), low, high + 4.2 ) );
	root.add( ink( fuse( g ), BLACK ) );
	const posts = [];
	for ( const [ x, y ] of [[ 36.2, 93.4 ], [ 36.2, 14.7 ], [ 137, 5.1 ], [ 137.1, 93.3 ], [ 68.5, 28 ], [ 97.7, 28 ], [ 126.9, 28 ], [ 68.5, 57.2 ], [ 126.9, 57.2 ], [ 68.5, 86.4 ], [ 97.7, 86.3 ], [ 126.9, 86.3 ]] ) posts.push( electronics.rod( 2.2, 0.06, low, X( x ), Y( y ) ) );
	for ( const [ x, y ] of [[ 203.3, 5.1 ], [ 203.4, 93.3 ], [ 208.3, 57.1 ]] ) posts.push( electronics.rod( 2.2, 0.06, low + 4.6, X( x ), Y( y ) ) );
	root.add( ink( fuse( posts ), STEEL, 0.7 ) );
	const pads = MEMORY.map( ( [ , x, y, turn ] ) => block( turn ? 10.5 : 13, turn ? 13.2 : 10.8, 1.1, low, { x: X( x ), y: Y( y ) } ) );
	pads.push( block( 5.6, 79, 1.9, low, { x: X( 158.1 ), y: Y( 52.4 ) } ), block( 23, 89, 0.8, low, { x: X( 186.4 ), y: Y( 49.3 ) } ) );
	const soft = new Group();
	soft.add( ink( fuse( pads ), PAD, 0.7 ) );
	return { root, pads: soft };

}

/** The plate that touches the processor, and the fins that stand on it. */
function sinkModel() {

	const root = new Group(), plates = [], x0 = X( 22 ), x1 = X( 152 );
	// a vapour chamber is a closed box with nothing in it but a wick and a little liquid, so its walls are drawn and its inside is left empty
	const w = 42.6, d = 43.4, wall = 0.7, hollow = block( w - 2 * wall - 0.6, d - 2 * wall - 0.6, STACK.contact + wall, STACK.plate - wall, { corner: 2.4, steps: 6 } ), q = hollow.attributes.position.array, n = hollow.attributes.normal.array;
	for ( let i = 0; i < q.length; i += 9 ) for ( let k = 3; k < 6; k ++ ) {

		// turned inside out, it takes its own volume away from the block around it
		[ q[ i + k ], q[ i + k + 3 ] ] = [ q[ i + k + 3 ], q[ i + k ] ];
		[ n[ i + k ], n[ i + k + 3 ] ] = [ n[ i + k + 3 ], n[ i + k ] ];

	}

	for ( let i = 0; i < n.length; i ++ ) n[ i ] = - n[ i ];
	const plate = ink( fuse( [ block( w, d, STACK.contact, STACK.plate, { corner: 3.2, steps: 6, bevel: 0.3 } ), hollow ] ).translate( X( 97.4 ), Y( 55.6 ), 0 ), NICKEL );
	const base = ink( block( 112, 84, STACK.plate, STACK.plate + 1, { corner: 2, x: X( 94 ), y: Y( 48 ) } ), NICKEL );
	for ( let i = 0; i < 37; i ++ ) plates.push( block( x1 - x0, 0.3, STACK.plate + ( Math.abs( i - 18 ) > 17 ? 1.4 : 1 ), STACK.fins, { x: ( x0 + x1 ) / 2, y: Y( MIDDLE ) + ( i - 18 ) * 2.21 } ) );
	const fins = ink( fuse( plates ), FIN, 0.6 );
	root.add( plate, base, fins );
	return { root, plate, base, fins };

}

/** The fan: 53 blades on a drum, whose hub is a turned disc with four slots. */
function fanModel() {

	const root = new Group(), blades = [], { blades: count, inner, outer, base, top } = FAN;
	const blade = new Shape(), path = [[ outer, 0 ], [ 31, 1.6 ], [ 29, 0.9 ], [ inner, - 2.4 ]].map( ( [ r, a ] ) => [ r * Math.cos( a * DEG ), r * Math.sin( a * DEG ) ] );
	path.forEach( ( [ x, y ], i ) => i === 0 ? blade.moveTo( x, y + 0.22 ) : blade.lineTo( x, y + 0.22 ) );
	path.slice().reverse().forEach( ( [ x, y ] ) => blade.lineTo( x, y - 0.22 ) );
	blade.closePath();
	for ( let i = 0; i < count; i ++ ) blades.push( parts.extrude( blade, top - 3 - base ).translate( 0, 0, ( top - 3 + base ) / 2 ).rotateZ( i / count * TAU ) );
	const turned = ( profile ) => parts.revolve( profile, 72 ).rotateX( Math.PI / 2 );
	root.add( ink( fuse( blades ), '#4A4D53', 0.7 ) );
	root.add( ink( turned( [[ 0, base - 1.2 ], [ outer, base - 1.2 ], [ outer, base + 0.3 ], [ 24, base + 1.2 ], [ 20.5, base + 5 ], [ 18.8, top - 2.4 ], [ 17.4, top - 1.2 ], [ 0, top - 1.2 ]] ), '#3C3F45' ) );
	root.add( ink( turned( [[ 0, top - 1.2 ], [ 16.8, top - 1.2 ], [ 16.8, top - 0.3 ], [ 16.2, top ], [ 11.6, top ], [ 11.3, top - 0.4 ], [ 0, top - 0.2 ]] ), '#DADCDD' ) );
	const slots = [];
	for ( let i = 0; i < 4; i ++ ) slots.push( sheet( parts.sector( 13, 14.5, ( i * 90 - 25 ) * DEG, ( i * 90 + 25 ) * DEG ), top + 0.01, top + 0.04 ) );
	root.add( flatMesh( fuse( slots ), DARK ) );
	root.position.set( FAN.x, FAN.y, 0 );
	return root;

}

// --- bracket and back plate ----------------------------------------------------------

/** The bracket, which follows the standard for a card two slots wide, with vents in the shape of triangles. */
function bracketModel() {

	const root = new Group(), inside = - 1.04, t = 0.86, low = - 2.84, high = 35.9;
	// drawn with y along the card's short side and z across, then stood up at its left end
	const shape = new Shape(), points = [[ 6.3, low ], [ 114.9, low ], [ 119, 1.27 ], [ 126.3, 1.27 ], [ 126.3, 11.46 ], [ 119, 11.46 ], [ 114.9, 15.6 ], [ 114.9, 17.5 ], [ 119, 21.6 ], [ 126.3, 21.6 ], [ 126.3, 31.8 ], [ 119, 31.8 ], [ 117.2, 33.6 ], [ 106, 33.6 ], [ 106, high ], [ 7.6, high ], [ 7.6, 33.4 ], [ 6.3, 33.4 ]];
	points.forEach( ( [ y, z ], i ) => i === 0 ? shape.moveTo( y, z ) : shape.lineTo( y, z ) );
	shape.closePath();
	const hole = ( list ) => {

		const p = new Path();
		list.forEach( ( [ y, z ], i ) => i === 0 ? p.moveTo( y, z ) : p.lineTo( y, z ) );
		p.closePath();
		shape.holes.push( p );

	};

	const vent = ( y, z0, z1, up, half = 3.3 ) => {

		// a triangle with its corners cut a little
		const e = 0.75, s = up ? [ z0, z1 ] : [ z1, z0 ], k = Math.sign( s[ 1 ] - s[ 0 ] );
		hole( [[ y - half + e, s[ 0 ] ], [ y + half - e, s[ 0 ] ], [ y + half - e * 0.4, s[ 0 ] + k * e * 0.9 ], [ y + e * 0.5, s[ 1 ] ], [ y - e * 0.5, s[ 1 ] ], [ y - half + e * 0.4, s[ 0 ] + k * e * 0.9 ]] );

	};

	const step = 8.26;
	for ( let i = 0; i < 11; i ++ ) vent( 10.2 + i * step, 26.9, 32.4, true );
	for ( let i = 0; i < 10; i ++ ) {

		vent( 14.3 + i * step, 27.6, 32.8, false );
		vent( 14.3 + i * step, 20.3, 25.5, true );

	}

	for ( let i = 0; i < 11; i ++ ) vent( 10.2 + i * step, 20.8, 26, false );
	for ( const i of [ 1, 2, 3, 4, 6, 7, 8, 9, 10, 11 ] ) vent( 10.6 + i * step, 13.7, 19, true );
	for ( const i of [ 1, 2, 3, 6, 7, 8, 9, 10 ] ) vent( 14.7 + i * step, 14.3, 19.5, false );
	for ( const i of [ 0, 1, 7, 8, 10 ] ) vent( 9 + i * step + ( i > 6 ? 0.9 : 0 ), 7.6, 12.2, true, 2.9 );
	for ( const i of [ 0, 2, 6, 8, 9, 11 ] ) vent( 12.8 + i * step + ( i > 5 ? - 0.6 : 0 ), 7.6, 12.6, false, 2.9 );
	for ( const y of [ 41.5, 46.2, 50.9 ] ) hole( [[ y - 1.7, 8.6 ], [ y + 1.7, 8.6 ], [ y + 0.8, 11.8 ], [ y - 0.8, 11.8 ]] );
	for ( const y of [ 23.9, 69.5, 92.1 ] ) hole( [[ y - 6.6, 0.1 ], [ y + 8.7, 0.1 ], [ y + 8.7, 6.35 ], [ y - 8.7, 6.35 ], [ y - 8.7, 2.2 ]] );
	hole( [[ 40.2, 0.4 ], [ 52.2, 0.4 ], [ 53.8, 2.2 ], [ 53.8, 6.35 ], [ 38.6, 6.35 ], [ 38.6, 2.2 ]] );
	for ( const [ a, b ] of [[ 9.4, 12.2 ], [ 34.3, 36.4 ], [ 55.6, 58.2 ]] ) hole( [[ a, 0.2 ], [ b, 0.2 ], [ b, 6.2 ], [ a, 6.2 ]] );
	const stand = new Matrix4().makeBasis( new Vector3( 0, - 1, 0 ), new Vector3( 0, 0, 1 ), new Vector3( - 1, 0, 0 ) );
	const body = shift( parts.extrude( shape, t ), stand ).translate( X( inside - t / 2 ), ORIGIN[ 1 ], 0 );

	// the flange that is screwed to the case: an open notch and a hole for the screws, and two notches in its edge
	const flange = new Shape(), f = [[ 0, - 6.01 ], [ - 2.87, - 6.01 ], ...Array.from( { length: 9 }, ( _, i ) => [ - 5.08 + 2.21 * Math.cos( i / 8 * Math.PI ), - 2.84 + 2.21 * Math.sin( i / 8 * Math.PI ) ] ), [ - 7.29, - 6.01 ],
		[ - 11.43, - 6.01 ], [ - 11.43, 1.2 ], [ - 7.62, 2.3 ], [ - 7.62, 4 ], [ - 11.43, 5.1 ], [ - 11.43, 21.5 ], [ - 7.62, 22.6 ], [ - 7.62, 24.3 ], [ - 11.43, 25.4 ], [ - 11.43, 33.4 ], [ 0, 33.4 ]];
	f.forEach( ( [ x, z ], i ) => i === 0 ? flange.moveTo( x, z ) : flange.lineTo( x, z ) );
	flange.closePath();
	const eye = new Path();
	eye.absarc( - 5.08, 17.5, 2.21, 0, TAU, true );
	flange.holes.push( eye );
	const top = shift( parts.extrude( flange, t ), new Matrix4().makeBasis( new Vector3( 1, 0, 0 ), new Vector3( 0, 0, 1 ), new Vector3( 0, - 1, 0 ) ) ).translate( X( inside - t ), Y( 6.3 + t / 2 ), 0 );
	const fold = block( 2, 98.4, high - 0.86, high, { x: X( inside + 0.9 ), y: Y( 56.8 ) } );
	root.add( ink( body, BRACKET, 0.8 ), ink( top, BRACKET, 0.8 ), ink( fold, BRACKET, 0.8 ) );
	const screws = [];
	for ( const [ y, z, r ] of [[ 10.5, 15.7, 2.3 ], [ 51.8, 15.9, 2.3 ], [ 22.8, 9, 1.9 ], [ 68.6, 9, 1.9 ], [ 91.6, 9, 1.9 ]] ) screws.push( electronics.rod( r, 0, 0.9 ).rotateY( - Math.PI / 2 ).translate( X( inside - t ), Y( y ), z ) );
	root.add( ink( fuse( screws ), STEEL, 0.7 ) );
	return root;

}

/** The plate on the back, in two parts, with the grooves pressed into it. */
function backModel() {

	const root = new Group(), high = - 2.9, low = - 3.9;
	const left = plan( [ 0.6, 0.6, 9.6, 0.6, 10.8, 8.3, 62, 8.3, 62, 0.6, 132.8, 0.6, 132.8, 97.6, 14.6, 97.6, 14.6, 106.2, 0.6, 106.2 ] );
	const right = plan( [ 133.1, 0.6, 261, 0.6, 266, 4.4, 266, 94, 261, 97.8, 133.1, 97.8 ] );
	const rim = plan( [ 63, 0.6, 261, 0.6, 266, 4.4, 266, 94, 261, 97.8, 140, 97.8, 140, 96.8, 260.6, 96.8, 265, 93.4, 265, 5, 260.6, 1.6, 63, 1.6 ] );
	root.add( ink( sheet( left, low, high ), BLACK ), ink( sheet( right, low, high ), BLACK ), ink( sheet( rim, high, - 1.6 ), BLACK, 0.6 ) );

	// the grooves run along the plate, turn aside in front of its middle, and close around two points
	const grooves = [], pitch = 4.07, c = 57.2;
	for ( const s of [ - 1, 1 ] ) for ( let k = 0; k < 15; k ++ ) {

		const v = 2.05 + k * pitch, y = c + s * v, bend = k < 2 ? 44.5 : 46 + ( v - 10.2 ) * 0.26, far = 64.9 + ( v - 26.4 ) * 0.25;
		if ( y < 1.5 || y > 97 ) continue;
		const first = y < 9 ? 63.5 : 1.2; // the corner that is cut out around the contacts for the bridge
		for ( const m of [ ( x ) => x, ( x ) => 265.8 - x ] ) {

			const from = m( 1 ) < 133 && v < 35 ? 40 : 1.2, line = [ m( from ), y ];
			if ( k < 7 ) {

				const x = 41.9 + k * 4, w = Math.max( 0, 4.9 + ( k - 2 ) * 1.75 );
				if ( k < 2 ) line.push( m( x - 0.8 ), y, m( x ), y - s * 0.8, m( x ), c );
				else line.push( m( bend ), y, m( x ), c + s * ( w + 1.8 ), m( x ), c );

			}

			if ( k < 7 ) grooves.push( line );

		}

		if ( k >= 7 ) grooves.push( [ ...( first > bend ? [] : [ first, y, bend, y ] ), far - 3 * pitch * 0.25, c + s * ( v - 12.2 ), 265.8 - far + 3 * pitch * 0.25, c + s * ( v - 12.2 ), 265.8 - bend, y, 265.4, y ] );

	}

	const inside = grooves.map( ( l ) => l.map( ( w, i ) => i % 2 === 0 ? X( w ) : Y( w ) ) );
	root.add( flatMesh( lettering.ribbon( inside, 0.42, { z: low - 0.01, down: true, round: 4 } ), '#26282C' ) );
	root.add( flatMesh( lettering.ribbon( [ [ 21.5, 20.8, 38.6, 20.8, 38.6, 88.4, 21.5, 88.4, 21.5, 20.8 ].map( ( w, i ) => i % 2 === 0 ? X( w ) : Y( w ) ) ], 0.3, { z: low - 0.015, down: true, round: 4 } ), '#26282C' ) );
	root.add( flatMesh( fuse( [ letters( 'GEFORCE', 144, 61.5, 5.2, low - 0.015, { down: true, width: 0.12, align: 'left' } ), letters( 'GTX 1080 Ti', 144, 52.9, 5.2, low - 0.015, { down: true, width: 0.12, align: 'left', stretch: 0.86 } ) ] ), '#26282C' ) );
	const big = [], small = [], cross = [];
	const add = ( list, x, y, r, h ) => {

		list.push( electronics.rod( r, low - h, low + 0.2, X( x ), Y( y ) ) );
		for ( const a of [ 0, 1 ] ) cross.push( block( a ? r * 0.95 : r * 0.24, a ? r * 0.24 : r * 0.95, low - h - 0.03, low - h + 0.02, { x: X( x ), y: Y( y ) } ) );

	};

	for ( const [ x, y ] of [[ 68.5, 28 ], [ 126.9, 28 ], [ 68.5, 86.4 ], [ 126.9, 86.3 ]] ) add( big, x, y, 3.5, 0.7 );
	for ( const [ x, y ] of [[ 5.1, 5 ], [ 7.3, 103.4 ]] ) add( big, x, y, 2.3, 0.4 );
	for ( const [ x, y ] of [[ 36.2, 14.7 ], [ 36.2, 93.4 ], [ 97.7, 28 ], [ 97.7, 86.3 ], [ 68.5, 57.2 ], [ 126.9, 57.2 ], [ 137, 5.1 ], [ 137.1, 93.3 ], [ 203.3, 5.1 ], [ 203.4, 93.3 ], [ 208.3, 57.1 ], [ 261.2, 5.2 ], [ 261.4, 57.1 ], [ 261.4, 93.2 ]] ) add( small, x, y, 1.5, 0.15 );
	root.add( ink( fuse( big ), '#8C8A8A', 0.7 ), ink( fuse( small ), '#5B5D62', 0.6 ), flatMesh( fuse( cross ), '#1D1E21' ) );
	return root;

}

const named = ( { root, pads } ) => ( { frame: root, pads } );

/**
 * The whole cooler, in groups that can be moved apart, in place on the board.
 *
 * @return {{shell: Group, frame: Group, pads: Group, sink: Object, fan: Group, bracket: Group, back: Group}}
 */
export const coolerModel = () => ( { shell: shellModel(), ...named( frameModel() ), sink: sinkModel(), fan: fanModel(), bracket: bracketModel(), back: backModel() } );
