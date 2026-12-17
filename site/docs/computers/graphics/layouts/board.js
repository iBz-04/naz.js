// The circuit board of a GeForce GTX 1080 Ti, read from scans of both sides of one and checked against photographs of
// another. Positions are written as they were measured, in millimetres from the upper left corner with y running down, and
// turned into the board's own coordinates, with the origin near its middle and y running up, at the end.
import { electronics, sockets } from 'naz.js/explain';
import * as small from './chips.js';

const { block, chipCapacitor, chipResistor, crystalTray, canCapacitor, drumChoke, flatNoLead, flatPack, fuse, gridPackage, leadRow, polymerCapacitor, powderChoke, powerSlab } = electronics;

/** The point that the model is centred on. */
export const ORIGIN = [ 133, 49 ];
const X = ( x ) => x - ORIGIN[ 0 ], Y = ( y ) => ORIGIN[ 1 ] - y;
const flip = ( list ) => list.map( ( v, i ) => i % 2 === 0 ? X( v ) : Y( v ) );

const COPPER = '#C98F55', GOLD = '#E0B65C', PRINT = '#E9EAE6';

/** A round corner, or the round end of a slot, as a list of points. */
function arc( x, y, r, from, to, n = 8 ) {

	const out = [];
	for ( let i = 0; i <= n; i ++ ) {

		const a = ( from + ( to - from ) * i / n ) * Math.PI / 180;
		out.push( x + r * Math.cos( a ), y + r * Math.sin( a ) );

	}

	return out;

}

/** A slot open at the top edge of the board, for the bridge that joins two cards. */
const bay = ( x0, x1 ) => [ x0 - 0.6, 0, x0, 0.6, ...arc( ( x0 + x1 ) / 2, 9.1, ( x1 - x0 ) / 2, 180, 0 ), x1, 0.6, x1 + 0.6, 0 ];

// clockwise on the page, starting at the upper left corner
const outline = [
	0, 0, ...bay( 13.8, 16.8 ), ...bay( 30.2, 33.2 ), ...bay( 39.2, 42.2 ), ...bay( 55.6, 58.7 ), 261.2, 0, 266.3, 4.3, 266.3, 27.4, ...arc( 258.9, 27.9, 0.5, 270, 180, 3 ), ...arc( 258.9, 32.6, 0.5, 180, 90, 3 ), 266.3, 33.1, 266.3, 94.1, 261.3, 98.3,
	...arc( 141.2, 100.3, 2, 270, 180, 5 ), ...arc( 141, 101.3, 1.8, 180, 90, 5 ), 144.9, 103.1, 144.9, 105.7, 143.5, 108, 132.2, 108, ...arc( 130.85, 103.2, 1.35, 0, - 180 ), 129.5, 110.65, 129, 111.15, 58.6, 111.15, 58.1, 110.65,
	...arc( 57.15, 103.6, 0.95, 0, - 180 ), 56.2, 110.65, 55.7, 111.15, 45.7, 111.15, 45.2, 110.65, ...arc( 43.35, 100.1, 1.8, 0, - 180 ), 41.5, 106.6, 33.4, 106.6, ...arc( 32.4, 99.3, 1, 0, - 90, 4 ), ...arc( 16.1, 99.3, 1, 270, 180, 4 ), 15.1, 106.6, 0, 106.6
];

// x, y and diameter of every hole, and how wide the bare copper around it is on each side
const FIXINGS = [
	[ 5.14, 5.01, 2.95, 7.5 ], [ 7.3, 103.42, 2.95, 7.5 ], [ 36.2, 93.4, 3, 5.6 ], [ 36.2, 14.7, 3, 5.6 ], [ 137, 5.1, 3.05, 5.6 ], [ 137.1, 93.3, 3.05, 5.6 ], [ 203.3, 5.1, 3, 5.6 ], [ 203.4, 93.3, 3, 5.6 ], [ 208.3, 57.1, 3, 5.6 ], [ 261.2, 5.2, 2.9, 5.6 ], [ 261.4, 57.1, 2.9, 5.6 ], [ 261.4, 93.2, 2.9, 5.6 ],
	[ 68.5, 28, 3.07, 5.6, 9.4 ], [ 97.7, 28, 3.07, 5.6, 5.6 ], [ 126.9, 28, 3.07, 5.6, 9.4 ], [ 68.5, 57.2, 3.07, 5.6, 5.6 ], [ 126.9, 57.2, 3.07, 5.6, 5.6 ], [ 68.5, 86.4, 3.07, 5.6, 9.4 ], [ 97.7, 86.3, 3.07, 5.6, 5.6 ], [ 126.9, 86.3, 3.07, 5.6, 9.4 ]
];
const PLAIN = [[ 66.5, 26, 1.1 ], [ 66.5, 88.4, 1.1 ], [ 128.9, 26, 1.1 ], [ 128.9, 88.3, 1.1 ], [ 259.7, 24, 2.7 ], [ 259.7, 36.6, 2.7 ], [ 264.2, 9.4, 1.7 ], [ 264.5, 89, 1.8, 1.2 ]];

