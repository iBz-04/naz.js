// An acoustic guitar in the proportions Martin publishes for its D-28 dreadnought: a 645 mm scale, a body 508 mm long with bouts of
// 292 and 397 mm and a 273 mm waist, a 101.6 mm soundhole, a nut 42.9 mm wide and 14 frets clear of the body out of 20. The curve of
// the body between those widths is drawn through them smoothly and is not taken from a drawing. Millimetres, with x along the strings
// from the nut towards the bridge, y across them (the low E string at negative y) and z up out of the top.
import { BufferAttribute, BufferGeometry, Group, Mesh, Shape, Vector2 } from 'naz.js';
import { HeadlightMaterial, inkedMesh, parts } from 'naz.js/explain';

export const SCALE = 645;
export const FRETS = 20;
const NUT_WIDTH = 42.9, BODY = 508, JOIN = SCALE * ( 1 - Math.pow( 2, - 14 / 12 ) ), HOLE = 101.6 / 2;
const BOARD_END = SCALE * ( 1 - Math.pow( 2, - FRETS / 12 ) );

/** Where fret i is, from the nut, by the equal-tempered rule. */
export const fretAt = ( i ) => SCALE * ( 1 - Math.pow( 2, - i / 12 ) );

/**
 * The six strings of a light set (.012 to .053 inch), with their open notes in standard tuning: where each crosses the nut and the
 * saddle across the neck, its diameter, whether it is wound, and its frequency in hertz.
 */
export const STRINGS = [
	{ note: 'E2', hz: 82.41, nut: - 17.5, saddle: - 27, d: 1.35, wound: true },
	{ note: 'A2', hz: 110, nut: - 10.5, saddle: - 16.2, d: 1.07, wound: true },
	{ note: 'D3', hz: 146.83, nut: - 3.5, saddle: - 5.4, d: 0.81, wound: true },
	{ note: 'G3', hz: 196, nut: 3.5, saddle: 5.4, d: 0.61, wound: true },
	{ note: 'B3', hz: 246.94, nut: 10.5, saddle: 16.2, d: 0.41, wound: false },
	{ note: 'E4', hz: 329.63, nut: 17.5, saddle: 27, d: 0.30, wound: false }
];

/** Heights above the top: the fingerboard's surface, where the strings leave the nut and where they cross the saddle. */
export const HEIGHT = { board: 6, nut: 9.3, saddle: 13 };

const COLOR = { top: '#ECD6A8', sides: '#B9835A', board: '#6B4F3F', fret: '#DADADA', bone: '#F3EEDF', bridge: '#5C4335', hole: '#2E2622', rosette: '#C8B48C', pearl: '#F4F0E8', metal: '#CFCFCF', string: '#C9A27E', plain: '#D8D8D8', pick: '#C9782F' };
export { COLOR };

/**
 * The outline of the body as a smooth curve through half-widths at shares of its length: the published upper bout, waist and lower
 * bout, with the shoulders and the tail rounded between them.
 */
function bodyShape() {

	const keys = [[ 0, 96 ], [ 0.05, 124 ], [ 0.13, 141 ], [ 0.22, 146 ], [ 0.33, 141 ], [ 0.45, 136.5 ], [ 0.57, 160 ], [ 0.68, 192 ], [ 0.76, 198.5 ], [ 0.85, 189 ], [ 0.93, 158 ], [ 0.975, 105 ]];
	const pts = [];
	for ( const [ u, w ] of keys ) pts.push( new Vector2( JOIN + BODY * u, w ) );
	pts.push( new Vector2( JOIN + BODY, 0 ) );
	for ( let i = keys.length - 1; i >= 0; i -- ) pts.push( new Vector2( JOIN + BODY * keys[ i ][ 0 ], - keys[ i ][ 1 ] ) );
	const s = new Shape();
	s.moveTo( pts[ 0 ].x, pts[ 0 ].y );
	s.splineThru( pts.slice( 1 ) );
	s.closePath();
	return s;

}

const shapeOf = ( pts ) => {

	const s = new Shape();
	pts.forEach( ( [ x, y ], i ) => i === 0 ? s.moveTo( x, y ) : s.lineTo( x, y ) );
	s.closePath();
	return s;

};

/** A solid between two heights, from an outline drawn in the plane of the top. */
const slab = ( pts, z0, z1, chamfer = 0 ) => {

	const g = parts.extrude( Array.isArray( pts ) ? shapeOf( pts ) : pts, z1 - z0, { chamfer, curveSegments: 96 } );
	g.translate( 0, 0, ( z0 + z1 ) / 2 );
	return g;

};

