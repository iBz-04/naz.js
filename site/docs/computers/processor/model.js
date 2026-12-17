// A desktop processor, modelled from the published drawings of its package: the substrate with its contacts and capacitors,
// the silicon lying face down on it, and the lid that spreads the heat. Millimetres, seen from above, with the centre of the
// package at the origin, the contacts at z = 0 and the marked corner at the lower left.
import { Group, Matrix4, Mesh, Path, Shape, ShapeGeometry } from 'naz.js';
import { HeadlightMaterial, electronics, inkedMesh, lettering, parts } from 'naz.js/explain';
import { CAPACITORS, CONTACTS, OUTLINES, PADS, PITCH, ROUNDS, SQUARES } from './layouts/underside.js';
import { BLOCKS, SHAPES, SIZE } from './layouts/silicon.js';

const { fuse, loft, rectangle, shift } = electronics, DEG = Math.PI / 180, TAU = Math.PI * 2;

/** Side of the package and the heights of its layers. */
export const PACKAGE = { side: 37.5, substrate: 1.17, height: 4.381, rim: [ 1.46, 2.56 ], ceiling: 4.381 - 2.25, silicon: [ 1.24, 2.015 ] };

/** Where the middle of the silicon and of the lid are. */
export const SILICON = [ - 0.85, 0 ], LID = [ 0, - 0.65 ];

/** What the contacts are for, with a colour and a name for each letter in the layout. */
export const USES = {
	G: [ 'ground', '#8F969E' ], P: [ 'power', '#CC3F55' ], A: [ 'memory, first channel', '#4A90D6' ], B: [ 'memory, second channel', '#2BB3A3' ], E: [ 'PCI Express', '#E8743B' ],
	D: [ 'link to the chipset', '#D97AA5' ], V: [ 'displays', '#8B6FC4' ], C: [ 'clocks, control and testing', '#E8B931' ], R: [ 'reserved', '#C9CDD2' ]
};

const GOLD = '#DDBB72', MASK = '#1F5B66', BARE = '#3C9A86', NICKEL = '#D0D2D3', SILICON_GREY = '#9AA3B5';

const flatMesh = ( g, color ) => new Mesh( g, new HeadlightMaterial( { color, cap: 'none' } ) );

/** Outline of the substrate, or of the mask that stops a little way inside it, with the two half-round key notches. */
function substrateOutline( inset = 0 ) {

	const h = PACKAGE.side / 2 - inset, y = PACKAGE.side / 2 - 5.2, x = PACKAGE.side / 2 + 0.2, r = 1.09 + inset, a = Math.asin( ( x - h ) / r ) + Math.PI / 2, s = new Shape();
	s.moveTo( - h, - h );
	s.lineTo( h, - h );
	s.absarc( x, y, r, TAU - a, a, true );
	s.lineTo( h, h );
	s.lineTo( - h, h );
	s.absarc( - x, y, r, Math.PI - a, Math.PI + a, true );
	s.closePath();
	return s;

}

/** A sheet of one colour over a shape, facing up or down. */
function sheet( shape, z, down, color ) {

	const g = new ShapeGeometry( shape, 24 ), p = g.toNonIndexed().attributes.position.array, out = [];
	for ( let i = 0; i < p.length; i += 9 ) for ( const k of down ? [ 0, 6, 3 ] : [ 0, 3, 6 ] ) out.push( p[ i + k ], p[ i + k + 1 ], z );
	g.dispose();
	return flatMesh( lettering.flat( out, down ), color );

}

/** One contact: a rectangle with two opposite corners cut off, all six corners rounded, its long side at 60 degrees. */
function contactOutline() {

	const out = [], step = ( turn, r, n ) => {

			// a rounded corner, walked in short chords
			for ( let i = 0; i < n; i ++ ) {

				heading += turn / n / 2;
				x += 2 * r * Math.sin( turn * DEG / n / 2 ) * Math.cos( heading * DEG );
				y += 2 * r * Math.sin( turn * DEG / n / 2 ) * Math.sin( heading * DEG );
				heading += turn / n / 2;
				out.push( [ x, y ] );

			}

		}, go = ( l ) => {

			x += l * Math.cos( heading * DEG );
			y += l * Math.sin( heading * DEG );
			out.push( [ x, y ] );

		};

	let x = 0, y = 0, heading = 0;
	for ( let half = 0; half < 2; half ++ ) {

		go( 0.2 );
		step( 90, 0.13, 4 );
		go( 0.52 );
		step( 60, 0.13, 3 );
		go( 0.1 );
		step( 30, 0.13, 2 );

	}

	const cx = out.reduce( ( s, p ) => s + p[ 0 ], 0 ) / out.length, cy = out.reduce( ( s, p ) => s + p[ 1 ], 0 ) / out.length, c = Math.cos( - 30 * DEG ), s = Math.sin( - 30 * DEG );
	return out.map( ( [ a, b ] ) => [ ( a - cx ) * c - ( b - cy ) * s, ( a - cx ) * s + ( b - cy ) * c ] );

}