// --- parts ---------------------------------------------------------------------

const row = ( count, pitch, width, sides ) => leadRow( count, pitch, width, sides );
const sot23 = () => flatPack( { width: 2.9, depth: 1.3, height: 1, leads: [[ 0, 0, 0.42 ], [ 2, - 0.95, 0.42 ], [ 2, 0.95, 0.42 ]], span: 2.5, foot: 0.4, size: 0.6 } );
const sot6 = () => flatPack( { width: 2, depth: 1.25, height: 0.95, leads: row( 3, 0.65, 0.25, [ 0, 2 ] ), span: 2.1, foot: 0.3 } );
const soic8 = ( { text = [], width = 4.9, depth = 3.9, span = 6 } = {} ) => flatPack( { width, depth, height: 1.6, leads: row( 4, 1.27, 0.42, [ 0, 2 ] ), span, foot: 0.8, dot: 0.25, dotAt: [ - width / 2 + 0.7, - depth / 2 + 0.7 ], text, size: 0.6 } );
const msop8 = () => flatPack( { width: 3, depth: 2, height: 0.9, leads: row( 4, 0.65, 0.26, [ 0, 2 ] ), span: 3.4, foot: 0.4 } );
const qfn = ( size, count, pitch, text = [], letters = 0.5 ) => ( { size, count, pitch, height: 0.8, contact: pitch * 0.5, text, letters } );
const shunt = () => {

	// a current sensor: a strip of metal with a known small resistance, coated black
	const { film, metal } = chipResistor( { length: 6.4, width: 3.2, height: 0.75 } ), ends = fuse( [ block( 1.5, 3, 0.7, 0.78, { x: - 2.35 } ), block( 1.5, 3, 0.7, 0.78, { x: 2.35 } ) ] );
	return { film, metal: fuse( [ metal, ends ] ), ceramic: block( 5, 3, 0.04, 0.6 ), mark: chipResistor( { length: 6.4, width: 3.2, height: 0.75, text: '5M0' } ).mark };

};

// the 190 contacts under a memory chip, which can be seen at the place that this card leaves empty
export const BALLS = [];
for ( let i = 0; i < 19; i ++ ) for ( const y of [ - 4.28, - 3.63, - 2.98, - 2.33, - 1.68, 1.57, 2.22, 2.87, 3.52, 4.17 ] ) BALLS.push( [ ( i - 9 ) * 0.65, y ] );
const memory = () => gridPackage( { width: 14, depth: 10, height: 1.1, gap: 0.3, balls: BALLS, ball: 0.38 } );

/** Names and places of the memory chips, lying along the board or standing upright. */
export const MEMORY = [
	[ 'M1', 47.6, 21.7, 0 ], [ 'M2', 47.6, 40.8, 0 ], [ 'M3', 47.6, 56.8, 0 ], [ 'M4', 47.6, 74.9, 0 ], [ 'M5', 71.8, 12.1, 90 ], [ 'M6', 90.7, 12.1, 90 ], [ 'M7', 106.8, 12.1, 90 ], [ 'M8', 125.8, 12.1, 90 ],
	[ 'M9', 145.2, 24.2, 0 ], [ 'M10', 145.2, 43.2, 0 ], [ 'M12', 145.2, 78.2, 0 ]
];

/** The seven chokes that feed the processor, from the top down. */
export const CHOKES = [ 21.1, 32.2, 43.4, 54.5, 65.7, 77, 88.1 ].map( ( y, i ) => [ `L${ 6 + i }`, 169.8, y ] );

/** The fourteen double transistors beside them. */
export const SWITCHES = [[ 'Q100', 6.4 ], [ 'Q14', 13.2 ], [ 'Q26', 23, 181 ], [ 'Q15', 28.9 ], [ 'Q16', 34.7 ], [ 'Q17', 40.5 ], [ 'Q18', 46.3 ], [ 'Q19', 57.1 ], [ 'Q20', 62.9 ], [ 'Q21', 68.7 ], [ 'Q22', 74.5 ], [ 'Q23', 80.4 ], [ 'Q24', 86 ], [ 'Q25', 91.9 ]].map( ( [ name, y, x = 180 ] ) => [ name, x, y ] );

