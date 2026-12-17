// The face of the Uno's microcontroller: where the blocks of its silicon are, measured on a 1900 by 1878 grid that covers
// the 2.99 by 2.95 mm chip, with the rows counted from the top.
import { BufferGeometry, Float32BufferAttribute } from 'naz.js';
import { lettering, seededRandom } from 'naz.js/explain';

const W = 2.99, H = 2.95, X = ( px ) => ( px / 1900 - 0.5 ) * W, Y = ( py ) => ( 0.5 - py / 1878 ) * H, S = W / 1900;

export const SIZE = [ W, H, 0.3 ];

/** The 28 pads that are wired to a pin, anticlockwise from the lower end of the left side. */
export const PADS = [
	[ 82, 1590 ], [ 82, 1672 ], [ 207, 1797 ], [ 290, 1797 ], [ 371, 1797 ], [ 525, 1797 ], [ 1447, 1797 ], [ 1527, 1797 ], [ 1610, 1797 ], [ 1690, 1797 ], [ 1815, 1672 ], [ 1815, 1590 ], [ 1815, 1447 ],
	[ 1815, 616 ], [ 1815, 476 ], [ 1815, 277 ], [ 1690, 85 ], [ 1608, 85 ], [ 1525, 85 ], [ 1443, 85 ], [ 455, 85 ], [ 373, 85 ], [ 290, 85 ], [ 207, 85 ], [ 82, 208 ], [ 82, 308 ], [ 82, 468 ], [ 82, 547 ]
].map( ( [ x, y ] ) => [ X( x ), Y( y ) ] );

const SPARE = [[ 82, 386 ], [ 82, 1507 ], [ 1815, 553 ], [ 1815, 1512 ]].map( ( [ x, y ] ) => [ X( x ), Y( y ) ] );

// colours of the oxide, the metal and the circuits under the microscope
const FIELD = '#33436F', RAIL = '#C6CFAD', ARRAY = '#B9C49A', SEAM = '#7F8C63', FILL = '#8C9960', BUS = '#93A055', PINK = '#C987BE', MAUVE = '#9A7A9C', STEEL = '#7FA3C4', TEAL = '#4F79B0', LOGIC = '#40583A', WIRE = '#647D50', EDGE = '#4C80BD', PAD = '#DDE9EF', BROWN = '#8D6B62';

// [ left, top, right, bottom, colour ], each drawn over the ones before it
const BLOCKS = [
	[ 24, 24, 1876, 1854, EDGE ], [ 60, 60, 1840, 1818, FIELD ],
	[ 138, 60, 502, 110, BROWN ], [ 1398, 60, 1760, 110, BROWN ], [ 138, 1770, 592, 1820, BROWN ], [ 1322, 1770, 1760, 1820, BROWN ], [ 60, 140, 110, 578, BROWN ], [ 60, 1462, 110, 1740, BROWN ], [ 1790, 140, 1840, 645, BROWN ], [ 1790, 1416, 1840, 1740, BROWN ],
	[ 150, 150, 545, 1190, TEAL ], [ 345, 150, 545, 1190, FIELD ], [ 150, 150, 200, 300, FILL ],
	[ 545, 146, 1587, 440, FILL ], [ 545, 85, 1237, 143, PINK ], [ 820, 85, 962, 120, FILL ], [ 1237, 85, 1360, 160, FILL ], [ 545, 378, 1587, 412, FIELD ], [ 860, 196, 1000, 226, PINK ],
	[ 1587, 150, 1752, 1190, LOGIC ], [ 1752, 684, 1818, 1380, LOGIC ], [ 1230, 150, 1750, 176, FIELD ],
	[ 84, 1056, 230, 1422, FILL ], [ 90, 1320, 168, 1422, LOGIC ], [ 230, 1056, 345, 1190, LOGIC ],
	[ 150, 1190, 1752, 1730, LOGIC ], [ 190, 1110, 1170, 1440, FIELD ], [ 1170, 1110, 1590, 1200, FIELD ], [ 632, 1730, 1284, 1797, LOGIC ],
	[ 220, 192, 270, 300, STEEL ], [ 274, 192, 286, 460, PINK ], [ 288, 192, 326, 460, FIELD ], [ 222, 308, 268, 370, PINK ], [ 190, 400, 214, 520, STEEL ], [ 216, 440, 326, 555, TEAL ],
	[ 248, 560, 328, 646, PINK ], [ 248, 668, 328, 748, PINK ], [ 84, 620, 345, 1054, MAUVE ], [ 116, 640, 196, 680, STEEL ], [ 248, 560, 328, 646, PINK ], [ 248, 668, 328, 748, PINK ], [ 172, 684, 238, 876, '#B594AE' ], [ 102, 712, 130, 780, PINK ], [ 134, 686, 168, 806, STEEL ],
	[ 104, 830, 136, 874, STEEL ], [ 248, 756, 334, 832, STEEL ], [ 248, 850, 334, 882, '#93B6CF' ], [ 148, 880, 238, 984, '#B594AE' ], [ 104, 880, 122, 980, PINK ], [ 248, 886, 290, 930, PINK ], [ 296, 886, 334, 976, '#A585A6' ], [ 248, 936, 288, 984, STEEL ], [ 122, 996, 290, 1050, TEAL ], [ 124, 998, 142, 1048, PINK ], [ 230, 1002, 284, 1030, STEEL ],
	[ 1434, 1405, 1750, 1696, TEAL ], [ 1436, 1410, 1590, 1480, MAUVE ], [ 1620, 1410, 1735, 1450, PINK ], [ 1612, 1452, 1720, 1530, '#8A9CC8' ], [ 1440, 1530, 1532, 1580, PINK ], [ 1440, 1584, 1500, 1690, MAUVE ], [ 1532, 1534, 1596, 1620, '#A585A6' ], [ 1560, 1570, 1600, 1640, PINK ], [ 1628, 1540, 1690, 1620, STEEL ], [ 1690, 1600, 1735, 1690, PINK ], [ 1510, 1662, 1550, 1690, PINK ], [ 1612, 1630, 1680, 1690, MAUVE ], [ 1554, 1660, 1596, 1690, STEEL ],
	[ 553, 448, 1521, 1105, ARRAY ], [ 1521, 448, 1587, 1043, ARRAY ], [ 553, 975, 1521, 1013, '#44587A' ]
];