/** Outline of the lid's rim: a rectangle with a wing on each side. */
function rimOutline( grow = 0 ) {

	const x = 15 + grow, y = 16.15 + grow, w = 17 + grow, c = Math.max( 0.3, 1.6 + grow ), e = Math.max( 0.3, 1 + grow ), f = 0.9 - grow, j = 6.4 + grow, s = new Shape();
	for ( const [ i, sx, sy ] of [[ 0, 1, - 1 ], [ 1, 1, 1 ], [ 2, - 1, 1 ], [ 3, - 1, - 1 ]] ) {

		// each quarter holds one corner of the lid and the shoulder of one wing
		const corner = () => s.absarc( sx * ( x - c ), sy * ( y - c ), c, ( i - 1 ) * Math.PI / 2, i * Math.PI / 2, false );
		if ( i === 0 ) {

			s.moveTo( 0, - y );
			corner();
			s.lineTo( x, - j - f - 0.001 );
			s.absarc( x + f, - j - f, f, Math.PI, Math.PI / 2, true );
			s.absarc( w - e, - j + e, e, - Math.PI / 2, 0, false );

		} else if ( i === 1 ) {

			s.absarc( w - e, j - e, e, 0, Math.PI / 2, false );
			s.absarc( x + f, j + f, f, - Math.PI / 2, - Math.PI, true );
			corner();

		} else if ( i === 2 ) {

			corner();
			s.absarc( - x - f, j + f, f, 0, - Math.PI / 2, true );
			s.absarc( - w + e, j - e, e, Math.PI / 2, Math.PI, false );

		} else {

			s.absarc( - w + e, - j + e, e, Math.PI, Math.PI * 1.5, false );
			s.absarc( - x - f, - j - f, f, Math.PI / 2, 0, true );
			corner();

		}

	}

	s.closePath();
	return s;

}

/** The lid: a rim glued to the substrate, a raised top, and a shallow hollow inside for the silicon. */
function lidGeometry() {

	const { rim: [ low, high ], ceiling, height } = PACKAGE, pieces = [], outline = rimOutline(), hollow = new Path();
	rectangle( 26, 28.3, 0, 2, 5 ).reverse().forEach( ( [ x, y ], i ) => i === 0 ? hollow.moveTo( x, y ) : hollow.lineTo( x, y ) );
	hollow.closePath();
	outline.holes.push( hollow );
	pieces.push( parts.extrude( outline, high - low, { curveSegments: 8 } ).translate( 0, 0, ( low + high ) / 2 ) );
	const ring = ( inset, z ) => rectangle( 28.8 - 2 * inset, 29.2 - 2 * inset, z, 2.2 - inset * 0.6, 8 ), rings = [ ring( 0, ceiling ), ring( 0, high + 0.2 ) ];
	for ( let i = 0; i <= 5; i ++ ) {

		const a = i / 5 * Math.PI / 2;
		rings.push( ring( 0.6 * ( 1 - Math.cos( a ) ), height - 0.6 + 0.6 * Math.sin( a ) ) );

	}

	pieces.push( loft( rings, { crease: 35 } ) );
	return fuse( pieces );

}

/** Colour of a shape inside a block, from the colour of the block. */
function shadeOf( color, kind ) {

	const [ k, w ] = { a: [ 0.66, 0 ], b: [ 0.78, 0 ], l: [ 1, 0.24 ], e: [ 0.84, 0 ], f: [ 0.92, 0.1 ], p: [ 1, 0.5 ], i: [ 0.72, 0 ], d: [ 1, 0.12 ] }[ kind ];
	const n = parseInt( color.slice( 1 ), 16 ), c = ( s ) => Math.round( ( ( n >> s ) & 255 ) * k * ( 1 - w ) + 255 * w ).toString( 16 ).padStart( 2, '0' );
	return `#${ c( 16 ) }${ c( 8 ) }${ c( 0 ) }`;

}