const front = [
	[ 'J1', sockets.displayPort, - 3.1, 23.9, 0 ], [ 'J5', sockets.hdmi, - 3, 46.2, 0 ], [ 'J3', sockets.displayPort, - 3.1, 69.5, 0 ], [ 'J4', sockets.displayPort, - 3.1, 92.1, 0 ],
	[ 'J12', sockets.powerSocket, 232.5, - 0.7, 0, { columns: 3, width: 15, colors: { plastic: '#3D4148' } } ], [ 'J13', sockets.powerSocket, 249.8, - 0.7, 0, { columns: 4, width: 19, colors: { plastic: '#3D4148' } } ],
	[ 'J11', sockets.wireSocket, 229.8, 86.8, 0, { count: 4, width: 10.6, colors: { plastic: '#3D4148' } } ], [ 'J7', sockets.wireSocket, 210.6, 7.6, 90, { count: 2, pitch: 2.5, width: 7.8, depth: 6.4, colors: { plastic: '#E9E6DC' } } ],
	...MEMORY.map( ( [ name, x, y, turn ] ) => [ name, memory, x, y, turn, { colors: { plastic: '#3A3D3F' } } ] ),
	...CHOKES.map( ( [ name, x, y ] ) => [ name, powderChoke, x, y, 0, { text: 'R22', turn: 90, colors: { grey: '#8C8480' } } ] ),
	[ 'L32', powderChoke, 161.4, 7.8, 90, { width: 7.7, depth: 8.1, height: 4, text: 'R22', turn: 180, colors: { grey: '#9C9894' } } ], [ 'L25', powderChoke, 171.1, 10.6, 0, { width: 7.7, depth: 8, height: 4, text: 'R22', colors: { grey: '#9C9894' } } ],
	[ 'L1', powderChoke, 28.5, 34.1, 90, { width: 6.7, depth: 6.8, height: 3, colors: { grey: '#A09C98' } } ], [ 'L3', powderChoke, 143.9, 89.5, 90, { width: 5.1, depth: 5.2, height: 2.4, lead: 2.4, colors: { grey: '#8C8480' } } ],
	[ 'L16', powderChoke, 252.4, 54.7, 90, { width: 10, depth: 10.9, height: 4.8, text: '1R0', turn: 180, colors: { grey: '#8C8480' } } ], [ 'L15', powderChoke, 251.7, 77.4, 0, { width: 5.6, depth: 5, height: 2.6, lead: 2.2, text: '4R7', colors: { grey: '#8C8480' } } ],
	[ 'L14', drumChoke, 240.6, 33.7, 0, { text: '1R0', turn: 90, colors: { plastic: '#55585D' } } ], [ 'L18', drumChoke, 256.2, 85.4, 0, { text: '1R0', turn: 90, colors: { plastic: '#55585D' } } ],
	...SWITCHES.map( ( [ name, x, y ] ) => [ name, powerSlab, x, y, 0, { colors: { plastic: '#3A3C40' } } ] ),
	...[[ 'Q28', 189.6, 13.2 ], [ 'Q31', 195.7, 13.2 ], [ 'Q30', 190.6, 23.7 ], [ 'Q29', 189.6, 47.2 ], [ 'Q32', 195.7, 47.2 ], [ 'Q27', 189.6, 58.2 ]].map( ( [ name, x, y ] ) => [ name, powerSlab, x, y, 90, { width: 6.1, depth: 5.3, colors: { plastic: '#3A3C40' } } ] ),
	...[[ 'U10', 194.3, 6.2 ], [ 'U9', 191.6, 32.3 ], [ 'U7', 190.1, 36.9 ], [ 'U11', 196.5, 25.3 ], [ 'U12', 196.8, 38.4 ], [ 'U13', 196.8, 58.8 ], [ 'U8', 191.2, 67.2 ], [ 'U65', 191.2, 77.3 ], [ 'U64', 191.2, 87.3 ], [ 'U15', 203.5, 13.4 ]].map( ( [ name, x, y ] ) => [ name, flatNoLead, x, y, 0, qfn( 3.3, 5, 0.5 ) ] ),
	[ 'U26', flatNoLead, 253.8, 64.9, 0, qfn( 4.1, 4, 0.65 ) ], [ 'U2', flatNoLead, 26.8, 26.6, 0, qfn( 3.8, 5, 0.6 ) ],
	...[[ 'C108', 15.8 ], [ 'C109', 21.05 ], [ 'C110', 26.3 ], [ 'C111', 31.55 ], [ 'C112', 36.8 ], [ 'C113', 42.05 ], [ 'C114', 47.3 ], [ 'C115', 52.55 ], [ 'C116', 57.8 ], [ 'C117', 63.05 ], [ 'C118', 68.3 ], [ 'C119', 73.55 ], [ 'C120', 78.8 ], [ 'C121', 84.05 ], [ 'C122', 89.3 ]].map( ( [ name, y ] ) => [ name, polymerCapacitor, 158.05, y, 0, { text: [ '330' ] } ] ),
	...[[ 'C104', 148.75, 8.5 ], [ 'C107', 154.1, 8.5 ], [ 'C123', 135.6, 13 ], [ 'C57', 37.3, 28.8 ], [ 'C58', 37.3, 38.4 ], [ 'C51', 31.6, 59.7 ], [ 'C52', 31.7, 69.1 ]].map( ( [ name, x, y ] ) => [ name, polymerCapacitor, x, y, 90, { text: [ '337' ] } ] ),
	[ 'C23', polymerCapacitor, 19.9, 21, 0, { text: [ '337' ] } ],
	...[[ 'C189', 204.7, 28.2 ], [ 'C190', 204.7, 33.5 ], [ 'C205', 209.3, 40.2 ], [ 'C206', 209.3, 45.6 ], [ 'C208', 204.6, 67.1 ], [ 'C191', 204.7, 81.8 ], [ 'C192', 204.7, 87.2 ]].map( ( [ name, x, y ] ) => [ name, polymerCapacitor, x, y, 0, { text: [ '100', 'C6N' ], band: true, colors: { mark: '#B9C8E8' } } ] ),
	...[[ 'C1001', 239.9, 43 ], [ 'C1002', 241.3, 53.2 ], [ 'C1003', 242.5, 63.2 ], [ 'C1004', 236.5, 71.3 ], [ 'C1005', 243.2, 79.1 ], [ 'C1006', 240.2, 89.2 ]].map( ( [ name, x, y ] ) => [ name, canCapacitor, x, y, 180, { diameter: 8, height: 6.9, text: [ '270', '16V', 'OCRZ' ], colors: { ink: '#2F7FC4' } } ] ),
	[ 'RS1', shunt, 228.9, 29.2, 0 ], [ 'RS2', shunt, 249.7, 46, 180 ], [ 'RS3', shunt, 250.9, 92.4, 0 ],
	[ 'U1', soic8, 19.1, 14.5, 90 ], [ 'U3', soic8, 28, 14.7, 0 ], [ 'U5', soic8, 31.3, 51, 0 ], [ 'U4', msop8, 31.1, 25.7, 90 ], [ 'U27', msop8, 256.9, 75.3, 90 ],
	[ 'Q1', sot23, 4.8, 12.2, - 90 ], [ 'Q2', sot23, 8.9, 12.2, - 90 ], [ 'Q3', sot23, 20.2, 56.2, 0 ], [ 'Q5', sot23, 42.8, 32.9, - 90 ], [ 'Q6', sot23, 42.8, 67.3, - 90 ], [ 'Q7', sot23, 79.4, 7.2, 180 ], [ 'Q8', sot23, 114.6, 7.2, 180 ], [ 'Q11', sot23, 150.3, 32, 90 ], [ 'Q12', sot23, 150.3, 67, 90 ], [ 'D4', sot23, 233, 79.2, 0 ], [ 'U6', sot6, 59.8, 12.8, 90 ]
];