/** A round post standing on the top. */
const post = ( x, y, r, z0, z1 ) => {

	const g = parts.revolve( [[ 0, 0 ], [ r, 0 ], [ r, z1 - z0 ], [ 0, z1 - z0 ]], r > 20 ? 96 : 24 );
	g.rotateX( Math.PI / 2 );
	g.translate( x, y, z0 );
	return g;

};

/**
 * The whole guitar, less its strings, which are drawn by `StringMesh` because they move.
 *
 * @return {Group}
 */
export function guitarModel() {

	const root = new Group(), ink = ( g, color, o ) => {

		const m = inkedMesh( g, Object.assign( { color, cap: 'none', width: 1 }, o ) );
		root.add( m );
		return m;

	};

	// the body: the top and the sides below it, 110 mm deep at the tail
	const outline = bodyShape();
	ink( slab( outline, - 100, - 3 ), COLOR.sides, { threshold: 60 } );
	ink( slab( outline, - 3, 0 ), COLOR.top, { threshold: 60 } );
	// the soundhole and the rings of the rosette around it
	const holeX = BOARD_END + HOLE + 12;
	ink( post( holeX, 0, HOLE + 9, 0, 0.3 ), COLOR.rosette, { threshold: 80 } );
	ink( post( holeX, 0, HOLE + 4, 0.3, 0.45 ), COLOR.top, { threshold: 80 } );
	ink( post( holeX, 0, HOLE, 0.45, 0.6 ), COLOR.hole, { threshold: 80 } );
	// the neck and the fingerboard on it, widening from the nut to the end of the board
	const wide = ( x ) => NUT_WIDTH / 2 + ( x / BOARD_END ) * 7;
	ink( slab( [[ - 4, - wide( 0 ) ], [ JOIN + 40, - wide( JOIN + 40 ) ], [ JOIN + 40, wide( JOIN + 40 ) ], [ - 4, wide( 0 ) ]], - 20, 0 ), COLOR.sides );
	ink( slab( [[ 0, - wide( 0 ) ], [ BOARD_END, - wide( BOARD_END ) ], [ BOARD_END, wide( BOARD_END ) ], [ 0, wide( 0 ) ]], 0, HEIGHT.board ), COLOR.board );
	for ( let i = 1; i <= FRETS; i ++ ) {

		const x = fretAt( i ), w = wide( x );
		ink( slab( [[ x - 1.2, - w ], [ x + 1.2, - w ], [ x + 1.2, w ], [ x - 1.2, w ]], HEIGHT.board, HEIGHT.board + 1.2 ), COLOR.fret, { width: 0.8 } );

	}

	// the inlays between the frets that tell the player where they are
	for ( const i of [ 3, 5, 7, 9, 12, 15, 17 ] ) {

		const x = ( fretAt( i - 1 ) + fretAt( i ) ) / 2;
		for ( const y of i === 12 ? [ - 9, 9 ] : [ 0 ] ) ink( post( x, y, 3, HEIGHT.board, HEIGHT.board + 0.2 ), COLOR.pearl, { threshold: 80, width: 0.8 } );

	}

	// the nut, of bone, which the strings rest in at the end of the board
	ink( slab( [[ - 5, - wide( 0 ) ], [ 0, - wide( 0 ) ], [ 0, wide( 0 ) ], [ - 5, wide( 0 ) ]], HEIGHT.board - 1, HEIGHT.nut + 0.5 ), COLOR.bone );
	// the headstock, tilted back in life but drawn flat here, with three tuners down each side
	const head = [[ - 4, - 26 ], [ - 190, - 38 ], [ - 196, - 30 ], [ - 196, 30 ], [ - 190, 38 ], [ - 4, 26 ]];
	ink( slab( head, - 14, 2 ), COLOR.board );
	for ( let i = 0; i < 3; i ++ ) for ( const side of [ - 1, 1 ] ) {

		const x = - 52 - i * 46, y = side * 24;
		ink( post( x, y, 5, 2, 14 ), COLOR.metal, { width: 0.8 } );
		ink( slab( [[ x - 9, side * 34 ], [ x + 9, side * 34 ], [ x + 9, side * 52 ], [ x - 9, side * 52 ]], - 10, - 2, 2 ), COLOR.metal, { width: 0.8 } );
		ink( slab( [[ x - 11, side * 52 ], [ x + 11, side * 52 ], [ x + 11, side * 70 ], [ x - 11, side * 70 ]], - 9, - 3, 3 ), COLOR.bone, { width: 0.8 } );

	}

	// the bridge glued to the top, the saddle the strings cross and the pins that hold their ends
	ink( slab( [[ SCALE - 14, - 75 ], [ SCALE + 18, - 75 ], [ SCALE + 18, 75 ], [ SCALE - 14, 75 ]], 0, 9, 1.5 ), COLOR.bridge );
	ink( slab( [[ SCALE - 1.6, - 37 ], [ SCALE + 1.6, - 37 ], [ SCALE + 1.6, 37 ], [ SCALE - 1.6, 37 ]], 9, HEIGHT.saddle ), COLOR.bone, { width: 0.8 } );
	for ( const s of STRINGS ) ink( post( SCALE + 11, s.saddle * 1.04, 2.6, 9, 11 ), COLOR.bone, { width: 0.8, threshold: 80 } );
	// the strings from the nut back to the tuners, which do not vibrate
	STRINGS.forEach( ( s, i ) => {

		const post_ = [ - 52 - ( i < 3 ? 2 - i : i - 3 ) * 46, ( i < 3 ? - 1 : 1 ) * 24 ];
		const g = new StringMesh( 2, s ).geometry;
		const p = g.attributes.position, sides = 6;
		for ( let k = 0; k < 2; k ++ ) {

			const x = k === 0 ? - 5 : post_[ 0 ], y = k === 0 ? s.nut : post_[ 1 ], z = k === 0 ? HEIGHT.nut : 8;
			for ( let j = 0; j < sides; j ++ ) {

				const a = j / sides * Math.PI * 2, r = s.d / 2;
				p.setXYZ( k * sides + j, x, y + Math.cos( a ) * r, z + Math.sin( a ) * r );

			}

		}

		g.computeVertexNormals();
		root.add( new Mesh( g, new HeadlightMaterial( { color: s.wound ? COLOR.string : COLOR.plain, cap: 'none' } ) ) );

	} );

	return root;

}

