// The contacts: what each of the 1,150 gold pads under the processor is for.
import { Vector3 } from 'naz.js';
import { Figure, circle, font, label, labelSize } from 'naz.js/explain';
import { stage } from '../../common.js';
import { VIEWS, keeper } from '../microcontrollers/shared.js';
import { CONTACTS } from './layouts/underside.js';
import { USES, processorModel } from './model.js';

const COUNTS = {};
for ( const row of CONTACTS ) for ( const use of row ) if ( use !== '.' ) COUNTS[ use ] = ( COUNTS[ use ] || 0 ) + 1;

// the groups the figure can single out, as the letters of the layout
const GROUPS = [[ 'All', 'GPABEDVCR' ], [ 'Power', 'PG' ], [ 'Memory', 'AB' ], [ 'Devices', 'EDV' ], [ 'Control', 'CR' ]];

/**
 * A key of coloured dots and names, centred at the foot of the figure in as many lines as it takes.
 *
 * @param {Figure} f
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} uses - Letters of the layout.
 * @param {boolean} draw - Pass false to learn only how tall it is.
 * @return {number} Its height in CSS pixels.
 */
function key( f, ctx, uses, draw ) {

	const size = labelSize( 15 ), gap = size * 1.1, lines = [[]], widths = [ 0 ];
	ctx.font = font( size );
	for ( const use of uses ) {

		const text = `${ USES[ use ][ 0 ] }, ${ COUNTS[ use ] }`, w = ctx.measureText( text ).width + size * 0.9;
		if ( widths[ widths.length - 1 ] + w + gap > f.width - 8 ) {

			lines.push( [] );
			widths.push( 0 );

		}

		lines[ lines.length - 1 ].push( [ text, w, USES[ use ][ 1 ] ] );
		widths[ widths.length - 1 ] += w + gap;

	}

	const row = size * 1.55, height = lines.length * row + size * 0.4;
	if ( draw ) lines.forEach( ( line, i ) => {

		let x = ( f.width - widths[ i ] + gap ) / 2;
		const y = f.height - height + ( i + 0.5 ) * row;
		for ( const [ text, w, color ] of line ) {

			circle( ctx, x + size * 0.3, y, size * 0.32, color );
			label( ctx, text, x + size * 0.85, y, { size, align: 'left' } );
			x += w + gap;

		}

	} );
	return height;

}

export const figures = [
	{
		id: 'cpu-contacts',
		title: 'What the contacts are for',
		text: 'The processor has no pins, because the pins are springs in the socket that press on 1,150 flat gold pads under it, and when each pad is coloured by the purpose its maker lists for it you can see that more than half of them only bring in <span class="naz-c5">power</span> and take it out again through ground, since a chip that draws tens of amperes at under two volts needs a great many paths for it, while the wires to the <span class="naz-c3">memory</span> all leave on one side.',
		controls: [ 'segmented' ],
		build( container, groupEl ) {

			const s = stage(), cpu = processorModel(), middle = new Vector3( 0, 0, 1.5 ), dim = '#4B6C76', view = { width: 0, height: 0 };
			s.control.quaternion.copy( VIEWS.under );
			s.root.add( cpu.root );
			const keep = keeper( cpu.root );
			const fig = new Figure( container, {
				aspect: window.innerWidth < 600 ? 0.72 : 1,
				control: s.control,
				label: 'The underside of a processor with its contacts coloured by what they are for',
				params: { group: 0 },
				draw( f, ctx ) {

					const uses = GROUPS[ f.params.group ][ 1 ];
					for ( const use in cpu.contacts ) cpu.contacts[ use ].material.color.set( uses.includes( use ) ? USES[ use ][ 1 ] : dim );
					// the key for all the contacts is the tallest, and leaving room for it keeps the chip still between the groups
					view.width = f.width;
					view.height = f.height - key( f, ctx, GROUPS[ 0 ][ 1 ], false );
					s.frame( view, keep( view, s.control.quaternion, middle, 20.3 ), middle );
					f.renderScene( s.scene, s.camera, 0, 0, view.width, view.height );
					key( f, ctx, uses, true );

				}
			} );
			fig.segmented( groupEl, 'group', GROUPS.map( ( g ) => g[ 0 ] ), { label: 'Which contacts are coloured' } );
			return fig;

		}
	}
];
