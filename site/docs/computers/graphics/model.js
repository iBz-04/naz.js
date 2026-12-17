// A graphics card, modelled from scans and photographs of it and from the standard for the slot it fits: the board with its
// parts, the processor in its package, and the cooler that covers both. Millimetres, with the processor's side of the
// board at z = 0 and the side of the display sockets on the left.
import { Group, Mesh, Path, Shape } from 'naz.js';
import { BoardModel, HeadlightMaterial, electronics, inkedMesh, lettering, parts } from 'naz.js/explain';
import { coolerModel } from './cooler.js';
import { CARD, ORIGIN } from './layouts/board.js';
import { SIZE } from './layouts/silicon.js';

/** Turns a position measured from the upper left corner of the board into the model's coordinates. */
export const at = ( x, y ) => [ x - ORIGIN[ 0 ], ORIGIN[ 1 ] - y ];

export const THICKNESS = 1.57;

/** Colours that differ from those of other boards. */
const COLORS = { mask: '#2F323B', substrate: '#C9AE62', silk: '#D9DAD6', hole: '#17181C', via: '#3F434E', pad: '#D7D9D8', dielectric: '#A98459', grey: '#9C978E', plastic: '#44474C' };

/**
 * The circuit board with everything soldered to it except the processor.
 *
 * @param {Array<string>} [separate] - Names of the parts that can be moved or lit.
 * @return {BoardModel}
 */
export const boardModel = ( separate = [] ) => new BoardModel( CARD, { separate, colors: COLORS, thickness: THICKNESS, width: 0.8 } );

const { block, fuse, rectangle } = electronics;

/** Heights in the processor's package above the board: balls, the board it has of its own, the frame around that, and the silicon. */
export const PACKAGE = { side: 45, balls: 0.5, board: 1.7, frame: 2.25, silicon: [ 1.78, 2.5 ], opening: 32, at: at( 97.7, 57.2 ) };

// small capacitors around the silicon, as places along each side measured from the middle of the package
const BESIDE = {
	top: [ - 11.5, - 10.7, - 9.9, - 9.1, - 8.3, - 7.5, - 6.6, - 5.8, - 4.9, - 4, - 3.1, - 2.1, - 1.3, - 0.4, 0.7, 2, 3.5, 4.9, 6.3, 7.7, 9.1, 10.5, 11.9 ], bottom: [ - 11.7, - 10.3, - 4.2, - 2.7, - 1.7, 0, 4, 4.9, 5.9, 6.8, 7.8, 8.6, 9.4, 10.2 ],
	left: [ - 13.4, - 12.4, - 11.6, - 10.8, - 9.6, - 8.4, - 6.7, - 5.2, - 3.9, - 2.7, - 1.3, 0.3, 1.6, 2.9, 4.3, 5.6, 7.1, 8.6, 9.8, 11.1, 13.2, 14.1 ], right: [ - 12.4, - 10.9, - 9.5, - 8.1, - 6.7, - 5.4, - 4, - 2.5, - 1.2, 0.4, 1.8, 3, 4.4, 5.9, 7.4, 8.8, 9.5, 10.2, 11.2 ]
};

/**
 * The processor in its package: the silicon lying face down on a board of its own, inside a metal frame that keeps it flat.
 *
 * @return {{root: Group, silicon: Group, carrier: Group}} In place on the board.
 */
export function packageModel() {

	const root = new Group(), carrier = new Group(), silicon = new Group(), { side, balls, board, frame, opening } = PACKAGE, ink = ( g, color, width = 0.9 ) => inkedMesh( g, { color, cap: 'none', width } );
	carrier.add( ink( block( side, side, balls, board ), '#1F6A63' ) );
	const ring = new Shape(), h = side / 2 - 0.1, hole = new Path();
	[[ - h, - h ], [ h, - h ], [ h, h ], [ - h + 3.2, h ], [ - h, h - 3.2 ]].forEach( ( [ x, y ], i ) => i === 0 ? ring.moveTo( x, y ) : ring.lineTo( x, y ) );
	ring.closePath();
	rectangle( opening, opening, 0, 0.5, 3 ).reverse().forEach( ( [ x, y ], i ) => i === 0 ? hole.moveTo( x, y ) : hole.lineTo( x, y ) );
	hole.closePath();
	ring.holes.push( hole );
	carrier.add( ink( parts.extrude( ring, frame - board - 0.02 ).translate( 0, 0, ( frame + board ) / 2 ), '#CFC9C3' ) );
	const bodies = [], ends = [], place = ( x, y, up ) => {

		const [ w, d ] = up ? [ 0.32, 0.62 ] : [ 0.62, 0.32 ];
		bodies.push( block( up ? w : 0.3, up ? 0.3 : d, board, board + 0.3, { x, y } ) );
		for ( const s of [ - 1, 1 ] ) ends.push( block( up ? w : 0.16, up ? 0.16 : d, board, board + 0.32, { x: up ? x : x + s * 0.23, y: up ? y + s * 0.23 : y } ) );

	};

	for ( const x of BESIDE.top ) place( x, 14.9, true );
	for ( const x of BESIDE.bottom ) place( x, - 15, true );
	for ( const y of BESIDE.left ) place( - 12.3, - y, false );
	for ( const y of BESIDE.right ) place( 12.2, - y, false );
	carrier.add( new Mesh( fuse( bodies ), new HeadlightMaterial( { color: '#A98459', cap: 'none' } ) ), new Mesh( fuse( ends ), new HeadlightMaterial( { color: '#DADCDB', cap: 'none' } ) ) );

	// the silicon stands in a fillet of resin that seals its contacts
	const [ low, high ] = PACKAGE.silicon, [ long, wide ] = SIZE;
	carrier.add( ink( electronics.loft( [ rectangle( wide + 1.9, long + 1.9, board + 0.01, 1.2, 4 ), rectangle( wide + 1, long + 1, board + 0.35, 0.8, 4 ), rectangle( wide + 0.1, long + 0.1, high - 0.12, 0.2, 4 ) ] ), '#6E6256' ) );
	silicon.add( ink( block( wide, long, low, high, { bevel: 0.04 } ), '#8D97AB' ) );
	const mark = lettering.strokes( 'GP102-350-K1-A1', { x: 0, y: - 5.2, size: 1.3, spacing: 1.7 } );
	silicon.add( new Mesh( lettering.ribbon( mark, 0.13, { z: high + 0.005, round: 6 } ), new HeadlightMaterial( { color: '#D8DCE4', cap: 'none' } ) ) );
	root.add( carrier, silicon );
	root.position.set( PACKAGE.at[ 0 ], PACKAGE.at[ 1 ], 0 );
	return { root, silicon, carrier };

}

/**
 * The whole card, with its parts in groups that can be moved apart.
 *
 * @param {Array<string>} [separate] - See `boardModel`.
 * @return {{root: Group, board: BoardModel, chip: Object, cooler: Object}}
 */
export function cardModel( separate = [] ) {

	const root = new Group(), board = boardModel( separate ), chip = packageModel(), cooler = coolerModel();
	root.add( board.root, chip.root, cooler.shell, cooler.frame, cooler.pads, cooler.sink.root, cooler.fan, cooler.bracket, cooler.back );
	return { root, board, chip, cooler };

}
