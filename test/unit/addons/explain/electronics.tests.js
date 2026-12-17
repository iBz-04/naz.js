import { Box3, Vector3 } from 'naz.js';
import * as electronics from '../../../../examples/jsm/explain/electronics.js';
import { ribbon, strokes } from '../../../../examples/jsm/explain/lettering.js';
import * as sockets from '../../../../examples/jsm/explain/sockets.js';
import { BoardModel } from '../../../../examples/jsm/explain/board.js';

const close = ( assert, a, b, eps, msg ) => assert.ok( Math.abs( a - b ) <= eps, `${ msg }: ${ a } ≈ ${ b }` );

// materials that are laid flat on a surface and enclose nothing
const PRINTED = [ 'mark', 'engraving', 'ink', 'gilt', 'hole', 'trace' ];

/** Volume enclosed by a triangle soup, positive when its faces look outward. */
function volume( g ) {

	const p = g.attributes.position.array;
	let v = 0;
	for ( let i = 0; i < p.length; i += 9 ) v += ( p[ i ] * ( p[ i + 4 ] * p[ i + 8 ] - p[ i + 5 ] * p[ i + 7 ] ) - p[ i + 1 ] * ( p[ i + 3 ] * p[ i + 8 ] - p[ i + 5 ] * p[ i + 6 ] ) + p[ i + 2 ] * ( p[ i + 3 ] * p[ i + 7 ] - p[ i + 4 ] * p[ i + 6 ] ) ) / 6;
	return v;

}

const bounds = ( g ) => new Box3().setFromBufferAttribute( g.attributes.position );