/** Colours of the blocks of the silicon. */
export const BLOCK_COLORS = { graphics: '#E08A4A', core0: '#4A86C8', core1: '#4A86C8', core2: '#4A86C8', core3: '#4A86C8', cache: '#3FA894', agent: '#9275BF', memory: '#CF5F79', spare: '#B9BEC6' };

/**
 * The silicon with its circuits on the side that faces down, the way it lies on the substrate: the system agent points at the
 * marked edge and the memory contacts are on the right.
 *
 * @return {{root: Group, blocks: Object<string, Group>, centre: Function}} Its back is at z = 0 and its face at minus its thickness.
 */
function siliconModel() {

	const [ L, W ] = SIZE, t = PACKAGE.silicon[ 1 ] - PACKAGE.silicon[ 0 ], root = new Group(), blocks = {};
	const X = ( v ) => ( 0.5 - v ) * W, Y = ( u ) => ( u - 0.5 ) * L;
	root.add( inkedMesh( electronics.block( W, L, - t, 0 ), { color: SILICON_GREY, cap: 'none' } ) );
	const faces = ( list, z ) => {

		const p = [];
		for ( const [ u0, v0, u1, v1 ] of list ) {

			const x0 = X( v1 ), x1 = X( v0 ), y0 = Y( u0 ), y1 = Y( u1 );
			p.push( x0, y0, z, x1, y1, z, x1, y0, z, x0, y0, z, x0, y1, z, x1, y1, z );

		}

		return lettering.flat( p, true );

	};

	for ( const name in BLOCKS ) {

		const group = blocks[ name ] = new Group(), color = BLOCK_COLORS[ name ], [ u0, v0, u1, v1 ] = BLOCKS[ name ], gap = 0.0016;
		group.add( flatMesh( faces( [[ u0 + gap, v0 + gap * 2.7, u1 - gap, v1 - gap * 2.7 ]], - t - 0.004 ), color ) );
		const shapes = SHAPES[ name ] || [];
		// the large plain areas lie under the arrays drawn on them
		for ( const layer of [[ 'd' ], [ 'a', 'b', 'l', 'e', 'f', 'p', 'i' ]] ) for ( const kind of layer ) {

			const list = shapes.filter( ( s ) => s[ 4 ] === kind );
			if ( list.length > 0 ) group.add( flatMesh( faces( list, - t - ( kind === 'd' ? 0.008 : 0.012 ) ), shadeOf( color, kind ) ) );

		}

		// regular arrays are ruled into rows
		const rules = [];
		for ( const [ a, b, c, d, kind ] of shapes ) {

			if ( kind !== 'a' && kind !== 'i' ) continue;
			const along = ( c - a ) * L > ( d - b ) * W, n = Math.max( 2, Math.round( ( along ? ( c - a ) * L : ( d - b ) * W ) / 0.28 ) );
			for ( let i = 1; i < n; i ++ ) rules.push( along ? [ X( b ), Y( a + ( c - a ) * i / n ), X( d ), Y( a + ( c - a ) * i / n ) ] : [ X( b + ( d - b ) * i / n ), Y( a ), X( b + ( d - b ) * i / n ), Y( c ) ] );

		}

		if ( rules.length > 0 ) group.add( flatMesh( lettering.ribbon( rules, 0.03, { z: - t - 0.016, down: true, round: 4 } ), color ) );
		root.add( group );

	}

	return { root, blocks, centre: ( name ) => [ X( ( BLOCKS[ name ][ 1 ] + BLOCKS[ name ][ 3 ] ) / 2 ), Y( ( BLOCKS[ name ][ 0 ] + BLOCKS[ name ][ 2 ] ) / 2 ), - t ] };

}

/**
 * The whole processor, with its parts in groups that can be moved apart.
 *
 * @return {{root: Group, substrate: Group, silicon: Object, paste: Mesh, sealant: Mesh, lid: Group, contacts: Object<string, Mesh>}}
 */
