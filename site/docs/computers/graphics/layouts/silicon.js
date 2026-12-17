// The face of the silicon, measured on a photograph of one that was laid bare. Millimetres from its upper left corner, with x
// along the long side and y running down, in the way it is photographed: the memory contacts are on the left, the top and
// the bottom, and those for displays and for the slot are on the right.

/** Length and width of the silicon. */
export const SIZE = [ 24.2, 19.45 ];

/** Corners of the six clusters, and the blocks of each that hold its five groups of cores, as x, y, width and height. */
export const CLUSTERS = [];
for ( const [ x0, x1, rows ] of [[ 1.35, 7.42, [ 1.35, 3.38, 5.4 ]], [ 9.2, 15.28, [ 9.22, 11.25, 13.27 ]], [ 15.32, 21.35, [ 15.35, 17.36, 19.36 ]]] ) for ( const low of [ false, true ] ) {

	// the lower row mirrors the upper one
	const flip = ( y, h ) => low ? 19.3 - y - h : y, near = x0 < 5 ? rows.slice( 0, 2 ) : rows.slice( 1 );
	CLUSTERS.push( { x: x0, y: flip( 1.2, 6.7 ), w: x1 - x0, h: 6.7, groups: [ ...rows.map( ( x ) => [ x, flip( 1.25, 2 ), 1.95, 2 ] ), ...near.map( ( x ) => [ x, flip( 5.85, 2 ), 1.95, 2 ] ) ], shared: [ x0 + 0.05, flip( 3.35, 2.4 ), x1 - x0 - 0.1, 2.4 ] } );

}

/** The contacts for the memory along three edges. */
export const MEMORY = [[ 0.1, 0.4, 0.82, 18.75 ], [ 2, 0.05, 18.9, 0.68 ], [ 1.6, 18.65, 19.2, 0.75 ]];

/** The strips on both sides of the middle, the middle itself, and the column along the right edge. */
export const STRIPS = [[ 1.5, 7.95, 6.5, 1.5 ], [ 1.5, 9.9, 6.5, 1.5 ], [ 14.9, 7.95, 6.4, 1.5 ], [ 14.9, 9.95, 6.4, 1.45 ]];
export const MIDDLE = [[ 8.05, 7.9, 6.85, 3.55 ], [ 7.1, 7, 2.4, 1.4 ], [ 7.1, 10.9, 2.4, 1.4 ], [ 15.2, 7.4, 0.5, 1 ], [ 15.2, 10.95, 0.5, 1 ]];
export const EDGE = [[ 21.7, 0.6, 1.2, 18.5 ]];

/**
 * Contacts on the right edge: three groups of two outputs for displays, each with four lanes, and the sixteen lanes of the slot in two
 * halves. They are told apart by how many alike cells there are.
 */
export const DISPLAYS = [[ 23.16, 4.95, 0.7, 1.64 ], [ 23.16, 7.07, 0.7, 1.64 ], [ 23.16, 8.71, 0.7, 1.64 ]];
export const SLOT = [[ 23.06, 13.45, 0.75, 2.62 ], [ 23.06, 16.43, 0.75, 2.6 ]];

/** Small cells beside the contacts for displays. */
export const CELLS = [[ 22.55, 5.65, 0.37, 0.42 ], [ 22.55, 6.1, 0.37, 0.42 ], [ 22.55, 6.56, 0.37, 0.42 ], [ 22.55, 7.29, 0.37, 0.42 ], [ 22.55, 7.76, 0.37, 0.42 ], [ 23.1, 6.64, 0.36, 0.42 ], [ 23.5, 6.64, 0.36, 0.42 ]];