const under = [
	[ 'U501', flatNoLead, 222.4, 33.4, 0, qfn( 5.1, 10, 0.4, [ 'UP9511P' ], 0.55 ) ], [ 'Y501', crystalTray, 56, 86.1, 0, { length: 5, width: 3.2, height: 1.1, text: [ '27.000' ] } ], [ 'U526', flatNoLead, 145.8, 90.8, 0, qfn( 3.3, 5, 0.5 ) ],
	[ 'Q503', powerSlab, 235.4, 77.4, 90, { width: 3.3, depth: 3.2, pitch: 0.65, contact: 0.3 } ], [ 'Q504', powerSlab, 231, 77.4, 90, { width: 3.3, depth: 3.2, pitch: 0.65, contact: 0.3 } ],
	[ 'U510', flatNoLead, 192.5, 16.7, 0, qfn( 2.2, 3, 0.5 ) ], [ 'U518', msop8, 186.4, 16.3, 90 ], [ 'U513', msop8, 189.7, 50.4, 90 ], [ 'U505', flatNoLead, 197, 52.1, 0, qfn( 2.1, 3, 0.5 ) ], [ 'Q535', flatNoLead, 167.5, 92.9, 0, qfn( 2.4, 4, 0.5 ) ], [ 'Q577', flatNoLead, 142.1, 8, 0, qfn( 2.4, 4, 0.5 ) ],
	...[[ 238.3, 29, - 90 ], [ 217.2, 49.5, - 90 ], [ 221, 53.5, - 90 ], [ 217.5, 53.5, - 90 ], [ 213.4, 53.5, - 90 ], [ 212.7, 48.9, 90 ], [ 225.3, 69.6, 0 ], [ 221.5, 69.6, 0 ], [ 221.5, 78, 0 ], [ 221.5, 81.7, 180 ], [ 205.3, 17.9, 0 ], [ 205.6, 65.4, 180 ], [ 208.5, 66.9, 0 ], [ 167.1, 88.7, 180 ], [ 144.5, 5.3, 90 ], [ 25.3, 13.9, 180 ], [ 17.5, 15.2, - 90 ],
		[ 23.6, 19.3, - 90 ], [ 13.5, 22.9, 180 ], [ 14.2, 27, 180 ], [ 9.8, 26, 0 ], [ 4.1, 21, 90 ], [ 6, 44.9, 180 ], [ 35.2, 61.6, 0 ], [ 3.6, 66.3, - 90 ], [ 3.6, 72.1, - 90 ], [ 5.7, 88.7, - 90 ], [ 6.4, 93.2, - 90 ], [ 10.5, 93.2, 0 ]].map( ( [ x, y, turn ], i ) => [ `QA${ i }`, sot23, x, y, turn ] ),
	...[[ 227.8, 43.5, 0 ], [ 180.5, 18.2, 0 ], [ 187.4, 19.6, 0 ], [ 190.8, 53.5, 0 ], [ 187.8, 53.4, 0 ], [ 201, 66.3, 0 ], [ 191.2, 92.4, 90 ], [ 28.6, 14, 0 ], [ 21.4, 14.6, 0 ], [ 31.7, 19.8, 0 ], [ 28.5, 19.3, 90 ], [ 31, 23.1, 0 ], [ 18, 26.8, 90 ], [ 21.6, 26.8, 90 ], [ 5.4, 27, 0 ], [ 32.9, 50.6, 90 ], [ 13, 66.1, 0 ], [ 12.8, 69.3, 0 ], [ 17.5, 89.2, 0 ], [ 17.8, 93.4, 0 ], [ 223.8, 56.8, 0 ], [ 223.1, 60, 0 ], [ 148.7, 8, 0 ]].map( ( [ x, y, turn ], i ) => [ `QB${ i }`, sot6, x, y, turn ] ),
	...[[ 178, 5.2 ], [ 174.7, 7.9 ], [ 174.7, 26.6 ], [ 174.7, 34.4 ], [ 174.7, 39.9 ], [ 174.7, 56.3 ], [ 174.7, 61.8 ], [ 174.7, 82.3 ], [ 174.7, 85 ], [ 163.1, 90.2 ], [ 163.1, 92.3 ], [ 163.1, 94.4 ], [ 29.8, 35.8 ], [ 29.7, 38.2 ]].map( ( [ x, y ], i ) => [ `RA${ i }`, chipResistor, x, y, 0, { length: 3.2, width: 1.6, height: 0.6 } ] ),
	[ 'C649', chipCapacitor, 163.1, 88.1, 0, { length: 3.2, width: 1.6, height: 1.4, body: 'grey' } ], [ 'C1363', chipCapacitor, 32.2, 33.1, 90, { length: 3.2, width: 1.6, height: 1.4, body: 'grey' } ], [ 'C1367', chipCapacitor, 30.2, 33.1, 90, { length: 3.2, width: 1.6, height: 1.4, body: 'grey' } ]
];