export function processorModel() {

	const root = new Group(), substrate = new Group(), lid = new Group(), contacts = {}, ink = ( g, color, width = 1 ) => inkedMesh( g, { color, cap: 'none', width } ), T = PACKAGE.substrate;
	substrate.add( ink( parts.extrude( substrateOutline(), T - 0.04, { curveSegments: 16 } ).translate( 0, 0, 0.02 + ( T - 0.04 ) / 2 ), BARE ) );
	substrate.add( sheet( substrateOutline( 0.4 ), T - 0.01, false, MASK ), sheet( substrateOutline( 0.4 ), 0.01, true, MASK ) );

	// on top: the marked corner, three round marks, two rows of test points and a row of small capacitors beside the silicon
	const gold = [[ - 17.7, 17.75, 0.5 ], [ 18, 17.94, 0.25 ], [ 17.97, - 17.92, 0.25 ]];
	for ( let i = 0; i < 20; i ++ ) gold.push( [ - 13.49 + 0.703 * i, 18.16, 0.26 ], [ - 13.1 + 0.703 * i, 17.55, 0.26 ] );
	for ( const y of [ 5.93, 2.68, - 1.18, - 5.3 ] ) gold.push( [ - 9.18, y, 0.25 ], [ - 8.5, y, 0.25 ] );
	gold.push( [ - 8.68, - 8.38, 0.25 ], [ - 8.68, - 9.05, 0.25 ] );
	const corner = new Shape();
	corner.moveTo( - 18.28, - 18.15 );
	corner.lineTo( - 16.77, - 18.15 );
	corner.lineTo( - 18.28, - 16.72 );
	corner.closePath();
	substrate.add( flatMesh( lettering.ribbon( gold.map( ( g ) => [ g[ 0 ], g[ 1 ] ] ), gold.map( ( g ) => g[ 2 ] * 2 ), { z: T + 0.002, round: 20 } ), GOLD ), sheet( corner, T + 0.002, false, GOLD ), sheet( corner, - 0.002, true, GOLD ) );

	const body = [], ends = [], place = ( x, y, degrees, length, under ) => {

		const m = new Matrix4().makeTranslation( x, y, under ? 0 : T ).multiply( new Matrix4().makeRotationZ( degrees * DEG ) );
		if ( under ) m.multiply( new Matrix4().makeRotationX( Math.PI ) );
		const l = length, w = length / 2, cap = electronics.block( l * 0.22, w, 0, w, { bevel: 0.02, x: l * 0.39 } );
		body.push( shift( electronics.block( l * 0.58, w * 0.94, 0.02, w * 0.96 ), m ) );
		ends.push( shift( cap, m ), shift( electronics.block( l * 0.22, w, 0, w, { bevel: 0.02, x: - l * 0.39 } ), m ) );

	};

	for ( const [ x, y, degrees, length ] of CAPACITORS ) place( x, y, degrees, length, true );
	for ( let i = 0; i < 26; i ++ ) place( - 7.63, 11.55 - 0.803 * i, 0, 0.6, false );
	substrate.add( ink( fuse( body ), '#A98D6B', 0.7 ), ink( fuse( ends ), '#E3E4E2', 0.7 ) );

	// underneath: 1,150 contacts in their own colours, and the copper shapes in the space between them
	const outline = contactOutline(), lists = {};
	CONTACTS.forEach( ( row, r ) => {

		for ( let c = 0; c < row.length; c ++ ) {

			if ( row[ c ] === '.' ) continue;
			const x = ( r - 19.5 ) * PITCH, y = ( c - 19.5 ) * PITCH, p = lists[ row[ c ] ] = lists[ row[ c ] ] || [];
			for ( let i = 1; i + 1 < outline.length; i ++ ) for ( const k of [ 0, i + 1, i ] ) p.push( x + outline[ k ][ 0 ], y + outline[ k ][ 1 ], - 0.004 );

		}

	} );
	for ( const use in lists ) substrate.add( contacts[ use ] = flatMesh( lettering.flat( lists[ use ], true ), GOLD ) );
	const quads = ( list, grow, z ) => {

		const p = [];
		for ( const [ a, b, c, d ] of list ) {

			const x0 = Math.min( a, c ) + grow, x1 = Math.max( a, c ) - grow, y0 = Math.min( b, d ) + grow, y1 = Math.max( b, d ) - grow;
			p.push( x0, y0, z, x1, y1, z, x1, y0, z, x0, y0, z, x0, y1, z, x1, y1, z );

		}

		return lettering.flat( p, true );

	};

	substrate.add( flatMesh( lettering.ribbon( OUTLINES.map( ( [ a, b, c, d ] ) => [ a, b, c, b, c, d, a, d, a, b ] ), 0.05, { z: 0.004, down: true, round: 4 } ), '#2B7280' ), flatMesh( quads( PADS, 0, 0.004 ), '#2B7280' ) );
	substrate.add( flatMesh( quads( SQUARES.map( ( [ x, y ] ) => [ x - 0.27, y - 0.27, x + 0.27, y + 0.27 ] ), 0, - 0.004 ), GOLD ), flatMesh( lettering.ribbon( ROUNDS, 0.56, { z: - 0.004, down: true, round: 20 } ), GOLD ) );
	// the revision of the board, printed upside down on the one photographed; it is written here as it reads from below
	const revision = lettering.strokes( '002', { x: 3.19, y: - 9.91, size: 0.62, angle: 180 } ).map( ( l ) => l.map( ( v, i ) => i % 2 === 0 ? - v : v ) );
	substrate.add( flatMesh( lettering.ribbon( revision, 0.14, { z: - 0.004, down: true, round: 8 } ), GOLD ) );
	root.add( substrate );

	const silicon = siliconModel();
	silicon.root.position.set( SILICON[ 0 ], SILICON[ 1 ], PACKAGE.silicon[ 1 ] );
	root.add( silicon.root );

	const paste = ink( loft( [ rectangle( SIZE[ 1 ] * 0.99, SIZE[ 0 ] * 0.995, PACKAGE.silicon[ 1 ] + 0.002, 0.3, 3 ), rectangle( SIZE[ 1 ] * 0.99, SIZE[ 0 ] * 0.995, PACKAGE.ceiling - 0.002, 0.3, 3 ) ] ), '#C2C6C9', 0.8 );
	paste.position.set( SILICON[ 0 ], SILICON[ 1 ], 0 );

	// the glue follows the rim and leaves a gap for air at the edge away from the mark
	const bead = new Shape(), points = rimOutline( - 0.15 ).getPoints( 6 ), inside = rimOutline( - 1.9 ).getPoints( 6 );
	const gap = [ 5, 9.2 ], ring = ( list ) => {

		// the outline opened at the gap: from its left side round to its right side
		const top = Math.max( ...list.map( ( p ) => p.y ) ), n = list.length, start = list.findIndex( ( p, i ) => p.y > top - 0.01 && list[ ( i + 1 ) % n ].y > top - 0.01 && p.x > gap[ 1 ] && list[ ( i + 1 ) % n ].x < gap[ 0 ] );
		const turned = list.slice( start + 1 ).concat( list.slice( 0, start + 1 ) );
		return [ { x: gap[ 0 ], y: top }, ...turned, { x: gap[ 1 ], y: top } ];

	};

	const outer = ring( points ), inner = ring( inside ).reverse();
	[ ...outer, ...inner ].forEach( ( p, i ) => i === 0 ? bead.moveTo( p.x, p.y ) : bead.lineTo( p.x, p.y ) );
	bead.closePath();
	const sealant = ink( parts.extrude( bead, PACKAGE.rim[ 0 ] - T - 0.004 ).translate( LID[ 0 ], LID[ 1 ], ( PACKAGE.rim[ 0 ] + T ) / 2 ), '#3A3C40', 0.8 );
	root.add( paste, sealant );

	const marks = [];
	[ 'INTEL CORE I7-4770K', 'SR147 3.50GHZ' ].forEach( ( line, i ) => marks.push( ...lettering.strokes( line, { x: - 9.6, y: 7.6 - i * 2.4, size: 1.25, align: 'left', spacing: 1.7 } ) ) );
	const metal = ink( lidGeometry(), NICKEL );
	lid.add( metal, flatMesh( lettering.ribbon( marks, 0.15, { z: PACKAGE.height + 0.004, round: 6 } ), '#6B7076' ) );
	lid.add( flatMesh( lettering.ribbon( [[ - 14.25, 15 ], [ 13.95, 15 ]], 0.7, { z: PACKAGE.rim[ 1 ] + 0.004, round: 20 } ), '#B4B7B9' ) );
	lid.position.set( LID[ 0 ], LID[ 1 ], 0 );
	root.add( lid );
	return { root, substrate, silicon, paste, sealant, lid, contacts };

}