export default QUnit.module( 'Explain', () => {

	QUnit.module( 'electronics', () => {

		QUnit.test( 'a block and a loft enclose the volume they should', ( assert ) => {

			close( assert, volume( electronics.block( 2, 3, 0, 4 ) ), 24, 1e-4, 'a plain block' );
			close( assert, volume( electronics.block( 2, 3, 0, 4, { recesses: [[ 0, 0, 0.5, 1 ]] } ) ), 24 - Math.PI / 4, 0.02, 'a round recess takes its own volume away' );

		} );

		QUnit.test( 'a 28-pin package has the dimensions of its drawing', ( assert ) => {

			const { plastic, metal } = electronics.dip(), body = bounds( plastic ), leads = bounds( metal );
			close( assert, body.max.x - body.min.x, 34.67, 1e-3, 'length of the plastic' );
			close( assert, body.max.y - body.min.y, 7.24, 1e-3, 'width of the plastic' );
			close( assert, body.max.z - body.min.z, 3.43, 1e-3, 'thickness of the plastic' );
			close( assert, leads.max.y - leads.min.y, 7.62 + 0.254, 1e-2, 'the rows are 300 thousandths of an inch apart' );
			close( assert, leads.min.z, - 3.3, 1e-3, 'the pins reach through the board' );

		} );

		QUnit.test( 'every component faces outward and stands on the board', ( assert ) => {

			const leads = electronics.leadRow( 4, 0.65, 0.3, [ 0, 2 ] );
			const all = {
				dip: electronics.dip( { text: [ 'A1' ] } ), dipSocket: electronics.dipSocket(), flatPack: electronics.flatPack( { width: 3, depth: 3, height: 1, span: 4.9, leads } ), flatNoLead: electronics.flatNoLead( { size: 5, count: 8, pitch: 0.5 } ),
				chipResistor: electronics.chipResistor( { text: '102' } ), chipCapacitor: electronics.chipCapacitor(), resistorArray: electronics.resistorArray(), chipLed: electronics.chipLed(), blockDiode: electronics.blockDiode(),
				chipFuse: electronics.chipFuse(), canCapacitor: electronics.canCapacitor(), crystalCan: electronics.crystalCan(), resonator: electronics.resonator(), pushButton: electronics.pushButton(), socketStrip: electronics.socketStrip(),
				pinHeader: electronics.pinHeader(), usbB: electronics.usbB(), barrelJack: electronics.barrelJack(), microUsb: electronics.microUsb(), regulator: electronics.regulator(), edgeContact: electronics.edgeContact(), lowButton: electronics.lowButton(),
				inductor: electronics.inductor(), crystalTray: electronics.crystalTray(), pinRow: electronics.pinRow(), bentHeader: electronics.bentHeader(), jumperCap: electronics.jumperCap(), slimButton: electronics.slimButton(), radioModule: electronics.radioModule(),
				polymerCapacitor: electronics.polymerCapacitor( { text: [ '100' ], band: true } ), powderChoke: electronics.powderChoke( { text: 'R22' } ), drumChoke: electronics.drumChoke( { text: '1R0' } ), powerSlab: electronics.powerSlab(),
				gridPackage: electronics.gridPackage( { balls: [[ 0, 0 ], [ 1, 0 ]], text: [ 'A' ] } ), displayPort: sockets.displayPort(), hdmi: sockets.hdmi(), powerSocket: sockets.powerSocket(), wireSocket: sockets.wireSocket()
			};
			for ( const name in all ) {

				for ( const key in all[ name ] ) {

					const g = all[ name ][ key ];
					assert.notOk( g.attributes.position.array.some( Number.isNaN ), `${ name } ${ key } has no broken corners` );
					if ( PRINTED.includes( key ) ) continue;
					assert.ok( volume( g ) > 0, `${ name } ${ key } is not inside out` );

				}

			}

		} );

		QUnit.test( 'a bond wire joins its two ends with a loop between them', ( assert ) => {

			const g = electronics.bondWire( [ 0, 0, 1 ], [ 3, 4, 0.5 ], { rise: 0.4 } ), b = bounds( g );
			assert.ok( volume( g ) > 0, 'the wire is not inside out' );
			close( assert, b.max.x, 3, 0.05, 'it reaches the lead along x' );
			close( assert, b.max.y, 4, 0.05, 'and along y' );
			assert.ok( b.max.z > 1.25 && b.max.z < 1.6, 'the loop stands above the pad' );
			assert.ok( volume( electronics.sheetLead( [[ 0, 0 ], [ 2, 0 ], [ 2, 3 ]], 0.4, 0.25 ) ) > 0.4, 'a lead cut from sheet is solid' );

		} );

		QUnit.test( 'letters are placed by their size and alignment', ( assert ) => {

			const at = ( o ) => bounds( ribbon( strokes( 'HH', o ), 0.1 ) );
			close( assert, at( { size: 6 } ).max.y - at( { size: 6 } ).min.y, 6.1, 0.02, 'a capital is as tall as the size' );
			close( assert, at( { size: 6, align: 'left', x: 2 } ).min.x, 1.95, 0.01, 'left-aligned text starts at its anchor' );
			close( assert, at( { size: 6, align: 'right', x: 2 } ).max.x, 2.05, 0.01, 'right-aligned text ends there' );

		} );

		QUnit.test( 'a power socket has the pins of its contacts', ( assert ) => {

			const { plastic, metal } = sockets.powerSocket( { columns: 4 } ), body = bounds( plastic ), pins = bounds( metal );
			close( assert, body.max.y, 0, 1e-6, 'its mouth is at y = 0' );
			close( assert, pins.max.x - pins.min.x, 3 * 4.2 + 1.1, 1e-3, 'the pins are 4.2 mm apart' );
			close( assert, pins.min.y, - 18.8 - 0.55, 0.01, 'the far row is where the board has its holes' );
			assert.ok( pins.min.z < - 1.5, 'the pins reach through the board' );

		} );

		QUnit.test( 'a board carries small parts by the hundred on both sides', ( assert ) => {

			const chip = electronics.chipCapacitor, layout = { outline: [ 0, 0, 20, 0, 20, 10, 0, 10 ], holes: [], pads: [], vias: [], tracks: { top: [], bottom: [] }, pour: { top: [], bottom: [] }, lines: [], texts: [], parts: [], chips: [[ chip, { length: 2, width: 1, height: 1 }, [ 5, 5, 0, 10, 5, 1 ]], [ chip, { length: 2, width: 1, height: 1 }, [ 15, 5, 0 ], 'under' ]], patches: [[ '#ffcc00', 3, [ 0, 0, 1, 0, 1, 1 ]]] };
			const box = new Box3().setFromObject( new BoardModel( layout ).rest );
			close( assert, box.max.z, 1, 1e-6, 'those on top stand on the board' );
			close( assert, box.min.z, - 2.6, 1e-6, 'the others hang under it' );

		} );

		QUnit.test( 'a board places its parts and lifts the separate ones', ( assert ) => {

			const layout = {
				outline: [ 0, 0, 20, 0, 20, 10, 0, 10 ], holes: [[ 2, 2, 2 ]], pads: [[ 10, 5, 1, 1, 0, 1, 0.5, 3, 'A' ]], vias: [[ 5, 5, 0.4, 'A' ]],
				tracks: { top: [[ 'A', 0.25, 5, 5, 10, 5 ]], bottom: [] }, pour: { top: [[ 'GND', [ 1, 1, 19, 1, 19, 9, 1, 9 ]]], bottom: [] }, lines: [], texts: [[ 'OK', 15, 5, 1 ]],
				parts: [[ 'R1', electronics.chipResistor, 6, 7, 90 ], [ 'D1', electronics.chipLed, 14, 7, 0 ]]
			};
			const board = new BoardModel( layout, { separate: [ 'D1' ] } ), p = new Vector3();
			close( assert, board.size.x, 20, 1e-9, 'the size comes from the outline' );
			assert.ok( board.parts.has( 'D1' ) && ! board.parts.has( 'R1' ), 'only the separate part can be moved' );
			board.lift( 'D1', 5 );
			close( assert, board.locate( 'D1', p ).z, 5, 1e-9, 'it rises' );
			close( assert, board.locate( 'R1', p ).x, 6, 1e-9, 'a merged part is still found' );
			board.light( 'D1', 1, '#ff0000' );
			close( assert, board.parts.get( 'D1' ).userData.materials.lens.material.color.r, 1, 1e-6, 'the lens takes the colour of its light' );

		} );

	} );

} );