// --- small parts ---------------------------------------------------------------

/** Two bare patches of solder where a part could be. */
const pair = ( { length, width, end } ) => ( { pad: fuse( [ - 1, 1 ].map( ( s ) => block( end, width, 0.05, 0.12, { corner: 0.06, x: s * ( length - end ) / 2 } ) ) ) } );

/** A capacitor or resistor with no more corners than can be seen from the far end of a desk. */
const simple = ( { length, width, height, body } ) => {

	const end = length * 0.24;
	return {
		[ body ]: block( length - 2 * end, width * 0.96, 0.02, height * 0.97 ),
		metal: fuse( [ - 1, 1 ].map( ( s ) => block( end, width, 0, height, { x: s * ( length - end ) / 2 } ) ) )
	};

};

const SIZES = { '0402': { length: 1.05, width: 0.52 }, '0603': { length: 1.65, width: 0.82 }, '0805': { length: 2.1, width: 1.28 } };
const BOXES = { '0402': [ 1.55, 0.86 ], '0603': [ 2.46, 1.27 ], '0805': [ 3.06, 1.7 ] };
const HEIGHTS = { '0402': 0.5, '0603': 0.8, '0805': 1.1 };
const PADS = { '0402': { length: 1.5 - 0.15, width: 0.5, end: 0.46 }, '0603': { length: 2.15, width: 0.86, end: 0.68 }, '0805': { length: 2.7, width: 1.3, end: 0.8 } };