const RING = [ 130, 131, 520, 131, 520, 70, 1380, 70, 1380, 131, 1770, 131, 1770, 665, 1835, 665, 1835, 1400, 1770, 1400, 1770, 1750, 1305, 1750, 1305, 1815, 612, 1815, 612, 1750, 130, 1750, 130, 1440, 66, 1440, 66, 597, 130, 597, 130, 131 ];
const RIM = [ 100, 42, 1800, 42, 1860, 102, 1860, 1776, 1800, 1836, 100, 1836, 42, 1776, 42, 102, 100, 42 ];

/**
 * The picture on the silicon as flat sheets of colour, each a little above the last.
 *
 * @param {number} z - Height of the surface.
 * @return {Array<Array>} [ geometry, colour ] of each sheet, from the bottom up.
 */
export function siliconFace( z ) {

	const out = [], step = 0.0012, random = seededRandom( 328 );
	let level = 0;
	const scale = ( line ) => line.map( ( v, i ) => i % 2 === 0 ? X( v ) : Y( v ) );
	const lines = ( list, width, color ) => {

		level ++;
		out.push( [ lettering.ribbon( list.map( scale ), Array.isArray( width ) ? width.map( ( w ) => w * S ) : width * S, { z: z + level * step, round: 4 } ), color ] );

	};

	// neighbouring blocks share a sheet for as long as they do not overlap, which keeps the number of sheets small
	const sheets = [];
	for ( const b of BLOCKS ) {

		let k = 0;
		sheets.forEach( ( sheet, i ) => {

			if ( sheet.some( ( a ) => a[ 0 ] < b[ 2 ] && b[ 0 ] < a[ 2 ] && a[ 1 ] < b[ 3 ] && b[ 1 ] < a[ 3 ] ) ) k = i + 1;

		} );
		( sheets[ k ] = sheets[ k ] || [] ).push( b );

	}

	for ( const sheet of sheets ) {

		level ++;
		for ( const color of new Set( sheet.map( ( b ) => b[ 4 ] ) ) ) {

			const p = [];
			for ( const [ l, t, r, b, c ] of sheet ) if ( c === color ) p.push( X( l ), Y( b ), 0, X( r ), Y( b ), 0, X( r ), Y( t ), 0, X( l ), Y( b ), 0, X( r ), Y( t ), 0, X( l ), Y( t ), 0 );
			out.push( [ sheetAt( p, z + level * step ), color ] );

		}

	}

	// the memory is ruled into columns, and the fill above it into short dashes
	const seams = [], dashes = [], wires = [], crossings = [], buses = [], widths = [], stripes = [];
	for ( let x = 616; x < 1521; x += 60 ) seams.push( [ x, 450, x, 973 ], [ x, 1015, x, 1103 ] );
	for ( let y = 980; y < 1013; y += 7 ) seams.push( [ 555, y, 1519, y ] );
	for ( let y = 460; y < 1040; y += 12 ) seams.push( [ 1536, y, 1546, y ], [ 1562, y, 1572, y ] );
	for ( let y = 154; y < 375; y += 11 ) for ( let x = 552; x < 1580; x += 46 ) if ( random() > 0.12 ) dashes.push( [ x, y, x + 34, y ] );
	for ( let y = 1120; y < 1430; y += 12 ) for ( let x = 196; x < 1160; x += 22 ) if ( random() > 0.25 + ( y - 1120 ) / 420 && y < 1430 - 190 * Math.abs( Math.sin( x * 0.013 ) ) ) dashes.push( [ x, y, x, y + 8 ] );
	lines( seams, 2.4, SEAM );
	lines( dashes, 5, '#A4B077' );
	// the logic is laid out by a computer, and from above it is a thicket of wires
	for ( let i = 0; i < 1500; i ++ ) {

		const right = random() < 0.3, x = right ? 1180 + random() * 568 : 156 + random() * 1270, y = right ? 1196 + random() * 200 : 1440 + random() * 270, l = 12 + random() * 90;
		if ( y + l < ( right ? 1404 : 1728 ) ) wires.push( [ x, y, x, y + l ] );

	}

	for ( let i = 0; i < 260; i ++ ) {

		const x = 640 + random() * 636, y = 1734 + random() * 30, u = 1592 + random() * 156, v = 190 + random() * 850, p = 1756 + random() * 58, q = 690 + random() * 600;
		wires.push( [ x, y, x, y + 10 + random() * 24 ], [ u, v, u, v + 40 + random() * 110 ], [ p, q, p, q + 20 + random() * 60 ] );

	}

	for ( let i = 0; i < 420; i ++ ) {

		const x = 196 + random() * 950, y = 1200 + random() * 120;
		crossings.push( [ x, y, x, y + 60 + random() * 170 ] );

	}

	lines( wires, 2.6, WIRE );
	lines( crossings, 2.2, '#587049' );
	for ( const [ x, y0, y1, w ] of [[ 410, 152, 1140, 9 ], [ 421, 300, 1178, 14 ], [ 397, 400, 1100, 3 ], [ 456, 470, 1095, 26 ], [ 520, 180, 1165, 5 ], [ 484, 260, 1090, 4 ], [ 540, 155, 1170, 4 ], [ 1612, 260, 1175, 12 ], [ 1642, 180, 1195, 4 ], [ 1676, 152, 1165, 5 ], [ 793, 85, 220, 14 ], [ 889, 85, 245, 8 ], [ 1037, 85, 172, 28 ], [ 1104, 85, 270, 16 ], [ 1604, 1406, 1694, 7 ], [ 291, 765, 1052, 6 ], [ 210, 630, 956, 5 ], [ 180, 312, 600, 12 ], [ 1748, 530, 660, 9 ]] ) {

		buses.push( [ x, y0, x, y1 ] );
		widths.push( w );

	}

	lines( buses, widths, BUS );
	for ( let i = 0; i < 46; i ++ ) for ( const [ a, b, y0, y1 ] of [[ 140, 500, 60, 110 ], [ 1400, 1758, 60, 110 ], [ 140, 590, 1770, 1820 ], [ 1324, 1758, 1770, 1820 ]] ) stripes.push( [ a + ( b - a ) * i / 45, y0, a + ( b - a ) * i / 45, y1 ] );
	for ( let i = 0; i < 46; i ++ ) for ( const [ a, b, x0, x1 ] of [[ 142, 576, 60, 110 ], [ 1464, 1738, 60, 110 ], [ 142, 643, 1790, 1840 ], [ 1418, 1738, 1790, 1840 ]] ) stripes.push( [ x0, a + ( b - a ) * i / 45, x1, a + ( b - a ) * i / 45 ] );
	lines( stripes, 2.4, STEEL );
	lines( [ RIM, RING ], [ 32, 38 ], RAIL );
	const frames = [], faces = [];
	for ( const [ x, y ] of [ ...PADS, ...SPARE ] ) for ( const [ list, r ] of [[ frames, 26 * S ], [ faces, 20 * S ]] ) list.push( x - r, y - r, 0, x + r, y - r, 0, x + r, y + r, 0, x - r, y - r, 0, x + r, y + r, 0, x - r, y + r, 0 );
	level ++;
	out.push( [ sheetAt( frames, z + level * step ), RAIL ] );
	level ++;
	out.push( [ sheetAt( faces, z + level * step ), PAD ] );
	return out;

}

/** Flat triangles moved to a height, facing up. */
function sheetAt( p, z ) {

	const g = new BufferGeometry(), normal = new Float32Array( p.length );
	for ( let i = 2; i < p.length; i += 3 ) {

		p[ i ] = z;
		normal[ i ] = 1;

	}

	g.setAttribute( 'position', new Float32BufferAttribute( p, 3 ) );
	g.setAttribute( 'normal', new Float32BufferAttribute( normal, 3 ) );
	return g;

}