/** The plectrum, a standard 351 shape 0.71 mm thick, lying flat with its tip at the origin. */
export function pickModel() {

	const s = new Shape(), w = 13.5, l = 30;
	s.moveTo( 0, 0 );
	s.bezierCurveTo( - 4, 4, - w, 14, - w, 21 );
	s.bezierCurveTo( - w, l, w, l, w, 21 );
	s.bezierCurveTo( w, 14, 4, 4, 0, 0 );
	const g = parts.extrude( s, 0.71, { curveSegments: 24 } );
	return inkedMesh( g, { color: COLOR.pick, cap: 'none', width: 1 } );

}

/**
 * A string as a tube whose points are moved every frame: `n` stations from the nut to the saddle, six sides each, at heights rising
 * from the nut to the saddle and displaced across the neck by `move( share of the length )` in millimetres.
 */
export class StringMesh {

	constructor( n, s ) {

		this.n = n;
		this.s = s;
		const sides = 6, pos = new Float32Array( n * sides * 3 ), idx = [];
		for ( let i = 0; i < n - 1; i ++ ) for ( let j = 0; j < sides; j ++ ) {

			const a = i * sides + j, b = i * sides + ( j + 1 ) % sides;
			idx.push( a, b, a + sides, b, b + sides, a + sides );

		}

		this.geometry = new BufferGeometry();
		this.geometry.setAttribute( 'position', new BufferAttribute( pos, 3 ) );
		this.geometry.setIndex( idx );
		this.normal = new Float32Array( n * sides * 3 );
		this.geometry.setAttribute( 'normal', new BufferAttribute( this.normal, 3 ) );

	}

	/**
	 * Lays the tube along the string, displaced by `move( u )` millimetres across the neck at a share u of the way from the nut.
	 *
	 * @param {function(number):number} move
	 * @param {number} [thick=1] - Drawn thickness as a multiple of the real diameter.
	 */
	set( move, thick = 1 ) {

		const { n, s } = this, sides = 6, p = this.geometry.attributes.position.array, nr = this.normal, r = s.d / 2 * thick;
		for ( let i = 0; i < n; i ++ ) {

			const u = i / ( n - 1 ), x = SCALE * u, y = s.nut + ( s.saddle - s.nut ) * u + move( u ), z = HEIGHT.nut + ( HEIGHT.saddle - HEIGHT.nut ) * u;
			for ( let j = 0; j < sides; j ++ ) {

				const a = j / sides * Math.PI * 2, cy = Math.cos( a ), cz = Math.sin( a ), k = ( i * sides + j ) * 3;
				p[ k ] = x;
				p[ k + 1 ] = y + cy * r;
				p[ k + 2 ] = z + cz * r;
				nr[ k ] = 0;
				nr[ k + 1 ] = cy;
				nr[ k + 2 ] = cz;

			}

		}

		this.geometry.attributes.position.needsUpdate = true;
		this.geometry.attributes.normal.needsUpdate = true;
		this.geometry.computeBoundingSphere();

	}

}

export const BOUNDS = { x0: - 200, x1: JOIN + BODY, half: 200 };