const chips = [], boxes = { top: [], under: [] };
for ( const [ lists, side ] of [[ small.TOP, 'top' ], [ small.UNDER, 'under' ]] ) for ( const name in lists ) {

	const kind = name[ 0 ], size = name.slice( 1, 5 ), pale = name.endsWith( 'PALE' ), list = lists[ name ], places = [], [ l, w ] = BOXES[ size ];
	for ( let i = 0; i < list.length; i += 3 ) {

		const x = X( list[ i ] ), y = Y( list[ i + 1 ] ), up = list[ i + 2 ], a = ( up ? w : l ) / 2, b = ( up ? l : w ) / 2;
		places.push( x, y, up );
		boxes[ side ].push( [ 0.13, x - a, y - b, x + a, y - b, x + a, y + b, x - a, y + b, x - a, y - b ] );

	}

	const options = kind === 'E' ? PADS[ size ] : Object.assign( { height: kind === 'R' ? 0.36 : HEIGHTS[ size ], body: kind === 'R' ? 'film' : pale ? 'grey' : 'dielectric' }, SIZES[ size ] );
	chips.push( side === 'under' ? [ kind === 'E' ? pair : simple, options, places, 'under' ] : [ kind === 'E' ? pair : simple, options, places ] );

}

// --- pads, copper and print ------------------------------------------------------

const pads = [], patches = [], bare = [];
const pad = ( x, y, w, h, side = 1, round = 0.15 ) => pads.push( [ X( x ), Y( y ), w, h, 0, round, 0, side, '', 2 ] );
const drilled = ( x, y, size, hole ) => pads.push( [ X( x ), Y( y ), size, size, 0, 1, hole, 3, '' ] );
const open = ( x, y, size, hole ) => pads.push( [ X( x ), Y( y ), size, size, 0, 1, hole, 3, '', 1 ] );

for ( const [ x, y, , top, down = top ] of FIXINGS ) bare.push( [ X( x ), Y( y ), top, COPPER ], ...( down > top ? [[ X( x ), Y( y ), down, COPPER, 'under' ]] : [] ) );

// places left empty: two large capacitors of the main supply, a module and a monitoring chip, a spare memory chip
for ( const [ x, y ] of [[ 204.5, 22.8 ], [ 209.3, 51 ]] ) for ( const s of [ - 3.1, 3.1 ] ) pad( x + s, y, 2.3, 3 );
for ( const y of [ 5.6, 11.6 ] ) pad( 143.3, y, 3, 2.3 );
for ( let i = 0; i < 23; i ++ ) for ( const x of [ 217.7, 231 ] ) pad( x, 38.9 + i * 0.996, 1.55, 0.55 );
for ( let i = 0; i < 12; i ++ ) {

	const t = ( i - 5.5 ) * 0.5;
	for ( const x of [ 210.1, 218.4 ] ) pad( x, 70.1 + t, 1.35, 0.28 );
	for ( const y of [ 65.9, 74.2 ] ) pad( 214.25 + t, y, 0.28, 1.35 );

}

for ( let i = 0; i < 20; i ++ ) pad( 13.65, 42.7 + i * 0.5, 2.3, 0.28 );
for ( const [ x, y ] of BALLS ) pad( 145.2 + x, 59.2 - y, 0.36, 0.36, 1, 1 );
for ( const [ x, y ] of [[ 252, 39.8 ], [ 252, 42.7 ]] ) pad( x, y, 1.5, 1.1 );
for ( const y of [ 15.6, 21.7, 27.7, 33.6, 39.7, 45.7, 51.7, 57.7, 63.7, 69.7 ] ) for ( const x of [ 158.2, 164.4 ] ) pad( x, y, 2.3, 3, 2 );
for ( const x of [ 227.3, 231.5, 235.7, 242.1, 246.3, 250.5, 254.7 ] ) for ( const y of [ 13.9, 18.1 ] ) drilled( x + ( x > 240 ? - 1.1 + 0.1 * 4 : 0.4 ), y, 3.1, 1.5 );
for ( const x of [ 248.4, 252.7 ] ) for ( const y of [ 24, 28.2, 32.4, 36.6 ] ) pad( x, y, 3.1, 3.1, 3, 1 );
for ( let i = 0; i < 8; i ++ ) for ( const x of [ 20.1, 22, 24 ] ) pad( x, 68 + i * 1.93, 1.1, 1.1, 3, 0.4 );
for ( const [ x, y ] of [[ 24.1, 61.6 ], [ 26.9, 65 ], [ 26.9, 74.4 ], [ 15.6, 76.9 ], [ 26.9, 81.4 ], [ 15.6, 83.1 ], [ 6, 80.6 ], [ 26.9, 89.1 ], [ 24.1, 91.4 ]] ) pad( x, y, 2.3, 2.3, 3, 1 );
for ( const y of [ 15.7, 32.3, 61.1, 77.4, 83.6 ] ) {

	pad( 11.3, y, 2.8, 1.4, 2, 1 );
	pad( 3.6, y, 4.2, 1.3, 2, 1 );

}

for ( const y of [ 39, 54 ] ) {

	pad( 10, y, 4.4, 1.7, 2, 1 );
	pad( 3.6, y, 3.8, 2, 2, 1 );

}

for ( const [ x, y ] of [[ 52.9, 90.8 ], [ 54.2, 90.8 ], [ 56.8, 90.8 ], [ 58, 90.8 ], [ 52.9, 93.4 ], [ 54.2, 93.4 ], [ 55.5, 93.4 ], [ 56.8, 93.4 ], [ 58, 93.4 ]] ) open( x, y, 1.3, 0.75 );
for ( let i = 0; i < 4; i ++ ) drilled( 226.8 + i * 2, 86.3, 1.7, 0.8 );

// contacts along the lower edge for the slot, and along the upper edge for the bridge to a second card
const face = ( x0, y0, x1, y1, sides = 3, color = GOLD ) => patches.push( [ color, sides, flip( [ x0, y0, x1, y0, x1, y1, x0, y1 ] ) ] );
for ( let i = 0; i < 82; i ++ ) {

	// the last contact but one on this side is short, so that it touches after all the others
	const x = 45.75 + i + ( i > 10 ? 2 : 0 ); // the key takes the room of two contacts
	face( x - 0.35, 105.55, x + 0.35, i === 80 ? 108.6 : 109.6, 1 );
	face( x - 0.35, 105.55, x + 0.35, 109.6, 2 );

}

for ( const from of [ 17.4, 42.8 ] ) for ( let i = 0; i < 13; i ++ ) face( from + i, 1, from + i + 0.8, 5.7 );
for ( const [ a, b ] of [[ 10.8, 13 ], [ 33.8, 38.6 ], [ 59.3, 61.4 ]] ) face( a, 1, b, 5.7 );
face( 33.9, 102.6, 41, 106.5, 3 );
face( 132.5, 103.4, 144.6, 105.6, 3, '#E7C25A' );
face( 15, 58.3, 27, 65.1, 1, PRINT );
face( 18.7, 66.6, 25.7, 84, 2, '#C9CCC8' );

for ( const [ list, under_ ] of [[ small.POINTS.top, '' ], [ small.POINTS.under, 'under' ]] ) for ( let i = 0; i < list.length; i += 2 ) bare.push( [ X( list[ i ] ), Y( list[ i + 1 ] ), 0.55, COPPER, under_ || 'top' ] );
const vias = [];
for ( let i = 0; i < small.HOLES.length; i += 2 ) vias.push( [ X( small.HOLES[ i ] ), Y( small.HOLES[ i + 1 ] ), 0.22, '' ] );

const frame = ( x0, y0, x1, y1, w = 0.16 ) => [ w, ...flip( [ x0, y0, x1, y0, x1, y1, x0, y1, x0, y0 ] ) ], path = ( w, ...points ) => [ w, ...flip( points ) ];
const curve = ( x, y, r, from, to ) => arc( x, y, r, from, to, 40 );
const lines = [
	...boxes.top, frame( 138, 54.1, 152.4, 64.3 ), frame( 217.1, 37.9, 231.9, 61.8 ), frame( 60, 20.2, 135.3, 94.1 ), frame( 72.1, 31.6, 123.3, 82.7 ), frame( 73.8, 33.4, 121.6, 81.1 ),
	...MEMORY.map( ( [ , x, y, turn ] ) => turn ? frame( x - 5.15, y - 7.15, x + 5.15, y + 7.15 ) : frame( x - 7.15, y - 5.15, x + 7.15, y + 5.15 ) ),
	...CHOKES.map( ( [ , x, y ] ) => frame( x - 5.9, y - 5.35, x + 5.9, y + 5.35 ) ), ...front.filter( ( p ) => p[ 1 ] === polymerCapacitor ).map( ( [ , , x, y, turn ] ) => turn ? frame( x - 2.35, y - 4.05, x + 2.35, y + 4.05 ) : frame( x - 4.05, y - 2.35, x + 4.05, y + 2.35 ) ),
	path( 0.16, 59.7, 70, ...curve( 97.7, 57.2, 40.1, 161, 199 ) ), path( 0.16, ...curve( 97.7, 57.2, 40.1, 55, 125 ) ), path( 0.16, ...curve( 97.7, 57.2, 40.1, - 71, - 61 ) ), path( 0.16, ...curve( 97.7, 57.2, 40.1, - 119, - 109 ) ),
	path( 0.14, 266, 21.1, 253.6, 21.1, 253.6, 39.5, 266, 39.5 ), path( 0.14, 207.4, 1.2, 223.3, 1.2, 223.3, 7.6, 215, 7.6 ), frame( 258.3, 46.8, 261.2, 52.4, 0.14 )
];

// what is printed beside the larger parts
const texts = [
	...MEMORY.map( ( [ name, x, y, turn ] ) => turn ? [ name, X( x ), Y( y - 7.9 ), 0.8 ] : x < 100 ? [ name, X( x + 8 ), Y( y ), 0.8, 90 ] : [ name, X( x - 7.9 ), Y( y ), 0.8, 90 ] ), [ 'M11', X( 137.1 ), Y( 59.4 ), 0.8, 90 ],
	...[[ 'Q100', 180, 2.8 ], [ 'Q14', 180.3, 17 ], [ 'Q26', 181.6, 19.7 ], [ 'Q18', 179.9, 50 ], [ 'Q19', 179.8, 53.2 ], [ 'Q25', 180.3, 95.5 ], [ 'Q28', 188, 17.3 ], [ 'Q31', 195.7, 17.5 ], [ 'Q30', 190.7, 19.8 ], [ 'Q29', 189.5, 51.2 ], [ 'Q32', 195.9, 51.4 ], [ 'Q27', 189.7, 54.1 ], [ 'U10', 194.8, 3.8 ], [ 'U11', 196.7, 23 ], [ 'U12', 198.5, 41 ], [ 'U13', 196.4, 56.6 ], [ 'U65', 191.5, 74.6 ], [ 'U64', 191.5, 85 ], [ 'C93', 143.7, 3.5 ], [ 'C104', 148.8, 3.5 ], [ 'C107', 154.1, 3.5 ], [ 'C122', 155.6, 92.7 ], [ 'C208', 205.9, 64 ], [ 'C191', 205.7, 78.7 ], [ 'C192', 205.5, 90.2 ], [ 'U20', 217.6, 64.7 ], [ 'ASSY1', 229, 62.6 ], [ 'RS1', 229, 31.7 ], [ 'RS2', 248.7, 48.6 ], [ 'RS3', 251, 95.4 ], [ 'U26', 254.1, 61.9 ], [ 'J15', 259.7, 20.3 ], [ 'U5', 31.6, 46.4 ], [ 'Q3', 20.3, 53.7 ], [ 'J12', 239.6, 15.6 ], [ 'D4', 233.1, 76.8 ], [ 'C252', 252.9, 74.1 ], [ 'G1', 104.4, 26.1 ]].map( ( [ text, x, y ] ) => [ text, X( x ), Y( y ), 0.75 ] ),
	...[[ 'C189', 199.6, 28.4 ], [ 'C190', 199.2, 33.5 ], [ 'C205', 203.6, 40.6 ], [ 'C206', 203.8, 45.6 ], [ 'C207', 203.3, 51 ], [ 'J13', 258.6, 14.3 ], [ 'J8', 224, 6.3 ], [ 'J17', 223.2, 9.6 ], [ 'J14', 262, 49.8 ], [ 'RS4', 254.1, 41.7 ], [ 'L16', 246.4, 56.6 ], [ 'J1', 15.4, 26 ], [ 'J5', 15.5, 48.4 ], [ 'J3', 16.8, 71.7 ], [ 'J4', 15.5, 91.9 ], [ 'C51', 34.9, 59.6 ], [ 'C52', 34.9, 69.4 ], [ 'C57', 34.1, 29 ], [ 'C58', 34.2, 37.5 ], [ 'L1', 33.5, 35 ], [ 'J6', 27.8, 70 ]].map( ( [ text, x, y ] ) => [ text, X( x ), Y( y ), 0.75, 90 ] ),
	...CHOKES.slice( 0, 7 ).map( ( [ name, x, y ] ) => [ name, X( x - 6.6 ), Y( y - 3.9 ), 0.75, 90 ] ), ...[ 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121 ].map( ( n, i ) => [ `C${ n }`, X( 152.9 ), Y( 15.8 + i * 5.25 ), 0.75, 90 ] )
];

/** The layout for `BoardModel`, centred on `ORIGIN`. */
export const CARD = {
	outline: flip( outline ), holes: [ ...FIXINGS.map( ( h ) => h.slice( 0, 3 ) ), ...PLAIN ].map( ( [ x, y, d, stretch ] ) => [ X( x ), Y( y ), d, stretch ] ), bare, patches, pads, vias, tracks: { top: [], bottom: [] }, pour: { top: [], bottom: [] }, lines, linesUnder: [
		...boxes.under, frame( 81.9, 41.4, 113.4, 77.4, 0.2 ), frame( 70, 96.4, 121, 102.9, 0.5 ), path( 0.2, 264.4, 2, 60, 2 ), path( 0.2, 260, 96.3, 161, 96.3, 158.6, 93.9, 148, 93.9, 139.5, 96.3, 38, 96.3 )
	], texts, chips,
	parts: [ ...front.map( ( [ name, build, x, y, turn, options ] ) => [ name, build, X( x ), Y( y ), turn, options ] ), ...under.map( ( [ name, build, x, y, turn, options ] ) => [ name, build, X( x ), Y( y ), turn, options, 'under' ] ) ]
};
